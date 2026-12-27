/**
 * Live mode without the laptop: what .github/workflows/live.yml needs around run.ts.
 *
 *   bun scripts/live/cloud.ts due              is there a finished match live has not learned? Needs nothing but calendar.json
 *   bun scripts/live/cloud.ts data-up          once per base, from the laptop: the files the engine reads, into the closed store
 *   bun scripts/live/cloud.ts pull             data and the state of the last run, from the closed store
 *   bun scripts/live/cloud.ts push <folder>    the new pack (prototype/tools/live-pack.ts), the state, and last the switch
 *
 * Two stores in Cloudflare R2. ENGINE is closed: third-party data and the state of live mode, never handed out. SITE is what
 * prototype/edge/worker.ts reads from. The switch, live/now.json, is sent after everything else, so a run that breaks off
 * anywhere leaves the last forecast standing. `--local <folder>` uses folders on this machine instead, for rehearsals.
 */
import { existsSync, readdirSync, readlinkSync } from "node:fs";
import { cp, mkdir, rename, rm } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import type { Now } from "../../prototype/edge/live.ts";
import { arg, BASE, run, say, sha, stop } from "./run.ts";

const ROOT = resolve(import.meta.dir, "../.."),
  ENGINE = "pl-adefebrian-engine",
  SITE = "pl-adefebrian-live",
  TMP = join(ROOT, "data/processed/live/cloud"),
  LOCAL = arg("local", "");
/** How many packs stay in the store, so a page that was opened before an update still finds its own. */
const KEEP = 4;
/** Hours from a kick-off until its result can be expected at the source. */
const AFTER = 2.6;
/** And how long a match may be the reason for a run. A postponed one would otherwise start three runs a day until its new date; its result comes along with the next match. */
const FOR = 48;

/* ---------- the store ---------- */
const WRANGLER = ["npx", "--yes", "wrangler@4.177.0"];
/** On a new machine the first call installs wrangler. Several first calls at once install it over each other and leave it broken, so all wait for one. */
let installed: Promise<void> | null = null;
export const install = () =>
  (installed ??= (async () => {
    const r = await run([...WRANGLER, "--version"], ROOT, { WRANGLER_SEND_METRICS: "false" });
    if (r.code !== 0) stop(`wrangler could not be installed: ${r.text.slice(-600)}`);
  })());
const wrangler = async (...a: string[]) => {
  await install();
  for (let k = 1; ; k++) {
    const r = await run([...WRANGLER, "r2", "object", ...a, "--remote"], ROOT, { WRANGLER_SEND_METRICS: "false" });
    if (r.code === 0) return true;
    if (/does not exist|not found|404/i.test(r.text)) return false;
    if (k === 3) stop(`wrangler ${a[0]} ${a[1]}: ${r.text.slice(-600)}`);
    await Bun.sleep(5000 * k);
  }
};
const put = async (bucket: string, key: string, file: string, type = "application/octet-stream") => {
  if (LOCAL) {
    await mkdir(dirname(join(LOCAL, bucket, key)), { recursive: true });
    await cp(file, join(LOCAL, bucket, key));
  } else if (!(await wrangler("put", `${bucket}/${key}`, "--file", file, "--content-type", type)))
    stop(`the store ${bucket} is not there`);
};
const get = async (bucket: string, key: string, file: string) => {
  await mkdir(dirname(file), { recursive: true });
  if (LOCAL) {
    if (!existsSync(join(LOCAL, bucket, key))) return false;
    await cp(join(LOCAL, bucket, key), file);
    return true;
  }
  return wrangler("get", `${bucket}/${key}`, "--file", file);
};
const drop = async (bucket: string, key: string) => {
  if (LOCAL) await rm(join(LOCAL, bucket, key), { force: true });
  else await wrangler("delete", `${bucket}/${key}`);
};

/** A Mac adds its own notes to every file. The tar of another machine names each of them, thousands of lines, so they are left out here and never hide a real fault. */
const NOTES = /Ignoring unknown extended header keyword/;
const tar = async (...a: string[]) => {
  const r = await run(["tar", ...a], ROOT, { COPYFILE_DISABLE: "1" });
  if (r.code !== 0)
    stop(
      `tar: ${r.text
        .split("\n")
        .filter((l) => !NOTES.test(l))
        .join("\n")
        .slice(0, 1500)}`,
    );
};
const pack = (file: string, paths: string[]) =>
  tar("--no-xattrs", "--exclude=.DS_Store", "--use-compress-program", "zstd -9 -T0", "-cf", file, ...paths);
