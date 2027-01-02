import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { openKept } from "@/lib/kept";
import { savedSession, supabase } from "@/lib/supabase";
import { AppShell } from "@/components/AppShell";

/** Who the server last confirmed. Asking it again before every page made each tap wait. */
let confirmed: string | null = null;
/** The server answered, and didn't know this sign-in. */
let refused = false;
let asking = false;

/**
 * Asks the server without holding the page up. No answer isn't a no: a display on a shelf must not
 * fall back to the sign-in page because the connection is gone.
 */
async function ask() {
  if (asking) return;
  asking = true;
  try {
    const { data, error } = await supabase.auth.getUser();
    if (data.user) confirmed = data.user.id;
    else if (!isAuthRetryableFetchError(error)) refused = true;
  } finally {
    asking = false;
  }
}

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ context }) => {
    // Read from this device. An expired session is renewed with the first request, and the
    // database checks it anyway. Should the account be gone, the next page ends at the sign-in page.
    const saved = savedSession();
    if (saved && !refused) {
      if (saved.user.id !== confirmed) void ask();
      openKept(context.queryClient, saved.user.id);
      return { user: saved.user };
    }
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw redirect({ to: "/auth" });
    confirmed = data.user.id;
    refused = false;
    openKept(context.queryClient, data.user.id);
    return { user: data.user };
  },
  component: () => (
    <AppShell>
      <Outlet />
    </AppShell>
  ),
});
