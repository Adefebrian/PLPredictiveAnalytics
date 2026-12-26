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
  app: HTMLElement; stage: HTMLElement; season: Season; world: World | null;
  /** False once this device has failed to draw in 3D. */ gpu: () => boolean;
  /** Frees the season's ground, when the match has its own up. */ drop: () => void;
  /** The season opening plays once per visit. */ opened?: boolean;
  /** How fast matches and days play: 1, 2 or 3 times. */ rate?: number;
  /** Where the walk through the season was left, so the header leads back to it. */ trail?: Choice;
  /** The match screen brings its own stylesheet; only one of the two applies at a time. */ dress: (as: "app" | "match") => void;
};
/** Sections that stand on the season's ground. Matches build their own; the lists need none. */
const GROUND = new Set(["season", "walk", "play-offs", "club", "awards"]), STILL: Record<string, string> = { match: "match" };
const LINKS = [["/", "Season"], ["/tables", "Tables"], ["/fixtures", "Fixtures"], ["/club", "Clubs"], ["/awards", "Awards"]] as const;
/** Pages that live inside one of those: the menu marks the page they belong to. */
const INSIDE: Record<string, (typeof LINKS)[number][0]> = { season: "/", walk: "/", match: "/fixtures", "play-offs": "/tables" };

export async function start(app: HTMLElement, stage: HTMLElement) {
  const ways = [h("a", { href: "/season/walk" }, "Match by match"), h("a", { href: "/season/end" }, "Straight to the end")], own = h("select", { "aria-label": "Follow one club", onchange: () => follow(own.value || null) }) as HTMLSelectElement, mode = h("div", { class: "mode" }, h("div", { class: "seg", role: "group", "aria-label": "How to go through the season" }, ways), own);
  const main = h("main", { tabindex: -1 }), top = h("header", { class: "site" }, h("a", { class: "brand", href: "/" }, "Season forecast"), mode, h("nav", { "aria-label": "Sections" }, LINKS.map(([href, label]) => h("a", { href }, label))));
  tooltips(); tips(); app.append(top, main, h("footer", { class: "foot" }, drawn(FOOTER), h("span", null, "Squads and line-ups"), h("a", { href: "https://en.wikipedia.org", target: "_blank", rel: "noreferrer" }, "Wikipedia contributors"), h("a", { href: "https://creativecommons.org/licenses/by-sa/4.0/", target: "_blank", rel: "noreferrer" }, "CC BY-SA 4.0"), h("a", { href: "/credits" }, "All sources and credits")));
  const sheets = { app: document.getElementById("css-app") as HTMLLinkElement, match: document.getElementById("css-match") as HTMLLinkElement | null };
  const follow = (slug: string | null) => { const c = shared.trail ?? read(); const now = location.pathname.startsWith("/season/") ? { ...read(), at: shared.trail?.at ?? 0 } : { ...c, mode: "walk" as const }; go(href({ ...now, club: slug })); };
  const asking = loadSeason(), [season, choice] = await Promise.all([asking, which(asking).catch(() => null)]); if (choice) { top.append(choice); app.querySelector("footer.foot")?.append(h("a", { href: "/record" }, "Track record")); }
  const views: Record<string, View> = {}; let able = true;
  const shared: Shared = {
    app: main, stage, season, world: null, gpu: () => able && new URLSearchParams(location.search).get("scene-tier") !== "static", dress: (as) => { sheets.app.media = as === "app" ? "all" : "not all"; if (sheets.match) sheets.match.media = as === "match" ? "all" : "not all"; },
    drop: () => { const w = shared.world; if (!w) return; for (const k of Object.keys(views)) if (GROUND.has(k)) delete views[k]; shared.world = null; document.body.classList.remove("live"); w.destroy(); },
  };
  let making: Promise<World | null> | null = null;
  const ground = async () => {
    if (shared.world || !shared.gpu()) return; making ??= createWorld(stage, lost).catch((e) => { console.warn("3D is off:", e); return null; });
    const w = await making; making = null; shared.world = w; if (!w) able = false; document.body.classList.toggle("live", !!w);
  };
  const lost = (why: string) => {
    if (!shared.world) return; console.warn("Showing the still image:", why); able = false; const here = GROUND.has(currentKey); if (here) { try { current?.leave(); } catch { /* the device is gone, the page is not */ } }
    shared.world = null; document.body.classList.remove("live"); for (const k of Object.keys(views)) if (GROUND.has(k)) delete views[k]; if (here) { current = null; main.replaceChildren(); void route().catch(broken); }
  };
  let current: View | null = null, currentKey = "", turn = 0;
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
  const still = (key: string) => { const n = key === "season" ? document.querySelector<HTMLMetaElement>('meta[name="season-still"]')?.content || "ground" : STILL[key] ?? "ground", img = stage.querySelector<HTMLImageElement>(".poster"), src = stage.querySelector("source"); if (img) img.src = `/posters/${n}-1440.webp`; if (src) src.srcset = `/posters/${n}-375.webp`; };
  /** The header always knows the way that was chosen, and what the other one would be. */
  const steer = (walking: boolean) => { const c = walking ? read() : shared.trail ?? read(); if (!own.childElementCount) own.append(h("option", { value: "" }, "All clubs"), ...(["Premier League", "Championship"] as const).map((l) => h("optgroup", { label: l }, inLeague(season, l).map((q) => h("option", { value: q.slug }, club(q.slug).short_name))))); own.value = c.club ?? ""; ways.forEach((a, i) => { const m = i ? "end" as const : "walk" as const; a.setAttribute("href", href({ ...c, mode: m, at: shared.trail?.at ?? c.at })); if (walking && c.mode === m) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); }); };
  async function route() {
    const parts = location.pathname.split("/").filter(Boolean), key = parts[0] === "season" && (parts[1] === "walk" || parts[1] === "end") ? "walk" : /* the list of matches lived at /match before */ parts[0] === "match" && !parts[1] ? "fixtures" : parts[0] && make[parts[0]] ? parts[0] : "season", mine = ++turn; steer(key === "walk");
    top.querySelectorAll("nav a").forEach((a, i) => { if (LINKS[i]![0] === (INSIDE[key] ?? `/${key}`)) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
    // the old section stays up until the new one has something to stand on
    if (GROUND.has(key)) await ground(); if (mine !== turn) return;
    const next = (views[key] ??= await make[key]!()); if (mine !== turn) return;
    if (current && currentKey !== key) { current.leave(); main.replaceChildren(); still(key); }
    /* a club, a match or an award puts its own name there */ const own = key === "walk" ? `season/${read().mode}` : key === "season" ? "" : key; entitle(SECTIONS[own]!.title, `/${own}`); if (currentKey) { scrollTo(0, 0); main.focus({ preventScroll: true }); } current = next; currentKey = key; await next.enter(parts.slice(1));
  }
  addEventListener("popstate", () => void route().catch(broken)); await route(); doze();
}
