import type { ClothingItem } from "./wardrobe";
import { slotOf } from "./styling";
import { readRecipe, type Pixels } from "./garment-recipe";

/**
 * Turns a garment photo into what the character needs: a clean drawing of its cloth, front and
 * back (see garment-recipe.ts), and its cut (neckline, straps, sleeves, length).
 */

export type Garment = Pick<ClothingItem, "id" | "category" | "color" | "pattern"> & {
  name?: string;
};
/** Heights on the sculpted body, from the middle of the neck out to the shoulder. */
export type Cut = {
  /** Cloth reaches up to here at each step sideways. Null keeps the shape's own neckline. */
  front: number[] | null;
  back: number[] | null;
  sleeveless: boolean;
  /** Sleeves to the wrist, seen on a clean picture. */
  longSleeves?: boolean;
  /** Metres of sleeve along the upper arm. Null keeps the shape's own sleeve. */
  sleeve: number | null;
  /** Width of the trouser legs at thigh, knee and hem, compared with the shape's own. */
  legs?: [thigh: number, knee: number, hem: number];
  /** How much wider the skirt falls than the shape's own, 0 for not at all. */
  flare?: number;
  /** 0 is the shape's own length and 1 reaches the floor. */
  long: number;
};
/** `cloth` holds the front on its left half and the back on its right. Null without a cutout. */
export type Fabric = { color: string; cloth: HTMLCanvasElement | null; cut: Cut };

const NO_CUT: Cut = { front: null, back: null, sleeveless: false, sleeve: null, long: 0 };
export const STAND_IN = "stand-in";
const NAMED: Record<string, string> = {
  Black: "#262422",
  White: "#f2efe8",
  Grey: "#8d8c89",
  Navy: "#26324d",
  Blue: "#4f78ab",
  Beige: "#d3bf9f",
  Brown: "#6f4c34",
  Cream: "#efe4cd",
  Green: "#4a7a52",
  Olive: "#6b6b3f",
  Red: "#b23a34",
  Burgundy: "#6a2434",
  Pink: "#dd9fae",
  Purple: "#75559a",
  Yellow: "#e0bd4b",
  Orange: "#d5803c",
  Silver: "#bcbfc3",
  Gold: "#c9a24f",
  /** What the character wears where the wardrobe has nothing. Close to its plain undersuit. */
  [STAND_IN]: "#d8d4cc",
};
export const plainFabric = (item: Garment): Fabric => ({
  color: NAMED[item.color ?? ""] ?? "#a39b8f",
  cloth: null,
  cut: NO_CUT,
});

/** Garment category to sculpted shape. Anything not listed is only named, never drawn. */
export const SHAPES: Record<string, string> = {
  "T-Shirts": "tee",
  Tops: "tee",
  Polos: "polo",
  Shirts: "shirt",
  Sweaters: "sweater",
  Hoodies: "hoodie",
  Jackets: "jacket",
  Coats: "coat",
  Jeans: "jeans",
  Trousers: "trousers",
  Shorts: "shorts",
  Skirts: "skirt",
  Dresses: "dress",
  "Ethnic wear": "kurta",
  Sneakers: "sneakers",
  Boots: "boots",
  Shoes: "shoes",
  "Formal shoes": "shoes",
  Sandals: "sandals",
  Caps: "cap",
  Sunglasses: "sunglasses",
  Bags: "bag",
  Watches: "watch",
  Bracelets: "watch",
  Necklaces: "necklace",
  Belts: "belt",
};

/** The app has no category of its own for scarves, so there the name decides. */
export const shapeOf = (item: Garment): string | undefined =>
  SHAPES[item.category] ??
  (/\b(scarf|muffler|stole|dupatta|shawl)\b/i.test(item.name ?? "") ? "scarf" : undefined);

/** Where the garment photo sits on each shape: half-width, bottom and top. */
export const PRINT: Record<string, [half: number, bottom: number, top: number]> = {
  tank: [0.19, 0.67, 1.25],
  scoop: [0.19, 0.67, 1.25],
  slip: [0.28, 0.358, 1.25],
  gown: [0.28, 0.358, 1.25],
  tee: [0.19, 0.67, 1.25],
  polo: [0.19, 0.67, 1.25],
  shirt: [0.19, 0.655, 1.25],
  sweater: [0.2, 0.68, 1.25],
  hoodie: [0.2, 0.68, 1.27],
  jacket: [0.22, 0.69, 1.26],
  coat: [0.26, 0.385, 1.26],
  jeans: [0.19, 0.06, 0.89],
  trousers: [0.185, 0.066, 0.89],
  shorts: [0.2, 0.44, 0.89],
  skirt: [0.25, 0.44, 0.89],
  dress: [0.28, 0.358, 1.25],
  kurta: [0.22, 0.43, 1.26],
};

