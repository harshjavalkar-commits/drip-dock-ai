import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  Bookmark,
  Check,
  FilePlus2,
  FolderOpen,
  Loader2,
  LockKeyhole,
  Redo2,
  Share2,
  Undo2,
  UnlockKeyhole,
  X,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { GarmentSticker } from "@/components/LookBoard";
import { ShareOutfit } from "@/components/ShareOutfit";
import { LooksShelf } from "@/components/outfits/LooksShelf";
import { ShufflePanel } from "@/components/outfits/ShufflePanel";
import { WardrobeTray } from "@/components/outfits/WardrobeTray";
import { isNight, Scene } from "@/components/today/Scene";
import { LazyFigure } from "@/components/today/TodayCard";
import { useFigureLook } from "@/components/today/TodaySettings";
import { Button } from "@/components/ui/button";
import { Segments } from "@/components/ui/segments";
import { useAuth } from "@/hooks/useAuth";
import { useHomeWeather, useMinute } from "@/hooks/useToday";
import { tick } from "@/lib/feel";
import type { FigureLook } from "@/lib/figure-look";
import { followsClothes, lookFor } from "@/lib/made-for";
import { localDate } from "@/lib/lookbook";
import { saveStudioLook } from "@/lib/outfits";
import { useItems, useOutfits } from "@/lib/queries";
import * as studio from "@/lib/studio";
import type { StudioDoc } from "@/lib/studio";
import { cn } from "@/lib/utils";
import type { ClothingItem, Outfit } from "@/lib/wardrobe";

export const Route = createFileRoute("/_authenticated/outfits")({
  validateSearch: z.object({
    /** Opens a saved look. */
    outfit: z.string().optional().catch(undefined),
    /** Starts a new look from comma-separated garment ids. */
    items: z.string().optional().catch(undefined),
    /** What that new look is for. */
    occasion: z.string().max(40).optional().catch(undefined),
  }),
  head: () => ({ meta: [{ title: "Outfits | DripDock" }] }),
  component: OutfitsPage,
});

/** A note about one look, which goes when another comes. */
const GONE = "look-gone";

/** Studio kept its draft here, so an open one carries over. */
const draftKey = (userId: string) => `dripdock:studio-draft:${userId}`;

function OutfitsPage() {
  const { user } = useAuth();
  const wardrobe = useItems();
  const outfits = useOutfits();
  if (wardrobe.isLoadingError || outfits.isLoadingError)
    return (
      <div className="surface m-auto p-8 max-lg:mx-5" role="alert">
        <h2 className="text-xl">Your wardrobe could not load.</h2>
        <Button
          className="mt-4"
          onClick={() => {
            void wardrobe.refetch();
            void outfits.refetch();
          }}
        >
          Try again
        </Button>
      </div>
    );
  if (!user || !wardrobe.data || !outfits.data)
    return (
      <div className="grid flex-1 place-items-center" role="status">
        <Loader2 className="animate-spin" aria-label="Opening your outfits" />
      </div>
    );
  return <Outfits userId={user.id} wardrobe={wardrobe.data} outfits={outfits.data} />;
}

/** A saved look, ready to change. One from the Stylist has no positions yet and gets them here. */
function docFromOutfit(
  outfit: Outfit,
  lookup: (id: string) => ClothingItem | undefined,
): StudioDoc {
  const saved = studio.parseDoc(outfit.canvas);
  if (saved)
    return { ...saved, outfitId: outfit.id, title: outfit.title, occasion: outfit.occasion };
  const blank: StudioDoc = {
    ...studio.newDoc(),
    outfitId: outfit.id,
    title: outfit.title,
    occasion: outfit.occasion,
  };
  return studio.applyOutfit(blank, outfit.item_ids, lookup);
}

