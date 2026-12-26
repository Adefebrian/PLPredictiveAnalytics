//! Scoreline grids and what follows from them.

/// Goals 0..=MAX per side; the last row and column hold "MAX or more".
pub const MAX: usize = 10;
pub const N: usize = MAX + 1;

#[derive(Clone)]
pub struct Grid(pub [f64; N * N]);

#[inline]
pub fn tau(h: usize, a: usize, lh: f64, la: f64, rho: f64) -> f64 {
    match (h, a) {
        (0, 0) => 1.0 - lh * la * rho,
        (0, 1) => 1.0 + lh * rho,
        (1, 0) => 1.0 + la * rho,
        (1, 1) => 1.0 - rho,
        _ => 1.0,
    }
}

/// How goal counts are spread around the rates: the low-score link, and a width that is 1 for
/// Poisson and above 1 for counts a little more regular than that (Conway-Maxwell-Poisson).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Shape {
    pub rho: f64,
    pub width: f64,
}
pub const POISSON: Shape = Shape { rho: -0.05, width: 1.0 };

/// Log weights that turn a Poisson of mean `l` on 0..n into the narrower count with the same mean.
pub fn reshape(l: f64, width: f64, n: usize) -> Vec<f64> {
    let ln_f: Vec<f64> = (0..n).scan(0.0, |s, k| { if k > 0 { *s += (k as f64).ln() } Some(*s) }).collect();
    let mut t = 0.0;
    for _ in 0..12 {
        let w: Vec<f64> = (0..n).map(|k| (k as f64 * (l.ln() + t) - l - width * ln_f[k]).exp()).collect();
        let s: f64 = w.iter().sum();
        let m = w.iter().enumerate().map(|(k, w)| k as f64 * w).sum::<f64>() / s;
        let v = w.iter().enumerate().map(|(k, w)| (k as f64 - m).powi(2) * w).sum::<f64>() / s;
        t += (l - m) / v;
    }
    (0..n).map(|k| (1.0 - width) * ln_f[k] + t * k as f64).collect()
}

impl Grid {
    pub fn of(lh: f64, la: f64, s: Shape) -> Grid {
        let mut g = Grid::dixon_coles(lh, la, s.rho);
        if s.width != 1.0 {
            let (h, a) = (reshape(lh, s.width, N), reshape(la, s.width, N));
            for x in 0..N { for y in 0..N { g.0[x * N + y] *= (h[x] + a[y]).exp(); } }
            let all: f64 = g.0.iter().sum();
            g.0.iter_mut().for_each(|p| *p /= all);
        }
        g
    }
    /// Dixon-Coles: independent Poisson goals with the four low scores adjusted.
    pub fn dixon_coles(lh: f64, la: f64, rho: f64) -> Grid {
        let mut g = [0.0; N * N];
        let (mut ph, mut pa) = ([0.0; N], [0.0; N]);
        ph[0] = (-lh).exp();
        pa[0] = (-la).exp();
        for k in 1..N {
            ph[k] = ph[k - 1] * lh / k as f64;
            pa[k] = pa[k - 1] * la / k as f64;
        }
        // Keep the adjustment positive for lopsided matches.
        let rho = rho.max(-0.95 / lh.max(la).max(1e-9)).min(0.95 / (lh * la).max(1.0));
        let mut s = 0.0;
        for h in 0..N {
            for a in 0..N {
                let p = ph[h] * pa[a] * tau(h, a, lh, la, rho);
                g[h * N + a] = p;
                s += p;
            }
        }
        for p in &mut g {
            *p /= s;
        }
        Grid(g)
    }
    /// Home, draw, away.
    pub fn outcome(&self) -> [f64; 3] {
        let mut o = [0.0; 3];
        for h in 0..N {
            for a in 0..N {
                o[if h > a { 0 } else if h == a { 1 } else { 2 }] += self.0[h * N + a];
            }
        }
        o
    }
    pub fn at(&self, h: usize, a: usize) -> f64 {
        self.0[h.min(MAX) * N + a.min(MAX)]
    }
    pub fn means(&self) -> [f64; 2] {
        let mut m = [0.0; 2];
        for h in 0..N {
            for a in 0..N {
                m[0] += h as f64 * self.0[h * N + a];
                m[1] += a as f64 * self.0[h * N + a];
            }
        }
        m
    }
}

/// 0 home win, 1 draw, 2 away win.
pub fn result(h: u8, a: u8) -> usize {
    if h > a { 0 } else if h == a { 1 } else { 2 }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn grids_sum_to_one_and_stay_positive() {
        for (h, a) in [(0.1, 0.1), (1.4, 1.1), (6.0, 0.2), (4.0, 4.0)] {
            for rho in [-0.3, 0.0, 0.3] {
                let g = Grid::dixon_coles(h, a, rho);
                assert!((g.0.iter().sum::<f64>() - 1.0).abs() < 1e-12);
                assert!(g.0.iter().all(|p| *p > 0.0), "{h} {a} {rho}");
                assert!((g.outcome().iter().sum::<f64>() - 1.0).abs() < 1e-12);
            }
        }
    }
}
