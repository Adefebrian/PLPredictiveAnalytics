// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! The forward record: the released chances of every match still unplayed in the data, written
//! once per day and model, and never overwritten. Only matches that kick off after the file was
//! written count as proof; later results can judge those with no possible leak.
//!
//! Beside every match stand two challengers that did not prove themselves on past seasons: the goal
//! level of the division, and the level with a pull of the totals towards the average. `test` judges
//! them by a rule fixed before any of these matches was played.
use crate::data::{CH, Dataset, PL, root};
use crate::lab::{Lab, grouped, p_value};
use crate::score::{Grid, N};
use crate::util::{HashMap, date_string};
use serde_json::{Value, json};
use std::time::{SystemTime, UNIX_EPOCH};

/// Goals 7 and more share the last row and column, as in the published grid.
const SHOWN: usize = 8;
pub fn shown(g: &Grid) -> Vec<Vec<f64>> {
    let mut v = vec![vec![0.0; SHOWN]; SHOWN];
    for h in 0..N { for a in 0..N { v[h.min(SHOWN - 1)][a.min(SHOWN - 1)] += g.0[h * N + a] } }
    let all: f64 = v.iter().flatten().sum();
    v.iter_mut().flatten().for_each(|x| *x /= all);
    v
}
fn sides(g: &Grid, all: f64) -> [f64; 3] {
    let mut p = [0.0; 3];
    for h in 0..N { for a in 0..N { p[if h > a { 0 } else if h == a { 1 } else { 2 }] += g.0[h * N + a] / all } }
    p
}

/// `folder` holds the forecast; the match chances do not depend on how many seasons it was made with.
/// `to` is for a rehearsal: another folder, where the hash list need not exist yet.
pub fn write(folder: &str, to: Option<&str>) {
    let read = |f: &str| -> Value { serde_json::from_slice(&std::fs::read(root().join(folder).join(format!("{f}.json"))).unwrap()).unwrap() };
    let (fixtures, season) = (read("fixtures"), read("season"));
    // The rates again from the frozen model, to put the challengers beside the forecast and to check the file.
    let lab = Lab::release();
    let model = crate::goal3::fit(&lab);
    let challengers = crate::goal3::challengers(&lab, &model.rates);
    let shape = model.shapes[&2026];
    let d = Dataset::load();
    let today = d.last_day() + 1;
    let w = crate::world::World::learn(d, today);
    let plans = w.plans();
    let by: HashMap<&str, &crate::world::Plan> = plans.iter().map(|p| (p.id.as_str(), p)).collect();
    let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs();
    let clock = |t: u64| format!("{}T{:02}:{:02}:{:02}Z", date_string((t / 86400) as i32), t / 3600 % 24, t / 60 % 60, t % 60);
    let written = clock(now);
    let mut worst = 0.0f64;
    let matches: Vec<Value> = fixtures.as_array().unwrap().iter().filter(|m| m["status"] == "scheduled").map(|m| {
        let f = &m["forecast"];
        let p = by[m["id"].as_str().unwrap()];
        for (h, row) in shown(&Grid::of(p.rates[0], p.rates[1], shape)).iter().enumerate() { for (a, x) in row.iter().enumerate() { worst = worst.max((x - f["grid"][h][a].as_f64().unwrap()).abs()) } }
        let c = challengers.iter().find(|c| c.competition == p.f.comp).unwrap();
        let of = |pull: bool| {
            let g = c.grid(p.rates.map(f64::ln), shape, pull);
            let round = |x: f64| (x * 1e6).round() / 1e6;
            json!({ "p": sides(&g, g.0.iter().sum()).map(round), "expected_goals": g.means().map(round), "grid": shown(&g).iter().map(|r| r.iter().map(|x| format!("{x:.4e}").parse::<f64>().unwrap()).collect::<Vec<_>>()).collect::<Vec<_>>() })
        };
        json!({
            "id": m["id"], "competition": m["competition"], "kickoff_utc": m["kickoff_utc"], "home": m["home"], "away": m["away"],
            // Both are ISO times in UTC, so text order is time order.
            "counts": m["kickoff_utc"].as_str().unwrap() > written.as_str(),
            "p": [f["home"], f["draw"], f["away"]], "expected_goals": f["expected_goals"], "grid": f["grid"],
            "challengers": { "level": of(false), "level_and_pull": of(true) },
        })
    }).collect();
    println!("the file against the frozen model: largest gap of a score {worst:.1e}");
    assert!(worst < 2e-5, "the forecast does not come from this model");
    let clubs: Vec<Value> = season["clubs"].as_array().unwrap().iter().map(|c| json!({ "club": c["slug"], "competition": c["competition"], "events": c["events"], "points": c["points"] })).collect();
    let count = matches.iter().filter(|m| m["counts"] == true).count();
    println!("{} unplayed matches, {count} kick off after {written}", matches.len());
    let hashes = std::fs::read_to_string(root().join("data/processed/goal-model-v3.sha256")).unwrap_or_else(|_| { assert!(to.is_some(), "freeze the model first"); String::new() });
    let out = json!({
        "model": season["model"], "written_at": written, "data_through": season["data_through"], "simulations": season["simulations"],
        "note": "p is home, draw, away. grid[h][a] is the chance of each score, 7 meaning seven or more. counts is false when the match had kicked off before this file was written, so it proves nothing.",
        "challengers": { "rule": RULE, "parameters": challengers, "note": "Not proven on past seasons and used in no forecast. competition 0 is the Premier League, 1 the Championship." },
        "model_hashes": hashes.lines().collect::<Vec<_>>(),
        "matches": matches, "clubs": clubs,
    });
    let dir = root().join(to.unwrap_or("data/ledger"));
    std::fs::create_dir_all(&dir).unwrap();
    // One file a day and model.
    let path = dir.join(format!("{}-{}.json", &written[..10], season["model"].as_str().unwrap()));
    let mut file = std::fs::OpenOptions::new().write(true).create_new(true).open(&path).unwrap_or_else(|e| panic!("{}: {e}. A ledger file is never overwritten", path.display()));
    std::io::Write::write_all(&mut file, &serde_json::to_vec(&out).unwrap()).unwrap();
    println!("{}\nshasum -a 256 {}", path.display(), path.display());
}

