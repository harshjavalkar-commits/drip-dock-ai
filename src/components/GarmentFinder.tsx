import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Eraser, ImagePlus, Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { PageHeader } from "@/components/AppShell";
import { FoundPieceCard } from "@/components/FoundPieceCard";
import { StickerEditor } from "@/components/StickerEditor";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { onBack } from "@/lib/feel";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  cleaningOn,
  cleanPicture,
  namePiece,
  NoCleanPicture,
  type Seen,
} from "@/lib/clean-picture";
import { findGarments, MAX_FINDER_PHOTOS } from "@/lib/garment-finder";
import { settleType } from "@/lib/garment-types";
import { looksAlike } from "@/lib/garment-pieces";
import { asksType, chosen, type ReviewPiece } from "@/lib/review-piece";
import { saveSticker, validatePhoto } from "@/lib/stickers";
import { DEMO } from "@/lib/native";
import { supabase } from "@/lib/supabase";

/** Pieces redrawn at the same time. Naming one is quick, so more of those go together. */
const AT_ONCE = 2;
const LOOKS_AT_ONCE = 5;

type Owned = { category: string; color: string | null; pattern: string | null; name: string };

/** A piece cut out by hand gets its colour and pattern read, because outfit ideas need them. */
async function readHandCut(cutout: Blob) {
  try {
    const [{ decode }, { readCloth }] = await Promise.all([
      import("@/lib/canvas"),
      import("@/lib/garment-cut"),
    ]);
    return readCloth(await decode(cutout));
  } catch (error) {
    console.error("No colour was read.", error);
    return null;
  }
}

