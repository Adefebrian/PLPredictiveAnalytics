/**
 * Asks the published site, or its local copy, what visitors and crawlers ask, and says what does not hold.
 *   bun deploy/check.ts https://pl.adefebrian.com
 * Only reads.
 */
const BASE = (process.argv[2] ?? "").replace(/\/$/, "");
if (!/^https?:\/\//.test(BASE)) {
  console.error("Give the address of the site.");
  process.exit(2);
}
let bad = 0;
const say = (ok: boolean, what: string, more = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${more ? `: ${more}` : ""}`);
};
const get = async (path: string, init: RequestInit = {}) => {
  const r = await fetch(BASE + path, { signal: AbortSignal.timeout(20_000), ...init });
  return { r, t: await r.text() };
};

const titles = new Set<string>();
for (const p of [
  "/",
  "/season",
  "/fixtures",
  "/tables",
  "/play-offs",
  "/awards",
  "/credits",
  "/club/arsenal",
  "/match/2645349",
]) {
  const { r, t } = await get(p);
  titles.add(/<title>([^<]*)/.exec(t)?.[1] ?? "");
  say(r.status === 200 && t.includes("Adefebrian.com"), `page ${p}`, String(r.status));
  if (!/^\/(club|match)\//.test(p))
    say(t.includes(`https://pl.adefebrian.com${p === "/" ? "" : p}`), `  names its own address`);
}
say(titles.size >= 7, "every section has its own title", [...titles].join(" | "));
for (const p of [
  "/nothing-here",
  "/api/season",
  "/.env",
  "/server.ts",
  "/data/ledger/2026-12-25.json",
  "/CHECKPOINT.md",
]) {
  const { r, t } = await get(p);
  say(r.status === 404 && t.includes("Adefebrian.com"), `missing ${p}`, String(r.status));
}

// the live forecast: a store behind a worker (prototype/edge/worker.ts)
const live = await get("/live/now.json"),
  now = live.r.ok
    ? (JSON.parse(live.t) as { stamp: string; base: string; learned_from: number; generated_at: string })
    : null;
say(
  !!now?.stamp,
  "live forecast",
  now
    ? `${now.stamp}, from ${now.base}, learned from ${now.learned_from}, ${Math.round((Date.now() - Date.parse(now.generated_at)) / 3600e3)} hours old`
    : String(live.r.status),
);
if (now) {
  for (const n of ["live", "season", "fixtures-all", "record", "club/arsenal"]) {
    const { r, t } = await get(`/live/${now.stamp}/${n}.json`);
    let ok =
      r.status === 200 &&
      /immutable/.test(r.headers.get("cache-control") ?? "") &&
      r.headers.get("x-author") === "Adefebrian.com";
    try {
      JSON.parse(t);
    } catch {
      ok = false;
    }
    say(ok, `  live ${n}`, `${r.status}, ${(t.length / 1024).toFixed(0)} KB`);
  }
  for (const p of [
    `/live/${now.stamp}.pack`,
    `/live/${now.stamp}.json`,
    `/live/${now.stamp}/nothing.json`,
    `/live/${now.stamp}/__proto__`,
    "/live/state/live.tar.zst",
    "/live/..%2fstate%2flive.tar.zst",
    "/state/live.tar.zst",
  ]) {
    const { r } = await get(p);
    say(r.status === 404, `  closed ${p}`, String(r.status));
  }
  const { r } = await get("/live/now.json", { method: "POST", body: "x" });
  say(r.status === 405, "  nothing can be sent there", String(r.status));
}

const home = await get("/"),
  h = home.r.headers;
for (const [k, want] of [
  ["content-security-policy", /default-src 'self'/],
  ["x-content-type-options", /nosniff/],
  ["referrer-policy", /./],
  ["permissions-policy", /./],
  ["cross-origin-opener-policy", /same-origin/],
  ["strict-transport-security", /max-age=\d{7,}/],
  ["x-robots-tag", /noai/],
  ["x-author", /Adefebrian\.com/],
  ["tdm-reservation", /1/],
] as const)
  say(want.test(h.get(k) ?? ""), `header ${k}`, h.get(k)?.slice(0, 60) ?? "missing");
say(
  !/immutable/.test(h.get("cache-control") ?? ""),
  "the page itself is not kept for ever",
  h.get("cache-control") ?? "none",
);
const script = /src="(\/[^"]+\.js)"/.exec(home.t)?.[1];
if (script) {
  const s = await get(script);
  say(/javascript/.test(s.r.headers.get("content-type") ?? "") && s.r.status === 200, `script ${script}`);
}
const robots = await get("/robots.txt");
say(/GPTBot/.test(robots.t) && /Disallow: \//.test(robots.t), "robots.txt refuses AI readers");
say((await get("/ai-policy.txt")).t.includes("Adefebrian.com"), "ai-policy.txt");
const map = await get("/sitemap.xml");
say(
  map.r.status === 200 && (map.t.match(/<loc>/g)?.length ?? 0) > 50,
  "sitemap",
  `${map.t.match(/<loc>/g)?.length ?? 0} addresses`,
);
if (BASE.startsWith("https:")) {
  const bot = await fetch(BASE + "/", { headers: { "user-agent": "GPTBot/1.0" } }).catch(() => null);
  say(
    bot?.status === 403,
    "Cloudflare refuses an AI reader",
    `${bot?.status}; a switch in the dashboard: Security, Settings, AI Crawler and Agent access policies`,
  );
}
console.log(bad ? `${bad} do not hold` : "all hold");
process.exit(bad ? 1 : 0);
