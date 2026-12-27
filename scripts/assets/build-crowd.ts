/**
 * Builds the spectators: assets/footballer/crowd/crowd.bin and crowd.webp.
 *   bun scripts/assets/fetch-players.ts && bun scripts/assets/fetch-crowd.ts && bun scripts/assets/build-crowd.ts
 *
 * Fourteen people at four levels of detail share one set of points and one table of
 * poses. The file is gzip over: uint32 length of the JSON header, header, then the
 * columns it points at. Neighbouring numbers are stored as differences, which packs well.
 */
import { join } from "node:path";
import { CAST } from "./crowd/cast.ts";
import { dressed, farther, lighter, type Dressed } from "./crowd/bodies.ts";
import { count, Z, ZONES, type Mesh } from "./crowd/mesh.ts";
import { CHEERS, GROANS, LEGS, LOOP, NEUTRAL, SITS, TRACK, TRACKS, TURNS, type Pose } from "./crowd/motion.ts";
import { cellUv, FACES, faceUv, paint, SCARF, SIZE, WOOL } from "./crowd/paint.ts";
import { BONES, parentOf, restP, restQ, sharp, type Family } from "./crowd/rocketbox.ts";
const { MeshoptEncoder } = (await import(
  Bun.resolveSync("meshoptimizer", import.meta.dir + "/../../prototype")
)) as typeof import("../../prototype/node_modules/meshoptimizer/index.d.ts");
await MeshoptEncoder.ready;

const OUT = join(import.meta.dir, "../../assets/footballer/crowd"),
  people: Dressed[] = [];
for (const c of CAST) people.push(await dressed(c));
const picture = await paint(people),
  FAMILY: Family[] = ["man", "woman", "child"];
await sharp(picture, { raw: { width: SIZE, height: SIZE, channels: 4 } })
  .webp({ quality: 82, alphaQuality: 70, effort: 6 })
  .toFile(join(OUT, "crowd.webp"));

/* ---------- points: 24 bytes each ---------- */
const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4),
  look = (u: number, v: number, wide: number) => {
    let g = 0,
      a = 0,
      n = 0;
    for (let y = -wide; y <= wide; y++)
      for (let x = -wide; x <= wide; x++) {
        const o =
          (Math.min(SIZE - 1, Math.max(0, Math.round(v * SIZE) + y)) * SIZE +
            Math.min(SIZE - 1, Math.max(0, Math.round(u * SIZE) + x))) *
          4;
        g += lin(picture[o + 1]! / 255);
        a += (picture[o + 3]! - 128) / 127;
        n++;
      }
    return [g / n / 0.42, a / n] as const;
  };
const col = { pos: [] as number[], nor: [] as number[], uv: [] as number[], bone: [] as number[], ex: [] as number[] },
  index: number[] = [];
