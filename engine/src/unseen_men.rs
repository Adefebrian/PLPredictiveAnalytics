// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! The proof against overfitting for players and seasons: who starts, who leaves, who goes off, who scores and sets up,
//! final points and the goal race, on the seasons used to build them and on nine leagues nobody here had used.
use crate::coverage::{self, Case};
use crate::data::PL;
use crate::facts::Book;
use crate::lab::{Lab, grouped, p_value};
use crate::layers::Rates;
use crate::race::{self, Contest, FIRST, Setting};
use crate::shares::{ASSISTING, Blend, FLOOR, GOALS_ONLY, Record, SCORING};
use crate::unseen::{Kit, Places};
use crate::util::{HashMap, Rng, mean};
use rayon::prelude::*;

fn say(v: impl Iterator<Item = (u32, f64)>) -> String {
    let (d, se) = grouped(v);
    format!("{d:+.4} [{:+.4}, {:+.4}]", d - 1.96 * se, d + 1.96 * se)
}
fn by_year<T>(v: &[T], year: &dyn Fn(&T) -> u16, gap: &dyn Fn(&T) -> f64) -> String {
    let mut y: Vec<u16> = v.iter().map(year).collect();
    y.sort_unstable();
    y.dedup();
    y.iter().map(|y| { let g: Vec<f64> = v.iter().filter(|x| year(x) == *y).map(gap).collect(); format!("{y}: {:+.4}", mean(&g)) }).collect::<Vec<_>>().join("  ")
}
const HEAD: &str = "| Layer | Where | Cases | Gain (95%) |\n|---|---|---|---|";

/// Loss of naming the scorer (or helper) among the men who played, minutes known, from goals alone:
/// (week, season, land, everybody the average of his position, his own record). `dealt`: every goal goes to a man drawn
/// by position and minutes only, so no man's record says anything.
fn named(b: &Book, role: &HashMap<u32, u8>, lands: &[usize], assists: bool, dealt: Option<u64>) -> Vec<(u32, u16, usize, [f64; 2])> {
    let blend = Blend { chances: 0.0, prior: if assists { ASSISTING } else { SCORING }.prior / GOALS_ONLY, half_life: SCORING.half_life };
    let ours: HashMap<u32, usize> = lands.iter().flat_map(|l| b.club[*l].values().map(|c| (*c, *l))).collect();
    let mut all: Vec<(&crate::facts::Sheet, Option<usize>)> = b.sheets.iter().flat_map(|(c, v)| { let l = ours.get(c).copied(); v.iter().map(move |s| (s, l)) }).filter(|x| x.0.squad.iter().any(|q| q.minutes > 0.0)).collect();
    all.sort_by_key(|x| (x.0.date, x.0.squad[0].player));
    let mut r = Rng::new(dealt.unwrap_or(0));
    let mut usual = [[1.0, 60.0], [4.0, 60.0], [10.0, 60.0], [20.0, 60.0]];
    let mut book: HashMap<u32, Record> = HashMap::default();
    let mut out = vec![];
    for day in all.chunk_by(|a, b| a.0.date == b.0.date) {
        let mut learnt = vec![];
        for (s, land) in day {
            let men: Vec<&crate::facts::Seen> = s.squad.iter().filter(|q| q.minutes > 0.0).collect();
            // The half-life counts league matches: 380 of them in about 280 days.
            let now = s.date as f64 / 1.04 * 380.0 / 365.25;
            let of = |q: &crate::facts::Seen| role.get(&q.player).copied().unwrap_or(2) as usize;
            let w: Vec<[f64; 2]> = men.iter().map(|q| { let u = usual[of(q)]; let u = u[0] / u[1]; [u, book.get(&q.player).map_or(u, |r| r.rate(now, &blend, u))].map(|x| (x + FLOOR) * q.minutes as f64) }).collect();
            let sum = [0, 1].map(|k| w.iter().map(|x| x[k]).sum::<f64>());
            let mut hits: Vec<f64> = men.iter().map(|q| if assists { q.assists } else { q.goals } as f64).collect();
            if dealt.is_some() {
                let n = hits.iter().sum::<f64>() as usize;
                hits.fill(0.0);
                for _ in 0..n { let mut u = r.f() * sum[0]; let i = w.iter().position(|x| { u -= x[0]; u <= 0.0 }).unwrap_or(0); hits[i] += 1.0 }
            }
            if let Some(l) = land { for (h, w) in hits.iter().zip(&w) { for _ in 0..*h as usize { out.push((*l as u32 * 100_000 + s.date as u32 / 7, s.season, *l, [0, 1].map(|k| -(w[k] / sum[k]).ln()))) } } }
            learnt.extend(men.iter().zip(hits).map(|(q, h)| (q.player, of(q), q.minutes as f64 / 90.0, h, now)));
        }
        for (p, role, t, h, now) in learnt { usual[role][0] += h; usual[role][1] += t; book.entry(p).or_default().add(now, blend.half_life, t, h, 0.0) }
    }
    out
}

