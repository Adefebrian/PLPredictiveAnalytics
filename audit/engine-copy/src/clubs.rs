//! Canonical club names from any source spelling (same table as scripts/data/lib/clubs.ts).
use serde::Deserialize;
use crate::util::HashMap;

const ALIASES: [(&str, &str); 36] = [
    ("birmingham", "Birmingham City"), ("blackburn", "Blackburn Rovers"), ("bolton", "Bolton Wanderers"),
    ("bradford", "Bradford City"), ("brighton", "Brighton and Hove Albion"), ("brighton & hove albion", "Brighton and Hove Albion"),
    ("cardiff", "Cardiff City"), ("charlton", "Charlton Athletic"), ("coventry", "Coventry City"), ("derby", "Derby County"),
    ("huddersfield", "Huddersfield Town"), ("hull", "Hull City"), ("ipswich", "Ipswich Town"), ("leeds", "Leeds United"),
    ("leicester", "Leicester City"), ("luton", "Luton Town"), ("man city", "Manchester City"), ("man united", "Manchester United"),
    ("manchester utd", "Manchester United"), ("newcastle", "Newcastle United"), ("newcastle utd", "Newcastle United"),
    ("norwich", "Norwich City"), ("nottingham", "Nottingham Forest"), ("nott'm forest", "Nottingham Forest"), ("oldham", "Oldham Athletic"),
    ("qpr", "Queens Park Rangers"), ("sheffield weds", "Sheffield Wednesday"), ("stoke", "Stoke City"), ("swansea", "Swansea City"),
    ("swindon", "Swindon Town"), ("tottenham", "Tottenham Hotspur"), ("west brom", "West Bromwich Albion"), ("west ham", "West Ham United"),
    ("wigan", "Wigan Athletic"), ("wolves", "Wolverhampton Wanderers"), ("nott'ham forest", "Nottingham Forest"),
];

pub fn canonical(name: &str) -> String {
    let mut b = name.trim();
    if let Some(r) = b.strip_prefix("AFC ") {
        if r.starts_with("Bournemouth") {
            b = r;
        }
    }
    b = b.strip_suffix(" AFC").or_else(|| b.strip_suffix(" FC")).unwrap_or(b);
    let low = b.to_lowercase();
    ALIASES.iter().find(|(a, _)| *a == low).map_or(b, |(_, c)| c).to_string()
}

#[derive(Deserialize, Clone, Debug)]
pub struct Registered {
    pub slug: String,
    pub name: String,
    pub competition: String,
}

/// Interns club names; ids are stable within a run.
#[derive(Default, Clone)]
pub struct ClubIds {
    pub names: Vec<String>,
    ids: HashMap<String, u16>,
}
impl ClubIds {
    pub fn id(&mut self, raw: &str) -> u16 {
        let c = canonical(raw);
        if let Some(i) = self.ids.get(&c) {
            return *i;
        }
        let i = self.names.len() as u16;
        self.names.push(c.clone());
        self.ids.insert(c, i);
        i
    }
    pub fn get(&self, raw: &str) -> Option<u16> {
        self.ids.get(&canonical(raw)).copied()
    }
    pub fn name(&self, id: u16) -> &str {
        &self.names[id as usize]
    }
    pub fn len(&self) -> usize {
        self.names.len()
    }
}
