/**
 * Writes the whole site as files, for Cloudflare Pages: no server, nothing asked, nothing counted.
 *   bun run build && bun tools/export.ts ../deploy/site
 *   CRESTS=0 bun tools/export.ts ../deploy/site        with plain badges of our own instead of the club crests
 *
 * Every page and every answer comes from app.ts, asked in this process without a port, so what is published is what was
 * tested on the laptop. src/lib/where.ts says which file holds which answer; the pages read the same table.
 * Matches that were staged (`bun run stage`) go out with their plan, the others without: the reader's browser makes it.
 *
 * The folder is written beside the cache first and moved into place when it is whole. An older folder there is replaced
 * only when this tool wrote it, which a small file in it says.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { cp, mkdir, rename, rm } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";

const here = resolve(import.meta.dir, ".."),
  target = resolve(process.cwd(), process.argv[2] ?? ""),
  SIGN = "written-by-export.txt",
  MOST = 15_000,
  LARGEST = 25 * 1024 ** 2,
  start = Date.now();
const stop = (why: string): never => {
  console.error(why);
  process.exit(1);
};
if (!process.argv[2]) stop("Say where to: bun tools/export.ts <folder>");
if (
  existsSync(target) &&
  (!statSync(target).isDirectory() || (readdirSync(target).length && !existsSync(join(target, SIGN))))
)
  stop(`${target} holds something this tool did not write. Nothing was changed.`);

/* The plans were made by the built worker, so the store is asked under its version. The browser gets the worker of the source as it is now; the two have to be the same. */
const built = join(here, ".built/staging-worker.js");
process.env.STAGING_WORKER = built;
const { back, pages } = await import("../bundle.ts"),
  plainCode = (t: string) => t.replace(/^\/\/ .*$/gm, ""),
  now = (await back()).outputs.find((o) => o.path.endsWith("staging-worker.js"))!;
if (!existsSync(built) || plainCode(readFileSync(built, "utf8")) !== plainCode(await now.text()))
  stop(
    "The source has changed since the last build. Run `bun run build` first, and stage again if the match code changed.",
  );
const { app, HOME, SAFE } = await import("../app.ts"),
  { base, live } = await import("../forecast.ts"),
  { PACKED } = await import("../src/lib/where.ts"),
  { AWARD, SECTIONS } = await import("../src/lib/sections.ts"),
  { answers, ask } = await import("./answers.ts"),
  { version } = await import("../staging.ts"),
  { HEADERS } = await import("../../rights/rights.ts"),
  { PLAIN } = await import("../badge.ts");

const out = join(here, ".cache/export");
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
let bytes = 0;
const sizes: [string, number][] = [];
const write = async (name: string, body: string | Uint8Array | ArrayBuffer) => {
  const path = join(out, name);
  await mkdir(dirname(path), { recursive: true });
  const n = await Bun.write(path, body as string);
  bytes += n;
  sizes.push([name, n]);
  return n;
};
const hash = (list: [string, bigint][]) =>
  Bun.hash(
    list
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map((x) => x.join(" "))
      .join("\n"),
  ).toString(36);

/* ---------- the forecast ---------- */
const B = await base(),
  L = await live(B),
  made: [string, bigint][] = [],
  told: string[] = [];
