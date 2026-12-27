// Every man who goes down, after a foul, an overhead kick or a diving header, on the body the page draws: does the tackle reach him, does he stay out of the grass, does any joint jump, does he come to rest.
// fall.ts <ids> [list]
import { stage } from "./stagelib.ts";
const root = new URL("../../", import.meta.url).pathname,
  { readFootballer, createRig } = await import(root + "assets/footballer/rig.ts"),
  { createOrders } = await import(root + "docs/design/night/orders.ts"),
  f = readFootballer(await Bun.file(root + "assets/footballer/footballer.bin").arrayBuffer());
const list = process.argv[3] === "list",
  H = 1 / 120,
  worst: Record<string, [number, string]> = {},
  note = (k: string, v: number, c: string) => {
    if (!worst[k] || v > worst[k]![0]) worst[k] = [v, c];
  };
let n = 0,
  fouls = 0;
const THICK: Record<string, number> = {
  Bip01: 0.09,
  Head: 0.09,
  L_Hand: 0.02,
  R_Hand: 0.02,
  L_Forearm: 0.035,
  R_Forearm: 0.035,
  L_Calf: 0.045,
  R_Calf: 0.045,
  L_Foot: 0.05,
  R_Foot: 0.05,
};
for (const id of (process.argv[2] ?? "2645363").split(",")) {
  const { M } = (await stage(id)) as any,
    order = createOrders(M);
  for (const d of M.downs) {
    const rig = createRig(f),
      I = rig.id,
      man = rig.create(d.who + 1, 1),
      other = d.foul ? M.scenes.find((s: any) => s.foul && Math.abs(s.shot - d.at) < 1.5)?.foul?.by : null,
      names = Object.keys(THICK),
      was: number[][][] = [];
    let first = true,
      sunk = 0,
      sunkAt = "",
      sharp = 0,
      sharpAt = "",
      lie = 9,
      fast = 0;
    for (let t = d.at - 1.2; t <= d.until + 0.8; t += H) {
      const now = M.at(t),
        p = now.men[d.who];
      man.update({
        x: p.x,
        z: p.z,
        vx: p.vx,
        vz: p.vz,
        ball: now.ball,
        ...order(d.who, t, now, p),
        dt: H,
        snap: first,
      });
      first = false;
      const q = man.state.now,
        j = names.map((k) => [0, 1, 2].map((a) => q[I[k] * 3 + a]!)),
        u = t - d.at;
      was.push(j);
      if (was.length > 3) was.shift();
      if (u > 0)
        names.forEach((k, i) => {
          const s = THICK[k]! - j[i]![1]!;
          if (s > sunk) {
            sunk = s;
            sunkAt = `${k} at ${u.toFixed(2)}`;
          }
        });
      if (u > 0.5 && t < d.until - 1) lie = Math.min(lie, j[0]![1]!);
      if (was.length === 3)
        names.forEach((k, i) => {
          const [a, b, c] = was.map((w) => w[i]!),
            v = Math.hypot(...c!.map((x, e) => x - b![e]!)) / H,
            g = Math.hypot(...c!.map((x, e) => x - 2 * b![e]! + a![e]!)) / H / H;
          if (v > fast) fast = v;
          if (g > sharp) {
            sharp = g;
            sharpAt = `${k} at ${u.toFixed(2)}`;
          }
        });
    }
    const name = `${id} ${d.at.toFixed(2)}s man ${d.who} ${d.foul ? "fouled" : (d.from?.how ?? "down")}`,
      gap = other ? Math.hypot(d.hit.x - other.x, d.hit.z - other.z) : 0;
    n++;
    if (d.foul) fouls++;
    if (list)
      console.log(
        name,
        `| from the tackler ${gap.toFixed(2)} m | in the grass ${sunk.toFixed(3)} ${sunkAt} | hips lowest ${lie.toFixed(2)} | fastest joint ${fast.toFixed(1)} m/s | sharpest ${sharp.toFixed(0)} m/s2 ${sharpAt}`,
      );
    note("tackler away from him, m", gap, name);
    note("in the grass, m", sunk, name + " " + sunkAt);
    note("hips never lower than, m", lie, name);
    note("fastest joint, m/s", fast, name);
    note("sharpest change of a joint, m/s2", sharp, name + " " + sharpAt);
  }
}
console.log(`${n} men down, ${fouls} fouled`);
for (const [k, [v, c]] of Object.entries(worst)) console.log(k.padEnd(34), v.toFixed(3).padStart(9), " ", c);
