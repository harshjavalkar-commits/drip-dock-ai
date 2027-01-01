import type { Fabric, Garment } from "./figure-fabric";

/**
 * Keeps the finished drawing of each garment on this device, so that the character appears without
 * downloading and reading every photo again. Only a copy: anything missing is made again.
 * Emptied on sign-out. Raise the number whenever garments are read or drawn differently.
 */
const PREFIX = "dripdock-fabrics-";
const STORE = `${PREFIX}7`;
const MOST = 80;

const open = () =>
  typeof caches === "undefined" ? Promise.reject(new Error("No storage")) : caches.open(STORE);
/** Everything the drawing is made from. The path changes with the picture. */
const address = (path: string, item: Garment) =>
  `https://fabric.invalid/?${new URLSearchParams([
    ["path", path],
    ["category", item.category],
    ["name", item.name ?? ""],
    ["color", item.color ?? ""],
  ])}`;

export async function savedFabric(path: string, item: Garment): Promise<Fabric | null> {
  try {
    const hit = await (await open()).match(address(path, item));
    if (!hit) return null;
    const { color, cut } = JSON.parse(hit.headers.get("x-fabric")!) as Fabric;
    const blob = await hit.blob();
    if (!blob.size) return { color, cut, cloth: null };
    const image = await createImageBitmap(blob);
    const cloth = document.createElement("canvas");
    cloth.width = image.width;
    cloth.height = image.height;
    cloth.getContext("2d")!.drawImage(image, 0, 0);
    image.close();
    return { color, cut, cloth };
  } catch {
    return null; // Private windows and full phones have no storage.
  }
}

export async function saveFabric(path: string, item: Garment, { color, cut, cloth }: Fabric) {
  try {
    const store = await open();
    const picture = cloth && (await new Promise<Blob | null>((done) => cloth.toBlob(done)));
    if (cloth && !picture) return;
    const headers = { "x-fabric": JSON.stringify({ color, cut }) };
    await store.put(address(path, item), new Response(picture, { headers }));
    const all = await store.keys();
    await Promise.all(all.slice(0, Math.max(0, all.length - MOST)).map((key) => store.delete(key)));
    // Drawings from an older version of the app
    for (const name of await caches.keys())
      if (name.startsWith(PREFIX) && name !== STORE) await caches.delete(name);
  } catch {
    // The drawing is simply made again next time.
  }
}

export async function forgetFabrics() {
  try {
    await caches.delete(STORE);
  } catch {
    // Nothing was stored.
  }
}
