// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! Round four: what may be added to the frozen goal model. Nothing here edits a frozen file; the
//! frozen filter learns the same matches with their chances told in goals first, and one number per
//! division follows the goal level after the model. Rules: docs/model/candidates.md.
use crate::backtest::{Said, Slate, run_dynamic};
use crate::data::{CH, Dataset, Fixture, Match, PL};
use crate::experts::dynamic::{Config, Dynamic};
use crate::facts::Book;
use crate::inplay::{Moments, Reactions, moments};
use crate::lab::{Lab, Tried, grouped};
use crate::layers::{self, Rates};
use crate::score::{Grid, N, Shape};
use crate::util::HashMap;
use rayon::prelude::*;

/// Which corrections are on when a match is told to the filters.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Parts {
    /// Goals per shot on target counted apart where the file changes its definition.
    pub targets: bool,
    /// Penalties out of xG where they are known.
    pub no_pens: bool,
    /// Goals and chances divided by what the course of the match was worth.
    pub course: bool,
    /// Domestic cups between clubs of the three divisions.
    pub cups: bool,
    /// This season's xG file keeps its own goals per xG.
    pub own_rate: bool,
}
/// This season's file starts from one goal per xG, with the weight of this many goals.
const NEW_FILE: f64 = 100.0;
/// A cup tie counts for this part of a league match.
const CUP: f64 = 0.5;

/// A cup tie over 90 minutes.
#[derive(Clone, Copy)]
pub struct Tie {
    pub f: Fixture,
    pub goals: [f64; 2],
}
/// Everything the corrections read besides the matches themselves.
pub struct Extra {
    /// xG without penalties by (season, home, away), Premier League 2014/15 on, and this season both divisions.
    pub no_pens: HashMap<(u16, u16, u16), [f32; 2]>,
    /// What the course of each Premier League match was worth to each side, one on average.
    pub worth: HashMap<(u16, u16, u16), [f64; 2]>,
    pub ties: Vec<Tie>,
}

/// Goals per unit of evidence, from past rows only.
#[derive(Clone, Copy)]
struct Rate(f64, f64);
impl Rate {
    fn per(&self) -> f64 { self.0 / self.1 }
    fn add(&mut self, goals: f64, made: f64) { self.0 += goals; self.1 += made }
}

/// Tells league matches, in date order, in goals.
#[derive(Clone)]
pub struct Teller {
    parts: Parts,
    land: usize,
    target: [Rate; 2],
    understat: Rate,
    no_pens: Rate,
    now: Rate,
    /// What the filter itself will multiply xG by; divided out beforehand.
    own: Rate,
}
impl Teller {
    pub fn new(parts: Parts, land: usize) -> Teller {
        Teller { parts, land, target: [Rate(260.0, 860.0); 2], understat: Rate(260.0, 260.0), no_pens: Rate(260.0, 240.0), now: Rate(NEW_FILE, NEW_FILE), own: Rate(260.0, 260.0) }
    }
    /// The file counted more shots as on target before 2013/14 in England, and in 2006/07 in Germany.
    fn era(&self, f: &Fixture) -> usize {
        match self.land { 0 => (f.season < 2013) as usize, 3 => (f.season == 2006) as usize, _ => 0 }
    }
    /// The match as the filters should hear it. `None` for `xg` lets the filter use its own rule.
    pub fn tell(&mut self, m: &Match, x: &Extra) -> Match {
        let mut out = *m;
        let goals = [m.hg as f64, m.ag as f64];
        let key = (m.f.season, m.f.home, m.f.away);
        let p = self.parts;
        let mut made: Option<[f64; 2]> = None;
        let sum = |v: [f32; 2]| (v[0] + v[1]) as f64;
        let plain = x.no_pens.get(&key).filter(|_| p.no_pens && self.land == 0);
        if let (Some(v), Some(_)) = (plain, m.xg) {
            // Without penalties, shared evenly over the rest: all goals per plain xG.
            let r = if m.f.season == 2026 { &mut self.now } else { &mut self.no_pens };
            made = Some(v.map(|q| q as f64 * r.per()));
            r.add(goals[0] + goals[1], sum(*v));
        } else if let Some(v) = m.xg {
            if p.own_rate && m.f.season == 2026 {
                made = Some(v.map(|q| q as f64 * self.now.per()));
                self.now.add(goals[0] + goals[1], sum(v));
            } else {
                made = Some(v.map(|q| q as f64 * self.understat.per()));
                if m.f.comp == PL { self.understat.add(goals[0] + goals[1], sum(v)) }
            }
        }
        if let Some(s) = m.stats.filter(|_| p.targets) {
            let e = self.era(&m.f);
            if made.is_none() { made = Some(s.on_target.map(|q| q as f64 * self.target[e].per())) }
            if m.f.comp == PL { self.target[e].add(goals[0] + goals[1], sum(s.on_target)) }
        }
        if let (Some(w), Some(v)) = (x.worth.get(&key).filter(|_| p.course && self.land == 0), &mut made) {
            for i in 0..2 { v[i] /= w[i] }
        }
        // Rows with shots alone keep the filter's own rule unless a correction speaks.
        if let Some(v) = made {
            let k = self.own.per();
            let told = v.map(|q| (q / k) as f32);
            out.xg = Some(told);
            if m.f.comp == PL { self.own.add(goals[0] + goals[1], sum(told)) }
        }
        out
    }
    /// The same for the filter that counts goals only: its goals, divided by the course of the match.
    pub fn plain(&self, m: &Match, x: &Extra, own: &mut Goals) -> Match {
        let mut out = *m;
        let w = x.worth.get(&(m.f.season, m.f.home, m.f.away)).filter(|_| self.parts.course && self.land == 0).copied().unwrap_or([1.0; 2]);
        let k = own.0.per();
        let told = [0, 1].map(|i| ([m.hg, m.ag][i] as f64 / w[i] / k) as f32);
        out.xg = Some(told);
        if m.f.comp == PL { own.0.add((m.hg + m.ag) as f64, (told[0] + told[1]) as f64) }
        out
    }
}
/// The multiplier the goals-only filter keeps for itself.
#[derive(Clone)]
pub struct Goals(Rate);
impl Default for Goals {
    fn default() -> Goals { Goals(Rate(260.0, 260.0)) }
}

/// One filter that follows a league with the corrections on.
#[derive(Clone)]
pub struct Follower {
    pub e: Dynamic,
    slow: bool,
    t: Teller,
    own: Goals,
    row: usize,
    tie: usize,
}
impl Follower {
    pub fn new(c: Config, parts: Parts, land: usize, d: &Dataset) -> Follower {
        let slow = c.goal_weight == 1.0;
        // Goals told through the chance slot weigh the same: one goal is one goal.
        let c = if slow && parts.course { Config { goal_weight: 0.0, ..c } } else { c };
        Follower { e: Dynamic::new(c, d), slow, t: Teller::new(parts, land), own: Goals::default(), row: 0, tie: 0 }
    }
    /// Learns everything played before `day`.
    pub fn advance(&mut self, d: &Dataset, x: &Extra, day: i32) {
        let rows = d.as_of(day).matches();
        while self.row < rows.len() {
            let m = rows[self.row];
            self.row += 1;
            self.cups(x, m.f.date);
            let told = if self.slow {
                if self.t.parts.course { let mut own = self.own.clone(); let m = self.t.plain(&m, x, &mut own); self.own = own; m } else { m }
            } else {
                self.t.tell(&m, x)
            };
            self.e.follow(&[told], m.f.date);
        }
        self.cups(x, day);
        self.e.follow(&[], day);
    }
    fn cups(&mut self, x: &Extra, day: i32) {
        if !self.t.parts.cups || self.t.land != 0 { return }
        while self.tie < x.ties.len() && x.ties[self.tie].f.date < day {
            let t = x.ties[self.tie];
            self.tie += 1;
            // Both must have played in a division we follow; only strengths are learned.
            let known = |c: u16| self.e.p[c as usize * (2 * self.e.clubs + 6) + c as usize] > 0.0;
            if self.row > 0 && known(t.f.home) && known(t.f.away) {
                self.e.follow(&[], t.f.date);
                for away in [false, true] { observe(&mut self.e, &t.f, away, t.goals[away as usize], CUP) }
            }
        }
    }
}
/// One count seen by the filter outside its league, with weight `s`: the filter's own rule, on its
/// public state, without moving a club to another division.
fn observe(e: &mut Dynamic, f: &Fixture, away: bool, y: f64, s: f64) {
    let (n, d) = (e.clubs, 2 * e.clubs + 6);
    let (own, opp) = if away { (f.away, f.home) } else { (f.home, f.away) };
    let edge = if f.neutral { 0.5 } else if away { 0.0 } else { 1.0 };
    let c = [(2 * n + f.comp as usize, 1.0), (2 * n + 3 + f.comp as usize, edge), (own as usize, 1.0), (n + opp as usize, 1.0)];
    let (m, v) = e.mean_var(f, away);
    let mut eta = m;
    for _ in 0..20 {
        let l = eta.exp();
        let step = ((m - eta) / v + s * (y - l)) / (1.0 / v + s * l);
        eta += step.clamp(-0.5, 0.5);
        if step.abs() < 1e-9 { break }
    }
    let post = 1.0 / (1.0 / v + s * eta.exp());
    let u: Vec<f64> = (0..d).map(|i| c.iter().map(|(j, w)| e.p[j * d + i] * w).sum()).collect();
    let (gain, cut) = ((eta - m) / v, (1.0 - post / v) / v);
    for i in 0..d {
        e.x[i] += gain * u[i];
        let k = cut * u[i];
        if k != 0.0 { e.p[i * d..(i + 1) * d].iter_mut().zip(&u).for_each(|(q, uj)| *q -= k * uj) }
    }
}

