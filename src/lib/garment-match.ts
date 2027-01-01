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

function read({ data, width, height }: Pixels) {
  const lab = new Float32Array(width * height * 3);
  const solid: number[] = [];
  for (let i = 0; i < width * height; i++) {
    if (data[i * 4 + 3]! < 200) continue;
    solid.push(i);
    lab.set(toLab(data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 2]!), i * 3);
  }
  const groups = solid.length < 200 ? [] : colours(lab, data, solid);
  // Between the cloth in even light and its average: folds darken a photo, but not by nothing.
  return {
    lab,
    solid,
    groups: groups.map((g) => ({
      share: g.share,
      at: toLab(...(g.rgb.map(Math.round) as Point)).map((v, k) => (v + g.at[k]!) / 2) as Point,
    })),
  };
}

/** Changes `picture` itself. Each main colour moves to the nearest one in `own`; the rest stays. */
export function matchColours(picture: Pixels, own: Pixels) {
  const now = read(picture);
  const real = read(own).groups.filter((g) => g.share > 0.05);
  // A small part, such as a logo, keeps the colour it was drawn in, and holds its place here.
  const moves = now.groups.map(({ at, share }) => {
    const far = (p: Point) => Math.hypot((p[0] - at[0]) * 0.6, p[1] - at[1], p[2] - at[2]);
    const to = [...real].sort((p, q) => far(p.at) - far(q.at))[0];
    const moved = share > 0.1 && to && far(to.at) <= DRIFT;
    return { at, by: (moved ? to.at.map((v, k) => v - at[k]!) : [0, 0, 0]) as Point };
  });
  if (!moves.length) return;
  const { data } = picture;
  for (const i of now.solid) {
    const [l, a, b] = [now.lab[i * 3]!, now.lab[i * 3 + 1]!, now.lab[i * 3 + 2]!];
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
    data.set(toRgb([l + by[0] * scale, a + by[1] * scale, b + by[2] * scale]), i * 4);
  }
}
