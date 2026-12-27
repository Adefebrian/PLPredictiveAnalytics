/**
 * What the officials wear and hold, and what the review shows. The referee and his assistants are ordinary figures,
 * nobody in particular. Flags, the card and the screen beside the pitch are drawn here; where everybody stands and
 * when they signal comes from officials.ts.
 */
import * as THREE from "three/webgpu";
import { attribute, float, fract, mix, positionLocal, sin, step, uniform, uv, vec3 } from "three/tsl";
import type { Person, Kit } from "../../../assets/footballer/figures.ts";
import type { Grip } from "../../../assets/footballer/rig.ts";
import { CREW, FAR, FOURTH, MONITOR, NEAR, REF, type Crew, type Sign } from "./officials.ts";
import type { Check, stageMatch } from "./match.ts";

type N = any; // TSL nodes chain at runtime; their static types add nothing here
type Match = ReturnType<typeof stageMatch>;
type Official = ReturnType<Crew["at"]>[number];
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v)),
  ease = (t: number) => {
    const u = clamp(t, 0, 1);
    return u * u * (3 - 2 * u);
  };

/* ---------- clothes ---------- */
const lab = (hex: string) => {
  const c = new THREE.Color(hex),
    l = Math.cbrt(0.4122 * c.r + 0.5363 * c.g + 0.0515 * c.b),
    m = Math.cbrt(0.2119 * c.r + 0.6807 * c.g + 0.1074 * c.b),
    s = Math.cbrt(0.0883 * c.r + 0.2817 * c.g + 0.63 * c.b);
  return [
    0.2105 * l + 0.7936 * m - 0.0041 * s,
    1.978 * l - 2.4286 * m + 0.4506 * s,
    0.0259 * l + 0.7828 * m - 0.8087 * s,
  ] as const;
};
const apart = (a: string, b: string) => {
  const x = lab(a),
    y = lab(b);
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
};
/** Whatever shirt is hardest to confuse with the four already on the pitch. */
export const refereeShirt = (taken: string[]) =>
  ["#17191c", "#e4da2a", "#38b7c9", "#e2568a", "#5fb548"]
    .map((c) => ({ c, d: Math.min(...taken.map((t) => apart(c, t))) }))
    .sort((a, b) => b.d - a.d)[0]!.c;
export const crewPeople = (taken: string[]): Person[] => {
  const shirt = refereeShirt(taken),
    kit: Kit = { shirt, second: shirt === "#17191c" ? "#c9d0d4" : "#17191c", shorts: "#17191c", socks: "#17191c" },
    suit: Kit = { shirt: "#1d2226", second: "#8a949c", shorts: "#1d2226", socks: "#1d2226" };
  return ["Match referee", "Assistant one", "Assistant two", "Fourth official", "Review assistant"].map(
    (name, i): Person => ({
      kit: i < 3 ? kit : suit,
      name,
      number: null,
      height: [1.85, 1.8, 1.78, 1.84, 1.79][i],
      team: 0,
      official: true,
      coat: i > 2,
    }),
  );
};

