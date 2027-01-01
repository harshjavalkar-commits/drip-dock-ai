/**
 * Cuts a garment off the coloured backdrop that clean pictures are drawn on. A shadow keeps the
 * hue of the backdrop and only gets darker, so it can be told from cloth, white or black.
 * Plain arithmetic on arrays, so it is unit tested.
 */
import { blur, mainAreas, toLab } from "./garment-vision.ts";

/** Clears the backdrop in `rgba` itself. False when there is no such backdrop, or no garment. */
export function liftScreen(rgba: Uint8ClampedArray, w: number, h: number): boolean {
  const size = w * h;
  const lab = new Float32Array(size * 3);
  for (let i = 0; i < size; i++)
    lab.set(toLab(rgba[i * 4]!, rgba[i * 4 + 1]!, rgba[i * 4 + 2]!), i * 3);
  const border: number[] = [];
  const rim = Math.max(2, Math.round(Math.min(w, h) * 0.02));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (x < rim || y < rim || x >= w - rim || y >= h - rim) border.push(y * w + x);
  const [l, a, b] = [0, 1, 2].map((k) => {
    const values = border.map((i) => lab[i * 3 + k]!).sort((p, q) => p - q);
    return values[values.length >> 1]!;
  }) as [number, number, number];
  const strong = Math.hypot(a, b);
  if (strong < 14) return false;

  /** How much of the backdrop's colour a pixel holds, and how far it strays to another hue. */
  const along = (i: number) => (lab[i * 3 + 1]! * a + lab[i * 3 + 2]! * b) / strong;
  const astray = (i: number) => Math.abs(lab[i * 3 + 1]! * b - lab[i * 3 + 2]! * a) / strong;
  const isBack = (i: number) => {
    const held = along(i);
    // Deep shadows lose colour along with light.
    const least = strong * (0.3 + 0.25 * Math.min(1, Math.max(0, lab[i * 3]! / l)));
    return held > least && astray(i) < held * 0.35 + 2 && lab[i * 3]! < l + 9;
  };
  const plain = border.filter(isBack).length / border.length;
  if (plain < 0.85) return false;

  const back = new Uint8Array(size);
  const stack = border.filter(isBack);
  while (stack.length) {
    const i = stack.pop()!;
    if (back[i]) continue;
    back[i] = 1;
    const x = i % w;
    if (x > 0 && !back[i - 1] && isBack(i - 1)) stack.push(i - 1);
    if (x < w - 1 && !back[i + 1] && isBack(i + 1)) stack.push(i + 1);
    if (i >= w && !back[i - w] && isBack(i - w)) stack.push(i - w);
    if (i < size - w && !back[i + w] && isBack(i + w)) stack.push(i + w);
  }
  // Holes the backdrop shows through, as in lace: only its very own colour counts there.
  for (let i = 0; i < size; i++)
    if (
      !back[i] &&
      Math.hypot((lab[i * 3]! - l) * 0.5, lab[i * 3 + 1]! - a, lab[i * 3 + 2]! - b) < 9
    )
      back[i] = 1;

  const mask = mainAreas(
    back.map((v) => 1 - v),
    w,
    h,
    0.1,
  );
  const near = blur(Float32Array.from(mask), w, h, 2);
  const inner = (i: number) => near[i]! > 0.97;
  const source = rgba.slice();
  let kept = 0;
  for (let i = 0; i < size; i++) {
    const alpha = mask[i] ? Math.max(0, Math.min(1, (near[i]! - 0.6) / 0.25)) : 0;
    rgba[i * 4 + 3] = alpha * 255;
    kept += mask[i]!;
    if (!alpha || inner(i)) continue;
    // The rim is mixed with the backdrop, so its colour is taken from the cloth just inside it.
    const x = i % w;
    const sum = [0, 0, 0];
    let n = 0;
    for (let v = Math.max(0, i - x - 5 * w); v <= i - x + 5 * w && v < size; v += w)
      for (let u = Math.max(0, x - 5); u <= x + 5 && u < w; u++) {
        if (!inner(v + u)) continue;
        // Nearer cloth counts for more, which keeps seams and prints in place.
        const weight = 1 / (1 + (u - x) ** 2 + ((v + x - i) / w) ** 2);
        n += weight;
        for (let k = 0; k < 3; k++) sum[k]! += weight * source[(v + u) * 4 + k]!;
      }
    if (n) for (let k = 0; k < 3; k++) rgba[i * 4 + k] = sum[k]! / n;
  }
  return kept > size * 0.03 && kept < size * 0.9;
}
