// App Store app preview (886x1920, 30 fps, 15-30 s): npm run build && node scripts/app-preview.mjs [outDir]
// Every clip is the real app in Chromium, played frame by frame on a fake clock (443x956 points at 2x, the same
// safe areas as store-screens.mjs). The synth renders into an OfflineAudioContext on the same clock, so each clip's
// sound is the game's own notes, exactly in sync. ffmpeg then joins the clips into one H.264/AAC file.
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { preview } from 'vite';

const out = process.argv[2] ?? 'screens/preview';
const only = process.argv[3]; // optional: one clip name, for trying a clip on its own
const FPS = 30;
const W = 443, H = 960; // x2 = 886x1920
const SAFE = '#app { padding-top: 62px !important; padding-bottom: 34px !important; } .panel { padding-top: 74px !important; }';
// A player a few days in, not a first launch at zero.
const SAVE = {
  stats: { points: 410, picks: 31, wins: 19, streak: 5, best: 9, daily: [] },
  settings: { sound: true, reducedMotion: false, skin: 'classic', trail: 'classic' },
  days: {}, sims: [],
};

mkdirSync(out, { recursive: true });
const server = await preview({ preview: { port: 4181 }, logLevel: 'error' });
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch();

// Runs in the page before the app: the synth's AudioContext becomes an offline one whose clock is the fake clock.
function initPage({ save }) {
  localStorage.setItem('orbit-arena:v1', JSON.stringify(save));
  const Offline = window.OfflineAudioContext;
  const origin = performance.now();
  class Clocked extends Offline {
    constructor() { super(2, 48000 * 90, 48000); window.__offline = this; }
    get state() { return 'running'; }
    resume() { return Promise.resolve(); }
    get currentTime() { return (performance.now() - origin) / 1000; }
    // Save video records the synth through a stream; an offline context has none, so the video saves silent here.
    createMediaStreamDestination() { const g = this.createGain(); g.stream = new MediaStream(); return g; }
  }
  window.AudioContext = Clocked;
  window.webkitAudioContext = Clocked;
  window.__audioOrigin = origin;
}

