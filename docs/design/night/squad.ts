/** Free kicks and who takes them, who can play and until when, and who comes off the bench. */
import { mark } from "./ink.ts";
import { esc, pc } from "./text.ts";
import { mulberry } from "./aim.ts";
type Side = "home" | "away";
const SIDES: Side[] = ["home", "away"],
  sum = (v: number[]) => v.reduce((a, b) => a + b, 0),
  n1 = (v: number) => v.toFixed(1),
  tip = (t: string) => `data-tip="${esc(t)}"`,
  whole = (p: number) => (p > 0 ? pc(p) : "out");

/* ---------- data, made once when the page is built ---------- */
export type Coming = { code: string; home: boolean; day: string };
export type Man = {
  player: string;
  position?: string;
  status: string;
  missed: number;
  banned?: number;
  next: number[];
  hurt: number;
  leaving?: { status: string; chance: number; to?: string; last?: string; source?: string };
  arriving?: { status: string; from?: string; source?: string };
};
/** The squad's chances to be available for this match and the five after it. */
export const squadOf = (
  availability: any[],
  fixtures: any[],
  clubs: any[],
  club: string,
  id: string,
  many = 6,
): { matches: Coming[]; men: Man[] } => {
  const left = fixtures
      .filter((f) => (f.home === club || f.away === club) && f.status !== "finished" && !f.score && f.forecast)
      .toSorted((a, b) => a.kickoff_utc.localeCompare(b.kickoff_utc)),
    k = Math.max(
      0,
      left.findIndex((f) => String(f.id) === String(id)),
    ),
    code = (s: string) => clubs.find((c) => c.slug === s)?.code ?? s;
  return {
    matches: left
      .slice(k, k + many)
      .map((f) => ({
        code: code(f.home === club ? f.away : f.home),
        home: f.home === club,
        day: f.kickoff_utc.slice(0, 10),
      })),
    men: availability
      .filter((a) => a.club === club)
      .map((a) => ({
        player: a.player,
        position: a.position,
        status: a.status,
        missed: a.missed,
        banned: a.banned,
        next: a.next.slice(k, k + many),
        hurt: a.hurt.any,
        leaving: a.leaving && {
          status: a.leaving.status,
          chance: a.leaving.chance,
          to: a.leaving.to,
          last: a.leaving.last_day,
          source: a.leaving.source,
        },
        arriving: a.arriving && { status: a.arriving.status, from: a.arriving.first_day, source: a.arriving.source },
      })),
  };
};

