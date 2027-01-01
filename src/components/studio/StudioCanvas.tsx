import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { LockKeyhole, Minus, Plus, Shirt } from "lucide-react";
import { useSignedUrl } from "@/components/ItemImage";
import { stickerPath } from "@/lib/stickers";
import { textFont } from "@/lib/export-studio";
import {
  boundsOf,
  expandGroups,
  isDark,
  moveObjects,
  snapAngle,
  snapMove,
  updateObjects,
  type Guide,
  type StudioDoc,
  type StudioObject,
} from "@/lib/studio";
import type { ClothingItem } from "@/lib/wardrobe";
import { cn } from "@/lib/utils";

type Point = { x: number; y: number };
type Gesture =
  | {
      kind: "move";
      start: Point;
      base: StudioDoc;
      ids: string[];
      moved: boolean;
      collapse?: string;
    }
  | { kind: "resize"; base: StudioDoc; id: string; from: number }
  | { kind: "rotate"; base: StudioDoc; id: string; from: number }
  | { kind: "marquee"; start: Point; add: string[] }
  | { kind: "pan"; start: Point; pan: Point; moved: boolean };

function textureStyle(doc: StudioDoc): CSSProperties {
  const ink = isDark(doc.background) ? "rgba(255,255,255,.1)" : "rgba(40,30,20,.09)";
  if (doc.texture === "dots")
    return {
      backgroundImage: `radial-gradient(circle, ${ink} 3px, transparent 3.5px)`,
      backgroundSize: "60px 60px",
    };
  if (doc.texture === "none") return {};
  const step = doc.texture === "grid" ? 60 : 9;
  const line = doc.texture === "grid" ? ink : ink.replace(/[\d.]+\)$/, "0.045)");
  return {
    backgroundImage: `linear-gradient(${line} 1.5px, transparent 1.5px), linear-gradient(90deg, ${line} 1.5px, transparent 1.5px)`,
    backgroundSize: `${step}px ${step}px`,
  };
}

const CanvasObject = memo(function CanvasObject({
  object,
  item,
  selected,
  onAspect,
}: {
  object: StudioObject;
  item: ClothingItem | undefined;
  selected: boolean;
  onAspect: (itemId: string, aspect: number) => void;
}) {
  const { data: url } = useSignedUrl(item ? stickerPath(item) : null);
  const name = object.kind === "text" ? `Text: ${object.text}` : (item?.name ?? "Missing piece");
  return (
    <div
      role="button"
      tabIndex={0}
      data-object={object.id}
      aria-label={`${name}${object.locked ? ", locked" : ""}`}
      aria-pressed={selected}
      className={cn(
        "absolute left-0 top-0 select-none outline-none focus-visible:ring-4 focus-visible:ring-clay",
        object.locked ? "cursor-default" : "cursor-grab active:cursor-grabbing",
      )}
      style={{
        width: object.w,
        height: object.h,
        transform: `translate(${object.x - object.w / 2}px, ${object.y - object.h / 2}px) rotate(${object.rotation}deg)`,
      }}
    >
      {object.kind === "text" ? (
        <div
          className="flex h-full w-full items-center justify-center overflow-hidden whitespace-pre text-center"
          style={{ font: textFont(object.font, object.h), lineHeight: 1, color: object.color }}
        >
          {object.text}
        </div>
      ) : url ? (
        <img
          src={url}
          alt=""
          draggable={false}
          onLoad={(event) => {
            const { naturalWidth, naturalHeight } = event.currentTarget;
            if (item && naturalHeight) onAspect(item.id, naturalWidth / naturalHeight);
          }}
          className="garment-sticker pointer-events-none h-full w-full object-contain"
        />
      ) : (
        <div className="grid h-full w-full place-items-center rounded-3xl border-2 border-dashed border-foreground/20 text-muted-foreground">
          <Shirt size={64} strokeWidth={1} />
        </div>
      )}
    </div>
  );
});

