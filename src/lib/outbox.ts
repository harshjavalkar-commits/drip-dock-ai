/**
 * Wears, plans and photo clean-ups that must not get lost when the connection does. Each one is
 * written to this device first, then sent. What couldn't be sent waits here, also after the app
 * closes, and goes out on the next try.
 */
export type Entry = { id: string; userId: string } & (
  | {
      kind: "wear";
      itemIds: string[];
      date: string;
      /** Set before anything is saved: the wear count each newly worn piece ends up with. */
      targets?: Record<string, number>;
    }
  | { kind: "plan"; row: PlanRow }
  | { kind: "photos"; paths: string[] }
);
export type PlanRow = {
  id: string;
  user_id: string;
  plan_date: string;
  title: string;
  occasion: string | null;
  outfit_id: string | null;
  item_ids: string[];
};
export type NewEntry = Entry extends infer E ? (E extends Entry ? Omit<E, "id"> : never) : never;

export type Store = Pick<Storage, "getItem" | "setItem">;
/** Sends one entry. Resolves to how many things changed. Throws `Refused` when it can never work. */
export type Send = (entry: Entry, remember: (entry: Entry) => void) => Promise<number>;

/** The server answered and said no, so trying again won't help. */
export class Refused extends Error {}

const KEY = "dripdock:outbox";

type Options = {
  /** Told about an older entry that the server refused, which is then gone. */
  onRefused?: (entry: Entry) => void;
  /** Runs the work while no other tab does, so two open pages don't send the same wear. */
  alone?: <T>(work: () => Promise<T>) => Promise<T>;
};

export function createOutbox(store: Store, send: Send, options: Options = {}) {
  const { onRefused = () => {}, alone = (work) => work() } = options;
  const read = (): Entry[] => {
    try {
      return JSON.parse(store.getItem(KEY) ?? "[]") as Entry[];
    } catch {
      return [];
    }
  };
  const write = (entries: Entry[]) => store.setItem(KEY, JSON.stringify(entries));
  const drop = (id: string) => write(read().filter((entry) => entry.id !== id));
  const remember = (entry: Entry) =>
    write(read().map((saved) => (saved.id === entry.id ? entry : saved)));

  // One at a time and in order: two tries at once could count a wear twice.
  let line: Promise<unknown> = Promise.resolve();
  const inLine = <T>(work: () => Promise<T>): Promise<T> => {
    const next = line.then(
      () => alone(work),
      () => alone(work),
    );
    line = next.catch(() => {});
    return next;
  };

  const deliver = async (id: string) => {
    const entry = read().find((saved) => saved.id === id);
    if (!entry) return 0;
    try {
      const changed = await send(entry, remember);
      drop(id);
      return changed;
    } catch (error) {
      if (error instanceof Refused) drop(id);
      throw error;
    }
  };
  /** Oldest first. Stops at the first one that finds no connection. */
  const deliverAll = async (entries: Entry[]) => {
    let sent = 0;
    for (const entry of entries)
      try {
        await deliver(entry.id);
        sent++;
      } catch (error) {
        if (!(error instanceof Refused)) throw error;
        onRefused(entry);
      }
    return sent;
  };
  const waiting = (userId: string) => read().filter((entry) => entry.userId === userId);

  return {
    /** Everything still waiting for this account. */
    waiting,
    /**
     * Saves on the device, then sends, after anything older. Resolves to what changed, or to
     * "waiting" when it's safe here but not sent within `patience`. Rejects when it was refused.
     */
    async add(entry: NewEntry, patience = 6000): Promise<number | "waiting"> {
      const saved = { ...entry, id: crypto.randomUUID() } as Entry;
      write([...read(), saved]);
      const sent = inLine(async () => {
        const all = waiting(saved.userId);
        await deliverAll(
          all.slice(
            0,
            Math.max(
              0,
              all.findIndex((e) => e.id === saved.id),
            ),
          ),
        );
        return deliver(saved.id);
      }).catch((error: unknown) => {
        if (error instanceof Refused) throw error;
        return "waiting" as const;
      });
      void sent.catch(() => {});
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<"waiting">((done) => {
        timer = setTimeout(() => done("waiting"), patience);
      });
      try {
        return await Promise.race([sent, late]);
      } finally {
        clearTimeout(timer);
      }
    },
    /** Tries everything again. Resolves to true when nothing is left waiting. */
    flush: (userId: string) =>
      inLine(async () => {
        await deliverAll(waiting(userId)).catch(() => {});
        return waiting(userId).length === 0;
      }),
    /** Takes back a plan that hasn't been sent. False when it isn't here any more. */
    cancelPlan(planId: string) {
      const entry = read().find((saved) => saved.kind === "plan" && saved.row.id === planId);
      if (entry) drop(entry.id);
      return !!entry;
    },
  };
}
