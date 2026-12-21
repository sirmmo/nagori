//! The bot plays whole seasons of Nagori through the OpenInn engine (as OpenInn's own tests do for
//! its rulesets), an endless stretch, and replays.
use nagori_sim::{new_game, play, Options};
use openinn::{Event, Game, Mode};

#[test]
fn the_bot_plays_a_whole_first_week() {
    for seed in ["1", "2", "3"] {
        let mut g = new_game(Options::default(), seed, Mode::Season);
        let log = play(&mut g, u32::MAX);
        assert!(g.over, "seed {seed}: the season did not end");
        assert!(g.stats.served > 300, "seed {seed}: {:?}", g.stats);
        assert!(g.stats.happy > 3 * g.stats.angry, "seed {seed}: {:?}", g.stats);
        assert!(log.iter().any(|e| matches!(e, Event::Inspection { .. })), "no ASL visit");
        assert!(g.money() > 0.0, "seed {seed}: money {}", g.money());
        let rep = g.snapshot().globals.iter().find(|(k, _)| k == "Reputation").unwrap().1;
        assert!(rep > 10.0, "seed {seed}: reputation {rep}");
    }
}

#[test]
fn every_option_off_still_plays() {
    let o = Options {
        placement: false,
        inspection: false,
        occasions: false,
    };
    let mut g = new_game(o, "plain", Mode::Season);
    play(&mut g, u32::MAX);
    assert!(g.over && g.stats.served > 200, "{:?}", g.stats);
    assert!(g.forecast(None).unwrap().scores.is_empty());
}

#[test]
fn endless_grows_for_three_weeks() {
    let mut g = new_game(Options::default(), "endless", Mode::Endless);
    play(&mut g, 21);
    assert!(!g.over);
    let f = g.forecast(None).unwrap();
    assert!(f.seats > 14, "{} seats", f.seats);
}

#[test]
fn a_replayed_save_is_the_same_game() {
    let mut g = new_game(Options::default(), "replay", Mode::Season);
    play(&mut g, 3);
    let again = Game::replay_mode(g.rs.clone(), "replay", Mode::Season, &g.commands).unwrap();
    assert_eq!(again.fingerprint(), g.fingerprint());
}
