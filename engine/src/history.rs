// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! Player records from Transfermarkt: who was named, started, played, scored
//! and assisted in every Premier League match since 2013/14, and league careers
//! abroad since 2023. Parsed once into data/processed/.
use crate::clubs::ClubIds;
use crate::data::{Table, root};
use crate::util::{date_string, day};
use crate::util::HashMap;
use std::io::Write;

#[derive(Clone, Copy, Debug)]
pub struct Named {
    pub player: u32,
    /// 0 goalkeeper, 1 defender, 2 midfielder, 3 forward.
    pub role: u8,
    pub started: bool,
    pub minutes: u8,
    pub goals: u8,
    pub assists: u8,
}

/// One club's squad in one Premier League match.
#[derive(Clone, Debug)]
pub struct TeamGame {
    pub season: u16,
    pub date: i32,
    pub club: u16,
    pub home: bool,
    pub squad: Vec<Named>,
}

/// One league appearance anywhere.
#[derive(Clone, Copy, Debug)]
pub struct Cap {
    pub date: i32,
    pub premier: bool,
    pub minutes: u8,
    pub goals: u8,
    pub assists: u8,
}

pub struct Person {
    pub id: u32,
    pub name: String,
    pub born: Option<i32>,
    pub role: u8,
    pub last_season: u16,
}

fn role(position: &str) -> u8 {
    let p = position.to_lowercase();
    if p.contains("keeper") { 0 } else if p.contains("back") || p.contains("defen") && !p.contains("midfield") || p == "sweeper" { 1 } else if p.contains("midfield") { 2 } else { 3 }
}

pub fn cached(name: &str, make: impl FnOnce(&mut dyn Write)) -> Table {
    let path = root().join("data/processed").join(name);
    if !path.exists() {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        let part = path.with_extension("part");
        let mut w = std::io::BufWriter::new(std::fs::File::create(&part).unwrap());
        make(&mut w);
        w.flush().unwrap();
        std::fs::rename(part, &path).unwrap();
    }
    Table::read(&format!("../processed/{name}"))
}

/// Date-ordered squads. Matches whose line-up lacks eleven starters are left out.
pub fn premier_squads(clubs: &ClubIds) -> Vec<TeamGame> {
    let t = cached("premier-squads.csv", |w| {
        let g = Table::read_if("transfermarkt/games.csv", |c, r| &r[c["competition_id"]] == "GB1");
        let mut sides: HashMap<String, [String; 7]> = HashMap::default();
        for r in &g.rows {
            sides.insert(g.s(r, "game_id").into(), ["season", "date", "home_club_id", "home_club_name", "away_club_id", "away_club_name", "game_id"].map(|k| g.s(r, k).to_string()));
        }
        let a = Table::read_if("transfermarkt/appearances.csv", |c, r| &r[c["competition_id"]] == "GB1");
        let did: HashMap<(&str, &str), [&str; 3]> = a.rows.iter().map(|r| ((a.s(r, "game_id"), a.s(r, "player_id")), [a.s(r, "minutes_played"), a.s(r, "goals"), a.s(r, "assists")])).collect();
        let l = Table::read_if("transfermarkt/game_lineups.csv", |c, r| sides.contains_key(&r[c["game_id"]]));
        writeln!(w, "season,date,club,opponent,home,player,role,started,minutes,goals,assists").unwrap();
        let mut rows: Vec<String> = l.rows.iter().map(|r| {
            let s = &sides[l.s(r, "game_id")];
            let home = l.s(r, "club_id") == s[2];
            let d = did.get(&(l.s(r, "game_id"), l.s(r, "player_id"))).copied().unwrap_or(["0", "0", "0"]);
            let (own, opp) = if home { (&s[3], &s[5]) } else { (&s[5], &s[3]) };
            format!("{},{},{own},{opp},{},{},{},{},{},{},{}", s[0], s[1], home as u8, l.s(r, "player_id"), role(l.s(r, "position")), (l.s(r, "type") == "starting_lineup") as u8, d[0], d[1], d[2])
        }).collect();
        rows.sort();
        rows.dedup();
        for r in rows {
            writeln!(w, "{r}").unwrap();
        }
    });
    let mut out: Vec<TeamGame> = vec![];
    for r in &t.rows {
        let n = |k: &str| t.n(r, k).unwrap_or(0.0);
        let Some(club) = clubs.get(t.s(r, "club")) else { panic!("unknown club {:?}", t.s(r, "club")) };
        let date = day(t.s(r, "date")).unwrap();
        if out.last().is_none_or(|g| (g.date, g.club) != (date, club)) {
            out.push(TeamGame { season: n("season") as u16, date, club, home: n("home") > 0.0, squad: vec![] });
        }
        out.last_mut().unwrap().squad.push(Named { player: n("player") as u32, role: n("role") as u8, started: n("started") > 0.0, minutes: n("minutes").min(90.0) as u8, goals: n("goals") as u8, assists: n("assists") as u8 });
    }
    out.retain(|g| g.squad.iter().filter(|p| p.started).count() == 11);
    out
}

