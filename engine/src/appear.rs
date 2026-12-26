// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! One player in one simulated match: minutes, actions and rating. The same
//! code writes the reports and is judged on past matches.
use crate::backtest::{Said, Slate};
use crate::data::{Dataset, PL};
use crate::events::{Game, Man};
use crate::glm::{self, Link};
use crate::history::TeamGame;
use crate::inplay::{Match, Reactions, moments};
use crate::matchstats::{self, Counts, FOULS as TEAM_FOULS, KINDS, OFF, SAVED, scripts};
use crate::ratings::{self, ASSISTS, COUNTS, CROSSES, FOULS, GOALS, INTERCEPTIONS, OFF_TARGET, ON_TARGET, Rated, SAVES, Scale, TACKLES};
use crate::util::{Rng, mean};
use rayon::prelude::*;
use crate::util::HashMap;

/// One simulated match before players are filled in.
#[derive(Clone, Debug)]
pub struct Draw {
    pub goals: Vec<(u8, u8)>,
    pub reds: Vec<(u8, u8)>,
    pub score: [u8; 2],
    pub stats: [[u32; KINDS]; 2],
    /// How far the home side's counts ran above the other's, for possession.
    pub mood: [f64; KINDS],
}
/// Draws a match, with each side's usual counts scaled by its habits.
pub fn draw_match(m: &Match, rates: [f64; 2], c: &Counts, habits: &[[f64; KINDS]; 2], r: &mut Rng) -> Draw {
    let (goals, reds, now) = m.play(r);
    let sc = scripts(&goals, &reds);
    let (stats, u) = c.both([0, 1].map(|s| [0, 1, 2, 3, 4].map(|k| c.mean(k, rates[s], rates[1 - s], s == 0, &sc[s]) * habits[s][k])), r);
    Draw { goals, reds, score: now.goals, stats, mood: matchstats::apart(&u) }
}

/// What the engine needs to know about a player for one match.
#[derive(Clone, Debug, Default)]
pub struct Profile {
    pub role: u8,
    pub start: f64,
    pub enter: f64,
    pub lasts: f64,
    /// While on the pitch: his share of the club's goals, assists, saved shots, misses, fouls and yellow cards.
    pub share: [f64; 6],
    /// Tackles won, interceptions and crosses per 90.
    pub rate: [f64; 3],
    pub red: f64,
}
pub const G: usize = 0;
pub const A: usize = 1;
pub const S: usize = 2;
pub const M: usize = 3;
pub const F: usize = 4;
pub const Y: usize = 5;

impl Profile {
    pub fn plays(&self) -> f64 {
        self.start + (1.0 - self.start) * self.enter
    }
}

/// Extra time in matches for men on at the final whistle, for assists and for yellow cards: 4 and 12 minutes,
/// chosen on 2017/18 to 2019/20 and proven on the four seasons after (`engine calib`).
const LATE: [f64; 2] = [4.0 / 90.0, 12.0 / 90.0];
/// Turns per-90 rates into on-pitch shares, so a club's players add up to the club.
/// `total` is the part of each club count that belongs to somebody (own goals and
/// unassisted goals belong to nobody).
pub fn share_out(p: &mut [Profile], per90: &[[f64; 6]], total: [f64; 6], clock: &Clock) {
    let time: Vec<[f64; 2]> = p.iter().map(|p| clock.spells(p).iter().fold([0.0; 2], |a, s| [a[0] + s.0 * s.1, a[1] + s.0 * s.2])).collect();
    let end: Vec<f64> = p.iter().map(|p| p.start * p.lasts + (1.0 - p.start) * p.enter).collect();
    for k in 0..6 {
        let seen = |i: usize| time[i][(k <= A) as usize];
        // Time that counts for him: men on at the end get more helpers' passes and cards than their minutes say.
        let counts = |i: usize| (seen(i) + end[i] * match k { A => LATE[0], Y => LATE[1], _ => 0.0 }) / if k == Y { 1.0 + LATE[1] } else { 1.0 };
        let all: f64 = per90.iter().enumerate().map(|(i, r)| r[k] * counts(i)).sum();
        for (i, (p, r)) in p.iter_mut().zip(per90).enumerate() {
            p.share[k] = (total[k] * r[k] * counts(i) / seen(i).max(1e-9) / all.max(1e-12)).min(0.85);
        }
    }
}