const q = (v: number, m: number) => Math.max(-m, Math.min(m, Math.round(v * m)));
type Placed = [Mesh, (u: number, v: number) => [number, number]];
/** Few triangles cut corners, so far bodies would look thinner and darker than near ones: `fat` metres and `lift` make up for it. */
const emit = (parts: Placed[], fat = 0, lift = 1) => {
  const at = index.length;
  let points = 0;
  for (const [m, place] of parts) {
    const base = col.pos.length / 4,
      ix = Uint32Array.from(m.ix),
      [order, used] = MeshoptEncoder.reorderMesh(ix, true, true),
      from = new Int32Array(used);
    for (let i = 0; i < count(m); i++) if (order[i]! < used) from[order[i]!] = i;
    for (const i of from) {
      const x = m.p[i * 3]! + m.n[i * 3]! * fat,
        y = m.p[i * 3 + 1]! + m.n[i * 3 + 1]! * fat,
        z = m.p[i * 3 + 2]! + m.n[i * 3 + 2]! * fat,
        zone = m.zone[i]!,
        U = m.uv[i * 2]!,
        W = m.uv[i * 2 + 1]!,
        [u, v] = place(U, W),
        hold = [0, 1, 2, 3].map((k) => [m.w[i * 4 + k]!, m.j[i * 4 + k]!] as const).sort((a, b) => b[0] - a[0]),
        w = hold[0]![0] / Math.max(1e-6, hold[0]![0] + hold[1]![0]),
        [grey, hair] = look(u, v, 2),
        wool = zone === Z.scarf || zone === Z.hat;
      // Where a stripe or a hoop would run over the cloth, counted in stripes: one in the middle of the chest, sleeves all in the colour of the outermost. Scarves and hats are barred whatever the shirt.
      const across =
          zone === Z.scarf
            ? m.ex[i * 2]! > 0.5
              ? W * 1.6
              : U * 5
            : zone === Z.hat
              ? W * 2.4
              : Math.max(-0.21, Math.min(0.21, x)) / 0.14 + 0.5,
        down = wool ? 0 : (y - 1.28) / 0.16;
      col.pos.push(q(x / 2.5, 32767), q(y / 2.5, 32767), q(z / 2.5, 32767), q(across / 8, 32767));
      col.nor.push(q(m.n[i * 3]!, 127), q(m.n[i * 3 + 1]!, 127), q(m.n[i * 3 + 2]!, 127), q(down / 4, 127));
      col.uv.push(Math.round(u * 65535), Math.round(v * 65535));
      col.bone.push(hold[0]![1], hold[1]![0] ? hold[1]![1] : hold[0]![1], Math.round(w * 255), zone);
      col.ex.push(
        Math.round(m.ex[i * 2]! * 255),
        Math.round(Math.min(1, m.ex[i * 2 + 1]!) * 255),
        Math.round(Math.min(1, (grey * lift) / 2) * 255),
        Math.round(Math.max(0, hair) * 255),
      );
    }
    for (const i of ix) index.push(i + base);
    points += from.length;
  }
  return { at, n: index.length - at, points };
};
const LODS = [
  { body: 900, head: 380 },
  { body: 320, head: 120 },
  { torso: 58, arm: 24, leg: 22, foot: 8, head: 40 },
  { torso: 24, arm: 10, leg: 10, foot: 2, head: 14 },
] as const;
const draws = people.map((d, cell) => {
  const face = FACES.indexOf(d.member.face),
    on = (c: number) => (u: number, v: number) => cellUv(c, u, v);
  return LODS.map((l, k) => {
    const parts: Placed[] = [
      ["body" in l ? lighter(d.body, l.body, true) : farther(d.body, l), on(cell)],
      [lighter(d.head, l.head, k < 2), (u, v) => faceUv(face, u, v)],
      [d.scarves[k]!, on(SCARF)],
    ];
    if (d.hats[k]) parts.push([d.hats[k]!, on(WOOL)]);
    return emit(parts, [0, 0.005, 0.012, 0.026][k], [1, 1, 1.08, 1.2][k]);
  });
});

/* ---------- poses: turns from the rest pose, and where the hips are ---------- */
const poses: Pose[] = [...SITS.flat(), ...CHEERS.flat(), ...GROANS.flat(), ...TRACKS.flat(), ...LEGS],
  still = restQ.map((x) => x.clone().invert()),
  F = poses.length,
  turns = new Int16Array(F * BONES.length * 3),
  hips = new Int16Array(F * 3);
poses.forEach((p, f) => {
  p.root.toArray().forEach((v, k) => {
    hips[f * 3 + k] = Math.round(v * 8192);
  });
  p.q.forEach((x, b) => {
    const s = x.clone().multiply(still[b]!).normalize();
    if (s.w < 0) s.set(-s.x, -s.y, -s.z, -s.w);
    [s.x, s.y, s.z].forEach((v, k) => {
      turns[(f * BONES.length + b) * 3 + k] = Math.round(v * 32767);
    });
  });
});

