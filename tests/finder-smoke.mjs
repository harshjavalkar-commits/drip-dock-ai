import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

// Clothes finder, end to end in the browser with the real models. Only Supabase is simulated.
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

// The real models and Google's own MediaPipe sample photo, fetched once and kept outside the repository.
const cache = process.env.DRIPDOCK_TEST_CACHE || "/tmp/dripdock-test-cache";
await mkdir(cache, { recursive: true });
const HOST = "https://storage.googleapis.com/";
function download(path) {
  const file = `${cache}/${path.split("/").at(-1)}`;
  if (!existsSync(file)) execFileSync("curl", ["-sSf", "-o", file, HOST + path]);
  return file;
}
const outside = [];
page.on("request", (r) => { if (!r.url().startsWith(base) && !/^(data|blob):/.test(r.url())) outside.push(`${r.method()} ${new URL(r.url()).host}${new URL(r.url()).pathname}`); });
let modelDownloads = 0;
await context.route(`${HOST}**`, (route) => {
  modelDownloads++;
  return route.fulfill({ path: download(new URL(route.request().url()).pathname.slice(1)), headers: { "access-control-allow-origin": "*" } });
});

let failNextSave = false, shopAnswer = null;
const asked = [];
const originals = [], stickers = [], rows = [];
await context.route("https://**.supabase.co/**", async (route) => {
  const request = route.request(), url = new URL(request.url()), post = request.method() === "POST";
  const json = (value, status = 200) => route.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, body: JSON.stringify(value) });
  if (request.method() === "OPTIONS") return json({});
  if (url.pathname.includes("/auth/v1/user")) return json(user);
  if (url.pathname.endsWith("/functions/v1/clean-garment")) { asked.push(request.postDataJSON()); return shopAnswer(json); }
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
// Everything up to the last part runs without clean pictures.
assert.ok(await page.getByLabel("Make clean shop pictures").isChecked());
await page.getByLabel("Make clean shop pictures").uncheck();
const jpg = readFileSync(download("mediapipe-assets/male_full_height_hands.jpg"));
const bent = readFileSync(download("mediapipe-assets/pose.jpg"));
const empty = Buffer.from(await page.evaluate(() => {
  const c = document.createElement("canvas"); c.width = c.height = 400;
  c.getContext("2d").fillRect(0, 0, 400, 400);
  return c.toDataURL("image/jpeg").split(",")[1];
}), "base64");
// The first photos go in on the upload page, later ones behind "More photos" on the review page.
const first = page.getByLabel("Choose garment photos"), picker = page.getByLabel("Choose more photos");
await first.setInputFiles([{ name: "standing.jpg", mimeType: "image/jpeg", buffer: jpg }]);
const cards = page.getByRole("checkbox");
await cards.first().waitFor({ timeout: 60000 });
await page.getByRole("button", { name: "More photos" }).and(page.locator(":enabled")).waitFor();
const found = await cards.count();
const out = process.env.DRIPDOCK_TEST_ARTIFACTS || "/tmp/dripdock-test-artifacts";
await mkdir(out, { recursive: true });
// Each card shows a picture and a name. Everything else waits behind Edit.
assert.equal(await page.getByLabel("Piece name").count(), 0);
await page.screenshot({ path: `${out}/finder-found.png`, fullPage: false });
const openAll = async () => { const closed = page.getByRole("button", { name: /^Edit / }); while (await closed.count()) await closed.first().click(); };
await openAll();
const names = await page.getByLabel("Piece name").evaluateAll((all) => all.map((i) => i.value));
assert.ok(names.includes("Black shirt") && names.some((n) => /jeans/.test(n)), `found ${names}`);
// One tap corrects the type, and the automatic name follows.
const shirtCard = page.getByRole("listitem").nth(names.indexOf("Black shirt"));
await shirtCard.getByRole("button", { name: "Hoodies" }).click();
assert.equal(await shirtCard.getByLabel("Piece name").inputValue(), "Black hoodie");
await shirtCard.getByLabel("Piece category").selectOption("Shirts");
assert.equal(await shirtCard.getByLabel("Piece name").inputValue(), "Black shirt");
const look = await cards.nth(names.indexOf("Black shirt")).locator("img").evaluate(async (img) => {
  await img.decode();
  const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight;
  const x = c.getContext("2d"); x.drawImage(img, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height).data;
  let clear = 0, solid = 0, light = 0;
  for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 10) clear++; else if (d[i + 3] > 200) { solid++; light += d[i] + d[i + 1] + d[i + 2]; } }
  return { clear: clear / (d.length / 4), solid: solid / (d.length / 4), light: light / solid / 3 };
});
assert.ok(look.clear > 0.1 && look.solid > 0.3, `cut out: ${JSON.stringify(look)}`);
assert.ok(look.light < 110, "the dark shirt was kept, not the pale wall");
assert.equal(modelDownloads, 2);

