//! What is known on the morning of a match besides results: rest and midweek
//! matches, squad value, players likely to be missing (banned or not seen in
//! recent squads), new managers, promoted clubs, and what is left to play for.
//! Every lookup takes the match date and uses earlier rows only.
use crate::data::{CH, Dataset, PL, Table, Worlds};
use crate::lab::Lab;
use crate::util::{HashMap, day, mean};
use rayon::prelude::*;

/// One club in one league match.
#[derive(Clone, Default)]
pub struct Sheet {
    pub date: i32,
    pub season: u16,
    /// (player, started, minutes, yellows, red, goals, assists); bench players who stayed there have 0 minutes.
    pub squad: Vec<Seen>,
    pub manager: String,
}
#[derive(Clone, Copy, Default, Debug)]
pub struct Seen {
    pub player: u32,
    pub started: bool,
    pub minutes: f32,
    pub yellow: u8,
    pub red: u8,
    pub goals: u8,
    pub assists: u8,
}

pub struct Book {
    /// League matches of each club, date order.
    pub sheets: HashMap<u32, Vec<Sheet>>,
    /// Every match of each club: (date, 0 league, 1 Europe, 2 domestic cup).
    pub dates: HashMap<u32, Vec<(i32, u8)>>,
    value: HashMap<u32, Vec<(i32, f32)>>,
    /// Moves: player to (date, from, to).
    moves: HashMap<u32, Vec<(i32, u32, u32)>>,
    /// Arrivals by club: (date, player).
    arrivals: HashMap<u32, Vec<(i32, u32)>>,
    /// Transfermarkt club of each (country, club).
    pub club: Vec<HashMap<u16, u32>>,
}

pub const CODES: [Option<&str>; 6] = [Some("GB1"), None, Some("ES1"), Some("L1"), Some("IT1"), Some("FR1")];

