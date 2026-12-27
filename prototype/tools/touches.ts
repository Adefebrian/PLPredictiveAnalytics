/**
 * Spells on the ball as picture strips, one row each, from the page's own match: the ball comes, is taken, carried and played.
 *   bun tools/touches.ts <out.jpg> <kind> <rows> <from s> [page]     kind: carry | once | any | shot | high
 * The camera stands square to the way he goes, at hip height, and moves with him.
 */
import puppeteer from "puppeteer-core";
const [out, kind = "carry", rows = "3", from = "20", page = "index.html"] = process.argv.slice(2),
  W = 420,
  H = 320,
  url = `file://${page.startsWith("/") ? page : `${import.meta.dir}/../../docs/design/night/${page}`}?paused&m=20`;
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
await p.setViewport({ width: 1050, height: 800, deviceScaleFactor: 1 });
p.on("pageerror", (e) => console.log("[pageerror]", String((e as Error).stack ?? e).slice(0, 500)));
await p.goto(url, { waitUntil: "load", timeout: 30000 });
await p.waitForFunction("window.__frame && document.body.classList.contains('ready')", { timeout: 30000 });
await p.addStyleTag({ content: "#hud,#tag{display:none!important}" });
const picks = (await p.evaluate(
  `(()=>{const M=window.__frame.M,A=M.acts;return A.map((a,k)=>({k,a,n:A[k+1],before:A[k-1]})).filter(({a,n,before})=>a.recv>${from}&&a.who>=0&&n&&before&&(${{ carry: "a.by==='feet'&&a.free-a.recv>1&&a.out!=='shot'", once: "a.by==='touch'&&a.how==='foot'&&a.out==='pass'", any: "a.by==='feet'", shot: "a.out==='shot'", high: "a.out==='high'&&a.by!=='still'" }[kind]})).slice(0,${rows}).map(({k,a,n})=>{const m=M.look((a.recv+a.free)/2,a.who),d=Math.hypot(m.vx,m.vz)>.8?[m.vx,m.vz]:[(n.a.x-a.b.x),(n.a.z-a.b.z)],l=Math.hypot(...d)||1;return{k,who:a.who,by:a.by,out:a.out,recv:a.recv,free:a.free,dx:d[0]/l,dz:d[1]/l,v:Math.hypot(m.vx,m.vz)};});})()`,
)) as any[];
const shots: { s: string; t: string }[] = [];
for (const q of picks) {
  console.log(
    `act ${q.k} man ${q.who} ${q.by} ${q.out} ${q.recv.toFixed(2)} to ${q.free.toFixed(2)} s, ${q.v.toFixed(1)} m/s`,
  );
  const span = Math.max(0, q.free - q.recv),
    marks =
      span < 0.3
        ? [-0.5, -0.3, -0.15, -0.05, 0, 0.06, 0.15, 0.35]
        : [-0.35, -0.1, 0, span * 0.33, span * 0.66, span - 0.12, span, span + 0.18],
    side = q.dz * 1 > 0 ? 1 : -1;
  for (const u of marks) {
    const t = q.recv + u;
    await p.evaluate(
      `(async()=>{const F=window.__frame,c=F.M.look(${t},${q.who});F.close([c.x+${q.dz * 4.6 * side},1.15,c.z+${-q.dx * 4.6 * side},c.x+${q.dx * 0.35},0.78,c.z+${q.dz * 0.35},27]);F.run(${t}-1.1,${t});for(let i=0;i<3;i++)await new Promise(r=>requestAnimationFrame(r));})()`,
    );
    await Bun.sleep(60);
    shots.push({
      t: `${q.who} ${u >= 0 ? "+" : ""}${u.toFixed(2)}`,
      s: (await p.screenshot({ type: "jpeg", quality: 82, encoding: "base64" })) as string,
    });
  }
}
await p.setViewport({ width: 8 * 250, height: Math.ceil(shots.length / 8) * 250, deviceScaleFactor: 1 });
await p.goto("about:blank");
await p.setContent(
  `<body style="margin:0;display:grid;grid-template-columns:repeat(8,1fr);gap:2px;background:#fff">${shots.map((x) => `<div style="position:relative;height:248px;overflow:hidden;font:600 13px sans-serif;color:#fff"><img style="height:118%;position:absolute;left:50%;top:-4%;transform:translateX(-50%)" src="data:image/jpeg;base64,${x.s}"><span style="position:absolute;left:4px;top:3px;background:#000;padding:1px 4px">${x.t}</span></div>`).join("")}`,
);
await p.screenshot({ path: out as `${string}.jpg`, type: "jpeg", quality: 86 });
await b.close();
void W;
void H;
