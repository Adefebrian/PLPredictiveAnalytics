/**
 * The 2D board while the movement is still being worked out: everything the timeline of the match tells without it. The score,
 * the chances, the shots on the pitch, the cards and the counts run through the ninety minutes; nobody runs on the pitch yet.
 * What only the match played out can tell (possession, touches, take-ons) is left out and said so, so no figure changes later.
 */
import { createFlat } from "../../../docs/design/night/flat.ts";
import { versus } from "../../../docs/design/night/focus.ts";
import { INK, mark, split } from "../../../docs/design/night/ink.ts";
import { nameKind } from "../../../docs/design/night/kinds.ts";
import { createLive } from "../../../docs/design/night/live.ts";
import type { Ev, Moment } from "../../../docs/design/night/match.ts";
import { esc, pcShort } from "../../../docs/design/night/text.ts";
import type { Screen } from "../../match-data.ts";
import { reduced, whenReduced } from "../lib/dom.ts";
import { press } from "./bar.ts";
import { course, ENDS, note, PAUSED, playButton, PLAYING, shapeAt, SIDES, STATS, told } from "./parts.ts";

const ROWS = STATS.filter((s) => !s.run);
/** The panels. They stand beside the line that says what is going on; `.mid` holds that line and the pitch. */
export const figuresHtml = (
  D: Screen,
  say: string,
) => `<div class="mid"><canvas id="plain" role="img" aria-label="The pitch from above, with the shots so far"></canvas></div>
<section class="panel left"><div><h1 id="odds">Chances from this minute</h1>${split(D.tl.win_probability[0]!, { home: D.home.short, draw: "Draw", away: D.away.short })}</div>${versus(
  D,
  "So far",
  ROWS.map((s) => [s.label, 0, 0, String]),
  "n",
)}<p class="fine">Possession, touches and take-ons come with the movement.</p></section>
<section class="panel right"><div class="shape"><h2>Formation</h2><p><b id="fh"></b><span id="fw">right now</span><b id="fa"></b></p></div><p class="fine">On the pitch: a ring is a shot, a yellow disc a goal. The larger it is, the better the chance.</p><div class="told"><h2>Last chance</h2><ol id="chance"></ol></div><div class="told"><h2>Goals and cards</h2><ol id="told"></ol></div></section>
<section class="panel time" aria-label="Match timeline and controls">${playButton}
 <div class="track">${course(D)}<input id="seek" type="range" min="0" max="90" step="0.05" value="0" aria-label="Match minute"><div class="needle" data-jal-layer id="needle"></div></div>
 <div class="tools"><div class="seg pace" role="group" aria-label="Speed">${press("pace", [
   ["1", "1x", true],
   ["2", "2x"],
   ["3", "3x"],
 ])}</div><div class="seg"><button type="button" id="next">Next chance</button><button type="button" id="end">Full time</button></div></div>
 ${note(say)}</section>`;

