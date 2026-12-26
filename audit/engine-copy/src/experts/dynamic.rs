//! Dynamic Bayesian strengths. Every club has an attack and a defence that
//! wander from day to day, jump between seasons and when the manager changes,
//! and stay jointly uncertain (one full covariance across three divisions, so a
//! promoted club carries what lower-division results said about it).
//! With `shots` on, chances created inform strength as well as goals scored.
use super::LogRates;
use crate::data::{Dataset, Fixture, L1, Match, PL, View};

#[derive(Clone, Copy, Debug)]
pub struct Config {
    /// Variance added per day to each attack and defence.
    pub drift: f64,
    /// Extra variance at the start of a season.
    pub summer: f64,
    /// Pull toward the division average at the start of a season.
    pub pull: f64,
    /// Extra variance when a new manager takes charge.
    pub manager: f64,
    /// Weight on goals against chance quality when both are known.
    pub goal_weight: f64,
    /// How much more a chance-based observation says than one goal count.
    pub info: f64,
    /// Share of the shots-only proxy taken from all shots rather than those on target.
    pub shot_mix: f64,
    /// Yearly variance of each league's scoring level and home edge.
    pub league_drift: f64,
    pub shots: bool,
    /// How far below the division's average a newcomer starts, in log goals, and how unsure that is.
    pub newcomer: f64,
    pub newcomer_var: f64,
    /// A club back after more than a season away: pull toward a newcomer's start, and extra variance.
    pub back_pull: f64,
    pub back_var: f64,
}
impl Config {
    pub fn goals() -> Config {
        Config { drift: 3.5e-5, summer: 0.006, pull: 0.1, manager: 0.003, goal_weight: 1.0, info: 1.0, shot_mix: 0.5, league_drift: 0.0025, shots: false, newcomer: 0.1, newcomer_var: 0.05, back_pull: 0.0, back_var: 0.03 }
    }
    pub fn chances() -> Config {
        Config { goal_weight: 0.3, info: 2.6, shot_mix: 0.2, shots: true, ..Config::goals() }
    }
}

const LEAGUES: usize = 3;
const LEVEL: [f64; 3] = [0.25, -0.05, -0.35];

#[derive(Clone)]
pub struct Dynamic {
    pub c: Config,
    pub clubs: usize,
    dim: usize,
    pub x: Vec<f64>,
    pub p: Vec<f64>,
    cursor: usize,
    day: i32,
    season: u16,
    last_seen: Vec<i32>,
    league: Vec<Option<u8>>,
    back: Vec<u16>,
    /// Running totals that turn shots into expected goals, from past rows only.
    tally: [f64; 5],
    fresh: bool, // AUDIT
    changes: Vec<(i32, u16)>,
    next_change: usize,
}

/// Goals, all shots, shots on target, and (goals, model xG) where a shot model exists.
const START_TALLY: [f64; 5] = [260.0, 2600.0, 860.0, 260.0, 260.0];

impl Dynamic {
    pub fn new(c: Config, d: &Dataset) -> Self {
        let clubs = d.clubs.len();
        let dim = 2 * clubs + 2 * LEAGUES;
        let mut x = vec![0.0; dim];
        let mut p = vec![0.0; dim * dim];
        for l in 0..LEAGUES {
            x[2 * clubs + l] = 0.2;
            x[2 * clubs + LEAGUES + l] = 0.25;
            p[(2 * clubs + l) * (dim + 1)] = 0.02;
            p[(2 * clubs + LEAGUES + l) * (dim + 1)] = 0.01;
        }
        // Who plays where in the first season is known in advance. Clubs of one division
        // share an uncertain level, so movers teach the filter how far apart divisions are.
        let mut league = vec![None; clubs];
        let first = d.judge_rows().first().map_or(0, |m| m.f.season);
        for m in d.judge_rows().iter().filter(|m| m.f.season == first) {
            league[m.f.home as usize] = Some(m.f.comp);
        }
        for (off, sign) in [(0, 1.0), (clubs, -1.0)] {
            for a in 0..clubs {
                let Some(l) = league[a] else { continue };
                x[off + a] = sign * LEVEL[l as usize];
                for b in 0..clubs {
                    if league[b] == Some(l) {
                        p[(off + a) * dim + off + b] = 0.02 + if a == b { 0.05 } else { 0.0 };
                    }
                }
            }
        }
        // A change of manager is known on the day it takes effect; first spells on record are not changes.
        let mut seen = std::collections::HashSet::new();
        let changes = d.spells.iter().filter(|s| !seen.insert(s.club)).map(|s| (s.from, s.club)).collect();
        Dynamic { c, clubs, dim, x, p, cursor: 0, day: 0, season: 0, last_seen: vec![0; clubs], league, back: vec![0; clubs], tally: START_TALLY, fresh: d.registry.is_empty(), changes, next_change: 0 }
    }

