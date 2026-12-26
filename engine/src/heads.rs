// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
//! How often a man shoots with his head: position and height first, then his own shots, which
//! outweigh both once there are enough of them.
use crate::craft::{DIRECT, HEAD, Hit, People, Shot, Tilt, headed, heights, logit, shares, sigmoid, tall, traits};
use crate::glm::{self, Link};
use crate::util::HashMap;

/// One shot or goal, with what was known of the man before its season.
pub struct Row { pub season: u16, pub game: u32, pub y: bool, base: f64, goals: (f64, f64), shots: (f64, f64), tall: f64 }
#[derive(Clone, Debug)]
pub struct Heads { prior: Vec<f64>, pub weight: f64, own: Vec<f64> }

/// Who shot, how, and whether it is one of the kinds a head can meet.
type Act = (u16, u32, u32, bool);
fn of_shots(v: &[Shot]) -> Vec<Act> {
    v.iter().filter(|s| s.player > 0 && (s.way as usize) < DIRECT).map(|s| (s.season, s.game, s.player, s.contact == HEAD)).collect()
}
fn of_goals(v: &[Hit]) -> Vec<Act> {
    v.iter().filter_map(|h| Some((h.season, h.game, h.player, headed(h)?))).collect()
}
/// Headed and all, by man, in seasons before `y`.
fn record(v: &[Act], y: u16) -> HashMap<u32, (f64, f64)> {
    let mut m: HashMap<u32, (f64, f64)> = HashMap::default();
    for a in v.iter().filter(|a| a.0 < y) { let e = m.entry(a.2).or_default(); e.0 += a.3 as u8 as f64; e.1 += 1.0 }
    m
}
/// `lag`: seasons between a man's shot record and the shot told.
fn rows(what: &[Act], shots: &[Act], goals: &[Act], people: &People, lag: u16) -> Vec<Row> {
    let usual = heights(people);
    let mut years: Vec<u16> = what.iter().map(|a| a.0).collect();
    years.sort_unstable();
    years.dedup();
    years.iter().skip(1).flat_map(|y| {
        let (s, g) = (record(shots, y + 1 - lag), record(goals, *y));
        let base = shares(what.iter().filter(|a| a.0 < *y).map(|a| (people.group(a.2), a.3)));
        what.iter().filter(|a| a.0 == *y).map(|a| Row { season: *y, game: a.1, y: a.3, base: logit(base[people.group(a.2)]), goals: g.get(&a.2).copied().unwrap_or_default(), shots: s.get(&a.2).copied().unwrap_or_default(), tall: tall(people.by_id.get(&a.2), &usual) }).collect::<Vec<_>>()
    }).collect()
}
fn loss(p: f64, y: bool) -> f64 {
    -if y { p } else { 1.0 - p }.max(1e-9).ln()
}
impl Heads {
    fn fit(v: &[&Row]) -> Heads {
        let (y, one): (Vec<f64>, Vec<f64>) = (v.iter().map(|r| r.y as u8 as f64).collect(), vec![1.0; v.len()]);
        let prior = glm::fit(Link::Logit, &v.iter().flat_map(|r| [1.0, r.tall]).collect::<Vec<_>>(), 2, &y, &v.iter().map(|r| r.base).collect::<Vec<_>>(), &one, 1.0);
        [2.0, 5.0, 10.0, 20.0, 40.0].into_iter().map(|weight| {
            let mut h = Heads { prior: prior.clone(), weight, own: vec![0.0] };
            let off: Vec<f64> = v.iter().map(|r| h.start(r.base, r.tall)).collect();
            h.own = glm::fit(Link::Logit, &v.iter().zip(&off).map(|(r, o)| h.pull(*o, r.shots)).collect::<Vec<_>>(), 1, &y, &off, &one, 1.0);
            h
        }).min_by(|a, b| { let s = |h: &Heads| v.iter().map(|r| loss(h.say(r), r.y)).sum::<f64>(); s(a).total_cmp(&s(b)) }).unwrap()
    }
    fn start(&self, base: f64, tall: f64) -> f64 {
        base + self.prior[0] + self.prior[1] * tall
    }
    /// How far his own shots move the log-odds from where position and height put him.
    fn pull(&self, start: f64, own: (f64, f64)) -> f64 {
        let p = sigmoid(start);
        logit((own.0 + self.weight * p) / (own.1 + self.weight)) - start
    }
    fn say(&self, r: &Row) -> f64 {
        let s = self.start(r.base, r.tall);
        sigmoid(s + self.own[0] * self.pull(s, r.shots))
    }
    /// Learned on everything there is.
    pub fn learn(shots: &[Shot], goals: &[Hit], people: &People) -> Heads {
        let (s, g) = (of_shots(shots), of_goals(goals));
        // The shots on file end in 2020/21, so it is learned on records that are as old.
        Heads::fit(&rows(&s, &s, &g, people, 4).iter().collect::<Vec<_>>())
    }
    /// Shift in log-odds from his position's share `base`, given his record and height.
    pub fn shift(&self, base: f64, tall: f64, own: (f64, f64)) -> f64 {
        let s = logit(base) + self.prior[1] * tall;
        s + self.own[0] * self.pull(s, own) - logit(base)
    }
}
/// Every man's own record of shots in open play and from deliveries.
pub fn own(shots: &[Shot]) -> HashMap<u32, (f64, f64)> {
    record(&of_shots(shots), u16::MAX)
}