/// Walk-forward run of one channel over one country.
fn run(d: &Dataset, s: &[Slate], c: Config, parts: Parts, land: usize, x: &Extra) -> Vec<Said> {
    let mut e = Follower::new(c, parts, land, d);
    let mut out = vec![Said::default(); s.len()];
    let mut i = 0;
    while i < s.len() {
        let day = s[i].f.date;
        let j = i + s[i..].iter().take_while(|q| q.f.date == day).count();
        e.advance(d, x, day);
        for q in &s[i..j] { e.e.enter(&q.f) }
        for k in i..j {
            let (rates, var) = e.e.predict(&s[k].f);
            out[k] = Said { rates, rho: -0.05, var };
        }
        i = j;
    }
    out
}
/// Both channels over all countries: log rates, and the filter's variance.
pub fn channels(lab: &Lab, parts: Parts, x: &Extra) -> (Vec<Rates>, Vec<Vec<f64>>) {
    let jobs: Vec<(usize, usize)> = (0..2).flat_map(|c| (0..lab.lands.len()).map(move |l| (c, l))).collect();
    let said: Vec<Vec<Said>> = jobs.par_iter().map(|(c, l)| run(&lab.lands[*l].d, &lab.lands[*l].slate, layers::channels()[*c].1, parts, *l, x)).collect();
    let n = lab.lands.len();
    let ch = (0..2).map(|c| lab.keys.iter().map(|k| said[c * n + k.land][k.at].rates).collect()).collect();
    let var = (0..2).map(|c| lab.keys.iter().map(|k| said[c * n + k.land][k.at].var).collect()).collect();
    (ch, var)
}

impl Extra {
    pub fn load(d: &Dataset, slate: &[Slate]) -> Extra {
        Extra { no_pens: no_pens(d), worth: worth(d, slate), ties: ties(d) }
    }
    pub fn none() -> Extra {
        Extra { no_pens: HashMap::default(), worth: HashMap::default(), ties: vec![] }
    }
}
/// xG without penalties: the shot file up to 2021, and this season's file.
fn no_pens(d: &Dataset) -> HashMap<(u16, u16, u16), [f32; 2]> {
    let mut out: HashMap<(u16, u16, u16), [f32; 2]> = HashMap::default();
    let t = crate::data::Table::read_if("shots-1421/shots_dataset_cleaned.csv", |c, r| r.get(c["lega"]) == Some("Premier League"));
    let mut seen = std::collections::HashSet::new();
    for r in &t.rows {
        if !seen.insert(t.s(r, "id").to_string()) { continue }
        let (Some(h), Some(a)) = (d.clubs.get(t.s(r, "h_team")), d.clubs.get(t.s(r, "a_team"))) else { continue };
        let e = out.entry((t.n(r, "season").unwrap() as u16, h, a)).or_default();
        if t.s(r, "situation") != "Penalty" { e[(t.s(r, "h_a") == "a") as usize] += t.n(r, "xG Understat").unwrap() as f32 }
    }
    let t = crate::data::Table::read("nightly/match-xg.csv");
    for r in &t.rows {
        if let (Some(h), Some(a), Some(x), Some(y)) = (d.clubs.get(t.s(r, "home")), d.clubs.get(t.s(r, "away")), t.n(r, "home_model_xg_non_penalty"), t.n(r, "away_model_xg_non_penalty")) {
            out.insert((2026, h, a), [x as f32, y as f32]);
        }
    }
    out
}
/// What the course of a match was worth to each side: the average multiplier it played under, for the
/// score and for men sent off. Multipliers for a season come from the seasons before it.
fn worth(d: &Dataset, slate: &[Slate]) -> HashMap<(u16, u16, u16), [f64; 2]> {
    let m = moments(d);
    let said = run_dynamic(d, slate, layers::channels()[0].1);
    let seasons: Vec<u16> = (2013..=2026).collect();
    let parts: Vec<Vec<((u16, u16, u16), [f64; 2])>> = seasons.par_iter().map(|y| {
        let r = Reactions::learn(slate, &said, &m, |s| s < *y);
        let of = |k: &Moments| r.worth(k);
        // One on average over the seasons it was learned from.
        let past: Vec<f64> = slate.iter().filter(|s| s.f.comp == PL && s.f.season < *y).filter_map(|s| m.get(&(s.f.season, s.f.home, s.f.away)).filter(|k| k.whole(s.score))).flat_map(of).collect();
        let usual = crate::util::mean(&past);
        slate.iter().filter(|s| s.f.season == *y).filter_map(|s| { let k = (s.f.season, s.f.home, s.f.away); m.get(&k).filter(|q| q.whole(s.score)).map(|q| (k, of(q).map(|v| v / usual))) }).collect()
    }).collect();
    parts.into_iter().flatten().collect()
}
/// FA Cup and League Cup ties between clubs of our divisions, 90 minutes only.
fn ties(d: &Dataset) -> Vec<Tie> {
    use crate::data::Table;
    let g = Table::read_if("transfermarkt/games.csv", |c, r| ["FAC", "CGB"].contains(&&r[c["competition_id"]]));
    let ids: std::collections::HashSet<String> = g.rows.iter().map(|r| g.s(r, "game_id").to_string()).collect();
    let e = Table::read_if("transfermarkt/game_events.csv", |c, r| &r[c["type"]] == "Goals" && ids.contains(&r[c["game_id"]]));
    let mut made: HashMap<(&str, &str), f64> = HashMap::default();
    for r in e.rows.iter().filter(|r| e.n(r, "minute").is_some_and(|m| m <= 90.0)) { *made.entry((e.s(r, "game_id"), e.s(r, "club_id"))).or_default() += 1.0 }
    // The division of a club in a season is known before it starts.
    let mut comp: HashMap<(u16, u16), u8> = HashMap::default();
    for m in d.judge_rows() { comp.insert((m.f.season, m.f.home), m.f.comp); }
    let mut out: Vec<Tie> = g.rows.iter().filter_map(|r| {
        let (h, a) = (d.clubs.get(g.s(r, "home_club_name"))?, d.clubs.get(g.s(r, "away_club_name"))?);
        let season: u16 = g.s(r, "season").parse().ok()?;
        let (x, y) = (*comp.get(&(season, h))?, *comp.get(&(season, a))?);
        let f = Fixture { date: crate::util::day(g.s(r, "date"))?, season, comp: x.min(y), home: h, away: a, mw: 0, playoff: false, neutral: g.s(r, "stadium").contains("Wembley") && !(season == 2017) };
        let of = |k: &str| made.get(&(g.s(r, "game_id"), g.s(r, k))).copied().unwrap_or(0.0);
        let goals = [of("home_club_id"), of("away_club_id")];
        // A score with goals but none on the list is a tie without its events.
        let told = g.n(r, "home_club_goals").unwrap_or(0.0) + g.n(r, "away_club_goals").unwrap_or(0.0);
        (goals[0] + goals[1] > 0.0 || told == 0.0).then_some(Tie { f, goals })
    }).collect();
    out.sort_by_key(|t| (t.f.date, t.f.home));
    out
}

// ---------------------------------------------------------------------------------------------
// The goal level and the home edge of a division, followed after the model.

