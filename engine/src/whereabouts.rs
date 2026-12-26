// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! Whose player is he today? The club season articles list who was sold, released or lent out, with
//! dates. A person is known by his own article ("Ben Davies (footballer, born 1995)"), never by his
//! name alone, so one man counts for one club on one day.
use crate::data::Dataset;
use crate::roster::{Player, same};
use crate::util::{HashMap, day, plain};
use serde_json::Value;

#[derive(Clone, Debug, PartialEq)]
pub enum Kind { Loan, Sold, Released }
/// A man who left a club, as its article says.
#[derive(Clone, Debug)]
pub struct Exit {
    pub kind: Kind,
    pub name: String,
    /// The title of his own article, when he has one.
    pub article: Option<String>,
    pub to: String,
    pub to_club: Option<u16>,
    pub since: i32,
    /// Last day of a loan that ends before the season does.
    pub until: Option<i32>,
    pub source: String,
}

#[derive(Clone, Default, Debug)]
struct Cell { text: String, link: Option<String> }

fn strip(h: &str) -> String {
    let (mut out, mut tag, mut rest) = (String::new(), false, h);
    while let Some(c) = rest.chars().next() {
        // Notes and style sheets are not text.
        if let Some(name) = ["style", "sup"].iter().find(|n| rest.starts_with(&format!("<{n}"))) {
            let end = format!("</{name}>");
            rest = rest.find(&end).map_or("", |i| &rest[i + end.len()..]);
            continue;
        }
        match c { '<' => { tag = true; out.push(' ') } '>' if tag => tag = false, _ if tag => {} _ => out.push(c) }
        rest = &rest[c.len_utf8()..];
    }
    out.replace("&#160;", " ").replace("&nbsp;", " ").replace("&amp;", "&").replace("&#39;", "'").replace("&#91;", "[").split_whitespace().collect::<Vec<_>>().join(" ")
}
fn number(attributes: &str, key: &str) -> usize {
    attributes.split_once(key).and_then(|(_, r)| r.trim_start_matches(['=', '"']).split(|c: char| !c.is_ascii_digit()).next()?.parse().ok()).unwrap_or(1)
}
/// The title of the last linked person in a cell; flags and positions come before the name.
fn link(h: &str) -> Option<String> {
    let mut out = None;
    for part in h.split("<a ").skip(1) {
        let (tag, _) = part.split_once('>')?;
        if !tag.contains("href=\"/wiki/") || tag.contains("/wiki/File:") { continue }
        if let Some((_, t)) = tag.split_once("title=\"") { out = t.split('"').next().map(|t| t.replace("&#39;", "'").replace("&amp;", "&")) }
    }
    out
}
fn rows(table: &str) -> Vec<Vec<Cell>> {
    let mut out: Vec<Vec<Cell>> = vec![];
    let mut held: HashMap<usize, (Cell, usize)> = HashMap::default();
    for tr in table.split("<tr").skip(1) {
        let mut row: Vec<Cell> = vec![];
        let mut fill = |row: &mut Vec<Cell>| while let Some((c, n)) = held.get_mut(&row.len()).filter(|x| x.1 > 0) { *n -= 1; row.push(c.clone()) };
        let mut spans = vec![];
        let mut rest = tr;
        loop {
            fill(&mut row);
            let Some(i) = ["<td", "<th"].iter().filter_map(|t| rest.find(t)).min() else { break };
            let Some(j) = rest[i..].find('>').map(|j| i + j) else { break };
            let attributes = &rest[i..j];
            let next = ["<td", "<th"].iter().filter_map(|t| rest[j..].find(t)).min().map_or(rest.len(), |k| j + k);
            let cell = Cell { text: strip(&rest[j + 1..next]), link: link(&rest[j + 1..next]) };
            for _ in 0..number(attributes, "colspan").min(12) {
                let down = number(attributes, "rowspan");
                if down > 1 { spans.push((row.len(), cell.clone(), down - 1)) }
                row.push(cell.clone());
            }
            rest = &rest[next..];
        }
        for (c, x, n) in spans { held.insert(c, (x, n)); }
        if !row.is_empty() { out.push(row) }
    }
    out
}
const MONTHS: [&str; 12] = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
/// "1 September 2026" or "1 Sep 2026", wherever it stands in a cell.
fn date(s: &str) -> Option<i32> {
    let w: Vec<String> = s.split(|c: char| !c.is_alphanumeric()).filter(|x| !x.is_empty()).map(str::to_lowercase).collect();
    w.windows(3).find_map(|x| {
        let (d, y) = (x[0].parse::<u32>().ok().filter(|d| (1..=31).contains(d))?, x[2].parse::<u32>().ok().filter(|y| (2020..2040).contains(y))?);
        let m = MONTHS.iter().position(|m| x[1].len() >= 3 && m.starts_with(x[1].as_str()))? + 1;
        day(&format!("{y}-{m:02}-{d:02}"))
    })
}
fn exits_of(page: &str, title: &str, d: &Dataset) -> Vec<Exit> {
    let mut out = vec![];
    let parts: Vec<&str> = page.split("<table").collect();
    for pair in parts.windows(2) {
        let (above, t) = (pair[0].rsplit("</table>").next().unwrap(), pair[1]);
        let v = rows(t.split("</table>").next().unwrap());
        let Some(head) = v.first() else { continue };
        let find = |names: &[&str]| head.iter().position(|c| names.contains(&c.text.to_lowercase().trim_end_matches('.')));
        // Where the column says only "Club", the words above the table say which way the men went.
        let above = strip(above).to_lowercase();
        let above: Vec<&str> = above.split_whitespace().collect();
        let out_table = above.iter().rev().take(12).find(|w| **w == "in" || **w == "out").is_some_and(|w| *w == "out");
        let place = find(&["to", "loaned to", "transferred to", "subsequent club"]).or_else(|| find(&["club"]).filter(|_| out_table));
        let (Some(who), Some(to), Some(when)) = (find(&["player", "name"]), place, find(&["date", "date from"])) else { continue };
        let until = head.iter().position(|c| { let c = c.text.to_lowercase(); c.contains("until") || c == "date to" || c == "duration" });
        let kind = if until.is_some() { Kind::Loan } else if head[to].text.to_lowercase() == "subsequent club" { Kind::Released } else { Kind::Sold };
        for r in v.iter().skip(1).filter(|r| r.len() > who.max(to).max(when)) {
            let name = r[who].text.split(" (").next().unwrap().trim_end_matches(['*', '†', '‡']).trim().to_string();
            let place = r[to].text.split(" (").next().unwrap().trim().to_string();
            out.push(Exit {
                kind: kind.clone(), article: r[who].link.clone().filter(|l| !l.contains("page does not exist") && his(l, &name)),
                to_club: d.clubs.get(&place).filter(|c| (*c as usize) < d.registry.len()), to: place, name,
                since: date(&r[when].text).unwrap_or_else(|| day("2026-09-01").unwrap()),
                until: until.and_then(|u| date(&r.get(u)?.text)).filter(|x| *x < day("2027-05-01").unwrap()),
                source: format!("https://en.wikipedia.org/wiki/{}", title.replace(' ', "_")),
            });
        }
    }
    out
}
/// Everything the 44 articles say about men who left, by club, and the articles of the squad by name.
pub fn load(d: &Dataset) -> HashMap<u16, Vec<Exit>> {
    let dir = crate::data::root().join("data/raw/wikipedia-2627");
    let mut out: HashMap<u16, Vec<Exit>> = HashMap::default();
    for (c, r) in d.registry.iter().enumerate() {
        let Ok(text) = std::fs::read_to_string(dir.join(format!("{}.json", r.slug))) else { continue };
        let page: Value = serde_json::from_str(&text).unwrap();
        let (Some(html), Some(title)) = (page["html"].as_str(), page["title"].as_str()) else { continue };
        out.insert(c as u16, exits_of(html, title, d));
    }
    out
}
/// Some tables link the flag and not the man ("United States"): an article counts only if it
/// shares a name with him.
pub fn his(article: &str, name: &str) -> bool {
    let title = plain(article.split(" (").next().unwrap());
    let name = plain(name);
    title.split(' ').any(|w| w.len() > 2 && name.split(' ').any(|n| n == w))
}
fn letters(s: &str) -> String {
    plain(s).chars().filter(|c| c.is_alphabetic()).collect()
}
/// The exit that holds today for each man of the roster: the last one that has begun, if its loan has
/// not ended, and if he has not played for the club since.
pub fn away(d: &Dataset, players: &[Player], last: impl Fn(&Player) -> Option<i32>, today: i32) -> Vec<Option<Exit>> {
    let exits = load(d);
    players.iter().map(|p| {
        let mine = exits.get(&p.club)?;
        // Within one club's article a full name is one person; the link decides where two share it.
        let hit = |e: &&Exit| match (&p.article, &e.article) { (Some(a), Some(b)) => a == b, _ => letters(&p.name) == letters(&e.name) || same(&e.name, std::slice::from_ref(&p.name), |x| x).is_some() && plain(&e.name).contains(' ') };
        mine.iter().filter(hit).filter(|e| !e.to.to_lowercase().contains("re-signed") && e.to_club != Some(p.club)).filter(|e| e.since <= today && last(p).is_none_or(|l| l <= e.since + 1)).max_by_key(|e| (e.since, e.until.unwrap_or(i32::MAX)))
            .filter(|e| e.kind != Kind::Loan || e.until.is_none_or(|u| u >= today)).cloned()
    }).collect()
}