/// When substitutes come on and starters go off, and when goals fall.
#[derive(Clone, Debug)]
pub struct Clock {
    /// Ten equally likely minutes of leaving and of entering.
    pub off: [f64; 10],
    pub on: [f64; 10],
    /// Share of all goals scored before each minute.
    pub goals_before: Vec<f64>,
}
impl Clock {
    /// Goals fall more often late, when substitutes are on.
    pub fn with_goals(mut self, by_minute: &[f64]) -> Clock {
        let mut c = 0.0;
        self.goals_before = std::iter::once(0.0).chain(by_minute.iter().map(|x| { c += x; c })).collect();
        self
    }
    /// Every way of taking part: (chance given his start and entry chances, share of minutes, share of goals seen).
    pub fn spells(&self, p: &Profile) -> Vec<(f64, f64, f64)> {
        let f = |m: f64| self.goals_before[(m as usize).min(90)];
        let mut v = vec![(p.start * p.lasts, 1.0, 1.0)];
        v.extend(self.off.iter().map(|m| (p.start * (1.0 - p.lasts) / 10.0, m / 90.0, f(*m))));
        v.extend(self.on.iter().map(|m| ((1.0 - p.start) * p.enter / 10.0, 1.0 - m / 90.0, 1.0 - f(*m))));
        v
    }
    pub fn learn(games: &[TeamGame], seasons: std::ops::RangeInclusive<u16>) -> Clock {
        let of = |started: bool| {
            let mut v: Vec<f64> = games.iter().filter(|g| seasons.contains(&g.season)).flat_map(|g| g.squad.iter().filter(|p| p.started == started && p.role > 0 && p.minutes > 0 && p.minutes < 90).map(|p| if started { p.minutes as f64 } else { 90.0 - p.minutes as f64 })).collect();
            v.sort_by(f64::total_cmp);
            std::array::from_fn(|i| crate::util::quantile(&v, (i as f64 + 0.5) / 10.0))
        };
        Clock { off: of(true), on: of(false), goals_before: (0..=90).map(|m| m as f64 / 90.0).collect() }
    }
}

/// How counted actions, minutes and the score add up to a rating.
#[derive(Clone, Debug)]
pub struct Judge {
    scale: Scale,
    beta: [Vec<f64>; 4],
    /// Spread of what the counts do not explain: constant and per 90 minutes, and its real shape.
    spread: [[f64; 2]; 4],
    shape: [Vec<f64>; 4],
    /// Event-data counts per 90 by role, to put another provider's counts on this scale.
    pub usual: [[f64; COUNTS]; 4],
    pub red_cost: f64,
}
const X: usize = 3 + COUNTS + 2;
fn row(t: f64, c: &[f64; COUNTS], us: f64, them: f64) -> [f64; X] {
    let mut x = [0.0; X];
    x[0] = 1.0;
    x[1] = t;
    x[2] = t * t;
    x[3..3 + COUNTS].copy_from_slice(c);
    x[3 + COUNTS] = us;
    x[4 + COUNTS] = them;
    x
}
/// Team goals while a man was on the pitch: (his side, the other).
fn on_pitch(g: &[(u8, u8)], side: u8, on: f64, off: f64) -> (f64, f64) {
    let n = |s: u8| g.iter().filter(|x| x.1 == s && x.0 as f64 >= on && ((x.0 as f64) < off || off >= 90.0)).count() as f64;
    (n(side), n(1 - side))
}
fn goal_minutes(g: &Game) -> Vec<(u8, u8)> {
    let mut v: Vec<(u8, u8)> = g.acts.iter().filter_map(|a| ratings::scored_by(a).map(|s| (((a.sec / 60.0) as u8).min(44) + 45 * (a.period - 1), s))).collect();
    v.sort();
    v
}