    /// Indices and factors of one side's log scoring rate.
    fn parts(&self, f: &Fixture, away: bool) -> [(usize, f64); 4] {
        let n = self.clubs;
        let (own, opp) = if away { (f.away, f.home) } else { (f.home, f.away) };
        let edge = if f.neutral { 0.5 } else if away { 0.0 } else { 1.0 };
        [(2 * n + f.comp as usize, 1.0), (2 * n + LEAGUES + f.comp as usize, edge), (own as usize, 1.0), (n + opp as usize, 1.0)]
    }

    pub fn mean_var(&self, f: &Fixture, away: bool) -> (f64, f64) {
        let c = self.parts(f, away);
        let m = c.iter().map(|(i, w)| self.x[*i] * w).sum();
        let v = c.iter().flat_map(|(i, w)| c.iter().map(move |(j, u)| (i, w, j, u))).map(|(i, w, j, u)| self.p[i * self.dim + j] * w * u).sum();
        (m, v)
    }

    pub fn predict(&self, f: &Fixture) -> (LogRates, f64) {
        let (h, vh) = self.mean_var(f, false);
        let (a, va) = self.mean_var(f, true);
        ([h + vh / 2.0, a + va / 2.0], (vh + va) / 2.0)
    }

    /// Uses every row of the view not seen yet, then moves the clock to the view's day.
    pub fn advance(&mut self, view: View) {
        let rows = view.matches();
        while self.cursor < rows.len() {
            let m = rows[self.cursor];
            self.cursor += 1;
            self.enter(&m.f);
            self.tick(m.f.date);
            self.learn(&m);
        }
        self.tick(view.day);
    }

    /// Learns matches that are in no file, such as simulated ones, exactly as `advance` learns real
    /// ones, then moves the clock to `day`.
    pub fn follow(&mut self, rows: &[Match], day: i32) {
        for m in rows {
            self.enter(&m.f);
            self.tick(m.f.date);
            self.learn(m);
        }
        self.tick(day);
    }

    /// Makes sure both clubs of a fixture are placed in its division.
    pub fn enter(&mut self, f: &Fixture) {
        if f.season > self.season {
            self.season = f.season;
            self.new_season();
        }
        for c in [f.home, f.away] {
            self.place(c as usize, f.comp);
        }
    }

