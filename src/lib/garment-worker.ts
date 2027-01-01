/** Runs the clothes finder off the page's own thread, so the screen never freezes. */
import { liftPicture, scanPhoto } from "@/lib/garment-scan";
import { loadModels } from "@/lib/garment-models";

/** `lift` cuts one garment off a plain backdrop, without looking for a person. */
export type Ask = { id: number; file?: Blob; lift?: boolean };

// The page's types are loaded here, not a worker's.
const scope = self as unknown as {
  onmessage: (event: MessageEvent<Ask>) => void;
  postMessage: (message: unknown) => void;
};
scope.onmessage = ({ data: { id, file, lift } }) => {
  const work: Promise<unknown> = !file
    ? loadModels().then(() => null)
    : lift
      ? liftPicture(file)
      : scanPhoto(file);
  work.then(
    (found) => scope.postMessage({ id, found }),
    (error: unknown) =>
      scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) }),
  );
};
scope.postMessage({ ready: true });
