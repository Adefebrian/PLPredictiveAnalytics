// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! One live run, and the replay of August to December. The base is read from what was stored of it and
//! never written. Order inside a run: judge the matches that were logged before kick-off, set the weight,
//! learn the new matches, log the new forecasts, and only then write a forecast folder.
//!
//! `scripts/live/run.ts` prepares the data, starts this, hashes the log and switches the folder.
use crate::data::{CH, Dataset, Fixture, PL, Table, root};
use crate::experts::dynamic::Dynamic;
use crate::lab::{Lab, grouped, p_value};
use crate::live::{CAP, CARE, GRID, MIN_PROOF, Pair, SIZES, Tune, chance, ladder, less, loss, proof, walk, weight, weights};
use crate::score::{Grid, Shape};
use crate::util::{HashMap, date_string, day};
use crate::world::World;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

const HOME: &str = "data/forecast/live";
const COMPS: [u8; 2] = [PL, CH];
const NAMES: [&str; 2] = ["Premier League", "Championship"];

fn mix(a: [f64; 2], b: [f64; 2], w: f64) -> [f64; 2] { if w == 0.0 { a } else { [0, 1].map(|s| a[s] + w * (b[s] - a[s])) } }
fn write(path: &str, v: &impl Serialize) {
    let p = root().join(HOME).join(path);
    std::fs::create_dir_all(p.parent().unwrap()).unwrap();
    std::fs::write(p, serde_json::to_vec(v).unwrap()).unwrap();
}
fn read<T: for<'a> Deserialize<'a>>(path: &str) -> T {
    serde_json::from_slice(&std::fs::read(root().join(HOME).join(path)).unwrap_or_else(|e| panic!("{path}: {e}"))).unwrap()
}

/* ---------- what is stored of the base ---------- */

#[derive(Serialize, Deserialize)]
struct Told { home: String, away: String, rates: [f64; 2] }
/// Log rates of one division as the base has them: by match still to play, and by pairing for the play-offs.
#[derive(Serialize, Deserialize)]
struct Division { clubs: Vec<String>, matches: Vec<Told>, pairs: Vec<[f64; 2]>, neutral: Vec<[f64; 2]> }
#[derive(Serialize, Deserialize)]
struct Base { id: String, morning: String, shape: [f64; 2], divisions: [Division; 2] }
impl Base {
    fn of(id: &str, w: &World) -> Base {
        let slug = |c: u16| w.d.registry[c as usize].slug.clone();
        Base {
            id: id.into(), morning: date_string(w.today), shape: [w.shape.rho, w.shape.width],
            divisions: [0, 1].map(|i| {
                let race = crate::outlook::race(&w.d, w.today, COMPS[i]).0;
                Division {
                    clubs: race.clubs.iter().map(|c| slug(*c)).collect(),
                    matches: race.left.iter().zip(&w.plain[i]).map(|(m, r)| Told { home: slug(race.clubs[m.h as usize]), away: slug(race.clubs[m.a as usize]), rates: *r }).collect(),
                    pairs: w.targets[i].1.clone(), neutral: w.targets[i].2.clone(),
                }
            }),
        }
    }
}

/// Stores the log rates of the base, and proves that they are those of the released folder.
pub fn base(id: &str) {
    let d = Dataset::load();
    let today = d.last_day() + 1;
    let w = World::learn(d, today);
    let folder = root().join("data/forecast").join(id);
    let load = |f: &str| -> Value { serde_json::from_slice(&std::fs::read(folder.join(f)).unwrap()).unwrap() };
    assert_eq!(load("season.json")["data_through"], json!(date_string(today - 1)), "the base was made from other data");
    let fixtures = load("fixtures.json");
    let by: HashMap<&str, &Value> = fixtures.as_array().unwrap().iter().filter(|m| m["status"] == "scheduled").map(|m| (m["id"].as_str().unwrap(), &m["forecast"])).collect();
    let mut worst = 0.0f64;
    let plans = w.plans();
    assert_eq!(plans.len(), by.len());
    for p in &plans {
        let f = by[p.id.as_str()];
        for (h, row) in crate::ledger::shown(&Grid::of(p.rates[0], p.rates[1], w.shape)).iter().enumerate() { for (a, x) in row.iter().enumerate() { worst = worst.max((x - f["grid"][h][a].as_f64().unwrap()).abs()) } }
    }
    println!("{} matches of {id}: largest gap of a score {worst:.1e}", plans.len());
    assert!(worst < 2e-5, "these are not the rates of {id}");
    write(&format!("base/{id}.json"), &Base::of(id, &w));
}

