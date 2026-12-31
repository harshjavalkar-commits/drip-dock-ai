import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";

// Clothes finder, end to end in the browser. Supabase and the finder's answers are simulated:
// this checks cutting, review and saving, not how well Gemini recognises clothes.
const base = process.env.DRIPDOCK_TEST_URL || "http://127.0.0.1:5173";
const executablePath = process.env.DRIPDOCK_CHROMIUM_PATH;
const browser = await chromium.launch(executablePath ? { executablePath, args: ["--no-sandbox", "--disable-dev-shm-usage"] } : {});
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const userId = "11111111-1111-4111-8111-111111111111";
const user = { id: userId, aud: "authenticated", role: "authenticated", email: "preview@example.test", created_at: new Date().toISOString(), app_metadata: {}, user_metadata: {} };
const b64 = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
const token = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: userId, exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })}.test`;
await context.addInitScript(({ user, token }) => {
  localStorage.setItem("sb-sdkkoovlyrcwtuagftnj-auth-token", JSON.stringify({ access_token: token, refresh_token: "r", expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, token_type: "bearer", user }));
  sessionStorage.setItem("dripdock:doors", "1");
}, { user, token });

const box = (l, t, r, b) => ({ box: [t, l, b, r], outlines: [[[l, t], [r, t], [r, b], [l, b]]] });
const shirt = { name: "Blue shirt", category: "Shirts", color: "Blue", pattern: "Solid", partial: false, ...box(250, 200, 750, 500) };
// A diamond, so the corners of its crop must come out transparent.
shirt.outlines = [[[500, 200], [750, 350], [500, 500], [250, 350]]];
const jeans = { name: "Red jeans", category: "Jeans", color: "Red", pattern: "Solid", partial: true, ...box(300, 520, 700, 900) };
const shoes = { name: "White sneakers", category: "Sneakers", color: "White", pattern: null, partial: false, ...box(300, 910, 700, 990), outlines: [] };

let configured = false, finds = 0, failNextSave = false;
const originals = [], stickers = [], rows = [];
await context.route("https://**.supabase.co/**", async (route) => {
  const request = route.request(), url = new URL(request.url()), post = request.method() === "POST";
  const json = (value, status = 200) => route.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, body: JSON.stringify(value) });
  if (request.method() === "OPTIONS") return json({});
  if (url.pathname.includes("/auth/v1/user")) return json(user);
  if (url.pathname.includes("/functions/v1/find-garments")) {
    const body = request.postDataJSON();
    if (body.action === "config") return json({ configured });
    assert.match(body.image, /^\/9j\//, "a JPEG is sent");
    finds++;
    if (finds === 3) return json({ error: "Google's AI is busy. Try again shortly." }, 429);
    // The first photo has everything; later ones repeat the shirt.
    return json({ pieces: finds === 1 ? [shirt, jeans, shoes] : [shirt] });
  }
  if (post && url.pathname.includes("/storage/v1/object/sign/")) return json({ signedURL: "/x" });
  if (post && url.pathname.includes("/storage/v1/object/")) {
    if (failNextSave && url.pathname.endsWith("sticker.png")) { failNextSave = false; return json({ message: "network trouble" }, 500); }
    (url.pathname.endsWith("sticker.png") ? stickers : originals).push(url.pathname);
    return json({ Key: "k" });
  }
  if (url.pathname.includes("/rest/v1/clothing_items")) {
    if (!post) return json(rows);
    const row = { ...request.postDataJSON(), id: `new-${rows.length}`, occasions: [], seasons: [], created_at: new Date().toISOString() };
    rows.push(row);
    return json(row, 201);
  }
  return json(url.pathname.includes("profiles") ? null : []);
});

await page.goto(`${base}/upload`);
await page.getByRole("button", { name: /Choose photos/ }).waitFor();
await page.waitForTimeout(800);
assert.equal(await page.getByRole("button", { name: /Find clothes in my photos/ }).count(), 0, "hidden until it can work");
configured = true;
await page.reload();
await page.getByRole("button", { name: /Find clothes in my photos/ }).click();

const jpg = Buffer.from(await page.evaluate(() => {
  const c = document.createElement("canvas"); c.width = c.height = 1000;
  const x = c.getContext("2d");
  x.fillStyle = "#2a2"; x.fillRect(0, 0, 1000, 1000);
  x.fillStyle = "#22c"; x.fillRect(250, 200, 500, 300);
  x.fillStyle = "#c22"; x.fillRect(300, 520, 400, 380);
  x.fillStyle = "#fff"; x.fillRect(300, 910, 400, 80);
  return c.toDataURL("image/jpeg", 0.95).split(",")[1];
}), "base64");
const photo = (name) => ({ name, mimeType: "image/jpeg", buffer: jpg });
const picker = page.getByLabel("Choose outfit photos");
await picker.setInputFiles([photo("one.jpg")]);
const cards = page.getByRole("checkbox");
await cards.nth(2).waitFor();
assert.equal(await cards.count(), 3);

const corner = await page.locator('[aria-label="Add Blue shirt"] img').evaluate(async (img) => {
  await img.decode();
  const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight;
  const x = c.getContext("2d"); x.drawImage(img, 0, 0);
  return { w: c.width, h: c.height, corner: x.getImageData(3, 3, 1, 1).data[3], middle: [...x.getImageData(c.width / 2, c.height / 2, 1, 1).data] };
});
assert.deepEqual([corner.w, corner.h, corner.corner], [500, 300, 0], "cut along the outline");
assert.ok(corner.middle[2] > 190 && corner.middle[0] < 50 && corner.middle[3] === 255, "real photo pixels kept");
await page.getByText("Background not removed. Tidy the edges").waitFor();
await page.getByText("Partly hidden in this photo").waitFor();

// A repeat is offered but not ticked; a failed photo can be retried.
await picker.setInputFiles([photo("two.jpg")]);
await page.getByText("Looks like another piece found here").waitFor();
assert.equal(await page.getByRole("checkbox", { checked: true }).count(), 3);
await picker.setInputFiles([photo("three.jpg")]);
await page.getByText("Google's AI is busy. Try again shortly.").waitFor();
await page.getByRole("button", { name: "Try again" }).click();
await cards.nth(4).waitFor();

// Erase over the uncut shoes, keep the edit.
await page.getByRole("button", { name: "Tidy edges" }).nth(2).click();
const dialog = page.getByRole("dialog");
await dialog.getByRole("button", { name: "Erase" }).click();
const canvas = await dialog.locator("canvas").boundingBox();
await page.mouse.move(canvas.x + 5, canvas.y + 5);
await page.mouse.down(); await page.mouse.move(canvas.x + 30, canvas.y + 5); await page.mouse.up();
await dialog.getByRole("button", { name: "Keep this cutout" }).click();
await dialog.waitFor({ state: "hidden" });
assert.equal(await page.getByText("Background not removed. Tidy the edges").count(), 0);

assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scroll");
const out = process.env.DRIPDOCK_TEST_ARTIFACTS || "/tmp/dripdock-test-artifacts";
await mkdir(out, { recursive: true });
await page.screenshot({ path: `${out}/finder-review.png`, fullPage: true });

await page.getByLabel("Piece name").first().fill("My blue shirt");
await cards.nth(1).click(); // leave the jeans out
failNextSave = true; // the shirt fails once
await page.getByRole("button", { name: "Add 2 pieces" }).click();
await page.getByText("1 of 2 pieces were not saved.").waitFor();
assert.equal(rows.length, 1);
await page.getByRole("button", { name: "Add 1 piece" }).click();
await page.getByText("2 pieces added. Your next look is waiting.").waitFor();
assert.deepEqual(rows.map((r) => [r.name, r.category, r.color]), [["White sneakers", "Sneakers", "White"], ["My blue shirt", "Shirts", "Blue"]]);
assert.equal(rows[1].pattern, "Solid");
assert.equal(rows[0].original_image_url, rows[1].original_image_url, "one photo, one stored original");
assert.notEqual(rows[0].extracted_image_url, rows[1].extracted_image_url);
assert.deepEqual(errors, []);
console.log("PASS: clothes finder hidden when off, cutting, repeats, retry, edge tidy, partial save failure, shared original.");
await browser.close();
