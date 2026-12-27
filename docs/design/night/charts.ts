/** The pictures football readers know, drawn from the forecast: a hundred matches, a radar, the threat wave, and a man's shots with the goal he aims at. */
import { LINES, type Aim, type Line } from "./aim.ts";
import { INK, mark, SIDES, type Outcome, type Side } from "./ink.ts";
import { esc, initials, n1, pc, type Range } from "./text.ts";
const tip = (t: string) => `data-tip="${esc(t)}"`,
  sum = (v: number[]) => v.reduce((x, y) => x + y, 0);

/* ---------- a hundred matches ---------- */
export type Tile = { h: number; a: number };
/** Whole numbers that keep to their total: the biggest remainders get what is left. */
const shareOut = (p: number[], total: number) => {
  const n = p.map(Math.floor),
    left = total - sum(n);
  p.map((x, i) => ({ i, r: x - n[i]! }))
    .sort((x, y) => y.r - x.r)
    .slice(0, Math.max(0, left))
    .forEach((x) => {
      n[x.i]!++;
    });
  return n;
};
/** Shares out a hundred matches, first over win, draw and win, so the boxes say what the chances above them say, then over the scores of each. */
export const hundredOf = (grid: number[][]): Tile[] => {
  const all = grid.flatMap((r, h) => r.map((p, a) => ({ h, a, p: p * 100 }))),
    ways = [1, 0, -1].map((w) => all.filter((x) => Math.sign(x.h - x.a) === w)),
    of = shareOut(
      ways.map((w) => sum(w.map((x) => x.p))),
      100,
    );
  return ways
    .flatMap((w, k) => {
      const n = shareOut(
        w.map((x) => x.p),
        of[k]!,
      );
      return w.flatMap((x, i) => Array.from({ length: n[i]! }, () => ({ h: x.h, a: x.a })));
    })
    .sort((x, y) => y.h - y.a - (x.h - x.a) || x.h + x.a - (y.h + y.a));
};
export const asks = (h: string, a: string): { label: string; is: (h: number, a: number) => boolean }[] => [
  { label: "Every match", is: () => true },
  { label: "Both sides score", is: (x, y) => x > 0 && y > 0 },
  { label: "Three goals or more", is: (x, y) => x + y > 2 },
  { label: `${h} score twice or more`, is: (x) => x > 1 },
  { label: `${a} score twice or more`, is: (_, y) => y > 1 },
  { label: `${h} concede nothing`, is: (_, y) => y === 0 },
  { label: `${a} concede nothing`, is: (x) => x === 0 },
  { label: "Decided by one goal", is: (x, y) => Math.abs(x - y) === 1 },
];
const chanceOf = (grid: number[][], is: (h: number, a: number) => boolean) =>
  sum(grid.flatMap((r, h) => r.map((p, a) => (is(h, a) ? p : 0))));
