// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! Player ratings on our own 0-10 scale.
//! Every on-ball action is worth the change it makes to "we score soon" minus
//! "they score soon", learned from real matches. A keeper is judged on goals
//! prevented: what a shot on target usually yields against what it did yield.
//! The rating never sees a name, reputation, price, nationality, age, club or
//! the final score.
use crate::events::{Act, Game, Kind, Man, NOBODY};
use crate::experts::trees::{Config, Trees};
use crate::glm::{self, Link};
use crate::util::Rng;
use rayon::prelude::*;

const AHEAD: usize = 10;
const FEATURES: usize = 14;

/// What the model sees right after an action: the action, where the ball is now, and the action before.
fn state(acts: &[Act], i: usize) -> [f32; FEATURES] {
    let a = &acts[i];
    let wide = |y: f32| (y - 50.0).abs();
    let away = |p: (f32, f32)| (((100.0 - p.0) * 1.05).powi(2) + ((p.1 - 50.0) * 0.68).powi(2)).sqrt();
    let p = (i > 0 && acts[i - 1].period == a.period).then(|| &acts[i - 1]);
    [
        a.kind as u8 as f32, a.ok as u8 as f32, a.from.0, wide(a.from.1), a.to.0, wide(a.to.1), away(a.to), away(a.from), a.on_target as u8 as f32,
        p.map_or(f32::NAN, |p| p.kind as u8 as f32), p.map_or(f32::NAN, |p| (p.side == a.side) as u8 as f32),
        p.map_or(f32::NAN, |p| if p.side == a.side { p.to.0 } else { 100.0 - p.to.0 }), p.map_or(f32::NAN, |p| (a.sec - p.sec).clamp(0.0, 60.0)),
        p.map_or(f32::NAN, |p| p.ok as u8 as f32),
    ]
}

pub fn scored_by(a: &Act) -> Option<u8> {
    if a.goal { Some(a.side) } else if a.kind == Kind::OwnGoal { Some(1 - a.side) } else { None }
}

pub struct Values {
    score: Trees,
    concede: Trees,
    base: [f64; 2],
    /// Chance that a shot on target goes in: constant, distance, angle offset, header.
    keeper: Vec<f64>,
    penalty: f64,
    /// Chance that a shot of any kind becomes a goal, same columns as `keeper`.
    shot: Vec<f64>,
    /// Goal difference a red card costs over a full match.
    pub red_cost: f64,
    /// How much of a shot's credit follows its outcome; the rest follows the chance itself.
    pub outcome: f64,
}
/// Chosen on Wyscout 2017/18 for repeatability, confirmed on StatsBomb 2015/16. See docs/model/loopholes.md.
pub const OUTCOME: f64 = 0.25;

fn keeper_row(a: &Act) -> [f64; 4] {
    let (x, y) = ((100.0 - a.from.0) as f64 * 1.05, (a.from.1 - 50.0) as f64 * 0.68);
    [1.0, (x * x + y * y).sqrt() / 10.0, y.abs() / 10.0, a.header as u8 as f64]
}

