import { useEffect, useState } from "react";
import { Download, Loader2, Share2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { exportStudio } from "@/lib/export-studio";
import { Switch } from "@/components/ui/switch";
import type { StudioDoc } from "@/lib/studio";
import type { ClothingItem } from "@/lib/wardrobe";

export function ExportDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  doc: StudioDoc;
  items: Map<string, ClothingItem>;
}) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <Export doc={props.doc} items={props.items} />
      </DialogContent>
    </Dialog>
  );
}

function Export({ doc, items }: { doc: StudioDoc; items: Map<string, ClothingItem> }) {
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
    <>
      <DialogTitle>Export</DialogTitle>
      <DialogDescription>
        PNG, {doc.width * 2} × {doc.height * 2}. Made on your device; your wardrobe stays private.
      </DialogDescription>
      <div className="sticker-preview grid h-[min(46dvh,24rem)] place-items-center rounded-2xl p-3">
        {result ? (
          <img
            src={result.url}
            alt="Your exported look"
            className="fade max-h-[calc(min(46dvh,24rem)-1.5rem)] rounded-lg"
          />
        ) : error ? (
          <p role="alert" className="text-sm">
            {error}
          </p>
        ) : (
          <Loader2 className="animate-spin" aria-label="Preparing" />
        )}
      </div>
      <div className="rows bg-muted shadow-none">
        {(
          [
            ["title", "Look title"],
            ["labels", "Piece names"],
            ["transparent", "Transparent"],
          ] as const
        ).map(([key, label]) => (
          <label key={key} className="row min-h-13 justify-between">
            {label}
            <Switch
              checked={options[key]}
              onCheckedChange={(on) => setOptions((o) => ({ ...o, [key]: on }))}
            />
          </label>
        ))}
      </div>
      {!error && (
        <div className="flex gap-2.5">
          {result && canShare && (
            <Button
              variant="outline"
              className="h-12 flex-1"
              onClick={() =>
                navigator.share({ files: [result.file], title: doc.title }).catch((e: unknown) => {
                  if (!(e instanceof DOMException && e.name === "AbortError"))
                    toast.error("Sharing is unavailable. Use Download instead.");
                })
              }
            >
              <Share2 /> Share
            </Button>
          )}
          <Button asChild className="h-12 flex-1">
            <a
              href={result?.url}
              download={result?.file.name}
              aria-disabled={!result}
              className="aria-disabled:pointer-events-none aria-disabled:opacity-45"
            >
              <Download /> Download
            </a>
          </Button>
        </div>
      )}
    </>
  );
}
