import { z } from "zod";
import { slotOf, type Slot } from "./styling.ts";

/**
 * Dock Studio document model. Pure functions only: no React, no Supabase.
 * x and y are the CENTRE of an object, in canvas units; array order is layer order.
 */

const objectSchema = z.object({
  id: z.string(),
  kind: z.enum(["garment", "text"]),
  itemId: z.string().optional(),
  text: z.string().max(200).optional(),
  color: z.string().max(32).optional(),
  font: z.enum(["display", "sans"]).optional(),
  x: z.number().finite(),
  y: z.number().finite(),
  w: z.number().positive().finite(),
  h: z.number().positive().finite(),
  rotation: z.number().finite(),
  locked: z.boolean(),
  groupId: z.string().optional(),
});
const docSchema = z.object({
  version: z.literal(1),
  /** Stable across undo, so saving always updates the look being edited. */
  draftId: z.string(),
  outfitId: z.string().nullable(),
  title: z.string().max(120),
  occasion: z.string().nullable(),
  width: z.number().positive().max(4000),
  height: z.number().positive().max(4000),
  background: z.string().max(32),
  texture: z.enum(["none", "dots", "grid", "linen"]),
  mode: z.enum(["freeform", "structured"]),
  objects: z.array(objectSchema).max(200),
});
export type StudioObject = z.infer<typeof objectSchema>;
export type StudioDoc = z.infer<typeof docSchema>;
export type Texture = StudioDoc["texture"];

export const CANVAS_SIZES = [
  { key: "portrait", label: "Portrait 4:5", width: 1080, height: 1350 },
  { key: "square", label: "Square 1:1", width: 1080, height: 1080 },
  { key: "story", label: "Story 9:16", width: 1080, height: 1920 },
  { key: "landscape", label: "Landscape 5:4", width: 1350, height: 1080 },
] as const;
export const BACKGROUNDS = [
  { label: "Paper", value: "#f3eee5" },
  { label: "White", value: "#ffffff" },
  { label: "Stone", value: "#d9d4ca" },
  { label: "Blush", value: "#efdce0" },
  { label: "Olive", value: "#dce0cf" },
  { label: "Sky", value: "#d8e1e8" },
  { label: "Clay", value: "#b9846a" },
  { label: "Charcoal", value: "#2b2926" },
] as const;
export const TEXTURES: Texture[] = ["none", "dots", "grid", "linen"];

const uid = () => crypto.randomUUID();

export function newDoc(): StudioDoc {
  return {
    version: 1,
    draftId: uid(),
    outfitId: null,
    title: "Untitled look",
    occasion: null,
    width: 1080,
    height: 1350,
    background: "#f3eee5",
    texture: "none",
    mode: "freeform",
    objects: [],
  };
}

export function parseDoc(value: unknown): StudioDoc | null {
  const parsed = docSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/* ---------------------------------------------------------------- History */

export type History = { past: StudioDoc[]; present: StudioDoc; future: StudioDoc[] };
const HISTORY_LIMIT = 100;

export const startHistory = (doc: StudioDoc): History => ({ past: [], present: doc, future: [] });
export function commit(history: History, doc: StudioDoc): History {
  if (doc === history.present) return history;
  return {
    past: [...history.past, history.present].slice(-HISTORY_LIMIT),
    present: doc,
    future: [],
  };
}
/** Changes the present without an undo step: titles, image proportions. */
export const amend = (history: History, doc: StudioDoc): History => ({ ...history, present: doc });
export function undo(history: History): History {
  const previous = history.past.at(-1);
  if (!previous) return history;
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
  };
}
export function redo(history: History): History {
  const [next, ...future] = history.future;
  if (!next) return history;
  return { past: [...history.past, history.present], present: next, future };
}
/** After a first save, every undo step of the same look must point at the saved row. */
export function linkOutfit(history: History, draftId: string, outfitId: string | null): History {
  const link = (doc: StudioDoc) => (doc.draftId === draftId ? { ...doc, outfitId } : doc);
  return {
    past: history.past.map(link),
    present: link(history.present),
    future: history.future.map(link),
  };
}

/* -------------------------------------------------------------- Placement */

type Box = { x: number; y: number; w: number; h: number };
/** Fractions of the canvas, by centre. */
const ZONES: Record<Exclude<Slot, "accessory">, Box> = {
  top: { x: 0.34, y: 0.27, w: 0.52, h: 0.4 },
  bottom: { x: 0.34, y: 0.7, w: 0.46, h: 0.46 },
  full: { x: 0.34, y: 0.5, w: 0.56, h: 0.82 },
  outer: { x: 0.78, y: 0.24, w: 0.38, h: 0.36 },
  shoes: { x: 0.77, y: 0.84, w: 0.36, h: 0.2 },
};
const ACCESSORY_SPOTS = [
  { x: 0.7, y: 0.52 },
  { x: 0.89, y: 0.52 },
  { x: 0.7, y: 0.67 },
  { x: 0.89, y: 0.67 },
];
export const MAX_ACCESSORIES = ACCESSORY_SPOTS.length;

