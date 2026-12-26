//! The season engine. Each simulated season draws its own club strengths from
//! the posterior, lets them drift, plays every remaining match, ranks clubs by
//! the exact rules and plays the Championship play-offs. Rare outcomes are
//! reached on purpose by tilting strengths and results, and weighted back.
use crate::data::{CH, PL};
use crate::experts::dynamic::Dynamic;
use crate::linalg::cholesky;
use crate::score::{Grid, Shape, reshape, tau};
use crate::util::Rng;
use rayon::prelude::*;
use std::sync::{Arc, OnceLock};

/// Days between redraws of the strength drift.
const DRIFT_STEP: i32 = 28;

#[derive(Clone, Copy, Debug)]
pub struct Left {
    pub h: u8,
    pub a: u8,
    pub mw: u8,
    pub date: i32,
}

/// One division as it stands, clubs numbered 0..n.
#[derive(Clone)]
pub struct Race {
    pub comp: u8,
    pub clubs: Vec<u16>,
    pub deducted: Vec<i16>,
    /// (home, away, home goals, away goals)
    pub played: Vec<(u8, u8, u8, u8)>,
    /// In matchweek order.
    pub left: Vec<Left>,
    pub today: i32,
}

/* ---------- ranking ---------- */

#[derive(Clone, Copy, Default, Debug, PartialEq)]
pub struct Line {
    pub points: i16,
    pub diff: i16,
    pub goals: i16,
    pub wins: i16,
    pub away_goals: i16,
}

/// Scores by [home][away]; 255 means not played.
pub struct Results {
    n: usize,
    s: Vec<(u8, u8)>,
}
impl Results {
    pub fn new(n: usize) -> Self {
        Results { n, s: vec![(255, 255); n * n] }
    }
    #[inline]
    pub fn set(&mut self, h: usize, a: usize, s: (u8, u8)) {
        self.s[h * self.n + a] = s;
    }
    fn get(&self, h: usize, a: usize) -> Option<(u8, u8)> {
        let s = self.s[h * self.n + a];
        (s.0 != 255).then_some(s)
    }
}

/// Final order, best first. Points, goal difference and goals scored, then:
/// Premier League: points, then away goals, in matches between the level clubs.
/// Championship: points in those matches, then wins, then away goals all season.
/// Whatever is still level is drawn by lot (the rules call for a play-off or shared place).
pub fn rank(comp: u8, t: &[Line], r: &Results, lot: &mut Rng) -> Vec<u8> {
    let mut order: Vec<u8> = (0..t.len() as u8).collect();
    let top = |c: u8| {
        let l = &t[c as usize];
        (l.points, l.diff, l.goals)
    };
    order.sort_by(|a, b| top(*b).cmp(&top(*a)));
    let mut i = 0;
    while i < order.len() {
        let j = i + order[i..].iter().take_while(|c| top(**c) == top(order[i])).count();
        if j - i > 1 {
            let level = order[i..j].to_vec();
            let mut key: Vec<((i16, i16, i16), u64, u8)> = level.iter()
                .map(|c| {
                    let (mut points, mut away) = (0i16, 0i16);
                    for o in level.iter().filter(|o| *o != c) {
                        if let Some((h, a)) = r.get(*c as usize, *o as usize) {
                            points += if h > a { 3 } else { (h == a) as i16 };
                        }
                        if let Some((h, a)) = r.get(*o as usize, *c as usize) {
                            points += if a > h { 3 } else { (h == a) as i16 };
                            away += a as i16;
                        }
                    }
                    let l = &t[*c as usize];
                    (if comp == PL { (points, away, 0) } else { (points, l.wins, l.away_goals) }, lot.u64(), *c)
                })
                .collect();
            key.sort_by(|a, b| (b.0, b.1).cmp(&(a.0, a.1)));
            for (k, x) in key.into_iter().enumerate() {
                order[i + k] = x.2;
            }
        }
        i = j;
    }
    order
}

/* ---------- strengths ---------- */

/// How uncertain strengths are beyond the match model's own doubt. Fitted on final points
/// of past seasons in five countries (`engine seasons`).
#[derive(Clone, Copy, Debug)]
pub struct Spread {
    /// Factor on the filter's covariance; zero means nothing is random.
    pub widen: f64,
    /// Extra variance of each attack and defence, and how it shrinks as the season goes (share left to play).
    pub jump: f64,
    /// Variance added per day while the season runs.
    pub drift: f64,
}

