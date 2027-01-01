import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Layers3, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { primaryImagePath } from "@/lib/atelier";
import { PIECE, tick } from "@/lib/feel";
import { localDate } from "@/lib/lookbook";
import { photosOf } from "@/lib/piece-photos";
import { logWears, removePiecePhotos, WAITING } from "@/lib/sync";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/hooks/useAuth";
import { ItemImage } from "@/components/ItemImage";
import { PageHeader } from "@/components/AppShell";
import { ItemForm, toFormValues, toPayload, type ItemFormValues } from "@/components/ItemForm";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { useCurrency } from "@/hooks/useCurrency";
import { type ClothingItem } from "@/lib/wardrobe";

export const Route = createFileRoute("/_authenticated/item/$itemId")({
  head: () => ({
    meta: [
      { title: "Your piece | DripDock" },
      { name: "description", content: "One piece of your wardrobe." },
      { property: "og:title", content: "Your piece | DripDock" },
      { property: "og:description", content: "Keep your wardrobe details accurate." },
    ],
  }),
  component: ItemDetail,
});

function ItemDetail() {
  const { itemId } = Route.useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const currency = useCurrency();
  const [values, setValues] = useState<ItemFormValues | null>(null);
  const [editing, setEditing] = useState(false);
  const form = useRef<HTMLDivElement>(null);
  const today = localDate();

  const { data: item, isFetched } = useQuery({
    queryKey: ["item", itemId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("clothing_items")
        .select("*")
        .eq("id", itemId)
        .maybeSingle();
      if (error) throw error;
      return data as unknown as ClothingItem | null;
    },
    // The wardrobe already has this piece, so the page is complete from its first frame.
    initialData: () =>
      queryClient.getQueryData<ClothingItem[]>(["items"])?.find((i) => i.id === itemId),
    initialDataUpdatedAt: 0,
  });

  // Each time the form opens it starts from what is saved.
  useEffect(() => {
    if (item && !editing) setValues(toFormValues(item));
  }, [item, editing]);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["items"] });
    queryClient.invalidateQueries({ queryKey: ["item", itemId] });
  };

  const save = useMutation({
    mutationFn: async () => {
      if (!user || !values) throw new Error("Missing data");
      const { user_id: _ignored, ...payload } = toPayload(values, user.id);
      const { error } = await supabase
        .from("clothing_items")
        .update(payload as never)
        .eq("id", itemId);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidate();
      toast.success("Saved");
      setEditing(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    onError: (error: Error) => toast.error("Couldn't save", { description: error.message }),
  });

  const remove = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("clothing_items").delete().eq("id", itemId);
      if (error) throw error;
      // The piece is gone either way. Its photos follow, later if the connection drops here.
      if (user && item) void removePiecePhotos(user.id, photosOf(item, user.id)).catch(() => {});
    },
    onSuccess: () => {
      invalidate();
      toast.success("Removed from your wardrobe");
      navigate({ to: "/dock", replace: true });
    },
    onError: (error: Error) => toast.error("Couldn't delete", { description: error.message }),
  });

  const logWear = useMutation({
    mutationFn: async () => {
      if (!user || !item) throw new Error("Missing data");
      return logWears(queryClient, user.id, [item.id], localDate());
    },
    onSuccess: (count) => {
      if (count === "waiting") {
        queryClient.setQueryData<ClothingItem>(["item", itemId], (old) =>
          old && old.last_worn_at?.slice(0, 10) !== localDate()
            ? { ...old, wear_count: old.wear_count + 1, last_worn_at: localDate() }
            : old,
        );
        toast.success("Wear logged", { description: WAITING });
        return;
      }
      invalidate();
      toast.success(count ? "Wear logged" : "Already logged today");
    },
    onError: () => toast.error("Couldn't log wear"),
  });

  if (!item && isFetched)
    return (
      <div className="surface mt-4 p-6">
        <h1 className="text-2xl">This piece isn&apos;t in your wardrobe.</h1>
        <p className="mt-2 text-[0.9375rem] text-muted-foreground">It may have been deleted.</p>
        <Button asChild className="mt-5">
          <Link to="/dock">Open the wardrobe</Link>
        </Button>
      </div>
    );
  if (!item || !user)
    return <div className="waiting aspect-square rounded-[1.75rem] lg:max-w-md" role="status" />;

  const wornToday = item.last_worn_at?.slice(0, 10) === today;
  const facts = [
    ["Worn", `${item.wear_count}×`],
    ["Last worn", item.last_worn_at ? day(item.last_worn_at) : "Never"],
    item.purchase_price != null
      ? ["Cost per wear", currency(item.purchase_price / Math.max(1, item.wear_count))]
      : ["Added", day(item.created_at)],
  ] as const;
  const about = [
    ["Brand", item.brand],
    ["Colour", item.color],
    ["Material", item.material],
    ["Pattern", item.pattern],
    ["Fit", item.fit],
    ["Occasions", item.occasions?.join(", ")],
    ["Seasons", item.seasons?.join(", ")],
    ["Notes", item.notes],
  ].filter((row): row is [string, string] => !!row[1]);

  return (
    <>
      <div className="grid gap-6 lg:grid-cols-2 lg:gap-10">
        <div className="aspect-square overflow-hidden rounded-[1.75rem] bg-card shadow-[var(--shadow-soft)]">
          <div className={`${PIECE} h-full`}>
            <ItemImage
              path={primaryImagePath(item)}
              alt={item.name}
              className="h-full bg-card p-4"
            />
          </div>
        </div>
        <div className="min-w-0">
          <PageHeader eyebrow={item.category} title={item.name} />
          <dl className="grid grid-cols-3 gap-2.5">
            {facts.map(([label, value]) => (
              <div key={label} className="rounded-2xl bg-card p-3.5 shadow-[var(--shadow-soft)]">
                <dd className="truncate text-lg font-bold tracking-[-0.02em] tabular-nums">
                  {value}
                </dd>
                <dt className="truncate text-xs text-muted-foreground">{label}</dt>
              </div>
            ))}
          </dl>
          <div className="mt-4 flex gap-2.5">
            <Button
              className={cn(
                "h-13 flex-1 text-base",
                wornToday && "bg-sun text-sun-foreground disabled:opacity-100",
              )}
              onClick={() => {
                tick();
                logWear.mutate();
              }}
              disabled={logWear.isPending || wornToday}
            >
              <Check key={String(wornToday)} className={wornToday ? "pop size-5" : ""} />
              {wornToday ? "Worn today" : "Log wear"}
            </Button>
            <Button asChild variant="outline" className="h-13 px-5">
              <Link to="/studio" search={{ items: item.id }}>
                <Layers3 /> Style it
              </Link>
            </Button>
          </div>
          {about.length > 0 && (
            <dl className="rows mt-6">
              {about.map(([label, value]) => (
                <div
                  key={label}
                  className="flex justify-between gap-6 px-4 py-3.5 text-[0.9375rem]"
                >
                  <dt className="shrink-0 text-muted-foreground">{label}</dt>
                  <dd className="min-w-0 break-words text-right font-medium">{value}</dd>
                </div>
              ))}
            </dl>
          )}
          <div className="rows mt-4">
            <button
              className="row font-medium"
              aria-expanded={editing}
              onClick={() => {
                setEditing(!editing);
                if (!editing)
                  requestAnimationFrame(() =>
                    form.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
                  );
              }}
            >
              <Pencil className="size-5 text-primary" strokeWidth={1.8} />
              {editing ? "Close without saving" : "Edit details and picture"}
            </button>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <button className="row font-medium text-destructive">
                  <Trash2 className="size-5" strokeWidth={1.8} /> Delete this piece
                </button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Delete this piece?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This removes {item.name}, its photos and its wear history. It can&apos;t be
                    undone.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    onClick={() => remove.mutate()}
                  >
                    Delete
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </div>
      </div>
      {editing && values && (
        <div ref={form} className="rise mt-8 scroll-mt-[calc(var(--bar)+0.75rem)]">
          <ItemForm
            values={values}
            onChange={setValues}
            onSubmit={() => save.mutate()}
            submitting={save.isPending}
            submitLabel="Save changes"
            userId={user.id}
          />
        </div>
      )}
    </>
  );
}

const day = (date: string) =>
  new Date(date.length > 10 ? date : `${date}T00:00:00`).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
  });
