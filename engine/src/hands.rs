// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! Who does what in one coming match: each man's goals by way, headers, set pieces taken and
//! how he would be sent off. Learned with `craft`; which parts earned their place is
//! printed by `engine craft`.
use crate::appear::{A, G, M, Profile, S};
use crate::craft::*;
use crate::data::{CH, PL, Table};
use crate::deadball::{Dead, TAKER, Y, bends};
use crate::events::{Game, Kind, NOBODY};
use crate::matchstats::{OFF, SAVED};
use crate::roster::{self, same};
use crate::util::{HashMap, day};
use crate::world::{Plan, World};

pub struct Craft {
    pub people: People,
    usual: Usual,
    heights: [f64; GROUPS],
    /// Share of goals with a scorer: the rest are own goals, which come from none of the ways below.
    pub named: f64,
    head: Tilt,
    set: Tilt,
    /// Headers of men with shots on file: their own shots, position and height.
    heads: (crate::heads::Heads, HashMap<u32, (f64, f64)>),
    /// Earlier Premier League goals by man: (with the property, all), for headers and set-piece goals.
    own: [HashMap<u32, (f64, f64)>; 2],
    base: [[f64; GROUPS]; 2],
    /// Shots from outside the area and all shots, 2014 to 2021, and the position's share.
    far_own: HashMap<u32, (f64, f64)>,
    far_base: [f64; GROUPS],
    /// Dates of scored penalties by place in the roster.
    pens: HashMap<usize, Vec<i32>>,
    /// Weights for penalty takers, and for who assists straight from a set piece.
    pen_taker: [f64; 3],
    set_helper: [f64; 3],
    pub dead: Dead,
    /// Share of a side's goals that are penalties, by division.
    pub penalty: [f64; 2],
    /// Share of assisted goals set up straight from a corner or free kick.
    set_help: f64,
    /// Log odds that a red card is a second yellow: constant, keeper, attacker.
    second: [f64; 3],
    /// How goals and other shots are struck: [headed][technique].
    pub tech: [[[f64; 7]; 2]; 2],
    /// Share of open-play goals from a counter attack, and of foot goals with the stronger foot.
    pub counter: f64,
    /// Version 3: the value of a drawn shot, learned from a first draw.
    pub worth: Option<crate::worth::Worth>,
    pub strong: f64,
    pub free_kicks: FreeKicks,
    /// Match-to-match scatter of the headed share, in shots.
    pub scatter: f64,
    /// Yellow cards a club's opponents pick up, against what is usual.
    pub draws_cards: HashMap<u16, f64>,
}

/// One man in one match.
#[derive(Clone, Debug)]
pub struct Hand {
    /// His goals and his other shots by way; each adds up to one.
    pub goals: [f64; WAYS],
    pub shots: [f64; WAYS],
    /// Chance that a goal, or another shot, of each way is headed.
    pub goal_head: [f64; WAYS],
    pub shot_head: [f64; WAYS],
    /// Chance that a goal, or another shot, of each way not headed comes from outside the area.
    pub far: [f64; WAYS],
    pub miss_far: [f64; WAYS],
    /// Share of the side's corners, direct free kicks and penalties while he is on the pitch.
    pub takes: [f64; 3],
    /// Weight as taker of a corner from the left and from the right, and of a free kick swung in.
    pub corner: [f64; 2],
    pub cross: f64,
    /// Where he strikes free kicks from, by column of the pitch, against everybody's.
    pub columns: [f64; 5],
    /// Share of his assists that come straight from a corner or free kick.
    pub set_help: f64,
    /// Share of his sendings-off that are second yellows.
    pub second: f64,
}
impl Hand {
    pub fn headed(&self) -> f64 {
        (0..WAYS).map(|k| self.goals[k] * self.goal_head[k]).sum()
    }
    pub fn headed_shot(&self) -> f64 {
        (0..WAYS).map(|k| self.shots[k] * self.shot_head[k]).sum()
    }
    pub fn from_far(&self) -> f64 {
        (0..WAYS).map(|k| self.goals[k] * (1.0 - self.goal_head[k]) * self.far[k]).sum()
    }
    /// Goals from the run of play or a delivery, struck with the foot: where volleys and overhead kicks live.
    pub fn footed(&self) -> f64 {
        (0..DIRECT).map(|k| self.goals[k] * (1.0 - self.goal_head[k])).sum()
    }
}

