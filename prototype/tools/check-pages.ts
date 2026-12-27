/**
 * Opens every kind of page once with a Premier League subject and once with a Championship one, in a real browser, and uses it:
 * the match in 3D, on the board, as an analysis (every button of it) and in the bodycam, every tab and man of the side panel, a match of a season,
 * a club and one of its players, the walk, the end, awards and play-offs. The chance tabs must change the figures on the grass, not only the heading. The two leagues have different records, so a page that
 * is right for one can be broken for the other. Any page error, failed answer, or a sentence that something "is not available" fails.
 *   bun tools/check-pages.ts [widths] [id,id...]      1440,390 and the first match of each league by default; the server must be running
 *   URL=http://127.0.0.1:8788 bun tools/check-pages.ts      the exported site
 * It prints one line per page and ends with 1 when anything was wrong. SHOTS=<folder> keeps a picture of each, ONLY=<word> opens only the pages with it in their name, ONLY="!a|b" those with neither.
 */
import { mkdirSync } from "node:fs";
import puppeteer, { type Page } from "puppeteer-core";
import { plain } from "../src/lib/where.ts";

const at = process.env.URL ?? "http://localhost:3417",
  shots = process.env.SHOTS,
  widths = (process.argv[2] ?? "1440,390").split(",").map(Number),
  home = await (await fetch(at)).text(),
  files = /<meta name="files" content="([^"]+)">/.exec(home)?.[1],
  live = /<meta name="live-forecast"/.test(home),
  base = process.env.FORECAST === "base",
  now =
    files && live && !base
      ? ((await (await fetch(at + "/live/now.json")).json().catch(() => null)) as { stamp: string } | null)
      : null, // a page opens with the latest forecast, so its matches are the ones to open; FORECAST=base checks the original
  get = async (p: string) =>
    (
      await fetch(
        at +
          (now
            ? `/live/${now.stamp}/${plain(p, true).replace(/^live\//, "")}`
            : files
              ? `${files}/${plain(p)}`
              : live && !base
                ? `${p}?forecast=live`
                : p),
      )
    ).json(); // the published site answers from files
type Listed = { id: string; competition: string; home: string; kickoff_utc: string; p: unknown };
const fixtures = ((await get("/api/fixtures")) as Listed[])
    .filter((f) => f.p)
    .sort((a, b) => a.kickoff_utc.localeCompare(b.kickoff_utc)),
  first = (league: string) => fixtures.find((f) => f.competition === league)!;
const ids = process.argv[3]?.split(","),
  games = ids ? ids.map((id) => fixtures.find((f) => f.id === id)!) : [first("Premier League"), first("Championship")],
  many = ((await get("/api/walk/0")) as { of: number }).of,
  /** The last example season there is. */ N = Math.min(2, many - 1),
  walk = (await get(`/api/walk/${N}`)) as { matches: { id: string; c: number; h: string }[] };

/** What is done on a page once it stands. It answers with what is wrong. */
type Use = (p: Page) => Promise<string[]>;
const wait = (s: number) => Bun.sleep(s * 1000),
  click = (p: Page, q: string) =>
    p.evaluate((q) => {
      const e = document.querySelector<HTMLElement>(q);
      e?.click();
      return !!e;
    }, q);
const heads = new Map<string, string>();
/** Every heading from the first picture to the last list, then every button on the page once. */
const analysis =
  (id: string): Use =>
  async (p) => {
    await p.evaluate(async () => {
      for (const b of [...document.querySelectorAll<HTMLButtonElement>(".page button")].slice(0, 150)) {
        b.click();
        await new Promise((r) => setTimeout(r, 8));
      }
    });
    const h = await p.evaluate(() => [...document.querySelectorAll("h2")].map((e) => e.textContent!.trim())),
      from = h.indexOf("If they played it 100 times"),
      to = h.indexOf("What this forecast cannot know");
    heads.set(id, h.slice(Math.max(0, from)).join(" / "));
    return from < 0 || to < from ? [`headings: ${h.join(" / ") || "none"}`] : [];
  };
