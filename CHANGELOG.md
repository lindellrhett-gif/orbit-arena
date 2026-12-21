# Changelog

## 0.3.8 (iOS and Android; Breakout, challenge links, daily card, three languages)

- New kind, Breakout: three to six country or color balls start inside nested spinning rings, and the first one out of
  every ring wins. It comes up in the random feed and in Build your own. Daily sims are unchanged.
- Challenge a friend: a shared link carries your pick as a code, hidden until the result, which says who called it.
- Finishing the day's three sims shows a "Daily done" card with one square per sim, a streak and a Share button.
- The app is in Japanese, Spanish and Portuguese (Brazil) as well as English, and follows the device language.
- Speed: Skip is instant, the next sim is found in the background, melody notes are built before they play, and saving a
  video draws the arena once per frame.
- Fixes: battle and orbit no longer crash at their time limit when no ball is left, and a purchase that finishes after
  Extras was closed redraws the open screen. Long winner names shrink to fit the frame.
- Store: new names, subtitles, keywords and screenshot captions that lead with marble race, ball escape and flag
  battles, plus an English (UK) page.

## 0.3.7 (iOS and Android; iPad, arena labels, video end card)

- iPad: the app turns with the iPad in every direction. Landscape puts the arena and the side panel together in the
  middle of the screen, and portrait uses the full-width layout. On iPadOS 26 the app fits resizable windows and
  keeps clear of the window buttons. iPhone stays portrait.
- Name labels in the arena no longer overlap when three or more marbles sit side by side: extra labels take a second
  or third row above or below.
- Free video exports end on a short card that says Orbit Arena is free on the App Store and Google Play, and the
  watermark names the stores. HD Export videos stay clean.

## 0.3.6 (iOS and Android; carols, rating prompt, store assets)

- Christmas carols: Deck the Halls, We Wish You a Merry Christmas, O Christmas Tree, Joy to the World, Silent Night and
  God Rest Ye Merry Gentlemen join Jingle Bells. They are free, pickable in Build your own under Christmas, and come
  up in the random feed in December. Daily sims are unchanged.
- The rating prompt asks after your second right call in a row or your third win, instead of only after three in a
  row. It still shows at most once every 120 days, and Apple and Google limit it further.
- Store: Japanese and Spanish screenshot captions, new Japanese and Spanish keywords, and an app preview that opens
  mid-race.

## 0.3.5 (iOS and Android builds; pick buttons and arena labels)

- Pick buttons fit long country names: the flag stacks above the name when it won't fit beside it, multi-word names
  wrap onto two lines, and text shrinks only as a last resort.
- Name labels in the arena move above their ball when they would overlap another label, without flickering, and stay
  inside the frame.
- The shop, support page and README link the Android app on Google Play.

## 0.3.4 (iOS build, and the Android update that also carries 0.3.2 and 0.3.3; fixes from a security audit)

- Unlimited Slots now says what it gives: save up to 200 of your own sims instead of 5. When all 200 are full, Build
  your own shows "200/200" and says to delete a saved sim to make room. Store descriptions say "up to 200 saved sims".
- Saves: a damaged save keeps its healthy parts and a backup copy of the original; a save the device refuses is no
  longer listed as saved.
- Video export: if recording can't start or fails partway, you're back on the result card with a picture instead.
  Going to the background cancels the recording. In the apps, exports run one at a time, are size-checked, kept in
  their own folder and cleaned up.
- The daily sims switch to the new day after midnight.
- The closed phone menu no longer takes keyboard focus; focus moves into Build your own and Extras and back out.
  Pinch zoom works.
- Stats are built as plain text, not HTML. Norway stays `"no"` in submitted YAML. Reduced motion also applies to
  previews and videos. A timed-out Grow no longer says "Filled".
- Purchases (apps): the store is checked on every return to the foreground, Google Play acknowledgements keep
  retrying, prices that didn't load are retried, and a purchase that never gets an answer stops blocking new ones
  with a clear message. A refund or account change removes a cached unlock after 3 days, or right away on Restore.
- Bridge (apps): the app only takes messages from the game page and checks every field, and only opens https links.
  The page also checks what the app sends back. Android reloads the game if its web view crashes.
- Dependencies: the critical `cross-spawn` advisory is fixed in both lockfiles; license page regenerated.

## 0.3.3 (iOS build; code review fixes)

From a review of all the code (2026-12-01):

- iOS: text fields work again. Country search in Build your own (and the Submit nickname) couldn't be typed in
  since the app turned off WebView text interaction; a player reported it in a review of 0.3.2. The search box also
  scrolls up above the keyboard when tapped.
- iOS: the Submit sheet moves to the top while you type a nickname, so the keyboard doesn't hide the field; no
  long-press callout menu over the game.
- A timed-out grow run asks "Over or under N bounces?", and the endless feed tries another kind rather than show
  a run that only times out (its over/under would be easy to call).
- A share link listing names like `constructor` as countries or colors no longer crashes the web game at startup;
  links also drop repeated countries and colors (which gave two identical pick buttons that both won).
