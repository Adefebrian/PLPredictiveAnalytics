/**
 * Stages matches before anybody opens them, into the store the server and the export read (.cache/staged/<version>/).
 *   bun run stage                       what a visitor meets first comes first, each part by date: the first drawing of every match
 *                                       still to play, then the second and the third. The example seasons are made of these
 *   bun run stage --limit 10            the same for the next ten matches
 *   bun run stage --workers 4 --sample 1     only the second drawing
 *   bun run stage --live                the live forecast instead of the published one
 *   bun run stage --pool                nothing is staged: what the published forecast has ready is put among the matches live
 *                                       mode keeps (carry.ts). Once per base, and whenever more of the base has been staged
 *   bun run stage --battery 20          without a charger: takes no new match once the battery is down to 20%
 *   bun run stage --live --minutes 10   after that many minutes only matches that cannot be watched at all are still begun. Those
 *                                       always come first, so a short run after a round leaves no match without its movement
 * Ctrl-C or `kill <process>` ends it cleanly: the matches in hand are finished, no further one is begun. A second time ends it at once.
 * It stages the forecast ../data/forecast/published points at. Whatever is already there is passed over, so a run that was
 * stopped goes on where it left off. Run it after `bun run build` with changed staging code and after every new forecast: an
 * answer is kept under the content of everything it was worked out from, so what changed is worked out again and never mixed up.
 *
 * Every match is measured against the Laws of the Game (docs/design/night/laws.ts), the ones already there included. The number
 * of laws it still breaks stands in its line, and the matches that break any are listed at the end.
 */
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { base, here, jobOf, keep, live } from "./forecast.ts";
import { DRAWINGS } from "./src/lib/where.ts";
import { battery, createStaging, held, RUN, version } from "./staging.ts";

const flag = (name: string, fallback: number) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : Math.max(0, Number(process.argv[i + 1]) || 0);
}; // -1 stands for "not said"
const limit = flag("limit", 0) || Infinity,
  workers = Math.min(8, flag("workers", 3) || 1),
  one = flag("sample", -1),
  given = (name: string) => process.argv.includes(`--${name}`),
  cache = join(here, ".cache"),
  code = version(),
  start = Date.now(),
  staging = createStaging(cache, workers);
if (held(cache)) {
  console.error("Storing is on hold. Remove .cache/staged/hold to go on.");
  process.exit(1);
}
const B = await base(),
  M = given("live") ? await live(B) : B;
if (!M) {
  console.error("There is no live forecast now.");
  process.exit(1);
}
const { dir, F, played } = M;
if (given("pool")) {
  let put = 0,
    had = 0,
    none = 0;
  for (const f of await F.fixtures())
    if (f.status === "scheduled" && f.forecast)
      for (let k = 0; k < DRAWINGS; k++) {
        const P = await played(f.id, k, null),
          done = P && (await staging.stored(jobOf(P)));
        if (!done) none++;
        else if (await keep(P, done, k, dir)) put++;
        else had++;
      }
  console.log(`${put} matches put among those live mode keeps, ${had} were there, ${none} are not played out yet`);
  process.exit();
}
const next = (await F.fixtures())
  .filter((f) => f.status === "scheduled" && f.forecast)
  .sort((a, b) => a.kickoff_utc.localeCompare(b.kickoff_utc) || a.id.localeCompare(b.id))
  .slice(0, limit);
// the example seasons are made of these drawings (standin.ts), so there is nothing to stage for them
const turns = (one >= 0 ? [one] : Array.from({ length: DRAWINGS }, (_, k) => k)).map((sample) => ({
  sample,
  season: null as number | null,
}));
const can = await M.ready(),
  bare = new Set(next.filter((f) => !can.has(f.id)).map((f) => f.id)),
  first = [...next.filter((f) => bare.has(f.id)), ...next.filter((f) => !bare.has(f.id))],
  minutes = flag("minutes", 0),
  late = () => minutes > 0 && Date.now() - start > minutes * 60e3;
const list = turns.flatMap((t) => first.map((f) => ({ f, ...t }))),
  called = (t: { sample: number; season: number | null }) =>
    t.season == null ? `drawing ${t.sample}` : `season ${t.season + 1}`;
console.log(
  `${list.length} matches (${next.length} fixtures, ${turns.map(called).join(", ")}), forecast ${dir}, version ${code}, ${workers} workers. ${bare.size} cannot be watched yet`,
);
mkdirSync(join(cache, "staged"), { recursive: true });
writeFileSync(RUN(cache), String(process.pid));
process.on("exit", () => rmSync(RUN(cache), { force: true }));
let over = 0,
  at = 0,
  made = 0,
  there = 0,
  failed = 0,
  spent = 0;
