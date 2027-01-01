import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Camera, Check, ImagePlus } from "lucide-react";
import { PageHeader } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { GooglePhotosImport } from "@/components/GooglePhotosImport";
import { GarmentFinder } from "@/components/GarmentFinder";
import { cleaningOn, setCleaningOn } from "@/lib/clean-picture";
import { DEMO, native } from "@/lib/native";

/** iPhones and iPads. A newer iPad calls itself a Mac. */
const APPLE_TOUCH =
  typeof navigator !== "undefined" &&
  /iPhone|iPad|Macintosh/.test(navigator.userAgent) &&
  navigator.maxTouchPoints > 1;

export const Route = createFileRoute("/_authenticated/upload")({
  head: () => ({ meta: [{ title: "Add a piece — DripDock" }] }),
  component: UploadPage,
});
/** The sample app keeps clothes in this one app only, so nobody should add their own by mistake. */
function SampleNotice({ onTry }: { onTry: () => void }) {
  const [missing, setMissing] = useState(false);
  return (
    <section className="surface mx-auto mt-8 max-w-lg p-6 sm:p-8">
      <span className="eyebrow">Sample app</span>
      <h1 className="mt-3 text-4xl">Add your own clothes in the real DripDock.</h1>
      <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
        This sample only shows how DripDock works. Clothes added here stay here: they don&apos;t
        reach your account, and they don&apos;t get clean shop pictures.
      </p>
      {native?.openDripDock && (
        <Button
          className="mt-6 h-12 w-full rounded-full"
          onClick={() => setMissing(!native?.openDripDock?.())}
        >
          Open the real DripDock
        </Button>
      )}
      {missing && (
        <p className="mt-3 text-sm" role="alert">
          DripDock isn&apos;t installed on this phone yet.
        </p>
      )}
      <Button variant="ghost" className="mt-3 w-full rounded-full" onClick={onTry}>
        Just try it here
      </Button>
    </section>
  );
}

function UploadPage() {
  const [trying, setTrying] = useState(false);
  const [photos, setPhotos] = useState<File[] | null>(null);
  const [saved, setSaved] = useState(0);
  const [cleaning, setCleaning] = useState(true);
  const [dragging, setDragging] = useState(false);
  const library = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  // Read after the first render, because the server has no storage.
  useEffect(() => setCleaning(cleaningOn()), []);
  function addFiles(files: File[]) {
    if (files.length) setPhotos(files);
  }
  function paste(e: ClipboardEvent) {
    const files = Array.from(e.clipboardData.files);
    if (files.length) {
      e.preventDefault();
      addFiles(files);
    }
  }
  function drop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    addFiles(Array.from(e.dataTransfer.files));
  }
  if (photos)
    return (
      <GarmentFinder
        start={photos}
        onClose={() => setPhotos(null)}
        onSaved={(count) => setSaved((n) => n + count)}
      />
    );
  if (DEMO && !trying) return <SampleNotice onTry={() => setTrying(true)} />;
  return (
    <div
      onPaste={paste}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={drop}
      className={dragging ? "rounded-3xl outline outline-2 outline-clay" : ""}
    >
      <PageHeader
        eyebrow="Your wardrobe, remixed"
        title="Good pieces. New possibilities."
        description="Bring a photo. Keep the piece. Make it part of your next look."
      />
      <input
        ref={library}
        aria-label="Choose garment photos"
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
        multiple
        className="hidden"
        onChange={(e) => {
          addFiles(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />
      <input
        ref={camera}
        aria-label="Take garment photo"
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          addFiles(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />
      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <div className="capture-hero hidden rounded-[2rem] p-8 sm:p-12 lg:block">
          <div className="mb-10 inline-flex rounded-full border border-current/20 px-3 py-1 text-[10px] uppercase tracking-[.2em]">
            Your real clothes. Your signature.
          </div>
          <div className="capture-mark">
            <ImagePlus strokeWidth={1} size={64} />
            <span>01</span>
          </div>
          <h2 className="mt-8 text-4xl sm:text-5xl">
            Your next favourite look
            <br />
            <em>is already yours.</em>
          </h2>
          <p className="mt-5 max-w-sm text-sm leading-relaxed opacity-75">
            Start with a top, a bottom and your favourite shoes. No need to catalogue everything.
          </p>
        </div>
        <div className="surface flex flex-col justify-center p-6 sm:p-8">
          <span className="eyebrow">Add your first few pieces</span>
          <div className="mt-6 space-y-3">
            <button className="import-source w-full" onClick={() => camera.current?.click()}>
              <Camera size={22} />
              <span>
                Take a photo<small>Of you in the clothes, or one piece on a plain surface</small>
              </span>
              <ArrowRight size={18} />
            </button>
            <button className="import-source w-full" onClick={() => library.current?.click()}>
              <ImagePlus size={22} />
              <span>
                Choose photos<small>Everyday outfit photos work. Pick as many as you like</small>
              </span>
              <ArrowRight size={18} />
            </button>
            <GooglePhotosImport onFiles={addFiles} />
          </div>
          {!DEMO && (
            <div className="mt-6 space-y-3 text-xs leading-relaxed text-muted-foreground">
              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  checked={cleaning}
                  onChange={(e) => {
                    setCleaning(e.target.checked);
                    setCleaningOn(e.target.checked);
                  }}
                  className="mt-0.5 size-5 shrink-0 accent-primary"
                />
                <span>
                  <span className="block text-sm text-foreground">Make clean shop pictures</span>
                  AI smooths out the creases and fills in hidden parts. Only the cutout of each
                  piece is sent to Cloudflare for this, not the whole photo.
                </span>
              </label>
              <p>
                Photos are read on this device. The first time downloads about 40 MB, so use Wi-Fi
                if you can. Google's MediaPipe, which does the reading, sends Google usage
                statistics but never your photos. Your photo is saved to your private wardrobe with
                the piece.
              </p>
            </div>
          )}
          {APPLE_TOUCH && (
            <div className="mt-6 border-t pt-5 text-xs leading-relaxed text-muted-foreground">
              <strong className="font-medium text-foreground">An iPhone shortcut</strong>
              <p className="mt-1">
                In Photos, hold a garment to lift it, tap Copy, then paste here. Best with a photo
                of the garment on its own.
              </p>
              <textarea
                aria-label="Paste a garment cutout"
                placeholder="Tap here, then Paste"
                className="mt-3 h-12 w-full resize-none rounded-xl border bg-background px-3 py-3"
                onChange={(e) => {
                  e.currentTarget.value = "";
                }}
              />
            </div>
          )}
        </div>
      </div>
      {saved > 0 && (
        <div
          className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border bg-card p-5"
          role="status"
        >
          <p className="flex items-center gap-2 text-sm">
            <Check size={18} />
            {saved} {saved === 1 ? "piece" : "pieces"} added. Your next look is waiting.
          </p>
          <Button asChild className="rounded-full">
            <Link to="/studio">
              Style a look
              <ArrowRight size={16} />
            </Link>
          </Button>
        </div>
      )}
    </div>
  );
}
