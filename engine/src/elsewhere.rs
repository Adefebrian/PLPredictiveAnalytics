// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! The named eleven judged where no model here has ever looked: nine leagues that were not used before.
//! What corrects the goals is learned on the five known leagues only. Rules, written before the first
//! run: docs/model/candidates.md, round five.
use crate::data::{Dataset, PL, Table, root};
use crate::facts::{Book, Seen, Sheet};
use crate::lab::{Lab, Land, Tried, grouped, lands, p_value};
use crate::layers::{self, Rates};
use crate::nodes::{Game, Graph, Man, Side};
use crate::tape::{self, Goal};
use crate::util::{HashMap, Rng, day};
use rayon::prelude::*;

pub const NINE: [(&str, &str); 9] = [("TR1", "Turkey"), ("NL1", "Netherlands"), ("PO1", "Portugal"), ("BE1", "Belgium"), ("RU1", "Russia"), ("GR1", "Greece"), ("SC1", "Scotland"), ("UKR1", "Ukraine"), ("DK1", "Denmark")];
/// First season judged, as when the candidates were found.
pub const FROM: u16 = 2014;
const APART: f64 = 0.06;

/// What is known of a man: every match one by one, or for the season under way only his totals, or his totals
/// and his market value as it stood before the season.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Known { Matches, Totals, Summer }
/// The day before a season from which on nothing but totals is known.
pub fn summer(season: u16) -> i32 { day(&format!("{season}-07-01")).unwrap() }

/// Position and birthday by Transfermarkt number.
pub struct Papers { pub role: HashMap<u32, u8>, pub born: HashMap<u32, i32> }
impl Papers {
    pub fn load() -> Papers {
        let t = Table::read("transfermarkt/players.csv");
        let id = |r: &csv::StringRecord| t.s(r, "player_id").parse::<u32>().unwrap();
        Papers {
            role: t.rows.iter().map(|r| (id(r), match t.s(r, "position") { "Goalkeeper" => 0, "Defender" => 1, "Midfield" => 2, _ => 3 })).collect(),
            born: t.rows.iter().filter_map(|r| Some((id(r), day(t.s(r, "date_of_birth").get(..10)?)?))).collect(),
        }
    }
}

/// The nine leagues as files in the shape the engine reads, clubs named by their number.
fn write_files() {
    let t = Table::read_if("transfermarkt/games.csv", |c, r| NINE.iter().any(|n| n.0 == &r[c["competition_id"]]));
    let mut files: std::collections::BTreeMap<(&str, u16), Vec<String>> = Default::default();
    for r in &t.rows {
        let code = NINE.iter().find(|n| n.0 == t.s(r, "competition_id")).unwrap().0;
        let (Some(h), Some(a)) = (t.n(r, "home_club_goals"), t.n(r, "away_club_goals")) else { continue };
        files.entry((code, t.n(r, "season").unwrap() as u16)).or_default().push(format!("{},{},{},{h},{a},,,,,,,,,,,,,,", t.s(r, "date"), t.s(r, "home_club_id"), t.s(r, "away_club_id")));
    }
    for ((code, y), v) in files {
        let dir = root().join(format!("data/processed/elsewhere/{code}"));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join(format!("season-{:02}{:02}.csv", y % 100, (y + 1) % 100)), format!("Date,HomeTeam,AwayTeam,FTHG,FTAG,HTHG,HTAG,HS,AS,HST,AST,HC,AC,HF,AF,HY,AY,HR,AR\n{}\n", v.join("\n"))).unwrap();
    }
}

/// The known countries first, in their old order, then the nine. The trees call the Championship number nine, so no league stands there.
pub fn wide() -> (Lab, Vec<usize>) {
    write_files();
    let mut l = lands(Dataset::load().without_exam());
    let mut at = vec![];
    for (code, name) in NINE {
        if l.len() == 9 { let d = Dataset::single("none", 1..=0); l.push(Land { name: "nobody", d, slate: vec![] }) }
        let d = Dataset::single(&format!("../processed/elsewhere/{code}"), 2012..=2025);
        let slate = crate::backtest::slate(&d, 0);
        at.push(l.len());
        l.push(Land { name, d, slate });
    }
    (Lab::of(l, 2025), at)
}

