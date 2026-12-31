import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Copy, Heart, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { GarmentSticker } from "@/components/LookBoard";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { deleteOutfit, duplicateOutfit, updateOutfit } from "@/lib/outfits";
import { parseDoc } from "@/lib/studio";
import type { ClothingItem, Outfit } from "@/lib/wardrobe";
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
        <DialogTitle className="text-3xl">Saved looks</DialogTitle>
        <DialogDescription className="sr-only">
          Open, rename, copy, favourite or delete a saved look.
        </DialogDescription>
        <input
          type="search"
          aria-label="Search saved looks"
          placeholder="Search name, tag, occasion…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="h-11 rounded-full border bg-background px-4 text-sm"
        />
        <div className="grid gap-3 overflow-y-auto p-1 sm:grid-cols-2">
          {shown.map((outfit) => (
            <article key={outfit.id} className="rounded-2xl border bg-card p-3">
              {editing?.id === outfit.id ? (
                <form
                  className="space-y-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const title = editing.title.trim() || "Untitled look";
                    const canvas = parseDoc(outfit.canvas);
                    const values = {
                      title,
                      description: editing.description?.trim() || null,
                      tags: [...new Set((editing.tags ?? []).map((t) => t.trim()).filter(Boolean))],
                      // The canvas carries the title too, so keep the two in step.
                      ...(canvas ? { canvas: { ...canvas, title } } : {}),
                    };
                    action.mutate(() => updateOutfit(outfit.id, values), {
                      onSuccess: () => setEditing(null),
                    });
                  }}
                >
                  <input
                    autoFocus
                    aria-label="Look name"
                    maxLength={120}
                    value={editing.title}
                    onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                    className="h-10 w-full rounded-xl border bg-background px-3 text-sm"
                  />
                  <textarea
                    aria-label="Description"
                    placeholder="Description"
                    maxLength={500}
                    value={editing.description ?? ""}
                    onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                    className="h-16 w-full rounded-xl border bg-background p-3 text-sm"
                  />
                  <input
                    aria-label="Tags, separated by commas"
                    placeholder="Tags, separated by commas"
                    value={(editing.tags ?? []).join(",")}
                    onChange={(e) => setEditing({ ...editing, tags: e.target.value.split(",") })}
                    className="h-10 w-full rounded-xl border bg-background px-3 text-sm"
                  />
                  <div className="flex gap-2">
                    <Button
                      type="submit"
                      className="flex-1 rounded-full"
                      disabled={action.isPending}
                    >
                      Save
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="rounded-full"
                      onClick={() => setEditing(null)}
                    >
                      Cancel
                    </Button>
                  </div>
                </form>
              ) : (
                <>
                  <button
                    className="block w-full text-left"
                    aria-label={`Open ${outfit.title}`}
                    onClick={() => onOpenLook(outfit)}
                  >
                    <span className="flex h-28 gap-1 rounded-xl bg-background p-2">
                      {outfit.item_ids.slice(0, 4).map((id) => {
                        const item = items.get(id);
                        return item ? (
                          <span key={id} className="min-w-0 flex-1">
                            <GarmentSticker item={item} />
                          </span>
                        ) : null;
                      })}
                    </span>
                    <span className="mt-2 block truncate text-sm font-medium">{outfit.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {[outfit.occasion, ...(outfit.tags ?? [])].filter(Boolean).join(" · ") ||
                        "No tags"}
                    </span>
                  </button>
                  {deleting === outfit.id ? (
                    <div className="mt-2 flex items-center gap-2 text-xs" role="alert">
                      <span className="flex-1">Delete for good?</span>
                      <Button
                        size="sm"
                        variant="destructive"
                        className="rounded-full"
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
                      <Button
                        size="sm"
                        variant="outline"
                        className="rounded-full"
                        onClick={() => setDeleting(null)}
                      >
                        Keep
                      </Button>
                    </div>
                  ) : (
                    <div className="mt-1 flex justify-end">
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
                          className="grid h-10 w-10 place-items-center rounded-full text-muted-foreground hover:text-foreground"
                        >
                          <Icon
                            size={15}
                            className={cn(label === "Unfavourite" && "fill-clay text-clay")}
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
