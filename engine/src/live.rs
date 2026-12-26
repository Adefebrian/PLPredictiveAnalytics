// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! Live mode: a second forecast that starts from the published base and learns every match played since.
//! The base and the frozen model are read, never written. What live may do is fixed here beforehand, from
//! seasons up to 2024/25 (docs/model/live.md): how far one match moves a club, how the calibration
//! layer follows a season, and how live earns weight against the base.
use crate::coverage::{race_at, targets};
use crate::data::{CH, Dataset, Fixture, PL};
use crate::facts::Book;
use crate::goal3::{Extra, Follower, V3};
use crate::lab::{Lab, Land, grouped};
use crate::model::{Model, Snapshot, values};
use crate::score::{Grid, Shape};
use crate::util::{HashMap, date_string, day, quantile};
use rayon::prelude::*;

/// Furthest one match may move a club's attack or defence in logs, by filter: goals only, chances.
pub type Cap = [f64; 2];

/// One match with both forecasts of it, in log rates, home and away.
#[derive(Clone, Copy, Debug)]
pub struct Row {
    pub land: usize,
    pub comp: u8,
    pub season: u16,
    pub date: i32,
    pub home: u16,
    pub away: u16,
    pub score: [u8; 2],
    /// Said before the season began, and on the morning of 26 December.
    pub august: [f64; 2],
    pub winter: Option<[f64; 2]>,
    /// Said on the morning of the match.
    pub live: [f64; 2],
    /// Said on the first of September, October, November and December, when the match was still to come.
    pub months: [Option<[f64; 2]>; 4],
}

/// Snapshots without data behind them: their filters come from the followers.
pub fn hollow(lab: &Lab) -> Lab {
    let lands = lab.lands.iter().map(|l| Land { name: l.name, d: Dataset::single("football-datasets", std::ops::RangeInclusive::new(1, 0)), slate: vec![] }).collect();
    Lab::of(lands, lab.last)
}

/// The two filters of the goal model, learning match day by match day.
#[derive(Clone)]
pub struct Pair(pub Vec<Follower>);
impl Pair {
    pub fn new(land: usize, d: &Dataset) -> Pair {
        Pair(crate::layers::channels().iter().map(|c| Follower::new(c.1, V3, land, d)).collect())
    }
    /// Learns everything played before `day`, without a limit.
    pub fn to(&mut self, d: &Dataset, day: i32) {
        for f in &mut self.0 { f.advance(d, &Extra::none(), day) }
    }
    pub fn enter(&mut self, fixtures: &[Fixture]) {
        for f in &mut self.0 { for x in fixtures { f.e.enter(x) } }
    }
    /// Learns the matches of one day, each club held to the cap. Gives every step before the cap.
    pub fn learn(&mut self, d: &Dataset, day: i32, cap: Option<Cap>) -> [Vec<f64>; 2] {
        let clubs: Vec<usize> = d.as_of(day + 1).matches().iter().rev().take_while(|m| m.f.date == day).filter(|m| m.f.comp <= CH).flat_map(|m| [m.f.home as usize, m.f.away as usize]).collect();
        let mut steps = [vec![], vec![]];
        for (k, f) in self.0.iter_mut().enumerate() {
            let before = f.e.x.clone();
            f.advance(d, &Extra::none(), day + 1);
            for i in clubs.iter().flat_map(|c| [*c, f.e.clubs + *c]) {
                let step = f.e.x[i] - before[i];
                steps[k].push(step.abs());
                if let Some(c) = cap { f.e.x[i] = before[i] + held(step, c[k]) }
            }
        }
        steps
    }
}
/// A step no longer than the cap.
pub fn held(step: f64, cap: f64) -> f64 { step.clamp(-cap, cap) }

/// Seasons of a country that the goal model covers.
fn covered(land: &Land, season: u16) -> Vec<u8> {
    match land.name {
        "England" => match season {
            2012.. if season >= 2019 || season == 2015 => vec![PL, CH],
            2012.. => vec![PL],
            _ => vec![],
        },
        "England before 2012" if season > 2011 => vec![],
        _ => vec![PL],
    }
}

