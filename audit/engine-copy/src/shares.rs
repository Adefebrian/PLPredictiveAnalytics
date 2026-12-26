// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! Who scores and who sets up a club's goals. A player's rate per 90 minutes is
//! a blend of his chances and goals so far with the average of his position;
//! his share of a team goal is that rate over the rates of all on the pitch.
use crate::history::{ChanceRow, chance_rows};
use crate::metrics::Judged;
use rayon::prelude::*;
use crate::util::HashMap;

#[derive(Clone, Copy, Debug)]
pub struct Blend {
    /// Weight of expected goals against goals.
    pub chances: f64,
    /// Prior weight, in full matches at the position's average.
    pub prior: f64,
    /// Matches played in the league (380 a season) after which a record counts half.
    pub half_life: f64,
}
/// Chosen on 2016/17 to 2019/20; judged on 2020/21 to 2023/24.
pub const SCORING: Blend = Blend { chances: 0.85, prior: 6.0, half_life: 400.0 };
pub const ASSISTING: Blend = Blend { chances: 1.0, prior: 6.0, half_life: 400.0 };
/// A record of goals without chances says less: its best prior was 24 matches, not 6.
pub const GOALS_ONLY: f64 = 0.25;

/// Decayed record of one player: 90s, goals, expected goals.
#[derive(Clone, Copy, Debug, Default)]
pub struct Record {
    pub at: f64,
    pub nineties: f64,
    pub hits: f64,
    pub chances: f64,
}
impl Record {
    pub fn add(&mut self, now: f64, half_life: f64, nineties: f64, hits: f64, chances: f64) {
        let d = 0.5f64.powf((now - self.at) / half_life);
        *self = Record { at: now, nineties: self.nineties * d + nineties, hits: self.hits * d + hits, chances: self.chances * d + chances };
    }
    pub fn rate(&self, now: f64, b: &Blend, usual: f64) -> f64 {
        let d = 0.5f64.powf((now - self.at) / b.half_life);
        (b.prior * usual + d * (b.chances * self.chances + (1.0 - b.chances) * self.hits)) / (b.prior + d * self.nineties)
    }
}

/// Every player is worth something: a keeper scores roughly once in 40,000 matches' minutes.
pub const FLOOR: f64 = 0.0002;

/// Loss of naming the scorer (or helper) among those on the pitch, one entry per goal.
fn name_the_man(rows: &[(u16, usize, Vec<ChanceRow>)], assists: bool, b: Option<Blend>, seasons: std::ops::RangeInclusive<u16>) -> Vec<Judged> {
    let mut all: HashMap<u32, Record> = HashMap::default();
    let mut usual = [[0.0f64; 2]; 4];
    let mut out = vec![];
    let took = |p: &ChanceRow| if assists { (p.assists, p.xa) } else { (p.goals, p.xg) };
    let mut i = 0;
    while i < rows.len() {
        let j = (i + 2).min(rows.len());
        for (season, order, side) in &rows[i..j] {
            if !seasons.contains(season) {
                continue;
            }
            let now = *order as f64;
            let w: Vec<f64> = side.iter().map(|p| {
                let base = usual[p.role as usize][0] / usual[p.role as usize][1].max(1.0);
                let r = match b {
                    Some(b) => all.get(&p.player).map_or(base, |r| r.rate(now, &b, base)),
                    None => base,
                };
                (r + FLOOR) * p.minutes.max(1.0)
            }).collect();
            let total: f64 = w.iter().sum();
            for (p, w) in side.iter().zip(&w) {
                for _ in 0..took(p).0 as usize {
                    out.push(Judged { p: [w / total, 0.0, 0.0], exact: 1.0, result: 0, block: (*order / 10) as u32 });
                }
            }
        }
        for (_, order, side) in &rows[i..j] {
            for p in side {
                let (hit, chance) = took(p);
                let u = &mut usual[p.role as usize];
                u[0] += hit;
                u[1] += p.minutes / 90.0;
                let h = b.map_or(1e9, |b| b.half_life);
                all.entry(p.player).or_default().add(*order as f64, h, p.minutes / 90.0, hit, chance);
            }
        }
        i = j;
    }
    out
}

pub fn audit() {
    let rows = chance_rows();
    for (what, assists, used) in [("scorer", false, SCORING), ("helper", true, ASSISTING)] {
        let grid: Vec<Blend> = [0.0, 0.5, 0.7, 0.85, 1.0].into_iter()
            .flat_map(|c| [3.0, 6.0, 12.0, 24.0].into_iter().flat_map(move |k| [150.0, 400.0, 1000.0].into_iter().map(move |h| Blend { chances: c, prior: k, half_life: h })))
            .collect();
        let loss = |b: Option<Blend>, s: std::ops::RangeInclusive<u16>| { let v = name_the_man(&rows, assists, b, s); v.iter().map(Judged::log_loss).sum::<f64>() / v.len() as f64 };
        let mut tried: Vec<(f64, Blend)> = grid.par_iter().map(|b| (loss(Some(*b), 2016..=2019), *b)).collect();
        tried.sort_by(|a, b| a.0.total_cmp(&b.0));
        println!("naming the {what}, 2016/17 to 2019/20: best {:.4} {:?}; best without chances {:?}", tried[0].0, tried[0].1, tried.iter().find(|t| t.1.chances == 0.0).unwrap());
        println!("   in use {used:?}: {:.4}", loss(Some(used), 2016..=2019));
        let base = name_the_man(&rows, assists, None, 2020..=2023);
        for (n, b) in [("in use", used), ("goals only", tried.iter().find(|t| t.1.chances == 0.0).unwrap().1)] {
            let v = name_the_man(&rows, assists, Some(b), 2020..=2023);
            let (d, lo, hi) = crate::metrics::paired(&base, &v, Judged::log_loss);
            println!("   judged 2020/21 to 2023/24, {n}: position average {:.4}, blend {:.4}, change {d:+.4} [{lo:+.4}, {hi:+.4}] over {} goals", base.iter().map(Judged::log_loss).sum::<f64>() / base.len() as f64, v.iter().map(Judged::log_loss).sum::<f64>() / v.len() as f64, v.len());
        }
    }
}
