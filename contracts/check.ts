/**
 * Checks a forecast folder against the arithmetic it must obey.
 *   bun contracts/check.ts data/forecast/v0
 */
import { join } from "node:path";
import type {
  Availability,
  Award,
  Bracket,
  FixtureForecast,
  Heatmap,
  MatchReport,
  MatchTimeline,
  PlayerForecast,
  Prob,
  SeasonForecast,
  Squad,
} from "./forecast.ts";

const dir = process.argv[2] ?? "data/forecast/v0";
const load = async <T>(f: string) => (await Bun.file(join(dir, `${f}.json`)).json()) as T;
const [season, fixtures, players, bracket, timelines, squads, heatmaps, reports] = await Promise.all([
  load<SeasonForecast>("season"),
  load<FixtureForecast[]>("fixtures"),
  load<PlayerForecast[]>("players"),
  load<Bracket>("bracket"),
  load<MatchTimeline[]>("timelines"),
  load<Squad[]>("squads"),
  load<Heatmap[]>("heatmaps"),
  load<MatchReport[]>("reports"),
]);

const errors: string[] = [];
const near = (what: string, x: number, want: number, tol = 1e-3) => {
  if (!(Math.abs(x - want) <= tol)) errors.push(`${what}: ${x}, expected ${want}`);
};
const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
const sane = (what: string, q: Prob) => {
  if (!(q.lo <= q.p && q.p <= q.hi && q.lo >= 0 && q.hi <= 1)) errors.push(`${what}: interval ${JSON.stringify(q)}`);
  if (!q.possible && q.p > 0) errors.push(`${what}: impossible but p=${q.p}`);
  if (q.possible && q.p === 0 && q.hi === 0) errors.push(`${what}: possible event shown as zero`);
};

const known = new Set(season.clubs.map((c) => c.slug));
if (known.size !== 44) errors.push(`clubs: ${known.size}, expected 44`);
for (const comp of ["Premier League", "Championship"] as const) {
  const clubs = season.clubs.filter((c) => c.competition === comp);
  const total = (k: "title" | "relegation" | "promotion" | "playoffs") => sum(clubs.map((c) => c.events[k]?.p ?? 0));
  near(`${comp} titles`, total("title"), 1);
  near(`${comp} relegations`, total("relegation"), 3);
  if (comp === "Championship") {
    near("promotions", total("promotion"), 3);
    near("play-off places", total("playoffs"), 6);
  }
  clubs[0]!.positions.forEach((_, i) => near(`${comp} place ${i + 1}`, sum(clubs.map((c) => c.positions[i]!)), 1));
}
for (const c of season.clubs) {
  near(`${c.slug} positions`, sum(c.positions), 1);
  for (const [k, q] of Object.entries(c.events)) {
    sane(`${c.slug} ${k}`, q);
    if (q.possible && q.p === 0) errors.push(`${c.slug} ${k}: still possible, but written off at zero`);
  }
}
for (const f of fixtures) {
  for (const s of [f.home, f.away]) if (!known.has(s)) errors.push(`fixture ${f.id}: unknown club ${s}`);
  if (f.status === "played" ? !f.score : !f.forecast) errors.push(`fixture ${f.id}: missing result or forecast`);
  if (!f.forecast) continue;
  near(`fixture ${f.id} outcomes`, f.forecast.home + f.forecast.draw + f.forecast.away, 1);
  near(`fixture ${f.id} grid`, sum(f.forecast.grid.flat()), 1);
  near(
    `fixture ${f.id} possession`,
    f.forecast.stats.home.possession.mean + f.forecast.stats.away.possession.mean,
    100,
    0.1,
  );
  if (f.forecast.players.some((p) => p.score <= 0 || p.assist <= 0))
    errors.push(`fixture ${f.id}: a player was written off at zero`);
}
for (const p of players) {
  sane(`${p.player} top scorer`, p.top_scorer);
  if (p.top_assist) sane(`${p.player} top assist`, p.top_assist);
  if (p.top_scorer.p === 0 || p.top_assist?.p === 0) errors.push(`${p.player}: race for the award written off at zero`);
  if (p.final_goals.p05 < p.goals) errors.push(`${p.player}: finishes below current goals`);
}
near("promoted trios", sum(bracket.promoted_trios.map((t) => t.p)), 1);
const won = new Map(bracket.ties.map((t) => [t.id, t.example.winner]));
const semis = new Set(
  ["semi-3", "semi-4"].flatMap((id) => {
    const t = bracket.ties.find((x) => x.id === id)!.example;
    return [t.home, t.away];
  }),
);
for (const id of ["eliminator-5v8", "eliminator-6v7"] as const)
  if (!semis.has(won.get(id)!)) errors.push(`bracket: ${id} winner vanished`);
