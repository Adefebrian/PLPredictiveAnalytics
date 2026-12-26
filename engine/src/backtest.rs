//! Walk-forward testing: every forecast is made on the morning of the match
//! from rows dated before that day, then judged against the result.
use crate::data::{CH, Dataset, Fixture, PL};
use crate::experts::dixon_coles::{self, DixonColes};
use crate::experts::dynamic::{self, Dynamic};
use crate::metrics::{Judged, Summary, paired, summary};
use crate::score::{Grid, result};
use rayon::prelude::*;

/// Seasons judged during development. Championship files are missing for
/// 2016/17 and 2017/18, so 2018/19 starts cold and is used for learning only.
pub fn judged(season: u16, comp: u8) -> bool {
    match comp {
        PL => (2015..=2024).contains(&season),
        CH => season == 2015 || (2019..=2024).contains(&season),
        _ => false,
    }
}

/// One match to forecast, with its result kept for judging and for training later seasons.
#[derive(Clone, Copy)]
pub struct Slate {
    pub f: Fixture,
    pub score: (u8, u8),
}
impl Slate {
    pub fn result(&self) -> usize {
        result(self.score.0, self.score.1)
    }
    pub fn block(&self) -> u32 {
        self.f.comp as u32 * 100_000 + (self.f.date / 7) as u32
    }
    pub fn judge(&self, g: &Grid) -> Judged {
        Judged { p: g.outcome(), exact: g.at(self.score.0 as usize, self.score.1 as usize), result: self.result(), block: self.block() }
    }
}

/// League matches of both divisions in date order.
pub fn slate(d: &Dataset, from: u16) -> Vec<Slate> {
    d.judge_rows().iter().filter(|m| m.f.comp <= CH && m.f.season >= from && !m.f.playoff).map(|m| Slate { f: m.f, score: (m.hg, m.ag) }).collect()
}

/// Calls `step` once per match day with the indices of that day's matches.
fn by_day(s: &[Slate], mut step: impl FnMut(i32, &[usize])) {
    let mut i = 0;
    while i < s.len() {
        let day = s[i].f.date;
        let j = i + s[i..].iter().take_while(|x| x.f.date == day).count();
        step(day, &(i..j).collect::<Vec<_>>());
        i = j;
    }
}

/// Forecast of one expert for one match.
#[derive(Clone, Copy, Debug, Default)]
pub struct Said {
    pub rates: [f64; 2],
    pub rho: f64,
    pub var: f64,
}
impl Said {
    pub fn grid(&self) -> Grid {
        Grid::dixon_coles(self.rates[0].exp(), self.rates[1].exp(), self.rho)
    }
}

pub fn run_dixon_coles(d: &Dataset, s: &[Slate], c: dixon_coles::Config) -> Vec<Said> {
    let mut e = DixonColes::new(c, d.clubs.len());
    let mut out = vec![Said::default(); s.len()];
    by_day(s, |day, ix| {
        e.fit(d.as_of(day), s[ix[0]].f.season);
        for &i in ix {
            out[i] = Said { rates: e.predict(&s[i].f), rho: e.rho, var: 0.0 };
        }
    });
    out
}

pub fn run_dynamic(d: &Dataset, s: &[Slate], c: dynamic::Config) -> Vec<Said> {
    let mut e = Dynamic::new(c, d);
    let mut out = vec![Said::default(); s.len()];
    by_day(s, |day, ix| {
        e.advance(d.as_of(day));
        for &i in ix {
            e.enter(&s[i].f);
        }
        for &i in ix {
            let (rates, var) = e.predict(&s[i].f);
            out[i] = Said { rates, rho: -0.05, var };
        }
    });
    out
}

pub fn judge(s: &[Slate], said: &[Said], comp: u8) -> Vec<Judged> {
    s.iter().zip(said).filter(|(x, _)| x.f.comp == comp && judged(x.f.season, comp)).map(|(x, y)| x.judge(&y.grid())).collect()
}

/// Both divisions together.
pub fn judge_all(s: &[Slate], said: &[Said]) -> Vec<Judged> {
    s.iter().zip(said).filter(|(x, _)| judged(x.f.season, x.f.comp)).map(|(x, y)| x.judge(&y.grid())).collect()
}

pub fn line(name: &str, a: &[Judged], reference: &[Judged]) {
    let Summary { n, log_loss, rps, brier, exact, calibration } = summary(a);
    let (d, lo, hi) = paired(reference, a, Judged::log_loss);
    let (de, elo, ehi) = paired(reference, a, Judged::exact_loss);
    println!("{name:<26} n{n} ll {log_loss:.5} rps {rps:.5} brier {brier:.5} exact {exact:.5} cal {calibration:.4} | dll {d:+.5} [{lo:+.5}, {hi:+.5}] | dexact {de:+.5} [{elo:+.5}, {ehi:+.5}]");
}

/// Prequential check of filter settings: mean Poisson loss and 1X2 loss per division.
pub fn tune_dynamic(d: &Dataset, shots: bool) {
    let s = slate(d, 2012);
    let mut best = if shots { dynamic::Config::chances() } else { dynamic::Config::goals() };
    let score = |c: &dynamic::Config| {
        let said = run_dynamic(d, &s, *c);
        let l = |comp| summary(&judge(&s, &said, comp));
        let (p, c) = (l(PL), l(CH));
        // Chances exist for the Premier League only, so that model is tuned there.
        (if shots { p.log_loss + 0.5 * p.exact } else { 0.5 * (p.log_loss + c.log_loss) + 0.25 * (p.exact + c.exact) }, p.log_loss, c.log_loss)
    };
    let mut top = score(&best);
    println!("start {best:?} {top:?}");
    type Knob = (&'static str, fn(&mut dynamic::Config) -> &mut f64);
    let mut knobs: Vec<Knob> = vec![("drift", |c| &mut c.drift), ("summer", |c| &mut c.summer), ("pull", |c| &mut c.pull), ("manager", |c| &mut c.manager), ("league_drift", |c| &mut c.league_drift)];
    if shots {
        knobs = vec![("info", |c| &mut c.info), ("goal_weight", |c| &mut c.goal_weight), ("shot_mix", |c| &mut c.shot_mix), ("drift", |c| &mut c.drift), ("summer", |c| &mut c.summer)];
    }
    for round in 0..2 {
        for (name, k) in &knobs {
            let tries: Vec<(dynamic::Config, (f64, f64, f64))> = [0.0, 0.4, 0.6, 0.8, 1.25, 1.6, 2.5]
                .par_iter()
                .map(|f| {
                    let mut c = best;
                    *k(&mut c) *= f;
                    if c.shot_mix > 1.0 || c.goal_weight > 1.0 || c.pull > 0.9 || c.info == 0.0 {
                        return (c, (9.0, 9.0, 9.0));
                    }
                    (c, score(&c))
                })
                .collect();
            let (c, t) = tries.into_iter().min_by(|a, b| a.1.0.total_cmp(&b.1.0)).unwrap();
            if t.0 < top.0 {
                best = c;
                top = t;
            }
            println!("round {round} {name}: {top:?}");
        }
    }
    println!("best {best:?}");
}
