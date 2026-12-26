// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! Whole simulated seasons that can be walked through match day by match day. After each day the
//! released model learns that day's results the way it learns real ones, and forecasts the rest.
//!
//! Which seasons are shown is a fixed rule, never a matter of taste. 20,000 pairs of seasons (one per
//! division) are played. A season's distance is the average over clubs of ((final points - average
//! final points) / spread)^2, averaged over the two divisions. The first journey is the season with
//! the smallest distance. The rest are ranked by distance, cut into equal groups, and the middle
//! season of each group is taken.
use crate::coverage::targets;
use crate::data::{CH, Fixture, Match, PL, Stats};
use crate::impact::REST;
use crate::matchstats::{KINDS, OFF, SAVED, scripts};
use crate::outlook::{self, Division, SPREAD};
use crate::season::{Decided, Engine, Goals, Outcome, Race, Strengths, Tie, Tilt, rank_now};
use crate::util::{HashMap, Rng, date_string, mean};
use crate::world::{Plan, World};
use rayon::prelude::*;
use serde_json::{Value, json};
use std::sync::Arc;

const POOL: usize = 20_000;
/// Days after the last league match on which the eliminators, both semi-final legs and the final
/// are placed. Assumed: the EFL had not published the 2027 dates when this was written.
const TIES: [i32; 4] = [7, 11, 15, 28];

/// Chances of one club from one evening on.
#[derive(Clone, Copy, Debug, Default)]
pub struct Row {
    pub place: usize,
    pub points: i16,
    pub goals: [i16; 2],
    pub title: f64,
    pub drop: f64,
    pub top4: f64,
    pub up: f64,
    pub mean: f64,
}

/// Places by counting `sims` seasons; places seen under 40 times come from leaned seasons, and one
/// that even those never reach continues the fall of its neighbours. Zero only when impossible.
/// `leans` keeps each club's lean from evening to evening, so it need not be found anew.
pub fn chances(e: &Engine, sims: usize, seed: u64, leans: &mut HashMap<(usize, bool), Tilt>) -> Vec<Row> {
    const THIN: f64 = 40.0;
    let (n, comp) = (e.race.clubs.len(), e.race.comp);
    let parts = e.run(sims, seed, || (vec![vec![0.0; n]; n], vec![[0.0; 2]; n], vec![0.0; n]), |a, _, o| {
        let winner = o.bracket.as_ref().map(|b| b[4].winner);
        for (k, c) in o.order.iter().enumerate() {
            a.0[*c as usize][k] += 1.0;
            a.1[k][0] += 1.0;
            a.1[k][1] += (winner == Some(*c)) as u8 as f64;
            a.2[*c as usize] += o.table[*c as usize].points as f64;
        }
    });
    let mut seen = vec![vec![0.0; n]; n];
    let (mut wins, mut points) = (vec![[0.0; 2]; n], vec![0.0; n]);
    for p in &parts {
        for c in 0..n {
            seen[c].iter_mut().zip(&p.0[c]).for_each(|(a, b)| *a += b);
            points[c] += p.2[c] / sims as f64;
            wins[c][0] += p.1[c][0];
            wins[c][1] += p.1[c][1];
        }
    }
    let can: Vec<Vec<bool>> = (0..n).map(|c| (0..n).map(|k| e.can_finish_within(c, k + 1) && e.can_finish_from(c, k + 1)).collect()).collect();
    let mut places: Vec<Vec<f64>> = seen.iter().map(|v| v.iter().map(|k| k / sims as f64).collect()).collect();
    let jobs: Vec<(usize, bool)> = (0..n).flat_map(|c| [(c, true), (c, false)]).filter(|(c, up)| {
        let top = (0..n).max_by(|a, b| seen[*c][*a].total_cmp(&seen[*c][*b])).unwrap();
        (0..n).any(|k| k != top && (k < top) == *up && can[*c][k] && seen[*c][k] < THIN)
    }).collect();
    let found: Vec<(Vec<(f64, f64, usize)>, Tilt)> = jobs.par_iter().map(|(c, up)| {
        let from = leans.get(&(*c, *up)).cloned().unwrap_or(Tilt { club: *c, pull: vec![0.0; n], shift: 0.0 });
        e.rare_from(from, 120, *up, 60, seed ^ (*c as u64 * 2 + *up as u64 + 77), &|o| (0..n).map(|k| o.order[k] as usize == *c).collect())
    }).collect();
    let mut leaned = vec![];
    for (j, (v, t)) in jobs.iter().zip(found) {
        leaned.push(v);
        leans.insert(*j, t);
    }
    for c in 0..n {
        for k in (0..n).filter(|k| can[c][*k] && seen[c][*k] < THIN) {
            let best = jobs.iter().zip(&leaned).filter(|(j, _)| j.0 == c).map(|(_, v)| v[k]).filter(|v| v.2 >= 5).min_by(|a, b| (a.1 / a.0).total_cmp(&(b.1 / b.0)));
            if let Some(v) = best { places[c][k] = v.0 }
        }
        // Outward from the club's most likely place, so a gap always has two filled neighbours behind it.
        let top = (0..n).max_by(|a, b| places[c][*a].total_cmp(&places[c][*b])).unwrap();
        for k in (0..top).rev().chain(top + 1..n) {
            if can[c][k] && places[c][k] == 0.0 {
                let near = if k < top { k + 1 } else { k - 1 };
                let next = if k < top { (k + 2).min(n - 1) } else { k.saturating_sub(2) };
                let fall = if next != near && places[c][next] > 0.0 { (places[c][near] / places[c][next]).min(0.3) } else { 0.1 };
                places[c][k] = (places[c][near] * fall).max(1e-15);
            }
        }
    }
    outlook::balance(&mut places);
    let now = rank_now(e);
    (0..n).map(|c| {
        let l = e.now()[c];
        let span = |a: usize, b: usize| places[c][a..b].iter().sum::<f64>();
        // A place's usual rate of winning the play-offs, for clubs of this division.
        let through: f64 = if comp == CH { (2..8).map(|k| places[c][k] * (wins[k][1] / wins[k][0]).max(1e-3)).sum() } else { 0.0 };
        Row {
            place: now.iter().position(|x| *x as usize == c).unwrap() + 1, points: l.points, goals: [l.goals, l.goals - l.diff],
            title: span(0, 1), drop: span(n - 3, n), top4: span(0, 4), up: span(0, 2) + through, mean: points[c],
        }
    }).collect()
}

