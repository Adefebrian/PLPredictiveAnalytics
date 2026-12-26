//! Runs every expert walk-forward and keeps their forecasts side by side.
//! Learned experts are refitted before each season on earlier seasons only.
use crate::backtest::{Said, Slate, run_dixon_coles, run_dynamic, slate};
use crate::context::{self, SIDE, Side};
use crate::data::{Dataset, PL};
use crate::experts::elo::Elo;
use crate::experts::sequence::{History, IN, Net, STEPS, Sample};
use crate::experts::trees::{Config as TreeConfig, Trees};
use crate::experts::{dixon_coles, dynamic};
use crate::market_value::Worth;
use crate::util::Rng;
use rayon::prelude::*;

pub const FIRST: u16 = 2012;
pub const REFERENCE: usize = 0;
pub const GOALS: usize = 1;
pub const CHANCES: usize = 2;
pub const ELO: usize = 3;
pub const TREES: usize = 4;
pub const SEQUENCE: usize = 5;

pub struct Stack {
    pub names: Vec<&'static str>,
    pub slate: Vec<Slate>,
    /// said[expert][match]
    pub said: Vec<Vec<Said>>,
    pub context: Vec<[Side; 2]>,
}

fn run_elo(d: &Dataset, s: &[Slate]) -> Vec<Said> {
    let mut e = Elo::new(d);
    s.iter()
        .map(|x| {
            e.advance(d.as_of(x.f.date));
            e.enter(&x.f);
            Said { rates: e.predict(&x.f), rho: -0.05, var: 0.0 }
        })
        .collect()
}

/// One row per side: its own context, the opponent's, and what the other experts say.
pub fn features(x: &Slate, c: &[Side; 2], said: &[&Said], away: bool) -> Vec<f32> {
    let (o, p) = if away { (1, 0) } else { (0, 1) };
    let base = said[0].rates;
    let mut v = Vec::with_capacity(2 * SIDE + 12);
    v.extend_from_slice(&c[o].0);
    v.extend_from_slice(&c[p].0);
    v.push((!away) as u8 as f32);
    v.push(x.f.comp as f32);
    let season_day = x.f.date - crate::util::day(&format!("{}-08-01", x.f.season)).unwrap();
    v.push(season_day as f32);
    v.push(base[o] as f32);
    v.push(base[p] as f32);
    v.push(said[0].var as f32);
    v.push(c[o].0[10] - c[p].0[10]);
    for e in &said[1..] {
        v.push((e.rates[o] - base[o]) as f32);
        v.push((e.rates[p] - base[p]) as f32);
    }
    v
}

pub fn run_trees(s: &[Slate], ctx: &[[Side; 2]], said: &[&Vec<Said>], c: TreeConfig, target: Option<&crate::util::HashMap<(u16, u8, u16, u16), [f32; 2]>>, report: bool) -> Vec<Said> {
    let row = |i: usize, away: bool| features(&s[i], &ctx[i], &said.iter().map(|e| &e[i]).collect::<Vec<_>>(), away);
    let last = s.last().unwrap().f.season;
    let parts: Vec<Vec<(usize, Said)>> = (FIRST..=last)
        .into_par_iter()
        .map(|season| {
            let test: Vec<usize> = (0..s.len()).filter(|i| s[*i].f.season == season).collect();
            let train: Vec<usize> = (0..s.len()).filter(|i| s[*i].f.season < season).collect();
            if season < FIRST + 2 {
                return test.into_iter().map(|i| (i, said[0][i])).collect();
            }
            let (mut x, mut y, mut off, mut w) = (vec![], vec![], vec![], vec![]);
            for &i in &train {
                for away in [false, true] {
                    x.push(row(i, away));
                    let goals = if away { s[i].score.1 } else { s[i].score.0 } as f64;
                    let made = target.and_then(|t| t.get(&(s[i].f.season, s[i].f.comp, s[i].f.home, s[i].f.away)));
                    y.push(made.map_or(goals, |q| 0.4 * goals + 0.6 * q[away as usize] as f64));
                    off.push(said[0][i].rates[away as usize]);
                    w.push(0.93f64.powi((season - s[i].f.season) as i32));
                }
            }
            let models: Vec<Trees> = (0..3).map(|k| Trees::fit(&c, &x, &y, &off, &w, 100 * season as u64 + k)).collect();
            if report && season == last {
                let mut g: Vec<(f64, usize)> = models[0].gain.iter().copied().enumerate().map(|(i, g)| (g, i)).collect();
                g.sort_by(|a, b| b.0.total_cmp(&a.0));
                let label = |i: usize| match i {
                    i if i < SIDE => format!("own {}", context::NAMES[i]),
                    i if i < 2 * SIDE => format!("their {}", context::NAMES[i - SIDE]),
                    i => ["home", "league", "season day", "base own", "base their", "var", "worth gap", "goals own", "goals their", "dc own", "dc their", "elo own", "elo their"].get(i - 2 * SIDE).unwrap_or(&"?").to_string(),
                };
                println!("trees lean on: {}", g.iter().take(14).map(|(v, i)| format!("{} {v:.0}", label(*i))).collect::<Vec<_>>().join(", "));
            }
            test.into_iter()
                .map(|i| {
                    let mut r = said[0][i];
                    for away in [false, true] {
                        let v = row(i, away);
                        r.rates[away as usize] += models.iter().map(|m| m.predict(&v)).sum::<f64>() / models.len() as f64;
                    }
                    (i, r)
                })
                .collect()
        })
        .collect();
    let mut out = vec![Said::default(); s.len()];
    for (i, r) in parts.into_iter().flatten() {
        out[i] = r;
    }
    out
}

