/**
 * Reads how a garment is made from its cutout, then draws it again clean: cloth colour without
 * shadows, an even pattern, and the print in its own flat colours. Folds, hands, hair and
 * background in the photo never reach the result, so it can cover a 3D shape front and back.
 * Only what the photo shows is drawn. Plain arithmetic on arrays, so it is unit tested.
 */
import { toLab } from "./garment-vision.ts";

export type Pixels = { data: Uint8ClampedArray; width: number; height: number };
export type Point = [number, number, number];
export type Recipe = {
  /** The cloth colour, 0 to 255. */
  color: Point;
  kind: "plain" | "print" | "stripes" | "pattern";
  front: Pixels;
  back: Pixels;
  /** Where a print begins, from 0 at the top of the garment to 1 at its hem. */
  print: number | null;
};

const apart = (a: Point, b: Point) => away(a, 0, b);
/** The same for entry `i` of a list of colours, without making an object for every pixel. */
function away(list: ArrayLike<number>, i: number, b: Point) {
  // Lightness counts for less: folds and shade change it, and the cloth is still the same.
  const l = (list[i * 3]! - b[0]) * 0.3;
  const p = list[i * 3 + 1]! - b[1];
  const q = list[i * 3 + 2]! - b[2];
  return Math.sqrt(l * l + p * p + q * q); // Math.hypot is many times slower.
}

function spread(values: Float32Array, w: number, h: number, r: number) {
  let from = values;
  for (const [step, line, count, lines] of [
    [1, w, w, h],
    [w, 1, h, w],
  ] as const) {
    const to = new Float32Array(from.length);
    for (let l = 0; l < lines; l++) {
      const at = l * line;
      let sum = 0;
      for (let k = -r; k < count; k++) {
        if (k + r < count) sum += from[at + (k + r) * step]!;
        if (k - r - 1 >= 0) sum -= from[at + (k - r - 1) * step]!;
        if (k >= 0) to[at + k * step] = sum / (2 * r + 1);
      }
    }
    from = to;
  }
  return from;
}

type Group = { at: Point; rgb: Point; share: number };
/** The few colours a garment is made of, largest first. Shades of one colour are one group. */
export function colours(lab: Float32Array, rgb: Uint8ClampedArray, pixels: number[]): Group[] {
  const step = Math.max(1, Math.floor(pixels.length / 4000));
  const some = pixels.filter((_, k) => k % step === 0);
  const at = (i: number): Point => [lab[i * 3]!, lab[i * 3 + 1]!, lab[i * 3 + 2]!];
  // Start from colours that are far apart, so a small logo gets a group of its own.
  const centres: Point[] = [at(some[Math.floor(some.length / 2)]!)];
  const gap = new Float32Array(some.length).fill(Infinity);
  while (centres.length < 7) {
    let far = 0;
    some.forEach((i, k) => {
      gap[k] = Math.min(gap[k]!, away(lab, i, centres.at(-1)!));
      if (gap[k]! > gap[far]!) far = k;
    });
    if (gap[far]! < 9) break;
    centres.push(at(some[far]!));
  }
  const nearest = (i: number) => {
    let best = 0;
    let least = Infinity;
    centres.forEach((c, k) => {
      const d = away(lab, i, c);
      if (d < least) [least, best] = [d, k];
    });
    return best;
  };
  let sets: number[][] = [];
  for (let round = 0; round < 8; round++) {
    sets = centres.map(() => []);
    for (const i of some) sets[nearest(i)]!.push(i);
    sets.forEach((set, c) => {
      if (!set.length) return;
      centres[c] = [0, 1, 2].map(
        (k) => set.reduce((sum, i) => sum + lab[i * 3 + k]!, 0) / set.length,
      ) as Point;
    });
  }
  let groups = centres.map((c, k) => ({ at: c, set: sets[k]! })).filter((g) => g.set.length);
  for (;;) {
    let pair: [number, number] | null = null;
    let least = 10;
    for (let a = 0; a < groups.length; a++)
      for (let b = a + 1; b < groups.length; b++) {
        const d = apart(groups[a]!.at, groups[b]!.at);
        if (d < least) [least, pair] = [d, [a, b]];
      }
    if (!pair) break;
    const [a, b] = [groups[pair[0]]!, groups[pair[1]]!];
    const n = a.set.length + b.set.length;
    const merged = {
      at: a.at.map((v, k) => (v * a.set.length + b.at[k]! * b.set.length) / n) as Point,
      set: [...a.set, ...b.set],
    };
    groups = [...groups.filter((g) => g !== a && g !== b), merged];
  }
  return groups
    .sort((a, b) => b.set.length - a.set.length)
    .map(({ at: centre, set }) => {
      // Cloth in even light: brighter than its folds, darker than its highlights.
      const sorted = [...set].sort((a, b) => lab[a * 3]! - lab[b * 3]!);
      const lit = sorted.slice(
        Math.floor(sorted.length * 0.5),
        Math.max(1, Math.ceil(sorted.length * 0.8)),
      );
      const list = lit.length ? lit : sorted;
      return {
        at: centre,
        rgb: [0, 1, 2].map(
          (k) => list.reduce((sum, i) => sum + rgb[i * 4 + k]!, 0) / list.length,
        ) as Point,
        share: set.length / some.length,
      };
    });
}

