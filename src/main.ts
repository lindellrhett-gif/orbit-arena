import '@fontsource/saira-semi-condensed/latin-600.css';
import '@fontsource/saira-semi-condensed/latin-700.css';
import './style.css';

import { MELODIES } from './audio/melodies';
import { Synth } from './audio/synth';
import { type BuildResult, openBuilder } from './app/builder';
import { EXPORT_WIDTH, HD_EXPORT_WIDTH, VideoRecorder, deliverFile, fileExtension, recordingMime } from './app/export';
import {
  CHALLENGE_PARAM, type FeedItem, challengeItem, challengeLine, dailyItems, dateKey, guessLine, pickOptions, pickPrompt,
  pointsFor, randomItem, winningKey,
} from './app/feed';
import { askForReview, hasWindowButtons, isNative, onSaveFailed, openExternal, resultHaptic, shareLink, tapHaptic } from './app/platform';
import { ANDROID_APP_URL, type ProductId, has, initShop, onShopChange } from './app/shop';
import { openShop } from './app/shopView';
import { dayComplete, dayRow, dayShareText } from './app/dailyShare';
import {
  bestDays, dailyStreak, loadStore, recentDays, onStoreSync, recordPick, recordWatch, store, updateStore, winRate,
} from './app/store';
import { cleanCredit, specToYaml } from './app/submit';
import { flagCss, preloadFlags } from './render/flags';
import { CLASSIC, SKINS, TRAILS, cleanLook } from './render/looks';
import { type EndCard, FONT, Renderer, type View } from './render/renderer';
import { pickSeedWithin } from './sim/seeds';
import { FPS, H, RaceSim, type Sim, W, createSim, dryRun } from './sim/sim';
import { type Spec, defaultTitle, isContest, paramsToSpec, specToParams } from './sim/spec';

const SHARE_BASE = 'https://lindellrhett-gif.github.io/orbit-arena/';
/** The stores the app is in, for free exports: the Google Play half only once the Android app is live. */
const STORES = ANDROID_APP_URL ? 'App Store & Google Play' : 'App Store';
const WATERMARK = `Made with Orbit Arena · free on the ${STORES}`;
/** Free exports end on a card naming the app and where to get it: fades in after the outro, then holds. */
const END_CARD_FADE = 0.4;
const END_CARD_SECONDS = 2.6;
const END_CARD: Omit<EndCard, 'alpha'> = {
  tagline: 'Guess the winner. Build your own.',
  stores: `Free on the ${STORES}`,
  search: 'Search “Orbit Arena”',
};

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const el = {
  stage: $('stage'), frame: $('frame'), frameBar: $('frame-bar'), canvas: $<HTMLCanvasElement>('canvas'),
  tag: $('tag'), skip: $('skip'),
  pick: $('pick'), pickTitle: $('pick-title'), pickNote: $('pick-note'), options: $('options'), watch: $('watch'),
  result: $('result'), resultBig: $('result-big'), resultSub: $('result-sub'),
  replay: $('replay'), share: $('share'), next: $('next'), video: $('video'), remix: $('remix'), submit: $('submit'),
  submitSheet: $('submit-sheet'), credit: $<HTMLInputElement>('credit'), yaml: $('yaml'), copyYaml: $('copy-yaml'),
  shareSim: $('share-sim'), submitClose: $('submit-close'),
  rec: $('rec'), recTime: $('rec-time'), recCancel: $('rec-cancel'),
  points: $('points'), streak: $('streak'), sound: $('sound'), buildBtn: $('build-btn'), menuBtn: $('menu-btn'),
  menuClose: $('menu-close'), drawer: $('drawer'), scrim: $('scrim'), stats: $('stats'), daily: $('daily'),
  optSound: $<HTMLInputElement>('opt-sound'), optMotion: $<HTMLInputElement>('opt-motion'), toast: $('toast'),
  version: $('version'), builder: $('builder'), shop: $('shop'), extrasBtn: $('extras-btn'), extrasNote: $('extras-note'),
  upsell: $('upsell'), shareDay: $('share-day'), app: $('app'),
};

const ICON_SOUND = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/></svg>';
const ICON_MUTE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="m22 9-6 6"/><path d="m16 9 6 6"/></svg>';
const ICON_MENU = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';
const ICON_BUILD = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="8"/><path d="M12 8v8M8 12h8"/></svg>';

type Phase = 'pick' | 'play' | 'result';

const renderer = new Renderer(el.canvas);
const synth = new Synth();

let queue: FeedItem[] = [];
let item: FeedItem;
let sim: Sim;
let phase: Phase = 'pick';
let picked: string | null = null;
/** Real seconds since the result frame (for the outro). */
let sinceResult = 0;
let cardShown = false;
let lastKind: Sim['spec']['kind'] | undefined;