impl Book {
    pub fn load(worlds: Worlds) -> Book {
        let codes: Vec<&str> = CODES.iter().flatten().copied().collect();
        let g = Table::read("transfermarkt/games.csv");
        let (mut dates, mut sheets): (HashMap<u32, Vec<(i32, u8)>>, HashMap<u32, Vec<Sheet>>) = Default::default();
        let mut place: HashMap<(u32, u32), usize> = HashMap::default();
        let mut score: HashMap<(usize, i32, u8, u8), Vec<(u32, u32)>> = HashMap::default();
        let mut rows: Vec<_> = g.rows.iter().filter_map(|r| Some((day(g.s(r, "date"))?, r))).collect();
        rows.sort_by_key(|x| x.0);
        for (date, r) in rows {
            let comp = g.s(r, "competition_id");
            let id = |k: &str| g.s(r, k).parse::<u32>().ok();
            let (Some(game), Some(h), Some(a)) = (id("game_id"), id("home_club_id"), id("away_club_id")) else { continue };
            let kind = match g.s(r, "competition_type") { "domestic_league" => 0, "domestic_cup" => 2, _ if ["CL", "EL", "UCOL", "CLQ", "ELQ", "ECLQ", "USC"].contains(&comp) => 1, _ => 2 };
            dates.entry(h).or_default().push((date, kind));
            dates.entry(a).or_default().push((date, kind));
            if let Some(l) = CODES.iter().position(|c| *c == Some(comp)) {
                let season = g.s(r, "season").parse().unwrap();
                for (c, k) in [(h, "home_club_manager_name"), (a, "away_club_manager_name")] {
                    let v = sheets.entry(c).or_default();
                    place.insert((game, c), v.len());
                    v.push(Sheet { date, season, squad: vec![], manager: g.s(r, k).to_string() });
                }
                if let (Some(x), Some(y)) = (g.n(r, "home_club_goals"), g.n(r, "away_club_goals")) {
                    score.entry((l, date, x as u8, y as u8)).or_default().push((h, a));
                }
            }
        }
        // Names are matched by votes: same league, same day, same score.
        let club = worlds.iter().enumerate().map(|(l, d)| {
            let mut votes: HashMap<u16, HashMap<u32, i32>> = HashMap::default();
            for m in d.judge_rows().iter().filter(|m| m.f.comp == PL) {
                for (h, a) in score.get(&(l, m.f.date, m.hg, m.ag)).into_iter().flatten() {
                    *votes.entry(m.f.home).or_default().entry(*h).or_default() += 1;
                    *votes.entry(m.f.away).or_default().entry(*a).or_default() += 1;
                }
            }
            votes.into_iter().map(|(c, v)| (c, v.into_iter().max_by_key(|x| (x.1, x.0)).unwrap().0)).collect()
        }).collect();
        let t = Table::read_if("transfermarkt/game_lineups.csv", |c, r| { let k = (r[c["game_id"]].parse().unwrap_or(0), r[c["club_id"]].parse().unwrap_or(0)); place.contains_key(&k) });
        for r in &t.rows {
            let n = |k: &str| t.s(r, k).parse::<u32>().unwrap_or(0);
            let s = &mut sheets.get_mut(&n("club_id")).unwrap()[place[&(n("game_id"), n("club_id"))]];
            if !s.squad.iter().any(|q| q.player == n("player_id")) {
                s.squad.push(Seen { player: n("player_id"), started: t.s(r, "type") == "starting_lineup", ..Default::default() });
            }
        }
        let t = Table::read_if("transfermarkt/appearances.csv", |c, r| codes.contains(&&r[c["competition_id"]]));
        for r in &t.rows {
            let n = |k: &str| t.s(r, k).parse::<u32>().unwrap_or(0);
            let Some(i) = place.get(&(n("game_id"), n("player_club_id"))) else { continue };
            let s = &mut sheets.get_mut(&n("player_club_id")).unwrap()[*i].squad;
            let k = s.iter().position(|q| q.player == n("player_id")).unwrap_or_else(|| { s.push(Seen { player: n("player_id"), ..Default::default() }); s.len() - 1 });
            let q = &mut s[k];
            (q.minutes, q.yellow, q.red, q.goals, q.assists) = (n("minutes_played") as f32, n("yellow_cards") as u8, n("red_cards") as u8, n("goals") as u8, n("assists") as u8);
        }
        let t = Table::read("transfermarkt/player_valuations.csv");
        let mut value: HashMap<u32, Vec<(i32, f32)>> = HashMap::default();
        for r in &t.rows {
            if let (Ok(p), Some(d), Some(v)) = (t.s(r, "player_id").parse(), day(t.s(r, "date")), t.n(r, "market_value_in_eur")) {
                value.entry(p).or_default().push((d, v as f32 / 1e6));
            }
        }
        value.values_mut().for_each(|v| v.sort_by_key(|x| x.0));
        let t = Table::read("transfermarkt/transfers.csv");
        let (mut moves, mut arrivals): (HashMap<u32, Vec<(i32, u32, u32)>>, HashMap<u32, Vec<(i32, u32)>>) = Default::default();
        for r in &t.rows {
            if let (Ok(p), Some(d), Ok(from), Ok(to)) = (t.s(r, "player_id").parse(), day(t.s(r, "transfer_date")), t.s(r, "from_club_id").parse(), t.s(r, "to_club_id").parse()) {
                moves.entry(p).or_default().push((d, from, to));
                arrivals.entry(to).or_default().push((d, p));
            }
        }
        moves.values_mut().for_each(|v| v.sort());
        Book { sheets, dates, value, moves, arrivals, club }
    }

    /// Test helper: replaces everything on record from `day` on with noise.
    #[cfg(test)]
    pub fn scramble_from(&mut self, day: i32) {
        let mut r = crate::util::Rng::new(5);
        for s in self.sheets.values_mut().flatten().filter(|s| s.date >= day) {
            s.manager = "nobody".into();
            s.squad.iter_mut().for_each(|q| *q = Seen { player: r.below(900_000) as u32, started: r.f() < 0.5, minutes: 90.0, yellow: r.below(3) as u8, red: r.below(2) as u8, goals: r.below(9) as u8, assists: 5 });
        }
        self.value.values_mut().flatten().filter(|x| x.0 >= day).for_each(|x| x.1 = r.f() as f32 * 500.0);
        self.moves.values_mut().flatten().filter(|x| x.0 >= day).for_each(|x| x.2 = r.below(900) as u32);
        self.arrivals.values_mut().flatten().filter(|x| x.0 >= day).for_each(|x| x.1 = r.below(900_000) as u32);
    }

