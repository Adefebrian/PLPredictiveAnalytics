/**
 * Both league tables on the grass, live. Every club is a strip of paint that slides to
 * its place as results come in. Beside each table runs the path every club took to get
 * there, one step per day of matches: the places are the season's own, only the bend
 * between two days is drawn.
 */
import * as THREE from "three/webgpu";
import {
  attribute,
  clamp,
  color,
  float,
  max,
  mix,
  normalize,
  select,
  smoothstep,
  uniform,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import type { Walk } from "../../walk.ts";
import { club } from "../lib/data.ts";
import { reduced } from "../lib/dom.ts";
import { framed, INK, plate, readyCrests, SOFT, stamp } from "./on-grass.ts";
import { figure, fitText, L, paintFont, PL_ROWS } from "./pitch.ts";
import { createStrip, type Strip } from "./strip.ts";
import { ROWS, rowH, rowX } from "./table.ts";
import type { Pose, World } from "./world.ts";

type N = any;
/** What one row says. `now` and `then` are the chance in this season and in the forecast. */
export type Says = {
  place: number;
  points: number | string;
  now: string;
  then: string;
  /** How likely `now` is; null when it is a word. */ p: number | null;
  tone: "" | "low" | "high";
};
type Row = Strip & {
  slug: string;
  pl: boolean;
  x: number;
  h: number;
  to: number;
  key: string;
  says: Says | null;
  dirty: boolean;
};
export type Race = {
  /** One table row per club; `row` counts from the top of its own league. */ set: (
    says: Map<string, Says>,
    instant?: boolean,
  ) => void;
  /** How many days of the season have been played, with a fraction while one is going on. */ time: (
    day: number,
  ) => void;
  pick: (slug: string | null) => void;
  paths: (w: Walk) => void;
  /** Whether the way every club took is drawn beside the table. A forecast has no single way there. */ ways: (
    on: boolean,
  ) => void;
  /** Works the layout out again for the space there is. */ fit: () => void;
  pose: (league: 0 | 1) => () => Pose;
  /** Column edges in canvas pixels, for the headings above the table. */ heads: (league: 0 | 1) => {
    points: number;
    now: number;
    then: number;
    left: number;
    right: number;
  };
  /** Leaves only one league on the grass, or both while the camera travels between them. */ only: (
    league: 0 | 1 | null,
  ) => void;
  end: () => void;
};
const TILT = (62 * Math.PI) / 180,
  FAR = 420,
  LOW = "#ff6b79";

export async function createRace(world: World, slugs: string[]): Promise<Race> {
  const { stage, pitch } = world,
    group = new THREE.Group();
  stage.scene.add(group);
  await readyCrests(slugs);
  const TW = stage.tier === "full" ? 1792 : 1152,
    pls = slugs.filter((s) => club(s).competition === "Premier League"),
    chs = slugs.filter((s) => club(s).competition !== "Premier League");
  let wide = 54,
    /** Screen pixels per metre: what fits is a matter of pixels, not of metres. */ ppm = 16,
    picked: string | null = null,
    drawn = true;
  /** Columns in metres from the left edge of the table: path, place, crest, name, points, chance now, chance in the forecast. */
  const cols = () => {
    const px = wide * ppm,
      p = drawn && px >= 640 ? wide * 0.25 : 0,
      two = px >= 320,
      tight = px < 480;
    return {
      a: 0.7,
      b: p,
      num: p + 2.7,
      crest: p + 3.3,
      name: p + 6,
      pts: wide - (two ? (tight ? 18.6 : 21) : 8.6),
      now: wide - (two ? (tight ? 8.8 : 10.4) : 0.4),
      then: two ? wide - 0.4 : 0,
    };
  };
  const rows: Row[] = [...pls, ...chs].map((slug, i) => {
      const s = createStrip(pitch, TW);
      s.fade.value = 1;
      group.add(s.mesh);
      return { ...s, slug, pl: i < PL_ROWS, x: rowX(i), h: rowH(i), to: i, key: "", says: null, dirty: false };
    }),
    by = new Map(rows.map((r) => [r.slug, r]));

  // the lines that decide something: top four, last three; top two, play-off places, last three
  const cuts = [4, 17, PL_ROWS + 2, PL_ROWS + 8, PL_ROWS + 21].map((i) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(0.1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicNodeMaterial({
        color: 0xf3f5f6,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    m.position.set(rowX(i) - rowH(i) / 2, 0.02, 0);
    m.renderOrder = 1;
    group.add(m);
    return m;
  });

  let longest = 0;
  const paint = (r: Row) => {
    r.dirty = false;
    const v = r.says;
    if (!v) return;
    const q = cols(),
      me = r.slug === picked,
      H0 = rowH(r.to),
      key = [v.place, v.points, v.now, v.then, v.tone, me, !!picked, wide, H0].join();
    if (key === r.key) return;
    r.key = key;
    const cv = r.tex.image as HTMLCanvasElement,
      tall = Math.round((TW * H0) / wide);
    if (cv.height !== tall) {
      cv.height = tall;
      r.tex.dispose();
    }
    const g = r.g,
      k = TW / wide,
      H = H0 * k,
      mid = H * 0.53,
      size = H * 0.6;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, TW, cv.height);
    g.textBaseline = "middle";
    g.globalAlpha = picked && !me ? 0.62 : 1;
    paintFont(g, size);
    g.textAlign = "right";
    g.fillStyle = v.tone === "low" ? LOW : INK;
    g.fillText(String(v.place), q.num * k, mid);
    const box = Math.min(H * 0.86, 2.3 * k);
    stamp(g, r.slug, q.crest * k, (H - box) / 2, box);
    if (!longest) {
      paintFont(g, 100);
      longest = Math.max(...slugs.map((s) => g.measureText(club(s).short_name).width)) / 100;
    }
    const x0 = (q.crest + 2.9) * k,
      name = club(r.slug).short_name;
    paintFont(g, Math.min(size, ((q.pts - (String(v.points).length > 3 ? 4.6 : 2.6)) * k - x0) / longest));
    g.textAlign = "left";
    g.fillStyle = INK;
    if (me) {
      const w = g.measureText(name).width;
      framed(g, x0, H * 0.13, w, H * 0.74, k);
    }
    g.fillText(name, x0, mid);
    paintFont(g, size);
    g.textAlign = "right";
    g.fillStyle = INK;
    g.fillText(String(v.points), q.pts * k, mid);
    if (v.p != null) plate(g, (q.pts + 1) * k, H * 0.06, (q.now - q.pts - 0.7) * k, H * 0.88, v.p);
    g.fillStyle = v.p == null && v.tone === "low" ? LOW : INK;
    const put = (s: string, x: number, room: number, weight = 700) => {
      if (/^[<>]?[\d.]+%?$/.test(s)) figure(g, s, x, mid, room, size, weight);
      else {
        fitText(g, s, room, size, weight);
        g.fillText(s, x, mid);
      }
    };
    put(v.now, q.now * k, (q.now - q.pts - 0.8) * k);
    if (q.then) {
      g.fillStyle = SOFT;
      put(v.then, q.then * k, (q.then - q.now - 0.9) * k, 600);
    }
    g.globalAlpha = 1;
    r.tex.needsUpdate = true;
  };
  const pose = (r: Row) => {
    r.mesh.position.x = r.x;
    r.mesh.scale.set(r.h, 1, wide);
  };

  /* the paths */
  /** The days on which each league plays, as day numbers of the season. */
  const days = (w: Walk) => {
    const v: [number[], number[]] = [[], []];
    for (let d = 1; d < w.days.length; d++) {
      const m = w.matches.slice(w.days[d - 1]!.played, w.days[d]!.played);
      for (const l of [0, 1] as const) if (m.some((x) => x.c === l)) v[l].push(d);
    }
    return v;
  };
  let cal: [number[], number[]] = [[], []];
  const u = { n0: uniform(0), n1: uniform(0), left: uniform(27), a: uniform(0.7), b: uniform(14), only: uniform(-1) };
  let web: { mesh: THREE.Mesh; glow: THREE.InstancedBufferAttribute; of: number[]; free: () => void } | null = null,
    walk: Walk | null = null;
  const bright = (slug: string) => (picked ? (slug === picked ? 1 : 0.12) : 0.3);
  const paths: Race["paths"] = (w) => {
    walk = w;
    cal = days(w);
    if (web) {
      group.remove(web.mesh);
      web.free();
    }
    const D = w.days.length - 1,
      order = [...pls, ...chs],
      n = order.length * D,
      SEG = stage.tier === "full" ? 10 : 6,
      strip = new THREE.PlaneGeometry(1, 1, SEG, 1),
      g = new THREE.InstancedBufferGeometry();
    g.index = strip.index;
    g.setAttribute("position", strip.getAttribute("position"));
    g.setAttribute("uv", strip.getAttribute("uv"));
    g.instanceCount = n;
    const A0 = new Float32Array(n),
      B0 = new Float32Array(n),
      I0 = new Float32Array(n),
      L0 = new Float32Array(n),
      of: number[] = [];
    let q = 0;
    const spot = (slug: string, d: number) =>
      w.days[d]!.v[w.slugs.indexOf(slug)]![0]! - 1 + (pls.includes(slug) ? 0 : PL_ROWS);
    // each league keeps its own calendar here: a day it does not play would only be a gap in its paths
    const own = days(w);
    order.forEach((slug, c) => {
      const l = pls.includes(slug) ? 0 : 1,
        list = own[l]!;
      list.forEach((d, i) => {
        A0[q] = rowX(spot(slug, i ? list[i - 1]! : 0));
        B0[q] = rowX(spot(slug, d));
        I0[q] = i;
        L0[q] = l;
        of.push(c);
        q++;
      });
    });
    g.instanceCount = q;
    const glow = new THREE.InstancedBufferAttribute(
      Float32Array.from(of, (c) => bright(order[c]!)),
      1,
    ).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute("aA", new THREE.InstancedBufferAttribute(A0, 1));
    g.setAttribute("aB", new THREE.InstancedBufferAttribute(B0, 1));
    g.setAttribute("aI", new THREE.InstancedBufferAttribute(I0, 1));
    g.setAttribute("aL", new THREE.InstancedBufferAttribute(L0, 1));
    g.setAttribute("aG", glow);
    // the last day played always touches the table; earlier days press together to the left
    const A: N = attribute("aA", "float"),
      B: N = attribute("aB", "float"),
      I: N = attribute("aI", "float"),
      G: N = attribute("aG", "float"),
      T: N = mix(u.n0 as N, u.n1 as N, attribute("aL", "float") as N),
      t: N = clamp((uv().x as N).min(T.sub(I)) as N, 0, 1),
      step: N = u.b.sub(u.a).div(max(T, float(8))),
      s: N = t.mul(t).mul(float(3).sub(t.mul(2))),
      ds: N = t.mul(float(1).sub(t)).mul(6);
    const dir: N = normalize(vec2(B.sub(A).mul(ds), step.negate())),
      half: N = mix(float(0.07), float(0.26), smoothstep(0.5, 0.9, G)).mul(uv().y.sub(0.5)),
      m = new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      });
    m.positionNode = vec3(
      mix(A, B, s).add(dir.y.mul(half)),
      float(0.03).add(G.mul(0.01)),
      u.left
        .sub(u.b)
        .add(T.sub(I.add(t)).mul(step))
        .sub(dir.x.mul(half)),
    ) as N;
    m.colorNode = mix(color(0xf3f5f6), color(0xfcee0a), smoothstep(0.5, 0.9, G)) as N;
    m.opacityNode = G.mul(
      select(u.only.lessThan(-0.5), float(1), float(1).sub((attribute("aL", "float") as N).sub(u.only).abs())),
    ) as N;
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    group.add(mesh);
    web = {
      mesh,
      glow,
      of,
      free: () => {
        strip.dispose();
        g.dispose();
        m.dispose();
      },
    };
    mesh.visible = cols().b > 0;
    stage.invalidate();
  };
  const light = () => {
    if (!web || !walk) return;
    const order = [...pls, ...chs],
      v = web.glow.array as Float32Array;
    web.of.forEach((c, i) => {
      v[i] = bright(order[c]!);
    });
    web.glow.needsUpdate = true;
  };

  // two strips of paint per frame at most: a whole table at once would cost a frame
  const next = () => {
    let n = 0;
    for (const r of rows)
      if (r.dirty) {
        paint(r);
        if (++n >= 2) break;
      }
    return n > 0;
  };
  const off = stage.onFrame((dt) => {
    let busy = next();
    const k = reduced.matches ? 1 : 1 - Math.exp(-dt * 6.5);
    for (const r of rows) {
      const d = rowX(r.to) - r.x;
      if (Math.abs(d) > 0.004) {
        r.x += d * k;
        r.fade.value = d > 0 && k < 1 ? 1 - 0.75 * Math.min(1, Math.abs(d) / r.h) : 1;
        r.h += (rowH(r.to) - r.h) * k;
        pose(r);
        busy = true;
      } else if (r.x !== rowX(r.to)) {
        r.x = rowX(r.to);
        r.h = rowH(r.to);
        r.fade.value = 1;
        pose(r);
      }
    }
    if (busy) stage.invalidate();
  });
  const camera = (lg: 0 | 1): Pose => {
    const cx = lg ? L / 4 : -L / 4,
      deep = (L / 4) * Math.sin(TILT),
      near = 1 + ((L / 4) * Math.cos(TILT)) / FAR,
      t = Math.max(((wide / 2) * near * world.hole.h) / world.hole.w / FAR, (deep * near) / FAR);
    return {
      pos: [cx + FAR * Math.cos(TILT), FAR * Math.sin(TILT), 0],
      at: [cx, 0, 0],
      fov: (2 * Math.atan(t * 1.004) * 180) / Math.PI,
    };
  };
  let stale = false;
  const api: Race = {
    ways: (on) => {
      if (on === drawn) return;
      drawn = on;
      stale = true;
      api.fit();
    },
    set: (says, instant = false) => {
      for (const [slug, v] of says) {
        const r = by.get(slug)!;
        r.says = v;
        r.to = v.place - 1 + (r.pl ? 0 : PL_ROWS);
        r.dirty = true;
        if (instant) {
          r.fade.value = 1;
          r.x = rowX(r.to);
          r.h = rowH(r.to);
          pose(r);
          paint(r);
        }
      }
      stage.invalidate();
    },
    time: (d) => {
      const k = Math.floor(d + 1e-6),
        f = d - k,
        at = (v: number[]) => v.filter((x) => x <= k).length + (v.includes(k + 1) ? f : 0);
      u.n0.value = at(cal[0]);
      u.n1.value = at(cal[1]);
      stage.invalidate();
    },
    paths,
    pick: (s) => {
      picked = s;
      light();
      for (const r of rows) r.dirty = true;
      stage.invalidate();
    },
    fit: () => {
      ppm = world.hole.h / (2 * (L / 4) * Math.sin(TILT) * 1.12);
      const w = Math.max(26, Math.min(56, (world.hole.w / ppm) * 0.96));
      if (Math.abs(w - wide) < 0.3 && u.left.value === wide / 2 && !stale) return;
      stale = false;
      wide = w;
      u.left.value = wide / 2;
      const q = cols();
      u.a.value = q.a;
      u.b.value = q.b;
      if (web) web.mesh.visible = q.b > 0;
      const from = q.b ? wide / 2 - q.b - 0.6 : wide / 2;
      for (const c of cuts) {
        c.scale.z = wide / 2 + from;
        c.position.z = (from - wide / 2) / 2;
      }
      for (const r of rows) {
        r.key = "";
        pose(r);
        r.dirty = true;
      }
      stage.invalidate();
    },
    pose: (lg) => () => camera(lg),
    only: (lg) => {
      for (const r of rows) r.mesh.visible = lg == null || r.pl === !lg;
      cuts.forEach((c, i) => {
        c.visible = lg == null || i < 2 === !lg;
      });
      u.only.value = lg == null ? -1 : lg;
      stage.invalidate();
    },
    heads: (lg) => {
      const q = cols(),
        x = (lg ? rowX(PL_ROWS) : rowX(0)) - rowH(lg ? PL_ROWS : 0) / 2,
        at = (m: number) => world.project(x, 0, wide / 2 - m).x;
      return {
        left: at(q.crest + 2.9),
        points: at(q.pts),
        now: at(q.now),
        then: q.then ? at(q.then) : 0,
        right: at(wide),
      };
    },
    end: () => {
      off();
      stage.scene.remove(group);
      web?.free();
      for (const r of rows) {
        r.tex.dispose();
        (r.mesh.material as THREE.Material).dispose();
      }
      for (const c of cuts) {
        c.geometry.dispose();
        (c.material as THREE.Material).dispose();
      }
      stage.invalidate();
    },
  };
  rows.forEach(pose);
  void ROWS;
  return api;
}
