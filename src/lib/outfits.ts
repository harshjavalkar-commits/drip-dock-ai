import { supabase } from "@/lib/supabase";
import { localDate } from "@/lib/lookbook";
import { garmentIds, type StudioDoc } from "@/lib/studio";
import type { Outfit } from "@/lib/wardrobe";

/** Turns a missing-column error into an instruction instead of database jargon. */
function explain(error: { code?: string; message: string }) {
  if (error.code === "PGRST204" || error.code === "42703")
    return new Error(
      "Dock Studio's database update (migrations/dock_studio.sql) hasn't been run yet. Your draft is kept on this device.",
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
  values: Partial<Pick<Outfit, "title" | "description" | "tags" | "favorite" | "canvas">>,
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

/** Records a wear for each piece once per day. Returns how many were newly logged. */
export async function logWears(userId: string, itemIds: string[], date = localDate()) {
  if (!itemIds.length) return 0;
  const { data: existing, error } = await supabase
    .from("wear_logs")
    .select("item_id")
    .eq("worn_on", date)
    .in("item_id", itemIds);
  if (error) throw new Error(error.message);
  const done = new Set(existing.map((row) => row.item_id));
  const fresh = [...new Set(itemIds)].filter((id) => !done.has(id));
  if (!fresh.length) return 0;
  const { error: insertError } = await supabase
    .from("wear_logs")
    .insert(fresh.map((item_id) => ({ user_id: userId, item_id, worn_on: date })));
  if (insertError) throw new Error(insertError.message);
  const { data: rows, error: readError } = await supabase
    .from("clothing_items")
    .select("id,wear_count,last_worn_at")
    .in("id", fresh);
  if (readError) throw new Error(readError.message);
  for (const row of rows) {
    const last = row.last_worn_at && row.last_worn_at > date ? row.last_worn_at : date;
    const { error: updateError } = await supabase
      .from("clothing_items")
      .update({ wear_count: row.wear_count + 1, last_worn_at: last })
      .eq("id", row.id);
    if (updateError) throw new Error(updateError.message);
  }
  return fresh.length;
}
