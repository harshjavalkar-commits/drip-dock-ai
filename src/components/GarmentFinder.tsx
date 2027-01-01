import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ImagePlus, Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { PageHeader } from "@/components/AppShell";
import { FoundPieceCard } from "@/components/FoundPieceCard";
import { StickerEditor } from "@/components/StickerEditor";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cleanPicture, NoCleanPicture } from "@/lib/clean-picture";
import { findGarments, MAX_FINDER_PHOTOS, prepareFinder } from "@/lib/garment-finder";
import { mixedUp } from "@/lib/garment-types";
import { looksAlike } from "@/lib/garment-pieces";
import { chosen, type ReviewPiece } from "@/lib/review-piece";
import { saveSticker, validatePhoto } from "@/lib/stickers";
import { supabase } from "@/lib/supabase";

const CLEAN_KEY = "dripdock-clean-pictures";
/** Pieces redrawn at the same time. */
const AT_ONCE = 2;

type Owned = { category: string; color: string | null; pattern: string | null; name: string };

/** Pick everyday photos, review every piece found in them, then save only the ticked ones. */
export function GarmentFinder({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: (count: number) => void;
}) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [pieces, setPieces] = useState<ReviewPiece[]>([]);
  const [failed, setFailed] = useState<{ file: File; message: string }[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [scanned, setScanned] = useState(0);
  const [saving, setSaving] = useState(false);
  const [showUnclear, setShowUnclear] = useState(false);
  const [editing, setEditing] = useState<ReviewPiece | null>(null);
  const editedBlob = useRef<(() => Promise<Blob>) | null>(null);
  const [editReady, setEditReady] = useState(false);
  const [cleaning, setCleaning] = useState(() => localStorage.getItem(CLEAN_KEY) !== "off");
  /** Why no more pieces are redrawn today, such as the free limit. */
  const [stopped, setStopped] = useState<string | null>(null);
  // Originals already stored, so several pieces from one photo share one file.
  const originals = useRef(new Map<File, string>());
  const mounted = useRef(true);
  const urls = useRef(new Set<string>());

  const owned = useQuery({
    queryKey: ["items", "finder-traits", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("clothing_items")
        .select("name,category,color,pattern");
      if (error) throw error;
      return data as unknown as Owned[];
    },
  });
  const ownedRef = useRef<Owned[]>([]);
  ownedRef.current = owned.data ?? [];

  useEffect(() => {
    const live = urls.current;
    mounted.current = true;
    // Start the download while the person is choosing. A failure is reported when a photo is read.
    void prepareFinder().catch(() => {});
    return () => {
      mounted.current = false;
      live.forEach((url) => URL.revokeObjectURL(url));
      live.clear();
    };
  }, []);

  function preview(blob: Blob) {
    const url = URL.createObjectURL(blob);
    urls.current.add(url);
    return url;
  }
  function drop(url: string) {
    URL.revokeObjectURL(url);
    urls.current.delete(url);
  }
  const change = (id: string, patch: Partial<ReviewPiece>) =>
    setPieces((all) => all.map((p) => (p.id === id ? { ...p, ...patch } : p)));

  // Ticked pieces are redrawn as shop pictures, a few at a time.
  const working = pieces.filter((p) => p.shop?.state === "working").length;
  const next =
    cleaning && !stopped && !saving && working < AT_ONCE
      ? pieces.find((p) => p.keep && !p.shop)
      : undefined;
  useEffect(() => {
    if (next) void clean(next);
  });

  async function clean(piece: ReviewPiece, seed?: number) {
    if (piece.shop?.state === "ready") drop(piece.shop.url);
    change(piece.id, { shop: { state: "working" }, plain: false });
    try {
      const made = await cleanPicture(piece.cutout, {
        type: piece.category,
        color: piece.color,
        ...(seed ? { seed } : {}),
      });
      if (!mounted.current) return;
      const shop = { state: "ready" as const, cutout: made.cutout, url: preview(made.cutout) };
      setPieces((all) =>
        all.map((p) => {
          // The edges were tidied meanwhile, so this picture is out of date.
          if (p.id !== piece.id || p.cutout !== piece.cutout) return p;
          if (p.named) return { ...p, shop };
          const category = made.type && mixedUp(p.category, made.type) ? made.type : p.category;
          return { ...p, shop, category, name: made.name };
        }),
      );
    } catch (error) {
      if (!mounted.current) return;
      console.error("No clean picture.", error);
      change(piece.id, { shop: { state: "failed" } });
      if (error instanceof NoCleanPicture && error.stop) setStopped(error.message);
    }
  }

  async function scan(files: File[]) {
    if (!files.length || progress) return;
    setProgress({ done: 0, total: files.length });
    for (const file of files) {
      if (!mounted.current) return;
      try {
        validatePhoto(file);
        const found = await findGarments(file);
        if (!mounted.current) return;
        const fresh = found.map((piece): ReviewPiece => {
          const match = ownedRef.current.find((item) => looksAlike(item, piece));
          return {
            ...piece,
            id: crypto.randomUUID(),
            file,
            url: preview(piece.cutout),
            keep: piece.clear && !match,
            alike: match ? `You may already have this: ${match.name}` : null,
          };
        });
        setPieces((all) => {
          const next = [...all];
          for (const found of fresh) {
            let piece = found;
            const twin = next.findIndex(
              (p) => p.clear && piece.clear && p.file !== file && looksAlike(p, piece),
            );
            if (twin >= 0 && !piece.alike) {
              // Keep the clearer copy ticked. Never overrule a copy the person already unticked.
              const other = next[twin]!;
              const better = piece.pixels > other.pixels && other.keep && !other.touched;
              const note = "Looks like another piece found here";
              if (better) next[twin] = { ...other, keep: false, alike: note };
              else {
                piece = { ...piece, keep: false, alike: note };
              }
            }
            next.push(piece);
          }
          return next;
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : "This photo could not be read.";
        if (mounted.current) setFailed((all) => [...all, { file, message }]);
      } finally {
        if (mounted.current) setProgress((p) => (p ? { ...p, done: p.done + 1 } : p));
      }
    }
    if (!mounted.current) return;
    setScanned((n) => n + files.length);
    setProgress(null);
  }

  function choose(files: File[]) {
    if (files.length > MAX_FINDER_PHOTOS)
      toast(`Using the first ${MAX_FINDER_PHOTOS} photos. Add the rest afterwards.`);
    void scan(files.slice(0, MAX_FINDER_PHOTOS));
  }

  function retry() {
    const files = failed.map((f) => f.file);
    setFailed([]);
    void scan(files);
  }

  const kept = pieces.filter((p) => p.keep);
  const unclear = pieces.filter((p) => !p.clear);
  // A ticked piece always stays in view, so nothing is added unseen.
  const shown = [...pieces.filter((p) => p.clear), ...unclear.filter((p) => showUnclear || p.keep)];

  async function save() {
    if (!user || saving || !kept.length) return;
    if (kept.some((p) => !p.name.trim())) {
      toast.error("Give every ticked piece a short name.");
      return;
    }
    setSaving(true);
    let count = 0;
    let problem = "";
    for (const piece of kept) {
      try {
        const item = await saveSticker({
          userId: user.id,
          original: piece.file,
          originalPath: originals.current.get(piece.file) ?? null,
          sticker: piece.cutout,
          clean: chosen(piece)?.cutout ?? null,
          name: piece.name,
          category: piece.category,
          color: piece.color,
          pattern: piece.pattern,
        });
        if (item.original_image_url) originals.current.set(piece.file, item.original_image_url);
        count++;
        drop(piece.url);
        if (piece.shop?.state === "ready") drop(piece.shop.url);
        setPieces((all) => all.filter((p) => p.id !== piece.id));
      } catch (error) {
        problem = error instanceof Error ? error.message : "Try again.";
      }
    }
    await queryClient.invalidateQueries({ queryKey: ["items"] });
    setSaving(false);
    if (count) onSaved(count);
    if (problem) {
      toast.error(`${kept.length - count} of ${kept.length} pieces were not saved.`, {
        description: `${problem} They are still here to try again.`,
      });
      return;
    }
    toast.success(`${count} ${count === 1 ? "piece" : "pieces"} added to your wardrobe.`);
    onClose();
  }

  async function applyEdit() {
    if (!editing || !editedBlob.current) return;
    try {
      const cutout = await editedBlob.current();
      drop(editing.url);
      if (editing.shop?.state === "ready") drop(editing.shop.url);
      change(editing.id, { cutout, url: preview(cutout), tidied: true, shop: undefined });
      setEditing(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not keep this edit.");
    }
  }

  const busy = !!progress;
  const waiting =
    cleaning && !stopped
      ? kept.filter((p) => !p.shop || p.shop.state === "working").length
      : kept.filter((p) => p.shop?.state === "working").length;
  return (
    <div>
      <button
        type="button"
        disabled={saving}
        onClick={onClose}
        className="mb-4 inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground"
      >
        <ArrowLeft size={16} />
        Other ways to add
      </button>
      <PageHeader
        eyebrow="From photos you already have"
        title="Find my clothes."
        description="Pick photos of you standing and facing the camera, or of one piece laid on a plain background. You check every piece before it is added."
      />
      <input
        ref={input}
        aria-label="Choose outfit photos"
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
        multiple
        className="hidden"
        onChange={(e) => {
          choose(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />
      {!pieces.length && !busy && (
        <div className="surface p-6 sm:p-8">
          {scanned > 0 && !failed.length && (
            <p className="mb-5 text-sm" role="status">
              No clothes were found. Try brighter photos that show more of the outfit.
            </p>
          )}
          <Button className="h-12 rounded-full px-6" onClick={() => input.current?.click()}>
            <ImagePlus size={18} />
            Choose photos
          </Button>
          <p className="mt-5 max-w-md text-xs leading-relaxed text-muted-foreground">
            Photos are read on this device, for free. The first time downloads about 40 MB, so use
            Wi-Fi if you can. Google's MediaPipe, which does the reading, sends Google usage
            statistics but never your photos. When you add a piece, its photo is saved to your
            private wardrobe.
          </p>
          <label className="mt-5 flex max-w-md items-start gap-3 text-sm">
            <input
              type="checkbox"
              checked={cleaning}
              onChange={(e) => {
                setCleaning(e.target.checked);
                localStorage.setItem(CLEAN_KEY, e.target.checked ? "on" : "off");
              }}
              className="mt-0.5 size-5 shrink-0 accent-primary"
            />
            <span>
              Make clean shop pictures
              <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
                AI smooths out the creases and fills in hidden parts. For this, the cutout of each
                piece is sent to Cloudflare, but not the whole photo. You can keep your own picture
                instead.
              </span>
            </span>
          </label>
        </div>
      )}
      {progress && (
        <div className="surface mb-6 p-5" role="status">
          <p className="flex items-center gap-2 text-sm">
            <Loader2 size={16} className="animate-spin" />
            Looking through photo {Math.min(progress.done + 1, progress.total)} of {progress.total}
          </p>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-primary transition-[width]"
              style={{ width: `${(progress.done / progress.total) * 100}%` }}
            />
          </div>
        </div>
      )}
      {failed.length > 0 && !busy && (
        <div
          role="alert"
          className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-5"
        >
          <p className="text-sm">
            {failed.length} {failed.length === 1 ? "photo" : "photos"} could not be read.{" "}
            <span className="text-muted-foreground">{failed[0]!.message}</span>
          </p>
          <Button variant="outline" className="rounded-full" onClick={retry}>
            <RotateCcw size={16} />
            Try again
          </Button>
        </div>
      )}
      {pieces.length > 0 && (
        <>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {shown.map((piece) => (
              <FoundPieceCard
                key={piece.id}
                piece={piece}
                disabled={saving}
                onChange={(patch) => change(piece.id, patch)}
                onRedo={() => {
                  setStopped(null);
                  void clean(piece, 1 + Math.floor(Math.random() * 999_999));
                }}
                onEdit={() => {
                  editedBlob.current = null;
                  setEditReady(false);
                  setEditing(piece);
                }}
              />
            ))}
          </ul>
          {unclear.length > 0 && (
            <div className="mt-4 text-sm text-muted-foreground">
              {!shown.length && (
                <p className="mb-1">
                  Nothing was clear enough to use. Try a photo where you stand facing the camera.
                </p>
              )}
              <button
                type="button"
                aria-expanded={showUnclear}
                onClick={() => setShowUnclear(!showUnclear)}
                className="min-h-11 underline underline-offset-4"
              >
                {showUnclear ? "Hide" : "Show"} {unclear.length} unclear{" "}
                {unclear.length === 1 ? "piece" : "pieces"}
              </button>
            </div>
          )}
          {stopped && (
            <p role="status" className="mt-4 text-sm text-muted-foreground">
              {stopped} The other pieces keep the picture from your photo.
            </p>
          )}
          <div className="sticky bottom-24 z-10 mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-3 shadow-sm lg:bottom-4">
            <button
              type="button"
              disabled={busy || saving}
              onClick={() => input.current?.click()}
              className="min-h-11 px-2 text-sm underline underline-offset-4 disabled:opacity-50"
            >
              More photos
            </button>
            <Button
              className="h-12 rounded-full px-6"
              disabled={busy || saving || !kept.length || waiting > 0}
              onClick={() => void save()}
            >
              {saving && <Loader2 size={16} className="animate-spin" />}
              {saving
                ? "Adding…"
                : waiting && !busy
                  ? `Cleaning ${waiting} ${waiting === 1 ? "picture" : "pictures"}…`
                  : `Add ${kept.length} ${kept.length === 1 ? "piece" : "pieces"}`}
            </Button>
          </div>
        </>
      )}
      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Tidy the edges</DialogTitle>
            <DialogDescription>
              Tap Erase, then rub out anything that isn't the garment.
            </DialogDescription>
          </DialogHeader>
          {editing && (
            <EditorFor
              piece={editing}
              onReady={(getter) => {
                editedBlob.current = getter;
                setEditReady(!!getter);
              }}
            />
          )}
          <Button
            className="h-12 rounded-full"
            disabled={!editReady}
            onClick={() => void applyEdit()}
          >
            Keep this cutout
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Holds one File for the life of the dialog; a new File on each render would restart the editor. */
function EditorFor({
  piece,
  onReady,
}: {
  piece: ReviewPiece;
  onReady: (getter: (() => Promise<Blob>) | null) => void;
}) {
  const [file] = useState(() => new File([piece.cutout], "cutout.png", { type: "image/png" }));
  return <StickerEditor file={file} onReady={onReady} />;
}