export const hundred = (grid: number[][], h: string, a: string) => {
  const tiles = hundredOf(grid),
    who = (t: Tile): Outcome => (t.h > t.a ? "home" : t.h < t.a ? "away" : "draw"),
    n = (k: Outcome) => tiles.filter((t) => who(t) === k).length;
  return `<div class="hundred"><div class="chips" role="group" aria-label="Light up the matches where">${asks(h, a)
    .map((q, i) => `<button data-ask="${i}" aria-pressed="${i === 0}">${esc(q.label)}</button>`)
    .join("")}</div>
<p class="answer" aria-live="polite"><b data-n>100</b><span data-say>of 100 matches</span></p>
<div class="tiles" role="img" aria-label="Out of 100 matches ${esc(h)} win ${n("home")}, ${n("draw")} are drawn and ${esc(a)} win ${n("away")}">${tiles.map((t, i) => `<i class="${who(t)}" data-h="${t.h}" data-a="${t.a}" style="--i:${i}" ${tip(`${h} ${t.h}, ${a} ${t.a}: ${pc(grid[t.h]![t.a]!, 2)}`)}>${t.h}-${t.a}</i>`).join("")}</div>
<p class="key wrap"><span>${mark("home")}${esc(h)} win ${n("home")}</span><span>${mark("draw")}Draw ${n("draw")}</span><span>${mark("away")}${esc(a)} win ${n("away")}</span></p></div>`;
};
export const wireHundred = (root: HTMLElement, grid: number[][], h: string, a: string) => {
  const box = root.querySelector<HTMLElement>(".hundred");
  if (!box) return;
  const list = asks(h, a),
    tiles = [...box.querySelectorAll<HTMLElement>(".tiles i")];
  box.querySelectorAll<HTMLButtonElement>("[data-ask]").forEach((b) =>
    b.addEventListener("click", () => {
      const k = Number(b.dataset.ask),
        q = list[k]!;
      box.querySelectorAll("[data-ask]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      const hit = tiles.filter((t) => {
        const on = q.is(Number(t.dataset.h), Number(t.dataset.a));
        t.classList.toggle("off", !on);
        return on;
      }).length;
      box.querySelector("[data-n]")!.textContent = k ? pc(chanceOf(grid, q.is)) : "100";
      box.querySelector("[data-say]")!.textContent = k ? `${q.label}: ${hit} of 100 matches` : "of 100 matches";
    }),
  );
};

/* ---------- radar ---------- */
export type Spoke = {
  label: string;
  unit?: string;
  home: number;
  away: number;
  range?: Record<Side, Range>;
  low: number;
  mid: number;
  high: number;
};
/** Both sides over the league: the edge is the most any side is expected to have in a match, the middle the least. */
export const radar = (S: Spoke[], name: Record<Side, string>, league: string) => {
  const R = 98,
    C = 230,
    H = 172,
    n = S.length,
    at = (i: number, r: number) => {
      const w = (i / n) * Math.PI * 2 - Math.PI / 2;
      return [C + Math.cos(w) * r * R, H + Math.sin(w) * r * R] as const;
    },
    scale = (s: Spoke, v: number) => 0.12 + 0.88 * Math.max(0, Math.min(1, (v - s.low) / (s.high - s.low || 1)));
  const ring = (f: (s: Spoke, i: number) => number) =>
      S.map((s, i) =>
        at(i, f(s, i))
          .map((v) => v.toFixed(1))
          .join(","),
      ).join(" "),
    say = (s: Spoke, k: Side) => `${n1(s[k])}${s.unit ?? ""}`;
  const text = S.map((s, i) => {
    const [x, y] = at(i, Math.abs(at(i, 1)[0] - C) < 20 ? 1.22 : 1.1),
      side = Math.abs(x - C) < 20 ? "middle" : x > C ? "start" : "end";
    const v = `${name.home} ${say(s, "home")}${s.range ? `, usually ${Math.round(s.range.home.p25)} to ${Math.round(s.range.home.p75)}` : ""}. ${name.away} ${say(s, "away")}${s.range ? `, usually ${Math.round(s.range.away.p25)} to ${Math.round(s.range.away.p75)}` : ""}. Usual in the ${league}: ${n1(s.mid)}${s.unit ?? ""}`;
    return `<g ${tip(`${s.label}. ${v}`)} class="spoke"><line x1="${C}" y1="${H}" x2="${at(i, 1)[0].toFixed(1)}" y2="${at(i, 1)[1].toFixed(1)}"/><text x="${x.toFixed(1)}" y="${(y - 5).toFixed(1)}" text-anchor="${side}">${esc(s.label)}</text><text class="num" x="${x.toFixed(1)}" y="${(y + 14).toFixed(1)}" text-anchor="${side}"><tspan class="mk" fill="${INK.home}">&#9632;</tspan> ${say(s, "home")} <tspan class="mk" dx="4" fill="${INK.away}">&#9632;</tspan> ${say(s, "away")}</text></g>`;
  }).join("");
  return `<figure class="radar"><svg data-jal-layer viewBox="-8 0 476 344" role="img" aria-label="${S.map((s) => `${esc(s.label)}: ${esc(name.home)} ${say(s, "home")}, ${esc(name.away)} ${say(s, "away")}`).join("; ")}">${[0.34, 0.56, 0.78, 1].map((r) => `<polygon class="web" points="${ring(() => r)}"/>`).join("")}<polygon class="usual" points="${ring((s) => scale(s, s.mid))}"/>${SIDES.map((k) => `<polygon class="area ${k}" points="${ring((s) => scale(s, s[k]))}"/>`).join("")}${SIDES.map(
    (k) =>
      S.map((s, i) => {
        const [x, y] = at(i, scale(s, s[k]));
        return `<circle class="${k}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4"/>`;
      }).join(""),
  ).join("")}${text}</svg>
<figcaption class="key wrap"><span>${mark("home")}${esc(name.home)}</span><span>${mark("away")}${esc(name.away)}</span><span><i class="dash" aria-hidden="true"></i>Usual in the ${esc(league)}</span></figcaption></figure>`;
};

