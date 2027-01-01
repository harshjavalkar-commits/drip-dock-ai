import { decode, encode } from "@/lib/canvas";
import { cutFromBackdrop } from "@/lib/garment-cut";
import { supabase } from "@/lib/supabase";

export const PROCESSING_STAGES = [
  "uploading",
  "orienting",
  "extracting",
  "refining",
  "complete",
] as const;
export type ProcessingStage = (typeof PROCESSING_STAGES)[number];

export type ProcessingStatus = "idle" | "processing" | "ready" | "failed" | "skipped";

export const STAGE_LABELS: Record<ProcessingStage, string> = {
  uploading: "Saving original",
  orienting: "Correcting orientation",
  extracting: "Lifting garment off the background",
  refining: "Setting the studio backdrop",
  complete: "Atelier finish ready",
};

export type AtelierImages = {
  image_url: string | null;
  original_image_url: string | null;
  extracted_image_url: string | null;
  refined_image_url: string | null;
  image_processing_status: ProcessingStatus;
  image_processing_stage: ProcessingStage | null;
  image_processed_at: string | null;
  refinement_status: RefinementStatus;
};

export function emptyAtelier(): AtelierImages {
  return {
    image_url: null,
    original_image_url: null,
    extracted_image_url: null,
    refined_image_url: null,
    image_processing_status: "idle",
    image_processing_stage: null,
    image_processed_at: null,
    refinement_status: "not_started",
  };
}

/* ------------------------------------------------------------------ */
/* Canvas helpers                                                      */
/* ------------------------------------------------------------------ */

export const decodeUpright = (file: Blob) => decode(file) as Promise<HTMLCanvasElement>;
export const toBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  encode(canvas, type, quality);

/** Lifts a garment off a plain backdrop and crops to it. Null when the backdrop isn't plain. */
export const extractGarment = (source: HTMLCanvasElement) =>
  cutFromBackdrop(source)?.canvas as HTMLCanvasElement | undefined;

/**
 * Refinement pass — places the cut-out on a catalogue backdrop with a
 * soft contact shadow and gentle contrast lift. Placeholder for the AI
 * relight/regenerate pass.
 */
