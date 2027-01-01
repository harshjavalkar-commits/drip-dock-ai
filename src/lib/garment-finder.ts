import { decodeUpright, toBlob } from "@/lib/atelier";
import { readScene } from "@/lib/garment-models";
import { isSmall, visibleRect } from "@/lib/garment-pieces";
import { findPieces, type Scene, type SeenPiece } from "@/lib/garment-vision";

export const MAX_FINDER_PHOTOS = 40;

export type CutPiece = Omit<SeenPiece, "alpha" | "slot" | "patch"> & {
  cutout: Blob;
  /** Size in pixels, used to prefer the clearest copy of a repeated piece. */
  pixels: number;
  /** True when a small covered area was filled with the surrounding plain cloth. */
  patched: boolean;
  small: boolean;
};

/**
 * Cuts one piece out of the real photo. Pixels are kept or removed; the only thing ever painted is
 * plain cloth over a small gap left by a hand, and the card says so.
 */
function cutOut(photo: HTMLCanvasElement, scene: Scene, { alpha, patch }: SeenPiece) {
  const seen = visibleRect(alpha, scene.width, scene.height);
  if (!seen) return null;
  const mask = document.createElement("canvas");
  mask.width = scene.width;
  mask.height = scene.height;
  const pixels = new ImageData(scene.width, scene.height);
  for (let i = 0; i < alpha.length; i++) pixels.data[i * 4 + 3] = alpha[i]!;
  mask.getContext("2d")!.putImageData(pixels, 0, 0);

  const sx = scene.crop.width / scene.width;
  const sy = scene.crop.height / scene.height;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(seen.width * sx));
  canvas.height = Math.max(1, Math.round(seen.height * sy));
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(mask, seen.x, seen.y, seen.width, seen.height, 0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = "source-in";
  ctx.drawImage(photo, -(scene.crop.x + seen.x * sx), -(scene.crop.y + seen.y * sy));
  if (patch) {
    mask
      .getContext("2d")!
      .putImageData(new ImageData(new Uint8ClampedArray(patch), scene.width), 0, 0);
    ctx.globalCompositeOperation = "source-atop";
    ctx.drawImage(mask, seen.x, seen.y, seen.width, seen.height, 0, 0, canvas.width, canvas.height);
  }
  return canvas;
}

/** Everything here happens in this browser. The photo is not uploaded. */
export async function findGarments(file: File): Promise<CutPiece[]> {
  let photo: HTMLCanvasElement;
  try {
    photo = await decodeUpright(file);
  } catch {
    throw new Error("This photo could not be opened. Export it as JPG and try again.");
  }
  const scene = await readScene(photo);
  if (!scene)
    throw new Error("Nobody could be seen clearly. Use a photo of someone wearing the clothes.");
  const cut: CutPiece[] = [];
  for (const seen of findPieces(scene)) {
    const { alpha: _alpha, slot: _slot, patch, ...piece } = seen;
    const canvas = cutOut(photo, scene, seen);
    if (!canvas) continue;
    cut.push({
      ...piece,
      patched: !!patch,
      cutout: await toBlob(canvas, "image/png"),
      pixels: canvas.width * canvas.height,
      small: isSmall(canvas),
    });
  }
  return cut;
}
