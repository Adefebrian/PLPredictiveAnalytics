// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! The decision layer. Weighs the experts by the situation of the match, then
//! calibrates level, spread and draw tendency per division. Trained only on
//! forecasts the experts made before the matches were played.
use crate::backtest::{Said, Slate};
use crate::context::Side;
use crate::data::PL;
use crate::score::Grid;
use rayon::prelude::*;

pub const CTX: usize = 6;

#[derive(Clone, Copy, Debug)]
pub struct Config {
    /// Let weights depend on the situation, not only on the expert.
    pub context: bool,
    pub ridge: f64,
    /// Share of the exact-score loss in training.
    pub exact: f64,
}
impl Default for Config {
    fn default() -> Self {
        Config { context: true, ridge: 20.0, exact: 0.3 }
    }
}

/// Situation of a match: early season, newcomer, new manager, uncertain strengths, division.
pub fn situation(x: &Slate, c: &[Side; 2], var: f64) -> [f64; CTX] {
    let start = crate::util::day(&format!("{}-08-10", x.f.season)).unwrap();
    let any = |f: &dyn Fn(&Side) -> bool| (f(&c[0]) || f(&c[1])) as u8 as f64;
    [
        1.0,
        (-((x.f.date - start).max(0) as f64) / 60.0).exp(),
        any(&|s| s.0[2] > 0.0 || s.0[3] > 0.0),
        any(&|s| s.0[1] < 60.0),
        ((var - 0.04) / 0.02).clamp(-2.0, 2.0),
        if x.f.comp == PL { 0.0 } else { 1.0 },
    ]
}

/// Expert weights then, per division, level shift, spread factor and low-score adjustment.
#[derive(Clone, Debug)]
pub struct Gate {
    pub experts: Vec<usize>,
    w: Vec<f64>,
    cal: [[f64; 3]; 2],
    c: Config,
}

pub struct Row {
    pub rates: Vec<[f64; 2]>,
    pub sit: [f64; CTX],
    pub comp: usize,
    pub score: (u8, u8),
    pub result: usize,
}

pub fn rows(s: &[Slate], ctx: &[[Side; 2]], said: &[Vec<Said>], var_from: usize) -> Vec<Row> {
    (0..s.len())
        .map(|i| Row {
            rates: said.iter().map(|e| e[i].rates).collect(),
            sit: situation(&s[i], &ctx[i], said[var_from][i].var),
            comp: s[i].f.comp as usize,
            score: s[i].score,
            result: s[i].result(),
        })
        .collect()
}

impl Gate {
    pub fn weights(&self, sit: &[f64; CTX]) -> Vec<f64> {
        let k = self.experts.len();
        let mut e: Vec<f64> = (0..k).map(|i| (0..CTX).map(|c| self.w[i * CTX + c] * sit[c]).sum::<f64>().exp()).collect();
        let t: f64 = e.iter().sum();
        e.iter_mut().for_each(|x| *x /= t);
        e
    }
    /// Calibrated log rates and low-score adjustment.
    pub fn combine(&self, r: &Row) -> Said {
        let w = self.weights(&r.sit);
        let b = [0, 1].map(|s| self.experts.iter().zip(&w).map(|(e, w)| w * r.rates[*e][s]).sum::<f64>());
        self.calibrate(b, r.comp)
    }
    pub fn calibrate(&self, b: [f64; 2], comp: usize) -> Said {
        let [shift, spread, rho] = self.cal[comp];
        let (mid, half) = ((b[0] + b[1]) / 2.0 + shift, (b[0] - b[1]) / 2.0 * spread);
        Said { rates: [mid + half, mid - half], rho, var: 0.0 }
    }

