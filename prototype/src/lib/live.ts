/**
 * Two forecasts: the original, fixed when it was published (the "base" in the code and in the contracts), and the latest one,
 * which learned from the matches played since ("live", contracts/live.ts). A page opens with the latest. The reader can open
 * the locked one from the track record, per tab; every question to the server then carries the choice, so one screen never holds numbers of both
 * without saying so. Nothing here shows, or is asked for, while there is only the original.
 */
import type { ClubEvent, LiveRecord, LiveState, Shift } from "../../../contracts/live.ts";
import { h } from "./dom.ts";
import { club } from "./data.ts";
import { exact } from "./format.ts";
import type { Now } from "../../edge/live.ts";
import { FILES, plain } from "./where.ts";

/** The server says in the page itself whether there is one, and from which base, so a site without it asks nothing. */
const from = () => document.querySelector<HTMLMetaElement>('meta[name="live-forecast"]')?.content ?? "";
export const there = () => !!from();
const KEY = "forecast",
  kept = () => {
    try {
      return sessionStorage.getItem(KEY);
    } catch {
      return null;
    }
  };
export let chosen: "base" | "live" = there() && kept() !== "base" ? "live" : "base";
/** On the published site the live forecast changes while the pages stay: /live/now.json says which one is shown (edge/worker.ts). One page keeps to the one it opened with. */
const NOW = "/live/now.json",
  look = async (fresh = false) => {
    const r = await fetch(NOW, fresh ? { cache: "no-cache" } : {}).catch(() => null),
      n = r?.ok ? ((await r.json().catch(() => null)) as Now | null) : null;
    return n?.base === from() ? n : null;
  };
let now: Promise<Now | null> | undefined;
/** The same question, put to the forecast the reader chose. Null when there is no live forecast to answer it. */
async function asked(url: string): Promise<string | null> {
  if (!FILES) return chosen === "live" ? `${url}${url.includes("?") ? "&" : "?"}forecast=live` : url;
  const name = plain(url, chosen === "live");
  if (!/^live[./]/.test(name)) return `${FILES}/${name}`;
  const n = await (now ??= look());
  return n && `/live/${n.stamp}/${name.replace(/^live\//, "")}`;
}
/** The one way to the data, with a server or without. */
export async function ask(url: string): Promise<Response> {
  const at = await asked(url);
  // a page left open for days may ask for a pack that has gone since: then it starts again with the newest
  if (at) {
    const r = await fetch(at);
    if (r.status === 404 && at.startsWith("/live/")) {
      const [was, is] = [await now, await look(true)];
      if (is && is.stamp !== was?.stamp) {
        location.reload();
        return new Promise(() => {});
      }
    }
    return r;
  }
  // the latest one cannot be reached: nothing on this page has come from it yet, so the page goes on with the original, which is always there
  if (chosen === "live") {
    chosen = "base";
    return ask(url);
  }
  return new Response(null, { status: 404 });
}
/** Every answer names the forecast it came from and the code its matches are staged with. When either changed since this page was opened, the page starts again:
 *  one screen never holds two forecasts, and a page never plays a match with a plan made by other code. */
let first = "";
export const same = (r: Response) => {
  const f = r.headers.get("x-forecast"),
    m = `${f} ${r.headers.get("x-code")}`;
  if (!f || m === first) return;
  if (!first) {
    first = m;
    return;
  }
  location.reload();
  throw new Error("the forecast or the code changed");
};
export function choose(to: "base" | "live") {
  try {
    sessionStorage.setItem(KEY, to);
  } catch {
    return;
  }
  location.reload();
}

/** What the server sends: live.json, the results it counts that the original does not, newest first, and the last day the original knows. */
export type Told = LiveState & {
  since: { id: string; home: string; away: string; score: { home: number; away: number }; kickoff_utc: string }[];
  through?: string;
};
/** `state`: only while the latest forecast is shown. `news`: in both, because a result is a result. */
let state: Told | null = null,
  news: Told | null = null;
/** The real score of a match that was played after the original forecast was fixed. */
export const resultOf = (id: string) => news?.since.find((m) => m.id === id)?.score ?? null;
/** The day the last result known to this site was played. */
export const lastResult = () => news?.since[0]?.kickoff_utc ?? null;
export const loadRecord = async () => {
  const r = await ask("/api/live/record");
  return r.ok ? ((await r.json()) as { state: Told; record: LiveRecord[] }) : null;
};

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/London",
  });