/// Chance to score (or set up) at least one goal, said before the match: his start chance, usual minutes, his record of
/// goals and the goals the match model expects.
fn before(lab: &Lab, b: &Book, rates: &Rates, said: &[crate::health::Said], assists: bool) -> Vec<(f64, bool, u32)> {
    let mut goals: HashMap<(i32, u32), f64> = HashMap::default();
    for (k, r) in lab.keys.iter().zip(rates) {
        let f = lab.slate(k).f;
        for (c, r) in [(f.home, r[0]), (f.away, r[1])] { if let Some(id) = b.club[k.land].get(&c) { goals.insert((f.date, *id), r.exp()); } }
    }
    let mut career: HashMap<u32, Vec<(i32, f64, f64)>> = HashMap::default();
    let hit = |q: &crate::facts::Seen| if assists { q.assists } else { q.goals } as f64;
    for s in b.sheets.values().flatten() { for q in s.squad.iter().filter(|q| q.minutes > 0.0) { career.entry(q.player).or_default().push((s.date, q.minutes as f64 / 90.0, hit(q))) } }
    let clubs: HashMap<usize, Vec<u32>> = said.iter().map(|x| x.land).collect::<std::collections::BTreeSet<_>>().into_iter().map(|l| (l, b.club[l].values().copied().collect())).collect();
    let role = race::roles();
    // Average rates by position, goals with a named man, and minutes of starters and others: the league's last two seasons.
    type Usual = ([f64; 4], f64, [[f64; 2]; 4]);
    let usual: HashMap<(usize, u16), Usual> = said.iter().map(|x| (x.land, x.season)).collect::<std::collections::BTreeSet<_>>().into_iter().map(|(l, y)| {
        let (mut h, mut t, mut g, mut m) = ([0.5; 4], [100.0; 4], 1.0, [[[1.0, 1.0]; 2]; 4]);
        for s in clubs[&l].iter().flat_map(|c| b.sheets.get(c).into_iter().flatten()).filter(|s| s.season < y && s.season + 2 >= y) { for q in s.squad.iter().filter(|q| q.minutes > 0.0) {
            let r = role.get(&q.player).copied().unwrap_or(2) as usize;
            h[r] += hit(q); t[r] += q.minutes as f64 / 90.0; g += q.goals as f64;
            let e = &mut m[r][!q.started as usize];
            e[0] += q.minutes as f64; e[1] += 1.0;
        } }
        ((l, y), ([0, 1, 2, 3].map(|r| h[r] / t[r]), 0.97 * h.iter().sum::<f64>() / g, m.map(|x| x.map(|x| x[0] / x[1]))))
    }).collect();
    let prior = SCORING.prior / GOALS_ONLY;
    let mut out = vec![];
    for side in said.chunk_by(|a, b| a.club == b.club && a.date == b.date) {
        let x = &side[0];
        let Some(goals) = goals.get(&(x.date, x.club)) else { continue };
        let (rate, share, mins) = &usual[&(x.land, x.season)];
        let w: Vec<[f64; 2]> = side.iter().map(|q| {
            let (mut n, mut h) = (0.0, 0.0);
            for (d, t, x) in career.get(&q.player).into_iter().flatten().filter(|c| c.0 < q.date) { let k = 0.5f64.powf((q.date - d) as f64 * 1.04 / SCORING.half_life); n += k * t; h += k * x }
            let r = (prior * rate[q.role as usize] + h) / (prior + n) + FLOOR;
            mins[q.role as usize].map(|m| r * m)
        }).collect();
        let all: f64 = side.iter().zip(&w).map(|(q, w)| q.start * w[0] + q.enter * w[1]).sum();
        let sheet = b.sheets[&x.club].iter().find(|s| s.date == x.date).unwrap();
        for (q, w) in side.iter().zip(&w) {
            let p = |w: f64| 1.0 - (-goals * share * w / all).exp();
            out.push((q.start * p(w[0]) + q.enter * p(w[1]), sheet.squad.iter().any(|s| s.player == q.player && hit(s) > 0.0), q.land as u32 * 100_000 + q.date as u32 / 7));
        }
    }
    out
}

