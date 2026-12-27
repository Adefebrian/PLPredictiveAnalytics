/**
 * Downloads the parts the 3D footballers are built from.
 *   bun scripts/assets/fetch-players.ts
 *
 * Bodies, textures, walking, running, idling, cheering: Microsoft Rocketbox (MIT).
 * Football kicks and getting up off the ground: Carnegie Mellon motion capture, BVH conversion by Bruce Hahne
 * (free for any use, asks for a credit).
 */
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { HEADS } from "./heads.ts";

const OUT = join(import.meta.dir, "../../data/raw/players3d");
const RB = "https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/master/";
const CMU = "https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/master/";
const bodies = { Sports_Male_02: ["m301", false], Sports_Male_03: ["m300", true] } as const;
const clips = [
  "m_idle_neutral_01",
  "m_idle_neutral_02",
  "m_idle_breathe_01",
  "m_walk_neutral_01",
  "m_walk_fast_01",
  "m_run_slow_01",
  "m_run_neutral_01",
  "m_run_fast_01",
  "m_run_fast_02",
  "m_run_start",
  "m_run_stop",
  "m_cheer_01",
  "m_cheer_02",
  "m_cheer_03",
  "m_cheer_04",
];

const jobs: [string, string][] = [
  [RB + "LICENSE.md", "rocketbox/LICENSE.md"],
  [RB + "README.md", "rocketbox/README.md"],
  [CMU + "READMEFIRST.txt", "cmu/READMEFIRST.txt"],
];
for (const [name, [code, hair]] of Object.entries(bodies)) {
  const dir = `Assets/Avatars/Professions/${name}`;
  jobs.push([`${RB}${dir}/Export/${name}.fbx`, `rocketbox/${name}.fbx`]);
  for (const part of ["body", "head"])
    for (const map of ["color", "normal", "specular"])
      jobs.push([`${RB}${dir}/Textures/${code}_${part}_${map}.tga`, `rocketbox/${code}_${part}_${map}.tga`]);
  if (hair) jobs.push([`${RB}${dir}/Textures/${code}_opacity_color.tga`, `rocketbox/${code}_opacity_color.tga`]);
}
// Heads only, from the same library, so eleven players are not eleven copies.
const listing = (await (
  await fetch("https://api.github.com/repos/microsoft/Microsoft-Rocketbox/git/trees/master?recursive=1", {
    headers: { "user-agent": "open-football-research" },
  })
).json()) as { tree: { path: string }[] };
for (const [id, name] of Object.entries(HEADS))
  for (const { path } of listing.tree) {
    if (id === "s02" || id === "s03" || !path.includes(`/${name}/`) || !path.startsWith("Assets/Avatars/")) continue;
    if (path.endsWith(`/${name}.fbx`) && !/facial/i.test(path)) jobs.push([RB + path, `rocketbox/${name}.fbx`]);
    const map = path.match(/_(head_(?:color|normal)|opacity_color)\.tga$/);
    if (map) jobs.push([RB + path, `rocketbox/${id}_${map[1]}.tga`]);
  }
// Clips that stay on the spot live in another folder than clips that travel.
for (const c of clips)
  jobs.push([
    `${RB}Assets/Animations/all_animations_max_motextr_${/idle|cheer_0[134]/.test(c) ? "static" : "xy"}/${c}.max.fbx`,
    `rocketbox/${c}.fbx`,
  ]);
for (const c of [
  "10_01",
  "10_02",
  "10_03",
  "10_05",
  "10_06",
  "11_01",
  "77_16",
  "77_18",
  "143_22",
  "90_16",
  "90_18",
  "87_03",
  "16_03",
])
  jobs.push([`${CMU}data/${c.split("_")[0]!.padStart(3, "0")}/${c}.bvh`, `cmu/${c}.bvh`]);

await Promise.all(["rocketbox", "cmu"].map((d) => mkdir(join(OUT, d), { recursive: true })));
let failed = 0;
const next = async () => {
  for (let j = jobs.shift(); j; j = jobs.shift()) {
    const file = Bun.file(join(OUT, j[1]));
    if ((await file.exists()) && file.size > 0) continue;
    const r = await fetch(j[0], {
      headers: { "user-agent": "open-football-research" },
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
await Promise.all(Array.from({ length: 6 }, next));
console.log(failed ? `${failed} files missing` : "all files present");
process.exit(failed ? 1 : 0);
