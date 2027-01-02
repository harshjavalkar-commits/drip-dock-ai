import type { FaceLandmarker, ImageSegmenter } from "@mediapipe/tasks-vision";
import { context, makeCanvas } from "@/lib/canvas";
import { getModel, runtime } from "@/lib/garment-models";
import { readLikeness, type Likeness, type Selfie } from "@/lib/likeness";

/**
 * Reads a selfie on this device. Two small Google MediaPipe models (Apache 2.0, 4.5 MB together)
 * are downloaded once. The picture is neither sent nor saved: only the measures are returned.
 */
const HOST = "https://storage.googleapis.com/mediapipe-models";
const FACE = `${HOST}/face_landmarker/face_landmarker/float16/1/face_landmarker.task`;
const HAIR = `${HOST}/image_segmenter/hair_segmenter/float32/1/hair_segmenter.tflite`;
/** Longest edge of the picture that is measured. */
const EDGE = 720;

type Models = { face: FaceLandmarker; hair: ImageSegmenter };

async function load(): Promise<Models> {
  const [vision, faceModel, hairModel, files] = await Promise.all([
    import("@mediapipe/tasks-vision"),
    getModel(FACE),
    getModel(HAIR),
    runtime(),
  ]);
  const face = await vision.FaceLandmarker.createFromOptions(files(), {
    baseOptions: { modelAssetBuffer: faceModel, delegate: "CPU" },
    runningMode: "IMAGE",
    numFaces: 2,
  });
  const hair = await vision.ImageSegmenter.createFromOptions(files(), {
    baseOptions: { modelAssetBuffer: hairModel, delegate: "CPU" },
    runningMode: "IMAGE",
    outputCategoryMask: false,
    outputConfidenceMasks: true,
  });
  return { face, hair };
}

export const readFace = async (file: Blob): Promise<Likeness> => readLikeness(await measure(file));

/** Finds the face and the hair in a picture. */
export async function measure(file: Blob): Promise<Selfie> {
  const image = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => {
    throw new Error("This picture can't be opened. Try another one.");
  });
  const models = await load().catch((error: unknown) => {
    image.close();
    console.error(error);
    throw new Error("The face reader could not be downloaded. Check your connection.");
  });
  try {
    const whole = makeCanvas(1, 1);
    const draw = (x: number, y: number, w: number, h: number) => {
      const scale = Math.min(1, EDGE / Math.max(w, h));
      whole.width = Math.round(w * scale);
      whole.height = Math.round(h * scale);
      context(whole).drawImage(image, x, y, w, h, 0, 0, whole.width, whole.height);
      return models.face.detect(whole).faceLandmarks;
    };
    let faces = draw(0, 0, image.width, image.height);
    if (!faces.length)
      throw new Error("No face found. Use a bright picture of your face from the front.");
    if (faces.length > 1)
      throw new Error("There is more than one face. Use a picture of you alone.");
    // A full-length picture is read again from closer.
    const xs = faces[0]!.map((p) => p.x);
    const ys = faces[0]!.map((p) => p.y);
    const size = (Math.max(...ys) - Math.min(...ys)) * image.height;
    if (size < image.height * 0.3) {
      const left = Math.max(0, Math.min(...xs) * image.width - size * 1.1);
      const top = Math.max(0, Math.min(...ys) * image.height - size * 1.1);
      const w = Math.min(image.width - left, size * 3);
      const h = Math.min(image.height - top, size * 3.2);
      const closer = draw(left, top, w, h);
      if (closer.length === 1) faces = closer;
      else faces = draw(0, 0, image.width, image.height);
    }
    const segments = models.hair.segment(whole);
    const masks = segments.confidenceMasks!;
    const hair = masks[masks.length - 1]!.getAsFloat32Array().slice();
    segments.close();
    return {
      width: whole.width,
      height: whole.height,
      rgba: context(whole).getImageData(0, 0, whole.width, whole.height).data,
      marks: faces[0]!,
      hair,
    };
  } finally {
    image.close();
    // About 100 MB of memory, for something done once.
    models.face.close();
    models.hair.close();
  }
}