// The same clothes again are offered but not ticked. A photo with nobody in it says so.
await picker.setInputFiles([{ name: "again.jpg", mimeType: "image/jpeg", buffer: jpg }, { name: "empty.jpg", mimeType: "image/jpeg", buffer: empty }]);
await page.getByText("Nothing could be made out.").waitFor({ timeout: 60000 });
await page.getByText("Looks like another piece found here").first().waitFor();
assert.equal(await cards.count(), found * 2);
// A lunging pose makes a cutout nobody would recognise, so it is set aside and never ticked.
const before = await page.getByRole("checkbox", { checked: true }).count();
const shownBefore = await cards.count();
await picker.setInputFiles([{ name: "lunge.jpg", mimeType: "image/jpeg", buffer: bent }]);
await page.getByRole("button", { name: "More photos" }).and(page.locator(":enabled")).waitFor();
assert.equal(await page.getByRole("checkbox", { checked: true }).count(), before);
await page.getByRole("button", { name: /^Show \d+ unclear/ }).click();
await page.getByText("Hard to make out here. Try another photo").first().waitFor();
assert.ok((await cards.count()) > shownBefore);
await page.getByRole("button", { name: /^Hide \d+ unclear/ }).click();
const ticked = page.getByRole("checkbox", { checked: true });
while ((await ticked.count()) > 1) await ticked.last().click();

await openAll();
await page.getByRole("button", { name: "Tidy edges" }).first().click();
const dialog = page.getByRole("dialog");
await dialog.getByRole("button", { name: "Erase" }).click();
const canvas = await dialog.locator("canvas").boundingBox();
await page.mouse.move(canvas.x + 5, canvas.y + 5);
await page.mouse.down(); await page.mouse.move(canvas.x + 30, canvas.y + 5); await page.mouse.up();
await dialog.getByRole("button", { name: "Keep this cutout" }).click();
await dialog.waitFor({ state: "hidden" });
assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scroll");
await page.screenshot({ path: `${out}/finder-review.png` });
const beforeSaving = outside.filter((r) => r.startsWith("POST") || r.startsWith("PUT"));
assert.deepEqual(beforeSaving.filter((r) => !r.includes("/auth/")), [], "no photo leaves the browser before saving");

// Two pieces from two photos; the first save fails once and can be retried.
await page.getByLabel("Piece name").first().fill("My black shirt");
await cards.last().click();
failNextSave = true;
await page.getByRole("button", { name: "Add 2 pieces" }).click();
await page.getByText("1 of 2 pieces were not saved.").waitFor();
assert.equal(rows.length, 1);
await page.getByRole("button", { name: "Add 1 piece" }).click();
await page.getByText("2 pieces added. Your next look is waiting.").waitFor();
assert.equal(rows[1].name, "My black shirt");
assert.ok(rows.every((r) => r.category && r.color && r.extracted_image_url !== r.original_image_url));

// The models are kept, so a second visit does not download them again.
assert.equal(asked.length, 0, "nothing is sent when clean pictures are off");
await page.reload();
await page.getByRole("button", { name: /Choose photos/ }).waitFor();

// The page keeps drawing while a photo is read, because the work happens in a background worker.
await page.evaluate(() => {
  window.gap = 0; let last = performance.now();
  const tick = (now) => { window.gap = Math.max(window.gap, now - last); last = now; requestAnimationFrame(tick); };
  requestAnimationFrame((now) => { last = now; tick(now); });
});
await first.setInputFiles([{ name: "standing.jpg", mimeType: "image/jpeg", buffer: jpg }]);
await cards.first().waitFor({ timeout: 60000 });
const gap = await page.evaluate(() => window.gap);
assert.ok(gap < 400, `the page froze for ${Math.round(gap)} ms`);
assert.equal(page.workers().length, 1);
assert.equal(modelDownloads, 2, "models are downloaded once");

