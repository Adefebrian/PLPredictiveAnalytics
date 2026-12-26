// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! Does the set-piece and card layer beat a plain average? Every line is learned on
//! seasons before the one it judges. The Premier League 2025/26 is left out.
use crate::backtest::{Said, Slate};
use crate::craft::*;
use crate::data::{Dataset, PL, Table};
use crate::events::Game;
use crate::facts::Book;
use crate::glm::{self, Link};
use crate::lab::grouped;
use crate::matchstats::log_nb;
use crate::util::{HashMap, Rng, day, mean};
use rayon::prelude::*;

const JUDGED: std::ops::RangeInclusive<u16> = 2016..=2024;

/// Prints each version's loss against the first: groups are matches.
fn table(name: &str, versions: &[&str], rows: &[(u32, Vec<f64>)]) {
    let n = rows.len() as f64;
    println!("{name} (n {})", rows.len());
    for (k, v) in versions.iter().enumerate() {
        let l = rows.iter().map(|r| r.1[k]).sum::<f64>() / n;
        let line = |j: usize| { let (d, se) = grouped(rows.iter().map(|r| (r.0, r.1[k] - r.1[j]))); format!("{d:+.4} [{:+.4}, {:+.4}]", d - 1.96 * se, d + 1.96 * se) };
        println!("   {v:<34} loss {l:.4}{}{}", if k > 0 { format!("  v average {}", line(0)) } else { String::new() }, if k > 1 { format!("  v line above {}", line(k - 1)) } else { String::new() });
    }
}

fn goal_traits(people: &People, hits: &[Hit]) {
    for (name, f) in [("Goal scored with the head (penalties and direct free kicks left out)", headed as Test), ("Goal straight from a corner or free kick delivery", set_piece)] {
        let all = traits(hits, people, f);
        let kinds = [(false, false), (true, false), (false, true), (true, true)];
        let rows: Vec<(u32, Vec<f64>)> = JUDGED.collect::<Vec<_>>().par_iter().flat_map_iter(|y| {
            let past: Vec<&Trait> = all.iter().filter(|t| t.season < *y).collect();
            let flat = past.iter().filter(|t| t.y).count() as f64 / past.len() as f64;
            let m = kinds.map(|(o, h)| Tilt::fit(&past, o, h));
            all.iter().filter(|t| t.season == *y).map(|t| {
                let mut v = vec![-if t.y { flat } else { 1.0 - flat }.ln()];
                v.extend(kinds.iter().zip(&m).map(|((o, h), m)| m.loss(t, *o, *h)));
                (t.game, v)
            }).collect::<Vec<_>>()
        }).collect();
        table(name, &["league average", "position", "position, own record", "position, height", "position, own record and height"], &rows);
        let last = Tilt::fit(&all.iter().collect::<Vec<_>>(), true, true);
        println!("   learned on everything: his own record counts from {} goals, weights {:.2?}", last.weight, last.beta);
    }
}

fn takers(name: &str, versions: &[&str], cases: &[Pick<3>], base: usize, sets: &[[bool; 3]]) {
    let rows: Vec<(u32, Vec<f64>)> = JUDGED.flat_map(|y| {
        let past: Vec<&Pick<3>> = cases.iter().filter(|c| c.season < y).collect();
        let b: Vec<[f64; 3]> = sets.iter().map(|on| choose(&past, *on, 1.0)).collect();
        cases.iter().filter(move |c| c.season == y).map(move |c| {
            let mut v = vec![(c.x.len() as f64).ln()];
            v.extend(b.iter().map(|b| -odds(&c.x, b)[c.hit].ln()));
            (c.game, v)
        }).collect::<Vec<_>>()
    }).collect();
    let _ = base;
    table(name, versions, &rows);
    let b = choose(&cases.iter().collect::<Vec<_>>(), sets[sets.len() - 1], 1.0);
    println!("   learned on everything: {b:.2?}");
}

