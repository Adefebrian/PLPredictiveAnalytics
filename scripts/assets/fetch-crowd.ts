/**
 * Downloads what the crowd needs beyond the footballers: people in everyday clothes, and sitting, rising, clapping.
 *   bun scripts/assets/fetch-players.ts && bun scripts/assets/fetch-crowd.ts
 *
 * All of it is Microsoft Rocketbox (MIT), from the same repository as fetch-players.ts.
 */
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

const OUT = join(import.meta.dir, "../../data/raw/players3d/rocketbox"),
  RB = "https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/master/",
  agent = { "user-agent": "open-football-research" };
const people = [
  "Male_Adult_02",
  "Male_Adult_18",
  "Wood_Male_01",
  "Female_Adult_01",
  "Female_Adult_05",
  "Female_Adult_09",
  "Female_Adult_14",
  "Male_Child_01",
  "Female_Child_01",
];
const clips = [
  "m_sit_chair_breathe_01",
  "m_sit_chair_idle_look_around",
  "m_sit_chair_idle_neutral_01",
  "m_sit_chair_idle_scratch_head",
  "m_sit_chair_idle_touch_face",
  "m_sit_chair_gestic_thoughtful",
  "m_sit_stand_up_chair_01",
  "f_sit_chair_breathe_01",
  "f_sit_chair_gestic_shrug_02",
  "m_claphands_01",
  "f_cheer_01",
];
/** Two women's faces, saved under the names paint.ts uses. */
const faces = { f001_head_color: "w01_head_color", f005_head_color: "w05_head_color" };

const { tree } = (await (
  await fetch("https://api.github.com/repos/microsoft/Microsoft-Rocketbox/git/trees/master?recursive=1", {
    headers: agent,
  })
).json()) as { tree: { path: string }[] };
const find = (test: (path: string) => boolean, what: string) => {
  const hit = tree.find((t) => test(t.path));
  if (!hit) throw new Error(`not in the library: ${what}`);
  return hit.path;
};
const jobs: [string, string][] = [
  ...people.map((n): [string, string] => [
    find((p) => p.startsWith("Assets/Avatars/") && p.endsWith(`/${n}/Export/${n}.fbx`), n),
    `${n}.fbx`,
  ]),
  // Clips that stay on the spot live in another folder than clips that travel.
  ...clips.map((n): [string, string] => [
    find(
      (p) =>
        p.includes(n === "m_sit_stand_up_chair_01" ? "_motextr_xyz/" : "_motextr_static/") &&
        p.endsWith(`/${n}.max.fbx`),
      n,
    ),
    `${n}.fbx`,
  ]),
  ...Object.entries(faces).map(([from, to]): [string, string] => [
    find((p) => p.startsWith("Assets/Avatars/Adults/") && p.endsWith(`/${from}.tga`), from),
    `${to}.tga`,
  ]),
];
await mkdir(OUT, { recursive: true });
let failed = 0;
const next = async () => {
  for (let j = jobs.shift(); j; j = jobs.shift()) {
    const file = Bun.file(join(OUT, j[1]));
    if ((await file.exists()) && file.size > 0) continue;
    const r = await fetch(RB + j[0].split("/").map(encodeURIComponent).join("/"), {
      headers: agent,
      signal: AbortSignal.timeout(100_000),
    }).catch((e) => ({ ok: false, status: String(e) }) as unknown as Response);
    if (!r.ok) {
      failed++;
      console.log("failed", r.status, j[0]);
      continue;
    }
    const b = await r.arrayBuffer();
    await Bun.write(file, b);
    console.log((b.byteLength / 1e6).toFixed(1).padStart(6), "MB", j[1]);
  }
};
if (process.argv[2] === "--list") for (const [from, to] of jobs) console.log(to.padEnd(38), from);
else {
  await Promise.all(Array.from({ length: 4 }, next));
  console.log(failed ? `${failed} files missing` : "all files present");
  process.exit(failed ? 1 : 0);
}
