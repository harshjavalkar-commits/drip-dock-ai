import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Heart, Search, SlidersHorizontal, X } from "lucide-react";
import { toast } from "sonner";
import { primaryImagePath } from "@/lib/atelier";
import { openPiece, tick } from "@/lib/feel";
import { supabase } from "@/lib/supabase";
import { useItems } from "@/lib/queries";
import { ItemImage } from "@/components/ItemImage";
import { EmptyHangers } from "@/components/Hanger";
import { PieceTile } from "@/components/PieceTile";
import { PageHeader } from "@/components/AppShell";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { CATEGORIES, type ClothingItem } from "@/lib/wardrobe";

export const Route = createFileRoute("/_authenticated/dock")({
  head: () => ({
    meta: [
      { title: "Wardrobe | DripDock" },
      { name: "description", content: "Browse, search and filter every piece in your wardrobe." },
      { property: "og:title", content: "Your wardrobe | DripDock" },
      { property: "og:description", content: "Every piece you own, in one place." },
    ],
  }),
  component: Dock,
});

function FilterRow({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: string[];
  value: string | null;
  onChange: (v: string | null) => void;
}) {
  if (options.length === 0) return null;
  return (
    <div role="group" aria-label={label}>
      <span className="eyebrow">{label}</span>
      <div className="mt-2.5 flex flex-wrap gap-2">
        {options.map((option) => (
          <button
            key={option}
            aria-pressed={value === option}
            onClick={() => onChange(value === option ? null : option)}
            className="chip"
          >
            {option}
          </button>
        ))}
      </div>
    </div>
  );
}

/** What was being looked at. Kept while the app is open, so a piece leads back to the same place. */
const kept = {
  query: "",
  category: null as string | null,
  color: null as string | null,
  brand: null as string | null,
  favOnly: false,
};