    /// Latest valuation published before `today`, in millions of euro.
    pub fn worth(&self, player: u32, today: i32) -> Option<f64> {
        let v = self.value.get(&player)?;
        let k = v.partition_point(|x| x.0 < today);
        (k > 0).then(|| v[k - 1].1 as f64)
    }
    /// Whether a value was set for him from `from` up to `to`.
    pub fn valued_since(&self, player: u32, from: i32, to: i32) -> bool { self.value.get(&player).is_some_and(|v| v.iter().any(|x| x.0 >= from && x.0 < to)) }
    fn left(&self, player: u32, club: u32, since: i32, today: i32) -> bool {
        self.moves.get(&player).is_some_and(|v| v.iter().rfind(|m| m.0 > since && m.0 < today).is_some_and(|m| m.2 != club))
    }
    /// The club's league matches before `today`.
    pub fn past(&self, club: u32, today: i32) -> &[Sheet] {
        self.sheets.get(&club).map_or(&[], |v| &v[..v.partition_point(|s| s.date < today)])
    }
    /// Players on the books: in a league squad in the last year or newly arrived, and not gone since.
    pub fn squad(&self, club: u32, today: i32) -> Vec<u32> {
        let mut last: HashMap<u32, i32> = HashMap::default();
        for s in self.past(club, today).iter().rev().take_while(|s| s.date > today - 330) {
            for q in &s.squad {
                let e = last.entry(q.player).or_insert(s.date);
                *e = (*e).max(s.date);
            }
        }
        for (d, p) in self.arrivals.get(&club).into_iter().flatten().filter(|x| x.0 < today && x.0 > today - 330) {
            let e = last.entry(*p).or_insert(*d);
            *e = (*e).max(*d);
        }
        let mut v: Vec<u32> = last.into_iter().filter(|(p, d)| !self.left(*p, club, *d, today)).map(|x| x.0).collect();
        v.sort();
        v
    }
    /// Average log squad value of a division's clubs on one morning.
    pub fn level(&self, land: usize, clubs: &[u16], today: i32) -> f64 {
        let v: Vec<f64> = clubs.iter().filter_map(|c| self.club[land].get(c)).map(|c| self.squad_value(*c, today)).filter(|v| v.is_finite()).collect();
        if v.len() < 10 { f64::NAN } else { mean(&v) }
    }
    /// Log of the value of the sixteen most valuable players on the books.
    pub fn squad_value(&self, club: u32, today: i32) -> f64 {
        let mut v: Vec<f64> = self.squad(club, today).iter().filter_map(|p| self.worth(*p, today)).collect();
        if v.len() < 11 {
            return f64::NAN;
        }
        v.sort_by(|a, b| b.total_cmp(a));
        v.iter().take(16).sum::<f64>().ln()
    }
}

/// League yellow cards that bring a one-match ban, per country code, as published by each league:
/// Spain, Germany and Italy every fifth card (Italy then 10, 14, 17, 19); France three in ten matches up to
/// 2022/23, then five; England five before match 19 and ten before match 32.
pub fn banned(land: usize, season: u16, past: &[Sheet], player: u32) -> bool {
    let now: Vec<&Sheet> = past.iter().filter(|s| s.season == season).collect();
    let Some(last) = now.last() else { return false };
    if last.squad.iter().any(|q| q.player == player && (q.red > 0 || q.yellow > 1)) {
        return true;
    }
    // France: the ban is handed down in the week and served one match later than elsewhere.
    let upto = if land == 5 { now.len().saturating_sub(1) } else { now.len() };
    let booked = |s: &Sheet| s.squad.iter().any(|q| q.player == player && q.yellow == 1 && q.red == 0);
    if upto == 0 || !booked(now[upto - 1]) {
        return false;
    }
    let cards = |n: usize| now[..upto].iter().rev().take(n).filter(|s| booked(s)).count();
    let c = cards(99);
    match land {
        0 => (c == 5 && upto <= 19) || (c == 10 && upto <= 32) || c == 15,
        4 => [5, 10, 14, 17, 19].contains(&c),
        5 if season <= 2022 => cards(10) % 3 == 0,
        _ => c % 5 == 0,
    }
}

