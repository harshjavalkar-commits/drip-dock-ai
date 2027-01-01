import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowDownToLine,
  ArrowUpToLine,
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FilePlus2,
  FolderOpen,
  Grid3x3,
  Group,
  Loader2,
  LockKeyhole,
  Magnet,
  Redo2,
  RotateCcw,
  Trash2,
  Type,
  Undo2,
  Ungroup,
  UnlockKeyhole,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { Segments } from "@/components/ui/segments";
import { Button } from "@/components/ui/button";
import { ExportDialog } from "@/components/studio/ExportDialog";
import { LooksShelf } from "@/components/studio/LooksShelf";
import { ShufflePanel } from "@/components/studio/ShufflePanel";
import { StudioCanvas } from "@/components/studio/StudioCanvas";
import { WardrobeTray } from "@/components/studio/WardrobeTray";
import { useAuth } from "@/hooks/useAuth";
import { saveStudioLook } from "@/lib/outfits";
import { useItems, useOutfits } from "@/lib/queries";
import * as studio from "@/lib/studio";
import type { StudioDoc, StudioObject } from "@/lib/studio";
import type { ClothingItem, Outfit } from "@/lib/wardrobe";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/studio")({
  validateSearch: z.object({
    /** Opens a saved look. */
    outfit: z.string().optional().catch(undefined),
    /** Starts a new look from comma-separated garment ids. */
    items: z.string().optional().catch(undefined),
    /** What that new look is for. */
    occasion: z.string().max(40).optional().catch(undefined),
  }),
  head: () => ({ meta: [{ title: "Dock Studio | DripDock" }] }),
  component: StudioPage,
});

const draftKey = (userId: string) => `dripdock:studio-draft:${userId}`;

function StudioPage() {
  const { user } = useAuth();
  const wardrobe = useItems();
  const outfits = useOutfits();
  if (wardrobe.isError || outfits.isError)
    return (
      <div className="surface m-auto p-8 max-lg:mx-5" role="alert">
        <h2 className="text-xl">The studio could not load your wardrobe.</h2>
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
        <Loader2 className="animate-spin" aria-label="Opening the studio" />
      </div>
    );
  return <Studio userId={user.id} wardrobe={wardrobe.data} outfits={outfits.data} />;
}

/** A saved look as a canvas. Looks saved before Dock Studio are laid out automatically. */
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

