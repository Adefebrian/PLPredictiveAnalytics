// Real GPU, 1440x900 at pixel ratio 2: frame times while the match plays. fps.ts page "query"
import puppeteer from "../../prototype/node_modules/puppeteer-core";
const b = await puppeteer.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--headless=new", "--use-angle=metal", "--enable-unsafe-webgpu", "--hide-scrollbars", "--mute-audio"],
});
const p = await b.newPage();
await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
await p.goto("file://" + process.argv[2] + "?" + (process.argv[3] ?? "m=30"), { waitUntil: "load" });
await p.waitForFunction("window.__frame && document.body.classList.contains('ready')");
await new Promise((r) => setTimeout(r, 2500));
console.log(
  process.argv[3],
  await p.evaluate(
    `(async()=>{const T=[];let l=performance.now(),t0=l;await new Promise(d=>{const f=()=>{const n=performance.now();T.push(n-l);l=n;n-t0<12000?requestAnimationFrame(f):d()};requestAnimationFrame(f)});const s=T.slice(1).sort((a,b)=>a-b),q=x=>s[Math.floor(s.length*x)].toFixed(1);return 'frames '+s.length+' median '+q(.5)+' p95 '+q(.95)+' p99 '+q(.99)+' max '+s.at(-1).toFixed(1)+' over 20 ms '+s.filter(x=>x>20).length})()`,
  ),
);
await b.close();
