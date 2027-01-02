import test from "node:test";
import assert from "node:assert/strict";
import { packLocally } from "../../src/lib/packing.ts";
import { readNotes } from "../../src/lib/outfit-notes.ts";
import { slotOf, type StyleItem } from "../../src/lib/styling.ts";
import { TRIP_TYPES, WEATHER_OPTIONS } from "../../src/lib/wardrobe.ts";

const piece = (name: string, category: string, color: string, extra = {}): StyleItem => ({
  id: name,
  name,
  category,
  color,
  pattern: null,
  material: null,
  occasions: [],
  seasons: [],
  ...extra,
});
const wardrobe = [
  piece("White tee", "T-Shirts", "White"),
  piece("Green tee", "T-Shirts", "Green"),
  piece("Blue shirt", "Shirts", "Blue"),
  piece("Navy polo", "Polos", "Navy"),
  piece("Cream knit", "Sweaters", "Cream", { material: "Wool" }),
  piece("Blue jeans", "Jeans", "Blue"),
  piece("Beige chinos", "Trousers", "Beige"),
  piece("Beige shorts", "Shorts", "Beige"),
  piece("Red dress", "Dresses", "Red"),
  piece("White sneakers", "Sneakers", "White"),
  piece("Brown boots", "Boots", "Brown"),
  piece("Brown sandals", "Sandals", "Brown"),
  piece("Black oxfords", "Formal shoes", "Black"),
  piece("Camel coat", "Coats", "Brown"),
  piece("Black jacket", "Jackets", "Black"),
  piece("Navy cap", "Caps", "Navy"),
];
const owned = (entries: { item_id?: string }[]) =>
  entries.flatMap((e) => wardrobe.filter((item) => item.id === e.item_id));
const inSlot = (entries: { item_id?: string }[], slot: string) =>
  owned(entries).filter((item) => slotOf(item.category) === slot);

test("every trip, weather and length packs owned pieces once, and always something to wear", () => {
  for (const weather of WEATHER_OPTIONS)
    for (const trip_type of TRIP_TYPES)
      for (const duration_days of [1, 2, 3, 5, 7, 14, 90]) {
        const { checklist, summary } = packLocally(wardrobe, { weather, trip_type, duration_days });
        const ids = checklist.flatMap((entry) => entry.item_id ?? []);
        const where = `${weather}, ${trip_type}, ${duration_days}`;
        assert.equal(new Set(ids).size, ids.length, where);
        assert.equal(owned(checklist).length, ids.length, where);
        const dressed =
          inSlot(checklist, "full").length ||
          (inSlot(checklist, "top").length && inSlot(checklist, "bottom").length);
        assert.ok(dressed, where);
        assert.ok(inSlot(checklist, "shoes").length, where);
        assert.ok(inSlot(checklist, "shoes").length <= 3, where);
        assert.match(summary, /different outfit/, where);
        assert.ok(!checklist.some((entry) => /undefined|NaN/.test(JSON.stringify(entry))), where);
      }
});

test("the clothes suit the weather", () => {
  const names = (weather: string) =>
    owned(
      packLocally(wardrobe, { weather, trip_type: "City Break", duration_days: 7 }).checklist,
    ).map((item) => item.name);
  for (const name of ["Cream knit", "Camel coat"]) assert.ok(!names("Hot & dry").includes(name));
  for (const name of ["Beige shorts", "Brown sandals"]) assert.ok(!names("Cold").includes(name));
  assert.ok(names("Cold").includes("Camel coat"));
  assert.ok(!names("Rainy").includes("Brown sandals"));
});

test("longer trips pack more, up to a week", () => {
  const tops = (duration_days: number) =>
    inSlot(
      packLocally(wardrobe, { weather: "Mild", trip_type: "City Break", duration_days }).checklist,
      "top",
    ).length;
  assert.equal(tops(1), 1);
  assert.equal(tops(3), 3);
  assert.equal(tops(7), tops(30));
});

test("what the wardrobe lacks is listed as not owned", () => {
  const { checklist, summary } = packLocally([], {
    weather: "Cold",
    trip_type: "City Break",
    duration_days: 3,
  });
  assert.ok(checklist.every((entry) => !entry.item_id));
  assert.equal(checklist.filter((entry) => entry.note === "Not in your wardrobe").length, 4);
  assert.match(summary, /doesn't have a whole outfit/);
});

test("the stylist's notes count, and only what was understood is claimed", () => {
  const left = (text: string) => {
    const { excludedIds } = readNotes(text, wardrobe);
    return wardrobe.filter((item) => !excludedIds.includes(item.id)).map((item) => item.name);
  };
  assert.equal(readNotes("Dinner outdoors, chilly evening", wardrobe).season, "Autumn");
  assert.ok(!left("no jeans please").includes("Blue jeans"));
  assert.ok(!left("casual but no black").some((name) => name.startsWith("Black")));
  const boots = left("with my brown boots and no shorts");
  assert.ok(boots.includes("Brown boots"));
  assert.ok(!boots.includes("White sneakers") && !boots.includes("Beige shorts"));
  assert.ok(!left("It might rain").includes("Brown sandals"));
  assert.deepEqual(readNotes("Meeting my aunt", wardrobe), {
    season: null,
    excludedIds: [],
    used: [],
  });
  assert.deepEqual(readNotes("What is the dress code?", wardrobe).used, []);
});
test("a ski trip in the snow doesn't pack a skirt", () => {
  const items = [...wardrobe, piece("Black skirt", "Skirts", "Black")];
  const { checklist } = packLocally(items, {
    weather: "Snowy",
    trip_type: "Ski",
    duration_days: 5,
  });
  assert.ok(!checklist.some((entry) => entry.item_id === "Black skirt"));
  assert.ok(checklist.some((entry) => entry.item_id === "Blue jeans"));
});