const final = bracket.ties.find((t) => t.id === "final")!.example;
for (const id of ["semi-3", "semi-4"] as const)
  if (![final.home, final.away].includes(won.get(id)!)) errors.push(`bracket: ${id} winner not in final`);
for (const t of timelines) {
  const goals = (s: string) => t.events.filter((e) => e.type === "goal" && e.side === s).length;
  if (goals("home") !== t.score.home || goals("away") !== t.score.away)
    errors.push(`timeline ${t.fixture_id}: events do not add up to the score`);
  for (const e of t.events) {
    // a player who was sent off does nothing afterwards, and two yellows are a red
    if (e.type !== "red") continue;
    if (t.events.some((x) => x.t > e.t && x.player === e.player && x.side === e.side))
      errors.push(`timeline ${t.fixture_id}: ${e.player} plays on after a red card`);
    if (
      e.card === "second yellow" &&
      t.events.filter((x) => x.type === "yellow" && x.player === e.player && x.t <= e.t).length < 1
    )
      errors.push(`timeline ${t.fixture_id}: ${e.player} sent off for a second yellow without a first`);
  }
}
for (const t of timelines) {
  // everybody named in a timeline is on the pitch at that minute
  if (!t.lineups) continue;
  for (const side of ["home", "away"] as const) {
    const men = t.lineups[side],
      first = men.filter((m) => m.on === 0);
    if (first.length !== 11 || first.filter((m) => m.position === "Goalkeeper").length !== 1)
      errors.push(`timeline ${t.fixture_id}: ${side} does not start with eleven men and one goalkeeper`);
    if (men.length > 16) errors.push(`timeline ${t.fixture_id}: ${side} makes more than five substitutions`);
    if (men.some((m) => !(m.on >= 0 && m.on < m.off && m.off <= 90)))
      errors.push(`timeline ${t.fixture_id}: ${side} has a man on for no time`);
  }
  // Drawn ratings: for every man or for none, and nobody commits or suffers less than the events show.
  const all = [...t.lineups.home, ...t.lineups.away];
  if (all.some((m) => m.rating !== undefined))
    for (const m of all)
      if (m.off - m.on >= 1 && !(m.rating! >= 1 && m.rating! <= 10))
        errors.push(`timeline ${t.fixture_id}: ${m.player} has no drawn rating between 1 and 10`);
  if (all.some((m) => m.fouls !== undefined))
    for (const [side, other] of [
      ["home", "away"],
      ["away", "home"],
    ] as const) {
      const total = sum(t.lineups[side].map((m) => m.fouls ?? 0)),
        suffered = sum(t.lineups[other].map((m) => m.fouled ?? 0));
      if (total !== suffered)
        errors.push(
          `timeline ${t.fixture_id}: ${side} commits ${total} fouls but the other side is fouled ${suffered} times`,
        );
      for (const m of t.lineups[other]) {
        const shown = t.events.filter(
          (e) =>
            e.victim === m.player && (e.type === "yellow" || e.type === "red" ? e.side === side : e.side === other),
        ).length;
        if ((m.fouled ?? 0) < shown)
          errors.push(
            `timeline ${t.fixture_id}: ${m.player} is fouled ${shown} times in the events but ${m.fouled} in the line-up`,
          );
      }
      for (const m of t.lineups[side])
        if (
          t.events.some(
            (e) => e.player === m.player && e.side === side && e.victim && (e.type === "yellow" || e.type === "red"),
          ) &&
          !((m.fouls ?? 0) > 0)
        )
          errors.push(`timeline ${t.fixture_id}: ${m.player} is carded for a foul he does not have`);
    }
  const there = (name: string, side: "home" | "away", at: number) =>
    t.lineups![side].some((m) => m.player === name && m.on - 0.01 <= at && at <= m.off + 0.01);
  for (const e of t.events) {
    if (e.own_goal && (e.type !== "goal" || e.assist))
      errors.push(`timeline ${t.fixture_id}: an own goal at ${e.t.toFixed(1)} that is no goal or has a helper`);
    if (
      !there(e.player, e.own_goal ? (e.side === "home" ? "away" : "home") : e.side, e.t) ||
      (e.assist && !there(e.assist, e.side, e.t))
    )
      errors.push(`timeline ${t.fixture_id}: ${e.type} at ${e.t.toFixed(1)} by a man who is not on the pitch`);
    if (e.victim && !there(e.victim, "home", e.t) && !there(e.victim, "away", e.t))
      errors.push(`timeline ${t.fixture_id}: ${e.victim} is fouled at ${e.t.toFixed(1)} while not on the pitch`);
  }
}
for (const t of timelines) {
  // the law of substitutions: five men, three windows and half-time, nobody comes back
  if (!t.subs || !t.lineups) continue;
  for (const side of ["home", "away"] as const) {
    const subs = t.subs[side],
      men = t.lineups[side],
      at = `timeline ${t.fixture_id}: ${side}`;
    if (subs.length > 5) errors.push(`${at} makes ${subs.length} substitutions`);
    if (new Set(subs.filter((s) => s.t !== 45).map((s) => s.t)).size > 3)
      errors.push(`${at} changes in more than three windows`);
    if (new Set(men.map((m) => m.player)).size !== men.length) errors.push(`${at}: a man who went off comes back`);
    if (men.filter((m) => m.on > 0).length !== subs.length)
      errors.push(`${at}: substitutions and line-up do not match`);
    for (const s of subs) {
      const off = men.find((m) => m.player === s.off),
        on = men.find((m) => m.player === s.on);
      if (!off || !on || off.off !== s.t || on.on !== s.t)
        errors.push(`${at}: ${s.on} for ${s.off} does not agree with the line-up`);
      else if (off.position === "Goalkeeper" && on.position !== "Goalkeeper")
        errors.push(`${at}: ${s.on} goes in goal for ${s.off}`);
    }
  }
}
for (const s of squads)
  if (s.eleven.length !== 11 || s.eleven[0]!.position !== "Goalkeeper")
    errors.push(`squad ${s.club}: not a goalkeeper plus ten`);
