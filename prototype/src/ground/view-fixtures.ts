/** The whole season as a list: what has been played, with its real score, and what is to come, with its chances. */
import { club, loadCalendar, loadCredits, loadProgress, type FixtureLite } from "../lib/data.ts";
import { h, wait } from "../lib/dom.ts";
import { chance, day } from "../lib/format.ts";
import { gap, lastResult, ofFixture, resultOf, unmoved } from "../lib/live.ts";
import { crest, seg, tag } from "../ui/parts.ts";
import type { Shared, View } from "./index.ts";

type Show = "next" | "played" | "all";
type League = "Premier League" | "Championship";
const LEAGUES: League[] = ["Premier League", "Championship"],
  CODE: Record<League, string> = { "Premier League": "pl", Championship: "championship" };
/** The name, and the code where not even the short name has room. */
const side = (c: ReturnType<typeof club>) => [
  h("span", { class: "nbrief" }, c.short_name),
  h("abbr", { class: "ncode", title: c.name }, c.code),
];
const hour = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
/** What is asked for stands in the address, so a list can be shared and is still there on the way back from a match. */
const read = () => {
  const q = new URLSearchParams(location.search),
    v = q.get("show");
  return {
    show: (v === "played" || v === "all" ? v : "next") as Show,
    club: q.get("club"),
    league: (q.get("league") === "championship" ? "Championship" : "Premier League") as League,
  };
};

