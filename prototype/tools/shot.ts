/**
 * Screenshots on the real GPU without opening a window.
 *   bun tools/shot.ts <url> <out.(png|jpg|webp)> [w=1440] [h=900] [wait=2500] [js]
 */
import puppeteer from "puppeteer-core";

const [url, out, w = "1440", h = "900", wait = "2500", js] = process.argv.slice(2);
const flags = (process.env.CHROME_FLAGS ?? "").split(" ").filter(Boolean);
const b = await puppeteer.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: [
    "--headless=new",
    "--use-angle=metal",
    "--enable-unsafe-webgpu",
    "--hide-scrollbars",
    "--mute-audio",
    ...flags,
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
p.on("console", (m) => console.log(`[${m.type()}]`, m.text().slice(0, 900)));
p.on("pageerror", (e) => console.log("[pageerror]", String((e as Error).stack ?? e).slice(0, 900)));
p.on("response", (r) => {
  if (r.status() >= 400) console.log("[http]", r.status(), r.url().slice(0, 200));
});
await p.goto(url!, { waitUntil: "load", timeout: 30000 });
await Bun.sleep(+wait!);
if (js) {
  const r = await p.evaluate(js);
  if (r !== undefined) console.log("eval:", typeof r === "string" ? r : JSON.stringify(r));
  await Bun.sleep(Number(process.env.AFTER ?? 1200));
}
const type = /\.jpe?g$/.test(out!) ? "jpeg" : /webp$/.test(out!) ? "webp" : "png";
await p.screenshot({ path: out as `${string}.png`, type, ...(type === "png" ? {} : { quality: 82 }) });
await b.close();
