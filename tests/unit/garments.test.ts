import test from "node:test";
import assert from "node:assert/strict";
import {
  findPieces,
  nameColor,
  toLab,
  type Mark,
  type Scene,
} from "../../src/lib/garment-vision.ts";
import { looksAlike, visibleRect } from "../../src/lib/garment-pieces.ts";
import { correct, nameOf, typeChoices } from "../../src/lib/garment-types.ts";
import { CATEGORIES, COLORS } from "../../src/lib/wardrobe.ts";

type RGB = [number, number, number];
const SKIN: RGB = [190, 140, 110];

/** A flat drawing of a standing person: 200 by 400, shoulders at 80, hips at 180, ankles at 350. */
function person(paint: (x: number, y: number) => "skin" | RGB | null): Scene {
  const width = 200;
  const height = 400;
  const n = width * height;
  const scene = {
    width,
    height,
    crop: { x: 0, y: 0, width, height },
    rgba: new Uint8ClampedArray(n * 4).fill(255),
    clothes: new Float32Array(n),
    skin: new Float32Array(n),
    other: new Float32Array(n),
    hair: new Float32Array(n),
  };
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const what = paint(x, y);
      if (!what) continue;
      const i = y * width + x;
      scene.rgba.set(what === "skin" ? SKIN : what, i * 4);
      (what === "skin" ? scene.skin : scene.clothes)[i] = 1;
    }
  const at = (x: number, y: number): Mark => ({ x, y, seen: 1 });
  const marks = Array.from({ length: 33 }, () => at(100, 40));
  Object.assign(marks, {
    7: at(112, 40),
    8: at(88, 40),
    11: at(130, 80),
    12: at(70, 80),
    13: at(145, 130),
    14: at(55, 130),
    15: at(150, 180),
    16: at(50, 180),
    23: at(118, 180),
    24: at(82, 180),
    25: at(120, 265),
    26: at(80, 265),
    27: at(120, 350),
    28: at(80, 350),
    29: at(120, 358),
    30: at(80, 358),
    31: at(124, 372),
    32: at(76, 372),
  });
  return { ...scene, marks };
}
const torso = (x: number, y: number) => y >= 75 && y < 185 && x > 65 && x < 135;
const arm = (x: number, y: number) =>
  y >= 80 && y < 185 && ((x > 40 && x <= 65) || (x >= 135 && x < 160));
const legs = (x: number, y: number) =>
  y >= 185 && y < 350 && ((x > 66 && x < 96) || (x > 104 && x < 134));
const hips = (x: number, y: number) => y >= 185 && y < 215 && x > 66 && x < 134;
const NAVY: RGB = [30, 40, 80];
const WHITE: RGB = [240, 240, 240];
const summary = (scene: Scene) => findPieces(scene).map((p) => p.name);

test("a white T-shirt and blue jeans come out as two pieces, split where the colour changes", () => {
  const blue: RGB = [60, 90, 150];
  const pieces = findPieces(
    person((x, y) =>
      torso(x, y) ? WHITE : arm(x, y) ? "skin" : legs(x, y) || hips(x, y) ? blue : null,
    ),
  );
  assert.deepEqual(
    pieces.map((p) => [p.name, p.category, p.color, p.pattern]),
    [
      ["White T-shirt", "T-Shirts", "White", "Solid"],
      ["Blue jeans", "Jeans", "Blue", "Solid"],
    ],
  );
  assert.ok(pieces.every((p) => !p.guessed && !p.partial && p.clear));
  const [top, bottom] = pieces;
  for (const [y, expected] of [
    [182, 0],
    [188, 1],
  ] as const) {
    assert.equal(top!.alpha[y * 200 + 100]! > 127, expected === 0);
    assert.equal(bottom!.alpha[y * 200 + 100]! > 127, expected === 1);
  }
});

