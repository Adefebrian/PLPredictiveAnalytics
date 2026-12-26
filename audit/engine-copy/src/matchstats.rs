// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! Shots, corners, fouls, cards and possession, given the two sides' expected
//! goals and how the match unfolds (time leading, trailing, a man up or down).
//! Learned on Premier League seasons; the Championship borrows the patterns.
use crate::backtest::{Said, Slate};
use crate::data::{Dataset, PL};
use crate::events::{Game, Kind};
use crate::glm::{self, Link};
use crate::inplay::{Match, Moments, Reactions};
use crate::util::{Rng, ln_gamma, mean};
use rayon::prelude::*;
use crate::util::HashMap;

pub const SAVED: usize = 0;
pub const OFF: usize = 1;
pub const CORNERS: usize = 2;
pub const FOULS: usize = 3;
pub const YELLOWS: usize = 4;
pub const KINDS: usize = 5;
pub const NAMES: [&str; KINDS] = ["shots saved", "shots off target", "corners", "fouls", "yellow cards"];
const K: usize = 7;

/// Share of the match one side spent leading, trailing, and with more men minus fewer.
#[derive(Clone, Copy, Debug, Default)]
pub struct Script {
    pub lead: f64,
    pub trail: f64,
    pub men: f64,
}

/// Scripts of both sides from goal and red-card times.
pub fn scripts(goals: &[(u8, u8)], reds: &[(u8, u8)]) -> [Script; 2] {
    let mut out = [Script::default(); 2];
    let (mut d, mut m, mut last) = (0i32, 0i32, 0u8);
    let mut add = |d: i32, m: i32, len: u8| {
        let w = len as f64 / 90.0;
        for s in 0..2 {
            let (d, m) = if s == 0 { (d, m) } else { (-d, -m) };
            if d > 0 { out[s].lead += w } else if d < 0 { out[s].trail += w }
            out[s].men += w * m.signum() as f64;
        }
    };
    let mut all: Vec<(u8, u8, bool)> = goals.iter().map(|g| (g.0, g.1, false)).chain(reds.iter().map(|g| (g.0, g.1, true))).collect();
    all.sort();
    for (t, s, red) in all {
        add(d, m, t - last);
        last = t;
        let v = if s == 0 { 1 } else { -1 };
        if red { m -= v } else { d += v }
    }
    add(d, m, 90 - last);
    out
}

fn row(own: f64, opp: f64, home: bool, s: &Script) -> [f64; K] {
    [1.0, own.ln(), opp.ln(), home as u8 as f64, s.lead, s.trail, s.men]
}

