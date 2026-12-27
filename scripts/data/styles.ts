// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
/**
 * How each Premier League man plays, next to the usual man in his place.
 *
 *   bun scripts/data/styles.ts      writes data/styles.json (needs data/processed/takeons-fit.json, see takeons-study.ts)
 *
 * The only per-man source this season is a list of percentiles (Matchday Nightly, CC BY 4.0). Compared with the real counts of
 * FBref it proved to be the middle rank for ninety minutes among the men of the same position with at least 450 minutes.
 * A percentile becomes a point on the bell curve, is measured against the men of the same finer place, and is then pulled
 * towards the usual man. How far depends on his minutes and on how quickly that action settles, measured on 2015/16.
 */
import { join } from "node:path";
import { parseCsv } from "./lib/csv.ts";
import { same } from "./lib/people.ts";
import { club } from "./lib/clubs.ts";
import { atPercentile, bell, midRank, PLACE_OF } from "./lib/takeons.ts";
const ROOT = join(import.meta.dir, "../.."),
  json = async (p: string) => (await Bun.file(join(ROOT, p)).json()) as any;
export const slug = (s: string) => s.toLowerCase().replace(/ /g, "-");
export type Fit = {
  use: {
    spread: Record<string, { won: number[]; lost: number[] }>;
    k: Record<string, number>;
    r: Record<string, number>;
    r0: Record<string, number>;
  };
  styles: { half: Record<string, { corr: number; matches: number }>; roles: Record<string, Record<string, number>> };
} & Record<string, any>;
export type Known = {
  player: string;
  club: string;
  clubs: string[];
  position: string;
  place: string;
  n90: number;
  pct: Record<string, number>;
  tried: number;
  won: number;
};

/** The men with percentiles under the names the forecast uses. A man who changed clubs stands there twice; the publisher's page address, or Transfermarkt's number for him, tells him from a namesake. */
export async function known(fit: Fit): Promise<{ men: Known[]; lost: string[]; places: Map<string, string> }> {
  const players = (await json("data/forecast/published/players.json")) as {
      player: string;
      club: string;
      competition: string;
    }[],
    maps = (await json("data/player-maps.json")).players as { club: string; player: string; place: string | null }[];
  const places = new Map<string, string>();
  for (const m of maps) {
    const p = m.place && PLACE_OF[m.place];
    if (p) places.set(`${m.club}|${m.player}`, p);
  }
  const page = new Map<string, string>();
  for (const r of parseCsv(await Bun.file(join(ROOT, "data/raw/nightly/squads.csv")).text()))
    if (r.season === "2026") page.set(`${slug(club(r.club!))}|${r.player}`, r.url!);
  const tm = new Map(
      ((await json("data/physique.json")) as { club: string; player: string; tm: string | null }[]).map((b) => [
        `${b.club}|${b.player}`,
        b.tm,
      ]),
    ),
    one = (n: string, a: string, b: string, url: string) =>
      page.get(`${b}|${n}`) === url || (!!tm.get(`${a}|${n}`) && tm.get(`${a}|${n}`) === tm.get(`${b}|${n}`));
  const rows = new Map<
    string,
    { n: string; c: string; pos: string; min: number; url: string; pct: Record<string, number> }
  >();
  for (const r of parseCsv(await Bun.file(join(ROOT, "data/raw/nightly/player-percentiles.csv")).text())) {
    if (r.competition !== "Premier League") continue;
    const k = r.player + "|" + r.club,
      m = rows.get(k) ?? {
        n: r.player!,
        c: r.club!,
        pos: r.player_position!,
        min: Number(r.minutes),
        url: r.url!,
        pct: {},
      };
    m.pct[r.stat_key!] = Number(r.percentile_position);
    rows.set(k, m);
  }
  const men: Known[] = [],
    lost: string[] = [];
  for (const m of rows.values()) {
    const c = slug(club(m.c)),
      f = same(
        m.n,
        players.filter((p) => p.club === c),
        (p) => p.player,
      ),
      twice = f && players.filter((p) => p.player === f.player && p.club !== c);
    if (!f || twice!.some((p) => !one(p.player, c, p.club, m.url))) {
      lost.push(`${m.n} (${m.c})`);
      continue;
    }
    const s = fit.use.spread[m.pos],
      won = s ? atPercentile(s.won, m.pct.successfulDribbles!) : 0,
      lostN = s ? atPercentile(s.lost, m.pct.unsuccessfulDribbles!) : 0;
    men.push({
      player: f.player,
      club: c,
      clubs: [c, ...twice!.filter((p) => p.competition === "Premier League").map((p) => p.club)],
      position: m.pos,
      place: m.pos === "Goalkeeper" ? "GK" : (places.get(`${c}|${f.player}`) ?? m.pos),
      n90: m.min / 90,
      pct: m.pct,
      tried: won + lostN,
      won,
    });
  }
  return { men, lost, places };
}

