/** Everything the model says about one fixture, before it is played. Works for any fixture the contract covers. */
import { areas, type Cells } from "./heat.ts";
import { hundred, picksOf, radar, shooting, wave, wireHundred, wireShooting, type Spoke } from "./charts.ts";
import { canPlay, freeKicks, wireKicks } from "./squad.ts";
import { ratings, wireRatings } from "./ratings.ts";
import {
  beaters,
  halfFull,
  key,
  leaders,
  mark,
  mirror,
  ranked,
  scoreMap,
  SIDES,
  split,
  versus,
  type Name,
  type Side,
} from "./ink.ts";
import { esc, fine, initials, n1, pc, type Range } from "./text.ts";
import { FOOTER } from "../../../rights/rights.ts";

export function analysisHtml(D: any, played?: Parameters<typeof ratings>[1]) {
  const name = { home: D.home.short as string, away: D.away.short as string },
    h = name.home,
    a = name.away,
    L = D.likeliest,
    photo = (n: string) => D.photos[n]?.src ?? null;
  const part = (title: string, say: string, body: string) =>
    `<section class="part"><header><h2>${title}</h2><p>${say}</p></header><div class="body">${body}</div></section>`;
  const [best, next] = (["home", "draw", "away"] as const).toSorted((x, y) => D.chance[y] - D.chance[x]) as [
      "home" | "draw" | "away",
      "home" | "draw" | "away",
    ],
    lead = D.chance[best] - D.chance[next],
    likeliest = L.home > L.away ? "home" : L.home < L.away ? "away" : "draw";
  /* a lead of a few points is no favourite, so the title does not claim one */
  const title =
    best === "draw"
      ? lead < 0.05
        ? "Almost level, with a draw just ahead"
        : "A draw is the likeliest result"
      : lead < 0.05
        ? `Almost level, with ${esc(D[best].name)} just ahead`
        : lead < 0.15
          ? `${esc(D[best].name)} are slight favourites`
          : `${esc(D[best].name)} are favourites`;
  const about = `The likeliest single score is ${L.home}-${L.away}, at ${pc(L.p)}. ${best !== "draw" && likeliest !== best ? `${esc(name[best])} are still ahead, because all the scores with which they win add up to ${pc(D.chance[best])}.` : `Every other score together: ${pc(1 - Math.round(L.p * 1000) / 1000)}.`}`;

  /* scores: rows home goals, columns away goals; 6 stands for six or more */
  const N = 6,
    G: number[][] = Array.from({ length: N + 1 }, () => Array(N + 1).fill(0));
  D.grid.forEach((r: number[], x: number) =>
    r.forEach((p, y) => {
      G[Math.min(N, x)]![Math.min(N, y)]! += p;
    }),
  );
  const goals = (s: Side) =>
    Array.from({ length: 6 }, (_, n) =>
      D.grid.reduce(
        (x: number, r: number[], i: number) =>
          x +
          r.reduce((y, p, j) => {
            const g = s === "home" ? i : j;
            return y + ((n === 5 ? g >= 5 : g === n) ? p : 0);
          }, 0),
        0,
      ),
    ) as number[];
  const gh = goals("home"),
    ga = goals("away"),
    say = (s: Side, i: number, p: number) =>
      `${D[s].name} score ${i === 5 ? "five or more" : i === 0 ? "nothing" : i}: ${pc(p, 2)}`;

  const bands = ["1-15", "16-30", "31-45", "46-60", "61-75", "76-90"],
    stat = (k: string, label: string, unit?: string, max?: number) => ({
      label,
      unit,
      max,
      home: D.stats.home[k] as Range,
      away: D.stats.away[k] as Range,
    });

  /* where the shots come from */
  const zone = SIDES.map((s) =>
      areas(D.maps.clubs[D[s].slug].shot.cells as Cells, D.maps.finish, 1 - D.clean[s === "home" ? "away" : "home"]),
    ),
    spots = [
      ["Six-yard box", "six"],
      ["Rest of the box", "box"],
      ["Outside the box", "far"],
    ] as const;
  const where = `${shooting(D)}<table class="plain areas"><thead><tr><th scope="col">Chance of a goal from</th><th scope="col">${mark("home")}${esc(h)}</th><th scope="col">${mark("away")}${esc(a)}</th></tr></thead><tbody>${spots.map(([l, k]) => `<tr><th scope="row">${l}</th>${zone.map((z) => `<td><b>${pc(z[k].goal!)}</b><span>${pc(z[k].share)} of shots</span></td>`).join("")}</tr>`).join("")}</tbody></table>`;
  /* the radar: every spoke runs from the least to the most any side of this league is expected to have */
  const spoke = (k: string, label: string, unit?: string): Spoke[] => {
      const l = D.league[k],
        r = facts2(k);
      return l && r ? [{ label, unit, home: r.home.mean, away: r.away.mean, range: r, ...l }] : [];
    },
    facts2 = (k: string) =>
      D.stats.home[k] && D.stats.away[k] ? { home: D.stats.home[k] as Range, away: D.stats.away[k] as Range } : null;
  const spokes: Spoke[] = [
    { label: "Expected goals", home: D.xg.home, away: D.xg.away, ...D.league.xg },
    ...spoke("shots", "Shots"),
    ...spoke("shots_on_target", "On target"),
    ...spoke("corners", "Corners"),
    ...spoke("possession", "Possession", "%"),
    ...spoke("offsides", "Offsides"),
    ...spoke("fouls", "Fouls"),
    ...spoke("saves", "Saves"),
  ];

  /* players */
  const all = SIDES.flatMap((s) => D.players[s].map((p: any) => ({ ...p, side: s }))),
    topOf = (k: string): Name[] =>
      all
        .filter((p: any) => p[k] !== undefined)
        .toSorted((x: any, y: any) => y[k] - x[k])
        .slice(0, 5)
        .map((p: any) => ({ player: p.player, side: p.side, p: p[k] }));
  const who = `${key(h, a)}<div class="trio">${leaders("Scores", topOf("score"), photo)}${leaders("Assists", topOf("assist"), photo)}${leaders("Best player", topOf("best"), photo)}</div>`;
  const COLS = [
      ["starts", "Starts"],
      ["score", "Scores"],
      ["assist", "Assists"],
      ["best", "Best player"],
      ["card", "Yellow"],
      ["red", "Red"],
    ] as const,
    peak = Object.fromEntries(COLS.map(([k]) => [k, Math.max(...all.map((p: any) => p[k] ?? 0)) || 1]));
  const table = `<div class="scroll"><table class="people"><thead><tr>${["Player", ...COLS.map((c) => c[1]), "Shots", "Rating", "Usual range"].map((l, i) => (i === 9 ? `<th scope="col">${l}</th>` : `<th scope="col"${i === 2 ? ' aria-sort="descending"' : ""}><button data-sort="${i}">${l}</button></th>`)).join("")}</tr></thead><tbody>${all
    .toSorted((x: any, y: any) => y.score - x.score)
    .map((p: any) => {
      const pic = photo(p.player),
        r = p.rating as Range | undefined;
      return `<tr><td data-v="${esc(p.player)}"><div class="man">${pic ? `<img src="${pic}" alt="" width="40" height="46" loading="lazy">` : `<span class="none">${esc(initials(p.player))}</span>`}${mark(p.side)}<b>${esc(p.player)}</b><span>${esc((p.position ?? "").toLowerCase())}</span></div></td>${COLS.map(([k]) => (p[k] === undefined ? `<td data-v="-1">n/a</td>` : `<td data-v="${p[k]}" ${fine(p[k], "Exactly").trim()} class="tint" style="--v:${Math.round(Math.sqrt(p[k] / peak[k]!) * 46)}%">${pc(p[k])}</td>`)).join("")}<td data-v="${p.shots?.mean ?? -1}">${p.shots ? n1(p.shots.mean) : "n/a"}</td><td data-v="${r?.mean ?? -1}"><b>${r ? r.mean.toFixed(1) : "n/a"}</b></td><td>${r ? `${r.p05.toFixed(1)} to ${r.p95.toFixed(1)}` : "n/a"}</td></tr>`;
    })
    .join("")}</tbody></table></div>`;

  /* set pieces and the special finishes */
  const WAYS = [
    ["open_play", "Open play"],
    ["corner", "From a corner"],
    ["free_kick_cross", "Free kick, crossed"],
    ["direct_free_kick", "Free kick, direct"],
    ["penalty", "Penalty"],
    ["header", "Header"],
    ["volley", "Volley"],
    ["overhead_kick", "Overhead kick"],
    ["outside_box", "Outside the box"],
  ] as const;
  const wayOf = (k: string): Name[] =>
    all
      .filter((p: any) => p.ways?.[k])
      .toSorted((x: any, y: any) => y.ways[k] - x.ways[k])
      .slice(0, 5)
      .map((p: any) => ({ player: p.player, side: p.side, p: p.ways[k] }));
  const dead = [
      stat("corners", "Corners"),
      stat("free_kicks", "Free kicks"),
      stat("direct_free_kick_shots", "Free kicks shot at goal"),
      stat("headed_shots", "Headed shots"),
    ].filter((r) => r.home && r.away),
    spot = [
      { label: "Win a penalty", home: D.stats.home.penalty_won, away: D.stats.away.penalty_won },
      { label: "Score a penalty", home: D.stats.home.penalty_scored, away: D.stats.away.penalty_scored },
    ].filter((r) => r.home !== undefined);
  const special = all.some((p: any) => p.ways)
    ? part(
        "Set pieces and special goals",
        "Where free kicks are given, how they are played and who takes them. Then who scores from set pieces and in special ways.",
        `<div class="stack">${dead.length ? `<div>${versus([...dead, ...spot], name)}</div>` : ""}${freeKicks(D)}<div class="trio">${[
          ["header", "Scores a header"],
          ["corner", "Scores from a corner"],
          ["direct_free_kick", "Scores a direct free kick"],
          ["penalty", "Scores a penalty"],
          ["overhead_kick", "Scores an overhead kick"],
          ["outside_box", "Scores from outside the box"],
        ]
          .map(([k, l]) => leaders(l!, wayOf(k!), photo))
          .join("")}</div></div>`,
      )
    : "";

  /* going past a man */
  const triers = (s: Side) =>
      Object.entries((D.takeons?.[s] ?? {}) as Record<string, { mean: number; success: number; any: number }>).map(
        ([player, q]) => ({
          player,
          plays: (D.players[s].find((p: any) => p.player === player)?.plays ?? 0) as number,
          tried: q.mean,
          won: q.mean * q.success,
          any: q.any,
        }),
      ),
    sum = (s: Side, k: "tried" | "won") => triers(s).reduce((x, p) => x + p.plays * p[k], 0);
  const past = D.takeons
    ? part(
        "Dribbles",
        `The five players on each side who dribble the most. ${esc(h)} are expected to try ${n1(sum("home", "tried"))} and win ${n1(sum("home", "won"))}, ${esc(a)} ${n1(sum("away", "tried"))} and ${n1(sum("away", "won"))}.`,
        `<div class="two">${SIDES.map((s) =>
          beaters(
            name[s],
            s,
            triers(s)
              .filter((p) => p.plays > 0.35)
              .toSorted((x, y) => y.tried - x.tried)
              .slice(0, 5),
            photo,
          ),
        ).join(
          "",
        )}</div><p class="also">For a match he plays in: dribbles won, out of dribbles tried. ${D.league.name === "Championship" ? "Dribbles are not published for the Championship, so these are averages per position at Premier League level." : "Who dribbles most comes from this season. The total for a whole side is at the level of 2015/16, because this season's total is not published."}</p>`,
      )
    : "";

  /* cards: how many, and who */
  const Y = SIDES.map((s) => (D.stats[s].yellow_card_counts ?? []) as number[]),
    top = 5,
    fold = (v: number[]) =>
      Array.from({ length: top + 1 }, (_, i) => (i < top ? (v[i] ?? 0) : v.slice(top).reduce((x, y) => x + y, 0))),
    yh = fold(Y[0]!),
    ya = fold(Y[1]!);
  const book = part(
    "Cards",
    "How many each side gets, and who is likeliest to be booked or sent off.",
    `<div class="stack"><div class="two"><div><h3>Yellow cards for each side</h3>${key(h, a)}${Y[0]!.length ? mirror(yh.map((p, i) => ({ label: i === top ? `${top}+` : String(i), home: p, away: ya[i]! }))) : versus([stat("yellow_cards", "Yellow cards")], name)}</div><div><h3>At least one man sent off</h3>${versus([{ label: "Red card", home: D.stats.home.red_card, away: D.stats.away.red_card }], name)}</div></div><div class="trio">${leaders("Yellow card", topOf("card"), photo)}${all.some((p: any) => p.second) ? leaders("Second yellow", topOf("second"), photo) + leaders("Straight red", topOf("straight"), photo) : leaders("Red card", topOf("red"), photo)}</div></div>`,
  );
  const wayPeak = Object.fromEntries(WAYS.map(([k]) => [k, Math.max(...all.map((p: any) => p.ways?.[k] ?? 0)) || 1]));
  const cellOf = (p: number | undefined, most: number) =>
    p === undefined
      ? `<td data-v="-1">n/a</td>`
      : `<td data-v="${p}"${fine(p, "Exactly")} class="tint" style="--v:${Math.round(Math.sqrt(p / most) * 46)}%">${pc(p)}</td>`;
  const manOf = (p: any) => {
    const pic = photo(p.player);
    return `<td data-v="${esc(p.player)}"><div class="man">${pic ? `<img src="${pic}" alt="" width="40" height="46" loading="lazy">` : `<span class="none">${esc(initials(p.player))}</span>`}${mark(p.side)}<b>${esc(p.player)}</b><span>${esc((p.position ?? "").toLowerCase())}</span></div></td>`;
  };
  const waysTable = all.some((p: any) => p.ways)
    ? `<div class="scroll"><table class="people"><thead><tr>${["Player", ...WAYS.map((w) => w[1]), "Second yellow", "Straight red"].map((l, i) => `<th scope="col"${i === 6 ? ' aria-sort="descending"' : ""}><button data-sort="${i}">${l}</button></th>`).join("")}</tr></thead><tbody>${all
        .toSorted((x: any, y: any) => (y.ways?.header ?? 0) - (x.ways?.header ?? 0))
        .map(
          (p: any) =>
            `<tr>${manOf(p)}${WAYS.map(([k]) => cellOf(p.ways?.[k], wayPeak[k]!)).join("")}${cellOf(p.second, Math.max(...all.map((q: any) => q.second ?? 0)) || 1)}${cellOf(p.straight, Math.max(...all.map((q: any) => q.straight ?? 0)) || 1)}</tr>`,
        )
        .join("")}</tbody></table></div>`
    : "";

  /* line-ups, stakes, limits */
  const shapes = `<div class="two">${SIDES.map((s) => {
    const o = D.shapes[s],
      list = o.shapes.toSorted((x: any, y: any) => Math.max(y.start, y.end) - Math.max(x.start, x.end)),
      five = list.slice(0, 5),
      rest = (k: string) => list.slice(5).reduce((x: number, q: any) => x + q[k], 0),
      most = Math.max(...five.flatMap((q: any) => [q.start, q.hour, q.end])),
      cell = (v: number) => `<td><b>${pc(v)}</b><i style="--v:${((v / most) * 100).toFixed(1)}%"></i></td>`;
    const row = (l: string, q: { start: number; hour: number; end: number }) =>
        `<tr><th scope="row">${esc(l)}</th>${cell(q.start)}${cell(q.hour)}${cell(q.end)}</tr>`,
      when = (
        [
          ["behind", "Behind after an hour"],
          ["level", "Level after an hour"],
          ["ahead", "Ahead after an hour"],
        ] as const
      )
        .map(
          ([k, l]) =>
            `<div><dt>${l}</dt><dd>${pc(o.change[k])}<span>${o.then[k] ? `most often to ${esc(o.then[k])}` : ""}</span></dd></div>`,
        )
        .join("");
    return `<div><h3>${mark(s)}${esc(name[s])}</h3><table class="plain shapes"><thead><tr><th scope="col">Shape</th><th scope="col">Kick-off</th><th scope="col">60 minutes</th><th scope="col">Full time</th></tr></thead><tbody>${five.map((q: any) => row(q.shape, q)).join("")}${row("Any other", { start: rest("start"), hour: rest("hour"), end: rest("end") })}</tbody></table><h3 class="sub">Chance that it changes shape: ${pc(o.change.any)}</h3><dl class="rows">${when}</dl></div>`;
  }).join("")}</div>`;
  /* offside and the video assistant */
  const flags = [stat("offsides", "Offsides")].filter((r) => r.home && r.away),
    calls = [
      { label: "A goal ruled out", home: D.stats.home.goal_struck_off, away: D.stats.away.goal_struck_off },
      { label: "VAR decision in their favour", home: D.stats.home.var_for, away: D.stats.away.var_for },
    ].filter((r) => r.home !== undefined && r.away !== undefined),
    noVar = !D.stats.home.var_for && !D.stats.away.var_for;
  const video = flags.length
    ? part(
        "Offside and VAR",
        noVar
          ? "How many offsides to expect. There is no VAR in the Championship."
          : "How many offsides to expect, and how likely VAR is to change a decision.",
        versus([...flags, ...(noVar ? [] : calls)], name),
      )
    : "";
  const EVENT: Record<string, string> = {
    title: "win the title",
    champion: "win the title",
    top4: "finish in the top four",
    top5: "finish in the top five",
    top6: "finish in the top six",
    relegation: "go down",
    relegated: "go down",
    promotion: "go up",
    playoff: "reach the play-offs",
    playoffs: "reach the play-offs",
    automatic_promotion: "finish in the top two",
    playoff_winner: "win the play-offs",
    europe: "play in Europe",
  };
  const stake = D.leverage?.length
    ? `<dl class="rows">${D.leverage
        .slice(0, 6)
        .map((l: any) => {
          const side = l.club === D.home.slug ? "home" : l.club === D.away.slug ? "away" : null;
          return `<div><dt>${side ? mark(side) : ""}${esc(side ? name[side] : (l.name ?? l.club))} ${esc(EVENT[l.event] ?? l.event)}</dt><dd>${l.swing > 0 ? "+" : "&minus;"}${Math.abs(l.swing * 100).toFixed(1)}<span>points</span></dd></div>`;
        })
        .join("")}</dl>`
    : `<p>Nothing in the table depends on this match.</p>`;
  const limits = [...new Set([...(D.missing.home ?? []), ...(D.missing.away ?? [])])] as string[];
  // docs/model/totals.md: the repairs for this were tested and rejected, so the page says it
  if (noVar)
    limits.push(
      "In the Championship, chances of few or many goals have been about a third too far from the average over seven past seasons, and this season has brought about a quarter of a goal a match more than forecast. The repairs we tested did not hold up, so read those chances with care.",
    );

  return `<div class="page"><header class="head"><div><h1>${title}</h1><p>${about}</p>${D.real ? `<p class="real"><span class="kind real">Real result</span> <b>${D.real.home}-${D.real.away}.</b> The forecast below was made before the match.</p>` : "real" in D ? `<p class="real"><span class="kind forecast">Forecast</span> ${Date.parse(D.kickoff) < Date.now() ? "The real result is not in yet." : "This match has not been played yet."}</p>` : ""}</div>${split(D.chance, { home: `${h} win`, draw: "Draw", away: `${a} win` })}</header>
<div class="goto"><label><span>Go to</span><select><option value="">The forecast, from the top</option></select></label></div>
${part("If they played it 100 times", "Each box is one match and its score. Choose a question to light up the matches where it happens.", `${hundred(D.grid, h, a)}<p class="also">First goal: ${esc(h)} <b>${pc(D.first.home)}</b>, ${esc(a)} <b>${pc(D.first.away)}</b>, no goal at all <b>${pc(D.grid[0][0])}</b></p>`)}
${ratings(D, played) ? `<section class="part whole"><header><h2>Ratings and man of the match</h2><p>Our own scale from 0 to 10. An average match is 6.5. The best rating on the pitch is the man of the match. Choose a player to see how good or bad his match can be.</p></header>${ratings(D, played)}</section>` : ""}
${part("Every score", "The colour shows who wins, the brightness how likely the score is. The framed score is the likeliest. Numbers in %.", `<div class="wide">${scoreMap(G, h, a, L)}<div class="stack"><div><h3>Goals for each side</h3>${key(h, a)}${mirror(gh.map((p, i) => ({ label: i === 5 ? "5+" : String(i), home: p, away: ga[i]!, tip: [say("home", i, p), say("away", i, ga[i]!)] as [string, string] })))}</div><div><h3>Goals in the match</h3>${ranked(D.totals.slice(0, 6).map((p: number, i: number) => ({ label: `${i + 1} or more`, p })))}</div></div></div>`)}
${part("Half time to full time", "Rows: who leads at half time. Columns: who wins at full time. Each box is the chance of both.", halfFull(D.htft, name))}
${part("When goals are likely", "The chance that each side scores in each 15 minutes. The higher the wave, the bigger the chance.", wave(bands, D.bands, name))}
${part("How they compare", "The further out, the higher the number. The edge is the highest number any side in the league is expected to reach in one match.", radar(spokes, name, D.league.name))}
${part("Who shoots where", picksOf(D).length ? "Choose a side or a player. Each line is one shot, from where it is taken to where it goes. The goal is drawn as the shooter sees it." : "How much of each side's threat comes from close range, from the rest of the box and from outside it.", where)}
${part("Formations", "How each side is likely to line up, and how that changes with the score. The starting shape comes from each manager's matches, the changes from 760 recorded team matches.", shapes)}
${part("Key players", "The five likeliest players in each category. The full list is further down.", who)}
${part("Who is available", "The chance that each player is available, match by match. The effect of a ban or an injury fades over the weeks. We do not say why a player is missing, because no source we are allowed to use says it.", `<div class="stack">${canPlay(D)}</div>`)}
${past}
${all.some((p: any) => p.on !== undefined) ? part("Substitutions", `Expected substitutions: ${SIDES.map((k) => `${esc(name[k])} ${n1(D.players[k].reduce((x: number, p: any) => x + (p.on ?? 0), 0))}`).join(", ")}. Below: who is likeliest to come on, and who is likeliest to go off.`, `<div class="trio">${leaders("Comes on", topOf("on"), photo)}${leaders("Goes off", topOf("off"), photo)}${leaders("Starts", topOf("starts"), photo)}</div>`) : ""}
${special}
${book}
${video}
<section class="part whole"><header><h2>Every player</h2><p>Choose a column to sort. Point at or tap a &lt;0.1% to see the exact chance. Shots and rating are for a match he plays in. The chances already include that he may not play.</p></header>${table}</section>
${waysTable ? `<section class="part whole"><header><h2>Every way to score</h2><p>The chance that each player scores at least once in each of these ways, and how he could be sent off. Point at or tap a &lt;0.1% to see the exact chance.</p></header>${waysTable}</section>` : ""}
${part("What is at stake", "How much each season chance changes after a home win compared with an away win.", stake)}
${part("What this forecast cannot know", "Keep this in mind when you read the numbers.", `<ul>${limits.map((x) => `<li>${esc(x)}</li>`).join("")}${/closing odds were better/.test(D.honest) ? `<li>In tests on past matches, the model beat a simple baseline at exact scores. Bookmakers' closing odds were better at calling results.</li></ul><details class="how"><summary>How this version was tested</summary><p>${esc(D.honest)}</p></details>` : `<li>${esc(D.honest)}</li></ul>`}`)}
<footer class="fine">${esc(D.simulations.toLocaleString("en"))} simulated seasons, results up to ${esc(new Date(D.through).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }))}. ${esc(D.credits)} ${FOOTER}</footer></div>`;
}