#[derive(Clone, Debug)]
pub struct Counts {
    beta: [Vec<f64>; KINDS],
    /// Negative binomial size: small means scattered.
    pub size: [f64; KINDS],
    /// Variance of the pressure that shots and corners of one side share in a match.
    pub shared: f64,
}
impl Counts {
    pub fn mean(&self, k: usize, own: f64, opp: f64, home: bool, s: &Script) -> f64 {
        row(own, opp, home, s).iter().zip(&self.beta[k]).map(|(a, b)| a * b).sum::<f64>().exp()
    }
    /// All counts of one side in one match, given each kind's mean.
    pub fn draw(&self, mean: [f64; KINDS], r: &mut Rng) -> [u32; KINDS] {
        let u = if self.shared > 1e-4 { r.gamma_mean(1.0 / self.shared, 1.0) } else { 1.0 };
        let mut out = [0; KINDS];
        for k in 0..KINDS {
            // What is left of each kind's scatter once the shared part is taken out.
            let (m, own) = if k <= CORNERS { (mean[k] * u, (1.0 / self.size[k] - self.shared) / (1.0 + self.shared)) } else { (mean[k], 1.0 / self.size[k]) };
            let l = if own > 1e-3 { r.gamma_mean(1.0 / own, m) } else { m };
            out[k] = r.poisson(l);
        }
        out
    }
    fn learn(rows: &[&Row]) -> Counts {
        let w = vec![1.0; rows.len()];
        let x: Vec<f64> = rows.iter().flat_map(|r| row(r.rate[0], r.rate[1], r.home, &r.script)).collect();
        let fit = |k: usize| {
            let y: Vec<f64> = rows.iter().map(|r| r.y[k]).collect();
            let b = glm::fit(Link::Log, &x, K, &y, &vec![0.0; y.len()], &w, 1.0);
            let mu: Vec<f64> = x.chunks(K).map(|v| v.iter().zip(&b).map(|(a, b)| a * b).sum::<f64>().exp()).collect();
            let size = [1.5f64, 2.5, 4.0, 6.0, 9.0, 13.0, 20.0, 35.0, 60.0, 120.0, 400.0].into_iter()
                .max_by(|a, b| { let l = |s: f64| y.iter().zip(&mu).map(|(y, m)| log_nb(*y, *m, s)).sum::<f64>(); l(*a).total_cmp(&l(*b)) }).unwrap();
            (b, size)
        };
        let f: Vec<_> = (0..KINDS).into_par_iter().map(fit).collect();
        let mut c = Counts { size: [0, 1, 2, 3, 4].map(|k| f[k].1), beta: [0, 1, 2, 3, 4].map(|k| f[k].0.clone()), shared: 0.0 };
        c.shared = mean(&rows.iter().flat_map(|r| {
            let e = [SAVED, OFF, CORNERS].map(|k| r.y[k] / c.mean(k, r.rate[0], r.rate[1], r.home, &r.script) - 1.0);
            [e[0] * e[1], e[0] * e[2], e[1] * e[2]]
        }).collect::<Vec<_>>()).max(0.0);
        c
    }
}
pub fn log_nb(y: f64, m: f64, s: f64) -> f64 {
    ln_gamma(y + s) - ln_gamma(s) - ln_gamma(y + 1.0) + s * (s / (s + m)).ln() + y * (m / (s + m)).ln()
}

pub struct Row {
    pub season: u16,
    pub club: u16,
    pub rate: [f64; 2],
    pub home: bool,
    pub script: Script,
    pub y: [f64; KINDS],
    pub scored: f64,
}

/// One row per side of every Premier League match with statistics and complete goal times.
pub fn rows(d: &Dataset, s: &[Slate], said: &[Said], m: &HashMap<(u16, u16, u16), Moments>) -> Vec<Row> {
    let stats: HashMap<_, _> = d.judge_rows().iter().filter(|x| x.f.comp == PL).filter_map(|x| Some(((x.f.season, x.f.home, x.f.away), x.stats?))).collect();
    let mut out = vec![];
    for (x, y) in s.iter().zip(said).filter(|(x, _)| x.f.comp == PL) {
        let k = (x.f.season, x.f.home, x.f.away);
        let (Some(st), Some(mo)) = (stats.get(&k), m.get(&k)) else { continue };
        let sc = scripts(&mo.goals, &mo.reds);
        let goals = [x.score.0 as f32, x.score.1 as f32];
        for i in 0..2 {
            let on = st.on_target[i].max(goals[i]);
            out.push(Row {
                season: k.0, scored: goals[i] as f64, club: if i == 0 { k.1 } else { k.2 }, home: i == 0, script: sc[i],
                rate: [y.rates[i].exp(), y.rates[1 - i].exp()],
                y: [on - goals[i], (st.shots[i] - on).max(0.0), st.corners[i], st.fouls[i], st.yellows[i]].map(f64::from),
            });
        }
    }
    out
}

/// Seasons used for learning: habits and refereeing change, so only the last few.
pub const MEMORY: u16 = 5;
pub fn learn(rows: &[Row], before: u16) -> Counts {
    // From 2013/14 the source counts far fewer shots as on target; the two must not be mixed.
    let from = if before > 2013 { (before - MEMORY).max(2013) } else { before - MEMORY };
    Counts::learn(&rows.iter().filter(|r| r.season < before && r.season >= from).collect::<Vec<_>>())
}

