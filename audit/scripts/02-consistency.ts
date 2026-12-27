// Internal consistency of data/forecast/v2, written without looking at contracts/check.ts rules.
// Run: bun audit/scripts/02-consistency.ts > audit/results/02-consistency.txt
const root = new URL("../../", import.meta.url).pathname;
const read = async (f: string) => JSON.parse(await Bun.file(root + f).text());
const V = "data/forecast/v2/";
const [fx, season, reports, players, bracket, avail, awards, ledger] = await Promise.all(
  ["fixtures", "season", "reports", "players", "bracket", "availability", "awards"]
    .map((f) => read(V + f + ".json"))
    .concat([read("data/ledger/2026-12-25.json")]),
);
const out = (s: string) => console.log(s);
const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
class Worst {
  n = 0;
  m = 0;
  at = "";
  total = 0;
  add(x: number, at: string) {
    this.n++;
    this.total += Math.abs(x);
    if (Math.abs(x) > Math.abs(this.m)) {
      this.m = x;
      this.at = at;
    }
  }
  toString() {
    return `n ${this.n}, mean gap ${(this.total / this.n).toExponential(2)}, largest ${this.m.toExponential(3)} (${this.at})`;
  }
}
const sch = fx.filter((f: any) => f.status === "scheduled");
out(
  `fixtures ${fx.length}, scheduled ${sch.length} (PL ${sch.filter((f: any) => f.competition === "Premier League").length}, CH ${sch.filter((f: any) => f.competition === "Championship").length})`,
);
const w: Record<string, Worst> = {};
const chk = (k: string, x: number, at: string) => (w[k] ??= new Worst()).add(x, at);
let zeroCells = 0,
  zeroP = 0,
  zeroPlayers = 0,
  playersSeen = 0,
  minCell = 1;
const zeroList: string[] = [];
const rep = new Map(reports.map((r: any) => [r.fixture_id, r]));
const pois = (l: number, k: number) => {
  let p = Math.exp(-l);
  for (let i = 1; i <= k; i++) p *= l / i;
  return p;
};
const teamGoalShare: number[] = [],
  teamAssist: number[] = [],
  starts: number[] = [],
  best: number[] = [];