/// One division on its way through a season already played out in `done`.
struct Walk<'a> {
    w: &'a World,
    comp: u8,
    race: Race,
    snap: crate::model::Snapshot<'static>,
    goals: Arc<Goals>,
    shape: crate::score::Shape,
    rows: Vec<Row>,
    leans: HashMap<(usize, bool), Tilt>,
    next: usize,
}
impl Walk<'_> {
    fn engine(&self) -> Engine {
        let mut t = targets(&self.race, 2026, &|f, a| self.snap.say(f, a));
        if !crate::release::as_v2() { t.0 = crate::centre::centre(&self.snap.filters[0], &self.race, SPREAD, &t.0, self.shape) }
        Engine::new(self.race.clone(), Strengths::new(&self.snap.filters[0], &self.race, SPREAD, t.0, t.1, t.2, self.goals.clone()))
    }
    /// The evening after `rows` were played.
    fn follow(&mut self, rows: &[Match], day: i32) {
        self.race.today = day + 1;
        self.snap.follow(rows, &self.race);
    }
}

/// Everything recorded about a match that did not happen: its shots, given the score.
fn shots(w: &World, f: &Fixture, rates: [f64; 2], score: (u8, u8), minutes: &[f64], r: &mut Rng) -> Stats {
    let mut goals: Vec<(u8, u8)> = [score.0, score.1].iter().enumerate().flat_map(|(s, k)| (0..*k).map(move |_| s as u8)).map(|s| (r.pick(minutes) as u8, s)).collect();
    goals.sort();
    let sc = scripts(&goals, &[]);
    let mut out = Stats { shots: [0.0; 2], on_target: [0.0; 2], corners: [0.0; 2], fouls: [0.0; 2], yellows: [0.0; 2], reds: [0.0; 2] };
    let drawn = w.counts.both([0, 1].map(|s| {
        let habit = w.habits.get(&if s == 0 { f.home } else { f.away }).copied().unwrap_or([1.0; KINDS]);
        std::array::from_fn(|k| habit[k] * w.counts.mean(k, rates[s], rates[1 - s], s == 0, &sc[s]))
    }), r).0;
    for (s, y) in drawn.iter().enumerate() {
        out.on_target[s] = (y[SAVED] + if s == 0 { score.0 } else { score.1 } as u32) as f32;
        out.shots[s] = out.on_target[s] + y[OFF] as f32;
    }
    out
}

