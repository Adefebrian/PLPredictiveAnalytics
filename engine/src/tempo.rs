// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! When things happen in a drawn match: play starts at the centre spot, so the first seconds of a
//! half and after a goal are quiet, and two events need time between them. Only times come from
//! here. Counts, scores and every published chance are decided elsewhere.
//! Learned from Premier League 2015/16 event records, judged on 2017/18, released on both.
use crate::events::{Game, Kind};
use crate::util::Rng;
use rayon::prelude::*;

/// Every kind of event with a clock of its own.
pub const SHOT: usize = 0;
pub const CORNER: usize = 1;
pub const CROSS: usize = 2;
pub const DIRECT: usize = 3;
pub const OFFSIDE: usize = 4;
/// Fouls; bookings use the spacing of fouls and a clock of their own.
pub const CARD: usize = 5;
pub const KINDS: usize = 6;
const NAMES: [&str; KINDS] = ["shot", "corner", "free kick swung in", "free kick at goal", "offside", "foul"];
/// Spacing knows four families: shots, dead balls swung in, offsides, fouls.
fn family(kind: usize) -> usize {
    match kind { SHOT | DIRECT => 0, CORNER | CROSS => 1, OFFSIDE => 2, _ => 3 }
}

/// Seconds since the last kick-off. After ten minutes play runs at its usual pace.
const EDGES: [f64; 12] = [0.0, 15.0, 30.0, 45.0, 60.0, 90.0, 120.0, 180.0, 240.0, 300.0, 420.0, 600.0];
const BINS: usize = EDGES.len() - 1;
/// Seconds between two events.
/// Lags up to 15 minutes were tried: effects of many pairs pile up and the drawn matches fall apart.
const LAGS: [f64; 11] = [0.0, 3.0, 6.0, 10.0, 15.0, 20.0, 30.0, 45.0, 60.0, 90.0, 120.0];
const NEAR: usize = LAGS.len() - 1;
/// A shot this soon after its side's dead ball belongs to that dead ball and is drawn with it.
const LINKED: f64 = 15.0;
/// Cells of 2.5 seconds.
const PER: usize = 24;
pub const CELLS: usize = 90 * PER;
const CELL: f64 = 60.0 / PER as f64;

#[derive(Clone, Copy, Debug)]
pub struct Mark { pub t: f64, pub side: usize, pub kind: usize, pub fixed: bool }
/// Goals of a match with the moment play starts again, and stretches when nothing can happen.
#[derive(Clone, Debug, Default)]
pub struct Flow { pub goals: Vec<(f64, f64)>, pub shut: Vec<(f64, f64)> }
impl Flow {
    /// Seconds since the last kick-off, and which kind it was: 0 first half, 1 after a goal, 2 second half.
    /// None while play is stopped.
    pub fn since(&self, t: f64) -> Option<(f64, usize)> {
        let half = if t < 45.0 { 0.0 } else { 45.0 };
        let mut last = (half, if half > 0.0 { 2 } else { 0 });
        for g in &self.goals {
            if g.0 <= t && g.0 >= half {
                if t < g.1 { return None }
                last = (g.1, 1);
            }
        }
        if self.shut.iter().any(|s| s.0 < t && t < s.1) { return None }
        Some(((t - last.0) * 60.0, last.1))
    }
}

#[derive(Clone, Debug)]
struct Curve { at: [f64; BINS], from: f64 }
impl Curve {
    const FLAT: Curve = Curve { at: [1.0; BINS], from: 0.0 };
    fn value(&self, u: f64) -> f64 {
        if u < self.from { return 0.0 }
        let mid = |b: usize| if b == BINS { EDGES[BINS] } else { (EDGES[b] + EDGES[b + 1]) / 2.0 };
        let y = |b: usize| if b == BINS { 1.0 } else { self.at[b] };
        if u >= mid(BINS) { return 1.0 }
        if u <= mid(0) { return self.at[0] }
        let b = (0..BINS).rfind(|b| mid(*b) <= u).unwrap();
        y(b) + (y(b + 1) - y(b)) * (u - mid(b)) / (mid(b + 1) - mid(b))
    }
}

type Spacing = [[[[f64; NEAR]; 2]; 4]; 4];
#[derive(Clone)]
pub struct Tempo {
    /// Events per minute of one match, first and second half, away from kick-offs.
    pace: [[f64; 2]; KINDS],
    /// After the start of a half, and after a goal.
    curves: [[Curve; 3]; KINDS],
    /// The same, corrected for the room events leave each other, so that drawn matches follow `curves`.
    lean: [[Curve; 3]; KINDS],
    /// Goals and shots of each way come out as often as without a clock.
    pub even: [f64; 5],
    pub off: bool,
    /// Goals: far more matches have a minute for each goal, so they need no event records.
    goal: [Curve; 2],
    /// [earlier family][later family][same side][lag]: more or less often than by chance.
    near: Spacing,
    /// Minutes from a goal to the kick-off, shortest first.
    waits: Vec<f64>,
    /// Bookings per minute of the match.
    pub cards: Vec<f64>,
    /// Shots that miss, by quarter of an hour, against what the clock alone would give. Added time belongs to
    /// the last minutes of its half, so the end of a match holds more of them.
    pub late: [f64; 6],
}

/// One recorded match: goals with their restarts, and everything else.
pub struct Record { pub flow: Flow, pub marks: Vec<Mark> }

