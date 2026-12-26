//! Learned layers of round two. Each is refitted before every season on the
//! seasons before it, on all countries together.
use crate::experts::dynamic::Config;
use crate::glm::{Link, fit};
use crate::lab::{Lab, Tried};
use crate::score::Grid;
use rayon::prelude::*;

pub const FIRST_OUTER: u16 = 2008;

/// Log scoring rates, home and away, for every match of `lab.keys`.
pub type Rates = Vec<[f64; 2]>;

/// Strength channels: what is counted (goals, shots on target, all shots) and how long it is remembered.
pub fn channel(goal_weight: f64, shot_mix: f64, slow: bool) -> Config {
    let (drift, summer) = if slow { (0.8e-5, 0.004) } else { (1.2e-4, 0.015) };
    Config { goal_weight, shot_mix, info: if goal_weight == 1.0 { 1.0 } else { 2.5 }, drift, summer, league_drift: 0.0005, back_pull: 0.45, pull: 0.06, newcomer_var: 0.02, back_var: 0.017, newcomer: 0.12, ..Config::chances() }
}
/// Goals with a long memory and shots on target with a short one. A third channel, all shots,
/// did not pass the corrected bar when it was taken out (`engine strict`).
pub fn channels() -> Vec<(&'static str, Config)> {
    vec![("goals, slow", channel(1.0, 0.0, true)), ("on target, fast", channel(0.0, 0.0, false))]
}

/// Everything tried as a channel: goals, on target, all shots, each with a long and a short memory.
pub fn six(lab: &Lab) -> Vec<Rates> {
    let list = [(1.0, 0.0, true), (1.0, 0.0, false), (0.0, 0.0, true), (0.0, 0.0, false), (0.0, 1.0, true), (0.0, 1.0, false)];
    list.par_iter().map(|c| pick(lab, &lab.dynamic(channel(c.0, c.1, c.2)))).collect()
}

pub fn pick(lab: &Lab, said: &[Vec<crate::backtest::Said>]) -> Rates {
    lab.keys.iter().map(|k| said[k.land][k.at].rates).collect()
}

/// Weighted Poisson regression on standardised features, starting from `base` as offset.
/// `row(i, side)` gives the features of one side of match i; missing values count as average.
pub fn regress(lab: &Lab, base: &Rates, k: usize, row: &(dyn Fn(usize, usize) -> Vec<f64> + Sync), ridge: f64, fade: f64) -> (Rates, Vec<Line>) {
    let n = lab.keys.len();
    let x: Vec<[Vec<f64>; 2]> = (0..n).into_par_iter().map(|i| [row(i, 0), row(i, 1)]).collect();
    let parts: Vec<Line> = (FIRST_OUTER - 3..=lab.last).into_par_iter().map(|season| {
        let train: Vec<usize> = (0..n).filter(|i| lab.keys[*i].season < season && kept(lab, *i)).collect();
        let scale: Vec<(f64, f64)> = (0..k).map(|c| {
            let v: Vec<f64> = train.iter().flat_map(|i| [x[*i][0][c], x[*i][1][c]]).filter(|v| v.is_finite()).collect();
            let m = crate::util::mean(&v);
            let s = (v.iter().map(|q| (q - m).powi(2)).sum::<f64>() / v.len().max(1) as f64).sqrt();
            (m, if s > 1e-9 { 1.0 / s } else { 0.0 })
        }).collect();
        let (mut xs, mut y, mut o, mut w) = (Vec::with_capacity(train.len() * 2 * (k + 1)), vec![], vec![], vec![]);
        for &i in &train {
            let s = lab.slate(&lab.keys[i]);
            for side in 0..2 {
                xs.push(1.0);
                xs.extend((0..k).map(|c| { let v = x[i][side][c]; if v.is_finite() { (v - scale[c].0) * scale[c].1 } else { 0.0 } }));
                y.push(if side == 0 { s.score.0 } else { s.score.1 } as f64);
                o.push(base[i][side]);
                w.push(fade.powi((season - lab.keys[i].season) as i32));
            }
        }
        Line { season, b: fit(Link::Log, &xs, k + 1, &y, &o, &w, ridge), scale }
    }).collect();
    let out = (0..n).map(|i| match parts.iter().find(|p| p.season == lab.keys[i].season) {
        None => base[i],
        Some(l) => [0, 1].map(|side| base[i][side] + l.add(&x[i][side])),
    }).collect();
    (out, parts)
}

