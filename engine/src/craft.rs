// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! How goals, shots, assists and cards come about: corner, free kick, penalty, header,
//! volley, and who takes the set pieces. This layer divides what the match model already
//! gives. It never changes a scoreline or a player's total chance of scoring.
use crate::data::{Dataset, Table};
use crate::events::Game;
use crate::facts::Book;
use crate::glm::{self, Link};
use crate::history::cached;
use crate::linalg::{cholesky, solve};
use crate::util::{HashMap, Rng, day, ln_gamma, plain};

pub const OPEN: usize = 0;
pub const CORNER: usize = 1;
pub const CROSS: usize = 2;
pub const DIRECT: usize = 3;
pub const PENALTY: usize = 4;
pub const WAYS: usize = 5;
pub const ORIGINS: [&str; WAYS] = ["open play", "corner", "free kick cross", "direct free kick", "penalty"];
pub const RIGHT: u8 = 0;
pub const LEFT: u8 = 1;
pub const HEAD: u8 = 2;
pub const CONTACTS: [&str; 4] = ["right foot", "left foot", "header", "other"];
pub const TECHNIQUES: [&str; 7] = ["normal", "half volley", "volley", "overhead kick", "diving header", "lob", "backheel"];

/// Finer positions: keeper, centre back, full back, midfielder, wide or attacking midfielder, striker;
/// then defender, midfielder and forward of unknown kind.
pub const GROUPS: usize = 9;
pub const GROUP: [&str; GROUPS] = ["goalkeeper", "centre back", "full back", "midfielder", "winger or attacking midfielder", "striker", "defender", "any midfielder", "forward"];
/// The group a position falls back to when its finer kind is unknown.
fn wider(g: usize) -> usize {
    [0, 6, 6, 7, 7, 8, 6, 7, 8][g]
}
pub fn from_role(role: u8) -> usize {
    [0, 6, 7, 8][role as usize]
}

#[derive(Clone, Copy, Debug)]
pub struct Body {
    pub group: u8,
    /// Metres; NaN when unknown.
    pub height: f64,
    pub left: Option<bool>,
}
pub struct People {
    pub by_id: HashMap<u32, Body>,
    /// Only names carried by one person.
    pub by_name: HashMap<String, u32>,
}
impl People {
    pub fn load() -> People {
        let t = Table::read("transfermarkt/players.csv");
        let (mut by_id, mut names): (HashMap<u32, Body>, HashMap<String, Vec<u32>>) = Default::default();
        for r in &t.rows {
            let id = t.s(r, "player_id").parse().unwrap();
            let group = match (t.s(r, "position"), t.s(r, "sub_position")) {
                ("Goalkeeper", _) => 0, (_, "Centre-Back") => 1, (_, "Left-Back" | "Right-Back") => 2, (_, "Central Midfield" | "Defensive Midfield") => 3,
                (_, "Attacking Midfield" | "Left Winger" | "Right Winger" | "Left Midfield" | "Right Midfield") => 4, (_, "Centre-Forward" | "Second Striker") => 5,
                ("Defender", _) => 6, ("Attack", _) => 8, _ => 7,
            };
            let height = t.n(r, "height_in_cm").filter(|h| (150.0..215.0).contains(h)).map_or(f64::NAN, |h| h / 100.0);
            by_id.insert(id, Body { group, height, left: match t.s(r, "foot") { "left" => Some(true), "right" => Some(false), _ => None } });
            names.entry(plain(t.s(r, "name"))).or_default().push(id);
        }
        People { by_id, by_name: names.into_iter().filter(|x| x.1.len() == 1).map(|(n, v)| (n, v[0])).collect() }
    }
    pub fn group(&self, id: u32) -> usize {
        self.by_id.get(&id).map_or(7, |b| b.group as usize)
    }
}