/// The expected log rates of every remaining match and of any pairing, and the joint
/// uncertainty of attacks, defences, league level and home edge around them.
#[derive(Clone)]
pub struct Strengths {
    n: usize,
    /// Log rates by match, in `Race::left` order.
    target: Vec<[f64; 2]>,
    /// Log rates by [home][away], and at a neutral ground.
    pub pair: Vec<[f64; 2]>,
    pub neutral: Vec<[f64; 2]>,
    cov: Vec<f64>,
    factor: Vec<f64>,
    /// Standard deviation of the drift over one step.
    drift: f64,
    goals: Arc<Goals>,
}
impl Strengths {
    pub fn new(e: &Dynamic, race: &Race, k: Spread, target: Vec<[f64; 2]>, pair: Vec<[f64; 2]>, neutral: Vec<[f64; 2]>, goals: Arc<Goals>) -> Strengths {
        let n = race.clubs.len();
        let (c, l) = (e.clubs, race.comp as usize);
        let mut ix: Vec<usize> = race.clubs.iter().map(|x| *x as usize).collect();
        ix.extend(race.clubs.iter().map(|x| c + *x as usize));
        ix.extend([2 * c + l, 2 * c + 3 + l]);
        let d = ix.len();
        let dim = (e.p.len() as f64).sqrt() as usize;
        let share = race.left.len() as f64 / (race.left.len() + race.played.len()).max(1) as f64;
        let mut cov = vec![0.0; d * d];
        for i in 0..d {
            for j in 0..d {
                cov[i * d + j] = e.p[ix[i] * dim + ix[j]] * k.widen;
            }
            cov[i * d + i] += 1e-9 + if i < 2 * n && k.widen > 0.0 { k.jump * share } else { 0.0 };
        }
        let mut factor = cov.clone();
        assert!(cholesky(&mut factor, d));
        let mut s = Strengths { n, target, pair, neutral, cov, factor, drift: (k.drift * DRIFT_STEP as f64).sqrt(), goals };
        if k.widen == 0.0 {
            s.factor.iter_mut().for_each(|x| *x = 0.0);
        }
        s
    }
    fn lift(&self, x: &[f64], h: usize, a: usize, edge: f64) -> (f64, f64) {
        let n = self.n;
        (x[2 * n] + edge * x[2 * n + 1] + x[h] + x[n + a], x[2 * n] + x[a] + x[n + h])
    }
    /// Scoring rates of remaining match `m` when strengths are off by `x`.
    fn rates(&self, x: &[f64], m: usize, h: usize, a: usize) -> (f64, f64) {
        let (u, v) = self.lift(x, h, a, 1.0);
        ((self.target[m][0] + u).exp(), (self.target[m][1] + v).exp())
    }
    /// The same for a pairing not on the fixture list, such as a play-off tie.
    fn pairing(&self, x: &[f64], h: usize, a: usize, neutral: bool) -> (f64, f64) {
        let (u, v) = self.lift(x, h, a, if neutral { 0.5 } else { 1.0 });
        let t = if neutral { &self.neutral } else { &self.pair }[h * self.n + a];
        ((t[0] + u).exp(), (t[1] + v).exp())
    }
    /// Uncertain strengths raise average goals, because goals grow with the exponent of strength.
    /// This takes the excess off again, so a season expects the goals the match forecast expects.
    fn trim(&self, m: &Left, today: i32) -> (f64, f64) {
        let (n, d) = (self.n, 2 * self.n + 2);
        if self.factor[0] == 0.0 {
            return (1.0, 1.0);
        }
        let steps = ((m.date - today) / DRIFT_STEP).max(0) as f64;
        let excess = |ix: &[usize]| {
            let v: f64 = ix.iter().flat_map(|i| ix.iter().map(move |j| self.cov[i * d + j])).sum();
            (-(v + 2.0 * steps * self.drift.powi(2)) / 2.0).exp()
        };
        let (h, a) = (m.h as usize, m.a as usize);
        (excess(&[2 * n, 2 * n + 1, h, n + a]), excess(&[2 * n, a, n + h]))
    }
    pub fn goals(&self) -> Arc<Goals> {
        self.goals.clone()
    }
    /// Attack and defence against the division's average, 1 being average; higher is better for both.
    pub fn club(&self, c: usize) -> (f64, f64) {
        let n = self.n;
        let other = |f: &dyn Fn(usize) -> f64| (0..n).filter(|o| *o != c).map(f).sum::<f64>() / (n - 1) as f64;
        let all = |side: usize| (0..n * n).filter(|i| i / n != i % n).map(|i| self.pair[i][side]).sum::<f64>() / (n * (n - 1)) as f64;
        let made = other(&|o| self.pair[c * n + o][0]) - all(0) + other(&|o| self.pair[o * n + c][1]) - all(1);
        let let_in = other(&|o| self.pair[c * n + o][1]) - all(1) + other(&|o| self.pair[o * n + c][0]) - all(0);
        ((made / 2.0).exp(), (-let_in / 2.0).exp())
    }
}

const LO: f64 = -4.0;
const STEP: f64 = 0.05;
const K: usize = 130;

