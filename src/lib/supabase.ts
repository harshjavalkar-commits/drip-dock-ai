import { createClient, type Session } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

export const DRIPDOCK_SUPABASE_URL = "https://sdkkoovlyrcwtuagftnj.supabase.co";
export const DRIPDOCK_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_q3KWo6nb-5CNA8Y4Nh32_A_noXbeQLL";
const DRIPDOCK_AUTH_STORAGE_KEY = "sb-sdkkoovlyrcwtuagftnj-auth-token";

/**
 * The sign-in on this device, read without waiting. It may have run out: then it is renewed before
 * the next request, and only the server decides whether it still counts.
 */
export function savedSession(): Session | null {
  if (typeof window === "undefined") return null;
  try {
    const saved = JSON.parse(localStorage.getItem(DRIPDOCK_AUTH_STORAGE_KEY) ?? "null");
    return saved?.user?.id ? (saved as Session) : null;
  } catch {
    return null;
  }
}

/**
 * When a sign-in can't be renewed for now, the library asks as a stranger. A stranger's wardrobe
 * is empty, and that answer must never pass for the person's own.
 */
function asksAsStranger(input: RequestInfo | URL, init?: RequestInit) {
  const url = input instanceof Request ? input.url : String(input);
  if (!/\/(rest|storage)\/v1\//.test(url)) return false;
  const sent = new Headers(init?.headers).get("authorization");
  return (!sent || sent === `Bearer ${DRIPDOCK_SUPABASE_PUBLISHABLE_KEY}`) && !!savedSession();
}

/** Names the problem when nothing answers. The browser's own words are "Failed to fetch". */
const reach: typeof fetch = async (input, init) => {
  if (asksAsStranger(input, init)) {
    const waiting = new TypeError("try again in a moment.");
    waiting.name = "Your sign-in couldn't be renewed";
    throw waiting;
  }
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