/** Three moments of the match, then every tab of the side panel and every man in its list. */
const panel: Use = async (p) => {
  const bad: string[] = [];
  for (const m of [0, 30, 75]) {
    await p.evaluate((m) => (globalThis as unknown as { __match: { go: (m: number) => void } }).__match.go(m), m);
    await wait(0.4);
  }
  bad.push(
    ...(await p.evaluate(async () => {
      const out: string[] = [],
        sleep = (ms: number) => new Promise((r) => setTimeout(r, ms)),
        right = document.querySelector<HTMLElement>(".right");
      if (!right) return ["no side panel"];
      let men = 0;
      for (const b of [...right.querySelectorAll<HTMLButtonElement>(".seg button")]) {
        b.click();
        await sleep(60);
        if (right.innerText.trim().length < 40) out.push(`empty panel after ${b.textContent}`);
      }
      const pick = right.querySelector<HTMLSelectElement>("select");
      for (const o of pick ? [...pick.options] : []) {
        pick!.value = o.value;
        pick!.dispatchEvent(new Event("change", { bubbles: true }));
        await sleep(25);
        men++;
        for (const b of [...right.querySelectorAll<HTMLButtonElement>(".seg button")].slice(-2)) {
          b.click();
          await sleep(10);
        }
        const m = right.innerText.match(/.{0,30}(undefined|NaN|\[object).{0,20}/)?.[0];
        if (m) out.push(`${o.textContent}: ${m}`);
      }
      if (men < 22) out.push(`${men} men in the list`);
      return out;
    })),
  );
  await click(p, "#end");
  await wait(0.6);
  return bad;
};
const bodycam: Use = async (p) => {
  if (!(await click(p, '[data-view="bodycam"]'))) return ["no bodycam button"];
  await wait(3);
  return p.evaluate(() => {
    const s = document.querySelector<HTMLSelectElement>(".worn select");
    if (!s) return ["the bodycam did not open"];
    for (const i of [3, 11, 18])
      if (s.options[i]) {
        s.value = s.options[i]!.value;
        s.dispatchEvent(new Event("change", { bubbles: true }));
      }
    return [];
  });
};
const players: Use = async (p) => {
  const q = "table th[scope=row] button",
    n = await p.evaluate((q) => document.querySelectorAll(q).length, q);
  if (!n) return ["no players in the table"];
  for (const i of [0, Math.floor(n / 2), n - 1]) {
    await p.evaluate((q, i) => document.querySelectorAll<HTMLElement>(q)[i]!.click(), q, i);
    await wait(0.5);
    if (!(await p.evaluate(() => !!document.querySelector("dialog[open], [role=dialog]")))) return ["no player sheet"];
    await p.keyboard.press("Escape");
    await wait(0.2);
  }
  return [];
};
const press = (p: Page, name: string) =>
  p.evaluate((name) => {
    const b = [...document.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent!.trim() === name);
    b?.click();
    return !!b;
  }, name);
/** Presses a button while the page stands still and compares the grass before and after: a heading that changes over figures that do not is worse than an error. */
const moves = async (
  p: Page,
  name: string,
  clip: { x: number; y: number; width: number; height: number },
): Promise<string[]> => {
  /* clip is where it stands in the window, the picture is cut out of the page */ const look = async () => {
      const y = clip.y + (await p.evaluate(() => scrollY));
      return Bun.hash(await p.screenshot({ clip: { ...clip, y }, captureBeyondViewport: false, type: "png" }));
    },
    was = await look();
  if (!(await press(p, name))) return [`no button "${name}"`];
  await wait(2.2);
  return (await look()) === was ? [`"${name}" changes nothing on the grass`] : [];
};
/** The upper rows of the table, clear of the dock. */
const upper = (p: Page) =>
  p.evaluate(() => {
    const r = document.querySelector(".grassbox")!.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: Math.min(r.height, 300) };
  });
