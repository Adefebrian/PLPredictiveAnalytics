// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! Free kicks: where they are given in the last 45 metres, whether they are struck at goal,
//! swung in or played short, how often one struck at goal goes in, and who takes them.
//! Learned from Wyscout 2017/18 and StatsBomb 2015/16; goals from the 2014 to 2021 shot file.
use crate::craft::{CORNER, CROSS, DIRECT, Hit, Pick, choose, odds, set_feature, sigmoid};
use crate::data::{Dataset, PL, Table};
use crate::events::{Game, Kind, NOBODY};
use crate::facts::Book;
use crate::glm::{self, Link};
use crate::matchstats::log_nb;
use crate::offside::{Before, show};
use crate::roster::same;
use crate::util::HashMap;

/// Zone edges in metres. The third and fourth columns and the last row follow the penalty area.
pub const X: [f64; 6] = [60.0, 67.5, 75.0, 82.0, 88.5, 105.0];
pub const Y: [f64; 6] = [0.0, 13.84, 24.84, 43.16, 54.16, 68.0];
pub const ZONES: usize = 25;
pub fn zone(x: f64, y: f64) -> Option<usize> {
    let at = |e: &[f64; 6], v: f64| (0..5).find(|i| v < e[i + 1]).unwrap_or(4);
    (x >= X[0]).then(|| at(&X, x) * 5 + at(&Y, y))
}
fn middle(z: usize) -> (f64, f64) {
    ((X[z / 5] + X[z / 5 + 1]) / 2.0, (Y[z % 5] + Y[z % 5 + 1]) / 2.0)
}
/// Distance to the middle of the goal, and the angle off the line through it.
pub fn view(x: f64, y: f64) -> (f64, f64) {
    let (dx, dy) = ((105.0 - x).max(0.01), (y - 34.0).abs());
    ((dx * dx + dy * dy).sqrt(), dy.atan2(dx))
}

#[derive(Clone, Copy, Debug)]
pub struct Kick {
    pub game: usize,
    pub side: usize,
    pub x: f64,
    pub y: f64,
    /// 0 struck at goal, 1 swung in, 2 short.
    pub how: usize,
    pub goal: bool,
}
/// Free kicks from 60 metres on. Swung in: called a cross by the source, or played into the penalty area.
pub fn kicks(games: &[Game]) -> Vec<Kick> {
    games.iter().enumerate().flat_map(|(i, g)| g.acts.iter().filter(|a| a.mark == 2 || a.mark == 3).filter_map(move |a| {
        let (x, y) = (a.from.0 as f64 * 1.05, a.from.1 as f64 * 0.68);
        zone(x, y)?;
        let inside = a.to.0 * 1.05 >= 88.5 && (a.to.1 * 0.68 - 34.0).abs() <= 20.16;
        let how = if a.mark == 3 { 0 } else if a.kind == Kind::SetPiece || inside { 1 } else { 2 };
        Some(Kick { game: i, side: a.side as usize, x, y, how, goal: a.goal })
    })).collect()
}

/* ---------- where ---------- */

fn zone_row(z: usize) -> [f64; 7] {
    let (x, y) = middle(z);
    let (x, y) = ((x - 80.0) / 15.0, (y - 34.0).abs() / 20.0);
    [1.0, x, x * x, y, y * y, x * y, (z >= 20 && (1..4).contains(&(z % 5))) as u8 as f64]
}
fn area(z: usize) -> f64 {
    (X[z / 5 + 1] - X[z / 5]) * (Y[z % 5 + 1] - Y[z % 5])
}
fn count(v: &[Kick]) -> Vec<f64> {
    let mut n = vec![0.0; ZONES];
    for k in v { n[zone(k.x, k.y).unwrap()] += 1.0 }
    n
}
/// Share of each zone: a smooth curve over the pitch, moved by the zone's own count.
fn shares(v: &[Kick], pull: f64) -> Vec<f64> {
    let n = count(v);
    let x: Vec<f64> = (0..ZONES).flat_map(zone_row).collect();
    let o: Vec<f64> = (0..ZONES).map(|z| area(z).ln()).collect();
    let b = glm::fit(Link::Log, &x, 7, &n, &o, &vec![1.0; ZONES], 0.1);
    let smooth: Vec<f64> = (0..ZONES).map(|z| area(z) * zone_row(z).iter().zip(&b).map(|(a, b)| a * b).sum::<f64>().exp()).collect();
    let (all, s): (f64, f64) = (n.iter().sum(), smooth.iter().sum());
    (0..ZONES).map(|z| (n[z] + pull * smooth[z] / s) / (all + pull)).collect()
}

