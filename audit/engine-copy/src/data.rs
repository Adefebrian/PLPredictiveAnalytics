//! Loads every match into one date-ordered list and hands it out only through
//! an as-of view. A forecast takes a `Fixture`, which carries no result, and a
//! `View`, which cannot reach a later row.
use crate::clubs::{ClubIds, Registered};
#[cfg(test)]
use crate::util::Rng;
use crate::util::day;
use serde::Deserialize;
use crate::util::HashMap;
use std::path::{Path, PathBuf};

pub const PL: u8 = 0;
pub const CH: u8 = 1;
pub const L1: u8 = 2;
/// Season 2025/26 is the locked exam.
pub const EXAM: u16 = 2025;

pub fn root() -> PathBuf {
    // AUDIT: the copy lies one folder deeper.
    Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap().parent().unwrap().to_path_buf()
}
/// AUDIT: parts switched off by name, `AUDIT_OFF=nxg,value`.
pub fn off(name: &str) -> bool {
    static L: std::sync::OnceLock<Vec<String>> = std::sync::OnceLock::new();
    L.get_or_init(|| std::env::var("AUDIT_OFF").unwrap_or_default().split(',').map(String::from).collect()).iter().any(|x| x == name)
}
/// AUDIT: everything dated on or after this day is destroyed before the model is built.
pub fn cut() -> Option<i32> {
    static C: std::sync::OnceLock<Option<i32>> = std::sync::OnceLock::new();
    *C.get_or_init(|| std::env::var("AUDIT_CUT").ok().and_then(|s| day(&s)))
}
fn destroy(v: &mut [Match]) {
    let Some(c) = cut() else { return };
    let mut r = crate::util::Rng::new(20261226);
    for m in v.iter_mut().filter(|m| m.f.date >= c) {
        m.hg = r.below(9) as u8;
        m.ag = r.below(9) as u8;
        m.half = None;
        m.xg = m.xg.map(|_| [r.f() as f32 * 9.0, r.f() as f32 * 9.0]);
        if let Some(s) = &mut m.stats {
            s.shots = [r.f() as f32 * 40.0, r.f() as f32 * 40.0];
            s.on_target = [r.f() as f32 * 20.0, r.f() as f32 * 20.0];
        }
    }
}
pub fn raw(p: &str) -> PathBuf {
    root().join("data/raw").join(p)
}

/// Second locked exam: Spain, Germany, Italy and France, seasons 2024/25 and 2025/26.
/// Transfermarkt holds the same matches, so its rows for these clubs in that window are
/// dropped inside `Table`, the only way any module reads a CSV file.
pub mod sealed {
    use super::*;
    use std::sync::OnceLock;
    use std::sync::atomic::{AtomicBool, Ordering};

    pub const LEAGUES: [&str; 4] = ["ES1", "L1", "IT1", "FR1"];
    pub const FROM: &str = "2024-07-01";
    pub const UNTIL: &str = "2026-07-01";
    static OPEN: AtomicBool = AtomicBool::new(false);

