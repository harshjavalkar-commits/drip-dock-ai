/**
 * Turns clothes, skin and body-point readings of one person into separate pieces.
 * Plain arithmetic on arrays: no browser, network or AI here, so it is unit tested.
 *
 * It can tell a top, a bottom, a dress and shoes apart. It cannot name every kind of garment:
 * the category is a best guess from length, sleeves and colour, and the person confirms it.
 */
import { nameOf } from "./garment-types.ts";

export type Mark = { x: number; y: number; seen: number };
export type Scene = {
  width: number;
  height: number;
  /** Where this scene sits in the full photo, in photo pixels. */
  crop: { x: number; y: number; width: number; height: number };
  rgba: Uint8ClampedArray;
  /** 0 to 1 for every pixel. */
  clothes: Float32Array;
  skin: Float32Array;
  other: Float32Array;
  hair: Float32Array;
  /** The 33 MediaPipe body points, in scene pixels. */
  marks: Mark[];
};
export type Slot = "top" | "bottom" | "full" | "shoes" | "hat" | "bag";
export type SeenPiece = {
  slot: Slot;
  name: string;
  category: string;
  color: string | null;
  pattern: string | null;
  partial: boolean;
  /** True when no visible line separates top and bottom, so the cut is a guess at the hips. */
  guessed: boolean;
  /** False when the piece is too hidden, bent or small here to be recognised from its cutout. */
  clear: boolean;
  /** 0 to 255 for every scene pixel. */
  alpha: Uint8ClampedArray;
  /**
   * Plain cloth filled in where a hand or strap covered it, as RGBA for every scene pixel, or null.
   * It continues the colour around the gap and is always disclosed to the person.
   */
  patch: Uint8ClampedArray | null;
};

/* ---------------------------------------------------------------- */
/* Colour                                                            */
/* ---------------------------------------------------------------- */

const linear = Float32Array.from({ length: 256 }, (_, v) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const curve = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);

export function toLab(r: number, g: number, b: number): [number, number, number] {
  const R = linear[r]!;
  const G = linear[g]!;
  const B = linear[b]!;
  const x = curve((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
  const y = curve(0.2126 * R + 0.7152 * G + 0.0722 * B);
  const z = curve((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** The app's colour names, from a Lab colour measured on worn cloth in ordinary light. */
export function nameColor(L: number, a: number, b: number): string {
  const chroma = Math.hypot(a, b);
  const hue = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  const bluish = hue > 215 && hue < 310;
  if (L < 17 && chroma < 9) return "Black";
  if (bluish && chroma >= 6) {
    if (hue > 296 && chroma > 18) return "Purple";
    if (L < 30) return "Navy";
    if (chroma >= 9) return "Blue";
  }
  if (chroma < 8) {
    if (L < 30) return "Black";
    if (L > 80) return "White";
    return "Grey";
  }
  if (hue >= 310 || hue < 15)
    return L < 30 ? "Burgundy" : hue >= 310 && hue < 340 ? "Purple" : "Pink";
  if (hue < 45) {
    if (chroma < 22 && L > 55) return "Pink";
    if (L < 28) return chroma < 18 ? "Brown" : "Burgundy";
    return chroma < 24 ? "Brown" : L > 62 ? "Pink" : "Red";
  }
  if (hue < 100) {
    if (L > 84 && chroma < 20) return chroma < 12 ? "White" : "Cream";
    if (L > 60 && chroma < 32) return "Beige";
    if (hue < 68 && L > 48 && chroma > 42) return "Orange";
    if (hue >= 68 && L > 58 && chroma > 38) return "Yellow";
    if (hue > 88 && L < 58) return "Olive";
    return "Brown";
  }
  if (hue < 122 && chroma < 40 && L < 62) return "Olive";
  if (hue < 108 && L > 70) return "Yellow";
  if (hue < 200) return "Green";
  return chroma < 14 ? "Grey" : "Blue";
}

/* ---------------------------------------------------------------- */
/* Small image helpers                                               */
/* ---------------------------------------------------------------- */

type Mask = Uint8Array;

function count(mask: Mask) {
  let n = 0;
  for (const v of mask) n += v;
  return n;
}

/**
 * Drops specks: keeps connected areas of at least `share` of the largest one.
 * With `touching`, an area must also contain one of those pixels.
 */
export function mainAreas(
  mask: Mask,
  w: number,
  h: number,
  share: number,
  touching?: Iterable<number>,
): Mask {
  const label = new Int32Array(w * h);
  const sizes = [0];
  const stack: number[] = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || label[start]) continue;
    const id = sizes.length;
    sizes.push(0);
    label[start] = id;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop()!;
      sizes[id]!++;
      const x = i % w;
      const visit = (j: number) => {
        if (mask[j] && !label[j]) {
          label[j] = id;
          stack.push(j);
        }
      };
      if (x > 0) visit(i - 1);
      if (x < w - 1) visit(i + 1);
      if (i >= w) visit(i - w);
      if (i < w * (h - 1)) visit(i + w);
    }
  }
  if (touching) {
    const touched = new Set<number>();
    for (const i of touching) touched.add(label[i] ?? 0);
    sizes.forEach((_, id) => {
      if (!touched.has(id)) sizes[id] = 0;
    });
  }
  const least = Math.max(1, sizes.reduce((a, b) => Math.max(a, b), 0) * share);
  return mask.map((v, i) => (v && sizes[label[i]!]! >= least ? 1 : 0));
}

/** Averages each value with its neighbours, three times over, which is close to a Gaussian blur. */
export function blur(values: Float32Array, w: number, h: number, radius: number): Float32Array {
  let from = values;
  const span = radius * 2 + 1;
  for (let pass = 0; pass < 3; pass++) {
    const across = new Float32Array(values.length);
    for (let y = 0; y < h; y++) {
      let sum = 0;
      for (let x = -radius; x < w; x++) {
        sum += x + radius < w ? from[y * w + x + radius]! : 0;
        if (x - radius - 1 >= 0) sum -= from[y * w + x - radius - 1]!;
        if (x >= 0) across[y * w + x] = sum / span;
      }
    }
    const down = new Float32Array(values.length);
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let y = -radius; y < h; y++) {
        sum += y + radius < h ? across[(y + radius) * w + x]! : 0;
        if (y - radius - 1 >= 0) sum -= across[(y - radius - 1) * w + x]!;
        if (y >= 0) down[y * w + x] = sum / span;
      }
    }
    from = down;
  }
  return from;
}

