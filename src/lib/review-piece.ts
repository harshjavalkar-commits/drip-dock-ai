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
  /** Cut out by the person, so nothing is known about it yet. */
  byHand?: boolean;
  alike: string | null;
  /** The redrawn shop picture of this piece, once asked for. */
  shop?: { state: "working" | "failed" } | { state: "ready"; cutout: Blob; url: string };
  /** The person wants their own photo's cutout instead. */
  plain?: boolean;
  /** Set once the person has changed the name, type or colour, so nothing overrules them. */
  named?: boolean;
  /** The AI's first answer and the other type it could be, offered side by side. */
  either?: { type: string; name: string; second: string };
  /** The AI's quick look at what it is, without a new picture. */
  look?: "working" | "done";
};

/** Nobody wears it and its outline says too little, so the person has to say what it is. */
export const asksType = (piece: ReviewPiece) => !!piece.laidOut && !!piece.unsure;

/** The picture that will be saved as the piece's own. */
export const chosen = (piece: ReviewPiece) =>
  piece.shop?.state === "ready" && !piece.plain ? piece.shop : null;