/// One Premier League goal as Transfermarkt describes it. A corner or free kick counts only
/// when it was the last pass, which is narrower than the shot file's rule.
#[derive(Clone, Copy, Debug)]
pub struct Hit {
    pub season: u16,
    pub date: i32,
    pub game: u32,
    pub club: u32,
    pub player: u32,
    pub helper: u32,
    pub minute: u8,
    pub way: u8,
    pub contact: Option<u8>,
    pub counter: bool,
}
fn describe(text: &str) -> Option<(u8, Option<u8>, bool)> {
    let (shot, help) = text.split_once("Assist:").unwrap_or((text, ""));
    let word = |s: &str| s.split(',').map(str::trim).find(|x| !x.is_empty() && !x.contains("of the Season")).unwrap_or("").to_string();
    let (shot, help) = (word(shot), word(help));
    if shot == "Own-goal" {
        return None;
    }
    let way = match (shot.as_str(), help.as_str()) {
        ("Penalty", _) => PENALTY, ("Direct free kick", _) => DIRECT, ("Direct corner", _) | (_, "Corner") => CORNER, (_, "Free kick") => CROSS, _ => OPEN,
    };
    let contact = match shot.as_str() { "Right-footed shot" => Some(RIGHT), "Left-footed shot" => Some(LEFT), "Header" => Some(HEAD), "Chest" => Some(3), _ => None };
    Some((way as u8, contact, shot == "Counter attack goal"))
}
pub fn hits() -> Vec<Hit> {
    let t = cached("premier-goals.csv", |w| {
        let g = Table::read_if("transfermarkt/games.csv", |c, r| &r[c["competition_id"]] == "GB1");
        let season: HashMap<&str, &str> = g.rows.iter().map(|r| (g.s(r, "game_id"), g.s(r, "season"))).collect();
        let e = Table::read_if("transfermarkt/game_events.csv", |c, r| &r[c["type"]] == "Goals" && season.contains_key(&r[c["game_id"]]));
        writeln!(w, "season,date,game,club,player,helper,minute,way,contact,counter").unwrap();
        for r in &e.rows {
            let Some((way, contact, counter)) = describe(e.s(r, "description")) else { continue };
            writeln!(w, "{},{},{},{},{},{},{},{way},{},{}", season[e.s(r, "game_id")], e.s(r, "date"), e.s(r, "game_id"), e.s(r, "club_id"), e.s(r, "player_id"), e.s(r, "player_assist_id"), e.s(r, "minute"), contact.map_or(String::new(), |c| c.to_string()), counter as u8).unwrap();
        }
    });
    let mut v: Vec<Hit> = t.rows.iter().map(|r| {
        let n = |k: &str| t.n(r, k).unwrap_or(0.0);
        Hit { season: n("season") as u16, date: day(t.s(r, "date")).unwrap(), game: n("game") as u32, club: n("club") as u32, player: n("player") as u32, helper: n("helper") as u32, minute: n("minute").min(90.0) as u8, way: n("way") as u8, contact: t.n(r, "contact").map(|c| c as u8), counter: n("counter") > 0.0 }
    }).collect();
    v.sort_by_key(|h| (h.date, h.game, h.minute));
    v
}

/// One shot of the 2014 to 2021 file: six leagues, with the phase of play it came from.
#[derive(Clone, Copy, Debug)]
pub struct Shot {
    pub season: u16,
    pub premier: bool,
    pub game: u32,
    pub away: bool,
    /// Transfermarkt person, 0 when the name is unknown or shared.
    pub player: u32,
    pub way: u8,
    pub contact: u8,
    /// From outside the penalty area.
    pub far: bool,
    pub goal: bool,
}
pub fn shots(people: &People) -> Vec<Shot> {
    let t = cached("big-shots.csv", |w| {
        let s = Table::read("shots-1421/shots_dataset_cleaned.csv");
        let mut seen = std::collections::HashSet::new();
        writeln!(w, "season,premier,game,away,player,way,contact,far,goal").unwrap();
        for r in s.rows.iter().filter(|r| seen.insert(s.s(r, "id").to_string())) {
            let way = match s.s(r, "situation") { "FromCorner" => CORNER, "SetPiece" => CROSS, "DirectFreekick" => DIRECT, "Penalty" => PENALTY, _ => OPEN };
            let contact = match s.s(r, "shotType") { "RightFoot" => RIGHT, "LeftFoot" => LEFT, "Head" => HEAD, _ => 3 };
            let (x, y) = (s.n(r, "X").unwrap() * 105.0, s.n(r, "Y").unwrap() * 68.0);
            writeln!(w, "{},{},{},{},{},{way},{contact},{},{}", s.s(r, "season"), (s.s(r, "lega") == "Premier League") as u8, s.s(r, "match_id"), (s.s(r, "h_a") == "a") as u8, plain(s.s(r, "player")), (x < 88.5 || (y - 34.0).abs() > 20.16) as u8, (s.s(r, "result") == "1") as u8).unwrap();
        }
    });
    t.rows.iter().map(|r| {
        let n = |k: &str| t.n(r, k).unwrap_or(0.0);
        Shot { season: n("season") as u16, premier: n("premier") > 0.0, game: n("game") as u32, away: n("away") > 0.0, player: people.by_name.get(t.s(r, "player")).copied().unwrap_or(0), way: n("way") as u8, contact: n("contact") as u8, far: n("far") > 0.0, goal: n("goal") > 0.0 }
    }).collect()
}

/* ---------- small tools ---------- */

pub fn logit(p: f64) -> f64 {
    (p / (1.0 - p)).ln()
}
pub fn sigmoid(z: f64) -> f64 {
    1.0 / (1.0 + (-z).exp())
}

