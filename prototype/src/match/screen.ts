/**
 * The match screen: one sampled match in 3D, on a drawn board, and as an analysis, all on one clock.
 *
 * The parts come from docs/design/night (ground, players, staging, board, side panel, analysis) and are imported as
 * they are. That folder's own page, frame.ts, runs on load and never ends, so its wiring is repeated here with a
 * beginning and an end: any fixture, another sample, no GPU, and leaving the page.
 */
import * as THREE from "three/webgpu";
import { analysisHtml, wireAnalysis } from "../../../docs/design/night/analysis.ts";
import { createBodycam, type Bodycam } from "../../../docs/design/night/bodycam.ts";
import { freeze } from "../../../docs/design/night/crew.ts";
import { createFlat } from "../../../docs/design/night/flat.ts";
import { createFocus, focusHtml, versus } from "../../../docs/design/night/focus.ts";
import { picture } from "../../../docs/design/night/heat.ts";
import { INK, mark, split } from "../../../docs/design/night/ink.ts";
import { nameKind } from "../../../docs/design/night/kinds.ts";
import { createLive } from "../../../docs/design/night/live.ts";
import { type Check, type Ev, type Moment } from "../../../docs/design/night/match.ts";
import { createPlayers, KEEPERS, type Physique } from "../../../docs/design/night/players.ts";
import { createGround, type Ground } from "../../../docs/design/night/scene.ts";
import { esc, marks, pc, pcShort, initials } from "../../../docs/design/night/text.ts";
import type { Screen } from "../../match-data.ts";
import { disposeTree } from "../gpu/stage.ts";
import { loaded, reduced, whenReduced } from "../lib/dom.ts";
import { clearFiles, figureFiles, groundFiles } from "./assets.ts";
import { bar, press } from "./bar.ts";
import { course, ENDS, note, PAUSED, playButton, PLAYING, shapeAt, SIDES, STATS, told as line } from "./parts.ts";
import { play } from "./play.ts";
import { playedOf } from "./played.ts";
import { sharpness } from "../gpu/sharp.ts";

export type Mode = "3d" | "2d" | "analysis";
type View = "broadcast" | "tactical" | "player" | "bodycam";
export type Memory = {
  mode: Mode;
  view: View;
  /** Whether the formation lines are on; undefined until the reader, or his first look from above, decides. */ shape?: boolean;
  /** Whether it was running when it was left. */ play: boolean;
  pace: number;
  bare: boolean;
  /** Opened as a report: it starts at the final whistle. */ whole: boolean;
  /** Whom the reader gave the bodycam: a name, or "" for whoever has the ball. */ worn?: string;
};
export type Room = {
  /** Holds the 3D canvas and outlives a match: the next one is played on the same grass. */ host: HTMLElement;
  ground: Ground | null;
  /** False once 3D has failed; the board carries the match. */ gpu: boolean;
};

/** Frees what a list of materials and their node textures hold. */
const free = (root: THREE.Object3D) => {
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    for (const mat of Array.isArray(m) ? m : m ? [m] : [])
      for (const v of Object.values(mat))
        (
          v as {
            traverse?: (f: (n: { isTextureNode?: boolean; value?: { dispose?: () => void } }) => void) => void;
            isNode?: boolean;
          }
        )?.isNode &&
          (
            v as { traverse: (f: (n: { isTextureNode?: boolean; value?: { dispose?: () => void } }) => void) => void }
          ).traverse((n) => {
            if (n.isTextureNode) n.value?.dispose?.();
          });
  });
  disposeTree(root);
};
/** three starts a loop of its own when it is made and with every render; this page has one clock, so that one is stopped. */
const quietThree = (G: Ground) =>
  (G.renderer as unknown as { _animation?: { stop?: () => void } })._animation?.stop?.();
export const closeGround = (r: Room) => {
  const G = r.ground;
  r.ground = null;
  clearFiles();
  if (!G) return;
  free(G.scene);
  G.scene.environment?.dispose();
  G.renderer.dispose();
  G.renderer.domElement.remove();
};

