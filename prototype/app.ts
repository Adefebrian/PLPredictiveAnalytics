/**
 * What the site answers: pages, thin slices of the forecast, and files. Nothing here opens a port: server.ts listens with it,
 * and tools/export.ts asks it the same questions in process and writes the answers down, so the published files and the
 * pages tested here cannot differ.
 *
 * Whoever switches the pointer data/forecast/published gets the next answer from the new folder; nothing is built or
 * restarted. Beside it stands the live forecast, while there is one (contracts/live.ts): every question carries
 * ?forecast=live when the reader chose it, and is answered from that folder alone.
 */
import { existsSync } from "node:fs";
import { Hono, type Context } from "hono";
import { basename, extname, join, resolve } from "node:path";
import type { MatchReport, Photo } from "../contracts/forecast.ts";
import type { LiveRecord } from "../contracts/live.ts";
import { base, DATA, here, jobOf, json, live, type Model } from "./forecast.ts";
import { calendar, matchScreen, type Drawing } from "./match-data.ts";
import { battery, createStaging, held, running, version } from "./staging.ts";
import { awardsFrom } from "./awards.ts";
import { triesOf } from "./takes.ts";
import { manOfTheMatch, ratingsOf, type Best } from "./ratings.ts";
import { FOOTER, HEADERS, isReader, META, refuse, rightsFile } from "../rights/rights.ts";
import { badge, PLAIN } from "./badge.ts";
import { AWARD, HOME as KNOWN, SECTIONS, small, titled } from "./src/lib/sections.ts";

const CACHE = join(here, ".cache");
/** Sent with every answer, here and by the published site. */
export const SAFE: Record<string, string> = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cross-origin-opener-policy": "same-origin",
  "permissions-policy":
    "accelerometer=(), camera=(), display-capture=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), midi=(), payment=(), usb=()",
  "content-security-policy":
    "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'self'",
};

export const app = new Hono<{ Variables: { M: Model } }>();
type Ask = Context<{ Variables: { M: Model } }>;
app.use("*", async (c, next) => {
  // the terms are readable by everyone; an AI reader gets those and nothing else
  const terms = rightsFile(new URL(c.req.url).pathname);
  if (terms) c.res = terms;
  else if (isReader(c.req.header("user-agent") ?? null)) c.res = refuse();
  else await next();
  for (const [k, v] of Object.entries(HEADERS)) c.header(k, v);
  for (const [k, v] of Object.entries(SAFE)) c.header(k, v);
});

const packed = new Map<string, Uint8Array<ArrayBuffer>>();
const send = (c: Context, body: Uint8Array<ArrayBuffer>, type: string, cache: string, key?: string) => {
  const gz = /gzip/.test(c.req.header("accept-encoding") ?? "") && /json|javascript|css|html|svg|octet/.test(type);
  const headers: Record<string, string> = { "content-type": type, "cache-control": cache, vary: "accept-encoding" };
  if (!gz) return c.body(body, 200, headers);
  let z = key ? packed.get(key) : undefined;
  if (!z) {
    z = Bun.gzipSync(body, { level: 8 }) as Uint8Array<ArrayBuffer>;
    if (key) packed.set(key, z);
  }
  return c.body(z, 200, { ...headers, "content-encoding": "gzip" });
};
const data = (c: Context, value: unknown) =>
  value == null
    ? c.json({ error: "not available" }, 404)
    : send(c, new TextEncoder().encode(JSON.stringify(value)), "application/json; charset=utf-8", "no-cache");

