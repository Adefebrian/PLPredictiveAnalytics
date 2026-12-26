//! The rest of the season, simulated: places, events, award races, brackets and
//! what each match changes. Counting is replaced by leaned estimates wherever
//! counting saw too little.
use crate::data::{CH, Dataset, PL, Table};
use crate::season::{Bracket, Engine, Left, Outcome, Race, Spread, Strengths};
use crate::util::{Rng, ln_gamma};
use crate::world::{Plan, World};
use rayon::prelude::*;
use crate::util::HashMap;

/// Doubt about strengths beyond the match model's own, chosen by CRPS of final points on
/// past seasons of five countries (`engine seasons`).
pub const SPREAD: Spread = Spread { widen: 0.7, jump: 0.008, drift: 8e-5 };

pub const EVENTS: [&str; 8] = ["title", "top4", "top6", "automatic_promotion", "playoffs", "playoff_winner", "promotion", "relegation"];
pub const PLAYOFFS: usize = 4;
pub const WINNER: usize = 5;
pub const DROP: usize = 7;
const PTS: usize = 140;
const GOALS: usize = 90;

#[derive(Clone, Copy, Debug)]
pub struct Chance {
    pub p: f64,
    pub lo: f64,
    pub hi: f64,
    pub possible: bool,
    pub leaned: bool,
}

pub struct Award {
    pub top: Chance,
    /// How often each final total came up.
    pub totals: Vec<u32>,
}

pub struct Division {
    pub comp: u8,
    pub engine: Engine,
    pub table: Vec<csv::StringRecord>,
    /// Per club: chance of every place, chance of every event.
    pub places: Vec<Vec<f64>>,
    pub events: Vec<[Chance; 8]>,
    pub points: Vec<Vec<u32>>,
    pub weeks: Vec<u8>,
    /// [week][club][points]
    pub path: Vec<Vec<Vec<u32>>>,
    /// Per remaining match: (club, event, swing between a home win and an away win).
    pub leverage: Vec<Vec<(usize, usize, f64)>>,
    pub brackets: Vec<Bracket>,
    pub up: HashMap<[u8; 3], u32>,
    pub down: HashMap<[u8; 3], u32>,
    /// Players of this division (roster index) with their scoring and assisting races.
    pub players: Vec<usize>,
    pub scorers: Vec<Award>,
    pub helpers: Vec<Award>,
    /// Largest and average move of any event chance between two halves of the run.
    pub halves: (f64, f64),
    pub half_events: [Vec<[f64; 8]>; 2],
    pub half_top: [Vec<f64>; 2],
    /// Events still possible that no method could reach.
    pub unreached: Vec<String>,
    /// Leaned against counted chances where both saw enough: (counted, leaned, gap in standard errors).
    pub crossed: Vec<(f64, f64, f64)>,
}

pub fn race(d: &Dataset, today: i32, comp: u8) -> (Race, Vec<csv::StringRecord>) {
    let t = Table::read("nightly/table.csv");
    let name = if comp == PL { "Premier League" } else { "Championship" };
    let rows: Vec<csv::StringRecord> = t.rows.iter().filter(|r| t.s(r, "competition") == name).cloned().collect();
    let clubs: Vec<u16> = rows.iter().map(|r| d.clubs.get(t.s(r, "club")).unwrap()).collect();
    let at = |c: u16| clubs.iter().position(|x| *x == c).unwrap() as u8;
    let played = d.as_of(today).matches().iter().filter(|m| m.f.season == 2026 && m.f.comp == comp).map(|m| (at(m.f.home), at(m.f.away), m.hg, m.ag)).collect();
    let mut left: Vec<Left> = d.upcoming.iter().filter(|x| x.1.comp == comp).map(|(_, f)| Left { h: at(f.home), a: at(f.away), mw: f.mw, date: f.date }).collect();
    left.sort_by_key(|m| (m.date, m.mw, m.h));
    let deducted = rows.iter().map(|r| t.n(r, "points_deducted").unwrap_or(0.0) as i16).collect();
    (Race { comp, clubs, deducted, played, left, today }, rows)
}

