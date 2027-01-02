/** The character's options. Kept apart from figure.ts so that Home doesn't load the 3D library. */
export const SKIN_TONES = ["#f6d7c3", "#e8b894", "#cf9468", "#a96f45", "#7b4a2d", "#4e2f20"];
export const HAIR_COLORS = ["#1d1916", "#4a2f20", "#8b5a33", "#cfa566", "#9c9a97", "#a8452c"];
export const HAIR_STYLES = {
  short: "Fringe",
  swept: "Swept",
  buzz: "Buzz cut",
  curls: "Curls",
  afro: "Afro",
  wavy: "Wavy",
  bob: "Bob",
  parted: "Long, parted",
  long: "Long",
  bun: "Bun",
  none: "None",
} as const;
export const BEARDS = {
  none: "None",
  stubble: "Stubble",
  moustache: "Moustache",
  goatee: "Goatee",
  short: "Short",
  full: "Full",
} as const;
export const GLASSES = { none: "None", square: "Square", round: "Round" } as const;
/** The build of the character. Every garment fits both. */
export const BODIES = { male: "Male", female: "Female" } as const;
/**
 * How a face differs from the standard one, read from a selfie (see likeness.ts). Each number runs
 * from -1 to 1, and 0 is the standard face. This is all that is kept: the photo itself is not.
 */
export const FACE_PARTS = [
  "wide",
  "jaw",
  "chin",
  "eyeSize",
  "eyeOpen",
  "eyeGap",
  "eyeTilt",
  "browThick",
  "browLift",
  "browTilt",
  "noseWide",
  "noseLong",
  "lipWide",
  "lipFull",
] as const;
export type FaceShape = Record<(typeof FACE_PARTS)[number], number> & {
  /** The skin and hair as read, so that they can be chosen again. */
  skin: string;
  hair: string;
  eyes: string;
  brows: string;
  lips: string;
};
export type FigureLook = {
  body: keyof typeof BODIES;
  skin: string;
  hair: keyof typeof HAIR_STYLES;
  hairColor: string;
  pixel: boolean;
  /** False lets any clothes go on any character. Otherwise a dress goes on the woman. */
  match?: boolean;
  /** Only there once the character was made to look like someone. */
  face?: FaceShape | null;
  beard?: keyof typeof BEARDS;
  /** The hair's colour when it isn't given. */
  beardColor?: string;
  glasses?: keyof typeof GLASSES;
  /** What the photo replaced, for going back to it. */
  before?: Partial<Pick<FigureLook, (typeof PHOTO_SETS)[number]>>;
};
/** What a photo decides besides the face. */
const PHOTO_SETS = ["skin", "hair", "hairColor", "beard", "beardColor", "glasses"] as const;
/** The character as it was before the first photo, and the standard one where that isn't known. */
export function beforeLikeness(look: FigureLook): FigureLook {
  const { beardColor: _photo, before, ...rest } = withoutLikeness(look);
  const { skin, hair, hairColor } = DEFAULT_LOOK;
  return { ...rest, skin, hair, hairColor, ...before };
}
/** To be kept when a photo is read. Another photo doesn't change what came before the first. */
export const rememberLook = (look: FigureLook): FigureLook["before"] =>
  look.face
    ? look.before
    : Object.fromEntries(PHOTO_SETS.filter((k) => look[k]).map((k) => [k, look[k]]));
export const DEFAULT_LOOK: FigureLook = {
  body: "male",
  skin: SKIN_TONES[2]!,
  hair: "short",
  hairColor: HAIR_COLORS[0]!,
  pixel: false,
};
/** The standard face. Beard and glasses can be chosen without a likeness, so they are fields of their own. */
export const withoutLikeness = (look: FigureLook): FigureLook => ({
  ...look,
  face: null,
  beard: "none",
  glasses: "none",
});