/** A video export in progress: the run is replayed onto `canvas` and recorded. */
let recording: { rec: VideoRecorder; renderer: Renderer; canvas: HTMLCanvasElement; started: number } | null = null;

// ---- Layout ------------------------------------------------------------------------------------------------

function layout(): void {
  const box = el.stage.getBoundingClientRect();
  // Side-panel layout: the arena's column is sized here, from the room the panel leaves (see style.css).
  const wide = Boolean(wideLayout?.matches);
  const app = getComputedStyle(el.app);
  const room = el.app.clientWidth - parseFloat(app.paddingLeft) - parseFloat(app.paddingRight)
    - el.drawer.getBoundingClientRect().width - 32;
  const availW = (wide ? room : box.width) - 16;
  const availH = box.height - 8 - 32;
  const w = Math.max(200, Math.min(availW, (availH * W) / H));
  el.frame.style.width = `${w}px`;
  el.frameBar.style.width = `${w}px`;
  el.frame.style.height = `${(w * H) / W}px`;
  if (wide) el.app.style.setProperty('--arena-col', `${Math.floor(Math.min(w + 16, room))}px`);
  else el.app.style.removeProperty('--arena-col');
  markWindowed();
  renderer.resize(w, window.devicePixelRatio || 1);
  draw();
  fitOptionLabels();
}

/**
 * In the iPad app on iPadOS 26+, a window narrower than the screen is a resizable window with the system's window
 * buttons over the top-left corner (see `.windowed` in style.css). Full screen, the web view is exactly as wide as one
 * side of the screen. Not on the website or older iPadOS, where narrower windows have no such buttons.
 */
function markWindowed(): void {
  if (!hasWindowButtons) return;
  const w = window.innerWidth;
  const full = [screen.width, screen.height].some((side) => Math.abs(side - w) <= 1);
  document.documentElement.classList.toggle('windowed', !full);
}

// ---- Feed --------------------------------------------------------------------------------------------------

function buildQueue(): void {
  const params = new URLSearchParams(location.search);
  const shared = paramsToSpec(params);
  if (shared) {
    queue.push(challengeItem(shared, params.get(CHALLENGE_PARAM)));
    history.replaceState(null, '', location.pathname);
  }
  queueDate = dateKey();
  for (const d of dailyItems(queueDate)) if (!store.stats.daily.includes(d.dailyKey!)) queue.push(d);
  if (queue.length === 0) queue.push(randomItem(undefined, has('melodies')));
}

/** The day the queued daily sims belong to. */
let queueDate = '';

/**
 * After midnight (the app left open, or back from the background) the queue swaps yesterday's unplayed dailies for
 * today's. A daily already on screen keeps its own date, so finishing it still counts for the day it was from.
 */
function catchUpDay(): void {
  const today = dateKey();
  if (!queueDate || today === queueDate) return;
  queueDate = today;
  const fresh = dailyItems(today).filter((d) => !store.stats.daily.includes(d.dailyKey!));
  const rest = queue.filter((q) => !q.dailyKey);
  queue.length = 0;
  queue.push(...fresh, ...rest);
}

/** Random sims played this session, for spacing out samples of the extras. */
let randomPlayed = 0;

/**
 * Every fifth random sim (starting with the third) shows off an extra the player doesn't own, labeled as a preview:
 * a skin and trail, or a Melody Pack tune. Only the look or the tune changes, never the physics or the points.
 */
function withSample(next: FeedItem): FeedItem {
  if (next.tag || next.dailyKey) return next;
  randomPlayed++;
  if (randomPlayed % 5 !== 3) return next;
  const wants = [!has('skins') && 'skins', !has('melodies') && 'melodies'].filter(Boolean) as ('skins' | 'melodies')[];
  if (!wants.length) return next;
  const kind = wants[Math.floor(randomPlayed / 5) % wants.length];
  const any = <T,>(xs: readonly T[]) => xs[Math.floor(Math.random() * xs.length)];
  if (kind === 'skins') {
    const skin = any(SKINS.filter((s) => s.id !== 'classic')).id;
    const trail = any(TRAILS.filter((t) => t.id !== 'classic')).id;
    return { ...next, tag: 'SKIN PREVIEW', sample: { kind, skin, trail } };
  }
  const pack = (Object.keys(MELODIES) as (keyof typeof MELODIES)[]).filter((m) => MELODIES[m].pack);
  return { ...next, spec: { ...next.spec, melody: any(pack) }, tag: 'MELODY PACK', sample: { kind } };
}

function nextItem(): FeedItem {
  catchUpDay();
  const next = withSample(queue.shift() ?? randomItem(lastKind, has('melodies')));
  if (queue.length === 0) {
    // Prepare the following sim while this one plays, so Next is instant.
    setTimeout(() => { if (queue.length === 0) queue.push(randomItem(next.spec.kind, has('melodies'))); }, 400);
  }
  return next;
}

