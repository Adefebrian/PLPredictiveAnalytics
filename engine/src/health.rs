// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! Who can play: how injuries start and end, match by match. A man is free or out; from one league
//! match to the next he may get hurt (by age, position, minutes and past injuries) or come back (by
//! the kind of injury and how long it has lasted). What we see is only whether he played, so his
//! state today is worked out from the matches he has missed, and from the injury file, which ends on
//! 29 September 2026: a record still open then counts only while he has not played since.
use crate::data::Table;
use crate::facts::{Book, Sheet};
use crate::glm::{self, Link};
use crate::moves::January;
use crate::offside::show;
use crate::util::{HashMap, day};
use rayon::prelude::*;

pub const KIND: [&str; 6] = ["unknown", "illness", "knock or fatigue", "muscle", "tear, fracture or operation", "joint, ligament or other"];
const K: usize = KIND.len();
fn kind(reason: &str) -> usize {
    let r = reason.to_lowercase();
    let has = |l: &[&str]| l.iter().any(|w| r.contains(w));
    if r.is_empty() || r.contains("unknown") { 0 }
    else if has(&["cruciate", "rupture", "surgery", "operation", "fracture", "broken", "meniscus", "dislocat", "cartilage", "tendon tear"]) { 4 }
    else if r == "ill" || has(&["illness", "flu", "virus", "corona", "covid", "quarantine", "infection", "cold", "fever", "tonsil", "stomach", "food poison"]) { 1 }
    else if has(&["knock", "bruise", "dead leg", "rest", "fatigue", "fitness", "cramp", "minor"]) { 2 }
    else if has(&["muscle", "muscular", "hamstring", "thigh", "calf", "groin", "adductor", "strain", "fiber", "fibre", "abdominal"]) { 3 }
    else { 5 }
}

#[derive(Clone, Debug)]
pub struct Spell {
    pub from: i32,
    /// Last day out; None while still open in the file.
    pub to: Option<i32>,
    pub kind: usize,
    pub what: String,
}
/// The last day the injury file covers.
pub fn file_ends() -> i32 {
    day("2026-09-29").unwrap()
}
pub struct Records {
    by: HashMap<u32, Vec<Spell>>,
    pub born: HashMap<u32, i32>,
    role: HashMap<u32, u8>,
    /// Moves by player: (date, from, to).
    pub moves: HashMap<u32, Vec<(i32, u32, u32)>>,
}
impl Records {
    pub fn load() -> Records {
        let t = Table::read("injuries/player_injuries.csv");
        let mut by: HashMap<u32, Vec<Spell>> = HashMap::default();
        for r in &t.rows {
            let (Ok(p), Some(from)) = (t.s(r, "player_id").parse(), day(t.s(r, "from_date"))) else { continue };
            let what = t.s(r, "injury_reason").to_string();
            by.entry(p).or_default().push(Spell { from, to: day(t.s(r, "end_date")), kind: kind(&what), what });
        }
        by.values_mut().for_each(|v| v.sort_by_key(|s| s.from));
        let t = Table::read("transfermarkt/players.csv");
        let born = t.rows.iter().filter_map(|r| Some((t.s(r, "player_id").parse().ok()?, day(t.s(r, "date_of_birth"))?))).collect();
        let t = Table::read("transfermarkt/transfers.csv");
        let mut moves: HashMap<u32, Vec<(i32, u32, u32)>> = HashMap::default();
        for r in &t.rows {
            if let (Ok(p), Some(d), Ok(a), Ok(b)) = (t.s(r, "player_id").parse(), day(t.s(r, "transfer_date")), t.s(r, "from_club_id").parse(), t.s(r, "to_club_id").parse()) {
                moves.entry(p).or_default().push((d, a, b));
            }
        }
        moves.values_mut().for_each(|v| v.sort());
        Records { by, born, role: crate::race::roles(), moves }
    }
    /// The injury that covers a day, as the file reads today.
    fn on(&self, p: u32, day: i32) -> Option<&Spell> {
        self.by.get(&p)?.iter().rfind(|s| s.from <= day && s.to.is_none_or(|t| t >= day) && day - s.from < 900)
    }
    /// The injury open on `day`, knowing nothing later.
    pub fn open(&self, p: u32, day: i32) -> Option<&Spell> {
        self.on(p, day)
    }
    /// Injuries that began in the two years before `day`.
    pub fn past(&self, p: u32, day: i32) -> f64 {
        self.by.get(&p).map_or(0.0, |v| v.iter().filter(|s| s.from < day && s.from > day - 730).count() as f64)
    }
}

/// What the hazards know about a man.
#[derive(Clone, Copy, Debug, Default)]
pub struct Man {
    pub age: f64,
    pub role: u8,
    /// Share of the season's minutes so far.
    pub minutes: f64,
    pub past: f64,
    /// In England more injuries are reported than elsewhere.
    pub england: bool,
}
const HURT: usize = 10;
fn hurt_row(m: &Man, gap: f64) -> [f64; HURT] {
    let a = (m.age - 26.0) / 5.0;
    [1.0, (gap / 7.0).ln(), (m.role == 1) as u8 as f64, (m.role == 2) as u8 as f64, (m.role == 3) as u8 as f64, m.minutes, a, a * a, m.past.ln_1p(), m.england as u8 as f64]
}
const BACK: usize = 16;
fn back_row(m: &Man, kind: usize, days: f64, gap: f64) -> [f64; BACK] {
    let l = (days.max(0.0) / 7.0 + 0.5).ln();
    let mut x = [0.0; BACK];
    (x[0], x[1], x[2], x[3], x[4]) = (1.0, l, (gap / 7.0).ln(), (m.age - 26.0) / 5.0, m.past.ln_1p());
    if kind > 0 { x[4 + kind] = 1.0; x[9 + kind] = l }
    x[15] = m.england as u8 as f64;
    x
}
/// Chance that a man who is free plays: from his share so far, the matches he has just sat out while
/// fit, and whether he is coming back from an injury (`run` then counts from his return).
const PLAY: usize = 7;
fn play_row(share: f64, run: usize, back: bool) -> [f64; PLAY] {
    let (z, l, b) = ((share / (1.0 - share)).ln(), (run as f64).ln_1p(), back as u8 as f64);
    [1.0, z, l, (run > 0) as u8 as f64, z * l, b, z * b]
}
fn share(apps: f64, games: f64) -> f64 {
    ((apps + 0.3) / (games + 0.6)).clamp(0.02, 0.98)
}
fn logistic(b: &[f64], x: &[f64]) -> f64 {
    1.0 / (1.0 + (-b.iter().zip(x).map(|(a, b)| a * b).sum::<f64>()).exp())
}

