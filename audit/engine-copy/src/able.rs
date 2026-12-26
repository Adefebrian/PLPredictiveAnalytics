// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! Every man of this season's squads: is he at the club on the day, is he fit, is he banned.
use crate::data::{CH, Dataset};
use crate::health::{Learned, Man, Records, State, file_ends};
use crate::lineups::{Chances, SoFar, banned, form};
use crate::moves::{self, Move, window};
use crate::roster::{Player, Roster};
use crate::util::{HashMap, Rng};

pub struct Able {
    pub know: Learned,
    pub moves: Vec<Move>,
    /// League matches left, by club, in order.
    pub left: HashMap<u16, Vec<i32>>,
    pub men: Vec<One>,
}
/// One man of the roster.
#[derive(Clone, Debug, Default)]
pub struct One {
    /// Chance to be fit for each league match left; new injury costing one match, and eight.
    pub man: Man,
    pub fit: Vec<f64>,
    pub any: f64,
    pub long: f64,
    /// The injury file had him out on its last day and he has not played since.
    pub injury: Option<(String, i32)>,
    /// Chance that he leaves in January.
    pub leaves: f64,
    /// Rows of data/moves.json on which he leaves this club, or joins it.
    pub out: Option<usize>,
    pub back: Option<usize>,
    /// He is another club's player: never here, or only after his loan ends.
    pub gone: bool,
    pub from: Option<i32>,
    /// Last day of his loan to this club, when it ends before the season.
    pub to: Option<i32>,
    /// On loan from a Premier League club to another: the days on which the two meet.
    pub parent: Option<u16>,
    pub barred: Vec<i32>,
    /// He has first-team matches on record, here or at the club that had him on loan.
    pub senior: bool,
}

/// The club's league matches played and left.
fn matches(d: &Dataset, today: i32) -> (HashMap<u16, Vec<i32>>, HashMap<u16, Vec<i32>>) {
    let mut by = [HashMap::default(), HashMap::default()] as [HashMap<u16, Vec<i32>>; 2];
    let played = d.as_of(today).matches().iter().map(|m| m.f).filter(|f| f.season == 2026).collect::<Vec<_>>();
    for (k, f) in played.iter().map(|f| (0, f)).chain(d.upcoming.iter().map(|x| (1, &x.1))) {
        for c in [f.home, f.away] { by[k].entry(c).or_default().push(f.date) }
    }
    by.iter_mut().for_each(|m| m.values_mut().for_each(|v| v.sort()));
    let [a, b] = by;
    (a, b)
}
/// The row on which a man leaves, or joins, a club.
fn row(v: &[Move], p: &Player, club: impl Fn(&Move) -> Option<u16>) -> Option<usize> {
    let mine: Vec<(usize, String)> = v.iter().enumerate().filter(|(_, m)| club(m) == Some(p.club)).map(|(i, m)| (i, m.player.clone())).collect();
    mine.iter().find(|m| m.1 == p.name).map(|m| m.0)
}

