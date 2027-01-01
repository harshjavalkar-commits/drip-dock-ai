/**
 * Gives a redrawn picture the colours of the person's own cutout. The picture model draws cloth in
 * nearly the right colour, but a brown may turn grey and a green may turn teal.
 * Plain arithmetic on arrays, so it is unit tested.
 */
import { colours, type Pixels, type Point } from "./garment-recipe.ts";
import { toLab } from "./garment-vision.ts";

/** Further apart than this, two colours are different parts and not one that drifted. */
const DRIFT = 34;
const REACH = 15;

const curve = (t: number) => (t > 6 / 29 ? t ** 3 : (t - 4 / 29) * 3 * (6 / 29) ** 2);
function toRgb([l, a, b]: Point): Point {
  const y = (l + 16) / 116;
  const [X, Y, Z] = [curve(y + a / 500) * 0.95047, curve(y), curve(y - b / 200) * 1.08883];
  return [
    3.2406 * X - 1.5372 * Y - 0.4986 * Z,
    -0.9689 * X + 1.8758 * Y + 0.0415 * Z,
    0.0557 * X - 0.204 * Y + 1.057 * Z,
  ].map(
    (v) =>
      255 * (v <= 0.0031308 ? 12.92 * Math.max(0, v) : 1.055 * Math.min(1, v) ** (1 / 2.4) - 0.055),
  ) as Point;
}

/** The main colours of a cutout, from a few thousand of its pixels. */
function mainColours({ data, width, height }: Pixels) {
  const solid: number[] = [];
  for (let i = 0; i < width * height; i++) if (data[i * 4 + 3]! >= 200) solid.push(i);
  if (solid.length < 200) return [];
  const step = Math.max(1, Math.floor(solid.length / 6000));
  const some = solid.filter((_, k) => k % step === 0);
  const rgb = new Uint8ClampedArray(some.length * 4);
  const lab = new Float32Array(some.length * 3);
  some.forEach((i, k) => {
    rgb.set(data.subarray(i * 4, i * 4 + 4), k * 4);
    lab.set(toLab(rgb[k * 4]!, rgb[k * 4 + 1]!, rgb[k * 4 + 2]!), k * 3);
  });
  return colours(lab, rgb, [...some.keys()]).map((g) => ({
    share: g.share,
    // Between the cloth in even light and its average: folds darken a photo, but not by nothing.
    at: toLab(...(g.rgb.map(Math.round) as Point)).map((v, k) => (v + g.at[k]!) / 2) as Point,
  }));
}

/**
 * Changes `picture` itself. Each main colour moves to the one it was drawn from in `own`; small
 * parts, such as a logo, keep the colour they were drawn in.
 */
export function matchColours(picture: Pixels, own: Pixels) {
  const real = mainColours(own).filter((g) => g.share > 0.05);
  const moves = mainColours(picture).map(({ at, share }) => {
    const far = (p: Point) => Math.hypot((p[0] - at[0]) * 0.6, p[1] - at[1], p[2] - at[2]);
    // A large colour wins over a slightly nearer small one. Deep creases are a small, dark colour
    // of their own, and matching those made brown trousers come out half as bright.
    const to = real
      .filter((g) => far(g.at) <= DRIFT)
      .sort((p, q) => far(p.at) / Math.sqrt(p.share) - far(q.at) / Math.sqrt(q.share))[0];
    return { at, by: (share > 0.1 && to ? to.at.map((v, k) => v - at[k]!) : [0, 0, 0]) as Point };
  });
  if (moves.every(({ by }) => by.every((v) => !v))) return;

  // Worked out once for each of 64 steps of red, green and blue, because a picture has a million
  // pixels and a phone is slow.
  const known = new Uint8Array(64 ** 3);
  const change = new Int16Array(64 ** 3 * 3);
  const work = (key: number) => {
    const color = [key >> 12, (key >> 6) & 63, key & 63].map((v) => v * 4 + 2) as Point;
    const [l, a, b] = toLab(...color);
    let sum = 0;
    let most = 0;
    const by: Point = [0, 0, 0];
    for (const move of moves) {
      // Lightness counts for less: a fold is still the same cloth.
      const d = ((l - move.at[0]) * 0.3) ** 2 + (a - move.at[1]) ** 2 + (b - move.at[2]) ** 2;
      const near = Math.exp(-d / (REACH * REACH));
      most = Math.max(most, near);
      // Cubed, so that the nearest colour decides.
      const weight = near ** 3;
      sum += weight;
      for (let k = 0; k < 3; k++) by[k]! += weight * move.by[k]!;
    }
    const scale = sum ? most / sum : 0;
    const to = toRgb([l + by[0] * scale, a + by[1] * scale, b + by[2] * scale]);
    for (let k = 0; k < 3; k++) change[key * 3 + k] = Math.round(to[k]! - color[k]!);
    known[key] = 1;
  };
  const { data } = picture;
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue;
    const key = ((data[i]! >> 2) << 12) | ((data[i + 1]! >> 2) << 6) | (data[i + 2]! >> 2);
    if (!known[key]) work(key);
    for (let k = 0; k < 3; k++) data[i + k]! += change[key * 3 + k]!;
  }
}
