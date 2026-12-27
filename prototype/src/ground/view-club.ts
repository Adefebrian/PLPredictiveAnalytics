/** One club: its season painted on its own ground, how it ends, what matters next, and its players. */
import type { ClubForecast, Prob } from "../../../contracts/forecast.ts";
import { colour } from "../lib/colours.ts";
import { club, inLeague, loadAwards, loadClub, type ClubData, type ClubFixture } from "../lib/data.ts";
import { h } from "../lib/dom.ts";
import { chance, day, DOES, num, ordinal, plain, prob, range, seasons, sentence, wide } from "../lib/format.ts";
import { change, gap, means, ofClub, ofFixture, pointsOf } from "../lib/live.ts";
import type { ClubEvent } from "../../../contracts/live.ts";
import { crest, face, openPlayer, photoOf, quote, slip, tag, wipe, SCALE } from "../ui/parts.ts";
import { href } from "../season/run.ts";
import { clubAwards } from "./view-awards.ts";
import { entitle } from "../lib/sections.ts";
import type { Shared, View } from "./index.ts";
import { flatPitch, frame, INK, onGrass, overhead, SOFT, write, type Grass } from "./on-grass.ts";

const EVENTS: Record<string, string> = {
  title: "Title",
  top4: "Top-four",
  top6: "Top-six",
  relegation: "Relegation",
  automatic_promotion: "Top-two",
  playoffs: "Play-off",
  playoff_winner: "Play-off win",
  promotion: "Promotion",
};

export function clubView(s: Shared): View {
  let grass: Grass | null = null,
    turn = 0;
  const end = () => {
    grass?.end();
    grass = null;
  };
  return {
    enter: async (path) => {
      const mine = ++turn;
      if (!path[0] || !s.season.clubs.some((c) => c.slug === path[0])) {
        end();
        s.app.replaceChildren();
        chooser(s);
        return;
      }
      const d = await loadClub(path[0]);
      if (mine !== turn) return;
      entitle(club(path[0]).name, `/club/${path[0]}`);
      s.app.replaceChildren();
      grass = await one(s, d, grass, () => mine === turn);
    },
    leave: () => {
      turn++;
      end();
    },
  };
}

function chooser(s: Shared) {
  document.body.dataset.view = "page";
  const card = (c: ClubForecast) =>
    h(
      "li",
      null,
      h(
        "a",
        { class: "pick panel", href: `/club/${c.slug}` },
        crest(c.slug, 44),
        h(
          "span",
          null,
          h("b", null, club(c.slug).name),
          h("small", null, `${ordinal(c.now.position)}, ${c.now.points} points`),
        ),
      ),
    );
  s.app.append(
    h(
      "section",
      { class: "page" },
      h(
        "div",
        { class: "wrap" },
        h("h1", null, "Choose a club"),
        h(
          "p",
          { class: "lede" },
          "See its points week by week, every place it can finish, its most important matches and all its players. Your choice stays on the other pages too.",
        ),
        (["Premier League", "Championship"] as const).map((l) =>
          h(
            "section",
            { class: "fixtures" },
            h("h2", null, l),
            h("ul", { class: "grid picks" }, inLeague(s.season, l).map(card)),
          ),
        ),
      ),
    ),
  );
  document.body.classList.add("ready");
}