test("sleeves beside the hips stay with the shirt", () => {
  const [shirt, trousers] = findPieces(
    person((x, y) =>
      torso(x, y) ||
      (y < 210 && (arm(x, y) || (y >= 185 && ((x > 40 && x < 62) || (x > 138 && x < 160)))))
        ? WHITE
        : legs(x, y) || hips(x, y)
          ? [20, 20, 20]
          : null,
    ),
  );
  assert.equal(shirt!.category, "Shirts");
  assert.equal(trousers!.name, "Black trousers");
});

test("a top mostly hidden behind something is set aside as unclear", () => {
  const hidden = findPieces(
    person((x, y) =>
      torso(x, y) && (x < 85 || y < 100) ? WHITE : legs(x, y) || hips(x, y) ? NAVY : null,
    ),
  );
  assert.equal(hidden.find((p) => p.slot === "top")!.clear, false);
  assert.equal(hidden.find((p) => p.slot === "bottom")!.clear, true);
});

test("bare legs below short cloth make shorts", () => {
  assert.deepEqual(
    summary(
      person((x, y) =>
        torso(x, y)
          ? NAVY
          : arm(x, y)
            ? "skin"
            : (legs(x, y) && y < 245) || hips(x, y)
              ? [200, 180, 140]
              : legs(x, y)
                ? "skin"
                : null,
      ),
    ),
    ["Navy T-shirt", "Beige shorts"],
  );
});

test("one cloth from shoulder to knee is a dress, one cloth with two legs is split and marked as a guess", () => {
  const red: RGB = [190, 30, 40];
  assert.deepEqual(
    summary(
      person((x, y) =>
        torso(x, y) || (y >= 185 && y < 270 && x > 60 && x < 140)
          ? red
          : arm(x, y) || legs(x, y)
            ? "skin"
            : null,
      ),
    ),
    ["Red dress"],
  );
  const suit = findPieces(
    person((x, y) => (torso(x, y) || hips(x, y) || legs(x, y) || arm(x, y) ? NAVY : null)),
  );
  assert.deepEqual(
    suit.map((p) => p.guessed),
    [true, true],
  );
});

test("someone else's clothes at the edge are left out, and no clothes means no pieces", () => {
  const pieces = findPieces(
    person((x, y) => (torso(x, y) || arm(x, y) ? NAVY : x < 12 ? WHITE : null)),
  );
  assert.ok(pieces.every((p) => !p.alpha[200 * 200 + 5]));
  assert.deepEqual(summary(person(() => null)), []);
});

test("everything suggested exists in the app's own lists", () => {
  for (let r = 0; r < 256; r += 15)
    for (let g = 0; g < 256; g += 15)
      for (let b = 0; b < 256; b += 15)
        assert.ok((COLORS as readonly string[]).includes(nameColor(...toLab(r, g, b))));
  assert.ok(
    [
      "T-Shirts",
      "Shirts",
      "Coats",
      "Dresses",
      "Skirts",
      "Shorts",
      "Jeans",
      "Trousers",
      "Shoes",
      "Caps",
      "Bags",
    ].every((c) => (CATEGORIES as readonly string[]).includes(c)),
  );
});

test("everyday cloth colours get the everyday name", () => {
  const cases: [string, RGB][] = [
    ["Black", [22, 22, 24]],
    ["White", [242, 242, 240]],
    ["Grey", [128, 128, 130]],
    ["Navy", [28, 36, 72]],
    ["Blue", [70, 110, 180]],
    ["Red", [190, 30, 40]],
    ["Green", [40, 120, 60]],
    ["Olive", [95, 95, 50]],
    ["Beige", [205, 185, 150]],
    ["Brown", [110, 70, 45]],
    ["Pink", [235, 160, 180]],
    ["Yellow", [235, 200, 50]],
    ["Orange", [230, 120, 40]],
    ["Burgundy", [90, 20, 35]],
    ["Purple", [110, 60, 150]],
  ];
  for (const [name, rgb] of cases) assert.equal(nameColor(...toLab(...rgb)), name, `${rgb}`);
});

