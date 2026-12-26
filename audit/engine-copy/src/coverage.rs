//! Are season ranges honest? Replays past seasons of five countries from four dates each,
//! and scores the simulated final points against the real ones.
use crate::data::{CH, Dataset, Fixture, PL};
use crate::experts::dixon_coles::{self, DixonColes};
use crate::experts::dynamic::{Config, Dynamic};
use crate::facts::Book;
use crate::lab::{Lab, grouped};
use crate::model::{Model, Snapshot, TIE, values};
use crate::score::{POISSON, Shape};
use crate::season::{Engine, Goals, Left, Race, Spread, Strengths};
use std::sync::Arc;
use crate::util::{HashMap, Rng, day, mean};
use rayon::prelude::*;

/// A past season as it stood on the morning of `today`. The fixture list is public; the results are not read.
pub fn race_at(d: &Dataset, season: u16, comp: u8, today: i32) -> (Race, Vec<i32>) {
    let slate: Vec<_> = d.season_slate(season, comp).into_iter().filter(|(f, _)| !f.playoff).collect();
    let mut clubs: Vec<u16> = slate.iter().map(|(f, _)| f.home).collect();
    clubs.sort();
    clubs.dedup();
    let at = |c: u16| clubs.iter().position(|x| *x == c).unwrap() as u8;
    let mut finals = vec![0; clubs.len()];
    let (mut played, mut left) = (vec![], vec![]);
    for (f, (h, a)) in &slate {
        finals[at(f.home) as usize] += if h > a { 3 } else { (h == a) as i32 };
        finals[at(f.away) as usize] += if a > h { 3 } else { (h == a) as i32 };
        if f.date < today {
            played.push((at(f.home), at(f.away), *h, *a));
        } else {
            left.push(Left { h: at(f.home), a: at(f.away), mw: f.mw, date: f.date });
        }
    }
    let n = clubs.len();
    (Race { comp, clubs, deducted: vec![0; n], played, left, today }, finals)
}

/// Log rates of every remaining match and of every pairing. `say` answers for a fixture and how
/// many matches each side plays before it.
pub fn targets(race: &Race, season: u16, say: &dyn Fn(&Fixture, [usize; 2]) -> [f64; 2]) -> (Vec<[f64; 2]>, Vec<[f64; 2]>, Vec<[f64; 2]>) {
    let n = race.clubs.len();
    let mut next = vec![0; n];
    let fixture = |h: usize, a: usize, date: i32, neutral: bool| Fixture { date, season, comp: race.comp, home: race.clubs[h], away: race.clubs[a], mw: 0, playoff: neutral, neutral };
    let left = race.left.iter().map(|m| {
        let (h, a) = (m.h as usize, m.a as usize);
        let r = say(&fixture(h, a, m.date, false), [next[h], next[a]]);
        next[h] += 1;
        next[a] += 1;
        r
    }).collect();
    let end = race.left.last().map_or(race.today, |m| m.date);
    let pairs = |neutral: bool| (0..n * n).map(|i| if i / n == i % n { [0.0; 2] } else { say(&fixture(i / n, i % n, end, neutral), [TIE, TIE]) }).collect();
    (left, pairs(false), if race.comp == CH { pairs(true) } else { vec![[0.0; 2]; n * n] })
}

/// One replay: probability integral, CRPS and title chance of every club.
#[derive(Clone)]
struct Replay {
    land: usize,
    season: u16,
    stamp: usize,
    group: u32,
    pit: Vec<f64>,
    crps: Vec<f64>,
    title: f64,
    drop: f64,
}

pub const STAMPS: [(&str, &str); 4] = [("before a ball is kicked", "-07-30"), ("on 1 November", "-11-01"), ("on 26 December", "-12-26"), ("on 1 March", "+03-01")];

