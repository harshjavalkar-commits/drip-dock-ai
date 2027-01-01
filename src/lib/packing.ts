import {
  generateOutfitsLocally,
  scoreOutfit,
  slotOf,
  type Slot,
  type StyleItem,
} from "./styling.ts";
import { seasonFor, weatherObjection } from "./today.ts";
import type { Weather } from "./weather.ts";

/**
 * Packs for a trip on the device: no AI, no network. Every piece comes from the wardrobe. What the
 * wardrobe lacks is listed as such, without pretending that it is there.
 */

export type PackingEntry = { item_id?: string; label: string; note?: string };
export type Packed = { summary: string; checklist: PackingEntry[] };
export type Trip = { weather: string; trip_type: string; duration_days: number };

type Climate = Pick<Weather, "dressFor" | "rain" | "snow">;
/** What each choice on the form means, as a feels-like temperature in °C and a chance of rain. */
const CLIMATES: Record<string, Climate> = {
  "Hot & dry": { dressFor: 32, rain: 0, snow: false },
  "Warm & humid": { dressFor: 28, rain: 30, snow: false },
  Mild: { dressFor: 19, rain: 20, snow: false },
  Cool: { dressFor: 12, rain: 20, snow: false },
  Cold: { dressFor: 3, rain: 20, snow: false },
  Rainy: { dressFor: 15, rain: 90, snow: false },
  Snowy: { dressFor: -3, rain: 80, snow: true },
};
/** The occasion to dress for on most days, and the one outfit that has to be right. */
const TRIPS: Record<string, { daily: string; event?: string }> = {
  Business: { daily: "Business" },
  Beach: { daily: "Vacation" },
  "City Break": { daily: "Casual" },
  Adventure: { daily: "Travel" },
  Wedding: { daily: "Smart Casual", event: "Wedding" },
  "Family Visit": { daily: "Smart Casual" },
  Ski: { daily: "Winter" },
};
/** Clothes for a week, then a wash. More than that doesn't fit in a suitcase. */
const WEEK = 7;
const NOT_OWNED = "Not in your wardrobe";

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const list = (parts: string[]) =>
  parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;

