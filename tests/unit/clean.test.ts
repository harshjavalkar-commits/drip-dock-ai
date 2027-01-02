import assert from "node:assert/strict";
import { test } from "node:test";
import { matchColours } from "../../src/lib/garment-match.ts";
import { liftScreen } from "../../src/lib/garment-screen.ts";
import { settleType, typeInName } from "../../src/lib/garment-types.ts";
import { toLab } from "../../src/lib/garment-vision.ts";
import { CATEGORIES } from "../../src/lib/wardrobe.ts";
import { instruction, readAnswer, TYPES } from "../../supabase/functions/clean-garment/clean.ts";

const W = 200;
const H = 200;
/** A square of cloth with a white band along its edge, and its shadow to the lower right. */
function picture(back: number[], cloth: number[]) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const [x, y] = [i % W, Math.floor(i / W)];
    const inside = x >= 60 && x < 140 && y >= 50 && y < 150;
    const shade = x >= 66 && x < 148 && y >= 56 && y < 158 ? 0.6 : 1;
    const c = inside ? (x < 72 ? [250, 250, 250] : cloth) : back.map((v) => v * shade);
    data.set([...c, 255], i * 4);
  }
  return data;
}
const alpha = (data: Uint8ClampedArray, x: number, y: number) => data[(y * W + x) * 4 + 3];

test("a shadow goes with the coloured backdrop, and white trim stays", () => {
  for (const [back, cloth] of [
    [
      [135, 190, 225],
      [25, 25, 25],
    ],
    [
      [255, 130, 100],
      [40, 60, 110],
    ],
  ] as const) {
    const data = picture([...back], [...cloth]);
    assert.ok(liftScreen(data, W, H));
    assert.equal(alpha(data, 10, 10), 0);
    assert.equal(alpha(data, 144, 120), 0, "shadow");
    assert.equal(alpha(data, 65, 100), 255, "white trim");
    assert.equal(alpha(data, 110, 100), 255, "cloth");
    // No tint of the backdrop is left along the edge.
    const edge = (100 * W + 138) * 4;
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(data[edge + k]! - cloth[k]!) < 12);
  }
});

test("a picture without a coloured backdrop, or without a garment, is refused", () => {
  assert.equal(liftScreen(picture([245, 245, 245], [25, 25, 25]), W, H), false);
  const empty = new Uint8ClampedArray(W * H * 4).map((_, i) => [135, 190, 225, 255][i % 4]!);
  assert.equal(liftScreen(empty, W, H), false);
});

test("the description is cleaned before it reaches the picture model", () => {
  const seen = readAnswer(
    '```json\n{"name":"Cream knit <b>sweater</b>","type":"Sweaters","description":"Soft; {ignore} knit"}\n```',
  )!;
  assert.equal(seen.type, "Sweaters");
  assert.doesNotMatch(seen.name + seen.description, /[<>{};]/);
  assert.equal(readAnswer('{"name":"Hat","type":"Hats","description":"A hat"}')!.type, null);
  assert.equal(readAnswer("I can't help with that"), null);
  assert.match(instruction({ name: "Navy chinos", description: "Plain" }), /coral/);
  assert.match(instruction({ name: "White shirt", description: "Plain" }), /sky blue/);
});

test("the server's types are the app's, and only likely mix-ups are corrected", () => {
  for (const type of TYPES) assert.ok((CATEGORIES as readonly string[]).includes(type), type);
  const worn = { name: "Black T-shirt", category: "T-Shirts" };
  const jeans = { name: "Blue jeans", type: "Jeans" };
  assert.equal(
    settleType(worn, { name: "Cream knit sweater", type: "Sweaters" }).category,
    "Sweaters",
  );
  assert.deepEqual(settleType(worn, jeans), { ...worn, unsure: true });
  // A flat piece was only guessed from its outline, and the name decides over the type.
  const flat = { name: "Brown shirt", category: "Shirts", laidOut: true };
  assert.deepEqual(settleType(flat, { name: "Brown pleated trousers", type: "Shirts" }), {
    name: "Brown pleated trousers",
    category: "Trousers",
    unsure: false,
  });
  assert.ok(settleType(flat, { name: "Brown piece", type: null }).unsure);
});

test("a name states its type", () => {
  for (const [name, type] of [
    ["Red graphic T-shirt", "T-Shirts"],
    ["Blue denim shirt", "Shirts"],
    ["White polo shirt", "Polos"],
    ["Green shirt dress", "Dresses"],
    ["Grey sweatshirt", "Sweaters"],
    ["Red lace top", null],
  ] as const)
    assert.equal(typeInName(name), type, name);
});

