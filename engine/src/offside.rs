// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! Offsides per side and per player, on top of the frozen goal model: nothing here can move a goal.
//! Learned from the two seasons whose event records name the man caught (Premier League 2015/16 and
//! 2017/18) and set to this season's level and players by this season's offside counts.
use crate::backtest::{Said, Slate};
use crate::data::{Dataset, PL, raw};
use crate::data::Table;
use crate::events::Game;
use crate::glm::{self, Link};
use crate::history::cached;
use crate::matchstats::log_nb;
use crate::lab::grouped;
use crate::roster::same;
use crate::util::{HashMap, Rng, mean};
use crate::world::World;
use serde_json::Value;

/// One man caught: match, side, place in the match's list of men, minute, and where, in metres.
#[derive(Clone, Copy, Debug)]
pub struct Caught { pub game: usize, pub side: usize, pub man: Option<usize>, pub t: f64, pub x: f64, pub y: f64 }

/// Offsides of one source (0 Wyscout, 1 StatsBomb) in the order of `games`.
pub fn caught(games: &[Game], source: usize) -> Vec<Caught> {
    let t = cached("offsides.csv", |w| {
        writeln!(w, "source,home,away,team,player,period,second,x,y").unwrap();
        let int = |v: &Value| v.as_u64().or_else(|| v.as_str().and_then(|s| s.parse().ok())).unwrap_or(0);
        let read = |f: &str| -> Value { serde_json::from_slice(&std::fs::read(raw(f)).unwrap()).unwrap() };
        let teams: HashMap<u64, [u64; 2]> = read("wyscout-1718/matches_England.json").as_array().unwrap().iter().map(|m| {
            let mut t = [0; 2];
            for s in m["teamsData"].as_object().unwrap().values() { t[(s["side"] == "away") as usize] = int(&s["teamId"]) }
            (int(&m["wyId"]), t)
        }).collect();
        for e in read("wyscout-1718/events_England.json").as_array().unwrap().iter().filter(|e| e["eventName"] == "Offside") {
            let t = teams[&int(&e["matchId"])];
            let p = &e["positions"][0];
            writeln!(w, "0,{},{},{},{},{},{},{},{}", t[0], t[1], int(&e["teamId"]), int(&e["playerId"]), e["matchPeriod"].as_str().unwrap().trim_end_matches('H'), e["eventSec"], p["x"].as_f64().unwrap() * 1.05, p["y"].as_f64().unwrap() * 0.68).unwrap();
        }
        for m in read("statsbomb/matches-27.json").as_array().unwrap() {
            let t = [int(&m["home_team"]["home_team_id"]), int(&m["away_team"]["away_team_id"])];
            for e in crate::events::gz(raw(&format!("statsbomb/events/{}.json.gz", m["match_id"]))).as_array().unwrap() {
                // The passer is recorded, with the man he meant to reach; a few come from a shot or a clearance.
                let (who, at) = if e["type"]["name"] == "Offside" { (&e["player"]["id"], &e["location"]) } else if e["pass"]["outcome"]["name"] == "Pass Offside" { (&e["pass"]["recipient"]["id"], &e["pass"]["end_location"]) } else { continue };
                let sec = e["minute"].as_f64().unwrap() * 60.0 + e["second"].as_f64().unwrap() - if e["period"] == 2 { 2700.0 } else { 0.0 };
                writeln!(w, "1,{},{},{},{},{},{sec},{},{}", t[0], t[1], int(&e["team"]["id"]), int(who), e["period"], at[0].as_f64().unwrap() / 120.0 * 105.0, at[1].as_f64().unwrap() / 80.0 * 68.0).unwrap();
            }
        }
    });
    let at: HashMap<[u32; 2], usize> = games.iter().enumerate().map(|(i, g)| (g.teams, i)).collect();
    t.rows.iter().filter(|r| t.n(r, "source") == Some(source as f64)).filter_map(|r| {
        let n = |k: &str| t.n(r, k).unwrap();
        let game = *at.get(&[n("home") as u32, n("away") as u32])?;
        let g = &games[game];
        let half = n("period") as usize;
        if half > 2 { return None }
        Some(Caught { game, side: (n("team") as u32 == g.teams[1]) as usize, man: g.men.iter().position(|m| m.id == n("player") as u32), t: (n("second") / 60.0).min(44.95) + 45.0 * (half - 1) as f64, x: n("x"), y: n("y") })
    }).collect()
}

