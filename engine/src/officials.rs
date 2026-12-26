// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! Two parts of football that may matter around the goals: who referees, for cards, fouls and
//! penalties, and what the match engine says about the score at half-time.
use crate::data::{Dataset, PL, Table};
use crate::inplay::{Match, Reactions, moments};
use crate::lab::Lab;
use crate::model::Model;
use crate::score::{Grid, N, result};
use crate::util::{HashMap, day, ln_gamma};

struct Game { season: u16, date: i32, home: String, away: String, referee: String, y: [f64; 4] }
const WHAT: [&str; 4] = ["yellow cards", "fouls", "red cards", "penalties scored"];

fn games() -> Vec<Game> {
    let mut out: Vec<Game> = (0..=24u16).flat_map(|y| {
        let t = Table::read(&format!("football-datasets/season-{y:02}{:02}.csv", y + 1));
        t.rows.iter().filter_map(|r| {
            let n = |k: &str| t.n(r, k);
            Some(Game { season: 2000 + y, date: day(t.s(r, "Date"))?, home: t.s(r, "HomeTeam").into(), away: t.s(r, "AwayTeam").into(), referee: t.s(r, "Referee").trim().to_string(),
                y: [n("HY")? + n("AY")?, n("HF")? + n("AF")?, n("HR")? + n("AR")?, f64::NAN] })
        }).collect::<Vec<_>>()
    }).collect();
    out.sort_by_key(|g| g.date);
    out
}
/// Penalties scored, with the referee, from the other source: 2012/13 on.
fn penalties() -> Vec<Game> {
    let (g, e) = (Table::read("transfermarkt/games.csv"), Table::read("transfermarkt/game_events.csv"));
    let mut n: HashMap<String, f64> = HashMap::default();
    for r in e.rows.iter().filter(|r| e.s(r, "type") == "Goals" && e.s(r, "description").contains("Penalty")) { *n.entry(e.s(r, "game_id").into()).or_default() += 1.0 }
    let mut out: Vec<Game> = g.rows.iter().filter(|r| g.s(r, "competition_id") == "GB1").filter_map(|r| {
        let season: u16 = g.s(r, "season").parse().ok()?;
        (season <= 2024).then(|| Game { season, date: day(g.s(r, "date")).unwrap(), home: g.s(r, "home_club_id").into(), away: g.s(r, "away_club_id").into(), referee: g.s(r, "referee").trim().into(), y: [f64::NAN, f64::NAN, f64::NAN, n.get(g.s(r, "game_id")).copied().unwrap_or(0.0)] })
    }).collect();
    out.sort_by_key(|g| g.date);
    out
}
/// Loss per match of one count without and with the referee's record; `k` is the weight of "an average
/// referee" in matches. Everything is known before the match.
fn judge(v: &[Game], what: usize, k: f64, from: u16, to: u16) -> Vec<(u32, Vec<f64>)> {
    let mut league = (0.0, 0.0);
    let (mut club, mut man): (HashMap<&str, (f64, f64)>, HashMap<&str, (f64, f64)>) = Default::default();
    let mut wide = (0.0f64, 0.0f64);
    let mut out = vec![];
    for g in v.iter().filter(|g| g.y[what].is_finite() && !g.referee.is_empty()) {
        let y = g.y[what];
        let mean = (league.0 + 1.0) / (league.1 + 1.0);
        let f = |m: &HashMap<&str, (f64, f64)>, n: &str, k: f64| m.get(n).map_or(1.0, |x| (x.0 + k * mean) / (x.1 + k * mean));
        let e = mean * f(&club, &g.home, 20.0) * f(&club, &g.away, 20.0);
        let r = e * f(&man, &g.referee, k);
        // Counts scatter more than Poisson by the amount seen so far.
        let size = if wide.1 > 0.0 && wide.0 > 0.0 { (wide.1 / wide.0).clamp(1.0, 1e4) } else { 1e4 };
        let nb = |m: f64| -(ln_gamma(y + size) - ln_gamma(size) - ln_gamma(y + 1.0) + size * (size / (size + m)).ln() + y * (m / (size + m)).ln());
        if (from..=to).contains(&g.season) { out.push(((g.date / 7) as u32, vec![nb(e), nb(r)])) }
        let fade = 0.5f64.powf(1.0 / 760.0);
        league = (league.0 * fade + y, league.1 * fade + 1.0);
        for n in [g.home.as_str(), g.away.as_str()] { let x = club.entry(n).or_default(); *x = (x.0 * 0.985 + y, x.1 * 0.985 + mean) }
        let x = man.entry(&g.referee).or_default();
        *x = (x.0 * 0.995 + y, x.1 * 0.995 + e);
        wide = (wide.0 + (y - e) * (y - e) - y, wide.1 + e * e);
    }
    out
}