#[derive(Clone, Debug)]
pub struct Model {
    hurt: Vec<f64>,
    back: Vec<f64>,
    play: Vec<f64>,
    /// Kinds of new injuries.
    mix: [f64; K],
}
/// Free, or out since a day with an injury of some kind.
#[derive(Clone, Debug)]
pub struct State {
    /// Free: matches sat out since he last played or came back, whether he came back, chance.
    sat: Vec<(usize, bool, f64)>,
    out: Vec<(usize, f64, f64)>,
}
impl State {
    pub fn free() -> State { State { sat: vec![(0, false, 1.0)], out: vec![] } }
    pub fn hurt(kind: usize, since: f64) -> State { State { sat: vec![], out: vec![(kind, since, 1.0)] } }
    pub fn fit(&self) -> f64 { self.sat.iter().map(|x| x.2).sum() }
}
/// Days between two matches, never less than two.
fn gap(a: f64, b: f64) -> f64 {
    (b - a).max(2.0)
}
impl Model {
    fn step(&self, s: &mut State, m: &Man, from: f64, to: f64) {
        let g = gap(from, to);
        let q = logistic(&self.hurt, &hurt_row(m, g));
        let new = s.fit() * q;
        s.sat.iter_mut().for_each(|x| x.2 *= 1.0 - q);
        let mut all = 0.0;
        for o in &mut s.out {
            let back = o.2 * logistic(&self.back, &back_row(m, o.0, from - o.1, g));
            o.2 -= back;
            all += back;
        }
        if all > 0.0 { s.sat.push((0, true, all)) }
        for (k, w) in self.mix.iter().enumerate() { s.out.push((k, (from + to) / 2.0, new * w)) }
        // Forget what no longer matters, but hand its weight on.
        if s.out.len() > 120 {
            let (keep, small): (Vec<_>, Vec<_>) = s.out.iter().copied().partition(|o| o.2 > 1e-7);
            let (a, b): (f64, f64) = (keep.iter().map(|o| o.2).sum(), small.iter().map(|o| o.2).sum());
            if a > 0.0 { s.out = keep; s.out.iter_mut().for_each(|o| o.2 *= (a + b) / a) }
        }
    }
    /// He did not play: either out, or free and left out.
    fn missed(&self, s: &mut State, share: f64) {
        for x in &mut s.sat {
            x.2 *= 1.0 - logistic(&self.play, &play_row(share, x.0, x.1));
            x.0 += 1;
        }
        let all = s.fit() + s.out.iter().map(|o| o.2).sum::<f64>();
        s.sat.iter_mut().for_each(|x| x.2 /= all);
        s.out.iter_mut().for_each(|o| o.2 /= all);
    }
    /// His state after the last match. `dates`: the club's matches so far; `last`: place of the last
    /// one he played; `known`: a day on which the injury file says how he was.
    pub fn now(&self, m: &Man, dates: &[i32], apps: f64, last: Option<usize>, known: Option<(i32, State)>) -> State {
        let mut s = State::free();
        let mut at = dates.first().map_or(0.0, |d| *d as f64 - 14.0);
        let mut i = 0;
        if let Some(l) = last { at = dates[l] as f64; i = l + 1 }
        let q = share(apps, last.map_or(0.0, |l| l as f64 + 1.0).max(apps));
        if let Some((d, k)) = known.filter(|k| k.0 as f64 > at) {
            // Matches missed before that day are settled by the file.
            while i < dates.len() && dates[i] <= d { i += 1 }
            (s, at) = (k, d as f64);
        }
        for d in &dates[i..] {
            self.step(&mut s, m, at, *d as f64);
            self.missed(&mut s, q);
            at = *d as f64;
        }
        s
    }
    /// The same, from the matches he played (`minutes` by match so far) and the file as it stood `lag` days ago.
    pub fn ask(&self, r: &Records, p: u32, england: bool, dates: &[i32], minutes: &[f64], lag: Option<i32>, next: &[f64]) -> (Vec<f64>, f64, f64) {
        let Some(today) = dates.last().copied() else { return self.ahead(State::free(), &r.man(p, next[0] as i32, 0.0, england), next[0] - 7.0, next) };
        let old = today - lag.unwrap_or(0);
        let last = minutes.iter().rposition(|x| *x > 0.0);
        let man = r.man(p, old, minutes.iter().sum::<f64>() / (90.0 * dates.len() as f64), england);
        let known = (lag.is_some() && last.is_none_or(|l| dates[l] < old)).then(|| (old, r.on(p, old).map_or(State::free(), |s| State::hurt(s.kind, s.from as f64))));
        let apps = minutes.iter().filter(|x| **x > 0.0).count() as f64;
        self.ahead(self.now(&man, dates, apps, last, known), &man, today as f64, next)
    }
    /// A man hurt on `day`: chance to be fit for each of these matches.
    pub fn after(&self, m: &Man, day: f64, dates: &[f64]) -> Vec<f64> {
        let s = State { sat: vec![], out: self.mix.iter().enumerate().map(|(k, w)| (k, day, *w)).collect() };
        self.ahead(s, m, day, dates).0
    }
    /// The same, drawn once: how many of these matches he misses.
    pub fn misses(&self, m: &Man, day: f64, dates: &[f64], r: &mut crate::util::Rng) -> usize {
        let k = r.pick(&self.mix);
        let mut at = day;
        for (i, d) in dates.iter().enumerate() {
            if r.f() < logistic(&self.back, &back_row(m, k, at - day, gap(at, *d))) { return i }
            at = *d;
        }
        dates.len()
    }
    /// A man of whom nothing is seen but that he belongs to the club: only the usual rates apply.
    pub fn unseen(&self, m: &Man, dates: &[i32]) -> State {
        let mut s = State::free();
        for w in dates.windows(2) { self.step(&mut s, m, w[0] as f64, w[1] as f64) }
        s
    }
    /// Chance to be fit for each coming match, and of a new injury that costs one match, and eight.
    pub fn ahead(&self, mut s: State, m: &Man, today: f64, dates: &[f64]) -> (Vec<f64>, f64, f64) {
        let mut out = vec![];
        let (mut spared, mut long) = (1.0, 0.0);
        let mut at = today;
        for (j, d) in dates.iter().enumerate() {
            let new = logistic(&self.hurt, &hurt_row(m, gap(at, *d)));
            // Out for eight matches from here on, for each kind.
            if j + 8 <= dates.len() {
                let since = (at + d) / 2.0;
                let stays: f64 = (0..K).map(|k| self.mix[k] * (j..j + 7).map(|i| 1.0 - logistic(&self.back, &back_row(m, k, dates[i] - since, gap(dates[i], dates[i + 1])))).product::<f64>()).sum();
                long += s.fit() * new * stays;
            }
            // Those who are out cannot be hurt again until they are back.
            spared *= 1.0 - s.fit() * new;
            self.step(&mut s, m, at, *d);
            out.push(s.fit());
            at = *d;
        }
        let any = 1.0 - spared;
        (out, any, long.min(any))
    }
}

/* ---------- learning ---------- */

