import type { ImageSegmenter, NormalizedLandmark, PoseLandmarker } from "@mediapipe/tasks-vision";
import wasmLoader from "@mediapipe/tasks-vision/vision_wasm_module_internal.js?url";
import wasmBinary from "@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url";
import { context, makeCanvas, type Canvas } from "@/lib/canvas";
import type { Scene } from "@/lib/garment-vision";

/**
 * Google's MediaPipe models (Apache 2.0). They are downloaded once from Google's model host and
 * run in this browser. Photos are never uploaded for this.
 */
const HOST = "https://storage.googleapis.com/mediapipe-models";
const SEGMENTER = `${HOST}/image_segmenter/selfie_multiclass_256x256/float32/1/selfie_multiclass_256x256.tflite`;
const POSE = `${HOST}/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task`;

/** Keeps a model in the browser's own cache, so it is downloaded once per device. */
export async function getModel(url: string): Promise<Uint8Array> {
  const cache = await globalThis.caches?.open("dripdock-models-1").catch(() => undefined);
  const saved = await cache?.match(url).catch(() => undefined);
  if (saved) return new Uint8Array(await saved.arrayBuffer());
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Model download failed: ${response.status}`);
  await cache?.put(url, response.clone()).catch(() => undefined);
  return new Uint8Array(await response.arrayBuffer());
}

/** Longest edge of the scaled crop that the piece finder works on. */
const WORK_EDGE = 640;

const absolute = (path: string) => new URL(path, self.location.href).href;

/**
 * The library runs its loader as a classic script, which a module worker can't do. So the loader
 * is imported here, and handed over again for each model because the library clears it.
 */
export async function runtime() {
  const loader = (await import(/* @vite-ignore */ absolute(wasmLoader))) as { default: unknown };
  return () => {
    (globalThis as { ModuleFactory?: unknown }).ModuleFactory = loader.default;
    return { wasmLoaderPath: "", wasmBinaryPath: absolute(wasmBinary) };
  };
}

type Models = { segmenter: ImageSegmenter; pose: PoseLandmarker };
let loading: Promise<Models> | undefined;

export function loadModels(): Promise<Models> {
  loading ??= (async () => {
    const [vision, segmenterModel, poseModel] = await Promise.all([
      import("@mediapipe/tasks-vision"),
      getModel(SEGMENTER),
      getModel(POSE),
    ]);
    const files = await runtime();
    const segmenter = await vision.ImageSegmenter.createFromOptions(files(), {
      baseOptions: { modelAssetBuffer: segmenterModel, delegate: "CPU" },
      runningMode: "IMAGE",
      outputCategoryMask: false,
      outputConfidenceMasks: true,
    });
    const pose = await vision.PoseLandmarker.createFromOptions(files(), {
      baseOptions: { modelAssetBuffer: poseModel, delegate: "CPU" },
      runningMode: "IMAGE",
      numPoses: 3,
      minPoseDetectionConfidence: 0.3,
    });
    return { segmenter, pose };
  })().catch((error: unknown) => {
    loading = undefined;
    console.error(error);
    throw new Error("The clothes finder could not be downloaded. Check your connection.");
  });
  return loading;
}

const height = (pose: NormalizedLandmark[]) => {
  const ys = pose.filter((p) => (p.visibility ?? 0) > 0.3).map((p) => p.y);
  return ys.length ? Math.max(...ys) - Math.min(...ys) : 0;
};

function draw(source: Canvas, r: Scene["crop"], w: number, h: number) {
  const canvas = makeCanvas(w, h);
  context(canvas).drawImage(source, r.x, r.y, r.width, r.height, 0, 0, w, h);
  return canvas;
}

/** Resamples a mask covering `from` so that it covers the scene's crop, bilinearly. */
function resample(
  data: Float32Array,
  mw: number,
  mh: number,
  from: Scene["crop"],
  crop: Scene["crop"],
  w: number,
  h: number,
) {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const fy = ((crop.y + ((y + 0.5) / h) * crop.height - from.y) / from.height) * mh - 0.5;
    if (fy < -1 || fy > mh) continue;
    const y0 = Math.max(0, Math.min(mh - 1, Math.floor(fy)));
    const y1 = Math.min(mh - 1, y0 + 1);
    const ty = Math.max(0, Math.min(1, fy - y0));
    for (let x = 0; x < w; x++) {
      const fx = ((crop.x + ((x + 0.5) / w) * crop.width - from.x) / from.width) * mw - 0.5;
      if (fx < -1 || fx > mw) continue;
      const x0 = Math.max(0, Math.min(mw - 1, Math.floor(fx)));
      const x1 = Math.min(mw - 1, x0 + 1);
      const tx = Math.max(0, Math.min(1, fx - x0));
      const top = data[y0 * mw + x0]! * (1 - tx) + data[y0 * mw + x1]! * tx;
      const bottom = data[y1 * mw + x0]! * (1 - tx) + data[y1 * mw + x1]! * tx;
      out[y * w + x] = top * (1 - ty) + bottom * ty;
    }
  }
  return out;
}

/** Finds the most prominent person and labels clothes, skin and accessories. Null when nobody is found. */
export async function readScene(photo: Canvas): Promise<Scene | null> {
  const { segmenter, pose } = await loadModels();
  const poses = pose.detect(photo);
  try {
    const order = poses.landmarks.map((_, i) => i);
    order.sort((a, b) => height(poses.landmarks[b]!) - height(poses.landmarks[a]!));
    const best = order[0];
    if (best === undefined) return null;
    const marks = poses.landmarks[best]!;
    const seen = marks.filter(
      (p) => (p.visibility ?? 0) > 0.3 && p.x > -0.05 && p.x < 1.05 && p.y > -0.05 && p.y < 1.05,
    );
    if (seen.length < 6) return null;
    const xs = seen.map((p) => p.x * photo.width);
    const ys = seen.map((p) => p.y * photo.height);
    const tall = Math.max(...ys) - Math.min(...ys);
    const wide = Math.max(...xs) - Math.min(...xs);
    const pad = Math.max(tall * 0.12, wide * 0.2);
    const x = Math.max(0, Math.floor(Math.min(...xs) - pad));
    const y = Math.max(0, Math.floor(Math.min(...ys) - pad));
    const crop = {
      x,
      y,
      width: Math.min(photo.width, Math.ceil(Math.max(...xs) + pad)) - x,
      height: Math.min(photo.height, Math.ceil(Math.max(...ys) + pad)) - y,
    };
    if (crop.width < 40 || crop.height < 40) return null;
    const scale = Math.min(1, WORK_EDGE / Math.max(crop.width, crop.height));
    const w = Math.round(crop.width * scale);
    const h = Math.round(crop.height * scale);
    const canvas = draw(photo, crop, w, h);

    const layers = [0, 1, 2, 3].map(() => new Float32Array(w * h));
    const weight = new Float32Array(w * h);
    // The model sees 256 by 256 pixels, so a tall person is read again in two closer halves.
    const views = [crop];
    if (crop.height > crop.width * 1.3)
      for (const top of [0, 0.42])
        views.push({ ...crop, y: crop.y + crop.height * top, height: crop.height * 0.58 });
    for (const view of views) {
      const result = segmenter.segment(
        draw(photo, view, 512, Math.round((512 * view.height) / view.width)),
      );
      const masks = result.confidenceMasks!;
      const near = view === crop ? 0.5 : 1;
      const parts = [masks[4]!, masks[2]!, masks[5]!, masks[1]!].map((m) =>
        resample(m.getAsFloat32Array(), m.width, m.height, view, crop, w, h),
      );
      result.close();
      const from = Math.max(0, Math.round(((view.y - crop.y) / crop.height) * h));
      const to = Math.min(h, Math.round(((view.y + view.height - crop.y) / crop.height) * h));
      for (let row = from; row < to; row++) {
        // Fade each view out at its cut edges, where it lacks context.
        const inTop = view.y > crop.y ? (row - from) / (h * 0.08) : 1;
        const inEnd = view.y + view.height < crop.y + crop.height - 1 ? (to - row) / (h * 0.08) : 1;
        const strength = near * Math.max(0.01, Math.min(1, inTop, inEnd));
        for (let i = row * w; i < (row + 1) * w; i++) {
          weight[i]! += strength;
          parts.forEach((part, k) => (layers[k]![i]! += part[i]! * strength));
        }
      }
    }
    layers.forEach((layer) => layer.forEach((v, i) => (layer[i] = v / (weight[i]! || 1))));
    return {
      width: w,
      height: h,
      crop,
      rgba: context(canvas).getImageData(0, 0, w, h).data,
      clothes: layers[0]!,
      skin: layers[1]!,
      other: layers[2]!,
      hair: layers[3]!,
      marks: marks.map((p) => ({
        x: ((p.x * photo.width - crop.x) / crop.width) * w,
        y: ((p.y * photo.height - crop.y) / crop.height) * h,
        seen: p.visibility ?? 0,
      })),
    };
  } finally {
    poses.close();
  }
}