impl Values {
    pub fn learn(games: &[&Game], red_cost: f64, seed: u64) -> Values {
        let (mut x, mut s, mut c) = (vec![], vec![], vec![]);
        let (mut kx, mut ky) = (vec![], vec![]);
        let (mut sx, mut sy) = (vec![], vec![]);
        let (mut pens, mut in_) = (1.0, 0.78);
        let mut r = Rng::new(seed);
        for g in games {
            for i in 0..g.acts.len() {
                let a = &g.acts[i];
                if a.kind == Kind::Penalty {
                    pens += a.on_target as u8 as f64;
                    in_ += a.goal as u8 as f64;
                } else if a.on_target {
                    kx.extend(keeper_row(a));
                    ky.push(a.goal as u8 as f64);
                }
                if a.kind == Kind::Shot {
                    sx.extend(keeper_row(a));
                    sy.push(a.goal as u8 as f64);
                }
                if scored_by(a).is_some() || r.f() < 0.35 {
                    continue;
                }
                let next = g.acts[i + 1..].iter().take(AHEAD).take_while(|b| b.period == a.period).find_map(scored_by);
                x.push(state(&g.acts, i).to_vec());
                s.push((next == Some(a.side)) as u8 as f64);
                c.push((next == Some(1 - a.side)) as u8 as f64);
            }
        }
        let n = x.len();
        let conf = Config { trees: 70, depth: 5, rate: 0.12, min_leaf: 25.0, ridge: 8.0, row_share: 0.6, column_share: 0.6 };
        let base = [crate::util::mean(&s).ln(), crate::util::mean(&c).ln()];
        let one = vec![1.0; n];
        let (score, concede) = rayon::join(|| Trees::fit(&conf, &x, &s, &vec![base[0]; n], &one, seed), || Trees::fit(&conf, &x, &c, &vec![base[1]; n], &one, seed + 1));
        let k = ky.len();
        let shot = glm::fit(Link::Logit, &sx, 4, &sy, &vec![0.0; sy.len()], &vec![1.0; sy.len()], 1.0);
        Values { shot, outcome: OUTCOME, score, concede, base, keeper: glm::fit(Link::Logit, &kx, 4, &ky, &vec![0.0; k], &vec![1.0; k], 1.0), penalty: in_ / pens, red_cost }
    }

    /// "We score soon" minus "they score soon" for the side that just acted.
    fn after(&self, acts: &[Act], i: usize) -> f64 {
        let x = state(acts, i);
        (self.base[0] + self.score.predict(&x)).exp().min(0.95) - (self.base[1] + self.concede.predict(&x)).exp().min(0.95)
    }
    pub fn chance(&self, a: &Act) -> f64 {
        if a.kind == Kind::Penalty {
            return self.penalty;
        }
        let e: f64 = keeper_row(a).iter().zip(&self.shot).map(|(a, b)| a * b).sum();
        1.0 / (1.0 + (-e).exp())
    }
    pub fn on_target_goal(&self, a: &Act) -> f64 {
        if a.kind == Kind::Penalty {
            return self.penalty;
        }
        let e: f64 = keeper_row(a).iter().zip(&self.keeper).map(|(a, b)| a * b).sum();
        1.0 / (1.0 + (-e).exp())
    }
}

/// What one player did in one match, and what it was worth.
#[derive(Clone, Debug, Default)]
pub struct Work {
    pub value: f64,
    /// Value from shooting (goals included), passing and crossing, defending, keeping, everything else.
    pub parts: [f64; 5],
    pub count: [f64; COUNTS],
}
pub const COUNTS: usize = 9;
pub const GOALS: usize = 0;
pub const ASSISTS: usize = 1;
pub const ON_TARGET: usize = 2;
pub const OFF_TARGET: usize = 3;
pub const TACKLES: usize = 4;
pub const INTERCEPTIONS: usize = 5;
pub const FOULS: usize = 6;
pub const CROSSES: usize = 7;
pub const SAVES: usize = 8;
pub const COUNT_NAMES: [&str; COUNTS] = ["goal", "assist", "shot saved", "shot off target", "tackle won", "interception", "foul", "cross", "save"];

