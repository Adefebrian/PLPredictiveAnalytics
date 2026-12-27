/**
 * Every man's rating and who ends as the best of the match.
 * The forecast is the average over all simulated matches; the other view is the one match played out on this page.
 * The scale is this project's own, 0 to 10, where an ordinary match is 6.5.
 */
import { placesOf, seat } from "./forms.ts";
import { mark, SIDES, type Side } from "./ink.ts";
import { esc, initials, n1, pc, type Range } from "./text.ts";
import type { createLive } from "./live.ts";

type Live = ReturnType<typeof createLive>;
type Mode = "match" | "average" | "good";
/** The chance that he ends at 7 or better, read off his own range. */
const good = (r: Range | undefined): number | null => {
  if (!r) return null;
  const q: [number, number][] = [
    [r.p05, 0.05],
    [r.p25, 0.25],
    [r.p50, 0.5],
    [r.p75, 0.75],
    [r.p95, 0.95],
  ];
  if (7 >= r.p95) return 0.05 * Math.exp((-(7 - r.p95) * 3) / Math.max(0.2, r.p95 - r.p75));
  if (7 <= r.p05) return 0.97;
  for (let i = 1; i < q.length; i++)
    if (7 <= q[i]![0]) {
      const [a, pa] = q[i - 1]!,
        [b, pb] = q[i]!;
      return 1 - (pa + ((7 - a) / Math.max(1e-6, b - a)) * (pb - pa));
    }
  return 0.05;
};
type Man = {
  side: Side;
  player: string;
  p: any;
  rating: number | null;
  best: number;
  /** He is the best man of the match on this page. */ won: boolean;
  good: number | null;
  on: number;
  off: number;
};
const BANDS = [
  ["r1", "Under 6"],
  ["r2", "6 to 7"],
  ["r3", "7 to 8"],
  ["r4", "8 or more"],
] as const;
const band = (r: number | null) => (r === null ? "r0" : r < 6 ? "r1" : r < 7 ? "r2" : r < 8 ? "r3" : "r4");
const surname = (s: string) => {
  const w = s.split(" ");
  return w.length > 1 && /^(van|de|da|dos|el|al|di|le|ter)$/i.test(w.at(-2)!) ? w.slice(-2).join(" ") : w.at(-1)!;
};
const id = (m: { side: Side; player: string }) => `${m.side}|${m.player}`;

/** A side in its rows from the goalkeeper forward, each row from the left touchline to the right one. */
const rowsOf = (men: any[], shape: string) => {
  const slots = placesOf(shape)
      .map((s, i) => ({ s, man: men[i] }))
      .filter((x) => x.man)
      .sort((a, b) => a.s.front - b.s.front || a.s.y - b.s.y),
    counts = [1, ...shape.split("-").map(Number)];
  let at = 0;
  return counts
    .map((n) =>
      slots
        .slice(at, (at += n))
        .sort((a, b) => a.s.y - b.s.y)
        .map((x) => x.man),
    )
    .filter((r) => r.length);
};

/** The likeliest eleven: one goalkeeper and the ten most certain starters, in the likeliest shape. */
const likeliest = (D: any, side: Side) => {
  const list = [...D.players[side]].sort((a: any, b: any) => (b.starts ?? 0) - (a.starts ?? 0)),
    keeper = list.find((p: any) => p.position === "Goalkeeper"),
    men = [keeper, ...list.filter((p: any) => p.position !== "Goalkeeper").slice(0, 10)].filter(Boolean),
    shape = D.formations[side][0].formation as string;
  return {
    shape,
    men: seat(men, shape, (n) => {
      const p = men.find((x: any) => x.player === n),
        b = D.bodies[n];
      return {
        height: b?.height_cm,
        foot: b?.foot,
        score: p?.score,
        assist: p?.assist,
        place: D.maps.players[n]?.place,
      };
    }),
  };
};

