import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

export const DRIPDOCK_SUPABASE_URL = "https://sdkkoovlyrcwtuagftnj.supabase.co";
export const DRIPDOCK_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_q3KWo6nb-5CNA8Y4Nh32_A_noXbeQLL";
const DRIPDOCK_AUTH_STORAGE_KEY = "sb-sdkkoovlyrcwtuagftnj-auth-token";

/** Names the problem when nothing answers. The browser's own words are "Failed to fetch". */
const reach: typeof fetch = async (input, init) => {
  try {
    return await fetch(input, init);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    const offline = new TypeError("try again when you're online.");
    offline.name = "No internet connection";
    throw offline;
  }
};

export const supabase = createClient<Database>(
  DRIPDOCK_SUPABASE_URL,
  DRIPDOCK_SUPABASE_PUBLISHABLE_KEY,
  {
    global: { fetch: reach },
    auth: {
      storage: typeof window !== "undefined" ? window.localStorage : undefined,
      storageKey: DRIPDOCK_AUTH_STORAGE_KEY,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  },
);
