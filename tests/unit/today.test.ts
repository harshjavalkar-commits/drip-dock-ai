import test from "node:test";
import assert from "node:assert/strict";
import { generateOutfitsLocally, slotOf } from "../../src/lib/styling.ts";
import { OCCASIONS } from "../../src/lib/wardrobe.ts";
import {
  climateFor,
  nextToAdd,
  pickToday,
  umbrella,
  weatherObjection,
  type TodayItem,
} from "../../src/lib/today.ts";
import { parseWeather, type Weather } from "../../src/lib/weather.ts";

const piece = (id: string, category: string, extra: Partial<TodayItem> = {}): TodayItem => ({
  id,
  name: id,
  category,
  color: "Black",
  pattern: null,
  material: null,
  occasions: [],
  seasons: [],
  last_worn_at: null,
  ...extra,
});
const items = [
  piece("tee", "T-Shirts"),
  piece("shirt", "Shirts", { color: "White" }),
  piece("knit", "Sweaters", { color: "Grey" }),
  piece("jeans", "Jeans", { color: "Blue" }),
  piece("shorts", "Shorts", { color: "Beige" }),
  piece("sneakers", "Sneakers", { color: "White" }),
  piece("sandals", "Sandals", { color: "Brown" }),
  piece("coat", "Coats", { color: "Navy" }),
];
const weather = (dressFor: number, rain = 0): Weather => ({
  now: dressFor,
  high: dressFor + 3,
  low: dressFor - 3,
  dressFor,
  rain,
  sky: "Clear",
  snow: false,
});
const days = Array.from({ length: 60 }, (_, i) => `2026-0${1 + (i % 9)}-${10 + (i % 18)}`);

