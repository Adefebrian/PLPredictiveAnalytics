// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! Squad worth and continuity from Transfermarkt, Premier League clubs only.
//! These are published player valuations, not betting odds.
use crate::clubs::ClubIds;
use crate::data::Table;
use crate::util::day;
use crate::util::HashMap;

pub struct Worth {
    /// (player, date, value in euro), date ordered within player.
    value: HashMap<u32, Vec<(i32, f32)>>,
    /// Premier League minutes: (date, club, player, minutes), date ordered.
    minutes: Vec<(i32, u16, u32, u16)>,
}

impl Worth {
    pub fn load(clubs: &ClubIds) -> Worth {
        let t = Table::read("transfermarkt/player_valuations.csv");
        let (p, d, v) = (t.col("player_id"), t.col("date"), t.col("market_value_in_eur"));
        let mut value: HashMap<u32, Vec<(i32, f32)>> = HashMap::default();
        for r in &t.rows {
            if let (Ok(p), Some(d), Ok(v)) = (r[p].parse(), day(&r[d]), r[v].parse()) {
                value.entry(p).or_default().push((d, v));
            }
        }
        for v in value.values_mut() {
            v.sort_by_key(|x| x.0);
        }
        let g = Table::read_if("transfermarkt/games.csv", |c, r| &r[c["competition_id"]] == "GB1");
        let mut id = HashMap::default();
        for r in &g.rows {
            for (a, b) in [("home_club_id", "home_club_name"), ("away_club_id", "away_club_name")] {
                if let Some(c) = clubs.get(g.s(r, b)) {
                    id.insert(g.s(r, a).to_string(), c);
                }
            }
        }
        let t = Table::read_if("transfermarkt/appearances.csv", |c, r| &r[c["competition_id"]] == "GB1");
        let mut minutes: Vec<_> = t.rows.iter()
            .filter_map(|r| Some((day(t.s(r, "date"))?, *id.get(t.s(r, "player_club_id"))?, t.s(r, "player_id").parse().ok()?, t.n(r, "minutes_played")? as u16)))
            .collect();
        minutes.sort();
        Worth { value, minutes }
    }

    /// Latest valuation published before `today`, in millions of euro.
    pub fn of(&self, player: u32, today: i32) -> Option<f64> {
        let v = self.value.get(&player)?;
        let k = v.partition_point(|x| x.0 < today);
        (k > 0).then(|| v[k - 1].1 as f64 / 1e6)
    }

    /// Minutes-weighted value of the players a club used over its last matches,
    /// and the share of those minutes played by last season's players.
    pub fn club(&self, club: u16, today: i32, season_start: i32) -> Option<(f64, f64)> {
        let hi = self.minutes.partition_point(|m| m.0 < today);
        let lo = self.minutes.partition_point(|m| m.0 < today - 400);
        let mut now: HashMap<u32, f64> = HashMap::default();
        let mut before: HashMap<u32, f64> = HashMap::default();
        for (d, c, p, m) in &self.minutes[lo..hi] {
            if *c == club {
                *if *d >= season_start { &mut now } else { &mut before }.entry(*p).or_default() += *m as f64;
            }
        }
        let used = if now.values().sum::<f64>() > 1900.0 { &now } else { return None };
        let total: f64 = used.values().sum();
        let worth = used.iter().map(|(p, m)| m * self.of(*p, today).unwrap_or(1.0)).sum::<f64>() / total;
        let kept = used.iter().filter(|(p, _)| before.contains_key(p)).map(|(_, m)| m).sum::<f64>() / total;
        Some((worth.max(0.1).ln(), if before.is_empty() { f64::NAN } else { kept }))
    }
}