/// Draws scores with the released shape of goal counts, the same one the match grid uses.
pub struct Goals {
    shape: Shape,
    /// By log rate: how much to raise the Poisson rate, so that the thinned count keeps its mean.
    raise: Vec<f64>,
    /// Chance of keeping a count k, k!^(1 - width).
    keep: [f64; 64],
    table: OnceLock<Vec<[f64; 3]>>,
}
impl Goals {
    pub fn new(shape: Shape) -> Arc<Goals> {
        assert!(shape.width >= 1.0, "only counts as wide as Poisson or narrower can be thinned");
        let raise = (0..K).map(|k| if shape.width == 1.0 { 1.0 } else { reshape((LO + STEP * k as f64).exp(), shape.width, 60)[1].exp() }).collect();
        let mut keep = [1.0; 64];
        for k in 1..64 {
            keep[k] = keep[k - 1] * (k as f64).powf(1.0 - shape.width);
        }
        Arc::new(Goals { shape, raise, keep, table: OnceLock::new() })
    }
    fn at(l: f64) -> (usize, f64) {
        let q = ((l.ln() - LO) / STEP).clamp(0.0, K as f64 - 1.001);
        (q as usize, q.fract())
    }
    /// Home, draw, away chances by rates, interpolated from a fine table.
    fn outcomes(&self, lh: f64, la: f64) -> [f64; 3] {
        let t = self.table.get_or_init(|| {
            (0..K * K).into_par_iter().map(|i| {
                let l = |k: usize| (LO + STEP * k as f64).exp();
                Grid::of(l(i / K), l(i % K), self.shape).outcome()
            }).collect()
        });
        let ((i, u), (j, v)) = (Goals::at(lh), Goals::at(la));
        let mut o = [0.0; 3];
        for (k, o) in o.iter_mut().enumerate() {
            *o = (1.0 - u) * ((1.0 - v) * t[i * K + j][k] + v * t[i * K + j + 1][k]) + u * ((1.0 - v) * t[(i + 1) * K + j][k] + v * t[(i + 1) * K + j + 1][k]);
        }
        o
    }
    fn count(&self, l: f64, r: &mut Rng) -> usize {
        if self.shape.width == 1.0 {
            return r.poisson(l) as usize;
        }
        let (i, u) = Goals::at(l);
        let l = l * ((1.0 - u) * self.raise[i] + u * self.raise[i + 1]);
        loop {
            let k = r.poisson(l) as usize;
            if k < 2 || r.f() < self.keep[k.min(63)] {
                return k;
            }
        }
    }
    #[inline]
    pub fn play(&self, lh: f64, la: f64, r: &mut Rng) -> (u8, u8) {
        let rho = self.shape.rho;
        let top = (1.0 - rho * lh * la).max(1.0 - rho);
        loop {
            let (h, a) = (self.count(lh, r), self.count(la, r));
            if h > 1 || a > 1 {
                if r.f() * top < 1.0 {
                    return (h.min(99) as u8, a.min(99) as u8);
                }
            } else if r.f() * top < tau(h, a, lh, la, rho) {
                return (h as u8, a as u8);
            }
        }
    }
}

/* ---------- play-offs ---------- */

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Decided {
    Normal,
    Extra,
    Penalties,
}
#[derive(Clone, Copy, Debug)]
pub struct Tie {
    /// The higher seed.
    pub high: u8,
    pub low: u8,
    /// (home club, away club, home goals, away goals); extra-time goals are in the last leg.
    pub legs: [(u8, u8, u8, u8); 2],
    pub two: bool,
    pub decided: Decided,
    pub winner: u8,
}
/// Fifth v eighth, sixth v seventh, the two semi-finals, the final.
pub type Bracket = [Tie; 5];

/// `first`: the score of a first leg already played.
fn settle(s: &Strengths, x: &[f64], high: u8, low: u8, two: bool, neutral: bool, first: Option<(u8, u8)>, r: &mut Rng) -> Tie {
    let leg = |h: u8, a: u8, r: &mut Rng| {
        let (lh, la) = s.pairing(x, h as usize, a as usize, neutral);
        let (g, k) = s.goals.play(lh, la, r);
        (h, a, g, k)
    };
    // The higher seed hosts an eliminator, and the second leg of a semi-final.
    let mut legs = if two { [first.map_or_else(|| leg(low, high, r), |f| (low, high, f.0, f.1)), leg(high, low, r)] } else { [leg(high, low, r); 2] };
    let mut diff = legs[1].2 as i32 - legs[1].3 as i32;
    if two {
        diff += legs[0].3 as i32 - legs[0].2 as i32;
    }
    let mut decided = Decided::Normal;
    if diff == 0 {
        let (lh, la) = s.pairing(x, high as usize, low as usize, neutral);
        let (g, k) = (r.poisson(lh / 3.0) as u8, r.poisson(la / 3.0) as u8);
        legs[1].2 += g;
        legs[1].3 += k;
        diff = g as i32 - k as i32;
        decided = Decided::Extra;
    }
    if diff == 0 {
        diff = if r.f() < 0.5 { 1 } else { -1 };
        decided = Decided::Penalties;
    }
    if !two {
        legs[0] = legs[1];
    }
    Tie { high, low, legs, two, decided, winner: if diff > 0 { high } else { low } }
}

/// Third to eighth: 5v8 and 6v7 at the higher seed, third meets the lowest-placed
/// winner, two-legged semi-finals, neutral final.
fn playoffs(order: &[u8], mut tie: impl FnMut(u8, u8, bool, bool) -> Tie) -> Bracket {
    let place = |c: u8| order.iter().position(|o| *o == c).unwrap();
    let e1 = tie(order[4], order[7], false, false);
    let e2 = tie(order[5], order[6], false, false);
    let (best, worst) = if place(e1.winner) < place(e2.winner) { (e1.winner, e2.winner) } else { (e2.winner, e1.winner) };
    let s3 = tie(order[2], worst, true, false);
    let s4 = tie(order[3], best, true, false);
    let (f1, f2) = if place(s3.winner) < place(s4.winner) { (s3.winner, s4.winner) } else { (s4.winner, s3.winner) };
    [e1, e2, s3, s4, tie(f1, f2, false, true)]
}