function load(next: FeedItem, watchOnly = false): void {
  stopRecording(false);
  item = next;
  lastKind = next.spec.kind;
  sim = createSim(next.spec);
  renderer.reset();
  synth.setMelody(next.spec.melody);
  synth.minGap = next.spec.kind === 'multiply' ? 0.12 : 0.065;
  sinceResult = 0;
  cardShown = false;
  picked = null;
  el.result.hidden = true;
  el.submitSheet.hidden = true;
  el.shareDay.hidden = true;
  setUpsell(null);
  renderer.look = next.sample?.kind === 'skins' ? cleanLook(next.sample.skin, next.sample.trail) : ownLook();
  el.tag.hidden = !next.tag;
  el.tag.textContent = next.tag;
  if (next.spec.countries?.length) void preloadFlags().then(() => draw());
  if (watchOnly) start();
  else showPick();
  draw();
}

// ---- Pick ----------------------------------------------------------------------------------------------------

function showPick(): void {
  phase = 'pick';
  el.skip.hidden = true;
  el.pickTitle.textContent = pickPrompt(item.preview);
  // A challenge link: the friend's pick stays hidden until the result, so it can't be copied.
  el.pickNote.hidden = !item.challenge;
  el.options.classList.toggle('two', !isContest(item.spec.kind));
  el.options.replaceChildren(
    ...pickOptions(item.preview).map((o) => {
      const b = document.createElement('button');
      b.className = 'opt';
      b.style.setProperty('--c', o.color);
      if (o.flag) {
        const flag = document.createElement('span');
        flag.className = 'flag';
        flag.style.cssText = flagCss(o.flag);
        b.append(flag);
      } else if (isContest(item.spec.kind)) {
        const dot = document.createElement('span');
        dot.className = 'dot';
        b.append(dot);
      }
      const label = document.createElement('span');
      label.className = 'opt-label';
      label.textContent = o.label;
      b.append(label);
      b.addEventListener('click', () => {
        picked = o.key;
        tapHaptic();
        start();
      });
      return b;
    }),
  );
  el.pick.hidden = false;
  fitOptionLabels();
}

/**
 * Fits each pick button's label inside its button. Names wrap at spaces onto two lines at most and shrink a little if
 * needed. If any name would get too small beside its flag (AUSTRALIA on a 3-across iPhone row, LIECHTENSTEIN), every
 * button stacks its flag above the name to give the text the full width, then shrinks further if it must. A name still
 * too big at the smallest size breaks mid-word rather than run past the border.
 */
function fitOptionLabels(): void {
  if (el.pick.hidden) return;
  const labels = [...el.options.querySelectorAll<HTMLElement>('.opt-label')];
  const fit = (label: HTMLElement, minSize: number, lastResort: boolean): boolean => {
    label.style.fontSize = '';
    label.style.overflowWrap = '';
    const style = getComputedStyle(label);
    let size = parseFloat(style.fontSize);
    const lineHeight = parseFloat(style.lineHeight) / size;
    // The font's glyphs reach a little past one line-height, so two lines measure ~2.2 line-heights and three ~3.2.
    const tooBig = () => label.scrollWidth > label.clientWidth + 0.5 || label.scrollHeight > size * lineHeight * 2.5;
    while (size > minSize && tooBig()) {
      size -= 0.5;
      label.style.fontSize = `${size}px`;
    }
    if (!tooBig()) return true;
    if (lastResort) label.style.overflowWrap = 'anywhere';
    return false;
  };
  el.options.classList.remove('stacked');
  if (labels.map((l) => fit(l, 13, false)).every(Boolean)) return;
  el.options.classList.add('stacked');
  for (const l of labels) fit(l, 10.5, true);
}

function start(): void {
  synth.unlock();
  synth.setMuted(!store.settings.sound);
  el.pick.hidden = true;
  el.skip.hidden = false;
  phase = 'play';
  last = performance.now();
}

// ---- Result --------------------------------------------------------------------------------------------------

function onResult(): void {
  synth.chord();
}