/// One side of one match: its count and what was expected before kick-off.
struct Side { game: usize, club: u32, other: u32, y: f64, x: [f64; 3], first: bool }
pub type Before = HashMap<(u16, u16, u16), [f64; 2]>;
fn sides(d: &Dataset, games: &[Game], c: &[Caught], season: u16, before: &Before) -> Vec<Side> {
    let mut n = vec![[0.0; 2]; games.len()];
    for k in c { n[k.game][k.side] += 1.0 }
    games.iter().enumerate().flat_map(|(i, g)| {
        let r = before[&(season, d.clubs.get(&g.names[0]).unwrap(), d.clubs.get(&g.names[1]).unwrap())];
        [0, 1].map(|k| Side { game: i, club: g.teams[k], other: g.teams[1 - k], y: n[i][k], x: [r[k], r[1 - k], (k == 0) as u8 as f64], first: i < games.len() / 2 })
    }).collect()
}
/// Weights of the match (own rate, opponent's rate, home), around their averages, and the scatter.
#[derive(Clone, Copy, Debug)]
pub struct Shape { pub b: [f64; 3], pub centre: [f64; 3], pub size: f64 }
impl Shape {
    fn learn(v: &[&Side]) -> Shape {
        let centre = [0, 1, 2].map(|k| mean(&v.iter().map(|r| r.x[k]).collect::<Vec<_>>()));
        let x: Vec<f64> = v.iter().flat_map(|r| [1.0, r.x[0] - centre[0], r.x[1] - centre[1], r.x[2] - centre[2]]).collect();
        let y: Vec<f64> = v.iter().map(|r| r.y).collect();
        let f = glm::fit(Link::Log, &x, 4, &y, &vec![0.0; y.len()], &vec![1.0; y.len()], 1.0);
        let mu: Vec<f64> = x.chunks(4).map(|x| x.iter().zip(&f).map(|(a, b)| a * b).sum::<f64>().exp()).collect();
        let size = [1.5f64, 2.5, 4.0, 6.0, 9.0, 13.0, 20.0, 35.0, 60.0, 400.0].into_iter().map(|s| (y.iter().zip(&mu).map(|(y, m)| log_nb(*y, *m, s)).sum::<f64>(), s)).max_by(|a, b| a.0.total_cmp(&b.0)).unwrap().1;
        Shape { b: [f[1], f[2], f[3]], centre, size }
    }
    pub fn factor(&self, x: [f64; 3]) -> f64 {
        (0..3).map(|k| self.b[k] * (x[k] - self.centre[k])).sum::<f64>().exp()
    }
}

/// How much of a man's own record is believed: nineties of the position's average added to it.
const TRY: [f64; 6] = [2.0, 4.0, 8.0, 16.0, 32.0, 64.0];
/// How many average matches are added to a club's own record.
const CLUB_TRY: [f64; 6] = [4.0, 8.0, 16.0, 32.0, 64.0, 1e9];

pub fn show(name: &str, versions: &[&str], rows: &[(u32, Vec<f64>)]) {
    let n = rows.len() as f64;
    println!("{name} (n {})", rows.len());
    for (k, v) in versions.iter().enumerate() {
        let gap = |j: usize| { let (d, se) = grouped(rows.iter().map(|r| (r.0, r.1[k] - r.1[j]))); format!("{d:+.4} [{:+.4}, {:+.4}]", d - 1.96 * se, d + 1.96 * se) };
        println!("   {v:<44} loss {:.4}{}{}", rows.iter().map(|r| r.1[k]).sum::<f64>() / n, if k > 0 { format!("  v first {}", gap(0)) } else { String::new() }, if k > 1 { format!("  v line above {}", gap(k - 1)) } else { String::new() });
    }
}

