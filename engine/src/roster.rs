// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! This season's players: every source joined to one person per club, with the
//! rates the match engine needs. What a source does not record stays unknown.
use crate::data::{Dataset, PL, Table};
use crate::history::{self, Cap, Person};
use crate::lineups::SoFar;
use crate::shares::{ASSISTING, Blend, FLOOR, GOALS_ONLY, Record, SCORING};
use crate::util::{day, plain};
use crate::util::HashMap;

/// The one entry of a list that is this person. Looser rules are tried only when
/// stricter ones find nobody, and two hits are no answer.
pub fn same<'a, T>(name: &str, list: &'a [T], name_of: impl Fn(&T) -> &str) -> Option<&'a T> {
    let want = plain(name);
    let words: Vec<&str> = want.split(' ').collect();
    fn sorted<'a>(v: &[&'a str]) -> Vec<&'a str> { let mut v = v.to_vec(); v.sort(); v }
    for rule in 0..5 {
        let mut hits = list.iter().filter(|x| {
            let other = plain(name_of(x));
            let o: Vec<&str> = other.split(' ').collect();
            match rule {
                0 => other == want,
                1 => sorted(&o) == sorted(&words),
                2 => o.len().min(words.len()) > 1 && (words.iter().all(|w| o.contains(w)) || o.iter().all(|w| words.contains(w))),
                3 => o.last() == words.last() && o[0].chars().next() == words[0].chars().next(),
                _ => (o.len() == 1 && words.contains(&o[0])) || (words.len() == 1 && o.contains(&words[0])),
            }
        });
        if let Some(h) = hits.next() {
            return if hits.next().is_none() { Some(h) } else { None };
        }
    }
    None
}

/// Per-90 actions that only the Premier League file records.
pub const SHOTS: usize = 0;
pub const ON_TARGET: usize = 1;
pub const TACKLES: usize = 2;
pub const INTERCEPTIONS: usize = 3;
pub const FOULS: usize = 4;
pub const FOULED: usize = 5;
pub const CROSSES: usize = 6;
pub const ACTS: usize = 7;
const FBREF: [&str; ACTS] = ["Sh", "SoT", "TklW", "Int", "Fls", "Fld", "Crs"];

#[derive(Clone, Debug, Default)]
pub struct Player {
    pub name: String,
    pub club: u16,
    pub comp: u8,
    pub position: Option<String>,
    /// 0 goalkeeper to 3 forward; midfielder when unknown.
    pub role: u8,
    pub left: bool,
    /// The title of his own article: one per person, whatever the club.
    pub article: Option<String>,
    pub born: Option<i32>,
    /// He belongs to another club today, by the article of this one.
    pub away: Option<crate::whereabouts::Exit>,
    /// Goals by the club article, used only to recognise a nickname.
    pub article_goals: u32,
    pub minutes: Option<f64>,
    pub so_far: Option<SoFar>,
    pub goals: u32,
    pub assists: Option<u32>,
    pub xg: f64,
    /// The same with a part taken from the number of his shots; what his scoring rate is made of.
    pub seen: f64,
    pub xa: f64,
    pub yellows: f64,
    pub reds: f64,
    /// Nineties played, estimated from starts in the Championship.
    pub nineties: f64,
    /// Action totals this season, when recorded.
    pub acts: Option<[f64; ACTS]>,
    pub transfermarkt: Option<u32>,
    /// His number when differently spelt names are followed too. Version 3.1 does not use it for its own numbers;
    /// the team-sheet step needs it to know who a named man is.
    pub known_to: Option<u32>,
    pub career_nineties: f64,
    /// Goals and assists per 90, blended with position and career.
    pub score_rate: f64,
    pub help_rate: f64,
    pub yellow_rate: f64,
    pub red_rate: f64,
    /// Actions per 90, blended with the position's average; None when never recorded.
    pub act_rate: [f64; ACTS],
    /// Chance of lasting the match when starting.
    pub lasts: f64,
}

pub struct Roster {
    pub players: Vec<Player>,
    /// Players by club id.
    pub by_club: HashMap<u16, Vec<usize>>,
    /// Actions per 90 by role, Premier League this season.
    pub usual_acts: [[f64; ACTS]; 4],
    pub notes: Vec<String>,
}

pub const ROLES: [&str; 4] = ["Goalkeeper", "Defender", "Midfielder", "Forward"];
fn role_of(p: &Option<String>) -> u8 {
    p.as_deref().and_then(|p| ROLES.iter().position(|r| *r == p)).unwrap_or(2) as u8
}

/// Finds the Transfermarkt person: same name, and the only one of that name who fits.
fn identify(p: &Player, age: Option<f64>, by_name: &HashMap<String, Vec<usize>>, people: &[Person], careers: &HashMap<u32, Vec<Cap>>) -> Option<usize> {
    let mut hits: Vec<usize> = by_name.get(&plain(&p.name)).cloned().unwrap_or_default();
    if let Some(age) = age {
        let cut = day("2026-09-01").unwrap() as f64;
        hits.retain(|i| people[*i].born.is_some_and(|b| ((cut - b as f64) / 365.25 - age).abs() < 0.15));
    } else {
        hits.retain(|i| p.position.is_none() || people[*i].role == p.role || (people[*i].role > 1) == (p.role > 1) && p.role > 0);
        if hits.len() > 1 {
            hits.retain(|i| people[*i].last_season >= 2025 && careers.contains_key(&people[*i].id));
        }
    }
    (hits.len() == 1).then(|| hits[0])
}