/// Moves a set of chances by one shift in log odds, so that their weighted average is `want`.
pub fn move_to(p: &[f64], w: &[f64], want: f64) -> f64 {
    let all: f64 = w.iter().sum();
    let (mut lo, mut hi) = (-12.0, 12.0);
    for _ in 0..50 {
        let d = 0.5 * (lo + hi);
        let m = p.iter().zip(w).map(|(p, w)| w * sigmoid(logit(*p) + d)).sum::<f64>() / all;
        if m < want { lo = d } else { hi = d }
    }
    0.5 * (lo + hi)
}

/// Shares of the seven techniques among goals and other shots, for feet and heads. Few bicycle kicks
/// are ever tried, so goals use how often each kind is tried times how often it goes in, both shrunk.
fn techniques(games: &[Game]) -> [[[f64; 7]; 2]; 2] {
    let mut n = [[[0.0; 7]; 2]; 2];
    for g in games {
        for a in g.acts.iter().filter(|a| a.kind == Kind::Shot && a.who != NOBODY && a.mark == 0) {
            n[!a.goal as usize][a.header as usize][a.tech as usize] += 1.0;
        }
    }
    let mut out = [[[0.0; 7]; 2]; 2];
    for h in 0..2 {
        let tries: Vec<f64> = (0..7).map(|t| n[0][h][t] + n[1][h][t]).collect();
        let (all, goals) = (tries.iter().sum::<f64>(), n[0][h].iter().sum::<f64>());
        // An overhead kick is never a header and a diving header is never a foot.
        let can = |t: usize| if h == 1 { matches!(t, 0 | 4) } else { t != 4 };
        for end in 0..2 {
            let w: Vec<f64> = (0..7).map(|t| if !can(t) { 0.0 } else {
                let hit = (n[0][h][t] + 20.0 * goals / all) / (tries[t] + 20.0);
                (tries[t] + 0.5) * if end == 0 { hit } else { 1.0 - hit }
            }).collect();
            let s: f64 = w.iter().sum();
            for t in 0..7 { out[end][h][t] = w[t] / s }
        }
    }
    out
}

