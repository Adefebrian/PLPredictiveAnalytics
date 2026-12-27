/**
 * What stands on the screen while this browser works out the movement of a match nobody has staged beforehand: the analysis
 * first, which needs none of it, the 2D board with every figure the timeline holds (figures.ts), and one line that says what is
 * going on and how long it takes. No empty 3D stage is ever waited for.
 *
 * On a quick machine the match opens by itself when it is ready, unless the reader is in the middle of something. On a phone,
 * and wherever it has taken longer than two minutes, it never does: then a button waits.
 */
import { analysisHtml, wireAnalysis } from "../../../docs/design/night/analysis.ts";
import type { Screen } from "../../match-data.ts";
import { bar } from "./bar.ts";
import { figures, figuresHtml } from "./figures.ts";
import { lastTook } from "./plan.ts";
import type { Patience } from "./played.ts";

const LONG = 120,
  phone = () => matchMedia("(max-width: 900px), (pointer: coarse)").matches;
/** How long it takes: here, once this browser has done one; before that, what twelve of thirteen matches took on a laptop. */
const about = () => {
  const s = lastTook();
  return s
    ? `The last one took ${s < 90 ? `${s} seconds` : `${Math.round(s / 60)} minutes`} here.`
    : "Usually 30 to 80 seconds on a laptop, longer on a phone.";
};

export function waiting(
  main: HTMLElement,
  D: Screen,
  way: string,
  note: string,
  first: "analysis" | "2d",
  done: Promise<Patience>,
  open: (p: Patience, how?: "3d" | "2d") => void,
): () => void {
  main.innerHTML = `<div id="hud" class="early" data-jal-layer>${bar(D, way, ["3d"])}${figuresHtml(D, note)}<div id="analysis" tabindex="-1"></div></div>`;
  const $ = <T extends Element = HTMLElement>(s: string) => main.querySelector(s) as unknown as T,
    page = $("#analysis"),
    mid = $(".mid"),
    line = document.createElement("section");
  line.className = "wait";
  let live = true,
    plan: Patience | null = null,
    mode: "analysis" | "2d" = first,
    board: ReturnType<typeof figures> | null = null;
  line.innerHTML = `<p role="status"><b>The movement is being worked out on this device.</b> <span>${about()}</span> <span class="rest">The analysis and the 2D numbers are ready.</span></p><p class="clock" aria-hidden="true">0 s</p>`;
  try {
    page.innerHTML = analysisHtml(D);
    wireAnalysis(page, D);
    for (const e of page.querySelectorAll(".mirror *"))
      if (!e.children.length && e.textContent === "0%") e.textContent = "<1%"; /* small is not impossible */
  } catch (why) {
    console.warn("The analysis could not be drawn:", why);
    page.innerHTML = `<div class="page"><header class="head"><h1>${D.home.name} against ${D.away.name}</h1></header></div>`;
  }
  const show = (to: typeof mode) => {
      mode = to;
      document.body.dataset.mode = to;
      page.hidden = to !== "analysis";
      for (const b of main.querySelectorAll<HTMLElement>("button[data-mode]"))
        b.setAttribute("aria-pressed", String(b.dataset.mode === to));
      if (to === "2d") mid.prepend(line);
      else (page.querySelector(".page") ?? page).prepend(line); // one line, wherever the reader is
      if (to === "2d") board ??= figures(main, D);
      board?.show(to === "2d");
    },
    end = () => {
      live = false;
      clearInterval(tick);
      board?.close();
    },
    go = (how?: "3d" | "2d") => {
      end();
      open(plan!, how);
    };
  const t0 = Date.now(),
    passed = () => (Date.now() - t0) / 1000,
    clock = line.querySelector(".clock")!;
  let late = false;
  const tick = setInterval(() => {
    const s = passed();
    clock.textContent = s < LONG ? `${Math.round(s)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;
    if (s > LONG && !late) {
      late = true;
      line.querySelector("span")!.textContent = "This match takes longer than most.";
    }
  }, 1000);
  for (const b of main.querySelectorAll<HTMLButtonElement>("button[data-mode]"))
    b.addEventListener("click", () => {
      const to = b.dataset.mode as "3d" | "2d" | "analysis";
      if (to === "3d") go("3d");
      else if (to !== mode) show(to);
    });
  document.body.classList.add("ready");
  show(first);
  done.then(
    (p) => {
      if (!live) return;
      plan = p;
      clearInterval(tick);
      if (!phone() && passed() < LONG && mode === "analysis" && page.scrollTop + scrollY < 80) {
        go();
        return;
      }
      line.classList.add("over");
      line.innerHTML = `<p role="status"><b>The match is ready.</b></p><button type="button" class="go">Watch the match</button>`;
      line.querySelector("button")!.addEventListener("click", () => go("3d"));
      $<HTMLButtonElement>('button[data-mode="3d"]').disabled = false;
    },
    (why) => {
      console.warn("The movement could not be worked out:", why);
      if (!live) return;
      clearInterval(tick);
      line.innerHTML = `<p role="status"><b>The movement of this match could not be worked out on this device.</b> <span>The analysis and the 2D numbers are complete without it.</span></p>`;
    },
  );
  return end;
}
