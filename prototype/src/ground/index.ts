/** One ground at night, one camera, a few places to stand. */
import { loadSeason, type Season } from "../lib/data.ts";
import { go, h } from "../lib/dom.ts";
import { createWorld, type World } from "./world.ts";
import { seasonView } from "./view-season.ts";
import { href, read, type Choice } from "../season/run.ts";
import { club, inLeague } from "../lib/data.ts";
import { tooltips } from "../../../docs/design/night/analysis.ts";
import { FOOTER } from "../../../rights/rights.ts";
import { drawn } from "../ui/parts.ts";
import { which } from "../lib/live.ts";
import { tips } from "../lib/tips.ts";
import { doze } from "../gpu/stage.ts";
import { entitle, SECTIONS } from "../lib/sections.ts";
import { broken } from "../lib/broken.ts";

export type View = { enter: (path: string[]) => Promise<void> | void; leave: () => void };
export type Shared = {
  app: HTMLElement;
  stage: HTMLElement;
  season: Season;
  world: World | null;
  /** False once this device has failed to draw in 3D. */ gpu: () => boolean;
  /** Frees the season's ground, when the match has its own up. */ drop: () => void;
  /** The season opening plays once per visit. */ opened?: boolean;
  /** How fast matches and days play: 1, 2 or 3 times. */ rate?: number;
  /** Where the simulated season was left, so the menu leads back to it. */ trail?: Choice;
  /** The club the reader follows, on every page. Chosen at the top, or by opening its page. */ club: string | null;
  /** Follows another club, or all of them with null, without leaving the page. */ follow: (
    slug: string | null,
  ) => void;
  /** The match screen brings its own stylesheet; only one of the two applies at a time. */ dress: (
    as: "app" | "match",
  ) => void;
};
/** Sections that stand on the season's ground. Matches build their own; the lists need none. */
const GROUND = new Set(["season", "walk", "play-offs", "club", "awards"]),
  STILL: Record<string, string> = { match: "match" };
const LINKS = [
  ["/", "Home"],
  ["/tables", "Tables"],
  ["/fixtures", "Fixtures"],
  ["/club", "Clubs"],
  ["/awards", "Awards"],
  ["/season/walk", "Simulation"],
] as const;
/** Pages that live inside one of those: the menu marks the page they belong to. */
const INSIDE: Record<string, (typeof LINKS)[number][0]> = {
  season: "/",
  walk: "/season/walk",
  match: "/fixtures",
  "play-offs": "/tables",
};