/** True for the cloth's own colour in shade or in bright light, which is not a print. */
function shaded(cloth: Point, other: Point) {
  for (const end of [0, 255])
    for (let t = 0; t <= 0.7; t += 0.05) {
      const mixed = cloth.map((v) => v + (end - v) * t);
      if (Math.hypot(...mixed.map((v, k) => v - other[k]!)) < 26) return true;
    }
  return false;
}

const plain = (width: number, height: number, c: Point): Pixels => {
  const data = new Uint8ClampedArray(width * height * 4);
  data.set([c[0], c[1], c[2], 255]);
  for (let done = 4; done < data.length; done *= 2) data.copyWithin(done, 0, done);
  return { data, width, height };
};

/**
 * `aspect` is the width of the painted area divided by its height, so that a round print stays
 * round. `part` says which slot the garment fills.
 */
export function readRecipe(
  cutout: Pixels,
  part: "top" | "outer" | "bottom" | "full",
  aspect: number,
): Recipe | null {
  const { data, width: w, height: h } = cutout;
  const size = w * h;
  const solid = new Float32Array(size);
  let n = 0;
  let y0 = h;
  let y1 = 0;
  for (let i = 0; i < size; i++)
    if (data[i * 4 + 3]! > 200) {
      solid[i] = 1;
      n++;
      y0 = Math.min(y0, Math.floor(i / w));
      y1 = Math.floor(i / w);
    }
  // A photo that still has its background is not a cutout.
  if (n < 200 || n > size * 0.97) return null;
  const tall = y1 - y0 + 1;

  const near = spread(solid, w, h, Math.max(1, Math.round(tall / 90)));
  const lab = new Float32Array(size * 3);
  const inner: number[] = [];
  for (let i = 0; i < size; i++) {
    if (!solid[i]) continue;
    const p = toLab(data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 2]!);
    lab[i * 3] = p[0];
    lab[i * 3 + 1] = p[1];
    lab[i * 3 + 2] = p[2];
    if (near[i]! > 0.98) inner.push(i);
  }
  if (inner.length < 150) return null;
  const at = (i: number): Point => [lab[i * 3]!, lab[i * 3 + 1]!, lab[i * 3 + 2]!];

  // Outline, row by row.
  const spans: [number, number][] = [];
  for (let y = y0; y <= y1; y++) {
    let a = 0;
    let b = w - 1;
    while (a < w && !solid[y * w + a]) a++;
    while (b > a && !solid[y * w + b]) b--;
    spans.push([a, b]);
  }
  const mid = (values: number[]) => values.sort((p, q) => p - q)[values.length >> 1] ?? 0;
  const rows = (a: number, b: number) => spans.slice(Math.floor(tall * a), Math.ceil(tall * b));
  const H = 384;
  const W = Math.max(32, Math.round(H * aspect));
  const groups = colours(lab, data, inner);
  const main = groups[0]!;
  const done = (
    kind: Recipe["kind"],
    front: Pixels,
    back: Pixels,
    print: number | null = null,
  ): Recipe => ({
    color: main.rgb.map(Math.round) as Point,
    kind,
    front,
    back,
    print,
  });
  const cloth = () => plain(W, H, main.rgb);
  const bare = () => {
    const sheet = cloth();
    return done("plain", sheet, sheet);
  };

  // --- Where is the cloth not in its main colour? ---
  const differs = new Float32Array(size);
  let other = 0;
  for (const i of inner)
    if (away(lab, i, main.at) > 11) {
      differs[i] = 1;
      other++;
    }
  const cell = Math.max(6, Math.round(tall / 12));
  const cells: { x: number; y: number; busy: boolean }[] = [];
  const inside = new Uint8Array(size);
  for (const i of inner) inside[i] = 1;
  for (let y = y0; y + cell <= y1; y += cell)
    for (let x = 0; x + cell <= w; x += cell) {
      let on = 0;
      let odd = 0;
      for (let v = y; v < y + cell; v++)
        for (let u = x; u < x + cell; u++) {
          on += inside[v * w + u]!;
          odd += differs[v * w + u]!;
        }
      if (on > cell * cell * 0.7) cells.push({ x, y, busy: odd > on * 0.1 && odd < on * 0.97 });
    }
  const busy = cells.filter((c) => c.busy);
  const many = (list: unknown[]) => cells.length >= 4 && list.length > cells.length * 0.6;
  // Brocade, lace and knits: one colour, but light and dark close together everywhere.
  const light = new Float32Array(size);
  for (let i = 0; i < size; i++) light[i] = lab[i * 3]!;
  const r = Math.max(2, Math.round(tall / 110));
  const level = spread(light, w, h, r);
  const share = spread(solid, w, h, r);
  const rough = cells.filter((c) => {
    let sum = 0;
    for (let y = c.y; y < c.y + cell; y++)
      for (let x = c.x; x < c.x + cell; x++) {
        const i = y * w + x;
        if (inside[i]) sum += Math.abs(light[i]! - level[i]! / share[i]!);
      }
    return sum > cell * cell * 4.5;
  });
  const all = (many(busy) && other > inner.length * 0.12) || many(rough);
  const scale = H / tall;

  if (all) {
    const stripes = many(busy) ? readStripes(lab, inside, w, busy, cell) : null;
    // The other stripe is the colour that stands out most. Blurred edges lie between the two.
    const second = groups
      .slice(1)
      .sort((a, b) => b.share * apart(b.at, main.at) - a.share * apart(a.at, main.at))[0];
    const line = second ? apart(main.at, second.at) : 0;
    const two = groups.reduce(
      (sum, g) =>
        sum + (second && apart(g.at, main.at) + apart(g.at, second.at) < line * 1.5 ? g.share : 0),
      0,
    );
    if (stripes && second && two > 0.85) {
      const { nx, ny, period, offset, share } = stripes(
        (i) => away(lab, i, second.at) < away(lab, i, main.at),
      );
      if (period) {
        const out = cloth();
        for (let y = 0; y < H; y++)
          for (let x = 0; x < W; x++) {
            const d = ((((x - W / 2) * nx + y * ny) / scale - offset) / period + 1000) % 1;
            // Distance into the stripe, softened over about a pixel.
            const edge = (share / 2 - Math.abs(d - 0.5)) * period * scale;
            const t = Math.max(0, Math.min(1, edge + 0.5));
            for (let k = 0; k < 3; k++)
              out.data[(y * W + x) * 4 + k] = main.rgb[k]! * (1 - t) + second.rgb[k]! * t;
          }
        return done("stripes", out, out);
      }
    }
    const out = tile(data, lab, inside, w, h, tall, W, H, scale);
    if (out) return done("pattern", out, out);
  }

  // --- A print or logo: odd colours in one place, away from the edges. ---
  if (part === "bottom" || other < inner.length * 0.002) return bare();
  const join = spread(differs, w, h, Math.max(1, Math.round(tall / 45)));
  const seen = new Uint8Array(size);
  const marks: number[][] = [];
  const edge = spread(solid, w, h, Math.max(2, Math.round(tall / 40)));
  for (const start of inner) {
    if (seen[start] || join[start]! < 0.06) continue;
    const stack = [start];
    const own: number[] = [];
    let rim = 0;
    seen[start] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      if (differs[i]) {
        own.push(i);
        if (edge[i]! < 0.9) rim++;
      }
      for (const j of [i - 1, i + 1, i - w, i + w])
        if (j >= 0 && j < size && inside[j] && !seen[j] && join[j]! >= 0.06) {
          seen[j] = 1;
          stack.push(j);
        }
    }
    // Necklines, belts and hands reach the outline. A print does not.
    if (own.length > inner.length * 0.0012 && rim < Math.sqrt(own.length)) marks.push(own);
  }
  if (!marks.length) return bare();
  const ink = marks.flat();
  // Buttons, stray hair and shadows come in other colours than the print itself.
  const inks = colours(lab, data, ink).filter(
    (g) =>
      g.share > 0.14 &&
      apart(g.at, main.at) > 12 &&
      !shaded(main.rgb, g.rgb) &&
      // Dark marks on a jacket are buttons, buckles and the shade under a lapel.
      (part === "top" || g.at[0] > main.at[0] + 12),
  );
  if (!inks.length) return bare();

  const front = cloth();
  const printed = new Float32Array(size);
  const which = new Uint8Array(size);
  const reach = spread(differs, w, h, 1);
  const own = new Set(ink);
  let x0 = w;
  let x1 = 0;
  let first = size;
  for (const i of inner) {
    if (reach[i]! <= 0) continue;
    // Follow the soft edge of each letter, one pixel out.
    if (!own.has(i) && ![i - 1, i + 1, i - w, i + w].some((j) => own.has(j))) continue;
    const p = at(i);
    let best = 0;
    inks.forEach((g, k) => {
      if (apart(p, g.at) < apart(p, inks[best]!.at)) best = k;
    });
    const g = inks[best]!;
    // Something between the two colours is an edge. Something off that line is not the print.
    const line = apart(g.at, main.at);
    const a = apart(p, main.at);
    const b = apart(p, g.at);
    if (a > line * 0.6 && b > line * 0.6) continue;
    printed[i] = Math.max(0, Math.min(1, (a / (a + b || 1)) * 1.5 - 0.25));
    which[i] = best;
    if (printed[i]! > 0.5) {
      first = Math.min(first, i);
      x0 = Math.min(x0, i % w);
      x1 = Math.max(x1, i % w);
    }
  }
  if (x1 <= x0) return bare();
  // Middle of the body at the height of the print, from the rows below the arms.
  const centre = mid(rows(0.45, 0.9).map(([l, r]) => (l + r) / 2));
  // Keep the whole print on the front of the shape, clear of the armholes.
  const half = Math.max(centre - x0, x1 - centre) * scale;
  const fit = Math.min(1, (W * 0.28) / half);
  const top = y0;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      // Shrinks around a point on the chest, so a wide print stays at its height.
      const sx = (x + 0.5 - W / 2) / (scale * fit) + centre - 0.5;
      const sy = ((y + 0.5 - H * 0.35) / fit + H * 0.35) / scale + top - 0.5;
      const u = Math.floor(sx);
      const v = Math.floor(sy);
      if (u < 0 || v < 0 || u >= w - 1 || v >= h - 1) continue;
      let t = 0;
      let pick = 0;
      let strong = 0;
      for (const [du, dv] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ] as const) {
        const i = (v + dv) * w + u + du;
        const part = (du ? sx - u : 1 - sx + u) * (dv ? sy - v : 1 - sy + v) * printed[i]!;
        t += part;
        if (part > strong) [strong, pick] = [part, which[i]!];
      }
      if (t < 0.02) continue;
      const crisp = Math.max(0, Math.min(1, (t - 0.3) / 0.4));
      for (let k = 0; k < 3; k++) {
        const o = (y * W + x) * 4 + k;
        front.data[o] = front.data[o]! * (1 - crisp) + inks[pick]!.rgb[k]! * crisp;
      }
    }
  const begins = (Math.floor(first / w) - y0) / tall;
  return done("print", front, cloth(), (begins - 0.35) * fit + 0.35);
}

