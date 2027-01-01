import assert from "node:assert/strict";
import test from "node:test";
import { readRecipe, type Pixels } from "../../src/lib/garment-recipe.ts";

type RGB = [number, number, number];
const NAVY: RGB = [36, 42, 80];
const WHITE: RGB = [240, 238, 232];
const RED: RGB = [180, 40, 46];

/** A 200 by 260 garment with a border of nothing around it. */
function garment(paint: (x: number, y: number) => RGB): Pixels {
  const [width, height] = [240, 300];
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 20; y < 280; y++)
    for (let x = 20; x < 220; x++) data.set([...paint(x, y), 255], (y * width + x) * 4);
  return { data, width, height };
}
const shade = (c: RGB, by: number) => c.map((v) => v * by) as RGB;
const at = (p: Pixels, x: number, y: number) => {
  const i = (Math.floor(y * p.height) * p.width + Math.floor(x * p.width)) * 4;
  return [...p.data.subarray(i, i + 3)] as RGB;
};
const near = (a: RGB, b: RGB) => Math.hypot(...a.map((v, k) => v - b[k]!)) < 30;
const flat = (p: Pixels) => {
  for (let i = 4; i < p.data.length; i++) if (p.data[i] !== p.data[i % 4]) return false;
  return true;
};

test("folds and shade on plain cloth disappear", () => {
  const recipe = readRecipe(
    garment((x) => shade([150, 110, 85], x % 40 < 12 ? 0.6 : 1)),
    "outer",
    0.6,
  )!;
  assert.equal(recipe.kind, "plain");
  assert.ok(near(recipe.color, [150, 110, 85]), recipe.color.join());
  assert.ok(flat(recipe.front) && flat(recipe.back));
});

test("a chest print is kept on the front, in place, and never put on the back", () => {
  const recipe = readRecipe(
    garment((x, y) => (x > 90 && x < 150 && y > 90 && y < 120 ? WHITE : NAVY)),
    "top",
    0.6,
  )!;
  assert.equal(recipe.kind, "print");
  assert.ok(near(at(recipe.front, 0.5, 85 / 260), WHITE));
  assert.ok(near(at(recipe.front, 0.5, 0.7), NAVY));
  assert.ok(Math.abs(recipe.print! - 71 / 260) < 0.03, String(recipe.print));
  assert.ok(flat(recipe.back) && near(at(recipe.back, 0.5, 0.4), NAVY));
});

test("something that reaches the edge, such as a strap or a hand, is not a print", () => {
  const recipe = readRecipe(
    garment((x, y) => (y > 100 && y < 125 && x < 90 ? [200, 150, 120] : NAVY)),
    "top",
    0.6,
  )!;
  assert.equal(recipe.kind, "plain");
});

test("stripes keep their direction, width and colours on both sides", () => {
  const recipe = readRecipe(
    garment((x, y) => (y % 20 < 7 ? RED : WHITE)),
    "top",
    0.6,
  )!;
  assert.equal(recipe.kind, "stripes");
  let changes = 0;
  for (let y = 1; y < recipe.front.height; y++) {
    const red = (v: number) => near(at(recipe.front, 0.5, v / recipe.front.height), RED);
    if (red(y) && !red(y - 1)) changes++;
  }
  assert.ok(Math.abs(changes - 13) <= 1, `${changes} stripes`);
  assert.deepEqual(at(recipe.front, 0.1, 0.5), at(recipe.front, 0.9, 0.5));
  assert.deepEqual(recipe.back.data, recipe.front.data);
});

test("a pattern in both directions covers the front and the back", () => {
  const recipe = readRecipe(
    garment((x, y) => (x % 24 < 12 === y % 24 < 12 ? RED : WHITE)),
    "full",
    0.6,
  )!;
  assert.equal(recipe.kind, "pattern");
  assert.ok(!flat(recipe.back));
});

test("a photo that still has its background is refused", () => {
  const data = new Uint8ClampedArray(100 * 100 * 4).fill(255);
  assert.equal(readRecipe({ data, width: 100, height: 100 }, "top", 0.6), null);
});
