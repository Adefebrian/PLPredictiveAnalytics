// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! Does a stated chance come true as often as it says? Reliability tables for matches, players and
//! season places, on development seasons only, each forecast made before its match or season date.
use crate::coverage::{STAMPS, race_at, targets};
use crate::data::{CH, Fixture, PL, Table};
use crate::lab::Lab;
use crate::model::{Model, Snapshot, values};
use crate::score::{Grid, N};
use crate::season::{Engine, Goals, Strengths};
use crate::shares::{ASSISTING, FLOOR, Record, SCORING};
use crate::util::{HashMap, Rng, day};
use rayon::prelude::*;

/// Edges of the bins; chances under one in twenty have their own.
const CUT: [f64; 14] = [0.0, 0.002, 0.01, 0.02, 0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.75, 0.9, 1.0 + 1e-9];
fn error(v: &[(f64, bool, u32)]) -> f64 {
    let mut b = [(0.0, 0.0); CUT.len()];
    for x in v { let k = CUT.partition_point(|c| *c <= x.0) - 1; b[k].0 += x.0; b[k].1 += x.1 as u8 as f64 }
    b.iter().map(|x| (x.0 - x.1).abs()).sum::<f64>() / v.len() as f64
}
/// (said, happened, group): the expected calibration error, what luck alone would give a perfect
/// forecast, and the bins.
pub fn table(name: &str, v: &[(f64, bool, u32)]) {
    if v.is_empty() { return }
    let ours = error(v);
    let mut luck: Vec<f64> = (0..200u64).into_par_iter().map(|s| { let mut r = Rng::new(s * 31 + 7); error(&v.iter().map(|x| (x.0, r.f() < x.0, 0)).collect::<Vec<_>>()) }).collect();
    luck.sort_by(f64::total_cmp);
    let mean = |f: &dyn Fn(&(f64, bool, u32)) -> f64| v.iter().map(f).sum::<f64>() / v.len() as f64;
    let (d, se) = crate::lab::grouped(v.iter().map(|x| (x.2, x.0 - x.1 as u8 as f64)));
    println!("{name} | n {} | said {:.4}, happened {:.4}, gap {d:+.4} [{:+.4}, {:+.4}] | error {ours:.4}, luck alone {:.4} to {:.4}{}", v.len(), mean(&|x| x.0), mean(&|x| x.1 as u8 as f64), d - 1.96 * se, d + 1.96 * se, luck[5], luck[194], if ours > luck[194] { " | MORE THAN LUCK" } else { "" });
    let bins: Vec<String> = CUT.windows(2).filter_map(|w| {
        let x: Vec<_> = v.iter().filter(|x| x.0 >= w[0] && x.0 < w[1]).collect();
        (x.len() >= 20).then(|| { let n = x.len() as f64; format!("{:.4}/{:.4} ({})", x.iter().map(|x| x.0).sum::<f64>() / n, x.iter().filter(|x| x.1).count() as f64 / n, x.len()) })
    }).collect();
    println!("      {}", bins.join("  "));
    // Slope of real on stated chances (1 is right), and the loss against giving everybody the average.
    let (p, y): (Vec<f64>, Vec<bool>) = v.iter().map(|x| (x.0, x.1)).unzip();
    let (b, sb) = crate::goal3::slope(&p, &y, &v.iter().map(|x| x.2).collect::<Vec<_>>());
    let usual = mean(&|x| x.1 as u8 as f64).clamp(1e-9, 1.0 - 1e-9);
    let l = |p: f64, y: bool| -(if y { p } else { 1.0 - p }).max(1e-12).ln();
    let (d, se) = crate::lab::grouped(v.iter().map(|x| (x.2, l(x.0, x.1) - l(usual, x.1))));
    println!("      slope {b:.3} [{:.3}, {:.3}] | loss against the plain average {d:+.5} [{:+.5}, {:+.5}]", b - 1.96 * sb, b + 1.96 * sb, d - 1.96 * se, d + 1.96 * se);
}

