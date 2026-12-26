// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! Parts of football that might move the score: referee, crowd, travel, kick-off, weather, breaks,
//! captain, age, goalkeeper, new men, first halves. Each is added alone to the frozen model's
//! walk-forward rates and judged on seasons it has not seen.
use crate::data::Table;
use crate::facts::CODES;
use crate::lab::Lab;
use crate::layers::{self, Rates};
use crate::util::{HashMap, date_string, day};

const NO: f64 = f64::NAN;
/// One idea: a name, how many numbers, and those numbers for each match and side.
struct Idea { name: &'static str, k: usize, x: Vec<[Vec<f64>; 2]> }

/// Kilometres between two places.
fn apart(a: (f64, f64), b: (f64, f64)) -> f64 {
    let r = |x: f64| x.to_radians();
    let h = (r(b.0 - a.0) / 2.0).sin().powi(2) + r(a.0).cos() * r(b.0).cos() * (r(b.1 - a.1) / 2.0).sin().powi(2);
    12742.0 * h.sqrt().asin()
}
/// Grounds of the English clubs.
pub fn grounds(d: &crate::data::Dataset) -> HashMap<u16, (f64, f64)> {
    let t = Table::read("nightly/grounds.csv");
    let mut out = HashMap::default();
    for r in t.rows.iter().filter(|r| t.s(r, "current_ground") == "true") {
        for c in t.s(r, "home_clubs").split([',', ';', '|']) {
            if let (Some(c), Some(a), Some(b)) = (d.clubs.get(c.trim()), t.n(r, "latitude"), t.n(r, "longitude")) { out.insert(c, (a, b)); }
        }
    }
    out
}

struct Game { referee: String, crowd: Option<f64>, id: u32 }
fn ideas(lab: &Lab, base: &Rates, shapes_facts: &[[[f64; 12]; 2]]) -> Vec<Idea> {
    let b = lab.book();
    let n = lab.keys.len();
    let ids: Vec<[Option<u32>; 2]> = lab.keys.iter().map(|k| { let f = lab.slate(k).f; [f.home, f.away].map(|c| b.club.get(k.land).and_then(|m| m.get(&c)).copied()) }).collect();
    let t = Table::read("transfermarkt/games.csv");
    let mut games: HashMap<(u32, i32), Game> = HashMap::default();
    for r in t.rows.iter().filter(|r| CODES.iter().flatten().any(|c| *c == t.s(r, "competition_id"))) {
        let id = |k: &str| t.s(r, k).parse::<u32>().unwrap();
        games.insert((id("home_club_id"), day(t.s(r, "date")).unwrap()), Game { referee: t.s(r, "referee").to_string(), crowd: t.n(r, "attendance").filter(|a| *a > 0.0), id: id("game_id") });
    }
    let game: Vec<Option<&Game>> = (0..n).map(|i| { let d = lab.slate(&lab.keys[i]).f.date; [0, 1, -1].iter().find_map(|x| games.get(&(ids[i][0]?, d + x))) }).collect();
    println!("matches joined to a match report: {} of {}", game.iter().flatten().count(), n);
    let mut order: Vec<usize> = (0..n).collect();
    order.sort_by_key(|i| (lab.slate(&lab.keys[*i]).f.date, *i));
    let of = |f: &dyn Fn(usize, usize) -> Vec<f64>| -> Vec<[Vec<f64>; 2]> { (0..n).map(|i| [f(i, 0), f(i, 1)]).collect() };
    let mut out = vec![];
    let over = |i: usize| { let s = lab.slate(&lab.keys[i]); [s.score.0 as f64 - base[i][0].exp(), s.score.1 as f64 - base[i][1].exp()] };

    // The referee's own past: goals over what was expected, and how far they leaned to the home side.
    let mut past: HashMap<&str, (f64, f64, f64)> = HashMap::default();
    let mut seen = vec![[NO; 2]; n];
    for i in &order {
        let Some(g) = game[*i].filter(|g| !g.referee.is_empty()) else { continue };
        let e = past.entry(&g.referee).or_default();
        if e.2 > 0.0 { seen[*i] = [e.0 / (e.2 + 80.0), e.1 / (e.2 + 80.0)] }
        let o = over(*i);
        *e = (e.0 + o[0] + o[1], e.1 + o[0] - o[1], e.2 + 1.0);
    }
    out.push(Idea { name: "referee's own record", k: 2, x: of(&|i, s| vec![seen[i][0], if s == 0 { seen[i][1] } else { -seen[i][1] }]) });

    // Without a crowd, and how full the ground usually is.
    let shut = |i: usize| { let d = lab.slate(&lab.keys[i]).f.date; (day("2020-05-15").unwrap()..day("2021-05-17").unwrap()).contains(&d) };
    out.push(Idea { name: "no crowd, 2020 and 2021", k: 2, x: of(&|i, s| { let q = shut(i) as u8 as f64; vec![q * (s == 0) as u8 as f64, q * (s == 1) as u8 as f64] }) });
    let mut crowds: HashMap<u32, Vec<f64>> = HashMap::default();
    let mut full = vec![NO; n];
    for i in &order {
        let (Some(g), Some(h)) = (game[*i], ids[*i][0]) else { continue };
        let v = crowds.entry(h).or_default();
        if v.len() >= 5 { let top = v[v.len().saturating_sub(40)..].iter().copied().fold(0.0, f64::max); full[*i] = v[v.len() - 5..].iter().sum::<f64>() / 5.0 / top }
        if let Some(c) = g.crowd { v.push(c) }
    }
    out.push(Idea { name: "how full the ground was lately", k: 2, x: of(&|i, s| vec![if s == 0 { full[i] } else { NO }, if s == 1 { full[i] } else { NO }]) });

    // Travel and local rivals, England only.
    let place = grounds(&lab.lands[0].d);
    let km: Vec<f64> = lab.keys.iter().map(|k| { let f = lab.slate(k).f; if k.land == 0 { place.get(&f.home).zip(place.get(&f.away)).map_or(NO, |(a, b)| apart(*a, *b)) } else { NO } }).collect();
    println!("English matches with a distance: {}", km.iter().filter(|x| x.is_finite()).count());
    out.push(Idea { name: "distance travelled", k: 2, x: of(&|i, s| { let q = (km[i] + 10.0).ln(); vec![if s == 0 { q } else { NO }, if s == 1 { q } else { NO }] }) });
    out.push(Idea { name: "derby, under 25 km", k: 2, x: of(&|i, s| { let q = if km[i].is_nan() { NO } else { (km[i] < 25.0) as u8 as f64 }; vec![if s == 0 { q } else { NO }, if s == 1 { q } else { NO }] }) });

    // Day and hour.
    let week = |i: usize| lab.slate(&lab.keys[i]).f.date.rem_euclid(7);
    let sunday = day("2026-12-20").unwrap().rem_euclid(7);
    out.push(Idea { name: "midweek, or Sunday and Monday", k: 4, x: of(&|i, s| { let w = (week(i) - sunday).rem_euclid(7); let (mid, late) = ((2..=4).contains(&w) as u8 as f64, (w < 2) as u8 as f64); let h = (s == 0) as u8 as f64; vec![mid * h, mid * (1.0 - h), late * h, late * (1.0 - h)] }) });
    let t = Table::read("nightly/match-weather.csv");
    let clubs = &lab.lands[0].d.clubs;
    let mut sky: HashMap<(u16, i32), [f64; 4]> = HashMap::default();
    for r in &t.rows {
        let (Some(h), Some(d)) = (clubs.get(t.s(r, "home")), day(t.s(r, "date_uk"))) else { continue };
        let hour = if t.s(r, "kickoff_time_known") == "true" { t.s(r, "kickoff_utc").get(11..13).and_then(|x| x.parse().ok()).unwrap_or(NO) } else { NO };
        sky.insert((h, d), [t.n(r, "rain_mm").unwrap_or(NO), t.n(r, "wind_kmh").unwrap_or(NO), t.n(r, "temperature_c").unwrap_or(NO), hour]);
    }
    let weather: Vec<[f64; 4]> = lab.keys.iter().map(|k| { let f = lab.slate(k).f; if k.land == 0 { [0, 1, -1].iter().find_map(|x| sky.get(&(f.home, f.date + x))).copied().unwrap_or([NO; 4]) } else { [NO; 4] } }).collect();
    println!("English matches with weather: {}, with a known hour: {}", weather.iter().filter(|x| x[0].is_finite()).count(), weather.iter().filter(|x| x[3].is_finite()).count());
    out.push(Idea { name: "evening or lunchtime kick-off", k: 4, x: of(&|i, s| { let h = weather[i][3]; let (e, l) = if h.is_nan() { (NO, NO) } else { ((h >= 18.0) as u8 as f64, (h < 13.0) as u8 as f64) }; if s == 0 { vec![e, l, NO, NO] } else { vec![NO, NO, e, l] } }) });
    out.push(Idea { name: "rain, wind and cold", k: 3, x: of(&|i, _| vec![if weather[i][0].is_nan() { NO } else { weather[i][0].min(5.0) }, weather[i][1], (weather[i][2] - 14.0).abs()]) });

    // First match after a break for national sides: the whole division has rested two weeks in the autumn or March.
    let mut days: HashMap<(usize, u8), Vec<i32>> = HashMap::default();
    for i in &order { let k = &lab.keys[*i]; let f = lab.slate(k).f; let v = days.entry((k.land, f.comp)).or_default(); if v.last() != Some(&f.date) { v.push(f.date) } }
    let back = |i: usize| { let k = &lab.keys[i]; let f = lab.slate(k).f; let v = &days[&(k.land, f.comp)]; let j = v.partition_point(|d| *d < f.date); let month = date_string(f.date)[5..7].parse::<u32>().unwrap();
        let start = (j.saturating_sub(3)..=j).rev().find(|m| *m > 0 && v[*m] - v[*m - 1] >= 11); matches!(month, 9 | 10 | 11 | 3 | 4) && start.is_some_and(|m| f.date - v[m] <= 3) };
    out.push(Idea { name: "first match after an international break", k: 3, x: of(&|i, s| { let q = back(i) as u8 as f64; let v = shapes_facts[i][s][0]; vec![q * (s == 0) as u8 as f64, q * (s == 1) as u8 as f64, if v.is_finite() { q * v } else { 0.0 }] }) });

    // Captain missing from the last squad.
    let t = Table::read_if("transfermarkt/game_lineups.csv", |c, r| &r[c["team_captain"]] == "1");
    let mut captain: HashMap<(u32, u32), u32> = HashMap::default();
    for r in &t.rows { let id = |k: &str| t.s(r, k).parse::<u32>().unwrap_or(0); captain.insert((id("game_id"), id("club_id")), id("player_id")); }
    let mut led: HashMap<u32, Vec<u32>> = HashMap::default();
    let mut gone = vec![[NO; 2]; n];
    // Age of the men who played lately, minutes in their legs, and how many are new.
    let born: HashMap<u32, f64> = { let t = Table::read("transfermarkt/players.csv"); t.rows.iter().filter_map(|r| Some((t.s(r, "player_id").parse().ok()?, day(t.s(r, "date_of_birth").get(..10)?)? as f64))).collect() };
    let moves = crate::health::Records::load().moves;
    let (mut age, mut legs, mut new) = (vec![[NO; 2]; n], vec![[NO; 2]; n], vec![[NO; 2]; n]);
    // Goalkeepers: goals let in against shots on target faced.
    let mut keeps: HashMap<(usize, u32), (f64, f64)> = HashMap::default();
    let keepers = crate::health::Records::load();
    let mut league: HashMap<usize, (f64, f64)> = HashMap::default();
    let mut hands = vec![[NO; 2]; n];
    let stats: Vec<HashMap<(u16, u16, u16, u8), crate::data::Match>> = lab.lands.iter().map(|l| l.d.judge_rows().iter().map(|m| ((m.f.season, m.f.home, m.f.away, m.f.comp), *m)).collect()).collect();
    let row = |i: usize| { let k = &lab.keys[i]; let f = lab.slate(k).f; stats[k.land].get(&(f.season, f.home, f.away, f.comp)) };
    for i in &order {
        let (k, f) = (&lab.keys[*i], lab.slate(&lab.keys[*i]).f);
        for s in 0..2 {
            let Some(c) = ids[*i][s] else { continue };
            let past = b.past(c, f.date);
            let same: Vec<_> = past.iter().rev().take_while(|x| x.season == f.season).take(5).collect();
            if let Some(last) = past.last() {
                if let Some(v) = led.get(&c) {
                    let v = &v[v.len().saturating_sub(10)..];
                    let usual = v.iter().copied().max_by_key(|p| v.iter().filter(|q| *q == p).count()).unwrap();
                    gone[*i][s] = !last.squad.iter().any(|q| q.player == usual) as u8 as f64;
                }
            }
            if same.len() >= 3 {
                let (mut m, mut a, mut l, mut w) = (0.0, 0.0, 0.0, 0.0);
                let first = same.last().unwrap().date;
                for x in &same { for q in x.squad.iter().filter(|q| q.minutes > 0.0) { if let Some(bd) = born.get(&q.player) {
                    let t = q.minutes as f64;
                    m += t; a += t * (x.date as f64 - bd) / 365.25;
                    w += t * moves.get(&q.player).is_some_and(|v| v.iter().any(|z| z.2 == c && z.0 <= f.date && z.0 > f.date - 90)) as u8 as f64;
                } } }
                let _ = first;
                // Season minutes of the last eleven, as a share of all there were.
                let games = past.iter().rev().take_while(|x| x.season == f.season).count() as f64;
                for q in same[0].squad.iter().filter(|q| q.started) { l += past.iter().rev().take_while(|x| x.season == f.season).flat_map(|x| x.squad.iter().filter(|z| z.player == q.player)).map(|z| z.minutes as f64).sum::<f64>() / (90.0 * games) / 11.0 }
                age[*i][s] = a / m;
                new[*i][s] = w / m;
                legs[*i][s] = l * games;
            }
            // The man most likely in goal: whoever kept it last time.
            if let Some(p) = past.last().and_then(|x| x.squad.iter().find(|q| q.started && keepers.keeper(q.player))) {
                let (e, l) = (keeps.get(&(k.land, p.player)).copied().unwrap_or_default(), league.get(&k.land).copied().unwrap_or((0.3, 1.0)));
                hands[*i][s] = (e.0 - e.1 * l.0 / l.1) / (e.1 + 150.0);
            }
        }
        // What is learned from this match itself comes last.
        for s in 0..2 {
            let Some(c) = ids[*i][s] else { continue };
            if let Some(p) = game[*i].and_then(|g| captain.get(&(g.id, c))) { led.entry(c).or_default().push(*p) }
            let Some(m) = row(*i) else { continue };
            let Some(st) = m.stats else { continue };
            let (shots, goals) = (st.on_target[1 - s] as f64, if s == 0 { m.ag } else { m.hg } as f64);
            if let Some(p) = b.sheets.get(&c).and_then(|v| v.iter().find(|x| (x.date - f.date).abs() <= 1)).and_then(|x| x.squad.iter().find(|q| q.started && keepers.keeper(q.player))) {
                let e = keeps.entry((k.land, p.player)).or_default();
                *e = (e.0 + goals, e.1 + shots.max(goals));
                let l = league.entry(k.land).or_insert((0.0, 1e-9));
                *l = (l.0 + goals, l.1 + shots.max(goals));
            }
        }
    }
    let both = |v: &Vec<[f64; 2]>| of(&|i, s| vec![v[i][s], v[i][1 - s]]);
    out.push(Idea { name: "captain not in the last squad", k: 2, x: both(&gone) });
    out.push(Idea { name: "average age", k: 2, x: both(&age) });
    out.push(Idea { name: "matches in the legs of the last eleven", k: 2, x: both(&legs) });
    out.push(Idea { name: "minutes by men signed in the last 90 days", k: 2, x: both(&new) });
    println!("sides with a goalkeeper on record: {}", hands.iter().flatten().filter(|x| x.is_finite()).count());
    out.push(Idea { name: "goalkeeper's record against shots on target", k: 1, x: of(&|i, s| vec![hands[i][1 - s]]) });

    // First halves: goals before the break over what was expected, last 19 matches.
    let mut halves: HashMap<(usize, u16), Vec<[f64; 2]>> = HashMap::default();
    let mut half = vec![[[NO; 2]; 2]; n];
    for i in &order {
        let (k, f) = (&lab.keys[*i], lab.slate(&lab.keys[*i]).f);
        for (s, c) in [f.home, f.away].into_iter().enumerate() { if let Some(v) = halves.get(&(k.land, c)).filter(|v| v.len() >= 10) { let v = &v[v.len().saturating_sub(19)..]; half[*i][s] = [0, 1].map(|q| v.iter().map(|x| x[q]).sum::<f64>() / v.len() as f64) } }
        if let Some((h, a)) = row(*i).and_then(|m| m.half) {
            let o = [h as f64 - 0.45 * base[*i][0].exp(), a as f64 - 0.45 * base[*i][1].exp()];
            halves.entry((k.land, f.home)).or_default().push(o);
            halves.entry((k.land, f.away)).or_default().push([o[1], o[0]]);
        }
    }
    println!("sides with a first-half record: {}", half.iter().flatten().filter(|x| x[0].is_finite()).count());
    out.push(Idea { name: "goals in first halves lately", k: 2, x: of(&|i, s| vec![half[i][s][0], half[i][1 - s][1]]) });
    out
}

pub fn audit() {
    let mut lab = Lab::new();
    let (model, _, facts) = crate::lab::fitted_model(&lab);
    let whole = layers::released(&lab, &model.rates, &model.shapes);
    let list = ideas(&lab, &model.rates, &facts);
    println!("\n{} ideas; a kept one needs p below {:.1e}", list.len(), 0.05 / (crate::lab::PLANNED + list.len() as f64));
    Lab::head();
    for idea in &list {
        let (r, lines) = layers::regress(&lab, &model.rates, idea.k, &|i, s| idea.x[i][s].clone(), 20.0, 1.0);
        let t = layers::released(&lab, &r, &model.shapes);
        lab.row(idea.name, "frozen v2", &whole, &t);
        // The same on the matches the idea speaks about, and its last weights.
        let known: Vec<(u32, f64)> = lab.keys.iter().enumerate().filter(|(i, k)| k.outer && idea.x[*i].iter().flatten().any(|x| x.is_finite() && *x != 0.0)).map(|(i, k)| (k.group, t.j[i].exact_loss() - whole.j[i].exact_loss())).collect();
        let (g, se) = crate::lab::grouped(known.iter().copied());
        println!("    where it speaks ({} matches): {g:+.5} [{:+.5}, {:+.5}]; effect of one usual step on goals {}", known.len(), g - 1.96 * se, g + 1.96 * se, lines.last().unwrap().b[1..].iter().map(|b| format!("{:+.1}%", 100.0 * (b.exp() - 1.0))).collect::<Vec<_>>().join(", "));
    }
    // Home advantage with the grounds shut, as it was.
    let mut v = [[0.0; 3]; 2];
    for (i, k) in lab.keys.iter().enumerate().filter(|(_, k)| k.outer && (2018..=2022).contains(&k.season)) {
        let s = lab.slate(k);
        let q = (day("2020-05-15").unwrap()..day("2021-05-17").unwrap()).contains(&s.f.date) as usize;
        v[q][0] += s.score.0 as f64 - s.score.1 as f64;
        v[q][1] += model.rates[i][0].exp() - model.rates[i][1].exp();
        v[q][2] += 1.0;
    }
    println!("goals by which the home side was better, real and forecast: with a crowd {:.3}, {:.3} ({}); without {:.3}, {:.3} ({})", v[0][0] / v[0][2], v[0][1] / v[0][2], v[0][2], v[1][0] / v[1][2], v[1][1] / v[1][2], v[1][2]);
}