export function packLocally(items: StyleItem[], trip: Trip): Packed {
  const climate = CLIMATES[trip.weather] ?? CLIMATES["Mild"]!;
  const { daily, event } = TRIPS[trip.trip_type] ?? { daily: "Travel" };
  const season = seasonFor(climate as Weather);
  const days = Math.max(1, Math.round(trip.duration_days));
  const looks = Math.min(days, WEEK);
  const wet = climate.snow || climate.rain! >= 50;
  const hot = climate.dressFor > 24;
  const cold = climate.dressFor < 9;

  /** Small nudges where two pieces would both do, but one is the obvious choice. */
  const favoured = [
    ...(hot ? ["Shorts", "Skirts", "Sandals"] : []),
    ...(cold ? ["Boots", "Coats"] : ["Jackets"]),
    ...(wet ? ["Boots"] : []),
    ...(trip.trip_type === "Business" ? ["Formal shoes", "Shoes"] : []),
  ];

  const nudge = (item: StyleItem) =>
    favoured.includes(item.category) ? 12 : hot && item.category === "Boots" ? -12 : 0;

  const suitable = items.filter((item) => !weatherObjection(item, climate));
  const packed: StyleItem[] = [];
  const notes = new Map<string, string>();
  const packedIn = (...slots: Slot[]) =>
    packed.filter((item) => slots.includes(slotOf(item.category)));

  /** Adds the pieces that go best with what is packed already, and with each other's colours. */
  const add = (slot: Slot, wanted: number, allowed: (item: StyleItem) => boolean = () => true) => {
    for (let n = 0; n < wanted; n++) {
      const best = suitable
        .filter((i) => slotOf(i.category) === slot && !packed.includes(i) && allowed(i))
        .map((item) => {
          const partners = packed.filter((other) => slotOf(other.category) !== slot);
          const context = { occasion: daily, season };
          const scores = (partners.length ? partners : [null]).map(
            (other) => scoreOutfit(other ? [item, other] : [item], context).score,
          );
          const twins = packed.filter(
            (p) => p.category === item.category && p.color === item.color,
          );
          return {
            item,
            rank:
              scores.reduce((a, b) => a + b, 0) / scores.length - twins.length * 8 + nudge(item),
          };
        })
        .sort((a, b) => b.rank - a.rank)[0];
      if (!best) return;
      packed.push(best.item);
    }
  };

  if (event) {
    const [outfit] = generateOutfitsLocally({
      items: suitable.filter((item) => item.category !== "Caps"),
      occasion: event,
      season,
      count: 1,
      random: () => 0.5,
    });
    for (const id of outfit?.ids ?? []) {
      packed.push(suitable.find((item) => item.id === id)!);
      notes.set(id, `For the ${event.toLowerCase()}`);
    }
  }

  // The event's clothes are kept clean for it, so they don't count towards the other days.
  const ready = new Set(packed);
  const fresh = (...slots: Slot[]) => packedIn(...slots).filter((item) => !ready.has(item)).length;
  const ordinary = event ? looks - 1 : looks;
  const warm = (item: StyleItem) => ["Hoodies", "Sweaters"].includes(item.category);
  if (ordinary > 0) {
    add("bottom", Math.ceil((ordinary + 1) / 3));
    const bottoms = fresh("bottom");
    // Warm tops are worn over others, for more than one day.
    add("top", Math.min(ordinary, cold ? 2 : climate.dressFor < 18 ? 1 : 0), warm);
    add("top", ordinary - fresh("top"), (item) => !warm(item));
    add("top", ordinary - fresh("top"));
    // A dress is a whole day's outfit: a change on a longer trip, or cover for missing separates.
    const dressed = bottoms ? fresh("top") : 0;
    add(
      "full",
      cold && dressed ? 0 : Math.max(ordinary >= 4 ? 1 : 0, ordinary - dressed),
      (item) => (dressed < ordinary ? true : item.category === "Dresses"),
    );
    add("shoes", Math.max(0, (ordinary > 2 ? 2 : 1) - fresh("shoes")));
  }
  if (cold || wet || climate.dressFor < 21)
    add("outer", Math.max(0, (cold && days > 3 ? 2 : 1) - packedIn("outer").length));
  const extras = [
    ...(hot || trip.trip_type === "Beach" ? ["Sunglasses", "Caps"] : []),
    ...(packed.some((i) => ["Trousers", "Jeans"].includes(i.category)) ? ["Belts"] : []),
    "Bags",
    "Watches",
  ];
  for (const category of extras)
    if (!packed.some((item) => item.category === category))
      add("accessory", 1, (item) => item.category === category);

  const bottoms = packedIn("bottom");
  for (const item of packed) {
    if (notes.has(item.id)) continue;
    const slot = slotOf(item.category);
    if (slot === "top" && bottoms.length) {
      const match = bottoms
        .map((b) => ({
          b,
          score: scoreOutfit([item, b], { occasion: daily, season }).score + nudge(b),
        }))
        .sort((a, b) => b.score - a.score)[0]!.b;
      notes.set(item.id, `Goes with ${match.name}`);
    }
    if (slot === "full") notes.set(item.id, "An outfit by itself");
    if (slot === "outer") notes.set(item.id, wet ? "For rain and wind" : "For cooler hours");
  }

  const order: Slot[] = ["top", "bottom", "full", "outer", "shoes", "accessory"];
  const checklist: PackingEntry[] = order.flatMap((slot) =>
    packedIn(slot).map((item) => {
      const note = notes.get(item.id);
      return { item_id: item.id, label: item.name, ...(note ? { note } : {}) };
    }),
  );

  const lacks = (label: string) => checklist.push({ label, note: NOT_OWNED });
  const kind = cold ? "warm " : hot ? "light " : "";
  const tops = packedIn("top").length;
  const fulls = packedIn("full").length;
  if (!fulls && !tops) lacks(`A ${kind}top`);
  if (!fulls && !bottoms.length)
    lacks(`${kind ? `${kind[0]!.toUpperCase()}${kind.slice(1)}b` : "B"}ottoms`);
  if (!packedIn("shoes").length)
    lacks(wet ? "Shoes for wet weather" : cold ? "Warm shoes" : "Shoes");
  if ((cold || wet) && !packedIn("outer").length) lacks(cold ? "A warm coat" : "A rain jacket");
  if (wet && !climate.snow) checklist.push({ label: "Umbrella" });
  if (trip.trip_type === "Beach") checklist.push({ label: "Swimwear" });
  if (trip.trip_type === "Ski") checklist.push({ label: "Ski clothes, gloves and thermals" });
  checklist.push({ label: "Underwear and socks", note: count(looks, "set") });

  const outfits = tops * bottoms.length + fulls;
  const pieces = list(
    [
      tops && count(tops, "top"),
      bottoms.length && count(bottoms.length, "pair of bottoms", "pairs of bottoms"),
      fulls && `${fulls} ${fulls === 1 ? "dress or set" : "dresses or sets"}`,
      packedIn("shoes").length &&
        count(packedIn("shoes").length, "pair of shoes", "pairs of shoes"),
    ].filter((part) => !!part) as string[],
  );
  const worn = tops && bottoms.length ? tops + fulls : fulls;
  const summary = [
    !outfits
      ? "Your wardrobe doesn't have a whole outfit for this trip yet."
      : `${pieces}, for ${count(outfits, "different outfit")}.`,
    days > WEEK && "Packed for a week, so plan to do laundry.",
    outfits > 0 &&
      worn < looks &&
      `You'd wear some tops more than once, because only ${count(worn, "one fits", "fit")} this trip.`,
  ];
  return { summary: summary.filter((part) => !!part).join(" "), checklist };
}
