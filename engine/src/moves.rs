// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! Who leaves in January, and when. Published moves come from data/moves.json (optional). For
//! everyone else the chance is learned from past winter windows in five leagues.
use crate::data::Dataset;
use crate::facts::Book;
use crate::glm::{self, Link};
use crate::health::{Line, Records, Season};
use crate::offside::show;
use crate::util::{HashMap, day};
use rayon::prelude::*;
use serde_json::Value;

/// One row of data/moves.json.
#[derive(Clone, Debug, PartialEq)]
pub struct Move {
    pub player: String,
    pub club: Option<u16>,
    pub to: String,
    pub to_club: Option<u16>,
    pub kind: String,
    pub status: String,
    pub last_day: Option<i32>,
    pub first_day: Option<i32>,
    pub absent: Option<i32>,
    pub source: String,
}
impl Move {
    /// A report is no deal: it never takes a man away for certain.
    pub fn sure(&self) -> bool {
        self.status == "confirmed" || self.status == "agreed"
    }
}
/// The published window: first and last day.
pub fn window() -> (i32, i32) {
    (day("2027-01-01").unwrap(), day("2027-02-01").unwrap())
}
pub fn load(d: &Dataset) -> Vec<Move> {
    let path = crate::data::root().join("data/moves.json");
    std::fs::read_to_string(path).map_or(vec![], |t| read(&t, &|s| d.registry.iter().position(|x| x.slug == s).map(|i| i as u16)))
}
fn read(text: &str, club: &dyn Fn(&str) -> Option<u16>) -> Vec<Move> {
    let v: Value = serde_json::from_str(text).expect("data/moves.json");
    v["moves"].as_array().into_iter().flatten().map(|m| {
        let s = |k: &str| m[k].as_str();
        let c = |k: &str| s(k).map(|x| club(x).unwrap_or_else(|| panic!("data/moves.json: unknown club {x}")));
        Move { player: s("player").unwrap().into(), club: c("club"), to: s("to").unwrap_or("").into(), to_club: c("to_club"), kind: s("kind").unwrap().into(), status: s("status").unwrap().into(), last_day: s("last_day").and_then(day), first_day: s("first_day").and_then(day), absent: s("already_absent_since").and_then(day), source: s("source").unwrap_or("").into() }
    }).collect()
}

