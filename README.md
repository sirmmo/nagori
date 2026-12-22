# Nagori

*Un izakaya sotto i portici · An Izakaya Under the Porticoes.* A management game: run Nagori, an
izakaya on Via del Pratello in Bologna that opens after midnight. Build it out from an eight-seat
counter, place and move everything (where things stand changes how the shop does, and a preview
shows it before you commit), set the menu and its prices, buy from the Mercato delle Erbe, the
fishmonger and a Japanese wholesaler, hire, train and rest the crew, pass the ASL inspection, and
keep the regulars coming back. Italian by default, English selectable; desktop and phone.

It is the management version of *Izakaya di mezzanotte* (the narrative game), built as a ruleset
of the [OpenInn](https://github.com/sirmmo/openinn) engine: rooms, furniture, guests and their
needs, GlassBox rules for the kitchen and the layers. The design is in [BRIEF.md](BRIEF.md).

## Run it

A static page, no build step for the code:

```sh
node tools/build-pak.mjs           # optional: packs the bought portraits and icons into dist/
python3 -m http.server 8797 --bind 127.0.0.1
# http://127.0.0.1:8797/   (?mode=endless, ?preset=relaxed, ?seed=…, ?pak=none)
```

## How it is put together

| Path | What |
| --- | --- |
| `game/` | The ruleset: `izakaya.inn` (the house, phases, layers, rooms, needs), `units.inn`, `menu.inn`, `guests.inn`, `supply.inn` (calendar, ingredients, suppliers, crew), `kitchen.gbx` (GlassBox), the switchable `opt-placement.inn/.gbx`, `opt-inspection.inn`, `opt-occasions.inn`; `look.inn`; `start.json` (the shop as Emi took it over); `bot.plan`; achievements |
| `js/core.js` | Shared by the page, the tests and tools: files for a set of options, the start, a game wrapper |
| `js/main.js` | The page: the afternoon (place, move, turn, sell with a preview; menu and prices; suppliers and stock; crew), the night, the report, the guide, options, saves |
| `js/i18n.js`, `data/glossary.json` | Every word in Italian and English; the Japanese words, glossed |
| `js/art.js`, `js/pak.js` | Portraits and icons from the packed bought art, or drawn stand-ins |
| `vendor/openinn/` | The engine as WebAssembly, its 3D view (with `cast.js`: each guest their own model, colours and size, from the seed; `crew.js` and `walk.js`: the crew on shift at their stations, carrying trays, walking behind the counter; `game/look.inn` has the casts, palettes and the crew's posts, `models/guests/dress.json` the parts of each model) and three.js (`tools/vendor-openinn.sh`) |
| `models/` | 3D models (`tools/models.py` builds `models/izakaya/` from the free packs, and the crew's aprons and tray in `models/guests/`) |
| `sim/` | A Rust crate on the OpenInn checkout next to this repository: a bot plays seasons (`cargo run --release -- season 7 1 2 3`) and the tests |
| `tests/` | Node tests on the vendored engine; `play.mjs` plays the guided first day in Playwright |

## The engine

Nagori needs OpenInn's business lines (menus and prices, crew, stock as globals, cold storage,
placement, `move`, forecasts, occasions, inspections of the place), now on OpenInn's `main`.
`sh tools/vendor-openinn.sh ../openinn` builds and copies it.

## Export to Foundry

**Esporta per Foundry… / Export to Foundry…** in the menu (☰) gives a floor of the shop as a
Foundry VTT scene (a file or a scene code) for the
[FantasyMaps Map Canvas](https://github.com/openfantasymap/ofm-map-canvas) module, 2.2 or later:
its rooms, walls, doors, lights and furniture. With theripper93's 3D Canvas the furniture and
floors come as Nagori's own models. The guests and the crew are not in it.

* **Which models:** only those `game/look.inn` gives an open licence, one `licence-izakaya/<model>`
  line each, as `models/izakaya/CREDITS.md` says: vinish.dev's (CC BY 4.0, credited), Kenney's
  (CC0) and those `tools/models.py` makes (CC0). A model without a line never goes out, and the
  bought 2D art is not a model. `tests/foundry.test.mjs` checks every line against
  `tools/models.json`.
* **Where Foundry fetches them:** `model-base` in the look, the public site
  (https://ingmmo.com/nagori/), wherever the game is played, Wavedash too.
* **The code:** OpenInn's `foundry.js` and `ofm-scene.js` (vendored); the dialog in `js/main.js`.
  The engine's reader cuts look lines at `//`, so `exportLook` in `js/core.js` reads the licence
  and `model-base` lines from `game/look.inn` itself, URLs and all.

## Bought art: never in git

GuttyKreum's *The Japan Collection: Portraits* and *Icons* may be used inside the game but not
redistributed or extracted. `tools/build-pak.mjs` packs the ones `tools/art.json` lists from
`/srv/games/assets/humble` into `dist/nagori-art.pak` (deflated and scrambled; unpacked in memory,
never given a URL). `dist/` and `*.pak` are ignored, and `tools/check-staged.sh` (the pre-commit
hook: `git config core.hooksPath tools/hooks`) refuses them. The page loads the pak from
`<meta name="nagori-pak-base">` (`dist/` here; `https://packs.fantasymaps.org/nagori/` when
published). Without it the game draws stand-ins.

## Wavedash

Nagori is on [Wavedash](https://wavedash.com) as project `j97escdgqngs2a0vkn02ekdcx58mh7kw`
(Developer Portal: https://wavedash.com/dev-portal/sirmmo/nagori; the id is in `wavedash.toml`).

```sh
sh tools/wavedash.sh                       # build _wavedash/, check it, push it as a new build
WAVEDASH_DRY_RUN=1 sh tools/wavedash.sh    # build and check only
~/.wavedash/bin/wavedash publish <build id> --title "Nagori 0.x" --summary "…" --added "…"
```

`tools/wavedash.sh` assembles the build as for the site (`tools/assemble.sh`), then makes it a
Wavedash build: the bought art goes inside, packed (`dist/nagori-art.pak` and `pak.json`, built
first with `node tools/build-pak.mjs` if missing; the page's `nagori-pak-base` points at the
build's own `dist/`), and `js/wavedash.js` is added to the page, which calls `Wavedash.init()` once
the game is shown. It checks that every path the pages name is in the build, that no test, tool,
store file or raw pack file is, and the size (at most 900 files and 500 MB; about 120 files and
12 MB), then runs `wavedash build push` with the CLI's login (or `WAVEDASH_TOKEN`). Run it from a
clean checkout (`git clone . /tmp/nagori && sh /tmp/nagori/tools/wavedash.sh`), so that work in
progress does not go up.

The achievements and stats on Wavedash are those of `game/achievements.json`, with the same
identifiers (openachievements reports them by id): after changing the manifest, create the new ones
with `wavedash stat create` / `wavedash achievement create --image game/achievements/<icon>.png`
(`--triggered-by-stat-id` for those with a stat and threshold), or `openachievements wavedash
game/achievements.json` for the portal's Import JSON and `openachievements wavedash-icons` for the
icons. The store page (cover, preview, description) is filled in by hand in the portal, from
`/srv/games/wavedash-store/nagori/`.

## Tests

```sh
docker run --rm -v $PWD:/w -w /w node:22-slim node --test tests/*.test.mjs    # 18 tests
(cd sim && cargo test --release)                                               # bot seasons, endless, replays
docker run --rm --network host -v $PWD:/w -v <node_modules with playwright>:/w/node_modules -w /w \
  mcr.microsoft.com/playwright:v1.58.0-noble node tests/play.mjs http://127.0.0.1:8797/ phone it shots
```

## Credits

- 3D models by vinish.dev (https://vinish.dev/free-3d-models/), CC BY 4.0 (see `models/izakaya/CREDITS.md`).
- Kenney (kenney.nl): Furniture Kit, Food Kit, Mini Characters, CC0.
- GuttyKreum: The Japan Collection: Portraits and Icons (bought; packed, not in this repository).
- three.js (MIT), openachievements (MIT/Apache-2.0), OpenInn and GlassBox (GPL-3.0-or-later).
- Achievement badges drawn with DotGothic16 (SIL OFL 1.1).

## Licence

Code: GPL-3.0-or-later. Models made for the game: CC0. Writing: © Marco Montanari.