const steps: Use = async (p) => {
  const bad: string[] = [];
  await wait(2.5);
  for (const name of [
    "Relegation",
    "Top four",
    "Champions",
    "Championship",
    "Relegation",
    "Promoted",
    "Next day",
    "Skip to the end",
  ])
    bad.push(...(await moves(p, name, await upper(p))));
  await press(p, "Premier League");
  await press(p, "Next match");
  return bad;
};
const onOneClub =
  (up: string): Use =>
  async (p) => {
    await wait(2.5);
    return [...(await moves(p, "Relegation", await upper(p))), ...(await moves(p, up, await upper(p)))];
  };
const tabs: Use = async (p) => {
  const n = await p.evaluate(() => document.querySelectorAll(".awi a").length);
  for (let i = 0; i < n; i++) {
    await p.evaluate((i) => document.querySelectorAll<HTMLElement>(".awi a")[i]!.click(), i);
    await wait(0.5);
  }
  return n ? [] : ["no awards"];
};
const start: Use = async (p) => {
  const bad: string[] = [],
    v = p.viewport()!;
  for (const y of [1, 2, 2.6]) {
    await p.evaluate((y) => scrollTo(0, innerHeight * y), y);
    await wait(0.8);
  }
  await wait(2.5);
  for (const name of ["Relegation", "Top four or up", "Champions"])
    bad.push(...(await moves(p, name, { x: 0, y: 140, width: v.width, height: 300 })));
  return bad;
};
/** The end of the season is the forecast's own table: the same clubs in the same order with the same points as under Tables. */
const same: Use = async (p) => {
  const got = await p.evaluate(
    () => (document.querySelector(".grassbox")?.getAttribute("aria-label") ?? "").split(": ")[1]?.split(", ") ?? [],
  );
  await p.goto(new URL("/tables", p.url()).href, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => document.querySelector("section.league tbody tr[data-club]"), { timeout: 20000 });
  const want = await p.evaluate(() =>
    [...document.querySelectorAll("section.league")[0]!.querySelectorAll("tbody tr[data-club]")].map(
      (r) =>
        `${r.children[0]!.textContent!.trim()} ${r.querySelector(".nbrief")!.textContent} ${r.children[4]!.textContent!.trim()}`,
    ),
  );
  return got.length === want.length && got.every((x, i) => x === want[i])
    ? []
    : [`the end of the season is not the table under Tables: ${got.find((x, i) => x !== want[i]) ?? "nothing shown"}`];
};
const down: Use = async (p) => {
  for (const y of [1, 2, 3]) {
    await p.evaluate((y) => scrollTo(0, innerHeight * y), y);
    await wait(0.5);
  }
  return [];
};

/** Twenty and twenty-four rows, every choice of columns, and no chance printed as 0% or as "1 in N". */
const tables: Use = async (p) =>
  p.evaluate(async () => {
    const bad: string[] = [],
      n = [...document.querySelectorAll(".ftab")].map((t) => t.querySelectorAll("tbody tr:not(.zone)").length).join();
    if (n !== "20,24") bad.push(`rows: ${n}`);
    for (const b of [...document.querySelectorAll<HTMLElement>(".pickbar .seg button")]) {
      if (!b.offsetParent) continue;
      b.click();
      await new Promise((r) => setTimeout(r, 80));
      if (document.documentElement.scrollWidth > document.documentElement.clientWidth)
        bad.push(`${b.textContent}: wider than the screen`);
    }
    const odd = [...document.querySelectorAll(".ftab td")]
      .map((e) => e.textContent!.trim())
      .filter((t) => /^0(\.0)?%$|1 in /.test(t));
    if (odd.length) bad.push(`a chance reads ${odd[0]}`);
    return bad;
  });