- Remixing a sim with a Melody Pack tune (a shared sim or a MELODY PACK preview) switches it to a free tune unless
  you own the pack, so the pack can't be kept for free through Remix. Saved videos of a SKIN PREVIEW sim use your
  own look.
- In the apps, Save video says when the file couldn't be saved or shared (the app now reports back), and a video
  finished after you've moved on keeps its own name and doesn't put the HD Export line on the next sim.
- The endless feed prefers runs that finish over ones that time out, and a run that does time out asks "Ends in over
  or under…" instead of "Escapes in…".
- The installed web app keeps the flag sheet for offline play.
- The apps keep cached purchases if the store briefly answers with an empty list.

## 0.3.2 (iOS build; Android gets it in its next update)

- Also in this build: the startup fix from the Android work below (the game gets its saved progress and purchases
  inside the page itself).
- Store screenshots get a caption above a framed phone ("Pick the winner", "Can it escape?" and so on), with no
  "Shared sim" tag and a few days' score instead of zeros. The plain shots stay in `screens/store/raw/`. Same for
  the Play screenshots.
- New App Store subtitle ("Satisfying ball & marble races") and keywords that don't repeat the name or subtitle;
  the Play short description matches.
- App Store header image (`scripts/store-header.mjs`): the headline and three live sims, kept inside the iPhone crop.
- The website shows Safari's "Get the app" banner on iPhones (index and support pages).
- The apps ask for a rating through Apple's or Google's own prompt after three right picks in a row, at most every
  120 days (Apple and Google limit it further). Needs a new native build (`expo-store-review`).
- Extras are easier to find: they're first in the menu with a bright See extras button.
- Every fifth random sim (from the third) shows off an extra you don't own, tagged SKIN PREVIEW (a random skin and
  trail) or MELODY PACK (a pack tune). Its result card names what you saw, with one tap to that extra. Looks and
  tunes only: physics, picks and points are unchanged, and daily and shared sims never get one.
- After saving a 720p video with the watermark, the result card mentions HD Export.
- Everything shows what it saves over buying the four separately ("Save 33%"), worked out from the store's own
  local prices, and only when all five have loaded.

## Unreleased: Android

- Android app for Google Play (package `com.rhettlindell.orbitarena`, same as iOS): purchases through Google Play
  Billing with the same five product IDs, acknowledged so Google doesn't refund them; Restore reads what Google Play
  holds for the account. Tested on the internal track: prices load, a test purchase unlocks, and it comes back after
  the app's data is wiped.
- Android back button closes the top screen (Extras, sandbox, menu, submit sheet) before leaving the app.
- Links open in the browser; Save Video opens Android's share sheet. Adaptive launcher icon; unused permissions
  (microphone, storage, overlay, media) are blocked.
- The web app names the store it's in (Apple or Google Play) on the Extras screen and in toasts; the website points
  to the iPhone app and, once it's live, the Android one. Terms, privacy and support pages cover Google Play.
- Fix (both apps): the game now gets its saved progress and purchases inside the page itself at startup. On Android
  the old injected script sometimes ran too late, and the game started as the website: no store, no saved
  progress (about 1 in 4 cold starts in testing; 0 in 8 after the fix).