/// The events of one simulated season for one club, by place and play-off result.
fn flags(comp: u8, n: usize, place: usize, winner: bool) -> [bool; 8] {
    let pl = comp == PL;
    [place == 0, pl && place < 4, pl && place < 6, !pl && place < 2, !pl && (2..8).contains(&place), !pl && winner, !pl && (place < 2 || winner), place >= n - 3]
}

struct Acc {
    n: u32,
    half: [u32; 2],
    places: Vec<Vec<u32>>,
    events: [Vec<[u32; 8]>; 2],
    points: Vec<Vec<u32>>,
    path: Vec<Vec<Vec<u32>>>,
    swing: Vec<[[[u32; 8]; 2]; 3]>,
    result: Vec<[u32; 3]>,
    brackets: Vec<Bracket>,
    up: HashMap<[u8; 3], u32>,
    down: HashMap<[u8; 3], u32>,
    race: [Race2; 2],
    rng: Rng,
}
#[derive(Default, Clone)]
struct Race2 {
    totals: Vec<Vec<u32>>,
    sum: [Vec<f64>; 2],
    square: Vec<f64>,
}

/// Chance that a negative binomial count reaches `k`, summed from `k` up so small tails keep their digits.
fn at_least(k: i64, mean: f64, size: f64, table: &[f64]) -> f64 {
    if k <= 0 {
        return 1.0;
    }
    let (k, q) = (k as usize, mean / (size + mean));
    let mut term = (table[k] + size * (1.0 - q).ln() + k as f64 * q.ln()).exp();
    let (mut sum, mut j) = (0.0, k as f64);
    loop {
        sum += term;
        term *= (size + j) / (j + 1.0) * q;
        j += 1.0;
        if term < sum * 1e-9 || j > 400.0 {
            return sum;
        }
    }
}

