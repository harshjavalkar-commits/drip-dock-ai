import { useEffect } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { createOutbox, Refused, type Entry, type PlanRow, type Send } from "@/lib/outbox";
import { filesToRemove, PHOTO_FIELDS, unusedPhotos, type Stored } from "@/lib/piece-photos";
import { supabase } from "@/lib/supabase";
import type { CalendarPlan, ClothingItem } from "@/lib/wardrobe";

/** Bad values, broken links and missing rights stay wrong. Anything else may work next time. */
function check(error: { code?: string; message: string } | null) {
  if (!error) return;
  throw /^(22|23|42)/.test(error.code ?? "")
    ? new Refused(error.message)
    : new Error(error.message);
}

/** Records a wear for each piece once per day, and can pick up where a lost connection left it. */
async function sendWear(
  entry: Extract<Entry, { kind: "wear" }>,
  remember: (entry: Entry) => void,
): Promise<number> {
  const loggedOf = async (ids: string[]) => {
    const { data, error } = await supabase
      .from("wear_logs")
      .select("item_id")
      .eq("worn_on", entry.date)
      .in("item_id", ids);
    check(error);
    return new Set((data ?? []).map((row) => row.item_id));
  };
  const itemsOf = async (ids: string[]) => {
    const { data, error } = await supabase
      .from("clothing_items")
      .select("id,wear_count,last_worn_at")
      .in("id", ids);
    check(error);
    return data ?? [];
  };

  let targets = entry.targets;
  if (!targets) {
    const logged = await loggedOf(entry.itemIds);
    const fresh = [...new Set(entry.itemIds)].filter((id) => !logged.has(id));
    if (!fresh.length) return 0;
    targets = Object.fromEntries(
      (await itemsOf(fresh)).map((row) => [row.id, (row.wear_count ?? 0) + 1]),
    );
    remember({ ...entry, targets });
  }
  // Pieces deleted since are left out.
  const rows = Object.keys(targets).length ? await itemsOf(Object.keys(targets)) : [];
  if (!rows.length) return 0;
  const logged = await loggedOf(rows.map((row) => row.id));
  const unlogged = rows.filter((row) => !logged.has(row.id));
  if (unlogged.length) {
    const { error } = await supabase
      .from("wear_logs")
      .insert(
        unlogged.map((row) => ({ user_id: entry.userId, item_id: row.id, worn_on: entry.date })),
      );
    check(error);
  }
  for (const row of rows) {
    const { error } = await supabase
      .from("clothing_items")
      .update({
        wear_count: Math.max(row.wear_count ?? 0, targets[row.id]!),
        last_worn_at:
          row.last_worn_at && row.last_worn_at > entry.date ? row.last_worn_at : entry.date,
      })
      .eq("id", row.id);
    check(error);
  }
  return rows.length;
}

/** The database answers with 1000 rows at most. A piece missed here would lose its photos. */
async function everyPiecesPhotos(): Promise<Partial<ClothingItem>[]> {
  const pieces: Partial<ClothingItem>[] = [];
  for (let from = 0; ; from += 500) {
    const { data, error } = await supabase
      .from("clothing_items")
      .select(PHOTO_FIELDS.join(","))
      .order("id")
      .range(from, from + 499);
    check(error);
    if (!data) throw new Error("No answer");
    pieces.push(...(data as unknown as Partial<ClothingItem>[]));
    if (data.length < 500) return pieces;
  }
}

async function removePhotos(entry: Extract<Entry, { kind: "photos" }>): Promise<number> {
  const others = await everyPiecesPhotos();
  const bucket = supabase.storage.from("wardrobe");
  const files = await filesToRemove(entry.paths, others, async (folder) => {
    const { data, error: listError } = await bucket.list(folder);
    if (listError) throw new Error(listError.message);
    return data.map((file) => file.name);
  });
  if (!files.length) return 0;
  const { error: removeError } = await bucket.remove(files);
  if (removeError) throw new Error(removeError.message);
  return files.length;
}

/** Reads the account's folders and the wardrobe as they are now, and names what no piece uses. */
export async function findUnusedPhotos(userId: string): Promise<string[]> {
  const bucket = supabase.storage.from("wardrobe");
  const all = async (folder: string) => {
    const found = [];
    for (let offset = 0; ; offset += 100) {
      const { data, error } = await bucket.list(folder, { limit: 100, offset });
      if (error) throw new Error(error.message);
      found.push(...data);
      if (data.length < 100) return found;
    }
  };
  const stored: Stored[] = [];
  // Folders come back without an id.
  const folders = (await all(userId)).filter((entry) => !entry.id).map((entry) => entry.name);
  for (let at = 0; at < folders.length; at += 8)
    await Promise.all(
      folders.slice(at, at + 8).map(async (name) => {
        const folder = `${userId}/${name}`;
        for (const file of await all(folder))
          if (file.id) stored.push({ folder, name: file.name, createdAt: file.created_at ?? "" });
      }),
    );
  // Read last, so a piece added in the meantime counts.
  return unusedPhotos(stored, await everyPiecesPhotos());
}
export async function removeUnusedPhotos(userId: string): Promise<number> {
  const files = await findUnusedPhotos(userId);
  if (!files.length) return 0;
  const { error } = await supabase.storage.from("wardrobe").remove(files);
  if (error) throw new Error(error.message);
  return files.length;
}

