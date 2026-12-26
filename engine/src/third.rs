// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! Round three's other candidates: attention over a club's last matches with the time between them,
//! memory speed that depends on the situation, a stack of whatever helps, and two calibrations.
//! The plan and its stopping rules: docs/model/candidates.md.
use crate::lab::{Lab, Tried};
use crate::layers::{self, Rates};
use crate::metrics::Judged;
use crate::nodes::{self, Nodes};
use crate::tape::{Reader, Tape};
use crate::util::HashMap;
use rayon::prelude::*;

const LAST: usize = 16;
const T: usize = 9;
/// Units of one head.
const K: usize = 8;
const C: usize = 16;
const HEAD: usize = 4 * K + 3;
pub struct Attention;
/// Last matches of both clubs, how long ago each was, and v2's rates.
pub struct Past { seen: [Vec<f32>; 2], gap: [Vec<f32>; 2], rates: [f32; 2] }
impl Reader for Attention {
    type Sample = Past;
    fn size(&self) -> (usize, usize) { (2 * ((T + 1) * 2 * K + 4 * K + 1) + (HEAD + 1) * C + C + 1, C + 1) }
    fn read(&self, t: &mut Tape, w: &[f32], p: &Past) -> [usize; 2] {
        let mut at = 0;
        let mut next = |t: &mut Tape, r: usize, c: usize| { let x = t.weight(w, at, r, c); at += r * c; x };
        // Per head: keys, values, the question asked by the match at hand, and how fast time fades.
        let heads = [0, 1].map(|_| (next(t, T, K), next(t, 1, K), next(t, T, K), next(t, 1, K), next(t, 3, K), next(t, 1, K), next(t, 1, 1)));
        let (h1, c1, h2, c2) = (next(t, HEAD, C), next(t, 1, C), next(t, C, 1), next(t, 1, 1));
        let ask = [0, 1].map(|s: usize| t.fixed(1, 3, vec![p.rates[s], p.rates[1 - s], (s == 0) as u8 as f32]));
        let side = [0, 1].map(|s: usize| {
            let n = p.gap[s].len();
            if n == 0 { return t.fixed(1, 2 * K, vec![0.0; 2 * K]) }
            let x = t.fixed(n, T, p.seen[s].clone());
            let gap = t.fixed(1, n, p.gap[s].iter().map(|g| -g).collect());
            let one = heads.map(|(wk, bk, wv, bv, wq, bq, fade)| {
                let k = t.mat(x, wk);
                let k = t.add(k, bk);
                let k = t.turn(k);
                let q = t.mat(ask[s], wq);
                let q = t.add(q, bq);
                let score = t.mat(q, k);
                let score = t.scale(score, 1.0 / (K as f32).sqrt());
                let old = t.mat(fade, gap);
                let score = t.add(score, old);
                let share = t.soft(score);
                let v = t.mat(x, wv);
                let v = t.add(v, bv);
                let v = t.tanh(v);
                t.mat(share, v)
            });
            t.cat(one[0], one[1])
        });
        [0, 1].map(|s: usize| {
            let x = t.cat(side[s], side[1 - s]);
            let x = t.cat(x, ask[s]);
            let x = t.mat(x, h1);
            let x = t.add(x, c1);
            let x = t.tanh(x);
            let x = t.mat(x, h2);
            t.add(x, c2)
        })
    }
}
/// Matches of each club before the day of the match, newest last.
pub fn pasts(lab: &Lab, base: &Rates) -> Vec<Option<Past>> {
    let mut clubs: HashMap<(usize, u16), Vec<(i32, u16, [f32; T - 1])>> = HashMap::default();
    let made: Vec<_> = lab.lands.iter().map(|l| crate::stack::made(&l.d)).collect();
    for (i, k) in lab.keys.iter().enumerate() {
        let (s, f) = (lab.slate(k), lab.slate(k).f);
        let (g, l) = ([s.score.0 as f32, s.score.1 as f32], base[i].map(|r| r.exp() as f32));
        let q = made[k.land].get(&(f.season, f.comp, f.home, f.away)).copied();
        for (a, c) in [(0, f.home), (1, f.away)] {
            let b = 1 - a;
            let shots = q.map_or([0.0; 2], |q| [q[a] - l[a], q[b] - l[b]]);
            clubs.entry((k.land, c)).or_default().push((f.date, f.season, [(a == 0) as u8 as f32, g[a] - l[a], g[b] - l[b], shots[0], shots[1], q.is_some() as u8 as f32, base[i][a] as f32, base[i][b] as f32]));
        }
    }
    clubs.values_mut().for_each(|v| v.sort_by_key(|x| x.0));
    lab.keys.par_iter().enumerate().map(|(i, k)| {
        let f = lab.slate(k).f;
        let of = |c: u16| {
            let v = &clubs[&(k.land, c)];
            let v = &v[..v.partition_point(|x| x.0 < f.date)];
            let v = &v[v.len().saturating_sub(LAST)..];
            (v.iter().flat_map(|x| x.2.into_iter().chain([(x.1 == f.season) as u8 as f32])).collect::<Vec<f32>>(), v.iter().map(|x| ((f.date - x.0) as f32 / 60.0).min(6.0)).collect::<Vec<f32>>())
        };
        let (h, a) = (of(f.home), of(f.away));
        Some(Past { seen: [h.0, a.0], gap: [h.1, a.1], rates: base[i].map(|x| x as f32) })
    }).collect()
}

