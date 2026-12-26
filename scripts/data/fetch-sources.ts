/**
 * Downloads every raw source into data/raw/<source>/ and records provenance in
 * data/raw/manifest.json (url, licence, bytes, sha256, fetch time).
 *
 *   bun scripts/data/fetch-sources.ts            fetch what is missing
 *   bun scripts/data/fetch-sources.ts --force    fetch everything again
 *   bun scripts/data/fetch-sources.ts nightly    fetch one source by id
 *
 * Raw files are never committed: each source keeps its own licence.
 * Fantasy games are not used as a source; `drop` removes fantasy tables that
 * ship inside an otherwise real dataset.
 */
import { mkdir, readdir, rm } from "node:fs/promises";
import { basename, join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
const RAW = join(ROOT, "data/raw");
const UA = "Mozilla/5.0 (compatible; pl-forecast-research)";

type Entry = { url: string; file: string; gzip?: boolean; optional?: boolean };
type Source = {
  id: string;
  origin: string;
  licence: string;
  files: () => Promise<Entry[]> | Entry[];
  /** Files deleted after unpacking (fantasy tables, other people's forecasts). */
  drop?: RegExp;
};

const kaggle = (ref: string): Entry[] => [
  { url: `https://www.kaggle.com/api/v1/datasets/download/${ref}`, file: "archive.zip" },
];

const seasonsFrom = (first: number, last: number) =>
  Array.from({ length: last - first + 1 }, (_, i) => first + i);
const two = (y: number) => String(y % 100).padStart(2, "0");

const STATSBOMB = "https://raw.githubusercontent.com/statsbomb/open-data/master/data";
const OPENFOOTBALL = "https://raw.githubusercontent.com/openfootball/football.json/master";
const FOOTBALL_DATASETS =
  "https://raw.githubusercontent.com/datasets/football-datasets/main/datasets/premier-league";

const SOURCES: Source[] = [
  {
    id: "nightly",
    origin: "https://www.kaggle.com/datasets/nightlydata/english-football-analytics-open-data",
    licence: "CC BY 4.0",
    files: () => kaggle("nightlydata/english-football-analytics-open-data"),
    drop: /fantasy/i,
  },
  {
    id: "season-2627",
    origin: "https://www.kaggle.com/datasets/dataenthusiast007/2026-27-premier-league-season",
    licence: "CC0 1.0",
    files: () => kaggle("dataenthusiast007/2026-27-premier-league-season"),
  },
  {
    id: "transfermarkt",
    origin: "https://www.kaggle.com/datasets/davidcariboo/player-scores",
    licence: "CC0 1.0",
    files: () => kaggle("davidcariboo/player-scores"),
  },
  {
    id: "understat-rosters",
    origin:
      "https://www.kaggle.com/datasets/yarknyorulmaz/understat-match-roster-metrics-dataset-epl-15-24",
    licence: "ODbL 1.0 (contents: original authors)",
    files: () => kaggle("yarknyorulmaz/understat-match-roster-metrics-dataset-epl-15-24"),
  },
  {
    id: "shots-1421",
    origin: "https://www.kaggle.com/datasets/mat126/shots-dataset-for-footballsoccer",
    licence: "ODbL 1.0 / DbCL",
    files: () => kaggle("mat126/shots-dataset-for-footballsoccer"),
  },
  {
    id: "odds-2627",
    origin: "https://www.kaggle.com/datasets/minmaxer/premier-league-odds-2026-27",
    licence: "CC BY 4.0",
    files: () => kaggle("minmaxer/premier-league-odds-2026-27"),
  },
  {
    id: "odds-2526",
    origin: "https://www.kaggle.com/datasets/minmaxer/premier-league-closing-odds-2025-26",
    licence: "CC BY 4.0",
    files: () => kaggle("minmaxer/premier-league-closing-odds-2025-26"),
  },
  {
    id: "touchline",
    origin:
      "https://www.kaggle.com/datasets/touchlinewire/premier-league-2026-27-referees-and-player-props",
    licence: "CC BY 4.0",
    files: () => kaggle("touchlinewire/premier-league-2026-27-referees-and-player-props"),
    // Player totals here follow Fantasy assist rules (e.g. Wirtz 8 instead of 6),
    // so only the referee and standings tables are kept.
    drop: /roboklopp|player_props|snapshot/i,
  },
  {
    id: "fbref-2627",
    origin: "https://www.kaggle.com/datasets/hubertsidorowicz/football-players-stats-2026-2027",
    licence: "MIT (uploader); used for cross-checks only",
    files: () => kaggle("hubertsidorowicz/football-players-stats-2026-2027"),
  },
  {
    id: "football-datasets",
    origin: "https://github.com/datasets/football-datasets",
    licence: "PDDL 1.0",
    files: () =>
      seasonsFrom(1993, 2026).map((y) => {
        const file = `season-${two(y)}${two(y + 1)}.csv`;
        return { url: `${FOOTBALL_DATASETS}/${file}`, file, optional: true };
      }),
  },
  // Four more leagues, so the model can be tuned on far more matches than England has.
  // Their last two seasons go to a folder of their own: they are the second locked exam
  // and nothing may read them before it is opened (docs/model/exam-log.md).
  ...(
    [
      ["other-leagues", seasonsFrom(1993, 2023)],
      ["sealed-exam-2", [2024, 2025]],
    ] as const
  ).map(([id, years]) => ({
    id,
    origin: "https://github.com/datasets/football-datasets",
    licence: "PDDL 1.0",
    files: () =>
      ["la-liga", "bundesliga", "serie-a", "ligue-1"].flatMap((league) =>
        years.map((y) => {
          const file = `season-${two(y)}${two(y + 1)}.csv`;
          return {
            url: `${FOOTBALL_DATASETS.replace("premier-league", league)}/${file}`,
            file: `${league}/${file}`,
            optional: true,
          };
        }),
      ),
  })),
  {
    id: "openfootball",
    origin: "https://github.com/openfootball/football.json",
    licence: "CC0 1.0",
    files: () =>
      seasonsFrom(2010, 2026).flatMap((y) =>
        ["en.1", "en.2", "en.3"].map((league) => ({
          url: `${OPENFOOTBALL}/${y}-${two(y + 1)}/${league}.json`,
          file: `${y}-${two(y + 1)}.${league}.json`,
          optional: true,
        })),
      ),
  },
  {
    id: "wyscout-1718",
    origin: "https://doi.org/10.6084/m9.figshare.c.4415000",
    licence: "CC BY 4.0",
    files: async () => {
      const list = (await (
        await get("https://api.figshare.com/v2/collections/4415000/articles?page_size=30")
      ).json()) as { title: string; url: string }[];
      const wanted = list.filter((a) => /^(events|matches|players|teams)$/i.test(a.title));
      const files: Entry[] = [];
      for (const a of wanted) {
        const detail = (await (await get(a.url)).json()) as {
          files: { name: string; download_url: string }[];
        };
        for (const f of detail.files) files.push({ url: f.download_url, file: f.name });
      }
      return files;
    },
    drop: /_(France|Germany|Italy|Spain|World_Cup|European_Championship)\.json$/,
  },
  {
    id: "statsbomb",
    origin: "https://github.com/statsbomb/open-data",
    licence: "StatsBomb open data user agreement (attribution + logo)",
    files: async () => {
      const files: Entry[] = [];
      for (const season of [27, 44]) {
        const url = `${STATSBOMB}/matches/2/${season}.json`;
        files.push({ url, file: `matches-${season}.json` });
        const matches = (await (await get(url)).json()) as { match_id: number }[];
        for (const m of matches)
          for (const kind of ["events", "lineups"])
            files.push({
              url: `${STATSBOMB}/${kind}/${m.match_id}.json`,
              file: `${kind}/${m.match_id}.json.gz`,
              gzip: true,
            });
      }
      return files;
    },
  },
];

async function get(url: string, tries = 4): Promise<Response> {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, {
        headers: { "user-agent": UA },
        signal: AbortSignal.timeout(600_000),
      });
      if (r.ok || r.status === 404) return r;
      throw new Error(`HTTP ${r.status}`);
    } catch (e) {
      if (i >= tries) throw new Error(`${url}: ${(e as Error).message}`);
      await Bun.sleep(1000 * 2 ** i);
    }
  }
}