fn replay(race: &Race, finals: &[i32], s: Strengths, sims: usize, seed: u64) -> (Vec<f64>, Vec<f64>, f64, f64) {
    let n = race.clubs.len();
    let engine = Engine::new(race.clone(), s);
    let mut r = Rng::new(seed);
    let mut points = vec![vec![0f64; 140]; n];
    let (mut first, mut last) = (vec![0.0; n], vec![0.0; n]);
    for _ in 0..sims {
        let o = engine.season(&mut r, None);
        for c in 0..n {
            points[c][o.table[c].points.max(0) as usize] += 1.0 / sims as f64;
        }
        first[o.order[0] as usize] += 1.0 / sims as f64;
        o.order[n - 3..].iter().for_each(|c| last[*c as usize] += 1.0 / sims as f64);
    }
    let mut order: Vec<usize> = (0..n).collect();
    order.sort_by_key(|c| -finals[*c]);
    let (mut pit, mut crps) = (vec![], vec![]);
    for c in 0..n {
        let (mut f, mut sum) = (0.0, 0.0);
        for (k, p) in points[c].iter().enumerate() {
            if k as i32 == finals[c] {
                pit.push(f + r.f() * p);
            }
            f += p;
            sum += (f - (k as i32 >= finals[c]) as u8 as f64).powi(2);
        }
        crps.push(sum);
    }
    let ln = |p: f64| -p.clamp(5e-4, 1.0 - 5e-4).ln();
    let drop = (0..n).map(|c| if order[n - 3..].contains(&c) { ln(last[c]) } else { ln(1.0 - last[c]) }).sum::<f64>() / n as f64;
    (pit, crps, ln(first[order[0]]), drop)
}

pub struct Case {
    pub land: usize,
    pub comp: u8,
    pub season: u16,
    pub stamp: usize,
    pub race: Race,
    finals: Vec<i32>,
    slow: Dynamic,
    chances: Dynamic,
    shape: Shape,
    pub ours: (Vec<[f64; 2]>, Vec<[f64; 2]>, Vec<[f64; 2]>),
    v1: (Vec<[f64; 2]>, Vec<[f64; 2]>, Vec<[f64; 2]>),
    v0: (Vec<[f64; 2]>, Vec<[f64; 2]>, Vec<[f64; 2]>),
}

fn cases(lab: &Lab, model: &Model, book: &Book, list: &[(usize, u8, u16)]) -> Vec<Case> {
    let jobs: Vec<(usize, u8, u16, usize)> = list.iter().flat_map(|x| (0..4).map(move |s| (x.0, x.1, x.2, s))).collect();
    jobs.into_par_iter().map(|(land, comp, season, stamp)| {
        let d = &lab.lands[land].d;
        let text = STAMPS[stamp].1;
        let today = if let Some(rest) = text.strip_prefix('+') { day(&format!("{}-{rest}", season + 1)) } else { day(&format!("{season}{text}")) }.unwrap();
        let (race, finals) = race_at(d, season, comp, today);
        let fixtures: Vec<Fixture> = d.season_slate(season, comp).into_iter().map(|x| x.0).filter(|f| !f.playoff).collect();
        let snap = Snapshot::take(model, lab, land, season, &race, &fixtures, values(book, land, comp, &race.clubs, today));
        let mut chances = Dynamic::new(Config::chances(), d);
        chances.advance(d.as_of(today));
        fixtures.iter().for_each(|f| chances.enter(f));
        let mut dc = DixonColes::new(dixon_coles::Config::reference(), d.clubs.len());
        dc.fit(d.as_of(today), season);
        let ours = targets(&race, season, &|f, a| snap.say(f, a));
        let v1 = targets(&race, season, &|f, _| chances.predict(f).0);
        let v0 = targets(&race, season, &|f, _| dc.predict(f));
        Case { land, comp, season, stamp, race, finals, slow: snap.filters[0].clone(), chances, shape: model.shapes[&season], ours, v1, v0 }
    }).collect()
}

fn play(cases: &[Case], which: usize, k: Spread, sims: usize) -> Vec<Replay> {
    // One sampler per shape: the released model's by season, plain Poisson for v0 and v1.
    let mut goals: HashMap<u16, Arc<Goals>> = HashMap::default();
    for c in cases { goals.entry(c.season).or_insert_with(|| Goals::new(if which == 2 { c.shape } else { POISSON })); }
    cases.par_iter().enumerate().map(|(i, c)| {
        let (e, t) = match which { 0 => (&c.slow, &c.v0), 1 => (&c.chances, &c.v1), _ => (&c.slow, &c.ours) };
        let s = Strengths::new(e, &c.race, k, t.0.clone(), t.1.clone(), t.2.clone(), goals[&c.season].clone());
        let (pit, crps, title, drop) = replay(&c.race, &c.finals, s, sims, i as u64);
        Replay { land: c.land, season: c.season, stamp: c.stamp, group: c.land as u32 * 10_000 + c.comp as u32 * 50_000 + c.season as u32, pit, crps, title, drop }
    }).collect()
}

