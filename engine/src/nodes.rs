// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! Line-ups as nodes, a candidate for v3: does it help the frozen goal model to know who plays?
//! Every man is a node with his own record; bans, absences, departures and arrivals decide how much
//! of him to expect. What counts is the difference between the side expected (or named) and the side
//! the club usually fielded, because the club's strength already holds the usual one.
//! Everything is read in date order: a match's own rows are added only after it was described.
use crate::data::{PL, Table};
use crate::facts::{self, Back, Book, Sheet};
use crate::lab::Lab;
use crate::layers::{self, Rates};
use crate::tape::{self, Goal, Reader, Tape};
use crate::util::{HashMap, day};
use rayon::prelude::*;

/// Numbers of one man: value, value unknown, goals, assists, plus-minus going forward and at the back,
/// experience, age, usual share, weeks out, defender, midfielder, forward.
pub const F: usize = 13;
/// How far apart men are taken to be in log goals of their side, per full match, before any evidence.
const APART: f64 = 0.06;

#[derive(Clone, Debug, PartialEq)]
pub struct Man { pub now: [f32; 2], pub usual: f32, pub x: [f32; F] }
/// The men of one club for one match; `now` holds the expected share and the named one.
pub type Side = Vec<Man>;

#[derive(Clone, Default)]
struct Record { full: f64, goals: f64, assists: f64, last: i32, pm: [f64; 2], doubt: [f64; 2], seen: i32 }

pub struct People { role: HashMap<u32, u8>, born: HashMap<u32, i32> }
impl People {
    pub fn load() -> People {
        let t = Table::read("transfermarkt/players.csv");
        let id = |r: &csv::StringRecord| t.s(r, "player_id").parse::<u32>().unwrap();
        People {
            role: t.rows.iter().map(|r| (id(r), match t.s(r, "position") { "Goalkeeper" => 0, "Defender" => 1, "Midfield" => 2, _ => 3 })).collect(),
            born: t.rows.iter().filter_map(|r| Some((id(r), day(t.s(r, "date_of_birth").get(..10)?)?))).collect(),
        }
    }
}

/// Raises or lowers all shares by one factor on the odds, so that they add up to `total`.
fn level(w: &mut [(f64, bool)], keeper: bool, total: f64) {
    let on: Vec<usize> = (0..w.len()).filter(|i| w[*i].1 == keeper && w[*i].0 > 0.0).collect();
    if (on.len() as f64) <= total { on.iter().for_each(|i| w[*i].0 = 1.0f64.min(w[*i].0.max(0.9))); return }
    let at = |k: f64, w: f64| { let w = w.min(0.995); w * k / (1.0 - w + w * k) };
    let (mut lo, mut hi) = (-12.0f64, 12.0f64);
    for _ in 0..40 {
        let m = (lo + hi) / 2.0;
        if on.iter().map(|i| at(m.exp(), w[*i].0)).sum::<f64>() < total { lo = m } else { hi = m }
    }
    on.iter().for_each(|i| w[*i].0 = at(lo.exp(), w[*i].0));
}

/// Share of the minutes over the club's last thirty league matches, recent ones more.
fn usual(past: &[Sheet]) -> HashMap<u32, f64> {
    let mut m: HashMap<u32, f64> = HashMap::default();
    let (mut all, mut w) = (0.0, 1.0);
    for s in past.iter().rev().take(30) {
        for q in s.squad.iter().filter(|q| q.minutes > 0.0) { *m.entry(q.player).or_default() += w * (q.minutes as f64 / 90.0).min(1.0) }
        all += w;
        w *= 0.95;
    }
    m.values_mut().for_each(|x| *x /= all);
    m
}

