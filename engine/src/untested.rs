// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! Fields of the raw files that no earlier test had touched, each as one term on top of the frozen goal model.
//! Candidates 154 to 162; rules in docs/model/candidates.md. Every number is known before the day of the match.
use crate::data::Table;
use crate::facts::Book;
use crate::lab::{Lab, Tried, grouped, p_value};
use crate::layers::{self, Rates};
use crate::util::{HashMap, day};

const NO: f64 = f64::NAN;
pub struct Idea { name: &'static str, k: usize, x: Vec<[Vec<f64>; 2]> }

/// `land_code`: Transfermarkt's code of each land, where line-ups are on file.
pub fn ideas(lab: &Lab, b: &Book, base: &Rates, codes: &HashMap<String, usize>) -> Vec<Idea> {
    let n = lab.keys.len();
    let f = |i: usize| lab.slate(&lab.keys[i]).f;
    let ids: Vec<[Option<u32>; 2]> = (0..n).map(|i| [f(i).home, f(i).away].map(|c| b.club.get(lab.keys[i].land).and_then(|m| m.get(&c)).copied())).collect();
    let over: Vec<[f64; 2]> = (0..n).map(|i| { let s = lab.slate(&lab.keys[i]).score; [s.0 as f64 - base[i][0].exp(), s.1 as f64 - base[i][1].exp()] }).collect();
    let mut order: Vec<usize> = (0..n).collect();
    order.sort_by_key(|i| (f(*i).date, *i));

    // Formations, by club and day.
    let t = Table::read_if("transfermarkt/games.csv", |c, r| codes.contains_key(&r[c["competition_id"]]));
    let mut back3: HashMap<(u32, i32), f64> = HashMap::default();
    for r in &t.rows { for (c, k) in [("home_club_id", "home_club_formation"), ("away_club_id", "away_club_formation")] {
        let (Some(d), Ok(c), s) = (day(t.s(r, "date")), t.s(r, c).parse::<u32>(), t.s(r, k)) else { continue };
        if let Some(q) = s.chars().next().filter(|q| q.is_ascii_digit()) { back3.insert((c, d), (q == '3' || q == '5') as u8 as f64); }
    } }
    // Moves: (day, paid, received), and who left when.
    let t = Table::read("transfermarkt/transfers.csv");
    let ours: std::collections::HashSet<u32> = ids.iter().flatten().flatten().copied().collect();
    let mut money: HashMap<u32, Vec<(i32, f64)>> = HashMap::default();
    let mut left: HashMap<(u32, u32), Vec<i32>> = HashMap::default();
    for r in &t.rows {
        let (Some(d), Ok(p), Ok(a), Ok(z)) = (day(t.s(r, "transfer_date")), t.s(r, "player_id").parse::<u32>(), t.s(r, "from_club_id").parse::<u32>(), t.s(r, "to_club_id").parse::<u32>()) else { continue };
        let fee = t.n(r, "transfer_fee").unwrap_or(0.0) / 1e6;
        if ours.contains(&a) { left.entry((p, a)).or_default().push(d); if fee > 0.0 { money.entry(a).or_default().push((d, -fee)) } }
        if ours.contains(&z) && fee > 0.0 { money.entry(z).or_default().push((d, fee)) }
    }
    // Wind.
    let mut wind: HashMap<(u16, i32), f64> = HashMap::default();
    let t = Table::read("nightly/match-weather.csv");
    for r in &t.rows { if let (Some(c), Some(d), Some(g)) = (lab.lands[0].d.clubs.get(t.s(r, "home")), day(t.s(r, "date_uk")), t.n(r, "gust_kmh")) { wind.insert((c, d), g); } }

    // Corners, fouls, cards: (for, against, fouls, yellows) by club, league averages by land and division.
    let stats: Vec<HashMap<(u16, u16, u16, u8), crate::data::Stats>> = lab.lands.iter().map(|l| l.d.judge_rows().iter().filter_map(|m| Some(((m.f.season, m.f.home, m.f.away, m.f.comp), m.stats?))).collect()).collect();
    let mut lately: HashMap<(usize, u16), Vec<[f64; 4]>> = HashMap::default();
    let mut league: HashMap<(usize, u8), ([f64; 4], f64)> = HashMap::default();
    let mut met: HashMap<(usize, u16, u16), Vec<(i32, f64)>> = HashMap::default();
    // Managers: every match (club, goals for and against over expectation).
    let mut bosses: HashMap<&str, Vec<(u32, f64, f64)>> = HashMap::default();
    let mut shapes: HashMap<u32, Vec<f64>> = HashMap::default();
    let mut games: HashMap<(usize, u16, u16), usize> = HashMap::default();
    let mut x: [Vec<[Vec<f64>; 2]>; 9] = std::array::from_fn(|_| vec![[vec![], vec![]]; n]);
    let mut levels: HashMap<(usize, u16, i32), f64> = HashMap::default();
    let mut clubs: HashMap<(usize, u16), Vec<u16>> = HashMap::default();
    for i in 0..n { let v = clubs.entry((lab.keys[i].land, f(i).season)).or_default(); if ids[i][0].is_some() && !v.contains(&f(i).home) { v.push(f(i).home) } }
    clubs.values_mut().for_each(|v| v.sort_unstable());
    for today in order.chunk_by(|a, b| f(*a).date == f(*b).date) {
        for &i in today {
            let (g, land) = (f(i), lab.keys[i].land);
            let c = [g.home, g.away];
            let rate = |s: usize, k: usize| -> f64 {
                let (Some(v), Some((l, m))) = (lately.get(&(land, c[s])).filter(|v| v.len() >= 5), league.get(&(land, g.comp))) else { return NO };
                let v = &v[v.len().saturating_sub(19)..];
                let usual = l[k] / m;
                ((v.iter().map(|q| q[k]).sum::<f64>() + 5.0 * usual) / (v.len() as f64 + 5.0) / usual).ln()
            };
            let of = |s: usize| ids[i][s];
            let gone = |s: usize| (*games.get(&(land, g.season, c[s])).unwrap_or(&0) as f64 / 38.0).min(1.0);
            let mut level = |season: u16, d: i32| -> f64 { *levels.entry((land, season, d)).or_insert_with(|| clubs.get(&(land, season)).map_or(NO, |v| b.level(land, v, d))) };
            let last = |s: usize| -> Option<(u32, i32)> { let id = of(s)?; Some((id, b.past(id, g.date).iter().rev().find(|q| q.season + 1 == g.season)?.date)) };
            let summer = [0, 1].map(|s| { let Some((id, d)) = last(s) else { return NO }; ((b.squad_value(id, g.date) - level(g.season, g.date)) - (b.squad_value(id, d + 1) - level(g.season - 1, d + 1))) * (1.0 - gone(s)) });
            let paid = [0, 1].map(|s| { let Some(id) = of(s) else { return NO }; let v: f64 = money.get(&id).into_iter().flatten().filter(|m| m.0 <= g.date && m.0 > g.date - 365).map(|m| m.1).sum(); v.signum() * (1.0 + v.abs() / 5.0).ln() });
            let stay = [0, 1].map(|s| {
                let Some((id, d)) = last(s) else { return NO };
                let (mut all, mut here) = (0.0, 0.0);
                for q in b.past(id, g.date).iter().filter(|q| q.season + 1 == g.season).flat_map(|q| &q.squad) { let m = q.minutes as f64; all += m; if !left.get(&(q.player, id)).is_some_and(|v| v.iter().any(|x| *x > d - 200 && *x <= g.date)) { here += m } }
                if all > 0.0 { (here / all) * (1.0 - gone(s)) } else { NO }
            });
            let before = |a: u16, z: u16| -> f64 { met.get(&(land, a, z)).map_or(0.0, |v| { let v: Vec<f64> = v.iter().rev().take(6).filter(|q| q.0 > g.date - 5 * 365).map(|q| q.1).collect(); v.iter().sum::<f64>() / (v.len() as f64 + 4.0) }) };
            let boss = [0, 1].map(|s| {
                let Some(q) = of(s).and_then(|id| Some((id, b.past(id, g.date).last()?))) else { return [NO; 2] };
                let Some(v) = bosses.get(q.1.manager.as_str()).filter(|_| !q.1.manager.is_empty()) else { return [0.0; 2] };
                let (mut r, mut m, mut here) = ([0.0; 2], 0.0, 0.0);
                for w in v { if w.0 == q.0 { here += 1.0 } else { r[0] += w.1; r[1] += w.2; m += 1.0 } }
                r.map(|r| r / (m + 38.0) / (1.0 + here / 10.0))
            });
            let three = [0, 1].map(|s| of(s).and_then(|id| shapes.get(&id)).filter(|v| v.len() >= 3).map_or(NO, |v| { let v = &v[v.len().saturating_sub(5)..]; v.iter().sum::<f64>() / v.len() as f64 }));
            let gust = if land == 0 { [0, 1, -1].iter().find_map(|q| wind.get(&(g.home, g.date + q))).copied().unwrap_or(NO) } else { NO };
            for s in 0..2 {
                let o = 1 - s;
                x[0][i][s] = vec![rate(s, 0), rate(o, 1)];
                x[1][i][s] = vec![rate(s, 2), rate(o, 2), rate(s, 3), rate(o, 3)];
                x[2][i][s] = vec![summer[s], summer[o]];
                x[3][i][s] = vec![paid[s], paid[o]];
                x[4][i][s] = vec![stay[s], stay[o]];
                x[5][i][s] = vec![before(c[s], c[o]), before(c[o], c[s])];
                x[6][i][s] = vec![boss[s][0], boss[s][1], boss[o][0], boss[o][1]];
                x[7][i][s] = vec![three[s], three[o], three[s] * three[o]];
                x[8][i][s] = vec![gust, if gust.is_nan() { NO } else { (gust > 60.0) as u8 as f64 }];
            }
        }
        // Only now does the day itself count.
        for &i in today {
            let (g, land) = (f(i), lab.keys[i].land);
            let c = [g.home, g.away];
            if let Some(q) = stats[land].get(&(g.season, g.home, g.away, g.comp)) {
                let l = league.entry((land, g.comp)).or_insert(([0.0; 4], 0.0));
                for s in 0..2 {
                    let row = [q.corners[s], q.corners[1 - s], q.fouls[s], q.yellows[s]].map(|x| x as f64);
                    if row.iter().any(|x| !x.is_finite()) { continue }
                    lately.entry((land, c[s])).or_default().push(row);
                    // An old season should not set today's average.
                    for k in 0..4 { l.0[k] = 0.999 * l.0[k] + row[k] }
                    l.1 = 0.999 * l.1 + 1.0;
                }
            }
            for s in 0..2 {
                met.entry((land, c[s], c[1 - s])).or_default().push((g.date, over[i][s]));
                *games.entry((land, g.season, c[s])).or_default() += 1;
                let Some(id) = ids[i][s] else { continue };
                if let Some(q) = b.sheets.get(&id).and_then(|v| v.iter().find(|q| (q.date - g.date).abs() <= 1)) { bosses.entry(q.manager.as_str()).or_default().push((id, over[i][s], over[i][1 - s])) }
                if let Some(q) = [0, 1, -1].iter().find_map(|d| back3.get(&(id, g.date + d))) { shapes.entry(id).or_default().push(*q) }
            }
        }
    }
    let names = [("154 corners", 2), ("155 fouls and yellow cards", 4), ("156 value over the summer", 2), ("157 money paid and received", 2), ("158 who stayed", 2), ("159 earlier meetings", 2), ("160 the manager's own record", 4), ("161 back three", 3), ("162 gusts", 2)];
    names.into_iter().zip(x).map(|((name, k), x)| Idea { name, k, x }).collect()
}

pub fn audit() {
    const BAR: f64 = 0.05 / 162.0;
    let p = crate::unseen::Places::new(None);
    let (k5, k14) = p.kits();
    let ((r5, m5), (r9, m9)) = (k5.model(), k14.model());
    let mut codes: HashMap<String, usize> = crate::facts::CODES.iter().enumerate().filter_map(|(i, c)| Some((c.as_ref()?.to_string(), i))).collect();
    for (l, n) in p.at.iter().zip(crate::elsewhere::NINE) { codes.insert(n.0.to_string(), *l); }
    let (old, new) = (ideas(&p.known, &p.book, &r5, &codes), ideas(&p.wide, &p.book, &r9, &codes));
    let whole = |lab: &Lab, r: &Rates, m: &crate::model::Model| -> Tried { layers::released(lab, r, &m.shapes) };
    let (base5, base9) = (whole(&p.known, &r5, &m5), whole(&p.wide, &r9, &m9));
    let mut lab = Lab::new();
    println!("bar {BAR:.5}");
    Lab::head();
    let n5 = p.known.keys.len();
    for (a, z) in old.iter().zip(&new) {
        let (r, lines) = layers::regress(&p.known, &r5, a.k, &|i, s| a.x[i][s].clone(), 20.0, 1.0);
        let t = whole(&p.known, &r, &m5);
        lab.row(a.name, "frozen model", &base5, &t);
        let show = |lab: &Lab, x: &Idea, a: &Tried, b: &Tried, on: &dyn Fn(usize) -> bool| {
            let v: Vec<usize> = (0..lab.keys.len()).filter(|i| on(*i) && x.x[*i].iter().flatten().any(|q| q.is_finite() && *q != 0.0)).collect();
            let (g, se) = grouped(v.iter().map(|i| (lab.keys[*i].group, b.j[*i].exact_loss() - a.j[*i].exact_loss())));
            format!("{} matches, {g:+.5} [{:+.5}, {:+.5}], p {:.1e}", v.len(), g - 1.96 * se, g + 1.96 * se, p_value(g / se))
        };
        println!("    where it speaks: {}; one usual step on goals {}", show(&p.known, a, &base5, &t, &|i| p.known.keys[i].outer), lines.last().unwrap().b[1..].iter().map(|b| format!("{:+.1}%", 100.0 * (b.exp() - 1.0))).collect::<Vec<_>>().join(", "));
        // The same weights, learned on the known leagues before each season, on the nine.
        let by: HashMap<u16, &layers::Line> = lines.iter().map(|l| (l.season, l)).collect();
        let last = lines.iter().max_by_key(|l| l.season).unwrap();
        let moved: Rates = (0..p.wide.keys.len()).map(|i| { let l = by.get(&p.wide.keys[i].season).copied().unwrap_or(last); [0, 1].map(|s| r9[i][s] + l.add(&z.x[i][s])) }).collect();
        println!("    nine unseen leagues: {}", show(&p.wide, z, &base9, &whole(&p.wide, &moved, &m9), &|i| i >= n5 && p.wide.keys[i].season >= 2014));
    }
}

/// Candidate 163: the level of 103 as it was frozen, on the nine leagues; and how much of a division's gap lasts.
pub fn level() {
    use crate::goal3::{self, What};
    let p = crate::unseen::Places::new(None);
    let (k5, k14) = p.kits();
    let ((r5, m5), (r9, m9)) = (k5.model(), k14.model());
    let n5 = p.known.keys.len();
    for (place, lab, r, m, on) in [("known leagues", &p.known, &r5, &m5, &(|i: usize| p.known.keys[i].outer) as &(dyn Fn(usize) -> bool + Sync)), ("nine unseen leagues", &p.wide, &r9, &m9, &|i: usize| i >= n5 && p.wide.keys[i].season >= 2014)] {
        let (now, var) = goal3::with(r, &goal3::paced(lab, r), What::Goals);
        let shape = |i: usize| m.shapes[&lab.keys[i].season];
        let a = goal3::judged(lab, &goal3::grids(lab, &|i| crate::score::Grid::of(r[i][0].exp(), r[i][1].exp(), shape(i))));
        let b = goal3::judged(lab, &goal3::grids(lab, &|i| goal3::cast(now[i], var[i], 0.0, shape(i))));
        let gap = |f: fn(&crate::metrics::Judged) -> f64, on: &dyn Fn(usize) -> bool| { let (d, se) = grouped((0..lab.keys.len()).filter(|i| on(*i)).map(|i| (lab.keys[i].group, f(&b.j[i]) - f(&a.j[i])))); format!("{d:+.5} [{:+.5}, {:+.5}], p {:.1e}", d - 1.96 * se, d + 1.96 * se, p_value(d / se)) };
        println!("163, {place}: exact score {}; win, draw, loss {}", gap(crate::metrics::Judged::exact_loss, &|i| on(i)), gap(crate::metrics::Judged::log_loss, &|i| on(i)));
        // Gaps to 26 December and after it, a division's season at a time.
        let mut by: HashMap<(usize, u8, u16), [[f64; 2]; 2]> = HashMap::default();
        for i in (0..lab.keys.len()).filter(|i| on(*i)) {
            let s = lab.slate(&lab.keys[i]);
            let cut = day(&format!("{}-12-26", s.f.season)).unwrap();
            let e = &mut by.entry((lab.keys[i].land, s.f.comp, s.f.season)).or_default()[(s.f.date >= cut) as usize];
            e[0] += s.score.0 as f64 + s.score.1 as f64 - r[i][0].exp() - r[i][1].exp();
            e[1] += 1.0;
        }
        let v: Vec<(f64, f64, f64)> = by.values().filter(|e| e[0][1] >= 60.0 && e[1][1] >= 60.0).map(|e| (e[0][0] / e[0][1], e[1][0] / e[1][1], e[1][1])).collect();
        let (xx, xy): (f64, f64) = (v.iter().map(|x| x.0 * x.0).sum(), v.iter().map(|x| x.0 * x.1).sum());
        let b = xy / xx;
        let se = (v.iter().map(|x| (x.0 * (x.1 - b * x.0)).powi(2)).sum::<f64>()).sqrt() / xx;
        let high: Vec<&(f64, f64, f64)> = v.iter().filter(|x| x.0 >= 0.15).collect();
        println!("   {} divisions' seasons; of a gap up to 26 December {:.2} [{:.2}, {:.2}] is left after it; {} ran 0.15 or more too high (on average {:+.3}), and afterwards {:+.3} a match", v.len(), b, b - 1.96 * se, b + 1.96 * se, high.len(), crate::util::mean(&high.iter().map(|x| x.0).collect::<Vec<_>>()), crate::util::mean(&high.iter().map(|x| x.1).collect::<Vec<_>>()));
    }
}

/// Candidates 164 to 166: shots, key passes and the chances a man had a part in, mixed into his chances.
pub fn men() {
    use crate::history::ChanceRow;
    let rows = crate::history::chance_rows();
    let mixed = |which: usize, w: f64| -> Vec<(u16, usize, Vec<ChanceRow>)> {
        // What one of them is usually worth, by position, from the matches before.
        let mut usual = [[0.0f64, 1e-9]; 4];
        rows.iter().map(|(season, order, side)| {
            let of = |p: &ChanceRow| if which == 0 { p.xg } else { p.xa };
            let v = side.iter().map(|p| {
                let u = usual[p.role as usize];
                let c = (1.0 - w) * of(p) + w * p.more[which] * u[0] / u[1];
                if which == 0 { ChanceRow { xg: c, ..p.clone() } } else { ChanceRow { xa: c, ..p.clone() } }
            }).collect();
            for p in side { let u = &mut usual[p.role as usize]; u[0] += of(p); u[1] += p.more[which] }
            (*season, *order, v)
        }).collect()
    };
    for (which, name) in ["164 shots, who scores", "165 key passes, who sets up", "166 chances he had a part in, who sets up"].into_iter().enumerate() {
        let b = if which == 0 { crate::shares::SCORING } else { crate::shares::ASSISTING };
        let loss = |w: f64, s: std::ops::RangeInclusive<u16>| crate::shares::name_the_man(&mixed(which, w), which > 0, Some(b), s);
        let mean = |v: &[crate::metrics::Judged]| v.iter().map(|x| x.log_loss()).sum::<f64>() / v.len() as f64;
        let tried: Vec<(f64, f64)> = [0.0, 0.15, 0.3, 0.5, 0.75].iter().map(|w| (*w, mean(&loss(*w, 2016..=2019)))).collect();
        let best = tried.iter().min_by(|a, b| a.1.total_cmp(&b.1)).unwrap().0;
        println!("{name}: choosing seasons {}", tried.iter().map(|(w, l)| format!("{w}: {l:.5}")).collect::<Vec<_>>().join(", "));
        let (a, z) = (loss(0.0, 2020..=2023), loss(best, 2020..=2023));
        let (d, se) = grouped(a.iter().zip(&z).map(|(x, y)| (x.block, y.log_loss() - x.log_loss())));
        println!("   weight {best}, judged 2020/21 to 2023/24 on {} goals: {d:+.5} [{:+.5}, {:+.5}], p {:.1e}", a.len(), d - 1.96 * se, d + 1.96 * se, if se > 0.0 { p_value(d / se) } else { 1.0 });
    }
}