/* ---------- the filters ---------- */

/// The base's filters on the morning `today`, having learned nothing since `morning`, and the live ones,
/// having learned every match since with the cap.
fn filters(d: &Dataset, morning: i32, today: i32) -> (Pair, Pair) {
    let mut base = Pair::new(0, d);
    base.to(d, morning);
    let mut live = base.clone();
    for f in &mut base.0 { f.e.follow(&[], today) }
    let mut days: Vec<i32> = since(d, morning, today).map(|f| f.date).collect();
    days.sort();
    days.dedup();
    for x in days { live.to(d, x); live.learn(d, x, Some(CAP)); }
    live.to(d, today);
    (base, live)
}
fn since(d: &Dataset, morning: i32, today: i32) -> impl Iterator<Item = &Fixture> { d.as_of(today).matches().iter().map(|m| &m.f).filter(move |f| f.season == 2026 && f.comp <= CH && f.date >= morning) }

/// Base and live filters blended: strengths by weight, and their doubt with them.
fn blend(a: &[Dynamic], b: &[Dynamic], w: f64) -> Vec<Dynamic> {
    a.iter().zip(b).map(|(a, b)| {
        let mut e = b.clone();
        for (x, (p, q)) in e.x.iter_mut().zip(a.x.iter().zip(&b.x)) { *x = p + w * (q - p) }
        for (x, (p, q)) in e.p.iter_mut().zip(a.p.iter().zip(&b.p)) { *x = p + w * (q - p) }
        e
    }).collect()
}

/* ---------- the log ---------- */

/// One line of `log/index.json`, written by the runner when a log is complete: matches that kick off
/// after `logged_at` count, no others.
#[derive(Deserialize, Clone)]
struct Entry { file: String, sha256: String, logged_at: String }
#[derive(Serialize, Deserialize, Clone)]
struct Line {
    fixture_id: String,
    competition: String,
    matchweek: u8,
    kickoff_utc: String,
    home: String,
    away: String,
    /// Log rates: of the base, of the filters that learned, of those with the calibration layer, of live as it
    /// is judged (the layer at its own weight), and of the forecast shown.
    base: [f64; 2],
    filters: [f64; 2],
    layer: [f64; 2],
    live: [f64; 2],
    shown: [f64; 2],
    chances: Said,
}
#[derive(Serialize, Deserialize, Clone)]
struct Said { base: [f64; 3], live: [f64; 3], shown: [f64; 3] }
#[derive(Serialize, Deserialize)]
struct Log { weight: f64, layer_weight: f64, matches: Vec<Line> }

/// One finished match both forecasts were logged for before kick-off.
struct Judged { line: Line, entry: Entry, weight: f64, score: [u8; 2], date: i32, comp: u8 }

fn odds(r: [f64; 2], s: Shape) -> [f64; 3] {
    let o = Grid::of(r[0].exp(), r[1].exp(), s).outcome();
    let all: f64 = o.iter().sum();
    o.map(|x| x / all)
}

