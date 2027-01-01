import assert from "node:assert/strict";
import test from "node:test";
import { describeLaidOut, liftBackdrop } from "../../src/lib/garment-backdrop.ts";

type RGB = [number, number, number];
const [W, H] = [240, 300];

/** A garment shape on a sheet that is bright in one corner, dark in the other, and grainy. */
function photo(shape: (x: number, y: number) => boolean, cloth: RGB, sheet: RGB, slope = 0.3) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const grain = (((x * 7919 + y * 104729) % 11) - 5) * 0.8;
      const light = 1 + slope * (0.5 - (x / W + y / H) / 2);
      const shade = shape(x - 5, y - 5) ? 0.9 : 1;
      const c = shape(x, y) ? cloth : sheet.map((v) => v * light * shade);
      data.set([...c.map((v) => v + grain), 255], (y * W + x) * 4);
    }
  return data;
}
const tee = (x: number, y: number) =>
  (x > 70 && x < 170 && y > 50 && y < 250) || (x > 35 && x < 205 && y > 50 && y < 110);
const legs = (x: number, y: number) =>
  (y > 30 && y < 90 && x > 80 && x < 160) ||
  (y >= 90 && y < 280 && ((x > 80 && x < 115) || (x > 125 && x < 160)));
const wrong = (alpha: Uint8ClampedArray, shape: (x: number, y: number) => boolean) => {
  let n = 0;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) if (alpha[y * W + x]! > 128 !== shape(x, y)) n++;
  return n / (W * H);
};

test("an unevenly lit sheet and the garment's soft shadow are removed completely", () => {
  const lifted = liftBackdrop(photo(tee, [178, 38, 44], [196, 190, 178]), W, H);
  assert.ok(lifted.plain);
  assert.ok(wrong(lifted.alpha, tee) < 0.025, String(wrong(lifted.alpha, tee)));
  for (const [x, y] of [
    [4, 4],
    [235, 4],
    [4, 295],
    [235, 295],
    [20, 200],
  ] as const)
    assert.equal(lifted.alpha[y * W + x], 0);
});

test("a white piece on an off-white sheet keeps its cloth", () => {
  const lifted = liftBackdrop(photo(tee, [252, 252, 250], [226, 222, 212], 0.08), W, H);
  assert.ok(wrong(lifted.alpha, tee) < 0.03, String(wrong(lifted.alpha, tee)));
});

test("a busy room is not taken for a plain backdrop", () => {
  const data = photo(tee, [178, 38, 44], [196, 190, 178]);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const k = (Math.floor(x / 30) * 5 + Math.floor(y / 30) * 3) % 4;
      if (!tee(x, y)) data.set([60 * k, 200 - 50 * k, 90 + 40 * k, 255], (y * W + x) * 4);
    }
  assert.equal(liftBackdrop(data, W, H).plain, false);
});

test("the outline suggests the type", () => {
  const top = liftBackdrop(photo(tee, [178, 38, 44], [196, 190, 178]), W, H);
  assert.equal(describeLaidOut(top, W, H).name, "Red T-shirt");
  const jeans = liftBackdrop(photo(legs, [60, 90, 140], [196, 190, 178]), W, H);
  assert.equal(describeLaidOut(jeans, W, H).category, "Jeans");
});

test("cloth in the backdrop's own colour is refused instead of offered as scraps", () => {
  const same = liftBackdrop(photo(tee, [224, 212, 188], [224, 212, 188], 0.1), W, H);
  assert.equal(same.solid, false);
  const other = liftBackdrop(photo(tee, [178, 38, 44], [224, 212, 188], 0.1), W, H);
  assert.equal(other.solid, true);
  assert.equal(liftBackdrop(photo(legs, [60, 90, 140], [196, 190, 178]), W, H).solid, true);
});

test("a drawstring lying out on the sheet stays with its trousers", () => {
  const ring = (x: number, y: number) => Math.hypot((x - 120) / 1.4, y - 28);
  const tied = (x: number, y: number) => legs(x, y) || (ring(x, y) > 11 && ring(x, y) < 13.5);
  const data = photo(tied, [34, 34, 38], [196, 190, 178]);
  const { alpha } = liftBackdrop(data, W, H);
  const plain = liftBackdrop(photo(legs, [34, 34, 38], [196, 190, 178]), W, H).alpha;
  let cord = 0;
  let kept = 0;
  let extra = 0;
  for (let y = 0; y < 28; y++)
    for (let x = 0; x < W; x++) {
      const on = alpha[y * W + x]! > 128;
      if (ring(x, y) > 11 && ring(x, y) < 13.5) {
        cord++;
        if (on) kept++;
      } else if (on) extra++;
      assert.ok(plain[y * W + x]! < 128, "nothing is added without one");
    }
  assert.ok(kept / cord > 0.6 && extra < cord * 0.5, `${kept} of ${cord}, ${extra} beside it`);
  assert.equal(alpha[28 * W + 120], 0, "the sheet inside the loop is gone");
});
