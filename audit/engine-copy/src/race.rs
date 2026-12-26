// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! The race for most goals and most assists, tested on itself: five leagues, every season
//! since 2015/16, three dates each. What chance did the eventual winner get?
use crate::coverage::{Case, STAMPS};
use crate::facts::{Book, Sheet, missed, missed_group};
use crate::lab::grouped;
use crate::shares::{FLOOR, Record};
use crate::util::{HashMap, Rng, ln_gamma, mean};
use rayon::prelude::*;

/// How a player's remaining goals follow from his record.
#[derive(Clone, Copy, Debug)]
pub struct Setting {
    /// Matches of the league after which a record counts half; prior weight in full matches.
    pub half_life: f64,
    pub prior: f64,
    /// Minutes to come per match: slope and floor on minutes so far.
    pub keep: f64,
    pub floor: f64,
    /// Share of the minutes estimate taken from the last eight matches.
    pub recent: f64,
    /// Scatter: gamma shape a + b x expected goals.
    pub a: f64,
    pub b: f64,
    /// Chance of losing his place, or his fitness, at some point: he then plays a random part of what is left.
    pub drop: f64,
}
/// What the first release used.
pub const FIRST: Setting = Setting { half_life: 400.0, prior: 24.0, keep: 0.8, floor: 6.0, recent: 0.0, a: 0.4, b: 0.75, drop: 0.0 };

/// The parts of the season a man may play, with their chances; the average is one.
pub fn parts(drop: f64) -> [(f64, f64); 6] {
    let all = 1.0 - drop / 2.0;
    std::array::from_fn(|i| if i == 5 { (1.0 / all, 1.0 - drop) } else { ((i as f64 + 0.5) / 5.0 / all, drop / 5.0) })
}

struct Man {
    role: u8,
    so_far: u32,
    /// Minutes per club match this season, and over the last eight.
    minutes: [f64; 2],
    away: usize,
    /// Every earlier appearance: (days before, 90s, hits).
    past: Vec<(f64, f64, f64)>,
    rest: u32,
    /// Share of the matches left he is expected to miss through bans still to come.
    ban: f64,
    /// Chance to be fit in the matches left, against a man who played the last one: from matches
    /// missed only, and with the injury file as it stood 88 days ago.
    fit: [f64; 2],
}
/// Expected share of a club's remaining matches a man misses through bans not yet handed out:
/// so many league matches played and left, bookings so far, chance of a booking and of a red per match.
pub fn bans_to_come(land: usize, played: usize, left: usize, booked: usize, yellow: f64, red: f64, r: &mut Rng) -> f64 {
    const N: usize = 60;
    let mut missed = 0usize;
    for _ in 0..N {
        let (mut c, mut m) = (booked, 0);
        while m < left {
            m += 1;
            let i = played + m;
            let mut out = 0;
            if r.f() < red {
                // Half are second yellows, one match; a straight red costs one to three.
                out = if r.f() < 0.5 { 1 } else { 2 };
            } else if r.f() < yellow {
                c += 1;
                out = match (land, c) { (0, 5) if i <= 19 => 1, (0, 10) if i <= 32 => 2, (0, 15) => 3, (0, _) => 0, (4, 5 | 10 | 14 | 17 | 19) => 1, (4, _) => 0, _ => (c % 5 == 0) as usize };
            }
            let out = out.min(left - m);
            missed += out;
            m += out;
        }
    }
    missed as f64 / (N * left.max(1)) as f64
}

struct Contest {
    season: u16,
    stamp: usize,
    group: u32,
    /// Expected goals to come, by club, with its men.
    clubs: Vec<(f64, Vec<Man>)>,
    usual: [f64; 4],
}

pub fn roles() -> HashMap<u32, u8> {
    let t = crate::data::Table::read("transfermarkt/players.csv");
    t.rows.iter().map(|r| (t.s(r, "player_id").parse().unwrap(), match t.s(r, "position") { "Goalkeeper" => 0, "Defender" => 1, "Midfield" => 2, _ => 3 })).collect()
}