/// A season of one division: what happened, and the scoring rates of its matches.
fn play(e: &Engine, seed: u64) -> (Outcome, Vec<[f64; 2]>) {
    let mut rates = vec![];
    let o = e.watch(&mut Rng::new(seed), None, |_, l| rates.push(l));
    (o, rates)
}
fn seed_of(seed: u64, comp: u8) -> u64 {
    seed * 2 + comp as u64
}

/// Seeds and share of less ordinary seasons, by the rule above.
pub fn chosen(e: [&Engine; 2], count: usize) -> Vec<(u64, f64)> {
    let far: Vec<Vec<f64>> = e.iter().map(|e| {
        let points: Vec<Vec<f64>> = (0..POOL as u64).into_par_iter().map(|i| e.season(&mut Rng::new(seed_of(i, e.race.comp)), None).table.iter().map(|l| l.points as f64).collect()).collect();
        let n = e.race.clubs.len();
        let (m, v): (Vec<f64>, Vec<f64>) = (0..n).map(|c| {
            let x: Vec<f64> = points.iter().map(|p| p[c]).collect();
            let m = mean(&x);
            (m, mean(&x.iter().map(|x| (x - m).powi(2)).collect::<Vec<_>>()))
        }).unzip();
        points.iter().map(|p| (0..n).map(|c| (p[c] - m[c]).powi(2) / v[c]).sum::<f64>() / n as f64).collect()
    }).collect();
    let mut order: Vec<usize> = (0..POOL).collect();
    order.sort_by(|a, b| (far[0][*a] + far[1][*a]).total_cmp(&(far[0][*b] + far[1][*b])).then(a.cmp(b)));
    let rest = count.saturating_sub(1);
    std::iter::once(0).chain((0..rest).map(|k| 1 + (2 * k + 1) * (POOL - 1) / (2 * rest))).take(count).map(|at| (order[at] as u64, (POOL - 1 - at) as f64 / POOL as f64)).collect()
}

/// Goals and assists of every player when the season ends, handing each goal of the season to a
/// player by his share in that match and his luck this season.
fn totals(w: &World, comp: u8, plans: &HashMap<(u16, u16), &Plan>, race: &Race, scores: &[(u8, u8)], r: &mut Rng) -> [HashMap<usize, u32>; 2] {
    let mut left: HashMap<usize, [f64; 2]> = HashMap::default();
    let plan = |m: &crate::season::Left| plans[&(race.clubs[m.h as usize], race.clubs[m.a as usize])];
    let seen = |p: &Plan, q: &crate::appear::Profile| p.clock.spells(q).iter().map(|s| s.0 * s.2).sum::<f64>();
    for m in &race.left {
        let p = plan(m);
        for s in 0..2 {
            for (i, q) in p.squad[s].iter().zip(&p.who[s]) {
                let e = left.entry(*i).or_default();
                (0..2).for_each(|k| e[k] += p.rates[s] * q.share[k] * seen(p, q));
            }
        }
    }
    let mut men: Vec<usize> = left.keys().copied().collect();
    men.sort();
    let luck: HashMap<usize, [f64; 2]> = men.iter().map(|i| (*i, [0, 1].map(|k| r.gamma_mean(REST[k].0 + REST[k].1 * left[i][k], 1.0)))).collect();
    let mut out: [HashMap<usize, u32>; 2] = [0, 1].map(|k| men.iter().map(|i| { let p = &w.roster.players[*i]; (*i, if k == 0 { p.goals } else { p.assists.unwrap_or(0) }) }).collect());
    for (m, x) in race.left.iter().zip(scores) {
        let p = plan(m);
        for (s, goals) in [x.0, x.1].into_iter().enumerate() {
            let weight = |k: usize| p.squad[s].iter().zip(&p.who[s]).map(|(i, q)| q.share[k] * seen(p, q) * luck[i][k]).collect::<Vec<f64>>();
            let sum = |k: usize| p.who[s].iter().map(|q| q.share[k] * seen(p, q)).sum::<f64>();
            let ((a, named), (b, helped)) = ((weight(0), sum(0)), (weight(1), sum(1)));
            for _ in 0..goals {
                // The rest are own goals, and goals without a helper.
                if r.f() >= named { continue }
                let man = r.pick(&a);
                *out[0].get_mut(&p.squad[s][man]).unwrap() += 1;
                if comp == PL && r.f() < helped / named {
                    let mut b = b.clone();
                    b[man] = 0.0;
                    *out[1].get_mut(&p.squad[s][r.pick(&b)]).unwrap() += 1;
                }
            }
        }
    }
    out
}