pub fn records(games: &[Game], source: usize) -> Vec<Record> {
    let off = crate::offside::caught(games, source);
    let mut out: Vec<Record> = games.par_iter().map(|g| {
        let at = |a: &crate::events::Act| (a.sec as f64 / 60.0) + if a.period == 2 { 45.0 } else { 0.0 };
        let inside = |a: &crate::events::Act| (a.sec as f64) < 2699.0;
        let mut r = Record { flow: Flow::default(), marks: vec![] };
        for (i, a) in g.acts.iter().enumerate() {
            if a.goal || a.kind == Kind::OwnGoal {
                if !inside(a) { continue }
                // The first pass after a goal is the kick-off.
                let start = g.acts[i + 1..].iter().find(|b| b.period == a.period && b.sec > a.sec + 15.0 && matches!(b.kind, Kind::Pass | Kind::Restart));
                let end = if a.period == 1 { 45.0 } else { 90.0 };
                let t = at(a);
                // Both sides record an own goal in one of the sources.
                if r.flow.goals.last().is_none_or(|x| t > x.0 + 0.2 || t < x.0) { r.flow.goals.push((t, start.map_or(end, at).min(end))) }
                continue;
            }
            let kind = match (a.kind, a.mark) {
                (Kind::Shot, 3) => DIRECT,
                (Kind::Shot, _) => SHOT,
                (Kind::SetPiece, 1) => CORNER,
                (Kind::Restart, 1) => CORNER,
                (Kind::SetPiece, 2) => CROSS,
                (Kind::Foul, _) => CARD,
                _ => continue,
            };
            if inside(a) { r.marks.push(Mark { t: at(a), side: a.side as usize, kind, fixed: false }) }
        }
        r
    }).collect();
    for c in off { if c.t != 44.95 && c.t != 89.95 { out[c.game].marks.push(Mark { t: c.t, side: c.side, kind: OFFSIDE, fixed: false }) } }
    for r in &mut out { r.marks.sort_by(|a, b| a.t.total_cmp(&b.t)) }
    out
}