impl Judge {
    pub fn learn(games: &[Game], rated: &[&Rated], red_cost: f64) -> Judge {
        let goals: Vec<Vec<(u8, u8)>> = games.iter().map(goal_minutes).collect();
        let part = |m: &Man| m.minutes() as f64 / 90.0;
        let scale = Scale::learn(&rated.iter().map(|r| (r.man.role, r.man.minutes() as f64, r.work.value)).collect::<Vec<_>>());
        let mut j = Judge { scale, beta: Default::default(), spread: [[0.0; 2]; 4], shape: Default::default(), usual: [[0.0; COUNTS]; 4], red_cost };
        for role in 0..4 {
            let v: Vec<&&Rated> = rated.iter().filter(|r| r.man.role as usize == role && r.man.minutes() > 0.0 && r.man.red.is_none()).collect();
            let x: Vec<f64> = v.iter().flat_map(|r| { let (u, t) = on_pitch(&goals[r.game], r.man.side, r.man.on as f64, r.man.off as f64); row(part(&r.man), &r.work.count, u, t) }).collect();
            let y: Vec<f64> = v.iter().map(|r| r.work.value).collect();
            let one = vec![1.0; y.len()];
            let b = glm::fit(Link::Identity, &x, X, &y, &vec![0.0; y.len()], &one, 1.0);
            let e: Vec<f64> = x.chunks(X).zip(&y).map(|(x, y)| y - x.iter().zip(&b).map(|(a, b)| a * b).sum::<f64>()).collect();
            let t: Vec<f64> = v.iter().flat_map(|r| [1.0, part(&r.man)]).collect();
            let s = glm::fit(Link::Identity, &t, 2, &e.iter().map(|e| e.abs()).collect::<Vec<_>>(), &vec![0.0; y.len()], &one, 0.0);
            j.spread[role] = [s[0], s[1]];
            j.shape[role] = e.iter().zip(&v).map(|(e, r)| e / (s[0] + s[1] * part(&r.man)).max(0.004)).collect();
            j.beta[role] = b;
            let time: f64 = v.iter().map(|r| part(&r.man)).sum();
            for k in 0..COUNTS {
                j.usual[role][k] = v.iter().map(|r| r.work.count[k]).sum::<f64>() / time.max(1.0);
            }
        }
        j
    }
    pub fn rate(&self, role: u8, minutes: f64, c: &[f64; COUNTS], us: f64, them: f64, red_at: Option<f64>, r: &mut Rng) -> f64 {
        let k = role as usize;
        let t = minutes / 90.0;
        let e = self.shape[k][r.below(self.shape[k].len())] * (self.spread[k][0] + self.spread[k][1] * t).max(0.004);
        let v = row(t, c, us, them).iter().zip(&self.beta[k]).map(|(a, b)| a * b).sum::<f64>() + e;
        self.scale.rate(role, minutes, v - red_at.map_or(0.0, |t| self.red_cost * (90.0 - t) / 90.0))
    }
}