export function StudioCanvas({
  doc,
  items,
  selection,
  onSelect,
  onCommit,
  onAspect,
  snap,
  stageRef,
}: {
  doc: StudioDoc;
  items: Map<string, ClothingItem>;
  selection: string[];
  onSelect: (ids: string[]) => void;
  onCommit: (doc: StudioDoc) => void;
  onAspect: (itemId: string, aspect: number) => void;
  snap: { grid: boolean; guides: boolean };
  stageRef: RefObject<HTMLDivElement | null>;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(0.4);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<Point>({ x: 0, y: 0 });
  // While dragging, edits live here; one undo step is committed on release.
  const [live, setLive] = useState<StudioDoc | null>(null);
  const liveRef = useRef<StudioDoc | null>(null);
  const [guides, setGuides] = useState<Guide[]>([]);
  const [marquee, setMarquee] = useState<{ a: Point; b: Point } | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const pointers = useRef(new Map<number, Point>());
  const pinch = useRef<{ distance: number; zoom: number } | null>(null);
  const frame = useRef(0);
  const shown = live ?? doc;
  const scale = fit * zoom;
  const structured = doc.mode === "structured";

  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const measure = () => {
      const { clientWidth, clientHeight } = element;
      setFit(Math.min((clientWidth - 32) / doc.width, (clientHeight - 32) / doc.height));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [doc.width, doc.height]);

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    // React's wheel listener is passive, so zooming needs a native one.
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        setZoom((z) => clampZoom(z * Math.exp(-event.deltaY / 300)));
      } else if (zoom > 1) {
        event.preventDefault();
        setPan((p) => ({ x: p.x - event.deltaX, y: p.y - event.deltaY }));
      }
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, [zoom]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const toCanvas = (event: { clientX: number; clientY: number }): Point => {
    const rect = stageRef.current!.getBoundingClientRect();
    return { x: (event.clientX - rect.left) / scale, y: (event.clientY - rect.top) / scale };
  };
  const show = (next: StudioDoc) => {
    liveRef.current = next;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => setLive(liveRef.current));
  };
  const cancel = useCallback(() => {
    cancelAnimationFrame(frame.current);
    gesture.current = null;
    liveRef.current = null;
    setLive(null);
    setGuides([]);
    setMarquee(null);
  }, []);

  function down(event: ReactPointerEvent) {
    if (event.button === 2) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 2) {
      cancel();
      const [a, b] = [...pointers.current.values()] as [Point, Point];
      pinch.current = { distance: Math.hypot(a.x - b.x, a.y - b.y), zoom };
      return;
    }
    if (pointers.current.size > 2) return;
    viewport.current!.setPointerCapture(event.pointerId);
    const target = event.target as HTMLElement;
    const at = toCanvas(event);
    const handle = target.closest<HTMLElement>("[data-handle]")?.dataset["handle"];
    const only = doc.objects.find((o) => o.id === selection[0]);
    if (handle && only) {
      gesture.current =
        handle === "rotate"
          ? {
              kind: "rotate",
              base: doc,
              id: only.id,
              from: Math.atan2(at.y - only.y, at.x - only.x),
            }
          : {
              kind: "resize",
              base: doc,
              id: only.id,
              from: Math.max(1, Math.hypot(at.x - only.x, at.y - only.y)),
            };
      return;
    }
    const id = target.closest<HTMLElement>("[data-object]")?.dataset["object"];
    if (id && event.button === 0) {
      const family = expandGroups(doc, [id]);
      let next = family;
      let collapse: string | undefined;
      if (event.shiftKey)
        next = selection.includes(id)
          ? selection.filter((s) => !family.includes(s))
          : [...selection, ...family];
      else if (selection.includes(id)) {
        next = selection;
        collapse = id;
      }
      onSelect(next);
      gesture.current = { kind: "move", start: at, base: doc, ids: next, moved: false, collapse };
      return;
    }
    if (event.pointerType === "mouse" && event.button === 0) {
      const add = event.shiftKey ? selection : [];
      onSelect(add);
      gesture.current = { kind: "marquee", start: at, add };
    } else
      gesture.current = {
        kind: "pan",
        start: { x: event.clientX, y: event.clientY },
        pan,
        moved: false,
      };
  }

  function move(event: ReactPointerEvent) {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pinch.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [Point, Point];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      setZoom(clampZoom((pinch.current.zoom * distance) / pinch.current.distance));
      return;
    }
    const g = gesture.current;
    if (!g) return;
    const at = toCanvas(event);
    if (g.kind === "move") {
      const dx = at.x - g.start.x;
      const dy = at.y - g.start.y;
      if (!g.moved && Math.hypot(dx, dy) * scale < 4) return;
      g.moved = true;
      if (structured) return;
      const snapped = snapMove(g.base, g.ids, dx, dy, {
        grid: snap.grid && !event.altKey,
        guides: snap.guides && !event.altKey,
        threshold: 6 / scale,
      });
      setGuides(snapped.guides);
      show(moveObjects(g.base, g.ids, snapped.dx, snapped.dy));
    } else if (g.kind === "resize") {
      const o = g.base.objects.find((x) => x.id === g.id)!;
      const ratio = Math.min(
        Math.max(Math.hypot(at.x - o.x, at.y - o.y) / g.from, 32 / Math.min(o.w, o.h)),
        (g.base.width * 2.5) / Math.max(o.w, o.h),
      );
      show(updateObjects(g.base, [g.id], (x) => ({ ...x, w: o.w * ratio, h: o.h * ratio })));
    } else if (g.kind === "rotate") {
      const o = g.base.objects.find((x) => x.id === g.id)!;
      const turn = ((Math.atan2(at.y - o.y, at.x - o.x) - g.from) * 180) / Math.PI;
      const rotation = snapAngle(o.rotation + turn, event.altKey ? 0 : 4);
      show(updateObjects(g.base, [g.id], (x) => ({ ...x, rotation })));
    } else if (g.kind === "marquee") {
      setMarquee({ a: g.start, b: at });
      const left = Math.min(g.start.x, at.x);
      const right = Math.max(g.start.x, at.x);
      const top = Math.min(g.start.y, at.y);
      const bottom = Math.max(g.start.y, at.y);
      const hit = doc.objects
        .filter((o) => {
          const b = boundsOf([o]);
          return b.left < right && b.right > left && b.top < bottom && b.bottom > top;
        })
        .map((o) => o.id);
      onSelect([...new Set([...g.add, ...expandGroups(doc, hit)])]);
    } else {
      const dx = event.clientX - g.start.x;
      const dy = event.clientY - g.start.y;
      if (Math.hypot(dx, dy) > 4) g.moved = true;
      if (g.moved) setPan({ x: g.pan.x + dx, y: g.pan.y + dy });
    }
  }

  function up(event: ReactPointerEvent) {
    pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    const g = gesture.current;
    const result = liveRef.current;
    if (event.type === "pointercancel") return cancel();
    if (g?.kind === "pan" && !g.moved) onSelect([]);
    if (g?.kind === "move" && !g.moved && g.collapse && !event.shiftKey)
      onSelect(expandGroups(doc, [g.collapse]));
    cancel();
    if (result) onCommit(result);
  }

  const chosen = shown.objects.filter((o) => selection.includes(o.id));
  const single = chosen.length === 1 ? chosen[0]! : null;
  const handleSize = 14 / scale;

  return (
    <div
      ref={viewport}
      className="relative h-full w-full touch-none overflow-hidden"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
    >
      <div
        ref={stageRef}
        data-testid="studio-stage"
        role="group"
        aria-label="Outfit canvas"
        className="absolute left-1/2 top-1/2 origin-top-left shadow-[var(--shadow-lift)]"
        style={{
          width: doc.width,
          height: doc.height,
          transform: `translate(${pan.x - (doc.width * scale) / 2}px, ${pan.y - (doc.height * scale) / 2}px) scale(${scale})`,
          backgroundColor: doc.background,
        }}
      >
        <div className="absolute inset-0 overflow-hidden" style={textureStyle(doc)}>
          {shown.objects.map((object) => (
            <CanvasObject
              key={object.id}
              object={object}
              item={object.itemId ? items.get(object.itemId) : undefined}
              selected={selection.includes(object.id)}
              onAspect={onAspect}
            />
          ))}
        </div>
        {chosen.map((o) => (
          <div
            key={o.id}
            className="pointer-events-none absolute left-0 top-0"
            style={{
              width: o.w,
              height: o.h,
              transform: `translate(${o.x - o.w / 2}px, ${o.y - o.h / 2}px) rotate(${o.rotation}deg)`,
              outline: `${1.5 / scale}px ${o.locked ? "dashed" : "solid"} var(--clay)`,
            }}
          >
            {o.locked && (
              <span
                className="absolute left-0 top-0 grid origin-top-left place-items-center rounded-full bg-primary p-1.5 text-white"
                style={{ transform: `scale(${1 / scale})` }}
              >
                <LockKeyhole size={12} />
              </span>
            )}
            {single && !o.locked && !structured && (
              <>
                {(["0 0", "100% 0", "0 100%", "100% 100%"] as const).map((corner, i) => {
                  const [left, top] = corner.split(" ");
                  return (
                    <span
                      key={corner}
                      data-handle="resize"
                      className="pointer-events-auto absolute grid place-items-center"
                      style={{
                        left,
                        top,
                        width: handleSize * 2.4,
                        height: handleSize * 2.4,
                        margin: -handleSize * 1.2,
                        cursor: i === 0 || i === 3 ? "nwse-resize" : "nesw-resize",
                      }}
                    >
                      <span
                        className="rounded-full border-primary bg-white"
                        style={{
                          width: handleSize,
                          height: handleSize,
                          borderWidth: 2 / scale,
                        }}
                      />
                    </span>
                  );
                })}
                <span
                  data-handle="rotate"
                  className="pointer-events-auto absolute left-1/2 grid cursor-grab place-items-center"
                  style={{
                    top: -handleSize * 3.4,
                    width: handleSize * 2.4,
                    height: handleSize * 2.4,
                    marginLeft: -handleSize * 1.2,
                  }}
                >
                  <span
                    className="rounded-full bg-primary"
                    style={{ width: handleSize, height: handleSize }}
                  />
                </span>
              </>
            )}
          </div>
        ))}
        {guides.map((guide) => (
          <span
            key={`${guide.axis}-${guide.at}`}
            className="pointer-events-none absolute bg-primary"
            style={
              guide.axis === "x"
                ? { left: guide.at, top: 0, width: 1.5 / scale, height: "100%" }
                : { top: guide.at, left: 0, height: 1.5 / scale, width: "100%" }
            }
          />
        ))}
        {marquee && (
          <span
            className="pointer-events-none absolute border-primary bg-primary/10"
            style={{
              borderWidth: 1 / scale,
              left: Math.min(marquee.a.x, marquee.b.x),
              top: Math.min(marquee.a.y, marquee.b.y),
              width: Math.abs(marquee.a.x - marquee.b.x),
              height: Math.abs(marquee.a.y - marquee.b.y),
            }}
          />
        )}
      </div>
      <div
        className="absolute bottom-3 right-3 flex items-center glass rounded-full text-xs font-medium"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <button
          className="press grid size-10 place-items-center"
          aria-label="Zoom out"
          onClick={() => setZoom((z) => clampZoom(z / 1.25))}
        >
          <Minus size={14} />
        </button>
        <button
          className="min-w-11 tabular-nums"
          aria-label="Fit canvas to screen"
          onClick={() => {
            setZoom(1);
            setPan({ x: 0, y: 0 });
          }}
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          className="press grid size-10 place-items-center"
          aria-label="Zoom in"
          onClick={() => setZoom((z) => clampZoom(z * 1.25))}
        >
          <Plus size={14} />
        </button>
      </div>
    </div>
  );
}

const clampZoom = (zoom: number) => Math.min(5, Math.max(0.4, zoom));
