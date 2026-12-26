// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! Formations. A manager carries his shape with him, so his own record at any
//! recorded club counts together with the club's.
use crate::clubs::ClubIds;
use crate::data::Table;
use crate::metrics::Judged;
use crate::util::{day, plain};
use crate::util::HashMap;

pub struct Shapes {
    /// (date, club, manager, formation) in date order, all recorded competitions.
    rows: Vec<(i32, u16, String, u16)>,
    pub names: Vec<String>,
}
/// Matches looked back on, and the weight of the general mix, in matches.
const BACK: usize = 40;
const GENERAL: f64 = 1.5;

impl Shapes {
    pub fn load(clubs: &ClubIds) -> Shapes {
        let t = Table::read("transfermarkt/games.csv");
        let mut names: Vec<String> = vec![];
        let mut rows = vec![];
        for r in &t.rows {
            for (c, m, f) in [("home_club_name", "home_club_manager_name", "home_club_formation"), ("away_club_name", "away_club_manager_name", "away_club_formation")] {
                let digits: String = t.s(r, f).chars().take_while(|c| c.is_ascii_digit() || *c == '-').collect();
                let shape = digits.trim_end_matches('-').to_string();
                if shape.split('-').filter_map(|x| x.parse::<u32>().ok()).sum::<u32>() != 10 {
                    continue;
                }
                let k = names.iter().position(|n| *n == shape).unwrap_or_else(|| { names.push(shape); names.len() - 1 });
                rows.push((day(t.s(r, "date")).unwrap(), clubs.get(t.s(r, c)).unwrap_or(u16::MAX), plain(t.s(r, m)), k as u16));
            }
        }
        rows.sort();
        Shapes { rows, names }
    }
    /// Chance of every shape for a club under a manager, from matches before `today`.
    /// Also how many of his and of the club's matches it rests on.
    pub fn chances(&self, club: u16, manager: &str, today: i32, use_manager: bool) -> (Vec<f64>, usize, usize) {
        let end = self.rows.partition_point(|r| r.0 < today);
        let mut p = vec![0.0; self.names.len()];
        let general = &self.rows[end.saturating_sub(4000)..end];
        for r in general {
            p[r.3 as usize] += GENERAL / general.len().max(1) as f64;
        }
        p.iter_mut().for_each(|x| *x += 0.002 / self.names.len() as f64);
        let mut take = |own: bool| {
            let mut n = 0;
            for r in self.rows[..end].iter().rev().filter(|r| if own { r.2 == manager } else { r.1 == club && (!use_manager || r.2 != manager) }).take(BACK) {
                // Recent matches count most; the club under someone else says less.
                p[r.3 as usize] += 0.95f64.powi(n) * if own { 1.0 } else if use_manager { 0.15 } else { 1.0 };
                n += 1;
            }
            n as usize
        };
        let a = if use_manager { take(true) } else { 0 };
        let b = take(false);
        let s: f64 = p.iter().sum();
        p.iter_mut().for_each(|x| *x /= s);
        (p, a, b)
    }
}

pub fn audit(clubs: &ClubIds, before: i32) {
    let s = Shapes::load(clubs);
    let own: std::collections::HashSet<u16> = clubs.names.iter().enumerate().map(|x| x.0 as u16).collect();
    let test: Vec<&(i32, u16, String, u16)> = s.rows.iter().filter(|r| own.contains(&r.1) && r.0 >= day("2016-08-01").unwrap() && r.0 < before).collect();
    let mut cache: HashMap<(i32, u16, bool), Vec<f64>> = HashMap::default();
    let mut j = |with: bool| -> Vec<Judged> {
        test.iter().map(|r| {
            let p = cache.entry((r.0, r.1, with)).or_insert_with(|| s.chances(r.1, &r.2, r.0, with).0);
            Judged { p: [p[r.3 as usize], 0.0, 0.0], exact: 1.0, result: 0, block: r.0 as u32 / 7 }
        }).collect()
    };
    let (a, b) = (j(false), j(true));
    let (d, lo, hi) = crate::metrics::paired(&a, &b, Judged::log_loss);
    println!("formation of the next match, {} club matches since 2016/17: club record {:.4}, manager and club {:.4}, change {d:+.4} [{lo:+.4}, {hi:+.4}]", test.len(), a.iter().map(Judged::log_loss).sum::<f64>() / a.len() as f64, b.iter().map(Judged::log_loss).sum::<f64>() / b.len() as f64);
}
