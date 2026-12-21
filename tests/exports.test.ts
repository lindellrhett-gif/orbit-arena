// Saving videos: the recorder wrapper (src/app/export.ts) with a fake MediaRecorder, and the hand-off of a finished
// file to the app (sendFile in src/app/platform.ts), checked against the same rules mobile/App.tsx applies.

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { MAX_FILE_BYTES, base64Bytes, parseMessage } from '../mobile/src/bridge';

type Posted = Record<string, unknown> & { type: string };
const posted: Posted[] = [];
const win = {
  __ORBIT_NATIVE__: { saved: {}, owned: [], platform: 'ios' as const },
  ReactNativeWebView: { postMessage: (data: string) => void posted.push(JSON.parse(data) as Posted) },
  __orbitFromNative: undefined as undefined | ((msg: unknown) => void),
};
const g = globalThis as Record<string, unknown>;
const before = { window: g.window, MediaRecorder: g.MediaRecorder, HTMLCanvasElement: g.HTMLCanvasElement };

let platform: typeof import('../src/app/platform');
let exp: typeof import('../src/app/export');

beforeAll(async () => {
  g.window = win;
  vi.resetModules();
  platform = await import('../src/app/platform');
  exp = await import('../src/app/export');
});

afterAll(() => {
  g.window = before.window;
  g.MediaRecorder = before.MediaRecorder;
  g.HTMLCanvasElement = before.HTMLCanvasElement;
  vi.resetModules();
});

afterEach(() => {
  vi.useRealTimers();
  posted.length = 0;
});

const fromApp = (msg: unknown) => win.__orbitFromNative?.(msg);
/** Lets the transfer's awaits (blob reads) run. */
const settle = () => new Promise((r) => setTimeout(r, 0));

function bytes(n: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = (i * 31 + 7) & 0xff;
  return out;
}

/**
 * What App.tsx does with one transfer's messages: each must pass the bridge's checks, chunks must come in order,
 * and their bytes must add up to the size announced at the start. Returns the bytes the app would write.
 */
function receive(msgs: Posted[]): Uint8Array {
  const parsed = msgs.map((m) => parseMessage(JSON.stringify(m)));
  expect(parsed.every(Boolean)).toBe(true);
  const [start, ...rest] = parsed;
  const end = rest.pop();
  if (start?.type !== 'file-start' || end?.type !== 'file-end') throw new Error('not one transfer');
  let total = 0;
  const parts: Buffer[] = [];
  rest.forEach((m, seq) => {
    if (m?.type !== 'file-chunk') throw new Error('expected a chunk');
    expect(m.id).toBe(start.id);
    expect(m.seq).toBe(seq);
    total += base64Bytes(m.data);
    parts.push(Buffer.from(m.data, 'base64'));
  });
  expect(end.id).toBe(start.id);
  expect(end.chunks).toBe(rest.length);
  expect(total).toBe(start.size);
  expect(total).toBeLessThanOrEqual(MAX_FILE_BYTES);
  return new Uint8Array(Buffer.concat(parts));
}