for (const h of heatmaps) near(`heatmap ${h.subject.id} ${h.action}`, sum(h.cells.flat()), 1);

// Who can play: one chance per league match left, and nobody in a line-up before he arrives or after he has gone.
const able = (await Bun.file(join(dir, "availability.json")).exists())
  ? await load<Availability[]>("availability")
  : [];
const left = new Map<string, string[]>();
for (const f of fixtures)
  if (f.status !== "played")
    for (const c of [f.home, f.away]) left.set(c, [...(left.get(c) ?? []), f.kickoff_utc.slice(0, 10)].sort());
const absent = new Map<string, (date: string) => boolean>();
for (const a of able) {
  const at = `availability ${a.player} (${a.club})`,
    days = left.get(a.club) ?? [];
  if (a.next.length !== days.length) errors.push(`${at}: ${a.next.length} chances for ${days.length} matches left`);
  if (a.next.some((p) => !(p >= 0 && p <= 1))) errors.push(`${at}: a chance outside 0 to 1`);
  if (!(a.hurt.long > 0 && a.hurt.long <= a.hurt.any && a.hurt.any < 1))
    errors.push(`${at}: injury chances out of order`);
  const l = a.leaving,
    b = a.arriving,
    sure = l?.status === "confirmed" || l?.status === "agreed";
  if (l && !(l.chance > 0 && l.chance <= 1 && (sure || l.chance < 1)))
    errors.push(`${at}: a move that is not agreed is treated as certain`);
  if (l && l.status !== "estimated" && !l.source) errors.push(`${at}: a published move without a source`);
  const away = (d: string) => Boolean((sure && l?.last_day && d > l.last_day) || (b?.first_day && d < b.first_day));
  days.forEach((d, i) => {
    if (away(d) && a.next[i] !== 0) errors.push(`${at}: can play on ${d} although he is not there`);
  });
  absent.set(`${a.club}|${a.player}`, away);
}
// One man, one club on one day. Two men of the same name are told apart by their dates of birth.
const named = new Map<string, typeof able>();
for (const a of able) named.set(a.player, [...(named.get(a.player) ?? []), a]);
for (const [name, v] of named)
  v.forEach((a, i) =>
    v.slice(i + 1).forEach((b) => {
      if (a.born && b.born && a.born !== b.born) return;
      const days = (x: typeof a) => new Set((left.get(x.club) ?? []).filter((_, k) => x.next[k]! > 0));
      const other = days(b),
        both = [...days(a)].filter((d) => other.has(d));
      if (both.length) errors.push(`${name}: can play for ${a.club} and ${b.club} on ${both[0]}`);
    }),
  );
