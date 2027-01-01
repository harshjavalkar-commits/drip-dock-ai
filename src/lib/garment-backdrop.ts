/**
 * Lifts one garment off a plain backdrop, such as a bed sheet, a floor or a wall. The backdrop may
 * be lit unevenly: its brightness is modelled as a smooth slope instead of a single colour.
 * Plain arithmetic on arrays, so it is unit tested.
 */
import { blur, describeColor, describePattern, mainAreas, toLab } from "./garment-vision.ts";
import { nameOf } from "./garment-types.ts";

/** Longest edge to work at. Small enough to average out grain, large enough for clean edges. */
export const BACKDROP_EDGE = 640;

export type Lifted = {
  /** 0 to 255 for every pixel. */
  alpha: Uint8ClampedArray;
  /** False when the surroundings are busy, so the result can't be trusted. */
  plain: boolean;
  /** False when only thin scraps are left, as when the cloth has the backdrop's own colour. */
  solid: boolean;
  /** Part of the picture that is garment. */
  share: number;
  lab: Float32Array;
  mask: Uint8Array;
};

const TERMS = 6;
const terms = (x: number, y: number) => [1, x, y, x * x, x * y, y * y];

/** Least squares by elimination, for the few terms of the backdrop's slope. */
function solve(a: number[][], b: number[]) {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(a[r]![i]!) > Math.abs(a[p]![i]!)) p = r;
    [a[i], a[p]] = [a[p]!, a[i]!];
    [b[i], b[p]] = [b[p]!, b[i]!];
    const d = a[i]![i]! || 1e-9;
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const f = a[r]![i]! / d;
      for (let c = i; c < n; c++) a[r]![c]! -= f * a[i]![c]!;
      b[r]! -= f * b[i]!;
    }
  }
  return b.map((v, i) => v / (a[i]![i]! || 1e-9));
}

export function liftBackdrop(rgba: Uint8ClampedArray, w: number, h: number): Lifted {
  const size = w * h;
  const raw = [0, 1, 2].map(() => new Float32Array(size));
  const lab = new Float32Array(size * 3);
  for (let i = 0; i < size; i++) {
    const c = toLab(rgba[i * 4]!, rgba[i * 4 + 1]!, rgba[i * 4 + 2]!);
    lab.set(c, i * 3);
    for (let k = 0; k < 3; k++) raw[k]![i] = c[k]!;
  }
  // A light blur takes out the grain of photos and the weave of sheets. Its edges fade to zero,
  // so the weight is divided out.
  const ones = blur(new Float32Array(size).fill(1), w, h, 1);
  const soft = raw.map((layer) => blur(layer, w, h, 1).map((v, i) => v / ones[i]!));

  const rim = Math.max(2, Math.round(Math.min(w, h) * 0.02));
  const border: number[] = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (x < rim || y < rim || x >= w - rim || y >= h - rim) border.push(y * w + x);

  let limit = 8;
  const slope = (pixels: number[]) => {
    const step = Math.max(1, Math.floor(pixels.length / 6000));
    let use = pixels.filter((_, k) => k % step === 0);
    let fit: number[][] = [];
    // Leave out what doesn't fit, such as a sleeve that reaches the edge, and fit again.
    for (let round = 0; round < 5; round++) {
      fit = soft.map((layer) => {
        const a = Array.from({ length: TERMS }, () => new Array<number>(TERMS).fill(0));
        const b = new Array<number>(TERMS).fill(0);
        for (const i of use) {
          const t = terms((i % w) / w - 0.5, Math.floor(i / w) / h - 0.5);
          for (let r = 0; r < TERMS; r++) {
            b[r]! += t[r]! * layer[i]!;
            for (let c = 0; c < TERMS; c++) a[r]![c]! += t[r]! * t[c]!;
          }
        }
        for (let r = 0; r < TERMS; r++) a[r]![r]! += 0.01;
        return solve(a, b);
      });
      const off = use.map((i) => distance(i, fit));
      const sorted = [...off].sort((p, q) => p - q);
      const usual = sorted[sorted.length >> 1]!;
      // A clean backdrop needs little room, which keeps white cloth on an off-white sheet.
      limit = Math.max(2.5, Math.min(11, usual * 4 + 1.5));
      const kept = use.filter((_, k) => off[k]! <= Math.max(limit, usual * 2.5));
      if (kept.length < 100 || kept.length === use.length) break;
      use = kept;
    }
    return fit;
  };
  const at = (i: number, fit: number[]) => {
    const t = terms((i % w) / w - 0.5, Math.floor(i / w) / h - 0.5);
    let v = 0;
    for (let k = 0; k < TERMS; k++) v += fit[k]! * t[k]!;
    return v;
  };
  const distance = (i: number, fit: number[][]) =>
    Math.hypot(
      (soft[0]![i]! - at(i, fit[0]!)) * 0.8,
      soft[1]![i]! - at(i, fit[1]!),
      soft[2]![i]! - at(i, fit[2]!),
    );
  /** A soft shadow: the same hue as the backdrop, darker, and without a sharp edge. */
  const shadow = (i: number, fit: number[][], sharp = false) => {
    const x = i % w;
    const darker = at(i, fit[0]!) - soft[0]![i]!;
    if (
      darker < 0 ||
      darker > (sharp ? 45 : 30) ||
      x < 2 ||
      x >= w - 2 ||
      i < 2 * w ||
      i >= size - 2 * w
    )
      return false;
    if (
      Math.hypot(soft[1]![i]! - at(i, fit[1]!), soft[2]![i]! - at(i, fit[2]!)) >
      Math.max(2.5, Math.min(5, limit * 0.7))
    )
      return false;
    if (sharp) return true;
    const l = soft[0]!;
    return Math.hypot(l[i + 2]! - l[i - 2]!, l[i + 2 * w]! - l[i - 2 * w]!) < 6;
  };

  let fit = slope(border);
  const fits = border.filter((i) => distance(i, fit) <= limit).length / border.length;
  let back = new Uint8Array(size);
  for (let round = 0; round < 3; round++) {
    back = new Uint8Array(size);
    const stack = [...border];
    while (stack.length) {
      const i = stack.pop()!;
      if (back[i] || (distance(i, fit) > limit && !shadow(i, fit))) continue;
      back[i] = 1;
      const x = i % w;
      if (x > 0) stack.push(i - 1);
      if (x < w - 1) stack.push(i + 1);
      if (i >= w) stack.push(i - w);
      if (i < size - w) stack.push(i + w);
    }
    if (round === 2) break;
    const known: number[] = [];
    for (let i = 0; i < size; i++) if (back[i] && distance(i, fit) <= limit) known.push(i);
    if (known.length < border.length * 0.5) break;
    fit = slope(known);
  }
  // Right beside the cloth its shadow is darkest. Follow it for a few pixels, no further, so that
  // a piece in the backdrop's own hue loses only a sliver.
  for (let step = 0; step < 4; step++) {
    const edge: number[] = [];
    for (let i = w; i < size - w; i++)
      if (!back[i] && (back[i - 1] || back[i + 1] || back[i - w] || back[i + w]))
        if (shadow(i, fit, true)) edge.push(i);
    for (const i of edge) back[i] = 1;
  }
  const mask = mainAreas(
    back.map((v) => 1 - v),
    w,
    h,
    0.1,
  );
  // Cut a little inside the line: the outermost pixels are mixed with the backdrop.
  const blurred = blur(Float32Array.from(mask), w, h, 1);
  const alpha = new Uint8ClampedArray(size);
  let n = 0;
  for (let i = 0; i < size; i++) {
    n += mask[i]!;
    const edge = blurred[i]! / ones[i]!;
    alpha[i] = Math.max(0, Math.min(1, (edge - 0.82) / 0.17)) * 255;
  }
  // Shadows and hems around a piece that vanished are narrow. Cloth has a wide middle.
  let left = w;
  let right = 0;
  let first = h;
  let last = 0;
  for (let i = 0; i < size; i++) {
    if (!mask[i]) continue;
    left = Math.min(left, i % w);
    right = Math.max(right, i % w);
    first = Math.min(first, Math.floor(i / w));
    last = Math.floor(i / w);
  }
  const box = Math.max(1, (right - left + 1) * (last - first + 1));
  const inner = blur(Float32Array.from(mask), w, h, Math.max(1, Math.round(Math.sqrt(box) / 40)));
  let core = 0;
  for (let i = 0; i < size; i++) if (inner[i]! > 0.95) core++;
  const solid = n > box * 0.25 && core > n * 0.35;
  return { alpha, plain: fits > 0.8, solid, share: n / size, lab, mask };
}

