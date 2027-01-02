import { useMemo } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Heart } from "lucide-react";
import type { ReactNode } from "react";
import { GarmentSticker } from "@/components/LookBoard";
import { PieceTile } from "@/components/PieceTile";
import { TodayCard } from "@/components/today/TodayCard";
import { useFigureLook } from "@/components/today/TodaySettings";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { openPiece } from "@/lib/feel";
import { followsClothes } from "@/lib/made-for";
import { localDate } from "@/lib/lookbook";
import { useItems, useOutfits } from "@/lib/queries";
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
  const [look] = useFigureLook();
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
            mixed: !followsClothes(look),
            random: seededRandom(today),
          }).filter((o) => o.ids.length > 1),
    [items, today, look],
  );
  const worn = items
    .filter((i) => i.last_worn_at)
    .sort((a, b) => b.last_worn_at!.localeCompare(a.last_worn_at!));
  const favourites = outfits.filter((o) => o.favorite);
  const slots = new Set(items.map((i) => slotOf(i.category)));

  if (wardrobe.isLoadingError)
    return (
      <div className="surface mt-4 p-6" role="alert">
        <h1 className="text-2xl">Your wardrobe could not load.</h1>
        <Button className="mt-4 rounded-full" onClick={() => void wardrobe.refetch()}>
          Try again
        </Button>
      </div>
    );

  return (
    <div className="space-y-10">
      <TodayCard hello={name ? `Hello, ${name}.` : "Hello."} />

      {wardrobe.isSuccess && items.length === 0 && (
        <div className="capture-hero rounded-[1.75rem] p-7 sm:p-10">
          <h2 className="max-w-md text-3xl">Three pieces are enough to start.</h2>
          <p className="mt-3 max-w-sm text-[0.9375rem] leading-relaxed opacity-85">
            Photograph a top, a bottom and some shoes. The character puts on your own clothes as you
            add them.
          </p>
          <Button asChild className="mt-6 h-12 bg-sun px-6 text-sun-foreground hover:bg-sun/90">
            <Link to="/upload">Add your first piece</Link>
          </Button>
        </div>
      )}
      {items.length > 0 && (
        <Section title="More ideas">
          {suggestions.length ? (
            <div className="bleed snap-x snap-mandatory gap-3 pb-4 pt-1 sm:grid sm:grid-cols-3 sm:overflow-visible">
              {suggestions.map((outfit) => (
                <Link
                  key={outfit.ids.join()}
                  to="/outfits"
                  search={{ items: outfit.ids.join(",") }}
                  className="surface press w-[72vw] max-w-72 shrink-0 snap-center p-4 sm:w-auto sm:max-w-none"
                >
                  <Stickers ids={outfit.ids} items={byId} className="h-52" grid />
                  <p className="mt-4 font-semibold">{outfit.style}</p>
                  <p className="mt-0.5 text-[0.8125rem] leading-relaxed text-muted-foreground">
                    {outfit.reasons[0]}
                  </p>
                </Link>
              ))}
            </div>
          ) : (
            <p className="rounded-2xl border-2 border-dashed border-input p-5 text-[0.9375rem] text-muted-foreground">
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
          <div className="bleed snap-x gap-3 pb-4 pt-1">
            {(favourites.length ? favourites : outfits).slice(0, 8).map((outfit) => (
              <Link
                key={outfit.id}
                to="/outfits"
                search={{ outfit: outfit.id }}
                className="surface press w-52 shrink-0 snap-start p-4"
              >
                <Stickers ids={outfit.item_ids} items={byId} className="h-28" />
                <p className="mt-3 flex items-center gap-1.5 text-[0.9375rem] font-semibold">
                  {outfit.favorite && <Heart size={14} className="shrink-0 fill-clay text-clay" />}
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
            <Link
              to="/dock"
              className="press -my-2 flex items-center gap-0.5 py-2 text-[0.9375rem] font-medium text-primary"
            >
              All {items.length} {items.length === 1 ? "piece" : "pieces"}
              <ChevronRight size={17} aria-hidden />
            </Link>
          }
        >
          <Pieces place="new" items={items.slice(0, 8)} />
        </Section>
      )}
      {worn.length > 0 && (
        <Section title="Lately in rotation">
          <Pieces place="worn" items={worn.slice(0, 8)} />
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
      <div className="mb-3 flex items-baseline justify-between gap-4">
        <h2 className="text-[1.375rem]">{title}</h2>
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

function Pieces({ items, place }: { items: ClothingItem[]; place: string }) {
  return (
    <div className="bleed snap-x gap-3 pb-3 pt-1">
      {items.map((item) => (
        <Link
          key={item.id}
          to="/item/$itemId"
          params={{ itemId: item.id }}
          onClick={(e) => openPiece(e.currentTarget)}
          className="press w-28 shrink-0 snap-start"
        >
          <span className="block aspect-[5/6] rounded-2xl bg-card p-2.5 shadow-[var(--shadow-soft)]">
            <PieceTile place={place} id={item.id} className="block h-full">
              <GarmentSticker item={item} />
            </PieceTile>
          </span>
          <span className="mt-2 block truncate text-[0.8125rem] font-medium">{item.name}</span>
        </Link>
      ))}
    </div>
  );
}
