// What a real body does, by place and by job of the moment. One match, 25 pictures a second.
const ROOT = new URL("../../../", import.meta.url).pathname,
  OUT = (process.env.POSE ?? ROOT + "data/processed/pose") + "/";
const R = ROOT + "data/raw/tracking/skillcorner",
  m = await Bun.file(`${R}/1925299_match.json`).json();
const who = new Map<number, { role: string; team: number }>();
for (const p of m.players) who.set(p.id, { role: p.player_role.acronym, team: p.team_id });
const G: Record<string, string> = {
  GK: "GK",
  LCB: "CB",
  RCB: "CB",
  CB: "CB",
  LB: "FB",
  RB: "FB",
  LWB: "FB",
  RWB: "FB",
  DM: "DM",
  LDM: "DM",
  RDM: "DM",
  LM: "CM",
  RM: "CM",
  AM: "AM",
  LW: "W",
  RW: "W",
  LF: "W",
  RF: "W",
  CF: "CF",
};
const f = new Float32Array(await Bun.file(OUT + "pose.f32").arrayBuffer());
type P = { id: number; o: number; g: string; team: number; x: number; y: number };
type Fr = { t: number; per: number; bx: number; by: number; bz: number; hold: number; l: P[] };
const F: Fr[] = [];
for (let i = 0; i < f.length;) {
  const n = f[i + 6]!,
    fr: Fr = { t: f[i]!, per: f[i + 1]!, bx: f[i + 2]!, by: f[i + 3]!, bz: f[i + 4]!, hold: f[i + 5]!, l: [] };
  for (let k = 0; k < n; k++) {
    const o = i + 7 + k * 55,
      w = who.get(f[o]!);
    if (!w) continue;
    fr.l.push({
      id: f[o]!,
      o,
      g: G[w.role] ?? "?",
      team: w.team,
      x: (f[o + 1 + 30]! + f[o + 1 + 33]!) / 2,
      y: (f[o + 1 + 31]! + f[o + 1 + 34]!) / 2,
    });
  }
  F.push(fr);
  i += 7 + n * 55;
}
const j = (o: number, k: number): [number, number, number] => [f[o + 1 + k * 3]!, f[o + 2 + k * 3]!, f[o + 3 + k * 3]!];
const sub = (a: number[], b: number[]) => [a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!],
  L = (a: number[]) => Math.hypot(a[0]!, a[1]!, a[2]!),
  dot = (a: number[], b: number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!,
  ang = (a: number[], b: number[]) => (Math.acos(Math.max(-1, Math.min(1, dot(a, b) / (L(a) * L(b))))) * 180) / Math.PI,
  wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

// 1) how far the hips open toward the ball, by the angle between his run and the ball; 2) looks away from the ball
const at = F.map((q) => new Map(q.l.map((p) => [p.id, p]))),
  bins = [0, 30, 60, 90, 120, 150, 181],
  T = new Map<string, number[]>(),
  yaw = (p: P) => {
    const lH = j(p.o, 10),
      rH = j(p.o, 11),
      hx = lH[0] - rH[0],
      hy = lH[1] - rH[1];
    return Math.atan2(-hx, hy);
  },
  gaze = (p: P) => {
    const n = j(p.o, 1),
      a = j(p.o, 2),
      b = j(p.o, 3);
    return Math.atan2(n[1] - (a[1] + b[1]) / 2, n[0] - (a[0] + b[0]) / 2);
  };
const jobOf = (q: Fr, p: P, h: P | undefined) => {
  if (p.g === "GK") return "GK";
  if (!h) return "";
  if (p === h) return "carry";
  const d = Math.hypot(p.x - h.x, p.y - h.y);
  return p.team !== h.team ? (d < 4 ? "press" : d < 30 ? "defend" : "") : d < 35 ? "support" : "";
};
for (let i = 5; i < F.length - 5; i += 3) {
  const q = F[i]!;
  if (F[i - 4]!.t !== q.t - 4 || F[i + 4]!.t !== q.t + 4) continue;
  const h = q.l.find((p) => p.id === q.hold);
  for (const p of q.l) {
    const a = at[i - 4]!.get(p.id),
      b = at[i + 4]!.get(p.id),
      job = jobOf(q, p, h);
    if (!a || !b || !job || job === "carry") continue;
    const vx = (b.x - a.x) / 0.32,
      vy = (b.y - a.y) / 0.32,
      v = Math.hypot(vx, vy);
    if (v < 0.8 || v > 9.5) continue;
    const go = Math.atan2(vy, vx),
      be = wrap(Math.atan2(q.by - p.y, q.bx - p.x) - go),
      th = wrap(yaw(p) - go) * Math.sign(be || 1),
      B = bins.findIndex((x) => Math.abs(be) * 57.3 < x) - 1,
      band =
        v < 1.6
          ? "a 0.8-1.6"
          : v < 2.5
            ? "b 1.6-2.5"
            : v < 3.5
              ? "c 2.5-3.5"
              : v < 4.5
                ? "d 3.5-4.5"
                : v < 6
                  ? "e 4.5-6"
                  : "f 6+";
    const g =
      job === "GK"
        ? "GK"
        : job === "press"
          ? "press"
          : ["CB", "FB"].includes(p.g) && job === "defend"
            ? "back"
            : "other";
    const k = `${g.padEnd(6)} ${band.padEnd(10)}|${B}`;
    const l = T.get(k) ?? [];
    l.push(th * 57.3);
    T.set(k, l);
  }
}
const med = (l: number[], x = 0.5) => {
  l.sort((a, b) => a - b);
  return l[Math.floor(x * (l.length - 1))]!;
};
console.log("hips from the run toward the ball, median (n), by angle run-ball 0-30 30-60 60-90 90-120 120-150 150-180");
const out: Record<string, (number | null)[]> = {};
for (const k of [...new Set([...T.keys()].map((k) => k.split("|")[0]!))].sort()) {
  out[k.replace(/ +/g, " ").trim()] = [0, 1, 2, 3, 4, 5].map((b) => {
    const l = T.get(`${k}|${b}`);
    return l && l.length > 25 ? Math.round(med(l)) : null;
  });
  console.log(
    k,
    [0, 1, 2, 3, 4, 5]
      .map((b) => {
        const l = T.get(`${k}|${b}`);
        return l && l.length > 25 ? `${med(l).toFixed(0)} (${l.length})` : "-";
      })
      .map((x) => x.padStart(12))
      .join(""),
  );
}
await Bun.write(OUT + "open.json", JSON.stringify(out));
// looks: head more than 40 degrees off the ball, held at least 3 pictures; per minute, length, how far, toward where he runs or not
const S = new Map<string, { frames: number; away: number; n: number; len: number[]; far: number[]; run: number[] }>(),
  cur = new Map<number, { from: number; job: string; max: number; to: number }>();
for (let i = 5; i < F.length - 5; i++) {
  const q = F[i]!,
    h = q.l.find((p) => p.id === q.hold);
  for (const p of q.l) {
    const job = jobOf(q, p, h);
    if (!job || !at[i - 1]!.has(p.id)) {
      cur.delete(p.id);
      continue;
    }
    const a = at[i - 4]!.get(p.id),
      b = at[i + 4]!.get(p.id);
    if (!a || !b) continue;
    const v = Math.hypot(b.x - a.x, b.y - a.y) / 0.32,
      key = `${job === "carry" ? "carry" : job + " " + (["GK"].includes(p.g) ? "" : p.g)} ${v < 2 ? "slow" : "fast"}`,
      st = S.get(key) ?? { frames: 0, away: 0, n: 0, len: [], far: [], run: [] };
    S.set(key, st);
    st.frames++;
    const off = wrap(gaze(p) - Math.atan2(q.by - p.y, q.bx - p.x)),
      A = Math.abs(off) * 57.3;
    if (A > 40) {
      st.away++;
      const c = cur.get(p.id);
      if (!c)
        cur.set(p.id, {
          from: i,
          job: key,
          max: A,
          to: Math.abs(wrap(gaze(p) - Math.atan2(b.y - a.y, b.x - a.x))) * 57.3,
        });
      else if (A > c.max) {
        c.max = A;
        c.to = Math.abs(wrap(gaze(p) - Math.atan2(b.y - a.y, b.x - a.x))) * 57.3;
      }
    } else {
      const c = cur.get(p.id);
      if (c) {
        cur.delete(p.id);
        if (i - c.from >= 3) {
          const s = S.get(c.job)!;
          s.n++;
          s.len.push((i - c.from) / 25);
          s.far.push(c.max);
          s.run.push(c.to);
        }
      }
    }
  }
}
console.log(
  "\nlooks away from the ball: job, minutes, share of time, looks a minute, length s p50/p90, degrees p50/p90, off his own run p50",
);
const looks: Record<string, number[]> = {};
for (const [k, s] of [...S].sort((a, b) => a[0].localeCompare(b[0])))
  if (s.frames > 1500 && s.n > 8) {
    looks[k.trim()] = [
      s.away / s.frames,
      s.n / (s.frames / 1500),
      med(s.len),
      med(s.len, 0.9),
      med(s.far),
      med(s.far, 0.9),
      med(s.run),
    ];
    console.log(
      k.padEnd(18),
      (s.frames / 1500).toFixed(1).padStart(6),
      ...looks[k.trim()]!.map((x) => x.toFixed(x < 10 ? 2 : 0).padStart(7)),
    );
  }
await Bun.write(OUT + "looks.json", JSON.stringify(looks));
