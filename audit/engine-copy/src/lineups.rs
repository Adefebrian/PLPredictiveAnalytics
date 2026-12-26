// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! Chances of starting and of coming on, learned from the squads of five leagues.
//! Two versions: with dates (Premier League, where the last appearance is known)
//! and from season totals only (Championship). Bans come on top, for the matches
//! they usually cost in England.
use crate::facts::{Book, Sheet};
use crate::glm::{self, Link};
use crate::metrics::Judged;
use crate::util::{HashMap, day};

/// A player's season so far, as both divisions record it.
#[derive(Clone, Copy, Debug, Default)]
pub struct SoFar {
    /// Matches his club has played.
    pub games: f64,
    pub starts: f64,
    pub appearances: f64,
    /// Club matches since he last played, when dates are known.
    pub missed: Option<f64>,
    /// A dismissal or booking total that may still cost matches: kind, and club matches since.
    pub offence: Option<(usize, usize)>,
    /// The day of it.
    pub shown: Option<i32>,
    /// Domestic cup ties since the offence: up to now, and up to the match looked at.
    pub cups: [usize; 2],
}

const S: usize = 12;
/// `ahead`: 1 for the next match, 2 for the one after.
pub fn features(p: &SoFar, ahead: f64, dated: bool, bend: bool) -> [f64; S] {
    let share = (p.starts + 0.3) / (p.games + 0.9);
    let seen = (p.appearances - p.starts + 0.3) / (p.games - p.starts + 0.9);
    let far = 1.0 - (-(ahead - 1.0) / 6.0).exp();
    let logit = |x: f64| (x / (1.0 - x)).ln();
    let soon = (-(ahead - 1.0) / 1.5).exp();
    let missed = if dated { p.missed.unwrap_or(0.0) } else { 0.0 };
    let away = missed.min(8.0) / 8.0;
    // The first missed match says more than the next ones.
    let (one, log) = if bend { ((missed > 0.0) as u8 as f64, (1.0 + missed).ln() / 2.0) } else { (0.0, 0.0) };
    [1.0, logit(share), logit(seen.min(0.95)), logit(share) * far, if bend { log } else { away }, if bend { log } else { away } * far, one, one * far, one * logit(share), log * logit(share), one * soon, log * soon]
}

#[derive(Clone, Debug)]
pub struct Chances {
    /// [goalkeeper, outfield] coefficients for starting, and for coming on when not starting.
    start: [Vec<f64>; 2],
    enter: [Vec<f64>; 2],
    dated: bool,
    bend: bool,
    /// Chance that an offence keeps him out, by kind and club matches since.
    pub out: Bans,
}
/// Chance that the ban is still on in the first, second, ... match after the offence. Rows: two
/// yellows; straight red; fifth booking; tenth or fifteenth; a goalkeeper's straight red.
pub type Bans = [[f64; 5]; 5];
pub const OFFENCES: [&str; 5] = ["two yellows", "straight red", "fifth booking", "tenth or fifteenth booking", "straight red"];
pub fn banned(out: &Bans, p: &SoFar, ahead: f64) -> f64 {
    let Some((k, since)) = p.offence else { return 0.0 };
    let on = |n: usize| if n == 0 { 1.0 } else { out[k].get(n - 1).copied().unwrap_or(0.0) };
    let cups = if [2, 3].contains(&k) { [0, 0] } else { p.cups };
    // Where we know he has missed every match since, only the longer bans are left.
    let so_far = if p.missed.is_some() { on(since + cups[0]) } else { 1.0 };
    if so_far <= 0.0 { 0.0 } else { (on(since + cups[1] + ahead as usize) / so_far).min(0.995) }
}
/// Matches missed because of the ban say nothing about his place in the side.
pub fn form(out: &Bans, p: &SoFar) -> SoFar {
    match (p.offence, p.missed) {
        (Some((k, since)), Some(m)) if since > 0 && m <= since as f64 && out[k][since - 1] > 0.3 => SoFar { missed: Some(0.0), ..*p },
        _ => *p,
    }
}
fn logistic(b: &[f64], x: &[f64]) -> f64 {
    1.0 / (1.0 + (-b.iter().zip(x).map(|(a, b)| a * b).sum::<f64>()).exp())
}
impl Chances {
    pub fn start(&self, keeper: bool, p: &SoFar, ahead: f64) -> f64 {
        logistic(&self.start[!keeper as usize], &features(&form(&self.out, p), ahead, self.dated, self.bend)) * (1.0 - banned(&self.out, p, ahead))
    }
    pub fn enter(&self, keeper: bool, p: &SoFar, ahead: f64) -> f64 {
        logistic(&self.enter[!keeper as usize], &features(&form(&self.out, p), ahead, self.dated, self.bend)) * (1.0 - banned(&self.out, p, ahead))
    }
}