/// Letters that have to change to turn one word into the other.
fn apart(a: &str, b: &str) -> usize {
    let (a, b): (Vec<char>, Vec<char>) = (a.chars().collect(), b.chars().collect());
    let mut row: Vec<usize> = (0..=b.len()).collect();
    for i in 1..=a.len() {
        let mut last = std::mem::replace(&mut row[0], i);
        for j in 1..=b.len() { let up = row[j]; row[j] = (up + 1).min(row[j - 1] + 1).min(last + (a[i - 1] != b[j - 1]) as usize); last = up }
    }
    row[b.len()]
}
/// One word in two spellings: the same start, and words of five letters may differ by one, of seven by two.
fn near(a: &str, b: &str) -> bool { a == b || a.chars().next() == b.chars().next() && a.len().min(b.len()) >= 5 && apart(a, b) <= 1 + (a.len().min(b.len()) >= 7) as usize }
fn surname(s: &str) -> String { plain(s).rsplit(' ').next().unwrap().to_string() }
/// Men whose two names share nothing a rule could see. Date of birth and position still have to fit.
const CALLED: [(&str, &str); 1] = [("savio", "savinho")];
/// Whether two sources can mean the same man: one name holds the other whole ("Gabriel", "Gabriel Magalhães"), the
/// surname agrees and the first name begins alike ("Andy", "Andrew"), or every word is a near spelling.
fn akin(a: &str, b: &str) -> bool {
    let (a, b) = (plain(a), plain(b));
    if CALLED.iter().any(|c| *c == (&a[..], &b[..])) { return true }
    let (x, y): (Vec<&str>, Vec<&str>) = (a.split(' ').collect(), b.split(' ').collect());
    let (s, l) = if x.len() <= y.len() { (&x, &y) } else { (&y, &x) };
    s.iter().all(|w| l.contains(w)) || x.len() > 1 && y.len() > 1 && x.last() == y.last() && x[0].chars().next() == y[0].chars().next()
        || x.len() == y.len() && x.iter().zip(&y).all(|(a, b)| near(a, b))
}
/// Second look for a man no name fits: the only one born when he was, of his kind of position, whose name is akin.
fn second_look(p: &Player, age: Option<f64>, people: &[Person], taken: &std::collections::HashSet<u32>) -> Option<usize> {
    let (age, cut) = (age?, day("2026-09-01").unwrap() as f64);
    let hits: Vec<usize> = (0..people.len()).filter(|i| { let q = &people[*i];
        q.last_season >= 2024 && !taken.contains(&q.id) && (p.position.is_none() || (q.role == 0) == (p.role == 0) && q.role.abs_diff(p.role) <= 1)
            && q.born.is_some_and(|b| ((cut - b as f64) / 365.25 - age).abs() < 0.07) && akin(&p.name, &q.name) }).collect();
    if let [i] = hits[..] { Some(i) } else { None }
}

/// Two men of the same name must not share one career. His article names the year of birth when
/// there is more than one of him ("Ben Davies (footballer, born 1995)").
fn twins(out: &mut [Player], people: &[Person], by_name: &HashMap<String, Vec<usize>>) {
    for p in out.iter_mut() {
        let Some(year) = p.article.as_ref().and_then(|a| a.split_once("born ")?.1.get(..4)?.parse::<i32>().ok()) else { continue };
        let is = |born: Option<i32>| born.is_some_and(|b| crate::util::date_string(b)[..4].parse() == Ok(year));
        if is(p.born) { continue }
        let hit: Vec<&Person> = by_name.get(&plain(&p.name)).into_iter().flatten().map(|i| &people[*i]).filter(|x| is(x.born)).collect();
        let one = if let [x] = hit[..] { Some(x) } else { None };
        (p.transfermarkt, p.born) = (one.map(|x| x.id), one.and_then(|x| x.born));
    }
}