/// Line-ups of the nine leagues added to the book of the known ones.
pub fn book(lab: &Lab, at: &[usize]) -> Book {
    let mut b = lab.book();
    let codes: Vec<&str> = NINE.iter().map(|n| n.0).collect();
    let g = Table::read_if("transfermarkt/games.csv", |c, r| codes.contains(&&r[c["competition_id"]]));
    let mut place: HashMap<(u32, u32), usize> = HashMap::default();
    let mut rows: Vec<_> = g.rows.iter().filter_map(|r| Some((day(g.s(r, "date"))?, r))).collect();
    rows.sort_by_key(|x| x.0);
    let mut new: HashMap<u32, Vec<Sheet>> = HashMap::default();
    for (date, r) in rows {
        let id = |k: &str| g.s(r, k).parse::<u32>().unwrap();
        for (c, k) in [(id("home_club_id"), "home_club_manager_name"), (id("away_club_id"), "away_club_manager_name")] {
            let v = new.entry(c).or_default();
            place.insert((id("game_id"), c), v.len());
            v.push(Sheet { date, season: g.s(r, "season").parse().unwrap(), squad: vec![], manager: g.s(r, k).to_string() });
        }
    }
    let t = Table::read_if("transfermarkt/game_lineups.csv", |c, r| place.contains_key(&(r[c["game_id"]].parse().unwrap_or(0), r[c["club_id"]].parse().unwrap_or(0))));
    for r in &t.rows {
        let n = |k: &str| t.s(r, k).parse::<u32>().unwrap_or(0);
        let s = &mut new.get_mut(&n("club_id")).unwrap()[place[&(n("game_id"), n("club_id"))]].squad;
        if !s.iter().any(|q| q.player == n("player_id")) { s.push(Seen { player: n("player_id"), started: t.s(r, "type") == "starting_lineup", ..Default::default() }) }
    }
    let t = Table::read_if("transfermarkt/appearances.csv", |c, r| codes.contains(&&r[c["competition_id"]]));
    for r in &t.rows {
        let n = |k: &str| t.s(r, k).parse::<u32>().unwrap_or(0);
        let Some(i) = place.get(&(n("game_id"), n("player_club_id"))) else { continue };
        let s = &mut new.get_mut(&n("player_club_id")).unwrap()[*i].squad;
        let k = s.iter().position(|q| q.player == n("player_id")).unwrap_or_else(|| { s.push(Seen { player: n("player_id"), ..Default::default() }); s.len() - 1 });
        (s[k].minutes, s[k].yellow, s[k].red, s[k].goals, s[k].assists) = (n("minutes_played") as f32, n("yellow_cards") as u8, n("red_cards") as u8, n("goals") as u8, n("assists") as u8);
    }
    b.sheets.extend(new);
    b.club.resize(lab.lands.len(), HashMap::default());
    for l in at {
        b.club[*l] = lab.lands[*l].slate.iter().flat_map(|s| [s.f.home, s.f.away]).map(|c| (c, lab.lands[*l].d.clubs.name(c).parse().unwrap())).collect();
    }
    b
}

/// Squad value against the league's average and what is left to play for: the two facts the released
/// model uses, for leagues of any size.
pub fn two_facts(lab: &Lab, b: &Book, from: usize) -> Vec<[[f64; 12]; 2]> {
    let mut points: HashMap<(usize, u16, u16), (i32, usize)> = HashMap::default();
    let mut clubs: HashMap<(usize, u16), Vec<u16>> = HashMap::default();
    for (l, land) in lab.lands.iter().enumerate() { for s in &land.slate { for c in [s.f.home, s.f.away] { let v = clubs.entry((l, s.f.season)).or_default(); if !v.contains(&c) { v.push(c) } } } }
    clubs.values_mut().for_each(|v| v.sort());
    let keys = &lab.keys[from..];
    let days: std::collections::BTreeSet<(usize, u16, i32)> = keys.iter().map(|k| (k.land, k.season, lab.slate(k).f.date)).collect();
    let level: HashMap<(usize, i32), f64> = days.into_iter().collect::<Vec<_>>().into_par_iter().map(|(l, y, d)| ((l, d), b.level(l, &clubs[&(l, y)], d))).collect();
    let mut out = vec![];
    for today in keys.chunk_by(|a, b| a.land == b.land && lab.slate(a).f.date == lab.slate(b).f.date) {
        for k in today {
            let f = lab.slate(k).f;
            let all = &clubs[&(k.land, k.season)];
            let mut table: Vec<i32> = all.iter().map(|c| points.get(&(k.land, k.season, *c)).map_or(0, |x| x.0)).collect();
            table.sort_by(|a, b| b.cmp(a));
            let total = 2 * (all.len() - 1);
            out.push([f.home, f.away].map(|c| {
                let mut v = [f64::NAN; 12];
                let (p, n) = points.get(&(k.land, k.season, c)).copied().unwrap_or_default();
                let left = total.saturating_sub(n).max(1) as f64;
                let open = [1, 4, 6, all.len() - 3].iter().map(|q| { let gap = if p >= table[*q - 1] { p - table[*q] } else { table[*q - 1] - p } as f64; (-0.5 * (gap / (1.84 * left.sqrt())).powi(2)).exp() }).fold(0.0, f64::max);
                (v[10], v[11]) = (1.0 - open, (n as f64 / total as f64).min(1.0));
                v[0] = b.club[k.land].get(&c).map_or(f64::NAN, |id| b.squad_value(*id, f.date)) - level[&(k.land, f.date)];
                v
            }));
        }
        for k in today {
            let s = lab.slate(k);
            let (h, a) = (s.score.0, s.score.1);
            for (c, own, opp) in [(s.f.home, h, a), (s.f.away, a, h)] { let e = points.entry((k.land, k.season, c)).or_default(); e.0 += if own > opp { 3 } else if own == opp { 1 } else { 0 }; e.1 += 1 }
        }
    }
    out
}

