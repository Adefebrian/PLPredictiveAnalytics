/** Turns the match into orders for each footballer: run, kick, dive, celebrate. */
import type { Chest } from "./bodycam.ts";
import type * as THREE from "three/webgpu";
import type { Measured } from "../../../assets/footballer/looks.ts";
import { createFigures, type Kit, type Person } from "../../../assets/footballer/figures.ts";
import { readFootballer } from "../../../assets/footballer/rig.ts";
import { createOrders } from "./orders.ts";
import { bin } from "./scene.ts";
import { createProps, crewPeople, gesture } from "./crew.ts";
import { CREW } from "./officials.ts";
import { Frustum, Matrix4, Vector3, type Camera } from "three/webgpu";
import type { Man3, Moment, stageMatch } from "./match.ts";

type Match = ReturnType<typeof stageMatch>;
export type Physique = Record<
  string,
  { number: number | null; height_cm: number | null; foot: string | null; measured?: Measured }
>;
export const KEEPERS: [string, string] = ["#e8743a", "#35b56a"];
const ease = (t: number) => {
  const u = Math.min(1, Math.max(0, t));
  return u * u * (3 - 2 * u);
};
const image = (src: string) =>
  new Promise<HTMLImageElement | null>((ok) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = () => ok(null);
    i.src = src;
  });