/**
 * How wide a leg of each shape looks at thigh, knee and hem, next to the cloth around its hips.
 * These are the proportions of an ordinary straight cut.
 */
const LEG_WIDTHS: Record<string, [thigh: number, knee: number, hem: number]> = {
  jeans: [0.58, 0.52, 0.4],
  trousers: [0.58, 0.52, 0.4],
  shorts: [0.62, 0.62, 0.62],
};

/** Steps of the neckline, and how far from the middle the last one is, in metres. */
export const CUT_STEPS = 14;
export const CUT_REACH = 0.168;
const NO_SLEEVES = /sleeveless|tank|cami|strap|halter|vest/i;
/** Necklines never go lower than this, whatever the photo suggests. */
const LOWEST = 1.085;
const WIDTH = 256;
const HEIGHT = 384;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const ramp = (a: number, b: number, v: number) => clamp((v - a) / (b - a), 0, 1);
/** Deep necklines level off towards the limit instead of being cut square. */
const modest = (t: number) => {
  const most = 1.25 - LOWEST;
  return 1.25 - most * (1 - Math.exp(-(1.25 - t) / most));
};
const middle = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;
const smooth = (values: number[], reach: number) =>
  values.map((_, i) => {
    const near = values.slice(Math.max(0, i - reach), i + reach + 1);
    return near.reduce((sum, v) => sum + v, 0) / near.length;
  });