/* ---------- how ---------- */

const PLAY: usize = 6;
fn play_row(x: f64, y: f64) -> [f64; PLAY] {
    let (d, a) = view(x, y);
    let d = (d - 30.0) / 10.0;
    [1.0, d, d * d, a, a * a, d * a]
}
fn dot(a: &[f64], b: &[f64]) -> f64 {
    a.iter().zip(b).map(|(a, b)| a * b).sum()
}
fn logistic(x: &[f64], k: usize, y: &[f64], ridge: f64) -> Vec<f64> {
    glm::fit(Link::Logit, x, k, y, &vec![0.0; y.len()], &vec![1.0; y.len()], ridge)
}
/// Chances of a shot, and of a cross when it is no shot, as curves over distance and angle.
#[derive(Clone, Debug)]
pub struct Play { direct: Vec<f64>, cross: Vec<f64> }
impl Play {
    fn learn(v: &[Kick]) -> Play {
        let fit = |v: &[&Kick], hit: usize| logistic(&v.iter().flat_map(|k| play_row(k.x, k.y)).collect::<Vec<_>>(), PLAY, &v.iter().map(|k| (k.how == hit) as u8 as f64).collect::<Vec<_>>(), 1.0);
        Play { direct: fit(&v.iter().collect::<Vec<_>>(), 0), cross: fit(&v.iter().filter(|k| k.how > 0).collect::<Vec<_>>(), 1) }
    }
    pub fn at(&self, x: f64, y: f64) -> [f64; 3] {
        let r = play_row(x, y);
        let (d, c) = (sigmoid(dot(&r, &self.direct)), sigmoid(dot(&r, &self.cross)));
        [d, (1.0 - d) * c, (1.0 - d) * (1.0 - c)]
    }
}
/// Per zone: the curve averaged over the zone's real spots, moved by what was done there.
fn plays(v: &[Kick], p: &Play, pull: f64) -> Vec<[f64; 3]> {
    let mut n = vec![[0.0; 3]; ZONES];
    let mut m = vec![[0.0; 3]; ZONES];
    for z in 0..ZONES { let (x, y) = middle(z); let q = p.at(x, y); for k in 0..3 { m[z][k] += 0.5 * q[k] } }
    for k in v {
        let (z, q) = (zone(k.x, k.y).unwrap(), p.at(k.x, k.y));
        n[z][k.how] += 1.0;
        for j in 0..3 { m[z][j] += q[j] }
    }
    (0..ZONES).map(|z| { let (a, b): (f64, f64) = (n[z].iter().sum(), m[z].iter().sum()); [0, 1, 2].map(|k| (n[z][k] + pull * m[z][k] / b) / (a + pull)) }).collect()
}

/* ---------- goals ---------- */

/// Direct free kicks of the shot file: (season, Premier League, x, y, goal, the file's own chance).
type Strike = (u16, bool, f64, f64, bool, f64);
fn strikes() -> Vec<Strike> {
    let t = Table::read_if("shots-1421/shots_dataset_cleaned.csv", |c, r| &r[c["situation"]] == "DirectFreekick");
    let mut seen = std::collections::HashSet::new();
    t.rows.iter().filter(|r| seen.insert(t.s(r, "id").to_string())).map(|r| (t.n(r, "season").unwrap() as u16, t.s(r, "lega") == "Premier League", t.n(r, "X").unwrap() * 105.0, t.n(r, "Y").unwrap() * 68.0, t.s(r, "result") == "1", t.n(r, "xG Understat").unwrap())).collect()
}
fn goal_row(x: f64, y: f64) -> [f64; 4] {
    let (d, a) = view(x, y);
    [1.0, (d - 25.0) / 10.0, a, a * a]
}
/// Distance alone, for the test.
fn near(v: &[&Strike]) -> Vec<f64> {
    let mut b = logistic(&v.iter().flat_map(|s| goal_row(s.2, s.3)[..2].to_vec()).collect::<Vec<_>>(), 2, &v.iter().map(|s| s.4 as u8 as f64).collect::<Vec<_>>(), 1.0);
    b.extend([0.0, 0.0]);
    b
}
fn goals(v: &[&Strike]) -> Vec<f64> {
    logistic(&v.iter().flat_map(|s| goal_row(s.2, s.3)).collect::<Vec<_>>(), 4, &v.iter().map(|s| s.4 as u8 as f64).collect::<Vec<_>>(), 1.0)
}

