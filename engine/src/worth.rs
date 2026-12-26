// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! The value of a drawn shot: the chance its goal was drawn with. Goals and other shots are drawn
//! from real ones apart from each other, so the value a real shot carried in its own match is not
//! the chance here: a match has its own number of goals to other shots. This works the chance out
//! again from a large first draw, by kind of shot, division and match.
use crate::craft::{DIRECT, OPEN, ORIGINS};
use serde_json::Value;

/// Counter attacks among shots with the foot in open play: 12.4% of goals and 7.4% of other shots in
/// 418 Premier League matches of open event data (73 of 589, 419 of 5,655).
pub const COUNTER_MISS: f64 = (419.0 / 5655.0) / (73.0 / 589.0);

const CELLS: usize = 2 * 5 * 2 * 2;
fn cell(comp: usize, way: usize, head: bool, x: f64, y: f64) -> usize {
    let far = x < 88.5 || !(13.84..=54.16).contains(&y);
    ((comp * 5 + way) * 2 + head as usize) * 2 + far as usize
}
fn logit(v: f64) -> f64 {
    let v = v.clamp(0.002, 0.98);
    (v / (1.0 - v)).ln()
}

#[derive(Clone, Debug)]
pub struct Worth {
    fit: [[f64; 2]; CELLS],
    /// What is left by size of the chance, whatever the kind: (log odds, shift).
    bend: Vec<(f64, f64)>,
    /// Share of counter attacks among goals of that kind.
    counter: f64,
}
impl Worth {
    /// How much likelier a goal is than another shot to be called a counter attack, or not to be one.
    fn told(&self, way: usize, head: bool, counter: bool) -> f64 {
        match (way == OPEN && !head, counter) {
            (true, true) => -COUNTER_MISS.ln(),
            (true, false) => ((1.0 - self.counter) / (1.0 - self.counter * COUNTER_MISS)).ln(),
            _ => 0.0,
        }
    }
    fn bent(&self, z: f64) -> f64 {
        let v = &self.bend;
        let k = v.partition_point(|b| b.0 < z);
        if v.is_empty() { 0.0 } else if k == 0 { v[0].1 } else if k == v.len() { v[k - 1].1 } else {
            let (a, b) = (v[k - 1], v[k]);
            a.1 + (b.1 - a.1) * (z - a.0) / (b.0 - a.0).max(1e-9)
        }
    }
    /// `gap`: log of the side's expected goals over its expected other shots in this match.
    pub fn of(&self, comp: usize, way: usize, head: bool, counter: bool, at: (f64, f64, f64), gap: f64) -> f64 {
        let [a, b] = self.fit[cell(comp, way, head, at.0, at.1)];
        let z = a + b * logit(at.2) + gap + self.told(way, head, counter);
        let z = z + self.bent(z);
        (1.0 / (1.0 + (-z).exp())).clamp(0.001, 0.98)
    }
    /// `lines`: drawn matches still with the real shots' values, with their division and gaps.
    pub fn learn(lines: &[(usize, [f64; 2], Value)], counter: f64) -> Worth {
        let mut w = Worth { fit: [[0.0, 1.0]; CELLS], bend: vec![], counter };
        let mut by: Vec<Vec<(f64, f64, bool)>> = vec![vec![]; CELLS];
        for (comp, gap, l) in lines {
            for e in l["events"].as_array().unwrap() {
                let Some(v) = e["xg"].as_f64() else { continue };
                let (origin, head, goal) = (e["origin"].as_str().unwrap(), e["contact"] == "header", e["type"] == "goal");
                let counter = origin == "counter attack";
                let way = if counter { OPEN } else { ORIGINS.iter().position(|o| *o == origin).unwrap() };
                let c = cell(*comp, way, head, e["x"].as_f64().unwrap(), e["y"].as_f64().unwrap());
                by[c].push((logit(v), gap[(e["side"] == "away") as usize] + w.told(way, head, counter), goal));
            }
        }
        for (c, v) in by.iter().enumerate() {
            // The slope is held near one, as if 200 shots of middling value said so. Free kicks at goal share the
            // value of their zone, so there only the level is learned.
            let hold = if (c / 4) % 5 == DIRECT { 1e6 } else { 40.0 };
            let [mut a, mut b] = [2.0, 1.0];
            for _ in 0..60 {
                let (mut g, mut h) = ([-1e-3 * a, -hold * (b - 1.0)], [[1e-3, 0.0], [0.0, hold]]);
                for (z, off, y) in v {
                    let p = 1.0 / (1.0 + (-(a + b * z + off)).exp());
                    let (e, q) = (*y as u8 as f64 - p, p * (1.0 - p));
                    g[0] += e;
                    g[1] += e * z;
                    h[0][0] += q;
                    h[0][1] += q * z;
                    h[1][1] += q * z * z;
                }
                let det = h[0][0] * h[1][1] - h[0][1] * h[0][1];
                let step = [(h[1][1] * g[0] - h[0][1] * g[1]) / det, (h[0][0] * g[1] - h[0][1] * g[0]) / det].map(|s| s.clamp(-1.0, 1.0));
                a += step[0];
                b += step[1];
                if step[0].abs() + step[1].abs() < 1e-9 { break }
            }
            w.fit[c] = [a, b];
        }
        let mut all: Vec<(f64, bool)> = by.iter().zip(&w.fit).flat_map(|(v, [a, b])| v.iter().map(move |(z, off, y)| (a + b * z + off, *y))).collect();
        all.sort_by(|x, y| x.0.total_cmp(&y.0));
        let goals = all.iter().filter(|x| x.1).count();
        // Bands of equal numbers of goals, at least 400 each.
        let each = (goals / 40).max(400);
        let (mut from, mut hits) = (0, 0);
        for i in 0..all.len() {
            hits += all[i].1 as usize;
            if hits < each { continue }
            let v = &all[from..=i];
            let p = |s: f64| v.iter().map(|x| 1.0 / (1.0 + (-(x.0 + s)).exp())).sum::<f64>();
            let (mut lo, mut hi) = (-1.5, 1.5);
            for _ in 0..40 { let m = (lo + hi) / 2.0; if p(m) < hits as f64 { lo = m } else { hi = m } }
            w.bend.push((v.iter().map(|x| x.0).sum::<f64>() / v.len() as f64, (lo + hi) / 2.0));
            (from, hits) = (i + 1, 0);
        }
        w
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    /// Goals and misses drawn apart, twice as many misses as the pool had: values must follow.
    #[test]
    fn values_are_the_chance_the_goal_was_drawn_with() {
        let mut r = crate::util::Rng::new(5);
        let gap = [(1.0f64 / 9.0).ln(), (1.0f64 / 5.0).ln()];
        let draw = |r: &mut crate::util::Rng| -> (usize, [f64; 2], Value) {
            let mut e = vec![];
            for (s, n) in [("home", 9.0), ("away", 5.0)] {
                for (goal, k) in [(true, r.poisson(1.0)), (false, r.poisson(n))] {
                    for _ in 0..k {
                        // Among goals good chances are likelier, as Bayes says for a pool with one goal in ten shots.
                        let good = r.f() < if goal { 0.6 } else { 0.4 / 5.4 };
                        e.push(json!({ "type": if goal { "goal" } else { "shot" }, "side": s, "xg": if good { 0.5 } else { 0.05 }, "x": 97.0, "y": 34.0, "origin": "open play", "contact": "right foot" }));
                    }
                }
            }
            (0, gap, json!({ "events": e }))
        };
        let first: Vec<_> = (0..20000).map(|_| draw(&mut r)).collect();
        let w = Worth::learn(&first, 0.0);
        let mut seen = [[0.0; 2]; 4];
        for _ in 0..20000 {
            let (_, gap, l) = draw(&mut r);
            for e in l["events"].as_array().unwrap() {
                let (s, v) = ((e["side"] == "away") as usize, e["xg"].as_f64().unwrap());
                let k = &mut seen[2 * s + (v > 0.1) as usize];
                k[0] += w.of(0, OPEN, false, false, (97.0, 34.0, v), gap[s]);
                k[1] += (e["type"] == "goal") as u8 as f64;
            }
        }
        for [said, came] in seen { assert!((said / came - 1.0).abs() < 0.05, "said {said:.0} came {came:.0}") }
    }
}
