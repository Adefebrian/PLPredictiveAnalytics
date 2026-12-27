/** Style frame: one possible match, played at night. */
import * as THREE from "three/webgpu";
import { createGround } from "./scene.ts";
import { createPlayers, KEEPERS } from "./players.ts";
import { createFlat } from "./flat.ts";
import { createFocus, focusHtml, versus } from "./focus.ts";
import { createLive } from "./live.ts";
import { INK, mark, split } from "./ink.ts";
import { analysisHtml, tooltips, wireAnalysis } from "./analysis.ts";
import { picture } from "./heat.ts";
import { createBodycam } from "./bodycam.ts";
import { esc, marks, pc, pcShort } from "./text.ts";
import { stageMatch, type Check, type Moment } from "./match.ts";
import { nameKind } from "./kinds.ts";
import { freeze } from "./crew.ts";
import { FOOTER } from "../../../rights/rights.ts";
import { kitsFor } from "../../../prototype/src/lib/colours.ts";

const D = JSON.parse(document.getElementById("data")!.textContent!),
  still = matchMedia("(prefers-reduced-motion: reduce)");
/** A long name does not fit three abreast in the small panel: its code then, never a cut-off name. */
const brief = (s: "home" | "away") =>
  (D[s].short.length > 9 || D.home.short.length + D.away.short.length > 17 ? D[s].code : D[s].short) as string;
const $ = <T extends Element = HTMLElement>(s: string) => document.querySelector(s) as unknown as T;
const everyone = [...D.players.home, ...D.players.away],
  place = new Map<string, string>(everyone.map((p: any) => [p.player, p.position]));
const M = stageMatch(
    D.tl.events,
    D.eleven,
    place,
    D.patience ?? undefined,
    D.forms ?? null,
    D.subs ?? [],
    D.works ?? [],
    D.traits ?? {},
    D.takes ?? [],
    D.gifts ?? {},
  ),
  wp = D.tl.win_probability as { t: number; home: number; draw: number; away: number }[];
/** This season's real shirts when they are known; until then the interface colours of the clubs. */
const plain = (k: any) => (k.pattern === "sleeves" ? { ...k, pattern: "plain", sleeve: k.second } : k),
  kits: [any, any] = D.kits ?? kitsFor(D.home.slug, D.away.slug).map(plain),
  shades = (k: any) => [k.shirt, k.second, k.sleeve, k.socks, k.shorts].filter(Boolean) as string[],
  pair = marks(shades(kits[0]), shades(kits[1]));
/** Panels, charts and maps: orange is the home side, blue the away side, always. The shirts' own colours stay on the shirts, the crowd and the boards. */
const C = INK;

/* ---------- interface ---------- */
/** Three thin lines, one per result, over the minutes; goals and cards sit where they happen. */
const area = (() => {
  const line = (k: "home" | "draw" | "away") =>
      `<polyline class="${k}" points="${wp.map((p) => `${((p.t / 90) * 1000).toFixed(1)},${(97 - p[k] * 94).toFixed(2)}`).join(" ")}"/>`,
    at = (t: number) => `${((t / 90) * 100).toFixed(2)}%`,
    /** A mark in the last minutes sits inside the track, not past its end. */ inside = (t: number, w: number) =>
      t > 87 ? ` transform="translate(${-w} 0)"` : "";
  return `<svg data-jal-layer viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true"><line x1="0" x2="1000" y1="97" y2="97"/><line x1="500" x2="500" y1="0" y2="97"/>${line("draw")}${line("home")}${line("away")}</svg>
  <svg data-jal-layer aria-hidden="true">${D.tl.events.map((e: any) => (e.type === "goal" ? `<circle class="${e.side}" cx="${at(e.t)}" cy="6" r="6"${inside(e.t, 6)}/>` : e.type === "yellow" || e.type === "red" ? `<rect x="${at(e.t)}" y="21" width="8" height="11"${inside(e.t, 8)} style="--c:${e.type === "red" ? "#ff3b4e" : "#f3c614"}"/>` : "")).join("")}</svg>`;
})();
const crest = (c: any) => `<img src="${c.crest}" alt="" width="24" height="24">`;
$("#hud").innerHTML = `
<header class="bar"><nav class="seg modes" aria-label="How to see this match"><button data-mode="3d" aria-pressed="true">3D<i>&nbsp;match</i></button><button data-mode="2d" aria-pressed="false">2D<i>&nbsp;board</i></button><button data-mode="analysis" aria-pressed="false">Analysis</button></nav>
 <div class="score" role="img" aria-label="${esc(D.home.name)} against ${esc(D.away.name)}"><div class="club h">${mark("home")}${crest(D.home)}<span title="${esc(D.home.name)}">${esc(D.home.short)}</span><b id="sh">0</b></div><div class="minute" id="min">0'</div><div class="club a">${mark("away")}${crest(D.away)}<span title="${esc(D.away.name)}">${esc(D.away.short)}</span><b id="sa">0</b></div></div>
 <p class="where fine">${esc(D.ground)}, ${new Date(D.kickoff).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" })} UK</p></header>
<section class="panel left"><div><h1 id="odds">Chances from this minute</h1>${split(wp[0]!, { home: brief("home"), draw: "Draw", away: brief("away") })}</div>
 ${versus(
   D,
   "So far",
   [
     "Possession",
     "Touches",
     "Shots",
     "On target",
     "Expected goals",
     "Corners",
     "Take-ons won",
     "Offsides",
     "Fouls",
     "Yellow cards",
     "Red cards",
   ].map((l) => [l, 0, 0, String]),
   "n",
 )}
 ${D.shapes ? `<div class="shape"><h2>Formation</h2><p><b id="fh"></b><span id="fw"></span><b id="fa"></b></p></div>` : ""}
 <div class="shape star" id="star" hidden><h2 id="starwhat">Best so far</h2><p><i class="mark" id="starside"></i><b id="starwho"></b><b class="rate" id="starnum"></b></p></div></section>
${focusHtml(D)}
<div class="goal" id="goal" role="status"><b></b><span></span></div>
<aside class="check" id="check" aria-live="polite" hidden><header><b>VAR check</b><span id="ckwhat"></span></header><canvas id="ckpic" width="640" height="384" role="img"></canvas><p id="cksay"></p></aside>
<section class="panel time"><button class="play" id="play" aria-label="Pause"><svg viewBox="0 0 24 24"><path id="icon" d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg></button>
 <div class="track">${area}<input id="seek" type="range" min="0" max="90" step="0.05" value="0" aria-label="Match minute"><div class="needle" id="needle" data-jal-layer></div></div>
 <div class="tools"><div class="seg pace" role="group" aria-label="Speed"><button data-pace="1" aria-pressed="true">1x</button><button data-pace="2" aria-pressed="false">2x</button><button data-pace="3" aria-pressed="false">3x</button><button id="end">Full time</button></div><div class="seg views" role="group" aria-label="Camera"><button data-view="broadcast" aria-pressed="true">Broadcast</button><button data-view="tactical" aria-pressed="false">Tactical</button><button data-view="player" aria-pressed="false">Player</button><button data-view="bodycam" aria-pressed="false">Bodycam</button></div>
 <div class="seg" role="group" aria-label="Layers"><button data-layer="heat" aria-pressed="false">Heatmap</button><button data-layer="shots" aria-pressed="false">Shots</button><button data-layer="trail" aria-pressed="true">Ball path</button><button data-layer="shape" aria-pressed="false">Shape</button></div><div class="seg" id="barebox"><button id="bare" aria-pressed="true" title="Show or hide the panels (H)">Panels</button></div></div>
 <p class="fine note">One possible match, not a result. Shots, goals, cards and minutes come from the model; movement${D.tl.events.some((x: any) => (x.type === "yellow" || x.type === "red") && !x.victim) ? ", and who was fouled," : ""} is illustrated.${D.drawn ? " Whether a chance came from a corner or was headed is drawn from real shots taken at the same spot." : ""} Lines: chance of each result. ${FOOTER}</p></section>
<div class="panel worn" id="worn" hidden><label for="wearer">Camera on</label><div class="pick"><select id="wearer"></select></div><p><b id="wornspeed">0</b> km/h</p><p class="fine" id="wornsay" role="status"></p></div>
<div id="analysis" tabindex="-1" hidden></div>`;
const memo = new Map<string, string>(),
  put = (id: string, v: string) => {
    if (memo.get(id) !== v) {
      memo.set(id, v);
      document.getElementById(id)!.textContent = v;
    }
  };

