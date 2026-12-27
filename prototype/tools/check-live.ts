/**
 * Does an open page follow the live forecast? Against the exported site and a store on this machine, never the real one:
 *   npx wrangler dev --config deploy/wrangler.jsonc --persist-to <folder>     and in another window
 *   STORE=<folder> OUT=<folder with live/> bun tools/check-live.ts
 * It puts a second pack beside the first, moves the switch, takes it away, and gives it a wrong base. At the end the store is as it was.
 */
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer, { type Page } from "puppeteer-core";
import type { Now } from "../edge/live.ts";

const URL_ = process.env.URL ?? "http://127.0.0.1:8788",
  STORE = process.env.STORE!,
  OUT = process.env.OUT!,
  BUCKET = "pl-adefebrian-live";
if (!/127\.0\.0\.1|localhost/.test(URL_) || !STORE || !OUT) {
  console.error("Only for this machine: set STORE and OUT.");
  process.exit(2);
}
const tmp = mkdtempSync(join(tmpdir(), "live-")),
  now = JSON.parse(readFileSync(join(OUT, "live/now.json"), "utf8")) as Now;
const r2 = async (...a: string[]) => {
  const p = Bun.spawn(["npx", "--yes", "wrangler@4.177.0", "r2", "object", ...a, "--local", "--persist-to", STORE], {
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
  });
  if (await p.exited) throw new Error(await new Response(p.stderr).text());
};
const put = (key: string, file: string) => r2("put", `${BUCKET}/${key}`, "--file", file),
  show = async (n: Now) => {
    const f = join(tmp, "now.json");
    writeFileSync(f, JSON.stringify(n));
    await put("live/now.json", f);
  };
