// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! The match, minute by minute. Scoring rates react to the score, the clock and
//! red cards, with every reaction measured on real goal and card times. The
//! starting rates come from the match forecast, and are solved so that the
//! average goals over the whole match stay what that forecast said.
use crate::backtest::{Said, Slate};
use crate::data::{Dataset, PL, Table};
use crate::score::{Grid, N};
use crate::util::{Rng, day};
use crate::util::HashMap;

pub const MINUTES: usize = 90;
/// Goals of one side by minute band; stoppage time sits in minutes 45 and 90.
const BANDS: usize = 8;
fn band(t: usize) -> usize {
    match t { 0..15 => 0, 15..30 => 1, 30..44 => 2, 44 => 3, 45..60 => 4, 60..75 => 5, 75..89 => 6, _ => 7 }
}
/// Goal difference from the acting side's view, -2 or worse to +2 or better.
fn state(diff: i32) -> usize {
    (diff.clamp(-2, 2) + 2) as usize
}

#[derive(Clone, Debug)]
pub struct Reactions {
    pub clock: [f64; BANDS],
    pub score: [f64; 5],
    /// Factor when a man down, and when the opponent is a man down.
    pub men: [f64; 2],
    pub red_clock: [f64; BANDS],
    pub red_score: [f64; 5],
    /// Red cards per side and minute.
    pub red_rate: f64,
    /// Goals in the first minutes of a half against the rest of the same band.
    pub quiet: [f64; MINUTES],
}

/// Share of the usual pace in the first five minutes of each half; every band keeps its total.
pub fn quiet(goals: impl Iterator<Item = u8>) -> [f64; MINUTES] {
    let mut n = [0.0; MINUTES];
    goals.for_each(|m| n[m as usize - 1] += 1.0);
    let mut out = [1.0; MINUTES];
    for h in [0, 45] {
        let rest = n[h + 5..h + 15].iter().sum::<f64>() / 10.0;
        for t in h..h + 5 { out[t] = n[t] / rest.max(1.0) }
        let mean = out[h..h + 15].iter().sum::<f64>() / 15.0;
        out[h..h + 15].iter_mut().for_each(|x| *x /= mean);
    }
    out
}

pub struct Moments {
    /// (minute 0..89, away side) in order.
    pub goals: Vec<(u8, u8)>,
    pub reds: Vec<(u8, u8)>,
}
impl Moments {
    /// The goals listed add up to the score.
    pub fn whole(&self, score: (u8, u8)) -> bool {
        let count = |side| self.goals.iter().filter(|g| g.1 == side).count();
        (count(0), count(1)) == (score.0 as usize, score.1 as usize)
    }
}

/// Goal and red-card minutes, by (season, home, away).
pub fn moments(d: &Dataset) -> HashMap<(u16, u16, u16), Moments> {
    let mut date: HashMap<(i32, u16), (u16, u16, u16)> = HashMap::default();
    let mut out: HashMap<(u16, u16, u16), Moments> = HashMap::default();
    // The Championship has goal and card times this season only.
    for m in d.judge_rows().iter().filter(|m| m.f.comp == PL || m.f.season == 2026) {
        let k = (m.f.season, m.f.home, m.f.away);
        date.insert((m.f.date, m.f.home), k);
        out.insert(k, Moments { goals: vec![], reds: vec![] });
    }
    for (file, red) in [("nightly/goals.csv", false), ("nightly/cards.csv", true)] {
        let t = Table::read(file);
        for r in &t.rows {
            if red && t.s(r, "card") == "yellow" {
                continue;
            }
            let (Some(c), Some(o)) = (d.clubs.get(t.s(r, "club")), d.clubs.get(t.s(r, "opponent"))) else { continue };
            let away = t.s(r, "venue") == "away";
            let Some(k) = date.get(&(day(t.s(r, "date_uk")).unwrap(), if away { o } else { c })) else { continue };
            // Stoppage time belongs to the last minute of its half.
            let end = if t.s(r, "half") == "1" { 45 } else { 90 };
            let minute = (t.n(r, "minute").unwrap_or(45.0) as usize).clamp(end - 44, end) - 1;
            let e = out.get_mut(k).unwrap();
            if red { &mut e.reds } else { &mut e.goals }.push((minute as u8, away as u8));
        }
    }
    for m in out.values_mut() {
        m.goals.sort();
        m.reds.sort();
    }
    out
}

