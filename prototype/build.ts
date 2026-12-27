/**
 * Bun.build only. Output goes to dist/; server.ts serves it.
 * Everything is written next to dist/ and then swapped in, so a page being looked at never meets a half-written site, and
 * the chunks of the build before stay for one more round, because an open page may still ask for them.
 */
import { existsSync, readdirSync, renameSync, statSync } from "node:fs";
import { rm, mkdir, cp } from "node:fs/promises";
import { join } from "node:path";
import { back, pages } from "./bundle.ts";

const here = import.meta.dir;
const dev = process.env.DEV === "1",
  /* TO=<folder> builds this source into another copy of the site, for instance 3417 from a frozen copy while shared code is being changed */ to =
    process.env.TO ?? here,
  dist = join(to, "dist"),
  out = join(to, "dist.next"),
  gone = join(to, "dist.last");
if (!existsSync(dist) && existsSync(gone)) renameSync(gone, dist); // the last build was cut off at its very end
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
const made = await pages(out, false, dev).catch((e) => {
  console.error(e instanceof AggregateError ? e.errors.map(String).join("\n") : String(e));
  process.exit(1);
});
await cp(join(here, "public"), out, { recursive: true });
const names = made.files.map((f) => f.path.slice(1));
// A page that is open while builds go by still asks for the parts it was made with: they stay for a day.
if (existsSync(dist))
  for (const n of readdirSync(dist))
    if (/-[a-z0-9]{8}\.js$/.test(n) && !names.includes(n) && Date.now() - statSync(join(dist, n)).mtimeMs < 864e5)
      await cp(join(dist, n), join(out, n), { preserveTimestamps: true });
await Bun.write(join(out, "build.json"), JSON.stringify(names));
const rows = made.files.map(({ path, bytes: b }) => ({
  file: path,
  kb: +(b.length / 1024).toFixed(1),
  gzip: +(Bun.gzipSync(b as Uint8Array<ArrayBuffer>).length / 1024).toFixed(1),
}));
console.table(rows.sort((a, b) => b.kb - a.kb));
// The server and the worker that stages matches are built from the same moment of the source as the pages. A shared file
// being edited then changes nothing on the running site until the next build, and page and worker always agree.
const own = await back();
if (!own.success) {
  for (const l of own.logs) console.error(l);
  process.exit(1);
}
// Everything is written beside its place and flushed first; what is left are a few renames in a row. A build that is cut off
// before them changed nothing. Cut off between the two of `dist`, the server reads dist.last and the next build puts it back.
const kept = join(to, ".built"),
  moves: [string, string][] = [];
await mkdir(kept, { recursive: true });
// Only what changed: the server restarts when its own file does (bun --watch), so that one goes last.
for (const o of own.outputs.sort((a, b) => Number(a.path.includes("server")) - Number(b.path.includes("server")))) {
  const name = o.path.split("/").at(-1)!,
    to = join(kept, name),
    text = await o.text();
  if (!existsSync(to) || (await Bun.file(to).text()) !== text) {
    await Bun.write(`${to}.next`, text);
    moves.push([`${to}.next`, to]);
    console.log("changed", name);
  }
}
await rm(gone, { recursive: true, force: true });
await Bun.$`sync`.quiet();
if (existsSync(dist)) renameSync(dist, gone);
renameSync(out, dist);
for (const [from, to] of moves) renameSync(from, to);
await rm(gone, { recursive: true, force: true });