/// Finished matches with the last log before their kick-off. `results`: id, kick-off as played, date, division, score.
fn judge(results: &[(String, String, i32, u8, [u8; 2])], logs: &[(Entry, Log)]) -> Vec<Judged> {
    let mut out: Vec<Judged> = results.iter().filter_map(|(id, kickoff, date, comp, score)| {
        let (e, l) = logs.iter().filter(|(e, l)| e.logged_at.as_str() < kickoff.as_str() && l.matches.iter().any(|m| m.fixture_id == *id)).max_by(|a, b| a.0.logged_at.cmp(&b.0.logged_at))?;
        Some(Judged { line: l.matches.iter().find(|m| m.fixture_id == *id).unwrap().clone(), entry: e.clone(), weight: l.weight, score: *score, date: *date, comp: *comp })
    }).collect();
    out.sort_by(|a, b| (a.date, a.comp, &a.line.home).cmp(&(b.date, b.comp, &b.line.home)));
    out
}
/// Weight of live against the base, and of the layer inside live, from the judged matches.
fn earned(v: &[Judged], s: Shape) -> (f64, f64) {
    let sum = |of: &dyn Fn(&Line) -> ([f64; 2], [f64; 2])| {
        let mut sum = [0.0; GRID + 1];
        for j in v { let (a, b) = of(&j.line); let l = ladder(a, b, s, j.score); for k in 0..=GRID { sum[k] += l[k] } }
        weight(&sum, CARE)
    };
    (sum(&|l| (l.base, l.live)), sum(&|l| (l.filters, l.layer)))
}
/// Every log named in the index, with its hash checked by the runner before the engine starts.
fn logs() -> Vec<(Entry, Log)> {
    let index: Vec<Entry> = if root().join(HOME).join("log/index.json").exists() { read("log/index.json") } else { vec![] };
    index.into_iter().map(|e| { let l = read(&format!("log/{}", e.file)); (e, l) }).collect()
}

/* ---------- one run ---------- */

