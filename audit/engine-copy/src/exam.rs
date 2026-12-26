// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! Yardsticks: the spent first exam, this season so far, and market odds. Nothing here
//! feeds the model.
use crate::backtest::{self, Said, Slate, run_dixon_coles, run_dynamic};
use crate::data::{CH, Dataset, EXAM, PL, Table};
use crate::experts::{dixon_coles, dynamic};
use crate::lab::Lab;
use crate::metrics::{Judged, paired, summary};
use crate::model::Model;
use crate::score::Grid;
use crate::util::HashMap;

fn judge(s: &[Slate], said: &[Grid], season: u16, comp: u8) -> Vec<Judged> {
    s.iter().zip(said).filter(|(x, _)| x.f.comp == comp && x.f.season == season).map(|(x, y)| x.judge(y)).collect()
}

/// Market chances by (home, away), opening and closing. Only ever used here, for comparison.
fn market(d: &Dataset, file: &str) -> HashMap<(u16, u16), [[f64; 3]; 2]> {
    let t = Table::read(file);
    let of = |r: &csv::StringRecord, w: &str| {
        let p = ["home", "draw", "away"].map(|k| t.n(r, &format!("{w}_{k}_prob")).unwrap_or(f64::NAN));
        let all: f64 = p.iter().sum();
        p.map(|x| x / all)
    };
    let club = |r, k| d.clubs.get(t.s(r, k)).unwrap_or_else(|| panic!("unknown club {}", t.s(r, k)));
    t.rows.iter().map(|r| ((club(r, "home_team"), club(r, "away_team")), [of(r, "open"), of(r, "close")])).collect()
}

fn against_market(d: &Dataset, file: &str, s: &[Slate], season: u16, list: &[(&str, &[Grid])]) {
    let odds = market(d, file);
    let used: Vec<usize> = (0..s.len()).filter(|i| s[*i].f.season == season && s[*i].f.comp == PL).filter(|i| odds.get(&(s[*i].f.home, s[*i].f.away)).is_some_and(|o| o.iter().flatten().all(|x| x.is_finite()))).collect();
    println!("  against the market, {} Premier League matches with both prices", used.len());
    let of = |k: usize| -> Vec<Judged> { used.iter().map(|i| Judged { p: odds[&(s[*i].f.home, s[*i].f.away)][k], ..s[*i].judge(&list[0].1[*i]) }).collect() };
    let (open, close) = (of(0), of(1));
    for (name, v) in [("market, opening", &open), ("market, closing", &close)] {
        let x = summary(v);
        println!("    {name:<18} log loss {:.5} rps {:.5} brier {:.5} cal {:.4}", x.log_loss, x.rps, x.brier, x.calibration);
    }
    for (name, said) in list {
        let v: Vec<Judged> = used.iter().map(|i| s[*i].judge(&said[*i])).collect();
        let x = summary(&v);
        let (a, b) = (paired(&open, &v, Judged::log_loss), paired(&close, &v, Judged::log_loss));
        println!("    {name:<18} log loss {:.5} rps {:.5} brier {:.5} cal {:.4} | v opening {:+.5} [{:+.5}, {:+.5}] | v closing {:+.5} [{:+.5}, {:+.5}]", x.log_loss, x.rps, x.brier, x.calibration, a.0, a.1, a.2, b.0, b.1, b.2);
    }
}

/// The first exam (England 2025/26) is spent: its results are known and may be reported, never used
/// to choose. This prints it again, with 2026/27 so far, for v0, v1 and the released model.
pub fn yardstick() {
    let lab = Lab::release();
    let model = Model::fit(&lab);
    let (d, s) = (&lab.lands[0].d, &lab.lands[0].slate);
    let (v0, v1) = rayon::join(|| run_dixon_coles(d, s, dixon_coles::Config::reference()), || run_dynamic(d, s, dynamic::Config::chances()));
    let grids = |v: &[Said]| -> Vec<Grid> { v.iter().map(Said::grid).collect() };
    let (v0, v1) = (grids(&v0), grids(&v1));
    let mut now = v1.clone();
    for (k, r) in lab.keys.iter().zip(&model.rates).filter(|(k, _)| k.land == 0) {
        now[k.at] = Grid::of(r[0].exp(), r[1].exp(), model.shapes[&k.season]);
    }
    let list: [(&str, &[Grid]); 3] = [("released model", &now), ("v1", &v1), ("reference (v0)", &v0)];
    for season in [EXAM, 2026] {
        println!("{season}/{} {}", (season + 1) % 100, if season == EXAM { "(spent exam, reported again)" } else { "so far, each match forecast on its own morning" });
        for (name, comp) in [("Premier League", PL), ("Championship", CH)] {
            println!("{name}");
            let r = judge(s, &v0, season, comp);
            for (n, v) in &list {
                backtest::line(n, &judge(s, v, season, comp), &r);
            }
        }
        let both = |v: &[Grid]| -> Vec<Judged> { [PL, CH].iter().flat_map(|c| judge(s, v, season, *c)).collect() };
        println!("Both divisions");
        for (n, v) in &list {
            backtest::line(n, &both(v), &both(&v0));
        }
        against_market(d, if season == EXAM { "odds-2526/premier_league_2025_26_closing_odds.csv" } else { "odds-2627/premier_league_2026_27_odds.csv" }, s, season, &list);
    }
}
