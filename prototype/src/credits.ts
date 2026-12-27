/** Where everything on the page comes from, under which licence, and a thank-you to the people who made it. */
import { club, loadCredits, loadPhotos } from "./lib/data.ts";
import { h } from "./lib/dom.ts";
import { plainBadges, sourceLogo } from "./lib/marks.ts";
import type { Shared, View } from "./ground/index.ts";

/** Who, what they gave us, the licence, their own page, the page of the licence. */
type Source = [who: string, what: string, licence: string, theirs?: string, licencePage?: string];
const BY = "https://creativecommons.org/licenses/by/4.0/",
  SA = "https://creativecommons.org/licenses/by-sa/4.0/",
  ZERO = "https://creativecommons.org/publicdomain/zero/1.0/",
  MIT = "https://opensource.org/license/mit";
/** The forecast lists its own sources with their licences; where each of them lives is added here. */
const HOMES: [RegExp, string][] = [
  [/^Wikipedia/, "https://en.wikipedia.org"],
  [/^Matchday Nightly/, "https://matchdaynightly.com"],
  [/^football-datasets/, "https://github.com/datasets/football-datasets"],
  [/^openfootball/, "https://github.com/openfootball/football.json"],
  [/^Transfermarkt datasets/, "https://github.com/dcaribou/transfermarkt-datasets"],
  [/^Understat/, "https://www.kaggle.com/datasets/yarknyorulmaz/understat-match-roster-metrics-dataset-epl-15-24"],
  [/^StatsBomb/, "https://github.com/statsbomb/open-data"],
  [/^Wyscout/, "https://doi.org/10.6084/m9.figshare.c.4415000"],
  [
    /^Football players stats 2026\/27/,
    "https://www.kaggle.com/datasets/hubertsidorowicz/football-players-stats-2026-2027",
  ],
];
/** Terms that are a document of the maker's own. */
const TERMS: [RegExp, string][] = [[/^StatsBomb/, "https://github.com/statsbomb/open-data/blob/master/LICENSE.pdf"]];
const LICENCE = /^https:\/\/(creativecommons|opendatacommons|opensource)\.org\//;
const PAGE: Source[] = [
  [
    "Microsoft Rocketbox",
    "Bodies, heads and base clothes of the players",
    "MIT",
    "https://github.com/microsoft/Microsoft-Rocketbox",
    MIT,
  ],
  [
    "Carnegie Mellon University motion capture database",
    "Recorded running, kicking, diving and getting up",
    "Free to use, credit asked",
    "http://mocap.cs.cmu.edu",
  ],
  [
    "SkillCorner Open Data",
    "Where the men of a formation stand for every place of the ball",
    "MIT",
    "https://github.com/SkillCorner/opendata",
    MIT,
  ],
  [
    "Bassek and others, 2025",
    "Tracked positions: the shape of a team, its runs and speeds",
    "CC BY 4.0",
    "https://springernature.figshare.com/articles/dataset/An_integrated_dataset_of_spatiotemporal_and_event_data_in_elite_soccer/28196177",
    BY,
  ],
  [
    "StatsBomb",
    "Take-ons, saves, kinds of chance and changes of shape, from past matches",
    "StatsBomb user agreement",
    "https://github.com/statsbomb/open-data",
    TERMS[0]![1],
  ],
  [
    "Wyscout, Pappalardo and others, 2019",
    "Take-ons and saves, from matches of 2017/18",
    "CC BY 4.0",
    "https://doi.org/10.6084/m9.figshare.c.4415000",
    BY,
  ],
  ["Wikipedia contributors", "Shirt, shorts and sock colours", "CC BY-SA 4.0", "https://en.wikipedia.org", SA],
  ["Poly Haven", "Match ball and fill light", "CC0 1.0", "https://polyhaven.com", ZERO],
  ["Quaternius", "Seated crowd on the season pages", "CC0 1.0", "https://quaternius.com", ZERO],
  [
    "The Chakra Petch Project Authors",
    "The typeface",
    "SIL Open Font License 1.1",
    "https://github.com/m4rc1e/Chakra-Petch",
    "https://openfontlicense.org",
  ],
  ["three.js", "The 3D engine", "MIT", "https://threejs.org", MIT],
  [
    "GSAP",
    "Animation timing",
    "GSAP standard licence",
    "https://gsap.com",
    "https://gsap.com/community/standard-license/",
  ],
  ["Hono", "The web framework", "MIT", "https://hono.dev", MIT],
];
/** Creative Commons lets anyone show its own buttons beside a work under that licence, unchanged and with a link to it. */
const button = (licence: string) => {
  const f = /BY-SA/.test(licence) ? "by-sa" : /CC BY/.test(licence) ? "by" : /CC0/.test(licence) ? "cc-zero" : "";
  return f ? h("img", { src: `/cc/${f}.svg`, alt: "", width: "88", height: "31" }) : null;
};
const out = (href: string, ...inner: (Node | string | null)[]) =>
  h("a", { href, target: "_blank", rel: "noreferrer" }, ...inner);