fn inside(v: &[&Replay], lo: f64, hi: f64) -> f64 {
    let pit: Vec<f64> = v.iter().flat_map(|r| r.pit.iter().copied()).collect();
    100.0 * pit.iter().filter(|p| **p >= lo && **p <= hi).count() as f64 / pit.len() as f64
}
fn report(name: &str, v: &[Replay]) {
    for (s, (label, _)) in STAMPS.iter().enumerate() {
        let all: Vec<&Replay> = v.iter().filter(|r| r.stamp == s).collect();
        let england: Vec<&Replay> = all.iter().copied().filter(|r| r.land == 0).collect();
        let m = |f: &dyn Fn(&Replay) -> f64| mean(&all.iter().map(|r| f(r)).collect::<Vec<_>>());
        println!("| {name} | {label} | {} | {:.3} | {:.1}% | {:.1}% | {:.1}% | {:.3} | {:.3} |", all.len(), m(&|r| mean(&r.crps)), inside(&all, 0.05, 0.95), inside(&all, 0.25, 0.75), inside(&england, 0.05, 0.95), m(&|r| r.title), m(&|r| r.drop));
    }
}
fn against(name: &str, a: &[Replay], b: &[Replay]) {
    let show = |f: &dyn Fn(&Replay) -> f64| { let (g, se) = grouped(a.iter().zip(b).map(|(x, y)| (x.group, f(y) - f(x)))); format!("{g:+.4} [{:+.4}, {:+.4}]", g - 1.96 * se, g + 1.96 * se) };
    println!("{name}: CRPS {} | title loss {} | relegation loss {}", show(&|r| mean(&r.crps)), show(&|r| r.title), show(&|r| r.drop));
}

/// The same replays for chosen seasons of the four foreign leagues, with the released spread.
pub fn foreign(lab: &Lab, model: &Model, book: &Book, seasons: &[u16], sims: usize) {
    let list: Vec<(usize, u8, u16)> = (2..6).flat_map(|l| seasons.iter().map(move |y| (l, PL, *y))).collect();
    let c = cases(lab, model, book, &list);
    let none = Spread { widen: 0.0, jump: 0.0, drift: 0.0 };
    let (v0, v1, now) = (play(&c, 0, none, sims), play(&c, 1, V1, sims), play(&c, 2, crate::outlook::SPREAD, sims));
    println!("| Season engine | Date | replays | CRPS of final points | 90% range holds | 50% range holds | England 90% | title loss | relegation loss |\n|---|---|---|---|---|---|---|---|---|");
    for (n, v) in [("v0", &v0), ("v1", &v1), ("released", &now)] {
        report(n, v);
        println!("{n}, all dates: 90% range holds {:.1}%, 50% range {:.1}%", inside(&v.iter().collect::<Vec<_>>(), 0.05, 0.95), inside(&v.iter().collect::<Vec<_>>(), 0.25, 0.75));
    }
    against("released v v0", &v0, &now);
    against("released v v1", &v1, &now);
}
/// The spread v1 was released with.
const V1: Spread = Spread { widen: 1.5, jump: 0.0, drift: 7e-5 };

fn replays(lab: &Lab) -> (Book, Vec<Case>, Vec<(usize, u8, u16)>) {
    let model = Model::fit(lab);
    let book = lab.book();
    let mut list: Vec<(usize, u8, u16)> = vec![];
    for (l, land) in lab.lands.iter().enumerate() {
        for y in 2006..=lab.last {
            let ok = match land.name { "England before 2012" => y <= 2011, "England" => y >= 2012, "France" => y != 2019 && y <= 2023, _ => y <= 2023 };
            if ok { list.push((l, PL, y)); }
        }
    }
    list.extend([2015, 2019, 2020, 2021, 2022, 2023, 2024].map(|y| (0, CH, y)));
    let c = cases(lab, &model, &book, &list);
    (book, c, list)
}
/// Past seasons as they stood on four dates, with the match model's view, for the award races.
pub fn for_races() -> (Book, Vec<Case>) {
    let (b, c, _) = replays(&Lab::new());
    (b, c)
}

