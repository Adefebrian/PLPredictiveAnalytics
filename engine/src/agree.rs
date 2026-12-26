// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! The same quantity through every path of the published files must match. Reads the files as
//! written, so nothing between the model and the reader can go wrong unseen. The export stops
//! with an error when one line fails.
use crate::util::HashMap;
use serde_json::Value;
use std::path::Path;

/// One comparison: the two readings, summed over everything compared, and the largest single gap.
struct Line {
    what: &'static str,
    /// Allowed gap of the sums, in per cent, and of one item, in its own unit.
    all: f64,
    one: f64,
    sum: [f64; 2],
    n: usize,
    worst: (f64, String),
}
#[derive(Default)]
struct Book(Vec<Line>);
impl Book {
    /// `a` is the number as published for its own sake, `b` the same number worked out from others.
    fn add(&mut self, what: &'static str, all: f64, one: f64, a: f64, b: f64, name: &dyn Fn() -> String) {
        let k = self.0.iter().position(|l| l.what == what).unwrap_or_else(|| { self.0.push(Line { what, all, one, sum: [0.0; 2], n: 0, worst: (0.0, String::new()) }); self.0.len() - 1 });
        let l = &mut self.0[k];
        l.sum[0] += a;
        l.sum[1] += b;
        l.n += 1;
        let gap = (a - b).abs();
        if gap > l.worst.0 || !gap.is_finite() { l.worst = (gap, name()) }
    }
}
fn num(v: &Value) -> f64 { v.as_f64().unwrap_or(f64::NAN) }
fn list(v: &Value) -> &[Value] { v.as_array().map_or(&[], Vec::as_slice) }
/// Average number of goals or assists of one man, from his chances of one and of two or more.
fn average(one: f64, two: f64) -> f64 {
    if one <= 0.0 { 0.0 } else { one + two + 0.6 * two * two / one }
}
/// Average count behind the chance of at least one, for a count that falls like rain.
fn rain(p: f64) -> f64 { -(-p.min(1.0 - 1e-12)).ln_1p() }

const SIDES: [&str; 2] = ["home", "away"];