// Nobody plays, scores or takes a kick more often than he can play at all.
const can = new Map(able.map((a) => [`${a.club}|${a.player}`, a.next] as const));
for (const r of reports)
  for (const side of ["home", "away"] as const) {
    const f = fixtures.find((x) => x.id === r.fixture_id)!,
      club = f[side],
      k = left.get(club)!.indexOf(f.kickoff_utc.slice(0, 10));
    for (const p of r[side].players) {
      const free = can.get(`${club}|${p.player}`)?.[k];
      if (free === undefined) {
        errors.push(`report ${f.id}: ${p.player} of ${club} is not in availability.json`);
        continue;
      }
      for (const key of ["plays", "starts", "score", "assist", "yellow_card", "red_card"] as const)
        if ((p[key] ?? 0) > free + 1e-4)
          errors.push(
            `report ${f.id}: ${p.player} of ${club}: ${key} ${p[key]} is above his chance to be available, ${free}`,
          );
    }
  }
const day = new Map(fixtures.map((f) => [f.id, f] as const));
const drawn = new Map<string, number>(),
  seen = new Map<string, string>();
const movers = new Set(able.filter((a) => a.leaving?.to_club).map((a) => a.player));
for (const t of timelines) {
  const f = day.get(t.fixture_id)!,
    k = drawn.get(t.fixture_id) ?? 0,
    date = f.kickoff_utc.slice(0, 10);
  drawn.set(t.fixture_id, k + 1);
  if (t.lineups)
    for (const side of ["home", "away"] as const)
      for (const m of t.lineups[side]) {
        if (absent.get(`${f[side]}|${m.player}`)?.(date))
          errors.push(`timeline ${t.fixture_id}: ${m.player} plays for ${f[side]} on ${date} although he is not there`);
        if (!movers.has(m.player)) continue;
        const key = `${k}|${date}|${m.player}`,
          other = seen.get(key);
        if (other && other !== f[side])
          errors.push(`timeline ${t.fixture_id}: ${m.player} plays for ${other} and ${f[side]} on ${date}`);
        seen.set(key, f[side]);
      }
}

// Free kicks: the zones cover the last 45 metres once, what comes of one adds up, and so does each list of takers.
for (const r of reports)
  for (const side of [r.home, r.away]) {
    const d = side.dead_balls;
    if (!d) continue;
    const area = d.free_kicks.reduce((a, z) => a + (z.x1 - z.x0) * (z.y1 - z.y0), 0);
    if (Math.abs(area - 45 * 68) > 0.5)
      errors.push(`report ${r.fixture_id}: free kick zones cover ${area.toFixed(1)} square metres, not ${45 * 68}`);
    for (const z of d.free_kicks) {
      if (Math.abs(z.direct + z.cross + z.short - 1) > 0.001)
        errors.push(`report ${r.fixture_id}: a free kick zone's shares do not add up to 1`);
      if (
        [z.expected, z.direct, z.cross, z.short, z.goal].some((p) => !(p > 0)) ||
        z.direct > 1 ||
        z.cross > 1 ||
        z.short > 1 ||
        z.goal >= 1
      )
        errors.push(`report ${r.fixture_id}: a free kick zone has a chance outside 0 to 1`);
    }
    for (const kind of new Set(d.takers.map((t) => t.kind))) {
      const list = d.takers.filter((t) => t.kind === kind);
      if (Math.abs(list.reduce((a, t) => a + t.p, 0) - 1) > 0.002)
        errors.push(`report ${r.fixture_id}: takers of the ${kind} do not add up to 1`);
      if (list.some((t) => !(t.p > 0 && t.p <= 1)))
        errors.push(`report ${r.fixture_id}: a taker of the ${kind} has a chance outside 0 to 1`);
    }
  }

