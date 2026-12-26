// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! Where on the pitch things happen: heatmaps by role and by club, and a pool
//! of real shot places for the sampled matches.
use crate::backtest::{Said, Slate};
use crate::data::{Dataset, PL, Table};
use crate::events::{Game, Kind, NOBODY};
use crate::glm::{Link, fit};
use crate::util::{Rng, mean};
use crate::util::HashMap;

pub const COLS: usize = 21;
pub const ROWS: usize = 14;
pub type Cells = Vec<f64>;

fn cell(p: (f32, f32)) -> usize {
    let c = ((p.0 / 100.0 * COLS as f32) as usize).min(COLS - 1);
    let r = ((p.1 / 100.0 * ROWS as f32) as usize).min(ROWS - 1);
    r * COLS + c
}
fn shared(v: &[f64]) -> (Cells, f64) {
    // A twentieth of a touch in every cell, so no part of the pitch is ruled out.
    let n: f64 = v.iter().sum();
    let total = n + 0.05 * v.len() as f64;
    (v.iter().map(|x| (x + 0.05) / total).collect(), n)
}
fn counted(k: Kind) -> bool {
    !matches!(k, Kind::Keeper | Kind::Foul | Kind::OwnGoal)
}

/// (role, touch or shot, cells, sample)
pub fn roles(games: &[Game]) -> Vec<(usize, &'static str, Cells, f64)> {
    let mut g = vec![[vec![0.0; COLS * ROWS], vec![0.0; COLS * ROWS]]; 4];
    for x in games {
        for a in x.acts.iter().filter(|a| a.who != NOBODY && counted(a.kind)) {
            let role = x.men[a.who as usize].role as usize;
            g[role][0][cell(a.from)] += 1.0;
            if matches!(a.kind, Kind::Shot | Kind::Penalty) {
                g[role][1][cell(a.from)] += 1.0;
            }
        }
    }
    g.iter().enumerate().flat_map(|(r, [t, s])| [(r, "touch", t), (r, "shot", s)]).filter(|x| x.2.iter().sum::<f64>() > 100.0).map(|(r, k, v)| { let (c, n) = shared(v); (r, k, c, n) }).collect()
}

/// How a club's use of the pitch changes with the balance of a match: weaker, level, stronger.
pub struct Territory {
    at: [f64; 3],
    pub touch: [(Cells, f64); 3],
    pub shot: [(Cells, f64); 3],
}
fn balance(d: &Dataset, games: &[Game], season: u16, s: &[Slate], said: &[Said]) -> Vec<(usize, f64)> {
    let by: HashMap<(u16, u16), f64> = s.iter().zip(said).filter(|(x, _)| x.f.comp == PL && x.f.season == season).map(|(x, y)| ((x.f.home, x.f.away), y.rates[0] - y.rates[1])).collect();
    games.iter().enumerate().filter_map(|(i, g)| Some((i, *by.get(&(d.clubs.get(&g.names[0])?, d.clubs.get(&g.names[1])?))?))).collect()
}
impl Territory {
    pub fn learn(d: &Dataset, games: &[Game], season: u16, s: &[Slate], said: &[Said]) -> Territory {
        let b = balance(d, games, season, s, said);
        let mut x: Vec<f64> = b.iter().flat_map(|(_, x)| [*x, -*x]).collect();
        x.sort_by(f64::total_cmp);
        let (lo, hi) = (crate::util::quantile(&x, 1.0 / 3.0), crate::util::quantile(&x, 2.0 / 3.0));
        let bin = |x: f64| if x < lo { 0 } else if x < hi { 1 } else { 2 };
        let mut at = [vec![], vec![], vec![]];
        let mut g = vec![[vec![0.0; COLS * ROWS], vec![0.0; COLS * ROWS]]; 3];
        for (i, x) in b {
            for side in 0..2u8 {
                let k = bin(if side == 0 { x } else { -x });
                at[k].push(if side == 0 { x } else { -x });
                for a in games[i].acts.iter().filter(|a| a.side == side && counted(a.kind)) {
                    g[k][0][cell(a.from)] += 1.0;
                    if matches!(a.kind, Kind::Shot | Kind::Penalty) {
                        g[k][1][cell(a.from)] += 1.0;
                    }
                }
            }
        }
        Territory { at: [0, 1, 2].map(|k| mean(&at[k])), touch: [0, 1, 2].map(|k| shared(&g[k][0])), shot: [0, 1, 2].map(|k| shared(&g[k][1])) }
    }
    /// The map for a match balance, blending the two nearest groups.
    pub fn map(&self, shot: bool, x: f64) -> Cells {
        let g = if shot { &self.shot } else { &self.touch };
        let (a, b) = if x < self.at[1] { (0, 1) } else { (1, 2) };
        let w = ((x - self.at[a]) / (self.at[b] - self.at[a])).clamp(0.0, 1.0);
        g[a].0.iter().zip(&g[b].0).map(|(p, q)| (1.0 - w) * p + w * q).collect()
    }
    pub fn sample(&self, shot: bool) -> f64 {
        (if shot { &self.shot } else { &self.touch }).iter().map(|x| x.1).sum()
    }
}

