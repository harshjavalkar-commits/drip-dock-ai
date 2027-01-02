import { chromium } from "playwright";
import assert from "node:assert/strict";

// Lost connections and deleted photos, with the database and the file store mocked. Run against the dev server.
const base = process.env.DRIPDOCK_TEST_URL || "http://127.0.0.1:5173";
const executablePath = process.env.DRIPDOCK_CHROMIUM_PATH;
const browser = await chromium.launch(executablePath ? { executablePath, args: ["--no-sandbox"] } : {});
const userId = "11111111-1111-4111-8111-111111111111";
const user = { id: userId, aud: "authenticated", role: "authenticated", email: "preview@example.test", created_at: new Date().toISOString(), app_metadata: {}, user_metadata: {} };
const part = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
const token = `${part({ alg: "HS256", typ: "JWT" })}.${part({ sub: userId, exp: 4102444800, role: "authenticated" })}.test`;
const uuid = (n) => `${String(n).repeat(8)}-2222-4222-8222-222222222222`;
const folder = (n) => `${userId}/${uuid(n)}`;
const piece = (n, name, category, original) => ({
  id: uuid(n), user_id: userId, name, category, color: "Blue", brand: null, pattern: null, material: null, fit: null, notes: null, purchase_price: null, purchase_date: null,
  image_url: `${folder(n)}/sticker.png`, extracted_image_url: `${folder(n)}/sticker.png`, original_image_url: original, refined_image_url: null,
  occasions: [], seasons: [], favorite: false, wear_count: 2, last_worn_at: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
});
// The tee and the jeans were cut from one photo, which sits in the tee's folder.
const db = {
  clothing_items: [piece(3, "Blue tee", "T-Shirts", `${folder(3)}/original.jpg`), piece(4, "Blue jeans", "Jeans", `${folder(3)}/original.jpg`), piece(5, "Camel coat", "Coats", null), piece(6, "White shoes", "Sneakers", null)],
  calendar_plans: [], wear_logs: [], outfits: [], profiles: [{ id: userId, display_name: "Preview", home_city: null }],
};
const files = new Set([`${folder(3)}/original.jpg`, `${folder(3)}/sticker.png`, `${folder(3)}/refined-1.jpg`, `${folder(4)}/sticker.png`, `${userId}/old-leftover.png`]);
const net = { down: false, loseAnswers: false, slow: 0, noRenewal: false };
const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

