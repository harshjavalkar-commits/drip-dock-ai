import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { AppShell } from "@/components/AppShell";

/** Who the server last confirmed. Asking it again before every page made each tap wait. */
let confirmed: string | null = null;
let asked = false;

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    // Read from this device. An expired session is renewed here, and the database checks it anyway.
    const { data: saved } = await supabase.auth.getSession();
    if (saved.session && saved.session.user.id === confirmed) return { user: saved.session.user };
    // Opening the app doesn't wait for the server's answer. Should the account be gone, the next
    // page asks again and ends at the sign-in page.
    if (saved.session && !confirmed && !asked) {
      asked = true;
      void supabase.auth.getUser().then(({ data }) => (confirmed = data.user?.id ?? null));
      return { user: saved.session.user };
    }
    const { data, error } = await supabase.auth.getUser();
    if (data.user) {
      confirmed = data.user.id;
      return { user: data.user };
    }
    // Offline isn't signed out. A display on a shelf must not fall back to the sign-in page.
    if (error && isAuthRetryableFetchError(error) && saved.session)
      return { user: saved.session.user };
    throw redirect({ to: "/auth" });
  },
  component: () => (
    <AppShell>
      <Outlet />
    </AppShell>
  ),
});
