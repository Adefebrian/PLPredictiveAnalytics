/**
 * Every simulated season as threads across the pitch: from each club's row today to
 * the place it ends in. The number of threads into a place is that place's share of
 * the simulated seasons, so the picture is the probability table itself. The way a
 * thread bends between its two ends is drawn, not simulated.
 */
import * as THREE from "three/webgpu";
import { attribute, clamp, color, float, mix, normalize, sin, smoothstep, uniform, uv, vec2, vec3 } from "three/tsl";
import type { ClubForecast } from "../../../contracts/forecast.ts";

type N = any;
export type Lit = (c: ClubForecast, place: number, slug: string) => number;
export type Threads = {
  mesh: THREE.Mesh;
  /** Seasons one thread stands for. */ per: number;
  u: { fade: N; left: N; a: N; b: N; k: N; own: N };
  /** Moves the near ends with their rows. */ from: (rowOf: (slug: string) => { x: number; h: number }) => void;
  /** Sets how bright each thread should end up; `k` then runs from 0 to 1. */ light: (f: Lit) => void;
  dispose: () => void;
};

export function createThreads(
  clubs: ClubForecast[],
  simulations: number,
  xOf: (row: number) => number,
  hOf: (row: number) => number,
  first: (c: ClubForecast) => number,
  segments: number,
): Threads {
  const PER = 100,
    slot: { c: number; place: number; j: number; end: number }[] = [],
    into = new Map<number, number[]>();
  clubs.forEach((c, ci) => {
    const mine: number[] = [];
    c.positions.forEach((p, i) => {
      if (p <= 0) return;
      const n = Math.max(1, Math.round(p * PER));
      for (let q = 0; q < n; q++) {
        const id = slot.push({ c: ci, place: i + 1, j: 0, end: 0 }) - 1;
        mine.push(id);
        const row = first(c) + i;
        into.set(row, [...(into.get(row) ?? []), id]);
      }
    });
    mine.forEach((id, k) => {
      slot[id]!.j = ((k + 0.5) / mine.length - 0.5) * 0.7;
    });
  });
  for (const [row, ids] of into)
    ids.forEach((id, k) => {
      slot[id]!.end = xOf(row) + ((k + 0.5) / ids.length - 0.5) * 0.8 * hOf(row);
    });
  const n = slot.length,
    strip = new THREE.PlaneGeometry(1, 1, segments, 1),
    g = new THREE.InstancedBufferGeometry();
  g.index = strip.index;
  g.setAttribute("position", strip.getAttribute("position"));
  g.setAttribute("uv", strip.getAttribute("uv"));
  g.instanceCount = n;
  const from = new THREE.InstancedBufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage),
    to = new THREE.InstancedBufferAttribute(
      Float32Array.from(slot, (s) => s.end),
      1,
    ),
    glow = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2).setUsage(THREE.DynamicDrawUsage);
  const drop = new THREE.InstancedBufferAttribute(
    Float32Array.from(slot, (s) => (s.place > clubs[s.c]!.positions.length - 3 ? 1 : 0)),
    1,
  );
  g.setAttribute("aFrom", from);
  g.setAttribute("aTo", to);
  g.setAttribute("aGlow", glow);
  g.setAttribute("aDrop", drop);

  const u = {
    fade: uniform(0),
    left: uniform(27),
    a: uniform(10),
    b: uniform(40),
    k: uniform(1),
    /** 1 while the bright threads belong to the club the reader chose. */ own: uniform(0),
  };
  const A: N = attribute("aFrom", "float"),
    B: N = attribute("aTo", "float"),
    G: N = attribute("aGlow", "vec2"),
    D: N = attribute("aDrop", "float");
  const t: N = uv().x,
    s: N = t.mul(t).mul(float(3).sub(t.mul(2))),
    ds: N = t.mul(float(1).sub(t)).mul(6),
    run: N = u.b.sub(u.a);
  const pulled: N = clamp(u.k.mul(1.6).sub(t.mul(0.6)), 0, 1),
    lit: N = mix(G.x, G.y, smoothstep(0, 1, pulled));
  const dir: N = normalize(vec2(B.sub(A).mul(ds), run.negate())),
    wide: N = mix(float(0.04), float(0.075), smoothstep(0.1, 0.6, lit)).mul(uv().y.sub(0.5));
  const m = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  // a chosen club's threads lift off the grass between their two ends
  m.positionNode = vec3(
    mix(A, B, s).add(dir.y.mul(wide)),
    float(0.035).add(
      sin(t.mul(Math.PI))
        .mul(smoothstep(0.5, 0.95, lit))
        .mul(1.5),
    ),
    u.left.sub(u.a).sub(run.mul(t)).sub(dir.x.mul(wide)),
  ) as N;
  m.colorNode = mix(
    color(0xa3acb4),
    mix(mix(color(0xf3f5f6), color(0xfcee0a), u.own as N), color(0xff6b79), D),
    smoothstep(0.12, 0.5, lit),
  ) as N;
  m.opacityNode = lit
    .mul(u.fade)
    .mul(smoothstep(0, 0.03, t))
    .mul(smoothstep(1, 0.97, t)) as N;
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return {
    mesh,
    per: Math.round(simulations / PER),
    u,
    from: (rowOf) => {
      let last = -1,
        r = { x: 0, h: 0 };
      const v = from.array as Float32Array;
      for (let i = 0; i < n; i++) {
        const q = slot[i]!;
        if (q.c !== last) {
          last = q.c;
          r = rowOf(clubs[last]!.slug);
        }
        v[i] = r.x + q.j * r.h;
      }
      from.needsUpdate = true;
    },
    light: (f) => {
      const v = glow.array as Float32Array,
        k = u.k.value as number;
      for (let i = 0; i < n; i++) {
        const q = slot[i]!,
          c = clubs[q.c]!;
        v[i * 2] = v[i * 2]! + (v[i * 2 + 1]! - v[i * 2]!) * k;
        v[i * 2 + 1] = f(c, q.place, c.slug);
      }
      u.k.value = 0;
      glow.needsUpdate = true;
    },
    dispose: () => {
      strip.dispose();
      g.dispose();
      m.dispose();
    },
  };
}
