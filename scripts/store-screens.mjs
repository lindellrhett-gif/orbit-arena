// App Store screenshots at the 6.9-inch size (1320x2868): npm run build && node scripts/store-screens.mjs [outDir]
// Each shot is taken plain into [outDir]/raw, then framed under a caption into [outDir] (the ones to upload). The
// caption is what search shoppers read: the first three shots show in search results, and Apple reads caption
// text for search too, so captions lead with the words people search (marble race, flag battle, ball escape).
// A 440x956 phone at 3x with the iPhone's safe areas added by hand (Chromium has no notch). The Extras shot runs
// the page as the app does, with example prices, so the cards show prices rather than "In the app".
// Google Play: node scripts/store-screens.mjs screens/play/phone android  (1080x1920, 9:16: Play allows at most
// 2:1, so the iPhone shots don't fit; a 360x640 phone at 3x with an Android status bar's space).
// iPad: node scripts/store-screens.mjs screens/store-ipad ipad [lang]  (the 13-inch size, 2064x2752: a 1032x1376
// iPad in portrait at 2x with its status bar and home indicator space; App Store Connect scales them for smaller iPads).
// Translated captions: add a language, e.g. node scripts/store-screens.mjs screens/store-ja ios ja (or android ja).
// The app itself stays in English; only the caption above each shot changes. Japanese needs a Japanese system font
// (Hiragino on a Mac; fonts-noto-cjk on Linux).
import { chromium } from 'playwright';
import { mkdirSync, readFileSync } from 'node:fs';
import { preview } from 'vite';

const out = process.argv[2] ?? 'screens/store';
const android = process.argv[3] === 'android';
const ipad = process.argv[3] === 'ipad';
const lang = process.argv[4] ?? 'en';
mkdirSync(`${out}/raw`, { recursive: true });
const server = await preview({ preview: { port: 4180 }, logLevel: 'error' });
const base = server.resolvedUrls.local[0];
const SAFE = android
  ? '#app { padding-top: 24px !important; } .panel { padding-top: 36px !important; }'
  : ipad
  ? '#app { padding-top: 24px !important; padding-bottom: 20px !important; } .panel { padding-top: 36px !important; }'
  : '#app { padding-top: 62px !important; padding-bottom: 34px !important; } .panel { padding-top: 74px !important; }';
const PRICES = { everything: '$4.99', hd: '$2.99', skins: '$1.99', melodies: '$0.99', slots: '$0.99' };

const browser = await chromium.launch();
const viewport = android ? { width: 360, height: 640 } : ipad ? { width: 1032, height: 1376 } : { width: 440, height: 956 };
const context = await browser.newContext({ viewport, deviceScaleFactor: ipad ? 2 : 3, isMobile: true, hasTouch: true });

async function open(query, { native = false } = {}) {
  const page = await context.newPage();
  if (native) {
    await page.addInitScript((android) => {
      window.__ORBIT_NATIVE__ = { saved: {}, owned: [], platform: android ? 'android' : 'ios' };
      window.ReactNativeWebView = { postMessage() {} };
    }, android);
  }
  await page.goto(`${base}${query ? `?${query}` : ''}`);
  // The "SHARED SIM" tag is there because each shot opens a share link; a store shopper wouldn't see it.
  await page.addStyleTag({ content: `${SAFE} #tag { display: none !important; }` });
  return page;
}

// [file, headline, line under it] for each language. Search results show the first three shots (or the preview
// video and two shots), so those carry the hook in the shopper's own language.
const CAPTIONS_BY_LANG = {
  en: {
    '1-pick': ['Pick the winner', 'Marble races, flag battles & more'],
    '2-race': ['Marble races', '7 kinds of satisfying sims'],
    '3-escape': ['Ball escape', 'Every bounce plays a melody'],
    '4-result': ['Country flag battles', 'Keep your streak: 3 new sims a day'],
    '5-build': ['Make satisfying videos', 'Build a sim, save it, share it'],
    '6-extras': ['No ads. No account.', 'Optional one-time extras'],
  },
  ja: {
    '1-pick': ['勝者を予想しよう', 'マーブルレースや国旗バトル'],
    '2-race': ['マーブルレース', '7種類の気持ちいいシミュレーション'],
    '3-escape': ['リングから脱出できる？', '跳ねるたびにメロディが鳴る'],
    '4-result': ['国旗バトル', '連続正解をつなげよう'],
    '5-build': ['自分だけのシムを作ろう', '動画で保存して、どこでもシェア'],
    '6-extras': ['広告なし・登録不要', '追加コンテンツは買い切り'],
  },
  es: {
    '1-pick': ['Elige al ganador', 'Canicas, banderas y más'],
    '2-race': ['Carrera de canicas', '7 tipos de simulaciones satisfactorias'],
    '3-escape': ['¿Podrá escapar?', 'Cada rebote toca una melodía'],
    '4-result': ['Batalla de banderas', 'Mantén tu racha cada día'],
    '5-build': ['Crea tu simulación', 'Guarda el video y compártelo donde quieras'],
    '6-extras': ['Sin anuncios. Sin cuenta.', 'Extras opcionales de pago único'],
  },
};
const CAPTIONS = CAPTIONS_BY_LANG[lang];
if (!CAPTIONS) throw new Error(`No captions for "${lang}". Have: ${Object.keys(CAPTIONS_BY_LANG).join(', ')}`);

