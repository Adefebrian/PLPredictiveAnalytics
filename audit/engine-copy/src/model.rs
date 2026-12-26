//! The released match model, fitted season by season, and a snapshot of one
//! division on one morning: what the model says about every match still to come.
use crate::data::{Fixture, PL};
use crate::experts::dynamic::Dynamic;
use crate::experts::trees::Trees;
use crate::facts::{Book, nothing_left};
use crate::season::Race;
use crate::lab::{Lab, fitted};
use crate::score::Shape;
use crate::layers::{self, Line, Rates, channels, country, lean, line_row, tree_row};
use crate::util::HashMap;

/// One season's fit, learned from all earlier seasons of every country.
pub struct Season {
    line: Line,
    trees: Vec<Trees>,
    /// Typical share of nothing left to play for, by twentieth of the season gone.
    lack: [f64; 20],
    /// How much of a club's distance from that level is still there some matches later.
    keep: [f64; 46],
}
pub struct Model {
    seasons: HashMap<u16, Season>,
    /// Walk-forward log rates of every match of the lab.
    pub rates: Rates,
    /// Shape of the goal counts, chosen before each season.
    pub shapes: HashMap<u16, Shape>,
}

impl Model {
    pub fn fit(lab: &Lab) -> Model {
        let (b, rates, trees) = fitted(lab);
        Model::of(lab, b, rates, trees)
    }
    pub fn of(lab: &Lab, b: crate::lab::Base, rates: Rates, trees: Vec<(u16, Vec<Trees>)>) -> Model {
        let mut lines: HashMap<u16, Line> = b.lines.into_iter().map(|l| (l.season, l)).collect();
        // Every club's season: (share gone, nothing left to play for), match by match.
        let mut walks: HashMap<(usize, u8, u16, u16), Vec<(i32, f64, f64)>> = HashMap::default();
        for (k, f) in lab.keys.iter().zip(&b.f) {
            let x = lab.slate(k).f;
            for (c, s) in [x.home, x.away].into_iter().zip(f) {
                walks.entry((k.land, x.comp, x.season, c)).or_default().push((x.date, s[11], s[10]));
            }
        }
        walks.values_mut().for_each(|w| w.sort_by_key(|x| x.0));
        let seasons = trees.into_iter().map(|(season, trees)| {
            let mut sum = [(0.0, 1e-9); 20];
            for (k, f) in lab.keys.iter().zip(&b.f).filter(|(k, _)| k.season < season) {
                let _ = k;
                for s in f {
                    let e = &mut sum[((s[11] * 20.0) as usize).min(19)];
                    e.0 += s[10];
                    e.1 += 1.0;
                }
            }
            let lack = sum.map(|x| x.0 / x.1);
            let off = |x: &(i32, f64, f64)| x.2 - lack[((x.1 * 20.0) as usize).min(19)];
            let mut on = [(0.0, 1e-9); 46];
            for (_, w) in walks.iter().filter(|(k, _)| k.2 < season) {
                for i in 0..w.len() {
                    for j in i..w.len().min(i + 46) {
                        on[j - i].0 += off(&w[i]) * off(&w[j]);
                        on[j - i].1 += off(&w[i]).powi(2);
                    }
                }
            }
            (season, Season { line: lines.remove(&season).unwrap(), trees, lack, keep: on.map(|x| (x.0 / x.1).clamp(0.0, 1.0)) })
        }).collect();
        let shapes = layers::chosen_shapes(lab, &rates);
        Model { seasons, rates, shapes }
    }
    /// Log scoring rates from what each channel says and the facts of both sides.
    pub fn say(&self, season: u16, country: f32, ch: &[[f64; 2]], f: &[[f64; 12]; 2]) -> [f64; 2] {
        let m = &self.seasons[&season];
        let base = [0, 1].map(|s| ch[0][s] + m.line.add(&line_row(ch, f, s)));
        [0, 1].map(|s| base[s] + lean(&m.trees, &tree_row(country, &base, ch, f, s)))
    }
}

/// In place of a number of matches ahead: a play-off tie.
pub const TIE: usize = usize::MAX;