/// The frozen recipe of the goal model on a wider lab: strengths, the two facts, trees. `shots`: whether strengths may use them.
pub fn recipe(lab: &Lab, f: &[[[f64; 12]; 2]], shots: bool) -> Rates {
    let ch: Vec<Rates> = layers::channels().par_iter().map(|c| layers::pick(lab, &lab.dynamic(crate::experts::dynamic::Config { shots, ..c.1 }))).collect();
    let k = layers::full_row(&ch, f, 0, 0).len();
    let (r, _) = layers::regress(lab, &ch[0], k, &|i, s| layers::full_row(&ch, f, i, s), 20.0, 0.97);
    let x: Vec<[Vec<f32>; 2]> = (0..lab.keys.len()).map(|i| [0, 1].map(|s| layers::learner_row(lab, &r, &ch, f, i, s))).collect();
    layers::trees(lab, &r, &x, crate::experts::trees::Config::default(), 4).0
}

#[derive(Clone, Default)]
pub struct Record { pub full: f64, pub goals: f64, pub assists: f64, pub last: i32, pub pm: [f64; 2], doubt: [f64; 2], seen: i32, held: [f64; 2], season: u16 }
impl Record {
    /// Plus-minus as it may be known in this season: up to date, or as it stood in the summer.
    pub fn pm(&self, season: u16, how: Known) -> [f64; 2] { if how != Known::Matches && self.season == season { self.held } else { self.pm } }
}

/// Goals and assists per full match by position, to lean on while a man is new.
const USUAL: [[f64; 2]; 4] = [[0.0, 0.005], [0.04, 0.05], [0.10, 0.12], [0.33, 0.16]];

/// The thirteen numbers of one man on one morning.
#[allow(clippy::too_many_arguments)]
pub fn thirteen(role: usize, worth: Option<f64>, middle: f64, full: f64, goals: f64, assists: f64, pm: [f64; 2], age: Option<f64>, usual: f64, weeks_out: f64) -> [f32; crate::nodes::F] {
    let rate = |k: usize, n: f64| ((n + 10.0 * USUAL[role][k]) / (full + 10.0) * 4.0) as f32;
    let worth = worth.map(|x| x.max(0.05).ln() - middle);
    let mut x = [worth.unwrap_or(0.0) as f32, worth.is_none() as u8 as f32, rate(0, goals), rate(1, assists), (pm[0] / APART) as f32, (pm[1] / APART) as f32,
        ((1.0 + full).ln() / 3.0) as f32, age.map_or(0.0, |a| ((a - 26.0) / 5.0) as f32), usual as f32, weeks_out as f32, 0.0, 0.0, 0.0];
    if role > 0 { x[9 + role] = 1.0 }
    x
}

/// Share of the minutes a man usually has. With totals only, the season under way is one flat average that takes the weight its matches would have had.
pub fn usual(past: &[Sheet], season: u16, how: Known) -> HashMap<u32, f64> {
    let mut m: HashMap<u32, f64> = HashMap::default();
    let n = past.iter().rev().take_while(|s| s.season == season).count();
    let fade = |k: usize| 0.95f64.powi(k as i32);
    let mass: f64 = (0..n.min(30)).map(fade).sum();
    let mut all = 0.0;
    for (k, s) in past.iter().rev().enumerate() {
        let w = match how { Known::Totals | Known::Summer if k < n => mass / n as f64, _ if k < 30 => fade(k), _ => break };
        for q in s.squad.iter().filter(|q| q.minutes > 0.0) { *m.entry(q.player).or_default() += w * (q.minutes as f64 / 90.0).min(1.0) }
        all += w;
    }
    m.values_mut().for_each(|x| *x /= all);
    m
}

