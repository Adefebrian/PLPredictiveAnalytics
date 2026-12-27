/**
 * The LED boards round the pitch: leaning cabinets with a frame and a padded top,
 * panels of ten metres, single diodes when you come close, and light on the grass
 * in front of them. The owner's four lines are always up. News, such as a goal,
 * wipes over every second panel and leaves the others standing.
 */
import * as THREE from "three/webgpu";
import {
  attribute,
  cameraPosition,
  dFdx,
  dFdy,
  dot,
  float,
  floor,
  fract,
  fwidth,
  hash,
  max,
  min,
  mix,
  mod,
  normalWorld,
  normalize,
  positionWorld,
  smoothstep,
  step,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import { BOARDS } from "../../../rights/rights.ts";

type N = any; // TSL nodes chain at runtime; their static types add nothing here
const PANEL = 10,
  HIGH = 0.95,
  LEAN = 0.12,
  W = 2048,
  H = 192,
  YELLOW = "#fcee0a",
  INK = "#0a0b0d",
  PAPER = "#e9edee",
  SLATE = "#262a2e";
type Ctx = CanvasRenderingContext2D;
type Sign = (c: Ctx) => void;

/** Own pictograms on a 100 by 100 field, one line weight: a globe, an envelope, a card with a person, a camera. */
const SIGNS: Sign[] = [
  (c) => {
    c.beginPath();
    c.arc(50, 50, 40, 0, 7);
    c.moveTo(10, 50);
    c.lineTo(90, 50);
    c.moveTo(68, 50);
    c.ellipse(50, 50, 18, 40, 0, 0, 7);
    c.stroke();
  },
  (c) => {
    c.strokeRect(8, 20, 84, 60);
    c.beginPath();
    c.moveTo(10, 24);
    c.lineTo(50, 56);
    c.lineTo(90, 24);
    c.stroke();
  },
  (c) => {
    c.strokeRect(8, 16, 84, 68);
    c.beginPath();
    c.arc(34, 42, 10, 0, 7);
    c.moveTo(18, 70);
    c.quadraticCurveTo(34, 50, 50, 70);
    c.moveTo(62, 40);
    c.lineTo(80, 40);
    c.moveTo(62, 58);
    c.lineTo(80, 58);
    c.stroke();
  },
  (c) => {
    c.beginPath();
    c.moveTo(8, 28);
    c.lineTo(30, 28);
    c.lineTo(38, 16);
    c.lineTo(62, 16);
    c.lineTo(70, 28);
    c.lineTo(92, 28);
    c.lineTo(92, 82);
    c.lineTo(8, 82);
    c.closePath();
    c.moveTo(68, 54);
    c.arc(50, 54, 18, 0, 7);
    c.stroke();
  },
];
/** Ground, writing, and the tile behind the pictogram. */
const LOOKS: [string, string, string, string][] = [
  [YELLOW, INK, INK, YELLOW],
  [INK, PAPER, YELLOW, INK],
  [PAPER, INK, INK, PAPER],
  [SLATE, YELLOW, YELLOW, INK],
];

/** One panel: a cut tile with its sign, the words as large as they fit, and slanted bars running out to the right. */
const panel = (
  c: Ctx,
  x: number,
  text: string,
  [ground, ink, tile, mark]: [string, string, string, string],
  sign: Sign | null,
  bars = 5,
) => {
  c.save();
  c.beginPath();
  c.rect(x, 0, W, H);
  c.clip();
  c.fillStyle = ground;
  c.fillRect(x, 0, W, H);
  // A second tone on a slant gives the ground depth, the way printed boards do it.
  c.fillStyle = ground === INK || ground === SLATE ? "#ffffff" : "#000000";
  c.globalAlpha = 0.06;
  c.beginPath();
  c.moveTo(x + W * 0.52, 0);
  c.lineTo(x + W, 0);
  c.lineTo(x + W, H);
  c.lineTo(x + W * 0.52 - H, H);
  c.fill();
  c.globalAlpha = 1;
  let left = x + 44;
  if (sign) {
    const s = 148,
      y = (H - s) / 2;
    c.fillStyle = tile;
    c.beginPath();
    c.moveTo(left, y);
    c.lineTo(left + s, y);
    c.lineTo(left + s, y + s - 34);
    c.lineTo(left + s - 34, y + s);
    c.lineTo(left, y + s);
    c.fill();
    c.save();
    c.translate(left + 26, y + 26);
    c.scale(0.96, 0.96);
    c.strokeStyle = mark;
    c.lineWidth = 8;
    c.lineJoin = c.lineCap = "round";
    sign(c);
    c.restore();
    left += s + 40;
  }
  const room = x + W - 64 - left;
  let size = 128;
  do c.font = `700 ${size}px "Chakra Petch"`;
  while (c.measureText(text).width > room && (size -= 4) > 60);
  const wide = c.measureText(text).width;
  c.fillStyle = ink;
  c.textAlign = "left";
  c.textBaseline = "middle";
  c.fillText(text, left, H / 2 + size * 0.05);
  const from = left + wide + 90,
    gap = 58;
  c.fillStyle = tile;
  for (let i = 0; i < bars; i++) {
    const b = from + i * gap;
    if (b + 40 + H * 0.5 > x + W - 24) break;
    c.globalAlpha = 1 - i / (bars + 1);
    c.beginPath();
    c.moveTo(b + H * 0.5, 22);
    c.lineTo(b + H * 0.5 + 28, 22);
    c.lineTo(b + 28, H - 22);
    c.lineTo(b, H - 22);
    c.fill();
  }
  c.globalAlpha = 1;
  c.fillStyle = "#050607";
  c.fillRect(x, 0, 7, H);
  c.fillRect(x + W - 7, 0, 7, H);
  c.restore();
};
const sheet = (panels: number) => {
  const canvas = document.createElement("canvas");
  canvas.width = W * panels;
  canvas.height = H;
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return { c: canvas.getContext("2d")!, t };
};

export function createBoards(scene: THREE.Object3D, near: THREE.Object3D) {
  const own = sheet(4),
    news = sheet(2);
  let drawn = false,
    want = 0;
  /** Where the panels have slid to, as a share of the 80 metre loop. */
  const slide = uniform(0),
    /** 0 the owner's lines everywhere, 1 news on every second panel. */ on = uniform(0);
  (on as N).onFrameUpdate((f: { deltaTime: number }) => {
    const d = want - (on.value as number);
    return Math.abs(d) < 0.001
      ? want
      : (on.value as number) + Math.sign(d) * Math.min(Math.abs(d), Math.min(0.05, f.deltaTime) / 0.55);
  });

  const span: N = attribute("span", "float"),
    along: N = (uv() as N).x.mul(span),
    q: N = along.div(PANEL).add((slide as N).mul(8));
  const cell: N = floor(q),
    f: N = fract(q),
    odd: N = mod(cell, 2),
    j: N = mod(floor(cell.div(2)), 4);
  /** The picture at height v. Every contact comes by once on the odd panels and once on the even ones, never twice side by side. */
  const show = (v: N, level: number | null): N => {
    const u1: N = mix(mod(j.add(2), 4), j, odd)
        .add(f)
        .div(4),
      u2: N = mod(j, 2).add(f).div(2),
      dx: N = dFdx(q),
      dy: N = dFdy(q),
      dvx: N = dFdx(v),
      dvy: N = dFdy(v);
    const read = (t: THREE.Texture, u: N, n: number): N =>
      level === null
        ? (texture(t, vec2(u, v)) as N).grad(vec2(dx.div(n), dvx), vec2(dy.div(n), dvy))
        : (texture(t, vec2(u, v)) as N).level(float(level));
    return mix(
      read(own.t, u1, 4).rgb,
      read(news.t, u2, 2).rgb,
      step(f.mul(0.88).add(v.mul(0.1)).add(0.01), on as N).mul(odd.oneMinus()),
    );
  };

  const face = new THREE.MeshBasicNodeMaterial({ toneMapped: false, fog: false }),
    v0: N = (uv() as N).y;
  const unit: N = along.div(2),
    tile: N = hash(floor(unit)).mul(0.07).add(0.93),
    seam: N = smoothstep(
      float(0.004),
      float(0.004).add(max(fwidth(unit), 0.002)),
      min(fract(unit), fract(unit).oneMinus()),
    ),
    far: N = smoothstep(0.004, 0.03, fwidth(unit)).oneMinus();
  const grid: N = vec2(along, v0.mul(HIGH)).mul(100),
    pitch: N = max(fwidth(grid.x), fwidth(grid.y)),
    cellAt: N = fract(grid).sub(0.5),
    diode: N = smoothstep(0.52, 0.3, cellAt.length()),
    close: N = smoothstep(0.2, 0.55, pitch).oneMinus();
  const eye: N = normalize((cameraPosition as N).sub(positionWorld)),
    facing: N = max(dot(eye, normalWorld as N), 0)
      .pow(0.45)
      .mul(0.3)
      .add(0.68);
  const band: N = fract(
      q
        .mul(0.25)
        .sub((slide as N).mul(24))
        .add(v0.mul(0.035)),
    ),
    sweep: N = smoothstep(0.0, 0.05, band).mul(smoothstep(0.05, 0.11, band).oneMinus());
  const lamp: N = show(v0, null);
  face.colorNode = lamp
    .mul(tile)
    .mul(mix(float(1), seam.mul(0.55).add(0.45), far))
    .mul(mix(float(1), diode.mul(1.05).add(0.2), close))
    .mul(facing)
    .mul(sweep.mul(0.16).add(1))
    .mul(v0.mul(0.1).add(0.95));

  /* what the panels throw on the grass: their own colours, blurred, gone after two metres */
  const pool = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      fog: false,
    }),
    out: N = (uv() as N).y.oneMinus();
  const grass: N = vec3(0.34, 0.46, 0.2),
    soft: N = show(float(0.5), 6);
  pool.colorNode = soft.mul(grass).mul(0.5);
  pool.opacityNode = out.oneMinus().pow(2.6);

  const metal = new THREE.MeshStandardMaterial({ color: 0x1a1e22, roughness: 0.42, metalness: 0.7 }),
    pad = new THREE.MeshStandardMaterial({ color: 0x31373c, roughness: 0.78 }),
    foot = new THREE.MeshStandardMaterial({ color: 0x0e1013, roughness: 0.9 });
  for (const [len, x, z, turn, to] of [
    [106, 0, -37.6, 0, scene],
    [66, -57.4, 0, Math.PI / 2, scene],
    [66, 57.4, 0, -Math.PI / 2, scene],
    [106, 0, 37.6, Math.PI, near],
  ] as const) {
    const g = new THREE.Group(),
      lean = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = turn;
    lean.position.y = 0.1;
    lean.rotation.x = -LEAN;
    g.add(lean);
    to.add(g);
    const withSpan = (p: THREE.PlaneGeometry) => {
      p.setAttribute(
        "span",
        new THREE.BufferAttribute(new Float32Array(p.getAttribute("position")!.count).fill(len), 1),
      );
      return p;
    };
    const add = (
      geo: THREE.BufferGeometry,
      m: THREE.Material,
      px: number,
      y: number,
      pz: number,
      parent: THREE.Object3D = lean,
    ) => {
      const o = new THREE.Mesh(geo, m);
      o.position.set(px, y, pz);
      o.receiveShadow = true;
      parent.add(o);
      return o;
    };
    add(withSpan(new THREE.PlaneGeometry(len, HIGH)), face, 0, HIGH / 2 + 0.04, 0);
    add(new THREE.BoxGeometry(len + 0.16, HIGH + 0.08, 0.16), metal, 0, HIGH / 2 + 0.04, -0.09);
    add(new THREE.BoxGeometry(len + 0.16, 0.04, 0.05), metal, 0, 0.02, 0.01);
    add(new THREE.CylinderGeometry(0.075, 0.075, len + 0.16, 14).rotateZ(Math.PI / 2), pad, 0, HIGH + 0.09, -0.05);
    for (const s of [-1, 1])
      add(new THREE.BoxGeometry(0.06, HIGH + 0.1, 0.2), metal, s * (len / 2 + 0.06), HIGH / 2 + 0.05, -0.06);
    const feet = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.1, 0.62), foot, Math.floor(len / 2) + 1),
      o = new THREE.Object3D();
    for (let i = 0; i < feet.count; i++) {
      o.position.set(-len / 2 + i * 2, 0.05, -0.16);
      o.updateMatrix();
      feet.setMatrixAt(i, o.matrix);
    }
    g.add(feet);
    const p = add(withSpan(new THREE.PlaneGeometry(len, 2.6)), pool, 0, 0.014, 1.33, g);
    p.rotation.x = -Math.PI / 2;
    p.receiveShadow = false;
    p.renderOrder = 1;
  }

  /** `lines` is the news, longest two used; none clears it. The colour is the ground behind the news. */
  const boards = (lines: string[], ground: string, ink: string) => {
    if (!drawn) {
      drawn = true;
      BOARDS.forEach((t, i) => panel(own.c, i * W, t, LOOKS[i]!, SIGNS[i]!));
      own.t.needsUpdate = true;
    }
    if (lines.length) {
      panel(news.c, 0, lines[0]!, [ground, ink, ink, ground], null, 9);
      panel(news.c, W, lines[1] ?? lines[0]!, [ink, ground, ground, ink], null, 14);
      news.t.needsUpdate = true;
    }
    want = lines.length ? 1 : 0;
  };
  return { boards, slide };
}