/* ---------- how many ---------- */

/// One side in one match: its free kicks from 60 metres on, their fouls, and both log scoring rates.
struct Row { game: usize, y: f64, fouls: f64, x: [f64; 3] }
fn rows(d: &Dataset, g: &[Game], v: &[Kick], season: u16, before: &Before) -> Vec<Row> {
    let mut n = vec![[0.0; 2]; g.len()];
    for k in v { n[k.game][k.side] += 1.0 }
    // The official count, the one this season is forecast in.
    let fouls: HashMap<_, _> = d.judge_rows().iter().filter(|x| x.f.comp == PL && x.f.season == season).filter_map(|x| Some(((x.f.season, x.f.home, x.f.away), x.stats?.fouls))).collect();
    g.iter().enumerate().flat_map(|(i, g)| {
        let r = before[&(season, d.clubs.get(&g.names[0]).unwrap(), d.clubs.get(&g.names[1]).unwrap())];
        let f = fouls[&(season, d.clubs.get(&g.names[0]).unwrap(), d.clubs.get(&g.names[1]).unwrap())].map(|x| x as f64);
        [0, 1].map(|s| Row { game: i, y: n[i][s], fouls: f[1 - s], x: [r[s], r[1 - s], (s == 0) as u8 as f64] })
    }).collect()
}
/// Free kicks from 60 metres on per foul of the other side: a log-linear model of strength.
#[derive(Clone, Debug)]
pub struct Many { b: Vec<f64>, size: f64, fouls: f64, strength: bool }
impl Many {
    fn row(&self, r: &Row) -> [f64; 5] {
        let on = self.strength as u8 as f64;
        [1.0, (r.fouls + 0.5).ln() * self.fouls, r.x[0] * on, r.x[1] * on, r.x[2] * on]
    }
    fn learn(v: &[&Row], fouls: bool, strength: bool) -> Many {
        let mut m = Many { b: vec![], size: 1.0, fouls: fouls as u8 as f64, strength };
        let y: Vec<f64> = v.iter().map(|r| r.y).collect();
        m.b = glm::fit(Link::Log, &v.iter().flat_map(|r| m.row(r)).collect::<Vec<_>>(), 5, &y, &vec![0.0; y.len()], &vec![1.0; y.len()], 1.0);
        let mu: Vec<f64> = v.iter().map(|r| m.mean(r)).collect();
        m.size = [2.5f64, 4.0, 6.0, 9.0, 13.0, 20.0, 35.0, 60.0, 400.0].into_iter().max_by(|a, b| { let l = |s: f64| y.iter().zip(&mu).map(|(y, m)| log_nb(*y, *m, s)).sum::<f64>(); l(*a).total_cmp(&l(*b)) }).unwrap();
        m
    }
    fn mean(&self, r: &Row) -> f64 { dot(&self.row(r), &self.b).exp() }
}

/* ---------- who ---------- */