/* ---------- one simulated season ---------- */

/// How a run leans: a pull on each club's points, and a shift of one club's strength in standard deviations.
#[derive(Clone, Debug, Default)]
pub struct Tilt {
    pub club: usize,
    pub pull: Vec<f64>,
    pub shift: f64,
}

pub struct Outcome {
    pub table: Vec<Line>,
    pub order: Vec<u8>,
    pub bracket: Option<Bracket>,
    /// Results of the remaining matches, in `Race::left` order.
    pub scores: Vec<(u8, u8)>,
    /// Sum of pull x points won, the strength deviation used, and log normaliser per rung.
    lean: (f64, f64, Vec<f64>),
}

pub struct Engine {
    pub race: Race,
    pub s: Strengths,
    start: Vec<Line>,
    trim: Vec<(f64, f64)>,
}

fn add(t: &mut [Line], h: usize, a: usize, s: (u8, u8)) {
    let (x, y) = (s.0 as i16, s.1 as i16);
    t[h].goals += x;
    t[h].diff += x - y;
    t[a].goals += y;
    t[a].diff += y - x;
    t[a].away_goals += y;
    if x > y {
        t[h].points += 3;
        t[h].wins += 1;
    } else if x < y {
        t[a].points += 3;
        t[a].wins += 1;
    } else {
        t[h].points += 1;
        t[a].points += 1;
    }
}

/// The table as it stands.
pub fn rank_now(e: &Engine) -> Vec<u8> {
    let mut results = Results::new(e.race.clubs.len());
    for (h, a, g, k) in &e.race.played {
        results.set(*h as usize, *a as usize, (*g, *k));
    }
    rank(e.race.comp, &e.start, &results, &mut Rng::new(1))
}

impl Engine {
    pub fn new(race: Race, s: Strengths) -> Engine {
        let mut start = vec![Line::default(); race.clubs.len()];
        for (c, d) in race.deducted.iter().enumerate() {
            start[c].points = -d;
        }
        for (h, a, x, y) in &race.played {
            add(&mut start, *h as usize, *a as usize, (*x, *y));
        }
        let trim = race.left.iter().map(|m| s.trim(m, race.today)).collect();
        Engine { race, s, start, trim }
    }
    pub fn now(&self) -> &[Line] {
        &self.start
    }

    /// `rung` picks how strongly `tilt` is applied; `rungs` are all strengths used,
    /// so the sample can be weighted as a draw from their mixture.
    pub fn season(&self, r: &mut Rng, tilt: Option<(&Tilt, f64, &[f64])>) -> Outcome {
        self.watch(r, tilt, |_, _| ())
    }
    /// The same season, telling `see` the scoring rates of each match as it is played.
    pub fn watch(&self, r: &mut Rng, tilt: Option<(&Tilt, f64, &[f64])>, mut see: impl FnMut(usize, [f64; 2])) -> Outcome {
        let n = self.race.clubs.len();
        let d = 2 * n + 2;
        let z: Vec<f64> = (0..d).map(|_| r.normal()).collect();
        let mut x: Vec<f64> = (0..d).map(|i| self.s.factor[i * d..=i * d + i].iter().zip(&z).map(|(a, b)| a * b).sum::<f64>()).collect();
        let mut deviation = 0.0;
        if let Some((t, rung, _)) = tilt {
            // Lean along the club's overall strength; correlated strengths move with it.
            let c = t.club;
            let toward: Vec<f64> = (0..d).map(|i| self.s.cov[i * d + c] - self.s.cov[i * d + n + c]).collect();
            let sd = (toward[c] - toward[n + c]).sqrt();
            for i in 0..d {
                x[i] += rung * t.shift * toward[i] / sd;
            }
            deviation = (x[c] - x[n + c]) / sd;
        }
        let mut table = self.start.clone();
        let mut results = Results::new(n);
        for (h, a, g, k) in &self.race.played {
            results.set(*h as usize, *a as usize, (*g, *k));
        }
        let mut scores = Vec::with_capacity(self.race.left.len());
        let mut steps = 0;
        let mut lean = 0.0;
        let mut norm = tilt.map_or(vec![], |t| vec![0.0; t.2.len()]);
        for (i, (m, trim)) in self.race.left.iter().zip(&self.trim).enumerate() {
            while self.s.drift > 0.0 && steps < (m.date - self.race.today) / DRIFT_STEP {
                x[..2 * n].iter_mut().for_each(|v| *v += self.s.drift * r.normal());
                steps += 1;
            }
            let (h, a) = (m.h as usize, m.a as usize);
            let (lh, la) = self.s.rates(&x, i, h, a);
            let (lh, la) = (lh * trim.0, la * trim.1);
            see(i, [lh, la]);
            let score = match tilt {
                Some((t, rung, rungs)) if t.pull[h] != 0.0 || t.pull[a] != 0.0 => {
                    let p = self.s.goals.outcomes(lh, la);
                    let gain = [3.0 * t.pull[h], t.pull[h] + t.pull[a], 3.0 * t.pull[a]];
                    for (q, s) in norm.iter_mut().zip(rungs) {
                        *q += (0..3).map(|k| p[k] * (s * gain[k]).exp()).sum::<f64>().ln();
                    }
                    let k = r.pick(&[0, 1, 2].map(|k| p[k] * (rung * gain[k]).exp()));
                    lean += gain[k];
                    loop {
                        let s = self.s.goals.play(lh, la, r);
                        if crate::score::result(s.0, s.1) == k {
                            break s;
                        }
                    }
                }
                _ => self.s.goals.play(lh, la, r),
            };
            scores.push(score);
            add(&mut table, h, a, score);
            results.set(h, a, score);
        }
        let order = rank(self.race.comp, &table, &results, r);
        let bracket = (self.race.comp == CH).then(|| playoffs(&order, |h, l, two, neutral| settle(&self.s, &x, h, l, two, neutral, None, r)));
        Outcome { table, order, bracket, scores, lean: (lean, deviation, norm) }
    }

