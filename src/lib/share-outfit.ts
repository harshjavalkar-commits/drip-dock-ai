import { encode } from "@/lib/canvas";
import { native } from "@/lib/native";

export const SIZES = {
  post: { label: "Post", width: 1080, height: 1350 },
  story: { label: "Story", width: 1080, height: 1920 },
} as const;
export type Shape = keyof typeof SIZES;
export const BACKDROPS = [
  { label: "Scene", value: "scene" },
  { label: "Paper", value: "#f3eee5" },
  { label: "Blush", value: "#efdce0" },
  { label: "Olive", value: "#dce0cf" },
  { label: "Sky", value: "#d8e1e8" },
  { label: "Charcoal", value: "#2b2926" },
] as const;

const isDark = (hex: string) => {
  const n = Number.parseInt(hex.slice(1), 16);
  return ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114 < 128;
};

async function drawScene(svg: SVGSVGElement, width: number, height: number) {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  copy.setAttribute("width", String(width));
  copy.setAttribute("height", String(height));
  const image = new Image();
  image.src = `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
  await image.decode();
  return image;
}

/** Draws the character of the open page on a backdrop. Everything happens on the device. */
export async function sharePicture(options: {
  shape: Shape;
  angle: number;
  title: string | null;
  /** A plain colour, or the picture behind the character. */
  backdrop: string | SVGSVGElement;
  night: boolean;
}): Promise<File> {
  const { width, height } = SIZES[options.shape];
  const { pictureOfFigure } = await import("@/components/today/TodayFigure");
  // Room above for the sky, and below for the shadow and the name.
  const tall = Math.round(Math.min(height * 0.94, width * 1.36));
  const figure = pictureOfFigure(width, tall, options.angle);
  if (!figure) throw new Error("The character isn't ready yet. Close this and try again.");
  await document.fonts.ready;

  const canvas = document.createElement("canvas");
  Object.assign(canvas, { width, height });
  const c = canvas.getContext("2d")!;
  const { backdrop } = options;
  if (typeof backdrop === "string") {
    c.fillStyle = backdrop;
    c.fillRect(0, 0, width, height);
  } else c.drawImage(await drawScene(backdrop, width, height), 0, 0, width, height);
  // A story is taller: the character stands in its middle, clear of what the phone shows at the edges.
  c.drawImage(figure, 0, height - tall - (options.shape === "story" ? 215 : 62));

  const dark = typeof backdrop === "string" ? isDark(backdrop) : options.night;
  c.fillStyle = dark ? "#f7f3ec" : "#1f2a24";
  c.textBaseline = "alphabetic";
  c.textAlign = "right";
  c.font = '600 30px "DM Sans Variable", "DM Sans", sans-serif';
  c.globalAlpha = 0.72;
  c.fillText("DripDock", width - 52, height - 52);
  if (options.title) {
    c.globalAlpha = 1;
    c.textAlign = "left";
    c.font = '700 50px "DM Sans Variable", "DM Sans", sans-serif';
    let text = options.title;
    while (c.measureText(text).width > width - 290) text = `${text.slice(0, -2).trimEnd()}…`;
    c.fillText(text, 52, height - 52);
  }
  const slug = (options.title ?? "outfit").toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return new File(
    [await encode(canvas, "image/png")],
    `dripdock-${slug.replace(/^-|-$/g, "").slice(0, 40) || "outfit"}.png`,
    { type: "image/png" },
  );
}

/** Opens the phone's own share sheet. */
export async function share(file: File, title: string) {
  if (native?.share) {
    const address = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(reader.error ?? new Error("The image couldn't be read."));
      reader.readAsDataURL(file);
    });
    return native.share(file.name, file.type, address.slice(address.indexOf(",") + 1));
  }
  try {
    await navigator.share({ files: [file], title });
  } catch (error) {
    // Closing the share sheet is not a failure.
    if (!(error instanceof DOMException && error.name === "AbortError")) throw error;
  }
}
