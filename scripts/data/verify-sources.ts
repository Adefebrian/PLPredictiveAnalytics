/**
 * Proves the raw data is real by comparing sources that were collected
 * separately, match by match and player by player. Writes
 * data/verification.json and exits 1 when a check falls below its floor.
 *
 *   bun scripts/data/verify-sources.ts
 */
import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { club } from "./lib/clubs.ts";
import { readCsv } from "./lib/csv.ts";
import { same } from "./lib/people.ts";

const ROOT = resolve(import.meta.dir, "../..");
const RAW = join(ROOT, "data/raw");
const SEASON = 2026;

type Scores = Map<string, string>;
type Check = {
  name: string;
  compared: number;
  agreed: number;
  only_in_first: number;
  only_in_second: number;
  floor: number;
  passed: boolean;
  differences: string[];
};
const checks: Check[] = [];

/** Every pair of clubs meets once per season at each ground, so this key is unique. */
const key = (league: string, season: number | string, home: string, away: string) =>
  `${league}|${season}|${club(home)}|${club(away)}`;

function compare(name: string, a: Scores, b: Scores, floor = 1) {
  const differences: string[] = [];
  let compared = 0;
  for (const [k, v] of a) {
    const other = b.get(k);
    if (other === undefined) continue;
    compared++;
    if (other !== v) differences.push(`${k}: ${v} vs ${other}`);
  }
  const agreed = compared - differences.length;
  checks.push({
    name,
    compared,
    agreed,
    only_in_first: a.size - compared,
    only_in_second: b.size - compared,
    floor,
    passed: compared > 0 && agreed / compared >= floor,
    differences: differences.slice(0, 40),
  });
}

const seasons = (m: Scores, test: (season: number, league: string) => boolean): Scores =>
  new Map([...m].filter(([k]) => test(Number(k.split("|")[1]), k.split("|")[0]!)));

/* ---------- results ---------- */

const LEAGUE: Record<string, string> = { "Premier League": "PL", Championship: "CH" };

const nightly: Scores = new Map();
const playoffs: string[] = [];
const archive = await readCsv(join(RAW, "nightly/results-archive.csv"));
archive.sort((a, b) => a.date_uk!.localeCompare(b.date_uk!));
for (const r of archive) {
  const k = key(LEAGUE[r.competition!]!, r.season!, r.home!, r.away!);
  // Play-off ties repeat a league pairing; the league match is the earlier one.
  if (nightly.has(k)) playoffs.push(k);
  else nightly.set(k, `${r.home_score}-${r.away_score}`);
}
const fixtures = await readCsv(join(RAW, "nightly/matches.csv"));
for (const r of fixtures)
  if (r.status === "played")
    nightly.set(key(LEAGUE[r.competition!]!, r.season!, r.home!, r.away!), `${r.home_score}-${r.away_score}`);

const footballDatasets: Scores = new Map();
for (const f of readdirSync(join(RAW, "football-datasets"))) {
  const yy = Number(f.match(/season-(\d\d)/)![1]);
  const season = yy >= 90 ? 1900 + yy : 2000 + yy;
  for (const r of await readCsv(join(RAW, "football-datasets", f)))
    footballDatasets.set(key("PL", season, r.HomeTeam!, r.AwayTeam!), `${r.FTHG}-${r.FTAG}`);
}

type OpenMatch = { date: string; round?: string; team1: string; team2: string; score?: { ft?: number[] } };
const openfootball: Scores = new Map();
for (const f of readdirSync(join(RAW, "openfootball"))) {
  const m = f.match(/^(\d{4})-\d\d\.en\.([12])\.json$/);
  if (!m) continue;
  const data = (await Bun.file(join(RAW, "openfootball", f)).json()) as { matches: OpenMatch[] };
  for (const x of data.matches.sort((a, b) => a.date.localeCompare(b.date))) {
    if (!x.score?.ft) continue;
    const k = key(m[2] === "1" ? "PL" : "CH", m[1]!, x.team1, x.team2);
    if (!openfootball.has(k)) openfootball.set(k, x.score.ft.join("-"));
  }
}

const transfermarkt: Scores = new Map();
for (const r of await readCsv(join(RAW, "transfermarkt/games.csv")))
  if (r.competition_id === "GB1")
    transfermarkt.set(
      key("PL", r.season!, r.home_club_name!, r.away_club_name!),
      `${r.home_club_goals}-${r.away_club_goals}`,
    );