impl Craft {
    pub fn learn(w: &World, events: [&[Game]; 2]) -> Craft {
        let people = People::load();
        let hits: Vec<Hit> = hits().into_iter().filter(|h| h.date < w.today).collect();
        let all = shots(&people);
        let book = crate::lab::Lab::release().book();
        let tests: [Test; 2] = [headed, set_piece];
        let tilts = tests.map(|f| { let t = traits(&hits, &people, f); Tilt::fit(&t.iter().collect::<Vec<_>>(), true, true) });
        let own = tests.map(|f| {
            let mut m: HashMap<u32, (f64, f64)> = HashMap::default();
            for h in &hits {
                if let Some(y) = f(h) { let e = m.entry(h.player).or_default(); e.0 += y as u8 as f64; e.1 += 1.0 }
            }
            m
        });
        let base = tests.map(|f| shares(hits.iter().filter_map(|h| Some((people.group(h.player), f(h)?)))));
        let near = |s: &&Shot| s.player > 0 && (s.way as usize) < DIRECT && s.contact != crate::craft::HEAD;
        let mut far_own: HashMap<u32, (f64, f64)> = HashMap::default();
        for s in all.iter().filter(near) { let e = far_own.entry(s.player).or_default(); e.0 += s.far as u8 as f64; e.1 += 1.0 }

        // Penalties by man: Premier League to 2025/26 by person, this season by name.
        let mut pens: HashMap<usize, Vec<i32>> = HashMap::default();
        let by_person: HashMap<u32, usize> = w.roster.players.iter().enumerate().filter_map(|(i, p)| Some((p.transfermarkt?, i))).collect();
        for h in hits.iter().filter(|h| h.way as usize == PENALTY) {
            if let Some(i) = by_person.get(&h.player) { pens.entry(*i).or_default().push(h.date) }
        }
        let t = Table::read_if("nightly/goals.csv", |c, r| &r[c["season"]] == "2026");
        let mut count = [[0.0; 2]; 2];
        for r in &t.rows {
            let (Some(club), date, kind) = (w.d.clubs.get(t.s(r, "club")), day(t.s(r, "date_uk")).unwrap(), t.s(r, "goal_kind")) else { continue };
            if date >= w.today || kind == "own goal" { continue }
            let c = if t.s(r, "competition") == "Premier League" { PL } else { CH } as usize;
            count[c][0] += (kind == "penalty") as u8 as f64;
            count[c][1] += 1.0;
            if kind == "penalty" {
                let list: Vec<(usize, &str)> = w.roster.by_club[&club].iter().map(|i| (*i, w.roster.players[*i].name.as_str())).collect();
                match same(t.s(r, "scorer"), &list, |x| x.1) {
                    Some(x) => pens.entry(x.0).or_default().push(date),
                    None => eprintln!("penalty scorer not found: {} ({})", t.s(r, "scorer"), t.s(r, "club")),
                }
            }
        }
        let past = penalties(&book, &hits, &people);
        let of = |what: Taken, on: [bool; 3]| {
            let v: Vec<Pick<3>> = events.iter().flat_map(|g| set_pieces(g, what)).collect();
            choose(&v.iter().collect::<Vec<_>>(), on, 1.0)
        };
        let pen_taker = choose(&past.iter().collect::<Vec<_>>(), [true; 3], 1.0);
        let set_helper = of(Taken::Helped, [true, false, false]);
        let dead = Dead::learn(&w.d, [(events[1], 2015), (events[0], 2017)], &book, &hits, &w.before, 2026);
        // Penalties: the last five full seasons, moved by this season as if the past were fifty penalties.
        let recent: Vec<&Hit> = hits.iter().filter(|h| h.season >= 2021).collect();
        let usual_pen = recent.iter().filter(|h| h.way as usize == PENALTY).count() as f64 / recent.len() as f64;
        let penalty = count.map(|c| (c[0] + 50.0) / (c[1] + 50.0 / usual_pen));
        let helped: Vec<&&Hit> = recent.iter().filter(|h| h.helper > 0 && h.way as usize != PENALTY).collect();

        // Sent off: a second yellow or not, by position, all leagues on file.
        let (mut x, mut y) = (vec![], vec![]);
        for q in book.sheets.values().flatten().flat_map(|s| &s.squad).filter(|q| q.yellow > 1 || q.red > 0) {
            let g = people.group(q.player);
            x.extend([1.0, (g == 0) as u8 as f64, matches!(g, 4 | 5) as u8 as f64]);
            y.push((q.yellow > 1) as u8 as f64);
        }
        let second = crate::glm::fit(crate::glm::Link::Logit, &x, 3, &y, &vec![0.0; y.len()], &vec![1.0; y.len()], 1.0).try_into().unwrap();

        // Yellow cards their opponents picked up, against what strength and ground suggest.
        let slate = crate::backtest::slate(&w.d, crate::stack::FIRST);
        let said = crate::backtest::run_dynamic(&w.d, &slate, crate::experts::dynamic::Config::chances());
        let mut meet: HashMap<(u16, u16, i32), usize> = HashMap::default();
        for (i, x) in slate.iter().enumerate() { meet.insert((x.f.home, x.f.away, x.f.date), i); }
        let t = Table::read_if("nightly/cards.csv", |c, r| &r[c["season"]] >= "2024" && &r[c["card"]] == "yellow");
        let mut got: HashMap<(usize, usize), f64> = HashMap::default();
        for r in &t.rows {
            let (Some(c), Some(o)) = (w.d.clubs.get(t.s(r, "club")), w.d.clubs.get(t.s(r, "opponent"))) else { continue };
            let (date, home) = (day(t.s(r, "date_uk")).unwrap(), t.s(r, "venue") == "home");
            let key = if home { (c, o) } else { (o, c) };
            // The two sources can differ by a day.
            if let Some(i) = [0, 1, -1].iter().find_map(|d| meet.get(&(key.0, key.1, date + d))) { *got.entry((*i, !home as usize)).or_default() += 1.0 }
        }
        let mut habit: HashMap<u16, (f64, f64)> = HashMap::default();
        let mut level = [[0.0; 2]; 2];
        let covered: Vec<usize> = (0..slate.len()).filter(|i| { let f = slate[*i].f; f.season == 2026 || f.comp == PL && f.season >= 2024 }).collect();
        let mean = |i: usize, s: usize| w.counts.mean(crate::matchstats::YELLOWS, said[i].rates[s].exp(), said[i].rates[1 - s].exp(), s == 0, &Default::default());
        for i in &covered {
            for s in 0..2 { let c = slate[*i].f.comp as usize; level[c][0] += got.get(&(*i, s)).copied().unwrap_or(0.0); level[c][1] += mean(*i, s) }
        }
        for i in covered {
            let f = slate[i].f;
            for (s, club) in [(0, f.away), (1, f.home)] {
                let e = habit.entry(club).or_default();
                *e = (0.98 * e.0 + got.get(&(i, s)).copied().unwrap_or(0.0), 0.98 * e.1 + mean(i, s) * level[f.comp as usize][0] / level[f.comp as usize][1]);
            }
        }

        // The stronger foot, and free kicks per foul.
        let feet: Vec<bool> = hits.iter().filter(|h| (h.way as usize) < DIRECT).filter_map(|h| Some((h.contact?, people.by_id.get(&h.player)?.left?))).filter(|x| x.0 < 2).map(|(c, l)| (c == LEFT) == l).collect();
        let fouls: HashMap<_, _> = w.d.judge_rows().iter().filter(|x| x.f.comp == PL).filter_map(|x| Some(((x.f.season, x.f.home, x.f.away), x.stats?.fouls))).collect();
        let mut rows = free_kick_rows(&w.d, &fouls, events[0], 2017);
        rows.extend(free_kick_rows(&w.d, &fouls, events[1], 2015));
        let mut sides: HashMap<(u32, bool), (f64, f64)> = HashMap::default();
        for s in all.iter().filter(|s| s.premier) { let e = sides.entry((s.game, s.away)).or_default(); e.0 += (s.contact == HEAD) as u8 as f64; e.1 += 1.0 }
        let [head, set] = tilts;
        let heads = (crate::heads::Heads::learn(&all, &hits, &people), crate::heads::own(&all));
        Craft {
            heads, named: 1.0 - w.own_goals,
            usual: Usual::learn(&all, &people, |_| true), heights: heights(&people), head, set, own, base, far_own, far_base: shares(all.iter().filter(near).map(|s| (people.group(s.player), s.far))),
            pens, pen_taker, set_helper, dead, penalty, set_help: helped.iter().filter(|h| matches!(h.way as usize, CORNER | CROSS)).count() as f64 / helped.len() as f64,
            second, worth: None, tech: techniques(events[1]), counter: hits.iter().filter(|h| h.counter).count() as f64 / hits.iter().filter(|h| h.way as usize == OPEN).count() as f64,
            strong: feet.iter().filter(|x| **x).count() as f64 / feet.len() as f64, free_kicks: FreeKicks::learn(&rows), scatter: scatter(&sides.values().copied().collect::<Vec<_>>()),
            draws_cards: habit.into_iter().map(|(c, (g, e))| (c, (g + 60.0) / (e + 60.0))).collect(), people,
        }
    }