/// League matches missed in a row, not even on the bench, up to the club's last match.
pub fn missed(past: &[Sheet], player: u32) -> usize {
    past.iter().rev().take_while(|s| !s.squad.iter().any(|q| q.player == player)).count()
}
pub const MISSED: [&str; 6] = ["in the last squad", "missed 1", "missed 2", "missed 3 or 4", "missed 5 to 8", "missed 9 or more"];
pub fn missed_group(k: usize) -> usize {
    match k { 0..=2 => k, 3..=4 => 3, 5..=8 => 4, _ => 5 }
}

pub const NAMES: [&str; 12] = ["value", "banned share", "likely missing share", "missing goals share", "short rest", "european match in last 4 days", "european match in next 4 days", "matches in 28 days", "new manager", "promoted, early season", "nothing to play for", "season progress"];

/// Facts of both sides for each key of the lab.
pub struct Facts(pub Vec<[[f64; 12]; 2]>);

/// How likely a regular is to be in the next squad: by matches missed in a row, and when banned.
#[derive(Clone, Copy, Debug)]
pub struct Back {
    pub after: [f64; 6],
    pub banned: f64,
    pub n: [usize; 7],
}

/// Counts returns to the squad in all seasons before `before`. Regulars: a third of the last 12 matches' minutes.
pub fn learn_back(b: &Book, lands: &[usize], before: u16) -> Back {
    let mut hit = [0.0; 7];
    let mut n = [0usize; 7];
    for l in lands {
        for c in b.club[*l].values() {
            let all = &b.sheets[c];
            for i in 13..all.len() {
                if all[i].season >= before || all[i].squad.len() < 14 || all[i - 1].season != all[i].season {
                    continue;
                }
                for (p, _) in regulars(&all[..i]) {
                    if b.left(p, *c, all[i - 12].date, all[i].date) {
                        continue;
                    }
                    let k = if banned(*l, all[i].season, &all[..i], p) { 6 } else { missed_group(missed(&all[..i], p)) };
                    n[k] += 1;
                    hit[k] += all[i].squad.iter().any(|q| q.player == p) as u8 as f64;
                }
            }
        }
    }
    let r: Vec<f64> = (0..7).map(|k| (hit[k] + 0.5) / (n[k] as f64 + 1.0)).collect();
    Back { after: std::array::from_fn(|i| r[i]), banned: r[6], n }
}

/// Players with at least a third of the minutes in the club's last twelve league matches, and that share.
pub fn regulars(past: &[Sheet]) -> Vec<(u32, f64)> {
    let mut m: HashMap<u32, f64> = HashMap::default();
    let take = past.len().min(12);
    for s in past.iter().rev().take(take) {
        for q in &s.squad {
            *m.entry(q.player).or_default() += (q.minutes / 90.0) as f64;
        }
    }
    let mut v: Vec<(u32, f64)> = m.into_iter().map(|(p, x)| (p, x / take.max(1) as f64)).filter(|x| x.1 >= 1.0 / 3.0).collect();
    v.sort_by_key(|x| x.0);
    v
}

/// Nothing left to play for, 0 to 1: how far a club on `p` points is from every line that matters,
/// in units of how far two clubs can drift apart in `left` matches. `table`: points, best first.
pub fn nothing_left(comp: u8, table: &[i32], p: i32, left: usize) -> f64 {
    // Three go down whatever the size of the division.
    let lines: &[usize] = if comp == CH { &[2, 6, 21] } else { &[1, 4, 6, table.len() - 3] };
    let open = lines.iter().map(|k| {
        let gap = if p >= table[*k - 1] { p - table[*k] } else { table[*k - 1] - p } as f64;
        (-0.5 * (gap / (1.84 * (left.max(1) as f64).sqrt())).powi(2)).exp()
    }).fold(0.0, f64::max);
    1.0 - open
}

