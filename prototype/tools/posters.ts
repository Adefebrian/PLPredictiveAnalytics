/**
 * Takes the still images that show before 3D starts, and instead of it when it cannot run, and the pictures of link previews (og-*.jpg).
 *   bun tools/posters.ts          (the server must be running)
 */
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import puppeteer from "puppeteer-core";
const out = join(import.meta.dir, "../public/posters"),
  base = process.env.URL ?? "http://localhost:3417";
mkdirSync(out, { recursive: true });
const b = await puppeteer.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--headless=new", "--use-angle=metal", "--enable-unsafe-webgpu", "--hide-scrollbars"],
});
/* the first one shows the crests at the size of their chances, so it belongs to one forecast; the server shows it with that one only */ const of =
  (await fetch(`${base}/api/season`)).headers.get("x-forecast") ?? "";
for (const [name, path] of [
  ["season", "/"],
  ["match", "/match/2645363?still"],
  ["ground", "/play-offs?still&bare"],
] as const)
  for (const [w, h, card] of [
    [1440, 900, false],
    [375, 812, false],
    [1200, 630, true],
  ] as const) {
    const p = await b.newPage();
    await p.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: w < 700, hasTouch: w < 700 });
    await p.goto(base + path, { waitUntil: "load" });
    await p.waitForFunction(
      "document.body.classList.contains('ready')",
      { timeout: 180000 } /* a match nobody has opened yet is staged first */,
    );
    await Bun.sleep(4500);
    await p.addStyleTag({ content: "#app,.tags{visibility:hidden!important}" });
    await Bun.sleep(200);
    const el = await p.$("#stage");
    await el!.screenshot(
      card
        ? { path: join(out, `og-${name}.jpg`) as `${string}.jpg`, type: "jpeg", quality: 82 }
        : { path: join(out, `${name}-${w}.webp`) as `${string}.webp`, type: "webp", quality: 72 },
    );
    await p.close();
  }
await b.close();
await Bun.write(join(out, "forecast.txt"), of);
const built = join(import.meta.dir, "../dist/posters");
if (existsSync(built)) for (const f of readdirSync(out)) await Bun.write(join(built, f), Bun.file(join(out, f))); // and into what is served now
for await (const f of new Bun.Glob("*").scan(out))
  console.log(f, `${(Bun.file(join(out, f)).size / 1024).toFixed(0)} KB`);