/// Someone does something, out of the men who could have. One row of features each.
pub struct Pick<const N: usize> {
    pub season: u16,
    pub game: u32,
    pub x: Vec<[f64; N]>,
    pub hit: usize,
}
pub fn odds<const N: usize>(x: &[[f64; N]], b: &[f64; N]) -> Vec<f64> {
    let z: Vec<f64> = x.iter().map(|x| x.iter().zip(b).map(|(a, b)| a * b).sum()).collect();
    let top = z.iter().copied().fold(f64::MIN, f64::max);
    let e: Vec<f64> = z.iter().map(|z| (z - top).exp()).collect();
    let all: f64 = e.iter().sum();
    e.iter().map(|e| e / all).collect()
}
/// Conditional logit by Newton steps; only the features in `on` are used.
pub fn choose<const N: usize>(cases: &[&Pick<N>], on: [bool; N], ridge: f64) -> [f64; N] {
    let mut b = [0.0; N];
    for _ in 0..60 {
        let (mut g, mut h) = (vec![0.0; N], vec![0.0; N * N]);
        for c in cases {
            let p = odds(&c.x, &b);
            let mut m = [0.0; N];
            for (x, p) in c.x.iter().zip(&p) {
                for a in 0..N { m[a] += p * x[a] }
            }
            for a in 0..N { g[a] += c.x[c.hit][a] - m[a] }
            for (x, p) in c.x.iter().zip(&p) {
                for a in 0..N { for d in 0..N { h[a * N + d] += p * (x[a] - m[a]) * (x[d] - m[d]) } }
            }
        }
        for a in 0..N {
            g[a] -= ridge * b[a];
            h[a * N + a] += ridge + 1e-9;
            if !on[a] {
                for d in 0..N { h[a * N + d] = 0.0; h[d * N + a] = 0.0 }
                h[a * N + a] = 1.0;
                g[a] = 0.0;
            }
        }
        assert!(cholesky(&mut h, N), "singular choice");
        solve(&h, N, &mut g);
        let step = g.iter().fold(0.0f64, |m, v| m.max(v.abs()));
        let damp = if step > 1.0 { 1.0 / step } else { 1.0 };
        for a in 0..N { b[a] += damp * g[a] }
        if step < 1e-7 { break }
    }
    b
}

/// Divides row totals over columns: starts from `m`, ends with every row exact and columns as asked.
pub fn share_table<const K: usize>(m: &mut [[f64; K]], rows: &[f64], cols: [f64; K]) {
    let all: f64 = rows.iter().sum::<f64>() / cols.iter().sum::<f64>();
    for _ in 0..200 {
        let mut off = 0.0f64;
        for k in 0..K {
            let s: f64 = m.iter().map(|r| r[k]).sum();
            let f = cols[k] * all / s.max(1e-300);
            off = off.max((f - 1.0).abs());
            m.iter_mut().for_each(|r| r[k] *= f);
        }
        for (r, t) in m.iter_mut().zip(rows) {
            let s: f64 = r.iter().sum();
            r.iter_mut().for_each(|x| *x *= t / s.max(1e-300));
        }
        if off < 1e-6 { break }
    }
}

/* ---------- averages by position ---------- */

