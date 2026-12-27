/**
 * Colours and chart pieces for every page.
 *
 * One rule for colour: orange is always the home side, blue always the away side, grey is a draw or neither.
 * The pair was tested for colour-blind readers on this dark ground (dE 27 for the hardest case, 31 for everyone).
 * Club colours stay on the shirts and crests. Yellow marks what the reader has chosen and nothing else.
 *
 * One rule for form: the charts football readers already know. Two sides: a match-screen row with a bar from the middle.
 * Half time to full time: the nine-box table. Change over time: lines. Where: a pitch, or the goal itself.
 * Text is always in the text colours; a coloured mark beside it says whose it is.
 */
import { esc, initials, n1, pc, type Range } from "./text.ts";
export type Side = "home" | "away";
export type Outcome = Side | "draw";
export const SIDES: Side[] = ["home", "away"];
export const INK: Record<Outcome, string> = { home: "#E0752B", away: "#4A90F0", draw: "#8A949C" };

/** Label places along a line of 100, kept at least a label apart and inside it. */
const spaced = (at: number[], room: number) => {
  const o = at.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  for (let i = 1; i < o.length; i++) o[i]!.v = Math.max(o[i]!.v, o[i - 1]!.v + room);
  for (let i = o.length - 1, end = 100; i >= 0; i--, end = o[i + 1]!.v - room) o[i]!.v = Math.min(o[i]!.v, end);
  const out: number[] = [];
  for (const x of o) out[x.i] = x.v;
  return out;
};
const tip = (t: string) => `data-tip="${esc(t)}"`,
  pct = (v: number) => `${(v * 100).toFixed(2)}%`;
export const mark = (o: Outcome) => `<i class="mark ${o}" aria-hidden="true"></i>`;
export const key = (home: string, away: string) =>
  `<p class="key">${mark("home")}<span>${esc(home)}</span>${mark("away")}<span>${esc(away)}</span></p>`;

/** Three chances that add up to one: a thin bar, its numbers above in plain ink. */
export const split = (c: Record<Outcome, number>, name: Record<Outcome, string>) =>
  `<div class="split">${(["home", "draw", "away"] as const).map((k) => `<div class="${k}" ${tip(`${name[k]}: ${pc(c[k], 2)}`)}><b>${pc(c[k])}</b><span>${esc(name[k])}</span></div>`).join("")}<p aria-hidden="true">${(["home", "draw", "away"] as const).map((k) => `<i class="${k}" style="flex:${c[k]}"></i>`).join("")}</p></div>`;