/// Rates per 90 by man, from the matches before `cut`.
fn records(games: &[Game], c: &[Caught], cut: usize) -> (HashMap<u32, [f64; 2]>, [f64; 4]) {
    let mut own: HashMap<u32, [f64; 2]> = HashMap::default();
    let mut role = [[0.0; 2]; 4];
    for m in games[..cut].iter().flat_map(|g| &g.men) {
        let t = m.minutes() as f64 / 90.0;
        own.entry(m.id).or_default()[1] += t;
        role[m.role as usize][1] += t;
    }
    for k in c.iter().filter(|k| k.game < cut) {
        let Some(i) = k.man else { continue };
        let m = &games[k.game].men[i];
        own.entry(m.id).or_default()[0] += 1.0;
        role[m.role as usize][0] += 1.0;
    }
    (own, role.map(|r| (r[0] + 0.05) / (r[1] + 10.0)))
}

/// Loss on which man was caught in the second half of a season, from records of the first.
fn whom(games: &[Game], c: &[Caught], pull: Option<f64>) -> Vec<(u32, f64)> {
    let cut = games.len() / 2;
    let (own, role) = records(games, c, cut);
    c.iter().filter(|x| x.game >= cut).filter_map(|x| {
        let i = x.man?;
        let g = &games[x.game];
        let there = |m: &crate::events::Man| m.side as usize == x.side && m.on as f64 <= x.t + 1.0 && x.t - 1.0 <= m.off as f64;
        let rate = |m: &crate::events::Man| match pull { None => (m.role > 0) as u8 as f64 + 1e-3, Some(p) => { let r = own.get(&m.id).copied().unwrap_or_default(); (r[0] + p * role[m.role as usize]) / (r[1] + p) } };
        there(&g.men[i]).then(|| (x.game as u32, -(rate(&g.men[i]) / g.men.iter().filter(|m| there(m)).map(rate).sum::<f64>()).ln()))
    }).collect()
}

