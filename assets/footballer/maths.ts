/** A small kit for turns (quaternions, x y z w) on flat arrays. */
export type A = Float32Array | Float64Array | number[];
export const mul = (o: A, i: number, a: A, j: number, b: A, k: number) => {
  const ax = a[j]!, ay = a[j + 1]!, az = a[j + 2]!, aw = a[j + 3]!, bx = b[k]!, by = b[k + 1]!, bz = b[k + 2]!, bw = b[k + 3]!;
  o[i] = aw * bx + ax * bw + ay * bz - az * by; o[i + 1] = aw * by - ax * bz + ay * bw + az * bx; o[i + 2] = aw * bz + ax * by - ay * bx + az * bw; o[i + 3] = aw * bw - ax * bx - ay * by - az * bz;
};
export const turnBy = (o: A, i: number, q: A, j: number, x: number, y: number, z: number) => {
  const qx = q[j]!, qy = q[j + 1]!, qz = q[j + 2]!, qw = q[j + 3]!, tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  o[i] = x + qw * tx + qy * tz - qz * ty; o[i + 1] = y + qw * ty + qz * tx - qx * tz; o[i + 2] = z + qw * tz + qx * ty - qy * tx;
};
/** The shortest turn that takes direction a to direction b, written into q. */
export const fromTo = (q: A, ax: number, ay: number, az: number, bx: number, by: number, bz: number) => {
  const la = Math.hypot(ax, ay, az) || 1, lb = Math.hypot(bx, by, bz) || 1; ax /= la; ay /= la; az /= la; bx /= lb; by /= lb; bz /= lb;
  const w = 1 + ax * bx + ay * by + az * bz; if (w < 1e-6) { q[0] = 0; q[1] = 1; q[2] = 0; q[3] = 0; return; }
  const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, l = Math.hypot(x, y, z, w); q[0] = x / l; q[1] = y / l; q[2] = z / l; q[3] = w / l;
};

export const at = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));
export const ease = (t: number) => { const u = at(t, 0, 1); return u * u * (3 - 2 * u); };
export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
