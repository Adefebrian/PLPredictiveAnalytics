//! AUDIT: dumps of every walk-forward forecast, for scoring outside the engine.
use crate::data::{Dataset, sealed};
use crate::experts::dynamic::Config;
use crate::lab::{Lab, fitted_model, lands_until};
use crate::score::Grid;
use crate::util::date_string;
use std::io::Write;

fn out(name: &str) -> std::io::BufWriter<std::fs::File> {
    let dir = crate::data::root().join("audit/results/dumps");
    std::fs::create_dir_all(&dir).unwrap();
    std::io::BufWriter::new(std::fs::File::create(dir.join(name)).unwrap())
}

pub fn run(a: &[String]) {
    match a[0].as_str() {
        "dump" => dump(&a[1], &a[2]),
        "replays" => crate::coverage::audit_dump(&a[1], a.get(2).and_then(|n| n.parse().ok()).unwrap_or(4000)),
        "values" => crate::world::audit_values(),
        x => panic!("no audit part {x}"),
    }
}

/// The lab as it was for the release, or with the second exam opened (spent since 26 December).
pub fn lab(which: &str) -> Lab {
    match which {
        "release" => Lab::release(),
        "open" => { sealed::open(); Lab::of(lands_until(Dataset::load().without_exam(), 2025), 2025) }
        "dev" => Lab::new(),
        x => panic!("no lab {x}"),
    }
}

fn dump(which: &str, name: &str) {
    let lab = lab(which);
    let (model, context, facts) = fitted_model(&lab);
    let (v0, v1) = (lab.reference(), lab.dynamic(Config::chances()));
    let ch: Vec<_> = crate::layers::channels().iter().map(|c| lab.dynamic(c.1)).collect();
    let mut w = out(&format!("{name}.csv"));
    writeln!(w, "land,season,comp,date,home,away,hg,ag,mw,outer,v0h,v0a,v0rho,v1h,v1a,slowh,slowa,fasth,fasta,ctxh,ctxa,v2h,v2a,rho,width,valh,vala,lefth,lefta,p1,px,p2,exact").unwrap();
    for (i, k) in lab.keys.iter().enumerate() {
        let (l, s) = (&lab.lands[k.land], lab.slate(k));
        let (a, b, c, d) = (&v0[k.land][k.at], &v1[k.land][k.at], &ch[0][k.land][k.at], &ch[1][k.land][k.at]);
        let (z, x, r, f) = (model.shapes[&k.season], context[i], model.rates[i], &facts[i]);
        let g = Grid::of(r[0].exp(), r[1].exp(), z);
        let p = g.outcome();
        writeln!(w, "{},{},{},{},{},{},{},{},{},{},{:.9},{:.9},{:.6},{:.9},{:.9},{:.6},{:.6},{:.6},{:.6},{:.9},{:.9},{:.9},{:.9},{},{},{:.4},{:.4},{:.4},{:.4},{:.9},{:.9},{:.9},{:.9}",
            k.land, k.season, s.f.comp, date_string(s.f.date), l.d.clubs.name(s.f.home).replace(',', " "), l.d.clubs.name(s.f.away).replace(',', " "), s.score.0, s.score.1, s.f.mw, k.outer as u8,
            a.rates[0], a.rates[1], a.rho, b.rates[0], b.rates[1], c.rates[0], c.rates[1], d.rates[0], d.rates[1], x[0], x[1], r[0], r[1], z.rho, z.width, f[0][0], f[1][0], f[0][10], f[1][10], p[0], p[1], p[2], g.at(s.score.0 as usize, s.score.1 as usize)).unwrap();
    }
    w.flush().unwrap();
    println!("{} matches", lab.keys.len());
}

pub fn file(name: &str) -> std::io::BufWriter<std::fs::File> { out(name) }
