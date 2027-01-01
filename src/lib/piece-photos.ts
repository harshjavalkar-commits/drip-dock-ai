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
