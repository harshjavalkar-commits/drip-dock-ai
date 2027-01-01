import type { CutPiece } from "@/lib/garment-scan";

export type { CutPiece };
export const MAX_FINDER_PHOTOS = 40;

type Reply = { ready?: true; id?: number; found?: CutPiece[] | null; error?: string };
type Ask = (file?: File) => Promise<CutPiece[] | null>;
let helper: Promise<Ask> | undefined;

/** Starts the background worker. A browser that can't run it does the work on the page instead. */
function start(): Promise<Ask> {
  return new Promise((resolve) => {
    const onPage = () =>
      resolve(async (file) => {
        if (file) return (await import("@/lib/garment-scan")).scanPhoto(file);
        await (await import("@/lib/garment-models")).loadModels();
        return null;
      });
    let worker: Worker;
    try {
      worker = new Worker(new URL("./garment-worker.ts", import.meta.url), { type: "module" });
    } catch {
      return onPage();
    }
    const open = new Map<number, [(found: CutPiece[] | null) => void, (error: Error) => void]>();
    let next = 0;
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      if (data.ready)
        return resolve(
          (file) =>
            new Promise((done, fail) => {
              open.set(++next, [done, fail]);
              worker.postMessage({ id: next, file });
            }),
        );
      const [done, fail] = open.get(data.id!) ?? [];
      open.delete(data.id!);
      if (data.error) fail?.(new Error(data.error));
      else done?.(data.found ?? null);
    };
    worker.onerror = (event) => {
      console.error("The finder's worker stopped.", event.message);
      worker.terminate();
      // Before it was ready this falls back to the page. Later, the next photo starts a new one.
      onPage();
      helper = undefined;
      open.forEach(([, fail]) => fail(new Error("This photo could not be read. Try it again.")));
      open.clear();
    };
  });
}

const ask: Ask = async (file) => (await (helper ??= start()))(file);

/** Gets the models ready ahead of the first photo. */
export const prepareFinder = async () => void (await ask());

/** The pieces in one photo. It stays on this device, and the page stays responsive meanwhile. */
export const findGarments = async (file: File) => (await ask(file)) ?? [];