/** What each style is made of: the publisher's statistics, and the actions in the event data that show how fast it settles. */
const MADE: Record<string, { of: string[]; like: string[] }> = {
  hold: { of: ["totalLayoffs", "aerialDuels"], like: ["lay", "aerial"] },
  cross: { of: ["totalCross"], like: ["cross"] },
  long: { of: ["totalLongBalls"], like: ["long"] },
  through: { of: ["totalThroughBall"], like: ["through"] },
  box: { of: ["totalTouchesInOppositionBox"], like: ["box"] },
  air: { of: ["aerialDuelsWon"], like: ["air"] },
  press: { of: ["totalTackles", "possWonAtt3rd"], like: ["tackle", "high"] },
};
const KEEPER: typeof MADE = {
  sweep: { of: ["totalKeeperSweeper"], like: ["sweep"] },
  launch: { of: ["successfulLaunches", "unsuccessfulLaunches"], like: ["launch"] },
  throws: { of: ["keeperThrows"], like: ["throws"] },
  claim: { of: ["goodHighClaim"], like: ["claim"] },
  punch: { of: ["punches"], like: ["punch"] },
};
const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;

export function styles(men: Known[], fit: Fit): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {},
    half = (k: string) => fit.styles.half[k]!.matches;
  for (const m of men) out[m.player] = {};
  /** Distance from the men of his finer place in their own standard deviations. A place with few men leans on the whole position. */
  const level = (L: Known[], v: number[]) => {
    const g = mean(v),
      sd = Math.sqrt(mean(v.map((x) => (x - g) ** 2))) || 1;
    return v.map((x, i) => {
      const w = v.filter((_, j) => L[j]!.place === L[i]!.place),
        n = w.length,
        m0 = mean(w),
        va = mean(w.map((y) => (y - m0) ** 2)),
        c = (n * m0 + 4 * g) / (n + 4),
        s = Math.sqrt((n * va + 4 * sd * sd) / (n + 4));
      return (x - c) / (s || 1);
    });
  };
  const put = (L: Known[], key: string, z: number[], trust: (m: Known) => number) =>
    L.forEach((m, i) => {
      out[m.player]![key] = Math.round(Math.max(-2, Math.min(2, z[i]! * trust(m))) * 100) / 100 + 0;
    });
  for (const pos of ["Defender", "Midfielder", "Forward", "Goalkeeper"]) {
    const L = men.filter((m) => m.position === pos);
    if (!L.length) continue;
    if (pos !== "Goalkeeper") {
      put(
        L,
        "take",
        level(
          L,
          midRank(L.map((m) => m.tried)).map((p) => bell(p / 100)),
        ),
        (m) => m.n90 / (m.n90 + half("take")),
      );
      // the share that succeeds needs many tries before it says anything: the prior is counted in take-ons, not in matches
      const k = Math.sqrt(fit.past.k.sb * fit.past.k.wy),
        share = L.map((m) => (m.tried > 0 ? m.won / m.tried : NaN)),
        usual = L.reduce((s, m) => s + m.won * m.n90, 0) / L.reduce((s, m) => s + m.tried * m.n90, 0);
      put(
        L,
        "past",
        level(
          L,
          share.map((x) => (Number.isNaN(x) ? usual : x)),
        ),
        (m) => (m.tried * m.n90) / (m.tried * m.n90 + k),
      );
    }
    for (const [key, w] of Object.entries(pos === "Goalkeeper" ? KEEPER : MADE)) {
      const parts = w.of.map((s) =>
          level(
            L,
            L.map((m) => bell(m.pct[s]! / 100)),
          ),
        ),
        z = L.map((_, i) => mean(parts.map((p) => p[i]!))),
        sd = Math.sqrt(mean(z.map((x) => x * x))) || 1,
        h = mean(w.like.map(half));
      put(
        L,
        key,
        z.map((x) => x / (w.of.length > 1 ? sd : 1)),
        (m) => m.n90 / (m.n90 + h),
      );
    }
  }
  return out;
}