pub fn load(d: &Dataset, today: i32) -> Roster {
    let mut out: Vec<Player> = vec![];
    let mut at: HashMap<(u16, String), usize> = HashMap::default();
    let mut ages: HashMap<usize, f64> = HashMap::default();
    let comp = |c: u16| (c as usize) < d.registry.len();
    let division: Vec<u8> = d.registry.iter().map(|r| if r.competition == "Premier League" { PL } else { 1 }).collect();
    let mut find = |out: &mut Vec<Player>, name: &str, club: u16| -> usize {
        *at.entry((club, name.to_string())).or_insert_with(|| {
            out.push(Player { name: name.to_string(), club, comp: division[club as usize], role: 2, ..Default::default() });
            out.len() - 1
        })
    };
    let mut dates: HashMap<u16, Vec<i32>> = HashMap::default();
    for m in d.as_of(today).matches().iter().filter(|m| m.f.season == 2026) {
        dates.entry(m.f.home).or_default().push(m.f.date);
        dates.entry(m.f.away).or_default().push(m.f.date);
    }
    let games = |c: u16| dates.get(&c).map_or(0.0, |v| v.len() as f64);

    let t = Table::read_if("nightly/squads.csv", |c, r| &r[c["season"]] == "2026");
    for r in &t.rows {
        let Some(c) = d.clubs.get(t.s(r, "club")).filter(|c| comp(*c)) else { continue };
        let i = find(&mut out, t.s(r, "player"), c);
        let n = |k: &str| t.n(r, k).unwrap_or(0.0);
        let p = &mut out[i];
        p.position = Some(t.s(r, "player_position").to_string()).filter(|s| !s.is_empty());
        p.minutes = Some(n("minutes"));
        p.nineties = n("minutes") / 90.0;
        let last = day(t.s(r, "last_appearance")).filter(|_| n("appearances") > 0.0);
        let missed = last.map_or(games(c), |l| dates[&c].iter().filter(|x| **x > l).count() as f64);
        p.so_far = Some(SoFar { games: games(c), starts: n("starts"), appearances: n("appearances"), missed: Some(missed), offence: None, shown: None, cups: [0, 0] });
        if let Some(a) = t.n(r, "age_on_1_september") {
            ages.insert(i, a);
        }
    }
    let t = Table::read_if("nightly/player-match-xg.csv", |c, r| &r[c["season"]] == "2026");
    for r in &t.rows {
        if let Some(c) = d.clubs.get(t.s(r, "club")).filter(|c| comp(*c)) {
            let i = find(&mut out, t.s(r, "player"), c);
            out[i].xg += t.n(r, "model_xg").unwrap_or(0.0);
            out[i].xa += t.n(r, "model_xa").unwrap_or(0.0);
        }
    }
    let t = Table::read_if("nightly/goals.csv", |c, r| &r[c["season"]] == "2026" && &r[c["goal_kind"]] != "own goal");
    for r in &t.rows {
        if let Some(c) = d.clubs.get(t.s(r, "club")).filter(|c| comp(*c)) {
            let i = find(&mut out, t.s(r, "scorer"), c);
            out[i].goals += 1;
        }
    }
    let groups = |out: &[Player]| { let mut m: HashMap<u16, Vec<(usize, String)>> = HashMap::default(); for (i, p) in out.iter().enumerate() { m.entry(p.club).or_default().push((i, p.name.clone())); } m };

    // Club season articles: Championship starts, and who has left either division's clubs.
    let known = groups(&out);
    let t = Table::read("wikipedia-2627/squads.csv");
    let mut unmatched_pl = 0;
    let mut found: Vec<String> = vec![];
    for r in &t.rows {
        let Some(c) = d.registry.iter().position(|x| x.slug == t.s(r, "club")).map(|i| i as u16) else { continue };
        let n = |k: &str| t.n(r, k).unwrap_or(0.0);
        let left = t.s(r, "left") == "true";
        let hit = same(t.s(r, "player"), known.get(&c).map_or(&[], |v| &v[..]), |x| &x.1).map(|x| x.0);
        // A squad member never named on a match day appears only here. He is added when
        // nobody at the club shares his surname, so a second spelling cannot create a twin.
        let hit = hit.or_else(|| {
            // The same man in another spelling: the only one left at the club, with as many matches.
            if crate::release::as_v31() || division[c as usize] != PL || n("appearances") == 0.0 { return None }
            let mine = surname(t.s(r, "player"));
            let open: Vec<usize> = known.get(&c)?.iter().filter(|x| near(&surname(&x.1), &mine) && out[x.0].article.is_none() && plain(&x.1).chars().next() == plain(t.s(r, "player")).chars().next()
                && out[x.0].so_far.is_some_and(|s| (s.appearances - n("appearances")).abs() <= 2.0)).map(|x| x.0).collect();
            let [i] = open[..] else { return None };
            found.push(format!("{} is {}", t.s(r, "player"), out[i].name));
            Some(i)
        });
        let twin = || known.get(&c).is_some_and(|v| v.iter().any(|x| surname(&x.1) == surname(t.s(r, "player"))));
        if hit.is_none() && (n("appearances") == 0.0 && left || division[c as usize] == PL && (n("appearances") > 0.0 || twin())) {
            unmatched_pl += (division[c as usize] == PL) as usize;
            if std::env::var("NAMES").is_ok() && n("appearances") > 0.0 { println!("Wikipedia, nobody for: {} ({}), {} matches, left {left}", t.s(r, "player"), t.s(r, "club"), n("appearances")) }
            continue;
        }
        let i = hit.unwrap_or_else(|| find(&mut out, t.s(r, "player"), c));
        let p = &mut out[i];
        p.left = left;
        p.article = Some(t.s(r, "article").to_string()).filter(|a| crate::whereabouts::his(a, t.s(r, "player")));
        p.article_goals = n("goals") as u32;
        if p.position.is_none() {
            p.position = Some(t.s(r, "position").to_string()).filter(|s| !s.is_empty());
        }
        if division[c as usize] == PL && p.so_far.is_none() {
            p.so_far = Some(SoFar { games: games(c), starts: 0.0, appearances: 0.0, missed: Some(games(c)), offence: None, shown: None, cups: [0, 0] });
            p.minutes = Some(0.0);
        }
        if division[c as usize] != PL {
            let (starts, subs) = (n("starts"), n("subs"));
            p.so_far = Some(SoFar { games: games(c), starts: starts.min(games(c)), appearances: (starts + subs).min(games(c)), missed: None, offence: None, shown: None, cups: [0, 0] });
            p.nineties = (82.0 * starts + 22.0 * subs) / 90.0;
        }
    }
    // Nicknames: a scorer without a line-up record and an article player without a chance record
    // at the same club are one person when surnames agree (or nearly, with the same first name),
    // or when they are the only two with the same number of goals.
    let mut merged = vec![];
    for i in 0..out.len() {
        if out[i].so_far.is_some() {
            continue;
        }
        let spare: Vec<usize> = (0..out.len()).filter(|j| *j != i && out[*j].club == out[i].club && out[*j].so_far.is_some() && out[*j].xg == 0.0 && out[*j].goals == 0 && !out[*j].name.is_empty()).collect();
        let (first, last) = { let w = plain(&out[i].name); (w.split(' ').next().unwrap().to_string(), w.rsplit(' ').next().unwrap().to_string()) };
        let alike = |j: &usize| { let w = plain(&out[*j].name); let l = w.rsplit(' ').next().unwrap(); l == last || w.starts_with(&first) && l.get(..4) == last.get(..4) };
        let mut hits: Vec<usize> = spare.iter().copied().filter(alike).collect();
        if hits.is_empty() && out[i].goals > 0 {
            hits = spare.iter().copied().filter(|j| out[*j].article_goals == out[i].goals).collect();
        }
        if let [j] = hits[..] {
            let other = std::mem::take(&mut out[j]);
            merged.push(format!("{} = {}", out[i].name, other.name));
            let p = &mut out[i];
            (p.so_far, p.nineties, p.left) = (other.so_far, other.nineties, other.left);
            p.position = p.position.take().or(other.position);
        }
    }
    out.retain(|p| !p.name.is_empty());
    let known = groups(&out);
    let t = Table::read_if("nightly/cards.csv", |c, r| &r[c["season"]] == "2026");
    let mut lost_cards = 0;
    // Cards by player and day: (yellows, sent off by a straight red).
    let mut shown: HashMap<usize, HashMap<i32, (u8, bool)>> = HashMap::default();
    for r in &t.rows {
        let Some(c) = d.clubs.get(t.s(r, "club")).filter(|c| comp(*c)) else { continue };
        let who = same(t.s(r, "player"), known.get(&c).map_or(&[], |v| &v[..]), |x| &x.1);
        if let (Some((i, _)), Some(date)) = (who, day(t.s(r, "date_uk"))) {
            let e = shown.entry(*i).or_default().entry(date).or_default();
            if t.s(r, "card") == "red" { e.1 = true } else { e.0 += 1 }
        }
        match who {
            Some((i, _)) if t.s(r, "card") == "yellow" => out[*i].yellows += 1.0,
            Some((i, _)) => out[*i].reds += 1.0,
            None => { lost_cards += 1; if std::env::var("NAMES").is_ok() { println!("cards, nobody for: {} ({})", t.s(r, "player"), t.s(r, "club")) } }
        }
    }
    dates.values_mut().for_each(|v| v.sort());
    for (i, cards) in &shown {
        let now: Vec<(u8, bool)> = dates.get(&out[*i].club).into_iter().flatten().map(|d| cards.get(d).copied().unwrap_or_default()).collect();
        let keeper = role_of(&out[*i].position) == 0;
        let club = out[*i].club;
        if let Some(s) = &mut out[*i].so_far {
            let last = s.missed.and_then(|m| now.len().checked_sub(m as usize + 1));
            s.offence = crate::lineups::offence(&now, keeper, last);
            s.shown = s.offence.map(|(_, n)| dates[&club][now.len() - 1 - n]);
        }
    }
    let t = Table::read_if("fbref-2627/players_data_light-2026_2027.csv", |c, r| r[c["Comp"]].contains("Premier League"));
    let mut lost = 0;
    let stop = crate::stop::Stop::load(d, today);
    let list: Vec<(String, String)> = t.rows.iter().map(|r| (t.s(r, "Squad").to_string(), t.s(r, "Player").to_string())).collect();
    let hit_of = |squad: &str, player: &str| d.clubs.get(squad).and_then(|c| known.get(&c)).and_then(|v| same(player, v, |x| &x.1)).map(|x| x.0);
    let taken: std::collections::HashSet<usize> = list.iter().filter_map(|(s, p)| hit_of(s, p)).collect();
    let rows: Vec<(&str, &str)> = list.iter().filter(|(s, p)| hit_of(s, p).is_none()).map(|(s, p)| (s.as_str(), p.as_str())).collect();
    for r in &t.rows {
        let hit = d.clubs.get(t.s(r, "Squad")).and_then(|c| known.get(&c)).and_then(|v| same(t.s(r, "Player"), v, |x| &x.1));
        // A man two sources spell too differently for the rules: the only one of his surname left on either side, with
        // the same minutes. Version 3.1 lost him.
        let hit = hit.map(|x| x.0).or_else(|| {
            if crate::release::as_v31() { return None }
            let c = d.clubs.get(t.s(r, "Squad"))?;
            let (mine, min) = (surname(t.s(r, "Player")), t.n(r, "Min").unwrap_or(0.0));
            let open: Vec<usize> = known.get(&c)?.iter().filter(|x| near(&surname(&x.1), &mine) && !taken.contains(&x.0)).map(|x| x.0).collect();
            let [i] = open[..] else { return None };
            // The two files may be a match apart.
            (rows.iter().filter(|n| d.clubs.get(n.0) == Some(c) && near(&surname(n.1), &mine)).count() == 1 && (out[i].minutes.unwrap_or(-999.0) - min).abs() <= 100.0).then(|| { found.push(format!("{} is {}", t.s(r, "Player"), out[i].name)); i })
        });
        let Some(i) = hit else { lost += 1; if std::env::var("NAMES").is_ok() { println!("FBref, nobody for: {} ({}), {} minutes", t.s(r, "Player"), t.s(r, "Squad"), t.s(r, "Min")) } continue };
        let p = &mut out[i];
        // The file may hold a match that has no result yet.
        let (name, on) = (t.s(r, "Player"), stop.part(p.club, t.s(r, "Player"), t.n(r, "Min").unwrap_or(0.0)));
        p.assists = Some(p.assists.unwrap_or(0) + stop.assists(p.club, name, t.n(r, "Ast").unwrap_or(0.0) as u32));
        p.acts = Some(FBREF.map(|k| on * t.n(r, k).unwrap_or(0.0)));
    }
    for p in &mut out {
        p.role = role_of(&p.position);
        if p.comp == PL && p.assists.is_none() {
            p.assists = Some(0);
        }
    }

    crate::able::arrivals(d, &mut out);

    // Careers, for a better starting guess than the position's average.
    let people = history::people();
    let careers = history::careers();
    let mut by_name: HashMap<String, Vec<usize>> = HashMap::default();
    for (i, p) in people.iter().enumerate() {
        by_name.entry(plain(&p.name)).or_default().push(i);
    }
    for i in 0..out.len() {
        if let Some(k) = identify(&out[i], ages.get(&i).copied(), &by_name, &people, &careers) {
            out[i].transfermarkt = Some(people[k].id);
            out[i].born = people[k].born;
            if out[i].position.is_none() {
                out[i].role = people[k].role;
                out[i].position = Some(ROLES[people[k].role as usize].into());
            }
        }
    }
    twins(&mut out, &people, &by_name);
    let mut taken: std::collections::HashSet<u32> = out.iter().filter_map(|p| p.transfermarkt).collect();
    let mut careers_found = vec![];
    for i in 0..out.len() {
        out[i].known_to = out[i].transfermarkt;
        if out[i].known_to.is_some() { continue }
        let Some(k) = second_look(&out[i], ages.get(&i).copied(), &people, &taken) else { continue };
        taken.insert(people[k].id);
        out[i].known_to = Some(people[k].id);
        careers_found.push(format!("{} is {}", out[i].name, people[k].name));
        if !crate::release::as_v31() { (out[i].transfermarkt, out[i].born) = (Some(people[k].id), people[k].born) }
    }
    // Who belongs to another club today. The match model keeps the squads it was frozen with.
    let last = |p: &Player| p.so_far.and_then(|s| s.missed).and_then(|m| dates.get(&p.club)?.iter().rev().nth(m as usize).copied());
    for (p, e) in crate::whereabouts::away(d, &out, last, today).into_iter().enumerate() { out[p].away = e }
    let abroad = abroad_factor(&careers, &people);

    // This season's shot values give defenders more than they score: one number per position from the
    // same file, held to one with the weight of 50 goals (candidate 128).
    let turn: [f64; 4] = if crate::release::as_v2() { [1.0; 4] } else {
        let mut t = [[0.0f64; 2]; 4];
        for p in &out { t[p.role as usize][0] += p.goals as f64; t[p.role as usize][1] += p.xg }
        let level = t.iter().map(|x| x[0]).sum::<f64>() / t.iter().map(|x| x[1]).sum::<f64>().max(1e-9);
        t.map(|x| (x[0] + 50.0) / (x[1] * level + 50.0))
    };
    // A small part of a man's chances comes from the number of his shots, each worth what one of his position is worth
    // (candidate 164). Only the Premier League has shots per man, so nothing changes in the Championship.
    let shot: [f64; 4] = {
        let mut t = [[0.0f64; 2]; 4];
        for p in &out { if let Some(a) = p.acts.filter(|_| p.comp == PL) { t[p.role as usize][0] += p.xg; t[p.role as usize][1] += a[SHOTS] } }
        t.map(|x| x[0] / x[1].max(1.0))
    };
    let part = if crate::release::as_v31() { 0.0 } else { SHOT_PART };
    for p in &mut out { p.seen = match p.acts.filter(|_| p.comp == PL) { Some(a) => (1.0 - part) * p.xg + part * a[SHOTS] * shot[p.role as usize], None => p.xg } }
    let mut usual = [[[0.0f64; 6]; 4]; 2];
    let mut acts = [[0.0f64; ACTS]; 4];
    let mut act_time = [0.0f64; 4];
    for p in &out {
        let u = &mut usual[p.comp as usize][p.role as usize];
        for (a, b) in u.iter_mut().zip([p.nineties, p.seen * turn[p.role as usize] * SCORING.chances + p.goals as f64 * (1.0 - SCORING.chances), p.xa, p.yellows, p.reds, 0.0]) {
            *a += b;
        }
        if let Some(a) = &p.acts {
            act_time[p.role as usize] += p.nineties;
            acts[p.role as usize].iter_mut().zip(a).for_each(|(s, a)| *s += a);
        }
    }
    for r in 0..4 {
        acts[r].iter_mut().for_each(|x| *x = (*x + 0.02) / (act_time[r] + 1.0));
    }
    let career = |id: Option<u32>, helps: bool, half_life: f64, now: i32| -> (f64, f64) {
        id.and_then(|i| careers.get(&i)).map_or((0.0, 0.0), |v| v.iter().filter(|c| c.date < now).fold((0.0, 0.0), |(t, g), c| {
            // The half-life counts league matches; a season has 380 of them and runs about 280 days.
            let w = GOALS_ONLY * 0.5f64.powf((now - c.date) as f64 * 380.0 / 365.0 / half_life);
            let hit = if helps { c.assists } else { c.goals } as f64;
            (t + w * c.minutes as f64 / 90.0, g + w * hit * if c.premier { 1.0 } else { abroad })
        }))
    };
    for p in &mut out {
        let u = &usual[p.comp as usize][p.role as usize];
        let base = |k: usize| (u[k] + 0.02) / (u[0] + 1.0);
        let blend = |b: &Blend, k: usize, hits: f64, chances: f64, past: (f64, f64)| {
            let mut r = Record::default();
            r.add(0.0, b.half_life, p.nineties + past.0, hits + past.1, chances + past.1);
            r.rate(0.0, b, base(k)) + FLOOR
        };
        let past = career(p.transfermarkt, false, SCORING.half_life, day("2026-08-01").unwrap());
        p.career_nineties = past.0 / GOALS_ONLY;
        p.score_rate = blend(&SCORING, 1, p.goals as f64, p.seen * turn[p.role as usize], past);
        p.help_rate = blend(&ASSISTING, 2, p.xa, p.xa, career(p.transfermarkt, true, ASSISTING.half_life, day("2026-08-01").unwrap()));
        // A man's own cards say little: his record counts against 32 average matches for a yellow and
        // 300 for a red (`engine calib`; the first releases used 8 and 40, and men given over 1% for a red
        // were hardly ever sent off).
        const CARD_PRIOR: [f64; 2] = [32.0, 300.0];
        p.yellow_rate = (p.yellows + CARD_PRIOR[0] * base(3)) / (p.nineties + CARD_PRIOR[0]);
        p.red_rate = (p.reds + CARD_PRIOR[1] * base(4)) / (p.nineties + CARD_PRIOR[1]);
        let n = if p.acts.is_some() { p.nineties } else { 0.0 };
        for k in 0..ACTS {
            p.act_rate[k] = (p.acts.map_or(0.0, |a| a[k]) + ACT_PRIOR * acts[p.role as usize][k]) / (n + ACT_PRIOR);
        }
        // Average minutes per start, against a usual 68 when taken off.
        let s = p.so_far.unwrap_or_default();
        p.lasts = match p.minutes {
            Some(m) if s.starts > 0.0 => {
                let per = ((m - 20.0 * (s.appearances - s.starts)) / s.starts).clamp(45.0, 90.0);
                (s.starts * ((per - 68.0) / 22.0).clamp(0.02, 0.98) + 4.0 * LASTS[p.role as usize]) / (s.starts + 4.0)
            }
            _ => LASTS[p.role as usize],
        };
    }
    let mut by_club: HashMap<u16, Vec<usize>> = HashMap::default();
    for (i, p) in out.iter().enumerate() {
        by_club.entry(p.club).or_default().push(i);
    }
    let count = |f: &dyn Fn(&Player) -> bool| out.iter().filter(|p| f(p)).count();
    let notes = vec![
        format!("{} players: {} Premier League, {} Championship", out.len(), count(&|p| p.comp == PL), count(&|p| p.comp != PL)),
        format!("career record found for {} Premier League and {} Championship players", count(&|p| p.comp == PL && p.career_nineties > 0.0), count(&|p| p.comp != PL && p.career_nineties > 0.0)),
        format!("no position {}, no line-up record {}, no Premier League action record {}", count(&|p| p.position.is_none()), count(&|p| p.so_far.is_none()), count(&|p| p.comp == PL && p.acts.is_none())),
        format!("read as one person: {}", merged.join("; ")),
        format!("joined by surname and minutes: {}", found.join(", ")),
        format!("career found by birth date and a near name: {}", careers_found.join(", ")),
        format!("not joined: {lost} action rows, {lost_cards} cards, {unmatched_pl} Premier League article rows; goals abroad count {abroad:.2} of a Premier League goal"),
    ];
    Roster { players: out, by_club, usual_acts: acts, notes }
}

