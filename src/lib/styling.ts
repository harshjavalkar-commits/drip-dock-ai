import { mixesMadeFor } from "./made-for.ts";
import {
  BOTTOM_CATEGORIES,
  FULL_BODY_CATEGORIES,
  OUTERWEAR_CATEGORIES,
  SHOE_CATEGORIES,
  TOP_CATEGORIES,
  type ClothingItem,
} from "./wardrobe.ts";

/**
 * DripDock's on-device styling engine. Rule-based and explainable: no AI, no network.
 * It only ever returns ids that were passed in, and it only explains facts that are
 * recorded on the garments (an unlabelled colour is never described as a match).
 */

export type Slot = "top" | "bottom" | "full" | "outer" | "shoes" | "accessory";
export const SLOT_LABELS: Record<Slot, string> = {
  top: "Tops",
  bottom: "Bottoms",
  full: "Dresses & sets",
  outer: "Layers",
  shoes: "Shoes",
  accessory: "Accessories",
};

export type StyleItem = Pick<
  ClothingItem,
  "id" | "name" | "category" | "color" | "pattern" | "material" | "occasions" | "seasons"
>;

export function slotOf(category: string): Slot {
  if (TOP_CATEGORIES.includes(category)) return "top";
  if (BOTTOM_CATEGORIES.includes(category)) return "bottom";
  if (FULL_BODY_CATEGORIES.includes(category)) return "full";
  if (OUTERWEAR_CATEGORIES.includes(category)) return "outer";
  if (SHOE_CATEGORIES.includes(category)) return "shoes";
  return "accessory";
}

/** Hue in degrees, or null for neutrals, which go with everything. */
const HUES: Record<string, number | null> = {
  Black: null,
  White: null,
  Grey: null,
  Navy: null,
  Beige: null,
  Brown: null,
  Cream: null,
  Silver: null,
  Gold: null,
  Red: 0,
  Orange: 30,
  Yellow: 55,
  Olive: 75,
  Green: 130,
  Blue: 215,
  Purple: 280,
  Pink: 335,
  Burgundy: 345,
};

/** 0 to 1 for a pair of colours, or null when either is unlabelled or multicoloured. */
export function colorHarmony(a: string | null, b: string | null): number | null {
  if (!a || !b || !(a in HUES) || !(b in HUES)) return null;
  const ha = HUES[a]!;
  const hb = HUES[b]!;
  if (a === b) return 0.9;
  if (ha === null && hb === null) return 0.92;
  if (ha === null || hb === null) return 1;
  const distance = Math.min(Math.abs(ha - hb), 360 - Math.abs(ha - hb));
  if (distance <= 35) return 0.85;
  if (distance >= 150) return 0.7;
  if (distance <= 75) return 0.5;
  return 0.35;
}

/** 1 is gym-casual, 5 is black-tie. Accessories stay out of the formality average. */
const FORMALITY: Record<string, number> = {
  "T-Shirts": 1.5,
  Hoodies: 1,
  Shorts: 1,
  Sneakers: 1.7,
  Sandals: 1.3,
  Tops: 2.5,
  Jeans: 2,
  Polos: 2.5,
  Sweaters: 2.7,
  Skirts: 3,
  Boots: 2.8,
  Jackets: 3,
  Coats: 3.5,
  Shirts: 3.5,
  Shoes: 3.5,
  Trousers: 3.7,
  Dresses: 3.5,
  "Ethnic wear": 4,
  "Formal shoes": 4.5,
};

const OCCASION_FORMALITY: Record<string, number> = {
  Casual: 1.8,
  Everyday: 2,
  Weekend: 1.7,
  Travel: 1.8,
  Vacation: 1.5,
  "Rainy Day": 2.2,
  Summer: 1.6,
  Winter: 2.6,
  "Smart Casual": 2.8,
  "Date Night": 3.1,
  "After hours": 3,
  Party: 3,
  Office: 3.4,
  Business: 3.8,
  Wedding: 4,
  Formal: 4.2,
};

function formalityOf(item: StyleItem): number | null {
  const base = FORMALITY[item.category];
  if (base === undefined) return null;
  if (item.material === "Silk" || item.material === "Wool") return Math.min(5, base + 0.3);
  if (item.material === "Denim") return Math.max(1, base - 0.5);
  return base;
}

const average = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
const isPatterned = (item: StyleItem) =>
  !!item.pattern && !["Solid", "Textured"].includes(item.pattern);

export type StyleContext = { occasion?: string | null; season?: string | null };
export type OutfitScore = { score: number; style: string; reasons: string[] };