// One piece lying on an unevenly lit sheet is cut out too, without a person in the photo.
const flat = Buffer.from(await page.evaluate(() => {
  const c = document.createElement("canvas"); c.width = 800; c.height = 1000;
  const x = c.getContext("2d"), light = x.createLinearGradient(0, 0, 800, 1000);
  light.addColorStop(0, "#d8d2c4"); light.addColorStop(1, "#a39b8c");
  x.fillStyle = light; x.fillRect(0, 0, 800, 1000);
  x.shadowColor = "#0006"; x.shadowBlur = 20; x.shadowOffsetX = x.shadowOffsetY = 10; x.fillStyle = "#b2262e";
  x.beginPath(); [[250, 200], [550, 200], [720, 320], [640, 440], [550, 380], [550, 820], [250, 820], [250, 380], [160, 440], [80, 320]].forEach((p) => x.lineTo(...p)); x.fill();
  return c.toDataURL("image/jpeg", 0.9).split(",")[1];
}), "base64");
await picker.setInputFiles([{ name: "flat.jpg", mimeType: "image/jpeg", buffer: flat }]);
// Its outline alone doesn't say what it is, so the page asks instead of guessing.
await page.getByText("What is it? Pick a type").waitFor({ timeout: 60000 });
const flatCard = page.getByRole("listitem").filter({ hasText: "Red piece" });
await flatCard.waitFor();
await page.screenshot({ path: `${out}/finder-flat.png` });

// With clean pictures on, a ticked piece is redrawn by the server step and both pictures are offered.
const drawn = await page.evaluate(() => {
  const c = document.createElement("canvas"); c.width = c.height = 1024;
  const x = c.getContext("2d"); x.fillStyle = "#8cc0e2"; x.fillRect(0, 0, 1024, 1024);
  x.shadowColor = "#0007"; x.shadowBlur = 24; x.shadowOffsetX = x.shadowOffsetY = 14; x.fillStyle = "#b2262e";
  x.beginPath(); [[330, 180], [694, 180], [930, 330], [840, 480], [710, 400], [710, 860], [314, 860], [314, 400], [184, 480], [94, 330]].forEach((p) => x.lineTo(...p)); x.fill();
  x.shadowColor = "transparent"; x.fillStyle = "#fff"; x.fillRect(314, 820, 396, 40);
  return c.toDataURL("image/jpeg", 0.95).split(",")[1];
});
await page.reload();
assert.ok(!(await page.getByLabel("Make clean shop pictures").isChecked()), "the choice is remembered");
await page.getByLabel("Make clean shop pictures").check();
let release; const held = new Promise((done) => { release = done; });
shopAnswer = async (json) => { await held; return json({ image: drawn, name: "Red knit sweater", type: "Sweaters" }); };
await first.setInputFiles([{ name: "flat.jpg", mimeType: "image/jpeg", buffer: flat }]);
const wait = page.getByRole("button", { name: "Cleaning 1 picture" });
await wait.waitFor({ timeout: 60000 });
assert.ok(await wait.isDisabled());
release();
await page.getByText("Red knit sweater", { exact: true }).waitFor();
assert.deepEqual([asked.length, asked[0].type, asked[0].color, asked[0].mime], [1, "", "Red", "image/png"]);
const shown = () => cards.first().locator("img").getAttribute("src");
const clean = await shown();
await page.getByRole("button", { name: "My photo" }).click();
assert.notEqual(await shown(), clean);
await page.getByRole("button", { name: "Clean", exact: true }).click();
assert.equal(await shown(), clean);
assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scroll");
await page.screenshot({ path: `${out}/finder-clean.png` });
await page.getByRole("button", { name: "Add 1 piece" }).click();
await page.getByText("1 piece added.").waitFor();
const saved = rows.at(-1);
assert.equal(saved.category, "Sweaters");
assert.ok(saved.image_url.endsWith("/clean.png") && saved.refined_image_url === saved.image_url);
assert.ok(saved.extracted_image_url.endsWith("/sticker.png") && /original\./.test(saved.original_image_url), "the person's own pictures are kept");