/// Reads one folder and returns the faults found. Every line is printed.
pub fn check(folder: &Path) -> Vec<String> {
    let read = |n: &str| -> Value { serde_json::from_slice(&std::fs::read(folder.join(format!("{n}.json"))).unwrap()).unwrap() };
    let ((fixtures, reports), (season, (players, (timelines, (availability, (bracket, awards)))))) = rayon::join(|| rayon::join(|| read("fixtures"), || read("reports")), || rayon::join(|| read("season"), || rayon::join(|| read("players"), || rayon::join(|| read("timelines"), || rayon::join(|| read("availability"), || rayon::join(|| read("bracket"), || read("awards")))))));
    let seasons = num(&season["simulations"]);
    let mut b = Book::default();
    let by: HashMap<&str, &Value> = list(&reports).iter().map(|r| (r["fixture_id"].as_str().unwrap(), r)).collect();
    let mut points: HashMap<String, f64> = HashMap::default();
    let mut goals: HashMap<(String, String), f64> = HashMap::default();
    let mut assists: HashMap<(String, String), f64> = HashMap::default();
    // Chance to be able to play, by club and man, match by match; and how many of each club's matches we have passed.
    let free: HashMap<(&str, &str), &[Value]> = list(&availability).iter().map(|a| ((a["club"].as_str().unwrap(), a["player"].as_str().unwrap()), list(&a["next"]))).collect();
    let mut ahead: HashMap<&str, usize> = HashMap::default();
    let mut drawn: HashMap<&str, Vec<&Value>> = HashMap::default();
    for t in list(&timelines) { drawn.entry(t["fixture_id"].as_str().unwrap()).or_default().push(t) }
    // What the drawn matches show against what is stated, summed: real count, stated mean, stated variance.
    let mut shown: Vec<(&str, f64, f64, f64)> = ["goals", "home wins", "draws", "shots", "shots on target", "corners", "yellow cards", "red cards", "offsides", "penalties", "matches without a goal", "goals, from the xG of every shot"].iter().map(|n| (*n, 0.0, 0.0, 0.0)).collect();
    let mut order: Vec<&Value> = list(&fixtures).iter().filter(|f| f["forecast"].is_object()).collect();
    order.sort_by_key(|f| f["kickoff_utc"].as_str().unwrap().to_string());
    for f in order {
        let (id, q) = (f["id"].as_str().unwrap(), &f["forecast"]);
        let name = || id.to_string();
        let r = by[id];
        let grid: Vec<Vec<f64>> = list(&q["grid"]).iter().map(|r| list(r).iter().map(num).collect()).collect();
        let n = grid.len();
        let cell = |f: &dyn Fn(usize, usize) -> bool| (0..n).flat_map(|h| (0..grid[h].len()).map(move |a| (h, a))).filter(|(h, a)| f(*h, *a)).map(|(h, a)| grid[h][a]).sum::<f64>();
        for (k, g) in [("home", cell(&|h, a| h > a)), ("draw", cell(&|h, a| h == a)), ("away", cell(&|h, a| h < a))] {
            // The last row and column hold "seven or more", where the winner is not known.
            b.add("win, draw and loss: stated, and from the score grid", 0.5, 0.012, num(&q[k]), g, &name);
        }
        b.add("no goal: first scorer, and the score grid", 0.1, 0.001, num(&r["first_goal"]["none"]), grid[0][0], &name);
        b.add("first goal: home, away and none add up to one", 0.1, 0.001, 1.0, SIDES.iter().map(|s| num(&r["first_goal"][s])).sum::<f64>() + num(&r["first_goal"]["none"]), &name);
        b.add("both score: report, and the score grid", 0.1, 0.001, num(&r["both_score"]), cell(&|h, a| h > 0 && a > 0), &name);
        for (k, v) in list(&r["total_goals_at_least"]).iter().enumerate().take(6) { b.add("goals at least 1 to 6: report, and the score grid", 0.1, 0.001, num(v), cell(&|h, a| h + a > k), &name) }
        for (k, want) in [("home", "home"), ("draw", "draw"), ("away", "away")] {
            let t: f64 = r["half_time_full_time"].as_object().unwrap().iter().filter(|(n, _)| n.ends_with(&format!("/{want}"))).map(|x| num(x.1)).sum();
            b.add("half-time and full-time together, and the full-time chance", 0.2, 0.002, num(&q[k]), t, &name);
        }
        for (s, side) in SIDES.iter().enumerate() {
            let club = f[side].as_str().unwrap();
            let at = { let e = ahead.entry(club).or_default(); *e += 1; *e - 1 };
            let men = list(&r[side]["players"]);
            let sum = |f: &dyn Fn(&Value) -> f64| men.iter().map(f).sum::<f64>();
            let l = num(&q["expected_goals"][side]);
            b.add("expected goals: stated, and by quarter hours", 0.5, 0.02, l, list(&r["goal_bands"][side]).iter().map(num).sum::<f64>(), &name);
            b.add("clean sheet: report, and the score grid", 0.1, 0.001, num(&r["clean_sheet"][side]), if s == 0 { cell(&|_, a| a == 0) } else { cell(&|h, _| h == 0) }, &name);
            // A man's statistics are told for the matches he plays in, so they count by that chance.
            // Players: about one goal in forty belongs to nobody.
            b.add("goals: the club's, and all its players' (less own goals)", 2.0, 0.12, l * 0.971, sum(&|m| average(num(&m["score"]), num(&m["score_twice"]))), &name);
            b.add("minutes of all men add up to 990 (red cards and unknown keepers take about nine)", 1.5, 45.0, 990.0, sum(&|m| num(&m["plays"]) * num(&m["minutes"]["mean"])), &name);
            b.add("starts add up to eleven", 0.3, 0.12, 11.0, sum(&|m| num(&m["starts"])), &name);
            for m in men {
                let who = m["player"].as_str().unwrap();
                let (start, plays) = (num(&m["starts"]), num(&m["plays"]));
                let far = |x: f64| (x * 1e6).round() / 1e6;
                if let Some(v) = free.get(&(club, who)).and_then(|v| v.get(at)) { b.add("a man plays no more often than he can", 1e9, 0.003, 0.0, (plays - num(v)).max(0.0), &|| format!("{id} {who}")) }
                b.add("plays: starts and comes on together", 0.5, 0.01, plays, start + num(&m["comes_on"]), &|| format!("{id} {who}"));
                b.add("two goals never likelier than one, a start never than playing", 1e9, 1e-9, 0.0, far((num(&m["score_twice"]) - num(&m["score"])).max(start - plays).max(0.0)), &|| format!("{id} {who}"));
                let red = num(&m["red_card"]);
                b.add("red card: stated, and second yellow with straight red", 1.0, 0.002, red, 1.0 - (1.0 - num(&m["second_yellow"])) * (1.0 - num(&m["straight_red"])), &|| format!("{id} {who}"));
                *goals.entry((club.into(), who.into())).or_default() += average(num(&m["score"]), num(&m["score_twice"]));
                *assists.entry((club.into(), who.into())).or_default() += rain(num(&m["assist"]));
            }
            let st = &q["stats"][side];
            b.add("red card: the side's (at least one), and all its men's", 1.5, 0.004, num(&st["red_card"]), 1.0 - men.iter().map(|m| 1.0 - num(&m["red_card"])).product::<f64>(), &name);
            let known = men.iter().filter(|m| m["shots"].is_object()).count() >= 11;
            // A few men have no record of actions and say so; the others are scaled up for them.
            let (all, told) = (sum(&|m| if m["position"] == "Goalkeeper" { 0.0 } else { num(&m["plays"]) }), sum(&|m| if m["position"] == "Goalkeeper" || !m["shots"].is_object() { 0.0 } else { num(&m["plays"]) }));
            for (k, one) in [("shots", 1.0), ("shots_on_target", 0.5), ("fouls", 1.0), ("offsides", 0.4)] {
                if known && men.iter().any(|m| m[k].is_object()) {
                    let what = match k { "shots" => "shots: the club's, and all its players'", "shots_on_target" => "shots on target: the club's, and all its players'", "fouls" => "fouls: the club's, and all its players'", _ => "offsides: the club's, and all its players'" };
                    b.add(what, 2.0, one, num(&st[k]["mean"]), sum(&|m| num(&m["plays"]) * m[k]["mean"].as_f64().unwrap_or(0.0)) * all / told, &name);
                }
            }
            b.add("yellow cards: the club's, and all its players'", 4.0, 0.35, num(&st["yellow_cards"]["mean"]), sum(&|m| num(&m["yellow_card"]) + num(&m["second_yellow"])), &name);
            b.add("yellow cards: average, and the chance of each number", 1.0, 0.15, num(&st["yellow_cards"]["mean"]), list(&st["yellow_card_counts"]).iter().enumerate().map(|(k, p)| k as f64 * num(p)).sum(), &name);
            b.add("shots on target are goals and saves", 3.0, 0.45, num(&st["shots_on_target"]["mean"]), l * 0.971 + num(&q["stats"][SIDES[1 - s]]["saves"]["mean"]), &name);
            b.add("possession of both sides makes a hundred", 0.1, 0.01, 50.0, (num(&q["stats"]["home"]["possession"]["mean"]) + num(&q["stats"]["away"]["possession"]["mean"])) / 2.0, &name);
            *points.entry(club.into()).or_default() += 3.0 * num(&q[side]) + num(&q["draw"]);
        }
        for t in drawn.get(id).into_iter().flatten() {
            let score = SIDES.map(|s| num(&t["score"][s]));
            let ev = list(&t["events"]);
            let count = |k: &str| ev.iter().filter(|e| e["type"] == k).count() as f64;
            let both = |k: &str| SIDES.iter().map(|s| num(&q["stats"][s][k]["mean"])).sum::<f64>();
            let l: f64 = SIDES.iter().map(|s| num(&q["expected_goals"][s])).sum();
            let mut say = |k: usize, got: f64, mean: f64, var: f64| { shown[k].1 += got; shown[k].2 += mean; shown[k].3 += var };
            let p = |x: f64| x * (1.0 - x);
            say(0, score[0] + score[1], l, l);
            say(1, (score[0] > score[1]) as u8 as f64, num(&q["home"]), p(num(&q["home"])));
            say(2, (score[0] == score[1]) as u8 as f64, num(&q["draw"]), p(num(&q["draw"])));
            // Shots listed: saved and missed ones, goals, and penalties not scored are told apart by the timeline itself.
            say(3, count("shot") + count("goal") + ev.iter().filter(|e| e["type"] == "penalty" && e["scored"] == false).count() as f64 - ev.iter().filter(|e| e["own_goal"] == true).count() as f64, both("shots"), 2.0 * both("shots"));
            say(5, count("corner"), both("corners"), 1.6 * both("corners"));
            say(6, count("yellow"), both("yellow_cards"), 1.3 * both("yellow_cards"));
            let red: f64 = SIDES.iter().map(|s| rain(num(&q["stats"][s]["red_card"]))).sum();
            say(7, count("red"), red, red);
            say(8, count("offside"), both("offsides"), 1.5 * both("offsides"));
            let pens: f64 = SIDES.iter().map(|s| rain(num(&q["stats"][s]["penalty_won"]))).sum();
            say(9, count("penalty"), pens, pens);
            say(10, (score[0] + score[1] == 0.0) as u8 as f64, grid[0][0], p(grid[0][0]));
            let own = ev.iter().filter(|e| e["own_goal"] == true).count() as f64;
            let xg: f64 = ev.iter().filter_map(|e| e["xg"].as_f64()).sum();
            say(11, score[0] + score[1] - own, xg, xg);
            // Every timeline agrees with its own score.
            let made = |s: &str| ev.iter().filter(|e| (e["type"] == "goal") && e["side"] == s).count() as f64;
            b.add("a timeline's goals are its score", 0.0, 0.0, score[0] + score[1], made("home") + made("away"), &name);
        }
    }

    // The season against the matches it is made of.
    let mut sums: HashMap<(String, String), f64> = HashMap::default();
    for c in list(&season["clubs"]) {
        let (slug, comp) = (c["slug"].as_str().unwrap(), c["competition"].as_str().unwrap());
        let name = || slug.to_string();
        // Luck of the simulation itself comes on top: four standard errors of the season's mean.
        let luck = 4.0 * (num(&c["points"]["p95"]) - num(&c["points"]["p05"])) / 3.29 / seasons.sqrt();
        b.add("season points: stated, and points now with every match to come", 0.05, 0.05 + luck, num(&c["points"]["mean"]), num(&c["now"]["points"]) + points.get(slug).copied().unwrap_or(0.0), &name);
        b.add("season points: stated, and the last step of the path", 0.1, 0.06, num(&c["points"]["mean"]), num(&list(&c["trajectory"]).last().unwrap()["mean"]), &name);
        let places: Vec<f64> = list(&c["positions"]).iter().map(num).collect();
        b.add("the chances of all places add up to one", 0.1, 0.001, 1.0, places.iter().sum(), &name);
        let p = |k: &str| num(&c["events"][k]["p"]);
        let n = places.len();
        let head = |k: usize| places[..k].iter().sum::<f64>();
        if comp == "Premier League" {
            for (k, x) in [("title", head(1)), ("top4", head(4)), ("top6", head(6)), ("relegation", places[n - 3..].iter().sum())] { b.add("title, places and relegation: stated, and from the places", 0.2, 0.002, p(k), x, &name) }
        } else {
            for (k, x) in [("title", head(1)), ("automatic_promotion", head(2)), ("relegation", places[n - 3..].iter().sum())] { b.add("title, places and relegation: stated, and from the places", 0.2, 0.002, p(k), x, &name) }
            b.add("promotion is the first two and the play-off winner", 0.2, 0.002, p("promotion"), p("automatic_promotion") + p("playoff_winner"), &name);
            let ties: f64 = list(&bracket["ties"]).iter().filter(|t| t["id"] == "final").flat_map(|t| list(&t["sides"])).flat_map(|s| list(s)).filter(|s| s["club"] == slug).map(|s| num(&s["win"])).sum();
            b.add("play-off winner: season, and bracket", 0.5 + 400.0 / seasons.sqrt(), 0.004 + 2.0 / seasons.sqrt(), p("playoff_winner"), ties, &name);
        }
        for (k, v) in c["events"].as_object().unwrap() { *sums.entry((comp.into(), k.clone())).or_default() += num(&v["p"]) }
        for (k, x) in places.iter().enumerate() { *sums.entry((comp.into(), format!("place {}", k + 1))).or_default() += x }
    }
    for ((comp, k), x) in &sums {
        let want = match k.as_str() { "top4" => 4.0, "top6" => 6.0, "relegation" => 3.0, "automatic_promotion" => 2.0, "promotion" => 3.0, "playoffs" => if comp == "Championship" { 6.0 } else { 0.0 }, _ => 1.0 };
        b.add("every place and prize is given out exactly once", 0.2, 0.01, want, *x, &|| format!("{comp} {k}"));
    }
    for (k, l) in [("promoted_trios", 1.0), ("relegated_trios", 2.0)] { b.add("trios add up to one", 0.5, 0.01, l, list(&bracket[k]).iter().map(|t| num(&t["p"])).sum(), &|| k.into()) }

    // A man's season against his matches. Races leave the injury model out on purpose, so men who are
    // out now differ: compared over whole clubs, and for the best twenty scorers.
    let mut clubs: HashMap<&str, [f64; 4]> = HashMap::default();
    for p in list(&players) {
        let (club, who) = (p["club"].as_str().unwrap(), p["player"].as_str().unwrap());
        let key = (club.to_string(), who.to_string());
        let e = clubs.entry(club).or_default();
        if let (Some(g), Some(m)) = (p["goals"].as_f64(), goals.get(&key)) { e[0] += num(&p["final_goals"]["mean"]) - g; e[1] += m }
        if let (Some(a), Some(m)) = (p["assists"].as_f64(), assists.get(&key)) { e[2] += num(&p["final_assists"]["mean"]) - a; e[3] += m }
    }
    for (c, e) in &clubs {
        b.add("goals to come: season totals, and match by match (whole clubs)", 2.0, 2.5, e[0], e[1], &|| c.to_string());
        b.add("assists to come: season totals, and match by match (whole clubs)", 2.5, 2.5, e[2], e[3], &|| c.to_string());
    }
    let top: HashMap<(&str, &str), f64> = list(&players).iter().filter(|p| p["top_scorer"].is_object()).map(|p| ((p["club"].as_str().unwrap(), p["player"].as_str().unwrap()), num(&p["top_scorer"]["p"]))).collect();
    for a in list(&awards).iter().filter(|a| a["id"] == "golden-boot" && a["competition"] == "premier-league") {
        for c in list(&a["candidates"]) { if let Some(p) = top.get(&(c["club"].as_str().unwrap_or(""), c["name"].as_str().unwrap_or(""))) { b.add("golden boot: awards, and players", 0.5, 0.006, *p, num(&c["p"]), &|| c["name"].to_string()) } }
    }

    // Looks of the drawn matches: how the numbers of one match hang together.
    let gauges = looks(list(&timelines), &by);

    let mut faults = vec![];
    println!("agreement of the files in {}", folder.display());
    for l in &b.0 {
        let gap = if l.sum[0].abs().max(l.sum[1].abs()) < 1e-12 { 0.0 } else { 100.0 * (l.sum[1] - l.sum[0]) / l.sum[0].abs().max(1e-12) };
        let zero = l.sum[0] == 0.0;
        let ok = (zero || gap.abs() <= l.all) && l.worst.0 <= l.one + 1e-12;
        println!("   {} {} | n {} | {:.2} and {:.2}, gap {} | worst {:.4} of {} allowed ({})", if ok { "ok   " } else { "FAULT" }, l.what, l.n, l.sum[0], l.sum[1], if zero { "-".into() } else { format!("{gap:+.2}% of {}% allowed", l.all) }, l.worst.0, l.one, l.worst.1);
        if !ok { faults.push(l.what.to_string()) }
    }
    println!("drawn matches against stated chances (standard errors; more than 4.5 is a fault)");
    for (what, got, mean, var) in shown.iter().filter(|x| x.3 > 0.0) {
        let z = (got - mean) / var.sqrt();
        let ok = z.abs() <= 4.5;
        println!("   {} {what}: drawn {got:.0}, stated {mean:.1}, {z:+.1}", if ok { "ok   " } else { "FAULT" });
        if !ok { faults.push(format!("drawn {what}")) }
    }
    println!("looks of the drawn matches (allowed from, to)");
    for (what, x, lo, hi) in gauges {
        let ok = x.is_nan() || (lo..=hi).contains(&x);
        println!("   {} {what}: {x:.3} ({lo:.3} to {hi:.3})", if ok { "ok   " } else { "FAULT" });
        if !ok { faults.push(what) }
    }
    faults
}

