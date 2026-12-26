//! Round two's test bench: five countries, nested choice of settings, and one
//! decision rule for every candidate. Rules: docs/model/candidates.md.
use crate::backtest::{Said, Slate, run_dixon_coles, run_dynamic, slate};
use crate::data::{CH, Dataset, PL};
use crate::experts::{dixon_coles, dynamic::Config};
use crate::layers;
use crate::metrics::{Judged, calibration};
use crate::score::Grid;
use crate::util::{HashMap, Rng, mean};
use rayon::prelude::*;

/// Candidates planned; every p-value must beat 0.05 divided by this.
pub const PLANNED: f64 = 72.0;

pub struct Land {
    pub name: &'static str,
    pub d: Dataset,
    pub slate: Vec<Slate>,
}
impl Land {
    fn outer(&self, s: &Slate) -> bool {
        let y = s.f.season;
        match (self.name, s.f.comp) {
            ("England before 2012", _) => (2008..=2011).contains(&y),
            ("England", PL) => (2012..=2026).contains(&y),
            ("England", CH) => y == 2015 || (2019..=2026).contains(&y),
            _ => (2008..=2025).contains(&y),
        }
    }
    /// Matches settings may be chosen on: everything judged, and the seasons just before.
    fn inner(&self, s: &Slate) -> bool {
        let y = s.f.season;
        match (self.name, s.f.comp) {
            ("England before 2012", _) => (2003..=2011).contains(&y),
            ("England", _) => self.outer(s),
            _ => (2003..=2025).contains(&y),
        }
    }
    pub fn england(&self) -> bool {
        self.name.starts_with("England")
    }
}