struct Case {
    land: usize,
    season: u16,
    keeper: bool,
    so_far: SoFar,
    ahead: f64,
    started: bool,
    played: bool,
    block: u32,
    /// Matches from the offence to this one in which a ban could be served: a sending-off also
    /// counts for domestic cups, a total of league bookings does not.
    turn: usize,
    /// Every domestic cup tie in between is on file.
    known: bool,
}

/// The latest offence within five matches that may cost a ban in England: two yellows, a straight
/// red, a fifth booking by match 19 (one match), a tenth by match 32 (two) or a fifteenth.
/// `now`: this season's matches of the club, each with the player's (yellows, straight red).
/// `last`: the last of them he played in, if known. Once he has played again the ban is over.
pub fn offence(now: &[(u8, bool)], keeper: bool, last: Option<usize>) -> Option<(usize, usize)> {
    let booked = |x: &(u8, bool)| x.0 == 1 && !x.1;
    (0..now.len().min(5)).find_map(|since| {
        let i = now.len() - 1 - since;
        let total = now[..=i].iter().filter(|x| booked(x)).count();
        let kind = match now[i] {
            _ if last.is_some_and(|l| l > i) => return None,
            (_, true) => if keeper { 4 } else { 1 },
            (2.., _) => 0,
            x if booked(&x) && total == 5 && i < 19 => 2,
            x if booked(&x) && (total == 10 && i < 32 || total == 15) => 3,
            _ => return None,
        };
        Some((kind, since))
    })
}

const LANDS: [usize; 5] = [0, 2, 3, 4, 5];
/// Every squad member of every club, seen from several points of each season, against later matches.
fn cases(b: &Book, role: &HashMap<u32, u8>, lands: &[usize], from: &dyn Fn(usize) -> bool, ahead: &[usize]) -> Vec<Case> {
    let mut out = vec![];
    for l in lands {
        let mut clubs: Vec<u32> = b.club[*l].values().copied().collect();
        clubs.sort();
        for c in clubs {
            let full: Vec<&Sheet> = b.sheets[&c].iter().filter(|s| s.squad.iter().filter(|q| q.started).count() == 11).collect();
            for list in full.chunk_by(|a, b| a.season == b.season) {
                for now in (1..list.len()).filter(|n| from(*n)) {
                    let mut known: HashMap<u32, (f64, f64, Option<usize>)> = HashMap::default();
                    for (i, g) in list[..now].iter().enumerate() {
                        for p in &g.squad {
                            let e = known.entry(p.player).or_default();
                            let on = p.started || p.minutes > 0.0;
                            e.0 += p.started as u8 as f64;
                            e.1 += on as u8 as f64;
                            if on { e.2 = Some(i) }
                        }
                    }
                    let mut men: Vec<_> = known.into_iter().collect();
                    men.sort_by_key(|x| x.0);
                    for (id, (starts, apps, last)) in men {
                        let cards: Vec<(u8, bool)> = list[..now].iter().map(|g| g.squad.iter().find(|q| q.player == id).map_or((0, false), |q| (q.yellow, q.red > 0))).collect();
                        let so_far = SoFar { games: now as f64, starts, appearances: apps, missed: Some(last.map_or(now as f64, |l| (now - 1 - l) as f64)), offence: offence(&cards, role.get(&id) == Some(&0), last), shown: None, cups: [0, 0] };
                        let cups = |to: i32| so_far.offence.map_or(0, |(_, s)| b.dates[&c].iter().filter(|d| d.1 == 2 && d.0 > list[now - 1 - s].date && d.0 < to).count());
                        for a in ahead {
                            let Some(g) = list.get(now + a - 1) else { continue };
                            let q = g.squad.iter().find(|q| q.player == id);
                            let started = q.is_some_and(|q| q.started);
                            let so_far = SoFar { cups: [cups(list[now - 1].date + 1), cups(g.date)], ..so_far };
                            out.push(Case { land: *l, season: g.season, keeper: role.get(&id) == Some(&0), so_far, ahead: *a as f64, started, played: started || q.is_some_and(|q| q.minutes > 0.0), block: g.date as u32 / 7, turn: so_far.offence.map_or(0, |(k, s)| s + a + if [2, 3].contains(&k) { 0 } else { so_far.cups[1] }), known: LEAGUE_CUP.contains(&g.season) || g.date - day(&format!("{}-01-01", g.season + 1)).unwrap() > 0 });
                        }
                    }
                }
            }
        }
    }
    out.sort_by_key(|c| c.block);
    out
}

