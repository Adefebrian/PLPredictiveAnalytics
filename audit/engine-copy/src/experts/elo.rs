//! One rating per club across three divisions, updated after every match by the
//! result and its margin, then mapped to scoring rates by a small regression
//! that is itself learned only from earlier matches.
use super::LogRates;
use crate::data::{Dataset, Fixture, Match, View};

const START: [f64; 3] = [1700.0, 1500.0, 1300.0];
const K: f64 = 18.0;
const HOME: f64 = 60.0;
const SUMMER_PULL: f64 = 0.15;

pub struct Elo {
    pub rating: Vec<Option<f64>>,
    league: Vec<u8>,
    cursor: usize,
    season: u16,
    /// Per league: base, home edge, slope on rating difference; with curvature sums.
    link: [[f64; 3]; 3],
    weight: [[f64; 3]; 3],
}

impl Elo {
    pub fn new(d: &Dataset) -> Self {
        Elo { rating: vec![None; d.clubs.len()], league: vec![0; d.clubs.len()], cursor: 0, season: 0, link: [[0.2, 0.25, 0.7]; 3], weight: [[500.0, 500.0, 300.0]; 3] }
    }
    pub fn advance(&mut self, view: View) {
        let rows = view.matches();
        while self.cursor < rows.len() {
            let m = rows[self.cursor];
            self.cursor += 1;
            self.learn(&m);
        }
    }
    pub fn enter(&mut self, f: &Fixture) {
        if f.season > self.season {
            self.season = f.season;
            for l in 0..3u8 {
                let ix: Vec<usize> = (0..self.rating.len()).filter(|c| self.rating[*c].is_some() && self.league[*c] == l).collect();
                let mean = ix.iter().map(|c| self.rating[*c].unwrap()).sum::<f64>() / ix.len().max(1) as f64;
                for c in ix {
                    let r = self.rating[c].as_mut().unwrap();
                    *r += SUMMER_PULL * (mean - *r);
                }
            }
        }
        for c in [f.home as usize, f.away as usize] {
            self.league[c] = f.comp;
            self.rating[c].get_or_insert(START[f.comp as usize] - 40.0);
        }
    }
    fn gap(&self, f: &Fixture) -> f64 {
        self.rating[f.home as usize].unwrap() - self.rating[f.away as usize].unwrap()
    }
    pub fn predict(&self, f: &Fixture) -> LogRates {
        let [b, h, s] = self.link[f.comp as usize];
        let d = s * self.gap(f) / 400.0;
        let (eh, ea) = if f.neutral { (0.5, 0.5) } else { (1.0, 0.0) };
        [b + eh * h + d, b + ea * h - d]
    }
    fn learn(&mut self, m: &Match) {
        self.enter(&m.f);
        let l = m.f.comp as usize;
        let gap = self.gap(&m.f);
        // One stochastic Newton step per goal count for the link.
        let rates = self.predict(&m.f);
        for (side, y) in [(0, m.hg as f64), (1, m.ag as f64)] {
            let x = [1.0, if m.f.neutral { 0.5 } else { (side == 0) as u8 as f64 }, if side == 0 { gap } else { -gap } / 400.0];
            let r = rates[side].exp();
            for i in 0..3 {
                self.weight[l][i] += r * x[i] * x[i];
                self.link[l][i] += x[i] * (y - r) / self.weight[l][i];
            }
        }
        let edge = if m.f.neutral { 0.0 } else { HOME };
        let expect = 1.0 / (1.0 + 10f64.powf(-(gap + edge) / 400.0));
        let margin = m.hg as f64 - m.ag as f64;
        let got = if margin > 0.0 { 1.0 } else if margin == 0.0 { 0.5 } else { 0.0 };
        let d = K * (1.0 + margin.abs()).ln().max(0.7) * (got - expect);
        *self.rating[m.f.home as usize].as_mut().unwrap() += d;
        *self.rating[m.f.away as usize].as_mut().unwrap() -= d;
    }
}