/**
 * Takes off edge bits that look like what is right outside the piece and unlike its middle: wall
 * seen past a loose hem, or a tie that belongs to the garment above. A contrasting cuff stays,
 * because nothing outside matches it. Changes nothing when the middle and the surroundings look
 * alike, or when so much would go that the guess is probably wrong.
 */
function dropStrangers(lab: Float32Array, mask: Mask, w: number, h: number) {
  const n = count(mask);
  const size = Math.sqrt(n);
  const near = blur(Float32Array.from(mask), w, h, Math.max(2, Math.round(size / 14)));
  const middle: number[] = [];
  const around: number[] = [];
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] && near[i]! > 0.97) middle.push(i);
    else if (!mask[i] && near[i]! > 0.03) around.push(i);
  }
  if (middle.length < n * 0.15 || around.length < 50) return;
  const own = palette(lab, middle);
  const other = palette(lab, around);
  const lean = new Float32Array(mask.length);
  for (let i = 0; i < mask.length; i++) if (mask[i]) lean[i] = other(i) - own(i);
  const r = Math.max(1, Math.round(size / 70));
  const smooth = blur(lean, w, h, r);
  const share = blur(Float32Array.from(mask), w, h, r);
  // Light falling on the edge also shifts its colour, so the difference has to be a large one.
  const tone = [0, 1, 2].map((k) => {
    const usual = middle.reduce((sum, i) => sum + lab[i * 3 + k]!, 0) / middle.length;
    return blur(
      Float32Array.from(mask, (v, i) => (v ? lab[i * 3 + k]! - usual : 0)),
      w,
      h,
      r,
    );
  });
  const strange: Mask = new Uint8Array(mask.length);
  const edge: number[] = [];
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || smooth[i]! / share[i]! < 1.3) continue;
    if (Math.hypot(tone[0]![i]!, tone[1]![i]!, tone[2]![i]!) / share[i]! < 26) continue;
    strange[i] = 1;
    if (near[i]! < 0.75) edge.push(i);
  }
  if (!edge.length) return;
  const bits = mainAreas(strange, w, h, 0, edge);
  if (count(bits) > n * 0.15) return;
  // A little wider, or a thin fringe of the other colour stays behind.
  const wide = blur(Float32Array.from(bits), w, h, Math.max(1, Math.round(size / 60)));
  for (let i = 0; i < mask.length; i++) if (wide[i]! > 0.06) mask[i] = 0;
}

/** Keeps only the pixels in the main colour, or null when no single colour covers most of it. */
function mainCloth(lab: Float32Array, mask: Mask): Mask | null {
  const typical = [0, 1, 2].map((k) => {
    const values: number[] = [];
    for (let i = 0; i < mask.length; i += 3) if (mask[i]) values.push(lab[i * 3 + k]!);
    return median(values);
  });
  const same = mask.map((v, i) =>
    v &&
    Math.hypot(
      (lab[i * 3]! - typical[0]!) * 0.6,
      lab[i * 3 + 1]! - typical[1]!,
      lab[i * 3 + 2]! - typical[2]!,
    ) < 11
      ? 1
      : 0,
  );
  return count(same) > count(mask) * 0.7 ? same : null;
}

/** Continues plain cloth across a gap by averaging the cloth around it, nearest first. */
function fillCloth(rgba: Uint8ClampedArray, cloth: Mask, gap: Mask, w: number, h: number) {
  const size = w * h;
  // Widen the gap a little: pixels right beside a hand carry its shadow and colour.
  const wide = blur(Float32Array.from(gap), w, h, 2);
  const patch = new Uint8ClampedArray(size * 4);
  const todo: number[] = [];
  for (let i = 0; i < size; i++) if (wide[i]! > 0.02) todo.push(i);
  const source = new Float32Array(size);
  for (let i = 0; i < size; i++) source[i] = cloth[i] && wide[i]! < 0.01 ? 1 : 0;
  const sums = new Float32Array(size * 4);
  for (const radius of [3, 7, 15, 31]) {
    const weight = blur(source, w, h, radius);
    const colours = [0, 1, 2].map((k) =>
      blur(
        source.map((v, i) => v * rgba[i * 4 + k]!),
        w,
        h,
        radius,
      ),
    );
    // Close samples count for more, so shading carries on from the edge of the gap.
    const say = 1 / (radius * radius);
    for (const i of todo) {
      for (let k = 0; k < 3; k++) sums[i * 4 + k]! += colours[k]![i]! * say;
      sums[i * 4 + 3]! += weight[i]! * say;
    }
  }
  for (const i of todo) {
    const total = sums[i * 4 + 3]!;
    if (total < 1e-7) continue;
    for (let k = 0; k < 3; k++) patch[i * 4 + k] = sums[i * 4 + k]! / total;
    patch[i * 4 + 3] = Math.min(1, wide[i]! * 3) * 255;
  }
  return patch;
}

