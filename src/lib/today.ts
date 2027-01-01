import {
  currentSeason,
  generateOutfitsLocally,
  outfitKey,
  seededRandom,
  slotOf,
  type Slot,
  type StyleItem,
} from "./styling.ts";
import type { Weather } from "./weather.ts";

/** One outfit a day. Rule-based, repeatable, and only ever made of owned pieces. */

export type TodayItem = StyleItem & { last_worn_at: string | null };
export type TodayFit = {
  ids: string[];
  source: "plan" | "pick";
  title: string;
  reasons: string[];
  /** A top, bottom or shoes this outfit lacks. The character wears a plain stand-in there. */
  missing: Slot[];
};

const lacking = (pieces: StyleItem[]): Slot[] => {
  const worn = new Set(pieces.map((item) => slotOf(item.category)));
  return (["top", "bottom", "shoes"] as const).filter(
    (slot) => !worn.has(slot) && !(slot !== "shoes" && worn.has("full")),
  );
};

/** What to add next, in one line. Only slots with nothing in the wardrobe are named. */
export function nextToAdd(missing: Slot[], items: StyleItem[]): string | null {
  const owned = new Set(items.map((item) => slotOf(item.category)));
  const names = missing
    .filter((slot) => !owned.has(slot))
    .map((slot) => (slot === "shoes" ? "shoes" : `a ${slot}`));
  if (!names.length) return null;
  const last = names.pop();
  return `Add ${names.length ? `${names.join(", ")} and ${last}` : last} to complete it.`;
}

const RAINY = 50;
const TYPICAL: Record<string, number> = { Winter: 6, Autumn: 15, Spring: 17, Summer: 26 };
const WARM_PIECES = ["Coats", "Hoodies", "Sweaters"];

export function seasonFor(weather: Weather): string {
  if (weather.dressFor < 9) return "Winter";
  if (weather.dressFor < 16) return "Autumn";
  if (weather.dressFor < 23) return "Spring";
  return "Summer";
}

/** Why a piece is wrong for the day, or null when it's fine. */
export function weatherObjection(
  item: StyleItem,
  weather: Pick<Weather, "dressFor" | "rain" | "snow">,
): string | null {
  const wet = weather.snow || (weather.rain ?? 0) >= RAINY;
  if (wet && item.category === "Sandals") return "wet";
  if (wet && item.material === "Suede") return "wet";
  if (weather.dressFor < 14 && ["Shorts", "Sandals"].includes(item.category)) return "cold";
  if (weather.dressFor > 24 && WARM_PIECES.includes(item.category)) return "hot";
  if (weather.dressFor > 24 && ["Wool", "Cashmere"].includes(item.material ?? "")) return "hot";
  return null;
}

export function weatherReason(weather: Weather): string {
  const t = Math.round(weather.dressFor);
  const feel = t < 5 ? "Freezing" : t < 12 ? "Cold" : t < 18 ? "Cool" : t < 25 ? "Mild" : "Hot";
  const wet = weather.snow
    ? ", with snow"
    : (weather.rain ?? 0) >= RAINY
      ? ", and rain is likely"
      : "";
  return `${feel} today${wet}.`;
}

export function umbrella(weather: Weather): string {
  if (weather.snow) return "Snow expected";
  if (weather.rain === null) return "No rain forecast available";
  if (weather.rain >= RAINY) return "Take an umbrella";
  if (weather.rain >= 25) return "Umbrella optional";
  return "No umbrella needed";
}

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00Z`) - Date.parse(`${from.slice(0, 10)}T00:00Z`)) / 86_400_000);

export function pickToday(input: {
  items: TodayItem[];
  date: string;
  weather?: Weather | null;
  plan?: { title: string | null; item_ids: string[] } | null;
  /** How many times the person asked for another pick today. */
  swaps?: number;
}): TodayFit {
  const { items, date, weather, plan, swaps = 0 } = input;
  const owned = new Set(items.map((item) => item.id));

  const planned = plan?.item_ids.filter((id) => owned.has(id)) ?? [];
  if (planned.length)
    return {
      ids: planned,
      source: "plan",
      title: plan?.title || "Your plan",
      reasons: ["You planned this for today."],
      missing: lacking(items.filter((item) => planned.includes(item.id))),
    };

  // Leave out unsuitable and just-worn pieces, but never empty a slot: a repeat beats no trousers.
  // Coats may all be left out, because nobody needs one on a hot day.
  const excluded = new Set<string>();
  const drop = (test: (item: TodayItem) => boolean, optional: Slot[]) => {
    for (const slot of ["top", "bottom", "full", "outer", "shoes", "accessory"] as const) {
      const left = items.filter((i) => slotOf(i.category) === slot && !excluded.has(i.id));
      const out = left.filter(test);
      if (out.length < left.length || optional.includes(slot))
        out.forEach((i) => excluded.add(i.id));
    }
  };
  const season = weather ? seasonFor(weather) : currentSeason(new Date(`${date}T12:00`));
  // With no forecast, the season still rules out shorts in winter and knitwear in summer.
  const expected = weather ?? { dressFor: TYPICAL[season]!, rain: null, snow: false };
  drop((item) => weatherObjection(item, expected) !== null, ["outer", "accessory"]);
  drop((item) => {
    if (!item.last_worn_at || !["top", "full"].includes(slotOf(item.category))) return false;
    const days = daysBetween(item.last_worn_at, date);
    return days > 0 && days <= 6;
  }, []);

  const excludedSlots: Slot[] = weather && weather.dressFor >= 20 ? ["outer"] : [];
  const avoid: string[] = [];
  let pick: ReturnType<typeof generateOutfitsLocally>[number] | undefined;
  for (let turn = 0; turn <= swaps; turn++) {
    const generate = () =>
      generateOutfitsLocally({
        items,
        season,
        excludedIds: [...excluded],
        excludedSlots,
        avoid,
        count: 1,
        random: seededRandom(`${date}:${turn}`),
      })[0];
    let next = generate();
    if (!next && avoid.length) {
      avoid.length = 0; // Every combination has been offered: start over.
      next = generate();
    }
    if (!next) break;
    pick = next;
    avoid.push(outfitKey(next.ids));
  }
  if (!pick || pick.ids.length < 2) {
    // Too few clothes for a whole outfit yet: wear what there is, one piece for each place.
    const turn = (slot: Slot) => {
      const all = items.filter((i) => slotOf(i.category) === slot);
      const fitting = all.filter((i) => !excluded.has(i.id));
      const list = fitting.length || slot === "outer" || slot === "accessory" ? fitting : all;
      return list.length ? [list[swaps % list.length]!] : [];
    };
    const full = turn("full");
    const pieces = [
      ...(full.length ? full : [...turn("top"), ...turn("bottom")]),
      ...turn("shoes"),
      ...(excludedSlots.includes("outer") ? [] : turn("outer")),
      ...turn("accessory"),
    ];
    return {
      ids: pieces.map((item) => item.id),
      source: "pick",
      title: "Today's fit",
      reasons: weather ? [weatherReason(weather)] : [],
      missing: lacking(pieces),
    };
  }
  return {
    ids: pick.ids,
    source: "pick",
    title: pick.style,
    reasons: [...(weather ? [weatherReason(weather)] : []), ...pick.reasons].slice(0, 3),
    missing: pick.missing,
  };
}
