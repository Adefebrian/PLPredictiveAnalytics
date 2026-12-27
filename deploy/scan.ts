/**
 * Reads the exported site before it goes out and says what must not be in it.
 *   bun deploy/scan.ts <folder>
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";

const ROOT = resolve(process.argv[2] ?? "");
let bad = 0;
const say = (ok: boolean, what: string, more = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${more ? `: ${more}` : ""}`);
};
const files = readdirSync(ROOT, { recursive: true, withFileTypes: true })
  .filter((e) => !e.isDirectory())
  .map((e) => {
    const p = join(e.parentPath, e.name);
    return { p: relative(ROOT, p), size: statSync(p).size, link: e.isSymbolicLink() };
  });
const total = files.reduce((n, f) => n + f.size, 0),
  big = [...files].sort((a, b) => b.size - a.size);
// Cloudflare Pages, free plan: 20,000 files, 25 MiB each (developers.cloudflare.com/pages/platform/limits, read 26 December 2026)
say(files.length < 20_000, "number of files", `${files.length} of 20,000`);
say(big[0]!.size < 25 * 1024 ** 2, "largest file", `${(big[0]!.size / 1024 ** 2).toFixed(1)} MiB of 25, ${big[0]!.p}`);
console.log(`     ${(total / 1024 ** 2).toFixed(0)} MiB in all`);
say(!files.some((f) => f.link), "no links to other places");
for (const must of ["index.html", "404.html", "_headers", "robots.txt", "ai-policy.txt", "sitemap.xml"])
  say(
    files.some((f) => f.p === must),
    `has ${must}`,
  );

const forbidden = files.filter((f) =>
  /(^|\/)(raw|engine|audit|ledger|node_modules|\.git|\.env[^/]*|\.cache|\.built)(\/|$)|CHECKPOINT|\.(map|rs|ts|py|sh|csv|gz|bak|md|DS_Store)$|\.DS_Store/.test(
    f.p,
  ),
);
say(
  !forbidden.length,
  "no file that belongs at home",
  forbidden
    .slice(0, 5)
    .map((f) => f.p)
    .join(", "),
);
const words = [
    /\/Users\/\w+/,
    /\/private\/tmp/,
    /localhost:\d+/,
    /sk-[A-Za-z0-9_-]{20,}/,
    /gh[pousr]_[A-Za-z0-9]{20,}/,
    /AKIA[0-9A-Z]{16}/,
    /-----BEGIN [A-Z ]*PRIVATE KEY/,
    /brian@jalgroup/,
    /jalgroup\.id/,
  ],
  hits = new Map<string, string[]>();
for (const f of files)
  if (/\.(html|js|css|json|txt|xml|svg|webmanifest)$|^_/.test(f.p)) {
    const t = readFileSync(join(ROOT, f.p), "utf8");
    for (const w of words) {
      const m = w.exec(t);
      if (m) hits.set(m[0], [...(hits.get(m[0]) ?? []), f.p]);
    }
    if (extname(f.p) === ".json")
      try {
        JSON.parse(t);
      } catch {
        say(false, "readable JSON", f.p);
      }
  }
say(
  !hits.size,
  "no folder of this laptop, no key, no work address",
  [...hits]
    .slice(0, 6)
    .map(([k, v]) => `${k} in ${v.length} files, first ${v[0]}`)
    .join("; "),
);
console.log(bad ? `${bad} do not hold` : "all hold");
process.exit(bad ? 1 : 0);