/* ---------- signals ---------- */
/** Where his hands go for each signal, as a place in the world the arm reaches for. */
export function gesture(o: Official, i: number, t: number, facing: number): Grip | undefined {
  const s: Sign | null = o.sign;
  if (!s || o.up < 0.002) return undefined;
  const sn = Math.sin(facing),
    cs = Math.cos(facing),
    at = (ahead: number, left: number, y: number) => ({
      x: o.x + sn * ahead + cs * left,
      y,
      z: o.z + cs * ahead - sn * left,
    });
  const inward = i === FAR ? 0 : Math.PI,
    look = Math.atan2(o.eye.x - o.x, o.eye.z - o.z),
    one = (to: Grip["to"], face = look, turn = 0.9): Grip => ({ left: 0, right: o.up, to, face, turn: turn * o.up });
  const since = t - s.from;
  if (s.kind === "flag") {
    // straight up first; once play has stopped it points to where on the pitch it was
    const low = ease((since - 1.5) / 0.45),
      depth = s.to ? Math.abs(s.to.z - o.z) : 34,
      a = clamp((depth - 34) / 23, -1, 1) * 0.72,
      l = mix2(1.5, a, low);
    return one(at(0.72 * Math.cos(l) + 0.06, -0.2, 1.5 + 0.72 * Math.sin(l)), inward, 1);
  }
  if (s.kind === "card") return one(at(0.22, -0.2, 2.24));
  if (s.kind === "arm") return one(at(0.06, -0.18, 2.34), facing, 0);
  if (s.kind === "ear") return one(at(0.06, -0.24, 1.7), facing, 0);
  if (s.kind === "board") return { left: o.up, right: o.up, to: at(0.3, 0, 2.02), face: 0, turn: o.up, wide: 0.27 };
  if (s.kind === "whistle") return one(at(0.24, -0.08, 1.62), facing, 0);
  if (s.kind === "point") return one(at(0.8, -0.16, 1.5));
  /* the outline of a screen, drawn once with both hands: out along the top, down, and together again */
  const u = (since % 1.1) / 1.1,
    wide = u < 0.35 ? 0.05 + 0.25 * ease(u / 0.35) : u < 0.65 ? 0.3 : 0.3 - 0.25 * ease((u - 0.65) / 0.35),
    y = 1.58 - 0.36 * ease((u - 0.35) / 0.3);
  return { left: o.up, right: o.up, to: at(0.5, 0, y), face: facing, turn: 0, wide };
}
const mix2 = (a: number, b: number, u: number) => a + (b - a) * u;

/* ---------- the picture the review looks at ---------- */
const NIGHT = "#0a0b0d",
  GRASS = "#12271f",
  PAPER = "#f3f5f6",
  LINE = "rgba(243,245,246,.4)",
  YELLOW = "#fcee0a";