/// Who is expected, from matches before `today` only: his share when he was in the squad, times the
/// chance to be back in it. New men count by their value within the squad.
pub fn expected(b: &Book, back: &Back, people: &People, land: usize, season: u16, club: u32, today: i32) -> Vec<(u32, f64)> {
    let past = b.past(club, today);
    let books = b.squad(club, today);
    let mut v = vec![];
    let worth: Vec<f64> = books.iter().filter_map(|p| b.worth(*p, today)).map(|x| x.max(0.05).ln()).collect();
    let middle = crate::util::mean(&worth);
    for p in books {
        let (mut on, mut there, mut w) = (0.0, 0.0, 1.0);
        for s in past.iter().rev().take(12) {
            if let Some(q) = s.squad.iter().find(|q| q.player == p) { on += w * (q.minutes as f64 / 90.0).min(1.0); there += w }
            w *= 0.85;
        }
        let known = past.iter().rev().take(30).any(|s| s.squad.iter().any(|q| q.player == p));
        let share = if known {
            let here = if facts::banned(land, season, past, p) { back.banned } else { back.after[facts::missed_group(facts::missed(past, p))] };
            on / (there + 0.5) * here
        } else {
            b.worth(p, today).map_or(0.05, |x| (0.35 + 0.25 * (x.max(0.05).ln() - middle)).clamp(0.05, 0.85))
        };
        v.push((p, share));
    }
    let mut w: Vec<(f64, bool)> = v.iter().map(|(p, s)| (*s, people.role.get(p) == Some(&0))).collect();
    level(&mut w, true, 1.0);
    level(&mut w, false, 10.0);
    v.iter().zip(w).map(|((p, _), w)| (*p, w.0)).collect()
}

/// The eleven that started and the bench: starters stay on for nine tenths of the match on average.
fn named(s: &Sheet, people: &People) -> Vec<(u32, f64)> {
    let keeper = |p: u32| people.role.get(&p) == Some(&0);
    let starts = s.squad.iter().filter(|q| q.started && !keeper(q.player)).count() as f64;
    let bench = s.squad.iter().filter(|q| !q.started && !keeper(q.player)).count().max(1) as f64;
    s.squad.iter().map(|q| (q.player, match (q.started, keeper(q.player)) { (true, true) => 1.0, (false, true) => 0.0, (true, false) => 0.91, _ => 0.09 * starts / bench })).collect()
}

pub struct Nodes { pub at: Vec<Option<[Side; 2]>> }