/// The regression as fitted before one season.
#[derive(Clone)]
pub struct Line {
    pub season: u16,
    pub b: Vec<f64>,
    scale: Vec<(f64, f64)>,
}
impl Line {
    pub fn add(&self, x: &[f64]) -> f64 {
        self.b[0] + x.iter().zip(&self.scale).zip(&self.b[1..]).map(|((v, s), b)| if v.is_finite() { b * (v - s.0) * s.1 } else { 0.0 }).sum::<f64>()
    }
}

/// Grid with a fixed low-score correction.
pub fn tried(lab: &Lab, r: &Rates, rho: f64) -> Tried {
    Tried { j: lab.keys.par_iter().zip(r).map(|(k, r)| lab.judge(k, &Grid::dixon_coles(r[0].exp(), r[1].exp(), rho))).collect() }
}

/// Shapes of the goal counts to choose from.
pub fn shapes() -> Vec<crate::score::Shape> {
    (0..12).map(|o| crate::score::Shape { rho: -0.05 - 0.02 * (o / 6) as f64, width: 1.0 + 0.04 * (o % 6) as f64 }).collect()
}
/// For each season, the shape with the lowest exact-score loss before it.
/// Spent and sealed seasons (England 2025/26 on, the other countries 2024/25 on) never count.
pub fn chosen_shapes(lab: &Lab, r: &Rates) -> crate::util::HashMap<u16, crate::score::Shape> {
    let list = shapes();
    let free = |i: usize| { let k = &lab.keys[i]; kept(lab, i) && k.season <= if k.england { 2024 } else { 2023 } };
    let loss: Vec<std::collections::BTreeMap<u16, f64>> = list.par_iter().map(|s| {
        let mut m = std::collections::BTreeMap::new();
        for i in (0..lab.keys.len()).filter(|i| free(*i)) {
            *m.entry(lab.keys[i].season).or_insert(0.0) += lab.judge(&lab.keys[i], &Grid::of(r[i][0].exp(), r[i][1].exp(), *s)).exact_loss();
        }
        m
    }).collect();
    let (from, to) = (lab.keys.iter().map(|k| k.season).min().unwrap(), lab.keys.iter().map(|k| k.season).max().unwrap());
    (from..=to.max(lab.last)).map(|y| {
        let sum = |o: usize| loss[o].range(..y).map(|x| x.1).sum::<f64>();
        (y, list[(0..list.len()).min_by(|a, b| sum(*a).total_cmp(&sum(*b))).unwrap()])
    }).collect()
}
/// The released grid: rates and, for each season, the shape chosen before it.
pub fn released(lab: &Lab, r: &Rates, shapes: &crate::util::HashMap<u16, crate::score::Shape>) -> Tried {
    Tried { j: lab.keys.par_iter().zip(r).map(|(k, r)| lab.judge(k, &Grid::of(r[0].exp(), r[1].exp(), shapes[&k.season]))).collect() }
}

/// Low-score correction chosen on earlier seasons.
pub fn with_rho(lab: &Lab, r: &Rates) -> Tried {
    let options: Vec<Tried> = (0..15).into_par_iter().map(|i| tried(lab, r, -0.12 + 0.01 * i as f64)).collect();
    lab.nested(&options).0
}

