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
const K: usize = 9;

/// Share of the match one side spent leading, trailing, and with more men minus fewer.
#[derive(Clone, Copy, Debug, Default)]
pub struct Script {
    pub lead: f64,
    pub trail: f64,
    pub men: f64,
    /// Goals of this side and of the other in the match.
    pub goals: [f64; 2],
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
    for s in 0..2 { out[s].goals = [s, 1 - s].map(|x| goals.iter().filter(|g| g.1 as usize == x).count() as f64) }
    out
}

/// `wide`: with the goals of this match beyond what was expected of either side.
fn row(own: f64, opp: f64, home: bool, s: &Script, wide: bool) -> [f64; K] {
    let g = if wide { [s.goals[0] - own, s.goals[1] - opp] } else { [0.0; 2] };
    [1.0, own.ln(), opp.ln(), home as u8 as f64, s.lead, s.trail, s.men, g[0], g[1]]
}
/// Kinds of both sides: ten numbers, the home side's first.
const BOTH: usize = 2 * KINDS;

#[derive(Clone, Debug)]
pub struct Counts {
    beta: [Vec<f64>; KINDS],
    /// Negative binomial size: small means scattered.
    pub size: [f64; KINDS],
    /// Variance of the pressure that shots and corners of one side share in a match.
    pub shared: f64,
    /// Version 3: the scatter of ten counts together, both sides at once, and its factor.
    wide: bool,
    /// One side's yellow cards may scatter less than chance (candidate 126).
    narrow: bool,
    cov: Vec<f64>,
    factor: Vec<f64>,
    /// Part of the ties kept so that they fit together; 1 when all of them do.
    pub pull: f64,
}
impl Counts {
    pub fn mean(&self, k: usize, own: f64, opp: f64, home: bool, s: &Script) -> f64 {
        row(own, opp, home, s, self.wide).iter().zip(&self.beta[k]).map(|(a, b)| a * b).sum::<f64>().exp()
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
    /// Counts of both sides, and the normal scores behind them, for possession to lean on. Each count
    /// keeps its own spread; only the ranks hang together.
    pub fn both(&self, mean: [[f64; KINDS]; 2], r: &mut Rng) -> ([[u32; KINDS]; 2], [f64; BOTH]) {
        if !self.wide { return ([self.draw(mean[0], r), self.draw(mean[1], r)], [0.0; BOTH]) }
        let z: [f64; BOTH] = std::array::from_fn(|_| r.normal());
        let u: [f64; BOTH] = std::array::from_fn(|i| (0..=i).map(|j| self.factor[i * BOTH + j] * z[j]).sum());
        ([0, 1].map(|s| std::array::from_fn(|k| count_at(below(u[s * KINDS + k]), mean[s][k], self.size[k]))), u)
    }
    /// How the ten counts of a match hang together, from normal scores of what was seen given what was
    /// expected. Counts are coarse, which hides part of a tie, so ties are raised until matches drawn
    /// from them show what the real ones show.
    fn tie(&mut self, rows: &[&Row]) {
        // A whole season's level, such as stricter referees, is not a match's mood.
        let mut level: HashMap<u16, [[f64; 2]; KINDS]> = HashMap::default();
        for r in rows { for k in 0..KINDS { let e = &mut level.entry(r.season).or_default()[k]; e[0] += r.y[k]; e[1] += self.mean(k, r.rate[0], r.rate[1], r.home, &r.script) } }
        if self.narrow {
            // A man is booked once at most, so a side's yellow cards scatter less than chance would have
            // it. A size below nought is a binomial count: `-size` men who may be booked.
            let (mut a, mut b) = (0.0, 0.0);
            for r in rows {
                let mu = self.mean(YELLOWS, r.rate[0], r.rate[1], r.home, &r.script) * level[&r.season][YELLOWS][0] / level[&r.season][YELLOWS][1];
                a += (r.y[YELLOWS] - mu).powi(2) - mu;
                b += mu * mu;
            }
            if a < 0.0 { self.size[YELLOWS] = (b / a).min(-11.0) }
        }
        type Game = [Option<([f64; KINDS], [f64; KINDS])>; 2];
        let mut by: HashMap<(u16, u16, u16), Game> = HashMap::default();
        for r in rows {
            let mu: [f64; KINDS] = std::array::from_fn(|k| self.mean(k, r.rate[0], r.rate[1], r.home, &r.script) * level[&r.season][k][0] / level[&r.season][k][1]);
            by.entry(if r.home { (r.season, r.club, r.other) } else { (r.season, r.other, r.club) }).or_default()[!r.home as usize] = Some((mu, r.y));
        }
        let mut games: Vec<_> = by.into_iter().filter_map(|(k, x)| Some((k, x[0]?, x[1]?))).collect();
        games.sort_by_key(|g| g.0);
        let ties = |seen: &dyn Fn(usize, &mut Rng) -> [[f64; KINDS]; 2], c: &Counts| -> Vec<f64> {
            let mut r = Rng::new(41);
            let mut m = vec![0.0; BOTH * BOTH];
            for _ in 0..4 { for (g, x) in games.iter().enumerate() {
                let y = seen(g, &mut r);
                let e: [f64; BOTH] = std::array::from_fn(|i| { let (s, k) = (i / KINDS, i % KINDS); score_of(y[s][k], [x.1.0, x.2.0][s][k], c.size[k], r.f()) });
                for i in 0..BOTH { for j in 0..BOTH { m[i * BOTH + j] += e[i] * e[j] } }
            } }
            // The same numbers for home and away.
            let flip = |i: usize| (i + KINDS) % BOTH;
            let m: Vec<f64> = (0..BOTH * BOTH).map(|q| { let (i, j) = (q / BOTH, q % BOTH); (m[q] + m[flip(i) * BOTH + flip(j)]) / 2.0 }).collect();
            (0..BOTH * BOTH).map(|q| { let (i, j) = (q / BOTH, q % BOTH); m[q] / (m[i * BOTH + i] * m[j * BOTH + j]).sqrt() }).collect()
        };
        let real = ties(&|g, _| [games[g].1.1, games[g].2.1], self);
        let mut set = real.clone();
        for _ in 0..4 {
            self.hold(&set);
            let c = self.clone();
            let drawn = ties(&|g, r| c.both([games[g].1.0, games[g].2.0], r).0.map(|x| x.map(f64::from)), self);
            for q in 0..set.len() { if q / BOTH != q % BOTH { set[q] = (set[q] + real[q] - drawn[q]).clamp(-0.95, 0.95) } }
        }
        self.hold(&set);
    }
    fn hold(&mut self, ties: &[f64]) {
        let mut pull = 1.0;
        loop {
            self.cov = (0..BOTH * BOTH).map(|q| if q / BOTH == q % BOTH { 1.0 } else { pull * ties[q] }).collect();
            self.factor = self.cov.clone();
            if crate::linalg::cholesky(&mut self.factor, BOTH) { break }
            pull -= 0.02;
        }
        self.pull = pull;
    }
    fn learn(rows: &[&Row], wide: bool, narrow: bool) -> Counts {
        let w = vec![1.0; rows.len()];
        let x: Vec<f64> = rows.iter().flat_map(|r| row(r.rate[0], r.rate[1], r.home, &r.script, wide)).collect();
        let fit = |k: usize| {
            let y: Vec<f64> = rows.iter().map(|r| r.y[k]).collect();
            let b = glm::fit(Link::Log, &x, K, &y, &vec![0.0; y.len()], &w, 1.0);
            let mu: Vec<f64> = x.chunks(K).map(|v| v.iter().zip(&b).map(|(a, b)| a * b).sum::<f64>().exp()).collect();
            let size = [1.5f64, 2.5, 4.0, 6.0, 9.0, 13.0, 20.0, 35.0, 60.0, 120.0, 400.0].into_iter()
                .max_by(|a, b| { let l = |s: f64| y.iter().zip(&mu).map(|(y, m)| log_nb(*y, *m, s)).sum::<f64>(); l(*a).total_cmp(&l(*b)) }).unwrap();
            (b, size)
        };
        let f: Vec<_> = (0..KINDS).into_par_iter().map(fit).collect();
        let mut c = Counts { size: [0, 1, 2, 3, 4].map(|k| f[k].1), beta: [0, 1, 2, 3, 4].map(|k| f[k].0.clone()), shared: 0.0, wide, narrow, cov: vec![], factor: vec![], pull: 1.0 };
        c.shared = mean(&rows.iter().flat_map(|r| {
            let e = [SAVED, OFF, CORNERS].map(|k| r.y[k] / c.mean(k, r.rate[0], r.rate[1], r.home, &r.script) - 1.0);
            [e[0] * e[1], e[0] * e[2], e[1] * e[2]]
        }).collect::<Vec<_>>()).max(0.0);
        if wide { c.tie(rows) }
        c
    }
}
/// Chance of a standard normal number below z.
pub fn below(z: f64) -> f64 {
    // Continued tail of Hart's rational fit by Abramowitz and Stegun 26.2.17; good to 1e-7.
    let t = 1.0 / (1.0 + 0.2316419 * z.abs());
    let q = (-z * z / 2.0).exp() / (2.0 * std::f64::consts::PI).sqrt() * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    if z > 0.0 { 1.0 - q } else { q }
}
/// The count below which a share `p` of a scattered count with this mean and size lies.
pub fn count_at(p: f64, mean: f64, size: f64) -> u32 {
    let q = mean / (size + mean);
    let mut f = (size * (size / (size + mean)).ln()).exp();
    let (mut sum, mut k) = (f, 0u32);
    while sum < p && k < 200 && f > 0.0 {
        f = (f * (k as f64 + size) / (k as f64 + 1.0) * q).max(0.0);
        sum += f;
        k += 1;
    }
    k
}
/// Normal score of a count seen, anywhere (`u`) inside its own step.
fn score_of(y: f64, mean: f64, size: f64, u: f64) -> f64 {
    let q = mean / (size + mean);
    let mut f = (size * (size / (size + mean)).ln()).exp();
    let mut sum = 0.0;
    for k in 0..y as u32 { sum += f; f = (f * (k as f64 + size) / (k as f64 + 1.0) * q).max(0.0) }
    let p = (sum + u * f).clamp(1e-6, 1.0 - 1e-6);
    let (mut lo, mut hi) = (-6.0, 6.0);
    for _ in 0..30 { let m = (lo + hi) / 2.0; if below(m) < p { lo = m } else { hi = m } }
    (lo + hi) / 2.0
}
pub fn log_nb(y: f64, m: f64, s: f64) -> f64 {
    if s < 0.0 {
        // Narrower than chance: walk the binomial recursion of `count_at`.
        let q = m / (s + m);
        let mut f = (s * (s / (s + m)).ln()).exp();
        for k in 0..y as u32 { f = (f * (k as f64 + s) / (k as f64 + 1.0) * q).max(0.0) }
        return f.max(1e-300).ln();
    }
    ln_gamma(y + s) - ln_gamma(s) - ln_gamma(y + 1.0) + s * (s / (s + m)).ln() + y * (m / (s + m)).ln()
}

pub struct Row {
    pub season: u16,
    pub club: u16,
    pub other: u16,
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
                season: k.0, scored: goals[i] as f64, club: if i == 0 { k.1 } else { k.2 }, other: if i == 0 { k.2 } else { k.1 }, home: i == 0, script: sc[i],
                rate: [y.rates[i].exp(), y.rates[1 - i].exp()],
                y: [on - goals[i], (st.shots[i] - on).max(0.0), st.corners[i], st.fouls[i], st.yellows[i]].map(f64::from),
            });
        }
    }
    out
}