const view = (D: any, L: Live | undefined, mode: Mode) => {
  const live = mode === "match";
  const men: Man[] = SIDES.flatMap((side) =>
    D.players[side].map((p: any) => {
      const x = L?.spell(side, p.player);
      return {
        side,
        player: p.player,
        p,
        rating: live ? (x ? L!.player(90, side, p.player).rating : null) : (p.rating?.mean ?? null),
        best: p.best ?? 0,
        won: live && !!L!.best(90).get(`${side}:${p.player}`),
        good: good(p.rating),
        on: x?.on ?? -1,
        off: x?.off ?? -1,
      };
    }),
  );
  const sides = SIDES.map((side, k) => {
    const own = men.filter((m) => m.side === side),
      of = (n: string) => own.find((m) => m.player === n)!;
    const set = live ? { shape: D.forms[k][0].shape as string, men: D.eleven[k] as any[] } : likeliest(D, side);
    const rows = rowsOf(set.men, set.shape).map((r) => r.map((x: any) => of(x.player)).filter(Boolean)),
      started = new Set(set.men.map((x: any) => x.player));
    const bench = live
      ? own.filter((m) => m.on > 0).sort((a, b) => a.on - b.on)
      : own
          .filter((m) => !started.has(m.player))
          .sort((a, b) => (b.p.on ?? 0) - (a.p.on ?? 0))
          .slice(0, 5);
    return { side, shape: set.shape, rows, bench };
  });
  return { men: men.sort((a, b) => b.best - a.best || (b.rating ?? 0) - (a.rating ?? 0)), sides };
};

const say = (m: Man, mode: Mode) =>
  mode === "good" ? (m.good === null ? "n/a" : pc(m.good)) : m.rating === null ? "n/a" : m.rating.toFixed(1);
const chip = (m: Man, mode: Mode) =>
  `<b class="rate ${mode === "good" ? (m.good === null ? "r0" : m.good < 0.15 ? "r1" : m.good < 0.25 ? "r2" : m.good < 0.35 ? "r3" : "r4") : band(m.rating)}">${say(m, mode)}</b>`;
const STEPS: Record<Mode, readonly (readonly [string, string])[]> = {
  match: BANDS,
  average: BANDS,
  good: [
    ["r1", "Under 15%"],
    ["r2", "15 to 25%"],
    ["r3", "25 to 35%"],
    ["r4", "35% or more"],
  ],
};
const TOLD: Record<Mode, string> = {
  match:
    "Every player's rating at full time in the simulated match on this page. Another simulation would give other ratings.",
  average:
    "The average over every simulated match. Good and bad days even out, so these numbers always lie close to 6.5. The range on the card below says more.",
  good: "The chance that he ends the match with a rating of 7 or better, if he plays.",
};
const face = (D: any, name: string) => {
  const s = D.photos[name]?.src;
  return s
    ? `<img src="${s}" alt="" width="40" height="46" loading="lazy">`
    : `<span class="none">${esc(initials(name))}</span>`;
};

