// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! What a change of personnel does to a match, learned from past line-ups:
//! when a club starts a cheaper eleven than usual, how many goals does it lose?
//! Also: how scattered is a player's remaining season around his expected share?
use crate::backtest::{Said, Slate};
use crate::data::PL;
use crate::glm::{self, Link};
use crate::history::TeamGame;
use crate::market_value::Worth;
use crate::metrics::{Judged, paired};
use crate::score::Grid;
use crate::shares::{ASSISTING, FLOOR, GOALS_ONLY, Record, SCORING};
use crate::util::{Rng, ln_gamma};
use crate::util::HashMap;

/// Average log value of an eleven. A player without a published value counts as 0.5 million.
pub fn log_value(worth: &Worth, player: u32, today: i32) -> f64 {
    (worth.of(player, today).unwrap_or(0.5) + 0.3).ln()
}

pub fn audit(games: &[TeamGame], worth: &Worth, s: &[Slate], said: &[Said]) -> f64 {
    let by: HashMap<(i32, u16), usize> = s.iter().enumerate().filter(|(_, x)| x.f.comp == PL).flat_map(|(i, x)| [((x.f.date, x.f.home), i), ((x.f.date, x.f.away), i)]).collect();
    let mut past: HashMap<(u16, u16), Vec<f64>> = HashMap::default();
    let mut change: HashMap<usize, [Option<f64>; 2]> = HashMap::default();
    for g in games {
        let v = g.squad.iter().filter(|p| p.started).map(|p| log_value(worth, p.player, g.date)).sum::<f64>() / 11.0;
        let e = past.entry((g.season, g.club)).or_default();
        if e.len() >= 5 {
            let last = &e[e.len().saturating_sub(10)..];
            if let Some(i) = by.get(&(g.date, g.club)) {
                change.entry(*i).or_default()[!g.home as usize] = Some(v - crate::util::mean(last));
            }
        }
        e.push(v);
    }
    let mut ix: Vec<usize> = change.iter().filter(|(_, c)| c[0].is_some() && c[1].is_some()).map(|(i, _)| *i).collect();
    ix.sort();
    // `one`: a single effect, the same for goals gained and goals conceded.
    let fit = |keep: &dyn Fn(u16) -> bool, one: bool| {
        let (mut x, mut y, mut o) = (vec![], vec![], vec![]);
        for i in ix.iter().filter(|i| keep(s[**i].f.season)) {
            let c = change[i].map(Option::unwrap);
            for side in 0..2 {
                x.extend(if one { [1.0, c[side] - c[1 - side], 0.0] } else { [1.0, c[side], c[1 - side]] });
                y.push(if side == 0 { s[*i].score.0 } else { s[*i].score.1 } as f64);
                o.push(said[*i].rates[side]);
            }
        }
        let n = y.len();
        let b = glm::fit(Link::Log, &x, 3, &y, &o, &vec![1.0; n], 5.0);
        if one { vec![b[0], b[1], -b[1]] } else { b }
    };
    let test: Vec<usize> = ix.iter().copied().filter(|i| s[*i].f.season >= 2019).collect();
    for one in [false, true] {
    let b = fit(&|y| y < 2019, one);
    let judge = |with: bool| -> Vec<Judged> {
        test.iter().map(|i| {
            let c = change[i].map(Option::unwrap);
            let r = said[*i].rates;
            let r = if with { [r[0] + b[1] * c[0] + b[2] * c[1], r[1] + b[1] * c[1] + b[2] * c[0]] } else { r };
            s[*i].judge(&Grid::dixon_coles(r[0].exp(), r[1].exp(), said[*i].rho))
        }).collect()
    };
    let (d, lo, hi) = paired(&judge(false), &judge(true), Judged::log_loss);
    let (e, elo, ehi) = paired(&judge(false), &judge(true), Judged::exact_loss);
    println!("stronger or weaker eleven than usual (needs the announced line-up): own value {:+.3}, opponent's {:+.3} on log goals; 1X2 loss {d:+.5} [{lo:+.5}, {hi:+.5}], exact score {e:+.5} [{elo:+.5}, {ehi:+.5}] on {} matches", b[1], b[2], test.len());
    }
    let all = fit(&|_| true, true);
    println!("   one effect, refitted on all seasons before the exam: {:+.3}", all[1]);
    all[1]
}