class Clip {
  constructor(name, page) { this.name = name; this.page = page; this.frames = 0; this.tap = null; }
  async advance(ms) { await this.page.clock.runFor(ms); }
  /** Fast-forwards (no frames) until `selector` is visible. */
  async until(selector, maxMs = 60_000) {
    for (let t = 0; t < maxMs; t += 100) {
      if (await this.page.locator(selector).first().isVisible()) return;
      await this.advance(100);
    }
    throw new Error(`${this.name}: ${selector} never showed`);
  }
  /** A tap: a touch dot where the finger lands (as with Show Touches), then the click itself. */
  async press(locator) {
    const box = await locator.first().boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    if (this.recording) this.tap = { x, y, frame: this.frames };
    await this.page.mouse.click(x, y);
  }
  async start() {
    this.recording = true;
    this.startMs = await this.page.evaluate(() => performance.now() - window.__audioOrigin);
    rmSync(`${out}/frames/${this.name}`, { recursive: true, force: true });
    mkdirSync(`${out}/frames/${this.name}`, { recursive: true });
  }
  /** Records `seconds` of frames. */
  async record(seconds) {
    const n = Math.round(seconds * FPS);
    for (let i = 0; i < n; i++) {
      await this.drawTap();
      await this.page.screenshot({ path: `${out}/frames/${this.name}/${String(this.frames).padStart(5, '0')}.png` });
      this.frames++;
      const ms = Math.round((this.frames * 1000) / FPS) - Math.round(((this.frames - 1) * 1000) / FPS);
      await this.advance(ms);
    }
  }
  async drawTap() {
    const age = this.tap ? this.frames - this.tap.frame : 99;
    await this.page.evaluate(({ tap, age }) => {
      let dot = document.getElementById('__touch');
      if (!dot) {
        dot = document.createElement('div');
        dot.id = '__touch';
        dot.style.cssText = 'position:fixed;z-index:99999;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;'
          + 'background:rgba(255,255,255,.55);box-shadow:0 0 0 2px rgba(255,255,255,.8);pointer-events:none;transition:none';
        document.body.append(dot);
      }
      const k = age / 9; // fades over 0.3 s
      dot.style.display = tap && k < 1 ? 'block' : 'none';
      if (tap) {
        dot.style.left = `${tap.x}px`;
        dot.style.top = `${tap.y}px`;
        dot.style.opacity = String(1 - k);
        dot.style.transform = `scale(${0.8 + k * 0.6})`;
      }
    }, { tap: this.tap, age });
  }
  /** Renders the clip's sound, writes the frames and sound into one clip file. */
  async finish() {
    const wav = await this.page.evaluate(async () => {
      const ctx = window.__offline;
      if (!ctx) return null;
      const buf = await ctx.startRendering();
      const ch = [buf.getChannelData(0), buf.getChannelData(1)];
      const n = buf.length, bytes = new DataView(new ArrayBuffer(44 + n * 4));
      const s = (o, t) => [...t].forEach((c, i) => bytes.setUint8(o + i, c.charCodeAt(0)));
      s(0, 'RIFF'); bytes.setUint32(4, 36 + n * 4, true); s(8, 'WAVEfmt '); bytes.setUint32(16, 16, true);
      bytes.setUint16(20, 1, true); bytes.setUint16(22, 2, true); bytes.setUint32(24, 48000, true);
      bytes.setUint32(28, 48000 * 4, true); bytes.setUint16(32, 4, true); bytes.setUint16(34, 16, true);
      s(36, 'data'); bytes.setUint32(40, n * 4, true);
      for (let i = 0, o = 44; i < n; i++) for (const c of ch) { bytes.setInt16(o, Math.max(-1, Math.min(1, c[i])) * 32767, true); o += 2; }
      let bin = '';
      const u8 = new Uint8Array(bytes.buffer);
      for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode(...u8.subarray(i, i + 0x8000));
      return btoa(bin);
    });
    const dir = `${out}/clips`;
    mkdirSync(dir, { recursive: true });
    const seconds = this.frames / FPS;
    const audio = wav ? ['-ss', String(this.startMs / 1000), '-t', String(seconds), '-i', `${dir}/${this.name}.wav`]
      : ['-f', 'lavfi', '-t', String(seconds), '-i', 'anullsrc=r=48000:cl=stereo'];
    if (wav) writeFileSync(`${dir}/${this.name}.wav`, Buffer.from(wav, 'base64'));
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', `${out}/frames/${this.name}/%05d.png`,
      ...audio, '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-crf', '12', '-preset', 'slow', '-pix_fmt', 'yuv420p',
      '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2', '-shortest', `${dir}/${this.name}.mov`]);
    await this.page.context().close();
    console.log(`${dir}/${this.name}.mov  ${seconds.toFixed(2)} s`);
    return `${dir}/${this.name}.mov`;
  }
}

async function open(name, query, { date, after = false } = {}) {
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const time = new Date(`${date ?? '2026-12-08'}T15:00:00`);
  // Installed and paused: time moves only when a clip advances it, one frame at a time.
  await page.clock.install({ time });
  await page.clock.pauseAt(time);
  // Clips after the first carry on from its win, so the score doesn't jump back.
  const save = after ? { ...SAVE, stats: { ...SAVE.stats, points: 460, picks: 32, wins: 20, streak: 6 } } : SAVE;
  await page.addInitScript(initPage, { save });
  await page.goto(`${base}${query ? `?${query}` : ''}`);
  // The "SHARED SIM" tag is there because each clip opens a share link; a store shopper wouldn't see it.
  const hideTag = query ? '#tag { display: none !important; }' : '';
  await page.addStyleTag({ content: `${SAFE} ${hideTag} *, *::before, *::after { caret-color: transparent; }` });
  const clip = new Clip(name, page);
  await clip.advance(500);
  return clip;
}

const opt = (clip, text) => clip.page.locator('#options .opt', { hasText: text });