    /// How often each club wins the play-offs from here on: `done` ties are over, and `firsts` are
    /// the first legs of the two semi-finals if they have been played. Half a win is added to every
    /// club still in, so nobody alive is given nothing.
    pub fn playoff_chances(&self, order: &[u8], done: &[Tie], firsts: Option<[(u8, u8); 2]>, sims: usize, r: &mut Rng) -> Vec<f64> {
        let (n, d) = (order.len(), 2 * order.len() + 2);
        let mut won = vec![0.0; n];
        for _ in 0..sims {
            let z: Vec<f64> = (0..d).map(|_| r.normal()).collect();
            let x: Vec<f64> = (0..d).map(|i| self.s.factor[i * d..=i * d + i].iter().zip(&z).map(|(a, b)| a * b).sum::<f64>()).collect();
            let mut k = 0;
            let b = playoffs(order, |h, l, two, neutral| {
                k += 1;
                done.get(k - 1).copied().unwrap_or_else(|| settle(&self.s, &x, h, l, two, neutral, firsts.filter(|_| two).map(|f| f[k - 3]), r))
            });
            won[b[4].winner as usize] += 1.0;
        }
        if done.len() < 5 {
            let out: Vec<u8> = done.iter().map(|t| if t.winner == t.high { t.low } else { t.high }).collect();
            order[2..8].iter().filter(|c| !out.contains(c)).for_each(|c| won[*c as usize] += 0.5);
        }
        let all: f64 = won.iter().sum();
        won.iter().map(|w| w / all).collect()
    }

    /// Runs `sims` seasons over fixed-seed chunks and folds each into an accumulator.
    pub fn run<A: Send>(&self, sims: usize, seed: u64, new: impl Fn() -> A + Sync, step: impl Fn(&mut A, usize, Outcome) + Sync) -> Vec<A> {
        let chunk = (sims / 40).max(500);
        (0..sims.div_ceil(chunk))
            .into_par_iter()
            .map(|c| {
                let mut r = Rng::new(seed.wrapping_mul(1_000_003) + c as u64);
                let mut acc = new();
                for i in c * chunk..((c + 1) * chunk).min(sims) {
                    step(&mut acc, i, self.season(&mut r, None));
                }
                acc
            })
            .collect()
    }

    /// Finds the lean under which `reached` stops being rare (cross-entropy method).
    /// `score` is larger the closer a season comes; `goal` is where the event starts.
    /// The search starts from `from`, such as the lean found the evening before, and uses `size`
    /// seasons a step. A lean that is already known gets a few steps, a new one many.
    fn aim(&self, from: Tilt, size: usize, score: &(dyn Fn(&Outcome) -> f64 + Sync), goal: f64, seed: u64) -> Tilt {
        let (n, club) = (self.race.clubs.len(), from.club);
        let mut t = from;
        let mut r = Rng::new(seed);
        for _ in 0..if t.shift == 0.0 { 40 } else { 2 } {
            let mut runs: Vec<Outcome> = (0..size).map(|_| self.season(&mut r, Some((&t, 1.0, &[1.0])))).collect();
            let hit = runs.iter().filter(|o| score(o) >= goal).count();
            if hit > size * 3 / 4 {
                // Stronger than needed: the event has become easier since.
                t.pull.iter_mut().for_each(|p| *p *= 0.85);
                t.shift *= 0.85;
            }
            if hit > size / 4 {
                break;
            }
            runs.sort_by(|a, b| score(b).total_cmp(&score(a)));
            let elite = &runs[..size / 8];
            // Match the elite's average points and strength with a damped step.
            for c in 0..n {
                let avg = |v: &[Outcome]| v.iter().map(|o| o.table[c].points as f64).sum::<f64>() / v.len() as f64;
                let (all, up) = (avg(&runs), avg(elite));
                let left = self.race.left.iter().filter(|m| m.h as usize == c || m.a as usize == c).count() as f64;
                let gap = (up - all) / (1.7 * left.max(1.0));
                // Clubs that hardly matter stay untouched, which keeps the weights steady.
                if c == club || gap.abs() > 0.035 {
                    t.pull[c] = (t.pull[c] + 0.7 * gap).clamp(-1.5, 1.5);
                }
            }
            let dev = |v: &[Outcome]| v.iter().map(|o| o.lean.1).sum::<f64>() / v.len() as f64;
            t.shift = (t.shift + 0.7 * (dev(elite) - dev(&runs))).clamp(-6.0, 6.0);
        }
        t
    }

