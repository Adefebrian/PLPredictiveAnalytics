// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! Formation and eleven drawn together. A formation says how many men of each place it holds, as
//! seen in real line-ups; the men of one place compete with each other. Weights are raked until
//! every man starts as often as the start model says and every formation keeps its own chance.
use crate::data::Table;
use crate::util::{HashMap, Rng, day};

/// Centre-back, left back, right back; holding, central, attacking or side midfield; winger, striker.
pub const PLACES: usize = 8;
/// The three lines: defenders are places 0 to 2, midfielders 3 to 5, forwards 6 and 7.
const LINE: [std::ops::Range<usize>; 3] = [0..3, 3..6, 6..8];
const MOST: usize = 9;

pub fn place(name: &str) -> Option<u8> {
    Some(match name {
        "Centre-Back" => 0, "Left-Back" => 1, "Right-Back" => 2,
        "Defensive Midfield" => 3, "Central Midfield" => 4, "Attacking Midfield" | "Left Midfield" | "Right Midfield" => 5,
        "Left Winger" | "Right Winger" => 6, "Centre-Forward" | "Second Striker" => 7,
        _ => return None,
    })
}
/// The place of every man on file, by his own usual position.
pub fn places() -> HashMap<u32, u8> {
    let t = Table::read("transfermarkt/players.csv");
    t.rows.iter().filter_map(|r| Some((t.s(r, "player_id").parse().ok()?, place(t.s(r, "sub_position"))?))).collect()
}
/// Men filed further up who played at the back in most of their starts the season before `season`.
fn backs(season: u16) -> HashMap<u32, u8> {
    let (from, to) = (format!("{}-07-15", season - 1), format!("{season}-07-15"));
    let t = Table::read_if("transfermarkt/game_lineups.csv", |c, r| &r[c["type"]] == "starting_lineup" && &r[c["date"]] >= from.as_str() && &r[c["date"]] < to.as_str());
    let mut n: HashMap<u32, [u32; 4]> = HashMap::default();
    for r in &t.rows {
        let k = place(t.s(r, "position")).filter(|p| *p < 3).unwrap_or(3);
        n.entry(t.s(r, "player_id").parse().unwrap()).or_default()[k as usize] += 1;
    }
    n.into_iter().filter(|(_, k)| { let b = k[0] + k[1] + k[2]; b + k[3] >= 8 && b > k[3] }).map(|(i, k)| (i, (0..3u8).max_by_key(|b| k[*b as usize]).unwrap())).collect()
}
/// The places of `who` for a season, with those men moved back (candidate 130).
fn seen(who: &HashMap<u32, u8>, season: u16) -> HashMap<u32, u8> {
    let mut v = who.clone();
    for (i, b) in backs(season) { if v.get(&i).is_some_and(|p| *p > 2) { v.insert(i, b); } }
    v
}
/// Formation as written, without its nickname.
pub fn digits(f: &str) -> String {
    f.chars().take_while(|c| c.is_ascii_digit() || *c == '-').collect::<String>().trim_end_matches('-').to_string()
}

/// One real side: season, day, club, formation, and its starters.
pub struct Side {
    pub season: u16,
    pub date: i32,
    pub club: u32,
    pub shape: String,
    pub men: Vec<u32>,
}
/// Real Premier League elevens, in date order.
pub fn sides() -> Vec<Side> {
    let g = Table::read_if("transfermarkt/games.csv", |c, r| &r[c["competition_id"]] == "GB1");
    let mut at: HashMap<(u32, u32), Side> = HashMap::default();
    for r in &g.rows {
        for (c, f) in [("home_club_id", "home_club_formation"), ("away_club_id", "away_club_formation")] {
            let club = g.s(r, c).parse().unwrap();
            at.insert((g.s(r, "game_id").parse().unwrap(), club), Side { season: g.s(r, "season").parse().unwrap(), date: day(g.s(r, "date")).unwrap(), club, shape: digits(g.s(r, f)), men: vec![] });
        }
    }
    let t = Table::read_if("transfermarkt/game_lineups.csv", |c, r| &r[c["type"]] == "starting_lineup" && at.contains_key(&(r[c["game_id"]].parse().unwrap_or(0), r[c["club_id"]].parse().unwrap_or(0))));
    for r in &t.rows { at.get_mut(&(t.s(r, "game_id").parse().unwrap(), t.s(r, "club_id").parse().unwrap())).unwrap().men.push(t.s(r, "player_id").parse().unwrap()) }
    let mut v: Vec<Side> = at.into_values().filter(|s| s.men.len() == 11).collect();
    v.sort_by_key(|s| (s.date, s.club));
    v
}

