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
  h = S.commit(S.undo(h), S.addText(one, "Hi").doc);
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
test("locked objects resist move, delete, reset, arrange and outfit swaps", () => {
  let doc = build("tee", "jeans", "boots");
  const jeans = doc.objects[1]!;
  doc = S.toggleLock(S.moveObjects(doc, [jeans.id], 77, 5), [jeans.id]);
  const locked = doc.objects[1]!;
  const same = (d: S.StudioDoc) =>
    assert.deepEqual(
      d.objects.find((o) => o.id === jeans.id),
      locked,
    );
  same(S.moveObjects(doc, [jeans.id], 10, 10));
  same(
    S.removeObjects(
      doc,
      doc.objects.map((o) => o.id),
    ),
  );
  same(S.resetCanvas(doc));
  same(S.setMode(doc, "structured", lookup));
  const swapped = S.applyOutfit(doc, ["shirt", "jeans", "bag"], lookup);
  same(swapped);
  assert.deepEqual(S.garmentIds(swapped).sort(), ["bag", "jeans", "shirt"]);
});
test("a swapped garment takes over the old one's position", () => {
  let doc = build("tee");
  doc = S.moveObjects(doc, [doc.objects[0]!.id], 120, 60);
  const next = S.applyOutfit(doc, ["shirt"], lookup);
  assert.deepEqual(
    [next.objects[0]!.x, next.objects[0]!.y],
    [doc.objects[0]!.x, doc.objects[0]!.y],
  );
});
test("structured mode keeps one garment per position", () => {
  let doc = S.setMode(build("tee", "jeans"), "structured", lookup);
  doc = S.addGarment(doc, items["shirt"]!, lookup).doc;
  assert.deepEqual(S.garmentIds(doc), ["jeans", "shirt"]);
  doc = S.addGarment(doc, items["dress"]!, lookup).doc;
  assert.deepEqual(S.garmentIds(doc), ["dress"]);
});
test("layer order", () => {
  const doc = build("tee", "jeans", "boots");
  const [a, b, c] = doc.objects.map((o) => o.id) as [string, string, string];
  const order = (d: S.StudioDoc) => d.objects.map((o) => o.id);
  assert.deepEqual(order(S.reorder(doc, [a], "forward")), [b, a, c]);
  assert.deepEqual(order(S.reorder(doc, [c], "backward")), [a, c, b]);
  assert.deepEqual(order(S.reorder(doc, [a], "front")), [b, c, a]);
  assert.deepEqual(order(S.reorder(doc, [b, c], "forward")), [a, b, c]);
});
test("groups select together, and copies get their own group", () => {
  let doc = build("tee", "jeans", "boots");
  const [a, b] = doc.objects.map((o) => o.id) as [string, string];
  doc = S.groupObjects(doc, [a, b]);
  assert.deepEqual(S.expandGroups(doc, [a]), [a, b]);
  const pasted = S.pasteObjects(doc, doc.objects.slice(0, 2));
  assert.deepEqual(S.expandGroups(pasted.doc, [pasted.ids[0]!]), pasted.ids);
  assert.deepEqual(S.expandGroups(S.ungroupObjects(doc, [a, b]), [a]), [a]);
});
test("snapping aligns to centre and reports a guide", () => {
  const doc = build("tee");
  const o = doc.objects[0]!;
  const snap = S.snapMove(doc, [o.id], doc.width / 2 - o.x + 5, 0, {
    grid: false,
    guides: true,
    threshold: 8,
  });
  assert.equal(o.x + snap.dx, doc.width / 2);
  assert.ok(snap.guides.some((g) => g.axis === "x" && g.at === doc.width / 2));
  assert.equal(S.snapAngle(47), 45);
  assert.equal(S.snapAngle(20), 20);
});
test("documents survive JSON storage; damaged ones are rejected", () => {
  const doc = build("tee", "bag");
  assert.deepEqual(S.parseDoc(JSON.parse(JSON.stringify(doc))), doc);
  assert.equal(S.parseDoc({ ...doc, objects: [{ id: "x" }] }), null);
  assert.equal(S.parseDoc(null), null);
});
test("canvas resizing keeps proportions", () => {
  const doc = build("tee");
  const next = S.resizeCanvas(doc, 1080, 1920).objects[0]!;
  assert.equal((next.w / next.h).toFixed(4), (doc.objects[0]!.w / doc.objects[0]!.h).toFixed(4));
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
