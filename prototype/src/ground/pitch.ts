/**
 * The pitch: 105 x 68 m of mown grass that everything else is painted on.
 * World axes: x along the length, z across, y up, centre spot at the origin.
 */
import * as THREE from "three/webgpu";
import {
  abs,
  cameraPosition,
  clamp,
  color,
  dot,
  float,
  floor,
  fract,
  fwidth,
  length,
  max,
  min,
  mix,
  mod,
  normalize,
  positionWorld,
  select,
  smoothstep,
  step,
  texture,
  uniform,
  vec2,
} from "three/tsl";
import type { Tier } from "../gpu/stage.ts";

export const L = 105,
  W = 68;
/** The table view mows one stripe per club: 20 in the Premier League half, 24 in the Championship half. */
export const PL_ROWS = 20,
  CH_ROWS = 24;
type N = any;
/**
 * `wide`: right is +x and down is +z (seen from the main stand).
 * `tall`: right is -z and down is +x (seen from behind the far goal).
 */
export type Facing = "wide" | "tall";
export type Painter = (ctx: CanvasRenderingContext2D) => void;

export type Pitch = {
  group: THREE.Group;
  u: { stripesA: N; stripeMix: N; lines: N; boxes: N; worn: N; bands: N };
  /** Replaces the paint on the grass. Coordinates are metres, origin top left as seen in `facing`. */
  paint: (facing: Facing, draw: Painter | null) => void;
  /** 0 shows the old paint, 1 the new. */ wipe: N;
  bladeTexture: THREE.Texture;
  dispose: () => void;
};

function bladeTexture(size: number): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  g.fillStyle = "rgb(112,112,112)";
  g.fillRect(0, 0, size, size);
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  g.lineCap = "round";
  for (let i = 0; i < size * 26; i++) {
    const x = rnd() * size,
      y = rnd() * size,
      a = -Math.PI / 2 + (rnd() - 0.5) * 2.2,
      len = size * (0.012 + rnd() * 0.028),
      v = Math.round(58 + rnd() * 170 * (0.35 + 0.65 * (i / (size * 26))));
    g.strokeStyle = `rgb(${v},${v},${v})`;
    g.lineWidth = size * (0.0016 + rnd() * 0.0022);
    for (const ox of [0, x > size * 0.95 ? -size : x < size * 0.05 ? size : NaN])
      for (const oy of [0, y > size * 0.95 ? -size : y < size * 0.05 ? size : NaN]) {
        if (Number.isNaN(ox) || Number.isNaN(oy)) continue;
        g.beginPath();
        g.moveTo(x + ox, y + oy);
        g.quadraticCurveTo(
          x + ox + Math.cos(a) * len * 0.4,
          y + oy + Math.sin(a) * len * 0.7,
          x + ox + Math.cos(a) * len,
          y + oy + Math.sin(a) * len,
        );
        g.stroke();
      }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

/** Shared by the pitch and by decals that move over it, so paint always looks like paint. */
export function painted(grass: N, paint: N, blades: N): N {
  const cover: N = paint.a.mul(smoothstep(0.02, 0.62, blades.add(paint.a.mul(0.46))));
  return mix(grass, paint.rgb.mul(blades.mul(0.34).add(0.84)), clamp(cover, 0, 0.97));
}

export function createPitch(tier: Tier, aniso: number): Pitch {
  const group = new THREE.Group();
  const blades = bladeTexture(tier === "full" ? 1024 : 512);
  const PPM = tier === "full" ? 26 : 16;
  const surface = () => {
    const c = document.createElement("canvas");
    c.width = Math.round(L * PPM);
    c.height = Math.round(W * PPM);
    c.getContext("2d");
    const t = new THREE.CanvasTexture(c);
    t.flipY = false;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = aniso;
    t.premultiplyAlpha = false;
    return { c, t };
  };
  let front = surface(),
    back = surface();
  const texA: N = texture(front.t),
    texB: N = texture(back.t);
  const u = {
    stripesA: uniform(20),
    stripeMix: uniform(0),
    lines: uniform(1),
    boxes: uniform(1),
    worn: uniform(1),
    bands: uniform(0.24),
  };
  const wipe: N = uniform(1);

  const p: N = positionWorld.xz,
    ax: N = abs(p.x),
    az: N = abs(p.y);
  const inside: N = step(ax, L / 2).mul(step(az, W / 2));

  /* mown stripes: the blades lean away from or toward the viewer, so the contrast turns with the camera */
  const far: N = length(cameraPosition.sub(positionWorld));
  const b1: N = texture(blades, p.div(1.7)).r;
  const b2: N = texture(blades, vec2(p.y, p.x).div(6.1)).r;
  const b3: N = texture(blades, p.div(37)).r;
  const near: N = smoothstep(60, 8, far);
  const blade: N = clamp(
    b1
      .sub(0.44)
      .mul(mix(float(0.2), float(1.15), near))
      .add(b2.sub(0.44).mul(0.16))
      .add(0.5),
    0,
    1,
  );
  const wob: N = b2.sub(0.44).mul(0.22);
  const stripe = (n: N): N => {
    const s: N = p.x
      .add(L / 2)
      .add(wob)
      .div(float(L).div(n));
    const f: N = fract(s);
    const e: N = max(fwidth(s), 0.004);
    const par: N = mod(floor(s), 2);
    const edge: N = smoothstep(0, e, f).mul(smoothstep(float(1), float(1).sub(e), f));
    return mix(float(0.5), par, edge);
  };
  const mow: N = mix(
    stripe(u.stripesA),
    stripe(select(p.x.lessThan(0), float(PL_ROWS * 2), float(CH_ROWS * 2))),
    u.stripeMix,
  )
    .mul(2)
    .sub(1);
  const look: N = normalize(p.sub(cameraPosition.xz));
  const lean: N = mow.mul(abs(look.y).mul(0.5).add(0.62));
  // night turf: deep green-black, lit only by the four floodlights
  const base: N = mix(color(0x0f2417), color(0x2a5434), blade.mul(0.7).add(0.06));
  const dry: N = mix(base, color(0x35513a), clamp(b3.sub(0.4).mul(0.9), 0, 0.22).mul(u.worn));
  let grass: N = dry.mul(lean.mul(u.bands).add(1));

  /* markings: exact dimensions, thinned rather than broken up when they are far away */
  const w = 0.06;
  const stroke = (d: N, half = w): N => {
    const e: N = max(fwidth(d), 0.001);
    return clamp(float(half).sub(abs(d)).div(e).add(0.5), 0, 1).mul(clamp(float(half * 2).div(e), 0.3, 1));
  };
  const box = (q: N, hx: number, hy: number): N => {
    const d: N = abs(q).sub(vec2(hx, hy));
    return length(max(d, 0)).add(min(max(d.x, d.y), 0));
  };
  const e: N = vec2(float(L / 2).sub(ax), p.y);
  const outer: N = max(stroke(box(p, L / 2 - w, W / 2 - w)), stroke(p.x).mul(inside));
  const area: N = max(stroke(box(e.sub(vec2(8.25, 0)), 8.25, 20.16)), stroke(box(e.sub(vec2(2.75, 0)), 2.75, 9.16)));
  const spot: N = float(1).sub(smoothstep(0.1, 0.14, length(e.sub(vec2(11, 0)))));
  const dee: N = stroke(length(e.sub(vec2(11, 0))).sub(9.15)).mul(step(16.5, e.x));
  const ring: N = max(stroke(length(p).sub(9.15)), float(1).sub(smoothstep(0.1, 0.14, length(p))));
  const corner: N = stroke(length(vec2(ax.sub(L / 2), az.sub(W / 2))).sub(1));
  const inner: N = max(max(max(area, spot), max(dee, ring)), corner).mul(u.boxes);
  const marks: N = max(outer, inner).mul(inside).mul(u.lines);

  /* paint: two layers, a new one is rolled over the old along the length of the pitch */
  const uv: N = vec2(p.x.add(L / 2).div(L), p.y.add(W / 2).div(W));
  const roll: N = smoothstep(-0.04, 0.04, wipe.mul(1.08).sub(0.04).sub(uv.x));
  const layerA: N = texA.sample(uv),
    layerB: N = texB.sample(uv);
  const paint: N = mix(layerA, layerB, roll);
  grass = painted(grass, paint.mul(inside), blade);
  grass = painted(grass, vec2(marks, 0).xxxx.mul(vec2(1, 0).xxxx), blade);

  const mat = new THREE.MeshLambertNodeMaterial(); // grass has no shine: a glossy term turns it grey at eye level
  mat.colorNode = grass;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(L + 13, W + 13).rotateX(-Math.PI / 2), mat);
  mesh.receiveShadow = true;
  group.add(mesh);

  const paintNow: Pitch["paint"] = (facing, draw) => {
    // the layer now on show becomes A, the new one B
    [front, back] = [back, front];
    const g = back.c.getContext("2d")!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, back.c.width, back.c.height);
    const k = back.c.width / L;
    if (facing === "wide") g.setTransform(k, 0, 0, k, 0, 0);
    else g.setTransform(0, -k, k, 0, 0, W * k);
    draw?.(g);
    back.t.needsUpdate = true;
    texA.value = front.t;
    texB.value = back.t;
    wipe.value = 0;
  };
  return {
    group,
    u,
    paint: paintNow,
    wipe,
    bladeTexture: blades,
    dispose: () => {
      blades.dispose();
      front.t.dispose();
      back.t.dispose();
    },
  };
}

