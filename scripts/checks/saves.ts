// Every kind of save on its own, from every distance and height: does the body stay a body, and does gravity alone move it in the air?
// saves.ts [list]
import { solveSave, type Save, type SaveKind, type SavePose } from "../../assets/footballer/keeper.ts";
type V = [number, number, number];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  L = (a: V) => Math.hypot(...a),
  dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  mix = (a: V, b: V, w: number): V => [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w, a[2] + (b[2] - a[2]) * w],
  add = (a: V, b: V, k: number): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const CASES: [SaveKind, number, number, boolean, 1 | 2, number][] = []; // kind, metres to the side, height, held, hands, seconds
for (const held of [true, false]) {
  for (const h of [0.75, 1.0, 1.25]) for (const d of [0, 0.25]) CASES.push(["chest", d, h, held, 2, 0.45]);
  for (const h of [1.5, 1.9, 2.25]) for (const d of [0, 0.3]) CASES.push(["high", d, h, held, 2, 0.5]);
  for (const h of [0.11, 0.4]) for (const d of [0, 0.3]) CASES.push(["scoop", d, h, held, 2, 0.45]);
  for (const h of [0.7, 1.1, 1.6]) for (const d of [0.5, 0.9]) CASES.push(["reach", d, h, held, 2, 0.45]);
  for (const h of [0.11, 0.45, 0.9, 1.4, 1.9, 2.25])
    for (const d of [1.1, 1.7, 2.4]) CASES.push(["dive", d, h, held, held || d < 2 ? 2 : 1, 0.75]);
}
for (const h of [0.11, 0.35]) for (const d of [0.3, 0.7, 1.1]) CASES.push(["foot", d, h, false, 2, 0.35]);
const worst: Record<string, [number, string]> = {},
  note = (k: string, v: number, c: string) => {
    if (!worst[k] || v > worst[k]![0]) worst[k] = [v, c];
  },
  rows: string[] = [];
