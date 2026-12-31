import { supabase } from "@/lib/supabase";
import { decodeUpright, toBlob } from "@/lib/atelier";
import { cropRect, isSmall, type FoundPiece } from "@/lib/garment-pieces";

/** Longest edge sent to the finder. Cutouts still come from the larger decoded photo. */
const SEND_EDGE = 1280;
export const MAX_FINDER_PHOTOS = 40;

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("find-garments", { body });
  if (!error) return data as T;
  const response = (error as { context?: unknown }).context;
  let message = "";
  if (response instanceof Response) {
    const details = (await response.json().catch(() => null)) as { error?: string } | null;
    message = details?.error ?? "";
  }
  throw new Error(message || "The clothes finder could not be reached. Try again.");
}

/** False when the function is not deployed or has no key, so the screen never offers a dead button. */
export async function finderAvailable() {
  try {
    return (await call<{ configured: boolean }>({ action: "config" })).configured;
  } catch {
    return false;
  }
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(new Error("Could not read this photo."));
    reader.readAsDataURL(blob);
  });
}

/** Cuts one piece out of the real photo. Pixels are only kept or removed, never redrawn. */
export function cutOut(photo: HTMLCanvasElement, piece: FoundPiece): HTMLCanvasElement {
  const rect = cropRect(piece, photo.width, photo.height);
  const canvas = document.createElement("canvas");
  canvas.width = rect.width;
  canvas.height = rect.height;
  const ctx = canvas.getContext("2d")!;
  if (piece.outlines.length) {
    ctx.beginPath();
    for (const outline of piece.outlines) {
      outline.forEach(([x, y], i) => {
        const px = (x / 1000) * photo.width - rect.x;
        const py = (y / 1000) * photo.height - rect.y;
        if (i) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
      });
      ctx.closePath();
    }
    ctx.fill();
    ctx.globalCompositeOperation = "source-in";
  }
  ctx.drawImage(photo, -rect.x, -rect.y);
  return canvas;
}

export type CutPiece = FoundPiece & {
  cutout: Blob;
  /** Size in pixels, used to prefer the clearest copy of a repeated piece. */
  pixels: number;
  small: boolean;
};

export async function findGarments(file: File): Promise<CutPiece[]> {
  let photo: HTMLCanvasElement;
  try {
    photo = await decodeUpright(file);
  } catch {
    throw new Error("This photo could not be opened. Export it as JPG and try again.");
  }
  const scale = Math.min(1, SEND_EDGE / Math.max(photo.width, photo.height));
  const small = document.createElement("canvas");
  small.width = Math.round(photo.width * scale);
  small.height = Math.round(photo.height * scale);
  const ctx = small.getContext("2d")!;
  // JPEG has no transparency; without this a transparent photo would turn black.
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, small.width, small.height);
  ctx.drawImage(photo, 0, 0, small.width, small.height);
  const image = await toBase64(await toBlob(small, "image/jpeg", 0.85));
  const { pieces } = await call<{ pieces: FoundPiece[] }>({ action: "find", image });
  const cut: CutPiece[] = [];
  for (const piece of pieces) {
    const canvas = cutOut(photo, piece);
    cut.push({
      ...piece,
      cutout: await toBlob(canvas, "image/png"),
      pixels: canvas.width * canvas.height,
      small: isSmall(canvas),
    });
  }
  return cut;
}
