/** Bundles what a browser gets: the pages, their styles, and the worker that prepares a match. build.ts makes the pages of the server with it, tools/export.ts the ones of the published site. */
import type { BunPlugin } from "bun";
import { join, relative, resolve } from "node:path";

const here = import.meta.dir;
/** Addons import "three"; send them to the WebGPU build so only one three ships. */
export const oneThree: BunPlugin = {
  name: "one-three",
  setup(b) {
    const target = Bun.resolveSync("three/webgpu", here);
    b.onResolve({ filter: /^three$/ }, () => ({ path: target }));
    // docs/design/night and assets/footballer sit outside this folder and have no node_modules of their own
    b.onResolve({ filter: /^three\// }, (a) => ({ path: Bun.resolveSync(a.path, here) }));
  },
};
/** The season pages share the chart styles of docs/design/night/ink.css. A class both sides use by accident once hid the league table, so the build stops at one. */
const MEANT = new Set(["seg", "ranked", "split", "lead", "half", "page", "pick", "home", "draw", "away"]),
  read = async (f: string) => (await Bun.file(f).text()).replace(/\/\*[\s\S]*?\*\//g, ""),
  mine = new Set<string>();
for (const f of new Bun.Glob("src/{ground,ui,season}/*.ts").scanSync(here))
  for (const m of (await read(join(here, f))).matchAll(/class: ?["`]([^"`]+)["`]/g))
    for (const c of m[1]!.split(/[^\w-]+/)) if (c) mine.add(c);
const both = new Set(
  [...(await read(join(here, "../docs/design/night/ink.css"))).matchAll(/(?:^|[{},])\s*\.([\w-]+)(?=[^{}]*\{)/g)]
    .map((m) => m[1]!)
    .filter((c) => mine.has(c) && !MEANT.has(c)),
);
if (both.size)
  throw new Error(
    `Class names used both by ink.css and by the season pages: ${[...both].join(", ")}. Rename ours, or add it to MEANT in bundle.ts when it is meant.`,
  );

export type Made = {
  /** Every file, from the root of the site. */ files: { path: string; bytes: Uint8Array }[];
  /** What /main.js, /style.css and /match.css are called. */ names: Record<string, string>;
};
/** `published`: every script and stylesheet gets a name that changes with its content, in a folder of its own, so it can be kept for ever. */
export async function pages(out: string, published = false, dev = false): Promise<Made> {
  const common = {
      target: "browser" as const,
      format: "esm" as const,
      minify: !dev,
      sourcemap: "none" as const,
      plugins: [oneThree],
    },
    define = { "process.env.NODE_ENV": '"production"', __DEV__: String(dev) },
    root = published ? "/js/" : "/",
    outdir = join(out, root);
  const work = await Bun.build({
    ...common,
    entrypoints: [join(here, "staging-worker.ts")],
    outdir,
    naming: { entry: "planner-[hash].[ext]" },
    define,
  });
  if (!work.success) throw new AggregateError(work.logs, "the worker did not build");
  const at = (o: { path: string }) => root + relative(outdir, resolve(outdir, o.path)),
    planner = at(work.outputs[0]!);
  const res = await Bun.build({
    ...common,
    entrypoints: [join(here, "src/main.ts"), join(here, "src/style.css"), join(here, "src/match.css")],
    outdir,
    splitting: true,
    publicPath: root,
    external: ["/fonts/*"],
    naming: {
      entry: published ? "[name]-[hash].[ext]" : "[name].[ext]",
      chunk: "[name]-[hash].[ext]",
      asset: "assets/[name]-[hash].[ext]",
    },
    define: { ...define, __PLANNER__: JSON.stringify(planner) },
  });
  if (!res.success) throw new AggregateError(res.logs, "the pages did not build");
  const outputs = [...work.outputs, ...res.outputs],
    entry = (n: string, ext: string) =>
      at(res.outputs.find((o) => new RegExp(`/${n}(-[a-z0-9]+)?\\.${ext}$`).test(o.path) && o.kind !== "chunk")!);
  return {
    files: await Promise.all(outputs.map(async (o) => ({ path: at(o), bytes: new Uint8Array(await o.arrayBuffer()) }))),
    names: {
      "/main.js": entry("main", "js"),
      "/style.css": entry("style", "css"),
      "/match.css": entry("match", "css"),
    },
  };
}
/** What runs on the machine itself: the server, the staging run, and the worker both use. */
export const back = () =>
  Bun.build({
    entrypoints: ["server.ts", "stage.ts", "staging-worker.ts"].map((f) => join(here, f)),
    target: "bun",
    format: "esm",
    naming: "[name].[ext]",
    plugins: [oneThree],
  });