export function zoneFor(doc: Pick<StudioDoc, "width" | "height">, slot: Slot, index = 0): Box {
  const zone =
    slot === "accessory"
      ? { ...ACCESSORY_SPOTS[index % ACCESSORY_SPOTS.length]!, w: 0.18, h: 0.14 }
      : ZONES[slot];
  return {
    x: zone.x * doc.width,
    y: zone.y * doc.height,
    w: zone.w * doc.width,
    h: zone.h * doc.height,
  };
}

/** Largest size of the given width/height ratio that fits the box. */
export function contain(box: { w: number; h: number }, aspect: number) {
  const w = Math.min(box.w, box.h * aspect);
  return { w, h: w / aspect };
}

/** What the canvas needs to know about a garment. */
export type GarmentInfo = { id: string; category: string; aspect?: number };
type Lookup = (itemId: string) => GarmentInfo | undefined;
/** Until an image has loaded its box is the whole space; the canvas trims it afterwards. */
const sizeIn = (box: { w: number; h: number }, aspect?: number) =>
  aspect ? contain(box, aspect) : { w: box.w, h: box.h };

const slotOfObject = (object: StudioObject, lookup: Lookup): Slot | null => {
  const item = object.itemId ? lookup(object.itemId) : undefined;
  return item ? slotOf(item.category) : null;
};

export function addGarment(
  doc: StudioDoc,
  item: GarmentInfo,
  lookup: Lookup,
  at?: { x: number; y: number },
): { doc: StudioDoc; id: string } {
  const slot = slotOf(item.category);
  const same = doc.objects.filter((object) => slotOfObject(object, lookup) === slot);
  let objects = doc.objects;
  if (doc.mode === "structured") {
    // One piece per position. A locked piece keeps its place, so the new one goes beside it.
    const replaced = new Set<string>();
    for (const object of objects) {
      const other = slotOfObject(object, lookup);
      if (object.locked || other === null) continue;
      if (slot !== "accessory" && other === slot) replaced.add(object.id);
      if (slot === "full" && (other === "top" || other === "bottom")) replaced.add(object.id);
      if ((slot === "top" || slot === "bottom") && other === "full") replaced.add(object.id);
    }
    objects = objects.filter((object) => !replaced.has(object.id));
  }
  const index = slot === "accessory" ? same.length : 0;
  const zone = zoneFor(doc, slot, index);
  const size = sizeIn(zone, item.aspect);
  const nudge = doc.mode === "freeform" && slot !== "accessory" ? (same.length % 6) * 36 : 0;
  const free = doc.mode === "freeform" && at;
  const object: StudioObject = {
    id: uid(),
    kind: "garment",
    itemId: item.id,
    x: free ? at.x : zone.x + nudge,
    y: free ? at.y : zone.y + nudge,
    ...size,
    rotation: 0,
    locked: false,
  };
  return { doc: { ...doc, objects: [...objects, object] }, id: object.id };
}

export function addText(doc: StudioDoc, text: string): { doc: StudioDoc; id: string } {
  const object: StudioObject = {
    id: uid(),
    kind: "text",
    text,
    font: "display",
    color: isDark(doc.background) ? "#f7f3ec" : "#282723",
    x: doc.width / 2,
    y: doc.height * 0.07,
    w: doc.width * 0.7,
    h: 90,
    rotation: 0,
    locked: false,
  };
  return { doc: { ...doc, objects: [...doc.objects, object] }, id: object.id };
}

export function isDark(hex: string) {
  const n = Number.parseInt(hex.slice(1), 16);
  return ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114 < 128;
}

/** Puts every unlocked garment in its outfit position. Locked pieces never move. */
export function arrange(doc: StudioDoc, lookup: Lookup): StudioDoc {
  const seen: Partial<Record<Slot, number>> = {};
  const objects = doc.objects.map((object) => {
    const slot = slotOfObject(object, lookup);
    if (!slot) return object;
    const index = seen[slot] ?? 0;
    seen[slot] = index + 1;
    if (object.locked) return object;
    const zone = zoneFor(doc, slot, index);
    const extra = slot === "accessory" ? 0 : index * 40;
    return {
      ...object,
      x: zone.x + extra,
      y: zone.y + extra,
      ...contain(zone, object.w / object.h),
      rotation: 0,
    };
  });
  return { ...doc, objects };
}

export const setMode = (doc: StudioDoc, mode: StudioDoc["mode"], lookup: Lookup): StudioDoc =>
  mode === "structured" ? arrange({ ...doc, mode }, lookup) : { ...doc, mode };

