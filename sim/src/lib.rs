//! Nagori's ruleset on the OpenInn engine, for the bot, the balance runs and the tests: the files
//! (with the switchable parts), the start of a game, and a plain bot owner who buys what the menu
//! needs, follows `game/bot.plan`, hires as it goes and gives Emi a night off when she is worn out.

use openinn::{load, Command, Event, Game, Mode, Ruleset};
use std::path::{Path, PathBuf};

pub fn game_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../game")
}

/// The switchable parts (the page's options): which optional files are read.
#[derive(Clone, Copy, Debug)]
pub struct Options {
    pub placement: bool,
    pub inspection: bool,
    pub occasions: bool,
}

impl Default for Options {
    fn default() -> Self {
        Options {
            placement: true,
            inspection: true,
            occasions: true,
        }
    }
}

/// The ruleset's files, in name order, without the switched-off parts.
pub fn files(o: Options) -> Vec<(String, String)> {
    let mut names: Vec<String> = std::fs::read_dir(game_dir())
        .unwrap()
        .filter_map(|e| e.ok())
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| n.ends_with(".inn") || n.ends_with(".gbx"))
        .filter(|n| {
            (o.placement || !n.starts_with("opt-placement"))
                && (o.inspection || !n.starts_with("opt-inspection"))
                && (o.occasions || !n.starts_with("opt-occasions"))
        })
        .collect();
    names.sort();
    names
        .into_iter()
        .map(|n| {
            let t = std::fs::read_to_string(game_dir().join(&n)).unwrap();
            (n, t)
        })
        .collect()
}

pub fn ruleset(o: Options) -> Ruleset {
    load(&files(o)).unwrap_or_else(|e| panic!("{e}"))
}

/// The opening commands: the shop as Emi took it over (game/start.json).
pub fn start_commands() -> Vec<Command> {
    let v: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(game_dir().join("start.json")).unwrap())
            .unwrap();
    let mut out = vec![serde_json::from_value(v["plan"].clone()).unwrap()];
    for b in v["build"].as_array().unwrap() {
        out.push(serde_json::from_value(b.clone()).unwrap());
    }
    out
}

pub fn new_game(o: Options, seed: &str, mode: Mode) -> Game {
    let mut g = Game::with_mode(ruleset(o), seed, mode);
    for c in start_commands() {
        g.apply(c).unwrap_or_else(|e| panic!("start: {e}"));
    }
    g
}

/// One line of the bot's plan.
#[derive(Clone, Debug)]
pub enum Step {
    Do(Command),
    Hire(String),
}

pub fn plan() -> Vec<Step> {
    let text = std::fs::read_to_string(game_dir().join("bot.plan")).unwrap();
    let mut out = Vec::new();
    for line in text.lines() {
        let w: Vec<&str> = line.split('#').next().unwrap().split_whitespace().collect();
        if w.is_empty() {
            continue;
        }
        let n = |k: usize| w[k].parse::<usize>().unwrap();
        out.push(match w[0] {
            "dig" => Step::Do(Command::Dig {
                x: n(1),
                y: n(2),
                z: 0,
                room: w[3].into(),
            }),
            "build" => Step::Do(Command::Build {
                x: n(1),
                y: n(2),
                z: 0,
                unit: w[3].into(),
            }),
            "hire" => Step::Hire(w[1].into()),
            _ => panic!("bot.plan: {line}"),
        });
    }
    out
}

fn global(g: &Game, id: &str) -> f64 {
    g.snapshot()
        .globals
        .iter()
        .find(|(k, _)| k == id)
        .map_or(0.0, |(_, v)| *v)
}

/// What the bot keeps in stock (portions), by ingredient.
pub const STOCK: [(&str, &str, f64); 17] = [
    ("erbe", "chicken", 14.0),
    ("erbe", "negi", 8.0),
    ("erbe", "eggs", 10.0),
    ("erbe", "tofu", 6.0),
    ("erbe", "greens", 10.0),
    ("erbe", "daikon", 5.0),
    ("pescheria", "mackerel", 5.0),
    ("pescheria", "rawfish", 3.0),
    ("grossista", "rice", 24.0),
    ("grossista", "dashi", 16.0),
    ("grossista", "edamame", 10.0),
    ("grossista", "tea", 30.0),
    ("grossista", "beer", 50.0),
    ("grossista", "sake", 24.0),
    ("grossista", "umeshu", 8.0),
    ("grossista", "yuzu", 10.0),
    ("grossista", "amazake", 6.0),
];