/** Condensed type for paint. Canvas has no variable-axis syntax, only named widths. */
export function paintFont(g: CanvasRenderingContext2D, size: number, weight = 700, narrow = true) {
  g.font = `${weight} ${size}px "Chakra Petch"`;
  (g as unknown as { fontStretch: string }).fontStretch = narrow ? "condensed" : "normal";
}
/** The largest size at which the text fits, so a name is never cut. */
export function fitText(g: CanvasRenderingContext2D, s: string, width: number, size: number, weight = 700) {
  paintFont(g, 100, weight);
  const w = g.measureText(s).width / 100;
  const fit = Math.min(size, width / w);
  paintFont(g, fit, weight);
  return fit;
}
/** The widest figure a column of chances can hold: its size is the size of them all. */
export const WIDEST = ">99.9%";
/** A figure with its last sign at x, every digit on the same width, so that the decimals of a column stand under each other. Gives back its width. */
export function figure(
  g: CanvasRenderingContext2D,
  s: string,
  x: number,
  y: number,
  room: number,
  size: number,
  weight = 700,
): number {
  paintFont(g, size, weight);
  const digit = Math.max(...[..."0123456789"].map((d) => g.measureText(d).width)),
    wide = (c: string) => (/\d/.test(c) ? digit : g.measureText(c).width),
    total = (v: string) => [...v].reduce((a, c) => a + wide(c), 0);
  const each = [...s].map(wide),
    k = Math.min(1, room / total(s.endsWith("%") ? WIDEST : s));
  if (k < 1) paintFont(g, size * k, weight);
  const was = g.textAlign;
  g.textAlign = "center";
  let at = x;
  for (let i = s.length; i--;) {
    const w = each[i]! * k;
    g.fillText(s[i]!, at - w / 2, y);
    at -= w;
  }
  g.textAlign = was;
  return x - at;
}