/**
 * Swaps the outfit on the canvas for another. Locked objects and text are returned
 * untouched; each new piece takes over the spot of the piece it replaces.
 */
export function applyOutfit(doc: StudioDoc, itemIds: string[], lookup: Lookup): StudioDoc {
  const wanted = [...new Set(itemIds)].filter((id) => lookup(id));
  const kept: StudioObject[] = [];
  const vacated: Partial<Record<Slot, StudioObject[]>> = {};
  const placed = new Set<string>();
  for (const object of doc.objects) {
    if (object.kind === "text" || object.locked) {
      kept.push(object);
      if (object.itemId) placed.add(object.itemId);
    } else if (object.itemId && wanted.includes(object.itemId) && !placed.has(object.itemId)) {
      kept.push(object);
      placed.add(object.itemId);
    } else {
      const slot = slotOfObject(object, lookup);
      if (slot) (vacated[slot] ??= []).push(object);
    }
  }
  let next: StudioDoc = { ...doc, objects: kept };
  for (const id of wanted) {
    if (placed.has(id)) continue;
    const item = lookup(id)!;
    const slot = slotOf(item.category);
    const spot = vacated[slot]?.shift();
    if (spot) {
      // Keep the person's scale relative to the position, so repeated swaps never shrink pieces.
      const zone = zoneFor(doc, slot);
      const factor = Math.max(spot.w / zone.w, spot.h / zone.h);
      const garment: StudioObject = {
        ...spot,
        id: uid(),
        itemId: id,
        groupId: undefined,
        ...sizeIn({ w: zone.w * factor, h: zone.h * factor }, item.aspect),
      };
      next = { ...next, objects: [...next.objects, garment] };
    } else next = addGarment(next, item, lookup).doc;
  }
  return next;
}

export function resizeCanvas(doc: StudioDoc, width: number, height: number): StudioDoc {
  if (width === doc.width && height === doc.height) return doc;
  const sx = width / doc.width;
  const sy = height / doc.height;
  const scale = Math.min(sx, sy);
  return {
    ...doc,
    width,
    height,
    objects: doc.objects.map((o) => ({
      ...o,
      x: o.x * sx,
      y: o.y * sy,
      w: o.w * scale,
      h: o.h * scale,
    })),
  };
}

/* --------------------------------------------------------------- Editing */

export function updateObjects(
  doc: StudioDoc,
  ids: Iterable<string>,
  change: (object: StudioObject) => StudioObject,
): StudioDoc {
  const set = new Set(ids);
  if (!doc.objects.some((object) => set.has(object.id))) return doc;
  return { ...doc, objects: doc.objects.map((o) => (set.has(o.id) ? change(o) : o)) };
}
const unlockedIds = (doc: StudioDoc, ids: Iterable<string>) => {
  const set = new Set(ids);
  return new Set(doc.objects.filter((o) => set.has(o.id) && !o.locked).map((o) => o.id));
};

export const moveObjects = (doc: StudioDoc, ids: Iterable<string>, dx: number, dy: number) =>
  updateObjects(doc, unlockedIds(doc, ids), (o) => ({ ...o, x: o.x + dx, y: o.y + dy }));

export function removeObjects(doc: StudioDoc, ids: Iterable<string>): StudioDoc {
  const gone = unlockedIds(doc, ids);
  return gone.size ? { ...doc, objects: doc.objects.filter((o) => !gone.has(o.id)) } : doc;
}

/** Copies objects, giving copied groups their own identity. */
export function pasteObjects(doc: StudioDoc, source: StudioObject[], offset = 40) {
  const groups = new Map<string, string>();
  const copies = source.map((object) => {
    let groupId = object.groupId;
    if (groupId) {
      if (!groups.has(groupId)) groups.set(groupId, uid());
      groupId = groups.get(groupId);
    }
    return {
      ...object,
      id: uid(),
      groupId,
      locked: false,
      x: object.x + offset,
      y: object.y + offset,
    };
  });
  return {
    doc: copies.length ? { ...doc, objects: [...doc.objects, ...copies] } : doc,
    ids: copies.map((copy) => copy.id),
  };
}

/** Lock state is set for the whole selection: lock all unless all are locked already. */
export function toggleLock(doc: StudioDoc, ids: string[]): StudioDoc {
  const chosen = doc.objects.filter((object) => ids.includes(object.id));
  const locked = !chosen.every((object) => object.locked);
  return updateObjects(doc, ids, (object) => ({ ...object, locked }));
}
export function groupObjects(doc: StudioDoc, ids: string[]): StudioDoc {
  if (ids.length < 2) return doc;
  const groupId = uid();
  return updateObjects(doc, ids, (object) => ({ ...object, groupId }));
}
export const ungroupObjects = (doc: StudioDoc, ids: string[]) =>
  updateObjects(doc, ids, (object) => ({ ...object, groupId: undefined }));

