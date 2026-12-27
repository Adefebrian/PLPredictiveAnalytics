/**
 * Crests as cut-out boards. The real crest is drawn once from data/crests, its
 * outline is traced from the alpha channel, and the outline is extruded, so every
 * board has the true silhouette of its club.
 */
import * as THREE from "three/webgpu";
import { crestImage, drawCrest, inkOf } from "../lib/cutout.ts";

export type CrestBoard = {
  slug: string;
  texture: THREE.CanvasTexture;
  geometry: THREE.ExtrudeGeometry;
  aspect: number;
  ready: true;
};

/** The largest outline of the alpha mask, grown by `grow` pixels, as a closed ring. */
function outline(img: HTMLImageElement, n: number, grow: number): [number, number][] {
  const pad = grow + 3,
    { ink } = inkOf(img, n, pad),
    d = new Uint8Array(n * n);
  // growing the shape a little also joins loose parts such as stars and ribbons
  for (let i = 0; i < n * n; i++)
    if (ink[i])
      for (let a = -grow; a <= grow; a++)
        for (let b = -grow; b <= grow; b++)
          if (a * a + b * b <= grow * grow) {
            const x = (i % n) + a,
              y = ((i / n) | 0) + b;
            if (x >= 0 && y >= 0 && x < n && y < n) d[y * n + x] = 1;
          }
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < n && y < n && d[y * n + x] === 1;
  // label regions, keep the biggest, then walk its border (Moore neighbourhood)
  const lab = new Int32Array(n * n);
  let best = 0,
    bestN = 0,
    id = 0;
  for (let i = 0; i < n * n; i++)
    if (!lab[i] && on(i % n, (i / n) | 0)) {
      id++;
      let cnt = 0;
      const st = [i];
      lab[i] = id;
      while (st.length) {
        const j = st.pop()!,
          x = j % n,
          y = (j / n) | 0;
        cnt++;
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          const k = (y + dy) * n + x + dx;
          if (on(x + dx, y + dy) && !lab[k]) {
            lab[k] = id;
            st.push(k);
          }
        }
      }
      if (cnt > bestN) {
        bestN = cnt;
        best = id;
      }
    }
  const inb = (x: number, y: number) => x >= 0 && y >= 0 && x < n && y < n && lab[y * n + x] === best;
  let sx = 0,
    sy = 0;
  outer: for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++)
      if (inb(x, y)) {
        sx = x;
        sy = y;
        break outer;
      }
  const dirs = [
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 1],
    [-1, 0],
    [-1, -1],
    [0, -1],
    [1, -1],
  ] as const;
  const ring: [number, number][] = [];
  let x = sx,
    y = sy,
    dir = 0;
  for (let guard = 0; guard < n * 16; guard++) {
    ring.push([x, y]);
    let k = 0;
    for (; k < 8; k++) {
      const q = (dir + 6 + k) % 8,
        [dx, dy] = dirs[q]!;
      if (inb(x + dx, y + dy)) {
        x += dx;
        y += dy;
        dir = q;
        break;
      }
    }
    if (k === 8 || (x === sx && y === sy && ring.length > 4)) break;
  }
  // smooth the pixel steps, then thin
  const m = ring.length,
    sm = ring.map((_, i): [number, number] => {
      let a = 0,
        b = 0,
        w = 0;
      for (let k = -4; k <= 4; k++) {
        const p = ring[(i + k + m) % m]!,
          q = Math.exp(-(k * k) / 7);
        a += p[0] * q;
        b += p[1] * q;
        w += q;
      }
      return [a / w, b / w];
    });
  const keep: [number, number][] = [];
  const rdp = (a: number, b: number) => {
    let far = 0,
      fi = -1;
    const A = sm[a]!,
      B = sm[b % m]!,
      dx = B[0] - A[0],
      dy = B[1] - A[1],
      l = Math.hypot(dx, dy) || 1;
    for (let i = a + 1; i < b; i++) {
      const p = sm[i]!,
        q = Math.abs((p[0] - A[0]) * dy - (p[1] - A[1]) * dx) / l;
      if (q > far) {
        far = q;
        fi = i;
      }
    }
    if (far > 0.32) {
      rdp(a, fi);
      rdp(fi, b);
    } else keep.push(A);
  };
  rdp(0, Math.floor(m / 2));
  rdp(Math.floor(m / 2), m);
  return keep;
}

/** A board one unit tall, base at y = 0, facing +z. */
export async function makeBoard(slug: string, px: number, aniso: number, depth = 0.035): Promise<CrestBoard> {
  const img = await crestImage(slug),
    n = 256,
    ring = outline(img, n, 5);
  const xs = ring.map((p) => p[0]),
    ys = ring.map((p) => p[1]),
    x0 = Math.min(...xs),
    x1 = Math.max(...xs),
    y1 = Math.max(...ys),
    h = y1 - Math.min(...ys);
  const shape = new THREE.Shape(ring.map(([x, y]) => new THREE.Vector2((x - (x0 + x1) / 2) / h, (y1 - y) / h)));
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelSize: 0.006,
    bevelThickness: 0.006,
    bevelSegments: 2,
    curveSegments: 1,
  });
  // the crest lies on the front face: map metres on the board back to pixels of the drawing
  const uv = geometry.getAttribute("uv") as THREE.BufferAttribute,
    p = geometry.getAttribute("position");
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (p.getX(i) * h + (x0 + x1) / 2) / n, 1 - (y1 - p.getY(i) * h) / n);
  const c = document.createElement("canvas");
  c.width = c.height = px;
  const g = c.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  const k = px / n;
  drawCrest(g, img, 8 * k, 8 * k, (n - 16) * k);
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = aniso;
  return { slug, texture, geometry, aspect: (x1 - x0) / h, ready: true };
}