    /// Called once, by the exam command.
    pub fn open() {
        OPEN.store(true, Ordering::SeqCst);
    }
    pub fn is_open() -> bool {
        OPEN.load(Ordering::SeqCst)
    }
    /// Every match of a club of these four countries inside the window: league, cup and Europe.
    fn games() -> &'static std::collections::HashSet<u32> {
        static IDS: OnceLock<std::collections::HashSet<u32>> = OnceLock::new();
        IDS.get_or_init(|| {
            let c = Table::unguarded("transfermarkt/clubs.csv", |_, _| true);
            let clubs: std::collections::HashSet<String> = c.rows.iter().filter(|r| LEAGUES.contains(&c.s(r, "domestic_competition_id"))).map(|r| c.s(r, "club_id").to_string()).collect();
            let g = Table::unguarded("transfermarkt/games.csv", |c, r| (FROM..UNTIL).contains(&&r[c["date"]]));
            g.rows.iter()
                .filter(|r| LEAGUES.contains(&g.s(r, "competition_id")) || clubs.contains(g.s(r, "home_club_id")) || clubs.contains(g.s(r, "away_club_id")))
                .map(|r| g.s(r, "game_id").parse().unwrap())
                .collect()
        })
    }
    /// The test a row of this file must pass, or None when the file holds no matches.
    pub fn keep(p: &str) -> Option<impl Fn(&HashMap<String, usize>, &csv::StringRecord) -> bool> {
        let matches = ["games", "club_games", "appearances", "game_events", "game_lineups"].iter().any(|f| p == format!("transfermarkt/{f}.csv"));
        (matches && !is_open()).then(|| {
            let ids = games();
            move |c: &HashMap<String, usize>, r: &csv::StringRecord| !r[c["game_id"]].parse().is_ok_and(|id: u32| ids.contains(&id))
        })
    }
    /// Where one season of a league lies. The exam's seasons have no path while it is closed.
    pub fn season_file(folder: &str, season: u16) -> String {
        let name = format!("season-{:02}{:02}.csv", season % 100, (season + 1) % 100);
        match folder.strip_prefix("other-leagues/") {
            Some(league) if season >= 2024 => {
                assert!(is_open(), "the second exam is sealed");
                format!("sealed-exam-2/{league}/{name}")
            }
            _ => format!("{folder}/{name}"),
        }
    }
}

/// A CSV file addressed by column name.
pub struct Table {
    cols: HashMap<String, usize>,
    pub rows: Vec<csv::StringRecord>,
}
impl Table {
    pub fn read(p: &str) -> Table {
        Self::read_if(p, |_, _| true)
    }
    pub fn read_if(p: &str, keep: impl Fn(&HashMap<String, usize>, &csv::StringRecord) -> bool) -> Table {
        assert!(!p.contains("sealed") || sealed::is_open(), "the second exam is sealed");
        match sealed::keep(p) {
            Some(open) => Self::unguarded(p, |c, r| keep(c, r) && open(c, r)),
            None => Self::unguarded(p, keep),
        }
    }
    fn unguarded(p: &str, keep: impl Fn(&HashMap<String, usize>, &csv::StringRecord) -> bool) -> Table {
        let path = raw(p);
        let f = std::fs::File::open(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
        let mut r = csv::ReaderBuilder::new().flexible(true).from_reader(std::io::BufReader::with_capacity(1 << 20, f));
        let mut cols = HashMap::default();
        for (i, h) in r.headers().unwrap().iter().enumerate() {
            cols.entry(h.trim_start_matches('\u{feff}').to_string()).or_insert(i);
        }
        // AUDIT: rows of every dated Transfermarkt and nightly file from the cut on are dropped at the door.
        let dated = cut().filter(|_| p.starts_with("transfermarkt/") || p == "nightly/manager-spells.csv").and_then(|c| ["date", "transfer_date", "first_match"].iter().find_map(|k| cols.get(*k)).map(|i| (*i, c)));
        let rows = r.records().map(|x| x.unwrap()).filter(|x| dated.is_none_or(|(i, c)| x.get(i).and_then(day).is_none_or(|d| d < c))).filter(|x| keep(&cols, x)).collect();
        Table { cols, rows }
    }
    pub fn col(&self, name: &str) -> usize {
        *self.cols.get(name).unwrap_or_else(|| panic!("no column {name}"))
    }
    pub fn s<'a>(&self, r: &'a csv::StringRecord, name: &str) -> &'a str {
        r.get(self.col(name)).unwrap_or("")
    }
    pub fn n(&self, r: &csv::StringRecord, name: &str) -> Option<f64> {
        self.s(r, name).trim().parse().ok()
    }
}

/// A match without its result: all a forecast may know in advance.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Fixture {
    pub date: i32,
    pub season: u16,
    pub comp: u8,
    pub home: u16,
    pub away: u16,
    pub mw: u8,
    pub playoff: bool,
    pub neutral: bool,
}