fn fit(cases: &[&Case], dated: bool, bend: bool) -> Chances {
    let one = |keeper: bool, enter: bool| {
        // Players serving a ban say nothing about form; the ban is added afterwards.
        let v: Vec<&&Case> = cases.iter().filter(|c| c.keeper == keeper && c.so_far.offence.is_none() && !(enter && c.started)).collect();
        let x: Vec<f64> = v.iter().flat_map(|c| features(&c.so_far, c.ahead, dated, bend)).collect();
        let y: Vec<f64> = v.iter().map(|c| if enter { c.played } else { c.started } as u8 as f64).collect();
        glm::fit(Link::Logit, &x, S, &y, &vec![0.0; y.len()], &vec![1.0; y.len()], 1.0)
    };
    Chances { start: [one(true, false), one(false, false)], enter: [one(true, true), one(false, true)], dated, bend, out: Bans::default() }
}

/// Seasons whose League Cup ties are on file. In the others a ban served there, before January,
/// looks like no ban at all.
const LEAGUE_CUP: [u16; 2] = [2023, 2025];
/// Since 2018/19 league bookings are counted apart from the cups, so older totals say nothing about today's.
const OWN_COUNT: u16 = 2018;
/// How long a ban lasts: one minus the matches really played over those expected from form.
/// `cases` must look from the match of the offence at each of the next five.
fn bans(cases: &[&Case], m: &Chances, own_count: u16, cups: bool) -> Bans {
    let mut n = [[(0.0, 0.0, 0.0); 5]; 5];
    for c in cases {
        let Some((k, 0)) = c.so_far.offence else { continue };
        let turn = if cups { c.turn } else { c.ahead as usize };
        if turn > 5 || if [2, 3].contains(&k) { c.season < own_count } else { cups && !c.known } { continue }
        let p = SoFar { offence: None, missed: Some(0.0), ..c.so_far };
        let s = m.start(c.keeper, &p, c.ahead);
        let e = &mut n[k][turn - 1];
        *e = (e.0 + c.played as u8 as f64, e.1 + s + (1.0 - s) * m.enter(c.keeper, &p, c.ahead), e.2 + 1.0);
    }
    // Goalkeepers are seldom sent off: three outfield cases steady theirs.
    for j in 0..5 { let (a, b, c) = n[1][j]; if c > 0.0 { n[4][j].0 += 3.0 * a / c; n[4][j].1 += 3.0 * b / c } }
    n.map(|r| {
        let mut before = 0.995_f64;
        r.map(|(got, want, _)| {
            let x: f64 = 1.0 - (got + 0.02) / (want + 0.02);
            // A ban that costs less than one match in ten is not told apart from ordinary rotation.
            before = if want < 3.0 || x < 0.1 { 0.0 } else { x.min(before) };
            before
        })
    })
}

