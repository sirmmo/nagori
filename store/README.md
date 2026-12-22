# Store art and text

What Nagori's store pages use, on Wavedash and on itch.io. None of it is part of the game's builds
(`tools/assemble.sh` copies only the game's own folders), and every picture is the game itself: the
page driven through its hook `window.__nagori`, on shops built with the game's own commands.

| File | Size | What it shows |
|---|---|---|
| `cover.png` | 1920 × 1080 (16:9) | The cover: the grown shop at night in the game's 3D view (the interface hidden, lamps added over the counter and the kitchen, the red lantern by the door), a noren drawn in CSS with 名残 on it, the title and the subtitle in both languages. No bought art. |
| `itch-cover.png` | 630 × 500 | The same, closer: the counter, the kitchen, the lantern. |
| `itch-header.png` | 1920 × 600 (960 × 300 at 2×) | The itch.io page "banner" (Edit theme → Banner image): the title and the noren left, the shop right. `itch-header-960.png` is the same at 960 × 300. Named *header*, not *banner*, so ad blockers leave the files alone (Spezieria's are still `itch-banner*.png`). |
| `preview.webm` | 1280 × 720, 36.8 s (920 frames at 25 fps), VP8, no sound, 5.6 MB | The title over the shop; a closed afternoon in endless mode (day 16): a table for four previewed ("if you put it here") and placed, a kitchen row dug, a fryer previewed with its heat and placed; the doors open, the night at speed, a guest's card; the morning report; the end card with the address. A drawn pointer shows the clicks, a caption in Italian and English what is shown. |
| `screenshot-1-place.png` | 1920 × 1080 | The first week, day 4 afternoon: a table for four over the new table room, with the preview card (value +30, *Vicino alla cucina*), the brick arcade of the portico behind and the week's goal on the guide line. |
| `screenshot-2-night.png` | 1920 × 1080 | A night in the grown shop (endless, day 28, 00:15): every stool taken, guests seated at the tables, the night panel with the guests, the log, one regular's card with their needs. |
| `screenshot-3-report.png` | 1920 × 1080 | The morning after: takings, costs, who left happy and who did not, who was turned away at the door (full house), the most ordered, and *Dove ha funzionato e dove no*: the seats that upset guests, why, and what it cost. |
| `screenshot-4-crew.png` | 1920 × 1080 | The crew (Personale): Emi and her hands, skill, tiredness, last night's work, shifts and training, over the kitchen. |
| `screenshot-5-heat.png` | 1920 × 1080 | The heat layer as it will be in full service: the grill, the fryer and the oden pot warming the kitchen and the counter. |
| `screenshot-6-upstairs.png` | 1920 × 1080 | Endless, day 43: the floor above (reached by the stairs), the *Piano di sopra* button on, a paper lamp previewed in the private tatami room. |
| `screenshot-7-phone.png` | 1920 × 1080 | The three phone screens side by side. |
| `phone-a.png`, `phone-b.png`, `phone-c.png` | 780 × 1688 (390 × 844 at 2×) | On a phone, in English, the first week: the first tap's preview of a table for four; the night; the report (the ASL inspection passed). |
| `listing.md` | | The store text in Italian and English: title, tagline, short and long descriptions, the respect note, the non-affiliation note, credits, controls, languages, and the classification for each store. |

The screenshots are in Italian (the game's default) on desktop and in English on the phone;
`LANG_DESK=en PHONE_LANG=it` swaps them (see below).

## Where each goes

**Wavedash** (Developer Portal, the game's page: the project is `j97escdgqngs2a0vkn02ekdcx58mh7kw`,
in `wavedash.toml`, and `tools/wavedash.sh` pushes the build): cover art `cover.png`; preview video
`preview.webm` (16:9); screenshots `screenshot-1-place.png` to `screenshot-7-phone.png`, in that
order; description, genre and tags from `listing.md`.

**itch.io** (Edit game; there is no itch page for Nagori yet): cover image `itch-cover.png`; banner
(Edit theme → Banner image) `itch-header.png`; the screenshots; the trailer only as a YouTube or
Vimeo link, so `preview.webm` would have to be uploaded there first; the long description, the
credits and the classification from `listing.md`; the HTML5 build from `sh tools/assemble.sh <dir>`
zipped, marked "This file will be played in the browser"; embed options: viewport 1280 × 720,
"Fullscreen button" on, "Mobile friendly" on, "Automatically start on page load" off. The built page
loads the portraits and icons from https://packs.fantasymaps.org/nagori/, whose CORS list would
need the itch.io and Wavedash origins (otherwise the drawn stand-ins show there).

## How they were made

All with `tools/store/`, from this checkout served on 127.0.0.1, with Playwright (Chromium, WebGL
through SwiftShader: no GPU here) in Docker, `mcr.microsoft.com/playwright:v1.58.0-noble`:

```sh
node tools/build-pak.mjs                                  # the bought portraits and icons, into dist/ (never committed)
PW=/path/to/node_modules sh tools/store/make.sh all       # or: shops | art | stills | video
```

`make.sh` starts `python3 -m http.server` on 127.0.0.1:8798 (PORT=…) for the time it takes and stops
it, and runs, in order:

1. **`shops.mjs`** (Node, `node:22-slim`): stages four shops as saves in `store/.raw/` (ignored by
   git), each built by the test bot (`tests/bot.mjs`) working down a plan of the game's own
   commands (dig, build, hire) as the money allows, the nights played out by the engine, on the
   normal rules: `week` (season, day 4, with the money for the table for four the first still
   places), `mid` (endless, day 16, money put by: the video's), `grown` (endless, day 28), `upper`
   (endless, day 43, the stairs and the floor above). Each ends on
   an afternoon with the suggested shopping done (waiting, if need be, for the wholesaler's weekly
   restock).
2. **`art.mjs`**: the covers and banners. The `grown` shop opened with `?pak=none` (no bought art
   loaded at all) and the interface hidden, the night lit with a few point lights, framed by
   `fit()` in `stage.mjs`; then the title composed over it in HTML (Shippori Mincho and Zen Kaku
   Gothic New, the game's own fonts, SIL OFL, from Google Fonts).
3. **`stills.mjs`**: the screenshots and the phone screens, each a page loaded with a staged save
   (`localStorage`, as the game saves) and driven through `window.__nagori`: tools, hovering the
   mouse for the preview, `night()` to play the night tick by tick, clicks on guests. Achievements
   are blocked while shooting (their toasts would cover the pictures). Then the phone triptych.
4. **`video.mjs`**: the preview. The page runs on Playwright's fake clock, advanced 1/25 s a frame;
   each frame is a screenshot piped into the ffmpeg that comes with Playwright (libvpx, VP8). About
   11 minutes here.

`stage.mjs` holds what the three share: opening the game with a save, `send`, `at` (a cell's screen
position), `cam`, `fit`, `night`, `closeNight`, `tidy`.

## Licences

The pictures are of this game: its 3D models (vinish.dev, CC BY 4.0, credited in `listing.md` and in
the game; Kenney, CC0; the game's own), its interface and its fonts. GuttyKreum's portraits and icons
appear only inside full screenshots, as part of the interface (the guest list, the crew, a guest's
card), never cropped or on their own, and not at all on the covers and banners, which are rendered
without them. Their licence forbids redistributing the files: they stay packed in `dist/`, out of
git (`tools/check-staged.sh`).
