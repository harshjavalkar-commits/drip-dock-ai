/** Pure helpers for the clothes finder. No browser or network access, so they are unit tested. */
export type Point = [number, number];

/** One piece as the find-garments function returns it. Coordinates run 0 to 1000 across the photo. */
export type FoundPiece = {
  name: string;
  category: string;
  color: string | null;
  pattern: string | null;
  partial: boolean;
  box: [number, number, number, number];
  outlines: Point[][];
};

type Traits = { category: string; color: string | null; pattern: string | null };

/**
 * Same category and colour, and no disagreement on pattern. This is a hint only: two white shirts
 * look the same to it, so the person always decides.
 */
export function looksAlike(a: Traits, b: Traits) {
  return (
    a.category === b.category &&
    !!a.color &&
    a.color === b.color &&
    (!a.pattern || !b.pattern || a.pattern === b.pattern)
  );
}

export type PixelRect = { x: number; y: number; width: number; height: number };

/** The crop for a piece in pixels, following its outlines when there are any. */
export function cropRect(
  piece: Pick<FoundPiece, "box" | "outlines">,
  width: number,
  height: number,
): PixelRect {
  let [top, left, bottom, right] = piece.box as [number, number, number, number];
  const points = piece.outlines.flat();
  if (points.length) {
    left = Math.min(...points.map((p) => p[0]));
    right = Math.max(...points.map((p) => p[0]));
    top = Math.min(...points.map((p) => p[1]));
    bottom = Math.max(...points.map((p) => p[1]));
  }
  const x = Math.floor((left / 1000) * width);
  const y = Math.floor((top / 1000) * height);
  return {
    x,
    y,
    width: Math.max(1, Math.min(width, Math.ceil((right / 1000) * width)) - x),
    height: Math.max(1, Math.min(height, Math.ceil((bottom / 1000) * height)) - y),
  };
}

/** Below this, a piece looks soft on the Studio canvas. */
export const isSmall = (rect: Pick<PixelRect, "width" | "height">) =>
  Math.max(rect.width, rect.height) < 240;

/** Runs tasks a few at a time, in order, without letting one failure stop the rest. */
export async function runLimited<T>(
  items: T[],
  limit: number,
  task: (item: T, index: number) => Promise<void>,
) {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      await task(items[index]!, index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}