// When the day's free pictures are used up, the piece can still be added as it is.
await page.reload();
shopAnswer = (json) => json({ error: "Today's free clean pictures are used up." }, 429);
await first.setInputFiles([{ name: "flat.jpg", mimeType: "image/jpeg", buffer: flat }]);
await page.getByText(/^Today's free clean pictures are used up\. New ones come at \d/).waitFor({ timeout: 60000 });
await page.getByRole("button", { name: "Add 1 piece" }).click();
await page.getByText("Pick a type for one piece first.").waitFor();
await page.getByRole("button", { name: "Shirts", exact: true }).click();
await page.getByText("Red shirt", { exact: true }).waitFor();
await page.screenshot({ path: `${out}/finder-used-up.png` });

// The camera goes the same way. A photo that can't be read can be cut out by hand, and is then cleaned.
await page.reload();
shopAnswer = (json) => json({ image: drawn, name: "Red knit sweater", type: "Sweaters" });
await page.getByLabel("Take garment photo").setInputFiles([{ name: "empty.jpg", mimeType: "image/jpeg", buffer: empty }]);
await page.getByRole("button", { name: "Cut it out by hand" }).click({ timeout: 60000 });
await dialog.getByRole("button", { name: "Erase" }).click();
const whole = await dialog.locator("canvas").boundingBox();
await page.mouse.move(whole.x + 5, whole.y + 5);
await page.mouse.down(); await page.mouse.move(whole.x + 60, whole.y + 5); await page.mouse.up();
await dialog.getByRole("button", { name: "Keep this cutout" }).click();
await page.getByText("Red knit sweater", { exact: true }).waitFor();
assert.equal(asked.at(-1).type, "", "the type of a piece cut out by hand isn't guessed");
assert.equal(asked.at(-1).color, "Black", "its colour is read");
assert.equal(await page.getByRole("button", { name: "Cut it out by hand" }).count(), 0);

// Nobody has to wait for a slow picture.
await page.reload();
shopAnswer = () => {};
await first.setInputFiles([{ name: "flat.jpg", mimeType: "image/jpeg", buffer: flat }]);
await page.getByRole("button", { name: "Don't wait" }).click({ timeout: 60000 });
await page.getByRole("button", { name: "T-Shirts", exact: true }).click();
await page.getByRole("button", { name: "Add 1 piece" }).click();
await page.getByText("1 piece added.").waitFor();
assert.ok(rows.at(-1).image_url.endsWith("/sticker.png"));
assert.equal(rows.at(-1).category, "T-Shirts");

// A finished cutout is only looked at for its type, which costs far less than a clean picture.
const ready = Buffer.from(await page.evaluate(() => {
  const c = document.createElement("canvas"); c.width = 500; c.height = 600;
  const x = c.getContext("2d"); x.fillStyle = "#1f2f5c"; x.beginPath();
  [[200, 60], [300, 60], [320, 250], [430, 540], [70, 540], [180, 250]].forEach((p) => x.lineTo(...p)); x.fill();
  return c.toDataURL("image/png").split(",")[1];
}), "base64");
await page.reload();
shopAnswer = (json) => json({ name: "Navy flared dress", type: "Dresses" });
const askedBefore = asked.length;
await first.setInputFiles([{ name: "ready.png", mimeType: "image/png", buffer: ready }]);
await page.getByText("Navy flared dress", { exact: true }).waitFor({ timeout: 60000 });
await page.getByText("Used as it is, because it is already cut out").waitFor();
await page.waitForTimeout(500);
assert.deepEqual(asked.slice(askedBefore).map((a) => a.look), [true]);
await page.screenshot({ path: `${out}/finder-ready.png` });
// It can still be cleaned when asked for.
shopAnswer = (json) => json({ image: drawn, name: "Navy flared dress", type: "Dresses" });
await openAll();
await page.getByRole("button", { name: "Make a clean picture" }).click();
await page.getByRole("button", { name: "My photo" }).waitFor();
assert.ok(!asked.at(-1).look);
// Where a picture leaves room for two types, both are offered, and a tap switches type and name.
await page.reload();
shopAnswer = (json) => json({ name: "Navy zip jacket", type: "Jackets", second: "Coats" });
await first.setInputFiles([{ name: "ready.png", mimeType: "image/png", buffer: ready }]);
await page.getByText("Tap the other type if this is wrong").waitFor({ timeout: 60000 });
await page.waitForTimeout(500);
await page.screenshot({ path: `${out}/finder-either.png` });
await page.getByRole("button", { name: "Coat", exact: true }).click();
await page.getByText("Navy coat", { exact: true }).waitFor();
await page.getByRole("button", { name: "Jacket", exact: true }).click();
await page.getByText("Navy zip jacket", { exact: true }).waitFor();
assert.deepEqual(errors, []);
console.log("other hosts contacted:", [...new Set(outside.map((r) => r.split(" ")[1].split("/")[0]))].join(", "));
console.log("PASS: finding and cutting with the real models, repeats, empty photo, edge tidy, partial save failure, one download, a responsive page, a piece laid flat, clean pictures with a way back, nothing uploaded before saving.");
await browser.close();
