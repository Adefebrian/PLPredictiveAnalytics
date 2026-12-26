// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! The proof against overfitting: every layer of the goal model on the seasons it was tuned on and on nine leagues nobody
//! here had used while building it, several seeds, and the same work on results dealt out at random. Tables: docs/model/overfitting.md.
use crate::elsewhere::{Gain, Known, NINE, Papers, School, book, build, gain, graphed, real, show, two_facts, wide};
use crate::experts::trees;
use crate::facts::Book;
use crate::lab::{Lab, Tried};
use crate::layers::{self, Rates};
use crate::score::{N, POISSON};
use crate::util::HashMap;

/// First season judged, in both places.
const FROM: u16 = 2014;
const EARLY: [(u16, u16); 3] = [(2014, 2017), (2018, 2021), (2022, 2025)];
type Facts = Vec<[[f64; 12]; 2]>;

/// The parts of the goal model that can be taken out one at a time.
const PARTS: [&str; 6] = ["the slow memory (goals)", "the fast memory (shots on target where known, else goals)", "squad value", "nothing left to play for", "boosted trees", "goal counts narrower than chance"];

/// Forecasts with one part taken out, or with none. `seeds`: which copies of the trees.
pub struct Kit<'a> { lab: &'a Lab, ch: Vec<Rates>, f: Facts }
impl<'a> Kit<'a> {
    fn new(lab: &'a Lab, f: Facts) -> Kit<'a> {
        use rayon::prelude::*;
        Kit { lab, ch: layers::channels().par_iter().map(|c| layers::pick(lab, &lab.dynamic(c.1))).collect(), f }
    }
    fn rates(&self, out: Option<usize>, seeds: std::ops::Range<u64>) -> Rates {
        let ch: Vec<Rates> = self.ch.iter().enumerate().filter(|(k, _)| out != Some(*k)).map(|x| x.1.clone()).collect();
        let mut f = self.f.clone();
        for v in f.iter_mut().flatten() { match out { Some(2) => v[0] = f64::NAN, Some(3) => (v[10], v[11]) = (f64::NAN, f64::NAN), _ => {} } }
        let k = layers::full_row(&ch, &f, 0, 0).len();
        let r = layers::regress(self.lab, &ch[0], k, &|i, s| layers::full_row(&ch, &f, i, s), 20.0, 0.97).0;
        if out == Some(4) { return r }
        let x: Vec<[Vec<f32>; 2]> = (0..self.lab.keys.len()).map(|i| [0, 1].map(|s| layers::learner_row(self.lab, &r, &ch, &f, i, s))).collect();
        layers::trees_of(self.lab, &r, &x, trees::Config::default(), seeds).0
    }
    /// The whole model, able to speak on any morning.
    pub fn model(&self) -> (Rates, crate::model::Model) {
        let k = layers::full_row(&self.ch, &self.f, 0, 0).len();
        let (base, lines) = layers::regress(self.lab, &self.ch[0], k, &|i, s| layers::full_row(&self.ch, &self.f, i, s), 20.0, 0.97);
        let x: Vec<[Vec<f32>; 2]> = (0..self.lab.keys.len()).map(|i| [0, 1].map(|s| layers::learner_row(self.lab, &base, &self.ch, &self.f, i, s))).collect();
        let (rates, trees) = layers::trees_of(self.lab, &base, &x, trees::Config::default(), 0..4);
        let b = crate::lab::Base { ch: self.ch.clone(), f: self.f.clone(), rates: base, lines };
        (rates.clone(), crate::model::Model::of(self.lab, b, rates, trees))
    }
    fn tried(&self, r: &Rates, narrow: bool) -> Tried {
        let mut s = layers::chosen_shapes(self.lab, r);
        if !narrow { s.values_mut().for_each(|s| *s = POISSON) }
        layers::released(self.lab, r, &s)
    }
}
/// A forecast that knows the league and who is at home, from the seasons before.
fn flat(lab: &Lab) -> Rates {
    let mut sum: HashMap<(usize, u8, u16), [f64; 3]> = HashMap::default();
    for k in &lab.keys { let s = lab.slate(k); let e = sum.entry((k.land, s.f.comp, k.season)).or_default(); e[0] += s.score.0 as f64; e[1] += s.score.1 as f64; e[2] += 1.0 }
    lab.keys.iter().map(|k| {
        let mut m = [1.5, 1.2, 1.0];
        for y in 2000..k.season { if let Some(e) = sum.get(&(k.land, lab.slate(k).f.comp, y)) { for i in 0..3 { m[i] += e[i] } } }
        [(m[0] / m[2]).ln(), (m[1] / m[2]).ln()]
    }).collect()
}
/// The same from everything played so far, this season's matches included, old ones fading.
fn running(lab: &Lab) -> Rates {
    let mut order: Vec<usize> = (0..lab.keys.len()).collect();
    order.sort_by_key(|i| lab.slate(&lab.keys[*i]).f.date);
    let mut now: HashMap<(usize, u8), [f64; 3]> = HashMap::default();
    let mut out = vec![[0.0; 2]; lab.keys.len()];
    for today in order.chunk_by(|a, b| lab.slate(&lab.keys[*a]).f.date == lab.slate(&lab.keys[*b]).f.date) {
        for i in today { let k = &lab.keys[*i]; let m = now.get(&(k.land, lab.slate(k).f.comp)).copied().unwrap_or([15.0, 12.0, 10.0]); out[*i] = [(m[0] / m[2]).ln(), (m[1] / m[2]).ln()] }
        for i in today { let k = &lab.keys[*i]; let s = lab.slate(k); let e = now.entry((k.land, s.f.comp)).or_insert([15.0, 12.0, 10.0]); *e = [0.998 * e[0] + s.score.0 as f64, 0.998 * e[1] + s.score.1 as f64, 0.998 * e[2] + 1.0] }
    }
    out
}
/// The model without trees, only drawn towards the average by two learned numbers.
fn drawn(k: &Kit) -> Rates { let r = k.rates(Some(4), 0..0); layers::regress(k.lab, &r, 2, &|i, s| vec![r[i][s], r[i][1 - s]], 20.0, 0.97).0 }
fn row(name: &str, place: &str, g: &Gain) { println!("| {name} | {place} | {} | {} | {} |", g.n, show(g.exact), show(g.one)) }
const HEAD: &str = "| Part | Where | Matches | Exact score, gain (95%) | Win, draw, loss, gain (95%) |\n|---|---|---|---|---|";

/// Known leagues with their own fit; the nine with a fit on all fourteen, refitted before every season.
pub struct Places { pub known: Lab, facts: Facts, pub wide: Lab, pub at: Vec<usize>, pub book: Book, papers: Papers }
impl Places {
    pub fn new(dealt: Option<u64>) -> Places {
        let (known, (wide, at)) = match dealt {
            None => (Lab::new(), wide()),
            Some(s) => {
                let (w, at) = wide();
                let deal = |l: Lab, last: u16| Lab::of(l.lands.into_iter().map(|l| { let d = l.d.dealt(s); let slate = crate::backtest::slate(&d, 0); crate::lab::Land { slate, d, ..l } }).collect(), last);
                (deal(Lab::new(), 2024), (deal(w, 2025), at))
            }
        };
        let (b, papers) = (book(&wide, &at), Papers::load());
        let facts: Facts = if dealt.is_none() { crate::facts::build(&known, &known.book()).0 } else { two_facts(&known, &known.book(), 0) };
        Places { known, facts, wide, at, book: b, papers }
    }
    pub fn kits(&self) -> (Kit<'_>, Kit<'_>) {
        let mut f = self.facts.clone();
        f.extend(two_facts(&self.wide, &self.book, self.known.keys.len()));
        (Kit::new(&self.known, self.facts.clone()), Kit::new(&self.wide, f))
    }
}

pub fn run(dealt: Option<u64>, seeds: u64) {
    let clock = std::time::Instant::now();
    let p = Places::new(dealt);
    let (k5, k14) = p.kits();
    let n5 = p.known.keys.len();
    if let Some(s) = dealt { println!("RESULTS DEALT OUT AT RANDOM inside every league's season, seed {s}: whatever gains here is broken") }
    println!("{HEAD}");
    let on5 = |i: usize| p.known.keys[i].outer && p.known.keys[i].season >= FROM;
    let on9 = |i: usize| i >= n5 && p.wide.keys[i].season >= FROM;
    let (r5, r9) = (k5.rates(None, 0..4), k14.rates(None, 0..4));
    let (whole5, whole9) = (k5.tried(&r5, true), k14.tried(&r9, true));
    row("the whole against league averages", "tuned", &gain(&p.known, &k5.tried(&flat(&p.known), true), &whole5, &on5));
    row("the whole against league averages", "unseen", &gain(&p.wide, &k14.tried(&flat(&p.wide), true), &whole9, &on9));
    row("the whole against the running average", "tuned", &gain(&p.known, &k5.tried(&running(&p.known), true), &whole5, &on5));
    row("the whole against the running average", "unseen", &gain(&p.wide, &k14.tried(&running(&p.wide), true), &whole9, &on9));
    row("boosted trees against two numbers that only draw the rates to the average", "tuned", &gain(&p.known, &k5.tried(&drawn(&k5), true), &whole5, &on5));
    row("boosted trees against two numbers that only draw the rates to the average", "unseen", &gain(&p.wide, &k14.tried(&drawn(&k14), true), &whole9, &on9));
    if dealt.is_none() {
        row("the whole against version 0", "tuned", &gain(&p.known, &p.known.all(&p.known.reference()), &whole5, &on5));
        row("the whole against version 0", "unseen", &gain(&p.wide, &p.wide.all(&p.wide.reference()), &whole9, &on9));
    }
    eprintln!("whole {:?}", clock.elapsed());
    for (o, name) in PARTS.iter().enumerate() {
        let without = |k: &Kit| if o == 5 { k.tried(if std::ptr::eq(k.lab, &p.known) { &r5 } else { &r9 }, false) } else { k.tried(&k.rates(Some(o), 0..4), true) };
        let (a, b) = (without(&k5), without(&k14));
        row(name, "tuned", &gain(&p.known, &a, &whole5, &on5));
        row(name, "unseen", &gain(&p.wide, &b, &whole9, &on9));
        if dealt.is_none() {
            for (x, y) in EARLY {
                row(name, &format!("tuned, {x} to {}", y.min(2024)), &gain(&p.known, &a, &whole5, &|i| on5(i) && (x..=y).contains(&p.known.keys[i].season)));
                row(name, &format!("unseen, {x} to {y}"), &gain(&p.wide, &b, &whole9, &|i| on9(i) && (x..=y).contains(&p.wide.keys[i].season)));
            }
            let by = |lab: &Lab, a: &Tried, b: &Tried, on: &dyn Fn(usize) -> bool| (FROM..=2025).map(|y| { let g = gain(lab, a, b, &|i| on(i) && lab.keys[i].season == y); if g.n == 0 { "-".into() } else { format!("{:+.1}", 1000.0 * g.exact.0) } }).collect::<Vec<_>>().join(" ");
            println!("| {name} | season by season, thousandths, 2014 to 2025 | | tuned: {} | unseen: {} |", by(&p.known, &a, &whole5, &on5), by(&p.wide, &b, &whole9, &on9));
            let good = p.at.iter().filter(|l| gain(&p.wide, &b, &whole9, &|i| on9(i) && p.wide.keys[i].land == **l).exact.0 < 0.0).count();
            println!("| {name} | leagues of the {} in which it gains | | {good} | |", NINE.len());
        }
        eprintln!("{name} {:?}", clock.elapsed());
    }
    if dealt.is_none() {
        // Trees are the only part with luck of its own.
        for s in 1..=seeds {
            let (a, b) = (k5.tried(&k5.rates(Some(4), 0..4), true), k14.tried(&k14.rates(Some(4), 0..4), true));
            row(&format!("boosted trees, seed set {s}"), "tuned", &gain(&p.known, &a, &k5.tried(&k5.rates(None, 10 * s..10 * s + 4), true), &on5));
            row(&format!("boosted trees, seed set {s}"), "unseen", &gain(&p.wide, &b, &k14.tried(&k14.rates(None, 10 * s..10 * s + 4), true), &on9));
        }
        eprintln!("seeds {:?}", clock.elapsed());
    }

    // The team-sheet step.
    let men5 = build(&p.known, &p.book, &p.papers, &r5, &[0, 2, 3, 4, 5], Known::Summer).at;
    let men9 = build(&p.wide, &p.book, &p.papers, &r9, &p.at, Known::Summer).at;
    let seasons: Vec<u16> = (FROM..=2025).collect();
    let school = School { lab: &p.known, base: &r5, men: &men5, goals: real(&p.known) };
    for s in 0..=if dealt.is_none() { seeds } else { 0 } {
        let w = school.graph(&seasons, 10 * s..10 * s + 3);
        let (a, b) = (k5.tried_like(&graphed(&r5, &men5, &p.known, &w), &r5), k14.tried_like(&graphed(&r9, &men9, &p.wide, &w), &r9));
        let name = format!("the team-sheet step, seed set {s}");
        row(&name, "tuned", &gain(&p.known, &whole5, &a, &|i| on5(i) && men5[i].is_some()));
        row(&name, "unseen", &gain(&p.wide, &whole9, &b, &|i| on9(i) && men9[i].is_some()));
        if s == 0 && dealt.is_none() {
            let by = |lab: &Lab, x: &Tried, y: &Tried, on: &dyn Fn(usize) -> bool| (FROM..=2025).map(|z| { let g = gain(lab, x, y, &|i| on(i) && lab.keys[i].season == z); if g.n == 0 { "-".into() } else { format!("{:+.1}", 1000.0 * g.exact.0) } }).collect::<Vec<_>>().join(" ");
            println!("| {name} | season by season, thousandths, 2014 to 2025 | | tuned: {} | unseen: {} |", by(&p.known, &whole5, &a, &|i| on5(i) && men5[i].is_some()), by(&p.wide, &whole9, &b, &|i| on9(i) && men9[i].is_some()));
        }
    }
    eprintln!("team sheets {:?}", clock.elapsed());
    if dealt.is_none() {
        println!("\n## Calibration, matches forecast on their own morning");
        for (place, kit, r, on) in [("tuned", &k5, &r5, &on5 as &dyn Fn(usize) -> bool), ("unseen", &k14, &r9, &on9)] {
            let s = layers::chosen_shapes(kit.lab, r);
            let mut v: [Vec<(f64, bool, u32)>; 7] = Default::default();
            for (i, k) in kit.lab.keys.iter().enumerate().filter(|x| on(x.0)) {
                let g = crate::score::Grid::of(r[i][0].exp(), r[i][1].exp(), s[&k.season]);
                let sc = kit.lab.slate(k).score;
                let all: f64 = (0..N * N).map(|c| g.at(c / N, c % N)).sum();
                let of = |f: &dyn Fn(usize, usize) -> bool| (0..N * N).filter(|c| f(c / N, c % N)).map(|c| g.at(c / N, c % N)).sum::<f64>() / all;
                let what: [&dyn Fn(usize, usize) -> bool; 7] = [&|h, a| h > a, &|h, a| h == a, &|h, a| h < a, &|h, a| h + a > 2, &|h, a| h > 0 && a > 0, &|_, a| a == 0, &|h, _| h == 0];
                for (v, f) in v.iter_mut().zip(what) { v.push((of(f), f(sc.0 as usize, sc.1 as usize), k.group)) }
            }
            for (name, v) in ["home win", "draw", "away win", "over 2.5 goals", "both score", "home clean sheet", "away clean sheet"].iter().zip(&v) { crate::calib::table(&format!("{place}, {name}"), v) }
        }
    }
    println!("{:?}", clock.elapsed());
}
impl Kit<'_> {
    /// New rates under the goal counts chosen for others: a correction may not choose its own.
    fn tried_like(&self, r: &Rates, like: &Rates) -> Tried { layers::released(self.lab, r, &layers::chosen_shapes(self.lab, like)) }
}
