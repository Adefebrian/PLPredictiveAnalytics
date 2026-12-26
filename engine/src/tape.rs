// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! A small tape for gradients of matrix sums, enough for the tiny networks of round three.
//! Weights live in one flat list; every step is recorded and played back once.
use crate::util::Rng;

#[derive(Clone, Copy)]
enum Op { Fixed, Weight(usize), Mat(usize, usize), Add(usize, usize), Tanh(usize), Soft(usize), Cat(usize, usize), Scale(usize, f32), Turn(usize) }
struct Node { op: Op, rows: usize, cols: usize, v: Vec<f32>, g: Vec<f32> }
#[derive(Default)]
pub struct Tape { nodes: Vec<Node> }

impl Tape {
    fn push(&mut self, op: Op, rows: usize, cols: usize, v: Vec<f32>) -> usize {
        debug_assert_eq!(v.len(), rows * cols);
        self.nodes.push(Node { op, rows, cols, g: vec![0.0; v.len()], v });
        self.nodes.len() - 1
    }
    pub fn clear(&mut self) { self.nodes.clear() }
    pub fn fixed(&mut self, rows: usize, cols: usize, v: Vec<f32>) -> usize { self.push(Op::Fixed, rows, cols, v) }
    /// A block of the weights, starting at `at`.
    pub fn weight(&mut self, w: &[f32], at: usize, rows: usize, cols: usize) -> usize { self.push(Op::Weight(at), rows, cols, w[at..at + rows * cols].to_vec()) }
    pub fn mat(&mut self, a: usize, b: usize) -> usize {
        let (x, y) = (&self.nodes[a], &self.nodes[b]);
        assert_eq!(x.cols, y.rows);
        let (n, k, m) = (x.rows, x.cols, y.cols);
        let mut v = vec![0.0; n * m];
        for i in 0..n { for j in 0..k {
            let s = x.v[i * k + j];
            if s != 0.0 { v[i * m..(i + 1) * m].iter_mut().zip(&y.v[j * m..(j + 1) * m]).for_each(|(o, q)| *o += s * q) }
        } }
        self.push(Op::Mat(a, b), n, m, v)
    }
    /// Sum; a single row of `b` is added to every row of `a`.
    pub fn add(&mut self, a: usize, b: usize) -> usize {
        let (x, y) = (&self.nodes[a], &self.nodes[b]);
        assert!(x.cols == y.cols && (x.rows == y.rows || y.rows == 1));
        let v = x.v.iter().enumerate().map(|(i, p)| p + y.v[i % y.v.len()]).collect();
        let (r, c) = (x.rows, x.cols);
        self.push(Op::Add(a, b), r, c, v)
    }
    pub fn tanh(&mut self, a: usize) -> usize {
        let x = &self.nodes[a];
        let (v, r, c) = (x.v.iter().map(|p| p.tanh()).collect(), x.rows, x.cols);
        self.push(Op::Tanh(a), r, c, v)
    }
    /// Each row turned into shares that add up to 1.
    pub fn soft(&mut self, a: usize) -> usize {
        let x = &self.nodes[a];
        let (r, c) = (x.rows, x.cols);
        let v = x.v.chunks(c).flat_map(|row| { let top = row.iter().copied().fold(f32::MIN, f32::max); let e: Vec<f32> = row.iter().map(|p| (p - top).exp()).collect(); let s: f32 = e.iter().sum(); e.into_iter().map(move |p| p / s) }).collect();
        self.push(Op::Soft(a), r, c, v)
    }
    /// Side by side.
    pub fn cat(&mut self, a: usize, b: usize) -> usize {
        let (x, y) = (&self.nodes[a], &self.nodes[b]);
        assert_eq!(x.rows, y.rows);
        let v = x.v.chunks(x.cols).zip(y.v.chunks(y.cols)).flat_map(|(p, q)| p.iter().chain(q).copied()).collect();
        let (r, c) = (x.rows, x.cols + y.cols);
        self.push(Op::Cat(a, b), r, c, v)
    }
    pub fn scale(&mut self, a: usize, k: f32) -> usize {
        let x = &self.nodes[a];
        let (v, r, c) = (x.v.iter().map(|p| p * k).collect(), x.rows, x.cols);
        self.push(Op::Scale(a, k), r, c, v)
    }
    /// Rows become columns.
    pub fn turn(&mut self, a: usize) -> usize {
        let x = &self.nodes[a];
        let (r, c) = (x.rows, x.cols);
        let v = (0..r * c).map(|i| x.v[(i % r) * c + i / r]).collect();
        self.push(Op::Turn(a), c, r, v)
    }
    pub fn at(&self, a: usize) -> f32 { self.nodes[a].v[0] }
    /// Adds the slope of the loss at single number `a` to everything that made it.
    pub fn seed(&mut self, a: usize, d: f32) { self.nodes[a].g[0] += d }
    pub fn back(&mut self, grad: &mut [f32]) {
        for i in (0..self.nodes.len()).rev() {
            let (before, rest) = self.nodes.split_at_mut(i);
            let n = &rest[0];
            match n.op {
                Op::Fixed => {}
                Op::Weight(at) => grad[at..at + n.g.len()].iter_mut().zip(&n.g).for_each(|(o, g)| *o += g),
                Op::Mat(a, b) => {
                    let (k, m) = (before[a].cols, n.cols);
                    for r in 0..n.rows { for j in 0..k {
                        let row = &n.g[r * m..(r + 1) * m];
                        let s: f32 = row.iter().zip(&before[b].v[j * m..(j + 1) * m]).map(|(p, q)| p * q).sum();
                        before[a].g[r * k + j] += s;
                        let x = before[a].v[r * k + j];
                        if x != 0.0 { before[b].g[j * m..(j + 1) * m].iter_mut().zip(row).for_each(|(o, p)| *o += x * p) }
                    } }
                }
                Op::Add(a, b) => {
                    before[a].g.iter_mut().zip(&n.g).for_each(|(o, g)| *o += g);
                    let l = before[b].g.len();
                    n.g.iter().enumerate().for_each(|(i, g)| before[b].g[i % l] += g);
                }
                Op::Tanh(a) => before[a].g.iter_mut().zip(n.g.iter().zip(&n.v)).for_each(|(o, (g, v))| *o += g * (1.0 - v * v)),
                Op::Soft(a) => for (o, (g, v)) in before[a].g.chunks_mut(n.cols).zip(n.g.chunks(n.cols).zip(n.v.chunks(n.cols))) {
                    let s: f32 = g.iter().zip(v).map(|(p, q)| p * q).sum();
                    o.iter_mut().zip(g.iter().zip(v)).for_each(|(o, (g, v))| *o += v * (g - s));
                },
                Op::Cat(a, b) => {
                    let (p, q) = (before[a].cols, before[b].cols);
                    for r in 0..n.rows {
                        let row = &n.g[r * (p + q)..(r + 1) * (p + q)];
                        before[a].g[r * p..(r + 1) * p].iter_mut().zip(&row[..p]).for_each(|(o, g)| *o += g);
                        before[b].g[r * q..(r + 1) * q].iter_mut().zip(&row[p..]).for_each(|(o, g)| *o += g);
                    }
                }
                Op::Turn(a) => { let (r, c) = (before[a].rows, before[a].cols); n.g.iter().enumerate().for_each(|(i, g)| before[a].g[(i % r) * c + i / r] += g) }
                Op::Scale(a, k) => before[a].g.iter_mut().zip(&n.g).for_each(|(o, g)| *o += g * k),
            }
        }
    }
}