/// How far a club's own habit departs from what its strength suggests, shrunk toward one.
/// Prior weight in matches, chosen on 2016/17 to 2018/19 (see `audit`).
pub const PRIOR: [f64; KINDS] = [40.0, 20.0, 40.0, 40.0, 20.0];
pub fn habit(k: usize, seen: f64, expected: f64, matches: f64) -> f64 {
    blend(PRIOR[k], seen, expected, matches)
}
fn blend(prior: f64, seen: f64, expected: f64, matches: f64) -> f64 {
    if matches == 0.0 {
        return 1.0;
    }
    let add = prior * expected / matches;
    (seen + add) / (expected + add)
}

/* ---------- possession ---------- */

/// Share of the two sides' passes: a line on the log ratio of expected goals and the script.
#[derive(Clone, Debug)]
pub struct Ball {
    beta: Vec<f64>,
    pub sd: f64,
}
impl Ball {
    fn x(own: f64, opp: f64, s: &Script) -> [f64; 3] {
        [(own / opp).ln(), s.lead - s.trail, s.men]
    }
    /// Home side's share, before noise, on the logit scale.
    pub fn logit(&self, own: f64, opp: f64, s: &Script) -> f64 {
        self.beta[0] + Self::x(own, opp, s).iter().zip(&self.beta[1..]).map(|(a, b)| a * b).sum::<f64>()
    }
    pub fn draw(&self, own: f64, opp: f64, s: &Script, r: &mut Rng) -> f64 {
        let z = self.logit(own, opp, s) + self.sd * r.normal();
        100.0 / (1.0 + (-z).exp())
    }
    pub fn learn(v: &[(f64, f64, Script, f64)]) -> Ball {
        let x: Vec<f64> = v.iter().flat_map(|r| { let q = Self::x(r.0, r.1, &r.2); [1.0, q[0], q[1], q[2]] }).collect();
        let y: Vec<f64> = v.iter().map(|r| (r.3 / (1.0 - r.3)).ln()).collect();
        let beta = glm::fit(Link::Identity, &x, 4, &y, &vec![0.0; y.len()], &vec![1.0; y.len()], 0.1);
        let mut b = Ball { beta, sd: 0.0 };
        b.sd = mean(&v.iter().zip(&y).map(|(r, y)| (y - b.logit(r.0, r.1, &r.2)).powi(2)).collect::<Vec<_>>()).sqrt();
        b
    }
}

/// Event matches lined up with the forecasts made for them: home rate, away rate, home script, pass share.
pub fn passes(d: &Dataset, games: &[Game], season: u16, s: &[Slate], said: &[Said]) -> Vec<(f64, f64, Script, f64)> {
    let by: HashMap<(u16, u16), &Said> = s.iter().zip(said).filter(|(x, _)| x.f.comp == PL && x.f.season == season).map(|(x, y)| ((x.f.home, x.f.away), y)).collect();
    games.iter().filter_map(|g| {
        let y = by.get(&(d.clubs.get(&g.names[0])?, d.clubs.get(&g.names[1])?))?;
        let n = |side: u8| g.acts.iter().filter(|a| a.side == side && matches!(a.kind, Kind::Pass | Kind::Cross)).count() as f64;
        let mut goals: Vec<(u8, u8)> = g.acts.iter().filter_map(|a| crate::ratings::scored_by(a).map(|s| (((a.sec / 60.0) as u8).min(44) + 45 * (a.period - 1), s))).collect();
        goals.sort();
        let reds: Vec<(u8, u8)> = g.men.iter().filter_map(|m| m.red.map(|t| ((t as u8).min(89), m.side))).collect();
        Some((y.rates[0].exp(), y.rates[1].exp(), scripts(&goals, &reds)[0], n(0) / (n(0) + n(1))))
    }).collect()
}