pub const TAKER: usize = 4;
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Ball { Corner, Cross, Direct }
/// +1 when his stronger foot bends the ball in toward the goal from there, -1 when away from it.
pub fn bends(left: Option<bool>, y: f64) -> f64 {
    left.map_or(0.0, |l| (34.0 - y) / 34.0 * if l { -1.0 } else { 1.0 })
}
/// His dead balls of earlier seasons that ended in goals: (corners and crosses he set up from, free kicks he scored).
pub fn earlier(hits: &[Hit], season: u16) -> HashMap<u32, [f64; 2]> {
    let mut m: HashMap<u32, [f64; 2]> = HashMap::default();
    for h in hits.iter().filter(|h| h.season < season) {
        let w = 0.7f64.powi((season - 1 - h.season) as i32);
        if matches!(h.way as usize, CORNER | CROSS) && h.helper > 0 { m.entry(h.helper).or_default()[0] += w }
        if h.way as usize == DIRECT { m.entry(h.player).or_default()[1] += w }
    }
    m
}
/// Event men to Transfermarkt people, by name among those who played in the league that season.
fn people_of(games: &[Game], b: &Book, season: u16) -> HashMap<u32, u32> {
    let t = Table::read("transfermarkt/players.csv");
    let names: HashMap<u32, &str> = t.rows.iter().map(|r| (t.s(r, "player_id").parse().unwrap(), t.s(r, "name"))).collect();
    let mut there: Vec<u32> = b.club[0].values().flat_map(|c| &b.sheets[c]).filter(|s| s.season == season).flat_map(|s| s.squad.iter().map(|q| q.player)).collect();
    there.sort();
    there.dedup();
    let list: Vec<(u32, &str)> = there.into_iter().filter_map(|p| Some((p, *names.get(&p)?))).collect();
    let mut men: Vec<(u32, &str)> = games.iter().flat_map(|g| &g.men).map(|m| (m.id, m.name.as_str())).collect();
    men.sort();
    men.dedup();
    let found: HashMap<u32, u32> = men.iter().filter_map(|(id, n)| Some((*id, same(n, &list, |x| x.1)?.0))).collect();
    println!("{season}: {} of {} men matched to a person", found.len(), men.len());
    found
}
/// Second half of a season, with crosses and shots per 90 from the first half.
fn takers(games: &[Game], season: u16, ball: Ball, who: &HashMap<u32, u32>, past: &HashMap<u32, [f64; 2]>) -> Vec<Pick<TAKER>> {
    let cut = games.len() / 2;
    let mut seen: HashMap<u32, [f64; 3]> = HashMap::default();
    let mut role = [[0.0; 3]; 4];
    for g in &games[..cut] {
        for m in &g.men {
            let t = m.minutes() as f64 / 90.0;
            seen.entry(m.id).or_default()[2] += t;
            role[m.role as usize][2] += t;
        }
        for a in g.acts.iter().filter(|a| a.who != NOBODY) {
            let m = &g.men[a.who as usize];
            for (k, n) in [matches!(a.kind, Kind::Cross | Kind::SetPiece), a.kind == Kind::Shot].into_iter().enumerate() {
                if n { seen.get_mut(&m.id).unwrap()[k] += 1.0; role[m.role as usize][k] += 1.0 }
            }
        }
    }
    let pull = crate::craft::SET_PRIOR;
    let rate = |id: u32, r: u8, k: usize| { let u = role[r as usize][k] / role[r as usize][2]; let e = seen.get(&id).copied().unwrap_or_default(); (e[k] + pull * u) / (e[2] + pull) };
    let mut out = vec![];
    for (i, g) in games.iter().enumerate().skip(cut) {
        for a in g.acts.iter().filter(|a| a.who != NOBODY && a.from.0 * 1.05 >= 60.0 && match ball { Ball::Corner => a.mark == 1, Ball::Direct => a.mark == 3, Ball::Cross => a.mark == 2 && a.kind == Kind::SetPiece }) {
            let t = (a.sec / 60.0).min(45.0) + 45.0 * (a.period - 1) as f32;
            let men: Vec<usize> = (0..g.men.len()).filter(|k| { let m = &g.men[*k]; *k == a.who as usize || m.side == a.side && m.role > 0 && m.on <= t && t < m.off + 0.5 }).collect();
            let x = men.iter().map(|k| {
                let m = &g.men[*k];
                let before = who.get(&m.id).and_then(|p| past.get(p)).map_or(0.0, |e| e[(ball == Ball::Direct) as usize]);
                [set_feature(rate(m.id, m.role, 0)), set_feature(rate(m.id, m.role, 1)), (before + 0.5).ln(), bends(m.left, a.from.1 as f64 * 0.68)]
            }).collect();
            out.push(Pick { season, game: i as u32, x, hit: men.iter().position(|k| *k == a.who as usize).unwrap() });
        }
    }
    out
}

/* ---------- the test ---------- */