/** Forecasts, real results and all, then one club: the counts must add up. */
const list: Use = async (p) =>
  p.evaluate(async () => {
    const bad: string[] = [],
      count = () => document.querySelectorAll(".match").length,
      press = async (t: string) => {
        [...document.querySelectorAll<HTMLElement>(".pickbar .seg button")].find((b) => b.textContent === t)!.click();
        await new Promise((r) => setTimeout(r, 200));
        return count();
      };
    const v = [await press("Forecasts"), await press("Real results"), await press("All")];
    if (v[0]! + v[1]! !== v[2]! || v[2] !== 932) bad.push(`matches: ${v.join(", ")}`);
    const s = document.querySelector<HTMLSelectElement>(".follow select")!;
    s.value = "hull-city";
    s.dispatchEvent(new Event("change"));
    await new Promise((r) => setTimeout(r, 1200));
    if (count() !== 38) bad.push(`Hull City: ${count()} matches`);
    return bad;
  });
/** A club chosen at the top stays chosen on every page after it, and the page is about it where it can be. */
const followed: Use = async (p) => {
  const bad: string[] = [],
    at = () =>
      p.evaluate(() => ({
        club: document.querySelector<HTMLSelectElement>(".follow select")!.value,
        path: location.pathname + location.search,
      }));
  await p.evaluate(() => {
    const s = document.querySelector<HTMLSelectElement>(".follow select")!;
    s.value = "leeds-united";
    s.dispatchEvent(new Event("change"));
  });
  await wait(1);
  if (!(await p.evaluate(() => document.querySelector("tr.me")?.getAttribute("data-club") === "leeds-united")))
    bad.push("the club does not stand out in the table");
  for (const to of ["/fixtures", "/awards", "/", "/club", "/tables", "/season/walk"]) {
    await p.evaluate((to) => {
      const a = [...document.querySelectorAll<HTMLAnchorElement>("header.site nav a")].find(
        (x) => x.getAttribute("href")!.split("?")[0] === to,
      );
      a?.click();
    }, to);
    await wait(2.5);
    const v = await at();
    if (v.club !== "leeds-united") bad.push(`${to}: shows ${v.club || "all clubs"}`);
    if (!v.path.startsWith(to)) bad.push(`${to}: came to ${v.path}`);
    if (to === "/season/walk" && !v.path.includes("club=leeds-united"))
      bad.push(`the simulation is not about the club: ${v.path}`);
  }
  await p.evaluate(() => {
    const s = document.querySelector<HTMLSelectElement>(".follow select")!;
    s.value = "";
    s.dispatchEvent(new Event("change"));
  });
  await wait(2);
  const v = await at();
  if (v.club || v.path.includes("club=")) bad.push(`all clubs: ${v.path}`);
  return bad;
};

const pages: [string, string, Use?][] = [];
for (const g of games) {
  const league = g.competition === "Championship" ? "Ch" : "PL";
  pages.push(
    [`${league} 3D`, `/match/${g.id}`, panel],
    [`${league} 2D`, `/match/${g.id}?view=2d`, panel],
    [`${league} analysis`, `/match/${g.id}?view=report`, analysis(g.id)],
    [`${league} bodycam`, `/match/${g.id}`, bodycam],
  );
}
if (!ids) {
  for (const [league, c] of [
    ["PL", 0],
    ["Ch", 1],
  ] as const) {
    const m = walk.matches.find((x) => x.c === c)!,
      q = `?season=${N}&club=${m.h}`;
    pages.push(
      [`${league} in a season`, `/match/${m.id}${q}`, panel],
      [`${league} its analysis`, `/match/${m.id}${q}&view=report`, analysis(`${m.id} in a season`)],
      [`${league} club`, `/club/${m.h}`, players],
      [`${league} walk of a club`, `/season/walk${q}`, onOneClub(c ? "Promoted" : "Top four")],
    );
  }
  pages.push(
    ["start", "/", start],
    ["walk", `/season/walk?season=${N}`, steps],
    ["end", "/season/end", same],
    ["end of an example", `/season/end?season=${N}`, down],
    ["awards", "/awards", tabs],
    ["play-offs", "/play-offs"],
    ["tables", "/tables", tables],
    ["one club", "/tables", followed],
    ["fixtures", "/fixtures", list],
    ["old address", "/match", list],
    ["credits", "/credits", down],
  );
}