/// Chance quality of each side where a shot model exists, by (season, home, away).
pub fn made(d: &Dataset) -> crate::util::HashMap<(u16, u8, u16, u16), [f32; 2]> {
    d.judge_rows().iter().filter_map(|m| Some(((m.f.season, m.f.comp, m.f.home, m.f.away), m.xg.or(m.stats.map(|s| [0.3 * s.on_target[0], 0.3 * s.on_target[1]]))?))).collect()
}

/// The last matches of both clubs before match `i`, oldest first.
pub struct Histories {
    past: Vec<Vec<(i32, [f32; IN])>>,
}
impl Histories {
    pub fn new(clubs: usize) -> Self {
        Histories { past: vec![vec![]; clubs] }
    }
    pub fn add(&mut self, x: &Slate, said: &Said, xg: Option<[f32; 2]>) {
        let goals = [x.score.0 as f32, x.score.1 as f32];
        let l = said.rates.map(|r| r.exp() as f32);
        for side in 0..2 {
            let o = 1 - side;
            let q = xg.map_or([0.0; 2], |q| [q[side] - l[side], q[o] - l[o]]);
            let row = [
                (side == 0) as u8 as f32, (x.f.comp == PL) as u8 as f32, 0.0, goals[side] - l[side], goals[o] - l[o], q[0], q[1],
                xg.is_some() as u8 as f32, said.rates[side] as f32, said.rates[o] as f32, x.f.season as f32,
            ];
            self.past[if side == 0 { x.f.home } else { x.f.away } as usize].push((x.f.date, row));
        }
    }
    pub fn of(&self, club: u16, f: &crate::data::Fixture) -> History {
        let p = &self.past[club as usize];
        let end = p.partition_point(|x| x.0 < f.date);
        p[end.saturating_sub(STEPS)..end]
            .iter()
            .map(|(day, r)| {
                let mut r = *r;
                r[2] = ((f.date - day) as f32 / 30.0).min(6.0) / 3.0;
                r[10] = (r[10] == f.season as f32) as u8 as f32;
                r
            })
            .collect()
    }
}

/// Context standardised with statistics of the training rows.
pub struct Scale(Vec<(f32, f32)>);
impl Scale {
    pub fn fit(rows: &[Vec<f32>]) -> Scale {
        Scale((0..rows[0].len())
            .map(|k| {
                let v: Vec<f32> = rows.iter().map(|r| r[k]).filter(|v| !v.is_nan()).collect();
                let m = v.iter().sum::<f32>() / v.len().max(1) as f32;
                let s = (v.iter().map(|x| (x - m) * (x - m)).sum::<f32>() / v.len().max(1) as f32).sqrt();
                (m, if s > 1e-6 { 1.0 / s } else { 0.0 })
            })
            .collect())
    }
    pub fn apply(&self, r: &[f32]) -> Vec<f32> {
        r.iter().zip(&self.0).map(|(v, (m, s))| if v.is_nan() { 0.0 } else { ((v - m) * s).clamp(-4.0, 4.0) }).collect()
    }
}