export function scoreOutfit(items: StyleItem[], context: StyleContext = {}): OutfitScore {
  const reasons: string[] = [];
  const parts: { value: number; weight: number }[] = [];

  const pairs: number[] = [];
  let clash: [StyleItem, StyleItem] | null = null;
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const harmony = colorHarmony(items[i]!.color, items[j]!.color);
      if (harmony === null) continue;
      pairs.push(harmony);
      if (harmony <= 0.5 && !clash) clash = [items[i]!, items[j]!];
    }
  }
  if (pairs.length) {
    // One bad pair is noticeable even in an otherwise calm outfit.
    parts.push({ value: average(pairs) * 0.6 + Math.min(...pairs) * 0.4, weight: 4 });
    const labelled = items.filter((item) => item.color && item.color in HUES);
    const accents = [...new Set(labelled.map((i) => i.color!).filter((c) => HUES[c] !== null))];
    const names = [...new Set(labelled.map((i) => i.color!))];
    if (clash) reasons.push(`${clash[0].color} and ${clash[1].color} compete for attention.`);
    else if (names.length === 1) reasons.push(`Head-to-toe ${names[0]!.toLowerCase()}.`);
    else if (accents.length === 0)
      reasons.push(`An all-neutral palette of ${names.map((n) => n.toLowerCase()).join(", ")}.`);
    else if (accents.length === 1)
      reasons.push(`${accents[0]} is the one accent against neutrals.`);
    else reasons.push(`${accents.join(" and ")} sit well together.`);
  }

  const formal = items.map(formalityOf).filter((v) => v !== null);
  if (formal.length > 1) {
    const spread = Math.max(...formal) - Math.min(...formal);
    parts.push({ value: Math.max(0, 1 - Math.max(0, spread - 1) / 2.5), weight: 2.5 });
    if (spread <= 1.3) reasons.push("Every piece is dressed to the same level.");
    else if (spread > 2.4) reasons.push("Mixes very dressy and very casual pieces.");
  }

  if (context.occasion) {
    const target = OCCASION_FORMALITY[context.occasion];
    const tagged = items.filter((item) => item.occasions.includes(context.occasion!));
    const fits = items.map((item) => {
      if (item.occasions.includes(context.occasion!)) return 1;
      const level = formalityOf(item);
      if (level === null || target === undefined) return 0.7;
      return Math.max(0, 1 - Math.abs(level - target) / 2.5);
    });
    if (fits.length) parts.push({ value: average(fits), weight: 3 });
    if (tagged.length)
      reasons.push(
        `You tagged ${tagged.length === 1 ? tagged[0]!.name : `${tagged.length} of these pieces`} for ${context.occasion.toLowerCase()}.`,
      );
  }

  if (context.season) {
    const labelled = items.filter((item) => item.seasons.length);
    if (labelled.length) {
      const wrong = labelled.filter(
        (item) => !item.seasons.includes(context.season!) && !item.seasons.includes("All Season"),
      );
      parts.push({ value: 1 - wrong.length / labelled.length, weight: 2.5 });
      if (wrong.length)
        reasons.push(`${wrong[0]!.name} isn't tagged for ${context.season.toLowerCase()}.`);
    }
  }

  const patterned = items.filter(isPatterned);
  parts.push({
    value: patterned.length <= 1 ? 1 : patterned.length === 2 ? 0.5 : 0.15,
    weight: 1.5,
  });
  if (patterned.length === 1) reasons.push(`${patterned[0]!.name} gets to be the only pattern.`);
  if (patterned.length > 1) reasons.push("More than one pattern, so this one is bold.");

  const weight = parts.reduce((sum, p) => sum + p.weight, 0);
  const score = Math.round((parts.reduce((sum, p) => sum + p.value * p.weight, 0) / weight) * 100);
  return { score, style: classify(items), reasons: reasons.slice(0, 3) };
}

export function classify(items: StyleItem[]): string {
  if (items.some((item) => item.category === "Ethnic wear")) return "Traditional";
  const colors = items.map((item) => item.color).filter((c) => !!c);
  if (colors.length === items.length && items.length > 2 && new Set(colors).size === 1)
    return "Monochrome";
  const levels = items.map(formalityOf).filter((v) => v !== null);
  const level = levels.length ? average(levels) : 2;
  if (level >= 3.8) return "Formal";
  if (level >= 3.2) return "Business casual";
  if (level >= 2.5) return "Smart casual";
  if (items.some((item) => item.category === "Hoodies") && level < 1.8) return "Streetwear";
  return "Casual";
}

export const outfitKey = (ids: string[]) => [...ids].sort().join("|");

export type GenerateInput = {
  items: StyleItem[];
  /** Always present, unchanged, in every result. */
  locked?: string[];
  excludedSlots?: Slot[];
  excludedIds?: string[];
  occasion?: string | null;
  season?: string | null;
  count?: number;
  /** Lets men's and women's pieces share an outfit. Otherwise only when nothing else is left. */
  mixed?: boolean;
  /** Outfit keys to skip, so "shuffle again" moves on. */
  avoid?: Iterable<string>;
  random?: () => number;
};
export type StyledOutfit = OutfitScore & { ids: string[]; missing: Slot[] };

const PER_SLOT = 14;

