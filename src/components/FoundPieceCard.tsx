import { useState } from "react";
import { Check, Eraser } from "lucide-react";
import { TypePicker } from "@/components/TypePicker";
import { correct } from "@/lib/garment-types";
import { COLORS } from "@/lib/wardrobe";
import type { CutPiece } from "@/lib/garment-finder";

export type ReviewPiece = CutPiece & {
  id: string;
  /** The photo it came from. */
  file: File;
  url: string;
  keep: boolean;
  /** Set once the person has ticked or unticked it, so nothing changes their choice. */
  touched?: boolean;
  /** Set once the person has tidied the edges by hand. */
  tidied?: boolean;
  alike: string | null;
};

export function FoundPieceCard({
  piece,
  disabled,
  onChange,
  onEdit,
}: {
  piece: ReviewPiece;
  disabled: boolean;
  onChange: (patch: Partial<ReviewPiece>) => void;
  onEdit: () => void;
}) {
  const [open, setOpen] = useState(false);
  const note =
    piece.alike ??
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
        <img src={piece.url} alt="" className="max-h-full max-w-full object-contain" />
        <span
          className={`absolute right-2 top-2 grid size-7 place-items-center rounded-full border ${
            piece.keep ? "bg-primary text-primary-foreground" : "bg-card"
          }`}
        >
          {piece.keep && <Check size={15} />}
        </span>
      </button>
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 break-words pt-3 text-sm font-medium leading-snug">
          {piece.name.trim() || "No name yet"}
        </p>
        <button
          type="button"
          aria-expanded={open}
          aria-label={`${open ? "Close" : "Change"} ${piece.name || "this piece"}`}
          disabled={disabled}
          onClick={() => setOpen(!open)}
          className="min-h-11 shrink-0 px-1 text-xs underline underline-offset-4"
        >
          {open ? "Done" : "Change"}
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
            onChange={(e) => onChange({ name: e.target.value })}
            className={field}
          />
          <TypePicker
            value={piece.category}
            piece={piece.name}
            disabled={disabled}
            onChange={(category) => onChange(correct(piece, { category }))}
          />
          <select
            aria-label="Piece colour"
            disabled={disabled}
            value={piece.color ?? ""}
            onChange={(e) => onChange(correct(piece, { color: e.target.value || null }))}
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
        </>
      )}
    </li>
  );
}