function Outfits({
  userId,
  wardrobe,
  outfits,
}: {
  userId: string;
  wardrobe: ClothingItem[];
  outfits: Outfit[];
}) {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();
  const items = useMemo(() => new Map(wardrobe.map((item) => [item.id, item])), [wardrobe]);
  const lookup = useCallback((id: string) => items.get(id), [items]);
  const [own] = useFigureLook();
  const now = useMinute();
  const weather = useHomeWeather(localDate(now)).weather.data ?? null;

  const [history, setHistory] = useState(() => {
    let draft: StudioDoc | null = null;
    try {
      draft = studio.parseDoc(JSON.parse(localStorage.getItem(draftKey(userId)) ?? "null"));
    } catch {
      // An unreadable draft is the same as no draft.
    }
    return studio.startHistory(draft ?? studio.newDoc());
  });
  const doc = history.present;
  const [panel, setPanel] = useState<"wardrobe" | "wearing" | "shuffle">("wardrobe");
  const [shelf, setShelf] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedDoc, setSavedDoc] = useState<StudioDoc | null>(null);
  const stage = useRef<HTMLDivElement>(null);

  const edit = useCallback(
    (change: (doc: StudioDoc) => StudioDoc) =>
      setHistory((h) => studio.commit(h, change(h.present))),
    [],
  );
  const tweak = (change: (doc: StudioDoc) => StudioDoc) =>
    setHistory((h) => studio.amend(h, change(h.present)));

  // The same pieces keep the same list, so that a new name doesn't dress the character again.
  const ids = studio.garmentIds(doc).join();
  const pieces = useMemo(
    () =>
      ids
        .split(",")
        .map((id) => items.get(id))
        .filter((item) => !!item),
    [ids, items],
  );
  const wearing = useMemo(() => studio.wearable(pieces), [pieces]);
  const body = lookFor(own, wearing, doc.model).body;

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(draftKey(userId), JSON.stringify(doc));
      } catch {
        // Storage can be full or blocked; saving to the account still works.
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [doc, userId]);

  // Links from other screens. Loading is an ordinary edit, so undo brings the old outfit back.
  useEffect(() => {
    if (!search.outfit && !search.items) return;
    const outfit = search.outfit ? outfits.find((o) => o.id === search.outfit) : undefined;
    toast.dismiss(GONE);
    if (outfit) edit(() => docFromOutfit(outfit, lookup));
    else if (search.items) {
      const given = search.items.split(",");
      const next = studio.applyOutfit(
        { ...studio.newDoc(), occasion: search.occasion ?? null },
        given,
        lookup,
      );
      // One piece is the start of an outfit: it stays on while the rest is shuffled around it.
      edit(() => (given.length === 1 ? studio.toggleLock(next, given[0]!) : next));
      if (given.length === 1) setPanel("shuffle");
    } else toast("That look is no longer in your collection.");
    void navigate({ search: {}, replace: true });
  }, [search.outfit, search.items, search.occasion, outfits, lookup, edit, navigate]);

  function putOn(item: ClothingItem) {
    const next = studio.wear(doc, item.id, lookup);
    if (next.held) {
      toast(`${items.get(next.held)?.name ?? "A piece"} is locked. Unlock it to change it.`);
      return;
    }
    edit(() => next.doc);
  }
  function takeOff(item: ClothingItem) {
    const next = studio.takeOff(doc, item.id);
    if (next === doc) toast(`${item.name} is locked. Unlock it to take it off.`);
    else edit(() => next);
  }
  const has = (item: ClothingItem) => pieces.includes(item);

  async function save() {
    if (saving || !pieces.length) return;
    setSaving(true);
    try {
      const id = await saveStudioLook(userId, doc);
      setHistory((h) => studio.linkOutfit(h, doc.draftId, id));
      setSavedDoc({ ...doc, outfitId: id });
      await queryClient.invalidateQueries({ queryKey: ["outfits"] });
      toast.success("Look saved.");
    } catch (error) {
      toast.error("Your look wasn't saved.", {
        description: error instanceof Error ? error.message : "Try again.",
      });
    } finally {
      setSaving(false);
    }
  }
  const isSaved = useMemo(
    () => !!savedDoc && JSON.stringify(savedDoc) === JSON.stringify(doc),
    [savedDoc, doc],
  );

  const keys = useRef<(event: KeyboardEvent) => void>(() => {});
  keys.current = (event) => {
    if ((event.target as HTMLElement).closest("input, textarea, select, [role=dialog]")) return;
    if (!event.metaKey && !event.ctrlKey) return;
    const key = event.key.toLowerCase();
    const run = {
      z: () => setHistory(event.shiftKey ? studio.redo : studio.undo),
      y: () => setHistory(studio.redo),
      s: () => void save(),
    }[key];
    if (!run) return;
    event.preventDefault();
    run();
  };
  useEffect(() => {
    const listen = (event: KeyboardEvent) => keys.current(event);
    window.addEventListener("keydown", listen);
    return () => {
      window.removeEventListener("keydown", listen);
      toast.dismiss(GONE);
    };
  }, []);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-0.5 px-2 py-1.5 lg:border-b lg:bg-card lg:px-4 lg:py-2">
        <input
          aria-label="Look name"
          value={doc.title}
          maxLength={120}
          onChange={(event) => tweak((d) => ({ ...d, title: event.target.value }))}
          enterKeyHint="done"
          onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
          className="h-11 min-w-0 flex-1 truncate rounded-xl bg-transparent px-2 text-lg font-semibold tracking-tight focus:bg-card"
        />
        <Tool
          icon={FilePlus2}
          label="New look"
          onClick={() => {
            toast.dismiss(GONE);
            edit(() => studio.newDoc());
          }}
        />
        <Tool icon={FolderOpen} label="Saved looks" onClick={() => setShelf(true)} />
        <Button
          aria-busy={saving}
          className="ml-1 h-10 px-4"
          disabled={!pieces.length || saving || isSaved}
          onClick={() => void save()}
        >
          {saving ? (
            <Loader2 className="animate-spin" />
          ) : isSaved ? (
            <Check className="pop" />
          ) : (
            <Bookmark />
          )}
          {isSaved ? "Saved" : "Save"}
        </Button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row short:flex-row">
        <div
          ref={stage}
          data-testid="outfit-stage"
          className={cn(
            "relative min-h-0 min-w-0 flex-1 overflow-hidden max-lg:mx-3 max-lg:rounded-3xl",
            isNight(now.getHours()) ? "bg-[#1b1f45]" : "bg-[#a9d6dc]",
          )}
        >
          <div key={weather?.sky ?? ""} className="fade absolute inset-0">
            <Scene weather={weather} hour={now.getHours()} />
          </div>
          <Suspense>
            <LazyFigure
              items={wearing}
              look={own}
              model={doc.model ?? null}
              className="!absolute inset-x-0 bottom-3 top-2 max-lg:top-12"
            />
          </Suspense>
          {!pieces.length && (
            <p className="glass fade pointer-events-none absolute inset-x-6 top-16 mx-auto max-w-64 rounded-2xl px-4 py-3 text-center text-[0.9375rem] font-medium">
              Tap your clothes to put them on, or shuffle a whole outfit.
            </p>
          )}
          <div className="absolute left-2.5 top-2.5 flex gap-1.5">
            <Tool
              glass
              icon={Undo2}
              label="Undo"
              disabled={!history.past.length}
              onClick={() => setHistory(studio.undo)}
            />
            <Tool
              glass
              icon={Redo2}
              label="Redo"
              disabled={!history.future.length}
              onClick={() => setHistory(studio.redo)}
            />
          </div>
          <div className="glass absolute right-2.5 top-2.5 rounded-full">
            <Segments
              className="w-38 bg-transparent"
              options={[
                ["male", "Man"],
                ["female", "Woman"],
              ]}
              value={body}
              onChange={(key) => {
                const model = key as FigureLook["body"];
                // Back to what the clothes say needs no choice of its own.
                const same = lookFor(own, wearing).body === model;
                edit(({ model: _before, ...d }) => (same ? d : { ...d, model }));
              }}
            />
          </div>
          {wearing.length > 0 && (
            <ShareOutfit title={doc.title} weather={weather} hour={now.getHours()}>
              <Button className="absolute bottom-2.5 right-2.5 h-11 bg-sun px-4 text-sun-foreground hover:bg-sun/90">
                <Share2 /> Share
              </Button>
            </ShareOutfit>
          )}
        </div>
        <aside className="flex h-54 shrink-0 flex-col overflow-hidden rounded-t-3xl bg-card shadow-[var(--shadow-lift)] max-lg:mx-3 max-lg:mt-2 max-lg:rounded-3xl short:mt-0 short:h-auto short:w-76 lg:h-auto lg:w-80 lg:rounded-none lg:border-l lg:shadow-none">
          <Segments
            tabs
            label="Outfit panels"
            value={panel}
            onChange={(key) => setPanel(key as typeof panel)}
            options={[
              ["wardrobe", "Wardrobe"],
              ["wearing", pieces.length ? `Wearing ${pieces.length}` : "Wearing"],
              ["shuffle", "Shuffle"],
            ]}
            className="mx-3 mt-3 shrink-0"
          />
          <div
            key={panel}
            role="tabpanel"
            className={cn(
              "fade min-h-0 flex-1",
              panel === "wardrobe" ? "flex flex-col overflow-hidden" : "overflow-y-auto",
            )}
          >
            {panel === "wardrobe" && (
              <WardrobeTray
                items={wardrobe}
                used={new Set(pieces.map((i) => i.id))}
                onAdd={(item) => (has(item) ? takeOff(item) : putOn(item))}
                onDrop={(item, x, y) => {
                  const at = stage.current?.getBoundingClientRect();
                  if (at && x >= at.left && x <= at.right && y >= at.top && y <= at.bottom)
                    putOn(item);
                }}
              />
            )}
            {panel === "wearing" && (
              <Wearing
                pieces={pieces}
                hidden={pieces.filter((item) => !wearing.includes(item))}
                locked={doc.objects.filter((o) => o.locked).map((o) => o.itemId)}
                onLock={(item) => edit((d) => studio.toggleLock(d, item.id))}
                onTakeOff={takeOff}
              />
            )}
            {panel === "shuffle" && (
              <ShufflePanel
                key={doc.draftId}
                doc={doc}
                items={items}
                mixed={!followsClothes(own)}
                onApply={(given, occasion) =>
                  edit((d) => ({ ...studio.applyOutfit(d, given, lookup), occasion }))
                }
              />
            )}
          </div>
        </aside>
      </div>
      <LooksShelf
        open={shelf}
        onOpenChange={setShelf}
        outfits={outfits}
        items={items}
        userId={userId}
        onOpenLook={(outfit) => {
          toast.dismiss(GONE);
          const next = docFromOutfit(outfit, lookup);
          edit(() => next);
          setSavedDoc(outfit.canvas ? next : null);
          setShelf(false);
          const gone = outfit.item_ids.filter((id) => !items.has(id)).length;
          if (gone)
            toast(
              `${gone === 1 ? "One piece" : `${gone} pieces`} in this look left your wardrobe.`,
              { id: GONE },
            );
        }}
        onDeleted={(id) => {
          // Keep the outfit on: saving it again simply creates a new look.
          if (doc.outfitId === id) {
            setHistory((h) => studio.linkOutfit(h, doc.draftId, null));
            setSavedDoc(null);
          }
        }}
      />
    </div>
  );
}