/// Money the bot keeps back.
pub const RESERVE: f64 = 400.0;

/// The bot's afternoon: buy, build, hire, rest the tired, open the doors. Returns the events.
pub fn afternoon(g: &mut Game, plan: &[Step], done: &mut [bool]) -> Vec<Event> {
    let mut log = Vec::new();
    let snap = g.snapshot();
    let shop = snap.shop.clone().unwrap();
    // Buy up to the targets (weekly suppliers: a week's worth).
    for (market, item, target) in STOCK {
        let have: f64 = shop
            .lots
            .iter()
            .filter(|l| l.item == item && !l.spoiled)
            .map(|l| l.qty)
            .sum();
        let want = if market == "grossista" { target * 2.0 } else { target } - have;
        if want < 1.0 {
            continue;
        }
        let offer = shop
            .markets
            .iter()
            .find(|m| m.id == market)
            .and_then(|m| m.offers.iter().find(|o| o.ingredient == item).cloned());
        let Some(o) = offer else { continue };
        let qty = want.min(o.qty).floor();
        if qty < 1.0 || g.money() - qty * o.price < RESERVE / 2.0 {
            continue;
        }
        if let Ok(e) = g.apply(Command::Buy {
            market: market.into(),
            item: item.into(),
            qty,
        }) {
            log.extend(e);
        }
    }
    // Throw away what spoiled.
    for l in g.snapshot().shop.unwrap().lots {
        if l.spoiled {
            let _ = g.apply(Command::Discard { lot: l.id });
        }
    }
    // The plan, in order, what can be afforded (one hire a day).
    let mut hired = false;
    for (i, s) in plan.iter().enumerate() {
        if done[i] {
            continue;
        }
        let r = match s {
            Step::Do(c) => {
                let cost = match c {
                    Command::Dig { room, .. } => g.rs.room(room).map_or(0.0, |r| g.rs.rooms[r].cost),
                    Command::Build { unit, .. } => {
                        g.rs.unit(unit).map_or(0.0, |u| g.rs.units[u].cost)
                    }
                    _ => 0.0,
                };
                if g.money() - cost < RESERVE {
                    continue;
                }
                g.apply(c.clone())
            }
            Step::Hire(staff) => {
                // A hand is taken on once everything before it in the plan stands.
                if hired || g.money() < RESERVE || g.day < 2 || done[..i].iter().any(|d| !d) {
                    continue;
                }
                hired = true;
                g.apply(Command::Hire {
                    staff: staff.clone(),
                })
            }
        };
        if let Ok(e) = r {
            log.extend(e);
            done[i] = true;
        }
    }
    // Dishes whose station now stands go on the menu.
    let units: Vec<String> = g.snapshot().units.iter().map(|u| u.unit.clone()).collect();
    for m in g.snapshot().menu {
        let station = match m.service.as_str() {
            "karaage" | "agedashi" | "tamagoyaki" => Some("fryer"),
            "oden" | "ochazuke" => Some("odenpot"),
            _ => None,
        };
        if !m.on && station.map_or(true, |st| units.iter().any(|u| u == st)) {
            let _ = g.apply(Command::Menu {
                service: m.service.clone(),
                on: Some(true),
                price: None,
            });
        }
    }
    // A night off for whoever is worn out, if someone else can do the job.
    let crew = g.snapshot().shop.unwrap().crew;
    for m in &crew {
        let others = crew.iter().filter(|o| o.id != m.id && o.on).count();
        let off = m.tired > 70.0 && others >= 2;
        if off == m.on {
            let _ = g.apply(Command::Shift {
                member: m.id,
                on: !off,
            });
        }
    }
    log.extend(g.apply(Command::Next).expect("next"));
    log
}

/// Plays until the season is over or `nights` nights are done.
pub fn play(g: &mut Game, nights: u32) -> Vec<Event> {
    let plan = plan();
    let mut done = vec![false; plan.len()];
    let mut log = Vec::new();
    while !g.over && g.nights_done < nights {
        if g.snapshot().build {
            log.extend(afternoon(g, &plan, &mut done));
        } else {
            log.extend(g.apply(Command::Tick { n: 30 }).expect("tick"));
        }
    }
    log
}

pub fn money(g: &Game) -> f64 {
    global(g, "Euro")
}