export function creditsView(s: Shared): View {
  return {
    enter: async () => {
      document.body.dataset.view = "page";
      s.world?.stadium.crowd.set(0);
      /* On a phone a row is a short block; a table laid out that way keeps its meaning only through the roles. */
      const table = (v: Source[]) =>
        h(
          "div",
          { class: "scroll" },
          h(
            "table",
            { class: "people src", role: "table" },
            h(
              "thead",
              { role: "rowgroup" },
              h(
                "tr",
                { role: "row" },
                ["From", "What they gave us", "Licence"].map((t) => h("th", { scope: "col", role: "columnheader" }, t)),
              ),
            ),
            h(
              "tbody",
              { role: "rowgroup" },
              v.map(([who, what, licence, theirs, page]) => {
                const name = h("th", { scope: "row", role: "rowheader" }, theirs ? out(theirs, who) : who);
                if (/^StatsBomb/.test(who)) name.insertAdjacentHTML("beforeend", sourceLogo());
                return h(
                  "tr",
                  { role: "row" },
                  name,
                  h("td", { role: "cell" }, what),
                  h(
                    "td",
                    { role: "cell" },
                    page ? out(page, button(licence), licence) : licence.charAt(0).toUpperCase() + licence.slice(1),
                  ),
                );
              }),
            ),
          ),
        );
      const said = await loadCredits().catch(() => null),
        made: Source[] = (said?.sources ?? []).map((x) => {
          const url = /^https:/.test(x.licence_url ?? "") ? x.licence_url! : undefined,
            terms = url && LICENCE.test(url);
          return [
            x.source,
            x.used_for,
            x.licence,
            HOMES.find(([r]) => r.test(x.source))?.[1] ?? (terms ? undefined : url),
            terms ? url : TERMS.find(([r]) => r.test(x.source))?.[1],
          ];
        });
      const names = h("p", { class: "kinds" }),
        photos = h("div", { class: "albums" }),
        mail = "adefebrianpro@gmail.com",
        page = h(
          "section",
          { class: "page credits" },
          h(
            "div",
            { class: "wrap" },
            h("h1", null, "Sources and credits"),
            h(
              "p",
              { class: "lede" },
              "Thank you. This site is built on work that other people chose to share: records of matches, photographs, recordings of how a body runs, and the tools that draw it all. Every one of them is named here, with what they gave us and the terms they set. If you like something you see, go and look at theirs.",
            ),
            h(
              "p",
              { class: "lede" },
              "A free, non-commercial forecast. It is not connected to any league, club or player.",
            ),
            h("h2", null, "The data behind the forecast"),
            made.length
              ? table(made)
              : h("p", { class: "fine" }, "The list that came with this forecast could not be read."),
            h(
              "p",
              { class: "fine" },
              "Squad facts taken from Wikipedia stay under CC BY-SA 4.0, and so do our lists of them. The forecasts, the model and the match simulation are our own work: free to read and to quote with credit to Adefebrian.com, not for commercial use.",
            ),
            h("h2", null, "The match and the pages"),
            table(PAGE),
            h(
              "p",
              { class: "fine" },
              h("a", { href: "/licences.txt", target: "_blank" }, "The licence texts in full"),
              ", for the work this site carries along.",
            ),
            h("h2", null, "Clubs, and anyone whose work is shown here"),
            h(
              "p",
              { class: "fine" },
              plainBadges()
                ? "Club names are trademarks of their clubs, shown only to say which club is meant. The badges are our own drawings, not the clubs' crests. This site is not connected to any league, club or player."
                : "Club crests and names are trademarks of their clubs, shown only to say which club is meant. This site is not connected to any league, club or player.",
            ),
            h(
              "p",
              { class: "fine" },
              "If something of yours is shown here and you want it changed or removed, write to ",
              h("a", { href: `mailto:${mail}` }, mail),
              ".",
            ),
            h("h2", null, "Player photographs"),
            h(
              "p",
              { class: "fine" },
              "All from Wikimedia Commons, made smaller and cropped, otherwise unchanged. Thank you to every photographer. A player without a freely licensed photograph is shown by initials. Open a club to see who took its pictures; each line leads to the photograph's own page. The licences in full:",
            ),
            names,
            photos,
          ),
        );
      s.app.append(page);
      const list = (await loadPhotos()).filter((p) => p.file);
      const albums = new Map<string, typeof list>();
      for (const p of list) albums.set(p.club, [...(albums.get(p.club) ?? []), p]);
      photos.append(
        ...[...albums]
          .sort((a, b) => club(a[0]).name.localeCompare(club(b[0]).name))
          .map(([slug, own]) =>
            h(
              "details",
              null,
              h(
                "summary",
                null,
                h("b", null, club(slug).name),
                h("span", null, own.length === 1 ? "1 photograph" : `${own.length} photographs`),
              ),
              h(
                "ul",
                { class: "shots" },
                own
                  .sort((a, b) => a.player.localeCompare(b.player))
                  .map((p) =>
                    h(
                      "li",
                      null,
                      h(
                        "a",
                        { href: p.source_url, target: "_blank", rel: "noreferrer" },
                        h("b", null, p.player),
                        h(
                          "span",
                          null,
                          `${(p.author ?? "unknown author").replaceAll("\u2013", "-")}, ${p.license ?? "licence on its page"}`,
                        ),
                      ),
                    ),
                  ),
              ),
            ),
          ),
      );
      const kinds = [
        ...new Map(list.filter((p) => p.license && p.license_url).map((p) => [p.license!, p.license_url!] as const)),
      ].sort((a, b) => a[0].localeCompare(b[0]));
      names.append(...kinds.map(([n, u]) => h("a", { href: u, target: "_blank", rel: "noreferrer" }, n)));
      document.body.classList.add("ready");
    },
    leave: () => {},
  };
}