/// One season, told match day by match day: what was said before it, at Christmas and each morning.
fn season(lab: &Lab, empty: &Lab, model: &Model, book: &Book, land: usize, season: u16, start: &Pair, cap: Option<Cap>, monthly: bool) -> (Vec<Row>, [Vec<f64>; 2]) {
    let d = &lab.lands[land].d;
    let comps = covered(&lab.lands[land], season);
    let lists: Vec<Vec<(Fixture, (u8, u8))>> = comps.iter().map(|c| d.season_slate(season, *c).into_iter().filter(|x| !x.0.playoff).collect()).collect();
    let mut days: Vec<i32> = lists.iter().flatten().map(|x| x.0.date).collect();
    days.sort();
    days.dedup();
    let winter = day(&format!("{season}-12-26")).unwrap();
    let mut pair = start.clone();
    for l in &lists { pair.enter(&l.iter().map(|x| x.0).collect::<Vec<_>>()) }
    let snap = |pair: &Pair, comp: u8, today: i32| {
        let race = race_at(d, season, comp, today).0;
        let mut s = Snapshot::take(model, empty, land, season, &race, &[], values(book, land, comp, &race.clubs, today));
        s.filters = pair.0.iter().map(|f| f.e.clone()).collect();
        (s, race)
    };
    let fixed = |pair: &Pair, today: i32| -> HashMap<(u16, u16), [f64; 2]> {
        comps.iter().flat_map(|c| {
            let (s, race) = snap(pair, *c, today);
            let t = targets(&race, season, &|f, a| s.say(f, a)).0;
            race.left.iter().zip(t).map(|(m, t)| ((race.clubs[m.h as usize], race.clubs[m.a as usize]), t)).collect::<Vec<_>>()
        }).collect()
    };
    let (mut rows, mut steps, mut at_christmas) = (vec![], [vec![], vec![]], None);
    let august = { let mut p = pair.clone(); p.to(d, days[0]); fixed(&p, days[0]) };
    let firsts = [9, 10, 11, 12].map(|m| day(&format!("{season}-{m:02}-01")).unwrap());
    let mut at_first: [Option<HashMap<(u16, u16), [f64; 2]>>; 4] = [None, None, None, None];
    for today in days {
        pair.to(d, today);
        // The morning of the first match day from that date on: nothing was played in between.
        if monthly { for k in 0..4 { if today >= firsts[k] && at_first[k].is_none() { at_first[k] = Some(fixed(&pair, today)) } } }
        if today >= winter && at_christmas.is_none() { at_christmas = Some(fixed(&pair, today)) }
        for (comp, list) in comps.iter().zip(&lists) {
            let on: Vec<&(Fixture, (u8, u8))> = list.iter().filter(|x| x.0.date == today).collect();
            if on.is_empty() { continue }
            let (s, _) = snap(&pair, *comp, today);
            for (f, (h, a)) in on {
                let k = (f.home, f.away);
                rows.push(Row { land, comp: *comp, season, date: today, home: f.home, away: f.away, score: [*h, *a], august: august[&k], winter: at_christmas.as_ref().map(|w| w[&k]), live: s.say(f, [0, 0]), months: std::array::from_fn(|m| at_first[m].as_ref().map(|w| w[&k])) });
            }
        }
        let new = pair.learn(d, today, cap);
        for k in 0..2 { steps[k].extend(&new[k]) }
    }
    (rows, steps)
}

/// Every season of `seasons`, with and without a cap on the steps.
pub fn walk(lab: &Lab, model: &Model, seasons: std::ops::RangeInclusive<u16>, cap: Option<Cap>) -> (Vec<Row>, [Vec<f64>; 2]) {
    let (book, empty) = (lab.book(), hollow(lab));
    let jobs: Vec<(usize, u16, Pair)> = (0..lab.lands.len()).into_par_iter().flat_map_iter(|land| {
        let d = &lab.lands[land].d;
        let mut p = Pair::new(land, d);
        let mut v = vec![];
        for y in seasons.clone() {
            let first = covered(&lab.lands[land], y).iter().filter_map(|c| d.season_slate(y, *c).iter().map(|x| x.0.date).min()).min();
            let Some(first) = first else { continue };
            p.to(d, first);
            v.push((land, y, p.clone()));
        }
        v
    }).collect();
    let mut out: Vec<(Vec<Row>, [Vec<f64>; 2])> = jobs.par_iter().map(|(l, y, p)| season(lab, &empty, model, &book, *l, *y, p, cap, jobs.len() == 1)).collect();
    let mut steps = [vec![], vec![]];
    for o in &mut out { for k in 0..2 { steps[k].append(&mut o.1[k]) } }
    (out.into_iter().flat_map(|o| o.0).collect(), steps)
}

