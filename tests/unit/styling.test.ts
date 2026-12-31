import test from "node:test";
import assert from "node:assert/strict";
import {
  colorHarmony,
  generateOutfitsLocally,
  outfitKey,
  scoreOutfit,
  seededRandom,
  slotOf,
  type StyleItem,
} from "../../src/lib/styling.ts";

const piece = (
  id: string,
  category: string,
  color: string | null = null,
  extra = {},
): StyleItem => ({
  id,
  name: id,
  category,
  color,
  pattern: null,
  material: null,
  occasions: [],
  seasons: [],
  ...extra,
});
const wardrobe = [
  piece("black-trousers", "Trousers", "Black"),
  piece("jeans", "Jeans", "Blue"),
  piece("white-shirt", "Shirts", "White"),
  piece("red-tee", "T-Shirts", "Red"),
  piece("green-polo", "Polos", "Green"),
  piece("oxfords", "Formal shoes", "Black"),
  piece("trainers", "Sneakers", "White"),
  piece("coat", "Coats", "Grey"),
  piece("watch", "Watches", "Silver"),
  piece("dress", "Dresses", "Navy"),
];
const bySlot = (ids: string[], slot: string) =>
  ids.filter((id) => slotOf(wardrobe.find((i) => i.id === id)!.category) === slot);

test("locked pieces survive every shuffle and only owned pieces appear", () => {
  for (let seed = 0; seed < 60; seed++) {
    const results = generateOutfitsLocally({
      items: wardrobe,
      locked: ["black-trousers"],
      count: 4,
      random: seededRandom(`s${seed}`),
    });
    assert.ok(results.length >= 3);
    for (const { ids } of results) {
      assert.ok(ids.includes("black-trousers"));
      assert.equal(new Set(ids).size, ids.length);
      assert.deepEqual(bySlot(ids, "bottom"), ["black-trousers"]);
      assert.deepEqual(bySlot(ids, "full"), []);
      assert.equal(bySlot(ids, "top").length, 1);
      assert.ok(ids.every((id) => wardrobe.some((i) => i.id === id)));
    }
  }
});
test("a locked dress is not covered by a top or bottom", () => {
  for (const { ids } of generateOutfitsLocally({ items: wardrobe, locked: ["dress"], count: 3 })) {
    assert.ok(ids.includes("dress"));
    assert.equal(bySlot(ids, "top").length + bySlot(ids, "bottom").length, 0);
  }
});
test("exclusions and avoid are honoured", () => {
  const first = generateOutfitsLocally({ items: wardrobe, excludedSlots: ["accessory"], count: 5 });
  assert.ok(first.every((o) => bySlot(o.ids, "accessory").length === 0));
  const avoid = first.map((o) => outfitKey(o.ids));
  const second = generateOutfitsLocally({
    items: wardrobe,
    avoid,
    excludedSlots: ["accessory"],
    count: 5,
  });
  assert.ok(second.every((o) => !avoid.includes(outfitKey(o.ids))));
});
test("occasion steers the choice: formal beats casual for a formal event", () => {
  let formal = 0;
  for (let seed = 0; seed < 40; seed++) {
    const [best] = generateOutfitsLocally({
      items: wardrobe.filter((i) => i.id !== "dress"),
      occasion: "Formal",
      count: 1,
      random: seededRandom(`f${seed}`),
    });
    if (best!.ids.includes("oxfords") && !best!.ids.includes("jeans")) formal++;
  }
  assert.ok(formal >= 34, `formal picks: ${formal}/40`);
});
test("clashing colours score below neutrals", () => {
  assert.ok(colorHarmony("Red", "Green")! < colorHarmony("Red", "Black")!);
  const calm = scoreOutfit([piece("a", "Shirts", "White"), piece("b", "Trousers", "Black")]);
  const loud = scoreOutfit([piece("a", "Shirts", "Red"), piece("b", "Trousers", "Green")]);
  assert.ok(calm.score > loud.score);
});
test("unlabelled colours are never claimed as a match", () => {
  const { reasons } = scoreOutfit([piece("a", "Shirts"), piece("b", "Trousers")]);
  assert.ok(reasons.every((r) => !/palette|accent|sit well/.test(r)));
});
test("gaps are reported, not invented; empty wardrobes are safe", () => {
  const [only] = generateOutfitsLocally({ items: [wardrobe[2]!], count: 1 });
  assert.deepEqual(only!.missing, ["bottom", "shoes"]);
  assert.deepEqual(generateOutfitsLocally({ items: [] }), []);
});
test("handles a 600-piece wardrobe quickly", () => {
  const many = Array.from({ length: 60 }, (_, n) =>
    wardrobe.map((i) => ({ ...i, id: `${i.id}-${n}` })),
  ).flat();
  const start = performance.now();
  assert.equal(generateOutfitsLocally({ items: many, count: 4 }).length, 4);
  assert.ok(performance.now() - start < 1000);
});