pub fn build(lab: &Lab, base: &Rates) -> Nodes {
    let (b, people) = (lab.book(), People::load());
    let back: HashMap<u16, Back> = (2012..=lab.last).collect::<Vec<u16>>().par_iter().map(|s| (*s, facts::learn_back(&b, &[0, 2, 3, 4, 5], *s))).collect();
    let id = |i: usize| -> Option<[u32; 2]> { let k = &lab.keys[i]; let f = lab.slate(k).f; if f.comp != PL { return None } Some([*b.club.get(k.land)?.get(&f.home)?, *b.club[k.land].get(&f.away)?]) };
    let sheet = |c: u32, date: i32| b.past(c, date + 2).last().filter(|s| (s.date - date).abs() <= 1 && s.squad.iter().filter(|q| q.started).count() == 11);
    let mut order: Vec<usize> = (0..lab.keys.len()).filter(|i| lab.keys[*i].season >= 2012 && id(*i).is_some()).collect();
    order.sort_by_key(|i| (lab.slate(&lab.keys[*i]).f.date, *i));
    // Slow look-ups first, all of them on the morning of the match.
    let early: HashMap<usize, [(HashMap<u32, f64>, Vec<(u32, f64)>); 2]> = order.par_iter().filter_map(|i| {
        let (k, f, c) = (&lab.keys[*i], lab.slate(&lab.keys[*i]).f, id(*i)?);
        if c.iter().any(|c| b.past(*c, f.date).len() < 12) { return None }
        Some((*i, c.map(|c| (usual(b.past(c, f.date)), expected(&b, &back[&f.season], &people, k.land, f.season, c, f.date)))))
    }).collect();
    let mut at: Vec<Option<[Side; 2]>> = vec![None; lab.keys.len()];
    let mut men: HashMap<u32, Record> = HashMap::default();
    let mut middle: HashMap<usize, f64> = HashMap::default();
    // Goals and assists per full match by position, to lean on while a man is new.
    const USUAL: [[f64; 2]; 4] = [[0.0, 0.005], [0.04, 0.05], [0.10, 0.12], [0.33, 0.16]];
    // A whole day is described before anything of that day is learned.
    for today in order.chunk_by(|a, b| lab.slate(&lab.keys[*a]).f.date == lab.slate(&lab.keys[*b]).f.date) {
    for i in today.iter().copied() {
        let (k, f, c) = (&lab.keys[i], lab.slate(&lab.keys[i]).f, id(i).unwrap());
        let sheets = c.map(|c| sheet(c, f.date));
        if let Some(e) = early.get(&i) {
            let mean = middle.get(&k.land).copied().unwrap_or(1.0);
            let sides = [0, 1].map(|s| {
                let (u, now) = &e[s];
                let after = sheets[s].map(|x| named(x, &people)).unwrap_or_default();
                let mut all: Vec<u32> = u.keys().copied().chain(now.iter().map(|x| x.0)).chain(after.iter().map(|x| x.0)).collect();
                all.sort();
                all.dedup();
                let of = |v: &[(u32, f64)], p: u32| v.iter().find(|x| x.0 == p).map_or(0.0, |x| x.1) as f32;
                all.into_iter().map(|p| {
                    let role = people.role.get(&p).copied().unwrap_or(2) as usize;
                    let r = men.get(&p).cloned().unwrap_or(Record { last: f.date - 60, ..Default::default() });
                    let worth = b.worth(p, f.date).map(|x| x.max(0.05).ln() - mean);
                    let rate = |k: usize, n: f64| ((n + 10.0 * USUAL[role][k]) / (r.full + 10.0) * 4.0) as f32;
                    let mut x = [worth.unwrap_or(0.0) as f32, worth.is_none() as u8 as f32, rate(0, r.goals), rate(1, r.assists), (r.pm[0] / APART) as f32, (r.pm[1] / APART) as f32,
                        ((1.0 + r.full).ln() / 3.0) as f32, people.born.get(&p).map_or(0.0, |d| (((f.date - d) as f64 / 365.25 - 26.0) / 5.0) as f32), u.get(&p).copied().unwrap_or(0.0) as f32, ((f.date - r.last).min(60) as f32) / 30.0, 0.0, 0.0, 0.0];
                    if role > 0 { x[9 + role] = 1.0 }
                    Man { now: [of(now, p), if after.is_empty() { of(now, p) } else { of(&after, p) }], usual: u.get(&p).copied().unwrap_or(0.0) as f32, x }
                }).filter(|m| m.now[0] > 0.003 || m.now[1] > 0.0 || m.usual > 0.003).collect::<Side>()
            });
            at[i] = Some(sides);
        }
    }
    for i in today.iter().copied() {
        let (k, f, c) = (&lab.keys[i], lab.slate(&lab.keys[i]).f, id(i).unwrap());
        let sheets = c.map(|c| sheet(c, f.date));
        // From here on the match has been played.
        let s = lab.slate(k);
        let goals = [s.score.0 as f64, s.score.1 as f64];
        let Some(e) = early.get(&i).map(|e| [&e[0].0, &e[1].0]) else { for sh in sheets.iter().flatten() { count(&mut men, sh, f.date) } continue };
        // Plus-minus: how the minutes differed from the usual ones, against goals above what v2 expected.
        let changed: [Vec<(u32, f64)>; 2] = [0, 1].map(|s| {
            let Some(sh) = sheets[s] else { return vec![] };
            let mut v: HashMap<u32, f64> = e[s].iter().map(|(p, w)| (*p, -w)).collect();
            for q in sh.squad.iter().filter(|q| q.minutes > 0.0) { *v.entry(q.player).or_default() += (q.minutes as f64 / 90.0).min(1.0) }
            let mut v: Vec<(u32, f64)> = v.into_iter().collect();
            v.sort_by_key(|x| x.0);
            v
        });
        for v in &changed { for (p, _) in v {
            let r = men.entry(*p).or_default();
            // Doubt grows back slowly while time passes.
            for q in 0..2 { r.doubt[q] = if r.seen == 0 { APART * APART } else { (r.doubt[q] + APART * APART * (f.date - r.seen) as f64 / 1460.0).min(APART * APART) } }
            r.seen = f.date;
        } }
        let old: HashMap<u32, ([f64; 2], [f64; 2])> = changed.iter().flatten().map(|(p, _)| (*p, (men[p].pm, men[p].doubt))).collect();
        for s in 0..2 {
            if changed.iter().any(|v| v.is_empty()) { continue }
            // Goals of side s: its own men going forward, the other side's men at the back.
            let parts = || changed[s].iter().map(|x| (0usize, x)).chain(changed[1 - s].iter().map(|x| (1usize, x)));
            let push: f64 = parts().map(|(q, (p, d))| d * old[p].0[q]).sum();
            let rate = (base[i][s] + push).exp();
            let spread: f64 = parts().map(|(q, (p, d))| d * d * old[p].1[q]).sum();
            let miss = (goals[s] - rate) / (1.0 + rate * spread);
            for (q, (p, d)) in parts() {
                let (r, v) = (men.get_mut(p).unwrap(), old[p].1[q]);
                r.pm[q] += v * d * miss;
                r.doubt[q] -= v * v * d * d * rate / (1.0 + rate * spread);
            }
        }
        for sh in sheets.iter().flatten() {
            count(&mut men, sh, f.date);
            for q in sh.squad.iter().filter(|q| q.minutes > 45.0) { if let Some(v) = b.worth(q.player, f.date) { let m = middle.entry(k.land).or_insert(1.0); *m += 0.0005 * (v.max(0.05).ln() - *m) } }
        }
    }
    }
    Nodes { at }
}
fn count(men: &mut HashMap<u32, Record>, s: &Sheet, date: i32) {
    for q in s.squad.iter().filter(|q| q.minutes > 0.0) {
        let r = men.entry(q.player).or_default();
        r.full += q.minutes as f64 / 90.0;
        r.goals += q.goals as f64;
        r.assists += q.assists as f64;
        r.last = date;
    }
}

