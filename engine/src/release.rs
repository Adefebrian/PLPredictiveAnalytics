// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! Writes data/forecast/v3.1 in the shape of contracts/forecast.ts.
use crate::appear::{Draw, F as FOULING, Line, Profile, Y, appear, draw_match};
use crate::data::{CH, PL, Table, root};
use crate::inplay::Match;
use crate::matchstats::{CORNERS, FOULS, KINDS, OFF, SAVED, YELLOWS, scripts};
use crate::outlook::{self, Division, EVENTS};
use crate::tempo::{self, CARD, Flow, Mark, SHOT, Tempo};
use crate::craft::{CONTACTS, CORNER, CROSS, DIRECT, OPEN, ORIGINS, PENALTY, TECHNIQUES, beta};
use crate::hands::{Craft, Hand};
use crate::pitch::{COLS, Place, ROWS};
use crate::deadball::{self, Kicks};
use crate::worth::{COUNTER_MISS, Worth};
use crate::offside::{self, Calls, WHY};
use crate::ratings;
use crate::roster::ROLES;
use crate::season::Decided;
use crate::subs;
use crate::util::{Rng, mean, quantile};
use crate::world::{self, Plan, World};
use rayon::prelude::*;
use serde_json::{Map, Value, json};
use crate::util::HashMap;

/// Each release gets its own folder; an earlier one is never written again.
const FOLDER: &str = "data/forecast/v3.2";
/// `ENGINE_V2=1` feeds the goal model the squad lists version 2 was released with.
pub fn as_v2() -> bool { std::env::var("ENGINE_V2").is_ok() }
/// Another folder for a trial run, which also leaves out the journeys, the slowest part.
pub static TRIAL: std::sync::OnceLock<String> = std::sync::OnceLock::new();
/// A folder under data/processed is a trial run: fewer fresh timelines and no journeys.
fn trial() -> bool { TRIAL.get().is_some_and(|p| p.starts_with("data/processed")) }
const DRAWS: usize = 2000;
const SIDE: [&str; 2] = ["home", "away"];
const COMP: [&str; 2] = ["Premier League", "Championship"];

/// Five significant digits; a tiny chance stays a tiny number and never becomes zero.
fn tidy(v: &mut Value) {
    match v {
        Value::Number(n) if n.is_f64() => {
            let x = n.as_f64().unwrap();
            let y: f64 = format!("{x:.4e}").parse().unwrap();
            assert!(y.is_finite() && (y != 0.0 || x == 0.0));
            *v = json!(y);
        }
        Value::Array(a) => a.iter_mut().for_each(tidy),
        Value::Object(o) => o.values_mut().for_each(tidy),
        _ => {}
    }
}
fn write(name: &str, mut v: Value) {
    tidy(&mut v);
    let path = root().join(TRIAL.get().map_or(FOLDER, String::as_str)).join(format!("{name}.json"));
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, serde_json::to_vec(&v).unwrap()).unwrap();
}

/// The names and joins of version 3.1 as it was published: live mode starts from it, so its team-sheet step must repeat it.
pub fn as_v31() -> bool { as_v2() || std::env::var("ENGINE_BASE").is_ok_and(|b| b == "v3.1") }
/// Now, as ISO time in UTC.
pub fn utc_now() -> String {
    let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs();
    format!("{}T{:02}:{:02}:{:02}Z", crate::util::date_string((t / 86400) as i32), t / 3600 % 24, t / 60 % 60, t % 60)
}

fn range(mut v: Vec<f64>) -> Value {
    let m = mean(&v);
    v.sort_by(f64::total_cmp);
    let q = |p| quantile(&v, p);
    json!({ "mean": m, "p05": q(0.05), "p25": q(0.25), "p50": q(0.5), "p75": q(0.75), "p95": q(0.95) })
}
/// The same from the weight of each minute; half-time is minute 45.
fn weighted(h: &[f32; 91]) -> Value {
    let all: f64 = h.iter().map(|x| *x as f64).sum();
    let mut c = 0.0;
    let ends: Vec<f64> = h.iter().map(|x| { c += *x as f64 / all.max(1e-12); c }).collect();
    range((0..400).map(|k| { let u = (k as f64 + 0.5) / 400.0; ends.iter().position(|e| *e >= u).unwrap_or(90) as f64 }).collect())
}
/// The same from counts by value.
fn histogram(h: &[u32]) -> Value {
    let n: f64 = h.iter().map(|x| *x as f64).sum();
    let q = |p: f64| { let mut c = 0.0; h.iter().position(|x| { c += *x as f64; c >= p * n }).unwrap() };
    json!({ "mean": h.iter().enumerate().map(|(k, x)| k as f64 * *x as f64).sum::<f64>() / n, "p05": q(0.05), "p25": q(0.25), "p50": q(0.5), "p75": q(0.75), "p95": q(0.95) })
}
fn prob(c: &outlook::Chance) -> Value {
    json!({ "p": c.p, "lo": c.lo, "hi": c.hi, "possible": c.possible })
}

/// Draws matches from the minute engine and keeps them in the proportions of the match forecast's score grid.
fn draws(w: &World, craft: &Craft, p: &Plan, m: &Match, n: usize, r: &mut Rng) -> Vec<Draw> {
    let engine = m.grid();
    let weight = |s: [u8; 2]| { let (h, a) = ((s[0] as usize).min(10), (s[1] as usize).min(10)); p.grid.at(h, a) / engine.at(h, a).max(1e-12) };
    let top = (0..5u8).flat_map(|h| (0..5u8).map(move |a| [h, a])).map(weight).fold(1.0, f64::max);
    let habits = habits(w, craft, p);
    let mut out = Vec::with_capacity(n);
    while out.len() < n {
        let d = draw_match(m, p.rates, &w.counts, &habits, r);
        if r.f() * top < weight(d.score) {
            out.push(d);
        }
    }
    out
}

/// Each side's usual counts; bookings also follow how often opponents of the other side are booked.
fn habits(w: &World, craft: &Craft, p: &Plan) -> [[f64; KINDS]; 2] {
    let c = [p.f.home, p.f.away];
    [0, 1].map(|s| {
        let mut h = w.habits.get(&c[s]).copied().unwrap_or([1.0; KINDS]);
        h[YELLOWS] *= craft.against(c[1 - s]);
        h
    })
}