/// League appearances since July 2023, by player.
pub fn careers() -> HashMap<u32, Vec<Cap>> {
    let from = day("2023-07-01").unwrap();
    let t = cached("careers-2.csv", |w| {
        let g = Table::read_if("transfermarkt/games.csv", |c, r| &r[c["competition_type"]] == "domestic_league" && &r[c["date"]] >= "2023-07-01");
        let league: HashMap<&str, &str> = g.rows.iter().map(|r| (g.s(r, "game_id"), g.s(r, "competition_id"))).collect();
        let a = Table::read_if("transfermarkt/appearances.csv", |c, r| &r[c["date"]] >= "2023-07-01");
        writeln!(w, "player,date,league,minutes,goals,assists").unwrap();
        for r in &a.rows {
            if let Some(l) = league.get(a.s(r, "game_id")) {
                writeln!(w, "{},{},{l},{},{},{}", a.s(r, "player_id"), date_string(day(a.s(r, "date")).unwrap()), a.s(r, "minutes_played"), a.s(r, "goals"), a.s(r, "assists")).unwrap();
            }
        }
    });
    let mut out: HashMap<u32, Vec<Cap>> = HashMap::default();
    for r in &t.rows {
        let n = |k: &str| t.n(r, k).unwrap_or(0.0);
        let date = day(t.s(r, "date")).unwrap();
        assert!(date >= from);
        out.entry(n("player") as u32).or_default().push(Cap { date, premier: t.s(r, "league") == "GB1", minutes: n("minutes").min(90.0) as u8, goals: n("goals") as u8, assists: n("assists") as u8 });
    }
    out
}

pub fn people() -> Vec<Person> {
    let t = Table::read_if("transfermarkt/players.csv", |c, r| r[c["last_season"]].parse::<u16>().is_ok_and(|s| s >= 2023));
    t.rows.iter().map(|r| Person {
        id: t.s(r, "player_id").parse().unwrap(), name: t.s(r, "name").to_string(), born: day(t.s(r, "date_of_birth").get(..10).unwrap_or("")),
        role: match t.s(r, "position") { "Goalkeeper" => 0, "Defender" => 1, "Midfield" => 2, _ => 3 }, last_season: t.n(r, "last_season").unwrap() as u16,
    }).collect()
}

/// Understat player rows of one Premier League match side, 2015/16 to 2023/24.
#[derive(Clone, Debug)]
pub struct ChanceRow {
    pub player: u32,
    pub role: u8,
    pub minutes: f64,
    pub goals: f64,
    pub xg: f64,
    pub assists: f64,
    pub xa: f64,
    /// Shots, passes that led to a shot, and the chances he had a part in.
    pub more: [f64; 3],
}
/// (season, match order, side rows), in match order.
pub fn chance_rows() -> Vec<(u16, usize, Vec<ChanceRow>)> {
    let t = Table::read("understat-rosters/understat_roster_1524.csv");
    let mut m: std::collections::BTreeMap<(u32, u8), Vec<ChanceRow>> = Default::default();
    let mut usual: HashMap<u32, [u32; 4]> = HashMap::default();
    for r in &t.rows {
        let id: u32 = t.s(r, "match_link").rsplit('/').next().unwrap().parse().unwrap();
        let n = |k: &str| t.n(r, k).unwrap_or(0.0);
        let p = t.s(r, "position");
        let role = if p == "GK" { 0 } else if p.starts_with("AM") || p.starts_with("FW") { 3 } else if p.starts_with('D') && !p.starts_with("DM") { 1 } else if p == "Sub" { 9 } else { 2 };
        if role < 9 {
            usual.entry(n("player_id") as u32).or_default()[role as usize] += 1;
        }
        m.entry((id, (t.s(r, "h_a") == "a") as u8)).or_default().push(ChanceRow { player: n("player_id") as u32, role, minutes: n("time").min(90.0), goals: n("goals"), xg: n("xG"), assists: n("assists"), xa: n("xA"), more: [n("shots"), n("key_passes"), n("xGChain")] });
    }
    m.into_values().enumerate().map(|(i, mut v)| {
        for p in v.iter_mut().filter(|p| p.role == 9) {
            // A substitute's row has no position: use the one he usually starts in.
            p.role = usual.get(&p.player).map_or(2, |u| (0..4).max_by_key(|k| u[*k]).unwrap() as u8);
        }
        (2015 + (i / 760) as u16, i / 2, v)
    }).collect()
}
