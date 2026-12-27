/**
 * Many moments of the match page in one picture, from one page load, on the real GPU without a window.
 *   bun tools/strip.ts <out.jpg> <columns> <width> <height> <run-up seconds> <moment> ...
 * A moment is "time:man:dx,dy,dz:tx,ty,tz:fov": the camera stands at the man (or the ball, man = -1) plus d, and looks at him plus t.
 */
import puppeteer from "puppeteer-core";
const [out, cols, w, h, lead, ...moments] = process.argv.slice(2),
  url = `file://${import.meta.dir}/../../docs/design/night/${process.env.PAGE ?? "index.html"}?paused&m=20`;
const b = await puppeteer.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: [
    "--headless=new",
    "--use-angle=metal",
    "--enable-unsafe-webgpu",
    "--hide-scrollbars",
    "--mute-audio",
    "--allow-file-access-from-files",
  ],
});
const p = await b.newPage();
await p.setViewport({ width: +w!, height: +h!, deviceScaleFactor: 1 });
p.on("pageerror", (e) => console.log("[pageerror]", String((e as Error).stack ?? e).slice(0, 600)));
p.on("console", (m) => {
  if (/error|warn/.test(m.type())) console.log(m.text().slice(0, 300));
});
await p.goto(url, { waitUntil: "load", timeout: 30000 });
await p.waitForFunction("window.__frame && document.body.classList.contains('ready')", { timeout: 30000 });
await p.addStyleTag({ content: process.env.HUD ? "" : "#hud,#tag{display:none!important}" });
const shots: string[] = [];
for (const m of moments) {
  const [t, man, d, look, fov] = m.split(":"),
    n = (s: string) => s.split(",").map(Number);
  await p.evaluate(
    `(async()=>{const F=window.__frame,t=${t},m=F.M.at(t),c=${man}<0?m.ball:m.men[${man}],o=${JSON.stringify(n(d!))},l=${JSON.stringify(n(look!))};F.close(${process.env.HUD ? "null" : `[c.x+o[0],o[1],c.z+o[2],c.x+l[0],l[1],c.z+l[2],${fov ?? 34}]`});F.run(t-${lead},t);for(let i=0;i<4;i++)await new Promise(r=>requestAnimationFrame(r));})()`,
  );
  await Bun.sleep(120);
  shots.push((await p.screenshot({ type: "jpeg", quality: 84, encoding: "base64" })) as string);
}
const c = +cols!,
  rows = Math.ceil(shots.length / c),
  k = Math.min(1, 2000 / (c * +w!));
await p.setViewport({ width: Math.round(c * +w! * k), height: Math.round(rows * +h! * k), deviceScaleFactor: 1 });
await p.goto("about:blank");
await p.setContent(
  `<body style="margin:0;display:grid;grid-template-columns:repeat(${c},1fr);gap:3px;background:#fff">${shots.map((s, i) => `<div style="position:relative;font:600 15px sans-serif;color:#fff"><img style="width:100%;display:block" src="data:image/jpeg;base64,${s}"><span style="position:absolute;left:6px;top:4px;background:#000;padding:1px 5px">${moments[i]!.split(":")[0]}</span></div>`).join("")}`,
);
await p.screenshot({ path: out as `${string}.jpg`, type: "jpeg", quality: 84 });
await b.close();
