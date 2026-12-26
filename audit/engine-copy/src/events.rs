// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! On-ball event data in one shape: Wyscout Premier League 2017/18 and
//! StatsBomb Premier League 2015/16.
use crate::data::raw;
use rayon::prelude::*;
use serde::Deserialize;
use crate::util::HashMap;
use std::io::Read;

#[derive(Clone, Copy, PartialEq, Debug)]
#[repr(u8)]
pub enum Kind { Pass, Cross, SetPiece, Restart, TakeOn, Shot, Penalty, Tackle, Aerial, Interception, Clearance, Foul, Keeper, Block, Loose, Touch, OwnGoal }

/// Position on a 100 x 100 pitch, attacking toward x = 100 for the acting side.
#[derive(Clone, Copy, Debug)]
pub struct Act {
    pub period: u8,
    pub sec: f32,
    pub side: u8,
    /// Index into the match's players, or `NOBODY`.
    pub who: u8,
    pub kind: Kind,
    pub ok: bool,
    pub goal: bool,
    pub on_target: bool,
    pub header: bool,
    pub assist: bool,
    pub intercepts: bool,
    pub from: (f32, f32),
    pub to: (f32, f32),
    /// 1 corner, 2 free kick played, 3 free kick struck at goal; 0 anything else.
    pub mark: u8,
    /// How a shot was struck, by place in `craft::TECHNIQUES`; StatsBomb only.
    pub tech: u8,
}
pub const NOBODY: u8 = 255;

#[derive(Clone, Debug)]
pub struct Man {
    pub id: u32,
    pub side: u8,
    /// 0 goalkeeper, 1 defender, 2 midfielder, 3 forward.
    pub role: u8,
    pub on: f32,
    pub off: f32,
    pub started: bool,
    /// Minute sent off, if he was.
    pub red: Option<f32>,
    pub fouled: u16,
    pub name: String,
    /// Stronger foot: the player file for Wyscout, his own passes for StatsBomb.
    pub left: Option<bool>,
}
impl Man {
    pub fn minutes(&self) -> f32 {
        (self.off - self.on).max(0.0)
    }
}

pub struct Game {
    pub date: String,
    pub names: [String; 2],
    pub teams: [u32; 2],
    pub goals: [u8; 2],
    pub men: Vec<Man>,
    pub acts: Vec<Act>,
}