pub fn audit(d: &Dataset, wyscout: &[Game], statsbomb: &[Game], s: &[Slate], said: &[Said]) {
    let list = [(statsbomb, caught(statsbomb, 1), 2015u16), (wyscout, caught(wyscout, 0), 2017)];
    let before: Before = s.iter().zip(said).filter(|(x, _)| x.f.comp == PL).map(|(x, y)| ((x.f.season, x.f.home, x.f.away), y.rates)).collect();
    let rows = [0, 1].map(|k| sides(d, list[k].0, &list[k].1, list[k].2, &before));
    for k in 0..2 {
        let named = list[k].1.iter().filter(|c| c.man.is_some()).count();
        println!("{}: {} matches, {} offsides, {:.3} per side, man named in {named}", list[k].2, list[k].0.len(), list[k].1.len(), rows[k].iter().map(|r| r.y).sum::<f64>() / rows[k].len() as f64);
    }
    println!("second half of each season, learned from its first half and from the other season");

    /* ---- the side's count ---- */
    let expect = |v: &[Side], r: &Side, shape: &Shape, level: f64, club: f64, other: f64, upto: usize| {
        let of = |f: &dyn Fn(&&Side) -> bool, pull: f64| {
            let (y, m) = v.iter().filter(|x| x.game < upto && f(x)).fold((0.0, 0.0), |a, x| (a.0 + x.y, a.1 + level * shape.factor(x.x)));
            (y + pull * level) / (m + pull * level)
        };
        level * shape.factor(r.x) * of(&|x| x.club == r.club, club) * of(&|x| x.other == r.other, other)
    };
    let shapes = [0, 1].map(|k| Shape::learn(&rows[k].iter().collect::<Vec<_>>()));
    println!("weights: {shapes:.3?}");
    let level = |k: usize| { let v: Vec<f64> = rows[k].iter().filter(|r| r.first).map(|r| r.y).collect(); mean(&v) };
    let loss = |k: usize, sh: &Shape, club: f64, other: f64| -> f64 { let l = level(k); mean(&rows[k].iter().filter(|r| !r.first).map(|r| -log_nb(r.y, expect(&rows[k], r, sh, l, club, other, r.game), sh.size)).collect::<Vec<_>>()) };
    let (mut out, mut inside, mut all) = (vec![], 0.0, 0.0);
    for k in 0..2 {
        let (sh, l) = (shapes[1 - k], level(k));
        let best = |f: &dyn Fn(f64) -> f64| CLUB_TRY.into_iter().min_by(|a, b| f(*a).total_cmp(&f(*b))).unwrap();
        // Chosen on the other season only.
        let club = best(&|c| loss(1 - k, &shapes[k], c, 1e9));
        let other = best(&|c| loss(1 - k, &shapes[k], club, c));
        println!("   {}: own record against {club} average matches, opponent's against {other}", list[k].2);
        for r in rows[k].iter().filter(|r| !r.first) {
            let m = |c: f64, o: f64| expect(&rows[k], r, &sh, l, c, o, r.game);
            let nb = |m: f64| -log_nb(r.y, m, sh.size);
            out.push(((k * 1000 + r.game) as u32, vec![nb(l), nb(m(1e9, 1e9)), nb(m(club, 1e9)), nb(m(club, other))]));
            let (q, mut run) = (m(club, 1e9), 0.0);
            let (mut lo, mut hi) = (None, None);
            for y in 0..60 {
                run += log_nb(y as f64, q, sh.size).exp();
                if lo.is_none() && run >= 0.05 { lo = Some(y) }
                if hi.is_none() && run >= 0.95 { hi = Some(y) }
            }
            inside += (r.y >= lo.unwrap() as f64 && r.y <= hi.unwrap() as f64) as u8 as f64;
            all += 1.0;
        }
    }
    show("Offsides of a side", &["season average", "expected goals and home", "the club's own record", "the opponent's record"], &out);
    println!("   range stated at 90% held {:.1}%", 100.0 * inside / all);

    /* ---- the man ---- */
    let pick = |k: usize, pull: Option<f64>| -> Vec<(u32, f64)> { whom(list[k].0, &list[k].1, pull).into_iter().map(|x| (x.0 + k as u32 * 1000, x.1)).collect() };
    let mut out = vec![];
    for k in 0..2 {
        let score = |p: f64| mean(&pick(1 - k, Some(p)).iter().map(|x| x.1).collect::<Vec<_>>());
        let best = TRY.into_iter().min_by(|a, b| score(*a).total_cmp(&score(*b))).unwrap();
        println!("   {}: a man's record against {best} average nineties", list[k].2);
        let (a, b, c) = (pick(k, None), pick(k, Some(1e9)), pick(k, Some(best)));
        out.extend(a.iter().zip(&b).zip(&c).map(|((a, b), c)| (a.0, vec![a.1, b.1, c.1])));
    }
    show("Which man is caught", &["any outfield player alike", "his position", "his own record"], &out);

    /* ---- a man's count in a match ---- */
    let (mut inside, mut all, mut zero, mut said_zero) = (0.0, 0.0, 0.0, 0.0);
    for k in 0..2 {
        let (games, c, _) = &list[k];
        let cut = games.len() / 2;
        let (own, role) = records(games, c, cut);
        for (i, g) in games.iter().enumerate().skip(cut) {
            for (j, m) in g.men.iter().enumerate().filter(|x| x.1.role > 0 && x.1.minutes() > 0.0) {
                let y = c.iter().filter(|x| x.game == i && x.man == Some(j)).count() as f64;
                let r = own.get(&m.id).copied().unwrap_or_default();
                let mu = (r[0] + 8.0 * role[m.role as usize]) / (r[1] + 8.0) * m.minutes() as f64 / 90.0;
                let p = |n: usize| (0..=n).map(|n| log_nb(n as f64, mu, 4.0).exp()).sum::<f64>();
                let q = |a: f64| (0..30).find(|n| p(*n) >= a).unwrap() as f64;
                inside += (y >= q(0.05) && y <= q(0.95)) as u8 as f64;
                zero += (y == 0.0) as u8 as f64;
                said_zero += p(0);
                all += 1.0;
            }
        }
    }
    println!("A man's count: 90% range held {:.1}% of {all} (whole numbers make it wider than asked); none at all said {:.1}%, happened {:.1}%", 100.0 * inside / all, 100.0 * said_zero / all, 100.0 * zero / all);
}