    /// Prior for a club: its division's average, a little lower for a newcomer, plus its own uncertainty.
    fn place(&mut self, c: usize, comp: u8) {
        if self.league[c].is_none() {
            let (n, d) = (self.clubs, self.dim);
            let members: Vec<usize> = (0..n).filter(|o| *o != c && self.league[*o] == Some(comp)).collect();
            let m = members.len() as f64;
            for (off, sign) in [(0, 1.0), (n, -1.0)] {
                let i = off + c;
                let row: Vec<f64> = (0..d).map(|j| members.iter().map(|o| self.p[(off + o) * d + j]).sum::<f64>() / m).collect();
                let own = members.iter().map(|o| row[off + o]).sum::<f64>() / m;
                self.x[i] = members.iter().map(|o| self.x[off + o]).sum::<f64>() / m - sign * self.c.newcomer;
                for j in 0..d {
                    self.p[i * d + j] = row[j];
                    self.p[j * d + i] = row[j];
                }
                self.p[i * d + i] = own + self.c.newcomer_var;
            }
        }
        // Back in a division we follow after a gap: what we knew has aged.
        if self.c.back_pull > 0.0 && self.last_seen[c] > 0 && self.day - self.last_seen[c] > 330 && self.back[c] != self.season {
            self.back[c] = self.season;
            let n = self.clubs;
            let members: Vec<usize> = (0..n).filter(|o| *o != c && self.league[*o] == Some(comp) && self.day - self.last_seen[*o] < 330).collect();
            for (off, sign) in [(0, 1.0), (n, -1.0)] {
                let avg = members.iter().map(|o| self.x[off + o]).sum::<f64>() / members.len().max(1) as f64;
                self.x[off + c] += self.c.back_pull * (avg - sign * self.c.newcomer - self.x[off + c]);
            }
        }
        self.league[c] = Some(comp);
    }

    fn new_season(&mut self) {
        let (n, d) = (self.clubs, self.dim);
        // Pull toward the club's division average as last seen; the change of division itself carries no information.
        for l in 0..LEAGUES as u8 {
            let members: Vec<usize> = (0..n).filter(|c| self.league[*c] == Some(l)).collect();
            if members.len() < 10 {
                continue;
            }
            for off in [0, n] {
                let ix: Vec<usize> = members.iter().map(|c| off + c).collect();
                self.shrink(&ix, self.c.pull);
            }
        }
        for c in 0..n {
            if self.league[c].is_some() {
                let away_long = self.day - self.last_seen[c] > 330;
                let add = self.c.summer + if away_long { self.c.back_var } else { 0.0 };
                self.p[c * d + c] += add;
                self.p[(n + c) * d + n + c] += add;
            }
        }
        for l in 0..2 * LEAGUES {
            self.p[(2 * n + l) * (d + 1)] += self.c.league_drift;
        }
    }

    /// x_i <- (1-k) x_i + k mean(x) over a group, with the covariance to match.
    fn shrink(&mut self, ix: &[usize], k: f64) {
        let d = self.dim;
        let m = ix.len() as f64;
        let mean: f64 = ix.iter().map(|i| self.x[*i]).sum::<f64>() / m;
        for i in ix {
            self.x[*i] += k * (mean - self.x[*i]);
        }
        for pass in 0..2 {
            for r in 0..d {
                let at = |i: usize| if pass == 0 { i * d + r } else { r * d + i };
                let avg: f64 = ix.iter().map(|i| self.p[at(*i)]).sum::<f64>() / m;
                for i in ix {
                    let q = at(*i);
                    self.p[q] += k * (avg - self.p[q]);
                }
            }
        }
    }

    fn tick(&mut self, day: i32) {
        let (n, d) = (self.clubs, self.dim);
        if self.day > 0 && day > self.day {
            let add = self.c.drift * (day - self.day).min(120) as f64;
            for c in 0..n {
                if self.league[c].is_some() {
                    self.p[c * d + c] += add;
                    self.p[(n + c) * d + n + c] += add;
                }
            }
        }
        self.day = self.day.max(day);
        while self.next_change < self.changes.len() && self.changes[self.next_change].0 <= day {
            let c = self.changes[self.next_change].1 as usize;
            self.next_change += 1;
            if self.league[c].is_some() {
                self.p[c * d + c] += self.c.manager;
                self.p[(n + c) * d + n + c] += self.c.manager;
            }
        }
    }

    /// Expected goals of each side from the best record this match has.
    fn chances(&self, m: &Match) -> Option<[f64; 2]> {
        if !self.c.shots || m.f.comp == L1 {
            return None;
        }
        if let Some(x) = m.xg {
            let k = self.tally[3] / self.tally[4];
            return Some([x[0] as f64 * k, x[1] as f64 * k]);
        }
        let s = m.stats?;
        let (per_shot, per_target) = (self.tally[0] / self.tally[1], self.tally[0] / self.tally[2]);
        let q = |i: usize| self.c.shot_mix * per_shot * s.shots[i] as f64 + (1.0 - self.c.shot_mix) * per_target * s.on_target[i] as f64;
        Some([q(0), q(1)])
    }