fn set_piece_takers(w: &[Game], b: &[Game]) {
    for (name, what) in [("Who takes the corner", Taken::Corner), ("Who strikes the direct free kick", Taken::Direct), ("Who assists from a corner or free kick", Taken::Helped)] {
        let (x, y) = (set_pieces(b, what), set_pieces(w, what));
        // The last feature is the position's crossing rate: the plain average by position.
        let sets = [[false, false, true], [true, false, false], [true, true, false]];
        let rows: Vec<(u32, Vec<f64>)> = [(&x, &y, 0), (&y, &x, 1000)].into_iter().flat_map(|(train, test, add)| {
            let b: Vec<[f64; 3]> = sets.iter().map(|on| choose(&train.iter().collect::<Vec<_>>(), *on, 1.0)).collect();
            test.iter().map(move |c| {
                let mut v = vec![(c.x.len() as f64).ln()];
                v.extend(b.iter().map(|b| -odds(&c.x, b)[c.hit].ln()));
                (c.game + add, v)
            }).collect::<Vec<_>>()
        }).collect();
        table(&format!("{name}: second half-season from the first, each season learned on the other"), &["anyone on the pitch", "position", "his crosses so far", "his crosses and shots so far"], &rows);
        let all: Vec<&Pick<3>> = x.iter().chain(&y).collect();
        println!("   learned on both: {:.2?}", choose(&all, sets[2], 1.0));
    }
}

/// Shots: headed or not, and struck from distance, by position and by the man himself.
fn shot_traits(people: &People, shots: &[Shot]) {
    let mut own: HashMap<(u32, u16), [f64; 3]> = HashMap::default();
    for s in shots.iter().filter(|s| s.player > 0 && (s.way as usize) < DIRECT) {
        let e = own.entry((s.player, s.season)).or_default();
        e[0] += (s.contact == HEAD) as u8 as f64;
        e[1] += s.far as u8 as f64;
        e[2] += 1.0;
    }
    for (name, k, f) in [("Open-play or delivered shot taken with the head", 0, (|s: &Shot| s.contact == HEAD) as fn(&Shot) -> bool), ("Open-play or delivered shot from outside the area", 1, |s| s.far)] {
        let rows: Vec<(u32, Vec<f64>)> = (2016..=2020u16).flat_map(|y| {
            let past: Vec<&Shot> = shots.iter().filter(|s| s.season < y && s.player > 0 && (s.way as usize) < DIRECT).collect();
            let flat = past.iter().filter(|s| f(s)).count() as f64 / past.len() as f64;
            let mut n = [[0.5, 1.0]; GROUPS];
            for s in &past { let g = people.group(s.player); n[g][0] += f(s) as u8 as f64; n[g][1] += 1.0 }
            let own = &own;
            shots.iter().filter(move |s| s.season == y && s.player > 0 && (s.way as usize) < DIRECT).map(move |s| {
                let g = people.group(s.player);
                let p = n[g][0] / n[g][1];
                let blend = |from: u16, to: u16| { let e = (from..=to).filter_map(|t| own.get(&(s.player, t))).fold([0.0; 2], |a, x| [a[0] + x[k], a[1] + x[2]]); (e[0] + 25.0 * p) / (e[1] + 25.0) };
                let l = |p: f64| -if f(s) { p } else { 1.0 - p }.ln();
                // The file ends in 2021, so today's players are judged from a record at least five years old.
                (s.game, vec![l(flat), l(p), l(blend(2014, y - 5)), l(blend(2014, y - 1))])
            }).collect::<Vec<_>>()
        }).filter(|r| r.1.iter().all(|x| x.is_finite())).collect();
        table(name, &["league average", "position", "own record, five years old", "own record to last season"], &rows);
        let recent: Vec<_> = shots.iter().filter(|s| (2019..=2020).contains(&s.season) && own.contains_key(&(s.player, s.season - 5))).count().to_string().chars().collect();
        println!("   shots in 2019/20 and 2020/21 by men with a five-year-old record: {}", recent.iter().collect::<String>());
    }
}

