/** The types a person is most likely to want when a suggestion is wrong. No browser access. */
const LIKELY = [
  ["T-Shirts", "Shirts", "Hoodies", "Sweaters", "Jackets", "Polos", "Coats", "Ethnic wear", "Tops"],
  ["Dresses", "Ethnic wear", "Coats"],
  ["Jeans", "Trousers", "Shorts", "Skirts"],
  ["Sneakers", "Shoes", "Formal shoes", "Boots", "Sandals"],
];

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

/** A second opinion on the type is taken only for a likely mix-up, never a shirt for shoes. */
export const mixedUp = (a: string, b: string) =>
  a !== b && LIKELY.some((types) => types.includes(a) && types.includes(b));

/** A correction to the type or colour, with the automatic name kept in step. */
export function correct<T extends { name: string; category: string; color: string | null }>(
  piece: T,
  patch: { category?: string; color?: string | null },
) {
  const automatic = piece.name === nameOf(piece.color, piece.category);
  const next = { category: piece.category, color: piece.color, ...patch };
  return automatic ? { ...patch, name: nameOf(next.color, next.category) } : patch;
}