/// How much of the match each named man is taken to play: starters nine tenths; who comes on shares the rest by his weight.
pub fn named(starters: &[u32], others: &[(u32, f64)], role: &HashMap<u32, u8>) -> Vec<(u32, f64)> {
    let keeper = |p: &u32| role.get(p) == Some(&0);
    let starts = starters.iter().filter(|p| !keeper(p)).count() as f64;
    let sum: f64 = others.iter().filter(|x| !keeper(&x.0)).map(|x| x.1).sum::<f64>().max(1e-9);
    starters.iter().map(|p| (*p, if keeper(p) { 1.0 } else { 0.91 })).chain(others.iter().map(|(p, w)| (*p, if keeper(p) { 0.0 } else { 0.09 * starts * w / sum }))).collect()
}
/// Without a bench: the men who usually play and do not start.
pub fn may_come_on(starters: &[u32], usual: &HashMap<u32, f64>) -> Vec<(u32, f64)> {
    let mut v: Vec<(u32, f64)> = usual.iter().filter(|x| !starters.contains(x.0)).map(|x| (*x.0, *x.1)).collect();
    v.sort_by_key(|x| x.0);
    v
}

pub struct People { pub men: HashMap<u32, Record>, pub middle: HashMap<usize, f64>, pub at: Vec<Option<[Side; 2]>> }

