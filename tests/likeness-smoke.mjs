// "Look like me", end to end with the real face models. Only Supabase is simulated. The people in
// tests/faces don't exist: an image model drew them. Needs the dev server on port 5173.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const base = process.env.DRIPDOCK_TEST_URL || "http://127.0.0.1:5173";
const executablePath = process.env.DRIPDOCK_CHROMIUM_PATH;
const browser = await chromium.launch(executablePath ? { executablePath, args: ["--no-sandbox"] } : {});
const id = "11111111-1111-4111-8111-111111111111";
const user = { id, aud: "authenticated", role: "authenticated", email: "preview@example.test", created_at: new Date().toISOString(), app_metadata: {}, user_metadata: {} };
const b64 = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
const token = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: id, exp: 4102444800, role: "authenticated" })}.test`;
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
await context.addInitScript(({ user, token }) => localStorage.setItem("sb-sdkkoovlyrcwtuagftnj-auth-token", JSON.stringify({ access_token: token, refresh_token: "t", expires_at: 4102444800, expires_in: 3600, token_type: "bearer", user })), { user, token });
await context.route("https://**.supabase.co/**", (route) => {
  const request = route.request();
  const one = (request.headers().accept || "").includes("pgrst.object");
  return route.fulfill({ contentType: "application/json", body: JSON.stringify(request.url().includes("/auth/v1/user") ? user : one ? null : []) });
});
const cache = process.env.DRIPDOCK_TEST_CACHE || "/tmp/dripdock-test-cache";
mkdirSync(cache, { recursive: true });
await context.route("https://storage.googleapis.com/**", (route) => {
  const file = `${cache}/${route.request().url().split("/").at(-1)}`;
  if (!existsSync(file)) execFileSync("curl", ["-sSf", "-o", file, route.request().url()]);
  return route.fulfill({ path: file, headers: { "access-control-allow-origin": "*" } });
});
const page = await context.newPage();
const errors = [];
let biggest = 0;
page.on("pageerror", (e) => errors.push(e.message));
page.on("request", (r) => { biggest = Math.max(biggest, r.postDataBuffer()?.length ?? 0); });
const face = (name) => fileURLToPath(new URL(`faces/${name}.jpg`, import.meta.url));
const look = () => page.evaluate(() => JSON.parse(localStorage.getItem("dripdock:figure") || "{}"));
const button = (name) => page.getByRole("button", { name, exact: true });
const choose = (file) => page.getByLabel("Choose a photo of yourself").setInputFiles(file);

await page.goto(`${base}/home`);
await button("Settings").first().click();
await button("Look like me").waitFor();

// A picture without a face says so and changes nothing
await choose(fileURLToPath(new URL("../public/icon-512.png", import.meta.url)));
await page.getByText("No face found").waitFor({ timeout: 40_000 });
assert.equal((await look()).face, undefined);

await button("Buzz cut").click();
await button("Skin 2").click();
const before = await look();
await choose(face("short-beard"));
await page.getByText("Not quite you?").waitFor();
let now = await look();
assert.deepEqual([now.hair, now.beard, now.glasses, now.body], ["swept", "short", "none", "male"]);
assert.ok(now.face.browThick > 0.2, "thick eyebrows");
const first = now.skin;

await choose(face("bob-glasses"));
await page.waitForFunction((skin) => JSON.parse(localStorage.getItem("dripdock:figure")).skin !== skin, first);
now = await look();
assert.deepEqual([now.hair, now.beard, now.glasses], ["bob", "none", "round"]);

// Kept after a reload as a few numbers and colours. The photo went nowhere.
assert.ok(JSON.stringify(now).length < 1000);
assert.ok(biggest < 5000, `largest upload: ${biggest} bytes`);
await page.reload();
await button("Settings").first().click();
await button("Wavy").click();
assert.equal((await look()).hair, "wavy");
await button("Standard face").click();
await button("Look like me").waitFor();
now = await look();
assert.deepEqual([now.face, now.beard, now.glasses], [null, "none", "none"]);
assert.deepEqual([now.skin, now.hair, now.hairColor], [before.skin, before.hair, before.hairColor], "the character from before the photos is back");
assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
assert.deepEqual(errors, []);
console.log("PASS: a picture without a face, two people, photo not sent or kept, options changed by hand, standard face.");
await browser.close();
