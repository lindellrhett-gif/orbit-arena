// App Store header asset (the wide image at the top of the product page and in search results), 3840x1646:
// npm run build && node scripts/store-header.mjs [out.png]
// Three live sims are captured mid-run from the web build, then set under a headline. Apple crops the image
// differently per device (on iPhone only about x 300-3260 shows, under the back and share buttons), so everything
// sits in the middle 2650 px, a little below center, and the edges are only background.
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { preview } from 'vite';

const out = process.argv[2] ?? 'screens/store/header.png';
const server = await preview({ preview: { port: 4182 }, logLevel: 'error' });
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 440, height: 956 }, deviceScaleFactor: 3 });

// [share-link query, pick button text, seconds to let it run]
const SIMS = [
  ['v=1&k=escape&s=7&m=mountain_king&rings=6', /Under/i, 5],
  ['v=1&k=battle&s=7&m=nachtmusik&countries=us,br,jp,de,in,mx,ar,fr', null, 6],
  ['v=1&k=multiply&s=3&m=canon', /Over/i, 14],
];

const shots = [];
for (const [query, pick, seconds] of SIMS) {
  const page = await context.newPage();
  await page.goto(`${base}?${query}`);
  await page.waitForSelector('#pick:not([hidden])');
  await page.locator('.opt', pick ? { hasText: pick } : {}).first().click();
  await page.waitForTimeout(seconds * 1000);
  shots.push((await page.locator('#canvas').screenshot()).toString('base64'));
  await page.close();
}

const font = (w) => readFileSync(`node_modules/@fontsource/saira-semi-condensed/files/saira-semi-condensed-latin-${w}-normal.woff2`).toString('base64');
const W = 3840, H = 1646;
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
await page.setContent(`<!doctype html><style>
  @font-face { font-family: S; font-weight: 800; src: url(data:font/woff2;base64,${font(800)}); }
  @font-face { font-family: S; font-weight: 500; src: url(data:font/woff2;base64,${font(500)}); }
  html, body { margin: 0; width: ${W}px; height: ${H}px; overflow: hidden; }
  body { font-family: S, sans-serif; color: #f2f3ff; display: flex; align-items: center; justify-content: center; gap: 90px; padding-top: 110px; box-sizing: border-box;
    background: radial-gradient(60% 90% at 50% 45%, #2a1650 0%, #120c26 45%, #07080e 100%); }
  .text { width: 780px; }
  h1 { margin: 0; font-size: 160px; font-weight: 800; line-height: 0.98;
    background: linear-gradient(90deg, #ff4fd8, #8b5cff 55%, #38bdf8); -webkit-background-clip: text; color: transparent; }
  p { margin: 32px 0 0; font-size: 62px; font-weight: 500; line-height: 1.2; color: rgba(242,243,255,.78); }
  .sims { display: flex; gap: 36px; align-items: center; }
  .sims img { height: 960px; border-radius: 40px; box-shadow: 0 0 0 3px rgba(255,255,255,.12), 0 0 140px rgba(139,92,255,.4); }
  .sims img:nth-child(2) { height: 1040px; }
</style>
<div class="text"><h1>Pick the winner.</h1><p>Satisfying physics sims, and every bounce plays a melody.</p></div>
<div class="sims">${shots.map((s) => `<img src="data:image/png;base64,${s}">`).join('')}</div>`);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: out });
console.log(out);
await browser.close();
server.httpServer.close();
