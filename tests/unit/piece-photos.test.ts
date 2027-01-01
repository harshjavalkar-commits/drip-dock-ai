import test from "node:test";
import assert from "node:assert/strict";
import { filesToRemove, photosOf, unusedPhotos } from "../../src/lib/piece-photos.ts";

const me = "11111111-1111-4111-8111-111111111111";
const a = `${me}/22222222-2222-4222-8222-222222222222`;
const b = `${me}/33333333-3333-4333-8333-333333333333`;
const first = {
  image_url: `${a}/clean.png`,
  refined_image_url: `${a}/clean.png`,
  extracted_image_url: `${a}/sticker.png`,
  original_image_url: `${a}/original.jpg`,
};
// Cut from the same photo.
const second = {
  image_url: `${b}/sticker.png`,
  extracted_image_url: `${b}/sticker.png`,
  original_image_url: `${a}/original.jpg`,
};
const stored: Record<string, string[]> = {
  [a]: ["clean.png", "sticker.png", "original.jpg", "refined-1.jpg"],
  [b]: ["sticker.png"],
};
const list = async (folder: string) => stored[folder] ?? [];

test("a piece takes all its files with it, working files included", async () => {
  const files = await filesToRemove(photosOf(first, me), [], list);
  assert.deepEqual(files.sort(), stored[a]!.map((name) => `${a}/${name}`).sort());
});
test("an original that another piece uses stays until that piece goes too", async () => {
  const files = await filesToRemove(photosOf(first, me), [second], list);
  assert.deepEqual(files.sort(), [`${a}/clean.png`, `${a}/sticker.png`]);
  const last = await filesToRemove(photosOf(second, me), [], async (folder) =>
    folder === a ? ["original.jpg"] : list(folder),
  );
  assert.deepEqual(last.sort(), [`${a}/original.jpg`, `${b}/sticker.png`]);
});
test("web addresses and other accounts' files are never touched, nor whole account folders", async () => {
  assert.deepEqual(
    photosOf({ image_url: "https://x.example/a.png", original_image_url: "other/a.png" }, me),
    [],
  );
  const loose = await filesToRemove([`${me}/old.jpg`], [], async () => ["everything.jpg"]);
  assert.deepEqual(loose, [`${me}/old.jpg`]);
});

test("unused photos: only ours, only old ones, and never one that a piece uses", () => {
  const old = "2027-01-01T10:00:00Z";
  const now = Date.parse("2027-01-01T18:00:00Z");
  const files = [
    { folder: a, name: "original.jpg", createdAt: old }, // The second piece came from it.
    { folder: a, name: "sticker.png", createdAt: old },
    { folder: a, name: "refined-2.jpg", createdAt: old },
    { folder: b, name: "sticker.png", createdAt: old },
    {
      folder: `${me}/44444444-4444-4444-8444-444444444444`,
      name: "clean.png",
      createdAt: "2027-01-01T17:30:00Z",
    },
    { folder: a, name: "something-else.txt", createdAt: old },
    { folder: `${me}/mini-you`, name: "original.jpg", createdAt: old },
    { folder: a, name: "clean.png", createdAt: "" },
  ];
  assert.deepEqual(unusedPhotos(files, [second], now), [`${a}/sticker.png`, `${a}/refined-2.jpg`]);
});