const CLIPS = {
  // Opens mid-race: search results autoplay the first seconds muted, and a still pick screen didn't stop anyone
  // scrolling. The busiest frame comes first; the pick hook follows. No result shows, so the score stays at the
  // starting save and the pick clip's win still counts up from it.
  async race() {
    const c = await open('race', 'v=1&k=race&s=1&m=greensleeves&colors=red,blue,green,yellow,orange,purple', {});
    await c.until('#pick:not([hidden])');
    await c.press(opt(c, 'PURPLE'));
    await c.advance(RACE_SKIP);
    await c.start();
    await c.record(4.0);
    return c.finish();
  },
  // The hook: pick a color, watch it win.
  async pick() {
    const c = await open('pick', 'v=1&k=battle&s=8&m=canon&colors=red,blue,green,yellow,orange,purple');
    await c.until('#pick:not([hidden])');
    await c.advance(300);
    await c.start();
    await c.record(1.3);
    await c.press(opt(c, 'GREEN'));
    await c.record(10.0);
    await c.record(0.8);
    return c.finish();
  },
  // Today's daily challenge (the DAILY tag shows), an escape through 6 rings.
  async daily() {
    const c = await open('daily', '', { date: '2026-12-08', after: true });
    await c.until('#pick:not([hidden])');
    await c.press(opt(c, 'UNDER'));
    await c.advance(ESCAPE_SKIP);
    await c.start();
    await c.record(4.2);
    return c.finish();
  },
  // Build your own.
  async build() {
    const c = await open('build', '', { after: true });
    await c.until('#pick:not([hidden])');
    await c.start();
    await c.record(0.3);
    await c.press(c.page.locator('#build-btn'));
    await c.record(1.7);
    return c.finish();
  },
  // A flag battle to the finish, then Save video.
  async flags() {
    const c = await open('flags', 'v=1&k=battle&s=10&m=nachtmusik&countries=us,br,jp,de,in,mx', { after: true });
    await c.until('#pick:not([hidden])');
    await c.press(c.page.locator('#options .opt').nth(1)); // BR
    await c.advance(FLAGS_SKIP);
    await c.start();
    await c.record(4.6);
    await c.press(c.page.locator('#video'));
    await c.record(1.6);
    return c.finish();
  },
};
const RACE_SKIP = 15000, ESCAPE_SKIP = 13200, FLAGS_SKIP = 4500;

const names = only ? [only] : Object.keys(CLIPS);
const files = [];
for (const n of names) files.push(await CLIPS[n]());

await browser.close();
server.httpServer.close();

// The clips in order (race, pick, daily, build, flags), cut together with a short fade on each side of every cut
// so no note clicks. H.264 High@4.0, 30 fps, ~11 Mbit/s constant (Apple's target is 10-12), AAC 256 kbit/s stereo at 48 kHz.
if (!only) {
  const fade = 'afade=t=in:d=0.02,areverse,afade=t=in:d=0.08,areverse';
  const graph = files.map((_, i) => `[${i}:a]${fade}[a${i}];`).join('')
    + files.map((_, i) => `[${i}:v][a${i}]`).join('') + `concat=n=${files.length}:v=1:a=1[v][a]`;
  const final = `${out}/Orbit Arena preview 886x1920.mp4`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...files.flatMap((f) => ['-i', f]), '-filter_complex', graph,
    '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-profile:v', 'high', '-level:v', '4.0', '-preset', 'slow',
    '-b:v', '11M', '-minrate', '11M', '-maxrate', '11M', '-bufsize', '22M', '-x264-params', 'nal-hrd=cbr',
    '-pix_fmt', 'yuv420p', '-r', String(FPS),
    // Apple's AudioToolbox AAC on a Mac; ffmpeg's own AAC elsewhere (the Linux build has no aac_at).
    ...(process.platform === 'darwin' ? ['-c:a', 'aac_at', '-aac_at_mode', 'cbr'] : ['-c:a', 'aac']), '-b:a', '256k', '-ar', '48000',
    '-ac', '2', '-movflags', '+faststart', final]);
  console.log(final);
}