/// The five numbers of the linear candidates: change in value on both sides, in scoring, and in
/// plus-minus of the own attack and the other defence. `which`: 0 expected, 1 named.
pub fn five(n: &Nodes, i: usize, s: usize, which: usize) -> Vec<f64> {
    let Some(m) = &n.at[i] else { return vec![f64::NAN; 5] };
    let sum = |s: usize, f: &dyn Fn(&Man) -> f32| m[s].iter().map(|q| ((q.now[which] - q.usual) * f(q)) as f64).sum::<f64>();
    vec![sum(s, &|q| q.x[0]), sum(1 - s, &|q| q.x[0]), sum(s, &|q| q.x[2] + 0.7 * q.x[3]), sum(s, &|q| q.x[4]), sum(1 - s, &|q| q.x[5])]
}

/// The graph: each man read alone, then with the average of his team-mates and of his opponents, then
/// the change in the side added up.
pub struct Graph { pub which: usize }
const A: usize = 16;
const B: usize = 8;
const C: usize = 16;
const HEAD: usize = 2 * B + 3;
pub struct Game { men: [Vec<f32>; 2], now: [Vec<f32>; 2], change: [Vec<f32>; 2], rates: [f32; 2] }
impl Graph {
    pub fn sample(&self, m: &[Side; 2], base: &[f64; 2]) -> Game {
        let of = |f: &dyn Fn(&Man) -> f32| [0, 1].map(|s: usize| m[s].iter().map(f).collect::<Vec<f32>>());
        Game { men: [0, 1].map(|s: usize| m[s].iter().flat_map(|q| q.x).collect()), now: of(&|q| q.now[self.which] / 11.0), change: of(&|q| (q.now[self.which] - q.usual) / 2.0), rates: base.map(|x| x as f32) }
    }
}
impl Reader for Graph {
    type Sample = Game;
    fn size(&self) -> (usize, usize) { ((F + 1) * A + 3 * A * B + B + (HEAD + 1) * C + C + 1, C + 1) }
    fn read(&self, t: &mut Tape, w: &[f32], g: &Game) -> [usize; 2] {
        let mut at = 0;
        let mut next = |t: &mut Tape, r: usize, c: usize| { let x = t.weight(w, at, r, c); at += r * c; x };
        let (w1, b1) = (next(t, F, A), next(t, 1, A));
        let (own, mates, them, b2) = (next(t, A, B), next(t, A, B), next(t, A, B), next(t, 1, B));
        let (h1, c1, h2, c2) = (next(t, HEAD, C), next(t, 1, C), next(t, C, 1), next(t, 1, 1));
        let one = [0, 1].map(|s: usize| {
            let x = t.fixed(g.men[s].len() / F, F, g.men[s].clone());
            let x = t.mat(x, w1);
            let x = t.add(x, b1);
            t.tanh(x)
        });
        let middle = [0, 1].map(|s: usize| { let q = t.fixed(1, g.now[s].len(), g.now[s].clone()); t.mat(q, one[s]) });
        let side = [0, 1].map(|s: usize| {
            let (x, m, o) = (t.mat(one[s], own), t.mat(middle[s], mates), t.mat(middle[1 - s], them));
            let x = t.add(x, m);
            let x = t.add(x, o);
            let x = t.add(x, b2);
            let x = t.tanh(x);
            let q = t.fixed(1, g.change[s].len(), g.change[s].clone());
            t.mat(q, x)
        });
        [0, 1].map(|s: usize| {
            let x = t.cat(side[s], side[1 - s]);
            let c = t.fixed(1, 3, vec![g.rates[s], g.rates[1 - s], (s == 0) as u8 as f32]);
            let x = t.cat(x, c);
            let x = t.mat(x, h1);
            let x = t.add(x, c1);
            let x = t.tanh(x);
            let x = t.mat(x, h2);
            t.add(x, c2)
        })
    }
}

