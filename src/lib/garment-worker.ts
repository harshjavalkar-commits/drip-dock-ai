/** Runs the clothes finder off the page's own thread, so the screen never freezes. */
import { scanPhoto } from "@/lib/garment-scan";
import { loadModels } from "@/lib/garment-models";

export type Ask = { id: number; file?: File };

// The page's types are loaded here, not a worker's.
const scope = self as unknown as {
  onmessage: (event: MessageEvent<Ask>) => void;
  postMessage: (message: unknown) => void;
};
scope.onmessage = ({ data: { id, file } }) => {
  const work: Promise<unknown> = file ? scanPhoto(file) : loadModels().then(() => null);
  work.then(
    (found) => scope.postMessage({ id, found }),
    (error: unknown) =>
      scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) }),
  );
};
scope.postMessage({ ready: true });