pub fn chance(r: [f64; 2], s: Shape, score: [u8; 2]) -> [f64; 3] {
    let g = Grid::of(r[0].exp(), r[1].exp(), s);
    let (h, a) = (score[0] as usize, score[1] as usize);
    let all: f64 = g.0.iter().sum();
    let over = 1.0 - (0..3).flat_map(|x| (0..3 - x).map(move |y| (x, y))).map(|(x, y)| g.at(x, y)).sum::<f64>() / all;
    [g.at(h.min(crate::score::MAX), a.min(crate::score::MAX)), g.outcome()[crate::score::result(score[0], score[1])], if h + a > 2 { over } else { 1.0 - over }]
}
/// Loss of the exact score, of win-draw-loss and of over 2.5 goals.
pub fn loss(r: [f64; 2], s: Shape, score: [u8; 2]) -> [f64; 3] { chance(r, s, score).map(|p| -p.max(1e-12).ln()) }

/// First look at past seasons: how far one match moves a club, whether the walk says what the frozen model
/// said, and what learning is worth against a base that stands still. Writes every row for the sizes.
pub fn past() {
    let lab = Lab::new();
    let model = crate::goal3::fit(&lab);
    let (free, mut steps) = walk(&lab, &model, 2008..=lab.last, None);
    for s in &mut steps { s.sort_by(f64::total_cmp) }
    println!("{} matches, {} club steps", free.len(), steps[0].len());
    for (k, name) in ["goals only", "chances"].iter().enumerate() {
        println!("   one match moves a club's attack or defence, {name}: {}", [0.5, 0.95, 0.99, 0.995, 0.999, 1.0].map(|q| format!("{q} {:.4}", quantile(&steps[k], q))).join(", "));
    }
    let cap = [quantile(&steps[0], 0.99), quantile(&steps[1], 0.99)];
    println!("   cap, the 99th percentile: {cap:?}");
    let (kept, _) = walk(&lab, &model, 2008..=lab.last, Some(cap));
    let said: HashMap<(usize, u8, u16, u16, u16), [f64; 2]> = lab.keys.iter().zip(&model.rates).map(|(k, r)| { let f = lab.slate(k).f; ((k.land, f.comp, f.season, f.home, f.away), *r) }).collect();
    let mut gap: Vec<f64> = free.iter().filter_map(|r| said.get(&(r.land, r.comp, r.season, r.home, r.away)).map(|x| (x[0] - r.live[0]).abs().max((x[1] - r.live[1]).abs()))).collect();
    gap.sort_by(f64::total_cmp);
    println!("   against the frozen model's own walk-forward rates, {} matches: median gap {:.5}, 99th percentile {:.5}, largest {:.5}", gap.len(), quantile(&gap, 0.5), quantile(&gap, 0.99), gap.last().unwrap());
    let mut out = String::from("land,comp,season,date,home,away,hg,ag,august_h,august_a,winter_h,winter_a,free_h,free_a,live_h,live_a,rho,width\n");
    for (f, k) in free.iter().zip(&kept) {
        let s = model.shapes[&f.season];
        let w = f.winter.map_or(",".into(), |w| format!("{:.6},{:.6}", w[0], w[1]));
        out += &format!("{},{},{},{},{},{},{},{},{:.6},{:.6},{w},{:.6},{:.6},{:.6},{:.6},{},{}\n", f.land, f.comp, f.season, date_string(f.date), f.home, f.away, f.score[0], f.score[1], f.august[0], f.august[1], f.live[0], f.live[1], k.live[0], k.live[1], s.rho, s.width);
    }
    std::fs::write(crate::data::root().join(PAST), out).unwrap();
}
const PAST: &str = "data/processed/live/past.csv";

/* ---------- the calibration layer ---------- */

/// How the layer may move, all in logs: spread of the number over seasons, days until a reading has
/// faded to 37%, and the furthest one match may move it.
#[derive(Clone, Copy, Debug, serde::Serialize)]
pub struct Slow { pub spread: f64, pub days: f64, pub cap: f64 }
/// Goal level of a division, its home edge, and how sharply it tells strong from weak.
pub type Sizes = [Slow; 3];
pub const NAMES: [&str; 3] = ["goal level", "home edge", "sharpness"];
/// Usual log distance between home and away rates; only what lies beyond it is sharpened.
const EDGE: f64 = 0.25;

