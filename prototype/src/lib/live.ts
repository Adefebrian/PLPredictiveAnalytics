/**
 * Base or Live. The base is what the site shows; the live forecast (contracts/live.ts) is a second one that learned from
 * the matches played since. The reader chooses at the top, per tab; every question to the server then carries the choice, so
 * one screen never holds numbers of both without saying so. Nothing here shows, or is asked for, while there is no live forecast.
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
const KEY = "forecast", kept = () => { try { return sessionStorage.getItem(KEY); } catch { return null; } };
export const chosen: "base" | "live" = there() && kept() === "live" ? "live" : "base";
/** On the published site the live forecast changes while the pages stay: /live/now.json says which one is shown (edge/worker.ts). One page keeps to the one it opened with. */
const NOW = "/live/now.json", look = async (fresh = false) => { const r = await fetch(NOW, fresh ? { cache: "no-cache" } : {}).catch(() => null), n = r?.ok ? ((await r.json().catch(() => null)) as Now | null) : null; return n?.base === from() ? n : null; };
let now: Promise<Now | null> | undefined;
/** The same question, put to the forecast the reader chose. Null when there is no live forecast to answer it. */
async function asked(url: string): Promise<string | null> {
  if (!FILES) return chosen === "live" ? `${url}${url.includes("?") ? "&" : "?"}forecast=live` : url;
  const name = plain(url, chosen === "live"); if (!/^live[./]/.test(name)) return `${FILES}/${name}`;
  const n = await (now ??= look()); return n && `/live/${n.stamp}/${name.replace(/^live\//, "")}`;
}
/** The one way to the data, with a server or without. */
export async function ask(url: string): Promise<Response> {
  const at = await asked(url);
  // a page left open for days may ask for a pack that has gone since: then it starts again with the newest
  if (at) { const r = await fetch(at); if (r.status === 404 && at.startsWith("/live/")) { const [was, is] = [await now, await look(true)]; if (is && is.stamp !== was?.stamp) { location.reload(); return new Promise(() => {}); } } return r; }
  // the reader chose live and it cannot be reached: the base is always there, so the page opens again with that one
  if (chosen === "live") { choose("base"); return new Promise(() => {}); } return new Response(null, { status: 404 });
}
/** Every answer names the forecast it came from and the code its matches are staged with. When either changed since this page was opened, the page starts again:
 *  one screen never holds two forecasts, and a page never plays a match with a plan made by other code. */
let first = ""; export const same = (r: Response) => { const f = r.headers.get("x-forecast"), m = `${f} ${r.headers.get("x-code")}`; if (!f || m === first) return; if (!first) { first = m; return; } location.reload(); throw new Error("the forecast or the code changed"); };
function choose(to: "base" | "live") { try { sessionStorage.setItem(KEY, to); } catch { return; } location.reload(); }

/** What the server sends: live.json, and the results it counts that the base does not. */
export type Told = LiveState & { since: { id: string; home: string; away: string; score: { home: number; away: number }; kickoff_utc: string }[] };
let state: Told | null = null;
export const loadRecord = async () => { const r = await ask("/api/live/record"); return r.ok ? ((await r.json()) as { state: Told; record: LiveRecord[] }) : null; };

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
export const matches = (n: number) => `${n.toLocaleString("en-GB")} ${n === 1 ? "match" : "matches"}`;
/** The one sentence about proof, the same wherever it stands. */
export const proven = (s: LiveState) => (s.proof.better ? `Better than the base over ${matches(s.proof.matches)}, with 95% confidence.` : "Not proven better than the base.");
const date = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "Europe/London" });
/** "Chelsea 0-2 Aston Villa, 21 December": the matches it learned from, by name while they fit in a line. */
export const named = (s: Told, dated = true) => s.since.map((m) => `${club(m.home).short_name} ${m.score.home}-${m.score.away} ${club(m.away).short_name}${dated ? `, ${date(m.kickoff_utc)}` : ""}`);
/** True while live gives every match still to play the very chances of the base. Read from the numbers, not from the weight. */
export const sameMatches = (s: LiveState | null) => !!s && Object.values(s.shifts.fixtures).every((f) => (["home", "draw", "away"] as const).every((k) => f[k].live === f[k].base));
const BUT = "Single matches keep the base chances.";
/** Under a list of match chances, while they are the base's. Empty in the base, and once they differ. */
export const unmoved = () => (chosen === "live" && state?.learned_from && sameMatches(state) ? "Live has no weight in single matches yet, so these chances are the base's. What it learned moves the season chances." : "");
const learned = (s: Told) => { if (!s.learned_at || !s.learned_from) return ["It has not learned from a match yet, so it is the same as the base."];
  const one = s.since.length === 1 && s.learned_from === 1, last = s.since[0]; return [`Learned from ${matches(s.learned_from)}`, one ? [`: ${named(s, false)[0]}`, h("span", { class: "more" }, `, ${date(last!.kickoff_utc)}`)] : h("span", { class: "more" }, last ? `, the last one ${named(s)[0]}` : `, last on ${when(s.learned_at)}`), ". ", sameMatches(s) ? h("span", { class: "more" }, `${BUT} `) : null].flat().filter((x) => x != null); };