/** Runs the panels above. One loop, and only while the clock runs. */
export function figures(main: HTMLElement, D: Screen) {
  const $ = <T extends Element = HTMLElement>(s: string) => main.querySelector(s) as unknown as T,
    events = [...(D.tl.events as Ev[])].sort((a, b) => a.t - b.t),
    wp = D.tl.win_probability,
    off = new AbortController(),
    on = { signal: off.signal };
  // the board and the counts ask a played match for these; this one has been counted but not played
  const chances = events.filter(
      (e) => (e.type === "shot" || e.type === "goal") && e.x !== undefined && e.y !== undefined,
    ),
    scenes = chances.map((ev) => {
      const side = ev.side === "home" ? 0 : 1;
      return {
        ev,
        side,
        shot: ev.t,
        stands: ev.type === "goal",
        foul: null,
        offside: null,
        spot: { x: side ? 52.5 - ev.x! : ev.x! - 52.5, z: side ? 34 - ev.y! : ev.y! - 34 },
      };
    });
  const L = createLive(D, { scenes: [], acts: [], duels: [], minuteAt: (t: number) => t, nameAt: () => "" });
  const canvas = $<HTMLCanvasElement>("#plain"),
    board = createFlat(
      canvas,
      { scenes, crew: { at: () => [] }, nameAt: () => "", rows: () => [] } as unknown as Parameters<
        typeof createFlat
      >[1],
      D.kits as unknown as Parameters<typeof createFlat>[2],
      ["", ""],
      [INK.home, INK.away],
      () => "",
    );
  const nobody = {
    scene: { shot: 99, end: 0, arrives: 99, foul: null, offside: null, stands: false, cast: [] },
    index: -1,
    holder: -1,
    ballSeen: false,
    ball: { x: 0, y: 0, z: 0 },
    men: Array.from({ length: 22 }, () => ({ x: 0, z: 0, vx: 0, vz: 0 })),
    gone: Array(22).fill(true),
  } as unknown as Moment;
  const odds = [...main.querySelectorAll<HTMLElement>(".left .split b")],
    bars = [...main.querySelectorAll<HTMLElement>(".left .split > p i")],
    seek = $<HTMLInputElement>("#seek"),
    needle = $("#needle"),
    track = $(".track"),
    seen = new Map<string, string>(),
    put = (id: string, v: string) => {
      if (seen.get(id) !== v) {
        seen.set(id, v);
        $(`#${id}`).textContent = v;
      }
    };
  let now = 0,
    playing = false,
    pace = 1,
    raf = 0,
    last = 0,
    hop = 0,
    wide = 0,
    shown = false,
    counted = -1;
  const count = (sign: number) => {
    const both = SIDES.map((s) => {
      const t = L.tally(now, s);
      return [t.shots, t.target, t.xg, t.corners, t.offsides, t.fouls, t.yellow, t.red];
    }) as [number[], number[]];
    ROWS.forEach((row, i) =>
      (["h", "a"] as const).forEach((k, j) => {
        put(`n${i}${k}`, row.write(both[j]![i]!));
        $(`#n${i}${k}`).classList.toggle("up", both[j]![i]! > both[1 - j]![i]!);
      }),
    );
    put("fh", shapeAt(D, 0, now));
    put("fa", shapeAt(D, 1, now));
    put("fw", now >= 89.99 ? "as it ended" : "right now");
    if (sign === counted) return;
    counted = sign;
    const past = events.filter((e) => e.t <= now),
      list = past.filter((e) => e.type === "goal" || e.type === "yellow" || e.type === "red" || e.type === "var"),
      c = chances.findLast((e) => e.t <= now),
      saved = c && past.some((e) => e.type === "save" && e.side !== c.side && e.t >= c.t && e.t - c.t < 0.2);
    $("#told").innerHTML = list.length
      ? list
          .toReversed()
          .map((e) => told(D, e))
          .join("")
      : `<li class="fine">None yet.</li>`;
    $("#chance").innerHTML = c
      ? `<li><b>${Math.ceil(c.t)}'</b><span>${mark(c.side)}${esc(c.player)}<small>${esc(
          [nameKind(c), c.type === "goal" ? "goal" : saved ? "saved" : "", `${(c.xg ?? 0).toFixed(2)} expected goals`]
            .filter(Boolean)
            .join(", ")
            .replace(/^./, (x) => x.toUpperCase()),
        )}</small></span></li>`
      : `<li class="fine">None yet.</li>`;
  };
  const paint = () => {
    const over = now >= 89.99,
      goals = events.filter((e) => e.type === "goal"),
      h = goals.filter((e) => e.side === "home" && e.t <= now).length,
      a = goals.filter((e) => e.side === "away" && e.t <= now).length;
    put("odds", over ? "Full time" : "Chances from this minute");
    put("min", over ? "FT" : now <= 0 ? "0'" : `${Math.min(90, Math.floor(now) + 1)}'`);
    put("sh", String(h));
    put("sa", String(a));
    // the chances jump when the goal falls, not when the minute ticks over
    const g = goals.find((e) => Math.floor(e.t) <= now && now <= Math.ceil(e.t)),
      near = g ? (now >= g.t ? Math.ceil(g.t) : Math.floor(g.t)) : now,
      i = Math.min(wp.length - 1, Math.floor(near)),
      n = Math.min(wp.length - 1, i + 1),
      f = near - i;
    (["home", "draw", "away"] as const).forEach((k, j) => {
      const v = wp[i]![k] + (wp[n]![k] - wp[i]![k]) * f,
        t = over ? ENDS[Math.sign(h - a) + 1]![j]! : pcShort(v);
      if (odds[j]!.textContent !== t) {
        odds[j]!.textContent = t;
        odds[j]!.classList.toggle("long", t.length > 6);
      }
      bars[j]!.style.flexGrow = v.toFixed(4);
    });
    count(events.filter((e) => e.t <= now).length);
    needle.style.transform = `translate3d(${((now / 90) * wide).toFixed(1)}px,0,0)`;
    if (document.activeElement !== seek) seek.value = String(now);
    if (canvas.clientWidth) board.draw(nobody, now, 0, { shots: true, trail: false, shape: false }, "");
  };
  const size = () => {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    wide = track.clientWidth;
    if (!shown || w < 40 || h < 40) return;
    board.layout(w, h, { x: 0, y: 0, w, h }, Math.min(devicePixelRatio || 1, 2));
    paint();
  };
  const icon = () => {
    $("#icon").setAttribute("d", playing ? PLAYING : PAUSED);
    $("#play").setAttribute("aria-label", playing ? "Pause" : now >= 90 ? "Play again" : "Play");
  };
  const stop = () => {
      playing = false;
      clearInterval(hop);
      hop = 0;
      cancelAnimationFrame(raf);
      raf = 0;
      last = 0;
      icon();
    },
    to = (t: number) => {
      now = Math.min(90, Math.max(0, t));
      paint();
      icon();
    };
  /** The next shot, a little before it: or, without movement, right after it. */
  const next = (lead: number) => {
    const c = chances.find((e) => e.t - lead > now + 0.01);
    to(c ? c.t - lead : 90);
    return !!c;
  };
  const frame = (at: number) => {
    raf = 0;
    if (!playing) return;
    const dt = last ? Math.min(100, at - last) / 1000 : 0;
    last = at;
    now = Math.min(90, now + dt * pace);
    paint();
    if (now >= 90) stop();
    else raf = requestAnimationFrame(frame);
  };
  const start = () => {
    if (now >= 90) now = 0;
    playing = true;
    icon();
    if (reduced.matches)
      hop = window.setInterval(() => {
        if (!next(-0.02)) stop();
      }, 2600);
    else raf ||= requestAnimationFrame(frame);
  };
  const setPace = (v: number) => {
    pace = v;
    for (const b of main.querySelectorAll<HTMLElement>("[data-pace]"))
      b.setAttribute("aria-pressed", String(b.dataset.pace === String(v)));
    if (!playing) start();
  };
  $("#play").addEventListener("click", () => (playing ? stop() : start()), on);
  $("#next").addEventListener("click", () => next(0.3), on);
  $("#end").addEventListener(
    "click",
    () => {
      stop();
      to(90);
    },
    on,
  );
  seek.addEventListener("input", () => to(Number(seek.value)), on);
  seek.addEventListener("change", () => seek.blur(), on);
  for (const b of main.querySelectorAll<HTMLElement>("[data-pace]"))
    b.addEventListener("click", () => setPace(Number(b.dataset.pace)), on);
  addEventListener(
    "keydown",
    (e: KeyboardEvent) => {
      if (!shown || e.metaKey || e.ctrlKey || e.altKey || (e.target as Element).closest("button, a, select, input"))
        return;
      if (e.code === "Space") {
        e.preventDefault();
        playing ? stop() : start();
      } else if (/^Digit[123]$/.test(e.code)) setPace(Number(e.code.slice(5)));
    },
    on,
  );
  whenReduced(() => {
    if (playing) {
      stop();
      start();
    }
  }, off.signal);
  const ro = new ResizeObserver(size);
  ro.observe(canvas);
  ro.observe(track);
  return {
    show: (yes: boolean) => {
      shown = yes;
      if (!yes) {
        stop();
        return;
      }
      size();
      paint();
      if (now < 90) start();
    },
    close: () => {
      stop();
      shown = false;
      off.abort();
      ro.disconnect();
    },
  };
}
