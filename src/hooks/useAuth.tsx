import { useEffect, useState } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { forgetFabrics } from "@/lib/fabric-store";
import { forgetKept } from "@/lib/kept";
import { savedSession, supabase } from "@/lib/supabase";

export function useAuth() {
  const [session, setSession] = useState<Session | null>(savedSession);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      // Without a connection an expired sign-in comes back empty, though it is still there.
      setSession(data.session ?? savedSession());
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === "SIGNED_OUT") {
        void forgetFabrics();
        forgetKept();
      }
      setSession(next ?? savedSession());
      setLoading(false);
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  return { session, user: (session?.user ?? null) as User | null, loading };
}
