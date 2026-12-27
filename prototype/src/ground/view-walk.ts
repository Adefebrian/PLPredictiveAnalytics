/**
 * One possible season, day by day, on the grass. The same page stands at any moment of
 * it, also after the last whistle: "match by match" plays the days, "straight to the
 * end" opens on the final tables of the forecast, the same as on the page Tables, and
 * beside them on how one simulated season ends. With one club chosen, only that club's
 * matches stop the clock.
 */
import type { ClubForecast } from "../../../contracts/forecast.ts";
import { club, inLeague, loadBest, loadClub, loadDrawing, loadWalk, type BestMan, type Walk } from "../lib/data.ts";
import { clamp, h, reduced, svg, text, whenReduced } from "../lib/dom.ts";
import { chance, day as dayName, ordinal, prob, weight } from "../lib/format.ts";
import { resultOf, under } from "../lib/live.ts";
import { split } from "../../../docs/design/night/ink.ts";
import { crest, drawn, face, openPlayer, seg, slip, tag, twice, wipe } from "../ui/parts.ts";
import { createRun, href, matchHref, read, type Choice, type Live, type Now, type Run } from "../season/run.ts";
import { go } from "../lib/dom.ts";
import type { Shared, View } from "./index.ts";
import { createRace, type Race, type Says } from "./race.ts";
import { ASKS, askIn, BRIEF, TITLE, eventOf, type Ask } from "./table.ts";
import { placeOf } from "./view-tables.ts";

const date = (d: string) => dayName(`${d}T12:00:00Z`),
  time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
const WORD: Record<Ask, [string, string]> = { top: ["out", "champions"], up: ["out", "sure"], down: ["safe", "down"] };

export function walkView(s: Shared): View {
  let page: Awaited<ReturnType<typeof mount>> | null = null,
    turn = 0;
  return {
    enter: async () => {
      const c = read(),
        mine = ++turn;
      document.body.dataset.view = "walk";
      document.body.dataset.mode = c.mode;
      if (page && page.season === c.season) {
        page.choose(c);
        return;
      }
      page?.end();
      page = null;
      s.app.replaceChildren();
      const W = await loadWalk(c.season).catch(() => null);
      if (mine !== turn) return;
      if (!W) {
        if (c.season) {
          go(href({ ...c, season: 0 }), true);
          return;
        }
        s.app.append(
          h(
            "section",
            { class: "page" },
            h(
              "div",
              { class: "wrap" },
              h("h1", null, "No season to walk through"),
              h("p", { class: "lede" }, "The simulated seasons could not be read."),
            ),
          ),
        );
        document.body.classList.add("ready");
        return;
      }
      const made = await mount(s, W, c);
      if (mine !== turn) {
        made.end();
        return;
      }
      page = made;
    },
    leave: () => {
      turn++;
      page?.end();
      page = null;
      delete document.body.dataset.mode;
    },
  };
}