app.use("/api/*", async (c, next) => {
  const B = await base(),
    M = c.req.query("forecast") === "live" ? await live(B) : B;
  if (!M) return c.json({ error: "there is no live forecast now" }, 404);
  c.set("M", M);
  await next();
  c.header("x-forecast", M.mark());
  c.header("x-code", version());
});
/** The results the live forecast counts and the base does not, read from the two folders themselves. Newest first. */
const since = async (B: Model, L: Model) => {
  const [b, l] = await Promise.all([B.F.fixtures(), L.F.fixtures()]),
    had = new Set(b.filter((f) => f.score).map((f) => f.id));
  return l
    .filter((f) => f.score && !had.has(f.id))
    .map(({ id, home, away, score, kickoff_utc }) => ({ id, home, away, score: score!, kickoff_utc }))
    .sort((x, y) => y.kickoff_utc.localeCompare(x.kickoff_utc));
};
/** What the reader is told about the two: the state of the live one, the results since, and the day the base stops at. */
const tell = async (B: Model, L: NonNullable<Awaited<ReturnType<typeof live>>>) => ({
  ...L.state,
  since: await since(B, L),
  through: (await B.F.season()).data_through,
});
app.get("/api/live", async (c) => {
  const B = await base(),
    L = await live(B);
  return data(c, L && (await tell(B, L)));
});
app.get("/api/live/record", async (c) => {
  const B = await base(),
    L = await live(B);
  return data(c, L && { state: await tell(B, L), record: await json<LiveRecord[]>(join(L.dir, "record.json"), []) });
});
app.get("/api/season", async (c) => {
  const F = c.var.M.F,
    [season, clubs, bracket, fixtures] = await Promise.all([F.season(), F.clubs(), F.bracket(), F.fixtures()]);
  return data(c, { season, clubs, bracket, weeks: calendar(fixtures) });
});
app.get("/api/fixtures", async (c) => {
  const F = c.var.M.F,
    [fixtures, timelines] = await Promise.all([F.fixtures(), F.timelines()]);
  const sampled = new Set(timelines.map((t) => t.fixture_id));
  // the matches still to play, or with ?all every match of the season; a played one carries its real score instead of a chance
  return data(
    c,
    fixtures
      .filter((f) => f.status === "scheduled" || c.req.query("all") != null)
      .map((f) => ({
        ...(f.score ? { score: [f.score.home, f.score.away] } : {}),
        id: f.id,
        competition: f.competition,
        matchweek: f.matchweek,
        kickoff_utc: f.kickoff_utc,
        home: f.home,
        away: f.away,
        p: f.forecast ? [f.forecast.home, f.forecast.draw, f.forecast.away] : null,
        likeliest: f.forecast?.likeliest ?? null,
        sampled: sampled.has(f.id),
      })),
  );
});
app.get("/api/walk/:n", async (c) => data(c, await c.var.M.season(Math.max(0, Number(c.req.param("n")) || 0))));
const { stage, progress, stored } = createStaging(CACHE);
/** Work nobody waits for: not while storing is on hold, and not on a battery that is nearly empty. */
const spare = async () => !held(CACHE) && ((await battery()) ?? 100) > 25;
/** The same, with how the players get where they have to be. */
async function drawing(
  M: Model,
  id: string,
  sample: number,
  inSeason: number | null,
  ahead = false,
  /** Only what is stored: the reader's browser works out the rest. */ only = false,
): Promise<Drawing | null> {
  const at = inSeason == null ? null : await M.source(id, inSeason);
  if (at) {
    const d = await drawing(M, id, at.sample, null, ahead, only);
    return d && { ...d, season: at.season };
  }
  const had = inSeason == null ? await M.kept(id, sample) : null;
  if (had) return had.drawing;
  if (ahead && !(await spare())) return null;
  const P = await M.played(id, sample, inSeason);
  if (!P) return null;
  const { f: _f, R: _R, ...rest } = P;
  return { ...rest, patience: (await (only ? stored(jobOf(P)) : stage(jobOf(P), ahead)))?.patience ?? null, sample };
}
/** The man of the match in finished matches of one season, from place a up to place b in its list. */
const bests = new WeakMap<MatchReport[], Map<string, (Best & { photo: Photo | null }) | null>>();
app.get("/api/best/:n/:a/:b", async (c) => {
  const { F, season, played } = c.var.M,
    [W, reports, maps, scale, photos] = await Promise.all([
      season(Math.max(0, Number(c.req.param("n")) || 0)),
      F.reports(),
      F.maps(),
      F.scale(),
      F.photos(),
    ]);
  if (!W) return data(c, null);
  const known = bests.get(reports) ?? new Map<string, (Best & { photo: Photo | null }) | null>();
  bests.set(reports, known);
  const a = Math.max(0, Number(c.req.param("a")) || 0),
    b = Math.min(W.matches.length, a + 60, Math.max(a, Number(c.req.param("b")) || 0)),
    out: unknown[] = [];
  for (let i = a; i < b; i++) {
    const { id, d } = W.matches[i]!,
      key = `${W.season}:${id}:${d ?? ""}`;
    if (!known.has(key)) {
      const P = await played(id, 0, W.season),
        m = P && manOfTheMatch(P.f, P.R, P.tl, { maps, scale });
      known.set(
        key,
        m
          ? {
              ...m,
              photo: photos.find((p) => p.player === m.player && p.club === P!.f[m.side ? "away" : "home"]) ?? null,
            }
          : null,
      );
      await Bun.sleep(0);
    }
    out.push(known.get(key));
  }
  return data(c, out);
});
app.get("/api/night/:id", async (c) => {
  const id = c.req.param("id"),
    F = c.var.M.F;
  const [
    fixtures,
    reports,
    season,
    clubs,
    squads,
    heatmaps,
    photos,
    kits,
    looks,
    physique,
    maps,
    scale,
    placement,
    shotsOf,
    availability,
    takeons,
  ] = await Promise.all([
    F.fixtures(),
    F.reports(),
    F.season(),
    F.clubs(),
    F.squads(),
    F.heatmaps(),
    F.photos(),
    F.kits(),
    F.looks(),
    F.physique(),
    F.maps(),
    F.scale(),
    F.placement(),
    F.shotsOf(),
    F.availability(),
    F.takeons(),
  ]);
  const fixture = fixtures.find((f) => f.id === id),
    report = reports.find((r) => r.fixture_id === id);
  if (!fixture) return data(c, null);
  return data(c, {
    ready: ((await c.var.M.ready()).get(id) ?? []).map((r) => r.sample),
    fixture: {
      id,
      home: fixture.home,
      away: fixture.away,
      kickoff_utc: fixture.kickoff_utc,
      score: fixture.score ?? null,
    },
    screen:
      fixture.forecast && report
        ? matchScreen(fixture, report, {
            season,
            clubs,
            squads,
            heatmaps,
            photos,
            kits,
            looks,
            physique,
            maps,
            scale,
            fixtures,
            placement,
            shotsOf,
            availability,
            takeons,
          })
        : null,
  });
});
/** Which drawing a page asks for: the fixture, which drawing of it, and the season it belongs to when it belongs to one. */
const wanted = (c: Ask) => {
  const q = c.req.query("season");
  return [
    c.req.param("id")!,
    Math.min(999, Math.max(0, Number(c.req.param("sample")) || 0)),
    q == null ? null : Math.max(0, Number(q) || 0),
  ] as const;
};
app.get("/api/night/:id/:sample/progress", async (c) => {
  const M = c.var.M,
    [id, n, inSeason] = wanted(c),
    at = inSeason == null ? null : await M.source(id, inSeason),
    sample = at ? at.sample : n;
  if ((at || inSeason == null) && (await M.kept(id, sample))) return data(c, null);
  const P = await M.played(id, sample, at ? null : inSeason),
    job = P && jobOf(P);
  if (job && c.req.query("prepare") != null && (await spare())) void stage(job, true);
  return data(c, job && progress(job));
});
app.get("/api/night/:id/:sample", async (c) => {
  const M = c.var.M,
    [id, sample, inSeason] = wanted(c),
    d = await drawing(M, id, sample, inSeason, false, c.req.query("stored") != null);
  if (c.req.query("alone") != null) return data(c, d); // a check that opens many matches wants nothing but these
  if (d && !d.season)
    void drawing(M, id, sample + 1, null, true); // whoever asks for one often asks for another
  else if (d) {
    const W = await M.season(inSeason!),
      who = c.req.query("club"),
      next = W?.matches
        .slice(W.matches.findIndex((m) => m.id === id) + 1)
        .find((m) => !who || m.h === who || m.a === who);
    if (next) void drawing(M, next.id, 0, inSeason, true);
  } // and who walks through a season goes on to the next
  return data(c, d);
});
app.get("/api/club/:slug", async (c) => {
  const slug = c.req.param("slug"),
    F = c.var.M.F;
  const [season, fixtures, players, squads, photos, timelines] = await Promise.all([
    F.season(),
    F.fixtures(),
    F.players(),
    F.squads(),
    F.photos(),
    F.timelines(),
  ]);
  const club = season.clubs.find((x) => x.slug === slug);
  if (!club) return data(c, null);
  const sampled = new Set(timelines.map((t) => t.fixture_id));
  const [reports, prizes, takeons] = await Promise.all([F.reports(), F.awards(), F.takeons()]),
    rated = ratingsOf(reports, fixtures),
    best = prizes?.find((a) => a.id === "player-of-the-season")?.candidates;
  const coming = fixtures
      .filter(
        (f) =>
          f.status === "scheduled" &&
          f.forecast &&
          (f.home === slug || f.away === slug) &&
          /* the base keeps a match as it was published, so one may be over by now */ Date.parse(f.kickoff_utc) +
            2 * 3600e3 >
            Date.now(),
      )
      .sort((a, b) => a.kickoff_utc.localeCompare(b.kickoff_utc))[0],
    side = coming?.home === slug ? "home" : "away",
    men = coming && reports.find((r) => r.fixture_id === coming.id)?.[side].players;
  return data(c, {
    /** What each man is expected to do in the club's next match that is not over yet. */
    next:
      coming && men
        ? {
            id: coming.id,
            against: side === "home" ? coming.away : coming.home,
            side,
            kickoff_utc: coming.kickoff_utc,
            men: men.map((p) => ({ ...p, tries: triesOf(takeons.matches[coming.id]?.[side][p.player], p) })),
          }
        : null,
    club,
    squad: squads.find((s) => s.club === slug) ?? null,
    players: players
      .filter((p) => p.club === slug)
      .map((p) => ({
        ...p,
        rated: rated.get(`${slug}|${p.player}`) ?? null,
        best: best?.find((x) => x.name === p.player && x.club === slug)?.p ?? null,
      })),
    photos: photos.filter((p) => p.club === slug),
    fixtures: fixtures
      .filter((f) => f.home === slug || f.away === slug)
      .map((f) => ({
        id: f.id,
        matchweek: f.matchweek,
        kickoff_utc: f.kickoff_utc,
        home: f.home,
        away: f.away,
        status: f.status,
        score: f.score,
        p: f.forecast ? [f.forecast.home, f.forecast.draw, f.forecast.away] : null,
        leverage: f.forecast?.leverage?.filter((l) => l.club === slug) ?? null,
        sampled: sampled.has(f.id),
      })),
  });
});
app.get("/api/awards", async (c) => {
  const F = c.var.M.F,
    [own, players, season, reports, fixtures] = await Promise.all([
      F.awards(),
      F.players(),
      F.season(),
      F.reports(),
      F.fixtures(),
    ]),
    top = new Set(season.clubs.filter((x) => x.competition === "Premier League").map((x) => x.slug));
  return data(c, {
    ...awardsFrom(own, players, season.simulations),
    ratings: Object.fromEntries([...ratingsOf(reports, fixtures)].filter(([k]) => top.has(k.split("|")[0]!))),
  });
});
app.get("/api/credits", async (c) => data(c, await c.var.M.F.credits()));
app.get("/api/photos", async (c) => data(c, await c.var.M.F.photos()));