/// Four digits, never turning a chance into zero or a near-certainty into one.
fn short(p: f64) -> f64 {
    let q: f64 = format!("{p:.4e}").parse().unwrap();
    if q >= 1.0 && p < 1.0 { p } else { q }
}

fn journey(w: &World, plans: &HashMap<(u16, u16), &Plan>, now: [&Division; 2], id: usize, seed: u64, typical: f64, sims: usize) -> Value {
    let slug = |c: u16| w.d.registry[c as usize].slug.clone();
    let goals = now[0].engine.s.goals();
    let done: Vec<(Outcome, Vec<[f64; 2]>)> = now.iter().map(|v| play(&v.engine, seed_of(seed, v.comp))).collect();
    // Day 0 is the release forecast itself.
    let mut walks: Vec<Walk> = now.iter().map(|v| {
        let first = rank_now(&v.engine);
        let rows = (0..v.places.len()).map(|c| {
            let l = v.engine.now()[c];
            let all: f64 = v.points[c].iter().map(|x| *x as f64).sum();
            Row {
                place: first.iter().position(|x| *x as usize == c).unwrap() + 1, points: l.points, goals: [l.goals, l.goals - l.diff],
                title: v.events[c][0].p, top4: v.events[c][1].p, up: v.events[c][6].p, drop: v.events[c][outlook::DROP].p,
                mean: v.points[c].iter().enumerate().map(|(k, x)| k as f64 * *x as f64).sum::<f64>() / all,
            }
        }).collect();
        Walk { w, comp: v.comp, race: v.engine.race.clone(), snap: w.mornings[v.comp as usize].clone(), goals: goals.clone(), shape: w.shape, rows, leans: HashMap::default(), next: 0 }
    }).collect();
    let mut r = Rng::new(seed ^ 0x70AD);
    let mut dates: Vec<i32> = now.iter().flat_map(|v| v.engine.race.left.iter().map(|m| m.date)).collect();
    let end = now[1].engine.race.left.last().unwrap().date;
    let bracket = done[1].0.bracket.unwrap();
    dates.extend(TIES.map(|k| end + k));
    dates.sort();
    dates.dedup();
    let (mut results, mut days) = (vec![], vec![]);
    let day = |walks: &[Walk], date: i32, results: &[Value], days: &mut Vec<Value>| {
        let clubs: serde_json::Map<String, Value> = walks.iter().flat_map(|k| k.rows.iter().enumerate().map(|(c, x)| {
            let mut o = json!({ "position": x.place, "points": x.points, "goals_for": x.goals[0], "goals_against": x.goals[1], "title": short(x.title), "relegation": short(x.drop), "points_mean": (x.mean * 100.0).round() / 100.0 });
            if k.comp == PL { o["top4"] = json!(short(x.top4)) } else { o["promotion"] = json!(short(x.up)) }
            (slug(k.race.clubs[c]), o)
        }).collect::<Vec<_>>()).collect();
        days.push(json!({ "day": days.len(), "date": date_string(date), "played": results.len(), "clubs": clubs }));
    };
    day(&walks, w.today, &results, &mut days);
    for date in dates {
        for (k, (o, rates)) in walks.iter_mut().zip(&done) {
            let mut rows = vec![];
            while k.race.left.first().is_some_and(|m| m.date == date) {
                let m = k.race.left.remove(0);
                let (i, x) = (k.next, o.scores[k.next]);
                k.next += 1;
                k.race.played.push((m.h, m.a, x.0, x.1));
                let f = Fixture { date, season: 2026, comp: k.comp, home: k.race.clubs[m.h as usize], away: k.race.clubs[m.a as usize], mw: m.mw, playoff: false, neutral: false };
                let p = plans[&(f.home, f.away)];
                rows.push(Match { f, hg: x.0, ag: x.1, half: None, stats: Some(shots(k.w, &f, rates[i], x, &p.anatomy.by_minute, &mut r)), xg: None });
                results.push(json!({ "fixture_id": p.id, "home": x.0, "away": x.1 }));
            }
            let tie = (k.comp == CH).then(|| TIES.iter().position(|t| end + t == date)).flatten();
            if rows.is_empty() && tie.is_none() {
                continue;
            }
            if let Some(t) = tie {
                // One leg per tie on its day; extra-time goals stay in the last leg.
                let (ties, leg): (&[Tie], usize) = match t { 0 => (&bracket[..2], 0), 1 => (&bracket[2..4], 0), 2 => (&bracket[2..4], 1), _ => (&bracket[4..], 0) };
                for b in ties {
                    let l = b.legs[leg];
                    let f = Fixture { date, season: 2026, comp: CH, home: k.race.clubs[l.0 as usize], away: k.race.clubs[l.1 as usize], mw: 0, playoff: true, neutral: t == 3 };
                    let rate = k.snap.say(&f, [crate::model::TIE; 2]).map(f64::exp);
                    let minutes = &plans.values().next().unwrap().anatomy.by_minute;
                    rows.push(Match { f, hg: l.2, ag: l.3, half: None, stats: Some(shots(k.w, &f, rate, (l.2, l.3), minutes, &mut r)), xg: None });
                }
            }
            k.follow(&rows, date);
            let e = k.engine();
            if !k.race.left.is_empty() {
                k.rows = chances(&e, sims, seed ^ ((date as u64) << 24) ^ k.comp as u64, &mut k.leans);
                continue;
            }
            // The table is final: only the play-offs are still open.
            let n = o.order.len();
            let winner = (k.comp == CH).then(|| match tie {
                None => e.playoff_chances(&o.order, &[], None, 100_000, &mut r),
                Some(0) => e.playoff_chances(&o.order, &bracket[..2], None, 100_000, &mut r),
                Some(1) => e.playoff_chances(&o.order, &bracket[..2], Some([2, 3].map(|i: usize| (bracket[i].legs[0].2, bracket[i].legs[0].3))), 100_000, &mut r),
                Some(2) => e.playoff_chances(&o.order, &bracket[..4], None, 100_000, &mut r),
                _ => e.playoff_chances(&o.order, &bracket, None, 1, &mut r),
            });
            k.rows = (0..n).map(|c| {
                let (l, at) = (o.table[c], o.order.iter().position(|x| *x as usize == c).unwrap());
                let yes = |b: bool| b as u8 as f64;
                Row { place: at + 1, points: l.points, goals: [l.goals, l.goals - l.diff], title: yes(at == 0), drop: yes(at >= n - 3), top4: yes(at < 4), up: if at < 2 { 1.0 } else { winner.as_ref().map_or(0.0, |v| v[c]) }, mean: l.points as f64 }
            }).collect();
        }
        day(&walks, date, &results, &mut days);
    }
    let side = |c: u8| slug(now[1].engine.race.clubs[c as usize]);
    let ties: Vec<Value> = bracket.iter().map(|t| {
        let legs: Vec<Value> = t.legs.iter().skip(!t.two as usize).map(|l| json!({ "home": side(l.0), "away": side(l.1), "score": { "home": l.2, "away": l.3 } })).collect();
        json!({ "home": side(t.high), "away": side(t.low), "legs": legs, "winner": side(t.winner), "decided_by": match t.decided { Decided::Normal => "90 minutes", Decided::Extra => "extra time", Decided::Penalties => "penalties" } })
    }).collect();
    let league = |k: usize, a: usize, b: usize| done[k].0.order[a..b].iter().map(|c| slug(now[k].engine.race.clubs[*c as usize])).collect::<Vec<_>>();
    let name = ["Premier League", "Championship"];
    let mut leaders = [vec![], vec![]];
    for v in now {
        let all = totals(w, v.comp, plans, &v.engine.race, &done[v.comp as usize].0.scores, &mut Rng::new(seed_of(seed, v.comp) ^ 0x60A1));
        for (k, word) in ["goals", "assists"].into_iter().enumerate().take(if v.comp == PL { 2 } else { 1 }) {
            let mut l: Vec<(usize, u32)> = all[k].iter().map(|(a, b)| (*a, *b)).collect();
            l.sort_by(|a, b| b.1.cmp(&a.1).then(w.roster.players[a.0].name.cmp(&w.roster.players[b.0].name)));
            leaders[k].extend(l.iter().take(20).map(|(i, x)| json!({ "player": w.roster.players[*i].name, "club": slug(w.roster.players[*i].club), "competition": name[v.comp as usize], word: x })));
        }
    }
    let [scorers, helpers] = leaders;
    let mut promoted = league(1, 0, 2);
    promoted.push(side(bracket[4].winner));
    let (pl, ch) = (now[0].places.len(), now[1].places.len());
    json!({
        "id": id, "seed": seed, "typical": typical, "results": results, "days": days, "playoffs": ties,
        "outcome": {
            "champion": { name[0]: league(0, 0, 1)[0], name[1]: league(1, 0, 1)[0] },
            "relegated": { name[0]: league(0, pl - 3, pl), name[1]: league(1, ch - 3, ch) },
            "promoted": promoted,
        },
        "top_scorers": scorers, "top_assists": helpers,
    })
}