function showCard(): void {
  cardShown = true;
  el.skip.hidden = true;
  const key = winningKey(sim);
  const r = sim.result!;
  const opts = pickOptions(sim);
  const winnerLabel = opts.find((o) => o.key === key)?.label ?? r.headline;
  if (picked) {
    const won = picked === key;
    const pts = pointsFor(sim);
    recordPick(won, pts, item.dailyKey);
    resultHaptic(won);
    if (won) {
      el.resultBig.textContent = `You called it! +${pts} ★`;
      el.resultSub.textContent = store.stats.streak > 1 ? `🔥 ${store.stats.streak} in a row` : resultLine();
      // A right call is the happiest moment in the app: ask on the second in a row or the third win
      // overall (three in a row was too rare to reach). The native side limits how often it shows,
      // and Apple and Google cap it again. Wait for the card to settle before the prompt.
      if (store.stats.streak === 2 || store.stats.wins === 3) setTimeout(askForReview, 1500);
    } else {
      const mine = opts.find((o) => o.key === picked)?.label ?? picked;
      const g = guessLine(sim);
      el.resultBig.textContent = 'Not this time';
      el.resultSub.textContent = g
        ? `It was ${sim.spec.kind === 'grow' ? `${g.value} bounces` : `${g.value.toFixed(1)} s`}. You said ${mine}.`
        : `${winnerLabel} won. You picked ${mine}.`;
    }
  } else {
    recordWatch(item.dailyKey);
    el.resultBig.textContent = r.headline;
    el.resultSub.textContent = resultLine();
  }
  if (item.challenge) el.resultSub.textContent = challengeLine(item.challenge, picked, key);
  updateScore();
  showDayDone();
  const s = item.sample;
  if (s?.kind === 'skins' && !has('skins')) {
    const skin = SKINS.find((x) => x.id === s.skin)?.name, trail = TRAILS.find((x) => x.id === s.trail)?.name;
    setUpsell(`That was ${skin} balls with a ${trail} trail.`, 'Skins & Trails', 'skins');
  } else if (s?.kind === 'melodies' && !has('melodies')) {
    setUpsell(`${MELODIES[item.spec.melody].name} is from the`, 'Melody Pack', 'melodies');
  }
  el.result.hidden = false;
}

/** One quiet line on the result card about the extra this sim just showed, or null to hide it. */
function setUpsell(text: string | null, name = '', focus: ProductId | null = null): void {
  el.upsell.hidden = !text;
  if (!text) return;
  el.upsell.replaceChildren(`${text} `, Object.assign(document.createElement('b'), { textContent: `${name} ✨` }));
  el.upsell.onclick = () => showShop(focus);
}

/** The day of the daily sim on screen, once its three dailies are all played (null otherwise). */
function finishedDay(): string | null {
  const date = item.dailyKey?.split('#')[0];
  return date && dayComplete(store.days[date]) ? date : null;
}

/** On a daily's result card, once that day's three are played: the day's squares and a button to share them. */
function showDayDone(): void {
  const date = finishedDay();
  el.shareDay.hidden = !date;
  if (!date) return;
  el.shareDay.replaceChildren(dayButton(date, 'Daily done'));
  el.shareDay.setAttribute('aria-label', dayLabel(date));
}

/** What the day button says to a screen reader, instead of reading out each colored square. */
function dayLabel(date: string): string {
  return `Share your daily result: ${store.days[date].called} of 3 called`;
}

/** "Daily done 🟩🟩🟥 Share", built from text nodes. */
function dayButton(date: string, label: string): DocumentFragment {
  const f = document.createDocumentFragment();
  f.append(node('span', '', label), node('span', 'squares', dayRow(store.days[date])), node('b', '', 'Share'));
  return f;
}

async function shareDay(date: string): Promise<void> {
  const log = store.days[date];
  if (!dayComplete(log)) return;
  tapHaptic();
  const res = await shareLink(dayShareText(date, log, dailyStreak(date)), SHARE_BASE);
  if (res === 'copied') toast('Result copied');
  else if (res === 'failed') toast('Could not share');
}

function resultLine(): string {
  const r = sim.result!;
  const t = `${r.seconds.toFixed(1)} s`;
  switch (sim.spec.kind) {
    case 'escape': return `${r.bounces} bounces · ${t}`;
    case 'grow': return r.completed === false ? `Didn't fill the ring · ${t}` : `Filled in ${t}`;
    case 'multiply': return `${sim.balls.length} balls in ${t}`;
    case 'blocks': return `${sim.balls.length} balls · ${t}`;
    case 'race': return `${t} · ${sim.teams.length} marbles`;
    default: return `${t} · ${sim.teams.length} balls`;
  }
}

function shareUrl(): string {
  const base = isNative || location.protocol === 'file:' ? SHARE_BASE : `${location.origin}${location.pathname}`;
  return `${base}?${specToParams(item.spec).toString()}`;
}

/**
 * Shares the sim. After a pick, the link carries it as a challenge: whoever opens it picks without seeing it, then
 * finds out who called it. The text never gives away the result.
 */
async function share(): Promise<void> {
  const key = winningKey(sim);
  let text = isContest(item.spec.kind) ? 'Can you guess the winner? 👀' : 'Over or under? Guess before you watch 👀';
  let url = shareUrl();
  if (picked) {
    text = picked === key ? 'I called this one 🔥 Can you beat me?' : 'This one got me. Can you call it? 👀';
    url += `&${CHALLENGE_PARAM}=${encodeURIComponent(picked)}`;
  }
  const res = await shareLink(text, url);
  if (res === 'copied') toast('Link copied');
  else if (res === 'failed') toast('Could not share');
}