/** A best guess at what lies there, from its outline. The person can change the type with a tap. */
export function describeLaidOut({ lab, mask }: Pick<Lifted, "lab" | "mask">, w: number, h: number) {
  const rows: { first: number; last: number; runs: number }[] = [];
  for (let y = 0; y < h; y++) {
    let first = -1;
    let last = -1;
    let runs = 0;
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue;
      if (first < 0) first = x;
      if (last !== x - 1) runs++;
      last = x;
    }
    if (first >= 0) rows.push({ first, last, runs });
  }
  const tall = rows.length;
  const wide = Math.max(...rows.map((r) => r.last)) - Math.min(...rows.map((r) => r.first)) + 1;
  const part = (a: number, b: number) =>
    rows.slice(Math.floor(tall * a), Math.max(Math.floor(tall * a) + 1, Math.ceil(tall * b)));
  const span = (r: (typeof rows)[number]) => r.last - r.first + 1;
  const width = (list: typeof rows) => {
    const sorted = list.map(span).sort((a, b) => a - b);
    return sorted[sorted.length >> 1] ?? 1;
  };
  const color = describeColor(lab, mask);
  // Two legs: a gap that runs to the bottom, with one piece above it.
  const legs = part(0.6, 0.95);
  const split = legs.filter((r) => r.runs === 2).length / legs.length > 0.6;
  const joined = part(0.02, 0.25).filter((r) => r.runs === 1).length > tall * 0.15;
  const waist = width(part(0.2, 0.4));
  const body = width(part(0.55, 0.85));
  // A sleeve beside the body shows as a second strip of cloth in the same row.
  const beside = part(0.4, 0.8);
  const sleeves = beside.filter((r) => r.runs > 1).length / beside.length > 0.3;
  const trousers = color === "Blue" || color === "Navy" ? "Jeans" : "Trousers";
  let category: string;
  if (wide > tall * 1.7) category = "Shoes";
  else if (split && joined) category = tall < wide * 1.25 ? "Shorts" : trousers;
  else if (tall > wide * 1.3 && width(part(0.8, 0.97)) > waist * 1.5) category = "Dresses";
  else if (tall > wide * 2)
    category = trousers; // Folded, or with the legs side by side
  else if (sleeves) category = "Shirts";
  else category = Math.max(...part(0.05, 0.45).map(span)) > body * 1.15 ? "T-Shirts" : "Tops";
  return {
    name: nameOf(color, category),
    category,
    color,
    pattern: category === "Shoes" ? null : describePattern(lab, mask, w, h),
  };
}