/* ---------- threat wave ---------- */
/** Home threat above the middle line, away threat below it. The numbers are the chance of at least one goal in that quarter hour. */
export const wave = (x: string[], v: Record<Side, number[]>, name: Record<Side, string>) => {
  const top = Math.max(...v.home, ...v.away) * 1.08,
    W = 900,
    mid = 130,
    reach = 92,
    X = (i: number) => ((i + 0.5) / x.length) * W,
    Y = (p: number, s: Side) => mid + (s === "home" ? -1 : 1) * (p / top) * reach;
  const curve = (s: Side) => {
    const p = [[0, Y(v[s][0]! * 0.82, s)], ...v[s].map((q, i) => [X(i), Y(q, s)]), [W, Y(v[s].at(-1)! * 1.02, s)]] as [
      number,
      number,
    ][];
    let d = `M0 ${mid}L${p[0]![0]} ${p[0]![1].toFixed(1)}`;
    for (let i = 1; i < p.length; i++) {
      const a = p[i - 1]!,
        b = p[i]!,
        m = (a[0] + b[0]) / 2;
      d += `C${m.toFixed(1)} ${a[1].toFixed(1)} ${m.toFixed(1)} ${b[1].toFixed(1)} ${b[0].toFixed(1)} ${b[1].toFixed(1)}`;
    }
    return { fill: `${d}L${W} ${mid}Z`, line: d.slice(d.indexOf("L") + 1).replace(/^/, "M") };
  };
  const c = { home: curve("home"), away: curve("away") },
    goal = (p: number) => 1 - Math.exp(-p),
    peak = (s: Side) => v[s].indexOf(Math.max(...v[s]));
  return `<div class="wave"><div class="plot"><svg data-jal-layer viewBox="0 0 ${W} 260" preserveAspectRatio="none" aria-hidden="true">${SIDES.map((s) => `<path class="fill ${s}" d="${c[s].fill}"/><path class="edge ${s}" d="${c[s].line}"/>`).join("")}</svg><s class="mid" data-jal-layer></s><s class="half" data-jal-layer></s>
${SIDES.map((s) => v[s].map((p, i) => `<b class="${s}${i === peak(s) ? " peak" : ""}" style="left:${(X(i) / W) * 100}%;top:${(Y(p, s) / 260) * 100}%">${pc(goal(p))}</b>`).join("")).join("")}
${x.map((t, i) => `<div data-jal-layer class="hit" style="left:${(i / x.length) * 100}%;width:${100 / x.length}%" ${tip(`Minutes ${t}. A goal for ${name.home}: ${pc(goal(v.home[i]!))}. For ${name.away}: ${pc(goal(v.away[i]!))}`)}></div>`).join("")}</div><p class="xs">${x.map((t) => `<span>${t}</span>`).join("")}</p><p class="key wrap"><span>${mark("home")}${esc(name.home)}, above</span><span>${mark("away")}${esc(name.away)}, below</span></p></div>`;
};