impl Able {
    pub fn new(d: &Dataset, r: &Roster, rec: &Records, know: Learned, today: i32) -> Able {
        let moves = moves::load(d);
        let (played, left) = matches(d, today);
        let exits = crate::whereabouts::load(d);
        let men = r.players.iter().map(|p| {
            let (dates, next) = (&played[&p.club], &left[&p.club]);
            let next: Vec<f64> = next.iter().map(|d| *d as f64).collect();
            let s = p.so_far.unwrap_or_default();
            let (id, n) = (p.transfermarkt.unwrap_or(0), dates.len());
            let share = (p.minutes.unwrap_or(p.nineties * 90.0) / (90.0 * n as f64)).clamp(0.0, 1.0);
            let man = Man { role: p.role, ..rec.man(id, today, share, true) };
            let mut one = One { out: row(&moves, p, |m| m.club), back: row(&moves, p, |m| m.to_club), ..Default::default() };
            one.senior = p.career_nineties > 0.0 || r.players.iter().any(|q| q.name == p.name && q.so_far.is_some_and(|s| s.appearances > 0.0));
            let state = if let Some(missed) = s.missed {
                let last = n.checked_sub(missed as usize + 1);
                let end = file_ends();
                let open = rec.open(id, end).filter(|_| last.is_none_or(|l| dates[l] < end));
                one.injury = open.map(|s| (s.what.clone(), s.from));
                let known = last.is_none_or(|l| dates[l] < end).then(|| (end, open.map_or(State::free(), |s| State::hurt(s.kind, s.from as f64))));
                know.model.now(&man, dates, s.appearances, last, known)
            } else {
                know.model.unseen(&man, dates)
            };
            (one.fit, one.any, one.long) = know.model.ahead(state, &man, *dates.last().unwrap() as f64, &next);
            one.leaves = know.stay.chance(&moves::row_of(share, s.missed, man.age, p.role == 0, rec.came(id, today), true));
            if let Some(m) = one.out.map(|i| &moves[i]) {
                // Nobody has kept count of how often a reported exit happens. A named man is put level
                // with the tenth of men most likely to go, at least.
                one.leaves = if m.sure() { 1.0 } else { one.leaves.max(know.stay.high) };
            }
            one.gone = p.left || p.away.is_some();
            one.from = p.away.as_ref().and_then(|e| e.until).map(|u| u + 1);
            if let Some((parent, until)) = crate::whereabouts::lent(&exits, p, today).filter(|_| !one.gone) {
                (one.parent, one.to) = (Some(parent), until);
                if p.comp == crate::data::PL && d.registry[parent as usize].competition == "Premier League" {
                    one.barred = d.upcoming.iter().map(|x| x.1).filter(|f| [f.home, f.away].contains(&p.club) && [f.home, f.away].contains(&parent)).map(|f| f.date).collect();
                }
            }
            one.man = man;
            one
        }).collect();
        Able { know, moves, left, men }
    }
    /// Chance that a man is his club's on a day.
    pub fn here(&self, i: usize, date: i32) -> f64 {
        let (one, (open, close)) = (&self.men[i], window());
        // A day somewhere in the window, each as likely as the next.
        let passed = |d: i32| ((d - open) as f64 / (close - open + 1) as f64).clamp(0.0, 1.0);
        if let Some(m) = one.back.map(|k| &self.moves[k]) {
            // Reported only: no record says how often such a return happens, so one in two.
            return m.first_day.or(one.from).map_or_else(|| passed(date), |f| (date >= f) as u8 as f64) * if m.sure() { 1.0 } else { 0.5 };
        }
        if one.gone { return one.from.is_some_and(|f| date >= f) as u8 as f64 }
        if one.barred.contains(&date) || one.to.is_some_and(|l| date > l) { return 0.0 }
        match one.out.map(|k| &self.moves[k]) {
            Some(m) if m.sure() => m.last_day.or(one.to).map_or_else(|| 1.0 - passed(date), |l| (date <= l) as u8 as f64),
            _ => 1.0 - one.leaves * self.know.stay.gone(date - open),
        }
    }
    /// In one drawn season: is a man whose published move has no day at this club on `date`? None: no such move.
    pub fn there(&self, i: usize, date: i32, seed: u64) -> Option<bool> {
        let one = &self.men[i];
        let k = one.back.or(one.out)?;
        let m = &self.moves[k];
        if !m.sure() || m.last_day.or(one.to).is_some() || m.first_day.or(one.from).is_some() { return None }
        let (open, close) = window();
        let last = open + (Rng::new(seed ^ (k as u64 + 1) * 0x9E37_79B9).f() * (close - open + 1) as f64) as i32;
        Some((date > last) == one.back.is_some())
    }
    /// Starting and entering, before the eleven is made up. `fitness`: use the injury model too.
    pub fn raw(&self, p: &Player, i: usize, ahead: f64, date: i32, rules: (&Chances, &Chances), fitness: bool) -> (f64, f64) {
        let one = &self.men[i];
        let here = self.here(i, date);
        if one.back.is_some() {
            let b = self.know.back[!one.senior as usize];
            return (b[0] * here, b[1] * here);
        }
        let s = if p.so_far.is_some() { with_cups(p, date) } else { SoFar { games: 16.0, ..Default::default() } };
        let m = if s.missed.is_some() { rules.0 } else { rules.1 };
        if p.role == 0 {
            // For goalkeepers neither model was proven better: only published moves count.
            let here = if one.out.is_some() || here <= 0.0 { here } else { 1.0 };
            return (m.start(true, &s, ahead) * here, m.enter(true, &s, ahead) * here);
        }
        let free = 1.0 - banned(&m.out, &s, ahead);
        let (a, b) = self.know.plays(&form(&m.out, &s), ahead, fitness.then(|| one.fit[ahead as usize - 1]));
        (a * free * here, b * free * here)
    }
    /// Chance that he can play in his club's league match `ahead`: fit, free of a ban and still there.
    /// Nothing that needs him on the pitch may be likelier than this.
    pub fn free(&self, p: &Player, i: usize, ahead: f64, date: i32, out: &crate::lineups::Bans, fitness: bool) -> f64 {
        let one = &self.men[i];
        let fit = if fitness { one.fit[ahead as usize - 1] } else { 1.0 };
        fit * (1.0 - banned(out, &with_cups(p, date), ahead)) * self.here(i, date)
    }
    /// The same for each league match left.
    pub fn next(&self, p: &Player, i: usize, out: &crate::lineups::Bans) -> Vec<f64> {
        self.left[&p.club].iter().enumerate().map(|(k, d)| self.free(p, i, k as f64 + 1.0, *d, out, true)).collect()
    }
}

/// Every Premier League and Championship club enters the FA Cup in the third round, played from
/// 8 to 11 January 2027. A sending-off is served there too.
const THIRD_ROUND: &str = "2027-01-11";
fn with_cups(p: &Player, date: i32) -> SoFar {
    let s = p.so_far.unwrap_or_default();
    SoFar { cups: [0, (date > crate::util::day(THIRD_ROUND).unwrap()) as usize], ..s }
}

