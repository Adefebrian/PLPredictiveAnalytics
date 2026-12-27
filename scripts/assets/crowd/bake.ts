/** Writes assets/footballer/crowd/{people,coat}.webp.   bun scripts/assets/crowd/bake.ts */
import { join } from "node:path";
const root = join(import.meta.dir, "../../.."),
  proto = join(root, "prototype"),
  out = join(root, "assets/footballer/crowd");
const puppeteer = (await import(Bun.resolveSync("puppeteer-core", proto))).default;
const built = await Bun.build({
  entrypoints: [join(import.meta.dir, "page.ts")],
  target: "browser",
  format: "esm",
  minify: true,
  plugins: [
    {
      name: "three",
      setup(b) {
        b.onResolve({ filter: /^three\// }, (a) => ({ path: Bun.resolveSync(a.path, proto) }));
      },
    },
  ],
});
if (!built.success) {
  console.error(built.logs);
  process.exit(1);
}
const js = await built.outputs[0]!.text();
const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch(q) {
    const p = new URL(q.url).pathname;
    if (p === "/")
      return new Response("<!doctype html><body><script type=module src=/p.js></script>", {
        headers: { "content-type": "text/html" },
      });
    if (p === "/p.js") return new Response(js, { headers: { "content-type": "text/javascript" } });
    const m = p.match(/^\/figure\/([\w-]+\.\w+)$/);
    return m ? new Response(Bun.file(join(root, "assets/footballer", m[1]!))) : new Response("", { status: 404 });
  },
});
const b = await puppeteer.launch({
    executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
    args: ["--headless=new", "--use-angle=metal", "--enable-unsafe-webgpu"],
  }),
  page = await b.newPage();
page.on("console", (m: any) => {
  if (m.type() !== "log") console.log(m.text().slice(0, 300));
});
page.on("pageerror", (e: any) => console.log(String(e).slice(0, 500)));
await page.goto(server.url.href);
await page.waitForFunction("window.__crowd", { timeout: 60000 });
for (const [i, n] of ["people", "coat"].entries()) {
  const d = (await page.evaluate(`window.__crowd[${i}]`)) as string;
  await Bun.write(join(out, `${n}.webp`), Buffer.from(d.split(",")[1]!, "base64"));
  console.log(n, (Bun.file(join(out, `${n}.webp`)).size / 1024).toFixed(0), "KB");
}
await b.close();
server.stop(true);
