import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { DEMO } from "@/lib/native";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/hooks/useAuth";
import { useItems } from "@/lib/queries";
import { MORE_NAV, PageHeader } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useCurrency, useCurrencyChoice } from "@/hooks/useCurrency";
import { UnusedPhotos } from "@/components/UnusedPhotos";
import { CURRENCIES, symbolOf } from "@/lib/currency";

export const Route = createFileRoute("/_authenticated/profile")({
  head: () => ({
    meta: [
      { title: "Profile — your DripDock account" },
      {
        name: "description",
        content: "Manage your DripDock display name, style notes and session.",
      },
      { property: "og:title", content: "Profile — DripDock" },
      { property: "og:description", content: "Your account and style preferences." },
    ],
  }),
  component: Profile,
});

function Profile() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: items = [] } = useItems();
  const currency = useCurrency();
  const { code, pick } = useCurrencyChoice();
  const [displayName, setDisplayName] = useState("");
  const [styleNotes, setStyleNotes] = useState("");
  const [loaded, setLoaded] = useState(false);

  const { data: profile } = useQuery({
    queryKey: ["profile", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", user!.id)
        .maybeSingle();
      if (error) throw error;
      return data as { display_name: string | null; style_notes: string | null } | null;
    },
  });

  useEffect(() => {
    if (profile && !loaded) {
      setDisplayName(profile.display_name ?? "");
      setStyleNotes(profile.style_notes ?? "");
      setLoaded(true);
    }
  }, [profile, loaded]);

  const save = useMutation({
    mutationFn: async () => {
      if (!user) throw new Error("Not signed in");
      const { error } = await supabase
        .from("profiles")
        .update({
          display_name: displayName.trim().slice(0, 80) || null,
          style_notes: styleNotes.trim().slice(0, 500) || null,
        })
        .eq("id", user.id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["profile"] });
      queryClient.invalidateQueries({ queryKey: ["profile-name"] });
      toast.success("Profile saved");
    },
    onError: (error: Error) => toast.error("Couldn't save", { description: error.message }),
  });

  async function signOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  const changed =
    displayName.trim() !== (profile?.display_name ?? "") ||
    styleNotes.trim() !== (profile?.style_notes ?? "");
  const value = items.reduce((sum, item) => sum + Number(item.purchase_price ?? 0), 0);

  return (
    <>
      <PageHeader title="Profile" description={user?.email ?? ""} />

      <nav aria-label="More wardrobe tools" className="rows mb-6 lg:hidden">
        {MORE_NAV.map((item) => (
          <Link key={item.to} to={item.to} className="row font-medium">
            <item.icon className="size-5.5 text-primary" strokeWidth={1.7} />
            <span className="flex-1">{item.label}</span>
            <ChevronRight className="size-5 text-muted-foreground/70" aria-hidden />
          </Link>
        ))}
      </nav>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-start">
        <section className="surface space-y-4 p-5 sm:p-6">
          <div className="space-y-2">
            <Label htmlFor="display-name">Display name</Label>
            <Input
              id="display-name"
              value={displayName}
              maxLength={80}
              autoComplete="given-name"
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="style-notes">Style notes</Label>
            <Textarea
              id="style-notes"
              value={styleNotes}
              maxLength={500}
              onChange={(e) => setStyleNotes(e.target.value)}
              placeholder="Neutral palette, relaxed tailoring, no logos."
              className="min-h-28"
            />
          </div>
          <Button
            className="h-12 w-full sm:w-auto"
            disabled={save.isPending || !changed}
            onClick={() => save.mutate()}
          >
            Save profile
          </Button>
        </section>

        <div className="space-y-6">
          <dl className="rows">
            {(
              [
                ["Pieces owned", items.length],
                ["Wardrobe value", currency(value)],
                ["Favourites", items.filter((item) => item.favorite).length],
                ["Total wears", items.reduce((sum, item) => sum + item.wear_count, 0)],
              ] as const
            ).map(([label, count]) => (
              <div key={label} className="flex justify-between px-4 py-3.5 text-[0.9375rem]">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="font-semibold tabular-nums">{count}</dd>
              </div>
            ))}
          </dl>
          <div className="rows">
            <label className="row font-medium">
              <span className="flex-1">Prices in</span>
              <select
                value={code}
                onChange={(event) => pick(event.target.value)}
                className="h-11 bg-transparent text-right text-base text-muted-foreground"
              >
                {CURRENCIES.map((option) => (
                  <option key={option} value={option}>
                    {option} {symbolOf(option) === option ? "" : symbolOf(option)}
                  </option>
                ))}
              </select>
            </label>
            {user && <UnusedPhotos userId={user.id} />}
          </div>
        </div>
        {!DEMO && (
          <div className="rows lg:hidden">
            <button className="row justify-center font-medium text-destructive" onClick={signOut}>
              Sign out
            </button>
          </div>
        )}
      </div>
    </>
  );
}