/* ---------- where a man shoots ---------- */
const PARTS = ["Left, low", "Centre, low", "Right, low", "Left, high", "Centre, high", "Right, high"];
type Pick = {
  key: string;
  side: Side;
  label: string;
  aim: Aim;
  shots: number;
  target: number;
  own: number;
  years: number[] | null;
  plays?: number | undefined;
};
export const picksOf = (D: any): Pick[] =>
  SIDES.flatMap((side) => {
    const men = (D.players[side] as any[])
        .filter((p) => D.aim.players[side][p.player])
        .map((p) => ({
          p,
          aim: D.aim.players[side][p.player] as Aim,
          n: (p.shots.mean as number) * (p.plays ?? 1),
          plays: p.plays as number | undefined,
        }))
        .sort((x, y) => y.n - x.n),
      all = sum(men.map((m) => m.n)),
      mix = (f: (a: Aim) => number[], w: (m: (typeof men)[number]) => number) => {
        const t = sum(men.map(w));
        return f(men[0]!.aim).map((_, i) => sum(men.map((m) => f(m.aim)[i]! * w(m))) / t);
      };
    if (!men.length) return [];
    const one = (m: (typeof men)[number]): Pick => ({
      key: `${side}|${m.p.player}`,
      side,
      label: m.p.player,
      aim: m.aim,
      shots: m.n,
      target: m.n * sum(m.aim.ends.slice(0, 6)),
      own: m.aim.own,
      plays: m.plays,
      years: D.maps.players[m.p.player]?.years ?? null,
    });
    const ends = mix(
        (a) => a.ends,
        (m) => m.n,
      ),
      goes = PARTS.map((_, i) => {
        const w = men.map((m) => m.n * m.aim.ends[i]!);
        return sum(men.map((m, k) => m.aim.goes[i]! * w[k]!)) / (sum(w) || 1);
      }),
      grid = men[0]!.aim.grid.map((_, i) =>
        sum(men.map((m) => (m.aim.grid[i]! / (sum(m.aim.grid) || 1)) * m.n * sum(m.aim.ends.slice(0, 6)))),
      ),
      top = Math.max(...grid),
      feet = sum(men.map((m) => m.n * (1 - m.aim.headed)));
    return [
      {
        key: side,
        side,
        label: D[side].short,
        aim: {
          own: sum(men.map((m) => m.aim.own)),
          right: sum(men.map((m) => m.n * (1 - m.aim.headed) * m.aim.right)) / feet,
          headed: 1 - feet / all,
          ends,
          goes,
          grid: grid.map((v) => (v / top) * 99),
        },
        shots: D.stats[side].shots.mean,
        target: D.stats[side].shots_on_target.mean,
        own: sum(men.map((m) => m.aim.own)),
        years: null,
      } as Pick,
      ...men.slice(0, 7).map(one),
    ];
  });
export const shooting = (D: any) => {
  const P = picksOf(D);
  if (!P.length)
    return `<p class="fine">There is no open record of shots by player for the Championship, so where each man aims is left out here.</p>`; // no empty frame, no invented numbers
  const pic = (p: Pick) => {
    const s = D.photos[p.label]?.src ?? (p.key === p.side ? D[p.side].crest : null);
    return s
      ? `<img src="${s}" alt="" width="40" height="46" loading="lazy"${p.key === p.side ? ' class="badge"' : ""}>`
      : `<span class="none">${esc(initials(p.label))}</span>`;
  };
  return `<div class="aim">${SIDES.map(
    (s) =>
      `<div class="faces" role="group" aria-label="${esc(D[s].name)}">${P.filter((p) => p.side === s)
        .map(
          (p) =>
            `<button data-pick="${esc(p.key)}" aria-pressed="false">${pic(p)}<span>${esc(p.key === s ? "All" : p.label.split(" ").at(-1)!)}</span><small>${n1(p.shots)}</small></button>`,
        )
        .join("")}</div>`,
  ).join("")}
<div class="shot"><div><div class="seg" role="group" aria-label="Which shots"><button data-live="" aria-pressed="true">Forecast</button><button data-live="1" aria-pressed="false">This simulated match</button></div><p class="fine" data-what aria-live="polite"></p><figure data-aim></figure></div><div class="told" aria-live="polite" data-told></div></div></div>`;
};
const CLS = { goal: "scored", saved: "kept", missed: "astray", blocked: "stopped" } as const,
  END = { goal: "Goal", saved: "Saved", missed: "Missed", blocked: "Blocked" } as const,
  FOOT = { right: "right foot", left: "left foot", head: "header" } as const;