/// Shares by position from the shot file and the event data, pulled toward the overall share
/// so that no position ever gets a zero.
#[derive(Clone, Debug)]
pub struct Usual {
    /// Goals and other shots by way, leaving out penalties: [position][way].
    pub goal_way: [[f64; WAYS]; GROUPS],
    pub miss_way: [[f64; WAYS]; GROUPS],
    /// Headed share of goals and of other shots: [position][way].
    pub goal_head: [[f64; WAYS]; GROUPS],
    pub miss_head: [[f64; WAYS]; GROUPS],
    /// Struck from outside the area, goals and other shots: [position][way].
    pub goal_far: [[f64; WAYS]; GROUPS],
    pub miss_far: [[f64; WAYS]; GROUPS],
    /// Goals and other shots of a Premier League side by way, penalties included.
    pub side_goals: [f64; WAYS],
    pub side_misses: [f64; WAYS],
    /// Penalties turned into goals.
    pub converted: f64,
}
const PULL: f64 = 20.0;
/// Counts by position with the wider group added, turned into shares with a pull toward everybody's.
pub fn shares(rows: impl Iterator<Item = (usize, bool)>) -> [f64; GROUPS] {
    let mut n = [[0.0; 2]; GROUPS];
    let mut all = [0.5, 1.0];
    for (g, y) in rows {
        for k in if wider(g) == g { vec![g] } else { vec![g, wider(g)] } {
            n[k][0] += y as u8 as f64;
            n[k][1] += 1.0;
        }
        all[0] += y as u8 as f64;
        all[1] += 1.0;
    }
    let p = all[0] / all[1];
    n.map(|n| (n[0] + PULL * p) / (n[1] + PULL))
}
impl Usual {
    pub fn learn(shots: &[Shot], people: &People, keep: impl Fn(&Shot) -> bool) -> Usual {
        let v: Vec<(usize, &Shot)> = shots.iter().filter(|s| s.player > 0 && keep(s)).map(|s| (people.group(s.player), s)).collect();
        let way = |goal: bool| {
            let s: [[f64; GROUPS]; WAYS] = std::array::from_fn(|k| shares(v.iter().filter(|x| x.1.goal == goal && x.1.way as usize != PENALTY).map(|x| (x.0, x.1.way as usize == k))));
            std::array::from_fn(|g| { let all: f64 = (0..PENALTY).map(|k| s[k][g]).sum(); std::array::from_fn(|k| if k == PENALTY { 0.0 } else { s[k][g] / all }) })
        };
        let of = |goal: bool, f: &dyn Fn(&Shot) -> bool| {
            let s: [[f64; GROUPS]; WAYS] = std::array::from_fn(|k| if k < DIRECT { shares(v.iter().filter(|x| x.1.goal == goal && x.1.way as usize == k).map(|x| (x.0, f(x.1)))) } else { [0.0; GROUPS] });
            std::array::from_fn(|g| std::array::from_fn(|k| s[k][g]))
        };
        let side = |goal: bool| { let p: Vec<&Shot> = shots.iter().filter(|s| s.premier && s.goal == goal && keep(s)).collect(); std::array::from_fn(|k| p.iter().filter(|s| s.way as usize == k).count() as f64 / p.len() as f64) };
        // Asked only of shots with the foot: a header from outside the area hardly exists. A free kick
        // struck at goal is struck from outside.
        // Shots that miss come from outside ever less often (0.53 of them up to 2018/19, 0.48 since), so only
        // the seasons since then count for those. Goals show no such break.
        let feet = |goal: bool| -> [[f64; WAYS]; GROUPS] {
            let s: [[f64; GROUPS]; WAYS] = std::array::from_fn(|k| if k < DIRECT { shares(v.iter().filter(|x| x.1.goal == goal && x.1.way as usize == k && x.1.contact != HEAD && (goal || x.1.season >= 2019)).map(|x| (x.0, x.1.far))) } else { [0.0; GROUPS] });
            std::array::from_fn(|g| std::array::from_fn(|k| s[k][g]))
        };
        let [goal_far, miss_far] = [true, false].map(|goal| { let mut f = feet(goal); f.iter_mut().for_each(|f| f[DIRECT] = 1.0 - 1e-6); f });
        let pens = shots.iter().filter(|s| s.way as usize == PENALTY && keep(s)).fold((0.0, 0.0), |a, s| (a.0 + s.goal as u8 as f64, a.1 + 1.0));
        Usual { goal_way: way(true), miss_way: way(false), goal_head: of(true, &|s| s.contact == HEAD), miss_head: of(false, &|s| s.contact == HEAD), goal_far, miss_far, side_goals: side(true), side_misses: side(false), converted: pens.0 / pens.1 }
    }
    pub fn headed(&self, g: usize) -> f64 {
        (0..WAYS).map(|k| self.goal_way[g][k] * self.goal_head[g][k]).sum()
    }
}

/* ---------- what is a player's own ---------- */