export function wireAnalysis(root: HTMLElement, D: any, L?: Parameters<typeof ratings>[1]) {
  wireRatings(root, D, L);
  const goto = root.querySelector<HTMLSelectElement>(".goto select"),
    parts = [...root.querySelectorAll<HTMLElement>(".part")];
  if (goto) {
    parts.forEach((p, i) => goto.append(new Option(p.querySelector("h2")!.textContent!, String(i))));
    goto.addEventListener("change", () => {
      const to = goto.value ? parts[Number(goto.value)]! : root.querySelector<HTMLElement>(".head")!;
      to.scrollIntoView({
        block: "start",
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      });
    });
  }
  wireHundred(root, D.grid, D.home.short, D.away.short);
  wireKicks(root, D);
  wireShooting(root, D);
  root.querySelectorAll<HTMLButtonElement>("[data-sort]").forEach((b) =>
    b.addEventListener("click", () => {
      const own = b.closest("table")!,
        tb = own.querySelector("tbody")!,
        i = Number(b.dataset.sort),
        th = b.closest("th")!,
        up = i === 0 ? th.getAttribute("aria-sort") !== "ascending" : th.getAttribute("aria-sort") === "descending";
      own.querySelectorAll("[aria-sort]").forEach((x) => x.removeAttribute("aria-sort"));
      th.setAttribute("aria-sort", up ? "ascending" : "descending");
      const v = (r: Element) => (r.children[i] as HTMLElement).dataset.v!;
      tb.append(
        ...[...tb.children].sort(
          (x, y) => (i === 0 ? v(x).localeCompare(v(y)) : Number(v(x)) - Number(v(y))) * (up ? 1 : -1),
        ),
      );
    }),
  );
}

/** One tooltip for every mark that carries a sentence, by pointer or by keyboard. */
export function tooltips() {
  const t = document.createElement("div");
  t.id = "tip";
  t.setAttribute("role", "status");
  t.hidden = true;
  document.body.append(t);
  let on: Element | null = null;
  const place = (x: number, y: number) => {
    const w = t.offsetWidth,
      h = t.offsetHeight;
    t.style.transform = `translate(${Math.min(innerWidth - w - 8, Math.max(8, x - w / 2))}px,${y - h - 14 < 8 ? y + 20 : y - h - 14}px)`;
  };
  const see = (e: PointerEvent) => {
    const el = (e.target as Element).closest?.("[data-tip]") ?? null;
    if (el !== on) {
      on = el;
      t.hidden = !el;
      if (el) t.textContent = (el as HTMLElement).dataset.tip!;
    }
    if (el) place(e.clientX, e.clientY);
  };
  for (const k of ["pointermove", "pointerdown"] as const) window.addEventListener(k, see, { passive: true }); // a finger taps where a mouse points
  window.addEventListener(
    "scroll",
    () => {
      t.hidden = true;
      on = null;
    },
    { capture: true, passive: true },
  );
}
