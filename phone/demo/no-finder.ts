import { decode } from "@/lib/canvas";
import { lonePiece, readyPiece } from "@/lib/garment-cut";
import type { CutPiece } from "@/lib/garment-scan";

/** Stands in for garment-finder.ts in the demo: one piece on a plain backdrop, without the models. */
export const MAX_FINDER_PHOTOS = 40;
export async function findGarments(file: File): Promise<CutPiece[]> {
  const photo = await decode(file);
  const piece = (await readyPiece(photo)) ?? (await lonePiece(photo));
  if (!piece) throw new Error("In this sample, use a photo of one piece on a plain background.");
  return [piece];
}
/** Clean pictures are off in the demo, so this is never reached. */
export const liftGarment = () => Promise.reject(new Error("Not in the sample"));