/// Three numbers of one division, nothing at the start of a season, pulled back to nothing day by day.
#[derive(Clone, Copy, Debug, serde::Serialize, serde::Deserialize)]
pub struct Tune { pub mean: [f64; 3], pub var: [[f64; 3]; 3], pub day: i32 }
impl Tune {
    pub fn new(z: &Sizes) -> Tune {
        let mut var = [[0.0; 3]; 3];
        for k in 0..3 { var[k][k] = z[k].spread.powi(2) }
        Tune { mean: [0.0; 3], var, day: 0 }
    }
    /// What each number does to the home and the away rate of a match said at `r`.
    fn hands(r: [f64; 2]) -> [[f64; 3]; 2] {
        let d = (r[0] - r[1] - EDGE) / 2.0;
        [[1.0, 0.5, d], [1.0, -0.5, -d]]
    }
    pub fn say(&self, r: [f64; 2]) -> [f64; 2] {
        let w = Tune::hands(r);
        [0, 1].map(|s| r[s] + (0..3).map(|k| w[s][k] * self.mean[k]).sum::<f64>())
    }
    /// The pull towards the base over the days gone by.
    pub fn to(&mut self, z: &Sizes, day: i32) {
        if self.day > 0 && day > self.day {
            let keep = z.map(|s| (-((day - self.day) as f64) / s.days).exp());
            for i in 0..3 {
                self.mean[i] *= keep[i];
                for j in 0..3 { self.var[i][j] = self.var[i][j] * keep[i] * keep[j] + if i == j { (1.0 - keep[i].powi(2)) * z[i].spread.powi(2) } else { 0.0 } }
            }
        }
        self.day = self.day.max(day);
    }
    /// One match against what was said of it without the layer. Gives the step before the cap.
    pub fn learn(&mut self, z: &Sizes, said: [f64; 2], score: [u8; 2]) -> [f64; 3] {
        let w = Tune::hands(said);
        let mut step = [0.0; 3];
        // One side at a time: the count is Poisson around the rate as the layer says it now.
        for s in 0..2 {
            let e = Tune { mean: std::array::from_fn(|k| self.mean[k] + step[k]), ..*self }.say(said)[s].exp();
            let vw: [f64; 3] = std::array::from_fn(|i| (0..3).map(|j| self.var[i][j] * w[s][j]).sum());
            let q = (0..3).map(|i| w[s][i] * vw[i]).sum::<f64>() + 1.0 / e;
            for i in 0..3 { step[i] += vw[i] / q * (score[s] as f64 - e) / e }
            for i in 0..3 { for j in 0..3 { self.var[i][j] -= vw[i] * vw[j] / q } }
        }
        for k in 0..3 { self.mean[k] += held(step[k], z[k].cap) }
        step
    }
}

/// The rows of `v` with the layer on top, every division and season on its own, and all steps taken.
pub fn tuned(v: &[Row], z: &Sizes) -> (Vec<[f64; 2]>, [Vec<f64>; 3]) {
    let mut by: std::collections::BTreeMap<(usize, u8, u16), Vec<usize>> = Default::default();
    for (i, r) in v.iter().enumerate() { by.entry((r.land, r.comp, r.season)).or_default().push(i) }
    let mut out = vec![[0.0; 2]; v.len()];
    let mut steps = [vec![], vec![], vec![]];
    for l in by.values_mut() {
        l.sort_by_key(|i| (v[*i].date, v[*i].home));
        let mut t = Tune::new(z);
        for on in l.chunk_by(|a, b| v[*a].date == v[*b].date) {
            t.to(z, v[on[0]].date);
            for i in on { out[*i] = t.say(v[*i].live) }
            for i in on { let s = t.learn(z, v[*i].live, v[*i].score); for k in 0..3 { steps[k].push(s[k].abs()) } }
        }
    }
    (out, steps)
}

/* ---------- the weight of live ---------- */

