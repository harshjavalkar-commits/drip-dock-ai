import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { AppShell } from "@/components/AppShell";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data, error } = await supabase.auth.getUser();
    if (data.user) return { user: data.user };
    // Offline isn't signed out. A display on a shelf must not fall back to the sign-in page.
    if (error && isAuthRetryableFetchError(error)) {
      const { data: saved } = await supabase.auth.getSession();
      if (saved.session) return { user: saved.session.user };
    }
    throw redirect({ to: "/auth" });
  },
  component: () => (
    <AppShell>
      <Outlet />
    </AppShell>
  ),
});