/** How typical each colour is of an area, so printed and multicoloured cloth is handled too. */
function palette(lab: Float32Array, pixels: number[]) {
  const LEVELS = 9;
  const SHADES = 15;
  const bins = new Float32Array(LEVELS * SHADES * SHADES);
  const cell = (i: number) => [
    Math.min(LEVELS - 1, Math.max(0, Math.floor(lab[i * 3]! / 12))),
    Math.min(SHADES - 1, Math.max(0, Math.floor((lab[i * 3 + 1]! + 60) / 8))),
    Math.min(SHADES - 1, Math.max(0, Math.floor((lab[i * 3 + 2]! + 60) / 8))),
  ];
  for (const i of pixels) {
    const [l, a, b] = cell(i) as [number, number, number];
    for (let x = Math.max(0, l - 1); x <= Math.min(LEVELS - 1, l + 1); x++)
      for (let y = Math.max(0, a - 1); y <= Math.min(SHADES - 1, a + 1); y++)
        for (let z = Math.max(0, b - 1); z <= Math.min(SHADES - 1, b + 1); z++)
          bins[(x * SHADES + y) * SHADES + z]! +=
            1 / (1 + Math.abs(x - l) + Math.abs(y - a) + Math.abs(z - b)) / pixels.length;
  }
  return (i: number) => {
    const [l, a, b] = cell(i) as [number, number, number];
    return Math.log(bins[(l * SHADES + a) * SHADES + b]! + 0.004);
  };
}

const distanceToLine = (x: number, y: number, a: Mark, b: Mark) => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - a.x - t * dx, y - a.y - t * dy);
};

const middle = (a: Mark, b: Mark): Mark => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
  seen: Math.min(a.seen, b.seen),
});

const median = (values: number[]) =>
  values.length ? values.sort((a, b) => a - b)[values.length >> 1]! : 0;

/* ---------------------------------------------------------------- */
/* The line between top and bottom                                   */
/* ---------------------------------------------------------------- */

/**
 * Finds the path from left to right where cloth colour changes most, near the hips.
 * Returns the row for each column and how strong the change is, in Lab units.
 */
function findSeam(
  lab: Float32Array,
  cloth: Mask,
  w: number,
  from: number,
  to: number,
  left: number,
  right: number,
  expected: number,
  reach: number,
) {
  const cols = right - left + 1;
  const rows = to - from + 1;
  const change = new Float32Array(cols * rows).fill(-1);
  const top = from - reach;
  const span = rows + reach * 2;
  const sum = new Float32Array((span + 1) * 4);
  for (let c = 0; c < cols; c++) {
    // Average neighbouring columns a little, so folds and prints count for less.
    sum.fill(0);
    for (let r = 0; r < span; r++) {
      const i = (top + r) * w + left + c;
      const on = top + r >= 0 && i < cloth.length && cloth[i] ? 1 : 0;
      for (let k = 0; k < 3; k++)
        sum[(r + 1) * 4 + k] = sum[r * 4 + k]! + (on ? lab[i * 3 + k]! : 0);
      sum[(r + 1) * 4 + 3] = sum[r * 4 + 3]! + on;
    }
    for (let r = 0; r < rows; r++) {
      const at = (r + reach) * 4;
      const up = r * 4;
      const down = (r + reach * 2) * 4;
      const above = sum[at + 3]! - sum[up + 3]!;
      const below = sum[down + 3]! - sum[at + 3]!;
      if (above < reach * 0.5 || below < reach * 0.5) continue;
      let d = 0;
      for (let k = 0; k < 3; k++) {
        const diff =
          (sum[at + k]! - sum[up + k]!) / above - (sum[down + k]! - sum[at + k]!) / below;
        // Shadows change lightness more than colour, so lightness counts for less.
        d += diff * diff * (k ? 1 : 0.5);
      }
      change[r * cols + c] = Math.sqrt(d);
    }
  }
  const cost = new Float32Array(cols * rows);
  const back = new Int16Array(cols * rows);
  for (let c = 0; c < cols; c++)
    for (let r = 0; r < rows; r++) {
      const d = change[r * cols + c]!;
      const drift = Math.abs(from + r - expected) / rows;
      let best = Infinity;
      let step = 0;
      if (!c) best = 0;
      else
        for (let s = -2; s <= 2; s++) {
          const q = r + s;
          if (q < 0 || q >= rows) continue;
          const v = cost[q * cols + c - 1]! + Math.abs(s) * 2;
          if (v < best) {
            best = v;
            step = s;
          }
        }
      cost[r * cols + c] = best - Math.min(40, Math.max(0, d)) + drift * 8;
      back[r * cols + c] = step;
    }
  let end = 0;
  for (let r = 1; r < rows; r++)
    if (cost[r * cols + cols - 1]! < cost[end * cols + cols - 1]!) end = r;
  const path = new Int32Array(cols);
  const strengths: number[] = [];
  for (let c = cols - 1, r = end; c >= 0; c--) {
    path[c] = from + r;
    const d = change[r * cols + c]!;
    if (d >= 0) strengths.push(d);
    r += back[r * cols + c]!;
  }
  return { path, strength: median(strengths) };
}