function Studio({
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
  const aspects = useRef(new Map<string, number>());
  const lookup = useCallback(
    (id: string) => {
      const item = items.get(id);
      return item && { ...item, aspect: aspects.current.get(id) };
    },
    [items],
  );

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
  const [selected, setSelected] = useState<string[]>([]);
  const [clipboard, setClipboard] = useState<StudioObject[]>([]);
  const [snap, setSnap] = useState({ grid: false, guides: true });
  const [panel, setPanel] = useState<"wardrobe" | "shuffle" | "canvas">("wardrobe");
  const [shelf, setShelf] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedDoc, setSavedDoc] = useState<StudioDoc | null>(null);
  const stage = useRef<HTMLDivElement>(null);

  // Undo can remove objects that are still in the selection.
  const selection = useMemo(
    () => selected.filter((id) => doc.objects.some((o) => o.id === id)),
    [selected, doc.objects],
  );
  const chosen = doc.objects.filter((o) => selection.includes(o.id));
  const allLocked = chosen.length > 0 && chosen.every((o) => o.locked);
  const text = chosen.length === 1 && chosen[0]!.kind === "text" ? chosen[0]! : null;

  const edit = useCallback(
    (change: (doc: StudioDoc) => StudioDoc) =>
      setHistory((h) => studio.commit(h, change(h.present))),
    [],
  );
  const tweak = useCallback(
    (change: (doc: StudioDoc) => StudioDoc) =>
      setHistory((h) => studio.amend(h, change(h.present))),
    [],
  );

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

  // Links from other screens. Loading is an ordinary edit, so undo brings the old canvas back.
  useEffect(() => {
    if (!search.outfit && !search.items) return;
    const outfit = search.outfit ? outfits.find((o) => o.id === search.outfit) : undefined;
    if (outfit) edit(() => docFromOutfit(outfit, lookup));
    else if (search.items)
      edit(() =>
        studio.applyOutfit(
          { ...studio.newDoc(), occasion: search.occasion ?? null },
          search.items!.split(","),
          lookup,
        ),
      );
    else toast("That look is no longer in your collection.");
    void navigate({ search: {}, replace: true });
  }, [search.outfit, search.items, search.occasion, outfits, lookup, edit, navigate]);

  const onAspect = useCallback(
    (itemId: string, aspect: number) => {
      aspects.current.set(itemId, aspect);
      tweak((d) => {
        const off = d.objects.filter(
          (o) => o.itemId === itemId && Math.abs(o.w / o.h / aspect - 1) > 0.02,
        );
        return studio.updateObjects(
          d,
          off.map((o) => o.id),
          (o) => ({ ...o, ...studio.contain(o, aspect) }),
        );
      });
    },
    [tweak],
  );

  function add(item: ClothingItem, at?: { x: number; y: number }) {
    const next = studio.addGarment(doc, lookup(item.id)!, lookup, at);
    edit(() => next.doc);
    setSelected([next.id]);
  }
  function drop(item: ClothingItem, clientX: number, clientY: number) {
    const rect = stage.current?.getBoundingClientRect();
    if (!rect) return;
    const x = ((clientX - rect.left) / rect.width) * doc.width;
    const y = ((clientY - rect.top) / rect.height) * doc.height;
    if (x >= 0 && y >= 0 && x <= doc.width && y <= doc.height) add(item, { x, y });
  }
  function paste(source: StudioObject[]) {
    const next = studio.pasteObjects(doc, source);
    edit(() => next.doc);
    setSelected(next.ids);
  }
  async function save() {
    if (saving || !doc.objects.length) return;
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

  const keyHandler = useRef<(event: KeyboardEvent) => void>(() => {});
  keyHandler.current = (event) => {
    const target = event.target as HTMLElement;
    if (target.closest("input, textarea, select, [role=dialog]") || shelf || exporting) return;
    const mod = event.metaKey || event.ctrlKey;
    const key = event.key.toLowerCase();
    const run = (action: () => void) => {
      event.preventDefault();
      action();
    };
    if (mod && key === "z")
      return run(() => setHistory(event.shiftKey ? studio.redo : studio.undo));
    if (mod && key === "y") return run(() => setHistory(studio.redo));
    if (mod && key === "s") return run(() => void save());
    if (mod && key === "a") return run(() => setSelected(doc.objects.map((o) => o.id)));
    if (mod && key === "v" && clipboard.length) return run(() => paste(clipboard));
    const focused = target.dataset["object"];
    if (focused && (key === "enter" || key === " "))
      return run(() => setSelected(studio.expandGroups(doc, [focused])));
    if (!selection.length) return;
    if (mod && key === "c") return run(() => setClipboard(chosen));
    if (mod && key === "d") return run(() => paste(chosen));
    if (mod && key === "g")
      return run(() =>
        edit((d) =>
          event.shiftKey ? studio.ungroupObjects(d, selection) : studio.groupObjects(d, selection),
        ),
      );
    if (mod) return;
    if (key === "delete" || key === "backspace")
      return run(() => edit((d) => studio.removeObjects(d, selection)));
    if (key === "escape") return run(() => setSelected([]));
    if (key === "l") return run(() => edit((d) => studio.toggleLock(d, selection)));
    if (key === "]") return run(() => edit((d) => studio.reorder(d, selection, "forward")));
    if (key === "[") return run(() => edit((d) => studio.reorder(d, selection, "backward")));
    const arrows: Record<string, [number, number]> = {
      arrowleft: [-1, 0],
      arrowright: [1, 0],
      arrowup: [0, -1],
      arrowdown: [0, 1],
    };
    const arrow = arrows[key];
    if (arrow && doc.mode === "freeform") {
      const step = event.shiftKey ? 30 : 6;
      run(() => edit((d) => studio.moveObjects(d, selection, arrow[0] * step, arrow[1] * step)));
    }
  };
  useEffect(() => {
    const listen = (event: KeyboardEvent) => keyHandler.current(event);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);

  const has = selection.length > 0;
  const grouped = chosen.some((o) => o.groupId);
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
            edit(() => studio.newDoc());
            setSelected([]);
          }}
        />
        <Tool icon={FolderOpen} label="Saved looks" onClick={() => setShelf(true)} />
        <Tool
          icon={Download}
          label="Export"
          disabled={!doc.objects.length}
          onClick={() => setExporting(true)}
        />
        <Button
          aria-busy={saving}
          className="ml-1 h-10 px-4"
          disabled={!doc.objects.length || saving || isSaved}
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
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div
            role="toolbar"
            aria-label="Edit selection"
            className="flex items-center gap-0.5 overflow-x-auto px-2 pb-1.5 [scrollbar-width:none] lg:border-b lg:py-1"
          >
            <Tool
              icon={Undo2}
              label="Undo"
              disabled={!history.past.length}
              onClick={() => setHistory(studio.undo)}
            />
            <Tool
              icon={Redo2}
              label="Redo"
              disabled={!history.future.length}
              onClick={() => setHistory(studio.redo)}
            />
            <Divider />
            <Tool
              icon={allLocked ? UnlockKeyhole : LockKeyhole}
              label={allLocked ? "Unlock" : "Lock"}
              disabled={!has}
              onClick={() => edit((d) => studio.toggleLock(d, selection))}
            />
            <Tool icon={Copy} label="Duplicate" disabled={!has} onClick={() => paste(chosen)} />
            <Tool
              icon={Trash2}
              label="Delete"
              disabled={!has || allLocked}
              onClick={() => edit((d) => studio.removeObjects(d, selection))}
            />
            <Divider />
            <Tool
              icon={ChevronUp}
              label="Bring forward"
              disabled={!has}
              onClick={() => edit((d) => studio.reorder(d, selection, "forward"))}
            />
            <Tool
              icon={ChevronDown}
              label="Send backward"
              disabled={!has}
              onClick={() => edit((d) => studio.reorder(d, selection, "backward"))}
            />
            <Tool
              icon={ArrowUpToLine}
              label="Bring to front"
              disabled={!has}
              onClick={() => edit((d) => studio.reorder(d, selection, "front"))}
            />
            <Tool
              icon={ArrowDownToLine}
              label="Send to back"
              disabled={!has}
              onClick={() => edit((d) => studio.reorder(d, selection, "back"))}
            />
            <Divider />
            <Tool
              icon={grouped ? Ungroup : Group}
              label={grouped ? "Ungroup" : "Group"}
              disabled={!grouped && selection.length < 2}
              onClick={() =>
                edit((d) =>
                  grouped ? studio.ungroupObjects(d, selection) : studio.groupObjects(d, selection),
                )
              }
            />
            <Tool
              icon={Type}
              label="Add text"
              onClick={() => {
                const next = studio.addText(doc, "Your title");
                edit(() => next.doc);
                setSelected([next.id]);
              }}
            />
            <Divider />
            <Tool
              icon={Magnet}
              label="Alignment guides"
              pressed={snap.guides}
              onClick={() => setSnap((s) => ({ ...s, guides: !s.guides }))}
            />
            <Tool
              icon={Grid3x3}
              label="Snap to grid"
              pressed={snap.grid}
              onClick={() => setSnap((s) => ({ ...s, grid: !s.grid }))}
            />
            <Tool
              icon={RotateCcw}
              label="Clear unlocked pieces"
              disabled={doc.objects.every((o) => o.locked)}
              onClick={() => edit(studio.resetCanvas)}
            />
          </div>
          {text && (
            <div className="fade flex items-center gap-2 px-3 pb-2 lg:border-b lg:pt-2">
              <input
                aria-label="Text"
                value={text.text ?? ""}
                maxLength={200}
                disabled={text.locked}
                onChange={(event) =>
                  tweak((d) =>
                    studio.updateObjects(d, [text.id], (o) => ({ ...o, text: event.target.value })),
                  )
                }
                className="h-11 min-w-0 flex-1 rounded-xl border border-input bg-card px-3 text-base"
              />
              <select
                aria-label="Typeface"
                value={text.font}
                disabled={text.locked}
                onChange={(event) =>
                  edit((d) =>
                    studio.updateObjects(d, [text.id], (o) => ({
                      ...o,
                      font: event.target.value as "display" | "sans",
                    })),
                  )
                }
                className="h-11 rounded-xl border border-input bg-card px-2 text-base"
              >
                <option value="display">Serif</option>
                <option value="sans">Sans</option>
              </select>
              <input
                type="color"
                aria-label="Text colour"
                value={text.color}
                disabled={text.locked}
                onChange={(event) =>
                  tweak((d) =>
                    studio.updateObjects(d, [text.id], (o) => ({
                      ...o,
                      color: event.target.value,
                    })),
                  )
                }
                className="size-11 rounded-xl border border-input bg-card p-1"
              />
            </div>
          )}
          <div className="relative min-h-0 flex-1 bg-secondary">
            <StudioCanvas
              doc={doc}
              items={items}
              selection={selection}
              onSelect={setSelected}
              onCommit={(next) => edit(() => next)}
              onAspect={onAspect}
              snap={snap}
              stageRef={stage}
            />
            {!doc.objects.length && (
              <div className="pointer-events-none absolute inset-0 grid place-items-center p-10 text-center">
                <p className="fade max-w-56 text-xl font-semibold text-balance text-black/60">
                  Drag a piece in, or shuffle a whole look.
                </p>
              </div>
            )}
          </div>
        </div>
        <aside className="flex h-54 shrink-0 flex-col overflow-hidden rounded-t-3xl bg-card shadow-[var(--shadow-lift)] max-lg:mx-3 max-lg:mt-2 max-lg:rounded-3xl lg:h-auto lg:w-80 lg:rounded-none lg:border-l lg:shadow-none">
          <Segments
            tabs
            label="Studio panels"
            value={panel}
            onChange={(key) => setPanel(key as typeof panel)}
            options={[
              ["wardrobe", "Wardrobe"],
              ["shuffle", "Shuffle"],
              ["canvas", "Canvas"],
            ]}
            className="mx-3 mt-3 shrink-0"
          />
          <div
            role="tabpanel"
            className={cn(
              "min-h-0 flex-1",
              panel === "wardrobe" ? "flex flex-col" : "overflow-y-auto",
            )}
          >
            {panel === "wardrobe" && (
              <WardrobeTray
                items={wardrobe}
                used={new Set(studio.garmentIds(doc))}
                onAdd={(item) => add(item)}
                onDrop={drop}
              />
            )}
            {/* Kept mounted so alternatives survive switching panels. */}
            <div hidden={panel !== "shuffle"}>
              <ShufflePanel
                doc={doc}
                items={items}
                selection={selection}
                onApply={(ids) => edit((d) => studio.applyOutfit(d, ids, lookup))}
                onOccasion={(occasion) => tweak((d) => ({ ...d, occasion }))}
              />
            </div>
            {panel === "canvas" && (
              <div className="fade">
                <CanvasPanel doc={doc} edit={edit} lookup={lookup} />
              </div>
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
          const next = docFromOutfit(outfit, lookup);
          edit(() => next);
          setSelected([]);
          setSavedDoc(outfit.canvas ? next : null);
          setShelf(false);
          const gone = outfit.item_ids.filter((id) => !items.has(id)).length;
          if (gone)
            toast(
              `${gone === 1 ? "One piece" : `${gone} pieces`} in this look left your wardrobe.`,
            );
        }}
        onDeleted={(id) => {
          // Keep the canvas: saving it again simply creates a new look.
          if (doc.outfitId === id) {
            setHistory((h) => studio.linkOutfit(h, doc.draftId, null));
            setSavedDoc(null);
          }
        }}
      />
      <ExportDialog open={exporting} doc={doc} items={items} onOpenChange={setExporting} />
    </div>
  );
}