/// Points table entering a day, for what each club still has to play for.
fn stakes(d: &Dataset, comp: u8, season: u16) -> HashMap<(i32, u16), (f64, f64)> {
    let rows: Vec<_> = d.judge_rows().iter().filter(|m| m.f.comp == comp && m.f.season == season && !m.f.playoff).collect();
    let mut clubs: Vec<u16> = rows.iter().flat_map(|m| [m.f.home, m.f.away]).collect();
    clubs.sort();
    clubs.dedup();
    let n = clubs.len();
    let total = 2 * (n - 1);
    let mut points: HashMap<u16, (i32, usize)> = clubs.iter().map(|c| (*c, (0, 0))).collect();
    let mut out = HashMap::default();
    let mut i = 0;
    while i < rows.len() {
        let today = rows[i].f.date;
        let j = i + rows[i..].iter().take_while(|m| m.f.date == today).count();
        let mut table: Vec<i32> = points.values().map(|x| x.0).collect();
        table.sort_by(|a, b| b.cmp(a));
        for m in &rows[i..j] {
            for c in [m.f.home, m.f.away] {
                let (p, played) = points[&c];
                out.insert((today, c), (nothing_left(comp, &table, p, total.saturating_sub(played)), played as f64 / total as f64));
            }
        }
        for m in &rows[i..j] {
            for (c, own, opp) in [(m.f.home, m.hg, m.ag), (m.f.away, m.ag, m.hg)] {
                let e = points.get_mut(&c).unwrap();
                e.0 += if own > opp { 3 } else if own == opp { 1 } else { 0 };
                e.1 += 1;
            }
        }
        i = j;
    }
    out
}

pub fn build(lab: &Lab, b: &Book) -> Facts {
    let nan = f64::NAN;
    // Promoted clubs: in the division this season, not the one before.
    let member: Vec<std::collections::HashSet<(u16, u8, u16)>> = lab.lands.iter().map(|l| l.d.judge_rows().iter().map(|m| (m.f.season, m.f.comp, m.f.home)).collect()).collect();
    let stake: Vec<HashMap<(u8, u16), HashMap<(i32, u16), (f64, f64)>>> = lab.lands.par_iter().map(|l| {
        let mut k: Vec<(u8, u16)> = l.slate.iter().map(|s| (s.f.comp, s.f.season)).collect();
        k.sort();
        k.dedup();
        k.into_iter().map(|(c, s)| ((c, s), stakes(&l.d, c, s))).collect()
    }).collect();
    let seasons: Vec<u16> = (2012..=2026).collect();
    let back: HashMap<u16, Back> = seasons.par_iter().map(|s| (*s, learn_back(b, &[0, 2, 3, 4, 5], *s))).collect();
    let mut out: Vec<[[f64; 12]; 2]> = lab.keys.par_iter().map(|k| {
        let land = &lab.lands[k.land];
        let f = &lab.slate(k).f;
        [f.home, f.away].map(|c| {
            let mut v = [nan; 12];
            let (lack, progress) = stake[k.land][&(f.comp, f.season)][&(f.date, c)];
            let earlier = |s: u16| member[k.land].iter().any(|x| x.0 == s && x.1 == f.comp);
            v[9] = if !earlier(f.season - 1) { nan } else if member[k.land].contains(&(f.season - 1, f.comp, c)) || (f.comp == CH && land.england() && member[k.land].contains(&(f.season - 1, PL, c))) { 0.0 } else { (-progress * 3.0).exp() };
            v[10] = lack;
            v[11] = progress;
            let Some(id) = b.club[k.land].get(&c).filter(|_| f.comp == PL && f.season >= 2012) else { return v };
            v[0] = b.squad_value(*id, f.date);
            let past = b.past(*id, f.date);
            if past.len() >= 12 && past.iter().rev().take(12).all(|s| s.squad.len() >= 14) {
                let back = &back[&f.season];
                let base = back.after[0];
                let (mut all, mut ban, mut gone, mut goals, mut lost_goals) = (0.0, 0.0, 0.0, 0.0, 0.0);
                for (p, share) in regulars(past) {
                    if b.left(p, *id, past[past.len() - 12].date, f.date) {
                        continue;
                    }
                    let w = share * self::weight(b, p, f.date);
                    let out = banned(k.land, f.season, past, p);
                    let here = if out { back.banned } else { back.after[missed_group(missed(past, p))] };
                    let made: f64 = past.iter().rev().take(38).flat_map(|s| &s.squad).filter(|q| q.player == p).map(|q| q.goals as f64 + 0.7 * q.assists as f64).sum();
                    all += w;
                    ban += w * out as u8 as f64;
                    gone += w * (base - here).max(0.0);
                    goals += made;
                    lost_goals += made * (base - here).max(0.0);
                }
                v[1] = ban / all;
                v[2] = gone / all;
                v[3] = lost_goals / goals.max(5.0);
            }
            let ds = &b.dates[id];
            let i = ds.partition_point(|x| x.0 < f.date);
            if i > 0 && f.date - ds[i - 1].0 < 60 {
                v[4] = ((7 - (f.date - ds[i - 1].0)).max(0) as f64) / 4.0;
                v[5] = ds[..i].iter().rev().take_while(|x| f.date - x.0 <= 4).any(|x| x.1 == 1) as u8 as f64;
                v[6] = ds[i..].iter().skip_while(|x| x.0 <= f.date).take_while(|x| x.0 - f.date <= 4).any(|x| x.1 == 1) as u8 as f64;
                v[7] = ds[..i].iter().rev().take_while(|x| f.date - x.0 <= 28).count() as f64;
            }
            if past.len() > 8 {
                let now = &past[past.len() - 1].manager;
                v[8] = (past.iter().rev().take(6).any(|s| &s.manager != now)) as u8 as f64;
            }
            v
        })
    }).collect();
    // Squad value counts relative to the division's average on the same morning.
    let mut days: Vec<(usize, u16, i32)> = lab.keys.iter().zip(&out).filter(|(_, v)| v.iter().any(|s| s[0].is_finite())).map(|(k, _)| (k.land, k.season, lab.slate(k).f.date)).collect();
    days.sort();
    days.dedup();
    let level: HashMap<(usize, i32), f64> = days.into_par_iter().map(|(l, season, date)| {
        let mut clubs: Vec<u16> = member[l].iter().filter(|m| m.0 == season && m.1 == PL).map(|m| m.2).collect();
        clubs.sort();
        ((l, date), b.level(l, &clubs, date))
    }).collect();
    for (k, v) in lab.keys.iter().zip(&mut out) {
        for s in v {
            s[0] -= level.get(&(k.land, lab.slate(k).f.date)).copied().unwrap_or(nan);
        }
    }
    Facts(out)
}