fn matches(lab: &Lab, model: &Model) {
    for (comp, name) in [(PL, "Premier League"), (CH, "Championship")] {
        let mut lists: Vec<(&str, Vec<(f64, bool, u32)>)> = ["home win", "draw", "away win", "over 1.5 goals", "over 2.5 goals", "over 3.5 goals", "both score", "home clean sheet", "away clean sheet", "each exact score up to 5-5"].map(|n| (n, vec![])).to_vec();
        let mut seasons = std::collections::BTreeSet::new();
        for (i, k) in lab.keys.iter().enumerate() {
            let s = lab.slate(k);
            if !k.outer || !k.england || s.f.comp != comp { continue }
            seasons.insert(k.season);
            let r = model.rates[i];
            let g = Grid::of(r[0].exp(), r[1].exp(), model.shapes[&k.season]);
            let (h, a) = (s.score.0 as usize, s.score.1 as usize);
            let sum = |f: &dyn Fn(usize, usize) -> bool| (0..N).flat_map(|h| (0..N).map(move |a| (h, a))).filter(|x| f(x.0, x.1)).map(|x| g.at(x.0, x.1)).sum::<f64>();
            let tests: [&dyn Fn(usize, usize) -> bool; 9] = [&|h, a| h > a, &|h, a| h == a, &|h, a| h < a, &|h, a| h + a > 1, &|h, a| h + a > 2, &|h, a| h + a > 3, &|h, a| h > 0 && a > 0, &|_, a| a == 0, &|h, _| h == 0];
            for (l, t) in lists.iter_mut().zip(tests) { l.1.push((sum(t), t(h, a), k.group)) }
            for x in 0..6 { for y in 0..6 { lists[9].1.push((g.at(x, y), (x, y) == (h, a), k.group)) } }
        }
        println!("## {name}, seasons {:?}", seasons);
        for (n, v) in &lists { table(n, v) }
    }
}

/// Minutes a man on at the final whistle is given on top, for added time, by kind; and the weight of the
/// position's average for yellow and red cards, in full matches.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Repair { added: [f64; 4], prior: [f64; 2] }
const NOW: Repair = Repair { added: [0.0; 4], prior: [8.0, 40.0] };