/// Men who come back to one of the clubs but are not on its list. Only a man with playing data here is added.
pub fn arrivals(d: &Dataset, out: &mut Vec<Player>) {
    for m in moves::load(d) {
        let Some(to) = m.to_club else { continue };
        if out.iter().any(|p| p.club == to && p.name == m.player) { continue }
        let Some(from) = m.club.and_then(|c| out.iter().find(|p| p.club == c && p.name == m.player)) else { continue };
        let comp = if d.registry[to as usize].competition == "Premier League" { crate::data::PL } else { CH };
        let games = out.iter().find(|p| p.club == to).and_then(|p| p.so_far).map_or(0.0, |s| s.games);
        out.push(Player { name: m.player.clone(), club: to, comp, position: from.position.clone(), role: from.role, minutes: (comp == crate::data::PL).then_some(0.0), so_far: Some(SoFar { games, missed: (comp == crate::data::PL).then_some(games), ..Default::default() }), ..Default::default() });
    }
}

#[cfg(test)]
mod tests {
    use crate::data::Dataset;
    use crate::util::day;
    use crate::world::World;
    #[test]
    fn men_play_only_where_they_are_and_never_for_two_clubs() {
        let d = Dataset::load();
        let today = d.last_day() + 1;
        let w = World::learn(d, today);
        let at = |s: &str| day(s).unwrap();
        for (i, one) in w.able.men.iter().enumerate() {
            let p = &w.roster.players[i];
            for date in w.able.left[&p.club].iter() {
                let x = w.able.here(i, *date);
                assert!((0.0..=1.0).contains(&x));
                // Without a deal, and unless he is another club's man, nobody is ruled out.
                if one.back.is_none() && !one.gone && one.to.is_none() && one.barred.is_empty() && one.out.is_none_or(|k| !w.able.moves[k].sure()) { assert!(x > 0.0 && x <= 1.0) }
            }
            if let Some(l) = one.out.and_then(|k| w.able.moves[k].last_day) { assert_eq!((w.able.here(i, l), w.able.here(i, l + 1)), (1.0, 0.0), "{}", p.name) }
            if let Some(f) = one.back.and_then(|k| w.able.moves[k].first_day) { assert_eq!((w.able.here(i, f - 1), w.able.here(i, f)), (0.0, 1.0), "{}", p.name) }
        }
        // A man with a row at two of our clubs is at exactly one of them on every day of every drawn season.
        let two: Vec<Vec<usize>> = w.able.moves.iter().filter(|m| m.club.is_some() && m.to_club.is_some()).map(|m| (0..w.able.men.len()).filter(|i| w.roster.players[*i].name == m.player).collect()).collect();
        for pair in two.iter().filter(|p| p.len() == 2) {
            for season in 0..50 { for date in at("2026-12-26")..at("2027-02-10") {
                assert_eq!(pair.iter().filter(|i| w.able.there(**i, date, season).unwrap_or_else(|| w.able.here(**i, date) == 1.0)).count(), 1);
            } }
        }
        // One person, one club, one day: people are told apart by their articles and dates of birth.
        let men = &w.roster.players;
        let same = |a: usize, b: usize| {
            let (p, q) = (&men[a], &men[b]);
            p.transfermarkt.is_some() && p.transfermarkt == q.transfermarkt || p.article.is_some() && p.article == q.article || crate::util::plain(&p.name) == crate::util::plain(&q.name) && (p.born.is_none() || q.born.is_none() || p.born == q.born)
        };
        let mut pairs = 0;
        for a in 0..men.len() { for b in a + 1..men.len() {
            if men[a].club == men[b].club || !same(a, b) { continue }
            pairs += 1;
            for date in &w.able.left[&men[a].club] {
                assert!(!w.able.left[&men[b].club].contains(date) || w.able.here(a, *date) == 0.0 || w.able.here(b, *date) == 0.0, "{} can play for two clubs on {}", men[a].name, crate::util::date_string(*date));
            }
        } }
        assert!(pairs > 20, "only {pairs} men with two clubs this season");
        let davies: Vec<_> = men.iter().filter(|p| p.name == "Ben Davies").map(|p| p.born).collect();
        assert!(davies.len() == 2 && davies[0] != davies[1] && davies.iter().all(|b| b.is_some()), "two men, one name");
        // Nobody plays more often than he can, and a banned man hardly at all.
        for p in w.plans().iter() { for s in 0..2 { for (q, f) in p.who[s].iter().zip(&p.free[s]) {
            assert!(q.start + (1.0 - q.start) * q.enter <= f + 1e-9, "plays {} but can {f}", q.start + (1.0 - q.start) * q.enter);
        } } }
        // Every plan holds only men who can be there.
        for p in w.plans().iter() { for s in 0..2 { assert!(p.squad[s].iter().all(|i| w.able.here(*i, p.f.date) > 0.0)); assert!((p.who[s].iter().map(|q| q.start).sum::<f64>() - 11.0).abs() < 0.02 || p.who[s].iter().filter(|q| q.role == 0).count() < 2) } }
    }
}