pub const GRID: usize = 20;
/// Loss of the exact score with live at weight 0, 1/20, ... 1 between the log rates of both.
pub fn ladder(base: [f64; 2], live: [f64; 2], s: Shape, score: [u8; 2]) -> [f64; GRID + 1] {
    std::array::from_fn(|k| { let w = k as f64 / GRID as f64; loss([0, 1].map(|i| base[i] + w * (live[i] - base[i])), s, score)[0] })
}
/// The weight that would have been best on all logged matches so far, held back by `care` times its square.
/// It is nothing until live has done better than the base, and falls again when live does worse.
pub fn weight(sum: &[f64; GRID + 1], care: f64) -> f64 {
    let at = |k: usize| sum[k] - sum[0] + care * (k as f64 / GRID as f64).powi(2);
    let k = (0..=GRID).min_by(|a, b| at(*a).total_cmp(&at(*b))).unwrap();
    // Between two steps of the ladder, by a parabola.
    if k == 0 || k == GRID { return k as f64 / GRID as f64 }
    let (a, b, c) = (at(k - 1), at(k), at(k + 1));
    let bend = a - 2.0 * b + c;
    ((k as f64 + if bend > 0.0 { 0.5 * (a - c) / bend } else { 0.0 }) / GRID as f64).clamp(0.0, 1.0)
}
/// Matches of one country and season in order: the weight in force on each, never having seen its result.
pub fn weights(v: &[(i32, [f64; GRID + 1])], care: f64) -> Vec<f64> {
    let (mut sum, mut out, mut i) = ([0.0; GRID + 1], vec![], 0);
    while i < v.len() {
        let n = v[i..].iter().take_while(|x| x.0 == v[i].0).count();
        out.extend(std::iter::repeat_n(weight(&sum, care), n));
        for x in &v[i..i + n] { for k in 0..=GRID { sum[k] += x.1[k] } }
        i += n;
    }
    out
}

/* ---------- choosing the sizes on past seasons ---------- */

fn read() -> (Vec<Row>, Vec<[f64; 2]>, Vec<Shape>) {
    let mut r = csv::Reader::from_path(crate::data::root().join(PAST)).expect("run live-past first");
    let (mut rows, mut free, mut shapes) = (vec![], vec![], vec![]);
    for x in r.records() {
        let x = x.unwrap();
        let n = |i: usize| x[i].parse::<f64>().unwrap();
        rows.push(Row {
            land: n(0) as usize, comp: n(1) as u8, season: n(2) as u16, date: day(&x[3]).unwrap(), home: n(4) as u16, away: n(5) as u16, score: [n(6) as u8, n(7) as u8],
            august: [n(8), n(9)], winter: (!x[10].is_empty()).then(|| [n(10), n(11)]), live: [n(14), n(15)], months: [None; 4],
        });
        free.push([n(12), n(13)]);
        shapes.push(Shape { rho: n(16), width: n(17) });
    }
    (rows, free, shapes)
}
/// Mean difference in loss with its 95% interval; a season of a country counts once.
fn against(name: &str, v: impl Iterator<Item = (u32, [f64; 3])>) {
    let v: Vec<(u32, [f64; 3])> = v.collect();
    let t = [0, 1, 2].map(|k| { let (m, se) = grouped(v.iter().map(|x| (x.0, x.1[k]))); format!("{m:+.5} [{:+.5}, {:+.5}]", m - 1.96 * se, m + 1.96 * se) });
    println!("   {name:<44} {:>6} matches | exact {} | 1X2 {} | over 2.5 {}", v.len(), t[0], t[1], t[2]);
}
pub fn less(a: [f64; 3], b: [f64; 3]) -> [f64; 3] { [0, 1, 2].map(|k| a[k] - b[k]) }

