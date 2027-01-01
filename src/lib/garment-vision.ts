/**
 * Turns clothes, skin and body-point readings of one person into separate pieces.
 * Plain arithmetic on arrays: no browser, network or AI here, so it is unit tested.
 *
 * It can tell a top, a bottom, a dress and shoes apart. It cannot name every kind of garment:
 * the category is a best guess from length, sleeves and colour, and the person confirms it.
 */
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
  face: Float32Array;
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
  /** 0 to 255 for every scene pixel. */
  alpha: Uint8ClampedArray;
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

function describeColor(lab: Float32Array, mask: Mask) {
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
function describePattern(lab: Float32Array, mask: Mask, w: number, h: number) {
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

const SINGULAR: Record<string, string> = {
  "T-Shirts": "T-shirt",
  Shirts: "shirt",
  Coats: "coat",
  Jeans: "jeans",
  Trousers: "trousers",
  Shorts: "shorts",
  Skirts: "skirt",
  Dresses: "dress",
  Shoes: "shoes",
  Caps: "cap",
  Bags: "bag",
};
const nameOf = (color: string | null, category: string) => {
  const noun = SINGULAR[category] ?? category.toLowerCase();
  const text = color && color !== "Multi" ? `${color} ${noun}` : noun;
  return text[0]!.toUpperCase() + text.slice(1);
};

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
        if (accessory ? far < reach * 1.8 : cloth0[i] && y > ank.y && far < reach) shoes[i] = 1;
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
      // Colour either side of the line decides whether cloth by the arm is a sleeve or a hip.
      const mean = (above: boolean) => {
        const m = [0, 0, 0];
        let n = 0;
        for (let x = left; x <= right; x++)
          for (let k = 2; k < reach * 3; k++) {
            const y = rowAt(x) + (above ? -k : k);
            const i = y * w + x;
            if (y < 0 || y >= h || !body[i]) continue;
            n++;
            for (let c = 0; c < 3; c++) m[c]! += lab[i * 3 + c]!;
          }
        return m.map((v) => v / (n || 1));
      };
      const upper = mean(true);
      const lower = mean(false);
      const gap = (i: number, m: number[]) =>
        Math.hypot((lab[i * 3]! - m[0]!) * 0.7, lab[i * 3 + 1]! - m[1]!, lab[i * 3 + 2]! - m[2]!);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          if (!body[i]) continue;
          let isTop = y < rowAt(x);
          if (!isTop && y < hip.y + thigh)
            for (const [a, b] of forearms)
              if (
                b.seen > 0.4 &&
                distanceToLine(x, y, a, b) < sleeve &&
                (clear ? gap(i, upper) < gap(i, lower) : x < left || x > right)
              )
                isTop = true;
          (isTop ? top : bottom)[i] = 1;
        }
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
  ) => {
    const extra = slot === "shoes" || slot === "hat" || slot === "bag";
    const mask = mainAreas(raw, w, h, slot === "shoes" ? 0.25 : extra ? 0.9 : 0.06);
    const n = count(mask);
    const least = slot === "shoes" ? 0.012 : slot === "hat" ? 0.05 : slot === "bag" ? 0.08 : 0.06;
    if (n < torso * torso * least) return;
    const color = describeColor(lab, mask);
    const kind = category(color);
    const alpha = new Uint8ClampedArray(size);
    for (let i = 0; i < size; i++) {
      if (!mask[i]) continue;
      const sure = extra ? scene.clothes[i]! + scene.other[i]! : scene.clothes[i]!;
      alpha[i] = Math.min(1, (sure - 0.5) / 0.35 + 0.35) * 255;
    }
    pieces.push({
      slot,
      name: nameOf(color, kind),
      category: kind,
      color,
      pattern: extra ? null : describePattern(lab, mask, w, h),
      partial,
      guessed: guessed && (slot === "top" || slot === "bottom"),
      alpha,
    });
  };

  const lowest = (mask: Mask) => {
    for (let i = size - 1; i >= 0; i--) if (mask[i]) return Math.floor(i / w);
    return 0;
  };
  const arms = [skinAlong(le, lw, 0.1, 0.7), skinAlong(re, rw, 0.1, 0.7)];
  const bareArms = arms.reduce((s, a) => s + a.skin, 0) > arms.reduce((s, a) => s + a.dressed, 0);
  const cutOff = (mask: Mask) => {
    let edge = 0;
    for (let x = 0; x < w; x++) edge += mask[(h - 1) * w + x]!;
    return edge > girth * 0.2;
  };
  if (full) add("full", top, () => "Dresses", cutOff(top));
  else {
    const long = lowest(top) > hip.y + (knee.y - hip.y) * 0.55 && inside(knee, 0.3);
    add(
      "top",
      top,
      () => (bareArms ? "T-Shirts" : long ? "Coats" : "Shirts"),
      !legsShown || cutOff(top),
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
    );
  }
  add("shoes", shoes, () => "Shoes", feet.length < 2);

  // --- Hats and bags: what is left of the accessory pixels. ---
  const extras: Mask = new Uint8Array(size);
  for (let i = 0; i < size; i++)
    if (!shoes[i] && scene.other[i]! > 0.5 && scene.other[i]! > scene.clothes[i]!) extras[i] = 1;
  const nose = marks[0]!;
  const ears = Math.max(torso * 0.16, Math.abs(marks[7]!.x - marks[8]!.x));
  const hat = extras.map((v, i) =>
    v && Math.floor(i / w) < nose.y && Math.abs((i % w) - nose.x) < ears * 1.6 ? 1 : 0,
  );
  add("hat", hat, () => "Caps", false);
  const bag = extras.map((v, i) => {
    const y = Math.floor(i / w);
    return v && y > shoulder.y && Math.abs((i % w) - hip.x) < near * 1.6 ? 1 : 0;
  });
  add("bag", bag, () => "Bags", true);
  return pieces;
}