fn contests(book: &Book, cases: &[Case], assists: bool, bans: bool, health: Option<&(crate::health::Records, HashMap<u16, crate::health::Model>)>) -> Vec<Contest> {
    let role = roles();
    // Every player's league record in date order, all five leagues together.
    let mut career: HashMap<u32, Vec<(i32, f64, f64)>> = HashMap::default();
    for s in book.sheets.values().flatten() {
        for q in s.squad.iter().filter(|q| q.minutes > 0.0) {
            career.entry(q.player).or_default().push((s.date, q.minutes as f64 / 90.0, if assists { q.assists } else { q.goals } as f64));
        }
    }
    career.values_mut().for_each(|v| v.sort_by_key(|x| x.0));
    cases.par_iter().filter(|c| c.stamp > 0 && c.comp == crate::data::PL && c.season >= 2014).filter_map(|c| {
        let today = c.race.today;
        let mut to_come = vec![0.0; c.race.clubs.len()];
        for (m, r) in c.race.left.iter().zip(&c.ours.0) {
            to_come[m.h as usize] += r[0].exp();
            to_come[m.a as usize] += r[1].exp();
        }
        let count = |q: &crate::facts::Seen| if assists { q.assists } else { q.goals } as u32;
        let (mut hits, mut time) = ([0.5; 4], [100.0; 4]);
        let mut scored = 1.0;
        let mut clubs = vec![];
        for (k, club) in c.race.clubs.iter().enumerate() {
            let id = *book.club[c.land].get(club)?;
            let all: &[Sheet] = &book.sheets[&id];
            let now: Vec<&Sheet> = all.iter().filter(|s| s.season == c.season && s.date < today).collect();
            let later: Vec<&Sheet> = all.iter().filter(|s| s.season == c.season && s.date >= today).collect();
            for s in all.iter().filter(|s| s.date < today && s.date > today - 730) {
                for q in &s.squad {
                    let r = role.get(&q.player).copied().unwrap_or(2) as usize;
                    hits[r] += count(q) as f64;
                    scored += q.goals as f64;
                    time[r] += q.minutes as f64 / 90.0;
                }
            }
            let mut men: Vec<u32> = now.iter().flat_map(|s| s.squad.iter().map(|q| q.player)).collect();
            men.sort();
            men.dedup();
            let past = book.past(id, today);
            let men = men.into_iter().map(|p| {
                let of = |v: &[&Sheet]| v.iter().flat_map(|s| &s.squad).filter(|q| q.player == p).map(|q| (q.minutes as f64, count(q))).fold((0.0, 0), |a, b| (a.0 + b.0, a.1 + b.1));
                let (m, g) = of(&now);
                let tail = &now[now.len().saturating_sub(8)..];
                let ban = if bans {
                    let cards = |f: &dyn Fn(&crate::facts::Seen) -> bool| now.iter().filter(|s| s.squad.iter().any(|q| q.player == p && f(q))).count();
                    let (y, red) = (cards(&|q| q.yellow == 1 && q.red == 0), cards(&|q| q.red > 0 || q.yellow > 1));
                    let n = m / 90.0;
                    let r90 = [0.02, 0.22, 0.24, 0.17][role.get(&p).copied().unwrap_or(2) as usize];
                    let on = (m / now.len() as f64 / 90.0).min(1.0);
                    bans_to_come(c.land, now.len(), later.len(), y, on * (y as f64 + 6.0 * r90) / (n + 6.0), on * (red as f64 + 0.2) / (n + 40.0), &mut Rng::new(p as u64 ^ today as u64))
                } else { 0.0 };
                let fit = health.filter(|_| !later.is_empty()).map_or([1.0; 2], |(rec, by)| {
                    let model = &by[&c.season];
                    let dates: Vec<i32> = now.iter().map(|s| s.date).collect();
                    let next: Vec<f64> = later.iter().map(|s| s.date as f64).collect();
                    let minutes: Vec<f64> = now.iter().map(|s| s.squad.iter().find(|q| q.player == p).map_or(0.0, |q| q.minutes as f64)).collect();
                    let mut well = minutes.clone();
                    *well.last_mut().unwrap() = 90.0;
                    let full = mean(&model.ask(rec, p, c.land == 0, &dates, &well, None, &next).0);
                    [None, Some(88)].map(|lag| mean(&model.ask(rec, p, c.land == 0, &dates, &minutes, lag, &next).0) / full)
                });
                Man {
                    ban, fit,
                    role: role.get(&p).copied().unwrap_or(2), so_far: g, minutes: [m / now.len() as f64, of(tail).0 / tail.len() as f64], away: missed_group(missed(past, p)),
                    past: career.get(&p).into_iter().flatten().filter(|x| x.0 < today).map(|x| ((today - x.0) as f64, x.1, x.2)).collect(), rest: of(&later).1,
                }
            }).collect();
            clubs.push((to_come[k], men));
        }
        // Not every goal has a named scorer or helper: about 3% are own goals.
        let named = 0.97 * hits.iter().sum::<f64>() / scored;
        clubs.iter_mut().for_each(|c: &mut (f64, Vec<Man>)| c.0 *= named);
        Some(Contest { season: c.season, stamp: c.stamp, group: c.land as u32 * 10_000 + c.season as u32, clubs, usual: std::array::from_fn(|r| hits[r] / time[r]) })
    }).collect()
}

