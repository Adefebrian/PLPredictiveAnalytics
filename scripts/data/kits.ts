/**
 * What every club really wears this season: colours and the kind of pattern.
 *
 *   bun scripts/data/kits.ts        writes data/kits.json
 *
 * Source: the kit boxes on each club's English Wikipedia page and season page
 * (CC BY-SA 4.0). The small pattern pictures there are only measured, for their
 * colours and for whether they are striped, hooped, halved or plain. They are
 * not copied, and neither are sponsors or makers' marks.
 */
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { inflateSync } from "node:zlib";

const ROOT = resolve(import.meta.dir, "../.."),
  CACHE = join(ROOT, "data/raw/kits"),
  UA = { "user-agent": "football-forecast-research/0.1 (open-source, non-commercial)" };
type Rgb = [number, number, number];
export type Pattern = "plain" | "stripes" | "hoops" | "halves" | "band" | "sash";
export type Shirt = {
  shirt: string;
  second: string;
  sleeve: string;
  shorts: string;
  socks: string;
  pattern: Pattern;
  /** How many stripes or hoops cross the front. */ count: number;
  season: boolean;
};
await mkdir(CACHE, { recursive: true });
const clubs = (await Bun.file(join(ROOT, "data/clubs.json")).json()) as {
  slug: string;
  name: string;
  wikipedia?: string;
}[];
/** Asks Wikipedia; when it wants a pause it gets one, and the reason is shown if it never answers. */
const wiki = async (params: string) => {
  let why = "";
  for (let i = 0; i < 6; i++) {
    const r = await fetch(
      `https://en.wikipedia.org/w/api.php?format=json&formatversion=2&maxlag=5&action=query&redirects=1&${params}`,
      { headers: UA },
    );
    if (r.ok) {
      const j = (await r.json()) as any;
      if (j.query) return j;
      why = JSON.stringify(j.error);
    } else why = `status ${r.status}`;
    await Bun.sleep(Math.max(8, Number(r.headers.get("retry-after")) || 0) * 1000 * (i + 1));
  }
  throw new Error(`Wikipedia did not answer: ${why}`);
};

/* ---------- which pages ---------- */
const FULL: Record<string, string> = {
  bournemouth: "AFC Bournemouth",
  sunderland: "Sunderland A.F.C.",
  "hull-city": "Hull City A.F.C.",
  "swansea-city": "Swansea City A.F.C.",
  wrexham: "Wrexham A.F.C.",
};
const page = (c: (typeof clubs)[number]) =>
  FULL[c.slug] ?? `${c.name.replace(/ (A\.?)?F\.?C\.?$/i, "").replace(/^A\.?F\.?C\.? /i, "")} F.C.`;
const season = (t: string) => `2026–27 ${t} season`,
  text = new Map<string, string>();
const titles = clubs.flatMap((c) => [page(c), season(page(c))]);
for (let i = 0; i < titles.length; i += 10) {
  const q = await wiki(
      `prop=revisions&rvprop=content&rvslots=main&titles=${encodeURIComponent(titles.slice(i, i + 10).join("|"))}`,
    ),
    back = new Map<string, string>(
      [...(q.query.normalized ?? []), ...(q.query.redirects ?? [])].map((x: any) => [x.to, x.from]),
    );
  for (const p of q.query.pages) {
    const t = p.revisions?.[0]?.slots.main.content;
    if (t) {
      let n = p.title as string;
      text.set(n, t);
      while (back.has(n)) {
        n = back.get(n)!;
        text.set(n, t);
      }
    }
  }
}

