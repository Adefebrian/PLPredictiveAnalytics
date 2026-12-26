// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! The Premier League's season awards. Three are counted on the pitch and come straight from the
//! simulated seasons. Three are voted: a very small model of how past votes followed the numbers
//! scores every candidate inside each simulated season. Past winners are from Wikipedia.
use crate::craft::{Pick, choose, odds};
use crate::data::{Dataset, PL, Table};
use crate::facts::Book;
use crate::outlook::Division;
use crate::roster::same;
use crate::util::{HashMap, Rng, day, plain};
use crate::world::{Plan, World};
use serde_json::{Value, json};

/// Player and Young Player of the Season by first year of the season.
const PLAYER: [(u16, &str); 14] = [(2012, "Gareth Bale"), (2013, "Luis Suárez"), (2014, "Eden Hazard"), (2015, "Jamie Vardy"), (2016, "N'Golo Kanté"), (2017, "Mohamed Salah"), (2018, "Virgil van Dijk"), (2019, "Kevin De Bruyne"), (2020, "Rúben Dias"), (2021, "Kevin De Bruyne"), (2022, "Erling Haaland"), (2023, "Phil Foden"), (2024, "Mohamed Salah"), (2025, "Bruno Fernandes")];
const YOUNG: [(u16, &str); 7] = [(2019, "Trent Alexander-Arnold"), (2020, "Phil Foden"), (2021, "Phil Foden"), (2022, "Erling Haaland"), (2023, "Cole Palmer"), (2024, "Ryan Gravenberch"), (2025, "Nico O'Reilly")];
/// Manager of the Season by club.
const MANAGER: [(u16, &str); 32] = [
    (1994, "Blackburn Rovers"), (1995, "Manchester United"), (1996, "Manchester United"), (1997, "Arsenal"), (1998, "Manchester United"), (1999, "Manchester United"), (2000, "Ipswich Town"), (2001, "Arsenal"),
    (2002, "Manchester United"), (2003, "Arsenal"), (2004, "Chelsea"), (2005, "Chelsea"), (2006, "Manchester United"), (2007, "Manchester United"), (2008, "Manchester United"), (2009, "Tottenham Hotspur"),
    (2010, "Manchester United"), (2011, "Newcastle United"), (2012, "Manchester United"), (2013, "Crystal Palace"), (2014, "Chelsea"), (2015, "Leicester City"), (2016, "Chelsea"), (2017, "Manchester City"),
    (2018, "Manchester City"), (2019, "Liverpool"), (2020, "Manchester City"), (2021, "Liverpool"), (2022, "Manchester City"), (2023, "Manchester City"), (2024, "Liverpool"), (2025, "Arsenal"),
];
/// The league counts age at the start of the season.
const YOUNG_AGE: f64 = 24.0;

/// Final points of every club in a season.
fn table(d: &Dataset, season: u16) -> HashMap<u16, f64> {
    let t = Table::read(&format!("football-datasets/season-{:02}{:02}.csv", season % 100, (season + 1) % 100));
    let mut p: HashMap<u16, f64> = HashMap::default();
    for r in t.rows.iter().filter(|r| !t.s(r, "HomeTeam").is_empty()) {
        // Clubs that left the four divisions long ago still need a place in the table.
        let id = |k: &str| d.clubs.get(t.s(r, k)).unwrap_or_else(|| 60_000 + t.s(r, k).bytes().fold(0u16, |a, b| a.wrapping_mul(31).wrapping_add(b as u16)) % 5000);
        let (h, a) = match t.n(r, "FTHG").unwrap().total_cmp(&t.n(r, "FTAG").unwrap()) { std::cmp::Ordering::Greater => (3.0, 0.0), std::cmp::Ordering::Equal => (1.0, 1.0), _ => (0.0, 3.0) };
        *p.entry(id("HomeTeam")).or_default() += h;
        *p.entry(id("AwayTeam")).or_default() += a;
    }
    p
}
/// Three figures a voter sees: goals and assists against the most of anyone, points behind the
/// champions (champions get their lead), and the share of the season he played.
fn seen(involved: f64, most: f64, points: f64, best_other: f64, minutes: f64) -> [f64; 3] {
    [involved / most.max(1.0), (points - best_other).clamp(-40.0, 10.0) / 10.0, minutes]
}
/// A manager: points against the best of the others, points gained on last season, and champions or not.
fn led(points: f64, best_other: f64, before: f64) -> [f64; 3] {
    [(points - best_other).clamp(-60.0, 10.0) / 10.0, (points - before) / 10.0, (points >= best_other) as u8 as f64]
}
/// What a club new to the division is measured against: the usual points of the relegated.
const PROMOTED: f64 = 34.0;