pub fn audit(d: &Dataset, sets: [(&[Game], u16); 2], book: &Book, hits: &[Hit], before: &Before) {
    let k = sets.map(|s| kicks(s.0));
    for i in 0..2 {
        let n = |h: usize| k[i].iter().filter(|k| k.how == h).count();
        println!("{}: {} free kicks from 60 metres on, {:.2} per side: {} at goal ({} scored), {} swung in, {} short", sets[i].1, k[i].len(), k[i].len() as f64 / 760.0, n(0), k[i].iter().filter(|k| k.goal).count(), n(1), n(2));
    }
    let pulls = [10.0, 30.0, 100.0, 300.0, 1000.0, 1e6];
    let half = |v: &[Kick], odd: bool| -> Vec<Kick> { v.iter().filter(|k| (k.game % 2 == 1) == odd).copied().collect() };
    let zl = |s: &[f64], v: &[Kick]| -> f64 { v.iter().map(|k| -s[zone(k.x, k.y).unwrap()].ln()).sum() };
    let pl = |s: &[[f64; 3]], v: &[Kick]| -> f64 { v.iter().map(|k| -s[zone(k.x, k.y).unwrap()][k.how].ln()).sum() };
    let best = |f: &dyn Fn(f64) -> f64| pulls.into_iter().min_by(|a, b| f(*a).total_cmp(&f(*b))).unwrap();
    let (mut place, mut how, mut many) = (vec![], vec![], vec![]);
    let strikes = strikes();
    println!("shot file: {} direct free kicks, {} scored; Premier League {}", strikes.len(), strikes.iter().filter(|s| s.4).count(), strikes.iter().filter(|s| s.1).count());
    for (name, v) in [("all leagues", strikes.iter().collect::<Vec<_>>()), ("Premier League", strikes.iter().filter(|s| s.1).collect())] {
        let part = |f: &dyn Fn(f64, f64) -> bool| { let v: Vec<_> = v.iter().filter(|s| { let (d, a) = view(s.2, s.3); f(d, a) }).collect(); format!("{:.1}% of {}", 100.0 * v.iter().filter(|s| s.4).count() as f64 / v.len().max(1) as f64, v.len()) };
        println!("   {name}: under 20 m {}, 20 to 25 {}, 25 to 30 {}, 30 to 35 {}, beyond {}; within 30 degrees of the middle {}, wider {}", part(&|d, _| d < 20.0), part(&|d, _| (20.0..25.0).contains(&d)), part(&|d, _| (25.0..30.0).contains(&d)), part(&|d, _| (30.0..35.0).contains(&d)), part(&|d, _| d >= 35.0), part(&|_, a| a < 0.5236), part(&|_, a| a >= 0.5236));
    }
    let mut goal = vec![];
    let r = [0, 1].map(|i| rows(d, sets[i].0, &k[i], sets[i].1, before));
    for (a, b) in [(0, 1), (1, 0)] {
        let (train, test) = (&k[a], &k[b]);
        let swap = |f: &dyn Fn(&[Kick], &[Kick]) -> f64| f(&half(train, true), &half(train, false)) + f(&half(train, false), &half(train, true));
        let pz = best(&|p| swap(&|x, y| zl(&shares(x, p), y)));
        let ph = best(&|p| swap(&|x, y| pl(&plays(x, &Play::learn(x), p), y)));
        println!("learned on {}: pull of the zone curve {pz}, of the play curve {ph}", sets[a].1);
        let all: f64 = (0..ZONES).map(area).sum();
        let n = count(train);
        let versions = [(0..ZONES).map(|z| area(z) / all).collect(), n.iter().map(|n| (n + 0.5) / (train.len() as f64 + 12.5)).collect(), shares(train, 1e9), shares(train, pz)];
        place.extend(test.iter().map(|k| (k.game as u32 + 1000 * b as u32, versions.iter().map(|v: &Vec<f64>| -v[zone(k.x, k.y).unwrap()].ln()).collect::<Vec<_>>())));
        let play = Play::learn(train);
        let league = [0, 1, 2].map(|h| train.iter().filter(|k| k.how == h).count() as f64 / train.len() as f64);
        let raw = { let mut m = vec![league; ZONES]; for k in train { m[zone(k.x, k.y).unwrap()][k.how] += 1.0 } m.iter().map(|r| { let s: f64 = r.iter().sum(); r.map(|x| x / s) }).collect::<Vec<_>>() };
        let mixed = plays(train, &play, ph);
        how.extend(test.iter().map(|k| { let z = zone(k.x, k.y).unwrap(); (k.game as u32 + 1000 * b as u32, vec![-league[k.how].ln(), -raw[z][k.how].ln(), -mixed[z][k.how].ln(), -play.at(k.x, k.y)[k.how].ln()]) }));
        // Goals: the shot file without this season's Premier League, judged on the event data.
        let t: Vec<&Strike> = strikes.iter().filter(|s| !(s.1 && s.0 == sets[b].1)).collect();
        let (c, g, h) = (t.iter().filter(|s| s.4).count() as f64 / t.len() as f64, goals(&t), near(&t));
        goal.extend(test.iter().filter(|k| k.how == 0).map(|k| { let l = |p: f64| -if k.goal { p } else { 1.0 - p }.ln(); (k.game as u32 + 1000 * b as u32, vec![l(c), l(sigmoid(dot(&goal_row(k.x, k.y), &h))), l(sigmoid(dot(&goal_row(k.x, k.y), &g)))]) }));
        let t: Vec<&Row> = r[a].iter().collect();
        let m = [Many::learn(&t, false, false), Many::learn(&t, false, true), Many::learn(&t, true, false), Many::learn(&t, true, true)];
        many.extend(r[b].iter().map(|x| (x.game as u32 + 1000 * b as u32, m.iter().map(|m| -log_nb(x.y, m.mean(x), m.size)).collect::<Vec<_>>())));
        println!("   per side: weights {:.3?}, scatter {}", m[3].b, m[3].size);
    }
    show("Zone of a free kick, each season from the other", &["the same everywhere", "the zone's own count", "smooth curve", "smooth curve and own count"], &place);
    show("Struck at goal, swung in or short, each season from the other", &["league shares", "the zone's own share", "curve and own share, by zone", "curve at the exact spot"], &how);
    let late: Vec<&Strike> = strikes.iter().filter(|s| s.0 >= 2019).collect();
    let early: Vec<&Strike> = strikes.iter().filter(|s| s.0 < 2019).collect();
    let (c, g, h) = (early.iter().filter(|s| s.4).count() as f64 / early.len() as f64, goals(&early), near(&early));
    println!("goal weights: distance {h:.3?}; distance and angle {g:.3?}");
    show("Scored when struck at goal, 2019/20 and 2020/21 from earlier seasons, all leagues of the file", &["league average", "distance", "distance and angle"], &late.iter().enumerate().map(|(i, s)| { let l = |p: f64| -if s.4 { p } else { 1.0 - p }.ln(); (i as u32, vec![l(c), l(sigmoid(dot(&goal_row(s.2, s.3), &h))), l(sigmoid(dot(&goal_row(s.2, s.3), &g)))]) }).collect::<Vec<_>>());
    show("The same, on the two event seasons", &["average of the shot file", "distance", "distance and angle"], &goal);
    show("Free kicks of a side from 60 metres on, each season from the other", &["average", "strength and home", "their fouls in the match", "fouls, strength and home"], &many);

    let who = sets.map(|s| people_of(s.0, book, s.1));
    let past = sets.map(|s| earlier(hits, s.1));
    for (ball, name) in [(Ball::Corner, "corner"), (Ball::Cross, "free kick swung in"), (Ball::Direct, "free kick at goal")] {
        let v = [0, 1].map(|i| takers(sets[i].0, sets[i].1, ball, &who[i], &past[i]));
        let masks: [[bool; TAKER]; 6] = [[false; 4], [true, false, false, false], [true, false, true, false], [true, false, true, true], [true, true, true, false], [true; 4]];
        let mut out = vec![];
        for (a, b) in [(0, 1), (1, 0)] {
            let t: Vec<&Pick<TAKER>> = v[a].iter().collect();
            let w = masks.map(|m| choose(&t, m, 1.0));
            out.extend(v[b].iter().map(|c| (c.game + 1000 * b as u32, w.iter().map(|w| -odds(&c.x, w)[c.hit].ln()).collect::<Vec<_>>())));
        }
        show(&format!("Who takes the {name}: second half from the first, each season learned on the other"), &["anyone", "crosses so far", "and earlier seasons", "and the foot for that side", "crosses, earlier seasons, shots", "and the foot for that side"], &out);
        println!("   learned on both: {:.2?}", choose(&v.iter().flatten().collect::<Vec<_>>(), [true; 4], 1.0));
    }
}