/// Chances of a man who played, given his minutes: his side's forecast goals, shared by record.
fn players(lab: &Lab, model: &Model) {
    let t = Table::read("understat-rosters/understat_roster_1524.csv");
    struct One { id: u32, team: u32, role: u8, came: bool, minutes: f64, end: f64, seen: f64, hit: [f64; 4], chance: [f64; 2], own: f64 }
    // Share of all goals before each minute, seasons before the judged ones: v2 shares goals by it.
    let mut fell = [0.0; 91];
    for s in crate::subs::load(2012).iter().filter(|s| s.season < 2017) { for g in s.goals.iter().filter(|g| g.1) { fell[g.0 as usize] += 1.0 } }
    let all: f64 = fell.iter().sum();
    let clock: Vec<f64> = fell.iter().scan(0.0, |c, x| { *c += x / all; Some(*c) }).collect();
    let mut m: std::collections::BTreeMap<u32, [Vec<One>; 2]> = Default::default();
    let mut usual: HashMap<u32, [u32; 4]> = HashMap::default();
    for r in &t.rows {
        let id: u32 = t.s(r, "match_link").rsplit('/').next().unwrap().parse().unwrap();
        let n = |k: &str| t.n(r, k).unwrap_or(0.0);
        let p = t.s(r, "position");
        let role = if p == "GK" { 0 } else if p.starts_with("AM") || p.starts_with("FW") { 3 } else if p.starts_with('D') && !p.starts_with("DM") { 1 } else if p == "Sub" { 9 } else { 2 };
        if role < 9 { usual.entry(n("player_id") as u32).or_default()[role as usize] += 1 }
        m.entry(id).or_default()[(t.s(r, "h_a") == "a") as usize].push(One { id: n("player_id") as u32, team: n("team_id") as u32, role, came: p == "Sub", minutes: n("time").min(90.0), seen: { let m = n("time").min(90.0) as usize; 90.0 * if p == "Sub" { 1.0 - clock[90 - m] } else { clock[m] } }, end: (p == "Sub" || n("time") >= 90.0) as u8 as f64, hit: [n("goals"), n("assists"), n("yellow_card"), n("red_card")], chance: [n("xG"), n("xA")], own: n("own_goals") });
    }
    for v in m.values_mut().flatten().flatten().filter(|p| p.role == 9) { v.role = usual.get(&v.id).map_or(2, |u| (0..4).max_by_key(|k| u[*k]).unwrap() as u8) }
    let games: Vec<&[Vec<One>; 2]> = m.values().collect();
    let score = |g: &[Vec<One>; 2]| [0, 1].map(|s: usize| (g[s].iter().map(|p| p.hit[0]).sum::<f64>() + g[1 - s].iter().map(|p| p.own).sum::<f64>()) as u8);
    // Names of clubs by their results: the same 38 scores in the same season are the same club.
    let mut sets: HashMap<(u16, u32), Vec<(bool, u8, u8)>> = HashMap::default();
    for (i, g) in games.iter().enumerate() { let x = score(g); for s in 0..2 { sets.entry((2015 + (i / 380) as u16, g[s][0].team)).or_default().push((s == 0, x[s], x[1 - s])) } }
    let mut real: HashMap<(u16, u16), Vec<(bool, u8, u8)>> = HashMap::default();
    let mut rate: HashMap<(u16, u16, u16), [f64; 2]> = HashMap::default();
    for (i, k) in lab.keys.iter().enumerate() {
        let s = lab.slate(k);
        if !k.england || s.f.comp != PL || k.season < 2015 { continue }
        rate.insert((k.season, s.f.home, s.f.away), model.rates[i].map(f64::exp));
        real.entry((k.season, s.f.home)).or_default().push((true, s.score.0, s.score.1));
        real.entry((k.season, s.f.away)).or_default().push((false, s.score.1, s.score.0));
    }
    real.values_mut().for_each(|v| v.sort());
    let club: HashMap<(u16, u32), u16> = sets.iter_mut().filter_map(|(k, v)| {
        v.sort();
        // A handful of scores differ between the sources, so the closest club, if it is clearly the closest.
        let far = |r: &Vec<(bool, u8, u8)>| { let mut left = r.clone(); v.iter().filter(|x| if let Some(p) = left.iter().position(|y| y == *x) { left.swap_remove(p); false } else { true }).count() };
        let mut o: Vec<(usize, u16)> = real.iter().filter(|r| r.0.0 == k.0).map(|r| (far(r.1), r.0.1)).collect();
        o.sort();
        (o.len() > 1 && o[0].0 <= 3 && o[1].0 > o[0].0 + 3).then(|| (*k, o[0].1))
    }).collect();
    type List = Vec<(f64, bool, u32)>;
    let names = ["scores", "assists", "yellow card", "red card", "scores an own goal", "yellow card, minutes not known", "red card, minutes not known"];
    let run = |f: Repair| -> ([List; 7], [List; 7], [usize; 2]) {
    let mut rec: HashMap<u32, [Record; 2]> = HashMap::default();
    let mut cards: HashMap<u32, [f64; 3]> = HashMap::default();
    let mut base = [[0.0f64; 6]; 4];
    // Minutes and men, by position and by starting or coming on. A man sent off has few minutes because
    // of it, so cards are also judged with the minutes such a man usually plays.
    let mut stay = [[[0.0f64, 1e-9]; 2]; 4];
    let mut both: [[List; 7]; 2] = Default::default();
    let (mut met, mut all) = (0, 0);
    let (mut helped, mut goals) = (0.0, 0.0);
    for (i, g) in games.iter().enumerate() {
        let (y, now) = (2015 + (i / 380) as u16, i as f64);
        let who = [0, 1].map(|s: usize| club.get(&(y, g[s][0].team)).copied());
        if y >= 2017 {
            let lists = &mut both[(y >= 2020) as usize];
            all += 1;
            if let Some(r) = who[0].zip(who[1]).and_then(|(h, a)| rate.get(&(y, h, a))) {
                met += 1;
                for s in 0..2 {
                    let b = |k: usize, role: u8| base[role as usize][k] / base[role as usize][5].max(1.0);
                    for (k, blend, scale) in [(0, SCORING, 0.97), (1, ASSISTING, helped / goals)] {
                        let w: Vec<f64> = g[s].iter().map(|p| (rec.get(&p.id).map_or(b(k, p.role), |r| r[k].rate(now, &blend, b(k, p.role))) + FLOOR) * (p.seen.max(0.5) + f.added[k] * p.end)).collect();
                        let sum: f64 = w.iter().sum();
                        for (p, w) in g[s].iter().zip(&w) { lists[k].push((1.0 - (-r[s] * scale * w / sum).exp(), p.hit[k] > 0.0, i as u32 / 10)) }
                    }
                    for p in &g[s] {
                        let c = cards.get(&p.id).copied().unwrap_or_default();
                        for (k, prior) in [(2, f.prior[0]), (3, f.prior[1])] {
                            let t = (p.minutes.max(1.0) + f.added[k] * p.end) / (90.0 + f.added[k]);
                            let q = (c[k - 2] + prior * b(k, p.role)) / (c[2] + prior);
                            lists[k].push((1.0 - (-q * t).exp(), p.hit[k] > 0.0, i as u32 / 10));
                            let [m, n] = stay[p.role as usize][p.came as usize];
                            lists[k + 3].push((1.0 - (-q * m / n / 90.0).exp(), p.hit[k] > 0.0, i as u32 / 10));
                        }
                        let t = p.minutes.max(1.0) / 90.0;
                        // Own goals are rare: 300 matches of the average man come first, as a position with none yet is not at zero.
                        let every = base.iter().map(|x| x[4]).sum::<f64>() / base.iter().map(|x| x[5]).sum::<f64>().max(1.0);
                        let own = (base[p.role as usize][4] + 300.0 * every) / (base[p.role as usize][5] + 300.0);
                        lists[4].push((1.0 - (-own * t).exp(), p.own > 0.0, i as u32 / 10));
                    }
                }
            }
        }
        for p in g.iter().flatten() {
            let t = p.minutes / 90.0;
            let r = rec.entry(p.id).or_default();
            for (k, b) in [(0, SCORING), (1, ASSISTING)] { r[k].add(now, b.half_life, t, p.hit[k], p.chance[k]) }
            let c = cards.entry(p.id).or_default();
            (c[0], c[1], c[2]) = (c[0] + p.hit[2], c[1] + p.hit[3], c[2] + t);
            let u = &mut base[p.role as usize];
            for k in 0..4 { u[k] += p.hit[k] }
            u[4] += p.own;
            let e = &mut stay[p.role as usize][p.came as usize];
            (e[0], e[1]) = (e[0] + p.minutes, e[1] + 1.0);
            u[5] += t;
            goals += p.hit[0];
            helped += p.hit[1];
        }
    }
        let [a, b] = both;
        (a, b, [met, all])
    };
    let (early, late, met) = run(NOW);
    println!("## Players of the Premier League who played, given their minutes, 2017/18 to 2023/24: {} of {} matches joined", met[0], met[1]);
    for (k, n) in names.iter().enumerate() { table(n, &early[k].iter().chain(&late[k]).copied().collect::<Vec<_>>()) }
    // Repairs: chosen on 2017/18 to 2019/20, judged on 2020/21 to 2023/24.
    let mut grid = vec![];
    for a in [0.0, 1.0, 2.0, 3.0, 4.0, 6.0, 8.0, 12.0, 20.0] { for p in [[4.0, 40.0], [8.0, 100.0], [16.0, 300.0], [32.0, 1000.0], [64.0, 1e6]] { grid.push(Repair { added: [a; 4], prior: p }) } }
    let tried: Vec<([List; 7], [List; 7])> = grid.par_iter().map(|f| { let r = run(*f); (r.0, r.1) }).collect();
    let loss = |x: &(f64, bool, u32)| -(if x.1 { x.0 } else { 1.0 - x.0 }).max(1e-9).ln();
    let sum = |v: &List| v.iter().map(loss).sum::<f64>();
    println!("## Repairs, chosen on 2017/18 to 2019/20, judged on 2020/21 to 2023/24");
    for k in 0..4 {
        // Goals and assists change with the added minutes only; those rows come up once for each prior.
        let best = (0..grid.len()).min_by(|a, b| sum(&tried[*a].0[k]).total_cmp(&sum(&tried[*b].0[k]))).unwrap();
        let v = &tried[best].1[k];
        let (d, se) = crate::lab::grouped(late[k].iter().zip(v).map(|(a, b)| (a.2, loss(b) - loss(a))));
        println!("{}: {} added minutes{} | change in loss per man {d:+.6} [{:+.6}, {:+.6}], {:.1} standard errors", names[k], grid[best].added[k], if k > 1 { format!(", weight of the average {} matches", grid[best].prior[k - 2]) } else { String::new() }, d - 1.96 * se, d + 1.96 * se, d / se);
        table("   before", &late[k]);
        table("   after ", v);
        if k > 1 {
            let v = &tried[best].1[k + 3];
            let (d, se) = crate::lab::grouped(late[k + 3].iter().zip(v).map(|(a, b)| (a.2, loss(b) - loss(a))));
            println!("   minutes not known: change in loss {d:+.6} [{:+.6}, {:+.6}]", d - 1.96 * se, d + 1.96 * se);
            table("   before, minutes not known", &late[k + 3]);
            table("   after, minutes not known", v);
        }
    }
}