/* ---------------------------------------------------------------- */
/* Describing a piece                                                */
/* ---------------------------------------------------------------- */

export function describeColor(lab: Float32Array, mask: Mask) {
  const tally = new Map<string, number>();
  let n = 0;
  for (let i = 0; i < mask.length; i += 2) {
    if (!mask[i]) continue;
    const name = nameColor(lab[i * 3]!, lab[i * 3 + 1]!, lab[i * 3 + 2]!);
    tally.set(name, (tally.get(name) ?? 0) + 1);
    n++;
  }
  if (!n) return null;
  // Name the typical colour first; shadows and highlights scatter into neighbouring names.
  const typical = [0, 1, 2].map((k) => {
    const values: number[] = [];
    const step = Math.max(2, Math.floor(n / 4000) * 2);
    for (let i = 0; i < mask.length; i += step) if (mask[i]) values.push(lab[i * 3 + k]!);
    return median(values);
  });
  const name = nameColor(typical[0]!, typical[1]!, typical[2]!);
  const vivid = [...tally].filter(
    ([c, k]) => k > n * 0.14 && !["Black", "White", "Grey", "Beige", "Brown", "Cream"].includes(c),
  );
  return (tally.get(name) ?? 0) < n * 0.4 && vivid.length > 2 ? "Multi" : name;
}

/** Only answers when the evidence is clear; otherwise the pattern is left for the person. */
export function describePattern(lab: Float32Array, mask: Mask, w: number, h: number) {
  // Compare each pixel with its surroundings, which cancels folds and shading.
  const r = 6;
  let n = 0;
  let busy = 0;
  let hue = 0;
  for (let y = r; y < h - r; y += 2)
    for (let x = r; x < w - r; x += 2) {
      const i = y * w + x;
      if (!mask[i] || !mask[i - r] || !mask[i + r] || !mask[i - r * w] || !mask[i + r * w])
        continue;
      n++;
      let light = 0;
      let color = 0;
      for (const j of [i - r, i + r, i - r * w, i + r * w]) {
        light += Math.abs(lab[i * 3]! - lab[j * 3]!);
        color += Math.hypot(lab[i * 3 + 1]! - lab[j * 3 + 1]!, lab[i * 3 + 2]! - lab[j * 3 + 2]!);
      }
      if (light / 4 > 12) busy++;
      if (color / 4 > 9) hue++;
    }
  if (n < 150) return null;
  return busy / n < 0.12 && hue / n < 0.08 ? "Solid" : null;
}

/* ---------------------------------------------------------------- */
/* Putting it together                                               */
/* ---------------------------------------------------------------- */

