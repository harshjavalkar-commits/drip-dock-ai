import { MeshoptSimplifier } from "meshoptimizer";
import type { Sdf, V3 } from "./sdf.ts";

export type Mesh = { position: Float32Array; normal: Float32Array; index: Uint32Array };

/** Surface nets, then each point is slid onto the exact surface, then flat areas are thinned. */
export async function mesh(
  f: Sdf,
  lo: V3,
  hi: V3,
  cell: number,
  tolerance = 0.00065,
): Promise<Mesh> {
  const n = lo.map((v, i) => Math.ceil((hi[i]! - v) / cell) + 1) as V3;
  const [nx, ny, nz] = n;
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const field = new Float32Array(nx * ny * nz);
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++)
        field[at(i, j, k)] = f(lo[0] + i * cell, lo[1] + j * cell, lo[2] + k * cell);

  const ids = new Int32Array(field.length).fill(-1);
  const points: number[] = [];
  const e = cell * 0.2;
  const grad = (x: number, y: number, z: number): V3 => [
    (f(x + e, y, z) - f(x - e, y, z)) / (2 * e),
    (f(x, y + e, z) - f(x, y - e, z)) / (2 * e),
    (f(x, y, z + e) - f(x, y, z - e)) / (2 * e),
  ];
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        let count = 0;
        const sum = [0, 0, 0];
        const corner = (c: number) =>
          field[at(i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1))]!;
        for (let a = 0; a < 8; a++)
          for (const bit of [1, 2, 4]) {
            if (a & bit) continue;
            const va = corner(a);
            const vb = corner(a | bit);
            if (va < 0 === vb < 0) continue;
            const t = va / (va - vb);
            sum[0]! += (a & 1) + (bit === 1 ? t : 0);
            sum[1]! += ((a >> 1) & 1) + (bit === 2 ? t : 0);
            sum[2]! += ((a >> 2) & 1) + (bit === 4 ? t : 0);
            count++;
          }
        if (!count) continue;
        const p: V3 = [
          lo[0] + (i + sum[0]! / count) * cell,
          lo[1] + (j + sum[1]! / count) * cell,
          lo[2] + (k + sum[2]! / count) * cell,
        ];
        const start = [...p];
        for (let s = 0; s < 4; s++) {
          const g = grad(...p);
          const m = g[0] ** 2 + g[1] ** 2 + g[2] ** 2;
          if (m < 0.01) break;
          const d = f(...p) / m;
          for (let a = 0; a < 3; a++) p[a]! -= Math.max(-cell, Math.min(cell, d * g[a]!)) * 0.8;
        }
        // Never let a point leave its neighbourhood: that is what folds a mesh over itself.
        for (let a = 0; a < 3; a++)
          p[a] = Math.max(start[a]! - cell * 0.7, Math.min(start[a]! + cell * 0.7, p[a]!));
        ids[at(i, j, k)] = points.length / 3;
        points.push(...p);
      }

  const index: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (flip) index.push(a, c, b, a, d, c);
    else index.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const inside = field[at(i, j, k)]! < 0;
        const id = (a: number, b: number, c: number) => ids[at(i - a, j - b, k - c)]!;
        if (inside !== field[at(i + 1, j, k)]! < 0)
          quad(id(0, 0, 0), id(0, 1, 0), id(0, 1, 1), id(0, 0, 1), !inside);
        if (inside !== field[at(i, j + 1, k)]! < 0)
          quad(id(0, 0, 0), id(0, 0, 1), id(1, 0, 1), id(1, 0, 0), !inside);
        if (inside !== field[at(i, j, k + 1)]! < 0)
          quad(id(0, 0, 0), id(1, 0, 0), id(1, 1, 0), id(0, 1, 0), !inside);
      }
  if (!index.length)
    return { position: new Float32Array(), normal: new Float32Array(), index: new Uint32Array() };

  await MeshoptSimplifier.ready;
  const all = new Float32Array(points);
  // Directions count as much as positions: thinning by position alone leaves large flat
  // triangles whose shading breaks into angular patches.
  const facing = new Float32Array(points.length);
  for (let i = 0; i < points.length; i += 3) {
    const g = grad(all[i]!, all[i + 1]!, all[i + 2]!);
    const m = Math.hypot(...g) || 1;
    for (let a = 0; a < 3; a++) facing[i + a] = g[a]! / m;
  }
  const [slim] = MeshoptSimplifier.simplifyWithAttributes(
    new Uint32Array(index),
    all,
    3,
    facing,
    3,
    [0.012, 0.012, 0.012],
    null,
    3,
    tolerance,
    ["ErrorAbsolute"],
  );
  const remap = new Map<number, number>();
  const out = new Uint32Array(slim.length);
  slim.forEach((v, i) => {
    if (!remap.has(v)) remap.set(v, remap.size);
    out[i] = remap.get(v)!;
  });
  const position = new Float32Array(remap.size * 3);
  const normal = new Float32Array(remap.size * 3);
  for (const [from, to] of remap) {
    const p = [all[from * 3]!, all[from * 3 + 1]!, all[from * 3 + 2]!] as V3;
    const g = grad(...p);
    const m = Math.hypot(...g) || 1;
    position.set(p, to * 3);
    normal.set(
      g.map((v) => v / m),
      to * 3,
    );
  }
  return { position, normal, index: out };
}
