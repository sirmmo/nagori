# Nagori: design brief

*Codename `izakaya-openinn`. 21 December 2026. A management version of* Izakaya di mezzanotte, *built as a ruleset of the OpenInn engine.*

## 1. Title and pitch

**Proposed title:** *Nagori. Un izakaya sotto i portici* (Italian, the default language) and *Nagori: An Izakaya Under the Porticoes* (English). It is short, it is the shop's name, and it is anchored to a real place. 名残 (*nagori*) means the lingering trace of something that has passed, and the last taste of a season.

**Pitch.** Emi Zanardi, who is half Bolognese and half from Wakasa, has taken a narrow shop on Via del Pratello in Bologna and opened an [*izakaya*] that is open from 23:30 to 03:00. It starts with eight stools at a counter and a kitchen behind them. In the afternoon you build it out, arrange it, choose the menu and its prices, buy from the market, the fishmonger and an importer, and hire and rest the crew. At night it runs by itself, and the people of the city tell you, by how they leave, what you got right. **Where you put things is the game:** a stool near the grill gets its food hot, a table beside the fryer is miserable, and a red lantern by the door brings people in from under the portico. A preview shows the effect of a move before you commit to it.

The narrative *Izakaya di mezzanotte* is about listening. *Nagori* is about the shop: less story and more building, staffing, menu, prices, suppliers and growth. It shares the setting, the dishes, the sake temperatures, the glossary and the respect rules, and four of the narrative game's regulars drop in as cameos.

## 2. The core loop

| When | The player | The game answers with |
| --- | --- | --- |
| **Afternoon** (the doors are shut; nothing is timed) | buys ingredients; sets the menu and prices; hires, trains and rests staff; digs rooms; places, moves, turns and sells furniture, with a **live preview** | the forecast: shop value, guests a night, average spend, estimated takings, comfort, and the layers as they will be in full service |
| **Night** (23:30–03:00, 210 one-minute ticks; nothing can move) | watches, adjusts speed, inspects guests, shows a troublemaker the door | guests arrive, sit down (the *otōshi*), order, drink, smoke outside, need the toilet, leave happy or not; noise, heat, smoke and dirt spread |
| **Morning** (between the two) | reads **the day's accounts** | takings, purchases, building, wages, rent, fines, waste, spoiled stock, and **which placements helped or hurt** ("Table for four (2,3): 2 unhappy because of the heat, next to the fryer, about €18 lost") |

The **first week** (seven nights, in autumn) is the season. The goal shown on screen is to reach the end of the week out of debt, with a reputation of at least 15 and the ASL inspection passed on day 5. **Endless** mode then continues on a larger lease with a floor above (stairs, an upstairs room, a private tatami room), through the four seasons.

## 3. Systems

**Rooms.** The rooms are the *genkan* (the doorway with the *noren*), the counter, a table room, the *zashiki* (a tatami room; shoes go in the *getabako*), the kitchen, a cold store, the toilet and the portico outside. In endless mode there are also an upstairs room and a private room. Each cell dug adds to the rent.

**Stations and stock.** Each station cooks its dishes a few portions ahead while the doors are open:

- the charcoal grill (*yakiba*): yakitori, tsukune, salt-grilled mackerel and grilled rice balls;
- the fryer and stove: karaage, agedashi tofu and tamagoyaki;
- the oden pot: oden in autumn and winter, and *ochazuke* as the closing dish;
- the cold board: edamame, chilled tofu, sashimi and the *otōshi*;
- the sake warmer (*kandōko*): *nurukan* at 40° and *atsukan* at 50°. *Hiya* is poured at room temperature.

Ingredients are bought in portions and kept in lots that age, oldest used first. Fresh fish, chicken, tofu and greens must fit in the fridge or the cold room, or they spoil days sooner. Cooked portions left at closing are thrown away and reported as waste. Plates have to be washed.

**The menu.** There are 12 dishes and 10 drinks, plus the *otōshi*. Each can be put on or off the menu and priced. A guest charged more than the suggested price is less happy, and charged less is happier. **Appeal** makes a high price easier to forgive. Every drink earns the same margin of €3.50, so a hōjicha is worth exactly what a beer is.

**Suppliers.** There are three:

| Supplier | Restocks | Prices | Sells |
| --- | --- | --- | --- |
| Mercato delle Erbe | daily | cheap | chicken, spring onion, eggs, tofu, greens, daikon |
| Pescheria | daily | swing with the catch | mackerel, raw fish (keeps a day, and only cold) |
| Japanese wholesaler near Milan | weekly | dear | rice, dashi, edamame, tea, beer, sake, umeshu, yuzu, amazake |