/// Expected goals to come and scatter of every man, in club order.
fn expect(c: &Contest, k: &Setting, fade: &[f64; 6]) -> Vec<(u32, f64, f64, u32)> {
    let mut out = vec![];
    for (goals, men) in &c.clubs {
        let w: Vec<f64> = men.iter().map(|m| {
            let mut r = Record::default();
            for (ago, n, h) in &m.past {
                // The half-life counts league matches; a season has 380 of them and runs about 280 days.
                let d = 0.5f64.powf(ago * 1.04 / k.half_life);
                r.nineties += d * n;
                r.hits += d * h;
            }
            let rate = (k.prior * c.usual[m.role as usize] + r.hits) / (k.prior + r.nineties);
            let minutes = (1.0 - k.recent) * m.minutes[0] + k.recent * m.minutes[1];
            (rate + FLOOR) * (k.keep * minutes + k.floor) * fade[m.away] * (1.0 - m.ban) * m.fit[0]
        }).collect();
        let all: f64 = w.iter().sum();
        for (m, w) in men.iter().zip(&w) {
            let e = goals * w / all;
            out.push((m.so_far, e, k.a + k.b * e, m.rest));
        }
    }
    out
}

/// Chance of finishing top, shared places split evenly, exact for independent players.
/// Each man: goals so far, goals expected, gamma shape.
pub fn top_chance(men: &[(u32, f64, f64)], drop: f64) -> Vec<f64> {
    const T: usize = 90;
    let pmf: Vec<Vec<f64>> = men.iter().map(|(s, m, k)| {
        let mut v = vec![0.0; T];
        for (part, w) in parts(drop).into_iter().filter(|x| x.1 > 0.0) {
            let m = m * part;
            let q = m / (k + m);
            let mut p = w * (k * (k / (k + m)).ln()).exp();
            for y in 0..T - (*s as usize).min(T - 1) {
                v[*s as usize + y] += p;
                p *= (k + y as f64) / (y as f64 + 1.0) * q;
            }
        }
        v
    }).collect();
    let mut out = vec![0.0; men.len()];
    let mut below = vec![0.0; men.len()];
    for t in 0..T {
        // Averaging over u splits ties: it integrates u^K to 1/(K+1).
        for (u, w) in [(0.0469100770, 0.1184634425), (0.2307653449, 0.2393143352), (0.5, 0.2844444444), (0.7692346551, 0.2393143352), (0.9530899230, 0.1184634425)] {
            let f: Vec<f64> = pmf.iter().zip(&below).map(|(p, b)| b + u * p[t]).collect();
            let zero = f.iter().filter(|x| **x <= 0.0).count();
            if zero > 1 { continue; }
            let all: f64 = f.iter().filter(|x| **x > 0.0).map(|x| x.ln()).sum();
            for (i, o) in out.iter_mut().enumerate().filter(|(i, _)| pmf[*i][t] > 0.0) {
                let rest = if f[i] > 0.0 { if zero == 1 { continue } else { all - f[i].ln() } } else { all };
                *o += w * pmf[i][t] * rest.exp();
            }
        }
        below.iter_mut().zip(&pmf).for_each(|(b, p)| *b += p[t]);
    }
    out
}

