# Orbit Arena

Satisfying physics sims you can play: pick a color, a country or a marble (or guess over/under), watch the run,
build your own, save it as a video and share it. Every bounce plays the next note of a public-domain melody. Companion app to the Orbit Arena channels
([YouTube](https://www.youtube.com/@orbit_arena) · [TikTok](https://www.tiktok.com/@orbit_arena) ·
[Instagram](https://www.instagram.com/orbitarena_/)).

- **Web:** https://lindellrhett-gif.github.io/orbit-arena/ (installable PWA, works offline)
- **iOS:** [App Store](https://apps.apple.com/app/id6828600863) (Expo app in `mobile/`, built with EAS, see below)
- **Android:** [Google Play](https://play.google.com/store/apps/details?id=com.rhettlindell.orbitarena) (same Expo app)

## Develop

Needs Node 22.

```bash
npm install
npm run dev          # http://localhost:5173
npm test             # unit + determinism tests (Node)
npm run build        # typecheck + production build into dist/
```

Other scripts:

| Command | What it does |
|---|---|
| `npm run test:browsers` | Runs the determinism cases in Chromium, Firefox and WebKit and compares with the Node snapshots |
| `npm run snapshots:update` | Re-records determinism snapshots. Only after an intended physics change; then also run `npm run daily` |
| `npm run daily [start] [days]` | Pre-computes daily sim seeds into `src/data/daily.json` (defaults: today, 430 days) |
| `node scripts/screens.mjs <dir>` | Phone-size screenshots of every kind (after `npm run build`) |
| `node tests/browser/perf.mjs 4` | 150-ball stress test with a 4x CPU slowdown |
| `npx vite-node scripts/survey.ts battle 30` | Run lengths per kind, for tuning |
| `npm run flags` | Re-packs the flag sprite sheet from flag-icons |
| `npm run build:native` | Builds the single-file game for the iOS app into `mobile/src/webApp.ts` |
| `npm run licenses` | Regenerates `public/licenses.html` (open-source notices) after dependency changes |
| `node scripts/store-screens.mjs` | App Store screenshots at 1320x2868 into `screens/store/` (after `npm run build`); the store text is in `docs/APP_STORE.md` |
| `npm run dev`, then `?unlock=all` | Local testing with every extra unlocked (dev server only, never in a build) |
| `npx vite-node scripts/link-to-yaml.ts "<link>" [credit]` | Turns a viewer's share link into an orbit.py-style spec (for the channel) |

## iOS (Expo + EAS)

The iOS app in `mobile/` is an Expo SDK 57 app: a full-screen WebView showing the game, bundled as one offline HTML
file (`mobile/src/webApp.ts`, generated), plus native haptics, the share sheet, durable storage and silent-switch audio.
It builds, signs and submits with EAS from Windows, like Rust Strength.

After changing the web app, regenerate the bundled game and commit it (CI fails if it's stale):

```bash
npm run build:native
```

First time only, from `mobile/`:

```bash
npm install
npx eas-cli@latest init
```

`eas init` links the project to your Expo account and writes its `projectId` into `app.json`. The bundle ID
`com.rhettlindell.orbitarena` is new, so the first build needs the one interactive Apple sign-in that lets EAS create
the identifier and provisioning profile. After that, answer **No** to the Apple login prompt and EAS reuses the stored
credentials.

Build and submit (from `mobile/`):

```bash
npx eas-cli@latest build --platform ios --profile production
```

```bash
npx eas-cli@latest submit --platform ios --latest
```

`mobile/eas.json` holds the app's App Store Connect ID (`ascAppId`), and EAS keeps the App Store Connect API key on its
servers, so submit needs no Apple login and no key on this machine. Add `--non-interactive` so it never prompts for
one (it then skips the TestFlight group check; the group already exists). Each upload needs a new build number, which
`autoIncrement` handles on every production build. `--profile development` builds a dev client for your iPhone;
`--profile preview` an internal build.

## How it works

- `src/sim/`: the deterministic engine. `physics.ts` (contacts), `base.ts` (the Sim class), `kinds/*.ts` (escape,
  battle, grow, multiply, race, orbit, blocks), `dmath.ts` (bit-exact trig), `rng.ts` (seeded sfc32), `seeds.ts`
  (seed search), `spec.ts` (spec format and share links). A run is fully determined by its spec and seed.
- `src/render/`: Canvas 2D drawing in the channel's look (1080x1920 logical canvas).
- `src/audio/`: Web Audio synth and the public-domain melodies.
- `src/app/`: feed (daily + random sims, picks), builder (sandbox), export (video), submit (YAML), on-device store,
  the bridge to the iOS app, and the extras (`shop.ts` for unlocks and purchases, `shopView.ts` for the screen).
- `src/render/looks.ts`: ball skins and trail effects (drawing only).
- `mobile/`: the Expo iOS app (`App.tsx` is the native side of the bridge).
- `docs/DECISIONS.md`: why things are built this way.

## Rules

- Melodies: public domain only, synthesized in the app. No modern, film or game music, even "just the notes".
- Points are a score only: nothing is wagered, bought or spent.
- Extras (iOS, one-time purchases through Apple) change looks and what you can make, never the physics, picks or
  points. Shared sims always play in full. No ads, no loot boxes, nothing random for sale.
- No personal data, no accounts, no tracking. See `public/privacy.html`.
- Flags: flag-icons (MIT), see `src/assets/flags/SOURCE.md`.
