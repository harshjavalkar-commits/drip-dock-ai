import { z } from "zod";
import { slotOf, type Slot } from "./styling.ts";

/**
 * A look: the pieces of an outfit, which are locked, and where they lay on the canvas that Studio
 * once had. Positions are kept up to date, so looks made in Studio stay whole.
 * Pure functions only: no React, no Supabase.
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
  /** The character chosen for this outfit. Left out, it follows the clothes. */
  model: z.enum(["male", "female"]).optional(),
});
export type StudioObject = z.infer<typeof objectSchema>;
export type StudioDoc = z.infer<typeof docSchema>;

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

/** What a look needs to know about a garment. */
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
  const object: StudioObject = {
    id: uid(),
    kind: "garment",
    itemId: item.id,
    x: zone.x + nudge,
    y: zone.y + nudge,
    ...size,
    rotation: 0,
    locked: false,
  };
  return { doc: { ...doc, objects: [...objects, object] }, id: object.id };
}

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

/* --------------------------------------------------------------- Editing */

const unlockedIds = (doc: StudioDoc, ids: Iterable<string>) => {
  const set = new Set(ids);
  return new Set(doc.objects.filter((o) => set.has(o.id) && !o.locked).map((o) => o.id));
};

export function removeObjects(doc: StudioDoc, ids: Iterable<string>): StudioDoc {
  const gone = unlockedIds(doc, ids);
  return gone.size ? { ...doc, objects: doc.objects.filter((o) => !gone.has(o.id)) } : doc;
}

/** The ids of the pieces in a look, each once. */
export const garmentIds = (doc: StudioDoc): string[] =>
  [...new Set(doc.objects.map((object) => object.itemId).filter((id) => !!id))] as string[];

/** Toggles the lock of one piece of the outfit. */
export const toggleLock = (doc: StudioDoc, itemId: string): StudioDoc => ({
  ...doc,
  objects: doc.objects.map((o) => (o.itemId === itemId ? { ...o, locked: !o.locked } : o)),
});

/** Takes a piece off. A locked one stays. */
export const takeOff = (doc: StudioDoc, itemId: string): StudioDoc =>
  removeObjects(
    doc,
    doc.objects.filter((o) => o.itemId === itemId).map((o) => o.id),
  );

/** Two pieces that one body can't wear together. */
function clash(a: GarmentInfo, b: GarmentInfo) {
  const [one, two] = [slotOf(a.category), slotOf(b.category)];
  if (one === "accessory" && two === "accessory") return a.category === b.category;
  const whole = (x: Slot, y: Slot) => x === "full" && (y === "top" || y === "bottom");
  return one === two || whole(one, two) || whole(two, one);
}

/**
 * Puts a piece on and takes off what it replaces: a dress for the top and bottom, one pair of shoes
 * for another. With a locked piece in the way nothing changes, and `held` names it.
 */
export function wear(
  doc: StudioDoc,
  itemId: string,
  lookup: Lookup,
): { doc: StudioDoc; held?: string } {
  const item = lookup(itemId);
  if (!item || garmentIds(doc).includes(itemId)) return { doc };
  const inTheWay = doc.objects.filter((o) => {
    const other = o.itemId && lookup(o.itemId);
    return other && clash(item, other);
  });
  const held = inTheWay.find((o) => o.locked);
  if (held) return { doc, held: held.itemId! };
  const gone = new Set(inTheWay.map((o) => o.itemId));
  const rest = garmentIds(doc).filter((id) => !gone.has(id));
  return { doc: applyOutfit(doc, [...rest, itemId], lookup) };
}

/** What the character can have on at once. A look from Studio may hold two tops: the last counts. */
export function wearable<T extends GarmentInfo>(pieces: T[]): T[] {
  return pieces.filter((piece, i) => !pieces.slice(i + 1).some((later) => clash(piece, later)));
}