/* ---------- the coming matches ---------- */

/// Which of (crosses, shots, earlier seasons, foot for that side) each kind of taker uses, by the test.
const USED: [[bool; TAKER]; 3] = [[true, false, true, true], [true, false, true, false], [true; TAKER]];
/// Chance curve for a goal: distance only. The angle did not help.
fn scores(b: &[f64], x: f64, y: f64) -> f64 {
    sigmoid(dot(&goal_row(x, y), b))
}

pub struct Dead {
    share: Vec<f64>,
    play: Vec<[f64; 3]>,
    goal: Vec<f64>,
    many: Many,
    /// Real spots by zone: struck at goal (x, y, chance) and swung in.
    pub struck: Vec<Vec<(f64, f64, f64)>>,
    pub swung: Vec<Vec<(f64, f64)>>,
    /// Taker weights: corner, swung in, at goal.
    pub takers: [[f64; TAKER]; 3],
    pub past: HashMap<u32, [f64; 2]>,
}
impl Dead {
    /// `season`: records of earlier seasons count, this one does not.
    pub fn learn(d: &Dataset, sets: [(&[Game], u16); 2], book: &Book, hits: &[Hit], before: &Before, season: u16) -> Dead {
        let k: Vec<Vec<Kick>> = sets.iter().map(|s| kicks(s.0)).collect();
        let all: Vec<Kick> = k.iter().flatten().copied().collect();
        // The pull of the play curve: each season judged with the other.
        let loss = |p: f64| [(0, 1), (1, 0)].iter().map(|(a, b)| { let m = plays(&k[*a], &Play::learn(&k[*a]), p); k[*b].iter().map(|k| -m[zone(k.x, k.y).unwrap()][k.how].ln()).sum::<f64>() }).sum::<f64>();
        let pull = [30.0, 100.0, 300.0, 1000.0, 1e6].into_iter().min_by(|a, b| loss(*a).total_cmp(&loss(*b))).unwrap();
        let strikes = strikes();
        let b = near(&strikes.iter().collect::<Vec<_>>());
        let mut struck = vec![vec![]; ZONES];
        let mut none = vec![];
        // A direct free kick inside the area would be a penalty: such rows are measuring errors.
        let outside = |x: f64, y: f64| x < 88.5 || (y - 34.0).abs() > 20.16;
        for s in &strikes { if let Some(z) = zone(s.2, s.3).filter(|_| outside(s.2, s.3)) { struck[z].push((s.2, s.3, s.5)) } }
        let mut swung = vec![vec![]; ZONES];
        for k in all.iter().filter(|k| k.how == 1) { swung[zone(k.x, k.y).unwrap()].push((k.x, k.y)) }
        for z in 0..ZONES {
            let (x, y) = middle(z);
            if struck[z].is_empty() {
                let x = if outside(x, y) { x } else { 88.4 };
                struck[z].push((x, y, scores(&b, x, y)));
                none.push(z);
            }
            if swung[z].is_empty() { swung[z].push((x, y)) }
        }
        let r: Vec<Row> = (0..2).flat_map(|i| rows(d, sets[i].0, &k[i], sets[i].1, before)).collect();
        let (who, past) = (sets.map(|s| people_of(s.0, book, s.1)), sets.map(|s| earlier(hits, s.1)));
        let takers = [(Ball::Corner, 0), (Ball::Cross, 1), (Ball::Direct, 2)].map(|(ball, u)| {
            let v: Vec<Pick<TAKER>> = (0..2).flat_map(|i| takers(sets[i].0, sets[i].1, ball, &who[i], &past[i])).collect();
            choose(&v.iter().collect::<Vec<_>>(), USED[u], 1.0)
        });
        let goal = struck.iter().map(|v| v.iter().map(|s| scores(&b, s.0, s.1)).sum::<f64>() / v.len() as f64).collect();
        println!("free kicks: play curve pull {pull}, takers of corners {:.2?}, crosses {:.2?}, at goal {:.2?}", takers[0], takers[1], takers[2]);
        let mut play = plays(&all, &Play::learn(&all), pull);
        // Nobody has struck at goal from these zones: they are swung in or played short.
        for z in none { let p = play[z][0] * (1.0 - 1e-6); play[z][0] -= p; play[z][1] += p }
        Dead { share: shares(&all, 1e9), play, goal, many: Many::learn(&r.iter().collect::<Vec<_>>(), true, true), struck, swung, takers, past: earlier(hits, season) }
    }
    /// Where shots at goal come from in general, by column of the pitch.
    pub fn columns(&self) -> [f64; 5] {
        let mut c = [0.0; 5];
        for z in 0..ZONES { c[z % 5] += self.share[z] * self.play[z][0] }
        let all: f64 = c.iter().sum();
        c.map(|x| x / all)
    }
    /// One side of one match, given the fouls expected against it, both log scoring rates, and the
    /// direct free kicks (shots, goals) the match forecast already holds: levels move, shapes stay.
    pub fn side(&self, fouls: f64, rates: [f64; 2], home: bool, direct: [f64; 2]) -> Kicks {
        let n = self.many.mean(&Row { game: 0, y: 0.0, fouls, x: [rates[0], rates[1], home as u8 as f64] });
        let expected: Vec<f64> = self.share.iter().map(|s| s * n).collect();
        let p: Vec<f64> = self.play.iter().map(|p| p[0]).collect();
        let by = crate::hands::move_to(&p, &expected, direct[0] / n);
        let play: Vec<[f64; 3]> = self.play.iter().map(|p| { let d = sigmoid(crate::craft::logit(p[0]) + by); let rest = (1.0 - d) / (p[1] + p[2]); [d, p[1] * rest, p[2] * rest] }).collect();
        let shots: Vec<f64> = expected.iter().zip(&play).map(|(e, p)| e * p[0]).collect();
        let up = crate::hands::move_to(&self.goal, &shots, direct[1] / direct[0]);
        Kicks { goal: self.goal.iter().map(|g| sigmoid(crate::craft::logit(*g) + up)).collect(), expected, play, moved: [by, up], gap: 0.0 }
    }
}