    fn learn(&mut self, m: &Match) {
        let goals = [m.hg as f64, m.ag as f64];
        let made = self.chances(m);
        for side in 0..2 {
            let (y, s) = match made {
                Some(q) => (self.c.goal_weight * goals[side] + (1.0 - self.c.goal_weight) * q[side], self.c.info),
                None => (goals[side], 1.0),
            };
            self.observe(&m.f, side == 1, y, s);
        }
        for c in [m.f.home, m.f.away] {
            self.last_seen[c as usize] = m.f.date;
        }
        // AUDIT switch `break`: the shot source counts far fewer shots as on target from 2013/14, so the running total starts again there.
        if crate::data::off("break") && m.f.comp == PL && m.f.season == 2013 && self.tally[1] < 1e9 && !self.fresh {
            (self.tally[0], self.tally[1], self.tally[2]) = (START_TALLY[0], START_TALLY[1], START_TALLY[2]);
            self.fresh = true;
        }
        if m.f.comp == PL {
            for i in 0..2 {
                if let Some(s) = m.stats {
                    self.tally[0] += goals[i];
                    self.tally[1] += s.shots[i] as f64;
                    self.tally[2] += s.on_target[i] as f64;
                }
                if let Some(x) = m.xg {
                    self.tally[3] += goals[i];
                    self.tally[4] += x[i] as f64;
                }
            }
        }
    }

    /// One count seen through a log link: a one-dimensional mode search, then a rank-one update.
    fn observe(&mut self, f: &Fixture, away: bool, y: f64, s: f64) {
        let (m, v) = self.mean_var(f, away);
        let mut eta = m;
        for _ in 0..20 {
            let l = eta.exp();
            let step = ((m - eta) / v + s * (y - l)) / (1.0 / v + s * l);
            eta += step.clamp(-0.5, 0.5);
            if step.abs() < 1e-9 {
                break;
            }
        }
        let post = 1.0 / (1.0 / v + s * eta.exp());
        let d = self.dim;
        let c = self.parts(f, away);
        let u: Vec<f64> = (0..d).map(|i| c.iter().map(|(j, w)| self.p[j * d + i] * w).sum()).collect();
        let gain = (eta - m) / v;
        let cut = (1.0 - post / v) / v;
        for i in 0..d {
            self.x[i] += gain * u[i];
            let k = cut * u[i];
            if k != 0.0 {
                for (q, uj) in self.p[i * d..(i + 1) * d].iter_mut().zip(&u) {
                    *q -= k * uj;
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::util::day;

    /// Rewriting the future must not change a forecast made today.
    #[test]
    fn later_results_cannot_reach_a_forecast() {
        let today = day("2023-12-26").unwrap();
        let clean = Dataset::load().without_exam();
        let mut dirty = Dataset::load().without_exam();
        dirty.scramble_from(today, 99);
        assert_ne!(clean.judge_rows().last().unwrap().xg, dirty.judge_rows().last().unwrap().xg);
        let run = |d: &Dataset| {
            let mut e = Dynamic::new(Config::chances(), d);
            e.advance(d.as_of(today));
            d.season_slate(2023, PL).iter().filter(|(f, _)| f.date == today).map(|(f, _)| e.predict(f).0).collect::<Vec<_>>()
        };
        let (a, b) = (run(&clean), run(&dirty));
        assert!(!a.is_empty());
        assert_eq!(a, b);
    }

    #[test]
    fn covariance_stays_positive() {
        let d = Dataset::load().without_exam();
        let mut e = Dynamic::new(Config::chances(), &d);
        e.advance(d.as_of(day("2025-07-01").unwrap()));
        for i in 0..e.dim {
            assert!(e.p[i * e.dim + i] >= 0.0);
        }
    }
}
