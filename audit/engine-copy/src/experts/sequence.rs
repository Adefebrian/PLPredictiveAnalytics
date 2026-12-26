//! A small recurrent network that reads each club's last matches in order and
//! corrects another model's scoring rates. Trained as several independent copies
//! whose average is the forecast and whose spread is a sign of doubt.
use crate::util::Rng;

pub const STEPS: usize = 12;
pub const IN: usize = 11;
const H: usize = 16;
const M: usize = 16;

/// Most recent match last; `None` where history is shorter.
pub type History = Vec<[f32; IN]>;

pub struct Sample {
    pub seq: [History; 2],
    /// Context of home then away, standardised, missing as 0.
    pub ctx: [Vec<f32>; 2],
    pub offset: [f64; 2],
    pub goals: [f64; 2],
    pub weight: f64,
}

/// Weights: GRU gates z, r, candidate (H x (IN + H + 1) each), then the head.
#[derive(Clone)]
pub struct Net {
    w: Vec<f32>,
    c: usize,
}

const G: usize = H * (IN + H + 1);

struct Step {
    x: [f32; IN],
    h0: [f32; H],
    z: [f32; H],
    r: [f32; H],
    n: [f32; H],
}

fn sigmoid(x: f32) -> f32 {
    1.0 / (1.0 + (-x).exp())
}

#[inline]
fn gate(w: &[f32], x: &[f32; IN], h: &[f32; H]) -> [f32; H] {
    let mut o = [0.0; H];
    for (o, row) in o.iter_mut().zip(w.chunks_exact(IN + H + 1)) {
        let a: f32 = row[..IN].iter().zip(x).map(|(a, b)| a * b).sum();
        let b: f32 = row[IN..IN + H].iter().zip(h).map(|(a, b)| a * b).sum();
        *o = a + b + row[IN + H];
    }
    o
}
#[inline]
fn gate_back(g: &mut [f32], w: &[f32], x: &[f32; IN], h: &[f32; H], d: &[f32; H], dh: &mut [f32; H]) {
    for ((gr, wr), d) in g.chunks_exact_mut(IN + H + 1).zip(w.chunks_exact(IN + H + 1)).zip(d) {
        for (a, b) in gr[..IN].iter_mut().zip(x) {
            *a += d * b;
        }
        for (a, b) in gr[IN..IN + H].iter_mut().zip(h) {
            *a += d * b;
        }
        gr[IN + H] += d;
        for (a, b) in dh.iter_mut().zip(&wr[IN..IN + H]) {
            *a += d * b;
        }
    }
}