**Crew.** The crew are people, each with a name, a skill of 1 to 5, tiredness from 0 to 100, a shift, a wage and training:

- **Emi**, the owner, cooks, serves and washes up;
- **cooks** add kitchen capacity;
- **servers** add floor capacity (every order and the sake warmer use it);
- **dishwashers** wash the plates and clean the kitchen.

Tiredness lowers output by up to half. A night off restores a hand two and a half times faster than a night worked.

**Guests.** The guest types are:

- night-shift workers;
- students;
- office workers after hours;
- couples, who come only once the shop has some appeal;
- tourists, who come once it has a reputation;
- the crowd after a match or a concert, on those nights only;
- regulars (*jōren*): guests who came back because they were treated well;
- four cameos from *Izakaya di mezzanotte*: Ottavio the night dispatcher, Midori, Bruno and Rosaria.

Their needs are hunger, thirst, the toilet, a cigarette outside (smokers only), and being cold on autumn and winter nights, which hot sake, oden, tea and a seat by the pot ease. Quiet and company come through the noise layer: night-shift workers and couples dislike noise, while students like a little. Each type has favourite dishes, which it orders first and which please it more.

**Occasions.** There is a match night (day 3) and a concert night (day 6), which bring the crowd. Rain thins the passers-by. Street parties come in spring and summer.

**The ASL** (the local health authority) inspects on day 5, then now and again. It fines:

- spoiled stock still kept;
- cold stock out of the fridge;
- a dirty kitchen;
- a fridge next to the heat;
- any seat whose way to the door is blocked.

A clean visit raises the reputation.

## 4. Placement (central)

Placement is the core of the afternoon, and every rule behind it is GlassBox on OpenInn's grid:

- **Distance to the kitchen.** Seats within two cells of a station have the *Close to the kitchen* effect: dishes arrive sooner and hot, so the guests are happier.
- **Layers.**
  - Heat, smoke and noise spread from cell to cell and fade. Walls and closed doors stop them, and a folding screen soaks them up.
  - A seat beside the fryer is *Next to the fryer*, which costs mood. A table for four is noisy all night, which bothers the solo guests at the counter.
  - On cold nights the oden pot and the sake warmer warm the counter seats beside them (*By the warm pot*).
  - The fridge must be kept away from heat, and the ASL checks it.
- **The street front.** The `Curb` layer measures what passers-by see from the portico, and its value at the doorway raises the chance that one comes in. The noren, a red lantern, the menu board and a full window counter raise it. A shoe cabinet or a plant in the doorway lowers it.
- **Flow.** Stations, fridges, shelves and the shoe cabinet block the way: guests walk round them, and the ASL fines any seat cut off from the door.
- **Appeal and decor.** Plants, screens, paper lamps, the kept-bottle shelf and the menu board raise appeal around them. The layer is capped per cell, so piling decor up does no good. Appeal draws couples, makes guests forgive higher prices, and a quiet decorated corner (*Quiet corner*) lets you charge 5% more.
- **Comfort.** A table with two or more tables beside it is *Cramped*: you get more covers and lower mood, so you have to choose between them.
- **Shoes off.** Low tables within three cells of a shoe cabinet make guests settle in.

**Readable before you commit.**

- While you hover a square with a tool, the preview shows the change in the shop's value, guests a night, average spend, estimated takings and comfort, plus which effects the piece would have there.
- The layer buttons (noise, heat, smoke, dirt, appeal, street front) show the heatmap as it will be in full service. Choosing a piece switches to the layer it is about (the lantern to the street front, the fryer to heat).
- On a phone the first tap previews and the second confirms.
- After each night the report names the seats where guests left unhappy, the cause, the bad effects at that seat, and the money lost, and it names the seat that earned the most.

**The shop's value** is a score built from seats, mean appeal, the street front at the door, the good and bad effects that hold, expected guests and expected takings. It is shown in the top bar.

**Moving and selling.** Moving a piece costs €5. Selling one returns 60% of its cost. Nothing moves during service.

## 5. Respect and responsibility

