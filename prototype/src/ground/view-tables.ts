/**
 * Where every club finishes: both divisions as plain tables over every simulated season, and how sure each place is.
 * All of it is read from season.json (points, positions, events) when the page is drawn; no figure is typed in here.
 */
import type { ClubForecast } from "../../../contracts/forecast.ts";
import type { ClubEvent } from "../../../contracts/live.ts";
import { club, inLeague, loadFixtures, type FixtureLite, type Season } from "../lib/data.ts";
import { h, reduced } from "../lib/dom.ts";
import { chance, DOES, ordinal, prob, seasons, sentence, unseen, weight } from "../lib/format.ts";
import { change, changed, gap, meaning, means, ofClub } from "../lib/live.ts";
import { crest, NOW, seg, tag, twin } from "../ui/parts.ts";
import type { Shared, View } from "./index.ts";

type League = "Premier League" | "Championship";
type Column = [label: string, event: ClubEvent, bad?: true];
/** Which places mean what, from the top. The lines in the table are drawn between them. */
const ZONES: Record<League, [upTo: number, name: string][]> = {
  "Premier League": [
    [1, "champions"],
    [4, "top four"],
    [17, "stay up"],
    [20, "relegated"],
  ],
  Championship: [
    [2, "automatic promotion"],
    [8, "play-offs"],
    [21, "stay"],
    [24, "relegated"],
  ],
};
const CHANCES: Record<League, Column[]> = {
  "Premier League": [
    ["Champions", "title"],
    ["Top four", "top4"],
    ["Relegated", "relegation", true],
  ],
  Championship: [
    ["Top two", "automatic_promotion"],
    ["Play-offs", "playoffs"],
    ["Promoted", "promotion"],
    ["Relegated", "relegation", true],
  ],
};

/** The same lines in the table as it stands, where a place is only a place. */
const PLACES: Record<League, [upTo: number, name: string][]> = {
  "Premier League": [
    [4, "top four"],
    [17, "safe places"],
    [20, "relegation places"],
  ],
  Championship: [
    [2, "automatic promotion places"],
    [8, "play-off places"],
    [21, "safe places"],
    [24, "relegation places"],
  ],
};
const named = (slug: string) =>
  h(
    "a",
    { href: `/club/${slug}` },
    crest(slug, 24),
    h("span", { class: "nlong" }, club(slug).name),
    h("span", { class: "nbrief" }, club(slug).short_name),
    h("abbr", { class: "ncode", title: club(slug).name }, club(slug).code),
  );
const zoned = <T>(zones: [number, string][], rows: T[], wide: number, line: (r: T, i: number) => HTMLElement) =>
  zones.map(([to, name], i) => {
    const from = (zones[i - 1]?.[0] ?? 0) + 1;
    return h(
      "tbody",
      null,
      h(
        "tr",
        { class: "zone" },
        h(
          "th",
          { scope: "rowgroup", colspan: wide },
          `${from === to ? ordinal(from) : `${ordinal(from)} to ${ordinal(to)}`}: ${name}`,
        ),
      ),
      rows.slice(from - 1, to).map((r, k) => line(r, from - 1 + k)),
    );
  });

/** It scrolls in a box of its own only when a reader's own text settings make it wider than the page: such a box would keep the titles from staying at the top. */
const boxed = (table: HTMLElement) => {
  const box = h("div", null, table);
  new ResizeObserver(() => {
    box.classList.remove("scroll");
    box.classList.toggle("scroll", box.scrollWidth > box.clientWidth + 4);
  }).observe(table);
  return box;
};

/** What a club's place in each season comes down to. */
export function placeOf(c: ClubForecast) {
  const v = c.positions,
    top = v.indexOf(Math.max(...v)),
    edge = (q: number) => {
      let sum = 0;
      const i = v.findIndex((p) => (sum += p) >= q - 1e-9);
      return i < 0 ? v.length : i + 1;
    };
  return {
    mean: v.reduce((a, p, i) => a + p * (i + 1), 0),
    likeliest: top + 1,
    p: v[top]!,
    near: (v[top - 1] ?? 0) + v[top]! + (v[top + 1] ?? 0),
    low: edge(0.05),
    high: edge(0.95),
    of: v.length,
  };
}
/** How sure the whole table is: the chances above, averaged over its clubs. */
export function sure(clubs: ClubForecast[]) {
  const v = clubs.map(placeOf),
    mean = (f: (x: (typeof v)[number]) => number) => v.reduce((a, x) => a + f(x), 0) / v.length;
  return { exact: mean((x) => x.p), near: mean((x) => x.near) };
}