struct Scored {
    season: u16,
    /// Loss on the eventual winner, average loss of the leading men's remaining goals.
    race: f64,
    men: f64,
    lead: (f64, bool),
}
fn score(c: &Contest, k: &Setting, fade: &[f64; 6]) -> Scored {
    let mut v = expect(c, k, fade);
    // The same twenty men are judged under every setting: those the first release put in front.
    let mut lead: Vec<usize> = (0..v.len()).collect();
    let usual = expect(c, &FIRST, &[1.0; 6]);
    lead.sort_by(|a, b| (usual[*b].0 as f64 + usual[*b].1).total_cmp(&(usual[*a].0 as f64 + usual[*a].1)));
    let lead: Vec<_> = lead.iter().take(20).map(|i| v[*i]).collect();
    v.sort_by(|a, b| (b.0 as f64 + b.1).total_cmp(&(a.0 as f64 + a.1)));
    let p = top_chance(&v.iter().take(80).map(|x| (x.0, x.1.max(1e-6), x.2)).collect::<Vec<_>>(), k.drop);
    let end = v.iter().map(|x| x.0 + x.3).max().unwrap();
    let ahead = v.iter().map(|x| x.0).max().unwrap();
    let hit: f64 = v.iter().zip(&p).filter(|(x, _)| x.0 + x.3 == end).map(|x| x.1).sum();
    let front: f64 = v.iter().zip(&p).filter(|(x, _)| x.0 == ahead).map(|x| x.1).sum();
    let one = |y: f64, m: f64, k: f64| ln_gamma(y + k) - ln_gamma(k) - ln_gamma(y + 1.0) + k * (k / (k + m)).ln() + y * (m / (k + m)).ln();
    let nb = |y: f64, m: f64, s: f64| parts(k.drop).iter().filter(|x| x.1 > 0.0).map(|(p, w)| w * one(y, m * p, s).exp()).sum::<f64>().ln();
    Scored { season: c.season, race: -hit.max(1e-3).ln(), men: -mean(&lead.iter().map(|x| nb(x.3 as f64, x.1.max(1e-6), x.2)).collect::<Vec<_>>()), lead: (front, v.iter().any(|x| x.0 == ahead && x.0 + x.3 == end)) }
}