/** From a poor match to a great one: the thin line holds nine matches in ten, the thick one the middle half. */
const spread = (r: Range, now: number | null) => {
  const lo = 4,
    hi = 9.5,
    x = (v: number) => (((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * 300 + 10).toFixed(1);
  return `<svg class="spread" viewBox="0 0 320 58" role="img" aria-label="Nine matches in ten end between ${r.p05.toFixed(1)} and ${r.p95.toFixed(1)}, half of them between ${r.p25.toFixed(1)} and ${r.p75.toFixed(1)}">${[4, 5, 6, 7, 8, 9].map((v) => `<line class="tick" x1="${x(v)}" x2="${x(v)}" y1="6" y2="36"/><text x="${x(v)}" y="54">${v}</text>`).join("")}<line class="thin" x1="${x(r.p05)}" x2="${x(r.p95)}" y1="21" y2="21"/><line class="thick" x1="${x(r.p25)}" x2="${x(r.p75)}" y1="21" y2="21"/><line class="mid" x1="${x(r.p50)}" x2="${x(r.p50)}" y1="11" y2="31"/>${now === null ? "" : `<circle cx="${x(now)}" cy="21" r="7"/>`}</svg>`;
};

const card = (D: any, m: Man, mode: Mode, top: Man, won: Man | undefined) => {
  const p = m.p,
    r = p.rating as Range | undefined,
    keeper = p.position === "Goalkeeper",
    live = mode === "match",
    facts: [string, string][] = [
      ["7 or better", m.good === null ? "n/a" : pc(m.good)],
      ["Scores", pc(p.score)],
      ["Assists", pc(p.assist)],
      keeper && p.saves ? ["Saves", n1(p.saves.mean)] : ["Shots", p.shots ? n1(p.shots.mean) : "n/a"],
      ["Plays", p.plays === undefined ? "n/a" : pc(p.plays)],
    ];
  const crown = m === won ? "Man of the match in this simulated match" : m === top ? "Likeliest man of the match" : "";
  return `<div class="top">${face(D, m.player)}<div><h3>${esc(m.player)}</h3><p>${mark(m.side)}${esc(D[m.side].short)}, ${esc((p.position ?? "").toLowerCase())}</p>${crown ? `<p class="crown">${crown}</p>` : ""}</div>${chip(m, mode === "good" ? "average" : mode)}</div>
<p class="answer"><b>${pc(m.best)}</b><span>chance to be man of the match</span></p>
${r ? `<div><p class="lead">When he plays: ${r.p05.toFixed(1)} to ${r.p95.toFixed(1)} in nine out of ten matches${live && m.rating !== null ? `, ${m.rating.toFixed(1)} in this simulation` : ""}</p>${spread(r, live ? m.rating : null)}</div>` : ""}
<dl>${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>`;
};

export const ratings = (D: any, L?: Live) =>
  D.players.home.some((p: any) => p.rating)
    ? `<div class="ratings" data-ratings>
<div><div class="seg" role="group" aria-label="Which ratings">${(
        [
          ["match", "This simulation"],
          ["average", "Average"],
          ["good", "7 or better"],
        ] as const
      )
        .filter(([k]) => L || k !== "match")
        .map(([k, l], i) => `<button data-of="${k}" aria-pressed="${i === 0}">${l}</button>`)
        .join("")}</div><p class="fine" data-told aria-live="polite"></p></div>
<div class="field" data-field></div>
<div class="best"><div class="one" data-one aria-live="polite"></div><div data-race></div></div></div>`
    : "";

export const wireRatings = (root: HTMLElement, D: any, L?: Live) => {
  const box = root.querySelector<HTMLElement>("[data-ratings]");
  if (!box) return;
  const at = (k: string) => box.querySelector<HTMLElement>(`[data-${k}]`)!,
    field = at("field"),
    one = at("one"),
    race = at("race"),
    told = at("told");
  let mode: Mode = L ? "match" : "average",
    V = view(D, L, mode),
    chosen = "";
  const man = (m: Man) =>
    `<button class="man-on" data-man="${esc(id(m))}" aria-pressed="false" aria-label="${esc(m.player)}, ${mode === "good" ? "chance of 7 or better" : "rating"} ${say(m, mode)}"><span class="pair">${face(D, m.player)}${chip(m, mode)}</span><span class="nm">${esc(surname(m.player))}</span></button>`;
  const choose = (key: string) => {
    const m = V.men.find((x) => id(x) === key) ?? V.men[0]!;
    chosen = id(m);
    box
      .querySelectorAll<HTMLButtonElement>("[data-man]")
      .forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.man === chosen)));
    one.innerHTML = card(
      D,
      m,
      mode,
      V.men[0]!,
      V.men.find((x) => x.won),
    );
  };
  const draw = () => {
    V = view(D, L, mode);
    const live = mode === "match";
    told.textContent = TOLD[mode];
    field.innerHTML = `<div class="turf"><div class="lines" data-jal-layer aria-hidden="true"><i></i><i></i></div>${V.sides.map((s) => `<div class="eleven ${s.side}">${s.rows.map((r) => `<div class="row">${r.map(man).join("")}</div>`).join("")}</div>`).join("")}</div>
<div class="benches">${V.sides.map((s) => `<div><h3>${mark(s.side)}${esc(D[s.side].short)}, ${esc(s.shape)}<span>${live ? "came on" : "likeliest from the bench"}</span></h3><div class="row">${s.bench.map(man).join("") || `<p class="fine">Nobody</p>`}</div></div>`).join("")}</div>
<ul class="levels">${STEPS[mode].map(([c, l]) => `<li><i class="${c}"></i>${l}</li>`).join("")}</ul>`;
    const all = V.men.filter((m) => m.best > 0),
      top = all[0]?.best || 1,
      line = (m: Man, i: number) =>
        `<li><button data-man="${esc(id(m))}" aria-pressed="false"><em>${i + 1}</em>${face(D, m.player)}<p><span>${esc(m.player)}</span><i class="${m.side}" style="--v:${((m.best / top) * 100).toFixed(1)}%"></i></p><b>${pc(m.best)}</b></button></li>`;
    if (!race.innerHTML)
      race.innerHTML = `<h3>Chance to be man of the match</h3><ol>${all.slice(0, 6).map(line).join("")}</ol><details><summary>All ${all.length} players</summary><ol>${all
        .slice(6)
        .map((m, i) => line(m, i + 6))
        .join("")}</ol></details>`;
    choose(chosen || id((live && V.men.find((m) => m.won)) || V.men[0]!));
  };
  box.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (!b) return;
    if (b.dataset.man) return choose(b.dataset.man);
    if (b.dataset.of) {
      mode = b.dataset.of as Mode;
      box
        .querySelectorAll<HTMLButtonElement>("[data-of]")
        .forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      draw();
    }
  });
  draw();
};
