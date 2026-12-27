// Packs the pose recording: per frame [frame, period, ballx, bally, ballz, holder, n] then n x [player, 18 joints x 3]. NaN where not seen.
const ROOT = new URL("../../../", import.meta.url).pathname,
  OUT = (process.env.POSE ?? ROOT + "data/processed/pose") + "/";
const R = ROOT + "data/raw/tracking/skillcorner";
const J = [
  "neck",
  "nose",
  "lEar",
  "rEar",
  "lShoulder",
  "rShoulder",
  "lElbow",
  "rElbow",
  "lWrist",
  "rWrist",
  "lHip",
  "rHip",
  "lKnee",
  "rKnee",
  "lAnkle",
  "rAnkle",
  "lBigToe",
  "rBigToe",
];
const p = Bun.spawn(["unzip", "-p", `${R}/1925299_pose.jsonl.zip`, "1925299.jsonl"], { stdout: "pipe" }),
  out = Bun.file(OUT + "pose.f32").writer(),
  dec = new TextDecoder();
let left: Uint8Array[] = [],
  frames = 0,
  seen = 0,
  all = 0,
  names = new Map<string, number>();
const one = (b: Uint8Array) => {
  const d = JSON.parse(dec.decode(b));
  if (!d.period || !d.player_data?.length) return;
  const l = d.player_data.filter((q: any) => {
    all++;
    return q.joints && Object.keys(q.joints).length > 10;
  });
  seen += l.length;
  for (const q of l) for (const k of Object.keys(q.joints)) names.set(k, (names.get(k) ?? 0) + 1);
  const a = new Float32Array(7 + l.length * 55),
    n = (v: any) => (v === null || v === undefined ? NaN : +v);
  a.set([
    d.frame,
    d.period,
    n(d.ball_data?.x),
    n(d.ball_data?.y),
    n(d.ball_data?.z),
    n(d.possession?.player_id),
    l.length,
  ]);
  l.forEach((q: any, i: number) => {
    const o = 7 + i * 55;
    a[o] = q.player_id;
    J.forEach((j, k) => {
      const v = q.joints[j]?.xyz;
      for (let c = 0; c < 3; c++) a[o + 1 + k * 3 + c] = v ? n(v[c]) : NaN;
    });
  });
  out.write(new Uint8Array(a.buffer));
  frames++;
};
for await (const c of p.stdout) {
  let s = 0;
  for (;;) {
    const e = c.indexOf(10, s);
    if (e < 0) break;
    const piece = c.subarray(s, e);
    if (left.length) {
      left.push(piece);
      one(Buffer.concat(left));
      left = [];
    } else one(piece);
    s = e + 1;
  }
  if (s < c.length) left.push(c.slice(s));
}
await out.end();
console.log({ frames, seen, all, names: Object.fromEntries(names) });
