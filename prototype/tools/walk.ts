/**
 * Several screenshots from one page load, on the real GPU, without a window.
 *   bun tools/walk.ts <url> <w> <h> <out prefix> "name|wait ms|js" ...
 */
import puppeteer from "puppeteer-core";
const [url, w, h, prefix, ...steps] = process.argv.slice(2);
const b = await puppeteer.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  protocolTimeout: 90000,
  args: [
    "--headless=new",
    "--use-angle=metal",
    "--enable-unsafe-webgpu",
    "--hide-scrollbars",
    "--mute-audio",
    ...(process.env.CHROME_FLAGS ?? "").split(" ").filter(Boolean),
  ],
});
const p = await b.newPage();
await p.setViewport({
  width: +w!,
  height: +h!,
  deviceScaleFactor: Number(process.env.DPR ?? 1),
  isMobile: +w! < 700,
  hasTouch: +w! < 700,
});
if (process.env.REDUCED) await p.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
const seen = new Map<string, number>();
const log = (s: string) => {
  const n = (seen.get(s) ?? 0) + 1;
  seen.set(s, n);
  if (n < 3) console.log(s);
};
p.on("console", (m) => log(`[${m.type()}] ${m.text().slice(0, 900)}`));
p.on("pageerror", (e) => log(`[pageerror] ${String((e as Error).stack ?? e).slice(0, 900)}`));
p.on("response", (r) => {
  if (r.status() >= 400) log(`[http] ${r.status()} ${r.url().slice(0, 200)}`);
});
await p.goto(url!, { waitUntil: "load", timeout: 30000 });
for (const s of steps) {
  const [name, ms, ...js] = s.split("|"),
    code = js.join("|");
  if (code) {
    const r = await p.evaluate(code);
    if (r !== undefined && r !== null) console.log(`${name}:`, typeof r === "string" ? r : JSON.stringify(r));
  }
  await Bun.sleep(+ms!);
  if (name && !name.startsWith("_"))
    await p.screenshot({
      path: `${prefix}${name}.${process.env.EXT ?? "png"}` as `${string}.png`,
      ...(process.env.EXT ? { type: process.env.EXT as "webp", quality: +(process.env.Q ?? 80) } : {}),
    });
}
await b.close();
