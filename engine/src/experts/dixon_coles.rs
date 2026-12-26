//! The public recipe: time-weighted Poisson attack and defence with a normal
//! prior, refitted before every match day. With `Config::reference()` this is
//! scripts/baseline/forecast-v0.ts, solved by Newton steps instead of gradient steps.
use super::LogRates;
use crate::data::{Fixture, L1, View};
use crate::linalg::{cholesky, solve};
use crate::score::tau;

#[derive(Clone, Copy, Debug)]
pub struct Config {
    pub half_life: f64,
    pub prior_sd: f64,
    /// Seasons before the current one that are used.
    pub seasons_back: u16,
    pub league_one: bool,
    /// Treat the play-off final as neutral when fitting (the baseline does not).
    pub neutral: bool,
}
impl Config {
    pub fn reference() -> Config {
        Config { half_life: 300.0, prior_sd: 0.35, seasons_back: 3, league_one: false, neutral: false }
    }
}

pub struct DixonColes {
    c: Config,
    clubs: usize,
    /// attack, defence per club, then base and home edge per league.
    pub theta: Vec<f64>,
    pub rho: f64,
}

const LEAGUES: usize = 3;

impl DixonColes {
    pub fn new(c: Config, clubs: usize) -> Self {
        let mut theta = vec![0.0; 2 * clubs + 2 * LEAGUES];
        for l in 0..LEAGUES {
            theta[2 * clubs + l] = 1.25f64.ln();
            theta[2 * clubs + LEAGUES + l] = 0.2;
        }
        DixonColes { c, clubs, theta, rho: 0.0 }
    }

    pub fn fit(&mut self, view: View, season: u16) {
        let n = self.clubs;
        let rows: Vec<_> = view.matches().iter()
            .filter(|m| m.f.season + self.c.seasons_back >= season && (self.c.league_one || m.f.comp != L1))
            .collect();
        if rows.is_empty() {
            return;
        }
        let end = rows.iter().map(|m| m.f.date).max().unwrap();
        // Only clubs and leagues present in the window enter the system.
        let mut slot = vec![usize::MAX; self.theta.len()];
        let mut used = Vec::new();
        let mut touch = |p: usize| {
            if slot[p] == usize::MAX {
                slot[p] = used.len();
                used.push(p);
            }
        };
        for m in &rows {
            let (h, a, l) = (m.f.home as usize, m.f.away as usize, m.f.comp as usize);
            for p in [h, a, n + h, n + a, 2 * n + l, 2 * n + LEAGUES + l] {
                touch(p);
            }
        }
        for p in 0..2 * n {
            if slot[p] == usize::MAX {
                self.theta[p] = 0.0;
            }
        }
        let k = used.len();
        let prior = 1.0 / (self.c.prior_sd * self.c.prior_sd);
        let obs: Vec<([usize; 4], f64, f64, f64)> = rows.iter()
            .flat_map(|m| {
                let w = 0.5f64.powf((end - m.f.date) as f64 / self.c.half_life);
                let (h, a, l) = (m.f.home as usize, m.f.away as usize, m.f.comp as usize);
                let edge = slot[2 * n + LEAGUES + l];
                let (eh, ea) = if self.c.neutral && m.f.neutral { (0.5, 0.5) } else { (1.0, 0.0) };
                [
                    ([slot[2 * n + l], edge, slot[h], slot[n + a]], eh, w, m.hg as f64),
                    ([slot[2 * n + l], edge, slot[a], slot[n + h]], ea, w, m.ag as f64),
                ]
            })
            .collect();
        let mut x: Vec<f64> = used.iter().map(|p| self.theta[*p]).collect();
        for _ in 0..30 {
            let mut g = vec![0.0; k];
            let mut hess = vec![0.0; k * k];
            for (ix, e, w, y) in &obs {
                let f = [1.0, *e, 1.0, 1.0];
                let l = (0..4).map(|i| x[ix[i]] * f[i]).sum::<f64>().exp();
                for i in 0..4 {
                    g[ix[i]] += w * (y - l) * f[i];
                    for j in 0..4 {
                        hess[ix[i] * k + ix[j]] += w * l * f[i] * f[j];
                    }
                }
            }
            for (i, p) in used.iter().enumerate() {
                if *p < 2 * n {
                    g[i] -= prior * x[i];
                    hess[i * k + i] += prior;
                } else {
                    hess[i * k + i] += 1e-6;
                }
            }
            assert!(cholesky(&mut hess, k));
            solve(&hess, k, &mut g);
            let step = g.iter().fold(0.0f64, |m, s| m.max(s.abs()));
            let damp = if step > 1.0 { 1.0 / step } else { 1.0 };
            for i in 0..k {
                x[i] += damp * g[i];
            }
            if step < 1e-6 {
                break;
            }
        }
        for (i, p) in used.iter().enumerate() {
            self.theta[*p] = x[i];
        }
        let low: Vec<(usize, usize, f64, f64, f64)> = obs.chunks(2).filter(|o| o[0].3 <= 1.0 && o[1].3 <= 1.0)
            .map(|o| {
                let l = |(ix, e, _, _): &([usize; 4], f64, f64, f64)| (x[ix[0]] + e * x[ix[1]] + x[ix[2]] + x[ix[3]]).exp();
                (o[0].3 as usize, o[1].3 as usize, l(&o[0]), l(&o[1]), o[0].2)
            })
            .collect();
        let mut best = f64::NEG_INFINITY;
        for i in 0..=25 {
            let r = -0.15 + 0.01 * i as f64;
            let ll: f64 = low.iter().map(|(h, a, lh, la, w)| w * tau(*h, *a, *lh, *la, r).max(1e-9).ln()).sum();
            if ll > best {
                best = ll;
                self.rho = r;
            }
        }
    }

    pub fn predict(&self, f: &Fixture) -> LogRates {
        let (n, h, a, l) = (self.clubs, f.home as usize, f.away as usize, f.comp as usize);
        let (base, edge) = (self.theta[2 * n + l], self.theta[2 * n + LEAGUES + l]);
        let (eh, ea) = if f.neutral { (0.5, 0.5) } else { (1.0, 0.0) };
        [base + eh * edge + self.theta[h] + self.theta[n + a], base + ea * edge + self.theta[a] + self.theta[n + h]]
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::data::{Dataset, root};

    /// The reference must be the published baseline, not something like it.
    #[test]
    fn matches_the_v0_strengths() {
        let d = Dataset::load();
        let mut dc = DixonColes::new(Config::reference(), d.clubs.len());
        dc.fit(d.as_of(d.last_day() + 1), 2026);
        let v0: serde_json::Value = serde_json::from_slice(&std::fs::read(root().join("data/forecast/v0/season.json")).unwrap()).unwrap();
        for c in v0["clubs"].as_array().unwrap() {
            let name = &d.registry.iter().find(|r| r.slug == c["slug"].as_str().unwrap()).unwrap().name;
            let i = d.clubs.get(name).unwrap() as usize;
            let (a, b) = (c["strength"]["attack"].as_f64().unwrap(), c["strength"]["defence"].as_f64().unwrap());
            assert!((dc.theta[i].exp() - a).abs() < 0.004, "{name} attack {} v {a}", dc.theta[i].exp());
            assert!(((-dc.theta[d.clubs.len() + i]).exp() - b).abs() < 0.004, "{name} defence");
        }
    }
}