/// One man in one club's season: matches he was on the books, whether he was out, and minutes.
pub struct Line {
    pub land: usize,
    pub season: u16,
    pub club: u32,
    pub player: u32,
    /// Place of his first and last possible match in the club's list.
    pub span: (usize, usize),
    /// By match of the club, from the first: out injured; minutes played.
    out: Vec<bool>,
    pub minutes: Vec<f64>,
}
pub struct Season { pub season: u16, pub club: u32, pub dates: Vec<i32> }
pub fn lines(b: &Book, r: &Records, lands: &[usize]) -> (Vec<Season>, Vec<Line>) {
    let (mut seasons, mut out) = (vec![], vec![]);
    for l in lands {
        let mut clubs: Vec<u32> = b.club[*l].values().copied().collect();
        clubs.sort();
        for c in clubs {
            let full: Vec<&Sheet> = b.sheets[&c].iter().filter(|s| s.squad.iter().filter(|q| q.started).count() == 11).collect();
            for list in full.chunk_by(|a, b| a.season == b.season) {
                let dates: Vec<i32> = list.iter().map(|s| s.date).collect();
                let mut men: Vec<u32> = list.iter().flat_map(|s| s.squad.iter().map(|q| q.player)).collect();
                men.sort();
                men.dedup();
                for p in men {
                    let named: Vec<Option<f64>> = list.iter().map(|s| s.squad.iter().find(|q| q.player == p).map(|q| (q.minutes as f64).max(q.started as u8 as f64))).collect();
                    let first = named.iter().position(|x| x.is_some()).unwrap();
                    let gone = r.moves.get(&p).and_then(|v| v.iter().find(|m| m.1 == c && m.0 > dates[first])).map_or(i32::MAX, |m| m.0);
                    let last = dates.partition_point(|d| *d < gone);
                    let hurt: Vec<bool> = dates.iter().zip(&named).map(|(d, n)| n.is_none() && r.on(p, *d).is_some()).collect();
                    out.push(Line { land: *l, season: list[0].season, club: c, player: p, span: (first, last), out: hurt, minutes: named.into_iter().map(|x| x.unwrap_or(0.0)).collect() });
                }
                seasons.push(Season { season: list[0].season, club: c, dates });
            }
        }
    }
    (seasons, out)
}
impl Records {
    pub fn man(&self, p: u32, today: i32, minutes: f64, england: bool) -> Man {
        Man { england, age: self.age(p, today), role: self.role.get(&p).copied().unwrap_or(2), minutes, past: self.past(p, today) }
    }
    pub fn keeper(&self, p: u32) -> bool {
        self.role.get(&p) == Some(&0)
    }
    /// Did he join a club in the summer before `today`?
    pub fn came(&self, p: u32, today: i32) -> bool {
        let first = day(&format!("{}-06-01", crate::util::date_string(today)[..4].to_string())).unwrap();
        self.moves.get(&p).is_some_and(|v| v.iter().any(|m| m.0 >= first && m.0 <= first + 100))
    }
    pub fn age(&self, p: u32, today: i32) -> f64 {
        self.born.get(&p).map_or(26.0, |b| (today - b) as f64 / 365.25).clamp(16.0, 42.0)
    }
}
type Rows = (Vec<f64>, Vec<f64>, Vec<u32>);
/// Rows for getting hurt, for coming back and for playing when free; and the kinds of new injuries.
fn rows(r: &Records, seasons: &[Season], v: &[&Line]) -> ([Rows; 3], [f64; K]) {
    let dates: HashMap<(u32, u16), &Vec<i32>> = seasons.iter().map(|s| ((s.club, s.season), &s.dates)).collect();
    let parts: Vec<([Rows; 3], [f64; K])> = v.par_iter().map(|l| {
        let d = dates[&(l.club, l.season)];
        let mut out: [Rows; 3] = Default::default();
        let mut mix = [0.0; K];
        let (mut time, mut apps, mut upto, mut run, mut back) = (0.0, 0.0, 0, 0, false);
        for i in l.span.0..l.span.1 {
            if i > l.span.0 {
                let (a, b) = (d[i - 1], d[i]);
                let m = r.man(l.player, a, time / (90.0 * i as f64), l.land == 0);
                let g = gap(a as f64, b as f64);
                let week = l.land as u32 * 100_000 + b as u32 / 7;
                if !l.out[i - 1] {
                    out[0].0.extend(hurt_row(&m, g));
                    out[0].1.push(l.out[i] as u8 as f64);
                    out[0].2.push(week);
                    if l.out[i] { mix[r.on(l.player, b).unwrap().kind] += 1.0 }
                } else {
                    let s = r.on(l.player, a).unwrap();
                    out[1].0.extend(back_row(&m, s.kind, (a - s.from) as f64, g));
                    out[1].1.push(!l.out[i] as u8 as f64);
                    out[1].2.push(week);
                }
                if !l.out[i] && apps > 0.0 {
                    out[2].0.extend(play_row(share(apps, upto as f64), run, back));
                    out[2].1.push((l.minutes[i] > 0.0) as u8 as f64);
                    out[2].2.push(week);
                }
            }
            time += l.minutes[i];
            if l.minutes[i] > 0.0 { apps += 1.0; upto = i + 1; (run, back) = (0, false) } else if l.out[i] { (run, back) = (0, true) } else { run += 1 }
        }
        (out, mix)
    }).collect();
    let mut all: [Rows; 3] = Default::default();
    let mut mix = [1.0; K];
    for (o, m) in parts {
        for (a, o) in all.iter_mut().zip(o) { a.0.extend(o.0); a.1.extend(o.1); a.2.extend(o.2) }
        for k in 0..K { mix[k] += m[k] }
    }
    let n: f64 = mix.iter().sum();
    (all, mix.map(|x| x / n))
}
fn fit(x: &[f64], k: usize, y: &[f64]) -> Vec<f64> {
    glm::fit(Link::Logit, x, k, y, &vec![0.0; y.len()], &vec![1.0; y.len()], 3.0)
}
pub const LANDS: [usize; 5] = [0, 2, 3, 4, 5];
/// Seasons learned from: injuries are reported more fully every year.
const SPAN: u16 = 5;
/// Learned on the seasons just before `before`.
pub fn learn(b: &Book, r: &Records, before: u16) -> Model {
    let (seasons, all) = lines(b, r, &LANDS);
    model(r, &seasons, &all.iter().filter(|l| l.season < before && l.season + SPAN >= before).collect::<Vec<_>>())
}
fn model(r: &Records, seasons: &[Season], v: &[&Line]) -> Model {
    let ([a, b, c], mix) = rows(r, seasons, v);
    let ((hurt, back), play) = rayon::join(|| rayon::join(|| fit(&a.0, HURT, &a.1), || fit(&b.0, BACK, &b.1)), || fit(&c.0, PLAY, &c.1));
    Model { hurt, back, play, mix }
}

/* ---------- the test ---------- */

