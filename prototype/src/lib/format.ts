/**
 * Numbers in plain words. One rule runs through this file: a small chance is
 * never printed as "0%", and an absent figure is "not available", never zero.
 */
import type { Prob, Range } from "../../../contracts/forecast.ts";

/**
 * One way to write a chance, on every page and in every column: one decimal; "<0.1%" for anything smaller that can still happen;
 * ">99.9%" for anything larger that is not certain. What the rounding hides is in exact(), one hover, tap or focus away.
 */
export function chance(p: number | undefined | null): string {
  if (p == null || Number.isNaN(p)) return "not available";
  if (p <= 0) return "impossible";
  if (p >= 1) return "certain";
  return p < 0.001 ? "<0.1%" : p > 0.999 ? ">99.9%" : `${(p * 100).toFixed(1)}%`;
}
/** A simulated chance. One that did not come up in a single season is "<0.1%" as well, unless too few seasons were played to say so. */
export function prob(q: Prob | undefined | null): string {
  if (!q) return "not available";
  if (!q.possible) return "impossible";
  if (q.p <= 0) return q.hi < 0.001 ? "<0.1%" : `<${(Math.ceil(q.hi * 1000) / 10).toFixed(1)}%`;
  return q.p >= 1 ? ">99.9%" : chance(q.p);
}
/** True for a chance that never came up: it is written in the soft colour. */
export const unseen = (q: Prob | undefined | null) => !!q && q.p <= 0;

const STEPS = [
  [1e12, "trillion"],
  [1e9, "billion"],
  [1e6, "million"],
] as const;
/** 8.3e-13 becomes "1 in 1.2 trillion". */
function oneIn(p: number): string {
  const n = 1 / p;
  if (n >= 1e15) return "less than 1 in 1,000 trillion";
  for (const [v, word] of STEPS)
    if (n >= v * 0.9995) {
      const k = n / v;
      return `1 in ${k >= 99.95 ? k.toFixed(0) : k.toFixed(1).replace(/\.0$/, "")} ${word}`;
    }
  return `1 in ${(n < 1000 ? Math.round(n) : Number(n.toPrecision(3))).toLocaleString("en-GB")}`;
}
/** The figure itself, in the words of the match page (text.ts): "0.00028%, about 1 in 363,000", "9.16%", "all but 1 in 12,000". */
export function exact(p: number | undefined | null): string {
  if (p == null || p <= 0 || p >= 1) return chance(p);
  const about = p < 1e-15 ? oneIn(p) : `about ${oneIn(p)}`;
  if (p < 1e-8) return about;
  return p < 0.001
    ? `${(p * 100).toLocaleString("en-GB", { maximumSignificantDigits: 2 })}%, about ${oneIn(p)}`
    : p > 0.9999
      ? `all but ${oneIn(1 - p)}`
      : `${(p * 100).toFixed(2)}%`;
}

/** "in 0.00028% of seasons, about 1 in 363,000" */
export function seasons(p: number): string {
  const [share, odds] = exact(p).replace("%, ", "%|").split("|") as [string, string?];
  return `in ${share} ${share.endsWith("%") ? "of seasons" : "seasons"}${odds ? `, ${odds}` : ""}`;
}

