/** Canvas helpers that work on the page and in a background worker, which has no `document`. */
export type Canvas = HTMLCanvasElement | OffscreenCanvas;

export function makeCanvas(width: number, height: number): Canvas {
  if (typeof document === "undefined") return new OffscreenCanvas(width, height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export const context = (canvas: Canvas) =>
  canvas.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D;

const MAX_EDGE = 1600;

/** Decodes a file and bakes in EXIF orientation (iPhone photos). */
export async function decode(file: Blob): Promise<Canvas> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = makeCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
  context(canvas).drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}

export function encode(canvas: Canvas, type: string, quality?: number): Promise<Blob> {
  if (!("toBlob" in canvas)) return canvas.convertToBlob({ type, ...(quality && { quality }) });
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not encode image"))),
      type,
      quality,
    );
  });
}