/** The published forecast is read-only, its folders too. GNU tar closes a folder as soon as the next one comes and then cannot put the rest in; it has to wait until the end. The Mac's tar does so by itself. */
const GNU =
  process.platform === "linux" ? ["--delay-directory-restore", "--exclude=._*", "--warning=no-unknown-keyword"] : [];
const unpack = (file: string, to = ROOT) => tar(...GNU, "--use-compress-program", "zstd -d", "-xf", file, "-C", to);

/* ---------- what there is to do ---------- */
type Calendar = { base: string; matches: [id: string, kickoff_utc: string][] };
const CALENDAR = join(ROOT, "deploy/calendar.json");
async function due() {
  const c = (await Bun.file(CALENDAR).json()) as Calendar,
    until = Date.now() - AFTER * 3600e3,
    past = c.matches.filter(([, t]) => Date.parse(t) < until),
    over = past.length,
    late = past.some(([, t]) => Date.parse(t) > Date.now() - FOR * 3600e3);
  const r = await fetch(`${arg("site", "https://pl.adefebrian.com")}/live/now.json`, { cache: "no-store" }).catch(
      () => null,
    ),
    now = r?.ok ? ((await r.json()) as Now) : null,
    learned = now?.base === c.base ? now.learned_from : 0;
  const yes = (late && over > learned) || process.argv.includes("--always");
  say(
    `${over} matches should be over since ${c.base}, ${late ? "" : `none of them in the last ${FOR} hours, `}live has learned from ${learned}: ${yes ? "a run is due" : "nothing to do"}`,
  );
  if (process.env.GITHUB_OUTPUT) await Bun.write(process.env.GITHUB_OUTPUT, `due=${yes}\n`);
}

/* ---------- the engine's data: laptop to store, once per base ---------- */
const PARTS: Record<string, string[]> = {
  "raw-1": ["transfermarkt"].map((d) => `data/raw/${d}`),
  "raw-2": [
    "wyscout-1718",
    "statsbomb",
    "shots-1421",
    "understat-rosters",
    "injuries",
    "other-leagues",
    "football-datasets",
    "nightly",
    "wikipedia-2627",
    "fbref-2627",
    "season-2627",
    "openfootball",
    "sealed-exam-2",
    "odds-2526",
    "odds-2627",
    "touchline",
    "manifest.json",
  ].map((d) => `data/raw/${d}`),
  base: [
    `data/forecast/${BASE}`,
    "data/forecast/v0",
    "data/forecast/published",
    "data/processed/frozen",
    "data/processed/live/past.csv",
    "data/processed/live/replay.csv",
    "data/processed/elsewhere",
    "data/processed/round-four",
  ],
};
async function dataUp() {
  await mkdir(TMP, { recursive: true });
  if (readlinkSync(join(ROOT, "data/forecast/published")) !== BASE)
    stop(`data/forecast/published does not lead to ${BASE}`);
  const loose = readdirSync(join(ROOT, "data/processed"), { withFileTypes: true })
      .filter((e) => e.isFile() && !e.name.startsWith("."))
      .map((e) => `data/processed/${e.name}`),
    list: Record<string, string> = {};
  for (const [name, paths] of Object.entries(PARTS)) {
    const file = join(TMP, `${name}.tar.zst`);
    await pack(file, name === "base" ? [...paths, ...loose] : paths);
    list[name] = await sha(file);
    say(`${name}: ${(Bun.file(file).size / 1024 ** 2).toFixed(0)} MB`);
    if (Bun.file(file).size > 300 * 1024 ** 2) stop(`${name} is over the 300 MB one upload may have`);
    await put(ENGINE, `data/${BASE}/${name}-${list[name]!.slice(0, 12)}.tar.zst`, file);
  }
  // kept in the repository: a run takes exactly these files and no others
  await Bun.write(join(ROOT, "deploy/engine-data.json"), `${JSON.stringify({ base: BASE, parts: list }, null, 2)}\n`);
  const F = (await Bun.file(join(ROOT, "data/forecast", BASE, "fixtures.json")).json()) as {
    id: string;
    kickoff_utc: string;
    status: string;
  }[];
  await Bun.write(
    CALENDAR,
    `${JSON.stringify({ base: BASE, matches: F.filter((f) => f.status !== "played").map((f) => [f.id, f.kickoff_utc]) } satisfies Calendar)}\n`,
  );
  await rm(TMP, { recursive: true, force: true });
  say("deploy/engine-data.json and deploy/calendar.json written");
}

/* ---------- before and after a run ---------- */
const STATE = "state/live.tar.zst",
  STATE_PATHS = ["data/forecast/live", "data/processed/live/fetched"];