// Video decisions exist only where there is a video assistant, and a goal struck off never counts.
const where = new Map(fixtures.map((f) => [f.id, f.competition]));
for (const t of timelines)
  for (const e of t.events) {
    if (e.type === "goal" && (e.goal_struck_off || e.decision))
      errors.push(`timeline ${t.fixture_id}: a goal struck off at ${e.t.toFixed(1)} counts in the score`);
    if (e.goal_struck_off && e.type !== "offside")
      errors.push(`timeline ${t.fixture_id}: only an offside can carry goal_struck_off`);
    if (e.type === "var" ? !(e.check && e.decision) : e.check || e.decision)
      errors.push(`timeline ${t.fixture_id}: a video decision at ${e.t.toFixed(1)} does not say what was decided`);
    if (e.type === "var" && where.get(t.fixture_id) !== "Premier League")
      errors.push(`timeline ${t.fixture_id}: a video decision in a competition without one`);
  }
for (const f of fixtures)
  if (
    f.forecast &&
    f.competition !== "Premier League" &&
    [f.forecast.stats.home, f.forecast.stats.away].some((s) => s.var_for !== undefined)
  )
    errors.push(`fixture ${f.id}: a chance of a video decision in a competition without one`);

const reported = new Map(reports.map((r) => [r.fixture_id, r]));
for (const f of fixtures) {
  if (!f.forecast) continue;
  const r = reported.get(f.id);
  if (!r) {
    errors.push(`report ${f.id}: missing`);
    continue;
  }
  const pairs = Object.entries(r.half_time_full_time);
  near(`report ${f.id} half-time/full-time`, sum(pairs.map(([, p]) => p)), 1);
  for (const [word, p] of [
    ["home", f.forecast.home],
    ["draw", f.forecast.draw],
    ["away", f.forecast.away],
  ] as const)
    near(
      `report ${f.id} ${word} agrees with the fixture`,
      sum(pairs.filter(([k]) => k.endsWith(`/${word}`)).map(([, q]) => q)),
      p,
      2e-3,
    );
  near(`report ${f.id} first goal`, r.first_goal.home + r.first_goal.away + r.first_goal.none, 1);
  near(`report ${f.id} home goal bands`, sum(r.goal_bands.home), f.forecast.expected_goals.home, 0.01);
  near(`report ${f.id} away goal bands`, sum(r.goal_bands.away), f.forecast.expected_goals.away, 0.01);
  const sheets = [r.home, r.away];
  const everyone = sheets.flatMap((t) => t.players);
  for (const p of everyone) {
    for (const k of [
      "score",
      "score_twice",
      "assist",
      "yellow_card",
      "red_card",
      "starts",
      "plays",
      "comes_on",
      "taken_off",
      "best_player",
    ] as const)
      if (p[k] !== undefined && !(p[k]! > 0 && p[k]! < 1))
        errors.push(`report ${f.id}: ${p.player} ${k} is ${p[k]}, not a chance strictly between 0 and 1`);
    for (const [k, v] of [
      ...Object.entries(p.scores_by ?? {}),
      ["second_yellow", p.second_yellow],
      ["straight_red", p.straight_red],
      ["assist_from_set_piece", p.assist_from_set_piece],
    ] as [string, number | undefined][])
      if (v !== undefined && !(v > 0 && v < 1))
        errors.push(`report ${f.id}: ${p.player} ${k} is ${v}, not a chance strictly between 0 and 1`);
    if (p.scores_by)
      for (const [k, v] of Object.entries(p.scores_by))
        if (v > p.score * 1.001) errors.push(`report ${f.id}: ${p.player} likelier to score by ${k} than to score`);
    if (
      p.second_yellow !== undefined &&
      p.straight_red !== undefined &&
      Math.abs(p.second_yellow + p.straight_red - p.red_card) > 2e-3
    )
      errors.push(`report ${f.id}: ${p.player} red cards do not add up`);
    if (p.score_twice >= p.score) errors.push(`report ${f.id}: ${p.player} likelier to score twice than once`);
    if (p.rating && !(p.rating.p05 >= 0 && p.rating.p95 <= 10 && p.rating.p05 <= p.rating.p95))
      errors.push(`report ${f.id}: ${p.player} rating off the scale`);
  }
  // Men are booked as often as their side is.
  for (const side of ["home", "away"] as const) {
    const cards = f.forecast?.stats?.[side]?.yellow_cards.mean,
      men = sum(r[side].players.map((p) => p.yellow_card));
    if (cards && Math.abs(men / cards - 1) > 0.02)
      errors.push(
        `report ${f.id}: the men of ${f[side]} are booked ${men.toFixed(3)} times, the side ${cards.toFixed(3)}`,
      );
  }
  if (everyone.some((p) => p.best_player !== undefined))
    near(`report ${f.id} best player`, sum(everyone.map((p) => p.best_player ?? 0)), 1, 2e-3);
  for (const t of sheets) {
    if (!t.players.length) errors.push(`report ${f.id}: empty team sheet`);
    for (const p of t.players)
      if (p.comes_on !== undefined && (Math.abs(p.starts! + p.comes_on - p.plays!) > 1e-4 || p.taken_off! > p.starts!))
        errors.push(`report ${f.id}: ${p.player} chances to start, come on and be taken off disagree`);
    if (t.players.some((p) => p.starts === undefined || !p.rating) && !t.missing.length)
      errors.push(`report ${f.id}: gaps are not explained`);
    if (t.players.every((p) => p.starts !== undefined))
      near(`report ${f.id} starters`, sum(t.players.map((p) => p.starts!)), 11, 0.3);
  }
}