/// The live folder with some matches forecast again after their team sheets. The season and the races stay as they
/// were before the sheets, so the three lines that hold them against the matches may move; nothing else may.
pub fn sheeted(folder: &str) {
    const MAY: [&str; 3] = ["season points: stated, and points now with every match to come", "goals to come: season totals, and match by match (whole clubs)", "assists to come: season totals, and match by match (whole clubs)"];
    let faults: Vec<String> = check(&crate::data::root().join(folder)).into_iter().filter(|f| !MAY.contains(&f.as_str())).collect();
    if !faults.is_empty() { println!("the files disagree: {}", faults.join("; ")); std::process::exit(1) }
}

fn correlation(v: &[(f64, f64)]) -> f64 {
    let n = v.len() as f64;
    let (a, b) = (v.iter().map(|x| x.0).sum::<f64>() / n, v.iter().map(|x| x.1).sum::<f64>() / n);
    let c = |f: &dyn Fn(&(f64, f64)) -> f64| v.iter().map(f).sum::<f64>() / n;
    c(&|x| (x.0 - a) * (x.1 - b)) / (c(&|x| (x.0 - a).powi(2)) * c(&|x| (x.1 - b).powi(2))).sqrt()
}
/// Each gauge: what, value, lowest and highest allowed. Ranges sit around real Premier League matches,
/// wide enough for three times the luck of about 1,500 drawn matches; where the engine is known to
/// fall short (line-ups), the range holds what it reaches today, so it cannot get worse unseen.
/// How far the drawn matches lean from the stated shares of goals and of assists by position (defenders,
/// midfielders, forwards), measured over 60 drawn seasons on 26 December 2026. The lean is a small flaw
/// of its own. Without it here, one sound export in seven would have been refused by luck.
const LEAN: [[f64; 3]; 2] = [[0.0069, 0.0050, -0.0120], [-0.0088, 0.0123, -0.0018]];
fn looks(timelines: &[Value], reports: &HashMap<&str, &Value>) -> Vec<(String, f64, f64, f64)> {
    let mut out = vec![];
    let id = |t: &Value| -> String { t["fixture_id"].as_str().unwrap().into() };
    // Shot values against goals, by size and for counter attacks.
    let mut band = [[0.0f64; 2]; 6];
    let (mut fast, mut open) = ([0.0f64; 3], [0.0f64; 2]);
    let mut late = [0.0f64; 2];
    let mut role: HashMap<(bool, String), [f64; 2]> = HashMap::default();
    let mut pairs: [Vec<(f64, f64)>; 6] = Default::default();
    let mut lines: HashMap<u8, Vec<[u8; 3]>> = HashMap::default();
    let mut starts: Vec<(f64, bool, String)> = vec![];
    for t in timelines {
        let key = id(t);
        let r = reports[key.as_str()];
        let man: HashMap<(&str, &str), &Value> = SIDES.iter().flat_map(|s| list(&r[*s]["players"]).iter().map(move |m| ((*s, m["player"].as_str().unwrap()), m))).collect();
        let mut n = [[0.0f64; 4]; 2];
        for e in list(&t["events"]) {
            let (kind, s) = (e["type"].as_str().unwrap(), (e["side"] == "away") as usize);
            let own = e["own_goal"] == true;
            if kind == "goal" && !own || kind == "shot" {
                n[s][1] += 1.0;
                let goal = (kind == "goal") as u8 as f64;
                let x = num(&e["xg"]);
                let k = [0.04, 0.1, 0.2, 0.45, 0.7, 1.1].iter().position(|b| x < *b).unwrap();
                band[k][0] += x;
                band[k][1] += goal;
                if e["origin"] == "counter attack" { fast[0] += x; fast[1] += goal; fast[2] += 1.0 - goal } else if e["origin"] == "open play" { open[(goal > 0.0) as usize] += 1.0 }
            }
            if kind == "goal" && !own {
                for (help, who) in [(false, &e["player"]), (true, &e["assist"])] {
                    if let Some(m) = who.as_str().and_then(|w| man.get(&(SIDES[s], w))) { role.entry((help, m["position"].as_str().unwrap().into())).or_default()[0] += 1.0 }
                }
            }
            if kind == "goal" { n[s][0] += 1.0 }
            if kind == "corner" { n[s][2] += 1.0 }
            if kind == "yellow" { n[s][3] += 1.0; late[0] += 1.0; late[1] += (num(&e["t"]) >= 75.0) as u8 as f64 }
        }
        for s in 0..2 { for (v, (a, b, other)) in pairs.iter_mut().zip([(1, 1, true), (2, 2, true), (3, 3, true), (0, 1, false), (1, 2, false), (1, 0, true)]) { v.push((n[s][a], n[if other { 1 - s } else { s }][b])) } }
        for side in SIDES {
            for (k, m) in [("score", false), ("assist", true)] { for x in list(&r[side]["players"]) {
                let q = if m { rain(num(&x[k])) } else { average(num(&x["score"]), num(&x["score_twice"])) };
                role.entry((m, x["position"].as_str().unwrap().into())).or_default()[1] += q;
            } }
            let began: Vec<&str> = list(&t["lineups"][side]).iter().filter(|m| num(&m["on"]) == 0.0).map(|m| m["player"].as_str().unwrap()).collect();
            for m in list(&r[side]["players"]) { starts.push((num(&m["starts"]), began.contains(&m["player"].as_str().unwrap()), format!("{} {}", side, key))) }
            if let Some(f) = t["formations"][side].as_str() {
                let mut l = [0u8; 3];
                for m in &began { if let Some(k) = man.get(&(side, *m)).and_then(|m| ["Defender", "Midfielder", "Forward"].iter().position(|p| m["position"] == *p)) { l[k] += 1 } }
                lines.entry(f.as_bytes()[0] - b'0').or_default().push(l);
            }
        }
    }
    let mut add = |w: &str, x: f64, lo: f64, hi: f64| out.push((w.to_string(), x, lo, hi));
    for (k, [x, g]) in band.iter().enumerate() { add(&format!("goals less shot values, band {} (standard errors)", ["to 0.04", "to 0.1", "to 0.2", "to 0.45", "to 0.7", "above"][k]), (g - x) / x.max(1.0).sqrt(), -4.0, 4.0) }
    add("goals less shot values, counter attacks (standard errors)", (fast[1] - fast[0]) / fast[0].max(1.0).sqrt(), -4.0, 4.0);
    add("counter attacks among missed shots in open play over the same among goals", (fast[2] / (fast[2] + open[0])) / (fast[1] / (fast[1] + open[1])), 0.4, 0.85);
    add("bookings after minute 75", late[1] / late[0], 0.29, 0.37);
    for (v, (w, lo, hi)) in pairs.iter().zip([("shots with the other side's shots", -0.60, -0.28), ("corners with the other side's corners", -0.52, -0.2), ("yellow cards with the other side's", 0.06, 0.32), ("goals with own shots", 0.18, 0.46), ("shots with own corners", 0.44, 0.68), ("shots with the other side's goals", -0.32, 0.0)]) { add(&format!("{w}, correlation"), correlation(v), lo, hi) }
    for help in [false, true] {
        let all = [0, 1].map(|k| role.iter().filter(|x| x.0.0 == help).map(|x| x.1[k]).sum::<f64>());
        for p in ["Defender", "Midfielder", "Forward"] {
            let Some(x) = role.get(&(help, p.to_string())) else { continue };
            let q = x[1] / all[1];
            let lean = LEAN[help as usize][["Defender", "Midfielder", "Forward"].iter().position(|x| *x == p).unwrap()];
            add(&format!("{} by a {}, drawn less stated, beyond the known {:+.1} points (standard errors)", if help { "assists" } else { "goals" }, p.to_lowercase(), 100.0 * lean), (x[0] / all[0] - q - lean) / (q * (1.0 - q) / all[0]).sqrt(), -3.5, 3.5);
        }
    }
    // Start chances: what was drawn against what is stated, by size of the chance.
    for (k, w) in ["to 0.2", "to 0.4", "to 0.6", "to 0.8", "above"].iter().enumerate() {
        let v: Vec<&(f64, bool, String)> = starts.iter().filter(|x| x.0 > 0.02 && ((x.0 * 5.0) as usize).min(4) == k).collect();
        let n = v.len() as f64;
        // Injuries last in a drawn season, so the same man counts many times; room of three points.
        add(&format!("start chances {w}, drawn less stated"), v.iter().map(|x| x.1 as u8 as f64 - x.0).sum::<f64>() / n, -0.03, 0.03);
    }
    // Real line-ups since 2019/20: a back four has four defenders in 84% of sides and 3.98 on average, a back
    // three 4.55, midfielders and forwards beside a back four 3.24 and 2.80.
    if let Some(v) = lines.get(&4) {
        let n = v.len() as f64;
        let m = |i: usize| v.iter().map(|l| l[i] as f64).sum::<f64>() / n;
        add("back four, share of sides with exactly four defenders (real 0.844)", v.iter().filter(|l| l[0] == 4).count() as f64 / n, 0.6, 0.95);
        add("back four, share of sides with fewer than three (real 0.003)", v.iter().filter(|l| l[0] < 3).count() as f64 / n, 0.0, 0.05);
        add("back four, defenders (real 3.98)", m(0), 3.7, 4.2);
        add("back four, midfielders (real 3.24)", m(1), 2.9, 4.0);
        add("back four, forwards (real 2.80)", m(2), 1.9, 3.1);
    }
    if let Some(v) = lines.get(&3) { add("back three, defenders (real 4.55)", v.iter().map(|l| l[0] as f64).sum::<f64>() / v.len() as f64, 3.9, 4.8) }
    out
}

pub fn run(folder: &str) {
    let path = if folder.starts_with('/') { folder.into() } else { crate::data::root().join(folder) };
    let f = check(&path);
    if f.is_empty() { println!("AGREE") } else { println!("DISAGREE: {}", f.join("; ")); std::process::exit(1) }
}

/// Words of the credits put right after the model was frozen, so its hash list still holds: a licence is
/// named, never a file a reader cannot open.
pub fn credits(folder: &str) {
    let path = crate::data::root().join(folder).join("credits.json");
    let mut v: Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
    for s in v["sources"].as_array_mut().unwrap() {
        if s["source"] == "fbref-2627 data set" {
            s["source"] = "Football players stats 2026/27, uploaded to Kaggle by hubertsidorowicz (from FBref)".into();
            s["licence"] = "MIT, as labelled by the uploader".into();
        }
        if s["source"] == "Clubs and news sites named in data/moves.json" { s["source"] = "Clubs and news sites, named beside every move".into() }
        for k in ["source", "licence"] { assert!(!s[k].as_str().unwrap().contains("data/"), "a reader cannot open this: {}", s[k]) }
    }
    std::fs::write(path, serde_json::to_vec(&v).unwrap()).unwrap();
}