function CanvasPanel({
  doc,
  edit,
  lookup,
}: {
  doc: StudioDoc;
  edit: (change: (doc: StudioDoc) => StudioDoc) => void;
  lookup: (id: string) => studio.GarmentInfo | undefined;
}) {
  return (
    <div className="space-y-5 p-4">
      <div>
        <span className="eyebrow">Layout</span>
        <div className="mt-2 flex gap-2">
          {(["freeform", "structured"] as const).map((mode) => (
            <button
              key={mode}
              aria-pressed={doc.mode === mode}
              className="chip capitalize"
              onClick={() => edit((d) => studio.setMode(d, mode, lookup))}
            >
              {mode}
            </button>
          ))}
        </div>
        <p className="mt-2 text-[0.8125rem] text-muted-foreground">
          {doc.mode === "structured"
            ? "One piece per position. Adding a new top replaces the old one."
            : "Put anything anywhere."}
        </p>
      </div>
      <div>
        <span className="eyebrow">Size</span>
        <div className="mt-2 flex flex-wrap gap-2">
          {studio.CANVAS_SIZES.map((size) => {
            const active = doc.width === size.width && doc.height === size.height;
            return (
              <button
                key={size.key}
                aria-pressed={active}
                className="chip capitalize"
                onClick={() => edit((d) => studio.resizeCanvas(d, size.width, size.height))}
              >
                {size.label}
              </button>
            );
          })}
        </div>
      </div>
      <div>
        <span className="eyebrow">Background</span>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          {studio.BACKGROUNDS.map(({ label, value }) => (
            <button
              key={value}
              title={label}
              aria-label={`${label} background`}
              aria-pressed={doc.background === value}
              onClick={() => edit((d) => ({ ...d, background: value }))}
              className={cn(
                "press size-10 rounded-full ring-1 ring-inset ring-black/10 outline-2 outline-offset-2 outline-transparent",
                doc.background === value && "outline-primary",
              )}
              style={{ background: value }}
            />
          ))}
          <input
            type="color"
            aria-label="Custom background colour"
            value={doc.background}
            onChange={(event) => {
              const background = event.target.value;
              edit((d) => ({ ...d, background }));
            }}
            className="size-10 rounded-full border border-input bg-card p-1"
          />
        </div>
      </div>
      <div>
        <span className="eyebrow">Texture</span>
        <div className="mt-2 flex flex-wrap gap-2">
          {studio.TEXTURES.map((texture) => (
            <button
              key={texture}
              aria-pressed={doc.texture === texture}
              className="chip capitalize"
              onClick={() => edit((d) => ({ ...d, texture }))}
            >
              {texture}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function Tool({
  icon: Icon,
  label,
  onClick,
  disabled,
  pressed,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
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
        "press relative grid size-10 shrink-0 place-items-center rounded-full before:absolute before:-inset-y-1 before:inset-x-0 hover:bg-accent disabled:opacity-30",
        pressed && "bg-accent text-primary",
      )}
    >
      <Icon className="size-5" strokeWidth={1.7} />
    </button>
  );
}
const Divider = () => <span className="mx-1 h-5 w-px shrink-0 bg-border" />;
