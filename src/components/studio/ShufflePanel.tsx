import { useState } from "react";
import { Shuffle } from "lucide-react";
import { toast } from "sonner";
import { GarmentSticker } from "@/components/LookBoard";
import { Button } from "@/components/ui/button";
import {
  generateOutfitsLocally,
  outfitKey,
  slotOf,
  SLOT_LABELS,
  type Slot,
  type StyledOutfit,
} from "@/lib/styling";
import { useHomeWeather } from "@/hooks/useToday";
import { localDate } from "@/lib/lookbook";
import { climateFor } from "@/lib/today";
import { tick } from "@/lib/feel";
import { garmentIds, type StudioDoc } from "@/lib/studio";
import { OCCASIONS, SEASONS, type ClothingItem } from "@/lib/wardrobe";
import { cn } from "@/lib/utils";

const EXCLUDABLE: Slot[] = ["outer", "shoes", "accessory", "full"];

export function ShufflePanel({
  doc,
  items,
  selection,
  onApply,
  onOccasion,
}: {
  doc: StudioDoc;
  items: Map<string, ClothingItem>;
  selection: string[];
  onApply: (itemIds: string[]) => void;
  onOccasion: (occasion: string | null) => void;
}) {
  const today = localDate();
  const { pickWeather } = useHomeWeather(today);
  // Until one is chosen, the season follows the occasion and the weather at home.
  const [chosenSeason, setSeason] = useState<string | null>(null);
  const season =
    chosenSeason ??
    climateFor([], { date: today, occasion: doc.occasion, weather: pickWeather }).season;
  const [excluded, setExcluded] = useState<Slot[]>([]);
  const [options, setOptions] = useState<StyledOutfit[]>([]);
  const [seen, setSeen] = useState<string[]>([]);

  const garments = doc.objects.filter((o) => o.itemId && items.has(o.itemId));
  const locked = garments.filter((o) => o.locked).map((o) => o.itemId!);
  const chosen = garments.filter((o) => selection.includes(o.id) && !o.locked);
  // With pieces selected, only those are swapped; everything else holds still.
  const held = chosen.length
    ? garments.filter((o) => !chosen.includes(o)).map((o) => o.itemId!)
    : locked;

  function shuffle() {
    const climate =
      season === "All Season"
        ? null
        : climateFor([...items.values()], {
            date: today,
            season: chosenSeason,
            occasion: doc.occasion,
            weather: pickWeather,
          });
    // Someone who selects a coat to swap wants another coat, whatever the weather.
    const swapsLayer = chosen.some((o) => slotOf(items.get(o.itemId!)!.category) === "outer");
    const input = {
      items: [...items.values()],
      locked: held,
      occasion: doc.occasion,
      season: season === "All Season" ? null : season,
      count: 4,
      excludedSlots: chosen.length
        ? (Object.keys(SLOT_LABELS) as Slot[]).filter(
            (slot) => !chosen.some((o) => slotOf(items.get(o.itemId!)!.category) === slot),
          )
        : [...excluded, ...(climate?.excludedSlots ?? [])],
      excludedIds: (climate?.excludedIds ?? []).filter(
        (id) => !swapsLayer || slotOf(items.get(id)!.category) !== "outer",
      ),
    };
    const current = outfitKey(garmentIds(doc));
    let results = generateOutfitsLocally({ ...input, avoid: [current, ...seen] });
    if (results.length < 2) {
      // Nearly every combination has been shown, so start the cycle again.
      setSeen([]);
      results = generateOutfitsLocally({ ...input, avoid: [current] });
    }
    if (!results.length) {
      toast("No other combinations yet. Unlock a piece or add more to your wardrobe.");
      return;
    }
    setOptions(results);
    setSeen((keys) => [...keys, ...results.map((r) => outfitKey(r.ids))].slice(-200));
    tick();
    onApply(results[0]!.ids);
  }

  const showing = outfitKey(garmentIds(doc));
  return (
    <section aria-label="Smart shuffle" className="space-y-3.5 p-3.5">
      <Button className="h-12 w-full" disabled={!items.size} onClick={shuffle}>
        <Shuffle />
        {chosen.length ? `Shuffle ${chosen.length} selected` : "Shuffle"}
        {!chosen.length && locked.length > 0 && ` around ${locked.length} locked`}
      </Button>
      {options.length > 0 && (
        <ul className="stagger space-y-2" aria-label="Alternatives">
          {options.map((option) => {
            const active = outfitKey(option.ids) === showing;
            return (
              <li key={outfitKey(option.ids)}>
                <button
                  aria-pressed={active}
                  onClick={() => onApply(option.ids)}
                  className={cn(
                    "press w-full rounded-2xl bg-muted p-3 text-left ring-2 ring-inset",
                    active ? "bg-accent ring-primary" : "ring-transparent",
                  )}
                >
                  <span className="flex h-16 gap-1.5">
                    {option.ids.slice(0, 5).map((id) => (
                      <span key={id} className="min-w-0 flex-1">
                        <GarmentSticker item={items.get(id)!} />
                      </span>
                    ))}
                  </span>
                  <span className="mt-2 flex justify-between text-sm">
                    <span className="font-semibold">{option.style}</span>
                    <span className="text-muted-foreground">Match {option.score}</span>
                  </span>
                  <span className="mt-1 block text-[0.8125rem] leading-relaxed text-muted-foreground">
                    {option.reasons.join(" ")}
                    {option.missing.length > 0 &&
                      ` No ${option.missing.map((s) => SLOT_LABELS[s].toLowerCase()).join(" or ")} in your wardrobe yet.`}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="grid grid-cols-2 gap-2.5">
        <label className="text-[0.8125rem] font-medium text-muted-foreground">
          Occasion
          <select
            value={doc.occasion ?? ""}
            onChange={(event) => onOccasion(event.target.value || null)}
            className="mt-1 h-11 w-full rounded-xl border border-input bg-card px-2.5 text-base text-foreground"
          >
            <option value="">Any</option>
            {OCCASIONS.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
        </label>
        <label className="text-[0.8125rem] font-medium text-muted-foreground">
          Season
          <select
            value={season}
            onChange={(event) => setSeason(event.target.value)}
            className="mt-1 h-11 w-full rounded-xl border border-input bg-card px-2.5 text-base text-foreground"
          >
            {SEASONS.map((s) => (
              <option key={s} value={s}>
                {s === "All Season" ? "Any" : s}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="w-full text-[0.8125rem] font-medium text-muted-foreground">Leave out</span>
        {EXCLUDABLE.map((slot) => (
          <button
            key={slot}
            aria-pressed={excluded.includes(slot)}
            onClick={() =>
              setExcluded((list) =>
                list.includes(slot) ? list.filter((s) => s !== slot) : [...list, slot],
              )
            }
            className="chip px-3.5"
          >
            {SLOT_LABELS[slot]}
          </button>
        ))}
      </div>
    </section>
  );
}