- **Drunkenness is never rewarded.** Alcohol raises a hidden *tipsy* level and time brings it down. At the visibly drunk level the engine refuses alcohol, because Italian law forbids serving the visibly drunk: the guest gets a tea or a soda, the log says why, and they are loud, which their neighbours dislike. No stat, achievement or price rewards drinking. This rule cannot be switched off.
- **Alcohol-free drinks are equal.** They earn the same margin, sit beside the alcohol on the menu, and are some guests' favourites.
- **Smoking happens only outside,** under the portico, as Italian law has required since 2005. The smoke drifts in through the doorway if the smokers stand next to it.
- **No Japanese stereotypes.** There are no geisha, samurai, ninja or costume kimono. The setting is a real izakaya abroad, run by someone for whom it is home. Every Japanese word is in rōmaji with macrons, carries a dotted underline and a gloss, and has a glossary entry with kana and a note. The glossary is shared with *Izakaya di mezzanotte*, and a native speaker should review it before release.

## 6. What OpenInn needed (branch `izakaya`)

These lines are generic, and a ruleset without them plays exactly as before. The three OpenInn rulesets and Spezieria's 20 tests stay green.

- **Menus and prices:** a `menu` command and the `pricing` mood effect, with appeal as its `ease`. Services gain `if` (seasonal), `unless` (refused to some guests, with a `refuse` event) and `also` (changes another need).
- **Guests:**
  - needs that only some seasons bring, and needs that fall by themselves;
  - tests on a guest's own needs;
  - `fond` services, `ease`, weight per a global, and `regular`;
  - a `leave` event that says where the guest was, what they spent and what hurt them.
- **Placement:**
  - a `move` command, units that `block`, cold storage (`chills`), and layer totals as globals (`total`);
  - phases that `draw` guests from a layer at the entrance;
  - an inn `upkeep` (rent), a `move` cost and a `refund`;
  - inspections of the place (layers per room or unit, warm stock, blocked exits);
  - `score` blocks;
  - **a forecast**: a copy of the shop with a command applied, its layers settled, then scored. Nothing in the real game changes. It is exposed as `Game::forecast` and the `forecast` message.
- **Running a business:**
  - ingredients bridged to globals, so GlassBox rules cook from the lots;
  - **crew**: people with names, skills, tiredness, shifts, training, and work globals that rules spend;
  - occasions.
- **Fix:** `tick` no longer runs past the end of its phase.

## 7. Art

The world is 3D in OpenInn's three.js view.

**3D models** (`tools/models.py` normalises them to the cell scale):

- **vinish.dev (CC BY 4.0, credited in the game):** counter, stools, grill, fryer, oden pot, prep table, fridge, sink, hood, low table and floor chairs, screen, paper lamp, shoe cabinet, kept-bottle shelf, cookware, yakitori.
- **Kenney (CC0):** the Furniture Kit (tables, chairs, walls, toilet, plants, stairs, cold room), the Food Kit, and the Mini Characters, which are the guests.
- **Made for the game (CC0):** the red lantern, the noren, the menu board, tatami and floors.

**2D interface art:** GuttyKreum's *The Japan Collection: Portraits* (guests and staff) and *Icons* (dishes and ingredients). Both were bought, so they are never in git. `tools/build-pak.mjs` packs them into `dist/nagori-art.pak` (deflated and scrambled), and the game unpacks it in memory. The pack is loaded from `<meta name="nagori-pak-base">`, which will be `https://packs.fantasymaps.org/nagori/` when published. Without the pack, the game draws stand-ins.

## 8. Switches, saves, languages

**Every feature is switchable** (Menu › Options). The switches are:

- positional effects;
- the effect preview;
- the ASL;
- city events;
- spoilage and the cold chain;
- staff tiredness;
- price sensitivity;
- rent;
- smokers;
- the first-day guide.

There are three presets: Normal, Relaxed and Sandbox. Options belong to a game: the save records them and replays the same ruleset.

**Saves** are `{seed, mode, options, commands}` in localStorage, and can be downloaded and uploaded. A replay gives the same fingerprint.

**Languages:** Italian by default, and English. The game is playable on desktop and on a phone.

## 9. Open questions

1. Should the title be *Nagori* alone, or *Nagori: un izakaya sotto i portici*?
2. The 3D view puts the street at the back of the scene, because OpenInn's doorway is always on the north edge. Is that acceptable, or should OpenInn get a camera that looks from the street?
3. A native-speaker review of the Japanese words, and a cultural read of the cameos.
4. Balance. The bot's shop ends the first week with about €1,200–1,500 in cash, after investing in a table room, a fryer, a hood and three hires; its reputation rises to the mid-thirties, so the week's goal is met. An owner who does nothing (no shopping) fails at once. This needs human playtests.
5. Publishing (repo, Pages, Wavedash, the pack host) waits for the user's go-ahead.