pub fn write(w: &World, plans: &[Plan], now: [&Division; 2], count: usize, sims: usize) -> Value {
    let by: HashMap<(u16, u16), &Plan> = plans.iter().map(|p| ((p.f.home, p.f.away), p)).collect();
    let list = chosen(now.map(|v| &v.engine), count);
    Value::Array(list.par_iter().enumerate().map(|(i, (seed, typical))| journey(w, &by, now, i + 1, *seed, *typical, sims)).collect())
}

/// Are chances carried through a season honest? Seasons with consecutive seeds, none chosen, each
/// asked on some evenings; on average a chance must stay what it was on day 0, and events given
/// p must happen p of the time.
pub fn check(w: &World, count: usize, sims: usize) {
    let clock = std::time::Instant::now();
    let plans = w.plans();
    let now = [PL, CH].map(|c| outlook::simulate(w, c, &plans, 40_000, 5));
    let by: HashMap<(u16, u16), &Plan> = plans.iter().map(|p| ((p.f.home, p.f.away), p)).collect();
    eprintln!("ready {:?}", clock.elapsed());
    let walks: Vec<Value> = (0..count as u64).into_par_iter().map(|i| journey(w, &by, [&now[0], &now[1]], i as usize, 1_000_000 + i, 0.0, sims)).collect();
    println!("{count} seasons with consecutive seeds, {sims} seasons per evening, {:?}", clock.elapsed());
    for (name, key, comp, of) in [("title", "title", "PL", 0), ("title", "title", "CH", 1), ("relegation", "relegation", "PL", 0), ("relegation", "relegation", "CH", 1), ("top four", "top4", "PL", 0), ("promotion", "promotion", "CH", 1)] {
        let slugs: Vec<&str> = now[of].engine.race.clubs.iter().map(|c| w.d.registry[*c as usize].slug.as_str()).collect();
        for share in [0.0, 0.25, 0.5, 0.75] {
            // (chance said, happened, season)
            let v: Vec<(f64, f64, usize)> = walks.iter().enumerate().flat_map(|(i, j)| {
                let days = j["days"].as_array().unwrap();
                let (d, last) = (&days[(share * (days.len() - 1) as f64) as usize], days.last().unwrap());
                slugs.iter().map(move |s| (d["clubs"][*s][key].as_f64().unwrap(), last["clubs"][*s][key].as_f64().unwrap(), i)).collect::<Vec<_>>()
            }).collect();
            let loss = |p: f64, y: f64| if y > 0.5 { -p.max(1e-12).ln() } else { -(1.0 - p).max(1e-12).ln() };
            let mut line = format!("{comp} {name:<10} {:>3.0}% of the days gone: loss per season {:.3}", share * 100.0, v.iter().map(|x| loss(x.0, x.1)).sum::<f64>() / count as f64);
            for (lo, hi) in [(0.0, 0.02), (0.02, 0.1), (0.1, 0.3), (0.3, 0.7), (0.7, 0.9), (0.9, 1.01)] {
                let g: Vec<&(f64, f64, usize)> = v.iter().filter(|x| x.0 >= lo && x.0 < hi).collect();
                if !g.is_empty() {
                    line += &format!(" | {:.3}/{:.3} ({})", g.iter().map(|x| x.0).sum::<f64>() / g.len() as f64, g.iter().map(|x| x.1).sum::<f64>() / g.len() as f64, g.len());
                }
            }
            println!("{line}");
        }
    }
    println!("said/happened (club-seasons) by size of the chance");
}