const sameGrid = { h: new Worst(), a: new Worst() };
for (const f of sch) {
  const g = f.forecast.grid as number[][],
    F = f.forecast,
    id = `${f.home} v ${f.away}`;
  const r: any = rep.get(f.id);
  if (!r) {
    out("no report for " + id);
    continue;
  }
  chk("grid sums to 1", sum(g.flat()) - 1, id);
  zeroCells += g.flat().filter((x) => x <= 0).length;
  minCell = Math.min(minCell, ...g.flat());
  let H = 0,
    D = 0,
    A = 0,
    eh = 0,
    ea = 0,
    both = 0,
    csH = 0,
    csA = 0;
  const tot = Array(15).fill(0);
  g.forEach((row, h) =>
    row.forEach((p, a) => {
      if (h > a) H += p;
      else if (h === a) D += p;
      else A += p;
      eh += h * p;
      ea += a * p;
      if (h && a) both += p;
      if (!a) csH += p;
      if (!h) csA += p;
      tot[h + a] += p;
    }),
  );
  chk("home, draw, away sum to 1", F.home + F.draw + F.away - 1, id);
  chk("home win equals grid", F.home - H, id);
  chk("draw equals grid (7+/7+ cell counted as draw)", F.draw - D, id);
  chk("away win equals grid", F.away - A, id);
  chk("expected home goals minus grid mean with 7+ counted as 7", F.expected_goals.home - eh, id);
  chk("expected away goals minus grid mean with 7+ counted as 7", F.expected_goals.away - ea, id);
  chk("both score equals grid", r.both_score - both, id);
  chk("home clean sheet equals grid", r.clean_sheet.home - csH, id);
  chk("away clean sheet equals grid", r.clean_sheet.away - csA, id);
  r.total_goals_at_least.forEach((p: number, i: number) => {
    if (i < 6) chk(`at least ${i + 1} goals equals grid`, p - sum(tot.slice(i + 1)), id);
  });
  chk("half-time full-time sums to 1", sum(Object.values(r.half_time_full_time)) - 1, id);
  const ft = (k: string) =>
    sum(
      Object.entries(r.half_time_full_time)
        .filter(([x]) => x.endsWith("/" + k))
        .map(([, v]) => v as number),
    );
  chk("half-time full-time home win equals grid", ft("home") - F.home, id);
  chk("half-time full-time draw equals grid", ft("draw") - F.draw, id);
  chk("goal bands add to expected goals", sum(r.goal_bands.home) - F.expected_goals.home, id);
  chk("goal bands add to expected goals", sum(r.goal_bands.away) - F.expected_goals.away, id);
  chk("first goal chances sum to 1", r.first_goal.home + r.first_goal.away + r.first_goal.none - 1, id);
  chk("no goal equals grid 0-0", r.first_goal.none - g[0][0], id);
  const lk = F.likeliest;
  chk("likeliest score is the largest cell", Math.max(...g.flat()) - lk.p, id);
  let bp = 0;
  for (const side of ["home", "away"] as const) {
    const L = F.expected_goals[side],
      ps = r[side].players;
    // Expected goals of each man from the chance of at least one, taking his goals as Poisson: a floor on what he is given.
    teamGoalShare.push(sum(ps.map((p: any) => -Math.log(1 - p.score))) / L);
    teamAssist.push(sum(ps.map((p: any) => -Math.log(1 - p.assist))) / L);
    if (ps.every((p: any) => p.starts !== undefined)) starts.push(sum(ps.map((p: any) => p.starts)));
    for (const p of ps) {
      playersSeen++;
      bp += p.best_player ?? 0;
      for (const [k, v] of Object.entries(p))
        if (typeof v === "number" && v <= 0) {
          zeroPlayers++;
          if (zeroList.length < 12) zeroList.push(`${id} ${p.player} ${k}=${v}`);
        }
      for (const [k, v] of Object.entries(p.scores_by ?? {})) if ((v as number) <= 0) zeroPlayers++;
      if (p.second_yellow !== undefined)
        chk("two ways of a red card add up", p.second_yellow + p.straight_red - p.red_card, id + " " + p.player);
      if (p.starts > p.plays + 1e-9) chk("starts never above plays", p.starts - p.plays, id + " " + p.player);
      if (p.score_twice > p.score)
        chk("two goals never likelier than one", p.score_twice - p.score, id + " " + p.player);
    }
    const st = F.stats[side];
    chk("yellow card counts sum to 1", sum(st.yellow_card_counts) - 1, id);
    chk(
      "yellow card counts mean equals range mean",
      sum(st.yellow_card_counts.map((p: number, i: number) => i * p)) - st.yellow_cards.mean,
      id,
    );
    if (st.shots_on_target.mean > st.shots.mean) chk("shots on target above shots", 1, id);
    const other = side === "home" ? "away" : "home";
    chk(
      "own shots on target = goals + saves by the other goalkeeper (means)",
      st.shots_on_target.mean - L - F.stats[other].saves.mean,
      id,
    );
  }
  chk("possession of both sides adds to 100", F.stats.home.possession.mean + F.stats.away.possession.mean - 100, id);
  best.push(bp);
  chk("best player sums to 1", bp - 1, id);
  for (const p of [F.home, F.draw, F.away]) if (p <= 0) zeroP++;
}
out("\nMATCHES (gap = published minus recomputed)");
for (const [k, v] of Object.entries(w)) out(`  ${k}: ${v}`);
out(
  `  zero cells in grids ${zeroCells}, smallest cell ${minCell.toExponential(2)}; zero home/draw/away ${zeroP}; zero numbers in ${playersSeen} player lines ${zeroPlayers} ${zeroList.join("; ")}`,
);
const q = (v: number[], p: number) => [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(p * v.length))];
const show = (v: number[]) =>
  `mean ${(sum(v) / v.length).toFixed(4)}, 5% ${q(v, 0.05).toFixed(4)}, median ${q(v, 0.5).toFixed(4)}, 95% ${q(v, 0.95).toFixed(4)}, range ${Math.min(...v).toFixed(4)} to ${Math.max(...v).toFixed(4)} (n ${v.length} sides)`;