/// Volleys, bicycle kicks and the rest: a position's share against everybody's, one season cut in two.
fn techniques(b: &[Game]) {
    let v: Vec<(usize, u8, bool, u8)> = b.iter().enumerate().flat_map(|(i, g)| g.acts.iter().filter(|a| a.kind == crate::events::Kind::Shot && a.who != crate::events::NOBODY && a.mark == 0).map(move |a| (i, g.men[a.who as usize].role, a.header, a.tech))).collect();
    let mut rows = vec![];
    for half in 0..2 {
        let train: Vec<_> = v.iter().filter(|x| x.0 % 2 != half).collect();
        let share = |f: &dyn Fn(&(usize, u8, bool, u8)) -> bool, t: u8, pull: f64, p: f64| { let n = train.iter().filter(|x| f(x)).count() as f64; (train.iter().filter(|x| f(x) && x.3 == t).count() as f64 + pull * p) / (n + pull) };
        for x in v.iter().filter(|x| x.0 % 2 == half) {
            let all = share(&|_| true, x.3, 7.0, 1.0 / 7.0);
            let part = share(&|y| y.2 == x.2, x.3, 7.0, all);
            let role = share(&|y| y.2 == x.2 && y.1 == x.1, x.3, 50.0, part);
            rows.push((x.0 as u32, vec![-all.ln(), -part.ln(), -role.ln()]));
        }
    }
    table("How a shot is struck, 2015/16, odd and even matches swapped", &["league average", "head or foot", "head or foot, position"], &rows);
}

/// Penalties: scored per side and match against the side's expected goals.
fn penalties_given(d: &Dataset, book: &Book, s: &[Slate], said: &[Said], hits: &[Hit]) {
    let mut n: HashMap<(u32, i32), f64> = HashMap::default();
    for h in hits.iter().filter(|h| h.way as usize == PENALTY) { *n.entry((h.club, h.date)).or_default() += 1.0 }
    let _ = d;
    let v: Vec<(u16, u32, u16, f64, f64)> = s.iter().zip(said).filter(|(x, _)| x.f.comp == PL && (2013..=2024).contains(&x.f.season)).flat_map(|(x, y)| [(x.f.home, y.rates[0]), (x.f.away, y.rates[1])].map(|(c, r)| (x.f.season, x.f.date as u32 * 100 + x.f.home as u32 % 100, c, r, book.club[0].get(&c).and_then(|t| n.get(&(*t, x.f.date))).copied().unwrap_or(0.0)))).collect();
    let fit = |v: &[&(u16, u32, u16, f64, f64)]| { let x: Vec<f64> = v.iter().flat_map(|r| [1.0, r.3]).collect(); let y: Vec<f64> = v.iter().map(|r| r.4).collect(); glm::fit(Link::Log, &x, 2, &y, &vec![0.0; y.len()], &vec![1.0; y.len()], 0.0) };
    let mut rows = vec![];
    for y in JUDGED {
        let past: Vec<_> = v.iter().filter(|r| r.0 < y && r.0 + 6 > y).collect();
        let flat = past.iter().map(|r| r.4).sum::<f64>() / past.len() as f64;
        let per_goal = past.iter().map(|r| r.4).sum::<f64>() / past.iter().map(|r| r.3.exp()).sum::<f64>();
        let b = fit(&past);
        let mut club: HashMap<u16, (f64, f64)> = HashMap::default();
        for r in &past { let e = club.entry(r.2).or_default(); e.0 += r.4; e.1 += (b[0] + b[1] * r.3).exp() }
        for r in v.iter().filter(|r| r.0 == y) {
            let l = |m: f64| m - r.4 * m.ln();
            let m = (b[0] + b[1] * r.3).exp();
            let c = club.get(&r.2).copied().unwrap_or_default();
            rows.push((r.1, vec![l(flat), l(per_goal * r.3.exp()), l(m), l(m * (c.0 + 15.0) / (c.1 + 15.0))]));
        }
    }
    table("Penalties scored by a side in a match", &["league average", "same share of every side's goals", "curve on expected goals", "curve and the club's own record"], &rows);
    let b = fit(&v.iter().collect::<Vec<_>>());
    println!("   learned on everything: log penalties = {:.3} + {:.3} x log expected goals", b[0], b[1]);
}

