// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! Substitutions: when a side changes, how many men at once, who goes off and who comes on. Minute
//! by minute, given the score, men sent off, changes and windows used. Learned on the seasons with
//! five changes. The law: five men, three windows and half-time, and nobody comes back.
use crate::data::Table;
use crate::facts::Book;
use crate::glm::{self, Link};
use crate::health::Records;
use crate::linalg::{cholesky, solve};
use crate::lineups::{Chances, SoFar};
use crate::util::{HashMap, Rng, day};
use rayon::prelude::*;

pub const MEN: usize = 5;
pub const WINDOWS: usize = 3;
/// Changes before the second half are written at minute 46.
pub const HALF: u8 = 46;

#[derive(Clone, Copy, Debug)]
pub struct Change { pub t: u8, pub off: u32, pub on: u32, pub hurt: bool }
/// One side of a past match.
pub struct Side {
    pub land: usize, pub season: u16, pub date: i32, pub club: u32, pub other: u32, pub home: bool,
    pub changes: Vec<Change>,
    /// (minute, by this side).
    pub goals: Vec<(u8, bool)>,
    pub reds: Vec<(u8, bool, u32)>,
    pub yellows: Vec<(u8, u32)>,
}
/// Every side of the league matches the loader lets through, from `from` on.
pub fn load(from: u16) -> Vec<Side> { load_of(from, &|c| crate::facts::CODES.iter().position(|x| *x == Some(c))) }
pub fn load_of(from: u16, land_of: &dyn Fn(&str) -> Option<usize>) -> Vec<Side> {
    let g = Table::read("transfermarkt/games.csv");
    let mut out: Vec<Side> = vec![];
    let mut at: HashMap<(u32, u32), usize> = HashMap::default();
    for r in &g.rows {
        let Some(land) = land_of(g.s(r, "competition_id")) else { continue };
        let id = |k: &str| g.s(r, k).parse::<u32>().unwrap();
        let season: u16 = g.s(r, "season").parse().unwrap();
        if season < from { continue }
        for (own, other, home) in [("home_club_id", "away_club_id", true), ("away_club_id", "home_club_id", false)] {
            at.insert((id("game_id"), id(own)), out.len());
            out.push(Side { land, season, date: day(g.s(r, "date")).unwrap(), club: id(own), other: id(other), home, changes: vec![], goals: vec![], reds: vec![], yellows: vec![] });
        }
    }
    let t = Table::read("transfermarkt/game_events.csv");
    for r in &t.rows {
        let n = |k: &str| t.s(r, k).parse::<u32>().unwrap_or(0);
        let Some(i) = at.get(&(n("game_id"), n("club_id"))).copied() else { continue };
        let (m, what) = ((n("minute") as u8).clamp(1, 90), t.s(r, "description"));
        let twin = i ^ 1;
        match t.s(r, "type") {
            "Substitutions" if n("player_in_id") > 0 => out[i].changes.push(Change { t: m, off: n("player_id"), on: n("player_in_id"), hurt: what.contains("njur") }),
            "Goals" => { out[i].goals.push((m, true)); out[twin].goals.push((m, false)) }
            "Cards" if what.contains("Red card") || what.contains("Second yellow") => { out[i].reds.push((m, true, n("player_id"))); out[twin].reds.push((m, false, 0)) }
            "Cards" => out[i].yellows.push((m, n("player_id"))),
            _ => {}
        }
    }
    for s in &mut out {
        s.changes.sort_by_key(|c| c.t);
        // One stop of play can run over the minute: neighbours in time are one window.
        for i in 1..s.changes.len() { if s.changes[i].t != HALF && s.changes[i - 1].t != HALF && s.changes[i].t <= s.changes[i - 1].t + 1 { s.changes[i].t = s.changes[i - 1].t } }
    }
    out.retain(|s| !s.changes.is_empty());
    out
}

/// What the laws know at one moment.
#[derive(Clone, Copy, Debug, Default)]
pub struct Now { pub t: u8, pub lead: i32, pub used: usize, pub windows: usize, pub last: u8, pub own_red: u8, pub down: i32, pub england: bool }
fn band(t: u8) -> usize {
    [31, 46, 47, 55, 60, 65, 70, 75, 80, 85, 90].iter().filter(|e| t >= **e).count()
}
fn part(t: u8) -> usize {
    [47, 60, 75].iter().filter(|e| t >= **e).count()
}
const W: usize = 40;
/// Rejected candidate 132 is only switched on by its own test.
static TRY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
/// Terms of candidate 132: England from minute 47 to 60, and England after minute 75.
const CLOCK: [usize; 2] = [38, 39];
/// The chance that a side opens a window in this minute, for reasons of play.
fn window_row(n: &Now) -> [f64; W] {
    let mut x = [0.0; W];
    x[band(n.t)] = 1.0;
    if n.t >= HALF {
        if n.lead < 0 { x[12 + part(n.t)] = 1.0 }
        if n.lead > 0 { x[16 + part(n.t)] = 1.0 }
        x[20] = (n.lead < -1) as u8 as f64;
        x[21] = (n.lead > 1) as u8 as f64;
    }
    let late = (n.t >= 75) as u8 as f64;
    if n.windows > 0 { x[21 + n.windows.min(2)] = 1.0; x[23 + n.windows.min(2)] = late }
    x[26] = n.used as f64;
    x[27] = n.used as f64 * late;
    x[28] = (n.used >= 4) as u8 as f64;
    let since = if n.last == 0 { 99 } else { n.t - n.last };
    x[29] = (since <= 4) as u8 as f64;
    x[30] = (since <= 9) as u8 as f64;
    x[31] = (n.own_red > 0 && n.t - n.own_red <= 8) as u8 as f64;
    x[32] = n.down as f64;
    x[33] = n.england as u8 as f64;
    if n.england {
        x[34] = (n.t == HALF && n.lead < 0) as u8 as f64;
        x[35] = (n.t == HALF) as u8 as f64;
        if TRY.load(std::sync::atomic::Ordering::Relaxed) {
            x[CLOCK[0]] = (n.t > HALF && n.t <= 60) as u8 as f64;
            x[CLOCK[1]] = (n.t > 75) as u8 as f64;
        }
        x[36] = late;
        // Men who can only come on if this window is used.
        x[37] = (n.windows == 2) as u8 as f64 * late;
    }
    x
}
const V: usize = 17;
/// One more man in the same window, after `k` already.
fn more_row(n: &Now, k: usize) -> [f64; V] {
    let mut x = [0.0; V];
    x[part(n.t)] = 1.0;
    x[4] = (k == 2) as u8 as f64;
    x[5] = (k >= 3) as u8 as f64;
    x[6] = (n.used + k == 4) as u8 as f64;
    x[7] = (n.windows + (n.t != HALF) as usize == WINDOWS) as u8 as f64;
    x[8] = (n.lead < 0) as u8 as f64;
    x[9] = (n.lead > 0) as u8 as f64;
    x[10] = (n.used + k) as f64;
    x[11] = n.england as u8 as f64;
    x[12] = (n.t == 90) as u8 as f64;
    // The last window: whoever is still to come on must come now.
    let (last, left) = (x[7], (MEN - n.used).saturating_sub(k) as f64);
    x[13] = last * left;
    x[14] = last * n.england as u8 as f64;
    x[15] = last * (n.t >= 75) as u8 as f64;
    x[16] = (n.t == HALF && n.lead < 0) as u8 as f64;
    x
}
const I: usize = 8;
/// A man of the side has to go off hurt.
fn hurt_row(n: &Now) -> [f64; I] {
    let mut x = [0.0; I];
    x[match n.t { 0..=30 => 0, 31..=45 => 1, HALF => 2, 47..=69 => 3, 70..=89 => 4, _ => 5 }] = 1.0;
    x[6] = n.used as f64;
    x[7] = n.england as u8 as f64;
    x
}