out(`  players' implied goals over the side's expected goals: ${show(teamGoalShare)}`);
out(`  players' implied assists over the side's expected goals: ${show(teamAssist)}`);
out(`  starters expected per side: ${show(starts)}`);

out("\nSEASON");
for (const comp of ["Premier League", "Championship"]) {
  const c = season.clubs.filter((x: any) => x.competition === comp),
    n = c.length;
  const col = Array.from({ length: n }, (_, k) => sum(c.map((x: any) => x.positions[k])));
  out(
    `  ${comp}: ${n} clubs; club rows sum to 1 within ${Math.max(...c.map((x: any) => Math.abs(sum(x.positions) - 1))).toExponential(1)}, places within ${Math.max(...col.map((x) => Math.abs(x - 1))).toExponential(1)}`,
  );
  const want: Record<string, number> = {
    title: 1,
    top4: 4,
    top6: 6,
    automatic_promotion: 2,
    playoffs: 6,
    playoff_winner: 1,
    promotion: 3,
    relegation: 3,
  };
  for (const [k, t] of Object.entries(want)) {
    const v = c.filter((x: any) => x.events[k]);
    if (v.length)
      out(
        `    ${k}: adds to ${sum(v.map((x: any) => x.events[k].p)).toFixed(6)} (must be ${t}); zeros called possible ${v.filter((x: any) => x.events[k].p === 0 && x.events[k].possible).length}, impossible ${v.filter((x: any) => !x.events[k].possible).length}`,
      );
  }
  const ev = (x: any, k: string) => x.events[k].p;
  const P = (x: any, a: number, b: number) => sum(x.positions.slice(a, b));
  const gaps: [string, (x: any) => number][] =
    comp === "Premier League"
      ? [
          ["title = first", (x) => ev(x, "title") - P(x, 0, 1)],
          ["top4 = first four places", (x) => ev(x, "top4") - P(x, 0, 4)],
          ["top6 = first six places", (x) => ev(x, "top6") - P(x, 0, 6)],
          ["relegation = last three", (x) => ev(x, "relegation") - P(x, n - 3, n)],
        ]
      : [
          ["title = first", (x) => ev(x, "title") - P(x, 0, 1)],
          ["automatic = first two", (x) => ev(x, "automatic_promotion") - P(x, 0, 2)],
          ["play-offs = places 3 to 8", (x) => ev(x, "playoffs") - P(x, 2, 8)],
          [
            "promotion = automatic + winner",
            (x) => ev(x, "promotion") - ev(x, "automatic_promotion") - ev(x, "playoff_winner"),
          ],
          ["relegation = last three", (x) => ev(x, "relegation") - P(x, n - 3, n)],
        ];
  for (const [k, f] of gaps) {
    const v = c.map((x: any) => [Math.abs(f(x)), x.slug]).sort((a: any, b: any) => b[0] - a[0])[0];
    out(`    ${k}: largest gap ${v[0].toExponential(2)} (${v[1]})`);
  }
  out(`    mean points of the division: ${(sum(c.map((x: any) => x.points.mean)) / n).toFixed(3)}`);
  // Points implied by the match chances against the published mean.
  const pts = new Map(c.map((x: any) => [x.slug, x.now.points]));
  for (const f of sch.filter((x: any) => x.competition === comp)) {
    pts.set(f.home, (pts.get(f.home) as number) + 3 * f.forecast.home + f.forecast.draw);
    pts.set(f.away, (pts.get(f.away) as number) + 3 * f.forecast.away + f.forecast.draw);
  }
  const gap = c
    .map((x: any) => [x.points.mean - (pts.get(x.slug) as number), x.slug])
    .sort((a: any, b: any) => Math.abs(b[0]) - Math.abs(a[0]));
  out(
    `    published mean points minus points from the match chances: largest ${gap[0][0].toFixed(3)} (${gap[0][1]}), then ${gap[1][0].toFixed(3)} (${gap[1][1]}); mean gap ${(sum(gap.map((x: any) => Math.abs(x[0]))) / n).toFixed(3)}`,
  );
  const tiny = c
    .flatMap((x: any) =>
      Object.entries(x.events).map(([k, v]: any) => [
        v.p,
        `${x.slug} ${k} ${v.p.toExponential(2)} [${v.lo.toExponential(2)}, ${v.hi.toExponential(2)}]`,
      ]),
    )
    .filter((x: any) => x[0] > 0)
    .sort((a: any, b: any) => a[0] - b[0])
    .slice(0, 3);
  out(`    smallest published chances: ${tiny.map((x: any) => x[1]).join("; ")}`);
  const pl = players.filter((p: any) => p.competition === comp);
  out(
    `    top scorer adds to ${sum(pl.map((p: any) => p.top_scorer.p)).toFixed(4)}${comp === "Premier League" ? `, top assists ${sum(pl.map((p: any) => p.top_assist?.p ?? 0)).toFixed(4)}` : ""} (above 1 where a shared top counts for each man); zeros ${pl.filter((p: any) => p.top_scorer.p === 0).length} of ${pl.length}`,
  );
  // Goals the players will still score against goals the clubs will still score.
  const left = new Map<string, number>(),
    mine = new Map<string, number>();
  for (const f of sch.filter((x: any) => x.competition === comp)) {
    left.set(f.home, (left.get(f.home) ?? 0) + f.forecast.expected_goals.home);
    left.set(f.away, (left.get(f.away) ?? 0) + f.forecast.expected_goals.away);
  }
  for (const p of pl) mine.set(p.club, (mine.get(p.club) ?? 0) + p.final_goals.mean - p.goals);
  const ratio = [...left].map(([k, v]) => (mine.get(k) ?? 0) / v);
  out(`    players' remaining goals over the club's: ${show(ratio)}`);
}
for (const t of bracket.ties)
  t.sides.forEach((s: any, i: number) =>
    out(`  bracket ${t.id} side ${i}: reach adds to ${sum(s.map((x: any) => x.reach)).toFixed(4)}`),
  );