pub fn run(sims: usize) {
    let t = std::time::Instant::now();
    let lab = Lab::new();
    let (_, cases, list) = replays(&lab);
    eprintln!("{} seasons, {} replays ready {:?}", list.len(), cases.len(), t.elapsed());
    let mut grid = vec![];
    for widen in [0.7, 1.0, 1.5] {
        for jump in [0.0, 0.002, 0.004, 0.008, 0.014] {
            for drift in [0.0, 2e-5, 4e-5, 8e-5] {
                grid.push(Spread { widen, jump, drift });
            }
        }
    }
    let runs: Vec<Vec<Replay>> = grid.iter().map(|k| play(&cases, 2, *k, sims)).collect();
    eprintln!("grid {:?}", t.elapsed());
    // Nested choice on earlier seasons: lowest CRPS; among settings within 0.01 points of it,
    // which no test here could tell apart, the one whose 90% range comes closest to holding 90%.
    let score = |g: usize, y: u16| { let v: Vec<f64> = runs[g].iter().filter(|r| r.season < y).map(|r| mean(&r.crps)).collect(); mean(&v) };
    let pick: HashMap<u16, usize> = (2008..=lab.last + 1).map(|y| {
        let s: Vec<f64> = (0..grid.len()).map(|g| score(g, y)).collect();
        let best = s.iter().fold(f64::MAX, |a, b| a.min(*b));
        let off = |g: usize| (inside(&runs[g].iter().filter(|r| r.season < y).collect::<Vec<_>>(), 0.05, 0.95) - 90.0).abs();
        (y, (0..grid.len()).filter(|g| s[*g] < best + 0.01).min_by(|a, b| off(*a).total_cmp(&off(*b))).unwrap())
    }).collect();
    let mut years: Vec<_> = pick.iter().collect();
    years.sort();
    println!("chosen before each season: {}", years.iter().map(|(y, g)| format!("{y}: {}/{}/{:.0e}", grid[**g].widen, grid[**g].jump, grid[**g].drift)).collect::<Vec<_>>().join(", "));
    let outer = |v: Vec<Replay>| -> Vec<Replay> { v.into_iter().filter(|r| r.season >= 2008).collect() };
    let nested = outer((0..cases.len()).filter(|i| cases[*i].season >= 2008).map(|i| runs[pick[&cases[i].season]][i].clone()).collect());
    let none = Spread { widen: 0.0, jump: 0.0, drift: 0.0 };
    let frozen = outer(play(&cases, 2, none, sims));
    let v0 = outer(play(&cases, 0, none, sims));
    let v1 = outer(play(&cases, 1, V1, sims));
    println!("| Season engine | Date | replays | CRPS of final points | 90% range holds | 50% range holds | England 90% | title loss | relegation loss |\n|---|---|---|---|---|---|---|---|---|");
    for (n, v) in [("v0, no doubt about strength", &v0), ("v1", &v1), ("new match model, no doubt", &frozen), ("new match model, spread chosen on earlier seasons", &nested)] {
        report(n, v);
    }
    against("new v v0", &v0, &nested);
    against("new v v1", &v1, &nested);
    against("new with spread v new without", &frozen, &nested);
    let best = pick[&(lab.last + 1)];
    println!("for the release: {:?}", grid[best]);
    let mut all: Vec<(f64, usize)> = (0..grid.len()).map(|g| (score(g, 3000), g)).collect();
    all.sort_by(|a, b| a.0.total_cmp(&b.0));
    for (c, g) in all.iter().take(8) {
        let v: Vec<&Replay> = runs[*g].iter().collect();
        println!("  {c:.4} {:?} 90% {:.1} 50% {:.1}", grid[*g], inside(&v, 0.05, 0.95), inside(&v, 0.25, 0.75));
    }
    eprintln!("{:?}", t.elapsed());
}

