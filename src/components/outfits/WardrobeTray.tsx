import { useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { GarmentSticker } from "@/components/LookBoard";
import { tick } from "@/lib/feel";
import { SLOT_LABELS, slotOf, type Slot } from "@/lib/styling";
import type { ClothingItem } from "@/lib/wardrobe";
import { cn } from "@/lib/utils";

const PAGE = 60;

/** Tap to put on or take off, or drag a piece onto the character (upwards on touch). */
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
          className="h-10 w-32 shrink-0 rounded-full bg-muted px-4 text-base outline-offset-0 lg:w-full"
        />
        <div className="-mr-4 flex gap-1 overflow-x-auto pr-4 [scrollbar-width:none] lg:mr-0 lg:flex-wrap lg:pr-0">
          {[null, ...slots].map((s) => (
            <button
              key={s ?? "all"}
              aria-pressed={slot === s}
              onClick={() => {
                setSlot(s);
                setLimit(PAGE);
              }}
              className={cn(
                "press h-10 shrink-0 rounded-full px-3.5 text-sm font-medium",
                slot === s ? "bg-primary text-primary-foreground" : "text-muted-foreground",
              )}
            >
              {s ? SLOT_LABELS[s] : "All"}
            </button>
          ))}
        </div>
      </div>
      <div className="flex min-h-0 gap-2.5 overflow-x-auto p-3 [scrollbar-width:none] lg:grid lg:auto-rows-max lg:grid-cols-3 lg:overflow-y-auto lg:overflow-x-hidden lg:p-4">
        {shown.slice(0, limit).map((item) => (
          <button
            key={item.id}
            title={item.name}
            aria-label={`${used.has(item.id) ? "Take off" : "Put on"} ${item.name}`}
            aria-pressed={used.has(item.id)}
            className={cn(
              "relative aspect-[3/4] w-20 shrink-0 touch-pan-x select-none rounded-2xl bg-muted p-1.5 ring-2 ring-inset ring-transparent transition-[scale,background-color] duration-200 ease-out active:scale-[0.95] lg:w-auto lg:touch-pan-y",
              used.has(item.id) && "bg-accent ring-primary/70",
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
              if (suppressClick.current) return;
              tick();
              onAdd(item);
            }}
          >
            <GarmentSticker item={item} className="pointer-events-none" />
          </button>
        ))}
        {shown.length > limit && (
          <button className="chip h-11 lg:col-span-3" onClick={() => setLimit((n) => n + PAGE)}>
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
          className="pointer-events-none fixed left-0 top-0 z-50 h-40 w-32"
          style={{ transform: `translate(${ghost.x - 64}px, ${ghost.y - 80}px)` }}
        >
          {/* Grows out of its tile into the finger's hold. */}
          <div className="h-full opacity-95 transition-[scale] duration-200 ease-out starting:scale-50">
            <GarmentSticker item={ghost.item} className="garment-sticker" />
          </div>
        </div>
      )}
    </section>
  );
}