out(
  `  final: win adds to ${sum(
    bracket.ties
      .find((t: any) => t.id === "final")
      .sides.flat()
      .map((x: any) => x.win),
  ).toFixed(4)}`,
);
for (const a of awards)
  out(
    `  award ${a.id}: ${a.candidates.length} candidates, adds to ${sum(a.candidates.map((c: any) => c.p)).toFixed(4)}`,
  );

out("\nLEDGER against the folder rewritten three hours later");
const now = new Map(sch.map((f: any) => [f.id, f]));
let moved = 0,
  big = new Worst(),
  bigG = new Worst(),
  counts = 0;
for (const m of ledger.matches) {
  if (m.counts) counts++;
  const f: any = now.get(m.id);
  if (!f) {
    out("  not in v2: " + m.id);
    continue;
  }
  [f.forecast.home, f.forecast.draw, f.forecast.away].forEach((p, k) => {
    big.add(p - m.p[k], m.home + " v " + m.away);
    if (p !== m.p[k]) moved++;
  });
  f.forecast.grid.flat().forEach((p: number, k: number) => bigG.add(p - m.grid.flat()[k], m.home + " v " + m.away));
}
out(
  `  written ${ledger.written_at}, ${ledger.matches.length} matches, ${counts} count; chances that differ ${moved}; ${big}; grid ${bigG}`,
);
const sc = new Map(season.clubs.map((c: any) => [c.slug, c]));
const e = new Worst();
for (const c of ledger.clubs)
  for (const [k, v] of Object.entries(c.events) as any)
    e.add((sc.get(c.club) as any).events[k].p - v.p, `${c.club} ${k}`);
out(`  season chances: ${e}`);
