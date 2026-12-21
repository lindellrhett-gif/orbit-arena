# Store listing translations

Translations of the App Store and Google Play listings in `APP_STORE.md` and `PLAY_STORE.md`, written 2026-12-02,
in seven languages: one file per language, ready to paste. `listings.json` holds the same text for tools.

| File | Language | App Store Connect | Google Play |
|---|---|---|---|
| `es.md` | Spanish (Latin America) | Spanish (Mexico) | Spanish (Latin America) – es-419 |
| `pt-BR.md` | Portuguese (Brazil) | Portuguese (Brazil) | Portuguese (Brazil) – pt-BR |
| `fr.md` | French | French | French (France) – fr-FR |
| `de.md` | German | German | German – de-DE |
| `ja.md` | Japanese | Japanese | Japanese – ja-JP |
| `ko.md` | Korean | Korean | Korean – ko-KR |
| `zh-Hant.md` | Chinese (Traditional) | Chinese (Traditional) | Chinese (Traditional) – zh-TW |

Why these: the biggest casual-game markets where the app is sold. Traditional Chinese rather than Simplified, since
China mainland is left out of availability and Taiwan and Hong Kong use Traditional. Spanish (Mexico) is the App
Store's Latin American Spanish; Spain also reads it, and a Spain (es-ES) copy can be added later.

## What was translated

Name, subtitle, promotional text, keywords and description for the App Store; app name, short description and
full description for Google Play; display names and descriptions for the five in-app purchases. "What's new" is
left out because it changes with every version.

- **Name.** "Orbit Arena" stays in English as the brand; the part after the colon is translated.
- **Keywords** are written for what people search in each language (for example 癒し, 힐링 and 紓壓 for
  "relaxing" or "soothing"), not translated word for word. As in English, they leave out words already in the name or
  subtitle and have no spaces after commas. Apple counts the limit in characters, so CJK keywords have room to spare.
- **0.3.6 keyword change (Japanese and Spanish).** On 2026-12-06 Japan gave 449 search impressions but 1 page view
  and no downloads; Mexico gave 135 impressions and 2 downloads. Broad words (暇つぶし "time killer", 癒し
  "relaxing", 脱出 "escape", which also matches escape-room games) put the app in front of people looking for
  something else. They are swapped for words that describe what the app is: マーブルレース (marble race),
  国旗バトル (flag battle), 勝敗予想 (guess who wins), 物理演算 (physics). Spanish adds pelota, the usual Mexican word
  for ball, and ganador (winner) in place of relajante and melodía. Check App Store Connect → Analytics → Sources by
  territory a week after 0.3.6 to see if taps per impression went up.
- **0.3.8 name change (all languages).** The names used to say "physics simulator" in each language, which ranked
  only for physics searches and sat beside school physics apps. From 0.3.8 each name carries the local word for
  marble race (マーブルレース, Juego de Canicas, Bolinhas de Gude, Murmelrennen, 구슬 레이스, Course de billes,
  彈珠競速) and the subtitle carries flag battle and ball escape. Words that moved into a name or subtitle left the
  keyword field, and "physics" and "simulator" moved into it. Research behind it (2026-12-15): the "Orbit Arena
  store keywords and competitors" doc. No native speaker has read these yet either.
- **Description** keeps the English facts: up to 200 saved sims, points are only a score, no ads or account. The
  French, German, Korean and Chinese ones end with one line saying the game's text is in English. The app is in
  Spanish, Portuguese and Japanese from 0.3.8, so theirs no longer have it. Delete it from the others once they are
  translated too.
- **Prices** aren't part of the text. Set them once in USD (Everything $4.99, HD Export $2.99, Skins & Trails
  $1.99, Melody Pack $0.99, Unlimited Slots $0.99) and each store converts them. `APP_STORE.md` and `PLAY_STORE.md`
  show the same prices.

## When to enter them

- **App Store:** the name, subtitle, description and keywords can only change with a new version, so add the
  languages on the next version's page (App Store Connect → the version → the language menu at the top right →
  add each language). Promotional text can change at any time. In-app purchase names are added per language under
  each product's App Store Localization.
- **Google Play:** Store presence → Main store listing → Manage translations → Add your own translations. Wait for
  the 0.3.1 review to finish first. Product names go under each in-app product's translations.

Have a native speaker read them before release if you can. They were written carefully for a casual-game audience,
but no native speaker has read them yet.