const context = await browser.newContext({ viewport: { width: 400, height: 860 } });
await context.addInitScript(({ user, token }) => {
  localStorage.setItem("sb-sdkkoovlyrcwtuagftnj-auth-token", JSON.stringify({ access_token: token, refresh_token: "t", expires_at: 4102444800, expires_in: 3600, token_type: "bearer", user }));
}, { user, token });
await context.route("https://**.supabase.co/**", async (route) => {
  if (net.down) return route.abort("internetdisconnected");
  if (net.slow) await new Promise((done) => setTimeout(done, net.slow));
  const request = route.request();
  const url = new URL(request.url());
  if (url.pathname.includes("/auth/v1/token") && net.noRenewal) return route.fulfill({ status: 503, body: "{}" });
  // As the real database does: a stranger sees nothing.
  if (url.pathname.includes("/rest/") && !request.headers()["authorization"]?.includes(token)) return route.fulfill({ contentType: "application/json", body: "[]" });
  const method = request.method();
  const json = (value, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(value) });
  if (url.pathname.includes("/auth/v1/user")) return json(user);
  if (url.pathname.includes("/auth/v1/token")) return json({ access_token: token, refresh_token: "t", expires_at: 4102444800, expires_in: 3600, token_type: "bearer", user });
  if (url.pathname.includes("/auth/v1/logout")) return route.fulfill({ status: 204 });
  const body = request.postData() ? JSON.parse(request.postData()) : null;
  if (url.pathname.endsWith("/object/list/wardrobe")) {
    const inside = [...files].filter((f) => f.startsWith(`${body.prefix}/`)).map((f) => f.slice(body.prefix.length + 1));
    const names = [...new Set(inside.map((f) => f.split("/")[0]))];
    return json(names.map((name) => ({ name, id: inside.includes(name) ? name : null, created_at: inside.includes(name) ? "2026-12-01T00:00:00Z" : null })));
  }
  if (url.pathname.endsWith("/object/wardrobe") && method === "DELETE") { body.prefixes.forEach((f) => files.delete(f)); return json([]); }
  if (url.pathname.includes("/object/sign/")) return json({ signedURL: "/object/sign/wardrobe/x.png?token=f" });
  if (url.pathname.includes("/storage/")) return route.fulfill({ contentType: "image/png", body: pixel });
  const name = url.pathname.split("/").pop();
  const all = (db[name] ??= []);
  const match = (row) => [...url.searchParams].every(([key, value]) => value.startsWith("eq.") ? String(row[key]) === value.slice(3) : value.startsWith("in.") ? value.slice(4, -1).replaceAll('"', "").split(",").includes(String(row[key])) : true);
  const rows = all.filter(match);
  if (method === "POST") {
    for (const row of [body].flat()) {
      if (row.id && all.some((old) => old.id === row.id)) return json({ code: "23505", message: "duplicate" }, 409);
      all.push({ id: crypto.randomUUID(), ...row });
    }
    if (net.loseAnswers) return route.abort("connectionreset");
    return json([], 201);
  }
  if (method === "PATCH") { rows.forEach((row) => Object.assign(row, body)); return json([]); }
  if (method === "DELETE") { db[name] = all.filter((row) => !rows.includes(row)); return json([]); }
  return json(request.headers()["accept"]?.includes("pgrst.object") ? rows[0] : rows);
});
const page = await context.newPage();
page.setDefaultTimeout(15000);
const problems = [];
page.on("pageerror", (error) => problems.push(error.message));
const tee = () => db.clothing_items.find((item) => item.name === "Blue tee");
const waiting = () => page.evaluate(() => JSON.parse(localStorage.getItem("dripdock:outbox") ?? "[]").length);
const until = async (test, what) => { for (let i = 0; i < 100; i++) { if (await test()) return; await page.waitForTimeout(100); } assert.fail(what); };

// A wear and a plan with no connection: said straight away, and both outlive closing the app.
await page.goto(`${base}/item/${uuid(3)}`);
const wear = page.getByRole("button", { name: /log|wore|wear/i }).first();
await wear.waitFor();
await page.waitForTimeout(500);
net.down = true;
const start = Date.now();
await wear.click();
await page.getByText("Saved on this device. It syncs when you're back online.").waitFor();
const took = Date.now() - start;
assert.ok(took < 7000, `silent for ${took} ms`);
assert.equal(db.wear_logs.length, 0);
assert.equal(await waiting(), 1);
await page.reload(); // Opened again, still without a connection.
await page.waitForTimeout(1500);
assert.equal(await waiting(), 1);
net.down = false;
await page.goto(`${base}/calendar`);
await page.getByText("What you saved offline is synced").waitFor();
assert.equal(db.wear_logs.length, 1);
assert.equal(tee().wear_count, 3);
assert.equal(await waiting(), 0);

net.down = true;
await page.getByRole("button", { name: "Plan this day" }).click();
await page.getByText("Saved on this device. It syncs when you're back online.").waitFor();
await page.getByRole("heading", { name: "Planned look" }).waitFor();
net.down = false;
await page.reload();
await page.getByText("What you saved offline is synced").waitFor();
assert.equal(db.calendar_plans.length, 1);
assert.equal(db.calendar_plans[0].occasion, null);

// The answer gets lost on the way back: trying again must not save or count anything twice.
db.calendar_plans = [];
await page.goto(`${base}/item/${uuid(4)}`);
await wear.waitFor();
await page.waitForTimeout(500);
net.loseAnswers = true;
await wear.click();
await page.getByText("Saved on this device. It syncs when you're back online.").waitFor();
net.loseAnswers = false;
await page.reload();
await until(async () => (await waiting()) === 0, "not synced");
const jeans = db.clothing_items.find((item) => item.name === "Blue jeans");
assert.equal(db.wear_logs.filter((log) => log.item_id === jeans.id).length, 1);
assert.equal(jeans.wear_count, 3);