/// One division on one morning.
#[derive(Clone)]
pub struct Snapshot<'a> {
    model: &'a Model,
    season: u16,
    country: f32,
    pub filters: Vec<Dynamic>,
    value: HashMap<u16, f64>,
    /// Matches played and points so far by each club, the points table, and the length of the season.
    played: HashMap<u16, (usize, i32)>,
    table: Vec<i32>,
    comp: u8,
    total: usize,
}
impl<'a> Snapshot<'a> {
    /// `fixtures`: the season's full list. `race`: the table on that morning. `value`: log squad
    /// value against the division, where known.
    pub fn take(model: &'a Model, lab: &Lab, land: usize, season: u16, race: &Race, fixtures: &[Fixture], value: HashMap<u16, f64>) -> Snapshot<'a> {
        let (comp, today) = (race.comp, race.today);
        let d = &lab.lands[land].d;
        let filters = channels().iter().map(|c| {
            let mut e = Dynamic::new(c.1, d);
            e.advance(d.as_of(today));
            for f in fixtures {
                e.enter(f);
            }
            e
        }).collect();
        let mut s = Snapshot { model, season, country: country(land, comp), filters, value, played: HashMap::default(), table: vec![], comp, total: 2 * (race.clubs.len() - 1) };
        s.table(race);
        s
    }
    /// Moves on to a later morning: every channel learns the matches played since, and `race` gives
    /// the new table.
    pub fn follow(&mut self, rows: &[crate::data::Match], race: &Race) {
        self.filters.iter_mut().for_each(|e| e.follow(rows, race.today));
        self.table(race);
    }
    /// Takes the table and matches played from `race`.
    pub fn table(&mut self, race: &Race) {
        let mut now: Vec<(usize, i32)> = race.deducted.iter().map(|d| (0, -*d as i32)).collect();
        for (h, a, x, y) in &race.played {
            for (c, own, opp) in [(*h, x, y), (*a, y, x)] {
                now[c as usize].0 += 1;
                now[c as usize].1 += if own > opp { 3 } else { (own == opp) as i32 };
            }
        }
        self.table = now.iter().map(|x| x.1).collect();
        self.table.sort_by(|a, b| b.cmp(a));
        self.played = race.clubs.iter().copied().zip(now).collect();
    }
    /// Log scoring rates of a match the clubs will play after `ahead` more of theirs. What is left
    /// to play for starts from today's table and fades to its usual level; in a play-off tie
    /// everything is at stake.
    pub fn say(&self, f: &Fixture, ahead: [usize; 2]) -> [f64; 2] {
        let ch: Vec<[f64; 2]> = self.filters.iter().map(|e| e.predict(f).0).collect();
        let facts = [f.home, f.away].iter().zip(ahead).map(|(c, a)| {
            let mut v = [f64::NAN; 12];
            v[0] = self.value.get(c).copied().unwrap_or(f64::NAN);
            let (m, (n, p)) = (&self.model.seasons[&self.season], self.played[c]);
            let usual = |n: usize| m.lack[(n * 20 / self.total).min(19)];
            let later = if a == TIE { n } else { n + a };
            v[11] = later as f64 / self.total as f64;
            v[10] = if a == TIE { 0.0 } else { (usual(later) + m.keep[a.min(45)] * (nothing_left(self.comp, &self.table, p, self.total.saturating_sub(n)) - usual(n))).clamp(0.0, 1.0) };
            v
        }).collect::<Vec<_>>();
        self.model.say(self.season, self.country, &ch, &[facts[0], facts[1]])
    }
}

/// Squad values of a division on one morning, against its average, from Transfermarkt records alone.
pub fn values(b: &Book, land: usize, comp: u8, clubs: &[u16], today: i32) -> HashMap<u16, f64> {
    if comp != PL || today < crate::util::day("2012-07-01").unwrap() {
        return HashMap::default();
    }
    let level = b.level(land, clubs, today);
    clubs.iter().filter_map(|c| Some((*c, b.squad_value(*b.club[land].get(c)?, today) - level))).filter(|x| x.1.is_finite()).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::util::day;

    /// The whole model again with every result, line-up, value and move from one day on turned to
    /// noise: not one forecast up to that day may change.
    #[test]
    fn later_rows_cannot_change_a_forecast() {
        let cut = day("2019-02-02").unwrap();
        let clean = Lab::new();
        let mut lands = crate::lab::lands(crate::data::Dataset::load().without_exam());
        for l in &mut lands {
            l.d.scramble_from(cut, 4);
            l.slate = crate::backtest::slate(&l.d, 0);
        }
        let mut dirty = Lab::of(lands, 2024);
        dirty.spoil = Some(cut);
        let (a, b) = (Model::fit(&clean).rates, Model::fit(&dirty).rates);
        let (mut same, mut moved) = (0, 0);
        for ((k, x), y) in clean.keys.iter().zip(&a).zip(&b) {
            if clean.slate(k).f.date <= cut {
                assert_eq!(x, y);
                same += 1;
            } else {
                moved += (x != y) as usize;
            }
        }
        assert!(same > 10_000 && moved > 5_000, "{same} {moved}");
    }

    /// A snapshot on the morning of a match says what the walk-forward run said. The small gap
    /// left is the filter's: the walk-forward run enters fixtures one day at a time.
    #[test]
    fn snapshot_agrees_with_walk_forward() {
        let lab = Lab::new();
        let m = Model::fit(&lab);
        let b = lab.book();
        for (land, date) in [(0, "2023-12-26"), (2, "2022-11-06"), (4, "2021-09-19")] {
            let today = day(date).unwrap();
            let on: Vec<usize> = (0..lab.keys.len()).filter(|i| lab.keys[*i].land == land && lab.slate(&lab.keys[*i]).f.date == today && lab.slate(&lab.keys[*i]).f.comp == PL).collect();
            assert!(!on.is_empty());
            let season = lab.keys[on[0]].season;
            let fixtures: Vec<Fixture> = lab.lands[land].d.season_slate(season, PL).into_iter().map(|x| x.0).collect();
            let mut clubs: Vec<u16> = fixtures.iter().map(|f| f.home).collect();
            clubs.sort();
            clubs.dedup();
            let race = crate::coverage::race_at(&lab.lands[land].d, season, PL, today).0;
            let s = Snapshot::take(&m, &lab, land, season, &race, &fixtures, values(&b, land, PL, &clubs, today));
            for i in on {
                let f = lab.slate(&lab.keys[i]).f;
                let (a, w) = (s.say(&f, [0, 0]), m.rates[i]);
                assert!((a[0] - w[0]).abs() < 0.02 && (a[1] - w[1]).abs() < 0.02, "{date}: {a:?} against {w:?}");
            }
        }
    }
}