/// Trains three copies before each season on all earlier ones; returns each copy's rates.
pub fn copies<R: Reader>(lab: &Lab, base: &Rates, net: &R, samples: &[Option<R::Sample>], epochs: usize, from: u16) -> Vec<Rates> {
    let jobs: Vec<(u16, u64)> = (from..=lab.last).flat_map(|y| (0..3).map(move |c| (y, c))).collect();
    let parts: Vec<(u64, Vec<(usize, [f64; 2])>)> = jobs.into_par_iter().rev().map(|(season, copy)| {
        let data: Vec<(&R::Sample, Goal)> = (0..lab.keys.len()).filter(|i| lab.keys[*i].season < season).filter_map(|i| {
            let s = lab.slate(&lab.keys[i]);
            Some((samples[i].as_ref()?, Goal { offset: base[i], goals: [s.score.0 as f64, s.score.1 as f64], weight: 0.97f64.powi((season - lab.keys[i].season) as i32) }))
        }).collect();
        let w = tape::train(net, &data, epochs, 1000 * season as u64 + copy);
        (copy, (0..lab.keys.len()).filter(|i| lab.keys[*i].season == season).filter_map(|i| Some((i, tape::say(net, &w, samples[i].as_ref()?)))).collect())
    }).collect();
    (0..3).map(|c| { let mut r = base.clone(); for (i, d) in parts.iter().filter(|p| p.0 == c).flat_map(|p| &p.1) { for s in 0..2 { r[*i][s] += d[s] } } r }).collect()
}