/* ---------- world ---------- */
await Promise.all([600, 700].map((w) => document.fonts.load(`${w} 40px "Chakra Petch"`)));
const L = createLive(D, M);
const G = await createGround($("#stage")),
  P = await createPlayers(G.scene, M, [D.home, D.away], D.bodies, kits);
G.stands.colours(kits[0].shirt, kits[0].second ?? kits[0].shirt, kits[0].pattern, kits[1].shirt);
const idle = () => G.boards([], "#fcee0a", "#0a0b0d");
idle();

type View = "broadcast" | "tactical" | "player" | "bodycam";
type Mode = "3d" | "2d" | "analysis";
/** Pictures drawn after the last change, while the camera comes to rest. With reduced motion everything is in its place at once. */
const EASE = still.matches ? 3 : 90;
let mode: Mode = "3d",
  view: View = "broadcast",
  layers = { shots: false, trail: true, shape: false },
  mapped = false,
  playing = !still.matches,
  speed = 1,
  now = 0,
  dirtySeek = true,
  w = 0,
  h = 0,
  lastScene = -1,
  cheered = -1,
  boardFor = -1,
  /** Which review is on the screens, and whether its decision is out. */ looking = -1,
  decided = false,
  shaped = false;
const q = new URLSearchParams(location.search);
now = q.has("m") ? (Number(q.get("m")) >= 90 ? M.total : M.timeAt(Number(q.get("m")))) : 0;
if (document.querySelector(`[data-view="${CSS.escape(q.get("view") ?? "")}"]`)) view = q.get("view") as View;
if (q.has("paused")) playing = false;
if ([1, 2, 3].includes(Number(q.get("speed")))) speed = Number(q.get("speed"));
const SHARP = Math.min(devicePixelRatio || 1, 2);
let dpr = SHARP,
  ready = false,
  /** Smooth frames in a row, and how many it takes before the picture is made sharper again. */ calmRun = 0,
  patienceUp = 480;
const resize = () => {
  const s = $("#stage");
  w = s.clientWidth;
  h = s.clientHeight;
  G.renderer.setPixelRatio(dpr);
  G.renderer.setSize(w, h, false);
  G.camera.aspect = w / h;
  const wide = innerWidth > 900,
    lift = wide ? 18 : 0;
  G.camera.setViewOffset(w, h, 0, lift, w, h);
  // The board takes the room the panels leave free.
  const box = (e: string) => $(e).getBoundingClientRect(),
    pad = 18;
  let b = { x: 0, y: 0, w, h };
  if (wide && mode === "2d") {
    const bare = document.body.classList.contains("bare"),
      l = bare ? 0 : box(".left").right,
      r = bare ? w : box(".right").left,
      t = box(".bar").bottom,
      d = box(".time").top;
    b = { x: l + pad, y: t + pad, w: r - l - pad * 2, h: d - t - pad * 2 };
  } else if (!wide) b = { x: 8, y: box(".bar").height, w: w - 16, h: h - box(".bar").height };
  board.layout(w, h, b, Math.min(devicePixelRatio || 1, 2));
};
const shirtNo = (name: string) => String(D.bodies[name]?.number ?? ""),
  board = createFlat($<HTMLCanvasElement>("#flat"), M, kits as any, KEEPERS, [C.home, C.away], shirtNo);
/** One map at a time, the same one on the grass, on the board and in the side panel. */
const focus = createFocus(D, L, still.matches, (rg) => {
  mapped = !!rg;
  const pic = rg ? picture(rg) : null;
  if (rg) G.setHeat(rg);
  board.setHeat(pic);
  if (ready) kick();
  return pic;
});