/** Direction, width and share of stripes, or null when the pattern has no single direction. */
function readStripes(
  lab: Float32Array,
  inside: Uint8Array,
  w: number,
  cells: { x: number; y: number }[],
  cell: number,
) {
  const found: { x: number; y: number; angle: number; weight: number }[] = [];
  let clean = 0;
  for (const c of cells) {
    let cos = 0;
    let sin = 0;
    let sum = 0;
    for (let y = c.y + 1; y < c.y + cell - 1; y++)
      for (let x = c.x + 1; x < c.x + cell - 1; x++) {
        const i = y * w + x;
        if (!inside[i - 1] || !inside[i + 1] || !inside[i - w] || !inside[i + w]) continue;
        for (let k = 0; k < 3; k++) {
          const gx = lab[(i + 1) * 3 + k]! - lab[(i - 1) * 3 + k]!;
          const gy = lab[(i + w) * 3 + k]! - lab[(i - w) * 3 + k]!;
          cos += gx * gx - gy * gy;
          sin += 2 * gx * gy;
          sum += gx * gx + gy * gy;
        }
      }
    const strength = Math.hypot(cos, sin);
    if (strength > sum * 0.6) clean++;
    found.push({ ...c, angle: Math.atan2(sin, cos) / 2, weight: strength });
  }
  if (clean < cells.length * 0.6) return null;
  // The direction most of the cloth runs in. A wrap or a yoke may run another way.
  const alike = (a: number, b: number) => Math.abs(Math.sin(a - b)) < 0.26;
  let best = found[0]!;
  let most = 0;
  for (const c of found) {
    const sum = found.reduce((s, o) => s + (alike(o.angle, c.angle) ? o.weight : 0), 0);
    if (sum > most) [most, best] = [sum, c];
  }
  const same = found.filter((c) => alike(c.angle, best.angle));
  let cos = 0;
  let sin = 0;
  for (const c of same) {
    cos += Math.cos(2 * c.angle) * c.weight;
    sin += Math.sin(2 * c.angle) * c.weight;
  }
  const angle = Math.atan2(sin, cos) / 2;
  const nx = Math.cos(angle);
  const ny = Math.sin(angle);
  return (isSecond: (i: number) => boolean) => {
    // Walk across the stripes and measure how often the colour changes.
    const gaps: number[] = [];
    let second = 0;
    let total = 0;
    const width = cell * 3.2;
    for (const c of same)
      for (let shift = 0; shift < cell; shift += 2) {
        const px = c.x + cell / 2 - ny * (shift - cell / 2);
        const py = c.y + cell / 2 + nx * (shift - cell / 2);
        let last = -1;
        let before: boolean | null = null;
        for (let t = -width / 2; t < width / 2; t += 0.5) {
          const i = Math.round(py + ny * t) * w + Math.round(px + nx * t);
          if (!inside[i]) {
            last = -1;
            before = null;
            continue;
          }
          const now = isSecond(i);
          total++;
          if (now) second++;
          if (before === false && now) {
            if (last >= 0) gaps.push((t - last) * 1);
            last = t;
          }
          before = now;
        }
      }
    gaps.sort((a, b) => a - b);
    const period = gaps.length > 5 ? gaps[gaps.length >> 1]! : 0;
    return { nx, ny, period: period > 2 ? period : 0, offset: 0, share: second / (total || 1) };
  };
}