const RULE: &str = "Looks after 200 and 400 counted matches of the two divisions together, in order of kick-off, and after the last one of the season. A challenger replaces the totals only when, at one look, its log loss of over 2.5 goals and its exact-score loss are both lower with a two-sided p below 0.01/6 (0.01 spread evenly over three looks and two challengers), and the 95% upper end of its win-draw-loss change is at most +0.002. Errors go by division and calendar week. If both pass at the same look, the one with the lower exact-score loss is taken.";
/// Looks, and the level each one has to reach.
const LOOKS: [usize; 2] = [200, 400];
const BAR: f64 = 0.01 / 6.0;

/// Judges the challengers of a ledger file on the results now on disk, by `RULE`.
pub fn test(file: &str) {
    let v: Value = serde_json::from_slice(&std::fs::read(root().join(file)).unwrap()).unwrap();
    let d = Dataset::load();
    let real: HashMap<(&str, &str), (usize, usize)> = d.judge_rows().iter().filter(|m| m.f.season == 2026 && [PL, CH].contains(&m.f.comp) && !m.f.playoff)
        .map(|m| ((d.registry[m.f.home as usize].slug.as_str(), d.registry[m.f.away as usize].slug.as_str()), (m.hg as usize, m.ag as usize))).collect();
    let mut list: Vec<&Value> = v["matches"].as_array().unwrap().iter().filter(|m| m["counts"] == true).collect();
    let all = list.len();
    list.retain(|m| real.contains_key(&(m["home"].as_str().unwrap(), m["away"].as_str().unwrap())));
    list.sort_by_key(|m| (m["kickoff_utc"].as_str().unwrap(), m["id"].as_str().unwrap()));
    println!("{file}: {} of {all} counted matches have a result", list.len());
    let looks: Vec<usize> = LOOKS.into_iter().filter(|n| *n <= list.len()).chain((list.len() == all).then_some(all)).collect();
    if looks.is_empty() { println!("the first look comes after {} matches", LOOKS[0]) }
    for n in looks {
        println!("look after {n} matches");
        for name in ["level", "level_and_pull"] {
            // Over 2.5, exact score and win-draw-loss: log loss of the challenger less that of the forecast.
            let rows: Vec<(u32, [f64; 3])> = list[..n].iter().map(|m| {
                let (h, a) = real[&(m["home"].as_str().unwrap(), m["away"].as_str().unwrap())];
                let loss = |q: &Value| {
                    let g = |x: usize, y: usize| q["grid"][x][y].as_f64().unwrap();
                    let over: f64 = (0..SHOWN).flat_map(|x| (0..SHOWN).map(move |y| (x, y))).filter(|c| c.0 + c.1 > 2).map(|c| g(c.0, c.1)).sum();
                    let r = if h > a { 0 } else if h == a { 1 } else { 2 };
                    [-(if h + a > 2 { over } else { 1.0 - over }).ln(), -g(h.min(SHOWN - 1), a.min(SHOWN - 1)).max(1e-12).ln(), -q["p"][r].as_f64().unwrap().ln()]
                };
                let (x, y) = (loss(&m["challengers"][name]), loss(m));
                let week = crate::util::day(&m["kickoff_utc"].as_str().unwrap()[..10]).unwrap() / 7;
                ((week as u32) * 2 + (m["competition"] == "Championship") as u32, [0, 1, 2].map(|k| x[k] - y[k]))
            }).collect();
            let r = [0, 1, 2].map(|k| grouped(rows.iter().map(|x| (x.0, x.1[k]))));
            let good = |k: usize| r[k].0 < 0.0 && p_value(r[k].0 / r[k].1) < BAR;
            let pass = good(0) && good(1) && r[2].0 + 1.96 * r[2].1 <= 0.002;
            let ci = |k: usize| format!("{:+.5} [{:+.5}, {:+.5}] p {:.1e}", r[k].0, r[k].0 - 1.96 * r[k].1, r[k].0 + 1.96 * r[k].1, p_value(r[k].0 / r[k].1));
            println!("   {name:<15} over 2.5 {} | exact score {} | win-draw-loss {} | {}", ci(0), ci(1), ci(2), if pass { "PASSES" } else { "stays out" });
        }
    }
}
