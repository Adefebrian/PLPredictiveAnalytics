/**
 * bun tools/carry.ts <old version> [--write]: hands plans an older staging code worked out to the code of now.
 * Only for a change that is proven to leave clean matches as they were (scripts/checks/same.ts, planned from scratch to the same
 * last digit): a plan that broke a law is never carried, it is worked out again. Without --write it only counts.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
process.env.STAGING_WORKER ??= join(import.meta.dir, "../.built/staging-worker.js");
const { base, here, jobOf } = await import("../forecast.ts"),
  { version } = await import("../staging.ts"),
  { FIRST } = await import("../src/season/run.ts");
const old = process.argv[2]!,
  write = process.argv.includes("--write"),
  now = version(),
  dir = (v: string) => join(here, ".cache/staged", v),
  key = (v: string, job: unknown) => Bun.hash(v + JSON.stringify(job)).toString(36);
const M = (await base())!,
  next = (await M.F.fixtures()).filter((f: any) => f.status === "scheduled" && f.forecast);
if (write) mkdirSync(dir(now), { recursive: true });
let clean = 0,
  unclean = 0,
  none = 0,
  there = 0;
for (const season of [null, FIRST])
  for (const f of next) {
    const P = await M.played(f.id, 0, season as any);
    if (!P) continue;
    const job = jobOf(P),
      a = join(dir(old), `${key(old, job)}.json`),
      b = join(dir(now), `${key(now, job)}.json`);
    if (!existsSync(a)) {
      none++;
      continue;
    }
    if (existsSync(b)) {
      there++;
      continue;
    }
    if (JSON.parse(readFileSync(a, "utf8")).broken?.length !== 0) {
      unclean++;
      console.log("not carried, breaks a law:", f.id, f.home, f.away);
      continue;
    }
    clean++;
    if (write) copyFileSync(a, b);
  }
console.log(
  `${old} > ${now}: ${clean} clean plans ${write ? "carried" : "could be carried"}, ${unclean} to be worked out again, ${there} there already, ${none} never worked out`,
);
process.exit();
