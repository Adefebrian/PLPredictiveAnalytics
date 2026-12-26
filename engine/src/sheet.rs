// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! One match once more, after the team sheet. Weights and men's records come from past seasons and were stored
//! once (`engine sheet-weights`); of this season only what is published per man is used: minutes, goals, assists
//! and the last day he played. Rules and results: docs/model/candidates.md, round five, number 152.
use crate::data::{CH, Dataset, PL, Table, root};
use crate::elsewhere::{Known, Papers, Record, School, build, build_until, may_come_on, named, real, summer, thirteen, usual};
use crate::facts::{Seen, Sheet};
use crate::lab::Lab;
use crate::nodes::{Graph, Man, Side};
use crate::util::{HashMap, date_string};
use crate::world::{OnSheet, World};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

const FILE: &str = "data/processed/goal-model-v3.2-lineup.json";
/// Line-ups of a club that still count.
const LAST: usize = 30;

/// A man as he stood in the summer.
#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
pub struct Past { role: Option<u8>, born: Option<i32>, worth: Option<f64>, full: f64, goals: f64, assists: f64, last: i32, pm: [f64; 2] }
#[derive(Serialize, Deserialize)]
pub struct Frozen {
    author: String, terms: String, what: String,
    /// The season it speaks for; nothing of it was seen.
    season: u16, matches: usize, middle: f64, weights: Vec<Vec<f32>>,
    /// Minutes of every man in each of the club's last line-ups, newest last, by the club's name.
    clubs: std::collections::BTreeMap<String, Vec<Vec<(u32, f32)>>>,
    men: std::collections::BTreeMap<u32, Past>,
}
/// What is published of a man this season.
#[derive(Clone, Copy, Debug)]
pub struct Now { pub id: u32, pub role: u8, pub minutes: f64, pub goals: f64, pub assists: f64, pub last: Option<i32> }

/// The men of one side as the graph sees them. `games`: league matches of the club this season; `past`: line-ups before it, newest last.
fn side(men: &dyn Fn(u32) -> Past, past: &[Vec<(u32, f32)>], middle: f64, season: u16, date: i32, games: usize, now: &[Now], eleven: &[u32]) -> Side {
    let line = |date: i32, season: u16, v: Vec<(u32, f32)>| Sheet { date, season, squad: v.into_iter().map(|(player, minutes)| Seen { player, minutes, ..Default::default() }).collect(), manager: String::new() };
    let mut all: Vec<Sheet> = past.iter().map(|v| line(0, season - 1, v.clone())).collect();
    all.extend((0..games).map(|_| line(date - 1, season, now.iter().map(|q| (q.id, (q.minutes / games as f64) as f32)).collect())));
    let share = usual(&all, season, Known::Totals);
    let by: HashMap<u32, &Now> = now.iter().map(|q| (q.id, q)).collect();
    let role = |p: u32| men(p).role.or(by.get(&p).map(|q| q.role)).unwrap_or(2);
    let roles: HashMap<u32, u8> = share.keys().chain(eleven).map(|p| (*p, role(*p))).collect();
    let on = named(eleven, &may_come_on(eleven, &share), &roles);
    let mut ids: Vec<u32> = share.keys().copied().chain(eleven.iter().copied()).collect();
    ids.sort();
    ids.dedup();
    ids.into_iter().map(|p| {
        let (r, q) = (men(p), by.get(&p));
        let of = |f: &dyn Fn(&Now) -> f64| q.map_or(0.0, |q| f(q));
        let (on, use_) = (on.iter().find(|x| x.0 == p).map_or(0.0, |x| x.1) as f32, share.get(&p).copied().unwrap_or(0.0));
        let last = q.and_then(|q| q.last).unwrap_or(if r.last == 0 { date - 60 } else { r.last });
        let x = thirteen(role(p) as usize, r.worth, middle, r.full + of(&|q| q.minutes / 90.0), r.goals + of(&|q| q.goals), r.assists + of(&|q| q.assists), r.pm, r.born.map(|d| (date - d) as f64 / 365.25), use_, (date - last).min(60) as f64 / 30.0);
        Man { now: [on, on], usual: use_ as f32, x }
    }).filter(|m| m.now[1] > 0.0 || m.usual > 0.003).collect()
}