/* ---------- small pictures ---------- */
/** Reads a PNG of any common colour type into RGBA. */
const png = (b: Uint8Array): { w: number; h: number; px: Uint8Array } => {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let o = 8,
    w = 0,
    h = 0,
    depth = 8,
    type = 6,
    woven = false,
    plte: Uint8Array | null = null,
    trns: Uint8Array | null = null;
  const parts: Uint8Array[] = [];
  while (o < b.length) {
    const n = v.getUint32(o),
      k = String.fromCharCode(...b.subarray(o + 4, o + 8)),
      d = b.subarray(o + 8, o + 8 + n);
    if (k === "IHDR") {
      w = v.getUint32(o + 8);
      h = v.getUint32(o + 12);
      depth = d[8]!;
      type = d[9]!;
      woven = !!d[12];
    } else if (k === "PLTE") plte = d;
    else if (k === "tRNS") trns = d;
    else if (k === "IDAT") parts.push(d);
    o += n + 12;
  }
  const raw = inflateSync(Buffer.concat(parts)),
    ch = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[type]!,
    bits = ch * depth,
    bpp = Math.max(1, bits >> 3),
    out = new Uint8Array(w * h * 4);
  let from = 0;
  // Interlaced pictures hold seven smaller ones, each a sparse grid of the whole.
  for (const [x0, y0, dx, dy] of woven
    ? ([
        [0, 0, 8, 8],
        [4, 0, 8, 8],
        [0, 4, 4, 8],
        [2, 0, 4, 4],
        [0, 2, 2, 4],
        [1, 0, 2, 2],
        [0, 1, 1, 2],
      ] as const)
    : ([[0, 0, 1, 1]] as const)) {
    const pw = Math.ceil((w - x0) / dx),
      ph = Math.ceil((h - y0) / dy),
      stride = Math.ceil((pw * bits) / 8);
    if (pw <= 0 || ph <= 0) continue;
    let prev = new Uint8Array(stride);
    for (let y = 0; y < ph; y++) {
      const f = raw[from]!,
        line = Uint8Array.from(raw.subarray(from + 1, from + 1 + stride));
      from += stride + 1;
      for (let i = 0; i < stride; i++) {
        const a = i >= bpp ? line[i - bpp]! : 0,
          u = prev[i]!,
          c = i >= bpp ? prev[i - bpp]! : 0;
        let p = 0;
        if (f === 1) p = a;
        else if (f === 2) p = u;
        else if (f === 3) p = (a + u) >> 1;
        else if (f === 4) {
          const e = a + u - c,
            pa = Math.abs(e - a),
            pb = Math.abs(e - u),
            pc = Math.abs(e - c);
          p = pa <= pb && pa <= pc ? a : pb <= pc ? u : c;
        }
        line[i] = line[i]! + p;
      }
      prev = line;
      for (let x = 0; x < pw; x++) {
        const s = (k: number) => {
            const bit = x * bits + k * depth;
            return depth === 16
              ? line[bit >> 3]!
              : depth === 8
                ? line[bit >> 3]!
                : (line[bit >> 3]! >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
          },
          g = (n: number) => (depth < 8 && type !== 3 ? Math.round((n * 255) / ((1 << depth) - 1)) : n),
          q = ((y0 + y * dy) * w + x0 + x * dx) * 4;
        if (type === 3) {
          const i = s(0);
          out.set([plte![i * 3]!, plte![i * 3 + 1]!, plte![i * 3 + 2]!, trns && i < trns.length ? trns[i]! : 255], q);
        } else if (type === 0 || type === 4) {
          const i = g(s(0));
          out.set([i, i, i, type === 4 ? g(s(1)) : trns && trns[1] === s(0) ? 0 : 255], q);
        } else out.set([g(s(0)), g(s(1)), g(s(2)), type === 6 ? g(s(3)) : 255], q);
      }
    }
  }
  return { w, h, px: out };
};
let fetched = 0;
const missing: string[] = [];
const picture = async (part: string, code: string) => {
  const name = `Kit_${part}${code}.png`,
    file = Bun.file(join(CACHE, name.replace(/[^\w.-]/g, "_")));
  if (await file.exists()) return file.size ? png(await file.bytes()) : null;
  // One picture at a time, slowly; when the server asks for a pause it gets one.
  let r: Response;
  for (let i = 0; ; i++) {
    try {
      r = await fetch(`https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(name)}`, {
        headers: UA,
      });
    } catch (e) {
      if (i === 6) throw e;
      console.error(`${name}: no connection, trying again in 15 s`);
      await Bun.sleep(15000);
      continue;
    }
    fetched++;
    await Bun.sleep(2500);
    if (r.status !== 429) break;
    if (i === 6) throw new Error("the image server still wants a pause; run again later");
    const wait = Math.max(20, Number(r.headers.get("retry-after")) || 0);
    console.error(`${name}: asked to pause, waiting ${wait} s`);
    await Bun.sleep(wait * 1000);
  }
  if (fetched % 10 === 0) console.error(`${fetched} pictures`);
  if (!r.ok) {
    missing.push(name);
    await Bun.write(file, "");
    return null;
  }
  const b = new Uint8Array(await r.arrayBuffer());
  await Bun.write(file, b);
  return png(b);
};

/* ---------- measuring ---------- */
const hex = (c: Rgb) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`,
  rgb = (h: string): Rgb => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb,
  gap = (a: Rgb, b: Rgb) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
type Pic = { w: number; h: number; px: Uint8Array };
/** The picture laid over the base colour. */
const over = (p: Pic | null, base: Rgb, x0: number, x1: number, y0: number, y1: number): Rgb[][] => {
  const o: Rgb[][] = [];
  for (let y = y0; y < y1; y++) {
    const r: Rgb[] = [];
    for (let x = x0; x < x1; x++) {
      const i = p && x < p.w && y < p.h ? (y * p.w + x) * 4 : -1,
        a = i < 0 ? 0 : p!.px[i + 3]! / 255;
      r.push([0, 1, 2].map((k) => base[k]! * (1 - a) + (i < 0 ? 0 : p!.px[i + k]!) * a) as Rgb);
    }
    o.push(r);
  }
  return o;
};
/** Largest groups of alike pixels, biggest first. */
const groups = (g: Rgb[][]) => {
  const out: { c: Rgb; n: number }[] = [];
  for (const c of g.flat()) {
    const m = out.find((q) => gap(q.c, c) < 58);
    if (m) {
      for (let k = 0; k < 3; k++) m.c[k] = (m.c[k]! * m.n + c[k]!) / (m.n + 1);
      m.n++;
    } else out.push({ c: [...c], n: 1 });
  }
  const n = g.flat().length;
  return out.sort((a, b) => b.n - a.n).map((q) => ({ c: q.c, share: q.n / n }));
};
const read = (p: Pic | null, base: Rgb): { main: Rgb; other: Rgb | null; pattern: Pattern; count: number } => {
  // The body picture is 38 wide with the shirt about 7..31 across; the collar and hem are left out.
  const g = over(p, base, 8, 30, 14, 50),
    top = groups(g);
  let main = top[0]!.c,
    other =
      top
        .filter((q, i) => i && q.share > 0.1 && gap(q.c, main) > 75)
        .sort((a, b) => gap(b.c, main) * Math.sqrt(b.share) - gap(a.c, main) * Math.sqrt(a.share))[0]?.c ?? null; // blurred edges make in-between colours, so distance counts as well as size
  if (!other)
    return {
      main,
      other: top[1] && top[1].share > 0.03 && gap(top[1].c, main) > 75 ? top[1].c : null,
      pattern: "plain",
      count: 0,
    };
  const is = g.map((r) => r.map((c) => (gap(c, other) < gap(c, main) ? 1 : 0))),
    H = is.length,
    W = is[0]!.length,
    col = Array.from({ length: W }, (_, x) => is.reduce((s, r) => s + r[x]!, 0) / H),
    row = is.map((r) => r.reduce((s, v) => s + v, 0) / W),
    spread = (a: number[]) => {
      const m = a.reduce((x, y) => x + y, 0) / a.length;
      return a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length;
    },
    flips = (a: number[]) => {
      let n = 0,
        s = a[0]! > 0.5;
      for (const v of a)
        if (v > 0.5 !== s && Math.abs(v - 0.5) > 0.12) {
          n++;
          s = v > 0.5;
        }
      return n;
    };
  const slope = Array.from({ length: W }, () => [0, 0]);
  is.forEach((q, y) =>
    q.forEach((v, x) => {
      const d = Math.floor(((x / W + y / H) * W) / 2);
      slope[d]![0]! += v;
      slope[d]![1]!++;
    }),
  );
  const tilt = slope.filter((q) => q[1]! > 6).map((q) => q[0]! / q[1]!);
  const c = spread(col),
    r = spread(row),
    t = spread(tilt),
    share = col.reduce((x, y) => x + y, 0) / W,
    left = col.slice(0, W / 2).reduce((x, y) => x + y, 0) / (W / 2),
    right = col.slice(W / 2).reduce((x, y) => x + y, 0) / (W / 2);
  // A pinstripe is a detail of a plain shirt; only broad stripes change what colour a shirt is.
  if (share < 0.22 && !(t > c * 1.5 && t > r * 1.5)) return { main, other, pattern: "plain", count: 0 };
  if (t > c * 1.5 && t > r * 1.5 && t > 0.05) return { main, other, pattern: "sash", count: 1 };
  if (c > r * 1.5 && c > 0.04) {
    if (Math.abs(left - right) > 0.6 && flips(col) <= 2) return { main, other, pattern: "halves", count: 1 };
    // The colour down the middle is named first, so the page can start its stripes from there.
    if (flips(col) >= 2 && flips(col) < 12) {
      if (col[W >> 1]! > 0.5) [main, other] = [other, main];
      return { main, other, pattern: "stripes", count: flips(col) + 1 };
    }
  }
  if (r > c * 1.5 && r > 0.12) {
    if (flips(row) >= 3) return { main, other, pattern: "hoops", count: flips(row) + 1 };
    if (flips(row) === 2 && row[H >> 1]! > 0.5) return { main, other, pattern: "band", count: 1 };
  }
  return { main, other, pattern: "plain", count: 0 };
};
const flat = (p: Pic | null, base: Rgb): Rgb =>
  p
    ? groups(
        over(p, base, Math.floor(p.w * 0.25), Math.ceil(p.w * 0.75), Math.floor(p.h * 0.25), Math.ceil(p.h * 0.75)),
      )[0]!.c
    : base;

/** Read by eye from the same picture where a large emblem hides the stripes from the measurement. */
const SEEN: Record<string, Partial<Shirt>> = {
  "bournemouth/home": { shirt: "#000000", second: "#ff2c2c", pattern: "stripes", count: 5 },
};
/** No kit box at the source: colours as the club's article puts them in words ("red and white", away "traditionally white"), the red taken from the crest. Not measured, and marked so. */
const WORDED: Record<string, { home: Shirt; away: Shirt | null; third: Shirt | null; source: string; worded: true }> = {
  "bristol-city": {
    home: {
      shirt: "#e21f29",
      second: "#ffffff",
      sleeve: "#e21f29",
      shorts: "#ffffff",
      socks: "#e21f29",
      pattern: "plain",
      count: 0,
      season: false,
    },
    away: {
      shirt: "#ffffff",
      second: "#e21f29",
      sleeve: "#ffffff",
      shorts: "#ffffff",
      socks: "#ffffff",
      pattern: "plain",
      count: 0,
      season: false,
    },
    third: null,
    source: "https://en.wikipedia.org/wiki/Bristol_City_F.C.#Colours_and_badge",
    worded: true,
  },
};
const result: Record<string, { home: Shirt; away: Shirt | null; third: Shirt | null; source: string }> = {},
  notes: string[] = [];
for (const c of clubs) {
  const t = [season(page(c)), page(c)].map((n) => ({ n, box: text.get(n) })).filter((x) => x.box) as {
    n: string;
    box: string;
  }[];
  const field = (box: string, k: string) =>
    box.match(new RegExp(`\\|\\s*${k}\\s*=[ \\t]*([^\\n|}<]*)`, "i"))?.[1]?.trim() ?? "";
  // The page that names a pattern made for 2026/27 wins; a season page without a kit box falls back to the club's page.
  const ranked = t.toSorted(
    (a, b) =>
      Number(/2627/.test(field(b.box, "pattern_b1"))) - Number(/2627/.test(field(a.box, "pattern_b1"))) ||
      Number(!!field(b.box, "body1")) - Number(!!field(a.box, "body1")),
  );
  let best = ranked[0]!;
  if (!best) {
    notes.push(`${c.slug}: no page`);
    continue;
  }
  const one = async (n: number): Promise<Shirt | null> => {
    const g = (k: string) => field(best.box, `${k}${n}`),
      code = g("pattern_b");
    if (!code && !g("body")) return null;
    const base = (k: string): Rgb => (/^[0-9a-f]{6}$/i.test(g(k)) ? rgb(g(k)) : [255, 255, 255]),
      known = (k: string) => /^[0-9a-f]{6}$/i.test(g(k)),
      body = read(code && n < 3 ? await picture("body", code) : null, base("body")),
      arm = known("leftarm")
        ? base("leftarm")
        : g("pattern_la") && n < 3
          ? flat(await picture("left_arm", g("pattern_la")), base("leftarm"))
          : body.main;
    const shorts =
        !known("shorts") && g("pattern_sh") && n < 3
          ? flat(await picture("shorts", g("pattern_sh")), base("shorts"))
          : base("shorts"),
      socks =
        !known("socks") && g("pattern_so") && n < 3
          ? flat(await picture("socks", g("pattern_so")), base("socks"))
          : base("socks");
    return {
      shirt: hex(body.main),
      second: hex(body.other ?? (gap(arm, body.main) > 75 ? arm : shorts)),
      sleeve: hex(arm),
      shorts: hex(shorts),
      socks: hex(socks),
      pattern: body.pattern,
      count: body.count,
      season: /26-?27/.test(code),
    };
  };
  let home = await one(1);
  if (!home && ranked[1]) {
    best = ranked[1];
    home = await one(1);
  }
  if (!home && WORDED[c.slug]) {
    result[c.slug] = WORDED[c.slug]!;
    notes.push(`${c.slug}: colours from the wording of its article, not measured`);
    continue;
  }
  if (!home) {
    notes.push(`${c.slug}: no kit on ${best.n}`);
    continue;
  }
  result[c.slug] = {
    home: { ...home, ...SEEN[`${c.slug}/home`] },
    away: await one(2),
    third: await one(3),
    source: `https://en.wikipedia.org/wiki/${encodeURIComponent(best.n.replaceAll(" ", "_"))}`,
  };
  await Bun.write(join(ROOT, "data/kits.json"), `${JSON.stringify(result, null, 1)}\n`); // kept after every club, so a dropped connection loses nothing
}
await Bun.write(join(ROOT, "data/kits.json"), `${JSON.stringify(result, null, 1)}\n`);
console.log(
  `${Object.keys(result).length}/${clubs.length} clubs, this season's home shirt ${Object.values(result).filter((k) => k.home.season).length}, away ${Object.values(result).filter((k) => k.away?.season).length}, third ${Object.values(result).filter((k) => k.third?.season).length}; ${fetched} pictures fetched, ${missing.length} missing`,
);
if (notes.length) console.log(notes.join("\n"));
for (const [s, k] of Object.entries(result))
  console.log(
    s.padEnd(26),
    ...(["home", "away"] as const).map((w) =>
      k[w]
        ? `${w} ${k[w]!.shirt} ${k[w]!.pattern}${k[w]!.count || ""}/${k[w]!.second} arm ${k[w]!.sleeve} ${k[w]!.shorts} ${k[w]!.socks}`
        : `${w} none`,
    ),
  );
