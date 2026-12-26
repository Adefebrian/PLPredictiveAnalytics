// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! Season totals that run past the results. The FBref file was saved after a match whose result is not
//! on file; the same match is still to be played in the forecast, so what it added is taken off again.
//! Minutes and starts of every man are known on both sides, so only the clubs that are ahead change.
use crate::data::{Dataset, PL, Table};
use crate::roster::same;
use crate::util::{HashMap, day};

pub struct Stop {
    /// Minutes by the results' own source, by club.
    minutes: HashMap<u16, Vec<(String, f64)>>,
    /// Clubs with more matches in FBref than on file.
    pub ahead: Vec<u16>,
    /// Assists named for goals of matches that are not on file, by club.
    helped: HashMap<u16, Vec<String>>,
}
impl Stop {
    pub fn load(d: &Dataset, today: i32) -> Stop {
        let mut played: HashMap<u16, f64> = HashMap::default();
        for m in d.as_of(today).matches().iter().filter(|m| m.f.season == 2026 && m.f.comp == PL) { for c in [m.f.home, m.f.away] { *played.entry(c).or_default() += 1.0 } }
        let mut starts: HashMap<u16, f64> = HashMap::default();
        let t = Table::read_if("fbref-2627/players_data_light-2026_2027.csv", |c, r| r[c["Comp"]].contains("Premier League"));
        for r in &t.rows { if let Some(c) = d.clubs.get(t.s(r, "Squad")) { *starts.entry(c).or_default() += t.n(r, "Starts").unwrap_or(0.0) } }
        let mut ahead: Vec<u16> = starts.iter().filter(|(c, n)| (*n / 11.0).round() > played.get(c).copied().unwrap_or(0.0)).map(|x| *x.0).collect();
        ahead.sort();
        let mut minutes: HashMap<u16, Vec<(String, f64)>> = HashMap::default();
        let t = Table::read_if("nightly/squads.csv", |c, r| &r[c["season"]] == "2026");
        for r in &t.rows { if let Some(c) = d.clubs.get(t.s(r, "club")).filter(|c| ahead.contains(c)) { minutes.entry(c).or_default().push((t.s(r, "player").into(), t.n(r, "minutes").unwrap_or(0.0))) } }
        let mut helped: HashMap<u16, Vec<String>> = HashMap::default();
        let t = Table::read("season-2627/match_events.csv");
        for r in t.rows.iter().filter(|r| day(t.s(r, "date")).is_some_and(|x| x >= today) && !t.s(r, "assist_by").is_empty()) {
            if let Some(c) = d.clubs.get(t.s(r, "team")).filter(|c| ahead.contains(c)) { helped.entry(c).or_default().push(t.s(r, "assist_by").into()) }
        }
        Stop { minutes, ahead, helped }
    }
    /// Part of a man's totals that was earned in matches on file, by his minutes on both sides.
    pub fn part(&self, club: u16, name: &str, minutes: f64) -> f64 {
        if !self.ahead.contains(&club) || minutes <= 0.0 { return 1.0 }
        let Some(m) = self.minutes.get(&club).and_then(|v| same(name, v, |x| &x.0)) else { return 1.0 };
        // Both sources round differently by a few minutes.
        if m.1 + 5.0 >= minutes { 1.0 } else { m.1 / minutes }
    }
    /// Assists on file: the total less those named in matches that are not.
    pub fn assists(&self, club: u16, name: &str, total: u32) -> u32 {
        let man = [(name.to_string(), ())];
        let late = self.helped.get(&club).map_or(0, |v| v.iter().filter(|h| same(h, &man, |x| &x.0).is_some()).count());
        total.saturating_sub(late as u32)
    }
}

/// Clean sheets by goalkeeper, held to those his club has on file. Too many come from a match that is not
/// on file or from two men who shared one, where only the man who began it counts. `men`: (count, starts,
/// minutes); the man with the most minutes beyond his starts loses first, then the one with the most.
pub fn sheets(men: &mut [(usize, f64, f64)], on_file: usize) {
    while men.iter().map(|m| m.0).sum::<usize>() > on_file {
        let k = (0..men.len()).filter(|k| men[*k].0 > 0).max_by(|a, b| {
            let extra = |k: usize| (men[k].2 - 90.0 * men[k].1).max(0.0);
            extra(*a).total_cmp(&extra(*b)).then(men[*a].0.cmp(&men[*b].0))
        }).unwrap();
        men[k].0 -= 1;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_shared_clean_sheet_stays_with_the_man_who_began() {
        let mut v = [(2, 12.0, 1064.0), (2, 3.0, 286.0)];
        sheets(&mut v, 3);
        assert_eq!([v[0].0, v[1].0], [2, 1]);
        let mut v = [(5, 15.0, 1350.0)];
        sheets(&mut v, 4);
        assert_eq!(v[0].0, 4);
    }
    /// Every total the forecast starts from ends with the last match on file.
    #[test]
    fn season_totals_stop_with_the_results() {
        let d = Dataset::load();
        let today = d.last_day() + 1;
        let s = Stop::load(&d, today);
        let r = crate::roster::load(&d, today);
        let rows: Vec<_> = d.as_of(today).matches().iter().filter(|m| m.f.season == 2026).copied().collect();
        for (c, men) in &r.by_club {
            let games: Vec<_> = rows.iter().filter(|m| m.f.home == *c || m.f.away == *c).collect();
            let name = d.clubs.name(*c);
            let goals: u32 = games.iter().map(|m| if m.f.home == *c { m.hg } else { m.ag } as u32).sum();
            let starts: f64 = men.iter().filter_map(|i| r.players[*i].so_far).map(|s| s.starts).sum();
            // One club's article gives no starts; the others may be out by a man or two over the season.
            assert!(starts <= 11.0 * games.len() as f64 + 2.0, "{name}: {starts} starts in {} matches", games.len());
            assert!(men.iter().map(|i| r.players[*i].goals).sum::<u32>() <= goals, "{name}");
            if games[0].f.comp == PL { assert!(men.iter().filter_map(|i| r.players[*i].assists).sum::<u32>() <= goals, "{name}") }
        }
        // The file that is ahead, brought back: minutes agree with the results' own source.
        let t = Table::read_if("fbref-2627/players_data_light-2026_2027.csv", |c, r| r[c["Comp"]].contains("Premier League"));
        for c in &s.ahead {
            let on: f64 = t.rows.iter().filter(|r| d.clubs.get(t.s(r, "Squad")) == Some(*c)).map(|r| { let m = t.n(r, "Min").unwrap_or(0.0); m * s.part(*c, t.s(r, "Player"), m) }).sum();
            let games = rows.iter().filter(|m| m.f.home == *c || m.f.away == *c).count() as f64;
            assert!((on / 990.0 - games).abs() < 0.35, "{}: {:.2} matches of minutes, {games} on file", d.clubs.name(*c), on / 990.0);
        }
    }
}