// Deleting the tee keeps the photo that the jeans came from too. The old leftover is never touched.
const remove = async (n) => {
  await page.goto(`${base}/item/${uuid(n)}`);
  await page.getByRole("button", { name: "Delete this piece" }).click();
  await page.getByText("its photos and its wear history").waitFor();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByText("Removed from your wardrobe").waitFor();
  await until(async () => (await waiting()) === 0, "photos not removed");
};
await remove(3);
assert.ok(files.has(`${folder(3)}/original.jpg`) && files.has(`${folder(4)}/sticker.png`) && !files.has(`${folder(3)}/sticker.png`));
await remove(4);
assert.deepEqual([...files], [`${userId}/old-leftover.png`]);

// What earlier versions left behind is listed in Profile, and goes only after a yes.
for (const name of ["original.jpg", "sticker.png"]) files.add(`${folder(7)}/${name}`);
db.clothing_items.forEach((item) => files.add(item.image_url));
const kept = [...files].filter((f) => !f.startsWith(folder(7)));
await page.goto(`${base}/profile`);
await page.getByRole("button", { name: "Unused photos 2 files" }).click();
await page.getByRole("button", { name: "Cancel" }).click();
assert.equal(files.size, kept.length + 2);
await page.getByRole("button", { name: "Unused photos 2 files" }).click();
await page.getByRole("button", { name: "Delete", exact: true }).click();
await page.getByText("2 files deleted").waitFor();
assert.deepEqual([...files], kept);
await page.getByText("Unused photos").waitFor({ state: "detached" });

// Opening with a slow connection or none shows the wardrobe as it was, also once the sign-in has run out.
const figure = page.getByRole("img", { name: /Character wearing/ });
await page.goto(`${base}/home`);
await figure.waitFor();
await page.waitForTimeout(700);
const opens = async () => { const from = Date.now(); await page.reload(); await figure.waitFor(); return Date.now() - from; };
await opens(); // Fills the browser's own cache.
net.slow = 6000;
const slow = await opens();
assert.ok(slow < 5000, `waited ${slow} ms for a slow server`);
net.slow = 0;
await context.addInitScript(() => {
  const key = "sb-sdkkoovlyrcwtuagftnj-auth-token";
  const saved = JSON.parse(localStorage.getItem(key) ?? "null");
  if (saved && sessionStorage.getItem("expired")) localStorage.setItem(key, JSON.stringify({ ...saved, expires_at: 1000000000 }));
});
await page.evaluate(() => sessionStorage.setItem("expired", "1"));
for (const problem of ["down", "noRenewal"]) {
  net[problem] = true;
  await opens();
  await page.waitForTimeout(9000); // The questions to the server have given up by now.
  assert.ok(await figure.isVisible(), `${problem}: the character stays`);
  await page.getByRole("link", { name: "Wardrobe" }).last().click();
  await page.getByText("Camel coat").first().waitFor();
  await page.getByRole("link", { name: "Outfits" }).last().click();
  await page.getByTestId("outfit-stage").waitFor();
  assert.ok(!page.url().includes("/auth"));
  await page.getByRole("link", { name: "Home" }).last().click();
  await figure.waitFor();
  net[problem] = false;
}
await page.evaluate(() => sessionStorage.removeItem("expired"));
await page.reload();
await figure.waitFor();
// Signing out takes the copy along.
await page.goto(`${base}/profile`);
await page.getByRole("button", { name: "Sign out" }).last().click();
await page.waitForURL(/\/auth/);
assert.equal(await page.evaluate(() => localStorage.getItem("dripdock:kept")), null);
assert.deepEqual(problems, []);
console.log(`PASS: wears and plans outlive a lost connection (told after ${took} ms), nothing twice, photos go with their piece. Opens with a slow server in ${slow} ms, offline, and with an expired sign-in.`);
await browser.close();