pub fn simulate(w: &World, comp: u8, plans: &[Plan], sims: usize, seed: u64) -> Division {
    let (race, table) = race(&w.d, w.today, comp);
    let n = race.clubs.len();
    let t = &w.targets[comp as usize];
    let s = Strengths::new(&w.slow, &race, SPREAD, t.0.clone(), t.1.clone(), t.2.clone(), crate::season::Goals::new(w.shape));
    let engine = Engine::new(race, s);
    let race = &engine.race;
    let mut weeks: Vec<u8> = race.left.iter().map(|m| m.mw).collect();
    weeks.sort();
    weeks.dedup();
    let week_of: Vec<usize> = race.left.iter().map(|m| weeks.iter().position(|w| *w == m.mw).unwrap()).collect();

    // Each player's share of his club's remaining goals and assists, over all remaining matches.
    let players: Vec<usize> = (0..w.roster.players.len()).filter(|i| w.roster.players[*i].comp == comp).collect();
    let local: HashMap<usize, usize> = players.iter().enumerate().map(|(a, b)| (*b, a)).collect();
    let mut share = [vec![0.0; players.len()], vec![0.0; players.len()]];
    let mut goals_left = vec![0.0; n];
    for p in plans.iter().filter(|p| p.f.comp == comp) {
        for side in 0..2 {
            let club = race.clubs.iter().position(|c| *c == if side == 0 { p.f.home } else { p.f.away }).unwrap();
            let mean = p.grid.means()[side];
            goals_left[club] += mean;
            for (i, q) in p.squad[side].iter().zip(&p.who[side]) {
                let seen: f64 = p.clock.spells(q).iter().map(|s| s.0 * s.2).sum();
                for k in 0..2 {
                    share[k][local[i]] += mean * q.share[k] * seen;
                }
            }
        }
    }
    let club_of: Vec<usize> = players.iter().map(|i| race.clubs.iter().position(|c| *c == w.roster.players[*i].club).unwrap()).collect();
    for k in 0..2 {
        for (s, c) in share[k].iter_mut().zip(&club_of) {
            *s = (*s / goals_left[*c]).max(1e-9);
        }
    }
    let start = [0, 1].map(|k| players.iter().map(|i| { let p = &w.roster.players[*i]; if k == 0 { p.goals } else { p.assists.unwrap_or(0) } }).collect::<Vec<u32>>());
    let sizes = [0, 1].map(|k| share[k].iter().zip(&club_of).map(|(s, c)| crate::impact::REST[k].0 + crate::impact::REST[k].1 * s * goals_left[*c]).collect::<Vec<f64>>());
    let table_ln = [0, 1].map(|k| sizes[k].iter().map(|size| (0..200).map(|k| ln_gamma(k as f64 + size) - ln_gamma(*size) - ln_gamma(k as f64 + 1.0)).collect::<Vec<f64>>()).collect::<Vec<_>>());
    let races = if comp == PL { 2 } else { 1 };

    let new = || Acc {
        n: 0, half: [0; 2], places: vec![vec![0; n]; n], events: [vec![[0; 8]; n], vec![[0; 8]; n]], points: vec![vec![0; PTS]; n],
        path: vec![vec![vec![0; PTS]; n]; weeks.len()], swing: vec![[[[0; 8]; 2]; 3]; race.left.len()], result: vec![[0; 3]; race.left.len()],
        brackets: vec![], up: HashMap::default(), down: HashMap::default(), rng: Rng::new(0),
        race: [0, 1].map(|_| Race2 { totals: vec![vec![0; GOALS]; players.len()], sum: [vec![0.0; players.len()], vec![0.0; players.len()]], square: vec![0.0; players.len()] }),
    };
    let step = |a: &mut Acc, i: usize, o: Outcome| {
        if a.n == 0 {
            a.rng = Rng::new(seed ^ 0x5EED ^ ((i as u64) << 20));
        }
        a.n += 1;
        let half = (i >= sims / 2) as usize;
        a.half[half] += 1;
        let winner = o.bracket.as_ref().map(|b| b[4].winner);
        let mut f = vec![[false; 8]; n];
        for (place, c) in o.order.iter().enumerate() {
            let c = *c as usize;
            a.places[c][place] += 1;
            f[c] = flags(comp, n, place, winner == Some(c as u8));
            for k in 0..8 {
                a.events[half][c][k] += f[c][k] as u32;
            }
            a.points[c][o.table[c].points.max(0) as usize] += 1;
        }
        let mut now: Vec<i16> = engine.now().iter().map(|l| l.points).collect();
        let mut by_week = vec![vec![0i16; n]; weeks.len()];
        let mut scored = vec![0u32; n];
        for (m, (h, g)) in o.scores.iter().enumerate() {
            let x = race.left[m];
            let r = crate::score::result(*h, *g);
            let gain = [[3, 0], [1, 1], [0, 3]][r];
            by_week[week_of[m]][x.h as usize] += gain[0];
            by_week[week_of[m]][x.a as usize] += gain[1];
            scored[x.h as usize] += *h as u32;
            scored[x.a as usize] += *g as u32;
            a.result[m][r] += 1;
            for (side, c) in [x.h, x.a].into_iter().enumerate() {
                for k in 0..8 {
                    a.swing[m][r][side][k] += f[c as usize][k] as u32;
                }
            }
        }
        for (wk, gains) in by_week.iter().enumerate() {
            for c in 0..n {
                now[c] += gains[c];
                a.path[wk][c][now[c].max(0) as usize] += 1;
            }
        }
        let mut last: [u8; 3] = o.order[n - 3..].try_into().unwrap();
        last.sort();
        *a.down.entry(last).or_default() += 1;
        if let Some(b) = o.bracket {
            let mut up = [o.order[0], o.order[1], b[4].winner];
            up.sort();
            *a.up.entry(up).or_default() += 1;
            a.brackets.push(b);
        }
        for k in 0..races {
            let r = &mut a.race[k];
            let mut drawn = vec![0u32; players.len()];
            let (mut best, mut second) = (0, 0);
            for p in 0..players.len() {
                let l = a.rng.gamma_mean(sizes[k][p], scored[club_of[p]] as f64 * share[k][p]);
                let t = (start[k][p] + a.rng.poisson(l)).min(GOALS as u32 - 1);
                r.totals[p][t as usize] += 1;
                drawn[p] = t;
                if t > best { (best, second) = (t, best) } else if t > second { second = t }
            }
            // Each player against the best of the others in this season, exactly.
            for p in 0..players.len() {
                let rival = if drawn[p] == best { second } else { best };
                let q = at_least(rival as i64 - start[k][p] as i64, (scored[club_of[p]] as f64 * share[k][p]).max(1e-12), sizes[k][p], &table_ln[k][p]);
                r.sum[half][p] += q;
                r.square[p] += q * q;
            }
        }
    };
    let mut parts = engine.run(sims, seed, new, step).into_iter();
    let mut t = parts.next().unwrap();
    let plus = |a: &mut [u32], b: &[u32]| a.iter_mut().zip(b).for_each(|(a, b)| *a += b);
    for p in parts {
        t.n += p.n;
        plus(&mut t.half, &p.half);
        for c in 0..n {
            plus(&mut t.places[c], &p.places[c]);
            plus(&mut t.points[c], &p.points[c]);
            for h in 0..2 {
                plus(&mut t.events[h][c], &p.events[h][c]);
            }
            for wk in 0..weeks.len() {
                plus(&mut t.path[wk][c], &p.path[wk][c]);
            }
        }
        for m in 0..race.left.len() {
            plus(&mut t.result[m], &p.result[m]);
            for r in 0..3 {
                for s in 0..2 {
                    plus(&mut t.swing[m][r][s], &p.swing[m][r][s]);
                }
            }
        }
        t.brackets.extend(p.brackets);
        for (k, v) in p.up { *t.up.entry(k).or_default() += v }
        for (k, v) in p.down { *t.down.entry(k).or_default() += v }
        for k in 0..races {
            for q in 0..players.len() {
                plus(&mut t.race[k].totals[q], &p.race[k].totals[q]);
                t.race[k].square[q] += p.race[k].square[q];
                for h in 0..2 {
                    t.race[k].sum[h][q] += p.race[k].sum[h][q];
                }
            }
        }
    }

    /* ---- chances by counting, then by leaning where counts are thin ---- */
    let total = t.n as f64;
    let possible_place = |c: usize, k: usize| engine.can_finish_within(c, k + 1) && engine.can_finish_from(c, k + 1);
    let possible_event = |c: usize, k: usize| match (k, comp == PL) {
        (0, _) => engine.can_finish_within(c, 1),
        (1, true) => engine.can_finish_within(c, 4),
        (2, true) => engine.can_finish_within(c, 6),
        (3, false) => engine.can_finish_within(c, 2),
        (4 | 5, false) => engine.can_finish_within(c, 8) && engine.can_finish_from(c, 3),
        (6, false) => engine.can_finish_within(c, 8),
        (7, _) => engine.can_finish_from(c, n - 2),
        _ => false,
    };
    let wilson = |k: f64| {
        let (p, z) = (k / total, 1.96f64);
        let (mid, half) = ((p + z * z / (2.0 * total)) / (1.0 + z * z / total), z * (p * (1.0 - p) / total + z * z / (4.0 * total * total)).sqrt() / (1.0 + z * z / total));
        Chance { p, lo: (mid - half).max(0.0).min(p), hi: (mid + half).min(1.0).max(p), possible: true, leaned: false }
    };
    const THIN: u32 = 400;
    let mut places: Vec<Vec<f64>> = t.places.iter().map(|v| v.iter().map(|k| *k as f64 / total).collect()).collect();
    let mut events: Vec<[Chance; 8]> = (0..n).map(|c| std::array::from_fn(|k| {
        let hits = t.events[0][c][k] + t.events[1][c][k];
        if possible_event(c, k) { wilson(hits as f64) } else { Chance { p: 0.0, lo: 0.0, hi: 0.0, possible: false, leaned: false } }
    })).collect();
    let jobs: Vec<(usize, bool)> = (0..n).flat_map(|c| [(c, true), (c, false)]).filter(|(c, up)| {
        let median = { let mut s = 0; t.places[*c].iter().position(|k| { s += k; s as f64 >= total / 2.0 }).unwrap() };
        (0..n).any(|k| (k < median) == *up && t.places[*c][k] < THIN && possible_place(*c, k)) || (0..8).any(|k| (k != DROP) == *up && t.events[0][*c][k] + t.events[1][*c][k] < THIN && possible_event(*c, k))
    }).collect();
    let leaned: Vec<((usize, bool), Vec<(f64, f64, usize)>)> = jobs.par_iter().map(|(c, up)| {
        let e = engine.rare(*c, *up, 6000, seed ^ (*c as u64 * 2 + *up as u64 + 77), &|o: &Outcome| {
            let place = o.order.iter().position(|x| *x as usize == *c).unwrap();
            let f = flags(comp, n, place, o.bracket.as_ref().is_some_and(|b| b[4].winner as usize == *c));
            (0..n).map(|k| k == place).chain(f).collect()
        });
        ((*c, *up), e)
    }).collect();
    let mut crossed = vec![];
    for ((c, _), e) in &leaned {
        for k in 0..n + 8 {
            let hits = if k < n { t.places[*c][k] } else { t.events[0][*c][k - n] + t.events[1][*c][k - n] } as f64;
            let (p, se, seen) = e[k];
            if (30.0..5000.0).contains(&hits) && seen >= 50 && se < 0.1 * p {
                let q = hits / total;
                crossed.push((q, p, (p - q) / (se * se + q * (1.0 - q) / total).sqrt()));
            }
        }
    }
    let mut unreached = vec![];
    for c in 0..n {
        let of = |k: usize| leaned.iter().filter(|(j, _)| j.0 == c).map(|(_, e)| e[k]).filter(|e| e.2 >= 5 && e.0 > 0.0).min_by(|a, b| (a.1 / a.0).total_cmp(&(b.1 / b.0)));
        for k in 0..n {
            if t.places[c][k] < THIN && possible_place(c, k) {
                match of(k) {
                    Some(e) => places[c][k] = e.0,
                    None if t.places[c][k] == 0 => unreached.push(format!("{} place {}", w.d.clubs.name(race.clubs[c]), k + 1)),
                    None => {}
                }
            }
        }
        for k in 0..8 {
            if t.events[0][c][k] + t.events[1][c][k] < THIN && possible_event(c, k) {
                match of(n + k) {
                    Some((p, se, _)) => { let f = (1.96 * se / p).exp(); events[c][k] = Chance { p, lo: p / f, hi: (p * f).min(1.0), possible: true, leaned: true } }
                    None if events[c][k].p == 0.0 => unreached.push(format!("{} {}", w.d.clubs.name(race.clubs[c]), EVENTS[k])),
                    None => {}
                }
            }
        }
    }
    balance(&mut places);
    // Club events are sums over places, so the two can never disagree.
    let winners: f64 = events.iter().map(|e| e[WINNER].p).sum();
    for c in 0..n {
        let span = |a: usize, b: usize| places[c][a..b].iter().sum::<f64>();
        let winner = if comp == CH { events[c][WINNER].p / winners } else { 0.0 };
        let exact = [span(0, 1), span(0, 4), span(0, 6), span(0, 2), span(2, 8), winner, span(0, 2) + winner, span(n - 3, n)];
        for (e, p) in events[c].iter_mut().zip(exact).filter(|(e, _)| e.possible && e.p > 0.0) {
            let f = p / e.p;
            // Never state more certainty than counting allows.
            *e = Chance { p: p.min(1.0), lo: (e.lo * f).min(p), hi: (e.hi * f).max(p).min(1.0), ..*e };
        }
    }

    let half_events = [0, 1].map(|h| t.events[h].iter().map(|e| e.map(|k| k as f64 / t.half[h] as f64)).collect::<Vec<_>>());
    let moves: Vec<f64> = (0..n).flat_map(|c| (0..8).map(move |k| (c, k))).filter(|(c, k)| events[*c][*k].possible).map(|(c, k)| (half_events[0][c][k] - half_events[1][c][k]).abs()).collect();
    let leverage = (0..race.left.len()).map(|m| {
        let x = race.left[m];
        let mut v = vec![];
        for (side, c) in [x.h, x.a].into_iter().enumerate() {
            for k in 0..8 {
                let share = |r: usize| (t.swing[m][r][side][k] as f64 / t.result[m][r] as f64, t.result[m][r] as f64);
                let ((p, a), (q, b)) = (share(0), share(2));
                let noise = (p * (1.0 - p) / a + q * (1.0 - q) / b).sqrt();
                if (p - q).abs() > 3.0 * noise && (p - q).abs() > 1e-4 {
                    v.push((c as usize, k, p - q));
                }
            }
        }
        v.sort_by(|a, b| b.2.abs().total_cmp(&a.2.abs()));
        v
    }).collect();
    let award = |k: usize| -> Vec<Award> {
        let r = &t.race[k];
        (0..players.len()).map(|p| {
            let m = (r.sum[0][p] + r.sum[1][p]) / total;
            let se = ((r.square[p] / total - m * m).max(0.0) / total).sqrt();
            Award { top: Chance { p: m, lo: (m - 1.96 * se).max(m * 0.05), hi: (m + 1.96 * se).min(1.0), possible: true, leaned: false }, totals: r.totals[p].clone() }
        }).collect()
    };
    let half_top = [0, 1].map(|h| t.race[0].sum[h].iter().map(|x| x / t.half[h] as f64).collect::<Vec<f64>>());
    let (scorers, helpers) = (award(0), if races == 2 { award(1) } else { vec![] });
    Division {
        comp, table, places, events, points: t.points, weeks: weeks.clone(), path: t.path, leverage, brackets: t.brackets, up: t.up, down: t.down, scorers, helpers,
        halves: (moves.iter().copied().fold(0.0, f64::max), crate::util::mean(&moves)), half_events, half_top, unreached, crossed, players, engine,
    }
}