export function openMatch(
  main: HTMLElement,
  D: Screen,
  room: Room,
  was: Memory,
  says: {
    note: string;
    /** In Live: how far these chances were from the base before kick-off. */ against?: string;
    /** Links and buttons beside the score, as markup. */ way: string;
    /** The club the reader follows through a season. */ club?: string | null;
  },
  on: { ready: () => void },
) {
  const $ = <T extends Element = HTMLElement>(s: string) => main.querySelector(s) as unknown as T,
    all = (s: string) => main.querySelectorAll<HTMLButtonElement>(s),
    still = reduced;
  const events = D.tl.events as Ev[];
  const M = play(playedOf(D, D.players.home!, D.players.away!), D.patience),
    wp = D.tl.win_probability,
    kits = D.kits as any,
    shades = (k: any) => [k.shirt, k.second, k.sleeve, k.socks, k.shorts].filter(Boolean) as string[],
    pair = marks(shades(kits[0]), shades(kits[1]));
  let L = createLive(D, M); // the touches, shots and cards up to a minute, and what is still to come
  // a rating scale this page cannot read must not reach the reader as a wrong number: then there is no live rating
  if (D.scale && Number.isNaN(L.player(45, "home", D.eleven[0][1]!.player).rating)) {
    console.warn("The rating scale has another shape than the page expects.");
    D = { ...D, scale: null };
    L = createLive(D, M);
  }

  /* ---------- interface ---------- */
  main.innerHTML = `<canvas id="flat" aria-hidden="true"></canvas><div id="veil" aria-hidden="true" data-jal-layer></div><div id="tag" aria-hidden="true" data-jal-layer><span></span></div><div id="hud" data-jal-layer data-motion-moment>
${bar(D, says.way)}
<section class="panel left"><div><h1 id="odds">Chances from this minute</h1>${split(wp[0]!, { home: D.home.short, draw: "Draw", away: D.away.short })}${says.against ? `<p class="fine">${esc(says.against)}</p>` : ""}</div>
 ${versus(
   D,
   "So far",
   STATS.map(({ label }) => [label, 0, 0, String]),
   "n",
 )}<div class="shape"><h2>Formation</h2><p><b id="fh"></b><span id="fw"></span><b id="fa"></b></p></div><div class="shape star" id="star" hidden><h2 id="starwhat">Best so far</h2><p><i class="mark" id="starside"></i><b id="starwho"></b><b class="rate" id="starnum"></b></p></div><div class="told"><h2>Goals and cards</h2><ol id="told"></ol></div></section>
${focusHtml(D)}
<div class="goal" id="goal" role="status"><b></b><span></span></div>
<div class="panel worn" id="worn" hidden><label for="wearer">Camera on</label><div class="pick"><select id="wearer"></select></div><p><b id="wornspeed">0</b> km/h</p><p class="fine" id="wornsay" role="status"></p></div>
<aside class="check" id="check" aria-live="polite" hidden><header><b>VAR check</b><span id="ckwhat"></span></header><canvas id="ckpic" width="640" height="384" role="img"></canvas><p id="cksay"></p></aside>
<section class="panel time" aria-label="Match timeline and controls">${playButton}
 <div class="track">${course(D)}<input id="seek" type="range" min="0" max="90" step="0.05" value="0" aria-label="Match minute"><div class="needle" data-jal-layer id="needle"></div></div>
 <div class="tools"><div class="seg pace" role="group" aria-label="Speed">${press("pace", [
   ["1", "1x"],
   ["2", "2x"],
   ["3", "3x"],
 ])}</div><div class="seg"><button type="button" id="next">Next chance</button><button type="button" id="end">Full time</button></div><div class="seg views" role="group" aria-label="Camera">${press(
   "view",
   [
     ["broadcast", "Broadcast"],
     ["tactical", "Tactical"],
     ["player", "Player"],
     ["bodycam", "Bodycam"],
   ],
 )}</div>
 <div class="seg layers" role="group" aria-label="Layers">${press("layer", [
   ["heat", "Heatmap"],
   ["shots", "Shots"],
   ["trail", "Ball path", true],
   ["shape", "Shape"],
 ])}</div><div class="seg" id="barebox"><button type="button" id="bare" aria-pressed="true" title="Show or hide the panels (H)">Panels</button></div></div>
 ${note(says.note)}</section>
<div id="analysis" tabindex="-1" hidden></div></div>`;
  const byId = (id: string) => $(`#${id}`),
    memo = new Map<string, string>(),
    put = (id: string, v: string) => {
      if (memo.get(id) !== v) {
        memo.set(id, v);
        byId(id).textContent = v;
      }
    };

  /* ---------- state ---------- */
  let W: {
      G: Ground;
      P: Awaited<ReturnType<typeof createPlayers>>;
      /** Takes the players, the officials and their things off the grass. */ clear: () => void;
    } | null = null,
    alive = true;
  let mode: Mode = was.mode,
    view: View = was.view,
    layers = { shots: false, trail: true, shape: was.shape ?? false },
    mapped = false,
    playing = false,
    now = was.whole ? M.total : M.timeAt(0),
    speed = was.pace,
    dirtySeek = true,
    w = 0,
    h = 0,
    /** Who the panel shows while nobody is chosen, and since when. */ onBall = "",
    ballSince = -9,
    cheered = -1,
    boardFor = -1,
    /** Which review is on the screens, and whether its decision is out. */ looking = -1,
    decided = false,
    /** Which kick-off is being announced. */ kicked = -1,
    /** The change of players that was called last. */ changed = -1,
    /** The camera stands at the touchline, too close for a map on the grass. */ beside = false;
  const sharp = sharpness(Math.min(devicePixelRatio || 1, 2), () => resize());
  let ready = false;
  const box = (e: string) => $(e).getBoundingClientRect();
  const resize = () => {
    w = room.host.clientWidth;
    h = room.host.clientHeight;
    if (!w || !h) return;
    const wide = innerWidth > 900,
      over = box(".bar").bottom;
    byId("hud").style.setProperty("--over", `${$(".bar").offsetHeight}px`);
    if (W) {
      const { G } = W,
        floor = wide ? box(".time").top : h;
      G.renderer.setPixelRatio(sharp.dpr);
      G.renderer.setSize(w, h, false);
      G.camera.aspect = w / h;
      G.camera.setViewOffset(w, h, 0, mode === "analysis" ? 0 : (h - over - floor) / 2, w, h);
    } // the middle of the picture is the middle of what the panels leave open
    let b = { x: 0, y: 0, w, h };
    const pad = 18; // The board takes the room the panels leave free.
    if (wide && mode !== "analysis") {
      const open = document.body.classList.contains("bare"),
        l = open ? 0 : box(".left").right,
        r = open ? w : box(".right").left,
        d = box(".time").top;
      b = { x: l + pad, y: over + pad, w: r - l - pad * 2, h: d - over - pad * 2 };
    } else if (!wide) {
      const top = $(".bar").offsetTop + $(".bar").offsetHeight + 56;
      b = { x: 8, y: top, w: w - 16, h: h - top };
    }
    if (b.w > 40 && b.h > 40) board.layout(w, h, b, Math.min(devicePixelRatio || 1, 2)); // no room yet: the styles are still on their way, and this runs again when they are there
  };
  const board = createFlat($<HTMLCanvasElement>("#flat"), M, kits, KEEPERS, [INK.home, INK.away], (name) =>
    String(D.bodies[name]?.number ?? ""),
  );
  /** One map at a time, the same one on the grass, on the board and in the side panel. */
  let heat: Uint8Array | null = null;
  const lay = () => {
    const pic = heat ? picture(heat) : null;
    if (heat) W?.G.setHeat(heat);
    board.setHeat(pic);
    return pic;
  };
  const focus = createFocus(D, L, still.matches, (rg) => {
    mapped = !!rg;
    heat = rg;
    const pic = lay();
    if (ready) kick();
    return pic;
  });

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
  const cameraFor = (m: Moment): number[] => {
    beside = false;
    const s = m.scene,
      dir = s.side ? -1 : 1,
      narrow = w / h < 1 ? 1.75 : 1,
      b = { x: Math.max(-46, Math.min(46, m.ball.x)), z: Math.max(-30, Math.min(30, m.ball.z)) }; // the ball may roll off behind a goal; the camera stays with the pitch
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
      beside = true;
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
    if (swap && !rev) {
      beside = true;
      return [9.5, 2.7, -20.5 + 3 * (narrow - 1), 1.2, 1.35, -35.2, 38 * (narrow > 1 ? 1.2 : 1)];
    } // the board, and the men who come on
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

  /* ---------- a camera on one man's chest ---------- */
  let body: Bodycam | null = null,
    /** Made for a reader who asked for less movement. */ steady = false,
    /** "home:Name", or "" for whoever has the ball. */ wearer = "",
    worn0 = -1,
    wornSince = -9,
    wearing = false,
    /** The side panels make room for the bodycam and come back after it. */ tidy = false,
    /** The other cameras then start where they belong, not where they were left. */ cutRig = false;
  const picker = $<HTMLSelectElement>("#wearer");
  picker.innerHTML = `<option value="">Whoever has the ball</option>${$("#subject").innerHTML.replace(/<option value="play">.*?<\/option>/, "")}`;
  const wear = (to: string) => {
    wearer = to;
    picker.value = to;
    body?.cut();
    wornSince = -9;
  };
  const squad = (side: (typeof SIDES)[number]) => (D.players[side] ?? []) as { player: string; score?: number }[],
    sideOf = (name: string) => SIDES.find((s) => squad(s).some((p) => p.player === name));
  /** His man in the panel or in the match before; else, for a reader who follows one club, the man of that club on the pitch who is most likely to score. */
  const firstWearer = () => {
    if (was.worn === "") return "";
    const chosen = $<HTMLSelectElement>("#subject").value;
    if (chosen !== "play") return chosen;
    if (was.worn && sideOf(was.worn)) return `${sideOf(was.worn)}:${was.worn}`;
    const mine = SIDES.find((s) => D[s].slug === says.club);
    if (mine) {
      const m = M.at(now),
        from = mine === "home" ? 0 : 11,
        there = Array.from({ length: 11 }, (_, i) => (m.gone[from + i] ? "" : M.nameAt(from + i, now))),
        man = squad(mine)
          .filter((p) => there.includes(p.player))
          .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0];
      if (man) return `${mine}:${man.player}`;
    }
    const name = focus.name(),
      side = sideOf(name);
    return side ? `${side}:${name}` : "";
  };
  /** Whose chest it is now. When the chosen man is not on the pitch it is whoever has the ball, for at least four seconds each. */
  const carrier = (m: Moment): number => {
    if (wearer) {
      const name = wearer.slice(5),
        from = wearer.startsWith("home") ? 0 : 11;
      for (let i = from; i < from + 11; i++)
        if (!m.gone[i] && M.nameAt(i, now) === name) {
          put("wornsay", "");
          return i;
        }
    }
    const i =
      m.holder >= 0 && (m.holder === worn0 || Math.abs(now - wornSince) > 4)
        ? m.holder
        : worn0 >= 0 && !m.gone[worn0]
          ? worn0
          : Math.max(0, m.holder);
    if (i !== worn0) wornSince = now;
    put(
      "wornsay",
      wearer ? `${wearer.slice(5)} is not on the pitch. Now on ${M.nameAt(i, now)}.` : `Now on ${M.nameAt(i, now)}.`,
    );
    return i;
  };
  const shown = new Float64Array([wp[0]!.home, wp[0]!.draw, wp[0]!.away]),
    dummy = new THREE.Object3D(),
    pt = new THREE.Vector3(),
    TWO = [new THREE.Color(INK.home), new THREE.Color(INK.away)];
  const idle = () => W?.G.boards([], "#fcee0a", "#0a0b0d");
  const paintShots = (minute: number) => {
    if (!W) return;
    const n = [0, 0],
      { G } = W;
    if (layers.shots)
      for (const s of M.scenes) {
        if (s.ev.t > minute) break;
        if (s.foul || s.offside || s.ev.type === "var") continue;
        const k = s.stands ? 1 : 0;
        dummy.position.set(s.spot.x, 0.035, s.spot.z);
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
  const slab = byId("goal"),
    OPEN = "polygon(0 0,100% 0,100% calc(100% - 14px),calc(100% - 14px) 100%,0 100%)",
    SHUT = "polygon(0 0,0 0,0 0,0 0,0 100%)";
  let slabAnim: Animation | null = null;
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
  type Own = Ev & {
    /** He put it into his own net (contracts/forecast.ts): it counts for the other side. */ own_goal?: boolean;
  };
  const CARDS = { yellow: "Yellow card", red: "Red card, sent off" };
  /** What happened, in the words a broadcast would use. A decision of the review comes later, from `callCheck`. */
  const callGoal = (k: number) => {
    const s = M.scenes[k]!,
      club = D[s.side ? "away" : "home"].name,
      at = `${Math.ceil(s.ev.t)}'`,
      kind = nameKind(s.ev),
      into = (s.ev as Own).own_goal;
    if (s.foul)
      say(
        s.foul.card ?? "foul",
        s.ev.player,
        `${s.foul.card ? (s.foul.card === "red" && s.ev.card === "second yellow" ? "Second yellow, sent off" : CARDS[s.foul.card]) : "Foul"}, ${D[s.ev.side].name /* whoever fouls plays for the other side of this move */}, ${at}`,
      );
    else if (s.goal && s.check >= 0 && M.checks[s.check]!.about === "goal")
      say("wait", s.ev.player, `The ball is in the net for ${club}. It is being checked.`);
    else if (s.goal && into) say("goal", s.ev.player, `Own goal, it counts for ${club}, ${at}`, true);
    else if (s.goal)
      say(
        "goal",
        s.ev.player,
        `scores for ${club}, ${at}${kind ? `. ${kind}` : ""}${s.ev.assist ? `. Assist: ${s.ev.assist}` : ""}`,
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
    },
    verdict = (d: string) => VERDICT[d] ?? d;
  const callCheck = (c: Check) => {
    const given = c.decision === "goal given",
      club = D[M.scenes[c.scene]!.ev.side].name; // a check for a card is about a man of the other side of the move
    say(
      c.decision === "red card given" ? "red" : given ? "goal" : "wait",
      verdict(c.decision),
      given
        ? `${c.player} was onside. ${club}, ${Math.ceil(M.scenes[c.scene]!.ev.t)}'`
        : `${c.player}, ${club}${c.reason ? `, ${c.reason}` : ""}`,
      given,
    );
  };
  /** The same picture on the page and on the screen beside the pitch, until the decision is out. */
  const showCheck = (c: Check | null, over: boolean) => {
    byId("check").hidden = !c;
    if (!c) {
      W?.P.screen(null);
      return;
    }
    const shirt = (i: number) => (i % 11 ? kits[i < 11 ? 0 : 1].shirt : KEEPERS[i < 11 ? 0 : 1]),
      draw = (x: CanvasRenderingContext2D, a: number, b: number) => freeze(x, a, b, M, c, shirt),
      pic = $<HTMLCanvasElement>("#ckpic");
    draw(pic.getContext("2d")!, 640, 384);
    if (!over) W?.P.screen(draw);
    pic.setAttribute("aria-label", `The moment from above: ${asks(c).toLowerCase()}, ${c.player}`);
    put("ckwhat", asks(c));
    put(
      "cksay",
      over ? verdict(c.decision) : c.screen ? "The referee looks at it himself" : "The referee waits for the answer",
    );
    byId("check").dataset.over = String(over);
    if (over) {
      if (playing) callCheck(c);
      W?.G.boards([verdict(c.decision).toUpperCase(), (c.reason ?? c.player).toUpperCase()], "#f3f5f6", "#0a0b0d");
    } else W?.G.boards(["VAR CHECK", asks(c).toUpperCase()], "#f3f5f6", "#0a0b0d");
  };
  /** A check that is still running: its answer is not told yet. */
  const open = (x: Ev) =>
    M.checks.some((c) => now < c.until && c.player === x.player && Math.abs(M.scenes[c.scene]!.ev.t - x.t) < 1);
  const tally = (minute: number) => {
    const held = L.held(minute),
      of = (s: (typeof SIDES)[number]) => {
        const t = L.tally(minute, s);
        return [
          s === "home" ? held : 100 - held,
          t.touches,
          t.shots,
          t.target,
          t.xg,
          t.corners,
          t.past,
          t.offsides,
          t.fouls,
          t.yellow,
          t.red,
        ];
      };
    return {
      home: of("home"),
      away: of("away"),
      told: events.filter(
        (x) =>
          x.t <= minute &&
          (x.type === "goal" || x.type === "yellow" || x.type === "red" || (x.type === "var" && !open(x))),
      ),
    };
  };
  /** The man on the ball first, before anybody has touched it; after the whistle the best man. */ const firstUp = (
    minute: number,
  ) => {
    const w = minute >= 89.99 ? L.star(minute) : null,
      q = M.acts.find((x) => x.who >= 0 && x.free >= now) ?? M.acts.findLast((x) => x.who >= 0);
    return w ? `${w.side}:${w.player}` : q ? `${q.who < 11 ? "home" : "away"}:${M.nameAt(q.who, now)}` : "";
  };
  const tone = (r: number) => (r < 6 ? "r1" : r < 7 ? "r2" : r < 8 ? "r3" : "r4");
  let crowned = was.whole;
  const count = (minute: number) => {
    put("fh", shapeAt(D, 0, minute));
    put("fa", shapeAt(D, 1, minute));
    put("fw", minute >= 89.99 ? "as it ended" : "right now");
    const { home, away, told } = tally(minute);
    home.forEach((v, i) => {
      for (const [k, x, y] of [
        ["h", v, away[i]!],
        ["a", away[i]!, v],
      ] as const) {
        const none = !i && !home[1] && !away[1];
        /* nobody has had the ball yet */ put(`n${i}${k}`, none ? "-" : STATS[i]!.write(x));
        byId(`n${i}${k}`).classList.toggle("up", !none && x > y);
      }
    });
    // the best man on the pitch, once there is enough of a match to judge
    const w = minute >= 5 ? L.star(minute) : null,
      over = minute >= 89.99;
    byId("star").hidden = !w;
    if (w) {
      put("starwhat", over ? "Man of the match" : "Best so far");
      put("starwho", w.player);
      put("starnum", w.rating.toFixed(1));
      byId("starside").className = `mark ${w.side}`;
      byId("starnum").className = `rate ${tone(w.rating)}`;
    }
    if (over && w && !crowned && playing)
      say("swap", w.player, `Man of the match, rating ${w.rating.toFixed(1)}. ${D[w.side].name}`);
    crowned = over;
    const key = String(told.length);
    if (memo.get("told") === key) return;
    memo.set("told", key);
    byId("told").innerHTML = told.length
      ? told
          .toReversed()
          .map((x) => line(D, x))
          .join("")
      : `<li class="fine">None yet.</li>`;
  };

  const board1 = (m: Moment) => {
    const over = m.minute >= 89.99;
    put("odds", over ? "Full time" : "Chances from this minute");
    put("min", over ? "FT" : m.minute <= 0 ? "0'" : `${Math.min(90, Math.floor(m.minute) + 1)}'`);
    put("sh", String(m.score[0]));
    put("sa", String(m.score[1]));
  };

  /** The minute up to which things have really been seen, and how many scenes that is. */
  let passed = 0;
  const upTo = (m: Moment) => {
    const s = m.scene;
    passed = now >= s.shot || s.start > now ? M.scenes.filter((x) => x.shot <= now).length : m.index;
    const past = M.scenes[passed - 1];
    return m.minute >= 89.99
      ? 90
      : Math.max(past ? past.ev.t + 0.001 : 0, Math.min(m.minute, (M.scenes[passed]?.ev.t ?? 90.01) - 0.001));
  };

  /* ---------- the one clock ---------- */
  const log = { gap: new Float32Array(3600), cpu: new Float32Array(3600), n: 0 };
  const cheer: [number, number] = [0, 0],
    groan: [number, number] = [0, 0];
  let raf = 0,
    last = 0,
    trackW = 0,
    counted = -1,
    tallied = 0,
    toldAt = -1,
    /** Frames still drawn after the last change: what glides needs them, a still page does not. */ settle = 3,
    hop = 0,
    cutAt = -1e9,
    inView = false;
  const oddNow = [...main.querySelectorAll<HTMLElement>(".left .split b")],
    oddBar = [...main.querySelectorAll<HTMLElement>(".left .split > p i")],
    needle = byId("needle"),
    seek = $<HTMLInputElement>("#seek"),
    veil = byId("veil"),
    tag = byId("tag"),
    tagText = $("#tag span"),
    track = $(".track"),
    eased = () => !still.matches;
  const frame = (stamp: number) => {
    raf = 0;
    if (!alive) return;
    const t0 = performance.now(),
      gap = last ? stamp - last : 16.7,
      dt = Math.min(gap, 50) / 1000;
    last = stamp;
    const worn = view === "bodycam" && mode === "3d" && !!W,
      moving = playing && !hop;
    let snap = dirtySeek,
      step = moving ? dt * speed : 0,
      before = now,
      cut = false;
    dirtySeek = false;
    // Dead time is left out as a broadcast leaves it out: the picture dips for a moment and play goes on just before the ball is struck.
    if (moving) {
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
        stop();
      }
    }
    {
      const dip = 0.16 * speed,
        soon = moving && eased() ? M.cuts.find((c) => now > c.from - dip && now <= c.from) : undefined,
        v = eased() ? Math.max(soon ? 1 - (soon.from - now) / dip : 0, 1 - (stamp - cutAt) / 240) : 0,
        o = v <= 0 ? "0" : Math.min(1, v).toFixed(2);
      if (veil.style.opacity !== o) veil.style.opacity = o;
    }
    let m = M.at(now);
    const s = m.scene,
      three = mode === "3d" && !!W;
    if (mode === "2d") board.draw(m, now, step, layers, focus.name());

    const held = s.foul && now > s.shot - 0.6 && now <= s.end ? s.foul.offender : m.holder,
      named = now <= s.end ? s.cast.find((x) => x.i === held) : undefined,
      man = held >= 0 ? m.men[held]! : null,
      since = now - s.shot,
      landed = now - s.arrives,
      review = M.checks.findIndex((c) => now >= c.from && now < c.until + 3),
      c0 = review >= 0 ? M.checks[review]! : null,
      over = !!c0 && now >= c0.until;
    let tension = 0;
    if (three) {
      const { G, P } = W!,
        parts = snap || !step ? 1 : Math.max(1, Math.ceil(step / 0.024)); // at two or three times the pace every stride is still worked out in small steps, so nothing jumps
      for (let k = 1; k < parts; k++) {
        const t = before + (step * k) / parts;
        P.update(M.at(t), step / parts, t, false, false);
      }
      if (parts > 1) m = M.at(now);
      P.update(m, step / parts, now, snap);
      P.ground(G.spots, m.ballSeen ? m.ball : null);
      G.ball.position.set(m.ball.x, m.ball.y, m.ball.z);
      G.ball.quaternion.set(m.turn[0]!, m.turn[1]!, m.turn[2]!, m.turn[3]!);
      G.ball.visible = m.ballSeen;
      G.trail.mesh.visible = layers.trail && m.ballSeen && !worn;
      const fresh = M.jumps.findLast((t) => t <= now) ?? 0; // a new ball leaves no line back to the old one
      if (G.trail.mesh.visible) {
        let nx = 0,
          nz = 1;
        const path = Array.from({ length: G.trail.n }, (_, i) =>
            i ? M.ballOnly(Math.max(fresh, now - i * 0.032)) : m.ball,
          ),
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

      // the lines of the formation both sides stand in at this moment
      G.shape.mesh.visible = layers.shape && !worn;
      if (G.shape.mesh.visible) G.shape.draw(M.rows(now), m.men, m.gone, TWO, view === "tactical" ? 0.2 : 0.07);
      const fog = G.scene.fog as THREE.Fog;
      if (worn) {
        if (body && steady !== still.matches) {
          body.dispose();
          body = null;
        }
        body ??= createBodycam(G.renderer, G.scene, G.camera, (steady = still.matches));
        // After a jump in the match, or when the camera moves to another man, the picture is cut, never swept. A pause keeps the view he had, sharp.
        const i = carrier(m),
          him = m.men[i]!;
        if (i !== worn0) {
          worn0 = i;
          body.cut();
        }
        G.camera.aspect = w / h;
        if (G.camera.view?.enabled) G.camera.clearViewOffset();
        body.place(P.chest(i, now), m.ball, m.holder === i, step ? dt : 0, snap);
        fog.near = 70;
        fog.far = 235;
        beside = false;
        P.watch(G.camera);
        put("wornspeed", String(Math.round(Math.hypot(him.vx, him.vz) * 3.6)));
      } else {
        rig.to(
          cameraFor(m),
          (view === "broadcast" ? 0.75 : 0.95) / speed,
          dt,
          (snap && !ready) || cut || cutRig || still.matches,
        );
        cutRig = false;
        const c = rig.x,
          reach = Math.hypot(c[0]! - c[3]!, c[1]! - c[4]!, c[2]! - c[5]!);
        G.camera.position.set(c[0]!, c[1]!, c[2]!);
        G.camera.fov = c[6]!;
        fog.near = reach + 40;
        fog.far = reach + 190;
        G.camera.lookAt(c[3]!, c[4]!, c[5]!);
        G.camera.updateProjectionMatrix();
        G.camera.updateMatrixWorld();
        P.watch(G.camera);
      }

      G.ring.visible = !!man && !worn;
      if (man) {
        ringRig.to(
          [man.x, man.z],
          0.12 / speed,
          dt,
          snap || Math.hypot(ringRig.x[0]! - man.x, ringRig.x[1]! - man.z) > 12,
        );
        G.ring.position.x = ringRig.x[0]!;
        G.ring.position.z = ringRig.x[1]!;
      }
      inView = false;
      if (named && man && !worn) {
        pt.set(man.x, 2.25, man.z).project(G.camera);
        inView = Math.abs(pt.x) < 1 && Math.abs(pt.y) < 1 && pt.z < 1;
        const what =
            !s.foul && !s.goal && named.i === s.star && now > s.shot - 1.2 && now < s.arrives + 0.6
              ? nameKind(s.ev)
              : "",
          n = named.name + (what ? `, ${what[0]!.toLowerCase()}${what.slice(1)}` : "");
        if (tagText.textContent !== n) tagText.textContent = n;
        // a man at the edge keeps his whole name on the screen; one outside it has none, or the page would grow to fit it
        if (inView) {
          const half = Math.min(w / 2, n.length * 4.2 + 12);
          tag.style.transform = `translate3d(${Math.min(w - half, Math.max(half, ((pt.x + 1) / 2) * w)).toFixed(1)}px,${(((1 - pt.y) / 2) * h).toFixed(1)}px,0)`;
        }
      }

      for (let k = 0; k < 2; k++) (G.nets[k]!.push.value as THREE.Vector3).set(0, 0, 0);
      const net = M.netAt(now);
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
      // The stands live with the match: they lean in before a chance, jump for a goal, sink when it is missed.
      const quiet = !!s.foul || (!!s.offside && !s.goal) || s.ev.type === "var";
      tension = !quiet && landed < 0 ? sm(s.shot - 3.5, s.shot - 0.5, now) : 0;
      cheer[0] = cheer[1] = groan[0] = groan[1] = 0;
      if (!s.goal && !quiet && landed > 0) groan[s.side] = 0.6 * sm(0, 0.3, landed) * (1 - sm(1.6, 2.8, landed));
      if (s.goal && landed > 0 && now <= s.end + 0.6) {
        const ends = c0?.about === "goal" ? c0.from + 0.8 : s.end + 0.4;
        cheer[s.side] = groan[1 - s.side] = sm(0, 0.35, landed) * (1 - sm(ends - 1, ends, now));
      }
      if (c0 && over) {
        const good = c0.decision.endsWith("given"),
          side = c0.about === "red card" ? 1 - c0.side : c0.side,
          k = sm(0, 0.3, now - c0.until) * (1 - sm(1.8, 2.8, now - c0.until));
        cheer[good ? side : 1 - side] = k;
        groan[good ? 1 - side : side] = k;
      }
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
      if (eased()) G.slide.value = ((stamp / 1000) * 0.014) % 1;
      G.heatOn.value +=
        ((mapped && !beside ? 1 : 0) - (G.heatOn.value as number)) * (eased() ? 1 - Math.exp(-7 * dt) : 1);
      G.near.visible = G.camera.position.z < 36;
      G.stands.update({
        time: stamp / 1000,
        ball: m.ball,
        camera: G.camera,
        cheer,
        groan,
        tension,
        still: still.matches,
      });
    }
    tag.style.opacity = inView && named && man && three && !worn ? "1" : "0";

    // the call goes out for a goal once it is in, for a card once it is shown, for an offside once the flag is up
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
        W?.G.boards(
          [s.ev.player.toUpperCase(), `GOAL ${D[s.side ? "away" : "home"].name.toUpperCase()}`],
          pair[s.side],
          "#0a0b0d",
        );
        boardFor = m.index;
      }
    }
    // two may come on together: each is named in turn
    const change = M.swaps.findLastIndex(
      (q) => q.seen && now >= q.from + 0.9 + M.swaps.filter((r) => r.from === q.from).indexOf(q) * 2 && now < q.at + 1,
    );
    const kick2 = playing ? M.kicks.findIndex((q) => now >= Math.max(0, q.at - 2.6) && now < q.at + 1.4) : -1;
    if (kick2 >= 0 && kick2 !== kicked) {
      const q = M.kicks[kick2]!,
        sc = M.at(q.at).score;
      say(
        "swap",
        q.minute ? "Second half" : "Kick-off",
        `${D[q.side ? "away" : "home"].name} ${q.minute ? `start, ${sc[0]}-${sc[1]}` : "start"}`,
      );
      M.at(now);
    }
    kicked = kick2;
    if (change !== changed) {
      changed = change;
      const q = M.swaps[change];
      if (q && playing && !c0)
        say(
          "swap",
          `${q.on} comes on`,
          `For ${q.off}, ${D[q.side ? "away" : "home"].name}${q.reason === "injury" ? ", injured" : ""}`,
        );
    }
    if (review !== looking || (c0 && over !== decided)) {
      looking = review;
      decided = over;
      showCheck(c0, over);
      counted = -1;
      if (c0) boardFor = m.index;
    }
    if (boardFor >= 0 && !c0 && (now > s.end || m.index !== boardFor)) {
      boardFor = -1;
      idle();
    }

    // the panel follows whoever has the ball, and at the end the man of the match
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
      focus.playing(holds.slice(0, cut) as (typeof SIDES)[number], holds.slice(cut + 1));
    }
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
      B = wp[n]!;
    (["home", "draw", "away"] as const).forEach((k, j) => {
      const id = `o${j}`,
        to = A[k] + (B[k] - A[k]) * f,
        v = (shown[j] = snap || !eased() ? to : to + (shown[j]! - to) * Math.exp(-7 * dt)),
        text = m.minute >= 89.99 ? ENDS[Math.sign(m.score[0] - m.score[1]) + 1]![j]! : pcShort(v);
      if (memo.get(id) !== text) {
        memo.set(id, text);
        oddNow[j]!.textContent = text;
        oddNow[j]!.classList.toggle("long", text.length > 6);
        oddBar[j]!.style.flexGrow = v.toFixed(4);
      }
    });
    board1(m);
    // Statistics follow the match: a shot counts when it is struck, never when the minute happens to tick over.
    const truth = upTo(m),
      done = passed,
      news = done !== counted;
    if (news || stamp - tallied > 250 || snap) {
      if (news) paintShots(M.scenes[done - 1]?.ev.t ?? -1);
      if (truth !== toldAt || news) {
        count(truth);
        toldAt = truth;
      }
      counted = done;
      tallied = stamp;
    }
    focus.tick(truth, stamp, snap || news);
    needle.style.transform = `translate3d(${((m.minute / 90) * trackW).toFixed(1)}px,0,0)`;
    if (document.activeElement !== seek) seek.value = String(m.minute);

    if (three) {
      const { renderer, scene, camera } = W!.G as Ground & { renderer: { updateFrame: (dt: number) => void } };
      renderer.updateFrame(dt);
      if (worn) body!.draw();
      else renderer.render(scene, camera);
    }
    if (W) quietThree(W.G); // three starts a loop of its own at times; there is one clock here, in every view
    if (moving) {
      const k = log.n++ % 3600;
      log.gap[k] = gap;
      log.cpu[k] = performance.now() - t0;
      sharp.frame(gap);
    }
    settle = moving ? EASE() : settle - 1;
    if (mode !== "analysis" && (moving || settle > 0)) raf ||= requestAnimationFrame(frame);
    else if (!raf) last = 0; // something in this frame may already have asked for the next one
  };
  const EASE = () => (eased() ? 90 : 3),
    kick = () => {
      settle = EASE();
      if (alive && mode !== "analysis") raf ||= requestAnimationFrame(frame);
    };

  /* ---------- controls ---------- */
  const icon = () => {
    byId("icon").setAttribute("d", playing ? PLAYING : PAUSED);
    byId("play").setAttribute("aria-label", playing ? "Pause" : now >= M.total ? "Play again" : "Play");
  };
  const jump = (t: number) => {
    slabAnim?.cancel();
    $("#goal").style.visibility = "hidden";
    now = M.next(t, 0);
    /* never into the dead time that is left out */ dirtySeek = true;
    cheered = -1;
    kick();
  };
  const next = () => {
    const s = M.scenes.find((x) => x.shot - 2.6 > now);
    if (s) jump(Math.max(s.start, s.shot - 2.6));
    return s;
  };
  function stop() {
    playing = false;
    clearInterval(hop);
    hop = 0;
    icon();
  }
  const start = () => {
    if (now >= M.total - 0.1) jump(0);
    playing = true;
    // reduced motion: the match moves on chance by chance, as cuts
    if (still.matches) {
      const cut = () => {
        const s = M.scenes.find((x) => x.shot > now + 0.01);
        if (!s) {
          jump(M.total);
          stop();
          return;
        }
        jump(s.goal ? s.arrives + 0.4 : s.shot + 0.05);
      };
      cut();
      hop = window.setInterval(cut, 2600);
    }
    icon();
    kick();
  };
  const toggle = () => (playing ? stop() : start()),
    /** Asked for less movement in the middle of the match: it goes on, chance by chance. */ calmer = () => {
      if (playing) {
        stop();
        start();
      }
    };
  const calmed = new AbortController();
  whenReduced(calmer, calmed.signal);
  byId("play").addEventListener("click", toggle);
  byId("next").addEventListener("click", () => {
    if (!next()) jump(M.total);
  });
  byId("end").addEventListener("click", () => {
    stop();
    jump(M.total);
    icon();
  });
  seek.addEventListener("input", () => jump(M.timeAt(Number(seek.value))));
  seek.addEventListener("change", () => seek.blur());
  const press1 = (attr: string, v: string) =>
    all(`button[data-${attr}]`).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset[attr] === v)));
  const panels = () => {
    const off = innerWidth > 900 && (was.bare || (tidy && mode === "3d"));
    document.body.classList.toggle("bare", off);
    byId("bare").setAttribute("aria-pressed", String(!off));
  };
  const setLayer = (k: keyof typeof layers, on: boolean) => {
    layers[k] = on;
    if (k === "shape") was.shape = on;
    $(`[data-layer="${k}"]`).setAttribute("aria-pressed", String(on));
  };
  const setView = (to: View) => {
    if (to === "tactical" && was.shape === undefined) setLayer("shape", true); // from above, the formation is what there is to see
    view = was.view = to;
    press1("view", to);
    const on = to === "bodycam";
    byId("worn").hidden = !on;
    document.body.classList.toggle("wearing", on);
    if (on && !wearing) {
      wear(wearer || firstWearer());
      worn0 = -1;
      tidy = true;
    } else if (!on && wearing) {
      tidy = false;
      body?.leave();
      cutRig = true;
    }
    wearing = on;
    panels();
    resize();
    kick();
  };
  all("[data-view]").forEach((b) => b.addEventListener("click", () => setView(b.dataset.view as View)));
  picker.addEventListener("change", () => {
    was.worn = picker.value.slice(5);
    wear(picker.value);
    kick();
  });
  const setPace = (to: number) => {
    speed = was.pace = to;
    press1("pace", String(to));
  };
  all("[data-pace]").forEach((b) =>
    b.addEventListener("click", () => {
      setPace(Number(b.dataset.pace));
      if (!playing) start();
    }),
  );
  const bare = () => {
    if (document.body.classList.contains("bare")) was.bare = tidy = false;
    else if (wearing && mode === "3d") tidy = true;
    else was.bare = true;
    panels();
    resize();
    kick();
  };
  byId("bare").addEventListener("click", bare);
  all("[data-layer]").forEach((b) =>
    b.addEventListener("click", () => {
      if (b.dataset.layer === "heat") focus.setTab(focus.tab() === "heat" ? "forecast" : "heat");
      else {
        const k = b.dataset.layer as keyof typeof layers;
        setLayer(k, !layers[k]);
        counted = -1;
      }
      kick();
    }),
  );
  /** What this one drawing has shown up to now; the rest of the page is the forecast. */
  const sofar = () => {
    const over = now >= M.total,
      minute = upTo(M.at(now)),
      t = tally(minute),
      best = minute >= 5 ? L.star(minute) : null,
      changes = D.subs.filter((q) => q.t <= minute),
      g = [t.home, t.away].map((_, i) => t.told.filter((e) => e.type === "goal" && e.side === SIDES[i]).length);
    return `<header><h2>The simulated match: ${esc(D.home.short)} <span class="res">${g[0]}-${g[1]}</span> ${esc(D.away.short)}</h2><p>${over ? "Full time" : `After ${Math.floor(M.at(now).minute)} minutes`} in this one simulation. An example of what can happen, not the forecast.</p></header><div class="body">${best ? `<div class="crowned">${D.photos[best.player] ? `<img src="${D.photos[best.player]!.src}" alt="" width="52" height="60" loading="lazy">` : `<span class="none">${esc(initials(best.player))}</span>`}<p><small>${minute >= 89.99 ? "Man of the match" : "Best so far"}</small><b>${mark(best.side)}${esc(best.player)}</b></p><b class="rate ${tone(best.rating)}">${best.rating.toFixed(1)}</b></div>` : ""}<div class="two"><div><h3>Goals and cards</h3><ol class="told">${t.told.length ? t.told.map((x) => line(D, x)).join("") : "<li>None.</li>"}</ol>${changes.length ? `<h3>Changes</h3><ol class="told">${changes.map((q) => `<li><b>${Math.ceil(q.t)}'</b><span>${mark(SIDES[q.side]!)}${esc(q.on)}<small>for ${esc(q.off)}${q.reason === "injury" ? ", injured" : ""}</small></span></li>`).join("")}</ol>` : ""}</div><div><h3>Both sides</h3>${versus(
      D,
      "",
      STATS.map(({ label: l, write: f }, i) => [l, t.home[i]!, t.away[i]!, f]),
    )}</div></div></div>`;
  };
  const page = byId("analysis");
  let written = false;
  const setMode = (to: Mode) => {
    if (to === "3d" && !room.gpu) to = "2d";
    mode = was.mode = to;
    document.body.dataset.mode = to;
    press1("mode", to);
    panels();
    page.hidden = to !== "analysis";
    if (to === "3d" && !W && ready) void raise();
    if (to === "analysis") {
      if (!written) {
        try {
          page.innerHTML = analysisHtml(D, L);
          wireAnalysis(page, D, L);
          for (const e of page.querySelectorAll(".mirror *"))
            if (!e.children.length && e.textContent === "0%") e.textContent = "<1%"; /* small is not impossible */
        } catch (why) {
          console.warn("The analysis could not be drawn:", why);
          page.innerHTML = `<header class="head"><h2>The analysis of this match is not available</h2><p>The match itself, in 3D and on the board, is.</p></header>`;
        }
        const box = document.createElement("section"),
          go = document.createElement("button");
        box.className = "part mine";
        [...page.querySelectorAll(".part")].at(-1)?.before(box);
        go.type = "button";
        go.textContent = "See how this simulation went";
        go.addEventListener("click", () =>
          box.scrollIntoView({ block: "start", behavior: reduced.matches ? "auto" : "smooth" }),
        );
        page.querySelector(".goto")?.append(go);
        written = true;
      }
      const mine = page.querySelector(".mine");
      if (mine) mine.innerHTML = sofar();
      page.scrollTop = 0;
      const m = M.at(now);
      board1(m);
      count(upTo(m));
      counted = -1;
    } else {
      dirtySeek = true;
      last = 0;
      resize();
      kick();
    }
  };
  all("button[data-mode]").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode as Mode)));
  const flat = $("#flat");
  flat.addEventListener("pointerdown", (e) => {
    const m = M.at(now),
      i = board.pick((e as PointerEvent).clientX, (e as PointerEvent).clientY - flat.getBoundingClientRect().top, m);
    if (i < 0) return;
    const t = i < 11 ? 0 : 1,
      n = m.scene.cast.find((c) => c.i === i)?.name ?? M.nameAt(i, now);
    focus.choose(`${t ? "away" : "home"}:${n}`);
    kick();
  });
  const key = (e: KeyboardEvent) => {
      if (e.code === "Space" && !(e.target as Element).closest("button, a, select, input")) {
        e.preventDefault();
        if (mode !== "analysis") toggle();
      } else if (e.metaKey || e.ctrlKey || e.altKey || (e.target as Element).closest("select")) return;
      else if (e.code === "KeyH" && innerWidth > 900) bare();
      else if (/^Digit[123]$/.test(e.code)) setPace(Number(e.code.slice(5)));
    },
    seen = () => {
      last = 0;
      if (!document.hidden) kick();
    },
    sized = () => {
      panels();
      resize();
      kick();
    };
  addEventListener("keydown", key);
  document.addEventListener("visibilitychange", seen);
  addEventListener("resize", sized);
  const ro = new ResizeObserver(() => {
    trackW = track.clientWidth;
    sized();
  });
  ro.observe(track);
  ro.observe($(".time"));

  /* ---------- opening ---------- */
  if (layers.shape) setLayer("shape", true);
  setView(view);
  press1("pace", String(speed));
  setMode(mode);
  icon();
  const noGpu = (why: unknown) => {
    console.warn("3D is off:", why);
    room.gpu = false;
    body?.dispose();
    body = null;
    closeGround(room);
    W = null;
    if (!alive) return;
    const b = $<HTMLButtonElement>('button[data-mode="3d"]');
    b.disabled = true;
    b.title = "This device cannot draw the 3D match.";
    if (mode === "3d") setMode("2d");
  };
  const world = async () => {
    await loaded();
    const T = performance.now(),
      took: string[] = [],
      step = (n: string) => {
        took.push(`${n} ${Math.round(performance.now() - T)}`);
      };
    await Promise.all([
      groundFiles(),
      figureFiles(
        [...M.names.flat(), ...M.swaps.map((q) => q.on), ...M.scenes.flatMap((s) => s.cast.map((c) => c.name))].filter(
          Boolean,
        ),
        D.bodies,
      ),
      ...[600, 700].map((x) => document.fonts.load(`${x} 40px "Chakra Petch"`)),
    ]);
    step("files");
    if (!alive) return;
    if (!room.ground) {
      const G = await createGround(room.host);
      if (!alive && !room.host.isConnected) {
        closeGround({ ...room, ground: G });
        return;
      }
      room.ground = G; // left while it was being built
      (G.renderer as unknown as { frameAutoUpdate: boolean }).frameAutoUpdate = false;
      quietThree(G);
      G.renderer.domElement.addEventListener("webglcontextlost", (e: Event) => {
        e.preventDefault();
        lost?.("WebGL context lost");
      });
      (G.renderer as unknown as { onDeviceLost: (i: { message?: string }) => void }).onDeviceLost = (i) => {
        if (room.ground === G) lost?.(i?.message ?? "WebGPU device lost");
      };
    }
    step("ground");
    if (!alive) return;
    const G = room.ground,
      had = new Set(G.scene.children),
      P = await createPlayers(G.scene, M, [D.home, D.away], D.bodies as Physique, kits),
      own = G.scene.children.filter((c: THREE.Object3D) => !had.has(c)),
      clear = () => {
        for (const o of [P.group, ...own]) {
          G.scene.remove(o);
          free(o);
        }
      };
    if (!alive) {
      clear();
      return;
    }
    step("players");
    W = { G, P, clear };
    G.stands.colours(kits[0].shirt, kits[0].second ?? kits[0].shirt, kits[0].pattern, kits[1].shirt);
    const tone = new THREE.Color();
    for (let i = 0; i < 22; i++) {
      tone.set(i < 11 ? INK.home : INK.away);
      G.tones.setXYZ(i, tone.r, tone.g, tone.b);
    }
    G.tones.needsUpdate = true;
    idle();
    lay();
    resize();
    // Compile everything before the first frame is seen, so nothing hitches later.
    G.ring.visible = true;
    G.shotMeshes.forEach((m) => {
      m.count = 1;
    });
    G.marks.visible = G.shape.mesh.visible = true;
    const compiled = G.renderer.compileAsync(G.scene, G.camera);
    quietThree(G);
    await compiled;
    G.shotMeshes.forEach((m) => {
      m.count = 0;
    });
    counted = -1;
    quietThree(G);
    step("compile");
    (globalThis as { __took?: string[] }).__took = took;
  };
  lost = noGpu;
  /** The pitch and the players are fetched and compiled when they are first wanted: a link to the analysis or the board does not wait for them, nor carry them. */
  let raising: Promise<void> | null = null;
  const raise = () =>
    (raising ??= (async () => {
      if (!room.gpu) return;
      const going = playing,
        note = document.createElement("p");
      if (ready) {
        stop();
        note.className = "setting";
        note.setAttribute("role", "status");
        note.textContent = "Loading the pitch and the players";
        main.append(note);
      }
      await world().catch(noGpu);
      note.remove();
      if (!alive) return;
      dirtySeek = true;
      resize();
      kick();
      if (going && mode !== "analysis") start();
    })());
  void (async () => {
    if (mode === "3d") await raise();
    if (!alive) return;
    // Every match opens at the kick-off: clock at 0, ball on the centre spot.
    dirtySeek = true;
    kick();
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (!alive) return;
        ready = true;
        document.body.classList.add("ready");
        if (W) quietThree(W.G);
        if (was.play && !playing && mode !== "analysis") start();
        on.ready();
      }),
    );
  })();
  (globalThis as { __match?: unknown }).__match = {
    M,
    D,
    go: (minute: number) => jump(M.timeAt(minute)),
    at: (t: number) => jump(t),
    now: () => now,
    toggle,
    setMode,
    get playing() {
      return playing;
    },
    get world() {
      return W;
    },
    focus,
    setView,
    wear: (to: string) => {
      wear(to);
      kick();
    },
    get worn() {
      return { wearer, on: worn0, made: !!body };
    },
    loops: () => raf,
    reset: () => {
      log.n = 0;
    },
    stats: () => {
      const n = Math.min(log.n, 3600),
        g = Array.from(log.gap.slice(0, n)).sort((x, y) => x - y),
        c = Array.from(log.cpu.slice(0, n)).sort((x, y) => x - y),
        at = (v: number[], p: number) => +(v[Math.min(v.length - 1, Math.floor(v.length * p))] ?? 0).toFixed(2),
        r = W?.G.renderer.info.render as { triangles?: number; drawCalls?: number } | undefined;
      return {
        frames: n,
        median: at(g, 0.5),
        p99: at(g, 0.99),
        worst: at(g, 1),
        over20: g.filter((x) => x > 20).length,
        cpu50: at(c, 0.5),
        cpu99: at(c, 0.99),
        dpr: sharp.dpr,
        beat: sharp.beat,
        size: [w, h],
        webgpu: !!(W?.G.renderer.backend as { isWebGPUBackend?: boolean } | undefined)?.isWebGPUBackend,
        triangles: r?.triangles,
        draws: r?.drawCalls,
      };
    },
  };
  return {
    close: () => {
      alive = false;
      lost = null;
      clearInterval(hop);
      cancelAnimationFrame(raf);
      slabAnim?.cancel();
      ro.disconnect();
      calmed.abort();
      removeEventListener("keydown", key);
      document.removeEventListener("visibilitychange", seen);
      removeEventListener("resize", sized);
      body?.leave();
      body?.dispose();
      body = null;
      document.body.classList.remove("wearing");
      if (W && room.ground) {
        W.clear();
        room.ground.heatOn.value = 0;
        room.ground.shotMeshes.forEach((m) => {
          m.count = 0;
        });
      }
      W = null;
    },
  };
}
/** The open match hears when the graphics device goes away. */
let lost: ((why: string) => void) | null = null;