/// Is a map that knows the match balance better than one map for everybody, on another season?
pub fn audit(d: &Dataset, sets: [(&[Game], u16); 2], s: &[Slate], said: &[Said]) {
    for (train, test) in [(0, 1), (1, 0)] {
        let t = Territory::learn(d, sets[train].0, sets[train].1, s, said);
        let pooled: Cells = (0..COLS * ROWS).map(|i| (0..3).map(|k| t.touch[k].0[i] * t.touch[k].1).sum::<f64>() / t.sample(false)).collect();
        let mut gains = vec![];
        for (i, x) in balance(d, sets[test].0, sets[test].1, s, said) {
            for side in 0..2u8 {
                let m = t.map(false, if side == 0 { x } else { -x });
                let v: Vec<f64> = sets[test].0[i].acts.iter().filter(|a| a.side == side && counted(a.kind)).map(|a| (m[cell(a.from)] / pooled[cell(a.from)]).ln()).collect();
                gains.push(mean(&v));
            }
        }
        let m = mean(&gains);
        let se = (mean(&gains.iter().map(|g| (g - m).powi(2)).collect::<Vec<_>>()) / gains.len() as f64).sqrt();
        println!("club territory by match balance, learned {}/{}, judged {}/{}: {:+.4} log likelihood per touch over one map for all [{:+.4}, {:+.4}]", sets[train].1, sets[train].1 - 1999, sets[test].1, sets[test].1 - 1999, m, m - 1.96 * se, m + 1.96 * se);
    }
}

/// A real shot: metres from the attacking side's view, and its chance.
#[derive(Clone, Copy)]
pub struct Place {
    pub x: f64,
    pub y: f64,
    pub xg: f64,
    /// Where it came from, whether it was headed, and whether from outside the area; see `craft`.
    pub way: u8,
    pub head: bool,
    pub far: bool,
}
fn look(x: f64, y: f64, header: bool) -> Vec<f64> {
    let (dx, dy) = (105.0 - x, (y - 34.0).abs());
    vec![1.0, (dx * dx + dy * dy).sqrt() / 20.0, dy / 20.0, header as u8 as f64]
}
/// Premier League shots since 2018/19 as [goals, saved, off target or blocked].
/// This file only says goal or no goal, so a miss is called saved with the chance that
/// a miss from that place was saved in the 2015/16 event data.
pub fn shots(games: &[Game]) -> [Vec<Place>; 3] {
    let (mut x, mut y) = (vec![], vec![]);
    for a in games.iter().flat_map(|g| &g.acts).filter(|a| a.kind == Kind::Shot && !a.goal) {
        x.extend(look(a.from.0 as f64 * 1.05, a.from.1 as f64 * 0.68, a.header));
        y.push(a.on_target as u8 as f64);
    }
    let one = vec![1.0; y.len()];
    let b = fit(Link::Logit, &x, 4, &y, &vec![0.0; y.len()], &one, 1.0);
    let t = Table::read_if("shots-1421/shots_dataset_cleaned.csv", |c, r| r.get(c["lega"]) == Some("Premier League"));
    let mut seen = std::collections::HashSet::new();
    let mut r = Rng::new(18);
    let mut out = [vec![], vec![], vec![]];
    for q in &t.rows {
        if t.n(q, "season").unwrap_or(0.0) < 2018.0 || !seen.insert(t.s(q, "id").to_string()) {
            continue;
        }
        let p = Place { x: t.n(q, "X").unwrap() * 105.0, y: t.n(q, "Y").unwrap() * 68.0, xg: t.n(q, "xG Understat").unwrap(), way: 0, head: t.s(q, "shotType") == "Head", far: false };
        let p = Place { far: p.x < 88.5 || (p.y - 34.0).abs() > 20.16, way: match t.s(q, "situation") { "FromCorner" => 1, "SetPiece" => 2, "DirectFreekick" => 3, "Penalty" => 4, _ => 0 }, ..p };
        let z: f64 = look(p.x, p.y, t.s(q, "shotType") == "Head").iter().zip(&b).map(|(a, b)| a * b).sum();
        let end = if t.s(q, "result") == "1" { 0 } else if r.f() < 1.0 / (1.0 + (-z).exp()) { 1 } else { 2 };
        out[end].push(p);
    }
    assert!(out.iter().all(|v| v.len() > 1000));
    out
}