describe('handing a file to the app', () => {
  it('sends it in ordered chunks the app accepts and can join back together', async () => {
    // Over two chunks, and not a multiple of 3, so the last piece carries base64 padding.
    const data = bytes(3 * 170_000 * 2 + 1234);
    const done = platform.sendFile(new Blob([data], { type: 'video/mp4' }), 'orbit-arena-escape-1.mp4');
    await vi.waitFor(() => expect(posted.at(-1)?.type).toBe('file-end'));
    expect(posted.filter((m) => m.type === 'file-chunk')).toHaveLength(3);
    expect(receive(posted)).toEqual(data);
    fromApp({ type: 'file-result', id: posted[0].id, ok: true });
    await expect(done).resolves.toBe(true);
  });

  it('handles a file that is an exact number of chunks', async () => {
    const data = bytes(3 * 170_000);
    const done = platform.sendFile(new Blob([data], { type: 'image/png' }), 'pic.png');
    await vi.waitFor(() => expect(posted.at(-1)?.type).toBe('file-end'));
    expect(receive(posted)).toEqual(data);
    fromApp({ type: 'file-result', id: posted[0].id, ok: false });
    await expect(done).resolves.toBe(false);
  });

  it('sends one file at a time: the next starts once the app answered the first', async () => {
    const first = platform.sendFile(new Blob([bytes(10)], { type: 'video/mp4' }), 'a.mp4');
    const second = platform.sendFile(new Blob([bytes(20)], { type: 'video/mp4' }), 'b.mp4');
    await vi.waitFor(() => expect(posted.at(-1)?.type).toBe('file-end'));
    await settle();
    expect(posted.filter((m) => m.type === 'file-start')).toHaveLength(1);
    const firstId = posted[0].id;
    // An answer for some other transfer doesn't count.
    fromApp({ type: 'file-result', id: 'someone-else', ok: true });
    await settle();
    expect(posted.filter((m) => m.type === 'file-start')).toHaveLength(1);
    fromApp({ type: 'file-result', id: firstId, ok: true });
    await expect(first).resolves.toBe(true);
    await vi.waitFor(() => expect(posted.filter((m) => m.type === 'file-start')).toHaveLength(2));
    const secondStart = posted.filter((m) => m.type === 'file-start')[1];
    expect(secondStart.id).not.toBe(firstId);
    await vi.waitFor(() => expect(posted.at(-1)?.type).toBe('file-end'));
    fromApp({ type: 'file-result', id: secondStart.id, ok: true });
    await expect(second).resolves.toBe(true);
  });

  it("reports 'unknown' when the app never answers, and the next file still goes", async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const result = exp.deliverFile(new Blob([bytes(5)], { type: 'video/mp4' }), 'c.mp4');
    await vi.waitFor(() => expect(posted.at(-1)?.type).toBe('file-end'));
    vi.advanceTimersByTime(5 * 60_000 + 1);
    await expect(result).resolves.toBe('unknown');
    vi.useRealTimers();
    posted.length = 0;
    const next = exp.deliverFile(new Blob([bytes(5)], { type: 'video/mp4' }), 'd.mp4');
    await vi.waitFor(() => expect(posted.at(-1)?.type).toBe('file-end'));
    fromApp({ type: 'file-result', id: posted[0].id, ok: false });
    await expect(next).resolves.toBe('failed');
  });

  it('names files by what they hold', () => {
    expect(exp.fileExtension('video/mp4;codecs=avc1')).toBe('mp4');
    expect(exp.fileExtension('video/webm')).toBe('webm');
    expect(exp.fileExtension('image/png')).toBe('png');
  });
});

// ---- The recorder ---------------------------------------------------------------------------------------------

type FakeTrack = { stopped: boolean; stop(): void };
const track = (): FakeTrack => ({ stopped: false, stop() { this.stopped = true; } });

class FakeRecorder {
  static supported = ['video/mp4', 'video/webm'];
  static isTypeSupported = (m: string) => FakeRecorder.supported.includes(m);
  static last: FakeRecorder | null = null;
  static failStart = false;
  state: 'inactive' | 'recording' = 'inactive';
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  onstop: ((e: unknown) => void) | null = null;
  constructor(readonly stream: unknown, readonly options: { mimeType: string; videoBitsPerSecond: number }) {
    FakeRecorder.last = this;
  }
  start() {
    if (FakeRecorder.failStart) throw new Error('no encoder');
    this.state = 'recording';
  }
  stop() {
    this.state = 'inactive';
    queueMicrotask(() => this.onstop?.({}));
  }
}

function fakeCanvas(width: number, height: number) {
  const video = [track()];
  const stream = { getVideoTracks: () => video, addTrack: vi.fn() };
  return { canvas: { width, height, captureStream: () => stream } as unknown as HTMLCanvasElement, video, stream };
}