const N: usize = 9;
/// Seasons learned from: the transfer file grows fuller every year.
const SPAN: u16 = 4;
/// Share of minutes, matches missed in a row, age, keeper, came last summer, England.
pub fn row(minutes: &[f64], age: f64, keeper: bool, new: bool, england: bool) -> [f64; N] {
    let mean = |v: &[f64]| v.iter().sum::<f64>() / (90.0 * v.len().max(1) as f64);
    let missed = minutes.iter().rev().take_while(|m| **m <= 0.0).count();
    row_of(mean(minutes), Some(missed as f64), age, keeper, new, england)
}
/// `missed`: None where line-ups have no dates; the second set of weights then does without.
pub fn row_of(all: f64, missed: Option<f64>, age: f64, keeper: bool, new: bool, england: bool) -> [f64; N] {
    let (a, late) = ((age - 26.0) / 5.0, missed.map_or(f64::NAN, |m| m.ln_1p() / 2.0));
    [1.0, all, all * all, late, a, a * a, keeper as u8 as f64, new as u8 as f64, england as u8 as f64]
}
#[derive(Clone, Debug)]
pub struct January {
    b: Vec<f64>,
    /// Without the matches missed in a row.
    plain: Vec<f64>,
    /// Chance that a leaver is gone by each day of the window.
    pub by: Vec<f64>,
    /// The chance in the tenth of men most likely to go.
    pub high: f64,
}
impl January {
    pub fn chance(&self, x: &[f64; N]) -> f64 {
        let sum: f64 = if x[3].is_nan() { self.plain.iter().zip(x).enumerate().filter(|(i, _)| *i != 3).map(|(_, (a, b))| a * b).sum() } else { self.b.iter().zip(x).map(|(a, b)| a * b).sum() };
        1.0 / (1.0 + (-sum).exp())
    }
    /// Share of leavers gone before a match, `since` days after 1 January.
    pub fn gone(&self, since: i32) -> f64 {
        if since < 0 { 0.0 } else { self.by[(since as usize).min(self.by.len() - 1)] }
    }
}
pub struct Row { pub season: u16, pub land: usize, x: [f64; N], left: Option<i32> }
/// Every man named in a squad before 27 December and still on the books that day.
pub fn rows(r: &Records, seasons: &[Season], v: &[Line]) -> Vec<Row> {
    let dates: HashMap<(u32, u16), &Vec<i32>> = seasons.iter().map(|s| ((s.club, s.season), &s.dates)).collect();
    v.iter().filter_map(|l| {
        let d = dates[&(l.club, l.season)];
        let first = day(&format!("{}-01-01", l.season + 1)).unwrap();
        let now = d.partition_point(|x| *x < first - 5);
        if now < 8 || l.span.0 >= now { return None }
        let moves = r.moves.get(&l.player);
        let own = |f: &dyn Fn(&(i32, u32, u32)) -> bool| moves.is_some_and(|m| m.iter().any(f));
        if own(&|m| m.1 == l.club && m.0 >= d[l.span.0] && m.0 < first - 5) { return None }
        let left = moves.and_then(|m| m.iter().find(|m| m.1 == l.club && m.0 >= first - 5 && m.0 < first + 35)).map(|m| (m.0 - first).clamp(0, 31));
        let new = own(&|m| m.2 == l.club && m.0 > d[0] - 80 && m.0 <= d[0] + 40);
        Some(Row { season: l.season, land: l.land, x: row(&l.minutes[..now], r.age(l.player, first), r.keeper(l.player), new, l.land == 0), left })
    }).collect()
}
pub fn learn(rows: &[Row], before: u16) -> January {
    January { plain: fit(rows, before, &[0, 1, 2, 4, 5, 6, 7, 8]).b, ..fit(rows, before, &(0..N).collect::<Vec<_>>()) }
}
fn fit(rows: &[Row], before: u16, on: &[usize]) -> January {
    let v: Vec<&Row> = rows.iter().filter(|r| r.season < before && r.season + SPAN >= before).collect();
    let y: Vec<f64> = v.iter().map(|r| r.left.is_some() as u8 as f64).collect();
    let w = glm::fit(Link::Logit, &v.iter().flat_map(|r| on.iter().map(|i| r.x[*i]).collect::<Vec<_>>()).collect::<Vec<_>>(), on.len(), &y, &vec![0.0; y.len()], &vec![1.0; y.len()], 3.0);
    let mut b = vec![0.0; N];
    for (i, w) in on.iter().zip(w) { b[*i] = w }
    // A tenth of a man on every day keeps each day possible.
    let mut count = [0.1; 32];
    v.iter().filter_map(|r| r.left).for_each(|d| count[d as usize] += 1.0);
    let all: f64 = count.iter().sum();
    let by = count.iter().scan(0.0, |s, c| { *s += c / all; Some(*s) }).collect();
    let mut out = January { plain: b.clone(), b, by, high: 0.0 };
    let mut p: Vec<f64> = v.iter().map(|r| out.chance(&r.x)).collect();
    p.sort_by(|a, b| b.total_cmp(a));
    p.truncate(p.len() / 10);
    out.high = crate::util::mean(&p);
    out
}