/// Shots, shots on target, corners, fouls, yellows, reds: home then away.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Stats {
    pub shots: [f32; 2],
    pub on_target: [f32; 2],
    pub corners: [f32; 2],
    pub fouls: [f32; 2],
    pub yellows: [f32; 2],
    pub reds: [f32; 2],
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Match {
    pub f: Fixture,
    pub hg: u8,
    pub ag: u8,
    pub half: Option<(u8, u8)>,
    pub stats: Option<Stats>,
    /// Expected goals from a shot model, where a source gives them.
    pub xg: Option<[f32; 2]>,
}

pub struct Spell {
    pub club: u16,
    pub from: i32,
    pub manager: String,
}

pub struct Dataset {
    pub clubs: ClubIds,
    pub registry: Vec<Registered>,
    matches: Vec<Match>,
    pub spells: Vec<Spell>,
    /// 2026/27 matches still to play, with their source id and details.
    pub upcoming: Vec<(String, Fixture)>,
}

/// Rows strictly before `day`. The only way any model sees results.
#[derive(Clone, Copy)]
pub struct View<'a> {
    pub day: i32,
    rows: &'a [Match],
}
impl<'a> View<'a> {
    pub fn matches(&self) -> &'a [Match] {
        self.rows
    }
}

impl Dataset {
    pub fn as_of(&self, day: i32) -> View<'_> {
        let peek = std::env::var("AUDIT_PEEK").is_ok() as i32; // AUDIT: a deliberate leak, to show the test sees one.
        let k = self.matches.partition_point(|m| m.f.date < day + peek);
        View { day, rows: &self.matches[..k] }
    }
    pub fn last_day(&self) -> i32 {
        self.matches.last().map_or(0, |m| m.f.date)
    }
    /// Fixtures to forecast in a test, with results held apart for scoring.
    pub fn season_slate(&self, season: u16, comp: u8) -> Vec<(Fixture, (u8, u8))> {
        self.matches.iter().filter(|m| m.f.season == season && m.f.comp == comp).map(|m| (m.f, (m.hg, m.ag))).collect()
    }
    /// Every match, for judging only (never passed to a model).
    pub fn judge_rows(&self) -> &[Match] {
        &self.matches
    }
    /// The development copy: the exam season and everything after it are gone.
    pub fn without_exam(mut self) -> Dataset {
        self.matches.retain(|m| m.f.season < EXAM);
        self.spells.retain(|s| s.from < day("2025-07-01").unwrap());
        self.upcoming.clear();
        self
    }
    /// Test helper: replaces every result from `day` on with noise.
    #[cfg(test)]
    pub fn scramble_from(&mut self, from: i32, seed: u64) {
        let mut r = Rng::new(seed);
        for m in self.matches.iter_mut().filter(|m| m.f.date >= from) {
            m.hg = r.below(9) as u8;
            m.ag = r.below(9) as u8;
            m.half = None;
            m.xg = Some([r.f() as f32 * 9.0, r.f() as f32 * 9.0]);
            if let Some(s) = &mut m.stats {
                s.shots = [r.f() as f32 * 40.0, r.f() as f32 * 40.0];
                s.on_target = [r.f() as f32 * 20.0, r.f() as f32 * 20.0];
            }
        }
    }
    pub fn load() -> Dataset {
        load()
    }
    /// One top division from football-data files (`folder/season-YYZZ.csv`), a country on its own.
    pub fn single(folder: &str, seasons: std::ops::RangeInclusive<u16>) -> Dataset {
        let mut clubs = ClubIds::default();
        let mut matches = vec![];
        for season in seasons {
            let t = Table::read(&sealed::season_file(folder, season));
            for r in t.rows.iter().filter(|r| !t.s(r, "HomeTeam").is_empty()) {
                let f = Fixture {
                    date: day(t.s(r, "Date")).unwrap(), season, comp: PL, home: clubs.id(t.s(r, "HomeTeam")), away: clubs.id(t.s(r, "AwayTeam")),
                    mw: 0, playoff: false, neutral: false,
                };
                let half = t.n(r, "HTHG").zip(t.n(r, "HTAG")).map(|(h, a)| (h as u8, a as u8));
                let (Some(hg), Some(ag)) = (t.n(r, "FTHG"), t.n(r, "FTAG")) else { continue };
                matches.push(Match { f, hg: hg as u8, ag: ag as u8, half, stats: stats(&t, r), xg: None });
            }
        }
        matches.sort_by_key(|m| (m.f.date, m.f.home));
        destroy(&mut matches);
        if off("fshots") { matches.iter_mut().for_each(|m| m.stats = None); }
        Dataset { clubs, registry: vec![], matches, spells: vec![], upcoming: vec![] }
    }
}