/// The strengths and context layers in one regression: the channels, squad value and what
/// is left to play for, with the strengths reweighed where squad value is known.
pub const FACTS: [usize; 2] = [0, 10];
pub fn full_row(ch: &[Rates], f: &[[[f64; 12]; 2]], i: usize, s: usize) -> Vec<f64> {
    line_row(&ch.iter().map(|c| c[i]).collect::<Vec<_>>(), &f[i], s)
}
/// `ch`: log rates (home, away) said by each channel for one match.
pub fn line_row(ch: &[[f64; 2]], f: &[[f64; 12]; 2], s: usize) -> Vec<f64> {
    let known = f[s][0].is_finite() as u8 as f64;
    let mut v: Vec<f64> = ch.iter().flat_map(|c| [c[s], c[1 - s]]).collect();
    v.extend(FACTS.iter().flat_map(|c| [f[s][*c], f[1 - s][*c]]));
    let last = &ch[ch.len() - 1];
    v.extend([known * ch[0][s], known * ch[0][1 - s], known * last[s], known * last[1 - s]]);
    v
}

/// What the learners see of one side.
pub fn learner_row(lab: &Lab, base: &Rates, ch: &[Rates], f: &[[[f64; 12]; 2]], i: usize, s: usize) -> Vec<f32> {
    let k = &lab.keys[i];
    tree_row(country(k.land, lab.slate(k).f.comp), &base[i], &ch.iter().map(|c| c[i]).collect::<Vec<_>>(), &f[i], s)
}
/// The trees' number for a league: the Championship has its own.
pub fn country(land: usize, comp: u8) -> f32 {
    if comp == crate::data::CH && land == 0 { 9.0 } else { land as f32 }
}
pub fn tree_row(country: f32, base: &[f64; 2], ch: &[[f64; 2]], f: &[[f64; 12]; 2], s: usize) -> Vec<f32> {
    let mut v = vec![(1 - s) as f32, base[s] as f32, base[1 - s] as f32, country];
    v.extend(ch.iter().flat_map(|c| [(c[s] - base[s]) as f32, (c[1 - s] - base[1 - s]) as f32]));
    v.extend([s, 1 - s].iter().flat_map(|s| LEARNER_FACTS.map(|c| f[*s][c] as f32)));
    v
}
/// Facts the trees may use: the two that earned a place, and how far the season has gone.
pub const LEARNER_FACTS: [usize; 3] = [0, 10, 11];

use crate::experts::sequence::{Net, Sample};
use crate::experts::trees::{Config as Shape, Trees};
use crate::util::Rng;

/// Boosted trees correcting `base`, refitted each season on all earlier ones.
pub fn trees(lab: &Lab, base: &Rates, x: &[[Vec<f32>; 2]], c: Shape, copies: u64) -> (Rates, Vec<(u16, Vec<Trees>)>) {
    let n = lab.keys.len();
    let parts: Vec<(Vec<(usize, [f64; 2])>, (u16, Vec<Trees>))> = (FIRST_OUTER - 2..=lab.last).into_par_iter().rev().map(|season| {
        let (mut xs, mut y, mut o, mut w) = (vec![], vec![], vec![], vec![]);
        for i in (0..n).filter(|i| lab.keys[*i].season < season && kept(lab, *i)) {
            let s = lab.slate(&lab.keys[i]);
            for side in 0..2 {
                xs.push(x[i][side].clone());
                y.push(if side == 0 { s.score.0 } else { s.score.1 } as f64);
                o.push(base[i][side]);
                w.push(0.97f64.powi((season - lab.keys[i].season) as i32));
            }
        }
        let m: Vec<Trees> = (0..copies).map(|k| Trees::fit(&c, &xs, &y, &o, &w, 100 * season as u64 + k)).collect();
        if season == lab.last && std::env::var("LEAN").is_ok() {
            let mut g: Vec<(f64, usize)> = m[0].gain.iter().copied().zip(0..).collect();
            g.sort_by(|a, b| b.0.total_cmp(&a.0));
            let name = |k: usize| match k {
                0..=3 => ["home", "own rate", "their rate", "country"][k].to_string(),
                k if k < 4 + 2 * channels().len() => format!("{} {}", ["own", "their"][k % 2], channels()[(k - 4) / 2].0),
                k => { let k = k - 4 - 2 * channels().len(); format!("{} {}", ["own", "their"][k / 3], crate::facts::NAMES[LEARNER_FACTS[k % 3]]) }
            };
            eprintln!("trees lean on {}", g.iter().take(12).map(|(v, k)| format!("{} {v:.0}", name(*k))).collect::<Vec<_>>().join(", "));
        }
        ((0..n).filter(|i| lab.keys[*i].season == season).map(|i| (i, [0, 1].map(|s| lean(&m, &x[i][s])))).collect(), (season, m))
    }).collect();
    let mut r = base.clone();
    let mut fits = vec![];
    for (part, fit) in parts {
        for (i, d) in part {
            r[i] = [r[i][0] + d[0], r[i][1] + d[1]];
        }
        fits.push(fit);
    }
    (r, fits)
}
pub fn lean(m: &[Trees], x: &[f32]) -> f64 {
    m.iter().map(|m| m.predict(x)).sum::<f64>() / m.len() as f64
}