impl Reactions {
    /// Repeated proportional fitting: each factor becomes seen over expected until nothing moves.
    pub fn learn(s: &[Slate], said: &[Said], m: &HashMap<(u16, u16, u16), Moments>, seasons: impl Fn(u16) -> bool) -> Reactions {
        let mut cells: HashMap<(usize, usize, i8, bool), [f64; 3]> = HashMap::default();
        for (x, y) in s.iter().zip(said).filter(|(x, _)| x.f.comp == PL && seasons(x.f.season)) {
            let Some(k) = m.get(&(x.f.season, x.f.home, x.f.away)) else { continue };
            // Skip the few matches whose goal list does not add up to the score.
            let count = |side| k.goals.iter().filter(|g| g.1 == side).count();
            if (count(0), count(1)) != (x.score.0 as usize, x.score.1 as usize) {
                continue;
            }
            for t in 0..MINUTES {
                let before = |v: &Vec<(u8, u8)>, side: u8| v.iter().filter(|g| (g.0 as usize) < t && g.1 == side).count() as i32;
                let (g, r) = ([before(&k.goals, 0), before(&k.goals, 1)], [before(&k.reds, 0), before(&k.reds, 1)]);
                for side in 0..2 {
                    let men = (r[1 - side] - r[side]).clamp(-1, 1) as i8;
                    let c = cells.entry((band(t), state(g[side] - g[1 - side]), men, false)).or_default();
                    c[0] += y.rates[side].exp() / MINUTES as f64;
                    c[1] += k.goals.iter().filter(|q| q.0 as usize == t && q.1 as usize == side).count() as f64;
                    c[2] += k.reds.iter().filter(|q| q.0 as usize == t && q.1 as usize == side).count() as f64;
                }
            }
        }
        let mut r = Reactions { clock: [1.0; BANDS], score: [1.0; 5], men: [1.0; 2], red_clock: [1.0; BANDS], red_score: [1.0; 5], red_rate: 1.0, quiet: [1.0; MINUTES] };
        let minutes_in = |b: usize| (0..MINUTES).filter(|t| band(*t) == b).count() as f64;
        let exposure: f64 = cells.values().map(|c| c[0]).sum();
        let sides_minutes: f64 = s.iter().filter(|x| x.f.comp == PL && seasons(x.f.season)).count() as f64 * 2.0 * MINUTES as f64;
        let _ = (minutes_in, exposure);
        r.red_rate = cells.values().map(|c| c[2]).sum::<f64>() / sides_minutes;
        for _ in 0..60 {
            let ratio = |pick: &dyn Fn(&(usize, usize, i8, bool)) -> bool, red: bool, r: &Reactions| {
                let (mut seen, mut want) = (0.0, 0.0);
                for (k, c) in cells.iter().filter(|(k, _)| pick(k)) {
                    if red {
                        // Exposure for cards is time, taken as proportional to expected goals over the average rate.
                        want += c[0] / (exposure / sides_minutes) * r.red_rate * r.red_clock[k.0] * r.red_score[k.1];
                        seen += c[2];
                    } else {
                        want += c[0] * r.clock[k.0] * r.score[k.1] * match k.2 { -1 => r.men[0], 1 => r.men[1], _ => 1.0 };
                        seen += c[1];
                    }
                }
                (seen + 1.0) / (want + 1.0)
            };
            for b in 0..BANDS {
                r.clock[b] *= ratio(&|k| k.0 == b, false, &r);
                r.red_clock[b] *= ratio(&|k| k.0 == b, true, &r);
            }
            for g in 0..5 {
                r.score[g] *= ratio(&|k| k.1 == g, false, &r);
                r.red_score[g] *= ratio(&|k| k.1 == g, true, &r);
            }
            r.men[0] *= ratio(&|k| k.2 == -1, false, &r);
            r.men[1] *= ratio(&|k| k.2 == 1, false, &r);
        }
        r
    }
    /// Average multiplier each side played under, given the goals and red cards as they fell.
    pub fn worth(&self, k: &Moments) -> [f64; 2] {
        let mut out = [0.0; 2];
        let before = |v: &Vec<(u8, u8)>, t: usize, side: u8| v.iter().filter(|g| (g.0 as usize) < t && g.1 == side).count() as i32;
        let clock: f64 = (0..MINUTES).map(|t| self.clock[band(t)]).sum();
        for t in 0..MINUTES {
            let (g, r) = ([before(&k.goals, t, 0), before(&k.goals, t, 1)], [before(&k.reds, t, 0), before(&k.reds, t, 1)]);
            for s in 0..2 {
                let men = r[1 - s] - r[s];
                let m = match men.signum() { -1 => self.men[0].powi(-men), 1 => self.men[1].powi(men), _ => 1.0 };
                out[s] += self.clock[band(t)] * self.score[state(g[s] - g[1 - s])] * m / clock;
            }
        }
        out
    }
    /// Expected goal difference lost over a full match by playing a man down.
    pub fn red_cost(&self) -> f64 {
        1.4 * (self.men[1] - self.men[0])
    }
}

