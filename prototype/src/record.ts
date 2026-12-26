/** The track record: every match both forecasts were logged for before kick-off, against what happened. Exists only while there is a live forecast. */
import { club } from "./lib/data.ts";
import { h } from "./lib/dom.ts";
import { chance, day } from "./lib/format.ts";
import { loadRecord, matches, named, proven, sameMatches } from "./lib/live.ts";
import { crest } from "./ui/parts.ts";
import type { Shared, View } from "./ground/index.ts";
import type { LiveOdds, LiveRecord } from "../../contracts/live.ts";

const OUT = ["home", "draw", "away"] as const, WORD = { home: "Home win", draw: "Draw", away: "Away win" };
const came = (r: LiveRecord) => OUT[r.result.home > r.result.away ? 0 : r.result.home === r.result.away ? 1 : 2]!;
export function recordView(s: Shared): View {
  return {
    enter: async () => {
      document.body.dataset.view = "page"; s.world?.stadium.crowd.set(0); const d = await loadRecord().catch(() => null), page = (...v: (Node | null)[]) => { document.body.classList.add("ready"); s.app.append(h("section", { class: "page" }, h("div", { class: "wrap" }, h("h1", null, "Track record"), ...v.filter((x) => x != null)))); };
      if (!d) { page(h("p", { class: "lede" }, "There is no live forecast now, so there is nothing to compare the base with.")); return; }
      const { state, record } = d, g = state.proof.gain, points = (v: number) => `${v < 0 ? "−" : "+"}${Math.abs((Math.exp(v) - 1) * 100).toFixed(1)}%`;
      const row = (r: LiveRecord) => {
        const k = came(r), side = (o: LiveOdds, name: string) => h("div", { class: name.toLowerCase() }, h("b", null, name), ...OUT.map((x) => h("span", { class: x === k ? "it" : "" }, chance(o[x]))), h("small", null, `This exact score: ${chance(o.exact)}`));
        return h("li", null, h("div", { class: "met" }, h("small", null, `${day(r.kickoff_utc)}, matchweek ${r.matchweek}`), h("p", null, crest(r.home, 20), h("b", null, club(r.home).short_name), h("strong", null, `${r.result.home}-${r.result.away}`), h("b", null, club(r.away).short_name), crest(r.away, 20)), h("small", null, `Both logged ${new Date(r.logged_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" })} UK time`)),
          h("div", { class: "both" }, h("div", { class: "cols3" }, h("span", null), ...OUT.map((x) => h("span", { class: x === k ? "it" : "" }, WORD[x]))), side(r.base, "Base"), side(r.live, "Live")),
          h("div", { class: "line", role: "img", "aria-label": `Chance given to what happened: base ${chance(r.base[k])}, live ${chance(r.live[k])}` }, h("i", { class: "was", style: `left:${(r.base[k] * 100).toFixed(2)}%`, "data-jal-layer": "" }), h("i", { class: "now", style: `left:${(r.live[k] * 100).toFixed(2)}%`, "data-jal-layer": "" })));
      };
      const logged = new Set(record.map((r) => r.fixture_id)), apart = state.since.filter((m) => !logged.has(m.id)), names = h("div", { class: "facts3" }, h("div", null, h("dt", null, "Matches compared"), h("dd", null, state.proof.matches.toLocaleString("en-GB"))), h("div", null, h("dt", null, "Chance live gave to the result, against the base"), h("dd", null, g ? points(g.mean) : "not known yet")), h("div", null, h("dt", null, "95% certain to lie between"), h("dd", null, g ? `${points(g.lo)} and ${points(g.hi)}` : "not known yet")), h("div", null, h("dt", null, "Weight of live in the chances of a match"), h("dd", null, state.weight ? `${(state.weight * 100).toFixed(1)}%` : "none yet")));
      page(state.test ? h("p", { class: "lede" }, h("strong", { class: "test" }, "Test data, not a forecast. The matches and numbers below are made up to try the page.")) : null,
        h("p", { class: "lede" }, "Both forecasts are written down before a match starts and compared once it is over. ", h("strong", null, proven(state))), h("dl", null, names), h("p", { class: "fine" }, state.proof.method),
        h("h2", null, "Learned from"), h("p", { class: "told" },  state.learned_from ? `${matches(state.learned_from)} since the base was fixed${state.since.length ? `: ${named(state).join("; ")}` : ""}.` : "No match yet, so live is the same as the base.", state.learned_from && sameMatches(state) ? " A result counts in the table and in the season chances at once. It does not yet move the chances of the matches still to play: live gets weight there only after its forecasts have beaten the base." : "", apart.length ? ` ${apart.length === 1 ? "That match is" : `${matches(apart.length)} of them are`} left out of this comparison, because both forecasts have to be written down before kick-off.` : ""),
        record.length ? h("h2", null, "Match by match") : h("p", { class: "told" }, "No match has been played since both forecasts were first written down."), record.length ? h("p", { class: "key" }, h("span", null, h("i", { class: "was" }), "Base"), h("span", null, h("i", { class: "now" }), "Live"), "On the line: the chance each gave to what happened, from 0 to 100%.") : null, record.length ? h("ol", { class: "log" }, record.map(row)) : null,
        state.held_back.length ? h("h2", null, "Not learned from") : null, state.held_back.length ? h("p", { class: "fine" }, `${matches(state.held_back.length)} did not pass the checks: ${state.held_back.map((x) => x.reason).join("; ")}.`) : null);
    },
    leave: () => {},
  };
}