#[derive(Deserialize)]
struct OpenFile {
    matches: Vec<OpenMatch>,
}
#[derive(Deserialize)]
struct OpenMatch {
    date: String,
    team1: String,
    team2: String,
    #[serde(default)]
    score: serde_json::Value,
}

fn comp_of(name: &str) -> u8 {
    if name == "Premier League" { PL } else { CH }
}

/// The datasets a lab runs on, in its order of countries.
pub type Worlds<'a> = &'a [&'a Dataset];

/// Match statistics in the football-data column names.
fn stats(t: &Table, r: &csv::StringRecord) -> Option<Stats> {
    let g = |a: &str, b: &str| Some([t.n(r, a)? as f32, t.n(r, b)? as f32]);
    Some(Stats { shots: g("HS", "AS")?, on_target: g("HST", "AST")?, corners: g("HC", "AC")?, fouls: g("HF", "AF")?, yellows: g("HY", "AY")?, reds: g("HR", "AR")? })
}

fn load() -> Dataset {
    let registry: Vec<Registered> = serde_json::from_slice(&std::fs::read(root().join("data/clubs.json")).unwrap()).unwrap();
    let mut clubs = ClubIds::default();
    for c in &registry {
        clubs.id(&c.name);
    }
    let mut out: Vec<Match> = Vec::new();
    let num = |t: &Table, r: &csv::StringRecord, c: &str| t.n(r, c).unwrap_or(0.0) as u8;
    let half = |t: &Table, r: &csv::StringRecord| Some((t.n(r, "half_time_home")? as u8, t.n(r, "half_time_away")? as u8));

    let t = Table::read("nightly/results-archive.csv");
    let mut have = std::collections::HashSet::new();
    for r in &t.rows {
        let (comp, season) = (comp_of(t.s(r, "competition")), t.n(r, "season").unwrap() as u16);
        have.insert((comp, season));
        let f = Fixture {
            date: day(t.s(r, "date_uk")).unwrap(), season, comp,
            home: clubs.id(t.s(r, "home")), away: clubs.id(t.s(r, "away")),
            mw: num(&t, r, "matchweek"), playoff: false, neutral: false,
        };
        out.push(Match { f, hg: num(&t, r, "home_score"), ag: num(&t, r, "away_score"), half: half(&t, r), stats: None, xg: None });
    }
    for season in 2010..2026u16 {
        if off("openfootball") { break }
        for (tier, comp) in [(2, CH), (3, L1)] {
            if have.contains(&(comp, season)) {
                continue;
            }
            let path = raw(&format!("openfootball/{season}-{:02}.en.{tier}.json", (season + 1) % 100));
            let Ok(bytes) = std::fs::read(path) else { continue };
            let file: OpenFile = serde_json::from_slice(&bytes).unwrap();
            for m in file.matches {
                let pair = |k: &str| {
                    let v = m.score.get(k)?;
                    Some((v.get(0)?.as_u64()? as u8, v.get(1)?.as_u64()? as u8))
                };
                let Some(ft) = pair("ft") else { continue };
                let f = Fixture {
                    date: day(&m.date).unwrap(), season, comp, home: clubs.id(&m.team1), away: clubs.id(&m.team2),
                    mw: 0, playoff: false, neutral: false,
                };
                out.push(Match { f, hg: ft.0, ag: ft.1, half: pair("ht"), stats: None, xg: None });
            }
        }
    }
    let t = Table::read("nightly/matches.csv");
    let mut upcoming = Vec::new();
    for r in &t.rows {
        let f = Fixture {
            date: day(t.s(r, "date_uk")).unwrap(), season: t.n(r, "season").unwrap() as u16, comp: comp_of(t.s(r, "competition")),
            home: clubs.id(t.s(r, "home")), away: clubs.id(t.s(r, "away")),
            mw: num(&t, r, "matchweek"), playoff: false, neutral: false,
        };
        if t.s(r, "status") == "played" {
            out.push(Match { f, hg: num(&t, r, "home_score"), ag: num(&t, r, "away_score"), half: half(&t, r), stats: None, xg: None });
        } else {
            upcoming.push((t.s(r, "match_id").to_string(), f));
        }
    }
    out.sort_by_key(|m| (m.f.date, m.f.comp, m.f.home));

    // A second meeting at the same ground in one Championship season is a play-off tie; the last one is the final.
    let mut seen = std::collections::HashSet::new();
    let mut count: HashMap<u16, usize> = HashMap::default();
    let mut last: HashMap<u16, usize> = HashMap::default();
    for i in 0..out.len() {
        let f = &mut out[i].f;
        if f.comp != CH {
            continue;
        }
        let n = count.entry(f.season).or_default();
        *n += 1;
        if !seen.insert((f.season, f.home, f.away)) || *n > 552 {
            f.playoff = true;
            last.insert(f.season, i);
        }
    }
    for i in last.values() {
        out[*i].f.neutral = true;
    }

    // Match statistics, Premier League only.
    let mut index: HashMap<(u16, u16, u16), usize> = HashMap::default();
    for (i, m) in out.iter().enumerate().filter(|(_, m)| m.f.comp == PL) {
        index.insert((m.f.season, m.f.home, m.f.away), i);
    }
    for season in 2010..2026u16 {
        let t = Table::read(&format!("football-datasets/season-{:02}{:02}.csv", season % 100, (season + 1) % 100));
        for r in &t.rows {
            let k = (season, clubs.id(t.s(r, "HomeTeam")), clubs.id(t.s(r, "AwayTeam")));
            if let Some(i) = index.get(&k) {
                out[*i].stats = stats(&t, r);
            }
        }
    }
    let mut season_clubs: HashMap<u16, Vec<u16>> = HashMap::default();
    for m in out.iter().filter(|m| m.f.comp == PL) {
        let e = season_clubs.entry(m.f.season).or_default();
        if !e.contains(&m.f.home) {
            e.push(m.f.home);
        }
    }
    for (k, xg) in understat_match_xg(&mut clubs, &season_clubs) {
        if let Some(i) = index.get(&k) {
            out[*i].xg = Some(xg);
        }
    }
    let t = Table::read("nightly/match-xg.csv");
    let mut now: HashMap<(u8, u16, u16), [f32; 2]> = HashMap::default();
    for r in &t.rows {
        now.insert(
            (comp_of(t.s(r, "competition")), clubs.id(t.s(r, "home")), clubs.id(t.s(r, "away"))),
            [t.n(r, "home_model_xg").unwrap() as f32, t.n(r, "away_model_xg").unwrap() as f32],
        );
    }
    for m in out.iter_mut().filter(|m| m.f.season == 2026) {
        m.xg = now.get(&(m.f.comp, m.f.home, m.f.away)).copied();
    }

    if off("nxg") { out.iter_mut().filter(|m| m.f.season == 2026).for_each(|m| m.xg = None); }
    if off("usxg") { out.iter_mut().filter(|m| m.f.season < 2026).for_each(|m| m.xg = None); }
    if off("sot") { out.iter_mut().for_each(|m| m.stats = None); }
    destroy(&mut out);
    let t = Table::read("nightly/manager-spells.csv");
    let mut spells: Vec<Spell> = t.rows.iter()
        .map(|r| Spell { club: clubs.id(t.s(r, "club")), from: day(t.s(r, "first_match")).unwrap(), manager: t.s(r, "manager").to_string() })
        .collect();
    spells.sort_by_key(|s| s.from);
    Dataset { clubs, registry, matches: out, spells, upcoming }
}

/// Team xG per Premier League match: sums of the Understat player rows
/// (2015/16 to 2023/24) and of the de-duplicated shot file (2014/15).
fn understat_match_xg(clubs: &mut ClubIds, season_clubs: &HashMap<u16, Vec<u16>>) -> HashMap<(u16, u16, u16), [f32; 2]> {
    let mut out = HashMap::default();
    let t = Table::read_if("shots-1421/shots_dataset_cleaned.csv", |c, r| r.get(c["lega"]) == Some("Premier League"));
    let mut seen = std::collections::HashSet::new();
    let mut teams: HashMap<u32, (u16, u16, u16)> = HashMap::default();
    for r in &t.rows {
        if !seen.insert(t.s(r, "id").to_string()) {
            continue;
        }
        let season = t.n(r, "season").unwrap() as u16;
        let k = (season, clubs.id(t.s(r, "h_team")), clubs.id(t.s(r, "a_team")));
        teams.insert(t.n(r, "match_id").unwrap() as u32, k);
        if season == 2014 {
            out.entry(k).or_insert([0f32; 2])[(t.s(r, "h_a") == "a") as usize] += t.n(r, "xG Understat").unwrap() as f32;
        }
    }
    let r = roster(&teams, season_clubs);
    for m in &r.matches {
        out.insert((m.season, r.name[&m.team[0]], r.name[&m.team[1]]), m.xg);
    }
    out
}

pub struct RosterMatch {
    pub season: u16,
    pub team: [u32; 2],
    pub xg: [f32; 2],
    pub goals: [u8; 2],
}
pub struct Roster {
    pub matches: Vec<RosterMatch>,
    pub name: HashMap<u32, u16>,
}

/// Roster rows carry team ids but no names or season. The season follows from
/// match-id order, 380 matches at a time. Names come from the shot file; a club
/// first promoted later is the one its season has and the ids do not.
fn roster(teams: &HashMap<u32, (u16, u16, u16)>, season_clubs: &HashMap<u16, Vec<u16>>) -> Roster {
    let t = Table::read("understat-rosters/understat_roster_1524.csv");
    let mut m: std::collections::BTreeMap<u32, RosterMatch> = Default::default();
    for r in &t.rows {
        let id: u32 = t.s(r, "match_link").rsplit('/').next().unwrap().parse().unwrap();
        let e = m.entry(id).or_insert(RosterMatch { season: 0, team: [0; 2], xg: [0.0; 2], goals: [0; 2] });
        let side = (t.s(r, "h_a") == "a") as usize;
        e.team[side] = t.n(r, "team_id").unwrap() as u32;
        e.xg[side] += t.n(r, "xG").unwrap_or(0.0) as f32;
        e.goals[side] += t.n(r, "goals").unwrap_or(0.0) as u8;
        e.goals[1 - side] += t.n(r, "own_goals").unwrap_or(0.0) as u8;
    }
    let mut name: HashMap<u32, u16> = HashMap::default();
    for (i, (id, x)) in m.iter_mut().enumerate() {
        x.season = 2015 + (i / 380) as u16;
        if let Some((_, hn, an)) = teams.get(id) {
            name.insert(x.team[0], *hn);
            name.insert(x.team[1], *an);
        }
    }
    for season in 2015..2024u16 {
        let ids: std::collections::HashSet<u32> = m.values().filter(|x| x.season == season).map(|x| x.team[0]).collect();
        let unknown: Vec<u32> = ids.iter().filter(|i| !name.contains_key(i)).copied().collect();
        let spare: Vec<u16> = season_clubs[&season].iter().filter(|c| !ids.iter().any(|i| name.get(i) == Some(c))).copied().collect();
        assert!(unknown.len() <= 1 && spare.len() == unknown.len(), "season {season}: cannot name {unknown:?} from {spare:?}");
        if let (Some(u), Some(s)) = (unknown.first(), spare.first()) {
            name.insert(*u, *s);
        }
    }
    Roster { matches: m.into_values().collect(), name }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_view_never_reaches_the_forecast_day() {
        let d = Dataset::load();
        for s in ["2014-01-01", "2019-08-10", "2024-12-26"] {
            let v = d.as_of(day(s).unwrap());
            assert!(!v.matches().is_empty());
            assert!(v.matches().iter().all(|m| m.f.date < v.day));
        }
    }

    #[test]
    fn the_development_copy_has_no_exam_rows() {
        let d = Dataset::load().without_exam();
        assert!(d.judge_rows().iter().all(|m| m.f.season < EXAM));
        assert!(d.upcoming.is_empty());
    }

    #[test]
    fn roster_join_reproduces_real_scores() {
        let mut clubs = ClubIds::default();
        let d = Dataset::load();
        for n in &d.clubs.names {
            clubs.id(n);
        }
        let mut season_clubs: HashMap<u16, Vec<u16>> = HashMap::default();
        let mut score = HashMap::default();
        for m in d.judge_rows().iter().filter(|m| m.f.comp == PL) {
            let e = season_clubs.entry(m.f.season).or_default();
            if !e.contains(&m.f.home) {
                e.push(m.f.home);
            }
            score.insert((m.f.season, m.f.home, m.f.away), [m.hg, m.ag]);
        }
        let mut teams = HashMap::default();
        let t = Table::read_if("shots-1421/shots_dataset_cleaned.csv", |c, r| r.get(c["lega"]) == Some("Premier League"));
        for r in &t.rows {
            let k = (t.n(r, "season").unwrap() as u16, clubs.id(t.s(r, "h_team")), clubs.id(t.s(r, "a_team")));
            teams.insert(t.n(r, "match_id").unwrap() as u32, k);
        }
        let r = roster(&teams, &season_clubs);
        let same = r.matches.iter().filter(|m| score.get(&(m.season, r.name[&m.team[0]], r.name[&m.team[1]])) == Some(&m.goals)).count();
        assert_eq!(r.matches.len(), 3420);
        assert!(same as f64 > 0.99 * 3420.0, "{same} of 3420 agree");
    }

    #[test]
    fn playoffs_are_set_apart() {
        let d = Dataset::load();
        for season in [2018, 2019, 2021, 2022, 2023, 2024, 2025] {
            let slate = d.season_slate(season, CH);
            assert_eq!(slate.iter().filter(|(f, _)| !f.playoff).count(), 552);
            assert_eq!(slate.iter().filter(|(f, _)| f.neutral).count(), 1);
        }
    }
}

#[cfg(test)]
mod scale {
    use super::*;
    /// Expected goals from different sources must speak the same units as goals.
    #[test]
    fn expected_goals_match_goals_in_every_season() {
        let d = Dataset::load();
        for comp in [PL, CH] {
            for season in 2014..=2026u16 {
                let v: Vec<&Match> = d.judge_rows().iter().filter(|m| m.f.comp == comp && m.f.season == season && m.xg.is_some()).collect();
                if v.len() < 100 {
                    continue;
                }
                let n = v.len() as f64;
                let xg: f64 = v.iter().map(|m| (m.xg.unwrap()[0] + m.xg.unwrap()[1]) as f64).sum::<f64>() / n;
                let goals: f64 = v.iter().map(|m| (m.hg + m.ag) as f64).sum::<f64>() / n;
                println!("{comp} {season} n {n} xg {xg:.3} goals {goals:.3}");
                assert!((xg / goals - 1.0).abs() < 0.12, "{comp} {season}: {xg} against {goals}");
            }
        }
    }
}

#[cfg(test)]
mod inputs {
    /// No row of the second exam comes back from any file that holds one, and its folder stays shut.
    #[test]
    fn sealed_matches_never_come_back() {
        use crate::data::{Table, sealed};
        let c = Table::read("transfermarkt/clubs.csv");
        let theirs: std::collections::HashSet<&str> = c.rows.iter().filter(|r| sealed::LEAGUES.contains(&c.s(r, "domestic_competition_id"))).map(|r| c.s(r, "club_id")).collect();
        assert!(theirs.len() > 100);
        for (file, date, clubs) in [("games", "date", &["home_club_id", "away_club_id"][..]), ("appearances", "date", &["player_club_id"]), ("game_lineups", "date", &["club_id"]), ("game_events", "date", &["club_id"])] {
            let t = Table::read_if(&format!("transfermarkt/{file}.csv"), |c, r| (sealed::FROM..sealed::UNTIL).contains(&&r[c[date]]));
            assert!(t.rows.len() > 1000, "{file} should still hold other leagues");
            for r in &t.rows {
                assert!(clubs.iter().all(|k| !theirs.contains(t.s(r, k))), "{file}: a sealed match came back");
            }
            if file == "games" || file == "appearances" {
                assert!(t.rows.iter().all(|r| !sealed::LEAGUES.contains(&t.s(r, "competition_id"))));
            }
        }
        // This file has no date, so its match ids are checked against the matches still visible.
        let g = Table::read("transfermarkt/games.csv");
        let seen: std::collections::HashSet<&str> = g.rows.iter().map(|r| g.s(r, "game_id")).collect();
        let t = Table::read("transfermarkt/club_games.csv");
        assert!(t.rows.iter().all(|r| seen.contains(t.s(r, "game_id"))));
        assert!(std::panic::catch_unwind(|| sealed::season_file("other-leagues/la-liga", 2024)).is_err());
        assert!(std::panic::catch_unwind(|| Table::read("sealed-exam-2/la-liga/season-2425.csv")).is_err());
    }
    /// Other people's forecasts and Fantasy data are never opened; odds only by the exam.
    #[test]
    fn forbidden_inputs_are_never_opened() {
        fn walk(dir: &std::path::Path, seen: &mut usize) {
            for e in std::fs::read_dir(dir).unwrap() {
                let p = e.unwrap().path();
                if p.is_dir() {
                    walk(&p, seen);
                    continue;
                }
                *seen += 1;
                let text = std::fs::read_to_string(&p).unwrap();
                for bad in ["predictions", "season-simulation", "prediction-record", "fixture-difficulty", "ratings", "elo", "fantasy", "fpl"] {
                    assert!(!text.contains(&format!("nightly/{bad}")), "{} opens {bad}", p.display());
                }
                let odds = concat!("odds", "-2");
                assert!(!text.contains(odds) || p.ends_with("exam.rs"), "{} opens odds", p.display());
                // The sealed folder is named only by the guard, and only the exam command may open it.
                assert!(!text.contains(concat!("sealed", "-exam")) || p.ends_with("data.rs"), "{} names the sealed exam", p.display());
                assert!(!text.contains(concat!("sealed::", "open()")) || p.ends_with("exam2.rs"), "{} opens the sealed exam", p.display());
                // Every CSV read goes through the guarded reader.
                assert!(!text.contains(concat!("ReaderBuilder", "::new")) || p.ends_with("data.rs"), "{} reads CSV files around the guard", p.display());
            }
        }
        let mut seen = 0;
        walk(&std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src"), &mut seen);
        assert!(seen > 20);
    }
}