/// Yellow cards per appearance, and how a sending-off comes about.
fn cards(book: &Book) {
    let g = Table::read_if("transfermarkt/games.csv", |c, r| &r[c["competition_id"]] == "GB1");
    let mut meet: HashMap<(u32, i32), (u32, String)> = HashMap::default();
    for r in &g.rows {
        let id = |k: &str| g.s(r, k).parse::<u32>().unwrap_or(0);
        let date = day(g.s(r, "date")).unwrap();
        for (a, b) in [("home_club_id", "away_club_id"), ("away_club_id", "home_club_id")] { meet.insert((id(a), date), (id(b), g.s(r, "referee").to_string())); }
    }
    let people = People::load();
    struct Row { season: u16, game: u32, y: f64, time: f64, group: usize, own: (f64, f64), opp: (f64, f64), whistle: (f64, f64) }
    let mut list: Vec<(&u32, &crate::facts::Sheet)> = book.club[0].values().flat_map(|c| book.sheets[c].iter().map(move |s| (c, s))).filter(|(c, s)| s.season <= 2024 && meet.contains_key(&(**c, s.date))).collect();
    list.sort_by_key(|x| (x.1.date, *x.0));
    // Running totals of cards and of cards expected from the position alone.
    let mut usual = [[1.0, 6.0]; GROUPS];
    let (mut own, mut opp, mut whistle): (HashMap<u32, (f64, f64)>, HashMap<u32, (f64, f64)>, HashMap<&str, (f64, f64)>) = Default::default();
    let mut rows = vec![];
    for day in list.chunk_by(|a, b| a.1.date == b.1.date) {
        let mut add = vec![];
        for (c, s) in day {
            let (o, r) = &meet[&(**c, s.date)];
            for q in s.squad.iter().filter(|q| q.minutes > 0.0) {
                let (g, t) = (people.group(q.player), q.minutes as f64 / 90.0);
                let e = usual[g][0] / usual[g][1] * t;
                let y = (q.yellow > 0) as u8 as f64;
                rows.push(Row { season: s.season, game: s.date as u32 * 100 + (o + *c) % 100, y, time: t, group: g, own: own.get(&q.player).copied().unwrap_or_default(), opp: opp.get(o).copied().unwrap_or_default(), whistle: whistle.get(r.as_str()).copied().unwrap_or_default() });
                add.push((q.player, *o, r.as_str(), g, t, y, e));
            }
        }
        for (p, o, r, g, t, y, e) in add {
            usual[g][0] += y;
            usual[g][1] += t;
            // Old seasons fade: one part in a hundred per match of the club or referee.
            let fade = |v: &mut (f64, f64), f: f64| { v.0 = v.0 * f + y; v.1 = v.1 * f + e };
            fade(own.entry(p).or_default(), 0.99);
            fade(opp.entry(o).or_default(), 0.998);
            fade(whistle.entry(r).or_default(), 0.999);
        }
    }
    let x = |r: &Row, k: usize| -> [f64; 5] {
        let dev = |v: (f64, f64), w: f64| ((v.0 + w) / (v.1 + w)).ln();
        [1.0, if k > 1 { dev(r.own, 4.0) } else { 0.0 }, if k > 2 { dev(r.opp, 20.0) } else { 0.0 }, if k > 3 { dev(r.whistle, 20.0) } else { 0.0 }, 0.0]
    };
    let mut out = vec![];
    for y in JUDGED {
        let past: Vec<&Row> = rows.iter().filter(|r| r.season < y && r.season + 4 >= y).collect();
        let mut n = [[1.0, 6.0]; GROUPS];
        for r in &past { n[r.group][0] += r.y; n[r.group][1] += r.time }
        let flat = past.iter().map(|r| r.y).sum::<f64>() / past.iter().map(|r| r.time).sum::<f64>();
        let base: Vec<f64> = past.iter().map(|r| (n[r.group][0] / n[r.group][1] * r.time).ln()).collect();
        let yy: Vec<f64> = past.iter().map(|r| r.y).collect();
        let b: Vec<Vec<f64>> = (1..5).map(|k| glm::fit(Link::Log, &past.iter().flat_map(|r| x(r, k)).collect::<Vec<_>>(), 5, &yy, &base, &vec![1.0; yy.len()], 1.0)).collect();
        for r in rows.iter().filter(|r| r.season == y) {
            let l = |m: f64| if r.y > 0.0 { -(-(-m).exp_m1()).ln() } else { m };
            let mut v = vec![l(flat * r.time)];
            v.extend(b.iter().enumerate().map(|(k, b)| l(n[r.group][0] / n[r.group][1] * r.time * x(r, k + 1).iter().zip(b).map(|(a, b)| a * b).sum::<f64>().exp())));
            out.push((r.game, v));
        }
        if y == 2024 { println!("   weights for 2024/25: own {:.2}, opponent {:.2}, referee {:.2}", b[3][1], b[3][2], b[3][3]) }
    }
    table("A player is booked (minutes known)", &["league average", "position", "and his own record", "and the opponent's", "and the referee's"], &out);

    // Sent off: second yellow or straight red, all five leagues.
    let mut own: HashMap<u32, (f64, f64)> = HashMap::default();
    let mut list: Vec<&crate::facts::Sheet> = book.sheets.values().flatten().collect();
    list.sort_by_key(|s| s.date);
    let mut reds = vec![];
    for s in list {
        for q in s.squad.iter().filter(|q| q.minutes > 0.0) {
            let e = own.entry(q.player).or_default();
            if q.yellow > 1 || q.red > 0 {
                reds.push((s.season, s.date as u32, people.group(q.player), *e, q.yellow > 1));
            }
            e.0 += (q.yellow > 0) as u8 as f64;
            e.1 += q.minutes as f64 / 90.0;
        }
    }
    let row = |r: &(u16, u32, usize, (f64, f64), bool), k: usize| -> [f64; 4] { [1.0, (r.2 == 0) as u8 as f64, matches!(r.2, 4 | 5) as u8 as f64, if k > 1 { ((r.3.0 + 2.0) / (r.3.1 + 10.0) / 0.2).ln() } else { 0.0 }] };
    let fit = |v: &[&(u16, u32, usize, (f64, f64), bool)], k: usize| { let y: Vec<f64> = v.iter().map(|r| r.4 as u8 as f64).collect(); glm::fit(Link::Logit, &v.iter().flat_map(|r| row(r, k)).collect::<Vec<_>>(), 4, &y, &vec![0.0; y.len()], &vec![1.0; y.len()], 1.0) };
    let mut out = vec![];
    for y in JUDGED {
        let past: Vec<_> = reds.iter().filter(|r| r.0 < y).collect();
        let flat = past.iter().filter(|r| r.4).count() as f64 / past.len() as f64;
        let b = [fit(&past, 1), fit(&past, 2)];
        for r in reds.iter().filter(|r| r.0 == y) {
            let l = |p: f64| -if r.4 { p } else { 1.0 - p }.ln();
            out.push((r.1, vec![l(flat), l(sigmoid(row(r, 1).iter().zip(&b[0]).map(|(a, b)| a * b).sum())), l(sigmoid(row(r, 2).iter().zip(&b[1]).map(|(a, b)| a * b).sum()))]));
        }
    }
    table("A sending-off is a second yellow", &["league average", "position", "and his bookings per 90"], &out);
    println!("   learned on everything: {:.2?}, second yellows {:.3} of {}", fit(&reds.iter().collect::<Vec<_>>(), 2), reds.iter().filter(|r| r.4).count() as f64 / reds.len() as f64, reds.len());
}