let toastTimer = 0;
function toast(msg: string, ms = 1800): void {
  el.toast.textContent = msg;
  el.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (el.toast.hidden = true), ms);
}

// ---- Video export ----------------------------------------------------------------------------------------------

/** How long a recording runs after the result: the outro, plus the end card for free exports. */
function recordingTail(): number {
  return outroSeconds() + 0.5 + (has('hd') ? 0 : END_CARD_SECONDS);
}

/** endCardAt: seconds since the result while recording (the card shows after the outro); omitted for pictures. */
function exportView(time: number, endCardAt?: number): View {
  const free = !has('hd');
  const view: View = {
    title: item.title, hideContestants: false, showResult: phase === 'result', time, watermark: free ? WATERMARK : undefined,
  };
  if (free && endCardAt !== undefined && phase === 'result') {
    const alpha = (endCardAt - outroSeconds() - 0.5) / END_CARD_FADE;
    if (alpha > 0) view.endCard = { ...END_CARD, alpha: Math.min(1, alpha) };
  }
  return view;
}

async function saveVideo(): Promise<void> {
  const mime = recordingMime();
  const canvas = document.createElement('canvas');
  canvas.className = 'export-canvas';
  document.body.append(canvas);
  const r = new Renderer(canvas);
  r.reducedMotion = store.settings.reducedMotion;
  r.resize(has('hd') ? HD_EXPORT_WIDTH : EXPORT_WIDTH, 1);
  // Your own look: a SKIN PREVIEW sim shows the skin on screen, but saved videos only use skins you own.
  r.look = ownLook();
  const picture = async (why: string) => {
    // No video recording here: save a picture of the result and share the link instead.
    r.draw(sim, exportView(performance.now() / 1000));
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
    canvas.remove();
    if (blob) await deliverFile(blob, `orbit-arena-${item.spec.kind}-${item.spec.seed}.png`);
    toast(why, 3200);
    await share();
  };
  if (!mime) {
    await picture("This device can't record video, so here's a picture. The link replays the run.");
    return;
  }
  synth.unlock();
  // Start the recorder before changing the screen: if it can't start, the result card and its buttons stay.
  let rec: VideoRecorder;
  try {
    rec = new VideoRecorder(canvas, synth.recordStream(), mime);
  } catch {
    await picture("Video recording didn't start here, so here's a picture. The link replays the run.");
    return;
  }
  rec.onError = () => abortRecording('The video stopped recording. Try again in a moment.');
  if (!store.settings.sound) toast('Sound is off, so the video will be silent');
  // Replay the run from the start onto the export canvas while recording it.
  sim = createSim(item.spec);
  renderer.reset();
  synth.setMelody(item.spec.melody);
  sinceResult = 0;
  cardShown = true;
  el.result.hidden = true;
  el.skip.hidden = true;
  phase = 'play';
  last = performance.now();
  recording = { rec, renderer: r, canvas, started: performance.now() };
  el.rec.hidden = false;
}

function stopRecording(keep: boolean): void {
  const r = recording;
  if (!r) return;
  recording = null;
  el.rec.hidden = true;
  if (!keep) {
    r.rec.cancel();
    r.canvas.remove();
    return;
  }
  // The sim this video is of: the player may move on to another one before the file is delivered.
  const of = item;
  void r.rec.stop().then(async (blob) => {
    r.canvas.remove();
    const res = await deliverFile(blob, `orbit-arena-${of.spec.kind}-${of.spec.seed}.${fileExtension(blob.type)}`);
    if (res === 'saved') toast('Video saved');
    else if (res === 'failed') toast('Could not save the video');
    else if (res === 'unknown') toast("The app didn't confirm the video. Try again if it didn't open.", 3200);
    if ((res === 'shared' || res === 'saved') && !has('hd') && item === of) {
      setUpsell('Saved in 720p with the watermark. 1080p, no watermark or end card:', 'HD Export', 'hd');
    }
  }, () => {
    r.canvas.remove();
    toast('Could not save the video');
  });
}

/** Ends a recording without a video (cancelled, failed, or the app went to the background) and shows the result. */
function abortRecording(message?: string): void {
  if (!recording) return;
  stopRecording(false);
  while (!sim.result) sim.stepFrame();
  phase = 'result';
  sinceResult = 3;
  el.result.hidden = false;
  if (message) toast(message, 3000);
}

// ---- Submit ----------------------------------------------------------------------------------------------------

function updateYaml(): void {
  el.yaml.textContent = specToYaml(item.spec, el.credit.value, shareUrl());
}

function openSubmit(): void {
  el.submitSheet.classList.remove('typing');
  el.result.hidden = true;
  el.submitSheet.hidden = false;
  updateYaml();
}

// ---- Builder ---------------------------------------------------------------------------------------------------