/** What is on, with a lock for each piece that a shuffle has to leave alone. */
function Wearing({
  pieces,
  hidden,
  locked,
  onLock,
  onTakeOff,
}: {
  pieces: ClothingItem[];
  hidden: ClothingItem[];
  locked: (string | undefined)[];
  onLock: (item: ClothingItem) => void;
  onTakeOff: (item: ClothingItem) => void;
}) {
  if (!pieces.length)
    return <p className="p-5 text-[0.9375rem] text-muted-foreground">Nothing on yet.</p>;
  return (
    <ul className="px-3 py-1.5">
      {pieces.map((item) => {
        const held = locked.includes(item.id);
        return (
          <li key={item.id} className="flex items-center gap-1">
            <Link
              to="/item/$itemId"
              params={{ itemId: item.id }}
              className="press flex min-w-0 flex-1 items-center gap-3 rounded-2xl p-1"
            >
              <span className="size-11 shrink-0 rounded-xl bg-muted p-1">
                <GarmentSticker item={item} />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[0.9375rem] font-medium">{item.name}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {hidden.includes(item)
                    ? "Not shown: another piece takes its place"
                    : item.brand || item.category}
                </span>
              </span>
            </Link>
            <Tool
              icon={held ? LockKeyhole : UnlockKeyhole}
              label={`${held ? "Unlock" : "Lock"} ${item.name}`}
              pressed={held}
              onClick={() => {
                tick();
                onLock(item);
              }}
            />
            <Tool icon={X} label={`Take off ${item.name}`} onClick={() => onTakeOff(item)} />
          </li>
        );
      })}
    </ul>
  );
}

function Tool({
  icon: Icon,
  label,
  onClick,
  disabled,
  pressed,
  glass,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
  glass?: boolean;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "press relative grid size-10 shrink-0 place-items-center rounded-full before:absolute before:-inset-1 hover:bg-accent disabled:opacity-40",
        glass && "glass size-11",
        pressed && "bg-accent text-primary",
      )}
    >
      <Icon className="size-5" strokeWidth={1.7} />
    </button>
  );
}
