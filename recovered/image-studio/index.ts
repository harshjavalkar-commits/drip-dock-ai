import { createClient } from "npm:@supabase/supabase-js@2.111.0";
import { buildPrompt, sourcePath, validateSelection } from "./prompts.ts";

const json = (value: unknown, status = 200, origin = "") =>
  new Response(JSON.stringify(value), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      Vary: "Origin",
    },
  });
const allowedOrigins = new Set([
  "https://drip-dock-ai.lovable.app",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  ...(Deno.env.get("IMAGE_STUDIO_ORIGINS") ?? "").split(",").filter(Boolean),
]);
const key = Deno.env.get("GEMINI_API_KEY");
const model = Deno.env.get("IMAGE_STUDIO_MODEL") ?? "gemini-3.1-flash-image";
const version = "dripdock-studio-v1";

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? "";
  if (origin && !allowedOrigins.has(origin)) return json({ error: "Origin not allowed" }, 403);
  if (req.method === "OPTIONS") return json({}, 200, origin);
  if (req.method !== "POST") return json({ error: "Use POST" }, 405, origin);
  const token = req.headers.get("authorization");
  if (!token?.startsWith("Bearer ")) return json({ error: "Sign in required" }, 401, origin);
  const url = Deno.env.get("SUPABASE_URL")!;
  const client = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: token } },
    auth: { persistSession: false },
  });
  const { data: auth, error: authError } = await client.auth.getUser(token.slice(7));
  if (authError || !auth.user)
    return json({ error: "Sign in again to use the studio" }, 401, origin);
  const owner = auth.user.id;
  // Privileged writes happen only after authentication and explicit ownership checks.
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  let renderId: string | null = null;
  let uploadedPath: string | null = null;
  try {
    if (Number(req.headers.get("content-length") ?? 0) > 8192) throw new Error("Request too large");
    const body = await req.json();
    if (body.action === "config")
      return json({ configured: Boolean(key), dailyLimit: 10 }, 200, origin);
    if (body.action === "approve" || body.action === "reject") {
      const { data, error } = await admin.rpc("review_fashion_render", {
        p_id: body.id,
        p_owner: owner,
        p_approve: body.action === "approve",
      });
      if (error) throw new Error(error.message);
      return json(data, 200, origin);
    }
    if (body.action !== "generate") throw new Error("Unknown studio action");
    if (!key)
      return json(
        { error: "The image studio isn't available yet. Your wardrobe is saved safely." },
        503,
        origin,
      );
    const ids = validateSelection(body.kind, body.garmentIds);
    const { data: items, error: itemError } = await client
      .from("clothing_items")
      .select("*")
      .in("id", ids)
      .eq("user_id", owner);
    if (itemError || items?.length !== ids.length)
      throw new Error("Choose pieces from your own wardrobe");
    const ordered = ids.map((id) => items.find((item) => item.id === id)!);
    let mini = null;
    if (body.kind === "miniyou") {
      const result = await client
        .from("mini_you_profiles")
        .select("*")
        .eq("user_id", owner)
        .single();
      if (result.error || !result.data?.image_url) throw new Error("Upload your MiniYou first");
      mini = result.data;
    }
    const paths: Record<string, string> = {};
    if (mini) paths.miniyou = mini.image_url;
    for (const item of ordered) {
      const path = sourcePath(item, body.kind);
      if (!path) throw new Error(`Add a photo for ${item.name}`);
      paths[item.id] = path;
    }
    const prompt = buildPrompt(body.kind, ordered);
    const fingerprint = JSON.stringify({ version, model, paths, prompt });
    const hash = Array.from(
      new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(fingerprint))),
      (b) => b.toString(16).padStart(2, "0"),
    ).join("");
    // Validate and download using the user's Storage permissions, never arbitrary URLs.
    const parts: unknown[] = [{ text: prompt }];
    let total = 0;
    for (const path of Object.values(paths)) {
      if (!path.startsWith(`${owner}/`) || path.includes(".."))
        throw new Error("Re-upload this photo to your private wardrobe first");
      const { data: blob, error } = await client.storage.from("wardrobe").download(path);
      if (error || !blob || !blob.size) throw new Error("Couldn't open a reference photo");
      total += blob.size;
      if (blob.size > 15 * 1024 * 1024 || total > 20 * 1024 * 1024)
        throw new Error("Use smaller reference photos (20 MB total)");
      if (!["image/jpeg", "image/png", "image/webp"].includes(blob.type))
        throw new Error("Convert this reference photo to JPG, PNG or WebP first");
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = "";
      for (let offset = 0; offset < bytes.length; offset += 8192)
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
      parts.push({ inlineData: { mimeType: blob.type, data: btoa(binary) } });
    }
    const { data: reservation, error: reserveError } = await client.rpc("reserve_fashion_render", {
      p_kind: body.kind,
      p_garment_ids: ids,
      p_source_paths: paths,
      p_cache_key: hash,
      p_model: model,
    });
    if (reserveError) throw new Error(reserveError.message);
    if (reservation.status !== "generating")
      return json({ render: reservation, cached: true }, 200, origin);
    renderId = reservation.id;
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          contents: [{ role: "user", parts }],
          generationConfig: {
            responseModalities: ["TEXT", "IMAGE"],
            imageConfig: { aspectRatio: body.kind === "garment" ? "1:1" : "3:4" },
          },
        }),
        signal: AbortSignal.timeout(100000),
      },
    );
    if (!response.ok)
      throw new Error(
        response.status === 429
          ? "The studio is busy. Try again shortly."
          : "The image service couldn't finish this render. Please retry.",
      );
    const result = await response.json();
    const image = result.candidates?.[0]?.content?.parts?.find(
      (part: { inlineData?: { mimeType?: string; data?: string } }) =>
        part.inlineData?.mimeType?.startsWith("image/"),
    )?.inlineData;
    if (!image?.data || !["image/png", "image/jpeg", "image/webp"].includes(image.mimeType))
      throw new Error("No image was returned. Try a clearer reference photo.");
    if (image.data.length > 22 * 1024 * 1024)
      throw new Error("The generated image was too large. Please retry.");
    const bytes = Uint8Array.from(atob(image.data), (c) => c.charCodeAt(0));
    const ext =
      image.mimeType === "image/png" ? "png" : image.mimeType === "image/webp" ? "webp" : "jpg";
    uploadedPath = `${owner}/studio/${renderId}.${ext}`;
    const { error: storageError } = await client.storage
      .from("wardrobe")
      .upload(uploadedPath, bytes, { contentType: image.mimeType, upsert: false });
    if (storageError) throw new Error("Couldn't save the generated image. Please retry.");
    const { data: render, error: saveError } = await admin
      .from("fashion_renders")
      .update({ status: "review", image_url: uploadedPath, updated_at: new Date().toISOString() })
      .eq("id", renderId)
      .eq("user_id", owner)
      .eq("status", "generating")
      .select()
      .single();
    if (saveError) throw new Error("Couldn't save this draft. Please retry.");
    return json({ render }, 200, origin);
  } catch (error) {
    const message =
      error instanceof Error && error.name === "TimeoutError"
        ? "The render took too long. Try again."
        : error instanceof Error
          ? error.message
          : "Couldn't finish this request";
    if (renderId) {
      await admin
        .from("fashion_renders")
        .update({ status: "failed", error: message, updated_at: new Date().toISOString() })
        .eq("id", renderId)
        .eq("user_id", owner)
        .eq("status", "generating");
      if (uploadedPath) await client.storage.from("wardrobe").remove([uploadedPath]);
    }
    return json({ error: message }, 400, origin);
  }
});