/// `log`: file name of the new log. `out`: a folder below data/processed for the forecast; without it only the
/// log is written.
pub fn run(id: &str, log: &str, out: Option<&str>, sims: usize) {
    let base: Base = read(&format!("base/{id}.json"));
    let mut tunes: [Tune; 2] = read("base/layer.json");
    let morning = day(&base.morning).unwrap();
    let d = Dataset::load();
    let today = d.last_day() + 1;
    assert!(today >= morning, "the data are older than the base");
    let mut w = World::learn(d, today);
    let shape = Shape { rho: base.shape[0], width: base.shape[1] };
    assert_eq!([w.shape.rho, w.shape.width], base.shape, "the shape of the goal counts must not move in a season");
    let slug = |c: u16| w.d.registry[c as usize].slug.clone();
    let t = Table::read("nightly/matches.csv");
    let kickoff: HashMap<String, (String, u8)> = t.rows.iter().map(|r| (t.s(r, "match_id").to_string(), (t.s(r, "kickoff_utc").to_string(), t.n(r, "matchweek").unwrap_or(0.0) as u8))).collect();
    let ids: HashMap<(String, String), String> = t.rows.iter().filter_map(|r| Some(((slug(w.d.clubs.get(t.s(r, "home"))?), slug(w.d.clubs.get(t.s(r, "away"))?)), t.s(r, "match_id").to_string()))).collect();

    // First what was logged is judged and the weights are set, then the matches are learned.
    let results: Vec<(String, String, i32, u8, [u8; 2])> = w.d.as_of(today).matches().iter().filter(|m| m.f.season == 2026 && m.f.comp <= CH && m.f.date >= morning).map(|m| { let i = &ids[&(slug(m.f.home), slug(m.f.away))]; (i.clone(), kickoff[i].0.clone(), m.f.date, m.f.comp, [m.hg, m.ag]) }).collect();
    let judged = judge(&results, &logs());
    let (weight, layer_weight) = earned(&judged, shape);
    for on in judged.chunk_by(|a, b| a.date == b.date) {
        for t in &mut tunes { t.to(&SIZES, on[0].date) }
        for j in on { tunes[j.comp as usize].learn(&SIZES, j.line.filters, j.score); }
    }
    for t in &mut tunes { t.to(&SIZES, today) }
    let (still, moved) = filters(&w.d, morning, today);

    // Live rates of every match and pairing, and the blend.
    let mut shown: Vec<([Vec<[f64; 2]>; 3], Vec<Dynamic>)> = vec![];
    let mut lines = vec![];
    for i in 0..2 {
        let race = crate::outlook::race(&w.d, today, COMPS[i]).0;
        let mut fixtures: Vec<Fixture> = w.d.as_of(today).matches().iter().map(|m| m.f).chain(w.d.upcoming.iter().map(|x| x.1)).filter(|f| f.season == 2026 && f.comp == COMPS[i] && !f.playoff).collect();
        fixtures.sort_by_key(|f| (f.date, f.home));
        let entered = |p: &Pair| -> Vec<Dynamic> { let mut p = p.clone(); p.enter(&fixtures); p.0.into_iter().map(|f| f.e).collect() };
        let (a, b) = (entered(&still), entered(&moved));
        let mut snap = w.mornings[i].clone();
        snap.filters = b.clone();
        let live = crate::coverage::targets(&race, 2026, &|f, a| snap.say(f, a));
        let told: HashMap<(&str, &str), [f64; 2]> = base.divisions[i].matches.iter().map(|m| ((m.home.as_str(), m.away.as_str()), m.rates)).collect();
        let at: Vec<usize> = race.clubs.iter().map(|c| base.divisions[i].clubs.iter().position(|x| *x == slug(*c)).unwrap()).collect();
        let n = race.clubs.len();
        let full = |r: [f64; 2]| mix(r, tunes[i].say(r), layer_weight);
        let plain: Vec<[f64; 2]> = race.left.iter().zip(&live.0).map(|(m, r)| {
            let (h, a) = (slug(race.clubs[m.h as usize]), slug(race.clubs[m.a as usize]));
            let was = told[&(h.as_str(), a.as_str())];
            let (l, now) = (full(*r), mix(was, full(*r), weight));
            let key = &ids[&(h.clone(), a.clone())];
            lines.push(Line {
                fixture_id: key.clone(), competition: NAMES[i].into(), matchweek: kickoff[key].1, kickoff_utc: kickoff[key].0.clone(), home: h, away: a,
                base: was, filters: *r, layer: tunes[i].say(*r), live: l, shown: now, chances: Said { base: odds(was, shape), live: odds(l, shape), shown: odds(now, shape) },
            });
            now
        }).collect();
        let pairs = |was: &[[f64; 2]], now: &[[f64; 2]]| -> Vec<[f64; 2]> { (0..n * n).map(|k| if k / n == k % n { [0.0; 2] } else { mix(was[at[k / n] * n + at[k % n]], full(now[k]), weight) }).collect() };
        let (ties, neutral) = (pairs(&base.divisions[i].pairs, &live.1), if COMPS[i] == CH { pairs(&base.divisions[i].neutral, &live.2) } else { live.2.clone() });
        shown.push(([plain, ties, neutral], blend(&a, &b, weight)));
    }
    let gap = lines.iter().flat_map(|l| [0, 1].map(|s| (l.filters[s] - l.base[s]).abs())).fold(0.0, f64::max);
    println!("{} matches learned since {}, {} of them logged before kick-off; weight of live {weight:.3}, of the layer {layer_weight:.3}; largest distance of a live rate from the base {gap:.4} in logs", results.len(), base.morning, judged.len());

    // Chance given to what happened: live less base, in logs.
    let gain: Vec<(u32, f64)> = judged.iter().map(|j| (j.date as u32 / 7, loss(j.line.base, shape, j.score)[1] - loss(j.line.live, shape, j.score)[1])).collect();
    let p = proof(&gain);
    let record: Vec<Value> = judged.iter().rev().map(|j| {
        let o = |r: [f64; 2]| { let x = odds(r, shape); json!({ "home": x[0], "draw": x[1], "away": x[2], "exact": chance(r, shape, j.score)[0] }) };
        json!({ "fixture_id": j.line.fixture_id, "competition": j.line.competition, "matchweek": j.line.matchweek, "kickoff_utc": j.line.kickoff_utc, "home": j.line.home, "away": j.line.away,
            "logged_at": j.entry.logged_at, "hash": j.entry.sha256, "base": o(j.line.base), "live": o(j.line.live), "weight": j.weight, "result": { "home": j.score[0], "away": j.score[1] } })
    }).collect();
    lines.sort_by(|a, b| (&a.kickoff_utc, &a.fixture_id).cmp(&(&b.kickoff_utc, &b.fixture_id)));
    write(&format!("log/{log}"), &json!({
        "base": id, "written_at": crate::release::utc_now(), "data_through": date_string(today - 1), "learned_from": results.len(), "learned": results.iter().map(|r| &r.0).collect::<Vec<_>>(),
        "weight": weight, "layer_weight": layer_weight, "layer": tunes, "matches": lines, "record": record,
        "proof": { "better": judged.len() >= MIN_PROOF && p.is_some_and(|p| p.1 > 0.0), "matches": judged.len(), "gain": p.map(|p| json!({ "mean": p.0, "lo": p.1, "hi": p.2 })) },
    }));
    println!("log/{log} written with {} matches to come", lines.len());

    let Some(out) = out else { return };
    assert!(out.starts_with("data/processed/"), "a live forecast is made beside its target");
    let mut mornings = w.mornings.clone();
    for (i, (r, f)) in shown.into_iter().enumerate() {
        if i == 0 { w.slow = f[0].clone() }
        let race = crate::outlook::race(&w.d, today, COMPS[i]).0;
        let [plain, ties, neutral] = r;
        w.targets[i] = (crate::centre::centre(&w.slow, &race, crate::outlook::SPREAD, &plain, shape), ties, neutral);
        w.plain[i] = plain;
        mornings[i].filters = f;
    }
    w.mornings = mornings;
    crate::release::TRIAL.set(out.into()).unwrap();
    crate::release::run(&w, &Lab::release().book(), sims);
    crate::agree::credits(out);
}