/** The moment that is judged: the last pass for an offside, the contact for a foul, the ball for the rest. */
export const momentOf = (M: Match, c: Check) => {
  const s = M.scenes[c.scene]!;
  if (c.reason === "offside" || s.offside) {
    const k = s.offside
      ? s.offside.act
      : M.acts.findLastIndex((a) => a.free < s.shot - 0.05 && (a.out === "pass" || a.out === "high"));
    const a = M.acts[k];
    if (a) return { t: a.free, about: "offside" as const, who: s.offside?.who ?? M.acts[k + 1]?.who ?? s.star };
  }
  if (s.foul) return { t: s.shot, about: "contact" as const, who: s.foul.offender };
  if (c.about === "penalty") return { t: Math.max(s.start, c.from - 0.4), about: "contact" as const, who: s.star };
  if (c.reason === "ball out of play") {
    const a = M.acts
      .filter((q) => q.by === "feet" && q.recv >= s.start - 1 && q.recv < s.shot)
      .sort((x, y) => Math.abs(y.a.z) - Math.abs(x.a.z))[0];
    if (a) return { t: a.recv, about: "ball" as const, who: a.who };
  }
  return { t: s.shot, about: "ball" as const, who: s.star };
};
/** Draws that moment from above: the last line for an offside, a ring round whoever is looked at. */
export function freeze(
  c: CanvasRenderingContext2D,
  W: number,
  H: number,
  M: Match,
  k: Check,
  shirts: (i: number) => string,
) {
  const m = momentOf(M, k),
    ball = M.ballOnly(m.t),
    men = Array.from({ length: 22 }, (_, i) => ({ ...M.look(m.t, i) })),
    who = men[m.who]!,
    side = m.who < 11 ? 0 : 1,
    dir = side ? -1 : 1;
  const depth = men
      .map((p, i) => ({ i, a: p.x * dir }))
      .filter((p) => (p.i < 11 ? 0 : 1) !== side)
      .sort((a, b) => b.a - a.a),
    line = depth[1] ?? depth[0]!,
    wide = m.about === "offside" ? 30 : 19,
    px = W / wide,
    cx = clamp(
      m.about === "offside" ? (who.x + line.a * dir) / 2 : m.about === "ball" ? ball.x : who.x,
      -52.5 + wide * 0.3,
      52.5 - wide * 0.3,
    ),
    tall = H / px,
    cz = clamp(
      m.about === "offside" ? (who.z + men[line.i]!.z) / 2 : m.about === "ball" ? ball.z : who.z,
      -34 + tall * 0.35,
      34 - tall * 0.35,
    );
  const X = (x: number) => W / 2 + (x - cx) * px,
    Y = (z: number) => H / 2 + (z - cz) * px;
  c.save();
  c.fillStyle = NIGHT;
  c.fillRect(0, 0, W, H);
  c.beginPath();
  c.rect(0, 0, W, H);
  c.clip();
  c.fillStyle = GRASS;
  c.fillRect(X(-52.5), Y(-34), 105 * px, 68 * px);
  c.strokeStyle = LINE;
  c.lineWidth = Math.max(1.5, px * 0.11);
  const box = (a: number, b: number) => {
    for (const s of [-1, 1]) c.strokeRect(s < 0 ? X(-52.5) : X(52.5 - a), Y(-b), a * px, b * 2 * px);
  };
  c.strokeRect(X(-52.5), Y(-34), 105 * px, 68 * px);
  box(16.5, 20.16);
  box(5.5, 9.16);
  c.beginPath();
  c.moveTo(X(0), Y(-34));
  c.lineTo(X(0), Y(34));
  c.stroke();
  c.fillStyle = "rgba(243,245,246,.2)";
  for (const s of [-1, 1]) c.fillRect(s < 0 ? X(-54.6) : X(52.5), Y(-3.66), 2.1 * px, 7.32 * px);
  const r = Math.max(6, px * 0.62),
    dot = (p: { x: number; z: number }, i: number) => {
      c.beginPath();
      c.arc(X(p.x), Y(p.z), r, 0, 7);
      c.fillStyle = shirts(i);
      c.fill();
      c.lineWidth = 2;
      c.strokeStyle = NIGHT;
      c.stroke();
    };
  if (m.about === "offside") {
    const x = X(Math.max(line.a, ball.x * dir, 0) * dir);
    c.fillStyle = "rgba(252,238,10,.13)";
    c.fillRect(dir > 0 ? x : 0, 0, dir > 0 ? W - x : x, H);
    c.strokeStyle = YELLOW;
    c.lineWidth = 2.5;
    c.beginPath();
    c.moveTo(x, 0);
    c.lineTo(x, H);
    c.stroke();
  }
  men.forEach((p, i) => {
    if (!M.sentOff(i, m.t)) dot(p, i);
  });
  c.strokeStyle = PAPER;
  c.lineWidth = 3;
  for (const i of m.about === "offside"
    ? [m.who]
    : m.about === "contact" && M.scenes[k.scene]!.foul
      ? [m.who, M.scenes[k.scene]!.foul!.victim]
      : m.about === "contact"
        ? [m.who]
        : []) {
    c.beginPath();
    c.arc(X(men[i]!.x), Y(men[i]!.z), r + 5, 0, 7);
    c.stroke();
  }
  c.beginPath();
  c.arc(X(ball.x), Y(ball.z), Math.max(4, px * 0.24), 0, 7);
  c.fillStyle = "#fff";
  c.fill();
  c.lineWidth = 2;
  c.strokeStyle = NIGHT;
  c.stroke();
  if (m.about === "ball") {
    c.beginPath();
    c.arc(X(ball.x), Y(ball.z), r + 6, 0, 7);
    c.strokeStyle = YELLOW;
    c.lineWidth = 3;
    c.stroke();
  }
  c.restore();
}