export const matches = (n: number) => `${n.toLocaleString("en-GB")} ${n === 1 ? "match" : "matches"}`;
/** The one sentence about proof, the same wherever it stands. */
export const proven = (s: LiveState) =>
  s.proof.better
    ? `Better than the locked one at calling matches, with 95% confidence over ${matches(s.proof.matches)}.`
    : "Not yet proven better at calling matches than the locked one.";
const date = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "Europe/London" });
/** "Chelsea 0-2 Aston Villa, 21 December": the matches it learned from, by name while they fit in a line. */
export const named = (s: Told, dated = true) =>
  s.since.map(
    (m) =>
      `${club(m.home).short_name} ${m.score.home}-${m.score.away} ${club(m.away).short_name}${dated ? `, ${date(m.kickoff_utc)}` : ""}`,
  );
/** True while live gives every match still to play the very chances of the base. Read from the numbers, not from the weight. */
export const sameMatches = (s: LiveState | null) =>
  !!s &&
  Object.values(s.shifts.fixtures).every((f) =>
    (["home", "draw", "away"] as const).every((k) => f[k].live === f[k].base),
  );
/** Under a list of match chances, while they are the original's. Empty there, and once they differ. */
export const unmoved = () => {
  if (chosen !== "live" || !state?.learned_from) return "";
  if (sameMatches(state))
    return "The new results have moved the season chances, not yet the chances of single matches.";
  const most = Math.max(
    0,
    ...Object.values(state.shifts.fixtures).flatMap((f) =>
      [f.home, f.draw, f.away].map((s) => Math.abs(s.live - s.base) * 100),
    ),
  );
  return most < 0.5
    ? `The newest results changed these chances by at most ${(Math.ceil(most * 10) / 10).toFixed(1)} percentage points.`
    : "";
};
/** "20 December": the last day the original forecast knows. Empty in a pack that does not say. */
export const fixedOn = (s: Told | null = news) => (s?.through ? date(s.through) : "");
const short = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Europe/London" });

let saying = "";
/** The sentence under the switch, for the pages that say it again. */ export const about = () => saying;
/** One line at the top of every page: how new the forecast is. Which of the two it is only matters to a reader who opened the locked one, from the track record or from a finished match: then the line says so and leads back. Null while there is only the original. */
export async function which(clubs: Promise<unknown>): Promise<HTMLElement | null> {
  if (!there()) return null;
  const r = await ask("/api/live");
  if (!r.ok) return null;
  const s = (await r.json()) as Told;
  await clubs;
  news = s;
  if (chosen === "live") state = s;
  const newer = h(
    "button",
    { type: "button", class: "newer", hidden: true, onclick: () => location.reload() },
    "Show new results",
  );
  if (chosen === "live") watch(newer);
  const old = Date.now() - Date.parse(s.generated_at) > 36 * 3600e3,
    last = s.since[0]?.kickoff_utc ?? s.through,
    live = chosen === "live",
    made = old ? ` Worked out on ${when(s.generated_at)}.` : "";
  saying = live
    ? last
      ? `Updated with results to ${date(last)}.${made}`
      : ""
    : `This is the locked forecast${fixedOn(s) ? ` of ${fixedOn(s)}` : ""}. It is never changed, so it can be checked against what really happens.`;
  const words = h(
    "div",
    { class: "newness" },
    s.test ? h("strong", { class: "test" }, "Test data, not a forecast. ") : null,
    h(
      "span",
      { class: "full" },
      h(
        "strong",
        null,
        live ? "Forecast for the rest of the season." : `Locked forecast${fixedOn(s) ? ` of ${fixedOn(s)}` : ""}.`,
      ),
      live ? ` ${saying}` : " Never changed, so it can be checked against what really happens.",
    ),
    h(
      "span",
      { class: "tiny" },
      live ? "Updated" : "Locked",
      last ? h("small", null, short(live ? last : (s.through ?? last))) : null,
    ),
  );
  return h(
    "div",
    { class: live ? "which" : "which fixed" },
    words,
    live
      ? null
      : h("button", { type: "button", "data-forecast": "live", onclick: () => choose("live") }, "Back to the latest"),
    h("a", { class: "more", href: "/record" }, "Track record"),
    newer,
  );
}
/** Looks every five minutes whether a match has been added. A page nobody looks at starts again by itself; one that is being read says so and waits. */
function watch(button: HTMLElement) {
  if (!FILES) return;
  let found = false;
  const check = async () => {
    const [was, is] = [await now, await look(true)];
    if (was && is && is.stamp !== was.stamp) {
      found = true;
      if (document.hidden && !location.pathname.startsWith("/match/")) location.reload();
      else button.hidden = false;
    }
  };
  setInterval(() => {
    if (!found) void check();
  }, 5 * 60e3);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && !found) void check();
  });
}