pub fn sizes() {
    let (rows, free, shapes) = read();
    let group = |r: &Row| r.season as u32 * 10 + r.land as u32;
    let of = |r: &[[f64; 2]]| -> Vec<[f64; 3]> { r.par_iter().zip(&rows).zip(&shapes).map(|((r, x), s)| loss(*r, *s, x.score)).collect() };
    let live = of(&rows.iter().map(|r| r.live).collect::<Vec<_>>());
    let loose = of(&free);
    let august = of(&rows.iter().map(|r| r.august).collect::<Vec<_>>());
    let winter = of(&rows.iter().map(|r| r.winter.unwrap_or(r.august)).collect::<Vec<_>>());
    println!("## The cap: with it less without");
    against("all seasons", (0..rows.len()).map(|i| (group(&rows[i]), less(live[i], loose[i]))));
    println!("## Learning match by match less a base that stands still (below 0: learning is better)");
    let gone = |i: usize| (rows[i].date - day(&format!("{}-12-26", rows[i].season)).unwrap()) / 30;
    against("base of August", (0..rows.len()).map(|i| (group(&rows[i]), less(live[i], august[i]))));
    against("base of August, England", (0..rows.len()).filter(|i| rows[*i].land < 2).map(|i| (group(&rows[i]), less(live[i], august[i]))));
    let late: Vec<usize> = (0..rows.len()).filter(|i| rows[*i].winter.is_some()).collect();
    against("base of 26 December", late.iter().map(|i| (group(&rows[*i]), less(live[*i], winter[*i]))));
    against("base of 26 December, England", late.iter().filter(|i| rows[**i].land < 2).map(|i| (group(&rows[*i]), less(live[*i], winter[*i]))));
    for m in 0..5 { against(&format!("   {} to {} days later", m * 30, m * 30 + 29), late.iter().filter(|i| gone(**i).min(4) == m).map(|i| (group(&rows[*i]), less(live[*i], winter[*i])))) }

    println!("## Calibration layer: chosen on 2008/09 to 2018/19, judged on 2019/20 to 2024/25");
    let none = Slow { spread: 0.0, days: 365.0, cap: 1.0 };
    let early: Vec<usize> = (0..rows.len()).filter(|i| rows[*i].season < 2019).collect();
    let after: Vec<usize> = (0..rows.len()).filter(|i| rows[*i].season >= 2019).collect();
    let mut best = [none; 3];
    for k in 0..3 {
        let grid: Vec<Slow> = if k < 2 { [0.01, 0.02, 0.03, 0.05, 0.08] } else { [0.03, 0.06, 0.1, 0.15, 0.25] }.into_iter().flat_map(|s| [60.0, 180.0, 540.0].map(|d| Slow { spread: s, days: d, cap: 1.0 })).collect();
        let tried: Vec<(Slow, Vec<[f64; 3]>)> = grid.par_iter().map(|s| { let mut z = [none; 3]; z[k] = *s; (*s, of(&tuned(&rows, &z).0)) }).collect();
        let sum = |l: &Vec<[f64; 3]>| early.iter().map(|i| l[*i][0] - live[*i][0]).sum::<f64>() / early.len() as f64;
        for (s, l) in &tried { println!("   {:<10} spread {:.2} days {:>3}: exact, choosing seasons {:+.6}", NAMES[k], s.spread, s.days, sum(l)) }
        let (s, l) = tried.iter().min_by(|a, b| sum(&a.1).total_cmp(&sum(&b.1))).unwrap();
        if sum(l) < 0.0 { best[k] = *s }
        against(&format!("{} at {:.2}, {} days, judged", NAMES[k], s.spread, s.days), after.iter().map(|i| (group(&rows[*i]), less(l[*i], live[*i]))));
    }
    let (_, mut steps) = tuned(&rows, &best);
    for k in 0..3 { steps[k].sort_by(f64::total_cmp); best[k].cap = quantile(&steps[k], 0.99); }
    println!("   sizes {best:?}");
    let full = tuned(&rows, &best).0;
    let layer = of(&full);
    against("all three with their caps, judged", after.iter().map(|i| (group(&rows[*i]), less(layer[*i], live[*i]))));
    against("all three, England, judged", after.iter().filter(|i| rows[**i].land == 0).map(|i| (group(&rows[*i]), less(layer[*i], live[*i]))));

    println!("## The weight of live: how much care, chosen on the seasons to 2018/19 from a base of 26 December");
    let layer: Vec<[f64; 2]> = tuned(&rows, &SIZES).0;
    const CARES: [f64; 9] = [0.0, 0.05, 0.1, 0.2, 0.5, 1.0, 2.0, 5.0, 10.0];
    let mut by: std::collections::BTreeMap<(usize, u16), Vec<usize>> = Default::default();
    for i in 0..rows.len() { by.entry((rows[i].land, rows[i].season)).or_default().push(i) }
    by.values_mut().for_each(|l| l.sort_by_key(|i| (rows[*i].date, rows[*i].comp, rows[*i].home)));
    let mix = |a: [f64; 2], b: [f64; 2], w: f64| [0, 1].map(|s| a[s] + w * (b[s] - a[s]));
    // Per match: rates of the blend, weight of live, weight of the layer.
    let run = |care: f64, own: f64, christmas: bool| -> Vec<(usize, [f64; 2], f64, f64)> {
        by.values().flat_map(|l| {
            let l: Vec<usize> = l.iter().copied().filter(|i| !christmas || rows[*i].winter.is_some()).collect();
            let base = |i: usize| if christmas { rows[i].winter.unwrap() } else { rows[i].august };
            let lw = weights(&l.iter().map(|i| (rows[*i].date, ladder(rows[*i].live, layer[*i], shapes[*i], rows[*i].score))).collect::<Vec<_>>(), own);
            let full: Vec<[f64; 2]> = l.iter().zip(&lw).map(|(i, w)| mix(rows[*i].live, layer[*i], *w)).collect();
            let w = weights(&l.iter().zip(&full).map(|(i, f)| (rows[*i].date, ladder(base(*i), *f, shapes[*i], rows[*i].score))).collect::<Vec<_>>(), care);
            l.iter().zip(full).zip(w).zip(lw).map(|(((i, f), w), lw)| (*i, mix(base(*i), f, w), w, lw)).collect::<Vec<_>>()
        }).collect()
    };
    let cost = |v: &[(usize, [f64; 2], f64, f64)]| -> Vec<[f64; 3]> { v.iter().map(|(i, r, _, _)| loss(*r, shapes[*i], rows[*i].score)).collect() };
    let tried: Vec<(f64, Vec<(usize, [f64; 2], f64, f64)>)> = CARES.par_iter().map(|c| (*c, run(*c, CARE, true))).collect();
    let costs: Vec<Vec<[f64; 3]>> = tried.iter().map(|t| cost(&t.1)).collect();
    let on = |k: usize, early: bool| -> Vec<(u32, [f64; 3])> { tried[k].1.iter().zip(&costs[k]).zip(&costs[0]).filter(|((x, _), _)| (rows[x.0].season < 2019) == early).map(|((x, a), b)| (group(&rows[x.0]), less(*a, *b))).collect() };
    for early in [true, false] { for (k, c) in CARES.iter().enumerate().skip(1) { against(&format!("care {c} less care 0, {}", if early { "choosing" } else { "judged" }), on(k, early).into_iter()) } }
    println!("## The rule as fixed (care {CARE} for both weights), all past seasons");
    for (name, christmas) in [("26 December", true), ("August", false)] {
        let v = run(CARE, CARE, christmas);
        let base: Vec<[f64; 3]> = v.iter().map(|x| loss(if christmas { rows[x.0].winter.unwrap() } else { rows[x.0].august }, shapes[x.0], rows[x.0].score)).collect();
        let c = cost(&v);
        for england in [false, true] {
            against(&format!("base of {name}{}", if england { ", England" } else { "" }), v.iter().zip(&c).zip(&base).filter(|((x, _), _)| !england || rows[x.0].land < 2).map(|((x, a), b)| (group(&rows[x.0]), less(*a, *b))));
        }
        // How far the weights got, and whether a season's own matches could prove live better.
        let (mut last, mut own, mut proven, mut all) = (vec![], vec![], [0, 0], [0, 0]);
        for l in v.chunk_by(|a, b| group(&rows[a.0]) == group(&rows[b.0])) {
            last.push(l.last().unwrap().2);
            own.push(l.last().unwrap().3);
            let (e, two) = (rows[l[0].0].land == 0, l.iter().any(|x| rows[x.0].comp == CH));
            let gain: Vec<(u32, f64)> = l.iter().map(|x| { let (i, b) = (x.0, if christmas { rows[x.0].winter.unwrap() } else { rows[x.0].august }); (rows[i].date as u32 / 7, loss(b, shapes[i], rows[i].score)[1] - loss(mix(rows[i].live, layer[i], x.3), shapes[i], rows[i].score)[1]) }).collect();
            let yes = (MIN_PROOF..=gain.len()).step_by(20).any(|n| proof(&gain[..n]).is_some_and(|p| p.1 > 0.0));
            let k = (e && two) as usize;
            all[k] += 1;
            proven[k] += yes as usize;
        }
        for (n, x) in [("live", &mut last), ("the layer inside live", &mut own)] { x.sort_by(f64::total_cmp); println!("   last weight of {n}: middle {:.2}, one season in ten below {:.2}, one in ten above {:.2}", quantile(x, 0.5), quantile(x, 0.1), quantile(x, 0.9)) }
        println!("   seasons whose own matches prove live better at any look: {} of {} with one division, {} of {} with both English divisions", proven[0], all[0], proven[1], all[1]);
    }
}