if (import.meta.main) {
  const fit = (await json("data/processed/takeons-fit.json")) as Fit,
    { men, lost } = await known(fit),
    out = styles(men, fit),
    H = fit.styles.half,
    n2 = (v: number) => Math.round(v * 1000) / 1000;
  const roles = Object.fromEntries(
    Object.entries(fit.styles.roles).map(([k, o]) => [
      k,
      k === "Goalkeeper"
        ? {
            sweep: n2(o.sweep!),
            launch: n2(o.launch!),
            throws: n2(o.throws!),
            claim: n2(o.claim!),
            punch: n2(o.punch!),
            long: n2(o.long!),
            take: n2(o.take!),
          }
        : {
            take: n2(o.take!),
            past: n2(o.won! / o.take!),
            layoffs: n2(o.lay!),
            aerials: n2(o.aerial!),
            cross: n2(o.cross!),
            long: n2(o.long!),
            through: n2(o.through!),
            box: n2(o.box!),
            air: n2(o.air!),
            tackles: n2(o.tackle!),
            high: n2(o.high!),
          },
    ]),
  );
  const basis = [
    "roles: the usual man of each place for ninety minutes, 380 Premier League matches of 2015/16 (StatsBomb open data). past is a share, everything else a count: take-ons tried, short passes back within 1.5 seconds of taking the ball beyond halfway (layoffs), aerial duels and those won (air), crosses, passes of 32 metres or more (long), through balls, times on the ball in the box, tackles, balls won in the last third (high). Keepers: runs out to sweep, kicks of 40 metres or more, throws, catches of high balls, punches. Defender, Midfielder and Forward are averages over the men so labelled; the finer places are where the man stood.",
    `men: ${men.length} Premier League men of 2026/27 with at least 450 minutes, from the percentiles of Matchday Nightly (CC BY 4.0), which rank men of one position by their rate for ninety minutes. Each number is the distance from the usual man in his place, in standard deviations between such men, pulled towards 0 by his minutes and cut at -2 and 2. Matches until half of a difference is really his, measured between two parts of 2015/16: ${Object.entries(
      H,
    )
      .map(([k, v]) => `${k} ${v.matches}`)
      .join(", ")}; keepers' figures rest on 17 men.`,
    "hold is layoffs and aerial duels in equal parts; standing with his back to goal is recorded nowhere. press is tackles and balls won in the last third. past is weak: a man's own share of successes forecast later matches better in one season out of two, so it is pulled in hard. 0 means the usual man, or nothing known. Percentiles show order, not size, so equal steps between men are an assumption. Men without percentiles, among them everyone in the Championship, are not listed.",
  ].join(" ");
  await Bun.write(
    join(ROOT, "data/styles.json"),
    JSON.stringify({
      basis,
      roles,
      men: Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b))),
    }),
  );
  console.log(men.length, "men; left out:", lost.join(", ") || "nobody");
  const top = (k: string, d = 1) =>
    Object.entries(out)
      .filter(([, v]) => k in v)
      .sort((a, b) => d * (b[1][k]! - a[1][k]!))
      .slice(0, 5)
      .map(([n, v]) => `${n} ${v[k]}`)
      .join(", ");
  for (const k of ["take", "past", ...Object.keys(MADE), ...Object.keys(KEEPER)])
    console.log(k.padEnd(8), "most:", top(k), "| least:", top(k, -1));
}
