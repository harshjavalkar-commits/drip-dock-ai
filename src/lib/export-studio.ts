import { supabase } from "@/lib/supabase";
import { toBlob } from "@/lib/atelier";
import { stickerPath } from "@/lib/stickers";
import { isDark, type StudioDoc, type Texture } from "@/lib/studio";
import type { ClothingItem } from "@/lib/wardrobe";

export type ExportOptions = {
  transparent: boolean;
  labels: boolean;
  title: boolean;
  scale?: number;
};

export function paintTexture(
  ctx: CanvasRenderingContext2D,
  texture: Texture,
  width: number,
  height: number,
  dark: boolean,
) {
  if (texture === "none") return;
  ctx.save();
  ctx.fillStyle = ctx.strokeStyle = dark ? "rgba(255,255,255,.1)" : "rgba(40,30,20,.09)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  if (texture === "dots") {
    for (let y = 30; y < height; y += 60)
      for (let x = 30; x < width; x += 60) {
        ctx.moveTo(x + 3, y);
        ctx.arc(x, y, 3, 0, Math.PI * 2);
      }
    ctx.fill();
  } else {
    const step = texture === "grid" ? 60 : 9;
    for (let x = step; x < width; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let y = step; y < height; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    if (texture === "linen") ctx.globalAlpha = 0.45;
    ctx.stroke();
  }
  ctx.restore();
}

/** Same type rules as the on-screen text object, so exports match the canvas. */
export const textFont = (font: string | undefined, height: number) =>
  `${font === "sans" ? 500 : 400} ${height * 0.8}px ${
    font === "sans"
      ? '"DM Sans Variable", "DM Sans", sans-serif'
      : '"Instrument Serif", Georgia, serif'
  }`;

export async function exportStudio(
  doc: StudioDoc,
  items: Map<string, ClothingItem>,
  options: ExportOptions,
): Promise<File> {
  if (!doc.objects.length) throw new Error("Add at least one piece first.");
  await document.fonts.ready;
  const scale = options.scale ?? 2;
  const ids = [...new Set(doc.objects.flatMap((o) => (o.itemId ? [o.itemId] : [])))];
  const images = new Map<string, ImageBitmap>();
  try {
    await Promise.all(
      ids.map(async (id) => {
        const item = items.get(id);
        const path = item && stickerPath(item);
        if (!path) throw new Error(`${item?.name ?? "A piece"} has no photo to export.`);
        const { data, error } = path.startsWith("http")
          ? { data: await fetch(path).then((r) => (r.ok ? r.blob() : null)), error: null }
          : await supabase.storage.from("wardrobe").download(path);
        if (error || !data) throw new Error(`${item.name} could not be loaded for export.`);
        images.set(id, await createImageBitmap(data));
      }),
    );
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(doc.width * scale);
    canvas.height = Math.round(doc.height * scale);
    const ctx = canvas.getContext("2d")!;
    ctx.scale(scale, scale);
    ctx.imageSmoothingQuality = "high";
    const dark = !options.transparent && isDark(doc.background);
    if (!options.transparent) {
      ctx.fillStyle = doc.background;
      ctx.fillRect(0, 0, doc.width, doc.height);
      paintTexture(ctx, doc.texture, doc.width, doc.height, dark);
    }
    for (const object of doc.objects) {
      ctx.save();
      ctx.translate(object.x, object.y);
      ctx.rotate((object.rotation * Math.PI) / 180);
      if (object.kind === "text") {
        ctx.fillStyle = object.color ?? "#282723";
        ctx.font = textFont(object.font, object.h);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(object.text ?? "", 0, 0, object.w);
      } else {
        const image = images.get(object.itemId!)!;
        const fit = Math.min(object.w / image.width, object.h / image.height);
        ctx.shadowColor = "rgba(30,25,20,.16)";
        ctx.shadowBlur = 18 * scale;
        ctx.shadowOffsetY = 10 * scale;
        ctx.drawImage(
          image,
          (-image.width * fit) / 2,
          (-image.height * fit) / 2,
          image.width * fit,
          image.height * fit,
        );
      }
      ctx.restore();
      const item = object.itemId ? items.get(object.itemId) : undefined;
      if (options.labels && item) {
        ctx.font = '500 22px "DM Sans Variable", "DM Sans", sans-serif';
        ctx.textAlign = "center";
        ctx.fillStyle = dark ? "#f7f3ec" : "#282723";
        const y = Math.min(doc.height - 14, object.y + object.h / 2 + 30);
        ctx.fillText(item.name, object.x, y, Math.max(object.w, 180));
      }
    }
    if (options.title) {
      ctx.fillStyle = dark ? "#f7f3ec" : "#282723";
      ctx.textAlign = "left";
      ctx.font = '400 58px "Instrument Serif", Georgia, serif';
      ctx.fillText(doc.title, 48, doc.height - 48, doc.width - 96);
    }
    const slug = doc.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    return new File(
      [await toBlob(canvas, "image/png")],
      `dripdock-${slug.slice(0, 50) || "look"}.png`,
      {
        type: "image/png",
      },
    );
  } finally {
    images.forEach((image) => image.close());
  }
}