/// Values every action of a game and credits it. `per_count` collects (total value, uses) by counted action.
pub fn work(v: &Values, g: &Game, per_count: Option<&mut [(f64, f64); COUNTS]>) -> Vec<Work> {
    let mut out = vec![Work::default(); g.men.len()];
    let mut tally = [(0.0, 0.0); COUNTS];
    let mut before = 0.0;
    let mut last: Option<&Act> = None;
    for (i, a) in g.acts.iter().enumerate() {
        if last.is_none_or(|l| l.period != a.period || scored_by(l).is_some()) {
            before = 0.0;
        } else if last.unwrap().side != a.side {
            before = -before;
        }
        // Both sides' views of one duel arrive as two actions; the running state handles the change of sides.
        let now = match scored_by(a) {
            Some(s) if s == a.side => 1.0,
            Some(_) => -1.0,
            None => v.after(&g.acts, i),
        };
        let shot = matches!(a.kind, Kind::Shot | Kind::Penalty);
        let worth = match a.kind {
            Kind::Keeper => 0.0,
            Kind::Shot | Kind::Penalty => v.outcome * (now - before) + (1.0 - v.outcome) * (v.chance(a) - before),
            _ => now - before,
        };
        let slot = match a.kind {
            _ if a.goal => Some(GOALS),
            _ if a.on_target => Some(ON_TARGET),
            _ if shot => Some(OFF_TARGET),
            _ if a.assist => Some(ASSISTS),
            Kind::Tackle if a.ok => Some(TACKLES),
            _ if a.intercepts => Some(INTERCEPTIONS),
            Kind::Foul => Some(FOULS),
            Kind::Cross => Some(CROSSES),
            _ => None,
        };
        if let Some(s) = slot {
            tally[s].0 += worth;
            tally[s].1 += 1.0;
        }
        if a.who != NOBODY {
            let w = &mut out[a.who as usize];
            w.value += worth;
            let part = match a.kind {
                _ if shot => 0,
                Kind::Pass | Kind::Cross | Kind::SetPiece | Kind::Restart => 1,
                Kind::Tackle | Kind::Aerial | Kind::Interception | Kind::Clearance | Kind::Block | Kind::Foul => 2,
                _ => 4,
            };
            w.parts[part] += worth;
            if let Some(s) = slot {
                w.count[s] += 1.0;
            }
        }
        if a.on_target {
            let minute = a.sec / 60.0 + if a.period == 2 { 45.0 } else { 0.0 };
            let at = |m: &&mut (usize, &Man)| m.1.side != a.side && m.1.role == 0 && m.1.on <= minute + 0.5 && m.1.off >= minute.min(89.5) - 0.5;
            if let Some((k, _)) = g.men.iter().enumerate().collect::<Vec<_>>().iter_mut().find(at) {
                let p = v.on_target_goal(a);
                let worth = if a.goal { p - 1.0 } else { p };
                out[*k].value += worth;
                out[*k].parts[3] += worth;
                if !a.goal {
                    out[*k].count[SAVES] += 1.0;
                    tally[SAVES].0 += worth;
                    tally[SAVES].1 += 1.0;
                }
            }
        }
        before = now;
        last = Some(a);
    }
    for (m, w) in g.men.iter().zip(&mut out) {
        if let Some(t) = m.red {
            w.value -= v.red_cost * (90.0 - t as f64) / 90.0;
        }
    }
    if let Some(p) = per_count {
        for (a, b) in p.iter_mut().zip(tally) {
            a.0 += b.0;
            a.1 += b.1;
        }
    }
    out
}

/// Turns value into a rating: judged against the same position over the same minutes.
#[derive(Clone, Debug)]
pub struct Scale {
    /// Per position: value for appearing, per 90 minutes, its square, spread over a full match, centring.
    pub role: [[f64; 5]; 4],
}
pub const SPREAD: f64 = 0.7;

impl Scale {
    /// `rows`: position, minutes, value.
    pub fn learn(rows: &[(u8, f64, f64)]) -> Scale {
        let mut role = [[0.0; 5]; 4];
        for (p, out) in role.iter_mut().enumerate() {
            let mine: Vec<_> = rows.iter().filter(|r| r.0 as usize == p).collect();
            let x: Vec<f64> = mine.iter().flat_map(|r| [1.0, r.1 / 90.0, (r.1 / 90.0).powi(2)]).collect();
            let y: Vec<f64> = mine.iter().map(|r| r.2).collect();
            let b = glm::fit(Link::Identity, &x, 3, &y, &vec![0.0; y.len()], &vec![1.0; y.len()], 1e-3);
            let usual = |m: f64| b[0] + b[1] * m / 90.0 + b[2] * (m / 90.0).powi(2);
            let full: Vec<f64> = mine.iter().filter(|r| r.1 >= 85.0).map(|r| r.2 - usual(r.1)).collect();
            let sd = crate::util::mean(&full.iter().map(|v| v * v).collect::<Vec<_>>()).sqrt();
            *out = [b[0], b[1], b[2], sd, 0.0];
            // The squash trims great days more than poor ones; two passes put mean and spread back.
            for _ in 0..3 {
                let r: Vec<f64> = mine.iter().filter(|r| r.1 >= 85.0).map(|r| squash((r.2 - usual(r.1)) / out[3] + out[4])).collect();
                let m = crate::util::mean(&r);
                let s = crate::util::mean(&r.iter().map(|v| (v - m).powi(2)).collect::<Vec<_>>()).sqrt();
                out[3] *= s / SPREAD;
                out[4] -= (m - 6.5) / SPREAD;
            }
        }
        Scale { role }
    }
    pub fn rate(&self, role: u8, minutes: f64, value: f64) -> f64 {
        let [a, b, q, sd, c] = self.role[role as usize];
        let t = minutes / 90.0;
        // The centring belongs to a full match and fades with minutes played.
        squash((value - a - b * t - q * t * t) / sd + c * t.min(1.0))
    }
}
fn squash(z: f64) -> f64 {
    let x = SPREAD * z;
    6.5 + if x > 0.0 { 3.5 * (x / 3.5).tanh() } else { 6.5 * (x / 6.5).tanh() }
}