function showBuilder(initial: Spec | null): void {
  setMenu(false);
  setPanel(el.builder, true);
  openBuilder(el.builder, initial, playBuilt, () => setPanel(el.builder, false), showShop);
}

// ---- Extras ----------------------------------------------------------------------------------------------------

/** Skins and trails show only while Skins & Trails is owned. */
function ownLook() {
  return has('skins') ? cleanLook(store.settings.skin, store.settings.trail) : CLASSIC;
}

function applyLook(): void {
  // A skin preview keeps its look until the next sim.
  if (item?.sample?.kind !== 'skins' || has('skins')) renderer.look = ownLook();
  draw();
}

function showShop(focus: ProductId | null = null): void {
  setMenu(false);
  setPanel(el.shop, true);
  openShop(el.shop, focus, { onLook: applyLook, toast, openExternal }, () => {
    setPanel(el.shop, false);
    // The sandbox may be open underneath: redraw it so new unlocks (melodies, slots) show.
    if (!el.builder.hidden) showBuilder(null);
  });
}

function playBuilt({ spec, fit }: BuildResult): void {
  setPanel(el.builder, false);
  toast('Setting up your sim…');
  // Let the toast paint before the (blocking) seed search.
  setTimeout(() => {
    const start = Math.floor(Math.random() * 1_000_000);
    let preview: Sim;
    let seed = start;
    if (fit) {
      const found = pickSeedWithin(spec, start, 1200);
      seed = found.seed;
      preview = found.sim;
      if (!found.fits) toast('No run fit the time window with these settings, so here is the closest one', 3000);
    } else {
      preview = dryRun({ ...spec, seed });
    }
    const full: Spec = { ...spec, seed };
    load({ spec: full, title: defaultTitle(full), tag: 'YOUR SIM', preview }, true);
  }, 30);
}

// ---- Loop ----------------------------------------------------------------------------------------------------

let last = performance.now();
let acc = 0;

function outroSeconds(): number {
  if (sim instanceof RaceSim) return sim.finished.length >= sim.teams.length ? 1.2 : 4;
  return 2.2;
}

function tick(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (phase === 'play' || phase === 'result') {
    acc += dt;
    let steps = 0;
    while (acc >= 1 / FPS && steps < 4) {
      acc -= 1 / FPS;
      steps++;
      const events = sim.stepFrame();
      renderer.track(sim, events);
      recording?.renderer.track(sim, events);
      for (const e of events) {
        if (e.type === 'bounce') synth.bounce(sim.seconds, e.strength);
        else if (e.type === 'out') synth.thud();
        else if (e.type === 'result') onResult();
      }
      if (sim.result && phase === 'play') phase = 'result';
    }
    if (steps === 4) acc = 0;
    if (phase === 'result') {
      sinceResult += dt;
      if (recording) {
        if (sinceResult > recordingTail()) {
          stopRecording(true);
          el.result.hidden = false;
        }
      } else if (!cardShown && sinceResult > Math.min(1.2, outroSeconds())) {
        showCard();
      }
    }
  }
  draw(now / 1000);
  if (recording) {
    recording.renderer.draw(sim, exportView(now / 1000, sinceResult));
    el.recTime.textContent = `REC ${((now - recording.started) / 1000).toFixed(1)} s`;
  }
  requestAnimationFrame(tick);
}

function draw(time = performance.now() / 1000): void {
  if (!sim) return;
  renderer.draw(sim, {
    title: item.title,
    hideContestants: phase === 'pick' && sim instanceof RaceSim,
    showResult: phase === 'result',
    time,
  });
}

// ---- Chrome ----------------------------------------------------------------------------------------------------

function updateScore(): void {
  el.points.textContent = `★ ${store.stats.points}`;
  el.streak.textContent = `🔥 ${store.stats.streak}`;
  const s = store.stats;
  el.stats.replaceChildren(
    ...([
      [s.points, 'points'], [s.streak, 'streak'], [s.best, 'best streak'],
      [s.picks, 'picks'], [s.wins, 'called it'], [`${winRate()}%`, 'win rate'],
    ] as const).map(([v, k]) => stat(v, k)),
  );
  updateDaily();
}

/** Built from text nodes, never HTML strings: the numbers come from the saved game. */
function node<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

function stat(value: string | number, label: string): HTMLDivElement {
  const d = node('div', 'stat');
  d.append(node('b', '', String(value)), node('span', '', label));
  return d;
}