type Count = [u8; PLACES];
/// How many men of each place the formations hold.
#[derive(Clone)]
pub struct Book {
    /// By formation, by back line and over all: sides seen by (defenders, midfielders, forwards).
    lines: HashMap<String, HashMap<[u8; 3], f64>>,
    /// The same for how a line splits into its places, by (line, men in it).
    split: HashMap<(String, u8, u8), HashMap<[u8; 3], f64>>,
}
/// The formation's own name, its back line, and everything.
fn names(shape: &str) -> [String; 3] {
    [shape.to_string(), format!("back {}", shape.chars().next().unwrap_or('4')), "all".into()]
}
/// Weight of the wider group, in sides, when a formation's own record is short.
const LEAN: f64 = 12.0;
impl Book {
    pub fn learn<'a>(sides: impl Iterator<Item = &'a Side>, place: &HashMap<u32, u8>) -> Book {
        let mut b = Book { lines: HashMap::default(), split: HashMap::default() };
        for s in sides.filter(|s| !s.shape.is_empty()) {
            let v: Vec<u8> = s.men.iter().filter_map(|m| place.get(m).copied()).collect();
            if v.len() != 10 { continue }
            let mut n: Count = [0; PLACES];
            v.iter().for_each(|p| n[*p as usize] += 1);
            let l = LINE.map(|r| n[r].iter().sum::<u8>());
            for k in names(&s.shape) {
                *b.lines.entry(k.clone()).or_default().entry(l).or_default() += 1.0;
                for (i, r) in LINE.into_iter().enumerate() {
                    let mut c = [0; 3];
                    c[..r.len()].copy_from_slice(&n[r]);
                    *b.split.entry((k.clone(), i as u8, l[i])).or_default().entry(c).or_default() += 1.0;
                }
            }
        }
        b
    }
    /// Chance of a key, from the widest group to the formation's own.
    fn mix(&self, floor: f64, of: &dyn Fn(&str) -> Option<(f64, f64)>, shape: &str) -> f64 {
        let mut p = floor;
        for k in names(shape).iter().rev() { if let Some((hit, all)) = of(k) { p = (hit + LEAN * p) / (all + LEAN) } }
        p
    }
    fn line(&self, shape: &str, l: [u8; 3]) -> f64 {
        self.mix(1e-6, &|k| self.lines.get(k).map(|m| (m.get(&l).copied().unwrap_or(0.0), m.values().sum())), shape)
    }
    fn part(&self, shape: &str, i: usize, n: u8, c: [u8; 3]) -> f64 {
        self.mix(1e-6, &|k| self.split.get(&(k.to_string(), i as u8, n)).map(|m| (m.get(&c).copied().unwrap_or(0.0), m.values().sum())), shape)
    }
}

/// Tables of one formation: chance of each (defenders, midfielders, forwards) and of each split.
#[derive(Clone)]
pub struct Shape {
    lines: Vec<([u8; 3], f64)>,
    split: [Vec<Vec<([u8; 3], f64)>>; 3],
}
impl Shape {
    pub fn new(b: &Book, shape: &str) -> Shape {
        let mut lines = vec![];
        for d in 0..=MOST as u8 { for m in 0..=(10 - d).min(MOST as u8) { let f = 10 - d - m; if f as usize <= MOST { lines.push(([d, m, f], b.line(shape, [d, m, f]))) } } }
        let split = std::array::from_fn(|i| (0..=MOST as u8).map(|n| {
            let mut v = vec![];
            for a in 0..=n { for c in 0..=n - a { let z = n - a - c; if i < 2 || z == 0 { v.push(([a, c, z], b.part(shape, i, n, [a, c, z]))) } } }
            v
        }).collect());
        Shape { lines, split }
    }
    /// Log chance of the men's places alone.
    fn log(&self, n: &Count) -> f64 {
        let l = LINE.map(|r| n[r].iter().sum::<u8>());
        let mut p = self.lines.iter().find(|x| x.0 == l).map_or(1e-12, |x| x.1).ln();
        for (i, r) in LINE.into_iter().enumerate() {
            let mut c = [0; 3];
            c[..r.len()].copy_from_slice(&n[r]);
            p += self.split[i][l[i] as usize].iter().find(|x| x.0 == c).map_or(1e-12, |x| x.1).ln();
        }
        p
    }
}

/// Sums of products of k weights, for k = 0, 1, ...
fn sums(w: impl Iterator<Item = f64>) -> [f64; MOST + 1] {
    let mut e = [0.0; MOST + 1];
    e[0] = 1.0;
    for x in w { for k in (1..=MOST).rev() { e[k] += x * e[k - 1] } }
    e
}