- `docs/PLAY_STORE.md` (what's entered in Play Console), `scripts/android-assets.mjs` (icon and feature graphic) and
  an `android` mode for `scripts/store-screens.mjs` (1080x1920 Play screenshots).

## 0.3.1

- The app is on the App Store: the web's Extras screen links to it ("Get the app"), as do the README and support page.
- iOS purchases: cancelling Apple's sheet or sending a purchase for Ask to Buy approval no longer shows "The purchase
  didn't go through"; the Extras screen can't get stuck with every button disabled (a request that never gets an
  answer gives up after a few minutes); Restore only says "restored" when it actually asked the App Store; prices
  load again when the app returns to the foreground or Extras opens, if the App Store was unreachable at launch;
  only completed purchases unlock anything; a purchase replayed at launch isn't lost to the saved list.
- iOS: if iOS kills the game's web view (low memory, a long time in the background) the game reloads instead of
  staying blank.
- Extras screen: the skin preview keeps playing as you tap through skins instead of restarting.

## 0.3.0 on the App Store (released 2026-11-23, build 9)

Fixes and pages added while 0.3.0 was in review, on top of Phase 3 below:

- iOS: the app uses the scene life cycle (Expo's scene delegate, `plugins/withSceneLifecycle.js`), which iOS 27
  requires of apps built with Xcode 27; builds can now be made locally with `eas build --local`. Expo packages
  updated to the latest SDK 57 patch releases.
- iOS: Save Video in the share sheet works for exported videos (the app now says why it adds to Photos; it
  can only add, never read your library).
- iOS: Restore purchases no longer says it can't reach the App Store when Apple's sync step fails (common in
  TestFlight or when the Apple ID sheet is dismissed); it reads the purchases StoreKit already holds.
- Legal pages name the operator, Bluestem Software LLC (North Dakota), with a governing-law line, and list the
  support email rhett@bluestemsoftware.com. App Store copyright line updated.
- Terms of use (`terms.html`): points have no value, purchases through Apple, permission to repost submitted sims,
  flags for identification only, a photosensitivity warning and a liability limit that keeps consumer rights.
- Open-source licenses page (`licenses.html`, generated by `npm run licenses`); fdlibm's notice is kept in the build.
- Privacy policy: no cookies, hosting, your rights. Support page: flashing and motion.
- Submit asks for a nickname and says posted sims may be featured.

## 0.3.0 (Phase 3)

- Extras in the iOS app, one-time purchases through Apple (StoreKit, no server, nothing collected):
  - HD Export: videos in 1080p with no watermark.
  - Skins & Trails: Glossy, Neon and Planet balls; Comet, Rainbow and Sparkle trails. Every skin keeps the team
    color readable, and locked ones can be previewed on a live mini arena.
  - Melody Pack: Minuet in G, Morning Mood, The Blue Danube, New World Largo, Beethoven's 5th, Mozart's 40th, Frère
    Jacques and London Bridge, for your own sims (and in the random feed for owners). Shared sims play any melody.
  - Unlimited Slots: save up to 200 of your own sims instead of 5.
  - Everything: all four in one purchase.
- Extras screen (menu → See extras) with localized prices from the App Store and Restore purchases. On the web the
  extras show locked, pointing to the iOS app.
- Support page (`support.html`), privacy page updated for purchases.
- Store builds no longer declare the dev client's local-network permission.

## Earlier fixes after 0.2.0

- Melodies now use the channel renderer's note lists (`MELODIES` in `scripts/orbit.py`), so a sim plays the same
  tune in the app and on the channel. Mountain King is back in B minor and Eine kleine Nachtmusik in G, and each tune
  loops after the phrase the channel uses.
- Submit your sim writes specs the way the channel's `sim.yaml` files look and in orbit.py's units: spin in radians
  per second, gravity in px/s² (black-hole pull for orbit), ball size as `ball_r`, titles keep their line break, and
  `out: video.mp4`. Race and blocks list the channel's course settings. Knobs orbit.py can't express are left out.
- Phones 401-440 px wide (iPhone 16 Pro, 17, Plus and Pro Max) no longer push the arena right and the menu button
  off screen: the top bar shows only the logo below 500 px and can't widen the page.
- The iOS splash logo no longer sits in a white box: it's the app icon's logo on a transparent background.

## 0.2.0 (Phase 2)

- All seven kinds: escape, battle, grow, multiply, race, orbit (black hole survival) and blocks.
- Over/under picks for kinds without contestants (escape, grow, multiply, blocks): the line sits just above or
  below the real result, on a side set by the seed, so every guess is a fair, close 50/50.
- Build your own: pick a kind, colors or countries (search all 256), rings, gap, spin, grow, ball count, ball size,
  gravity or black-hole pull, and melody; it finds a run that fits the length window. 5 saved sims on the device.
  Remix any sim from its result card.
- Save video: replays the run onto a 720x1280 canvas with a "Made with Orbit Arena" watermark and records picture
  and sound together (MP4 where the browser can, WebM otherwise). Where recording isn't available it saves a picture
  of the result and shares the link. In the iOS app the file goes to the share sheet (Save Video, TikTok...).
- Daily challenge: three sims a day for everyone (an escape, a pick-the-winner kind, a guess kind), today's score,
  day streak, a 7-day strip and your best days.
- Submit your sim: a credit name plus an orbit.py-style YAML spec and the share link, to post in a comment or DM.
  Nothing is sent from the app. `scripts/link-to-yaml.ts` turns a link back into YAML for the channel.
- Share links no longer carry a free-text title (the app never shows one person's typed text to another).

## 0.1.0 (Phase 1, unreleased)

- Watch & Pick feed: three daily sims (same for everyone that day) and endless random ones. Pick a color, country,
  marble or escape time before each run; points, streak, best streak and win rate are kept on the device.
- Three kinds: escape (1-8 rotating rings, optional grow), battle (colors or 256 country flags) and marble race
  (peg-field start, 5 zig-zag ramps with bumps and 2 spinning paddles, checkered finish).
- Deterministic physics engine in TypeScript: the same spec and seed give the same run in every browser.
  Share links encode the sim, so anyone who opens one sees the exact same run.
- Bounce notes from 9 public-domain melodies (Karplus-Strong pluck + bell partial + reverb), mute toggle.
- iOS app (Expo SDK 57, built with EAS): the game bundled offline in a WebView, haptics, native share sheet,
  durable storage, sound in silent mode, portrait iPhone build.
- Web build: installable PWA with offline support, privacy page, desktop layout with a side panel.
- Tests: determinism snapshots (6 configurations x 20 seeds) in Node and in Chromium/Firefox/WebKit, share-link
  round trips, daily seeds, trig accuracy, RNG.