/* ---------- the test ---------- */

/// Everything is learned on seasons before the judged ones.
pub fn audit(d: &Dataset, s: &[Slate], said: &[Said], judged: std::ops::RangeInclusive<u16>) {
    let m = crate::inplay::moments(d);
    let all = rows(d, s, said, &m);
    let react = Reactions::learn(s, said, &m, |y| y < *judged.start());
    println!("match statistics, learned on the {MEMORY} seasons before each judged one; judged {judged:?}");
    const TRY: [f64; 5] = [10.0, 20.0, 40.0, 80.0, 1e9];
    for (name, span) in [("2016/17 to 2018/19, used to choose", 2016..=2018u16), ("judged", judged.clone())] {
        let mut l = [[0.0; 5]; KINDS];
        for t in span {
            let c = learn(&all, t.max(2014));
            let mut e: HashMap<u16, ([[f64; 2]; KINDS], f64)> = HashMap::default();
            for x in all.iter().filter(|x| x.season == t) {
                let e = e.entry(x.club).or_default();
                for k in 0..KINDS {
                    let mu = c.mean(k, x.rate[0], x.rate[1], x.home, &x.script);
                    for (j, p) in TRY.iter().enumerate() {
                        l[k][j] -= log_nb(x.y[k], mu * blend(*p, e.0[k][0], e.0[k][1], e.1), c.size[k]);
                    }
                    e.0[k][0] += x.y[k];
                    e.0[k][1] += mu;
                }
                e.1 += 1.0;
            }
        }
        println!("  club habit against no habit, {name}: {}", (0..KINDS).map(|k| format!("{} {}", NAMES[k], (0..4).map(|j| format!("{:+.1}", l[k][j] - l[k][4])).collect::<Vec<_>>().join("/"))).collect::<Vec<_>>().join("; "));
    }
    let (mut ll, mut n) = ([[0.0; 3]; KINDS], 0.0);
    let mut inside = [[0.0; 2]; KINDS + 2];
    let mut seen: HashMap<(u16, u16), ([[f64; 2]; KINDS], f64)> = HashMap::default();
    let mut r = Rng::new(7);
    for t in judged {
        let c = learn(&all, t);
        let past: Vec<&Row> = all.iter().filter(|x| x.season < t && x.season >= t - MEMORY).collect();
        let flat: Vec<f64> = (0..KINDS).map(|k| mean(&past.iter().map(|x| x.y[k]).collect::<Vec<_>>())).collect();
        for x in all.iter().filter(|x| x.season == t) {
            let e = seen.entry((t, x.club)).or_default();
            n += 1.0;
            let mut own = [1.0; KINDS];
            for k in 0..KINDS {
                let mu = c.mean(k, x.rate[0], x.rate[1], x.home, &x.script);
                own[k] = habit(k, e.0[k][0], e.0[k][1], e.1);
                ll[k][0] -= log_nb(x.y[k], flat[k], c.size[k]);
                ll[k][1] -= log_nb(x.y[k], mu, c.size[k]);
                ll[k][2] -= log_nb(x.y[k], mu * own[k], c.size[k]);
                e.0[k][0] += x.y[k];
                e.0[k][1] += mu;
            }
            e.1 += 1.0;
            // Before kick-off the script is unknown: average over simulated matches.
            let D: usize = if std::env::var("AUDIT_STATS").is_ok() { 2000 } else { 300 }; // AUDIT
            let g = Match::new(&react, if x.home { x.rate } else { [x.rate[1], x.rate[0]] });
            let mut below = [[0.0; 2]; KINDS + 2];
            let mut kept: Vec<Vec<f64>> = vec![vec![]; KINDS + 2]; // AUDIT
            for _ in 0..D {
                let (goals, reds, now) = g.play(&mut r);
                let sc = scripts(&goals, &reds)[!x.home as usize];
                let y = c.draw([0, 1, 2, 3, 4].map(|k| c.mean(k, x.rate[0], x.rate[1], x.home, &sc) * own[k]), &mut r).map(f64::from);
                let on = y[SAVED] + now.goals[!x.home as usize] as f64;
                for (k, v) in y.iter().copied().chain([on, on + y[OFF]]).enumerate() {
                    kept[k].push(v); // AUDIT
                    let real = if k < KINDS { x.y[k] } else { x.y[SAVED] + (k - KINDS) as f64 * x.y[OFF] };
                    // Goals are part of both totals, on both sides of the comparison.
                    let real = if k < KINDS { real } else { real + x.scored };
                    below[k][0] += (v < real) as u8 as f64;
                    below[k][1] += (v == real) as u8 as f64;
                }
            }
            if let Ok(path) = std::env::var("AUDIT_STATS") { // AUDIT: what would have been published for this side, and what came
                use std::io::Write;
                let mut f = std::fs::OpenOptions::new().append(true).create(true).open(path).unwrap();
                for k in 0..KINDS + 2 {
                    kept[k].sort_by(f64::total_cmp);
                    let q = |p| crate::util::quantile(&kept[k], p);
                    let real = if k < KINDS { x.y[k] } else { x.y[SAVED] + (k - KINDS) as f64 * x.y[OFF] + x.scored };
                    let some = kept[k].iter().filter(|v| **v > 0.0).count() as f64 / kept[k].len() as f64;
                    writeln!(f, "{t},{},{},{k},{real},{},{},{},{},{},{},{some}", n as usize, x.club, mean(&kept[k]), q(0.05), q(0.25), q(0.5), q(0.75), q(0.95)).unwrap();
                }
            }
            for k in 0..KINDS + 2 {
                let pit = (below[k][0] + r.f() * below[k][1]) / D as f64;
                inside[k][0] += (0.05..=0.95).contains(&pit) as u8 as f64;
                inside[k][1] += (0.25..=0.75).contains(&pit) as u8 as f64;
            }
        }
    }
    for k in 0..KINDS + 2 {
        let name = if k < KINDS { NAMES[k] } else if k == KINDS { "shots on target" } else { "shots" };
        let loss = if k < KINDS { format!("  loss: average {:.4}, by match {:.4}, with club habit {:.4}", ll[k][0] / n, ll[k][1] / n, ll[k][2] / n) } else { String::new() };
        println!("  {name:<17} 90% range holds {:.1}%, 50% range {:.1}%{loss}", 100.0 * inside[k][0] / n, 100.0 * inside[k][1] / n);
    }
    let (w, b) = rayon::join(crate::events::wyscout, crate::events::statsbomb);
    let (w, b) = (passes(d, &w, 2017, s, said), passes(d, &b, 2015, s, said));
    for (name, train, test) in [("learned 2015/16, judged 2017/18", &b, &w), ("learned 2017/18, judged 2015/16", &w, &b)] {
        let q = Ball::learn(train);
        let (mut e0, mut e1, mut k) = (0.0, 0.0, [0.0; 2]);
        for t in test {
            let y = (t.3 / (1.0 - t.3)).ln();
            let z = (y - q.logit(t.0, t.1, &t.2)) / q.sd;
            e0 += (y - q.beta[0]).powi(2);
            e1 += (z * q.sd).powi(2);
            k[0] += (z.abs() < 1.645) as u8 as f64;
            k[1] += (z.abs() < 0.674) as u8 as f64;
        }
        println!("  possession, {name}: explains {:.0}% of the variation, 90% range holds {:.1}%, 50% range {:.1}% (n {})", 100.0 * (1.0 - e1 / e0), 100.0 * k[0] / test.len() as f64, 100.0 * k[1] / test.len() as f64, test.len());
    }
}