/** What a club does in the seasons an event counts. */
export const DOES: Record<string, string> = {
  title: "win the title",
  top4: "finish in the top four",
  top6: "finish in the top six",
  automatic_promotion: "finish in the top two",
  playoffs: "finish in the play-off places",
  playoff_winner: "go up through the play-offs",
  promotion: "go up",
  relegation: "go down",
};
/** The same chance as one plain sentence, with nothing rounded away. */
export function sentence(who: string, does: string, q: Prob | undefined | null, simulations: number): string {
  const n = simulations.toLocaleString("en-GB");
  if (!q) return `Whether ${who} ${does} is not in this forecast.`;
  if (!q.possible) return `${who} can no longer ${does}.`;
  if (q.p <= 0)
    return `${who} did not ${does} in any of ${n} simulated seasons. It is still possible, in fewer than ${q.hi < 0.001 ? `${(q.hi * 100).toLocaleString("en-GB", { maximumSignificantDigits: 2 })}%` : `${(q.hi * 100).toFixed(2)}%`} of them.`;
  if (q.p >= 1) return `${who} ${does} in all of ${n} simulated seasons. It is still not certain.`;
  return `${who} ${does} ${seasons(q.p)}.`;
}
/** The same chance as a word people use. One list, one scale, everywhere. */
export function plain(p: number | undefined | null): string {
  if (p == null) return "not available";
  if (p <= 0) return "ruled out";
  return p >= 0.97
    ? "almost certain"
    : p >= 0.75
      ? "very likely"
      : p >= 0.55
        ? "likely"
        : p >= 0.45
          ? "about even"
          : p >= 0.3
            ? "quite possible"
            : p >= 0.12
              ? "less likely"
              : p >= 0.03
                ? "unlikely"
                : p >= 0.001
                  ? "very unlikely"
                  : "remote";
}
/** Reading size of a probability when it is drawn as an area or a bar: the bound when it was never sampled. */
export const weight = (q: Prob | undefined | null) => (!q || !q.possible ? 0 : q.p > 0 ? q.p : q.hi);

const WAY: Record<string, string> = {
  open_play: "In open play",
  corner: "From a corner",
  free_kick_cross: "From a free-kick cross",
  direct_free_kick: "Straight from a free kick",
  penalty: "From the spot",
  header: "With his head",
  overhead_kick: "With an overhead kick",
  volley: "On the volley",
  outside_box: "From outside the box",
};
/** The ways a player scores, likeliest first, for records that have them. */
export const waysOf = (v: Record<string, number>) =>
  Object.entries(v)
    .map(([k, p]) => [WAY[k] ?? k.replaceAll("_", " "), p] as const)
    .sort((a, b) => b[1] - a[1]);
/** "header, from a corner": how an event came about, or nothing when the model does not say. */
export const howOf = (e: { origin?: string; contact?: string; technique?: string; card?: string }) => {
  const plainly = new Set(["open play", "normal", "foot", "shot", "left foot", "right foot"]),
    v = [
      e.technique,
      e.contact,
      e.origin && e.origin !== "open play"
        ? `from a ${e.origin}`.replace("from a direct", "direct from a").replace("from a penalty", "penalty")
        : undefined,
      e.card,
    ].filter((x): x is string => !!x && !plainly.has(x));
  return [...new Set(v)].join(", ");
};
export const num = (v: number | undefined | null, d = 0) => (v == null ? "not available" : v.toFixed(d));
/** "3 to 5": the middle half of outcomes. */
export function range(r: Range | undefined | null, unit = "", d = 0): string {
  if (!r) return "not available";
  const a = r.p25.toFixed(d),
    b = r.p75.toFixed(d);
  return a === b ? `about ${a}${unit}` : `${a} to ${b}${unit}`;
}
export const wide = (r: Range | undefined | null, unit = "", d = 0) =>
  r ? `${r.p05.toFixed(d)} to ${r.p95.toFixed(d)}${unit}` : "not available";
export const rating = (r: Range | undefined | null) => (r ? r.mean.toFixed(1) : null);

const dayFmt = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "Europe/London",
});
const timeFmt = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
export const day = (iso: string) => dayFmt.format(new Date(iso));
export const kickoff = (iso: string) => `${dayFmt.format(new Date(iso))}, ${timeFmt.format(new Date(iso))} UK time`;
export const ordinal = (n: number) =>
  `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
export const list = (v: string[]) => (v.length < 2 ? v.join("") : `${v.slice(0, -1).join(", ")} and ${v.at(-1)}`);
export const surname = (n: string) => {
  const p = n.split(" ");
  return p.length < 2 ? n : p.slice(1).join(" ");
};
export const initials = (n: string) => {
  const p = n.split(/[\s-]+/).filter(Boolean);
  return ((p[0]?.[0] ?? "") + (p.length > 1 ? p.at(-1)![0] : "")).toUpperCase();
};
