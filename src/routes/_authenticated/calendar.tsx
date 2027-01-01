import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronLeft, ChevronRight, Luggage, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { primaryImagePath } from "@/lib/atelier";
import { tick } from "@/lib/feel";
import { supabase } from "@/lib/supabase";
import { dropWaitingPlan, logWears, savePlan, WAITING } from "@/lib/sync";
import { useAuth } from "@/hooks/useAuth";
import { localDate } from "@/lib/lookbook";
import { useItems, useOutfits, usePlans } from "@/lib/queries";
import { PageHeader } from "@/components/AppShell";
import { GarmentSticker } from "@/components/LookBoard";
import { ItemImage } from "@/components/ItemImage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { OCCASIONS } from "@/lib/wardrobe";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/calendar")({
  head: () => ({
    meta: [
      { title: "Calendar — plan outfits ahead | DripDock" },
      {
        name: "description",
        content: "Plan what you'll wear for the week ahead and never repeat a look by accident.",
      },
      { property: "og:title", content: "Calendar — DripDock" },
      { property: "og:description", content: "Plan your looks day by day." },
    ],
  }),
  component: CalendarPage,
});

function monthMatrix(anchor: Date) {
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const offset = (first.getDay() + 6) % 7;
  const days: (Date | null)[] = Array.from({ length: offset }, () => null);
  const total = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0).getDate();
  for (let day = 1; day <= total; day += 1) {
    days.push(new Date(anchor.getFullYear(), anchor.getMonth(), day));
  }
  return days;
}

const monthOf = (date: Date) => date.getFullYear() * 12 + date.getMonth();