struct Season {
    vote: Pick<3>,
    /// Place of the winner under the plain rule: most goals plus assists at the champions.
    rule: usize,
    runners: usize,
    /// What the plain rule ranks every man by: at the champions or not, then goals plus assists.
    keys: Vec<(bool, f64)>,
}
/// The plain rule as chances: how often past winners stood at each place, places grouped, half a
/// win added to each group so that no place is ever at zero.
const BANDS: [usize; 7] = [0, 1, 3, 5, 10, 20, usize::MAX];
#[derive(Clone, Debug)]
pub struct Rule([f64; 6]);
impl Rule {
    fn learn<'a>(v: impl Iterator<Item = &'a Season>) -> Rule {
        let mut c = [0.5; 6];
        for x in v { c[(0..6).find(|b| x.rule <= BANDS[b + 1]).unwrap()] += 1.0 }
        let all: f64 = c.iter().sum();
        Rule(c.map(|x| x / all))
    }
    /// Chance of the man at `place` (from 1) among `n`.
    fn at(&self, place: usize, n: usize) -> f64 {
        let size = |b: usize| (BANDS[b + 1].min(n)).saturating_sub(BANDS[b]) as f64;
        let used: f64 = (0..6).filter(|b| size(*b) > 0.0).map(|b| self.0[b]).sum();
        let b = (0..6).find(|b| place <= BANDS[b + 1]).unwrap();
        self.0[b] / size(b) / used
    }
}
/// Every man's chance from his place under the plain rule; men level with each other share their places.
fn placed<K: PartialOrd>(rule: &Rule, keys: &[K]) -> Vec<f64> {
    let mut order: Vec<usize> = (0..keys.len()).collect();
    order.sort_by(|a, b| keys[*b].partial_cmp(&keys[*a]).unwrap());
    let mut out = vec![0.0; keys.len()];
    let mut from = 0;
    while from < order.len() {
        let to = from + order[from..].iter().take_while(|j| keys[**j] == keys[order[from]]).count();
        let each = (from..to).map(|r| rule.at(r + 1, order.len())).sum::<f64>() / (to - from) as f64;
        for j in &order[from..to] { out[*j] = each }
        from = to;
    }
    out
}
/// What his share of the season is worth in a vote: all of it from the least share a past winner had, and the
/// square of what he falls short below that. Nobody falls to nothing: a man who has not played can still.
/// A straight power of the share was tried first; it favoured 90% over 60% of a season, which past votes did
/// not, and gave winners no better a chance than the plain rule (0.155 against 0.156).
fn worth(minutes: f64, least: f64) -> f64 { ((minutes.max(0.0) + 0.002) / least).min(1.0).powi(2) }
/// Chance of the winner when places and minutes count together.
fn winner(x: &Season, rule: &Rule, least: f64) -> f64 {
    let w: Vec<f64> = placed(rule, &x.keys).iter().zip(&x.vote.x).map(|(p, m)| p * worth(m[2], least)).collect();
    w[x.vote.hit] / w.iter().sum::<f64>()
}
/// How the plain rule and the rule with minutes met past young winners, each season left out in turn.
#[derive(Clone, Copy, Debug)]
pub struct Minutes { pub seasons: usize, pub plain: f64, pub with: f64, pub better_in: usize, pub idle: [f64; 2], pub least: f64 }
fn minutes_test(young: &[Season], upto: u16, print: bool) -> Minutes {
    let least = |without: u16, upto: u16| young.iter().filter(|x| x.vote.season != without && x.vote.season <= upto).map(|x| x.vote.x[x.vote.hit][2]).fold(1.0, f64::min);
    let mut m = Minutes { seasons: 0, plain: 0.0, with: 0.0, better_in: 0, idle: [0.0; 2], least: least(0, u16::MAX) };
    for x in young.iter().filter(|x| x.vote.season <= upto) {
        let rule = Rule::learn(young.iter().filter(|y| y.vote.season != x.vote.season && y.vote.season <= upto));
        let k = least(x.vote.season, upto);
        // A least share of next to nothing is the plain rule.
        let (a, b) = (winner(x, &rule, 1e-9), winner(x, &rule, k));
        // What each rule gives to men with under a tenth of the season.
        let idle = [1e-9, k].map(|k| { let w: Vec<f64> = placed(&rule, &x.keys).iter().zip(&x.vote.x).map(|(p, m)| p * worth(m[2], k)).collect(); w.iter().zip(&x.vote.x).filter(|(_, m)| m[2] < 0.1).map(|(w, _)| w).sum::<f64>() / w.iter().sum::<f64>() });
        if print { println!("   {}: winner played {:.0}% of the season, place {} by the plain rule; chance {:.1}% by the rule, {:.1}% with minutes (least share {:.0}%); men under a tenth of the season {:.1}% and {:.1}%", x.vote.season, 100.0 * x.vote.x[x.vote.hit][2], x.rule, 100.0 * a, 100.0 * b, 100.0 * k, 100.0 * idle[0], 100.0 * idle[1]) }
        m.seasons += 1;
        (m.plain, m.with) = (m.plain + a.ln(), m.with + b.ln());
        m.better_in += (b > a) as usize;
        for i in 0..2 { m.idle[i] += idle[i] }
    }
    let n = m.seasons as f64;
    (m.plain, m.with) = ((m.plain / n).exp(), (m.with / n).exp());
    m.idle = m.idle.map(|x| x / n);
    m
}
struct Man { id: u32, goals: f64, assists: f64, minutes: f64, club: u16 }
fn men(book: &Book, clubs: &HashMap<u32, u16>, season: u16) -> Vec<Man> {
    let mut m: HashMap<u32, Man> = HashMap::default();
    let mut at: HashMap<(u32, u16), f64> = HashMap::default();
    for (c, club) in clubs {
        for q in book.sheets[c].iter().filter(|s| s.season == season).flat_map(|s| &s.squad).filter(|q| q.minutes > 0.0) {
            let e = m.entry(q.player).or_insert(Man { id: q.player, goals: 0.0, assists: 0.0, minutes: 0.0, club: *club });
            e.goals += q.goals as f64;
            e.assists += q.assists as f64;
            e.minutes += q.minutes as f64 / 3420.0;
            // His club is the one he played most for.
            let here = at.entry((q.player, *club)).or_default();
            *here += q.minutes as f64;
            if *here > at.get(&(q.player, e.club)).copied().unwrap_or(0.0) || e.club == *club { e.club = *club }
        }
    }
    let mut v: Vec<Man> = m.into_values().collect();
    v.sort_by_key(|x| x.id);
    v
}
fn votes(d: &Dataset, book: &Book, born: &HashMap<u32, i32>, winners: &[(u16, &str)], young: bool) -> Vec<Season> {
    let t = Table::read("transfermarkt/players.csv");
    let names: HashMap<u32, String> = t.rows.iter().map(|r| (t.s(r, "player_id").parse().unwrap(), plain(t.s(r, "name")))).collect();
    let clubs: HashMap<u32, u16> = book.club[0].iter().map(|(c, t)| (*t, *c)).collect();
    winners.iter().map(|(season, winner)| {
        let points = table(d, *season);
        let start = day(&format!("{season}-08-01")).unwrap();
        let list: Vec<Man> = men(book, &clubs, *season).into_iter().filter(|m| !young || born.get(&m.id).is_some_and(|b| ((start - b) as f64 / 365.25) < YOUNG_AGE)).collect();
        let hit = list.iter().position(|m| names.get(&m.id).is_some_and(|n| *n == plain(winner)) && m.minutes > 0.3).unwrap_or_else(|| panic!("{winner} not found in {season}"));
        let most = list.iter().map(|m| m.goals + m.assists).fold(0.0, f64::max);
        let other = |c: u16| points.iter().filter(|x| *x.0 != c).map(|x| *x.1).fold(0.0, f64::max);
        let x = list.iter().map(|m| seen(m.goals + m.assists, most, points[&m.club], other(m.club), m.minutes)).collect();
        // The plain rule ranks the champions' men by goals plus assists, then everybody else.
        let key = |m: &Man| (points[&m.club] >= other(m.club), m.goals + m.assists);
        let w = key(&list[hit]);
        let rule = 1 + list.iter().filter(|m| key(m).partial_cmp(&w) == Some(std::cmp::Ordering::Greater)).count();
        Season { runners: list.len(), keys: list.iter().map(key).collect(), vote: Pick { season: *season, game: 0, x, hit }, rule }
    }).collect()
}
fn manager_votes(d: &Dataset) -> Vec<Season> {
    MANAGER.iter().map(|(season, winner)| {
        let (now, before) = (table(d, *season), table(d, season - 1));
        let mut clubs: Vec<u16> = now.keys().copied().collect();
        clubs.sort();
        let w = d.clubs.get(winner).unwrap();
        let other = |c: u16| now.iter().filter(|x| *x.0 != c).map(|x| *x.1).fold(0.0, f64::max);
        let games = if clubs.len() == 22 { 38.0 / 42.0 } else { 1.0 };
        let old = |c: u16| before.get(&c).map_or(PROMOTED, |p| p * if before.len() == 22 { 38.0 / 42.0 } else { 1.0 });
        let x = clubs.iter().map(|c| led(now[c] * games, other(*c) * games, old(*c))).collect();
        let hit = clubs.iter().position(|c| *c == w).unwrap();
        // The plain rule here: the champions' manager, then by place.
        let rule = 1 + now.iter().filter(|x| *x.1 > now[&w]).count();
        Season { runners: now.len(), keys: vec![], vote: Pick { season: *season, game: 0, x, hit }, rule }
    }).collect()
}