const EPOCHS: usize = 6;
pub const MEMBERS: usize = 5;

fn context_row(c: &Side, own: &[&Said], side: usize) -> Vec<f32> {
    let mut v = c.0.to_vec();
    let base = own[0].rates[side];
    v.push(base as f32);
    v.extend(own[1..].iter().map(|e| (e.rates[side] - base) as f32));
    v
}

pub fn run_sequence(d: &Dataset, s: &[Slate], ctx: &[[Side; 2]], said: &[&Vec<Said>]) -> Vec<Said> {
    let xg = made(d);
    let mut h = Histories::new(d.clubs.len());
    for (x, y) in s.iter().zip(said[0]) {
        h.add(x, y, xg.get(&(x.f.season, x.f.comp, x.f.home, x.f.away)).copied());
    }
    let last = s.last().unwrap().f.season;
    let raw: Vec<[Vec<f32>; 2]> = (0..s.len()).map(|i| [0, 1].map(|k| context_row(&ctx[i][k], &said.iter().map(|e| &e[i]).collect::<Vec<_>>(), k))).collect();
    let jobs: Vec<(u16, u64)> = (FIRST + 2..=last).flat_map(|y| (0..MEMBERS as u64).map(move |m| (y, m))).collect();
    let parts: Vec<Vec<(usize, [f64; 2])>> = jobs
        .into_par_iter()
        .rev()
        .map(|(season, member)| {
            let mut r = Rng::new(season as u64 * 100 + member);
            let train: Vec<usize> = (0..s.len()).filter(|i| s[*i].f.season < season).collect();
            let scale = Scale::fit(&train.iter().flat_map(|i| raw[*i].iter().cloned()).collect::<Vec<_>>());
            let sample = |i: usize| Sample {
                seq: [h.of(s[i].f.home, &s[i].f), h.of(s[i].f.away, &s[i].f)],
                ctx: [scale.apply(&raw[i][0]), scale.apply(&raw[i][1])],
                offset: said[0][i].rates,
                goals: [s[i].score.0 as f64, s[i].score.1 as f64],
                weight: 0.93f64.powi((season - s[i].f.season) as i32),
            };
            let data: Vec<Sample> = train.iter().map(|i| sample(*i)).collect();
            let mut net = Net::new(raw[0][0].len(), &mut r);
            net.train(&data.iter().collect::<Vec<_>>(), EPOCHS, 2e-3, 2e-2, &mut r);
            (0..s.len()).filter(|i| s[*i].f.season == season).map(|i| (i, net.predict(&sample(i)))).collect()
        })
        .collect();
    let mut out = said[0].clone();
    for (i, o) in parts.into_iter().flatten() {
        for k in 0..2 {
            out[i].rates[k] += o[k] / MEMBERS as f64;
        }
    }
    out
}

pub fn run(d: &Dataset, worth: &Worth) -> Stack {
    let s = slate(d, FIRST);
    let ((reference, goals), (chances, elo)) = rayon::join(
        || rayon::join(|| run_dixon_coles(d, &s, dixon_coles::Config::reference()), || run_dynamic(d, &s, dynamic::Config::goals())),
        || rayon::join(|| run_dynamic(d, &s, dynamic::Config::chances()), || run_elo(d, &s)),
    );
    let ctx = context::build(d, Some(worth), &s, &chances);
    let trees = run_trees(&s, &ctx, &[&chances, &goals, &reference, &elo], TreeConfig::default(), None, true);
    let sequence = run_sequence(d, &s, &ctx, &[&chances, &goals, &reference, &elo]);
    Stack { names: vec!["reference (v0)", "dynamic goals", "dynamic chances", "elo", "trees", "sequence"], slate: s, said: vec![reference, goals, chances, elo, trees, sequence], context: ctx }
}
