// What a leg does around a moment: snap.ts <id> <man> <time>
import { stage } from "./stagelib.ts";
const root = new URL("../../", import.meta.url).pathname,
  { readFootballer, createRig } = await import(root + "assets/footballer/rig.ts"),
  { createOrders } = await import(root + "docs/design/night/orders.ts");
const [id, man, at] = process.argv.slice(2),
  { M } = (await stage(id!)) as any,
  f = readFootballer(await Bun.file(root + "assets/footballer/footballer.bin").arrayBuffer()),
  rig = createRig(f),
  I = rig.id,
  order = createOrders(M),
  i = +man!,
  r = rig.create(i + 1, 1);
for (let k = Math.round((+at! - 3) * 60); k <= (+at! + 0.12) * 60; k++) {
  const t = k / 60,
    m = M.at(t),
    p = M.look(t, i),
    o = order(i, t, m, p);
  r.update({
    x: p.x,
    z: p.z,
    vx: p.vx,
    vz: p.vz,
    ball: m.ball,
    ...o,
    dt: 1 / 60,
    snap: k === Math.round((+at! - 3) * 60),
  });
  if (t > +at! - 0.12) {
    const s = r.state as any,
      n = s.now,
      rel = (b: string) => {
        const j = I[b]! * 3;
        return `${(n[j] - p.x).toFixed(2)},${n[j + 1].toFixed(2)},${(n[j + 2] - p.z).toFixed(2)}`;
      };
    console.log(
      t.toFixed(3),
      "L",
      rel("L_Toe0"),
      "R",
      rel("R_Toe0"),
      "ball",
      (m.ball.x - p.x).toFixed(2),
      (m.ball.z - p.z).toFixed(2),
      "touch",
      o.touch ? `${o.touch.until.toFixed(2)} ${o.touch.first ? "first" : ""} foot ${s.tap.foot}` : "-",
      "kick",
      o.kick ? o.kick.kind + " " + o.kick.until.toFixed(2) : "-",
      "dir",
      s.dir.toFixed(2),
      "held",
      s.held.join(),
      "off",
      s.off.map((x: any) => `${x[0].toFixed(2)},${x[2].toFixed(2)}`).join(" / "),
      "aside",
      s.aside.map((x: any) => `${x[0].toFixed(2)},${x[1].toFixed(2)}`).join(" / "),
    );
  }
}