addEventListener("resize", () => {
  resize();
  if (!playing) kick();
});
resize();
/** Critically damped follow: always continues from the current speed, so a cut-in never jerks. */
const spring = (n: number) => ({
  x: new Float64Array(n),
  v: new Float64Array(n),
  to(target: number[], time: number, dt: number, snap: boolean) {
    for (let i = 0; i < n; i++) {
      if (snap) {
        this.x[i] = target[i]!;
        this.v[i] = 0;
        continue;
      }
      const o = 2 / time,
        e = o * dt,
        k = 1 / (1 + e + 0.48 * e * e + 0.235 * e ** 3),
        c = this.x[i]! - target[i]!,
        t = (this.v[i]! + o * c) * dt;
      this.v[i] = (this.v[i]! - o * t) * k;
      this.x[i] = target[i]! + (c + t) * k;
    }
  },
});
const rig = spring(7),
  ringRig = spring(2),
  sm = (a: number, b: number, v: number) => {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
let calm = 1.1;
const cameraFor = (m: Moment): number[] => {
  // The ball may roll off behind a goal; the camera stays with the pitch.
  const s = m.scene,
    dir = s.side ? -1 : 1,
    narrow = w / h < 1 ? 1.75 : 1,
    b = { x: Math.max(-46, Math.min(46, m.ball.x)), z: Math.max(-30, Math.min(30, m.ball.z)) };
  if (view === "tactical") return [0, 168 * narrow, 62 * narrow, 0, 0, 2, w > 900 ? 34 : 30];
  if (view === "player") {
    const p = m.men[s.star]!,
      d = 11 * narrow;
    return [p.x - dir * d, 4.4, p.z * 1.02 + (p.z > 0 ? 2.2 : -2.2), p.x + dir * 5, 1, p.z * 0.94, 36];
  }
  const close = sm(s.shot - 2.6, s.shot - 0.2, now) * (now > s.end ? 1 - sm(s.end, s.end + 1.2, now) : 1);
  if (s.foul && now > s.shot - 0.5 && now < s.end - 0.4) {
    const v = m.men[s.foul.victim]!,
      o = m.men[s.foul.offender]!,
      x = v.x * 0.7 + o.x * 0.3,
      z = v.z * 0.7 + o.z * 0.3;
    return [x - dir * 5, 3.9, z + 13.5 * narrow, x, 0.75, z, 34];
  }
  const rev = M.checks.find((c) => now > c.from + 1.2 && now < c.until + 1.9);
  if (rev?.screen) {
    const r = M.crew.at(now)[0]!,
      x = Math.max(-46, Math.min(46, r.x));
    return [x + 5.4, 2.5, r.z + 10.5 * narrow, x * 0.8, 1.35, Math.min(r.z, -33.6), 32];
  } // the referee at the screen
  if (
    s.goal &&
    now > s.shot + 1.1 &&
    now < Math.min(s.end - 0.5, s.check >= 0 ? M.checks[s.check]!.from + 1 : Infinity)
  ) {
    const p = m.men[s.star]!;
    return [p.x - dir * 15, 5.2, p.z + 17 * narrow, p.x + dir * 1.5, 1.2, p.z, 34];
  }
  const swap = M.swaps.find(
    (q) => q.seen && now > q.from + 0.5 && now < M.swaps.findLast((r) => r.from === q.from)!.at + 1.3,
  );
  if (swap && !rev) return [9.5, 2.7, -20.5 + 3 * (narrow - 1), 1.2, 1.35, -35.2, 38 * (narrow > 1 ? 1.2 : 1)]; // the board, and the men who come on
  const x = b.x * (0.7 + close * 0.12);
  return [
    x + dir * close * 3,
    25 - close * 6,
    (60 - close * 6) * (narrow > 1 ? 1.25 : 1),
    b.x * (0.9 + close * 0.04) + dir * close * 7,
    0,
    b.z * (0.42 + close * 0.25) - 2 + close * 2,
    (28 - close * 5) * (narrow > 1 ? 1.35 : 1),
  ];
};

const fog = G.scene.fog as THREE.Fog,
  shown = new Float64Array([wp[0]!.home, wp[0]!.draw, wp[0]!.away]),
  tone = new THREE.Color();
for (let i = 0; i < 22; i++) {
  tone.set(i < 11 ? C.home : C.away);
  G.tones.setXYZ(i, tone.r, tone.g, tone.b);
}
const dummy = new THREE.Object3D(),
  pt = new THREE.Vector3();
const paintShots = (minute: number) => {
  const n = [0, 0];
  if (layers.shots)
    for (const s of M.scenes) {
      if (s.ev.t > minute) break;
      if (s.foul || s.offside || s.ev.type === "var") continue;
      const k = s.stands ? 1 : 0,
        last = s.spot;
      dummy.position.set(last.x, 0.035, last.z);
      dummy.scale.setScalar(1 + Math.sqrt(s.ev.xg ?? 0.02) * 4.2);
      dummy.updateMatrix();
      G.shotMeshes[k]!.setMatrixAt(n[k]!++, dummy.matrix);
    }
  G.shotMeshes.forEach((m, k) => {
    if (m.count !== n[k] || n[k]) {
      m.count = n[k]!;
      m.instanceMatrix.needsUpdate = true;
    }
  });
};
const slab = $("#goal"),
  OPEN = "polygon(0 0,100% 0,100% calc(100% - 14px),calc(100% - 14px) 100%,0 100%)",
  SHUT = "polygon(0 0,0 0,0 0,0 0,0 100%)";
let toldSwap = -1;
let slabAnim: Animation | null = null;
const CARDS = { yellow: "Yellow card", red: "Red card, sent off" };
/** What happened, in the words a broadcast would use. A decision of the review comes later, from `callCheck`. */
const callGoal = (k: number) => {
  const s = M.scenes[k]!,
    side = s.side ? "away" : "home",
    at = `${Math.ceil(s.ev.t)}'`,
    club = D[side].name,
    waits = s.check >= 0 && M.checks[s.check]!.about === "goal";
  if (s.foul)
    say(
      s.foul.card ?? "foul",
      s.ev.player,
      `${s.foul.card ? (s.foul.card === "red" && s.ev.card === "second yellow" ? "Second yellow, sent off" : CARDS[s.foul.card]) : "Foul"}, ${D[s.ev.side].name /* the man who fouls plays for the other side of this move */}, ${at}`,
    );
  else if (s.goal && waits) say("wait", s.ev.player, `The ball is in the net for ${club}. It is being checked.`);
  else if (s.goal && s.ev.own_goal) say("goal", s.ev.player, `Own goal. It counts for ${club}, ${at}`, true);
  else if (s.goal)
    say(
      "goal",
      s.ev.player,
      `scores for ${club}, ${at}${nameKind(s.ev) ? `. ${nameKind(s.ev)}` : ""}${s.ev.assist ? `. Assist: ${s.ev.assist}` : ""}`,
      true,
    );
  else if (s.offside) say("offside", s.ev.player, `Offside, ${club}, ${at}`);
};
const ABOUT: Record<string, string> = {
  offside: "Possible offside",
  handball: "Possible handball",
  foul: "Possible foul before the goal",
  "ball out of play": "Was the ball out of play?",
};
const asks = (c: Check) =>
  c.reason
    ? (ABOUT[c.reason] ?? "Goal")
    : c.about === "penalty"
      ? "Possible penalty"
      : c.about === "red card"
        ? "Possible red card"
        : "Goal";
const VERDICT: Record<string, string> = {
  "goal struck off": "No goal",
  "goal given": "Goal",
  "penalty given": "Penalty",
  "penalty taken back": "No penalty",
  "red card given": "Red card",
  "red card taken back": "No red card",
};
const callCheck = (c: Check) => {
  const s = M.scenes[c.scene]!,
    club =
      D[
        c.about === "red card"
          ? s.ev.side /* the man who fouled plays for the side of the card */
          : c.side
            ? "away"
            : "home"
      ].name,
    why = c.reason ? `, ${c.reason}` : "";
  say(
    c.decision === "red card given" ? "red" : c.decision === "goal given" ? "goal" : "wait",
    VERDICT[c.decision] ?? c.decision,
    c.decision === "goal given"
      ? `${c.player} was onside. ${club}, ${Math.ceil(s.ev.t)}'`
      : `${c.player}, ${club}${why}`,
    c.decision === "goal given",
  );
};
/** Before anybody has the ball: the man who is about to have it; after the last whistle, the best man of the match. */
const firstUp = (minute: number) => {
  const w = minute >= 89.99 ? L.star(minute) : null,
    q = M.acts.find((x: any) => x.who >= 0 && x.free >= now) ?? M.acts.findLast((x: any) => x.who >= 0);
  return w ? `${w.side}:${w.player}` : q ? `${q.who < 11 ? "home" : "away"}:${M.nameAt(q.who, now)}` : "";
};
/** Who carries the bodycam: one man for the whole match, or whoever has the ball, for at least four seconds each. */
/** The side panels make room for the bodycam, and come back after it. */
let cleared = false,
  hold = false;
const body = createBodycam(G.renderer, G.scene, G.camera, still.matches);
let wearer = "",
  worn0 = -1,
  wornSince = -9;
const wear = (to: string) => {
  wearer = to;
  $<HTMLSelectElement>("#wearer").value = to;
  body.cut();
  wornSince = -9;
};
const wearing = (m: Moment): number => {
  if (wearer) {
    const [side, name] = [wearer.slice(0, 4), wearer.slice(5)],
      from = side === "home" ? 0 : 11;
    for (let i = from; i < from + 11; i++)
      if (M.nameAt(i, now) === name && !m.gone[i]) {
        put("wornsay", "");
        return i;
      }
  }
  const i =
    m.holder >= 0 && (m.holder === worn0 || Math.abs(now - wornSince) > 4)
      ? m.holder
      : worn0 >= 0
        ? worn0
        : Math.max(0, m.holder);
  if (i !== worn0) wornSince = now;
  put(
    "wornsay",
    wearer ? `${wearer.slice(5)} is not on the pitch. Now on ${M.nameAt(i, now)}.` : `Now on ${M.nameAt(i, now)}.`,
  );
  return i;
};
let toldKick = -1,
  onBall = "",
  ballSince = -9;
const say = (kind: string, title: string, text: string, slice = false) => {
  slab.dataset.kind = kind;
  slab.querySelector("b")!.textContent = title;
  slab.querySelector("span")!.textContent = text;
  slab.style.visibility = "visible";
  slabAnim?.cancel();
  slabAnim = slab.animate(
    still.matches
      ? [{ clipPath: OPEN }, { clipPath: OPEN }]
      : [
          { clipPath: SHUT, offset: 0 },
          { clipPath: OPEN, offset: 0.09, easing: "linear" },
          { clipPath: OPEN, offset: 0.93, easing: "cubic-bezier(.6,0,.9,.4)" },
          { clipPath: "polygon(100% 0,100% 0,100% 0,100% 0,100% 100%)", offset: 1 },
        ],
    { duration: 3900 / speed, easing: "cubic-bezier(.2,.9,.25,1)" },
  );
  slabAnim.onfinish = () => {
    slab.style.visibility = "hidden";
  };
  // one slice, 160 ms, six pixels at most, never repeated
  if (!still.matches && slice)
    $(".score").animate(
      [
        { transform: "none", clipPath: OPEN },
        { transform: "translateX(6px)", clipPath: "polygon(0 0,100% 0,100% 38%,0 38%,0 100%)" },
        { transform: "translateX(-4px)", clipPath: "polygon(0 24%,100% 24%,100% 100%,0 100%,0 24%)" },
        { transform: "none", clipPath: OPEN },
      ],
      { duration: 160, easing: "steps(3, end)" },
    );
};
const TWO = [new THREE.Color(C.home), new THREE.Color(C.away)],
  shapeAt = (k: 0 | 1, minute: number) => D.forms[k].findLast((x: any) => x.from <= minute).shape as string;
const count = (minute: number) => {
  if (D.shapes) {
    const now2 = [shapeAt(0, minute), shapeAt(1, minute)];
    put("fh", now2[0]!);
    put("fa", now2[1]!);
    put("fw", minute >= 89.99 ? "as it ended" : "right now");
  }
  const t = [L.tally(minute, "home"), L.tally(minute, "away")] as const,
    held = L.held(minute),
    side = (k: 0 | 1) => [
      k ? 100 - held : held,
      t[k].touches,
      t[k].shots,
      t[k].target,
      t[k].xg,
      t[k].corners,
      t[k].past,
      t[k].offsides,
      t[k].fouls,
      t[k].yellow,
      t[k].red,
    ],
    h = side(0),
    a = side(1);
  h.forEach((v, i) => {
    for (const [k, x, y] of [
      ["h", v, a[i]!],
      ["a", a[i]!, v],
    ] as const) {
      put(`n${i}${k}`, i === 0 ? (h[1]! + a[1]! ? `${x.toFixed(0)}%` : "-") : i === 4 ? x.toFixed(2) : String(x));
      document.getElementById(`n${i}${k}`)!.classList.toggle("up", x > y && (i > 0 || h[1]! + a[1]! > 0));
    }
  });
  // the best man on the pitch, once there is enough of a match to judge
  const w = minute >= 5 ? L.star(minute) : null,
    over = minute >= 89.99;
  $("#star").hidden = !w;
  if (w) {
    put("starwhat", over ? "Man of the match" : "Best so far");
    put("starwho", w.player);
    put("starnum", w.rating.toFixed(1));
    $("#starside").className = `mark ${w.side}`;
    $("#starnum").className = `rate ${w.rating < 6 ? "r1" : w.rating < 7 ? "r2" : w.rating < 8 ? "r3" : "r4"}`;
  }
  if (over && w && !crowned && playing)
    say("swap", w.player, `Man of the match, rating ${w.rating.toFixed(1)}. ${D[w.side].name}`);
  crowned = over;
};
let crowned = false;

/* ---------- the one clock ---------- */
const log = { gap: new Float32Array(3600), cpu: new Float32Array(3600), n: 0 };
let eye: ArrayLike<number> | null = null;
const oddNow = [...document.querySelectorAll<HTMLElement>(".left .split b")],
  oddBar = [...document.querySelectorAll<HTMLElement>(".left .split > p i")],
  oddText = ["", "", ""];
let raf = 0,
  last = 0,
  slow = 0,
  trackW = 0,
  counted = -1,
  tallied = 0,
  toldAt = -1;
const needle = $("#needle"),
  seek = $<HTMLInputElement>("#seek"),
  tag = $("#tag"),
  tagText = $("#tag span"),
  track = $(".track");
new ResizeObserver(() => {
  trackW = track.clientWidth;
}).observe(track);
const veil = $("#veil");
let cutAt = -1e9;
const frame = (stamp: number) => {
  raf = 0;
  const t0 = performance.now(),
    gap = last ? stamp - last : 16.7,
    dt = Math.min(gap, 50) / 1000;
  last = stamp;
  let snap = dirtySeek,
    step = playing ? dt * speed : 0,
    before = now,
    cut = false;
  dirtySeek = false;
  // Dead time is left out as a broadcast leaves it out: the picture dips for a moment and play goes on just before the ball is struck.
  if (playing) {
    const t = M.next(now, step);
    cut = t - now > step + 1e-3;
    now = t;
    if (cut) {
      cutAt = stamp;
      snap = true;
      before = now;
      step = 0;
    }
    if (now >= M.total) {
      now = M.total;
      playing = false;
      icon();
    }
  }
  {
    const soon =
        playing && !still.matches ? M.cuts.find((c) => now > c.from - 0.16 * speed && now <= c.from) : undefined,
      v = still.matches ? 0 : Math.max(soon ? 1 - (soon.from - now) / (0.16 * speed) : 0, 1 - (stamp - cutAt) / 240),
      o = v <= 0 ? "0" : Math.min(1, v).toFixed(2);
    if (veil.style.opacity !== o) veil.style.opacity = o;
  }
  const m = M.at(now),
    s = m.scene;
  if (mode === "2d") board.draw(m, now, step, layers, focus.name());
  else {
    // at two or three times the pace every stride is still worked out in small steps, so nothing jumps
    const parts = snap || now < before ? 1 : Math.max(1, Math.ceil(step / 0.024));
    for (let k = 1; k < parts; k++) {
      const t = before + (step * k) / parts;
      P.update(M.at(t), step / parts, t, false, false);
    }
    if (parts > 1) M.at(now);
    P.update(m, step / parts, now, snap);
    P.ground(G.spots, m.ballSeen ? m.ball : null);
  }

  G.ball.position.set(m.ball.x, m.ball.y, m.ball.z);
  G.ball.quaternion.set(m.turn[0]!, m.turn[1]!, m.turn[2]!, m.turn[3]!);
  G.ball.visible = m.ballSeen;
  G.trail.mesh.visible = layers.trail && m.ballSeen && view !== "bodycam";
  const fresh = M.jumps.findLast((t) => t <= now) ?? 0; // a new ball leaves no line back to the old one
  if (G.trail.mesh.visible) {
    let nx = 0,
      nz = 1;
    const path = Array.from({ length: G.trail.n }, (_, i) => {
        return i ? M.ballOnly(Math.max(fresh, now - i * 0.032)) : m.ball;
      }),
      arr = G.trail.pos.array as Float32Array;
    for (let i = 0; i < G.trail.n; i++) {
      const p = path[i]!,
        a = path[Math.max(0, i - 1)]!,
        b = path[Math.min(G.trail.n - 1, i + 1)]!,
        dx = a.x - b.x,
        dz = a.z - b.z,
        l = Math.hypot(dx, dz);
      if (l > 0.02) {
        nx = -dz / l;
        nz = dx / l;
      }
      const wd = 0.13 * (1 - i / G.trail.n),
        y = Math.max(0.018, p.y - 0.11);
      arr.set([p.x + nx * wd, y, p.z + nz * wd, p.x - nx * wd, y, p.z - nz * wd], i * 6);
    }
    G.trail.pos.needsUpdate = true;
  }

  const worn = view === "bodycam" && mode === "3d";
  if (worn) {
    // After a jump in the match, or when the camera moves to another man, the picture is cut, never swept.
    const i = wearing(m),
      him = m.men[i]!;
    if (i !== worn0) {
      worn0 = i;
      body.cut();
    }
    G.camera.aspect = w / h;
    if (G.camera.view?.enabled) G.camera.clearViewOffset();
    if (hold) {
      hold = false;
      body.place(P.chest(i, now), m.ball, m.holder === i, 1 / 60, false);
    } else if (settle > EASE - 2 || playing || snap)
      body.place(P.chest(i, now), m.ball, m.holder === i, playing ? dt : 0, snap || (!playing && step === 0));
    fog.near = 70;
    fog.far = 235;
    P.watch(G.camera);
    put("wornspeed", String(Math.round(Math.hypot(him.vx, him.vz) * 3.6)));
  } else {
    const pose = cameraFor(m);
    calm = view === "broadcast" ? 0.75 : 0.95;
    rig.to(pose, calm / speed, dt, cut || (snap && !document.body.classList.contains("ready")) || still.matches);
    const c = eye ?? rig.x;
    G.camera.position.set(c[0]!, c[1]!, c[2]!);
    G.camera.fov = c[6]!;
    const reach = Math.hypot(c[0]! - c[3]!, c[1]! - c[4]!, c[2]! - c[5]!);
    fog.near = reach + 40;
    fog.far = reach + 190;
    G.camera.lookAt(c[3]!, c[4]!, c[5]!);
    G.camera.updateProjectionMatrix();
    G.camera.updateMatrixWorld();
    P.watch(G.camera);
  }

  const held = s.foul && now > s.shot - 0.6 && now <= s.end ? s.foul.offender : m.holder,
    named = now <= s.end ? s.cast.find((x) => x.i === held) : undefined,
    man = held >= 0 ? m.men[held]! : null,
    known = !!named;
  G.ring.visible = !!man && !worn;
  if (man) {
    ringRig.to([man.x, man.z], 0.12 / speed, dt, snap || Math.hypot(ringRig.x[0]! - man.x, ringRig.x[1]! - man.z) > 12);
    G.ring.position.x = ringRig.x[0]!;
    G.ring.position.z = ringRig.x[1]!;
  }
  if (known && man) {
    pt.set(man.x, 2.25, man.z).project(G.camera);
    tag.style.transform = `translate3d(${(((pt.x + 1) / 2) * w).toFixed(1)}px,${(((1 - pt.y) / 2) * h).toFixed(1)}px,0)`;
    const what =
        named && !s.foul && !s.goal && named.i === s.star && now > s.shot - 1.2 && now < s.arrives + 0.6
          ? nameKind(s.ev)
          : "",
      n = named!.name + (what ? `, ${what[0]!.toLowerCase()}${what.slice(1)}` : "");
    if (tagText.textContent !== n) tagText.textContent = n;
  }
  tag.style.opacity = known && mode === "3d" && !worn ? "1" : "0";

  // goals: net, crowd, boards, score
  for (let k = 0; k < 2; k++) {
    (G.nets[k]!.push.value as THREE.Vector3).set(0, 0, 0);
  }
  const since = now - s.shot,
    landed = now - s.arrives,
    net = M.netAt(now);
  if (net) {
    const N = G.nets[net.goal]!,
      out = net.goal ? 1 : -1,
      x = -out * net.z;
    (N.hit.value as THREE.Vector3).set(x, net.y, net.x * out - 52.5);
    (N.push.value as THREE.Vector3).set(
      net.panel === "side" ? Math.sign(x) * net.now : 0,
      net.panel === "roof" ? net.now : 0,
      net.panel === "back" ? net.now : 0,
    );
  }
  /* The stands live with the match: they lean in before a chance, jump for a goal, sink when it is missed. */
  const cheer: [number, number] = [0, 0],
    groan: [number, number] = [0, 0],
    quiet = !!s.foul || (!!s.offside && !s.goal) || s.ev.type === "var",
    tension = !quiet && landed < 0 ? sm(s.shot - 3.5, s.shot - 0.5, now) : 0,
    review = M.checks.findIndex((c) => now >= c.from && now < c.until + 3),
    c0 = review >= 0 ? M.checks[review]! : null,
    over = !!c0 && now >= c0.until;
  if (!s.goal && !quiet && landed > 0) groan[s.side] = 0.6 * sm(0, 0.3, landed) * (1 - sm(1.6, 2.8, landed));
  if (s.goal && landed > 0 && now <= s.end + 0.6) {
    const ends = c0 && c0.about === "goal" ? c0.from + 0.8 : s.end + 0.4;
    cheer[s.side] = groan[1 - s.side] = sm(0, 0.35, landed) * (1 - sm(ends - 1, ends, now));
  }
  if (c0 && over) {
    const good = c0.decision.endsWith("given"),
      side = c0.about === "red card" ? 1 - c0.side : c0.side,
      k = sm(0, 0.3, now - c0.until) * (1 - sm(1.8, 2.8, now - c0.until));
    cheer[good ? side : 1 - side] = k;
    groan[good ? 1 - side : side] = k;
  }
  const calls = s.goal
    ? landed > 0.05
    : s.foul
      ? since > (s.foul.card ? 1.1 : 99)
      : s.offside
        ? now > s.offside.flag + 0.2
        : false;
  if (calls && now <= s.end && cheered !== m.index && playing && !over) {
    cheered = m.index;
    callGoal(m.index);
    if (s.stands && s.check < 0) {
      G.boards(
        [s.ev.player.toUpperCase(), `GOAL ${D[s.side ? "away" : "home"].name.toUpperCase()}`],
        pair[s.side],
        "#0a0b0d",
      );
      boardFor = m.index;
    }
  }
  const swapped = playing
    ? M.swaps.findIndex(
        (q) =>
          q.seen && now >= q.from + 0.9 + M.swaps.filter((r) => r.from === q.from).indexOf(q) * 2 && now < q.at + 1,
      )
    : -1;
  const latest = M.swaps.findLastIndex(
    (q) => q.seen && now >= q.from + 0.9 + M.swaps.filter((r) => r.from === q.from).indexOf(q) * 2 && now < q.at + 1,
  );
  if (swapped >= 0 && latest !== toldSwap) {
    toldSwap = latest;
    const q = M.swaps[latest]!;
    say(
      "swap",
      `${q.on} comes on`,
      `For ${q.off}, ${D[q.side ? "away" : "home"].name}${q.reason === "injury" ? ", injured" : ""}`,
    );
  } else if (latest < 0) toldSwap = -1;
  const kicked = playing ? M.kicks.findIndex((q) => now >= Math.max(0, q.at - 2.6) && now < q.at + 1.4) : -1;
  if (kicked >= 0 && kicked !== toldKick) {
    const q = M.kicks[kicked]!,
      score = M.at(q.at).score;
    say(
      "swap",
      q.minute ? "Second half" : "Kick-off",
      `${D[q.side ? "away" : "home"].name} ${q.minute ? `start, ${score[0]}-${score[1]}` : "start"}`,
    );
  }
  toldKick = kicked;
  if (review !== looking || (c0 && over !== decided)) {
    looking = review;
    decided = over;
    $("#check").hidden = !c0;
    if (c0) {
      // the same picture on the page and on the screen beside the pitch
      const shirt = (i: number) => (i % 11 ? kits[i < 11 ? 0 : 1].shirt : KEEPERS[i < 11 ? 0 : 1]),
        draw = (c: CanvasRenderingContext2D, w: number, h: number) => freeze(c, w, h, M, c0, shirt);
      if (!over) {
        draw($<HTMLCanvasElement>("#ckpic").getContext("2d")!, 640, 384);
        P.screen(draw);
        $("#ckpic").setAttribute("aria-label", `The moment from above: ${asks(c0).toLowerCase()}, ${c0.player}`);
      }
      put("ckwhat", asks(c0));
      put(
        "cksay",
        over
          ? (VERDICT[c0.decision] ?? c0.decision)
          : c0.screen
            ? "The referee looks at it himself"
            : "The referee waits for the answer",
      );
      $("#check").dataset.over = String(over);
      if (over) {
        if (playing) callCheck(c0);
        G.boards(
          [
            (VERDICT[c0.decision] ?? c0.decision).toUpperCase(),
            c0.reason ? c0.reason.toUpperCase() : c0.player.toUpperCase(),
          ],
          "#f3f5f6",
          "#0a0b0d",
        );
      } else G.boards(["VAR CHECK", asks(c0).toUpperCase()], "#f3f5f6", "#0a0b0d");
      boardFor = m.index;
    } else P.screen(null);
  }
  if (boardFor >= 0 && !c0 && now > s.end) {
    boardFor = -1;
    cheered = -1;
    idle();
  }
  G.shape.mesh.visible = layers.shape && view !== "bodycam";
  if (G.shape.mesh.visible) G.shape.draw(M.rows(now), m.men, m.gone, TWO, view === "tactical" ? 0.2 : 0.07);
  G.markOn.value += ((view === "tactical" ? 1 : 0) - (G.markOn.value as number)) * (1 - Math.exp(-6 * dt));
  G.marks.visible = (G.markOn.value as number) > 0.01;
  if (G.marks.visible) {
    dummy.scale.setScalar(3);
    for (let j = 0; j < 22; j++) {
      dummy.position.set(m.men[j]!.x, 0.04, m.men[j]!.z);
      dummy.updateMatrix();
      G.marks.setMatrixAt(j, dummy.matrix);
    }
    G.marks.instanceMatrix.needsUpdate = true;
  }
  if (!still.matches) G.slide.value = ((stamp / 1000) * 0.014) % 1;
  G.heatOn.value += ((mapped ? 1 : 0) - (G.heatOn.value as number)) * (1 - Math.exp(-7 * dt));

  // The panel follows whoever really has the ball; it stays with a man long enough to be read, and with the man of the moment while a chance is played out.
  const moment = now >= s.shot - 0.6 && now <= s.end,
    holds = moment
      ? `${s.ev.side}:${s.ev.player}`
      : m.holder >= 0
        ? `${m.holder < 11 ? "home" : "away"}:${M.nameAt(m.holder, now)}`
        : onBall
          ? ""
          : firstUp(m.minute);
  if (holds && holds !== onBall && (snap || moment || Math.abs(now - ballSince) > 2.4 * speed)) {
    onBall = holds;
    ballSince = now;
    const cut = holds.indexOf(":");
    focus.playing(holds.slice(0, cut) as "home" | "away", holds.slice(cut + 1));
  }
  const ended = m.minute >= 89.99;
  // The chances jump when the goal is counted, not when the minute happens to tick over.
  const g = m.minute,
    near =
      s.stands && now <= s.end && Math.abs(g - s.ev.t) < 1
        ? landed > 0.05
          ? Math.max(g, Math.ceil(s.ev.t))
          : Math.min(g, Math.floor(s.ev.t))
        : g;
  const i = Math.min(wp.length - 1, Math.max(0, Math.floor(near))),
    n = Math.min(wp.length - 1, i + 1),
    f = near - i,
    A = wp[i]!,
    B = wp[n]!,
    late = (k: "home" | "draw" | "away") => A[k] + (B[k] - A[k]) * f;
  (["home", "draw", "away"] as const).forEach((k, j) => {
    const v = (shown[j] = snap || still.matches ? late(k) : late(k) + (shown[j]! - late(k)) * Math.exp(-7 * dt)),
      text = pcShort(ended ? (Math.sign(m.score[0] - m.score[1]) === 1 - j ? 1 : 0) : v);
    if (oddText[j] !== text) {
      oddText[j] = text;
      oddNow[j]!.textContent = text;
      oddBar[j]!.style.flexGrow = v.toFixed(4);
    }
  });
  put("odds", m.minute >= 89.99 ? "Full time" : "Chances from this minute");
  put("min", m.minute >= 89.99 ? "FT" : m.minute <= 0 ? "0'" : `${Math.min(90, Math.floor(m.minute) + 1)}'`);
  put("sh", String(m.score[0]));
  put("sa", String(m.score[1]));
  // Statistics follow the match: a shot counts when it is struck, never when the minute happens to tick over.
  const done = since >= 0 || s.start > now ? M.scenes.filter((x) => x.shot <= now).length : m.index,
    past = M.scenes[done - 1],
    truth =
      m.minute >= 89.99
        ? 90
        : Math.max(past ? past.ev.t + 0.001 : 0, Math.min(m.minute, (M.scenes[done]?.ev.t ?? 90.01) - 0.001)),
    fresh2 = done !== counted;
  if (fresh2 || stamp - tallied > 250 || snap) {
    if (fresh2) paintShots(past ? past.ev.t : -1);
    if (truth !== toldAt || fresh2) {
      count(truth);
      toldAt = truth;
    }
    counted = done;
    tallied = stamp;
  }
  focus.tick(truth, stamp, snap || fresh2);
  needle.style.transform = `translate3d(${((m.minute / 90) * trackW).toFixed(1)}px,0,0)`;
  if (document.activeElement !== seek) seek.value = String(m.minute);

  G.near.visible = G.camera.position.z < 36;
  if (mode === "3d") {
    G.stands.update({
      time: stamp / 1000,
      ball: m.ball,
      camera: G.camera,
      cheer,
      groan,
      tension,
      still: still.matches,
    });
    if (worn) body.draw();
    else G.renderer.render(G.scene, G.camera);
  }
  rest();
  if (playing) {
    const k = log.n++ % 3600;
    log.gap[k] = gap;
    log.cpu[k] = performance.now() - t0;
    slow = gap > 21 ? slow + 1 : Math.max(0, slow - 0.5);
    calmRun = gap < 19 ? calmRun + 1 : 0;
    if (slow > 45 && dpr > 1) {
      dpr = Math.max(1, dpr - 0.25);
      slow = 0;
      calmRun = 0;
      patienceUp = Math.min(7200, patienceUp * 1.6);
      resize();
    } else if (calmRun > patienceUp && dpr < SHARP) {
      dpr = Math.min(SHARP, dpr + 0.25);
      calmRun = 0;
      resize();
    }
  }
  settle = playing ? EASE : settle - 1;
  if (mode !== "analysis" && (playing || settle > 0)) raf ||= requestAnimationFrame(frame);
  else if (!raf) last = 0; // something in this frame may already have asked for the next one
};
/** three starts a loop of its own with every first render and never ends it. This page asks for each frame itself, so a still page must cost nothing. */
const rest = () => (G.renderer as unknown as { _animation?: { stop?: () => void } })._animation?.stop?.();
let settle = EASE;
const kick = () => {
  settle = EASE;
  if (!raf && mode !== "analysis") raf = requestAnimationFrame(frame);
};

const icon = () => {
  $("#icon").setAttribute("d", playing ? "M6 4h4v16H6zM14 4h4v16h-4z" : "M6 3l15 9-15 9z");
  $("#play").setAttribute("aria-label", playing ? "Pause" : now >= M.total - 0.05 ? "Play again" : "Play");
};
$("#play").addEventListener("click", () => {
  playing = !playing;
  if (playing && now >= M.total - 0.05) {
    now = 0;
    dirtySeek = true;
    cheered = -1;
  }
  icon();
  kick();
});
seek.addEventListener("input", () => {
  now = M.timeAt(Number(seek.value));
  dirtySeek = true;
  cheered = -1;
  kick();
});
seek.addEventListener("change", () => seek.blur());
const press = (attr: string) =>
  document.querySelectorAll<HTMLButtonElement>(`[data-${attr}]`).forEach((b) =>
    b.addEventListener("click", () => {
      if (attr === "view") {
        const was = view;
        view = b.dataset.view as View;
        if (view === "tactical" && !shaped) {
          shaped = true;
          layers.shape = true;
          document.querySelector('[data-layer="shape"]')!.setAttribute("aria-pressed", "true");
        }
        /* from above, the formation is what there is to see */ $("#worn").hidden = view !== "bodycam";
        document.body.classList.toggle("wearing", view === "bodycam");
        if (view === "bodycam") {
          if (!wearer)
            wear(
              focus.name()
                ? `${D.players.home.some((p: any) => p.player === focus.name()) ? "home" : "away"}:${focus.name()}`
                : "",
            );
          body.cut();
          worn0 = -1;
          if (!cleared && innerWidth > 900 && !document.body.classList.contains("bare")) {
            cleared = true;
            bare();
          }
        } else if (was === "bodycam") {
          if (cleared && document.body.classList.contains("bare")) bare();
          cleared = false;
          body.leave();
          G.camera.near = 1;
          resize();
          dirtySeek = true;
        }
        document.querySelectorAll("[data-view]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      } else if (b.dataset.layer === "heat") focus.setTab(focus.tab() === "heat" ? "forecast" : "heat");
      else {
        const k = b.dataset.layer as keyof typeof layers;
        layers[k] = !layers[k];
        b.setAttribute("aria-pressed", String(layers[k]));
        counted = -1;
      }
      kick();
    }),
  );
$("#wearer").innerHTML =
  `<option value="">Whoever has the ball</option>${$("#subject").innerHTML.replace(/<option value="play">.*?<\/option>/, "")}`;
$<HTMLSelectElement>("#wearer").addEventListener("change", (e) => {
  wear((e.target as HTMLSelectElement).value);
  kick();
});
press("view");
press("layer");
$("#end").addEventListener("click", () => {
  now = M.total;
  playing = false;
  dirtySeek = true;
  cheered = -1;
  icon();
  kick();
});
const setPace = (to: number) => {
  speed = to;
  document
    .querySelectorAll<HTMLElement>("[data-pace]")
    .forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.pace) === to)));
};
document.querySelectorAll<HTMLButtonElement>("[data-pace]").forEach((b) =>
  b.addEventListener("click", () => {
    setPace(Number(b.dataset.pace));
    if (!playing) $("#play").click();
  }),
);
setPace(speed);
const bare = () => {
  const on = document.body.classList.toggle("bare");
  $("#bare").setAttribute("aria-pressed", String(!on));
  resize();
  kick();
};
$("#bare").addEventListener("click", bare);
const page = $("#analysis");
let written = false;
/** Compiles the whole 3D scene before its first picture is seen, so nothing hitches later. Only once, and only when 3D is asked for. */
let warm: Promise<void> | null = null,
  hot = false,
  want: Mode = "3d";