/* ---------- the replay ---------- */

/// August to 20 December 2026 match day by match day: a base that stands still since August against live, by
/// the sizes and rules fixed before. Both come from a model whose author had seen these matches.
pub fn replay() {
    let lab = Lab::release();
    let model = crate::goal3::fit(&lab);
    let shape = model.shapes[&2026];
    let (mut rows, _) = walk(&lab, &model, 2026..=2026, Some(CAP));
    rows.sort_by_key(|r| (r.date, r.comp, r.home));
    assert!(rows.iter().all(|r| r.land == 0) && rows.last().unwrap().date < day("2026-12-21").unwrap());
    let mut tunes = [Tune::new(&SIZES); 2];
    let mut layer = vec![[0.0; 2]; rows.len()];
    for c in COMPS {
        let l: Vec<usize> = (0..rows.len()).filter(|i| rows[*i].comp == c).collect();
        for on in l.chunk_by(|a, b| rows[*a].date == rows[*b].date) {
            let t = &mut tunes[c as usize];
            t.to(&SIZES, rows[on[0]].date);
            for i in on { layer[*i] = t.say(rows[*i].live) }
            for i in on { t.learn(&SIZES, rows[*i].live, rows[*i].score); }
        }
    }
    let lw = weights(&rows.iter().zip(&layer).map(|(r, l)| (r.date, ladder(r.live, *l, shape, r.score))).collect::<Vec<_>>(), CARE);
    let full: Vec<[f64; 2]> = rows.iter().zip(&layer).zip(&lw).map(|((r, l), w)| mix(r.live, *l, *w)).collect();
    let w = weights(&rows.iter().zip(&full).map(|(r, f)| (r.date, ladder(r.august, *f, shape, r.score))).collect::<Vec<_>>(), CARE);
    let shown: Vec<[f64; 2]> = rows.iter().zip(&full).zip(&w).map(|((r, f), w)| mix(r.august, *f, *w)).collect();
    println!("## Replay, {} to {}: {} matches; loss of the first less that of the second, below 0 is better", date_string(rows[0].date), date_string(rows.last().unwrap().date), rows.len());
    // Matches of one division and week go together.
    let week = |i: usize| rows[i].comp as u32 * 1_000_000 + rows[i].date as u32 / 7;
    let tell = |name: &str, a: &dyn Fn(usize) -> [f64; 2], b: &dyn Fn(usize) -> [f64; 2]| {
        for (who, comp) in [("both", None), ("PL", Some(PL)), ("CH", Some(CH))] {
            let v: Vec<(u32, [f64; 3])> = (0..rows.len()).filter(|i| comp.is_none_or(|c| rows[*i].comp == c)).map(|i| (week(i), less(loss(a(i), shape, rows[i].score), loss(b(i), shape, rows[i].score)))).collect();
            println!("   {name:<34} {who:<4} {:>3} matches {}", v.len(), [0, 1, 2].map(|k| { let (m, se) = grouped(v.iter().map(|x| (x.0, x.1[k]))); format!("{} {m:+.4} [{:+.4}, {:+.4}] p {:.3}", ["exact", "1X2", "over 2.5"][k], m - 1.96 * se, m + 1.96 * se, p_value(m / se)) }).join("  "));
        }
    };
    tell("live (filters) less base", &|i| rows[i].live, &|i| rows[i].august);
    tell("layer less live without it", &|i| layer[i], &|i| rows[i].live);
    tell("blend shown less base", &|i| shown[i], &|i| rows[i].august);
    tell("blend shown less live", &|i| shown[i], &|i| full[i]);
    let months = |i: usize| date_string(rows[i].date)[5..7].parse::<u32>().unwrap();
    for m in 8..=12 {
        let v: Vec<(u32, [f64; 3])> = (0..rows.len()).filter(|i| months(*i) == m).map(|i| (week(i), less(loss(rows[i].live, shape, rows[i].score), loss(rows[i].august, shape, rows[i].score)))).collect();
        if v.is_empty() { continue }
        let last = (0..rows.len()).rfind(|i| months(*i) == m).unwrap();
        println!("   month {m:>2}, {:>3} matches: exact {:+.4}, 1X2 {:+.4}; weight of live at its end {:.2}, of the layer {:.2}", v.len(), v.iter().map(|x| x.1[0]).sum::<f64>() / v.len() as f64, v.iter().map(|x| x.1[1]).sum::<f64>() / v.len() as f64, w[last], lw[last]);
    }
    let gain: Vec<(u32, f64)> = (0..rows.len()).map(|i| (rows[i].date as u32 / 7, loss(rows[i].august, shape, rows[i].score)[1] - loss(full[i], shape, rows[i].score)[1])).collect();
    let looks: Vec<String> = [100, 200, 300, 400, gain.len()].iter().filter(|n| **n <= gain.len()).map(|n| { let p = proof(&gain[..*n]).unwrap(); format!("{n}: {:+.4} [{:+.4}, {:+.4}]", p.0, p.1, p.2) }).collect();
    println!("   what the page would have said (gain of live, 1X2, above 0 is better, interval good at every look): {}", looks.join("; "));

    println!("## Calibration of win, draw and loss: slope (1 is right) and what happened less what was said");
    for (name, r) in [("base", rows.iter().map(|r| r.august).collect::<Vec<_>>()), ("live", rows.iter().map(|r| r.live).collect()), ("blend", shown.clone())] {
        let (mut p, mut y, mut g, mut goals) = (vec![], vec![], vec![], vec![]);
        for (i, r) in r.iter().enumerate() {
            let o = odds(*r, shape);
            for k in 0..3 { p.push(o[k]); y.push(crate::score::result(rows[i].score[0], rows[i].score[1]) == k); g.push(week(i)) }
            goals.push((week(i), (rows[i].score[0] + rows[i].score[1]) as f64 - r[0].exp() - r[1].exp()));
        }
        let (b, se) = crate::goal3::slope(&p, &y, &g);
        let (m, s) = grouped(goals.into_iter());
        println!("   {name:<6} slope {b:.2} [{:.2}, {:.2}], goals a match {m:+.3} [{:+.3}, {:+.3}]", b - 1.96 * se, b + 1.96 * se, m - 1.96 * s, m + 1.96 * s);
    }

    println!("## Points of each club from the first of a month to 20 December, 44 clubs: mean miss of the August base and of live as it stood that day");
    for k in 0..4 {
        let mut miss: HashMap<u16, [f64; 3]> = HashMap::default();
        for r in rows.iter().filter(|r| r.months[k].is_some()) {
            let points = |x: [f64; 2]| { let o = odds(x, shape); [3.0 * o[0] + o[1], 3.0 * o[2] + o[1]] };
            let (a, b) = (points(r.august), points(r.months[k].unwrap()));
            let got = match r.score[0].cmp(&r.score[1]) { std::cmp::Ordering::Greater => [3.0, 0.0], std::cmp::Ordering::Equal => [1.0, 1.0], _ => [0.0, 3.0] };
            for (s, c) in [r.home, r.away].into_iter().enumerate() { let e = miss.entry(c).or_default(); e[0] += got[s]; e[1] += a[s]; e[2] += b[s] }
        }
        let v: Vec<[f64; 2]> = miss.values().map(|m| [(m[0] - m[1]).abs(), (m[0] - m[2]).abs()]).collect();
        let n = v.len() as f64;
        let (m, se) = grouped(v.iter().enumerate().map(|(i, x)| (i as u32, x[1] - x[0])));
        println!("   from {:>2} on: base {:.2}, live {:.2}, live less base {m:+.3} [{:+.3}, {:+.3}]", k + 9, v.iter().map(|x| x[0]).sum::<f64>() / n, v.iter().map(|x| x[1]).sum::<f64>() / n, m - 1.96 * se, m + 1.96 * se);
    }
    write("base/layer.json", &tunes);
    let mut out = String::from("competition,date,home,away,hg,ag,base_h,base_a,live_h,live_a,layer_h,layer_a,shown_h,shown_a,weight,layer_weight\n");
    let d = &lab.lands[0].d;
    for (i, r) in rows.iter().enumerate() {
        out += &format!("{},{},{},{},{},{},{:.6},{:.6},{:.6},{:.6},{:.6},{:.6},{:.6},{:.6},{:.4},{:.4}\n", NAMES[r.comp as usize], date_string(r.date), d.clubs.name(r.home), d.clubs.name(r.away), r.score[0], r.score[1], r.august[0], r.august[1], r.live[0], r.live[1], layer[i][0], layer[i][1], shown[i][0], shown[i][1], w[i], lw[i]);
    }
    std::fs::write(root().join("data/processed/live/replay.csv"), out).unwrap();
}

