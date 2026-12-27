/** The pieces the match screen (screen.ts) and the board of figures while a match is being prepared (figures.ts) have in common, so that both say the same. */
import type { Ev } from "../../../docs/design/night/match.ts";
import { nameKind } from "../../../docs/design/night/kinds.ts";
import { mark } from "../../../docs/design/night/ink.ts";
import { esc } from "../../../docs/design/night/text.ts";
import { FOOTER } from "../../../rights/rights.ts";
import type { Screen } from "../../match-data.ts";
import { sourceLogo } from "../lib/marks.ts";

export const SIDES = ["home", "away"] as const;
export type Side = (typeof SIDES)[number];
/** What is counted on both sides, and how a count is written. `run`: only the match played out on the pitch can tell. */
export const STATS: { label: string; write: (v: number) => string; run?: true }[] = [
  { label: "Possession", write: (v) => `${v.toFixed(0)}%`, run: true },
  { label: "Touches", write: String, run: true },
  { label: "Shots", write: String },
  { label: "On target", write: String },
  { label: "Expected goals", write: (v) => v.toFixed(2) },
  { label: "Corners", write: String },
  { label: "Dribbles won", write: String, run: true },
  { label: "Offsides", write: String },
  { label: "Fouls", write: String },
  { label: "Yellow cards", write: String },
  { label: "Red cards", write: String },
];

/** Three thin lines, one per result, over the minutes; goals and cards sit where they happen. */
export const course = (D: Pick<Screen, "tl">) => {
  const at = (t: number) => (Math.min(t, 90) / 90) * 100,
    wp = D.tl.win_probability,
    line = (k: "home" | "draw" | "away") =>
      `<polyline class="${k}" points="${wp.map((p) => `${(at(p.t) * 10).toFixed(1)},${(97 - p[k] * 94).toFixed(2)}`).join(" ")}"/>`;
  return `<svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true" data-jal-layer><line x1="0" x2="1000" y1="97" y2="97"/><line x1="500" x2="500" y1="0" y2="97"/>${line("draw")}${line("home")}${line("away")}</svg>
  <svg aria-hidden="true" data-jal-layer>${(D.tl.events as Ev[]).map((e) => (e.type === "goal" ? `<circle class="${e.side}" cx="${at(e.t).toFixed(2)}%" cy="6" r="6"/>` : e.type === "yellow" || e.type === "red" ? `<rect style="x:min(${at(e.t).toFixed(2)}%, calc(100% - 8px));y:calc(100% - 13px);--c:${e.type === "red" ? "#ff3b4e" : "#f3c614"}" width="8" height="11"/>` : "")).join("")}</svg>`;
};
type Own = Ev & { own_goal?: boolean };
/** One line of what has happened. */
export const told = (D: Pick<Screen, "home" | "away">, x: Ev) => {
  const kind = nameKind(x),
    what =
      x.type === "var"
        ? `VAR: ${(x.decision ?? "").replace(/^./, (c) => c.toUpperCase())}${x.reason ? `, ${x.reason}` : ""}`
        : x.type === "goal"
          ? [
              (x as Own).own_goal ? `Own goal for ${D[x.side].short}` : kind || "Goal",
              x.assist ? `assist ${x.assist}` : "",
            ]
              .filter(Boolean)
              .join(", ")
          : x.type === "red"
            ? x.card === "second yellow"
              ? "Second yellow, off"
              : "Red card"
            : "Yellow card";
  return `<li data-kind="${x.type}"><b>${Math.ceil(x.t)}'</b><span>${mark(x.side)}${esc(x.player)}<small>${esc(what)}</small></span></li>`;
};
export const shapeAt = (D: Pick<Screen, "forms">, k: 0 | 1, minute: number) =>
  D.forms[k].findLast((x) => x.from <= minute)?.shape ?? D.forms[k][0]!.shape;
export const PLAYING = "M6 4h4v16H6zM14 4h4v16h-4z",
  PAUSED = "M6 3l15 9-15 9z";
export const playButton = `<button type="button" class="play" id="play" aria-label="Pause"><svg viewBox="0 0 24 24"><path id="icon" d="${PLAYING}"/></svg></button>`;
/** What this page is and is not, on every way to see a match. */
export const note = (say: string) =>
  `<p class="fine note"><strong>One simulated match, not a result.</strong> ${esc(say)} The lines show the chance of each result. ${FOOTER} <a href="/credits">Sources and credits</a>${sourceLogo()}</p>`;
/** After the whistle there is no chance left to give, only what happened: home, draw and away for a defeat, a draw and a win of the home side. */
export const ENDS = [
  ["lost", "no", "won"],
  ["no", "yes", "no"],
  ["won", "no", "lost"],
] as const;