/// Everything learned before `season`, on a lab that may know more.
fn learn(lab: &Lab, base: &crate::layers::Rates, season: u16, clubs: &[(String, Option<u32>)]) -> Frozen {
    let (b, papers) = (lab.book(), Papers::load());
    let day = summer(season);
    let old = build_until(lab, &b, &papers, base, &[0, 2, 3, 4, 5], Known::Summer, day);
    let weights = School { lab, base, men: &old.at, goals: real(lab) }.graph(&[season], 0..3).remove(&season).unwrap();
    let past = |r: &Record, p: u32| Past { role: papers.role.get(&p).copied(), born: papers.born.get(&p).copied(), worth: b.worth(p, day), full: r.full, goals: r.goals, assists: r.assists, last: r.last, pm: r.pm };
    // Men who may appear without a record: everybody whose value was looked at in the last two years.
    let mut all: std::collections::BTreeMap<u32, Past> = old.men.iter().filter(|(_, r)| r.last > day - 5 * 365).map(|(p, r)| (*p, past(r, *p))).collect();
    for p in papers.role.keys() { if !all.contains_key(p) && b.valued_since(*p, day - 730, day) { all.insert(*p, past(&Record::default(), *p)); } }
    Frozen {
        author: "Adefebrian.com".into(), terms: "See LICENSE and AI-POLICY.md.".into(), what: "Corrects the log scoring rates of one match once both elevens are named (candidate 152)".into(),
        season, matches: old.at.iter().flatten().count(), middle: old.middle[&0], weights,
        clubs: clubs.iter().map(|(name, id)| (name.clone(), id.map_or(&[][..], |id| b.past(id, day)).iter().rev().take(LAST).rev().map(|s| s.squad.iter().filter(|q| q.minutes > 0.0).map(|q| (q.player, q.minutes)).collect()).collect())).collect(),
        men: all,
    }
}
/// Premier League clubs of a season with their numbers in the line-up files; none for a club without a top-flight match since 2012.
fn clubs(lab: &Lab, season: u16) -> Vec<(String, Option<u32>)> {
    let (d, b) = (&lab.lands[0].d, lab.book());
    let mut v: Vec<u16> = d.as_of(i32::MAX).matches().iter().map(|m| m.f).chain(d.upcoming.iter().map(|x| x.1)).filter(|f| f.season == season && f.comp == PL).flat_map(|f| [f.home, f.away]).collect();
    v.sort();
    v.dedup();
    v.into_iter().map(|c| (d.clubs.name(c).to_string(), b.club[0].get(&c).copied())).collect()
}

/// Learns once for 2026/27 from every season before it, and stores it.
pub fn freeze() {
    let path = root().join(FILE);
    assert!(!path.exists(), "{FILE} is there already and is learned only once");
    let lab = Lab::release();
    let model = crate::goal3::fit(&lab);
    let f = learn(&lab, &model.rates, 2026, &clubs(&lab, 2026));
    println!("{} matches with both elevens, all before {}; {} men; {} clubs with {:?} line-ups; {} weights in each of {} copies", f.matches, date_string(summer(2026)), f.men.len(), f.clubs.len(), f.clubs.values().map(Vec::len).collect::<Vec<_>>(), f.weights[0].len(), f.weights.len());
    assert!(f.men.values().all(|m| m.last < summer(2026)));
    std::fs::write(path, serde_json::to_vec(&f).unwrap()).unwrap();
}

/// The correction of both log rates.
fn correction(f: &Frozen, m: &[Side; 2], rates: [f64; 2]) -> [f64; 2] {
    let net = Graph { which: 1 };
    let g = net.sample(m, &rates);
    let d: Vec<[f64; 2]> = f.weights.iter().map(|w| crate::tape::say(&net, w, &g)).collect();
    [0, 1].map(|s| d.iter().map(|x| x[s]).sum::<f64>() / d.len() as f64)
}