#[derive(Clone)]
struct Case {
    week: u32,
    ahead: usize,
    /// Matches in a row he has not played, and his share of matches played before that.
    run: usize,
    share: f64,
    keeper: bool,
    fit: bool,
    started: bool,
    known: bool,
    /// Came on without starting; left the club by then; chance of still being there.
    enters: bool,
    gone: bool,
    here: f64,
    x: Vec<f64>,
    /// The same without dates, for the Championship.
    plain: Vec<f64>,
    p: [f64; 3],
    /// Set when a dismissal or a booking total may keep him out: the chance that it does.
    barred: Option<f64>,
    /// Club, day of the forecast and match asked about.
    side: (u32, i32, usize),
    player: u32,
    date: i32,
}
/// Every man seen at `stamps` matches of a season, against later matches.
fn cases(b: &Book, r: &Records, m: &Model, seasons: &[Season], v: &[&Line], ahead: &[usize], stay: &January) -> Vec<Case> {
    let dates: HashMap<(u32, u16), &Vec<i32>> = seasons.iter().map(|s| ((s.club, s.season), &s.dates)).collect();
    let mut sheets: HashMap<(u32, i32), &Sheet> = HashMap::default();
    for c in b.club.iter().flat_map(|l| l.values()) { for s in b.sheets.get(c).into_iter().flatten() { sheets.insert((*c, s.date), s); } }
    v.par_iter().flat_map_iter(|l| {
        let d = dates[&(l.club, l.season)];
        let mut out = vec![];
        for now in [6, 10, 14, 17, 22, 28] {
            if now >= l.span.1 || l.span.0 >= now { continue }
            let last = (0..now).rev().find(|i| l.minutes[*i] > 0.0);
            let missed = last.map_or(now, |l| now - 1 - l);
            let apps = l.minutes[..now].iter().filter(|x| **x > 0.0).count() as f64;
            let today = d[now - 1];
            // The file as it was 88 days ago, the age of the real one today.
            let old = today - 88;
            let man = r.man(l.player, old, l.minutes[..now].iter().sum::<f64>() / (90.0 * now as f64), l.land == 0);
            let known = last.is_none_or(|l| d[l] < old);
            let at = r.on(l.player, old).filter(|_| known);
            let record = known.then(|| (old, at.map_or(State::free(), |s| State::hurt(s.kind, s.from as f64))));
            let (blind, told) = (m.now(&man, &d[..now], apps, last, None), m.now(&man, &d[..now], apps, last, record));
            let next: Vec<f64> = d[now..].iter().map(|x| *x as f64).collect();
            let (p, q) = (m.ahead(blind, &man, today as f64, &next).0, m.ahead(told, &man, today as f64, &next).0);
            let list: Vec<&Sheet> = d[..now].iter().map(|x| sheets[&(l.club, *x)]).collect();
            let seen = |f: &dyn Fn(&crate::facts::Seen) -> bool| list.iter().filter(|s| s.squad.iter().any(|q| q.player == l.player && f(q))).count() as f64;
            let cards: Vec<(u8, bool)> = list.iter().map(|g| g.squad.iter().find(|q| q.player == l.player).map_or((0, false), |q| (q.yellow, q.red > 0))).collect();
            let so_far = crate::lineups::SoFar { games: now as f64, starts: seen(&|q| q.started), appearances: apps, missed: Some(missed as f64), offence: None, shown: None, cups: [0, 0] };
            let off = crate::lineups::offence(&cards, false, None).map(|(k, since)| (if k == 1 { 3 } else { 1 }, since, missed > since || since == 0));
            let new_year = day(&format!("{}-01-01", l.season + 1)).unwrap();
            let new = r.moves.get(&l.player).is_some_and(|v| v.iter().any(|x| x.2 == l.club && x.0 > d[0] - 80 && x.0 <= today));
            let leaves = if today < new_year { stay.chance(&crate::moves::row(&l.minutes[..now], r.age(l.player, today), r.keeper(l.player), new, l.land == 0)) } else { 0.0 };
            for a in ahead {
                let i = now + a - 1;
                if i >= d.len() { continue }
                let then = sheets[&(l.club, d[i])].squad.iter().find(|q| q.player == l.player);
                let barred = off.map(|(n, since, unseen)| if unseen && since + a <= n { 0.9 } else { 0.0 });
                out.push(Case {
                    barred, side: (l.club, today, *a), player: l.player, date: d[i],
                    gone: i >= l.span.1, here: 1.0 - leaves * stay.gone(d[i] - new_year), enters: then.is_some_and(|q| !q.started && q.minutes > 0.0),
                    week: l.land as u32 * 100_000 + d[i] as u32 / 7, ahead: *a, run: missed, share: apps / last.map_or(1.0, |l| l as f64 + 1.0), keeper: r.role.get(&l.player) == Some(&0), fit: !l.out[i],
                    started: then.is_some_and(|q| q.started), known: at.is_some(),
                    x: crate::lineups::features(&so_far, *a as f64, true, true).to_vec(), plain: crate::lineups::features(&so_far, *a as f64, false, false).to_vec(), p: [0.0, p[a - 1], q[a - 1]],
                });
            }
        }
        out
    }).collect()
}