export function expandGroups(doc: StudioDoc, ids: Iterable<string>): string[] {
  const set = new Set(ids);
  const groups = new Set(
    doc.objects.filter((o) => set.has(o.id) && o.groupId).map((o) => o.groupId!),
  );
  return doc.objects
    .filter((o) => set.has(o.id) || (o.groupId && groups.has(o.groupId)))
    .map((o) => o.id);
}

export type LayerMove = "forward" | "backward" | "front" | "back";
export function reorder(doc: StudioDoc, ids: string[], move: LayerMove): StudioDoc {
  const set = new Set(ids);
  const moving = doc.objects.filter((o) => set.has(o.id));
  if (!moving.length) return doc;
  const rest = doc.objects.filter((o) => !set.has(o.id));
  if (move === "front") return { ...doc, objects: [...rest, ...moving] };
  if (move === "back") return { ...doc, objects: [...moving, ...rest] };
  const objects = [...doc.objects];
  if (move === "forward") {
    for (let i = objects.length - 2; i >= 0; i--)
      if (set.has(objects[i]!.id) && !set.has(objects[i + 1]!.id))
        [objects[i], objects[i + 1]] = [objects[i + 1]!, objects[i]!];
  } else {
    for (let i = 1; i < objects.length; i++)
      if (set.has(objects[i]!.id) && !set.has(objects[i - 1]!.id))
        [objects[i], objects[i - 1]] = [objects[i - 1]!, objects[i]!];
  }
  return { ...doc, objects };
}

/** Clears the canvas but keeps locked pieces, as a lock promises. */
export const resetCanvas = (doc: StudioDoc): StudioDoc =>
  doc.objects.every((o) => o.locked)
    ? doc
    : { ...doc, objects: doc.objects.filter((o) => o.locked) };

export const garmentIds = (doc: StudioDoc): string[] =>
  [...new Set(doc.objects.map((object) => object.itemId).filter((id) => !!id))] as string[];

/* -------------------------------------------------------------- Snapping */

/** Axis-aligned bounds of rotated objects. */
export function boundsOf(objects: StudioObject[]) {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const o of objects) {
    const angle = (o.rotation * Math.PI) / 180;
    const cos = Math.abs(Math.cos(angle));
    const sin = Math.abs(Math.sin(angle));
    const w = (o.w * cos + o.h * sin) / 2;
    const h = (o.w * sin + o.h * cos) / 2;
    left = Math.min(left, o.x - w);
    right = Math.max(right, o.x + w);
    top = Math.min(top, o.y - h);
    bottom = Math.max(bottom, o.y + h);
  }
  return { left, top, right, bottom };
}

export type Guide = { axis: "x" | "y"; at: number };
export const GRID = 30;

/** Adjusts a drag so edges and centres line up. Alignment beats the grid. */
export function snapMove(
  doc: StudioDoc,
  ids: string[],
  dx: number,
  dy: number,
  options: { grid: boolean; guides: boolean; threshold: number },
): { dx: number; dy: number; guides: Guide[] } {
  const set = unlockedIds(doc, ids);
  const moving = doc.objects.filter((o) => set.has(o.id));
  if (!moving.length) return { dx: 0, dy: 0, guides: [] };
  const start = boundsOf(moving);
  const others = doc.objects.filter((o) => !set.has(o.id)).map((o) => boundsOf([o]));
  const guides: Guide[] = [];

  const solve = (axis: "x" | "y", low: number, high: number, delta: number, size: number) => {
    if (options.guides) {
      const targets = [0, size / 2, size];
      for (const b of others)
        targets.push(
          ...(axis === "x"
            ? [b.left, (b.left + b.right) / 2, b.right]
            : [b.top, (b.top + b.bottom) / 2, b.bottom]),
        );
      let best: { shift: number; at: number } | null = null;
      for (const edge of [low, (low + high) / 2, high])
        for (const at of targets) {
          const shift = at - (edge + delta);
          if (
            Math.abs(shift) <= options.threshold &&
            (!best || Math.abs(shift) < Math.abs(best.shift))
          )
            best = { shift, at };
        }
      if (best) {
        guides.push({ axis, at: best.at });
        return delta + best.shift;
      }
    }
    if (options.grid) return Math.round((low + delta) / GRID) * GRID - low;
    return delta;
  };
  return {
    dx: solve("x", start.left, start.right, dx, doc.width),
    dy: solve("y", start.top, start.bottom, dy, doc.height),
    guides,
  };
}

export const snapAngle = (degrees: number, threshold = 4) => {
  const normal = ((((degrees + 180) % 360) + 360) % 360) - 180;
  const nearest = Math.round(normal / 45) * 45;
  return Math.abs(normal - nearest) <= threshold ? nearest : normal;
};