/* ---------- free kicks ---------- */
type Zone = {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  expected: number;
  direct: number;
  cross: number;
  short: number;
  goal: number;
};
type Kick = { x: number; y: number; how: "direct" | "cross" | "short"; to: [number, number]; goal: number };
export const KICKS = 40;
/** Forty free kicks that stand for the forecast: how many of each kind come from each area is the forecast's, the exact blade of grass is drawn. */
export const kicksOf = (zones: Zone[], seed: number): Kick[] => {
  const rand = mulberry(seed ^ 0x51ed),
    all = sum(zones.map((z) => z.expected)) || 1,
    cells = zones.flatMap((z) =>
      (["direct", "cross", "short"] as const).map((how) => ({ z, how, n: (z.expected * z[how] * KICKS) / all })),
    ),
    n = cells.map((c) => Math.floor(c.n));
  cells
    .map((c, i) => ({ i, r: c.n - n[i]! }))
    .toSorted((a, b) => b.r - a.r)
    .slice(0, KICKS - sum(n))
    .forEach((c) => {
      n[c.i]!++;
    });
  return cells.flatMap(({ z, how }, i) =>
    Array.from({ length: n[i]! }, (): Kick => {
      let x = 0,
        y = 0;
      for (let k = 0; k < 40; k++) {
        x = z.x0 + rand() * (z.x1 - z.x0);
        y = z.y0 + rand() * (z.y1 - z.y0);
        if (!(x > 88.2 && Math.abs(y - 34) < 20.6) && x < 104) break;
      }
      return {
        x,
        y,
        how,
        goal: z.goal,
        to:
          how === "direct"
            ? [105, 34 + (rand() - 0.5) * 6.4]
            : how === "cross"
              ? [94 + rand() * 7, 34 + (rand() - 0.5) * 13 + (34 - y) * 0.08]
              : [Math.min(104, x + (rand() - 0.35) * 9), Math.min(67, Math.max(1, y + (rand() - 0.5) * 12))],
      };
    }),
  );
};
const HOW = { direct: "Shot at goal", cross: "Crossed into the box", short: "Played short" } as const;
export const kickMap = (D: any, side: Side) => {
  const W = 680,
    K = W / 68,
    DEEP = 47,
    PAD = 16,
    H = PAD + DEEP * K,
    list = kicksOf(D.dead[side].free_kicks, side === "home" ? 5 : 6),
    P = (x: number, y: number) => `${(y * K).toFixed(1)} ${(PAD + (105 - x) * K).toFixed(1)}`,
    box = (half: number, deep: number) =>
      `<rect x="${W / 2 - half * K}" y="${PAD}" width="${half * 2 * K}" height="${deep * K}"/>`,
    rank = { short: 0, cross: 1, direct: 2 };
  const one = (k: Kick, i: number) => {
    const far = Math.round(Math.hypot(105 - k.x, 34 - k.y)),
      mx = (k.x + k.to[0]) / 2,
      my = (k.y + k.to[1]) / 2,
      bow = k.how === "cross" ? (k.y > 34 ? 1 : -1) * 4.2 : k.how === "direct" ? (k.y > 34 ? 1 : -1) * 1.4 : 0,
      len = Math.hypot(k.to[0] - k.x, k.to[1] - k.y) * K * 1.1;
    return `<g class="${k.how}" ${tip(`${HOW[k.how]}, from ${far} metres. A free kick from here ends in a goal ${pc(k.goal)} of the time`)} style="--l:${len.toFixed(0)};--i:${i}"><path class="fly" d="M${P(k.x, k.y)}Q${P(mx, my + bow)} ${P(k.to[0], k.to[1])}"/><circle cx="${(k.y * K).toFixed(1)}" cy="${(PAD + (105 - k.x) * K).toFixed(1)}" r="${k.how === "short" ? 3 : 4.5}"/></g>`;
  };
  const n = (h: Kick["how"]) => list.filter((k) => k.how === h).length;
  return `<svg data-jal-layer class="kickmap ${side}" viewBox="0 0 ${W} ${H.toFixed(0)}" role="img" aria-label="${esc(D[side].name)}: of ${KICKS} free kicks ${n("direct")} are struck at goal, ${n("cross")} swung into the box and ${n("short")} played short"><rect class="grass" width="${W}" height="${H.toFixed(0)}"/><g class="marks"><path d="M0 ${PAD}H${W}"/>${box(20.16, 16.5)}${box(9.16, 5.5)}<path d="M${W / 2 - 7.31 * K} ${PAD + 16.5 * K}A${9.15 * K} ${9.15 * K} 0 0 0 ${W / 2 + 7.31 * K} ${PAD + 16.5 * K}"/><circle cx="${W / 2}" cy="${PAD + 11 * K}" r="2.5"/></g><path class="mouthline" d="M${W / 2 - 3.66 * K} ${PAD}H${W / 2 + 3.66 * K}"/>${list
    .toSorted((a, b) => rank[a.how] - rank[b.how])
    .map(one)
    .join(
      "",
    )}</svg><ul class="legend kicks ${side}">${(["direct", "cross", "short"] as const).map((h) => `<li><svg viewBox="0 0 26 12" aria-hidden="true"><g class="${h}"><path class="fly" d="M2 ${h === "cross" ? "10Q13 -2 24 8" : "6H24"}"/></g></svg>${HOW[h]} <b>${n(h)}</b></li>`).join("")}</ul>`;
};
const KINDS = [
  ["penalty", "Penalty"],
  ["direct free kick", "Free kick at goal"],
  ["free kick cross", "Free kick into the box"],
  ["corner", "Corner"],
] as const;
const face = (D: any, player: string) => {
  const s = D.photos[player]?.src;
  return s
    ? `<img src="${s}" alt="" width="40" height="46" loading="lazy">`
    : `<span class="none">${esc(
        player
          .split(" ")
          .map((w) => w[0])
          .filter((_, i, a) => i === 0 || i === a.length - 1)
          .join(""),
      )}</span>`;
};
export const kickers = (D: any, side: Side) => {
  const all = D.dead[side].takers as { kind: string; player: string; p: number }[],
    d = D.dead[side].distance,
    z = D.dead[side].free_kicks as Zone[],
    times = (k: "direct" | "cross") => sum(z.map((q) => q.expected * q[k]));
  return `<h3>${mark(side)}${esc(D[side].name)}</h3>${z.length ? `<p class="lead"><b>${n1(sum(z.map((q) => q.expected)))}</b> free kicks in the last 45 metres, <b>${times("direct").toFixed(2)}</b> shot at goal</p><p class="fine">Half of those shots come from ${Math.round(d.p25)} to ${Math.round(d.p75)} metres, one in twenty from closer than ${Math.round(d.p05)}.</p>` : ""}
<div class="who">${KINDS.map(([k, l]) => {
    const men = all.filter((t) => t.kind === k).toSorted((a, b) => b.p - a.p);
    return men.length
      ? `<div><h4>${l}</h4><ol>${men
          .slice(0, 3)
          .map((t) => `<li>${face(D, t.player)}<span>${esc(t.player)}</span><b>${whole(t.p)}</b></li>`)
          .join("")}</ol><p class="fine">Anyone else: ${pc(sum(men.slice(3).map((t) => t.p)))}</p></div>`
      : "";
  }).join("")}</div>`;
};
export const freeKicks = (D: any) => {
  const has = SIDES.filter((s) => D.dead?.[s]?.takers?.length);
  if (!has.length) return "";
  const map = has.every((s) => D.dead[s].free_kicks?.length);
  return `<div class="kicks-block"><div class="seg" role="group" aria-label="Which side">${has.map((s, i) => `<button data-kicks="${s}" aria-pressed="${i === 0}">${esc(D[s].short)}</button>`).join("")}</div><div class="shot"${map ? "" : " data-plain"}>${map ? `<div><p class="fine">${KICKS} free kicks drawn from the forecast. Hover or tap one for its distance.</p><figure data-kickmap></figure></div>` : ""}<div data-kickers aria-live="polite"></div></div></div>`;
};
export const wireKicks = (root: HTMLElement, D: any) => {
  const box = root.querySelector<HTMLElement>(".kicks-block");
  if (!box) return;
  const map = box.querySelector<HTMLElement>("[data-kickmap]"),
    who = box.querySelector<HTMLElement>("[data-kickers]")!,
    buttons = [...box.querySelectorAll<HTMLButtonElement>("[data-kicks]")];
  const show = (s: Side) => {
    buttons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.kicks === s)));
    if (map) map.innerHTML = kickMap(D, s);
    who.innerHTML = kickers(D, s);
  };
  buttons.forEach((b) => b.addEventListener("click", () => show(b.dataset.kicks as Side)));
  show(buttons[0]!.dataset.kicks as Side);
};

