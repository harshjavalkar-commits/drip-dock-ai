import test from "node:test";
import assert from "node:assert/strict";
import { lookFor, madeFor, modelFor } from "../../src/lib/made-for.ts";
import { DEFAULT_LOOK } from "../../src/lib/figure-look.ts";
import { generateOutfitsLocally, type StyleItem } from "../../src/lib/styling.ts";

const piece = (name: string, category: string) => ({
  id: name,
  name,
  category,
  color: "White",
  pattern: null,
  material: null,
  occasions: [],
  seasons: [],
});

test("only clear names and types decide", () => {
  assert.equal(madeFor(piece("Women's Oxford shirt", "Shirts")), "women");
  assert.equal(madeFor(piece("Mens chinos", "Trousers")), "men");
  assert.equal(madeFor(piece("Linen sherwani", "Ethnic wear")), "men");
  assert.equal(madeFor(piece("Silk saree", "Ethnic wear")), "women");
  assert.equal(madeFor(piece("Red dress", "Dresses")), "women");
  for (const name of ["Blue jeans", "Boyfriend jeans", "Kurta", "Garment bag", "Menthol tee"])
    assert.equal(madeFor(piece(name, "Jeans")), null, name);
});
test("the clothes choose the model; plain ones leave the person's own", () => {
  const plain = [piece("White tee", "T-Shirts"), piece("Blue jeans", "Jeans")];
  assert.equal(modelFor(plain), null);
  assert.equal(modelFor([piece("White tee", "T-Shirts"), piece("Skirt", "Skirts")]), "female");
  assert.equal(modelFor([...plain, piece("Ladies bag", "Bags")]), null);
  const skirt = [piece("Skirt", "Skirts")];
  const woman = lookFor(DEFAULT_LOOK, skirt);
  assert.deepEqual([woman.body, woman.hair], ["female", "long"]);
  assert.equal(lookFor({ ...DEFAULT_LOOK, hair: "bun" }, skirt).hair, "bun");
  assert.equal(lookFor({ ...DEFAULT_LOOK, match: false }, skirt).body, "male");
  assert.equal(lookFor(DEFAULT_LOOK, skirt, "male").body, "male");
  const me = { ...DEFAULT_LOOK, face: {}, beard: "full" } as typeof DEFAULT_LOOK;
  const other = lookFor(me, skirt);
  assert.ok(!other.face && (other.beard ?? "none") === "none", "one's own face stays one's own");
  assert.equal(lookFor({ ...me, match: false }, skirt).body, "male");
  assert.ok("face" in lookFor({ ...me, match: false }, skirt));
  assert.equal(lookFor(DEFAULT_LOOK, plain), DEFAULT_LOOK);
});
test("suggestions don't mix men's and women's clothes unless nothing else is left", () => {
  const wardrobe: StyleItem[] = [
    piece("Men's shirt", "Shirts"),
    piece("Blouse", "Tops"),
    piece("Skirt", "Skirts"),
    piece("Men's chinos", "Trousers"),
    piece("Sneakers", "Sneakers"),
  ];
  for (let i = 0; i < 20; i++)
    for (const { ids } of generateOutfitsLocally({ items: wardrobe, count: 2 })) {
      const kinds = new Set(ids.map((id) => madeFor(wardrobe.find((w) => w.id === id)!)));
      assert.ok(!(kinds.has("men") && kinds.has("women")), ids.join());
    }
  // Two tops with two bottoms: asking for four shows every pair.
  const all = generateOutfitsLocally({ items: wardrobe, count: 4, mixed: true });
  const together = all.some(({ ids }) => ids.includes("Men's shirt") && ids.includes("Skirt"));
  assert.ok(together, "anything goes when the person says so");
  const forced = generateOutfitsLocally({ items: [wardrobe[0]!, wardrobe[2]!], count: 1 });
  assert.equal(forced[0]!.ids.length, 2);
});