/// Trains the three copies of the graph for named elevens on every development season and stores them
/// for version 3. Needs this season's team sheets, match by match, before it can say anything.
pub fn freeze() {
    let lab = Lab::new();
    let (model, _, _) = crate::lab::fitted_model(&lab);
    let n = build(&lab, &model.rates);
    let net = Graph { which: 1 };
    let samples: Vec<Option<Game>> = n.at.iter().zip(&model.rates).map(|(m, b)| m.as_ref().map(|m| net.sample(m, b))).collect();
    let next = lab.last + 1;
    let copies: Vec<Vec<f32>> = (0..3u64).into_par_iter().map(|copy| {
        let data: Vec<(&Game, Goal)> = (0..lab.keys.len()).filter_map(|i| {
            let s = lab.slate(&lab.keys[i]);
            Some((samples[i].as_ref()?, Goal { offset: model.rates[i], goals: [s.score.0 as f64, s.score.1 as f64], weight: 0.97f64.powi((next - lab.keys[i].season) as i32) }))
        }).collect();
        tape::train(&net, &data, 5, 1000 * next as u64 + copy)
    }).collect();
    let used = samples.iter().flatten().count();
    let out = serde_json::json!({ "author": "Adefebrian.com", "terms": "See LICENSE and AI-POLICY.md.", "what": "Version 3, line-up graph for named elevens: corrects the log scoring rates of goal model v2",
        "matches": used, "seasons_to": lab.last, "man": F, "sizes": [A, B, C], "weights": copies });
    let path = crate::data::root().join("data/processed/goal-model-v3-lineup.json");
    std::fs::write(&path, serde_json::to_string(&out).unwrap()).unwrap();
    println!("{used} matches with line-ups, {} weights in each of three copies, stored in {}", copies[0].len(), path.display());
}

/// Prints how a candidate did where it speaks, by country and by season.
pub fn where_it_speaks(lab: &Lab, a: &crate::lab::Tried, b: &crate::lab::Tried, on: &dyn Fn(usize) -> bool) {
    let cut = |name: String, f: &dyn Fn(usize) -> bool| {
        let v: Vec<(u32, f64, f64)> = lab.keys.iter().enumerate().filter(|(i, k)| k.outer && on(*i) && f(*i)).map(|(i, k)| (k.group, b.j[i].exact_loss() - a.j[i].exact_loss(), b.j[i].log_loss() - a.j[i].log_loss())).collect();
        if v.len() < 100 { return }
        let ((g, s), (o, p)) = (crate::lab::grouped(v.iter().map(|x| (x.0, x.1))), crate::lab::grouped(v.iter().map(|x| (x.0, x.2))));
        println!("      {name:<22} {:>6} matches: exact {g:+.5} [{:+.5}, {:+.5}], 1X2 {o:+.5} [{:+.5}, {:+.5}]", v.len(), g - 1.96 * s, g + 1.96 * s, o - 1.96 * p, o + 1.96 * p);
    };
    cut("where it speaks".into(), &|_| true);
    for l in 0..lab.lands.len() { cut(lab.lands[l].name.into(), &|i| lab.keys[i].land == l) }
    for (x, y) in [(2012, 2015), (2016, 2019), (2020, 2024)] { cut(format!("{x} to {y}"), &|i| (x..=y).contains(&lab.keys[i].season)) }
}