export function leagueTable(season: Season, league: League) {
  const rows = inLeague(season, league)
      .map((c) => ({ c, at: placeOf(c) }))
      .sort((a, b) => a.at.mean - b.at.mean),
    n = rows.length,
    cols = CHANCES[league],
    zones = ZONES[league],
    S = sure(rows.map((r) => r.c)),
    id = league === "Championship" ? "championship" : "premier-league",
    x = (place: number) => `${(((place - 0.5) / n) * 100).toFixed(2)}%`;
  const range = (r: (typeof rows)[number]) =>
    h(
      "span",
      {
        class: "stretch",
        "data-tip": `${club(r.c.slug).short_name}: ${ordinal(r.at.low)} to ${ordinal(r.at.high)} in nine seasons out of ten, on average ${r.at.mean.toFixed(1)}`,
      },
      h("b", null, r.at.low === r.at.high ? ordinal(r.at.low) : `${r.at.low} to ${r.at.high}`),
      h("i", {
        style: `--a:${(((r.at.low - 1) / n) * 100).toFixed(2)}%;--b:${((r.at.high / n) * 100).toFixed(2)}%;--m:${x(r.at.likeliest)}`,
        "aria-hidden": "true",
      }),
    );
  const sims = season.season.simulations,
    line = (r: (typeof rows)[number], i: number) => {
      const name = club(r.c.slug).name;
      return h(
        "tr",
        { "data-club": r.c.slug },
        h("td", { class: "no" }, i + 1),
        h(
          "th",
          { scope: "row", "data-tip": cols.map(([, e]) => sentence(name, DOES[e]!, r.c.events[e], sims)).join(" ") },
          named(r.c.slug),
        ),
        h(
          "td",
          {
            class: "sofar",
            "data-tip": `${name} are ${ordinal(r.c.now.position)} now, with ${r.c.now.points} points from ${r.c.now.played} matches.`,
          },
          ordinal(r.c.now.position),
        ),
        h("td", { class: "pts sofar" }, r.c.now.points),
        h("td", { class: "pts" }, r.c.points.mean.toFixed(1)),
        h("td", { class: "pts" }, `${r.c.points.p05} to ${r.c.points.p95}`),
        h(
          "td",
          { class: "pla", "data-tip": `${name} finish ${ordinal(r.at.likeliest)} ${seasons(r.at.p)}.` },
          h("b", null, ordinal(r.at.likeliest)),
          " ",
          chance(r.at.p),
        ),
        h("td", { class: "pla near" }, chance(r.at.near)),
        h("td", { class: "pla" }, range(r)),
        cols.map(([, e, bad]) => {
          const q = r.c.events[e];
          return h(
            "td",
            {
              class: bad ? "cha drop" : "cha",
              style: `--v:${weight(q).toFixed(4)}`,
              "data-tip": sentence(name, DOES[e]!, q, sims) + change(ofClub(r.c.slug, e)),
            },
            unseen(q) ? h("span", { class: "dim" }, prob(q)) : prob(q),
            gap(ofClub(r.c.slug, e)),
          );
        }),
      );
    };
  const bodies = zoned(zones, rows, 9 + cols.length, line);
  const table = h(
    "table",
    { class: "ftab", "aria-labelledby": id },
    h(
      "thead",
      null,
      h(
        "tr",
        null,
        h("td", { colspan: 2 }),
        h("th", { scope: "colgroup", colspan: 2, class: "pts sofar" }, "Now"),
        h("th", { scope: "colgroup", colspan: 2, class: "pts" }, "Final points"),
        h("th", { scope: "colgroup", colspan: 3, class: "pla" }, "Final place"),
        h(
          "th",
          { scope: "colgroup", colspan: cols.length, class: "cha", ...means() },
          "Chance to end as",
          meaning() ? h("small", null, changed()) : null,
        ),
      ),
      h(
        "tr",
        null,
        h("th", { scope: "col", class: "no" }, h("span", { class: "sr" }, "Place in this forecast")),
        h("th", { scope: "col" }, "Club"),
        h("th", { scope: "col", class: "sofar" }, "Place now"),
        h("th", { scope: "col", class: "pts sofar" }, "Points now"),
        h("th", { scope: "col", class: "pts" }, "Expected"),
        h("th", { scope: "col", class: "pts" }, "9 in 10 seasons"),
        h("th", { scope: "col", class: "pla" }, "Likeliest"),
        h("th", { scope: "col", class: "pla near" }, "±1 place"),
        h(
          "th",
          { scope: "col", class: "pla" },
          h(
            "span",
            { class: "ruler" },
            h("b", null, "9 in 10 seasons"),
            h("i", { "aria-hidden": "true" }, h("span", null, 1), h("span", null, n)),
          ),
        ),
        cols.map(([label, , bad]) => h("th", { scope: "col", class: bad ? "cha drop" : "cha", ...means() }, label)),
      ),
    ),
    bodies,
  );
  const box = boxed(table);
  return h(
    "section",
    { class: "league" },
    h("h2", { id, tabindex: -1 }, league),
    h(
      "p",
      { class: "howsure" },
      "How sure is this? On average, a club ends exactly in its likeliest place in ",
      h("strong", null, chance(S.exact)),
      " of seasons, and at most one place away in ",
      h("strong", null, chance(S.near)),
      ".",
    ),
    box,
  );
}
/** The league as it stands: results only, nothing forecast. */
function standing(season: Season, league: League) {
  const id = league === "Championship" ? "championship" : "premier-league",
    rows = inLeague(season, league),
    signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `\u2212${-n}` : "0"),
    COLS: [string, string, (n: ClubForecast["now"]) => string | number, string?][] = [
      ["Played", "P", (n) => n.played],
      ["Won", "W", (n) => n.won],
      ["Drawn", "D", (n) => n.drawn],
      ["Lost", "L", (n) => n.lost],
      ["Goals for", "GF", (n) => n.goals_for, "goals"],
      ["Goals against", "GA", (n) => n.goals_against, "goals"],
      ["Goal difference", "GD", (n) => signed(n.goals_for - n.goals_against)],
      ["Points", "Pts", (n) => n.points, "total"],
    ];
  return h(
    "section",
    { class: "league" },
    h("h2", { id, tabindex: -1 }, league),
    boxed(
      h(
        "table",
        { class: "ftab stand", "aria-labelledby": id },
        h(
          "thead",
          null,
          h(
            "tr",
            null,
            h("th", { scope: "col", class: "no" }, h("span", { class: "sr" }, "Place")),
            h("th", { scope: "col" }, "Club"),
            COLS.map(([long, brief, , cls]) =>
              h(
                "th",
                { scope: "col", class: cls },
                h("span", { class: "nlong" }, long),
                h("abbr", { class: "nbrief", title: long }, brief),
              ),
            ),
          ),
        ),
        zoned(PLACES[league], rows, 2 + COLS.length, (c) =>
          h(
            "tr",
            { "data-club": c.slug },
            h("td", { class: "no" }, c.now.position),
            h("th", { scope: "row" }, named(c.slug)),
            COLS.map(([, , of, cls]) => h("td", { class: cls }, of(c.now))),
          ),
        ),
      ),
    ),
  );
}
const jumps = (at: HTMLElement) => {
  const jump = (i: number) => {
    const el = at.querySelectorAll<HTMLElement>("h2")[i]!;
    el.scrollIntoView({ behavior: reduced.matches ? "auto" : "smooth", block: "start" });
    el.focus({ preventScroll: true });
  };
  return h(
    "div",
    { class: "jump" },
    h("button", { type: "button", class: "btn", onclick: () => jump(0) }, "Premier League"),
    h("button", { type: "button", class: "btn", onclick: () => jump(1) }, "Championship"),
  );
};
/** Matches that have kicked off and whose result the source has not published: without them a table elsewhere can differ. */
const missing = (left: FixtureLite[]) => {
  const v = left
    .filter((f) => Date.parse(f.kickoff_utc) < Date.now())
    .map((f) => `${club(f.home).short_name} v ${club(f.away).short_name}`);
  return v.length
    ? ` Not in it yet: ${v.length > 4 ? `${v.length} matches that have started` : v.length > 1 ? `${v.slice(0, -1).join(", ")} and ${v.at(-1)}` : v[0]}.`
    : "";
};
const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
/** Both tables. On a narrow screen one group of columns shows at a time, and the reader says which. */
export function bothTables(season: Season) {
  const at = h(
    "div",
    { class: "leagues", "data-cols": "pla" },
    leagueTable(season, "Premier League"),
    leagueTable(season, "Championship"),
  );
  return h(
    "div",
    null,
    h(
      "div",
      { class: "pickbar" },
      jumps(at),
      seg(
        "Columns",
        [
          ["pla", "Place"],
          ["pts", "Points"],
          ["cha", "Chances"],
        ],
        "pla",
        (v) => {
          at.dataset.cols = v;
        },
      ),
    ),
    at,
  );
}
export const tablesView = (s: Shared): View => ({
  enter: async () => {
    const S = s.season.season,
      now = new URLSearchParams(location.search).get("table") === "now",
      left = await loadFixtures().catch(() => [] as FixtureLite[]),
      last = left.reduce((a, f) => (f.kickoff_utc > a ? f.kickoff_utc : a), ""),
      when = last
        ? new Date(last).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })
        : "";
    document.body.dataset.view = "page";
    const own = () => {
      const row = s.club && s.app.querySelector<HTMLElement>(`tr[data-club="${s.club}"]`);
      if (row) {
        row.classList.add("me");
        requestAnimationFrame(() => row.scrollIntoView({ block: "center" }));
      }
      document.body.classList.add("ready");
    };
    if (now) {
      const at = h(
        "div",
        { class: "leagues" },
        standing(s.season, "Premier League"),
        standing(s.season, "Championship"),
      );
      s.app.replaceChildren(
        h(
          "section",
          { class: "page tables" },
          h(
            "div",
            { class: "wrap" },
            h("div", { class: "topline" }, h("h1", null, "The tables now"), twin(NOW)),
            h(
              "p",
              { class: "lede" },
              tag("real"),
              ` Only matches that have been played, up to ${day(S.data_through)}.${missing(left)}`,
            ),
            h("div", { class: "pickbar" }, jumps(at)),
            at,
            h(
              "p",
              { class: "fine" },
              "This table holds results only. ",
              h("a", { href: "/tables" }, "Where every club is likely to end"),
              " is a forecast on its own page.",
            ),
          ),
        ),
      );
      return own();
    }
    s.app.replaceChildren(
      h(
        "section",
        { class: "page tables" },
        h(
          "div",
          { class: "wrap" },
          h(
            "div",
            { class: "topline" },
            h("h1", null, when ? `Final tables, ${when}` : "Final tables"),
            twin("/tables"),
          ),
          h(
            "p",
            { class: "lede" },
            tag("forecast"),
            ` Where every club is likely to be when the season ends, not where it is today. From ${S.simulations.toLocaleString("en-GB")} simulated seasons, with the results up to ${day(S.data_through)}.${missing(left)}`,
          ),
          bothTables(s.season),
          h(
            "p",
            { class: "fine" },
            "9 in 10 seasons: nine of every ten simulated seasons end inside this range. The tick on the bar is the likeliest place. The order of the table is the average final place. ",
            meaning(),
          ),
          h(
            "p",
            { class: "fine" },
            h("a", { href: "/fixtures" }, "The matches still to play"),
            " and ",
            h("a", { href: "/play-offs" }, "the play-offs"),
            " will decide it.",
          ),
        ),
      ),
    );
    own();
  },
  leave: () => {},
});