export async function start(app: HTMLElement, stage: HTMLElement) {
  const own = h("select", {
      "aria-label": "Follow one club on every page",
      onchange: () => turnTo(own.value || null),
    }) as HTMLSelectElement,
    pick = h("label", { class: "follow" }, own);
  const main = h("main", { tabindex: -1 }),
    top = h(
      "header",
      { class: "site" },
      h("a", { class: "brand", href: "/" }, "Season forecast"),
      pick,
      h(
        "nav",
        { "aria-label": "Sections" },
        LINKS.map(([href, label]) => h("a", { href }, label)),
      ),
    );
  tooltips();
  tips();
  app.append(
    top,
    main,
    h(
      "footer",
      { class: "foot" },
      drawn(FOOTER),
      h("span", null, "Squads and line-ups"),
      h("a", { href: "https://en.wikipedia.org", target: "_blank", rel: "noreferrer" }, "Wikipedia contributors"),
      h(
        "a",
        { href: "https://creativecommons.org/licenses/by-sa/4.0/", target: "_blank", rel: "noreferrer" },
        "CC BY-SA 4.0",
      ),
      h("a", { href: "/credits" }, "All sources and credits"),
    ),
  );
  const sheets = {
    app: document.getElementById("css-app") as HTMLLinkElement,
    match: document.getElementById("css-match") as HTMLLinkElement | null,
  };
  const KEEP = "club",
    kept = () => {
      try {
        return sessionStorage.getItem(KEEP);
      } catch {
        return null;
      }
    },
    keep = (slug: string | null) => {
      shared.club = slug;
      own.value = slug ?? "";
      try {
        if (slug) sessionStorage.setItem(KEEP, slug);
        else sessionStorage.removeItem(KEEP);
      } catch {
        /* it then holds for this page only */
      }
    };
  /** Another club, chosen at the top: a page that can be about one club turns to it, every other page opens the club's own. */
  const turnTo = (slug: string | null) => {
    /* /match without a match is the old address of the list */ const at = location.pathname.replace(
        /^\/match\/?$/,
        "/fixtures",
      ),
      open = at.split("/")[1];
    keep(slug);
    if (at.startsWith("/season/")) go(href({ ...read(), at: shared.trail?.at ?? 0, club: slug }));
    else if (open === "tables" || open === "fixtures")
      go(
        open === "tables"
          ? at + location.search
          : at + location.search.replace(/([?&])club=[^&]*&?/, "$1").replace(/[?&]$/, ""),
        true,
      );
    else if (slug) go(`/club/${slug}`);
    else if (open === "club") go("/club");
    else steer(at);
  };
  const asking = loadSeason(),
    [season, choice] = await Promise.all([asking, which(asking).catch(() => null)]);
  if (choice) {
    top.append(choice);
    app.querySelector("footer.foot")?.append(h("a", { href: "/record" }, "Track record"));
  }
  const views: Record<string, View> = {};
  let able = true;
  const shared: Shared = {
    app: main,
    stage,
    season,
    world: null,
    club: kept(),
    follow: (slug) => {
      keep(slug);
      steer(location.pathname);
    },
    gpu: () => able && new URLSearchParams(location.search).get("scene-tier") !== "static",
    dress: (as) => {
      sheets.app.media = as === "app" ? "all" : "not all";
      if (sheets.match) sheets.match.media = as === "match" ? "all" : "not all";
    },
    drop: () => {
      const w = shared.world;
      if (!w) return;
      for (const k of Object.keys(views)) if (GROUND.has(k)) delete views[k];
      shared.world = null;
      document.body.classList.remove("live");
      w.destroy();
    },
  };
  let making: Promise<World | null> | null = null;
  const ground = async () => {
    if (shared.world || !shared.gpu()) return;
    making ??= createWorld(stage, lost).catch((e) => {
      console.warn("3D is off:", e);
      return null;
    });
    const w = await making;
    making = null;
    shared.world = w;
    if (!w) able = false;
    document.body.classList.toggle("live", !!w);
  };
  const lost = (why: string) => {
    if (!shared.world) return;
    console.warn("Showing the still image:", why);
    able = false;
    const here = GROUND.has(currentKey);
    if (here) {
      try {
        current?.leave();
      } catch {
        /* the device is gone, the page is not */
      }
    }
    shared.world = null;
    document.body.classList.remove("live");
    for (const k of Object.keys(views)) if (GROUND.has(k)) delete views[k];
    if (here) {
      current = null;
      main.replaceChildren();
      void route().catch(broken);
    }
  };
  let current: View | null = null,
    currentKey = "",
    turn = 0;
  const make: Record<string, () => Promise<View>> = {
    season: async () => seasonView(shared),
    walk: async () => (await import("./view-walk.ts")).walkView(shared),
    tables: async () => (await import("./view-tables.ts")).tablesView(shared),
    fixtures: async () => (await import("./view-fixtures.ts")).fixturesView(shared),
    match: async () => (await import("./view-match.ts")).matchView(shared),
    "play-offs": async () => (await import("./view-bracket.ts")).bracketView(shared),
    club: async () => (await import("./view-club.ts")).clubView(shared),
    awards: async () => (await import("./view-awards.ts")).awardsView(shared),
    credits: async () => (await import("../credits.ts")).creditsView(shared),
    record: async () => (await import("../record.ts")).recordView(shared),
  };
  /** The still image behind the page follows the section, so the wrong one never shows while 3D starts. */
  const still = (key: string) => {
    const n =
        key === "season"
          ? document.querySelector<HTMLMetaElement>('meta[name="season-still"]')?.content || "ground"
          : (STILL[key] ?? "ground"),
      img = stage.querySelector<HTMLImageElement>(".poster"),
      src = stage.querySelector("source");
    if (img) img.src = `/posters/${n}-1440.webp`;
    if (src) src.srcset = `/posters/${n}-375.webp`;
  };
  /** The club at the top is the one the page is about: the address says it, and where it does not, the last choice stands. */
  own.append(
    h("option", { value: "" }, "All clubs"),
    ...(["Premier League", "Championship"] as const).map((l) =>
      h(
        "optgroup",
        { label: l },
        inLeague(season, l)
          .map((q) => h("option", { value: q.slug }, club(q.slug).short_name))
          .sort((x, y) => x.textContent!.localeCompare(y.textContent!)),
      ),
    ),
  );
  const known = (slug: string | null | undefined) => (slug && season.clubs.some((q) => q.slug === slug) ? slug : null);
  const steer = (path: string) => {
    const parts = path.split("/").filter(Boolean),
      q = new URLSearchParams(location.search),
      walking = parts[0] === "season" && !!parts[1];
    keep(
      known(
        walking
          ? read().club
          : parts[0] === "club" && parts[1]
            ? parts[1]
            : parts[0] === "fixtures" && q.has("club")
              ? q.get("club")
              : shared.club,
      ),
    );
    const c = walking ? read() : (shared.trail ?? read());
    top
      .querySelector("nav a:last-child")!
      .setAttribute("href", href({ ...c, mode: "walk", at: shared.trail?.at ?? c.at, club: shared.club }));
  };
  async function route() {
    const parts = location.pathname.split("/").filter(Boolean),
      key =
        parts[0] === "season" && (parts[1] === "walk" || parts[1] === "end")
          ? "walk"
          : /* the list of matches lived at /match before */ parts[0] === "match" && !parts[1]
            ? "fixtures"
            : parts[0] && make[parts[0]]
              ? parts[0]
              : "season",
      mine = ++turn;
    steer(location.pathname);
    top.querySelectorAll("nav a").forEach((a, i) => {
      if (LINKS[i]![0] === (INSIDE[key] ?? `/${key}`)) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
      a.classList.toggle("within", !i && key === "walk");
    });
    // the old section stays up until the new one has something to stand on
    if (GROUND.has(key)) await ground();
    if (mine !== turn) return;
    const next = (views[key] ??= await make[key]!());
    if (mine !== turn) return;
    if (current && currentKey !== key) {
      current.leave();
      main.replaceChildren();
      still(key);
    }
    /* a club, a match or an award puts its own name there */ const own =
      key === "walk" ? `season/${read().mode}` : key === "season" ? "" : key;
    entitle(SECTIONS[own]!.title, `/${own}`);
    if (currentKey) {
      scrollTo(0, 0);
      main.focus({ preventScroll: true });
    }
    current = next;
    currentKey = key;
    await next.enter(parts.slice(1));
  }
  addEventListener("popstate", () => void route().catch(broken));
  await route();
  doze();
}