/// A yes-or-no property of a goal, seen from the scorer's position, his own earlier goals and his height.
pub struct Trait {
    pub season: u16,
    pub game: u32,
    pub y: bool,
    pub base: f64,
    /// Earlier goals with the property, and earlier goals.
    pub own: (f64, f64),
    /// Decimetres above the average man of his position; 0 when unknown.
    pub tall: f64,
}
/// Average height by position.
pub fn heights(p: &People) -> [f64; GROUPS] {
    let mut n = [(0.0, 0.0); GROUPS];
    for b in p.by_id.values().filter(|b| b.height > 0.0) {
        for g in [b.group as usize, wider(b.group as usize)] { n[g].0 += b.height; n[g].1 += 1.0 }
    }
    n.map(|x| x.0 / x.1)
}
pub fn tall(b: Option<&Body>, usual: &[f64; GROUPS]) -> f64 {
    b.filter(|b| b.height > 0.0).map_or(0.0, |b| (b.height - usual[b.group as usize]) * 10.0)
}
/// Goals that count for a trait, and whether they have it.
pub type Test = fn(&Hit) -> Option<bool>;
pub fn headed(h: &Hit) -> Option<bool> {
    if h.way as usize >= DIRECT { None } else { h.contact.map(|c| c == HEAD) }
}
pub fn set_piece(h: &Hit) -> Option<bool> {
    (h.way as usize != PENALTY && h.way as usize != DIRECT).then(|| h.way as usize != OPEN)
}
/// Every goal with what was known before its season began.
pub fn traits(hits: &[Hit], people: &People, f: Test) -> Vec<Trait> {
    let usual = heights(people);
    let mut seasons: Vec<u16> = hits.iter().map(|h| h.season).collect();
    seasons.sort();
    seasons.dedup();
    let mut own: HashMap<u32, (f64, f64)> = HashMap::default();
    let mut past: Vec<(usize, bool)> = vec![];
    let mut out = vec![];
    for y in seasons {
        let now: Vec<(&Hit, bool)> = hits.iter().filter(|h| h.season == y).filter_map(|h| Some((h, f(h)?))).collect();
        if !past.is_empty() {
            let base = shares(past.iter().copied());
            for (h, v) in &now {
                out.push(Trait { season: y, game: h.game, y: *v, base: base[people.group(h.player)], own: own.get(&h.player).copied().unwrap_or_default(), tall: tall(people.by_id.get(&h.player), &usual) });
            }
        }
        for (h, v) in now {
            let e = own.entry(h.player).or_default();
            e.0 += v as u8 as f64;
            e.1 += 1.0;
            past.push((people.group(h.player), v));
        }
    }
    out
}
/// How far his own record and his height move the odds away from his position's.
#[derive(Clone, Debug)]
pub struct Tilt {
    pub weight: f64,
    pub beta: Vec<f64>,
}
impl Tilt {
    fn row(t: &Trait, weight: f64, own: bool, height: bool) -> [f64; 3] {
        let p = (t.own.0 + weight * t.base) / (t.own.1 + weight);
        [1.0, if own { logit(p) - logit(t.base) } else { 0.0 }, if height { t.tall } else { 0.0 }]
    }
    pub fn fit(v: &[&Trait], own: bool, height: bool) -> Tilt {
        let y: Vec<f64> = v.iter().map(|t| t.y as u8 as f64).collect();
        let base: Vec<f64> = v.iter().map(|t| logit(t.base)).collect();
        let one = vec![1.0; y.len()];
        let try_weight = |weight: f64| {
            let x: Vec<f64> = v.iter().flat_map(|t| Self::row(t, weight, own, height)).collect();
            Tilt { weight, beta: glm::fit(Link::Logit, &x, 3, &y, &base, &one, 1.0) }
        };
        let loss = |m: &Tilt| v.iter().map(|t| m.loss(t, own, height)).sum::<f64>();
        [1.0, 3.0, 6.0, 12.0, 25.0, 50.0].into_iter().map(try_weight).min_by(|a, b| loss(a).total_cmp(&loss(b))).unwrap()
    }
    /// Change in log odds for one man, leaving out the general drift from his position's average.
    pub fn shift(&self, t: &Trait, own: bool, height: bool) -> f64 {
        Self::row(t, self.weight, own, height).iter().zip(&self.beta).skip(1).map(|(a, b)| a * b).sum()
    }
    pub fn say(&self, t: &Trait, own: bool, height: bool) -> f64 {
        sigmoid(logit(t.base) + self.beta[0] + self.shift(t, own, height))
    }
    pub fn loss(&self, t: &Trait, own: bool, height: bool) -> f64 {
        let p = self.say(t, own, height);
        -if t.y { p } else { 1.0 - p }.ln()
    }
}

/* ---------- who takes them ---------- */