/// Without the men a recent offence may keep out: they say nothing about form or fitness.
fn clean(v: Vec<Case>) -> Vec<Case> {
    v.into_iter().filter(|c| c.barred.is_none()).collect()
}
/// The next match apart from later ones: its own level, and its own weight on the season's record.
fn soon(c: &[f64], ahead: f64) -> [f64; 3] {
    let s = (-(ahead - 1.0) / 1.5).exp();
    [s, s * c[1], s * c[2]]
}
/// An outfield man before his club's next match, with what then happened.
pub struct Before { pub club: u32, pub date: i32, pub player: u32, pub role: u8 }
/// Start chances for the next match as version 3 makes them, scaled to ten men, on past seasons;
/// each season learned on the ones before it.
pub fn next_match(b: &Book, seasons_: std::ops::RangeInclusive<u16>) -> Vec<(Before, f64)> {
    let r = Records::load();
    let (seasons, all) = lines(b, &r, &LANDS);
    let leavers = crate::moves::rows(&r, &seasons, &all);
    let mut out = vec![];
    for y in seasons_ {
        let v: Vec<&Line> = all.iter().filter(|l| l.season < y && l.season + SPAN >= y && l.season >= 2014).collect();
        let m = model(&r, &seasons, &v);
        let stay = crate::moves::learn(&leavers, y);
        let tr: Vec<Case> = clean(cases(b, &r, &m, &seasons, &v, &[1, 2, 4, 8, 15], &stay)).into_iter().filter(|c| !c.gone && !c.keeper).collect();
        let near = |c: &Case| { let mut v = more(c, 2); v.extend(soon(&c.x, c.ahead as f64)); v };
        let w = fit(&tr.iter().flat_map(near).collect::<Vec<_>>(), 17, &tr.iter().map(|c| c.started as u8 as f64).collect::<Vec<_>>());
        let test: Vec<&Line> = all.iter().filter(|l| l.season == y && l.land == 0).collect();
        let te: Vec<Case> = cases(b, &r, &m, &seasons, &test, &[1], &stay).into_iter().filter(|c| !c.keeper).collect();
        let p: Vec<f64> = te.iter().map(|c| logistic(&w, &near(c)) * c.here * (1.0 - c.barred.unwrap_or(0.0))).collect();
        let mut by: HashMap<(u32, i32), Vec<usize>> = HashMap::default();
        for (i, c) in te.iter().enumerate() { by.entry((c.side.0, c.date)).or_default().push(i) }
        for ix in by.values() {
            let at = |d: f64, i: usize| { let x = p[i].clamp(1e-6, 0.995); 1.0 / (1.0 + (1.0 - x) / x * (-d).exp()) };
            let (mut lo, mut hi) = (-6.0, 6.0);
            for _ in 0..40 { let mid = (lo + hi) / 2.0; if ix.iter().map(|i| at(mid, *i)).sum::<f64>() < 10.0 { lo = mid } else { hi = mid } }
            for i in ix { let c = &te[*i]; out.push((Before { club: c.side.0, date: c.date, player: c.player, role: r.role.get(&c.player).copied().unwrap_or(2) }, at((lo + hi) / 2.0, *i))) }
        }
    }
    out
}
/// Candidate 114: start chances of outfield men as the release makes them, against the same with the
/// next match told apart. Learned season by season on the seasons before; scaled to ten men a side.
pub fn starts(b: &Book) {
    let r = Records::load();
    let (seasons, all) = lines(b, &r, &LANDS);
    let leavers = crate::moves::rows(&r, &seasons, &all);
    // (case, chances: released, told apart; both again after scaling)
    let mut out: Vec<(Case, [f64; 4])> = vec![];
    for y in 2019..=2024u16 {
        let v: Vec<&Line> = all.iter().filter(|l| l.season < y && l.season + SPAN >= y && l.season >= 2014).collect();
        let m = model(&r, &seasons, &v);
        let stay = crate::moves::learn(&leavers, y);
        let outfield = |v: Vec<Case>| -> Vec<Case> { v.into_iter().filter(|c| !c.keeper).collect() };
        let tr: Vec<Case> = clean(outfield(cases(b, &r, &m, &seasons, &v, &[1, 2, 4, 8, 15], &stay))).into_iter().filter(|c| !c.gone).collect();
        let on: Vec<f64> = tr.iter().map(|c| c.started as u8 as f64).collect();
        let near = |c: &Case| { let mut v = more(c, 2); v.extend(soon(&c.x, c.ahead as f64)); v };
        let w = [fit(&tr.iter().flat_map(|c| more(c, 2)).collect::<Vec<_>>(), 14, &on), fit(&tr.iter().flat_map(near).collect::<Vec<_>>(), 17, &on)];
        let test: Vec<&Line> = all.iter().filter(|l| l.season == y && l.land == 0).collect();
        let te = outfield(cases(b, &r, &m, &seasons, &test, &[1, 2, 4, 8, 15], &stay));
        let p: Vec<[f64; 2]> = te.iter().map(|c| { let k = c.here * (1.0 - c.barred.unwrap_or(0.0)); [logistic(&w[0], &more(c, 2)) * k, logistic(&w[1], &near(c)) * k] }).collect();
        let mut by: HashMap<(u32, i32, usize), Vec<usize>> = HashMap::default();
        for (i, c) in te.iter().enumerate() { by.entry(c.side).or_default().push(i) }
        let mut q = p.clone();
        for ix in by.values() { for k in 0..2 {
            // Moved up or down together in log odds until they add up to ten.
            let at = |d: f64, i: usize| { let x = p[i][k].clamp(1e-6, 0.995); 1.0 / (1.0 + (1.0 - x) / x * (-d).exp()) };
            let (mut lo, mut hi) = (-6.0, 6.0);
            for _ in 0..40 { let mid = (lo + hi) / 2.0; if ix.iter().map(|i| at(mid, *i)).sum::<f64>() < 10.0 { lo = mid } else { hi = mid } }
            for i in ix { q[*i][k] = at((lo + hi) / 2.0, *i) }
        } }
        out.extend(te.into_iter().zip(p).zip(q).filter(|((c, _), _)| c.barred.is_none()).map(|((c, p), q)| (c, [p[0], p[1], q[0], q[1]])));
    }
    let loss = |p: f64, y: bool| -(if y { p } else { 1.0 - p }).clamp(1e-6, 1.0).ln();
    for (name, f) in [("next two matches", (|c: &Case| c.ahead < 3) as fn(&Case) -> bool), ("later matches", |c| c.ahead >= 3), ("regulars who missed the last match, next two", |c| c.ahead < 3 && c.run > 0 && c.share > 0.4), ("regulars who played the last match, next two", |c| c.ahead < 3 && c.run == 0 && c.share > 0.4), ("all", |_| true)] {
        let v: Vec<&(Case, [f64; 4])> = out.iter().filter(|x| f(&x.0)).collect();
        println!("Outfield men, Premier League 2019/20 to 2024/25, {name} (n {})", v.len());
        for (label, a, b) in [("told apart against the release, each man alone", 0, 1), ("scaled to ten against alone", 0, 2), ("told apart against the release, both scaled", 2, 3)] {
            let (d, se) = crate::lab::grouped(v.iter().map(|x| (x.0.week, loss(x.1[b], x.0.started) - loss(x.1[a], x.0.started))));
            println!("   {label}: {d:+.4} [{:+.4}, {:+.4}] {:.1} standard errors", d - 1.96 * se, d + 1.96 * se, d / se);
        }
        for (label, k) in [("released, alone", 0), ("released, scaled", 2), ("told apart, scaled", 3)] {
            let (p, y): (Vec<f64>, Vec<bool>) = v.iter().map(|x| (x.1[k], x.0.started)).unzip();
            let s = crate::goal3::slope(&p, &y, &v.iter().map(|x| x.0.week).collect::<Vec<_>>());
            println!("   slope {:.3} [{:.3}, {:.3}]", s.0, s.0 - 1.96 * s.1, s.0 + 1.96 * s.1);
            crate::calib::table(&format!("   {label}"), &v.iter().map(|x| (x.1[k], x.0.started, x.0.week)).collect::<Vec<_>>());
        }
    }
}