/// Free kicks of both sides by zone. Totals come from the match forecast: fouls against the side,
/// and its shots and goals straight from free kicks.
fn free_kicks(w: &World, craft: &Craft, p: &Plan) -> [Kicks; 2] {
    let mut r = Rng::new(p.id.parse::<u64>().unwrap_or(1) ^ 0xDEAD);
    let all = draws(w, craft, p, &Match::new(&w.react, p.rates), 2000, &mut r);
    let (means, struck) = (p.grid.means(), craft.struck());
    let mean = |s: usize, k: &[usize]| all.iter().map(|x| k.iter().map(|k| x.stats[s][*k] as f64).sum::<f64>()).sum::<f64>() / all.len() as f64;
    [0, 1].map(|s| {
        let goals = means[s] * struck[0];
        let mut k = craft.dead.side(mean(1 - s, &[FOULS]), [p.rates[s].ln(), p.rates[1 - s].ln()], s == 0, [goals + mean(s, &[SAVED, OFF]) * struck[1], goals]);
        k.gap = (means[s] * craft.named / mean(s, &[SAVED, OFF])).ln();
        k
    })
}
type AllKicks = HashMap<String, [Kicks; 2]>;
/// Who takes each dead ball of a side: his share when on the pitch times his time on it.
/// Penalties and free kicks at goal follow the shares of goals and shots, as the timelines do.
fn takers(w: &World, p: &Plan, s: usize, hands: &[Hand], misses: f64) -> Vec<(&'static str, Vec<(String, f64)>)> {
    let on: Vec<f64> = p.who[s].iter().map(|q| p.clock.spells(q).iter().map(|x| x.0 * x.2).sum()).collect();
    let share = |v: Vec<f64>| -> Vec<f64> { let all: f64 = v.iter().sum(); v.iter().map(|x| x / all).collect() };
    let goals = share(p.who[s].iter().zip(&on).map(|(q, t)| (q.share[0] * t).max(1e-15)).collect());
    let saved = share(p.who[s].iter().zip(&on).map(|(q, t)| ((0.35 * q.share[2] + 0.65 * q.share[3]) * t).max(1e-15)).collect());
    let scored = p.grid.means()[s] * (1.0 - w.own_goals);
    let shot = |way: usize| share((0..on.len()).map(|i| scored * goals[i] * hands[i].goals[way] + misses * saved[i] * hands[i].shots[way]).collect());
    // Corners and swung-in free kicks: with the four likeliest takers on or off in every mix, the
    // rest at their average, so an absent man's share goes to those who are there.
    let ball = |f: &dyn Fn(&Hand) -> f64| -> Vec<f64> {
        let z: Vec<f64> = hands.iter().map(f).collect();
        let mut top: Vec<usize> = (0..z.len()).collect();
        top.sort_by(|a, b| (z[*b] * on[*b]).total_cmp(&(z[*a] * on[*a])));
        top.truncate(4);
        let rest: f64 = (0..z.len()).filter(|i| !top.contains(i)).map(|i| z[i] * on[i]).sum();
        let mut out = vec![0.0; z.len()];
        for mix in 0..1usize << top.len() {
            let is = |k: usize| mix >> k & 1 == 1;
            let q: f64 = top.iter().enumerate().map(|(k, i)| if is(k) { on[*i].min(1.0) } else { 1.0 - on[*i].min(1.0) }).product();
            let all = rest + top.iter().enumerate().filter(|(k, _)| is(*k)).map(|(_, i)| z[*i]).sum::<f64>();
            for i in 0..z.len() {
                let there = top.iter().position(|t| *t == i).map_or(on[i], |k| is(k) as u8 as f64);
                out[i] += q * z[i] * there / all;
            }
        }
        share(out)
    };
    let mut list = vec![("penalty", shot(PENALTY))];
    // Nobody records the other takers of the Championship.
    if p.f.comp == PL {
        list.extend([("direct free kick", shot(DIRECT)), ("free kick cross", ball(&|h| h.cross)), ("corner", ball(&|h| 0.5 * (h.corner[0] + h.corner[1])))]);
    }
    list.into_iter().map(|(k, v)| {
        let mut l: Vec<(String, f64)> = p.squad[s].iter().zip(v).map(|(i, q)| (w.roster.players[*i].name.clone(), q)).collect();
        l.sort_by(|a, b| b.1.total_cmp(&a.1));
        (k, l)
    }).collect()
}
fn dead_balls(craft: &Craft, k: &Kicks, takers: &[(&'static str, Vec<(String, f64)>)]) -> Value {
    let zones: Vec<Value> = (0..deadball::ZONES).map(|z| json!({
        "x0": deadball::X[z / 5], "x1": deadball::X[z / 5 + 1], "y0": deadball::Y[z % 5], "y1": deadball::Y[z % 5 + 1],
        "expected": k.expected[z], "direct": k.play[z][0], "cross": k.play[z][1], "short": k.play[z][2], "goal": k.goal[z],
    })).collect();
    let d = k.distance(&craft.dead);
    json!({
        "free_kicks": zones, "distance": { "p05": d[0], "p25": d[1], "p50": d[2], "p75": d[3], "p95": d[4] },
        "takers": takers.iter().flat_map(|(kind, l)| l.iter().map(move |(n, q)| json!({ "kind": kind, "player": n, "p": q }))).collect::<Vec<_>>(),
    })
}

struct Written {
    fixture: Value,
    report: Value,
}

fn formation(w: &World, club: u16) -> (Vec<Value>, usize, usize) {
    let manager = w.manager(club).map(crate::util::plain).unwrap_or_default();
    let (p, own, clubs) = w.shapes.chances(club, &manager, w.today, true);
    if own + clubs == 0 {
        return (vec![], 0, 0);
    }
    let mut v: Vec<(f64, &str)> = p.iter().zip(&w.shapes.names).map(|(p, n)| (*p, n.as_str())).collect();
    v.sort_by(|a, b| b.0.total_cmp(&a.0));
    (v.iter().map(|(p, n)| json!({ "formation": n, "p": p })).collect(), own, clubs)
}

/// The formations of a side whose eleven is on the table: the usual ones, weighed by the places of these men.
fn formation_named(w: &World, n: &world::Named, usual: (Vec<Value>, usize, usize)) -> (Vec<Value>, usize, usize) {
    if usual.0.is_empty() { return usual }
    let mut v: Vec<(f64, &str)> = n.forms.iter().zip(&w.shapes.names).filter(|x| *x.0 > 0.0).map(|(p, n)| (*p, n.as_str())).collect();
    v.sort_by(|a, b| b.0.total_cmp(&a.0));
    (v.iter().map(|(p, n)| json!({ "formation": n, "p": p })).collect(), usual.1, usual.2)
}

fn one_match(w: &World, craft: &Craft, calls: &Calls, kicks: &[Kicks; 2], p: &Plan, leverage: Value) -> Written {
    let slug = |c: u16| w.d.registry[c as usize].slug.as_str();
    let clubs = [p.f.home, p.f.away];
    let m = Match::new(&w.react, p.rates);
    let mut r = Rng::new(p.id.parse::<u64>().unwrap_or(1));
    let all = draws(w, craft, p, &m, DRAWS, &mut r);
    let hands = [0, 1].map(|s| craft.side(w, p, s));
    let [h, d, a] = p.grid.outcome();
    let means = p.grid.means();

    /* ---- the match ---- */
    let mut grid = vec![vec![0.0; 8]; 8];
    let mut best = (0, 0, 0.0);
    let mut goals = [vec![0.0; 11], vec![0.0; 11]];
    let (mut both, mut clean) = (0.0, [0.0; 2]);
    let mut at_least = [0.0; 7];
    for x in 0..11 {
        for y in 0..11 {
            let q = p.grid.at(x, y);
            grid[x.min(7)][y.min(7)] += q;
            goals[0][x] += q;
            goals[1][y] += q;
            if q > best.2 { best = (x, y, q) }
            if x > 0 && y > 0 { both += q }
            if y == 0 { clean[0] += q }
            if x == 0 { clean[1] += q }
            for (k, t) in at_least.iter_mut().enumerate() {
                if x + y > k { *t += q }
            }
        }
    }
    let ball: Vec<f64> = all.iter().map(|x| w.ball.draw(p.rates[0], p.rates[1], &scripts(&x.goals, &x.reds)[0], &x.mood, &mut r)).collect();
    let habit = habits(w, craft, p);
    let mut own = Rng::new(p.id.parse::<u64>().unwrap_or(1) ^ 0xC4AF7);
    // Offsides follow the forecast rates, never the drawn score.
    let flags: [Vec<u32>; 2] = [0, 1].map(|s| all.iter().map(|_| calls.draw([p.rates[s].ln(), p.rates[1 - s].ln()], s == 0, &mut own)).collect());
    let stats = [0, 1].map(|s| {
        let of = |f: &dyn Fn(&Draw) -> u32| range(all.iter().map(|x| f(x) as f64).collect());
        // What the layer adds: parts of the shots and goals already drawn.
        let (heads, struck) = (craft.heads(p, s, &hands[s]), craft.struck());
        let part = |n: u32, q: f64, r: &mut Rng| (0..n).filter(|_| r.f() < q).count() as f64;
        let headed: Vec<f64> = all.iter().map(|x| {
            let more = beta(heads[1], craft.scatter, &mut own) / heads[1];
            part(x.score[s] as u32, (heads[0] * more).min(0.95), &mut own) + part(x.stats[s][SAVED] + x.stats[s][OFF], (heads[1] * more).min(0.95), &mut own)
        }).collect();
        let direct: Vec<f64> = all.iter().map(|x| part(x.score[s] as u32, struck[0], &mut own) + part(x.stats[s][SAVED] + x.stats[s][OFF], struck[1], &mut own)).collect();
        let kicks: Vec<f64> = all.iter().zip(&direct).map(|(x, d)| craft.free_kicks.draw(x.stats[1 - s][FOULS] as f64, &mut own).max(*d)).collect();
        // Penalties: a fixed share of goals, and the missed ones that go with them.
        let pi = craft.penalty[p.f.comp as usize] * craft.named;
        let scored: f64 = goals[s].iter().enumerate().map(|(n, q)| -q * (n as f64 * (-pi).ln_1p()).exp_m1()).sum();
        let missed = means[s] * pi * (1.0 - craft.converted()) / craft.converted();
        // Bookings: the exact spread of each drawn match, averaged, so no count is ever at zero.
        let mut booked = [0.0; 9];
        for x in &all {
            let sc = scripts(&x.goals, &x.reds);
            let mu = w.counts.mean(YELLOWS, p.rates[s], p.rates[1 - s], s == 0, &sc[s]) * habit[s][YELLOWS];
            for n in 0..40 { booked[n.min(8)] += crate::matchstats::log_nb(n as f64, mu, w.counts.size[YELLOWS]).exp() / all.len() as f64 }
        }
        let sum: f64 = booked.iter().sum();
        json!({
            "offsides": range(flags[s].iter().map(|x| *x as f64).collect()),
            "free_kicks": range(kicks), "direct_free_kick_shots": range(direct), "headed_shots": range(headed),
            "penalty_scored": scored, "penalty_won": 1.0 - (1.0 - scored) * (-missed).exp(), "yellow_card_counts": booked.map(|x| x / sum),
            "possession": range(ball.iter().map(|b| if s == 0 { *b } else { 100.0 - b }).collect()),
            "shots": of(&|x| x.stats[s][SAVED] + x.stats[s][OFF] + x.score[s] as u32), "shots_on_target": of(&|x| x.stats[s][SAVED] + x.score[s] as u32),
            "corners": of(&|x| x.stats[s][CORNERS]), "fouls": of(&|x| x.stats[s][FOULS]), "yellow_cards": of(&|x| x.stats[s][YELLOWS]),
            "red_card": p.anatomy.red[s], "saves": of(&|x| x.stats[1 - s][SAVED]),
        })
    });
    let mut stats = stats;
    if p.f.comp == PL {
        for s in 0..2 {
            stats[s]["goal_struck_off"] = json!(-(-calls.struck_off(means[s])).exp_m1());
            stats[s]["var_for"] = json!(-(-calls.in_favour([means[s], means[1 - s]])).exp_m1());
        }
    }
    let shapes = [0, 1].map(|s| { let f = formation(w, clubs[s]); match &p.named[s] { Some(n) => formation_named(w, n, f), None => f } });

    /* ---- the players ---- */
    let mut entries: Vec<(f64, Value)> = vec![];
    let mut sheets: [Vec<(f64, Map<String, Value>)>; 2] = [vec![], vec![]];
    // One row per player: rating in every draw, and his chance of playing.
    let mut rated: Vec<(usize, usize, f64, Vec<f64>)> = vec![];
    for s in 0..2 {
        let cards = mean(&all.iter().map(|x| x.stats[s][YELLOWS] as f64).collect::<Vec<_>>());
        // A man is booked at most once, so the shares are raised until the men's chances add up to the side's cards.
        let sum = |x: f64| p.who[s].iter().map(|q| world::chance(&Profile { share: std::array::from_fn(|k| if k == Y { q.share[Y] * x } else { q.share[k] }), ..q.clone() }, &p.clock, &goals[s], (cards, w.counts.size[YELLOWS])).yellow).sum::<f64>();
        let booked = (0..30).fold((1.0, 4.0), |(lo, hi), _| { let x = (lo + hi) / 2.0; if sum(x) < cards { (x, hi) } else { (lo, x) } }).0;
        // Offsides of the whole side at any minute, on average, to find each man's share.
        let whole: f64 = p.squad[s].iter().zip(&p.who[s]).map(|(i, q)| calls.rate[*i] * p.clock.spells(q).iter().map(|x| x.0 * x.1).sum::<f64>()).sum();
        for (k, ((i, q), hand)) in p.squad[s].iter().zip(&p.who[s]).zip(&hands[s]).enumerate() {
            let man = &w.roster.players[*i];
            let c = world::chance(&Profile { share: std::array::from_fn(|x| if x == Y { q.share[Y] * booked } else { q.share[x] }), ..q.clone() }, &p.clock, &goals[s], (cards, w.counts.size[YELLOWS]));
            entries.push((c.involved, json!({ "player": man.name, "club": slug(clubs[s]), "score": c.score, "assist": c.assist, "involved": c.involved })));
            let lines: Vec<Line> = all.iter().map(|x| appear(q, s, x, &p.clock, &w.judge, &w.to_events[q.role as usize], &mut r)).collect();
            let of = |f: &dyn Fn(&Line) -> f64| range(lines.iter().map(f).collect());
            let mut o = Map::new();
            let mut put = |k: &str, v: Value| { o.insert(k.into(), v); };
            put("player", json!(man.name));
            if let Some(x) = &man.position {
                put("position", json!(x));
            }
            put("starts", json!(q.start));
            put("plays", json!(q.plays()));
            put("comes_on", json!((1.0 - q.start) * q.enter));
            put("taken_off", json!(q.start * (1.0 - q.lasts)));
            put("off_minute", weighted(&p.off_at[s][k]));
            put("minutes", of(&|l| l.minutes));
            put("rating", of(&|l| l.rating));
            put("score", json!(c.score));
            put("score_twice", json!(c.twice));
            put("assist", json!(c.assist));
            put("yellow_card", json!(c.yellow));
            put("red_card", json!(c.red));
            put("second_yellow", json!(c.red * hand.second));
            put("straight_red", json!(c.red * (1.0 - hand.second)));
            // Chance of at least one goal, or assist, that comes about in one way.
            let once = |kind: usize, part: f64| p.clock.spells(q).iter().map(|(x, _, seen)| x * goals[s].iter().enumerate().map(|(n, g)| -g * (n as f64 * (-(q.share[kind] * seen * part)).ln_1p()).exp_m1()).sum::<f64>()).sum::<f64>();
            let foot = &craft.tech[0][0];
            let ways: Map<String, Value> = [("open_play", hand.goals[OPEN]), ("corner", hand.goals[CORNER]), ("free_kick_cross", hand.goals[CROSS]), ("direct_free_kick", hand.goals[DIRECT]), ("penalty", hand.goals[PENALTY]),
                ("header", hand.headed()), ("overhead_kick", hand.footed() * foot[3]), ("volley", hand.footed() * foot[2]), ("outside_box", hand.from_far())].map(|(k, x)| (k.to_string(), json!(once(0, x)))).into_iter().collect();
            put("scores_by", Value::Object(ways));
            if man.comp == PL {
                put("takes", json!({ "corners": hand.takes[0], "direct_free_kicks": hand.takes[1], "penalties": hand.takes[2] }));
                put("assist_from_set_piece", json!(once(1, hand.set_help)));
            }
            if man.acts.is_some() {
                let heads = (hand.headed(), hand.headed_shot());
                put("headed_shots", range(lines.iter().map(|l| {
                    let n = |c: f64, q: f64, r: &mut Rng| (0..c as usize).filter(|_| r.f() < q).count() as f64;
                    n(l.count[ratings::GOALS], heads.0, &mut own) + n(l.count[ratings::ON_TARGET] + l.count[ratings::OFF_TARGET], heads.1, &mut own)
                }).collect()));
                put("shots", of(&|l| l.count[ratings::GOALS] + l.count[ratings::ON_TARGET] + l.count[ratings::OFF_TARGET]));
                put("shots_on_target", of(&|l| l.count[ratings::GOALS] + l.count[ratings::ON_TARGET]));
                put("tackles_won", of(&|l| l.count[ratings::TACKLES]));
                put("interceptions", of(&|l| l.count[ratings::INTERCEPTIONS]));
                put("fouls", of(&|l| l.count[ratings::FOULS]));
                let won = man.act_rate[crate::roster::FOULED];
                put("fouled", range(lines.iter().map(|l| r.poisson(won * l.minutes / 90.0) as f64).collect()));
                put("crosses", of(&|l| l.count[ratings::CROSSES]));
                let mine = (calls.rate[*i] / whole).min(0.9);
                put("offsides", range(lines.iter().zip(&flags[s]).map(|(l, n)| (0..*n).filter(|_| own.f() < mine * l.minutes / 90.0).count() as f64).collect()));
            }
            if q.role == 0 {
                put("saves", of(&|l| l.count[ratings::SAVES]));
            }
            rated.push((s, sheets[s].len(), q.plays(), lines.iter().map(|l| l.rating).collect()));
            sheets[s].push((q.start + 1e-3 * c.involved, o));
        }
    }
    let top = crate::appear::best(&rated.iter_mut().map(|x| (x.2, std::mem::take(&mut x.3))).collect::<Vec<_>>());
    for ((s, i, ..), t) in rated.iter().zip(&top) {
        sheets[*s][*i].1.insert("best_player".into(), json!(t));
    }
    let sheet = |s: usize| {
        let mut v = sheets[s].clone();
        v.sort_by(|a, b| b.0.total_cmp(&a.0));
        let mut missing = vec![];
        if p.f.comp == CH {
            missing.push("Shots, tackles, interceptions, fouls, crosses and minutes per player are not recorded for the Championship. Starting chances come from season line-up totals; ratings there use position averages for the unrecorded actions.".to_string());
            missing.push("Ways of scoring here use big-league averages by position, moved by a player's own Premier League goals where he has any; penalties use the takers seen this season. Nobody records who takes corners and free kicks in the Championship, so those shares, assists from set pieces and headed shots per player are left out. Free kicks, headed shots and offsides of the side use Premier League rates, and only penalty takers are listed.".to_string());
            missing.push("The Championship has no video assistant in 2026/27: its clubs turned down a video system in April 2026. So there are no video decisions here, and since nobody records goals the flag stops, the chance of a goal struck off is left out. Offsides per player are not recorded.".to_string());
        } else if p.squad[s].iter().any(|i| w.roster.players[*i].acts.is_none()) {
            missing.push("Players without a Premier League action record this season show no shots, tackles or fouls; their ratings use the average of their position.".to_string());
        }
        let club = if s == 0 { p.f.home } else { p.f.away };
        let absent: Vec<&str> = w.able.moves.iter().filter(|m| m.to_club == Some(club) && !w.roster.by_club[&club].iter().any(|i| w.roster.players[*i].name == m.player)).map(|m| m.player.as_str()).collect();
        if !absent.is_empty() {
            missing.push(format!("Coming back to this club in January, but without playing records here, so not in the lists: {}.", absent.join(", ")));
        }
        if p.f.comp == CH {
            missing.push("No record holds the minutes of substitutions in the Championship. When men come on and go off follows Premier League and big-league patterns, set to this division's number of changes this season.".to_string());
            missing.push("Whether a player is fit is not known here: Championship line-ups carry no dates. His chance to play rests on season totals and on the usual rate of injuries.".to_string());
        }
        if p.named[s].is_none() && p.squad[s].iter().filter(|i| w.roster.players[**i].role == 0 && !w.able.men[**i].gone).count() < 2 {
            missing.push("Only one goalkeeper of this club is on record. The chance that he does not start belongs to a goalkeeper who is not listed.".to_string());
        }
        if let Some(n) = &p.named[s] {
            missing.push("Made after the team sheet: the eleven is the one that was named.".to_string());
            missing.push(if n.forms.iter().filter(|x| **x > 0.0).count() == 1 { "The formation was given with the team sheet.".to_string() } else { "The formation is not on the sheet: its chances are the usual ones of this side, weighed by the positions of the eleven men.".to_string() });
            if !n.bench { missing.push("The bench was not given, so any other man of the squad may come on.".to_string()) }
        } else if shapes[s].0.is_empty() {
            missing.push("No formation record is available for this club or its manager.".to_string());
        } else if shapes[s].1 == 0 {
            missing.push(format!("The formation rests on the club's {} recorded matches before this season, under other managers.", shapes[s].2));
        } else {
            missing.push(format!("The formation rests on {} recorded matches of the current manager before this season.", shapes[s].1));
        }
        let mut o = Map::new();
        if let Some(f) = shapes[s].0.first() {
            o.insert("formation".into(), f.clone());
        }
        o.insert("players".into(), Value::Array(v.into_iter().map(|x| Value::Object(x.1)).collect()));
        o.insert("missing".into(), json!(missing));
        let misses = all.iter().map(|x| (x.stats[s][SAVED] + x.stats[s][OFF]) as f64).sum::<f64>() / all.len() as f64;
        o.insert("dead_balls".into(), dead_balls(craft, &kicks[s], &takers(w, p, s, &hands[s], misses)));
        Value::Object(o)
    };
    entries.sort_by(|a, b| b.0.total_cmp(&a.0));
    const WORD: [&str; 3] = ["home", "draw", "away"];
    let all_pairs: f64 = p.anatomy.pairs.iter().flatten().sum();
    let pairs: Map<String, Value> = (0..9).map(|k| (format!("{}/{}", WORD[k / 3], WORD[k % 3]), json!(p.anatomy.pairs[k / 3][k % 3] / all_pairs))).collect();
    let half = p.anatomy.half[0];
    Written {
        fixture: json!({
            "home": h, "draw": d, "away": a, "expected_goals": { "home": means[0], "away": means[1] }, "grid": grid,
            "likeliest": { "home": best.0, "away": best.1, "p": best.2 }, "stats": { "home": stats[0], "away": stats[1] },
            "formations": { "home": shapes[0].0, "away": shapes[1].0 }, "players": entries.into_iter().map(|x| x.1).collect::<Vec<_>>(), "leverage": leverage,
        }),
        report: json!({
            "fixture_id": p.id, "half_time": { "home": half.0.0, "away": half.0.1, "p": half.1 }, "half_time_full_time": pairs,
            "goal_bands": { "home": p.anatomy.bands[0], "away": p.anatomy.bands[1] },
            "first_goal": { "home": p.anatomy.first[0], "away": p.anatomy.first[1], "none": p.anatomy.first[2] },
            "both_score": both, "clean_sheet": { "home": clean[0], "away": clean[1] }, "total_goals_at_least": at_least, "home": sheet(0), "away": sheet(1),
        }),
    }
}

/* ---------- sampled matches ---------- */

/// One side's men in one simulated match: (man, on, off), starters first. Everything in a timeline
/// is done by somebody on the pitch at that minute.
struct Eleven(Vec<(usize, f64, f64)>);
impl Eleven {
    fn at(&self, t: f64) -> Vec<usize> {
        self.0.iter().filter(|x| x.1 <= t && t < x.2).map(|x| x.0).collect()
    }
}

/// Real shot places by end (goal, saved, off target), way, head or foot, and inside or outside the area.
type Places = HashMap<(usize, usize, bool, bool), Vec<Place>>;
fn places(w: &World) -> Places {
    let mut m: Places = HashMap::default();
    for (end, v) in w.shots.iter().enumerate() {
        for p in v { m.entry((end, p.way as usize, p.head, p.far)).or_default().push(*p) }
    }
    m
}
/// Four in five yellow cards and three in four straight reds are for a foul on somebody
/// (13,010 of 16,112 and 251 of 339 Premier League cards with a stated reason).
const FOUL: [f64; 2] = [0.81, 0.74];
/// Of the cards with nobody fouled, those given for a foul: 37 of 230 in the Premier League of 2015/16.
const ON_NOBODY: f64 = 37.0 / 230.0;

fn settled(w: &World, p: &Plan, season: u64) -> Option<Plan> {
    if p.named[0].is_some() { return None }
    let known = |s: usize| p.squad[s].iter().map(|i| w.able.there(*i, p.f.date, season)).collect::<Vec<_>>();
    let on = [known(0), known(1)];
    if on.iter().flatten().all(|x| x.is_none()) { return None }
    let mut q = p.clone();
    for s in 0..2 {
        for ((who, i), x) in q.who[s].iter_mut().zip(&p.squad[s]).zip(&on[s]) {
            let k = match x { None => continue, Some(false) => 0.0, Some(true) => 1.0 / w.able.here(*i, p.f.date) };
            who.start = (who.start * k).min(0.98);
            who.enter = (who.enter * k).min(0.98);
        }
        for (a, x) in q.free[s].iter_mut().zip(&p.squad[s]).zip(&on[s]).map(|((a, i), x)| (a, (i, x))) {
            match x { (_, None) => {} (_, Some(false)) => *a = 0.0, (i, Some(true)) => *a = (*a / w.able.here(*i, p.f.date)).min(1.0) }
        }
        for (m, x) in q.men[s].iter_mut().zip(&on[s]) { if *x == Some(false) { m.there = 0.0 } }
        // The men who can be drawn have changed, so the side is made ready again.
        if q.xi[s].is_some() && on[s].iter().any(|x| x.is_some()) {
            let start: Vec<f64> = q.who[s].iter().map(|x| x.start).collect();
            q.xi[s] = Some(w.eleven(&q, s, &start).into());
        }
    }
    Some(q)
}
/// Three drawn seasons, each match after the one before: a man hurt in one match misses the next
/// ones for as long as the injury model draws, and a man sent off serves his ban.
fn seasons(w: &World, plans: &[Plan], draw: &Play) -> Vec<Vec<Value>> {
    let none = Lost::default();
    let lost = if as_v2() { none } else { lost(w, plans, draw) };
    let shown = if as_v2() { [1, 2, 3] } else { present(w, plans, &|k| one_season(w, plans, draw, k, &lost).0) };
    println!("drawn seasons shown: {shown:?}");
    let all: Vec<Vec<Value>> = shown.into_par_iter().map(|k| one_season(w, plans, draw, k, &lost).0).collect();
    let mut by: Vec<Vec<Value>> = plans.iter().map(|_| vec![]).collect();
    for v in all { by.iter_mut().zip(v).for_each(|(b, x)| b.push(x)) }
    by
}
/// Draws a match: the plan, the number of the season, the men ruled out in it, and for each man of
/// either side the share of drawn seasons in which he is ruled out by then.
type Play<'a> = dyn Fn(&Plan, u64, &[usize], &[Vec<f64>; 2]) -> Value + Sync + 'a;
/// How often each man of a match is ruled out by an injury or a red card drawn earlier in the season.
/// The stated chances to start and to be free already hold such absences. In a drawn season the man is
/// out or he is not, so the chance of a man who is not out has to be the higher one.
#[derive(Default)]
struct Lost(HashMap<String, [Vec<f64>; 2]>);
fn lost(w: &World, plans: &[Plan], draw: &Play) -> Lost {
    let runs: Vec<Vec<Vec<usize>>> = (1..=POOL).into_par_iter().map(|k| one_season(w, plans, draw, POOL + k, &Lost::default()).1).collect();
    // A man's own share is read from few absences, so it is his total over the season, held near the
    // usual one, laid along the course of all men.
    let mut at: HashMap<u16, usize> = HashMap::default();
    let slot: Vec<[usize; 2]> = plans.iter().map(|p| [p.f.home, p.f.away].map(|c| { let x = at.entry(c).or_default(); *x += 1; *x - 1 })).collect();
    let mut usual: Vec<[f64; 2]> = vec![[0.0; 2]; 64];
    let mut own: HashMap<usize, [f64; 2]> = HashMap::default();
    let out: Vec<HashMap<usize, f64>> = (0..plans.len()).map(|m| { let mut h: HashMap<usize, f64> = HashMap::default(); for r in &runs { for i in &r[m] { *h.entry(*i).or_default() += 1.0 / POOL as f64 } } h }).collect();
    for (m, p) in plans.iter().enumerate() { for s in 0..2 { for (i, q) in p.squad[s].iter().zip(&p.who[s]) { let u = &mut usual[slot[m][s]]; u[0] += out[m].get(i).copied().unwrap_or(0.0); u[1] += q.plays(); } } }
    for (m, p) in plans.iter().enumerate() { for s in 0..2 { for (i, q) in p.squad[s].iter().zip(&p.who[s]) { let (u, o) = (usual[slot[m][s]], own.entry(*i).or_default()); o[0] += out[m].get(i).copied().unwrap_or(0.0); o[1] += q.plays() * u[0] / u[1]; } } }
    // The weight of the usual: as if he had been seen in three more absences of four matches, spread as usual.
    let hold = 3.0 / POOL as f64 * 4.0;
    Lost(plans.iter().enumerate().map(|(m, p)| (p.id.clone(), [0, 1].map(|s| p.squad[s].iter().zip(&p.who[s]).map(|(i, q)| {
        let (u, o) = (usual[slot[m][s]], own[i]);
        (q.plays() * u[0] / u[1] * (o[0] + hold) / (o[1] + hold)).min(0.5)
    }).collect()))).collect())
}
/// Drawn seasons to choose the three shown ones from.
const POOL: u64 = 60;
/// Three seasons in which every club's men, its regulars and scorers before others, take part about as
/// often as stated. With three seasons, one long injury would otherwise hide a man from a third of the
/// matches a reader sees. Only who takes part is looked at, never a score.
fn present(w: &World, plans: &[Plan], season: &(dyn Fn(u64) -> Vec<Value> + Sync)) -> [u64; 3] {
    let mut place: HashMap<usize, usize> = HashMap::default();
    let mut want: Vec<[f64; 3]> = vec![];
    for p in plans { for s in 0..2 { for (i, q) in p.squad[s].iter().zip(&p.who[s]) {
        let k = *place.entry(*i).or_insert_with(|| { want.push([0.0; 3]); want.len() - 1 });
        want[k][0] += q.plays();
        want[k][1] += 1.0;
        want[k][2] += q.plays() * (1.0 + 4.0 * q.share[0]);
    } } }
    let pool: Vec<(Vec<f64>, [[f64; 3]; 5])> = (1..=POOL).into_par_iter().map(|k| {
        let mut n = vec![0.0; want.len()];
        let mut band = [[0.0; 3]; 5];
        for (p, v) in plans.iter().zip(season(k)) { for s in 0..2 {
            let began: Vec<&str> = v["lineups"][SIDE[s]].as_array().unwrap().iter().filter(|x| x["on"].as_f64() == Some(0.0)).map(|x| x["player"].as_str().unwrap()).collect();
            for (i, q) in p.squad[s].iter().zip(&p.who[s]) { let b = &mut band[((q.start * 5.0) as usize).min(4)]; b[0] += 1.0; b[1] += q.start; b[2] += began.contains(&w.roster.players[*i].name.as_str()) as u8 as f64; }
            let name: HashMap<&str, usize> = p.squad[s].iter().map(|i| (w.roster.players[*i].name.as_str(), place[i])).collect();
            for m in v["lineups"][SIDE[s]].as_array().unwrap().iter().map(|x| x["player"].as_str().unwrap()) { if let Some(k) = name.get(m) { n[*k] += 1.0 } }
        } }
        (n, band)
    }).collect();
    for b in 0..5 {
        let v = [0, 1, 2].map(|k| pool.iter().map(|x| x.1[b][k]).sum::<f64>());
        println!("   {POOL} drawn seasons, chance to start {:.1} to {:.1}: stated {:.4}, drawn {:.4}", b as f64 / 5.0, (b + 1) as f64 / 5.0, v[1] / v[0], v[2] / v[0]);
    }
    let seen: Vec<Vec<f64>> = pool.into_iter().map(|x| x.0).collect();
    let miss = |k: &[usize]| want.iter().enumerate().map(|(i, x)| { let got = k.iter().map(|k| seen[*k][i]).sum::<f64>() / k.len() as f64; x[2] / x[1] * ((got - x[0]) / x[1]).powi(2) }).sum::<f64>();
    let n = POOL as usize;
    let best = (0..n).into_par_iter().flat_map_iter(|a| (a + 1..n).flat_map(move |b| (b + 1..n).map(move |c| [a, b, c]))).map(|t| (miss(&t), t)).min_by(|x, y| x.0.total_cmp(&y.0).then(x.1.cmp(&y.1))).unwrap();
    println!("presence of men in the shown matches: weighted squared gap {:.2}, first three seasons {:.2}", best.0, miss(&[0, 1, 2]));
    best.1.map(|k| k as u64 + 1)
}
/// The matches of season `k`, and the men ruled out in each.
fn one_season(w: &World, plans: &[Plan], draw: &Play, k: u64, lost: &Lost) -> (Vec<Value>, Vec<Vec<usize>>) {
    {
        let mut r = Rng::new(k * 7919);
        let mut out: HashMap<usize, usize> = HashMap::default();
        let mut played: HashMap<u16, usize> = HashMap::default();
        plans.iter().map(|p| {
            let barred: Vec<usize> = p.squad.iter().flatten().copied().filter(|i| out.get(i).is_some_and(|n| *n > 0)).collect();
            let v = draw(p, k, &barred, lost.0.get(&p.id).unwrap_or(&[vec![], vec![]]));
            for (s, club) in [p.f.home, p.f.away].into_iter().enumerate() {
                for i in &w.roster.by_club[&club] { if let Some(n) = out.get_mut(i) { *n = n.saturating_sub(1) } }
                let at = played.entry(club).or_default();
                *at += 1;
                let next: Vec<f64> = w.able.left[&club][*at..].iter().map(|d| *d as f64).collect();
                let find = |name: &str| p.squad[s].iter().copied().find(|i| w.roster.players[*i].name == name).unwrap();
                for x in v["subs"][SIDE[s]].as_array().unwrap().iter().filter(|x| x["reason"] == "injury") {
                    let i = find(x["off"].as_str().unwrap());
                    if r.f() >= w.minor { out.insert(i, w.able.know.model.misses(&w.able.men[i].man, p.f.date as f64, &next, &mut r)); }
                }
                let rules = if p.f.comp == PL { &w.dated.out } else { &w.totals.out };
                for x in v["events"].as_array().unwrap().iter().filter(|x| x["type"] == "red" && x["side"] == SIDE[s]) {
                    let (u, kind) = (r.f(), (x["card"] == "straight red") as usize);
                    out.insert(find(x["player"].as_str().unwrap()), rules[kind].iter().take_while(|q| **q > u).count());
                }
            }
            (v, barred)
        }).unzip()
    }
}
/// What a ban rests on, and what could still make it wrong.
const BAN: [&str; 5] = [
    "One match, by the league card record. A domestic cup match also serves it; our files show none between the card and the next league match.",
    "One to three matches, depending on the offence. The card record does not say which, so the length is taken from past straight reds of outfield players. About one in eight of them played the next match, most after a won appeal, and our files would not show an appeal.",
    "Five league bookings within the club's first 19 matches, by the league card record: one league match.",
    "Ten league bookings within the first 32 matches cost two league matches, fifteen cost three, by the league card record.",
    "One to three matches, depending on the offence. The card record does not say which, so the length is taken from past straight reds of goalkeepers, who mostly miss one. A won appeal would lift it, and our files would not show it.",
];
/// Who can play, for every man still on a club's list.
fn availability(w: &World) -> Value {
    let mut out = vec![];
    for c in 0..w.d.registry.len() as u16 {
        for i in &w.roster.by_club[&c] {
            let (p, one) = (&w.roster.players[*i], &w.able.men[*i]);
            // Sold or released: not this club's player any more. Lent out: listed, but not available.
            let lent = p.away.as_ref().filter(|e| e.kind == crate::whereabouts::Kind::Loan);
            if one.gone && one.back.is_none() && lent.is_none() { continue }
            let rules = if p.comp == PL { &w.dated.out } else { &w.totals.out };
            let s = p.so_far.unwrap_or_default();
            let chance: Vec<f64> = (1..=w.able.left[&c].len().min(5)).map(|k| crate::lineups::banned(rules, &s, k as f64)).collect();
            let banned = chance.iter().take_while(|k| **k > 0.5).count();
            let missed = s.missed.unwrap_or(0.0);
            let mut o = json!({
                "player": p.name, "club": w.d.registry[c as usize].slug, "competition": COMP[p.comp as usize],
                "status": if s.missed.is_none() || one.back.is_some() { "unknown" } else if missed > 0.0 { "missing" } else { "playing" },
                "missed": missed as u32, "next": w.able.next(p, *i, rules), "hurt": { "any": one.any, "long": one.long },
            });
            if let Some(x) = &p.position { o["position"] = json!(x) }
            if let Some(x) = p.born { o["born"] = json!(crate::util::date_string(x)) }
            if let Some(e) = lent.filter(|_| one.back.is_none()) {
                // Nobody announced a recall and no record says how often one happens: none is assumed.
                let mut a = json!({ "kind": "loan", "to": e.to, "since": crate::util::date_string(e.since), "recall": 0.0, "source": e.source });
                if let Some(c) = e.to_club { a["to_club"] = json!(w.d.registry[c as usize].slug) }
                if let Some(u) = e.until { a["until"] = json!(crate::util::date_string(u)) }
                o["away"] = a;
            }
            if let Some(c) = one.parent {
                let mut a = json!({ "from_club": w.d.registry[c as usize].slug });
                if let Some(u) = one.to { a["until"] = json!(crate::util::date_string(u)) }
                if !one.barred.is_empty() { a["barred"] = json!(one.barred.iter().map(|x| crate::util::date_string(*x)).collect::<Vec<_>>()) }
                o["on_loan"] = a;
            }
            if banned > 0 { o["banned"] = json!(banned) }
            if let (Some((kind, _)), Some(shown), true) = (s.offence, s.shown, chance.iter().any(|x| *x > 0.0)) {
                o["ban"] = json!({ "reason": crate::lineups::OFFENCES[kind], "shown": crate::util::date_string(shown), "out": chance, "basis": BAN[kind] });
            }
            if let Some(m) = one.back.map(|k| &w.able.moves[k]) {
                let mut a = json!({ "kind": m.kind, "status": m.status, "chance": if m.sure() { 1.0 } else { 0.5 }, "source": m.source });
                if let Some(d) = m.first_day.or(one.from) { a["first_day"] = json!(crate::util::date_string(d)) }
                o["arriving"] = a;
            } else if !one.gone {
                let mut l = json!({ "kind": "any", "status": "estimated", "chance": one.leaves });
                if let Some(m) = one.out.map(|k| &w.able.moves[k]) {
                    l = json!({ "kind": m.kind, "status": m.status, "to": m.to, "chance": one.leaves, "source": m.source });
                    if let Some(c) = m.to_club { l["to_club"] = json!(w.d.registry[c as usize].slug) }
                    if let Some(d) = m.last_day.or(one.to) { l["last_day"] = json!(crate::util::date_string(d)) }
                }
                o["leaving"] = l;
            }
            out.push(o);
        }
    }
    Value::Array(out)
}
/// Weights for the helper of a goal. Nobody sets up his own goal, so a man who scores often would be
/// drawn too seldom; the weights are raised until every man's share over all scorers is the stated one.
fn helpers(score: &[f64], help: &[f64]) -> Vec<f64> {
    let (s, h): (f64, f64) = (score.iter().sum::<f64>().max(1e-12), help.iter().sum::<f64>().max(1e-12));
    let mut w: Vec<f64> = help.iter().map(|x| x / h).collect();
    for _ in 0..30 {
        let all: f64 = w.iter().sum();
        let part: Vec<f64> = score.iter().zip(&w).map(|(q, w)| q / s / (all - w).max(1e-9)).collect();
        let sum: f64 = part.iter().sum();
        w = w.iter().zip(&part).zip(help).map(|((_, p), x)| x / h / (sum - p).max(1e-9)).collect();
        // A man who scores nearly every goal can hardly help his full share.
        let all: f64 = w.iter().sum();
        w.iter_mut().for_each(|x| *x = (*x / all).min(0.9));
    }
    w
}
/// Minutes from a dead ball to the shot, and from a foul in the box to the penalty.
/// Own goals per full match by position: 336 in the Premier League of 2015/16 to 2023/24.
const OWN_GOAL: [f64; 4] = [0.0054, 0.0087, 0.0021, 0.0013];
/// Where the 38 own goals of 2015/16 were last touched, seen from the side they counted for.
const OWN_PLACES: [(f64, f64); 38] = [(104.9, 40.2), (104.9, 34.4), (104.7, 33.1), (104.4, 34.0), (104.3, 31.5), (103.9, 33.7), (103.9, 33.6), (103.8, 41.1), (103.8, 34.9), (103.6, 29.4),
    (103.5, 31.5), (103.4, 35.4), (103.4, 29.9), (102.5, 30.1), (102.5, 27.1), (102.3, 30.1), (102.0, 34.6), (101.9, 32.0), (101.8, 30.9), (101.6, 38.1), (101.6, 35.6), (101.3, 35.6), (100.4, 34.4),
    (99.4, 38.5), (99.3, 33.1), (99.1, 32.0), (98.7, 22.8), (98.0, 36.9), (98.0, 35.0), (97.5, 31.5), (96.8, 30.3), (96.6, 39.4), (96.5, 27.3), (96.2, 27.7), (96.0, 30.8), (94.1, 30.0), (92.9, 30.3), (91.9, 31.7)];
const LEAD: f64 = 0.05;
const SPOT: f64 = 0.9;
/// The penalty spot, 11 metres from the goal line.
const SPOT_AT: (f64, f64) = (94.0, 34.0);
/// `barred`: men of the roster out in this drawn season, hurt or sent off in an earlier match of it.
/// `lost`: how often each man is, see `Lost`; empty when no season is drawn.
fn timeline(w: &World, craft: &Craft, calls: &Calls, tempo: &Tempo, places: &Places, kicks: &[Kicks; 2], p: &Plan, seed: u64, barred: &[usize], lost: &[Vec<f64>; 2]) -> Value {
    let mut r = Rng::new(seed);
    // A published move without a day: the same drawn day for every match of this drawn season, so
    // nobody plays for two clubs at once.
    let with = settled(w, p, seed % if as_v2() { 10 } else { 100 });
    let p = with.as_ref().unwrap_or(p);
    let m = Match::new(&w.react, p.rates);
    let d = draws(w, craft, p, &m, 1, &mut r).pop().unwrap();
    let hands = [0, 1].map(|s| craft.side(w, p, s));
    let outlook = m.outlook().anchored(p.grid.outcome());
    let slug = |i: usize| w.roster.players[i].name.clone();
    // Goals and cards have their minutes first; the changes then answer to them.
    // The match engine gives the minute; moments when play has just started or stands still are left out.
    let mut pace = Rng::new(seed ^ 0x7E1D);
    let raw: Vec<(f64, usize)> = d.goals.iter().map(|(t, s)| (*t as f64 + 0.98 * r.f(), *s as usize)).collect();
    let (goals, mut flow) = tempo.goals(&raw, &mut pace);
    let mut reds: Vec<(f64, usize)> = d.reds.iter().map(|(t, s)| (tempo.card(&flow, *t as f64, &mut pace), *s as usize)).collect();
    reds.sort_by(|a, b| a.0.total_cmp(&b.0));
    // Everything with a moment of its own so far; later events keep their distance from it.
    let mark = |t: f64, side: usize, kind: usize, fixed: bool| Mark { t, side, kind, fixed };
    let mut sheet: Vec<Mark> = goals.iter().map(|g| mark(g.0, g.1, SHOT, true)).chain(reds.iter().map(|c| mark(c.0, c.1, CARD, true))).collect();
    let known = sheet.len();
    for s in 0..2 { sheet.extend((0..d.stats[s][YELLOWS]).map(|_| mark(0.0, s, CARD, false))) }
    tempo.place(&flow, &mut sheet, 2, &mut pace);
    sheet.iter_mut().for_each(|m| m.fixed = true);
    let mut flagged = [0u32; 2];
    let mut yellows = [0, 1].map(|s| sheet[known..].iter().filter(|m| m.side == s).map(|m| m.t).collect::<Vec<f64>>());
    let mut forms: [Option<String>; 2] = [None, None];
    let mut course = [0, 1].map(|s| {
        let men: Vec<subs::Man> = p.men[s].iter().zip(&p.squad[s]).map(|(m, i)| subs::Man { there: if barred.contains(i) { 0.0 } else { m.there }, ..*m }).collect();
        let start: Vec<f64> = p.who[s].iter().zip(&men).map(|(q, m)| if m.there > 0.0 { q.start } else { 0.0 }).enumerate().map(|(i, x)| lost[s].get(i).map_or(x, |b| (x / (1.0 - b)).min(x.max(0.99)))).collect();
        let (xi, form) = p.starters(w, s, &start, &mut r);
        if let Some(f) = form { forms[s] = Some(w.shapes.names[f].clone()) }
        let men = p.bench(s, &men, &xi, &lost[s], &mut r);
        let mine: Vec<(f64, bool)> = goals.iter().map(|g| (g.0, g.1 == s)).collect();
        let red = [s, 1 - s].map(|x| reds.iter().filter(|c| c.1 == x).map(|c| c.0).collect::<Vec<f64>>());
        w.laws[p.f.comp as usize].play(&men, &xi, true, &subs::Script { goals: &mine, yellow: &yellows[s], red: &red[0], other_red: &red[1] }, &|i, red| if red == 1 { p.who[s][i].red } else { p.who[s][i].share[5] }, &mut |_, _, _, _| (), &mut r)
    });
    let on = [0, 1].map(|s| Eleven(std::mem::take(&mut course[s].spells)));
    let mut events: Vec<(f64, Value)> = vec![];
    let there = |on: &[Eleven; 2], s: usize, t: f64| -> Vec<usize> { on[s].at(t) };
    // Somebody of side `s` on the pitch at `t`, by weight, but not `not`.
    let some = |on: &[Eleven; 2], s: usize, t: f64, not: usize, f: &dyn Fn(usize) -> f64, r: &mut Rng| -> usize {
        let v = there(on, s, t);
        v[r.pick(&v.iter().map(|i| if *i == not { 0.0 } else { f(*i) + 1e-9 }).collect::<Vec<_>>())]
    };
    let fouled = |s: usize| move |i: usize| if p.who[s][i].role == 0 { 0.05 } else { w.roster.players[p.squad[s][i]].act_rate[crate::roster::FOULED].max(0.3) };
    let name = |s: usize, i: usize| slug(p.squad[s][i]);

    // Video decisions and offsides use numbers of their own, so they cannot move anything else.
    let video = p.f.comp == PL;
    let (mut tv, mut spot_check) = (Rng::new(seed ^ 0x7E1E), Rng::new(seed ^ 0x7E1F));
    let screen = |t: f64, s: usize, who: String, check: &str, decision: &str, why: Option<&str>| {
        let mut o = json!({ "t": t, "side": SIDE[s], "type": "var", "player": who, "check": check, "decision": decision });
        if let Some(x) = why { o["reason"] = json!(x) }
        o
    };
    let mut nth = [0usize; 2];
    let booked0 = yellows[0].len();
    let sent = reds.clone();
    let mut course_red: Vec<Option<usize>> = vec![];
    for (t, s) in reds {
        let who = course[s].red[nth[s]].unwrap();
        course_red.push(Some(who));
        nth[s] += 1;
        let from = on[s].0.iter().find(|x| x.0 == who).unwrap().1;
        // For a second yellow he needs a first: his own booking, or else one of the side's others.
        let first = (r.f() < hands[s][who].second).then(|| course[s].booked.iter().position(|b| *b == Some(who)).or_else(|| {
            let j = course[s].booked.iter().rposition(|b| b.is_none_or(|b| !course[s].red.contains(&Some(b))))?;
            course[s].booked[j] = Some(who);
            yellows[s][j] = (0..60).map(|_| from + (t - from) * r.f()).find(|x| flow.since(*x).is_some()).unwrap_or(from);
            sheet[known + s * booked0 + j].t = yellows[s][j];
            Some(j)
        })).flatten();
        let second = first.is_some();
        let victim = |on: &[Eleven; 2], t: f64, share: f64, r: &mut Rng| (r.f() < share).then(|| name(1 - s, some(on, 1 - s, t, usize::MAX, &fouled(1 - s), r)));
        let mut card = |t: f64, kind: &str, how: Option<&str>, v: Option<String>| {
            let mut o = json!({ "t": t, "side": SIDE[s], "type": kind, "player": name(s, who) });
            if let Some(h) = how { o["card"] = json!(h) }
            if let Some(v) = v { o["victim"] = json!(v) }
            events.push((t, o));
        };
        let v = victim(&on, t, if second { FOUL[0] } else { FOUL[1] }, &mut r);
        card(t, "red", Some(if second { "second yellow" } else { "straight red" }), v);
        // The video assistant may only step in on a straight red.
        if video && !second && tv.f() < calls.from_video[2] {
            events.push((t, screen(t, s, name(s, who), "red card", "red card given", None)));
        }
    }

    // How one goal or shot came about, given who took it.
    // `now`: how much likelier than usual each way is at this moment of the match.
    let how = |h: &Hand, left: bool, end: usize, now: &[f64], r: &mut Rng| -> (usize, u8, usize, Place) {
        let way = r.pick(&(if end == 0 { &h.goals } else { &h.shots }).iter().zip(now).map(|(a, b)| a * b).collect::<Vec<_>>());
        let head = way < DIRECT && r.f() < if end == 0 { h.goal_head[way] } else { h.shot_head[way] };
        let far = way == DIRECT || way < DIRECT && !head && r.f() < if end == 0 { h.far[way] } else { h.miss_far[way] };
        let tech = if way >= DIRECT { 0 } else { r.pick(&craft.tech[(end > 0) as usize][head as usize]) };
        let v = [(end, way, head, far), (end, way, head, !far), (end, OPEN, head, far)].iter().find_map(|k| places.get(k)).unwrap();
        // Set pieces are struck with the stronger foot, the rest mostly so.
        let strong = way >= DIRECT || r.f() < craft.strong;
        (way, if head { 2 } else { (left == strong) as u8 }, tech, v[r.below(v.len())])
    };
    let mut corners = [0, 1].map(|s| d.stats[s][CORNERS]);
    // Free kicks come from the zones, and corners from the side, that the match forecast gives them.
    let mut ground = Rng::new(seed ^ 0xDEAD);
    let from_corner = |on: &[Eleven; 2], s: usize, t: f64, not: usize, r: &mut Rng| {
        let right = r.f() < 0.5;
        (some(on, s, t, not, &|i| hands[s][i].corner[right as usize], r), if right { 68.0 } else { 0.0 })
    };
    // One attempt with whatever led to it; returns the origin's taker when the ball came straight from him.
    // `me` is its place on the sheet. A penalty needs time for the foul and the wait before it.
    let mut attempt = |on: &[Eleven; 2], events: &mut Vec<(f64, Value)>, flow: &mut Flow, sheet: &mut Vec<Mark>, s: usize, me: usize, who: usize, end: usize, r: &mut Rng| {
        let h = &hands[s][who];
        let mut t = sheet[me].t;
        let (u, which) = flow.since(t - 1e-6).unwrap_or((600.0, 0));
        let usual = tempo.after(SHOT, u, which).max(1e-6);
        let ball = |kind: usize| { let m = mark(t - LEAD, s, kind, true); tempo.after(kind, u - 60.0 * LEAD, which) / usual * tempo.room(&m, &sheet.iter().enumerate().filter(|x| x.0 != me).map(|x| *x.1).collect::<Vec<_>>()) };
        let e = &tempo.even;
        let now = if tempo.off { [1.0; 5] } else { [e[0], e[1] * ball(tempo::CORNER), e[2] * ball(tempo::CROSS), e[3] * tempo.after(tempo::DIRECT, u, which) / usual, e[4] * if end > 0 { 1.0 } else { tempo.after(SHOT, u - 60.0 * SPOT, which) / usual }] };
        let (way, contact, tech, mut q) = how(h, craft.left(&w.roster.players[p.squad[s][who]]), end, &now, r);
        if way == PENALTY && end > 0 {
            let spell = on[s].0.iter().find(|x| x.0 == who).map(|x| (x.1, x.2)).unwrap();
            let others: Vec<Mark> = sheet.iter().enumerate().filter(|x| x.0 != me).map(|x| *x.1).collect();
            if let Some(x) = tempo.clear(flow, &sheet[me], &others, SPOT, spell, r) { t = x; sheet[me].t = x }
        }
        if way == DIRECT {
            let z = ground.pick(&kicks[s].struck(end == 0).iter().enumerate().map(|(z, k)| k * h.columns[z % 5]).collect::<Vec<_>>());
            let v = &craft.dead.struck[z];
            (q.x, q.y, q.xg) = v[ground.below(v.len())];
        }
        let counter = way == OPEN && contact < 2 && if end == 0 { r.f() < craft.counter } else { !as_v2() && ground.f() < craft.counter * COUNTER_MISS };
        if let Some(v) = &craft.worth { q.xg = v.of(p.f.comp as usize, way, contact == 2, counter, (q.x, q.y, q.xg), kicks[s].gap) }
        // A penalty is struck from the spot it was given on, whatever place the record of that kick has.
        if way == PENALTY && !as_v2() { (q.x, q.y) = SPOT_AT }
        let origin = if counter { "counter attack" } else { ORIGINS[way] };
        let o = json!({ "t": t, "side": SIDE[s], "type": if end == 0 { "goal" } else { "shot" }, "player": name(s, who), "xg": q.xg, "x": q.x, "y": q.y, "origin": origin, "contact": CONTACTS[contact as usize], "technique": TECHNIQUES[tech] });
        let mut taker = None;
        if way != OPEN {
            // Not before the man himself is on.
            let came = on[s].0.iter().find(|x| x.0 == who).unwrap().1;
            let before = (t - if way == PENALTY { SPOT } else { LEAD }).max(came);
            // The man who strikes a penalty or a free kick is the scorer himself; a corner or a cross needs another.
            let there = |i: usize| on[s].at(before).contains(&i) as u8 as f64;
            let (by, wing) = match way {
                CORNER => { let right = ground.f() < 0.5; (some(on, s, t, who, &|i| there(i) * hands[s][i].corner[right as usize], &mut ground), if right { 68.0 } else { 0.0 }) }
                CROSS => (some(on, s, t, who, &|i| there(i) * hands[s][i].cross, &mut ground), 0.0),
                _ => (who, 0.0),
            };
            let mut e = json!({ "t": before, "side": SIDE[s], "type": match way { CORNER => "corner", PENALTY => "penalty", _ => "free kick" }, "player": name(s, by) });
            let (x, y) = match way {
                CORNER => { corners[s] = corners[s].saturating_sub(1); (105.0, wing) }
                PENALTY => SPOT_AT,
                DIRECT => (q.x, q.y),
                _ => { let v = &craft.dead.swung[ground.pick(&kicks[s].swung())]; v[ground.below(v.len())] }
            };
            e["x"] = json!(x);
            e["y"] = json!(y);
            if way != CORNER {
                e["victim"] = json!(name(s, some(on, s, before, if way == PENALTY { usize::MAX } else { by }, &fouled(s), r)));
            }
            events.push((before, e));
            match way {
                CORNER => sheet.push(mark(before, s, tempo::CORNER, true)),
                CROSS => sheet.push(mark(before, s, tempo::CROSS, true)),
                PENALTY => flow.shut.push((before, t)),
                _ => {}
            }
            if way == PENALTY && video && spot_check.f() < calls.from_video[1] {
                events.push((before, screen(before, s, name(s, by), "penalty", "penalty given", None)));
            }
            if way < DIRECT { taker = Some(by) }
        }
        (o, way, taker, t)
    };
    // Chance that a goal from a corner or free kick came straight from the delivery.
    // `helped` is a share of all goals; an own goal has no helper.
    let helped = w.helped / craft.named;
    let straight = craft.straight(helped);
    let passed = craft.passed(p.f.comp as usize, helped);
    let k = |s: usize, kind: usize| move |i: usize| p.who[s][i].share[kind];
    let mut did = [0, 1].map(|s: usize| vec![[0.0; ratings::COUNTS]; p.squad[s].len()]);
    let mut unlucky = Rng::new(seed ^ 0x0616);
    for (me, (t, s)) in goals.iter().copied().enumerate() {
        // An own goal counts for the side it helps and for no scorer.
        if unlucky.f() < w.own_goals {
            let who = some(&on, 1 - s, t, usize::MAX, &|i| OWN_GOAL[p.who[1 - s][i].role as usize], &mut unlucky);
            let (x, y) = OWN_PLACES[unlucky.below(OWN_PLACES.len())];
            events.push((t, json!({ "t": t, "side": SIDE[s], "type": "goal", "own_goal": true, "player": name(1 - s, who), "x": x, "y": y })));
            continue
        }
        let who = some(&on, s, t, usize::MAX, &k(s, 0), &mut r);
        let (mut o, way, taker, _) = attempt(&on, &mut events, &mut flow, &mut sheet, s, me, who, 0, &mut r);
        let helper = match taker {
            Some(x) if r.f() < straight => Some(x),
            // A goalkeeper stays home at corners and crossed free kicks.
            _ if way < DIRECT && r.f() < passed => {
                let help = |i: usize| if (way == CORNER || way == CROSS) && p.who[s][i].role == 0 { 0.0 } else { p.who[s][i].share[1] };
                let men = there(&on, s, t);
                let w = if as_v2() { men.iter().map(|i| help(*i)).collect() } else { helpers(&men.iter().map(|i| k(s, 0)(*i)).collect::<Vec<_>>(), &men.iter().map(|i| help(*i)).collect::<Vec<_>>()) };
                Some(some(&on, s, t, who, &|i| men.iter().position(|m| *m == i).map_or(0.0, |k| w[k]), &mut r))
            }
            _ => None,
        };
        did[s][who][ratings::GOALS] += 1.0;
        if let Some(h) = helper {
            o["assist"] = json!(name(s, h));
            did[s][h][ratings::ASSISTS] += 1.0;
        }
        events.push((t, o));
        // A goal first flagged offside and then given.
        if video && way < DIRECT && tv.f() < calls.from_video[0] {
            events.push((t, screen(t, s, name(s, who), "goal", "goal given", Some("offside"))));
        }
    }
    // Goals that did not count stop play as goals do.
    let means = p.grid.means();
    for s in 0..2 {
        for _ in 0..if video { tv.poisson(calls.struck_off(means[s])) } else { 0 } {
            let why = WHY[tv.pick(&WHY.map(|x| x.1))].0;
            sheet.push(mark(0.0, s, SHOT, false));
            tempo.place(&flow, &mut sheet, 1, &mut pace);
            let me = sheet.len() - 1;
            sheet[me].fixed = true;
            let t = sheet[me].t;
            let end = if t < 45.0 { 45.0 } else { 90.0 };
            flow.shut.push((t, (t + tempo.wait(&mut pace)).min(end)));
            let who = if why == "offside" { some(&on, s, t, usize::MAX, &|i| calls.rate[p.squad[s][i]], &mut tv) } else { some(&on, s, t, usize::MAX, &k(s, 0), &mut tv) };
            if why == "offside" {
                let [_, x, y] = calls.spot(&mut tv);
                flagged[s] += 1;
                events.push((t, json!({ "t": t, "side": SIDE[s], "type": "offside", "player": name(s, who), "goal_struck_off": true, "x": x, "y": y })));
            }
            events.push((t, screen(t, s, name(s, who), "goal", "goal struck off", Some(why))));
        }
    }
    let tries: Vec<(usize, usize)> = (0..2).flat_map(|s| [(SAVED, 1), (OFF, 2)].into_iter().flat_map(move |(kind, end)| (0..d.stats[s][kind]).map(move |_| (s, end)))).collect();
    let from = sheet.len();
    sheet.extend(tries.iter().map(|x| mark(0.0, x.0, SHOT, false)));
    tempo.place(&flow, &mut sheet, 3, &mut pace);
    sheet.iter_mut().for_each(|m| m.fixed = true);
    for s in 0..2 {
        for end in [1, 2] {
            for me in (0..tries.len()).filter(|i| tries[*i] == (s, end)).map(|i| from + i) {
                let who = some(&on, s, sheet[me].t, usize::MAX, &k(s, end + 1), &mut r);
                let (o, _, _, t) = attempt(&on, &mut events, &mut flow, &mut sheet, s, me, who, end, &mut r);
                events.push((t, o));
                did[s][who][if end == 1 { ratings::ON_TARGET } else { ratings::OFF_TARGET }] += 1.0;
                if end == 1 {
                    let v = there(&on, 1 - s, t);
                    let keeper = v.iter().copied().find(|i| p.who[1 - s][*i].role == 0).unwrap_or(v[0]);
                    did[1 - s][keeper][ratings::SAVES] += 1.0;
                    events.push((t + 0.01, json!({ "t": t + 0.01, "side": SIDE[1 - s], "type": "save", "player": name(1 - s, keeper), "x": 103.0, "y": 34.0 })));
                }
            }
        }
        for (t, who) in yellows[s].iter().zip(&course[s].booked) {
            let (t, Some(who)) = (*t, *who) else { continue };
            let mut o = json!({ "t": t, "side": SIDE[s], "type": "yellow", "player": name(s, who) });
            if r.f() < FOUL[0] { o["victim"] = json!(name(1 - s, some(&on, 1 - s, t, usize::MAX, &fouled(1 - s), &mut r))) }
            events.push((t, o));
        }
    }
    // Offsides, decisions taken back and the corners that led to no shot. None of them touches the score.
    #[derive(Clone, Copy)]
    enum Late { Offside, Penalty, Red, Corner }
    let mut late: Vec<(usize, Late)> = vec![];
    for s in 0..2 {
        let flags = calls.draw([p.rates[s].ln(), p.rates[1 - s].ln()], s == 0, &mut tv).saturating_sub(flagged[s]);
        late.extend((0..flags).map(|_| (s, Late::Offside)));
        if video {
            let [pens, reds] = calls.taken_back();
            if tv.f() < pens { late.push((s, Late::Penalty)) }
            if tv.f() < reds { late.push((s, Late::Red)) }
        }
        late.extend((0..corners[s]).map(|_| (s, Late::Corner)));
    }
    let from = sheet.len();
    sheet.extend(late.iter().map(|x| mark(0.0, x.0, match x.1 { Late::Offside => tempo::OFFSIDE, Late::Penalty => SHOT, Late::Red => CARD, Late::Corner => tempo::CORNER }, false)));
    tempo.place(&flow, &mut sheet, 3, &mut pace);
    for ((s, what), m) in late.into_iter().zip(&sheet[from..]) {
        let t = m.t;
        events.push((t, match what {
            Late::Offside => {
                let [_, x, y] = calls.spot(&mut tv);
                let who = some(&on, s, t, usize::MAX, &|i| calls.rate[p.squad[s][i]], &mut tv);
                json!({ "t": t, "side": SIDE[s], "type": "offside", "player": name(s, who), "x": x, "y": y })
            }
            Late::Penalty => screen(t, s, name(s, some(&on, s, t, usize::MAX, &fouled(s), &mut tv)), "penalty", "penalty taken back", None),
            Late::Red => screen(t, s, name(s, some(&on, s, t, usize::MAX, &|i| p.who[s][i].red, &mut tv)), "red card", "red card taken back", None),
            Late::Corner => {
                let (by, wing) = from_corner(&on, s, t, usize::MAX, &mut ground);
                json!({ "t": t, "side": SIDE[s], "type": "corner", "player": name(s, by), "x": 105.0, "y": wing })
            }
        }));
    }
    events.sort_by(|a, b| a.0.total_cmp(&b.0));
    let line: Vec<Value> = (0..=90usize).map(|t| {
        // Everything before minute t has happened.
        let n = |v: &[(f64, usize)], s: usize| v.iter().filter(|x| x.0 < t as f64 && x.1 == s).count() as u8;
        let o = outlook.at(t, &crate::inplay::Now { goals: [n(&goals, 0), n(&goals, 1)], reds: [n(&sent, 0), n(&sent, 1)] });
        json!({ "t": t, "home": o[0], "draw": o[1], "away": o[2] })
    }).collect();
    // Fouls by man: his booking or red for a foul, and every man named as fouled, are among them.
    let mut own = Rng::new(seed ^ 0x4A7E);
    let mut hit = [0, 1].map(|s: usize| vec![0u32; p.squad[s].len()]);
    let mut fouls = hit.clone();
    let find = |s: usize, n: &Value| p.squad[s].iter().position(|i| Some(w.roster.players[*i].name.as_str()) == n.as_str());
    for (_, e) in &events {
        let s = (e["side"] == "away") as usize;
        let Some(v) = e.get("victim") else {
            // A handball or a dive is a foul on nobody; dissent and time-wasting are no foul at all.
            if (e["type"] == "yellow" || e["type"] == "red") && own.f() < ON_NOBODY { if let Some(a) = find(s, &e["player"]) { fouls[s][a] += 1 } }
            continue
        };
        if e["type"] == "yellow" || e["type"] == "red" {
            if let (Some(a), Some(b)) = (find(s, &e["player"]), find(1 - s, v)) { fouls[s][a] += 1; hit[1 - s][b] += 1 }
        } else if let Some(b) = find(s, v) { hit[s][b] += 1 }
    }
    for s in 0..2 {
        // At least as many as the events show; both lists add up to the same number.
        let all = d.stats[s][FOULS].max(fouls[s].iter().sum()).max(hit[1 - s].iter().sum());
        let time = |s: usize, i: usize| on[s].0.iter().filter(|x| x.0 == i).map(|x| x.2 - x.1).sum::<f64>();
        for (list, side, rate) in [(&mut fouls[s], s, true), (&mut hit[1 - s], 1 - s, false)] {
            let v: Vec<f64> = (0..list.len()).map(|i| time(side, i) * if rate { p.who[side][i].share[FOULING].max(1e-6) } else { fouled(side)(i) }).collect();
            while list.iter().sum::<u32>() < all { list[own.pick(&v)] += 1 }
        }
    }
    let mut lineup = |s: usize| on[s].0.iter().map(|x| {
        let (man, q) = (&w.roster.players[p.squad[s][x.0]], &p.who[s][x.0]);
        let (from, to) = (x.1, x.2);
        let t = (to - from) / 90.0;
        let mut c = did[s][x.0];
        c[ratings::FOULS] = fouls[s][x.0] as f64;
        for (k, rate) in [ratings::TACKLES, ratings::INTERCEPTIONS, ratings::CROSSES].into_iter().zip(q.rate) { c[k] = own.poisson(rate * t) as f64 }
        let mut scaled = c;
        scaled.iter_mut().zip(&w.to_events[q.role as usize]).for_each(|(c, f)| *c *= f);
        let seen = |side: usize| goals.iter().filter(|g| g.1 == side && g.0 >= from && (g.0 < to || to >= 90.0)).count() as f64;
        let red = sent.iter().zip(&course_red).find(|(c, who)| c.1 == s && **who == Some(x.0)).map(|(c, _)| c.0);
        let rating = w.judge.rate(q.role, to - from, &scaled, seen(s), seen(1 - s), red, &mut own).clamp(1.0, 10.0);
        let mut o = json!({ "player": man.name, "position": man.position.as_deref().unwrap_or(ROLES[q.role as usize]), "on": from, "off": to, "rating": rating,
            "fouls": fouls[s][x.0], "fouled": hit[s][x.0], "tackles_won": c[ratings::TACKLES], "interceptions": c[ratings::INTERCEPTIONS], "crosses": c[ratings::CROSSES] });
        if q.role == 0 { o["saves"] = json!(c[ratings::SAVES]) }
        o
    }).collect::<Vec<_>>();
    let men = [lineup(0), lineup(1)];
    let changes = |s: usize| course[s].swaps.iter().map(|x| json!({ "t": x.t, "off": name(s, x.off), "on": name(s, x.on), "reason": if x.hurt { "injury" } else { "tactical" } })).collect::<Vec<_>>();
    let mut out = json!({ "fixture_id": p.id, "seed": seed, "lineups": { "home": men[0], "away": men[1] }, "subs": { "home": changes(0), "away": changes(1) }, "score": { "home": d.score[0], "away": d.score[1] }, "events": events.into_iter().map(|e| e.1).collect::<Vec<_>>(), "win_probability": line });
    if let [Some(a), Some(b)] = forms { out["formations"] = json!({ "home": a, "away": b }) }
    out
}

/* ---------- the season files ---------- */

fn club(w: &World, v: &Division, c: usize) -> Value {
    let t = Table::read("nightly/table.csv");
    let r = &v.table[c];
    let n = |k: &str| t.n(r, k).unwrap_or(0.0) as i64;
    let left = v.engine.race.left.iter().filter(|m| m.h as usize == c || m.a as usize == c).count() as i64;
    let (attack, defence) = v.engine.s.club(c);
    let mut points = histogram(&v.points[c]);
    points["min_possible"] = json!(n("points"));
    points["max_possible"] = json!(n("points") + 3 * left);
    let events: Map<String, Value> = (0..8).filter(|k| if v.comp == PL { matches!(k, 0..=2 | 7) } else { matches!(k, 0 | 3..=7) }).map(|k| (EVENTS[k].to_string(), prob(&v.events[c][k]))).collect();
    json!({
        "slug": w.d.registry[v.engine.race.clubs[c] as usize].slug, "competition": COMP[v.comp as usize],
        "now": { "position": n("position"), "played": n("played"), "won": n("won"), "drawn": n("drawn"), "lost": n("lost"), "goals_for": n("goals_for"), "goals_against": n("goals_against"), "points": n("points"), "points_deducted": n("points_deducted") },
        "strength": { "attack": attack, "defence": defence }, "points": points, "positions": v.places[c], "events": events,
        "trajectory": v.weeks.iter().zip(&v.path).map(|(mw, p)| { let mut q = histogram(&p[c]); q["matchweek"] = json!(mw); q }).collect::<Vec<_>>(),
    })
}

fn bracket(w: &World, v: &Division) -> Value {
    let slug = |c: usize| w.d.registry[v.engine.race.clubs[c] as usize].slug.clone();
    let (n, total) = (v.places.len(), v.brackets.len() as f64);
    let mut reach = vec![[vec![0.0; n], vec![0.0; n]]; 5];
    let mut win = reach.clone();
    for b in &v.brackets {
        for (i, t) in b.iter().enumerate() {
            for (s, c) in [t.high, t.low].into_iter().enumerate() {
                reach[i][s][c as usize] += 1.0 / total;
                if t.winner == c {
                    win[i][s][c as usize] += 1.0 / total;
                }
            }
        }
    }
    // First-round and third/fourth places are league places, so rare clubs keep their leaned chance.
    // Later slots of a club never seen there are built from its chance to enter and usual win rates.
    let rate = |i: usize, s: usize| win[i][s].iter().sum::<f64>() / reach[i][s].iter().sum::<f64>().max(1e-12);
    let fair: Vec<[f64; 2]> = (0..5).map(|i| [rate(i, 0), rate(i, 1)]).collect();
    for c in (0..n).filter(|c| v.events[*c][outlook::PLAYOFFS].possible) {
        let place = |k: usize| v.places[c][k];
        let mut set = |i: usize, s: usize, q: f64| {
            let r = if reach[i][s][c] * total >= 200.0 { win[i][s][c] / reach[i][s][c] } else { fair[i][s] };
            if reach[i][s][c] * total < 200.0 && q > 0.0 { reach[i][s][c] = q; win[i][s][c] = q * r }
        };
        for (i, s, k) in [(0, 0, 4), (0, 1, 7), (1, 0, 5), (1, 1, 6), (2, 0, 2), (3, 0, 3)] {
            set(i, s, place(k));
        }
        let through = place(4) * fair[0][0] + place(7) * fair[0][1] + place(5) * fair[1][0] + place(6) * fair[1][1];
        set(2, 1, through / 2.0);
        set(3, 1, through / 2.0);
        set(4, 0, place(2) * fair[2][0] + place(3) * fair[3][0] * 0.6);
        set(4, 1, through * (fair[2][1] + fair[3][1]) / 2.0 + place(3) * fair[3][0] * 0.4);
    }
    let example = outlook::typical(&v.brackets);
    let ties: Vec<Value> = ["eliminator-5v8", "eliminator-6v7", "semi-3", "semi-4", "final"].iter().enumerate().map(|(i, id)| {
        let t = &example[i];
        let side = |s: usize| {
            let mut l: Vec<usize> = (0..n).filter(|c| reach[i][s][*c] > 0.0).collect();
            l.sort_by(|a, b| reach[i][s][*b].total_cmp(&reach[i][s][*a]));
            l.into_iter().map(|c| json!({ "club": slug(c), "reach": reach[i][s][c], "win": win[i][s][c] })).collect::<Vec<_>>()
        };
        let legs: Vec<Value> = t.legs.iter().skip(!t.two as usize).map(|l| json!({ "home": slug(l.0 as usize), "away": slug(l.1 as usize), "score": { "home": l.2, "away": l.3 } })).collect();
        json!({ "id": id, "sides": [side(0), side(1)], "example": {
            "home": slug(t.high as usize), "away": slug(t.low as usize), "legs": legs, "winner": slug(t.winner as usize),
            "decided_by": match t.decided { Decided::Normal => "90 minutes", Decided::Extra => "extra time", Decided::Penalties => "penalties" },
        } })
    }).collect();
    json!({ "season": "2026/27", "ties": ties })
}
fn trios(w: &World, v: &Division, m: &HashMap<[u8; 3], u32>) -> Vec<(Vec<String>, f64)> {
    let total: f64 = m.values().map(|x| *x as f64).sum();
    let mut l: Vec<(&[u8; 3], &u32)> = m.iter().collect();
    l.sort_by(|a, b| b.1.cmp(a.1).then(a.0.cmp(b.0)));
    l.into_iter().map(|(k, x)| (k.iter().map(|c| w.d.registry[v.engine.race.clubs[*c as usize] as usize].slug.clone()).collect(), *x as f64 / total)).collect()
}

/// Every source that shaped a number in this folder.
fn credits() -> Value {
    let of = |who: &str, what: &str, licence: &str, link: &str| json!({ "source": who, "used_for": what, "licence": licence, "licence_url": link });
    json!({
        "author": "Adefebrian.com",
        "note": "Squad facts from Wikipedia are shared under CC BY-SA 4.0: anything built on them must credit Wikipedia contributors and carry the same licence. Bookmakers' odds and other people's forecasts are not used.",
        "sources": [
            of("Wikipedia contributors", "2026/27 squads: Championship starts and goals, positions, who has left", "CC BY-SA 4.0", "https://creativecommons.org/licenses/by-sa/4.0/"),
            of("Wikipedia contributors", "Past winners and rules of the Premier League's season awards", "CC BY-SA 4.0", "https://creativecommons.org/licenses/by-sa/4.0/"),
            of("ESPN, Dale Johnson: how VAR decisions affected every Premier League club in 2024-25", "Video decisions by kind, 2024/25 (figures only)", "facts cited, no licence claimed", "https://global.espn.com/football/story/_/id/40894476/how-var-decisions-affect-premier-league-club-2024-25"),
            of("BBC Sport, as republished by Modern Ghana, 30 May 2026", "Video decisions changed per season, 2022/23 to 2025/26 (figures only)", "facts cited, no licence claimed", "https://www.modernghana.com/sports/1497747/every-var-error-in-2025-26-premier-league-how.html"),
            of("Matchday Nightly (matchdaynightly.com)", "Fixtures, results, tables, goals, cards, expected goals, squads, managers", "CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/"),
            of("football-datasets", "Results and match statistics of five countries since 1993", "PDDL 1.0", "https://opendatacommons.org/licenses/pddl/1-0/"),
            of("openfootball", "Championship results", "CC0 1.0", "https://creativecommons.org/publicdomain/zero/1.0/"),
            of("Transfermarkt datasets", "Line-ups, appearances, transfers, dated market values", "CC0 1.0", "https://creativecommons.org/publicdomain/zero/1.0/"),
            of("Understat rosters and shots", "Expected goals and assists per player, 2014/15 to 2023/24", "ODbL 1.0", "https://opendatacommons.org/licenses/odbl/1-0/"),
            of("StatsBomb", "Event data, Premier League 2015/16. Their user agreement asks for credit and logo", "StatsBomb user agreement", "https://github.com/statsbomb/open-data"),
            of("Wyscout, Pappalardo et al. 2019", "Event data, Premier League 2017/18", "CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/"),
            of("salimt/football-datasets (from Transfermarkt)", "Injuries by player, to 29 September 2026: used to measure how injuries start and end. No row is published here", "no licence stated", "https://github.com/salimt/football-datasets"),
            of("Clubs and news sites named in data/moves.json", "Published January moves", "facts cited, no licence claimed", "https://www.premierleague.com/en/news/4508636/january-2027-transfer-window-all-you-need-to-know"),
            of("fbref-2627 data set", "Shots, tackles, fouls and crosses per player, Premier League 2026/27", "as stated in data/README.md", "https://opensource.org/license/mit"),
        ],
    })
}

/// How often each kind of video decision, and an offside, happens in `lines`, next to the real figures.
fn frequencies(what: &str, lines: &[&Value], calls: &Calls) {
    let n = lines.len() as f64;
    let count = |f: &dyn Fn(&Value) -> bool| lines.iter().flat_map(|l| l["events"].as_array().unwrap()).filter(|e| f(e)).count() as f64;
    println!("per match in {what} ({n} matches), against the real figure:");
    let show = |name: &str, seen: f64, real: f64| println!("   {name:<22} {:.4} (sampling error {:.4}) real {real:.4}", seen / n, seen.sqrt() / n);
    for (d, real) in offside::real() { show(d, count(&|e| e["decision"] == d), real) }
    let all: f64 = offside::real().iter().map(|x| x.1).sum();
    show("any change", count(&|e| e["type"] == "var"), all);
    let struck = count(&|e| e["decision"] == "goal struck off");
    println!("   struck off for {}", WHY.map(|(k, x)| format!("{k} {:.0}% (real {:.0}%)", 100.0 * count(&|e| e["decision"] == "goal struck off" && e["reason"] == k) / struck, 100.0 * x / 48.0)).join(", "));
    show("offsides", count(&|e| e["type"] == "offside"), 2.0 * calls.level);
}
/// How wide this season's drawn ratings are, by position, for an hour or more; and the counts behind them.
pub fn widths(w: &World) {
    let (wyscout, statsbomb) = rayon::join(crate::events::wyscout, crate::events::statsbomb);
    let craft = Craft::learn(w, [&wyscout, &statsbomb]);
    let plans = w.plans();
    let rows: Vec<Vec<(u8, usize, Line)>> = plans.par_iter().filter(|p| p.f.comp == PL).map(|p| {
        let mut r = Rng::new(p.id.parse::<u64>().unwrap());
        let all = draws(w, &craft, p, &Match::new(&w.react, p.rates), 60, &mut r);
        let mut out = vec![];
        for s in 0..2 { for (q, i) in p.who[s].iter().zip(&p.squad[s]) { for d in &all { if r.f() < q.plays() {
            let l = appear(q, s, d, &p.clock, &w.judge, &w.to_events[q.role as usize], &mut r);
            if l.minutes >= 60.0 { out.push((q.role, *i, l)) }
        } } } }
        out
    }).collect();
    let rows: Vec<_> = rows.into_iter().flatten().collect();
    println!("counts put on the event scale: {:.2?}", w.to_events);
    for role in 0..4u8 {
        let v: Vec<&(u8, usize, Line)> = rows.iter().filter(|x| x.0 == role).collect();
        let n = v.len() as f64;
        let mut y: Vec<f64> = v.iter().map(|x| x.2.rating).collect();
        y.sort_by(f64::total_cmp);
        let m = mean(&y);
        println!("{:<10} n {n} at 5 25 50 75 95 per cent {} mean {m:.3} spread {:.3}", crate::roster::ROLES[role as usize], [0.05, 0.25, 0.5, 0.75, 0.95].map(|q| format!("{:.2}", y[(n * q) as usize])).join(" "), mean(&y.iter().map(|x| (x - m).powi(2)).collect::<Vec<_>>()).sqrt());
        println!("     counts mean/spread {}", (0..ratings::COUNTS).map(|k| { let m = v.iter().map(|x| x.2.count[k]).sum::<f64>() / n; format!("{m:.2}/{:.2}", (v.iter().map(|x| (x.2.count[k] - m).powi(2)).sum::<f64>() / n).sqrt()) }).collect::<Vec<_>>().join(" "));
    }
}
/// Matches drawn per fixture to learn what a drawn shot is worth.
const FIRST_DRAW: u64 = 30;
/// Shot values against what went in, on matches that were not used to learn them.
fn values(v: &[Value]) {
    let mut by: std::collections::BTreeMap<String, [f64; 3]> = Default::default();
    for e in v.iter().flat_map(|l| l["events"].as_array().unwrap()) {
        let Some(x) = e["xg"].as_f64() else { continue };
        let band = [0.02, 0.04, 0.07, 0.1, 0.15, 0.2, 0.3, 0.45, 0.7, 1.0].iter().position(|b| x < *b).unwrap_or(9);
        for k in ["all".to_string(), format!("band {band}"), format!("{} {}", e["origin"].as_str().unwrap(), if e["contact"] == "header" { "header" } else { "foot" })] {
            let q = by.entry(k).or_default();
            q[0] += 1.0;
            q[1] += x;
            q[2] += (e["type"] == "goal") as u8 as f64;
        }
    }
    println!("shot values on fresh drawn matches: shots, xG, goals, standard errors apart");
    for (k, [n, x, g]) in by { println!("   {k:<28} {n:>8.0} {x:>9.1} {g:>8.0} {:+.1}", (g - x) / x.sqrt()) }
}
/// Sets how many goals, penalties and red cards come from the video assistant so that timelines
/// have them as often as real matches, then counts again on other seeds.
fn calls_check(w: &World, craft: &Craft, calls: &mut Calls, tempo: &mut Tempo, places: &Places, kicks: &AllKicks, plans: &[&Plan]) {
    // A trial run counts fewer.
    let each = if trial() { 15 } else { 100 };
    let play = |calls: &Calls, tempo: &Tempo, from: u64| -> Vec<Value> { plans.par_iter().flat_map_iter(|p| { let id = p.id.parse::<u64>().unwrap(); (0..each).map(move |k| (id, k)).map(|(id, k)| timeline(w, craft, calls, tempo, places, &kicks[p.id.as_str()], p, id * 1000 + from + k, &[], &[vec![], vec![]])).collect::<Vec<_>>() }).collect() };
    // How goals and shots come about, without the clock and with it, on the same matches.
    let ways = |v: &[Value]| ORIGINS.map(|o| v.iter().flat_map(|l| l["events"].as_array().unwrap()).filter(|e| e["origin"] == o || o == ORIGINS[0] && e["origin"] == "counter attack").count() as f64);
    let mut plain = tempo.clone();
    plain.off = true;
    let without = ways(&play(calls, &plain, 0));
    for _ in 0..2 { let with = ways(&play(calls, tempo, 0)); println!("ways with the clock against without {:.3?}", [0, 1, 2, 3, 4].map(|k| with[k] / without[k])); tempo.level(without, with) }
    if !as_v2() {
        // Events keep their distance from each other, which moved bookings away from the crowded last
        // minutes. The clock is leaned until the drawn minutes are the recorded ones.
        let want = tempo.cards.clone();
        let block = |m: usize| if m == 44 { 18 } else if m == 89 { 19 } else { m / 5 };
        let part = |c: &[f64]| { let mut b = [0.0; 20]; for (m, x) in c.iter().enumerate() { b[block(m)] += x } let s: f64 = b.iter().sum(); b.map(|x| x / s) };
        let mut last = 0.0;
        for _ in 0..4 {
            let mut c = vec![0.0; 90];
            for l in play(calls, tempo, 0) { for e in l["events"].as_array().unwrap().iter().filter(|e| e["type"] == "yellow") { c[(e["t"].as_f64().unwrap() as usize).min(89)] += 1.0 } }
            let (a, b) = (part(&want), part(&c));
            last = b[15] + b[16] + b[17] + b[19];
            for m in 0..90 { tempo.cards[m] *= a[block(m)] / b[block(m)].max(1e-6) }
        }
        println!("bookings after minute 75: recorded {:.3}, drawn before the last step {last:.3}", { let a = part(&want); a[15] + a[16] + a[17] + a[19] });
    }
    let v = play(calls, tempo, 0);
    let seen = |f: &dyn Fn(&Value) -> bool| v.iter().flat_map(|l| l["events"].as_array().unwrap()).filter(|e| f(e)).count() as f64 / v.len() as f64;
    let rates = [seen(&|e| e["type"] == "goal" && e["origin"] != "penalty" && e["origin"] != "direct free kick"), seen(&|e| e["type"] == "penalty"), seen(&|e| e["card"] == "straight red")];
    calls.set(rates);
    println!("per match in the timelines: goals from play or a set-piece delivery {:.3}, penalties {:.3}, straight reds {:.4}; from the video assistant {:.3?}", rates[0], rates[1], rates[2], calls.from_video);
    let v = play(calls, tempo, 500);
    frequencies("fresh timelines", &v.iter().collect::<Vec<_>>(), calls);
    dead_ball_check(w, craft, kicks, plans, &v);
}
/// Dead balls in those timelines against the chances stated in the reports.
fn dead_ball_check(w: &World, craft: &Craft, kicks: &AllKicks, plans: &[&Plan], v: &[Value]) {
    let each = v.len() / plans.len();
    let mut zones = vec![[0.0; 3]; deadball::ZONES];
    let (mut total, mut far) = ([[0.0; 2]; 4], [0.0; 2]);
    // Stated chance of each taker, by size, against how often he took it.
    const EDGE: [f64; 6] = [0.0, 0.02, 0.1, 0.25, 0.5, 1.01];
    let mut bins = [[[0.0; 3]; 5]; 4];
    const KINDS4: [&str; 4] = ["penalty", "direct free kick", "free kick cross", "corner"];
    let ways = craft.ways();
    for (p, lines) in plans.iter().zip(v.chunks(each)) {
        let means = p.grid.means();
        let mut r = Rng::new(p.id.parse::<u64>().unwrap() ^ 0xDEAD);
        let all = draws(w, craft, p, &Match::new(&w.react, p.rates), 2000, &mut r);
        for s in 0..2 {
            let misses = all.iter().map(|x| (x.stats[s][SAVED] + x.stats[s][OFF]) as f64).sum::<f64>() / all.len() as f64;
            let k = &kicks[p.id.as_str()][s];
            for z in 0..deadball::ZONES {
                zones[z][0] += k.expected[z] * k.play[z][0];
                total[1][0] += k.expected[z] * k.play[z][0];
                far[0] += k.expected[z] * k.play[z][0] * k.goal[z];
            }
            total[0][0] += means[s] * craft.named * craft.penalty[0] / craft.converted();
            total[2][0] += means[s] * ways.0[CROSS] + misses * ways.1[CROSS];
            let list = takers(w, p, s, &craft.side(w, p, s), misses);
            let mut got: [HashMap<&str, f64>; 4] = Default::default();
            for e in lines.iter().flat_map(|l| l["events"].as_array().unwrap()).filter(|e| e["side"] == SIDE[s]) {
                let kind = match e["type"].as_str().unwrap() { "penalty" => 0, "corner" => 3, "free kick" => 2, _ => { if matches!(e["type"].as_str(), Some("goal" | "shot")) && e["origin"] == "direct free kick" {
                    let z = deadball::zone(e["x"].as_f64().unwrap(), e["y"].as_f64().unwrap()).unwrap();
                    zones[z][1] += 1.0;
                    total[1][1] += 1.0;
                    // The free kick itself was counted as a cross.
                    total[2][1] -= 1.0;
                    *got[1].entry(e["player"].as_str().unwrap()).or_default() += 1.0;
                    *got[2].entry(e["player"].as_str().unwrap()).or_default() -= 1.0;
                    if e["type"] == "goal" { far[1] += 1.0 }
                } continue } };
                total[kind][1] += 1.0;
                *got[kind].entry(e["player"].as_str().unwrap()).or_default() += 1.0;
            }
            for (kind, l) in &list {
                let k = KINDS4.iter().position(|x| x == kind).unwrap();
                let n: f64 = got[k].values().sum();
                for (name, q) in l {
                    let b = &mut bins[k][(0..5).find(|i| *q < EDGE[i + 1]).unwrap()];
                    b[0] += q * n;
                    b[1] += got[k].get(name.as_str()).copied().unwrap_or(0.0);
                    b[2] += n;
                }
            }
        }
    }
    let n = plans.len() as f64;
    let show = |name: &str, a: f64, b: f64| println!("   {name:<44} stated {:.4}, happened {:.4} (sampling error {:.4})", a / n, b / n / each as f64, b.sqrt() / n / each as f64);
    println!("dead balls per match in the same timelines:");
    show("penalties", total[0][0], total[0][1]);
    show("free kicks struck at goal", total[1][0], total[1][1]);
    show("   scored", far[0], far[1]);
    for x in 0..5 { show(&format!("   from {} to {} metres up the pitch", deadball::X[x], deadball::X[x + 1]), (0..5).map(|y| zones[x * 5 + y][0]).sum(), (0..5).map(|y| zones[x * 5 + y][1]).sum()) }
    for (y, name) in ["left wing", "left of the area", "middle", "right of the area", "right wing"].iter().enumerate() { show(&format!("   from the {name}"), (0..5).map(|x| zones[x * 5 + y][0]).sum(), (0..5).map(|x| zones[x * 5 + y][1]).sum()) }
    show("free kicks swung in that led to a shot", total[2][0], total[2][1]);
    for (k, b) in KINDS4.iter().zip(&bins) {
        println!("   takers, {k}: said/happened by size of the chance {}", b.iter().filter(|b| b[2] > 0.0 && b[0] > 0.0).map(|b| format!("{:.3}/{:.3}", b[0] / b[2], b[1] / b[2])).collect::<Vec<_>>().join("  "));
    }
    let mut by: [Vec<f64>; 2] = plans.iter().flat_map(|p| &kicks[p.id.as_str()]).fold([vec![], vec![]], |mut a, k| { for i in 0..2 { a[i].push(k.moved[i]) } a });
    by.iter_mut().for_each(|v| v.sort_by(f64::total_cmp));
    println!("   log-odds shifts that meet the match forecast, middle and 5 to 95%: a shot {:.2} [{:.2}, {:.2}], a goal {:.2} [{:.2}, {:.2}]", quantile(&by[0], 0.5), quantile(&by[0], 0.05), quantile(&by[0], 0.95), quantile(&by[1], 0.5), quantile(&by[1], 0.05), quantile(&by[1], 0.95));
}

/// Everything the drawing of a match needs beside the world, set to the matches to come.
struct Ready { craft: Craft, places: Places, tempo: Tempo, calls: Calls, kicks: AllKicks }
fn ready(w: &World, plans: &[Plan]) -> Ready {
    let clock = std::time::Instant::now();
    let (wyscout, statsbomb) = rayon::join(crate::events::wyscout, crate::events::statsbomb);
    let mut craft = Craft::learn(w, [&wyscout, &statsbomb]);
    let places = places(w);
    craft.describe();
    let first: Vec<&Plan> = plans.iter().filter(|p| p.f.comp == PL).collect();
    let mut tempo = tempo::released(&wyscout, &statsbomb);
    let mut calls = Calls::learn(w, &wyscout, &statsbomb, &first.iter().map(|p| (p.grid.means(), p.rates.map(f64::ln))).collect::<Vec<_>>());
    drop((wyscout, statsbomb));
    let kicks: AllKicks = plans.par_iter().map(|p| (p.id.clone(), free_kicks(w, &craft, p))).collect::<Vec<_>>().into_iter().collect();
    calls_check(w, &craft, &mut calls, &mut tempo, &places, &kicks, &first);
    if !as_v2() {
        let draw = |craft: &Craft, from: u64| -> Vec<(usize, [f64; 2], Value)> { plans.par_iter().flat_map_iter(|p| {
            let k = &kicks[p.id.as_str()];
            (0..FIRST_DRAW).map(|n| (p.f.comp as usize, [k[0].gap, k[1].gap], timeline(w, craft, &calls, &tempo, &places, k, p, p.id.parse::<u64>().unwrap() * 1000 + from + n, &[], &[vec![], vec![]]))).collect::<Vec<_>>()
        }).collect() };
        craft.worth = Some(Worth::learn(&draw(&craft, 0), craft.counter));
        values(&draw(&craft, 500).into_iter().map(|x| x.2).collect::<Vec<_>>());
        eprintln!("shot values {:?}", clock.elapsed());
    }
    Ready { craft, places, tempo, calls, kicks }
}

/// A match forecast once more after the team sheet: before, after, and three drawn matches of the second.
/// `jobs`: the match, its new scoring rates, and the two sides as named.
pub struct Again { pub id: String, pub before: [Value; 2], pub after: [Value; 2], pub timelines: Vec<Value> }
pub fn again(w: &World, jobs: &[(String, [f64; 2], [world::OnSheet; 2])]) -> Vec<Again> {
    let plans = w.plans();
    let Ready { craft, places, tempo, calls, kicks } = ready(w, &plans);
    jobs.par_iter().map(|(id, rates, sheet)| {
        let p = plans.iter().find(|p| p.id == *id).unwrap_or_else(|| panic!("{id} is not a match to come"));
        let q = w.sheeted(p, *rates, sheet);
        let turn = free_kicks(w, &craft, &q);
        let two = |x: Written| [x.fixture, x.report].map(|mut v| { tidy(&mut v); v });
        Again {
            id: id.clone(), before: two(one_match(w, &craft, &calls, &kicks[id.as_str()], p, Value::Null)), after: two(one_match(w, &craft, &calls, &turn, &q, Value::Null)),
            timelines: (1..=3).map(|k| { let mut v = timeline(w, &craft, &calls, &tempo, &places, &turn, &q, id.parse::<u64>().unwrap() * 100 + 70 + k, &[], &[vec![], vec![]]); tidy(&mut v); v }).collect(),
        }
    }).collect()
}

pub fn run(w: &World, book: &crate::facts::Book, sims: usize) {
    assert!(trial() || std::env::var_os("ENGINE_NUDGE").is_none(), "a nudged forecast is for a check only, never for a release");
    let clock = std::time::Instant::now();
    let plans = w.plans();
    let Ready { craft, places, tempo, calls, kicks } = ready(w, &plans);
    // The races keep the tested rule without injuries; men who leave drop out of both.
    let race = w.race_plans();
    let divisions = [PL, CH].map(|c| outlook::simulate(w, c, &race, sims, 20261221));
    write("availability", availability(w));
    eprintln!("seasons {:?}", clock.elapsed());
    let slug = |c: u16| w.d.registry[c as usize].slug.clone();
    let key = |f: &crate::data::Fixture| (f.comp, f.home, f.away);
    let mut swing: HashMap<(u8, u16, u16), Value> = HashMap::default();
    for v in &divisions {
        for (m, l) in v.engine.race.left.iter().zip(&v.leverage) {
            let c = &v.engine.race.clubs;
            swing.insert((v.comp, c[m.h as usize], c[m.a as usize]), l.iter().map(|(k, e, s)| json!({ "club": slug(c[*k]), "event": EVENTS[*e], "swing": s })).collect());
        }
    }
    let written: HashMap<&str, Written> = plans.par_iter().map(|p| (p.id.as_str(), one_match(w, &craft, &calls, &kicks[p.id.as_str()], p, swing[&key(&p.f)].clone()))).collect();
    eprintln!("matches {:?}", clock.elapsed());

    let t = Table::read("nightly/matches.csv");
    let (mut fixtures, mut reports) = (vec![], vec![]);
    for r in &t.rows {
        let id = t.s(r, "match_id");
        let mut o = json!({
            "id": id, "competition": t.s(r, "competition"), "matchweek": t.n(r, "matchweek").unwrap() as u32, "kickoff_utc": t.s(r, "kickoff_utc"),
            "home": slug(w.d.clubs.get(t.s(r, "home")).unwrap()), "away": slug(w.d.clubs.get(t.s(r, "away")).unwrap()), "ground": t.s(r, "ground"), "status": t.s(r, "status"),
        });
        if t.s(r, "status") == "played" {
            o["score"] = json!({ "home": t.n(r, "home_score").unwrap() as u32, "away": t.n(r, "away_score").unwrap() as u32 });
        } else {
            let x = &written[id];
            o["status"] = json!("scheduled");
            o["forecast"] = x.fixture.clone();
            reports.push(x.report.clone());
        }
        fixtures.push(o);
    }
    write("fixtures", Value::Array(fixtures));
    write("reports", Value::Array(reports));
    write("credits", credits());
    write("rating-scale", w.judge.export(&w.to_events));

    let mut players: Vec<(f64, Value)> = vec![];
    for v in &divisions {
        for (k, i) in v.players.iter().enumerate() {
            let p = &w.roster.players[*i];
            let mut o = json!({ "player": p.name, "club": slug(p.club), "competition": COMP[v.comp as usize], "goals": p.goals, "xg": p.xg, "final_goals": histogram(&v.scorers[k].totals), "top_scorer": prob(&v.scorers[k].top) });
            if let Some(x) = &p.position { o["position"] = json!(x) }
            if let Some(x) = p.minutes { o["minutes"] = json!(x as u32) }
            if v.comp == PL {
                o["assists"] = json!(p.assists.unwrap_or(0));
                o["xa"] = json!(p.xa);
                o["final_assists"] = histogram(&v.helpers[k].totals);
                o["top_assist"] = prob(&v.helpers[k].top);
            }
            players.push((v.scorers[k].top.p, o));
        }
    }
    players.sort_by(|a, b| b.0.total_cmp(&a.0));
    write("players", Value::Array(players.into_iter().map(|x| x.1).collect()));

    let mut b = bracket(w, &divisions[1]);
    b["promoted_trios"] = trios(w, &divisions[1], &divisions[1].up).into_iter().map(|(c, p)| json!({ "clubs": c, "p": p })).collect();
    b["relegated_trios"] = divisions.iter().flat_map(|v| trios(w, v, &v.down).into_iter().map(|(c, p)| json!({ "competition": COMP[v.comp as usize], "clubs": c, "p": p }))).collect();
    write("bracket", b);

    // Three sampled matches for every fixture: all in one file, which the contract check reads,
    // and the same ones per fixture, so a match view loads about 25 KB instead of all of them.
    let lines = seasons(w, &plans, &|p, k, barred, lost| timeline(w, &craft, &calls, &tempo, &places, &kicks[p.id.as_str()], p, p.id.parse::<u64>().unwrap() * if as_v2() { 10 } else { 100 } + k, barred, lost));
    for (p, l) in plans.iter().zip(&lines) {
        write(&format!("timelines/{}", p.id), Value::Array(l.clone()));
    }
    let shown: Vec<&Value> = plans.iter().zip(&lines).filter(|(p, _)| p.f.comp == PL).flat_map(|(_, l)| l).collect();
    frequencies("the exported Premier League timelines", &shown, &calls);
    write("timelines", Value::Array(lines.into_iter().flatten().collect()));

    let awards = crate::awards::write(w, &divisions[0], &race, book, sims, 20261221);
    for a in awards.as_array().unwrap() { println!("{}: {}", a["id"], a["candidates"].as_array().unwrap()[..5].iter().map(|c| format!("{} {:.1}%", c["name"], 100.0 * c["p"].as_f64().unwrap())).collect::<Vec<_>>().join(", ")) }
    write("awards", awards);
    if !trial() { write("journeys", crate::journey::write(w, &race, [&divisions[0], &divisions[1]], 12, 10_000)) }
    // A small set for the check that every file follows the goal rates.
    else if std::env::var_os("ENGINE_JOURNEYS").is_some() { write("journeys", crate::journey::write(w, &race, [&divisions[0], &divisions[1]], 12, 500)) }
    eprintln!("journeys {:?}", clock.elapsed());

    let squads: Vec<Value> = (0..w.d.registry.len() as u16).map(|c| {
        let mut l: Vec<&crate::roster::Player> = w.roster.by_club[&c].iter().filter(|i| !w.able.men[**i].gone).map(|i| &w.roster.players[*i]).collect();
        let starts = |p: &crate::roster::Player| p.so_far.map_or(0.0, |s| s.starts) + 0.01 * p.nineties;
        l.sort_by(|a, b| starts(b).total_cmp(&starts(a)));
        let mut e: Vec<&crate::roster::Player> = l.iter().filter(|p| p.role == 0).take(1).chain(l.iter().filter(|p| p.role > 0).take(10)).copied().collect();
        e.sort_by_key(|p| p.role);
        json!({ "club": slug(c), "eleven": e.iter().map(|p| json!({ "player": p.name, "position": p.position.clone().unwrap_or(ROLES[p.role as usize].into()) })).collect::<Vec<_>>() })
    }).collect();
    write("squads", Value::Array(squads));

    let cells = |v: &[f64]| (0..ROWS).map(|r| v[r * COLS..(r + 1) * COLS].to_vec()).collect::<Vec<_>>();
    let mut maps: Vec<Value> = w.roles.iter().map(|(r, k, v, n)| json!({ "subject": { "kind": "role", "id": ROLES[*r] }, "action": k, "cols": COLS, "rows": ROWS, "cells": cells(v), "sample": *n as u64,
        "basis": "Premier League 2015/16 event data (StatsBomb), all clubs, by position" })).collect();
    let mut balance: HashMap<u16, Vec<f64>> = HashMap::default();
    for p in &plans {
        let x = p.rates[0].ln() - p.rates[1].ln();
        balance.entry(p.f.home).or_default().push(x);
        balance.entry(p.f.away).or_default().push(-x);
    }
    for c in 0..w.d.registry.len() as u16 {
        for (k, shot) in [("touch", false), ("shot", true)] {
            let mut v = vec![0.0; COLS * ROWS];
            for x in &balance[&c] {
                v.iter_mut().zip(w.territory.map(shot, *x)).for_each(|(a, b)| *a += b / balance[&c].len() as f64);
            }
            maps.push(json!({ "subject": { "kind": "club", "id": slug(c) }, "action": k, "cols": COLS, "rows": ROWS, "cells": cells(&v), "sample": w.territory.sample(shot) as u64,
                "basis": "How Premier League clubs used the pitch in 2015/16 (StatsBomb events) in matches as even or uneven as this club's remaining ones. Not this club's own tracking." }));
        }
    }
    write("heatmaps", Value::Array(maps));

    let limits = [
        "There is no licensed injury feed. A Premier League player who missed recent matches is less likely to start, by how fast such players came back in the past; the reason is not known. Transfers after the last recorded match are not known.",
        "Suspensions are worked out from this season's league cards and England's published totals, at the rate they really cost starts in past seasons. Cards in cups and rulings by a panel are not seen.",
        "Championship players have season totals without dates, so only suspensions, not absences, move their chances.",
        "Rest days, congestion and European matches were tested on five countries and moved scores too little to measure, so they are not used. This season's cup and European dates are not in the data.",
        "Squad values end in mid-2026 and exist for Premier League clubs only. Where under 85% of a promoted club's minutes are valued, the usual value of a promoted club stands in.",
        "The effect of naming a stronger or weaker eleven was tested on past seasons and could not be proven, so no player impact figure is given and it does not move match chances.",
        "Championship shots, corners, fouls and possession use Premier League patterns; only yellow cards are set to the Championship's level. How the counts of one match hang together (many shots with many corners, bookings on both sides) was learned and tested on the Premier League only.",
        "The value of a shot (xG) is the chance with which that drawn shot was a goal, so shot values and goals agree by construction. It says nothing about how well real shots would be valued.",
        "Starting chances that lean on the formation were tested on the next match of the Premier League from 2020/21 to 2024/25, not on matches further ahead and not on the Championship. About a third of drawn back fours do not hold exactly four men listed as defenders; in real line-ups it is one in six.",
        "Positions are those of this season's source, which calls more wide players midfielders than Transfermarkt does. An assist is counted as the league does: won penalties and rebounds are none, so about 70% of goals have one.",
        "Drawn changes come slightly early: 41% after minute 75 where real matches have 46%. Two repairs were tried and not proven.",
        "Possession rests on two Premier League seasons (2015/16 and 2017/18) and covered 83% to 93% of real matches where 90% was stated.",
        "Championship players have no recorded minutes, shots or tackles. Minutes are estimated from starts; unrecorded actions use position averages.",
        "Who can play: this season's records show only who played, not who sat on the bench or why. The chance to be fit is worked out from matches missed in a row, age, position and past injuries, and from an injury list that ends on 29 September 2026. A man who was out on that list and has not played since is taken to be still out only with the chance past injuries give. No current injury news is used, and the reason for an absence is not published here.",
        "For goalkeepers, neither the injury model nor the January chance was proven to improve on the present rule, so their starting chances do not use them. The goal and assist races do not use the injury model either: it did not improve them on past seasons.",
        "Leaving in January: every man has the chance past windows give somebody of his age and playing time. Published moves come from data/moves.json. Contract lengths are not used, because the file holds only today's contracts, which would leak the answer into past seasons. A reported exit has no measured chance: it is set to at least that of the tenth of men most likely to go. New signings from outside these two leagues are not in the forecast.",
        "A man leaving or missing changes who plays, scores and assists. It does not change the strength of his team, because no such effect could be proven.",
        "Substitutions are drawn minute by minute from laws learned on 13,000 past sides with five changes in five countries: the score, cards, time and changes already made decide when, a man's usual minutes, card and position decide who. The bench of a coming match is not known, so anyone in the squad can come on. Championship substitutions have no minutes on record, so that division follows the same laws, set to its own number of changes.",
        "In the three sampled seasons a man hurt in one match misses the next ones for a drawn time, and a man sent off serves his ban. The starting chances themselves already hold the average injury, so absences there are slightly too many. Suspensions for collected yellow cards are not drawn.",
        "Career records come from top divisions since 2023. A goal abroad counts as 0.74 of a Premier League goal; earlier Championship seasons are missing per player.",
        "Player ratings are learned from 2015/16 and 2017/18 event data. This season has no passing data per player, so a good or poor passer looks average for his position.",
        "Formations come from the manager's and club's matches before this season. This season's line-up shapes are not in the data.",
        "Club heatmaps show how clubs in equally one-sided matches used the pitch in 2015/16, not this club's own tracking.",
        "How a player scores is his goal chance, unchanged, split by way: position averages from shots of 2014/15 to 2020/21, moved by his own Premier League goals to 2025/26 and his height; headers by his own shots of those years where he has 20 or more. Direct free kicks, volleys and overhead kicks per player rest almost wholly on the league rate; the overhead rate comes from one season (2015/16) in which about one foot goal in 190 was one.",
        "Who takes corners, free kicks and penalties is inferred from crosses, shots, his foot and earlier seasons, not from a published list. The Championship has no such record, so only its penalty takers are listed.",
        "Where free kicks are given and how they are played comes from the Premier League of 2015/16 and 2017/18, set to this season's fouls and shots. No club has its own map. Distance barely predicts whether one struck at goal goes in, and the angle did not help.",
        "Cards follow player, position and opponent. The referee moves the number of fouls; an effect on yellow cards, red cards or penalties could not be proven. No referee is named for coming matches, so none of it is used.",
        "Suspensions still to be earned are not drawn inside the simulated seasons. Tested on past scoring races, they changed too little to prove. Known suspensions for the next matches are used.",
        "Awards by vote are rough: past votes give 14, 7 and 32 winners to learn from. The basis text of each award says how often the method was right.",
        "A timeline is one simulated match. Places of shots are real places of shots of the same kind, by other players in past seasons. About 3 goals in 100 are own goals, which count for no scorer.",
        if as_v31() { "Version 3.1 has the same match and club chances as version 3; it repairs season totals, the young player's award and drawn matches. Match chances of version 3 are not proven better than those of version 2. It uses the same goal model with one repair, shots on target before 2013 and this season's shot values brought to the same units, and men lent or sold to another club are taken out of the squad values. Its other changes repair errors in player, line-up and timeline numbers. Its test starts with matches after 20 December 2026." } else { "Version 3.2 is version 3.1 with one repair and one change, and counts only for matches that kick off after it was published. The repair: 17 Premier League men whom two sources spell differently are now one man in every file (Gabriel Magalhães, Alisson Becker, Andy Robertson, Vitalii Mykolenko, Mohamed Belloumi and others). Seven of them had been missing from the squad values of six clubs, so match chances of the Premier League move by up to 0.5 points, most for Everton; this puts a wrong number right and is not a proven gain. The change: 15% of a Premier League man's chances now come from the number of his shots, which named past scorers slightly better; it moves no match chance. The goal model itself is unchanged since version 3." },
        if as_v31() { "Championship goals: chances of three or more goals have been about a third too far from the average (slope 0.67, between 0.41 and 0.92), about two points for an ordinary match and four for an extreme one, and this season's matches so far had 0.24 more goals each than forecast (between 0.05 and 0.43). Every correction tried, of the level and of the spread, alone and together, was not proven, so both are left as they are." } else { "Championship goals: chances of three or more goals have been about a third too far from the average (slope 0.67, between 0.41 and 0.92), about two points for an ordinary match and four for an extreme one, and this season's matches so far had 0.24 more goals each than forecast (between 0.05 and 0.43). Every correction tried, of the level and of the spread, alone and together, was not proven, so both are left as they are. In past seasons only 15% to 27% of such a gap was still there after 26 December, so about +0.05 goals a match should be expected from here on." },
        "Season chances carry the luck of the simulation in their range, not doubt about the model itself. Judged on 17 past Premier League seasons, a stated 50% can mean 47% to 54%, 20% can mean 17% to 23%, 5% can mean 3% to 8% and 1% can mean 0.4% to 2.2%. Seven Championship seasons are too few to say, so take at least the same there. Chances below about 0.2% cannot be checked against history.",
        "European places are places in the table. The cups are not simulated, so a place that passes down from a cup winner is not counted.",
        "Southampton start with four points fewer, as published by the club. No other deduction is known to the data. The match of Chelsea and Aston Villa listed for 21 December 2026 has no result in the data and is forecast as unplayed. The file with assists, shots, fouls and offsides already held it; its named assists are taken off, and the other counts of these two clubs' men are cut to their minutes in matches on file.",
        "Law changes for 2026/27 that touch corners or added time have no data yet, so nothing is changed for them.",
        "Version 2 was tested once on 2,744 matches of Spain, Germany, Italy and France it had never seen, and beat the simple baseline on exact scores and results. On England's 2025/26 season it beat the baseline on exact scores but not provably on results, and the betting market's closing odds were better at results.",
        "Offsides per side follow expected goals and home advantage; a club's own record was not proven to help, and the opponent's, which did, is not recorded this season.",
        "Video decisions use Premier League averages from 2022/23 to 2025/26, no club its own. A goal struck off counts only goals the video assistant overturned; goals stopped at once by the flag or whistle are not recorded. Checks that change nothing are not shown. That a side expected to score more also has more goals struck off is assumed, not tested.",
        "Chances below about one in a million follow from the model's arithmetic and cannot be checked against history.",
        "Over past English seasons, the 90% range of final points as seen on 26 December held 89.7% of the time in the Premier League (17 seasons) and 88.7% in the Championship (7 seasons). Chances of a place in the Championship's top six and the Premier League's top seven missed by more than luck explains.",
        if as_v31() { "The leader of a goalscoring race may be given too little: over 35 past league seasons he was given 58% on 26 December and finished top in 80%, or 74% when shared first places are split. A rule that gave him more fitted single players worse, so it was not used." } else { "The leader of a goalscoring race on 26 December was given 57% and finished top in 69% of 45 past league seasons the race was built on. In 88 seasons of nine leagues nothing here was built on he was given 54% and finished top in 55%, shared first places split, so no fault is shown and nothing was changed." },
        "No confidence grade is given. Eight signals were tested on past matches and none told a reliable forecast from an unreliable one beyond the chances themselves.",
        "Championship final assists are not forecast: no official assist record exists for that division.",
        "A journey is one possible season, never the forecast. Its twelve seasons follow a fixed rule: 20,000 are played and ranked by how far their final tables lie from the average; the first is the closest, the others are the middle of eleven equal groups. After each day the model learns that day's results; its chances come from 10,000 seasons per day.",
        "Play-off dates in the journeys are assumed (7, 11, 15 and 28 days after the last Championship round), because the EFL had not published them. Squad values, line-ups and managers stay as they are today for the whole journey.",
    ];
    let clubs: Vec<Value> = divisions.iter().flat_map(|v| (0..v.places.len()).map(|c| club(w, v, c)).collect::<Vec<_>>()).collect();
    write("season", json!({
        "model": if as_v2() { "engine-v2" } else if as_v31() { "engine-v3.1" } else { "engine-v3.2" }, "generated_at": utc_now(),
        "data_through": crate::util::date_string(w.today - 1), "simulations": sims, "limits": limits.to_vec(), "clubs": clubs,
    }));

    /* ---- the files as written must agree with themselves ---- */
    let folder = root().join(TRIAL.get().map_or(FOLDER, String::as_str));
    let faults = crate::agree::check(&folder);
    /* ---- what to look at ---- */
    for v in &divisions {
        println!("{}: two halves of {} seasons differ by at most {:.4} in any club event, {:.5} on average; events nothing could reach: {:?}", COMP[v.comp as usize], sims / 2, v.halves.0, v.halves.1, v.unreached);
        let show = |k: usize| {
            let mut l: Vec<usize> = (0..v.places.len()).collect();
            l.sort_by(|a, b| v.events[*b][k].p.total_cmp(&v.events[*a][k].p));
            l.iter().take(6).map(|c| format!("{} {:.1}% ({:.1}/{:.1})", w.d.clubs.name(v.engine.race.clubs[*c]), 100.0 * v.events[*c][k].p, 100.0 * v.half_events[0][*c][k], 100.0 * v.half_events[1][*c][k])).collect::<Vec<_>>().join(", ")
        };
        for k in if v.comp == PL { vec![0, 1, 7] } else { vec![0, 3, 6, 7] } {
            println!("   {}: {}", EVENTS[k], show(k));
        }
        for (name, a) in [("top scorer", &v.scorers), ("top assister", &v.helpers)] {
            let mut l: Vec<usize> = (0..a.len()).collect();
            l.sort_by(|x, y| a[*y].top.p.total_cmp(&a[*x].top.p));
            if !l.is_empty() {
                println!("   {name}: {}", l.iter().take(5).map(|i| { let extra = if name == "top scorer" { format!(" ({:.1}/{:.1})", 100.0 * v.half_top[0][*i], 100.0 * v.half_top[1][*i]) } else { String::new() }; format!("{} {:.1}%{extra}", w.roster.players[v.players[*i]].name, 100.0 * a[*i].top.p) }).collect::<Vec<_>>().join(", "));
            }
        }
    }
    if !faults.is_empty() {
        println!("NOT FIT TO PUBLISH, the files disagree: {}", faults.join("; "));
        std::process::exit(1)
    }
}
