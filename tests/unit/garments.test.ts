import test from "node:test";
import assert from "node:assert/strict";
import * as P from "../../supabase/functions/find-garments/pieces.ts";
import { handle, type Deps } from "../../supabase/functions/find-garments/handler.ts";
import { cropRect, looksAlike, runLimited } from "../../src/lib/garment-pieces.ts";
import * as W from "../../src/lib/wardrobe.ts";

const square = [
  [100, 100],
  [500, 100],
  [500, 600],
  [100, 600],
];
const shirt = {
  name: " Navy  shirt ",
  category: "Shirts",
  color: "Navy",
  pattern: "Solid",
  partial: false,
  box_2d: [100, 100, 600, 500],
  outlines: [square],
};
const read = (...pieces: unknown[]) => P.readPieces(JSON.stringify({ pieces }));

test("the server's allowed values match the app's", () => {
  assert.deepEqual(P.CATEGORIES, [...W.CATEGORIES]);
  assert.deepEqual(P.COLORS, [...W.COLORS]);
  assert.deepEqual(P.PATTERNS, [...W.PATTERNS]);
});

test("a good piece is kept and cleaned", () => {
  const [piece] = read(shirt);
  assert.equal(piece!.name, "Navy shirt");
  assert.deepEqual(piece!.outlines, [square]);
});

test("unknown categories and broken boxes are dropped, unknown colours are left blank", () => {
  assert.equal(read({ ...shirt, category: "Spaceship" }, { ...shirt, box_2d: [1, 2] }).length, 0);
  assert.equal(read({ ...shirt, color: "Octarine" })[0]!.color, null);
});

test("an outline outside its own box is dropped, so the piece falls back to a crop", () => {
  const away = square.map(([x, y]) => [x! + 480, y! + 390]);
  assert.deepEqual(read({ ...shirt, outlines: [away] })[0]!.outlines, []);
  assert.deepEqual(
    read({
      ...shirt,
      outlines: [
        [
          [100, 100],
          [101, 101],
        ],
      ],
    })[0]!.outlines,
    [],
  );
});

test("cut-off answers fail with a readable message", () => {
  assert.throws(() => P.readPieces('{"pieces":[{'), /cut short/);
});

test("crops follow the outline and stay inside the photo", () => {
  assert.deepEqual(cropRect({ box: [0, 0, 1000, 1000], outlines: [] }, 300, 200), {
    x: 0,
    y: 0,
    width: 300,
    height: 200,
  });
  assert.deepEqual(cropRect(read(shirt)[0]!, 1000, 1000), {
    x: 100,
    y: 100,
    width: 400,
    height: 500,
  });
});

test("lookalikes need the same category and a known, equal colour", () => {
  const a = { category: "Shirts", color: "Navy", pattern: "Solid" };
  assert.ok(looksAlike(a, { ...a, pattern: null }));
  assert.ok(!looksAlike(a, { ...a, pattern: "Striped" }));
  assert.ok(!looksAlike({ ...a, color: null }, { ...a, color: null }));
});

test("runLimited never exceeds its limit and visits everything once", async () => {
  let live = 0;
  let most = 0;
  const seen: number[] = [];
  await runLimited([1, 2, 3, 4, 5], 2, async (n) => {
    most = Math.max(most, ++live);
    await new Promise((r) => setTimeout(r, 2));
    seen.push(n);
    live--;
  });
  assert.equal(most, 2);
  assert.deepEqual(seen.sort(), [1, 2, 3, 4, 5]);
});

const JPEG = "/9j/AAAA";
function setup(over: Partial<Deps> = {}) {
  const calls: { url: string; init: RequestInit }[] = [];
  let reserved = 0;
  const deps: Deps = {
    key: "secret-key",
    model: "test-model",
    extraOrigins: [],
    isSignedIn: async (a) => a === "Bearer good",
    reserve: async () => (reserved++, null),
    fetch: (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return Response.json({
        candidates: [{ content: { parts: [{ text: JSON.stringify({ pieces: [shirt] }) }] } }],
      });
    }) as unknown as typeof fetch,
    ...over,
  };
  const send = async (body: unknown, headers: Record<string, string> = {}) => {
    const res = await handle(
      new Request("https://x.test/find-garments", {
        method: "POST",
        headers: {
          authorization: "Bearer good",
          origin: "https://drip-dock-ai.lovable.app",
          ...headers,
        },
        body: JSON.stringify(body),
      }),
      deps,
    );
    return { status: res.status, body: await res.json() };
  };
  return { send, calls, reserved: () => reserved };
}

test("finds pieces, sending the key only in a header", async () => {
  const s = setup();
  const res = await s.send({ action: "find", image: JPEG });
  assert.equal(res.status, 200);
  assert.equal(res.body.pieces.length, 1);
  assert.equal(s.reserved(), 1);
  assert.ok(!s.calls[0]!.url.includes("secret-key"));
  assert.ok(!JSON.stringify(res.body).includes("secret-key"));
});

test("nothing is spent without a session, a key, a valid photo or remaining allowance", async () => {
  const cases: [Partial<Deps>, unknown, Record<string, string>, number][] = [
    [{}, { action: "find", image: JPEG }, { authorization: "Bearer bad" }, 401],
    [{}, { action: "find", image: JPEG }, { origin: "https://evil.test" }, 403],
    [{ key: undefined }, { action: "find", image: JPEG }, {}, 503],
    [{}, { action: "find", image: "PHN2Zz4=" }, {}, 400],
    [{ reserve: async () => "limit" }, { action: "find", image: JPEG }, {}, 429],
  ];
  for (const [over, body, headers, status] of cases) {
    const s = setup(over);
    assert.equal((await s.send(body, headers)).status, status);
    assert.equal(s.calls.length, 0);
  }
});

test("a Gemini failure becomes a plain message", async () => {
  const s = setup({
    fetch: (async () =>
      new Response("internal detail", { status: 500 })) as unknown as typeof fetch,
  });
  const res = await s.send({ action: "find", image: JPEG });
  assert.equal(res.status, 502);
  assert.ok(!res.body.error.includes("internal detail"));
});
