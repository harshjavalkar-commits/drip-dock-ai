import { useState } from "react";
import { Check, Eraser, Loader2, RefreshCw } from "lucide-react";
import { TypePicker } from "@/components/TypePicker";
import { correct } from "@/lib/garment-types";
import { COLORS } from "@/lib/wardrobe";
import { chosen, type ReviewPiece } from "@/lib/review-piece";

export function FoundPieceCard({
  piece,
  disabled,
  onChange,
  onEdit,
  onRedo,
}: {
  piece: ReviewPiece;
  disabled: boolean;
  onChange: (patch: Partial<ReviewPiece>) => void;
  onEdit: () => void;
  /** Draws the shop picture once more. */
  onRedo: () => void;
}) {
  const [open, setOpen] = useState(false);
  const shop = chosen(piece);
  const note =
    piece.alike ??
    (!piece.name.trim() && piece.shop?.state !== "working"
      ? "Tap Edit to give it a name and a type"
      : null) ??
    (piece.unsure && !piece.named ? "Check the type. It isn't certain" : null) ??
    (shop ? "Redrawn by AI. Check print and details" : null) ??
    (!piece.clear
      ? "Hard to make out here. Try another photo"
      : piece.patched
        ? "A covered part was filled in to match"
        : piece.laidOut
          ? "Type guessed from its outline"
          : piece.guessed && !piece.tidied
            ? "The waistline is a guess. Tidy the edges"
            : piece.partial
              ? "Partly hidden in this photo"
              : piece.small
                ? "Small in this photo, so it may look soft"
                : null);
  const field = "h-11 w-full min-w-0 rounded-lg border bg-background px-2 text-sm";
  return (
    <li className={`surface flex flex-col gap-2 p-3 ${piece.keep ? "" : "opacity-60"}`}>
      <button
        type="button"
        role="checkbox"
        aria-checked={piece.keep}
        aria-label={`Add ${piece.name || "this piece"}`}
        disabled={disabled}
        onClick={() => onChange({ keep: !piece.keep, touched: true })}
        className="sticker-preview relative flex aspect-square items-center justify-center overflow-hidden rounded-2xl p-3"
      >
        <img src={shop?.url ?? piece.url} alt="" className="max-h-full max-w-full object-contain" />
        {piece.shop?.state === "working" && (
          <span className="absolute inset-x-2 bottom-2 flex items-center justify-center gap-1.5 rounded-full bg-card/90 px-2 py-1 text-xs">
            <Loader2 size={12} className="animate-spin" />
            Cleaning
          </span>
        )}
        <span
          className={`absolute right-2 top-2 grid size-7 place-items-center rounded-full border ${
            piece.keep ? "bg-primary text-primary-foreground" : "bg-card"
          }`}
        >
          {piece.keep && <Check size={15} />}
        </span>
      </button>
      {piece.shop?.state === "ready" && (
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Picture to keep">
          {(
            [
              ["Clean", piece.shop.url, false],
              ["My photo", piece.url, true],
            ] as const
          ).map(([label, url, plain]) => (
            <button
              key={label}
              type="button"
              disabled={disabled}
              aria-pressed={!!piece.plain === plain}
              onClick={() => onChange({ plain })}
              className={`flex min-h-11 min-w-0 flex-col items-center gap-1 rounded-lg border p-1.5 text-xs ${
                !!piece.plain === plain ? "border-primary bg-accent" : ""
              }`}
            >
              <img src={url} alt="" className="size-8 shrink-0 object-contain" />
              {label}
            </button>
          ))}
        </div>
      )}
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 break-words pt-3 text-sm font-medium leading-snug">
          {piece.name.trim() || "No name yet"}
        </p>
        <button
          type="button"
          aria-expanded={open}
          aria-label={`${open ? "Close" : "Edit"} ${piece.name || "this piece"}`}
          disabled={disabled}
          onClick={() => setOpen(!open)}
          className="min-h-11 shrink-0 px-1 text-xs underline underline-offset-4"
        >
          {open ? "Done" : "Edit"}
        </button>
      </div>
      {note && <p className="text-xs leading-snug text-muted-foreground">{note}</p>}
      {open && (
        <>
          <input
            aria-label="Piece name"
            maxLength={120}
            disabled={disabled}
            value={piece.name}
            onChange={(e) => onChange({ name: e.target.value, named: true })}
            className={field}
          />
          <TypePicker
            value={piece.category}
            piece={piece.name}
            disabled={disabled}
            onChange={(category) => onChange({ ...correct(piece, { category }), named: true })}
          />
          <select
            aria-label="Piece colour"
            disabled={disabled}
            value={piece.color ?? ""}
            onChange={(e) =>
              onChange({ ...correct(piece, { color: e.target.value || null }), named: true })
            }
            className={field}
          >
            <option value="">Colour not set</option>
            {COLORS.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          <button
            type="button"
            disabled={disabled}
            onClick={onEdit}
            className="inline-flex min-h-11 items-center gap-2 text-xs underline underline-offset-4"
          >
            <Eraser size={14} />
            Tidy edges
          </button>
          {(piece.shop?.state === "ready" || piece.shop?.state === "failed") && (
            <button
              type="button"
              disabled={disabled}
              onClick={onRedo}
              className="inline-flex min-h-11 items-center gap-2 text-xs underline underline-offset-4"
            >
              <RefreshCw size={14} />
              {piece.shop.state === "ready" ? "Clean it again" : "Try a clean picture again"}
            </button>
          )}
        </>
      )}
    </li>
  );
}
