/**
 * Both league tables on one pitch: 44 mown rows, one per club, the title at one goal
 * and the drop into League One at the other. The halfway line is the line between the
 * Premier League and the Championship, so going up or down means crossing it.
 */
import * as THREE from "three/webgpu";
import { color, mix, texture, uv } from "three/tsl";
import gsap from "gsap";
import type { ClubForecast } from "../../../contracts/forecast.ts";
import { club, inLeague, type Season } from "../lib/data.ts";
import { clamp, ease, mix as lerp, reduced } from "../lib/dom.ts";
import { chance, prob, unseen, weight } from "../lib/format.ts";
import { chosen, far, ofClub } from "../lib/live.ts";
import { framed, plate } from "./on-grass.ts";
import { createStrip } from "./strip.ts";
import { createThreads, type Threads } from "./threads.ts";
import { CH_ROWS, figure, fitText, L, paintFont, PL_ROWS, W } from "./pitch.ts";
import type { World } from "./world.ts";

type N = any;
export const ROWS = PL_ROWS + CH_ROWS;
/** Each division fills its own half, so rows are 2.63 m in one and 2.19 m in the other. */
export const rowH = (i: number) => L / 2 / (i < PL_ROWS ? PL_ROWS : CH_ROWS);
export const rowX = (i: number) => (i < PL_ROWS ? -L / 2 + (i + 0.5) * rowH(i) : (i - PL_ROWS + 0.5) * rowH(i));
export type Ask = "top" | "up" | "down";
export const ASKS: Record<
  Ask,
  { label: string; pl: (c: ClubForecast) => N; ch: (c: ClubForecast) => N; note: string }
> = {
  top: {
    label: "Champions",
    pl: (c) => c.events.title,
    ch: (c) => c.events.title,
    note: "chance of winning the division",
  },
  up: {
    label: "Top four or up",
    pl: (c) => c.events.top4,
    ch: (c) => c.events.promotion,
    note: "chance of a top-four finish, or of going up",
  },
  down: {
    label: "Relegation",
    pl: (c) => c.events.relegation,
    ch: (c) => c.events.relegation,
    note: "chance of going down",
  },
};
/** The same question where only one league is on the page. */
/** What the figure at the end of a row says, for its title. */
export const TITLE: Record<Ask, [string, string]> = {
  top: ["Wins the title", "Wins the title"],
  up: ["Ends in the top four", "Goes up"],
  down: ["Goes down", "Goes down"],
};
/** The same where a phone leaves little room. */
export const BRIEF: Record<Ask, [string, string]> = {
  top: ["Wins title", "Wins title"],
  up: ["Top four", "Goes up"],
  down: ["Goes down", "Goes down"],
};
/** The event behind that figure. */
export const EVENT = (a: Ask, pl: boolean) =>
  (a === "top" ? "title" : a === "down" ? "relegation" : pl ? "top4" : "promotion") as
    "title" | "relegation" | "top4" | "promotion";
export const askIn = (a: Ask, league: 0 | 1) => (a !== "up" ? ASKS[a].label : league ? "Promoted" : "Top four");
/** Crests stand to scale down to this height; smaller ones would vanish between blades of grass. */
export const LEAST = 2.6;
let top = 1;
export const scaleOf = (c: ClubForecast) => 19 * Math.sqrt(weight(c.events.title) / top);
/** How strongly a finishing place belongs to the question asked. Play-off places get half: one of those six goes up. */
const asked = (c: ClubForecast, place: number, ask: Ask) => {
  const pl = c.competition === "Premier League",
    n = c.positions.length;
  return ask === "top"
    ? +(place === 1)
    : ask === "down"
      ? +(place > n - 3)
      : pl
        ? +(place <= 4)
        : place <= 2
          ? 1
          : place <= 8
            ? 0.45
            : 0;
};
export const eventOf = (c: ClubForecast, ask: Ask) =>
  c.competition === "Premier League" ? ASKS[ask].pl(c) : ASKS[ask].ch(c);