/// Weight of the number of shots in a man's chances: chosen on 2016/17 to 2019/20 (candidate 164).
const SHOT_PART: f64 = 0.15;
/// Prior weight for actions, in matches at the position's average (see `forecast_rating::audit`).
pub const ACT_PRIOR: f64 = 5.0;
/// Share of starters who last the match, by role: Premier League 2022/23 to 2024/25 (checked in a test).
pub const LASTS: [f64; 4] = [0.99, 0.81, 0.56, 0.45];

/// How many Premier League goals one goal in another top division is worth:
/// goals scored after a move over goals the old rate would give.
fn abroad_factor(careers: &HashMap<u32, Vec<Cap>>, people: &[Person]) -> f64 {
    let role: HashMap<u32, u8> = people.iter().map(|p| (p.id, p.role)).collect();
    let mut usual = [[0.0; 2]; 4];
    for (id, v) in careers {
        let u = &mut usual[role.get(id).copied().unwrap_or(2) as usize];
        for c in v {
            u[0] += c.goals as f64;
            u[1] += c.minutes as f64 / 90.0;
        }
    }
    let (mut got, mut want) = (1.0, 1.0);
    for (id, v) in careers {
        let sum = |premier: bool| v.iter().filter(|c| c.premier == premier).fold((0.0, 0.0), |(t, g), c| (t + c.minutes as f64 / 90.0, g + c.goals as f64));
        let first = v.iter().filter(|c| c.premier).map(|c| c.date).min();
        let before = v.iter().filter(|c| !c.premier && first.is_some_and(|f| c.date < f)).fold((0.0, 0.0), |(t, g), c| (t + c.minutes as f64 / 90.0, g + c.goals as f64));
        let after = sum(true);
        if before.0 >= 10.0 && after.0 >= 5.0 {
            let u = usual[role.get(id).copied().unwrap_or(2) as usize];
            got += after.1;
            want += after.0 * (before.1 + 12.0 * u[0] / u[1]) / (before.0 + 12.0);
        }
    }
    got / want
}