/// Seasons used for learning: habits and refereeing change, so only the last few.
pub const MEMORY: u16 = 5;
pub fn learn(rows: &[Row], before: u16) -> Counts { learn_as(rows, before, !crate::release::as_v2(), NARROW) }
/// Candidate 126, by its test.
const NARROW: bool = true;
pub fn learn_as(rows: &[Row], before: u16, wide: bool, narrow: bool) -> Counts {
    // From 2013/14 the source counts far fewer shots as on target; the two must not be mixed.
    let from = if before > 2013 { (before - MEMORY).max(2013) } else { before - MEMORY };
    Counts::learn(&rows.iter().filter(|r| r.season < before && r.season >= from).collect::<Vec<_>>(), wide, narrow)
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
    /// Version 3: how far the scatter leans on the counts of the same match, home less away.
    lean: [f64; KINDS],
}
/// One match for possession: home rate, away rate, home script, home share of the passes, and the
/// normal scores of its counts, home less away (nought where unknown).
pub type Pass = (f64, f64, Script, f64, [f64; KINDS]);
/// Home less away, of the normal scores behind a match's ten counts.
pub fn apart(u: &[f64; BOTH]) -> [f64; KINDS] {
    std::array::from_fn(|k| u[k] - u[KINDS + k])
}
impl Ball {
    fn x(own: f64, opp: f64, s: &Script) -> [f64; 3] {
        [(own / opp).ln(), s.lead - s.trail, s.men]
    }
    /// Home side's share, before noise, on the logit scale.
    pub fn logit(&self, own: f64, opp: f64, s: &Script) -> f64 {
        self.beta[0] + Self::x(own, opp, s).iter().zip(&self.beta[1..]).map(|(a, b)| a * b).sum::<f64>()
    }
    fn tilt(&self, u: &[f64; KINDS]) -> f64 {
        self.lean.iter().zip(u).map(|(a, b)| a * b).sum()
    }
    pub fn draw(&self, own: f64, opp: f64, s: &Script, u: &[f64; KINDS], r: &mut Rng) -> f64 {
        let z = self.logit(own, opp, s) + self.tilt(u) + self.sd * r.normal();
        100.0 / (1.0 + (-z).exp())
    }
    pub fn learn(v: &[Pass], leans: bool) -> Ball {
        let x: Vec<f64> = v.iter().flat_map(|r| { let q = Self::x(r.0, r.1, &r.2); [1.0, q[0], q[1], q[2]] }).collect();
        let y: Vec<f64> = v.iter().map(|r| (r.3 / (1.0 - r.3)).ln()).collect();
        let beta = glm::fit(Link::Identity, &x, 4, &y, &vec![0.0; y.len()], &vec![1.0; y.len()], 0.1);
        let mut b = Ball { beta, sd: 0.0, lean: [0.0; KINDS] };
        let rest: Vec<f64> = v.iter().zip(&y).map(|(r, y)| y - b.logit(r.0, r.1, &r.2)).collect();
        if leans {
            let x: Vec<f64> = v.iter().flat_map(|r| r.4).collect();
            b.lean = glm::fit(Link::Identity, &x, KINDS, &rest, &vec![0.0; y.len()], &vec![1.0; y.len()], 5.0).try_into().unwrap();
        }
        b.sd = mean(&v.iter().zip(&rest).map(|(r, e)| (e - b.tilt(&r.4)).powi(2)).collect::<Vec<_>>()).sqrt();
        b
    }
}