/// The recurrent network over each club's last twelve matches, correcting `base`.
pub fn sequence(lab: &Lab, base: &Rates, x: &[[Vec<f32>; 2]], copies: u64) -> Rates {
    let n = lab.keys.len();
    let mut h: Vec<crate::stack::Histories> = lab.lands.iter().map(|l| crate::stack::Histories::new(l.d.clubs.len())).collect();
    let made: Vec<_> = lab.lands.iter().map(|l| crate::stack::made(&l.d)).collect();
    for (i, k) in lab.keys.iter().enumerate() {
        let s = lab.slate(k);
        h[k.land].add(s, &crate::backtest::Said { rates: base[i], rho: 0.0, var: 0.0 }, made[k.land].get(&(s.f.season, s.f.comp, s.f.home, s.f.away)).copied());
    }
    let jobs: Vec<(u16, u64)> = (FIRST_OUTER - 2..=lab.last).flat_map(|y| (0..copies).map(move |m| (y, m))).collect();
    let parts: Vec<Vec<(usize, [f64; 2])>> = jobs.into_par_iter().rev().map(|(season, member)| {
        let mut r = Rng::new(season as u64 * 100 + member);
        let train: Vec<usize> = (0..n).filter(|i| lab.keys[*i].season < season).collect();
        let scale = crate::stack::Scale::fit(&train.iter().flat_map(|i| x[*i].iter().cloned()).collect::<Vec<_>>());
        let sample = |i: usize| {
            let (k, s) = (&lab.keys[i], lab.slate(&lab.keys[i]));
            Sample {
                seq: [h[k.land].of(s.f.home, &s.f), h[k.land].of(s.f.away, &s.f)],
                ctx: [scale.apply(&x[i][0]), scale.apply(&x[i][1])],
                offset: base[i],
                goals: [s.score.0 as f64, s.score.1 as f64],
                weight: 0.97f64.powi((season - k.season) as i32),
            }
        };
        let data: Vec<Sample> = train.iter().map(|i| sample(*i)).collect();
        let mut net = Net::new(x[0][0].len(), &mut r);
        net.train(&data.iter().collect::<Vec<_>>(), 4, 1.5e-3, 3e-2, &mut r);
        (0..n).filter(|i| lab.keys[*i].season == season).map(|i| (i, net.predict(&sample(i)))).collect()
    }).collect();
    let mut out = base.clone();
    for (i, d) in parts.into_iter().flatten() {
        for s in 0..2 {
            out[i][s] += d[s] / copies as f64;
        }
    }
    out
}