/* ---------- this season ---------- */

/// Decisions changed by the video assistant in the Premier League. 2024/25 by kind (ESPN), and
/// the season totals from 2022/23 to 2025/26 (BBC); the kinds are set to the average total.
/// No club gets a rate of its own: a club sees about ten a season, far too few to tell.
/// One of the 108 was a penalty to be taken again; it is left out.
const TOTALS: [f64; 4] = [116.0, 110.0, 108.0, 105.0];
const STRUCK_OFF: f64 = 47.0;
/// Offside, handball, foul, ball out of play.
pub const WHY: [(&str, f64); 4] = [("offside", 34.0), ("handball", 7.0), ("foul", 4.0), ("ball out of play", 3.0)];
const GIVEN: f64 = 12.0;
const PENALTIES: f64 = 25.0;
const TAKEN_BACK: f64 = 11.0;
const REDS: f64 = 11.0;
const RED_BACK: f64 = 1.0;
/// Per match, at the four-season level.
fn per_match(n: f64) -> f64 {
    n / 380.0 * mean(&TOTALS) / 108.0
}
/// The real frequencies per match, by name, for the check against the timelines.
pub fn real() -> [(&'static str, f64); 6] {
    [("goal struck off", per_match(STRUCK_OFF)), ("goal given", per_match(GIVEN)), ("penalty given", per_match(PENALTIES)), ("penalty taken back", per_match(TAKEN_BACK)), ("red card given", per_match(REDS)), ("red card taken back", per_match(RED_BACK))]
}

pub struct Calls {
    shape: Shape,
    /// Offsides per side and match this season.
    pub level: f64,
    lift: f64,
    /// Per player: offsides per 90 minutes, own record blended with his position's.
    pub rate: Vec<f64>,
    /// Real minutes and places.
    spots: Vec<[f64; 3]>,
    /// Expected goals per side over the Premier League matches to come.
    usual: f64,
    /// Chance that a goal, a penalty or a straight red in a timeline came from the video assistant.
    pub from_video: [f64; 3],
}
impl Calls {
    pub fn learn(w: &World, wyscout: &[Game], statsbomb: &[Game], ahead: &[([f64; 2], [f64; 2])]) -> Calls {
        let list = [(statsbomb, caught(statsbomb, 1), 2015u16), (wyscout, caught(wyscout, 0), 2017)];
        let rows: Vec<Side> = list.iter().flat_map(|l| sides(&w.d, l.0, &l.1, l.2, &w.before)).collect();
        // The pull toward the position that did best on the second halves of both seasons.
        let pull = TRY.into_iter().min_by(|a, b| { let f = |p: f64| list.iter().map(|l| whom(l.0, &l.1, Some(p)).iter().map(|x| x.1).sum::<f64>()).sum::<f64>(); f(*a).total_cmp(&f(*b)) }).unwrap();
        let t = Table::read("fbref-2627/players_data-2026_2027.csv");
        let men = &w.roster.players;
        let mut own = vec![0.0; men.len()];
        let mut lost = 0.0;
        let stop = crate::stop::Stop::load(&w.d, w.today);
        for r in t.rows.iter().filter(|r| t.s(r, "Comp").contains("Premier League")) {
            let Some(n) = t.n(r, "Off").filter(|n| *n > 0.0) else { continue };
            // Only what came before the last result on file.
            let n = n * w.d.clubs.get(t.s(r, "Squad")).map_or(1.0, |c| stop.part(c, t.s(r, "Player"), t.n(r, "Min").unwrap_or(0.0)));
            let mates: Vec<(usize, &str)> = w.d.clubs.get(t.s(r, "Squad")).and_then(|c| w.roster.by_club.get(&c)).map_or(vec![], |v| v.iter().map(|i| (*i, men[*i].name.as_str())).collect());
            match same(t.s(r, "Player"), &mates, |x| x.1) { Some(x) => own[x.0] = n, None => lost += n }
        }
        let played = w.d.as_of(w.today).matches().iter().filter(|m| m.f.season == 2026 && m.f.comp == PL).count() as f64;
        let all: f64 = own.iter().sum::<f64>() + lost;
        let role: Vec<f64> = (0..4).map(|k| { let (a, b) = men.iter().zip(&own).filter(|(p, _)| p.comp == PL && p.role == k).fold((0.0, 0.0), |a, (p, n)| (a.0 + n, a.1 + p.nineties)); (a + 0.05) / (b + 10.0) }).collect();
        println!("offsides this season: {all} in {played} matches, {:.2} per side; {lost} belong to men not found; per 90 by position {role:.3?}", all / played / 2.0);
        let shape = Shape::learn(&rows.iter().collect::<Vec<_>>());
        // Rates are higher now than in the two seasons learned from; this season's count already holds that.
        let lift = mean(&ahead.iter().flat_map(|(_, l)| [shape.factor([l[0], l[1], 1.0]), shape.factor([l[1], l[0], 0.0])]).collect::<Vec<_>>());
        println!("shape {shape:.3?}, matches ahead {lift:.3} times the old seasons, pull {pull}");
        Calls {
            level: all / played / 2.0, lift, shape, usual: mean(&ahead.iter().flat_map(|x| x.0).collect::<Vec<_>>()), from_video: [0.0; 3],
            rate: men.iter().zip(&own).map(|(p, n)| { let t = if p.comp == PL { p.nineties } else { 0.0 }; (n + pull * role[p.role as usize]) / (t + pull) }).collect(),
            spots: list.iter().flat_map(|l| &l.1).filter(|c| c.x > 53.0 && c.x < 104.0).map(|c| [c.t, c.x, c.y]).collect(),
        }
    }
    /// Offsides of a side with these log scoring rates (own, opponent's) in one match.
    pub fn draw(&self, rates: [f64; 2], home: bool, r: &mut Rng) -> u32 {
        let l = r.gamma_mean(self.shape.size, self.level / self.lift * self.shape.factor([rates[0], rates[1], home as u8 as f64]));
        r.poisson(l)
    }
    pub fn spot(&self, r: &mut Rng) -> [f64; 3] {
        self.spots[r.below(self.spots.len())]
    }
    /// Goals of a side struck off by the video assistant, per match: more for a side that scores more.
    pub fn struck_off(&self, goals: f64) -> f64 {
        per_match(STRUCK_OFF) / 2.0 * goals / self.usual
    }
    /// Penalties and red cards of a side taken back, per match.
    pub fn taken_back(&self) -> [f64; 2] {
        [per_match(TAKEN_BACK) / 2.0, per_match(RED_BACK) / 2.0]
    }
    /// Changes in favour of a side, per match, given the goals expected of both.
    pub fn in_favour(&self, goals: [f64; 2]) -> f64 {
        self.struck_off(goals[1]) + (per_match(GIVEN) + per_match(PENALTIES)) / 2.0 * goals[0] / self.usual + self.taken_back()[0] + per_match(REDS) / 2.0 + self.taken_back()[1]
    }
    /// Sets the chances so that goals, penalties and straight reds of the timelines, seen this often
    /// per match, come from the video assistant as often as real ones.
    pub fn set(&mut self, seen: [f64; 3]) {
        self.from_video = [per_match(GIVEN) / seen[0], per_match(PENALTIES) / seen[1], per_match(REDS) / seen[2]];
        assert!(self.from_video.iter().all(|x| *x > 0.0 && *x < 1.0));
    }
}
