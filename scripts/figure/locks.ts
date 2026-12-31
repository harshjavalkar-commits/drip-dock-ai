import type { Mesh } from "./mesh.ts";
import { clamp, mix, noise, step, type V3 } from "./sdf.ts";

/** Hair made of tapered, faceted locks that flow out of the crown, laid like roof tiles. */

const CENTER: V3 = [0, 1.56, -0.012];
const CROWN = norm([0.06, 0.9, -0.42]);
function norm(v: number[]): V3 {
  const l = Math.hypot(...v) || 1;
  return [v[0]! / l, v[1]! / l, v[2]! / l];
}
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const E1 = norm(cross(CROWN, [1, 0, 0]));
const E2 = cross(CROWN, E1);
const dirAt = (away: number, around: number): V3 =>
  norm(
    CROWN.map(
      (c, i) =>
        c * Math.cos(away) +
        Math.sin(away) * (E1[i]! * Math.cos(around) + E2[i]! * Math.sin(around)),
    ),
  );

/** Even spacing along the lock, so that one cut short at the brow still ends in a point. */
function resample(path: V3[], out: V3[], steps: number) {
  const at = [0];
  for (let i = 1; i < path.length; i++)
    at.push(at[i - 1]! + Math.hypot(...path[i]!.map((v, a) => v - path[i - 1]![a]!)));
  const lerp = (list: V3[], i: number, t: number) =>
    list[i]!.map((v, a) => mix(v, list[i + 1]![a]!, t)) as V3;
  const next = { path: [] as V3[], out: [] as V3[] };
  for (let s = 0; s <= steps; s++) {
    const want = (at[at.length - 1]! * s) / steps;
    let i = 0;
    while (i < at.length - 2 && at[i + 1]! < want) i++;
    const t = clamp((want - at[i]!) / Math.max(1e-6, at[i + 1]! - at[i]!));
    next.path.push(lerp(path, i, t));
    next.out.push(lerp(out, i, t));
  }
  return next;
}

export type Style = "short" | "long";
type Lock = { path: V3[]; out: V3[]; width: number; thick: number };

function build(style: Style): Lock[] {
  const locks: Lock[] = [];
  const rows = style === "short" ? [0.06, 0.42, 0.78, 1.12, 1.42] : [0.06, 0.45, 0.85, 1.2];
  let seed = 0;
  rows.forEach((start, row) => {
    const count = [7, 13, 18, 22, 22][row]!;
    for (let i = 0; i < count; i++) {
      seed++;
      const rnd = (k: number) => noise(seed * 7.31 + k * 3.7, k * 11.1, 4.2);
      const around = ((i + (row % 2) * 0.5 + (rnd(1) - 0.5) * 0.45) / count) * Math.PI * 2;
      const root = dirAt(start, around);
      const probe = dirAt(1.45, around);
      const front = step(0.25, 0.8, probe[2]);
      const side = Math.abs(probe[0]);
      const sweep = (rnd(2) - 0.5) * 0.35 + (front ? 0.22 : 0);
      // How low this lock may reach: brow, ear or nape.
      const shortEnd = mix(mix(1.335, 1.43, step(0.5, 0.95, side)), 1.52, front);
      const longEnd = mix(mix(1.0, 1.06, side), 1.53, step(0.45, 0.85, probe[2]));
      const floor =
        (style === "short" ? shortEnd : longEnd) + (rnd(3) - 0.5) * (front > 0.5 ? 0.13 : 0.09);
      if (root[1] * 0.25 + CENTER[1] < floor + 0.05 && style === "short") continue;
      const long = style === "long" && front < 0.6 && row > 0;
      const reach = long
        ? 1.9
        : 0.62 +
          rnd(4) * 0.22 +
          (1 - front) * 0.12 +
          front * Math.max(0, 1.3 - start) +
          (row === 0 ? 0.1 : 0);
      if (front > 0.4 && row > 2) continue; // The fringe falls from higher up.
      const lift = 0.018 + (4 - row) * 0.006 + rnd(5) * 0.012;
      const flick = style === "short" ? (0.016 + rnd(6) * 0.036) * (row < 2 ? 1.5 : 1) : 0.01;
      const path: V3[] = [];
      const out: V3[] = [];
      const steps = long ? 12 : 8;
      let last: V3 | null = null;
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const away = start + reach * t;
        const d = dirAt(Math.min(away, 2.1), around + sweep * t);
        const r = 0.226 + lift * Math.sin(Math.min(1, t * 1.6 + 0.25) * 1.57) + flick * t ** 3;
        let p: V3 = [CENTER[0] + d[0] * r, CENTER[1] + d[1] * r * 0.99, CENTER[2] + d[2] * r];
        if (long && last && p[1] < 1.56) {
          // Past the widest part of the head, hair hangs and rests on the shoulders.
          const drop = (1.56 - floor) / (steps * 0.55);
          const y = last[1] - drop;
          const spread = 1 + step(1.35, 1.1, y) * 0.1;
          const back = Math.min(last[2], 0.035);
          p = [last[0] * mix(1, spread, 0.3), y, mix(last[2], back - 0.004, 0.5)];
        }
        if (p[1] < floor) {
          const k = last ? clamp((last[1] - floor) / Math.max(1e-4, last[1] - p[1])) : 1;
          if (last) p = last.map((v, a) => mix(v, p[a]!, k)) as V3;
          path.push(p);
          out.push(d);
          break;
        }
        path.push(p);
        out.push(d);
        last = p;
      }
      if (path.length < 3) continue;
      const length = path.reduce(
        (sum, p, i) => (i ? sum + Math.hypot(...p.map((v, a) => v - path[i - 1]![a]!)) : 0),
        0,
      );
      if (length < 0.12) continue; // A stub would look like a chopped end.
      const even = resample(path, out, long ? 10 : 8);
      const width = 0.052 * mix(1, 1.1, front) * (0.85 + rnd(7) * 0.4) * (row === 0 ? 0.85 : 1);
      locks.push({ ...even, width, thick: 0.017 + rnd(8) * 0.006 });
    }
  });
  return locks;
}