/// AUDIT: every replay as numbers: chances of the events, the points range and what happened.
/// The real order uses points, goal difference and goals scored.
pub fn audit_dump(which: &str, sims: usize) {
    use std::io::Write;
    let lab = crate::audit::lab(which);
    let model = Model::fit(&lab);
    let book = lab.book();
    let mut list: Vec<(usize, u8, u16)> = vec![];
    if which == "open" {
        for l in 2..6 { for y in [2024, 2025] { list.push((l, PL, y)); } }
    } else {
        for y in 2012..=2025 { list.push((0, PL, y)); }
        for y in [2015, 2019, 2020, 2021, 2022, 2023, 2024, 2025] { list.push((0, CH, y)); }
        for l in 2..6 { for y in 2008..=2023 { if !(l == 5 && y == 2019) { list.push((l, PL, y)); } } }
    }
    let cases = cases(&lab, &model, &book, &list);
    let mut w = crate::audit::file(&format!("replays-{which}.csv"));
    writeln!(w, "engine,land,comp,season,stamp,club,n,place,points,mean,p05,p25,p50,p75,p95,pit,title,top2,top4,top6,playoffs,drop").unwrap();
    for (name, spread) in [("released", crate::outlook::SPREAD), ("frozen", Spread { widen: 0.0, jump: 0.0, drift: 0.0 })] {
        let mut goals: HashMap<u16, Arc<Goals>> = HashMap::default();
        for c in &cases { goals.entry(c.season).or_insert_with(|| Goals::new(c.shape)); }
        let rows: Vec<Vec<String>> = cases.par_iter().enumerate().map(|(i, c)| {
            let n = c.race.clubs.len();
            let s = Strengths::new(&c.slow, &c.race, spread, c.ours.0.clone(), c.ours.1.clone(), c.ours.2.clone(), goals[&c.season].clone());
            let engine = Engine::new(c.race.clone(), s);
            let mut r = Rng::new(900_000 + i as u64);
            let mut pts = vec![vec![0u32; 140]; n];
            let mut ev = vec![[0u32; 6]; n];
            for _ in 0..sims {
                let o = engine.season(&mut r, None);
                for (place, k) in o.order.iter().enumerate() {
                    let k = *k as usize;
                    pts[k][o.table[k].points.max(0) as usize] += 1;
                    for (e, on) in [place == 0, place < 2, place < 4, place < 6, (2..6).contains(&place), place >= n - 3].into_iter().enumerate() { ev[k][e] += on as u32; }
                }
            }
            let slate: Vec<_> = lab.lands[c.land].d.season_slate(c.season, c.comp).into_iter().filter(|(f, _)| !f.playoff).collect();
            let mut real = vec![(0i32, 0i32, 0i32); n];
            for (f, (h, a)) in &slate {
                let at = |x: u16| c.race.clubs.iter().position(|y| *y == x).unwrap();
                let (h, a) = (*h as i32, *a as i32);
                for (x, own, opp) in [(at(f.home), h, a), (at(f.away), a, h)] {
                    real[x].0 += if own > opp { 3 } else { (own == opp) as i32 };
                    real[x].1 += own - opp;
                    real[x].2 += own;
                }
            }
            let mut order: Vec<usize> = (0..n).collect();
            order.sort_by_key(|x| std::cmp::Reverse(real[*x]));
            (0..n).map(|k| {
                let q = |p: f64| { let mut s = 0.0; pts[k].iter().position(|x| { s += *x as f64; s >= p * sims as f64 }).unwrap() };
                let below: u32 = pts[k][..real[k].0 as usize].iter().sum();
                let mid = pts[k][real[k].0 as usize];
                let mean = pts[k].iter().enumerate().map(|(x, y)| x as f64 * *y as f64).sum::<f64>() / sims as f64;
                format!("{name},{},{},{},{},{},{n},{},{},{mean:.3},{},{},{},{},{},{:.5},{}", c.land, c.comp, c.season, c.stamp, lab.lands[c.land].d.clubs.name(c.race.clubs[k]).replace(',', " "),
                    order.iter().position(|x| *x == k).unwrap() + 1, real[k].0, q(0.05), q(0.25), q(0.5), q(0.75), q(0.95), (below as f64 + r.f() * mid as f64) / sims as f64,
                    ev[k].iter().map(|x| format!("{:.6}", *x as f64 / sims as f64)).collect::<Vec<_>>().join(","))
            }).collect()
        }).collect();
        for x in rows.into_iter().flatten() { writeln!(w, "{x}").unwrap(); }
    }
    w.flush().unwrap();
    println!("{} replays", cases.len());
}