async function mount(s: Shared, W: Walk, first: Choice) {
  const { season, world } = s,
    R: Run = createRun(W),
    { M, D } = R,
    said = new Map(season.season.clubs.map((c) => [c.slug, c])),
    sims = season.season.simulations.toLocaleString("en-GB");
  let c = first,
    dead = false;
  let n = 0,
    live: Live | null = null,
    now: Now = R.table(0, null),
    d = 0,
    playing = false,
    pause = 0,
    armed = false,
    lg: 0 | 1 = 0,
    ask: Ask = "top",
    sel = -1,
    race: Race | null = null,
    release = () => {},
    raf = 0,
    last = 0;
  /** The day the real results end and the simulated ones begin. */ const upTo = date(season.season.data_through);
  const v = (slug: string, dd = d) => W.days[dd]!.v[R.ix.get(slug)!]!,
    mine = () => (c.club ? R.clubDays(c.club) : []),
    isMine = (i: number) => !!c.club && (M[i]!.h === c.club || M[i]!.a === c.club);
  /** A chance in this season, on a given day, as briefly as a table allows. */
  const say = (p: number, a: Ask = ask, dd = d) => (p <= 0 ? WORD[a][0] : p >= 1 ? WORD[a][1] : chance(p)),
    of = (slug: string, a: Ask, dd = d) => v(slug, dd)[a === "top" ? 4 : a === "down" ? 5 : 6]!;

  /* ---------- the page ---------- */
  const h1 = h("h1", null, "One simulated season"),
    sub = h("p", { class: "dim" }),
    another = h(
      "button",
      { class: "btn", type: "button", onclick: () => go(href({ ...c, season: (W.season + 1) % W.of, at: 0 })) },
      "New simulation",
    );
  /** The end as the forecast sees it, or as one simulated season has it. */ const fc = () =>
      c.mode === "end" && !!c.forecast,
    which = seg<"f" | "x">(
      "What is shown",
      [
        ["f", "Forecast"],
        ["x", "One example"],
      ],
      "f",
      (x) => go(href({ ...c, forecast: x === "f" })),
    ),
    title = h("header", { class: "title cut" }, h1, which, sub, another);
  /** The clubs of a league in the order of the forecast: the average final place, as on the page Tables. */ const order =
      ([0, 1] as const).map((l) =>
        inLeague(season, l ? "Championship" : "Premier League")
          .map((q) => ({ x: q.slug, m: placeOf(q).mean }))
          .sort((a, b) => a.m - b.m)
          .map((q) => q.x),
      ),
    spot = new Map(order.flatMap((L) => L.map((x, i) => [x, i + 1] as const)));
  const leagues = seg<"0" | "1">(
      "League on the grass",
      [
        ["0", "Premier League"],
        ["1", "Championship"],
      ],
      "0",
      (x) => look(+x as 0 | 1),
    ),
    asks = seg<Ask>(
      "Chance on the right",
      (Object.keys(ASKS) as Ask[]).map((a) => [a, askIn(a, 0)]),
      ask,
      (a) => {
        ask = a;
        all();
      },
    );
  const key = h("p", { class: "claim" }),
    note = h("div", { class: "note" }, h("div", { class: "grp" }, leagues, asks), key);
  const heads = h("div", { class: "heads", "aria-hidden": "true" }),
    turf = h("div", {
      class: "grassbox",
      "data-motion-moment": "",
      role: "img",
      "aria-label": "The league table of this simulated season",
    }),
    cell = h("div", { class: "cell" }, heads, turf);
  const card = h("section", { class: "panel cut card", "aria-label": "Chosen match" }),
    dayBox = h("section", { class: "panel cut dayl" }),
    left = h("div", { class: "col left" }, card, dayBox),
    right = h("div", { class: "col right" });
  const btn = (label: string, f: () => void, cls = "") =>
    h("button", { class: `btn${cls}`, type: "button", onclick: f }, label);
  const playB = btn("Play", () => toggle(), " solid"),
    nextM = btn("Next match", () => step("match")),
    nextD = btn("Next day", () => step("day")),
    endB = btn("Skip to the end", () => go(href({ ...c, mode: "end" })), " far");
  const rates = seg<"1" | "2" | "3">(
    "Speed",
    [
      ["1", "1×"],
      ["2", "2×"],
      ["3", "3×"],
    ],
    String(s.rate ?? 1) as "1",
    (x) => {
      s.rate = +x;
    },
  );
  const most = Math.max(...W.days.map((q, i) => (i ? q.played - W.days[i - 1]!.played : 0))),
    bars = h(
      "div",
      { class: "bars", "aria-hidden": "true" },
      W.days.slice(1).map((q, i) => h("i", { style: `--n:${((q.played - W.days[i]!.played) / most).toFixed(3)}` })),
    ),
    months = h("div", { class: "months", "aria-hidden": "true" }),
    range = h("input", {
      "data-jal-layer": "",
      type: "range",
      min: 0,
      max: D,
      step: 1,
      value: 0,
      "aria-label": "Match day",
    }) as HTMLInputElement,
    when = h("output", { class: "when" });
  let mth = "";
  months.style.gridTemplateColumns = `repeat(${D}, minmax(0, 1fr))`;
  W.days.slice(1).forEach((q, i) => {
    const m = new Date(`${q.date}T12:00:00Z`).toLocaleDateString("en-GB", { month: "short" });
    if (m !== mth) {
      mth = m;
      if (D - i > 3) months.append(h("span", { "data-from": i + 1 }, m));
    }
  });
  [...months.children].forEach((e, k, all) => {
    (e as HTMLElement).style.gridColumn =
      `${(e as HTMLElement).dataset.from} / ${(all[k + 1] as HTMLElement | undefined)?.dataset.from ?? D + 1}`;
  }); // each name keeps to its own month
  const cal = h("div", { class: "cal" }, bars, months, range),
    dock = h(
      "section",
      { class: "dock panel cut", "data-jal-layer": "", "aria-label": "Season controls" },
      h("div", { class: "tools flat" }, h("div", { class: "grp steps" }, playB, nextM, nextD, endB), rates, when, cal),
    );
  const mv = h("section", { class: "mv walk" }, h("div", { class: "head-row" }, title, note), left, cell, right, dock),
    below = h("section", { class: "report ending", hidden: true });
  s.app.append(mv, below);

  /* ---------- one match, chosen ---------- */
  const people = (i: number, m: number) => {
    const x = M[i]!;
    return ([0, 1] as const).map((side) =>
      x.g
        .filter((g) => g[1] === side && g[0] <= m)
        .map((g) => `${W.players[g[2]]} ${Math.ceil(g[0])}'${g[3] >= 0 ? ` (${W.players[g[3]]})` : ""}`),
    );
  };
  const scoreOf = (i: number): [number, number] | null =>
    i < n ? M[i]!.s : live && i < live.to ? R.at(M[i]!, live.m) : null;
  /** The man of the match of every finished match, read a day ahead so that he is there at the whistle. */
  const bests: (BestMan | null | undefined)[] = [],
    asked = new Set<number>(),
    dayAt = (i: number) => W.days.findIndex((q) => q.played > i);
  const ask3 = (dd: number): Promise<void> | undefined => {
    if (dd < 1 || dd > D || asked.has(dd)) return;
    asked.add(dd);
    const [a, b] = R.span(dd);
    return loadBest(W.season, a, b)
      .then((list) => {
        if (dead) return;
        list.forEach((x, k) => {
          bests[a + k] = x;
        });
        if (!live && c.mode === "walk" && card.isConnected) {
          drawCard();
          drawDay();
        }
      })
      .catch(() => {
        asked.delete(dd);
      });
  };
  const manOf = (i: number) => {
    const b = bests[i];
    if (i >= n || !b) return null;
    const x = M[i]!,
      slug = b.side ? x.a : x.h,
      times = (k: 2 | 3) => x.g.filter((g) => W.players[g[k]] === b.player && g[1] === b.side).length,
      did = [
        [times(2), "goal"],
        [times(3), "assist"],
      ]
        .filter(([q]) => q)
        .map(([q, w]) => `${q} ${w}${q === 1 ? "" : "s"}`)
        .join(", ");
    return h(
      "button",
      {
        class: "motm",
        type: "button",
        onclick: () =>
          void loadClub(slug).then((q) =>
            openPlayer({
              name: b.player,
              slug,
              photo: b.photo ?? undefined,
              season: q.players.find((p) => p.player === b.player),
            }),
          ),
      },
      face(b.player, slug, b.photo ?? undefined, "face sm"),
      h(
        "span",
        null,
        h("small", null, "Man of the match"),
        h("b", null, b.player),
        h("small", null, [club(slug).short_name, did].filter(Boolean).join(", ")),
      ),
      h("strong", { "aria-label": `rating ${b.rating.toFixed(1)}` }, b.rating.toFixed(1)),
    );
  };
  /** What really happened, where the forecast that is shown was made before the match. */
  const real = (x: Walk["matches"][number]) => {
    const r = resultOf(x.id);
    return r && h("p", { class: "fine real" }, tag("real"), " ", h("strong", null, `${r.home}-${r.away}`));
  };
  /** The last match of the day that has just ended, shown until the next one starts. */ let whistle = -1;
  const drawCard = () => {
    const i =
        sel >= 0
          ? sel
          : whistle >= 0
            ? whistle
            : c.club
              ? (mine().find((q) => q.i >= n)?.i ?? mine().at(-1)!.i)
              : Math.min(n, M.length - 1),
      x = M[i]!,
      sc = scoreOf(i),
      on = !!live && i >= n && i < live.to,
      goals = people(i, i < n ? 99 : on ? live!.m : -1),
      row = (slug: string, k: 0 | 1) =>
        h(
          "div",
          { class: "side" },
          crest(slug, 26),
          h("b", null, club(slug).name),
          h("strong", null, sc ? String(sc[k]) : ""),
          goals[k]!.length ? h("small", null, goals[k]!.join(", ")) : null,
        );
    card.dataset.i = String(i);
    card.replaceChildren(
      h(
        "h2",
        null,
        on
          ? `${Math.min(90, Math.ceil(live!.m))} minutes played`
          : i < n
            ? "Simulated result"
            : c.club && i === mine().find((q) => q.i >= n)?.i
              ? `${club(c.club).short_name} play next`
              : "Still to play",
        h("small", null, `${date(x.k.slice(0, 10))}, ${time.format(new Date(x.k))}`),
      ),
      row(x.h, 0),
      row(x.a, 1),
      real(x) ?? "",
      manOf(i) ?? "",
      h("p", { class: "fine said" }, "What the forecast says"),
      under(
        drawn(
          split(
            { home: x.p[0], draw: x.p[1], away: x.p[2] },
            { home: `${club(x.h).short_name}`, draw: "Draw", away: `${club(x.a).short_name}` },
          ),
        ),
        x.id,
      ),
      h(
        "div",
        { class: "grp" },
        h("a", { class: "btn", href: matchHref(x.id, here()) }, "Watch in 3D"),
        h("a", { class: "btn", href: matchHref(x.id, here(), "2d") }, "2D"),
        h("a", { class: "btn", href: matchHref(x.id, here(), "report") }, "Report"),
      ),
    );
    if (i < n && !(i in bests)) void ask3(dayAt(i));
    // setting up a match takes the server some seconds, so it starts as soon as somebody stops at one
    clearTimeout(soon);
    if (!playing && c.mode === "walk")
      soon = window.setTimeout(() => void loadDrawing(x.id, 0, W.season).catch(() => null), 600);
  };
  let soon = 0;
  const here = (): Choice => ({ ...c, at: n });

  /* ---------- the matches of the day, or of the club ---------- */
  const lines = new Map<number, { el: HTMLElement; mid: HTMLElement; man?: HTMLElement }>();
  const line = (i: number) => {
    const x = M[i]!,
      mid = h("b", { class: "sc" }),
      man = h("small", { class: "bm" }),
      el = h(
        "button",
        {
          type: "button",
          class: "ml",
          onclick: () => {
            sel = sel === i ? -1 : i;
            all(true);
          },
        },
        h("span", { class: "r" }, club(x.h).short_name),
        crest(x.h, 18),
        mid,
        crest(x.a, 18),
        h("span", null, club(x.a).short_name),
        man,
      );
    lines.set(i, { el, mid, man });
    return h("li", null, el);
  };
  /** The club's own matches, told from its side. */
  const ownLine = (q: { d: number; i: number }) => {
    const x = M[q.i]!,
      atHome = x.h === c.club,
      foe = atHome ? x.a : x.h,
      mid = h("b", { class: "sc" }),
      el = h(
        "button",
        {
          type: "button",
          class: "ml",
          onclick: () => {
            sel = sel === q.i ? -1 : q.i;
            all(true);
          },
        },
        h("small", null, date(W.days[q.d]!.date)),
        crest(foe, 18),
        h("span", null, atHome ? null : h("small", null, "at\u00a0"), club(foe).short_name),
        h("small", { class: "wl" }),
        mid,
      );
    lines.set(q.i, { el, mid });
    return h("li", null, el);
  };
  let listed = "";
  const drawDay = () => {
    const dd =
        live || n >= M.length
          ? n >= M.length && !live
            ? D
            : R.nextDay(n)
          : n === W.days[d]!.played && d && !pause && !fresh
            ? d
            : R.nextDay(n),
      id = `${c.club}|${c.club ? "" : dd}`;
    if (c.club) {
      if (id !== listed) {
        listed = id;
        lines.clear();
        dayBox.replaceChildren(
          h("h2", null, `${club(c.club).short_name}, every match left`),
          h("ul", { class: "mlist dated" }, mine().map(ownLine)),
        );
      }
    } else if (id !== listed) {
      listed = id;
      lines.clear();
      const [a, b] = R.span(dd),
        box: HTMLElement[] = [];
      for (let i = a; i < b;) {
        const e = R.together(i),
          k = M[i]!.k,
          ul = h("ul", { class: "mlist" });
        for (; i < e; i++) ul.append(line(i));
        box.push(h("h3", null, time.format(new Date(k))), ul);
      }
      dayBox.replaceChildren(
        h("h2", null, date(W.days[dd]!.date), h("small", null, `match day ${dd} of ${D}`)),
        ...box,
      );
      left.scrollTop = 0;
    }
    for (const [i, l] of lines) {
      const sc = scoreOf(i),
        on = !!live && i >= n && i < live.to;
      const own = c.club ? M[i]!.a === c.club : false,
        us = sc?.[own ? 1 : 0],
        them = sc?.[own ? 0 : 1];
      text(l.mid, sc ? (c.club ? `${us}-${them}` : `${sc[0]}-${sc[1]}`) : c.club ? "" : "v");
      const wl = l.el.querySelector(".wl");
      if (wl) text(wl, i < n && sc ? (us! > them! ? "won" : us! < them! ? "lost" : "drew") : "");
      if (l.man) text(l.man, i < n && bests[i] ? `${bests[i]!.player} ${bests[i]!.rating.toFixed(1)}` : "");
      l.el.className = `ml${on ? " on" : i < n ? " done" : ""}`;
      l.el.setAttribute("aria-pressed", String(i === sel));
    }
  };
  /** Straight after a day its results stay up until the next one starts. */ let fresh = true;

  /* ---------- beside the table ---------- */
  const seasonBox = () =>
    W.standin
      ? [h("p", { class: "claim stand" }, "The results of this simulation are drawn from the chances of each match.")]
      : [];
  const arrow = (a: number, b: number) => (a === b ? `stay ${ordinal(b)}` : `${ordinal(a)} to ${ordinal(b)}`);
  const movers = () => {
    if (!d)
      return h(
        "section",
        { class: "panel cut" },
        h("h2", null, "Before the first match"),
        h(
          "p",
          { class: "fine" },
          `The tables start from the real results up to ${upTo}. Every result after that is simulated. The bright numbers follow this simulation. The dim numbers are the forecast and stay the same.`,
        ),
      );
    const v2 = W.slugs
      .map((x) => ({ x, a: of(x, ask, d - 1), b: of(x, ask), p: v(x, d - 1)[0]!, q: v(x)[0]! }))
      .filter((m) => say(m.a, ask, d - 1) !== say(m.b) || m.p !== m.q)
      .sort((x, y) => Math.abs(y.b - y.a) - Math.abs(x.b - x.a))
      .slice(0, 6);
    return h(
      "section",
      { class: "panel cut" },
      h("h2", null, `Changed most on ${date(W.days[d]!.date)}`),
      v2.length ? null : h("p", { class: "dim" }, "Nothing moved."),
      h(
        "ul",
        { class: "moves" },
        v2.map((m) =>
          h(
            "li",
            null,
            crest(m.x, 22),
            h("b", null, club(m.x).short_name),
            h("small", null, arrow(m.p, m.q)),
            h("span", null, `${say(m.a, ask, d - 1)} to `, h("strong", null, say(m.b))),
          ),
        ),
      ),
      h("p", { class: "fine" }, `${ASKS[ask].label}: chance after this day, against the day before.`),
    );
  };
  const stands = (slug: string) => {
    const i = R.ix.get(slug)!,
      f = said.get(slug)!.points.mean.toFixed(0);
    return `${ordinal(now.place[i]!)} with ${now.pts[i]} points. ${n >= M.length && !live ? `Forecast ${f}.` : `Heading for ${v(slug)[7]!.toFixed(0)}, forecast ${f}.`}`;
  };
  const clubBox = (slug: string) => {
    const f = said.get(slug)!,
      pr = f.competition === "Premier League",
      row = (label: string, a: Ask, q: ClubForecast["events"]["title"] | undefined) => {
        const p = of(slug, a);
        return twice(label, [p, say(p, a)], [weight(q), prob(q)]);
      };
    return h(
      "section",
      { class: "panel cut clubp" },
      h(
        "div",
        { class: "id" },
        crest(slug, 38),
        h("div", null, h("h2", null, h("mark", null, club(slug).short_name)), h("p", { class: "dim" }, stands(slug))),
      ),
      h(
        "div",
        { class: "dots" },
        h(
          "div",
          { class: "cap" },
          h("span", null),
          h("b", null, h("i", { class: "now" }), "Simulated"),
          h("b", { class: "was" }, h("i", { class: "then" }), "Forecast"),
        ),
        row("Champions", "top", f.events.title),
        row(pr ? "Top four" : "Promoted", "up", pr ? f.events.top4 : f.events.promotion),
        row("Relegated", "down", f.events.relegation),
      ),
      h("h3", null, "Points, against the forecast"),
      pointsPlot(slug, f),
      h("h3", null, "Chances after each day"),
      chancePlot(slug, pr),
    );
  };
  /** Points so far on top of the middle half of the forecast, one step per match of the club. */
  const pointsPlot = (slug: string, f: ClubForecast) => {
    const T = f.trajectory,
      G = T.length - 1,
      lo = T[0]!.p25,
      hi = Math.max(f.points.p75, v(slug, D)[1]!) + 3,
      X = (k: number) => (k / G) * 190,
      Y = (p: number) => 74 - ((p - lo) / (hi - lo)) * 70,
      i = R.ix.get(slug)!,
      own = R.clubDays(slug).filter((q) => q.i < n),
      pts = [f.now.points, ...own.map((q) => W.days[q.d]!.v[i]![1]!)],
      up = T.map((t, k) => `${X(k).toFixed(1)},${Y(t.p75).toFixed(1)}`),
      dn = T.map((t, k) => `${X(k).toFixed(1)},${Y(t.p25).toFixed(1)}`).reverse(),
      end = pts.length - 1,
      y = Y(pts[end]!);
    return svg(
      "svg",
      {
        class: "plot",
        "data-jal-layer": "",
        viewBox: "-5 -4 247 90",
        role: "img",
        "aria-label": `${pts[end]} points after ${end} more matches; the middle half of the forecast ends between ${f.points.p25} and ${f.points.p75}`,
      },
      svg("polygon", { points: [...up, ...dn].join(" "), class: "band" }),
      svg("polyline", { points: pts.map((p, k) => `${X(k).toFixed(1)},${Y(p).toFixed(1)}`).join(" "), class: "mine" }),
      svg("circle", { cx: X(end), cy: y, r: 2.6, class: "dot" }),
      svg("text", { x: Math.min(196, X(end) + 6), y: clamp((y + 4) / 80) * 80, class: "now" }, String(pts[end])),
      end < G - 3
        ? svg("text", { x: 240, "text-anchor": "end", y: Y(f.points.p50) + 4 }, `${f.points.p25} to ${f.points.p75}`)
        : null,
    );
  };
  const chancePlot = (slug: string, pr: boolean) => {
    const all4 = (["top", "up", "down"] as const).flatMap((a) =>
        Array.from({ length: d + 1 }, (_, k) => of(slug, a, k)),
      ),
      most4 = Math.max(...all4),
      roof = [0.1, 0.25, 0.5, 1].find((x) => most4 <= x) ?? 1,
      X = (k: number) => 26 + (k / D) * 146,
      Y = (p: number) => 72 - (p / roof) * 64,
      L: [Ask, string, string][] = [
        ["top", "Title", "l-top"],
        ["up", pr ? "Top four" : "Up", "l-up"],
        ["down", "Down", "l-down"],
      ],
      tags = L.map(([a, name, cls]) => ({ name, cls, y: Y(of(slug, a)) + 4 })).sort((a, b) => a.y - b.y);
    tags.forEach((t, k) => {
      if (k) t.y = Math.max(t.y, tags[k - 1]!.y + 11);
    });
    for (let k = tags.length - 1, m = 78; k >= 0; k--) {
      tags[k]!.y = Math.min(tags[k]!.y, m);
      m = tags[k]!.y - 11;
    }
    return svg(
      "svg",
      {
        class: "plot",
        "data-jal-layer": "",
        viewBox: "-5 -4 247 90",
        role: "img",
        "aria-label": L.map(([a, name]) => `${name} ${say(of(slug, a), a)}`).join(", "),
      },
      svg("path", { d: "M26 8H172M26 40H172M26 72H172", class: "grid" }),
      svg("text", { x: 0, y: 12 }, `${roof * 100}%`),
      svg("text", { x: 0, y: 76 }, "0"),
      ...L.map(([a, , cls]) =>
        svg("polyline", {
          class: cls,
          points: Array.from({ length: d + 1 }, (_, k) => `${X(k).toFixed(1)},${Y(of(slug, a, k)).toFixed(1)}`).join(
            " ",
          ),
        }),
      ),
      ...tags.map((t) => svg("text", { x: X(d) + 6, y: t.y, class: t.cls }, t.name)),
    );
  };
  const elsewhere = () => {
    const own = c.club!,
      L = R.league.get(own)!,
      dd = n ? Math.max(1, d) : 1,
      [a, b] = R.span(dd),
      rest = Array.from({ length: b - a }, (_, k) => a + k).filter((i) => !isMine(i)),
      near = rest.filter((i) => M[i]!.c === L),
      far = rest.length - near.length;
    return h(
      "section",
      { class: "panel cut" },
      h("h2", null, d ? `Also on ${date(W.days[dd]!.date)}` : "The rest of each day"),
      d
        ? h(
            "ul",
            { class: "also" },
            near.map((i) =>
              h(
                "li",
                null,
                h(
                  "a",
                  { href: matchHref(M[i]!.id, here()) },
                  `${club(M[i]!.h).short_name} `,
                  h("b", null, `${M[i]!.s[0]}-${M[i]!.s[1]}`),
                  ` ${club(M[i]!.a).short_name}`,
                ),
              ),
            ),
          )
        : null,
      h(
        "p",
        { class: "fine" },
        d
          ? `${near.length ? "" : "No other match in this league. "}${far ? `${far} more in the ${L ? "Premier League" : "Championship"}.` : ""}`
          : "The other results arrive here after every match day.",
      ),
    );
  };

  /* ---------- after the last whistle ---------- */
  /** Who wins this one, beside how often that happens and who wins most often: a reader who comes from the tables sees at once why the two differ. */
  const verdict = (): Node[] => {
    const L = W.slugs.filter((x) => R.league.get(x) === lg),
      won = L.find((x) => v(x, D)[0] === 1)!,
      chance = (x: string) => said.get(x)!.events.title,
      first = [...L].sort((a, b) => chance(b) - chance(a))[0]!,
      name = (x: string) => club(x).short_name;
    return [
      h("strong", null, `${name(won)} win this example.`),
      document.createTextNode(
        ` Title chances in the forecast: ${[...new Set([first, won])].map((x) => `${name(x)} ${prob(chance(x))}`).join(", ")}.`,
      ),
    ];
  };
  /** What the forecast says about the end, in the panels beside its table. */
  const foretell = () => {
    const F = (x: string) => said.get(x)!,
      by = (l: 0 | 1, e: "title" | "promotion" | "playoff_winner" | "relegation", k: number, not: string[] = []) =>
        order[l]!.filter((x) => !not.includes(x))
          .sort((a, b) => weight(F(b).events[e]) - weight(F(a).events[e]))
          .slice(0, k),
      row = (label: string, x: string, e: "title" | "promotion" | "playoff_winner" | "relegation") =>
        h(
          "li",
          null,
          h(
            "a",
            { href: `/club/${x}` },
            crest(x, 20),
            h("b", null, club(x).short_name),
            h("small", null, label),
            h("em", null, prob(F(x).events[e])),
          ),
        ),
      block = (name: string, rows: Node[]) =>
        h(
          "section",
          { class: "panel cut" },
          h("h2", null, name, h("small", null, "highest chances")),
          h("ul", { class: "outs" }, rows),
        );
    const own = (x: string) => {
      const f = F(x),
        pr = f.competition === "Premier League",
        at = placeOf(f),
        one = (label: string, q: ClubForecast["events"]["title"] | undefined) =>
          h("li", null, h("span", null, label), h("b", null, prob(q)));
      return h(
        "section",
        { class: "panel cut clubp" },
        h(
          "div",
          { class: "id" },
          crest(x, 38),
          h(
            "div",
            null,
            h("h2", null, h("mark", null, club(x).short_name)),
            h(
              "p",
              { class: "dim" },
              `${ordinal(spot.get(x)!)} in the forecast table, with ${f.points.mean.toFixed(1)} points expected.`,
            ),
          ),
        ),
        h(
          "ul",
          { class: "endodds" },
          one("Champions", f.events.title),
          one(pr ? "Top four" : "Promoted", pr ? f.events.top4 : f.events.promotion),
          one("Relegated", f.events.relegation),
        ),
        h(
          "p",
          { class: "fine" },
          `In 9 of 10 simulated seasons they end between ${ordinal(at.low)} and ${ordinal(at.high)}, with ${f.points.p05} to ${f.points.p95} points.`,
        ),
      );
    };
    const top = by(0, "title", 2),
      top2 = by(1, "promotion", 2),
      won = W.slugs.find((x) => R.league.get(x) === lg && v(x, D)[0] === 1)!,
      first = by(lg, "title", 1)[0]!;
    left.replaceChildren(
      ...(c.club ? [own(c.club)] : []),
      block("Premier League", [
        ...top.map((x) => row("Champions", x, "title")),
        ...by(0, "relegation", 3).map((x) => row("Relegated", x, "relegation")),
      ]),
      block("Championship", [
        row("Champions", by(1, "title", 1)[0]!, "title"),
        ...top2.map((x) => row("Promoted", x, "promotion")),
        row("Via play-offs", by(1, "playoff_winner", 1)[0]!, "playoff_winner"),
        ...by(1, "relegation", 3).map((x) => row("Relegated", x, "relegation")),
      ]),
    );
    right.replaceChildren(
      h(
        "section",
        { class: "panel cut" },
        h("h2", null, "How to read this"),
        h(
          "p",
          { class: "fine" },
          `This is the average of ${sims} simulated seasons, the same table as under Tables. Clubs are ordered by their average final place.`,
        ),
        h("a", { class: "btn", href: "/tables" }, "Full tables"),
      ),
      h(
        "section",
        { class: "panel cut" },
        h("h2", null, "One season can differ"),
        h(
          "p",
          { class: "fine" },
          `${club(first).short_name} win ${lg ? "the Championship" : "the league"} in ${prob(said.get(first)!.events.title)} of the simulated seasons, not in all of them.${won === first ? "" : ` In example ${W.season + 1}, ${club(won).short_name} win it. That happens in ${prob(said.get(won)!.events.title)}.`}`,
        ),
        h("a", { class: "btn", href: href({ ...c, forecast: false }) }, "See one example"),
      ),
      h(
        "section",
        { class: "panel cut" },
        h("h2", null, "Goals and assists"),
        h("p", { class: "fine" }, "Who is likely to finish as top scorer and top provider."),
        h("a", { class: "btn", href: "/awards" }, "Awards"),
      ),
    );
    below.hidden = true;
    delete below.dataset.of;
  };
  const finish = () => {
    if (fc()) {
      foretell();
      return;
    }
    const place = (lgq: 0 | 1, k: number) => {
        const L = W.slugs.filter((x) => R.league.get(x) === lgq);
        return L.find((x) => v(x, D)[0] === (k < 0 ? L.length + 1 + k : k))!;
      },
      o = W.outcome,
      row = (label: string, slug: string, p: string) =>
        h(
          "li",
          null,
          h(
            "a",
            { href: `/club/${slug}` },
            crest(slug, 20),
            h("b", null, club(slug).short_name),
            h("small", null, label),
            h("em", null, p),
          ),
        );
    const F = (x: string) => said.get(x)!.events,
      two = o.promoted.slice(0, 2),
      third = o.promoted[2]!,
      block = (name: string, rows: Node[]) =>
        h(
          "section",
          { class: "panel cut" },
          h("h2", null, name, h("small", null, "chance in the forecast")),
          h("ul", { class: "outs" }, rows),
        );
    left.replaceChildren(
      ...(c.club ? [clubEnd(c.club)] : []),
      block("Premier League", [
        row("Champions", place(0, 1), prob(F(place(0, 1)).title)),
        ...[-3, -2, -1].map((k) => row("Relegated", place(0, k), prob(F(place(0, k)).relegation))),
      ]),
      block("Championship", [
        row("Champions", two[0]!, prob(F(two[0]!).title)),
        row("Promoted", two[1]!, prob(F(two[1]!).promotion)),
        row("Via play-offs", third, prob(F(third).playoff_winner)),
        ...[-3, -2, -1].map((k) => row("Relegated", place(1, k), prob(F(place(1, k)).relegation))),
      ]),
    );
    const NAMES = ["5th against 8th", "6th against 7th", "Semi-final", "Semi-final", "Final"],
      tie = (t: Walk["playoffs"][number], i: number) => {
        const g = (x: string) => t.legs.map((l) => (l.home === x ? l.score.home : l.score.away));
        return h(
          "li",
          { class: i === 4 ? "last" : "" },
          h(
            "small",
            null,
            `${NAMES[i]}${t.decided_by === "90 minutes" ? "" : t.decided_by === "penalties" ? ", on penalties" : ", extra time"}`,
          ),
          ...[t.home, t.away].map((x) =>
            h(
              "div",
              { class: t.winner === x ? "won" : "" },
              crest(x, 18),
              h("span", null, club(x).short_name),
              ...g(x).map((k) => h("b", null, String(k))),
            ),
          ),
        );
      };
    const board = (name: string, v3: Walk["scorers"], word: string) => {
      const L = v3.filter((x) => x.competition === (lg ? "Championship" : "Premier League")).slice(0, 5);
      return h(
        "section",
        { class: "panel cut" },
        h("h2", null, name, h("small", null, word)),
        L.length
          ? h(
              "ol",
              { class: "lead" },
              L.map((x) => h("li", null, crest(x.club, 18), h("span", null, x.player), h("b", null, String(x.n)))),
            )
          : h("p", { class: "fine" }, "Not available: no assist record exists for the Championship."),
      );
    };
    right.replaceChildren(
      h(
        "section",
        { class: "panel cut" },
        h("h2", null, "Play-offs"),
        h("ol", { class: "ties" }, W.playoffs.map(tie)),
        h("a", { class: "btn", href: `/play-offs?season=${W.season}` }, "See it on the pitch"),
      ),
      board(`Top scorer, ${lg ? "Championship" : "Premier League"}`, W.scorers, "goals"),
      board("Most assists", W.assists, "assists"),
      h(
        "p",
        { class: "claim" },
        "Goals and assists of this simulation only. What each player is expected to reach is under ",
        h("a", { href: "/awards" }, "Awards"),
        ".",
      ),
      ...seasonBox(),
    );
    below.hidden = false;
    if (below.dataset.of === `${W.season}|${c.club}`) return;
    below.dataset.of = `${W.season}|${c.club}`;
    const tb = (name: string, l: 0 | 1) =>
      h(
        "div",
        { class: "scroll" },
        h(
          "table",
          { class: "final" },
          h("caption", null, name),
          h(
            "thead",
            null,
            h(
              "tr",
              null,
              ["", "Club", "Goals", "Points", "Expected"].map((t) => h("th", { scope: "col" }, t)),
            ),
          ),
          h(
            "tbody",
            null,
            W.slugs
              .filter((x) => R.league.get(x) === l)
              .sort((a, b) => v(a, D)[0]! - v(b, D)[0]!)
              .map((x) => {
                const q = v(x, D),
                  g = q[2]! - q[3]!,
                  k = q[0]!;
                return h(
                  "tr",
                  { class: `${(l ? [2, 8, 21] : [4, 17]).includes(k) ? "cutb" : ""}${x === c.club ? " me" : ""}` },
                  h("td", null, String(k)),
                  h(
                    "th",
                    { scope: "row" },
                    h("a", { href: href({ ...c, mode: "walk", club: x, at: 0 }) }, crest(x, 20), club(x).name),
                  ),
                  h("td", null, `${g > 0 ? "+" : ""}${g}`),
                  h("td", null, h("b", null, String(q[1]))),
                  h("td", null, said.get(x)!.points.mean.toFixed(0)),
                );
              }),
          ),
        ),
      );
    const told = new Map<number, HTMLElement>(),
      put = (i: number) => {
        const el = told.get(i),
          b = bests[i];
        if (el && b) text(el, `${b.player} ${b.rating.toFixed(1)}`);
      },
      tell = (i: number) => {
        const el = h("small", { class: "bm" });
        told.set(i, el);
        put(i);
        return el;
      };
    void (async () => {
      for (let a = 0; a < M.length && !dead; a += 60) {
        const v6 = await loadBest(W.season, a, Math.min(M.length, a + 60)).catch(() => []);
        v6.forEach((x, k) => {
          bests[a + k] = x;
          put(a + k);
        });
      }
    })();
    const list = h("div", { class: "every" }),
      fill = (which: string) =>
        list.replaceChildren(
          ...W.days.slice(1).flatMap((q, k) => {
            const [a, b] = R.span(k + 1),
              v4 = Array.from({ length: b - a }, (_, z) => a + z).filter((i) =>
                which === "club" ? isMine(i) : which === "all" || String(M[i]!.c) === which,
              );
            return v4.length
              ? [
                  h(
                    "section",
                    null,
                    h("h3", null, date(q.date)),
                    h(
                      "ul",
                      { class: "mlist" },
                      v4.map((i) => {
                        const x = M[i]!;
                        return h(
                          "li",
                          null,
                          h(
                            "a",
                            { class: "ml done", href: matchHref(x.id, { ...c, at: M.length }) },
                            h("span", { class: "r" }, club(x.h).short_name),
                            crest(x.h, 18),
                            h("b", { class: "sc" }, `${x.s[0]}-${x.s[1]}`),
                            crest(x.a, 18),
                            h("span", null, club(x.a).short_name),
                            tell(i),
                          ),
                        );
                      }),
                    ),
                  ),
                ]
              : [];
          }),
        );
    const start = c.club ? "club" : "0";
    fill(start);
    below.replaceChildren(
      h(
        "div",
        { class: "wrap" },
        h("h2", { class: "big" }, "Final tables of this simulation"),
        h(
          "p",
          { class: "lede" },
          "One example, not the forecast. The last column shows the points each club is expected to get. ",
          h("a", { href: "/tables" }, "See the forecast tables"),
          ".",
        ),
        h("div", { class: "twot" }, tb("Premier League", 0), tb("Championship", 1)),
        h("h2", { class: "big next" }, "Every match of this simulation"),
        h(
          "p",
          { class: "lede" },
          "Open any match in 3D, in 2D or as a report. It ends in the score shown here. Under each score: the man of the match and his rating.",
        ),
        seg(
          "Matches",
          [
            ...(c.club ? [["club", club(c.club).short_name] as [string, string]] : []),
            ["0", "Premier League"],
            ["1", "Championship"],
            ["all", "Both"],
          ],
          start,
          fill,
        ),
        list,
      ),
    );
  };
  const clubEnd = (slug: string) => clubBox(slug);

  /* ---------- keeping it all in step ---------- */
  const drawHeads = () => {
    if (!race || !world) return;
    const q = race.heads(lg),
      z = turf.getBoundingClientRect().left - s.stage.getBoundingClientRect().left,
      x = (k: number) => k - z;
    heads.replaceChildren(
      h("span", { style: `width:${Math.max(0, x(q.points)).toFixed(0)}px` }, "Points"),
      h(
        "span",
        { style: `width:${(q.now - q.points).toFixed(0)}px` },
        n >= M.length && !live && !fc() ? "Ends as" : (innerWidth <= 700 ? BRIEF : TITLE)[ask][lg],
      ),
      ...(q.then
        ? [
            h(
              "span",
              { style: `width:${(q.then - q.now).toFixed(0)}px`, class: "dim" },
              fc() ? (innerWidth <= 700 ? "Range" : "Points range") : n >= M.length && !live ? "Expected" : "Forecast",
            ),
          ]
        : []),
    );
  };
  /** What a club's last place means. */ const ending = (x: string, p: number, l: 0 | 1) =>
    p === 1
      ? "Champions"
      : p > (l ? 21 : 17)
        ? "Relegated"
        : l
          ? W.outcome.promoted.includes(x)
            ? "Promoted"
            : p <= 8
              ? "Play-offs"
              : ""
          : p <= 4
            ? "Top four"
            : "";
  let shownSig = "";
  const drawTable = (instant = false) => {
    now = R.table(n, live);
    const over = n >= M.length && !live,
      says = new Map<string, Says>();
    if (fc())
      for (const [x, place] of spot) {
        const f = said.get(x)!,
          q = eventOf(f, ask);
        says.set(x, {
          place,
          points: f.points.mean.toFixed(1),
          now: prob(q),
          then: `${f.points.p05} to ${f.points.p95}`,
          p: weight(q),
          tone: place > (R.league.get(x) ? 21 : 17) ? "low" : "",
        });
      }
    else
      W.slugs.forEach((x, i) => {
        const p = now.place[i]!,
          l = R.league.get(x)!,
          last3 = p > (l ? 21 : 17),
          q = of(x, ask);
        says.set(x, {
          place: p,
          points: now.pts[i]!,
          now: over ? ending(x, p, l) : say(q),
          then: over ? said.get(x)!.points.mean.toFixed(0) : prob(eventOf(said.get(x)!, ask)),
          p: over ? null : q,
          tone: last3 ? "low" : over && (p === 1 || W.outcome.promoted.includes(x)) ? "high" : "",
        });
      });
    race?.set(says, instant);
    if (!race) plainTable(says);
    const sig = `${lg}${n}${!live}${fc()}`;
    if (sig !== shownSig && !live) {
      shownSig = sig;
      const L = W.slugs.filter((x) => R.league.get(x) === lg).sort((a, b) => says.get(a)!.place - says.get(b)!.place);
      turf.setAttribute(
        "aria-label",
        `${lg ? "Championship" : "Premier League"} table${fc() ? " at the end of the season, by the forecast" : d ? ` after ${date(W.days[d]!.date)}` : ` with the real results to ${upTo}`}: ${L.map((x) => `${says.get(x)!.place} ${club(x).short_name} ${says.get(x)!.points}`).join(", ")}`,
      );
    }
  };
  const plainTable = (says: Map<string, Says>) => {
    const L = W.slugs.filter((x) => R.league.get(x) === lg).sort((a, b) => says.get(a)!.place - says.get(b)!.place);
    turf.replaceChildren(
      h(
        "table",
        { class: "final flat" },
        h(
          "thead",
          null,
          h(
            "tr",
            null,
            [
              "",
              "Club",
              "Points",
              n >= M.length && !live && !fc() ? "Ends as" : askIn(ask, lg),
              fc() ? "Points range" : n >= M.length && !live ? "Expected" : "Forecast",
            ].map((t) => h("th", { scope: "col" }, t)),
          ),
        ),
        h(
          "tbody",
          null,
          L.map((x) => {
            const q = says.get(x)!;
            return h(
              "tr",
              { class: `${(lg ? [2, 8, 21] : [4, 17]).includes(q.place) ? "cutb" : ""}${x === c.club ? " me" : ""}` },
              h("td", null, String(q.place)),
              h("th", { scope: "row" }, crest(x, 18), club(x).short_name),
              h("td", null, h("b", null, String(q.points))),
              h("td", null, q.now),
              h("td", null, q.then),
            );
          }),
        ),
      ),
    );
  };
  const clockDay = () => {
    const dd = R.nextDay(n),
      [a, b] = R.span(dd);
    if (n >= M.length && !live) return D;
    const part = live ? (n - a + (live.to - n) * Math.min(1, live.m / 93)) / (b - a) : (n - a) / (b - a);
    return dd - 1 + clamp(part);
  };
  let tick0 = -1;
  const time2 = () => {
    const t = clockDay();
    race?.time(t);
    const k = Math.floor(t + 1e-6);
    if (k !== tick0) {
      tick0 = k;
      bars.childNodes.forEach((b, i) => (b as HTMLElement).classList.toggle("on", i < k));
      if (document.activeElement !== range || playing) range.value = String(k);
    }
  };
  /** Everything that depends on the day; `light` when only the choice of a match changed. */
  function all(light = false) {
    asks.querySelectorAll("button").forEach((b, i) => text(b, askIn((Object.keys(ASKS) as Ask[])[i]!, lg)));
    d = R.dayOf(n);
    const over = n >= M.length && !live,
      end = c.mode === "end";
    if (c.mode === "walk") for (const dd of [d, R.nextDay(n), R.nextDay(n) + 1, R.nextDay(n) + 2]) void ask3(dd);
    if (light) {
      drawCard();
      drawDay();
      return;
    }
    const f = fc();
    mv.classList.toggle("foretold", f);
    which.hidden = !end;
    which.querySelectorAll("button").forEach((b, i) => b.setAttribute("aria-checked", String(i === (f ? 0 : 1))));
    another.hidden = f || W.of < 2;
    text(h1, f ? "End of the season" : "One simulated season");
    race?.ways(!f);
    drawTable();
    time2();
    drawHeads();
    const legend = f
      ? "Points: the average, then the range of 9 in 10 seasons."
      : end || over
        ? [
            h("span", { class: "threadkey" }, `Thin lines: each club's place since ${upTo}. `),
            "Dim numbers: points in the forecast.",
          ]
        : lg
          ? "The lines mark the top two, the play-off places and the last three."
          : "The lines mark the top four and the last three.";
    sub.replaceChildren(
      ...(f
        ? [h("strong", null, "The forecast, "), document.createTextNode(`the average of ${sims} simulated seasons.`)]
        : end || over
          ? verdict()
          : [`An example, not the forecast.${W.of > 1 ? ` Simulation ${W.season + 1} of ${W.of}.` : ""}`]),
    );
    key.replaceChildren(
      h(
        "strong",
        null,
        f
          ? "Likely final table. "
          : end
            ? "How this example ends. "
            : over
              ? "All matches are played. "
              : `${d ? `After ${date(W.days[d]!.date)}, ` : ""}${M.length - n} matches left. `,
      ),
      ...[legend].flat(),
    );
    text(
      when,
      live
        ? date(W.days[R.nextDay(n)]!.date)
        : d
          ? over
            ? "After the last match"
            : `After ${date(W.days[d]!.date)}`
          : `Real results to ${upTo}`,
    );
    asks.hidden = over && !f;
    range.setAttribute("aria-valuetext", when.textContent!);
    mv.classList.toggle("ended", end);
    text(
      playB,
      f
        ? "Watch one example, match by match"
        : end
          ? "Play it match by match"
          : over
            ? "Play again"
            : playing
              ? "Pause"
              : armed
                ? "Play this match"
                : "Play",
    );
    endB.hidden = end;
    nextM.disabled = nextD.disabled = over;
    if (end) {
      finish();
      return;
    }
    below.hidden = true;
    if (!card.isConnected) {
      left.replaceChildren(card, dayBox);
      listed = "";
    }
    drawCard();
    drawDay();
    right.replaceChildren(...(c.club ? [clubBox(c.club), elsewhere(), ...seasonBox()] : [movers(), ...seasonBox()]));
  }
  const keep = () => {
    if (dead || c.mode !== "walk") return;
    c = { ...c, at: n };
    history.replaceState(null, "", href(c));
    s.trail = c;
  };
  function seek(to: number, instant = false) {
    live = null;
    whistle = -1;
    pause = 0;
    armed = false;
    n = clamp(to, 0, M.length);
    fresh = false;
    sel = -1;
    if (instant) {
      d = R.dayOf(n);
      drawTable(true);
    }
    all();
    keep();
  }
  /** One match or one whole day further. With a club chosen, a match is that club's next match and the day around it. */
  function step(by: "match" | "day") {
    stop();
    if (n >= M.length) return;
    const own = c.club ? mine().find((q) => q.i >= n) : null;
    const to =
        by === "day" || !c.club ? (by === "match" ? n + 1 : W.days[R.nextDay(n)]!.played) : W.days[own?.d ?? D]!.played,
      was = n;
    seek(to);
    if (by === "match") {
      sel = own && c.club ? own.i : was;
      all(true);
    }
  }

  /* ---------- playing ---------- */
  const secs = (from: number, to: number) =>
    c.club
      ? Array.from({ length: to - from }, (_, k) => from + k).some(isMine)
        ? 7
        : 0.8
      : Math.min(6.5, 3 + 0.25 * (to - from));
  let sig = "",
    minute = -1;
  const run = (dt: number) => {
    if (!playing || dead) return;
    const x = dt * (s.rate ?? 1);
    if (pause > 0) {
      pause -= x;
      if (pause > 0) return;
      pause = 0;
      fresh = true;
    }
    if (!live) {
      if (n >= M.length) {
        stop();
        all();
        return;
      }
      const dd = R.nextDay(n),
        to = c.club ? R.span(dd)[1] : R.together(n),
        own = c.club ? mine().find((q) => q.i >= n && q.i < to) : null;
      if (own && !armed) {
        armed = true;
        stop();
        sel = own.i;
        all();
        return;
      }
      armed = false;
      whistle = -1;
      live = { to, m: 0 };
      sig = "";
      minute = -1;
      if (own) sel = own.i;
      else if (sel < n || sel >= to) sel = -1;
      text(playB, "Pause");
      text(when, date(W.days[dd]!.date));
      drawCard();
      drawDay();
    }
    const v5: Live = live!;
    v5.m += (x * 93) / secs(n, v5.to);
    time2();
    if (v5.m >= 93) {
      const day0 = d;
      n = v5.to;
      live = null;
      d = R.dayOf(n);
      const over = d !== day0;
      drawTable();
      if (over) {
        fresh = false;
        pause = c.club ? (sel >= 0 ? 2.6 : 0.25) : 2.4;
        whistle = c.club ? -1 : n - 1;
        all();
        keep();
      } else {
        drawCard();
        drawDay();
        pause = 0.3;
      }
      return;
    }
    let g = "";
    for (let i = n; i < v5.to; i++) {
      const q = R.at(M[i]!, v5.m);
      g += `${q[0]}${q[1]}`;
    }
    if (g !== sig) {
      const goal = !!sig;
      sig = g;
      drawTable();
      if (secs(n, v5.to) > 1) {
        const old = [...card.querySelectorAll("strong")].map((el) => el.textContent),
          who = card.dataset.i;
        drawDay();
        drawCard();
        minute = Math.ceil(v5.m);
        if (goal && who === card.dataset.i)
          card.querySelectorAll("strong").forEach((el, k) => {
            if (old[k] !== el.textContent) slip(el as HTMLElement);
          });
        const p5 = right.querySelector(".clubp .id p");
        if (p5 && c.club) text(p5, stands(c.club));
      }
    }
    const m = Math.ceil(v5.m);
    if (m !== minute && secs(n, v5.to) > 1) {
      minute = m;
      const t = card.querySelector("h2")?.firstChild;
      if (t && live && sel < live.to) t.textContent = `${Math.min(90, m)} minutes played`;
    }
  };
  const offFrame = world?.stage.onFrame(run),
    loop = (t: number) => {
      raf = 0;
      run(last ? Math.min(0.05, (t - last) / 1000) : 1 / 60);
      last = t;
      if (playing && !dead) raf ||= requestAnimationFrame(loop);
      else last = 0;
    };
  let hop = 0;
  function toggle(on = !playing) {
    if (!on) {
      stop();
      all();
      return;
    }
    if (n >= M.length && !live) {
      if (c.mode === "end") {
        go(href({ ...c, mode: "walk", at: 0 }));
        return;
      }
      seek(0);
    }
    playing = true;
    text(playB, "Pause");
    if (reduced.matches) {
      const cut = () => {
        if (!playing) return;
        for (let k = 0; k < 40 && playing; k++) {
          run(1);
          if (!live && pause > 0) break;
        }
        pause = playing ? 0.001 : 0;
      };
      hop = window.setInterval(cut, 1500);
      cut();
      return;
    }
    release = world?.stage.hold() ?? (() => {});
    if (!world) raf ||= requestAnimationFrame(loop);
  }
  function stop() {
    if (!playing) return;
    playing = false;
    clearInterval(hop);
    release();
    release = () => {};
    text(playB, "Play");
  }
  range.addEventListener("input", () => {
    const to = W.days[+range.value]!.played;
    if (c.mode === "end") {
      if (to < M.length) go(href({ ...c, mode: "walk", at: to }));
      return;
    }
    stop();
    seek(to);
  });
  const keyed = (e: KeyboardEvent) => {
    const t = (e.target as HTMLElement).tagName;
    if (e.code === "Space" && !/BUTTON|A|SELECT|INPUT/.test(t)) {
      e.preventDefault();
      toggle();
    }
  };
  addEventListener("keydown", keyed);
  const calmed = new AbortController();
  whenReduced(() => {
    if (playing) {
      stop();
      toggle(true);
    }
  }, calmed.signal);

  /* ---------- the ground ---------- */
  function look(to: 0 | 1, seconds = 1.5) {
    if (lg !== to) {
      lg = to;
      leagues.querySelectorAll("button").forEach((b, i) => b.setAttribute("aria-checked", String(i === to)));
      if (c.mode === "end") finish();
    }
    if (world && race) {
      const r = race;
      r.only(null);
      void world.travel(r.pose(to), seconds, 0).then(() => {
        if (lg === to) r.only(to);
        drawHeads();
      });
    }
    drawTable();
    all();
  }
  const measure = () => {
    document.body.style.setProperty("--stage-y", `${(cell.getBoundingClientRect().top + scrollY).toFixed(0)}px`);
    if (!world || !race) return;
    const a = turf.getBoundingClientRect(),
      z = s.stage.getBoundingClientRect();
    if (innerWidth >= 1180 && scrollY > 4) return;
    world.frameIn({ x: a.left - z.left, y: a.top - z.top, w: a.width, h: a.height });
    race.fit();
    if (settled) {
      world.look(race.pose(lg)());
      drawHeads();
    }
  };
  let settled = false;
  const ro = new ResizeObserver(measure);
  const choose = (next: Choice) => {
    const was = c;
    c = next;
    s.trail = c;
    if (c.club && !R.ix.has(c.club)) c.club = null;
    stop();
    live = null;
    whistle = -1;
    armed = false;
    pause = 0;
    sel = -1;
    fresh = false;
    n = c.mode === "end" ? M.length : Math.min(next.at, M.length);
    d = R.dayOf(n);
    mv.classList.toggle("focus-club", !!c.club);
    if (c.club !== was.club || next === first) race?.pick(c.club);
    listed = "";
    delete below.dataset.of;
    if (c.mode === "walk" && !left.contains(card)) left.replaceChildren(card, dayBox);
    const home = c.club ? R.league.get(c.club)! : lg;
    if (home !== lg) look(home);
    else all();
  };
  if (world) {
    race = await createRace(
      world,
      inLeague(season, "Premier League")
        .concat(inLeague(season, "Championship"))
        .map((q) => q.slug),
    );
    if (dead) race.end();
    const u = world.pitch.u,
      sd = world.stadium;
    u.boxes.value = 0;
    u.lines.value = 1;
    u.stripeMix.value = 1;
    world.pitch.paint("tall", null);
    world.pitch.wipe.value = 1;
    world.ball.visible = false;
    world.shadowLive(false);
    sd.dress("#5b646b", "#5b646b", "");
    sd.crowd.set(0);
    sd.stand("south", false);
    sd.stand("east", false);
    for (const g of sd.goals) g.visible = false;
    world.shadowOnce();
    race.paths(W);
    ro.observe(turf);
    ro.observe(title.parentElement!);
  }
  if (first.club && R.ix.has(first.club)) lg = R.league.get(first.club)!;
  leagues.querySelectorAll("button").forEach((b, i) => b.setAttribute("aria-checked", String(i === lg)));
  n = first.mode === "end" ? M.length : Math.min(first.at, M.length);
  d = R.dayOf(n);
  choose(first);
  measure();
  drawTable(true);
  if (world && race) {
    const r = race;
    void world.travel(r.pose(lg), document.body.classList.contains("ready") ? 1.6 : 0, 4).then(() => {
      settled = true;
      r.only(lg);
      measure();
    });
    await world.warm();
  }
  document.body.classList.add("ready");
  wipe([title, card, dayBox, dock]);
  (globalThis as { __walk?: unknown }).__walk = {
    toggle,
    seek,
    get n() {
      return n;
    },
    get live() {
      return live;
    },
  };
  return {
    season: W.season,
    choose,
    end: () => {
      dead = true;
      stop();
      clearTimeout(soon);
      offFrame?.();
      cancelAnimationFrame(raf);
      ro.disconnect();
      removeEventListener("keydown", keyed);
      calmed.abort();
      race?.end();
      race = null;
      mv.remove();
      below.remove();
      if (world) {
        world.frameIn(null);
        world.pitch.u.boxes.value = 1;
        world.pitch.u.stripeMix.value = 0;
        world.stadium.stand("south", true);
        world.stadium.stand("east", true);
        for (const g of world.stadium.goals) g.visible = true;
        world.shadowOnce();
      }
    },
  };
}
