import test from "node:test";
import assert from "node:assert/strict";
import { createOutbox, Refused, type Entry, type Send } from "../../src/lib/outbox.ts";

const memory = () => {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
  };
};
const wear = { kind: "wear", userId: "me", itemIds: ["a"], date: "2027-01-01" } as const;
const entry = { ...wear, itemIds: ["a"] };

test("sent at once when the connection works, and nothing stays behind", async () => {
  const box = createOutbox(memory(), async () => 1);
  assert.equal(await box.add(entry), 1);
  assert.deepEqual(box.waiting("me"), []);
});
test("with no connection it waits on the device, also after the app was closed", async () => {
  const store = memory();
  const offline = createOutbox(store, async () => {
    throw new Error("No internet");
  });
  assert.equal(await offline.add(entry), "waiting");
  assert.equal(offline.waiting("me").length, 1);

  // A new start of the app, with only what was stored.
  const sent: Entry[] = [];
  const reopened = createOutbox(store, async (e) => sent.push(e));
  assert.equal(await reopened.flush("me"), true);
  assert.equal(sent.length, 1);
  assert.deepEqual(reopened.waiting("me"), []);
});
test("a hanging connection says so instead of showing nothing, and isn't sent twice", async () => {
  let calls = 0;
  let release = () => {};
  const box = createOutbox(memory(), async () => {
    calls++;
    await new Promise<void>((done) => (release = done));
    return 1;
  });
  assert.equal(await box.add(entry, 10), "waiting");
  const flushed = box.flush("me");
  release();
  await flushed;
  assert.equal(calls, 1);
});
test("progress made before the connection dropped is kept for the next try", async () => {
  const store = memory();
  const halfway: Send = async (e, remember) => {
    if (e.kind === "wear") remember({ ...e, targets: { a: 4 } });
    throw new Error("dropped");
  };
  await createOutbox(store, halfway).add(entry);
  const [left] = createOutbox(store, halfway).waiting("me");
  assert.deepEqual(left?.kind === "wear" && left.targets, { a: 4 });
});
test("what the server refuses is reported and dropped, and the rest still goes out", async () => {
  const store = memory();
  await createOutbox(store, async () => Promise.reject(new Error("offline"))).add(entry);
  await createOutbox(store, async () => Promise.reject(new Error("offline"))).add({
    ...entry,
    date: "2027-01-02",
  });
  const refused: Entry[] = [];
  const box = createOutbox(
    store,
    async (e) => {
      if (e.kind === "wear" && e.date === "2027-01-01") throw new Refused("no");
      return 1;
    },
    { onRefused: (e) => refused.push(e) },
  );
  assert.equal(await box.flush("me"), true);
  assert.equal(refused.length, 1);
  await assert.rejects(box.add(entry), Refused);
  assert.deepEqual(box.waiting("me"), []);
});
test("older entries go first, so wear counts build up in order", async () => {
  const store = memory();
  const offline = createOutbox(store, async () => Promise.reject(new Error("offline")));
  await offline.add(entry);
  const dates: string[] = [];
  const box = createOutbox(store, async (e) => dates.push(e.kind === "wear" ? e.date : ""));
  await box.add({ ...entry, date: "2027-01-02" });
  assert.deepEqual(dates, ["2027-01-01", "2027-01-02"]);
});
test("another account's entries stay put", async () => {
  const store = memory();
  await createOutbox(store, async () => Promise.reject(new Error("offline"))).add(entry);
  const box = createOutbox(store, async () => 1);
  await box.flush("someone else");
  assert.equal(box.waiting("me").length, 1);
});
test("a plan that hasn't been sent can be taken back", async () => {
  const box = createOutbox(memory(), async () => Promise.reject(new Error("offline")));
  const row = {
    id: "p1",
    user_id: "me",
    plan_date: "2027-01-02",
    title: "x",
    occasion: null,
    outfit_id: null,
    item_ids: [],
  };
  await box.add({ kind: "plan", userId: "me", row });
  assert.equal(box.cancelPlan("p1"), true);
  assert.equal(box.cancelPlan("p1"), false);
  assert.deepEqual(box.waiting("me"), []);
});