impl Judge {
    /// The rating formula as numbers, for a page that moves a rating minute by minute.
    /// `to_events` is folded into the worths, so they apply to counts as this season records them.
    pub fn export(&self, to_events: &[[f64; COUNTS]; 4]) -> serde_json::Value {
        use serde_json::{Map, Value, json};
        let names = ["goal", "assist", "shot_on_target", "shot_off_target", "tackle_won", "interception", "foul", "cross", "save"];
        let by_role = |f: &dyn Fn(usize) -> Value| -> Value { Value::Object(crate::roster::ROLES.iter().enumerate().map(|(k, r)| (r.to_string(), f(k))).collect::<Map<_, _>>()) };
        // A midfielder after 60 minutes with one goal, two fouls and one tackle won, his side 1-0 up.
        let mut c = [0.0; COUNTS];
        (c[GOALS], c[FOULS], c[TACKLES]) = (1.0, 2.0, 1.0);
        let mut scaled = c;
        scaled.iter_mut().zip(&to_events[2]).for_each(|(c, s)| *c *= s);
        let v = row(60.0 / 90.0, &scaled, 1.0, 0.0).iter().zip(&self.beta[2]).map(|(a, b)| a * b).sum::<f64>();
        json!({
            "worth": by_role(&|k| Value::Object(names.iter().enumerate().map(|(j, n)| (n.to_string(), json!(self.beta[k][3 + j] * to_events[k][j]))).collect())),
            "on_pitch": by_role(&|k| json!({ "start": self.beta[k][0], "per_90": self.beta[k][1], "per_90_squared": self.beta[k][2], "goal_for": self.beta[k][3 + COUNTS], "goal_against": self.beta[k][4 + COUNTS] })),
            "red_cost_per_90": self.red_cost,
            "spread": ratings::SPREAD,
            "roles": by_role(&|k| json!(self.scale.role[k])),
            "unexplained": by_role(&|k| json!(self.spread[k])),
            "formula": "t = minutes on the pitch / 90. value = start + per_90*t + per_90_squared*t*t + sum(worth * count) + goal_for*(goals of his side while he is on) + goal_against*(goals against while he is on) - red_cost_per_90*(90 - minute of his red card)/90. With roles = [a, b, q, sd, c]: x = spread * ((value - a - b*t - q*t*t)/sd + c*min(t, 1)). rating = 6.5 + 3.5*tanh(x/3.5) when x > 0, else 6.5 + 6.5*tanh(x/6.5).",
            "example": { "role": "Midfielder", "minutes": 60, "counts": { "goal": 1, "foul": 2, "tackle_won": 1 }, "goals_for": 1, "goals_against": 0, "rating": self.scale.rate(2, 60.0, v) },
            "basis": "Learned from every recorded action of the Premier League matches of 2015/16 (StatsBomb open data); the weights differ by position, and `unexplained` is the usual size (constant, per 90) of what the counts cannot see, which the forecast draws at random and a page should leave out.",
        })
    }
}

/// A player's line in one simulated match in which he plays.
#[derive(Clone, Copy, Debug, Default)]
pub struct Line {
    pub minutes: f64,
    pub count: [f64; COUNTS],
    pub rating: f64,
}
fn thin(n: f64, p: f64, r: &mut Rng) -> f64 {
    (0..n as usize).filter(|_| r.f() < p).count() as f64
}

pub fn appear(p: &Profile, side: usize, d: &Draw, clock: &Clock, judge: &Judge, to_event_scale: &[f64; COUNTS], r: &mut Rng) -> Line {
    let started = r.f() < p.start / p.plays();
    let (on, off) = if started { (0.0, if r.f() < p.lasts { 90.0 } else { clock.off[r.below(10)] }) } else { (clock.on[r.below(10)], 90.0) };
    let red_at = (r.f() < p.red * (off - on) / 90.0).then(|| on + r.f() * (off - on));
    let off = red_at.unwrap_or(off);
    let t = (off - on) / 90.0;
    let (us, them) = on_pitch(&d.goals, side as u8, on, off);
    let mut c = [0.0; COUNTS];
    c[GOALS] = thin(us, p.share[G], r);
    c[ASSISTS] = thin(us - c[GOALS], (p.share[A] / (1.0 - p.share[G])).min(0.9), r);
    let stats = &d.stats[side];
    c[ON_TARGET] = thin(stats[SAVED] as f64, p.share[S] * t, r);
    c[OFF_TARGET] = thin(stats[OFF] as f64, p.share[M] * t, r);
    c[FOULS] = thin(stats[TEAM_FOULS] as f64, p.share[F] * t, r);
    for (k, rate) in [TACKLES, INTERCEPTIONS, CROSSES].into_iter().zip(p.rate) {
        c[k] = r.poisson(rate * t) as f64;
    }
    if p.role == 0 {
        c[SAVES] = thin(d.stats[1 - side][SAVED] as f64, t, r);
    }
    let mut scaled = c;
    scaled.iter_mut().zip(to_event_scale).for_each(|(c, s)| *c *= s);
    Line { minutes: off - on, count: c, rating: judge.rate(p.role, off - on, &scaled, us, them, red_at, r) }
}