    /// Weighted estimates of many yes/no events for one club from a ladder of leans.
    /// Returns (estimate, standard error, hits) per event.
    pub fn rare(&self, club: usize, up: bool, per_rung: usize, seed: u64, events: &(dyn Fn(&Outcome) -> Vec<bool> + Sync)) -> Vec<(f64, f64, usize)> {
        self.rare_from(Tilt { club, pull: vec![0.0; self.race.clubs.len()], shift: 0.0 }, 400, up, per_rung, seed, events).0
    }
    /// The same from a given lean; also returns the lean it settled on.
    pub fn rare_from(&self, from: Tilt, size: usize, up: bool, per_rung: usize, seed: u64, events: &(dyn Fn(&Outcome) -> Vec<bool> + Sync)) -> (Vec<(f64, f64, usize)>, Tilt) {
        let club = from.club;
        let place = |o: &Outcome| o.order.iter().position(|c| *c as usize == club).unwrap() as f64;
        let n = self.race.clubs.len();
        let edge = |o: &Outcome| {
            // Rank first, then points short of the mark, so progress shows between ranks.
            let me = o.table[club].points as f64;
            let mark = o.table[o.order[if up { 0 } else { n - 1 }] as usize].points as f64;
            if up { -place(o) - (mark - me) / 200.0 } else { place(o) - (me - mark) / 200.0 }
        };
        let t = self.aim(from, size, &edge, if up { 0.0 } else { n as f64 - 1.0 }, seed);
        let rungs = [0.0, 0.25, 0.5, 0.75, 1.0, 1.2];
        let mut sums: Vec<(f64, f64, usize)> = vec![];
        let mut r = Rng::new(seed ^ 0xABCD);
        let total = (per_rung * rungs.len()) as f64;
        for rung in rungs {
            for _ in 0..per_rung {
                let o = self.season(&mut r, Some((&t, rung, &rungs)));
                let (lean, dev, norm) = &o.lean;
                let mix: f64 = rungs.iter().zip(norm).map(|(s, z)| (s * lean - z + s * t.shift * dev - (s * t.shift).powi(2) / 2.0).exp()).sum::<f64>() / rungs.len() as f64;
                let w = 1.0 / mix;
                let e = events(&o);
                sums.resize(e.len(), (0.0, 0.0, 0));
                for (s, hit) in sums.iter_mut().zip(e) {
                    if hit {
                        s.0 += w;
                        s.1 += w * w;
                        s.2 += 1;
                    }
                }
            }
        }
        (sums.into_iter().map(|(a, b, k)| { let p = a / total; (p, ((b / total - p * p).max(0.0) / total).sqrt(), k) }).collect(), t)
    }

    /// False only when arithmetic proves the club cannot finish in the first `k` places.
    pub fn can_finish_within(&self, club: usize, k: usize) -> bool {
        let n = self.race.clubs.len();
        let left = |c: usize| self.race.left.iter().filter(|m| m.h as usize == c || m.a as usize == c).count() as i32;
        let best = self.start[club].points as i32 + 3 * left(club);
        let above = (0..n).filter(|c| *c != club && self.start[*c].points as i32 > best).count();
        if above >= k {
            return false;
        }
        if k > 1 {
            return true;
        }
        // For first place every rival must also stay at or below `best`. Each match between
        // rivals hands out at least two points, so a flow shows whether they can be absorbed.
        let room: Vec<i32> = (0..n).map(|c| if c == club { 0 } else { best - self.start[c].points as i32 }).collect();
        let games: Vec<(usize, usize)> = self.race.left.iter().map(|m| (m.h as usize, m.a as usize)).filter(|(h, a)| *h != club && *a != club).collect();
        absorbs(&games, room)
    }
    /// False only when arithmetic proves the club cannot finish at place `k` or lower.
    pub fn can_finish_from(&self, club: usize, k: usize) -> bool {
        let n = self.race.clubs.len();
        let left = |c: usize| self.race.left.iter().filter(|m| m.h as usize == c || m.a as usize == c).count() as i32;
        let worst = self.start[club].points as i32;
        (0..n).filter(|c| *c != club && self.start[*c].points as i32 + 3 * left(*c) >= worst).count() >= k - 1
    }
}