async function one(s: Shared, d: ClubData, old: Grass | null, alive: () => boolean): Promise<Grass | null> {
  document.body.dataset.view = "match";
  const { world, season } = s,
    c = d.club,
    info = club(c.slug),
    pr = c.competition === "Premier League",
    sims = season.season.simulations.toLocaleString("en-GB"),
    E = c.events,
    col = colour(c.slug),
    T = c.trajectory;

  /* points, week by week, on the grass */
  const lo = Math.floor(Math.min(...T.map((t) => t.p05)) / 10) * 10,
    hi = Math.ceil((Math.max(...T.map((t) => t.p95)) + 1) / 10) * 10,
    w0 = T[0]!.matchweek,
    w1 = T.at(-1)!.matchweek,
    X = (w: number) => 12 + ((w - w0) / (w1 - w0)) * 74,
    Y = (p: number) => 59 - ((p - lo) / (hi - lo)) * 50;
  const draw = (g: CanvasRenderingContext2D) => {
    frame(g);
    const phone = !!world && world.hole.w < 560,
      f = phone ? 4.6 : 3,
      step = hi - lo > 60 ? 20 : 10;
    for (let p = lo; p <= hi; p += step) {
      g.strokeStyle = "rgba(243,245,246,.26)";
      g.lineWidth = 0.16;
      g.beginPath();
      g.moveTo(12, Y(p));
      g.lineTo(86, Y(p));
      g.stroke();
      write(g, String(p), 10.4, Y(p) + f * 0.35, f, { align: "right", fill: INK, weight: 600 });
    }
    const band = (a: "p05" | "p25", b: "p95" | "p75", fill: string) => {
      g.fillStyle = fill;
      g.beginPath();
      T.forEach((t, i) => (i ? g.lineTo(X(t.matchweek), Y(t[a])) : g.moveTo(X(t.matchweek), Y(t[a]))));
      [...T].reverse().forEach((t) => g.lineTo(X(t.matchweek), Y(t[b])));
      g.closePath();
      g.fill();
    };
    if (world) {
      const k = g.createRadialGradient(0, 0, 0, 0, 0, 9);
      k.addColorStop(0, "rgba(2,6,4,.8)");
      k.addColorStop(1, "rgba(2,6,4,0)");
      g.save();
      g.translate(27.5, 21.4);
      g.scale(1, 0.2);
      g.fillStyle = k;
      g.fillRect(-9, -9, 18, 18);
      g.restore();
    }
    band("p05", "p95", "rgba(6,12,9,.5)");
    band("p25", "p75", "rgba(6,12,9,.62)");
    /* the edges of nine in ten: without them the band is lost in the grass on a phone */ g.strokeStyle =
      "rgba(243,245,246,.62)";
    g.lineWidth = phone ? 0.34 : 0.2;
    for (const q of ["p05", "p95"] as const) {
      g.beginPath();
      T.forEach((t, i) => (i ? g.lineTo(X(t.matchweek), Y(t[q])) : g.moveTo(X(t.matchweek), Y(t[q]))));
      g.stroke();
    }
    g.strokeStyle = INK;
    g.lineWidth = 0.55;
    g.lineJoin = "round";
    g.beginPath();
    T.forEach((t, i) => (i ? g.lineTo(X(t.matchweek), Y(t.mean)) : g.moveTo(X(t.matchweek), Y(t.mean))));
    g.stroke();
    const z = T.at(-1)!,
      tags = [
        [z.p95, String(z.p95), SOFT, f],
        [z.mean, z.mean.toFixed(0), INK, f * 1.7],
        [z.p05, String(z.p05), SOFT, f],
      ] as const;
    tags.forEach(([v, t, fill, size]) => write(g, t, 88, Y(v) + size * 0.35, size, { fill }));
    for (const w of [w0, 20, 25, 30, 35, 40, w1].filter(
      (v, i, a) => v >= w0 && (i === 0 || v - w0 > 2) && a.indexOf(v) === i && (v === w1 || w1 - v > 2),
    ))
      write(g, w === w0 && !phone ? `Week ${w}` : String(w), X(w), 65, f, { align: "center", weight: 600 });
  };

  /* panels */
  const note = h(
    "p",
    { class: "claim" },
    h("strong", null, `Half of ${sims} simulated seasons end with ${c.points.p25} to ${c.points.p75} points,`),
    ` nine in ten with ${c.points.p05} to ${c.points.p95}.`,
  );
  const name = h("mark", null, info.name),
    head = h(
      "header",
      { class: "title cut club" },
      crest(c.slug, 44),
      h(
        "div",
        null,
        h("h1", null, name),
        h(
          "p",
          { class: "dim" },
          `${ordinal(c.now.position)} in the ${c.competition}, ${c.now.points} points from ${c.now.played} matches${c.now.points_deducted ? `, ${c.now.points_deducted} deducted` : ""}`,
        ),
      ),
      h("a", { class: "btn", href: href({ mode: "walk", club: c.slug }) }, "Simulate its season"),
    );
  const line = (l: string, k: ClubEvent) => {
      const q = E[k];
      return q
        ? quote(
            prob(q),
            l,
            plain(q.p),
            q.p,
            gap(ofClub(c.slug, k)),
            sentence(info.name, DOES[k]!, q, season.season.simulations) + change(ofClub(c.slug, k)),
          )
        : null;
    },
    more = pointsOf(c.slug);
  const how = h(
    "section",
    { class: "panel cut" },
    h("h2", means(), "How the season ends"),
    pr
      ? [line("Champions", "title"), line("Top four", "top4"), line("Top six", "top6")]
      : [
          line("Champions", "title"),
          line("Promoted", "promotion"),
          line("Top two", "automatic_promotion"),
          line("In the play-offs", "playoffs"),
          line("Wins the play-offs", "playoff_winner"),
        ],
    line("Relegated", "relegation"),
    h(
      "dl",
      { class: "facts" },
      h("div", null, h("dt", null, "Points so far"), h("dd", null, String(c.now.points))),
      h(
        "div",
        null,
        h("dt", null, "Expected at the end"),
        h(
          "dd",
          more ? { "data-tip": `${more.base.toFixed(1)} before the newest results` } : null,
          c.points.mean.toFixed(1),
        ),
      ),
      h(
        "div",
        null,
        h("dt", null, "Still possible"),
        h("dd", null, `${c.points.min_possible} to ${c.points.max_possible}`),
      ),
    ),
    h("a", { class: "btn phone", href: href({ mode: "walk", club: c.slug }) }, "Simulate its season"),
  );
  const peak = Math.max(...c.positions),
    n = c.positions.length,
    places = h(
      "section",
      { class: "panel cut places" },
      h("h2", null, "Where they finish"),
      h(
        "ol",
        null,
        c.positions.map((p, i) =>
          h(
            "li",
            { class: i >= n - 3 ? "low" : "" },
            h("span", null, String(i + 1)),
            h("i", { class: "bar" }, h("i", { style: `transform:scaleX(${p / peak})` })),
            h(
              "b",
              {
                class: p > 0 ? "" : "dim",
                "data-tip":
                  p > 0
                    ? `${info.name} finish ${ordinal(i + 1)} ${seasons(p)}.`
                    : `${info.name} did not finish ${ordinal(i + 1)} in any of ${sims} simulated seasons.`,
              },
              p > 0 ? chance(p) : "<0.1%",
            ),
          ),
        ),
      ),
      h("p", { class: "fine" }, "The last three places go down."),
    );
  const ahead = d.fixtures.filter((f) => f.status === "scheduled" && f.p),
    swing = (f: ClubFixture) => [...(f.leverage ?? [])].sort((a, b) => Math.abs(b.swing) - Math.abs(a.swing))[0],
    big = ahead
      .filter((f) => swing(f))
      .sort((a, b) => Math.abs(swing(b)!.swing) - Math.abs(swing(a)!.swing))
      .slice(0, 4)
      .sort((a, b) => a.kickoff_utc.localeCompare(b.kickoff_utc));
  const mine = (f: ClubFixture) => (f.home === c.slug ? f.p! : [f.p![2], f.p![1], f.p![0]]),
    foe = (f: ClubFixture) => (f.home === c.slug ? f.away : f.home),
    wdl = (f: ClubFixture) => {
      const q = mine(f);
      return h(
        "span",
        { class: "wdl", role: "img", "aria-label": `Win ${chance(q[0])}, draw ${chance(q[1])}, lose ${chance(q[2])}` },
        ...(["home", "draw", "away"] as const).map((k, i) => h("i", { class: k, style: `flex:${f.p![i]}` })),
      );
    };
  const dock = h(
    "section",
    { class: "dock panel cut", "aria-labelledby": "m4" },
    h("h2", { id: "m4" }, "The matches that matter most"),
    big.length
      ? h(
          "ul",
          { class: "keym" },
          big.map((f) => {
            const v = swing(f)!;
            return h(
              "li",
              null,
              h(
                "a",
                { href: `/match/${f.id}` },
                h(
                  "span",
                  { class: "vs1" },
                  crest(foe(f), 28),
                  h("b", null, `${club(foe(f)).short_name}, ${f.home === c.slug ? "home" : "away"}`),
                  h("small", null, day(f.kickoff_utc)),
                ),
                wdl(f),
                h(
                  "span",
                  { class: "small" },
                  h(
                    "b",
                    null,
                    `${chance(mine(f)[0])} win`,
                    gap(ofFixture(f.id)?.[f.home === c.slug ? "home" : "away"]),
                    ".",
                  ),
                  ` ${EVENTS[v.event] ?? v.event} chance is ${(Math.abs(v.swing) * 100).toFixed(Math.abs(v.swing) < 0.1 ? 1 : 0)} points ${v.event === "relegation" ? "lower" : "higher"} after a win than after a defeat.`,
                ),
              ),
            );
          }),
        )
      : h(
          "p",
          { class: "dim" },
          "Not available: this forecast does not measure how much single matches swing the season.",
        ),
  );
  const people = [...d.players].sort(
      (a, b) => b.final_goals.mean - a.final_goals.mean || (b.minutes ?? 0) - (a.minutes ?? 0),
    ),
    open = (q: (typeof people)[number]) =>
      openPlayer({ name: q.player, slug: c.slug, photo: photoOf(d.photos, q.player, c.slug), season: q, next: d.next });
  const top = people
      .filter((q) => q.rated && q.rated[3] >= 0.5)
      .sort((a, b) => b.rated![0] - a.rated![0])
      .slice(0, 5),
    stars = top.length
      ? h(
          "section",
          { class: "panel cut stars" },
          h("h2", null, "Highest predicted ratings"),
          h(
            "ol",
            null,
            top.map((q) =>
              h(
                "li",
                null,
                h(
                  "button",
                  { class: "awr", type: "button", onclick: () => open(q) },
                  face(q.player, c.slug, photoOf(d.photos, q.player, c.slug), "face xs"),
                  h(
                    "span",
                    { class: "nm" },
                    h("b", null, q.player),
                    h("small", null, `7 or better in ${chance(q.rated![4])}`),
                  ),
                  h("span", { class: "rt" }, q.rated![0].toFixed(1)),
                ),
              ),
            ),
          ),
          h(
            "p",
            { class: "fine" },
            "Expected average rating over the matches left, and the share of his matches rated 7 or better. Only players expected in at least half of them.",
          ),
        )
      : null;
  const helped = people.some((q) => q.final_assists);
  const row = (q: (typeof people)[number]) =>
    h(
      "tr",
      null,
      h(
        "th",
        { scope: "row" },
        h(
          "button",
          { type: "button", onclick: () => open(q) },
          face(q.player, c.slug, photoOf(d.photos, q.player, c.slug), "face xs"),
          h("span", null, q.player, h("small", null, q.position ?? "position not available")),
        ),
      ),
      h(
        "td",
        { class: "rt" },
        h("b", null, q.rated ? q.rated[0].toFixed(1) : "n/a"),
        q.rated ? h("small", null, `${q.rated[1].toFixed(1)} to ${q.rated[2].toFixed(1)}`) : null,
      ),
      h("td", null, q.rated ? chance(q.rated[4]) : "n/a"),
      h("td", null, num(q.goals)),
      h("td", null, h("b", null, range(q.final_goals)), h("small", null, wide(q.final_goals))),
      helped
        ? h(
            "td",
            null,
            q.final_assists
              ? [h("b", null, range(q.final_assists)), h("small", null, wide(q.final_assists))]
              : "not available",
          )
        : null,
      h("td", null, prob(q.top_scorer)),
      pr ? h("td", null, q.best == null ? "not available" : chance(q.best)) : null,
    );
  const body = h("tbody", null, people.slice(0, 12).map(row)),
    all = h(
      "button",
      {
        class: "btn",
        type: "button",
        onclick: () => {
          body.replaceChildren(...people.map(row));
          all.remove();
        },
      },
      `Show all ${people.length} players`,
    );
  const awards = h("div");
  if (pr)
    void loadAwards().then((a) =>
      awards.append(
        clubAwards(a.awards, c.slug, d.photos, (name) => {
          const q = people.find((x) => x.player === name);
          if (q) open(q);
        }),
      ),
    );
  const rest = h(
    "section",
    { class: "report" },
    h(
      "div",
      { class: "wrap" },
      h("h2", { class: "big" }, "Players"),
      h(
        "p",
        { class: "lede" },
        `${helped ? "Goals and assists" : "Goals"} by the end of the season. The large range covers half of all simulations, the small one nine in ten. Top scorer: of the whole division. Rating: his expected average over the matches left, and under it the range of nine in ten of his matches. ${SCALE}${helped ? "" : " Assists are not available for the Championship."}`,
      ),
      h(
        "div",
        { class: "scroll" },
        h(
          "table",
          { class: "people" },
          h(
            "thead",
            null,
            h(
              "tr",
              null,
              [
                "Player",
                "Rating",
                "7 or better",
                "Goals now",
                "Final goals",
                ...(helped ? ["Final assists"] : []),
                "Top scorer",
                ...(pr ? ["Player of the season"] : []),
              ].map((t) => h("th", { scope: "col" }, t)),
            ),
          ),
          body,
        ),
      ),
      people.length > 12 ? all : null,
      pr
        ? [
            h("h2", { class: "big next" }, "In the race for the awards"),
            h(
              "p",
              { class: "lede" },
              "This club's best candidates: their place among all candidates, and their chance to win.",
            ),
            awards,
          ]
        : null,
      h("h2", { class: "big next" }, "Every match left ", tag("forecast")),
      h(
        "p",
        { class: "lede" },
        "None of these has been played. ",
        h("a", { href: "/fixtures?show=played" }, "See the real results so far"),
      ),
      h(
        "ul",
        { class: "fixlist" },
        ahead.map((f) => {
          const q = mine(f);
          return h(
            "li",
            null,
            h(
              "a",
              { href: `/match/${f.id}` },
              h("small", null, day(f.kickoff_utc)),
              crest(foe(f), 24),
              h("b", null, club(foe(f)).short_name),
              h("small", null, f.home === c.slug ? "home" : "away"),
              wdl(f),
              h("span", null, `${chance(q[0])} win, ${chance(q[1])} draw, ${chance(q[2])} lose`),
            ),
          );
        }),
      ),
    ),
  );
  const cell = h("div", {
    class: "cell",
    "data-motion-moment": "",
    role: "img",
    "aria-label": `Points after each matchweek, painted on the pitch: ${c.now.points} now, ${c.points.mean.toFixed(0)} expected at the end, ${c.points.p05} to ${c.points.p95} in nine of ten seasons.`,
  });
  s.app.append(
    h(
      "section",
      { class: "mv" },
      h("div", { class: "head-row" }, head, h("div", { class: "note" }, note)),
      h("div", { class: "col left" }, how, stars),
      cell,
      h("div", { class: "col right" }, places),
      dock,
    ),
    rest,
  );
  scrollTo(0, 0);

  let grass = old;
  if (world) {
    world.stadium.dress(col.field, col.ink, info.short_name);
    old?.end();
    grass = onGrass(
      s,
      world,
      cell,
      () => overhead(world, 60),
      () => grass?.paint(draw, false),
    );
    if (!document.body.classList.contains("ready")) {
      grass.paint(draw, false);
      await world.warm();
    }
    if (!alive()) {
      grass.end();
      return null;
    }
    grass.paint(draw);
    void grass.stand(c.slug, -25, -13, 20, false);
  } else flatPitch(cell, draw);
  document.body.classList.add("ready");
  wipe([head, how, places, dock]);
  if (old) slip(name);
  return grass;
}