/// One rated appearance.
#[derive(Clone, Debug)]
pub struct Rated {
    pub game: usize,
    pub man: Man,
    pub work: Work,
    pub rating: f64,
    /// The simple comparison rating: goals, assists, shots, saves, fouls and a share of the result.
    pub simple: f64,
}

/// Rates each half-season with everything learned on the other half.
pub fn cross_fit(games: &[Game], red_cost: f64) -> (Vec<Rated>, [(f64, f64); COUNTS]) {
    let cut = games.len() / 2;
    let halves: Vec<(Vec<Rated>, [(f64, f64); COUNTS])> = [(0..cut, cut..games.len()), (cut..games.len(), 0..cut)]
        .into_par_iter()
        .map(|(train, test)| {
            let v = Values::learn(&games[train.clone()].iter().collect::<Vec<_>>(), red_cost, 1);
            let mut counts = [(0.0, 0.0); COUNTS];
            let learned: Vec<(usize, Vec<Work>)> = train.map(|i| (i, work(&v, &games[i], Some(&mut counts)))).collect();
            let rows = |f: &dyn Fn(usize, &Man, &Work) -> f64| learned.iter().flat_map(|(i, w)| games[*i].men.iter().zip(w).map(|(m, w)| (m.role, m.minutes() as f64, f(*i, m, w))).collect::<Vec<_>>()).collect::<Vec<_>>();
            let scale = Scale::learn(&rows(&|_, _, w| w.value));
            let plain = Scale::learn(&rows(&|i, m, w| simple(&games[i], m, w)));
            let out = test
                .flat_map(|i| {
                    let g = &games[i];
                    g.men.iter().cloned().zip(work(&v, g, None))
                        .map(|(m, w)| {
                            let t = m.minutes() as f64;
                            Rated { game: i, rating: scale.rate(m.role, t, w.value), simple: plain.rate(m.role, t, simple(g, &m, &w)), man: m, work: w }
                        })
                        .collect::<Vec<_>>()
                })
                .collect();
            (out, counts)
        })
        .collect();
    let mut counts = [(0.0, 0.0); COUNTS];
    for h in &halves {
        for (a, b) in counts.iter_mut().zip(h.1) {
            a.0 += b.0;
            a.1 += b.1;
        }
    }
    (halves.into_iter().flat_map(|h| h.0).collect(), counts)
}

/// The kind of rating v0 used: counted actions plus an equal share of the goal difference.
fn simple(g: &Game, m: &Man, w: &Work) -> f64 {
    let c = &w.count;
    let gd = g.goals[m.side as usize] as f64 - g.goals[1 - m.side as usize] as f64;
    let share = m.minutes() as f64 / 90.0;
    let keeper = if m.role == 0 { 0.7 * c[SAVES] - 0.3 * g.goals[1 - m.side as usize] as f64 * share } else { 0.0 };
    0.7 * c[GOALS] + 0.3 * c[ASSISTS] + 0.02 * c[ON_TARGET] - 0.01 * c[OFF_TARGET] - 0.005 * c[FOULS] + gd * share / 11.0 + keeper
}