/// Final places and points, from four dates of past English seasons.
fn seasons(lab: &Lab, model: &Model, sims: usize, v3: bool, centred: bool) -> Vec<(u8, f64, bool, u32)> {
    let book = lab.book();
    let mut jobs = vec![];
    for (l, land) in lab.lands.iter().enumerate().filter(|x| x.1.england()) {
        for y in 2008..=lab.last { if (land.name == "England") == (y >= 2012) { for s in 0..4 { jobs.push((l, PL, y, s)) } } }
        if land.name == "England" { for y in [2015, 2019, 2020, 2021, 2022, 2023, 2024] { for s in 0..4 { jobs.push((l, CH, y, s)) } } }
    }
    type Out = (u8, usize, Vec<(usize, f64, bool, u32)>, Vec<f64>);
    let runs: Vec<Out> = jobs.into_par_iter().map(|(land, comp, season, stamp)| {
        let d = &lab.lands[land].d;
        let text = STAMPS[stamp].1;
        let today = if let Some(rest) = text.strip_prefix('+') { day(&format!("{}-{rest}", season + 1)) } else { day(&format!("{season}{text}")) }.unwrap();
        let (race, finals) = race_at(d, season, comp, today);
        let list = d.season_slate(season, comp);
        let fixtures: Vec<Fixture> = list.iter().map(|x| x.0).filter(|f| !f.playoff).collect();
        let mut snap = Snapshot::take(model, lab, land, season, &race, &fixtures, values(&book, land, comp, &race.clubs, today));
        if v3 && land == 0 { snap.filters = crate::goal3::filters(d, today, &fixtures, crate::goal3::V3) }
        let mut ours = targets(&race, season, &|f, a| snap.say(f, a));
        if centred { ours.0 = crate::centre::centre(&snap.filters[0], &race, crate::outlook::SPREAD, &ours.0, model.shapes[&season]) }
        let s = Strengths::new(&snap.filters[0], &race, crate::outlook::SPREAD, ours.0, ours.1, ours.2, Goals::new(model.shapes[&season]));
        let n = race.clubs.len();
        let mut line: Vec<(i32, i32, i32, usize)> = (0..n).map(|c| (finals[c], 0, 0, c)).collect();
        for (f, (h, a)) in list.iter().filter(|x| !x.0.playoff) {
            for (c, x, y) in [(f.home, h, a), (f.away, a, h)] { let k = race.clubs.iter().position(|q| *q == c).unwrap(); line[k].1 += *x as i32 - *y as i32; line[k].2 += *x as i32 }
        }
        line.sort_by(|a, b| b.cmp(a));
        let real: HashMap<usize, usize> = line.iter().enumerate().map(|(i, l)| (l.3, i)).collect();
        let engine = Engine::new(race, s);
        let mut r = Rng::new(season as u64 * 100 + stamp as u64 * 10 + comp as u64);
        let marks: [&dyn Fn(usize) -> bool; 4] = if comp == PL { [&|p| p == 0, &|p| p < 4, &|p| p < 7, &|p| p >= 17] } else { [&|p| p == 0, &|p| p < 2, &|p| p < 6, &|p| p >= 21] };
        let mut said = vec![[0.0; 4]; n];
        let mut points = vec![vec![0.0; 140]; n];
        for _ in 0..sims {
            let o = engine.season(&mut r, None);
            for (p, c) in o.order.iter().enumerate() { for k in 0..4 { said[*c as usize][k] += marks[k](p) as u8 as f64 / sims as f64 } }
            for c in 0..n { points[c][o.table[c].points.max(0) as usize] += 1.0 / sims as f64 }
        }
        let group = season as u32 + comp as u32 * 10_000;
        let places = (0..n).flat_map(|c| (0..4).map(move |k| (c, k))).map(|(c, k)| (k, said[c][k], marks[k](real[&c]), group)).collect();
        let pit = (0..n).map(|c| points[c][..finals[c].max(0) as usize].iter().sum::<f64>() + r.f() * points[c][finals[c].max(0) as usize]).collect();
        (comp, stamp, places, pit)
    }).collect();
    for (comp, name, marks) in [(PL, "Premier League", ["title", "top four", "top seven", "relegation"]), (CH, "Championship", ["title", "top two", "top six", "relegation"])] {
        println!("## Season places, {name}, {} seasons, four dates together (a season counts once in the intervals)", runs.iter().filter(|r| r.0 == comp && r.1 == 0).count());
        for (k, m) in marks.iter().enumerate() {
            table(m, &runs.iter().filter(|r| r.0 == comp).flat_map(|r| r.2.iter().filter(|x| x.0 == k).map(|x| (x.1, x.2, x.3))).collect::<Vec<_>>());
        }
        for stamp in 0..4 {
            let v: Vec<f64> = runs.iter().filter(|r| r.0 == comp && r.1 == stamp).flat_map(|r| r.3.iter().copied()).collect();
            let hold = |w: f64| 100.0 * v.iter().filter(|p| **p > 0.5 - w / 2.0 && **p < 0.5 + w / 2.0).count() as f64 / v.len() as f64;
            println!("   final points {}: 50% range holds {:.1}%, 80% {:.1}%, 90% {:.1}% ({} clubs)", STAMPS[stamp].0, hold(0.5), hold(0.8), hold(0.9), v.len());
        }
    }
    runs.into_iter().flat_map(|r| { let c = r.0; r.2.into_iter().map(move |x| (c, x.1, x.2, x.3)) }).collect()
}