    pub fn train(rows: &[&Row], experts: &[usize], c: Config) -> Gate {
        let k = experts.len();
        let mut g = Gate { experts: experts.to_vec(), w: vec![0.0; k * CTX], cal: [[0.0, 1.0, -0.05]; 2], c };
        let n = k * CTX + 6;
        let (mut m1, mut m2) = (vec![0.0; n], vec![0.0; n]);
        for t in 1..=150 {
            let mut d = vec![0.0; n];
            for r in rows {
                let w = g.weights(&r.sit);
                let b = [0, 1].map(|s| experts.iter().zip(&w).map(|(e, w)| w * r.rates[*e][s]).sum::<f64>());
                let y = g.calibrate(b, r.comp);
                let loss = |h: f64, a: f64, rho: f64| {
                    let q = Grid::dixon_coles(h.exp(), a.exp(), rho);
                    -(q.outcome()[r.result].ln() + c.exact * q.at(r.score.0 as usize, r.score.1 as usize).ln())
                };
                const E: f64 = 1e-3;
                let [h, a] = y.rates;
                let dh = (loss(h + E, a, y.rho) - loss(h - E, a, y.rho)) / (2.0 * E);
                let da = (loss(h, a + E, y.rho) - loss(h, a - E, y.rho)) / (2.0 * E);
                let dr = (loss(h, a, y.rho + E) - loss(h, a, y.rho - E)) / (2.0 * E);
                let spread = g.cal[r.comp][1];
                let half = (b[0] - b[1]) / 2.0;
                let z = k * CTX + 3 * r.comp;
                d[z] += dh + da;
                d[z + 1] += (dh - da) * half;
                d[z + 2] += dr;
                // d(loss)/d(blend of each side)
                let (up, across) = ((dh + da) / 2.0, (dh - da) * spread / 2.0);
                let db = [up + across, up - across];
                for i in 0..k {
                    let e = r.rates[experts[i]];
                    let q = w[i] * ((e[0] - b[0]) * db[0] + (e[1] - b[1]) * db[1]);
                    let used = if c.context { CTX } else { 1 };
                    for j in 0..used {
                        d[i * CTX + j] += q * r.sit[j];
                    }
                }
            }
            for i in 0..k * CTX {
                d[i] += c.ridge * if i % CTX == 0 { 0.2 } else { 1.0 } * g.w[i];
            }
            for l in 0..2 {
                let z = k * CTX + 3 * l;
                d[z] += 400.0 * g.cal[l][0];
                d[z + 1] += 200.0 * (g.cal[l][1] - 1.0);
                d[z + 2] += 200.0 * (g.cal[l][2] + 0.05);
            }
            for i in 0..n {
                m1[i] = 0.9 * m1[i] + 0.1 * d[i];
                m2[i] = 0.99 * m2[i] + 0.01 * d[i] * d[i];
                let rate = if i < k * CTX { 0.05 } else { 0.01 } * (1.0 - t as f64 / 170.0);
                let step = rate * (m1[i] / (1.0 - 0.9f64.powi(t))) / ((m2[i] / (1.0 - 0.99f64.powi(t))).sqrt() + 1e-9);
                if i < k * CTX { g.w[i] -= step } else { g.cal[(i - k * CTX) / 3][(i - k * CTX) % 3] -= step }
            }
        }
        g
    }
    pub fn describe(&self, names: &[&str]) -> String {
        let show = |label: &str, sit: [f64; CTX]| {
            let w = self.weights(&sit);
            format!("{label}: {}", self.experts.iter().zip(&w).map(|(e, w)| format!("{} {w:.2}", names[*e])).collect::<Vec<_>>().join(", "))
        };
        let _ = self.c;
        format!(
            "{}\n{}\n{}\n{}\n{}\ncalibration {:.3?}",
            show("PL usual", [1.0, 0.1, 0.0, 0.0, 0.0, 0.0]), show("PL opening weeks", [1.0, 1.0, 0.0, 0.0, 1.0, 0.0]), show("PL newcomer", [1.0, 0.3, 1.0, 0.0, 0.5, 0.0]),
            show("PL new manager", [1.0, 0.3, 0.0, 1.0, 0.0, 0.0]), show("CH usual", [1.0, 0.1, 0.0, 0.0, 0.0, 1.0]), self.cal
        )
    }
}

/// Forecasts each season with a gate trained on the seasons before it.
pub fn walk_forward(s: &[Slate], rows: &[Row], experts: &[usize], c: Config, first: u16) -> (Vec<Said>, Gate) {
    let last = s.last().unwrap().f.season;
    let parts: Vec<(u16, Gate)> = (first + 3..=last)
        .into_par_iter()
        .map(|season| {
            let train: Vec<&Row> = rows.iter().zip(s).filter(|(_, x)| x.f.season < season).map(|(r, _)| r).collect();
            (season, Gate::train(&train, experts, c))
        })
        .collect();
    let said = rows.iter().zip(s)
        .map(|(r, x)| match parts.iter().find(|p| p.0 == x.f.season) {
            Some((_, g)) => g.combine(r),
            None => Said { rates: r.rates[experts[0]], rho: -0.05, var: 0.0 },
        })
        .collect();
    (said, parts.into_iter().last().unwrap().1)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn weights_are_a_share_of_one_in_any_situation() {
        let g = Gate { experts: vec![0, 1, 2], w: (0..3 * CTX).map(|i| (i as f64 * 0.37).sin()).collect(), cal: [[0.0, 1.0, 0.0]; 2], c: Config::default() };
        for sit in [[1.0, 0.0, 0.0, 0.0, -2.0, 0.0], [1.0; CTX]] {
            let w = g.weights(&sit);
            assert!((w.iter().sum::<f64>() - 1.0).abs() < 1e-12 && w.iter().all(|x| *x > 0.0));
        }
    }
}
