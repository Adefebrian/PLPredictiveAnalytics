// bun scripts/checks/carried.ts [how many]: takes stored plans of the code of now, plays them, and looks whether a law is broken
import { existsSync, readFileSync } from "node:fs";
process.env.STAGING_WORKER = import.meta.dir + "/../../prototype/.built/staging-worker.js";
const { base, here, jobOf } = await import("../../prototype/forecast.ts"),
  { version } = await import("../../prototype/staging.ts"),
  { play } = await import("../../prototype/src/match/play.ts"),
  { inspect } = await import("../../docs/design/night/laws.ts");
const M = (await base())!,
  v = version(),
  many = Number(process.argv[2] ?? 6),
  F = (await M.F.fixtures()).filter((f: any) => f.status === "scheduled" && f.forecast),
  L: any[] = [];
for (const f of F) {
  const P = await M.played(f.id, 0, null as any);
  if (!P) continue;
  const j = jobOf(P),
    p = `${here}/.cache/staged/${v}/${Bun.hash(v + JSON.stringify(j)).toString(36)}.json`;
  if (existsSync(p)) L.push({ f, j, p });
}
const step = Math.max(1, Math.floor(L.length / many));
let bad = 0,
  n = 0;
for (let i = 0; i < L.length && n < many; i += step) {
  const { f, j, p } = L[i],
    k = JSON.parse(readFileSync(p, "utf8"));
  n++;
  const t = Date.now(),
    m = play(j, k.patience) as any,
    b = inspect(m);
  if (b.length) bad++;
  console.log(f.id, f.home, "v", f.away, b.length, "laws broken", ((Date.now() - t) / 1000).toFixed(1), "s");
}
console.log(`${n} stored plans played again, ${bad} break a law`);
process.exit(bad ? 1 : 0);