const seasonFile: Scores = new Map(
  (await readCsv(join(RAW, "season-2627/results.csv"))).map((r) => [
    key("PL", SEASON, r.home_team!, r.away_team!),
    `${r.home_goals}-${r.away_goals}`,
  ]),
);

const oddsOf = async (file: string, season: number): Promise<Scores> =>
  new Map(
    (await readCsv(join(RAW, file))).map((r) => [
      key("PL", season, r.home_team!, r.away_team!),
      `${r.home_goals}-${r.away_goals}`,
    ]),
  );
const odds2627 = await oddsOf("odds-2627/premier_league_2026_27_odds.csv", 2026);
const odds2526 = await oddsOf("odds-2526/premier_league_2025_26_closing_odds.csv", 2025);

const now = seasons(nightly, (s) => s === SEASON);
const nowPL = seasons(now, (_, l) => l === "PL");
const nowCH = seasons(now, (_, l) => l === "CH");
const of2627 = seasons(openfootball, (s) => s === SEASON);

compare("PL 2026/27 scores: nightly vs season-2627", nowPL, seasonFile);
compare("PL 2026/27 scores: nightly vs odds-2627", nowPL, odds2627);
compare(
  "PL 2026/27 scores: nightly vs openfootball",
  nowPL,
  seasons(of2627, (_, l) => l === "PL"),
);
compare(
  "CH 2026/27 scores: nightly vs openfootball",
  nowCH,
  seasons(of2627, (_, l) => l === "CH"),
);

const past = (m: Scores, league: string) => seasons(m, (s, l) => s < SEASON && l === league);
compare("PL 2010-2025 scores: nightly vs football-datasets", past(nightly, "PL"), footballDatasets, 0.999);
compare("PL 2010-2025 scores: nightly vs openfootball", past(nightly, "PL"), past(openfootball, "PL"), 0.999);
compare("PL 2012-2025 scores: nightly vs transfermarkt", past(nightly, "PL"), transfermarkt, 0.999);
compare(
  "PL 2025/26 scores: nightly vs odds-2526",
  seasons(nightly, (s, l) => s === 2025 && l === "PL"),
  odds2526,
);
compare("CH 2018-2025 scores: nightly vs openfootball", past(nightly, "CH"), past(openfootball, "CH"), 0.995);

/* ---------- league tables rebuilt from the matches ---------- */

const rebuilt: Scores = new Map();
{
  const t = new Map<string, { p: number; gf: number; ga: number; pts: number }>();
  for (const [k, score] of now) {
    const [league, , home, away] = k.split("|") as [string, string, string, string];
    const [h, a] = score.split("-").map(Number) as [number, number];
    for (const [name, gf, ga] of [
      [home, h, a],
      [away, a, h],
    ] as const) {
      const id = `${league}|${name}`;
      const row = t.get(id) ?? { p: 0, gf: 0, ga: 0, pts: 0 };
      row.p++;
      row.gf += gf;
      row.ga += ga;
      row.pts += gf > ga ? 3 : gf === ga ? 1 : 0;
      t.set(id, row);
    }
  }
  for (const [id, r] of t) rebuilt.set(id, `${r.p} ${r.gf}-${r.ga} ${r.pts}`);
}
const published: Scores = new Map(
  (await readCsv(join(RAW, "nightly/table.csv"))).map((r) => [
    `${LEAGUE[r.competition!]}|${club(r.club!)}`,
    // Deductions are applied after the football, so add them back to compare.
    `${r.played} ${r.goals_for}-${r.goals_against} ${Number(r.points) + Number(r.points_deducted)}`,
  ]),
);
compare("2026/27 tables: rebuilt from matches vs published (both divisions)", rebuilt, published);

/* ---------- players ---------- */