/** The shots behind the picture: forty that stand for the forecast, or those of the simulated match on this page. */
export const linesFor = (D: any, p: Pick, live: boolean): Line[] =>
  live
    ? (D.tl.events as any[])
        .filter(
          (e) =>
            (e.type === "shot" || e.type === "goal") &&
            e.side === p.side &&
            e.aim &&
            (p.key === p.side || e.player === p.label),
        )
        .map((e) => ({
          x: e.x,
          y: e.y,
          u: e.aim[0],
          v: e.aim[1],
          end:
            e.type === "goal"
              ? "goal"
              : (D.tl.events as any[]).some(
                    (s) => s.type === "save" && s.side !== e.side && s.t >= e.t && s.t - e.t < 0.12,
                  )
                ? "saved"
                : "missed",
          with: e.contact === "header" ? "head" : e.contact === "left foot" ? "left" : "right",
          who: e.player,
        }))
    : (D.aim.lines[p.side][p.key === p.side ? "" : p.label] ?? []);
/** A shot map as football pages draw it: a line from the boot to the goal, and above it the goal with a mark where each ball crosses. */
export const shotMap = (D: any, p: Pick, live: boolean) => {
  const W = 680,
    GW = 500,
    M = GW / 7.32,
    GH = 2.44 * M,
    gx = (W - GW) / 2,
    gy = 34,
    floor = gy + GH,
    PY = floor + 58,
    K = W / 68,
    L = linesFor(D, p, live),
    DEEP = Math.max(25, Math.min(40, Math.max(...L.map((l) => 105 - l.x), 0) + 2.5)),
    H = PY + DEEP * K,
    order = { missed: 0, blocked: 1, saved: 2, goal: 3 },
    list = L.toSorted((a, b) => order[a.end] - order[b.end]);
  const tipOf = (l: Line) =>
      tip(
        `${END[l.end]}. ${l.who ? `${l.who}, ` : ""}${FOOT[l.with]}, from ${Math.round(Math.hypot(105 - l.x, 34 - l.y))} metres`,
      ),
    px = (l: Line) => [l.y * K, PY + (105 - l.x) * K] as const,
    box = (half: number, deep: number) =>
      `<rect x="${W / 2 - half * K}" y="${PY}" width="${half * 2 * K}" height="${deep * K}"/>`;
  const line = (l: Line, i: number) => {
    const [x, y] = px(l),
      stop = l.end === "blocked" ? l.v : 1,
      tx = W / 2 + Math.max(-14, Math.min(14, l.u)) * K,
      ex = x + (tx - x) * stop,
      ey = y + (PY - y) * stop,
      len = Math.hypot(ex - x, ey - y);
    return `<g class="${CLS[l.end]}" ${tipOf(l)} style="--l:${len.toFixed(0)};--i:${i}"><line class="reach" x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${ex.toFixed(1)}" y2="${ey.toFixed(1)}"/><line class="fly" x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${ex.toFixed(1)}" y2="${ey.toFixed(1)}"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${l.end === "goal" ? 5.5 : 3.5}"/>${l.end === "blocked" ? `<path d="M${(ex - 4).toFixed(1)} ${(ey - 4).toFixed(1)}l8 8m0 -8l-8 8"/>` : ""}</g>`;
  };
  const spot = (l: Line) => {
    if (l.end === "blocked") return "";
    const inside = l.end === "goal" || l.end === "saved",
      x = W / 2 + (inside ? Math.max(-3.48, Math.min(3.48, l.u)) : l.u) * M,
      y = floor - (inside ? Math.min(2.26, l.v) : l.v) * M;
    if (x < 8 || x > W - 8 || y < 8) return "";
    return `<circle class="${CLS[l.end]}" cx="${x.toFixed(1)}" cy="${Math.min(floor - 4, y).toFixed(1)}" r="${l.end === "goal" ? 9 : 7}" ${tipOf(l)}/>`;
  };
  const n = (e: Line["end"]) => L.filter((l) => l.end === e).length,
    net = [
      ...Array.from({ length: 29 }, (_, i) => `M${(gx + (GW * (i + 1)) / 30).toFixed(1)} ${gy}V${floor.toFixed(1)}`),
      ...Array.from({ length: 9 }, (_, i) => `M${gx} ${(gy + (GH * (i + 1)) / 10).toFixed(1)}H${gx + GW}`),
    ].join("");
  return `<svg data-jal-layer class="shotmap ${p.side}" viewBox="0 0 ${W} ${H.toFixed(0)}" role="img" aria-label="${esc(p.label)}: ${(Object.keys(END) as Line["end"][]).map((e) => `${n(e)} ${END[e].toLowerCase()}`).join(", ")}"><rect class="air" width="${W}" height="${(floor + 6).toFixed(1)}"/><path class="net" d="${net}"/><path class="frame" d="M${gx - 3} ${(floor + 3).toFixed(1)}V${gy - 3}H${gx + GW + 3}V${(floor + 3).toFixed(1)}"/><rect class="grass" y="${(floor + 6).toFixed(1)}" width="${W}" height="${Math.max(0, Number(H.toFixed(0)) - floor - 6).toFixed(1)}"/>
<g class="marks"><path d="M0 ${PY.toFixed(1)}H${W}"/>${box(20.16, 16.5)}${box(9.16, 5.5)}<path d="M${W / 2 - 7.31 * K} ${(PY + 16.5 * K).toFixed(1)}A${9.15 * K} ${9.15 * K} 0 0 0 ${W / 2 + 7.31 * K} ${(PY + 16.5 * K).toFixed(1)}"/><circle cx="${W / 2}" cy="${(PY + 11 * K).toFixed(1)}" r="2.5"/></g><path class="mouthline" d="M${W / 2 - 3.66 * K} ${PY.toFixed(1)}H${W / 2 + 3.66 * K}"/>
<g class="shots">${list.map(line).join("")}</g><g class="ends">${list.map(spot).join("")}</g></svg><ul class="legend ${p.side}">${(
    ["goal", "saved", "missed", "blocked"] as const
  )
    .filter((e) => !live || e !== "blocked")
    .map(
      (e) =>
        `<li><svg viewBox="0 0 26 12" aria-hidden="true"><g class="${CLS[e]}"><line class="fly" x1="2" y1="6" x2="${e === "blocked" ? 16 : 24}" y2="6"/>${e === "blocked" ? '<path d="M13 2l8 8m0 -8l-8 8"/>' : ""}</g></svg>${END[e]} <b>${n(e)}</b></li>`,
    )
    .join("")}</ul>`;
};
export const told = (D: any, p: Pick) => {
  const a = p.aim,
    on = sum(a.ends.slice(0, 6)),
    cell = (i: number) =>
      `<td ${tip(`${PARTS[i]}: ${pc(a.ends[i]! / on)} of his shots on target, and ${pc(a.goes[i]!)} of those go in`)}><b>${pc(a.ends[i]! / on)}</b><span>${pc(a.goes[i]!)} go in</span></td>`,
    feet = [
      ["Left foot", (1 - a.right) * (1 - a.headed)],
      ["Right foot", a.right * (1 - a.headed)],
      ["Head", a.headed],
    ] as const,
    rest = [
      ["On target", on],
      ["Wide", a.ends[6]! + a.ends[7]!],
      ["Over", a.ends[8]!],
      ["Blocked", a.ends[9]!],
    ] as const,
    team = p.key === p.side;
  const bars = (l: readonly (readonly [string, number])[]) =>
    `<div class="mini">${l.map(([n, v]) => `<p ${tip(`${n}: ${pc(v, 1)}`)}><span>${n}</span><i style="--v:${(v * 100).toFixed(1)}%"></i><b>${pc(v)}</b></p>`).join("")}</div>`;
  return `<h3>${mark(p.side)}${esc(team ? D[p.side].name : p.label)}</h3><p class="lead"><b>${n1(p.shots)}</b> shots a match, <b>${n1(p.target)}</b> on target</p>${p.plays !== undefined && p.plays < 0.995 ? `<p class="fine">This includes the chance that he does not play. When he plays: ${n1(p.shots / p.plays)} shots.</p>` : ""}
<table class="mouth"><caption>Shots on target, seen by the ${team ? "shooters" : "shooter"}</caption><tbody><tr>${[3, 4, 5].map(cell).join("")}</tr><tr>${[0, 1, 2].map(cell).join("")}</tr></tbody></table>
<div class="pair"><div><h4>With</h4>${bars(feet)}</div><div><h4>Where they end</h4>${bars(rest)}</div></div>
<p class="fine">${team ? `Added up from every player, each by the shots he is expected to have.` : p.own ? `Where he shoots from: ${p.own} recorded shots of his own${p.years ? `, ${p.years[0]} to ${p.years[1]}` : ""}${p.own < 60 ? ", completed with the average of his position" : ""}.` : "There is no open record of his own shots, so the average of his position and stronger foot is used."} Which part of the goal: ${D.aim.basis.shots.toLocaleString("en")} recorded shots from the same places with the same foot.</p>`;
};
export const wireShooting = (root: HTMLElement, D: any) => {
  const box = root.querySelector<HTMLElement>(".aim");
  if (!box) return;
  const P = picksOf(D),
    map = box.querySelector<HTMLElement>("[data-aim]")!,
    words = box.querySelector<HTMLElement>("[data-told]")!,
    what = box.querySelector<HTMLElement>("[data-what]")!;
  let key = "",
    live = false;
  const show = () => {
    const p = P.find((x) => x.key === key)!,
      n = linesFor(D, p, live).length,
      many = LINES / (p.shots || 1);
    box
      .querySelectorAll<HTMLButtonElement>("[data-pick]")
      .forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.pick === key)));
    box
      .querySelectorAll<HTMLButtonElement>("[data-live]")
      .forEach((b) => b.setAttribute("aria-pressed", String(!!b.dataset.live === live)));
    map.innerHTML = shotMap(D, p, live);
    words.innerHTML = told(D, p);
    what.textContent = live
      ? n
        ? `${n} ${n === 1 ? "shot" : "shots"} in the match you can watch on this page.`
        : "No shot in the match you can watch on this page."
      : `${LINES} shots drawn from the forecast, about as many as in ${many >= 1.5 ? `${Math.round(many)} matches` : "one match"}.`;
  };
  box.addEventListener("click", (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>("button");
    if (!b) return;
    if (b.dataset.pick) key = b.dataset.pick;
    else if (b.dataset.live !== undefined) live = !!b.dataset.live;
    else return;
    show();
  });
  const best = SIDES.flatMap((s) =>
    (D.players[s] as any[]).map((q) => ({ k: `${s}|${q.player}`, v: q.score as number })),
  )
    .sort((x, y) => y.v - x.v)
    .find((x) => P.some((p) => p.key === x.k));
  key = best?.k ?? P[0]!.key;
  show();
};