/// How the small model and the plain rule ranked each past winner, the season itself left out.
#[derive(Clone, Copy, Debug)]
pub struct Score {
    pub seasons: usize,
    pub model: [usize; 3],
    pub rule: [usize; 3],
    /// Average chance given to the winner, as a geometric mean.
    pub given: f64,
    pub rule_given: f64,
}
impl Score {
    /// Fixed before the run: the model is used only if it gives past winners a better chance and
    /// names them no less often in its first one, three and five.
    pub fn better(&self) -> bool {
        self.given > self.rule_given && (0..3).all(|k| self.model[k] >= self.rule[k])
    }
}
/// `help`: further votes to learn from, never those of the season being judged.
fn leave_one_out(v: &[Season], help: &[Season], upto: u16, print: bool) -> Score {
    let mut s = Score { seasons: 0, model: [0; 3], rule: [0; 3], given: 0.0, rule_given: 0.0 };
    for x in v.iter().filter(|x| x.vote.season <= upto) {
        let rest: Vec<&Pick<3>> = v.iter().chain(help).map(|y| &y.vote).filter(|y| y.season != x.vote.season && y.season <= upto).collect();
        let p = odds(&x.vote.x, &choose(&rest, [true; 3], 1.0));
        let place = 1 + p.iter().filter(|q| **q > p[x.vote.hit]).count();
        for (k, top) in [1, 3, 5].into_iter().enumerate() {
            s.model[k] += (place <= top) as usize;
            s.rule[k] += (x.rule <= top) as usize;
        }
        s.given += p[x.vote.hit].ln();
        s.rule_given += Rule::learn(v.iter().filter(|y| y.vote.season != x.vote.season && y.vote.season <= upto)).at(x.rule, x.runners).ln();
        s.seasons += 1;
        if print { println!("   {}: winner placed {place} by the model with {:.0}%, {} by the plain rule", x.vote.season, 100.0 * p[x.vote.hit], x.rule) }
    }
    s.given = (s.given / s.seasons as f64).exp();
    s.rule_given = (s.rule_given / s.seasons as f64).exp();
    s
}
fn born() -> HashMap<u32, i32> {
    let t = Table::read("transfermarkt/players.csv");
    t.rows.iter().filter_map(|r| Some((t.s(r, "player_id").parse().ok()?, day(t.s(r, "date_of_birth").get(..10)?)?))).collect()
}
pub struct Votes {
    player: Vec<Season>,
    young: Vec<Season>,
    manager: Vec<Season>,
    pub scores: [Score; 3],
    pub minutes: Minutes,
}
/// Judged on seasons to 2024/25; 2025/26 is spent and only joins the final fit.
pub fn learn(d: &Dataset, book: &Book, print: bool) -> Votes {
    let born = born();
    let (player, young, manager) = (votes(d, book, &born, &PLAYER, false), votes(d, book, &born, &YOUNG, true), manager_votes(d));
    let mut scores = vec![];
    for (name, v, help) in [("Player of the Season", &player, &young), ("Young Player of the Season", &young, &player), ("Manager of the Season", &manager, &vec![])] {
        if print { println!("{name}") }
        let s = leave_one_out(v, if name.starts_with('Y') { help } else { &[] }, 2024, print);
        if print {
            let b = choose(&v.iter().map(|x| &x.vote).collect::<Vec<_>>(), [true; 3], 1.0);
            println!("   {} seasons, each left out in turn: model names the winner {}, in its first three {}, first five {}; plain rule {}, {}, {}; geometric mean chance for the winner {:.3} against {:.3} for the rule; used: {}; weights on all {b:.2?}", s.seasons, s.model[0], s.model[1], s.model[2], s.rule[0], s.rule[1], s.rule[2], s.given, s.rule_given, if s.better() { "model" } else { "rule" });
        }
        scores.push(s);
    }
    if print { println!("Young Player of the Season, places with minutes") }
    let minutes = minutes_test(&young, 2024, print);
    if print { println!("   {minutes:.3?}") }
    Votes { player, young, manager, scores: scores.try_into().unwrap(), minutes }
}