/* ---------- what is in their hands and beside the pitch ---------- */
export function createProps(scene: THREE.Scene, bones: { name: string }[], numberOf: (name: string) => number | null) {
  const other = bones.findIndex((b) => b.name === "L_Hand") * 3,
    hand = bones.findIndex((b) => b.name === "R_Hand") * 3,
    elbow = bones.findIndex((b) => b.name === "R_Forearm") * 3,
    clock = uniform(0);
  const pole = new THREE.MeshStandardMaterial({ color: 0x24282c, roughness: 0.45, metalness: 0.4 }),
    cloth = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, side: THREE.DoubleSide });
  {
    // four squares, yellow and orange; free at the far end, so it waves most there
    const p: N = positionLocal,
      out: N = (uv() as N).x,
      q: N = (uv() as N).mul(2).floor(),
      odd: N = step(0.5, fract(q.x.add(q.y).mul(0.5))),
      t: N = (clock as N).mul(9).add(attribute("lag", "float") as N);
    cloth.colorNode = mix(vec3(0.86, 0.72, 0.02), vec3(0.8, 0.13, 0.03), odd);
    cloth.positionNode = p.add(
      vec3(
        0,
        sin(t.sub(out.mul(4)))
          .mul(out)
          .mul(0.018) as N,
        sin(t.mul(0.8).sub(out.mul(5.5)).add(p.y.mul(5)))
          .mul(out)
          .mul(0.05) as N,
      ),
    );
  }
  const flags = [0, 1].map((k) => {
    const g = new THREE.Group(),
      stick = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.62, 8).translate(0, 0.2, 0), pole),
      shape = new THREE.PlaneGeometry(0.36, 0.32, 10, 6).translate(0.18, 0.35, 0);
    shape.setAttribute(
      "lag",
      new THREE.BufferAttribute(new Float32Array(shape.getAttribute("position").count).fill(k * 2.4), 1),
    );
    const sheet = new THREE.Mesh(shape, cloth);
    stick.castShadow = sheet.castShadow = true;
    g.add(stick, sheet);
    g.matrixAutoUpdate = false;
    g.traverse((o) => {
      o.frustumCulled = false;
    });
    scene.add(g);
    return { g, hang: new THREE.Vector3(1, 0, 0) };
  });
  const cardMat = new THREE.MeshStandardMaterial({ roughness: 0.55, side: THREE.DoubleSide }),
    card = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.13).translate(0, 0.085, 0), cardMat);
  card.castShadow = true;
  card.visible = false;
  card.matrixAutoUpdate = false;
  card.frustumCulled = false;
  scene.add(card);

  /* the screen: a hooded monitor on a stand, facing the pitch */
  const stand = new THREE.Group(),
    dark = new THREE.MeshStandardMaterial({ color: 0x16191c, roughness: 0.6, metalness: 0.25 }),
    put = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), dark);
      b.position.set(x, y, z);
      b.castShadow = b.receiveShadow = true;
      stand.add(b);
      return b;
    };
  put(0.62, 0.04, 0.5, 0, 0.02, 0);
  put(0.07, 1.2, 0.07, 0, 0.62, -0.04);
  const head = new THREE.Group();
  head.position.y = MONITOR.y;
  head.rotation.x = -0.12;
  stand.add(head);
  for (const [w, h, d, x, y, z] of [
    [0.8, 0.5, 0.05, 0, 0, -0.03],
    [0.8, 0.02, 0.3, 0, 0.25, 0.12],
    [0.02, 0.5, 0.3, -0.4, 0, 0.12],
    [0.02, 0.5, 0.3, 0.4, 0, 0.12],
  ] as const) {
    const b = put(w, h, d, x, y, z);
    head.add(b);
  }
  const paper = document.createElement("canvas");
  paper.width = 640;
  paper.height = 384;
  const view = new THREE.CanvasTexture(paper);
  view.colorSpace = THREE.SRGBColorSpace;
  view.anisotropy = 4;
  const glass = new THREE.Mesh(
    new THREE.PlaneGeometry(0.74, 0.444),
    new THREE.MeshBasicMaterial({ map: view, toneMapped: false }),
  );
  glass.position.z = 0.002;
  head.add(glass);
  stand.position.set(MONITOR.x, 0, MONITOR.z);
  scene.add(stand);
  const idle = () => {
    const c = paper.getContext("2d")!;
    c.fillStyle = "#101317";
    c.fillRect(0, 0, 640, 384);
    c.fillStyle = "#8a949c";
    c.font = `700 92px "Chakra Petch"`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText("VAR", 320, 196);
    view.needsUpdate = true;
  };
  idle();

  /* the board: red for the man who leaves, green for the man who comes on, on both faces */
  const leds = document.createElement("canvas");
  leds.width = 512;
  leds.height = 256;
  const lit = new THREE.CanvasTexture(leds);
  lit.colorSpace = THREE.SRGBColorSpace;
  lit.anisotropy = 8;
  const plate = new THREE.Group(),
    shell = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.36, 0.045), dark),
    face = new THREE.MeshBasicMaterial({ map: lit, toneMapped: false }),
    front = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.3), face),
    rear = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.3), face);
  front.position.z = 0.0235;
  rear.position.z = -0.0235;
  rear.rotation.y = Math.PI;
  shell.castShadow = true;
  plate.add(shell, front, rear);
  plate.visible = false;
  plate.traverse((o) => {
    o.frustumCulled = false;
  });
  scene.add(plate);
  let written = "";
  const write = (off: string, on: string) => {
    const key = `${off}>${on}`;
    if (key === written) return;
    written = key;
    const c = leds.getContext("2d")!;
    c.fillStyle = "#0b0d0f";
    c.fillRect(0, 0, 512, 256);
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = `700 190px "Chakra Petch"`;
    [
      [off, 128, "#ff4b57"],
      [on, 384, "#3fd07a"],
    ].forEach(([n, x, tone]) => {
      c.fillStyle = tone as string;
      c.fillText(String(numberOf(n as string) ?? "-"), x as number, 136, 226);
    });
    c.fillStyle = "#2b3036";
    c.fillRect(254, 34, 4, 188);
    lit.needsUpdate = true;
  };

  const up = new THREE.Vector3(),
    out = new THREE.Vector3(),
    third = new THREE.Vector3(),
    basis = new THREE.Matrix4(),
    grab = (now: ArrayLike<number>) => {
      up.set(now[hand]! - now[elbow]!, now[hand + 1]! - now[elbow + 1]!, now[hand + 2]! - now[elbow + 2]!).normalize();
    };
  /** `bodies` are the officials' joints in the order of the crew. */
  const update = (crew: Official[], bodies: ArrayLike<number>[], dt: number, time: number) => {
    clock.value = time;
    [FAR, NEAR].forEach((i, k) => {
      const f = flags[k]!,
        now = bodies[i]!,
        o = crew[i]!;
      grab(now); // hangs down and trails behind him
      out.set(-o.vx * 0.16 + 0.12, -1, -o.vz * 0.16 + (i === FAR ? 0.25 : -0.25)).addScaledVector(up, -out.dot(up));
      if (out.lengthSq() < 1e-4) out.set(1, 0, 0).addScaledVector(up, -up.x);
      out.normalize();
      f.hang
        .lerp(out, 1 - Math.exp(-9 * Math.max(dt, 0.001)))
        .addScaledVector(up, -f.hang.dot(up))
        .normalize();
      third.crossVectors(f.hang, up);
      basis
        .makeBasis(f.hang, up, third)
        .setPosition(now[hand]! + up.x * 0.08, now[hand + 1]! + up.y * 0.08, now[hand + 2]! + up.z * 0.08);
      f.g.matrix.copy(basis);
      f.g.matrixWorldNeedsUpdate = true;
    });
    const f4 = crew[FOURTH]!,
      held = bodies[FOURTH]!;
    plate.visible = f4.sign?.kind === "board" && f4.up > 0.3;
    if (plate.visible) {
      const p = f4.sign!.pair!;
      write(p.off, p.on);
      const x = held[other]! - held[hand]!,
        z = held[other + 2]! - held[hand + 2]!;
      plate.position.set(
        (held[hand]! + held[other]!) / 2,
        (held[hand + 1]! + held[other + 1]!) / 2 + 0.13,
        (held[hand + 2]! + held[other + 2]!) / 2,
      );
      plate.rotation.set(0, Math.atan2(-z, x), 0);
    }
    const r = crew[REF]!,
      s = r.sign;
    card.visible = s?.kind === "card" && r.up > 0.35;
    if (card.visible) {
      cardMat.color.set(s!.card === "red" ? "#e01f33" : "#f0cf1a");
      grab(bodies[REF]!);
      const now = bodies[REF]!;
      out
        .set(Math.cos(Math.atan2(r.eye.x - r.x, r.eye.z - r.z)), 0, -Math.sin(Math.atan2(r.eye.x - r.x, r.eye.z - r.z)))
        .addScaledVector(up, -out.dot(up))
        .normalize();
      third.crossVectors(out, up);
      card.matrix
        .makeBasis(out, up, third)
        .setPosition(now[hand]! + up.x * 0.07, now[hand + 1]! + up.y * 0.07, now[hand + 2]! + up.z * 0.07);
      card.matrixWorldNeedsUpdate = true;
    }
  };
  return {
    update,
    /** Puts a picture on the screen beside the pitch, or none. */ show: (
      draw: ((c: CanvasRenderingContext2D, w: number, h: number) => void) | null,
    ) => {
      if (!draw) return idle();
      draw(paper.getContext("2d")!, 640, 384);
      view.needsUpdate = true;
    },
  };
}
void float;
void CREW;