/// Matches needed before anything is called proven.
pub const MIN_PROOF: usize = 100;
/// Mean gain with a 95% interval that holds however often one looks (a normal-mixture confidence
/// sequence), at its tightest near 400 matches. Matches of one week go together.
pub fn proof(v: &[(u32, f64)]) -> Option<(f64, f64, f64)> {
    let n = v.len() as f64;
    // Two forecasts that never differed: no gain, and nothing to be unsure of.
    if !v.is_empty() && v.iter().all(|x| x.1 == 0.0) { return Some((0.0, 0.0, 0.0)) }
    if v.len() < 2 { return None }
    let m = v.iter().map(|x| x.1).sum::<f64>() / n;
    let mut by: std::collections::BTreeMap<u32, f64> = Default::default();
    for (g, x) in v { *by.entry(*g).or_default() += x - m }
    let k = by.len() as f64;
    let single: f64 = v.iter().map(|x| (x.1 - m).powi(2)).sum::<f64>() * n / (n - 1.0);
    // Few weeks say little about how weeks differ, so the larger of the two readings is used.
    let sum = if k > 1.0 { (by.values().map(|x| x * x).sum::<f64>() * k / (k - 1.0)).max(single) } else { single };
    let a: f64 = 0.05;
    let rho = sum / n * 400.0 / (-2.0 * a.ln() + (-2.0 * a.ln()).ln() + 1.0);
    let half = ((sum + rho) * ((sum + rho) / (rho * a * a)).ln()).sqrt() / n;
    Some((m, m - half, m + half))
}