/// (with dates, totals only), learned on seasons before `before`.
pub fn learn(b: &Book, before: u16) -> (Chances, Chances) {
    let role = crate::race::roles();
    let ((dated, totals), every) = rayon::join(
        || {
            let all = cases(b, &role, &LANDS, &|n| [6, 10, 14, 17, 22, 28].contains(&n), &[1, 2, 4, 8, 15]);
            let v: Vec<&Case> = all.iter().filter(|c| c.season < before).collect();
            rayon::join(|| fit(&v, true, true), || fit(&v, false, false))
        },
        || cases(b, &role, &[0], &|_| true, &[1, 2, 3, 4, 5]),
    );
    let out = bans(&every.iter().filter(|c| c.season < before).collect::<Vec<_>>(), &dated, OWN_COUNT, true);
    (Chances { out, ..dated }, Chances { out, ..totals })
}

/// Learns on seasons before `from`, judges Premier League matches after.
pub fn audit(b: &Book, from: u16) {
    let role = crate::race::roles();
    let all = cases(b, &role, &LANDS, &|n| [6, 10, 14, 17, 22, 28].contains(&n), &[1, 2, 4, 8, 15]);
    for (name, keeper) in [("goalkeepers", true), ("outfield players", false)] {
        let v: Vec<&Case> = all.iter().filter(|c| c.land == 0 && c.keeper == keeper && c.season < 2025 && c.so_far.games >= 14.0 && c.so_far.starts == c.so_far.games).collect();
        let part = |lo: f64, hi: f64| { let x: Vec<f64> = v.iter().filter(|c| c.ahead >= lo && c.ahead < hi).map(|c| c.started as u8 as f64).collect(); format!("{:.4} (n {})", crate::util::mean(&x), x.len()) };
        println!("{name} who started every match so far start again: next two {}, 3 to 8 ahead {}, 9 or more {}", part(0.0, 3.0), part(3.0, 9.0), part(9.0, 99.0));
    }
    let home: Vec<&Case> = all.iter().filter(|c| c.season < from && c.land == 0).collect();
    let five: Vec<&Case> = all.iter().filter(|c| c.season < from).collect();
    let models = [("season totals only, five leagues", fit(&five, false, false)), ("last appearance, straight line, England only (first release)", fit(&home, true, false)), ("the same, five leagues", fit(&five, true, false)), ("last appearance, first miss counts more, five leagues", fit(&five, true, true))];
    let every = cases(b, &role, &[0], &|_| true, &[1, 2, 3, 4, 5]);
    let next: Vec<&Case> = every.iter().filter(|c| c.season < from).collect();
    let judge = |test: &[&Case], m: &Chances| -> Vec<Judged> {
        test.iter().map(|c| { let p = m.start(c.keeper, &c.so_far, c.ahead).clamp(1e-6, 1.0 - 1e-6); Judged { p: [p, 1.0 - p, 0.0], exact: 1.0, result: !c.started as usize, block: c.block } }).collect()
    };
    let bins = |test: &[&Case], v: &[Judged]| {
        let mut bins = vec![(0.0, 0.0, 0.0f64); 5];
        for (c, q) in test.iter().zip(v) {
            let b = &mut bins[((q.p[0] * 5.0) as usize).min(4)];
            b.0 += q.p[0];
            b.1 += c.started as u8 as f64;
            b.2 += 1.0;
        }
        bins.iter().map(|b| format!("{:.2}/{:.2}", b.0 / b.2.max(1.0), b.1 / b.2.max(1.0))).collect::<Vec<_>>().join(" ")
    };
    let say = |name: &str, test: &[&Case], old: &Chances, new: &Chances| {
        let (o, v) = (judge(test, old), judge(test, new));
        let (d, lo, hi) = crate::metrics::paired(&o, &v, Judged::log_loss);
        println!("   {name}: loss {:.4}, change {d:+.4} [{lo:+.4}, {hi:+.4}]; said/happened {}", v.iter().map(Judged::log_loss).sum::<f64>() / v.len() as f64, bins(test, &v));
    };
    for near in [true, false] {
        let test: Vec<&Case> = all.iter().filter(|c| c.land == 0 && c.season >= from && (c.ahead < 3.0) == near).collect();
        println!("starting eleven, Premier League {from}/{} on, {} (n {}), change against the first release:", (from + 1) % 100, if near { "next two matches" } else { "4 to 15 matches ahead" }, test.len());
        for (n, m) in &models {
            say(n, &test, &models[1].1, m);
        }
        let new: Vec<&Case> = test.iter().copied().filter(|c| c.so_far.missed.unwrap() > 0.0 && c.so_far.starts > 0.4 * c.so_far.games).collect();
        println!("   regulars missing from the last match (n {}):", new.len());
        say(models[3].0, &new, &models[1].1, &models[3].1);
    }
    let best = &models[3].1;
    if let Ok(path) = std::env::var("AUDIT_STARTS") { // AUDIT: every judged start chance with what happened
        let mut o = String::from("season,block,keeper,ahead,missed,share,p,started,enter,played\n");
        for c in all.iter().filter(|c| c.land == 0 && c.season >= from) {
            let (p, q) = (best.start(c.keeper, &c.so_far, c.ahead), best.enter(c.keeper, &c.so_far, c.ahead));
            o += &format!("{},{},{},{},{},{:.4},{p:.6},{},{q:.6},{}\n", c.season, c.block, c.keeper as u8, c.ahead, c.so_far.missed.unwrap_or(-1.0), c.so_far.starts / c.so_far.games, c.started as u8, c.played as u8);
        }
        std::fs::write(path, o).unwrap();
        return;
    }
    let (first, out) = (bans(&next, best, 0, false), bans(&next, best, OWN_COUNT, true));
    println!("still banned in the first, second, ... match after the offence, England before {from}:");
    for (k, name) in ["two yellows", "straight red, outfield", "fifth booking by match 19", "tenth by match 32, or fifteenth", "straight red, goalkeeper"].iter().enumerate() {
        println!("   {name}: {}", out[k].map(|x| format!("{x:.3}")).join(" "));
    }
    let (old, with) = (Chances { out: first, ..best.clone() }, Chances { out, ..best.clone() });
    let test: Vec<&Case> = every.iter().filter(|c| c.season >= from && c.ahead <= 3.0 && c.so_far.offence.is_some()).collect();
    println!("players with a recent offence, next three matches (n {}):", test.len());
    say("bans ignored", &test, best, best);
    say("bans, all seasons, cups not counted", &test, best, &old);
    say("bans, own count since 2018/19, cups known, against that", &test, &old, &with);
    let sure: Vec<&Case> = test.iter().copied().filter(|c| c.turn == 1).collect();
    say("the first match after the offence, the same", &sure, &old, &with);
}

#[cfg(test)]
mod tests {
    use super::offence;
    #[test]
    fn bans_follow_the_published_totals() {
        let told = |v: &[(u8, bool)]| offence(v, false, None);
        let (y, o, two, red) = ((1u8, false), (0u8, false), (2u8, false), (0u8, true));
        assert_eq!(told(&[y, y, y, y, y]), Some((2, 0)));
        assert_eq!(told(&[y, y, y, y, y, o]), Some((2, 1)));
        assert_eq!(told(&[y, y, y, y]), None);
        // The fifth booking after match 19 costs nothing.
        let mut late = vec![o; 16];
        late.extend([y; 5]);
        assert_eq!(told(&late), None);
        assert_eq!(told(&[o, o, two]), Some((0, 0)));
        assert_eq!(told(&[o, red, o]), Some((1, 1)));
        assert_eq!(told(&[red, o, o, o, o, o]), None);
        assert_eq!(offence(&[o, red, o], true, Some(1)), Some((4, 1)));
        assert_eq!(offence(&[o, red, o], false, Some(2)), None, "he has played since");
        // The booking that led to a dismissal does not count towards the total.
        assert_eq!(told(&[y, y, y, two, o, y]), Some((0, 2)));
    }
}