/* ---------- files ---------- */
const TYPES: Record<string, string> = {
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".woff2": "font/woff2",
  ".glb": "application/octet-stream",
  ".bin": "application/octet-stream",
  ".hdr": "application/octet-stream",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};
const file = async (c: Context, dir: string, name: string, cache: string) => {
  const path = resolve(dir, name);
  if (!path.startsWith(dir + "/")) return c.notFound();
  const f = Bun.file(path);
  if (!(await f.exists())) return c.notFound();
  return send(
    c,
    new Uint8Array(await f.arrayBuffer()),
    TYPES[extname(path)] ?? "application/octet-stream",
    cache,
    `${path}:${f.lastModified}`,
  );
};
app.get("/crests/:f", async (c) => {
  const name = basename(c.req.param("f"));
  if (!PLAIN) return file(c, join(DATA, "crests"), name, "public, max-age=86400");
  const F = (await base()).F,
    [clubs, kits] = await Promise.all([F.clubs(), F.kits()]),
    one = clubs.find((x) => x.crest === name);
  if (!one) return c.notFound();
  return send(
    c,
    new TextEncoder().encode(
      badge(
        one.code,
        (kits as Record<string, { home: { shirt: string; second?: string; pattern?: string } }>)[one.slug]?.home,
      ),
    ),
    TYPES[".svg"]!,
    "public, max-age=86400",
  );
});
/** The one logo a source asks for: StatsBomb's, wherever analysis made from its data is shown. The file belongs to the owner; while it is not there the credit stands in words. */
const LOGO = ["statsbomb.svg", "statsbomb.png"],
  logo = () => LOGO.find((f) => existsSync(join(DATA, "credits", f)));