const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ø/gi, "o")
    .replace(/ß/g, "ss")
    .replace(/[đð]/gi, "d")
    .replace(/ł/gi, "l")
    .replace(/ı/g, "i")
    .toLowerCase()
    .replace(/[^a-z ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Same club and same surname token set overlap: sources shorten first names differently. */
const playerKey = (name: string, team: string) => `${club(team)}|${plain(name).split(" ").at(-1)}`;

const add = (m: Map<string, number>, k: string, n: number) => m.set(k, (m.get(k) ?? 0) + n);
const asScores = (m: Map<string, number>): Scores =>
  new Map([...m].filter(([, n]) => n > 0).map(([k, n]) => [k, String(n)]));

const goalRows = (await readCsv(join(RAW, "nightly/goals.csv"))).filter((r) => r.season === String(SEASON));
const kinds = new Map<string, number>();
for (const r of goalRows) add(kinds, r.goal_kind!, 1);
const scorers = new Map<string, number>();
for (const r of goalRows)
  if (r.competition === "Premier League" && !/own/i.test(r.goal_kind!)) add(scorers, playerKey(r.scorer!, r.club!), 1);

const seasonGoals = new Map<string, number>();
const seasonAssists = new Map<string, number>();
for (const r of await readCsv(join(RAW, "season-2627/player_stats.csv"))) {
  add(seasonGoals, playerKey(r.player!, r.team!), Number(r.goals));
  add(seasonAssists, playerKey(r.player!, r.team!), Number(r.assists));
}
const fbrefGoals = new Map<string, number>();
const fbrefAssists = new Map<string, number>();
for (const r of await readCsv(join(RAW, "fbref-2627/players_data_light-2026_2027.csv")))
  if (/Premier League/.test(r.Comp!)) {
    add(fbrefGoals, playerKey(r.Player!, r.Squad!), Number(r.Gls));
    add(fbrefAssists, playerKey(r.Player!, r.Squad!), Number(r.Ast));
  }

compare("PL 2026/27 goals per player: nightly vs season-2627", asScores(scorers), asScores(seasonGoals), 0.95);
compare("PL 2026/27 goals per player: season-2627 vs fbref-2627", asScores(seasonGoals), asScores(fbrefGoals), 0.95);

// season-2627 names an assist for only some goals, so it can confirm FBref's
// totals but never exceed them.
const confirmed: Scores = new Map();
const consistent: Scores = new Map();
for (const [k, n] of seasonAssists) {
  const full = fbrefAssists.get(k);
  if (n === 0 || full === undefined) continue;
  confirmed.set(k, "within");
  consistent.set(k, n <= full ? "within" : `event file ${n}, fbref ${full}`);
}
compare("PL 2026/27 assists: events never exceed fbref-2627 totals", confirmed, consistent, 0.97);

/* ---------- shots and own goals must add up to the final score ---------- */

const ownGoals = new Map<string, [number, number]>();
const rosterMatches = new Set<string>();
for (const r of await readCsv(join(RAW, "understat-rosters/understat_roster_1524.csv"))) {
  const id = r.match_link!.split("/").at(-1)!;
  rosterMatches.add(id);
  const n = Number(r.own_goals);
  if (!n) continue;
  const g = ownGoals.get(id) ?? [0, 0];
  g[r.h_a === "h" ? 1 : 0] += n;
  ownGoals.set(id, g);
}

// The shot file repeats a shot once per foot/profile row, so shot ids are the
// only safe unit. Any loader must drop repeats or xG is inflated.
const seenShots = new Set<string>();
let duplicateShots = 0;
const shotGoals = new Map<string, [number, number]>();
const shotFinal: Scores = new Map();
const shotScores: Scores = new Map();
for (const r of await readCsv(join(RAW, "shots-1421/shots_dataset_cleaned.csv"))) {
  if (r.lega !== "Premier League") continue;
  if (seenShots.has(r.id!)) {
    duplicateShots++;
    continue;
  }
  seenShots.add(r.id!);
  const id = r.match_id!;
  const final = `${Number(r.h_goals)}-${Number(r.a_goals)}`;
  shotScores.set(key("PL", r.season!, r.h_team!, r.a_team!), final);
  if (!rosterMatches.has(id)) continue;
  const g = shotGoals.get(id) ?? ([...(ownGoals.get(id) ?? [0, 0])] as [number, number]);
  if (r.result === "1") g[r.h_a === "h" ? 0 : 1]++;
  shotGoals.set(id, g);
  shotFinal.set(id, final);
}
compare(
  "PL shots 2015-2021: shot goals + own goals vs final score",
  new Map([...shotGoals].map(([k, g]) => [k, g.join("-")])),
  shotFinal,
  0.98,
);
compare("PL shots 2014-2021: final scores vs nightly", shotScores, past(nightly, "PL"), 0.999);

/* ---------- line-ups: club season articles vs match records ---------- */

const articleSquads = Map.groupBy(await readCsv(join(RAW, "wikipedia-2627/squads.csv")), (r) => r.club!);
const slugs = new Map(
  ((await Bun.file(join(ROOT, "data/clubs.json")).json()) as { slug: string; name: string }[]).map((c) => [
    c.name,
    c.slug,
  ]),
);
const gamesPlayed = new Map(
  (await readCsv(join(RAW, "nightly/table.csv"))).map((r) => [slugs.get(club(r.club!))!, Number(r.played)]),
);
const elevens = new Map<string, string>();
for (const [side, list] of articleSquads) {
  // One club publishes appearances without separating starts.
  if (list.every((r) => !r.starts)) continue;
  const starts = list.reduce((n, r) => n + Number(r.starts), 0);
  elevens.set(
    side,
    Math.abs(starts - 11 * gamesPlayed.get(side)!) <= 11
      ? "adds up"
      : `${starts} starts in ${gamesPlayed.get(side)} matches`,
  );
}
compare(
  "2026/27 starts add up to eleven per match, within one match",
  elevens,
  new Map([...elevens.keys()].map((k) => [k, "adds up"])),
  1,
);

const [fromArticle, fromMatches] = [new Map<string, string>(), new Map<string, string>()];
for (const r of await readCsv(join(RAW, "nightly/squads.csv"))) {
  if (r.season !== "2026" || !Number(r.appearances)) continue;
  const side = slugs.get(club(r.club!))!;
  const hit = same(r.player!, articleSquads.get(side) ?? [], (x) => x.player!);
  if (!hit) continue;
  const k = `${side}|${r.player}`;
  fromMatches.set(k, "agrees");
  const gap =
    Math.abs(Number(hit.appearances) - Number(r.appearances)) +
    (hit.starts ? Math.abs(Number(hit.starts) - Number(r.starts)) : 0);
  fromArticle.set(
    k,
    gap <= 2 ? "agrees" : `article ${hit.starts}/${hit.appearances}, matches ${r.starts}/${r.appearances}`,
  );
}
compare("PL 2026/27 starts and appearances per player: articles vs match records", fromArticle, fromMatches, 0.99);

const [articleGoals, matchGoals] = [new Map<string, string>(), new Map<string, string>()];
const scoredBy = Map.groupBy(
  (await readCsv(join(RAW, "nightly/goals.csv"))).filter(
    (r) => r.season === "2026" && r.competition === "Championship" && r.goal_kind !== "own goal",
  ),
  (r) => `${slugs.get(club(r.club!))}|${r.scorer}`,
);
for (const [k, goals] of scoredBy) {
  const [side, player] = k.split("|") as [string, string];
  const hit = same(player, articleSquads.get(side) ?? [], (x) => x.player!);
  if (!hit?.goals) continue;
  matchGoals.set(k, String(goals.length));
  articleGoals.set(k, hit.goals);
}
compare("Championship 2026/27 goals per player: articles vs match records", articleGoals, matchGoals, 0.95);

/* ---------- report ---------- */

const report = {
  generated_at: new Date().toISOString(),
  latest_played: fixtures
    .filter((r) => r.status === "played")
    .map((r) => r.date_uk!)
    .sort()
    .at(-1),
  goal_kinds_2026: Object.fromEntries(kinds),
  playoff_ties_set_aside: playoffs.length,
  duplicate_shots_dropped: duplicateShots,
  checks,
};
await Bun.write(join(ROOT, "data/verification.json"), JSON.stringify(report, null, 2));

for (const c of checks) {
  console.log(
    `${c.passed ? "PASS" : "FAIL"}  ${c.name}: ${c.agreed}/${c.compared} agree` +
      ` (only first ${c.only_in_first}, only second ${c.only_in_second})`,
  );
  for (const d of c.differences.slice(0, 6)) console.log(`        ${d}`);
}
console.log(`latest played ${report.latest_played}; goal kinds`, report.goal_kinds_2026);
process.exit(checks.every((c) => c.passed) ? 0 : 1);