/* The live forecast is not in the folder: it changes after every match, so it lies in Cloudflare's store and edge/worker.ts hands it out (live-pack.ts). */
const { open, told: about } = await answers(B, false, async (name, b) => {
  made.push([name, Bun.hash(b) as bigint]);
  await write(`d/${name}`, b);
});
told.push(about);
const mark = hash(made);
await rename(join(out, "d"), join(out, "pending"));
await mkdir(join(out, "d"));
await rename(join(out, "pending"), join(out, "d", mark));
for (const s of sizes) s[0] = s[0].replace(/^d\//, `d/${mark}/`);

/* ---------- figures, grass, ball and sky: one folder with a mark of its own ---------- */
const parts = [
  ...readdirSync(join(here, "../assets/footballer"))
    .filter((f) => /\.(webp|png|bin)$|^skin\.json$/.test(f))
    .map((f) => `/figures/${f}`),
  ...readdirSync(join(here, "../assets/footballer/crowd"))
    .filter((f) => /\.(webp|bin)$/.test(f))
    .map((f) => `/figures/crowd/${f}`),
  ...readdirSync(join(here, "../assets/pitch"))
    .filter((f) => /\.webp$/.test(f))
    .map((f) => `/turf/${f}`),
  ...readdirSync(join(here, "public/assets"))
    .filter((f) => !f.startsWith("."))
    .map((f) => `/assets/${f}`),
];
const kept = await Promise.all(
    parts.map(async (u) => {
      const b = await ask(u);
      return PACKED.includes(u)
        ? { u: `${u}.z`, b: Bun.gzipSync(b as Uint8Array<ArrayBuffer>, { level: 9 }) as Uint8Array }
        : { u, b };
    }),
  ),
  body = hash(kept.map(({ u, b }) => [u, Bun.hash(b) as bigint]));
for (const { u, b } of kept) await write(`a/${body}${u}`, b);

/* ---------- files that keep their names ---------- */
for (const d of ["fonts", "posters", "cc"])
  for (const f of readdirSync(join(here, "public", d)))
    if (!f.startsWith(".") && f !== "forecast.txt") await write(`${d}/${f}`, readFileSync(join(here, "public", d, f)));
await write("licences.txt", readFileSync(join(here, "public/licences.txt")));
for (const c of await B.F.clubs()) await write(`crests/${c.crest}`, await ask(`/crests/${c.crest}`));
const { small } = await import("../src/lib/sections.ts");
for (const f of new Set((await B.F.photos()).filter((p) => p.file).map((p) => small(p.file!))))
  await write(`photos/small/${f}`, await ask(`/photos/small/${f}`));
for (const f of ["robots.txt", "ai-policy.txt", "ai.txt", ".well-known/tdmrep.json"]) {
  const b = await ask(`/${f}`),
    t = new TextDecoder().decode(b);
  await write(f, f === "robots.txt" && !/^sitemap:/im.test(t) ? `${t.trimEnd()}\n\nSitemap: ${HOME}/sitemap.xml\n` : b);
}

/* ---------- pages ---------- */
const code = await pages(join(here, ".cache/export-code"), true);
for (const f of code.files) await write(f.path.slice(1), f.bytes);
const names = new Set(code.files.map((f) => f.path));
for (const f of code.files)
  for (const [, to] of new TextDecoder().decode(f.bytes).matchAll(/["'`](\/[\w./-]+\.(?:js|css))["'`]/g))
    if (!names.has(to!) && !Object.keys(code.names).includes(to!))
      stop(`${f.path} asks for ${to}, which is not there. The folder was not replaced.`);
const dress = (t: string) => {
  let v = t.replace(
    "</head>",
    () => `<meta name="files" content="/d/${mark}">\n<meta name="assets" content="/a/${body}">\n</head>`,
  );
  for (const [was, is] of Object.entries(code.names)) v = v.replaceAll(`"${was}"`, `"${is}"`);
  return v;
};
const page = async (path: string, file: string, change = (t: string) => t, want = 200) => {
  await write(file, change(dress(new TextDecoder().decode(await ask(path, want)))));
};
const clubs = await B.F.clubs(),
  sections = Object.keys(SECTIONS).filter((k) => k !== "record" || L),
  addresses = [
    ...sections.map((k) => `/${k}`),
    ...clubs.map((c) => `/club/${c.slug}`),
    ...Object.keys(AWARD).map((a) => `/awards/${a}`),
  ];
for (const a of addresses) await page(a, a === "/" ? "index.html" : `${a.slice(1)}.html`);
// one page for all matches; the match it opens puts its own name and address into it
await page(`/match/${open[0]!.id}`, "shell/match.html", (t) =>
  t.replace(/<link rel="canonical"[^>]*>\n/, "").replace(/<meta property="og:url"[^>]*>\n/, ""),
);
await page("/nothing-here", "404.html", undefined, 404);
const day = (await B.F.season()).generated_at.slice(0, 10),
  xml = [...addresses, ...open.map((f) => `/match/${f.id}`)].map(
    (a) => `<url><loc>${HOME}${a === "/" ? "/" : a}</loc><lastmod>${day}</lastmod></url>`,
  );
await write(
  "sitemap.xml",
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${xml.join("\n")}\n</urlset>\n`,
);

/* ---------- how Cloudflare serves it ---------- */
await write("_redirects", "/season /season/walk 301\n/match/* /shell/match 200\n");
const rule = (path: string, h: Record<string, string>) =>
    `${path}\n${Object.entries(h)
      .map(([k, v]) => `  ${k}: ${v}`)
      .join("\n")}\n`,
  ever = { "cache-control": "public, max-age=31536000, immutable" },
  aDay = { "cache-control": "public, max-age=86400" };
await write(
  "_headers",
  [
    rule("/*", { ...HEADERS, ...SAFE, "strict-transport-security": "max-age=31536000" }),
    ...["/js/*", "/d/*", "/a/*", "/fonts/*"].map((p) => rule(p, ever)),
    ...["/crests/*", "/photos/*", "/posters/*", "/cc/*", "/marks/*"].map((p) => rule(p, aDay)),
  ].join("\n"),
);
const logo = /<meta name="statsbomb" content="([^"]+)">/.exec(new TextDecoder().decode(await ask("/credits")))?.[1];
if (logo) await write(logo.slice(1), await ask(logo));
else told.push("StatsBomb's logo is not in data/credits. Their terms ask for it: do not publish without.");
await write(SIGN, "This folder is written by a tool. Everything in it is replaced the next time.\n");

/* ---------- is it whole, and may it go out ---------- */
const still =
  (await Bun.file(join(here, "public/posters/forecast.txt"))
    .text()
    .catch(() => "")) === B.mark();
if (!still && !PLAIN)
  told.push(
    "The still of the start page belongs to another forecast, so the empty ground stands there. With the server running, `bun tools/posters.ts` takes a new one.",
  );
const KIND: [RegExp, string][] = [
    [/^d\/[^/]+\/(live\/)?night\/[^/]+\/s\d+\.json$/, "matches of the seasons"],
    [/^d\/[^/]+\/(live\/)?night\/[^/]+\//, "drawings of the matches"],
    [/^d\/[^/]+\/(live\/)?night\//, "analyses of the matches"],
    [/^d\//, "season, clubs, awards and the rest of the forecast"],
    [/^photos\//, "photos"],
    [/^a\//, "figures, grass, ball and sky"],
    [/^(crests|marks|cc)\//, "crests and logos"],
    [/^js\//, "scripts and styles"],
    [/^posters\//, "stills"],
    [/./, "pages, letters, notes"],
  ],
  kinds = new Map<string, [number, number]>();
for (const [n, s] of sizes) {
  const k = KIND.find(([is]) => is.test(n))![1],
    v = kinds.get(k) ?? [0, 0];
  kinds.set(k, [v[0] + 1, v[1] + s]);
}
sizes.sort((a, b) => b[1] - a[1]);
const mb = (n: number) => `${(n / 1024 ** 2).toFixed(n < 1024 ** 2 ? 2 : 1)} MB`;
console.log(
  `\nForecast ${basename(B.dir)}${L ? `, live ${basename(L.dir)}` : ", no live forecast"}, match code ${version()}, files under /d/${mark}${PLAIN ? ", plain badges instead of crests" : ""}\n${told.join("\n")}\n\n${sizes.length} files, ${mb(bytes)}. What they are:\n${[
    ...kinds,
  ]
    .sort((a, b) => b[1][1] - a[1][1])
    .map(([k, [n, s]]) => `  ${mb(s).padStart(9)}  ${String(n).padStart(6)} files  ${k}`)
    .join("\n")}\nThe largest:\n${sizes
    .slice(0, 10)
    .map(([n, s]) => `  ${mb(s).padStart(9)}  ${n}`)
    .join("\n")}`,
);
if (sizes.length > MOST) stop(`More than ${MOST} files; Cloudflare takes 20,000. The folder was not replaced.`);
if (sizes[0]![1] > LARGEST) stop("A file is larger than Cloudflare's 25 MiB. The folder was not replaced.");
const old = `${out}-old`;
await rm(old, { recursive: true, force: true });
await mkdir(dirname(target), { recursive: true });
if (existsSync(target))
  await rename(target, old).catch(() =>
    cp(target, old, { recursive: true }).then(() => rm(target, { recursive: true, force: true })),
  );
await rename(out, target).catch(() =>
  cp(out, target, { recursive: true }).then(() => rm(out, { recursive: true, force: true })),
);
await rm(old, { recursive: true, force: true });
console.log(`\nWritten to ${target} in ${Math.round((Date.now() - start) / 1000)} s.`);
process.exit();
