import { createClient } from "npm:@supabase/supabase-js@2.111.0";
import { handle } from "./handler.ts";

// Deploy with JWT verification off: the handler checks the session itself, as image-studio does.
const client = (authorization: string) =>
  createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false },
  });

Deno.serve((req) =>
  handle(req, {
    key: Deno.env.get("GEMINI_API_KEY"),
    model: Deno.env.get("FIND_GARMENTS_MODEL") ?? "gemini-3.8-flash",
    extraOrigins: (Deno.env.get("IMAGE_STUDIO_ORIGINS") ?? "").split(",").filter(Boolean),
    isSignedIn: async (authorization) => {
      const { data, error } = await client(authorization).auth.getUser(authorization.slice(7));
      return !error && Boolean(data.user);
    },
    reserve: async (authorization) => {
      const { data, error } = await client(authorization).rpc("reserve_garment_scan");
      if (error) throw new Error(error.message);
      return data as string | null;
    },
    fetch,
  }),
);