/// A player's Premier League matches so far, as running totals: (date, 90s, goals).
pub fn running(b: &Book) -> HashMap<u32, Vec<(i32, f64, f64)>> {
    let mut v: HashMap<u32, Vec<(i32, f64, f64)>> = HashMap::default();
    for s in b.club[0].values().flat_map(|c| &b.sheets[c]) {
        for q in s.squad.iter().filter(|q| q.minutes > 0.0) {
            v.entry(q.player).or_default().push((s.date, q.minutes as f64 / 90.0, q.goals as f64));
        }
    }
    for x in v.values_mut() {
        x.sort_by_key(|x| x.0);
        for i in 1..x.len() { x[i].1 += x[i - 1].1; x[i].2 += x[i - 1].2 }
    }
    v
}
/// Goals per 90 by position, all Premier League seasons on file.
pub const GOALS_PER_90: [f64; GROUPS] = [0.0005, 0.05, 0.03, 0.07, 0.19, 0.40, 0.04, 0.12, 0.40];
pub fn goal_rate(group: usize, nineties: f64, goals: f64) -> f64 {
    (goals + 8.0 * GOALS_PER_90[group]) / (nineties + 8.0)
}
/// Days after which an earlier penalty counts half.
pub const PEN_DAYS: f64 = 180.0;
/// Penalty features: his recent penalties, all his earlier ones, and his goals per 90.
pub fn pen_row(past: impl Iterator<Item = i32>, today: i32, rate: f64) -> [f64; 3] {
    let (recent, all) = past.fold((0.0, 0.0), |a, d| (a.0 + 0.5f64.powf((today - d) as f64 / PEN_DAYS), a.1 + 1.0));
    [(recent + 0.05f64).ln(), (all + 0.5f64).ln(), rate.ln()]
}
/// Every scored Premier League penalty, with the outfield men of that side on the pitch.
pub fn penalties(b: &Book, hits: &[Hit], people: &People) -> Vec<Pick<3>> {
    let run = running(b);
    let mut taken: HashMap<u32, Vec<i32>> = HashMap::default();
    let mut out = vec![];
    let mut i = 0;
    let pens: Vec<&Hit> = hits.iter().filter(|h| h.way as usize == PENALTY).collect();
    while i < pens.len() {
        let same: Vec<&&Hit> = pens[i..].iter().take_while(|h| h.date == pens[i].date).collect();
        for h in &same {
            let Some(sheet) = b.sheets.get(&h.club).and_then(|v| v.iter().find(|s| s.date == h.date)) else { continue };
            let t = h.minute as f32;
            let on: Vec<u32> = sheet.squad.iter().filter(|q| q.minutes > 0.0 && if q.started { q.minutes >= t.min(89.0) } else { q.minutes >= 90.0 - t }).map(|q| q.player).filter(|p| people.group(*p) > 0 || *p == h.player).collect();
            let Some(hit) = on.iter().position(|p| *p == h.player) else { continue };
            let x = on.iter().map(|p| {
                let v = run.get(p).map_or(&[][..], |v| &v[..v.partition_point(|x| x.0 < h.date)]);
                let last = v.last().copied().unwrap_or_default();
                pen_row(taken.get(p).into_iter().flatten().copied(), h.date, goal_rate(people.group(*p), last.1, last.2))
            }).collect();
            out.push(Pick { season: h.season, game: h.game, x, hit });
        }
        for h in &same { taken.entry(h.player).or_default().push(h.date) }
        i += same.len();
    }
    out
}

/// Set-piece features in the event data: crosses and shots per 90 in the first half of a
/// season, blended with the position's average, for whoever is on the pitch in the second.
pub const SET_PRIOR: f64 = 3.0;
#[derive(Clone, Copy, PartialEq)]
pub enum Taken { Corner, Direct, Helped }
pub fn set_pieces(games: &[Game], what: Taken) -> Vec<Pick<3>> {
    use crate::events::{Kind, NOBODY};
    let cut = games.len() / 2;
    let mut seen: HashMap<u32, (u8, [f64; 3])> = HashMap::default();
    let mut role = [[0.0; 3]; 4];
    let counts = |a: &crate::events::Act| [matches!(a.kind, Kind::Cross) || a.kind == Kind::SetPiece, a.kind == Kind::Shot].map(|b| b as u8 as f64);
    for g in &games[..cut] {
        for m in &g.men {
            let e = seen.entry(m.id).or_insert((m.role, [0.0; 3]));
            e.1[2] += m.minutes() as f64 / 90.0;
            role[m.role as usize][2] += m.minutes() as f64 / 90.0;
        }
        for a in g.acts.iter().filter(|a| a.who != NOBODY) {
            let (m, n) = (&g.men[a.who as usize], counts(a));
            for k in 0..2 { seen.get_mut(&m.id).unwrap().1[k] += n[k]; role[m.role as usize][k] += n[k] }
        }
    }
    let rate = |id: u32, r: u8, k: usize| { let u = role[r as usize][k] / role[r as usize][2]; let e = seen.get(&id).map_or([0.0; 3], |e| e.1); (e[k] + SET_PRIOR * u) / (e[2] + SET_PRIOR) };
    let mut out = vec![];
    for (i, g) in games.iter().enumerate().skip(cut) {
        for a in g.acts.iter().filter(|a| a.who != NOBODY && match what { Taken::Corner => a.mark == 1, Taken::Direct => a.mark == 3, Taken::Helped => a.assist && matches!(a.mark, 1 | 2) }) {
            let t = (a.sec / 60.0).min(45.0) + 45.0 * (a.period - 1) as f32;
            let men: Vec<usize> = (0..g.men.len()).filter(|k| { let m = &g.men[*k]; *k == a.who as usize || m.side == a.side && m.role > 0 && m.on <= t && t < m.off + 0.5 }).collect();
            let x = men.iter().map(|k| { let m = &g.men[*k]; [set_feature(rate(m.id, m.role, 0)), set_feature(rate(m.id, m.role, 1)), (role[m.role as usize][0] / role[m.role as usize][2] + 0.05).ln()] }).collect();
            out.push(Pick { season: 0, game: i as u32, x, hit: men.iter().position(|k| *k == a.who as usize).unwrap() });
        }
    }
    out
}
pub fn set_feature(per_90: f64) -> f64 {
    (per_90 + 0.1).ln()
}

