/** The line on top of a match: how to see it, who plays, when and where. The same while the match is being prepared and while it runs. */
import { mark } from "../../../docs/design/night/ink.ts";
import { esc } from "../../../docs/design/night/text.ts";
import type { Screen } from "../../match-data.ts";

/** A name whose longest word needs smaller letters on a phone. */
const long = (n: string) => (n.split(" ").some((x) => x.length > 9) ? " long" : ""),
  crest = (c: { crest: string }) => `<img src="${c.crest}" alt="" width="26" height="26">`;
export const press = (
  attr: string,
  list: [string, string, boolean?][],
  /** Those that cannot be pressed yet. */ off: string[] = [],
) =>
  list
    .map(
      ([v, l, y]) =>
        `<button type="button" data-${attr}="${v}" aria-pressed="${!!y}"${off.includes(v) ? " disabled" : ""}>${l}</button>`,
    )
    .join("");
export const bar = (
  D: Pick<Screen, "home" | "away" | "kickoff" | "ground"> & { real?: { home: number; away: number } | null },
  way: string,
  off: string[] = [],
) => `<header class="bar"><div class="seg modes" role="group" aria-label="How to see this match">${press(
  "mode",
  [
    ["3d", "3D<i>&nbsp;match</i>"],
    ["2d", "2D<i>&nbsp;board</i>"],
    ["analysis", "Analysis", off.length > 0],
  ],
  off,
)}</div>
 <div class="score" role="img" aria-label="${esc(D.home.name)} against ${esc(D.away.name)}"><div class="club h${long(D.home.short)}">${mark("home")}${crest(D.home)}<span>${esc(D.home.short)}</span><b id="sh">0</b></div><div class="minute"><span id="min">0'</span><small>simulated</small></div><div class="club a${long(D.away.short)}">${mark("away")}${crest(D.away)}<span>${esc(D.away.short)}</span><b id="sa">0</b></div></div>
 ${D.real ? `<p class="ended"><span class="kind real">Real result</span><b>${D.real.home}-${D.real.away}</b></p>` : ""}<div class="way"><p class="where fine">${D.real ? `<span class="kind real">Real result</span> <strong>${D.real.home}-${D.real.away}</strong> ` : ""}${new Date(D.kickoff).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" })} UK<span>, ${esc(D.ground)}</span></p>${way}</div></header>`;
