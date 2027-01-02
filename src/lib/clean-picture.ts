import { context, decode, encode, makeCanvas } from "@/lib/canvas";
import { liftGarment } from "@/lib/garment-finder";
import { supabase } from "@/lib/supabase";

const KEY = "dripdock-clean-pictures";
/** On unless the person has switched it off on this device. */
export const cleaningOn = () => localStorage.getItem(KEY) !== "off";
export const setCleaningOn = (on: boolean) => localStorage.setItem(KEY, on ? "on" : "off");

/** The free units come back at midnight UTC. */
const refill = () => {
  const now = new Date();
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return new Date(next).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
};

/** The picture model accepts pictures below 512 pixels. */
const PAGE = 504;
const ROOM = 460;

/** What the AI takes a piece for. `second` is another type it could be, when the picture leaves room. */
export type Seen = { name: string; type: string | null; second?: string | null };
export type CleanPicture = Seen & { cutout: Blob };
/** `stop` means that the next pieces would fail in the same way today. */
export class NoCleanPicture extends Error {
  stop: boolean;
  constructor(message: string, stop: boolean) {
    super(message);
    this.stop = stop;
  }
}

async function toPage(cutout: Blob) {
  const piece = await decode(cutout);
  const scale = ROOM / Math.max(piece.width, piece.height);
  const [w, h] = [piece.width * scale, piece.height * scale];
  const page = makeCanvas(PAGE, PAGE);
  const ctx = context(page);
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, PAGE, PAGE);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(piece, (PAGE - w) / 2, (PAGE - h) / 2, w, h);
  const bytes = new Uint8Array(await (await encode(page, "image/png")).arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}

/**
 * Has one cutout redrawn as a smooth shop picture. Only the cutout leaves the device, never the
 * photo it came from. The server step is supabase/functions/clean-garment.
 */
export async function cleanPicture(
  cutout: Blob,
  hint: { type: string; color: string | null; seed?: number },
): Promise<CleanPicture> {
  const data = await ask(cutout, hint);
  const bytes = Uint8Array.from(atob(data.image), (c) => c.charCodeAt(0));
  return {
    cutout: await liftGarment(new Blob([bytes]), cutout),
    name: data.name,
    type: data.type,
    second: data.second,
  };
}

/**
 * Asks only what the piece is, without a new picture. It costs about a twentieth of a clean one.
 */
export async function namePiece(
  cutout: Blob,
  hint: { type: string; color: string | null },
): Promise<Seen> {
  const { name, type, second } = await ask(cutout, { ...hint, look: true });
  return { name, type, second };
}

async function ask(cutout: Blob, more: object) {
  const { data, error } = await supabase.functions.invoke("clean-garment", {
    body: { image: await toPage(cutout), mime: "image/png", ...more },
  });
  if (error) {
    const response = (error as { context?: unknown }).context;
    const status = response instanceof Response ? response.status : 0;
    const said = response instanceof Response ? await response.json().catch(() => null) : null;
    if (status === 429)
      throw new NoCleanPicture(
        `Today's free clean pictures are used up. New ones come at ${refill()}.`,
        true,
      );
    throw new NoCleanPicture(
      typeof said?.error === "string" ? said.error : "Clean pictures can't be reached right now.",
      ![400, 413, 422, 502].includes(status),
    );
  }
  return data;
}
