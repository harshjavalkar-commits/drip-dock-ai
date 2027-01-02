import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Bookmark,
  Check,
  Download,
  Loader2,
  LockKeyhole,
  Share2,
  Shuffle,
  UnlockKeyhole,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { useItems, useOutfits } from "@/lib/queries";
import { supabase } from "@/lib/supabase";
import { fetchMiniYou } from "@/lib/miniyou";
import {
  LOOK_MOODS,
  LOOK_THEMES,
  SLOTS,
  itemSlot,
  remixLook,
  toggleLookItem,
  type LookSlot,
  type LookTheme,
} from "@/lib/lookbook";
import { exportLook } from "@/lib/export-look";
import { PageHeader } from "@/components/AppShell";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { tick } from "@/lib/feel";
import { LookBoard, GarmentSticker } from "@/components/LookBoard";
import { useSignedUrl } from "@/components/ItemImage";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/looks")({
  head: () => ({ meta: [{ title: "Your next look — DripDock" }] }),
  component: Looks,
});
function Looks() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const wardrobe = useItems();
  const outfits = useOutfits();
  const items = useMemo(() => wardrobe.data ?? [], [wardrobe.data]);
  const [ids, setIds] = useState<string[]>([]);
  const [locked, setLocked] = useState<string[]>([]);
  const [slot, setSlot] = useState<LookSlot>("All");
  const [search, setSearch] = useState("");
  const [theme, setTheme] = useState<LookTheme>("paper");
  const [mood, setMood] = useState<string>("Everyday");
  const [title, setTitle] = useState("The everyday edit");
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [shareFile, setShareFile] = useState<File | null>(null);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [signature, setSignature] = useState(false);
  const { data: miniYou } = useQuery({
    queryKey: ["mini-you", user?.id],
    enabled: !!user,
    queryFn: () => fetchMiniYou(user!.id),
    retry: false,
  });
  const { data: miniYouUrl } = useSignedUrl(miniYou?.image_url);
  const selected = useMemo(
    () => ids.map((id) => items.find((i) => i.id === id)).filter((i) => !!i),
    [ids, items],
  );
  const filtered = items.filter(
    (i) =>
      (slot === "All" || itemSlot(i.category) === slot) &&
      `${i.name} ${i.category} ${i.color ?? ""}`.toLowerCase().includes(search.toLowerCase()),
  );
  const saved = (outfits.data ?? []).some(
    (o) =>
      o.title === title.trim() &&
      o.occasion === mood &&
      o.item_ids.join(",") === selected.map((i) => i.id).join(",") &&
      o.explanation === `DripDock studio · ${theme}`,
  );
  useEffect(() => {
    if (!shareFile) {
      setShareUrl(null);
      return;
    }
    const url = URL.createObjectURL(shareFile);
    setShareUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [shareFile]);
  function choose(id: string) {
    if (!ids.includes(id) && ids.length >= 6) {
      toast("Keep this look to six pieces. Remove one to add another.");
      return;
    }
    setIds((previous) => toggleLookItem(previous, id));
    setLocked((previous) => previous.filter((i) => i !== id));
  }
  async function save() {
    if (!user || !selected.length || saving) return;
    setSaving(true);
    try {
      const { error } = await supabase.from("outfits").insert({
        user_id: user.id,
        title: title.trim() || "My look",
        occasion: mood,
        item_ids: selected.map((i) => i.id),
        explanation: `DripDock studio · ${theme}`,
      });
      if (error) throw error;
      await queryClient.invalidateQueries({ queryKey: ["outfits"] });
      toast.success("Saved to your looks.");
    } catch {
      toast.error("Could not save your look. Try again.");
    } finally {
      setSaving(false);
    }
  }
  async function prepareShare() {
    setExporting(true);
    try {
      setShareFile(
        await exportLook({
          items: selected,
          title,
          mood,
          theme,
          miniYouPath: signature ? miniYou?.image_url : null,
        }),
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not prepare your card.");
    } finally {
      setExporting(false);
    }
  }
  async function share() {
    if (!shareFile) return;
    try {
      await navigator.share({ files: [shareFile], title: "My DripDock look" });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError"))
        toast.error("Sharing is unavailable. Use Download instead.");
    }
  }
  return (
    <>
      <PageHeader
        title="Quick cards"
        description="Pick a few pieces and share them as a picture."
      />
      {wardrobe.isLoadingError ? (
        <div className="surface p-8" role="alert">
          <h2 className="text-xl">Your wardrobe could not load.</h2>
          <Button className="mt-4" onClick={() => void wardrobe.refetch()}>
            Try again
          </Button>
        </div>
      ) : wardrobe.isLoading ? (
        <div role="status" aria-label="Opening your wardrobe">
          <div className="waiting h-10 w-4/5 rounded-full" />
          <div className="waiting mt-6 aspect-[4/5] max-w-[480px] rounded-3xl" />
        </div>
      ) : (
        <>
          <div className="bleed mb-5 gap-2" aria-label="Look occasion">
            {LOOK_MOODS.map((m) => (
              <button key={m} onClick={() => setMood(m)} aria-pressed={mood === m} className="chip">
                {m}
              </button>
            ))}
          </div>
          <div className="grid items-start gap-7 lg:grid-cols-[1.1fr_1fr]">
            <section className="min-w-0 lg:sticky lg:top-8" aria-label="Your outfit card">
              <LookBoard
                items={selected}
                title={title}
                mood={mood}
                theme={theme}
                miniYouUrl={signature ? miniYouUrl : null}
              />
              <div className="mt-5 flex items-center justify-center gap-3" aria-label="Card theme">
                {Object.entries(LOOK_THEMES).map(([key, value]) => (
                  <button
                    key={key}
                    title={value.label}
                    aria-label={`${value.label} theme`}
                    aria-pressed={theme === key}
                    onClick={() => setTheme(key as LookTheme)}
                    className={cn(
                      "press grid size-11 place-items-center rounded-full ring-1 ring-inset ring-black/10 outline-2 outline-offset-2 outline-transparent",
                      theme === key && "outline-primary",
                    )}
                    style={{ background: value.background, color: value.ink }}
                  >
                    {theme === key && <Check size={18} className="pop" />}
                  </button>
                ))}
              </div>
              <label className="eyebrow mt-5 block">
                Name your edit
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={60}
                  className="mt-2 text-foreground"
                  placeholder="The everyday edit"
                />
              </label>
              {miniYouUrl ? (
                <label className="mt-3 flex min-h-11 items-center justify-between gap-3 text-[0.9375rem]">
                  Add my MiniYou signature
                  <Switch checked={signature} onCheckedChange={setSignature} />
                </label>
              ) : (
                <p className="mt-3 text-sm text-muted-foreground">
                  <Link
                    to="/miniyou"
                    className="font-medium text-primary underline underline-offset-4"
                  >
                    Add a MiniYou signature
                  </Link>
                </p>
              )}
              <div className="mt-4 grid grid-cols-2 gap-2.5">
                <Button
                  variant="outline"
                  className="h-12"
                  disabled={!selected.length || saving || saved}
                  onClick={() => void save()}
                >
                  {saving ? (
                    <Loader2 className="animate-spin" size={16} />
                  ) : saved ? (
                    <Check size={16} className="pop" />
                  ) : (
                    <Bookmark size={16} />
                  )}{" "}
                  {saved ? "Saved" : "Save look"}
                </Button>
                <Button
                  className="h-12"
                  disabled={!selected.length || exporting}
                  onClick={() => void prepareShare()}
                >
                  {exporting ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <Share2 size={16} />
                  )}{" "}
                  {exporting ? "Preparing…" : "Share look"}
                </Button>
              </div>
            </section>
            <section className="surface min-w-0 p-5 sm:p-6" aria-label="Choose wardrobe pieces">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-xl">Your pieces</h2>
                </div>
                <span className="shrink-0 rounded-full bg-muted px-3 py-1.5 text-sm font-medium tabular-nums">
                  {selected.length}/6
                </span>
              </div>
              {selected.length > 0 && (
                <div className="my-4 rounded-2xl bg-muted p-1.5">
                  {selected.map((item) => (
                    <div key={item.id} className="fade flex items-center rounded-xl pl-2.5">
                      <span className="min-w-0 flex-1 truncate text-[0.9375rem]">{item.name}</span>
                      <button
                        className="press grid size-11 place-items-center rounded-full"
                        aria-label={`${locked.includes(item.id) ? "Unlock" : "Keep"} ${item.name} during shuffle`}
                        aria-pressed={locked.includes(item.id)}
                        onClick={() =>
                          setLocked((previous) =>
                            previous.includes(item.id)
                              ? previous.filter((i) => i !== item.id)
                              : [...previous, item.id],
                          )
                        }
                      >
                        {locked.includes(item.id) ? (
                          <LockKeyhole size={18} className="text-primary" />
                        ) : (
                          <UnlockKeyhole size={18} className="text-muted-foreground" />
                        )}
                      </button>
                      <button
                        aria-label={`Remove ${item.name}`}
                        className="press grid size-11 place-items-center rounded-full"
                        onClick={() => choose(item.id)}
                      >
                        <X size={18} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <Button
                variant="outline"
                disabled={!items.length}
                className="mt-4 h-12 w-full"
                onClick={() => {
                  tick();
                  setIds(remixLook(items, locked));
                }}
              >
                <Shuffle size={16} />
                Remix my pieces
              </Button>
              <p className="mb-5 mt-2 text-center text-[0.8125rem] text-muted-foreground">
                Lock a piece to keep it in the mix.
              </p>
              <Input
                type="search"
                aria-label="Find a wardrobe piece"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Find a piece…"
                className="rounded-full px-5"
              />
              <div className="-mx-5 my-4 flex gap-2 overflow-x-auto px-5 [scrollbar-width:none] sm:-mx-6 sm:px-6">
                {SLOTS.map((s) => (
                  <button
                    key={s}
                    aria-pressed={slot === s}
                    onClick={() => setSlot(s)}
                    className="chip"
                  >
                    {s}
                  </button>
                ))}
              </div>
              {filtered.length ? (
                <div className="grid grid-cols-3 gap-2.5 lg:max-h-[560px] lg:overflow-y-auto lg:p-1">
                  {filtered.map((item) => (
                    <button
                      key={item.id}
                      aria-pressed={ids.includes(item.id)}
                      aria-label={`Select ${item.name}`}
                      onClick={() => {
                        tick();
                        choose(item.id);
                      }}
                      className={cn(
                        "press relative min-w-0 rounded-2xl p-2 text-left ring-2 ring-inset",
                        ids.includes(item.id)
                          ? "bg-accent ring-primary"
                          : "bg-muted ring-transparent",
                      )}
                    >
                      <div className="aspect-[3/4]">
                        <GarmentSticker item={item} />
                      </div>
                      <span className="mt-1.5 block truncate text-xs font-medium">{item.name}</span>
                      {ids.includes(item.id) && (
                        <span className="pop absolute right-1.5 top-1.5 rounded-full bg-primary p-1 text-primary-foreground">
                          <Check size={12} />
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="py-10 text-center">
                  <p className="text-xl font-semibold">
                    {items.length ? "No pieces match." : "Start with three favourites."}
                  </p>
                  <p className="mt-2 text-sm text-muted-foreground">
                    {items.length
                      ? "Try another category or search."
                      : "A top, a bottom and your go-to shoes."}
                  </p>
                  {!items.length && (
                    <Button asChild className="mt-5">
                      <Link to="/upload">
                        Add your first piece
                        <ArrowRight size={16} />
                      </Link>
                    </Button>
                  )}
                </div>
              )}
            </section>
          </div>
          <section className="mt-12">
            <h2 className="mb-4 text-[1.375rem]">Saved looks</h2>
            {outfits.isLoadingError ? (
              <p role="alert" className="text-sm">
                Saved looks could not load.{" "}
                <button className="underline" onClick={() => void outfits.refetch()}>
                  Retry
                </button>
              </p>
            ) : outfits.isLoading ? (
              <p role="status" className="text-sm text-muted-foreground">
                Loading saved looks…
              </p>
            ) : !outfits.data?.length ? (
              <p className="rounded-2xl border-2 border-dashed border-input p-6 text-[0.9375rem] text-muted-foreground">
                Save your first look and it will be waiting here.
              </p>
            ) : (
              <div className="bleed snap-x gap-3 pb-4">
                {outfits.data.map((outfit) => (
                  <button
                    key={outfit.id}
                    className="surface press w-56 shrink-0 snap-start p-3.5 text-left"
                    onClick={() => {
                      const remaining = outfit.item_ids.filter((id) =>
                        items.some((item) => item.id === id),
                      );
                      setIds(remaining.slice(0, 6));
                      setTitle(outfit.title);
                      setMood(outfit.occasion ?? "Everyday");
                      setLocked([]);
                      const savedTheme = outfit.explanation?.replace("DripDock studio · ", "");
                      if (savedTheme && savedTheme in LOOK_THEMES)
                        setTheme(savedTheme as LookTheme);
                      if (remaining.length < outfit.item_ids.length)
                        toast("Some pieces in this look are no longer in your wardrobe.");
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                  >
                    <div className="mb-3 flex h-30 gap-1 overflow-hidden rounded-2xl bg-muted p-2.5">
                      {outfit.item_ids.slice(0, 3).map((id) => {
                        const item = items.find((i) => i.id === id);
                        return item ? (
                          <div key={id} className="min-w-0 flex-1">
                            <GarmentSticker item={item} />
                          </div>
                        ) : null;
                      })}
                    </div>
                    <p className="truncate px-1 font-semibold">{outfit.title}</p>
                    <p className="mt-0.5 truncate px-1 text-[0.8125rem] text-muted-foreground">
                      {outfit.occasion ?? "Your edit"} · Tap to remix
                    </p>
                  </button>
                ))}
              </div>
            )}
          </section>
        </>
      )}
      <Dialog
        open={!!shareFile}
        onOpenChange={(open) => {
          if (!open) setShareFile(null);
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-sm">
          <DialogTitle>Ready to share</DialogTitle>
          <DialogDescription>
            Share your card or save it to your photos. Your wardrobe stays private.
          </DialogDescription>
          {shareUrl && (
            <img
              src={shareUrl}
              alt="Your exported outfit card"
              className="mx-auto max-h-[48dvh] rounded-xl"
            />
          )}
          <div className="flex gap-2">
            {shareFile &&
              typeof navigator !== "undefined" &&
              navigator.canShare?.({ files: [shareFile] }) && (
                <Button className="h-12 flex-1" onClick={() => void share()}>
                  <Share2 size={16} />
                  Share
                </Button>
              )}
            {shareUrl && (
              <Button asChild variant="outline" className="h-12 flex-1">
                <a href={shareUrl} download={shareFile?.name}>
                  <Download size={16} />
                  Download
                </a>
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
