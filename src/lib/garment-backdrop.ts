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
  // Backdrop shut in by a cord, a strap or a handle. Cloth of the same colour, such as a print, lies
  // deep inside the piece, while this has the open backdrop just across a thin line.
  const close = near(back, w, h, 3);
  const shut = back.map((v, i) => (!v && (distance(i, fit) <= limit || shadow(i, fit)) ? 1 : 0));
  const piece = back.reduce((n, v) => n + 1 - v, 0);
  for (const part of areas(shut, w, h)) {
    // A large part may be a pale piece on a sheet of nearly its colour.
    if (part.length < size * 0.0002 || part.length > piece * 0.05) continue;
    const rim = part.filter((i) => !(shut[i - 1] && shut[i + 1] && shut[i - w] && shut[i + w]));
    if (rim.filter(close).length > rim.length * 0.5) for (const i of part) back[i] = 1;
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
  // The line is now a few pixels off and rough where the picture is grainy. Draw it again from how
  // much each pixel there looks like the cloth beside it rather than the backdrop.
  const inside = blurred.map((v, i) => (v / ones[i]! > 0.999 ? 1 : 0));
  const weight = blur(inside, w, h, 4);
  const cloth = [0, 1, 2].map((k) =>
    blur(
      inside.map((v, i) => v * raw[k]![i]!),
      w,
      h,
      4,
    ),
  );
  const nearby = near(mask, w, h, 2);
  const deep = near(
    mask.map((v) => 1 - v),
    w,
    h,
    2,
  );
  const clear = Math.max(limit * 3, 24);
  const unlike = (i: number) =>
    Math.hypot(...raw.map((layer, k) => (layer[i]! - at(i, fit[k]!)) * (k ? 1 : 0.8)));
  for (let i = 0; i < size; i++) {
    if (!nearby(i) || !deep(i) || weight[i]! < 1e-3) continue;
    let along = 0;
    let apart = 0;
    let length = 0;
    for (let k = 0; k < 3; k++) {
      const from = at(i, fit[k]!);
      const d = cloth[k]![i]! / weight[i]! - from;
      along += d * (raw[k]![i]! - from);
      apart += d * d;
      length += (raw[k]![i]! - from) ** 2;
    }
    // Too alike to tell: the line stays as it was.
    if (apart < clear * clear) continue;
    // Nor is a stripe or trim of its own colour a mix of the two.
    if (length - (along * along) / apart > (limit * 2) ** 2 && !shadow(i, fit, true)) continue;
    alpha[i] = Math.max(0, Math.min(1, (along / apart - 0.6) / 0.25)) * 255;
  }
  // A cord or strap that lies out on the backdrop is too thin to come through the blur. It stands
  // out clearly, is narrow, and leads away from the piece it hangs on.
  const home = near(inside, w, h, 3);
  const beside = near(inside, w, h, 4);
  const shaded = (i: number) => {
    const darker = at(i, fit[0]!) - raw[0]![i]!;
    const hue = Math.hypot(raw[1]![i]! - at(i, fit[1]!), raw[2]![i]! - at(i, fit[2]!));
    return darker > 0 && darker < 45 && hue < 8;
  };
  const stands = mask.map((_, i) => (unlike(i) > clear ? 1 : 0));
  const cords = new Uint8Array(size);
  for (const part of areas(
    stands.map((v, i) => (v && !home(i) ? 1 : 0)),
    w,
    h,
  )) {
    const xs = part.map((i) => i % w);
    const ys = part.map((i) => Math.floor(i / w));
    const long = Math.hypot(
      xs.reduce((a, b) => Math.max(a, b)) - xs.reduce((a, b) => Math.min(a, b)),
      ys.reduce((a, b) => Math.max(a, b)) - ys.reduce((a, b) => Math.min(a, b)),
    );
    if (long < Math.max(w, h) * 0.02 || part.length > long * 12) continue;
    // A hard shadow is as long and narrow, but has the hue of the backdrop.
    if (part.filter((i) => !shaded(i)).length < part.length * 0.3) continue;
    if (part.some(beside)) for (const i of part) cords[i] = 1;
  }
  // Follow it back over the last few pixels to the piece.
  const reach = near(cords, w, h, 4);
  const joined = mask.map((_, i) => (cords[i] || (stands[i] && reach(i) && !inside[i]) ? 1 : 0));
  const byCord = near(joined, w, h, 1);
  for (let i = 3 * w; i < size - 3 * w; i++) {
    if (alpha[i] === 255 || !byCord(i)) continue;
    // Keep what is nearly as strong as the middle of the cord.
    let most = clear;
    for (let y = -3; y <= 3; y++)
      for (let x = -3; x <= 3; x++) most = Math.max(most, unlike(i + y * w + x));
    alpha[i] = Math.max(alpha[i]!, Math.min(1, Math.max(0, unlike(i) / most - 0.5) / 0.3) * 255);
  }
  // Close pinholes that grain leaves along the line, and drop crumbs that hang on nothing.
  const drawn = alpha.slice();
  for (let i = w; i < size - w; i++)
    alpha[i] = Math.max(
      drawn[i]!,
      Math.min(drawn[i - 1]!, drawn[i + 1]!),
      Math.min(drawn[i - w]!, drawn[i + w]!),
    );
  const shown = areas(
    alpha.map((v) => (v ? 1 : 0)),
    w,
    h,
  );
  const largest = shown.reduce((n, part) => Math.max(n, part.length), 0);
  for (const part of shown) if (part.length < largest * 0.1) for (const i of part) alpha[i] = 0;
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

/** Whether a pixel lies within a few pixels (three times `reach`) of the marked ones. */
function near(marked: ArrayLike<number>, w: number, h: number, reach: number) {
  const grown = blur(Float32Array.from(marked), w, h, reach);
  return (i: number) => grown[i]! > 1e-4;
}

/** The connected parts of a mask, corners included. */
function areas(mask: ArrayLike<number>, w: number, h: number) {
  const seen = new Uint8Array(mask.length);
  const found: number[][] = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue;
    const part = [start];
    seen[start] = 1;
    for (let k = 0; k < part.length; k++) {
      const x = part[k]! % w;
      const y = Math.floor(part[k]! / w);
      for (let v = Math.max(0, y - 1); v <= Math.min(h - 1, y + 1); v++)
        for (let u = Math.max(0, x - 1); u <= Math.min(w - 1, x + 1); u++) {
          const j = v * w + u;
          if (!mask[j] || seen[j]) continue;
          seen[j] = 1;
          part.push(j);
        }
    }
    found.push(part);
  }
  return found;
}

/**
 * A best guess at what lies there, from its outline. Tried on about 300 real garments cut out
 * by hand, it was wrong more often than right. Only two long, separate legs say enough, so for
 * anything else `unsure` is set and the type is asked for.
 */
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
    unsure: !(split && joined && category === trousers),
    pattern: category === "Shoes" ? null : describePattern(lab, mask, w, h),
  };
}