function Dock() {
  const { data: items = [], isLoading, isLoadingError, refetch } = useItems();
  const queryClient = useQueryClient();
  const [view, setView] = useState(kept);
  const change = (next: Partial<typeof kept>) => setView({ ...Object.assign(kept, next) });
  const { query, category, color, brand, favOnly } = view;

  const options = useMemo(() => {
    const order: readonly string[] = CATEGORIES;
    const counts = new Map<string, number>();
    for (const item of items) counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
    return {
      // Head to toe, as the categories are listed.
      categories: [...counts].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])),
      colors: [...new Set(items.map((i) => i.color).filter(Boolean))].sort() as string[],
      brands: [...new Set(items.map((i) => i.brand).filter(Boolean))].sort() as string[],
    };
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const order: readonly string[] = CATEGORIES;
    return items
      .filter((item) => {
        if (favOnly && !item.favorite) return false;
        if (category && item.category !== category) return false;
        if (color && item.color !== color) return false;
        if (brand && item.brand !== brand) return false;
        if (!q) return true;
        return [item.name, item.brand, item.color, item.category, item.material, item.notes]
          .filter(Boolean)
          .some((field) => String(field).toLowerCase().includes(q));
      })
      .sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category));
  }, [items, query, category, color, brand, favOnly]);

  const favorites = (change: (item: ClothingItem) => ClothingItem) =>
    queryClient.setQueryData<ClothingItem[]>(["items"], (all) => all?.map(change));
  const toggleFavorite = useMutation({
    mutationFn: async (item: ClothingItem) => {
      const { error } = await supabase
        .from("clothing_items")
        .update({ favorite: !item.favorite })
        .eq("id", item.id);
      if (error) throw error;
    },
    // The heart fills under the finger. If saving fails, it empties again and says so.
    onMutate: async (item) => {
      tick();
      await queryClient.cancelQueries({ queryKey: ["items"] });
      favorites((i) => (i.id === item.id ? { ...i, favorite: !item.favorite } : i));
    },
    onError: (_error, item) => {
      favorites((i) => (i.id === item.id ? { ...i, favorite: item.favorite } : i));
      toast.error("Couldn't update the favourite");
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["items"] }),
  });

  const activeFilters = [color, brand].filter(Boolean).length + (favOnly ? 1 : 0);
  const clear = { query: "", category: null, color: null, brand: null, favOnly: false };

  return (
    <>
      <PageHeader title="Wardrobe" />

      {isLoading ? (
        <div role="status" aria-label="Opening your wardrobe">
          <div className="waiting h-12 rounded-full" />
          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="waiting aspect-[4/5] rounded-3xl" />
            ))}
          </div>
        </div>
      ) : isLoadingError ? (
        <div className="surface p-6" role="alert">
          <h2 className="text-xl">Your wardrobe could not load.</h2>
          <Button className="mt-4" onClick={() => void refetch()}>
            Try again
          </Button>
        </div>
      ) : !items.length ? (
        <div className="surface flex flex-col items-center px-6 py-14 text-center">
          <EmptyHangers count={3} />
          <h2 className="mt-7 text-2xl">Nothing hangs here yet</h2>
          <p className="mt-2 max-w-xs text-[0.9375rem] leading-relaxed text-muted-foreground">
            Add a photo of yourself or of one piece. DripDock cuts out the clothes for you.
          </p>
          <Button asChild className="mt-6 h-12 px-6">
            <Link to="/upload">Add your first piece</Link>
          </Button>
        </div>
      ) : (
        <>
          <div className="flex gap-2.5">
            <div className="relative min-w-0 flex-1">
              <Search
                aria-hidden
                className="pointer-events-none absolute left-4 top-1/2 size-4.5 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                type="search"
                enterKeyHint="search"
                aria-label="Search your wardrobe"
                value={query}
                onChange={(e) => change({ query: e.target.value })}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                placeholder={`Search ${items.length} ${items.length === 1 ? "piece" : "pieces"}`}
                className="rounded-full border-transparent px-11 shadow-[var(--shadow-soft)] [&::-webkit-search-cancel-button]:hidden"
              />
              {query && (
                <button
                  aria-label="Clear the search"
                  onClick={() => change({ query: "" })}
                  className="press absolute right-1 top-1 grid size-10 place-items-center"
                >
                  <span className="grid size-5 place-items-center rounded-full bg-muted-foreground/70 text-card">
                    <X size={13} strokeWidth={3} />
                  </span>
                </button>
              )}
            </div>
            <Dialog>
              <DialogTrigger asChild>
                <button
                  aria-label={activeFilters ? `Filters, ${activeFilters} on` : "Filters"}
                  className={cn(
                    "press relative grid size-12 shrink-0 place-items-center rounded-full shadow-[var(--shadow-soft)]",
                    activeFilters ? "bg-primary text-primary-foreground" : "bg-card",
                  )}
                >
                  <SlidersHorizontal className="size-5" strokeWidth={1.9} />
                </button>
              </DialogTrigger>
              <DialogContent className="overflow-y-auto">
                <DialogTitle>Filters</DialogTitle>
                <DialogDescription className="sr-only">
                  Narrow your wardrobe by favourites, colour and brand.
                </DialogDescription>
                <button
                  aria-pressed={favOnly}
                  onClick={() => change({ favOnly: !favOnly })}
                  className="chip justify-self-start"
                >
                  <Heart size={16} className={favOnly ? "fill-current" : ""} /> Favourites only
                </button>
                <FilterRow
                  label="Colour"
                  options={options.colors}
                  value={color}
                  onChange={(color) => change({ color })}
                />
                <FilterRow
                  label="Brand"
                  options={options.brands}
                  value={brand}
                  onChange={(brand) => change({ brand })}
                />
                <div className="flex gap-2.5 pt-1">
                  {activeFilters > 0 && (
                    <Button
                      variant="secondary"
                      className="h-12 flex-1"
                      onClick={() => change({ color: null, brand: null, favOnly: false })}
                    >
                      Clear
                    </Button>
                  )}
                  <DialogClose asChild>
                    <Button className="h-12 flex-[2]">
                      Show {filtered.length} {filtered.length === 1 ? "piece" : "pieces"}
                    </Button>
                  </DialogClose>
                </div>
              </DialogContent>
            </Dialog>
          </div>

          <div role="group" aria-label="Category" className="bleed mt-3.5 gap-2 py-1">
            <button
              aria-pressed={!category}
              onClick={() => change({ category: null })}
              className="chip"
            >
              All
            </button>
            {options.categories.map(([name, count]) => (
              <button
                key={name}
                aria-pressed={category === name}
                onClick={(e) => {
                  change({ category: category === name ? null : name });
                  e.currentTarget.scrollIntoView({
                    block: "nearest",
                    inline: "center",
                    behavior: "smooth",
                  });
                }}
                className="chip"
              >
                {name} <span className="text-xs tabular-nums opacity-65">{count}</span>
              </button>
            ))}
          </div>

          {filtered.length === 0 ? (
            <div className="fade flex flex-col items-center px-6 py-16 text-center">
              <h2 className="text-xl">No piece fits that</h2>
              <p className="mt-1.5 text-[0.9375rem] text-muted-foreground">
                Try another word, or look at everything again.
              </p>
              <Button variant="secondary" className="mt-5" onClick={() => change(clear)}>
                Show all {items.length}
              </Button>
            </div>
          ) : (
            <div
              key={`${category}${color}${brand}${favOnly}`}
              className="fade mt-5 grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 lg:grid-cols-4"
            >
              {filtered.map((item) => (
                <article key={item.id} className="relative min-w-0">
                  <Link
                    to="/item/$itemId"
                    params={{ itemId: item.id }}
                    onClick={(e) => openPiece(e.currentTarget)}
                    className="press block"
                  >
                    <span className="block aspect-[5/6] overflow-hidden rounded-3xl bg-card shadow-[var(--shadow-soft)]">
                      <PieceTile place="dock" id={item.id} className="block h-full">
                        <ItemImage
                          path={primaryImagePath(item)}
                          alt={item.name}
                          className="h-full bg-card p-1.5"
                        />
                      </PieceTile>
                    </span>
                    <span className="mt-2.5 block truncate px-1 text-[0.9375rem] font-semibold">
                      {item.name}
                    </span>
                    <span className="block truncate px-1 text-[0.8125rem] text-muted-foreground">
                      {item.brand ? `${item.brand}, ` : ""}
                      {item.wear_count ? `worn ${item.wear_count}×` : "not worn yet"}
                    </span>
                  </Link>
                  <button
                    onClick={() => toggleFavorite.mutate(item)}
                    aria-label={`${item.name} is a favourite`}
                    aria-pressed={item.favorite}
                    className="press absolute right-0.5 top-0.5 grid size-11 place-items-center"
                  >
                    <Heart
                      key={String(item.favorite)}
                      className={cn(
                        "size-5.5",
                        item.favorite ? "pop fill-clay text-clay" : "text-muted-foreground/70",
                      )}
                      strokeWidth={1.8}
                    />
                  </button>
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}