const send: Send = async (entry, remember) => {
  // Without a session the database would answer "not allowed", which isn't a real refusal.
  const { data } = await supabase.auth.getSession();
  if (data.session?.user.id !== entry.userId) throw new Error("Not signed in");
  if (entry.kind === "wear") return sendWear(entry, remember);
  if (entry.kind === "photos") return removePhotos(entry);
  const { error } = await supabase.from("calendar_plans").insert(entry.row);
  // The same plan is there already: an earlier try arrived, but its answer didn't.
  if (error?.code === "23505") return 0;
  check(error);
  return 1;
};

const outbox =
  typeof window === "undefined"
    ? null
    : createOutbox(window.localStorage, send, {
        onRefused: (entry) => {
          if (entry.kind !== "photos")
            toast.error(
              entry.kind === "plan"
                ? `The plan for ${entry.row.plan_date} couldn't be saved`
                : `The wear of ${entry.date} couldn't be saved`,
              { description: "Its clothes or look may have been deleted." },
            );
        },
        ...(navigator.locks
          ? {
              alone: <T>(work: () => Promise<T>) =>
                navigator.locks.request("dripdock:outbox", work) as Promise<T>,
            }
          : {}),
      });
const patience = () => (navigator.onLine ? 4000 : 400);

export const WAITING = "Saved on this device. It syncs when you're back online.";

/** Logs each piece as worn on the day. "waiting" means it's safe here and will be sent later. */
export async function logWears(
  queryClient: QueryClient,
  userId: string,
  itemIds: string[],
  date: string,
) {
  if (!itemIds.length) return 0;
  const result = await outbox!.add({ kind: "wear", userId, itemIds, date }, patience());
  if (result === "waiting")
    queryClient.setQueryData<ClothingItem[]>(["items"], (items) =>
      items?.map((item) =>
        itemIds.includes(item.id) && item.last_worn_at?.slice(0, 10) !== date
          ? {
              ...item,
              wear_count: item.wear_count + 1,
              last_worn_at:
                item.last_worn_at && item.last_worn_at > date ? item.last_worn_at : date,
            }
          : item,
      ),
    );
  else void queryClient.invalidateQueries({ queryKey: ["items"] });
  return result;
}

export async function savePlan(queryClient: QueryClient, plan: Omit<PlanRow, "id">) {
  const row = { ...plan, id: crypto.randomUUID() };
  const result = await outbox!.add({ kind: "plan", userId: plan.user_id, row }, patience());
  if (result === "waiting")
    queryClient.setQueryData<CalendarPlan[]>(["plans"], (plans = []) => [
      ...plans,
      { ...row, created_at: new Date().toISOString() } as CalendarPlan,
    ]);
  else void queryClient.invalidateQueries({ queryKey: ["plans"] });
  return result;
}

/** Takes back a plan that only exists on this device. False when the server has it. */
export function dropWaitingPlan(queryClient: QueryClient, id: string) {
  if (!outbox!.cancelPlan(id)) return false;
  queryClient.setQueryData<CalendarPlan[]>(["plans"], (plans) => plans?.filter((p) => p.id !== id));
  return true;
}

/** Removes a deleted piece's own photos, now or once there's a connection. */
export const removePiecePhotos = (userId: string, paths: string[]) =>
  paths.length
    ? outbox!.add({ kind: "photos", userId, paths }, patience())
    : Promise.resolve(0 as const);

let flushing = false;

/** Sends what waited: when the app opens, when it's looked at again, and when the network returns. */
export function useSync(userId: string | undefined) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!userId || !outbox) return;
    const flush = async () => {
      const waiting = outbox.waiting(userId);
      if (!waiting.length || flushing) return;
      flushing = true; // Two at once would both report the same success.
      await outbox.flush(userId).finally(() => (flushing = false));
      const left = new Set(outbox.waiting(userId).map((entry) => entry.id));
      const gone = waiting.filter((entry) => !left.has(entry.id) && entry.kind !== "photos");
      if (!gone.length) return;
      void queryClient.invalidateQueries({ queryKey: ["items"] });
      void queryClient.invalidateQueries({ queryKey: ["plans"] });
      if (!left.size) toast.success("What you saved offline is synced");
    };
    const look = () => void (document.visibilityState === "visible" && flush());
    void flush();
    const timer = setInterval(flush, 60_000);
    window.addEventListener("online", flush);
    document.addEventListener("visibilitychange", look);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", flush);
      document.removeEventListener("visibilitychange", look);
    };
  }, [userId, queryClient]);
}