describe('recording a video', () => {
  beforeAll(() => {
    g.MediaRecorder = FakeRecorder;
    g.HTMLCanvasElement = class { captureStream() {} };
  });

  afterEach(() => {
    FakeRecorder.supported = ['video/mp4', 'video/webm'];
    FakeRecorder.failStart = false;
  });

  it('prefers MP4 and falls back to WebM, or to none', () => {
    expect(exp.recordingMime()).toBe('video/mp4');
    FakeRecorder.supported = ['video/webm;codecs=vp8,opus'];
    expect(exp.recordingMime()).toBe('video/webm;codecs=vp8,opus');
    FakeRecorder.supported = [];
    expect(exp.recordingMime()).toBeNull();
  });

  it('records 720p at 6 Mbit/s and HD at a higher rate, capped at 14 Mbit/s', () => {
    new exp.VideoRecorder(fakeCanvas(720, 1280).canvas, null, 'video/mp4');
    expect(FakeRecorder.last!.options.videoBitsPerSecond).toBe(6_000_000);
    new exp.VideoRecorder(fakeCanvas(1080, 1920).canvas, null, 'video/mp4');
    expect(FakeRecorder.last!.options.videoBitsPerSecond).toBe(13_500_000);
    new exp.VideoRecorder(fakeCanvas(2160, 3840).canvas, null, 'video/mp4');
    expect(FakeRecorder.last!.options.videoBitsPerSecond).toBe(14_000_000);
  });

  it("adds the synth's audio and gives back the recorded chunks as one video", async () => {
    const { canvas, video, stream } = fakeCanvas(720, 1280);
    const audioTrack = track();
    const rec = new exp.VideoRecorder(canvas, { getAudioTracks: () => [audioTrack] } as unknown as MediaStream, 'video/mp4;codecs=avc1,mp4a');
    expect(stream.addTrack).toHaveBeenCalledWith(audioTrack);
    const r = FakeRecorder.last!;
    r.ondataavailable?.({ data: new Blob(['abc']) });
    r.ondataavailable?.({ data: new Blob([]) });
    r.ondataavailable?.({ data: new Blob(['def']) });
    const blob = await rec.stop();
    expect(blob.type).toBe('video/mp4');
    expect(await blob.text()).toBe('abcdef');
    // The canvas's capture stops; the synth's audio track is left for the next export.
    expect(video[0].stopped).toBe(true);
    expect(audioTrack.stopped).toBe(false);
  });

  it('fails rather than handing over an empty video', async () => {
    const rec = new exp.VideoRecorder(fakeCanvas(720, 1280).canvas, null, 'video/mp4');
    await expect(rec.stop()).rejects.toThrow('Empty recording');
  });

  it('can stop a recorder that already ended on its own', async () => {
    const rec = new exp.VideoRecorder(fakeCanvas(720, 1280).canvas, null, 'video/mp4');
    const r = FakeRecorder.last!;
    r.ondataavailable?.({ data: new Blob(['x']) });
    r.state = 'inactive';
    await expect(rec.stop()).resolves.toBeInstanceOf(Blob);
  });

  it('leaves nothing running when the recorder cannot start', () => {
    FakeRecorder.failStart = true;
    const { canvas, video } = fakeCanvas(720, 1280);
    expect(() => new exp.VideoRecorder(canvas, null, 'video/mp4')).toThrow('no encoder');
    expect(video[0].stopped).toBe(true);
  });

  it('reports a failure while recording once, and cancel stops quietly', () => {
    const { canvas, video } = fakeCanvas(720, 1280);
    const rec = new exp.VideoRecorder(canvas, null, 'video/mp4');
    const onError = vi.fn();
    rec.onError = onError;
    FakeRecorder.last!.onerror?.({});
    FakeRecorder.last!.onerror?.({});
    expect(onError).toHaveBeenCalledTimes(1);
    rec.cancel();
    expect(FakeRecorder.last!.state).toBe('inactive');
    expect(FakeRecorder.last!.onstop).toBeNull();
    expect(video[0].stopped).toBe(true);
  });
});