/** Repeats an even piece of the cloth, mirrored so that no joins show. */
function tile(
  data: Uint8ClampedArray,
  lab: Float32Array,
  inside: Uint8Array,
  w: number,
  h: number,
  tall: number,
  W: number,
  H: number,
  scale: number,
): Pixels | null {
  const sums = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      sums[(y + 1) * (w + 1) + x + 1] =
        inside[y * w + x]! +
        sums[y * (w + 1) + x + 1]! +
        sums[(y + 1) * (w + 1) + x]! -
        sums[y * (w + 1) + x]!;
  const light = new Float32Array(w * h);
  for (let i = 0; i < light.length; i++) light[i] = inside[i] ? lab[i * 3]! : 0;
  const soft = Math.max(3, Math.round(tall / 16));
  const level = spread(light, w, h, soft);
  const weight = spread(new Float32Array(inside), w, h, soft);
  for (let side = Math.round(tall * 0.34); side >= Math.max(10, tall * 0.1); side -= 3) {
    let best: [number, number] | null = null;
    let least = Infinity;
    const step = Math.max(1, Math.round(side / 10));
    for (let y = 0; y + side <= h; y += step)
      for (let x = 0; x + side <= w; x += step) {
        const on =
          sums[(y + side) * (w + 1) + x + side]! -
          sums[y * (w + 1) + x + side]! -
          sums[(y + side) * (w + 1) + x]! +
          sums[y * (w + 1) + x]!;
        if (on < side * side * 0.995) continue;
        // The most evenly lit place shows the pattern best.
        let min = Infinity;
        let max = -Infinity;
        for (let v = y; v < y + side; v += 4)
          for (let u = x; u < x + side; u += 4) {
            const l = level[v * w + u]! / weight[v * w + u]!;
            min = Math.min(min, l);
            max = Math.max(max, l);
          }
        if (max - min < least) [least, best] = [max - min, [x, y]];
      }
    if (!best) continue;
    const [x0, y0] = best;
    let mean = 0;
    for (let v = y0; v < y0 + side; v++)
      for (let u = x0; u < x0 + side; u++) mean += level[v * w + u]! / weight[v * w + u]!;
    mean /= side * side;
    const out = plain(W, H, [0, 0, 0]);
    const fold = (t: number) => {
      const m = ((t % (2 * side)) + 2 * side) % (2 * side);
      return Math.min(side - 1, Math.floor(m < side ? m : 2 * side - 1 - m));
    };
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = (y0 + fold(y / scale)) * w + x0 + fold((x - W / 2) / scale + side / 2);
        // Take the folds out and leave the pattern.
        const even = Math.min(1.8, Math.max(0.55, (mean + 6) / (level[i]! / weight[i]! + 6)));
        for (let k = 0; k < 3; k++) out.data[(y * W + x) * 4 + k] = data[i * 4 + k]! * even;
      }
    return out;
  }
  return null;
}
