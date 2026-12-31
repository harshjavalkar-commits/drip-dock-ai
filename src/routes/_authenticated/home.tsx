import { useMemo } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Heart, Layers3, Plus } from "lucide-react";
import type { ReactNode } from "react";
import { GarmentSticker } from "@/components/LookBoard";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { localDate } from "@/lib/lookbook";
import { useItems, useOutfits, usePlans } from "@/lib/queries";
import { currentSeason, generateOutfitsLocally, seededRandom, slotOf } from "@/lib/styling";
import { supabase } from "@/lib/supabase";
import type { ClothingItem } from "@/lib/wardrobe";

export const Route = createFileRoute("/_authenticated/home")({
  head: () => ({ meta: [{ title: "Home | DripDock" }] }),
  component: Home,
});

function Home() {
  const { user } = useAuth();
  const wardrobe = useItems();
  const { data: outfits = [] } = useOutfits();
  const { data: plans = [] } = usePlans();
  const { data: name } = useQuery({
    queryKey: ["profile-name", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data } = await supabase
        .from("profiles")
        .select("display_name")
        .eq("id", user!.id)
        .maybeSingle();
      return data?.display_name ?? null;
    },
  });

  const today = localDate();
  const items = useMemo(() => wardrobe.data ?? [], [wardrobe.data]);
  const byId = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const suggestions = useMemo(
    () =>
      items.length < 3
        ? []
        : generateOutfitsLocally({
            items,
            season: currentSeason(),
            count: 3,
            random: seededRandom(today),
          }).filter((o) => o.ids.length > 1),
    [items, today],
  );
  const plan = plans.find((p) => p.plan_date === today);
  const worn = items
    .filter((i) => i.last_worn_at)
    .sort((a, b) => b.last_worn_at!.localeCompare(a.last_worn_at!));
  const favourites = outfits.filter((o) => o.favorite);
  const slots = new Set(items.map((i) => slotOf(i.category)));

  if (wardrobe.isError)
    return (
      <div className="surface p-8" role="alert">
        <h1 className="text-3xl">Your wardrobe could not load.</h1>
        <Button className="mt-4 rounded-full" onClick={() => void wardrobe.refetch()}>
          Try again
        </Button>
      </div>
    );
  if (wardrobe.isLoading)
    return (
      <div className="h-72 animate-pulse rounded-3xl bg-muted" role="status" aria-label="Loading" />
    );

  return (
    <div className="space-y-12">
      <header className="flex flex-wrap items-end justify-between gap-5">
        <h1 className="text-4xl sm:text-6xl">
          {name ? `Hello, ${name}.` : "Hello."}
          <br />
          <em>{items.length ? "What are we wearing?" : "Let's fill your wardrobe."}</em>
        </h1>
        <div className="flex gap-2">
          <Button asChild variant="outline" className="h-12 rounded-full bg-card px-5">
            <Link to="/upload">
              <Plus size={16} /> Add clothes
            </Link>
          </Button>
          <Button asChild className="h-12 rounded-full px-5">
            <Link to="/studio">
              <Layers3 size={16} /> Open Studio
            </Link>
          </Button>
        </div>
      </header>

      {plan && (
        <Link
          to="/calendar"
          className="surface flex items-center gap-4 p-4 transition-shadow hover:shadow-[var(--shadow-lift)]"
        >
          <Stickers ids={plan.item_ids} items={byId} className="h-20 w-40 shrink-0" />
          <span className="min-w-0 flex-1">
            <span className="eyebrow">Planned for today</span>
            <span className="display block truncate text-2xl">{plan.title}</span>
          </span>
          <ArrowRight size={18} />
        </Link>
      )}

      {items.length === 0 ? (
        <div className="capture-hero rounded-[2rem] p-8 sm:p-12">
          <h2 className="max-w-md text-4xl">Three pieces are enough to start.</h2>
          <p className="mt-4 max-w-sm text-sm opacity-75">
            Photograph a top, a bottom and some shoes. Each one becomes a sticker you can style.
          </p>
          <Button asChild variant="secondary" className="mt-7 h-12 rounded-full px-6">
            <Link to="/upload">Add your first piece</Link>
          </Button>
        </div>
      ) : (
        <Section title="Today's ideas">
          {suggestions.length ? (
            <div className="grid gap-4 sm:grid-cols-3">
              {suggestions.map((outfit) => (
                <Link
                  key={outfit.ids.join()}
                  to="/studio"
                  search={{ items: outfit.ids.join(",") }}
                  className="surface group p-4 transition-shadow hover:shadow-[var(--shadow-lift)]"
                >
                  <Stickers ids={outfit.ids} items={byId} className="h-48" grid />
                  <p className="mt-3 flex items-center justify-between text-sm font-medium">
                    {outfit.style} <ArrowRight size={15} />
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {outfit.reasons[0]}
                  </p>
                </Link>
              ))}
            </div>
          ) : (
            <p className="rounded-2xl border border-dashed p-6 text-sm text-muted-foreground">
              Add{" "}
              {(["top", "bottom", "shoes"] as const)
                .filter((slot) => !slots.has(slot))
                .map((slot) => (slot === "shoes" ? "shoes" : `a ${slot}`))
                .join(" and ") || "one more piece"}{" "}
              to get outfit ideas.
            </p>
          )}
        </Section>
      )}

      {outfits.length > 0 && (
        <Section title={favourites.length ? "Favourite looks" : "Recent looks"}>
          <div className="flex gap-4 overflow-x-auto pb-3">
            {(favourites.length ? favourites : outfits).slice(0, 8).map((outfit) => (
              <Link
                key={outfit.id}
                to="/studio"
                search={{ outfit: outfit.id }}
                className="surface w-52 shrink-0 p-4"
              >
                <Stickers ids={outfit.item_ids} items={byId} className="h-28" />
                <p className="mt-2 flex items-center gap-1.5 truncate text-sm">
                  {outfit.favorite && <Heart size={13} className="shrink-0 fill-clay text-clay" />}
                  <span className="truncate">{outfit.title}</span>
                </p>
              </Link>
            ))}
          </div>
        </Section>
      )}

      {items.length > 0 && (
        <Section
          title="Just added"
          action={
            <Link to="/dock" className="text-sm underline underline-offset-4">
              All {items.length} {items.length === 1 ? "piece" : "pieces"}
            </Link>
          }
        >
          <Pieces items={items.slice(0, 8)} />
        </Section>
      )}
      {worn.length > 0 && (
        <Section title="Lately in rotation">
          <Pieces items={worn.slice(0, 8)} />
        </Section>
      )}
    </div>
  );
}

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section>
      <div className="mb-4 flex items-baseline justify-between gap-4">
        <h2 className="text-3xl">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function Stickers({
  ids,
  items,
  className,
  grid,
}: {
  ids: string[];
  items: Map<string, ClothingItem>;
  className: string;
  grid?: boolean;
}) {
  const found = ids.map((id) => items.get(id)).filter((i) => !!i);
  return (
    <span className={`${grid ? "grid auto-rows-fr grid-cols-2" : "flex"} gap-2 ${className}`}>
      {found.slice(0, 4).map((item) => (
        <span key={item.id} className="min-h-0 min-w-0 flex-1">
          <GarmentSticker item={item} />
        </span>
      ))}
    </span>
  );
}

function Pieces({ items }: { items: ClothingItem[] }) {
  return (
    <div className="flex gap-3 overflow-x-auto pb-2">
      {items.map((item) => (
        <Link
          key={item.id}
          to="/item/$itemId"
          params={{ itemId: item.id }}
          className="w-28 shrink-0"
        >
          <span className="block aspect-[3/4] rounded-2xl border bg-card p-2">
            <GarmentSticker item={item} />
          </span>
          <span className="mt-1.5 block truncate text-xs">{item.name}</span>
        </Link>
      ))}
    </div>
  );
}