impl Net {
    fn head(&self) -> usize {
        2 * H + 2 * self.c + 1
    }
    pub fn new(c: usize, r: &mut Rng) -> Net {
        let size = 3 * G + M * (2 * H + 2 * c + 2) + M + 1;
        let mut w: Vec<f32> = (0..size).map(|_| (r.normal() * 0.12) as f32).collect();
        // The output starts at zero, so an untrained network changes nothing.
        for v in &mut w[size - M - 1..] {
            *v = 0.0;
        }
        Net { w, c }
    }
    fn encode(&self, seq: &History, tape: &mut Vec<Step>) -> [f32; H] {
        let mut h = [0.0; H];
        for x in seq {
            let z = gate(&self.w[..G], x, &h).map(sigmoid);
            let r = gate(&self.w[G..2 * G], x, &h).map(sigmoid);
            let mut rh = h;
            for i in 0..H {
                rh[i] *= r[i];
            }
            let n = gate(&self.w[2 * G..3 * G], x, &rh).map(f32::tanh);
            tape.push(Step { x: *x, h0: h, z, r, n });
            for i in 0..H {
                h[i] = (1.0 - z[i]) * h[i] + z[i] * n[i];
            }
        }
        h
    }
    fn encode_back(&self, g: &mut [f32], tape: &[Step], mut dh: [f32; H]) {
        for s in tape.iter().rev() {
            let (mut dz, mut dn, mut d0) = ([0.0; H], [0.0; H], [0.0; H]);
            for i in 0..H {
                dz[i] = dh[i] * (s.n[i] - s.h0[i]) * s.z[i] * (1.0 - s.z[i]);
                dn[i] = dh[i] * s.z[i] * (1.0 - s.n[i] * s.n[i]);
                d0[i] = dh[i] * (1.0 - s.z[i]);
            }
            let mut rh = s.h0;
            for i in 0..H {
                rh[i] *= s.r[i];
            }
            let mut drh = [0.0; H];
            gate_back(&mut g[2 * G..3 * G], &self.w[2 * G..3 * G], &s.x, &rh, &dn, &mut drh);
            let mut dr = [0.0; H];
            for i in 0..H {
                dr[i] = drh[i] * s.h0[i] * s.r[i] * (1.0 - s.r[i]);
                d0[i] += drh[i] * s.r[i];
            }
            gate_back(&mut g[..G], &self.w[..G], &s.x, &s.h0, &dz, &mut d0);
            gate_back(&mut g[G..2 * G], &self.w[G..2 * G], &s.x, &s.h0, &dr, &mut d0);
            dh = d0;
        }
    }
    fn head_input(&self, own: &[f32; H], opp: &[f32; H], s: &Sample, side: usize) -> Vec<f32> {
        let mut v = Vec::with_capacity(self.head());
        v.extend_from_slice(own);
        v.extend_from_slice(opp);
        v.extend_from_slice(&s.ctx[side]);
        v.extend_from_slice(&s.ctx[1 - side]);
        v.push(1.0 - side as f32);
        v
    }
    fn out(&self, v: &[f32]) -> (f32, [f32; M]) {
        let k = v.len();
        let (w1, w2) = self.w[3 * G..].split_at(M * (k + 1));
        let mut m = [0.0; M];
        for (m, row) in m.iter_mut().zip(w1.chunks_exact(k + 1)) {
            *m = (row[..k].iter().zip(v).map(|(a, b)| a * b).sum::<f32>() + row[k]).tanh();
        }
        (w2[..M].iter().zip(&m).map(|(a, b)| a * b).sum::<f32>() + w2[M], m)
    }
    pub fn predict(&self, s: &Sample) -> [f64; 2] {
        let mut t = Vec::with_capacity(STEPS);
        let h = [0, 1].map(|i| {
            t.clear();
            self.encode(&s.seq[i], &mut t)
        });
        [0, 1].map(|i| self.out(&self.head_input(&h[i], &h[1 - i], s, i)).0 as f64)
    }
    /// Poisson loss of one match and its gradient.
    fn learn(&self, s: &Sample, g: &mut [f32]) -> f64 {
        let mut tapes = [Vec::with_capacity(STEPS), Vec::with_capacity(STEPS)];
        let h = [self.encode(&s.seq[0], &mut tapes[0]), self.encode(&s.seq[1], &mut tapes[1])];
        let mut dh = [[0.0f32; H]; 2];
        let mut loss = 0.0;
        for side in 0..2 {
            let v = self.head_input(&h[side], &h[1 - side], s, side);
            let (o, m) = self.out(&v);
            let eta = s.offset[side] + o as f64;
            loss += s.weight * (eta.exp() - s.goals[side] * eta);
            let d = (s.weight * (eta.exp() - s.goals[side])) as f32;
            let k = v.len();
            let base = 3 * G + M * (k + 1);
            for i in 0..M {
                g[base + i] += d * m[i];
                let di = d * self.w[base + i] * (1.0 - m[i] * m[i]);
                let row = 3 * G + i * (k + 1);
                for (a, b) in g[row..row + k].iter_mut().zip(&v) {
                    *a += di * b;
                }
                g[row + k] += di;
                for j in 0..H {
                    dh[side][j] += di * self.w[row + j];
                    dh[1 - side][j] += di * self.w[row + H + j];
                }
            }
            g[base + M] += d;
        }
        for i in 0..2 {
            self.encode_back(g, &tapes[i], dh[i]);
        }
        loss
    }
    pub fn train(&mut self, data: &[&Sample], epochs: usize, lr: f32, decay: f32, r: &mut Rng) {
        let n = self.w.len();
        let (mut m1, mut m2) = (vec![0.0f32; n], vec![0.0f32; n]);
        let mut order: Vec<usize> = (0..data.len()).collect();
        const BATCH: usize = 64;
        let total = epochs * data.len().div_ceil(BATCH);
        let mut t = 0;
        for _ in 0..epochs {
            r.shuffle(&mut order);
            for b in order.chunks(BATCH) {
                let mut g = vec![0.0f32; n];
                for i in b {
                    self.learn(data[*i], &mut g);
                }
                t += 1;
                let rate = lr * (1.0 - t as f32 / (total + 1) as f32);
                let (c1, c2) = (1.0 - 0.9f32.powi(t as i32), 1.0 - 0.999f32.powi(t as i32));
                for i in 0..n {
                    let gi = g[i] / b.len() as f32;
                    m1[i] = 0.9 * m1[i] + 0.1 * gi;
                    m2[i] = 0.999 * m2[i] + 0.001 * gi * gi;
                    self.w[i] -= rate * (m1[i] / c1 / ((m2[i] / c2).sqrt() + 1e-6) + decay * self.w[i]);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn gradient_matches_finite_differences() {
        let mut r = Rng::new(5);
        let mut net = Net::new(3, &mut r);
        for v in net.w.iter_mut() {
            *v = (r.normal() * 0.3) as f32;
        }
        let mut seq = || (0..5).map(|_| std::array::from_fn(|_| r.normal() as f32)).collect::<History>();
        let s = Sample { seq: [seq(), seq()], ctx: [vec![0.3, -1.0, 0.2], vec![0.0, 0.5, 1.0]], offset: [0.2, -0.1], goals: [2.0, 0.0], weight: 1.0 };
        let mut g = vec![0.0; net.w.len()];
        net.learn(&s, &mut g);
        let mut junk = vec![0.0; net.w.len()];
        for i in (0..net.w.len()).step_by(37) {
            let e = 3e-3;
            let mut up = net.clone();
            up.w[i] += e;
            let mut down = net.clone();
            down.w[i] -= e;
            let num = ((up.learn(&s, &mut junk) - down.learn(&s, &mut junk)) / (2.0 * e as f64)) as f32;
            assert!((num - g[i]).abs() < 2e-2 * (1.0 + g[i].abs()), "weight {i}: {num} v {}", g[i]);
        }
    }
}