pub fn audit() {
    let people = People::load();
    let (all, hits) = (crate::craft::shots(&people), crate::craft::hits());
    let hits: Vec<Hit> = hits.into_iter().filter(|h| h.season < 2025).collect();
    let (s, g) = (of_shots(&all), of_goals(&hits));
    let named = all.iter().filter(|s| s.player > 0).count() as f64 / all.len() as f64;
    println!("{} shots, {:.1}% with a man we can place", all.len(), 100.0 * named);
    let present = |y: u16| { let t = traits(&hits, &people, headed); let v: Vec<_> = t.iter().filter(|t| t.season < y).collect(); Tilt::fit(&v, true, true) };
    let judge = |name: &str, what: &[Act], lag: u16, years: std::ops::RangeInclusive<u16>| {
        let r = rows(what, &s, &g, &people, lag);
        let mut out: Vec<(u32, Vec<f64>)> = vec![];
        let mut bins = vec![[[0.0; 2]; 6]; 2];
        let mut count = [0.0; 6];
        for y in years.clone() {
            let train: Vec<&Row> = r.iter().filter(|r| r.season < y).collect();
            let (tilt, new) = (present(y), Heads::fit(&train));
            let flat = Heads { own: vec![0.0], ..new.clone() };
            println!("   {y}: weight {} own {:.2} height {:.2}", new.weight, new.own[0], new.prior[1]);
            for x in r.iter().filter(|r| r.season == y) {
                let t = crate::craft::Trait { season: y, game: x.game, y: x.y, base: sigmoid(x.base), own: x.goals, tall: x.tall };
                let now = sigmoid(x.base + tilt.shift(&t, true, true));
                let p = [sigmoid(x.base), flat.say(x), now, new.say(x)];
                out.push((x.game, p.iter().map(|p| loss(*p, x.y)).collect()));
                if x.shots.1 >= 60.0 {
                    let own = x.shots.0 / x.shots.1;
                    let b = [0.05, 0.1, 0.2, 0.35, 0.6].iter().filter(|e| own >= **e).count();
                    count[b] += 1.0;
                    for (k, q) in [now, p[3]].iter().enumerate() { bins[k][b][0] += q; bins[k][b][1] += x.y as u8 as f64 }
                }
            }
        }
        out.sort_by_key(|x| x.0);
        crate::offside::show(name, &["position", "position and height", "present: his goals and height", "his shots, height"], &out);
        println!("   men with 60 shots or more, by own share so far (under 5%, 10, 20, 35, 60, more): present said, new said, happened: {}", (0..6).filter(|b| count[*b] > 0.0).map(|b| format!("{:.2}, {:.2}, {:.2} ({})", bins[0][b][0] / count[b], bins[1][b][0] / count[b], bins[0][b][1] / count[b], count[b])).collect::<Vec<_>>().join("; "));
    };
    judge("Shots with the head", &s, 1, 2017..=2021);
    judge("Shots with the head, his record at least four seasons old", &s, 4, 2019..=2021);
    judge("Premier League goals with the head", &g, 1, 2017..=2024);
}