    pub fn converted(&self) -> f64 {
        self.usual.converted
    }

    fn group(&self, p: &roster::Player) -> usize {
        p.transfermarkt.and_then(|t| self.people.by_id.get(&t)).map_or(from_role(p.role), |b| b.group as usize)
    }

    pub fn left(&self, p: &roster::Player) -> bool {
        p.transfermarkt.and_then(|t| self.people.by_id.get(&t)).and_then(|b| b.left).unwrap_or(false)
    }

    /// Everyone's part for one side, in squad order.
    pub fn side(&self, w: &World, p: &Plan, s: usize) -> Vec<Hand> {
        let men: Vec<&roster::Player> = p.squad[s].iter().map(|i| &w.roster.players[*i]).collect();
        let who: &[Profile] = &p.who[s];
        // Part of the match's goals each man is there for.
        let on: Vec<f64> = who.iter().map(|q| p.clock.spells(q).iter().map(|x| x.0 * x.2).sum()).collect();
        let weights = |x: &dyn Fn(usize) -> [f64; 3], b: &[f64; 3]| -> Vec<f64> { let v: Vec<[f64; 3]> = (0..men.len()).map(x).collect(); odds(&v, b) };
        let sets = |i: usize| [set_feature(men[i].act_rate[roster::CROSSES]), set_feature(men[i].act_rate[roster::SHOTS]), 0.0];
        let pens = |i: usize| pen_row(self.pens.get(&p.squad[s][i]).into_iter().flatten().copied(), p.f.date, men[i].score_rate.max(1e-6));
        // A man's share while he plays: himself against those likely to be on with him.
        let taken = |z: Vec<f64>| -> Vec<f64> { let all: f64 = z.iter().zip(&on).map(|(z, t)| z * t).sum(); z.iter().zip(&on).map(|(z, t)| z / (z + all - z * t)).collect() };
        // Takers whose choice depends on the side of the pitch: everyone's odds from each spot.
        let foot: Vec<Option<bool>> = men.iter().map(|m| m.transfermarkt.and_then(|t| self.people.by_id.get(&t)).and_then(|b| b.left)).collect();
        let from = |kind: usize, y: f64| -> Vec<f64> {
            let v: Vec<[f64; TAKER]> = men.iter().enumerate().map(|(i, m)| {
                let e = m.transfermarkt.and_then(|t| self.dead.past.get(&t)).map_or(0.0, |e| e[(kind == 2) as usize]);
                [sets(i)[0], sets(i)[1], (e + 0.5).ln(), bends(foot[i], y)]
            }).collect();
            let z = odds(&v, &self.dead.takers[kind]);
            let all: f64 = z.iter().zip(&on).map(|(z, t)| z * t).sum();
            z.iter().map(|z| z / all).collect()
        };
        let corners = [from(0, 0.0), from(0, 68.0)];
        let columns = self.dead.columns();
        let at: Vec<Vec<f64>> = (0..5).map(|c| from(2, (Y[c] + Y[c + 1]) / 2.0)).collect();
        let strikes: Vec<f64> = (0..men.len()).map(|i| (0..5).map(|c| columns[c] * at[c][i]).sum()).collect();
        let crosses = from(1, 34.0);
        let [corner, direct, pen, help] = [taken((0..men.len()).map(|i| 0.5 * (corners[0][i] + corners[1][i])).collect()), taken(strikes.clone()), taken(weights(&pens, &self.pen_taker)), taken(weights(&sets, &self.set_helper))];

        let u = &self.usual;
        let shift = |i: usize, k: usize| {
            let (body, g) = (men[i].transfermarkt.and_then(|t| self.people.by_id.get(&t)), self.group(men[i]));
            let own = men[i].transfermarkt.and_then(|t| self.own[k].get(&t)).copied().unwrap_or_default();
            let t = Trait { season: 0, game: 0, y: false, base: self.base[k][g], own, tall: tall(body, &self.heights) };
            // Twenty shots on file or more: they told headers of later seasons better than goals and height.
            let shots = men[i].transfermarkt.and_then(|t| self.heads.1.get(&t)).copied().unwrap_or_default();
            if k == 0 && shots.1 >= 20.0 { return self.heads.0.shift(t.base, t.tall, shots) }
            [&self.head, &self.set][k].shift(&t, true, true)
        };
        let table = |way: &[[f64; WAYS]; GROUPS], rows: &[f64], cols: [f64; WAYS]| -> Vec<[f64; WAYS]> {
            let mut m: Vec<[f64; WAYS]> = (0..men.len()).map(|i| {
                let v = &way[self.group(men[i])];
                // Goals from deliveries move with his own record and height; open play takes the rest.
                let set = v[CORNER] + v[CROSS];
                let rest = v[OPEN] + set;
                let now = rest * sigmoid(logit(set / rest) + shift(i, 1));
                [rows[i] * (rest - now), rows[i] * v[CORNER] * now / set, rows[i] * v[CROSS] * now / set, on[i] * direct[i] * cols[DIRECT] + 1e-12, on[i] * pen[i] * cols[PENALTY] + 1e-12]
            }).collect();
            share_table(&mut m, rows, cols);
            m.iter().zip(rows).map(|(m, r)| m.map(|x| x / r)).collect()
        };
        let mut cols = u.side_goals;
        let open: f64 = cols[..PENALTY].iter().sum();
        let pi = self.penalty[p.f.comp as usize];
        cols[..PENALTY].iter_mut().for_each(|c| *c *= (1.0 - pi) / open);
        cols[PENALTY] = pi;
        let goal_rows: Vec<f64> = who.iter().zip(&on).map(|(q, t)| (q.share[G] * t).max(1e-15)).collect();
        let shot_rows: Vec<f64> = who.iter().zip(&on).map(|(q, t)| ((0.35 * q.share[S] + 0.65 * q.share[M]) * t).max(1e-15)).collect();
        let (goals, shots) = (table(&u.goal_way, &goal_rows, cols), table(&u.miss_way, &shot_rows, u.side_misses));
        let help_rows: Vec<f64> = who.iter().zip(&on).map(|(q, t)| (q.share[A] * t).max(1e-15)).collect();
        let mut h: Vec<[f64; 2]> = (0..men.len()).map(|i| [help_rows[i], on[i] * help[i] * self.set_help]).collect();
        share_table(&mut h, &help_rows, [1.0 - self.set_help, self.set_help]);

        (0..men.len()).map(|i| {
            let g = self.group(men[i]);
            let d = shift(i, 0);
            let heads = |p: &[[f64; WAYS]; GROUPS], usual: &[f64; WAYS], mine: &[f64; WAYS]| -> [f64; WAYS] {
                let all: f64 = usual[..DIRECT].iter().sum();
                let base: f64 = (0..DIRECT).map(|k| usual[k] * p[g][k]).sum::<f64>() / all;
                let by = move_to(&p[g][..DIRECT], &mine[..DIRECT], sigmoid(logit(base) + d));
                std::array::from_fn(|k| if k < DIRECT { sigmoid(logit(p[g][k]) + by) } else { 0.0 })
            };
            let old = men[i].transfermarkt.and_then(|t| self.far_own.get(&t)).copied().unwrap_or_default();
            let far = logit((old.0 + 25.0 * self.far_base[g]) / (old.1 + 25.0)) - logit(self.far_base[g]);
            // His record is over all his shots, so it moves goals and misses by the same step.
            let beyond = |p: &[[f64; WAYS]; GROUPS]| -> [f64; WAYS] { std::array::from_fn(|k| match k { PENALTY => 1e-9, DIRECT => p[g][k], _ => sigmoid(logit(p[g][k]) + far) }) };
            Hand {
                goals: goals[i], shots: shots[i], goal_head: heads(&u.goal_head, &u.goal_way[g], &goals[i]), shot_head: heads(&u.miss_head, &u.miss_way[g], &shots[i]),
                far: beyond(&u.goal_far), miss_far: beyond(&u.miss_far),
                takes: [corner[i], direct[i], pen[i]], corner: [corners[0][i], corners[1][i]], cross: crosses[i], columns: std::array::from_fn(|c| at[c][i] / strikes[i]), set_help: h[i][1] / help_rows[i],
                second: sigmoid(self.second[0] + self.second[1] * (g == 0) as u8 as f64 + self.second[2] * matches!(g, 4 | 5) as u8 as f64),
            }
        }).collect()
    }

