import { useEffect, useState } from "react";
import { Download, Loader2, Share2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { exportStudio } from "@/lib/export-studio";
import type { StudioDoc } from "@/lib/studio";
import type { ClothingItem } from "@/lib/wardrobe";

export function ExportDialog({
  doc,
  items,
  onClose,
}: {
  doc: StudioDoc;
  items: Map<string, ClothingItem>;
  onClose: () => void;
}) {
  const [options, setOptions] = useState({ title: false, labels: false, transparent: false });
  const [result, setResult] = useState<{ file: File; url: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let url: string | null = null;
    let stale = false;
    setResult(null);
    setError(null);
    exportStudio(doc, items, options)
      .then((file) => {
        if (stale) return;
        url = URL.createObjectURL(file);
        setResult({ file, url });
      })
      .catch((e: unknown) => {
        if (!stale) setError(e instanceof Error ? e.message : "Could not prepare the image.");
      });
    return () => {
      stale = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [doc, items, options]);

  const canShare =
    !!result &&
    typeof navigator !== "undefined" &&
    !!navigator.canShare?.({ files: [result.file] });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <DialogTitle className="text-3xl">Export</DialogTitle>
        <DialogDescription>
          PNG, {doc.width * 2} × {doc.height * 2}. Made on your device; your wardrobe stays private.
        </DialogDescription>
        <div className="sticker-preview grid min-h-64 place-items-center rounded-2xl p-3">
          {result ? (
            <img src={result.url} alt="Your exported look" className="max-h-[46dvh] rounded-lg" />
          ) : error ? (
            <p role="alert" className="text-sm">
              {error}
            </p>
          ) : (
            <Loader2 className="animate-spin" aria-label="Preparing" />
          )}
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-1">
          {(
            [
              ["title", "Look title"],
              ["labels", "Piece names"],
              ["transparent", "Transparent"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex min-h-10 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={options[key]}
                onChange={(e) => setOptions((o) => ({ ...o, [key]: e.target.checked }))}
              />
              {label}
            </label>
          ))}
        </div>
        {result && (
          <div className="flex gap-2">
            {canShare && (
              <Button
                variant="outline"
                className="h-11 flex-1 rounded-full"
                onClick={() =>
                  navigator
                    .share({ files: [result.file], title: doc.title })
                    .catch((e: unknown) => {
                      if (!(e instanceof DOMException && e.name === "AbortError"))
                        toast.error("Sharing is unavailable. Use Download instead.");
                    })
                }
              >
                <Share2 size={16} /> Share
              </Button>
            )}
            <Button asChild className="h-11 flex-1 rounded-full">
              <a href={result.url} download={result.file.name}>
                <Download size={16} /> Download
              </a>
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