const only = process.env.ONLY;
if (only)
  pages.splice(
    0,
    pages.length,
    ...pages.filter(([n]) =>
      only.startsWith("!")
        ? !only
            .slice(1)
            .split("|")
            .some((x) => n.includes(x))
        : n.includes(only),
    ),
  );
const b = await puppeteer.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--headless=new", "--use-angle=metal", "--enable-unsafe-webgpu", "--hide-scrollbars"],
});
let wrong = 0,
  n = 0;
if (shots) mkdirSync(shots, { recursive: true });
for (const w of widths)
  for (const [name, path, use] of pages) {
    const p = await b.newPage(),
      bad: string[] = [],
      start = Date.now();
    n++;
    p.on("pageerror", (e) => bad.push(`page error: ${String(e).slice(0, 200)}`));
    p.on("console", (m) => {
      if (m.type() === "error") bad.push(`console: ${m.text().slice(0, 200)}`);
    });
    p.on("response", (r) => {
      if (r.status() >= 400 && r.url().startsWith(at)) bad.push(`${r.status()} ${r.url().slice(at.length)}`);
    });
    await p.setViewport({ width: w, height: w < 700 ? 844 : 900, isMobile: w < 700, hasTouch: w < 700 });
    await p.goto(at + path);
    // a match nobody has opened yet is staged first, which can take a while
    if (
      !(await p.waitForFunction("document.body.classList.contains('ready')", { timeout: 120000 }).then(
        () => true,
        () => false,
      ))
    )
      bad.push("never ready");
    // on the published site the browser prepares what nobody staged, with the analysis open until then
    if (await p.evaluate(() => !!document.querySelector(".wait"))) {
      if (
        !(await p
          .waitForFunction("!document.querySelector('.wait') && document.body.classList.contains('ready')", {
            timeout: 240000,
          })
          .then(
            () => true,
            () => false,
          ))
      )
        bad.push("not prepared within 4 minutes");
    }
    await wait(0.8);
    const look = async () => {
      const t = await p.evaluate(() => document.body.innerText);
      for (const [re, say] of [
        [/[^.\n]*is not available[^.\n]*/i, "says"],
        [/.{0,30}(undefined|\bNaN\b|\[object).{0,20}/, "prints"],
      ] as const) {
        const m = t.match(re)?.[0];
        if (m) bad.push(`${say} "${m.trim().slice(0, 120)}"`);
      }
      if ((await p.evaluate(() => document.documentElement.scrollWidth)) > w) bad.push("wider than the screen");
    };
    await look();
    if (use) {
      bad.push(...(await use(p).catch((e) => [String(e).slice(0, 200)])));
      await look();
    }
    if (shots)
      await p.screenshot({
        path: `${shots}/${w}-${name.replaceAll(" ", "-")}${ids ? `-${path.match(/\d{5,}/)}` : ""}.jpg`,
        type: "jpeg",
        quality: 80,
      });
    const all = [...new Set(bad)];
    if (all.length) wrong++;
    console.log(
      `${all.length ? "WRONG" : "ok   "} ${w} ${name.padEnd(18)} ${path} ${((Date.now() - start) / 1000).toFixed(0)} s${all.map((x) => `\n        ${x}`).join("")}`,
    );
    await p.close();
  }
for (const [id, h] of heads) console.log(`headings ${id}: ${h}`);
console.log(wrong ? `${wrong} of ${n} pages are wrong` : `${n} pages, nothing wrong`);
await Promise.race([b.close(), Bun.sleep(3000)]);
process.exit(wrong ? 1 : 0);
