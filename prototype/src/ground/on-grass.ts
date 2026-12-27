/** What the play-offs and the club view share: a chart painted on the pitch, a crest standing on it, and a camera that frames the free part of the screen. */
import * as THREE from "three/webgpu";
import { color, mix, texture, uv } from "three/tsl";
import gsap from "gsap";
import { cutImage } from "../lib/cutout.ts";
import { reduced } from "../lib/dom.ts";
import { fitText, paintFont, type Painter } from "./pitch.ts";
import type { Shared } from "./index.ts";
import type { Pose, World } from "./world.ts";

type N = any;
export type Grass = {
  paint: (draw: Painter, roll?: boolean) => void;
  /** Stands a crest on the grass, or takes it away. */ stand: (
    slug: string | null,
    x: number,
    z: number,
    size: number,
    /** Real shadows from the four lamps; off where they would fall across a chart. */ shade?: boolean,
  ) => Promise<void>;
  end: () => void;
};

/** Fits a 105 x 68 m pitch inside the free rectangle, seen at `tilt` degrees from the ground. */
export const overhead = (w: World, tilt: number, room = 1.06): Pose => {
  const a = (tilt * Math.PI) / 180,
    D = 170,
    aspect = w.hole.w / w.hole.h,
    half = 52.5,
    deep = 34 * Math.sin(a),
    near = 1 + (34 * Math.cos(a)) / D;
  const t = Math.max((half * near) / D / aspect, deep / D) * room;
  return { pos: [0, D * Math.sin(a), D * Math.cos(a)], at: [0, 0, 0], fov: (2 * Math.atan(t) * 180) / Math.PI };
};

export function onGrass(s: Shared, w: World, cell: HTMLElement, pose: () => Pose, sized: () => void): Grass {
  const group = new THREE.Group(),
    pivot = new THREE.Group();
  let crest: THREE.Mesh | null = null,
    now = "",
    turn = 0;
  w.stage.scene.add(group);
  group.add(pivot);
  const u = w.pitch.u;
  u.stripeMix.value = 0;
  u.stripesA.value = 18;
  u.boxes.value = 0;
  u.lines.value = 0;
  u.bands.value = 0.14;
  w.ball.visible = false;
  w.shadowLive(false);
  w.stadium.stand("south", false);
  w.stadium.stand("east", true);
  w.stadium.crowd.set(1);
  const size = () => {
    const a = cell.getBoundingClientRect(),
      z = s.stage.getBoundingClientRect();
    if (scrollY > 4 && innerWidth >= 1180) return;
    w.frameIn({ x: a.left - z.left, y: a.top - z.top, w: a.width, h: a.height });
    if (arrived) w.look(pose());
    sized();
  };
  let arrived = false;
  const ro = new ResizeObserver(size);
  ro.observe(cell);
  size();
  /* on a phone the whole picture is there at once, no flight before it */ if (innerWidth <= 700) {
    arrived = true;
    w.look(pose());
  } else
    void w.travel(pose, 1.8, 6).then(() => {
      arrived = true;
    });
  let tw: gsap.core.Tween | null = null;
  return {
    paint: (draw, roll = true) => {
      if (new URLSearchParams(location.search).has("bare")) return;
      tw?.kill();
      w.pitch.wipe.value = 1;
      w.pitch.paint("wide", draw);
      if (reduced.matches || !roll) {
        w.pitch.wipe.value = 1;
        w.stage.invalidate();
        return;
      }
      const rel = w.stage.hold();
      tw = gsap.to(w.pitch.wipe, { value: 1, duration: 1.1, ease: "power2.inOut", onComplete: rel, onInterrupt: rel });
    },
    stand: async (slug, x, z, h, shade = true) => {
      if (new URLSearchParams(location.search).has("bare")) return;
      const mine = ++turn;
      if (!slug) {
        if (crest) {
          pivot.remove(crest);
          crest = null;
          now = "";
        }
        w.shadowOnce();
        return;
      }
      const b = await w.board(slug, 1024);
      if (mine !== turn) return;
      if (now !== slug) {
        if (crest) pivot.remove(crest);
        const face = new THREE.MeshStandardNodeMaterial({ roughness: 0.5 }),
          edge = new THREE.MeshStandardNodeMaterial({ roughness: 0.75 }),
          t: N = texture(b.texture, uv());
        face.colorNode = mix(color(0xf6f8f8), t.rgb, t.a) as N;
        edge.colorNode = color(0xe9edee) as N;
        crest = new THREE.Mesh(b.geometry, [face, edge]);
        crest.castShadow = shade;
        pivot.add(crest);
        now = slug;
        pivot.position.set(x, 0.02, z);
        pivot.scale.setScalar(h);
        pivot.rotation.x = -Math.PI / 2;
      }
      if (reduced.matches) {
        pivot.position.set(x, 0.02, z);
        pivot.scale.setScalar(h);
        pivot.rotation.x = -0.12;
        w.shadowOnce();
        return;
      }
      const rel = w.stage.hold();
      gsap.to(pivot.position, { x, z, duration: 0.9, ease: "power3.inOut", overwrite: true });
      gsap.to(pivot.scale, { x: h, y: h, z: h, duration: 0.9, ease: "power3.inOut", overwrite: true });
      gsap.to(pivot.rotation, {
        x: -0.12,
        duration: 0.9,
        ease: "back.out(1.2)",
        overwrite: true,
        onUpdate: () => w.shadowRoll(),
        onComplete: () => {
          w.shadowOnce();
          rel();
        },
        onInterrupt: rel,
      });
    },
    end: () => {
      turn++;
      tw?.kill();
      gsap.killTweensOf([pivot.position, pivot.scale, pivot.rotation]);
      ro.disconnect();
      w.stage.scene.remove(group);
      w.frameIn(null);
      u.boxes.value = 1;
      u.lines.value = 1;
      u.bands.value = 0.24;
      w.stadium.stand("south", true);
      w.stadium.crowd.set(0);
      w.pitch.paint("wide", null);
      w.pitch.wipe.value = 1;
      w.shadowOnce();
    },
  };
}