/// Free kicks won: so many per foul of the other side, so many more (offside, handball), and
/// a normal spread for what the count of fouls leaves open.
#[derive(Clone, Copy, Debug)]
pub struct FreeKicks {
    pub per: f64,
    pub more: f64,
    pub spread: f64,
}
impl FreeKicks {
    /// Rows are (their fouls, free kicks).
    pub fn learn(v: &[[f64; 2]]) -> FreeKicks {
        let n = v.len() as f64;
        let m = [0, 1].map(|k| v.iter().map(|r| r[k]).sum::<f64>() / n);
        let per = v.iter().map(|r| (r[0] - m[0]) * (r[1] - m[1])).sum::<f64>() / v.iter().map(|r| (r[0] - m[0]).powi(2)).sum::<f64>();
        let more = m[1] - per * m[0];
        FreeKicks { per, more, spread: (v.iter().map(|r| (r[1] - per * r[0] - more).powi(2)).sum::<f64>() / n).sqrt() }
    }
    pub fn draw(&self, fouls: f64, r: &mut Rng) -> f64 {
        (self.per * fouls + self.more + self.spread * r.normal()).round().max(0.0)
    }
}
pub fn free_kick_rows(d: &Dataset, fouls: &HashMap<(u16, u16, u16), [f32; 2]>, g: &[Game], season: u16) -> Vec<[f64; 2]> {
    g.iter().filter_map(|g| Some((g, fouls.get(&(season, d.clubs.get(&g.names[0])?, d.clubs.get(&g.names[1])?))?))).flat_map(|(g, f)| [0usize, 1].map(|s| [f[1 - s] as f64, g.acts.iter().filter(|a| a.side as usize == s && matches!(a.mark, 2 | 3)).count() as f64])).collect()
}