    /// Yellow cards of a side against `other`, on top of what strength and its own habit give.
    pub fn against(&self, other: u16) -> f64 {
        self.draws_cards.get(&other).copied().unwrap_or(1.0)
    }
    /// Shares of goals and of other shots that are headed, over the whole side.
    pub fn heads(&self, p: &Plan, s: usize, hands: &[Hand]) -> [f64; 2] {
        let on: Vec<f64> = p.who[s].iter().map(|q| p.clock.spells(q).iter().map(|x| x.0 * x.2).sum()).collect();
        let avg = |r: &dyn Fn(&Profile) -> f64, v: &dyn Fn(&Hand) -> f64| { let w: Vec<f64> = p.who[s].iter().zip(&on).map(|(q, t)| r(q) * t).collect(); w.iter().zip(hands).map(|(w, h)| w * v(h)).sum::<f64>() / w.iter().sum::<f64>() };
        [self.named * avg(&|q| q.share[G], &|h| h.headed()), avg(&|q| 0.35 * q.share[S] + 0.65 * q.share[M], &|h| h.headed_shot())]
    }
    /// Shares of a side's goals, and of its other shots, by way.
    pub fn ways(&self) -> ([f64; WAYS], [f64; WAYS]) {
        (self.usual.side_goals.map(|x| x * self.named), self.usual.side_misses)
    }
    /// Shares of goals and of other shots struck straight from a free kick.
    pub fn struck(&self) -> [f64; 2] {
        [self.usual.side_goals[DIRECT] * self.named, self.usual.side_misses[DIRECT]]
    }
    /// Chance that a goal that is not a penalty or free kick at goal, and did not come straight from a
    /// delivery, has a helper: over all goals the share is then `helped`.
    pub fn passed(&self, comp: usize, helped: f64) -> f64 {
        let u = &self.usual.side_goals;
        let open: f64 = u[..PENALTY].iter().sum();
        let part = |k: usize| u[k] / open * (1.0 - self.penalty[comp]);
        let straight = (part(CORNER) + part(CROSS)) * self.straight(helped);
        ((helped - straight) / (part(OPEN) + part(CORNER) + part(CROSS) - straight)).clamp(0.0, 1.0)
    }
    /// Chance that a goal from a corner or free kick was scored straight from the delivery.
    pub fn straight(&self, helped: f64) -> f64 {
        // Set-piece assists are a share of assisted goals.
        (self.set_help * helped / (self.usual.side_goals[CORNER] + self.usual.side_goals[CROSS])).min(1.0)
    }
    pub fn describe(&self) {
        println!("penalties per goal {:.3?}, converted {:.3}, straight from set pieces {:.3} of assists, second yellow {:.2?}", self.penalty, self.converted(), self.set_help, self.second);
        println!("free kicks {:?}, headed scatter {}, counters {:.3}, stronger foot {:.3}", self.free_kicks, self.scatter, self.counter, self.strong);
        println!("side goals by way {:.3?}, other shots {:.3?}", self.usual.side_goals, self.usual.side_misses);
        for (g, n) in GROUP.iter().enumerate() { println!("   {n:<30} goals {:.3?} headed {:.3}", self.usual.goal_way[g], self.usual.headed(g)) }
        println!("struck, goals: foot {:.4?} head {:.4?}", self.tech[0][0], self.tech[0][1]);
        let _ = (SAVED, OFF);
    }
}