export function generateOutfitsLocally(input: GenerateInput): StyledOutfit[] {
  const { items, occasion, season, count = 3, random = Math.random } = input;
  const context = { occasion, season };
  const byId = new Map(items.map((item) => [item.id, item]));
  const locked = [...new Set(input.locked ?? [])].map((id) => byId.get(id)).filter((i) => !!i);
  const lockedIds = new Set(locked.map((item) => item.id));
  const lockedSlots = new Set(locked.map((item) => slotOf(item.category)));
  const excludedSlots = new Set(input.excludedSlots ?? []);
  const excludedIds = new Set(input.excludedIds ?? []);
  const avoid = new Set(input.avoid ?? []);

  const pool = (slot: Slot): StyleItem[] => {
    if (excludedSlots.has(slot) || (slot !== "accessory" && lockedSlots.has(slot))) return [];
    return items
      .filter(
        (item) =>
          slotOf(item.category) === slot && !lockedIds.has(item.id) && !excludedIds.has(item.id),
      )
      .map((item) => ({
        item,
        // Judge each candidate against the locked pieces first; jitter keeps shuffles fresh.
        rank: scoreOutfit([...locked, item], context).score + random() * 25,
      }))
      .sort((a, b) => b.rank - a.rank)
      .slice(0, PER_SLOT)
      .map((entry) => entry.item);
  };

  const tops = pool("top");
  const bottoms = pool("bottom");
  const shoes = pool("shoes");
  const layers = pool("outer");
  const accessories = pool("accessory");
  const separatesLocked = lockedSlots.has("top") || lockedSlots.has("bottom");
  const full = separatesLocked ? [] : pool("full");
  const orNone = (list: StyleItem[]): (StyleItem | null)[] => (list.length ? list : [null]);

  const bases: StyleItem[][] = [];
  if (lockedSlots.has("full")) bases.push([]);
  else {
    for (const top of orNone(tops))
      for (const bottom of orNone(bottoms)) {
        const base = [top, bottom].filter((i) => !!i);
        if (base.length || separatesLocked) bases.push(base);
      }
    for (const piece of full) bases.push([piece]);
    if (!bases.length) bases.push([]);
  }

  const candidates = new Map<string, { items: StyleItem[]; rank: number }>();
  for (const base of bases) {
    for (const shoe of orNone(shoes)) {
      const outfit = [...locked, ...base, ...(shoe ? [shoe] : [])];
      if (outfit.length === 0) continue;
      const { score } = scoreOutfit(outfit, context);
      candidates.set(outfitKey(outfit.map((i) => i.id)), {
        items: outfit,
        rank: score + random() * 8 - (!input.mixed && mixesMadeFor(outfit) ? 60 : 0),
      });
    }
  }

  const coldWeather =
    season === "Winter" || season === "Autumn" || occasion === "Winter" || occasion === "Rainy Day";
  const results: StyledOutfit[] = [];
  const usage = new Map<string, number>();
  const ranked = [...candidates.values()];

  while (results.length < count && ranked.length) {
    // Prefer pieces that earlier results haven't used, so alternatives look different.
    let best = 0;
    let bestRank = -Infinity;
    ranked.forEach((candidate, index) => {
      const repeats = candidate.items.reduce(
        (sum, item) => sum + (lockedIds.has(item.id) ? 0 : (usage.get(item.id) ?? 0)),
        0,
      );
      const rank = candidate.rank - repeats * 14;
      if (rank > bestRank) {
        bestRank = rank;
        best = index;
      }
    });
    const chosen = ranked.splice(best, 1)[0]!;
    const outfit = [...chosen.items];

    const addBest = (list: StyleItem[], tolerance: number) => {
      const current = scoreOutfit(outfit, context).score;
      const options = list
        .filter((item) => !outfit.some((worn) => worn.id === item.id))
        .filter((item) => input.mixed || mixesMadeFor(outfit) || !mixesMadeFor([...outfit, item]))
        .map((item) => ({
          item,
          score: scoreOutfit([...outfit, item], context).score - (usage.get(item.id) ?? 0) * 10,
        }))
        .sort((a, b) => b.score - a.score);
      if (options[0] && options[0].score >= current - tolerance) outfit.push(options[0].item);
    };
    if (coldWeather || (season !== "Summer" && random() < 0.35))
      addBest(layers, coldWeather ? 20 : 2);
    if (!lockedSlots.has("accessory")) addBest(accessories, 6);

    const ids = outfit.map((item) => item.id);
    const key = outfitKey(ids);
    if (avoid.has(key) || results.some((r) => outfitKey(r.ids) === key)) continue;
    for (const id of ids) usage.set(id, (usage.get(id) ?? 0) + 1);
    const present = new Set(outfit.map((item) => slotOf(item.category)));
    const needed: Slot[] = present.has("full") ? ["shoes"] : ["top", "bottom", "shoes"];
    results.push({
      ids,
      missing: needed.filter((slot) => !present.has(slot) && !excludedSlots.has(slot)),
      ...scoreOutfit(outfit, context),
    });
  }
  return results.sort((a, b) => b.score - a.score);
}

/** Northern-hemisphere default; every screen lets the person change it. */
export function currentSeason(date = new Date()): string {
  return ["Winter", "Spring", "Summer", "Autumn"][Math.floor(((date.getMonth() + 1) % 12) / 3)]!;
}

/** Small seeded generator, so "today's suggestions" stay put all day. */
export function seededRandom(seed: string): () => number {
  let state = 2166136261;
  for (const char of seed) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