/// Event matches lined up with the forecasts made for them: home rate, away rate, home script, pass share.
pub fn passes(d: &Dataset, games: &[Game], season: u16, s: &[Slate], said: &[Said], counts: &[Row]) -> Vec<Pass> {
    let c = learn_as(counts, season + 1, true, NARROW);
    let scores: HashMap<(u16, u16, bool), [f64; KINDS]> = counts.iter().filter(|r| r.season == season).map(|r| {
        let (h, a) = if r.home { (r.club, r.other) } else { (r.other, r.club) };
        ((h, a, r.home), std::array::from_fn(|k| score_of(r.y[k], c.mean(k, r.rate[0], r.rate[1], r.home, &r.script), c.size[k], 0.5)))
    }).collect();
    let by: HashMap<(u16, u16), &Said> = s.iter().zip(said).filter(|(x, _)| x.f.comp == PL && x.f.season == season).map(|(x, y)| ((x.f.home, x.f.away), y)).collect();
    games.iter().filter_map(|g| {
        let pair = (d.clubs.get(&g.names[0])?, d.clubs.get(&g.names[1])?);
        let y = by.get(&pair)?;
        let u = scores.get(&(pair.0, pair.1, true)).zip(scores.get(&(pair.0, pair.1, false))).map_or([0.0; KINDS], |(h, a)| std::array::from_fn(|k| h[k] - a[k]));
        let n = |side: u8| g.acts.iter().filter(|a| a.side == side && matches!(a.kind, Kind::Pass | Kind::Cross)).count() as f64;
        let mut goals: Vec<(u8, u8)> = g.acts.iter().filter_map(|a| crate::ratings::scored_by(a).map(|s| (((a.sec / 60.0) as u8).min(44) + 45 * (a.period - 1), s))).collect();
        goals.sort();
        let reds: Vec<(u8, u8)> = g.men.iter().filter_map(|m| m.red.map(|t| ((t as u8).min(89), m.side))).collect();
        Some((y.rates[0].exp(), y.rates[1].exp(), scripts(&goals, &reds)[0], n(0) / (n(0) + n(1)), u))
    }).collect()
}

