// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! Everything learned, as of one morning, ready to forecast the rest of the season.
use crate::appear::{Y, Clock, Judge, Profile, share_out};
use crate::backtest::{Said, run_dynamic, slate};
use crate::data::{CH, Dataset, Fixture, PL, Table};
use crate::events;
use crate::experts::dynamic::{Config, Dynamic};
use crate::history::premier_squads;
use crate::inplay::{Anatomy, Match, Reactions, moments};
use crate::able::Able;
use crate::lineups::{self, Chances};
use crate::matchstats::{self, Ball, Counts, FOULS, KINDS, OFF, SAVED, YELLOWS, habit, scripts};
use crate::pitch::Territory;
use crate::ratings::{self, COUNTS};
use crate::roster::{self, Roster, eleven};
use crate::score::Grid;
use crate::coverage::targets;
use crate::facts::Book;
use crate::lab::Lab;
use crate::model::{Model, Snapshot};
use crate::outlook::race;
use crate::score::{POISSON, Shape};
use crate::shape::Shapes;
use crate::stack::FIRST;
use crate::subs::{self, Laws};
use crate::util::HashMap;

pub struct World {
    pub d: Dataset,
    pub today: i32,
    /// The filter whose covariance says how unsure strengths are.
    pub slow: Dynamic,
    /// Per division: log rates by match on the list, by pairing, and by pairing at a neutral ground.
    /// Log rates as the season engine needs them: its average over drawn strengths gives the match chances.
    pub targets: [Targets; 2],
    /// Log rates of the match forecast itself, by remaining match.
    pub plain: [Vec<[f64; 2]>; 2],
    pub elevens: crate::xi::Elevens,
    /// Shape of the goal counts this season.
    pub shape: Shape,
    /// The match model of each division as of this morning, ready to be carried forward.
    pub mornings: [Snapshot<'static>; 2],
    pub react: Reactions,
    pub counts: Counts,
    pub ball: Ball,
    pub clock: Clock,
    pub judge: Judge,
    /// Our counts put on the scale of the event data the ratings were learned from.
    pub to_events: [[f64; COUNTS]; 4],
    pub roster: Roster,
    pub dated: Chances,
    pub totals: Chances,
    pub able: Able,
    /// Who comes off and on, at each division's own level; share of men hurt with nothing lasting.
    pub laws: [Laws; 2],
    pub minor: f64,
    /// Log-odds that each man lasts a match he starts, from his own past starts.
    pub lasts: Vec<f64>,
    pub habits: HashMap<u16, [f64; KINDS]>,
    pub shapes: Shapes,
    pub territory: Territory,
    /// Real shot places: goals, saved, off target.
    pub shots: [Vec<crate::pitch::Place>; 3],
    pub roles: Vec<(usize, &'static str, Vec<f64>, f64)>,
    /// Share of goals that are own goals, and that have a helper.
    pub own_goals: f64,
    pub helped: f64,
    /// Log scoring rates forecast for past Premier League matches, by season, home and away.
    pub before: HashMap<(u16, u16, u16), [f64; 2]>,
}

/// One match still to be played.
#[derive(Clone)]
pub struct Plan {
    pub id: String,
    pub f: Fixture,
    pub rates: [f64; 2],
    pub grid: Grid,
    pub anatomy: Anatomy,
    pub squad: [Vec<usize>; 2],
    pub who: [Vec<Profile>; 2],
    pub clock: Clock,
    /// What the laws of substitution know of each man, and when he goes off if he starts.
    pub men: [Vec<subs::Man>; 2],
    pub off_at: [Vec<[f32; 91]>; 2],
    /// Chance that each man can play at all.
    pub free: [Vec<f64>; 2],
    /// The outfield men of either side with their places, to be drawn together with the formation.
    pub xi: [Option<std::sync::Arc<crate::xi::Eleven>>; 2],
    /// Only after the team sheet is out.
    pub named: [Option<Named>; 2],
}
/// The eleven on the team sheet, as places in the squad with the goalkeeper first, and the chance of each formation given these men.
#[derive(Clone, Debug)]
pub struct Named { pub eleven: Vec<usize>, pub forms: Vec<f64>, pub bench: bool }
/// Chance that a named man drops out before kick-off. No source counts these, so it is a stated guess, small enough to
/// move nothing else; the rest of the squad shares his place.
const WARM: f64 = 0.002;
/// One side of a team sheet: men by their number in the roster; the bench and the formation only if somebody wrote them down.
#[derive(Clone, Debug, Default)]
pub struct OnSheet { pub eleven: Vec<usize>, pub bench: Option<Vec<usize>>, pub formation: Option<usize> }
impl Plan {
    /// Eleven starters of side `s`, the goalkeeper first, and the formation they were drawn with.
    /// `start`: chances after men ruled out; the drawn side is worked out again when any are.
    pub fn starters(&self, w: &World, s: usize, start: &[f64], r: &mut crate::util::Rng) -> (Vec<usize>, Option<usize>) {
        if let Some(n) = &self.named[s] { return (n.eleven.clone(), Some(r.pick(&n.forms))) }
        let role = |i: usize| self.who[s][i].role;
        let Some(xi) = &self.xi[s] else { return (subs::starters(&role, start, r), None) };
        let keepers: Vec<usize> = (0..start.len()).filter(|i| role(*i) == 0).collect();
        let mut v = vec![keepers[r.pick(&keepers.iter().map(|i| start[*i] + 1e-12).collect::<Vec<_>>())]];
        let same = (0..start.len()).all(|i| role(i) == 0 || start[i] == self.who[s][i].start);
        let (f, ten) = if same { xi.drawer().draw(r) } else { w.eleven(self, s, start).drawer().draw(r) };
        v.extend(ten);
        (v, Some(f))
    }
    /// The men of side `s` with the eleven drawn: each of the others is on the bench only if he can play.
    /// `lost`: how often each is ruled out in drawn seasons; empty outside them.
    pub fn bench(&self, s: usize, men: &[subs::Man], xi: &[usize], lost: &[f64], r: &mut crate::util::Rng) -> Vec<subs::Man> {
        let mut v = men.to_vec();
        for i in (0..v.len()).filter(|i| !xi.contains(i)) {
            let up = lost.get(i).map_or(1.0, |b| 1.0 / (1.0 - b));
            let (start, free) = ((self.who[s][i].start * up).min(self.who[s][i].start.max(0.99)), (self.free[s][i] * up).min(1.0));
            if r.f() >= (free - start) / (1.0 - start) { v[i].there = 0.0 }
        }
        // There is always a goalkeeper on the bench, if the club has another who is not ruled out.
        let spare = |v: &[subs::Man], i: usize| v[i].role == 0 && !xi.contains(&i) && v[i].there > 0.0;
        if !(0..v.len()).any(|i| spare(&v, i)) {
            if let Some(i) = (0..v.len()).filter(|i| spare(men, *i)).max_by(|a, b| self.free[s][*a].total_cmp(&self.free[s][*b])) { v[i].there = men[i].there }
        }
        v
    }
}

/// Log rates by match, by [home][away], and by [home][away] at a neutral ground.
pub type Targets = (Vec<[f64; 2]>, Vec<[f64; 2]>, Vec<[f64; 2]>);

/// Log value of each Premier League squad now, against the division, from the current squad lists.
/// The value file ends before the season and misses many players of promoted clubs. A club with
/// under 85% of its minutes valued gets the usual value of a promoted club instead of a low sum.
///
/// Version 2 was released with squads that still held men lent or sold to another club. Version 3
/// leaves them out (`true_squads`); the goal model itself is the same.
fn squad_values(lab: &Lab, d: &Dataset, r: &Roster, b: &Book, today: i32, true_squads: bool) -> HashMap<u16, f64> {
    let mut known: Vec<(u16, Option<f64>)> = r.by_club.iter().filter(|(c, _)| d.registry[**c as usize].competition == "Premier League").map(|(c, squad)| {
        let men: Vec<(f64, Option<f64>)> = squad.iter().map(|i| &r.players[*i]).filter(|p| !p.left && !(true_squads && p.away.is_some())).map(|p| (p.nineties, p.transfermarkt.and_then(|t| b.worth(t, today)))).collect();
        let share = men.iter().filter(|m| m.1.is_some()).map(|m| m.0).sum::<f64>() / men.iter().map(|m| m.0).sum::<f64>();
        let mut v: Vec<f64> = men.iter().filter_map(|m| m.1).collect();
        v.sort_by(|a, b| b.total_cmp(a));
        (*c, (share >= 0.85 && v.len() >= 11).then(|| v.iter().take(16).sum::<f64>().ln()))
    }).collect();
    known.sort_by_key(|x| x.0);
    let usual = promoted_value(lab, b);
    let missing = known.iter().filter(|x| x.1.is_none()).count() as f64;
    // The division's average, with each missing club standing `usual` away from it.
    let level = (known.iter().filter_map(|x| x.1).sum::<f64>() + missing * usual) / (known.len() as f64 - missing);
    known.into_iter().map(|(c, x)| {
        if std::env::var("VALUES").is_ok() {
            println!("squad value {:<26} {:+.2}{}", d.clubs.name(c), x.map_or(usual, |x| x - level), if x.is_none() { " (usual for a promoted club)" } else { "" });
        }
        (c, x.map_or(usual, |x| x - level))
    }).collect()
}
/// Average value of clubs new to the Premier League against the division, on 26 December of past seasons.
fn promoted_value(lab: &Lab, b: &Book) -> f64 {
    let clubs = |y: u16| { let mut v: Vec<u16> = lab.lands[0].d.season_slate(y, PL).iter().map(|x| x.0.home).collect(); v.sort(); v.dedup(); v };
    let v: Vec<f64> = (2014..=2025).flat_map(|y| {
        let (now, before) = (clubs(y), clubs(y - 1));
        let today = crate::util::day(&format!("{y}-12-26")).unwrap();
        let value = crate::model::values(b, 0, PL, &now, today);
        now.into_iter().filter(move |c| !before.contains(c)).filter_map(move |c| value.get(&c).copied()).collect::<Vec<_>>()
    }).collect();
    crate::util::mean(&v)
}

/// How far the men counted at two clubs moved the frozen model's forecasts.
pub fn squads_effect() {
    let d = Dataset::load();
    let today = d.last_day() + 1;
    let lab = Lab::release();
    let (model, (book, roster)) = rayon::join(|| Model::fit(&lab), || (lab.book(), roster::load(&d, today)));
    let v = [false, true].map(|t| squad_values(&lab, &d, &roster, &book, today, t));
    println!("log squad value against the division, as frozen and with one club per man:");
    let mut clubs: Vec<u16> = v[0].keys().copied().collect();
    clubs.sort_by(|a, b| (v[0][a] - v[1][a]).abs().total_cmp(&(v[0][b] - v[1][b]).abs()).reverse());
    for c in &clubs { println!("   {:<26} {:+.3} {:+.3} ({:+.3})", d.clubs.name(*c), v[0][c], v[1][c], v[1][c] - v[0][c]) }
    let (race, _) = race(&d, today, PL);
    let mut fixtures: Vec<Fixture> = d.as_of(today).matches().iter().map(|m| m.f).chain(d.upcoming.iter().map(|x| x.1)).filter(|f| f.season == 2026 && f.comp == PL && !f.playoff).collect();
    fixtures.sort_by_key(|f| (f.date, f.home));
    let t = v.map(|v| { let s = Snapshot::take(&model, &lab, 0, 2026, &race, &fixtures, v); targets(&race, 2026, &|f, a| s.say(f, a)).0 });
    let shape = model.shapes[&2026];
    let p = |x: [f64; 2]| Grid::of(x[0].exp(), x[1].exp(), shape).outcome();
    let (mut rate, mut win) = (vec![], vec![]);
    for ((a, b), m) in t[0].iter().zip(&t[1]).zip(&race.left) {
        for s in 0..2 { rate.push((((b[s] - a[s]).exp() - 1.0).abs() * 100.0, m)) }
        let (x, y) = (p(*a), p(*b));
        win.push(((0..3).map(|k| (x[k] - y[k]).abs()).fold(0.0, f64::max) * 100.0, m));
    }
    for (name, mut q, unit) in [("scoring rates", rate, "%"), ("win, draw or loss chances", win, " points")] {
        q.sort_by(|a, b| a.0.total_cmp(&b.0));
        let (n, top) = (q.len(), q.last().unwrap());
        println!("{name}: moved {:.2}{unit} on average, {:.2} at the 95th percentile, {:.2} at most ({} v {})", q.iter().map(|x| x.0).sum::<f64>() / n as f64, q[n * 95 / 100].0, top.0, d.clubs.name(race.clubs[top.1.h as usize]), d.clubs.name(race.clubs[top.1.a as usize]));
    }
}

/// For a check of the export only: with ENGINE_NUDGE set, every club's attack and the goal level of the
/// division are moved a little. A file that does not move with them carries a number from another path.
fn nudge(s: &mut Snapshot) {
    let Some(size) = std::env::var("ENGINE_NUDGE").ok().and_then(|x| x.parse::<f64>().ok()) else { return };
    for f in &mut s.filters {
        let n = f.clubs;
        for c in 0..n { f.x[c] += size * (c as f64 * 1.7).sin() }
        for c in 0..3 { f.x[2 * n + c] += size }
    }
}

impl World {
    pub fn learn(d: Dataset, today: i32) -> World {
        let slate = slate(&d, FIRST);
        let ((said, mornings, targets, (dated, totals), shape, able, (laws, minor, lasts)), ((bomb, squads), (roster, shapes))) = rayon::join(
            || {
                let lab = Lab::release();
                let (model, (book, roster)) = rayon::join(|| if crate::release::as_v2() { Model::fit(&lab) } else { crate::goal3::fit(&lab) }, || (lab.book(), roster::load(&d, today)));
                // Matches the model does not cover (a Championship season without a lead-in) keep one filter's view.
                let mut said = run_dynamic(&d, &slate, Config::chances());
                let known: HashMap<(u16, u8, u16, u16), [f64; 2]> = lab.keys.iter().zip(&model.rates).filter(|(k, _)| k.land == 0).map(|(k, r)| { let f = lab.slate(k).f; ((f.season, f.comp, f.home, f.away), *r) }).collect();
                for (x, y) in slate.iter().zip(&mut said) {
                    if let Some(r) = known.get(&(x.f.season, x.f.comp, x.f.home, x.f.away)) {
                        *y = Said { rates: *r, rho: POISSON.rho, var: 0.0 };
                    }
                }
                let chances = lineups::learn(&book, 2026);
                let rec = crate::health::Records::load();
                let able = Able::new(&d, &roster, &rec, crate::health::Learned::new(&book, &rec, 2026), today);
                let laws = {
                    let sides = subs::load(2020);
                    let (stays, known) = (subs::stays(&book), chances.0.clone());
                    let lasts = roster.players.iter().map(|p| subs::lasts(&stays, p.transfermarkt.unwrap_or(0), p.role, today)).collect::<Vec<f64>>();
                    let minor = subs::minor(&book, &rec, &able.know.model, &sides, 2020..2026);
                    (subs::learn(&book, &rec, &known, &sides, 2026), minor, lasts)
                };
                let value = squad_values(&lab, &d, &roster, &book, today, !crate::release::as_v2());
                // Kept to the end of the run, so the mornings can be carried forward.
                let model: &'static Model = Box::leak(Box::new(model));
                let mut mornings = vec![];
                let targets = [PL, CH].map(|comp| {
                    let (race, _) = race(&d, today, comp);
                    let mut fixtures: Vec<Fixture> = d.as_of(today).matches().iter().map(|m| m.f).chain(d.upcoming.iter().map(|x| x.1)).filter(|f| f.season == 2026 && f.comp == comp && !f.playoff).collect();
                    fixtures.sort_by_key(|f| (f.date, f.home));
                    let mut s = Snapshot::take(model, &lab, 0, 2026, &race, &fixtures, if comp == PL { value.clone() } else { HashMap::default() });
                    if !crate::release::as_v2() { s.filters = crate::goal3::filters(&d, today, &fixtures, crate::goal3::V3) }
                    nudge(&mut s);
                    let t = targets(&race, 2026, &|f, a| s.say(f, a));
                    mornings.push(s);
                    t
                });
                (said, mornings, targets, chances, model.shapes[&2026], able, laws)
            },
            || rayon::join(|| (events::statsbomb(), premier_squads(&d.clubs)), || (roster::load(&d, today), Shapes::load(&d.clubs))),
        );
        let slow = mornings[0].filters[0].clone();
        let mut targets: [Targets; 2] = targets;
        let plain = [0, 1].map(|i| targets[i].0.clone());
        if !crate::release::as_v2() {
            for (i, comp) in [PL, CH].into_iter().enumerate() { targets[i].0 = crate::centre::centre(&slow, &race(&d, today, comp).0, crate::outlook::SPREAD, &plain[i], shape) }
        }
        let mornings = mornings.try_into().ok().unwrap();
        let m = moments(&d);
        let react = Reactions::learn(&slate, &said, &m, |_| true);
        let counted = matchstats::rows(&d, &slate, &said, &m);
        let counts = matchstats::learn(&counted, 2026);
        let mut seen = matchstats::passes(&d, &bomb, 2015, &slate, &said, &counted);
        seen.extend(matchstats::passes(&d, &events::wyscout(), 2017, &slate, &said, &counted));
        let ball = Ball::learn(&seen, !crate::release::as_v2());
        let (rated, _) = ratings::cross_fit(&bomb, react.red_cost());
        let judge = Judge::learn(&bomb, &rated.iter().collect::<Vec<_>>(), react.red_cost());
        let mut to_events = [[1.0; COUNTS]; 4];
        for r in 0..4 {
            for (k, a) in [(ratings::TACKLES, roster::TACKLES), (ratings::INTERCEPTIONS, roster::INTERCEPTIONS), (ratings::FOULS, roster::FOULS), (ratings::CROSSES, roster::CROSSES)] {
                to_events[r][k] = (judge.usual[r][k] / roster.usual_acts[r][a]).clamp(0.2, 5.0);
            }
        }
        // Club habits this season: what happened over what strength and the course of matches suggest.
        let mut want: HashMap<u16, ([f64; KINDS], f64)> = HashMap::default();
        for (x, y) in slate.iter().zip(&said).filter(|(x, _)| x.f.season == 2026) {
            let Some(mo) = m.get(&(x.f.season, x.f.home, x.f.away)) else { continue };
            let sc = scripts(&mo.goals, &mo.reds);
            for s in 0..2 {
                let e = want.entry(if s == 0 { x.f.home } else { x.f.away }).or_default();
                for k in 0..KINDS {
                    e.0[k] += counts.mean(k, y.rates[s].exp(), y.rates[1 - s].exp(), s == 0, &sc[s]);
                }
                e.1 += 1.0;
            }
        }
        let mut got: HashMap<u16, [f64; KINDS]> = HashMap::default();
        for p in roster.players.iter().filter(|p| p.acts.is_some()) {
            let (a, e) = (p.acts.unwrap(), got.entry(p.club).or_default());
            e[SAVED] += (a[roster::ON_TARGET] - p.goals as f64).max(0.0);
            e[OFF] += a[roster::SHOTS] - a[roster::ON_TARGET];
            e[FOULS] += a[roster::FOULS];
        }
        let t = Table::read_if("nightly/cards.csv", |c, r| &r[c["season"]] == "2026" && &r[c["card"]] == "yellow");
        for r in &t.rows {
            if let Some(c) = d.clubs.get(t.s(r, "club")) {
                got.entry(c).or_default()[YELLOWS] += 1.0;
            }
        }
        let comp_of = |c: u16| if d.registry[c as usize].competition == "Premier League" { PL } else { CH };
        // Championship cards are known only this season, so the division's level is set from it first.
        let level: f64 = { let v = |f: &dyn Fn(u16) -> f64| want.keys().filter(|c| comp_of(**c) == CH).map(|c| f(*c)).sum::<f64>(); v(&|c| got.get(&c).map_or(0.0, |g| g[YELLOWS])) / v(&|c| want[&c].0[YELLOWS]) };
        let habits = want.iter().map(|(c, (w, n))| {
            let g = got.get(c).copied().unwrap_or_default();
            let known: &[usize] = if comp_of(*c) == PL { &[SAVED, OFF, FOULS, YELLOWS] } else { &[YELLOWS] };
            let mut h = [1.0; KINDS];
            for k in known {
                let l = if comp_of(*c) == CH { level } else { 1.0 };
                h[*k] = l * habit(*k, g[*k], w[*k] * l, *n);
            }
            (*c, h)
        }).collect();
        let g = Table::read_if("nightly/goals.csv", |c, r| &r[c["season"]] == "2026");
        let own = g.rows.iter().filter(|r| g.s(r, "goal_kind") == "own goal").count() as f64;
        let premier = g.rows.iter().filter(|r| g.s(r, "competition") == "Premier League").count() as f64;
        let assists: u32 = roster.players.iter().filter_map(|p| p.assists).sum();
        // Changes per side so far this season, from appearances less starts.
        let laws = [PL, CH].map(|c| {
            let v: Vec<_> = roster.players.iter().filter(|p| p.comp == c).filter_map(|p| p.so_far).collect();
            let sides = v.iter().map(|s| s.starts).sum::<f64>() / 11.0;
            let own = laws.settle(v.iter().map(|s| s.appearances - s.starts).sum::<f64>() / sides, &react);
            eprintln!("changes per side so far {:.2}, the laws alone {:.2}, level {:+.3}", v.iter().map(|s| s.appearances - s.starts).sum::<f64>() / sides, laws.usual(&react), own.level);
            own
        });
        let elevens = crate::xi::Elevens::load(2026, &shapes.names);
        World {
            elevens, laws, minor, lasts,
            before: slate.iter().zip(&said).filter(|(x, _)| x.f.comp == PL).map(|(x, y)| ((x.f.season, x.f.home, x.f.away), y.rates)).collect(),
            own_goals: own / g.rows.len() as f64, helped: assists as f64 / premier, clock: Clock::learn(&squads, 2023..=2025),
            territory: Territory::learn(&d, &bomb, 2015, &slate, &said), roles: crate::pitch::roles(&bomb), shots: crate::pitch::shots(&bomb),
            d, today, slow, targets, shape, mornings, react, counts, ball, judge, to_events, roster, dated, totals, able, habits, shapes, plain,
        }
    }

    /// The manager in charge now, by the latest spell on record.
    pub fn manager(&self, club: u16) -> Option<&str> {
        self.d.spells.iter().rev().find(|s| s.club == club).map(|s| s.manager.as_str())
    }

    /// Every remaining match, in kick-off order, with both squads filled in.
    pub fn plans(&self) -> Vec<Plan> {
        self.plan(true)
    }
    /// The same for the scoring and assist races, where the injury model did not prove itself.
    pub fn race_plans(&self) -> Vec<Plan> {
        self.plan(false)
    }
    fn plan(&self, fitness: bool) -> Vec<Plan> {
        use rayon::prelude::*;
        let mut rate: HashMap<(u16, u16), [f64; 2]> = HashMap::default();
        for (comp, t) in [PL, CH].into_iter().zip(&self.plain) {
            let (r, _) = race(&self.d, self.today, comp);
            rate.extend(r.left.iter().zip(t).map(|(m, x)| ((r.clubs[m.h as usize], r.clubs[m.a as usize]), *x)));
        }
        let mut list: Vec<&(String, Fixture)> = self.d.upcoming.iter().collect();
        list.sort_by_key(|x| (x.1.date, x.1.comp, x.1.home));
        let mut next: HashMap<u16, f64> = HashMap::default();
        let jobs: Vec<(&(String, Fixture), [f64; 2])> = list.into_iter().map(|x| {
            let mut step = |c: u16| { let e = next.entry(c).or_default(); *e += 1.0; *e };
            let a = [step(x.1.home), step(x.1.away)];
            (x, a)
        }).collect();
        jobs.par_iter().map(|((id, f), ahead)| self.one(id, f, rate[&(f.home, f.away)].map(f64::exp), *ahead, fitness, None)).collect()
    }
    /// The same match once the elevens are known: new scoring rates, these men from the start, the rest from the bench or not at all.
    pub fn sheeted(&self, p: &Plan, rates: [f64; 2], sheet: &[OnSheet; 2]) -> Plan {
        let ahead = [p.f.home, p.f.away].map(|c| self.d.upcoming.iter().filter(|x| x.1.home == c || x.1.away == c).filter(|x| (x.1.date, x.1.comp, x.1.home) <= (p.f.date, p.f.comp, p.f.home)).count() as f64);
        self.one(&p.id, &p.f, rates, ahead, true, Some((p, sheet)))
    }
    fn one(&self, id: &str, f: &Fixture, rates: [f64; 2], ahead: [f64; 2], fitness: bool, sheet: Option<(&Plan, &[OnSheet; 2])>) -> Plan {
        {
            let grid = Grid::of(rates[0], rates[1], self.shape);
            let anatomy = Match::new(&self.react, rates).anatomy(&grid);
            let clock = self.clock.clone().with_goals(&anatomy.by_minute);
            // A man who cannot be there that day is not on the list at all.
            let squad = [f.home, f.away].map(|c| self.roster.by_club[&c].iter().copied().filter(|i| {
                let on = sheet.and_then(|x| x.1.iter().find(|s| s.eleven.contains(i) || s.bench.as_ref().is_some_and(|b| b.contains(i))));
                // With the bench known nobody else can play; without it anyone who is there can.
                on.is_some() || self.able.here(*i, f.date) > 0.0 && !sheet.is_some_and(|x| x.1[(c != f.home) as usize].bench.is_some())
            }).collect::<Vec<_>>());
            let who = [0, 1].map(|s| self.profiles([f.home, f.away][s], &squad[s], ahead[s], f.date, fitness, &clock, -(1.0 - anatomy.red[s]).ln(), sheet.map(|x| &x.1[s])));
            let mut free = [0, 1].map(|s| self.free(&squad[s], ahead[s], f.date, fitness));
            if let Some((_, on)) = sheet {
                // Named men play; with the bench known, nobody else can.
                for s in 0..2 { for (i, q) in squad[s].iter().zip(&mut free[s]) {
                    if on[s].eleven.contains(i) { *q = 1.0 } else if let Some(b) = &on[s].bench { *q = b.contains(i) as u8 as f64 }
                } }
            }
            let named = [0, 1].map(|s| sheet.map(|(before, on)| self.named(before, s, &squad[s], &on[s])));
            let mut p = Plan { id: id.to_string(), f: *f, rates, grid, anatomy, squad, who, clock, men: Default::default(), off_at: Default::default(), free, xi: Default::default(), named };
            if sheet.is_none() && fitness && !crate::release::as_v2() {
                for s in 0..2 { let start: Vec<f64> = p.who[s].iter().map(|q| q.start).collect(); p.xi[s] = Some(self.eleven(&p, s, &start).into()) }
            }
            if fitness { for s in 0..2 { self.changes(&mut p, s) } }
            p
        }
    }
    /// The goalkeeper first, and how likely each formation is now that the ten others are known.
    fn named(&self, before: &Plan, s: usize, squad: &[usize], on: &OnSheet) -> Named {
        let role = |i: usize| self.roster.players[i].role;
        let mut men = on.eleven.clone();
        men.sort_by_key(|i| role(*i) > 0);
        assert!(men.len() == 11 && role(men[0]) == 0 && role(men[1]) > 0, "a side is one goalkeeper and ten others");
        let ten: Vec<(Option<u32>, u8, f64)> = men[1..].iter().map(|i| (self.roster.players[*i].transfermarkt, role(*i), 1.0)).collect();
        let n = self.shapes.names.len();
        let forms = match on.formation {
            Some(k) => (0..n).map(|i| (i == k) as u8 as f64).collect(),
            None => before.xi[s].as_ref().unwrap().given(&self.elevens.places(&ten), n),
        };
        Named { eleven: men.iter().map(|i| squad.iter().position(|x| x == i).expect("a named man is in the squad")).collect(), forms, bench: on.bench.is_some() }
    }

    /// The outfield men of side `s` and its formations, made ready to be drawn together. Chances that
    /// no longer add up to ten, because men are out, are moved up together first.
    pub fn eleven(&self, p: &Plan, s: usize, start: &[f64]) -> crate::xi::Eleven {
        let (men, forms) = self.lined([p.f.home, p.f.away][s], &p.squad[s], start);
        self.elevens.side(&men, &forms)
    }
    /// Outfield men of a squad as (index, place, chance to start), adding up to ten, and the club's formations.
    fn lined(&self, club: u16, squad: &[usize], start: &[f64]) -> (Vec<(usize, u8, f64)>, Vec<(usize, String, f64)>) {
        let field: Vec<usize> = (0..start.len()).filter(|i| self.roster.players[squad[*i]].role > 0 && start[*i] > 0.0).collect();
        let at = |d: f64, i: usize| { let p = start[i].clamp(1e-9, 1.0 - 1e-9); 1.0 / (1.0 + (1.0 - p) / p * (-d).exp()) };
        let sum = |d: f64| field.iter().map(|i| at(d, *i)).sum::<f64>();
        let mut d = 0.0;
        if (sum(0.0) - 10.0).abs() > 1e-4 {
            let (mut lo, mut hi) = (-12.0, 12.0);
            for _ in 0..50 { d = (lo + hi) / 2.0; if sum(d) < 10.0 { lo = d } else { hi = d } }
        }
        let men: Vec<(Option<u32>, u8, f64)> = field.iter().map(|i| { let q = &self.roster.players[squad[*i]]; (q.transfermarkt, q.role, at(d, *i)) }).collect();
        let place = self.elevens.places(&men);
        let manager = self.manager(club).map(crate::util::plain).unwrap_or_default();
        let (q, _, _) = self.shapes.chances(club, &manager, self.today, true);
        let forms = q.into_iter().enumerate().map(|(k, x)| (k, self.shapes.names[k].clone(), x)).collect();
        (field.iter().zip(&men).zip(&place).map(|((i, m), g)| (*i, *g, m.2)).collect(), forms)
    }

    pub fn chances(&self, club: u16, squad: &[usize], ahead: f64, date: i32, fitness: bool) -> Vec<(f64, f64)> {
        let free = self.free(squad, ahead, date, fitness);
        let mut raw: Vec<(f64, f64)> = squad.iter().map(|i| self.able.raw(&self.roster.players[*i], *i, ahead, date, (&self.dated, &self.totals), fitness)).collect();
        let out = eleven(&self.roster, squad, raw.clone(), &free);
        if crate::release::as_v2() { return out }
        // Men compete for the places the formations have; then the same sums are met again.
        let (men, forms) = self.lined(club, squad, &out.iter().map(|x| x.0).collect::<Vec<_>>());
        for (i, p) in self.elevens.fitted(&men, &forms) { raw[i].0 = p }
        eleven(&self.roster, squad, raw, &free)
    }
    /// Chance that each man can play: the same numbers the availability file gives.
    pub fn free(&self, squad: &[usize], ahead: f64, date: i32, fitness: bool) -> Vec<f64> {
        squad.iter().map(|i| { let p = &self.roster.players[*i]; self.able.free(p, *i, ahead, date, if p.comp == PL { &self.dated.out } else { &self.totals.out }, fitness) }).collect()
    }
    fn profiles(&self, club: u16, squad: &[usize], ahead: f64, date: i32, fitness: bool, clock: &Clock, reds: f64, sheet: Option<&OnSheet>) -> Vec<Profile> {
        let mut chance = self.chances(club, squad, ahead, date, fitness);
        if let Some(on) = sheet {
            let keeper = |i: &usize| self.roster.players[*i].role == 0;
            let others = [false, true].map(|k| squad.iter().filter(|i| keeper(i) == k && !on.eleven.contains(i)).count().max(1) as f64);
            for (i, q) in squad.iter().zip(&mut chance) {
                if on.eleven.contains(i) { *q = (1.0 - WARM, 0.01) } else { q.0 = WARM * if keeper(i) { 1.0 / others[1] } else { 10.0 / others[0] }; q.1 = q.1.max(1e-3) }
            }
        }
        let mut out: Vec<Profile> = squad.iter().zip(&chance).map(|(i, (start, enter))| {
            let p = &self.roster.players[*i];
            Profile { role: p.role, start: *start, enter: *enter, lasts: p.lasts.clamp(0.02, 0.995), rate: [roster::TACKLES, roster::INTERCEPTIONS, roster::CROSSES].map(|k| p.act_rate[k]), ..Default::default() }
        }).collect();
        let per90 = self.per90(squad);
        self.share(&mut out, &per90, squad, clock, reds);
        out
    }
    fn per90(&self, squad: &[usize]) -> Vec<[f64; 6]> {
        squad.iter().map(|i| {
            let p = &self.roster.players[*i];
            let on = p.act_rate[roster::ON_TARGET];
            [p.score_rate, p.help_rate, (on - p.score_rate).max(0.25 * on) + 1e-4, (p.act_rate[roster::SHOTS] - on).max(0.0) + 1e-4, p.act_rate[roster::FOULS] + 1e-3, p.yellow_rate]
        }).collect()
    }
    fn share(&self, out: &mut [Profile], per90: &[[f64; 6]], squad: &[usize], clock: &Clock, reds: f64) {
        share_out(out, per90, [1.0 - self.own_goals, self.helped, 1.0, 1.0, 1.0, 1.0], clock);
        let time: Vec<f64> = out.iter().map(|p| clock.spells(p).iter().map(|s| s.0 * s.1).sum()).collect();
        let all: f64 = squad.iter().zip(&time).map(|(i, t)| self.roster.players[*i].red_rate * t).sum();
        for (p, i) in out.iter_mut().zip(squad) {
            p.red = reds * self.roster.players[*i].red_rate / all;
        }
    }
    /// Plays the match many times under the laws of substitution, and gives every man of side `s` his
    /// chance to come on and to be taken off, with the minutes.
    fn changes(&self, p: &mut Plan, s: usize) {
        const DRAWS: usize = 600;
        let men: Vec<subs::Man> = p.squad[s].iter().zip(&p.who[s]).zip(&p.free[s]).map(|((i, q), a)| {
            let one = &self.able.men[*i];
            // Seen from the matches he can play in: whether he can is drawn first.
            let k = |x: f64, room: f64| if room > 0.0 { (x / room).min(0.99) } else { 0.0 };
            let (start, enter) = (k(q.start, *a), k(q.enter * (1.0 - q.start), *a - q.start));
            let main = if q.role == 0 { start } else { enter };
            // A man on the team sheet is there.
            let main = if p.named[s].is_some() && q.start >= 1.0 - WARM { 1.0 } else { main };
            subs::Man { role: q.role, lasts: self.lasts[*i], rule: q.lasts, enter: subs::log_odds(enter), start: subs::log_odds(start), age: one.man.age, past: one.man.past, there: main / main.max(0.02) }
        }).collect();
        let n = men.len();
        let m = Match::new(&self.react, p.rates);
        let mut r = crate::util::Rng::new(p.id.parse::<u64>().unwrap_or(1) * 2 + s as u64 ^ 0x5B5);
        let start: Vec<f64> = p.who[s].iter().map(|q| q.start).collect();
        let (mut began, mut on, mut off, mut at) = (vec![0.0; n], vec![0.0; n], vec![0.0; n], vec![[0f32; 91]; n]);
        // Made once: the same side is drawn many times.
        let drawer = p.xi[s].as_ref().map(|x| x.drawer());
        let keepers: Vec<usize> = (0..n).filter(|i| men[*i].role == 0).collect();
        for _ in 0..DRAWS {
            let xi = match &drawer {
                _ if p.named[s].is_some() => p.named[s].as_ref().unwrap().eleven.clone(),
                Some(d) => std::iter::once(keepers[r.pick(&keepers.iter().map(|i| start[*i] + 1e-12).collect::<Vec<_>>())]).chain(d.draw(&mut r).1).collect(),
                None => subs::starters(&|i| men[i].role, &start, &mut r),
            };
            let (goals, reds, _) = m.play(&mut r);
            let mut stamp = |x: u8| x as f64 + 0.98 * r.f();
            let goals: Vec<(f64, bool)> = goals.iter().map(|g| (stamp(g.0), g.1 == s as u8)).collect();
            let red = [s, 1 - s].map(|x| reds.iter().filter(|g| g.1 == x as u8).map(|g| stamp(g.0)).collect::<Vec<f64>>());
            let yellow: Vec<f64> = (0..r.poisson(2.0)).map(|_| 3.0 + 86.9 * r.f().sqrt()).collect();
            for i in &xi { began[*i] += 1.0 }
            let there = p.bench(s, &men, &xi, &[], &mut r);
            self.laws[p.f.comp as usize].play(&there, &xi, true, &subs::Script { goals: &goals, yellow: &yellow, red: &red[0], other_red: &red[1] }, &|i, red| if red == 1 { p.who[s][i].red } else { p.who[s][i].share[Y] },
                &mut |i, out, t, q| if !out { on[i] += q } else if xi.contains(&i) { off[i] += q; at[i][t as usize] += q as f32 }, &mut r);
        }
        // A man who hardly ever starts borrows the minutes of his position.
        for role in 0..4 {
            let ix: Vec<usize> = (0..n).filter(|i| men[*i].role == role).collect();
            let mut all = [0f32; 91];
            for i in &ix { all.iter_mut().zip(&at[*i]).for_each(|(a, b)| *a += b) }
            let sum = all.iter().sum::<f32>().max(1e-9);
            for i in ix { at[i].iter_mut().zip(&all).for_each(|(a, b)| *a += 3.0 * b / sum) }
        }
        // Twenty matches' worth of the old rule steadies the rare ones.
        for (i, q) in p.who[s].iter_mut().enumerate() {
            // The room left by the matches he starts and those he cannot play.
            let room = (p.free[s][i] - q.start).max(0.0) / (1.0 - q.start).max(1e-9);
            q.enter = ((on[i] + 20.0 * q.enter) / (DRAWS as f64 - began[i] + 20.0)).min(0.99 * room);
            q.lasts = (1.0 - (off[i] + 20.0 * (1.0 - q.lasts)) / (began[i] + 20.0)).clamp(0.02, 0.995);
        }
        let reds = -(1.0 - p.anatomy.red[s]).ln();
        let per90 = self.per90(&p.squad[s]);
        self.share(&mut p.who[s], &per90, &p.squad[s], &p.clock, reds);
        (p.men[s], p.off_at[s]) = (men, at);
    }
}

/// Chances of a player over a whole match, exactly, from the goals his club may score.
#[derive(Clone, Copy, Debug)]
pub struct Chance {
    pub score: f64,
    pub twice: f64,
    pub assist: f64,
    pub involved: f64,
    pub yellow: f64,
    pub red: f64,
}
/// `goals`: chance of each number of goals. `cards`: the club's yellow cards, mean and size.
pub fn chance(p: &Profile, clock: &Clock, goals: &[f64], cards: (f64, f64)) -> Chance {
    let mut c = Chance { score: 0.0, twice: 0.0, assist: 0.0, involved: 0.0, yellow: 0.0, red: 0.0 };
    let some = |x: f64| goals.iter().enumerate().map(|(n, p)| -p * (n as f64 * (-x).ln_1p()).exp_m1()).sum::<f64>();
    for (w, time, seen) in clock.spells(p) {
        let (g, a) = (p.share[0] * seen, p.share[1] * seen);
        c.score += w * some(g);
        c.assist += w * some(a);
        c.involved += w * some((g + a).min(0.97));
        c.twice += w * goals.iter().enumerate().skip(2).map(|(n, p)| {
            // Written as a sum of positive terms, so a tiny chance is not lost to rounding.
            let mut term = (n * (n - 1)) as f64 / 2.0 * g * g * (1.0 - g).powi(n as i32 - 2);
            let mut all = term;
            for k in 3..=n {
                term *= (n - k + 1) as f64 / k as f64 * g / (1.0 - g);
                all += term;
            }
            p * all
        }).sum::<f64>();
        let y = cards.0 * (p.share[Y] * time).min(0.9) / cards.1;
        c.yellow -= w * (-cards.1 * y.ln_1p()).exp_m1();
        c.red -= w * (-p.red * time).exp_m1();
    }
    c
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::util::Rng;
    #[test]
    fn exact_chances_match_counting_and_never_reach_zero() {
        let clock = Clock { off: [70.0; 10], on: [65.0; 10], goals_before: (0..=90).map(|m| m as f64 / 90.0).collect() };
        let goals = crate::util::poisson_pmf(1.6, 10);
        let p = Profile { role: 3, start: 0.6, enter: 0.5, lasts: 0.5, share: [0.3, 0.2, 0.1, 0.1, 0.1, 0.15], rate: [1.0; 3], red: 0.02 };
        let c = chance(&p, &clock, &goals, (1.8, 20.0));
        let mut r = Rng::new(1);
        let (mut one, mut two, mut any, n) = (0.0, 0.0, 0.0, 400_000);
        for _ in 0..n {
            let g = r.poisson(1.6);
            let seen = if r.f() < 0.6 { if r.f() < 0.5 { 1.0 } else { 70.0 / 90.0 } } else if r.f() < 0.5 { 25.0 / 90.0 } else { 0.0 };
            let (mut s, mut a) = (0, 0);
            for _ in 0..g {
                let u = r.f();
                if u < 0.3 * seen { s += 1 } else if u < 0.5 * seen { a += 1 }
            }
            one += (s > 0) as u8 as f64 / n as f64;
            two += (s > 1) as u8 as f64 / n as f64;
            any += (s + a > 0) as u8 as f64 / n as f64;
        }
        assert!((c.score - one).abs() < 0.003 && (c.twice - two).abs() < 0.002 && (c.involved - any).abs() < 0.003, "{c:?} {one} {two} {any}");
        let tiny = Profile { start: 1e-7, enter: 1e-7, share: [1e-6; 6], red: 1e-6, ..p };
        let c = chance(&tiny, &clock, &goals, (1.8, 20.0));
        assert!(c.twice > 0.0 && c.twice < c.score && c.red > 0.0 && c.yellow > 0.0);
    }
}
