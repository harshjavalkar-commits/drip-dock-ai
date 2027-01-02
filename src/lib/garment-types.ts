/** The types a person is most likely to want when a suggestion is wrong. No browser access. */
const LIKELY = [
  ["T-Shirts", "Shirts", "Hoodies", "Sweaters", "Jackets", "Polos", "Coats", "Ethnic wear", "Tops"],
  ["Dresses", "Ethnic wear", "Coats"],
  ["Jeans", "Trousers", "Shorts", "Skirts"],
  ["Sneakers", "Shoes", "Formal shoes", "Boots", "Sandals"],
];

/** Offered when nothing is known yet. Every other type is under More. */
export const COMMON = ["T-Shirts", "Shirts", "Dresses", "Skirts", "Jackets"];

/** Up to five types shown as pictures. The current one is always among them. */
export function typeChoices(suggested: string, current: string): string[] {
  const group = LIKELY.find((types) => types.includes(suggested)) ?? [];
  const choices = group.slice(0, 5);
  for (const type of [suggested, current])
    if (!choices.includes(type)) {
      if (choices.length >= 5) choices.pop();
      choices.unshift(type);
    }
  return choices;
}

const SINGULAR: Record<string, string> = {
  "T-Shirts": "T-shirt",
  Tops: "top",
  "Ethnic wear": "ethnic wear",
  Jeans: "jeans",
  Trousers: "trousers",
  Shorts: "shorts",
  Dresses: "dress",
  Shoes: "shoes",
  "Formal shoes": "formal shoes",
  Sneakers: "sneakers",
  Boots: "boots",
  Sandals: "sandals",
  Jewellery: "jewellery",
  Watches: "watch",
  Sunglasses: "sunglasses",
  "Other accessories": "accessory",
};

/** "Black hoodie": the name a piece gets until the person types their own. */
export function nameOf(color: string | null, category: string) {
  const noun = SINGULAR[category] ?? category.toLowerCase().replace(/s$/, "");
  const text = color && color !== "Multi" ? `${color} ${noun}` : noun;
  return text[0]!.toUpperCase() + text.slice(1);
}

const NOUNS: [RegExp, string][] = [
  [/\b(t-?\s?shirt|tee)s?\b/gi, "T-Shirts"],
  [/\bpolos?\b/gi, "Polos"],
  [/(?<!\bt-?\s?|\bsweat|\bpolo )\bshirts?\b/gi, "Shirts"],
  [/\b(hoodie|hooded sweatshirt)s?\b/gi, "Hoodies"],
  [/\b(sweater|jumper|pullover|cardigan|sweatshirt)s?\b/gi, "Sweaters"],
  [/\b(jacket|blazer)s?\b/gi, "Jackets"],
  [/\b(coat|parka)s?\b/gi, "Coats"],
  [/\bjeans\b/gi, "Jeans"],
  [/\b(trousers|pants|chinos|joggers|slacks|leggings)\b/gi, "Trousers"],
  [/\bshorts\b/gi, "Shorts"],
  [/\bskirts?\b/gi, "Skirts"],
  [/\b(dress|gown)\b/gi, "Dresses"],
  [/\b(kurta|kurti|saree|sari|sherwani|salwar|lehenga)\b/gi, "Ethnic wear"],
  [/\b(sneakers|trainers)\b/gi, "Sneakers"],
  [/\bboots\b/gi, "Boots"],
  [/\b(sandals|slides|flip[- ]flops|chappals)\b/gi, "Sandals"],
  [/\b(loafers|oxfords|brogues)\b/gi, "Formal shoes"],
  [/\bwatch(es)?\b/gi, "Watches"],
  [/\brings?\b/gi, "Rings"],
  [/\b(bracelet|bangle)s?\b/gi, "Bracelets"],
  [/\bnecklaces?\b/gi, "Necklaces"],
  [/\bearrings?\b/gi, "Jewellery"],
  [/\bsunglasses\b/gi, "Sunglasses"],
  [/\b(caps?|hats?|beanies?)$/gi, "Caps"],
  [/\b(bag|tote|handbag|backpack|purse)s?\b/gi, "Bags"],
  [/\bbelts?$/gi, "Belts"],
  [/\b(scar(f|ves)|shawls?|stoles?|dupattas?|mufflers?|ties?|gloves)$/gi, "Other accessories"],
];
/** The type that a name states. The last word counts: a "shirt dress" is a dress. */
export function typeInName(name: string): string | null {
  let last = -1;
  let found: string | null = null;
  for (const [noun, type] of NOUNS)
    for (const match of name.matchAll(noun))
      if (match.index > last) [last, found] = [match.index, type];
  return found;
}

/**
 * What to make of the AI's look at a piece. Of a piece that lies flat only the outline was known,
 * so the AI decides. On a person the finder knows which part of the body was covered: there only a
 * likely mix-up is corrected, and anything else is left for the person to check.
 */
export function settleType(
  piece: { name: string; category: string; laidOut?: boolean; color?: string | null },
  seen: { name: string; type: string | null },
) {
  const type = typeInName(seen.name) ?? seen.type;
  if (type && (type === piece.category || piece.laidOut || mixedUp(piece.category, type)))
    return { name: seen.name || nameOf(piece.color ?? null, type), category: type, unsure: false };
  return { name: piece.name, category: piece.category, unsure: true };
}

const mixedUp = (a: string, b: string) =>
  a !== b && LIKELY.some((types) => types.includes(a) && types.includes(b));

/** A correction to the type or colour, with the automatic name kept in step. */
export function correct<T extends { name: string; category: string; color: string | null }>(
  piece: T,
  patch: { category?: string; color?: string | null },
) {
  const automatic = !piece.name || piece.name === nameOf(piece.color, piece.category);
  const next = { category: piece.category, color: piece.color, ...patch };
  return automatic ? { ...patch, name: nameOf(next.color, next.category) } : patch;
}

/** Labels that fit a narrow button. */
const SHORT: Record<string, string> = {
  "T-Shirts": "T-shirt",
  Shirts: "Shirt",
  Polos: "Polo",
  Hoodies: "Hoodie",
  Sweaters: "Sweater",
  Jackets: "Jacket",
  Coats: "Coat",
  Tops: "Top",
  "Ethnic wear": "Ethnic",
  Skirts: "Skirt",
  Dresses: "Dress",
  "Formal shoes": "Formal",
  Rings: "Ring",
  Bracelets: "Bracelet",
  Necklaces: "Necklace",
  Caps: "Cap",
  Bags: "Bag",
  Belts: "Belt",
  "Other accessories": "Other",
};
export const shortType = (type: string) => SHORT[type] ?? type;
