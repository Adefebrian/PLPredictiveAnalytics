/**
 * Crests without their paper. Some of the crest files carry an opaque white sheet
 * behind the drawing, and some are dark ink on nothing: one shows as a white box on a
 * dark page, the other disappears. Every crest is therefore shown as a die-cut: the
 * sheet is cleared from the outside in, and the drawing gets a thin pale edge.
 * The files themselves are never changed or copied; this happens in the page.
 */
import { crestUrl } from "./data.ts";

const images = new Map<string, Promise<HTMLImageElement>>(),
  cuts = new Map<string, Promise<string>>();
export function crestImage(slug: string): Promise<HTMLImageElement> {
  let p = images.get(slug);
  if (!p) {
    p = new Promise((ok, no) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => {
        images.delete(slug);
        no(new Error(`crest ${slug}`));
      };
      i.src = crestUrl(slug);
    });
    images.set(slug, p);
  }
  return p;
}
/** Draws the crest centred in a box, whatever its proportions. */
export function drawCrest(g: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, box: number) {
  const w = img.naturalWidth || 100,
    h = img.naturalHeight || 100,
    k = box / Math.max(w, h);
  g.drawImage(img, x + (box - w * k) / 2, y + (box - h * k) / 2, w * k, h * k);
}
/** Which pixels of an n x n canvas belong to the drawing, sheet excluded. `sheet` says whether there was one. */
export function inkOf(img: HTMLImageElement, n: number, pad: number): { ink: Uint8Array; sheet: boolean } {
  const c = document.createElement("canvas");
  c.width = c.height = n;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  drawCrest(g, img, pad, pad, n - pad * 2);
  const d = g.getImageData(0, 0, n, n).data,
    ink = new Uint8Array(n * n),
    white = (i: number) => d[i * 4 + 3]! > 60 && d[i * 4]! > 232 && d[i * 4 + 1]! > 232 && d[i * 4 + 2]! > 232;
  const k = (n - pad * 2) / Math.max(img.naturalWidth || 1, img.naturalHeight || 1),
    w = (img.naturalWidth || 1) * k,
    h = (img.naturalHeight || 1) * k,
    x0 = (n - w) / 2,
    y0 = (n - h) / 2,
    m = Math.max(3, Math.round(w * 0.09));
  const corner = (cx: number, cy: number) => {
    for (let a = 0; a < m; a++)
      for (let b = 0; b < m - a; b++)
        if (white(Math.round(cy ? y0 + h - 1 - b : y0 + b) * n + Math.round(cx ? x0 + w - 1 - a : x0 + a))) return true;
    return false;
  };
  const sheet = corner(0, 0) && corner(1, 0) && corner(0, 1) && corner(1, 1);
  for (let i = 0; i < n * n; i++) ink[i] = d[i * 4 + 3]! > 100 ? 1 : 0;
  if (sheet) {
    const st: number[] = [],
      seen = new Uint8Array(n * n);
    for (let i = 0; i < n; i++) st.push(i, i * n, i * n + n - 1, (n - 1) * n + i);
    while (st.length) {
      const i = st.pop()!;
      if (seen[i] || (ink[i] && !white(i))) continue;
      seen[i] = 1;
      ink[i] = 0;
      const x = i % n;
      if (x) st.push(i - 1);
      if (x < n - 1) st.push(i + 1);
      if (i >= n) st.push(i - n);
      if (i < n * n - n) st.push(i + n);
    }
  }
  return { ink, sheet };
}
/** An object URL of the die-cut crest, made once per club. */
export function cutout(slug: string): Promise<string> {
  let p = cuts.get(slug);
  if (!p) {
    p = crestImage(slug).then(async (img) => {
      const n = 168,
        pad = 7,
        { ink } = inkOf(img, n, pad),
        m = document.createElement("canvas");
      m.width = m.height = n;
      const g = m.getContext("2d")!,
        im = g.createImageData(n, n);
      for (let i = 0; i < n * n; i++)
        if (ink[i]) {
          im.data[i * 4] = 243;
          im.data[i * 4 + 1] = 245;
          im.data[i * 4 + 2] = 246;
          im.data[i * 4 + 3] = 255;
        }
      g.putImageData(im, 0, 0);
      const o = document.createElement("canvas");
      o.width = o.height = n;
      const q = o.getContext("2d")!;
      for (let a = 0; a < 24; a++) q.drawImage(m, Math.cos((a / 24) * 6.2832) * 4, Math.sin((a / 24) * 6.2832) * 4);
      q.drawImage(m, 0, 0);
      q.globalCompositeOperation = "source-atop";
      drawCrest(q, img, pad, pad, n - pad * 2); // some files carry a faint haze around the drawing: only the cut-out shape is kept
      const b = await new Promise<Blob | null>((ok) => o.toBlob(ok, "image/png"));
      return b ? URL.createObjectURL(b) : crestUrl(slug);
    });
    p.catch(() => cuts.delete(slug));
    cuts.set(slug, p);
  }
  return p;
}
/** The die-cut crest as a decoded image, for drawing. */
export const cutImage = async (slug: string) => {
  const i = new Image();
  i.src = await cutout(slug).catch(() => crestUrl(slug));
  await i.decode();
  return i;
};
