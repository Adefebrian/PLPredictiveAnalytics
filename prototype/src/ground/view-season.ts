/**
 * Opening and both tables, one scroll:
 *   1. the floodlights come up on the crests, sized by title chance;
 *   2. the camera drops to the smallest one in the grass, because small is not zero;
 *   3. they lie down in their rows and every simulated season runs across the pitch as threads.
 */
import gsap from "gsap";
import { club, inLeague } from "../lib/data.ts";
import { clamp, ease, h, mix, reduced, text } from "../lib/dom.ts";
import { chance, DOES, list, ordinal, plain, prob, sentence } from "../lib/format.ts";
import { about, change, gap, means, ofClub, there } from "../lib/live.ts";
import type { ClubEvent } from "../../../contracts/live.ts";
import { crest, quote, seg, slip, wipe } from "../ui/parts.ts";
import { href } from "../season/run.ts";
import type { Shared, View } from "./index.ts";
import {
  ASKS,
  BRIEF,
  createTable,
  EVENT,
  eventOf,
  LEAST,
  rowH,
  rowX,
  scaleOf,
  TITLE,
  type Ask,
  type Table,
} from "./table.ts";
import { L } from "./pitch.ts";
import { bothTables, sure } from "./view-tables.ts";
import type { Pose } from "./world.ts";
import { plainBadges } from "../lib/marks.ts";

/** What stands on the grass for a club. */
const mark = plainBadges() ? "badge" : "crest";
const TILT = 62 * (Math.PI / 180),
  FOV = 13;