export function findPieces(scene: Scene): SeenPiece[] {
  const { width: w, height: h, rgba, marks } = scene;
  const size = w * h;
  const lab = new Float32Array(size * 3);
  for (let i = 0; i < size; i++)
    lab.set(toLab(rgba[i * 4]!, rgba[i * 4 + 1]!, rgba[i * 4 + 2]!), i * 3);

  const [ls, rs, le, re, lw, rw, lh, rh, lk, rk, la, ra] = marks
    .slice(11, 17)
    .concat(marks.slice(23, 29)) as [
    Mark,
    Mark,
    Mark,
    Mark,
    Mark,
    Mark,
    Mark,
    Mark,
    Mark,
    Mark,
    Mark,
    Mark,
  ];
  const shoulder = middle(ls, rs);
  const hip = middle(lh, rh);
  const knee = middle(lk, rk);
  const ankle = middle(la, ra);
  const torso = Math.max(20, hip.y - shoulder.y);
  const girth = Math.max(Math.abs(ls.x - rs.x), Math.abs(lh.x - rh.x), torso * 0.35);
  const inside = (m: Mark, need = 0.5) => m.seen > need && m.y < h * 0.99 && m.x > 0 && m.x < w;

  // Clothes near this person's body, so a neighbour's sleeve is left out.
  const near = girth * 1.1 + torso * 0.35;
  const bones: [Mark, Mark][] = [
    [ls, le],
    [le, lw],
    [rs, re],
    [re, rw],
    [shoulder, hip],
    [lh, lk],
    [lk, la],
    [rh, rk],
    [rk, ra],
  ];
  const cloth0: Mask = new Uint8Array(size);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (scene.clothes[i]! < 0.5) continue;
      if (bones.some(([a, b]) => distanceToLine(x, y, a, b) < near)) cloth0[i] = 1;
    }
  const onBody: number[] = [];
  for (const [a, b] of bones)
    for (let t = 0; t <= 1; t += 0.02) {
      const x = Math.round(a.x + (b.x - a.x) * t);
      const y = Math.round(a.y + (b.y - a.y) * t);
      if (x >= 0 && y >= 0 && x < w && y < h) onBody.push(y * w + x);
    }
  const cloth = mainAreas(cloth0, w, h, 0.02, onBody);
  if (count(cloth) < size * 0.01) return [];

  // --- Shoes: clothes or accessory pixels around each foot, below the ankle. ---
  const shoes: Mask = new Uint8Array(size);
  const feet = [
    [marks[27]!, marks[29]!, marks[31]!],
    [marks[28]!, marks[30]!, marks[32]!],
  ].filter((foot) => foot.every((m) => inside(m, 0.4)));
  for (const [ank, heel, toe] of feet as [Mark, Mark, Mark][]) {
    const long = Math.max(Math.hypot(toe.x - heel.x, toe.y - heel.y), torso * 0.12);
    const reach = long * 0.55;
    const y0 = Math.max(0, Math.floor(Math.min(ank.y, heel.y) - reach));
    const y1 = Math.min(h - 1, Math.ceil(Math.max(heel.y, toe.y) + reach * 1.6));
    const x0 = Math.max(0, Math.floor(Math.min(heel.x, toe.x) - reach * 1.6));
    const x1 = Math.min(w - 1, Math.ceil(Math.max(heel.x, toe.x) + reach * 1.6));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const i = y * w + x;
        const far = distanceToLine(x, y, heel, toe);
        // The model files most shoes under accessories, so those pixels are trusted further out.
        const accessory = scene.other[i]! > 0.35 && scene.other[i]! > scene.clothes[i]!;
        if (y < ank.y - reach * 0.6) continue;
        if (accessory ? far < reach * 1.8 : cloth0[i] && y > heel.y - reach * 0.7 && far < reach)
          shoes[i] = 1;
      }
  }

  // --- Top and bottom. ---
  const top: Mask = new Uint8Array(size);
  const bottom: Mask = new Uint8Array(size);
  let guessed = false;
  let full = false;
  const body = cloth.map((v, i) => (v && !shoes[i] ? 1 : 0));
  // Lying down or upside down: the rules below assume an upright body, so keep it as one piece.
  const upright = hip.y - shoulder.y > Math.abs(hip.x - shoulder.x);
  const legsShown = upright && inside(hip, 0.4) && h - hip.y > torso * 0.25;
  if (!legsShown) top.set(body);
  else {
    const thigh = Math.max(torso * 0.5, (inside(knee, 0.3) ? knee.y : hip.y + torso * 0.8) - hip.y);
    const from = Math.max(0, Math.round(shoulder.y + torso * 0.45));
    const to = Math.max(from + 4, Math.min(h - 2, Math.round(hip.y + thigh * 0.75)));
    const half = Math.max(Math.abs(lh.x - rh.x), torso * 0.3) * 0.75;
    const left = Math.max(0, Math.round(hip.x - half));
    const right = Math.max(left + 4, Math.min(w - 1, Math.round(hip.x + half)));
    const reach = Math.max(4, Math.round(torso * 0.07));
    const waist = hip.y - torso * 0.05;
    const seam = findSeam(lab, body, w, from, to, left, right, waist, reach);

    // Two legs with a gap between them mean trousers or shorts, not a dress.
    let gaps = 0;
    let checked = 0;
    const legEnd = Math.min(h - 1, Math.round(inside(ankle, 0.3) ? ankle.y : hip.y + thigh * 1.6));
    for (let y = Math.round(hip.y + thigh * 0.25); y < legEnd; y += 2) {
      const a = Math.max(0, Math.round(hip.x - girth * 1.2));
      const b = Math.min(w - 1, Math.round(hip.x + girth * 1.2));
      const runs: number[] = [];
      let run = 0;
      for (let x = a; x <= b + 1; x++) {
        if (x <= b && body[y * w + x]) run++;
        else {
          if (run > girth * 0.1) runs.push(run);
          run = 0;
        }
      }
      if (!runs.length) continue;
      checked++;
      if (runs.length > 1) gaps++;
    }
    // Legs held together show no gap, but trousers still narrow towards the ankle.
    const widthAt = (y: number) => {
      let n = 0;
      const row = Math.round(y);
      if (row < 0 || row >= h) return 0;
      for (let x = Math.max(0, Math.round(hip.x - girth)); x < Math.min(w, hip.x + girth); x++)
        n += body[row * w + x]!;
      return n;
    };
    const shin = knee.y + (ankle.y - knee.y) * 0.4;
    const tapers =
      inside(ankle, 0.4) &&
      widthAt(shin) > girth * 0.15 &&
      widthAt(shin) < widthAt(hip.y + thigh * 0.15) * 0.68;
    const twoLegs = tapers || (checked > 3 && gaps / checked > 0.35);
    let below = 0;
    let room = 0;
    for (let y = Math.round(hip.y + thigh * 0.2); y < Math.min(h, hip.y + thigh * 0.6); y++)
      for (let x = left; x <= right; x++) {
        room++;
        below += body[y * w + x]!;
      }
    const covered = below / (room || 1) > 0.45;
    // A belt or a print makes a line without changing the cloth, so both sides must differ too.
    const side = (a: number, b: number) =>
      [0, 1, 2].map((k) => {
        const values: number[] = [];
        for (let y = Math.max(0, Math.round(a)); y < Math.min(h, b); y += 2)
          for (let x = left; x <= right; x += 2)
            if (body[y * w + x]) values.push(lab[(y * w + x) * 3 + k]!);
        return median(values);
      });
    const line = median([...seam.path]);
    const over = side(shoulder.y + torso * 0.2, line - reach);
    const under = side(line + reach, line + reach + thigh * 0.7);
    const differ = Math.hypot(
      (over[0]! - under[0]!) * 0.7,
      over[1]! - under[1]!,
      over[2]! - under[2]!,
    );
    const clear = seam.strength > 13 && differ > (twoLegs ? 5 : 11);
    if (!clear) {
      if (covered && !twoLegs && checked > 3) full = true;
      else {
        guessed = covered;
        seam.path.fill(Math.round(covered ? waist : h));
      }
    }
    if (full) top.set(body);
    else {
      const forearms: [Mark, Mark][] = [
        [le, lw],
        [re, rw],
      ];
      const sleeve = Math.max(4, girth * 0.17);
      const rowAt = (x: number) => seam.path[Math.max(0, Math.min(right - left, x - left))]!;
      // Learn what each garment looks like away from the line, then let colour settle the cloth
      // near it: belts, untucked hems, and sleeves hanging beside the hips.
      const sample = (a: number, b: number) => {
        const pixels: number[] = [];
        for (let y = Math.max(0, Math.round(a)); y < Math.min(h, b); y++)
          for (let x = left; x <= right; x++) if (body[y * w + x]) pixels.push(y * w + x);
        return pixels;
      };
      const line = median([...seam.path]);
      const above = sample(shoulder.y + torso * 0.15, line - reach);
      const below = sample(line + reach, line + reach + thigh * 0.8);
      const byColour = clear && above.length > 60 && below.length > 60;
      let lean = new Float32Array(size);
      if (byColour) {
        const upper = palette(lab, above);
        const lower = palette(lab, below);
        for (let i = 0; i < size; i++) if (body[i]) lean[i] = upper(i) - lower(i);
        lean = blur(lean, w, h, Math.max(1, Math.round(torso / 36))) as Float32Array<ArrayBuffer>;
      }
      const band = torso * 0.3;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          if (!body[i]) continue;
          const over = rowAt(x) - y;
          let isTop = over > 0;
          const byArm =
            y < hip.y + thigh &&
            forearms.some(([a, b]) => b.seen > 0.4 && distanceToLine(x, y, a, b) < sleeve);
          if (byColour && (byArm || Math.abs(over) < band))
            // The further from the line, the more colour evidence it takes to change sides.
            isTop = lean[i]! + (byArm ? 0 : (over / band) * 4) > 0;
          else if (!isTop && byArm) isTop = x < left || x > right;
          (isTop ? top : bottom)[i] = 1;
        }
      // A stray patch of one garment inside the other belongs to the other.
      const solidTop = mainAreas(top, w, h, 0.12);
      for (let i = 0; i < size; i++)
        if (top[i] && !solidTop[i]) {
          top[i] = 0;
          bottom[i] = 1;
        }
      // Hems are not made of thin points: give any spike beside the line to the other garment.
      if (byColour) {
        const wide = Math.max(2, Math.round(torso / 14));
        const core = blur(Float32Array.from(top), w, h, wide).map((v) => (v > 0.8 ? 1 : 0));
        const grown = blur(core, w, h, wide);
        for (let y = Math.max(0, Math.round(line - band * 0.2)); y < Math.min(h, line + band); y++)
          for (let x = left; x <= right; x++) {
            const i = y * w + x;
            if (top[i] && grown[i]! < 0.12) {
              top[i] = 0;
              bottom[i] = 1;
            }
          }
      }
      // Trousers stay close to the legs; anything further out is background or a bag.
      if (twoLegs) {
        const legBones: [Mark, Mark][] = [
          [lh, lk],
          [lk, la],
          [rh, rk],
          [rk, ra],
          [lh, rh],
        ];
        for (let i = 0; i < size; i++)
          if (
            bottom[i] &&
            !legBones.some(([a, b]) => distanceToLine(i % w, Math.floor(i / w), a, b) < torso * 0.3)
          )
            bottom[i] = 0;
      }
      const solidBottom = mainAreas(bottom, w, h, 0.12);
      for (let i = 0; i < size; i++) if (!solidBottom[i]) bottom[i] = 0;
    }
  }

  // --- Turn areas into described pieces. ---
  const skinAlong = (a: Mark, b: Mark, t0: number, t1: number) => {
    let skin = 0;
    let dressed = 0;
    for (let t = t0; t <= t1; t += 0.05) {
      const x = Math.round(a.x + (b.x - a.x) * t);
      const y = Math.round(a.y + (b.y - a.y) * t);
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const i = y * w + x;
      if (scene.skin[i]! > 0.5) skin++;
      else if (cloth[i]) dressed++;
    }
    return { skin, dressed };
  };
  const pieces: SeenPiece[] = [];
  const add = (
    slot: Slot,
    raw: Mask,
    category: (color: string | null) => string,
    partial: boolean,
    isClear: (mask: Mask) => boolean,
  ) => {
    const extra = slot === "shoes" || slot === "hat" || slot === "bag";
    const mask = mainAreas(raw, w, h, slot === "shoes" ? 0.25 : extra ? 0.9 : 0.12);
    const n = count(mask);
    const least = slot === "shoes" ? 0.012 : slot === "hat" ? 0.05 : slot === "bag" ? 0.08 : 0.06;
    if (n < torso * torso * least) return;
    // Not for tops: a lamp behind the person tints the shoulders in the colour of the backdrop.
    if (slot === "bottom" || slot === "full") dropStrangers(lab, mask, w, h);
    const color = describeColor(lab, mask);
    const kind = category(color);
    const pattern = extra ? null : describePattern(lab, mask, w, h);
    let covered: Mask | null = null;
    let cloth = mask;
    if (slot === "top" || slot === "full") {
      if (pattern === "Solid") covered = coveredChest(mask);
      // Plain cloth with a print on it can still be continued under hair, in its main colour.
      const hidden = hairOver(mask);
      const plain = hidden && mainCloth(lab, mask);
      if (hidden && plain) {
        covered = covered ? covered.map((v, i) => v | hidden[i]!) : hidden;
        cloth = plain;
      }
    }
    const patch = covered ? fillCloth(rgba, cloth, covered, w, h) : null;
    if (covered) for (let i = 0; i < size; i++) if (covered[i]) mask[i] = 1;
    // Smooth the outline: the model works on small images, which leaves steps along every edge.
    const soft = blur(
      Float32Array.from(mask),
      w,
      h,
      extra ? 1 : Math.max(1, Math.round(Math.max(w, h) / 320)),
    );
    const alpha = new Uint8ClampedArray(size);
    for (let i = 0; i < size; i++) {
      const t = Math.max(0, Math.min(1, (soft[i]! - 0.42) / 0.3));
      alpha[i] = t * t * (3 - 2 * t) * 255;
    }
    pieces.push({
      slot,
      name: nameOf(color, kind),
      category: kind,
      color,
      pattern,
      partial,
      guessed: guessed && (slot === "top" || slot === "bottom"),
      clear: isClear(mask),
      alpha,
      patch,
    });
  };

  // --- Would someone recognise this cutout? ---
  const filled = (mask: Mask, points: [number, number][]) => {
    let on = 0;
    for (const [x, y] of points) {
      const px = Math.round(x);
      const py = Math.round(y);
      if (px >= 0 && py >= 0 && px < w && py < h) on += mask[py * w + px]!;
    }
    return on / (points.length || 1);
  };
  /** Points spread over the chest and belly, a little inside the body's edge. */
  const chest: [number, number][] = [];
  for (let t = 0.15; t <= 0.8; t += 0.05)
    for (let u = 0.12; u <= 0.88; u += 0.08)
      chest.push([
        (ls.x + (lh.x - ls.x) * t) * u + (rs.x + (rh.x - rs.x) * t) * (1 - u),
        (ls.y + (lh.y - ls.y) * t) * u + (rs.y + (rh.y - rs.y) * t) * (1 - u),
      ]);
  /** Gaps over the chest made by a hand, arm or strap. An open neckline is not a gap. */
  function coveredChest(mask: Mask): Mask | null {
    const gap: Mask = new Uint8Array(size);
    const neck: number[] = [];
    let room = 0;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const t = (y - shoulder.y) / torso;
        if (t < 0.12 || t > 0.95) continue;
        const a = ls.x + (lh.x - ls.x) * t;
        const b = rs.x + (rh.x - rs.x) * t;
        const u = (x - a) / (b - a || 1);
        if (u < 0.04 || u > 0.96) continue;
        room++;
        const i = y * w + x;
        if (mask[i]) continue;
        gap[i] = 1;
        if (t < 0.18) neck.push(i);
      }
    const open = mainAreas(gap, w, h, 0, neck);
    let n = 0;
    for (let i = 0; i < size; i++) {
      if (gap[i] && neck.length && open[i]) gap[i] = 0;
      n += gap[i]!;
    }
    // Too much covered means too much invented.
    return n > room * 0.01 && n < room * 0.3 ? gap : null;
  }
  /** Hair lying on the cloth: cloth directly on both sides of it. Hair beside the neck is not. */
  function hairOver(mask: Mask): Mask | null {
    const gap: Mask = new Uint8Array(size);
    const wide = girth * 0.6;
    const from = Math.max(0, Math.round(shoulder.y - torso * 0.05));
    const to = Math.min(h, Math.round(hip.y));
    let n = 0;
    for (let y = from; y < to; y++) {
      let start = -1; // Where the run of hair after the last cloth pixel began.
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (mask[i]) {
          if (start >= 0 && x - start < wide)
            for (let k = start; k < x; k++) {
              gap[y * w + k] = 1;
              n++;
            }
          start = x + 1;
        } else if (start >= 0 && scene.hair[i]! < 0.3) start = -1;
      }
    }
    return n > 8 && n < count(mask) * 0.15 ? gap : null;
  }
  const facing = Math.abs(ls.x - rs.x) > torso * 0.3;
  const along = (a: Mark, b: Mark, end = 1) => {
    const points: [number, number][] = [];
    for (let t = 0.1; t <= end; t += 0.05)
      points.push([a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t]);
    return points;
  };
  const straightLegs =
    upright && [lk, rk].every((k) => inside(k, 0.4) && k.y - hip.y > torso * 0.5);
  /** Sitting or squatting hides the hem, and the top runs into whatever is below it. */
  const seated = [lk, rk].every((k) => inside(k, 0.5) && k.y - hip.y < torso * 0.4);
  const toPhoto = scene.crop.width / w;
  /** A compact shape of reasonable size: rules out slivers, straps and blurred specks. */
  const compact = (mask: Mask) => {
    const columns = new Uint8Array(w);
    const rows = new Uint8Array(h);
    for (let i = 0; i < size; i++)
      if (mask[i]) {
        columns[i % w] = 1;
        rows[Math.floor(i / w)] = 1;
      }
    const wide = count(columns);
    const tall = count(rows);
    return Math.max(wide, tall) * toPhoto > 110 && count(mask) / (wide * tall) > 0.42;
  };

  const arms = [skinAlong(le, lw, 0.1, 0.7), skinAlong(re, rw, 0.1, 0.7)];
  const bareArms = arms.reduce((s, a) => s + a.skin, 0) > arms.reduce((s, a) => s + a.dressed, 0);
  const cutOff = (mask: Mask) => {
    let edge = 0;
    for (let x = 0; x < w; x++) edge += mask[(h - 1) * w + x]!;
    return edge > girth * 0.2;
  };
  if (full)
    add(
      "full",
      top,
      () => "Dresses",
      cutOff(top),
      (mask) => facing && straightLegs && filled(mask, chest) > 0.8,
    );
  else {
    // A coat is still wide above the knee. A stray strip of shadow or a tied sleeve is not.
    const low = Math.round(hip.y + (knee.y - hip.y) * 0.55);
    let across = 0;
    for (let x = 0; x < w; x++) across += low >= 0 && low < h ? top[low * w + x]! : 0;
    const long = inside(knee, 0.3) && across > girth * 0.55;
    add(
      "top",
      top,
      () => (bareArms ? "T-Shirts" : long ? "Coats" : "Shirts"),
      !legsShown || cutOff(top),
      (mask) => upright && !seated && facing && filled(mask, chest) > 0.8,
    );
    const legs = [skinAlong(lk, la, 0.15, 0.7), skinAlong(rk, ra, 0.15, 0.7)];
    const bareLegs = legs.reduce((s, a) => s + a.skin, 0) > legs.reduce((s, a) => s + a.dressed, 0);
    let joined = 0;
    let rows = 0;
    for (let y = Math.round(hip.y + (knee.y - hip.y) * 0.45); y < Math.min(h, knee.y); y += 2) {
      let runs = 0;
      let on = 0;
      for (let x = 0; x < w; x++) {
        const v = bottom[y * w + x]!;
        if (v && !on) runs++;
        on = v;
      }
      if (runs) rows++;
      if (runs === 1) joined++;
    }
    const skirt = rows > 3 && joined / rows > 0.8 && bareLegs;
    add(
      "bottom",
      bottom,
      (color) =>
        skirt
          ? "Skirts"
          : bareLegs
            ? "Shorts"
            : color === "Blue" || color === "Navy"
              ? "Jeans"
              : "Trousers",
      !inside(ankle, 0.3) || cutOff(bottom),
      (mask) => {
        const reachTo = bareLegs ? 0.4 : 1;
        const thighs = [...along(lh, lk, reachTo), ...along(rh, rk, reachTo)];
        const shins = bareLegs ? [] : [...along(lk, la, 0.7), ...along(rk, ra, 0.7)];
        return (
          straightLegs &&
          filled(mask, thighs) > 0.8 &&
          filled(mask, shins) > (shins.length ? 0.65 : -1)
        );
      },
    );
  }
  add(
    "shoes",
    shoes,
    () => "Shoes",
    feet.length < 2,
    (mask) => {
      // Mostly accessory pixels: otherwise it is likely a trouser hem.
      let accessory = 0;
      for (let i = 0; i < size; i++)
        if (mask[i] && scene.other[i]! > scene.clothes[i]!) accessory++;
      return feet.length === 2 && accessory > count(mask) * 0.75 && compact(mask);
    },
  );

  // --- Hats and bags: what is left of the accessory pixels. ---
  const extras: Mask = new Uint8Array(size);
  for (let i = 0; i < size; i++)
    if (!shoes[i] && scene.other[i]! > 0.5 && scene.other[i]! > scene.clothes[i]!) extras[i] = 1;
  const nose = marks[0]!;
  const ears = Math.max(torso * 0.16, Math.abs(marks[7]!.x - marks[8]!.x));
  // A hat ends above the eyes. Hair and face below its brim would change its colour.
  const brow = Math.min(nose.y, (marks[2]!.y + marks[5]!.y) / 2) - ears * 0.12;
  const hat = extras.map((v, i) =>
    v &&
    Math.floor(i / w) < brow &&
    scene.hair[i]! < 0.3 &&
    scene.skin[i]! < 0.3 &&
    Math.abs((i % w) - nose.x) < ears * 1.6
      ? 1
      : 0,
  );
  add("hat", hat, () => "Caps", false, compact);
  const bag = extras.map((v, i) => {
    const y = Math.floor(i / w);
    return v && y > shoulder.y && Math.abs((i % w) - hip.x) < near * 1.6 ? 1 : 0;
  });
  add("bag", bag, () => "Bags", true, compact);
  return pieces;
}