test("lookalikes need the same category and a known, equal colour", () => {
  const a = { category: "Shirts", color: "Navy", pattern: "Solid" };
  assert.ok(looksAlike(a, { ...a, pattern: null }));
  assert.ok(!looksAlike(a, { ...a, pattern: "Striped" }));
  assert.ok(!looksAlike({ ...a, color: null }, { ...a, color: null }));
});

test("the visible rectangle ignores empty space", () => {
  const alpha = new Uint8ClampedArray(20);
  assert.equal(visibleRect(alpha, 5, 4), null);
  alpha[7] = 255;
  alpha[13] = 255;
  assert.deepEqual(visibleRect(alpha, 5, 4), { x: 2, y: 1, width: 2, height: 2 });
});

test("the type pictures always include the current type", () => {
  for (const suggested of CATEGORIES)
    for (const current of CATEGORIES) {
      const choices = typeChoices(suggested, current);
      assert.ok(choices.includes(current) && choices.length <= 5, `${suggested} ${current}`);
      assert.equal(new Set(choices).size, choices.length);
      assert.ok(choices.every((c) => (CATEGORIES as readonly string[]).includes(c)));
    }
});

test("correcting the type renames a piece only while the name is automatic", () => {
  const piece = { name: "Brown shirt", category: "Shirts", color: "Brown" };
  assert.equal(nameOf(piece.color, piece.category), piece.name);
  assert.deepEqual(correct(piece, { category: "Jackets" }), {
    category: "Jackets",
    name: "Brown jacket",
  });
  assert.deepEqual(correct({ ...piece, name: "Dad's blazer" }, { category: "Jackets" }), {
    category: "Jackets",
  });
  assert.equal(nameOf("Multi", "Dresses"), "Dress");
});

test("hair over a printed top is filled with its cloth, hair beside the neck is not", () => {
  const print = (x: number, y: number) => y > 125 && y < 150 && x > 80 && x < 120 && x % 8 < 3;
  const scene = person((x, y) =>
    torso(x, y)
      ? print(x, y)
        ? WHITE
        : NAVY
      : arm(x, y)
        ? "skin"
        : legs(x, y) || hips(x, y)
          ? [200, 180, 140]
          : null,
  );
  const comb = (x0: number, x1: number, y0: number, y1: number) => {
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const i = y * 200 + x;
        scene.hair[i] = 1;
        scene.clothes[i] = 0;
        scene.rgba.set([120, 60, 30], i * 4);
      }
  };
  comb(108, 118, 74, 120);
  comb(140, 150, 60, 78);
  const top = findPieces(scene).find((p) => p.slot === "top")!;
  const inside = 100 * 200 + 113;
  assert.ok(top.alpha[inside]! > 200 && top.patch![inside * 4 + 3]! > 200);
  const [r, g, b] = top.patch!.subarray(inside * 4, inside * 4 + 3) as unknown as RGB;
  assert.ok(Math.hypot(r - NAVY[0], g - NAVY[1], b - NAVY[2]) < 12, `${r} ${g} ${b}`);
  assert.equal(top.alpha[70 * 200 + 145], 0);
});

test("a white tie from the top is taken off dark trousers, a contrasting cuff is not", () => {
  const scene = person((x, y) =>
    torso(x, y) || (y >= 185 && y < 205 && x >= 134 && x < 142)
      ? WHITE
      : arm(x, y)
        ? "skin"
        : legs(x, y) && y > 335
          ? [150, 40, 40]
          : legs(x, y) || hips(x, y)
            ? [20, 20, 20]
            : null,
  );
  const trousers = findPieces(scene).find((p) => p.slot === "bottom")!;
  assert.ok(trousers.alpha[198 * 200 + 139]! < 60, "tie");
  assert.ok(trousers.alpha[342 * 200 + 80]! > 200, "red cuff");
});