/// Fast memory against slow, for goals and shots on target, more or less trusted early in the season,
/// after a change of squad, and in the first weeks after a summer.
fn speeds(lab: &Lab, facts: &[[[f64; 12]; 2]], n: &Nodes) -> Vec<[Vec<f64>; 2]> {
    let six = layers::six(lab);
    (0..lab.keys.len()).map(|i| [0, 1].map(|s: usize| {
        let gone = facts[i][s][11];
        let turn = n.at[i].as_ref().map_or(f64::NAN, |m| m.iter().map(|m| m.iter().map(|q| (q.now[0] - q.usual).abs() as f64).sum::<f64>()).sum::<f64>() / 44.0);
        let now = [(-3.0 * gone).exp(), turn, (gone < 0.13) as u8 as f64];
        [six[1][i][s] - six[0][i][s], six[3][i][s] - six[2][i][s]].iter().flat_map(|d| now.map(|x| d * x)).collect()
    })).collect()
}

/// The same forecast with other chances of a win, draw and loss: every score inside one outcome is
/// moved by the same factor.
fn moved(j: &Judged, p: [f64; 3]) -> Judged { Judged { p, exact: j.exact * p[j.result] / j.p[j.result].max(1e-12), ..*j } }
fn hotter(p: [f64; 3], t: f64) -> [f64; 3] { let q = p.map(|x| x.max(1e-9).powf(t)); let s: f64 = q.iter().sum(); q.map(|x| x / s) }

fn temperature(lab: &Lab, a: &Tried) -> (Tried, Vec<String>) {
    let group = |i: usize| { let k = &lab.keys[i]; (k.land, lab.slate(k).f.comp) };
    let mut groups: Vec<_> = (0..lab.keys.len()).map(group).collect();
    groups.sort();
    groups.dedup();
    let steps: Vec<f64> = (0..41).map(|k| 0.8 + 0.01 * k as f64).collect();
    let mut out = a.clone();
    let mut last = vec![];
    for g in groups {
        let on: Vec<usize> = (0..lab.keys.len()).filter(|i| group(*i) == g).collect();
        let loss: Vec<HashMap<u16, f64>> = steps.par_iter().map(|t| { let mut m = HashMap::default(); for i in &on { *m.entry(lab.keys[*i].season).or_insert(0.0) += moved(&a.j[*i], hotter(a.j[*i].p, *t)).log_loss() } m }).collect();
        let mut t = 1.0;
        for y in on.iter().map(|i| lab.keys[*i].season).collect::<std::collections::BTreeSet<u16>>() {
            let sum = |k: usize| loss[k].iter().filter(|x| *x.0 < y).map(|x| x.1).sum::<f64>();
            t = if loss[0].keys().any(|k| *k < y) { steps[(0..steps.len()).min_by(|a, b| sum(*a).total_cmp(&sum(*b))).unwrap()] } else { 1.0 };
            for i in on.iter().filter(|i| lab.keys[**i].season == y) { out.j[*i] = moved(&a.j[*i], hotter(a.j[*i].p, t)) }
        }
        last.push(format!("{} {}: {t:.2}", lab.lands[g.0].name, ["first", "second"][(g.1 != crate::data::PL) as usize]));
    }
    (out, last)
}