/** The switch and the line under the page's links. Null while there is no live forecast. */
export async function which(clubs: Promise<unknown>): Promise<HTMLElement | null> {
  if (!there()) return null; const r = await ask("/api/live"); if (!r.ok) return null; const s = (await r.json()) as Told; await clubs; if (chosen === "live") state = s;
  const newer = h("button", { type: "button", class: "newer", hidden: true, onclick: () => location.reload() }, "Show new results"); if (chosen === "live") watch(newer);
  const button = (to: "base" | "live", label: string) => h("button", { type: "button", "aria-pressed": String(chosen === to), onclick: () => { if (chosen !== to) choose(to); } }, label), old = Date.now() - Date.parse(s.generated_at) > 36 * 3600e3;
  return h("div", { class: "which" }, h("div", { class: "seg", role: "group", "aria-label": "Which forecast" }, button("base", "Base"), button("live", "Live")),
    h("p", null, s.test ? h("strong", { class: "test" }, "Test data, not a forecast. ") : null, chosen === "live" ? [...learned(s), h("strong", null, proven(s)), old ? ` This is still the forecast of ${when(s.generated_at)}.` : ""] : ["Fixed when it was published. ", h("span", { class: "more" }, `Live learns from every match since, ${s.learned_from ? `${s.learned_from.toLocaleString("en-GB")} so far` : "none so far"}.`)]), h("a", { class: "more", href: "/record" }, "Track record"), newer);
}
/** Looks every five minutes whether a match has been added. A page nobody looks at starts again by itself; one that is being read says so and waits. */
function watch(button: HTMLElement) {
  if (!FILES) return; let found = false;
  const check = async () => { const [was, is] = [await now, await look(true)]; if (was && is && is.stamp !== was.stamp) { found = true; if (document.hidden && !location.pathname.startsWith("/match/")) location.reload(); else button.hidden = false; } };
  setInterval(() => { if (!found) void check(); }, 5 * 60e3); document.addEventListener("visibilitychange", () => { if (!document.hidden && !found) void check(); });
}

/** How far one live chance is from the base, in percentage points with a sign. Empty where nothing clearly changed, or where it is under a twentieth of a point: `change` says that one in words. */
export const far = (s: Shift): string => { const d = (s.live - s.base) * 100; return s.clear && Math.abs(d) >= 0.05 ? `${d < 0 ? "−" : "+"}${Math.abs(d).toFixed(1)}` : ""; };
/** The same in words, to stand after the sentence of a chance in its tooltip. Empty in the base. */
export function change(s: Shift | undefined | null): string {
  if (!s || chosen !== "live") return ""; if (s.live === s.base) return " The same in the base."; const was = `In the base: ${exact(s.base)}`; if (!s.clear) return ` ${was}, no clear change.`;
  const d = (s.live - s.base) * 100, k = s.base > 0 ? s.live / s.base : 0; return far(s) ? ` ${was}. It ${d < 0 ? "fell" : "rose"} by ${Math.abs(d).toFixed(1)} percentage points.` : !k ? ` ${was}.` : ` ${was}. It is now about ${(k > 1 ? k : 1 / k).toFixed(1)} times ${k > 1 ? "as likely" : "less likely"}.`;
}
const MEANS = "Small figures: change since the base, in percentage points.";
/** For the title over a column of chances: what the small figures in it are. Nothing in the base. */
export const means = (): { "data-tip"?: string } => (chosen === "live" ? { "data-tip": MEANS } : {});
/** The same as a line to read, where the title is not on the screen. */
export const meaning = () => (chosen === "live" ? MEANS : "");
/** The small figure beside a chance that clearly changed. Nothing anywhere else. */
export const gap = (s: Shift | undefined | null) => (s && far(s) ? h("small", { class: "gap", "data-tip": change(s).trim() }, far(s)) : null);
export const ofClub = (slug: string, e: ClubEvent) => state?.shifts.clubs[slug]?.[e];
export const pointsOf = (slug: string) => state?.shifts.clubs[slug]?.points;
export const ofAward = (id: string, club: string, name: string) => state?.shifts.awards[id]?.[`${club}|${name}`];
export const ofTie = (id: string, slug: string) => state?.shifts.bracket[id]?.[slug];
export const ofFixture = (id: string) => state?.shifts.fixtures[id];
/** Puts the three differences of a match under its three chances. */
export function under<T extends HTMLElement>(el: T, id: string): T { const s = ofFixture(id); if (s) (["home", "draw", "away"] as const).forEach((k) => { const g = gap(s[k]); if (g) el.querySelector(`:scope > .${k}`)?.append(g); }); return el; }
/** The same as one sentence, for a screen whose chances move with the match. */
export function before(id: string): string { const s = ofFixture(id); if (s && s.home.live === s.home.base && s.draw.live === s.draw.base && s.away.live === s.away.base) return "Before kick-off, live gives this match the same chances as the base."; const say = (x: Shift) => far(x) || "no clear change"; return s ? `Before kick-off, against the base, in percentage points: home win ${say(s.home)}, draw ${say(s.draw)}, away win ${say(s.away)}.` : ""; }