/// A man of the squad, for one match. `lasts` and `enter`: log-odds of playing to the end when he
/// starts, and of coming on when he does not.
#[derive(Clone, Copy, Debug, Default)]
pub struct Man { pub role: u8, pub lasts: f64, pub enter: f64, pub start: f64, pub age: f64, pub past: f64, /** His share of starts this season that lasted, by minutes per start. */ pub rule: f64, /** 0 for a man who cannot be there; under 1 for one who hardly can. */ pub there: f64 }
const OFF: usize = 15;
fn off_row(m: &Man, n: &Now, booked: bool, came: bool) -> [f64; OFF] {
    let (d, mid, f) = ((m.role == 1) as u8 as f64, (m.role == 2) as u8 as f64, (m.role == 3) as u8 as f64);
    let (behind, ahead, late) = ((n.lead < 0) as u8 as f64, (n.lead > 0) as u8 as f64, (n.t >= 75) as u8 as f64);
    let b = booked as u8 as f64;
    let l = if came { 0.0 } else { m.lasts };
    [d, f, l, b, b * d, b * (n.t == HALF) as u8 as f64, came as u8 as f64, (m.age - 26.0) / 5.0, behind * d, behind * f, ahead * d, ahead * f, l * late, late * mid, if came { 0.0 } else { log_odds(m.rule) }]
}
const ON: usize = 15;
fn on_row(m: &Man, off: u8, n: &Now) -> [f64; ON] {
    let mut x = [0.0; ON];
    let late = (n.t >= 75) as u8 as f64;
    if m.role != off { x[(off as usize - 1) * 2 + (m.role as usize - 1) - (m.role > off) as usize] = 1.0 }
    x[6] = m.enter;
    x[7] = m.start;
    x[8] = ((n.lead < 0) && m.role == 3) as u8 as f64;
    x[9] = ((n.lead > 0) && m.role == 1) as u8 as f64;
    x[10] = ((n.lead < 0) && m.role == 1) as u8 as f64;
    x[11] = ((n.lead > 0) && m.role == 3) as u8 as f64;
    x[12] = m.enter * late;
    x[13] = m.start * late;
    x[14] = m.start.max(0.0);
    x
}
const HIT: usize = 5;
fn hit_row(m: &Man) -> [f64; HIT] {
    [(m.role == 0) as u8 as f64, (m.role == 1) as u8 as f64, (m.role == 3) as u8 as f64, (m.age - 26.0) / 5.0, m.past.ln_1p()]
}

/// One choice out of several: rows of the men there, and the one taken.
type Choice = (Vec<Vec<f64>>, usize);
fn choose(v: &[Choice], k: usize) -> Vec<f64> {
    let mut b = vec![0.0; k];
    for _ in 0..12 {
        let zero = || (vec![0.0; k], vec![0.0; k * k]);
        let (mut g, mut h) = v.par_iter().fold(zero, |(mut g, mut h), (rows, hit)| {
            let p = odds(&b, rows);
            let mean: Vec<f64> = (0..k).map(|j| rows.iter().zip(&p).map(|(r, p)| r[j] * p).sum()).collect();
            for j in 0..k { g[j] += rows[*hit][j] - mean[j] }
            for (r, p) in rows.iter().zip(&p) { for i in 0..k { for j in 0..=i { h[i * k + j] += p * (r[i] - mean[i]) * (r[j] - mean[j]) } } }
            (g, h)
        }).reduce(zero, |(mut a, mut b), (c, d)| { a.iter_mut().zip(c).for_each(|(x, y)| *x += y); b.iter_mut().zip(d).for_each(|(x, y)| *x += y); (a, b) });
        for i in 0..k {
            g[i] -= 3.0 * b[i];
            h[i * k + i] += 3.0;
            for j in 0..i { h[j * k + i] = h[i * k + j] }
        }
        assert!(cholesky(&mut h, k));
        solve(&h, k, &mut g);
        b.iter_mut().zip(&g).for_each(|(b, g)| *b += g);
        if g.iter().all(|x| x.abs() < 1e-6) { break }
    }
    b
}
fn odds(b: &[f64], rows: &[Vec<f64>]) -> Vec<f64> {
    let z: Vec<f64> = rows.iter().map(|r| r.iter().zip(b).map(|(x, b)| x * b).sum()).collect();
    let top = z.iter().copied().fold(f64::MIN, f64::max);
    let e: Vec<f64> = z.iter().map(|z| (z - top).exp()).collect();
    let all: f64 = e.iter().sum();
    e.into_iter().map(|e| e / all).collect()
}
fn logistic(b: &[f64], x: &[f64]) -> f64 {
    1.0 / (1.0 + (-b.iter().zip(x).map(|(a, b)| a * b).sum::<f64>()).exp())
}