/** Without a GPU the same drawing goes on a flat pitch in the same place. */
export function flatPitch(cell: HTMLElement, draw: Painter) {
  const c = document.createElement("canvas");
  c.className = "plain";
  cell.append(c);
  const go = () => {
    const w = cell.clientWidth,
      k = Math.min(w / 111, cell.clientHeight / 74),
      d = Math.min(devicePixelRatio || 1, 2);
    c.width = Math.round(105 * k * d);
    c.height = Math.round(68 * k * d);
    c.style.width = `${105 * k}px`;
    c.style.height = `${68 * k}px`;
    const g = c.getContext("2d")!;
    g.setTransform(k * d, 0, 0, k * d, 0, 0);
    g.fillStyle = "#17301f";
    g.fillRect(0, 0, 105, 68);
    draw(g);
  };
  new ResizeObserver(go).observe(cell);
  go();
  return go;
}

/* ---------- drawing in metres ---------- */
export const INK = "#f3f5f6",
  SOFT = "#a9b6ae",
  RED = "#ff5b6b",
  YELLOW = "#fcee0a",
  DARK = "#0a0b0d";
/** Darkens the grass a little so paint reads, and repaints the outline that the chart replaces. */
export const frame = (g: CanvasRenderingContext2D) => {
  g.fillStyle = "rgba(6,14,10,.45)";
  g.fillRect(0, 0, 105, 68);
  g.strokeStyle = "rgba(243,245,246,.7)";
  g.lineWidth = 0.14;
  g.strokeRect(0.12, 0.12, 104.76, 67.76);
};
export function write(
  g: CanvasRenderingContext2D,
  s: string,
  x: number,
  y: number,
  size: number,
  o: { fill?: string; align?: CanvasTextAlign; max?: number; weight?: number } = {},
) {
  // canvas text below a few pixels is not hinted well, so it is set large and scaled down
  const k = 20;
  g.save();
  g.translate(x, y);
  g.scale(1 / k, 1 / k);
  g.textAlign = o.align ?? "left";
  g.textBaseline = "alphabetic";
  g.fillStyle = o.fill ?? INK;
  let used = size;
  if (o.max) used = fitText(g, s, o.max * k, size * k, o.weight ?? 700) / k;
  else paintFont(g, size * k, o.weight ?? 700);
  g.fillText(s, 0, 0);
  const w = g.measureText(s).width / k;
  g.restore();
  return { w, size: used };
}
const pics = new Map<string, HTMLImageElement>();
/** Loads the crests a drawing needs, so drawing itself can stay synchronous. */
export const readyCrests = (slugs: string[]) =>
  Promise.all(
    slugs
      .filter((x) => !pics.has(x))
      .map(async (x) => {
        pics.set(x, await cutImage(x));
      }),
  );
export function stamp(g: CanvasRenderingContext2D, slug: string, x: number, y: number, box: number) {
  const i = pics.get(slug);
  if (i) g.drawImage(i, x, y, box, box);
}

/** The club the reader follows: a yellow frame round its name. Yellow means nothing else on the grass. */
export const framed = (g: CanvasRenderingContext2D, x: number, y: number, w: number, tall: number, k: number) => {
  g.strokeStyle = YELLOW;
  g.lineWidth = 0.13 * k;
  g.strokeRect(x - 0.42 * k, y, w + 0.84 * k, tall);
};
/** How likely, as the depth of one dark plate behind the figure. */
export const plate = (g: CanvasRenderingContext2D, x: number, y: number, w: number, tall: number, p: number) => {
  if (p <= 0) return;
  const a = g.globalAlpha;
  g.fillStyle = `rgba(6,12,9,${(0.12 + 0.68 * Math.min(1, p) ** 0.55).toFixed(3)})`;
  g.fillRect(x, y, w, tall);
  g.globalAlpha = a;
};