/// How much men play for their own club after a loan ends in January: share of the matches left that
/// they start, and share they enter from the bench. Third: how many such men. First those who had
/// played a league match in these divisions before, then those who had not.
pub fn returners(b: &Book, r: &Records, before: u16) -> [[f64; 3]; 2] {
    let mut sum = [[0.0; 4]; 2];
    let mut debut: HashMap<u32, i32> = HashMap::default();
    for s in b.sheets.values().flatten() {
        for q in s.squad.iter().filter(|q| q.minutes > 0.0) { let e = debut.entry(q.player).or_insert(s.date); *e = (*e).min(s.date) }
    }
    let mut ids: Vec<&u32> = r.moves.keys().collect();
    ids.sort();
    let ours: HashMap<u32, usize> = crate::health::LANDS.iter().flat_map(|l| b.club[*l].values().map(|c| (*c, *l))).collect();
    for p in ids {
        let v = &r.moves[p];
        for (i, back) in v.iter().enumerate().filter(|(_, m)| ours.contains_key(&m.2)) {
            let year = crate::util::date_string(back.0)[..4].parse::<u16>().unwrap();
            let first = day(&format!("{year}-01-01")).unwrap();
            // He went from this club to the same other club since the summer before.
            if !(first - 5..first + 35).contains(&back.0) || year > before || !v[..i].iter().any(|m| m.1 == back.2 && m.2 == back.1 && m.0 > first - 220) { continue }
            let until = v[i + 1..].iter().find(|m| m.1 == back.2).map_or(i32::MAX, |m| m.0);
            let list: Vec<_> = b.sheets[&back.2].iter().filter(|s| s.season == year - 1 && s.date > back.0 && s.date < until && s.squad.iter().filter(|q| q.started).count() == 11).collect();
            let [starts, enters, n, men] = &mut sum[debut.get(p).is_none_or(|d| *d > back.0) as usize];
            *men += (!list.is_empty()) as u8 as f64;
            for s in list {
                let q = s.squad.iter().find(|q| q.player == *p);
                *n += 1.0;
                *starts += q.is_some_and(|q| q.started) as u8 as f64;
                *enters += q.is_some_and(|q| !q.started && q.minutes > 0.0) as u8 as f64;
            }
        }
    }
    sum.map(|[starts, enters, n, men]| [(starts + 0.1) / (n + 1.0), (enters + 0.1) / (n + 1.0), men])
}

/// Who leaves in January, learned on the five leagues, judged on `lands`: (season, land, loss with one rate for all and
/// with the model, chance, left).
pub fn unseen(b: &Book, r: &Records, lands: &[usize], years: std::ops::RangeInclusive<u16>, dealt: Option<u64>) -> Vec<(u16, usize, [f64; 2], f64, bool)> {
    let of = |l: &[usize]| { let (s, v) = crate::health::lines(b, r, l); rows(r, &s, &v) };
    let (mut five, mut test) = (of(&crate::health::LANDS), of(lands));
    if let Some(s) = dealt { for v in [&mut five, &mut test] { let mut g = crate::util::Rng::new(s); for i in (1..v.len()).rev() { let j = (g.f() * (i + 1) as f64) as usize; let (a, b) = (v[i].left, v[j].left); (v[i].left, v[j].left) = (b, a) } } }
    years.flat_map(|y| {
        let (flat, now) = (fit(&five, y, &[0]), learn(&five, y));
        test.iter().filter(|x| x.season == y).map(|x| { let (p, hit) = ([flat.chance(&x.x), now.chance(&x.x)], x.left.is_some()); (y, x.land, p.map(|p| -(if hit { p } else { 1.0 - p }).ln()), p[1], hit) }).collect::<Vec<_>>()
    }).collect()
}