function updateDaily(): void {
  const today = dateKey();
  const log = store.days[today];
  const streak = dailyStreak(today);
  const week = recentDays(today, 7).reverse();
  const days = node('div', 'days');
  for (const { date, log: d } of week) {
    const cls = !d ? '' : d.played >= 3 ? (d.called === 3 ? 'perfect' : 'done') : 'part';
    const dot = node('span', `day ${cls}`.trim(), date.slice(8));
    dot.title = `${date}: ${d ? `${d.called}/3 called` : 'not played'}`;
    days.append(dot);
  }
  const stats = node('div', 'stats');
  stats.append(
    stat(log ? `${log.called}/${log.played}` : '0/0', 'today'),
    stat(streak, 'day streak'),
    stat(log ? log.points : 0, 'points today'),
  );
  const parts: HTMLElement[] = [node('p', 'small', 'Three new sims every day, the same for everyone.'), stats, days];
  if (dayComplete(log)) {
    const btn = node('button', 'day-done');
    btn.append(dayButton(today, 'Today'));
    btn.setAttribute('aria-label', dayLabel(today));
    btn.addEventListener('click', () => void shareDay(today));
    parts.push(btn);
  }
  const best = bestDays(5);
  if (best.length) {
    const ol = node('ol', 'best');
    best.forEach(({ date, log: d }, i) => {
      const li = node('li');
      li.append(node('span', '', `${i + 1}. ${date}`), node('b', '', `${d.called}/3 · ★ ${d.points}`));
      ol.append(li);
    });
    parts.push(node('h4', '', 'Your best days'), ol);
  }
  el.daily.replaceChildren(...parts);
}

function updateSound(): void {
  el.sound.innerHTML = store.settings.sound ? ICON_SOUND : ICON_MUTE;
  el.sound.setAttribute('aria-label', store.settings.sound ? 'Sound on' : 'Sound off');
  el.optSound.checked = store.settings.sound;
  synth.setMuted(!store.settings.sound);
}

/** On wide landscape screens the menu is a sidebar that's always there; on phones and portrait iPads it slides in
 * over the game. 4:3 or wider, so an on-screen keyboard shrinking a portrait tablet's height can't flip it. Keep the
 * query the same as the side-panel media query in style.css. */
const wideLayout = typeof matchMedia === 'function' ? matchMedia('(min-width: 960px) and (min-aspect-ratio: 4/3)') : null;

function setMenu(open: boolean): void {
  const wasOpen = el.drawer.classList.contains('open');
  el.drawer.classList.toggle('open', open);
  el.scrim.hidden = !open;
  syncDrawer();
  if (open && !wasOpen && !wideLayout?.matches) el.menuClose.focus();
  else if (!open && wasOpen && el.drawer.contains(document.activeElement)) el.menuBtn.focus();
}

/** A closed phone menu sits off screen: keep keyboard and screen-reader focus out of it. */
function syncDrawer(): void {
  const open = el.drawer.classList.contains('open');
  // Also inert while a full-screen panel covers it (setPanel), e.g. after an iPad rotates under an open panel.
  el.drawer.inert = (!open && !wideLayout?.matches) || !el.builder.hidden || !el.shop.hidden;
  el.menuBtn.setAttribute('aria-expanded', String(open));
}

/** Where focus was before a panel (Build your own, Extras) opened, to put it back when the panel closes. */
const panelReturn = new Map<HTMLElement, HTMLElement | null>();

/** Opens or closes a full-screen panel: focus moves into it, and everything behind it is out of reach until it closes. */
function setPanel(panel: HTMLElement, open: boolean): void {
  if (open && panel.hidden) panelReturn.set(panel, document.activeElement as HTMLElement | null);
  panel.hidden = !open;
  const anyOpen = !el.builder.hidden || !el.shop.hidden;
  for (const child of Array.from(el.app.children) as HTMLElement[]) {
    if (child === el.builder || child === el.shop || child === el.toast) continue;
    child.inert = anyOpen;
  }
  if (!anyOpen) syncDrawer();
  if (open) {
    const top = el.shop.hidden ? el.builder : el.shop;
    requestAnimationFrame(() => top.querySelector<HTMLElement>('.panel-head button')?.focus());
  } else {
    const back = panelReturn.get(panel);
    panelReturn.delete(panel);
    if (back?.isConnected && !back.closest('[inert]')) back.focus();
  }
}

/**
 * Android's back button: closes the top screen (Extras, the sandbox, the menu, the submit sheet) and returns true,
 * or returns false when nothing is open so the app can close. Called by the native app (mobile/App.tsx).
 */
function goBack(): boolean {
  const closeButton = (panel: HTMLElement) => panel.querySelector<HTMLButtonElement>('.panel-head button');
  if (!el.shop.hidden) closeButton(el.shop)?.click();
  else if (!el.builder.hidden) closeButton(el.builder)?.click();
  else if (el.drawer.classList.contains('open')) setMenu(false);
  else if (!el.submitSheet.hidden) el.submitClose.click();
  else return false;
  return true;
}
(window as Window & { __orbitBack?: () => boolean }).__orbitBack = goBack;