/// Yellow cards of a side: does knowing the referee or the opponent help before kick-off?
fn side_cards(d: &Dataset, s: &[Slate], said: &[Said]) {
    let m = crate::inplay::moments(d);
    let all = crate::matchstats::rows(d, s, said, &m);
    let mut names: HashMap<(u16, u16, u16), String> = HashMap::default();
    for y in 2010..=2024u16 {
        let t = Table::read(&format!("football-datasets/season-{:02}{:02}.csv", y % 100, (y + 1) % 100));
        for r in &t.rows {
            if let (Some(h), Some(a)) = (d.clubs.get(t.s(r, "HomeTeam")), d.clubs.get(t.s(r, "AwayTeam"))) { names.insert((y, h, a), t.s(r, "Referee").trim().to_string()); }
        }
    }
    let (mut whistle, mut opp): (HashMap<&str, (f64, f64)>, HashMap<u16, (f64, f64)>) = Default::default();
    let mut club: HashMap<(u16, u16), (f64, f64, f64)> = HashMap::default();
    let mut out = vec![];
    for y in 2012..=2024u16 {
        let c = crate::matchstats::learn(&all, y.max(2011));
        let now: Vec<&crate::matchstats::Row> = all.iter().filter(|r| r.season == y).collect();
        let past: Vec<f64> = all.iter().filter(|r| r.season < y && r.season + 5 >= y).map(|r| r.y[4]).collect();
        for pair in now.chunks(2) {
            let Some(name) = names.get(&(y, pair[0].club, pair[1].club)) else { continue };
            for (i, r) in pair.iter().enumerate() {
                // Before kick-off the course of the match is unknown: the usual course stands in for it.
                let mu = c.mean(4, r.rate[0], r.rate[1], r.home, &Default::default());
                let known = c.mean(4, r.rate[0], r.rate[1], r.home, &r.script);
                let dev = |v: Option<&(f64, f64)>, w: f64| v.map_or(1.0, |v| (v.0 + w) / (v.1 + w));
                let (o, w) = (dev(opp.get(&pair[1 - i].club), 60.0), dev(whistle.get(name.as_str()), 60.0));
                if y >= 2016 {
                    let l = |m: f64| -log_nb(r.y[4], m, c.size[4]);
                    out.push((r.club as u32 + 1000 * out.len() as u32 / 2, {
                        let h = club.get(&(y, r.club)).map_or(1.0, |h| crate::matchstats::habit(4, h.0, h.1, h.2));
                        vec![l(mean(&past)), l(mu), l(mu * o), l(mu * w), l(known), l(mu * h), l(mu * h * o), l(mu * h * o * w)]
                    }));
                }
            }
            for (i, r) in pair.iter().enumerate() {
                let mu = c.mean(4, r.rate[0], r.rate[1], r.home, &r.script);
                for e in [whistle.entry(name.as_str()).or_default(), opp.entry(pair[1 - i].club).or_default()] { e.0 = 0.98 * e.0 + r.y[4]; e.1 = 0.98 * e.1 + mu }
                let h = club.entry((y, r.club)).or_default();
                *h = (h.0 + r.y[4], h.1 + mu, h.2 + 1.0);
            }
        }
    }
    let rows: Vec<(u32, Vec<f64>)> = out.into_iter().enumerate().map(|(i, r)| (i as u32 / 2, r.1)).collect();
    table("Yellow cards of a side", &["league average", "strength and ground", "times the opponent's habit", "times the referee's habit", "course of the match known", "strength, ground, own habit", "own habit and opponent's", "own, opponent's and referee's"], &rows);
    // Lines four and five stand on their own against line two.
    for (k, n) in [(2, "opponent"), (3, "referee"), (4, "course of the match")] {
        let (m, se) = grouped(rows.iter().map(|r| (r.0, r.1[k] - r.1[1])));
        println!("   {n} against strength and ground: {m:+.4} [{:+.4}, {:+.4}]", m - 1.96 * se, m + 1.96 * se);
    }
}

