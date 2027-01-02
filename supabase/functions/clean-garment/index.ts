/**
 * POST { image: base64, mime, type, color, seed? } -> { image: base64, name, type, second }
 * With look: true it only says what the piece is: -> { name, type, second }
 * Signed-in people only. Needs the secrets CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID, and
 * migrations/clean_pictures.sql. Nothing is stored here apart from the day's count.
 */
import { createClient } from "npm:@supabase/supabase-js@2.111.0";
import { cleanGarment, CleanError, lookAt } from "./clean.ts";

// The free plan gives 10,000 units a day and one picture takes about 117.
const PER_PERSON = 60;
const EVERYONE = 80;
// A look without a picture takes about 6 units, so one in 16 counts as a picture. The few counts
// above the limit for pictures keep looks going after the pictures of the day are used up.
const LOOKS_PER_COUNT = 16;
const WITH_LOOKS = 84;
const MOST_BYTES = 1_500_000;

const headers = {
  "Content-Type": "application/json",
  // The token in the header decides who gets in, and no cookies are used.
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers });

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return json({});
  if (request.method !== "POST") return json({ error: "Use POST" }, 405);
  try {
    const bearer = request.headers.get("authorization") ?? "";
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false } },
    );
    const { data } = await admin.auth.getUser(bearer.replace(/^Bearer /, ""));
    if (!data.user) return json({ error: "Sign in again to clean pictures." }, 401);

    const token = Deno.env.get("CLOUDFLARE_API_TOKEN");
    const account = Deno.env.get("CLOUDFLARE_ACCOUNT_ID");
    if (!token || !account) return json({ error: "Clean pictures aren't set up yet." }, 503);

    if (Number(request.headers.get("content-length") ?? 0) > MOST_BYTES)
      return json({ error: "This picture is too large." }, 413);
    const text = await request.text();
    if (text.length > MOST_BYTES) return json({ error: "This picture is too large." }, 413);
    let body: {
      image?: unknown;
      mime?: unknown;
      type?: unknown;
      color?: unknown;
      seed?: unknown;
      look?: unknown;
    };
    let image: Uint8Array<ArrayBuffer>;
    try {
      body = JSON.parse(text);
      image = Uint8Array.from(atob(String(body.image ?? "")), (c) => c.charCodeAt(0));
    } catch {
      return json({ error: "This picture could not be read." }, 400);
    }
    const mime = String(body.mime);
    if (!image.length || !["image/jpeg", "image/png"].includes(mime))
      return json({ error: "This picture could not be read." }, 400);

    const hint = {
      type: String(body.type ?? ""),
      color: typeof body.color === "string" ? body.color : null,
    };
    const counts = (everyone: number) =>
      admin.rpc("use_clean_picture", {
        p_user: data.user.id,
        p_person: everyone === EVERYONE ? PER_PERSON : everyone,
        p_everyone: everyone,
      });
    const over = () => json({ error: "Today's free clean pictures are used up." }, 429);
    if (body.look === true) {
      const today = new Date().toISOString().slice(0, 10);
      const uses = await admin.from("clean_picture_uses").select("used").eq("day", today);
      if (uses.error) throw uses.error;
      if (uses.data.reduce((n, row) => n + row.used, 0) >= WITH_LOOKS) return over();
      if (Math.random() * LOOKS_PER_COUNT < 1) await counts(WITH_LOOKS);
      const { name, type, second } = await lookAt(image, mime, hint, { account, token }, true);
      return json({ name, type, second });
    }

    // Counted before the work starts, so that many requests at once can't pass the limit.
    const { data: allowed, error } = await counts(EVERYONE);
    if (error) throw error;
    if (!allowed) return over();

    const seed = Math.abs(Math.trunc(Number(body.seed))) % 1_000_000 || 7;
    return json(await cleanGarment(image, mime, hint, { account, token }, seed));
  } catch (error) {
    if (error instanceof CleanError) return json({ error: error.message }, error.status);
    console.error(error);
    return json({ error: "The picture could not be cleaned this time." }, 502);
  }
});