/// A share that differs from match to match around `p`, as if `size` earlier shots spoke for it.
pub fn beta(p: f64, size: f64, r: &mut Rng) -> f64 {
    let (a, b) = (r.gamma_mean(p * size, p * size), r.gamma_mean((1.0 - p) * size, (1.0 - p) * size));
    a / (a + b).max(1e-300)
}
/// Best such size for (hits, tries) rows.
pub fn scatter(v: &[(f64, f64)]) -> f64 {
    let p = v.iter().map(|x| x.0).sum::<f64>() / v.iter().map(|x| x.1).sum::<f64>();
    let l = |s: f64| v.iter().map(|(y, n)| { let (a, b) = (p * s, (1.0 - p) * s); ln_gamma(y + a) + ln_gamma(n - y + b) - ln_gamma(n + s) + ln_gamma(s) - ln_gamma(a) - ln_gamma(b) }).sum::<f64>();
    [8.0, 12.0, 18.0, 25.0, 35.0, 50.0, 70.0, 100.0, 200.0, 1000.0].into_iter().max_by(|a, b| l(*a).total_cmp(&l(*b))).unwrap()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_table_keeps_its_rows_and_meets_its_columns() {
        let rows = [0.4, 0.3, 0.2, 1e-7];
        let mut m = [[0.7, 0.2, 0.1], [0.5, 0.1, 0.9], [0.9, 0.05, 1e-6], [0.3, 0.3, 1e-3]];
        share_table(&mut m, &rows, [0.8, 0.1, 0.1]);
        for (r, t) in m.iter().zip(rows) {
            assert!((r.iter().sum::<f64>() / t - 1.0).abs() < 1e-9 && r.iter().all(|x| *x > 0.0));
        }
        let all: f64 = rows.iter().sum();
        for (k, c) in [0.8, 0.1, 0.1].into_iter().enumerate() {
            assert!((m.iter().map(|r| r[k]).sum::<f64>() - c * all).abs() < 1e-5, "{m:?}");
        }
    }
    #[test]
    fn choices_recover_known_weights() {
        let mut r = Rng::new(4);
        let v: Vec<Pick<3>> = (0..6000).map(|_| {
            let x: Vec<[f64; 3]> = (0..8).map(|_| [r.normal(), r.normal(), r.normal()]).collect();
            let hit = r.pick(&odds(&x, &[0.8, -0.4, 0.0]));
            Pick { season: 0, game: 0, x, hit }
        }).collect();
        let b = choose(&v.iter().collect::<Vec<_>>(), [true; 3], 0.0);
        assert!((b[0] - 0.8).abs() < 0.05 && (b[1] + 0.4).abs() < 0.05 && b[2].abs() < 0.05, "{b:?}");
    }
    /// Drawn Premier League shots against the recorded ones: where they come from and how good the chances
    /// are. Each share is held against the seasons it was learned from. Headers come from all eight seasons on
    /// file (`Usual`, `miss_head`), so all eight are their yardstick; places come from the seasons since
    /// 2019/20, because shots from outside became rarer. Before 3.1 headers were held against 2019/20 and
    /// 2020/21 alone, two seasons with more headed misses (0.446) than the eight together (0.399): a drawn match
    /// that did exactly what the model says could fail. The room is unchanged. Reads the published timelines,
    /// or those named in TIMELINES.
    #[test]
    fn exported_shots_come_from_where_real_ones_do() {
        let t = Table::read("shots-1421/shots_dataset_cleaned.csv");
        let outside = |x: f64, y: f64| x < 88.5 || (y - 34.0).abs() > 20.16;
        // [goal][way]: shots, from outside, headed, xG. Way 5 is all of them.
        let (mut real, mut eight) = ([[[0.0; 4]; 6]; 2], [[[0.0; 4]; 6]; 2]);
        let add = |m: &mut [[[f64; 4]; 6]; 2], goal: bool, way: usize, far: bool, head: bool, xg: f64| for k in [way, 5] {
            let e = &mut m[goal as usize][k];
            e[0] += 1.0; e[1] += far as u8 as f64; e[2] += head as u8 as f64; e[3] += xg;
        };
        for r in t.rows.iter().filter(|r| t.s(r, "lega") == "Premier League") {
            let way = match t.s(r, "situation") { "FromCorner" => CORNER, "SetPiece" => CROSS, "DirectFreekick" => DIRECT, "Penalty" => PENALTY, _ => OPEN };
            let put = |m: &mut _| add(m, t.s(r, "result") == "1", way, outside(t.n(r, "X").unwrap() * 105.0, t.n(r, "Y").unwrap() * 68.0), t.s(r, "shotType") == "Head", t.n(r, "xG Understat").unwrap());
            put(&mut eight);
            if t.n(r, "season").unwrap() >= 2019.0 { put(&mut real) }
        }
        let file = std::env::var("TIMELINES").unwrap_or("../data/forecast/v3.1/timelines.json".into());
        let read = |p: &str| -> Vec<serde_json::Value> { serde_json::from_slice(&std::fs::read(p).unwrap()).unwrap() };
        let league: std::collections::HashSet<String> = read(&file.replace("timelines.json", "fixtures.json")).iter().filter(|f| f["competition"] == "Premier League").map(|f| f["id"].as_str().unwrap().to_string()).collect();
        let mut drawn = [[[0.0; 4]; 6]; 2];
        for l in read(&file).iter().filter(|l| league.contains(l["fixture_id"].as_str().unwrap())) {
            for e in l["events"].as_array().unwrap().iter().filter(|e| (e["type"] == "goal" || e["type"] == "shot") && e["own_goal"] != true) {
                let way = ORIGINS.iter().position(|o| e["origin"] == *o).unwrap_or(OPEN);
                add(&mut drawn, e["type"] == "goal", way, outside(e["x"].as_f64().unwrap(), e["y"].as_f64().unwrap()), e["contact"] == "header", e["xg"].as_f64().unwrap());
            }
        }
        let mut wrong = vec![];
        for goal in 0..2 {
            for way in 0..6 {
                let d = drawn[goal][way];
                if d[0] < 30.0 { continue }
                for (r, k, name, tolerance) in [(real[goal][way], 1, "from outside", 0.03), (eight[goal][way], 2, "headed", 0.03)] {
                    let (p, q) = (r[k] / r[0], d[k] / d[0]);
                    // Room for chance in the drawn sample comes on top: three standard errors.
                    let room = tolerance + 3.0 * (p * (1.0 - p) / d[0]).sqrt();
                    println!("{} {:<18} {name:<13} real {p:.4} drawn {q:.4} room {room:.4}", ["shot", "goal"][goal], ORIGINS.get(way).unwrap_or(&"all"));
                    if (p - q).abs() > room { wrong.push(format!("{} {way} {name}", ["shot", "goal"][goal])) }
                }
            }
        }
        // The value of a drawn shot is the chance it was a goal, so values and goals add up to the same.
        let (value, goals) = (drawn[0][5][3] + drawn[1][5][3], drawn[1][5][0]);
        println!("shot values {value:.0}, goals {goals}");
        if (value - goals).abs() > 3.0 * goals.sqrt() { wrong.push("shot values and goals".into()) }
        assert!(wrong.is_empty(), "{wrong:?}");
    }
    #[test]
    fn goal_descriptions_are_read() {
        assert_eq!(describe(", Header, 3. Goal of the Season Assist: , Corner, 1. Assist of the Season"), Some((CORNER as u8, Some(HEAD), false)));
        assert_eq!(describe(", Penalty, 5. Goal of the Season Assist: , Penalty: Fouled player"), Some((PENALTY as u8, None, false)));
        assert_eq!(describe(", Direct free kick, 1. Goal of the Season"), Some((DIRECT as u8, None, false)));
        assert_eq!(describe(", Own-goal"), None);
    }
}