#[derive(Clone, Debug)]
pub struct Match<'a> {
    pub r: &'a Reactions,
    /// Base goals per minute of each side.
    base: [f64; 2],
}

/// Everything that decides the next minute.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Now {
    pub goals: [u8; 2],
    pub reds: [u8; 2],
}

impl<'a> Match<'a> {
    pub fn new(r: &'a Reactions, expected: [f64; 2]) -> Match<'a> {
        let mut m = Match { r, base: expected.map(|l| l / MINUTES as f64) };
        for _ in 0..4 {
            let got = m.grid().means();
            for s in 0..2 {
                m.base[s] *= expected[s] / got[s];
            }
        }
        m
    }
    /// Chances in minute `t` that home scores, away scores, home or away has a man sent off.
    #[inline]
    pub fn minute(&self, t: usize, n: &Now) -> [f64; 4] {
        let b = band(t);
        let d = n.goals[0] as i32 - n.goals[1] as i32;
        let men = n.reds[1] as i32 - n.reds[0] as i32;
        let f = |k: i32| match k.signum() { -1 => self.r.men[0].powi(-k), 1 => self.r.men[1].powi(k), _ => 1.0 };
        let red = |k: i32| self.r.red_rate * self.r.red_clock[b] * self.r.red_score[state(k)];
        [
            self.base[0] * self.r.quiet[t] * self.r.clock[b] * self.r.score[state(d)] * f(men),
            self.base[1] * self.r.quiet[t] * self.r.clock[b] * self.r.score[state(-d)] * f(-men),
            red(d), red(-d),
        ]
    }
    /// One minute of play for the chance of every state (home goals, away goals, home reds, away reds).
    fn step(&self, t: usize, p: &[f64]) -> Vec<f64> {
        let at = |h: usize, a: usize, x: usize, y: usize| ((h * N + a) * R + x) * R + y;
        let mut q = vec![0.0; p.len()];
        for h in 0..N.min(t + 1) {
            for a in 0..N.min(t + 1) {
                for x in 0..R {
                    for y in 0..R {
                        let v = p[at(h, a, x, y)];
                        if v < 1e-14 {
                            q[at(h, a, x, y)] += v;
                            continue;
                        }
                        let [gh, ga, rh, ra] = self.minute(t, &Now { goals: [h as u8, a as u8], reds: [x as u8, y as u8] });
                        q[at((h + 1).min(N - 1), a, x, y)] += v * gh;
                        q[at(h, (a + 1).min(N - 1), x, y)] += v * ga;
                        q[at(h, a, (x + 1).min(R - 1), y)] += v * rh;
                        q[at(h, a, x, (y + 1).min(R - 1))] += v * ra;
                        q[at(h, a, x, y)] += v * (1.0 - gh - ga - rh - ra);
                    }
                }
            }
        }
        q
    }
    fn kick_off() -> Vec<f64> {
        let mut p = vec![0.0; N * N * R * R];
        p[0] = 1.0;
        p
    }
    /// Exact distribution of the final score, by stepping every state through every minute.
    pub fn grid(&self) -> Grid {
        let p = (0..MINUTES).fold(Self::kick_off(), |p, t| self.step(t, &p));
        let mut g = [0.0; N * N];
        for (i, v) in p.iter().enumerate() {
            g[i / (R * R)] += v;
        }
        Grid(g)
    }
    /// How the match gets to its score, made to end exactly at the forecast `target`.
    pub fn anatomy(&self, target: &Grid) -> Anatomy {
        let o = self.outlook();
        let mut out = Anatomy { half: vec![], pairs: [[0.0; 3]; 3], bands: [[0.0; 6]; 2], first: [0.0; 3], red: [0.0; 2], by_minute: vec![0.0; MINUTES] };
        let mut p = Self::kick_off();
        let mut half: HashMap<(u8, u8), f64> = HashMap::default();
        let start = o.v[0][10 * 9];
        let tilt = { let t = target.outcome(); [0, 1, 2].map(|k| t[k] / start[k]) };
        for t in 0..MINUTES {
            for (i, v) in p.iter().enumerate().filter(|(_, v)| **v > 1e-14) {
                let (h, a, x, y) = (i / (R * R) / N, i / (R * R) % N, i / R % R, i % R);
                let now = Now { goals: [h as u8, a as u8], reds: [x as u8, y as u8] };
                let r = self.minute(t, &now);
                for s in 0..2 {
                    out.bands[s][t / 15] += v * r[s];
                    out.by_minute[t] += v * r[s];
                    if h + a == 0 {
                        out.first[s] += v * r[s];
                    }
                }
                if t == 45 {
                    let d = (h as i32 - a as i32 + 10) as usize;
                    for k in 0..3 {
                        let q = v * o.v[t][d * 9 + x * 3 + y][k] * tilt[k];
                        out.pairs[crate::score::result(h as u8, a as u8)][k] += q;
                        *half.entry((h as u8, a as u8)).or_default() += q;
                    }
                }
            }
            p = self.step(t, &p);
        }
        for (i, v) in p.iter().enumerate() {
            out.red[0] += if i / R % R > 0 { *v } else { 0.0 };
            out.red[1] += if i % R > 0 { *v } else { 0.0 };
        }
        let means = target.means();
        for s in 0..2 {
            let all: f64 = out.bands[s].iter().sum();
            out.bands[s].iter_mut().for_each(|b| *b *= means[s] / all);
        }
        let (none, some) = (target.at(0, 0), out.first[0] + out.first[1]);
        out.first = [out.first[0] / some * (1.0 - none), out.first[1] / some * (1.0 - none), none];
        let all: f64 = out.by_minute.iter().sum();
        out.by_minute.iter_mut().for_each(|b| *b /= all);
        out.half = half.into_iter().collect();
        out.half.sort_by(|a, b| b.1.total_cmp(&a.1).then(a.0.cmp(&b.0)));
        out
    }
    /// Home, draw, away from any minute and state on, by the same steps run backwards.
    pub fn outlook(&self) -> Outlook {
        const D: usize = 21;
        let mut v = vec![vec![[0.0; 3]; D * 9]; MINUTES + 1];
        for d in 0..D {
            for k in 0..9 {
                v[MINUTES][d * 9 + k][if d > 10 { 0 } else if d == 10 { 1 } else { 2 }] = 1.0;
            }
        }
        for t in (0..MINUTES).rev() {
            for d in 0..D {
                for k in 0..9 {
                    let (x, y) = (k / 3, k % 3);
                    let diff = d as i32 - 10;
                    let now = Now { goals: [diff.max(0) as u8, (-diff).max(0) as u8], reds: [x as u8, y as u8] };
                    let p = self.minute(t, &now);
                    let next = [((d + 1).min(D - 1), k), (d.saturating_sub(1), k), (d, (x + 1).min(2) * 3 + y), (d, x * 3 + (y + 1).min(2))];
                    let stay = 1.0 - p.iter().sum::<f64>();
                    let mut o = v[t + 1][d * 9 + k].map(|q| q * stay);
                    for (p, (e, j)) in p.iter().zip(next) {
                        for i in 0..3 {
                            o[i] += p * v[t + 1][e * 9 + j][i];
                        }
                    }
                    v[t][d * 9 + k] = o;
                }
            }
        }
        Outlook { v, tilt: [1.0; 3] }
    }
    /// One match: goals and red cards as (minute, side).
    pub fn play(&self, r: &mut Rng) -> (Vec<(u8, u8)>, Vec<(u8, u8)>, Now) {
        let mut n = Now { goals: [0, 0], reds: [0, 0] };
        let (mut goals, mut reds) = (vec![], vec![]);
        for t in 0..MINUTES {
            let p = self.minute(t, &n);
            let u = r.f();
            if u < p[0] + p[1] {
                let s = (u >= p[0]) as usize;
                n.goals[s] += 1;
                goals.push((t as u8, s as u8));
            } else if u < p[0] + p[1] + p[2] + p[3] {
                let s = (u >= p[0] + p[1] + p[2]) as usize;
                n.reds[s] += 1;
                reds.push((t as u8, s as u8));
            }
        }
        (goals, reds, n)
    }
}

/// Men sent off counted per side: none, one, two or more.
const R: usize = 3;

#[derive(Clone)]
pub struct Anatomy {
    /// Half-time scores, likeliest first.
    pub half: Vec<((u8, u8), f64)>,
    /// [half-time result][full-time result]
    pub pairs: [[f64; 3]; 3],
    /// Expected goals per quarter of an hour.
    pub bands: [[f64; 6]; 2],
    /// First goal by home, by away, none.
    pub first: [f64; 3],
    /// At least one red card.
    pub red: [f64; 2],
    /// Share of all goals by minute.
    pub by_minute: Vec<f64>,
}

pub struct Outlook {
    v: Vec<Vec<[f64; 3]>>,
    tilt: [f64; 3],
}
impl Outlook {
    /// Shifts the outlook so that at kick-off it says exactly what the match forecast says.
    pub fn anchored(mut self, forecast: [f64; 3]) -> Outlook {
        let start = self.v[0][10 * 9];
        self.tilt = [0, 1, 2].map(|k| forecast[k] / start[k]);
        self
    }
    pub fn at(&self, t: usize, n: &Now) -> [f64; 3] {
        let d = (n.goals[0] as i32 - n.goals[1] as i32).clamp(-10, 10) + 10;
        let o = self.v[t.min(MINUTES)][d as usize * 9 + n.reds[0].min(2) as usize * 3 + n.reds[1].min(2) as usize];
        let w = [0, 1, 2].map(|k| o[k] * self.tilt[k]);
        let s: f64 = w.iter().sum();
        w.map(|x| x / s)
    }
}

/// What a flat clock inside each quarter of an hour did to the published chances of coming matches.
pub fn clock_audit(w: &crate::world::World) {
    let sides = crate::subs::load(2012);
    let of = |from: u16, to: u16| quiet(sides.iter().filter(|s| (from..=to).contains(&s.season)).flat_map(|s| s.goals.iter().filter(|g| g.1).map(|g| g.0)));
    let (q, late) = (of(2012, 2021), of(2022, 2024));
    println!("share of the usual pace, minutes 1 to 5 and 46 to 50, 2012/13 to 2021/22: {:.2?} {:.2?}\n   2022/23 to 2024/25: {:.2?} {:.2?}", &q[..5], &q[45..50], &late[..5], &late[45..50]);
    // Loss of each goal's minute inside its own quarter, on the later seasons.
    let v: Vec<f64> = sides.iter().filter(|s| s.season >= 2022).flat_map(|s| s.goals.iter().filter(|g| g.1 && (g.0 - 1) % 45 < 15).map(|g| -q[g.0 as usize - 1].max(1e-3).ln())).collect();
    let (m, n) = (v.iter().sum::<f64>() / v.len() as f64, v.len() as f64);
    let sd = (v.iter().map(|x| (x - m).powi(2)).sum::<f64>() / n).sqrt() / n.sqrt();
    println!("   minute inside the first quarter of each half, {n} later goals: loss against a flat clock {m:+.4} [{:+.4}, {:+.4}]", m - 1.96 * sd, m + 1.96 * sd);
    let plans = w.plans();
    let still = Reactions { quiet: of(2012, 2024), ..w.react.clone() };
    let flat = Reactions { quiet: [1.0; MINUTES], ..w.react.clone() };
    let mut most: Vec<(&str, f64, f64)> = ["win, draw, loss at any minute, level", "same, home side one up", "same, away side one up", "first to score", "goals in a quarter of an hour", "half-time result", "half-time score"].map(|n| (n, 0.0, 0.0)).to_vec();
    for p in &plans {
        let two = [&flat, &still].map(|r| { let m = Match::new(r, p.rates); (m.outlook().anchored(p.grid.outcome()), m.anatomy(&p.grid)) });
        let mut see = |k: usize, d: f64| { most[k].1 = most[k].1.max(d.abs()); most[k].2 += d.abs() / plans.len() as f64 };
        for (k, g) in [[0u8, 0u8], [1, 0], [0, 1]].into_iter().enumerate() {
            let d = (1..MINUTES).flat_map(|t| { let n = Now { goals: g, reds: [0, 0] }; let (a, b) = (two[0].0.at(t, &n), two[1].0.at(t, &n)); [0, 1, 2].map(|i| (a[i] - b[i]).abs()) }).fold(0.0, f64::max);
            see(k, d);
        }
        let (a, b) = (&two[0].1, &two[1].1);
        see(3, (0..3).map(|i| (a.first[i] - b.first[i]).abs()).fold(0.0, f64::max));
        see(4, (0..12).map(|i| (a.bands[i / 6][i % 6] - b.bands[i / 6][i % 6]).abs()).fold(0.0, f64::max));
        see(5, (0..3).map(|i| (a.pairs[i].iter().sum::<f64>() - b.pairs[i].iter().sum::<f64>()).abs()).fold(0.0, f64::max));
        see(6, a.half.iter().map(|x| (x.1 - b.half.iter().find(|y| y.0 == x.0).map_or(0.0, |y| y.1)).abs()).fold(0.0, f64::max));
    }
    println!("largest change in one match when the quiet minutes are put in, {} matches (points; goals for the quarters)", plans.len());
    for m in &most { println!("   {:<40} at most {:.3}, on average {:.3}", m.0, 100.0 * m.1, 100.0 * m.2) }
}

/// Learned on seasons up to 2018/19, judged on 2019/20 to 2024/25.
pub fn audit(d: &Dataset, s: &[Slate], said: &[Said]) {
    let m = moments(d);
    let r = Reactions::learn(s, said, &m, |y| y < 2019);
    println!("clock {:.2?}\nscore, two down to two up {:.2?}\nman down, man up {:.2?}; reds per side per match {:.3}, by score {:.2?}", r.clock, r.score, r.men, r.red_rate * 90.0, r.red_score);
    let (mut a, mut b, mut full, mut flat) = (vec![], vec![], vec![], vec![]);
    for (x, y) in s.iter().zip(said).filter(|(x, _)| x.f.comp == PL && x.f.season >= 2019) {
        let Some(k) = m.get(&(x.f.season, x.f.home, x.f.away)) else { continue };
        let g = Match::new(&r, y.rates.map(f64::exp));
        full.push(x.judge(&g.grid()));
        flat.push(x.judge(&y.grid()));
        let o = g.outlook().anchored(y.grid().outcome());
        // From the hour mark, with the real score and red cards at that point.
        let count = |v: &Vec<(u8, u8)>, side| v.iter().filter(|q| q.0 < 60 && q.1 == side).count() as u8;
        let n = Now { goals: [count(&k.goals, 0), count(&k.goals, 1)], reds: [count(&k.reds, 0), count(&k.reds, 1)] };
        let rest = Grid::dixon_coles(y.rates[0].exp() / 3.0, y.rates[1].exp() / 3.0, 0.0);
        let mut plain = [0.0; 3];
        for h in 0..N {
            for a in 0..N {
                plain[crate::score::result(n.goals[0] + h as u8, n.goals[1] + a as u8)] += rest.at(h, a);
            }
        }
        let j = |p| crate::metrics::Judged { p, exact: 1.0, result: x.result(), block: x.block() };
        a.push(j(plain));
        b.push(j(o.at(60, &n)));
    }
    let ll = crate::metrics::Judged::log_loss;
    let (e, lo, hi) = crate::metrics::paired(&a, &b, ll);
    println!("outcome from the 60th minute, {} matches: plain Poisson clock {:.4}, reacting engine {:.4}, change {e:+.4} [{lo:+.4}, {hi:+.4}]", a.len(), crate::metrics::summary(&a).log_loss, crate::metrics::summary(&b).log_loss);
    crate::backtest::line("final score, engine grid", &full, &flat);
}

#[cfg(test)]
mod tests {
    use super::*;
    fn some() -> Reactions {
        Reactions { clock: [0.8, 0.9, 1.0, 2.0, 1.0, 1.05, 1.1, 3.0], score: [1.1, 1.1, 1.0, 0.95, 1.0], men: [0.7, 1.6], red_clock: [1.0; BANDS], red_score: [1.0; 5], red_rate: 0.0008, quiet: [1.0; MINUTES] }
    }
    #[test]
    fn average_goals_stay_what_the_forecast_said() {
        let r = some();
        for l in [[1.6, 1.1], [3.1, 0.4]] {
            let g = Match::new(&r, l).grid();
            assert!((g.0.iter().sum::<f64>() - 1.0).abs() < 1e-9);
            let m = g.means();
            assert!((m[0] - l[0]).abs() < 1e-3 && (m[1] - l[1]).abs() < 1e-3, "{m:?}");
        }
    }
    #[test]
    fn outlook_agrees_with_the_grid_and_ends_in_certainty() {
        let r = some();
        let m = Match::new(&r, [1.6, 1.1]);
        let (o, g) = (m.outlook(), m.grid().outcome());
        let start = o.at(0, &Now { goals: [0, 0], reds: [0, 0] });
        for k in 0..3 {
            assert!((start[k] - g[k]).abs() < 1e-6);
        }
        let o = o.anchored([0.5, 0.25, 0.25]);
        assert!((o.at(0, &Now { goals: [0, 0], reds: [0, 0] })[0] - 0.5).abs() < 1e-9);
        assert_eq!(o.at(90, &Now { goals: [2, 1], reds: [0, 1] }), [1.0, 0.0, 0.0]);
    }
    #[test]
    fn the_story_of_a_match_ends_at_the_forecast() {
        let r = some();
        let target = Grid::dixon_coles(1.6, 1.1, -0.05);
        let a = Match::new(&r, [1.6, 1.1]).anatomy(&target);
        for k in 0..3 {
            assert!(((0..3).map(|h| a.pairs[h][k]).sum::<f64>() - target.outcome()[k]).abs() < 1e-6);
        }
        assert!((a.first.iter().sum::<f64>() - 1.0).abs() < 1e-9 && a.red.iter().all(|x| *x > 0.01 && *x < 0.2));
        assert!((a.bands[0].iter().sum::<f64>() - target.means()[0]).abs() < 1e-9);
        assert!((a.half.iter().map(|x| x.1).sum::<f64>() - 1.0).abs() < 1e-6);
    }
    #[test]
    fn a_red_card_hurts() {
        let r = some();
        let o = Match::new(&r, [1.4, 1.4]).outlook();
        let even = o.at(30, &Now { goals: [0, 0], reds: [0, 0] });
        let down = o.at(30, &Now { goals: [0, 0], reds: [1, 0] });
        assert!(down[0] < even[0] - 0.05);
    }
}