app.get("/marks/:f", (c) =>
  LOGO.includes(c.req.param("f"))
    ? file(c, join(DATA, "credits"), c.req.param("f"), "public, max-age=86400")
    : c.notFound(),
);
/** Every photo as a small JPEG: the copy made with the match pages, the one tools/small-photos.ts made here, or the photo as it was fetched while there is neither. */
app.get("/photos/small/:f", async (c) => {
  const name = basename(c.req.param("f"));
  for (const d of [join(DATA, "photos/small"), join(CACHE, "photos")])
    if (await Bun.file(join(d, name)).exists()) return file(c, d, name, "public, max-age=86400");
  const own = (await (await base()).F.photos()).find((p) => p.file && small(p.file) === name);
  return own ? file(c, join(DATA, "photos"), basename(own.file!), "public, max-age=86400") : c.notFound();
});
const ASSETS = resolve(here, "../assets");
app.get("/figures/:f", (c) => file(c, join(ASSETS, "footballer"), basename(c.req.param("f")), "public, max-age=86400"));
app.get("/figures/crowd/:f", (c) =>
  file(c, join(ASSETS, "footballer/crowd"), basename(c.req.param("f")), "public, max-age=86400"),
);
app.get("/turf/:f", (c) => file(c, join(ASSETS, "pitch"), basename(c.req.param("f")), "public, max-age=86400"));
app.get("/photos/:f", (c) => file(c, join(DATA, "photos"), basename(c.req.param("f")), "public, max-age=86400"));

