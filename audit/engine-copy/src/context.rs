// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! What is known about a match beforehand, apart from strength: rest, manager
//! tenure, division moves, current form against expectation, squad worth.
//! Built day by day from an as-of view.
use crate::backtest::{Said, Slate};
use crate::data::{Dataset, Fixture, PL, View};
use crate::market_value::Worth;
use crate::util::day;

pub const SIDE: usize = 13;
pub const NAMES: [&str; SIDE] = ["rest", "tenure", "newcomer", "from_above", "years_here", "goal_form", "chance_form", "concede_form", "chances_against_form", "points_per_match", "worth", "kept", "reds_last"];

#[derive(Clone, Copy, Debug)]
pub struct Side(pub [f32; SIDE]);

#[derive(Clone, Default)]
struct Club {
    last: i32,
    season: u16,
    comp: u8,
    previous: Option<u8>,
    years: u16,
    played: u16,
    points: u16,
    form: [f64; 4],
    reds: f32,
    worth: Option<(i32, Option<(f64, f64)>)>,
}

pub struct Context<'a> {
    d: &'a Dataset,
    worth: Option<&'a Worth>,
    clubs: Vec<Club>,
    cursor: usize,
    /// Average log worth of the division's clubs, refreshed as clubs are asked for.
    level: f64,
}

const FORM_DECAY: f64 = 0.8;

impl<'a> Context<'a> {
    pub fn new(d: &'a Dataset, worth: Option<&'a Worth>) -> Self {
        Context { d, worth, clubs: vec![Club::default(); d.clubs.len()], cursor: 0, level: f64::NAN }
    }

    /// `expected(row)` is the forecast that was made for a past match, if any.
    pub fn advance(&mut self, view: View, expected: impl Fn(&Fixture) -> Option<[f64; 2]>) {
        let rows = view.matches();
        while self.cursor < rows.len() {
            let m = &rows[self.cursor];
            self.cursor += 1;
            self.enter(&m.f);
            let l = expected(&m.f);
            let goals = [m.hg as f64, m.ag as f64];
            for (side, c) in [m.f.home, m.f.away].into_iter().enumerate() {
                let k = &mut self.clubs[c as usize];
                k.last = m.f.date;
                if !m.f.playoff {
                    k.played += 1;
                    k.points += if goals[side] > goals[1 - side] { 3 } else if goals[0] == goals[1] { 1 } else { 0 };
                }
                k.reds = m.stats.map_or(f32::NAN, |s| s.reds[side]);
                if let Some(l) = l {
                    let made = m.xg.map(|x| [x[0] as f64, x[1] as f64]).unwrap_or(goals);
                    let new = [goals[side] - l[side], made[side] - l[side], goals[1 - side] - l[1 - side], made[1 - side] - l[1 - side]];
                    for i in 0..4 {
                        k.form[i] = FORM_DECAY * k.form[i] + (1.0 - FORM_DECAY) * new[i];
                    }
                }
            }
        }
    }

    pub fn enter(&mut self, f: &Fixture) {
        for c in [f.home, f.away] {
            let k = &mut self.clubs[c as usize];
            if k.season != f.season {
                let gap = f.season - k.season;
                k.previous = (k.season > 0 && gap == 1).then_some(k.comp);
                k.years = if k.previous == Some(f.comp) { k.years + 1 } else { 0 };
                (k.season, k.comp, k.played, k.points) = (f.season, f.comp, 0, 0);
                k.form = k.form.map(|x| x * 0.5);
                k.worth = None;
            }
        }
    }

    pub fn side(&mut self, f: &Fixture, away: bool) -> Side {
        let c = if away { f.away } else { f.home };
        let start = day(&format!("{}-07-15", f.season)).unwrap();
        if f.comp == PL && let Some(w) = self.worth {
            let stale = self.clubs[c as usize].worth.is_none_or(|(d, _)| f.date - d > 20);
            if stale {
                let v = w.club(c, f.date, start);
                self.clubs[c as usize].worth = Some((f.date, v));
                let all: Vec<f64> = self.clubs.iter().filter(|k| k.season == f.season && k.comp == PL).filter_map(|k| Some(k.worth?.1?.0)).collect();
                self.level = all.iter().sum::<f64>() / all.len().max(1) as f64;
            }
        }
        let k = &self.clubs[c as usize];
        let since = self.d.spells.iter().filter(|s| s.club == c && s.from <= f.date).map(|s| s.from).max();
        let worth = k.worth.and_then(|w| w.1);
        let nan = f32::NAN;
        Side([
            if k.last == 0 { nan } else { (f.date - k.last).min(21) as f32 },
            since.map_or(nan, |s| (f.date - s).min(1500) as f32),
            (k.previous != Some(f.comp) && k.previous.is_none_or(|p| p > f.comp)) as u8 as f32,
            (k.previous.is_some_and(|p| p < f.comp)) as u8 as f32,
            k.years as f32,
            k.form[0] as f32, k.form[1] as f32, k.form[2] as f32, k.form[3] as f32,
            if k.played < 3 { nan } else { k.points as f32 / k.played as f32 },
            worth.map_or(nan, |w| (w.0 - self.level) as f32),
            worth.map_or(nan, |w| w.1 as f32),
            k.reds,
        ])
    }
}

/// Both sides' context for every match of the slate. `said` is the forecast used to measure form.
pub fn build(d: &Dataset, worth: Option<&Worth>, s: &[Slate], said: &[Said]) -> Vec<[Side; 2]> {
    let index: crate::util::HashMap<(u16, u8, u16, u16), usize> = s.iter().enumerate().map(|(i, x)| ((x.f.season, x.f.comp, x.f.home, x.f.away), i)).collect();
    let mut c = Context::new(d, worth);
    let mut out = Vec::with_capacity(s.len());
    let mut i = 0;
    while i < s.len() {
        let today = s[i].f.date;
        c.advance(d.as_of(today), |f| if f.playoff { None } else { index.get(&(f.season, f.comp, f.home, f.away)).map(|k| said[*k].rates.map(f64::exp)) });
        let j = i + s[i..].iter().take_while(|x| x.f.date == today).count();
        for x in &s[i..j] {
            c.enter(&x.f);
        }
        for x in &s[i..j] {
            out.push([c.side(&x.f, false), c.side(&x.f, true)]);
        }
        i = j;
    }
    out
}