/// Candidate 120: season places with the season centred on the match forecasts, against as released.
pub fn centred() {
    let lab = Lab::new();
    let model = crate::goal3::fit(&lab);
    let [a, b] = [false, true].map(|c| seasons(&lab, &model, 10_000, true, c));
    let loss = |x: &(u8, f64, bool, u32)| { let p = x.1.clamp(2e-5, 1.0 - 2e-5); -if x.2 { p } else { 1.0 - p }.ln() };
    for (name, comp) in [("both divisions", None), ("Premier League", Some(PL)), ("Championship", Some(CH))] {
        let v: Vec<(u32, f64)> = a.iter().zip(&b).filter(|x| comp.is_none_or(|c| x.0.0 == c)).map(|(x, y)| (x.3, loss(y) - loss(x))).collect();
        let (d, se) = crate::lab::grouped(v.iter().copied());
        println!("{name}: {} stated chances, log loss a chance {d:+.6} [{:+.6}, {:+.6}]; largest move of one chance {:.4}", v.len(), d - 1.96 * se, d + 1.96 * se, a.iter().zip(&b).map(|(x, y)| (x.1 - y.1).abs()).fold(0.0, f64::max));
    }
}

/// How sure we can be of a stated season chance, beyond the luck of the simulation: past league seasons
/// are drawn again and again, and each time the line from stated to real chances is fitted anew (level
/// and slope in log odds). The lines are kept for the export.
pub fn doubt() {
    let lab = Lab::new();
    let model = crate::goal3::fit(&lab);
    let cases = seasons(&lab, &model, 4000, true, true);
    let mut out = serde_json::Map::new();
    for (comp, name) in [(PL, "Premier League"), (CH, "Championship")] {
        // Chances the 4,000 seasons could not measure say nothing about the line.
        let v: Vec<(f64, bool, u32)> = cases.iter().filter(|c| c.0 == comp && c.1 > 0.0012 && c.1 < 0.9988).map(|c| (c.1, c.2, c.3)).collect();
        let mut by: HashMap<u32, Vec<(f64, f64)>> = HashMap::default();
        for (p, y, g) in &v { by.entry(*g).or_default().push(((p / (1.0 - p)).ln(), *y as u8 as f64)) }
        let mut groups: Vec<(u32, Vec<(f64, f64)>)> = by.into_iter().collect();
        groups.sort_by_key(|g| g.0);
        let line = |list: &[&Vec<(f64, f64)>]| {
            // Two seasons' worth of doubt pulls each line gently towards "as stated".
            let (mut a, mut b) = (0.0, 1.0);
            for _ in 0..40 {
                let (mut g, mut h) = ([-a * 4.0, -(b - 1.0) * 25.0], [4.0, 0.0, 25.0]);
                for (x, y) in list.iter().flat_map(|l| l.iter()) { let q = 1.0 / (1.0 + (-(a + b * x)).exp()); let w = q * (1.0 - q); g[0] += y - q; g[1] += (y - q) * x; h[0] += w; h[1] += w * x; h[2] += w * x * x }
                let det = h[0] * h[2] - h[1] * h[1];
                let s = [(h[2] * g[0] - h[1] * g[1]) / det, (h[0] * g[1] - h[1] * g[0]) / det];
                a += s[0].clamp(-1.0, 1.0); b += s[1].clamp(-0.5, 0.5);
                if s[0].abs() + s[1].abs() < 1e-10 { break }
            }
            [a, b]
        };
        let own = line(&groups.iter().map(|g| &g.1).collect::<Vec<_>>());
        let mut r = Rng::new(77 + comp as u64);
        // Lines around "as stated": the drawn line less the fitted one, so the range stays centred on the stated chance.
        let lines: Vec<[f64; 2]> = (0..400).map(|_| { let l = line(&(0..groups.len()).map(|_| &groups[r.below(groups.len())].1).collect::<Vec<_>>()); [l[0] - own[0], 1.0 + l[1] - own[1]] }).collect();
        println!("{name}: {} stated chances of {} league seasons; fitted level {:+.3}, slope {:.3}", v.len(), groups.len(), own[0], own[1]);
        for p in [0.5, 0.2, 0.05, 0.01, 0.001, 1e-5, 1e-9] { let (lo, hi) = range(&lines, p); println!("   stated {p}: 95% range {lo:.3e} to {hi:.3e}") }
        out.insert(name.into(), serde_json::json!({ "seasons": groups.len(), "chances": v.len(), "level": own[0], "slope": own[1], "lines": lines }));
    }
    std::fs::write(crate::data::root().join(DOUBT), serde_json::to_vec(&out).unwrap()).unwrap();
}
pub const DOUBT: &str = "data/processed/season-doubt.json";
/// 95% range of the real chance behind a stated one, given the lines of `doubt`.
pub fn range(lines: &[[f64; 2]], p: f64) -> (f64, f64) {
    let x = (p / (1.0 - p)).ln();
    let mut v: Vec<f64> = lines.iter().map(|l| { let e = l[0] + l[1] * x; 1.0 / (1.0 + (-e).exp()) }).collect();
    v.sort_by(f64::total_cmp);
    (v[v.len() / 40], v[v.len() - 1 - v.len() / 40])
}