test("the pick is the same all day and a swap changes it", () => {
  const today = () => pickToday({ items, date: "2026-12-31", weather: weather(8) })!;
  assert.deepEqual(today(), today());
  assert.notDeepEqual(
    pickToday({ items, date: "2026-12-31", weather: weather(8), swaps: 1 })!.ids,
    today().ids,
  );
});
test("cold and wet days: a coat, no shorts, no sandals", () => {
  for (const date of days) {
    const { ids } = pickToday({ items, date, weather: weather(5, 80) })!;
    assert.ok(ids.includes("coat"), date);
    assert.ok(!ids.includes("shorts") && !ids.includes("sandals"), date);
  }
});
test("hot days: no coat or knitwear", () => {
  for (const date of days) {
    const { ids } = pickToday({ items, date, weather: weather(30) })!;
    assert.ok(!ids.includes("coat") && !ids.includes("knit"), date);
  }
});
test("an unsuitable piece is still used when it's the only one", () => {
  const few = items.filter((i) => ["tee", "shorts", "sandals"].includes(i.id));
  assert.deepEqual(
    [...pickToday({ items: few, date: "2026-01-10", weather: weather(2, 90) })!.ids].sort(),
    ["sandals", "shorts", "tee"],
  );
});
test("tops worn this week rest, but logging today's wear doesn't change today's pick", () => {
  const worn = (date: string) =>
    items.map((i) => (i.id === "tee" ? { ...i, last_worn_at: date } : i));
  for (let day = 10; day < 28; day++) {
    const date = `2026-05-${day}`;
    assert.ok(
      !pickToday({ items: worn(`2026-05-0${day % 3 ? 9 : 8}`), date: "2026-05-11" })!.ids.includes(
        "tee",
      ),
    );
    assert.deepEqual(pickToday({ items: worn(date), date })!.ids, pickToday({ items, date })!.ids);
  }
});
test("a plan wins, and pieces that were deleted since are dropped", () => {
  const plan = { title: "Interview", item_ids: ["shirt", "gone", "jeans"] };
  const fit = pickToday({ items, date: "2026-05-01", plan })!;
  assert.deepEqual([fit.source, fit.title, fit.ids], ["plan", "Interview", ["shirt", "jeans"]]);
  assert.equal(
    pickToday({ items, date: "2026-05-01", plan: { title: null, item_ids: ["gone"] } })!.source,
    "pick",
  );
});
test("many swaps never fail, and a small wardrobe wears what there is", () => {
  assert.ok(pickToday({ items: items.slice(0, 4), date: "2026-05-01", swaps: 40 }));
  const only = (...own: TodayItem[]) => {
    const { ids, missing } = pickToday({ items: own, date: "2026-05-01" });
    return { ids, missing, next: nextToAdd(missing, own) };
  };
  assert.deepEqual(only(piece("black", "Trousers")), {
    ids: ["black"],
    missing: ["top", "shoes"],
    next: "Add a top and shoes to complete it.",
  });
  assert.deepEqual(only(), {
    ids: [],
    missing: ["top", "bottom", "shoes"],
    next: "Add a top, a bottom and shoes to complete it.",
  });
  assert.deepEqual(only(piece("gown", "Dresses")).missing, ["shoes"]);
  // A plan can leave out something the wardrobe has: a stand-in, but nothing to add.
  const planned = pickToday({
    items,
    date: "2026-05-01",
    plan: { title: null, item_ids: ["tee"] },
  });
  assert.deepEqual(planned.missing, ["bottom", "shoes"]);
  assert.equal(nextToAdd(planned.missing, items), null);
});
test("forecast parsing, umbrella wording and suede in rain", () => {
  const w = parseWeather({
    current: { apparent_temperature: 1.4, weather_code: 51 },
    daily: {
      temperature_2m_max: [7.2],
      temperature_2m_min: [3.8],
      apparent_temperature_max: [4],
      apparent_temperature_min: [-1],
      precipitation_probability_max: [30],
      weather_code: [51],
    },
  });
  assert.deepEqual([w.now, w.high, w.sky, w.snow], [1.4, 7.2, "Drizzle", false]);
  assert.equal(umbrella(w), "Umbrella optional");
  assert.equal(umbrella({ ...w, rain: null }), "No rain forecast available");
  assert.equal(
    weatherObjection(piece("b", "Boots", { material: "Suede" }), weather(10, 70)),
    "wet",
  );
  assert.throws(() => parseWeather({ error: true }));
});
test("without a forecast the season still rules out shorts in winter", () => {
  for (let day = 10; day < 29; day++)
    assert.ok(!pickToday({ items, date: `2026-01-${day}` })!.ids.includes("shorts"));
});

const match = (input: Parameters<typeof climateFor>[1]) => {
  const { season, excludedIds, excludedSlots } = climateFor(items, { ...input });
  return generateOutfitsLocally({
    items,
    occasion: input.occasion ?? null,
    season,
    excludedIds,
    excludedSlots,
    count: 6,
  }).flatMap((outfit) => outfit.ids.map((id) => items.find((item) => item.id === id)!));
};
test("a warm January gives no coat or knitwear for any occasion but Winter", () => {
  for (const occasion of OCCASIONS.filter((o) => o !== "Winter")) {
    const worn = match({ date: "2027-01-01", occasion, weather: weather(25.5) });
    assert.ok(worn.length > 0, occasion);
    assert.ok(!worn.some((i) => slotOf(i.category) === "outer" || i.id === "knit"), occasion);
  }
});
test("Summer and Vacation stay light even when it's cold at home", () => {
  for (const occasion of ["Summer", "Vacation"])
    assert.ok(
      !match({ date: "2027-01-01", occasion, weather: weather(3) }).some((i) => i.id === "coat"),
    );
});
test("what the notes say beats the forecast, and cold weather still gets a coat", () => {
  const ids = (input: Parameters<typeof climateFor>[1]) => match(input).map((i) => i.id);
  assert.ok(
    ids({
      date: "2027-01-01",
      season: "Winter",
      occasion: "Office",
      weather: weather(26),
    }).includes("coat"),
  );
  assert.ok(ids({ date: "2027-07-01", occasion: "Office", weather: weather(4) }).includes("coat"));
});