function CalendarPage() {
  const { user } = useAuth();
  const { data: plans = [] } = usePlans();
  const { data: items = [] } = useItems();
  const { data: outfits = [] } = useOutfits();
  const queryClient = useQueryClient();

  const [anchor, setAnchor] = useState(() => new Date());
  const [selected, setSelected] = useState(() => localDate(new Date()));
  const [title, setTitle] = useState("");
  const [occasion, setOccasion] = useState<string | null>(null);
  const [outfitId, setOutfitId] = useState("none");
  // The plan is for what the look was made for, until another occasion is tapped.
  const pickOutfit = (id: string) => {
    setOutfitId(id);
    const made = outfits.find((outfit) => outfit.id === id)?.occasion;
    setOccasion(OCCASIONS.find((option) => option === made) ?? null);
  };

  // Which way the month went, so that the new one comes in from that side.
  const [way, setWay] = useState(0);
  const month = monthOf(anchor);
  const turn = (to: Date) => {
    setWay(Math.sign(monthOf(to) - month));
    setAnchor(to);
  };

  const byId = new Map(items.map((item) => [item.id, item]));
  const days = useMemo(() => monthMatrix(anchor), [anchor]);
  const planByDate = new Map(plans.map((plan) => [plan.plan_date, plan]));
  const selectedPlan = planByDate.get(selected);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["plans"] });

  const save = useMutation({
    mutationFn: async () => {
      if (!user) throw new Error("Not signed in");
      const outfit = outfits.find((o) => o.id === outfitId);
      return savePlan(queryClient, {
        user_id: user.id,
        plan_date: selected,
        title: title.trim() || outfit?.title || "Planned look",
        occasion,
        outfit_id: outfit?.id ?? null,
        item_ids: outfit?.item_ids ?? [],
      });
    },
    onSuccess: (result) => {
      setTitle("");
      pickOutfit("none");
      toast.success("Day planned", result === "waiting" ? { description: WAITING } : {});
    },
    onError: (error: Error) => toast.error("Couldn't plan", { description: error.message }),
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      if (dropWaitingPlan(queryClient, id)) return;
      const { error } = await supabase.from("calendar_plans").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: invalidate,
    onError: (error: Error) => toast.error("Couldn't remove plan", { description: error.message }),
  });

  const wore = useMutation({
    mutationFn: async (itemIds: string[]) => {
      if (!user) throw new Error("Not signed in");
      return logWears(
        queryClient,
        user.id,
        itemIds.filter((id) => byId.has(id)),
        selected,
      );
    },
    onSuccess: (count) => {
      if (count === "waiting") {
        toast.success("Logged as worn", { description: WAITING });
        return;
      }
      toast.success(
        count
          ? `Logged ${count} ${count === 1 ? "piece" : "pieces"} as worn`
          : "Already logged for this day",
      );
    },
    onError: (error: Error) => toast.error("Couldn't log wear", { description: error.message }),
  });

  return (
    <>
      <PageHeader
        title="Planner"
        action={
          <Button asChild variant="outline">
            <Link to="/packing">
              <Luggage /> Pack for a trip
            </Link>
          </Button>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <section className="surface min-w-0 p-4 sm:p-6">
          <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4">
            <h2 key={month} className="fade truncate text-xl">
              {anchor.toLocaleDateString(undefined, { month: "long", year: "numeric" })}
            </h2>
            <div className="-mr-2 flex shrink-0 items-center">
              {(month !== monthOf(new Date()) || selected !== localDate()) && (
                <Button
                  variant="ghost"
                  className="fade px-3 text-primary"
                  onClick={() => {
                    turn(new Date());
                    setSelected(localDate());
                  }}
                >
                  Today
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                aria-label="Previous month"
                onClick={() => turn(new Date(anchor.getFullYear(), anchor.getMonth() - 1, 1))}
              >
                <ChevronLeft className="size-5!" strokeWidth={2} />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Next month"
                onClick={() => turn(new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1))}
              >
                <ChevronRight className="size-5!" strokeWidth={2} />
              </Button>
            </div>
          </header>

          <div className="mt-4 grid grid-cols-7 gap-1 text-center text-xs font-medium text-muted-foreground">
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => (
              <span key={day}>{day}</span>
            ))}
          </div>
          <div
            key={month}
            className={cn(
              "mt-1.5 grid grid-cols-7 gap-1 duration-250 ease-out animate-in fade-in-0",
              way > 0 && "slide-in-from-right-6",
              way < 0 && "slide-in-from-left-6",
            )}
          >
            {days.map((day, index) => {
              if (!day) return <span key={`empty-${index}`} />;
              const key = localDate(day);
              const planned = planByDate.has(key);
              return (
                <button
                  key={key}
                  onClick={() => {
                    tick();
                    setSelected(key);
                  }}
                  aria-pressed={key === selected}
                  aria-current={key === localDate() ? "date" : undefined}
                  className={cn(
                    "press relative flex aspect-square max-h-13 items-center justify-center justify-self-stretch rounded-2xl text-base font-medium tabular-nums",
                    key === selected
                      ? "bg-primary text-primary-foreground"
                      : key === localDate()
                        ? "bg-sun text-sun-foreground"
                        : "hover:bg-accent",
                  )}
                >
                  {day.getDate()}
                  <span
                    className={cn(
                      "absolute bottom-1.5 size-1.5 rounded-full",
                      planned ? "bg-clay" : "bg-transparent",
                    )}
                  />
                </button>
              );
            })}
          </div>
        </section>

        <section key={selected} className="fade min-w-0">
          <h2 className="text-xl">
            {new Date(`${selected}T00:00:00`).toLocaleDateString(undefined, {
              weekday: "long",
              day: "numeric",
              month: "long",
            })}
          </h2>

          {selectedPlan ? (
            <div className="surface mt-3 p-5">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                <div className="min-w-0">
                  <h3 className="truncate text-lg font-semibold">{selectedPlan.title}</h3>
                  {selectedPlan.occasion && (
                    <p className="text-sm text-muted-foreground">{selectedPlan.occasion}</p>
                  )}
                </div>
                <button
                  onClick={() => remove.mutate(selectedPlan.id)}
                  className="press -mr-2 -mt-2 grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground hover:text-destructive"
                  aria-label="Remove plan"
                >
                  <Trash2 className="size-5" strokeWidth={1.7} />
                </button>
              </div>
              <div className="mt-4 flex gap-2.5 overflow-x-auto [scrollbar-width:none]">
                {selectedPlan.item_ids.map((id) => {
                  const item = byId.get(id);
                  if (!item) return null;
                  return (
                    <ItemImage
                      key={id}
                      path={primaryImagePath(item)}
                      alt={item.name}
                      className="h-26 w-22 shrink-0 rounded-2xl"
                    />
                  );
                })}
              </div>
              {selectedPlan.item_ids.length > 0 && selected <= localDate() ? (
                <Button
                  className="mt-5 h-12 w-full"
                  disabled={wore.isPending}
                  onClick={() => wore.mutate(selectedPlan.item_ids)}
                >
                  <Check /> I wore this
                </Button>
              ) : null}
            </div>
          ) : (
            <div className="surface mt-3 space-y-5 p-5">
              {outfits.length > 0 ? (
                <div role="radiogroup" aria-label="Saved look">
                  <span className="eyebrow">Wear a saved look</span>
                  <div className="-mx-5 mt-2.5 flex snap-x scroll-px-5 gap-2.5 overflow-x-auto px-5 pb-1 [scrollbar-width:none]">
                    {outfits.map((outfit) => {
                      const on = outfit.id === outfitId;
                      return (
                        <button
                          key={outfit.id}
                          role="radio"
                          aria-checked={on}
                          aria-label={outfit.title}
                          onClick={() => pickOutfit(on ? "none" : outfit.id)}
                          className={cn(
                            "press w-34 shrink-0 snap-start rounded-2xl bg-muted p-2.5 text-left ring-2 ring-inset",
                            on ? "bg-accent ring-primary" : "ring-transparent",
                          )}
                        >
                          <span className="flex h-22 gap-1">
                            {outfit.item_ids.slice(0, 3).map((id) => {
                              const item = byId.get(id);
                              return item ? (
                                <span key={id} className="min-w-0 flex-1">
                                  <GarmentSticker item={item} />
                                </span>
                              ) : null;
                            })}
                          </span>
                          <span className="mt-2 flex items-center gap-1 text-[0.8125rem] font-medium">
                            <span className="min-w-0 flex-1 truncate">{outfit.title}</span>
                            {on && <Check size={15} className="pop shrink-0 text-primary" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <p className="text-[0.9375rem] leading-relaxed text-muted-foreground">
                  Looks you save in the{" "}
                  <Link to="/studio" className="font-medium text-primary underline">
                    Studio
                  </Link>{" "}
                  show up here, ready for a day.
                </p>
              )}
              <div>
                <span className="eyebrow">Occasion (optional)</span>
                <div className="-mx-5 mt-2.5 flex gap-2 overflow-x-auto px-5 [scrollbar-width:none]">
                  {OCCASIONS.map((option) => (
                    <button
                      key={option}
                      aria-pressed={occasion === option}
                      onClick={() => setOccasion(occasion === option ? null : option)}
                      className="chip"
                    >
                      {option}
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="plan-name">What is it for? (optional)</Label>
                <Input
                  id="plan-name"
                  value={title}
                  maxLength={80}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Client meeting"
                />
              </div>
              <Button
                className="h-12 w-full"
                disabled={save.isPending}
                onClick={() => save.mutate()}
              >
                Plan this day
              </Button>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
