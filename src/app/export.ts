// Video export: the sim is replayed onto a 720x1280 canvas with the watermark (1080x1920 without it for HD Export
// owners), and that canvas plus the synth's audio are recorded together with MediaRecorder. Where recording isn't
// available, the fallback is a picture of the result plus the share link.

import { isNative, sendFile } from './platform';

/** Formats in order of preference: MP4 posts everywhere (TikTok, Shorts, Reels); WebM is the Firefox fallback. */
const MIME_TYPES = [
  'video/mp4;codecs=avc1.42E01F,mp4a.40.2',
  'video/mp4;codecs=avc1,mp4a',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
];

export const EXPORT_WIDTH = 720;
export const HD_EXPORT_WIDTH = 1080;

export function recordingMime(): string | null {
  if (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement.prototype.captureStream !== 'function') {
    return null;
  }
  return MIME_TYPES.find((m) => MediaRecorder.isTypeSupported(m)) ?? null;
}

export class VideoRecorder {
  private recorder: MediaRecorder;
  private chunks: Blob[] = [];
  /** The canvas's own capture track; the audio track belongs to the synth and is reused by the next export. */
  private video: MediaStreamTrack[];
  /** Called once if the recorder fails while recording (encoder lost, capture ended). */
  onError: (() => void) | null = null;
  readonly mime: string;

  /** Throws if recording can't start (no encoder, say); nothing is left running then. */
  constructor(canvas: HTMLCanvasElement, audio: MediaStream | null, mime: string) {
    this.mime = mime;
    const stream = canvas.captureStream(60);
    this.video = stream.getVideoTracks();
    try {
      for (const track of audio?.getAudioTracks() ?? []) stream.addTrack(track);
      // 6 Mbit/s at 720p; scaled with the pixel count for HD so the extra detail isn't lost to compression.
      const bits = Math.round((6_000_000 * (canvas.width * canvas.height)) / (EXPORT_WIDTH * 1280));
      this.recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: Math.min(14_000_000, bits) });
      this.recorder.ondataavailable = (e) => {
        if (e.data.size > 0) this.chunks.push(e.data);
      };
      this.recorder.onerror = () => {
        const cb = this.onError;
        this.onError = null;
        cb?.();
      };
      this.recorder.start(500);
    } catch (err) {
      this.release();
      throw err;
    }
  }

  /** Resolves with the video, or rejects if the recorder failed or produced nothing. */
  stop(): Promise<Blob> {
    this.onError = null;
    return new Promise<Blob>((done, fail) => {
      this.recorder.onstop = () => {
        this.release();
        const blob = new Blob(this.chunks, { type: this.mime.split(';')[0] });
        if (blob.size > 0) done(blob);
        else fail(new Error('Empty recording'));
      };
      this.recorder.onerror = () => {
        this.release();
        fail(new Error('Recording failed'));
      };
      try {
        if (this.recorder.state === 'inactive') this.recorder.onstop?.(new Event('stop'));
        else this.recorder.stop();
      } catch (err) {
        this.release();
        fail(err);
      }
    });
  }

  cancel(): void {
    this.onError = null;
    this.recorder.onstop = null;
    this.recorder.onerror = null;
    try {
      if (this.recorder.state !== 'inactive') this.recorder.stop();
    } catch {
      // Already stopped.
    }
    this.release();
  }

  private release(): void {
    for (const t of this.video) t.stop();
  }
}

/** Hands a finished file to the user: the share sheet where it can take files, otherwise a download. */
export async function deliverFile(blob: Blob, name: string): Promise<'shared' | 'saved' | 'dismissed' | 'unknown' | 'failed'> {
  if (isNative) {
    const ok = await sendFile(blob, name);
    return ok === null ? 'unknown' : ok ? 'shared' : 'failed';
  }
  const file = new File([blob], name, { type: blob.type });
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file] });
      return 'shared';
    }
  } catch (err) {
    // Closing the share sheet isn't a failure, but nothing was shared either.
    if ((err as Error)?.name === 'AbortError') return 'dismissed';
  }
  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    return 'saved';
  } catch {
    return 'failed';
  }
}

export function fileExtension(mime: string): string {
  return mime.startsWith('video/mp4') ? 'mp4' : mime.startsWith('video/webm') ? 'webm' : 'png';
}