pub fn audit(b: &Book) {
    let r = Records::load();
    let (seasons, all) = lines(b, &r, &LANDS);
    const FROM: u16 = 2021;
    let train: Vec<&Line> = all.iter().filter(|l| l.season < FROM && l.season >= 2014).collect();
    let test: Vec<&Line> = all.iter().filter(|l| l.season >= FROM && l.season <= 2024 && l.land == 0).collect();
    let share_out = |v: &[&Line]| { let n: f64 = v.iter().map(|l| (l.span.1 - l.span.0) as f64).sum(); 100.0 * v.iter().map(|l| l.out[l.span.0..l.span.1].iter().filter(|x| **x).count() as f64).sum::<f64>() / n };
    println!("learned on five leagues 2014/15 to {}/{} ({} man-seasons, out {:.1}% of the time), judged on the Premier League {FROM}/{} to 2024/25 ({} man-seasons, out {:.1}%)", FROM - 1, FROM % 100, train.len(), share_out(&train), (FROM + 1) % 100, test.len(), share_out(&test));
    let ([a, k, c], mix) = rows(&r, &seasons, &train);
    let ([ta, tk, tc], _) = rows(&r, &seasons, &test);
    println!("kinds of new injuries: {}", KIND.iter().zip(&mix).map(|(k, m)| format!("{k} {:.0}%", 100.0 * m)).collect::<Vec<_>>().join(", "));
    // One hazard, features added group by group.
    let ladder = |name: &str, tr: &Rows, te: &Rows, k: usize, steps: &[(&str, Vec<usize>)]| {
        let fits: Vec<Vec<f64>> = steps.par_iter().map(|(_, on)| {
            let cut = |x: &[f64]| x.chunks(k).flat_map(|r| on.iter().map(|i| r[*i]).collect::<Vec<_>>()).collect::<Vec<f64>>();
            let b = fit(&cut(&tr.0), on.len(), &tr.1);
            let mut w = vec![0.0; k];
            for (i, b) in on.iter().zip(b) { w[*i] = b }
            w
        }).collect();
        let rows: Vec<(u32, Vec<f64>)> = te.0.chunks(k).zip(&te.1).zip(&te.2).map(|((x, y), g)| (*g, fits.iter().map(|b| { let p = logistic(b, x); -(if *y > 0.5 { p } else { 1.0 - p }).ln() }).collect())).collect();
        show(name, &steps.iter().map(|s| s.0).collect::<Vec<_>>(), &rows);
        println!("   weights {:.2?}", fits.last().unwrap());
    };
    ladder("Hurt before the next match", &a, &ta, HURT, &[("the same for all", vec![0]), ("days until the match", vec![0, 1]), ("position", (0..5).collect()), ("minutes this season", (0..6).collect()), ("age", (0..8).collect()), ("injuries in two years", (0..9).collect()), ("England", (0..10).collect())]);
    ladder("Back for the next match", &k, &tk, BACK, &[("the same for all", vec![0]), ("time out so far", vec![0, 1]), ("days until the match", vec![0, 1, 2]), ("kind of injury", vec![0, 1, 2, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]), ("age and injuries in two years", (0..15).collect()), ("England", (0..16).collect())]);
    ladder("A man who is fit plays", &c, &tc, PLAY, &[("the same for all", vec![0]), ("his share", vec![0, 1]), ("matches just sat out", (0..5).collect()), ("coming back from injury", (0..7).collect())]);

    // Season by season, learned on the seasons before it only: all of them, or the last `SPAN`.
    let ahead = [1, 2, 3, 5, 8, 12, 20];
    let leavers = crate::moves::rows(&r, &seasons, &all);
    let mut judge: Vec<Case> = vec![];
    let mut spans: Vec<(u32, Vec<f64>)> = vec![];
    let mut learn = vec![];
    for y in FROM..=2024 {
        let test: Vec<&Line> = test.iter().copied().filter(|l| l.season == y).collect();
        let of = |n: u16| { let v: Vec<&Line> = all.iter().filter(|l| l.season < y && l.season >= y.saturating_sub(n).max(2014)).collect(); (model(&r, &seasons, &v), v) };
        let stay = crate::moves::learn(&leavers, y);
        let tried = [99, 5, 3].map(|n| clean(cases(b, &r, &of(n).0, &seasons, &test, &ahead, &stay)));
        for i in (0..tried[0].len()).filter(|i| !tried[0][*i].gone) { spans.push((tried[0][i].week, tried.iter().map(|t| { let c = &t[i]; -(if c.fit { c.p[2] } else { 1.0 - c.p[2] }).max(1e-6).ln() }).collect())) }
        let (m, v) = of(SPAN);
        if y == FROM { learn = clean(cases(b, &r, &m, &seasons, &v, &ahead, &stay)) }
        judge.extend(clean(cases(b, &r, &m, &seasons, &test, &ahead, &stay)));
    }
    show("How many seasons to learn from", &["all before", "the last five", "the last three"], &spans);
    let (all_learn, all_judge) = (learn, judge);
    let still = |v: &[Case]| -> Vec<Case> { v.iter().filter(|c| !c.gone).cloned().collect() };
    let (learn, mut judge) = (still(&all_learn), still(&all_judge));
    // The present absence rule asked the same question: his record and matches missed, no injuries.
    let y: Vec<f64> = learn.iter().map(|c| c.fit as u8 as f64).collect();
    let old = fit(&learn.iter().flat_map(|c| c.x.clone()).collect::<Vec<_>>(), 12, &y);
    for c in &mut judge { c.p[0] = logistic(&old, &c.x) }
    let loss = |p: f64, y: bool| -(if y { p } else { 1.0 - p }).clamp(1e-6, 1.0).ln();
    type Which = Box<dyn Fn(&Case) -> bool>;
    let groups: [(&str, Which); 4] = [("all men", Box::new(|_| true)), ("regulars who missed the last match or more", Box::new(|c| c.run > 0 && c.share > 0.4)), ("regulars who missed four or more", Box::new(|c| c.run > 3 && c.share > 0.4)), ("men with an injury on file 88 days ago and not seen since", Box::new(|c| c.known))];
    for (name, f) in &groups {
        let v: Vec<&Case> = judge.iter().filter(|c| f(c)).collect();
        show(&format!("Fit for a coming match, {name}"), &["present absence rule", "injury model, matches missed only", "and the injury file, 88 days old"], &v.iter().map(|c| (c.week, c.p.map(|p| loss(p, c.fit)).to_vec())).collect::<Vec<_>>());
        for n in [1, 3, 8, 20] {
            let mut bins = [[0.0; 3]; 5];
            for c in v.iter().filter(|c| c.ahead == n) { let b = &mut bins[((c.p[2] * 5.0) as usize).min(4)]; b[0] += c.p[2]; b[1] += c.fit as u8 as f64; b[2] += 1.0 }
            println!("   {n} matches ahead, said/happened (men): {}", bins.iter().filter(|b| b[2] > 0.0).map(|b| format!("{:.2}/{:.2} ({})", b[0] / b[2], b[1] / b[2], b[2])).collect::<Vec<_>>().join("  "));
        }
    }
    // The rule for a league without dates: season totals only.
    {
        let out = |v: &[Case]| -> Vec<Case> { v.iter().filter(|c| !c.keeper).cloned().collect() };
        let of = |v: &[Case]| fit(&v.iter().flat_map(|c| c.plain.clone()).collect::<Vec<_>>(), 12, &v.iter().map(|c| c.started as u8 as f64).collect::<Vec<_>>());
        let (a, b) = (of(&out(&all_learn)), of(&out(&learn)));
        show("Outfield man starts, from season totals only", &["present rule", "January chance"], &out(&all_judge).iter().map(|c| (c.week, vec![loss(logistic(&a, &c.plain), c.started), loss(logistic(&b, &c.plain) * c.here, c.started)])).collect::<Vec<_>>());
    }
    // Does it help to say who starts, and who comes on? Men who leave in between count as not picked.
    for keeper in [false, true] {
        for enters in [false, true] {
            let set = |v: &'_ [Case]| -> Vec<Case> { v.iter().filter(|c| c.keeper == keeper && !(enters && c.started)).cloned().collect() };
            let (tr, stayed, te) = (set(&all_learn), set(&learn), set(&all_judge));
            let on = |v: &[Case]| v.iter().map(|c| (if enters { c.enters } else { c.started }) as u8 as f64).collect::<Vec<_>>();
            let of = |v: &[Case], k: usize| { let x: Vec<f64> = v.iter().flat_map(|c| more(c, k)).collect(); fit(&x, x.len() / v.len(), &on(v)) };
            let w = [of(&tr, 0), of(&tr, 1), of(&tr, 2), of(&stayed, 0), of(&stayed, 2)];
            let p = |c: &Case| [logistic(&w[0], &more(c, 0)), logistic(&w[1], &more(c, 1)), logistic(&w[2], &more(c, 2)), logistic(&w[3], &more(c, 0)) * c.here, logistic(&w[4], &more(c, 2)) * c.here];
            type Which = Box<dyn Fn(&Case) -> bool>;
            let groups: [(&str, Which); 3] = [("all", Box::new(|_| true)), ("regulars who missed the last match or more", Box::new(|c| c.run > 0 && c.share > 0.4)), ("asked before the New Year about a later match", Box::new(|c| c.here < 1.0))];
            for (name, f) in &groups {
                let v: Vec<&Case> = te.iter().filter(|c| f(c)).collect();
                show(&format!("{} {}, {name}", if keeper { "Goalkeeper" } else { "Outfield man" }, if enters { "comes on" } else { "starts" }), &["present rule", "matches missed", "and the injury file", "January chance only", "injuries and January"], &v.iter().map(|c| (c.week, p(c).map(|p| loss(p, if enters { c.enters } else { c.started })).to_vec())).collect::<Vec<_>>());
            }
        }
    }
}
/// An outfield man before a match, on leagues nobody had used: what is said of him and what he did.
pub struct Said { pub land: usize, pub season: u16, pub club: u32, pub date: i32, pub player: u32, pub role: u8, pub start: f64, pub enter: f64, pub entered: bool }
pub const STEPS: [&str; 8] = ["everybody the same", "his season totals", "and when he last played", "and the injury model", "and the injury file", "and who leaves in January", "and the next match told apart", "and the side adds up to ten"];
/// One judged case: week, season, land, matches ahead, loss after every step, the last chance, started.
pub type Step = (u32, u16, usize, usize, [f64; 8], f64, bool);
/// Every step of the start chances learned on the five leagues in the seasons before, judged on `lands`. With `dealt`,
/// who started is dealt out at random, among the men learned from and among the men judged; nothing may then beat the first step.
pub fn unseen(b: &Book, lands: &[usize], years: std::ops::RangeInclusive<u16>, dealt: Option<u64>) -> (Vec<Step>, Vec<Said>) {
    let r = Records::load();
    let (seasons, all) = lines(b, &r, &LANDS);
    let (seasons2, others) = lines(b, &r, lands);
    let leavers = crate::moves::rows(&r, &seasons, &all);
    let (mut out, mut said) = (vec![], vec![]);
    let loss = |p: f64, y: bool| -(if y { p } else { 1.0 - p }).clamp(1e-6, 1.0).ln();
    for y in years {
        let v: Vec<&Line> = all.iter().filter(|l| l.season < y && l.season + SPAN >= y && l.season >= 2014).collect();
        let m = model(&r, &seasons, &v);
        let stay = crate::moves::learn(&leavers, y);
        let field = |v: Vec<Case>| -> Vec<Case> { v.into_iter().filter(|c| !c.keeper).collect() };
        let mut every = clean(field(cases(b, &r, &m, &seasons, &v, &[1, 2, 4, 8, 15], &stay)));
        let deal = |v: &mut Vec<Case>, salt: u64| if let Some(s) = dealt {
            let mut g = crate::util::Rng::new(s * 100_000 + y as u64 * 10 + salt);
            for i in (1..v.len()).rev() {
                let j = (g.f() * (i + 1) as f64) as usize;
                let (a, b) = ((v[i].started, v[i].enters), (v[j].started, v[j].enters));
                (v[i].started, v[i].enters) = b;
                (v[j].started, v[j].enters) = a;
            }
        };
        deal(&mut every, 1);
        let still: Vec<&Case> = every.iter().filter(|c| !c.gone).collect();
        let near = |c: &Case| { let mut v = more(c, 2); v.extend(soon(&c.x, c.ahead as f64)); v };
        let of = |v: &[&Case], x: &dyn Fn(&Case) -> Vec<f64>, y: &dyn Fn(&Case) -> bool| { let rows: Vec<f64> = v.iter().flat_map(|c| x(c)).collect(); fit(&rows, rows.len() / v.len(), &v.iter().map(|c| y(c) as u8 as f64).collect::<Vec<_>>()) };
        let each: Vec<&Case> = every.iter().collect();
        let on = |c: &Case| c.started;
        let w = [of(&each, &|c| c.plain.clone(), &on), of(&each, &|c| more(c, 0), &on), of(&each, &|c| more(c, 1), &on), of(&each, &|c| more(c, 2), &on), of(&still, &|c| more(c, 2), &on), of(&still, &near, &on)];
        let late: Vec<&Case> = still.iter().copied().filter(|c| !c.started).collect();
        let enter = of(&late, &near, &|c| c.enters);
        let flat = every.iter().filter(|c| c.started).count() as f64 / every.len() as f64;
        let test: Vec<&Line> = others.iter().filter(|l| l.season == y).collect();
        let mut te = field(cases(b, &r, &m, &seasons2, &test, &[1, 2, 4, 8, 15], &stay));
        deal(&mut te, 2);
        let p: Vec<[f64; 8]> = te.iter().map(|c| {
            let k = c.here * (1.0 - c.barred.unwrap_or(0.0));
            let last = logistic(&w[5], &near(c));
            [flat, logistic(&w[0], &c.plain), logistic(&w[1], &more(c, 0)), logistic(&w[2], &more(c, 1)), logistic(&w[3], &more(c, 2)), logistic(&w[4], &more(c, 2)) * k, last * k, last * k]
        }).collect();
        let mut by: HashMap<(u32, i32, usize), Vec<usize>> = HashMap::default();
        for (i, c) in te.iter().enumerate() { by.entry(c.side).or_default().push(i) }
        let mut p = p;
        for ix in by.values() {
            let at = |d: f64, x: f64| { let x = x.clamp(1e-6, 0.995); 1.0 / (1.0 + (1.0 - x) / x * (-d).exp()) };
            let (mut lo, mut hi) = (-6.0, 6.0);
            for _ in 0..40 { let mid = (lo + hi) / 2.0; if ix.iter().map(|i| at(mid, p[*i][6])).sum::<f64>() < 10.0 { lo = mid } else { hi = mid } }
            for i in ix { p[*i][7] = at((lo + hi) / 2.0, p[*i][6]) }
        }
        let land: HashMap<u32, usize> = test.iter().map(|l| (l.club, l.land)).collect();
        for (c, p) in te.iter().zip(&p) {
            let l = land[&c.side.0];
            if c.ahead == 1 { said.push(Said { land: l, season: y, club: c.side.0, date: c.date, player: c.player, role: r.role.get(&c.player).copied().unwrap_or(2), start: p[7], enter: (1.0 - p[7]) * logistic(&enter, &near(c)) * c.here * (1.0 - c.barred.unwrap_or(0.0)), entered: c.enters }) }
            if c.barred.is_none() { out.push((c.week, y, l, c.ahead, p.map(|p| loss(p, c.started)), p[7], c.started)) }
        }
    }
    (out, said)
}
/// What the start and entry models know: his record, and his chance to be fit.
fn more(c: &Case, k: usize) -> Vec<f64> {
    let mut x = c.x.clone();
    if k > 0 { x.extend(well(c.p[k], c.x[1])) }
    x
}
fn well(p: f64, share: f64) -> [f64; 2] {
    let p = p.clamp(1e-4, 1.0 - 1e-4);
    let l = (p / (1.0 - p)).ln();
    [l, l * share]
}

