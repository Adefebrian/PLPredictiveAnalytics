// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! The forward record: the released chances of every match still unplayed in the data, written
//! once per day and never overwritten. Only matches that kick off after the file was written
//! count as proof; later results can judge those with no possible leak.
use crate::data::root;
use crate::util::date_string;
use serde_json::{Value, json};
use std::time::{SystemTime, UNIX_EPOCH};

pub fn write() {
    let read = |f: &str| -> Value { serde_json::from_slice(&std::fs::read(root().join(format!("data/forecast/v2/{f}.json"))).unwrap()).unwrap() };
    let (fixtures, season) = (read("fixtures"), read("season"));
    let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs();
    let clock = |t: u64| format!("{}T{:02}:{:02}:{:02}Z", date_string((t / 86400) as i32), t / 3600 % 24, t / 60 % 60, t % 60);
    let written = clock(now);
    let matches: Vec<Value> = fixtures.as_array().unwrap().iter().filter(|m| m["status"] == "scheduled").map(|m| {
        let f = &m["forecast"];
        json!({
            "id": m["id"], "competition": m["competition"], "kickoff_utc": m["kickoff_utc"], "home": m["home"], "away": m["away"],
            // Both are ISO times in UTC, so text order is time order.
            "counts": m["kickoff_utc"].as_str().unwrap() > written.as_str(),
            "p": [f["home"], f["draw"], f["away"]], "expected_goals": f["expected_goals"], "grid": f["grid"],
        })
    }).collect();
    let clubs: Vec<Value> = season["clubs"].as_array().unwrap().iter().map(|c| json!({ "club": c["slug"], "competition": c["competition"], "events": c["events"], "points": c["points"] })).collect();
    let count = matches.iter().filter(|m| m["counts"] == true).count();
    println!("{} unplayed matches, {count} kick off after {written}", matches.len());
    let out = json!({
        "model": season["model"], "written_at": written, "data_through": season["data_through"],
        "note": "p is home, draw, away. grid[h][a] is the chance of each score, 7 meaning seven or more. counts is false when the match had kicked off before this file was written, so it proves nothing.",
        "matches": matches, "clubs": clubs,
    });
    let dir = root().join("audit/results/ledger-copy");
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join(format!("{}.json", &written[..10]));
    let mut file = std::fs::OpenOptions::new().write(true).create_new(true).open(&path).unwrap_or_else(|e| panic!("{}: {e}. A ledger file is never overwritten", path.display()));
    std::io::Write::write_all(&mut file, &serde_json::to_vec(&out).unwrap()).unwrap();
    println!("{}\nshasum -a 256 {}", path.display(), path.display());
}