/// One side before a match: ten outfield men to be drawn.
pub struct Eleven {
    /// Men, by place, with their raked weights.
    pub men: [Vec<(usize, f64)>; PLACES],
    shapes: Vec<(usize, f64, Shape)>,
    /// Largest gap left between a man's start chance and what was asked.
    pub gap: f64,
}
struct Pass {
    /// By formation: total weight, and what each place's count k is worth together with the rest.
    all: Vec<f64>,
    each: Vec<[[f64; MOST + 1]; PLACES]>,
}
impl Eleven {
    fn pass(&self) -> Pass {
        let e: Vec<[f64; MOST + 1]> = self.men.iter().map(|v| sums(v.iter().map(|x| x.1))).collect();
        let mut out = Pass { all: vec![], each: vec![] };
        for (_, _, s) in &self.shapes {
            // Worth of each line holding n men.
            let worth: [Vec<f64>; 3] = std::array::from_fn(|i| s.split[i].iter().map(|v| v.iter().map(|(c, p)| p * LINE[i].clone().zip(c).map(|(g, k)| e[g][*k as usize]).product::<f64>()).sum()).collect());
            let mut all = 0.0;
            let mut rest: [[f64; MOST + 1]; 3] = [[0.0; MOST + 1]; 3];
            for (l, p) in &s.lines {
                let v: [f64; 3] = std::array::from_fn(|i| worth[i][l[i] as usize]);
                all += p * v[0] * v[1] * v[2];
                for i in 0..3 { rest[i][l[i] as usize] += p * v[(i + 1) % 3] * v[(i + 2) % 3] }
            }
            let mut each = [[0.0; MOST + 1]; PLACES];
            for i in 0..3 {
                for (n, v) in s.split[i].iter().enumerate() {
                    for (c, p) in v {
                        for (j, g) in LINE[i].clone().enumerate() {
                            let others: f64 = LINE[i].clone().enumerate().filter(|x| x.0 != j).map(|(q, h)| e[h][c[q] as usize]).product();
                            each[g][c[j] as usize] += rest[i][n] * p * others;
                        }
                    }
                }
            }
            out.all.push(all);
            out.each.push(each);
        }
        out
    }
    /// Start chances moved a quarter of the way, in log odds, to what the places leave room for
    /// (candidate 129): three centre-backs at 80% for two places cannot all be right.
    pub fn fitted(men: &[(usize, u8, f64)], shapes: Vec<(usize, f64, Shape)>) -> Vec<(usize, f64)> {
        const PART: f64 = 0.25;
        let l = |p: f64| { let p = p.clamp(1e-9, 1.0 - 1e-6); (p / (1.0 - p)).ln() };
        let was: HashMap<usize, f64> = men.iter().map(|m| (m.0, m.2)).collect();
        Eleven::with(men, shapes, false).chances().into_iter().map(|(i, p)| { let a = l(was[&i]); (i, 1.0 / (1.0 + (-(a + PART * (l(p) - a))).exp())) }).collect()
    }
    /// `men`: (name, place, chance to start), adding up to ten. `shapes`: formation chances.
    pub fn new(men: &[(usize, u8, f64)], shapes: Vec<(usize, f64, Shape)>) -> Eleven {
        Eleven::with(men, shapes, true)
    }
    /// Without `rake` the men keep their own odds and only the formations are held to their chances.
    fn with(men: &[(usize, u8, f64)], shapes: Vec<(usize, f64, Shape)>, rake: bool) -> Eleven {
        let mut s = Eleven { men: Default::default(), shapes, gap: 0.0 };
        let want: Vec<f64> = s.shapes.iter().map(|x| x.1).collect();
        let mut goal: [Vec<f64>; PLACES] = Default::default();
        for (i, g, p) in men {
            let p = p.clamp(1e-9, 0.9995);
            s.men[*g as usize].push((*i, p / (1.0 - p)));
            goal[*g as usize].push(p);
        }
        for round in 0..400 {
            let t = s.pass();
            let total: f64 = t.all.iter().zip(&s.shapes).map(|(a, x)| a * x.1).sum();
            s.gap = 0.0;
            let mut next = s.men.clone();
            for g in 0..PLACES {
                let mut each = [0.0; MOST + 1];
                for (f, x) in s.shapes.iter().enumerate() { for k in 0..=MOST { each[k] += x.1 * t.each[f][g][k] / total } }
                for j in 0..s.men[g].len() {
                    let w = s.men[g][j].1;
                    let e = sums(s.men[g].iter().enumerate().filter(|x| x.0 != j).map(|x| x.1.1));
                    let p = (w * (1..=MOST).map(|k| each[k] * e[k - 1]).sum::<f64>()).clamp(1e-12, 1.0 - 1e-9);
                    s.gap = s.gap.max((p - goal[g][j]).abs());
                    let step = ((goal[g][j] / (1.0 - goal[g][j])).ln() - (p / (1.0 - p)).ln()).clamp(-2.0, 2.0);
                    if rake { next[g][j].1 = w * (0.7 * step).exp() }
                }
            }
            if s.gap < 1e-4 || round == if rake { 399 } else { 40 } { break }
            s.men = next;
            for (f, x) in s.shapes.iter_mut().enumerate() {
                let now = t.all[f] * x.1 / total;
                x.1 *= (want[f].max(1e-9) / now.max(1e-300)).powf(0.7);
            }
        }
        s
    }
    /// Start chance of every man under these weights, as (man, chance).
    pub fn chances(&self) -> Vec<(usize, f64)> {
        let t = self.pass();
        let total: f64 = t.all.iter().zip(&self.shapes).map(|(a, x)| a * x.1).sum();
        (0..PLACES).flat_map(|g| {
            let mut each = [0.0; MOST + 1];
            for (f, x) in self.shapes.iter().enumerate() { for k in 0..=MOST { each[k] += x.1 * t.each[f][g][k] / total } }
            let v = &self.men[g];
            (0..v.len()).map(|j| { let e = sums(v.iter().enumerate().filter(|x| x.0 != j).map(|x| x.1.1)); (v[j].0, v[j].1 * (1..=MOST).map(|k| each[k] * e[k - 1]).sum::<f64>()) }).collect::<Vec<_>>()
        }).collect()
    }
    /// Log chance of these ten men, over all formations.
    pub fn log(&self, ten: &[usize]) -> f64 {
        let t = self.pass();
        let total: f64 = t.all.iter().zip(&self.shapes).map(|(a, x)| a * x.1).sum();
        let mut n: Count = [0; PLACES];
        let mut w = 0.0;
        for (g, v) in self.men.iter().enumerate() { for (i, x) in v { if ten.contains(i) { n[g] += 1; w += x.ln() } } }
        w + (self.shapes.iter().map(|x| x.1 * x.2.log(&n).exp()).sum::<f64>() / total).ln()
    }
    /// Chance of each of `n` formations given the places of the ten men who start.
    pub fn given(&self, places: &[u8], n: usize) -> Vec<f64> {
        let mut c: Count = [0; PLACES];
        for g in places { c[*g as usize] += 1 }
        let mut out = vec![0.0; n];
        for (f, w, s) in &self.shapes { out[*f] = w * s.log(&c).exp() }
        let sum: f64 = out.iter().sum();
        out.iter_mut().for_each(|x| *x /= sum);
        out
    }
    /// Draws a formation and its ten men.
    pub fn drawer(&self) -> Draw<'_> {
        let t = self.pass();
        // Reached often, so everything that does not change is worked out once.
        let e: Vec<[f64; MOST + 1]> = self.men.iter().map(|v| sums(v.iter().map(|x| x.1))).collect();
        let shapes = t.all.iter().zip(&self.shapes).map(|(a, x)| a * x.1).collect();
        // Sums over the men after each one, to draw a set of k by one pass.
        let tail = self.men.iter().map(|v| (0..=v.len()).map(|j| sums(v[j..].iter().map(|x| x.1))).collect()).collect();
        let lines = self.shapes.iter().map(|(_, _, s)| s.lines.iter().map(|(l, p)| p * (0..3).map(|i| s.split[i][l[i] as usize].iter().map(|(c, q)| q * LINE[i].clone().zip(c).map(|(g, k)| e[g][*k as usize]).product::<f64>()).sum::<f64>()).product::<f64>()).collect()).collect();
        Draw { side: self, e, shapes, tail, lines }
    }
}
pub struct Draw<'a> {
    side: &'a Eleven,
    e: Vec<[f64; MOST + 1]>,
    shapes: Vec<f64>,
    tail: Vec<Vec<[f64; MOST + 1]>>,
    lines: Vec<Vec<f64>>,
}
impl Draw<'_> {
    /// (formation, ten men).
    pub fn draw(&self, r: &mut Rng) -> (usize, Vec<usize>) {
        let f = r.pick(&self.shapes);
        let s = &self.side.shapes[f].2;
        let l = s.lines[r.pick(&self.lines[f])].0;
        let mut out = Vec::with_capacity(11);
        for i in 0..3 {
            let v = &s.split[i][l[i] as usize];
            let c = v[r.pick(&v.iter().map(|(c, q)| q * LINE[i].clone().zip(c).map(|(g, k)| self.e[g][*k as usize]).product::<f64>()).collect::<Vec<_>>())].0;
            for (g, k) in LINE[i].clone().zip(c) {
                let mut k = k as usize;
                for (j, (who, w)) in self.side.men[g].iter().enumerate() {
                    if k == 0 { break }
                    if r.f() * self.tail[g][j][k] < w * self.tail[g][j + 1][k - 1] { out.push(*who); k -= 1 }
                }
            }
        }
        (self.side.shapes[f].0, out)
    }
}