/// Start variance of a season, part carried over the summer, and drift per day.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Pace {
    pub start: f64,
    pub carry: f64,
    pub drift: f64,
}
pub fn paces() -> Vec<Option<Pace>> {
    let mut v = vec![None];
    for start in [0.0005, 0.001, 0.002, 0.004] { for carry in [0.25, 0.5, 0.75] { for drift in [0.0, 5e-6, 2e-5] { v.push(Some(Pace { start, carry, drift })) } } }
    v
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum What { Goals, Edge }

/// A number in logs, known up to a variance, that follows the matches played.
#[derive(Clone, Copy, Debug, PartialEq, serde::Serialize)]
pub struct Level {
    pub mean: f64,
    pub var: f64,
    pub day: i32,
    pub season: u16,
}
impl Default for Level {
    fn default() -> Level { Level { mean: 0.0, var: 0.0, day: 0, season: 0 } }
}
impl Level {
    pub fn to(&mut self, p: &Pace, season: u16, day: i32) {
        if season > self.season {
            (self.mean, self.var) = (self.mean * p.carry, self.var * p.carry * p.carry + p.start);
            self.season = season;
        } else if self.day > 0 {
            self.var += p.drift * (day - self.day).max(0) as f64;
        }
        self.day = self.day.max(day);
    }
    /// Learns goals scored against goals forecast without the level, home and away.
    pub fn learn(&mut self, what: What, real: [f64; 2], said: [f64; 2]) {
        if self.var <= 0.0 { return }
        let w = match what { What::Goals => [1.0, 1.0], What::Edge => [0.5, -0.5] };
        let mut l = self.mean;
        let mut h = 0.0;
        for _ in 0..20 {
            let e = [0, 1].map(|i| said[i] * (w[i] * l).exp());
            h = 1.0 / self.var + w[0] * w[0] * e[0] + w[1] * w[1] * e[1];
            let step = ((self.mean - l) / self.var + w[0] * (real[0] - e[0]) + w[1] * (real[1] - e[1])) / h;
            l += step.clamp(-0.3, 0.3);
            if step.abs() < 1e-10 { break }
        }
        (self.mean, self.var) = (l, 1.0 / h);
    }
}
/// The level of its division on the morning of every match, before that day's results.
pub fn levels(lab: &Lab, r: &Rates, what: What, p: &Pace) -> Vec<Level> {
    let mut by: HashMap<(usize, u8), Vec<usize>> = HashMap::default();
    for (i, k) in lab.keys.iter().enumerate() { by.entry((k.land, lab.slate(k).f.comp)).or_default().push(i) }
    let mut out = vec![Level::default(); r.len()];
    for v in by.values_mut() {
        v.sort_by_key(|i| lab.slate(&lab.keys[*i]).f.date);
        let mut l = Level::default();
        for day in v.chunk_by(|a, b| lab.slate(&lab.keys[*a]).f.date == lab.slate(&lab.keys[*b]).f.date) {
            let f = lab.slate(&lab.keys[day[0]]).f;
            l.to(p, f.season, f.date);
            let (mut real, mut said) = ([0.0; 2], [0.0; 2]);
            for i in day {
                out[*i] = l;
                let s = lab.slate(&lab.keys[*i]).score;
                for k in 0..2 { real[k] += [s.0, s.1][k] as f64; said[k] += r[*i][k].exp() }
            }
            l.learn(what, real, said);
        }
    }
    out
}

/// Doubt in the score grid: one shared by both sides, and one of each side's own.
pub fn cast(r: [f64; 2], shared: f64, own: f64, s: Shape) -> Grid {
    const Z: [(f64, f64); 3] = [(-1.732_050_807_568_877_2, 1.0 / 6.0), (0.0, 2.0 / 3.0), (1.732_050_807_568_877_2, 1.0 / 6.0)];
    if shared <= 0.0 && own <= 0.0 { return Grid::of(r[0].exp(), r[1].exp(), s) }
    let one = [(0.0, 1.0)];
    let (zs, zo): (&[(f64, f64)], &[(f64, f64)]) = (if shared > 0.0 { &Z } else { &one }, if own > 0.0 { &Z } else { &one });
    let (a, b) = (shared.max(0.0).sqrt(), own.max(0.0).sqrt());
    let mut out = Grid([0.0; N * N]);
    for (z, w) in zs { for (x, u) in zo { for (y, v) in zo {
        let g = Grid::of((r[0] + a * z + b * x - (shared + own) / 2.0).exp(), (r[1] + a * z + b * y - (shared + own) / 2.0).exp(), s);
        out.0.iter_mut().zip(&g.0).for_each(|(o, p)| *o += w * u * v * p);
    } } }
    out
}

/// Rates and doubt after a level: total goals, or the edge of the home side.
pub fn with(r: &Rates, l: &[Level], what: What) -> (Rates, Vec<f64>) {
    (r.iter().zip(l).map(|(r, l)| match what {
        What::Goals => r.map(|x| x + l.mean + l.var / 2.0),
        What::Edge => [r[0] + l.mean / 2.0 + l.var / 8.0, r[1] - l.mean / 2.0 + l.var / 8.0],
    }).collect(), l.iter().map(|l| if what == What::Goals { l.var } else { 0.0 }).collect())
}

// ---------------------------------------------------------------------------------------------
// Candidate 135: the level, and a pull of the totals towards the division's average.

/// The pace candidate 103 chose for each season when it ran. Written down, not chosen again.
pub fn pace(season: u16) -> Pace {
    let carry = match season { ..=2008 => 0.25, 2009 => 0.75, 2010..=2015 => 0.5, 2016..=2022 => 0.25, _ => 0.5 };
    Pace { start: 0.0005, carry, drift: 0.0 }
}
/// The level of its division on the morning of every match, each season at its own pace.
pub fn paced(lab: &Lab, r: &Rates) -> Vec<Level> {
    let all: Vec<(Pace, Vec<Level>)> = [0.25, 0.5, 0.75].iter().map(|c| { let p = Pace { start: 0.0005, carry: *c, drift: 0.0 }; (p, levels(lab, r, What::Goals, &p)) }).collect();
    lab.keys.iter().enumerate().map(|(i, k)| all.iter().find(|x| x.0 == pace(k.season)).unwrap().1[i]).collect()
}
/// How far totals of a division are pulled: `slope` below one brings them nearer to `mid`, its average
/// log total.
#[derive(Clone, Copy, Debug, serde::Serialize)]
pub struct Pull { pub slope: f64, pub mid: f64 }
impl Pull {
    /// What both rates are moved by, in logs.
    pub fn shift(&self, r: [f64; 2]) -> f64 { (self.slope - 1.0) * ((r[0].exp() + r[1].exp()).ln() - self.mid) }
}
/// The pull of one division for a season, from the seasons before it. A division starts at "nothing is
/// wrong" and moves towards its own record as far as that record is sure.
pub fn pull(lab: &Lab, r: &Rates, season: u16, of: (usize, u8)) -> Option<Pull> {
    let t = |i: usize| (r[i][0].exp() + r[i][1].exp()).ln();
    let mut by: std::collections::BTreeMap<(usize, u8), Vec<usize>> = Default::default();
    for (i, k) in lab.keys.iter().enumerate().filter(|x| x.1.season < season) { by.entry((k.land, lab.slate(k).f.comp)).or_default().push(i) }
    let list: Vec<((usize, u8), f64, f64, f64)> = by.iter().filter_map(|(q, on)| {
        let seasons: std::collections::BTreeSet<u16> = on.iter().map(|i| lab.keys[*i].season).collect();
        if seasons.len() < 5 { return None }
        let mid = crate::util::mean(&on.iter().map(|i| t(*i)).collect::<Vec<_>>());
        let (b, v) = line(&on.iter().map(|i| { let s = lab.slate(&lab.keys[*i]).score; (t(*i) - mid, mid, (s.0 + s.1) as f64) }).collect::<Vec<_>>())?;
        Some((*q, b, v, mid))
    }).collect();
    let own = list.iter().find(|x| x.0 == of)?;
    if list.len() < 2 { return None }
    let mut width = 0.0f64;
    for _ in 0..500 {
        let w: Vec<f64> = list.iter().map(|x| 1.0 / (x.2 + width)).collect();
        let q: f64 = list.iter().zip(&w).map(|(x, w)| w * (x.1 - 1.0).powi(2)).sum();
        let next = (width + (q - list.len() as f64) / w.iter().sum::<f64>()).max(0.0);
        let done = (next - width).abs() < 1e-10;
        width = next;
        if done { break }
    }
    let slope = if width > 1e-9 { (own.1 / own.2 + 1.0 / width) / (1.0 / own.2 + 1.0 / width) } else { 1.0 };
    Some(Pull { slope, mid: own.3 })
}
/// Poisson line of real totals on the forecast's distance from the average: slope and its variance.
fn line(v: &[(f64, f64, f64)]) -> Option<(f64, f64)> {
    let (mut a, mut b, mut h) = (0.0, 1.0, [0.0; 3]);
    for _ in 0..50 {
        let mut g = [0.0; 2];
        h = [0.0; 3];
        for (x, m, y) in v { let e = (a + m + b * x).exp(); g[0] += y - e; g[1] += (y - e) * x; h[0] += e; h[1] += e * x; h[2] += e * x * x }
        let det = h[0] * h[2] - h[1] * h[1];
        if det <= 0.0 { return None }
        let s = [(h[2] * g[0] - h[1] * g[1]) / det, (h[0] * g[1] - h[1] * g[0]) / det];
        a += s[0]; b += s[1];
        if s[0].abs() + s[1].abs() < 1e-10 { break }
    }
    Some((b, h[0] / (h[0] * h[2] - h[1] * h[1])))
}

/// The two challengers of version 3, for one English division: the level as it stands after the last
/// match on file, and the pull learned from the seasons before. Neither is used in any forecast.
#[derive(Clone, Copy, Debug, serde::Serialize)]
pub struct Challenger { pub competition: u8, pub level: Level, pub pull: Pull }
pub fn challengers(lab: &Lab, r: &Rates) -> [Challenger; 2] {
    [PL, CH].map(|comp| {
        let mut on: Vec<usize> = (0..lab.keys.len()).filter(|i| { let k = &lab.keys[*i]; k.land == 0 && lab.slate(k).f.comp == comp }).collect();
        on.sort_by_key(|i| lab.slate(&lab.keys[*i]).f.date);
        let mut level = Level::default();
        for day in on.chunk_by(|a, b| lab.slate(&lab.keys[*a]).f.date == lab.slate(&lab.keys[*b]).f.date) {
            let f = lab.slate(&lab.keys[day[0]]).f;
            level.to(&pace(f.season), f.season, f.date);
            let (mut real, mut said) = ([0.0; 2], [0.0; 2]);
            for i in day { let s = lab.slate(&lab.keys[*i]).score; for k in 0..2 { real[k] += [s.0, s.1][k] as f64; said[k] += r[*i][k].exp() } }
            level.learn(What::Goals, real, said);
        }
        let season = lab.slate(&lab.keys[*on.last().unwrap()]).f.season;
        Challenger { competition: comp, level, pull: pull(lab, r, season, (0, comp)).unwrap() }
    })
}
impl Challenger {
    /// The score grid of a match with the level, and with the pull as well.
    pub fn grid(&self, r: [f64; 2], shape: Shape, pull: bool) -> Grid {
        let s = self.level.mean + self.level.var / 2.0 + if pull { self.pull.shift(r) } else { 0.0 };
        cast(r.map(|x| x + s), self.level.var, 0.0, shape)
    }
}

/// Candidate 135, run once as registered in docs/model/totals.md: the past seasons first, and the blind
/// matches only if those pass.
pub fn registered() {
    let step = |lab: &Lab, seasons: std::ops::RangeInclusive<u16>, name: &str| -> [(f64, f64, f64, f64); 3] {
        let model = fit(lab);
        let r = &model.rates;
        let on: Vec<usize> = (0..lab.keys.len()).filter(|i| { let k = &lab.keys[*i]; k.outer && k.land == 0 && seasons.contains(&k.season) }).collect();
        let level = paced(lab, r);
        let mut pulls: HashMap<(u16, u8), Option<Pull>> = HashMap::default();
        for y in seasons.clone() { for c in [PL, CH] { pulls.insert((y, c), pull(lab, r, y, (0, c))); } }
        let grid = |i: usize, a: bool, b: bool| {
            let k = &lab.keys[i];
            let s = if b { pulls[&(k.season, lab.slate(k).f.comp)].map_or(0.0, |p| p.shift(r[i])) } else { 0.0 };
            let (m, v) = if a { (level[i].mean + level[i].var / 2.0, level[i].var) } else { (0.0, 0.0) };
            cast(r[i].map(|x| x + s + m), v, 0.0, model.shapes[&k.season])
        };
        println!("== {name}: {} matches", on.len());
        for c in [PL, CH] { println!("   {} pulls {}", if c == PL { "Premier League" } else { "Championship" }, seasons.clone().map(|y| format!("{y} {}", pulls[&(y, c)].map_or("none".into(), |p| format!("{:.2}", p.slope)))).collect::<Vec<_>>().join(", ")) }
        let real = |i: usize| { let s = lab.slate(&lab.keys[i]).score; (s.0 + s.1) as f64 };
        let over = |g: &Grid, k: usize| (0..N * N).filter(|c| c / N + c % N > k).map(|c| g.0[c]).sum::<f64>();
        let l = |p: f64, y: bool| -(if y { p } else { 1.0 - p }).ln();
        let g: Vec<[Grid; 4]> = on.par_iter().map(|i| [grid(*i, false, false), grid(*i, true, false), grid(*i, false, true), grid(*i, true, true)]).collect();
        let part = |who: Option<u8>, a: usize, b: usize| -> (f64, f64, f64, f64) {
            let v: Vec<usize> = (0..on.len()).filter(|j| who.is_none_or(|c| lab.slate(&lab.keys[on[*j]]).f.comp == c)).collect();
            let of = |f: &dyn Fn(usize, usize) -> f64| grouped(v.iter().map(|j| (lab.keys[on[*j]].group, f(*j, b) - f(*j, a))));
            let j = |x: usize, k: usize| lab.judge(&lab.keys[on[x]], &g[x][k]);
            let (e, w, o) = (of(&|x, k| j(x, k).exact_loss()), of(&|x, k| j(x, k).log_loss()), of(&|x, k| l(over(&g[x][k], 2), real(on[x]) > 2.5)));
            let ci = |q: (f64, f64)| format!("{:+.5} [{:+.5}, {:+.5}]", q.0, q.0 - 1.96 * q.1, q.0 + 1.96 * q.1);
            let m: Vec<f64> = v.iter().map(|x| real(on[*x]) - g[*x][b].means().iter().sum::<f64>()).collect();
            let (said, hit): (Vec<f64>, Vec<bool>) = v.iter().map(|x| (over(&g[*x][b], 2), real(on[*x]) > 2.5)).unzip();
            let s = slope(&said, &hit, &v.iter().map(|x| lab.keys[on[*x]].group).collect::<Vec<_>>());
            println!("      {:<15} n {:>5} | exact {} p {:.1e} | 1X2 {} | over 2.5 {} | after: goals real less said {:+.3}, over 2.5 said {:.3} came {:.3} slope {:.2} [{:.2}, {:.2}]", match who { None => "both", Some(PL) => "Premier League", _ => "Championship" }, v.len(), ci(e), crate::lab::p_value(e.0 / e.1), ci(w), ci(o),
                crate::util::mean(&m), crate::util::mean(&said), hit.iter().filter(|h| **h).count() as f64 / hit.len() as f64, s.0, s.0 - 1.96 * s.1, s.0 + 1.96 * s.1);
            (e.0, e.0 + 1.96 * e.1, w.0.max(-1.0), w.0 + 1.96 * w.1)
        };
        let mut out = [(0.0, 0.0, 0.0, 0.0); 3];
        for (n, b) in [("level alone against none", 1), ("pull alone against none", 2), ("level and pull against none", 3)] {
            println!("   {n}");
            out[b - 1] = part(None, 0, b);
            part(Some(PL), 0, b);
            part(Some(CH), 0, b);
        }
        println!("   level and pull against level alone");
        let o = grouped((0..on.len()).map(|x| (lab.keys[on[x]].group, l(over(&g[x][3], 2), real(on[x]) > 2.5) - l(over(&g[x][1], 2), real(on[x]) > 2.5))));
        println!("      over 2.5 {:+.5} [{:+.5}, {:+.5}]", o.0, o.0 - 1.96 * o.1, o.0 + 1.96 * o.1);
        for (c, n) in [(PL, "Premier League"), (CH, "Championship")] { let o = grouped((0..on.len()).filter(|x| lab.slate(&lab.keys[on[*x]]).f.comp == c).map(|x| (lab.keys[on[x]].group, l(over(&g[x][3], 2), real(on[x]) > 2.5) - l(over(&g[x][1], 2), real(on[x]) > 2.5)))); println!("      {n} {:+.5} [{:+.5}, {:+.5}]", o.0, o.0 - 1.96 * o.1, o.0 + 1.96 * o.1) }
        println!("   RULES: level, exact-score loss {}; pull, over 2.5 {}", if out[0].0 <= 0.0 { "does not rise" } else { "RISES" }, if o.0 < 0.0 { "falls" } else { "DOES NOT FALL" });
        out
    };
    let past = step(&Lab::new(), 2012..=2024, "past seasons, 2012/13 to 2024/25");
    let q = past[2];
    let pass = q.0 <= 0.0 && q.1 <= 0.0003 && q.2 <= 0.0 && q.3 <= 0.0003;
    println!("PAST SEASONS: {}", if pass { "passed" } else { "FAILED, the blind part is not opened" });
    if pass { step(&Lab::release(), 2025..=2026, "blind part, 2025/26 and 2026/27 to 20 December"); }
}

// ---------------------------------------------------------------------------------------------
// Judging.

/// Forecast grids of every match of the lab.
pub type Grids = Vec<Grid>;
pub fn judged(lab: &Lab, g: &Grids) -> Tried {
    Tried { j: lab.keys.par_iter().zip(g).map(|(k, g)| lab.judge(k, g)).collect() }
}
pub fn grids(lab: &Lab, f: &(dyn Fn(usize) -> Grid + Sync)) -> Grids {
    (0..lab.keys.len()).into_par_iter().map(f).collect()
}
const PLACES: [(&str, usize, u8); 7] = [("Premier League", 0, PL), ("Championship", 0, CH), ("England before 2012", 1, PL), ("Spain", 2, PL), ("Germany", 3, PL), ("Italy", 4, PL), ("France", 5, PL)];
/// Bias in goals and the reliability of over 2.5, by division.
pub fn by_division(lab: &Lab, name: &str, g: &Grids) {
    println!("{name}: real minus forecast goals a match | over 2.5 said, happened, slope");
    for (place, land, comp) in PLACES {
        let on: Vec<usize> = (0..lab.keys.len()).filter(|i| { let k = &lab.keys[*i]; k.outer && k.land == land && lab.slate(k).f.comp == comp }).collect();
        if on.is_empty() { continue }
        let over = |i: usize| (0..N * N).filter(|c| c / N + c % N > 2).map(|c| g[i].0[c]).sum::<f64>();
        let real = |i: usize| { let s = lab.slate(&lab.keys[i]).score; (s.0 + s.1) as f64 };
        let (b, se) = grouped(on.iter().map(|i| (lab.keys[*i].group, real(*i) - g[*i].means().iter().sum::<f64>())));
        // How far whole seasons miss, beyond luck: the gap of a season over its own standard error, squared.
        let mut years: HashMap<u16, (f64, f64)> = HashMap::default();
        for i in &on { let e = years.entry(lab.keys[*i].season).or_default(); e.0 += real(*i) - g[*i].means().iter().sum::<f64>(); e.1 += g[*i].means().iter().sum::<f64>() }
        let z = years.values().map(|(d, v)| d * d / v).sum::<f64>() / years.len() as f64;
        let (said, hit): (Vec<f64>, Vec<bool>) = on.iter().map(|i| (over(*i), real(*i) > 2.5)).unzip();
        let s = slope(&said, &hit, &on.iter().map(|i| lab.keys[*i].group).collect::<Vec<_>>());
        println!("   {place:<20} n {:>5} | {b:+.3} [{:+.3}, {:+.3}], seasons miss {z:.2} times luck | {:.3} {:.3}, slope {:.2} [{:.2}, {:.2}]", on.len(), b - 1.96 * se, b + 1.96 * se, crate::util::mean(&said), hit.iter().filter(|h| **h).count() as f64 / hit.len() as f64, s.0, s.0 - 1.96 * s.1, s.0 + 1.96 * s.1);
    }
}
/// Slope of what happened on what was said, both in log odds, with an error that allows for matches
/// of one week going together.
pub fn slope(p: &[f64], y: &[bool], group: &[u32]) -> (f64, f64) {
    let x: Vec<f64> = p.iter().map(|p| { let p = p.clamp(1e-9, 1.0 - 1e-9); (p / (1.0 - p)).ln() }).collect();
    let (mut a, mut b) = (0.0, 1.0);
    let mut h = [[0.0; 2]; 2];
    for _ in 0..50 {
        let mut g = [0.0; 2];
        h = [[1e-9, 0.0], [0.0, 1e-9]];
        for (x, y) in x.iter().zip(y) {
            let q = 1.0 / (1.0 + (-(a + b * x)).exp());
            let (d, w) = (*y as u8 as f64 - q, q * (1.0 - q));
            g[0] += d; g[1] += d * x;
            h[0][0] += w; h[0][1] += w * x; h[1][1] += w * x * x;
        }
        h[1][0] = h[0][1];
        let det = h[0][0] * h[1][1] - h[0][1] * h[0][1];
        let step = [(h[1][1] * g[0] - h[0][1] * g[1]) / det, (h[0][0] * g[1] - h[0][1] * g[0]) / det];
        a += step[0].clamp(-1.0, 1.0); b += step[1].clamp(-1.0, 1.0);
        if step[0].abs() + step[1].abs() < 1e-10 { break }
    }
    let mut by: HashMap<u32, [f64; 2]> = HashMap::default();
    for ((x, y), g) in x.iter().zip(y).zip(group) {
        let d = *y as u8 as f64 - 1.0 / (1.0 + (-(a + b * x)).exp());
        let e = by.entry(*g).or_default();
        e[0] += d; e[1] += d * x;
    }
    let det = h[0][0] * h[1][1] - h[0][1] * h[0][1];
    let row = [-h[0][1] / det, h[0][0] / det];
    let v: f64 = by.values().map(|g| (row[0] * g[0] + row[1] * g[1]).powi(2)).sum();
    (b, v.sqrt())
}
/// Candidates counted so far, and the bar that follows.
pub const COUNTED: f64 = 118.0;
pub fn say(lab: &Lab, name: &str, a: &Tried, b: &Tried) -> bool {
    let v = lab.compare(a, b);
    let ok = v.gain < 0.0 && v.p < 0.05 / COUNTED && v.one <= 0.0005 && (v.cal.1 <= 0.010 || v.cal.1 <= v.cal.0 + 0.002) && v.england <= 0.001;
    let not_worse = v.gain <= 0.0003 && v.gain - 1.96 * v.se <= 0.0;
    println!("| {name} | {} | {:+.5} [{:+.5}, {:+.5}] | {:.1e} | {:+.5} [{:+.5}, {:+.5}] | {:.4} to {:.4} | {:+.5} [{:+.5}, {:+.5}] | {} |",
        lab.keys.iter().zip(a.j.iter().zip(&b.j)).filter(|(k, (x, y))| k.outer && (x.exact - y.exact).abs() > 1e-12).count(),
        v.gain, v.gain - 1.96 * v.se, v.gain + 1.96 * v.se, v.p, v.one, v.one - 1.96 * v.one_se, v.one + 1.96 * v.one_se, v.cal.0, v.cal.1, v.england, v.england - 1.96 * v.england_se, v.england + 1.96 * v.england_se,
        if ok { "passes" } else if not_worse { "not proven, not worse" } else { "worse" });
    ok
}
pub fn head() {
    println!("| Candidate | Matches changed | Exact-score loss (95%) | p | 1X2 loss (95%) | Calibration error | England, exact (95%) | |\n|---|---|---|---|---|---|---|---|");
}

/// The line and trees of v2 fitted on other channels and facts.
pub struct Whole {
    pub ch: Vec<Rates>,
    pub var: Vec<Vec<f64>>,
    pub f: Vec<[[f64; 12]; 2]>,
    pub rates: Rates,
    pub model: crate::model::Model,
}
pub fn whole(lab: &Lab, ch: Vec<Rates>, var: Vec<Vec<f64>>, f: Vec<[[f64; 12]; 2]>) -> Whole {
    let k = layers::full_row(&ch, &f, 0, 0).len();
    let (base, lines) = layers::regress(lab, &ch[0], k, &|i, s| layers::full_row(&ch, &f, i, s), 20.0, 0.97);
    let x: Vec<[Vec<f32>; 2]> = (0..lab.keys.len()).map(|i| [0, 1].map(|s| layers::learner_row(lab, &base, &ch, &f, i, s))).collect();
    let (rates, trees) = layers::trees(lab, &base, &x, crate::experts::trees::Config::default(), 4);
    let b = crate::lab::Base { ch: ch.clone(), f: f.clone(), rates: base, lines };
    Whole { ch, var, f, rates: rates.clone(), model: crate::model::Model::of(lab, b, rates, trees) }
}
fn released(lab: &Lab, w: &Whole) -> Grids {
    grids(lab, &|i| Grid::of(w.rates[i][0].exp(), w.rates[i][1].exp(), w.model.shapes[&lab.keys[i].season]))
}

/// One step per season, for the options chosen.
fn chosen<T: std::fmt::Debug>(c: &HashMap<u16, usize>, of: &[T], last: u16) -> String {
    let mut v: Vec<(&u16, &usize)> = c.iter().filter(|x| *x.0 >= 2008 && *x.0 <= last).collect();
    v.sort();
    v.chunk_by(|a, b| a.1 == b.1).map(|r| format!("{} on: {:?}", r[0].0, of[*r[0].1])).collect::<Vec<_>>().join("; ")
}

pub fn audit(which: &str) {
    let t = std::time::Instant::now();
    let lab = Lab::new();
    let d = &lab.lands[0].d;
    let book = lab.book();
    let facts = crate::facts::build(&lab, &book).0;
    let x = Extra::load(d, &lab.lands[0].slate);
    eprintln!("loaded in {:.1?}; {} cup ties, {} matches with xG without penalties, {} with a course", t.elapsed(), x.ties.len(), x.no_pens.len(), x.worth.len());
    let of = |p: Parts| { let (ch, var) = channels(&lab, p, &x); whole(&lab, ch, var, facts.clone()) };
    let v2 = of(Parts::default());
    let base = released(&lab, &v2);
    let v2j = judged(&lab, &base);
    println!("exact-score loss of v2 on {} matches: {:.5}", v2j.j.iter().zip(&lab.keys).filter(|x| x.1.outer).count(), { let v: Vec<f64> = v2j.j.iter().zip(&lab.keys).filter(|x| x.1.outer).map(|x| x.0.exact_loss()).collect(); crate::util::mean(&v) });
    let shape = |i: usize| v2.model.shapes[&lab.keys[i].season];
    head();
    let want = |k: &str| which == "all" || which.split(',').any(|w| w == k);
    for (no, what, name) in [("103", What::Goals, "103 goal level by division"), ("117", What::Edge, "117 home edge by division")] {
        if !want(no) { continue }
        let list = paces();
        let tried: Vec<(Grids, Tried)> = list.iter().map(|p| {
            let g = match p { None => base.clone(), Some(p) => { let (r, v) = with(&v2.rates, &levels(&lab, &v2.rates, what, p), what); grids(&lab, &|i| cast(r[i], v[i], 0.0, shape(i))) } };
            let j = judged(&lab, &g);
            (g, j)
        }).collect();
        let (gs, ts): (Vec<Grids>, Vec<Tried>) = tried.into_iter().unzip();
        let (n, c) = lab.nested(&ts);
        say(&lab, name, &v2j, &n);
        println!("   chosen: {}", chosen(&c, &list, 2024));
        let g = grids(&lab, &|i| gs[c[&lab.keys[i].season]][i].clone());
        by_division(&lab, "   v2", &base);
        by_division(&lab, "   with it", &g);
    }
    for (no, name, p) in [("104", "104 R one meaning of shots on target", Parts { targets: true, ..Default::default() }), ("105", "105 xG without penalties", Parts { no_pens: true, ..Default::default() }), ("106", "106 ten men and time ahead", Parts { course: true, ..Default::default() }), ("107", "107 domestic cups", Parts { cups: true, ..Default::default() })] {
        if !want(no) { continue }
        let w = of(p);
        say(&lab, name, &v2j, &judged(&lab, &released(&lab, &w)));
    }
    if want("later") { later(&lab, &book, &facts, &x, &v2, &base) }
    eprintln!("done in {:.1?}", t.elapsed());
}

/// What version 3 uses: the kept repair, and this season's xG on its own rate.
pub const V3: Parts = Parts { targets: true, no_pens: false, course: false, cups: false, own_rate: true };
/// The model of version 3 on a lab, and what its filters read.
pub fn fit(lab: &Lab) -> crate::model::Model {
    let x = Extra::none();
    let facts = crate::facts::build(lab, &lab.book()).0;
    let (ch, var) = channels(lab, V3, &x);
    whole(lab, ch, var, facts).model
}
/// Its filters on one morning, with the season's fixtures entered.
pub fn filters(d: &Dataset, today: i32, fixtures: &[Fixture], parts: Parts) -> Vec<Dynamic> {
    layers::channels().iter().map(|c| {
        let mut e = Follower::new(c.1, parts, 0, d);
        e.advance(d, &Extra::none(), today);
        for f in fixtures { e.e.enter(f) }
        e.e
    }).collect()
}

/// What a one-match update has to start from: the filters as they stand (strengths with their doubt),
/// the rates that turn shots into goals, and how this season's goal level reads so far. The regression
/// and the trees are not stored: they follow from the data and the frozen code, and do not move in a season.
pub fn state() {
    let lab = Lab::release();
    let d = &lab.lands[0].d;
    let today = d.last_day() + 1;
    let x = Extra::none();
    let model = fit(&lab);
    let list = filters(d, today, &[], V3);
    let mut t = Teller::new(V3, 0);
    for m in d.as_of(today).matches() { t.tell(m, &x); }
    let clubs: Vec<&str> = (0..list[0].clubs).map(|c| d.clubs.name(c as u16)).collect();
    // Not proven, so no forecast uses them: the ledger carries them beside every match, and live mode may start from the level.
    let level = challengers(&lab, &model.rates);
    let names = ["slow", "chances"];
    let out = serde_json::json!({
        "model": "engine-v3", "data_through": crate::util::date_string(today - 1), "clubs": clubs,
        "order": "x holds attack of every club, goals conceded of every club (higher is worse), then goal level of three divisions and home edge of three divisions, in logs; p is their covariance, row by row",
        "filters": list.iter().zip(names).map(|(f, n)| serde_json::json!({ "channel": n, "x": f.x, "p": f.p })).collect::<Vec<_>>(),
        "goals_per_xg_this_season": t.now.per(), "goals_per_shot_on_target": t.target[0].per(), "challengers": level, "shape": { "rho": model.shapes[&2026].rho, "width": model.shapes[&2026].width },
    });
    let path = crate::data::root().join("data/processed/goal-model-v3-state.json");
    std::fs::write(&path, serde_json::to_vec(&out).unwrap()).unwrap();
    println!("{} clubs, {} numbers a filter, written to {}", clubs.len(), list[0].x.len(), path.display());
    println!("{}", serde_json::to_string(&out["challengers"]).unwrap());
}

/// How far the two repairs move this season's forecasts, and how the matches played so far were met.
/// Those matches choose nothing; they are printed to show the size of the units error.
pub fn now() {
    let lab = Lab::release();
    let d = &lab.lands[0].d;
    let facts = crate::facts::build(&lab, &lab.book()).0;
    let x = Extra::none();
    let of = |p: Parts| { let (ch, var) = channels(&lab, p, &x); whole(&lab, ch, var, facts.clone()) };
    let list = [("v2", Parts::default()), ("104 alone", KEPT), ("104 and this season's own xG rate", V3)];
    let all: Vec<Whole> = list.iter().map(|x| of(x.1)).collect();
    let mut t = Teller::new(V3, 0);
    for m in d.judge_rows() { t.tell(m, &x); }
    println!("goals per xG of this season's file after shrinkage: {:.3} (its own count {:.3} on {:.0} goals); Understat's rate, used by v2: {:.3}", t.now.per(), (t.now.0 - NEW_FILE) / (t.now.1 - NEW_FILE), t.now.0 - NEW_FILE, t.understat.per());
    println!("goals per shot on target before 2013/14: {:.3}, since: {:.3}", t.target[1].per(), t.target[0].per());
    for (comp, name) in [(PL, "Premier League"), (CH, "Championship")] {
        let on: Vec<usize> = (0..lab.keys.len()).filter(|i| { let k = &lab.keys[*i]; k.land == 0 && k.season == 2026 && lab.slate(k).f.comp == comp }).collect();
        println!("{name} 2026/27, {} matches played", on.len());
        for ((label, _), w) in list.iter().zip(&all) {
            let g = |i: usize| Grid::of(w.rates[i][0].exp(), w.rates[i][1].exp(), w.model.shapes[&2026]);
            let (b, se) = grouped(on.iter().map(|i| { let s = lab.slate(&lab.keys[*i]).score; (lab.keys[*i].group, (s.0 + s.1) as f64 - w.rates[*i].iter().map(|r| r.exp()).sum::<f64>()) }));
            let loss = crate::util::mean(&on.iter().map(|i| lab.judge(&lab.keys[*i], &g(*i)).exact_loss()).collect::<Vec<_>>());
            let win = crate::util::mean(&on.iter().map(|i| { let (a, b) = (g(*i).outcome(), { let v = &all[0]; Grid::of(v.rates[*i][0].exp(), v.rates[*i][1].exp(), v.model.shapes[&2026]).outcome() }); (0..3).map(|k| (a[k] - b[k]).abs()).fold(0.0, f64::max) }).collect::<Vec<_>>());
            println!("   {label:<36} goals a match, real minus forecast {b:+.3} [{:+.3}, {:+.3}]; exact-score loss {loss:.4}; largest of the three chances moved by {:.2} points on average", b - 1.96 * se, b + 1.96 * se, 100.0 * win);
        }
    }
}

/// The kept repair, and everything judged on top of it.
pub const KEPT: Parts = Parts { targets: true, no_pens: false, course: false, cups: false, own_rate: false };
fn later(lab: &Lab, book: &Book, facts: &[[[f64; 12]; 2]], x: &Extra, v2: &Whole, base2: &Grids) {
    let new = { let (ch, var) = channels(lab, KEPT, x); whole(lab, ch, var, facts.to_vec()) };
    let base = released(lab, &new);
    let bj = judged(lab, &base);
    let shape = |i: usize| new.model.shapes[&lab.keys[i].season];
    let nested = |list: Vec<Grids>, names: &[String], name: &str| {
        let t: Vec<Tried> = list.iter().map(|g| judged(lab, g)).collect();
        let (n, c) = lab.nested(&t);
        say(lab, name, &bj, &n);
        println!("   chosen: {}", chosen(&c, names, 2024));
    };
    // 108
    let form = european(lab, book);
    let k = layers::full_row(&new.ch, &new.f, 0, 0).len();
    let (r, lines) = layers::regress(lab, &new.ch[0], k + 2, &|i, s| { let mut v = layers::full_row(&new.ch, &new.f, i, s); v.extend([form[i][s], form[i][1 - s]]); v }, 20.0, 0.97);
    let rows: Vec<[Vec<f32>; 2]> = (0..lab.keys.len()).map(|i| [0, 1].map(|s| layers::learner_row(lab, &r, &new.ch, &new.f, i, s))).collect();
    let r = layers::trees(lab, &r, &rows, crate::experts::trees::Config::default(), 4).0;
    say(lab, "108 European matches", &bj, &judged(lab, &grids(lab, &|i| Grid::of(r[i][0].exp(), r[i][1].exp(), shape(i)))));
    println!("   its weight for the release: own {:+.4}, theirs {:+.4} per standard deviation; {} matches where a club has one", lines.last().unwrap().b[k + 1], lines.last().unwrap().b[k + 2], form.iter().filter(|f| f[0] != 0.0 || f[1] != 0.0).count());
    // 109
    let one = one_way(lab, book);
    let swap = |f: &[[[f64; 12]; 2]]| -> Vec<[[f64; 12]; 2]> { f.iter().zip(&one).map(|(f, v)| { let mut f = *f; for s in 0..2 { if f[s][0].is_finite() || v[s].is_finite() { f[s][0] = v[s] } } f }).collect() };
    let g = swap(facts);
    let fed: Rates = (0..lab.keys.len()).into_par_iter().map(|i| { let k = &lab.keys[i]; if k.season < 2008 { new.rates[i] } else { new.model.say(k.season, layers::country(k.land, lab.slate(k).f.comp), &new.ch.iter().map(|c| c[i]).collect::<Vec<_>>(), &g[i]) } }).collect();
    let fedj = judged(lab, &grids(lab, &|i| Grid::of(fed[i][0].exp(), fed[i][1].exp(), shape(i))));
    say(lab, "(for 109) trained the tested way, fed the published way, as v2 does", &bj, &fedj);
    let own = whole(lab, new.ch.clone(), new.var.clone(), g);
    let ownj = judged(lab, &released(lab, &own));
    say(lab, "109 R one way in both, against the tested way", &bj, &ownj);
    say(lab, "109 R one way in both, against what v2 does", &fedj, &ownj);
    // 110
    let list: Vec<(f64, usize)> = [0.0, 0.25, 0.5, 1.0].iter().flat_map(|f| (0..12).map(move |s| (*f, s))).collect();
    let shapes = layers::shapes();
    let doubt = |i: usize| (new.var[0][i] + new.var[1][i]) / 2.0;
    println!("   variance of a side's log rate, by the filters: {:.4} on average", crate::util::mean(&(0..lab.keys.len()).map(doubt).collect::<Vec<_>>()));
    nested(list.iter().map(|(f, s)| grids(lab, &|i| cast(new.rates[i], 0.0, f * doubt(i), shapes[*s]))).collect(), &list.iter().map(|(f, s)| format!("{f} of it, width {:.2}, low scores {:.2}", shapes[*s].width, shapes[*s].rho)).collect::<Vec<_>>(), "110 doubt of the strengths in the grid");
    // 111
    let d = &lab.lands[0].d;
    let (m, said) = (moments(d), run_dynamic(d, &lab.lands[0].slate, layers::channels()[0].1));
    let react: HashMap<u16, Reactions> = (2013..=2024u16).collect::<Vec<_>>().par_iter().map(|y| (*y, Reactions::learn(&lab.lands[0].slate, &said, &m, |s| s < *y))).collect();
    let course = grids(lab, &|i| match react.get(&lab.keys[i].season) { None => base[i].clone(), Some(r) => crate::inplay::Match::new(r, new.rates[i].map(f64::exp)).grid() });
    let mix = |w: f64| grids(lab, &|i| { let mut g = base[i].clone(); g.0.iter_mut().zip(&course[i].0).for_each(|(a, b)| *a += w * (b - *a)); g });
    nested(vec![mix(0.0), mix(0.5), mix(1.0)], &["none", "half", "all"].map(String::from), "111 course of the match in the grid");
    say(lab, "(for 111) all of it, not chosen", &bj, &judged(lab, &course));
    // 113
    let g = favourites(lab, &base);
    say(lab, "113 calibration by division and favourite", &bj, &judged(lab, &g));
    // 118
    let (r, told) = totals(lab, &new.rates);
    let g = grids(lab, &|i| Grid::of(r[i][0].exp(), r[i][1].exp(), shape(i)));
    say(lab, "118 spread of totals by division", &bj, &judged(lab, &g));
    println!("   slopes used: {told}");
    by_division(lab, "   v2 with 104", &base);
    by_division(lab, "   with 118", &g);
    // 112
    let list: Vec<Grids> = (0..5).map(|k| { let w = k as f64 / 4.0; grids(lab, &|i| { let r = [0, 1].map(|s| (1.0 - w) * v2.rates[i][s] + w * new.rates[i][s]); Grid::of(r[0].exp(), r[1].exp(), shape(i)) }) }).collect();
    nested(list, &(0..5).map(|k| format!("{} of the new", k as f64 / 4.0)).collect::<Vec<_>>(), "112 v2 and the new model together");
    say(lab, "v2 with 104, against v2", &judged(lab, base2), &bj);
    // Whole seasons: how often the real goals of a division lie inside the stated 95%.
    println!("goals of a division from 26 December to the end of the season, stated 95% range against what happened:");
    for (name, p) in [("no doubt about the level (v2)", None), ("with 103", Some(Pace { start: 0.0005, carry: 0.5, drift: 0.0 })), ("with 103, start 0.001", Some(Pace { start: 0.001, carry: 0.5, drift: 0.0 })), ("with 103, start 0.002", Some(Pace { start: 0.002, carry: 0.5, drift: 0.0 }))] {
        let l = p.map(|p| levels(lab, &new.rates, What::Goals, &p));
        let mut by: HashMap<(usize, u8, u16), Vec<usize>> = HashMap::default();
        for (i, k) in lab.keys.iter().enumerate().filter(|(_, k)| k.outer) { let f = lab.slate(k).f; if f.date >= crate::util::day(&format!("{}-12-26", f.season)).unwrap() { by.entry((k.land, f.comp, k.season)).or_default().push(i) } }
        let (mut z, mut out) = (vec![], 0);
        for v in by.values_mut() {
            v.sort_by_key(|i| lab.slate(&lab.keys[*i]).f.date);
            // The level as known on that morning, for all that follows.
            let (m, var) = l.as_ref().map_or((0.0, 0.0), |l| (l[v[0]].mean, l[v[0]].var));
            let said: f64 = v.iter().map(|i| new.rates[*i].iter().map(|r| r.exp()).sum::<f64>()).sum::<f64>() * (m + var / 2.0).exp();
            let real: f64 = v.iter().map(|i| { let s = lab.slate(&lab.keys[*i]).score; (s.0 + s.1) as f64 }).sum();
            let q = (real - said) / (said + said * said * var).sqrt();
            z.push(q * q);
            out += (q.abs() > 1.96) as usize;
        }
        println!("   {name:<34} outside {out} of {} league seasons ({:.1}%), squared miss {:.2} times stated", z.len(), 100.0 * out as f64 / z.len() as f64, crate::util::mean(&z));
    }
}

/// A club's results in Europe against what squad values say, faded over 200 days, for both sides of
/// every match. Only opponents from the five leagues, whose squads have values.
fn european(lab: &Lab, b: &Book) -> Vec<[f64; 2]> {
    use crate::data::Table;
    const KIND: [&str; 7] = ["CL", "EL", "UCOL", "CLQ", "ELQ", "ECLQ", "USC"];
    let g = Table::read_if("transfermarkt/games.csv", |c, r| KIND.contains(&&r[c["competition_id"]]));
    let ours: std::collections::HashSet<u32> = b.club.iter().flat_map(|c| c.values().copied()).collect();
    let mut rows: Vec<(i32, u16, u32, u32, f64, f64)> = g.rows.iter().filter_map(|r| {
        let (h, a) = (g.s(r, "home_club_id").parse().ok()?, g.s(r, "away_club_id").parse().ok()?);
        if !ours.contains(&h) || !ours.contains(&a) { return None }
        let date = crate::util::day(g.s(r, "date"))?;
        let gap = b.squad_value(h, date) - b.squad_value(a, date);
        let margin = g.n(r, "home_club_goals")? - g.n(r, "away_club_goals")?;
        gap.is_finite().then_some((date, g.s(r, "season").parse().ok()?, h, a, gap, margin.clamp(-4.0, 4.0)))
    }).collect();
    rows.sort_by_key(|r| (r.0, r.2));
    // Home goals and goals per unit of value, from earlier seasons.
    let fit = |y: u16| {
        let v: Vec<_> = rows.iter().filter(|r| r.1 < y).collect();
        if v.len() < 60 { return (0.35, 0.6) }
        let n = v.len() as f64;
        let (mx, my) = (v.iter().map(|r| r.4).sum::<f64>() / n, v.iter().map(|r| r.5).sum::<f64>() / n);
        let slope = v.iter().map(|r| (r.4 - mx) * (r.5 - my)).sum::<f64>() / v.iter().map(|r| (r.4 - mx).powi(2)).sum::<f64>();
        (my - slope * mx, slope)
    };
    let fits: HashMap<u16, (f64, f64)> = (2012..=2026).map(|y| (y, fit(y))).collect();
    let mut by: HashMap<u32, Vec<(i32, f64)>> = HashMap::default();
    for r in &rows {
        let (home, per) = fits[&r.1.max(2012)];
        let left = r.5 - home - per * r.4;
        by.entry(r.2).or_default().push((r.0, left));
        by.entry(r.3).or_default().push((r.0, -left));
    }
    lab.keys.iter().map(|k| {
        let f = lab.slate(k).f;
        [f.home, f.away].map(|c| {
            let Some(v) = b.club[k.land].get(&c).filter(|_| f.comp == PL).and_then(|id| by.get(id)) else { return 0.0 };
            let (mut s, mut w) = (0.0, 6.0);
            for (d, x) in v.iter().filter(|x| x.0 < f.date && f.date - x.0 < 800) { let q = 0.5f64.powf((f.date - d) as f64 / 200.0); s += q * x; w += q }
            s / w
        })
    }).collect()
}

/// Squad value as the forecast of this season must work it out: men named in the club's league squads
/// this season (or on its books before five matches), values of mid June, and promoted clubs at their
/// usual distance from the division. Log value against the division's average, for both sides.
pub fn one_way(lab: &Lab, b: &Book) -> Vec<[f64; 2]> {
    let clubs: Vec<HashMap<u16, Vec<u16>>> = lab.lands.iter().map(|l| {
        let mut m: HashMap<u16, Vec<u16>> = HashMap::default();
        for r in l.d.judge_rows().iter().filter(|r| r.f.comp == PL) { m.entry(r.f.season).or_default().push(r.f.home) }
        m.values_mut().for_each(|v| { v.sort(); v.dedup() });
        m
    }).collect();
    let mut days: Vec<(usize, u16, i32)> = lab.keys.iter().filter(|k| lab.slate(k).f.comp == PL && k.season >= 2012).map(|k| (k.land, k.season, lab.slate(k).f.date)).collect();
    days.sort();
    days.dedup();
    // Every club's own value first, the promoted ones too: their usual distance is learned from it.
    let raw: Vec<Vec<(u16, bool, f64)>> = days.par_iter().map(|(l, season, day)| {
        clubs[*l][season].iter().map(|c| {
            let new = clubs[*l].get(&(season - 1)).is_some_and(|v| !v.contains(c));
            (*c, new, b.club[*l].get(c).map_or(f64::NAN, |id| named_value(b, *id, *season, *day)))
        }).collect()
    }).collect();
    let against = |v: &[(u16, bool, f64)], usual: f64| -> HashMap<u16, f64> {
        let known: Vec<f64> = v.iter().filter(|x| !x.1 && x.2.is_finite()).map(|x| x.2).collect();
        if known.len() < 10 { return HashMap::default() }
        let missing = (v.len() - known.len()) as f64;
        let level = (known.iter().sum::<f64>() + missing * usual) / known.len() as f64;
        v.iter().map(|x| (x.0, if !x.1 && x.2.is_finite() { x.2 - level } else { usual })).collect()
    };
    // Promoted clubs of earlier seasons, late December, against the plain average of the division.
    let usual = |season: u16| {
        let v: Vec<f64> = days.iter().zip(&raw).filter(|((_, s, day), _)| *s < season && { let m = crate::util::day(&format!("{s}-12-26")).unwrap(); (m - 8..m).contains(day) }).flat_map(|(_, v)| {
            let known: Vec<f64> = v.iter().map(|x| x.2).filter(|x| x.is_finite()).collect();
            let m = crate::util::mean(&known);
            v.iter().filter(|x| x.1 && x.2.is_finite()).map(|x| x.2 - m).collect::<Vec<_>>()
        }).collect();
        if v.len() < 6 { -0.8 } else { crate::util::mean(&v) }
    };
    let by: HashMap<u16, f64> = (2012..=2026).map(|y| (y, usual(y))).collect();
    let table: HashMap<(usize, i32), HashMap<u16, f64>> = days.iter().zip(&raw).map(|((l, s, day), v)| ((*l, *day), against(v, by[s]))).collect();
    lab.keys.iter().map(|k| { let f = lab.slate(k).f; [f.home, f.away].map(|c| if f.comp == PL { table.get(&(k.land, f.date)).and_then(|t| t.get(&c)).copied().unwrap_or(f64::NAN) } else { f64::NAN }) }).collect()
}
/// Log of the sixteen highest values among the men named this season, where they cover 85% of the minutes.
fn named_value(b: &Book, club: u32, season: u16, day: i32) -> f64 {
    let june = crate::util::day(&format!("{season}-06-15")).unwrap();
    let past = b.past(club, day);
    let now: Vec<&crate::facts::Sheet> = past.iter().rev().take_while(|s| s.season == season).collect();
    let here = b.squad(club, day);
    let from: Vec<&crate::facts::Sheet> = if now.len() >= 5 { now } else { past.iter().rev().take(10).collect() };
    let mut time: HashMap<u32, f64> = HashMap::default();
    for q in from.iter().flat_map(|s| &s.squad) { *time.entry(q.player).or_default() += q.minutes as f64 }
    let men: Vec<(f64, Option<f64>)> = here.iter().filter_map(|p| time.get(p).map(|t| (*t, b.worth(*p, june.min(day))))).collect();
    let mut v: Vec<f64> = men.iter().filter_map(|m| m.1).collect();
    let all: f64 = men.iter().map(|m| m.0).sum();
    if v.len() < 11 || men.iter().filter(|m| m.1.is_some()).map(|m| m.0).sum::<f64>() < 0.85 * all { return f64::NAN }
    v.sort_by(|a, b| b.total_cmp(a));
    v.iter().take(16).sum::<f64>().ln()
}

/// The favourite's chance, in log odds, moved by the line of its cell (division and band of the
/// chance), where earlier seasons put the slope clearly away from 1.
fn favourites(lab: &Lab, base: &Grids) -> Grids {
    let of = |i: usize| { let p = base[i].outcome(); let k = if p[0] >= p[2] { 0 } else { 2 }; (k, p[k]) };
    let cell = |i: usize| { let k = &lab.keys[i]; let p = of(i).1; (k.land, lab.slate(k).f.comp, if p < 0.45 { 0 } else if p < 0.6 { 1 } else { 2 }) };
    let mut cells: Vec<_> = (0..lab.keys.len()).map(cell).collect::<std::collections::BTreeSet<_>>().into_iter().collect();
    cells.dedup();
    let jobs: Vec<(u16, (usize, u8, usize))> = (2008..=2024u16).flat_map(|y| cells.iter().map(move |c| (y, *c))).collect();
    let line: HashMap<(u16, (usize, u8, usize)), f64> = jobs.into_par_iter().filter_map(|(y, c)| {
        let on: Vec<usize> = (0..lab.keys.len()).filter(|i| lab.keys[*i].season < y && cell(*i) == c).collect();
        if on.len() < 300 { return None }
        let p: Vec<f64> = on.iter().map(|i| of(*i).1).collect();
        let hit: Vec<bool> = on.iter().map(|i| lab.slate(&lab.keys[*i]).result() == of(*i).0).collect();
        let (b, se) = slope(&p, &hit, &on.iter().map(|i| lab.keys[*i].group).collect::<Vec<_>>());
        ((b - 1.0).abs() > 1.96 * se).then_some(((y, c), b))
    }).collect();
    println!("   cells moved for 2024/25: {:?}", { let mut v: Vec<_> = line.iter().filter(|x| x.0.0 == 2024).map(|x| (lab.lands[x.0.1.0].name, x.0.1.1, x.0.1.2, (x.1 * 100.0).round() / 100.0)).collect(); v.sort_by(|a, b| a.partial_cmp(b).unwrap()); v });
    // Around the cell's own average, so that only the slope changes.
    let mut middle: HashMap<(usize, u8, usize), (f64, f64)> = HashMap::default();
    for i in 0..lab.keys.len() { let p = of(i).1; let e = middle.entry(cell(i)).or_default(); e.0 += (p / (1.0 - p)).ln(); e.1 += 1.0 }
    grids(lab, &|i| {
        let (k, p) = of(i);
        let Some(b) = line.get(&(lab.keys[i].season, cell(i))) else { return base[i].clone() };
        let m = middle[&cell(i)];
        let m = m.0 / m.1;
        let q = 1.0 / (1.0 + (-(m + b * ((p / (1.0 - p)).ln() - m))).exp());
        let mut g = base[i].clone();
        for c in 0..N * N { let (h, a) = (c / N, c % N); let r = if h > a { 0 } else if h == a { 1 } else { 2 }; g.0[c] *= if r == k { q / p } else { (1.0 - q) / (1.0 - p) } }
        g
    })
}

/// Total goals pulled towards the division's average by one slope per division, learned on earlier
/// seasons and used only where its 95% interval excludes 1.
pub fn totals(lab: &Lab, r: &Rates) -> (Rates, String) {
    let t = |i: usize| (r[i][0].exp() + r[i][1].exp()).ln();
    let place = |i: usize| { let k = &lab.keys[i]; (k.land, lab.slate(k).f.comp) };
    let mut out = r.clone();
    let mut told = vec![];
    let places: std::collections::BTreeSet<_> = (0..lab.keys.len()).map(place).collect();
    for q in places {
        for y in 2008..=lab.last {
            let on: Vec<usize> = (0..lab.keys.len()).filter(|i| lab.keys[*i].season < y && place(*i) == q).collect();
            if on.len() < 500 { continue }
            let mid = crate::util::mean(&on.iter().map(|i| t(*i)).collect::<Vec<_>>());
            let Some((b, se)) = total_slope(&on.iter().map(|i| { let s = lab.slate(&lab.keys[*i]).score; (t(*i) - mid, mid, (s.0 + s.1) as f64, lab.keys[*i].group) }).collect::<Vec<_>>()) else { continue };
            if (b - 1.0).abs() <= 1.96 * se { continue }
            if y == lab.last { told.push(format!("{} {} {b:.2} [{:.2}, {:.2}]", lab.lands[q.0].name, if q.1 == CH { "Championship" } else { "" }, b - 1.96 * se, b + 1.96 * se)) }
            for i in (0..lab.keys.len()).filter(|i| lab.keys[*i].season == y && place(*i) == q) { let s = (b - 1.0) * (t(i) - mid); out[i] = r[i].map(|x| x + s) }
        }
    }
    (out, told.join("; "))
}
/// Poisson slope of real totals on the forecast's distance from the average, with its error by week.
fn total_slope(v: &[(f64, f64, f64, u32)]) -> Option<(f64, f64)> {
    let (mut a, mut b) = (0.0, 1.0);
    let mut h = [0.0; 3];
    for _ in 0..50 {
        let mut g = [0.0; 2];
        h = [0.0; 3];
        for (x, m, y, _) in v { let e = (a + m + b * x).exp(); g[0] += y - e; g[1] += (y - e) * x; h[0] += e; h[1] += e * x; h[2] += e * x * x }
        let det = h[0] * h[2] - h[1] * h[1];
        if det <= 0.0 { return None }
        let s = [(h[2] * g[0] - h[1] * g[1]) / det, (h[0] * g[1] - h[1] * g[0]) / det];
        a += s[0]; b += s[1];
        if s[0].abs() + s[1].abs() < 1e-10 { break }
    }
    let mut by: HashMap<u32, [f64; 2]> = HashMap::default();
    for (x, m, y, k) in v { let e = y - (a + m + b * x).exp(); let q = by.entry(*k).or_default(); q[0] += e; q[1] += e * x }
    let det = h[0] * h[2] - h[1] * h[1];
    let var: f64 = by.values().map(|g| ((h[0] * g[1] - h[1] * g[0]) / det).powi(2)).sum();
    Some((b, var.sqrt()))
}

#[cfg(test)]
mod tests {
    use super::*;
    /// With nothing switched on, the matches are told as v2 hears them.
    #[test]
    fn no_correction_is_the_frozen_model() {
        let d = Dataset::load().without_exam();
        let s = crate::backtest::slate(&d, 2012);
        for (_, c) in layers::channels() {
            let (a, b) = (run_dynamic(&d, &s, c), run(&d, &s, c, Parts::default(), 0, &Extra::none()));
            for (a, b) in a.iter().zip(&b) { assert!((a.rates[0] - b.rates[0]).abs() < 1e-6 && (a.rates[1] - b.rates[1]).abs() < 1e-6, "{a:?} {b:?}") }
        }
    }
    #[test]
    fn a_level_follows_the_goals() {
        let p = Pace { start: 0.004, carry: 0.5, drift: 0.0 };
        let mut l = Level::default();
        l.to(&p, 2020, 1);
        for _ in 0..60 { l.learn(What::Goals, [16.5, 13.2], [15.0, 12.0]) }
        assert!((l.mean - 1.1f64.ln()).abs() < 0.02 && l.var < 0.001, "{l:?}");
        let g = cast([0.3, 0.1], 0.01, 0.02, crate::score::POISSON);
        assert!((g.0.iter().sum::<f64>() - 1.0).abs() < 1e-9 && (g.means()[0] - 0.3f64.exp()).abs() < 0.01);
    }
}