fn lifted(p: f64, by: f64) -> f64 {
    if by == 0.0 { p } else { 1.0 / (1.0 + (1.0 / p - 1.0) * (-by).exp()) }
}
/// The laws learned: windows, men per window, injuries, who goes off, who comes on, who is hurt.
#[derive(Clone, Debug)]
pub struct Laws { /** Log-odds added to every window and extra man after half-time, so a season keeps its own level. */ pub level: f64, window: Vec<f64>, more: Vec<f64>, hurt: Vec<f64>, off: Vec<f64>, on: Vec<f64>, hit: Vec<f64> }
/// A side of a past match with everything known about its men before kick-off.
pub struct Team<'a> { pub side: &'a Side, pub ids: Vec<u32>, pub men: Vec<Man>, pub xi: Vec<usize>, pub minutes: Vec<f64>, pub entered: Vec<bool> }
/// The usual log-odds of lasting a match, by role, from the starts of a set of matches.
pub fn log_odds(p: f64) -> f64 {
    let p = p.clamp(0.02, 0.98);
    (p / (1.0 - p)).ln()
}
/// Starts of every man in date order, and whether he lasted.
pub type Stays = HashMap<u32, Vec<(i32, bool)>>;
pub fn stays(b: &Book) -> Stays {
    let mut out: Stays = HashMap::default();
    for s in b.sheets.values().flatten() { for q in s.squad.iter().filter(|q| q.started && q.red == 0 && q.yellow < 2) { out.entry(q.player).or_default().push((s.date, q.minutes >= 90.0)) } }
    out.values_mut().for_each(|v| v.sort_unstable());
    out
}
/// Log-odds that he lasts a match he starts, from his last forty starts before `day`.
pub fn lasts(stays: &Stays, p: u32, role: u8, day: i32) -> f64 {
    let past = stays.get(&p).map_or(&[][..], |v| &v[..v.partition_point(|x| x.0 < day)]);
    let past = &past[past.len().saturating_sub(40)..];
    let usual = [0.97, 0.78, 0.55, 0.40][role as usize];
    log_odds((past.iter().filter(|x| x.1).count() as f64 + 4.0 * usual) / (past.len() as f64 + 4.0))
}
/// Squads as they were known on the morning of each match: every man named before or that day.
pub fn teams<'a>(b: &Book, r: &Records, m: &Chances, sides: &'a [Side]) -> Vec<Team<'a>> {
    let roles = crate::race::roles();
    let stays = stays(b);
    sides.par_iter().filter_map(|s| {
        let list: Vec<_> = b.sheets.get(&s.club)?.iter().filter(|x| x.season == s.season && x.date <= s.date).collect();
        let (today, before) = list.split_last()?;
        if today.date != s.date || today.squad.iter().filter(|q| q.started).count() != 11 { return None }
        let mut ids: Vec<u32> = list.iter().flat_map(|x| x.squad.iter().map(|q| q.player)).collect();
        ids.sort_unstable();
        ids.dedup();
        ids.retain(|p| !r.moves.get(p).is_some_and(|v| v.iter().any(|x| x.1 == s.club && x.0 > list[0].date && x.0 <= s.date)));
        let n = before.len() as f64;
        let men: Vec<Man> = ids.iter().map(|p| {
            let seen: Vec<Option<&crate::facts::Seen>> = before.iter().map(|x| x.squad.iter().find(|q| q.player == *p)).collect();
            let count = |f: &dyn Fn(&crate::facts::Seen) -> bool| seen.iter().flatten().filter(|q| f(q)).count() as f64;
            let last = seen.iter().rposition(|q| q.is_some_and(|q| q.minutes > 0.0));
            let so = SoFar { games: n, starts: count(&|q| q.started), appearances: count(&|q| q.minutes > 0.0 || q.started), missed: Some(last.map_or(n, |l| n - 1.0 - l as f64)), offence: None, shown: None, cups: [0, 0] };
            let role = roles.get(p).copied().unwrap_or(2);
            let mean = seen.iter().flatten().filter(|q| q.started).map(|q| q.minutes as f64).sum::<f64>() / so.starts.max(1.0);
            let rule = (so.starts * ((mean.clamp(45.0, 90.0) - 68.0) / 22.0).clamp(0.02, 0.98) + 4.0 * crate::roster::LASTS[role as usize]) / (so.starts + 4.0);
            Man { there: 1.0, rule, role, lasts: lasts(&stays, *p, role, s.date), enter: log_odds(m.enter(role == 0, &so, 1.0)), start: log_odds(m.start(role == 0, &so, 1.0)), age: r.age(*p, s.date), past: r.past(*p, s.date) }
        }).collect();
        let find = |p: u32| ids.iter().position(|x| *x == p);
        let xi: Vec<usize> = today.squad.iter().filter(|q| q.started).filter_map(|q| find(q.player)).collect();
        let minutes = ids.iter().map(|p| today.squad.iter().find(|q| q.player == *p).map_or(0.0, |q| q.minutes as f64)).collect();
        let entered = ids.iter().map(|p| s.changes.iter().any(|c| c.on == *p)).collect();
        (xi.len() == 11).then_some(Team { side: s, ids, men, xi, minutes, entered })
    }).collect()
}
impl Side {
    fn now(&self, t: u8, england: bool) -> Now {
        // Changes at the half-time break know the score of the first half.
        let before = |m: u8| m < t;
        let lead = self.goals.iter().filter(|g| before(g.0)).map(|g| if g.1 { 1 } else { -1 }).sum();
        let own_red = self.reds.iter().filter(|x| x.1 && before(x.0)).map(|x| x.0).max().unwrap_or(0);
        let down = self.reds.iter().filter(|x| before(x.0)).map(|x| if x.1 { 1 } else { -1 }).sum();
        let gone: Vec<&Change> = self.changes.iter().filter(|c| c.t < t).collect();
        let mut stops: Vec<u8> = gone.iter().map(|c| c.t).filter(|x| *x != HALF).collect();
        stops.dedup();
        Now { t, lead, used: gone.len(), windows: stops.len(), last: gone.last().map_or(0, |c| c.t), own_red, down, england }
    }
}
type Rows = (Vec<f64>, Vec<f64>);
struct Data { window: Rows, more: Rows, hurt: Rows, off: Vec<Choice>, on: Vec<Choice>, hit: Vec<Choice> }
fn data(v: &[&Team]) -> Data {
    let parts: Vec<Data> = v.par_iter().map(|x| {
        let mut o = Data { window: Default::default(), more: Default::default(), hurt: Default::default(), off: vec![], on: vec![], hit: vec![] };
        let (s, england) = (x.side, x.side.land == 0);
        let find = |p: u32| x.ids.iter().position(|q| *q == p);
        let mut on: Vec<(usize, bool)> = x.xi.iter().map(|i| (*i, false)).collect();
        let mut used: Vec<usize> = x.xi.clone();
        for t in 1..=90u8 {
            let n = s.now(t, england);
            for p in s.reds.iter().filter(|r| r.1 && r.0 + 1 == t) { on.retain(|m| Some(m.0) != find(p.2)) }
            let here: Vec<&Change> = s.changes.iter().filter(|c| c.t == t).collect();
            let play = here.iter().filter(|c| !c.hurt).count();
            if n.used < MEN && (n.windows < WINDOWS || t == HALF) {
                o.window.0.extend(window_row(&n));
                o.window.1.push((play > 0) as u8 as f64);
                // The reason is written down fully in England only.
                if england { o.hurt.0.extend(hurt_row(&n)); o.hurt.1.push((here.len() > play) as u8 as f64) }
            }
            for k in 1..=play { if n.used + k < MEN { o.more.0.extend(more_row(&n, k)); o.more.1.push((k < play) as u8 as f64) } }
            for c in here {
                let (Some(a), Some(b)) = (find(c.off), find(c.on)) else { continue };
                let booked = |i: usize| s.yellows.iter().any(|y| y.0 < t && find(y.1) == Some(i));
                if let Some(hit) = on.iter().position(|m| m.0 == a) {
                    if c.hurt { o.hit.push((on.iter().map(|m| hit_row(&x.men[m.0]).to_vec()).collect(), hit)) }
                    else if x.men[a].role > 0 {
                        let field: Vec<&(usize, bool)> = on.iter().filter(|m| x.men[m.0].role > 0).collect();
                        o.off.push((field.iter().map(|m| off_row(&x.men[m.0], &n, booked(m.0), m.1).to_vec()).collect(), field.iter().position(|m| m.0 == a).unwrap()));
                    }
                }
                if x.men[a].role > 0 && x.men[b].role > 0 {
                    let bench: Vec<usize> = (0..x.men.len()).filter(|i| x.men[*i].role > 0 && !used.contains(i)).collect();
                    if let Some(hit) = bench.iter().position(|i| *i == b) { o.on.push((bench.iter().map(|i| on_row(&x.men[*i], x.men[a].role, &n).to_vec()).collect(), hit)) }
                }
                on.retain(|m| m.0 != a);
                on.push((b, true));
                used.push(b);
            }
        }
        o
    }).collect();
    let mut all = Data { window: Default::default(), more: Default::default(), hurt: Default::default(), off: vec![], on: vec![], hit: vec![] };
    for p in parts {
        for (a, b) in [(&mut all.window, p.window), (&mut all.more, p.more), (&mut all.hurt, p.hurt)] { a.0.extend(b.0); a.1.extend(b.1) }
        all.off.extend(p.off); all.on.extend(p.on); all.hit.extend(p.hit);
    }
    all
}
fn fit(r: &Rows, k: usize) -> Vec<f64> {
    glm::fit(Link::Logit, &r.0, k, &r.1, &vec![0.0; r.1.len()], &vec![1.0; r.1.len()], 1.0)
}
fn laws(d: &Data) -> Laws {
    Laws { level: 0.0, window: fit(&d.window, W), more: fit(&d.more, V), hurt: fit(&d.hurt, I), off: choose(&d.off, OFF), on: choose(&d.on, ON), hit: choose(&d.hit, HIT) }
}
/// Learned on seasons `from` to `before`, England from 2022/23, elsewhere from 2020/21.
pub fn learn(b: &Book, r: &Records, m: &Chances, sides: &[Side], before: u16) -> Laws {
    let t = teams(b, r, m, sides);
    laws(&data(&t.iter().filter(|t| five(t) && t.side.season < before).collect::<Vec<_>>()))
}
fn five(t: &Team) -> bool {
    t.side.season >= if t.side.land == 0 { 2022 } else { 2020 }
}

/* ---------- one match ---------- */