/// Everything the release needs to draw elevens.
pub struct Elevens {
    place: HashMap<u32, u8>,
    shapes: HashMap<String, Shape>,
}
/// Formations kept for one side; the rest are too rare to matter.
const SHAPES: usize = 12;
impl Elevens {
    /// Line-ups of seasons before `season`; formation names as the formation record has them.
    pub fn load(season: u16, names: &[String]) -> Elevens {
        let place = places();
        let all = sides();
        let b = Book::learn(all.iter().filter(|s| s.season < season), &place);
        Elevens { shapes: names.iter().map(|n| (n.clone(), Shape::new(&b, n))).collect(), place }
    }
    /// The places of a squad. `men`: (id on file, role). A man without a place on file takes the one of
    /// his line where the squad is thinnest for what a side needs.
    pub fn places(&self, men: &[(Option<u32>, u8, f64)]) -> Vec<u8> {
        let mut out: Vec<Option<u8>> = men.iter().map(|m| m.0.and_then(|i| self.place.get(&i).copied())).collect();
        let need = [1.9, 1.0, 1.0, 1.2, 1.2, 0.9, 1.7, 1.1];
        let mut have = [0.0; PLACES];
        for (o, m) in out.iter().zip(men) { if let Some(g) = o { have[*g as usize] += m.2 } }
        let mut open: Vec<usize> = (0..men.len()).filter(|i| out[*i].is_none() && men[*i].1 > 0).collect();
        open.sort_by(|a, b| men[*b].2.total_cmp(&men[*a].2));
        for i in open {
            let g = LINE[men[i].1 as usize - 1].clone().min_by(|a, b| (have[*a] - need[*a]).total_cmp(&(have[*b] - need[*b]))).unwrap();
            have[g] += men[i].2;
            out[i] = Some(g as u8);
        }
        out.into_iter().map(|g| g.unwrap_or(0)).collect()
    }
    /// `men`: outfield men (name, place, chance to start) adding up to ten; `forms`: (formation, chance).
    pub fn side(&self, men: &[(usize, u8, f64)], forms: &[(usize, String, f64)]) -> Eleven {
        Eleven::new(men, self.likely(forms))
    }
    pub fn fitted(&self, men: &[(usize, u8, f64)], forms: &[(usize, String, f64)]) -> Vec<(usize, f64)> {
        Eleven::fitted(men, self.likely(forms))
    }
    fn likely(&self, forms: &[(usize, String, f64)]) -> Vec<(usize, f64, Shape)> {
        let mut f: Vec<&(usize, String, f64)> = forms.iter().filter(|x| self.shapes.contains_key(&x.1)).collect();
        f.sort_by(|a, b| b.2.total_cmp(&a.2));
        f.truncate(SHAPES);
        let sum: f64 = f.iter().map(|x| x.2).sum();
        f.into_iter().map(|x| (x.0, x.2 / sum, self.shapes[&x.1].clone())).collect()
    }
}