/// Best rising line through (said, happened) pairs, read in groups of two hundred.
fn rising(v: &mut [(f64, f64)]) -> Vec<(f64, f64)> {
    v.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut b: Vec<(f64, f64, f64)> = vec![];
    for c in v.chunks(200) {
        b.push(c.iter().fold((0.0, 0.0, 0.0), |a, x| (a.0 + x.0, a.1 + x.1, a.2 + 1.0)));
        while b.len() > 1 && b[b.len() - 2].1 / b[b.len() - 2].2 >= b[b.len() - 1].1 / b[b.len() - 1].2 { let x = b.pop().unwrap(); let e = b.last_mut().unwrap(); *e = (e.0 + x.0, e.1 + x.1, e.2 + x.2) }
    }
    b.into_iter().map(|(p, y, n)| (p / n, y / n)).collect()
}
fn along(line: &[(f64, f64)], p: f64) -> f64 {
    let k = line.partition_point(|x| x.0 < p);
    if k == 0 { return line[0].1 }
    if k == line.len() { return line[k - 1].1 }
    let (a, b) = (line[k - 1], line[k]);
    a.1 + (b.1 - a.1) * (p - a.0) / (b.0 - a.0).max(1e-12)
}
fn isotonic(lab: &Lab, a: &Tried) -> Tried {
    let parts: Vec<Vec<(usize, Judged)>> = (layers::FIRST_OUTER..=lab.last).into_par_iter().map(|y| {
        let lines = [0, 1, 2].map(|k| rising(&mut lab.keys.iter().zip(&a.j).filter(|(q, _)| q.season < y).map(|(_, j)| (j.p[k], (j.result == k) as u8 as f64)).collect::<Vec<_>>()));
        lab.keys.iter().enumerate().filter(|(_, k)| k.season == y).map(|(i, _)| { let q: [f64; 3] = std::array::from_fn(|k| along(&lines[k], a.j[i].p[k]).max(1e-4)); let s: f64 = q.iter().sum(); (i, moved(&a.j[i], q.map(|x| x / s))) }).collect()
    }).collect();
    let mut out = a.clone();
    for (i, j) in parts.into_iter().flatten() { out.j[i] = j }
    out
}

pub fn audit() {
    let clock = std::time::Instant::now();
    let mut lab = Lab::new();
    let (model, _, facts) = crate::lab::fitted_model(&lab);
    let whole = layers::released(&lab, &model.rates, &model.shapes);
    Lab::head();
    let three = nodes::copies(&lab, &model.rates, &Attention, &pasts(&lab, &model.rates), 4, layers::FIRST_OUTER);
    let t = layers::released(&lab, &layers::average(&three.iter().collect::<Vec<_>>()), &model.shapes);
    lab.row("attention over the last 16 matches", "frozen v2", &whole, &t);
    for (c, r) in three.iter().enumerate() { let v = lab.compare(&whole, &layers::released(&lab, r, &model.shapes)); println!("      copy {}: {:+.5} [{:+.5}, {:+.5}]", c + 1, v.gain, v.gain - 1.96 * v.se, v.gain + 1.96 * v.se) }
    nodes::where_it_speaks(&lab, &whole, &t, &|_| true);
    println!("      {:?}", clock.elapsed());
    let x = speeds(&lab, &facts, &nodes::build(&lab, &model.rates));
    let (r, lines) = layers::regress(&lab, &model.rates, 6, &|i, s| x[i][s].clone(), 20.0, 1.0);
    let t = layers::released(&lab, &r, &model.shapes);
    lab.row("memory speed by context", "frozen v2", &whole, &t);
    println!("      one usual step moves goals by {}", lines.last().unwrap().b[1..].iter().map(|b| format!("{:+.1}%", 100.0 * (b.exp() - 1.0))).collect::<Vec<_>>().join(", "));
    nodes::where_it_speaks(&lab, &whole, &t, &|_| true);
    let (t, last) = temperature(&lab, &whole);
    lab.row("temperature on win, draw, loss", "frozen v2", &whole, &t);
    println!("      last ones: {}", last.join(", "));
    lab.row("isotonic calibration on win, draw, loss", "frozen v2", &whole, &isotonic(&lab, &whole));
    println!("      {:?}", clock.elapsed());
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::util::Rng;
    #[test]
    fn slopes_of_attention_are_right() {
        let mut r = Rng::new(4);
        let mut side = |n: usize| ((0..n * T).map(|_| r.normal() as f32).collect::<Vec<_>>(), (0..n).map(|_| r.f() as f32 * 3.0).collect::<Vec<_>>());
        let (a, b) = (side(16), side(5));
        crate::tape::check(&Attention, &Past { seen: [a.0, b.0], gap: [a.1, b.1], rates: [0.4, 0.0] });
    }
    #[test]
    fn a_rising_line_never_falls_and_keeps_the_mean() {
        let mut r = Rng::new(8);
        let mut v: Vec<(f64, f64)> = (0..5000).map(|_| { let p = r.f(); (p, (r.f() < 0.1 + 0.6 * p) as u8 as f64) }).collect();
        let l = rising(&mut v);
        assert!(l.windows(2).all(|w| w[0].1 <= w[1].1 + 1e-9));
        let m = v.iter().map(|x| along(&l, x.0)).sum::<f64>() / 5000.0;
        assert!((m - v.iter().map(|x| x.1).sum::<f64>() / 5000.0).abs() < 0.01);
        assert!((along(&l, 0.5) - 0.4).abs() < 0.06);
    }
}