export function readFabric(image: ImageBitmap, item: Garment, clean = false): Fabric {
  const base = shapeOf(item) ?? "";
  const area = PRINT[base];
  // Shoes and accessories only take a colour from the photo, so a small copy is enough.
  const scale = Math.min(1, (area ? 512 : 128) / Math.max(image.width, image.height));
  const w = Math.max(1, Math.round(image.width * scale));
  const h = Math.max(1, Math.round(image.height * scale));
  const source = document.createElement("canvas");
  source.width = w;
  source.height = h;
  const ctx = source.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  const solid = (x: number, y: number) => data[(y * w + x) * 4 + 3]! > 128;

  // The left and right edge of the cloth in every row
  const edges: ([number, number] | null)[] = [];
  let count = 0;
  for (let y = 0; y < h; y++) {
    let a = -1;
    let b = -1;
    for (let x = 0; x < w; x++) {
      if (!solid(x, y)) continue;
      if (a < 0) a = x;
      b = x;
      count++;
    }
    edges.push(b - a > 2 ? [a, b] : null);
  }
  // A photo that still has its background would paint the wall onto the clothes.
  if (count < 200 || count > w * h * 0.97) return plainFabric(item);
  const top = edges.findIndex(Boolean);
  const bottom = edges.length - 1 - [...edges].reverse().findIndex(Boolean);
  const tall = bottom - top + 1;
  const rows = edges.slice(top, bottom + 1);
  // Rows without cloth borrow their neighbour's edges.
  for (let i = 1; i < rows.length; i++) rows[i] ??= rows[i - 1]!;
  const wide = (i: number) => rows[i]![1] - rows[i]![0];
  const range = (from: number, to: number) =>
    Array.from({ length: Math.max(1, Math.floor((to - from) * tall)) }, (_, i) =>
      Math.min(tall - 1, Math.floor(from * tall) + i),
    );

  const slot = slotOf(item.category);
  const [half, low, high] = area ?? [0.19, 0.67, 1.25];
  // Near the middle, the shader spreads the picture a little narrower than the shape is.
  const recipe = readRecipe(
    { data, width: w, height: h },
    slot === "bottom" || slot === "full" || slot === "outer" ? slot : "top",
    (2 * half * 0.85) / (stretch(high) - stretch(low)),
  );
  if (!recipe) return plainFabric(item);
  let color = `rgb(${recipe.color.join(",")})`;
  if (!area) return { color, cloth: null, cut: NO_CUT };
  const upper = slot !== "bottom";
  /** Where long sleeves end, in rows from the top. */
  let cuff = 0;
  let waist = upper
    ? middle(range(slot === "full" ? 0.3 : 0.55, slot === "full" ? 0.5 : 0.9).map(wide))
    : middle(range(0, 0.15).map(wide));
  const cut = upper && ["tee", "dress"].includes(base) ? readCut() : { ...NO_CUT };
  if (slot === "full" && base === "dress")
    cut.long = /maxi|floor|gown|long/i.test(item.name ?? "")
      ? 1
      : ramp(
          3.3,
          4.3,
          tall /
            Math.min(
              ...range(0.08, 0.5)
                .map(wide)
                .map((v) => v || 1e9),
            ),
        );
  if (LEG_WIDTHS[base]) cut.legs = readLegs(LEG_WIDTHS[base]);
  if (base === "skirt") cut.long = ramp(1.9, 2.7, tall / Math.max(1, waist));

  if (base === "dress" || base === "skirt") cut.flare = readFlare();

  // A bodice no taller than it is wide starts at the bust, not at the shoulder,
  // unless straps lead up from it.
  const straps = cut.sleeveless && base === "dress" && strapped();
  const bust = cut.sleeveless && base === "dress" && !straps && bodice() < 1.2;
  const reach = bust ? 1.14 : high;
  const skip = Math.round(((high - reach) / (high - low)) * HEIGHT);

  /* -- The photo, flattened out so that cloth reaches from side to side, to read the neckline -- */
  const bounds = bodyEdges();
  const front = document.createElement("canvas");
  front.width = WIDTH;
  front.height = HEIGHT;
  const paint = front.getContext("2d", { willReadFrequently: true })!;
  for (let y = skip; y < HEIGHT; y++) {
    const from = ((y - skip) / (HEIGHT - skip)) * tall;
    const [a, b] = bounds[Math.min(tall - 1, Math.floor(from))]!;
    // Source rows are taken a little thick, so no seams show between them.
    paint.drawImage(
      source,
      a,
      top + from,
      b - a,
      Math.max(1, tall / (HEIGHT - skip)),
      0,
      y,
      WIDTH,
      1,
    );
  }
  readNeck();

  /* -- The cloth, drawn clean -- */
  const cloth = document.createElement("canvas");
  cloth.width = WIDTH * 2;
  cloth.height = HEIGHT;
  const sheet = cloth.getContext("2d")!;
  if (clean) color = frontColor() ?? color;
  sheet.fillStyle = color;
  sheet.fillRect(0, 0, WIDTH * 2, HEIGHT);
  // A print starts below the neckline, as it does on the real piece.
  const neck = cut.front ? Math.min(...cut.front.slice(0, 7)) : high - 0.06;
  const space = (high - neck) / (high - low) + 0.02;
  const down = recipe.print ? Math.max(0, space - recipe.print) * HEIGHT : 0;
  // A clean picture has no folds or hands in it, so the front is the picture itself.
  if (clean) {
    straightHem();
    sheet.drawImage(front, 0, 0);
  } else sheet.drawImage(toCanvas(recipe.front), 0, skip + down, WIDTH, HEIGHT - skip);
  sheet.fillRect(WIDTH, 0, WIDTH, HEIGHT);
  // A plain back is already filled in the same colour as the sleeves and the front.
  if (!clean || recipe.kind === "stripes" || recipe.kind === "pattern")
    sheet.drawImage(toCanvas(recipe.back), WIDTH, skip, WIDTH, HEIGHT - skip);
  const sash = slot === "full" && recipe.kind !== "pattern" ? readSash() : null;
  if (sash) {
    // All the way round, because a belt doesn't stop at the sides.
    const at = (row: number) => skip + (row / tall) * (HEIGHT - skip);
    sheet.fillStyle = sash.color;
    sheet.fillRect(0, at(sash.from), WIDTH * 2, at(sash.to + 1) - at(sash.from));
  }
  return { color, cloth, cut };

  /**
   * The cloth colour as the picture shows it. The recipe's own is measured to undo the shadows of a
   * photo, which would make sleeves, collar and back brighter than the front here.
   */
  function frontColor() {
    const { data: pixels } = paint.getImageData(0, 0, WIDTH, HEIGHT);
    const sum = [0, 0, 0];
    let n = 0;
    for (let i = 0; i < pixels.length; i += 16) {
      if (pixels[i + 3]! < 250) continue;
      const off = [0, 1, 2].reduce((d, k) => d + Math.abs(pixels[i + k]! - recipe!.color[k]!), 0);
      if (off > 90) continue; // Prints, buttons and trims
      for (let k = 0; k < 3; k++) sum[k]! += pixels[i + k]!;
      n++;
    }
    return n > 500 ? `rgb(${sum.map((v) => Math.round(v / n)).join(",")})` : null;
  }

  /** Stretches the last part of every column down to the hem, which is straight on the shape. */
  function straightHem() {
    const { data: pixels } = paint.getImageData(0, 0, WIDTH, HEIGHT);
    const from = Math.round(HEIGHT * 0.7);
    const copy = document.createElement("canvas");
    copy.width = WIDTH;
    copy.height = HEIGHT;
    copy.getContext("2d")!.drawImage(front, 0, 0);
    for (let x = 0; x < WIDTH; x++) {
      let end = HEIGHT;
      while (end > from && pixels[((end - 1) * WIDTH + x) * 4 + 3]! < 250) end--;
      if (end < HEIGHT && end > from + 20)
        paint.drawImage(copy, x, from, 1, end - from, x, from, 1, HEIGHT - from);
    }
  }

  /** Sleeves stick out past the body. Their depth in the photo gives their length. */
  function readCut(): Cut {
    const arms = clean ? readArms() : null;
    if (arms) return arms;
    const sleeved = range(0.04, 0.5).filter((i) => wide(i) > waist * 1.13);
    const named = NO_SLEEVES.test(item.name ?? "");
    if (named || sleeved.length < tall * 0.06) return { ...NO_CUT, sleeveless: true };
    const depth = sleeved[sleeved.length - 1]! / tall;
    const drop = depth * (high - low) - (high - 1.15);
    return { ...NO_CUT, sleeve: depth < 0.3 ? clamp(drop, 0.045, 0.12) : null };
  }

  /**
   * Laid flat in a clean picture, sleeves end in a sudden step to the width of the body. Long ones
   * reach almost as far down as the body is wide.
   */
  function readArms(): Cut | null {
    const step = Math.max(2, Math.round(tall * 0.03));
    const end = range(0.25, 0.88)
      .filter((i) => wide(i + step) < wide(i) * 0.85)
      .pop();
    if (end === undefined) return null;
    const body = wide(end + step);
    if (end < body * 0.85) return null;
    waist = body;
    cuff = end + step;
    return { ...NO_CUT, longSleeves: true };
  }

  /** Cloth in a row without the gap between the legs, compared with a straight cut. */
  function readLegs([thigh, knee, hem]: [number, number, number]): Cut["legs"] {
    const cloth = (from: number, to: number) =>
      middle(
        range(from, to).map((y) => {
          let n = 0;
          for (let x = 0; x < w; x++) if (solid(x, top + y)) n++;
          return n;
        }),
      );
    // Halfway between waistband and hips: elastic gathers the one, and a loose cut widens the other.
    const body = (cloth(0.02, 0.08) + cloth(0.25, 0.31)) / 2;
    const width = (from: number, to: number, usual: number) =>
      clamp(cloth(from, to) / 2 / Math.max(1, body) / usual, 0.95, 1.7);
    if (base === "shorts") {
      const end = width(0.8, 0.9, hem);
      return [width(0.6, 0.7, thigh), end, end];
    }
    // The figure is short and broad, so a cut wider than usual has to be drawn wider still to read
    // as wide. The whole leg follows from thigh to hem, or wide trousers would look like flares.
    const show = (k: number) => (k > 1 ? 1 + (k - 1) * 1.85 : k);
    const end = show(width(0.82, 0.92, hem));
    const middling = Math.max(show(width(0.52, 0.64, knee)), 1 + (end - 1) * 0.85);
    const upper = Math.max(width(0.36, 0.44, thigh), 1 + (middling - 1) * 0.75);
    return [upper, middling, end];
  }

  /** Two strips of cloth at the top with nothing between them */
  function strapped() {
    const open = range(0.01, 0.1).filter((i) => {
      const [a, b] = rows[i]!;
      const at = (part: number) => solid(Math.round(a + (b - a) * part), top + i);
      return !at(0.5) && !at(0.42) && !at(0.58) && wide(i) > waist * 0.3;
    });
    return open.length > tall * 0.04;
  }

  /** How far the hem of a dress or skirt spreads, next to the shape's own. */
  function readFlare() {
    const narrow = Math.min(...(base === "skirt" ? range(0, 0.15) : range(0.08, 0.5)).map(wide));
    const spread = middle(range(0.9, 0.97).map(wide)) / Math.max(1, narrow);
    // Never narrower than the shape's own, which already lies close to the legs.
    return clamp(spread / (base === "skirt" ? 1.53 : 1.78) - 1, 0, 0.32);
  }

  /** A belt or sash: a narrow stripe of another colour, from side to side around the waist. */
  function readSash(): { from: number; to: number; color: string } | null {
    const usual = recipe!.color;
    const stripe = (i: number): number[] | null => {
      const [a, b] = rows[i]!;
      const sum = [0, 0, 0];
      let other = 0;
      let all = 0;
      for (let x = Math.round(a + (b - a) * 0.12); x < b - (b - a) * 0.12; x++) {
        const at = ((top + i) * w + x) * 4;
        all++;
        if ([0, 1, 2].reduce((d, k) => d + Math.abs(data[at + k]! - usual[k]!), 0) < 100) continue;
        for (let k = 0; k < 3; k++) sum[k]! += data[at + k]!;
        other++;
      }
      return other > all * 0.85 ? sum.map((v) => v / other) : null;
    };
    let run: number[][] = [];
    for (const i of range(0.2, 0.6)) {
      const color = stripe(i);
      if (color) {
        run.push(color);
        continue;
      }
      if (run.length >= Math.max(3, tall * 0.012) && run.length <= tall * 0.12) {
        const mid = run[run.length >> 1]!;
        return { from: i - run.length, to: i - 1, color: `rgb(${mid.map(Math.round).join(",")})` };
      }
      run = [];
    }
    return null;
  }

  /** Height of a dress above its waist, compared with its width there. */
  function bodice() {
    const narrow = Math.min(...range(0.04, 0.4).map(wide));
    const flare = range(0.06, 0.6).find((i) => wide(i) > narrow * 1.14);
    return (flare ?? tall) / Math.max(1, narrow);
  }

  /** Steps over see-through edges, such as a net overlay, where another colour shines in. */
  function core([a, b]: [number, number], y: number): [number, number] {
    const warmth = (from: number, to: number) => {
      let sum = 0;
      for (let x = Math.round(from); x < to; x++) {
        const i = ((top + y) * w + x) * 4;
        sum += data[i]! - data[i + 2]!;
      }
      return sum / Math.max(1, to - from);
    };
    const size = b - a;
    const step = Math.max(4, size * 0.05);
    const usual = warmth(a + size * 0.3, b - size * 0.3);
    let left = a;
    let right = b;
    while (left < a + size * 0.25 && Math.abs(warmth(left, left + step) - usual) > 22) left += step;
    while (right > b - size * 0.25 && Math.abs(warmth(right - step, right) - usual) > 22)
      right -= step;
    return [left, right];
  }

  /** Which part of each row covers the body. */
  function bodyEdges(): [number, number][] {
    const inset = (a: number, b: number): [number, number] => {
      // The rim of a cutout is often tinted by the background.
      const by = slot === "full" ? (b - a) * 0.05 : Math.min(3, (b - a) * 0.03);
      return [a + by, b + 1 - by];
    };
    if (slot === "bottom" || slot === "full") {
      const from = slot === "full" ? Math.floor(tall * (bust ? 0.05 : 0.27)) : 0;
      const solidRows = slot === "full" ? rows.map((r, y) => core(r!, y)) : rows;
      const steady = (side: 0 | 1) => {
        const line = solidRows.map((r, i) => (i < from ? solidRows[from]! : r)![side]);
        const near = Math.ceil(tall * (slot === "full" ? 0.05 : 0.02));
        if (slot !== "full") return smooth(line, near);
        // The narrowest edge nearby: a flap or a notch must not make the cloth wobble.
        const tight = line.map((_, i) => {
          const part = line.slice(Math.max(0, i - near), i + near + 1);
          return side ? Math.min(...part) : Math.max(...part);
        });
        return smooth(tight, near);
      };
      const left = steady(0);
      const right = steady(1);
      // A curved hem is narrower at the bottom than the cloth above it. Following it there would
      // bend the folds inwards.
      if (clean)
        for (let i = Math.ceil(tall * 0.75); i < tall; i++) {
          left[i] = Math.min(left[i]!, left[i - 1]!);
          right[i] = Math.max(right[i]!, right[i - 1]!);
        }
      return left.map((a, i) => {
        // Above the waist, a dress's sleeves are left out.
        const spare =
          slot === "full" && i < Math.max(tall * 0.45, cuff)
            ? Math.max(0, right[i]! - a - waist * 1.25) / 2
            : 0;
        return inset(a + spare, right[i]! - spare);
      });
    }
    // Sleeves stick out sideways in a flat photo. The hem shows how wide the body really is.
    const hems = range(0.8, 1).map((i) => rows[i]!);
    hems.sort((a, b) => a[1] - a[0] - (b[1] - b[0]));
    const typical = hems[hems.length >> 1]!;
    let [a, b] = typical;
    const least = Math.min(...rows.map((r) => r![0]));
    const most = Math.max(...rows.map((r) => r![1]));
    if (b - a < (most - least) * 0.25) [a, b] = [least, most];
    // The figure is narrower than a garment laid flat. Crop the sides instead of squeezing the
    // photo, or a round print turns into an oval. 1.2: part of the front curves to the sides.
    const width = (tall * 2 * half * 1.4) / (stretch(high) - stretch(low));
    const spare = Math.max(0, (b - a - width) / 2);
    return rows.map(() => inset(a + spare, b - spare));
  }

  /** Reads the neckline and straps from where the cloth begins in each column. */
  function readNeck() {
    if (!["tee", "dress"].includes(base)) return;
    const pixels = paint.getImageData(0, 0, WIDTH, HEIGHT).data;
    // The picture is as wide as the skirt. Straps run over the shoulders, inside the armholes.
    const across = straps ? 0.135 : half;
    const begins = (x: number) => {
      for (let y = 0; y < HEIGHT; y++) if (pixels[(y * WIDTH + x) * 4 + 3]! > 128) return y;
      return HEIGHT;
    };
    const tops = Array.from({ length: CUT_STEPS }, (_, i) => {
      const out = ((i + 0.5) / CUT_STEPS) * CUT_REACH;
      // Both sides count, and the higher one wins: a hole in the cutout is not a neckline.
      const at = [-2, 0, 2].flatMap((d) =>
        [-1, 1].map((s) =>
          begins(
            clamp(Math.round(WIDTH / 2 + ((s * out) / across) * (WIDTH / 2) + d), 0, WIDTH - 1),
          ),
        ),
      );
      return high - (Math.min(...at) / HEIGHT) * (high - low);
    });
    if (bust) {
      cut.front = smooth(smooth(tops, 1), 1).map((t) => clamp(t, 1.06, reach));
      cut.back = tops.map(() => 1.105);
      return;
    }
    const peak = tops.indexOf(Math.max(...tops));
    const flat = tops[0]! > high - 0.03;
    if (cut.sleeveless && flat && tops.slice(0, 9).every((t) => t > high - 0.05)) {
      if (/strapless|bandeau|tube top/i.test(item.name ?? "")) {
        cut.front = tops.map((_, i) => 1.125 - (i / CUT_STEPS) * 0.02);
        cut.back = tops.map(() => 1.115);
      } else if (
        !NO_SLEEVES.test(item.name ?? "") &&
        middle(range(0, 0.06).map(wide)) > waist * 0.72
      )
        // A straight top edge as wide as the body is far more often background left around a
        // sleeved top than a strapless one, so only the name makes a garment strapless.
        cut.sleeveless = false;
      return;
    }
    if (!cut.sleeveless && tops[0]! > 1.185) return; // An ordinary round neck
    let line = tops.map((t, i) => (i > peak && !cut.sleeveless ? 1.4 : t));
    line = smooth(line, 1).map((t, i) =>
      // Straps go over the shoulder without a break.
      Math.abs(i - peak) <= 1 || t > high - 0.02 ? 1.4 : modest(t),
    );
    cut.front = line;
    cut.back = line.map((t, i) => (i < peak && t < 1.3 ? t + (1.2 - t) * 0.6 : t));
  }
}

function toCanvas({ data, width, height }: Pixels) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  const image = ctx.createImageData(width, height);
  image.data.set(data);
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/**
 * The shapes are sculpted at doll proportions. Legs and trunk are lengthened when drawn and the
 * head is made smaller, which gives clothes the length they need to hang properly.
 */
export const LEGS_BY = 0.15;
export const TRUNK_BY = 0.035;
/** The same as `stretch` in the vertex shader. */
const stretch = (y: number) => y + LEGS_BY * ramp(0.13, 0.68, y) + TRUNK_BY * ramp(0.72, 1.2, y);
