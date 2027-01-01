/** Pure helpers for reviewing found pieces. No browser access, so they are unit tested. */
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

/** The smallest rectangle holding every visible pixel of a mask, or null when it is empty. */
export function visibleRect(alpha: Uint8ClampedArray, width: number, height: number) {
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (alpha[y * width + x]! > 12) {
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = y;
      }
  if (right < 0) return null;
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

/** Below this, a piece looks soft on the Studio canvas. */
export const isSmall = (rect: Pick<PixelRect, "width" | "height">) =>
  Math.max(rect.width, rect.height) < 240;