const bad: string[] = [],
  sum = new Map(turns.map((t) => [called(t), { done: 0, bad: [] as string[] }]));
/** One match is dealt with. When it was the last of its part, the part is summed up. */
const close = (t: (typeof turns)[number], name: string, broken: string[], says: string) => {
    const part = called(t),
      p = sum.get(part)!;
    p.done++;
    if (broken.length) {
      const x = `${name}: ${broken.join("; ")}`;
      bad.push(x);
      p.bad.push(x);
    }
    const left = next.length - p.done;
    console.log(
      `${part} ${p.done}/${next.length}  ${name}  ${says}${left && made ? `  about ${clock(((spent / made) * left) / workers)} to go in this part` : ""}`,
    );
    if (!left)
      console.log(
        `--- ${part} is complete at ${new Date().toTimeString().slice(0, 5)}: ${next.length} matches. ${p.bad.length ? `${p.bad.length} still break a law:\n  ${p.bad.sort().join("\n  ")}` : "None breaks a law."}`,
      );
  },
  laws = (n: number) => `${n} ${n === 1 ? "law" : "laws"} broken`;
const least = flag("battery", 0);
let empty = false;
for (const s of ["SIGINT", "SIGTERM"] as const)
  process.on(s, () => {
    if (empty) process.exit(130);
    empty = true;
    console.log("Asked to stop: finishing the matches in hand.");
  });
const clock = (s: number) => (s < 90 ? `${Math.round(s)} s` : `${Math.round(s / 60)} min`);
await Promise.all(
  Array.from({ length: workers }, async () => {
    while (at < list.length) {
      const t = list[at++]!,
        { f, sample, season } = t,
        name = `${f.id} ${f.home} v ${f.away}`,
        P = await played(f.id, sample, season),
        old = season == null ? await M.kept(f.id, sample) : null;
      if (old) {
        there++;
        close(t, name, old.broken, `kept from before, ${laws(old.broken.length)}`);
        continue;
      }
      if (!P) {
        failed++;
        close(t, name, [], "not possible");
        continue;
      }
      const job = jobOf(P),
        had = await staging.stored(job);
      if (had) {
        if (given("live") && season == null) await keep(P, had, sample, dir);
        there++;
        close(t, name, had.broken, `stored before, ${laws(had.broken.length)}`);
        continue;
      }
      if (least && !empty) {
        const now = await battery();
        if (now != null && now <= least && !empty) {
          empty = true;
          console.log(`Battery at ${now}%, no further match is begun.`);
        }
      }
      if (empty) continue;
      if (late() && !(bare.has(f.id) && sample === turns[0]!.sample)) {
        over++;
        continue;
      }
      if (version() !== code) {
        at = list.length;
        console.error("The code changed during this run. Start it again.");
        process.exitCode = 1;
        return;
      }
      if ((await (given("live") ? live(await base()) : base()))?.dir !== dir) {
        at = list.length;
        console.error("Another forecast was published during this run. Start it again.");
        process.exitCode = 1;
        return;
      }
      const t0 = Date.now(),
        ok = await staging.stage(job, true),
        s = (Date.now() - t0) / 1000;
      if (!ok) {
        failed++;
        close(t, name, [], "could not be staged");
        continue;
      }
      if (given("live") && season == null) await keep(P, ok, sample, dir);
      made++;
      spent += s;
      close(t, name, ok.broken, `${s.toFixed(1)} s, ${laws(ok.broken.length)}`);
    }
  }),
);
const old = (() => {
  try {
    return readdirSync(join(cache, "staged")).filter((d) => d !== code && d !== "running" && d !== "hold").length;
  } catch {
    return 0;
  }
})();
console.log(
  `${empty ? `Stopped with ${made + there} of ${list.length} ready. ` : ""}${made} staged, ${there} were there already, ${failed} not possible, ${over ? `${over} left for another run, ` : ""}${clock((Date.now() - start) / 1000)}${old ? `. ${old} entries of older versions in .cache/staged are no longer used.` : ""}`,
);
console.log(
  bad.length
    ? `${bad.length} of ${made + there} checked matches still break a law:\n  ${bad.sort().join("\n  ")}`
    : `${made + there} matches checked, none breaks a law.`,
);
process.exit();
