import { useEffect, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Luggage, Minus, Plus, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/hooks/useAuth";
import { primaryImagePath } from "@/lib/atelier";
import { tick } from "@/lib/feel";
import { SERVERLESS } from "@/lib/native";
import { packLocally } from "@/lib/packing";
import { generatePacking } from "@/lib/stylist.functions";
import { useItems, usePackingLists } from "@/lib/queries";
import { ItemImage } from "@/components/ItemImage";
import { PageHeader } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { TRIP_TYPES, WEATHER_OPTIONS, type PackingList } from "@/lib/wardrobe";

export const Route = createFileRoute("/_authenticated/packing")({
  head: () => ({
    meta: [
      { title: "Packing assistant — pack from your own closet | DripDock" },
      {
        name: "description",
        content:
          "Generate a trip-ready packing checklist built from the clothes you own, sized to the weather and trip length.",
      },
      { property: "og:title", content: "Packing assistant — DripDock" },
      { property: "og:description", content: "Pack lighter, pack smarter." },
    ],
  }),
  component: Packing,
});

const MAX_DAYS = 90;
const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

function Choices({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly string[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div role="group" aria-label={label}>
      <span className="eyebrow">{label}</span>
      <div className="-mx-5 mt-2.5 flex gap-2 overflow-x-auto px-5 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
        {options.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={value === option}
            onClick={() => {
              tick();
              onChange(option);
            }}
            className="chip"
          >
            {option}
          </button>
        ))}
      </div>
    </div>
  );
}

