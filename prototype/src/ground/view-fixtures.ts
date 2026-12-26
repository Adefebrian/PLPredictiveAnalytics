/** The whole season as a list: what has been played, with its real score, and what is to come, with its chances. */
import { club, inLeague, loadCalendar, loadCredits, loadProgress, type FixtureLite } from "../lib/data.ts";
import { h, wait } from "../lib/dom.ts";
import { chance, day } from "../lib/format.ts";
import { gap, ofFixture, unmoved } from "../lib/live.ts";
import { crest, seg } from "../ui/parts.ts";
import type { Shared, View } from "./index.ts";

type Show = "next" | "played" | "all"; type League = "Premier League" | "Championship";
const LEAGUES: League[] = ["Premier League", "Championship"], CODE: Record<League, string> = { "Premier League": "pl", Championship: "championship" };
/** The name, and the code where not even the short name has room. */
const side = (c: ReturnType<typeof club>) => [h("span", { class: "nbrief" }, c.short_name), h("abbr", { class: "ncode", title: c.name }, c.code)];
const hour = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
/** What is asked for stands in the address, so a list can be shared and is still there on the way back from a match. */
const read = () => { const q = new URLSearchParams(location.search), v = q.get("show"); return { show: (v === "played" || v === "all" ? v : "next") as Show, club: q.get("club") ?? "", league: (q.get("league") === "championship" ? "Championship" : "Premier League") as League }; };

export function fixturesView(s: Shared): View {
  let turn = 0;
  return {
    enter: async () => {
      const mine = ++turn; document.body.dataset.view = "page"; const [all, credits] = await Promise.all([loadCalendar(), loadCredits().catch(() => null)]); if (mine !== turn) return;
      const at = read(); if (at.club && !s.season.clubs.some((c) => c.slug === at.club)) at.club = ""; if (at.club) at.league = club(at.club).competition; const S = s.season.season, list = h("div", { class: "days" });
      const line = (f: FixtureLite) => {
        const [H, A] = [club(f.home), club(f.away)], when = `${day(f.kickoff_utc)}, ${hour.format(new Date(f.kickoff_utc))}`, names = (mid: Node, time: string) => [h("time", { datetime: f.kickoff_utc }, time), h("b", { class: "lft" }, side(H)), crest(f.home, 22), mid, crest(f.away, 22), h("b", null, side(A))];
        if (f.score) { const [a, b] = f.score; return h("div", { class: `match done${a > b ? " l-won" : b > a ? " r-won" : ""}` }, names(h("span", { class: "res" }, `${a}-${b}`), hour.format(new Date(f.kickoff_utc)))); }
        const late = Date.parse(f.kickoff_utc) < Date.now(), g = ofFixture(f.id), odds = f.p ? h("span", { class: "odds" }, (["home", "draw", "away"] as const).map((k, i) => h("span", { class: f.p![i] === Math.max(...f.p!) ? "most" : "" }, chance(f.p![i]!), gap(g?.[k]))), h("i", { "aria-hidden": "true" }, (["home", "draw", "away"] as const).map((k, i) => h("u", { class: k, style: `flex:${f.p![i]}` })))) : h("span", { class: "odds unknown" }, "No forecast yet");
        return h("a", { class: "match", href: `/match/${f.id}`, "aria-label": `${H.name} against ${A.name}, ${when}.${f.p ? ` Home win ${chance(f.p[0])}, draw ${chance(f.p[1])}, away win ${chance(f.p[2])}.` : ""}${late ? " No result yet." : ""} Open the match.`, /* a match somebody rests on is started, behind the ones somebody waits for */ onpointerenter: (e: Event) => { const el = e.currentTarget as HTMLElement; void wait(160).then(() => { if (el.matches(":hover")) void loadProgress(f.id, 0, null, true).catch(() => null); }); } }, names(odds, late ? "No result yet" : hour.format(new Date(f.kickoff_utc))));
      };
      const column = (league: League) => {
        const v = all.filter((f) => f.competition === league && (at.show === "all" || !!f.score === (at.show === "played")) && (!at.club || f.home === at.club || f.away === at.club)).sort((a, b) => (at.show === "played" ? -1 : 1) * a.kickoff_utc.localeCompare(b.kickoff_utc) || club(a.home).name.localeCompare(club(b.home).name)), days = new Map<string, FixtureLite[]>(); for (const f of v) { const d = day(f.kickoff_utc); days.set(d, [...(days.get(d) ?? []), f]); }
        return h("section", { "aria-label": league }, h("h2", null, league, h("small", null, `${v.length} ${v.length === 1 ? "match" : "matches"}`)), [...days].map(([d, w]) => h("div", { class: "day", style: `--n:${w.length}` }, h("h3", null, d, h("small", null, `Matchweek ${[...new Set(w.map((f) => f.matchweek))].join(", ")}`)), w.map(line))), v.length ? null : h("p", { class: "fine" }, at.show === "played" ? "Nothing has been played yet." : "Nothing is left to play."));
      };
      const draw = () => { const only = at.club ? [club(at.club).competition] : LEAGUES; list.dataset.on = CODE[at.league]; list.classList.toggle("single", !!at.club); list.replaceChildren(...only.map(column)); which.hidden = !!at.club; key.hidden = at.show === "played";
        const q = new URLSearchParams(); if (at.show !== "next") q.set("show", at.show); if (at.club) q.set("club", at.club); else if (at.league === "Championship") q.set("league", "championship"); history.replaceState(null, "", `${location.pathname}${q.size ? `?${q}` : ""}`); };
      const who = h("select", { "aria-label": "Only one club", onchange: () => { at.club = who.value; draw(); } }, h("option", { value: "" }, "All clubs"), LEAGUES.map((l) => h("optgroup", { label: l }, inLeague(s.season, l).map((c) => h("option", { value: c.slug }, club(c.slug).name)).sort((a, b) => a.textContent!.localeCompare(b.textContent!))))) as HTMLSelectElement;
      const which = seg<League>("Division", LEAGUES.map((l) => [l, l]), at.league, (v) => { at.league = v; draw(); }); which.classList.add("div"); const show = seg<Show>("Matches", [["next", "To play"], ["played", "Played"], ["all", "All"]], at.show, (v) => { at.show = v; draw(); });
      const key = h("p", { class: "hues" }, h("span", { class: "home" }, "Home win"), h("span", { class: "draw" }, "Draw"), h("span", { class: "away" }, "Away win")), src = credits?.sources.find((c) => /fixtures/i.test(c.used_for) && /results/i.test(c.used_for)), done = all.filter((f) => f.score).length;
      s.app.replaceChildren(h("section", { class: "page fixtures-page" }, h("div", { class: "wrap" }, h("h1", null, "Fixtures"), h("p", { class: "lede" }, `${all.length - done} matches to play and ${done} played, both divisions. A match to play opens in 3D with its full forecast.`, unmoved() ? ` ${unmoved()}` : ""), h("div", { class: "pickbar" }, show, who, which, key), list,
        h("p", { class: "fine" }, `Scores are the real results this forecast was made from, up to ${new Date(S.data_through).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}. `, src ? ["Source: ", src.licence_url ? h("a", { href: src.licence_url, target: "_blank", rel: "noreferrer" }, `${src.source}, ${src.licence}`) : `${src.source}, ${src.licence}`, ". "] : null, "Kick-offs in UK time."))));
      who.value = at.club; draw(); document.body.classList.add("ready");
    },
    leave: () => { turn++; },
  };
}