/// Eleven starters: a goalkeeper and ten others, each with his own chance to start.
pub fn starters(role: &dyn Fn(usize) -> u8, start: &[f64], r: &mut Rng) -> Vec<usize> {
    let keepers: Vec<usize> = (0..start.len()).filter(|i| role(*i) == 0).collect();
    let mut v = vec![keepers[r.pick(&keepers.iter().map(|i| start[*i] + 1e-12).collect::<Vec<_>>())]];
    let mut field: Vec<usize> = (0..start.len()).filter(|i| role(*i) > 0 && start[*i] > 0.0).collect();
    // Chances that do not add up to ten, because men are out, are moved up together.
    let at = |d: f64, i: usize| { let p = start[i].clamp(1e-9, 1.0 - 1e-9); 1.0 / (1.0 + (1.0 - p) / p * (-d).exp()) };
    let sum = |d: f64| field.iter().map(|i| at(d, *i)).sum::<f64>();
    let mut d = 0.0;
    if (sum(0.0) - 10.0).abs() > 0.01 {
        let (mut lo, mut hi) = (-12.0, 12.0);
        for _ in 0..40 { d = (lo + hi) / 2.0; if sum(d) < 10.0 { lo = d } else { hi = d } }
    }
    // Systematic sampling keeps every man's own chance.
    r.shuffle(&mut field);
    let (mut mark, mut run) = (r.f(), 0.0);
    for i in &field {
        run += at(d, *i);
        if run > mark && v.len() < 11 { v.push(*i); mark += 1.0 }
    }
    // Rounding can leave the last place open; it goes to the likeliest man left.
    while v.len() < 11 { v.push(*field.iter().filter(|i| !v.contains(i)).max_by(|a, b| start[**a].total_cmp(&start[**b])).unwrap()) }
    v
}

/// What happens to a side in one drawn match.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Swap { pub t: f64, pub off: usize, pub on: usize, pub hurt: bool }
pub struct Course {
    /// Starters first, then substitutes: (man, on, off).
    pub spells: Vec<(usize, f64, f64)>,
    pub swaps: Vec<Swap>,
    /// Men booked and sent off, in the order asked for; None when nobody was left to take it.
    pub booked: Vec<Option<usize>>,
    pub red: Vec<Option<usize>>,
}
/// What is fixed before the changes: goals of either side, bookings and reds of this side, reds of the other.
pub struct Script<'a> { pub goals: &'a [(f64, bool)], pub yellow: &'a [f64], pub red: &'a [f64], pub other_red: &'a [f64] }
impl Laws {
    /// Changes per side in an average match between average sides.
    pub fn usual(&self, react: &crate::inplay::Reactions) -> f64 {
        const N: usize = 6000;
        let men: Vec<Man> = (0..23).map(|i| Man { role: [0, 1, 1, 1, 1, 2, 2, 2, 3, 3, 3, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3][i], lasts: 0.5, enter: -0.5, start: if i < 11 { 1.0 } else { -1.5 }, age: 26.0, past: 1.0, rule: 0.6, there: 1.0 }).collect();
        let xi: Vec<usize> = (0..11).collect();
        let m = crate::inplay::Match::new(react, [1.6, 1.25]);
        (0..N).into_par_iter().map(|k| {
            let mut r = Rng::new(k as u64 + 31);
            let (goals, reds, _) = m.play(&mut r);
            let me = (k % 2) as u8;
            let goals: Vec<(f64, bool)> = goals.iter().map(|g| (g.0 as f64 + 0.5, g.1 == me)).collect();
            let red: Vec<Vec<f64>> = [me, 1 - me].iter().map(|x| reds.iter().filter(|g| g.1 == *x).map(|g| g.0 as f64 + 0.5).collect()).collect();
            self.play(&men, &xi, true, &Script { goals: &goals, yellow: &[], red: &red[0], other_red: &red[1] }, &|_, _| 1.0, &mut |_, _, _, _| (), &mut r).swaps.len() as f64
        }).sum::<f64>() / N as f64
    }
    /// Raised or lowered towards the number of changes seen this season. In fourteen past league
    /// seasons, 0.68 of what set the first half apart from the season before was still there in the second.
    pub fn settle(&self, seen: f64, react: &crate::inplay::Reactions) -> Laws {
        let base = self.usual(react);
        let want = base + 0.68 * (seen - base);
        let (mut lo, mut hi) = (-1.5, 1.5);
        for _ in 0..14 {
            let mid = (lo + hi) / 2.0;
            if (Laws { level: mid, ..self.clone() }).usual(react) < want { lo = mid } else { hi = mid }
        }
        Laws { level: (lo + hi) / 2.0, ..self.clone() }
    }
    /// `weigh`: chance of a booking (0) or a red card (1) for a man. `tell(man, off, minute, chance)` hears
    /// every chance on the way, also those that did not come about, so rare ones need no luck to be counted.
    pub fn play(&self, men: &[Man], xi: &[usize], england: bool, s: &Script, weigh: &dyn Fn(usize, usize) -> f64, tell: &mut dyn FnMut(usize, bool, f64, f64), r: &mut Rng) -> Course {
        let mut c = Course { spells: xi.iter().map(|i| (*i, 0.0, 90.0)).collect(), swaps: vec![], booked: vec![None; s.yellow.len()], red: vec![None; s.red.len()] };
        let (mut windows, mut last, mut own_red) = (0usize, 0u8, 0u8);
        let mut booked: Vec<usize> = vec![];
        let hit: Vec<f64> = men.iter().map(|m| hit_row(m).iter().zip(&self.hit).map(|(a, b)| a * b).sum::<f64>().exp()).collect();
        let on = |c: &Course, x: f64| -> Vec<usize> { (0..c.spells.len()).filter(|k| c.spells[*k].1 <= x && x < c.spells[*k].2).collect() };
        // Men who can still come on for a man of this role, with their chances.
        let bench = |c: &Course, role: u8, now: &Now| -> (Vec<usize>, Vec<f64>) {
            let free: Vec<usize> = (0..men.len()).filter(|i| men[*i].there > 0.0 && (men[*i].role == 0) == (role == 0) && !c.spells.iter().any(|s| s.0 == *i)).collect();
            let mut p: Vec<f64> = if role == 0 { free.iter().map(|i| 1.0 / (1.0 + (-men[*i].start).exp())).collect() } else if free.is_empty() { vec![] } else { odds(&self.on, &free.iter().map(|i| on_row(&men[*i], role, now).to_vec()).collect::<Vec<_>>()) };
            p.iter_mut().zip(&free).for_each(|(p, i)| *p *= men[*i].there);
            let all: f64 = p.iter().sum();
            p.iter_mut().for_each(|p| *p /= all);
            (free, p)
        };
        for t in 1..=90u8 {
            // Half-time comes after everything in the first half and before the second.
            let (lo, at) = (t as f64 - 1.0, if t == HALF { 45.0 } else { t as f64 - 1.0 + 0.98 * r.f() });
            let mut stop = false;
            let lead: i32 = s.goals.iter().filter(|g| g.0 < lo).map(|g| if g.1 { 1 } else { -1 }).sum();
            let down = s.red.iter().filter(|x| **x < lo).count() as i32 - s.other_red.iter().filter(|x| **x < lo).count() as i32;
            let now = Now { t, lead, used: c.swaps.len(), windows, last, own_red, down, england };
            let mut left = MEN - c.swaps.len();
            let change = |c: &mut Course, k: usize, hurt: bool, tell: &mut dyn FnMut(usize, bool, f64, f64), r: &mut Rng| -> bool {
                let role = men[c.spells[k].0].role;
                let (free, p) = bench(c, role, &now);
                if free.is_empty() { return false }
                if role > 0 { for (i, p) in free.iter().zip(&p) { tell(*i, false, at, *p) } }
                let i = free[r.pick(&p)];
                c.swaps.push(Swap { t: at, off: c.spells[k].0, on: i, hurt });
                c.spells[k].2 = at;
                c.spells.push((i, at, 90.0));
                true
            };
            if left > 0 && (windows < WINDOWS || t == HALF) {
                let v = on(&c, at);
                let (h, w): (f64, Vec<f64>) = (logistic(&self.hurt, &hurt_row(&now)), v.iter().map(|k| hit[c.spells[*k].0]).collect());
                let all: f64 = w.iter().sum();
                for (k, w) in v.iter().zip(&w) {
                    let (i, p) = (c.spells[*k].0, h * w / all);
                    if men[i].role > 0 { tell(i, true, at, p) }
                    else { let (free, q) = bench(&c, 0, &now); if !free.is_empty() { tell(i, true, at, p) } for (j, q) in free.iter().zip(q) { tell(*j, false, at, p * q) } }
                }
                if r.f() < h && change(&mut c, v[r.pick(&w)], true, tell, r) { (left, stop) = (left - 1, true) }
                if left > 0 && r.f() < lifted(logistic(&self.window, &window_row(&now)), if t >= HALF { self.level } else { 0.0 }) {
                    let mut k = 0;
                    loop {
                        // Not a man who has only just come on.
                        let v: Vec<usize> = on(&c, at).into_iter().filter(|k| men[c.spells[*k].0].role > 0 && c.spells[*k].1 < at).collect();
                        if v.is_empty() { break }
                        let p = odds(&self.off, &v.iter().map(|k| off_row(&men[c.spells[*k].0], &now, booked.contains(&c.spells[*k].0), c.spells[*k].1 > 0.0).to_vec()).collect::<Vec<_>>());
                        for (k, p) in v.iter().zip(&p) { tell(c.spells[*k].0, true, at, *p) }
                        if !change(&mut c, v[r.pick(&p)], false, tell, r) { break }
                        (k, left, stop) = (k + 1, left - 1, true);
                        if left == 0 || r.f() >= lifted(logistic(&self.more, &more_row(&now, k)), self.level) { break }
                    }
                }
            }
            if stop {
                last = t;
                if t != HALF { windows += 1 }
            }
            // Cards of this minute, in order.
            let mut cards: Vec<(f64, bool, usize)> = s.yellow.iter().enumerate().map(|(j, x)| (*x, false, j)).chain(s.red.iter().enumerate().map(|(j, x)| (*x, true, j))).filter(|x| x.0 >= lo && x.0 < lo + 1.0).collect();
            cards.sort_by(|a, b| a.0.total_cmp(&b.0));
            for (x, red, j) in cards {
                if !red {
                    let v: Vec<usize> = on(&c, x).into_iter().map(|k| c.spells[k].0).filter(|i| !booked.contains(i)).collect();
                    if v.is_empty() { continue }
                    let i = v[r.pick(&v.iter().map(|i| weigh(*i, 0) + 1e-9).collect::<Vec<_>>())];
                    booked.push(i);
                    c.booked[j] = Some(i);
                    continue;
                }
                // A man already off later in this minute is left out, or his substitute would replace nobody.
                let still = |c: &Course| -> Vec<usize> { on(c, x).into_iter().filter(|k| c.spells[*k].2 == 90.0).collect() };
                let v = still(&c);
                let k = v[r.pick(&v.iter().map(|k| weigh(c.spells[*k].0, 1) + 1e-12).collect::<Vec<_>>())];
                c.red[j] = Some(c.spells[k].0);
                own_red = t;
                c.spells[k].2 = x;
                if men[c.spells[k].0].role > 0 || c.swaps.len() == MEN || windows == WINDOWS && x != 45.0 { continue }
                // The reserve goalkeeper comes on for a man in the field.
                let (free, q) = bench(&c, 0, &now);
                let v: Vec<usize> = still(&c).into_iter().filter(|k| c.spells[*k].1 < x && men[c.spells[*k].0].role > 0).collect();
                if free.is_empty() || v.is_empty() { continue }
                for (i, q) in free.iter().zip(&q) { tell(*i, false, x, *q) }
                let p = odds(&self.off, &v.iter().map(|k| off_row(&men[c.spells[*k].0], &now, false, c.spells[*k].1 > 0.0).to_vec()).collect::<Vec<_>>());
                for (k, p) in v.iter().zip(&p) { tell(c.spells[*k].0, true, x, *p) }
                let (k, i) = (v[r.pick(&p)], free[r.pick(&q)]);
                c.swaps.push(Swap { t: x, off: c.spells[k].0, on: i, hurt: false });
                c.spells[k].2 = x;
                c.spells.push((i, x, 90.0));
                windows += 1;
                last = t;
            }
        }
        c
    }
}