/// Every judged match before the locked seasons with its forecast, for a look from outside: each season
/// is forecast by filters, weights, trees and shape learned on earlier matches only.
pub fn rates() {
    let lab = Lab::new();
    let model = crate::goal3::fit(&lab);
    let mut out = String::from("country,division,season,date,home,away,home_rate,away_rate,rho,width,p_home,p_draw,p_away,p_over_1_5,p_over_2_5,p_over_3_5,p_both_score,home_goals,away_goals,week_group\n");
    let mut n = 0;
    for (i, k) in lab.keys.iter().enumerate().filter(|x| x.1.outer) {
        let q = lab.slate(k);
        let (r, s) = (model.rates[i], model.shapes[&k.season]);
        let g = Grid::of(r[0].exp(), r[1].exp(), s);
        let sum = |f: &dyn Fn(usize, usize) -> bool| (0..N).flat_map(|h| (0..N).map(move |a| (h, a))).filter(|x| f(x.0, x.1)).map(|x| g.at(x.0, x.1)).sum::<f64>();
        let land = &lab.lands[k.land];
        let name = |c: u16| land.d.clubs.name(c).replace(',', " ");
        let comp = match (land.england(), q.f.comp) { (true, PL) => "Premier League", (true, _) => "Championship", _ => "first division" };
        out += &format!("{},{comp},{},{},{},{},{:.6},{:.6},{:.5},{:.5},{:.6},{:.6},{:.6},{:.6},{:.6},{:.6},{:.6},{},{},{}\n", land.name, k.season, crate::util::date_string(q.f.date), name(q.f.home), name(q.f.away),
            r[0].exp(), r[1].exp(), s.rho, s.width, sum(&|h, a| h > a), sum(&|h, a| h == a), sum(&|h, a| h < a), sum(&|h, a| h + a > 1), sum(&|h, a| h + a > 2), sum(&|h, a| h + a > 3), sum(&|h, a| h > 0 && a > 0), q.score.0, q.score.1, k.group);
        n += 1;
    }
    let path = crate::data::root().join("data/processed/round-four/rates.csv");
    std::fs::write(&path, out).unwrap();
    println!("{n} matches, written to {}", path.display());
}

/// The same tables for version 3.
pub fn sheet() {
    let lab = Lab::new();
    let model = crate::goal3::fit(&lab);
    matches(&lab, &model);
    players(&lab, &model);
}
pub fn audit() {
    let lab = Lab::new();
    let model = Model::fit(&lab);
    matches(&lab, &model);
    players(&lab, &model);
    seasons(&lab, &model, 4000, false, false);
}
