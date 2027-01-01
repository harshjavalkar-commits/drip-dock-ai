/** The places on a piece that can point at a stored photo. */
export const PHOTO_FIELDS = [
  "image_url",
  "original_image_url",
  "extracted_image_url",
  "refined_image_url",
] as const;
type Photos = { [field in (typeof PHOTO_FIELDS)[number]]?: string | null };

/** Every upload of a piece has a folder of its own: account, then a random id. */
const OWN_FOLDER = /^[0-9a-f-]{36}\/[0-9a-f]{8}-[0-9a-f-]{27}$/i;
const folderOf = (path: string) => path.slice(0, path.lastIndexOf("/"));

/** What the app writes into a piece's folder. Anything else there isn't ours to remove. */
const OWN_FILE = /^(original|sticker|clean|extracted|refined(-\d+)?)\.\w+$/;
const HOUR = 3_600_000;
export type Stored = { folder: string; name: string; createdAt: string };

/**
 * Photos that no piece uses any more, from pieces deleted before their photos went with them.
 * Fresh files are left alone: their piece may still be on its way to the wardrobe.
 */
export const unusedPhotos = (stored: Stored[], pieces: Photos[], now = Date.now()): string[] => {
  const used = new Set(pieces.flatMap((item) => PHOTO_FIELDS.map((field) => item[field])));
  return stored
    .filter(
      (file) =>
        OWN_FOLDER.test(file.folder) &&
        OWN_FILE.test(file.name) &&
        now - Date.parse(file.createdAt) > HOUR,
    )
    .map((file) => `${file.folder}/${file.name}`)
    .filter((path) => !used.has(path));
};

/** The stored photos of a piece, leaving out anything that isn't a file in this account's folder. */
export function photosOf(item: Photos, userId: string): string[] {
  const paths = PHOTO_FIELDS.map((field) => item[field]).filter((path) => !!path) as string[];
  return [...new Set(paths)].filter((path) => path.startsWith(`${userId}/`));
}

/**
 * Which files go with a deleted piece. Two pieces cut from one photo share the original, so
 * anything another piece points at stays. Left-over working files go too, but only from a folder
 * that no other piece uses.
 */
export async function filesToRemove(
  paths: string[],
  others: Photos[],
  list: (folder: string) => Promise<string[]>,
): Promise<string[]> {
  const used = new Set(others.flatMap((item) => PHOTO_FIELDS.map((field) => item[field])));
  const shared = new Set([...used].filter((path) => !!path).map((path) => folderOf(path!)));
  const files = new Set(paths.filter((path) => !used.has(path)));
  for (const folder of new Set(paths.map(folderOf)))
    if (OWN_FOLDER.test(folder) && !shared.has(folder))
      for (const name of await list(folder)) files.add(`${folder}/${name}`);
  return [...files];
}
