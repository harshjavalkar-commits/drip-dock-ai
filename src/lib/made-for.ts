import { ACCESSORY_CATEGORIES } from "./wardrobe.ts";
import type { FigureLook } from "./figure-look.ts";

/**
 * Who a piece is clearly made for, by its name and type. Only a default: a setting lets any clothes
 * go on any character, and each outfit can choose its own.
 */
export type MadeFor = "men" | "women";
type Piece = { name: string; category: string };

const WOMEN =
  /\b(wom[ae]n'?s?|lad(y|ies)'?s?|girl'?s?|female|blouse|camisole|bralette|halter|corset|skort|heels?|stilettos?|pumps|ballet flats|sarees?|saris?|lehengas?|choli|kurtis?|salwar|anarkali|sundress|gown)\b/i;
const MEN =
  /\b(m[ae]n'?s|men|boy'?s|boys|gents?|gentlem[ae]n'?s?|male|tuxedo|sherwani|dhoti|lungi|veshti|mundu|pathani|nehru)\b/i;

/** Null for what everyone wears, such as T-shirts and jeans: nothing is guessed there. */
export function madeFor(piece: Piece): MadeFor | null {
  const name = piece.name.replace(/’/g, "'");
  if (WOMEN.test(name)) return "women";
  if (MEN.test(name)) return "men";
  return ["Dresses", "Skirts"].includes(piece.category) ? "women" : null;
}

/** True when one outfit would put men's and women's pieces together. */
export function mixesMadeFor(pieces: Piece[]) {
  const kinds = new Set(pieces.map(madeFor));
  return kinds.has("men") && kinds.has("women");
}

/** The model these clothes are for, or null when they don't say. Bags and jewellery don't decide. */
export function modelFor(pieces: Piece[]): FigureLook["body"] | null {
  const clothes = pieces
    .filter((piece) => !ACCESSORY_CATEGORIES.includes(piece.category))
    .map(madeFor);
  const women = clothes.filter((kind) => kind === "women").length;
  const men = clothes.filter((kind) => kind === "men").length;
  return women === men ? null : women > men ? "female" : "male";
}

/** Each model starts with its own hair. A style the person picked stays. */
const USUAL_HAIR = { male: "short", female: "long" } as const;
export function withBody(look: FigureLook, body: FigureLook["body"]): FigureLook {
  if (body === look.body) return look;
  return {
    ...look,
    body,
    hair: look.hair === USUAL_HAIR[look.body] ? USUAL_HAIR[body] : look.hair,
  };
}

/** True until the person lets any clothes go on any character. */
export const followsClothes = (look: FigureLook) => look.match ?? true;

/** The character for one outfit: the chosen model first, then the clothes, then the person's own. */
export function lookFor(
  look: FigureLook,
  pieces: Piece[],
  chosen?: FigureLook["body"] | null,
): FigureLook {
  const body = chosen ?? (followsClothes(look) ? modelFor(pieces) : null) ?? look.body;
  if (body === look.body) return look;
  // Someone's own face stays on their own character. A plain one wears the rest.
  const { face: _own, ...plain } = look as FigureLook & { face?: unknown };
  return withBody(plain, body);
}