export async function seasonView(s: Shared): Promise<View> {
  const { season, world } = s,
    pl = inLeague(season, "Premier League"),
    ch = inLeague(season, "Championship");
  const lead = [...pl].sort((a, b) => b.events.title.p - a.events.title.p)[0]!,
    last = [...pl].sort((a, b) => a.events.title.p - b.events.title.p)[0]!;
  const weeks = lead.trajectory.map((t) => t.matchweek),
    W0 = weeks[0]!,
    W1 = weeks.at(-1)!;
  const sims = season.season.simulations.toLocaleString("en-GB");
  let table: Table | null = null,
    offs: (() => void)[] = [],
    on = false,
    introDone = !!s.opened;

  /* ---------- page ---------- */
  const tinyNote = h("p", null);
  const left = Math.round(
    season.season.clubs.reduce((a, c) => a + (c.competition === "Premier League" ? 38 : 46) - c.now.played, 0) / 2,
  ).toLocaleString("en-GB");
  const way = (to: string, name: string, more: string, solid = false) =>
    h(
      "a",
      { class: solid ? "btn solid" : "btn", href: to },
      h("b", null, name),
      h("small", null, more),
    ) as HTMLAnchorElement;
  const toClub = way("/club", "One club", "Pick from all 44"),
    wayA = way("/season/walk", "Match by match", "One example season"),
    wayB = way("/season/end", "Skip to the end", "The likely final table");
  /** The club chosen at the top goes along. */
  const steer = () => {
    const c = s.club;
    wayA.href = href({ mode: "walk", club: c });
    wayB.href = href({ mode: "end", club: c });
    toClub.href = c ? `/club/${c}` : "/club";
    text(toClub.querySelector("b")!, c ? club(c).short_name : "One club");
    text(toClub.querySelector("small")!, c ? "Its whole season" : "Pick from all 44");
  };
  const hero = h(
    "section",
    { class: "beat hero", "data-motion-moment": "" },
    h(
      "div",
      { class: "first" },
      h(
        "div",
        { class: "say" },
        h("h1", null, `${club(lead.slug).name} have a ${prob(lead.events.title)} chance of winning the Premier League`),
        h(
          "p",
          null,
          `Premier League and Championship 2026/27, forecast from ${sims} simulated seasons. The bigger the ${mark}, the bigger the chance of the title.`,
        ),
      ),
      h(
        "section",
        { class: "choose panel cut", "aria-label": "Where to start", onpointerover: steer, onclick: steer },
        h("h2", null, "See the forecast"),
        h(
          "div",
          { class: "three" },
          way("/tables", "Final tables", "Likely final places", true),
          way("/fixtures", "Fixtures", `${left} matches to play`),
          toClub,
        ),
        h("h2", { class: "or" }, "Or see it on the pitch"),
        h("div", { class: "two" }, wayA, wayB),
      ),
    ),
  );
  const small = h(
    "section",
    { class: "beat small" },
    h(
      "div",
      { class: "say cut" },
      h("h2", null, h("mark", null, club(last.slug).name)),
      h("p", { class: "huge" }, prob(last.events.title)),
      h("p", null, sentence(club(last.slug).name, DOES.title!, last.events.title, season.season.simulations)),
      tinyNote,
      h("p", null, "Small is not zero. Point at a chance, or tap it, for the exact figure."),
    ),
  );
  const rowLinks = [...pl, ...ch].map((c) =>
    h("button", {
      type: "button",
      class: "rowlink",
      "aria-pressed": "false",
      onclick: () => choose(table?.now.pick === c.slug ? null : c.slug),
    }),
  );
  /** What each column of figures says, right above the rows. */
  const heads = h("div", { class: "gheads", "aria-hidden": "true" }, h("b", null), h("span", null), h("span", means())),
    [league, points, chances] = [...heads.children] as [HTMLElement, HTMLElement, HTMLElement];
  const field = h(
    "section",
    { class: "longpitch", "aria-label": "Both league tables on one pitch" },
    h("h2", { class: "sr" }, "Both league tables"),
    rowLinks,
  );

  const when = h("output", { class: "when" }),
    slider = h("input", {
      type: "range",
      min: W0,
      max: W1 + 1,
      step: 1,
      value: W0,
      "aria-label": "Day of the season",
    }) as HTMLInputElement;
  const play = h("button", { class: "btn solid", type: "button" }, "Play season");
  const asks = seg<Ask>(
    "Chance shown on the right",
    (Object.keys(ASKS) as Ask[]).map((a) => [a, ASKS[a].label]),
    "top",
    (a) => setAsk(a),
  );
  const full = h("a", { class: "btn", href: "/tables" }, "Full tables");
  const says = h("div", { class: "says" }),
    dock = h(
      "section",
      { class: "dock cut", "aria-label": "Season controls" },
      says,
      h(
        "div",
        { class: "tools" },
        h("div", { class: "grp" }, play, h("label", { class: "week" }, when, slider)),
        asks,
        full,
      ),
    );
  // the example seasons shown here are made of the matches that can be watched, not of the engine's own journeys
  const notes = season.season.limits.filter((l) => !/^A journey is|^Play-off dates in the journeys/.test(l));
  const tail = h(
    "section",
    { class: "after" },
    h(
      "div",
      { class: "wrap" },
      h("h2", null, "More to see"),
      h(
        "div",
        { class: "ways" },
        h(
          "a",
          { href: "/fixtures" },
          h("strong", null, "Watch a match"),
          h("span", null, "One simulated match in 3D or 2D, and its forecast"),
        ),
        h(
          "a",
          { href: "/play-offs" },
          h("strong", null, "The play-offs"),
          h("span", null, "Six clubs, one place in the Premier League"),
        ),
        h(
          "a",
          { href: "/awards" },
          h("strong", null, "The awards"),
          h("span", null, "Top scorer, most assists and player of the season"),
        ),
      ),
      h("h2", { class: "next" }, "How far to trust it"),
      h(
        "ul",
        { class: "mind" },
        minds().map((l) => h("li", null, l)),
      ),
      h(
        "details",
        { class: "how" },
        h("summary", null, `Read all ${notes.length} technical notes`),
        h(
          "ul",
          { class: "limits" },
          notes.map((l) => h("li", null, l)),
        ),
      ),
      h(
        "p",
        { class: "fine" },
        `Model ${season.season.model}, ${sims} simulated seasons, results up to ${new Date(season.season.data_through).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}. `,
        there() ? [h("a", { href: "/record" }, "Track record"), ", "] : null,
        h("a", { href: "/credits" }, "sources and credits"),
        ".",
      ),
    ),
  );

  /** The few things a reader has to know, in plain words. Every figure is read from the forecast; a note that is not in it is not said. */
  function minds(): string[] {
    const [P, C] = [sure(pl), sure(ch)],
      held = season.season.limits
        .map((l) =>
          /held ([\d.]+%) of the time in the Premier League \((\d+) seasons\) and ([\d.]+%) in the Championship \((\d+) seasons\)/.exec(
            l,
          ),
        )
        .find(Boolean),
      has = (r: RegExp) => season.season.limits.some((l) => r.test(l));
    return [
      `A chance is a share: ${prob(lead.events.title)} means it happened in that share of ${sims} simulated seasons. It is not a promise.`,
      `Exact places are hard to call. In the Premier League a club ends exactly in its likeliest place in ${chance(P.exact)} of seasons, and at most one place away in ${chance(P.near)}. In the Championship: ${chance(C.exact)} and ${chance(C.near)}.`,
      held
        ? `Tested on past seasons: the points range that should be right nine times in ten was right ${held[1]} of the time in the Premier League (${held[2]} seasons) and ${held[3]} in the Championship (${held[4]} seasons).`
        : "",
      has(/closing odds were better at results/)
        ? "Bookmakers' closing odds were better than an earlier version of this model at calling single matches."
        : "",
      has(/no licensed injury feed/) && has(/cups are not simulated/)
        ? "It has no live injury news, and it does not simulate the cups."
        : "",
      about(),
    ].filter(Boolean);
  }
  function setAsk(a: Ask) {
    table?.ask(a);
    labels();
    tell();
  }
  function choose(slug: string | null) {
    table?.pick(slug);
    rowLinks.forEach((b, i) => b.setAttribute("aria-pressed", String([...pl, ...ch][i]!.slug === slug)));
    tell();
    if (slug) {
      const m = says.querySelector("mark");
      if (m) slip(m as HTMLElement);
      wipe([dock]);
    }
  }
  function labels() {
    rowLinks.forEach((el, i) => {
      const c = [...pl, ...ch][i]!;
      el.setAttribute(
        "aria-label",
        `${club(c.slug).name}, ${table ? ASKS[table.now.ask].label : "Champions"}: ${prob(eventOf(c, table?.now.ask ?? "top"))}. Show where its seasons end`,
      );
      el.dataset.tip = sentence(
        club(c.slug).name,
        DOES[EVENT(table?.now.ask ?? "top", c.competition === "Premier League")]!,
        eventOf(c, table?.now.ask ?? "top"),
        season.season.simulations,
      );
    });
  }
  /** One line above the controls: what the threads mean, or the chosen club in figures. */
  function tell() {
    const w = table?.swap,
      slug = table?.now.pick,
      c = slug ? season.season.clubs.find((q) => q.slug === slug)! : null;
    if (table && table.now.moved > 0.5 && w) {
      says.replaceChildren(
        h(
          "p",
          null,
          h("strong", null, "The most common three of each. "),
          `Up: ${names(w.up)}, together in ${chance(w.pUp)} of seasons. Down: ${names(w.down)}, ${chance(w.pDown)}. Into League One: ${names(w.out)}, ${chance(w.pOut)}.`,
        ),
      );
      return;
    }
    if (!c) {
      says.replaceChildren(
        h(
          "p",
          null,
          h("strong", null, `Where ${sims} simulated seasons end. `),
          `One thread is ${table?.threads.per.toLocaleString("en-GB")} of them; a place reached less often still gets one. Choose a club to pull its threads out.`,
        ),
      );
      return;
    }
    const E = c.events,
      pr = c.competition === "Premier League",
      name = club(c.slug).name,
      item = (l: string, k: ClubEvent) =>
        quote(
          prob(E[k]),
          l,
          plain(E[k]?.p),
          E[k]?.p,
          gap(ofClub(c.slug, k)),
          sentence(name, DOES[k]!, E[k], season.season.simulations) + change(ofClub(c.slug, k)),
        );
    says.replaceChildren(
      h(
        "div",
        { class: "whom" },
        crest(c.slug, 40),
        h(
          "div",
          null,
          h("h3", null, h("mark", null, club(c.slug).short_name)),
          h("p", { class: "dim" }, `${c.points.p25} to ${c.points.p75} points`),
        ),
      ),
      item("Champions", "title"),
      pr ? item("Top four", "top4") : item("Promoted", "promotion"),
      item("Relegated", "relegation"),
      h(
        "div",
        { class: "grp" },
        h("a", { class: "btn", href: `/club/${c.slug}` }, "Open club"),
        h("button", { class: "btn", type: "button", onclick: () => choose(null) }, "All clubs"),
      ),
      h(
        "p",
        { class: "whole" },
        sentence(
          name,
          DOES[EVENT(table?.now.ask ?? "top", pr)]!,
          eventOf(c, table?.now.ask ?? "top"),
          season.season.simulations,
        ),
      ),
    );
  }

  /* ---------- time ---------- */
  const names = (v: string[]) => list(v.map((x) => club(x).short_name));
  function setWeek(v: number) {
    const next = v > W1;
    slider.value = String(Math.round(v));
    // the two leagues do not play the same number of matchweeks, so the slider names a day
    const w = season.weeks.find((q) => q.week === Math.round(v));
    text(
      when,
      v <= W0
        ? "Now"
        : next
          ? "Next season"
          : v >= W1 || !w
            ? "Final day"
            : `By ${new Date(w.date).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Europe/London" })}`,
    );
    slider.setAttribute(
      "aria-valuetext",
      v <= W0 || next || v >= W1 || !w
        ? when.textContent!
        : `${when.textContent}: matchweek ${w.week} in the Premier League, ${w.championship} in the Championship`,
    );
    table?.week(Math.min(v, W1), next ? 1 : 0);
    if (next !== was) {
      was = next;
      tell();
    }
  }
  let was = false,
    run: gsap.core.Tween | null = null,
    free = () => {};
  const stop = () => {
    run?.kill();
    run = null;
    free();
    free = () => {};
    text(play, "Play season");
  };
  play.addEventListener("click", () => {
    if (run) {
      stop();
      return;
    }
    if (reduced.matches) {
      setWeek(+slider.value > W1 ? W0 : W1 + 1);
      return;
    }
    const o = { w: +slider.value > W1 ? W0 : +slider.value };
    free = world?.stage.hold() ?? (() => {});
    text(play, "Pause");
    run = gsap.to(o, {
      w: W1 + 1,
      duration: (W1 + 1 - o.w) * 0.42,
      ease: "none",
      onUpdate: () => setWeek(o.w >= W1 + 1 ? o.w : Math.min(o.w, W1)),
      onComplete: () => {
        stop();
        toHalfway();
      },
    });
  });
  /** The clubs that change division cross at the halfway line, so bring it into view. */
  function toHalfway() {
    const y = field.offsetTop + (L / 2) * ppm() * Math.sin(TILT) - innerHeight * 0.45;
    if (world && Math.abs(scrollY - y) > innerHeight * 0.4)
      scrollTo({ top: y, behavior: reduced.matches ? "auto" : "smooth" });
  }
  slider.addEventListener("input", () => {
    stop();
    setWeek(+slider.value);
  });
  slider.addEventListener("change", () => {
    if (+slider.value > W1) toHalfway();
  });

  /* ---------- camera by scroll ---------- */
  const size = () => world!.stage.size;
  /** What stands over the ground: the header with the titles of the columns, and the bar at the foot. The rows are read between them. */
  const sill = () => (document.querySelector<HTMLElement>("header.site")!.offsetHeight || 0) + heads.offsetHeight,
    foot = () => innerHeight - dock.offsetTop;
  /** On a wide screen all twenty rows of the Premier League fit between the two; on a phone a row is as tall as a thumb needs. */
  const ppm = () =>
    innerWidth > 1024
      ? Math.max(12, Math.min(24, (innerHeight - sill() - foot() - 28) / ((L / 2) * Math.sin(TILT))))
      : 23;
  const wide = (): Pose =>
    size().w < 760 || size().w < size().h
      ? { pos: [55, 5, 0], at: [0, 10, 0], fov: 2 * Math.atan(Math.max(10.4 / (size().w / size().h), 17) / 55) * 57.3 }
      : { pos: [60, 3.6, 0], at: [0, 11.6 - Math.min(6, 2400 / size().h), 0], fov: 32.5 };
  const tiny = (): Pose => {
    const r = table!.rows.find((q) => q.slug === last.slug)!,
      z = r.standZ,
      sgn = Math.sign(z) || 1;
    return size().w < size().h
      ? { pos: [7.4, 0.5, z + sgn * 1.2], at: [0, 0.35, z], fov: 44 }
      : { pos: [5.2, 0.42, z + sgn * 2.4], at: [0, 1.25, z + sgn * 0.75], fov: 38 };
  };
  const over = (x: number): Pose => {
    const d = size().h / (2 * ppm() * Math.tan((FOV * Math.PI) / 360));
    return { pos: [x + d * Math.cos(TILT), d * Math.sin(TILT), 0], at: [x, 0, 0], fov: FOV };
  };
  const span = () => L * ppm() * Math.sin(TILT);
  /** Tall enough that the last row of the Championship comes to stand above the bar before the page goes on. */
  const lay = () => {
    field.style.height = `${span() + sill() + 28}px`;
  };
  const blend = (a: Pose, b: Pose, t: number, lift = 0): Pose => ({
    pos: a.pos.map((v, i) => mix(v, b.pos[i]!, t) + (i === 1 ? Math.sin(Math.PI * t) * lift : 0)) as Pose["pos"],
    at: a.at.map((v, i) => mix(v, b.at[i]!, t)) as Pose["at"],
    fov: mix(a.fov, b.fov, t),
  });
  let shown = -1,
    sharp = true,
    pace = 9;
  let goal: Pose | null = null;
  /** One mover for the camera: it always heads for the pose the scroll position asks for, from wherever it is. */
  const follow = (dt: number) => {
    if (!goal || !world) return;
    const q = world.pose,
      k = 1 - Math.exp(-dt * pace);
    let left = Math.abs(goal.fov - q.fov) * 0.2;
    (["pos", "at"] as const).forEach((n) => {
      const v = q[n],
        t = goal![n];
      left += Math.abs(t[0] - v.x) + Math.abs(t[1] - v.y) + Math.abs(t[2] - v.z);
      v.set(v.x + (t[0] - v.x) * k, v.y + (t[1] - v.y) * k, v.z + (t[2] - v.z) * k);
    });
    q.fov += (goal.fov - q.fov) * k;
    pace += (9 - pace) * (1 - Math.exp(-dt * 0.7));
    if (left > 0.01) world.stage.invalidate();
    else if (left > 0) world.look(goal);
  };
  const drive = () => {
    if (!on || !world || !table) return;
    const vh = innerHeight,
      y = scrollY,
      t0 = field.offsetTop;
    const a = ease(clamp(y / vh)),
      b = clamp((y - (t0 - vh)) / vh),
      f = ease(clamp(b * 1.08));
    const first = rowX(0) - rowH(0) / 2 + (size().h * 0.5 - sill() - 6) / (ppm() * Math.sin(TILT)),
      x = first + Math.max(0, y - t0) / (ppm() * Math.sin(TILT));
    const p = b <= 0 ? blend(wide(), tiny(), a, 0) : blend(tiny(), over(Math.min(x, 84)), f, 6);
    goal = p;
    if (sharp || reduced.matches) {
      sharp = false;
      world.look(p);
    }
    if (f !== shown) {
      shown = f;
      table.fall(f);
      world.pitch.u.boxes.value = mix(1, 0, f);
      world.pitch.u.stripeMix.value = f;
      world.stadium.stand("east", b > 0.05 || a < 0.5);
      const near = [...world.stadium.goals].sort((p, q) => q.position.x - p.position.x)[0]!,
        away = f > 0.5;
      if (near.visible === away) {
        near.visible = !away;
        world.shadowOnce();
      }
    }
    /* the bar goes a little after the last row has come out above it, the titles when hardly a row is left */ const end =
      t0 + field.offsetHeight - y;
    dock.classList.toggle("on", b > 0.9 && end > vh - foot() - 120);
    heads.classList.toggle("on", b > 0.9 && end > sill() + 140);
  };
  const hits = () => {
    if (!on || !world || !table) return;
    const live = shown > 0.98;
    field.classList.toggle("ready", live);
    if (!live) return;
    const box = field.getBoundingClientRect(),
      z0 = table.layout.left,
      z1 = z0 - table.layout.wide;
    table.rows.forEach((r, i) => {
      const a = world.project(r.x - r.h / 2, 0, z0),
        c = world.project(r.x + r.h / 2, 0, z1),
        el = rowLinks[i]!;
      const hgt = innerWidth > 1024 ? c.y - a.y : Math.max(44, c.y - a.y),
        y = (a.y + c.y) / 2,
        off = y < -30 || y > innerHeight + 30;
      if (el.hidden !== off) el.hidden = off;
      if (off) return;
      const xa = Math.max(0, a.x),
        xb = Math.min(innerWidth, c.x);
      el.style.transform = `translate(${(xa - box.left).toFixed(1)}px,${(y - hgt / 2 - box.top).toFixed(1)}px)`;
      el.style.width = `${(xb - xa).toFixed(1)}px`;
      el.style.height = `${hgt.toFixed(1)}px`;
    });
    // the titles stand over the first row that is in view, whose edges are where the camera puts them
    const y0 = heads.getBoundingClientRect().bottom,
      r = [...table.rows].sort((a, b) => a.x - b.x).find((q) => world.project(q.x - q.h / 2, 0, z0).y > y0 - 6);
    if (!r) return;
    const small = innerWidth <= 700;
    const e = table.edges(),
      at = (m: number) => world.project(r.x - r.h / 2, 0, z0 - m).x,
      one = r.to < 20 ? 0 : 1,
      last = slider.valueAsNumber > W1;
    heads.style.setProperty("--l", `${small ? 8 : at(0).toFixed(0)}px`);
    heads.style.setProperty("--p", `${at(e.points).toFixed(0)}px`);
    heads.style.setProperty("--c", `${at(e.chance).toFixed(0)}px`);
    text(
      league,
      last
        ? one
          ? "Championship next season"
          : "Premier League next season"
        : one
          ? "Championship"
          : "Premier League",
    );
    points.hidden = !e.points;
    text(
      points,
      slider.valueAsNumber <= W0
        ? "Points now"
        : slider.valueAsNumber >= W1
          ? "Final points"
          : small
            ? when.textContent!.replace("By", "Points")
            : `Points b${when.textContent!.slice(1)}`,
    );
    text(
      chances,
      last
        ? "What changes"
        : table.now.pick
          ? `${club(table.now.pick)[small ? "code" : "short_name"]} end here`
          : (small ? BRIEF : TITLE)[table.now.ask][one],
    );
  };

  return {
    enter: async () => {
      if (on) return;
      on = true;
      steer();
      document.body.dataset.view = "season";
      if (!world) {
        s.app.append(
          hero,
          h("section", { class: "page tables flat" }, h("div", { class: "wrap" }, bothTables(season))),
          tail,
        );
        document.body.classList.add("ready");
        return;
      }
      s.app.append(hero, small, field, tail, dock, heads);
      if (!table) {
        table = await createTable(world, season, ppm);
        world.stage.scene.add(table.group);
      }
      if (!on) return;
      world.pitch.u.stripesA.value = 20;
      world.pitch.u.lines.value = 1;
      world.pitch.paint("tall", null);
      world.pitch.wipe.value = 1;
      world.stadium.dress("#5b646b", "#5b646b", "");
      world.stadium.crowd.set(0);
      world.shadowOnce();
      world.ball.visible = false;
      table.show(true);
      labels();
      tell();
      lay();
      world.stadium.stand("south", false);
      const mm = scaleOf(last) * 1000;
      text(
        tinyNote,
        `Drawn to scale, this ${mark} would be ${mm < 10 ? mm.toFixed(1) : Math.round(mm)} mm tall, lost between blades of grass. The smallest ${mark}s stand ${LEAST} m tall so you can see them.`,
      );
      const again = introDone;
      if (!introDone) {
        introDone = reduced.matches || scrollY > 40;
        if (introDone)
          table.rows.forEach((r) => {
            r.stand = 1;
          });
      }
      shown = -1;
      const y0 = scrollY;
      void y0;
      if (!introDone) {
        const p = wide();
        table.fall(1);
        world.look(over(20));
        await world.warm();
        table.fall(0);
        world.look({ ...p, pos: [p.pos[0] + 5, p.pos[1] + 7, p.pos[2] + 7] });
        await world.warm();
        if (!on) return;
        world.lightsUp();
        const rel = world.stage.hold();
        introDone = s.opened = true;
        sharp = false;
        pace = 1.1;
        table.intro().then(() => {
          rel();
          drive();
        });
        document.body.classList.add("ready");
      } else {
        sharp = !again;
        pace = 2.4;
        drive();
      }
      document.body.classList.add("ready");
      setWeek(W0);
      const hold = world.stage.onFrame((dt) => {
        follow(dt);
        if (table!.update(dt)) world.stage.invalidate();
        hits();
      });
      const sc = () => {
        drive();
        world.stage.invalidate();
      };
      addEventListener("scroll", sc, { passive: true });
      const rs = world.stage.onResize(() => {
        table!.resize();
        lay();
        shown = -1;
        drive();
      });
      offs = [hold, rs, () => removeEventListener("scroll", sc)];
      drive();
    },
    leave: () => {
      on = false;
      stop();
      offs.forEach((f) => f());
      offs = [];
      table?.show(false);
      world?.stadium.stand("east", true);
      world?.stadium.stand("south", true);
      if (world) {
        world.pitch.u.boxes.value = 1;
        world.pitch.u.stripeMix.value = 0;
      }
    },
  };
}