function Packing() {
  const { user } = useAuth();
  const wardrobe = useItems();
  const items = wardrobe.data ?? [];
  const { data: lists = [], isLoadingError, refetch } = usePackingLists();
  const queryClient = useQueryClient();

  const [destination, setDestination] = useState("");
  const [weather, setWeather] = useState<string>("Mild");
  const [tripType, setTripType] = useState<string>("City Break");
  const [length, setLength] = useState(5);

  // A new list lands below the fold on a phone, so go to it.
  const [made, setMade] = useState<string | null>(null);
  const newest = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!made || !newest.current) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    newest.current.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
    setMade(null);
  }, [made, lists]);

  const byId = new Map(items.map((item) => [item.id, item]));
  const set = (change: (lists: PackingList[]) => PackingList[]) =>
    queryClient.setQueryData<PackingList[]>(["packing"], (old) => change(old ?? []));
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["packing"] });

  const askAi = useServerFn(generatePacking);
  const pack = useMutation({
    mutationFn: async ({ ai }: { ai: boolean }) => {
      if (!user) throw new Error("Not signed in");
      const trip = { weather, trip_type: tripType, duration_days: length };
      const { summary, checklist } = ai
        ? await askAi({ data: { destination: destination.trim(), ...trip } })
        : packLocally(items, trip);
      const { data, error } = await supabase
        .from("packing_lists")
        .insert({
          user_id: user.id,
          destination: destination.trim(),
          ...trip,
          checklist: checklist.map((entry) => ({ ...entry, packed: false })),
          notes: summary,
        })
        .select()
        .single();
      if (error) throw error;
      return data as unknown as PackingList;
    },
    onSuccess: (list) => {
      set((old) => [list, ...old.filter((other) => other.id !== list.id)]);
      setMade(list.id);
      setDestination("");
      tick();
      toast.success("Packing list ready");
    },
    onError: (error: Error) => toast.error("Couldn't pack", { description: error.message }),
  });

  // Ticks show at once and are saved one after the other, so quick taps can't undo each other.
  const save = useMutation({
    scope: { id: "packing" },
    mutationFn: async (id: string) => {
      const list = queryClient
        .getQueryData<PackingList[]>(["packing"])
        ?.find((other) => other.id === id);
      if (!list) return;
      const { error } = await supabase
        .from("packing_lists")
        .update({ checklist: list.checklist })
        .eq("id", id);
      if (error) throw error;
    },
    onError: (error: Error) => {
      void invalidate();
      toast.error("Couldn't save that tick", { description: error.message });
    },
  });
  async function toggle(id: string, index: number) {
    tick();
    await queryClient.cancelQueries({ queryKey: ["packing"] });
    set((old) =>
      old.map((list) =>
        list.id !== id
          ? list
          : {
              ...list,
              checklist: list.checklist.map((entry, i) =>
                i === index ? { ...entry, packed: !entry.packed } : entry,
              ),
            },
      ),
    );
    save.mutate(id);
  }

  function start(ai: boolean) {
    if (destination.trim()) pack.mutate({ ai });
    else toast("Where are you going?");
  }

  const restore = useMutation({
    mutationFn: async (list: PackingList) => {
      const { error } = await supabase.from("packing_lists").insert(list);
      if (error) throw error;
    },
    onSuccess: invalidate,
    onError: (error: Error) =>
      toast.error("Couldn't bring it back", { description: error.message }),
  });
  const remove = useMutation({
    scope: { id: "packing" },
    mutationFn: async (list: PackingList) => {
      const { error } = await supabase.from("packing_lists").delete().eq("id", list.id);
      if (error) throw error;
      return list;
    },
    onSuccess: (list) => {
      set((old) => old.filter((other) => other.id !== list.id));
      toast(`${list.destination} list deleted`, {
        action: { label: "Undo", onClick: () => restore.mutate(list) },
      });
    },
    onError: (error: Error) => toast.error("Couldn't delete", { description: error.message }),
  });

  return (
    <>
      <PageHeader title="Packing" description="A checklist made from clothes you own." />

      <form
        className="surface mb-8 max-w-2xl space-y-5 p-5 sm:p-6"
        onSubmit={(e) => {
          e.preventDefault();
          start(false);
        }}
      >
        <div className="space-y-2">
          <Label htmlFor="destination">Destination</Label>
          <Input
            id="destination"
            value={destination}
            maxLength={120}
            onChange={(e) => setDestination(e.target.value)}
            placeholder="Lisbon"
          />
        </div>
        <Choices label="Weather" options={WEATHER_OPTIONS} value={weather} onChange={setWeather} />
        <Choices label="Trip" options={TRIP_TYPES} value={tripType} onChange={setTripType} />
        <div className="flex items-center justify-between gap-4">
          <span className="text-[0.9375rem] font-medium" aria-live="polite">
            {days(length)}
          </span>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="One day less"
              disabled={length <= 1}
              onClick={() => setLength((n) => Math.max(1, n - 1))}
            >
              <Minus />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="One day more"
              disabled={length >= MAX_DAYS}
              onClick={() => setLength((n) => Math.min(MAX_DAYS, n + 1))}
            >
              <Plus />
            </Button>
          </div>
        </div>
        <Button
          type="submit"
          className="h-12 w-full"
          disabled={pack.isPending || !wardrobe.isSuccess}
        >
          {pack.isPending ? <Loader2 className="animate-spin" /> : <Luggage />}
          {pack.isPending ? "Packing…" : "Build list"}
        </Button>
        {!SERVERLESS && (
          <Button
            type="button"
            variant="outline"
            className="h-12 w-full"
            disabled={pack.isPending || !items.length}
            onClick={() => start(true)}
          >
            <Sparkles /> Ask AI to pack
          </Button>
        )}
      </form>

      {isLoadingError && (
        <p className="text-[0.9375rem] text-muted-foreground" role="alert">
          Your lists didn&apos;t load.{" "}
          <button className="font-medium text-primary underline" onClick={() => void refetch()}>
            Try again
          </button>
        </p>
      )}

      <div className="max-w-2xl space-y-5">
        {lists.map((list) => {
          const packed = list.checklist.filter((entry) => entry.packed).length;
          const total = list.checklist.length;
          return (
            <article
              key={list.id}
              ref={list.id === made ? newest : undefined}
              className="surface scroll-mt-(--bar) p-5 sm:p-6"
            >
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4">
                <div className="min-w-0">
                  <h2 className="truncate text-xl">{list.destination}</h2>
                  <p className="mt-1 text-[0.8125rem] text-muted-foreground">
                    {[list.trip_type, list.weather, days(list.duration_days)]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <button
                  onClick={() => remove.mutate(list)}
                  disabled={remove.isPending}
                  className="press -mr-2 -mt-2 grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground hover:text-destructive"
                  aria-label={`Delete ${list.destination} list`}
                >
                  <Trash2 className="size-5" strokeWidth={1.7} />
                </button>
              </div>

              {list.notes ? (
                <p className="mt-3 text-[0.9375rem] leading-relaxed text-muted-foreground">
                  {list.notes}
                </p>
              ) : null}

              <div className="mt-4 flex items-center gap-3 text-[0.8125rem] text-muted-foreground">
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
                  <span
                    className="block h-full origin-left rounded-full bg-primary transition-transform duration-300 ease-out"
                    style={{ transform: `scaleX(${total ? packed / total : 0})` }}
                  />
                </span>
                <span className="tabular-nums">
                  {packed} of {total} packed
                </span>
              </div>

              <ul className="mt-3 divide-y divide-border">
                {list.checklist.map((entry, index) => {
                  const item = entry.item_id ? byId.get(entry.item_id) : undefined;
                  return (
                    <li key={`${list.id}-${index}`}>
                      <label className="flex min-h-14 cursor-pointer items-center gap-3 py-2">
                        <Checkbox
                          checked={!!entry.packed}
                          onCheckedChange={() => void toggle(list.id, index)}
                          aria-label={entry.label}
                        />
                        {item && (
                          <ItemImage
                            path={primaryImagePath(item)}
                            alt=""
                            className="h-12 w-10 shrink-0 rounded-xl"
                          />
                        )}
                        <span
                          className={cn(
                            "min-w-0 flex-1 transition-opacity duration-150",
                            entry.packed && "opacity-50",
                          )}
                        >
                          <span
                            className={cn("block text-[0.9375rem]", entry.packed && "line-through")}
                          >
                            {entry.label}
                          </span>
                          {entry.note ? (
                            <span className="block text-[0.8125rem] text-muted-foreground">
                              {entry.note}
                            </span>
                          ) : null}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </article>
          );
        })}
      </div>
    </>
  );
}