/** Every score. The hue says who wins, the strength how likely; the frame is the likeliest one. */
export const scoreMap = (G: number[][], home: string, away: string, best: { home: number; away: number }) => {
  const top = Math.max(...G.flat()),
    n = G.length - 1,
    t = (i: number) => (i === n ? `${n}+` : String(i));
  return `<div class="scoremap"><p class="across">${mark("away")}${esc(away)} goals</p><p class="down">${mark("home")}${esc(home)} goals</p>
<table><thead><tr><td></td>${G[0]!.map((_, a) => `<th scope="col">${t(a)}</th>`).join("")}</tr></thead><tbody>${G.map((r, h) => `<tr><th scope="row">${t(h)}</th>${r.map((p, a) => `<td class="${h > a ? "home" : h < a ? "away" : "draw"}${h === best.home && a === best.away ? " likeliest" : ""}${p < 0.01 ? " faint" : ""}" style="--v:${Math.round((p / top) ** 0.75 * 72)}%" ${tip(`${home} ${t(h)}, ${away} ${t(a)}: ${pc(p, 2)}`)}>${p < 0.001 ? "&lt;0.1" : (p * 100).toFixed(1)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
};

/** Two sides on the same question, back to back from one middle line. */
export const mirror = (
  rows: { label: string; home: number; away: number; tip?: [string, string] }[],
  write: (v: number) => string = (v) => pc(v),
) => {
  const top = Math.max(...rows.flatMap((r) => [r.home, r.away])) || 1;
  return `<div class="mirror">${rows.map((r) => `<div><b>${write(r.home)}</b><i class="home" style="--v:${pct(r.home / top)}" ${tip(r.tip?.[0] ?? `${r.label}: ${pc(r.home, 2)}`)}></i><span>${esc(r.label)}</span><i class="away" style="--v:${pct(r.away / top)}" ${tip(r.tip?.[1] ?? `${r.label}: ${pc(r.away, 2)}`)}></i><b>${write(r.away)}</b></div>`).join("")}</div>`;
};

/** Two lines over the match, named where they end. */
export const lines = (
  x: string[],
  v: Record<Side, number[]>,
  name: Record<Side, string>,
  say: (i: number) => string,
) => {
  const top = Math.ceil(Math.max(...v.home, ...v.away) * 10 + 0.4) / 10,
    X = (i: number) => (i / (x.length - 1)) * 100,
    Y = (p: number) => 100 - (p / top) * 100,
    ticks = [0, top / 2, top],
    ends = spaced([Y(v.home.at(-1)!), Y(v.away.at(-1)!)], 10);
  return `<div class="lines"><div class="plot" data-jal-layer>${ticks.map((t) => `<s style="top:${Y(t)}%"><span>${t.toFixed((t * 10) % 1 ? 2 : 1)}</span></s>`).join("")}
<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${SIDES.map((s) => `<polyline class="${s}" points="${v[s].map((p, i) => `${X(i)},${Y(p).toFixed(2)}`).join(" ")}"/>`).join("")}</svg>
${SIDES.map((s, k) => v[s].map((p, i) => `<i class="dot ${s}" style="left:${X(i)}%;top:${Y(p).toFixed(2)}%"></i>`).join("") + `<em style="top:${ends[k]!.toFixed(2)}%">${esc(name[s])}</em>`).join("")}
${x.map((_, i) => `<div class="hit" style="left:${X(i)}%" ${tip(say(i))}></div>`).join("")}</div><p class="xs">${x.map((t, i) => `<span style="left:${X(i)}%">${t}</span>`).join("")}</p></div>`;
};

/** Half time against full time, the table every football page knows: rows are the break, columns the result. */
export const halfFull = (hf: Record<string, number>, name: Record<Side, string>) => {
  const K = ["home", "draw", "away"] as const,
    top = Math.max(...Object.values(hf)),
    sum = (f: (a: string, b: string) => boolean) =>
      K.reduce((s, a) => s + K.reduce((t, b) => t + (f(a, b) ? hf[`${a}/${b}`]! : 0), 0), 0);
  const at = { home: `${name.home} lead`, draw: "Level", away: `${name.away} lead` },
    end = { home: `${name.home} win`, draw: "Draw", away: `${name.away} win` };
  return `<div class="scroll"><table class="halffull"><thead><tr><th scope="col">At half time</th>${K.map((b) => `<th scope="col">${mark(b)}${esc(end[b])}</th>`).join("")}<th scope="col">Together</th></tr></thead><tbody>${K.map(
    (a) =>
      `<tr><th scope="row">${mark(a)}${esc(at[a])}</th>${K.map((b) => {
        const p = hf[`${a}/${b}`]!;
        return `<td class="${b}" style="--v:${Math.round((p / top) ** 0.75 * 72)}%" ${tip(`${at[a]} at half time, then ${b === "draw" ? "a draw" : end[b]}: ${pc(p, 2)}`)}>${pc(p)}</td>`;
      }).join("")}<td class="sum">${pc(sum((x) => x === a))}</td></tr>`,
  ).join(
    "",
  )}<tr><th scope="row">Full time</th>${K.map((b) => `<td class="sum">${pc(sum((_, y) => y === b))}</td>`).join("")}<td class="sum"></td></tr></tbody></table></div>`;
};

/**
 * Two sides, one row per statistic: number, name, number, and under it a bar for each side growing out from the middle,
 * as on a match screen. A count is drawn against the bigger of the two; a chance against certainty.
 */
export type Versus = { label: string; unit?: string; home: Range | number; away: Range | number };
export const versus = (rows: Versus[], name: Record<Side, string>) =>
  `<div class="versus"><header><span>${mark("home")}${esc(name.home)}</span><span>${esc(name.away)}${mark("away")}</span></header>${rows
    .map((r) => {
      const chance = typeof r.home === "number",
        u = r.unit ?? "",
        v = SIDES.map((s) => (typeof r[s] === "number" ? (r[s] as number) : (r[s] as Range).mean)) as [number, number],
        top = chance ? 1 : Math.max(...v) || 1,
        say = (x: number) => (chance ? pc(x) : `${n1(x)}${u}`),
        span = (s: Side) => {
          const q = r[s] as Range;
          return `${Math.round(q.p25)}-${Math.round(q.p75)}${u}`;
        };
      const words = SIDES.map((s, k) =>
        chance
          ? `${name[s]} ${pc(v[k]!, 2)}`
          : `${name[s]} ${n1(v[k]!)}${u} on average, nine in ten matches ${Math.round((r[s] as Range).p05)} to ${Math.round((r[s] as Range).p95)}${u}`,
      ).join(". ");
      return `<div class="row" ${tip(`${r.label}. ${words}`)}><p><b${v[0] > v[1] ? ' class="up"' : ""}>${say(v[0])}</b>${chance ? "" : `<small>${span("home")}</small>`}<span>${esc(r.label)}</span>${chance ? "" : `<small>${span("away")}</small>`}<b${v[1] > v[0] ? ' class="up"' : ""}>${say(v[1])}</b></p><p class="bars" aria-hidden="true"><i class="home" style="--v:${pct(v[0] / top)}"></i><i class="away" style="--v:${pct(v[1] / top)}"></i></p></div>`;
    })
    .join("")}</div>`;

export type Name = { player: string; side: Side; p: number; note?: string };
/** The likeliest names for one question. The bar is measured against the first of them. */
export const leaders = (title: string, list: Name[], photo: (n: string) => string | null, more = "") =>
  `<div class="leaders"><h3>${esc(title)}</h3><ol>${list
    .map((x) => {
      const pic = photo(x.player);
      return `<li ${tip(`${x.player}: ${pc(x.p, 2)}`)}>${pic ? `<img src="${pic}" alt="" width="40" height="46" loading="lazy">` : `<span class="none">${esc(initials(x.player))}</span>`}<p><span>${esc(x.player)}</span><i class="${x.side}" style="--v:${pct(x.p / (list[0]?.p || 1))}"></i></p><b>${pc(x.p)}</b></li>`;
    })
    .join("")}</ol>${more}</div>`;

/** Who goes past his man: the whole bar is how often he tries in a match he plays, the strong part how often it comes off. */
export const beaters = (
  title: string,
  side: Side,
  list: { player: string; tried: number; won: number; any: number }[],
  photo: (n: string) => string | null,
) => {
  const most = Math.max(...list.map((x) => x.tried), 0.01);
  return `<div class="leaders beaters"><h3>${mark(side)}${esc(title)}</h3><ol>${list
    .map((x) => {
      const pic = photo(x.player);
      return `<li ${tip(`${x.player}: wins at least one dribble, ${pc(x.any, 1)}`)}>${pic ? `<img src="${pic}" alt="" width="40" height="46" loading="lazy">` : `<span class="none">${esc(initials(x.player))}</span>`}<p><span>${esc(x.player)}</span><i class="${side}" style="--v:${pct(x.tried / most)};--w:${pct(x.won / x.tried)}"></i></p><b>${x.won.toFixed(1)}<small> of ${x.tried.toFixed(1)}</small></b></li>`;
    })
    .join("")}</ol></div>`;
};

/** One question, several answers, nobody's side: plain bars. */
export const ranked = (rows: { label: string; p: number }[], against = 1) =>
  `<div class="ranked">${rows.map((r) => `<div ${tip(`${r.label}: ${pc(r.p, 2)}`)}><span>${esc(r.label)}</span><i style="--v:${pct(r.p / against)}"></i><b>${pc(r.p)}</b></div>`).join("")}</div>`;