type Row = {
  c: ClubForecast;
  slug: string;
  pl: boolean;
  crest: THREE.Mesh;
  pivot: THREE.Group;
  strip: THREE.Mesh;
  tex: THREE.CanvasTexture;
  g: CanvasRenderingContext2D;
  fade: N;
  x: number;
  h: number;
  to: number;
  gone: number;
  stand: number;
  key: string;
  big: number;
  standZ: number;
};
export type Table = {
  group: THREE.Group;
  rows: Row[];
  layout: { wide: number; left: number };
  /** Where the figures of a row end, in metres from its left edge; 0 where there is no such column. */ edges: () => {
    points: number;
    chance: number;
  };
  /** 0 = crests standing, sized by title chance. 1 = lying in their row. */ fall: (t: number) => void;
  week: (w: number, moved: number, instant?: boolean) => void;
  ask: (a: Ask) => void;
  /** Pulls one club's threads out of the rest. */ pick: (slug: string | null) => void;
  threads: Threads;
  order: () => string[];
  resize: () => void;
  update: (dt: number) => boolean;
  show: (on: boolean) => void;
  readonly now: { week: number; ask: Ask; moved: number; pick: string | null };
  swap: { up: string[]; down: string[]; out: string[]; pUp: number; pDown: number; pOut: number };
  intro: () => gsap.core.Timeline;
};

/**
 * The points of every club on one day. The slider counts Premier League matchweeks; the Championship plays more of them, so its
 * clubs stand at the week that is over by the same date. The first step is today: the points they have, not the ones expected
 * once everybody has played as many matches.
 */
const pointsBy = (season: Season, from: number) => {
  const last = Math.max(...season.weeks.map((w) => w.week)),
    line = (c: ClubForecast) =>
      season.weeks
        .filter((w) => w.week >= from)
        .map((w) => {
          const m = c.competition === "Premier League" ? w.week : w.championship,
            t = c.trajectory;
          return w.week === from
            ? c.now.points
            : w.week === last
              ? t.at(-1)!.mean
              : (t.findLast((q) => q.matchweek <= m)?.mean ?? c.now.points);
        });
  const lines = new Map(season.season.clubs.map((c) => [c.slug, line(c)]));
  return (c: ClubForecast, w: number) => {
    const v = lines.get(c.slug)!,
      x = clamp(w - from, 0, v.length - 1),
      i = Math.floor(x);
    return i >= v.length - 1 ? v.at(-1)! : lerp(v[i]!, v[i + 1]!, x - i);
  };
};

/** How far the last sign of a row stands from its right edge, in metres. */
const EDGE = 0.4;