/// Do the ranges for headed shots, struck free kicks and free kicks won hold?
fn ranges(d: &Dataset, shots: &[Shot], w: &[Game], b: &[Game]) {
    let mut n: HashMap<(u32, bool), (u16, [f64; 3])> = HashMap::default();
    for s in shots.iter().filter(|s| s.premier) {
        let e = n.entry((s.game, s.away)).or_insert((s.season, [0.0; 3]));
        e.1[0] += 1.0;
        e.1[1] += (s.contact == HEAD) as u8 as f64;
        e.1[2] += (s.way as usize == DIRECT) as u8 as f64;
    }
    let mut v: Vec<_> = n.into_iter().collect();
    v.sort_by_key(|x| x.0);
    let mut r = Rng::new(3);
    for (name, k) in [("headed shots", 1), ("free kicks struck at goal", 2)] {
        let (mut in90, mut in50, mut c) = (0.0, 0.0, 0.0);
        for y in 2016..=2020u16 {
            let past: Vec<_> = v.iter().filter(|x| x.1.0 < y).collect();
            let p = past.iter().map(|x| x.1.1[k]).sum::<f64>() / past.iter().map(|x| x.1.1[0]).sum::<f64>();
            let size = scatter(&past.iter().map(|x| (x.1.1[k], x.1.1[0])).collect::<Vec<_>>());
            if y == 2020 { println!("   {name}: share {p:.4}, scatter worth {size} shots") }
            for x in v.iter().filter(|x| x.1.0 == y) {
                let d: Vec<f64> = (0..200).map(|_| { let p = beta(p, size, &mut r); (0..x.1.1[0] as usize).filter(|_| r.f() < p).count() as f64 }).collect();
                let pit = (d.iter().filter(|q| **q < x.1.1[k]).count() as f64 + r.f() * d.iter().filter(|q| **q == x.1.1[k]).count() as f64) / 200.0;
                in90 += (0.05..=0.95).contains(&pit) as u8 as f64;
                in50 += (0.25..=0.75).contains(&pit) as u8 as f64;
                c += 1.0;
            }
        }
        println!("{name}, given the side's shots: 90% range holds {:.1}%, 50% range {:.1}% (n {c})", 100.0 * in90 / c, 100.0 * in50 / c);
    }
    // Fouls as the live source counts them, free kicks from the event data of the same matches.
    let stats: HashMap<_, _> = d.judge_rows().iter().filter(|x| x.f.comp == PL).filter_map(|x| Some(((x.f.season, x.f.home, x.f.away), x.stats?.fouls))).collect();
    let sides = |g: &[Game], y: u16| -> Vec<[f64; 2]> { free_kick_rows(d, &stats, g, y) };
    let (w, b) = (sides(w, 2017), sides(b, 2015));
    for (name, train, test) in [("learned 2015/16, judged 2017/18", &b, &w), ("learned 2017/18, judged 2015/16", &w, &b)] {
        let f = FreeKicks::learn(train);
        let mut hold = [0.0; 2];
        for t in test {
            let d: Vec<f64> = (0..200).map(|_| f.draw(t[0], &mut r)).collect();
            let pit = (d.iter().filter(|q| **q < t[1]).count() as f64 + r.f() * d.iter().filter(|q| **q == t[1]).count() as f64) / 200.0;
            hold[0] += (0.05..=0.95).contains(&pit) as u8 as f64;
            hold[1] += (0.25..=0.75).contains(&pit) as u8 as f64;
        }
        println!("free kicks won, given the other side's fouls, {name}: {:.2} per foul and {:.2} besides, spread {:.2}; 90% range holds {:.1}%, 50% range {:.1}%, average {:.2} v real {:.2}", f.per, f.more, f.spread, 100.0 * hold[0] / test.len() as f64, 100.0 * hold[1] / test.len() as f64, mean(&test.iter().map(|t| f.per * t[0] + f.more).collect::<Vec<_>>()), mean(&test.iter().map(|t| t[1]).collect::<Vec<_>>()));
    }
}