/// The step as it runs in live mode, played through a past season it never saw, against the way it was tested. Prints the largest gaps.
pub fn proof(season: u16) {
    let lab = Lab::new();
    let model = crate::lab::fitted_model(&lab).0;
    let f = learn(&lab, &model.rates, season, &clubs(&lab, season));
    let (b, papers) = (lab.book(), Papers::load());
    let tested = build(&lab, &b, &papers, &model.rates, &[0, 2, 3, 4, 5], Known::Summer).at;
    let id: HashMap<u16, u32> = b.club[0].clone();
    let (mut n, mut five, mut gap, mut mean) = (0, 0.0f64, 0.0f64, 0.0);
    let (mut rates, mut other) = (model.rates.clone(), model.rates.clone());
    for (i, k) in lab.keys.iter().enumerate().filter(|(_, k)| k.land == 0 && k.season == season) {
        let (Some(t), g) = (&tested[i], lab.slate(k).f) else { continue };
        if g.comp != PL { continue }
        let m = [g.home, g.away].map(|c| {
            let slug = lab.lands[0].d.clubs.name(c);
            let all = b.past(id[&c], g.date + 2);
            let today = all.last().unwrap();
            let so_far: Vec<&Sheet> = all.iter().filter(|s| s.season == season && s.date < g.date).collect();
            // Only what is published of a season under way: sums, and the last day.
            let mut now: HashMap<u32, Now> = HashMap::default();
            for s in &so_far { for q in s.squad.iter().filter(|q| q.minutes > 0.0) {
                let e = now.entry(q.player).or_insert(Now { id: q.player, role: papers.role.get(&q.player).copied().unwrap_or(2), minutes: 0.0, goals: 0.0, assists: 0.0, last: None });
                (e.minutes, e.goals, e.assists, e.last) = (e.minutes + q.minutes as f64, e.goals + q.goals as f64, e.assists + q.assists as f64, Some(s.date));
            } }
            let mut now: Vec<Now> = now.into_values().collect();
            now.sort_by_key(|q| q.id);
            let eleven: Vec<u32> = today.squad.iter().filter(|q| q.started).map(|q| q.player).collect();
            side(&|p| f.men.get(&p).cloned().unwrap_or_default(), &f.clubs[slug], f.middle, season, g.date, so_far.len(), &now, &eleven)
        });
        let (a, c) = (correction(&f, &m, model.rates[i]), correction(&f, t, model.rates[i]));
        for s in 0..2 {
            rates[i][s] += a[s];
            other[i][s] += c[s];
            gap = gap.max((a[s] - c[s]).abs());
            mean += (a[s] - c[s]).abs();
            five = five.max(crate::elsewhere::five(&m, s).iter().zip(crate::elsewhere::five(t, s)).map(|(x, y)| (x - y).abs()).fold(0.0, f64::max));
        }
        n += 1;
    }
    let on = |i: usize| lab.keys[i].season == season && lab.keys[i].land == 0 && rates[i] != model.rates[i];
    let of = |r: &crate::layers::Rates| crate::layers::released(&lab, r, &model.shapes);
    let g = |r: &crate::layers::Rates| { let g = crate::elsewhere::gain(&lab, &of(&model.rates), &of(r), &on); format!("{:+.5} exact, {:+.5} win-draw-loss", g.exact.0, g.one.0) };
    println!("{season}: {n} Premier League matches, the step as it runs against the step as it was tested: rates differ by at most {gap:.4} and {:.4} on average (in logs); largest gap of the five numbers {five:.3}", mean / (2 * n) as f64);
    println!("   gain as it runs {}; as it was tested {}", g(&rates), g(&other));
}

/* ---------- a live match ---------- */

#[derive(Deserialize)]
struct Half { eleven: Vec<String>, bench: Option<Vec<String>>, formation: Option<String> }
#[derive(Deserialize)]
struct Written { fixture_id: String, home: Half, away: Half }