/// Chances of starting and of coming on for a whole squad: one goalkeeper and ten others start.
/// `free`: the chance that each man can play at all. The places are filled by moving everybody's
/// chance to be picked when he can play, so nobody plays more often than he is able to.
pub fn eleven(r: &Roster, squad: &[usize], raw: Vec<(f64, f64)>, free: &[f64]) -> Vec<(f64, f64)> {
    fill(&|i| r.players[squad[i]].role == 0, &|i| r.players[squad[i]].left, &raw, free)
}
fn fill(keeper: &dyn Fn(usize) -> bool, left: &dyn Fn(usize) -> bool, raw: &[(f64, f64)], free: &[f64]) -> Vec<(f64, f64)> {
    let mut out = raw.to_vec();
    // Part `p` of the room `w` each man has, moved up or down together until the parts add up to `total`.
    let shift = |ix: &[usize], p: &dyn Fn(usize) -> f64, w: &dyn Fn(usize) -> f64, total: f64| -> Vec<f64> {
        let (mut lo, mut hi) = (-12.0, 12.0);
        let at = |d: f64, i: usize| { let p = if w(i) > 0.0 { (p(i) / w(i)).clamp(1e-9, 0.99) } else { 1e-9 }; w(i) / (1.0 + (1.0 - p) / p * (-d as f64).exp()) };
        for _ in 0..60 {
            let mid = (lo + hi) / 2.0;
            if ix.iter().map(|i| at(mid, *i)).sum::<f64>() < total { lo = mid } else { hi = mid }
        }
        ix.iter().map(|i| at((lo + hi) / 2.0, *i)).collect()
    };
    for (keepers, need, enter) in [(true, 1.0, 0.012), (false, 10.0, SUBSTITUTES)] {
        let ix: Vec<usize> = (0..raw.len()).filter(|i| keeper(*i) == keepers).collect();
        // With a single goalkeeper on record, the rest of the chance belongs to one we do not know.
        let known = ix.iter().filter(|i| !left(**i)).count();
        let need = if keepers && known < 2 { ix.iter().map(|i| raw[*i].0).sum::<f64>().min(need) } else { need };
        for (i, v) in ix.iter().zip(shift(&ix, &|i| raw[i].0, &|i| free[i], need)) { out[*i].0 = v }
        let start: Vec<f64> = out.iter().map(|x| x.0).collect();
        // Coming on is counted for matches he does not start.
        for (i, v) in ix.iter().zip(shift(&ix, &|i| raw[i].1 * (1.0 - start[i]), &|i| (free[i] - start[i]).max(0.0), enter)) { out[*i].1 = v / (1.0 - start[*i]).max(1e-9) }
    }
    out
}
/// Outfield substitutes per club and match, Premier League 2022/23 to 2024/25 (checked in a test).
pub const SUBSTITUTES: f64 = 4.1;

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn names_join_the_way_the_shared_rules_say() {
        let l = ["Son Heung-min", "Jacob Ramsey", "Aaron Ramsey", "Richarlison", "Martin Ødegaard"];
        let f = |n: &str| same(n, &l, |x| x).copied();
        assert_eq!(f("Heung-min Son"), Some("Son Heung-min"));
        assert_eq!(f("A. Ramsey"), Some("Aaron Ramsey"));
        assert_eq!(f("Ramsey"), None);
        assert_eq!(f("Richarlison de Andrade"), Some("Richarlison"));
        assert_eq!(f("Martin Odegaard"), Some("Martin Ødegaard"));
    }
    #[test]
    fn a_man_spelt_differently_is_found_by_surname_and_minutes() {
        let d = Dataset::load();
        let r = load(&d, d.last_day() + 1);
        let note = r.notes.iter().find(|n| n.starts_with("joined by surname and minutes")).unwrap();
        assert!(note.contains("Bachir Belloumi is Mohamed Belloumi"), "{note}");
        let v: Vec<_> = r.players.iter().filter(|p| p.name == "Mohamed Belloumi").collect();
        assert!(v.len() == 1 && v[0].assists == Some(3) && v[0].acts.is_some(), "{}: {:?}", v.len(), v.first().map(|p| p.assists));
        // Nobody may be two men, and the careers found must be those of men known by hand.
        let mut ids: Vec<u32> = r.players.iter().filter(|p| p.away.is_none()).filter_map(|p| p.known_to).collect();
        let n = ids.len();
        ids.sort();
        ids.dedup();
        assert_eq!(n, ids.len());
        for (name, id) in [("Gabriel Magalhães", 435338), ("Alisson Becker", 105470), ("Andy Robertson", 234803)] {
            assert_eq!(r.players.iter().find(|p| p.name == name).unwrap().known_to, Some(id), "{name}");
        }
    }
    #[test]
    fn near_names_are_joined_and_others_are_not() {
        for (a, b) in [("Andy Robertson", "Andrew Robertson"), ("Gabriel Magalhães", "Gabriel"), ("Yehor Yarmoliuk", "Yegor Yarmolyuk"), ("Sindre Egeli", "Sindre Walle Egeli"), ("Sávio", "Savinho"), ("Vitalii Mykolenko", "Vitaliy Mykolenko")] { assert!(akin(a, b), "{a} and {b}") }
        for (a, b) in [("Dan Casey", "Ben Casey"), ("Bobby Thomas", "Luke Thomas"), ("Jack Rudoni", "Jack Clarke"), ("Ellis Simms", "Ellis Simmons")] { assert!(!akin(a, b), "{a} and {b}") }
        assert_eq!((apart("tuterov", "tutierov"), apart("abc", "abc"), apart("kitten", "sitting")), (1, 0, 3));
    }
    #[test]
    fn nobody_plays_more_often_than_he_can() {
        let n = 24;
        // Two goalkeepers and 22 others; the first of each is a regular under a ban, one more is hurt.
        let raw: Vec<(f64, f64)> = (0..n).map(|i| match i { 0 => (0.006, 0.0001), 1 => (0.05, 0.01), 2 => (0.007, 0.001), 3 => (0.45, 0.2), 4..=12 => (0.8, 0.5), _ => (0.15, 0.25) }).collect();
        let free: Vec<f64> = (0..n).map(|i| match i { 0 => 0.0065, 2 => 0.0075, 3 => 0.4, _ => 0.95 }).collect();
        let v = fill(&|i| i < 2, &|_| false, &raw, &free);
        for i in 0..n { let plays = v[i].0 + (1.0 - v[i].0) * v[i].1; assert!(plays > 0.0 && plays <= free[i] + 1e-12, "man {i} plays {plays} but can {}", free[i]) }
        assert!((v[2..].iter().map(|x| x.0).sum::<f64>() - 10.0).abs() < 1e-6 && v[1].0 > 0.9);
        assert!((v[2..].iter().map(|x| (1.0 - x.0) * x.1).sum::<f64>() - SUBSTITUTES).abs() < 1e-6);
    }
    #[test]
    fn constants_match_the_record() {
        let d = Dataset::load();
        let g: Vec<_> = history::premier_squads(&d.clubs).into_iter().filter(|g| (2022..=2024).contains(&g.season)).collect();
        let subs = g.iter().map(|g| g.squad.iter().filter(|p| p.role > 0 && !p.started && p.minutes > 0).count()).sum::<usize>() as f64 / g.len() as f64;
        assert!((subs - SUBSTITUTES).abs() < 0.1, "substitutes {subs}");
        let mut seen = [0.0; 4];
        for role in 0..4u8 {
            let v: Vec<bool> = g.iter().flat_map(|g| g.squad.iter().filter(|p| p.started && p.role == role).map(|p| p.minutes >= 90)).collect();
            let s = v.iter().filter(|x| **x).count() as f64 / v.len() as f64;
            seen[role as usize] = s;
        }
        assert!((0..4).all(|k| (seen[k] - LASTS[k]).abs() < 0.03), "lasts {seen:.3?}");
    }
}