/// Candidate 121 on past seasons: the real eleven, and pairs of men, under the way the release draws
/// and under the joint draw. Both see the same start chances.
pub fn judge() {
    use crate::goal3::slope;
    use crate::lab::{Lab, grouped, p_value};
    use rayon::prelude::*;
    let lab = Lab::new();
    let book = lab.book();
    let (all, who) = (sides(), places());
    let at: HashMap<(u32, i32), &Side> = all.iter().map(|s| ((s.club, s.date), s)).collect();
    let forms = crate::shape::Shapes::load(&lab.lands[0].d.clubs);
    let ids: HashMap<u32, u16> = book.club[0].iter().map(|(a, b)| (*b, *a)).collect();
    let cases = crate::health::next_match(&book, 2019..=2024);
    let known: HashMap<u16, Book> = (2019..=2024).map(|y| (y, Book::learn(all.iter().filter(|s| s.season < y), &who))).collect();
    let mut by: std::collections::BTreeMap<(u32, i32), Vec<&(crate::health::Before, f64)>> = Default::default();
    for c in &cases { by.entry((c.0.club, c.0.date)).or_default().push(c) }
    let there: HashMap<u16, HashMap<u32, u8>> = (2019..=2024).map(|y| (y, seen(&who, y))).collect();
    struct Out { season: u16, back_moved: Option<f64>, free: Option<f64>, single: Vec<([f64; 2], bool)>, week: u32, back: u8, whole: Option<[f64; 2]>, pairs: Vec<([f64; 2], bool)>, gap: f64, moved: f64, drawn: Vec<(u8, [u8; 3])>, old: Vec<(u8, [u8; 3])>, real: [u8; 3] }
    let out: Vec<Out> = by.par_iter().filter_map(|((club, date), v)| {
        let side = at.get(&(*club, *date))?;
        if side.shape.is_empty() { return None }
        let man = |c: &crate::health::Before| who.get(&c.player).copied().unwrap_or([0, 0, 4, 7][c.role.min(3) as usize]);
        let men: Vec<(usize, u8, f64)> = v.iter().enumerate().map(|(i, c)| (i, man(&c.0), c.1)).collect();
        let sheet = book.past(*club, *date + 1).last()?;
        let (p, _, _) = forms.chances(*ids.get(club)?, &crate::util::plain(&sheet.manager), *date, true);
        let mut f: Vec<(usize, f64)> = p.into_iter().enumerate().collect();
        f.sort_by(|a, b| b.1.total_cmp(&a.1));
        f.truncate(SHAPES);
        let sum: f64 = f.iter().map(|x| x.1).sum();
        let b = &known[&side.season];
        let shapes: Vec<(usize, f64, Shape)> = f.iter().map(|(k, p)| (*k, p / sum, Shape::new(b, &forms.names[*k]))).collect();
        let loose = Eleven::with(&men, shapes.clone(), false);
        let men2: Vec<(usize, u8, f64)> = v.iter().enumerate().map(|(i, c)| (i, there[&side.season].get(&c.0.player).copied().unwrap_or(men[i].1), c.1)).collect();
        let other = men2.iter().zip(&men).any(|(a, b)| a.1 != b.1).then(|| Eleven::new(&men2, shapes.clone()));
        let e = Eleven::new(&men, shapes);
        // Any ten men, with the same start chances: what drawing without places comes to.
        let flat = Eleven::flat(&men);
        let real: Vec<usize> = (0..v.len()).filter(|i| side.men.contains(&v[*i].0.player)).collect();
        let keeper = side.men.iter().filter(|m| !who.contains_key(m)).count();
        let whole = (real.len() == 10 && keeper <= 1).then(|| [flat.log(&real), e.log(&real)]);
        let back_moved = other.filter(|_| real.len() == 10 && keeper <= 1).map(|o| o.log(&real) - e.log(&real));
        let free = (real.len() == 10 && keeper <= 1).then(|| loose.log(&real));
        let single = loose.chances().into_iter().map(|(i, p)| ([men[i].2, p], real.contains(&i))).collect();
        const N: usize = 3000;
        let n = v.len();
        let mut r = Rng::new((*club as u64) << 20 ^ *date as u64);
        let (mut c, mut hit) = ([vec![0f32; n * n], vec![0f32; n * n]], vec![0.0; n]);
        let start: Vec<f64> = std::iter::once(1.0).chain(men.iter().map(|m| m.2)).collect();
        let d = e.drawer();
        let (mut drawn, mut old) = (vec![], vec![]);
        for k in 0..N {
            let a: Vec<usize> = crate::subs::starters(&|i| (i > 0) as u8, &start, &mut r).into_iter().filter(|i| *i > 0).map(|i| i - 1).collect();
            let (f, b) = d.draw(&mut r);
            let mut f0 = 0;
            if k < 20 { f0 = r.pick(&e.shapes.iter().map(|x| x.1).collect::<Vec<_>>()); }
            for (q, l) in [(&a, 0), (&b, 1)] { for i in q.iter() { for j in q.iter() { c[l][i * n + j] += 1.0 } } }
            b.iter().for_each(|i| hit[*i] += 1.0 / N as f64);
            if k < 20 {
                let lines = |v: &[usize]| { let mut x = [0u8; 3]; v.iter().for_each(|i| x[LINE.iter().position(|r| r.contains(&(men[*i].1 as usize))).unwrap()] += 1); x };
                let back = |f: usize| forms.names[f].as_bytes()[0] - b'0';
                drawn.push((back(f), lines(&b)));
                old.push((back(e.shapes[f0].0), lines(&a)));
            }
        }
        let mut pairs = vec![];
        for i in 0..n { for j in 0..i {
            let base = men[i].2 * men[j].2;
            if base < 0.02 { continue }
            let p = [0, 1].map(|l| (c[l][i * n + j] as f64 + 10.0 * base) / (N as f64 + 10.0));
            pairs.push((p, real.contains(&i) && real.contains(&j)));
        } }
        let mut lines = [0u8; 3];
        for m in &side.men { if let Some(g) = who.get(m) { lines[LINE.iter().position(|r| r.contains(&(*g as usize))).unwrap()] += 1 } }
        Some(Out { season: side.season, back_moved, free, single, week: *date as u32 / 7, back: side.shape.as_bytes()[0] - b'0', whole, pairs, gap: e.gap, moved: hit.iter().zip(&men).map(|(a, b)| (a - b.2).abs()).fold(0.0, f64::max), drawn, old, real: lines })
    }).collect();
    let whole: Vec<(u32, [f64; 2])> = out.iter().filter_map(|o| o.whole.map(|w| (o.week, w))).collect();
    let (d, se) = grouped(whole.iter().map(|x| (x.0, x.1[0] - x.1[1])));
    println!("{} sides of Premier League 2019/20 to 2024/25, next match; {} with all ten men known beforehand", out.len(), whole.len());
    println!("log chance of the real ten: {:.3} without places, {:.3} drawn with the formation; change in loss {d:+.4} [{:+.4}, {:+.4}], p {:.1e}", whole.iter().map(|x| x.1[0]).sum::<f64>() / whole.len() as f64, whole.iter().map(|x| x.1[1]).sum::<f64>() / whole.len() as f64, d - 1.96 * se, d + 1.96 * se, p_value(d / se));
    let loss = |p: f64, y: bool| -(if y { p } else { 1.0 - p }).clamp(1e-9, 1.0).ln();
    let v: Vec<(u32, [f64; 2], bool)> = out.iter().flat_map(|o| o.pairs.iter().map(|p| (o.week, p.0, p.1))).collect();
    let (d, se) = grouped(v.iter().map(|x| (x.0, loss(x.1[1], x.2) - loss(x.1[0], x.2))));
    println!("pairs of men starting together ({}): change in loss {d:+.5} [{:+.5}, {:+.5}], p {:.1e}", v.len(), d - 1.96 * se, d + 1.96 * se, p_value(d / se));
    for (k, name) in ["as released", "with places"].iter().enumerate() { let s = slope(&v.iter().map(|x| x.1[k]).collect::<Vec<_>>(), &v.iter().map(|x| x.2).collect::<Vec<_>>(), &v.iter().map(|x| x.0).collect::<Vec<_>>()); println!("   slope of the pairs, {name}: {:.3} [{:.3}, {:.3}]", s.0, s.0 - 1.96 * s.1, s.0 + 1.96 * s.1) }
    println!("start chances: largest gap left by raking {:.5}, on average {:.5}; largest gap over 3,000 draws, on average {:.4}", out.iter().map(|o| o.gap).fold(0.0, f64::max), out.iter().map(|o| o.gap).sum::<f64>() / out.len() as f64, out.iter().map(|o| o.moved).sum::<f64>() / out.len() as f64);
    let v: Vec<(u32, [f64; 2], bool)> = out.iter().flat_map(|o| o.single.iter().map(|p| (o.week, p.0, p.1))).collect();
    let (d, se) = grouped(v.iter().map(|x| (x.0, loss(x.1[1], x.2) - loss(x.1[0], x.2))));
    println!("candidate 122, start chances corrected by the places ({} men): change in loss {d:+.5} [{:+.5}, {:+.5}], p {:.1e}", v.len(), d - 1.96 * se, d + 1.96 * se, p_value(d / se));
    for (k, name) in ["as released", "corrected"].iter().enumerate() { let s = slope(&v.iter().map(|x| x.1[k]).collect::<Vec<_>>(), &v.iter().map(|x| x.2).collect::<Vec<_>>(), &v.iter().map(|x| x.0).collect::<Vec<_>>()); println!("   slope of start chances, {name}: {:.3} [{:.3}, {:.3}]", s.0, s.0 - 1.96 * s.1, s.0 + 1.96 * s.1) }
    let (d, se) = grouped(out.iter().filter_map(|o| Some((o.week, o.whole?[1] - o.free?))));
    println!("   the real ten under corrected chances against the raked draw: change in loss {d:+.4} [{:+.4}, {:+.4}]", d - 1.96 * se, d + 1.96 * se);
    let part = |p: [f64; 2], w: f64| { let l = |p: f64| { let p = p.clamp(1e-6, 1.0 - 1e-6); (p / (1.0 - p)).ln() }; 1.0 / (1.0 + (-(l(p[0]) + w * (l(p[1]) - l(p[0])))).exp()) };
    const PART: [f64; 3] = [0.0, 0.25, 0.5];
    let mut rows = vec![];
    for y in 2020..=2024u16 {
        let total = |w: f64| out.iter().filter(|o| o.season < y).flat_map(|o| o.single.iter().map(move |p| loss(part(p.0, w), p.1))).sum::<f64>();
        let w = PART.into_iter().min_by(|a, b| total(*a).total_cmp(&total(*b))).unwrap();
        println!("candidate 129, {y}: weight {w}");
        rows.extend(out.iter().filter(|o| o.season == y).flat_map(|o| o.single.iter().map(move |p| (o.week, loss(part(p.0, w), p.1) - loss(p.0[0], p.1)))));
    }
    let n = rows.len();
    let (d, se) = grouped(rows.into_iter());
    println!("candidate 129, in part ({n} men): change in loss {d:+.5} [{:+.5}, {:+.5}], p {:.1e}", d - 1.96 * se, d + 1.96 * se, p_value(d / se));
    for w in PART { let (d, se) = grouped(v.iter().map(|x| (x.0, loss(part(x.1, w), x.2) - loss(x.1[0], x.2)))); println!("   weight {w} on all seasons, for the record: {d:+.5} [{:+.5}, {:+.5}]", d - 1.96 * se, d + 1.96 * se) }
    let v: Vec<(u32, f64)> = out.iter().filter_map(|o| Some((o.week, -o.back_moved?))).collect();
    let n = v.len();
    let (d, se) = grouped(v.into_iter());
    println!("candidate 130, men who really play at the back: {n} sides differ, change in loss of the real ten {d:+.4} [{:+.4}, {:+.4}]", d - 1.96 * se, d + 1.96 * se);
    for back in 3..=5u8 {
        for (i, line) in ["defenders", "midfielders", "forwards"].iter().enumerate() {
            let show = |v: Vec<u8>| { let n = v.len().max(1) as f64; format!("{} | mean {:.2}", (0..8).map(|k| format!("{k}: {:4.1}%", 100.0 * v.iter().filter(|x| **x == k).count() as f64 / n)).collect::<Vec<_>>().join(" "), v.iter().map(|x| *x as f64).sum::<f64>() / n) };
            println!("back {back}, {line:<11} real        {}", show(out.iter().filter(|o| o.back == back).map(|o| o.real[i]).collect()));
            println!("                    as released {}", show(out.iter().flat_map(|o| &o.old).filter(|x| x.0 == back).map(|x| x.1[i]).collect()));
            println!("                    with places {}", show(out.iter().flat_map(|o| &o.drawn).filter(|x| x.0 == back).map(|x| x.1[i]).collect()));
        }
    }
}
impl Eleven {
    /// Ten men drawn by their start chances alone, whatever their places.
    pub fn flat(men: &[(usize, u8, f64)]) -> Eleven {
        // Every count of places weighs the same, so only the total of ten matters.
        let mut lines = vec![];
        for d in 0..=MOST as u8 { for m in 0..=(10 - d).min(MOST as u8) { let f = 10 - d - m; if f as usize <= MOST { lines.push(([d, m, f], 1.0)) } } }
        let split = std::array::from_fn(|i| (0..=MOST as u8).map(|n| { let mut v = vec![]; for a in 0..=n { for c in 0..=n - a { let z = n - a - c; if i < 2 || z == 0 { v.push(([a, c, z], 1.0)) } } } v }).collect());
        Eleven::new(men, vec![(0, 1.0, Shape { lines, split })])
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn squad() -> Vec<(usize, u8, f64)> {
        let v = [(0u8, 0.95), (0, 0.8), (0, 0.45), (0, 0.1), (1, 0.7), (1, 0.3), (2, 0.85), (2, 0.15), (3, 0.6), (3, 0.5), (4, 0.7), (4, 0.4), (5, 0.55), (5, 0.4), (6, 0.8), (6, 0.6), (6, 0.3), (7, 0.55), (7, 0.3)];
        let s: f64 = v.iter().map(|x| x.1).sum();
        v.iter().enumerate().map(|(i, x)| (i, x.0, x.1 * 10.0 / s)).collect()
    }
    fn book() -> Book {
        let place: HashMap<u32, u8> = (0..40).map(|i| (i, (i / 5) as u8)).collect();
        let side = |shape: &str, n: [u32; 8]| Side { season: 2000, date: 0, club: 1, shape: shape.into(), men: n.iter().enumerate().flat_map(|(g, k)| (0..*k).map(move |j| g as u32 * 5 + j)).chain([99]).collect() };
        let v: Vec<Side> = (0..60).map(|i| if i % 3 == 0 { side("3-4-3", [3, 1, 1, 1, 1, 0, 2, 1]) } else { side("4-2-3-1", [2, 1, 1, 2, 0, 1, 2, 1]) }).collect();
        Book::learn(v.iter(), &place)
    }
    #[test]
    fn start_chances_and_formations_are_kept() {
        let (men, b) = (squad(), book());
        let e = Eleven::new(&men, vec![(0, 0.7, Shape::new(&b, "4-2-3-1")), (1, 0.3, Shape::new(&b, "3-4-3"))]);
        assert!(e.gap < 1e-3, "{}", e.gap);
        let (d, mut r) = (e.drawer(), Rng::new(3));
        let (mut hit, mut four, n) = (vec![0.0; men.len()], 0.0, 40_000);
        for _ in 0..n { let (f, v) = d.draw(&mut r); assert_eq!(v.len(), 10); four += (f == 0) as u8 as f64; v.iter().for_each(|i| hit[*i] += 1.0) }
        assert!((four / n as f64 - 0.7).abs() < 0.015);
        for (m, h) in men.iter().zip(&hit) { assert!((h / n as f64 - m.2).abs() < 0.015, "{} {}", h / n as f64, m.2) }
    }
    #[test]
    fn a_named_eleven_points_to_its_formation() {
        let (men, b) = (squad(), book());
        let e = Eleven::new(&men, vec![(0, 0.7, Shape::new(&b, "4-2-3-1")), (1, 0.3, Shape::new(&b, "3-4-3"))]);
        let (d, mut r) = (e.drawer(), Rng::new(5));
        // Averaged over all elevens that may be named, the chances after the sheet are the chances before it.
        let (mut sum, n) = ([0.0; 2], 20_000);
        for _ in 0..n { let (_, v) = d.draw(&mut r); let g = e.given(&v.iter().map(|i| men[*i].1).collect::<Vec<_>>(), 2); assert!((g[0] + g[1] - 1.0).abs() < 1e-9); for k in 0..2 { sum[k] += g[k] / n as f64 } }
        assert!((sum[0] - 0.7).abs() < 0.02, "{sum:?}");
        assert!(e.given(&[0, 0, 0, 1, 2, 3, 4, 6, 6, 7], 2)[1] > e.given(&[0, 0, 1, 2, 3, 3, 5, 6, 6, 7], 2)[1]);
    }
    #[test]
    fn chances_of_all_elevens_add_up_to_one() {
        // Twelve men, so every ten can be listed.
        let men: Vec<(usize, u8, f64)> = [0u8, 0, 0, 1, 2, 3, 3, 4, 6, 6, 7, 7].iter().enumerate().map(|(i, g)| (i, *g, if i % 5 == 0 { 0.75 } else { (10.0 - 3.0 * 0.75) / 9.0 })).collect();
        let b = book();
        for e in [Eleven::new(&men, vec![(0, 1.0, Shape::new(&b, "4-2-3-1"))]), Eleven::flat(&men)] {
            let mut all = 0.0;
            for i in 0..12 { for j in 0..i { all += e.log(&(0..12).filter(|k| *k != i && *k != j).collect::<Vec<_>>()).exp() } }
            assert!((all - 1.0).abs() < 1e-6, "{all}");
        }
    }
}