/** How far one chance is from the original forecast, in percentage points with a sign. Empty where nothing clearly changed, or by less than half a point: a column full of +0.1 says nothing, and `change` still says it in words. */
export const far = (s: Shift): string => {
  const d = (s.live - s.base) * 100;
  return s.clear && Math.abs(d) >= 0.5 ? `${d < 0 ? "−" : "+"}${Math.abs(d).toFixed(1)}` : "";
};
/** The same in words, to stand after the sentence of a chance in its tooltip. Empty in the original. */
export function change(s: Shift | undefined | null): string {
  if (!s || chosen !== "live") return "";
  if (s.live === s.base) return " The newest results did not change it.";
  const was = `Before the newest results: ${exact(s.base)}`;
  if (!s.clear) return ` ${was}, no clear change.`;
  const d = (s.live - s.base) * 100,
    k = s.base > 0 ? s.live / s.base : 0;
  return Math.abs(d) >= 0.05
    ? ` ${was}. It ${d < 0 ? "fell" : "rose"} by ${Math.abs(d).toFixed(1)} percentage points.`
    : !k
      ? ` ${was}.`
      : ` ${was}. It is now about ${(k > 1 ? k : 1 / k).toFixed(1)} times ${k > 1 ? "as likely" : "less likely"}.`;
}
/** What the small figures beside a chance are, short and long. */
export const changed = () => `change from the last ${matches(news?.learned_from ?? 0)}, in percentage points`;
const MEANS = () => `Small figures: ${changed()}.`;
/** For the title over a column of chances: what the small figures in it are. Nothing in the original. */
export const means = (): { "data-tip"?: string } => (chosen === "live" ? { "data-tip": MEANS() } : {});
/** The same as a line to read, where the title is not on the screen. */
export const meaning = () => (chosen === "live" ? MEANS() : "");
/** The small figure beside a chance that clearly changed. Nothing anywhere else. */
export const gap = (s: Shift | undefined | null) =>
  s && far(s) ? h("small", { class: "gap", "data-tip": change(s).trim() }, far(s)) : null;
export const ofClub = (slug: string, e: ClubEvent) => state?.shifts.clubs[slug]?.[e];
export const pointsOf = (slug: string) => state?.shifts.clubs[slug]?.points;
export const ofAward = (id: string, club: string, name: string) => state?.shifts.awards[id]?.[`${club}|${name}`];
export const ofTie = (id: string, slug: string) => state?.shifts.bracket[id]?.[slug];
export const ofFixture = (id: string) => state?.shifts.fixtures[id];
/** Puts the three differences of a match under its three chances. */
export function under<T extends HTMLElement>(el: T, id: string): T {
  const s = ofFixture(id);
  if (s)
    (["home", "draw", "away"] as const).forEach((k) => {
      const g = gap(s[k]);
      if (g) el.querySelector(`:scope > .${k}`)?.append(g);
    });
  return el;
}
/** The same as one sentence, for a screen whose chances move with the match. */
export function before(id: string): string {
  const s = ofFixture(id);
  if (!s) return "";
  const v = (
    [
      ["home win", s.home],
      ["draw", s.draw],
      ["away win", s.away],
    ] as const
  ).flatMap(([name, x]) => (far(x) ? [`${name} ${far(x)}`] : []));
  return v.length ? `Before kick-off, ${changed()}: ${v.join(", ")}.` : "";
}
