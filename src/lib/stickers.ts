import { supabase } from "@/lib/supabase";
import type { ClothingItem } from "@/lib/wardrobe";

export const MAX_IMPORT_BYTES = 15 * 1024 * 1024;
export const MAX_IMPORT_FILES = 12;
export function validatePhoto(file: Pick<File, "type" | "size">) {
  if (!["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"].includes(file.type)) {
    throw new Error("Choose a JPG, PNG, WebP or iPhone photo.");
  }
  if (file.size > MAX_IMPORT_BYTES) throw new Error("Choose a photo smaller than 15 MB.");
  if (!file.size) throw new Error("This photo is empty. Choose another.");
}

export function stickerPath(
  item: Pick<ClothingItem, "extracted_image_url" | "image_url" | "original_image_url"> & {
    refined_image_url?: string | null;
  },
) {
  // A chosen clean picture is a cutout too. Older refined pictures are JPGs with a backdrop.
  const clean = item.refined_image_url;
  if (clean && clean === item.image_url && clean.endsWith(".png")) return clean;
  return item.extracted_image_url ?? item.image_url ?? item.original_image_url;
}

/** Store the exact original independently of the user-approved styling image. */
export async function saveSticker(input: {
  userId: string;
  original: File;
  sticker: Blob;
  /** The redrawn shop picture, when the person kept it. The cutout is stored as well. */
  clean?: Blob | null;
  name: string;
  category: string;
  color?: string | null;
  pattern?: string | null;
  /** Set when an earlier piece from the same photo already stored the original. */
  originalPath?: string | null;
}) {
  validatePhoto(input.original);
  const folder = `${input.userId}/${crypto.randomUUID()}`;
  const ext =
    (
      {
        "image/png": "png",
        "image/webp": "webp",
        "image/heic": "heic",
        "image/heif": "heif",
      } as Record<string, string>
    )[input.original.type] ?? "jpg";
  const originalPath = input.originalPath ?? `${folder}/original.${ext}`;
  const stickerFilePath = `${folder}/sticker.png`;
  const cleanPath = input.clean ? `${folder}/clean.png` : null;
  const uploaded: string[] = [];
  try {
    for (const [path, blob] of [
      [originalPath, input.original],
      [stickerFilePath, input.sticker],
      [cleanPath, input.clean],
    ] as const) {
      if (!path || !blob || path === input.originalPath) continue;
      const { error } = await supabase.storage
        .from("wardrobe")
        .upload(path, blob, { contentType: blob.type, upsert: false });
      if (error) throw error;
      uploaded.push(path);
    }
    const { data, error } = await supabase
      .from("clothing_items")
      .insert({
        user_id: input.userId,
        name: input.name.trim(),
        category: input.category,
        ...(input.color ? { color: input.color } : {}),
        ...(input.pattern ? { pattern: input.pattern } : {}),
        image_url: cleanPath ?? stickerFilePath,
        ...(cleanPath ? { refined_image_url: cleanPath } : {}),
        original_image_url: originalPath,
        extracted_image_url: stickerFilePath,
        image_processing_status: "ready",
        image_processing_stage: "complete",
        image_processed_at: new Date().toISOString(),
        refinement_status: cleanPath ? "approved" : "not_started",
      } as never)
      .select()
      .single();
    if (error) throw error;
    return data as unknown as ClothingItem;
  } catch (error) {
    if (uploaded.length) await supabase.storage.from("wardrobe").remove(uploaded);
    throw error;
  }
}
