import { useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { GarmentSticker } from "@/components/LookBoard";
import { SLOT_LABELS, slotOf, type Slot } from "@/lib/styling";
import type { ClothingItem } from "@/lib/wardrobe";
import { cn } from "@/lib/utils";

const PAGE = 60;

/** Tap to add, or drag a piece onto the canvas (upwards on touch, any way with a mouse). */
export function WardrobeTray({
  items,
  used,
  onAdd,
  onDrop,
}: {
  items: ClothingItem[];
  used: Set<string>;
  onAdd: (item: ClothingItem) => void;
  onDrop: (item: ClothingItem, clientX: number, clientY: number) => void;
}) {
  const [slot, setSlot] = useState<Slot | null>(null);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [ghost, setGhost] = useState<{ item: ClothingItem; x: number; y: number } | null>(null);
  const drag = useRef<{ item: ClothingItem; x: number; y: number; active: boolean } | null>(null);
  const suppressClick = useRef(false);

  const slots = useMemo(
    () =>
      (Object.keys(SLOT_LABELS) as Slot[]).filter((s) =>
        items.some((i) => slotOf(i.category) === s),
      ),
    [items],
  );
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter(
      (item) =>
        (!slot || slotOf(item.category) === slot) &&
        (!q ||
          [item.name, item.brand, item.color, item.category].join(" ").toLowerCase().includes(q)),
    );
  }, [items, slot, query]);

  function move(event: ReactPointerEvent) {
    const d = drag.current;
    if (!d) return;
    if (!d.active && Math.hypot(event.clientX - d.x, event.clientY - d.y) > 8) {
      d.active = true;
    }
    if (d.active) setGhost({ item: d.item, x: event.clientX, y: event.clientY });
  }
  function end(event: ReactPointerEvent) {
    const d = drag.current;
    drag.current = null;
    setGhost(null);
    if (!d?.active || event.type === "pointercancel") return;
    suppressClick.current = true;
    setTimeout(() => (suppressClick.current = false));
    onDrop(d.item, event.clientX, event.clientY);
  }

  return (
    <section aria-label="Your wardrobe" className="flex min-h-0 flex-col">
      <div className="flex items-center gap-2 px-4 pt-3 lg:flex-col lg:items-stretch lg:pt-4">
        <input
          type="search"
          aria-label="Find a piece"
          placeholder="Find a piece…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="h-10 w-28 shrink-0 rounded-full border bg-background px-4 text-sm lg:w-full"
        />
        <div className="flex gap-1 overflow-x-auto lg:flex-wrap">
          {[null, ...slots].map((s) => (
            <button
              key={s ?? "all"}
              aria-pressed={slot === s}
              onClick={() => {
                setSlot(s);
                setLimit(PAGE);
              }}
              className={cn(
                "h-9 shrink-0 rounded-full px-3 text-xs transition-colors",
                slot === s ? "bg-primary text-primary-foreground" : "text-muted-foreground",
              )}
            >
              {s ? SLOT_LABELS[s] : "All"}
            </button>
          ))}
        </div>
      </div>
      <div className="flex min-h-0 gap-2 overflow-x-auto p-3 lg:grid lg:auto-rows-max lg:grid-cols-3 lg:overflow-y-auto lg:overflow-x-hidden lg:p-4">
        {shown.slice(0, limit).map((item) => (
          <button
            key={item.id}
            title={item.name}
            aria-label={`Add ${item.name}`}
            className={cn(
              "relative aspect-[3/4] w-20 shrink-0 touch-pan-x select-none rounded-xl border bg-background p-1.5 transition-colors hover:border-foreground/30 lg:w-auto lg:touch-pan-y",
              used.has(item.id) && "border-clay",
            )}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              // Capture straight away: a quick flick can leave the tile before the first move.
              event.currentTarget.setPointerCapture(event.pointerId);
              drag.current = { item, x: event.clientX, y: event.clientY, active: false };
            }}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
            onClick={() => {
              if (!suppressClick.current) onAdd(item);
            }}
          >
            <GarmentSticker item={item} className="pointer-events-none" />
          </button>
        ))}
        {shown.length > limit && (
          <button
            className="h-11 shrink-0 rounded-full border px-4 text-xs lg:col-span-3"
            onClick={() => setLimit((n) => n + PAGE)}
          >
            Show more
          </button>
        )}
        {!shown.length && (
          <div className="py-3 text-sm text-muted-foreground lg:col-span-3">
            {items.length ? (
              "No pieces match."
            ) : (
              <Link to="/upload" className="inline-flex items-center gap-2 underline">
                <Plus size={15} /> Add your first piece
              </Link>
            )}
          </div>
        )}
      </div>
      {ghost && (
        <div
          className="pointer-events-none fixed left-0 top-0 z-50 h-40 w-32 opacity-90"
          style={{ transform: `translate(${ghost.x - 64}px, ${ghost.y - 80}px)` }}
        >
          <GarmentSticker item={ghost.item} className="garment-sticker" />
        </div>
      )}
    </section>
  );
}