const shots = [
  ['1-pick', 'v=1&k=battle&s=7&m=canon&colors=red,blue,green,yellow,orange,purple', async (p) => {
    await p.waitForSelector('#pick:not([hidden])');
    await p.waitForTimeout(500);
  }],
  ['2-race', 'v=1&k=race&s=7&m=greensleeves&colors=red,blue,green,yellow,orange,purple', async (p) => {
    await p.waitForSelector('#pick:not([hidden])');
    await p.locator('.opt', { hasText: /BLUE/ }).first().click();
    await p.waitForTimeout(9000);
  }],
  ['3-escape', 'v=1&k=escape&s=7&m=mountain_king&rings=6', async (p) => {
    await p.waitForSelector('#pick:not([hidden])');
    await p.locator('.opt', { hasText: /Under/i }).first().click();
    await p.waitForTimeout(5000);
  }],
  ['4-result', 'v=1&k=battle&s=7&m=nachtmusik&countries=us,br,jp,de,in,mx', async (p) => {
    await p.waitForSelector('#pick:not([hidden])');
    await p.locator('.opt').first().click();
    await p.waitForSelector('#result:not([hidden])', { timeout: 120_000 });
    await p.waitForTimeout(500);
  }],
  ['5-build', '', async (p) => {
    await p.waitForTimeout(1500);
    await p.click('#build-btn');
    await p.waitForTimeout(500);
  }],
  ['6-extras', '', async (p) => {
    await p.waitForTimeout(1500);
    await p.evaluate((prices) => window.__orbitFromNative?.({ type: 'iap-state', ready: true, owned: [], prices }), PRICES);
    await p.click('#menu-btn');
    await p.waitForTimeout(300);
    await p.click('#extras-btn');
    await p.waitForTimeout(600);
    await p.locator('#shop .chip-btn', { hasText: 'Planet' }).click();
    await p.locator('#shop .chip-btn', { hasText: 'Comet' }).click();
    // Tapping the chips scrolls the shorter Android screen down to them; show the prices instead.
    if (android) await p.evaluate(() => document.querySelector('#shop')?.scrollTo(0, 0));
    await p.waitForTimeout(2500);
  }, true],
];

for (const [name, query, act, native] of shots) {
  const page = await open(query, { native });
  await act(page);
  // A player a few days in, not a first launch at zero.
  await page.evaluate(() => {
    document.querySelector('#points').textContent = '★ 420';
    document.querySelector('#streak').textContent = '🔥 6';
  });
  await page.screenshot({ path: `${out}/raw/${name}.png` });
  await page.close();
  await frame(name);
  console.log(`${out}/${name}.png`);
}
async function frame(name) {
  const [title, sub] = CAPTIONS[name];
  const shot = readFileSync(`${out}/raw/${name}.png`).toString('base64');
  const font = (w) => readFileSync(`node_modules/@fontsource/saira-semi-condensed/files/saira-semi-condensed-latin-${w}-normal.woff2`).toString('base64');
  const W = viewport.width, H = viewport.height;
  // Caption sizes follow the width on phones; the wider iPad page sizes them as if it were phone-shaped.
  const T = ipad ? Math.min(W, H * 0.47) : W;
  const page = await context.newPage();
  await page.setContent(`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>
    @font-face { font-family: S; font-weight: 800; src: url(data:font/woff2;base64,${font(800)}); }
    @font-face { font-family: S; font-weight: 500; src: url(data:font/woff2;base64,${font(500)}); }
    html, body { margin: 0; width: ${W}px; height: ${H}px; overflow: hidden; }
    body { background: radial-gradient(120% 60% at 50% 0%, #2a1650 0%, #07080e 60%); color: #f2f3ff;
      font-family: S, 'Hiragino Sans', 'Noto Sans CJK JP', sans-serif;
      display: flex; flex-direction: column; align-items: center; }
    h1 { margin: ${H * 0.055}px 20px 0; font-size: ${T * 0.082}px; font-weight: 800; line-height: 1.05; text-align: center;
      background: linear-gradient(90deg, #ff4fd8, #8b5cff 55%, #38bdf8); -webkit-background-clip: text; color: transparent; }
    p { margin: ${H * 0.012}px 20px 0; font-size: ${T * 0.048}px; font-weight: 500; color: rgba(242,243,255,.75); text-align: center; }
    img { margin-top: ${H * 0.035}px; height: ${H * (android ? 0.7 : 0.76)}px; border-radius: ${T * 0.07}px;
      box-shadow: 0 0 0 2px rgba(255,255,255,.14), 0 0 ${T * 0.12}px rgba(139,92,255,.45); }
  </style><h1>${title}</h1><p>${sub}</p><img src="data:image/png;base64,${shot}">`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${out}/${name}.png` });
  await page.close();
}

await browser.close();
server.httpServer.close();