const awardsFile = Bun.file(`${dir}/awards.json`);
if (await awardsFile.exists())
  for (const a of (await awardsFile.json()) as Award[]) {
    if (a.competition !== "premier-league") errors.push(`award ${a.id}: not a Premier League award`);
    if (!a.basis || !a.rule) errors.push(`award ${a.id}: does not say what it rests on`);
    const total = sum(a.candidates.map((c) => c.p));
    // Goals, assists and clean sheets can be shared, so those may add up to more than one; a vote has one winner.
    if (a.kind === "voted" ? Math.abs(total - 1) > 2e-3 : total < 0.998)
      errors.push(`award ${a.id}: chances add up to ${total.toFixed(4)}`);
    for (const [i, c] of a.candidates.entries()) {
      if (!(c.p > 0 && c.p < 1))
        errors.push(`award ${a.id}: ${c.name} is ${c.p}, not a chance strictly between 0 and 1`);
      if (i && c.p > a.candidates[i - 1]!.p) errors.push(`award ${a.id}: ${c.name} is out of order`);
    }
  }

// Whole seasons to walk through are optional until v2; when present they must add up on their own.
const walks = Bun.file(`${dir}/journeys.json`);
if (await walks.exists()) {
  const list = (await walks.json()) as import("./forecast.ts").Journey[],
    open = new Map(fixtures.filter((f) => f.forecast).map((f) => [f.id, f])),
    clubsBy = new Map(season.clubs.map((k) => [k.slug, k]));
  if (!list.length) errors.push("journeys: empty");
  for (const j of list) {
    if (j.results.length !== open.size || new Set(j.results.map((r) => r.fixture_id)).size !== open.size)
      errors.push(`journey ${j.id}: does not play every remaining match once`);
    const pts = new Map(season.clubs.map((k) => [k.slug, k.now.points]));
    for (const r of j.results) {
      const f = open.get(r.fixture_id);
      if (!f) {
        errors.push(`journey ${j.id}: unknown match ${r.fixture_id}`);
        continue;
      }
      pts.set(f.home, pts.get(f.home)! + (r.home > r.away ? 3 : r.home === r.away ? 1 : 0));
      pts.set(f.away, pts.get(f.away)! + (r.away > r.home ? 3 : r.home === r.away ? 1 : 0));
    }
    const last = j.days.at(-1)!;
    if (j.days[0]!.played !== 0 || last.played !== j.results.length)
      errors.push(`journey ${j.id}: days do not run from today to the end`);
    for (const [slug, k] of Object.entries(last.clubs))
      if (pts.get(slug) !== k.points)
        errors.push(`journey ${j.id}: ${slug} ends on ${k.points}, results say ${pts.get(slug)}`);
    for (const d of j.days)
      for (const comp of ["Premier League", "Championship"] as const) {
        const rows = Object.entries(d.clubs).filter(([s]) => clubsBy.get(s)?.competition === comp);
        near(`journey ${j.id} day ${d.day} ${comp} title`, sum(rows.map(([, k]) => k.title)), 1, 0.01);
      }
  }
}

console.log(
  errors.length
    ? `FAIL ${errors.length}\n${errors.slice(0, 20).join("\n")}`
    : `PASS ${dir} (${season.model}, ${season.simulations} seasons, ${players.length} players, ${fixtures.length} fixtures)`,
);
process.exit(errors.length ? 1 : 0);