pub fn correlation(v: &[(f64, f64)]) -> f64 {
    let n = v.len() as f64;
    let (a, b) = (v.iter().map(|x| x.0).sum::<f64>() / n, v.iter().map(|x| x.1).sum::<f64>() / n);
    let s = |f: &dyn Fn(&(f64, f64)) -> f64| v.iter().map(f).sum::<f64>();
    s(&|x| (x.0 - a) * (x.1 - b)) / (s(&|x| (x.0 - a).powi(2)) * s(&|x| (x.1 - b).powi(2))).sqrt()
}

/// The owner's tests, printed as lines for docs/model/loopholes.md.
pub fn audit(name: &str, games: &[Game], red_cost: f64) {
    let (rated, counts) = cross_fit(games, red_cost);
    println!("== {name}: {} player-matches, each rated by a model that never saw its half of the season", rated.len());
    println!("worth of one action: {}", COUNT_NAMES.iter().zip(&counts).map(|(n, (v, c))| format!("{n} {:+.3}", v / c.max(1.0))).collect::<Vec<_>>().join(", "));
    let part: Vec<f64> = (0..5).map(|k| rated.iter().map(|r| r.work.parts[k].abs()).sum::<f64>()).collect();
    println!("where value moves: shooting {:.0}%, passing {:.0}%, defending {:.0}%, keeping {:.0}%, other {:.0}%", 100.0 * part[0] / part.iter().sum::<f64>(), 100.0 * part[1] / part.iter().sum::<f64>(), 100.0 * part[2] / part.iter().sum::<f64>(), 100.0 * part[3] / part.iter().sum::<f64>(), 100.0 * part[4] / part.iter().sum::<f64>());
    let stats = |v: &[f64]| { let m = crate::util::mean(v); (m, crate::util::mean(&v.iter().map(|x| (x - m).powi(2)).collect::<Vec<_>>()).sqrt(), v.len()) };
    for (p, role) in ["goalkeeper", "defender", "midfielder", "forward"].iter().enumerate() {
        let full = |f: &dyn Fn(&Rated) -> f64| stats(&rated.iter().filter(|r| r.man.role as usize == p && r.man.minutes() >= 85.0).map(f).collect::<Vec<_>>());
        let (m, s, n) = full(&|r| r.rating);
        let (m0, s0, _) = full(&|r| r.simple);
        println!("full match {role:<11} mean {m:.3} spread {s:.2} (n {n}); simple rating {m0:.3}, {s0:.2}");
    }
    for (lo, hi) in [(1.0, 15.0), (15.0, 30.0), (30.0, 60.0), (60.0, 85.0), (85.0, 200.0)] {
        let (m, s, n) = stats(&rated.iter().filter(|r| r.man.role > 0 && r.man.minutes() as f64 >= lo && (r.man.minutes() as f64) < hi).map(|r| r.rating).collect::<Vec<_>>());
        println!("outfield, {lo:.0}-{:.0} minutes: mean {m:.3} spread {s:.2} (n {n})", hi.min(90.0));
    }
    // Team level: how much is only the score?
    let team = |f: &dyn Fn(&Rated) -> f64| -> Vec<(f64, f64)> {
        let mut t = vec![[(0.0, 0.0); 2]; games.len()];
        for r in &rated {
            let e = &mut t[r.game][r.man.side as usize];
            e.0 += f(r) * r.man.minutes() as f64;
            e.1 += r.man.minutes() as f64;
        }
        t.iter().enumerate().flat_map(|(i, s)| { let gd = games[i].goals[0] as f64 - games[i].goals[1] as f64; [(s[0].0 / s[0].1, gd), (s[1].0 / s[1].1, -gd)] }).collect()
    };
    println!("team average rating v goal difference: r {:.3} (simple rating {:.3})", correlation(&team(&|r| r.rating)), correlation(&team(&|r| r.simple)));
    // Repeatability inside a team between the two half-seasons.
    let cut = games.len() / 2;
    let halves = |f: &dyn Fn(&Rated) -> f64, within: bool| -> (f64, usize) {
        let mut m: crate::util::HashMap<(u32, u32), [(f64, f64); 2]> = Default::default();
        for r in &rated {
            let e = &mut m.entry((games[r.game].teams[r.man.side as usize], r.man.id)).or_default()[(r.game >= cut) as usize];
            e.0 += f(r) * r.man.minutes() as f64;
            e.1 += r.man.minutes() as f64;
        }
        let ok: Vec<(u32, f64, f64)> = m.iter().filter(|(_, v)| v[0].1 >= 450.0 && v[1].1 >= 450.0).map(|((t, _), v)| (*t, v[0].0 / v[0].1, v[1].0 / v[1].1)).collect();
        let v: Vec<(f64, f64)> = ok.iter().map(|(t, a, b)| {
            if !within { return (*a, *b); }
            let mates: Vec<_> = ok.iter().filter(|x| x.0 == *t).collect();
            let n = mates.len() as f64;
            (a - mates.iter().map(|x| x.1).sum::<f64>() / n, b - mates.iter().map(|x| x.2).sum::<f64>() / n)
        }).collect();
        (correlation(&v), v.len())
    };
    let (w, n) = halves(&|r| r.rating, true);
    println!("same player, first half-season v second, within his team: r {w:.3} over {n} players (simple rating {:.3}); across the league {:.3} (simple {:.3})", halves(&|r| r.simple, true).0, halves(&|r| r.rating, false).0, halves(&|r| r.simple, false).0);
    if std::env::var("PARTS").is_ok() {
        for (k, n) in ["shooting", "passing", "defending", "keeping", "other"].iter().enumerate() {
            println!("   part {n}: within-team r {:.3}, league {:.3}", halves(&|r| r.work.parts[k] / (r.man.minutes() as f64 / 90.0).max(0.1), true).0, halves(&|r| r.work.parts[k] / (r.man.minutes() as f64 / 90.0).max(0.1), false).0);
        }
        println!("   goals only r {:.3}; shots r {:.3}; shooting minus goals r {:.3}", halves(&|r| r.work.count[GOALS], true).0, halves(&|r| r.work.count[GOALS] + r.work.count[ON_TARGET] + r.work.count[OFF_TARGET], true).0, halves(&|r| r.work.parts[0] - 0.87 * r.work.count[GOALS], true).0);
    }
    // Does the past rating beat the position average for the next match, and do line-ups of better-rated players win?
    let ahead = |f: &dyn Fn(&Rated) -> f64| -> (f64, f64) {
        let mut past: crate::util::HashMap<u32, (f64, f64)> = Default::default();
        let mut order: Vec<&Rated> = rated.iter().collect();
        order.sort_by_key(|r| r.game);
        let (mut e0, mut e1, mut n) = (0.0, 0.0, 0.0);
        let mut line: std::collections::BTreeMap<usize, [(f64, f64); 2]> = Default::default();
        let mut i = 0;
        while i < order.len() {
            let j = i + order[i..].iter().take_while(|r| r.game == order[i].game).count();
            for r in &order[i..j] {
                let (s, k) = past.get(&r.man.id).copied().unwrap_or((0.0, 0.0));
                let guess = 6.5 + s / (k + 12.0);
                if r.man.started && r.game >= cut {
                    let t = &mut line.entry(r.game).or_default()[r.man.side as usize];
                    t.0 += guess;
                    t.1 += 1.0;
                }
                if k >= 5.0 && r.man.minutes() >= 60.0 {
                    e0 += (f(r) - 6.5).powi(2);
                    e1 += (f(r) - guess).powi(2);
                    n += 1.0;
                }
            }
            for r in &order[i..j] {
                let e = past.entry(r.man.id).or_default();
                let m = r.man.minutes() as f64 / 90.0;
                e.0 += (f(r) - 6.5) * m;
                e.1 += m;
            }
            i = j;
        }
        let v: Vec<(f64, f64)> = line.iter().map(|(g, t)| (t[0].0 / t[0].1 - t[1].0 / t[1].1, games[*g].goals[0] as f64 - games[*g].goals[1] as f64)).collect();
        let _ = n;
        (1.0 - e1 / e0, correlation(&v))
    };
    let ((g, l), (g0, l0)) = (ahead(&|r| r.rating), ahead(&|r| r.simple));
    println!("next match: past rating removes {:.2}% of the error left by the position average (simple rating {:.2}%)", 100.0 * g, 100.0 * g0);
    println!("starters' past ratings v goal difference of an unseen match: r {l:.3} (simple rating {l0:.3})");
}