/** Cleans up the chosen photos: finds each piece, has the person review it, and saves the ticked ones. */
export function GarmentFinder({
  start,
  onClose,
  onSaved,
}: {
  /** The photos to begin with. */
  start: File[];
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
  const [cleaning, setCleaning] = useState(() => !DEMO && cleaningOn());
  /** Why no more pieces are redrawn today, such as the free limit. */
  const [stopped, setStopped] = useState<string | null>(null);
  const [noLooks, setNoLooks] = useState(false);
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
  const toClean = (p: ReviewPiece) => cleaning && !stopped && p.keep && !p.ready && !p.shop;
  // One that gets no new picture, such as a finished cutout, is only looked at for its type.
  const toName = (p: ReviewPiece) =>
    cleaning &&
    !noLooks &&
    p.keep &&
    asksType(p) &&
    !p.look &&
    !toClean(p) &&
    p.shop?.state !== "working";
  const working = pieces.filter((p) => p.shop?.state === "working").length;
  const looking = pieces.filter((p) => p.look === "working").length;
  const next = saving
    ? undefined
    : ((looking < LOOKS_AT_ONCE ? pieces.find(toName) : undefined) ??
      (working < AT_ONCE ? pieces.find(toClean) : undefined));
  useEffect(() => {
    if (next) void (toClean(next) ? clean(next) : look(next));
  });

  /** Takes over what the AI saw, except what the person has already settled. */
  function told(piece: ReviewPiece, seen: Seen): ReviewPiece {
    const settled = settleType(piece, seen);
    const now: ReviewPiece = piece.named
      ? asksType(piece)
        ? { ...piece, category: settled.category, unsure: settled.unsure }
        : piece
      : { ...piece, ...settled };
    if (!piece.named && !settled.unsure && seen.second && seen.second !== settled.category)
      now.either = { type: settled.category, name: settled.name, second: seen.second };
    if (now.alike || asksType(now)) return now;
    const match = ownedRef.current.find((item) => looksAlike(item, now));
    return match ? { ...now, alike: `You may already have this: ${match.name}` } : now;
  }

  const hintFor = (piece: ReviewPiece) => ({
    type: asksType(piece) ? "" : piece.category,
    color: piece.color,
  });

  async function look(piece: ReviewPiece) {
    change(piece.id, { look: "working" });
    let seen: Seen | null = null;
    try {
      seen = await namePiece(piece.cutout, hintFor(piece));
    } catch (error) {
      console.error("No type was read.", error);
      if (error instanceof NoCleanPicture && error.stop && mounted.current) setNoLooks(true);
    }
    if (!mounted.current) return;
    setPieces((all) =>
      all.map((p) => {
        if (p.id !== piece.id || p.cutout !== piece.cutout) return p;
        const done = { ...p, look: "done" as const };
        return seen && asksType(p) ? told(done, seen) : done;
      }),
    );
  }

  async function clean(piece: ReviewPiece, seed?: number) {
    if (piece.shop?.state === "ready") drop(piece.shop.url);
    change(piece.id, { shop: { state: "working" }, plain: false });
    try {
      const made = await cleanPicture(piece.cutout, {
        ...hintFor(piece),
        ...(seed ? { seed } : {}),
      });
      if (!mounted.current) return;
      const shop = { state: "ready" as const, cutout: made.cutout, url: preview(made.cutout) };
      setPieces((all) =>
        all.map((p) => {
          // The edges were tidied meanwhile, so this picture is out of date.
          if (p.id !== piece.id || p.cutout !== piece.cutout) return p;
          return told({ ...p, shop }, made);
        }),
      );
    } catch (error) {
      if (!mounted.current) return;
      console.error("No clean picture.", error);
      setPieces((all) =>
        all.map((p) =>
          p.id === piece.id && p.cutout === piece.cutout ? { ...p, shop: { state: "failed" } } : p,
        ),
      );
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
          // A guessed type would match the wrong things.
          const match = piece.unsure
            ? undefined
            : ownedRef.current.find((item) => looksAlike(item, piece));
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
              (p) =>
                p.clear &&
                piece.clear &&
                !p.unsure &&
                !piece.unsure &&
                p.file !== file &&
                looksAlike(p, piece),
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

  // Runs once: a development build mounts twice, and the second run would read every photo again.
  const begun = useRef(false);
  useEffect(() => {
    // Wait for the wardrobe, so that pieces already in it are recognised.
    if (begun.current || !user || owned.isLoading) return;
    begun.current = true;
    choose(start);
  });

  /** For a photo the finder can't read: the person rubs out what isn't the garment. */
  function cutByHand({ file }: { file: File }) {
    editedBlob.current = null;
    setEditReady(false);
    setEditing({
      id: crypto.randomUUID(),
      file,
      cutout: file,
      url: preview(file),
      name: "",
      category: "T-Shirts",
      color: null,
      pattern: null,
      pixels: 0,
      partial: false,
      guessed: false,
      clear: true,
      patched: false,
      laidOut: true,
      small: false,
      keep: true,
      alike: null,
      byHand: true,
      unsure: true,
    });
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
    if (kept.some((p) => !p.name.trim() && !asksType(p))) {
      toast.error("Give every ticked piece a short name.");
      return;
    }
    const open = kept.filter(asksType).length;
    if (open) {
      toast.error(
        open === 1 ? "Pick a type for one piece first." : `Pick a type for ${open} pieces first.`,
      );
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
      const cloth = editing.byHand && !editing.named ? await readHandCut(cutout) : null;
      if (!mounted.current) return;
      drop(editing.url);
      if (editing.shop?.state === "ready") drop(editing.shop.url);
      const done = {
        ...editing,
        ...cloth,
        cutout,
        url: preview(cutout),
        tidied: true,
        shop: undefined,
        look: undefined,
        either: undefined,
      };
      if (pieces.some((p) => p.id === editing.id)) change(editing.id, done);
      else {
        setPieces((all) => [...all, done]);
        setFailed((all) => all.filter((f) => f.file !== editing.file));
      }
      setEditing(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not keep this edit.");
    }
  }

  // Found pieces took time to cut out, so leaving them behind takes a second tap.
  const [leaving, setLeaving] = useState(false);
  const leave = useRef(() => {});
  leave.current = () => {
    if (saving) return;
    if (pieces.length || progress) setLeaving(true);
    else onClose();
  };
  useEffect(() => onBack(() => leave.current()), []);

  const busy = !!progress;
  const waiting = kept.filter((p) => p.shop?.state === "working" || toClean(p)).length;
  const naming = kept.filter((p) => p.look === "working" || toName(p)).length;
  return (
    <div>
      <button
        type="button"
        disabled={saving}
        onClick={() => leave.current()}
        className="press mb-2 -ml-1 hidden min-h-11 items-center gap-2 px-1 text-[0.9375rem] font-medium text-muted-foreground lg:inline-flex"
      >
        <ArrowLeft size={16} />
        Back
      </button>
      <PageHeader
        title="Check your pieces"
        description={`Each piece is cut out${cleaning ? " and cleaned up" : ""} for you. Untick what you don't want, then add the rest.`}
      />
      <input
        ref={input}
        aria-label="Choose more photos"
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
          <Button className="h-12 px-6" onClick={() => input.current?.click()}>
            <ImagePlus size={18} />
            Choose photos
          </Button>
        </div>
      )}
      {progress && (
        <div className="surface fade mb-5 p-5" role="status">
          <p className="flex items-center gap-2.5 font-medium">
            <Loader2 size={18} className="animate-spin" />
            Looking through photo {Math.min(progress.done + 1, progress.total)} of {progress.total}
          </p>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full w-full origin-left bg-primary transition-transform duration-500 ease-out"
              // Never empty, so that the first photo already shows something happening.
              style={{ transform: `scaleX(${(progress.done + 0.15) / progress.total})` }}
            />
          </div>
        </div>
      )}
      {failed.length > 0 && !busy && (
        <div
          role="alert"
          className="surface fade mb-5 flex flex-wrap items-center justify-between gap-3 p-5"
        >
          <p className="text-sm">
            {failed.length} {failed.length === 1 ? "photo" : "photos"} could not be read.{" "}
            <span className="text-muted-foreground">{failed[0]!.message}</span>
          </p>
          <span className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={retry}>
              <RotateCcw size={16} />
              Try again
            </Button>
            <Button variant="outline" onClick={() => cutByHand(failed[0]!)}>
              <Eraser size={16} />
              Cut it out by hand
            </Button>
          </span>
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
            <div className="mt-4 text-[0.9375rem] text-muted-foreground">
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
              {stopped} You can still add these pieces with the picture from your photo.
            </p>
          )}
          <div className="glass rise sticky bottom-[calc(var(--dock)+0.625rem)] z-10 mt-6 flex items-center justify-between gap-1 rounded-full p-1.5 pl-3 lg:bottom-4">
            <button
              type="button"
              disabled={busy || saving}
              onClick={() => input.current?.click()}
              className="press min-h-11 px-2 text-[0.9375rem] font-medium text-primary disabled:opacity-50"
            >
              More photos
            </button>
            {waiting + naming > 0 && !busy && (
              <button
                type="button"
                onClick={() => {
                  setCleaning(false);
                  setPieces((all) =>
                    all.map((p) => ({
                      ...p,
                      look: p.look === "working" ? undefined : p.look,
                      shop: p.shop?.state === "working" ? undefined : p.shop,
                    })),
                  );
                }}
                className="press min-h-11 px-2 text-[0.9375rem] font-medium text-primary"
              >
                Don't wait
              </button>
            )}
            <Button
              className="h-12 min-w-0 px-5"
              disabled={busy || saving || !kept.length || waiting + naming > 0}
              onClick={() => void save()}
            >
              {saving && <Loader2 size={16} className="animate-spin" />}
              {saving
                ? "Adding…"
                : waiting && !busy
                  ? `Cleaning ${waiting} ${waiting === 1 ? "picture" : "pictures"}…`
                  : naming && !busy
                    ? `Naming ${naming} ${naming === 1 ? "piece" : "pieces"}…`
                    : `Add ${kept.length} ${kept.length === 1 ? "piece" : "pieces"}`}
            </Button>
          </div>
        </>
      )}
      <AlertDialog open={leaving} onOpenChange={setLeaving}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Leave without adding?</AlertDialogTitle>
            <AlertDialogDescription>
              The pieces found in your photos aren&apos;t in your wardrobe yet.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Stay</AlertDialogCancel>
            <AlertDialogAction onClick={onClose}>Leave</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing?.byHand ? "Cut out this piece" : "Tidy the edges"}</DialogTitle>
            <DialogDescription>
              Tap Erase, then rub out anything that isn't the garment.
              {cleaning && " What you keep is sent to Cloudflare for the clean picture."}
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
          <Button className="h-12" disabled={!editReady} onClick={() => void applyEdit()}>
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