let bad = 0;
const say = (ok: boolean, what: string, more = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "BAD "} ${what}${more ? `: ${more}` : ""}`);
};
const until = async (p: Page, f: () => unknown, s = 12) => {
  for (let k = 0; k < s * 5; k++) {
    if (await p.evaluate(f).catch(() => false)) return true;
    await Bun.sleep(200);
  }
  return false;
};
const second: Now = { ...now, stamp: "20261227T000000Z-0123456789", learned_from: now.learned_from + 7 };

const b = await puppeteer.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--mute-audio"],
});
try {
  const p = await b.newPage(),
    asked: string[] = [],
    errors: string[] = [];
  await p.setViewport({ width: 1440, height: 900 });
  p.on("pageerror", (e) => errors.push(String(e)));
  p.on("response", (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith("/live/") || u.pathname.startsWith("/a/")) asked.push(`${r.status()} ${u.pathname}`);
  });
  const on = () =>
      p.evaluate(() => {
        const w = document.querySelector(".which");
        return !w ? "none" : w.classList.contains("fixed") ? "base" : "live";
      }),
    pressed = (l: "base" | "live") =>
      p.evaluate((l) => (document.querySelector<HTMLButtonElement>(`button[data-forecast="${l}"]`)?.click(), 0), l),
    line = () =>
      p.evaluate(() => document.querySelector<HTMLElement>(".which .newness .full")?.textContent?.slice(0, 90) ?? "");
  await show(now);
  await p.goto(URL_ + "/tables", { waitUntil: "networkidle0" });
  const packs = asked.filter((x) => x.includes(now.stamp));
  say(
    (await on()) === "live" && packs.length > 0 && packs.every((x) => x.startsWith("200")),
    "opens on Latest and reads the pack",
    `${packs.length} answers; ${await line()}`,
  );
  await p.goto(URL_ + "/record", { waitUntil: "networkidle0" });
  await pressed("base");
  await Bun.sleep(2500);
  /* the track record itself always reads both */ asked.length = 0;
  await p.goto(URL_ + "/tables", { waitUntil: "networkidle0" });
  say(
    (await on()) === "base" && asked.filter((x) => x.includes(".pack") || x.includes(now.stamp)).length <= 1,
    "Original does not take its chances from the pack",
    await line(),
  );
  asked.length = 0;
  await p.goto(URL_ + "/fixtures", { waitUntil: "networkidle0" });
  say((await on()) === "base", "Original is remembered on the next page");
  await pressed("live");
  await Bun.sleep(2500);
  say(
    (await on()) === "live" && asked.some((x) => x.startsWith("200") && x.includes(now.stamp)),
    "and Latest comes back",
  );
  await p.goto(URL_ + "/tables", { waitUntil: "networkidle0" });
  say(await p.evaluate(() => document.querySelector<HTMLElement>(".newer")!.hidden), "no notice while nothing is new");
  await Promise.all([
    put(`live/${second.stamp}.pack`, join(OUT, "live", `${now.stamp}.pack`)),
    put(`live/${second.stamp}.json`, join(OUT, "live", `${now.stamp}.json`)),
  ]);
  await show(second);
  const look = () => p.evaluate(() => (document.dispatchEvent(new Event("visibilitychange")), 0));
  await look();
  say(
    await until(p, () => !document.querySelector<HTMLElement>(".newer")!.hidden),
    "a new pack is noticed while the page is open",
    await p.evaluate(() => document.querySelector(".newer")!.textContent!),
  );
  if (process.env.SHOTS)
    for (const w of [1440, 390, 320]) {
      await p.setViewport({ width: w, height: 800 });
      await Bun.sleep(300);
      await p.screenshot({
        path: join(process.env.SHOTS, `newer-${w}.png`),
        clip: { x: 0, y: 0, width: w, height: 260 },
      });
      const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      say(wide <= 0, `the notice fits at ${w} px`);
    }
  await p.setViewport({ width: 1440, height: 900 });
  asked.length = 0;
  await p.evaluate(() => document.querySelector<HTMLElement>(".newer")!.click());
  await Bun.sleep(2500);
  say(
    asked.some((x) => x.startsWith("200") && x.includes(second.stamp)) && !asked.some((x) => x.includes(now.stamp)),
    "one press shows the new one",
    `${asked.filter((x) => x.includes(second.stamp)).length} answers from it, none from the old`,
  );
  await p.goto(`${URL_}/match/2645363`, { waitUntil: "domcontentloaded" });
  await until(p, () => !!document.querySelector(".which"), 20);
  await show(now);
  await p.evaluate(() => (document.dispatchEvent(new Event("visibilitychange")), 0));
  say(
    await until(p, () => {
      const n = document.querySelector<HTMLElement>(".newer");
      return !!n && !n.hidden;
    }),
    "on a match page it only says so, the match goes on",
  );
  // the switch may be half a minute old in a browser; these two ask what happens after that
  await p.setCacheEnabled(false);
  await show({ ...now, base: "v9" });
  await p.goto(URL_ + "/tables", { waitUntil: "networkidle0" });
  await Bun.sleep(800);
  say(
    (await p.evaluate(() => document.querySelectorAll("table tr, .row").length)) > 20 &&
      !(await p.evaluate(() => !!document.querySelector(".which:not(.fixed)"))),
    "live of another base is not shown, the page stands on Original",
  );
  await r2("delete", `${BUCKET}/live/now.json`);
  await p.goto(URL_ + "/", { waitUntil: "domcontentloaded" });
  /* the first page plays a match and is never still */ say(
    (await until(p, () => document.body.innerText.length > 500, 25)) &&
      !(await p.evaluate(() => !!document.querySelector(".which"))),
    "without a live forecast the site stands, and offers none",
  );
  say(!errors.length, "no error on any page", errors.slice(0, 2).join(" | "));
} finally {
  await b.close();
  await show(now);
  await r2("delete", `${BUCKET}/live/${second.stamp}.pack`);
  await r2("delete", `${BUCKET}/live/${second.stamp}.json`);
}
console.log(bad ? `${bad} wrong` : "all hold");
process.exit(bad ? 1 : 0);