/* ---------- the test ---------- */

/// Candidate 132: does England need a clock of its own for changes?
/// One judged side: week, season, land, and for each law the loss of the plainest rule and of the law.
pub type Lawful = (u32, u16, usize, [[f64; 2]; 4]);
pub const LAWS: [&str; 4] = ["a window opens (plain: by time)", "one more man in it (plain: by time)", "who goes off (plain: anyone)", "who comes on (plain: anyone)"];
/// The laws learned on the five leagues before each season, judged on `lands`. `dealt`: who goes off and who comes on
/// dealt out at random, in learning and in judging.
pub fn unseen(b: &Book, sides: &[Side], lands: &[usize], years: std::ops::RangeInclusive<u16>, dealt: Option<u64>) -> Vec<Lawful> {
    let r = Records::load();
    let mut out = vec![];
    for year in years {
        let (dated, _) = crate::lineups::learn(b, year);
        let t = teams(b, &r, &dated, sides);
        let mut d = data(&t.iter().filter(|t| crate::health::LANDS.contains(&t.side.land) && five(t) && t.side.season < year).collect::<Vec<_>>());
        if let Some(s) = dealt { let mut g = Rng::new(s + year as u64); for c in d.off.iter_mut().chain(&mut d.on) { c.1 = (g.f() * c.0.len() as f64) as usize } }
        let l = laws(&d);
        let cut = |r: &Rows, k: usize, on: &[usize]| { let x: Vec<f64> = r.0.chunks(k).flat_map(|x| on.iter().map(|i| x[*i]).collect::<Vec<_>>()).collect(); let b = fit(&(x, r.1.clone()), on.len()); let mut w = vec![0.0; k]; for (i, b) in on.iter().zip(b) { w[*i] = b } w };
        let time: Vec<usize> = (0..12).chain([33]).collect();
        let plain = (cut(&d.window, W, &time), cut(&d.more, V, &[0, 1, 2, 3, 11]));
        out.extend(t.par_iter().filter(|t| t.side.season == year && lands.contains(&t.side.land)).map(|t| {
            let mut e = data(&[t]);
            if let Some(s) = dealt { let mut g = Rng::new(s * 1_000_003 + t.side.date as u64 * 5003 + t.side.club as u64); for c in e.off.iter_mut().chain(&mut e.on) { c.1 = (g.f() * c.0.len() as f64) as usize } }
            let sum = |r: &Rows, k: usize, b: &[f64]| r.0.chunks(k).zip(&r.1).map(|(x, y)| { let p = logistic(b, x); -(if *y > 0.5 { p } else { 1.0 - p }).ln() }).sum::<f64>();
            let who = |v: &[Choice], b: &[f64]| [v.iter().map(|(r, _)| (r.len() as f64).ln()).sum::<f64>(), v.iter().map(|(r, h)| -odds(b, r)[*h].ln()).sum()];
            (t.side.land as u32 * 100_000 + t.side.date as u32 / 7, year, t.side.land, [[sum(&e.window, W, &plain.0), sum(&e.window, W, &l.window)], [sum(&e.more, V, &plain.1), sum(&e.more, V, &l.more)], who(&e.off, &l.off), who(&e.on, &l.on)])
        }).collect::<Vec<_>>());
    }
    out
}
pub fn english(b: &Book) {
    TRY.store(true, std::sync::atomic::Ordering::Relaxed);
    let r = Records::load();
    let sides = load(2020);
    let mut rows = vec![];
    for year in [2023u16, 2024] {
        let (dated, _) = crate::lineups::learn(b, year);
        let t = teams(b, &r, &dated, &sides);
        let d = data(&t.iter().filter(|t| five(t) && t.side.season < year).collect::<Vec<_>>());
        let new = fit(&d.window, W);
        let keep: Vec<usize> = (0..W).filter(|i| !CLOCK.contains(i)).collect();
        let old = { let x: Vec<f64> = d.window.0.chunks(W).flat_map(|x| keep.iter().map(|i| x[*i]).collect::<Vec<_>>()).collect(); let b = fit(&(x, d.window.1.clone()), keep.len()); let mut w = vec![0.0; W]; for (i, b) in keep.iter().zip(b) { w[*i] = b } w };
        println!("   {year}: England 47 to 60 {:+.3}, after 75 {:+.3}", new[CLOCK[0]], new[CLOCK[1]]);
        for t in t.iter().filter(|t| t.side.season == year && t.side.land == 0) {
            let e = data(&[t]);
            let gap: f64 = e.window.0.chunks(W).zip(&e.window.1).map(|(x, y)| { let l = |b: &[f64]| { let p = logistic(b, x); -(if *y > 0.5 { p } else { 1.0 - p }).ln() }; l(&new) - l(&old) }).sum();
            rows.push((t.side.date as u32 / 7, gap));
        }
    }
    let n = rows.len();
    let (d, se) = crate::lab::grouped(rows.into_iter());
    println!("candidate 132, {n} sides: change in loss a side {d:+.4} [{:+.4}, {:+.4}], p {:.1e}", d - 1.96 * se, d + 1.96 * se, crate::lab::p_value(d / se));
}
pub fn audit(b: &Book, w: &crate::world::World) {
    let r = Records::load();
    let sides = load(2020);
    let names: HashMap<u32, u16> = b.club[0].iter().map(|(a, b)| (*b, *a)).collect();
    for (year, why) in [(2024u16, "the season used to decide"), (2025, "already seen in the first exam, reported only")] {
        let (dated, _) = crate::lineups::learn(b, year);
        let t = teams(b, &r, &dated, &sides);
        let train: Vec<&Team> = t.iter().filter(|t| five(t) && t.side.season < year).collect();
        let test: Vec<&Team> = t.iter().filter(|t| t.side.season == year && t.side.land == 0).collect();
        let home: Vec<&Team> = train.iter().filter(|t| t.side.land == 0).copied().collect();
        println!("## {year}/{}: {why}. Learned on {} sides before it ({} Premier League), judged on {}", (year + 1) % 100, train.len(), home.len(), test.len());
        let (d, e) = (data(&train), data(&test));
        let l = laws(&d);
        let model = crate::health::learn(b, &r, year);
        let small = minor(b, &r, &model, &sides, 2020..year);
        println!("   men off hurt, back in the squad after 1, 2, 3, 5, 8, 12 matches ({small:.2} with nothing lasting): {}", [0, 1, 2, 4, 7, 11].map(|k| { let x = back(b, &r, &model, &sides, year..year + 1, small)[k]; format!("injury model {:.2}, used {:.2}, happened {:.2} ({})", x[1] / x[3], 0.95 * x[2] / x[3], x[0] / x[3], x[3]) }).join("; "));
        // Every law against the plainest rule: time alone, or the same chance for everybody on the pitch.
        let loss = |r: &Rows, k: usize, b: &[f64]| r.0.chunks(k).zip(&r.1).map(|(x, y)| { let p = logistic(b, x); -(if *y > 0.5 { p } else { 1.0 - p }).ln() }).collect::<Vec<_>>();
        let cut = |r: &Rows, k: usize, on: &[usize]| { let x: Vec<f64> = r.0.chunks(k).flat_map(|x| on.iter().map(|i| x[*i]).collect::<Vec<_>>()).collect(); let b = fit(&(x, r.1.clone()), on.len()); let mut w = vec![0.0; k]; for (i, b) in on.iter().zip(b) { w[*i] = b } w };
        let say = |name: &str, a: Vec<f64>, b: Vec<f64>| { let n = a.len(); let rows: Vec<(u32, Vec<f64>)> = a.into_iter().zip(b).enumerate().map(|(i, (a, b))| ((i * 380 / n) as u32, vec![a, b])).collect(); crate::offside::show(name, &["plain", "law"], &rows) };
        let time: Vec<usize> = (0..12).chain([33]).collect();
        // Five leagues with an English level, or England alone?
        let own = data(&home);
        for (name, te, a, b) in [("A window opens: England alone, then five leagues", &e.window, fit(&own.window, W), l.window.clone()), ("One more man: England alone, then five leagues", &e.more, fit(&own.more, V), l.more.clone())] { let k = a.len(); say(name, loss(te, k, &a), loss(te, k, &b)) }
        say("A window opens in a minute (plain: by time)", loss(&e.window, W, &cut(&d.window, W, &time)), loss(&e.window, W, &l.window));
        say("One more man in it (plain: by time)", loss(&e.more, V, &cut(&d.more, V, &[0, 1, 2, 3, 11])), loss(&e.more, V, &l.more));
        say("A man goes off hurt in a minute (plain: one rate)", { let q = d.hurt.1.iter().sum::<f64>() / d.hurt.1.len() as f64; e.hurt.1.iter().map(|y| -(if *y > 0.5 { q } else { 1.0 - q }).ln()).collect() }, loss(&e.hurt, I, &l.hurt));
        for (name, v, b) in [("Who goes off (plain: anyone in the field)", &e.off, &l.off), ("Who comes on (plain: anyone on the books)", &e.on, &l.on), ("Who is hurt (plain: anyone)", &e.hit, &l.hit)] {
            say(name, v.iter().map(|(r, _)| (r.len() as f64).ln()).collect(), v.iter().map(|(r, h)| -odds(b, r)[*h].ln()).collect());
        }
        println!("   who goes off, weights {:.2?}\n   who comes on, weights {:.2?}\n   who is hurt, weights {:.2?}", l.off, l.on, l.hit);

        // Whole matches, before kick-off but with the starting elevens: the score is drawn too.
        const DRAWS: usize = 300;
        let role = |v: &[&Team], f: &dyn Fn(&Team, usize) -> (f64, f64)| -> [f64; 4] { let mut s = [[1e-9; 2]; 4]; for t in v { for i in 0..t.men.len() { let (y, n) = f(t, i); s[t.men[i].role as usize][0] += y; s[t.men[i].role as usize][1] += n } } s.map(|x| x[0] / x[1]) };
        let starts = |t: &Team, i: usize| t.xi.contains(&i) as u8 as f64;
        let gone = |t: &Team, i: usize| t.side.changes.iter().any(|c| c.off == t.ids[i]);
        let off = role(&home, &|t, i| (starts(t, i) * gone(t, i) as u8 as f64, starts(t, i)));
        let on = role(&home, &|t, i| ((1.0 - starts(t, i)) * t.entered[i] as u8 as f64, 1.0 - starts(t, i)));
        let time_in = role(&home, &|t, i| (starts(t, i) * t.minutes[i], starts(t, i)));
        let time_on = role(&home, &|t, i| ((1.0 - starts(t, i)) * t.minutes[i], 1.0 - starts(t, i)));
        let (clock_off, clock_on) = (crate::util::mean(&w.clock.off), crate::util::mean(&w.clock.on));
        type Row = (u32, Vec<f64>);
        // The season's own level: set so that the matches up to 26 December get the number of changes they had.
        let cut_day = day(&format!("{year}-12-26")).unwrap();
        let count = |t: &Team| t.side.changes.len().min(MEN) as f64;
        let (early, test): (Vec<&Team>, Vec<&Team>) = test.iter().copied().partition(|t| t.side.date < cut_day);
        let seen = crate::util::mean(&early.iter().map(|t| count(t)).collect::<Vec<_>>());
        let settled = l.settle(seen, &w.react);
        println!("   changes per side to 26 December {seen:.3}; the laws alone give {:.3}; level {:+.3}. From here on only matches after that day ({} sides)", l.usual(&w.react), settled.level, test.len());
        for l in [l.clone(), settled] {
        println!("   --- level {:+.3}", l.level);
        let sure = std::sync::Mutex::new([vec![], vec![]]);
        let run: Vec<(Vec<Row>, Vec<Row>, Vec<Row>, Vec<Row>, Tally)> = test.par_iter().enumerate().map(|(k, t)| {
            let s = t.side;
            let (h, a) = if s.home { (s.club, s.other) } else { (s.other, s.club) };
            let mut out = (vec![], vec![], vec![], vec![], Tally::default());
            let Some(rates) = w.before.get(&(year, names[&h], names[&a])).map(|x| x.map(f64::exp)) else { return out };
            let m = crate::inplay::Match::new(&w.react, rates);
            let mut r = Rng::new(k as u64 * 77 + 5);
            let (mut o, mut c, mut time) = (vec![0.0; t.men.len()], vec![0.0; t.men.len()], vec![0.0; t.men.len()]);
            let mut every = vec![vec![]; t.men.len()];
            let me = !s.home as u8;
            for _ in 0..DRAWS {
                let (goals, reds, _) = m.play(&mut r);
                let mut stamp = |x: u8| x as f64 + 0.98 * r.f();
                let goals: Vec<(f64, bool)> = goals.iter().map(|g| (stamp(g.0), g.1 == me)).collect();
                let red: Vec<Vec<f64>> = [me, 1 - me].iter().map(|x| reds.iter().filter(|g| g.1 == *x).map(|g| stamp(g.0)).collect()).collect();
                let yellow: Vec<f64> = (0..r.poisson(1.9)).map(|_| 3.0 + 86.9 * r.f().sqrt()).collect();
                let x = l.play(&t.men, &t.xi, true, &Script { goals: &goals, yellow: &yellow, red: &red[0], other_red: &red[1] }, &|i, _| [0.05, 1.0, 1.1, 0.8][t.men[i].role as usize], &mut |_, _, _, _| (), &mut r);
                for q in &x.spells { time[q.0] += (q.2 - q.1) / DRAWS as f64; every[q.0].push(q.2 - q.1) }
                for q in &x.swaps { o[q.off] += 1.0 / DRAWS as f64; c[q.on] += 1.0 / DRAWS as f64 }
                out.4.add(&x.swaps.iter().map(|q| (if q.t == 45.0 { HALF } else { q.t as u8 + 1 }, q.hurt, t.men[q.off].role, t.men[q.on].role)).collect::<Vec<_>>(), &|x| goals.iter().filter(|g| g.0 < x as f64 - 1.0).map(|g| if g.1 { 1 } else { -1 }).sum(), 1.0 / DRAWS as f64);
            }
            // The mean error is smallest at the middle draw, the squared error at the average one.
            let middle: Vec<f64> = every.into_iter().map(|mut v| { v.resize(DRAWS, 0.0); v.sort_by(f64::total_cmp); crate::util::quantile(&v, 0.5) }).collect();
            let sq = |p: f64, y: f64| (p - y) * (p - y);
            let ll = |p: f64, y: bool| { let p = p.clamp(0.002, 0.998); -(if y { p } else { 1.0 - p }).ln() };
            let group = k as u32 / 2;
            for i in 0..t.men.len() {
                let q = &t.men[i];
                let e = 1.0 / (1.0 + (-q.enter).exp());
                { let first = t.xi.contains(&i); sure.lock().unwrap()[!first as usize].push(if first { (o[i], gone(t, i), group) } else { (c[i], t.entered[i], group) }) }
                if t.xi.contains(&i) {
                    out.0.push((group, vec![ll(off[q.role as usize], gone(t, i)), ll(1.0 - q.rule, gone(t, i)), ll(o[i], gone(t, i))]));
                    out.2.push((group, { let a = [time_in[q.role as usize], 90.0 * q.rule + (1.0 - q.rule) * clock_off, time[i]].map(|p| sq(p, t.minutes[i])); let mid = if q.rule > 0.5 { 90.0 } else { clock_off }; a.into_iter().chain([sq(90.0 * (1.0 - o[i]) + o[i] * clock_off, t.minutes[i])]).chain([(mid - t.minutes[i]).abs(), (middle[i] - t.minutes[i]).abs()]).collect() }));
                } else {
                    out.1.push((group, vec![ll(on[q.role as usize], t.entered[i]), ll(e, t.entered[i]), ll(c[i], t.entered[i])]));
                    out.3.push((group, { let a = [time_on[q.role as usize], e * (90.0 - clock_on), time[i]].map(|p| sq(p, t.minutes[i])); let mid = if e > 0.5 { 90.0 - clock_on } else { 0.0 }; a.into_iter().chain([sq(c[i] * (90.0 - clock_on), t.minutes[i])]).chain([(mid - t.minutes[i]).abs(), (middle[i] - t.minutes[i]).abs()]).collect() }));
                }
            }
            out
        }).collect();
        let flat = |f: &dyn Fn(&(Vec<Row>, Vec<Row>, Vec<Row>, Vec<Row>, Tally)) -> Vec<Row>| run.iter().flat_map(f).collect::<Vec<_>>();
        let names3 = ["plain average by position", "present rule", "the laws"];
        for (n, v) in ["taken off, a starter", "comes on, a man not starting"].iter().zip(sure.into_inner().unwrap()) { crate::calib::table(n, &v) }
        crate::offside::show("A starter is taken off", &names3, &flat(&|x| x.0.clone()));
        crate::offside::show("A man not starting comes on", &names3, &flat(&|x| x.1.clone()));
        for (who, k) in [("a starter", 0), ("the others", 1)] {
            let v = flat(&|x| if k == 0 { x.2.clone() } else { x.3.clone() });
            crate::offside::show(&format!("Minutes of {who}, squared error"), &["plain average by position", "present rule", "the laws", "their chances, the old minutes"], &v.iter().map(|x| (x.0, x.1[..4].to_vec())).collect::<Vec<_>>());
            crate::offside::show(&format!("Minutes of {who}, mean error in minutes"), &names3[1..], &v.iter().map(|x| (x.0, x.1[4..].to_vec())).collect::<Vec<_>>());
        }
        let (mut said, mut real) = (Tally::default(), Tally::default());
        for x in &run { said.join(&x.4) }
        for t in &test {
            real.add(&t.side.changes.iter().filter_map(|c| { let f = |p: u32| t.ids.iter().position(|q| *q == p).map(|i| t.men[i].role); Some((c.t, c.hurt, f(c.off)?, f(c.on)?)) }).collect::<Vec<_>>(), &|x| t.side.now(x, true).lead, 1.0);
        }
        said.show(&real);
        }
    }
}
/// Men who went off hurt: share back in a matchday squad 1, 2, ... league matches later, against the
/// injury model, and against that model after a share `minor` who had nothing lasting.
pub fn back(b: &Book, r: &Records, model: &crate::health::Model, sides: &[Side], seasons: std::ops::Range<u16>, minor: f64) -> Vec<[f64; 4]> {
    let mut out = vec![[0.0; 4]; 12];
    for s in sides.iter().filter(|s| s.land == 0 && seasons.contains(&s.season)) {
        let next: Vec<_> = b.sheets[&s.club].iter().filter(|x| x.season == s.season && x.date > s.date).collect();
        for c in s.changes.iter().filter(|c| c.hurt) {
            let gone = r.moves.get(&c.off).and_then(|v| v.iter().find(|m| m.1 == s.club && m.0 > s.date)).map_or(i32::MAX, |m| m.0);
            let dates: Vec<f64> = next.iter().take(12).map(|x| x.date as f64).collect();
            let man = r.man(c.off, s.date, 0.7, true);
            let p = model.after(&man, s.date as f64, &dates);
            for (k, x) in next.iter().take(12).enumerate().filter(|(_, x)| x.date < gone) {
                out[k][0] += x.squad.iter().any(|q| q.player == c.off) as u8 as f64;
                out[k][1] += p[k];
                out[k][2] += minor + (1.0 - minor) * p[k];
                out[k][3] += 1.0;
            }
        }
    }
    out
}
/// The share of men hurt who miss nothing for it, learned from their next match.
pub fn minor(b: &Book, r: &Records, model: &crate::health::Model, sides: &[Side], seasons: std::ops::Range<u16>) -> f64 {
    let v = back(b, r, model, sides, seasons, 0.0);
    let (got, said, n) = v[..3].iter().fold((0.0, 0.0, 0.0), |a, x| (a.0 + x[0], a.1 + x[1], a.2 + x[3]));
    // A fit man is in the squad 95 times in 100; the usual share of a season's squad men who are not hurt.
    ((got / 0.95 - said) / (n - said)).clamp(0.0, 0.9)
}
/// Totals of a set of sides: changes, their minutes, reasons, windows and positions.
#[derive(Clone, Default)]
struct Tally { sides: f64, by: [f64; 7], bands: [f64; 7], first: f64, hurt: f64, windows: [f64; 7], half: [[f64; 2]; 3], swap: [[f64; 4]; 4] }
impl Tally {
    fn add(&mut self, v: &[(u8, bool, u8, u8)], lead: &dyn Fn(u8) -> i32, w: f64) {
        self.sides += w;
        self.by[v.len().min(6)] += w;
        self.first += w * v.iter().any(|x| x.0 < HALF) as u8 as f64;
        let mut stops: Vec<u8> = v.iter().map(|x| x.0).filter(|t| *t != HALF).collect();
        stops.sort_unstable();
        stops.dedup();
        self.windows[stops.len().min(6)] += w;
        let k = (lead(HALF).signum() + 1) as usize;
        self.half[k][1] += w;
        for x in v {
            self.bands[match x.0 { 0..=45 => 0, HALF => 1, 47..=60 => 2, 61..=70 => 3, 71..=80 => 4, 81..=89 => 5, _ => 6 }] += w;
            self.hurt += w * x.1 as u8 as f64;
            if x.0 == HALF { self.half[k][0] += w }
            self.swap[x.2 as usize][x.3 as usize] += w;
        }
    }
    fn join(&mut self, o: &Tally) {
        self.sides += o.sides;
        for (a, b) in self.by.iter_mut().zip(o.by).chain(self.bands.iter_mut().zip(o.bands)).chain(self.windows.iter_mut().zip(o.windows)) { *a += b }
        self.first += o.first;
        self.hurt += o.hurt;
        for (a, b) in self.half.iter_mut().flatten().zip(o.half.iter().flatten()).chain(self.swap.iter_mut().flatten().zip(o.swap.iter().flatten())) { *a += b }
    }
    fn show(&self, real: &Tally) {
        let n = |t: &Tally| t.by.iter().enumerate().map(|(k, x)| k as f64 * x).sum::<f64>();
        let list = |f: &dyn Fn(&Tally) -> Vec<f64>| f(self).iter().zip(f(real)).map(|(a, b)| format!("{a:.3}/{b:.3}")).collect::<Vec<_>>().join("  ");
        println!("   drawn/real: changes per side {}, five men {}, a change before half-time {}, share for an injury {}", list(&|t| vec![n(t) / t.sides]), list(&|t| vec![(t.by[5] + t.by[6]) / t.sides]), list(&|t| vec![t.first / t.sides]), list(&|t| vec![t.hurt / n(t)]));
        println!("   share of changes to 45, half-time, 46-60, 61-70, 71-80, 81-89, 90 and later: {}", list(&|t| t.bands.iter().map(|x| x / n(t)).collect()));
        println!("   windows used, none to four: {}", list(&|t| t.windows[..5].iter().map(|x| x / t.sides).collect()));
        println!("   men changed at half-time when behind, level, ahead: {}", list(&|t| t.half.iter().map(|x| x[0] / x[1]).collect()));
        println!("   replaced by a defender, midfielder, forward: defender {}; midfielder {}; forward {}", list(&|t| (1..4).map(|k| t.swap[1][k] / t.swap[1].iter().sum::<f64>()).collect()), list(&|t| (1..4).map(|k| t.swap[2][k] / t.swap[2].iter().sum::<f64>()).collect()), list(&|t| (1..4).map(|k| t.swap[3][k] / t.swap[3].iter().sum::<f64>()).collect()));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn the_law_of_substitutions_holds_in_every_drawn_match() {
        // Wild weights, so every branch is taken often.
        let l = Laws { level: 0.0, window: vec![-2.2; W].iter().enumerate().map(|(i, x)| if i < 12 { *x } else { 0.0 }).collect(), more: vec![0.5; 4].into_iter().chain(vec![0.0; V - 4]).collect(), hurt: vec![-4.0; 6].into_iter().chain([0.0, 0.0]).collect(), off: vec![0.0; OFF], on: vec![0.0; ON], hit: vec![0.0; HIT] };
        let men: Vec<Man> = (0..24).map(|i| Man { role: if i < 3 { 0 } else { 1 + (i % 3) as u8 }, there: if i == 23 { 0.0 } else { 1.0 }, age: 26.0, ..Default::default() }).collect();
        let start: Vec<f64> = (0..24).map(|i| match i { 0 => 0.9, 1 | 2 => 0.05, 23 => 0.0, _ => 0.45 }).collect();
        let mut r = Rng::new(5);
        let (mut told, mut came) = (vec![0.0; 24], vec![0.0; 24]);
        for _ in 0..20_000 {
            let xi = starters(&|i| men[i].role, &start, &mut r);
            assert_eq!((xi.len(), xi.iter().filter(|i| men[**i].role == 0).count()), (11, 1));
            let mut red: Vec<f64> = (0..r.below(3)).map(|_| 90.0 * r.f()).collect();
            red.sort_by(f64::total_cmp);
            let yellow: Vec<f64> = (0..r.below(5)).map(|_| 90.0 * r.f()).collect();
            let c = l.play(&men, &xi, true, &Script { goals: &[(20.0, true)], yellow: &yellow, red: &red, other_red: &[] }, &|i, _| if i == 0 { 3.0 } else { 1.0 }, &mut |i, off, _, p| if !off { told[i] += p }, &mut r);
            assert!(c.swaps.len() <= MEN);
            let mut stops: Vec<u64> = c.swaps.iter().filter(|x| x.t != 45.0).map(|x| x.t.to_bits()).collect();
            stops.sort_unstable();
            stops.dedup();
            assert!(stops.len() <= WINDOWS, "{:?}", c.swaps);
            let mut seen: Vec<usize> = c.spells.iter().map(|x| x.0).collect();
            seen.sort_unstable();
            seen.dedup();
            assert_eq!(seen.len(), c.spells.len(), "nobody comes back");
            assert!(!seen.contains(&23), "a man who is not there never plays");
            for x in &c.swaps {
                came[x.on] += 1.0;
                assert!(c.spells.iter().any(|s| s.0 == x.off && s.2 == x.t) && c.spells.iter().any(|s| s.0 == x.on && s.1 == x.t));
                if men[x.off].role == 0 { assert_eq!(men[x.on].role, 0) }
            }
            for t in 0..90 {
                let t = t as f64 + 0.5;
                let on: Vec<usize> = c.spells.iter().filter(|x| x.1 <= t && t < x.2).map(|x| x.0).collect();
                assert_eq!(on.len(), 11 - red.iter().filter(|x| **x < t).count());
                assert!(on.iter().filter(|i| men[**i].role == 0).count() <= 1);
            }
            for (j, b) in c.booked.iter().enumerate() { if let Some(i) = b { assert!(c.spells.iter().any(|x| x.0 == *i && x.1 <= yellow[j] && yellow[j] < x.2)) } }
        }
        // The chances heard on the way add up to what happened.
        for i in 0..23 { assert!((told[i] - came[i]).abs() < 5.0 * (came[i] + 20.0).sqrt(), "{i}: {} {}", told[i], came[i]) }
    }
}