/// The loan on which a man is at this club: his own club, and the last day if it ends early.
pub fn lent(exits: &HashMap<u16, Vec<Exit>>, p: &Player, today: i32) -> Option<(u16, Option<i32>)> {
    let hit = |e: &&Exit| match (&p.article, &e.article) { (Some(a), Some(b)) => a == b, _ => letters(&p.name) == letters(&e.name) };
    exits.iter().flat_map(|(c, v)| v.iter().map(move |e| (*c, e))).filter(|(_, e)| e.kind == Kind::Loan && e.to_club == Some(p.club) && e.since <= today && e.until.is_none_or(|u| u >= today))
        .find(|(_, e)| hit(e)).map(|(c, e)| (c, e.until))
}

pub fn audit() {
    let d = Dataset::load();
    let today = d.last_day() + 1;
    let r = crate::roster::load(&d, today);
    let exits = load(&d);
    println!("articles read: {} of {}; men who left: {} lent, {} sold, {} released", exits.len(), d.registry.len(), exits.values().flatten().filter(|e| e.kind == Kind::Loan).count(), exits.values().flatten().filter(|e| e.kind == Kind::Sold).count(), exits.values().flatten().filter(|e| e.kind == Kind::Released).count());
    for (c, x) in d.registry.iter().enumerate() { if exits.get(&(c as u16)).is_none_or(|v| !v.iter().any(|e| e.kind == Kind::Loan) || !v.iter().any(|e| e.kind == Kind::Sold)) { println!("   {}: no table of loans or sales read", x.slug) } }
    println!("on a squad list but gone, by the club's own article:");
    for p in r.players.iter() {
        if let Some(e) = &p.away { println!("   {:<24} {:<20} {:?} to {} since {}{} (already marked: {})", p.name, d.registry[p.club as usize].slug, e.kind, e.to, crate::util::date_string(e.since), e.until.map_or(String::new(), |u| format!(" until {}", crate::util::date_string(u))), p.left) }
    }
    println!("marked as gone, but no exit found:");
    for p in r.players.iter().filter(|p| p.left && p.away.is_none()) { println!("   {:<24} {} missed {:?} appearances {:?}", p.name, d.registry[p.club as usize].slug, p.so_far.and_then(|s| s.missed), p.so_far.map(|s| s.appearances)) }
    println!("the same person or the same name at two clubs:");
    for (i, p) in r.players.iter().enumerate() {
        for q in &r.players[i + 1..] {
            if p.club != q.club && (p.transfermarkt.is_some() && p.transfermarkt == q.transfermarkt || p.article.is_some() && p.article == q.article || plain(&p.name) == plain(&q.name)) {
                let say = |p: &Player| format!("{} ({:?}, id {:?}, born {:?}, goals {}, missed {:?}, {})", d.registry[p.club as usize].slug, p.article, p.transfermarkt, p.born.map(crate::util::date_string), p.goals, p.so_far.and_then(|s| s.missed), if p.away.is_some() || p.left { "gone" } else { "HERE" });
                println!("   {} / {}: {} and {}", p.name, q.name, say(p), say(q));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn tables_with_joined_cells_are_read_right() {
        let t = "<tr><th>Date</th><th>Player</th><th>To</th><th>Loaned until</th></tr><tr><td rowspan=\"2\">1 Sep 2026</td><td><a href=\"/wiki/England\" title=\"England\">x</a><a href=\"/wiki/A_B\" title=\"A B\">A B</a><sup>1</sup></td><td>City (League)</td><td>End of season</td></tr><tr><td>C D</td><td>Town</td><td>3 January 2027</td></tr>";
        let v = rows(t);
        assert_eq!((v[1][1].text.as_str(), v[1][1].link.as_deref()), ("x A B", Some("A B")));
        assert_eq!((v[2][0].text.as_str(), v[2][1].text.as_str(), v[2][2].text.as_str()), ("1 Sep 2026", "C D", "Town"));
        assert_eq!(date("3 January 2027 (recall)"), day("2027-01-03"));
        assert_eq!(date("End of season"), None);
        assert!(his("Ben Davies (footballer, born 1995)", "Ben Davies") && !his("United States", "Brenden Aaronson"));
    }
}
