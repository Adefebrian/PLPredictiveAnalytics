/**
 * Photos are shown at 96 px at most, so they travel small. data/photos/small holds the copies the match pages needed;
 * this makes the missing ones beside it, in .cache/photos, at the same size: 360 px on the longer side. The originals stay
 * untouched. macOS only (sips).
 *   bun tools/small-photos.ts
 */
import { mkdirSync } from "node:fs";
import { basename, join } from "node:path";
import { DATA, here } from "../forecast.ts";
import { small } from "../src/lib/sections.ts";

/** The small copy of every photo that has a file: from data/photos/small, or made here once. */
export async function smallPhotos(): Promise<Map<string, string>> {
  const made = join(here, ".cache/photos"),
    out = new Map<string, string>(),
    list = ((await Bun.file(join(DATA, "photos.json")).json()) as { file: string | null }[])
      .filter((p) => p.file)
      .map((p) => p.file!);
  mkdirSync(made, { recursive: true });
  let at = 0;
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      while (at < list.length) {
        const file = list[at++]!,
          name = small(file),
          ready = join(DATA, "photos/small", name),
          mine = join(made, name);
        if (await Bun.file(ready).exists()) {
          out.set(name, ready);
          continue;
        }
        if (await Bun.file(mine).exists()) {
          out.set(name, mine);
          continue;
        }
        const r =
          await Bun.$`nice -n 10 sips -s format jpeg -s formatOptions 78 -Z 360 ${join(DATA, "photos", basename(file))} --out ${mine}`
            .quiet()
            .nothrow();
        if (r.exitCode || !(await Bun.file(mine).exists())) console.warn(`no small copy of ${basename(file)}`);
        else out.set(name, mine);
      }
    }),
  );
  return out;
}
if (import.meta.main) {
  const m = await smallPhotos();
  let n = 0;
  for (const p of m.values()) n += Bun.file(p).size;
  console.log(`${m.size} small photos, ${(n / 1048576).toFixed(1)} MB`);
}
