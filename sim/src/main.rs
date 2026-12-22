//! Plays seasons of Nagori with the bot and reports each night:
//!     cargo run --release -- [season|endless] [nights] [seed...]
use nagori_sim::{new_game, Options};
use openinn::{Event, Mode};
use std::collections::BTreeMap;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let mode = if args.first().map(String::as_str) == Some("endless") {
        Mode::Endless
    } else {
        Mode::Season
    };
    let nights: u32 = args.get(1).and_then(|n| n.parse().ok()).unwrap_or(7);
    let seeds: Vec<String> = if args.len() > 2 {
        args[2..].to_vec()
    } else {
        vec!["1".into(), "2".into(), "3".into()]
    };
    for seed in seeds {
        let mut g = new_game(Options::default(), &seed, mode);
        println!("seed {seed}: start {:.0} euro", g.money());
        let plan = nagori_sim::plan();
        let mut done = vec![false; plan.len()];
        let mut night = 0u32;
        let mut last = g.money();
        while !g.over && g.nights_done < nights {
            let mut log = nagori_sim::afternoon(&mut g, &plan, &mut done);
            while !g.snapshot().build && !g.over {
                log.extend(g.apply(openinn::Command::Tick { n: 30 }).unwrap());
            }
            night += 1;
            let mut tally = Tally::default();
            for e in &log {
                match e {
                    Event::Arrive { .. } => tally.arrived += 1,
                    Event::Serve { service, price, .. } => {
                        tally.served += 1;
                        tally.takings += price;
                        *tally.dishes.entry(service.clone()).or_default() += 1;
                    }
                    Event::Leave { turned: true, .. } => tally.turned += 1,
                    Event::Leave { mood, why, cause, .. } => {
                        if *mood >= 0.5 {
                            tally.happy += 1;
                        } else {
                            tally.angry += 1;
                            *tally.why.entry(format!("{why} ({})", cause.clone().unwrap_or_default())).or_default() += 1;
                        }
                    }
                    Event::Refuse { .. } => tally.refused += 1,
                    Event::Inspection { fine, faults, .. } => {
                        println!("    ASL: fine {fine}, {} faults: {:?}", faults.len(), faults.iter().map(|f| f.fault.clone()).collect::<Vec<_>>())
                    }
                    Event::Occasion { occasion } if occasion != "cold_season" => println!("    occasion: {occasion}"),
                    Event::Spoiled { item, .. } => *tally.spoiled.entry(item.clone()).or_default() += 1,
                    Event::Staff { staff, why, .. } => println!("    staff: {staff} {why}"),
                    Event::Upkeep { amount } => tally.upkeep += amount,
                    Event::Bought { cost, .. } => tally.bought += cost,
                    _ => {}
                }
            }
            let rep = g.snapshot().globals.iter().find(|(k, _)| k == "Reputation").map_or(0.0, |x| x.1);
            tally.report(night, rep, g.money(), &mut last);
            if std::env::var("DISHES").is_ok() {
                println!("    {:?}", tally.dishes);
            }
        }
        let s = g.snapshot();
        let rep = s.globals.iter().find(|(k, _)| k == "Reputation").map_or(0.0, |x| x.1);
        let regs = s.globals.iter().find(|(k, _)| k == "Regulars").map_or(0.0, |x| x.1);
        let f = g.forecast(None).unwrap();
        println!(
            "  end: {:.0} euro, reputation {rep:.1}, regulars {regs:.1}, {} cells, {} seats, crew {}, value {:?}, turned away {}, {:?}\n",
            g.money(),
            s.cells.len(),
            f.seats,
            s.shop.as_ref().unwrap().crew.len(),
            f.scores.first().map(|x| x.total),
            g.turned,
            g.stats
        );
    }
}

#[derive(Default)]
struct Tally {
    arrived: u32,
    served: u32,
    happy: u32,
    angry: u32,
    turned: u32,
    refused: u32,
    takings: f64,
    upkeep: f64,
    bought: f64,
    why: BTreeMap<String, u32>,
    dishes: BTreeMap<String, u32>,
    spoiled: BTreeMap<String, u32>,
}

impl Tally {
    fn report(&self, night: u32, rep: f64, money: f64, last: &mut f64) {
        println!(
            "  night {night}: {} came, {} served, {} happy, {} unhappy, {} turned away, {} cut off, takings {:.0}, bought {:.0}, rent {:.0}, money {:.0} ({:+.0}), rep {rep:.1}",
            self.arrived, self.served, self.happy, self.angry, self.turned, self.refused, self.takings, self.bought, self.upkeep, money, money - *last
        );
        if !self.why.is_empty() {
            println!("    unhappy: {:?}", self.why);
        }
        if !self.spoiled.is_empty() {
            println!("    spoiled: {:?}", self.spoiled);
        }
        *last = money;
    }
}