/* ---------- this season ---------- */

/// Everything learned about who can play, on seasons before the one under way.
pub struct Learned {
    pub model: Model,
    pub stay: January,
    /// Outfield men still at the club: chances of starting and of coming on, with fitness, without
    /// it, and from season totals only.
    dated: [Vec<f64>; 2],
    dry: [Vec<f64>; 2],
    plain: [Vec<f64>; 2],
    /// A man back from a loan: starts, comes on, and how many such men this rests on.
    pub back: [[f64; 3]; 2],
}
impl Learned {
    pub fn new(b: &Book, r: &Records, before: u16) -> Learned {
        let (seasons, all) = lines(b, r, &LANDS);
        let v: Vec<&Line> = all.iter().filter(|l| l.season < before && l.season + SPAN >= before).collect();
        let model = model(r, &seasons, &v);
        let stay = crate::moves::learn(&crate::moves::rows(r, &seasons, &all), before);
        let c: Vec<Case> = clean(cases(b, r, &model, &seasons, &v, &[1, 2, 4, 8, 15], &stay)).into_iter().filter(|c| !c.gone && !c.keeper).collect();
        let pair = |x: &(dyn Fn(&Case) -> Vec<f64> + Sync)| [false, true].map(|enter| {
            let v: Vec<&Case> = c.iter().filter(|c| !(enter && c.started)).collect();
            let rows: Vec<f64> = v.iter().flat_map(|c| x(c)).collect();
            fit(&rows, rows.len() / v.len(), &v.iter().map(|c| if enter { c.enters } else { c.started } as u8 as f64).collect::<Vec<_>>())
        });
        Learned { dated: pair(&|c| { let mut v = more(c, 2); if !crate::release::as_v2() { v.extend(soon(&c.x, c.ahead as f64)) } v }), dry: pair(&|c| more(c, 0)), plain: pair(&|c| c.plain.clone()), back: crate::moves::returners(b, r, before), model, stay }
    }
    /// Start and entry chances of an outfield man who is still at the club, bans apart.
    pub fn plays(&self, s: &crate::lineups::SoFar, ahead: f64, fit: Option<f64>) -> (f64, f64) {
        let x = crate::lineups::features(s, ahead, s.missed.is_some(), s.missed.is_some());
        let at = |w: &[Vec<f64>; 2], x: &[f64]| (logistic(&w[0], x), logistic(&w[1], x));
        match (s.missed, fit) {
            (None, _) => at(&self.plain, &x),
            (_, None) => at(&self.dry, &x),
            (_, Some(p)) => { let mut v = x.to_vec(); v.extend(well(p, x[1])); if self.dated[0].len() > v.len() { v.extend(soon(&x, ahead)) } at(&self.dated, &v) }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn toy() -> Model {
        Model { hurt: vec![-3.0, 0.5, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.1, 0.0], back: { let mut b = vec![0.0; BACK]; b[0] = -1.0; b[8] = -2.0; b }, play: vec![1.0, 1.0, -0.5, 0.0, 0.0, 0.0, 0.0], mix: [1.0 / K as f64; K] }
    }
    #[test]
    fn chances_add_up_and_never_reach_zero_or_one() {
        let (m, man) = (toy(), Man { age: 27.0, role: 2, minutes: 0.8, past: 2.0, england: true });
        let dates: Vec<i32> = (0..17).map(|i| 1000 + 7 * i).collect();
        for last in [None, Some(3), Some(16)] {
            let s = m.now(&man, &dates, 4.0, last, Some((1050, State::hurt(4, 990.0))));
            assert!((s.fit() + s.out.iter().map(|o| o.2).sum::<f64>() - 1.0).abs() < 1e-9);
            let (p, any, long) = m.ahead(s, &man, 1112.0, &(1..22).map(|i| 1112.0 + 7.0 * i as f64).collect::<Vec<_>>());
            assert!(p.len() == 21 && p.iter().chain([&any, &long]).all(|p| *p > 0.0 && *p < 1.0) && long <= any);
        }
    }
    #[test]
    fn an_old_record_counts_only_while_he_has_not_played() {
        let (m, man) = (toy(), Man { age: 27.0, role: 2, minutes: 0.8, past: 2.0, england: true });
        let dates: Vec<i32> = (0..17).map(|i| 1000 + 7 * i).collect();
        let bad = || Some((1050, State::hurt(4, 990.0)));
        // He played on the last day: the record is out of date and must change nothing.
        assert_eq!(m.now(&man, &dates, 9.0, Some(16), bad()).fit(), 1.0);
        // Not seen since before the record: it must weigh.
        assert!(m.now(&man, &dates, 5.0, Some(6), bad()).fit() < m.now(&man, &dates, 5.0, Some(6), None).fit());
    }
    #[test]
    fn a_forecast_sees_no_later_injury() {
        let day0 = 20000;
        let old = Spell { from: day0 - 50, to: Some(day0 - 20), kind: 3, what: String::new() };
        let later = Spell { from: day0 + 3, to: Some(day0 + 90), kind: 4, what: String::new() };
        let rec = |v: Vec<Spell>| Records { by: [(1, v)].into_iter().collect(), born: HashMap::default(), role: HashMap::default(), moves: HashMap::default() };
        let (a, b) = (rec(vec![old.clone()]), rec(vec![old, later]));
        let dates: Vec<i32> = (0..10).map(|i| day0 - 63 + 7 * i).collect();
        let minutes = [90.0, 90.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 90.0, 0.0];
        let next: Vec<f64> = (1..12).map(|i| (day0 + 7 * i) as f64).collect();
        for lag in [None, Some(0), Some(30)] {
            assert_eq!(toy().ask(&a, 1, true, &dates, &minutes, lag, &next), toy().ask(&b, 1, true, &dates, &minutes, lag, &next));
        }
    }
    #[test]
    fn kinds_are_read_from_the_words() {
        assert_eq!(["unknown injury", "Cruciate ligament tear", "Ill", "Knock", "Hamstring injury", "Knee injury", "Broken fibula", "fatigue fracture"].map(kind), [0, 4, 1, 2, 3, 5, 4, 4]);
    }
}
