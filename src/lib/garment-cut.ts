import { context, makeCanvas, type Canvas } from "@/lib/canvas";
import { BACKDROP_EDGE, describeLaidOut, liftBackdrop } from "@/lib/garment-backdrop";
import { visibleRect } from "@/lib/garment-pieces";
import type { Scene, SeenPiece } from "@/lib/garment-vision";

/**
 * Cuts one piece out of the real photo. Pixels are kept or removed; the only thing ever painted is
 * plain cloth over a small gap left by a hand, and the card says so.
 */
export function cutOut(
  photo: Canvas,
  scene: Pick<Scene, "width" | "height" | "crop">,
  { alpha, patch }: Pick<SeenPiece, "alpha" | "patch">,
) {
  const seen = visibleRect(alpha, scene.width, scene.height);
  if (!seen) return null;
  const mask = makeCanvas(scene.width, scene.height);
  const pixels = new ImageData(scene.width, scene.height);
  for (let i = 0; i < alpha.length; i++) pixels.data[i * 4 + 3] = alpha[i]!;
  context(mask).putImageData(pixels, 0, 0);

  const sx = scene.crop.width / scene.width;
  const sy = scene.crop.height / scene.height;
  const canvas = makeCanvas(
    Math.max(1, Math.round(seen.width * sx)),
    Math.max(1, Math.round(seen.height * sy)),
  );
  const ctx = context(canvas);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(mask, seen.x, seen.y, seen.width, seen.height, 0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = "source-in";
  ctx.drawImage(photo, -(scene.crop.x + seen.x * sx), -(scene.crop.y + seen.y * sy));
  if (patch) {
    context(mask).putImageData(new ImageData(new Uint8ClampedArray(patch), scene.width), 0, 0);
    ctx.globalCompositeOperation = "source-atop";
    ctx.drawImage(mask, seen.x, seen.y, seen.width, seen.height, 0, 0, canvas.width, canvas.height);
  }
  return canvas;
}

/** One garment on a plain backdrop, or null when the backdrop is busy or nothing stands out. */
export function cutFromBackdrop(photo: Canvas) {
  const scale = Math.min(1, BACKDROP_EDGE / Math.max(photo.width, photo.height));
  const width = Math.max(1, Math.round(photo.width * scale));
  const height = Math.max(1, Math.round(photo.height * scale));
  const small = makeCanvas(width, height);
  const ctx = context(small);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(photo, 0, 0, width, height);
  const lifted = liftBackdrop(ctx.getImageData(0, 0, width, height).data, width, height);
  if (!lifted.plain || !lifted.solid || lifted.share < 0.03 || lifted.share > 0.9) return null;
  const crop = { x: 0, y: 0, width: photo.width, height: photo.height };
  const canvas = cutOut(photo, { width, height, crop }, { alpha: lifted.alpha, patch: null });
  return canvas && { canvas, ...describeLaidOut(lifted, width, height) };
}