const warmUp = () =>
  (warm ??= (async () => {
    G.ring.visible = true;
    G.shotMeshes.forEach((m) => {
      m.count = 1;
    });
    await G.renderer.compileAsync(G.scene, G.camera);
    rest();
    G.shotMeshes.forEach((m) => {
      m.count = 0;
    });
    hot = true;
  })());
const setMode = async (to: Mode) => {
  want = to;
  if (to === "3d" && !hot) {
    await warmUp();
    if (want !== to) return;
  }
  mode = to;
  document.body.dataset.mode = to;
  document
    .querySelectorAll("[data-mode]")
    .forEach((b) => b.setAttribute("aria-pressed", String((b as HTMLElement).dataset.mode === to)));
  page.hidden = to !== "analysis";
  if (to === "analysis") {
    if (!written) {
      page.innerHTML = analysisHtml(D, L);
      wireAnalysis(page, D, L);
      written = true;
    }
    page.scrollTop = 0;
  } else {
    dirtySeek = true;
    last = 0;
    resize();
    kick();
  }
};
document
  .querySelectorAll<HTMLButtonElement>("button[data-mode]")
  .forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode as Mode)));
$("#flat").addEventListener("pointerdown", (e) => {
  const m = M.at(now),
    i = board.pick(
      (e as PointerEvent).clientX,
      (e as PointerEvent).clientY - $("#flat").getBoundingClientRect().top,
      m,
    );
  if (i < 0) return;
  const t = i < 11 ? 0 : 1,
    n = m.scene.cast.find((c) => c.i === i)?.name ?? M.nameAt(i, now);
  focus.choose(`${t ? "away" : "home"}:${n}`);
  kick();
});
tooltips();
window.addEventListener("keydown", (e) => {
  if (e.code === "Space" && !(e.target instanceof HTMLButtonElement)) {
    e.preventDefault();
    $("#play").click();
  } else if (
    e.code === "KeyH" &&
    !e.metaKey &&
    !e.ctrlKey &&
    innerWidth > 900 &&
    !(e.target instanceof HTMLSelectElement)
  )
    bare();
  else if (/^Digit[123]$/.test(e.code) && !e.metaKey && !e.ctrlKey && !(e.target instanceof HTMLSelectElement))
    setPace(Number(e.code.slice(5)));
});
document.addEventListener("visibilitychange", () => {
  last = 0;
  if (!document.hidden) kick();
});
if (view !== "broadcast") document.querySelector<HTMLButtonElement>(`[data-view="${view}"]`)!.click();
const inMatch = (k: string | null) => {
  const i = k?.indexOf(":") ?? -1;
  return i > 0 && (D.players[k!.slice(0, i)] as any[] | undefined)?.some((x) => x.player === k!.slice(i + 1));
}; // a link may name someone who is not in this match
if (inMatch(q.get("cam"))) wear(q.get("cam")!);
if (inMatch(q.get("who"))) focus.choose(q.get("who")!);
if (q.has("heat")) focus.setTab("heat");
if (q.get("heat") === "shot") focus.act("shot");
if (q.has("shape")) document.querySelector<HTMLButtonElement>('[data-layer="shape"]')!.click();
if (q.has("shots")) document.querySelector<HTMLButtonElement>('[data-layer="shots"]')!.click();
icon();
ready = true;
await setMode((q.get("mode") as Mode | null) ?? "3d");
requestAnimationFrame(() =>
  requestAnimationFrame(() => {
    document.body.classList.add("ready");
    rest();
  }),
);
(globalThis as any).__frame = {
  G,
  P,
  /** Walks up to a moment with the bodycam on place `i`, so blur and sway are those of real play. */ wearAt: (
    i: number,
    t: number,
  ) => {
    playing = false;
    wear(`${i < 11 ? "home" : "away"}:${M.nameAt(i, t)}`);
    for (let u = Math.max(0, t - 1.2), first = true; u < t; u += 1 / 60, first = false) {
      const m = M.at(u);
      P.update(m, 1 / 60, u, first);
      body.place(P.chest(i, u), m.ball, m.holder === i, 1 / 60, first);
    }
    worn0 = i;
    now = t;
    hold = true;
    kick();
  },
  run: (from: number, to: number) => {
    playing = false;
    for (let t = from, first = true; t < to; t += 1 / 60, first = false) P.update(M.at(t), 1 / 60, t, first);
    now = to;
    kick();
  },
  close: (v: number[] | null) => {
    eye = v;
    kick();
  },
  stats: () => {
    const n = Math.min(log.n, 3600),
      g = Array.from(log.gap.slice(0, n)).sort((x, y) => x - y),
      c = Array.from(log.cpu.slice(0, n)).sort((x, y) => x - y),
      at = (v: number[], p: number) => +(v[Math.min(v.length - 1, Math.floor(v.length * p))] ?? 0).toFixed(2);
    return {
      frames: n,
      median: at(g, 0.5),
      p95: at(g, 0.95),
      p99: at(g, 0.99),
      worst: at(g, 1),
      over20: g.filter((x) => x > 20).length,
      cpu50: at(c, 0.5),
      cpu99: at(c, 0.99),
      dpr,
      size: [w, h],
      webgpu: !!(G.renderer.backend as any).isWebGPUBackend,
      triangles: (G.renderer.info.render as any).triangles,
      draws: (G.renderer.info.render as any).drawCalls,
    };
  },
  reset: () => {
    log.n = 0;
  },
  men: P.men,
  now: () => now,
  at: (t: number) => {
    now = t;
    dirtySeek = true;
    kick();
  },
  go: (m: number) => {
    now = M.timeAt(m);
    dirtySeek = true;
    kick();
  },
  M,
};