export function fixturesView(s: Shared): View {
  let turn = 0;
  return {
    enter: async () => {
      const mine = ++turn;
      document.body.dataset.view = "page";
      const [all, credits] = await Promise.all([loadCalendar(), loadCredits().catch(() => null)]);
      if (mine !== turn) return;
      const asked = read(),
        at = { ...asked, club: s.club ?? "" };
      if (at.club) at.league = club(at.club).competition;
      const S = s.season.season,
        list = h("div", { class: "days" });
      /** The real score: in the forecast itself, or of a match that was played after the original one was fixed. */
      const ended = (f: FixtureLite): [number, number] | null => {
        const r = f.score ? null : resultOf(f.id);
        return f.score ?? (r && [r.home, r.away]);
      };
      const line = (f: FixtureLite) => {
        const [H, A] = [club(f.home), club(f.away)],
          when = `${day(f.kickoff_utc)}, ${hour.format(new Date(f.kickoff_utc))}`,
          names = (mid: Node, time: string, kind: "real" | "forecast") => [
            h("span", { class: "when" }, h("time", { datetime: f.kickoff_utc }, time), tag(kind)),
            h("b", { class: "lft" }, side(H)),
            crest(f.home, 22),
            mid,
            crest(f.away, 22),
            h("b", null, side(A)),
          ];
        const end = ended(f);
        if (end) {
          const [a, b] = end,
            cls = `match done${a > b ? " l-won" : b > a ? " r-won" : ""}`,
            v = names(h("span", { class: "res" }, `${a}-${b}`), hour.format(new Date(f.kickoff_utc)), "real");
          /* played since the original forecast: the forecast made before it can still be opened */ return f.p ||
            resultOf(f.id)
            ? h(
                "a",
                {
                  class: cls,
                  href: `/match/${f.id}`,
                  "aria-label": `Real result: ${H.name} ${a}, ${A.name} ${b}, ${when}. Open the forecast made before it.`,
                },
                v,
              )
            : h("div", { class: cls }, v);
        }
        const late = Date.parse(f.kickoff_utc) < Date.now(),
          g = ofFixture(f.id),
          odds = f.p
            ? h(
                "span",
                { class: "odds" },
                (["home", "draw", "away"] as const).map((k, i) =>
                  h("span", { class: f.p![i] === Math.max(...f.p!) ? "most" : "" }, chance(f.p![i]!), gap(g?.[k])),
                ),
                h(
                  "i",
                  { "aria-hidden": "true" },
                  (["home", "draw", "away"] as const).map((k, i) => h("u", { class: k, style: `flex:${f.p![i]}` })),
                ),
              )
            : h("span", { class: "odds unknown" }, "No forecast yet");
        return h(
          "a",
          {
            class: "match",
            href: `/match/${f.id}`,
            "aria-label": `${f.p ? "Forecast: " : ""}${H.name} against ${A.name}, ${when}.${f.p ? ` Home win ${chance(f.p[0])}, draw ${chance(f.p[1])}, away win ${chance(f.p[2])}.` : ""}${late ? " The result is not in yet." : ""} Open the match.`,
            /* a match somebody rests on is started, behind the ones somebody waits for */ onpointerenter: (
              e: Event,
            ) => {
              const el = e.currentTarget as HTMLElement;
              void wait(160).then(() => {
                if (el.matches(":hover")) void loadProgress(f.id, 0, null, true).catch(() => null);
              });
            },
          },
          names(odds, late ? "No result yet" : hour.format(new Date(f.kickoff_utc)), "forecast"),
        );
      };
      const column = (league: League) => {
        const v = all
            .filter(
              (f) =>
                f.competition === league &&
                (at.show === "all" || !!ended(f) === (at.show === "played")) &&
                (!at.club || f.home === at.club || f.away === at.club),
            )
            .sort(
              (a, b) =>
                (at.show === "played" ? -1 : 1) * a.kickoff_utc.localeCompare(b.kickoff_utc) ||
                club(a.home).name.localeCompare(club(b.home).name),
            ),
          days = new Map<string, FixtureLite[]>();
        for (const f of v) {
          const d = day(f.kickoff_utc);
          days.set(d, [...(days.get(d) ?? []), f]);
        }
        return h(
          "section",
          { "aria-label": league },
          h("h2", null, league, h("small", null, `${v.length} ${v.length === 1 ? "match" : "matches"}`)),
          [...days].map(([d, w]) =>
            h(
              "div",
              { class: "day", style: `--n:${w.length}` },
              h("h3", null, d, h("small", null, `Matchweek ${[...new Set(w.map((f) => f.matchweek))].join(", ")}`)),
              w.map(line),
            ),
          ),
          v.length
            ? null
            : h(
                "p",
                { class: "fine" },
                at.show === "played" ? "Nothing has been played yet." : "Nothing is left to play.",
              ),
        );
      };
      const draw = () => {
        const only = at.club ? [club(at.club).competition] : LEAGUES;
        list.dataset.on = CODE[at.league];
        list.classList.toggle("single", !!at.club);
        list.replaceChildren(...only.map(column));
        which.hidden = !!at.club;
        only1.hidden = !at.club;
        key.hidden = at.show === "played";
        const q = new URLSearchParams();
        if (at.show !== "next") q.set("show", at.show);
        if (at.club) q.set("club", at.club);
        else if (at.league === "Championship") q.set("league", "championship");
        history.replaceState(null, "", `${location.pathname}${q.size ? `?${q}` : ""}`);
      };
      const which = seg<League>(
        "Division",
        LEAGUES.map((l) => [l, l]),
        at.league,
        (v) => {
          at.league = v;
          draw();
        },
      );
      which.classList.add("div");
      const show = seg<Show>(
        "Matches",
        [
          ["next", "Forecasts"],
          ["played", "Real results"],
          ["all", "All"],
        ],
        at.show,
        (v) => {
          at.show = v;
          draw();
        },
      );
      const key = h(
          "p",
          { class: "hues" },
          h("span", { class: "home" }, "Home win"),
          h("span", { class: "draw" }, "Draw"),
          h("span", { class: "away" }, "Away win"),
        ),
        src = credits?.sources.find((c) => /fixtures/i.test(c.used_for) && /results/i.test(c.used_for)),
        done = all.filter(ended).length,
        only1 = h(
          "p",
          { class: "only" },
          at.club ? `Only the matches of ${club(at.club).short_name}.` : "",
          h(
            "button",
            {
              type: "button",
              class: "btn",
              onclick: () => {
                s.follow(null);
                at.club = "";
                draw();
              },
            },
            "Show all clubs",
          ),
        );
      s.app.replaceChildren(
        h(
          "section",
          { class: "page fixtures-page" },
          h(
            "div",
            { class: "wrap" },
            h("h1", null, "Fixtures"),
            h(
              "p",
              { class: "lede" },
              tag("real"),
              ` ${done} matches have been played: the score is what really happened. `,
              tag("forecast"),
              ` ${all.length - done} matches are still to come: the percentages are the chances of a home win, a draw and an away win.`,
            ),
            unmoved() ? h("p", { class: "fine" }, unmoved()) : null,
            h("div", { class: "pickbar" }, show, which, only1, key),
            list,
            h(
              "p",
              { class: "fine" },
              `Scores are real results, up to ${new Date(lastResult() ?? S.data_through).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}. `,
              src
                ? [
                    "Source: ",
                    src.licence_url
                      ? h(
                          "a",
                          { href: src.licence_url, target: "_blank", rel: "noreferrer" },
                          `${src.source}, ${src.licence}`,
                        )
                      : `${src.source}, ${src.licence}`,
                    ". ",
                  ]
                : null,
              "Kick-offs in UK time.",
            ),
          ),
        ),
      );
      draw();
      document.body.classList.add("ready");
    },
    leave: () => {
      turn++;
    },
  };
}
