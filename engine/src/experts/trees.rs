//! Boosted regression trees with a Poisson loss, starting from another model's
//! rate, so they only learn what context adds. Histogram splits; missing values
//! follow whichever branch fits better.
use crate::util::Rng;

#[derive(Clone, Copy, Debug)]
pub struct Config {
    pub trees: usize,
    pub depth: usize,
    pub rate: f64,
    pub min_leaf: f64,
    pub ridge: f64,
    pub row_share: f64,
    pub column_share: f64,
}
impl Default for Config {
    fn default() -> Self {
        Config { trees: 150, depth: 3, rate: 0.03, min_leaf: 300.0, ridge: 60.0, row_share: 0.6, column_share: 0.5 }
    }
}

const BINS: usize = 48;
const MISSING: u8 = BINS as u8;

#[derive(Clone, Copy)]
struct Node {
    feature: u16,
    cut: f32,
    missing_left: bool,
    /// Children at 2i+1 and 2i+2; a leaf when `feature` is u16::MAX.
    value: f64,
}
const LEAF: Node = Node { feature: u16::MAX, cut: 0.0, missing_left: true, value: 0.0 };

pub struct Trees {
    trees: Vec<Vec<Node>>,
    pub gain: Vec<f64>,
}

fn bins(x: &[Vec<f32>], f: usize) -> Vec<f32> {
    let mut v: Vec<f32> = x.iter().map(|r| r[f]).filter(|v| !v.is_nan()).collect();
    v.sort_by(f32::total_cmp);
    if v.is_empty() {
        return vec![];
    }
    let mut cuts: Vec<f32> = (1..BINS).map(|i| v[i * (v.len() - 1) / BINS]).collect();
    cuts.dedup();
    cuts
}

impl Trees {
    pub fn fit(c: &Config, x: &[Vec<f32>], y: &[f64], offset: &[f64], w: &[f64], seed: u64) -> Trees {
        let (n, k) = (x.len(), x[0].len());
        let cuts: Vec<Vec<f32>> = (0..k).map(|f| bins(x, f)).collect();
        let binned: Vec<Vec<u8>> = (0..k)
            .map(|f| x.iter().map(|r| if r[f].is_nan() { MISSING } else { cuts[f].partition_point(|c| *c < r[f]) as u8 }).collect())
            .collect();
        let mut eta = offset.to_vec();
        let mut rng = Rng::new(seed);
        let mut out = Trees { trees: vec![], gain: vec![0.0; k] };
        for _ in 0..c.trees {
            let grad: Vec<f64> = (0..n).map(|i| w[i] * (y[i] - eta[i].exp())).collect();
            let hess: Vec<f64> = (0..n).map(|i| w[i] * eta[i].exp()).collect();
            let mut at: Vec<u16> = (0..n).map(|_| if rng.f() < c.row_share { 0 } else { u16::MAX }).collect();
            let columns: Vec<usize> = (0..k).filter(|_| rng.f() < c.column_share).collect();
            let mut tree = vec![LEAF; (1 << (c.depth + 1)) - 1];
            for level in 0..c.depth {
                let first = (1usize << level) - 1;
                let width = 1usize << level;
                let mut best = vec![(1e-9, 0usize, 0usize, true); width];
                let mut total = vec![(0.0, 0.0); width];
                for i in 0..n {
                    if at[i] != u16::MAX && at[i] as usize >= first {
                        let t = &mut total[at[i] as usize - first];
                        t.0 += grad[i];
                        t.1 += hess[i];
                    }
                }
                let score = |g: f64, h: f64| g * g / (h + c.ridge);
                for &f in &columns {
                    let mut hist = vec![(0.0, 0.0); width * (BINS + 1)];
                    for i in 0..n {
                        if at[i] != u16::MAX && at[i] as usize >= first {
                            let e = &mut hist[(at[i] as usize - first) * (BINS + 1) + binned[f][i] as usize];
                            e.0 += grad[i];
                            e.1 += hess[i];
                        }
                    }
                    for node in 0..width {
                        let h = &hist[node * (BINS + 1)..(node + 1) * (BINS + 1)];
                        let (tg, th) = total[node];
                        let miss = h[BINS];
                        let (mut g, mut s) = (0.0, 0.0);
                        for b in 0..cuts[f].len() {
                            g += h[b].0;
                            s += h[b].1;
                            for left in [true, false] {
                                let (lg, lh) = if left { (g + miss.0, s + miss.1) } else { (g, s) };
                                if lh < c.min_leaf || th - lh < c.min_leaf {
                                    continue;
                                }
                                let gain = score(lg, lh) + score(tg - lg, th - lh) - score(tg, th);
                                if gain > best[node].0 {
                                    best[node] = (gain, f, b, left);
                                }
                            }
                        }
                    }
                }
                for node in 0..width {
                    let (gain, f, b, left) = best[node];
                    if gain > 1e-6 {
                        tree[first + node] = Node { feature: f as u16, cut: cuts[f][b], missing_left: left, value: 0.0 };
                        out.gain[f] += gain;
                    }
                }
                for i in 0..n {
                    if at[i] == u16::MAX || (at[i] as usize) < first {
                        continue;
                    }
                    let q = at[i] as usize;
                    let t = &tree[q];
                    if t.feature != u16::MAX {
                        at[i] = (2 * q + if goes_left(t, x[i][t.feature as usize]) { 1 } else { 2 }) as u16;
                    }
                }
            }
            let mut sums = vec![(0.0, 0.0); tree.len()];
            for i in 0..n {
                if at[i] != u16::MAX {
                    sums[at[i] as usize].0 += grad[i];
                    sums[at[i] as usize].1 += hess[i];
                }
            }
            for (t, (g, h)) in tree.iter_mut().zip(&sums) {
                if t.feature == u16::MAX {
                    t.value = c.rate * g / (h + c.ridge);
                }
            }
            for i in 0..n {
                eta[i] += walk(&tree, &x[i]);
            }
            out.trees.push(tree);
        }
        out
    }
    pub fn predict(&self, x: &[f32]) -> f64 {
        self.trees.iter().map(|t| walk(t, x)).sum()
    }
}

fn goes_left(t: &Node, v: f32) -> bool {
    if v.is_nan() { t.missing_left } else { v <= t.cut }
}
fn walk(tree: &[Node], x: &[f32]) -> f64 {
    let mut i = 0;
    while tree[i].feature != u16::MAX {
        i = 2 * i + if goes_left(&tree[i], x[tree[i].feature as usize]) { 1 } else { 2 };
    }
    tree[i].value
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn learns_a_step_and_handles_missing_values() {
        let mut r = Rng::new(3);
        let x: Vec<Vec<f32>> = (0..20_000).map(|_| vec![if r.f() < 0.2 { f32::NAN } else { r.f() as f32 }, r.f() as f32]).collect();
        let y: Vec<f64> = x.iter().map(|v| r.poisson(if v[0].is_nan() { 1.0 } else if v[0] > 0.5 { 2.0 } else { 0.7 }) as f64).collect();
        let c = Config { trees: 300, rate: 0.1, ..Default::default() };
        let t = Trees::fit(&c, &x, &y, &vec![0.0; y.len()], &vec![1.0; y.len()], 1);
        for (v, want) in [(0.9, 2.0f64), (0.1, 0.7), (f32::NAN, 1.0)] {
            let got = t.predict(&[v, 0.5]).exp();
            assert!((got / want - 1.0).abs() < 0.08, "{v}: {got} v {want}");
        }
    }
}
