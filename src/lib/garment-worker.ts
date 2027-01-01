/** Runs the clothes finder off the page's own thread, so the screen never freezes. */
import { liftPicture, scanPhoto } from "@/lib/garment-scan";
import { loadModels } from "@/lib/garment-models";

/** With `own`, the file is a clean picture of that cutout, to be cut off its backdrop. */
export type Ask = { id: number; file?: Blob; own?: Blob };

// The page's types are loaded here, not a worker's.
const scope = self as unknown as {
  onmessage: (event: MessageEvent<Ask>) => void;
  postMessage: (message: unknown) => void;
};
scope.onmessage = ({ data: { id, file, own } }) => {
  const work: Promise<unknown> = !file
    ? loadModels().then(() => null)
    : own
      ? liftPicture(file, own)
      : scanPhoto(file);
  work.then(
    (found) => scope.postMessage({ id, found }),
    (error: unknown) =>
      scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) }),
  );
};
scope.postMessage({ ready: true });