async function pool<T>(items: T[], size: number, fn: (item: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: size }, async () => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) await fn(item);
    }),
  );
}

type FileRecord = { file: string; url: string; bytes: number; sha256: string };

async function fetchSource(s: Source, force: boolean) {
  const dir = join(RAW, s.id);
  if (force) await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });

  const records: FileRecord[] = [];
  const missing: string[] = [];
  await pool(await s.files(), 8, async (f) => {
    const path = join(dir, f.file);
    const r = await get(f.url);
    if (r.status === 404) {
      if (!f.optional) throw new Error(`${s.id}: ${f.url} returned 404`);
      missing.push(f.file);
      return;
    }
    const body = new Uint8Array(await r.arrayBuffer());
    records.push({
      file: f.file,
      url: f.url,
      bytes: body.byteLength,
      sha256: new Bun.CryptoHasher("sha256").update(body).digest("hex"),
    });
    await Bun.write(path, f.gzip ? Bun.gzipSync(body) : body);
    if (basename(path).endsWith(".zip")) {
      const p = Bun.spawnSync(["unzip", "-oq", path, "-d", dir]);
      if (p.exitCode !== 0) throw new Error(`${s.id}: unzip failed: ${p.stderr.toString()}`);
      await rm(path);
    }
  });

  const dropped: string[] = [];
  if (s.drop)
    for (const name of await readdir(dir, { recursive: true }))
      if (s.drop.test(name)) {
        await rm(join(dir, name), { recursive: true, force: true });
        dropped.push(name);
      }

  records.sort((a, b) => a.file.localeCompare(b.file));
  return {
    origin: s.origin,
    licence: s.licence,
    fetched_at: new Date().toISOString(),
    downloads: records,
    dropped,
    missing: missing.sort(),
  };
}

const args = process.argv.slice(2);
const force = args.includes("--force");
const only = args.filter((a) => !a.startsWith("--"));
const manifestPath = join(RAW, "manifest.json");
const manifest: Record<string, Awaited<ReturnType<typeof fetchSource>>> = (await Bun.file(
  manifestPath,
).exists())
  ? await Bun.file(manifestPath).json()
  : {};

let failed = 0;
for (const s of SOURCES) {
  if (only.length ? !only.includes(s.id) : manifest[s.id] && !force) continue;
  const t0 = performance.now();
  try {
    const m = await fetchSource(s, force);
    manifest[s.id] = m;
    await Bun.write(manifestPath, JSON.stringify(manifest, null, 2));
    const mb = m.downloads.reduce((n, d) => n + d.bytes, 0) / 1e6;
    console.log(
      `ok    ${s.id.padEnd(18)} ${String(m.downloads.length).padStart(4)} downloads ${mb.toFixed(1).padStart(7)} MB ${((performance.now() - t0) / 1000).toFixed(0)}s` +
        (m.dropped.length ? `  dropped: ${m.dropped.join(", ")}` : "") +
        (m.missing.length ? `  not published: ${m.missing.length}` : ""),
    );
  } catch (e) {
    failed++;
    console.error(`FAIL  ${s.id}: ${(e as Error).message}`);
  }
}
process.exit(failed ? 1 : 0);