async function pull() {
  const want = (await Bun.file(join(ROOT, "deploy/engine-data.json")).json()) as {
    base: string;
    parts: Record<string, string>;
  };
  if (want.base !== BASE) stop(`engine-data.json is for ${want.base}`);
  await mkdir(TMP, { recursive: true });
  if (!process.argv.includes("--state-only"))
    await Promise.all(
      Object.entries(want.parts).map(async ([name, hash]) => {
        const file = join(TMP, `${name}.tar.zst`);
        if (!(await get(ENGINE, `data/${BASE}/${name}-${hash.slice(0, 12)}.tar.zst`, file)))
          stop(`${name} is not in the store`);
        if ((await sha(file)) !== hash) stop(`${name} is not the file it should be`);
        await unpack(file);
        await rm(file);
        say(`${name} unpacked`);
      }),
    );
  const file = join(TMP, "state.tar.zst");
  if (!(await get(ENGINE, STATE, file)))
    stop("there is no state of live mode in the store: run `push --state-only` once from the laptop");
  // unpacked beside the old one first: a broken file, or a machine that is ahead of the store, changes nothing
  const next = join(TMP, "state"),
    link = "data/forecast/live/latest";
  await mkdir(next, { recursive: true });
  await unpack(file, next);
  const is = readlinkSync(join(next, link)),
    here = existsSync(join(ROOT, link)) ? readlinkSync(join(ROOT, link)) : "";
  if (here > is && !process.argv.includes("--force"))
    stop(`this machine has ${here}, the store only ${is}. Nothing was changed; --force takes the store's`);
  // matches this machine has played out and the store does not know are taken along
  const played = "data/forecast/live/pool";
  if (existsSync(join(ROOT, played))) {
    const { pool } = await import("../../prototype/carry.ts"),
      mine = pool(join(ROOT, played)),
      theirs = pool(join(next, played));
    let more = 0;
    for (const f of readdirSync(join(ROOT, played)))
      if (f.endsWith(".json")) {
        const id = f.slice(0, -5),
          known = await theirs.all(id),
          same = (a: { code: string; from: string; sample: number }, b: typeof a) =>
            a.code === b.code && a.from === b.from && a.sample === b.sample;
        for (const k of await mine.all(id))
          if (
            !known.some((x) => same(x, k)) &&
            known.filter((x) => x.sample === k.sample && x.code === k.code).length < 1 &&
            (await theirs.add(id, k))
          )
            more++;
      }
    if (more) say(`${more} matches played out here are kept`);
  }
  for (const p of STATE_PATHS) {
    await mkdir(dirname(join(ROOT, p)), { recursive: true });
    await rm(join(ROOT, p), { recursive: true, force: true });
    await rename(join(next, p), join(ROOT, p));
  }
  await rm(TMP, { recursive: true, force: true });
  say(`state of ${is}`);
}
const SENT = join(ROOT, "data/forecast/live/sent.json");
async function push() {
  await mkdir(TMP, { recursive: true });
  let gone: string[] = [],
    now: Now | null = null,
    from = "";
  if (!process.argv.includes("--state-only")) {
    from = resolve(process.cwd(), process.argv[3] ?? "");
    now = (await Bun.file(join(from, "live/now.json")).json()) as Now;
    const latest = basename(readlinkSync(join(ROOT, "data/forecast/live/latest")));
    if (!now.stamp.startsWith(latest)) stop(`the pack is of ${now.stamp}, the last run is ${latest}`);
    await put(SITE, `live/${now.stamp}.pack`, join(from, "live", `${now.stamp}.pack`));
    await put(SITE, `live/${now.stamp}.json`, join(from, "live", `${now.stamp}.json`), "application/json");
    const sent = [
      ...(existsSync(SENT) ? ((await Bun.file(SENT).json()) as string[]) : []).filter((s) => s !== now!.stamp),
      now.stamp,
    ];
    gone = sent.slice(0, -KEEP);
    await Bun.write(SENT, JSON.stringify(sent.slice(-KEEP)));
  }
  const file = join(TMP, "state.tar.zst");
  await pack(file, STATE_PATHS);
  await put(ENGINE, STATE, file);
  say(`state sent, ${(Bun.file(file).size / 1024 ** 2).toFixed(0)} MB`);
  if (now) {
    await put(SITE, "live/now.json", join(from, "live/now.json"), "application/json");
    say(`${now.stamp} is shown now, learned from ${now.learned_from}`);
  }
  for (const s of gone) {
    await drop(SITE, `live/${s}.pack`);
    await drop(SITE, `live/${s}.json`);
  }
  await rm(TMP, { recursive: true, force: true });
}

const what = { due, "data-up": dataUp, pull, push }[process.argv[2] ?? ""];
if (!what) {
  console.error("Say what: due, data-up, pull or push");
  process.exit(2);
}
await what().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