/// Score at half-time: a flat split of the forecast goals against the match engine.
fn half_time() {
    let lab = Lab::new();
    let model = Model::fit(&lab);
    let d = Dataset::load().without_exam();
    let m = moments(&d);
    let slate = crate::backtest::slate(&d, crate::stack::FIRST);
    let said = crate::backtest::run_dynamic(&d, &slate, crate::experts::dynamic::Config::chances());
    let react = Reactions::learn(&slate, &said, &m, |y| y < 2017);
    let (mut rows, mut lists) = (vec![], [vec![], vec![], vec![]]);
    let mut share = (0.0, 0.0);
    let mut half: HashMap<(u16, u16, u16, u8), (u8, u8)> = HashMap::default();
    for l in &lab.lands { if l.england() { for x in l.d.judge_rows() { if let Some(h) = x.half { half.insert((x.f.season, x.f.home, x.f.away, x.f.comp), h); } } } }
    let list: Vec<usize> = (0..lab.keys.len()).filter(|i| lab.keys[*i].england && lab.keys[*i].outer).collect();
    for i in &list {
        let k = &lab.keys[*i];
        let s = lab.slate(k);
        let Some((h, a)) = half.get(&(k.season, s.f.home, s.f.away, s.f.comp)).copied() else { continue };
        if k.season < 2017 { share.0 += (h + a) as f64; share.1 += (s.score.0 + s.score.1) as f64; continue }
        let r = model.rates[*i].map(f64::exp);
        let part = share.0 / share.1;
        let flat = Grid::dixon_coles(r[0] * part, r[1] * part, 0.0);
        let an = Match::new(&react, r).anatomy(&Grid::of(r[0], r[1], model.shapes[&k.season]));
        let at = |h: u8, a: u8| an.half.iter().find(|x| x.0 == (h, a)).map_or(1e-6, |x| x.1.max(1e-6));
        rows.push((k.group, vec![-flat.at(h as usize, a as usize).max(1e-6).ln(), -at(h, a).ln()]));
        let mut p = [0.0; 3];
        for (x, q) in &an.half { p[result(x.0, x.1)] += q }
        for o in 0..3 { lists[o].push((p[o], result(h, a) == o, k.group)) }
    }
    let _ = N;
    println!("## Half-time, both English divisions, 2017/18 to 2024/25; goals before half-time {:.3} of all in earlier seasons", share.0 / share.1);
    crate::offside::show("score at half-time", &["forecast goals split flat", "match engine"], &rows);
    for (n, l) in ["home side ahead", "level", "away side ahead"].iter().zip(&lists) { crate::calib::table(n, l) }
    let _ = PL;
}

pub fn audit() {
    let (g, p) = (games(), penalties());
    println!("## Referee's own record, Premier League; weight chosen on 2005/06 to 2012/13 (penalties: 2014/15 to 2017/18), judged on later seasons to 2024/25");
    for what in 0..4 {
        let v = if what == 3 { &p } else { &g };
        let (a, b, c) = if what == 3 { (2014, 2017, 2018) } else { (2005, 2012, 2013) };
        let ks = [5.0, 10.0, 20.0, 40.0, 80.0, 160.0];
        let sum = |k: f64| judge(v, what, k, a, b).iter().map(|x| x.1[1]).sum::<f64>();
        let k = ks.into_iter().min_by(|a, b| sum(*a).total_cmp(&sum(*b))).unwrap();
        let rows = judge(v, what, k, c, 2024);
        crate::offside::show(&format!("{} a match, average referee weighs {k} matches, {} matches", WHAT[what], rows.len()), &["clubs only", "with the referee"], &rows);
    }
    half_time();
}
