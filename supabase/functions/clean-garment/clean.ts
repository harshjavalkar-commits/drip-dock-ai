/**
 * Turns a rough garment cutout into a shop-style picture with two models on Cloudflare Workers AI.
 * A small vision model first says what the piece is, and the picture model then redraws it. Without
 * that description, colour and type alone gave a sleeveless shirt sleeves.
 */
export const LOOKS = "@cf/google/gemma-4-26b-a4b-it";
export const DRAWS = "@cf/black-forest-labs/flux-2-klein-4b";

/** The app's own names, so an answer can be used as it is. A test keeps them in step. */
export const TYPES = [
  "T-Shirts",
  "Shirts",
  "Polos",
  "Tops",
  "Hoodies",
  "Jackets",
  "Coats",
  "Sweaters",
  "Jeans",
  "Trousers",
  "Shorts",
  "Skirts",
  "Dresses",
  "Ethnic wear",
  "Shoes",
  "Formal shoes",
  "Sneakers",
  "Boots",
  "Sandals",
  "Watches",
  "Rings",
  "Bracelets",
  "Necklaces",
  "Jewellery",
  "Sunglasses",
  "Caps",
  "Bags",
  "Belts",
  "Other accessories",
];

export type Hint = { type: string; color: string | null };
export type Seen = {
  name: string;
  type: string | null;
  /** Another type it could be, when the picture doesn't settle it. */
  second?: string | null;
  description: string;
};