/// Free kicks of one side in one coming match, by zone.
pub struct Kicks {
    pub expected: Vec<f64>,
    pub play: Vec<[f64; 3]>,
    pub goal: Vec<f64>,
    /// Shift in log odds of a shot and of a goal that meets the match forecast.
    pub moved: [f64; 2],
    /// Log of the side's expected goals over its expected other shots in this match.
    pub gap: f64,
}
impl Kicks {
    /// Zone weights of a free kick struck at goal that went in, or did not.
    pub fn struck(&self, scored: bool) -> Vec<f64> {
        (0..ZONES).map(|z| self.expected[z] * self.play[z][0] * if scored { self.goal[z] } else { 1.0 - self.goal[z] }).collect()
    }
    pub fn swung(&self) -> Vec<f64> {
        (0..ZONES).map(|z| self.expected[z] * self.play[z][1]).collect()
    }
    /// Metres from the goal of a free kick struck at goal: 5, 25, 50, 75 and 95%.
    pub fn distance(&self, d: &Dead) -> [f64; 5] {
        let mut v: Vec<(f64, f64)> = (0..ZONES).flat_map(|z| { let w = self.expected[z] * self.play[z][0] / d.struck[z].len() as f64; d.struck[z].iter().map(move |s| (view(s.0, s.1).0, w)) }).collect();
        v.sort_by(|a, b| a.0.total_cmp(&b.0));
        let all: f64 = v.iter().map(|x| x.1).sum();
        let mut out = [0.0; 5];
        let (mut sum, mut k) = (0.0, 0);
        for (x, w) in v {
            sum += w / all;
            while k < 5 && sum >= [0.05, 0.25, 0.5, 0.75, 0.95][k] - 1e-12 { out[k] = x; k += 1 }
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn the_zones_cover_the_last_45_metres_once() {
        assert!(((0..ZONES).map(area).sum::<f64>() - 45.0 * 68.0).abs() < 1e-9);
        assert_eq!((zone(59.9, 30.0), zone(60.0, 0.0), zone(104.9, 68.0), zone(90.0, 34.0)), (None, Some(0), Some(24), Some(22)));
        for z in 0..ZONES { let (x, y) = middle(z); assert_eq!(zone(x, y), Some(z)) }
    }
    #[test]
    fn a_right_footer_bends_in_from_the_left() {
        assert_eq!((bends(Some(false), 0.0), bends(Some(false), 68.0), bends(Some(true), 68.0), bends(None, 0.0)), (1.0, -1.0, 1.0, 0.0));
    }
    #[test]
    fn earlier_records_never_hold_the_season_itself() {
        let h = |season| Hit { season, date: 0, game: 0, club: 1, player: 7, helper: 0, minute: 1, way: DIRECT as u8, contact: None, counter: false };
        assert_eq!(earlier(&[h(2016), h(2017), h(2018)], 2017).get(&7), Some(&[0.0, 1.0]));
    }
}