/* ---------- write ---------- */
const bufs: Uint8Array[] = [];
let size = 0;
/** Each column of a table by itself, as steps from one row to the next, low bytes before high bytes. */
const put = (a: Int16Array | Uint16Array | Int8Array | Uint8Array, stride: number, type: string) => {
  const n = a.length / stride,
    wide = a.BYTES_PER_ELEMENT,
    out = new Uint8Array(a.length * wide),
    mask = wide === 2 ? 0xffff : 0xff;
  for (let c = 0; c < stride; c++) {
    let last = 0;
    for (let i = 0; i < n; i++) {
      const v = a[i * stride + c]! & mask,
        half = wide === 2 ? 0x8000 : 0x80;
      let d = (v - last) & mask;
      last = v;
      d = d & half ? (((~d & mask) << 1) | 1) & mask : (d << 1) & mask;
      const o = c * n * wide + i;
      out[o] = d & 255;
      if (wide === 2) out[o + n] = d >> 8;
    }
  }
  const at = size;
  bufs.push(out);
  size += out.length;
  return { at, n: a.length, stride, type };
};
const head = {
  people: CAST.map((c, i) => ({
    id: c.id,
    family: FAMILY.indexOf(c.family),
    hat: !!c.hat,
    skull: people[i]!.skull.c.map((v) => +v.toFixed(4)),
    faces: [c.face, ...c.others].map((f) => {
      const a = FACES.indexOf(f),
        b = FACES.indexOf(c.face);
      return faceUv(a, 0, 0).map((v, k) => +(v - faceUv(b, 0, 0)[k]!).toFixed(5));
    }),
    draws: draws[i]!.map((d) => [d.at, d.n]),
  })),
  zones: ZONES,
  bones: BONES,
  parent: parentOf,
  rest: FAMILY.map((f) => restP[f].flatMap((p) => p.toArray().map((v) => +v.toFixed(4)))),
  rows: {
    loop: LOOP,
    track: TRACK,
    neutral: NEUTRAL,
    sits: SITS.length,
    turns: TURNS,
    cheers: CHEERS.length,
    groans: GROANS.length,
    tracks: TRACKS.length,
    legs: LEGS.length,
  },
  pos: put(Int16Array.from(col.pos), 4, "i16"),
  nor: put(Int8Array.from(col.nor), 4, "i8"),
  uv: put(Uint16Array.from(col.uv), 2, "u16"),
  bone: put(Uint8Array.from(col.bone), 4, "u8"),
  ex: put(Uint8Array.from(col.ex), 4, "u8"),
  index: put(Uint16Array.from(index), 3, "u16"),
  turns: put(turns, BONES.length * 3, "i16"),
  hips: put(hips, 3, "i16"),
};
if (col.pos.length / 4 > 65535) throw new Error("too many points for 16-bit triangles");
const text = new TextEncoder().encode(JSON.stringify(head)),
  raw = new Uint8Array(4 + text.length + size);
new DataView(raw.buffer).setUint32(0, text.length, true);
raw.set(text, 4);
{
  let o = 4 + text.length;
  for (const b of bufs) {
    raw.set(b, o);
    o += b.length;
  }
}
await Bun.write(join(OUT, "crowd.bin"), Bun.gzipSync(raw, { level: 9 }));
const kb = (n: number) => `${(n / 1024).toFixed(0)} KB`,
  part = (k: "pos" | "turns" | "index") =>
    kb(
      Bun.gzipSync(raw.slice(4 + text.length + head[k].at, 4 + text.length + head[k].at + head[k].n * 2), { level: 9 })
        .length,
    );
for (const [i, d] of draws.entries())
  console.log(CAST[i]!.id.padEnd(8), d.map((x) => `${x.n / 3} triangles, ${x.points} points`).join(" | "));
console.log(
  `${F} poses, ${col.pos.length / 4} points; crowd.bin ${kb(Bun.file(join(OUT, "crowd.bin")).size)} (places ${part("pos")}, triangles ${part("index")}, poses ${part("turns")}), crowd.webp ${kb(Bun.file(join(OUT, "crowd.webp")).size)}`,
);