/// Never falling: the start of a half is at most as busy as what follows.
fn rising(y: &[f64], w: &[f64]) -> Vec<f64> {
    let mut v: Vec<(f64, f64, usize)> = vec![];
    for (y, w) in y.iter().zip(w) {
        v.push((*y, *w, 1));
        while v.len() > 1 && v[v.len() - 2].0 > v[v.len() - 1].0 {
            let (a, b) = (v.pop().unwrap(), v.pop().unwrap());
            v.push(((a.0 * a.1 + b.0 * b.1) / (a.1 + b.1), a.1 + b.1, a.2 + b.2));
        }
    }
    v.iter().flat_map(|x| std::iter::repeat_n(x.0, x.2)).collect()
}
fn lag(s: f64) -> Option<usize> { (0..NEAR).find(|b| s >= LAGS[*b] && s < LAGS[*b + 1]) }
/// Pairs of a match by who came first, who second and how far apart, without a goal between them.
fn pairs(v: &[Mark], flow: &Flow, out: &mut Spacing, add: f64) {
    let mut v = v.to_vec();
    v.sort_by(|a, b| a.t.total_cmp(&b.t));
    for i in 0..v.len() {
        for j in i + 1..v.len() {
            let s = (v[j].t - v[i].t) * 60.0;
            if s >= LAGS[NEAR] { break }
            if (v[i].t < 45.0) != (v[j].t < 45.0) || flow.goals.iter().any(|g| v[i].t <= g.0 && g.0 <= v[j].t) { continue }
            let (a, b, same) = (family(v[i].kind), family(v[j].kind), v[i].side == v[j].side);
            if let Some(l) = lag(s) { out[a][b][same as usize][l] += add }
        }
    }
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum How { Flat, Shared, Split, Halves }
impl Tempo {
    /// The clock used before: a little more after half-time, nothing else.
    fn flat() -> Tempo {
        Tempo { pace: [[0.9, 1.1]; KINDS], curves: std::array::from_fn(|_| [Curve::FLAT, Curve::FLAT, Curve::FLAT]), lean: std::array::from_fn(|_| [Curve::FLAT, Curve::FLAT, Curve::FLAT]), even: [1.0; 5], off: false, goal: [Curve::FLAT, Curve::FLAT], near: [[[[1.0; NEAR]; 2]; 4]; 4], waits: vec![0.0], cards: vec![], late: [1.0; 6] }
    }
    fn learn(v: &[&Record], how: How) -> Tempo {
        let mut t = Tempo::flat();
        if how == How::Flat { return t }
        t.waits = v.iter().flat_map(|r| &r.flow.goals).filter(|g| g.1 != 45.0 && g.1 != 90.0).map(|g| g.1 - g.0).collect();
        t.waits.sort_by(f64::total_cmp);
        // Time spent in each stretch after a kick-off.
        let mut spent = [[[0.0; BINS + 1]; 3]; 2];
        for r in v { for c in 0..CELLS {
            let x = (c as f64 + 0.5) / PER as f64;
            if let Some((u, which)) = r.flow.since(x) {
                let b = (0..BINS).find(|b| u < EDGES[*b + 1]).unwrap_or(BINS);
                spent[(x >= 45.0) as usize][which][b] += 1.0 / PER as f64;
            }
        } }
        for k in 0..KINDS {
            let mut seen = [[[0.0; BINS + 1]; 3]; 2];
            let mut first = f64::INFINITY;
            for r in v { for m in r.marks.iter().filter(|m| m.kind == k) {
                let Some((u, which)) = r.flow.since(m.t) else { continue };
                first = first.min(u);
                seen[(m.t >= 45.0) as usize][which][(0..BINS).find(|b| u < EDGES[*b + 1]).unwrap_or(BINS)] += 1.0;
            } }
            for h in 0..2 { t.pace[k][h] = (0..3).map(|w| seen[h][w][BINS]).sum::<f64>() / (0..3).map(|w| spent[h][w][BINS]).sum::<f64>() }
            // Nobody has recorded a corner in the first 24 seconds, and hardly a free kick swung in.
            if k == CORNER || k == CROSS { first = first.max(24.0) }
            let curve = |which: &[usize]| {
                let sum = |b: usize, f: &dyn Fn(usize, usize) -> f64| (0..2).flat_map(|h| which.iter().map(move |w| (h, *w))).map(|(h, w)| f(h, w) + 0.0 * b as f64).sum::<f64>();
                let want: Vec<f64> = (0..BINS).map(|b| sum(b, &|h, w| spent[h][w][b] * t.pace[k][h])).collect();
                let got: Vec<f64> = (0..BINS).map(|b| sum(b, &|h, w| seen[h][w][b])).collect();
                let y = rising(&got.iter().zip(&want).map(|(g, w)| g / w.max(1e-9)).collect::<Vec<_>>(), &want);
                Curve { at: std::array::from_fn(|b| y[b].min(1.0)), from: first }
            };
            t.curves[k] = match how { How::Shared => [&[0, 1, 2][..]; 3], How::Split => [&[0, 2][..], &[1], &[0, 2]], _ => [&[0][..], &[1], &[2]] }.map(|w| curve(w));
        }
        t.lean = t.curves.clone();
        t
    }
    /// Spacing, by correcting the drawn matches until their pairs match the recorded ones.
    fn space(mut self, v: &[&Record], rounds: usize) -> Tempo {
        let none = [[[[0.0; NEAR]; 2]; 4]; 4];
        let mut want = none;
        for r in v { pairs(&r.marks, &r.flow, &mut want, 1.0) }
        type Seen = [[[f64; BINS + 1]; 3]; KINDS];
        let count = |m: &[Mark], f: &Flow, out: &mut Seen, add: f64| for m in m { if let Some((u, which)) = f.since(m.t) { out[m.kind][which][(0..BINS).find(|b| u < EDGES[*b + 1]).unwrap_or(BINS)] += add } };
        // What the curves ask for, given each match's own goals and counts.
        let mut asked: Seen = [[[0.0; BINS + 1]; 3]; KINDS];
        for r in v { for k in 0..KINDS {
            let n = r.marks.iter().filter(|m| m.kind == k).count() as f64;
            if n == 0.0 { continue }
            let f = self.clock(k, &r.flow, &self.curves);
            let all: f64 = f.iter().sum();
            for (c, x) in f.iter().enumerate().filter(|x| *x.1 > 0.0) {
                let (u, which) = r.flow.since((c as f64 + 0.5) / PER as f64).unwrap();
                asked[k][which][(0..BINS).find(|b| u < EDGES[*b + 1]).unwrap_or(BINS)] += n * x / all;
            }
        } }
        let copies = 6;
        for round in 0..rounds {
            let (got, drawn) = v.par_iter().enumerate().map(|(i, r)| {
                let (mut out, mut seen): (Spacing, Seen) = (none, [[[0.0; BINS + 1]; 3]; KINDS]);
                for c in 0..copies {
                    let mut g = Rng::new((round * 1000 + c) as u64 * 7919 + i as u64);
                    let mut m = r.marks.clone();
                    self.place(&r.flow, &mut m, 3, &mut g);
                    pairs(&m, &r.flow, &mut out, 1.0 / copies as f64);
                    count(&m, &r.flow, &mut seen, 1.0 / copies as f64);
                }
                (out, seen)
            }).reduce(|| (none, [[[0.0; BINS + 1]; 3]; KINDS]), |mut a, b| {
                for (i, j, s, l) in every() { a.0[i][j][s][l] += b.0[i][j][s][l] }
                for k in 0..KINDS { for w in 0..3 { for x in 0..=BINS { a.1[k][w][x] += b.1[k][w][x] } } }
                a
            });
            for k in 0..KINDS { for w in 0..3 {
                let usual = (asked[k][w][BINS] + 1.0) / (drawn[k][w][BINS] + 1.0);
                for b in 0..BINS { let x = &mut self.lean[k][w].at[b]; *x = (*x * (asked[k][w][b] + 1.0) / (drawn[k][w][b] + 1.0) / usual).min(3.0) }
            } }
            for (i, j, s, l) in every() {
                let step = (want[i][j][s][l] + 1.0) / (got[i][j][s][l] + 1.0);
                self.near[i][j][s][l] = (self.near[i][j][s][l] * step).clamp(1e-4, 50.0);
                // Shots that belong to a dead ball are drawn with it.
                if i == 1 && j == 0 && s == 1 && LAGS[l] < LINKED { self.near[i][j][s][l] = 1e-4 }
            }
        }
        self
    }
    pub fn after(&self, kind: usize, u: f64, which: usize) -> f64 { self.curves[kind][which].value(u) }
    /// Fits goals and shots drawn with the clock to the ways of those drawn without: counts of each.
    pub fn level(&mut self, without: [f64; 5], with: [f64; 5]) { for k in 0..5 { self.even[k] *= (without[k] + 1.0) / (with[k] + 1.0) } }
    /// How likely a mark at `t` is next to what is already there, against a mark on its own.
    pub fn room(&self, m: &Mark, sheet: &[Mark]) -> f64 {
        sheet.iter().map(|o| self.between(o, m)).product()
    }
    fn between(&self, a: &Mark, b: &Mark) -> f64 {
        let (a, b) = if a.t <= b.t { (a, b) } else { (b, a) };
        if (a.t < 45.0) != (b.t < 45.0) { return 1.0 }
        lag((b.t - a.t) * 60.0).map_or(1.0, |l| self.near[family(a.kind)][family(b.kind)][(a.side == b.side) as usize][l])
    }
    fn field(&self, kind: usize, flow: &Flow) -> Vec<f64> {
        let mut w = self.clock(kind, flow, &self.lean);
        if kind == SHOT { for (c, x) in w.iter_mut().enumerate() { *x *= self.late[c / (15 * PER)] } }
        w
    }
    fn clock(&self, kind: usize, flow: &Flow, curves: &[[Curve; 3]; KINDS]) -> Vec<f64> {
        (0..CELLS).map(|c| {
            let t = (c as f64 + 0.5) / PER as f64;
            let Some((u, which)) = flow.since(t) else { return 0.0 };
            if kind == CARD && !self.cards.is_empty() {
                return self.cards[t as usize] * if which == 1 { curves[CARD][1].value(u) } else { 1.0 };
            }
            self.pace[kind][(t >= 45.0) as usize] * curves[kind][which].value(u)
        }).collect()
    }
    /// Share of missed shots in each quarter of an hour when recorded matches are laid out again.
    fn laid(&self, v: &[&Record], round: usize) -> [f64; 6] {
        let n = v.par_iter().enumerate().map(|(i, r)| {
            let mut n = [0.0; 6];
            for c in 0..4 {
                let mut m = r.marks.clone();
                self.place(&r.flow, &mut m, 3, &mut Rng::new((round * 1000 + c + 500) as u64 * 7919 + i as u64));
                for x in m.iter().filter(|x| x.kind == SHOT && !x.fixed) { n[((x.t / 15.0) as usize).min(5)] += 1.0 }
            }
            n
        }).reduce(|| [0.0; 6], |a, b| std::array::from_fn(|k| a[k] + b[k]));
        let all: f64 = n.iter().sum();
        n.map(|x| x / all)
    }
    /// What each quarter of an hour has to be multiplied by for shots to fall as `want` says. Fitted by laying
    /// the matches out, because attacks keep their distance from each other and that flattens any clock.
    fn quarters(mut self, v: &[&Record], want: [f64; 6]) -> Tempo {
        for round in 0..8 {
            let got = self.laid(v, round);
            for k in 0..6 { self.late[k] *= want[k] / got[k] }
        }
        self
    }
    /// Draws a moment for `m` from its clock and the room others leave.
    fn moment(&self, flow: &Flow, base: &[f64], m: &Mark, sheet: &[Mark], skip: usize, r: &mut Rng) -> f64 {
        let mut w = base.to_vec();
        let reach = (LAGS[NEAR] / CELL) as usize + 1;
        for (j, o) in sheet.iter().enumerate() {
            if j == skip || o.t < 0.0 { continue }
            let c = (o.t * PER as f64) as usize;
            for x in c.saturating_sub(reach)..(c + reach + 1).min(CELLS) {
                if w[x] > 0.0 { w[x] *= self.between(o, &Mark { t: (x as f64 + 0.5) / PER as f64, ..*m }) }
            }
        }
        if w.iter().sum::<f64>() <= 0.0 { return m.t.max(0.0) }
        self.within(flow, r.pick(&w), r)
    }
    /// A moment inside a cell, unless play is stopped then.
    fn within(&self, flow: &Flow, cell: usize, r: &mut Rng) -> f64 {
        let t = (cell as f64 + r.f()) / PER as f64;
        if flow.since(t).is_some() { t } else { (cell as f64 + 0.5) / PER as f64 }
    }
    /// Gives every mark that is not fixed a new moment.
    pub fn place(&self, flow: &Flow, sheet: &mut [Mark], sweeps: usize, r: &mut Rng) {
        let fields: [Vec<f64>; KINDS] = std::array::from_fn(|k| if sheet.iter().any(|m| m.kind == k && !m.fixed) { self.field(k, flow) } else { vec![] });
        for m in sheet.iter_mut().filter(|m| !m.fixed) { m.t = -1.0 }
        for _ in 0..sweeps { for i in 0..sheet.len() {
            if sheet[i].fixed { continue }
            let m = sheet[i];
            sheet[i].t = self.moment(flow, &fields[m.kind], &m, sheet, i, r);
        } }
    }
    /// A moment with nothing of the match in the `before` minutes ahead of it, inside a spell.
    pub fn clear(&self, flow: &Flow, m: &Mark, sheet: &[Mark], before: f64, spell: (f64, f64), r: &mut Rng) -> Option<f64> {
        let mut w = self.field(m.kind, flow);
        for (c, x) in w.iter_mut().enumerate() {
            let t = (c as f64 + 0.5) / PER as f64;
            let free = t - before > spell.0 && t < spell.1 && flow.since(t - before).zip(flow.since(t)).is_some_and(|(a, b)| a.0 > 20.0 && (b.0 - a.0 - before * 60.0).abs() < 1.0);
            if !free || sheet.iter().any(|o| o.t > t - before - 0.1 && o.t < t + 0.1) { *x = 0.0 }
        }
        if w.iter().sum::<f64>() <= 0.0 { return None }
        Some(self.within(flow, r.pick(&w), r))
    }
    /// Moves goals out of the quiet moments without changing their order, their side or their half.
    pub fn goals(&self, raw: &[(f64, usize)], r: &mut Rng) -> (Vec<(f64, usize)>, Flow) {
        let mut raw = raw.to_vec();
        raw.sort_by(|a, b| a.0.total_cmp(&b.0));
        let mut out: Vec<(f64, usize)> = vec![];
        let mut flow = Flow::default();
        for h in 0..2 {
            let (start, end) = (45.0 * h as f64, 45.0 * (h + 1) as f64 - 0.02);
            let mine: Vec<(f64, usize)> = raw.iter().filter(|g| (g.0 >= start) && g.0 < start + 45.0).copied().collect();
            let waits: Vec<f64> = mine.iter().map(|_| self.wait(r)).collect();
            let (mut t, mut before, mut wait, mut which) = (start, start, 0.0, 0);
            let mut times = vec![];
            for (g, w) in mine.iter().zip(&waits) {
                // Equal shares of a flat clock and of the learned one: the later of two stays later.
                let span = wait + EDGES[BINS] / 60.0;
                let gap = g.0 - before;
                let new = if gap >= span { g.0.max(t) } else {
                    let n = 400;
                    let y: Vec<f64> = (0..n).map(|i| { let u = (i as f64 + 0.5) / n as f64 * span - wait; if u < 0.0 { 0.0 } else { self.goal[which].value(u * 60.0) } }).collect();
                    let (all, mut sum, mut at) = (y.iter().sum::<f64>(), 0.0, span);
                    for (i, x) in y.iter().enumerate() {
                        if sum + x >= all * gap / span { at = (i as f64 + ((all * gap / span - sum) / x.max(1e-12)).clamp(0.0, 1.0)) / n as f64 * span; break }
                        sum += x;
                    }
                    t + at
                };
                times.push(new);
                (t, before, wait, which) = (new, g.0, *w, 1);
            }
            // Late goals too close to the whistle push the earlier ones back.
            let mut last = end;
            for i in (0..times.len()).rev() {
                times[i] = times[i].min(last);
                last = times[i] - if i > 0 { waits[i - 1] + 0.15 } else { 0.0 };
            }
            for ((x, g), w) in times.iter().zip(&mine).zip(&waits) {
                let x = x.max(start + 0.1);
                out.push((x, g.1));
                flow.goals.push((x, (x + w).min(start + 45.0)));
            }
        }
        (out, flow)
    }
    /// Minutes from a goal to the kick-off.
    pub fn wait(&self, r: &mut Rng) -> f64 { self.waits[r.below(self.waits.len())].clamp(0.5, 1.6) }
    /// A card in the minute the match engine gave it, unless play was stopped then.
    pub fn card(&self, flow: &Flow, minute: f64, r: &mut Rng) -> f64 {
        let t = minute.floor() + 0.98 * r.f();
        flow.goals.iter().find(|g| g.0 <= t && t < g.1).map_or(t, |g| (g.1 + 0.25 * r.f()).min(if t < 45.0 { 44.99 } else { 89.99 }))
    }
}
fn every() -> impl Iterator<Item = (usize, usize, usize, usize)> {
    (0..4).flat_map(|a| (0..4).flat_map(move |b| (0..2).flat_map(move |s| (0..NEAR).map(move |l| (a, b, s, l)))))
}

/// Goals by minute after the start of a half, against the usual pace; inside the first minute they
/// follow shots. After a goal they follow shots too, and stoppage time is left alone.
fn scored(sides: &[&crate::subs::Side], shots: &[Curve; 3]) -> [Curve; 2] {
    let mut n = [[0.0; 45]; 2];
    for s in sides { for g in &s.goals { if g.1 { n[(g.0 > 45) as usize][(g.0 as usize - 1) % 45] += 1.0 } } }
    let usual: f64 = n.iter().map(|h| h[10..40].iter().sum::<f64>() / 30.0).sum();
    let minute = |m: usize| (n[0][m] + n[1][m]) / usual;
    let first = shots[0].at[..4].iter().sum::<f64>() / 4.0;
    let y: Vec<f64> = (0..BINS).map(|b| if b < 4 { shots[0].at[b] * minute(0) / first } else {
        let (lo, hi) = ((EDGES[b] / 60.0) as usize, (EDGES[b + 1] / 60.0).ceil() as usize);
        (lo..hi).map(minute).sum::<f64>() / (hi - lo) as f64
    }).collect();
    let y = rising(&y, &EDGES.windows(2).map(|w| w[1] - w[0]).collect::<Vec<_>>());
    [Curve { at: std::array::from_fn(|b| y[b].min(1.0)), from: shots[0].from }, shots[1].clone()]
}

/// Loss per match of the minutes of goals: the 15-minute clock of the match engine, and that clock
/// with the quiet moments, holding the total of each stretch.
fn goal_minutes(sides: &[crate::subs::Side], t: &Tempo) -> Vec<(u32, Vec<f64>)> {
    let ends = [15, 30, 44, 45, 60, 75, 89, 90];
    let band = |m: usize| ends.iter().position(|e| m < *e).unwrap();
    let old: Vec<&crate::subs::Side> = sides.iter().filter(|s| s.season < 2022).collect();
    let mut n = [0.0; 8];
    for s in &old { for g in s.goals.iter().filter(|g| g.1) { n[band(g.0 as usize - 1)] += 1.0 } }
    let flat: Vec<f64> = (0..90).map(|m| { let b = band(m); n[b] / (ends[b] - if b > 0 { ends[b - 1] } else { 0 }) as f64 / (old.len() / 2) as f64 }).collect();
    let mean = |c: &Curve, from: f64, to: f64| (0..20).map(|i| { let u = from + (to - from) * (i as f64 + 0.5) / 20.0; if u < 0.0 { 0.0 } else { c.value(u * 60.0) } }).sum::<f64>() / 20.0;
    let raw: Vec<f64> = (0..90).map(|m| flat[m] * mean(&t.goal[0], (m % 45) as f64, (m % 45) as f64 + 1.0)).collect();
    let open: Vec<f64> = (0..90).map(|m| { let of = |v: &[f64]| (0..90).filter(|x| band(*x) == band(m)).map(|x| v[x]).sum::<f64>(); raw[m] * of(&flat) / of(&raw) }).collect();
    let wait = t.waits[t.waits.len() / 2];
    // A goal somewhere in its minute: `k` minutes later, averaged over where.
    let later: Vec<f64> = (0..12).map(|k| if k == 0 { 0.0 } else { (0..10).map(|i| mean(&t.goal[1], k as f64 - (i as f64 + 0.5) / 10.0 - wait, k as f64 + 1.0 - (i as f64 + 0.5) / 10.0 - wait)).sum::<f64>() / 10.0 }).collect();
    sides.iter().enumerate().filter(|(_, s)| s.home && s.season >= 2022).map(|(i, s)| {
        let mut v: Vec<usize> = s.goals.iter().map(|g| g.0 as usize - 1).collect();
        v.sort();
        let mut loss = vec![0.0; 3];
        for m in 0..90 {
            let y = v.iter().filter(|g| **g == m).count() as f64;
            let last = v.iter().rev().find(|g| **g < m && (**g < 45) == (m < 45)).map(|g| m - g);
            let factor = last.map_or(1.0, |k| later.get(k).copied().unwrap_or(1.0));
            // Two goals in one stoppage time are common; a stopped minute keeps a small chance.
            for (l, x) in loss.iter_mut().zip([flat[m], open[m], open[m] * if m == 44 || m == 89 { 1.0 } else { factor.max(0.02) }]) { *l += x - y * x.ln() }
        }
        (i as u32, loss)
    }).collect()
}

/// Bookings by minute, smoothed over three minutes; stoppage time stays in minutes 45 and 90.
fn booked(from: u16, to: u16, sides: &[crate::subs::Side]) -> Vec<f64> {
    let mut n = vec![0.5; 90];
    for s in sides.iter().filter(|s| s.land == 0 && (from..=to).contains(&s.season)) { for y in &s.yellows { n[y.0 as usize - 1] += 1.0 } }
    (0..90).map(|t| if t == 44 || t == 89 { n[t] } else {
        let v: Vec<f64> = (t.saturating_sub(1)..=t + 1).filter(|x| *x != 44 && *x != 89 && (*x < 45) == (t < 45)).map(|x| n[x]).collect();
        v.iter().sum::<f64>() / v.len() as f64
    }).collect()
}

/// Candidate 131: how many past seasons should the minutes of bookings come from?
pub fn bookings() {
    let sides = crate::subs::load(2012);
    const SPAN: [u16; 4] = [2, 3, 5, 99];
    let loss = |y: u16, k: u16| -> Vec<(u32, f64)> {
        let c = booked(y.saturating_sub(k).max(2012), y - 1, &sides);
        let sum: f64 = c.iter().sum();
        sides.iter().filter(|s| s.land == 0 && s.season == y).flat_map(|s| s.yellows.iter().map(|m| (s.date as u32 / 7, -(c[m.0 as usize - 1] / sum).ln())).collect::<Vec<_>>()).collect()
    };
    let mut rows = vec![];
    for y in 2018..=2024u16 {
        let best = SPAN.into_iter().min_by(|a, b| { let t = |k: u16| (2015..y).flat_map(|z| loss(z, k)).map(|x| x.1).sum::<f64>(); t(*a).total_cmp(&t(*b)) }).unwrap();
        println!("   {y}: seasons used {best}");
        rows.extend(loss(y, best).into_iter().zip(loss(y, 99)).map(|(a, b)| (a.0, a.1 - b.1)));
    }
    let n = rows.len();
    let (d, se) = crate::lab::grouped(rows.into_iter());
    println!("candidate 131, {n} bookings: change in loss {d:+.5} [{:+.5}, {:+.5}], p {:.1e}", d - 1.96 * se, d + 1.96 * se, crate::lab::p_value(d / se));
    for k in SPAN { let c = booked(2025 - k.min(13), 2024, &sides); println!("   last {k} seasons: after minute 75 {:.3}", c[75..].iter().sum::<f64>() / c.iter().sum::<f64>()) }
}
/// Share of missed shots in each quarter of an hour of a match, from the shot file: Premier League seasons
/// `from` to `to`. The file calls added time of the first half minutes 45 to 49, as it does the start of the
/// second; what those minutes hold beyond a usual start of a half is given back to the first.
pub fn misses(from: u16, to: u16) -> [f64; 6] {
    let t = crate::data::Table::read_if("shots-1421/shots_dataset_cleaned.csv", |c, r| &r[c["lega"]] == "Premier League" && &r[c["result"]] == "0");
    let mut seen = std::collections::HashSet::new();
    let mut n = [0.0f64; 130];
    for r in t.rows.iter().filter(|r| (from as f64..=to as f64).contains(&t.n(r, "season").unwrap())) {
        // The file repeats a shot for every profile of the man.
        if seen.insert(t.s(r, "id").to_string()) { n[(t.n(r, "minute").unwrap() as usize).min(129)] += 1.0 }
    }
    let usual = |a: usize, b: usize| n[a..b].iter().sum::<f64>() / (b - a) as f64;
    let added = (n[45..50].iter().sum::<f64>() - n[0..5].iter().sum::<f64>() * usual(50, 90) / usual(5, 45)).max(0.0);
    let mut q: [f64; 6] = std::array::from_fn(|k| n[15 * k..if k == 5 { 130 } else { 15 * (k + 1) }].iter().sum());
    q[2] += added;
    q[3] -= added;
    let all: f64 = q.iter().sum();
    q.map(|x| x / all)
}
/// The released clock: both recorded seasons, bookings of the Premier League to 2024/25.
pub fn released(wyscout: &[Game], statsbomb: &[Game]) -> Tempo {
    let (sb, wy) = rayon::join(|| records(statsbomb, 1), || records(wyscout, 0));
    let v: Vec<&Record> = sb.iter().chain(&wy).collect();
    let mut t = Tempo::learn(&v, How::Halves).space(&v, 6);
    let sides = crate::subs::load(2012);
    t.cards = booked(2012, 2024, &sides);
    t.goal = scored(&sides.iter().filter(|s| s.season <= 2024).collect::<Vec<_>>(), &t.curves[SHOT]);
    if !crate::release::as_v2() { t = t.quarters(&v, misses(2014, 2021)) }
    t
}

/// Learned on 2015/16, judged on 2017/18.
pub fn audit() {
    let (sb, wy) = rayon::join(|| records(&crate::events::statsbomb(), 1), || records(&crate::events::wyscout(), 0));
    let train: Vec<&Record> = sb.iter().collect();
    let waits = |v: &[Record]| { let mut w: Vec<f64> = v.iter().flat_map(|r| &r.flow.goals).filter(|g| g.1 != 45.0 && g.1 != 90.0).map(|g| (g.1 - g.0) * 60.0).collect(); w.sort_by(f64::total_cmp); w };
    for (n, v) in [("2015/16", &sb), ("2017/18", &wy)] {
        let w = waits(v);
        println!("goal to kick-off, seconds, {n}: {} goals, 1% {:.0}, 10% {:.0}, middle {:.0}, 90% {:.0}", w.len(), w[w.len() / 100], w[w.len() / 10], w[w.len() / 2], w[w.len() * 9 / 10]);
        let all: usize = v.iter().map(|r| r.marks.len()).sum();
        let stopped: usize = v.iter().map(|r| r.marks.iter().filter(|m| r.flow.since(m.t).is_none()).count()).sum();
        println!("   events {all}, recorded between a goal and the kick-off {stopped}");
    }
    let t = [How::Flat, How::Shared, How::Split, How::Halves].map(|h| Tempo::learn(&train, h));
    for k in 0..KINDS {
        for (w, name) in ["start of half one", "after a goal", "start of half two"].iter().enumerate() {
            println!("   {:<20} {name:<16} from {:>4.0} s, share of usual {}", NAMES[k], t[3].curves[k][w].from, t[3].curves[k][w].at.map(|x| format!("{x:.2}")).join(" "));
        }
        // One in five hundred from a flat clock, so an event in a stopped moment costs much and not everything.
        let rows: Vec<(u32, Vec<f64>)> = wy.iter().enumerate().flat_map(|(i, r)| {
            let f: Vec<Vec<f64>> = t.iter().map(|t| { let f = t.field(k, &r.flow); let s: f64 = f.iter().sum(); f.iter().map(|x| 0.998 * x / s * CELLS as f64 + 0.002).collect() }).collect();
            r.marks.iter().filter(|m| m.kind == k).map(|m| (i as u32, f.iter().map(|f| -f[((m.t * PER as f64) as usize).min(CELLS - 1)].ln()).collect())).collect::<Vec<_>>()
        }).collect();
        crate::offside::show(NAMES[k], &["flat clock, as before", "one curve for every kick-off", "own curve after a goal", "own curve for each half too"], &rows);
        crate::offside::show(NAMES[k], &["own curve after a goal", "own curve for each half too"], &rows.iter().map(|(i, v)| (*i, v[2..].to_vec())).collect::<Vec<_>>());
    }
    let sides = crate::subs::load(2012);
    let mut late = t[2].clone();
    late.goal = scored(&sides.iter().filter(|s| s.season < 2022).collect::<Vec<_>>(), &t[2].curves[SHOT]);
    println!("   goal: start of a half {}, after a goal {}", late.goal[0].at.map(|x| format!("{x:.2}")).join(" "), late.goal[1].at.map(|x| format!("{x:.2}")).join(" "));
    let goals = goal_minutes(&sides.iter().filter(|s| s.season <= 2024).map(|s| crate::subs::Side { land: s.land, season: s.season, date: s.date, club: s.club, other: s.other, home: s.home, changes: vec![], goals: s.goals.clone(), reds: vec![], yellows: vec![] }).collect::<Vec<_>>(), &late);
    crate::offside::show("goals, matches from 2022/23 on, five leagues", &["clock of the match engine", "quiet start of each half", "quiet also after a goal"], &goals);
    let goals: Vec<(u32, Vec<f64>)> = wy.iter().enumerate().flat_map(|(i, r)| r.flow.goals.iter().enumerate().map(|(j, g)| {
        // Judged knowing only the goals before it.
        let f = Flow { goals: r.flow.goals[..j].to_vec(), shut: vec![] };
        let end = if g.0 < 45.0 { 45.0 } else { 90.0 };
        let loss = |t: &Tempo| { let c = t.field(SHOT, &f); let a = ((r.flow.goals[..j].last().map_or(0.0, |x| x.0).max(end - 45.0)) * PER as f64) as usize; let b = (end * PER as f64) as usize; let s: f64 = c[a..b].iter().sum::<f64>().max(1e-9); -(0.998 * c[((g.0 * PER as f64) as usize).min(b - 1)] / s * (b - a) as f64 + 0.002).ln() };
        (i as u32, t.iter().map(loss).collect())
    }).collect::<Vec<_>>()).collect();
    crate::offside::show("goal, on the clock of shots", &["flat clock, as before", "one curve for every kick-off", "own curve after a goal"], &goals);
    let (old, new) = ((0..90).map(|m| ((m as f64 + 1.0 - 3.0).max(0.0) / 87.0).min(1.0).powi(2) - ((m as f64 - 3.0).max(0.0) / 87.0).powi(2)).map(|x| x.max(1e-4)).collect::<Vec<f64>>(), booked(2012, 2023, &sides));
    let rows: Vec<(u32, Vec<f64>)> = sides.iter().enumerate().filter(|(_, s)| s.land == 0 && s.season == 2024).flat_map(|(i, s)| s.yellows.iter().map(move |y| (i as u32 / 2, y.0 as usize - 1))).map(|(i, m)| (i, [&old, &new].iter().map(|v| -(v[m] / v.iter().sum::<f64>()).ln()).collect())).collect();
    crate::offside::show("booking, minute, Premier League 2024/25", &["rising from minute 3, as before", "recorded minutes 2012/13 to 2023/24"], &rows);

    let spaced = t[3].clone().space(&train, 6);
    println!("spacing, times as often as by chance, lags {:?}", LAGS);
    for (a, b, s) in (0..4).flat_map(|a| (0..4).flat_map(move |b| (0..2).map(move |s| (a, b, s)))) {
        let n = ["shot", "dead ball", "offside", "foul"];
        println!("   {:>9} then {:<9} {:<8} {}", n[a], n[b], ["other", "same"][s], spaced.near[a][b][s].map(|x| format!("{x:.2}")).join(" "));
    }
    // Held-out matches, their own counts and goals, times drawn anew.
    let draw = |t: &Tempo| -> Vec<Vec<Mark>> { wy.par_iter().enumerate().flat_map_iter(|(i, r)| (0..5).map(move |c| (i, r, c))).map(|(i, r, c)| { let mut m = r.marks.clone(); t.place(&r.flow, &mut m, 3, &mut Rng::new(i as u64 * 10 + c)); m }).collect() };
    let real: Vec<Vec<Mark>> = wy.iter().map(|r| r.marks.clone()).collect();
    let own = |t: &Tempo| -> Vec<Vec<Mark>> { sb.par_iter().enumerate().flat_map_iter(|(i, r)| (0..5).map(move |c| (i, r, c))).map(|(i, r, c)| { let mut m = r.marks.clone(); t.place(&r.flow, &mut m, 3, &mut Rng::new(i as u64 * 10 + c)); m }).collect() };
    println!("recorded 2015/16, learned from\n   {}\n   drawn\n   {}", gaps(&sb.iter().map(|r| r.marks.clone()).collect::<Vec<_>>()), gaps(&own(&spaced)));
    for (name, v) in [("recorded 2017/18", real), ("flat clock, as before", draw(&t[0])), ("learned clock", draw(&t[3])), ("learned clock and spacing", draw(&spaced))] {
        println!("{name}\n   {}", gaps(&v));
    }
}
/// Shortest gaps between shots and dead balls, and when the first of each comes.
fn gaps(v: &[Vec<Mark>]) -> String {
    let (mut other, mut same) = (vec![], vec![]);
    let mut first = [vec![], vec![]];
    for m in v {
        let mut m: Vec<&Mark> = m.iter().filter(|m| m.kind <= DIRECT).collect();
        m.sort_by(|a, b| a.t.total_cmp(&b.t));
        for w in m.windows(2) { if (w[0].t < 45.0) == (w[1].t < 45.0) { if w[0].side == w[1].side { &mut same } else { &mut other }.push((w[1].t - w[0].t) * 60.0) } }
        for (f, k) in first.iter_mut().zip([SHOT, CORNER]) { if let Some(x) = m.iter().find(|x| x.kind == k) { f.push(x.t) } }
    }
    for f in &mut first { f.sort_by(f64::total_cmp) }
    let q = |f: &[f64]| [0.01, 0.1, 0.5].map(|p| format!("{:.2}", f[(f.len() as f64 * p) as usize])).join(" ");
    let under = |v: &[f64]| [2.0, 5.0, 10.0, 15.0, 20.0, 30.0, 60.0].map(|c| format!("{:.4}", v.iter().filter(|x| **x < c).count() as f64 / v.len() as f64)).join(" ");
    format!("other side within 2 5 10 15 20 30 60 s: {}\n   same side: {}\n   first shot 1% 10% 50%: {}, first corner: {}", under(&other), under(&same), q(&first[0]), q(&first[1]))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn small() -> Tempo {
        let mut t = Tempo::flat();
        for k in [SHOT, CORNER, CROSS] { t.curves[k] = std::array::from_fn(|_| Curve { at: [0.0, 0.0, 0.3, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0, 1.0, 1.0], from: 30.0 }) }
        t.near[0][0][0][..5].copy_from_slice(&[1e-4, 1e-4, 1e-4, 0.2, 0.5]);
        t.lean = t.curves.clone();
        t.waits = vec![0.6, 0.9, 1.2];
        t
    }
    #[test]
    fn nothing_happens_before_play_reaches_a_goal() {
        let t = small();
        let mut r = Rng::new(3);
        for _ in 0..300 {
            let raw: Vec<(f64, usize)> = (0..r.below(7)).map(|_| (90.0 * r.f(), r.below(2))).collect();
            let (goals, flow) = t.goals(&raw, &mut r);
            let mut sorted = raw.clone();
            sorted.sort_by(|a, b| a.0.total_cmp(&b.0));
            // Same goals, same order, same half; only the clock differs.
            assert_eq!(goals.iter().map(|g| (g.1, g.0 < 45.0)).collect::<Vec<_>>(), sorted.iter().map(|g| (g.1, g.0 < 45.0)).collect::<Vec<_>>());
            for w in flow.goals.windows(2) { assert!(w[1].0 >= w[0].1 || (w[0].0 < 45.0) != (w[1].0 < 45.0), "{w:?}") }
            let mut m: Vec<Mark> = (0..40).map(|i| Mark { t: 0.0, side: i % 2, kind: [SHOT, CORNER, CROSS, CARD][i / 2 % 4], fixed: false }).collect();
            t.place(&flow, &mut m, 2, &mut r);
            for x in &m {
                let (u, _) = flow.since(x.t).expect("play is stopped");
                assert!(x.kind == CARD || u >= 26.0, "{x:?} after {u} seconds");
            }
            assert_eq!(m.len(), 40);
        }
    }
    /// The quarters misses fall in hardly move from the older seasons to the newer ones, so all eight count.
    #[test]
    fn quarters_of_missed_shots_hold_from_year_to_year() {
        let (old, new) = (misses(2014, 2018), misses(2019, 2021));
        println!("misses by quarter of an hour, 2014/15 to 2018/19 {old:.4?}, 2019/20 to 2021/22 {new:.4?}");
        assert!((old.iter().sum::<f64>() - 1.0).abs() < 1e-9);
        for k in 0..6 { assert!((old[k] - new[k]).abs() < 0.012, "{k}: {old:?} {new:?}") }
    }
    /// Recorded matches laid out again with the released clock have their misses where the shot file has them.
    #[test]
    fn misses_are_laid_out_by_the_real_quarters() {
        let (wy, sb) = rayon::join(crate::events::wyscout, crate::events::statsbomb);
        let t = released(&wy, &sb);
        let (a, b) = (records(&sb, 1), records(&wy, 0));
        let v: Vec<&Record> = a.iter().chain(&b).collect();
        let (got, want) = (t.laid(&v, 77), misses(2014, 2021));
        println!("laid out {got:.4?}, shot file {want:.4?}, factors {:.3?}", t.late);
        for k in 0..6 { assert!((got[k] - want[k]).abs() < 0.005, "{k}") }
    }
    /// The exported matches: nothing near a goal straight after a kick-off, nothing between a goal
    /// and the restart, no two attacks at once, and first events as late as in recorded matches.
    #[test]
    fn exported_matches_open_like_real_ones() {
        let file = std::env::var("TIMELINES").unwrap_or("../data/forecast/v3.1/timelines.json".into());
        let Ok(text) = std::fs::read(&file) else { return };
        let all: serde_json::Value = serde_json::from_slice(&text).unwrap();
        let (mut early, mut stopped, mut loose, mut close, mut turns) = (0, 0, 0, 0, 0);
        let mut first = [vec![], vec![]];
        for m in all.as_array().unwrap() {
            let e: Vec<(f64, &str, &str, &str)> = m["events"].as_array().unwrap().iter().map(|e| (e["t"].as_f64().unwrap(), e["type"].as_str().unwrap(), e["side"].as_str().unwrap(), e["origin"].as_str().unwrap_or(""))).collect();
            let goals: Vec<f64> = e.iter().filter(|x| x.1 == "goal").map(|x| x.0).collect();
            for (i, x) in e.iter().enumerate() {
                let half = if x.0 < 45.0 { 0.0 } else { 45.0 };
                let swung = x.1 == "corner" || x.1 == "free kick" && e[i + 1..].iter().take(6).any(|y| y.2 == x.2 && y.3 == "free kick cross" && y.0 - x.0 < 0.1);
                if swung && (x.0 - half < 0.4 || goals.iter().any(|g| *g >= half && x.0 > *g && x.0 - g < 0.9)) { early += 1 }
                if !matches!(x.1, "var" | "save" | "red") && goals.iter().any(|g| x.0 > *g && x.0 - g < 0.5 && *g >= half) { stopped += 1 }
                if x.3 == "corner" && !e[..i].iter().any(|y| y.1 == "corner" && y.2 == x.2 && x.0 - y.0 < 0.2) { loose += 1 }
            }
            let a: Vec<_> = e.iter().filter(|x| matches!(x.1, "shot" | "goal" | "corner")).collect();
            for w in a.windows(2) { if w[0].2 != w[1].2 { turns += 1; close += (w[1].0 - w[0].0 < 5.0 / 60.0) as usize } }
            for (f, k) in first.iter_mut().zip(["shot", "corner"]) { f.push(a.iter().find(|x| x.1 == k || k == "shot" && x.1 == "goal").map_or(90.0, |x| x.0)) }
        }
        for f in &mut first { f.sort_by(f64::total_cmp) }
        let middle = [0, 1].map(|k| first[k][first[k].len() / 2]);
        let said = format!("too early {early}, while stopped {stopped}, shot without its corner {loose}, other side within five seconds {close} of {turns}, first shot {:.2} and corner {:.2} min in the middle match", middle[0], middle[1]);
        println!("{said}");
        let mut drawn = [0.0f64; 6];
        for m in all.as_array().unwrap() { for e in m["events"].as_array().unwrap().iter().filter(|e| e["type"] == "shot") { drawn[((e["t"].as_f64().unwrap() / 15.0) as usize).min(5)] += 1.0 } }
        let (n, real) = (drawn.iter().sum::<f64>(), misses(2014, 2021));
        println!("misses by quarter of an hour: drawn {:.3?}, real {real:.3?}", drawn.map(|x| x / n));
        for k in 0..6 { assert!((drawn[k] / n - real[k]).abs() < 0.01, "quarter {k}: {:.4} against {:.4}", drawn[k] / n, real[k]) }
        assert!(early == 0 && stopped == 0 && loose == 0 && (close as f64) < 0.003 * turns as f64, "{said}");
        // Middle match of 2015/16 and 2017/18: first shot 3.85 and 4.93, first corner 7.58 and 8.02.
        assert!((3.0..5.5).contains(&middle[0]) && (6.0..9.5).contains(&middle[1]), "{said}");
    }
}
