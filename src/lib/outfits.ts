import { supabase } from "@/lib/supabase";
import { garmentIds, type StudioDoc } from "@/lib/studio";
import type { Outfit } from "@/lib/wardrobe";

/** Turns a missing-column error into an instruction instead of database jargon. */
function explain(error: { code?: string; message: string }) {
  if (error.code === "PGRST204" || error.code === "42703")
    return new Error(
      "The database update for saved looks (migrations/dock_studio.sql) hasn't been run yet. Your draft is kept on this device.",
    );
  return new Error(error.message);
}

export async function saveStudioLook(userId: string, doc: StudioDoc): Promise<string> {
  const values = {
    title: doc.title.trim() || "Untitled look",
    occasion: doc.occasion,
    item_ids: garmentIds(doc),
    canvas: doc,
  };
  if (doc.outfitId) {
    const { data, error } = await supabase
      .from("outfits")
      .update(values as never)
      .eq("id", doc.outfitId)
      .select("id");
    if (error) throw explain(error);
    if (data.length) return doc.outfitId;
    // The saved look was deleted elsewhere: fall through and keep the work as a new one.
  }
  const { data, error } = await supabase
    .from("outfits")
    .insert({ ...values, user_id: userId } as never)
    .select("id")
    .single();
  if (error) throw explain(error);
  return (data as { id: string }).id;
}

export async function updateOutfit(
  id: string,
  values: Partial<
    Pick<Outfit, "title" | "occasion" | "description" | "tags" | "favorite" | "canvas">
  >,
) {
  const { error } = await supabase
    .from("outfits")
    .update(values as never)
    .eq("id", id);
  if (error) throw explain(error);
}

export async function duplicateOutfit(userId: string, outfit: Outfit) {
  const { error } = await supabase.from("outfits").insert({
    user_id: userId,
    title: `${outfit.title} copy`.slice(0, 120),
    occasion: outfit.occasion,
    explanation: outfit.explanation,
    score: outfit.score,
    item_ids: outfit.item_ids,
    ...(outfit.canvas ? { canvas: outfit.canvas } : {}),
    ...(outfit.tags ? { tags: outfit.tags } : {}),
    ...(outfit.description ? { description: outfit.description } : {}),
  } as never);
  if (error) throw explain(error);
}

export async function deleteOutfit(id: string) {
  const { error } = await supabase.from("outfits").delete().eq("id", id);
  if (error) throw new Error(error.message);
}