/* ---------- who can play ---------- */
const state = (m: Man) =>
  m.banned
    ? `Banned, ${m.banned} ${m.banned === 1 ? "match" : "matches"}`
    : m.status === "missing"
      ? `Missed ${m.missed} in a row`
      : m.status === "playing"
        ? "In the last squad"
        : "Not known";
const move = (m: Man) => {
  const l = m.leaving,
    a = m.arriving;
  if (a) return `<b>Joins</b><span>${esc(a.status)}${a.from ? `, from ${esc(a.from)}` : ""}</span>`;
  if (!l) return "no";
  return `<b>${pc(l.chance)}</b><span>${l.status === "estimated" ? "no news" : esc(l.status)}${l.to ? `, ${esc(l.to)}` : ""}</span>`;
};
const LEVEL = [
    [0.25, "l1", "Under 25%"],
    [0.5, "l2", "25 to 50%"],
    [0.75, "l3", "50 to 75%"],
    [2, "l4", "Over 75%"],
  ] as const,
  level = (v: number) => LEVEL.find(([most]) => v < most)![1];
const rows = (D: any, s: Side, list: Man[]) =>
  list
    .map((m) => {
      const plays = (D.players[s] as any[]).find((p) => p.player === m.player)?.plays as number | undefined;
      return `<tr><th scope="row"><div class="who-is">${face(D, m.player)}<p><b>${esc(m.player)}</b><span>${state(m)}</span></p></div></th><td class="plays">${whole(plays ?? 0)}</td>${m.next.map((v, i) => `<td class="can ${level(v)}" ${tip(`${m.player}: ${v > 0 ? `${pc(v)} chance to be available` : "not available"} ${i ? `${i} ${i === 1 ? "match" : "matches"} later` : "for this match"}`)}>${whole(v)}</td>`).join("")}<td class="move">${move(m)}</td></tr>`;
    })
    .join("");
export const canPlay = (D: any) =>
  SIDES.map((s) => {
    const q = D.squad[s] as { matches: Coming[]; men: Man[] };
    if (!q.men.length) return "";
    /* a man who has not been in a squad for months is news to nobody */ const old = (m: Man) =>
      Number(!m.banned && m.status === "missing" && m.missed >= 14);
    const news = (m: Man) =>
        !!m.banned || m.status === "missing" || (m.leaving && m.leaving.status !== "estimated") || !!m.arriving,
      sorted = q.men.toSorted((a, b) => (a.next[0] ?? 1) - (b.next[0] ?? 1)),
      first = sorted
        .filter(news)
        .toSorted((a, b) => old(a) - old(b))
        .slice(0, 8),
      rest = sorted.filter((m) => !first.includes(m));
    const head = `<thead><tr><th scope="col"><span class="side">${mark(s)}${esc(D[s].short)}</span></th><th scope="col">Plays<span>this match</span></th>${q.matches.map((m, i) => `<th scope="col" ${tip(`${m.home ? "At home to" : "Away at"} ${m.code}, ${m.day}`)}>${esc(m.code)}<span>${i ? (m.home ? "home" : "away") : "now"}</span></th>`).join("")}<th scope="col">Leaves in January</th></tr></thead>`;
    return `<div class="squad"><div class="scroll"><table class="can-play">${head}<tbody>${rows(D, s, first.length ? first : sorted.slice(0, 5))}</tbody></table></div><details><summary>The other ${first.length ? rest.length : sorted.length - 5} players</summary><div class="scroll"><table class="can-play">${head}<tbody>${rows(D, s, first.length ? rest : sorted.slice(5))}</tbody></table></div></details></div>`;
  }).join("") +
  `<ul class="levels"><li>Chance to be available</li>${LEVEL.map(([, c, l]) => `<li><i class="${c}"></i>${l}</li>`).join("")}</ul>`;
