//! Scores for forecasts, and a paired bootstrap for the difference between two.
use crate::util::Rng;

/// Walks through candidates in order. Each meets the current champion on both
/// divisions pooled and replaces it only when the whole interval is below zero.
pub struct Ladder {
    pub champion: (String, Vec<Judged>),
    pub rejected_in_a_row: usize,
    pub log: Vec<String>,
}
impl Ladder {
    pub fn new(name: &str, v: Vec<Judged>) -> Self {
        Ladder { champion: (name.into(), v), rejected_in_a_row: 0, log: vec![] }
    }
    pub fn challenge(&mut self, name: &str, v: Vec<Judged>) -> bool {
        let (d, lo, hi) = paired(&self.champion.1, &v, Judged::log_loss);
        let (e, elo, ehi) = paired(&self.champion.1, &v, Judged::exact_loss);
        let kept = hi < 0.0;
        let row = format!("| {name} | {} | {d:+.5} [{lo:+.5}, {hi:+.5}] | {e:+.5} [{elo:+.5}, {ehi:+.5}] | {} |", self.champion.0, if kept { "kept" } else { "rejected" });
        println!("{row}");
        self.log.push(row);
        if kept {
            self.champion = (name.into(), v);
            self.rejected_in_a_row = 0;
        } else {
            self.rejected_in_a_row += 1;
        }
        kept
    }
}

/// One judged forecast.
#[derive(Clone, Copy, Debug)]
pub struct Judged {
    pub p: [f64; 3],
    pub exact: f64,
    pub result: usize,
    /// Matches in the same league week move together, so they are resampled together.
    pub block: u32,
}
impl Judged {
    pub fn log_loss(&self) -> f64 {
        -self.p[self.result].max(1e-12).ln()
    }
    pub fn exact_loss(&self) -> f64 {
        -self.exact.max(1e-12).ln()
    }
    pub fn rps(&self) -> f64 {
        let hit = |k| (self.result == k) as u8 as f64;
        let c1 = self.p[0] - hit(0);
        let c2 = c1 + self.p[1] - hit(1);
        (c1 * c1 + c2 * c2) / 2.0
    }
    pub fn brier(&self) -> f64 {
        (0..3).map(|k| (self.p[k] - (self.result == k) as u8 as f64).powi(2)).sum()
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Summary {
    pub n: usize,
    pub log_loss: f64,
    pub rps: f64,
    pub brier: f64,
    pub exact: f64,
    pub calibration: f64,
}

pub fn summary(v: &[Judged]) -> Summary {
    let m = |f: fn(&Judged) -> f64| v.iter().map(f).sum::<f64>() / v.len() as f64;
    Summary { n: v.len(), log_loss: m(Judged::log_loss), rps: m(Judged::rps), brier: m(Judged::brier), exact: m(Judged::exact_loss), calibration: calibration(v) }
}

/// Mean gap between stated and observed frequency over 15 equal-count bins.
pub fn calibration(v: &[Judged]) -> f64 {
    let mut x: Vec<(f64, f64)> = v.iter().flat_map(|j| (0..3).map(|k| (j.p[k], (j.result == k) as u8 as f64))).collect();
    x.sort_by(|a, b| a.0.total_cmp(&b.0));
    let size = x.len().div_ceil(15).max(1);
    x.chunks(size).map(|c| (c.iter().map(|y| y.0 - y.1).sum::<f64>()).abs()).sum::<f64>() / x.len() as f64
}

/// Mean and 95% interval of `loss(b) - loss(a)`; below zero means b is better.
pub fn paired(a: &[Judged], b: &[Judged], loss: fn(&Judged) -> f64) -> (f64, f64, f64) {
    assert_eq!(a.len(), b.len());
    let mut blocks: std::collections::BTreeMap<u32, (f64, f64)> = Default::default();
    for (x, y) in a.iter().zip(b) {
        assert_eq!((x.block, x.result), (y.block, y.result));
        let e = blocks.entry(x.block).or_default();
        e.0 += loss(y) - loss(x);
        e.1 += 1.0;
    }
    let blocks: Vec<(f64, f64)> = blocks.into_values().collect();
    let mut r = Rng::new(7);
    let mut draws: Vec<f64> = (0..4000)
        .map(|_| {
            let (mut s, mut n) = (0.0, 0.0);
            for _ in 0..blocks.len() {
                let b = blocks[r.below(blocks.len())];
                s += b.0;
                n += b.1;
            }
            s / n
        })
        .collect();
    draws.sort_by(f64::total_cmp);
    let n: f64 = blocks.iter().map(|b| b.1).sum();
    (blocks.iter().map(|b| b.0).sum::<f64>() / n, draws[100], draws[3899])
}