/// Can every game's two points be placed on its clubs without exceeding anyone's room?
fn absorbs(games: &[(usize, usize)], mut room: Vec<i32>) -> bool {
    let mut held: Vec<[i32; 2]> = vec![[0, 0]; games.len()];
    // Augmenting paths: free one unit of room at `c`, moving an earlier unit elsewhere if needed.
    fn free(c: usize, games: &[(usize, usize)], held: &mut [[i32; 2]], room: &mut [i32], seen: &mut [bool]) -> bool {
        if room[c] > 0 {
            return true;
        }
        if seen[c] {
            return false;
        }
        seen[c] = true;
        for g in 0..games.len() {
            for side in 0..2 {
                let (me, other) = if side == 0 { games[g] } else { (games[g].1, games[g].0) };
                if me == c && held[g][side] > 0 && free(other, games, held, room, seen) {
                    held[g][side] -= 1;
                    held[g][1 - side] += 1;
                    room[other] -= 1;
                    room[c] += 1;
                    return true;
                }
            }
        }
        false
    }
    for g in 0..games.len() {
        for _ in 0..2 {
            let mut placed = false;
            for side in 0..2 {
                let c = if side == 0 { games[g].0 } else { games[g].1 };
                let mut seen = vec![false; room.len()];
                if free(c, games, &mut held, &mut room, &mut seen) {
                    held[g][side] += 1;
                    room[c] -= 1;
                    placed = true;
                    break;
                }
            }
            if !placed {
                return false;
            }
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    fn table(n: usize, games: &[(usize, usize, u8, u8)]) -> (Vec<Line>, Results) {
        let (mut t, mut r) = (vec![Line::default(); n], Results::new(n));
        for (h, a, x, y) in games {
            add(&mut t, *h, *a, (*x, *y));
            r.set(*h, *a, (*x, *y));
        }
        (t, r)
    }

    #[test]
    fn points_then_difference_then_goals() {
        let line = |points, diff, goals| Line { points, diff, goals, ..Default::default() };
        let t = [line(10, 5, 20), line(12, -3, 8), line(10, 5, 21), line(10, 6, 9)];
        assert_eq!(rank(PL, &t, &Results::new(4), &mut Rng::new(1)), vec![1, 3, 2, 0]);
    }

    /// Clubs 0 and 1 finish level on points, difference and goals. 1 took more from
    /// their two meetings, so it must be above whatever the lot says.
    #[test]
    fn head_to_head_settles_a_dead_heat() {
        let (t, r) = table(4, &[(0, 1, 1, 1), (1, 0, 1, 0), (0, 2, 2, 0), (1, 2, 1, 2), (0, 3, 1, 2), (1, 3, 1, 1), (2, 0, 1, 1), (3, 1, 2, 2)]);
        let same = |c: usize| (t[c].points, t[c].diff, t[c].goals);
        let mut level = t.clone();
        level[0] = Line { points: 9, diff: 2, goals: 9, ..level[0] };
        level[1] = Line { points: 9, diff: 2, goals: 9, ..level[1] };
        assert_ne!(same(0), (9, 2, 9));
        for comp in [PL, CH] {
            for seed in 0..20 {
                let o = rank(comp, &level, &r, &mut Rng::new(seed));
                let at = |c: u8| o.iter().position(|x| *x == c).unwrap();
                assert!(at(1) < at(0));
            }
        }
    }

    /// Two 1-0 home wins... then away goals in their meetings decide in the Premier League,
    /// but wins over the season decide in the Championship.
    #[test]
    fn divisions_split_level_clubs_differently() {
        let (_, r) = table(2, &[(0, 1, 1, 0), (1, 0, 3, 2)]);
        let base = Line { points: 50, diff: 3, goals: 40, wins: 14, away_goals: 10 };
        let t = [base, Line { wins: 15, ..base }];
        for seed in 0..20 {
            assert_eq!(rank(PL, &t, &r, &mut Rng::new(seed)), vec![0, 1], "club 0 scored twice away in their meetings");
            assert_eq!(rank(CH, &t, &r, &mut Rng::new(seed)), vec![1, 0], "club 1 won more matches");
        }
        let t = [base, Line { away_goals: 11, ..base }];
        assert_eq!(rank(CH, &t, &r, &mut Rng::new(3)), vec![1, 0], "same wins, more away goals");
    }

    /// The bracket for every combination of eliminator winners.
    #[test]
    fn third_meets_the_lowest_placed_winner() {
        let order: Vec<u8> = (0..24).rev().collect();
        let seat = |k: usize| order[k - 1];
        for (w1, w2) in [(5, 6), (5, 7), (8, 6), (8, 7)] {
            let mut calls = vec![];
            let b = playoffs(&order, |high, low, two, neutral| {
                calls.push((high, low, two, neutral));
                let winner = match calls.len() { 1 => seat(w1), 2 => seat(w2), _ => high };
                Tie { high, low, legs: [(high, low, 1, 0); 2], two, decided: Decided::Normal, winner }
            });
            assert_eq!(calls[0], (seat(5), seat(8), false, false));
            assert_eq!(calls[1], (seat(6), seat(7), false, false));
            assert_eq!(calls[2], (seat(3), seat(w1.max(w2)), true, false));
            assert_eq!(calls[3], (seat(4), seat(w1.min(w2)), true, false));
            assert_eq!(calls[4], (seat(3), seat(4), false, true));
            assert_eq!(b[4].winner, seat(3));
        }
    }

    /// Simulated scores follow the grid the match forecast shows.
    #[test]
    fn drawn_scores_match_the_grid() {
        for (lh, la) in [(1.6, 1.1), (3.1, 0.5), (0.7, 2.2)] {
            for width in [1.0, 1.08, 1.2] {
                let shape = Shape { rho: -0.05, width };
                let (g, goals) = (Grid::of(lh, la, shape), Goals::new(shape));
                let mut r = Rng::new(8);
                let n = 400_000;
                let mut seen = [0.0; 25];
                for _ in 0..n {
                    let (h, a) = goals.play(lh, la, &mut r);
                    if h < 5 && a < 5 { seen[h as usize * 5 + a as usize] += 1.0 / n as f64; }
                }
                for i in 0..25 {
                    let p = g.at(i / 5, i % 5);
                    assert!((seen[i] - p).abs() < 5.0 * (p / n as f64).sqrt() + 2e-4, "{lh} {la} {width}: {}-{} {} {p}", i / 5, i % 5, seen[i]);
                }
            }
        }
    }

    fn toy(start: &[i16], left: &[(u8, u8)]) -> Engine {
        let n = start.len();
        let race = Race {
            comp: PL, clubs: (0..n as u16).collect(), deducted: start.iter().map(|p| -p).collect(), played: vec![],
            left: left.iter().map(|(h, a)| Left { h: *h, a: *a, mw: 1, date: 10 }).collect(), today: 0,
        };
        let d = 2 * n + 2;
        let mut cov = vec![0.0; d * d];
        for i in 0..d {
            cov[i * d + i] = 0.02;
        }
        let mut factor = cov.clone();
        cholesky(&mut factor, d);
        let target = vec![[0.1; 2]; race.left.len()];
        Engine::new(race, Strengths { n, target, pair: vec![[0.1; 2]; n * n], neutral: vec![[0.1; 2]; n * n], cov, factor, drift: 0.0, goals: Goals::new(Shape { rho: -0.05, width: 1.08 }) })
    }

    /// Every result of the remaining matches, one by one.
    fn brute(e: &Engine, club: usize, k: usize) -> (bool, bool) {
        let (n, m) = (e.race.clubs.len(), e.race.left.len());
        let (mut within, mut from) = (false, false);
        for code in 0..3usize.pow(m as u32) {
            let mut p: Vec<i16> = e.start.iter().map(|l| l.points).collect();
            let mut c = code;
            for g in &e.race.left {
                match c % 3 { 0 => p[g.h as usize] += 3, 1 => p[g.a as usize] += 3, _ => { p[g.h as usize] += 1; p[g.a as usize] += 1 } }
                c /= 3;
            }
            // Level on points can fall either way, because goal difference is open.
            within |= (0..n).filter(|c| *c != club && p[*c] > p[club]).count() < k;
            from |= (0..n).filter(|c| *c != club && p[*c] >= p[club]).count() >= k - 1;
        }
        (within, from)
    }

    /// "Impossible" must never be said about something that can still happen.
    #[test]
    fn impossible_is_never_claimed_wrongly() {
        let mut r = Rng::new(11);
        let (mut proven, mut agree, mut all) = (0, 0, 0);
        for _ in 0..300 {
            let start: Vec<i16> = (0..5).map(|_| r.below(14) as i16).collect();
            let left: Vec<(u8, u8)> = (0..6).map(|_| { let h = r.below(5); (h as u8, ((h + 1 + r.below(4)) % 5) as u8) }).collect();
            let e = toy(&start, &left);
            for club in 0..5 {
                for k in 1..=5 {
                    let (within, from) = brute(&e, club, k);
                    assert!(e.can_finish_within(club, k) || !within, "said impossible, but it can happen");
                    assert!(e.can_finish_from(club, k) || !from, "said impossible, but it can happen");
                    if k == 1 {
                        all += 1;
                        agree += (e.can_finish_within(club, 1) == within) as usize;
                        proven += !e.can_finish_within(club, 1) as usize;
                    }
                }
            }
        }
        assert!(proven > 100 && agree as f64 > 0.97 * all as f64, "{agree} of {all}");
    }

    /// The flow sees what a points count misses: 0 can reach 9, both rivals sit on 9 and still play each other.
    #[test]
    fn rivals_who_must_meet_can_rule_a_title_out() {
        assert!(!toy(&[6, 9, 9], &[(0, 1), (1, 2)]).can_finish_within(0, 1));
        assert!(toy(&[6, 9, 9], &[(0, 1), (0, 2)]).can_finish_within(0, 1));
    }

    /// Weighted rare-event estimates must agree with plain counting where counting works.
    #[test]
    fn leaning_gives_the_same_answer_as_counting() {
        let mut left = vec![];
        for h in 0..5u8 {
            for a in 0..5u8 {
                if h != a {
                    left.push((h, a));
                }
            }
        }
        let e = toy(&[0, 11, 4, 5, 6], &left);
        let win = |o: &Outcome| o.order[0] == 0;
        let hits: usize = e.run(400_000, 5, || 0usize, |a, _, o| *a += win(&o) as usize).into_iter().sum();
        let p = hits as f64 / 400_000.0;
        let (q, se, _) = e.rare(0, true, 4000, 9, &|o| vec![win(o)])[0];
        assert!(p > 0.0005 && p < 0.05, "{p}");
        let error = (se * se + p / 400_000.0).sqrt();
        assert!((p - q).abs() < 4.0 * error, "counted {p}, weighted {q} +- {se}");
        assert!(se / q < 0.08, "relative error {}", se / q);
    }
}