/** For the blink in which a build moves the new pages in, or when one was cut off just there, the pages before them. */
const dist = () => (existsSync(join(here, "dist")) ? join(here, "dist") : join(here, "dist.last"));
const shell = await Bun.file(join(here, "src/index.html")).text();
/** The address the site is known by, whoever serves it: the one search engines and link previews are told. */
export const HOME = process.env.SITE ?? KNOWN;
const quoted = (v: string) => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
type Page = { title: string; about: string; still: string; path: string; night: boolean };
/** What stands at an address, or null when nothing does. */
async function pageAt(path: string): Promise<Page | null> {
  const parts = path.split("/").filter(Boolean),
    [a = "", b] = parts,
    F = (await base()).F,
    of = (key: string, more: Partial<Page> = {}): Page => ({
      ...SECTIONS[key]!,
      path: key ? `/${key}` : "/",
      night: false,
      ...more,
    });
  if (a === "record" && !(await live(await base()))) return null;
  if (a === "season") return b && parts.length === 2 && SECTIONS[`${a}/${b}`] ? of(`${a}/${b}`) : null;
  if (!SECTIONS[a] || parts.length > 2) return null;
  if (!b) return of(a);
  if (a === "match") return of(a, { path, night: true });
  if (a === "club") {
    const c = (await F.clubs()).find((x) => x.slug === b);
    return c
      ? of(a, {
          path: `/club/${b}`,
          title: c.name,
          about: `${c.name} in 2026/27: expected points, the chance of every place, the next match, the players and all the matches left.`,
        })
      : null;
  }
  if (a === "awards") {
    const name = AWARD[b as keyof typeof AWARD];
    return name
      ? of(a, {
          path: `/awards/${b}`,
          title: name,
          about: `${name}, Premier League 2026/27: who is likely to win it, with every chance and what it rests on.`,
        })
      : null;
  }
  return null;
}
const html = async (p: Page, body: string | null) => {
  const B = await base(),
    there = await live(B),
    title = quoted(titled(p.title)),
    about = quoted(p.about.replace("{n}", (await B.F.season()).simulations.toLocaleString("en-GB")));
  // the still of the start page shows crests and chances as sizes, so with another forecast or without crests the empty ground stands there instead (tools/posters.ts takes a new one)
  const opening =
      !PLAIN &&
      (await Bun.file(join(dist(), "posters/forecast.txt"))
        .text()
        .catch(() => "")) === B.mark()
        ? "season"
        : "ground",
    still = p.still === "season" ? opening : p.still,
    card = `${HOME}/posters/og-${still || opening}.jpg`,
    own = HOME + (p.path === "/" ? "/" : p.path),
    mark = logo();
  const meta = (k: string, v: string, by = "name") => `<meta ${by}="${k}" content="${v}">`,
    head = [
      `<title>${title}</title>`,
      meta("description", about),
      body == null ? `<link rel="canonical" href="${own}">` : "",
      ...(body == null
        ? [
            ["og:type", "website"],
            ["og:site_name", "Season forecast"],
            ["og:title", title],
            ["og:description", about],
            ["og:url", own],
            ["og:image", card],
            ["og:image:width", "1200"],
            ["og:image:height", "630"],
            ["og:locale", "en_GB"],
          ].map(([k, v]) => meta(k!, v!, "property"))
        : []),
      body == null ? meta("twitter:card", "summary_large_image") : "",
      META,
      meta("season-still", opening),
      there ? meta("live-forecast", basename(B.dir)) : "",
      PLAIN ? meta("crests", "plain") : "",
      mark ? meta("statsbomb", `/marks/${mark}`) : "",
    ]
      .filter(Boolean)
      .join("\n");
  return shell
    .replace("{{head}}", () => head)
    .replace("{{app}}", p.night ? "not all" : "all")
    .replace(
      "{{match}}",
      `\n<link id="css-match" rel="stylesheet" href="/match.css" media="${p.night ? "all" : "not all"}">`,
    )
    .replace(
      "{{poster}}",
      still
        ? `<picture data-jal-layer><source media="(max-width: 760px)" srcset="/posters/${still}-375.webp"><img class="poster" src="/posters/${still}-1440.webp" alt="" width="1440" height="900" fetchpriority="high"></picture>`
        : "",
    )
    .replace("{{body}}", () => body ?? `<noscript><p>This forecast needs JavaScript.</p></noscript>`)
    .replace("{{script}}", body == null ? `<script type="module" src="/main.js"></script>` : "")
    .replace("<body ", body == null ? "<body " : `<body class="ready" `);
};
/** An address that leads nowhere gets the site's own page, without a script, so it can never be blank. */
const nowhere = () =>
  html(
    { title: "No such page", about: "There is nothing at this address.", still: "ground", path: "/404", night: false },
    `<header class="site"><a class="brand" href="/">Season forecast</a><nav aria-label="Sections">${[
      ["/", "Home"],
      ["/tables", "Tables"],
      ["/fixtures", "Fixtures"],
      ["/club", "Clubs"],
      ["/awards", "Awards"],
    ]
      .map(([u, l]) => `<a href="${u}">${l}</a>`)
      .join(
        "",
      )}</nav></header><main><section class="page nowhere"><div class="wrap"><h1>There is nothing at this address</h1><p class="lede">The page may have moved, or there is a typing mistake in the address.</p><p><a class="btn" href="/">Go to the forecast</a></p></div></section></main><footer class="foot">${FOOTER} <a href="/credits">All sources and credits</a></footer>`,
  );
