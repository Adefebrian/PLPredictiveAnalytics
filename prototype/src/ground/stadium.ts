/**
 * The ground as an architect's model: four separate stands, open corners, the way
 * older English grounds grew. Pale card and steel; only the grass, the seats and
 * the people carry colour. Everything is generated, so it costs no download.
 */
import * as THREE from "three/webgpu";
import {
  attribute,
  clamp,
  color,
  float,
  instanceIndex,
  length,
  mix,
  positionGeometry,
  positionLocal,
  positionWorld,
  sin,
  smoothstep,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import { createBoards } from "../../../docs/design/night/boards.ts";
import type { Tier } from "../gpu/stage.ts";
import { L, W } from "./pitch.ts";

type N = any;
type P3 = [number, number, number];

/** Collects flat-shaded quads and boxes into one buffer. */
class Build {
  pos: number[] = [];
  nor: number[] = [];
  constructor(public m = new THREE.Matrix4()) {}
  private v = new THREE.Vector3();
  quad(a: P3, b: P3, c: P3, d: P3) {
    const A = new THREE.Vector3(...a).applyMatrix4(this.m),
      B = new THREE.Vector3(...b).applyMatrix4(this.m),
      C = new THREE.Vector3(...c).applyMatrix4(this.m),
      D = new THREE.Vector3(...d).applyMatrix4(this.m);
    const n = this.v.copy(B).sub(A).cross(C.clone().sub(A)).normalize();
    for (const q of [A, B, C, A, C, D]) {
      this.pos.push(q.x, q.y, q.z);
      this.nor.push(n.x, n.y, n.z);
    }
  }
  /** Axis-aligned box in stand space. */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) {
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
  }
  /** A square bar between two points. */
  bar(a: P3, b: P3, t: number) {
    const A = new THREE.Vector3(...a),
      B = new THREE.Vector3(...b),
      d = B.clone().sub(A).normalize(),
      up = Math.abs(d.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const s = new THREE.Vector3()
        .crossVectors(d, up)
        .normalize()
        .multiplyScalar(t / 2),
      v = new THREE.Vector3()
        .crossVectors(s, d)
        .normalize()
        .multiplyScalar(t / 2);
    const c = (o: THREE.Vector3, i: number, j: number): P3 =>
      o.clone().addScaledVector(s, i).addScaledVector(v, j).toArray() as P3;
    const r: [number, number][] = [
      [1, 1],
      [-1, 1],
      [-1, -1],
      [1, -1],
    ];
    for (let i = 0; i < 4; i++) {
      const [p, q] = [r[i]!, r[(i + 1) % 4]!];
      this.quad(c(A, ...p), c(A, ...q), c(B, ...q), c(B, ...p));
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    return g;
  }
}

type Stand = {
  name: string;
  turn: number;
  edge: number;
  len: number;
  lower: number;
  upper: number;
  riseL: number;
  riseU: number;
  roof: number;
  reach: number;
};
const GAP = 7.2,
  TREAD = 0.78;
const STANDS: Stand[] = [
  {
    name: "north",
    turn: 0,
    edge: W / 2,
    len: 108,
    lower: 18,
    upper: 22,
    riseL: 0.31,
    riseU: 0.5,
    roof: 27.5,
    reach: 27,
  },
  {
    name: "south",
    turn: Math.PI,
    edge: W / 2,
    len: 98,
    lower: 22,
    upper: 0,
    riseL: 0.36,
    riseU: 0,
    roof: 14.6,
    reach: 15,
  },
  {
    name: "west",
    turn: Math.PI / 2,
    edge: L / 2,
    len: 70,
    lower: 34,
    upper: 0,
    riseL: 0.44,
    riseU: 0,
    roof: 21,
    reach: 21,
  },
  {
    name: "east",
    turn: -Math.PI / 2,
    edge: L / 2,
    len: 66,
    lower: 20,
    upper: 0,
    riseL: 0.38,
    riseU: 0,
    roof: 13,
    reach: 13,
  },
];
type Seat = { p: THREE.Vector3; turn: number; stand: number; row: number; col: number; cols: number; rows: number };

/** Corner masts, clear of the stands. The scene's four spotlights hang here. */
export const PYLON = { x: 64, y: 38, z: 47 };
export type Stadium = {
  lampAt: THREE.Vector3[];
  /** Brightness of the four racks, in the order of lampAt. */ lit: THREE.Vector4;
  /** Moves the boards on by a share of their loop. */ slide: (by: number) => void;
  group: THREE.Group;
  shell: THREE.Object3D[];
  /** Seats take a colour, and the far stand spells a name in the second colour. */
  dress: (field: string, second: string, name: string, away?: string) => void;
  crowd: { set: (n: number) => void; mesh: THREE.InstancedMesh | null };
  /** 0 calm, 1 on its feet. */ excite: N;
  nets: { bulge: N; at: N }[];
  /** The two goals; the near one is put away when it would stand in front of a table. */ goals: THREE.Object3D[];
  stand: (name: string, on: boolean) => void;
  dispose: () => void;
};

export function createStadium(
  tier: Tier,
  person: THREE.BufferGeometry | null,
  sizeOf: { netTex: THREE.Texture },
): Stadium {
  const group = new THREE.Group(),
    seats: Seat[] = [],
    parts: Record<string, THREE.Object3D[]> = {};
  const card = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0 });
  const dim: N = mix(float(0.1), float(1), smoothstep(17, 2, positionWorld.y)); // the stands fall into darkness above the first rows
  card.colorNode = (color(0x4a5157) as N).mul(dim);
  const pale = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, metalness: 0 });
  pale.colorNode = (color(0x1c2125) as N).mul(mix(float(0.35), float(1), smoothstep(6, 1, positionWorld.y)));
  const steel = new THREE.MeshStandardNodeMaterial({ roughness: 0.55, metalness: 0.25 });
  steel.colorNode = (color(0x59626a) as N).mul(mix(float(0.3), float(1), smoothstep(14, 2, positionWorld.y)));

  STANDS.forEach((s, si) => {
    const m = new THREE.Matrix4().makeRotationY(s.turn);
    const D = s.edge + GAP,
      h = s.len / 2; // stand space: along = x, away from the pitch = -z
    const body = new Build(m),
      roof = new Build(m),
      frame = new Build(m);
    let y = 1.15,
      d = D;
    body.quad([-h, 0, -d], [h, 0, -d], [h, y, -d], [-h, y, -d]);
    const outline: [number, number][] = [
      [d, 0],
      [d, y],
    ];
    const tier1 = (rows: number, rise: number, base: number) => {
      for (let r = 0; r < rows; r++) {
        body.quad([-h, y, -d], [h, y, -d], [h, y, -d - TREAD], [-h, y, -d - TREAD]);
        const cols = Math.floor((s.len - 1.6) / 0.52);
        for (let c = 0; c < cols; c++) {
          const x = -h + 0.8 + (c + 0.5) * 0.52;
          if (Math.abs(((x + h) % 10.4) - 5.2) < 0.62) continue; // aisles
          seats.push({
            p: new THREE.Vector3(x, y, -d - 0.5).applyMatrix4(m),
            turn: s.turn,
            stand: si,
            row: base + r,
            col: c,
            cols,
            rows: s.lower + s.upper,
          });
        }
        d += TREAD;
        outline.push([d, y]);
        if (r < rows - 1) {
          body.quad([-h, y, -d], [h, y, -d], [h, y + rise, -d], [-h, y + rise, -d]);
          y += rise;
          outline.push([d, y]);
        }
      }
    };
    tier1(s.lower, s.riseL, 0);
    if (s.upper) {
      // concourse: a recessed band of boxes between the tiers
      body.quad([-h, y, -d], [h, y, -d], [h, y, -d - 1.4], [-h, y, -d - 1.4]);
      for (let x = -h; x < h - 0.1; x += 5.4) frame.box(x - 0.09, x + 0.09, y, y + 3, -d - 1.4, -d - 1.2);
      body.quad([-h, y, -d - 1.4], [h, y, -d - 1.4], [h, y + 3, -d - 1.4], [-h, y + 3, -d - 1.4]);
      outline.push([d + 1.4, y], [d + 1.4, y + 2.2], [d - 2.2, y + 2.2]);
      y += 3;
      d -= 2.2;
      body.box(-h, h, y - 0.8, y + 0.95, -d, -d + 0.22);
      body.quad([-h, y - 0.8, -d - 3.6], [h, y - 0.8, -d - 3.6], [h, y - 0.8, -d], [-h, y - 0.8, -d]);
      tier1(s.upper, s.riseU, s.lower);
    }
    // back wall with piers, side walls closed along the steps
    const back = d + 1.6,
      top = s.roof - 0.4;
    body.quad([h, 0, -back], [-h, 0, -back], [-h, top, -back], [h, top, -back]);
    body.quad([-h, y, -d], [h, y, -d], [h, y, -back], [-h, y, -back]);
    body.quad([-h, y, -back + 0.02], [h, y, -back + 0.02], [h, top, -back + 0.02], [-h, top, -back + 0.02]);
    for (let x = -h; x <= h + 0.01; x += 9) frame.box(x - 0.24, x + 0.24, 0, top, -back - 0.55, -back);
    outline.push([back, y], [back, 0]);
    const shape = new THREE.Shape(outline.map(([a, b]) => new THREE.Vector2(a, b)));
    for (const x of [-h, h]) {
      const g = new THREE.ShapeGeometry(shape),
        pa = g.getAttribute("position"),
        ix = g.getIndex()!;
      for (let i = 0; i < ix.count; i += 3) {
        const t = [0, 1, 2].map((k) => {
          const j = ix.getX(i + k);
          return [x, pa.getY(j), -pa.getX(j)] as P3;
        });
        if (x > 0) body.quad(t[0]!, t[1]!, t[2]!, t[2]!);
        else body.quad(t[2]!, t[1]!, t[0]!, t[0]!);
      }
      g.dispose();
    }
    // roof: a thin tilted slab on trusses, clear of the front rows
    const front = Math.max(D + 1.5, back - s.reach - 1.6),
      ry = s.roof,
      fy = s.roof + 1.7;
    const slab = (y0: number, y1: number, flip: boolean) =>
      flip
        ? roof.quad([-h, y0, -back], [h, y0, -back], [h, y1, -front], [-h, y1, -front])
        : roof.quad([-h, y1, -front], [h, y1, -front], [h, y0, -back], [-h, y0, -back]);
    slab(ry + 0.28, fy + 0.28, false);
    slab(ry, fy, true);
    roof.quad([-h, fy - 0.7, -front], [h, fy - 0.7, -front], [h, fy + 0.28, -front], [-h, fy + 0.28, -front]);
    roof.quad([h, ry, -back], [-h, ry, -back], [-h, ry + 0.28, -back], [h, ry + 0.28, -back]);
    for (const x of [-h, h]) {
      const a: P3 = [x, ry, -back],
        b: P3 = [x, fy, -front],
        c: P3 = [x, fy + 0.28, -front],
        e: P3 = [x, ry + 0.28, -back];
      x > 0 ? roof.quad(b, a, e, c) : roof.quad(a, b, c, e);
    }
    const bays = 6,
      depth = back - front;
    for (let x = -h + 4.5; x <= h - 4.4; x += 9) {
      const at = (t: number, drop: number): P3 => [x, ry + (fy - ry) * t - drop, -back + depth * t];
      const low = (t: number) => at(t, 2.3 * (1 - t) + 0.45);
      frame.bar(low(0), low(1), 0.17);
      for (let i = 0; i < bays; i++) {
        const t0 = i / bays,
          t1 = (i + 1) / bays;
        frame.bar(low(t0), at(t0, 0), 0.1);
        frame.bar(at(t0, 0), low(t1), 0.1);
      }
    }
    for (let k = 1; k < 5; k++) {
      const t = k / 5;
      frame.bar(
        [-h, ry + (fy - ry) * t - 0.12, -back + depth * t],
        [h, ry + (fy - ry) * t - 0.12, -back + depth * t],
        0.12,
      );
    }
    const list = (parts[s.name] = [] as THREE.Object3D[]);
    for (const [b, mt, cast] of [
      [body, card, true],
      [roof, pale, true],
      [frame, steel, false],
    ] as const) {
      const o = new THREE.Mesh(b.geometry(), mt);
      o.castShadow = cast;
      o.receiveShadow = true;
      o.frustumCulled = false;
      group.add(o);
      list.push(o);
    }
  });

  /* perimeter boards, dugouts, corner flags, goals */
  const kitB = new Build();
  for (const x of [-16, 9]) {
    kitB.box(x, x + 7, 0, 0.14, W / 2 + 4.4, W / 2 + 6);
    kitB.box(x, x + 7, 0, 2.05, W / 2 + 5.9, W / 2 + 6);
    kitB.box(x, x + 0.08, 0, 2.05, W / 2 + 4.6, W / 2 + 6);
    kitB.box(x + 6.92, x + 7, 0, 2.05, W / 2 + 4.6, W / 2 + 6);
    kitB.box(x, x + 7, 2, 2.1, W / 2 + 4.3, W / 2 + 6);
  }
  const km = new THREE.Mesh(kitB.geometry(), steel);
  km.castShadow = km.receiveShadow = true;
  group.add(km);
  (parts.south ??= []).push(km); // they stand in front of the south stand and go with it

  const postMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.35 });
  postMat.colorNode = color(0xfafbfb) as N;
  const nets: Stadium["nets"] = [],
    goals: THREE.Object3D[] = [];
  for (const sx of [-1, 1]) {
    const g = new THREE.Group();
    g.position.x = sx * (L / 2);
    g.rotation.y = sx > 0 ? 0 : Math.PI;
    const tube = (a: P3, b: P3, r = 0.06) => {
      const A = new THREE.Vector3(...a),
        B = new THREE.Vector3(...b);
      const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, A.distanceTo(B), 14), postMat);
      o.position.copy(A).add(B).multiplyScalar(0.5);
      o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.sub(A).normalize());
      o.castShadow = true;
      g.add(o);
    };
    tube([0, 0, -3.72], [0, 2.5, -3.72]);
    tube([0, 0, 3.72], [0, 2.5, 3.72]);
    tube([0, 2.5, -3.78], [0, 2.5, 3.78]);
    for (const z of [-3.72, 3.72]) {
      tube([0, 2.5, z], [1, 2.4, z], 0.025);
      tube([1, 2.4, z], [2.1, 0, z], 0.025);
    }
    tube([2.1, 0.02, -3.72], [2.1, 0.02, 3.72], 0.025);
    const bulge: N = uniform(0),
      at: N = uniform(new THREE.Vector2(0, 1));
    const net = new THREE.MeshStandardNodeMaterial({
      transparent: true,
      side: THREE.DoubleSide,
      roughness: 0.9,
      depthWrite: false,
    });
    net.colorNode = color(0xf4f6f6) as N;
    net.opacityNode = texture(sizeOf.netTex, uv().mul(attribute("rep", "vec2") as N)).r.mul(0.62) as N;
    const pull: N = smoothstep(2.2, 0, length(vec2(positionLocal.z, positionLocal.y).sub(at))).mul(bulge);
    net.positionNode = positionLocal.add(vec3(pull, 0, 0)) as N;
    const sheet = (a: P3, b: P3, c: P3, d: P3, nx: number, ny: number, rx: number, ry: number) => {
      const geo = new THREE.PlaneGeometry(1, 1, nx, ny),
        p = geo.getAttribute("position"),
        rep = new Float32Array(p.count * 2);
      for (let i = 0; i < p.count; i++) {
        const uu = p.getX(i) + 0.5,
          vv = p.getY(i) + 0.5;
        for (let k = 0; k < 3; k++)
          p.setComponent(i, k, (a[k]! * (1 - uu) + b[k]! * uu) * (1 - vv) + (d[k]! * (1 - uu) + c[k]! * uu) * vv);
        rep[i * 2] = rx;
        rep[i * 2 + 1] = ry;
      }
      geo.setAttribute("rep", new THREE.BufferAttribute(rep, 2));
      geo.computeVertexNormals();
      const o = new THREE.Mesh(geo, net);
      o.renderOrder = 3;
      g.add(o);
    };
    sheet([2.1, 0, -3.72], [2.1, 0, 3.72], [1, 2.4, 3.72], [1, 2.4, -3.72], 28, 12, 60, 21);
    sheet([0, 2.5, -3.72], [0, 2.5, 3.72], [1, 2.4, 3.72], [1, 2.4, -3.72], 28, 2, 60, 8);
    for (const z of [-3.72, 3.72]) sheet([0, 0, z], [2.1, 0, z], [1, 2.4, z], [0, 2.5, z], 6, 6, 14, 20);
    group.add(g);
    goals.push(g);
    nets.push({ bulge, at });
  }
  for (const x of [-1, 1])
    for (const z of [-1, 1]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.5, 8), postMat);
      pole.position.set((x * L) / 2, 0.75, (z * W) / 2);
      pole.castShadow = true;
      const flag = new THREE.Mesh(
        new THREE.PlaneGeometry(0.42, 0.3, 4, 1),
        new THREE.MeshStandardNodeMaterial({ color: 0xd8dcdd, side: THREE.DoubleSide }),
      );
      flag.position.set((x * L) / 2 + 0.21, 1.34, (z * W) / 2);
      group.add(pole, flag);
    }

  /* four floodlight pylons in the open corners: a lattice mast and a rack of lamps */
  const mast = new Build(),
    lampAt: THREE.Vector3[] = [];
  const lampMat = new THREE.MeshBasicNodeMaterial();
  const lit: N = uniform(new THREE.Vector4(1, 1, 1, 1)),
    corner: N = positionWorld.x
      .greaterThan(0)
      .select(positionWorld.z.greaterThan(0).select(lit.w, lit.z), positionWorld.z.greaterThan(0).select(lit.y, lit.x));
  lampMat.colorNode = (color(0xf4f8ff) as N).mul(mix(float(0.05), float(1), corner));
  const discs: THREE.Matrix4[] = [];
  for (const [sx, sz] of [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ] as const) {
    const cx = sx * PYLON.x,
      cz = sz * PYLON.z,
      H = PYLON.y,
      foot = 2.1,
      head = 0.85,
      leg = (t: number, i: number, j: number): P3 => {
        const r = foot + (head - foot) * t;
        return [cx + i * r, t * H, cz + j * r];
      };
    for (const [i, j] of [
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ] as const)
      mast.bar(leg(0, i, j), leg(1, i, j), 0.2);
    const N0 = 9;
    for (let k = 0; k < N0; k++) {
      const a = k / N0,
        b = (k + 1) / N0;
      for (const [p, q] of [
        [
          [1, 1],
          [1, -1],
        ],
        [
          [1, -1],
          [-1, -1],
        ],
        [
          [-1, -1],
          [-1, 1],
        ],
        [
          [-1, 1],
          [1, 1],
        ],
      ] as const) {
        mast.bar(leg(a, p[0], p[1]), leg(b, q[0], q[1]), 0.09);
        mast.bar(leg(b, p[0], p[1]), leg(b, q[0], q[1]), 0.09);
      }
    }
    const at = new THREE.Matrix4()
      .lookAt(new THREE.Vector3(cx, H + 2, cz), new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0))
      .setPosition(cx, H + 2.2, cz);
    const rack = new Build(at);
    rack.box(-4, 4, -2.5, 2.5, 0.05, 0.3);
    mast.pos.push(...rack.pos);
    mast.nor.push(...rack.nor);
    for (let u = 0; u < 7; u++)
      for (let v = 0; v < 4; v++)
        discs.push(
          at
            .clone()
            .multiply(new THREE.Matrix4().makeRotationY(Math.PI))
            .multiply(new THREE.Matrix4().makeTranslation((u - 3) * 1.1, (v - 1.5) * 1.16, 0.02)),
        );
    lampAt.push(new THREE.Vector3(cx, H + 2, cz));
  }
  const masts = new THREE.Mesh(mast.geometry(), steel);
  masts.receiveShadow = false;
  group.add(masts);
  const lamps = new THREE.InstancedMesh(new THREE.CircleGeometry(0.42, 18), lampMat, discs.length);
  discs.forEach((q, i) => lamps.setMatrixAt(i, q));
  lamps.frustumCulled = false;
  group.add(lamps);

  /* LED boards on all four sides, the same ones as in the match: the owner's lines, always */
  const front = new THREE.Group(),
    led = createBoards(group, front);
  group.add(front);
  (parts.south ??= []).push(front);
  led.boards([], "#fcee0a", "#0a0b0d");

  /* the base board of the model fades into the page */
  const plate = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, transparent: true });
  plate.colorNode = color(0x14171a) as N;
  plate.opacityNode = smoothstep(150, 95, length(vec2(positionWorld.x.mul(0.82), positionWorld.z))) as N;
  const base = new THREE.Mesh(new THREE.PlaneGeometry(420, 380).rotateX(-Math.PI / 2), plate);
  base.position.y = -0.06;
  base.receiveShadow = true;
  base.renderOrder = -1;
  group.add(base);

  /* seats: a bent sheet each, coloured per instance */
  const sb = new Build();
  sb.quad([-0.22, 0.4, 0.2], [0.22, 0.4, 0.2], [0.22, 0.4, -0.18], [-0.22, 0.4, -0.18]);
  sb.quad([-0.22, 0.4, -0.18], [0.22, 0.4, -0.18], [0.22, 0.82, -0.26], [-0.22, 0.82, -0.26]);
  sb.quad([-0.22, 0.12, 0.2], [0.22, 0.12, 0.2], [0.22, 0.4, 0.2], [-0.22, 0.4, 0.2]);
  // The south stand's seats come last: when that stand is put away the drawing stops before them, or they would hang in the air.
  const used = (tier === "full" ? [...seats] : seats.filter((q) => q.col % 2 === 0)).sort(
      (a, b) => +(a.stand === 1) - +(b.stand === 1),
    ),
    others = used.findIndex((q) => q.stand === 1);
  const seatGeo = sb.geometry();
  if (tier !== "full") seatGeo.scale(1.7, 1, 1);
  const seatMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.6, side: THREE.DoubleSide });
  seatMat.colorNode = (vec3(1, 1, 1) as N).mul(dim.mul(0.62));
  const seatMesh = new THREE.InstancedMesh(seatGeo, seatMat, used.length);
  seatMesh.frustumCulled = false;
  seatMesh.receiveShadow = true;
  const mtx = new THREE.Matrix4(),
    rot = new THREE.Quaternion(),
    one = new THREE.Vector3(1, 1, 1),
    Y = new THREE.Vector3(0, 1, 0);
  used.forEach((q, i) => {
    seatMesh.setMatrixAt(i, mtx.compose(q.p, rot.setFromAxisAngle(Y, q.turn), one));
    seatMesh.setColorAt(i, new THREE.Color(0xb9c2c6));
  });
  group.add(seatMesh);

  /* people: a real seated figure cut down to a few dozen triangles */
  const excite: N = uniform(0),
    clock: N = uniform(0);
  let people: THREE.InstancedMesh | null = null,
    tints: THREE.Color[] = [];
  const rnd = (i: number) => {
    const v = Math.sin(i * 127.1 + 311.7) * 43758.5453;
    return v - Math.floor(v);
  };
  // The crowd only comes when the south stand is put away (on-grass.ts), so nobody sits there.
  const taken = seats
    .map((q, i) => ({ q, i, k: rnd(i) }))
    .filter((x) => x.q.stand !== 1 && x.k < 0.78)
    .sort((a, b) => a.k - b.k);
  const MAX = Math.min(taken.length, tier === "full" ? 9400 : 2200);
  if (person) {
    const pm = new THREE.MeshStandardNodeMaterial({ roughness: 0.95 });
    const seed: N = float(instanceIndex).mul(0.7548).fract();
    const hop: N = clamp(sin(clock.mul(seed.mul(5).add(9)).add(seed.mul(40))), 0, 1)
      .mul(excite)
      .mul(0.42)
      .add(excite.mul(0.34));
    pm.positionNode = positionLocal.add(vec3(sin(clock.mul(1.3).add(seed.mul(60))).mul(0.012), hop, 0)) as N;
    const coat: N = attribute("tint", "vec3");
    pm.colorNode = (mix((coat as N).mul(0.5), color(0x6f5444), smoothstep(1.12, 1.16, positionGeometry.y)) as N).mul(
      dim.mul(0.75),
    );
    people = new THREE.InstancedMesh(person, pm, MAX);
    people.frustumCulled = false;
    people.count = 0;
    taken
      .slice(0, MAX)
      .forEach((t, i) =>
        people!.setMatrixAt(i, mtx.compose(t.q.p, rot.setFromAxisAngle(Y, t.q.turn + (t.k - 0.4) * 0.5), one)),
      );
    people.geometry.setAttribute("tint", new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3));
    (people as unknown as { clock: N }).clock = clock;
    group.add(people);
  }

  const dress: Stadium["dress"] = (field, second, name, away) => {
    // the far stand spells the name: one seat is one pixel
    const s = STANDS[0]!,
      cols = Math.floor((s.len - 1.6) / 0.52),
      rows = s.upper;
    const c = document.createElement("canvas");
    c.width = cols;
    c.height = rows * 2;
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.font = `700 100px "Chakra Petch"`;
    const label = name.toUpperCase(),
      wide = g.measureText(label).width / 100,
      size = Math.min(rows * 1.62 * 1.25, (cols * 0.86) / wide / 1.0);
    g.font = `700 ${size}px "Chakra Petch"`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = "#fff";
    g.fillText(label, cols / 2, rows + size * 0.04);
    const px = g.getImageData(0, 0, cols, rows * 2).data;
    const A = new THREE.Color(field),
      B = new THREE.Color(second),
      C = new THREE.Color();
    if (A.getHSL({ h: 0, s: 0, l: 0 }).l > 0.9) A.set(0xc9d0d3);
    used.forEach((q, i) => {
      let on = 0;
      if (q.stand === 0 && q.row >= s.lower) {
        const r = rows - 1 - (q.row - s.lower);
        on = px[(r * 2 * cols + q.col) * 4 + 3]! / 255;
      }
      C.copy(A).lerp(B, on > 0.45 ? 1 : 0);
      C.offsetHSL(0, 0, (rnd(i) - 0.5) * 0.035);
      seatMesh.setColorAt(i, C);
    });
    seatMesh.instanceColor!.needsUpdate = true;
    if (people) {
      tints = [
        A,
        B,
        new THREE.Color(0x2b3136),
        new THREE.Color(0x434b52),
        new THREE.Color(0x767f85),
        new THREE.Color(0xd4d8da),
        new THREE.Color(0x32405a),
      ];
      const tint = people.geometry.getAttribute("tint") as THREE.InstancedBufferAttribute,
        guest = away ? new THREE.Color(away) : null;
      taken.slice(0, MAX).forEach((t, i) => {
        const r = rnd(i + 900);
        const c2 =
          guest && t.q.stand === 3 && t.q.col > t.q.cols * 0.62
            ? r < 0.5
              ? guest
              : tints[2 + (Math.floor(r * 5) % 5)]!
            : r < 0.36
              ? tints[0]!
              : r < 0.46
                ? tints[1]!
                : tints[2 + (Math.floor(r * 37) % 5)]!;
        tint.setXYZ(i, c2.r, c2.g, c2.b);
      });
      tint.needsUpdate = true;
    }
  };
  return {
    group,
    lampAt,
    lit: lit.value as THREE.Vector4,
    slide: (by) => {
      led.slide.value = ((led.slide.value as number) + by) % 1;
    },
    shell: Object.values(parts).flat(),
    dress,
    excite,
    nets,
    goals,
    crowd: {
      mesh: people,
      set: (n) => {
        if (people) {
          people.count = Math.min(MAX, Math.round(n * MAX * 0.62));
          people.visible = people.count > 0;
        }
      },
    },
    stand: (name, on) => {
      parts[name]?.forEach((o) => {
        o.visible = on;
      });
      if (name === "south") seatMesh.count = on ? used.length : others;
    },
    dispose: () => undefined,
  };
}
export const crowdClock = (s: Stadium, t: number) => {
  const c = (s.crowd.mesh as unknown as { clock?: N } | null)?.clock;
  if (c) c.value = t;
};

export function netTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const g = c.getContext("2d")!;
  g.fillStyle = "#000";
  g.fillRect(0, 0, 32, 32);
  g.fillStyle = "#fff";
  g.fillRect(0, 0, 32, 4);
  g.fillRect(0, 0, 4, 32);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  t.colorSpace = THREE.NoColorSpace;
  return t;
}
