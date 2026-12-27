/**
 * Packs the live forecast for the published site: two files for five thousand answers, so an update is two uploads and one
 * switch, and never half there.
 *   bun run build && bun tools/live-pack.ts <folder>
 *
 *   live/<stamp>.pack    every answer, each packed on its own with gzip, one behind the other
 *   live/<stamp>.json    where each answer lies in it: { "season.json": [offset, length], ... }
 *   live/now.json        which stamp is shown; it has to be sent last
 *
 * edge/worker.ts reads one answer out of the pack. The names are those of src/lib/where.ts without the leading "live/".
 */
import { existsSync, readFileSync } from "node:fs";
import { mkdir, open as openFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { basename, join, resolve } from "node:path";
import type { Now, Places } from "../edge/live.ts";

const here = resolve(import.meta.dir, ".."),
  to = resolve(process.cwd(), process.argv[2] ?? ""),
  start = Date.now(),
  stop = (why: string): never => {
    console.error(why);
    process.exit(1);
  };
if (!process.argv[2]) stop("Say where to: bun tools/live-pack.ts <folder>");
const built = join(here, ".built/staging-worker.js");
if (!existsSync(built)) stop("Run `bun run build` first.");
process.env.STAGING_WORKER = built;
const { base, live } = await import("../forecast.ts"),
  { answers } = await import("./answers.ts"),
  { version } = await import("../staging.ts");
const B = await base(),
  L = (await live(B)) ?? stop("There is no whole live forecast that started from the base shown here.");

await mkdir(join(to, "live"), { recursive: true });
const parts = new Map<string, Uint8Array>(),
  places: Places = {},
  mark = new Bun.CryptoHasher("sha256");
let at = 0,
  raw = 0;
const { told, open } = await answers(
  L,
  true,
  async (full, b) => {
    const name = full.replace(/^live\//, ""),
      z = Bun.gzipSync(b as Uint8Array<ArrayBuffer>, { level: 6 });
    if (places[name]) stop(`${name} is there twice`);
    places[name] = [at, z.length];
    parts.set(name, z);
    at += z.length;
    raw += b.length;
  },
  Math.min(4, availableParallelism()),
);
// by name, so the same answers give the same stamp whatever order they came in
for (const n of [...parts.keys()].sort()) mark.update(n).update(parts.get(n)!);
const s = L.state,
  stamp = `${basename(L.dir)}-${mark.digest("hex").slice(0, 10)}`;
const f = await openFile(join(to, "live", `${stamp}.pack`), "w");
for (const p of parts.values()) await f.write(p);
await f.close();
await Bun.write(join(to, "live", `${stamp}.json`), JSON.stringify(places));
const now: Now = {
  stamp,
  base: s.base.id,
  code: version(),
  generated_at: s.generated_at,
  learned_at: s.learned_at,
  learned_from: s.learned_from,
  matches_left: open.length,
};
await Bun.write(join(to, "live/now.json"), JSON.stringify(now));

// read back the way the worker does
const pack = readFileSync(join(to, "live", `${stamp}.pack`));
if (pack.length !== at) stop(`the pack is ${pack.length} bytes and not ${at}`);
for (const [n, [a, l]] of Object.entries(places))
  try {
    JSON.parse(new TextDecoder().decode(Bun.gunzipSync(pack.subarray(a, a + l) as Uint8Array<ArrayBuffer>)));
  } catch {
    stop(`${n} cannot be read back`);
  }
for (const must of [
  "live.json",
  "record.json",
  "season.json",
  "fixtures.json",
  "fixtures-all.json",
  "awards.json",
  ...open.map((m) => `night/${m.id}.json`),
])
  if (!places[must]) stop(`${must} is not in the pack`);
console.log(
  `${told}\n${stamp}: ${Object.keys(places).length} answers, ${(raw / 1024 ** 2).toFixed(0)} MB, packed ${(at / 1024 ** 2).toFixed(1)} MB, every one read back, ${Math.round((Date.now() - start) / 1000)} s`,
);
process.exit();
