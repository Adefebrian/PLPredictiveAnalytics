//! Ridge regression with a log or logit link, solved by Newton steps.
use crate::linalg::{cholesky, solve};

#[derive(Clone, Copy, PartialEq)]
pub enum Link {
    Log,
    Logit,
    Identity,
}

/// `x` is row-major with `k` columns; column 0 should be the constant and is not penalised.
pub fn fit(link: Link, x: &[f64], k: usize, y: &[f64], offset: &[f64], w: &[f64], ridge: f64) -> Vec<f64> {
    let mut b = vec![0.0; k];
    if link == Link::Log {
        let base: f64 = offset.iter().zip(w).map(|(o, w)| w * o.exp()).sum();
        b[0] = (y.iter().zip(w).map(|(y, w)| y * w).sum::<f64>().max(1e-9) / base).ln();
    }
    for _ in 0..40 {
        let mut g = vec![0.0; k];
        let mut h = vec![0.0; k * k];
        for (i, row) in x.chunks_exact(k).enumerate() {
            let eta = offset[i] + row.iter().zip(&b).map(|(a, b)| a * b).sum::<f64>();
            let (m, v) = match link {
                Link::Log => (eta.min(20.0).exp(), eta.min(20.0).exp()),
                Link::Logit => { let p = 1.0 / (1.0 + (-eta).exp()); (p, (p * (1.0 - p)).max(1e-9)) }
                Link::Identity => (eta, 1.0),
            };
            for a in 0..k {
                let q = w[i] * row[a];
                g[a] += q * (y[i] - m);
                for c in 0..=a {
                    h[a * k + c] += q * v * row[c];
                }
            }
        }
        for a in 0..k {
            for c in 0..a {
                h[c * k + a] = h[a * k + c];
            }
            let r = if a == 0 { 1e-9 } else { ridge };
            g[a] -= r * b[a];
            h[a * k + a] += r + 1e-9;
        }
        assert!(cholesky(&mut h, k), "singular design");
        solve(&h, k, &mut g);
        let step = g.iter().fold(0.0f64, |m, v| m.max(v.abs()));
        let damp = if step > 2.0 { 2.0 / step } else { 1.0 };
        b.iter_mut().zip(&g).for_each(|(b, g)| *b += damp * g);
        if step < 1e-8 {
            break;
        }
    }
    b
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::util::Rng;
    #[test]
    fn recovers_known_coefficients() {
        let mut r = Rng::new(2);
        let n = 40_000;
        let x: Vec<f64> = (0..n).flat_map(|_| [1.0, r.normal()]).collect();
        let y: Vec<f64> = x.chunks(2).map(|v| r.poisson((0.3 + 0.4 * v[1]).exp()) as f64).collect();
        let b = fit(Link::Log, &x, 2, &y, &vec![0.0; n], &vec![1.0; n], 0.0);
        assert!((b[0] - 0.3).abs() < 0.02 && (b[1] - 0.4).abs() < 0.02, "{b:?}");
        let y: Vec<f64> = x.chunks(2).map(|v| (r.f() < 1.0 / (1.0 + (1.0 - 0.5 * v[1]).exp())) as u8 as f64).collect();
        let b = fit(Link::Logit, &x, 2, &y, &vec![0.0; n], &vec![1.0; n], 0.0);
        assert!((b[0] + 1.0).abs() < 0.05 && (b[1] - 0.5).abs() < 0.05, "{b:?}");
    }
}
