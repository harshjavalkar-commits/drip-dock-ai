import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Copy, Heart, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { GarmentSticker } from "@/components/LookBoard";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { deleteOutfit, duplicateOutfit, updateOutfit } from "@/lib/outfits";
import { parseDoc } from "@/lib/studio";
import { OCCASIONS, type ClothingItem, type Outfit } from "@/lib/wardrobe";
import { cn } from "@/lib/utils";

export function LooksShelf({
  open,
  onOpenChange,
  outfits,
  items,
  userId,
  onOpenLook,
  onDeleted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  outfits: Outfit[];
  items: Map<string, ClothingItem>;
  userId: string;
  onOpenLook: (outfit: Outfit) => void;
  onDeleted: (id: string) => void;
}) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<Outfit | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const action = useMutation({
    mutationFn: (run: () => Promise<unknown>) => run(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["outfits"] }),
    onError: (error: Error) => toast.error("That didn't work.", { description: error.message }),
  });
  const q = query.trim().toLowerCase();
  const shown = outfits
    .filter((o) =>
      [o.title, o.occasion, o.description, ...(o.tags ?? [])].join(" ").toLowerCase().includes(q),
    )
    .sort((a, b) => Number(b.favorite ?? false) - Number(a.favorite ?? false));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88dvh] flex-col sm:max-w-3xl">
        <DialogTitle>Saved looks</DialogTitle>
        <DialogDescription className="sr-only">
          Open, rename, copy, favourite or delete a saved look.
        </DialogDescription>
        <Input
          type="search"
          aria-label="Search saved looks"
          placeholder="Search name, tag, occasion…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="shrink-0 rounded-full px-5"
        />
        <div className="-mx-1 grid auto-rows-max gap-3 overflow-y-auto p-1 sm:grid-cols-2">
          {shown.map((outfit) => (
            <article key={outfit.id} className="rounded-3xl bg-muted p-3">
              {editing?.id === outfit.id ? (
                <form
                  className="space-y-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const title = editing.title.trim() || "Untitled look";
                    const canvas = parseDoc(outfit.canvas);
                    const values = {
                      title,
                      occasion: editing.occasion,
                      description: editing.description?.trim() || null,
                      tags: [...new Set((editing.tags ?? []).map((t) => t.trim()).filter(Boolean))],
                      // The canvas carries the title and occasion too, so keep them in step.
                      ...(canvas
                        ? { canvas: { ...canvas, title, occasion: editing.occasion } }
                        : {}),
                    };
                    action.mutate(() => updateOutfit(outfit.id, values), {
                      onSuccess: () => setEditing(null),
                    });
                  }}
                >
                  <Input
                    autoFocus
                    aria-label="Look name"
                    maxLength={120}
                    value={editing.title}
                    onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                    className="bg-card"
                  />
                  <select
                    aria-label="Occasion"
                    value={editing.occasion ?? ""}
                    onChange={(e) => setEditing({ ...editing, occasion: e.target.value || null })}
                    className="h-11 w-full rounded-xl border border-input bg-card px-2.5 text-base"
                  >
                    <option value="">No occasion</option>
                    {[
                      ...new Set([...OCCASIONS, ...(editing.occasion ? [editing.occasion] : [])]),
                    ].map((occasion) => (
                      <option key={occasion}>{occasion}</option>
                    ))}
                  </select>
                  <Textarea
                    aria-label="Description"
                    placeholder="Description"
                    maxLength={500}
                    value={editing.description ?? ""}
                    onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                    className="h-20 min-h-0 bg-card"
                  />
                  <Input
                    aria-label="Tags, separated by commas"
                    placeholder="Tags, separated by commas"
                    value={(editing.tags ?? []).join(",")}
                    onChange={(e) => setEditing({ ...editing, tags: e.target.value.split(",") })}
                    className="bg-card"
                  />
                  <div className="flex gap-2">
                    <Button type="submit" className="flex-1" disabled={action.isPending}>
                      Save
                    </Button>
                    <Button type="button" variant="outline" onClick={() => setEditing(null)}>
                      Cancel
                    </Button>
                  </div>
                </form>
              ) : (
                <>
                  <button
                    className="press block w-full text-left"
                    aria-label={`Open ${outfit.title}`}
                    onClick={() => onOpenLook(outfit)}
                  >
                    <span className="flex h-32 gap-1 rounded-2xl bg-card p-2.5">
                      {outfit.item_ids.slice(0, 4).map((id) => {
                        const item = items.get(id);
                        return item ? (
                          <span key={id} className="min-w-0 flex-1">
                            <GarmentSticker item={item} />
                          </span>
                        ) : null;
                      })}
                    </span>
                    <span className="mt-2.5 block truncate px-1 text-base font-semibold">
                      {outfit.title}
                    </span>
                    <span className="block truncate px-1 text-[0.8125rem] text-muted-foreground">
                      {[outfit.occasion, ...(outfit.tags ?? [])].filter(Boolean).join(" · ") ||
                        "No tags"}
                    </span>
                  </button>
                  {deleting === outfit.id ? (
                    <div
                      className="fade mt-1 flex min-h-11 items-center gap-2 pl-1 text-sm font-medium"
                      role="alert"
                    >
                      <span className="flex-1">Delete for good?</span>
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() =>
                          action.mutate(() => deleteOutfit(outfit.id), {
                            onSuccess: () => {
                              setDeleting(null);
                              onDeleted(outfit.id);
                            },
                          })
                        }
                      >
                        Delete
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setDeleting(null)}>
                        Keep
                      </Button>
                    </div>
                  ) : (
                    <div className="fade mt-1 flex justify-between">
                      {[
                        {
                          label: outfit.favorite ? "Unfavourite" : "Favourite",
                          icon: Heart,
                          run: () =>
                            action.mutate(() =>
                              updateOutfit(outfit.id, { favorite: !outfit.favorite }),
                            ),
                        },
                        { label: "Edit details", icon: Pencil, run: () => setEditing(outfit) },
                        {
                          label: "Duplicate",
                          icon: Copy,
                          run: () => action.mutate(() => duplicateOutfit(userId, outfit)),
                        },
                        { label: "Delete", icon: Trash2, run: () => setDeleting(outfit.id) },
                      ].map(({ label, icon: Icon, run }) => (
                        <button
                          key={label}
                          title={label}
                          aria-label={`${label}: ${outfit.title}`}
                          onClick={run}
                          className="press grid size-11 place-items-center rounded-full text-muted-foreground hover:text-foreground"
                        >
                          <Icon
                            key={label}
                            className={cn(
                              "size-4.5",
                              label === "Unfavourite" && "pop fill-clay text-clay",
                            )}
                          />
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </article>
          ))}
          {!shown.length && (
            <p className="py-8 text-center text-sm text-muted-foreground sm:col-span-2">
              {outfits.length ? "No looks match." : "Looks you save will live here."}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