/// Every match with both elevens on file, described on its own morning; then the match is learned.
pub fn build(lab: &Lab, b: &Book, papers: &Papers, base: &Rates, at: &[usize], how: Known) -> People { build_until(lab, b, papers, base, at, how, i32::MAX) }
/// The same, stopping before `until`: the men are then as they stood on that morning.
pub fn build_until(lab: &Lab, b: &Book, papers: &Papers, base: &Rates, at: &[usize], how: Known, until: i32) -> People {
    let id = |i: usize| -> Option<[u32; 2]> { let k = &lab.keys[i]; let f = lab.slate(k).f; if f.comp != PL { return None } Some([*b.club[k.land].get(&f.home)?, *b.club[k.land].get(&f.away)?]) };
    let sheet = |c: u32, date: i32| b.past(c, date + 2).last().filter(|s| (s.date - date).abs() <= 1 && s.squad.iter().filter(|q| q.started).count() == 11);
    let mut order: Vec<usize> = (0..lab.keys.len()).filter(|i| at.contains(&lab.keys[*i].land) && lab.keys[*i].season >= 2012 && lab.slate(&lab.keys[*i]).f.date < until && id(*i).is_some()).collect();
    order.sort_by_key(|i| (lab.slate(&lab.keys[*i]).f.date, *i));
    let mut out = People { men: HashMap::default(), middle: HashMap::default(), at: vec![None; lab.keys.len()] };
    let ready = |c: [u32; 2], date: i32| c.iter().all(|c| b.past(*c, date).len() >= 12);
    // The average of the values as it stood when the season began.
    let mut before: HashMap<usize, (u16, f64)> = HashMap::default();
    for today in order.chunk_by(|a, b| lab.slate(&lab.keys[*a]).f.date == lab.slate(&lab.keys[*b]).f.date) {
        for i in today.iter().copied() {
            let (k, f, c) = (&lab.keys[i], lab.slate(&lab.keys[i]).f, id(i).unwrap());
            let sheets = c.map(|c| sheet(c, f.date));
            if !ready(c, f.date) || sheets.iter().any(|s| s.is_none()) { continue }
            let mean = out.middle.get(&k.land).copied().unwrap_or(1.0);
            let held = before.entry(k.land).or_insert((f.season, mean));
            if held.0 != f.season { *held = (f.season, mean) }
            let (mean, priced) = if how == Known::Summer { (held.1, summer(f.season)) } else { (mean, f.date) };
            out.at[i] = Some([0, 1].map(|s| {
                let u = usual(b.past(c[s], f.date), f.season, how);
                let q = &sheets[s].unwrap().squad;
                let starters: Vec<u32> = q.iter().filter(|q| q.started).map(|q| q.player).collect();
                let others = if how != Known::Matches { may_come_on(&starters, &u) } else { q.iter().filter(|q| !q.started).map(|q| (q.player, 1.0)).collect() };
                let on = named(&starters, &others, &papers.role);
                let mut all: Vec<u32> = u.keys().copied().chain(on.iter().map(|x| x.0)).collect();
                all.sort();
                all.dedup();
                all.into_iter().map(|p| {
                    let role = papers.role.get(&p).copied().unwrap_or(2) as usize;
                    let r = out.men.get(&p).cloned().unwrap_or(Record { last: f.date - 60, ..Default::default() });
                    let (now, use_) = (on.iter().find(|x| x.0 == p).map_or(0.0, |x| x.1) as f32, u.get(&p).copied().unwrap_or(0.0));
                    let x = thirteen(role, b.worth(p, priced), mean, r.full, r.goals, r.assists, r.pm(f.season, how), papers.born.get(&p).map(|d| (f.date - d) as f64 / 365.25), use_, (f.date - r.last).min(60) as f64 / 30.0);
                    Man { now: [now, now], usual: use_ as f32, x }
                }).filter(|m| m.now[1] > 0.0 || m.usual > 0.003).collect::<Side>()
            }));
        }
        for i in today.iter().copied() {
            let (k, s, c) = (&lab.keys[i], lab.slate(&lab.keys[i]), id(i).unwrap());
            let f = s.f;
            let sheets = c.map(|c| sheet(c, f.date));
            let men = &mut out.men;
            if ready(c, f.date) {
                let changed: [Vec<(u32, f64)>; 2] = [0, 1].map(|s| {
                    let Some(sh) = sheets[s] else { return vec![] };
                    let mut v: HashMap<u32, f64> = usual(b.past(c[s], f.date), f.season, Known::Matches).iter().map(|(p, w)| (*p, -w)).collect();
                    for q in sh.squad.iter().filter(|q| q.minutes > 0.0) { *v.entry(q.player).or_default() += (q.minutes as f64 / 90.0).min(1.0) }
                    let mut v: Vec<(u32, f64)> = v.into_iter().collect();
                    v.sort_by_key(|x| x.0);
                    v
                });
                for (p, _) in changed.iter().flatten() {
                    let r = men.entry(*p).or_default();
                    if r.season != f.season { (r.held, r.season) = (r.pm, f.season) }
                    for q in 0..2 { r.doubt[q] = if r.seen == 0 { APART * APART } else { (r.doubt[q] + APART * APART * (f.date - r.seen) as f64 / 1460.0).min(APART * APART) } }
                    r.seen = f.date;
                }
                if changed.iter().all(|v| !v.is_empty()) {
                    let old: HashMap<u32, ([f64; 2], [f64; 2])> = changed.iter().flatten().map(|(p, _)| (*p, (men[p].pm, men[p].doubt))).collect();
                    let goals = [s.score.0 as f64, s.score.1 as f64];
                    for s in 0..2 {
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
                }
            }
            for sh in sheets.iter().flatten() {
                for q in sh.squad.iter().filter(|q| q.minutes > 0.0) {
                    let r = men.entry(q.player).or_default();
                    r.full += q.minutes as f64 / 90.0;
                    r.goals += q.goals as f64;
                    r.assists += q.assists as f64;
                    r.last = f.date;
                }
                if ready(c, f.date) { for q in sh.squad.iter().filter(|q| q.minutes > 45.0) { if let Some(v) = b.worth(q.player, f.date) { let m = out.middle.entry(k.land).or_insert(1.0); *m += 0.0005 * (v.max(0.05).ln() - *m) } } }
            }
        }
    }
    out
}

/// The five numbers of the linear candidates, from the men of both sides.
pub fn five(m: &[Side; 2], s: usize) -> Vec<f64> {
    let sum = |s: usize, f: &dyn Fn(&Man) -> f32| m[s].iter().map(|q| ((q.now[1] - q.usual) * f(q)) as f64).sum::<f64>();
    vec![sum(s, &|q| q.x[0]), sum(1 - s, &|q| q.x[0]), sum(s, &|q| q.x[2] + 0.7 * q.x[3]), sum(s, &|q| q.x[4]), sum(1 - s, &|q| q.x[5])]
}
pub fn five_or(m: &Option<[Side; 2]>, s: usize) -> Vec<f64> { m.as_ref().map_or(vec![f64::NAN; 5], |m| five(m, s)) }

/// What one set of weights is learned from: the known leagues, their men, and the scores to learn (the real ones, or dealt again).
pub struct School<'a> { pub lab: &'a Lab, pub base: &'a Rates, pub men: &'a [Option<[Side; 2]>], pub goals: Vec<[f64; 2]> }
impl School<'_> {
    /// Three copies of the graph from all seasons before `season`, as when the candidate was found.
    pub fn graph(&self, seasons: &[u16], seeds: std::ops::Range<u64>) -> HashMap<u16, Vec<Vec<f32>>> {
        let net = Graph { which: 1 };
        let samples: Vec<Option<Game>> = self.men.iter().zip(self.base).map(|(m, b)| m.as_ref().map(|m| net.sample(m, b))).collect();
        let jobs: Vec<(u16, u64)> = seasons.iter().flat_map(|y| seeds.clone().map(move |c| (*y, c))).collect();
        let v: Vec<(u16, Vec<f32>)> = jobs.into_par_iter().rev().map(|(y, copy)| {
            let data: Vec<(&Game, Goal)> = (0..self.lab.keys.len()).filter(|i| self.lab.keys[*i].season < y).filter_map(|i| Some((samples[i].as_ref()?, Goal { offset: self.base[i], goals: self.goals[i], weight: 0.97f64.powi((y - self.lab.keys[i].season) as i32) }))).collect();
            (y, tape::train(&net, &data, 5, 1000 * y as u64 + copy))
        }).collect();
        let mut out: HashMap<u16, Vec<Vec<f32>>> = HashMap::default();
        for (y, w) in v { out.entry(y).or_default().push(w) }
        out
    }
}
/// The scores as they were.
pub fn real(lab: &Lab) -> Vec<[f64; 2]> { lab.keys.iter().map(|k| { let s = lab.slate(k).score; [s.0 as f64, s.1 as f64] }).collect() }
/// A new order of the matches inside every league's season.
fn deal(lab: &Lab, on: &dyn Fn(usize) -> bool, seed: u64) -> Vec<usize> {
    let mut by: std::collections::BTreeMap<(usize, u8, u16), Vec<usize>> = Default::default();
    for (i, k) in lab.keys.iter().enumerate().filter(|x| on(x.0)) { by.entry((k.land, lab.slate(k).f.comp, k.season)).or_default().push(i) }
    let (mut r, mut to) = (Rng::new(seed), (0..lab.keys.len()).collect::<Vec<_>>());
    for v in by.values() { let mut w = v.clone(); r.shuffle(&mut w); for (a, b) in v.iter().zip(w) { to[*a] = b } }
    to
}

