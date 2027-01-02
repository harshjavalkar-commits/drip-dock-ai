import test from "node:test";
import assert from "node:assert/strict";
import * as S from "../../src/lib/studio.ts";

const items: Record<string, S.GarmentInfo> = Object.fromEntries(
  [
    ["tee", "T-Shirts"],
    ["shirt", "Shirts"],
    ["jeans", "Jeans"],
    ["boots", "Boots"],
    ["dress", "Dresses"],
    ["bag", "Bags"],
  ].map(([id, category]) => [id!, { id: id!, category: category!, aspect: 0.75 }]),
);
const lookup = (id: string) => items[id];
const build = (...ids: string[]) =>
  ids.reduce((doc, id) => S.addGarment(doc, items[id]!, lookup).doc, S.newDoc());

test("undo and redo walk the same states; a new edit clears redo", () => {
  let h = S.startHistory(build("tee"));
  const one = h.present;
  h = S.commit(h, S.addGarment(h.present, items["jeans"]!, lookup).doc);
  const two = h.present;
  h = S.undo(h);
  assert.equal(h.present, one);
  h = S.redo(h);
  assert.equal(h.present, two);
  h = S.commit(S.undo(h), S.addGarment(one, items["bag"]!, lookup).doc);
  assert.equal(S.redo(h), h);
});
test("saving links the look across undo steps but not other looks", () => {
  const other = S.newDoc();
  let h = S.commit(S.startHistory(other), build("tee"));
  h = S.commit(h, S.addGarment(h.present, items["jeans"]!, lookup).doc);
  h = S.linkOutfit(h, h.present.draftId, "row-1");
  assert.equal(S.undo(h).present.outfitId, "row-1");
  assert.equal(S.undo(S.undo(h)).present.outfitId, null);
});
test("documents survive JSON storage; damaged ones are rejected", () => {
  const doc = build("tee", "bag");
  assert.deepEqual(S.parseDoc(JSON.parse(JSON.stringify(doc))), doc);
  assert.equal(S.parseDoc({ ...doc, objects: [{ id: "x" }] }), null);
  assert.equal(S.parseDoc(null), null);
});
test("repeated swaps never shrink a piece, whatever the image proportions", () => {
  const shoes = {
    flat: { id: "flat", category: "Sneakers", aspect: 1.8 },
    tall: { id: "tall", category: "Boots", aspect: 0.7 },
  };
  const find = (id: string) => shoes[id as keyof typeof shoes];
  let doc = S.addGarment(S.newDoc(), shoes.flat, find).doc;
  const first = doc.objects[0]!.w;
  for (let i = 0; i < 10; i++)
    doc = S.applyOutfit(S.applyOutfit(doc, ["tall"], find), ["flat"], find);
  assert.ok(Math.abs(doc.objects[0]!.w - first) < 0.01);
});
test("a locked piece survives taking off, other clothes and outfit swaps", () => {
  const doc = S.toggleLock(build("tee", "jeans", "boots"), "jeans");
  const locked = doc.objects[1]!;
  const same = (d: S.StudioDoc) =>
    assert.deepEqual(
      d.objects.find((o) => o.itemId === "jeans"),
      locked,
    );
  same(S.takeOff(doc, "jeans"));
  const dress = S.wear(doc, "dress", lookup);
  assert.equal(dress.held, "jeans");
  assert.equal(dress.doc, doc);
  const swapped = S.applyOutfit(doc, ["shirt", "jeans", "bag"], lookup);
  same(swapped);
  assert.deepEqual(S.garmentIds(swapped).sort(), ["bag", "jeans", "shirt"]);
});
test("putting a piece on replaces only what it can't be worn with", () => {
  const doc = build("tee", "jeans", "boots", "bag");
  assert.deepEqual(S.garmentIds(S.wear(doc, "shirt", lookup).doc).sort(), [
    "bag",
    "boots",
    "jeans",
    "shirt",
  ]);
  const dressed = S.wear(doc, "dress", lookup).doc;
  assert.deepEqual(S.garmentIds(dressed).sort(), ["bag", "boots", "dress"]);
  assert.deepEqual(S.garmentIds(S.wear(dressed, "tee", lookup).doc).sort(), [
    "bag",
    "boots",
    "tee",
  ]);
});
test("a look from Studio with two tops keeps both, and the character wears the last", () => {
  const doc = build("tee", "shirt", "jeans");
  assert.deepEqual(S.garmentIds(doc), ["tee", "shirt", "jeans"]);
  const worn = S.wearable(S.garmentIds(doc).map((id) => items[id]!));
  assert.deepEqual(
    worn.map((i) => i.id),
    ["shirt", "jeans"],
  );
});
