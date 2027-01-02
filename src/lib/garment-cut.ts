import { context, encode, makeCanvas, type Canvas } from "@/lib/canvas";
import { BACKDROP_EDGE, describeLaidOut, liftBackdrop } from "@/lib/garment-backdrop";
import { isSmall, visibleRect } from "@/lib/garment-pieces";
import { toLab, type Scene, type SeenPiece } from "@/lib/garment-vision";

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

export const finishPiece = async (canvas: Canvas) => ({
  cutout: await encode(canvas, "image/png"),
  pixels: canvas.width * canvas.height,
  small: isSmall(canvas),
});

/** A picture that is already cut out, such as one lifted in iPhone Photos. Null for any other. */
function readyCutout(photo: Canvas, most = 0.95) {
  const scale = Math.min(1, BACKDROP_EDGE / Math.max(photo.width, photo.height));
  const width = Math.max(1, Math.round(photo.width * scale));
  const height = Math.max(1, Math.round(photo.height * scale));
  const small = makeCanvas(width, height);
  const ctx = context(small);
  ctx.drawImage(photo, 0, 0, width, height);
  const { data } = ctx.getImageData(0, 0, width, height);
  const mask = new Uint8Array(width * height);
  const lab = new Float32Array(width * height * 3);
  const alpha = new Uint8ClampedArray(width * height);
  let solid = 0;
  for (let i = 0; i < mask.length; i++) {
    alpha[i] = data[i * 4 + 3]!;
    if (alpha[i]! < 128) continue;
    mask[i] = 1;
    solid++;
    lab.set(toLab(data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 2]!), i * 3);
  }
  const box = visibleRect(alpha, width, height);
  if (!box || solid < mask.length * 0.02 || solid > mask.length * most) return null;
  const canvas = makeCanvas(
    Math.max(1, Math.round(box.width / scale)),
    Math.max(1, Math.round(box.height / scale)),
  );
  context(canvas).drawImage(photo, -Math.round(box.x / scale), -Math.round(box.y / scale));
  return { canvas, ...describeLaidOut({ lab, mask }, width, height) };
}

const asPiece = async (found: ReturnType<typeof readyCutout>) => {
  if (!found) return null;
  const { canvas, ...piece } = found;
  const flags = {
    partial: false,
    guessed: false,
    clear: true,
    patched: false,
    laidOut: true,
    unsure: true, // Only its outline is known
  };
  return { ...piece, ...flags, ...(await finishPiece(canvas)) };
};
export const readyPiece = async (photo: Canvas) => {
  const piece = await asPiece(readyCutout(photo));
  return piece && { ...piece, ready: true };
};
/** Colour and pattern of a piece the person cut out. Nothing was cut away when it still fills the picture. */
export function readCloth(cutout: Canvas) {
  const found = readyCutout(cutout, 0.995);
  return found && { color: found.color, pattern: found.pattern };
}
/** One piece that nobody wears, on a plain backdrop. Needs no models. */
export const lonePiece = (photo: Canvas) => asPiece(cutFromBackdrop(photo));