pub fn graphed(base: &Rates, men: &[Option<[Side; 2]>], lab: &Lab, w: &HashMap<u16, Vec<Vec<f32>>>) -> Rates {
    let net = Graph { which: 1 };
    (0..base.len()).into_par_iter().map(|i| { let (Some(m), Some(w)) = (&men[i], w.get(&lab.keys[i].season)) else { return base[i] }; let g = net.sample(m, &base[i]); let d: Vec<[f64; 2]> = w.iter().map(|w| tape::say(&net, w, &g)).collect(); [0, 1].map(|s| base[i][s] + d.iter().map(|x| x[s]).sum::<f64>() / d.len() as f64) }).collect()
}
pub fn lined(base: &Rates, men: &[Option<[Side; 2]>], lab: &Lab, w: &[layers::Line]) -> Rates {
    (0..base.len()).map(|i| { let (Some(m), Some(l)) = (&men[i], w.iter().find(|l| l.season == lab.keys[i].season)) else { return base[i] }; [0, 1].map(|s| base[i][s] + l.add(&five(m, s))) }).collect()
}

pub struct Gain { pub n: usize, pub exact: (f64, f64), pub one: (f64, f64) }
pub fn gain(lab: &Lab, a: &Tried, b: &Tried, on: &dyn Fn(usize) -> bool) -> Gain {
    let ix: Vec<usize> = (0..lab.keys.len()).filter(|i| on(*i)).collect();
    let of = |f: fn(&crate::metrics::Judged) -> f64| grouped(ix.iter().map(|i| (lab.keys[*i].group, f(&b.j[*i]) - f(&a.j[*i]))));
    Gain { n: ix.len(), exact: of(|j| j.exact_loss()), one: of(|j| j.log_loss()) }
}
pub fn show(g: (f64, f64)) -> String { format!("{:+.5} [{:+.5}, {:+.5}]", g.0, g.0 - 1.96 * g.1, g.0 + 1.96 * g.1) }

/// Candidate 152: as 151, with market values standing still since the summer, as they do in live mode.
pub fn standing() {
    let mut known = Lab::new();
    let (model, _, facts5) = crate::lab::fitted_model(&known);
    known.last = 2025;
    let (lab, at) = wide();
    let n5 = known.keys.len();
    let (b, papers) = (book(&lab, &at), Papers::load());
    let mut f = facts5;
    f.extend(two_facts(&lab, &b, n5));
    let base = recipe(&lab, &f, true);
    let shapes = layers::chosen_shapes(&lab, &base);
    let (now, now5) = (layers::released(&lab, &base, &shapes), layers::released(&known, &model.rates, &model.shapes));
    let seasons: Vec<u16> = (FROM..=2025).collect();
    println!("| What is known | Where | Matches | Exact-score log loss (95%) | p | Win, draw, loss (95%) |\n|---|---|---|---|---|---|");
    let mut last: Option<Tried> = None;
    for how in [Known::Totals, Known::Summer] {
        let (there, men5) = (build(&lab, &b, &papers, &base, &at, how).at, build(&known, &b, &papers, &model.rates, &[0, 2, 3, 4, 5], how).at);
        let w = School { lab: &known, base: &model.rates, men: &men5, goals: real(&known) }.graph(&seasons, 0..3);
        let (t, t5) = (layers::released(&lab, &graphed(&base, &there, &lab, &w), &shapes), layers::released(&known, &graphed(&model.rates, &men5, &known, &w), &model.shapes));
        let far = |i: usize| i >= n5 && lab.keys[i].season >= FROM && there[i].is_some();
        let row = |place: &str, g: &Gain| println!("| {how:?} | {place} | {} | {} | {:.1e} | {} |", g.n, show(g.exact), p_value(g.exact.0 / g.exact.1.max(1e-12)), show(g.one));
        row("nine unseen leagues", &gain(&lab, &now, &t, &far));
        for (x, y) in [(2014, 2017), (2018, 2021), (2022, 2025)] { row(&format!("nine, {x} to {y}"), &gain(&lab, &now, &t, &|i| far(i) && (x..=y).contains(&lab.keys[i].season))) }
        let on5 = |i: usize| known.keys[i].outer && known.keys[i].season >= FROM && men5[i].is_some();
        row("five known leagues", &gain(&known, &now5, &t5, &on5));
        row("England, known seasons", &gain(&known, &now5, &t5, &|i| on5(i) && known.keys[i].land == 0));
        if let Some(a) = &last { row("less the one above, nine leagues", &gain(&lab, a, &t, &far)) }
        last = Some(t);
    }
}