/* ---------- the test ---------- */

/// Candidate 123: joint numbers of a match, forecast from before kick-off, as released and with one mood.
/// With `narrow`, candidate 126 against 124.
pub fn moods(d: &Dataset, s: &[Slate], said: &[Said], narrow: bool) {
    use crate::lab::{grouped, p_value};
    let m = crate::inplay::moments(d);
    let all = rows(d, s, said, &m);
    let mut games: HashMap<(u16, u16, u16), [Option<&Row>; 2]> = HashMap::default();
    for r in &all { games.entry(if r.home { (r.season, r.club, r.other) } else { (r.season, r.other, r.club) }).or_default()[!r.home as usize] = Some(r) }
    let mut list: Vec<((u16, u16, u16), [&Row; 2])> = games.into_iter().filter(|g| g.0.0 >= 2019).filter_map(|(k, v)| Some((k, [v[0]?, v[1]?]))).collect();
    list.sort_by_key(|x| x.0);
    let date: HashMap<(u16, u16, u16), i32> = s.iter().map(|x| ((x.f.season, x.f.home, x.f.away), x.f.date)).collect();
    // What is judged of one match: five joint numbers, then the single sides.
    const J: usize = 5;
    let told = |y: [[f64; KINDS]; 2], g: [f64; 2]| -> Vec<f64> {
        let shots = [0, 1].map(|s| y[s][SAVED] + y[s][OFF] + g[s]);
        let mut v = vec![shots[0] + shots[1], y[0][CORNERS] + y[1][CORNERS], y[0][YELLOWS] + y[1][YELLOWS], shots[0] - shots[1], y[0][CORNERS] - y[1][CORNERS]];
        for s in 0..2 { v.extend([shots[s], y[s][SAVED] + g[s], y[s][CORNERS], y[s][FOULS], y[s][YELLOWS]]) }
        v
    };
    let names = ["all shots", "all corners", "all yellows", "shots less the other's", "corners less the other's"];
    struct Seen { week: u32, loss: [Vec<f64>; 2], real: [[f64; 7]; 2], drawn: [Vec<[[f64; 7]; 2]>; 2] }
    let mut out: Vec<Seen> = vec![];
    for y in 2019..=2024u16 {
        let react = Reactions::learn(s, said, &m, |x| x < y);
        let c = [false, true].map(|w| learn_as(&all, y, w || narrow, w && narrow));
        out.par_extend(list.par_iter().filter(|x| x.0.0 == y).map(|(k, r)| {
            let rate = r[0].rate;
            let play = crate::inplay::Match::new(&react, rate);
            let real = told([r[0].y, r[1].y], [r[0].scored, r[1].scored]);
            let mut rng = Rng::new(k.1 as u64 * 1000 + k.2 as u64);
            let mut sets: [Vec<Vec<f64>>; 2] = Default::default();
            let mut drawn: [Vec<[[f64; 7]; 2]>; 2] = Default::default();
            let sum = |y: [f64; KINDS], g: f64| [g, y[0] + y[1] + g, y[0] + g, y[2], y[3], y[4], 0.0];
            for i in 0..1500 {
                let (goals, reds, score) = play.play(&mut rng);
                let sc = scripts(&goals, &reds);
                let g = score.goals.map(|x| x as f64);
                for (w, c) in c.iter().enumerate() {
                    let mean = [0, 1].map(|s| std::array::from_fn(|k| c.mean(k, rate[s], rate[1 - s], s == 0, &sc[s])));
                    let q = c.both(mean, &mut rng).0.map(|x| x.map(f64::from));
                    sets[w].push(told(q, g));
                    if i < 20 { drawn[w].push([sum(q[0], g[0]), sum(q[1], g[1])]) }
                }
            }
            // Log score, smoothed over neighbouring counts in the same way for both.
            let loss = [0, 1].map(|w| (0..real.len()).map(|j| { let h = 1.2; -(sets[w].iter().map(|v| (-(v[j] - real[j]).powi(2) / (2.0 * h * h)).exp()).sum::<f64>() / (1500.0 * h * (2.0 * std::f64::consts::PI).sqrt()) + 1e-6).ln() }).collect::<Vec<f64>>());
            Seen { week: date[k] as u32 / 7, loss, real: [sum(r[0].y, r[0].scored), sum(r[1].y, r[1].scored)], drawn }
        }).collect::<Vec<_>>());
    }
    let c = learn_as(&all, 2025, true, narrow);
    println!("sizes {:.1?}", c.size);
    println!("{} matches, Premier League 2019/20 to 2024/25; part of the ties kept {:.2}", out.len(), c.pull);
    for s in 0..2 { for a in 0..KINDS { println!("   {:<18} with {} side's {}", NAMES[a], ["its own", "the other"][s], (0..KINDS).map(|b| format!("{:+.2}", c.cov[a * BOTH + s * KINDS + b])).collect::<Vec<_>>().join(" ")) } }
    let tell = |name: &str, f: &dyn Fn(&Seen) -> f64| { let (d, se) = grouped(out.iter().map(|x| (x.week, f(x)))); println!("   {name:<28} {d:+.5} [{:+.5}, {:+.5}], p {:.1e}", d - 1.96 * se, d + 1.96 * se, p_value(d / se)) };
    let gap = |x: &Seen, r: std::ops::Range<usize>| r.clone().map(|j| x.loss[1][j] - x.loss[0][j]).sum::<f64>() / r.len() as f64;
    println!("change in log score, one mood against as released");
    tell("the five joint numbers", &|x| gap(x, 0..J));
    if narrow { tell("yellows, total and single", &|x| (x.loss[1][2] - x.loss[0][2] + (x.loss[1][J + 4] - x.loss[0][J + 4] + x.loss[1][J + 9] - x.loss[0][J + 9]) / 2.0) / 2.0) }
    for (j, n) in names.iter().enumerate() { tell(n, &|x| x.loss[1][j] - x.loss[0][j]) }
    tell("single sides", &|x| gap(x, J..x.loss[0].len()));
    for (j, n) in ["shots", "on target", "corners", "fouls", "yellows"].iter().enumerate() { tell(&format!("   {n}"), &|x| (x.loss[1][J + j] - x.loss[0][J + j] + x.loss[1][J + 5 + j] - x.loss[0][J + 5 + j]) / 2.0) }
    let corr = |v: &[[f64; 2]]| { let n = v.len() as f64; let m = [0, 1].map(|k| v.iter().map(|x| x[k]).sum::<f64>() / n); let c = |a: usize, b: usize| v.iter().map(|x| (x[a] - m[a]) * (x[b] - m[b])).sum::<f64>() / n; c(0, 1) / (c(0, 0) * c(1, 1)).sqrt() };
    let what = ["goals", "shots", "on target", "corners", "fouls", "yellows"];
    println!("correlations: real, as released, one mood");
    for (a, b, same) in [(1, 1, false), (3, 3, false), (5, 5, false), (4, 4, false), (1, 0, false), (0, 1, true), (0, 2, true), (1, 2, true), (1, 3, true), (0, 3, true), (4, 5, true), (5, 0, true), (0, 0, false)] {
        let take = |v: &mut dyn Iterator<Item = &[[f64; 7]; 2]>| corr(&v.flat_map(|x| (0..2).map(move |s| [x[s][a], x[if same { s } else { 1 - s }][b]])).collect::<Vec<_>>());
        println!("   {} with {} {}: {:+.3} | {:+.3} | {:+.3}", what[a], if same { "own" } else { "the other side's" }, what[b], take(&mut out.iter().map(|x| &x.real)), take(&mut out.iter().flat_map(|x| &x.drawn[0])), take(&mut out.iter().flat_map(|x| &x.drawn[1])));
    }
    for k in 0..6 {
        let ms = |v: &mut dyn Iterator<Item = &[[f64; 7]; 2]>| { let v: Vec<f64> = v.flat_map(|x| [x[0][k], x[1][k]]).collect(); let m = mean(&v); (m, mean(&v.iter().map(|x| (x - m).powi(2)).collect::<Vec<_>>()) / m) };
        let (r, a, b) = (ms(&mut out.iter().map(|x| &x.real)), ms(&mut out.iter().flat_map(|x| &x.drawn[0])), ms(&mut out.iter().flat_map(|x| &x.drawn[1])));
        println!("   {}: average {:.2} | {:.2} | {:.2}, spread {:.2} | {:.2} | {:.2}", what[k], r.0, a.0, b.0, r.1, a.1, b.1);
    }
}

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
    let mut lines: Vec<Vec<(f64, f64, u32)>> = vec![vec![]; KINDS + 2];
    let mut gain: Vec<Vec<(u32, f64)>> = vec![vec![]; KINDS];
    let match_of = |x: &Row| x.season as u32 * 1000 + if x.home { x.club } else { x.other } as u32;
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
                gain[k].push((match_of(x), log_nb(x.y[k], flat[k], c.size[k]) - log_nb(x.y[k], mu * own[k], c.size[k])));
                e.0[k][0] += x.y[k];
                e.0[k][1] += mu;
            }
            e.1 += 1.0;
            // Before kick-off the script is unknown: average over simulated matches.
            const D: usize = 300;
            let g = Match::new(&react, if x.home { x.rate } else { [x.rate[1], x.rate[0]] });
            let mut below = [[0.0; 2]; KINDS + 2];
            let mut stated = [0.0; KINDS + 2];
            let mut truth = [0.0; KINDS + 2];
            for _ in 0..D {
                let (goals, reds, now) = g.play(&mut r);
                let sc = scripts(&goals, &reds)[!x.home as usize];
                let y = c.draw([0, 1, 2, 3, 4].map(|k| c.mean(k, x.rate[0], x.rate[1], x.home, &sc) * own[k]), &mut r).map(f64::from);
                let on = y[SAVED] + now.goals[!x.home as usize] as f64;
                for (k, v) in y.iter().copied().chain([on, on + y[OFF]]).enumerate() {
                    let real = if k < KINDS { x.y[k] } else { x.y[SAVED] + (k - KINDS) as f64 * x.y[OFF] };
                    // Goals are part of both totals, on both sides of the comparison.
                    let real = if k < KINDS { real } else { real + x.scored };
                    stated[k] += v / D as f64;
                    truth[k] = real;
                    below[k][0] += (v < real) as u8 as f64;
                    below[k][1] += (v == real) as u8 as f64;
                }
            }
            for k in 0..KINDS + 2 {
                lines[k].push((stated[k], truth[k], match_of(x)));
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
        if k < KINDS {
            let (g, se) = crate::lab::grouped(gain[k].iter().copied());
            println!("      loss against the plain average {g:+.4} [{:+.4}, {:+.4}]", g - 1.96 * se, g + 1.96 * se);
        }
        let v = &lines[k];
        let (bias, sb) = crate::lab::grouped(v.iter().map(|x| (x.2, x.1 - x.0)));
        let (ma, mb) = (mean(&v.iter().map(|x| x.0).collect::<Vec<_>>()), mean(&v.iter().map(|x| x.1).collect::<Vec<_>>()));
        let ss: f64 = v.iter().map(|x| (x.0 - ma).powi(2)).sum();
        let slope = v.iter().map(|x| (x.0 - ma) * (x.1 - mb)).sum::<f64>() / ss;
        let mut by: HashMap<u32, f64> = HashMap::default();
        for x in v { *by.entry(x.2).or_default() += (x.0 - ma) * (x.1 - mb - slope * (x.0 - ma)) }
        let se = by.values().map(|g| g * g).sum::<f64>().sqrt() / ss;
        println!("      before kick-off: average {ma:.2}, real less stated {bias:+.3} [{:+.3}, {:+.3}], slope {slope:.2} [{:.2}, {:.2}]", bias - 1.96 * sb, bias + 1.96 * sb, slope - 1.96 * se, slope + 1.96 * se);
    }
    let (w, b) = rayon::join(crate::events::wyscout, crate::events::statsbomb);
    let (w, b) = (passes(d, &w, 2017, s, said, &all), passes(d, &b, 2015, s, said, &all));
    for (name, train, test) in [("learned 2015/16, judged 2017/18", &b, &w), ("learned 2017/18, judged 2015/16", &w, &b)] {
        let q = Ball::learn(train, false);
        // Candidate 125: does it help to know the counts of the same match?
        let l = Ball::learn(train, true);
        let (g, se) = crate::lab::grouped(test.iter().enumerate().map(|(i, t)| {
            let y = (t.3 / (1.0 - t.3)).ln();
            let loss = |b: &Ball| 0.5 * ((y - b.logit(t.0, t.1, &t.2) - b.tilt(&t.4)) / b.sd).powi(2) + b.sd.ln();
            (i as u32 / 10, loss(&l) - loss(&q))
        }));
        println!("  possession leaning on the counts, {name}: {g:+.4} [{:+.4}, {:+.4}], p {:.1e}, scatter {:.3} to {:.3}, leans {:.3?}", g - 1.96 * se, g + 1.96 * se, crate::lab::p_value(g / se), q.sd, l.sd, l.lean);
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