#[cfg(test)]
mod tests {
    use super::*;
    fn line(id: &str, rates: [f64; 2]) -> Line {
        let c = [0.0; 3];
        Line { fixture_id: id.into(), competition: NAMES[0].into(), matchweek: 19, kickoff_utc: String::new(), home: "a".into(), away: "b".into(), base: [0.0; 2], filters: rates, layer: rates, live: rates, shown: rates, chances: Said { base: c, live: c, shown: c } }
    }
    fn entry(at: &str) -> Entry { Entry { file: String::new(), sha256: at.into(), logged_at: at.into() } }

    /// A match is judged on the last forecast before its kick-off, never on one logged later.
    #[test]
    fn only_forecasts_from_before_kick_off_are_judged() {
        let logs: Vec<(Entry, Log)> = ["2026-12-26T10:00:00Z", "2026-12-27T10:00:00Z", "2026-12-29T10:00:00Z"].iter().enumerate().map(|(i, t)| (entry(t), Log { weight: i as f64, layer_weight: 0.0, matches: vec![line("1", [i as f64, 0.0]), line("2", [i as f64, 0.0])] })).collect();
        let results = [("1".to_string(), "2026-12-28T15:00:00Z".to_string(), 10, PL, [1, 0]), ("2".into(), "2026-12-26T09:59:59Z".into(), 8, PL, [0, 0]), ("3".into(), "2026-12-30T15:00:00Z".into(), 12, PL, [0, 0])];
        let v = judge(&results, &logs);
        assert_eq!(v.len(), 1, "one has no log before kick-off, one no log at all");
        assert_eq!((v[0].weight, v[0].line.filters[0], v[0].entry.sha256.as_str()), (1.0, 1.0, "2026-12-27T10:00:00Z"));
    }
    #[test]
    fn a_weight_of_nothing_is_the_base_to_the_last_digit() {
        let (a, b) = ([0.123456789012345, -0.3], [0.9, 0.1]);
        assert_eq!(mix(a, b, 0.0), a);
        assert_eq!(earned(&[], Shape { rho: -0.05, width: 1.08 }), (0.0, 0.0));
    }
}
