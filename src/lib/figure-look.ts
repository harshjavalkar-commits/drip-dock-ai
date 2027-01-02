/** The character's options. Kept apart from figure.ts so that Home doesn't load the 3D library. */
export const SKIN_TONES = ["#f6d7c3", "#e8b894", "#cf9468", "#a96f45", "#7b4a2d", "#4e2f20"];
export const HAIR_COLORS = ["#1d1916", "#4a2f20", "#8b5a33", "#cfa566", "#9c9a97", "#a8452c"];
export const HAIR_STYLES = {
  short: "Short",
  long: "Long",
  bun: "Bun",
  curls: "Curls",
  none: "None",
} as const;
/** The build of the character. Every garment fits both. */
export const BODIES = { male: "Male", female: "Female" } as const;
export type FigureLook = {
  body: keyof typeof BODIES;
  skin: string;
  hair: keyof typeof HAIR_STYLES;
  hairColor: string;
  pixel: boolean;
  /** False lets any clothes go on any character. Otherwise a dress goes on the woman. */
  match?: boolean;
};
export const DEFAULT_LOOK: FigureLook = {
  body: "male",
  skin: SKIN_TONES[2]!,
  hair: "short",
  hairColor: HAIR_COLORS[0]!,
  pixel: false,
};