pub fn run(d: &Dataset, book: &Book, s: &[Slate], said: &[Said]) {
    let people = People::load();
    let hits: Vec<Hit> = hits().into_iter().filter(|h| h.season <= 2024).collect();
    let all = shots(&people);
    println!("{} Premier League goals 2012/13 to 2024/25; {} shots 2014 to 2021, {:.1}% matched to a person", hits.len(), all.len(), 100.0 * all.iter().filter(|s| s.player > 0).count() as f64 / all.len() as f64);
    for y in [2012, 2014, 2016, 2018, 2020, 2022, 2023, 2024] {
        let v: Vec<&Hit> = hits.iter().filter(|h| h.season == y).collect();
        print!("{y}: {} | ", (0..WAYS).map(|k| format!("{:.1}%", 100.0 * v.iter().filter(|h| h.way as usize == k).count() as f64 / v.len() as f64)).collect::<Vec<_>>().join(" "));
    }
    println!();
    goal_traits(&people, &hits);
    let pens = penalties(book, &hits, &people);
    takers("Who takes the penalty (scored ones)", &["anyone on the pitch", "his goals per 90", "and all his earlier penalties", "and his recent penalties"], &pens, 1, &[[false, false, true], [false, true, true], [true, true, true]]);
    let (w, b) = rayon::join(crate::events::wyscout, crate::events::statsbomb);
    set_piece_takers(&w, &b);
    shot_traits(&people, &all);
    techniques(&b);
    penalties_given(d, book, s, said, &hits);
    cards(book);
    side_cards(d, s, said);
    ranges(d, &all, &w, &b);
}
