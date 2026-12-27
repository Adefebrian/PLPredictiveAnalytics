/** The track record: every match both forecasts were logged for before kick-off, against what happened. Exists only while there is a second one. */
import { club } from "./lib/data.ts";
import { h } from "./lib/dom.ts";
import { chance, day } from "./lib/format.ts";
import { choose, chosen, fixedOn, loadRecord, matches, proven, sameMatches } from "./lib/live.ts";
import { crest, tag } from "./ui/parts.ts";
import type { Shared, View } from "./ground/index.ts";
import type { LiveOdds, LiveRecord } from "../../contracts/live.ts";

const OUT = ["home", "draw", "away"] as const,
  WORD = { home: "Home win", draw: "Draw", away: "Away win" };
const came = (r: LiveRecord) => OUT[r.result.home > r.result.away ? 0 : r.result.home === r.result.away ? 1 : 2]!;
/** What both forecasts gave each result, and how much of it went to the one that came. */
const judged = (r: LiveRecord) => {
  const k = came(r),
    side = (o: LiveOdds, name: string) =>
      h(
        "div",
        { class: name.toLowerCase() },
        h("b", null, name),
        ...OUT.map((x) => h("span", { class: x === k ? "it" : "" }, chance(o[x]))),
        h("small", null, `This exact score: ${chance(o.exact)}`),
      );
  return [
    h(
      "div",
      { class: "both" },
      h(
        "div",
        { class: "cols3" },
        h("span", null),
        ...OUT.map((x) => h("span", { class: x === k ? "it" : "" }, WORD[x])),
      ),
      side(r.base, "Locked"),
      side(r.live, "Latest"),
    ),
    h(
      "div",
      {
        class: "line",
        role: "img",
        "aria-label": `Chance given to what happened: locked forecast ${chance(r.base[k])}, latest ${chance(r.live[k])}`,
      },
      h("i", { class: "was", style: `left:${(r.base[k] * 100).toFixed(2)}%`, "data-jal-layer": "" }),
      h("i", { class: "now", style: `left:${(r.live[k] * 100).toFixed(2)}%`, "data-jal-layer": "" }),
    ),
  ];
};
const LINE = () =>
  h(
    "p",
    { class: "key" },
    h("span", null, h("i", { class: "was" }), "Locked"),
    h("span", null, h("i", { class: "now" }), "Latest"),
    "The line runs from 0 to 100%: the chance each forecast gave to what happened.",
  );