app.get("/season", (c) => c.redirect("/season/walk", 301));
app.get("*", async (c) => {
  let path: string;
  try {
    path = decodeURIComponent(new URL(c.req.url).pathname);
  } catch {
    path = "/404";
  }
  if (extname(path)) {
    const r = await file(
      c,
      dist(),
      path.slice(1),
      /-[a-z0-9]{8}\.js$|fonts/.test(path) ? "public, max-age=31536000, immutable" : "no-cache",
    );
    if (r.status !== 404) return r;
  }
  const p = extname(path) ? null : await pageAt(path.replace(/(.)\/+$/, "$1")),
    out = send(
      c,
      new TextEncoder().encode(p ? await html(p, null) : await nowhere()),
      "text/html; charset=utf-8",
      "no-cache",
    );
  return p ? out : new Response(out.body, { status: 404, headers: out.headers });
});

/** Whenever another forecast is published, or a build brings new staging code, the next round, which people open first, is staged before anyone asks. */
let ready = "";
export const prepare = async () => {
  const M = await base().catch((e) => {
    console.warn(String(e));
    return null;
  });
  const of = M && `${M.dir} ${version()}`;
  if (!M || !of || of === ready || held(CACHE)) return;
  ready = of;
  await M.season(0);
  await Promise.all([M.F.reports(), M.F.awards(), M.F.heatmaps()]);
  const next = (await M.F.fixtures())
    .filter((f) => f.status === "scheduled")
    .sort((a, b) => a.kickoff_utc.localeCompare(b.kickoff_utc))
    .slice(0, 24);
  /* not beside a run of stage.ts, which takes the same matches, and not on a battery that is nearly empty: they are then staged when somebody opens them */
  for (const f of next) {
    while (running(CACHE)) await Bun.sleep(5000);
    if (held(CACHE)) {
      ready = "";
      return;
    }
    if (of !== ready || ((await battery()) ?? 100) <= 25) return;
    await drawing(M, f.id, 0, null, true);
  }
};
