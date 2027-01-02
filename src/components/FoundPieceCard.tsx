import { useState } from "react";
import { Check, Eraser, Loader2, RefreshCw } from "lucide-react";
import { TypePicker } from "@/components/TypePicker";
import { Segments } from "@/components/ui/segments";
import { tick } from "@/lib/feel";
import { correct, nameOf, shortType, typeInName } from "@/lib/garment-types";
import { COLORS } from "@/lib/wardrobe";
import { asksType, chosen, type ReviewPiece } from "@/lib/review-piece";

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
  const working = piece.shop?.state === "working" || piece.look === "working";
  const asking = asksType(piece) && !working;
  const title = asksType(piece)
    ? piece.named && piece.name.trim()
      ? piece.name.trim()
      : `${piece.color && piece.color !== "Multi" ? piece.color : "New"} piece`
    : piece.name.trim() || "No name yet";
  const either = piece.either;
  const pick = (category: string) =>
    onChange({ ...correct(piece, { category }), named: true, unsure: false, either: undefined });
  const note =
    piece.alike ??
    (asking ? "What is it? Pick a type" : null) ??
    (!piece.name.trim() && !working ? "Tap Edit to give it a name" : null) ??
    (either ? "Tap the other type if this is wrong" : null) ??
    (piece.unsure && !working && !piece.named ? "Check the type. It isn't certain" : null) ??
    (shop ? "Redrawn by AI. Check print and details" : null) ??
    (!piece.clear
      ? "Hard to make out here. Try another photo"
      : piece.patched
        ? "A covered part was filled in to match"
        : piece.laidOut
          ? piece.ready
            ? "Used as it is, because it is already cut out"
            : null
          : piece.guessed && !piece.tidied
            ? "The waistline is a guess. Tidy the edges"
            : piece.partial
              ? "Partly hidden in this photo"
              : piece.small
                ? "Small in this photo, so it may look soft"
                : null);
  const field = "h-11 w-full min-w-0 rounded-xl border border-input bg-card px-3 text-base";
  return (
    <li className={`surface rise flex flex-col gap-2 p-2.5 ${open ? "max-sm:col-span-2" : ""}`}>
      <button
        type="button"
        role="checkbox"
        aria-checked={piece.keep}
        aria-label={`Add ${title}`}
        disabled={disabled}
        onClick={() => {
          tick();
          onChange({ keep: !piece.keep, touched: true });
        }}
        className="press sticker-preview relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-2xl p-3"
      >
        {/* The clean picture comes into focus where the cutout was. */}
        <img
          key={shop?.url ?? piece.url}
          src={shop?.url ?? piece.url}
          alt=""
          className={`develop max-h-full max-w-full object-contain transition-opacity duration-200 ${
            piece.keep ? "" : "opacity-45"
          }`}
        />
        {piece.shop?.state === "working" && <span aria-hidden className="sheen absolute inset-0" />}
        {working && (
          <span className="fade absolute bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-card/95 px-3 py-1.5 text-xs font-medium">
            <Loader2 size={13} className="animate-spin" />
            {piece.look === "working" ? "Naming" : "Cleaning"}
          </span>
        )}
        <span
          className={`absolute right-2 top-2 grid size-7 place-items-center rounded-full border-2 transition-colors duration-150 ${
            piece.keep
              ? "border-primary bg-primary text-primary-foreground"
              : "border-input bg-card"
          }`}
        >
          {piece.keep && <Check size={15} strokeWidth={3} className="pop" />}
        </span>
      </button>
      {piece.shop?.state === "ready" && (
        <div className="fade" role="group" aria-label="Picture to keep">
          <fieldset disabled={disabled} className="disabled:opacity-60">
            <Segments
              options={[
                ["clean", "Clean"],
                ["photo", "My photo"],
              ]}
              value={piece.plain ? "photo" : "clean"}
              onChange={(key) => onChange({ plain: key === "photo" })}
              className="[&>button]:px-1 [&>button]:text-[0.8125rem]"
            />
          </fieldset>
        </div>
      )}
      <div className="flex items-start justify-between gap-1 pl-1">
        <p className="min-w-0 break-words pt-2.5 text-[0.9375rem] font-semibold leading-snug">
          {title}
        </p>
        <button
          type="button"
          aria-expanded={open}
          aria-label={`${open ? "Close" : "Edit"} ${title}`}
          disabled={disabled}
          onClick={() => setOpen(!open)}
          className="press min-h-11 shrink-0 px-2 text-[0.9375rem] font-medium text-primary"
        >
          {open ? "Done" : "Edit"}
        </button>
      </div>
      {note && (
        <p className="px-1 pb-1 text-[0.8125rem] leading-snug text-muted-foreground">{note}</p>
      )}
      {either && !open && (
        <div className="fade" role="group" aria-label={`Type of ${title}`}>
          <fieldset disabled={disabled} className="disabled:opacity-60">
            <Segments
              options={[
                [either.type, shortType(either.type)],
                [either.second, shortType(either.second)],
              ]}
              value={piece.category}
              onChange={(category) =>
                onChange({
                  category,
                  name: category === either.type ? either.name : nameOf(piece.color, category),
                  named: true,
                })
              }
              className="[&>button]:px-1 [&>button]:text-[0.8125rem]"
            />
          </fieldset>
        </div>
      )}
      {asking && !open && <TypePicker value="" piece={title} disabled={disabled} onChange={pick} />}
      {open && (
        <div className="stagger flex flex-col gap-2 pb-1">
          <input
            aria-label="Piece name"
            maxLength={120}
            disabled={disabled}
            placeholder="Name"
            value={asksType(piece) && !piece.named ? "" : piece.name}
            onChange={(e) => onChange({ name: e.target.value, named: true, either: undefined })}
            onBlur={() => {
              // "Navy dress" says what it is as well.
              const category = asksType(piece) && piece.named ? typeInName(piece.name) : null;
              if (category) onChange({ category, unsure: false });
            }}
            className={field}
          />
          <TypePicker
            key={asksType(piece) ? "ask" : "set"}
            value={asksType(piece) ? "" : piece.category}
            piece={title}
            disabled={disabled}
            onChange={pick}
          />
          <select
            aria-label="Piece colour"
            disabled={disabled}
            value={piece.color ?? ""}
            onChange={(e) =>
              onChange({
                ...correct(piece, { color: e.target.value || null }),
                named: true,
                either: undefined,
              })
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
            className="press flex min-h-11 items-center justify-center gap-2 rounded-full bg-muted px-4 text-[0.9375rem] font-medium"
          >
            <Eraser size={17} />
            Tidy edges
          </button>
          {(piece.ready || piece.shop?.state === "ready" || piece.shop?.state === "failed") && (
            <button
              type="button"
              disabled={disabled || working}
              onClick={onRedo}
              className="press flex min-h-11 items-center justify-center gap-2 rounded-full bg-muted px-4 text-[0.9375rem] font-medium"
            >
              <RefreshCw size={17} />
              {piece.shop?.state === "ready"
                ? "Clean it again"
                : piece.shop?.state === "failed"
                  ? "Try a clean picture again"
                  : "Make a clean picture"}
            </button>
          )}
        </div>
      )}
    </li>
  );
}