pub fn audit(b: &Book, r: &Records) {
    let (seasons, lines) = crate::health::lines(b, r, &crate::health::LANDS);
    let all = rows(r, &seasons, &lines);
    let steps: [(&str, Vec<usize>); 7] = [("one rate for all", vec![0]), ("England", vec![0, 8]), ("minutes", vec![0, 1, 2, 3, 8]), ("age", vec![0, 1, 2, 3, 4, 5, 8]), ("goalkeeper", vec![0, 1, 2, 3, 4, 5, 6, 8]), ("came last summer", (0..N).collect()), ("without matches missed", vec![0, 1, 2, 4, 5, 6, 7, 8])];
    let (mut out, mut brier, mut bins, mut days) = (vec![], vec![], [[0.0; 3]; 5], vec![]);
    for y in 2019..=2024 {
        let fits: Vec<January> = steps.par_iter().map(|s| fit(&all, y, &s.1)).collect();
        for x in all.iter().filter(|x| x.season == y && x.land == 0) {
            let p: Vec<f64> = fits.iter().map(|f| f.chance(&x.x)).collect();
            let hit = x.left.is_some();
            let group = x.season as u32 * 1000 + out.len() as u32 % 1000;
            out.push((group, p.iter().map(|p| -(if hit { *p } else { 1.0 - p }).ln()).collect::<Vec<_>>()));
            brier.push((group, [0.0].iter().chain(&p).map(|p| (p - hit as u8 as f64).powi(2)).collect::<Vec<_>>()));
            let q = p[p.len() - 2];
            let k = [0.03, 0.06, 0.1, 0.2].iter().filter(|e| q >= **e).count();
            bins[k][0] += q; bins[k][1] += hit as u8 as f64; bins[k][2] += 1.0;
            if let Some(d) = x.left { let f = &fits[0]; days.push([10, 20, 30].map(|e| (f.gone(e), (d <= e) as u8 as f64))) }
        }
    }
    let names: Vec<&str> = steps.iter().map(|s| s.0).collect();
    println!("## Who leaves in January: learned on the {SPAN} seasons before each, Premier League 2019/20 to 2024/25");
    show("Log loss", &names, &out);
    show("Squared error", &["nobody leaves"].iter().copied().chain(names.iter().copied()).collect::<Vec<_>>(), &brier);
    println!("   said/happened (men): {}", bins.iter().filter(|b| b[2] > 0.0).map(|b| format!("{:.3}/{:.3} ({})", b[0] / b[2], b[1] / b[2], b[2])).collect::<Vec<_>>().join("  "));
    println!("   leavers gone by 11, 21 and 31 January, said/happened ({} men): {}", days.len(), (0..3).map(|i| { let m = |j: usize| crate::util::mean(&days.iter().map(|d| if j == 0 { d[i].0 } else { d[i].1 }).collect::<Vec<_>>()); format!("{:.2}/{:.2}", m(0), m(1)) }).collect::<Vec<_>>().join("  "));
    let back = returners(b, r, 2025);
    for (b, who) in back.iter().zip(["who had played in these leagues", "who had not"]) { println!("   back from a loan in January, five leagues, men {who} ({}): start {:.3} of the matches left, come on in {:.3}", b[2], b[0], b[1]) }
    let now = learn(&all, 2025);
    println!("   for the release: weights {:.2?}, the tenth most likely {:.3}, gone by day {:.2?}", now.b, now.high, now.by.iter().step_by(5).collect::<Vec<_>>());
}

#[cfg(test)]
mod tests {
    use super::*;
    const TEXT: &str = r#"{ "moves": [
        { "player": "A", "club": "x", "to": "Y", "to_club": "y", "kind": "loan ends", "status": "confirmed", "last_day": null, "first_day": null, "already_absent_since": null, "source": "s" },
        { "player": "B", "club": "x", "to": "", "to_club": null, "kind": "sold", "status": "reported", "last_day": null, "first_day": null, "already_absent_since": "2026-12-13", "source": "s" } ], "tournaments": [] }"#;
    #[test]
    fn rows_are_read_and_a_report_is_never_sure() {
        let v = read(TEXT, &|s| Some((s == "y") as u16));
        assert_eq!((v.len(), v[0].club, v[0].to_club, v[0].sure(), v[0].last_day), (2, Some(0), Some(1), true, None));
        assert_eq!((v[1].sure(), v[1].absent), (false, day("2026-12-13")));
    }
    #[test]
    fn nobody_is_gone_before_the_window_and_all_leavers_after() {
        let j = January { b: vec![-3.0; N], plain: vec![-3.0; N], by: (1..=32).map(|i| i as f64 / 32.0).collect(), high: 0.2 };
        assert_eq!((j.gone(-1), j.gone(31), j.gone(90)), (0.0, 1.0, 1.0));
        assert!((0..32).all(|d| j.gone(d) >= j.gone(d - 1)));
    }
}