/// A player's goals after 26 December, given his club's: how scattered around the expected share?
pub fn rest_of_season(games: &[TeamGame], what: &str) {
    let assists = what == "assists";
    let count = |p: &crate::history::Named| if assists { p.assists } else { p.goals };
    let base = if assists { ASSISTING } else { SCORING };
    let mut record: HashMap<u32, Record> = HashMap::default();
    let mut usual = [[0.0f64; 2]; 4];
    let mut cases: Vec<(f64, u32, u16)> = vec![];
    // For the race: goals so far, share of the club, club and its goals per match so far.
    let mut racers: HashMap<u16, Vec<(u32, f64, u16, u32)>> = HashMap::default();
    let mut attack: HashMap<(u16, u16), (f64, f64)> = HashMap::default();
    let seasons: Vec<u16> = { let mut v: Vec<u16> = games.iter().map(|g| g.season).collect(); v.dedup(); v.sort(); v.dedup(); v };
    let b = crate::shares::Blend { chances: 0.0, prior: base.prior / GOALS_ONLY, half_life: base.half_life };
    for season in seasons {
        let cut = crate::util::day(&format!("{season}-12-26")).unwrap();
        let mine: Vec<&TeamGame> = games.iter().filter(|g| g.season == season).collect();
        let clock = |g: &TeamGame| (season as f64 - 2012.0) * 380.0 + (g.date - cut) as f64 * 1.4;
        for g in mine.iter().filter(|g| g.date < cut) {
            for p in g.squad.iter().filter(|p| p.minutes > 0) {
                record.entry(p.player).or_default().add(clock(g), b.half_life, p.minutes as f64 / 90.0, count(p) as f64, 0.0);
                usual[p.role as usize][0] += count(p) as f64;
                usual[p.role as usize][1] += p.minutes as f64 / 90.0;
            }
        }
        let mut clubs: Vec<u16> = mine.iter().map(|g| g.club).collect();
        clubs.sort();
        clubs.dedup();
        for c in clubs.into_iter().filter(|_| season >= 2015) {
            let mut w: HashMap<u32, (f64, u8)> = HashMap::default();
            for g in mine.iter().filter(|g| g.club == c && g.date < cut) {
                for p in &g.squad {
                    let e = w.entry(p.player).or_insert((0.0, p.role));
                    e.0 += p.minutes as f64;
                }
            }
            let played = mine.iter().filter(|g| g.club == c && g.date < cut).count() as f64;
            let weight: HashMap<u32, f64> = w.iter().map(|(id, (min, role))| {
                let base = usual[*role as usize][0] / usual[*role as usize][1];
                let rate = record.get(id).map_or(base, |r| r.rate((season as f64 - 2012.0) * 380.0, &b, base));
                // Minutes to come lean toward the squad's middle: injuries heal, form fades.
                (*id, (rate + FLOOR) * (0.8 * min / played + 6.0))
            }).collect();
            let total: f64 = weight.values().sum();
            let mut got: HashMap<u32, u32> = HashMap::default();
            let mut team = 0;
            for g in mine.iter().filter(|g| g.club == c && g.date >= cut) {
                for p in g.squad.iter().filter(|p| count(p) > 0 && w.contains_key(&p.player)) {
                    *got.entry(p.player).or_default() += count(p) as u32;
                    team += count(p) as u32;
                }
            }
            let before: u32 = mine.iter().filter(|g| g.club == c && g.date < cut).flat_map(|g| &g.squad).map(|p| count(p) as u32).sum();
            attack.insert((season, c), ((before as f64 + 8.0) / (played + 6.0), 38.0 - played));
            for (id, q) in &weight {
                let so_far = mine.iter().filter(|g| g.club == c && g.date < cut).flat_map(|g| &g.squad).filter(|p| p.player == *id).map(|p| count(p) as u32).sum();
                racers.entry(season).or_default().push((so_far, q / total, c, got.get(id).copied().unwrap_or(0)));
                cases.push((team as f64 * q / total, got.get(id).copied().unwrap_or(0), season));
            }
        }
        for g in mine.iter().filter(|g| g.date >= cut) {
            for p in g.squad.iter().filter(|p| p.minutes > 0) {
                record.entry(p.player).or_default().add(clock(g), b.half_life, p.minutes as f64 / 90.0, count(p) as f64, 0.0);
                usual[p.role as usize][0] += count(p) as f64;
                usual[p.role as usize][1] += p.minutes as f64 / 90.0;
            }
        }
    }
    let nb = |y: f64, m: f64, k: f64| ln_gamma(y + k) - ln_gamma(k) - ln_gamma(y + 1.0) + k * (k / (k + m)).ln() + y * (m / (k + m)).ln();
    let loss = |k: f64, late: bool| { let v: Vec<f64> = cases.iter().filter(|c| (c.2 >= 2020) == late).map(|c| -nb(c.1 as f64, c.0.max(1e-6), k)).collect(); crate::util::mean(&v) };
    let sizes = [0.8, 1.2, 1.8, 2.5, 3.5, 5.0, 8.0, 1e4];
    let best = sizes.into_iter().min_by(|a, b| loss(*a, false).total_cmp(&loss(*b, false))).unwrap();
    println!("{what} after 26 December given the club's total: scatter size {best} chosen on 2015/16 to 2019/20 (size in use {REST_SIZE}); later seasons: loss {:.4}, plain Poisson {:.4}", loss(best, true), loss(1e4, true));
    // Regular scorers are steadier than the rest: the size may grow with the goals expected.
    let bent = |a: f64, b: f64, late: bool, from: f64| { let v: Vec<f64> = cases.iter().filter(|c| (c.2 >= 2020) == late && c.0 >= from).map(|c| -nb(c.1 as f64, c.0.max(1e-6), a + b * c.0)).collect(); crate::util::mean(&v) };
    let (a, b2) = [0.4, 0.6, 0.8, 1.0, 1.3, 1.8].into_iter().flat_map(|a| [0.0, 0.25, 0.5, 0.75, 1.0, 1.5, 2.0, 3.0].map(|b| (a, b))).min_by(|x, y| bent(x.0, x.1, false, 0.0).total_cmp(&bent(y.0, y.1, false, 0.0))).unwrap();
    println!("size growing with expected goals: {a} + {b2} x goals (in use {:?}); later seasons: loss {:.4} (one size {:.4}); expected four or more: {:.4} (one size {:.4}, Poisson {:.4})", REST[assists as usize], bent(a, b2, true, 0.0), bent(best, 0.0, true, 0.0), bent(a, b2, true, 4.0), bent(best, 0.0, true, 4.0), bent(1e4, 0.0, true, 4.0));
    let judged = |a: f64, b: f64| -> Vec<Judged> { cases.iter().enumerate().filter(|(_, c)| c.2 >= 2020).map(|(i, c)| Judged { p: [1.0, 0.0, 0.0], exact: nb(c.1 as f64, c.0.max(1e-6), a + b * c.0).exp(), result: 0, block: c.2 as u32 * 100 + (i / 25) as u32 }).collect() };
    let (d, lo, hi) = crate::metrics::paired(&judged(best, 0.0), &judged(a, b2), Judged::exact_loss);
    println!("   growing size against one size, later seasons: {d:+.4} [{lo:+.4}, {hi:+.4}]");
    let (d, lo, hi) = crate::metrics::paired(&judged(REST[0].0, REST[0].1), &judged(a, b2), Judged::exact_loss);
    println!("   its own setting against the one fitted on goals: {d:+.4} [{lo:+.4}, {hi:+.4}]");
    // The race itself: chance given on 26 December to the player who finished top.
    for (name, a, b) in [("one size", best, 0.0), ("growing size", a, b2), ("plain Poisson", 1e4, 0.0)] {
        let mut r = Rng::new(9);
        let mut seasons: Vec<u16> = racers.keys().copied().collect();
        seasons.sort();
        let (mut said, mut lead) = (vec![], vec![]);
        for s in &seasons {
            let v = &racers[s];
            let end = v.iter().map(|p| p.0 + p.3).max().unwrap();
            let ahead = v.iter().map(|p| p.0).max().unwrap();
            let (mut hit, mut front) = (0.0, 0.0);
            for _ in 0..4000 {
                let mut club: HashMap<u16, f64> = HashMap::default();
                let t: Vec<u32> = v.iter().map(|p| {
                    let g = *club.entry(p.2).or_insert_with(|| { let (rate, left) = attack[&(*s, p.2)]; let l = r.gamma_mean(25.0, rate * left); r.poisson(l) as f64 });
                    let m = (g * p.1).max(1e-9);
                    let l = r.gamma_mean(a + b * m, m);
                    p.0 + r.poisson(l)
                }).collect();
                let top = *t.iter().max().unwrap();
                // Shared first places are split.
                let n = t.iter().filter(|x| **x == top).count() as f64;
                hit += t.iter().zip(v).filter(|(x, p)| **x == top && p.0 + p.3 == end).count() as f64 / n / 4000.0;
                front += t.iter().zip(v).filter(|(x, p)| **x == top && p.0 == ahead).count() as f64 / n / 4000.0;
            }
            said.push(hit);
            lead.push((front, v.iter().any(|p| p.0 == ahead && p.0 + p.3 == end)));
        }
        let ll = |v: &[f64]| -crate::util::mean(&v.iter().map(|x| x.max(1e-4).ln()).collect::<Vec<_>>());
        println!("   race for most {what}, {name}: loss {:.3} on all {} seasons, {:.3} on 2020/21 on; leader at Christmas given {:.2} on average, finished top in {} of {}", ll(&said), said.len(), ll(&said[seasons.iter().position(|s| *s >= 2020).unwrap()..]), crate::util::mean(&lead.iter().map(|x| x.0).collect::<Vec<_>>()), lead.iter().filter(|x| x.1).count(), lead.len());
    }
    let mut r = Rng::new(3);
    for (name, size) in [("with scatter", best), ("plain Poisson", 1e4)] {
        let (mut k, mut n) = ([0.0; 2], 0.0);
        for c in cases.iter().filter(|c| c.2 >= 2020 && c.0 > 1.0) {
            let (mut below, mut same) = (0.0, 0.0);
            for _ in 0..400 {
                let l = r.gamma_mean(size, c.0);
                let y = r.poisson(l);
                below += (y < c.1) as u8 as f64;
                same += (y == c.1) as u8 as f64;
            }
            let pit = (below + r.f() * same) / 400.0;
            k[0] += (0.05..=0.95).contains(&pit) as u8 as f64;
            k[1] += (0.25..=0.75).contains(&pit) as u8 as f64;
            n += 1.0;
        }
        println!("   {name}: players expected to score more than one, 90% range holds {:.1}%, 50% range {:.1}% (n {n})", 100.0 * k[0] / n, 100.0 * k[1] / n);
    }
}
/// Gamma shape for a player's luck with minutes and form over the rest of a season.
pub const REST_SIZE: f64 = 1.8;
/// Regular scorers are steadier: the shape grows with the goals (assists) expected of them.
/// Assists scatter less: their pair was fitted on five leagues (`engine races`).
pub const REST: [(f64, f64); 2] = [(0.4, 0.75), (3.2, 0.22)];