export function lockMesh(style: Style): Mesh {
  const position: number[] = [];
  const normal: number[] = [];
  const index: number[] = [];
  for (const { path, out, width, thick } of build(style)) {
    const rings: V3[][] = [];
    // Resample so that short and long locks taper the same way.
    path.forEach((p, i) => {
      const t = i / (path.length - 1);
      const before = path[Math.max(0, i - 1)]!;
      const after = path[Math.min(path.length - 1, i + 1)]!;
      const along = norm(after.map((v, a) => v - before[a]!));
      const flat = norm(cross(along, out[i]!));
      const up = norm(cross(flat, along));
      const w =
        width *
        (t < 0.35 ? mix(0.55, 1, t / 0.35) : Math.max(0.02, 1 - ((t - 0.35) / 0.65) ** 1.12));
      const h = thick * (w / width);
      // A ridge along the top, flat underneath.
      const ring = [
        [-1, 0],
        [-0.45, 0.8],
        [0, 1.15],
        [0.5, 0.75],
        [1, 0],
        [0, -0.6],
      ].map(([a, b]) => p.map((v, k) => v + flat[k]! * a! * w + up[k]! * b! * h) as V3);
      rings.push(ring);
    });
    // Flat-shaded along the ridge and soft along the length: each strip has its own points.
    const n = rings[0]!.length;
    for (let s = 0; s < n; s++) {
      const base = position.length / 3;
      rings.forEach((ring, r) => {
        const a = ring[s]!;
        const b = ring[(s + 1) % n]!;
        const next = rings[Math.min(rings.length - 1, r + 1)]!;
        const prev = rings[Math.max(0, r - 1)]!;
        const across = b.map((v, k) => v - a[k]!) as V3;
        const down = next[s]!.map((v, k) => v - prev[s]![k]!) as V3;
        let m = cross(across, down);
        if (Math.hypot(...m) < 1e-12) m = up3(out[Math.min(r, out.length - 1)]!);
        m = norm(m);
        const o = out[Math.min(r, out.length - 1)]!;
        const facing = s === n - 1 || s === n - 2 ? -1 : 1;
        if ((m[0] * o[0] + m[1] * o[1] + m[2] * o[2]) * facing < 0) m = m.map((v) => -v) as V3;
        // Lean towards the head's own roundness, so the whole head shades as one form.
        m = norm(m.map((v, k) => v * 0.62 + o[k]! * 0.38 * facing));
        position.push(...a, ...b);
        normal.push(...m, ...m);
      });
      for (let r = 0; r < rings.length - 1; r++) {
        const q = base + r * 2;
        const tri = (a: number, b: number, c: number) => {
          const P = (i: number) => position.slice(i * 3, i * 3 + 3) as V3;
          const [A, B, C] = [P(a), P(b), P(c)];
          const g = cross(B.map((v, k) => v - A[k]!) as V3, C.map((v, k) => v - A[k]!) as V3);
          const m = normal.slice(a * 3, a * 3 + 3);
          if (g[0] * m[0]! + g[1] * m[1]! + g[2] * m[2]! >= 0) index.push(a, b, c);
          else index.push(a, c, b);
        };
        tri(q, q + 1, q + 2);
        tri(q + 1, q + 3, q + 2);
      }
    }
  }
  return {
    position: new Float32Array(position),
    normal: new Float32Array(normal),
    index: new Uint32Array(index),
  };
}
const up3 = (v: V3): V3 => [v[0], v[1], v[2]];
