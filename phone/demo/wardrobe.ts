/** Made-up clothes for the demo. Pictures are drawn by pictures.mjs from the character's shapes. */
export type Sample = {
  name: string;
  category: string;
  color: string;
  pattern?: string;
  seasons?: string[];
  occasions?: string[];
  wears?: number;
};
export const SAMPLES: Sample[] = [
  { name: "Sunset tee", category: "T-Shirts", color: "Navy", pattern: "Graphic", wears: 9 },
  { name: "White tee", category: "T-Shirts", color: "White", wears: 14 },
  { name: "Breton tee", category: "T-Shirts", color: "White", pattern: "Striped", wears: 6 },
  { name: "Oxford shirt", category: "Shirts", color: "White", wears: 7 },
  { name: "Grey hoodie", category: "Hoodies", color: "Grey", wears: 11 },
  { name: "Cable knit", category: "Sweaters", color: "Cream", wears: 4 },
  { name: "Olive bomber", category: "Jackets", color: "Olive", wears: 8 },
  { name: "Camel coat", category: "Coats", color: "Beige", wears: 3 },
  { name: "Blue jeans", category: "Jeans", color: "Blue", wears: 18 },
  { name: "Black jeans", category: "Jeans", color: "Black", wears: 12 },
  { name: "Grey trousers", category: "Trousers", color: "Grey", wears: 5 },
  { name: "Navy shorts", category: "Shorts", color: "Navy", wears: 4 },
  { name: "White sneakers", category: "Sneakers", color: "White", wears: 21 },
  { name: "Brown boots", category: "Boots", color: "Brown", wears: 6 },
  { name: "Black derbies", category: "Formal shoes", color: "Black", wears: 2 },
  { name: "Navy cap", category: "Caps", color: "Navy", wears: 5 },
  { name: "Brown tote", category: "Bags", color: "Brown", wears: 3 },
];