/* ---------- this season ---------- */

/// How long a stand-in stays: from one match to the next the man in goal is kept with this chance,
/// else drawn afresh. In 9,080 league sides since 2012/13 the usual man was missing 16.4% of the
/// time, and 77.9% of those times he was missing in the next match too.
const STAY: f64 = 0.735;
/// Share of keepers who play the whole match.
const WHOLE: f64 = 0.989;

struct Tally {
    n: f64,
    player: Vec<f64>,
    young: Vec<f64>,
    glove: Vec<f64>,
    ga: Vec<Vec<u32>>,
    sheets: Vec<Vec<u32>>,
    boots: [Vec<u32>; 2],
    rng: Rng,
    other: Rng,
}
/// Range of a count from how often each value came up.
fn spread(h: &[u32]) -> Value {
    let n: f64 = h.iter().map(|x| *x as f64).sum();
    let q = |p: f64| { let mut c = 0.0; h.iter().position(|x| { c += *x as f64; c >= p * n }).unwrap_or(0) };
    json!({ "mean": h.iter().enumerate().map(|(k, x)| k as f64 * *x as f64).sum::<f64>() / n, "p05": q(0.05), "p25": q(0.25), "p50": q(0.5), "p75": q(0.75), "p95": q(0.95) })
}
fn percent(p: f64) -> String {
    if p < 0.001 { "under 0.1%".into() } else if p > 0.999 { "over 99.9%".into() } else { format!("{:.1}%", 100.0 * p) }
}
fn fact(label: &str, value: String) -> Value {
    json!({ "label": label, "value": value })
}

