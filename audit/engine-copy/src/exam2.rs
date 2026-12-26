//! The second exam: Spain, Germany, Italy and France, 2024/25 and 2025/26. Plan and
//! result: docs/model/exam-log.md. A rehearsal runs the same code on earlier seasons.
use crate::coverage;
use crate::data::{Dataset, sealed};
use crate::experts::dynamic::Config;
use crate::lab::{Lab, fitted_model, grouped, lands_until, p_value};
use crate::layers;
use crate::metrics::{Judged, calibration};
use crate::util::mean;

pub fn run(open: bool, sims: usize) {
    let seasons = if open { [2024, 2025] } else { [2022, 2023] };
    if open {
        sealed::open();
    }
    println!("{}, seasons {seasons:?}", if open { "THE EXAM" } else { "Rehearsal on development seasons" });
    let lab = Lab::of(lands_until(Dataset::load().without_exam(), seasons[1]), seasons[1]);
    let (model, context, facts) = fitted_model(&lab);
    let list = [
        ("v0", lab.all(&lab.reference())),
        ("v1", lab.all(&lab.dynamic(Config::chances()))),
        ("released without trees", layers::released(&lab, &context, &model.shapes)),
        ("released", layers::released(&lab, &model.rates, &model.shapes)),
    ];
    println!("goal counts: {:?}", seasons.map(|y| model.shapes[&y]));
    let of = |f: &dyn Fn(usize) -> bool| -> Vec<usize> { (0..lab.keys.len()).filter(|i| { let k = &lab.keys[*i]; k.land >= 2 && seasons.contains(&k.season) && f(*i) }).collect() };
    let show = |(g, se): (f64, f64)| format!("{g:+.5} [{:+.5}, {:+.5}] p {:.1e}", g - 1.96 * se, g + 1.96 * se, p_value(g / se));
    let all = of(&|_| true);
    println!("{} matches", all.len());
    println!("| Model | exact-score log loss | 1X2 log loss | RPS | Brier | calibration error |\n|---|---|---|---|---|---|");
    for (n, t) in &list {
        let v: Vec<Judged> = all.iter().map(|i| t.j[*i]).collect();
        let m = |f: &dyn Fn(&Judged) -> f64| mean(&v.iter().map(f).collect::<Vec<_>>());
        println!("| {n} | {:.5} | {:.5} | {:.5} | {:.5} | {:.4} |", m(&|j| j.exact_loss()), m(&|j| j.log_loss()), m(&|j| j.rps()), m(&|j| j.brier()), calibration(&v));
    }
    println!("| Matches | n | against | exact-score log loss (95%) | 1X2 log loss (95%) |\n|---|---|---|---|---|");
    let mut slices: Vec<(String, Vec<usize>)> = vec![("all".into(), all.clone())];
    for l in 2..6 {
        slices.push((lab.lands[l].name.into(), of(&|i| lab.keys[i].land == l)));
    }
    for y in seasons {
        slices.push((format!("{y}/{}", (y + 1) % 100), of(&|i| lab.keys[i].season == y)));
    }
    slices.push(("a promoted club plays".into(), of(&|i| facts[i].iter().any(|s| s[9] > 0.0))));
    slices.push(("first quarter of the season".into(), of(&|i| facts[i][0][11] < 0.25)));
    for (name, on) in &slices {
        for (n, t) in &list[..3] {
            let d = |f: fn(&Judged) -> f64| show(grouped(on.iter().map(|i| (lab.keys[*i].group, f(&list[3].1.j[*i]) - f(&t.j[*i])))));
            println!("| {name} | {} | {n} | {} | {} |", on.len(), d(Judged::exact_loss), d(Judged::log_loss));
        }
    }
    coverage::foreign(&lab, &model, &lab.book(), &seasons, sims);
}