/// Scales the table of places until every club and every place adds up to one.
pub fn balance(p: &mut [Vec<f64>]) {
    for _ in 0..200 {
        for k in 0..p.len() {
            let sum: f64 = p.iter().map(|r| r[k]).sum();
            p.iter_mut().for_each(|r| r[k] /= sum);
        }
        for r in p.iter_mut() {
            let sum: f64 = r.iter().sum();
            r.iter_mut().for_each(|x| *x /= sum);
        }
    }
}

/// The simulated play-offs whose clubs and results are the most usual of all.
pub fn typical(b: &[Bracket]) -> &Bracket {
    let mut seen: HashMap<(usize, u8, u8, u8), f64> = HashMap::default();
    let key = |i: usize, t: &crate::season::Tie| (i, t.high, t.low, t.winner);
    let mut scores: HashMap<(usize, [(u8, u8); 2]), f64> = HashMap::default();
    let legs = |t: &crate::season::Tie| t.legs.map(|l| (l.2, l.3));
    for x in b {
        for (i, t) in x.iter().enumerate() {
            *seen.entry(key(i, t)).or_default() += 1.0;
            *scores.entry((i, legs(t))).or_default() += 1.0;
        }
    }
    b.iter().max_by(|x, y| {
        let s = |b: &Bracket| b.iter().enumerate().map(|(i, t)| seen[&key(i, t)].ln() + 0.2 * scores[&(i, legs(t))].ln()).sum::<f64>();
        s(x).total_cmp(&s(y))
    }).unwrap()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn deep_tails_stay_positive_and_agree_with_counting() {
        let size = 1.8;
        let t: Vec<f64> = (0..200).map(|k| ln_gamma(k as f64 + size) - ln_gamma(size) - ln_gamma(k as f64 + 1.0)).collect();
        let mut r = Rng::new(4);
        let hits = (0..200_000).filter(|_| { let l = r.gamma_mean(size, 6.0); r.poisson(l) >= 9 }).count() as f64 / 200_000.0;
        assert!((at_least(9, 6.0, size, &t) - hits).abs() < 0.004);
        assert_eq!(at_least(0, 1.0, size, &t), 1.0);
        let p = at_least(30, 1e-4, size, &t);
        assert!(p > 0.0 && p < 1e-60);
    }
    #[test]
    fn balancing_keeps_small_chances_and_makes_sums_exact() {
        let mut p = vec![vec![0.7, 0.29, 1e-12], vec![0.3, 0.4, 0.3], vec![0.0, 0.3, 0.71]];
        balance(&mut p);
        for k in 0..3 {
            assert!((p[k].iter().sum::<f64>() - 1.0).abs() < 1e-9 && (p.iter().map(|r| r[k]).sum::<f64>() - 1.0).abs() < 1e-6);
        }
        assert!(p[0][2] > 0.0 && p[0][2] < 1e-11 && p[2][0] == 0.0);
    }
    #[test]
    fn events_follow_places() {
        assert_eq!(flags(CH, 24, 21, false), [false, false, false, false, false, false, false, true]);
        assert_eq!(flags(CH, 24, 7, true), [false, false, false, false, true, true, true, false]);
        assert_eq!(flags(PL, 20, 0, false), [true, true, true, false, false, false, false, false]);
    }
}
