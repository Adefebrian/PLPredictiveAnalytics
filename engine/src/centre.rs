// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! A simulated season draws every club's strength, with its doubt, and then plays the matches.
//! Goals curve with strength, and so do points: averaged over the draws, a favourite wins a little
//! less often than the match forecast says. The doubt itself did not make single matches better
//! (candidate 110), so the match forecast is the one that stands, and the season's rates are moved
//! until its average over all draws gives back the same points for both clubs.
use crate::experts::dynamic::Dynamic;
use crate::score::{Grid, Shape};
use crate::season::{Race, Spread};
use rayon::prelude::*;

/// Five points that stand for a normal number, and their weights.
const NODES: [(f64, f64); 5] = [(-2.856970, 0.011257), (-1.355626, 0.222076), (0.0, 0.533333), (1.355626, 0.222076), (2.856970, 0.011257)];
/// Days in one step of the season's drift, as in the season engine.
const STEP: i32 = 28;

/// Furthest a log rate may move.
const FAR: f64 = 0.4;

fn points(o: [f64; 3]) -> [f64; 2] { [3.0 * o[0] + o[1], 3.0 * o[2] + o[1]] }

/// Average points of both sides when log rates `t` carry the doubt `v` (variances and covariance).
fn expected(t: [f64; 2], v: [f64; 3], shape: Shape) -> [f64; 2] {
    let a = v[0].sqrt();
    let b = v[2] / a;
    let c = (v[1] - b * b).max(0.0).sqrt();
    let mut e = [0.0; 2];
    for (x, p) in NODES {
        for (y, q) in NODES {
            let o = points(Grid::of((t[0] - v[0] / 2.0 + a * x).exp(), (t[1] - v[1] / 2.0 + b * x + c * y).exp(), shape).outcome());
            for s in 0..2 { e[s] += p * q * o[s] }
        }
    }
    e
}

/// Rates whose average over the doubt gives the points of the plain rates.
fn moved(t: [f64; 2], v: [f64; 3], shape: Shape) -> [f64; 2] {
    let at = |t: [f64; 2]| points(Grid::of(t[0].exp(), t[1].exp(), shape).outcome());
    let want = at(t);
    let e = 1e-4;
    let (u, w) = (at([t[0] + e, t[1]]), at([t[0], t[1] + e]));
    let j = [[(u[0] - want[0]) / e, (w[0] - want[0]) / e], [(u[1] - want[1]) / e, (w[1] - want[1]) / e]];
    let det = j[0][0] * j[1][1] - j[0][1] * j[1][0];
    // A very sure match with much doubt cannot be met in full; no rate moves further than FAR, and the
    // best answer found is kept.
    let (mut d, mut best) = (t, (f64::MAX, t));
    for _ in 0..12 {
        let now = expected(d, v, shape);
        let g = [want[0] - now[0], want[1] - now[1]];
        let off = g[0].abs() + g[1].abs();
        if off < best.0 { best = (off, d) } else { break }
        if off < 1e-6 { break }
        let step = [(j[1][1] * g[0] - j[0][1] * g[1]) / det, (j[0][0] * g[1] - j[1][0] * g[0]) / det];
        for s in 0..2 { d[s] = (d[s] + step[s]).clamp(t[s] - FAR, t[s] + FAR) }
    }
    best.1
}

/// Targets of the remaining matches for the season engine. `e`, `k` and `race` as given to it.
pub fn centre(e: &Dynamic, race: &Race, k: Spread, target: &[[f64; 2]], shape: Shape) -> Vec<[f64; 2]> {
    if k.widen == 0.0 { return target.to_vec() }
    let (c, l) = (e.clubs, race.comp as usize);
    let dim = (e.p.len() as f64).sqrt() as usize;
    let share = race.left.len() as f64 / (race.left.len() + race.played.len()).max(1) as f64;
    let cov = |a: &[usize], b: &[usize]| a.iter().flat_map(|i| b.iter().map(move |j| (*i, *j))).map(|(i, j)| e.p[i * dim + j] * k.widen + if i == j { 1e-9 + if i < 2 * c { k.jump * share } else { 0.0 } } else { 0.0 }).sum::<f64>();
    race.left.par_iter().zip(target).map(|(m, t)| {
        let (h, a) = (race.clubs[m.h as usize] as usize, race.clubs[m.a as usize] as usize);
        let (u, v) = ([2 * c + l, 2 * c + 3 + l, h, c + a], [2 * c + l, a, c + h]);
        let drift = 2.0 * ((m.date - race.today) / STEP).max(0) as f64 * k.drift * STEP as f64;
        moved(*t, [cov(&u, &u) + drift, cov(&v, &v) + drift, cov(&u, &v)], shape)
    }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_match_out_of_reach_stays_near() {
        let shape = Shape { rho: -0.05, width: 1.05 };
        let m = moved([1.7, -2.5], [0.9, 0.9, 0.0], shape);
        assert!(m.iter().zip([1.7, -2.5]).all(|(a, b)| (a - b).abs() <= FAR + 1e-12));
    }
    #[test]
    fn the_average_over_the_doubt_gives_back_the_match() {
        let shape = Shape { rho: -0.05, width: 1.05 };
        for t in [[0.8f64, -0.2], [0.1, 0.1], [-0.4, 0.9]] {
            let v = [0.05, 0.04, 0.012];
            let want = points(Grid::of(t[0].exp(), t[1].exp(), shape).outcome());
            let plain = expected(t, v, shape);
            assert!((plain[0] - want[0]).abs() + (plain[1] - want[1]).abs() > 1e-3, "doubt must matter here");
            let got = expected(moved(t, v, shape), v, shape);
            assert!((got[0] - want[0]).abs() < 1e-5 && (got[1] - want[1]).abs() < 1e-5);
        }
    }
}