/// Does the injury model help the races?
pub fn health() {
    let (book, cases) = crate::coverage::for_races();
    let rec = crate::health::Records::load();
    let models = (2014..=2024).map(|y| (y, crate::health::learn(&book, &rec, y))).collect();
    let health = (rec, models);
    for (what, assists) in [("goals", false), ("assists", true)] {
        let base = contests(&book, &cases, assists, false, None);
        let mut blind = contests(&book, &cases, assists, false, Some(&health));
        let set = |v: &mut Vec<Contest>, f: &dyn Fn(&Man) -> f64| v.iter_mut().for_each(|c| c.clubs.iter_mut().for_each(|x| x.1.iter_mut().for_each(|m| m.fit[0] = f(m))));
        let mut told = contests(&book, &cases, assists, false, Some(&health));
        set(&mut told, &|m| m.fit[1]);
        let mut half = contests(&book, &cases, assists, false, Some(&health));
        set(&mut half, &|m| m.fit[0].sqrt());
        set(&mut blind, &|m| m.fit[0]);
        println!("## Most {what}: {} races", base.len());
        for (name, with) in [("matches missed only", &blind), ("half of it", &half), ("with the injury file, 88 days old", &told)] {
            for (by, f) in [("the race", (|s: &Scored| s.race) as fn(&Scored) -> f64), ("the leading men", |s| s.men)] {
                let one = |stamp: Option<usize>| {
                    let (d, se) = grouped(base.iter().zip(with).filter(|(a, _)| stamp.is_none_or(|s| s == a.stamp)).map(|(a, b)| (a.group, f(&score(b, &FIRST, &[1.0; 6])) - f(&score(a, &FIRST, &[1.0; 6])))));
                    format!("{d:+.4} [{:+.4}, {:+.4}]", d - 1.96 * se, d + 1.96 * se)
                };
                println!("   {name}, {by}: all {}, on 26 December {}", one(None), one(Some(2)));
            }
        }
        // Men who missed the last four or more: goals expected against goals scored.
        for (name, v) in [("without", &base), ("missed only", &blind), ("with the file", &told)] {
            let (mut said, mut got, mut n) = (0.0, 0.0, 0);
            for c in v { for (e, m) in expect(c, &FIRST, &[1.0; 6]).iter().zip(c.clubs.iter().flat_map(|x| &x.1)) { if m.away >= 3 && m.minutes[0] > 20.0 { said += e.1; got += e.3 as f64; n += 1 } } }
            println!("   men long missing, {name}: expected {said:.0}, got {got:.0} ({n} men)");
        }
    }
}