/// Weights over several models that depend on the situation, learned on earlier seasons'
/// out-of-sample forecasts. `sit` gives the situation of a match.
pub fn gate(lab: &Lab, models: &[&Rates], sit: &[Vec<f64>], ridge: f64) -> (Rates, Vec<f64>) {
    let (n, m, q) = (lab.keys.len(), models.len(), sit[0].len());
    let weights = |b: &[f64], i: usize| {
        let e: Vec<f64> = (0..m).map(|k| if k == 0 { 0.0 } else { (0..q).map(|j| b[(k - 1) * q + j] * sit[i][j]).sum() }).collect();
        let top = e.iter().fold(f64::MIN, |a, b| a.max(*b));
        let w: Vec<f64> = e.iter().map(|x| (x - top).exp()).collect();
        let s: f64 = w.iter().sum();
        w.into_iter().map(|x| x / s).collect::<Vec<f64>>()
    };
    let parts: Vec<(u16, Vec<f64>)> = (FIRST_OUTER..=lab.last).into_par_iter().map(|season| {
        let train: Vec<usize> = (0..n).filter(|i| (FIRST_OUTER - 2..season).contains(&lab.keys[*i].season)).collect();
        let k = (m - 1) * q;
        let (mut b, mut a1, mut a2) = (vec![0.0; k], vec![0.0; k], vec![0.0; k]);
        for t in 1..=200 {
            let mut g: Vec<f64> = b.iter().map(|x| ridge * x).collect();
            for &i in &train {
                let s = lab.slate(&lab.keys[i]);
                let w = weights(&b, i);
                for side in 0..2 {
                    let eta: f64 = (0..m).map(|e| w[e] * models[e][i][side]).sum();
                    let d = eta.exp() - if side == 0 { s.score.0 } else { s.score.1 } as f64;
                    for e in 1..m {
                        let z = d * w[e] * (models[e][i][side] - eta);
                        for j in 0..q {
                            g[(e - 1) * q + j] += z * sit[i][j];
                        }
                    }
                }
            }
            for j in 0..k {
                a1[j] = 0.9 * a1[j] + 0.1 * g[j];
                a2[j] = 0.99 * a2[j] + 0.01 * g[j] * g[j];
                b[j] -= 0.05 * (a1[j] / (1.0 - 0.9f64.powi(t))) / ((a2[j] / (1.0 - 0.99f64.powi(t))).sqrt() + 1e-9);
            }
        }
        (season, b)
    }).collect();
    let out = (0..n).map(|i| {
        let w = parts.iter().find(|p| p.0 == lab.keys[i].season).map_or(vec![1.0 / m as f64; m], |p| weights(&p.1, i));
        [0, 1].map(|s| (0..m).map(|e| w[e] * models[e][i][s]).sum())
    }).collect();
    let b = parts.last().unwrap().1.clone();
    (out, b)
}
pub fn average(models: &[&Rates]) -> Rates {
    (0..models[0].len()).map(|i| [0, 1].map(|s| models.iter().map(|m| m[i][s]).sum::<f64>() / models.len() as f64)).collect()
}

/// Score grid with goal counts slightly wider or narrower than Poisson (`spread` 1 is Poisson),
/// and a tempo shared by both sides (`tempo` is its variance).
pub fn shaped(r: &[f64; 2], rho: f64, spread: f64, tempo: f64) -> Grid {
    use crate::score::{N, Shape};
    let one = |r: [f64; 2]| Grid::of(r[0].exp(), r[1].exp(), Shape { rho, width: spread });
    if tempo == 0.0 {
        return one(*r);
    }
    // Three-point rule for a normal tempo in logs, mean goals unchanged.
    let sd = tempo.sqrt();
    let mut out = Grid([0.0; N * N]);
    for (z, w) in [(-3f64.sqrt(), 1.0 / 6.0), (0.0, 2.0 / 3.0), (3f64.sqrt(), 1.0 / 6.0)] {
        let g = one(r.map(|x| x + sd * z - tempo / 2.0));
        out.0.iter_mut().zip(&g.0).for_each(|(o, p)| *o += w * p);
    }
    out
}

/// AUDIT: which matches may teach the fitted layers.
fn kept(lab: &Lab, i: usize) -> bool {
    use crate::data::off;
    let k = &lab.keys[i];
    !(off("foreign") && k.land >= 2 || off("england98") && k.land == 1)
}