/// Best on the pitch: he plays, and nobody rated above him does. Exact for each draw; the chances
/// of both squads add up to one. `men`: chance to play, and his rating in every draw if he plays.
pub fn best(men: &[(f64, Vec<f64>)]) -> Vec<f64> {
    let mut top = vec![0.0; men.len()];
    let mut order: Vec<usize> = (0..men.len()).collect();
    for k in 0..men.first().map_or(0, |m| m.1.len()) {
        order.sort_by(|x, y| men[*y].1[k].total_cmp(&men[*x].1[k]));
        let mut nobody = 1.0;
        for i in &order {
            top[*i] += nobody * men[*i].0;
            nobody *= 1.0 - men[*i].0;
        }
    }
    let sum: f64 = top.iter().sum();
    top.iter().map(|t| t / sum).collect()
}

/* ---------- the test ---------- */

/// Forecasts every rating of the second half-season from the first, and checks the ranges.
pub fn audit(name: &str, season: u16, games: &[Game], d: &Dataset, s: &[Slate], said: &[Said], squads: &[TeamGame], red_cost: f64) {
    let cut = games.len() / 2;
    let (rated, _) = ratings::cross_fit(games, red_cost);
    let judge = Judge::learn(games, &rated.iter().filter(|r| r.game < cut).collect::<Vec<_>>(), red_cost);
    let clock = Clock::learn(squads, season - 1..=season - 1);
    let m = moments(d);
    let react = Reactions::learn(s, said, &m, |y| y < season);
    let counts = matchstats::learn(&matchstats::rows(d, s, said, &m), season);
    let by: HashMap<(u16, u16), &Said> = s.iter().zip(said).filter(|(x, _)| x.f.comp == PL && x.f.season == season).map(|(x, y)| ((x.f.home, x.f.away), y)).collect();

    #[derive(Default, Clone)]
    struct Past { nineties: f64, starts: f64, apps: f64, full: f64, count: [f64; COUNTS], role: u8 }
    let mut past: HashMap<(u32, u32), Past> = HashMap::default();
    let mut played: HashMap<u32, f64> = HashMap::default();
    for g in &games[..cut] {
        for t in g.teams {
            *played.entry(t).or_default() += 1.0;
        }
    }
    for r in rated.iter().filter(|r| r.game < cut) {
        let p = past.entry((games[r.game].teams[r.man.side as usize], r.man.id)).or_default();
        p.nineties += r.man.minutes() as f64 / 90.0;
        p.starts += r.man.started as u8 as f64;
        p.apps += 1.0;
        p.full += (r.man.started && r.man.minutes() >= 88.0) as u8 as f64;
        p.role = r.man.role;
        p.count.iter_mut().zip(r.work.count).for_each(|(a, b)| *a += b);
    }
    let test: HashMap<usize, Vec<&Rated>> = rated.iter().filter(|r| r.game >= cut && r.man.minutes() > 0.0).fold(HashMap::default(), |mut m, r| { m.entry(r.game).or_insert_with(Vec::new).push(r); m });
    // Real and forecast ratings of men with an hour or more, and the best man of each match.
    type Hour = (u8, f64, Vec<f64>);
    let counted: std::sync::Mutex<Vec<(u8, bool, [f64; COUNTS], f64)>> = Default::default();
    let hours: std::sync::Mutex<Vec<Hour>> = Default::default();
    let bests: std::sync::Mutex<Vec<(usize, Vec<(u8, f64, f64, bool)>)>> = Default::default();
    for prior in [2.0, 5.0, 12.0] {
        let out: Vec<Vec<(u8, f64, [f64; 4], f64, f64)>> = test.par_iter().filter_map(|(i, list)| {
            let g = &games[*i];
            let y = by.get(&(d.clubs.get(&g.names[0])?, d.clubs.get(&g.names[1])?))?;
            let rates = y.rates.map(f64::exp);
            let mut r = Rng::new(*i as u64);
            let play = Match::new(&react, rates);
            let draws: Vec<Draw> = (0..300).map(|_| draw_match(&play, rates, &counts, &[[1.0; KINDS]; 2], &mut r)).collect();
            let mut out = vec![];
            let mut all: Vec<(u32, u8, f64, Vec<f64>)> = vec![];
            for side in 0..2 {
                let club = g.teams[side];
                let n = played[&club];
                // The squad as known at half-season: whoever has appeared.
                let squad: Vec<(u32, &Past)> = past.iter().filter(|(k, _)| k.0 == club).map(|(k, p)| (k.1, p)).collect();
                let per90: Vec<[f64; COUNTS]> = squad.iter().map(|(_, p)| std::array::from_fn(|k| (p.count[k] + prior * judge.usual[p.role as usize][k]) / (p.nineties + prior) + 1e-4)).collect();
                let mut prof: Vec<Profile> = squad.iter().zip(&per90).map(|((_, p), c)| Profile {
                    role: p.role, start: ((p.starts + 0.3) / (n + 0.9)).min(0.97), enter: ((p.apps - p.starts + 0.3) / (n - p.starts + 0.9)).min(0.95),
                    lasts: (p.full + 2.0) / (p.starts + 3.0), rate: [c[TACKLES], c[INTERCEPTIONS], c[CROSSES]], red: 0.0, ..Default::default()
                }).collect();
                let shares: Vec<[f64; 6]> = per90.iter().map(|c| [c[GOALS], c[ASSISTS], c[ON_TARGET], c[OFF_TARGET], c[FOULS], 0.1]).collect();
                share_out(&mut prof, &shares, [0.97, 0.7, 1.0, 1.0, 1.0, 1.0], &clock);
                if prior == 5.0 { all.extend(squad.iter().zip(&prof).map(|(x, q)| (x.0, q.role, q.plays(), draws.iter().map(|x| appear(q, side, x, &clock, &judge, &[1.0; COUNTS], &mut r).rating).collect()))) }
                for t in list.iter().filter(|t| t.man.side as usize == side && t.man.red.is_none()) {
                    let Some(k) = squad.iter().position(|x| x.0 == t.man.id) else { continue };
                    let lines: Vec<Line> = draws.iter().map(|x| appear(&prof[k], side, x, &clock, &judge, &[1.0; COUNTS], &mut r)).collect();
                    let pit = |f: &dyn Fn(&Line) -> f64, real: f64, r: &mut Rng| (lines.iter().filter(|l| f(l) < real).count() as f64 + r.f() * lines.iter().filter(|l| f(l) == real).count() as f64) / lines.len() as f64;
                    let q = [
                        pit(&|l| l.rating, t.rating, &mut r), pit(&|l| l.count[TACKLES], t.work.count[TACKLES], &mut r),
                        pit(&|l| l.count[ON_TARGET] + l.count[OFF_TARGET] + l.count[GOALS], t.work.count[ON_TARGET] + t.work.count[OFF_TARGET] + t.work.count[GOALS], &mut r),
                        pit(&|l| l.count[FOULS], t.work.count[FOULS], &mut r),
                    ];
                    if prior == 5.0 && t.man.minutes() >= 60.0 { let mut c = counted.lock().unwrap(); c.push((t.man.role, true, t.work.count, t.man.minutes() as f64)); c.extend(lines.iter().filter(|l| l.minutes >= 60.0).take(40).map(|l| (t.man.role, false, l.count, l.minutes))); }
                    if prior == 5.0 && t.man.minutes() >= 60.0 { hours.lock().unwrap().push((t.man.role, t.rating, lines.iter().filter(|l| l.minutes >= 60.0).map(|l| l.rating).collect())) }
                    out.push((t.man.role, past[&(club, t.man.id)].nineties, q, mean(&lines.iter().map(|l| l.rating).collect::<Vec<_>>()), t.rating));
                }
            }
            if prior == 5.0 {
                let who = list.iter().max_by(|a, b| a.rating.total_cmp(&b.rating)).unwrap();
                let p = best(&all.iter().map(|x| (x.2, x.3.clone())).collect::<Vec<_>>());
                let there: f64 = all.iter().map(|x| x.2).sum();
                bests.lock().unwrap().push((*i, all.iter().zip(&p).map(|(x, p)| (x.1, *p, x.2 / there, x.0 == who.man.id)).collect()));
            }
            Some(out)
        }).collect();
        let all: Vec<_> = out.into_iter().flatten().collect();
        let hold = |k: usize, lo: f64, f: &dyn Fn(&(u8, f64, [f64; 4], f64, f64)) -> bool| { let v: Vec<f64> = all.iter().filter(|x| f(x)).map(|x| x.2[k]).collect(); 100.0 * v.iter().filter(|p| **p >= lo && **p <= 1.0 - lo).count() as f64 / v.len() as f64 };
        println!("{name}, prior {prior} matches, n {}: rating 90% range holds {:.1}%, 50% range {:.1}%; keepers {:.1}/{:.1}, few minutes before {:.1}/{:.1}", all.len(), hold(0, 0.05, &|_| true), hold(0, 0.25, &|_| true), hold(0, 0.05, &|x| x.0 == 0), hold(0, 0.25, &|x| x.0 == 0), hold(0, 0.05, &|x| x.1 < 5.0), hold(0, 0.25, &|x| x.1 < 5.0));
        println!("   counts: tackles won {:.1}/{:.1}, shots {:.1}/{:.1}, fouls {:.1}/{:.1}; forecast mean {:.3} v real {:.3}, r {:.3}", hold(1, 0.05, &|_| true), hold(1, 0.25, &|_| true), hold(2, 0.05, &|_| true), hold(2, 0.25, &|_| true), hold(3, 0.05, &|_| true), hold(3, 0.25, &|_| true), mean(&all.iter().map(|x| x.3).collect::<Vec<_>>()), mean(&all.iter().map(|x| x.4).collect::<Vec<_>>()), ratings::correlation(&all.iter().map(|x| (x.3, x.4)).collect::<Vec<_>>()));
    }
    let quantile = |v: &mut Vec<f64>, q: f64| { v.sort_by(f64::total_cmp); v[((v.len() as f64 * q) as usize).min(v.len() - 1)] };
    let hours = hours.into_inner().unwrap();
    let counted = counted.into_inner().unwrap();
    for role in 0..4u8 { for real in [true, false] {
        let v: Vec<_> = counted.iter().filter(|c| c.0 == role && c.1 == real).collect();
        let n = v.len() as f64;
        println!("   {:<10} {} mean and spread of counts {}", crate::roster::ROLES[role as usize], if real { "real" } else { "said" }, (0..COUNTS).map(|k| { let m = v.iter().map(|c| c.2[k]).sum::<f64>() / n; format!("{m:.2}/{:.2}", (v.iter().map(|c| (c.2[k] - m).powi(2)).sum::<f64>() / n).sqrt()) }).collect::<Vec<_>>().join(" "));
    } }
    println!("   order goal assist on off tackle interception foul cross save; worths by role {:?}", judge.beta.iter().map(|b| b.iter().map(|x| (x * 100.0).round() / 100.0).collect::<Vec<_>>()).collect::<Vec<_>>());
    println!("   unexplained {:?} scale {:?}", judge.spread, judge.scale.role);
    println!("{name}, an hour or more: rating at 5, 25, 50, 75, 95 per cent, mean and spread");
    for role in 0..4u8 {
        let mine: Vec<&Hour> = hours.iter().filter(|h| h.0 == role && h.2.len() > 20).collect();
        let mut real: Vec<f64> = mine.iter().map(|h| h.1).collect();
        let mut said: Vec<f64> = mine.iter().flat_map(|h| h.2.iter().copied().take(100)).collect();
        let about = |v: &mut Vec<f64>| { let m = mean(v); let sd = mean(&v.iter().map(|x| (x - m).powi(2)).collect::<Vec<_>>()).sqrt(); format!("{}  mean {m:.3} spread {sd:.3}", [0.05, 0.25, 0.5, 0.75, 0.95].map(|q| format!("{:.2}", quantile(v, q))).join(" ")) };
        let own = mean(&mine.iter().map(|h| { let mut v = h.2.clone(); (quantile(&mut v, 0.95) - quantile(&mut v, 0.05)) / 3.29 }).collect::<Vec<_>>());
        let held = |lo: f64| 100.0 * mine.iter().filter(|h| { let p = h.2.iter().filter(|x| **x < h.1).count() as f64 / h.2.len() as f64; p >= lo && p <= 1.0 - lo }).count() as f64 / mine.len() as f64;
        println!("   {:<10} n {:<5} real {}\n{:22}said {}\n{:22}90% range / 3.29: each man {own:.2}, all real ratings {:.2}; 50% range held {:.1}%, 90% range {:.1}%", crate::roster::ROLES[role as usize], mine.len(), about(&mut real), "", about(&mut said), "", (quantile(&mut real, 0.95) - quantile(&mut real, 0.05)) / 3.29, held(0.25), held(0.05));
    }
    let mut bests = bests.into_inner().unwrap();
    bests.sort_by_key(|b| b.0);
    // The best man had not appeared for this club in the first half in some matches; those say nothing.
    let known: Vec<_> = bests.iter().filter(|b| b.1.iter().any(|x| x.3)).collect();
    println!("{name}, best man by our own rating: {} matches, {} left out because he was new to the club", known.len(), bests.len() - known.len());
    for (lo, hi) in [(0.0, 0.01), (0.01, 0.02), (0.02, 0.04), (0.04, 0.06), (0.06, 0.09), (0.09, 1.0)] {
        let v: Vec<_> = known.iter().flat_map(|b| &b.1).filter(|x| x.1 >= lo && x.1 < hi).collect();
        if !v.is_empty() { println!("   said {lo:.2} to {hi:.2}: n {:<5} said {:.4} happened {:.4}", v.len(), v.iter().map(|x| x.1).sum::<f64>() / v.len() as f64, v.iter().filter(|x| x.3).count() as f64 / v.len() as f64) }
    }
    let by = |f: &dyn Fn(&(u8, f64, f64, bool)) -> f64| [0, 1, 2, 3].map(|r| format!("{:.3}", known.iter().flat_map(|b| &b.1).filter(|x| x.0 == r).map(|x| f(x)).sum::<f64>() / known.len() as f64)).join(" ");
    println!("   goalkeepers, defenders, midfielders, forwards: said {}, happened {}", by(&|x| x.1), by(&|x| x.3 as u8 as f64));
    let rows: Vec<(u32, Vec<f64>)> = known.iter().map(|b| { let x = b.1.iter().find(|x| x.3).unwrap(); (b.0 as u32, vec![-x.2.ln(), -x.1.ln()]) }).collect();
    crate::offside::show("   which man is best", &["chance to play only", "stated chance"], &rows);
}