/// One match for a network that corrects two log scoring rates.
pub struct Goal { pub offset: [f64; 2], pub goals: [f64; 2], pub weight: f64 }
/// A network: how many weights, how many of the last ones start at zero, and how it reads a sample.
pub trait Reader: Sync {
    type Sample: Sync;
    fn size(&self) -> (usize, usize);
    fn read(&self, t: &mut Tape, w: &[f32], s: &Self::Sample) -> [usize; 2];
}
/// Poisson loss with v2's rate as the starting point; the last weights start at zero, so an untrained
/// network changes nothing.
pub fn train<R: Reader>(net: &R, data: &[(&R::Sample, Goal)], epochs: usize, seed: u64) -> Vec<f32> {
    const BATCH: usize = 64;
    const RATE: f32 = 1.5e-3;
    const DECAY: f32 = 3e-2;
    let mut r = Rng::new(seed);
    let (n, zero) = net.size();
    let mut w: Vec<f32> = (0..n).map(|i| if i + zero >= n { 0.0 } else { (r.normal() * 0.2) as f32 }).collect();
    let (mut m1, mut m2) = (vec![0.0f32; n], vec![0.0f32; n]);
    let mut order: Vec<usize> = (0..data.len()).collect();
    let total = epochs * data.len().div_ceil(BATCH);
    let (mut t, mut tape) = (0, Tape::default());
    for _ in 0..epochs {
        r.shuffle(&mut order);
        for b in order.chunks(BATCH) {
            let mut g = vec![0.0f32; n];
            for i in b {
                let (s, y) = &data[*i];
                tape.clear();
                let o = net.read(&mut tape, &w, s);
                for k in 0..2 { let e = (y.offset[k] + tape.at(o[k]) as f64).exp(); tape.seed(o[k], (y.weight * (e - y.goals[k])) as f32) }
                tape.back(&mut g);
            }
            t += 1;
            let rate = RATE * (1.0 - t as f32 / (total + 1) as f32);
            let (c1, c2) = (1.0 - 0.9f32.powi(t), 1.0 - 0.999f32.powi(t));
            for i in 0..n {
                let gi = g[i] / b.len() as f32;
                m1[i] = 0.9 * m1[i] + 0.1 * gi;
                m2[i] = 0.999 * m2[i] + 0.001 * gi * gi;
                w[i] -= rate * (m1[i] / c1 / ((m2[i] / c2).sqrt() + 1e-6) + DECAY * w[i]);
            }
        }
    }
    w
}
pub fn say<R: Reader>(net: &R, w: &[f32], s: &R::Sample) -> [f64; 2] {
    let mut t = Tape::default();
    let o = net.read(&mut t, w, s);
    o.map(|x| t.at(x) as f64)
}

/// Compares the played-back slopes with small steps in each weight.
#[cfg(test)]
pub fn check<R: Reader>(net: &R, s: &R::Sample) {
    let mut r = Rng::new(3);
    let w: Vec<f32> = (0..net.size().0).map(|_| (r.normal() * 0.3) as f32).collect();
    let loss = |w: &[f32]| { let o = say(net, w, s); 0.7 * o[0] - 1.3 * o[1] };
    let mut t = Tape::default();
    let o = net.read(&mut t, &w, s);
    t.seed(o[0], 0.7);
    t.seed(o[1], -1.3);
    let mut g = vec![0.0; w.len()];
    t.back(&mut g);
    let mut big = 0;
    for i in (0..w.len()).step_by(11) {
        let (mut up, mut down) = (w.clone(), w.clone());
        up[i] += 4e-3;
        down[i] -= 4e-3;
        let num = (loss(&up) - loss(&down)) / 8e-3;
        big += (num.abs() > 1e-3) as usize;
        assert!((num - g[i] as f64).abs() < 0.02 * (1.0 + num.abs()), "weight {i}: {num} against {}", g[i]);
    }
    assert!(big > 10, "nearly every slope is zero");
}