/** The same for one match on its own page. */
export const alone = (r: LiveRecord) => [LINE(), h("ol", { class: "log alone" }, h("li", null, judged(r)))];
export function recordView(s: Shared): View {
  return {
    enter: async () => {
      document.body.dataset.view = "page";
      s.world?.stadium.crowd.set(0);
      const d = await loadRecord().catch(() => null),
        page = (...v: (Node | null)[]) => {
          document.body.classList.add("ready");
          s.app.append(
            h(
              "section",
              { class: "page" },
              h("div", { class: "wrap" }, h("h1", null, "Track record"), ...v.filter((x) => x != null)),
            ),
          );
        };
      if (!d) {
        page(h("p", { class: "lede" }, "There is only one forecast now, so there is nothing to compare it with yet."));
        return;
      }
      const { state, record } = d,
        g = state.proof.gain,
        points = (v: number) => `${v < 0 ? "−" : "+"}${Math.abs((Math.exp(v) - 1) * 100).toFixed(1)}%`;
      const row = (r: LiveRecord) =>
        h(
          "li",
          null,
          h(
            "div",
            { class: "met" },
            h("small", null, `${day(r.kickoff_utc)}, matchweek ${r.matchweek} `, tag("real")),
            h(
              "p",
              null,
              crest(r.home, 20),
              h("b", null, club(r.home).short_name),
              h("strong", null, `${r.result.home}-${r.result.away}`),
              h("b", null, club(r.away).short_name),
              crest(r.away, 20),
            ),
            h(
              "small",
              null,
              `Forecasts written down ${new Date(r.logged_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" })} UK time`,
            ),
          ),
          judged(r),
        );
      const logged = new Set(record.map((r) => r.fixture_id)),
        apart = state.since.filter((m) => !logged.has(m.id)),
        names = h(
          "div",
          { class: "facts3" },
          h("div", null, h("dt", null, "Matches compared"), h("dd", null, state.proof.matches.toLocaleString("en-GB"))),
          h(
            "div",
            null,
            h("dt", null, "Extra chance the latest gave to the real results"),
            h("dd", null, g ? points(g.mean) : "not known yet"),
          ),
          h(
            "div",
            null,
            h("dt", null, "The true value lies between, with 95% confidence"),
            h("dd", null, g ? `${points(g.lo)} to ${points(g.hi)}` : "not known yet"),
          ),
          h(
            "div",
            null,
            h("dt", null, "Weight of the new results in match chances"),
            h("dd", null, state.weight ? `${(state.weight * 100).toFixed(1)}%` : "none yet"),
          ),
        );
      page(
        state.test
          ? h(
              "p",
              { class: "lede" },
              h(
                "strong",
                { class: "test" },
                "Test data, not a forecast. The matches and numbers below are made up to try the page.",
              ),
            )
          : null,
        h(
          "p",
          { class: "lede" },
          `How good are the forecasts? There are two. The latest one is what this site shows: it uses every result of the season and is worked out again after new matches. The locked one is our first forecast, from the day our data was first complete${fixedOn(state) ? ` (${fixedOn(state)})` : ""}. It is never changed, so nobody can improve it afterwards. Both are written down before kick-off, and this page shows how much chance each gave to what really happened. `,
          h(
            "strong",
            null,
            `${state.proof.better ? "The latest forecast is b" : "The latest forecast is n"}${proven(state).slice(1)}`,
          ),
        ),
        h("dl", null, names),
        h(
          "details",
          { class: "how" },
          h("summary", null, "How this is measured"),
          h("p", { class: "fine" }, state.proof.method),
        ),
        chosen === "live"
          ? h(
              "div",
              { class: "grp" },
              h(
                "button",
                { type: "button", class: "btn", "data-forecast": "base", onclick: () => choose("base") },
                "Open the locked forecast",
              ),
            )
          : null,
        h("h2", null, "New results in the latest forecast"),
        h(
          "p",
          { class: "told" },
          state.learned_from
            ? `${matches(state.learned_from)} played since the locked forecast was made.`
            : "None yet, so it is the same as the locked one.",
          state.learned_from && sameMatches(state)
            ? " A result counts in the table and in the season chances at once. It does not yet move the chances of the matches still to play: that starts only after the latest forecast has done better than the locked one."
            : "",
          apart.length
            ? ` ${apart.length < 4 ? apart.map((m) => `${club(m.home).short_name} v ${club(m.away).short_name}`).join(", ") : matches(apart.length)} ${apart.length === 1 ? "is" : "are"} left out of the comparison above, because both forecasts have to be written down before kick-off.`
            : "",
        ),
        state.since.length
          ? h(
              "ul",
              { class: "news" },
              state.since.map((m) =>
                h(
                  "li",
                  null,
                  h("span", null, club(m.home).short_name),
                  h("b", null, `${m.score.home}-${m.score.away}`),
                  h("span", null, club(m.away).short_name),
                  h("small", null, day(m.kickoff_utc)),
                ),
              ),
            )
          : null,
        record.length
          ? h("h2", null, "Match by match")
          : h("p", { class: "told" }, "No match has been played since both forecasts were first written down."),
        record.length ? LINE() : null,
        record.length ? h("ol", { class: "log" }, record.map(row)) : null,
        state.held_back.length ? h("h2", null, "Results left out") : null,
        state.held_back.length
          ? h(
              "p",
              { class: "fine" },
              `${matches(state.held_back.length)} did not pass the checks: ${state.held_back.map((x) => x.reason).join("; ")}.`,
            )
          : null,
      );
    },
    leave: () => {},
  };
}