/// Five countries around one English dataset. The other four stop at 2023/24, before their exam.
/// Results before 1998 are left out.
pub fn lands(england: Dataset) -> Vec<Land> {
    lands_until(england, 2023)
}
pub fn lands_until(england: Dataset, last: u16) -> Vec<Land> {
    let list: [(&'static str, &str); 5] = [("England before 2012", "football-datasets"), ("Spain", "other-leagues/la-liga"), ("Germany", "other-leagues/bundesliga"), ("Italy", "other-leagues/serie-a"), ("France", "other-leagues/ligue-1")];
    let mut v: Vec<Land> = list.into_par_iter().map(|(name, folder)| {
        let d = Dataset::single(folder, 1998..=if name.starts_with("England") { 2011 } else { last });
        let slate = slate(&d, 0);
        Land { name, d, slate }
    }).collect();
    let slate = slate(&england, 0);
    v.insert(0, Land { name: "England", d: england, slate });
    v
}

/// Judged forecasts of one candidate: every inner or outer match, in the same order for all.
#[derive(Clone)]
pub struct Tried {
    pub j: Vec<Judged>,
}
#[derive(Clone, Copy)]
pub struct Key {
    pub land: usize,
    pub at: usize,
    pub season: u16,
    pub outer: bool,
    pub england: bool,
    pub group: u32,
}

pub struct Lab {
    pub lands: Vec<Land>,
    pub keys: Vec<Key>,
    /// Last season to forecast.
    pub last: u16,
    pub tried: usize,
    pub failed_in_a_row: usize,
    /// Test helper: line-ups, values and moves from this day on are replaced by noise.
    #[cfg(test)]
    pub spoil: Option<i32>,
}

pub struct Verdict {
    pub gain: f64,
    pub se: f64,
    pub p: f64,
    pub one: f64,
    pub one_se: f64,
    pub cal: (f64, f64),
    pub england: f64,
    pub england_se: f64,
    pub kept: bool,
}

/// Mean difference b - a and its standard error from sums over groups.
pub fn grouped(d: impl Iterator<Item = (u32, f64)>) -> (f64, f64) {
    let mut g: HashMap<u32, (f64, f64)> = HashMap::default();
    for (k, x) in d {
        let e = g.entry(k).or_default();
        e.0 += x;
        e.1 += 1.0;
    }
    let n: f64 = g.values().map(|x| x.1).sum();
    let m = g.values().map(|x| x.0).sum::<f64>() / n;
    let v: f64 = g.values().map(|x| (x.0 - m * x.1).powi(2)).sum();
    let k = g.len() as f64;
    (m, (v * k / (k - 1.0)).sqrt() / n)
}
/// Two-sided p-value of a normal score.
pub fn p_value(z: f64) -> f64 {
    let z = z.abs();
    let t = 1.0 / (1.0 + 0.3275911 * z / std::f64::consts::SQRT_2);
    (t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * (-z * z / 2.0).exp()).max(1e-300)
}

impl Lab {
    pub fn book(&self) -> crate::facts::Book {
        let b = crate::facts::Book::load(&self.lands.iter().map(|l| &l.d).collect::<Vec<_>>());
        #[cfg(test)]
        let b = { let mut b = b; self.spoil.inspect(|day| b.scramble_from(*day)); b };
        b
    }
    /// Development data only: no exam season is loaded.
    pub fn new() -> Lab {
        Lab::of(lands(Dataset::load().without_exam()), 2024)
    }
    /// Everything played so far, for a forecast of the season under way. Its results are never judged.
    pub fn release() -> Lab {
        Lab::of(lands(Dataset::load()), 2026)
    }
    pub fn of(lands: Vec<Land>, last: u16) -> Lab {
        let mut keys = vec![];
        for (l, land) in lands.iter().enumerate() {
            for (at, s) in land.slate.iter().enumerate().filter(|(_, s)| land.inner(s)) {
                keys.push(Key { land: l, at, season: s.f.season, outer: land.outer(s), england: land.england(), group: l as u32 * 10_000_000 + s.f.comp as u32 * 1_000_000 + (s.f.date / 7) as u32 });
            }
        }
        Lab { lands, keys, last, tried: 0, failed_in_a_row: 0, #[cfg(test)] spoil: None }
    }
    pub fn slate(&self, k: &Key) -> &Slate {
        &self.lands[k.land].slate[k.at]
    }
    pub fn judge(&self, k: &Key, g: &Grid) -> Judged {
        let s = self.slate(k);
        let mut j = s.judge(g);
        j.block = k.group;
        j
    }
    pub fn all(&self, said: &[Vec<Said>]) -> Tried {
        Tried { j: self.keys.par_iter().map(|k| self.judge(k, &said[k.land][k.at].grid())).collect() }
    }
    pub fn dynamic(&self, c: Config) -> Vec<Vec<Said>> {
        self.lands.par_iter().map(|l| run_dynamic(&l.d, &l.slate, c)).collect()
    }
    pub fn reference(&self) -> Vec<Vec<Said>> {
        self.lands.par_iter().map(|l| run_dixon_coles(&l.d, &l.slate, dixon_coles::Config::reference())).collect()
    }
    /// For each season, the option with the lowest exact-score loss in the seasons before it.
    pub fn choose(&self, options: &[Tried]) -> HashMap<u16, usize> {
        let mut by: HashMap<u16, Vec<f64>> = HashMap::default();
        for (o, t) in options.iter().enumerate() {
            for (k, j) in self.keys.iter().zip(&t.j) {
                by.entry(k.season).or_insert_with(|| vec![0.0; options.len()])[o] += j.exact_loss();
            }
        }
        let mut seasons: Vec<u16> = by.keys().copied().collect();
        seasons.sort();
        let mut sum = vec![0.0f64; options.len()];
        seasons.iter().map(|y| {
            let best = (0..options.len()).min_by(|a, b| sum[*a].total_cmp(&sum[*b])).unwrap();
            sum.iter_mut().zip(&by[y]).for_each(|(s, x)| *s += x);
            (*y, best)
        }).collect()
    }
    pub fn nested(&self, options: &[Tried]) -> (Tried, HashMap<u16, usize>) {
        let c = self.choose(options);
        (Tried { j: self.keys.iter().enumerate().map(|(i, k)| options[c[&k.season]].j[i]).collect() }, c)
    }
    fn outer<'a>(&'a self, t: &'a Tried) -> impl Iterator<Item = (&'a Key, &'a Judged)> {
        self.keys.iter().zip(&t.j).filter(|(k, _)| k.outer)
    }
    pub fn compare(&self, a: &Tried, b: &Tried) -> Verdict {
        let diff = |f: fn(&Judged) -> f64, only: bool| grouped(self.outer(a).zip(self.outer(b)).filter(move |((k, _), _)| !only || k.england).map(move |((k, x), (_, y))| (k.group, f(y) - f(x))));
        let (gain, se) = diff(Judged::exact_loss, false);
        let (one, one_se) = diff(Judged::log_loss, false);
        let (england, england_se) = diff(Judged::exact_loss, true);
        let cal = |t| calibration(&self.outer(t).map(|x| *x.1).collect::<Vec<_>>());
        let cal = (cal(a), cal(b));
        let p = p_value(gain / se.max(1e-12));
        let kept = gain < 0.0 && p < 0.05 / PLANNED && one <= 0.0005 && (cal.1 <= 0.010 || cal.1 <= cal.0 + 0.002) && england <= 0.001;
        Verdict { gain, se, p, one, one_se, cal, england, england_se, kept }
    }
    /// Prints one row of the ladder and returns whether the candidate is kept.
    pub fn row(&mut self, name: &str, against: &str, a: &Tried, b: &Tried) -> bool {
        let v = self.compare(a, b);
        self.tried += 1;
        self.failed_in_a_row = if v.kept { 0 } else { self.failed_in_a_row + 1 };
        println!(
            "| {name} | {against} | {:+.5} [{:+.5}, {:+.5}] | {:.1e} | {:+.5} [{:+.5}, {:+.5}] | {:.4} to {:.4} | {:+.5} [{:+.5}, {:+.5}] | {} |",
            v.gain, v.gain - 1.96 * v.se, v.gain + 1.96 * v.se, v.p, v.one, v.one - 1.96 * v.one_se, v.one + 1.96 * v.one_se, v.cal.0, v.cal.1, v.england, v.england - 1.96 * v.england_se, v.england + 1.96 * v.england_se,
            if v.kept { "kept" } else { "rejected" }
        );
        v.kept
    }
    pub fn head() {
        println!("| Candidate | Against | Exact-score log loss (95%) | p | 1X2 log loss (95%) | Calibration error | England exact score (95%) | Decision |\n|---|---|---|---|---|---|---|---|");
    }
    pub fn levels(&self, name: &str, t: &Tried) {
        let of = |f: &dyn Fn(&Key) -> bool| { let v: Vec<Judged> = self.outer(t).filter(|(k, _)| f(k)).map(|x| *x.1).collect(); format!("{:.5}/{:.5} (n {})", mean(&v.iter().map(Judged::exact_loss).collect::<Vec<_>>()), mean(&v.iter().map(Judged::log_loss).collect::<Vec<_>>()), v.len()) };
        // Said against happened for favourites, in five steps of the stated chance.
        let mut f: Vec<(f64, f64)> = self.outer(t).map(|(_, j)| { let k = (0..3).max_by(|a, b| j.p[*a].total_cmp(&j.p[*b])).unwrap(); (j.p[k], (j.result == k) as u8 as f64) }).collect();
        f.sort_by(|a, b| a.0.total_cmp(&b.0));
        println!("{name}: favourites said/happened {}", f.chunks(f.len().div_ceil(6)).map(|c| format!("{:.3}/{:.3}", c.iter().map(|x| x.0).sum::<f64>() / c.len() as f64, c.iter().map(|x| x.1).sum::<f64>() / c.len() as f64)).collect::<Vec<_>>().join(" "));
        let m = |g: &dyn Fn(&Judged) -> f64| self.outer(t).map(|(_, j)| g(j)).sum::<f64>() / self.outer(t).count() as f64;
        println!("{name}: home/draw/away said {:.4} {:.4} {:.4}, happened {:.4} {:.4} {:.4}", m(&|j| j.p[0]), m(&|j| j.p[1]), m(&|j| j.p[2]), m(&|j| (j.result == 0) as u8 as f64), m(&|j| (j.result == 1) as u8 as f64), m(&|j| (j.result == 2) as u8 as f64));
        println!("{name}: exact/1X2 all {}, {}", of(&|_| true), (0..self.lands.len()).map(|l| format!("{} {}", self.lands[l].name, of(&|k| k.land == l))).collect::<Vec<_>>().join(", "));
    }
}

/// Random settings around round one's, the first being round one's own.
pub fn settings(n: usize) -> Vec<Config> {
    let mut r = Rng::new(2);
    let base = Config::chances();
    let mut v = vec![base];
    while v.len() < n {
        let mut c = base;
        let mut times = |x: f64, spread: f64| x * (spread * r.normal()).exp();
        c.drift = times(c.drift, 0.8);
        c.summer = times(c.summer, 0.7);
        c.manager = times(c.manager, 0.8);
        c.info = times(c.info, 0.4);
        c.league_drift = times(c.league_drift, 1.0);
        c.newcomer = times(c.newcomer, 0.6);
        c.newcomer_var = times(c.newcomer_var, 0.7);
        c.back_var = times(c.back_var, 0.7);
        c.pull = r.f() * 0.3;
        c.goal_weight = 0.05 + 0.5 * r.f();
        c.shot_mix = 0.6 * r.f();
        c.back_pull = r.f();
        v.push(c);
    }
    v
}

/// The reading layer on its own fixed settings: six channels, refitted each season.
pub fn reading(lab: &Lab) -> (layers::Rates, Vec<layers::Rates>) {
    let ch: Vec<layers::Rates> = layers::channels().par_iter().map(|c| layers::pick(lab, &lab.dynamic(c.1))).collect();
    let base = ch[0].clone();
    let row = |i: usize, s: usize| ch.iter().flat_map(|c| [c[i][s], c[i][1 - s]]).collect();
    let (r, _) = layers::regress(lab, &base, 2 * ch.len(), &row, 20.0, 0.97);
    (r, ch)
}

/// Everything up to and including the context layer, and the pieces it is made of.
pub struct Base {
    pub ch: Vec<layers::Rates>,
    pub f: Vec<[[f64; 12]; 2]>,
    pub rates: layers::Rates,
    pub lines: Vec<layers::Line>,
}
pub fn base(lab: &Lab) -> Base {
    let book = lab.book();
    let mut f = crate::facts::build(lab, &book).0;
    for (name, k) in [("value", 0), ("left", 10)] {
        if crate::data::off(name) { f.iter_mut().flatten().for_each(|v| v[k] = f64::NAN); }
    }
    let ch: Vec<layers::Rates> = layers::channels().par_iter().map(|c| layers::pick(lab, &lab.dynamic(c.1))).collect();
    let k = layers::full_row(&ch, &f, 0, 0).len();
    let (rates, lines) = layers::regress(lab, &ch[0], k, &|i, s| layers::full_row(&ch, &f, i, s), 20.0, 0.97);
    Base { ch, f, rates, lines }
}

/// Small changes to the regression and to the score grid.
pub fn shape() {
    let mut lab = Lab::new();
    let b = base(&lab);
    let plain = layers::tried(&lab, &b.rates, -0.05);
    Lab::head();
    let k = layers::full_row(&b.ch, &b.f, 0, 0).len();
    let z = |v: f64| if v.is_finite() { v } else { 0.0 };
    let mut best = b.rates.clone();
    type Row<'a> = Box<dyn Fn(usize, usize) -> Vec<f64> + Sync + 'a>;
    let extra: Vec<(&str, usize, Row)> = vec![
        ("home side flagged", 1, Box::new(|_, s| vec![(s == 0) as u8 as f64])),
        ("home side flagged, season progress", 3, Box::new(|i, s| { let p = b.f[i][0][11]; vec![(s == 0) as u8 as f64, p, (p > 0.85) as u8 as f64] })),
        ("mismatch: gap and total squared", 2, Box::new(|i, s| { let r = b.rates[i]; vec![(r[s] - r[1 - s]).powi(2), (r[0] + r[1]).powi(2)] })),
        ("stakes of both together", 1, Box::new(|i, _| vec![z(b.f[i][0][10]) * z(b.f[i][1][10])])),
    ];
    for (name, n, row) in &extra {
        let (r, w) = layers::regress(&lab, &b.ch[0], k + n, &|i, s| { let mut v = layers::full_row(&b.ch, &b.f, i, s); v.extend(row(i, s)); v }, 20.0, 0.97);
        eprintln!("{:.4?}", &w.last().unwrap().b[k + 1..]);
        let t = layers::tried(&lab, &r, -0.05);
        if lab.row(name, "context layer", &plain, &t) { best = r; }
    }
    for (name, ridge, fade) in [("ridge 5", 5.0, 0.97), ("ridge 100", 100.0, 0.97), ("ridge 400", 400.0, 0.97), ("no fading of old seasons", 20.0, 1.0), ("faster fading", 20.0, 0.92)] {
        let (r, _) = layers::regress(&lab, &b.ch[0], k, &|i, s| layers::full_row(&b.ch, &b.f, i, s), ridge, fade);
        lab.row(name, "context layer", &plain, &layers::tried(&lab, &r, -0.05));
    }
    let before = layers::tried(&lab, &best, -0.05);
    let t = layers::with_rho(&lab, &best);
    lab.row("low-score correction chosen on earlier seasons", "same rates", &before, &t);
    lab.levels("chosen low-score correction", &t);
    for rho in [-0.12, -0.10, -0.08, -0.06, -0.04, -0.02, 0.0] {
        let t = layers::tried(&lab, &best, rho);
        let v = lab.compare(&before, &t);
        eprintln!("rho {rho}: exact {:+.5} 1X2 {:+.5}", v.gain, v.one);
    }
}

/// Trees without facts we cannot know this season, score-grid shapes, then removal of each layer.
pub fn whole() {
    let mut lab = Lab::new();
    let b = base(&lab);
    let x = |lab: &Lab, r: &layers::Rates, b: &Base| -> Vec<[Vec<f32>; 2]> { (0..lab.keys.len()).map(|i| [0, 1].map(|s| layers::learner_row(lab, r, &b.ch, &b.f, i, s))).collect() };
    let shape = crate::experts::trees::Config::default();
    let plain = layers::tried(&lab, &b.rates, -0.05);
    let tr = layers::trees(&lab, &b.rates, &x(&lab, &b.rates, &b), shape, 4).0;
    let top = layers::tried(&lab, &tr, -0.05);
    Lab::head();
    lab.row("trees on top, only facts that earned a place", "context layer", &plain, &top);
    lab.levels("trees", &top);
    let grids = |f: &(dyn Fn(usize) -> (f64, f64, f64) + Sync), n: usize| -> Vec<Tried> {
        (0..n).into_par_iter().map(|o| { let (rho, spread, tempo) = f(o); Tried { j: lab.keys.iter().zip(&tr).map(|(k, r)| lab.judge(k, &layers::shaped(r, rho, spread, tempo))).collect() } }).collect()
    };
    let spread = lab.nested(&grids(&|o| { let s = layers::shapes()[o]; (s.rho, s.width, 0.0) }, 12));
    println!("goal counts, chosen before each season: {:?}", { let c = layers::chosen_shapes(&lab, &tr); let mut v: Vec<_> = c.into_iter().map(|(y, s)| (y, s.rho, s.width)).collect(); v.sort_by_key(|x| x.0); v });
    let tempo = lab.nested(&grids(&|o| (-0.05 - 0.02 * (o / 4) as f64, 1.0, 0.01 * (o % 4) as f64), 12));
    lab.row("goal counts wider or narrower than Poisson, chosen", "trees", &top, &spread.0);
    lab.row("shared match tempo, chosen", "trees", &top, &tempo.0);
    let show = |c: &HashMap<u16, usize>| { let mut v: Vec<_> = c.iter().map(|x| (*x.0, *x.1)).collect(); v.sort(); format!("{v:?}") };
    eprintln!("spread {} tempo {}", show(&spread.1), show(&tempo.1));
    let six = layers::six(&lab);
    let (r6, _) = layers::regress(&lab, &six[0], 20, &|i, s| layers::full_row(&six, &b.f, i, s), 20.0, 0.97);
    let b6 = Base { ch: six, f: b.f.clone(), rates: r6.clone(), lines: vec![] };
    let t6 = layers::trees(&lab, &r6, &x(&lab, &r6, &b6), shape, 4).0;
    lab.row("two channels instead of six", "six channels, whole", &layers::tried(&lab, &t6, -0.05), &top);
}

/// The chosen match model: strengths, context, trees.
pub fn chosen(lab: &Lab) -> (Base, layers::Rates) {
    let (b, r, _) = fitted(lab);
    (b, r)
}
pub fn fitted(lab: &Lab) -> (Base, layers::Rates, Vec<(u16, Vec<crate::experts::trees::Trees>)>) {
    let b = base(lab);
    let x: Vec<[Vec<f32>; 2]> = (0..lab.keys.len()).map(|i| [0, 1].map(|s| layers::learner_row(lab, &b.rates, &b.ch, &b.f, i, s))).collect();
    let (r, t) = layers::trees(lab, &b.rates, &x, crate::experts::trees::Config::default(), 4);
    (b, r, t)
}

/// Removal at the corrected bar: every smaller model, refitted, against the larger one.
pub fn strict() {
    let mut lab = Lab::new();
    let mut b = base(&lab);
    // The third channel stood in the starting model.
    b.ch.push(layers::pick(&lab, &lab.dynamic(layers::channel(0.0, 1.0, false))));
    let shape = crate::experts::trees::Config::default();
    // Channels kept, stakes kept, squad value kept, trees kept.
    let variant = |chs: &[usize], stakes: bool, value: bool, trees: bool| -> Tried {
        let ch: Vec<layers::Rates> = chs.iter().map(|c| b.ch[*c].clone()).collect();
        let mut f = b.f.clone();
        for v in f.iter_mut().flatten() {
            if !stakes { v[10] = f64::NAN }
            if !value { v[0] = f64::NAN }
        }
        // A fact that is never known has no spread, so the regression gives it no weight.
        let k = layers::full_row(&ch, &f, 0, 0).len();
        let (r, _) = layers::regress(&lab, &ch[0], k, &|i, s| layers::full_row(&ch, &f, i, s), 20.0, 0.97);
        if !trees {
            return layers::tried(&lab, &r, -0.05);
        }
        let x: Vec<[Vec<f32>; 2]> = (0..lab.keys.len()).map(|i| [0, 1].map(|s| layers::learner_row(&lab, &r, &ch, &f, i, s))).collect();
        layers::tried(&lab, &layers::trees(&lab, &r, &x, shape, 4).0, -0.05)
    };
    let all = [0usize, 1, 2];
    let list: Vec<(&str, &str, Tried)> = vec![
        ("whole", "whole", variant(&all, true, true, true)),
        ("without stakes", "whole", variant(&all, false, true, true)),
        ("without on target", "whole", variant(&[0, 2], true, true, true)),
        ("without goals", "whole", variant(&[1, 2], true, true, true)),
        ("without all shots", "whole", variant(&[0, 1], true, true, true)),
        // The weakest case goes out; the rest are tested again without it.
        ("two channels, without stakes", "without all shots", variant(&[0, 1], false, true, true)),
        ("two channels, without squad value", "without all shots", variant(&[0, 1], true, false, true)),
        ("two channels, without on target", "without all shots", variant(&[0], true, true, true)),
        ("two channels, without goals", "without all shots", variant(&[1], true, true, true)),
        ("two channels, without trees", "without all shots", variant(&[0, 1], true, true, false)),
    ];
    println!("Removal at p below 0.05 / {PLANNED}: {:.1e}", 0.05 / PLANNED);
    Lab::head();
    let of = |n: &str| list.iter().find(|x| x.0 == n).unwrap();
    for (name, against, t) in &list[1..] {
        lab.row(name, against, &of(against).2, t);
        if against != &"whole" {
            lab.row(name, "whole", &of("whole").2, t);
        }
    }
}

/// The released model with its walk-forward rates, those of its context layer alone, and the facts.
pub fn fitted_model(lab: &Lab) -> (crate::model::Model, layers::Rates, Vec<[[f64; 12]; 2]>) {
    let (b, rates, trees) = fitted(lab);
    let (context, facts) = (b.rates.clone(), b.f.clone());
    (crate::model::Model::of(lab, b, rates, trees), context, facts)
}

/// The chosen model against v0 and v1, overall and where models usually fail; then the test of
/// whether anything tells good forecasts from bad ones.
pub fn verdict() {
    let mut lab = Lab::new();
    let refer = lab.reference();
    let v0 = lab.all(&refer);
    let v1 = lab.all(&lab.dynamic(Config::chances()));
    let (b, rates) = chosen(&lab);
    let now = layers::released(&lab, &rates, &layers::chosen_shapes(&lab, &rates));
    Lab::head();
    lab.row("chosen model", "v0", &v0, &now);
    lab.row("chosen model", "v1", &v1, &now);
    for (n, t) in [("v0", &v0), ("v1", &v1), ("chosen", &now)] { lab.levels(n, t); }
    let slice = |name: &str, f: &dyn Fn(usize) -> bool| {
        let on: Vec<usize> = (0..lab.keys.len()).filter(|i| lab.keys[*i].outer && f(*i)).collect();
        let d = |t: &Tried, g: fn(&Judged) -> f64| grouped(on.iter().map(|i| (lab.keys[*i].group, g(&now.j[*i]) - g(&t.j[*i]))));
        let show = |(g, se): (f64, f64)| format!("{g:+.5} [{:+.5}, {:+.5}]", g - 1.96 * se, g + 1.96 * se);
        println!("| {name} | {} | {} | {} | {} | {} |", on.len(), show(d(&v0, Judged::exact_loss)), show(d(&v0, Judged::log_loss)), show(d(&v1, Judged::exact_loss)), show(d(&v1, Judged::log_loss)));
    };
    println!("| Matches | n | exact vs v0 | 1X2 vs v0 | exact vs v1 | 1X2 vs v1 |\n|---|---|---|---|---|---|");
    let promoted = |i: usize| b.f[i].iter().any(|s| s[9] > 0.0);
    for (l, land) in lab.lands.iter().enumerate() {
        slice(land.name, &|i| lab.keys[i].land == l);
    }
    slice("England, Premier League from 2012/13", &|i| lab.keys[i].land == 0 && lab.slate(&lab.keys[i]).f.comp == PL);
    slice("England, Championship", &|i| lab.keys[i].land == 0 && lab.slate(&lab.keys[i]).f.comp == CH);
    slice("a promoted club plays", &promoted);
    slice("a promoted club plays, first quarter of the season", &|i| promoted(i) && b.f[i][0][11] < 0.25);
    slice("first quarter of the season", &|i| b.f[i][0][11] < 0.25);
    slice("last tenth of the season", &|i| b.f[i][0][11] > 0.9);
    slice("a manager in his first six matches", &|i| b.f[i].iter().any(|s| s[8] == 1.0));
    slice("after a European match", &|i| b.f[i].iter().any(|s| s[5] == 1.0));
    slice("squad value unknown", &|i| b.f[i][0][0].is_nan());
    // Is there anything that tells, beforehand, how far off a forecast will be beyond its own uncertainty?
    let entropy = |p: &[f64; 3]| -p.iter().map(|x| x * x.max(1e-12).ln()).sum::<f64>();
    let v: Vec<Vec<f64>> = lab.dynamic(layers::channels()[1].1).iter().zip(&lab.lands).map(|(s, _)| s.iter().map(|x| x.var).collect()).collect();
    let signals = ["entropy", "filter doubt", "channels disagree", "trees disagree with the line", "v0 disagrees", "season progress", "squad value unknown", "expected goals"];
    let sig: Vec<Vec<f64>> = lab.keys.iter().enumerate().map(|(i, k)| {
        let gap = |a: &[f64; 2], c: &[f64; 2]| (a[0] - c[0]).abs() + (a[1] - c[1]).abs();
        vec![entropy(&now.j[i].p), v[k.land][k.at], gap(&b.ch[0][i], &b.ch[1][i]), gap(&rates[i], &b.rates[i]), gap(&rates[i], &refer[k.land][k.at].rates), b.f[i][0][11], b.f[i][0][0].is_nan() as u8 as f64, rates[i][0].exp() + rates[i][1].exp()]
    }).collect();
    println!("| Signal known beforehand | excess 1X2 loss, highest fifth minus lowest fifth (95%) | squared error beyond p(1-p), same |\n|---|---|---|");
    let excess = |i: usize| now.j[i].log_loss() - entropy(&now.j[i].p);
    let square = |i: usize| (0..3).map(|k| { let p = now.j[i].p[k]; ((now.j[i].result == k) as u8 as f64 - p).powi(2) - p * (1.0 - p) }).sum::<f64>();
    let outer: Vec<usize> = (0..lab.keys.len()).filter(|i| lab.keys[*i].outer).collect();
    let fifth = |s: &dyn Fn(usize) -> f64, y: &dyn Fn(usize) -> f64| {
        let mut o = outer.clone();
        o.sort_by(|a, b| s(*a).total_cmp(&s(*b)));
        let n = o.len() / 5;
        let part = |v: &[usize]| grouped(v.iter().map(|i| (lab.keys[*i].group, y(*i))));
        let (lo, hi) = (part(&o[..n]), part(&o[o.len() - n..]));
        let (d, se) = (hi.0 - lo.0, (hi.1.powi(2) + lo.1.powi(2)).sqrt());
        format!("{d:+.4} [{:+.4}, {:+.4}]", d - 1.96 * se, d + 1.96 * se)
    };
    for (c, name) in signals.iter().enumerate() {
        println!("| {name} | {} | {} |", fifth(&|i| sig[i][c], &excess), fifth(&|i| sig[i][c], &square));
    }
    // All signals together, learned on earlier seasons only.
    let k = signals.len();
    let mut said = vec![0.0; lab.keys.len()];
    for season in layers::FIRST_OUTER..=lab.last {
        let (mut x, mut y) = (vec![], vec![]);
        for i in (0..lab.keys.len()).filter(|i| lab.keys[*i].season < season) {
            x.push(1.0);
            x.extend(&sig[i]);
            y.push(excess(i));
        }
        let w = crate::glm::fit(crate::glm::Link::Identity, &x, k + 1, &y, &vec![0.0; y.len()], &vec![1.0; y.len()], 200.0);
        for i in (0..lab.keys.len()).filter(|i| lab.keys[*i].season == season) {
            said[i] = w[0] + sig[i].iter().zip(&w[1..]).map(|(a, b)| a * b).sum::<f64>();
        }
    }
    println!("| all together, learned on earlier seasons | {} | {} |", fifth(&|i| said[i], &excess), fifth(&|i| said[i], &square));
}

/// Trees, the recurrent network, and ways of combining them with the context layer.
pub fn learners(copies: u64) {
    let t = std::time::Instant::now();
    let mut lab = Lab::new();
    let (read, _) = reading(&lab);
    let read = layers::tried(&lab, &read, -0.05);
    let b = base(&lab);
    let plain = layers::tried(&lab, &b.rates, -0.05);
    Lab::head();
    lab.row("context layer, one regression with the strengths", "reading layer", &read, &plain);
    lab.levels("context layer", &plain);
    let x: Vec<[Vec<f32>; 2]> = (0..lab.keys.len()).map(|i| [0, 1].map(|s| layers::learner_row(&lab, &b.rates, &b.ch, &b.f, i, s))).collect();
    let shape = crate::experts::trees::Config::default();
    let tr = layers::trees(&lab, &b.rates, &x, shape, 2).0;
    let tr_t = layers::tried(&lab, &tr, -0.05);
    lab.row("trees on top", "context layer", &plain, &tr_t);
    let deep = layers::trees(&lab, &b.rates, &x, crate::experts::trees::Config { trees: 300, depth: 4, min_leaf: 600.0, ridge: 120.0, ..shape }, 2).0;
    let deep_t = layers::tried(&lab, &deep, -0.05);
    lab.row("deeper, slower trees on top", "context layer", &plain, &deep_t);
    eprintln!("trees {:?}", t.elapsed());
    let sq = layers::sequence(&lab, &b.rates, &x, copies);
    let sq_t = layers::tried(&lab, &sq, -0.05);
    lab.row(&format!("recurrent network on top, {copies} copies"), "context layer", &plain, &sq_t);
    eprintln!("network {:?}", t.elapsed());
    for (name, m) in [("average of context layer and trees", vec![&b.rates, &tr]), ("average of context layer and network", vec![&b.rates, &sq]), ("average of trees and network", vec![&tr, &sq])] {
        let a = layers::tried(&lab, &layers::average(&m), -0.05);
        lab.row(name, "context layer", &plain, &a);
    }
    // Situation: constant, early season, squad value known, gap between the sides, share of missing players.
    let sit: Vec<Vec<f64>> = (0..lab.keys.len()).map(|i| {
        let f = &b.f[i];
        let z = |v: f64| if v.is_finite() { v } else { 0.0 };
        vec![1.0, (-3.0 * f[0][11]).exp(), f[0][0].is_finite() as u8 as f64, (b.rates[i][0] - b.rates[i][1]).abs(), 4.0 * (z(f[0][2]) + z(f[1][2]))]
    }).collect();
    let (g, w) = layers::gate(&lab, &[&b.rates, &tr, &sq], &sit, 30.0);
    let g_t = layers::tried(&lab, &g, -0.05);
    lab.row("situation gate over the three", "context layer", &plain, &g_t);
    eprintln!("gate {w:.2?}  {:?}", t.elapsed());
    lab.levels("gate", &g_t);
}

/// Layer "context": each group of facts on top of the reading layer.
pub fn facts() {
    let t = std::time::Instant::now();
    let mut lab = Lab::new();
    let book = lab.book();
    eprintln!("book {:?}", t.elapsed());
    let back = crate::facts::learn_back(&book, &[0, 2, 3, 4, 5], 2024);
    for (i, g) in crate::facts::MISSED.iter().enumerate() {
        println!("regular {g}: in the next squad {:.3} (n {})", back.after[i], back.n[i]);
    }
    println!("banned by our reading of the rules: in the next squad {:.3} (n {})", back.banned, back.n[6]);
    for l in [0, 2, 3, 4, 5] {
        let b = crate::facts::learn_back(&book, &[l], 2024);
        println!("  {}: banned still in squad {:.3} (n {})", lab.lands[l].name, b.banned, b.n[6]);
    }
    let f = crate::facts::build(&lab, &book).0;
    eprintln!("facts {:?}", t.elapsed());
    for (c, name) in crate::facts::NAMES.iter().enumerate() {
        let v: Vec<f64> = f.iter().flatten().map(|s| s[c]).filter(|x| x.is_finite()).collect();
        println!("{name}: known {:.2}, mean {:.3}, max {:.2}", v.len() as f64 / f.len() as f64 / 2.0, mean(&v), v.iter().fold(f64::MIN, |a, b| a.max(*b)));
    }
    let (base, _) = reading(&lab);
    let plain = layers::tried(&lab, &base, -0.05);
    lab.levels("reading layer", &plain);
    Lab::head();
    let sets: [(&str, &[usize]); 10] = [
        ("squad value", &[0]), ("banned players", &[1]), ("likely missing players", &[2]), ("likely missing goals", &[3]), ("short rest", &[4]),
        ("European matches either side", &[5, 6]), ("matches in 28 days", &[7]), ("new manager", &[8]), ("promoted, early season", &[9]), ("nothing to play for", &[10]),
    ];
    if std::env::args().nth(2).is_some() {
    for (name, take) in sets {
        // Home and away may respond differently, so each side has its own weight when at home.
        let row = |i: usize, s: usize| take.iter().flat_map(|c| [f[i][s][*c], f[i][1 - s][*c]]).collect::<Vec<f64>>();
        let (r, w) = layers::regress(&lab, &base, 2 * take.len(), &row, 20.0, 0.97);
        let x = layers::tried(&lab, &r, -0.05);
        lab.row(name, "reading layer", &plain, &x);
        eprintln!("   own, their: {:.4?}", &w.last().unwrap().b[1..]);
        // Only the matches the fact can change.
        let on: Vec<usize> = (0..lab.keys.len()).filter(|i| lab.keys[*i].outer && take.iter().any(|c| f[*i].iter().any(|s| s[*c].is_finite() && s[*c].abs() > 0.05))).collect();
        let (g, se) = grouped(on.iter().map(|i| (lab.keys[*i].group, x.j[*i].exact_loss() - plain.j[*i].exact_loss())));
        eprintln!("   where it applies: n {}, {g:+.5} [{:+.5}, {:+.5}]", on.len(), g - 1.96 * se, g + 1.96 * se);
    }
    }
    let known = |i: usize| f[i][0][0].is_finite() as u8 as f64;
    type Row<'a> = Box<dyn Fn(usize, usize) -> Vec<f64> + Sync + 'a>;
    let pair = |i: usize, s: usize, take: &[usize]| take.iter().flat_map(|c| [f[i][s][*c], f[i][1 - s][*c]]).collect::<Vec<f64>>();
    let sets: Vec<(&str, usize, Row)> = vec![
        ("value, missing players, stakes", 6, Box::new(|i, s| pair(i, s, &[0, 2, 10]))),
        ("the three, strengths reweighed where value is known", 8, Box::new(|i, s| { let mut v = pair(i, s, &[0, 2, 10]); v.extend([known(i) * base[i][s], known(i) * base[i][1 - s]]); v })),
        ("the three, value stronger early", 8, Box::new(|i, s| { let mut v = pair(i, s, &[0, 2, 10]); let e = (-3.0 * f[i][0][11]).exp(); v.extend([e * f[i][s][0], e * f[i][1 - s][0]]); v })),
        ("all facts", 20, Box::new(|i, s| pair(i, s, &[0, 1, 2, 4, 5, 6, 7, 8, 9, 10]))),
    ];
    for (name, k, row) in sets {
        let (r, w) = layers::regress(&lab, &base, k, &*row, 20.0, 0.97);
        let x = layers::tried(&lab, &r, -0.05);
        lab.row(name, "reading layer", &plain, &x);
        lab.levels(name, &x);
        eprintln!("   {:.4?}", &w.last().unwrap().b[1..]);
    }
}

pub fn run(settings_tried: usize) {
    let t = std::time::Instant::now();
    let mut lab = Lab::new();
    eprintln!("loaded {:?}; {} matches to choose on, {} judged", t.elapsed(), lab.keys.len(), lab.keys.iter().filter(|k| k.outer).count());
    let v0 = lab.all(&lab.reference());
    eprintln!("reference {:?}", t.elapsed());
    let list = settings(settings_tried);
    let tried: Vec<Tried> = list.par_iter().map(|c| lab.all(&lab.dynamic(*c))).collect();
    eprintln!("settings {:?}", t.elapsed());
    let (best, chosen) = lab.nested(&tried);
    lab.levels("v0", &v0);
    lab.levels("v1 settings", &tried[0]);
    lab.levels("nested settings", &best);
    Lab::head();
    lab.row("v1 model, unchanged", "v0", &v0, &tried[0]);
    lab.row("v1 model, settings chosen on earlier seasons of all countries", "v1 model", &tried[0], &best);
    let mut y: Vec<_> = chosen.into_iter().collect();
    y.sort();
    println!("chosen: {:?}", y);
    println!("{:?}", list[y.last().unwrap().1]);
    let last: HashMap<u16, usize> = y.iter().copied().collect();
    // Rates of the nested choice, season by season.
    let used: Vec<usize> = { let mut u: Vec<usize> = last.values().copied().collect(); u.sort(); u.dedup(); u };
    let runs: HashMap<usize, layers::Rates> = used.iter().map(|o| (*o, layers::pick(&lab, &lab.dynamic(list[*o])))).collect();
    let base: layers::Rates = lab.keys.iter().enumerate().map(|(i, k)| runs[&last[&k.season]][i]).collect();
    let refer = layers::pick(&lab, &lab.reference());
    let ch = layers::six(&lab);
    let fixed = layers::tried(&lab, &base, -0.05);
    // 1. level and spread only
    let (cal, w) = layers::regress(&lab, &base, 2, &|i, s| vec![base[i][s], base[i][1 - s]], 20.0, 0.97);
    println!("level and spread {:.3?}", w.last().unwrap().b);
    let cal = layers::tried(&lab, &cal, -0.05);
    lab.row("level and spread learned", "settings", &fixed, &cal);
    // 2. all channels
    for (name, take) in [("goals channels", vec![0, 1]), ("goals and on target", vec![0, 1, 2, 3]), ("six channels", (0..6).collect::<Vec<_>>())] {
        for extra in [false, true] {
            let row = |i: usize, s: usize| { let mut v = vec![base[i][s], base[i][1 - s]]; for c in &take { v.extend([ch[*c][i][s], ch[*c][i][1 - s]]); } if extra { v.extend([refer[i][s], refer[i][1 - s]]); } v };
            let k = 2 + 2 * take.len() + 2 * extra as usize;
            let (r, w) = layers::regress(&lab, &base, k, &row, 20.0, 0.97);
            println!("{:.3?}", w.last().unwrap().b);
            let t = layers::tried(&lab, &r, -0.05);
            lab.row(&format!("{name}{}", if extra { " and v0" } else { "" }), "level and spread", &cal, &t);
            lab.levels(name, &t);
        }
    }
}