pub fn audit() {
    let clock = std::time::Instant::now();
    let mut lab = Lab::new();
    let (model, _, _) = crate::lab::fitted_model(&lab);
    let whole = layers::released(&lab, &model.rates, &model.shapes);
    let n = build(&lab, &model.rates);
    let known = n.at.iter().flatten().count();
    let far = |which: usize| n.at.iter().flatten().flatten().map(|m| m.iter().map(|q| (q.now[which] - q.usual).abs() as f64).sum::<f64>() / 2.0).sum::<f64>() / (2 * known) as f64;
    let miss = n.at.iter().flatten().flatten().map(|m| m.iter().map(|q| (q.now[1] - q.now[0]).abs() as f64).sum::<f64>() / 2.0).sum::<f64>() / (2 * known) as f64;
    println!("matches with line-ups: {known}; men per side changed from the usual: expected {:.2}, named {:.2}; expected against named {miss:.2}; {:?}", far(0), far(1), clock.elapsed());
    Lab::head();
    let mut lines_only = vec![];
    for (which, name) in [(0, "line-up, linear, before the team sheet"), (1, "line-up, linear, named eleven")] {
        let (r, lines) = layers::regress(&lab, &model.rates, 5, &|i, s| five(&n, i, s, which), 20.0, 1.0);
        let t = layers::released(&lab, &r, &model.shapes);
        lab.row(name, "frozen v2", &whole, &t);
        println!("      one usual step moves goals by {} (value own, value other, scoring own, plus-minus own, plus-minus other)", lines.last().unwrap().b[1..].iter().map(|b| format!("{:+.1}%", 100.0 * (b.exp() - 1.0))).collect::<Vec<_>>().join(", "));
        where_it_speaks(&lab, &whole, &t, &|i| n.at[i].is_some());
        lines_only.push(t);
    }
    for (which, name) in [(0, "line-up graph, before the team sheet"), (1, "line-up graph, named eleven")] {
        let net = Graph { which };
        let samples: Vec<Option<Game>> = n.at.iter().zip(&model.rates).map(|(m, b)| m.as_ref().map(|m| net.sample(m, b))).collect();
        let three = copies(&lab, &model.rates, &net, &samples, 5, 2014);
        let t = layers::released(&lab, &layers::average(&three.iter().collect::<Vec<_>>()), &model.shapes);
        lab.row(name, "frozen v2", &whole, &t);
        for (c, r) in three.iter().enumerate() { let v = lab.compare(&whole, &layers::released(&lab, r, &model.shapes)); println!("      copy {}: {:+.5} [{:+.5}, {:+.5}]", c + 1, v.gain, v.gain - 1.96 * v.se, v.gain + 1.96 * v.se) }
        where_it_speaks(&lab, &whole, &t, &|i| n.at[i].is_some());
        println!("      graph against the five numbers:");
        where_it_speaks(&lab, &lines_only[which], &t, &|i| n.at[i].is_some());
        println!("      {:?}", clock.elapsed());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::util::Rng;
    #[test]
    fn slopes_of_the_graph_are_right() {
        let mut r = Rng::new(9);
        let mut side = |k: usize| (0..k).map(|_| Man { now: [r.f() as f32, r.f() as f32], usual: r.f() as f32, x: std::array::from_fn(|_| r.normal() as f32) }).collect::<Side>();
        let (a, b) = (side(14), side(17));
        let g = Graph { which: 1 };
        tape::check(&g, &g.sample(&[a, b], &[0.3, -0.1]));
    }
    #[test]
    fn shares_add_up_to_eleven() {
        let mut w = vec![(0.9, false); 9];
        w.extend([(0.4, false), (0.3, false), (0.2, false), (0.95, true), (0.05, true)]);
        level(&mut w, true, 1.0);
        level(&mut w, false, 10.0);
        assert!((w.iter().map(|x| x.0).sum::<f64>() - 11.0).abs() < 1e-6 && w.iter().all(|x| x.0 > 0.0 && x.0 < 1.0));
        assert!(w[9].0 > w[10].0 && w[10].0 > w[11].0);
    }
    /// Line-ups, results and values from one day on turned to noise: nothing described up to that
    /// morning may change, except the eleven named on the day itself.
    #[test]
    fn later_line_ups_change_nothing_before_them() {
        let cut = day("2019-02-02").unwrap();
        let clean = Lab::new();
        let base: Rates = vec![[0.3, 0.1]; clean.keys.len()];
        let mut dirty = Lab::new();
        dirty.spoil = Some(cut);
        let (a, b) = (build(&clean, &base), build(&dirty, &base));
        let (mut same, mut moved) = (0, 0);
        for ((k, x), y) in clean.keys.iter().zip(&a.at).zip(&b.at) {
            let date = clean.slate(k).f.date;
            let plain = |m: &Option<[Side; 2]>| m.as_ref().map(|m| m.clone().map(|s| s.into_iter().filter(|q| q.now[0] > 0.003 || q.usual > 0.003).map(|q| (q.now[0], q.usual, q.x)).collect::<Vec<_>>()));
            if date < cut { assert_eq!(x, y); same += x.is_some() as usize }
            else if date == cut { assert_eq!(plain(x), plain(y)) }
            else { moved += (x != y) as usize }
        }
        assert!(same > 8_000 && moved > 5_000, "{same} {moved}");
    }
}