fn weight(b: &Book, p: u32, today: i32) -> f64 {
    b.worth(p, today).unwrap_or(1.0).max(0.5).sqrt()
}

/// Matches served after a dismissal and after a booking total, measured: share of players back in
/// the squad for each of the next five league matches of the same season.
pub fn bans(b: &Book) {
    for (name, lands) in [("England", &[0usize][..]), ("all five leagues", &[0, 2, 3, 4, 5])] {
        let mut hit = [[0.0f64; 5]; 5];
        let mut n = [[1e-9f64; 5]; 5];
        for l in lands {
            for c in b.club[*l].values() {
                let all = &b.sheets[c];
                for i in 0..all.len() {
                    for q in &all[i].squad {
                        let before = all[..i].iter().rev().take_while(|s| s.season == all[i].season).filter(|s| s.squad.iter().any(|x| x.player == q.player && x.yellow == 1 && x.red == 0)).count();
                        let k = if q.yellow > 1 { 0 } else if q.red > 0 { 1 } else if q.yellow == 1 && before == 4 { 2 } else if q.yellow == 1 && before == 9 { 3 } else if q.yellow == 1 { 4 } else { continue };
                        for j in 0..5 {
                            let Some(s) = all.get(i + 1 + j).filter(|s| s.season == all[i].season && s.squad.len() >= 14) else { break };
                            n[k][j] += 1.0;
                            hit[k][j] += s.squad.iter().any(|x| x.player == q.player) as u8 as f64;
                        }
                    }
                }
            }
        }
        for (k, what) in ["second yellow", "straight red", "fifth booking", "tenth booking", "any other booking"].iter().enumerate() {
            println!("{name}, {what}: back in the squad {} (n {:.0})", (0..5).map(|j| format!("{:.2}", hit[k][j] / n[k][j])).collect::<Vec<_>>().join(" "), n[k][0]);
        }
    }
}