function refineGarment(cutout: HTMLCanvasElement, intensity = 1): HTMLCanvasElement {
  const SIZE_W = 1000;
  const SIZE_H = 1333;
  const out = document.createElement("canvas");
  out.width = SIZE_W;
  out.height = SIZE_H;
  const ctx = out.getContext("2d")!;

  // Ivory studio wall with a spotlight pool.
  ctx.fillStyle = "#f6f1e8";
  ctx.fillRect(0, 0, SIZE_W, SIZE_H);
  const glow = ctx.createRadialGradient(
    SIZE_W / 2,
    SIZE_H * 0.36,
    40,
    SIZE_W / 2,
    SIZE_H * 0.46,
    SIZE_H * 0.72,
  );
  glow.addColorStop(0, "rgba(255,253,247,0.95)");
  glow.addColorStop(1, "rgba(232,222,206,0.35)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, SIZE_W, SIZE_H);

  const margin = 0.86 - 0.03 * (intensity - 1);
  const scale = Math.min((SIZE_W * margin) / cutout.width, (SIZE_H * margin) / cutout.height);
  const dw = cutout.width * scale;
  const dh = cutout.height * scale;
  const dx = (SIZE_W - dw) / 2;
  const dy = (SIZE_H - dh) / 2;

  // Contact shadow.
  ctx.save();
  ctx.filter = "blur(26px)";
  ctx.globalAlpha = 0.22;
  ctx.fillStyle = "#4a3a2c";
  ctx.beginPath();
  ctx.ellipse(SIZE_W / 2, dy + dh * 0.99, dw * 0.34, dh * 0.035, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.filter = `contrast(${1 + 0.05 * intensity}) saturate(${1 + 0.06 * intensity}) brightness(${1 + 0.02 * intensity})`;
  ctx.drawImage(cutout, dx, dy, dw, dh);
  ctx.restore();

  return out;
}

/* ------------------------------------------------------------------ */
/* Storage                                                             */
/* ------------------------------------------------------------------ */

export function assetFolder(userId: string, assetId: string) {
  return `${userId}/${assetId}`;
}

async function upload(path: string, blob: Blob, contentType: string) {
  const { error } = await supabase.storage.from("wardrobe").upload(path, blob, {
    contentType,
    cacheControl: "3600",
    upsert: true,
  });
  if (error) throw new Error(error.message);
  return path;
}

export type PipelineUpdate = { stage: ProcessingStage; images: AtelierImages };

/**
 * Full on-device pipeline: original -> upright -> extracted -> refined.
 * Reports each stage so the UI can narrate progress.
 */
export async function runAtelierPipeline(
  file: File,
  userId: string,
  onStage: (update: PipelineUpdate) => void,
): Promise<AtelierImages> {
  const assetId = crypto.randomUUID();
  const folder = assetFolder(userId, assetId);
  const images: AtelierImages = {
    ...emptyAtelier(),
    image_processing_status: "processing",
    refinement_status: "refining",
  };

  const emit = (stage: ProcessingStage) => {
    images.image_processing_stage = stage;
    onStage({ stage, images: { ...images } });
  };

  emit("uploading");
  const upright = await decodeUpright(file);

  emit("orienting");
  const originalBlob = await toBlob(upright, "image/jpeg", 0.92);
  images.original_image_url = await upload(`${folder}/original.jpg`, originalBlob, "image/jpeg");
  images.image_url = images.original_image_url;
  emit("orienting");

  emit("extracting");
  const cutout = extractGarment(upright) ?? upright;
  const cutBlob = await toBlob(cutout, "image/png");
  images.extracted_image_url = await upload(`${folder}/extracted.png`, cutBlob, "image/png");
  emit("extracting");

  emit("refining");
  const refined = refineGarment(cutout);
  const refinedBlob = await toBlob(refined, "image/jpeg", 0.93);
  images.refined_image_url = await upload(`${folder}/refined.jpg`, refinedBlob, "image/jpeg");
  images.image_url = images.refined_image_url;

  images.image_processing_status = "ready";
  images.refinement_status = "refined";
  images.image_processed_at = new Date().toISOString();
  emit("complete");
  return images;
}

/** Re-runs only the refinement pass on the existing cut-out, harder each time. */
export async function refineAgain(images: AtelierImages, pass: number): Promise<AtelierImages> {
  const source = images.extracted_image_url ?? images.original_image_url;
  if (!source) throw new Error("Nothing to refine yet");
  const { data, error } = await supabase.storage.from("wardrobe").download(source);
  if (error || !data) throw new Error(error?.message ?? "Could not load the cut-out");

  const canvas = await decodeUpright(data);
  const cutout = source.endsWith(".png") ? canvas : (extractGarment(canvas) ?? canvas);
  const refined = refineGarment(cutout, Math.min(pass, 4));
  const blob = await toBlob(refined, "image/jpeg", 0.93);
  const path = source.replace(/\/[^/]+$/, `/refined-${pass}.jpg`);
  await upload(path, blob, "image/jpeg");

  return {
    ...images,
    refined_image_url: path,
    image_url: path,
    image_processing_status: "ready",
    image_processing_stage: "complete",
    image_processed_at: new Date().toISOString(),
    refinement_status: "refined",
  };
}

/* ------------------------------------------------------------------ */
/* Refinement workflow (manual today, AI-ready)                        */
/* ------------------------------------------------------------------ */

export const REFINEMENT_STATUSES = ["not_started", "refining", "refined", "approved"] as const;
export type RefinementStatus = (typeof REFINEMENT_STATUSES)[number];

export const REFINEMENT_LABELS: Record<RefinementStatus, string> = {
  not_started: "Not started",
  refining: "Refining",
  refined: "Refined",
  approved: "Approved",
};

/** The image the wardrobe should show: refined first, then whatever exists. */
export function primaryImagePath(images: {
  image_url?: string | null;
  refined_image_url?: string | null;
  original_image_url?: string | null;
}): string | null {
  return images.image_url ?? images.original_image_url ?? images.refined_image_url ?? null;
}