/// Forecasts matches again after their team sheets. `log`: the live log the match was last forecast in; `sheets`: a
/// file with the elevens; `out`: a folder below data/processed. The base is untouched, and so is the live folder.
pub fn run(log: &str, sheets: &str, out: &str) {
    assert!(out.starts_with("data/processed/"));
    let read = |p: &str| -> Value { serde_json::from_slice(&std::fs::read(root().join(p)).unwrap_or_else(|e| panic!("{p}: {e}"))).unwrap() };
    let jobs: Vec<Written> = serde_json::from_value(read(sheets)).unwrap();
    let frozen: Frozen = serde_json::from_value(read(FILE)).unwrap();
    let said = read(log);
    let mut shown: HashMap<(String, String), [f64; 2]> = HashMap::default();
    for m in said["matches"].as_array().unwrap() { shown.insert((m["home"].as_str().unwrap().into(), m["away"].as_str().unwrap().into()), serde_json::from_value(m["shown"].clone()).unwrap()); }
    let d = Dataset::load();
    let today = d.last_day() + 1;
    assert_eq!(said["data_through"], json!(date_string(today - 1)), "the data and the log are not of the same day");
    let mut w = World::learn(d, today);
    let slug = |w: &World, c: u16| w.d.registry[c as usize].slug.clone();
    for (i, comp) in [PL, CH].into_iter().enumerate() {
        let race = crate::outlook::race(&w.d, today, comp).0;
        w.plain[i] = race.left.iter().map(|m| shown[&(slug(&w, race.clubs[m.h as usize]), slug(&w, race.clubs[m.a as usize]))]).collect();
    }
    let t = Table::read("nightly/matches.csv");
    let mut told = vec![];
    let ready: Vec<(String, [f64; 2], [OnSheet; 2])> = jobs.iter().map(|j| {
        let r = t.rows.iter().find(|r| t.s(r, "match_id") == j.fixture_id).unwrap_or_else(|| panic!("no match {}", j.fixture_id));
        let club = ["home", "away"].map(|k| w.d.clubs.get(t.s(r, k)).unwrap());
        let g = w.d.upcoming.iter().map(|x| x.1).find(|f| [f.home, f.away] == club).expect("a match to come");
        let on = [(&j.home, club[0]), (&j.away, club[1])].map(|(h, c)| {
            let find = |n: &String| *w.roster.by_club[&c].iter().find(|i| w.roster.players[**i].name == *n).unwrap_or_else(|| panic!("{n} is not on the list of {}", slug(&w, c)));
            let eleven: Vec<usize> = h.eleven.iter().map(find).collect();
            let mut one = eleven.clone();
            one.sort();
            one.dedup();
            assert!(one.len() == 11 && eleven.iter().filter(|i| w.roster.players[**i].role == 0).count() == 1, "eleven different men, one of them the goalkeeper: {}", slug(&w, c));
            OnSheet { eleven, bench: h.bench.as_ref().map(|b| b.iter().map(find).collect()), formation: h.formation.as_ref().map(|f| w.shapes.names.iter().position(|n| n == f).unwrap_or_else(|| panic!("no formation {f}; known are {}", w.shapes.names.join(", ")))) }
        });
        let before = shown[&(slug(&w, club[0]), slug(&w, club[1]))];
        // Nothing was tested for the Championship, where past elevens are not on file: the goals stay as they are.
        let add = if g.comp == PL { correction(&frozen, &[0, 1].map(|s| live_side(&w, &frozen, club[s], g.date, &on[s].eleven)), before) } else { [0.0; 2] };
        let after = [0, 1].map(|s| before[s] + add[s]);
        println!("{} {} v {}: expected goals {:.3} and {:.3} before, {:.3} and {:.3} after the team sheet", j.fixture_id, slug(&w, club[0]), slug(&w, club[1]), before[0].exp(), before[1].exp(), after[0].exp(), after[1].exp());
        told.push((before, after, g.comp == PL));
        (j.fixture_id.clone(), after.map(f64::exp), on)
    }).collect();
    for (a, (before, after, moved)) in crate::release::again(&w, &ready).into_iter().zip(told) {
        let dir = root().join(out).join(&a.id);
        std::fs::create_dir_all(&dir).unwrap();
        for (name, v) in [("before", json!({ "fixture": a.before[0], "report": a.before[1] })), ("fixture", a.after[0].clone()), ("report", a.after[1].clone()), ("timelines", Value::Array(a.timelines)),
            ("rates", json!({ "before": before, "after": after, "moved": moved, "weights": FILE }))] {
            std::fs::write(dir.join(format!("{name}.json")), serde_json::to_vec(&v).unwrap()).unwrap();
        }
        println!("{} written", a.id);
    }
}
fn live_side(w: &World, f: &Frozen, club: u16, date: i32, eleven: &[usize]) -> Side {
    let mut days: Vec<i32> = w.d.as_of(w.today).matches().iter().map(|m| m.f).filter(|x| x.season == 2026 && x.comp == PL && (x.home == club || x.away == club)).map(|x| x.date).collect();
    days.sort();
    // A man without a number in the line-up files is new to them: he gets one of his own that nobody has.
    let id = |i: usize| w.roster.players[i].known_to.unwrap_or(u32::MAX - i as u32);
    let now: Vec<Now> = w.roster.by_club[&club].iter().map(|i| { let p = &w.roster.players[*i]; Now {
        id: id(*i), role: p.role, minutes: p.minutes.unwrap_or(0.0), goals: p.goals as f64, assists: p.assists.unwrap_or(0) as f64,
        last: p.so_far.and_then(|s| s.missed).and_then(|m| days.len().checked_sub(m as usize + 1)).map(|k| days[k]),
    } }).collect();
    let eleven: Vec<u32> = eleven.iter().map(|i| id(*i)).collect();
    side(&|p| f.men.get(&p).cloned().unwrap_or_default(), &f.clubs[w.d.clubs.name(club)], f.middle, 2026, date, days.len(), &now, &eleven)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn frozen() -> Frozen { serde_json::from_slice(&std::fs::read(root().join(FILE)).unwrap()).unwrap() }
    /// Thirty men of a made-up club: numbers 1 to 15 start week after week, 16 to 30 hardly play and are worth far less.
    fn past() -> Vec<Vec<(u32, f32)>> { (0..20).map(|_| (1..=11).map(|p| (p, 90.0)).chain((12..=15).map(|p| (p, 20.0))).collect()).collect() }
    fn man(p: u32) -> Past {
        let good = p % 100 <= 15;
        Past { role: Some(match p % 15 { 1 => 0, 2..=5 => 1, 6..=8 => 2, _ => 3 }), born: Some(10_000), worth: Some(if good { 3.4 } else { 0.7 }), full: if good { 60.0 } else { 4.0 }, goals: if good { 9.0 } else { 0.2 }, assists: if good { 6.0 } else { 0.1 }, last: 20_500, pm: [0.0; 2] }
    }
    #[test]
    fn the_stored_file_knows_nothing_of_this_season() {
        let f = frozen();
        assert_eq!((f.season, f.clubs.len(), f.weights.len()), (2026, 20, 3));
        assert!(f.men.values().all(|m| m.last < summer(2026)) && f.matches > 15_000);
        assert!(f.clubs.values().all(|c| c.len() <= LAST));
    }
    #[test]
    fn the_usual_eleven_changes_little_and_a_weak_one_costs_goals() {
        let f = frozen();
        let of = |eleven: Vec<u32>| side(&man, &past(), f.middle, 2026, 20_600, 0, &[], &eleven);
        let (usual, weak) = ((1..=11).collect::<Vec<u32>>(), std::iter::once(1).chain(17..=26).collect::<Vec<u32>>());
        let same = correction(&f, &[of(usual.clone()), of(usual.clone())], [0.3, 0.1]);
        let less = correction(&f, &[of(weak), of(usual)], [0.3, 0.1]);
        assert!(same.iter().all(|x| x.abs() < 0.08), "{same:?}");
        assert!(less[0] < same[0] - 0.02 && less[1] > same[1] + 0.02, "{less:?} against {same:?}");
        assert!(less.iter().all(|x| x.abs() < 0.6), "{less:?}");
    }
    #[test]
    fn a_man_nobody_knows_is_no_error() {
        let f = frozen();
        let m = side(&|p| if p > 1000 { Past::default() } else { man(p) }, &past(), f.middle, 2026, 20_600, 3, &[Now { id: 2000, role: 3, minutes: 250.0, goals: 2.0, assists: 0.0, last: Some(20_590) }], &[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 2000]);
        assert!(m.iter().filter(|x| x.now[1] > 0.9).count() >= 1);
        assert!(correction(&f, &[m, side(&man, &past(), f.middle, 2026, 20_600, 0, &[], &(1..=11).collect::<Vec<u32>>())], [0.3, 0.1]).iter().all(|x| x.is_finite() && x.abs() < 0.6));
    }
}