function wire(): void {
  el.menuBtn.innerHTML = ICON_MENU;
  el.buildBtn.innerHTML = ICON_BUILD;
  el.watch.addEventListener('click', () => { picked = null; start(); });
  el.skip.addEventListener('click', () => {
    // Fast-forward to the result (headless), then show it.
    while (!sim.result) sim.stepFrame();
    renderer.reset();
    phase = 'result';
    sinceResult = 2;
    onResult();
  });
  el.replay.addEventListener('click', () => load(item, true));
  el.next.addEventListener('click', () => load(nextItem()));
  el.share.addEventListener('click', () => void share());
  el.shareDay.addEventListener('click', () => {
    const date = finishedDay();
    if (date) void shareDay(date);
  });
  el.video.addEventListener('click', () => void saveVideo());
  el.recCancel.addEventListener('click', () => abortRecording());
  // A recording can't keep up in the background (no frames are drawn), so leaving the app cancels it.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) abortRecording('Video cancelled because the app was in the background.');
    else {
      catchUpDay();
      updateScore();
    }
  });
  el.remix.addEventListener('click', () => showBuilder(item.spec));
  el.buildBtn.addEventListener('click', () => showBuilder(null));
  el.submit.addEventListener('click', openSubmit);
  el.credit.addEventListener('input', updateYaml);
  // The keyboard covers the bottom of the screen on phones: once you start on the nickname, the sheet sits at the
  // top until it closes. (Moving it back on blur would shift Done or Copy spec away from the finger mid-tap.)
  el.credit.addEventListener('focus', () => el.submitSheet.classList.add('typing'));
  el.copyYaml.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(el.yaml.textContent ?? '');
      toast('Spec copied. Paste it in a comment or DM to @orbit_arena');
    } catch {
      toast('Could not copy');
    }
  });
  el.shareSim.addEventListener('click', async () => {
    const who = cleanCredit(el.credit.value);
    const res = await shareLink(`My Orbit Arena sim${who ? ` by ${who}` : ''} 🌀 Feature it?`, shareUrl());
    if (res === 'copied') toast('Link copied');
  });
  el.submitClose.addEventListener('click', () => {
    el.submitSheet.hidden = true;
    el.result.hidden = false;
  });
  el.sound.addEventListener('click', () => {
    updateStore((s) => (s.settings.sound = !s.settings.sound));
    synth.unlock();
    updateSound();
  });
  el.optSound.addEventListener('change', () => {
    updateStore((s) => (s.settings.sound = el.optSound.checked));
    updateSound();
  });
  el.optMotion.addEventListener('change', () => {
    updateStore((s) => (s.settings.reducedMotion = el.optMotion.checked));
    renderer.reducedMotion = store.settings.reducedMotion;
  });
  el.menuBtn.addEventListener('click', () => setMenu(true));
  el.extrasBtn.addEventListener('click', () => showShop());
  el.menuClose.addEventListener('click', () => setMenu(false));
  el.scrim.addEventListener('click', () => setMenu(false));
  if (isNative) {
    // Open links (socials, privacy) in the system browser rather than inside the app's web view.
    el.drawer.querySelectorAll<HTMLAnchorElement>('a[href]').forEach((a) =>
      a.addEventListener('click', (ev) => { ev.preventDefault(); openExternal(a.href); }),
    );
  }
  window.addEventListener('resize', layout);
  // Rotating an iPad crosses this breakpoint: close the phone menu so it doesn't come back on the next rotation, and
  // move focus out of the sidebar before it becomes an inert off-screen drawer.
  wideLayout?.addEventListener('change', () => {
    if (el.drawer.contains(document.activeElement)) el.menuBtn.focus();
    setMenu(false);
  });
  syncDrawer();
  new ResizeObserver(layout).observe(el.stage);
}

async function boot(): Promise<void> {
  initShop();
  await loadStore();
  applyLook();
  onShopChange(applyLook);
  renderer.reducedMotion = store.settings.reducedMotion;
  el.optMotion.checked = store.settings.reducedMotion;
  el.version.textContent = `v${__APP_VERSION__}`;
  wire();
  updateScore();
  updateSound();
  // The app couldn't write to the device's storage (it's full, say): progress since then may not last.
  onSaveFailed(() => toast("Couldn't save on this device. Free up some space so your progress is kept.", 3600));
  // Another tab saved: show its score and settings here too.
  onStoreSync(() => {
    updateScore();
    updateSound();
    applyLook();
    renderer.reducedMotion = store.settings.reducedMotion;
    el.optMotion.checked = store.settings.reducedMotion;
  });
  try {
    await Promise.race([document.fonts.load(`700 40px ${FONT}`), new Promise((r) => setTimeout(r, 1200))]);
  } catch {
    // Fall back to system fonts.
  }
  buildQueue();
  load(nextItem());
  layout();
  void document.fonts.ready.then(fitOptionLabels);
  requestAnimationFrame(tick);
  if (!isNative && 'serviceWorker' in navigator && import.meta.env.PROD) {
    void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {});
  }
}

void boot();
