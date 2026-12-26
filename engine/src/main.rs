// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
mod able;
mod agree;
mod appear;
mod awards;
mod backtest;
mod offside;
mod clubs;
mod context;
mod coverage;
mod craft;
mod data;
mod deadball;
mod elsewhere;
mod sheet;
mod unseen;
mod unseen_men;
mod untested;
mod events;
mod exam;
mod exam2;
mod experts;
mod gate;
mod goal3;
mod facts;
mod glm;
mod hands;
mod heads;
mod health;
mod ideas;
mod nodes;
mod calib;
mod centre;
mod officials;
mod tape;
mod third;
mod history;
mod impact;
mod inplay;
mod journey;
mod linalg;
mod lab;
mod layers;
mod ledger;
mod lineups;
mod live;
mod liverun;
mod market_value;
mod matchstats;
mod model;
mod moves;
mod metrics;
mod outlook;
mod pitch;
mod race;
mod ratings;
mod release;
mod roster;
mod score;
mod season;
mod shape;
mod shares;
mod trials;
mod stack;
mod stop;
mod subs;
mod tempo;
mod util;
mod whereabouts;
mod world;
mod worth;
mod xi;

use data::{CH, Dataset, PL};

fn main() {
    rayon::ThreadPoolBuilder::new().num_threads(std::env::var("ENGINE_THREADS").ok().and_then(|n| n.parse().ok()).unwrap_or(8usize).clamp(1, 8)).build_global().unwrap();
    let args: Vec<String> = std::env::args().skip(1).collect();
    let t = std::time::Instant::now();
    match args.first().map(String::as_str) {
        Some("tune-dynamic") => backtest::tune_dynamic(&Dataset::load().without_exam(), args.get(1).is_some_and(|a| a == "shots")),
        Some("experts") => {
            let d = Dataset::load().without_exam();
            let worth = market_value::Worth::load(&d.clubs);
            eprintln!("loaded {:?}", t.elapsed());
            let k = stack::run(&d, &worth);
            eprintln!("experts {:?}", t.elapsed());
            let rows = gate::rows(&k.slate, &k.context, &k.said, stack::CHANCES);
            let all = [stack::GOALS, stack::CHANCES, stack::ELO, stack::TREES, stack::SEQUENCE, stack::REFERENCE];
            let mean: Vec<backtest::Said> = rows.iter().map(|r| backtest::Said { rates: [0, 1].map(|s| all.iter().map(|e| r.rates[*e][s]).sum::<f64>() / all.len() as f64), rho: -0.05, var: 0.0 }).collect();
            let run = |e: &[usize], c: gate::Config| gate::walk_forward(&k.slate, &rows, e, c, stack::FIRST);
            let fixed = run(&all, gate::Config { context: false, ..Default::default() });
            let gated = run(&all, gate::Config::default());
            let best = run(&[stack::CHANCES], gate::Config { context: false, ..Default::default() });
            println!("{}", gated.1.describe(&k.names));
            for (name, comp) in [("Premier League", PL), ("Championship", CH)] {
                println!("{name}");
                let r = backtest::judge(&k.slate, &k.said[stack::REFERENCE], comp);
                for (n, v) in k.names.iter().zip(&k.said).chain([(&"plain average", &mean), (&"chances, calibrated", &best.0), (&"fixed weights", &fixed.0), (&"context gate", &gated.0)]) {
                    backtest::line(n, &backtest::judge(&k.slate, v, comp), &r);
                }
                let g = backtest::judge(&k.slate, &gated.0, comp);
                for (n, v) in [("gate v fixed weights", &fixed.0), ("gate v chances cal.", &best.0), ("gate v plain average", &mean)] {
                    let (d, lo, hi) = metrics::paired(&backtest::judge(&k.slate, v, comp), &g, metrics::Judged::log_loss);
                    println!("{n:<26} dll {d:+.5} [{lo:+.5}, {hi:+.5}]");
                }
            }
        }
        Some("ladder") => {
            let d = Dataset::load().without_exam();
            let worth = market_value::Worth::load(&d.clubs);
            let k = stack::run(&d, &worth);
            let j = |v: &[backtest::Said]| backtest::judge_all(&k.slate, v);
            println!("| Candidate | Champion it met | 1X2 log loss change (95%) | Exact-score change (95%) | Decision |\n|---|---|---|---|---|");
            let mut l = metrics::Ladder::new("reference (v0)", j(&k.said[stack::REFERENCE]));
            l.challenge("cross-division Elo", j(&k.said[stack::ELO]));
            l.challenge("dynamic strengths, goals", j(&k.said[stack::GOALS]));
            l.challenge("dynamic strengths, chances", j(&k.said[stack::CHANCES]));
            // Tried and rejected in the same way, then removed from the code: half weight on matches
            // with a red card, and a home edge of each club's own. See docs/model/candidates.md.
            l.challenge("trees over context", j(&k.said[stack::TREES]));
            let base = [&k.said[stack::CHANCES], &k.said[stack::GOALS], &k.said[stack::REFERENCE], &k.said[stack::ELO]];
            let made = stack::made(&d);
            l.challenge("trees learning from chances too", j(&stack::run_trees(&k.slate, &k.context, &base, Default::default(), Some(&made), false)));
            l.challenge("neural sequence ensemble", j(&k.said[stack::SEQUENCE]));
            let rows = gate::rows(&k.slate, &k.context, &k.said, stack::CHANCES);
            for (n, e, c) in [
                ("chances, calibrated", vec![stack::CHANCES], gate::Config { context: false, ..Default::default() }),
                ("trees, calibrated", vec![stack::TREES], gate::Config { context: false, ..Default::default() }),
                ("fixed blend of five", vec![stack::CHANCES, stack::GOALS, stack::ELO, stack::TREES, stack::SEQUENCE], gate::Config { context: false, ..Default::default() }),
                ("context gate over five", vec![stack::CHANCES, stack::GOALS, stack::ELO, stack::TREES, stack::SEQUENCE], gate::Config::default()),
                ("context gate, loose", vec![stack::CHANCES, stack::GOALS, stack::ELO, stack::TREES, stack::SEQUENCE], gate::Config { ridge: 2.0, ..Default::default() }),
            ] {
                l.challenge(n, j(&gate::walk_forward(&k.slate, &rows, &e, c, stack::FIRST).0));
            }
            println!("champion: {}, {} rejections in a row", l.champion.0, l.rejected_in_a_row);
        }
        Some("seasons") => coverage::run(args.get(1).and_then(|n| n.parse().ok()).unwrap_or(1000)),
        Some("craft") => {
            let d = Dataset::load().without_exam();
            let s = backtest::slate(&d, 2011);
            let book = lab::Lab::new().book();
            trials::run(&d, &book, &s, &backtest::run_dynamic(&d, &s, experts::dynamic::Config::chances()));
        }
        Some("tempo") => tempo::audit(),
        Some("season-widths") => { let d = Dataset::load(); let today = d.last_day() + 1; release::widths(&world::World::learn(d, today)) }
        Some("widths") => {
            let (w, b) = rayon::join(events::wyscout, events::statsbomb);
            let d = Dataset::load().without_exam();
            let s = backtest::slate(&d, stack::FIRST);
            let said = backtest::run_dynamic(&d, &s, experts::dynamic::Config::chances());
            let red = inplay::Reactions::learn(&s, &said, &inplay::moments(&d), |_| true).red_cost();
            let squads = history::premier_squads(&d.clubs);
            appear::audit("Wyscout 2017/18", 2017, &w, &d, &s, &said, &squads, red);
            appear::audit("StatsBomb 2015/16", 2015, &b, &d, &s, &said, &squads, red);
        }
        Some("offside") => {
            let d = Dataset::load().without_exam();
            let s = backtest::slate(&d, 2011);
            let (w, b) = rayon::join(events::wyscout, events::statsbomb);
            offside::audit(&d, &w, &b, &s, &backtest::run_dynamic(&d, &s, experts::dynamic::Config::chances()));
        }
        Some("deadball") => {
            let d = Dataset::load().without_exam();
            let s = backtest::slate(&d, 2011);
            let said = backtest::run_dynamic(&d, &s, experts::dynamic::Config::chances());
            let before = s.iter().zip(&said).filter(|(x, _)| x.f.comp == PL).map(|(x, y)| ((x.f.season, x.f.home, x.f.away), y.rates)).collect();
            let (w, b) = rayon::join(events::wyscout, events::statsbomb);
            deadball::audit(&d, [(&b, 2015), (&w, 2017)], &lab::Lab::release().book(), &craft::hits(), &before);
        }
        Some("elsewhere") => elsewhere::run(),
        Some("agree-sheet") => agree::sheeted(args.get(1).expect("a folder")),
        Some("unseen") => unseen::run(None, args.get(1).and_then(|n| n.parse().ok()).unwrap_or(4)),
        Some("untested-men") => untested::men(),
        Some("untested-level") => untested::level(),
        Some("untested") => untested::audit(),
        Some("unseen-men") => unseen_men::run(None),
        Some("unseen-men-dealt") => unseen_men::run(Some(args.get(1).and_then(|n| n.parse().ok()).unwrap_or(1))),
        Some("unseen-dealt") => unseen::run(Some(args.get(1).and_then(|n| n.parse().ok()).unwrap_or(1)), 0),
        Some("sheet-weights") => sheet::freeze(),
        Some("sheet-proof") => sheet::proof(args.get(1).and_then(|n| n.parse().ok()).unwrap_or(2024)),
        Some("team-sheet") => sheet::run(args.get(1).expect("the live log"), args.get(2).expect("a file with the elevens"), args.get(3).expect("a folder below data/processed")),
        Some("elsewhere-summer") => elsewhere::standing(),
        Some("nodes") => nodes::audit(),
        Some("lineup-weights") => nodes::freeze(),
        Some("third") => third::audit(),
        Some("calib") => calib::audit(),
        Some("goal3") if args.get(1).is_some_and(|a| a == "now") => goal3::now(),
        Some("goal3") => goal3::audit(args.get(1).map_or("all", |s| s.as_str())),
        Some("referee") => officials::audit(),
        Some("clock") => { let d = Dataset::load(); let today = d.last_day() + 1; inplay::clock_audit(&world::World::learn(d, today)) }
        Some("ideas") => ideas::audit(),
        Some("heads") => heads::audit(),
        Some("subs") => {
            let d = Dataset::load();
            let today = d.last_day() + 1;
            let (w, b) = rayon::join(|| world::World::learn(d, today), || lab::Lab::release().book());
            subs::audit(&b, &w);
        }
        Some("able") => {
            // Who can play: the published moves, and the men with the lowest and most uneven chances.
            let d = Dataset::load();
            let today = d.last_day() + 1;
            let w = world::World::learn(d, today);
            println!("back from a loan: {:.3?}; the tenth most likely to leave {:.3}", w.able.know.back, w.able.know.stay.high);
            let line = |i: usize| {
                let (p, one) = (&w.roster.players[i], &w.able.men[i]);
                let rules = if p.comp == data::PL { &w.dated.out } else { &w.totals.out };
                let next = w.able.next(p, i, rules);
                let club = &w.roster.by_club[&p.club];
                let at = |k: usize, fit: bool| w.chances(p.club, club, k as f64 + 1.0, w.able.left[&p.club][k], fit)[club.iter().position(|x| *x == i).unwrap()].0;
                println!("   {:<24} {:<22} missed {:?} left {} senior {} record {:?} leaves {:.3} next {:.2?} hurt {:.2} {:.3} starts next {:.2} (without injuries {:.2}), 9th {:.2} ({:.2})", p.name, w.d.clubs.name(p.club), p.so_far.and_then(|s| s.missed), p.left, one.senior, one.injury, one.leaves, next.iter().step_by(3).collect::<Vec<_>>(), one.any, one.long, at(0, true), at(0, false), at(8, true), at(8, false));
            };
            println!("published moves:");
            (0..w.able.men.len()).filter(|i| w.able.men[*i].out.or(w.able.men[*i].back).is_some()).for_each(line);
            println!("on the injury file and not seen since:");
            (0..w.able.men.len()).filter(|i| w.able.men[*i].injury.is_some() && !w.roster.players[*i].left).for_each(line);
        }
        Some("leave") => moves::audit(&lab::Lab::new().book(), &health::Records::load()),
        Some("agree") => agree::run(args.get(1).map_or("data/forecast/v3.1", |s| s.as_str())),
        Some("season-centre") => calib::centred(),
        Some("season-doubt") => calib::doubt(),
        Some("own-rate") => race::own_rate(),
        Some("elevens") => xi::judge(),
        Some("moods") => {
            let d = Dataset::load().without_exam();
            let s = backtest::slate(&d, stack::FIRST);
            matchstats::moods(&d, &s, &backtest::run_dynamic(&d, &s, experts::dynamic::Config::chances()), args.get(1).is_some());
        }
        Some("minutes") => { tempo::bookings(); subs::english(&lab::Lab::new().book()) }
        Some("totals") => goal3::registered(),
        Some("rates") => calib::rates(),
        Some("sheet") => calib::sheet(),
        Some("state") => goal3::state(),
        Some("finish") => shares::finish(),
        Some("own-doubt") => race::own_doubt(),
        Some("starts") => { let lab = lab::Lab::new(); health::starts(&lab.book()) }
        Some("health") => {
            health::audit(&lab::Lab::new().book());
            if std::env::args().nth(2).is_some() { race::health() }
        }
        Some("pace") => {
            let d = Dataset::load();
            let today = d.last_day() + 1;
            let clock = std::time::Instant::now();
            let w = world::World::learn(d, today);
            println!("everything learned from scratch: {:?}", clock.elapsed());
            journey::pace(&w);
        }
        Some("awards") => { awards::learn(&Dataset::load(), &lab::Lab::release().book(), true); }
        Some("hands") => {
            // The set-piece layer for one club's next match, for a look by eye.
            let d = Dataset::load();
            let today = d.last_day() + 1;
            let w = world::World::learn(d, today);
            let (x, y) = rayon::join(events::wyscout, events::statsbomb);
            let c = hands::Craft::learn(&w, [&x, &y]);
            c.describe();
            let plans = w.plans();
            for name in &args[1..] {
                let club = w.d.clubs.get(name).expect("club");
                let p = plans.iter().find(|p| p.f.home == club || p.f.away == club).unwrap();
                let s = (p.f.away == club) as usize;
                let h = c.side(&w, p, s);
                let mut v: Vec<usize> = (0..h.len()).collect();
                v.sort_by(|a, b| p.who[s][*b].start.total_cmp(&p.who[s][*a].start));
                println!("{name}: opponents' bookings x{:.2}, headed share of goals and shots {:.3?}", c.against(club), c.heads(p, s, &h));
                for i in v.into_iter().take(16) {
                    let m = &w.roster.players[p.squad[s][i]];
                    println!("   {:<24} start {:.2} goals {:.2?} headed {:.2} far {:.2} takes corner {:.2} free kick {:.2} penalty {:.2} set help {:.2} second yellow {:.2}", m.name, p.who[s][i].start, h[i].goals, h[i].headed(), h[i].from_far(), h[i].takes[0], h[i].takes[1], h[i].takes[2], h[i].set_help, h[i].second);
                }
            }
        }
        Some("inplay") => {
            let d = Dataset::load().without_exam();
            let s = backtest::slate(&d, stack::FIRST);
            inplay::audit(&d, &s, &backtest::run_dynamic(&d, &s, experts::dynamic::Config::chances()));
        }
        Some("stats") => {
            let d = Dataset::load().without_exam();
            let s = backtest::slate(&d, stack::FIRST);
            matchstats::audit(&d, &s, &backtest::run_dynamic(&d, &s, experts::dynamic::Config::chances()), 2019..=2024);
        }
        Some("players") => {
            shares::audit();
            let d = Dataset::load().without_exam();
            let games: Vec<_> = history::premier_squads(&d.clubs).into_iter().filter(|g| g.season < data::EXAM).collect();
            println!("{} club line-ups", games.len());
            lineups::audit(&lab::Lab::new().book(), 2019);
            for what in ["goals", "assists"] {
                impact::rest_of_season(&games, what);
            }
            let s = backtest::slate(&d, stack::FIRST);
            impact::audit(&games, &market_value::Worth::load(&d.clubs), &s, &backtest::run_dynamic(&d, &s, experts::dynamic::Config::chances()));
        }
        Some("forecast") => {
            let d = Dataset::load();
            let today = d.last_day() + 1;
            let w = world::World::learn(d, today);
            // A second word is a folder for a trial run.
            if let Some(x) = args.get(2) { release::TRIAL.set(x.clone()).unwrap() }
            release::run(&w, &lab::Lab::release().book(), args.get(1).and_then(|n| n.parse().ok()).unwrap_or(200_000));
            agree::credits(args.get(2).map_or("data/forecast/v3.1", |s| s.as_str()));
        }
        Some("journeys") => {
            let d = Dataset::load();
            let today = d.last_day() + 1;
            let w = world::World::learn(d, today);
            let n = |i: usize, or: usize| args.get(i).and_then(|n| n.parse().ok()).unwrap_or(or);
            journey::check(&w, n(1, 40), n(2, 5000));
        }
        Some("live-past") => live::past(),
        Some("live-sizes") => live::sizes(),
        Some("live-replay") => liverun::replay(),
        Some("live-base") => liverun::base(args.get(1).expect("name of the base, such as v3.1")),
        Some("live-run") => liverun::run(args.get(1).expect("name of the base"), args.get(2).expect("name of the log"), args.get(3).map(|s| s.as_str()), args.get(4).and_then(|n| n.parse().ok()).unwrap_or(200_000)),
        Some("ledger-test") => ledger::test(args.get(1).expect("the ledger file")),
        Some("ledger") => ledger::write(args.get(1).map_or("data/forecast/v3", |s| s.as_str()), args.get(2).map(|s| s.as_str())),
        Some("bans") => facts::bans(&lab::Lab::new().book()),
        Some("whereabouts") => whereabouts::audit(),
        Some("squads-effect") => world::squads_effect(),
        Some("suspended") => lineups::audit(&lab::Lab::new().book(), 2024),
        Some("races") => race::run(),
        Some("race-power") => race::sharper(),
        // The word "open" unseals the second exam. It was meant to be typed once.
        Some("exam2") => exam2::run(args.get(1).is_some_and(|a| a == "open"), 2000),
        Some("yardstick") => exam::yardstick(),
        Some("lab") => lab::run(args.get(1).and_then(|n| n.parse().ok()).unwrap_or(60)),
        Some("learners") => lab::learners(args.get(1).and_then(|n| n.parse().ok()).unwrap_or(3)),
        Some("shape") => lab::shape(),
        Some("strict") => lab::strict(),
        Some("whole") => lab::whole(),
        Some("verdict") => lab::verdict(),
        Some("facts") => lab::facts(),
        Some("outlook") => {
            let d = Dataset::load();
            let today = d.last_day() + 1;
            let w = world::World::learn(d, today);
            eprintln!("learned {:?}", t.elapsed());
            let plans = w.plans();
            eprintln!("plans {:?}", t.elapsed());
            let sims = args.get(1).and_then(|n| n.parse().ok()).unwrap_or(20_000);
            for comp in [PL, CH] {
                let v = outlook::simulate(&w, comp, &plans, sims, 1);
                eprintln!("division {:?}", t.elapsed());
                println!("halves move at most {:.4}, on average {:.5}; unreached {:?}", v.halves.0, v.halves.1, v.unreached);
                let z: Vec<f64> = v.crossed.iter().map(|x| x.2).collect();
                let logs: Vec<f64> = v.crossed.iter().map(|x| (x.1 / x.0).ln()).collect();
                println!("leaned against counted, {} chances from {:.1e} to {:.1e}: average gap {:+.2} standard errors, spread {:.2}, beyond two {:.1}%, average ratio {:.3}", z.len(), v.crossed.iter().map(|x| x.0).fold(1.0, f64::min), v.crossed.iter().map(|x| x.0).fold(0.0, f64::max), util::mean(&z), (z.iter().map(|x| x * x).sum::<f64>() / z.len() as f64).sqrt(), 100.0 * z.iter().filter(|x| x.abs() > 2.0).count() as f64 / z.len() as f64, util::mean(&logs).exp());
                for (c, e) in v.events.iter().enumerate() {
                    println!("{:<26} {}", w.d.clubs.name(v.engine.race.clubs[c]), outlook::EVENTS.iter().zip(e).filter(|(_, e)| e.possible).map(|(n, e)| format!("{n} {:.3e}{}", e.p, if e.leaned { "*" } else { "" })).collect::<Vec<_>>().join("  "));
                }
                let mut a: Vec<_> = v.scorers.iter().zip(&v.players).collect();
                a.sort_by(|x, y| y.0.top.p.total_cmp(&x.0.top.p));
                for (x, i) in a.iter().take(8).chain(a.iter().rev().take(2)) {
                    println!("   {} {:.4e} goals {} ", w.roster.players[**i].name, x.top.p, w.roster.players[**i].goals);
                }
            }
        }
        Some("roster") => {
            let d = Dataset::load();
            let today = d.last_day() + 1;
            let r = roster::load(&d, today);
            r.notes.iter().for_each(|n| println!("{n}"));
            for p in r.players.iter().filter(|p| p.so_far.is_none() || p.position.is_none()) {
                println!("   gap: {} ({}) goals {} xg {:.2} position {:?} line-ups {}", p.name, d.clubs.name(p.club), p.goals, p.xg, p.position, p.so_far.is_some());
            }
            if let Some(c) = args.get(1).and_then(|c| d.clubs.get(c)) {
                let w = world::World::learn(d, today);
                let squad = &r.by_club[&c];
                let mut v: Vec<_> = squad.iter().zip(w.chances(c, squad, 1.0, w.able.left[&c][0], true)).map(|(i, e)| (&r.players[*i], e)).collect();
                v.sort_by(|a, b| b.1.0.total_cmp(&a.1.0));
                for (p, (s, e)) in v {
                    println!("{:<26} {:<11} start {s:.4} enter {e:.4} score/90 {:.3} help/90 {:.3} yellow {:.2} red {:.3} lasts {:.2} career {:.0} acts {:.2?} left {}", p.name, p.position.as_deref().unwrap_or("?"), p.score_rate, p.help_rate, p.yellow_rate, p.red_rate, p.lasts, p.career_nineties, p.act_rate, p.left);
                }
            }
        }
        Some("ratings") => {
            let (w, b) = rayon::join(events::wyscout, events::statsbomb);
            let d = Dataset::load().without_exam();
            let s = backtest::slate(&d, stack::FIRST);
            let said = backtest::run_dynamic(&d, &s, experts::dynamic::Config::chances());
            let red = inplay::Reactions::learn(&s, &said, &inplay::moments(&d), |_| true).red_cost();
            println!("a red card costs {red:.2} goals over a full match");
            ratings::audit("Wyscout 2017/18", &w, red);
            ratings::audit("StatsBomb 2015/16", &b, red);
            println!("== forecast ratings: second half of each season, forecast from the first");
            let squads = history::premier_squads(&d.clubs);
            pitch::audit(&d, [(&b, 2015), (&w, 2017)], &s, &said);
            shape::audit(&d.clubs, util::day("2025-07-01").unwrap());
            appear::audit("Wyscout 2017/18", 2017, &w, &d, &s, &said, &squads, red);
            appear::audit("StatsBomb 2015/16", 2015, &b, &d, &s, &said, &squads, red);
        }
        _ => eprintln!("usage: engine <command>\n  release: forecast [seasons], ledger, outlook [seasons], roster [club]\n  match model: lab [settings], facts, learners [copies], shape, whole, strict, verdict, exam2, yardstick\n  seasons and races: seasons [simulations], races, bans\n  matches and players: inplay, stats, players, ratings\n  round one: tune-dynamic [shots], experts, ladder"),
    }
    eprintln!("{:?}", t.elapsed());
}