/// Leagues and seasons in which every club met every other once at home and once away.
fn plain(lab: &Lab, at: &[usize]) -> Vec<(usize, u8, u16)> {
    let mut out = vec![];
    for l in at { for y in 2014..=2025u16 {
        let s = lab.lands[*l].d.season_slate(y, PL);
        let mut pairs: Vec<(u16, u16)> = s.iter().map(|x| (x.0.home, x.0.away)).collect();
        pairs.sort_unstable();
        pairs.dedup();
        let mut clubs: Vec<u16> = pairs.iter().flat_map(|x| [x.0, x.1]).collect();
        clubs.sort_unstable();
        clubs.dedup();
        if clubs.len() >= 12 && pairs.len() == s.len() && pairs.len() == clubs.len() * (clubs.len() - 1) { out.push((*l, PL, y)) }
    } }
    out
}

fn leader(name: &str, v: &[Contest], k: &Setting) {
    for (stamp, when) in [(1, "1 November"), (2, "26 December"), (3, "1 March")] {
        let s: Vec<(u32, f64, f64)> = v.iter().filter(|c| c.stamp == stamp).map(|c| { let x = race::score(c, k, &[1.0; 6]); (c.group, x.lead.0, x.share) }).collect();
        println!("{name}, {when}: {} races, leader given {:.3}, finished top {:.3}, a shared top split; gap {}", s.len(), mean(&s.iter().map(|x| x.1).collect::<Vec<_>>()), mean(&s.iter().map(|x| x.2).collect::<Vec<_>>()), say(s.iter().map(|x| (x.0, x.1 - x.2))));
    }
}