/// What a live mode would cost: how far one match moves a club, and how long learning it and
/// forecasting the rest takes on this machine.
pub fn pace(w: &World) {
    let clock = std::time::Instant::now();
    let plans = w.plans();
    let now = [PL, CH].map(|c| outlook::simulate(w, c, &plans, 2_000, 5));
    println!("squads and plans for {} matches, and a small first run: {:?}", plans.len(), clock.elapsed());
    let mut r = Rng::new(77);
    for v in &now {
        let race = &v.engine.race;
        let (mut moves, mut wins, mut routs) = (vec![], vec![], vec![]);
        let mut spent = std::time::Duration::ZERO;
        for (i, m) in race.left.iter().enumerate() {
            let pair = |m: &crate::season::Left| Fixture { date: m.date, season: 2026, comp: v.comp, home: race.clubs[m.h as usize], away: race.clubs[m.a as usize], mw: m.mw, playoff: false, neutral: false };
            let f = pair(m);
            let p = plans.iter().find(|p| p.f.home == f.home && p.f.away == f.away).unwrap();
            // The home club's next match against somebody else, before and after.
            let Some(next) = race.left[i + 1..].iter().find(|x| x.h == m.h && x.a != m.a) else { continue };
            let g = pair(next);
            for (score, rout) in [((r.poisson(p.rates[0]).min(9) as u8, r.poisson(p.rates[1]).min(9) as u8), false), ((5, 0), true)] {
                let mut snap = w.mornings[v.comp as usize].clone();
                let before = snap.say(&g, [1, 1]);
                let row = Match { f, hg: score.0, ag: score.1, half: None, stats: Some(shots(w, &f, p.rates, score, &p.anatomy.by_minute, &mut r)), xg: None };
                let mut after = race.clone();
                after.played.push((m.h, m.a, score.0, score.1));
                after.today = f.date + 1;
                let t = std::time::Instant::now();
                snap.follow(&[row], &after);
                spent += t.elapsed();
                let x = snap.say(&g, [0, 0]);
                let win = |l: [f64; 2]| crate::score::Grid::of(l[0].exp(), l[1].exp(), w.shape).outcome()[0];
                if rout { routs.push((win(x) - win(before)).abs()) } else {
                    moves.push((x[0] - before[0]).exp() - 1.0);
                    wins.push((win(x) - win(before)).abs());
                }
            }
        }
        let q = |mut v: Vec<f64>, p: f64| { v.sort_by(f64::total_cmp); 100.0 * crate::util::quantile(&v, p) };
        let size: Vec<f64> = moves.iter().map(|x| x.abs()).collect();
        println!("{}: {} matches with a likely result: scoring rate in the next match moves {:.1}% in the middle, {:.1}% at the 95th, {:.1}% at most; chance to win it {:.2}, {:.2}, {:.2} points; after a 5-0 win {:.2}, {:.2}, {:.2} points; learning one match {:?}",
            ["PL", "CH"][v.comp as usize], size.len(), q(size.clone(), 0.5), q(size.clone(), 0.95), q(size, 1.0), q(wins.clone(), 0.5), q(wins.clone(), 0.95), q(wins, 1.0), q(routs.clone(), 0.5), q(routs.clone(), 0.95), q(routs, 1.0), spent / (2 * moves.len()) as u32);
        for sims in [10_000, 200_000] {
            let t = std::time::Instant::now();
            chances(&v.engine, sims, 9, &mut HashMap::default());
            println!("   club chances from {sims} seasons: {:?}", t.elapsed());
        }
    }
}
