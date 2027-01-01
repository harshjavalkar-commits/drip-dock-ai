import type { ClothingItem } from "./wardrobe";
import { slotOf } from "./styling";

/**
 * Turns a garment photo into what the character needs: a picture that covers the whole piece,
 * front and back, and the cut of the piece (neckline, straps, sleeves, length).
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
  /** Metres of sleeve along the upper arm. Null keeps the shape's own sleeve. */
  sleeve: number | null;
  /** 0 is the shape's own length and 1 reaches the floor. */
  long: number;
};
/** `cloth` holds the front on its left half and the back on its right. Null without a cutout. */
export type Fabric = { color: string; cloth: HTMLCanvasElement | null; cut: Cut };

const NO_CUT: Cut = { front: null, back: null, sleeveless: false, sleeve: null, long: 0 };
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

/** Where the garment photo sits on each shape: half-width, bottom and top. */
export const PRINT: Record<string, [half: number, bottom: number, top: number]> = {
  tank: [0.19, 0.67, 1.25],
  scoop: [0.19, 0.67, 1.25],
  slip: [0.28, 0.358, 1.25],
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

/** Steps of the neckline, and how far from the middle the last one is, in metres. */
export const CUT_STEPS = 14;
export const CUT_REACH = 0.168;
/** Necklines never go lower than this, whatever the photo suggests. */
const LOWEST = 1.085;
const WIDTH = 256;
const HEIGHT = 384;
const REPEATS = ["Striped", "Checked", "Plaid", "Floral", "Camo", "Textured"];

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const ramp = (a: number, b: number, v: number) => clamp((v - a) / (b - a), 0, 1);
const middle = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;
const smooth = (values: number[], reach: number) =>
  values.map((_, i) => {
    const near = values.slice(Math.max(0, i - reach), i + reach + 1);
    return near.reduce((sum, v) => sum + v, 0) / near.length;
  });

export function readFabric(image: ImageBitmap, item: Garment): Fabric {
  const scale = Math.min(1, 512 / Math.max(image.width, image.height));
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
  const buckets = new Map<number, [number, number, number, number]>();
  for (let y = 0; y < h; y++) {
    let a = -1;
    let b = -1;
    for (let x = 0; x < w; x++) {
      if (!solid(x, y)) continue;
      if (a < 0) a = x;
      b = x;
      count++;
      const i = (y * w + x) * 4;
      const key = ((data[i]! >> 5) << 6) | ((data[i + 1]! >> 5) << 3) | (data[i + 2]! >> 5);
      const bucket = buckets.get(key) ?? [0, 0, 0, 0];
      bucket[0] += data[i]!;
      bucket[1] += data[i + 1]!;
      bucket[2] += data[i + 2]!;
      bucket[3]++;
      buckets.set(key, bucket);
    }
    edges.push(b - a > 2 ? [a, b] : null);
  }
  // A photo that still has its background would paint the wall onto the clothes.
  if (count < 200 || count > w * h * 0.97) return plainFabric(item);
  const main = [...buckets.values()].sort((a, b) => b[3] - a[3])[0]!;
  const color = `rgb(${main
    .slice(0, 3)
    .map((v) => Math.round(v / main[3]))
    .join(",")})`;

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
  const base = SHAPES[item.category] ?? "";
  const area = PRINT[base];
  if (!area) return { color, cloth: null, cut: NO_CUT };
  const [half, low, high] = area;
  const upper = slot !== "bottom";
  const waist = upper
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
  if (base === "skirt") cut.long = ramp(1.9, 2.7, tall / Math.max(1, waist));

  // A bodice no taller than it is wide starts at the bust, not at the shoulder.
  const bust = cut.sleeveless && base === "dress" && bodice() < 1.2;
  const reach = bust ? 1.14 : high;
  const skip = Math.round(((high - reach) / (high - low)) * HEIGHT);

  /* -- The front, flattened out so that cloth reaches from side to side in every row -- */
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
  const photo = paint.getImageData(0, 0, WIDTH, HEIGHT);
  const sound = soften(photo.data);
  paint.putImageData(photo, 0, 0);
  const allOver = REPEATS.includes(item.pattern ?? "");
  const patch = findPatch(photo.data, sound, allOver);

  /* -- The back: the same cloth where the pattern covers everything, or a plain part of it -- */
  const cloth = document.createElement("canvas");
  cloth.width = WIDTH * 2;
  cloth.height = HEIGHT;
  const sheet = cloth.getContext("2d")!;
  sheet.fillStyle = patch?.color ?? color;
  sheet.fillRect(0, 0, WIDTH * 2, HEIGHT);
  // A worn piece narrows at the waist and opens at the neck. The same cloth continues there.
  if (patch) tile(0, patch.everywhere ? 1 : 0.6);
  sheet.drawImage(front, 0, 0);
  if (patch?.everywhere || slot === "bottom")
    sheet.drawImage(cloth, 0, 0, WIDTH, HEIGHT, WIDTH, 0, WIDTH, HEIGHT);
  // At half strength its folds don't visibly repeat.
  else if (patch) tile(WIDTH, 0.45);
  return { color, cloth, cut };

  /** Repeats the patch in mirror image, in step with where it was cut from. */
  function tile(left: number, strength: number) {
    const { x, y, w: pw, h: ph } = patch!;
    sheet.save();
    sheet.beginPath();
    sheet.rect(left, 0, WIDTH, HEIGHT);
    sheet.clip();
    sheet.globalAlpha = strength;
    for (let row = -Math.ceil(y / ph); y + row * ph < HEIGHT; row++)
      for (let col = -Math.ceil(x / pw); x + col * pw < WIDTH; col++) {
        sheet.save();
        const flipX = col & 1;
        const flipY = row & 1;
        sheet.translate(left + x + (col + flipX) * pw, y + (row + flipY) * ph);
        sheet.scale(flipX ? -1 : 1, flipY ? -1 : 1);
        sheet.drawImage(front, x, y, pw, ph, 0, 0, pw, ph);
        sheet.restore();
      }
    sheet.restore();
  }

  /** Sleeves stick out past the body. Their depth in the photo gives their length. */
  function readCut(): Cut {
    const sleeved = range(0.04, 0.5).filter((i) => wide(i) > waist * 1.13);
    const named = /sleeveless|tank|cami|strap|halter|vest/i.test(item.name ?? "");
    if (named || sleeved.length < tall * 0.06) return { ...NO_CUT, sleeveless: true };
    const depth = sleeved[sleeved.length - 1]! / tall;
    const drop = depth * (high - low) - (high - 1.15);
    return { ...NO_CUT, sleeve: depth < 0.3 ? clamp(drop, 0.045, 0.12) : null };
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
      return left.map((a, i) => {
        // Above the waist, sleeves are left out.
        const spare = i < tall * 0.45 ? Math.max(0, right[i]! - a - waist * 1.25) / 2 : 0;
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
    const begins = (x: number) => {
      for (let y = 0; y < HEIGHT; y++) if (pixels[(y * WIDTH + x) * 4 + 3]! > 128) return y;
      return HEIGHT;
    };
    const tops = Array.from({ length: CUT_STEPS }, (_, i) => {
      const out = ((i + 0.5) / CUT_STEPS) * CUT_REACH;
      // Both sides count, and the higher one wins: a hole in the cutout is not a neckline.
      const at = [-2, 0, 2].flatMap((d) =>
        [-1, 1].map((s) =>
          begins(clamp(Math.round(WIDTH / 2 + ((s * out) / half) * (WIDTH / 2) + d), 0, WIDTH - 1)),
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
      // A straight top edge as wide as the body: no straps at all.
      const edge = middle(range(0, 0.06).map(wide)) > waist * 0.72;
      if (edge || /strapless|bandeau/i.test(item.name ?? "")) {
        cut.front = tops.map((_, i) => 1.125 - (i / CUT_STEPS) * 0.02);
        cut.back = tops.map(() => 1.115);
      }
      return;
    }
    if (!cut.sleeveless && tops[0]! > 1.185) return; // An ordinary round neck
    let line = tops.map((t, i) => (i > peak && !cut.sleeveless ? 1.4 : t));
    line = smooth(line, 1).map((t, i) =>
      // Straps go over the shoulder without a break.
      Math.abs(i - peak) <= 1 || t > high - 0.02 ? 1.4 : Math.max(LOWEST, t),
    );
    cut.front = line;
    cut.back = line.map((t, i) => (i < peak && t < 1.3 ? t + (1.2 - t) * 0.6 : t));
  }
}

/**
 * Fades out the rim of the cutout, which is often tinted by the background. Returns a running
 * count of pixels that are fully cloth, to test whole rectangles quickly.
 */
function soften(data: Uint8ClampedArray) {
  const RIM = 4;
  const FADE = 6;
  const depth = new Uint8Array(WIDTH * HEIGHT);
  const at = (x: number, y: number) =>
    x < 0 || x >= WIDTH ? 99 : y < 0 || y >= HEIGHT ? 99 : depth[y * WIDTH + x]!;
  for (let i = 0; i < depth.length; i++) depth[i] = data[i * 4 + 3]! > 200 ? 99 : 0;
  // Distance to the nearest gap, in two sweeps
  for (let y = 0; y < HEIGHT; y++)
    for (let x = 0; x < WIDTH; x++)
      depth[y * WIDTH + x] = Math.min(at(x, y), at(x - 1, y) + 1, at(x, y - 1) + 1);
  for (let y = HEIGHT - 1; y >= 0; y--)
    for (let x = WIDTH - 1; x >= 0; x--)
      depth[y * WIDTH + x] = Math.min(at(x, y), at(x + 1, y) + 1, at(x, y + 1) + 1);
  const sound = new Uint32Array((WIDTH + 1) * (HEIGHT + 1));
  for (let y = 0; y < HEIGHT; y++)
    for (let x = 0; x < WIDTH; x++) {
      const i = y * WIDTH + x;
      data[i * 4 + 3] = 255 * ramp(RIM, RIM + FADE, depth[i]!);
      sound[(y + 1) * (WIDTH + 1) + x + 1] =
        (depth[i]! >= RIM + FADE ? 1 : 0) +
        sound[y * (WIDTH + 1) + x + 1]! +
        sound[(y + 1) * (WIDTH + 1) + x]! -
        sound[y * (WIDTH + 1) + x]!;
    }
  return sound;
}

/**
 * Finds a piece of clean cloth to continue the garment with: a large one where the pattern is
 * everywhere, or the plainest one, so that a print on the chest isn't repeated.
 */
function findPatch(data: Uint8ClampedArray, sound: Uint32Array, allOver: boolean) {
  const clean = (x: number, y: number, w: number, h: number) => {
    const c = (i: number, j: number) => sound[j * (WIDTH + 1) + i]!;
    return c(x + w, y + h) - c(x, y + h) - c(x + w, y) + c(x, y) >= w * h;
  };
  const patches = (share: number, rise: number) => {
    const w = Math.round(WIDTH * share);
    const h = Math.round(HEIGHT * rise);
    const found = [];
    for (let y = 0; y + h <= HEIGHT; y += 12)
      for (let x = 0; x + w <= WIDTH; x += 10) {
        if (!clean(x, y, w, h)) continue;
        const sum = [0, 0, 0];
        let squares = 0;
        let n = 0;
        for (let j = y; j < y + h; j += 3)
          for (let i = x; i < x + w; i += 3) {
            for (let c = 0; c < 3; c++) {
              const v = data[(j * WIDTH + i) * 4 + c]!;
              sum[c]! += v;
              squares += v * v;
            }
            n++;
          }
        const mean = sum.map((v) => v / n);
        const flat = mean.reduce((total, v) => total + v * v, 0);
        const spread = Math.sqrt(Math.max(0, squares / n - flat));
        found.push({ x, y, w, h, spread, color: `rgb(${mean.map(Math.round).join(",")})` });
      }
    return found.sort((a, b) => a.spread - b.spread);
  };
  for (const size of [0.3, 0.2, 0.12]) {
    const small = patches(size, size * 0.57);
    if (!small.length) continue;
    const calm = small[0]!;
    const usual = small[small.length >> 1]!;
    const everywhere = allOver || (calm.spread > 22 && calm.spread > usual.spread * 0.45);
    if (everywhere)
      for (const share of [0.8, 0.65, 0.5, 0.4]) {
        const large = patches(share, share * 0.6);
        if (large.length) return { ...large[large.length >> 1]!, everywhere };
      }
    return { ...(everywhere ? usual : calm), everywhere };
  }
  return null;
}

/**
 * The shapes are sculpted at doll proportions. Legs and trunk are lengthened when drawn and the
 * head is made smaller, which gives clothes the length they need to hang properly.
 */
export const LEGS_BY = 0.15;
export const TRUNK_BY = 0.035;
/** The same as `stretch` in the vertex shader. */
const stretch = (y: number) => y + LEGS_BY * ramp(0.13, 0.68, y) + TRUNK_BY * ramp(0.72, 1.2, y);