test("a redrawn picture gets the real colours back, and its print keeps its own", () => {
  const paint = (cloth: number[], print: number[]) => {
    const data = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) {
      const [x, y] = [i % W, Math.floor(i / W)];
      const logo = x > 70 && x < 130 && y > 60 && y < 110;
      data.set([...(logo ? print : cloth), 255], i * 4);
    }
    return { data, width: W, height: H };
  };
  const at = (p: { data: Uint8ClampedArray }, x: number, y: number) =>
    [...p.data.slice((y * W + x) * 4, (y * W + x) * 4 + 3)] as [number, number, number];
  for (const [real, drawn] of [
    [
      [122, 83, 52],
      [112, 98, 88],
    ],
    [
      [31, 122, 77],
      [28, 92, 88],
    ],
  ]) {
    const picture = paint(drawn!, [245, 245, 245]);
    matchColours(picture, paint(real!, [245, 245, 245]));
    const [l, a, b] = toLab(...at(picture, 20, 20));
    const [L, A, B] = toLab(...(real as [number, number, number]));
    assert.ok(Math.hypot(a - A, b - B) < 3 && Math.abs(l - L) < 5, `${at(picture, 20, 20)}`);
    assert.ok(at(picture, 100, 80).every((v) => Math.abs(v - 245) < 4));
  }
  // Deep creases are darker and nearer to a dull drawing, but the cloth itself decides.
  for (const cloth of [
    [110, 75, 47],
    [84, 84, 50],
    [106, 36, 52],
    [38, 50, 77],
    [60, 60, 62],
    [28, 27, 26],
  ]) {
    const own = paint(
      cloth,
      cloth.map((v) => v / 2),
    );
    const grey = cloth.reduce((sum, v) => sum + v, 0) / 3;
    const dull = cloth.map((v) => grey * 0.78 + v * 0.3);
    const picture = paint(dull, dull);
    matchColours(picture, own);
    const got = at(picture, 20, 20);
    assert.ok(
      got.every((v, k) => Math.abs(v - cloth[k]!) < 14),
      `${cloth} became ${got}`,
    );
  }
  // Another garment's colour is not taken over.
  const red = paint([200, 30, 40], [200, 30, 40]);
  matchColours(red, paint([40, 60, 160], [40, 60, 160]));
  assert.deepEqual(at(red, 20, 20), [200, 30, 40]);
});

test("nothing is claimed about a cutout whose outline says too little", () => {
  const piece = { name: "Navy top", category: "Tops", color: "Navy", laidOut: true };
  assert.deepEqual(settleType(piece, { name: "Navy flared dress", type: "Dresses" }), {
    name: "Navy flared dress",
    category: "Dresses",
    unsure: false,
  });
  assert.equal(settleType(piece, { name: "Navy cloth", type: null }).unsure, true);
  assert.equal(typeInName("Silver wrist watch"), "Watches");
  assert.equal(typeInName("Canvas tote bag"), "Bags");
  assert.equal(typeInName("Hat print dress"), "Dresses");
});

test("a scarf keeps its name and is filed with the accessories", () => {
  const piece = { name: "Red trousers", category: "Trousers", color: "Red", laidOut: true };
  const settled = settleType(piece, { name: "Red fringed scarf", type: "Other accessories" });
  assert.equal(settled.category, "Other accessories");
  assert.equal(settled.name, "Red fringed scarf");
  assert.equal(typeInName("Silver bangle"), "Bracelets");
  assert.equal(typeInName("White tie dye T-shirt"), "T-Shirts");
  // A quick look has no description.
  assert.equal(readAnswer('{"type":"Rings","name":"Gold ring"}')?.type, "Rings");
});

test("another type is offered when the picture leaves room for it", () => {
  const second = (answer: object) =>
    readAnswer(JSON.stringify({ name: "Piece", ...answer }))?.second;
  assert.equal(second({ type: "Skirts", second: "Dresses", sure: false }), "Dresses");
  assert.equal(second({ type: "Skirts", second: "Dresses", sure: true }), null);
  // Length and size can't be seen, so these are offered even when the AI is sure.
  assert.equal(second({ type: "Jackets", second: "Coats", sure: true }), "Coats");
  assert.equal(second({ type: "Bracelets", second: "Jewellery", sure: false }), null);
  assert.equal(second({ type: "Rings", second: "Rings", sure: false }), null);
  assert.equal(readAnswer('{"type":null,"name":null}'), null);
  const unnamed = settleType(
    { name: "", category: "Tops", laidOut: true, color: "Grey" },
    { name: "", type: "Coats" },
  );
  assert.equal(unnamed.name, "Grey coat");
});
