import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { SERVERLESS } from "@/lib/native";
import { useServerFn } from "@tanstack/react-start";
import { Bookmark, Check, Shirt, Loader2, Shuffle, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { primaryImagePath } from "@/lib/atelier";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/hooks/useAuth";
import { useHomeWeather } from "@/hooks/useToday";
import { localDate } from "@/lib/lookbook";
import { useItems, useOutfits } from "@/lib/queries";
import { generateOutfits, type GeneratedOutfit } from "@/lib/stylist.functions";
import { useFigureLook } from "@/components/today/TodaySettings";
import { followsClothes } from "@/lib/made-for";
import { ItemImage } from "@/components/ItemImage";
import { PageHeader } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { readNotes } from "@/lib/outfit-notes";
import { generateOutfitsLocally, outfitKey } from "@/lib/styling";
import { climateFor } from "@/lib/today";
import { cn } from "@/lib/utils";
import { OCCASIONS } from "@/lib/wardrobe";

export const Route = createFileRoute("/_authenticated/stylist")({
  head: () => ({
    meta: [
      { title: "Stylist — outfits from your own closet | DripDock" },
      {
        name: "description",
        content:
          "Generate complete outfits from the clothes you already own, with a compatibility score and styling rationale.",
      },
      { property: "og:title", content: "Stylist — DripDock" },
      { property: "og:description", content: "AI outfits built only from pieces you own." },
    ],
  }),
  component: Stylist,
});

const DEAF =
  "Quick match didn't understand your notes. It knows the weather, colours and pieces, such as “chilly”, “no jeans” or “my brown boots”.";

function Stylist() {
  const { user } = useAuth();
  const { data: items = [] } = useItems();
  const { data: saved = [] } = useOutfits();
  const queryClient = useQueryClient();
  const generate = useServerFn(generateOutfits);

  const [occasion, setOccasion] = useState<string>("Smart Casual");
  // The occasion the suggestions on the page were made for, whatever is tapped afterwards.
  const [madeFor, setMadeFor] = useState(occasion);
  const [notes, setNotes] = useState("");
  const [heard, setHeard] = useState<string | null>(null);
  const [results, setResults] = useState<GeneratedOutfit[]>([]);

  const today = localDate();
  const [look] = useFigureLook();
  const { pickWeather } = useHomeWeather(today);

  // New looks land below the fold on a phone, so go to them.
  const found = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!results.length) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    found.current?.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
  }, [results]);

  // Works offline and without AI credits, from the details recorded on each piece.
  function matchLocally() {
    const read = readNotes(notes, items);
    const wanted = items.filter((item) => !read.excludedIds.includes(item.id));
    const climate = climateFor(wanted, {
      date: today,
      season: read.season,
      occasion,
      weather: pickWeather,
    });
    const styled = generateOutfitsLocally({
      items,
      occasion,
      season: climate.season,
      excludedIds: [...read.excludedIds, ...climate.excludedIds],
      excludedSlots: climate.excludedSlots,
      count: 3,
      mixed: !followsClothes(look),
      avoid: results.map((r) => outfitKey(r.item_ids)),
    }).filter((outfit) => outfit.ids.length > 1);
    if (!styled.length) {
      toast(
        read.excludedIds.length
          ? "No other combinations with your notes. Try asking for less."
          : "No other combinations yet. Add more pieces to your wardrobe.",
      );
      return;
    }
    setHeard(
      !notes.trim()
        ? climate.note
        : read.used.length
          ? `Your notes: ${read.used.join(", ")}.`
          : `${climate.note} ${DEAF}`,
    );
    setMadeFor(occasion);
    setResults(
      styled.map((outfit) => ({
        title: `${outfit.style} look`,
        score: outfit.score,
        explanation: outfit.reasons.join(" "),
        item_ids: outfit.ids,
      })),
    );
  }

  const byId = new Map(items.map((item) => [item.id, item]));

  const run = useMutation({
    mutationFn: async () => generate({ data: { occasion, notes: notes.trim() || undefined } }),
    onSuccess: (data) => {
      setHeard(null);
      setMadeFor(occasion);
      setResults(data);
      if (data.length === 0)
        toast.error("The stylist couldn't build a full look — add more pieces.");
    },
    onError: (error: Error) => toast.error("Stylist unavailable", { description: error.message }),
  });

  const saveOutfit = useMutation({
    mutationFn: async (outfit: GeneratedOutfit) => {
      if (!user) throw new Error("Not signed in");
      const { error } = await supabase.from("outfits").insert({
        user_id: user.id,
        title: outfit.title,
        occasion: madeFor,
        score: outfit.score,
        explanation: outfit.explanation,
        item_ids: outfit.item_ids,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["outfits"] });
      toast.success("Outfit saved");
    },
    onError: () => toast.error("Couldn't save outfit"),
  });

  function OutfitCard({
    title,
    score,
    explanation,
    itemIds,
    outfitId,
    onSave,
    isSaved,
    saving,
  }: {
    title: string;
    score: number | null;
    explanation: string | null;
    itemIds: string[];
    outfitId?: string;
    onSave?: () => void;
    isSaved?: boolean;
    saving?: boolean;
  }) {
    return (
      <article className="surface overflow-hidden p-5 sm:p-6">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4">
          <div className="min-w-0">
            <h3 className="truncate text-xl">{title}</h3>
            {score != null ? (
              <p className="mt-1 text-xs text-muted-foreground">{score} out of 100 match</p>
            ) : null}
          </div>
          {onSave ? (
            <Button
              variant="outline"
              className="shrink-0"
              disabled={isSaved || saving}
              onClick={onSave}
            >
              {isSaved ? <Check className="pop" /> : <Bookmark />}
              {isSaved ? "Saved" : "Save"}
            </Button>
          ) : null}
        </div>

        {score != null ? (
          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-primary" style={{ width: `${score}%` }} />
          </div>
        ) : null}

        <div className="-mx-5 mt-5 flex snap-x scroll-px-5 gap-3 overflow-x-auto px-5 pb-1 [scrollbar-width:none]">
          {itemIds.map((id) => {
            const item = byId.get(id);
            if (!item) return null;
            return (
              <div key={id} className="w-28 shrink-0 snap-start">
                <ItemImage
                  path={primaryImagePath(item)}
                  alt={item.name}
                  className="aspect-[5/6] rounded-2xl"
                />
                <p className="mt-2 truncate text-[0.8125rem] font-medium">{item.name}</p>
                <p className="truncate text-xs text-muted-foreground">{item.category}</p>
              </div>
            );
          })}
        </div>

        <Link
          to="/outfits"
          search={outfitId ? { outfit: outfitId } : { items: itemIds.join(","), occasion: madeFor }}
          className="press mt-3 inline-flex min-h-11 items-center gap-2 text-[0.9375rem] font-semibold text-primary"
        >
          <Shirt size={17} /> See it on your character
        </Link>

        {explanation ? (
          <p className="mt-2 border-t pt-4 text-[0.9375rem] leading-relaxed text-muted-foreground">
            {explanation}
          </p>
        ) : null}
      </article>
    );
  }

  return (
    <>
      <PageHeader title="What should I wear?" description="Only from clothes you own." />

      <section className="surface mb-10 p-5 sm:p-6">
        <span className="eyebrow">Occasion</span>
        <div className="-mx-5 mt-2.5 flex gap-2 overflow-x-auto px-5 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
          {OCCASIONS.map((option) => (
            <button
              key={option}
              aria-pressed={occasion === option}
              onClick={() => setOccasion(option)}
              className="chip"
            >
              {option}
            </button>
          ))}
        </div>
        <Textarea
          value={notes}
          maxLength={300}
          onChange={(e) => setNotes(e.target.value)}
          aria-label="Anything else"
          placeholder="Anything else? Chilly evening, no jeans, my brown boots…"
          className="mt-4 min-h-20"
        />
        {!SERVERLESS && (
          <Button
            size="lg"
            className="mt-4 w-full sm:w-auto"
            disabled={run.isPending || items.length < 2}
            onClick={() => run.mutate()}
          >
            {run.isPending ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="mr-2 h-4 w-4" strokeWidth={1.5} />
            )}
            {run.isPending ? "Styling…" : "Ask the AI stylist"}
          </Button>
        )}
        <Button
          size="lg"
          variant={SERVERLESS ? "default" : "outline"}
          className={cn("w-full sm:w-auto", SERVERLESS ? "mt-4" : "mt-2.5 sm:ml-2 sm:mt-4")}
          disabled={run.isPending || items.length < 2}
          onClick={matchLocally}
        >
          <Shuffle /> Quick match, no AI
        </Button>
        {items.length < 2 ? (
          <p className="mt-3 text-xs text-muted-foreground">
            Add at least two pieces to your dock first.
          </p>
        ) : null}
      </section>

      {results.length > 0 ? (
        <section ref={found} className="stagger mb-10 scroll-mt-(--bar) space-y-4">
          <h2 className="text-[1.375rem]">Suggestions</h2>
          {heard && <p className="text-[0.9375rem] text-muted-foreground">{heard}</p>}
          {results.map((outfit, index) => (
            <OutfitCard
              key={`${outfit.title}-${index}`}
              title={outfit.title}
              score={outfit.score}
              explanation={outfit.explanation}
              itemIds={outfit.item_ids}
              onSave={() => saveOutfit.mutate(outfit)}
              saving={saveOutfit.isPending}
              isSaved={saved.some(
                (look) =>
                  look.occasion === madeFor &&
                  outfitKey(look.item_ids) === outfitKey(outfit.item_ids),
              )}
            />
          ))}
        </section>
      ) : null}

      {saved.length > 0 ? (
        <section className="space-y-4">
          <h2 className="text-[1.375rem]">Saved outfits</h2>
          {saved.map((outfit) => (
            <OutfitCard
              key={outfit.id}
              outfitId={outfit.id}
              title={outfit.title}
              score={outfit.score}
              explanation={outfit.explanation}
              itemIds={outfit.item_ids}
            />
          ))}
        </section>
      ) : null}
    </>
  );
}