for (const side of [1, -1] as const)
  for (const [kind, d, h, held, hands, begin] of CASES) {
    const s: Save = {
        key: 1,
        kind,
        hands,
        held,
        begin,
        x: 0,
        z: 0,
        vx: 0,
        vz: 0,
        face: 0.4,
        side,
        to: {
          x: Math.cos(0.4) * d * side + Math.sin(0.4) * 0.4,
          y: h,
          z: -Math.sin(0.4) * d * side + Math.cos(0.4) * 0.4,
        },
        into: { x: -Math.sin(0.4), y: 0, z: -Math.cos(0.4) },
      },
      S = solveSave(s),
      N = S.frames,
      name = `${kind} ${d} m to the side, ${h} m high, ${held ? "held" : "parried"}`,
      H = 1 / 60;
    let hand = 9,
      arm = 0,
      armAt = 0,
      sunk = 0,
      float = 0,
      wild = 0,
      wildAt = "",
      fall = 0,
      slide = 0,
      high = 0;
    const bad = (q: SavePose) =>
      ["pelvis", "neck", "elbow", "wrist", "knee", "ankle"].some((k) => JSON.stringify((q as any)[k]).includes("null"));
    if (N.some(bad)) {
      console.log("NOT A NUMBER", name);
      continue;
    }
    N.forEach((q, i) => {
      const t = i * H - begin,
        face = add(add(q.neck, q.up2, 0.16), q.front2, 0.035);
      for (const k of [0, 1]) {
        for (const p of [
          q.elbow[k]!,
          mix(q.elbow[k]!, q.wrist[k]!, 0.5),
          q.wrist[k]!,
          add(q.wrist[k]!, q.fingers[k]!, 0.09),
        ]) {
          const a = 0.125 - L(sub(p, face)),
            y = Math.min(0.5, Math.max(0.05, dot(sub(p, q.pelvis), q.up2))),
            c = sub(p, add(q.pelvis, q.up2, y)),
            r2: V = [
              q.up2[1] * q.front2[2] - q.up2[2] * q.front2[1],
              q.up2[2] * q.front2[0] - q.up2[0] * q.front2[2],
              q.up2[0] * q.front2[1] - q.up2[1] * q.front2[0],
            ],
            b = 0.095 - Math.hypot(dot(c, r2) / 1.45, dot(c, q.front2));
          if (Math.max(a, b) > arm) {
            arm = Math.max(a, b);
            armAt = t;
          }
        }
      }
      const lows = [
        q.pelvis[1] - 0.1,
        ...q.knee.map((p) => p[1] - 0.05),
        ...q.ankle.map((p) => p[1] - 0.055),
        ...q.shoulder.map((p) => p[1] - 0.07),
        ...q.wrist.map((p) => p[1] - 0.03),
        ...q.elbow.map((p) => p[1] - 0.04),
        face[1] - 0.11,
      ];
      sunk = Math.max(sunk, -Math.min(...lows));
      if (kind === "dive" && t > S.lands + 0.2 && t < S.lands + 0.45)
        float = Math.max(
          float,
          q.pelvis[1] - 0.24,
          Math.min(...q.ankle.map((p) => p[1])) - 0.12,
          Math.min(...q.shoulder.map((p) => p[1])) - 0.16,
        );
      if (i > 1)
        for (const k of ["pelvis", "neck", "elbow", "wrist", "knee", "ankle"] as const) {
          const at = (f: SavePose, j: number) => (k === "pelvis" || k === "neck" ? f[k] : f[k][j]!) as V;
          for (const j of k === "pelvis" || k === "neck" ? [0] : [0, 1]) {
            const a = at(N[i - 2]!, j),
              b = at(N[i - 1]!, j),
              c = at(q, j),
              acc = L([c[0] - 2 * b[0] + a[0], c[1] - 2 * b[1] + a[1], c[2] - 2 * b[2] + a[2]]) / H / H;
            if (acc > wild && Math.abs(t - H - S.lands) > 0.05) {
              wild = acc;
              wildAt = `${k}${j} at ${t.toFixed(2)}`;
            }
          }
        }
      if (kind === "dive" && i > 1 && t - 2 * H > -S.off + 0.01 && t < S.lands - 0.01) {
        const a = N[i - 2]!.com,
          b = N[i - 1]!.com,
          c = q.com;
        fall = Math.max(
          fall,
          L([
            (c[0] - 2 * b[0] + a[0]) / H / H,
            (c[1] - 2 * b[1] + a[1]) / H / H + 9.81,
            (c[2] - 2 * b[2] + a[2]) / H / H,
          ]),
        );
      }
      if (Math.abs(t) < H / 2)
        for (const k of [0, 1]) {
          const p = add(add(q.wrist[k]!, q.fingers[k]!, 0.085), q.palm[k]!, 0.03),
            g = L(sub(p, [s.to.x, s.to.y, s.to.z])) - 0.11;
          hand = Math.min(hand, g);
        }
      high = Math.max(high, Math.min(...q.ankle.map((p) => p[1])) - 0.1);
    });
    if (kind === "foot") {
      const q = N[Math.round(begin * 60)]!,
        b: V = [s.to.x, s.to.y, s.to.z];
      hand = Math.min(...[0, 1].map((k) => L(sub(add(q.ankle[k]!, q.ahead[k]!, 0.05), b)) - 0.11 - 0.05));
    }
    note("palm or boot from the ball, m", Math.max(0, hand), name);
    note("arm inside head or ribs, m", arm, `${name} at ${armAt.toFixed(2)}`);
    note("into the grass, m", sunk, name);
    note("lying above the grass, m", float, name);
    note("sharpest change of a joint, m/s2", wild, `${name} ${wildAt}`);
    note("pull in the air other than gravity, m/s2", fall, name);
    note("speed at take-off, m/s", S.leaves, name);
    if (side > 0)
      rows.push(
        `${kind.padEnd(6)} ${d.toFixed(2)} ${h.toFixed(2)} ${held ? "held" : "parr"} | ball ${hand.toFixed(2)} | arm ${arm.toFixed(3)}@${armAt.toFixed(2)} | sunk ${sunk.toFixed(2)} float ${float.toFixed(2)} | air ${high.toFixed(2)} | off ${S.off.toFixed(2)} v${S.leaves.toFixed(1)} lands ${S.lands.toFixed(2)} | sharp ${wild.toFixed(0)} ${wildAt} | g ${fall.toFixed(1)}`,
      );
  }
if (process.argv[2])
  console.log(rows.filter((r) => process.argv[2] === "list" || r.startsWith(process.argv[2]!)).join("\n"));
for (const [k, [v, c]] of Object.entries(worst)) console.log(k.padEnd(44), v.toFixed(3).padStart(9), " ", c);