export async function createPlayers(
  scene: THREE.Scene,
  M: Match,
  sides: { slug: string; crest: string }[],
  body: Physique,
  kits: [Kit, Kit],
) {
  const keepers = [
    { shirt: KEEPERS[0], second: "#16181a", shorts: KEEPERS[0], socks: KEEPERS[0] },
    { shirt: KEEPERS[1], second: "#16181a", shorts: KEEPERS[1], socks: KEEPERS[1] },
  ];
  const people = M.names.flatMap((names, t) =>
    names.map((name, i): Person => {
      const b = body[name];
      return {
        kit: i ? kits[t]! : keepers[t]!,
        name,
        number: b?.number ?? null,
        height: b?.height_cm ? b.height_cm / 100 : undefined,
        left: b?.foot === "left",
        keeper: i === 0,
        measured: b?.measured,
        team: t as 0 | 1,
      };
    }),
  );
  const extra = 22 + CREW,
    guests = M.guests,
    dressedAs = (name: string, i: number): Person => {
      const b = body[name],
        t = i < 11 ? 0 : 1;
      return {
        kit: i % 11 ? kits[t]! : keepers[t]!,
        name,
        number: b?.number ?? null,
        height: b?.height_cm ? b.height_cm / 100 : undefined,
        left: b?.foot === "left",
        keeper: i % 11 === 0,
        measured: b?.measured,
        team: t as 0 | 1,
      };
    };
  people.push(
    ...crewPeople([...kits, ...keepers].map((k) => k.shirt)),
    ...guests.map((g) => dressedAs(g.swap.on, g.swap.i)),
  );
  // Anyone the model brings into a chance who is not in the usual eleven also needs a shirt.
  const known = new Set(people.map((p) => p.name)),
    bench = [...new Set([...M.scenes.flatMap((s) => s.cast.map((c) => c.name)), ...M.swaps.map((w) => w.on)])]
      .filter((n) => n && !known.has(n))
      .map((name) => ({ name, number: body[name]?.number ?? null, measured: body[name]?.measured }));
  const pics = JSON.parse(document.getElementById("figure-pics")!.textContent!) as Record<string, string>,
    raw = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const bones = readFootballer(bin("footballer")),
    figures = await createFigures(
      bones,
      people,
      (n) => createImageBitmap(new Blob([raw(pics[n]!)]), { premultiplyAlpha: "none", colorSpaceConversion: "none" }),
      JSON.parse(document.getElementById("figure-skin")!.textContent!),
      await Promise.all(sides.map((s) => image(s.crest))),
      '"Chakra Petch"',
      bench,
    );
  scene.add(figures.group);
  const props = createProps(scene, bones.bones, (n) => body[n]?.number ?? null),
    facing = new Float64Array(CREW),
    joints = figures.men.slice(22, extra).map((m) => m.mover.state.now);
  const print = new Map(figures.prints.map((p, i) => [p.name, i]));

  /** Which figure has place `i` at a moment. */
  const bodyOf = (i: number, t: number) => {
    for (let g = guests.length - 1; g >= 0; g--) {
      const w = guests[g]!.swap;
      if (w.i === i && t >= w.at - 1e-6) return extra + g;
    }
    return i;
  };
  const left = guests.map((g) => bodyOf(g.swap.i, g.swap.at - 0.1)),
    there = new Uint8Array(figures.men.length).fill(1),
    out = guests.map(() => false),
    hidden = (f: number) => {
      there[f] = 0;
      figures.hide(f);
    };
  /** Whoever waits or has gone off only appears, and only disappears, where nobody is looking. */
  let camera: Camera | null = null;
  const frustum = new Frustum(),
    eye = new Matrix4(),
    spot = new Vector3(),
    seen = (p: { x: number; z: number }) => !!camera && frustum.containsPoint(spot.set(p.x, 1, p.z));

  /** Nobody runs over a man on the grass: others are led round the place where he really lies. */
  const beds = [
    ...M.downs.map((d) => ({ who: d.who, at: d.at, end: d.at + 5.6 })),
    ...M.saves.filter((v) => v.kind === "dive").map((v) => ({ who: v.who, at: v.meets - 0.4, end: v.until })),
  ];
  const round = (i: number, time: number, p: Man3): Man3 => {
    let q = p;
    for (const d of beds) {
      const t = time - d.at,
        end = d.end - d.at;
      if (d.who === i || t < 0.6 || t > end) continue;
      const w = ease((t - 0.6) / 0.7) * (1 - ease((t - end + 0.9) / 0.9)),
        at = figures.men[bodyOf(d.who, time)]!.mover.state.now,
        dx = q.x - at[0]!,
        dz = q.z - at[2]!,
        far = Math.max(0.05, Math.hypot(dx, dz));
      if (!w || far > 6) continue;
      const to = Math.sqrt(far * far + 2 * w * Math.max(0, 1 - far / 6)),
        nx = dx / far,
        nz = dz / far,
        out = q.vx * nx + q.vz * nz,
        side = Math.min(2, to / far),
        tx = q.vx - out * nx,
        tz = q.vz - out * nz;
      q = {
        x: at[0]! + nx * to,
        z: at[2]! + nz * to,
        vx: nx * out * (far / to) + tx * side,
        vz: nz * out * (far / to) + tz * side,
      };
    }
    return q;
  };
  const order = createOrders(M);
  let dressed = -1;
  /** `snap` skips smoothing after a seek; `draw` is off for the in-between steps of fast play. */
  const update = (now: Moment, dt: number, time: number, snap: boolean, draw = true) => {
    const s = now.scene,
      since = time - s.shot;
    const wardrobe = now.index * 100 + M.swaps.filter((w) => time >= w.at).length;
    if (dressed !== wardrobe) {
      // a change in the break: the new man's name, number, skin and hair
      dressed = wardrobe;
      for (let i = 0; i < 22; i++) {
        const f = bodyOf(i, time);
        figures.dress(f, print.get(M.nameAt(i, time)) ?? f);
      }
      for (const c of s.cast) {
        const f = bodyOf(c.i, time);
        figures.dress(f, print.get(c.name) ?? f);
      }
    }
    for (let i = 0; i < 22; i++) {
      const p = round(i, time, now.men[i]!),
        o = order(i, time, now, p);
      const f = bodyOf(i, time);
      there[f] = now.gone[i] ? 0 : 1;
      figures.move(f, { x: p.x, z: p.z, vx: p.vx, vz: p.vz, ball: now.ball, ...o, dt, snap, gone: now.gone[i] });
    }
    const crew = M.crew.at(time);
    crew.forEach((o, i) => {
      const st = figures.men[22 + i]!.mover.state;
      facing[i] = st.dir;
      figures.move(22 + i, {
        x: o.x,
        z: o.z,
        vx: o.vx,
        vz: o.vz,
        ball: o.eye,
        grip: gesture(o, i, time, facing[i]!),
        dt,
        snap,
      });
    });
    if (camera)
      frustum.setFromProjectionMatrix(eye.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    guests.forEach((g, k) => {
      const w = g.swap,
        f = extra + k,
        old = left[k]!;
      if (time < w.at - 1e-6) {
        // he waits at halfway; before that he is not there
        const p = g.coming.at(time),
          show = time >= g.coming.from && (there[f] || snap || time > w.at - 4.5 || !seen(p));
        if (show) {
          figures.move(f, {
            ...p,
            ball: { x: 0, y: 1, z: p.vx * p.vx + p.vz * p.vz > 0.2 ? p.z : 0 },
            dt,
            snap: snap || !there[f],
          });
          there[f] = 1;
        } else hidden(f);
        out[k] = false;
        return;
      }
      const p = g.going.at(time);
      if (snap) out[k] = time > w.at + 9;
      else if (time > g.going.until || (time > w.at + 5 && !seen(p))) out[k] = true;
      if (out[k]) hidden(old);
      else {
        there[old] = 1;
        figures.move(old, { ...p, ball: { x: p.x + p.vx * 4, y: 1.5, z: p.z + p.vz * 4 }, dt, snap });
      }
    });
    props.update(crew, joints, dt, time);
    if (draw) figures.flush();
  };
  /** Soft dark patches where bodies come near the grass: firm under a planted boot, wide under a man who is down. */
  const TOUCH = (
    [
      ["L_Foot", 0.3, 0.72, 0.16],
      ["R_Foot", 0.3, 0.72, 0.16],
      ["L_Hand", 0.2, 0.5, 0.14],
      ["R_Hand", 0.2, 0.5, 0.14],
      ["Pelvis", 0.6, 0.72, 0.34],
      ["Neck", 0.5, 0.66, 0.3],
    ] as const
  ).map(([b, wide, deep, fade]) => ({ i: bones.bones.findIndex((x) => x.name === b) * 3, wide, deep, fade }));
  const ground = (
    spots: { set: (i: number, x: number, z: number, wide: number, deep: number) => void; done: () => void },
    ball: { x: number; y: number; z: number } | null,
  ) => {
    let n = 0;
    for (let f = 0; f < figures.men.length; f++) {
      const s = figures.men[f]!.mover.state.now;
      for (const t of TOUCH) {
        if (!there[f]) {
          spots.set(n++, 0, 0, 0, 0);
          continue;
        }
        const h = Math.max(0, s[t.i + 1]! - 0.07) / t.fade;
        spots.set(
          n++,
          s[t.i]!,
          s[t.i + 2]!,
          t.wide * (1 + Math.min(1, h * 0.12)),
          t.deep / (1 + h * h) + (t.i && t.wide > 0.4 ? 0.12 : 0),
        );
      }
    }
    const h = ball ? Math.max(0, ball.y - 0.11) / 0.3 : 0;
    spots.set(n, ball?.x ?? 0, ball?.z ?? 0, 0.27 + h * 0.03, ball ? 0.8 / (1 + h * h) : 0);
    spots.done();
  };
  /** The chest of whoever has place `i`: where a camera strapped to it would be, and which way it points. */
  const J = Object.fromEntries(
    (["Spine1", "Spine2", "Neck", "L_UpperArm", "R_UpperArm"] as const).map((n) => [
      n,
      bones.bones.findIndex((b) => b.name === n) * 3,
    ]),
  ) as Record<"Spine1" | "Spine2" | "Neck" | "L_UpperArm" | "R_UpperArm", number>;
  const chest = (i: number, time: number): Chest => {
    const st = figures.men[bodyOf(i, time)]!.mover.state,
      a = st.now,
      at = (j: number, k: number) => a[j + k]!,
      unit = (v: number[]) => {
        const l = Math.hypot(v[0]!, v[1]!, v[2]!) || 1;
        return v.map((c) => c / l);
      };
    const up = unit([0, 1, 2].map((k) => at(J.Neck, k) - at(J.Spine1, k))),
      across = [0, 1, 2].map((k) => at(J.R_UpperArm, k) - at(J.L_UpperArm, k)),
      f = unit([
        up[1]! * across[2]! - up[2]! * across[1]!,
        up[2]! * across[0]! - up[0]! * across[2]!,
        up[0]! * across[1]! - up[1]! * across[0]!,
      ]),
      mid = (k: number) => at(J.Spine2, k) * 0.55 + at(J.Neck, k) * 0.45;
    return {
      x: mid(0),
      y: mid(1),
      z: mid(2),
      fx: f[0]!,
      fy: f[1]!,
      fz: f[2]!,
      ux: up[0]!,
      uy: up[1]!,
      uz: up[2]!,
      rootX: st.x,
      rootZ: st.z,
      down: !!st.down,
    };
  };
  return {
    men: figures.men,
    group: figures.group,
    update,
    ground,
    chest,
    /** Lets the page say which camera is looking. */ watch: (c: Camera) => {
      camera = c;
    },
    /** The screen beside the pitch. */ screen: props.show,
  };
}