/// Fixed on 26 December 2026 from seasons up to 2024/25, before any replay (docs/model/live.md).
pub const CAP: Cap = [0.0531, 0.1085];
/// Goal level alone. The home edge gained nothing on the choosing seasons, and the sharpness was worse on
/// the judged ones, so both stay at nothing.
pub const SIZES: Sizes = [Slow { spread: 0.03, days: 180.0, cap: 0.0034 }, Slow { spread: 0.0, days: 365.0, cap: 0.0 }, Slow { spread: 0.0, days: 365.0, cap: 0.0 }];
/// Loss that weight 1 has to win back before it is reached.
pub const CARE: f64 = 0.2;

#[cfg(test)]
mod tests {
    use super::*;
    const S: Shape = Shape { rho: -0.05, width: 1.08 };

    #[test]
    fn weight_starts_at_nothing_grows_with_proof_and_falls_back() {
        assert_eq!(weight(&[0.0; GRID + 1], CARE), 0.0);
        // Live says many goals, the base few; first many fall, then none.
        let good = ladder([0.0, 0.0], [0.6, 0.6], S, [3, 2]);
        let bad = ladder([0.0, 0.0], [0.6, 0.6], S, [0, 0]);
        let mut v: Vec<(i32, [f64; GRID + 1])> = (0..20).map(|i| (i, good)).collect();
        v.extend((20..60).map(|i| (i, bad)));
        let w = weights(&v, CARE);
        assert_eq!(w[0], 0.0);
        assert!(w[1] > 0.0 && w[20] > 0.9, "{w:?}");
        assert!(*w.last().unwrap() < 0.05, "{w:?}");
        // Two matches of one day get the same weight: neither has seen the other.
        let w = weights(&[(1, good), (1, good), (2, good)], CARE);
        assert!(w[0] == 0.0 && w[1] == 0.0 && w[2] > 0.0);
        // Live that is worse from the start never gets any.
        assert!(weights(&(0..50).map(|i| (i, bad)).collect::<Vec<_>>(), CARE).iter().all(|w| *w == 0.0));
    }
    #[test]
    fn the_layer_is_held_and_fades_to_the_base() {
        let z = [Slow { spread: 0.03, days: 180.0, cap: 0.0034 }; 3];
        let mut t = Tune::new(&z);
        t.to(&z, 100);
        t.learn(&z, [0.3, 0.1], [9, 9]);
        assert!(t.mean.iter().all(|m| m.abs() <= 0.0034 + 1e-15), "{t:?}");
        for d in 101..160 { t.to(&z, d); t.learn(&z, [0.3, 0.1], [3, 3]); }
        let high = t.mean[0];
        assert!(high > 0.0);
        t.to(&z, 160 + 1800);
        assert!(t.mean[0].abs() < high * 1e-3 && (t.var[0][0] - 0.0009).abs() < 1e-6);
        // Switched off, it says what it is told.
        let off = SIZES.map(|s| Slow { spread: 0.0, ..s });
        let mut t = Tune::new(&off);
        for d in 1..50 { t.to(&off, d); t.learn(&off, [0.3, 0.1], [5, 0]); }
        assert_eq!(t.say([0.3, 0.1]), [0.3, 0.1]);
    }
    /// With no truth in it, a gain is called proven at any look in no more than one season in twenty.
    #[test]
    fn looking_every_week_does_not_make_proof() {
        let mut r = crate::util::Rng::new(3);
        let mut wrong = 0;
        for _ in 0..2000 {
            let v: Vec<(u32, f64)> = (0..500).map(|i| (i / 20, 0.15 * r.normal())).collect();
            if (MIN_PROOF..=500).step_by(20).any(|n| { let p = proof(&v[..n]).unwrap(); p.1 > 0.0 || p.2 < 0.0 }) { wrong += 1 }
        }
        assert!(wrong <= 100, "{wrong} of 2000");
    }
}