pub fn write(w: &World, v: &Division, plans: &[Plan], book: &Book, sims: usize, seed: u64) -> Value {
    let race = &v.engine.race;
    let n = race.clubs.len();
    let votes = learn(&w.d, book, false);
    let man = |k: usize| &w.roster.players[v.players[k]];
    let club_of: Vec<usize> = (0..v.players.len()).map(|k| race.clubs.iter().position(|c| *c == man(k).club).unwrap()).collect();

    /* ---- each man's part of what his club still scores, as in the scoring race ---- */
    let local: HashMap<usize, usize> = v.players.iter().enumerate().map(|(a, b)| (*b, a)).collect();
    let mut share = [vec![0.0; club_of.len()], vec![0.0; club_of.len()]];
    let (mut left, mut minutes) = (vec![0.0; n], (0..club_of.len()).map(|k| man(k).nineties / 38.0).collect::<Vec<f64>>());
    for p in plans.iter().filter(|p| p.f.comp == PL) {
        for side in 0..2 {
            let mean = p.grid.means()[side];
            left[race.clubs.iter().position(|c| *c == [p.f.home, p.f.away][side]).unwrap()] += mean;
            for (i, q) in p.squad[side].iter().zip(&p.who[side]) {
                let spells = p.clock.spells(q);
                let seen: f64 = spells.iter().map(|s| s.0 * s.2).sum();
                minutes[local[i]] += spells.iter().map(|s| s.0 * s.1).sum::<f64>() / 38.0;
                for k in 0..2 { share[k][local[i]] += mean * q.share[k] * seen }
            }
        }
    }
    for k in 0..2 { for (s, c) in share[k].iter_mut().zip(&club_of) { *s = (*s / left[*c]).max(1e-9) } }
    let start = [0, 1].map(|k| (0..club_of.len()).map(|i| if k == 0 { man(i).goals } else { man(i).assists.unwrap_or(0) }).collect::<Vec<u32>>());
    let sizes = [0, 1].map(|k| share[k].iter().zip(&club_of).map(|(s, c)| crate::impact::REST[k].0 + crate::impact::REST[k].1 * s * left[*c]).collect::<Vec<f64>>());

    /* ---- goalkeepers: clean sheets so far, and the chance of starting each match left ---- */
    let t = Table::read("fbref-2627/players_data-2026_2027.csv");
    let keepers: Vec<usize> = (0..club_of.len()).filter(|k| man(*k).role == 0).collect();
    let mut kept = vec![0usize; keepers.len()];
    let mut time = vec![(0.0, 0.0); keepers.len()];
    for r in t.rows.iter().filter(|r| t.s(r, "Comp").contains("Premier League")) {
        let Some(cs) = t.n(r, "CS").filter(|x| *x > 0.0) else { continue };
        let club = w.d.clubs.get(t.s(r, "Squad"));
        let own: Vec<(usize, String)> = keepers.iter().enumerate().filter(|(_, k)| Some(man(**k).club) == club).map(|(j, k)| (j, man(*k).name.clone())).collect();
        let hit = same(t.s(r, "Player"), &own, |x| &x.1).unwrap_or_else(|| panic!("no goalkeeper {} at {}", t.s(r, "Player"), t.s(r, "Squad")));
        kept[hit.0] = cs as usize;
        time[hit.0] = (t.n(r, "Starts").unwrap_or(0.0), t.n(r, "Min").unwrap_or(0.0));
    }
    let of_club: Vec<Vec<usize>> = (0..n).map(|c| (0..keepers.len()).filter(|j| club_of[keepers[*j]] == c).collect()).collect();
    for (c, own) in of_club.iter().enumerate() {
        let on_file = race.played.iter().filter(|(h, a, x, y)| *h as usize == c && *y == 0 || *a as usize == c && *x == 0).count();
        let mut men: Vec<(usize, f64, f64)> = own.iter().map(|j| (kept[*j], time[*j].0, time[*j].1)).collect();
        crate::stop::sheets(&mut men, on_file);
        for (j, m) in own.iter().zip(men) { kept[*j] = m.0 }
    }
    // Per club: its matches in order, as (match, home or away, chance of each keeper to start).
    let slate: Vec<Vec<(usize, usize, Vec<f64>)>> = (0..n).map(|c| race.left.iter().enumerate().filter(|(_, x)| x.h as usize == c || x.a as usize == c).map(|(m, x)| {
        let side = (x.a as usize == c) as usize;
        let p = plans.iter().find(|p| (p.f.home, p.f.away) == (race.clubs[x.h as usize], race.clubs[x.a as usize])).unwrap();
        let q: Vec<f64> = of_club[c].iter().map(|j| p.squad[side].iter().position(|i| *i == v.players[keepers[*j]]).map_or(0.0, |k| p.who[side][k].start)).collect();
        let all: f64 = q.iter().sum();
        (m, side, q.iter().map(|x| (x / all).clamp(1e-6, 1.0 - 1e-6)).collect())
    }).collect()).collect();

    /* ---- who can win the votes ---- */
    let born = born();
    let opening = w.d.as_of(w.today).matches().iter().filter(|m| m.f.season == 2026 && m.f.comp == PL).map(|m| m.f.date).min().unwrap();
    // Men without a Transfermarkt record: their age on 1 September from the squad lists.
    let t = Table::read_if("nightly/squads.csv", |c, r| &r[c["season"]] == "2026");
    let listed: HashMap<(u16, String), f64> = t.rows.iter().filter_map(|r| Some(((w.d.clubs.get(t.s(r, "club"))?, t.s(r, "player").to_string()), t.n(r, "age_on_1_september")?))).collect();
    let old = |k: usize| man(k).transfermarkt.and_then(|t| born.get(&t)).map(|b| (opening - b) as f64 / 365.25).or_else(|| listed.get(&(man(k).club, man(k).name.clone())).copied());
    let field: Vec<usize> = (0..club_of.len()).filter(|k| !(man(*k).left || man(*k).away.is_some())).collect();
    let youth: Vec<usize> = field.iter().copied().filter(|k| old(*k).is_some_and(|a| a < YOUNG_AGE)).collect();
    let unknown = field.iter().filter(|k| old(**k).is_none()).count();
    let weights = choose(&votes.player.iter().map(|x| &x.vote).collect::<Vec<_>>(), [true; 3], 1.0);
    let young_rule = Rule::learn(votes.young.iter());
    let played: Vec<f64> = youth.iter().map(|k| worth(minutes[*k], votes.minutes.least)).collect();

    let new = || Tally {
        n: 0.0, player: vec![0.0; field.len()], young: vec![0.0; youth.len()], glove: vec![0.0; keepers.len()], ga: vec![vec![0; 120]; club_of.len()], sheets: vec![vec![0; 40]; keepers.len()],
        boots: [vec![0; club_of.len()], vec![0; club_of.len()]], rng: Rng::new(0), other: Rng::new(0),
    };
    let step = |a: &mut Tally, i: usize, o: crate::season::Outcome| {
        if a.n == 0.0 {
            // The same numbers as the scoring race, so these are the same seasons and the same goals.
            a.rng = Rng::new(seed ^ 0x5EED ^ ((i as u64) << 20));
            a.other = Rng::new(seed ^ 0x610E ^ ((i as u64) << 20));
        }
        a.n += 1.0;
        let mut scored = vec![0u32; n];
        for (m, (h, g)) in o.scores.iter().enumerate() {
            scored[race.left[m].h as usize] += *h as u32;
            scored[race.left[m].a as usize] += *g as u32;
        }
        let mut both = vec![0u32; club_of.len()];
        for k in 0..2 {
            let drawn: Vec<u32> = (0..club_of.len()).map(|p| {
                let l = a.rng.gamma_mean(sizes[k][p], scored[club_of[p]] as f64 * share[k][p]);
                start[k][p] + a.rng.poisson(l)
            }).collect();
            let top = *drawn.iter().max().unwrap();
            for (p, x) in drawn.iter().enumerate() {
                both[p] += x;
                a.boots[k][p] += (*x == top) as u32;
            }
        }
        for (p, x) in both.iter().enumerate() { a.ga[p][(*x).min(119) as usize] += 1 }

        /* the votes */
        let points: Vec<f64> = o.table.iter().map(|l| l.points as f64).collect();
        let champion = o.order[0] as usize;
        let second = points.iter().enumerate().filter(|x| x.0 != champion).map(|x| *x.1).fold(0.0, f64::max);
        let ahead = |c: usize| if c == champion { second } else { points[champion] };
        let most = field.iter().map(|k| both[*k]).max().unwrap() as f64;
        let x: Vec<[f64; 3]> = field.iter().map(|k| seen(both[*k] as f64, most, points[club_of[*k]], ahead(club_of[*k]), minutes[*k])).collect();
        for (s, p) in a.player.iter_mut().zip(odds(&x, &weights)) { *s += p }
        // The plain rule for the young player, with the part of the season he plays.
        let keys: Vec<(bool, u32)> = youth.iter().map(|k| (club_of[*k] == champion, both[*k])).collect();
        let w: Vec<f64> = placed(&young_rule, &keys).iter().zip(&played).map(|(p, m)| p * m).collect();
        let all: f64 = w.iter().sum();
        for (a, w) in a.young.iter_mut().zip(&w) { *a += w / all }

        /* clean sheets: draw every club's man in goal, then each keeper's exact chance against the other clubs */
        let clean = |m: usize, side: usize| if side == 0 { o.scores[m].1 == 0 } else { o.scores[m].0 == 0 };
        let mut best = vec![0usize; n];
        for c in 0..n {
            let mut count: Vec<usize> = of_club[c].iter().map(|j| kept[*j]).collect();
            let mut u = a.other.f();
            for (m, side, q) in &slate[c] {
                if a.other.f() > STAY { u = a.other.f() }
                if clean(*m, *side) && a.other.f() < WHOLE {
                    let mut run = 0.0;
                    let who = q.iter().position(|x| { run += x; u < run }).unwrap_or(q.len() - 1);
                    count[who] += 1;
                }
            }
            for (j, x) in of_club[c].iter().zip(&count) { a.sheets[*j][*x] += 1 }
            best[c] = count.into_iter().max().unwrap_or(0);
        }
        for c in 0..n {
            let rival = (0..n).filter(|x| *x != c).map(|x| best[x]).max().unwrap();
            let total = slate[c].iter().filter(|(m, side, _)| clean(*m, *side)).count();
            for (at, j) in of_club[c].iter().enumerate() {
                let mate = of_club[c].iter().filter(|x| *x != j).map(|x| kept[*x]).max().unwrap_or(0);
                // Needed: level with the other clubs, and with a team-mate who takes all the rest.
                let need = rival.saturating_sub(kept[*j]).max((mate + total).saturating_sub(kept[*j]).div_ceil(2));
                if need > total { continue }
                // Chance of every count so far, in goal (1) or not (0).
                let mut f = [[0.0f64; 40]; 2];
                let mut before = slate[c].first().map_or(0.5, |x| x.2[at]);
                f[1][0] = before;
                f[0][0] = 1.0 - before;
                for (m, side, q) in &slate[c] {
                    let q = q[at];
                    let stay_in = STAY * (q / before).min(1.0) + (1.0 - STAY) * q;
                    let come_in = STAY * ((q - before) / (1.0 - before)).max(0.0) + (1.0 - STAY) * q;
                    let hit = if clean(*m, *side) { WHOLE } else { 0.0 };
                    let mut g = [[0.0f64; 40]; 2];
                    for k in 0..=total.min(38) {
                        let on = f[1][k] * stay_in + f[0][k] * come_in;
                        g[0][k] += f[1][k] + f[0][k] - on;
                        g[1][k] += on * (1.0 - hit);
                        g[1][k + 1] += on * hit;
                    }
                    f = g;
                    before = q;
                }
                a.glove[*j] += (need..40).map(|k| f[0][k] + f[1][k]).sum::<f64>();
            }
        }
    };
    let mut parts = v.engine.run(sims, seed, new, step).into_iter();
    let mut a = parts.next().unwrap();
    for b in parts {
        a.n += b.n;
        for (x, y) in [(&mut a.player, &b.player), (&mut a.young, &b.young), (&mut a.glove, &b.glove)] { x.iter_mut().zip(y).for_each(|(x, y)| *x += y) }
        for (x, y) in [(&mut a.ga, &b.ga), (&mut a.sheets, &b.sheets)] { x.iter_mut().zip(y).for_each(|(x, y)| x.iter_mut().zip(y).for_each(|(x, y)| *x += y)) }
        for k in 0..2 { a.boots[k].iter_mut().zip(&b.boots[k]).for_each(|(x, y)| *x += y) }
    }
    let gap = (0..2).flat_map(|k| (0..club_of.len()).map(move |p| (k, p))).map(|(k, p)| (a.boots[k][p] as f64 / a.n - [&v.scorers, &v.helpers][k][p].top.p).abs()).fold(0.0, f64::max);
    println!("awards: same seasons as the scoring race, largest gap between counted and exact chances {gap:.4}; ages unknown for {unknown} of {} men", field.len());

    /* ---- the file ---- */
    let slug = |c: u16| w.d.registry[c as usize].slug.clone();
    let title = |k: usize| percent(v.places[club_of[k]][0]);
    let sort = |mut c: Vec<(f64, Value)>| -> Value {
        c.retain(|x| x.0 > 0.0);
        c.sort_by(|a, b| b.0.total_cmp(&a.0));
        Value::Array(c.into_iter().map(|(p, mut o)| { o["p"] = json!(p); o }).collect())
    };
    let part = |k: usize| format!("{:.0}% of all league minutes", 100.0 * minutes[k].min(1.0));
    let counted = |k: usize, what: &str| -> Value {
        let list = [&v.scorers, &v.helpers][k];
        sort((0..club_of.len()).map(|p| (list[p].top.p.min(1.0 - 1e-9), json!({
            "name": man(p).name, "club": slug(man(p).club), "measure": what, "now": start[k][p], "final": spread(&list[p].totals),
            "because": [fact(&format!("{what} so far"), start[k][p].to_string()), fact("Expected share of the season played", part(p)), fact(&format!("Share of his club's coming {what}"), percent(share[k][p]))],
        }))).collect())
    };
    let voted = |who: &[usize], sum: &[f64]| -> Value {
        let all: f64 = sum.iter().sum();
        sort(who.iter().zip(sum).map(|(k, s)| (s / all, json!({
            "name": man(*k).name, "club": slug(man(*k).club), "measure": "goals and assists", "now": start[0][*k] + start[1][*k], "final": spread(&a.ga[*k]),
            "because": [fact("Goals and assists so far", format!("{} and {}", start[0][*k], start[1][*k])), fact("His club wins the title", title(*k)), fact("Expected share of the season played", part(*k))],
        }))).collect())
    };
    let glove = sort(keepers.iter().enumerate().map(|(j, k)| (a.glove[j] / a.n, json!({
        "name": man(*k).name, "club": slug(man(*k).club), "measure": "clean sheets", "now": kept[j], "final": spread(&a.sheets[j]),
        "because": [fact("Clean sheets so far", kept[j].to_string()), fact("Chance of starting the next match", percent(slate[club_of[*k]].first().map_or(0.0, |x| x.2[of_club[club_of[*k]].iter().position(|x| *x == j).unwrap()]))), fact("Matches left", slate[club_of[*k]].len().to_string())],
    }))).collect());
    let manager_rule = Rule::learn(votes.manager.iter());
    let all: f64 = (0..n).map(|c| (0..n).map(|k| v.places[c][k] * manager_rule.at(k + 1, n)).sum::<f64>()).sum();
    let managers = sort((0..n).map(|c| {
        let p = (0..n).map(|k| v.places[c][k] * manager_rule.at(k + 1, n)).sum::<f64>() / all;
        let place = 1.0 + (0..n).map(|k| k as f64 * v.places[c][k]).sum::<f64>();
        let now = v.engine.now()[c].points;
        (p, json!({ "name": w.manager(race.clubs[c]).unwrap_or("Manager not named in our records"), "club": slug(race.clubs[c]), "measure": "points", "now": now, "final": spread(&v.points[c]),
            "because": [fact("His club wins the title", percent(v.places[c][0])), fact("Average final place", format!("{place:.1}")), fact("Points so far", now.to_string())] }))
    }).collect());
    let ([ps, ys, ms], mt) = (votes.scores, votes.minutes);
    assert!(ps.better() && !ys.better() && !ms.better(), "the votes were judged differently from what is written here");
    let record = |s: &Score| format!("Tested by leaving out one season at a time, {} seasons to 2024/25: the small model had the winner first {} times, in its first three {} times and first five {} times; the plain rule {}, {} and {}.", s.seasons, s.model[0], s.model[1], s.model[2], s.rule[0], s.rule[1], s.rule[2]);
    const COUNTED: &str = "Read from the simulated seasons. Nothing is voted.";
    json!([
        { "id": "golden-boot", "competition": "premier-league", "kind": "counted", "rule": "Most league goals. Men level at the top share it, so the chances add up to a little more than one.", "basis": COUNTED, "past_seasons": 0, "candidates": counted(0, "goals") },
        { "id": "playmaker", "competition": "premier-league", "kind": "counted", "rule": "Most league assists. Men level at the top are each counted as winners here.", "basis": COUNTED, "past_seasons": 0, "candidates": counted(1, "assists") },
        { "id": "golden-glove", "competition": "premier-league", "kind": "counted", "rule": "Most league matches without conceding, counted for a goalkeeper who plays the whole match. Since 2013/14 goalkeepers level at the top share it.",
          "basis": "Clean sheets in the simulated seasons, given to the man in goal. How long a stand-in stays in goal was learned from league line-ups of 12 seasons. New signings and long injuries are not foreseen.", "past_seasons": 12, "candidates": glove },
        { "id": "player-of-the-season", "competition": "premier-league", "kind": "voted", "rule": "Voted by a panel chosen by the league's sponsor.",
          "basis": format!("How past votes followed goals plus assists, the club's points against the best other club, and minutes, learned from 14 winners. {} A vote often goes to a defender or midfielder these figures do not see, so read the chances as rough.", record(&ps)), "past_seasons": 14, "candidates": voted(&field, &a.player) },
        { "id": "young-player-of-the-season", "competition": "premier-league", "kind": "voted", "rule": "Voted by a panel. Open to players aged 23 or younger when the season began.",
          "basis": format!("The plain rule: most goals plus assists among young players of the champions, then of the others, with chances by how often past winners stood at each place, cut for men expected to play less than {:.0}% of the season, the least any of the 7 past winners played. Minutes were tested by leaving out one season at a time, {} seasons to 2024/25: the winner's chance rose from {:.1}% to {:.1}% on average and in {} of {} seasons. {} The model was not better, so the rule is used. With 7 winners ever, this is weak evidence.", 100.0 * mt.least, mt.seasons, 100.0 * mt.plain, 100.0 * mt.with, mt.better_in, mt.seasons, record(&ys)), "past_seasons": 7, "candidates": voted(&youth, &a.young) },
        { "id": "manager-of-the-season", "competition": "premier-league", "kind": "voted", "rule": "Voted by a panel chosen by the league's sponsor.",
          "basis": format!("The plain rule: the champions' manager first, then by final place, with chances by how often past winners stood at each place. {} The model was not better every time, so the rule is used. The man named is in charge today; a change of manager is not foreseen.", record(&ms)), "past_seasons": 32, "candidates": managers },
    ])
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn the_plain_rule_adds_up_and_leaves_nobody_out() {
        let r = Rule([0.6, 0.2, 0.1, 0.05, 0.03, 0.02]);
        for n in [1, 4, 20, 61, 500] {
            let p: Vec<f64> = (1..=n).map(|k| r.at(k, n)).collect();
            assert!((p.iter().sum::<f64>() - 1.0).abs() < 1e-9 && p.iter().all(|x| *x > 0.0));
            assert!(p.windows(2).all(|x| x[0] >= x[1]));
        }
    }
}