pub fn run() {
    let clock = std::time::Instant::now();
    let mut known = Lab::new();
    let (model, _, facts5) = crate::lab::fitted_model(&known);
    known.last = 2025; // One more fit, for the last season judged elsewhere.
    let (lab, at) = wide();
    let n5 = known.keys.len();
    assert!(known.keys.iter().zip(&lab.keys).all(|(a, b)| a.group == b.group && a.at == b.at));
    let (b, papers) = (book(&lab, &at), Papers::load());
    let mut f = facts5.clone();
    f.extend(two_facts(&lab, &b, n5));
    println!("{} matches of the known leagues, {} of the nine; files read in {:?}", n5, lab.keys.len() - n5, clock.elapsed());
    let base = recipe(&lab, &f, true);
    let blind = recipe(&known, &facts5, false);
    let (shapes, shapes5, shapes_blind) = (layers::chosen_shapes(&lab, &base), &model.shapes, layers::chosen_shapes(&known, &blind));
    let far = |i: usize| i >= n5 && lab.keys[i].season >= FROM;
    let now = layers::released(&lab, &base, &shapes);
    { // How good the model that is corrected is, against a forecast that only knows the league and the home side.
        let mut mean: HashMap<(usize, u16), [f64; 3]> = HashMap::default();
        for k in &lab.keys[n5..] { let s = lab.slate(k).score; for y in k.season + 1..=2025 { let e = mean.entry((k.land, y)).or_default(); e[0] += s.0 as f64; e[1] += s.1 as f64; e[2] += 1.0 } }
        let flat: Rates = lab.keys.iter().zip(&base).map(|(k, b)| mean.get(&(k.land, k.season)).map_or(*b, |m| [(m[0] / m[2]).ln(), (m[1] / m[2]).ln()])).collect();
        let g = gain(&lab, &layers::released(&lab, &flat, &shapes), &now, &far);
        println!("the model there against league averages: exact {}, win-draw-loss {}", show(g.exact), show(g.one));
    }
    let seasons: Vec<u16> = (FROM..=2025).collect();
    let released5 = layers::released(&known, &model.rates, shapes5);
    let released_blind = layers::released(&known, &blind, &shapes_blind);
    println!("| # | Candidate | Where | Matches | Exact-score log loss (95%) | p | Win, draw, loss (95%) |\n|---|---|---|---|---|---|---|");
    let row = |name: &str, place: &str, g: &Gain| println!("| {name} | {place} | {} | {} | {:.1e} | {} |", g.n, show(g.exact), p_value(g.exact.0 / g.exact.1.max(1e-12)), show(g.one));
    let mut said: Vec<(String, Rates)> = vec![];
    let first = crate::nodes::build(&known, &model.rates).at;
    { // The new builder against the frozen one, where both should say the same.
        let mine = build(&known, &b, &papers, &model.rates, &[0, 2, 3, 4, 5], Known::Matches).at;
        let far = mine.iter().zip(&first).filter_map(|(a, b)| Some((a.as_ref()?, b.as_ref()?))).flat_map(|(a, b)| [0, 1].map(|s| five(a, s).iter().zip(five(b, s)).map(|(x, y)| (x - y).abs()).fold(0.0, f64::max))).fold(0.0, f64::max);
        println!("new description against the frozen one: {} and {} matches, largest difference of a number {far:.4}", mine.iter().flatten().count(), first.iter().flatten().count());
    }
    for how in [Known::Matches, Known::Totals] {
        let there = build(&lab, &b, &papers, &base, &at, how).at;
        // As found: the frozen description. With totals only: the new one, on the same leagues.
        let men5 = if how == Known::Matches { first.clone() } else { build(&known, &b, &papers, &model.rates, &[0, 2, 3, 4, 5], how).at };
        let school = School { lab: &known, base: &model.rates, men: &men5, goals: real(&known) };
        let (_, lines) = layers::regress(&known, &model.rates, 5, &|i, s| five_or(&men5[i], s), 20.0, 1.0);
        let w = school.graph(&seasons, 0..3);
        let two = [("linear", lined(&base, &there, &lab, &lines), lined(&model.rates, &men5, &known, &lines), lined(&blind, &men5, &known, &lines)), ("graph", graphed(&base, &there, &lab, &w), graphed(&model.rates, &men5, &known, &w), graphed(&blind, &men5, &known, &w))];
        let tag = if how == Known::Matches { "every match known" } else { "totals only" };
        for (k, (name, r, r5, rb)) in two.iter().enumerate() {
            let full = format!("{} | {name}, {tag}", 148 + k + if how == Known::Matches { 0 } else { 2 });
            let t = layers::released(&lab, r, &shapes);
            row(&full, "nine unseen leagues", &gain(&lab, &now, &t, &|i| far(i) && there[i].is_some()));
            for (l, n) in at.iter().zip(NINE) { row(&full, n.1, &gain(&lab, &now, &t, &|i| far(i) && there[i].is_some() && lab.keys[i].land == *l)) }
            for (x, y) in [(2014, 2017), (2018, 2021), (2022, 2025)] { row(&full, &format!("nine, {x} to {y}"), &gain(&lab, &now, &t, &|i| far(i) && there[i].is_some() && (x..=y).contains(&lab.keys[i].season))) }
            let on5 = |i: usize| known.keys[i].outer && known.keys[i].season >= FROM && men5[i].is_some();
            let t5 = layers::released(&known, r5, shapes5);
            row(&full, "five known leagues", &gain(&known, &released5, &t5, &on5));
            row(&full, "England, known seasons", &gain(&known, &released5, &t5, &|i| on5(i) && known.keys[i].land == 0));
            row(&full, "five known leagues, model without shots", &gain(&known, &released_blind, &layers::released(&known, rb, &shapes_blind), &on5));
            said.push((format!("{name}-{}", if how == Known::Matches { "matches" } else { "totals" }), r.clone()));
        }
        let (a, c) = (layers::released(&lab, &two[0].1, &shapes), layers::released(&lab, &two[1].1, &shapes));
        row(&format!("  | graph against linear, {tag}"), "nine unseen leagues", &gain(&lab, &a, &c, &|i| far(i) && there[i].is_some()));
        if how == Known::Totals {
            // Nulls: results dealt again while learning; then elevens dealt again everywhere.
            let to = deal(&known, &|i| men5[i].is_some(), 11);
            let dealt = School { lab: &known, base: &model.rates, men: &men5, goals: to.iter().map(|i| school.goals[*i]).collect() };
            let w = dealt.graph(&seasons, 0..3);
            row("  | graph, results shuffled in training", "nine unseen leagues", &gain(&lab, &now, &layers::released(&lab, &graphed(&base, &there, &lab, &w), &shapes), &|i| far(i) && there[i].is_some()));
            let (to5, to9) = (deal(&known, &|i| men5[i].is_some(), 12), deal(&lab, &|i| i >= n5 && there[i].is_some(), 13));
            let (mix5, mix9): (Vec<_>, Vec<_>) = (to5.iter().map(|i| men5[*i].clone()).collect(), to9.iter().map(|i| there[*i].clone()).collect());
            let mixed = School { lab: &known, base: &model.rates, men: &mix5, goals: real(&known) };
            let w = mixed.graph(&seasons, 0..3);
            row("  | graph, elevens shuffled everywhere", "nine unseen leagues", &gain(&lab, &now, &layers::released(&lab, &graphed(&base, &mix9, &lab, &w), &shapes), &|i| far(i) && there[i].is_some()));
        }
        eprintln!("{:?}", clock.elapsed());
    }
    let mut out = String::from("league,season,date,home,away,home_goals,away_goals,base_home,base_away");
    for (n, _) in &said { out += &format!(",{n}-home,{n}-away") }
    for i in (n5..lab.keys.len()).filter(|i| far(*i)) {
        let (k, s) = (&lab.keys[i], lab.slate(&lab.keys[i]));
        let n = |c: u16| lab.lands[k.land].d.clubs.name(c).to_string();
        out += &format!("\n{},{},{},{},{},{},{},{:.5},{:.5}", lab.lands[k.land].name, k.season, crate::util::date_string(s.f.date), n(s.f.home), n(s.f.away), s.score.0, s.score.1, base[i][0], base[i][1]);
        for (_, r) in &said { out += &format!(",{:.5},{:.5}", r[i][0], r[i][1]) }
    }
    std::fs::write(root().join("data/processed/elsewhere/rates.csv"), out + "\n").unwrap();
    println!("{:?}", clock.elapsed());
}
