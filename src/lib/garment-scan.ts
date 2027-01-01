import { context, decode, encode, makeCanvas, type Canvas } from "@/lib/canvas";
import { cutFromBackdrop, cutOut } from "@/lib/garment-cut";
import { readScene } from "@/lib/garment-models";
import { matchColours } from "@/lib/garment-match";
import { isSmall, visibleRect } from "@/lib/garment-pieces";
import { liftScreen } from "@/lib/garment-screen";
import { findPieces, type SeenPiece } from "@/lib/garment-vision";

export type CutPiece = Omit<SeenPiece, "alpha" | "slot" | "patch"> & {
  cutout: Blob;
  /** Size in pixels, used to prefer the clearest copy of a repeated piece. */
  pixels: number;
  /** True when a small covered area was filled with the surrounding plain cloth. */
  patched: boolean;
  /** True when nobody wears it: one piece on a plain backdrop. */
  laidOut?: boolean;
  small: boolean;
};

/** A clean shop picture, cut off its coloured backdrop and given the colours of the own cutout. */
export async function liftPicture(picture: Blob, own: Blob): Promise<Blob> {
  const canvas = await decode(picture);
  const ctx = context(canvas);
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  if (liftScreen(image.data, canvas.width, canvas.height)) {
    const real = await decode(own);
    matchColours(image, context(real).getImageData(0, 0, real.width, real.height));
    ctx.putImageData(image, 0, 0);
    const alpha = image.data.filter((_, i) => i % 4 === 3);
    const box = visibleRect(alpha, canvas.width, canvas.height);
    if (box) {
      const cut = makeCanvas(box.width, box.height);
      context(cut).drawImage(canvas, -box.x, -box.y);
      return encode(cut, "image/png");
    }
  }
  throw new Error("The clean picture could not be cut out.");
}

/** Everything here happens on this device. The photo is not uploaded. Runs in a worker. */
export async function scanPhoto(file: Blob): Promise<CutPiece[]> {
  let photo: Canvas;
  try {
    photo = await decode(file);
  } catch {
    throw new Error("This photo could not be opened. Export it as JPG and try again.");
  }
  const finish = async (canvas: Canvas) => ({
    cutout: await encode(canvas, "image/png"),
    pixels: canvas.width * canvas.height,
    small: isSmall(canvas),
  });
  const scene = await readScene(photo);
  if (!scene) {
    const lone = cutFromBackdrop(photo);
    if (!lone)
      throw new Error(
        "Nothing could be made out. Use a photo of someone wearing the clothes, or of one piece on a plain background in a different colour.",
      );
    const { canvas, ...piece } = lone;
    return [
      {
        ...piece,
        partial: false,
        guessed: false,
        clear: true,
        patched: false,
        laidOut: true,
        ...(await finish(canvas)),
      },
    ];
  }
  const cut: CutPiece[] = [];
  for (const seen of findPieces(scene)) {
    const { alpha: _alpha, slot: _slot, patch, ...piece } = seen;
    const canvas = cutOut(photo, scene, seen);
    if (canvas) cut.push({ ...piece, patched: !!patch, ...(await finish(canvas)) });
  }
  return cut;
}
