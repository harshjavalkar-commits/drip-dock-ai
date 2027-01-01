import { slotOf, type Slot, type StyleItem } from "./styling.ts";
import { weatherObjection } from "./today.ts";

/**
 * Reads what someone typed for the stylist, on the device. It knows weather words, "no jeans" or
 * "without black", and pieces to wear, such as "my brown boots". Everything it understood is
 * named in `used`, so the page can say what counted and what didn't.
 */
export type ReadNotes = { season: string | null; excludedIds: string[]; used: string[] };

const SEASONS: [RegExp, string, string][] = [
  [/\b(freezing|cold|snow|snowy|winter)\b/, "Winter", "cold weather"],
  [/\b(chilly|cool|windy|autumn|fall)\b/, "Autumn", "cool weather"],
  [/\b(hot|warm|humid|sunny|summer|beach)\b/, "Summer", "warm weather"],
];
const RAIN = /\b(rain|rainy|raining|wet|drizzle|monsoon)\b/;
/** Other words people use for a category. */
const ALSO: Record<string, string[]> = {
  "T-Shirts": ["tee", "tshirt"],
  Trousers: ["pants", "chinos"],
  Sweaters: ["jumper", "knit"],
  Hoodies: ["sweatshirt"],
  Sneakers: ["trainers"],
  Shoes: ["footwear"],
  "Formal shoes": ["shoes"],
  Dresses: ["gown"],
  Caps: ["hat"],
};
const FILLER = new Set(
  "a an the my any some please wear wearing with in of to for on those these".split(" "),
);
const singular = (word: string) =>
  word
    .replace(/ies$/, "ie")
    .replace(/(ss|sh|ch|x)es$/, "$1")
    .replace(/([^s])s$/, "$1");
const words = (text: string) =>
  text
    .toLowerCase()
    .replace(/t-shirt/g, "tshirt")
    .split(/[^a-z]+/)
    .filter((word) => word && !FILLER.has(word))
    .map(singular);

const kindOf = (item: StyleItem) =>
  new Set([...words(item.category), ...(ALSO[item.category] ?? []).map(singular)]);
const vocabulary = (item: StyleItem) =>
  new Set([
    ...kindOf(item),
    ...words([item.name, item.color, item.material, item.pattern].filter(Boolean).join(" ")),
  ]);

export function readNotes(text: string, items: StyleItem[]): ReadNotes {
  const used: string[] = [];
  const excluded = new Set<string>();
  const clean = text.toLowerCase().replace(/\bdress (code|up)\b/g, " ");

  const weather = SEASONS.find(([pattern]) => pattern.test(clean));
  if (weather) used.push(`dressed for ${weather[2]}`);
  if (RAIN.test(clean)) {
    used.push("dressed for rain");
    for (const item of items)
      if (weatherObjection(item, { dressFor: 18, rain: 100, snow: false })) excluded.add(item.id);
  }

  // Each part between commas, "and" or "but" is about one thing. "No" holds until the part ends.
  const parts = clean
    .replace(/\b(no|not|without|except|avoid|skip|don't|dont)\b/g, "|!")
    .split(/[|,.;!?\n]+(?=!)|[|,.;?\n]+|\b(?:and|but|or)\b/);
  const wanted = new Map<Slot, Set<string>>();
  for (const part of parts) {
    const against = part.trimStart().startsWith("!");
    const said = words(part);
    if (!said.length) continue;
    if (against) {
      const hit = items.filter((item) => {
        const known = vocabulary(item);
        return said.every((word) => known.has(word));
      });
      if (hit.length) {
        hit.forEach((item) => excluded.add(item.id));
        used.push(
          `no ${part
            .replace("!", "")
            .trim()
            .replace(/^(any|my|the) /, "")}`,
        );
      }
      continue;
    }
    const named = items.filter((item) => said.some((word) => kindOf(item).has(word)));
    if (!named.length) continue;
    // The piece that matches most of the words, such as both "black" and "boots"
    const score = (item: StyleItem) => {
      const known = vocabulary(item);
      return said.filter((word) => known.has(word)).length;
    };
    const most = Math.max(...named.map(score));
    for (const item of named.filter((i) => score(i) === most)) {
      const slot = slotOf(item.category);
      wanted.set(slot, (wanted.get(slot) ?? new Set()).add(item.id));
    }
  }
  for (const [slot, ids] of wanted) {
    const left = [...ids].filter((id) => !excluded.has(id));
    if (!left.length) continue;
    // Only the named pieces stay in their slot. A dress replaces a top and bottom, and the other way.
    const rivals: Slot[] =
      slot === "full"
        ? ["full", "top", "bottom"]
        : slot === "top" || slot === "bottom"
          ? [slot, "full"]
          : [slot];
    for (const item of items)
      if (rivals.includes(slotOf(item.category)) && !ids.has(item.id)) excluded.add(item.id);
    const names = items.filter((item) => left.includes(item.id)).map((item) => item.name);
    used.push(
      names.length === 1 ? `with ${names[0]}` : `with one of the ${names.length} pieces you named`,
    );
  }
  return { season: weather?.[1] ?? null, excludedIds: [...excluded], used };
}