const words = (value: unknown, most: number) =>
  typeof value === "string"
    ? value
        .replace(/[^\p{L}\p{N} ,.'&/()-]/gu, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, most)
    : "";

const RULES = [
  "a kurta, kurti, saree or sherwani is Ethnic wear",
  "one piece that reaches over the thighs is Dresses",
  "an open-front layer is Coats when its hem hangs clearly lower than the ends of its sleeves, and Jackets when it stops near the sleeve ends or above",
  "a piece with a waistband but no neckline or armholes is a skirt, shorts or trousers, and trousers show two legs",
  "open footwear made of straps, or that shows where the toes go, is Sandals: so are two flat soles or ovals with a strip across each",
  "a hoop with a stone or setting is Rings, and a plain or wide hoop, cuff or chain for the wrist is Bracelets",
  "a chain or thin loop with a pendant, drop or charm hanging from its lowest point is Necklaces",
  "earrings are Jewellery",
  "any hat is Caps",
  "a scarf, shawl, tie or pair of gloves is Other accessories: a long strip of cloth, often with fringed ends, is a scarf",
];

/** Pairs that differ in length or size, which one picture can't show, however sure the AI is. */
const UNMEASURED: Record<string, string> = {
  Jackets: "Coats",
  Coats: "Jackets",
  Rings: "Bracelets",
  Bracelets: "Rings",
};
/** Too general to be worth offering next to a better answer. */
const VAGUE = ["Jewellery", "Shoes", "Tops", null];

/** `brief` leaves the description out, which is what takes the time. */
export function question({ type, color }: Hint, brief = false) {
  const piece = `${words(color, 20)} ${words(type, 30)}`.trim();
  const what = words(type, 30)
    ? `This is a rough cutout of one garment, taken from a photo of a person. Hands, hair or bags may have left gaps in it, and bits of other clothes may show. The garment to describe is the ${piece}. The type and colour were guessed by a simple program: correct them if the picture shows otherwise, but never switch to another garment that is also visible.`
    : "This is a cutout of one thing to wear: clothing, footwear, jewellery or another accessory. It may be a photo or a simple drawing, and its real size is unknown. Describe the largest piece.";
  const description = `,
"description": "at most 60 words for an illustrator who will redraw this one piece: exact colour, garment type, sleeve length (say sleeveless if the armholes show no sleeve), neckline or waistband, closure, length (full length when the edge of the picture cuts off trouser legs), how tight or wide the legs or body are, how the hems and cuffs end (plain, turned up, elastic, gathered or bunched), any drawstring or cord, fabric, pattern or print, colour of trims, and whether its front or its back is seen. Only what is visible. Mention pockets only if you see them. Never mention people, gaps or other clothes, and do not quote any lettering."`;
  // Looking before naming settles simple drawings. With a guess to go by, it only led astray.
  const shape = words(type, 30)
    ? ""
    : `"shape": "at most 15 words on the bare shapes before you name it: one or two parts, hoop, strip or body, what crosses or hangs from it, where the hem ends against the sleeves",\n`;
  return `${what}
Answer with JSON only:
{${shape}"type": the closest of ${JSON.stringify(TYPES)}, or null when you cannot tell. ${RULES.join("; ")},
"second": the next most likely type from the same list, such as Bracelets for a ring of unclear size or Coats for a jacket of unclear length,
"sure": true only if the picture rules the second type out,
"name": "2 to 4 word shop name with its colour, ending in the everyday word for the type you chose, like Cream knit sweater. Coats are called coat and Sandals are called sandals"${brief ? "" : description}}`;
}

/** Null when the answer can't be used. Its words go into the next prompt, so they are cleaned. */
export function readAnswer(text: string): Seen | null {
  try {
    const answer = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
    const name = words(answer.name, 60);
    const description = words(answer.description, 500);
    const type = TYPES.includes(answer.type) ? (answer.type as string) : null;
    const other = TYPES.includes(answer.second) && answer.second !== type ? answer.second : null;
    const room =
      type && !VAGUE.includes(other) && (answer.sure !== true || UNMEASURED[type] === other);
    if (!name && !type) return null;
    return { name, type, second: room ? other : null, description };
  } catch {
    return null;
  }
}

/** White would swallow white soles and trims, so the backdrop is a colour the garment doesn't have. */
const backdrop = (text: string) =>
  /blue|navy|denim|teal|turquoise|aqua|indigo|purple|lilac|lavender/i.test(text)
    ? "one flat, solid, even coral orange"
    : "one flat, solid, even sky blue";

export const instruction = ({ name, description }: Omit<Seen, "type">) =>
  `Redraw the garment from image 0 as a clean online shop product photo: ${name}. ${description}
Show this one garment alone, with nothing layered over or under it. Leave out the person, skin, hair, other clothes and bags. Image 0 is only a rough, torn and tilted cutout, so do not copy its outline: straighten the garment into its proper shape, upright, both sides mirroring each other. Straight-on view, laid flat, freshly ironed and completely smooth, centred, the whole garment in frame with space around it. Soft even light, no shadow. The background is ${backdrop(`${name} ${description}`)}, with nothing of that colour on the garment.
Keep the colour, fabric, print, lettering and trims exactly as in image 0. Keep its cut as well: the same leg or body width, the same hems and cuffs, and any drawstring or cord that is described. Complete missing edges in the simplest way, continuing the cloth that is visible. Add no pockets, labels, tags, specks or text.`;

export class CleanError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function call(base: string, token: string, model: string, init: RequestInit, wait: number) {
  const response = await fetch(`${base}/ai/run/${model}`, {
    ...init,
    method: "POST",
    headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(wait),
  });
  const body = await response.json().catch(() => null);
  if (response.ok && body?.result) return body.result;
  const code = body?.errors?.[0]?.code;
  console.error("Workers AI", model, response.status, code);
  // 4006: the free units of the day are used up. They return at midnight UTC.
  if (code === 4006) throw new CleanError("Today's free clean pictures are used up.", 429);
  throw new CleanError("The picture could not be cleaned this time.", 502);
}

type Keys = { account: string; token: string };
const home = (account: string) => `https://api.cloudflare.com/client/v4/accounts/${account}`;

/** Names the piece, and describes it unless `brief`. A few units, against 110 for the picture. */
export async function lookAt(
  image: Uint8Array<ArrayBuffer>,
  mime: string,
  hint: Hint,
  { account, token }: Keys,
  brief = false,
): Promise<Seen> {
  let binary = "";
  for (let i = 0; i < image.length; i += 8192)
    binary += String.fromCharCode(...image.subarray(i, i + 8192));
  const answer = await call(
    home(account),
    token,
    LOOKS,
    {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: question(hint, brief) },
              { type: "image_url", image_url: { url: `data:${mime};base64,${btoa(binary)}` } },
            ],
          },
        ],
        max_tokens: 360,
        temperature: 0,
        chat_template_kwargs: { enable_thinking: false },
      }),
    },
    25_000,
  );
  const seen = readAnswer(answer.choices?.[0]?.message?.content ?? "");
  if (!seen || !(brief || seen.description))
    throw new CleanError("This piece could not be made out.", 422);
  return seen;
}

export async function cleanGarment(
  image: Uint8Array<ArrayBuffer>,
  mime: string,
  hint: Hint,
  { account, token }: Keys,
  /** The same number gives the same picture, so another try needs another number. */
  seed = 7,
) {
  const seen = await lookAt(image, mime, hint, { account, token });
  const form = new FormData();
  form.set("prompt", instruction(seen));
  form.set("width", "1024");
  form.set("height", "1024");
  form.set("seed", String(seed));
  form.set("input_image_0", new Blob([image], { type: mime }), "garment");
  const drawn = await call(home(account), token, DRAWS, { body: form }, 60_000);
  if (typeof drawn.image !== "string") throw new CleanError("No picture came back.", 502);
  return { image: drawn.image as string, name: seen.name, type: seen.type, second: seen.second };
}