/* ---------- Wyscout ---------- */

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WEvent { event_name: String, #[serde(default)] sub_event_name: serde_json::Value, tags: Vec<WTag>, player_id: u32, positions: Vec<WPoint>, match_id: u32, team_id: u32, match_period: String, event_sec: f32 }
#[derive(Deserialize)]
struct WTag { id: u32 }
#[derive(Deserialize)]
struct WPoint { x: f32, y: f32 }

pub fn wyscout() -> Vec<Game> {
    let read = |f: &str| std::fs::read(raw(&format!("wyscout-1718/{f}.json"))).unwrap();
    let players: serde_json::Value = serde_json::from_slice(&read("players")).unwrap();
    let role: HashMap<u32, u8> = players.as_array().unwrap().iter()
        .map(|p| (p["wyId"].as_u64().unwrap() as u32, match p["role"]["code2"].as_str().unwrap() { "GK" => 0, "DF" => 1, "MD" => 2, _ => 3 }))
        .collect();
    let people: HashMap<u32, (String, Option<bool>)> = players.as_array().unwrap().iter().map(|p| (p["wyId"].as_u64().unwrap() as u32, (format!("{} {}", p["firstName"].as_str().unwrap_or("").trim(), p["lastName"].as_str().unwrap_or("").trim()), match p["foot"].as_str() { Some("left") => Some(true), Some("right") => Some(false), _ => None }))).collect();
    let matches: serde_json::Value = serde_json::from_slice(&read("matches_England")).unwrap();
    let events: Vec<WEvent> = serde_json::from_slice(&read("events_England")).unwrap();
    let mut by: HashMap<u32, Vec<WEvent>> = HashMap::default();
    for e in events {
        by.entry(e.match_id).or_default().push(e);
    }
    let int = |v: &serde_json::Value| v.as_u64().or_else(|| v.as_str().and_then(|s| s.parse().ok())).unwrap_or(0) as u32;
    let mut out: Vec<Game> = matches.as_array().unwrap().iter()
        .map(|m| {
            let sides = m["teamsData"].as_object().unwrap();
            let label = m["label"].as_str().unwrap().rsplit_once(',').unwrap().0;
            let names = label.split_once(" - ").map(|(h, a)| [h.trim().to_string(), a.trim().to_string()]).unwrap();
            let mut g = Game { date: m["dateutc"].as_str().unwrap().to_string(), names, teams: [0; 2], goals: [0; 2], men: vec![], acts: vec![] };
            for t in sides.values() {
                let s = (t["side"] == "away") as usize;
                g.teams[s] = int(&t["teamId"]);
                g.goals[s] = int(&t["score"]) as u8;
                let f = &t["formation"];
                let mut man = |p: &serde_json::Value, on: f32, started: bool| {
                    let id = int(&p["playerId"]);
                    let red = int(&p["redCards"]);
                    g.men.push(Man { id, side: s as u8, role: *role.get(&id).unwrap_or(&2), on, off: if on > 90.0 { on + 1.0 } else { 90.0 }, started, red: (red > 0).then_some((red as f32).min(90.0)), fouled: 0, name: unescape(&people.get(&id).map_or(String::new(), |p| p.0.clone())), left: people.get(&id).and_then(|p| p.1) });
                };
                for p in f["lineup"].as_array().unwrap() {
                    man(p, 0.0, true);
                }
                for x in f["substitutions"].as_array().map_or(&vec![], |v| v) {
                    let minute = int(&x["minute"]) as f32;
                    let id = int(&x["playerIn"]);
                    if let Some(p) = f["bench"].as_array().unwrap().iter().find(|p| int(&p["playerId"]) == id) {
                        man(p, minute, false);
                    }
                }
                for x in f["substitutions"].as_array().map_or(&vec![], |v| v) {
                    let out = int(&x["playerOut"]);
                    if let Some(p) = g.men.iter_mut().find(|p| p.id == out) {
                        p.off = int(&x["minute"]) as f32;
                    }
                }
            }
            for p in &mut g.men {
                if let Some(r) = p.red {
                    p.off = p.off.min(r);
                }
            }
            for e in by.get(&int(&m["wyId"])).map_or(&vec![], |v| v) {
                if let Some(a) = wyscout_act(e, &g) {
                    g.acts.push(a);
                }
            }
            g
        })
        .collect();
    out.sort_by(|a, b| a.date.cmp(&b.date));
    out
}

/// This file keeps accents as \u00e9 inside the text itself.
fn unescape(s: &str) -> String {
    let mut out = String::new();
    let mut rest = s;
    while let Some(i) = rest.find("\\u") {
        out.push_str(&rest[..i]);
        match rest.get(i + 2..i + 6).and_then(|h| u32::from_str_radix(h, 16).ok()).and_then(char::from_u32) {
            Some(c) => { out.push(c); rest = &rest[i + 6..] }
            None => { out.push_str("\\u"); rest = &rest[i + 2..] }
        }
    }
    out + rest
}

fn wyscout_act(e: &WEvent, g: &Game) -> Option<Act> {
    let has = |t: u32| e.tags.iter().any(|x| x.id == t);
    let sub = e.sub_event_name.as_str().unwrap_or("");
    let ok = has(1801);
    let kind = match (e.event_name.as_str(), sub) {
        ("Pass", "Cross") => Kind::Cross,
        ("Pass", _) => Kind::Pass,
        ("Shot", _) | (_, "Free kick shot") => Kind::Shot,
        (_, "Penalty") => Kind::Penalty,
        ("Free Kick", "Corner" | "Free kick cross") => Kind::SetPiece,
        ("Free Kick", _) => Kind::Restart,
        ("Duel", "Ground attacking duel") => Kind::TakeOn,
        ("Duel", "Ground defending duel") => Kind::Tackle,
        ("Duel", "Air duel") => Kind::Aerial,
        ("Duel", _) => Kind::Loose,
        ("Foul", _) => Kind::Foul,
        ("Save attempt", _) | ("Goalkeeper leaving line", _) => Kind::Keeper,
        ("Others on the ball", "Clearance") => Kind::Clearance,
        ("Others on the ball", _) if has(1401) => Kind::Interception,
        ("Others on the ball", _) => Kind::Touch,
        _ => return None,
    };
    let period = match e.match_period.as_str() { "1H" => 1, "2H" => 2, _ => return None };
    let kind = if has(102) { Kind::OwnGoal } else { kind };
    let shot = matches!(kind, Kind::Shot | Kind::Penalty);
    let from = (e.positions[0].x, e.positions[0].y);
    let to = e.positions.get(1).filter(|_| !shot).map_or(from, |p| (p.x, p.y));
    Some(Act {
        period, sec: e.event_sec, side: (e.team_id == g.teams[1]) as u8,
        who: g.men.iter().position(|m| m.id == e.player_id).map_or(NOBODY, |i| i as u8),
        kind, ok: if matches!(kind, Kind::TakeOn | Kind::Tackle | Kind::Aerial | Kind::Loose) { has(703) } else { ok },
        goal: shot && has(101), on_target: shot && (has(101) || ok), header: has(403), assist: has(301), intercepts: has(1401) || kind == Kind::Interception, from, to,
        mark: match (e.event_name.as_str(), sub) { ("Free Kick", "Corner") => 1, ("Free Kick", "Free Kick" | "Free kick cross") => 2, (_, "Free kick shot") => 3, _ => 0 }, tech: 0,
    })
}

/* ---------- StatsBomb ---------- */

pub fn gz(path: std::path::PathBuf) -> serde_json::Value {
    let b = std::fs::read(path).unwrap();
    if b.starts_with(&[0x1f, 0x8b]) {
        let mut s = Vec::new();
        flate2::read::GzDecoder::new(&b[..]).read_to_end(&mut s).unwrap();
        serde_json::from_slice(&s).unwrap()
    } else {
        serde_json::from_slice(&b).unwrap()
    }
}

pub fn statsbomb() -> Vec<Game> {
    let m: serde_json::Value = serde_json::from_slice(&std::fs::read(raw("statsbomb/matches-27.json")).unwrap()).unwrap();
    let mut both: Vec<(Game, HashMap<u32, [u32; 2]>)> = m.as_array().unwrap().par_iter().map(statsbomb_game).collect();
    both.sort_by(|a, b| a.0.date.cmp(&b.0.date));
    // The foot a man passed with most in the first half of the season.
    let mut feet: HashMap<u32, [u32; 2]> = HashMap::default();
    for (_, f) in &both[..both.len() / 2] {
        for (id, n) in f { let e = feet.entry(*id).or_default(); e[0] += n[0]; e[1] += n[1] }
    }
    let mut out: Vec<Game> = both.into_iter().map(|x| x.0).collect();
    for m in out.iter_mut().flat_map(|g| &mut g.men) {
        m.left = feet.get(&m.id).filter(|n| n[0] + n[1] >= 20).map(|n| n[0] > n[1]);
    }
    out
}

fn clock(s: &str) -> f32 {
    s.split(':').fold(0.0, |t, p| t * 60.0 + p.parse::<f32>().unwrap_or(0.0))
}

fn statsbomb_game(m: &serde_json::Value) -> (Game, HashMap<u32, [u32; 2]>) {
    let id = m["match_id"].as_u64().unwrap();
    let teams = [m["home_team"]["home_team_id"].as_u64().unwrap() as u32, m["away_team"]["away_team_id"].as_u64().unwrap() as u32];
    let names = [m["home_team"]["home_team_name"].as_str().unwrap().into(), m["away_team"]["away_team_name"].as_str().unwrap().into()];
    let mut g = Game { date: m["match_date"].as_str().unwrap().into(), names, teams, goals: [m["home_score"].as_u64().unwrap() as u8, m["away_score"].as_u64().unwrap() as u8], men: vec![], acts: vec![] };
    for t in gz(raw(&format!("statsbomb/lineups/{id}.json.gz"))).as_array().unwrap() {
        let side = (t["team_id"].as_u64().unwrap() as u32 == teams[1]) as u8;
        for p in t["lineup"].as_array().unwrap() {
            let spells = p["positions"].as_array().unwrap();
            let Some(first) = spells.first() else { continue };
            let minute = |s: &serde_json::Value| s.as_str().map(|s| s.split(':').next().unwrap().parse::<f32>().unwrap());
            let on = minute(&first["from"]).unwrap();
            let off = minute(&spells.last().unwrap()["to"]).unwrap_or(90.0).clamp(on, 90.0f32.max(on));
            let name = first["position"].as_str().unwrap();
            let role = if name == "Goalkeeper" { 0 } else if name.contains("Back") { 1 } else if name.contains("Midfield") { 2 } else { 3 };
            let card = |k: &str| p["cards"].as_array().unwrap().iter().find(|c| c["card_type"].as_str().unwrap().contains(k)).and_then(|c| minute(&c["time"]));
            g.men.push(Man {
                id: p["player_id"].as_u64().unwrap() as u32, side, role, on, off, started: first["start_reason"] == "Starting XI",
                red: card("Red").or(card("Second")).map(|t| t.min(90.0)), fouled: 0,
                name: p["player_nickname"].as_str().or(p["player_name"].as_str()).unwrap_or("").into(), left: None,
            });
        }
    }
    let mut feet: HashMap<u32, [u32; 2]> = HashMap::default();
    for e in gz(raw(&format!("statsbomb/events/{id}.json.gz"))).as_array().unwrap() {
        let period = e["period"].as_u64().unwrap() as u8;
        let Some(t) = e["type"]["name"].as_str().filter(|_| period <= 2) else { continue };
        let who = e["player"]["id"].as_u64().and_then(|p| g.men.iter().position(|m| m.id as u64 == p));
        if t == "Foul Won" {
            if let Some(w) = who {
                g.men[w].fouled += 1;
            }
            continue;
        }
        if t == "Pass" && let (Some(id), Some(k)) = (e["player"]["id"].as_u64(), match e["pass"]["body_part"]["name"].as_str() { Some("Left Foot") => Some(0), Some("Right Foot") => Some(1), _ => None }) {
            feet.entry(id as u32).or_default()[k] += 1;
        }
        let point = |v: &serde_json::Value| Some((v.get(0)?.as_f64()? as f32 / 1.2, v.get(1)?.as_f64()? as f32 / 0.8));
        let Some(from) = point(&e["location"]) else { continue };
        let name = |a: &str, b: &str| e[a][b]["name"].as_str().unwrap_or("");
        let (mut to, mut ok, mut goal, mut on_target, mut assist) = (from, true, false, false, false);
        let kind = match t {
            "Pass" => {
                to = point(&e["pass"]["end_location"]).unwrap_or(from);
                ok = e["pass"]["outcome"].is_null();
                assist = e["pass"]["goal_assist"] == true;
                match name("pass", "type") {
                    "Corner" => Kind::SetPiece,
                    "Free Kick" if e["pass"]["cross"] == true || to.0 > 83.0 => Kind::SetPiece,
                    "Free Kick" | "Throw-in" | "Goal Kick" | "Kick Off" => Kind::Restart,
                    _ if e["pass"]["cross"] == true => Kind::Cross,
                    _ => Kind::Pass,
                }
            }
            "Carry" => { to = point(&e["carry"]["end_location"]).unwrap_or(from); Kind::Touch }
            "Dribble" => { ok = name("dribble", "outcome") == "Complete"; Kind::TakeOn }
            "Shot" => {
                let o = name("shot", "outcome");
                goal = o == "Goal";
                on_target = goal || o.starts_with("Saved");
                ok = on_target;
                if name("shot", "type") == "Penalty" { Kind::Penalty } else { Kind::Shot }
            }
            "Duel" if name("duel", "type") == "Tackle" => { let o = name("duel", "outcome"); ok = o == "Won" || o.starts_with("Success"); Kind::Tackle }
            "Duel" => { ok = false; Kind::Aerial }
            "Interception" => { let o = name("interception", "outcome"); ok = o == "Won" || o.starts_with("Success"); Kind::Interception }
            "Clearance" => Kind::Clearance,
            "Block" => Kind::Block,
            "Ball Recovery" => { ok = e["ball_recovery"]["recovery_failure"] != true; Kind::Loose }
            "Foul Committed" => { ok = false; Kind::Foul }
            "Goal Keeper" => Kind::Keeper,
            "Miscontrol" | "Dispossessed" => { ok = false; Kind::Touch }
            "Own Goal Against" => Kind::OwnGoal,
            _ => continue,
        };
        let part = if t == "Shot" { name("shot", "body_part") } else { "" };
        g.acts.push(Act {
            period, sec: clock(e["timestamp"].as_str().unwrap()), side: (e["team"]["id"].as_u64().unwrap() as u32 == teams[1]) as u8,
            who: who.map_or(NOBODY, |i| i as u8), kind, ok, goal, on_target, header: part == "Head", assist, intercepts: kind == Kind::Interception, from, to,
            mark: match (t, name("pass", "type"), name("shot", "type")) { ("Pass", "Corner", _) => 1, ("Pass", "Free Kick", _) => 2, ("Shot", _, "Free Kick") => 3, _ => 0 },
            tech: if t == "Shot" { crate::craft::TECHNIQUES.iter().position(|x| x.eq_ignore_ascii_case(name("shot", "technique"))).unwrap_or(0) as u8 } else { 0 },
        });
    }
    (g, feet)
}

#[cfg(test)]
mod tests {
    use super::*;
    /// Goals in the events must add up to the final scores, for both providers.
    #[test]
    fn event_goals_match_the_scores() {
        for (name, games) in [("wyscout", wyscout()), ("statsbomb", statsbomb())] {
            assert_eq!(games.len(), 380);
            let same = games.iter().filter(|g| {
                let mut n = [0u8; 2];
                for a in &g.acts {
                    if a.goal {
                        n[a.side as usize] += 1;
                    }
                    if a.kind == Kind::OwnGoal {
                        n[1 - a.side as usize] += 1;
                    }
                }
                n == g.goals
            }).count();
            assert!(same >= 370, "{name}: {same} of 380");
            let eleven = games.iter().filter(|g| (0..2).all(|s| g.men.iter().filter(|m| m.side == s && m.started).count() == 11)).count();
            assert!(eleven >= 378, "{name}: {eleven} full line-ups");
        }
    }
}