export async function createTable(
  world: World,
  season: Season,
  /** Screen pixels per metre of grass. */ scale: () => number,
): Promise<Table> {
  const { stage, pitch } = world,
    group = new THREE.Group();
  const pl = inLeague(season, "Premier League").sort((a, b) => b.events.title.p - a.events.title.p),
    ch = inLeague(season, "Championship"),
    all = [...pl, ...ch],
    today = Math.min(...pl.map((c) => c.trajectory[0]!.matchweek)),
    at = pointsBy(season, today);
  const B = season.bracket,
    pick = (comp: string) => B.relegated_trios.filter((t) => t.competition === comp).sort((a, b) => b.p - a.p)[0]!;
  const upTrio = [...B.promoted_trios].sort((a, b) => b.p - a.p)[0]!,
    dn = pick("Premier League"),
    out = pick("Championship");
  const swap = { up: upTrio.clubs, down: dn.clubs, out: out.clubs, pUp: upTrio.p, pDown: dn.p, pOut: out.p };
  const layout = { wide: 54, left: 27 };
  const now = { week: -1, ask: "top" as Ask, moved: 0, pick: null as string | null };
  /** Columns in metres from the left edge: place, crest, name, points, threads, chance. */
  const cols = () => {
    const w = layout.wide;
    return w >= 44
      ? {
          num: 2.5,
          crest: 2.75,
          name: w * 0.37,
          pts: w * 0.43,
          a: w * 0.455,
          /* in Live the distance to the base stands before the chance */ b: w * (chosen === "live" ? 0.79 : 0.85),
        }
      : w >= 22
        ? { num: 2.1, crest: 2.6, name: 11.4, pts: 13.9, a: 14.6, b: w - (chosen === "live" ? 8.6 : 5.6) }
        : { num: 1.75, crest: 2.35, name: 6.9, pts: 9, a: 9.4, b: Math.max(9.4, w - 4.3) };
  };
  const TW = stage.tier === "full" ? 2048 : 1280;

  // standing crests: area is proportional to the chance of the title; the tallest is 19 m
  const sizes = new Map(pl.map((c) => [c.slug, Math.max(LEAST, scaleOf(c))]));
  const boards = new Map(
    await Promise.all(
      all.map(
        async (c) =>
          [
            c.slug,
            await world.board(
              c.slug,
              (sizes.get(c.slug) ?? 0) > 6
                ? 1024
                : c === pl.at(-1)
                  ? 1024
                  : (sizes.get(c.slug) ?? 0) > LEAST
                    ? 512
                    : 256,
            ),
          ] as const,
      ),
    ),
  );

  // they line up on one line so their sizes compare honestly, largest in the middle of the view
  const line = pl.map((c) => ({
    s: c.slug,
    h: sizes.get(c.slug)!,
    w: sizes.get(c.slug)! * boards.get(c.slug)!.aspect,
  }));
  const right: typeof line = [],
    leftSide: typeof line = [];
  line.slice(1).forEach((q, i) => (i % 2 ? right : leftSide).push(q));
  const z = new Map<string, number>();
  {
    const a = line[0]!;
    z.set(a.s, 0);
    let r = a.w / 2,
      l = a.w / 2;
    for (const q of right) {
      r += 0.35 + q.h * 0.05;
      z.set(q.s, -(r + q.w / 2));
      r += q.w;
    }
    for (const q of leftSide) {
      l += 0.35 + q.h * 0.05;
      z.set(q.s, l + q.w / 2);
      l += q.w;
    }
  }

  const rows: Row[] = all.map((c, i) => {
    const b = boards.get(c.slug)!,
      isPl = c.competition === "Premier League";
    const face = new THREE.MeshStandardNodeMaterial({ roughness: 0.5 }),
      edge = new THREE.MeshStandardNodeMaterial({ roughness: 0.75 });
    const t: N = texture(b.texture, uv());
    face.colorNode = mix(color(0xf6f8f8), t.rgb, t.a) as N;
    edge.colorNode = color(0xe9edee) as N;
    const crest = new THREE.Mesh(b.geometry, [face, edge]);
    crest.castShadow = true;
    crest.receiveShadow = true;
    crest.rotation.y = Math.PI / 2;
    const pivot = new THREE.Group();
    pivot.add(crest);
    group.add(pivot);
    const { mesh: strip, tex, g, fade } = createStrip(pitch, TW);
    group.add(strip);
    return {
      c,
      slug: c.slug,
      pl: isPl,
      crest,
      pivot,
      strip,
      tex,
      g,
      fade,
      x: rowX(i),
      h: rowH(i),
      to: i,
      gone: 0,
      stand: 0,
      key: "",
      big: isPl ? sizes.get(c.slug)! : 0,
      standZ: z.get(c.slug) ?? 0,
    };
  });

  /** One size for every name in the table, set by the longest, so no club looks smaller than another. */
  const longest = new Map<string, number>(),
    nameSize = (g: CanvasRenderingContext2D, kind: "code" | "name" | "short_name", room: number, size: number) => {
      let w = longest.get(kind);
      if (!w) {
        paintFont(g, 100);
        w = Math.max(...all.map((c) => g.measureText(club(c.slug)[kind]).width)) / 100;
        longest.set(kind, w);
      }
      return Math.min(size, room / w);
    };
  const paintRow = (r: Row, place: number) => {
    const pts = Math.round(at(r.c, now.week)),
      q = cols(),
      e = eventOf(r.c, now.ask),
      move = now.moved > 0.5,
      sel = now.pick ? all.find((c) => c.slug === now.pick)! : null;
    const tag = move
      ? swap.up.includes(r.slug)
        ? "Promoted"
        : swap.down.includes(r.slug)
          ? "Relegated"
          : swap.out.includes(r.slug)
            ? "To League One"
            : ""
      : "";
    // with a club chosen, the right-hand column says how often it ends in each place
    const same = sel && (sel.competition === "Premier League") === r.to < PL_ROWS,
      share = same ? sel.positions[place - 1]! : 0;
    const text = tag || (move ? "" : sel ? (same ? (share > 0 ? chance(share) : "<0.1%") : "") : prob(e)),
      dim = !tag && (sel ? share <= 0 : unseen(e));
    const shift =
        q.num >= 2 && !tag && !sel && !move && chosen === "live" ? ofClub(r.slug, EVENT(now.ask, r.pl)) : undefined,
      diff = shift ? far(shift) : "";
    const key = [place, r.to < PL_ROWS, pts, text, dim, diff, layout.wide, now.pick === r.slug, !!sel].join();
    if (key === r.key) return;
    r.key = key;
    const cv = r.tex.image as HTMLCanvasElement,
      hgt = Math.round((TW * rowH(r.to)) / layout.wide);
    if (cv.height !== hgt) {
      cv.height = hgt;
      r.tex.dispose();
    }
    const g = r.g,
      k = TW / layout.wide,
      H = rowH(r.to) * k;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, TW, cv.height);
    g.textBaseline = "middle";
    const mid = H * 0.53,
      size = H * 0.6,
      me = now.pick === r.slug;
    const c = club(r.slug),
      kind = q.num < 2 ? ("code" as const) : q.name > 14 ? ("name" as const) : ("short_name" as const),
      label = c[kind],
      x0 = (q.num + q.crest) * k;
    g.globalAlpha = sel && !me ? 0.5 : 1;
    paintFont(g, size);
    g.textAlign = "right";
    g.fillStyle = "#f3f5f6";
    g.fillText(String(place), q.num * k * 0.82, mid);
    g.textAlign = "left";
    paintFont(g, nameSize(g, kind, q.name * k - x0 - 0.5 * k, size));
    if (me) {
      const w = g.measureText(label).width;
      framed(g, x0, H * 0.13, w, H * 0.74, k);
    }
    g.fillText(label, x0, mid);
    g.fillStyle = "#f3f5f6";
    if (q.pts) figure(g, String(pts), q.pts * k, mid, 9 * k, size);
    g.globalAlpha = 1;
    if (!tag && text) {
      const x1 = Math.max(q.num < 2 ? q.b : q.pts + 1, layout.wide - 6.6) * k;
      plate(g, x1, H * 0.06, TW - x1, H * 0.88, sel ? share : weight(e));
    }
    g.fillStyle = tag && tag !== "Promoted" ? "#ff6b79" : dim ? "#a3acb4" : "#f3f5f6";
    g.textAlign = "right";
    const space = (layout.wide - q.b - (diff ? 3 : 0.6)) * k;
    let took = 0;
    if (/\d/.test(text)) took = figure(g, text, TW - EDGE * k, mid, space, size);
    else {
      fitText(g, text, space, size);
      g.fillText(text, TW - EDGE * k, mid);
      took = g.measureText(text).width;
    }
    if (diff) {
      const room = took + 1.1 * k;
      paintFont(g, size * 0.72);
      g.fillStyle = "#c3cbd1";
      g.fillText(diff, TW - Math.max(room, (q.pts > 14 ? 6.9 : 5.4) * k), mid);
    }
    g.globalAlpha = 1;
    r.tex.needsUpdate = true;
  };

  const threads = createThreads(
    all,
    season.season.simulations,
    rowX,
    rowH,
    (c) => (c.competition === "Premier League" ? 0 : PL_ROWS),
    stage.tier === "full" ? 26 : 16,
  );
  group.add(threads.mesh);
  const weave = () => threads.from((s) => rows.find((r) => r.slug === s)!);
  let pull: gsap.core.Tween | null = null;
  const light = () => {
    pull?.kill();
    threads.u.own.value = now.pick ? 1 : 0;
    threads.light((c, place, slug) =>
      now.moved > 0.5
        ? 0
        : now.pick
          ? slug === now.pick
            ? 0.95
            : 0.03
          : Math.max(
              stage.tier === "full" ? 0.085 : 0.04,
              asked(c, place, now.ask) * (stage.tier === "full" ? 0.62 : 0.34),
            ),
    );
    pull = gsap.to(threads.u.k, {
      value: 1,
      duration: reduced.matches ? 0 : 1.1,
      ease: "power2.inOut",
      onUpdate: () => stage.invalidate(),
    });
  };
  let falling = 0;
  const order = () => {
    const by = (v: Row[]) =>
      now.week <= today
        ? [...v].sort((a, b) => a.c.now.position - b.c.now.position)
        : [...v].sort((a, b) => at(b.c, now.week) - at(a.c, now.week) || a.c.now.position - b.c.now.position);
    const a = by(rows.filter((r) => r.pl)),
      b = by(rows.filter((r) => !r.pl));
    if (now.moved < 0.5) return [...a, ...b];
    // next season's divisions: three cross the halfway line each way, three leave the pitch
    const stay = a.filter((r) => !swap.down.includes(r.slug)),
      up = b.filter((r) => swap.up.includes(r.slug)),
      dnR = a.filter((r) => swap.down.includes(r.slug)),
      rest = b.filter((r) => !swap.up.includes(r.slug) && !swap.out.includes(r.slug)),
      gone = b.filter((r) => swap.out.includes(r.slug));
    return [...stay, ...up, ...dnR, ...rest, ...gone];
  };
  const place = (instant: boolean) => {
    order().forEach((r, i) => {
      r.to = i;
      r.gone = now.moved > 0.5 && swap.out.includes(r.slug) ? 3 * rowH(i) + 0.5 : 0;
      if (instant || reduced.matches) {
        r.x = rowX(i) + r.gone;
        r.h = rowH(i);
      }
      paintRow(r, now.moved > 0.5 ? (i < 20 ? i + 1 : i - 19) : r.pl ? i + 1 : i - 19);
    });
    stage.invalidate();
  };
  const pose = (r: Row) => {
    const f = ease(clamp(r.pl ? falling * 1.45 - 0.45 * (r.to / 20) : falling * 1.4 - 0.4)),
      /* a crest wider than tall stays off the place and the name beside it */ lie = Math.min(
        layout.wide < 22 ? 1.84 : 2,
        (layout.wide < 22 ? 2 : 2.3) / boards.get(r.slug)!.aspect,
      );
    const h = r.pl ? lerp(r.big * r.stand, lie, f) : lie * f,
      zRow = layout.left - cols().num - (cols().num < 2 ? 1.05 : 1.25);
    r.pivot.visible = h > 0.01;
    r.pivot.scale.setScalar(Math.max(h, 0.001));
    r.pivot.rotation.z = (Math.PI / 2) * f + (1 - r.stand) * (1 - f) * (Math.PI / 2) * (r.pl ? 1 : 0);
    r.pivot.position.set(lerp(0, r.x + lie / 2, f), 0.02, lerp(r.standZ, zRow, f));
    r.fade.value = threads.u.fade.value = ease(clamp(falling * 3 - 2));
    threads.mesh.visible = r.fade.value > 0 && cols().b - cols().a > 1;
    r.strip.visible = r.fade.value > 0;
    r.strip.position.x = r.x;
    r.strip.position.z = layout.left - layout.wide / 2;
    r.strip.scale.set(r.h, 1, layout.wide);
  };
  const api: Table = {
    group,
    rows,
    layout,
    edges: () => ({ points: cols().pts, chance: layout.wide - EDGE }),
    swap,
    now,
    order: () => order().map((r) => r.slug),
    fall: (t) => {
      const flat = t >= 1,
        was = falling >= 1;
      falling = t;
      rows.forEach(pose);
      if (flat !== was) for (const r of rows) r.crest.castShadow = !flat;
      if (flat || t === 0) world.shadowOnce();
      else world.shadowRoll();
    },
    week: (w, moved, instant = false) => {
      if (w === now.week && moved === now.moved && !instant) return;
      const crossed = moved !== now.moved;
      now.week = w;
      now.moved = moved;
      place(instant);
      if (crossed || instant) light();
    },
    ask: (a) => {
      now.ask = a;
      now.pick = null;
      place(false);
      light();
    },
    pick: (s) => {
      now.pick = s;
      place(false);
      light();
    },
    threads,
    resize: () => {
      const ppm = scale(),
        wide = Math.min(56, stage.size.w / ppm - (stage.size.w < 700 ? 0.6 : 4));
      layout.wide = wide;
      layout.left = Math.min(W / 2 - 1, wide / 2);
      rows.forEach((r) => {
        r.key = "";
      });
      place(true);
      const q = cols();
      threads.u.left.value = layout.left;
      threads.u.a.value = q.a;
      threads.u.b.value = q.b;
      weave();
      rows.forEach(pose);
    },
    update: (dt) => {
      let moving = false;
      for (const r of rows) {
        const t = rowX(r.to) + r.gone,
          d = t - r.x;
        r.h += (rowH(r.to) - r.h) * (1 - Math.exp(-dt * 6.5));
        if (Math.abs(d) > 0.004) {
          r.x += d * (1 - Math.exp(-dt * 6.5));
          moving = true;
        } else {
          r.x = t;
          r.h = rowH(r.to);
        }
      }
      if (moving) {
        rows.forEach(pose);
        weave();
      }
      return moving;
    },
    show: (on) => {
      group.visible = on;
      world.shadowOnce();
    },
    intro: () => {
      const tl = gsap.timeline({
        onUpdate: () => {
          rows.forEach(pose);
          world.shadowRoll();
        },
        onComplete: () => world.shadowOnce(),
      });
      const by = rows.filter((r) => r.pl).sort((a, b) => a.big - b.big);
      by.forEach((r, i) =>
        tl.fromTo(r, { stand: 0 }, { stand: 1, duration: 0.7 + r.big * 0.035, ease: "back.out(1.15)" }, i * 0.05),
      );
      return tl;
    },
  };
  now.week = today;
  api.resize();
  light();
  return api;
}
