import { hashKey, type QueryClient, type QueryKey } from "@tanstack/react-query";

/**
 * A copy of the wardrobe's lists on this device, so that the app opens with them at once, and also
 * without a connection. The server is always asked as well, and its answer replaces the copy.
 * One account at a time, and gone on sign-out.
 */
const KEY = "dripdock:kept";
type Kept = { userId: string; lists: Record<string, { key: QueryKey; data: unknown }> };

const isKept = (key: QueryKey) =>
  key.length === 1
    ? ["items", "outfits", "plans"].includes(String(key[0]))
    : key.length === 2 && ["home-city", "profile-name"].includes(String(key[0]));

let current: Kept | null = null;
let stop = () => {};
let timer: ReturnType<typeof setTimeout> | undefined;

function write() {
  clearTimeout(timer);
  timer = undefined;
  if (!current) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Storage is full or blocked. An old copy is worse than none.
    try {
      localStorage.removeItem(KEY);
    } catch {
      // Nothing was stored.
    }
  }
}

/** Fills the lists from the copy and keeps the copy up to date. Once per account. */
export function openKept(queryClient: QueryClient, userId: string) {
  // The demo keeps its own lists.
  if (current?.userId === userId || import.meta.env["VITE_DEMO"]) return;
  stop();
  current = { userId, lists: {} };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Kept | null;
    if (saved?.userId === userId && saved.lists) current = saved;
  } catch {
    // An unreadable copy is the same as none.
  }
  for (const { key, data } of Object.values(current.lists))
    // Marked as old, so each screen asks the server for what it shows.
    if (queryClient.getQueryData(key) === undefined)
      queryClient.setQueryData(key, data, { updatedAt: 1 });
  stop = queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== "updated" || event.action.type !== "success") return;
    const key = event.query.queryKey;
    if (!current || !isKept(key)) return;
    current.lists[hashKey(key)] = { key, data: event.query.state.data };
    timer ??= setTimeout(write, 300);
  });
}

export function forgetKept() {
  stop();
  stop = () => {};
  clearTimeout(timer);
  timer = undefined;
  current = null;
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing was stored.
  }
}
