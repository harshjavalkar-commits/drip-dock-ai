/** Small signed-distance toolkit: shapes are functions that are negative inside. */
export type Sdf = (x: number, y: number, z: number) => number;
export type V3 = [number, number, number];

export const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const step = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const smin = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
export const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);

export const ell =
  (c: V3, r: V3): Sdf =>
  (x, y, z) => {
    const a = (x - c[0]) / r[0];
    const b = (y - c[1]) / r[1];
    const d = (z - c[2]) / r[2];
    const k0 = Math.hypot(a, b, d);
    const k1 = Math.hypot(a / r[0], b / r[1], d / r[2]);
    return k1 < 1e-9 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1;
  };

/** Position along a segment (0 to 1) and distance to its axis. */
export function along(x: number, y: number, z: number, a: V3, b: V3): [number, number] {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const px = x - a[0];
  const py = y - a[1];
  const pz = z - a[2];
  const t = clamp((px * ux + py * uy + pz * uz) / (ux * ux + uy * uy + uz * uz));
  return [t, Math.hypot(px - ux * t, py - uy * t, pz - uz * t)];
}
export const cone =
  (a: V3, b: V3, ra: number, rb = ra): Sdf =>
  (x, y, z) => {
    const [t, d] = along(x, y, z, a, b);
    return d - mix(ra, rb, t);
  };

/** Smooth curve through [y, value] points, highest y first or last. */
export function curve(points: [number, number][]) {
  const p = [...points].sort((a, b) => a[0] - b[0]);
  return (y: number) => {
    if (y <= p[0]![0]) return p[0]![1];
    for (let i = 1; i < p.length; i++)
      if (y <= p[i]![0]) {
        const t = (y - p[i - 1]![0]) / (p[i]![0] - p[i - 1]![0]);
        const slope = (j: number) =>
          j <= 0 || j >= p.length - 1
            ? 0
            : (p[j + 1]![1] - p[j - 1]![1]) / (p[j + 1]![0] - p[j - 1]![0]);
        const h = p[i]![0] - p[i - 1]![0];
        const t2 = t * t;
        const t3 = t2 * t;
        return (
          (2 * t3 - 3 * t2 + 1) * p[i - 1]![1] +
          (t3 - 2 * t2 + t) * h * slope(i - 1) +
          (-2 * t3 + 3 * t2) * p[i]![1] +
          (t3 - t2) * h * slope(i)
        );
      }
    return p[p.length - 1]![1];
  };
}
/** A body of rounded cross-sections: half-width and half-depth change with height. */
export const loft =
  (w: (y: number) => number, d: (y: number) => number, square = 2.3): Sdf =>
  (x, y, z) => {
    const W = w(y);
    const D = d(y);
    const q = (Math.abs(x / W) ** square + Math.abs(z / D) ** square) ** (1 / square);
    return (q - 1) * Math.min(W, D);
  };

const hash = (x: number, y: number, z: number) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
export function noise(x: number, y: number, z: number) {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const k = Math.floor(z);
  const s = (t: number) => t * t * (3 - 2 * t);
  const u = s(x - i);
  const v = s(y - j);
  const w = s(z - k);
  const c = (a: number, b: number, d: number) => hash(i + a, j + b, k + d);
  return mix(
    mix(mix(c(0, 0, 0), c(1, 0, 0), u), mix(c(0, 1, 0), c(1, 1, 0), u), v),
    mix(mix(c(0, 0, 1), c(1, 0, 1), u), mix(c(0, 1, 1), c(1, 1, 1), u), v),
    w,
  );
}
/** Fabric creases: sharp-backed ridges, 0 to 1. */
export const crease = (x: number, y: number, z: number) => {
  const n = noise(x, y, z);
  return 1 - Math.abs(2 * n - 1) ** 0.8;
};