pub fn run(dealt: Option<u64>) {
    let clock = std::time::Instant::now();
    let p = Places::new(None);
    let (b, r) = (&p.book, crate::health::Records::load());
    if let Some(s) = dealt { println!("WHAT HAPPENED IS DEALT OUT AT RANDOM, seed {s}: whatever gains here is broken") }
    println!("{HEAD}");
    // Who starts: seasons used while building it, then the nine leagues.
    let mut kept = vec![];
    for (place, lands, years) in [("tuned", vec![0], 2019..=2024u16), ("unseen", p.at.clone(), 2017..=2025)] {
        let (steps, mut said) = crate::health::unseen(b, &lands, years, dealt);
        said.sort_by_key(|x| (x.club, x.date, x.player));
        for k in 1..8 {
            if dealt.is_some() && ![1, 4].contains(&k) { continue }
            // Dealt out, the model may not use what is not learned (who leaves, ten men a side); it stands against no knowledge.
            let from = if dealt.is_some() { 0 } else { k - 1 };
            println!("| starts: {} | {place} | {} | {} |", crate::health::STEPS[k], steps.len(), say(steps.iter().map(|x| (x.0, x.4[k] - x.4[from]))));
        }
        if dealt.is_none() {
            println!("| starts: all steps against season totals | {place} | {} | {} |", steps.len(), say(steps.iter().map(|x| (x.0, x.4[7] - x.4[1]))));
            println!("| starts, by season | {place} | | {} |", by_year(&steps, &|x| x.1, &|x| x.4[7] - x.4[1]));
            let good = lands.iter().filter(|l| { let v: Vec<f64> = steps.iter().filter(|x| x.2 == **l).map(|x| x.4[7] - x.4[1]).collect(); mean(&v) < 0.0 }).count();
            println!("| starts, leagues in which it gains | {place} | | {good} of {} |", lands.len());
        }
        kept.push((place, steps, said));
    }
    eprintln!("starts {:?}", clock.elapsed());
    for (place, lands, years) in [("tuned", vec![0], 2019..=2024u16), ("unseen", p.at.clone(), 2017..=2025)] {
        let v = crate::moves::unseen(b, &r, &lands, years, dealt);
        let mut i = 0u32;
        let rows: Vec<(u32, f64)> = v.iter().map(|x| { i += 1; (x.1 as u32 * 1_000_000 + x.0 as u32 * 1000 + i % 1000, x.2[1] - x.2[0]) }).collect();
        println!("| who leaves in January, against one rate for all | {place} | {} | {} |", v.len(), say(rows.into_iter()));
        if dealt.is_none() { println!("| who leaves in January, by season | {place} | | {} |", by_year(&v, &|x| x.0, &|x| x.2[1] - x.2[0])); crate::calib::table(&format!("leaves in January, {place}"), &v.iter().enumerate().map(|(i, x)| (x.3, x.4, x.1 as u32 * 1_000_000 + x.0 as u32 * 1000 + i as u32 % 1000)).collect::<Vec<_>>()) }
    }
    eprintln!("January {:?}", clock.elapsed());
    let code = |c: &str| crate::facts::CODES.iter().position(|x| *x == Some(c)).or_else(|| crate::elsewhere::NINE.iter().position(|n| n.0 == c).map(|i| p.at[i]));
    let sides = crate::subs::load_of(2020, &code);
    for (place, lands, years) in [("tuned", vec![0], 2023..=2024u16), ("unseen", p.at.clone(), 2022..=2025)] {
        let v = crate::subs::unseen(b, &sides, &lands, years, dealt);
        for (k, name) in crate::subs::LAWS.iter().enumerate() {
            if dealt.is_some() && k < 2 { continue }
            println!("| changes: {name}, a side | {place} | {} | {} |", v.len(), say(v.iter().map(|x| (x.0, x.3[k][1] - x.3[k][0]))));
            if dealt.is_none() { println!("| changes: {name}, by season | {place} | | {} |", by_year(&v, &|x| x.1, &|x| x.3[k][1] - x.3[k][0])) }
        }
    }
    eprintln!("changes {:?}", clock.elapsed());
    let role = race::roles();
    for (what, assists) in [("who scored", false), ("who set it up", true)] {
        let v = named(b, &role, &[vec![0, 2, 3, 4, 5], p.at.clone()].concat(), assists, dealt);
        for (place, lands, from) in [("tuned: Premier League", vec![0], 2016), ("the other known leagues", vec![2, 3, 4, 5], 2016), ("unseen", p.at.clone(), 2016)] {
            let x: Vec<_> = v.iter().filter(|x| lands.contains(&x.2) && x.1 >= from && !(x.2 == 0 && x.1 > 2024)).collect();
            println!("| {what}, his record of goals against his position | {place} | {} | {} |", x.len(), say(x.iter().map(|x| (x.0, x.3[1] - x.3[0]))));
            if dealt.is_none() { println!("| {what}, by season | {place} | | {} |", by_year(&x, &|x| x.1, &|x| x.3[1] - x.3[0])) }
        }
    }
    eprintln!("scorers {:?}", clock.elapsed());
    if dealt.is_some() { return }

    println!("\n## Calibration on matches to come");
    let (_, k14): (Kit, Kit) = p.kits();
    let (rates, model) = k14.model();
    for (place, steps, said) in &kept {
        for (name, near) in [("next match", true), ("2 to 15 matches ahead", false)] { crate::calib::table(&format!("starts, {name}, {place}"), &steps.iter().filter(|x| (x.3 == 1) == near).map(|x| (x.5, x.6, x.0)).collect::<Vec<_>>()) }
        crate::calib::table(&format!("comes on, {place}"), &said.iter().map(|q| (q.enter, q.entered, q.land as u32 * 100_000 + q.date as u32 / 7)).collect::<Vec<_>>());
        for (what, assists) in [("scores", false), ("sets one up", true)] { crate::calib::table(&format!("{what}, said before the match, {place}"), &before(&p.wide, b, &rates, said, assists)) }
    }
    eprintln!("calibration {:?}", clock.elapsed());

    // Final points and places.
    let list = plain(&p.wide, &p.at);
    println!("\n## Final points: {} league seasons, {}", list.len(), p.at.iter().map(|l| format!("{} {}", p.wide.lands[*l].name, list.iter().filter(|x| x.0 == *l).count())).collect::<Vec<_>>().join(", "));
    let cases: Vec<Case> = coverage::cases(&p.wide, &model, b, &list);
    let none = crate::season::Spread { widen: 0.0, jump: 0.0, drift: 0.0 };
    let (v0, now, bare) = (coverage::play(&cases, 0, none, 4000), coverage::play(&cases, 2, crate::outlook::SPREAD, 4000), coverage::play(&cases, 2, none, 4000));
    for (n, v) in [("v0", &v0), ("as released", &now)] {
        coverage::report(n, v);
        let all: Vec<&coverage::Replay> = v.iter().collect();
        println!("{n}: 50% range holds {:.1}%, 80% {:.1}%, 90% {:.1}%", coverage::inside(&all, 0.25, 0.75), coverage::inside(&all, 0.1, 0.9), coverage::inside(&all, 0.05, 0.95));
    }
    coverage::against("as released against v0", &v0, &now);
    coverage::against("doubt about strengths against none", &bare, &now);
    println!("final points by season, as released against v0: {}", by_year(&(0..now.len()).collect::<Vec<_>>(), &|i| now[*i].season, &|i| mean(&now[*i].crps) - mean(&v0[*i].crps)));
    eprintln!("seasons {:?}", clock.elapsed());

    // The goal race.
    println!("\n## The leader of a race");
    let known = p.known.book();
    let old: Vec<Case> = {
        let m = crate::model::Model::fit(&p.known);
        let list: Vec<(usize, u8, u16)> = [0, 2, 3, 4, 5].iter().flat_map(|l| (2015..=2024u16).filter(move |y| (*l == 0 || *y <= 2023) && !(*l == 5 && *y == 2019)).map(move |y| (*l, PL, y))).collect();
        coverage::cases(&p.known, &m, &known, &list)
    };
    for (what, assists) in [("goals", false), ("assists", true)] {
        let k = |x: (f64, f64)| Setting { a: x.0, b: x.1, ..FIRST };
        let used = k(crate::impact::REST[assists as usize]);
        let (five, nine) = (race::contests(&known, &old, assists, false, None), race::contests(b, &cases, assists, false, None));
        leader(&format!("most {what}, known leagues"), &five, &used);
        leader(&format!("most {what}, unseen leagues"), &nine, &used);
        let other = if assists { k((0.4, 0.75)) } else {
            let grid: Vec<(f64, f64)> = [0.4, 1.0, 2.0, 4.0, 8.0].iter().flat_map(|a| [0.2, 0.75, 1.5, 3.0, 6.0].map(|b| (*a, b))).collect();
            let loss: Vec<f64> = grid.par_iter().map(|x| five.iter().map(|c| race::score(c, &k(*x), &[1.0; 6]).race).sum::<f64>()).collect();
            let best = (0..grid.len()).min_by(|a, b| loss[*a].total_cmp(&loss[*b])).unwrap();
            println!("candidate 153, chosen on the known leagues: {:?}", grid[best]);
            k(grid[best])
        };
        for (place, v) in [("known (used to choose)", &five), ("unseen", &nine)] {
            for (name, f) in [("the race", (|s: &race::Scored| s.race) as fn(&race::Scored) -> f64), ("the leading men's own counts", |s| s.men)] {
                let rows: Vec<(u32, f64)> = v.iter().map(|c| (c.group, f(&race::score(c, &other, &[1.0; 6])) - f(&race::score(c, &used, &[1.0; 6])))).collect();
                let (d, se) = grouped(rows.iter().copied());
                println!("most {what}, {} against the one in use, {name}, {place}: {}, p {:.1e}", if assists { "the first release's scatter" } else { "candidate 153" }, say(rows.into_iter()), p_value(d / se));
            }
        }
        if !assists { leader("most goals, unseen leagues, candidate 153", &nine, &other) }
    }
    eprintln!("races {:?}", clock.elapsed());
}