pub fn run() {
    let (book, cases) = crate::coverage::for_races();
    for (what, assists) in [("goals", false), ("assists", true)] {
        let all = contests(&book, &cases, assists, false, None);
        if let Ok(path) = std::env::var("AUDIT_RACES") { // AUDIT: the published way of giving the race, every man, with who won
            use std::io::Write;
            let mut f = std::fs::OpenOptions::new().append(true).create(true).open(path).unwrap();
            for c in &all {
                let mut v = expect(c, &FIRST, &[1.0; 6]);
                v.sort_by(|a, b| (b.0 as f64 + b.1).total_cmp(&(a.0 as f64 + a.1)));
                let p = top_chance(&v.iter().take(80).map(|x| (x.0, x.1.max(1e-6), x.2)).collect::<Vec<_>>(), FIRST.drop);
                let (end, ahead) = (v.iter().map(|x| x.0 + x.3).max().unwrap(), v.iter().map(|x| x.0).max().unwrap());
                for (x, p) in v.iter().zip(&p).take(80) { writeln!(f, "{what},{},{},{},{},{:.4},{},{p:.7},{},{}", c.group, c.season, c.stamp, x.0, x.1, x.3, (x.0 + x.3 == end) as u8, (x.0 == ahead) as u8).unwrap(); }
            }
            continue;
        }
        // Does it help to work out bans still to come from the cards so far?
        let with = contests(&book, &cases, assists, true, None);
        for (name, f) in [("the race", (|s: &Scored| s.race) as fn(&Scored) -> f64), ("the leading men's goals", |s| s.men)] {
            let (d, se) = grouped(all.iter().zip(&with).map(|(a, b)| (a.group, f(&score(b, &FIRST, &[1.0; 6])) - f(&score(a, &FIRST, &[1.0; 6])))));
            println!("bans to come, {name}: {d:+.5} [{:+.5}, {:+.5}]", d - 1.96 * se, d + 1.96 * se);
        }
        let share: Vec<f64> = with.iter().flat_map(|c| c.clubs.iter().flat_map(|x| x.1.iter().map(|m| m.ban))).collect();
        println!("   expected share of matches missed through bans to come: average {:.4}, highest {:.4}", mean(&share), share.iter().copied().fold(0.0, f64::max));
        println!("## Most {what}: {} races ({} league seasons)", all.len(), { let mut g: Vec<u32> = all.iter().map(|c| c.group).collect(); g.sort(); g.dedup(); g.len() });
        // Do the men in front get what they are owed?
        for (name, pick) in [("leader so far", 0), ("second to fifth so far", 1), ("sixth to twentieth so far", 2), ("top five by goals expected", 3), ("next fifteen by goals expected", 4), ("everyone else", 5)] {
            let (mut said, mut got, mut n, mut wide, mut real) = (0.0, 0.0, 0, 0.0, 0.0);
            for c in &all {
                let mut v = expect(c, &FIRST, &[1.0; 6]);
                v.sort_by(|a, b| if pick < 3 { (b.0, b.1).partial_cmp(&(a.0, a.1)).unwrap() } else { b.1.total_cmp(&a.1) });
                for x in &v[[0, 1, 5, 0, 5, 20][pick]..[1, 5, 20, 5, 20, v.len()][pick]] {
                    said += x.1;
                    got += x.3 as f64;
                    n += 1;
                    wide += x.1 + x.1 * x.1 / x.2;
                    real += (x.3 as f64 - x.1).powi(2);
                }
            }
            println!("   {name}: expected {:.2}, got {:.2} each, ratio {:.3}; variance said {:.2}, real {:.2}", said / n as f64, got / n as f64, got / said, wide / n as f64, real / n as f64);
        }
        // Upper tails: how often does a contender beat the mark the model says he beats this often?
        for (name, k) in [("first release", FIRST), ("steadier", Setting { a: 5.0, b: 2.5, ..FIRST })] {
            let mut over = [0.0; 5];
            let marks = [0.5, 0.25, 0.1, 0.05, 0.02];
            let (mut n, mut want) = (0.0, [0.0; 5]);
            for c in &all {
                let mut v = expect(c, &k, &[1.0; 6]);
                v.sort_by(|a, b| (b.0 as f64 + b.1).total_cmp(&(a.0 as f64 + a.1)));
                for x in v.iter().take(12) {
                    n += 1.0;
                    let mut tail = 1.0;
                    let q = x.1 / (x.2 + x.1);
                    let mut p = (x.2 * (x.2 / (x.2 + x.1)).ln()).exp();
                    // The chance of y or more, for the count the man reached and for each mark.
                    let mut reach = vec![];
                    for y in 0..60 {
                        reach.push(tail);
                        tail -= p;
                        p *= (x.2 + y as f64) / (y as f64 + 1.0) * q;
                    }
                    for (i, m) in marks.iter().enumerate() {
                        let at = reach.iter().position(|t| t <= m).unwrap();
                        want[i] += reach[at];
                        over[i] += (x.3 as usize >= at) as u8 as f64;
                    }
                }
            }
            println!("   upper tail, {name}: {}", (0..5).map(|i| format!("said {:.3} happened {:.3}", want[i] / n, over[i] / n)).collect::<Vec<_>>().join(", "));
        }
        // Minutes played afterwards against minutes before, by matches missed in a row: fitted on seasons before each year.
        let none = [1.0; 6];
        let mut r = Rng::new(11);
        let mut list = vec![FIRST];
        while list.len() < 300 {
            let mut x = |lo: f64, hi: f64| (lo.ln() + (hi / lo).ln() * r.f()).exp();
            let k = Setting { half_life: x(150.0, 1500.0), prior: x(4.0, 60.0), keep: 0.8, floor: x(0.5, 12.0), recent: x(0.05, 1.05) - 0.05, a: x(0.3, 8.0), b: x(0.2, 6.0), drop: x(0.1, 1.1) - 0.1 };
            // The first third changes the shape of luck only.
            let k = if list.len() < 120 { Setting { a: k.a, b: k.b, ..FIRST } } else { k };
            list.push(k);
        }
        let fades = [none, [1.0, 0.95, 0.85, 0.75, 0.65, 0.5], [1.0, 0.85, 0.7, 0.6, 0.4, 0.25]];
        let options: Vec<(Setting, [f64; 6])> = list.iter().enumerate().map(|(i, k)| (*k, if i < 120 { none } else { fades[i % 3] })).collect();
        let runs: Vec<Vec<Scored>> = options.par_iter().map(|(k, f)| all.iter().map(|c| score(c, k, f)).collect()).collect();
        let first = 2017;
        for (by, f, upto) in [("the leading men's goals, shape of luck only", (|s: &Scored| s.men) as fn(&Scored) -> f64, 120), ("the race itself, shape of luck only", |s: &Scored| s.race, 120), ("the leading men's goals", |s: &Scored| s.men, 300), ("the race itself", |s: &Scored| s.race, 300)] {
            let pick = |y: u16| (0..upto).min_by(|a, b| { let v = |g: usize| runs[g].iter().filter(|s| s.season < y).map(f).sum::<f64>(); v(*a).total_cmp(&v(*b)) }).unwrap();
            let chosen: HashMap<u16, usize> = (first..=2025).map(|y| (y, pick(y))).collect();
            let on: Vec<usize> = (0..all.len()).filter(|i| all[*i].season >= first).collect();
            let show = |g: &dyn Fn(&Scored) -> f64| {
                let (d, se) = grouped(on.iter().map(|i| (all[*i].group, g(&runs[chosen[&all[*i].season]][*i]) - g(&runs[0][*i]))));
                format!("{d:+.4} [{:+.4}, {:+.4}]", d - 1.96 * se, d + 1.96 * se)
            };
            println!("settings chosen on earlier seasons by {by}: race loss {} | leading men {}", show(&|s| s.race), show(&|s| s.men));
            println!("   for the release: {:?} {:?}", options[chosen[&2025]].0, options[chosen[&2025]].1);
            for (name, g) in [("first release", None), ("chosen", Some(&chosen))] {
                for stamp in 1..4 {
                    let v: Vec<&Scored> = on.iter().filter(|i| all[**i].stamp == stamp).map(|i| &runs[g.map_or(0, |c| c[&all[*i].season])][*i]).collect();
                    println!("   {name}, {}: race loss {:.3}, leader given {:.2}, finished top {:.2} (n {})", STAMPS[stamp].0, mean(&v.iter().map(|s| s.race).collect::<Vec<_>>()), mean(&v.iter().map(|s| s.lead.0).collect::<Vec<_>>()), mean(&v.iter().map(|s| s.lead.1 as u8 as f64).collect::<Vec<_>>()), v.len());
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn top_chance_matches_counting() {
        let men = [(10u32, 6.0, 5.0), (12, 3.0, 2.0), (8, 7.0, 6.0), (0, 1.0, 1.0)];
        let p = top_chance(&men, 0.4);
        assert!((p.iter().sum::<f64>() - 1.0).abs() < 1e-3, "{p:?}");
        let mut r = Rng::new(5);
        let mut c = [0.0; 4];
        let n = 200_000;
        for _ in 0..n {
            let t = men.map(|(s, m, k)| { let l = r.gamma_mean(k, m); let u = r.f(); let part = if u < 0.4 { ((u / 0.08) as usize as f64 + 0.5) / 5.0 } else { 1.0 } / 0.8; s + r.poisson(l * part) });
            let top = *t.iter().max().unwrap();
            let k = t.iter().filter(|x| **x == top).count() as f64;
            for i in 0..4 { if t[i] == top { c[i] += 1.0 / k / n as f64; } }
        }
        for i in 0..4 { assert!((p[i] - c[i]).abs() < 0.005, "{p:?} {c:?}"); }
    }
}
