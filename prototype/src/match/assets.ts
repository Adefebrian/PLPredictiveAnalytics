/**
 * Files for the figures and the grass. The night modules were written for one self-contained page and read their
 * files as base64 text from elements in the document, so that is where this puts them. Only the heads this match
 * needs are fetched: a head is chosen by `lookOf`, the same call the figures make.
 */
import { take } from "../lib/where.ts";
import { lookOf, type Measured, type Skins } from "../../../assets/footballer/looks.ts";

const text = new Map<string, Promise<string>>();
const base64 = async (url: string): Promise<string> => {
  const r = await take(url);
  const b = new Uint8Array(await r.arrayBuffer()) as Uint8Array & { toBase64?: () => string };
  if (b.toBase64) return b.toBase64();
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};
const get = (url: string) => {
  let p = text.get(url);
  if (!p) {
    p = base64(url);
    p.catch(() => text.delete(url));
    text.set(url, p);
  }
  return p;
};
const put = (id: string, value: string) => {
  let el = document.getElementById(id);
  if (!el) {
    el = document.createElement("div");
    el.id = id;
    el.hidden = true;
    document.body.append(el);
  }
  if (el.textContent !== value) el.textContent = value;
};
const IDS = ["turf", "turf-normal", "crowd", "crowd-looks", "footballer", "figure-pics", "figure-skin"];

export const groundFiles = async () => {
  await Promise.all(
    [
      ["turf", "/turf/turf.webp"],
      ["turf-normal", "/turf/turf-normal.webp"],
      ["crowd", "/figures/crowd/crowd.bin"],
      ["crowd-looks", "/figures/crowd/crowd.webp"],
    ].map(async ([id, url]) => put(id!, await get(url!))),
  );
};
export const figureFiles = async (names: string[], bodies: Record<string, { measured?: unknown }>) => {
  const [bones, skin] = await Promise.all([
    get("/figures/footballer.bin"),
    take("/figures/skin.json").then((r) => r.json() as Promise<Skins>),
  ]);
  put("footballer", bones);
  put("figure-skin", JSON.stringify(skin));
  // the file lists its own parts at the front: only some heads carry hair as a separate piece
  const lead = Uint8Array.from(atob(bones.slice(0, 8)), (c) => c.charCodeAt(0)),
    size = new DataView(lead.buffer).getUint32(0, true),
    front = atob(bones.slice(0, Math.ceil((4 + size) / 3) * 4)).slice(4, 4 + size),
    hairy = new Set((JSON.parse(front) as { meshes: { name: string }[] }).meshes.map((m) => m.name));
  const heads = [...new Set(names.map((n) => lookOf(n, bodies[n]?.measured as Measured | undefined, skin).head))],
    pics: Record<string, string> = {};
  const files = [
    "body.webp",
    "mask.png",
    "body-normal.webp",
    ...heads.flatMap((h) => [
      `${h}.webp`,
      `${h}-normal.webp`,
      `${h}-mask.webp`,
      ...(hairy.has(`${h}-hair`) ? [`${h}-hair.webp`] : []),
    ]),
  ];
  await Promise.all(
    files.map(async (f) => {
      pics[f.replace(/\.\w+$/, "")] = await get(`/figures/${f}`);
    }),
  );
  put("figure-pics", JSON.stringify(pics));
};
/** The texts are large; nobody needs them once the figures stand. */
export const clearFiles = () => {
  for (const id of IDS) document.getElementById(id)?.remove();
  text.clear();
};
