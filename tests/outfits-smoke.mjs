import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";

// Every Supabase request is mocked: no live data is touched. Run against the dev server.
const base = process.env.DRIPDOCK_TEST_URL || "http://127.0.0.1:5173";
const output = process.env.DRIPDOCK_TEST_ARTIFACTS || "/tmp/dripdock-test-artifacts";
await mkdir(output, { recursive: true });
const executablePath = process.env.DRIPDOCK_CHROMIUM_PATH;
const browser = await chromium.launch(executablePath ? { executablePath, args: ["--no-sandbox"] } : {});

const userId = "11111111-1111-4111-8111-111111111111";
const user = { id: userId, aud: "authenticated", role: "authenticated", email: "preview@example.test", created_at: new Date().toISOString(), app_metadata: {}, user_metadata: {} };
const part = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
const token = `${part({ alg: "HS256", typ: "JWT" })}.${part({ sub: userId, exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })}.test`;
const pieces = [
  ["Oxford shirt", "Shirts", "White", "#f5f3ee"], ["Navy tee", "T-Shirts", "Navy", "#28344f"],
  ["Black trousers", "Trousers", "Black", "#23211f"], ["Blue jeans", "Jeans", "Blue", "#5a7ba6"],
  ["White sneakers", "Sneakers", "White", "#eeeae2"], ["Brown boots", "Boots", "Brown", "#6d4a33"],
  ["Grey coat", "Coats", "Grey", "#8b8a87"], ["Silver watch", "Watches", "Silver", "#b9bcc0"],
  ["Red dress", "Dresses", "Red", "#b3202a"],
];
const now = new Date().toISOString();
const items = pieces.map(([name, category, color], i) => ({
  id: `piece-${i}`, user_id: userId, name, category, color, image_url: `${userId}/${i}/sticker.png`, extracted_image_url: `${userId}/${i}/sticker.png`,
  occasions: [], seasons: [], favorite: false, wear_count: 0, last_worn_at: null, created_at: now,
}));
const db = { outfits: [], plans: [], wears: [] };
let columnsMissing = false;
let images = [];

async function open(options) {
  const context = await browser.newContext(options);
  await context.addInitScript(({ user, token }) => {
    localStorage.setItem("sb-sdkkoovlyrcwtuagftnj-auth-token", JSON.stringify({ access_token: token, refresh_token: "t", expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, token_type: "bearer", user }));
    sessionStorage.setItem("dripdock:doors", "1");
  }, { user, token });
  await context.route("https://**.supabase.co/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const json = (value, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(value) });
    const single = (request.headers()["accept"] || "").includes("pgrst.object");
    const body = request.postData() && !url.pathname.includes("/storage/") ? JSON.parse(request.postData()) : null;
    const id = url.searchParams.get("id")?.replace("eq.", "");
    if (url.pathname.includes("/auth/v1/user")) return json(user);
    if (url.pathname.includes("/object/sign/") && method === "POST") return json({ signedURL: `/object/sign/wardrobe/${url.pathname.split("/").slice(-2)[0]}/x.png?token=f` });
    if (url.pathname.includes("/storage/v1/object/")) return route.fulfill({ contentType: "image/png", body: images[Number(url.pathname.split("/").slice(-2)[0])] });
    const table = url.pathname.split("/").pop();
    if (table === "outfits") {
      if (body && "canvas" in body && columnsMissing) return json({ code: "PGRST204", message: "Could not find the 'canvas' column" }, 400);
      if (method === "POST") { const row = { created_at: now, tags: [], favorite: false, ...body, id: `look-${db.outfits.length}` }; db.outfits.push(row); return json(single ? row : [row], 201); }
      if (method === "PATCH") { const rows = db.outfits.filter((o) => o.id === id); rows.forEach((o) => Object.assign(o, body)); return json(rows); }
      if (method === "DELETE") { db.outfits = db.outfits.filter((o) => o.id !== id); return json([]); }
      return json(db.outfits);
    }
    if (table === "clothing_items") {
      if (method === "PATCH") { items.filter((i) => i.id === id).forEach((i) => Object.assign(i, body)); return json([]); }
      const found = id ? items.filter((i) => id.includes(i.id)) : items;
      return json(single ? found[0] : found);
    }
    if (table === "calendar_plans") { if (method === "POST") { db.plans.push({ id: `plan-${db.plans.length}`, ...body }); return json([], 201); } return json(db.plans); }
    if (table === "wear_logs") { if (method === "POST") { db.wears.push(...body); return json([], 201); } return json(db.wears.filter((w) => `eq.${w.worn_on}` === url.searchParams.get("worn_on"))); }
    if (table === "profiles") return json(single ? { display_name: "Preview" } : [{ display_name: "Preview" }]);
    return json(single ? null : []);
  });
  const page = await context.newPage();
  page.errors = [];
  page.on("pageerror", (error) => page.errors.push(error.message));
  return page;
}

const page = await open({ viewport: { width: 1440, height: 900 }, timezoneId: "Asia/Kolkata" });
await page.goto(base);
// Synthetic garment silhouettes. Test data only, never shipped.
images = (await page.evaluate((colors) => colors.map(([category, color]) => {
  const tall = ["Trousers", "Jeans", "Coats"].includes(category), wide = ["Sneakers", "Boots"].includes(category);
  const c = document.createElement("canvas"); c.width = wide ? 360 : 280; c.height = wide ? 200 : tall ? 440 : 320;
  const x = c.getContext("2d"), w = c.width, h = c.height; x.fillStyle = color; x.strokeStyle = "rgba(0,0,0,.25)"; x.lineWidth = 3; x.beginPath();
  const shape = tall && category !== "Coats" ? [[.15,.02],[.85,.02],[.98,.98],[.6,.98],[.5,.3],[.4,.98],[.02,.98]] : wide ? [[.05,.2],[.4,.2],[.55,.5],[.95,.6],[.97,.9],[.04,.9]] : category === "Watches" ? [[.35,.02],[.65,.02],[.75,.4],[.75,.6],[.65,.98],[.35,.98],[.25,.6],[.25,.4]] : [[.3,.03],[.7,.03],[.98,.28],[.84,.44],[.76,.36],[.76,.98],[.24,.98],[.24,.36],[.16,.44],[.02,.28]];
  shape.forEach(([a, b], i) => x[i ? "lineTo" : "moveTo"](a * w, b * h)); x.closePath(); x.fill(); x.stroke();
  return c.toDataURL().split(",")[1];
}), pieces.map((p) => [p[1], p[3]]))).map((b) => Buffer.from(b, "base64"));

const draft = () => page.evaluate((id) => JSON.parse(localStorage.getItem(`dripdock:studio-draft:${id}`)), userId);
const settle = () => page.waitForTimeout(420);
const objects = async () => { await settle(); return (await draft()).objects; };
const button = (name) => page.getByRole("button", { name, exact: true });
const tab = (name) => page.getByRole("tab", { name });
const ids = async () => (await objects()).map((o) => o.itemId).sort();
const figure = (p = page) => p.getByRole("img", { name: /^Character wearing/ });
const body = async (p = page) => ((await p.getByRole("button", { name: "Woman", exact: true }).getAttribute("aria-pressed")) === "true" ? "woman" : "man");

// Home
await page.goto(`${base}/home`);
await page.getByText("Hello, Preview.").waitFor();
await page.getByText("More ideas").waitFor();
await page.waitForTimeout(500);
await page.screenshot({ path: `${output}/desktop-home.png`, fullPage: true });

// Old Studio links open the same pieces in Outfits
await page.goto(`${base}/studio?items=piece-0,piece-2`);
await page.waitForURL("**/outfits");
assert.deepEqual(await ids(), ["piece-0", "piece-2"]);

// Tapping puts on and takes off. One piece per place, and a dress replaces top and bottom.
await button("New look").click();
await button("Put on Oxford shirt").click();
await button("Put on Black trousers").click();
await button("Put on Navy tee").click();
assert.deepEqual(await ids(), ["piece-1", "piece-2"]);
assert.equal(await body(), "man");
await button("Put on Red dress").click();
assert.deepEqual(await ids(), ["piece-8"]);
assert.equal(await body(), "woman", "a dress goes on the woman");
await figure().and(page.getByLabel("Character wearing Red dress")).waitFor();
await page.waitForTimeout(1500);
await page.screenshot({ path: `${output}/desktop-outfits-dress.png` });
// The model can be chosen, and the choice belongs to the outfit
await button("Man").click();
assert.equal((await settle(), await draft()).model, "male");
await button("Woman").click();
assert.equal((await settle(), await draft()).model, undefined);
await page.keyboard.press("Control+z"); await page.keyboard.press("Control+z"); await page.keyboard.press("Control+z");
assert.deepEqual(await ids(), ["piece-1", "piece-2"], "undo brings the clothes back");
assert.equal(await body(), "man");
await button("Take off Navy tee").click();
assert.deepEqual(await ids(), ["piece-2"]);

// A lock holds against tapping, taking off and shuffling
await button("Put on White sneakers").click();
await tab(/^Wearing/).click();
await button("Lock Black trousers").click();
const locked = (await objects()).find((o) => o.itemId === "piece-2");
assert.equal(locked.locked, true);
await button("Take off Black trousers").click();
await page.getByText("Black trousers is locked. Unlock it to take it off.").waitFor();
await tab("Wardrobe").click();
await button("Put on Blue jeans").click();
await page.getByText("Black trousers is locked. Unlock it to change it.").waitFor();
await tab("Shuffle").click();
for (let i = 0; i < 4; i++) {
  await page.getByRole("button", { name: /^Shuffle around 1 locked/ }).click();
  const all = await objects();
  assert.deepEqual(all.find((o) => o.itemId === "piece-2"), locked, "locked piece untouched");
  assert.ok(!all.some((o) => ["piece-3", "piece-8"].includes(o.itemId)), "nothing else on the legs");
}
// An occasion belongs to the shuffle it was chosen for, so undo takes it off the look again
const occasion = async () => { await page.waitForTimeout(450); return page.evaluate((u) => JSON.parse(localStorage.getItem(`dripdock:studio-draft:${u}`)).occasion, userId); };
await page.getByLabel("Occasion").selectOption("Formal");
assert.equal(await occasion(), null);
await page.getByRole("button", { name: /^Shuffle around 1 locked/ }).click();
assert.equal(await occasion(), "Formal");
await button("Undo").click();
assert.equal(await occasion(), null);
await page.getByLabel("Occasion").selectOption("");
await page.getByRole("list", { name: "Alternatives" }).waitFor();
await page.waitForTimeout(900);
await page.screenshot({ path: `${output}/desktop-outfits.png` });

// Saving: a missing database update is explained and nothing is lost
await page.getByLabel("Look name").first().fill("Monday look");
columnsMissing = true;
await button("Save").click();
await page.getByText(/database update .* hasn't been run/).waitFor();
assert.equal(db.outfits.length, 0);
columnsMissing = false;
await button("Save").click();
await button("Saved").waitFor();
assert.equal(db.outfits.length, 1);
await tab(/^Wearing/).click();
await button("Unlock Black trousers").click();
await button("Save").click(); await button("Saved").waitFor();
assert.equal(db.outfits.length, 1, "second save updates the same look");
// Undo past the save, save again: still the same row
await page.keyboard.press("Control+z"); await button("Save").click(); await button("Saved").waitFor();
assert.equal(db.outfits.length, 1);

// Draft and saved look both survive a reload
const before = await objects();
await page.reload(); await figure().waitFor();
assert.deepEqual(await objects(), before);
await button("New look").click();
assert.equal((await objects()).length, 0);
await button("Saved looks").click();
await page.getByRole("button", { name: "Duplicate: Monday look" }).click();
await page.getByRole("button", { name: "Open Monday look copy" }).waitFor();
await page.getByRole("button", { name: "Edit details: Monday look copy" }).click();
await page.getByRole("dialog").getByLabel("Look name").fill("Tuesday look");
await page.getByLabel("Tags, separated by commas").fill("office, autumn");
await page.getByRole("dialog").getByRole("button", { name: "Save", exact: true }).click();
await page.getByRole("button", { name: "Open Tuesday look" }).waitFor();
assert.deepEqual(db.outfits[1].tags, ["office", "autumn"]);
await page.getByRole("button", { name: "Delete: Tuesday look" }).click();
await page.getByRole("button", { name: "Delete", exact: true }).click();
await page.getByRole("button", { name: "Open Tuesday look" }).waitFor({ state: "detached" });
await page.getByRole("button", { name: "Open Monday look" }).click();
assert.deepEqual(await objects(), before, "reopened look is identical");

// The character as an image
await page.waitForTimeout(1200);
await button("Share").click();
const shot = page.getByAltText("Your character wearing this outfit");
await shot.waitFor();
// Waits for the next picture after a change.
const redrawn = async (change) => { const was = await shot.getAttribute("src"); await change(); await page.waitForFunction((was) => { const i = document.querySelector('img[alt="Your character wearing this outfit"]'); return i && i.src !== was && i.complete; }, was); };
const sizeOf = () => shot.evaluate((i) => [i.naturalWidth, i.naturalHeight]);
assert.deepEqual(await sizeOf(), [1080, 1350]);
// How much of the picture differs from its plain backdrop: the character is really in it.
const filled = () => shot.evaluate((i) => { const c = document.createElement("canvas"); c.width = 108; c.height = 135; const x = c.getContext("2d"); x.drawImage(i, 0, 0, 108, 135); const d = x.getImageData(0, 0, 108, 135).data; let n = 0; for (let p = 0; p < d.length; p += 4) if (Math.abs(d[p] - d[0]) + Math.abs(d[p + 1] - d[1]) + Math.abs(d[p + 2] - d[2]) > 40) n++; return n / (108 * 135); });
await page.screenshot({ path: `${output}/desktop-share.png` });
await redrawn(() => button("Paper background").click());
const part1 = await filled();
assert.ok(part1 > 0.1 && part1 < 0.6, `character fills ${part1}`);
await redrawn(() => page.getByLabel(/Show the name/).check());
await redrawn(() => button("Story").click());
assert.deepEqual(await sizeOf(), [1080, 1920]);
const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Save" }).click()]);
assert.equal(download.suggestedFilename(), "dripdock-monday-look.png");
await download.saveAs(`${output}/shared-story.png`);
await page.keyboard.press("Escape");

// Planner uses the local calendar day (UTC+5:30 used to shift plans by one day)
await page.goto(`${base}/calendar`);
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
await button("Plan this day").waitFor();
await page.locator("main").getByRole("button", { name: String(Number(today.slice(8))), exact: true }).click();
await page.getByRole("radio", { name: "Monday look" }).click();
await button("Plan this day").click();
await button("I wore this").click();
await page.getByText(/Logged \d+ pieces as worn/).waitFor();
assert.equal(db.plans[0].plan_date, today);
const logged = db.wears.length;
assert.ok(logged > 1 && db.wears.every((w) => w.worn_on === today));
await button("I wore this").click();
await page.getByText("Already logged for this day").waitFor();
assert.equal(db.wears.length, logged, "wears are not counted twice");

// Stylist without AI
await page.goto(`${base}/stylist`);
await button("Quick match, no AI").click();
await page.getByRole("link", { name: "See it on your character" }).first().click();
await page.waitForURL("**/outfits");
assert.ok((await objects()).length >= 2);
assert.deepEqual(page.errors, []);

// One piece opens as the start of an outfit: locked, with the rest to shuffle
await page.goto(`${base}/item/piece-3`);
await page.getByRole("link", { name: "Style it" }).click();
await page.getByRole("button", { name: /^Shuffle around 1 locked/ }).click();
assert.ok((await ids()).includes("piece-3"));

// A dress goes on the woman until any clothes may go on any character
await page.goto(`${base}/home`);
await button("Settings").click();
await page.getByLabel(/^Any clothes on any character/).check();
await page.goto(`${base}/outfits?items=piece-4,piece-8`);
await figure().waitFor();
assert.equal(await body(), "man");
assert.deepEqual(page.errors, []);

// Phone
const phone = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
await phone.goto(`${base}/outfits`);
await phone.getByRole("button", { name: "Put on Oxford shirt" }).tap();
await phone.getByRole("button", { name: "Put on Black trousers" }).tap();
await phone.getByRole("button", { name: "Put on White sneakers" }).tap();
await figure(phone).waitFor();
await phone.waitForTimeout(1500);
assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight + 1), "outfits fits the phone screen");
await phone.screenshot({ path: `${output}/mobile-outfits.png` });
await phone.getByRole("tab", { name: /^Wearing/ }).tap(); await phone.waitForTimeout(400);
await phone.screenshot({ path: `${output}/mobile-wearing.png` });
await phone.getByRole("button", { name: "Share", exact: true }).tap();
await phone.getByAltText("Your character wearing this outfit").waitFor(); await phone.waitForTimeout(700);
await phone.screenshot({ path: `${output}/mobile-share.png` });
await phone.goto(`${base}/home`); await phone.getByText("More ideas").waitFor(); await phone.waitForTimeout(500);
assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "home fits");
await phone.screenshot({ path: `${output}/mobile-home.png` });
assert.deepEqual(phone.errors, []);
console.log("PASS: put on/take off, model by clothes, locks, undo, shuffle, save/reload/duplicate/delete, share image, planner dates, wear logging, stylist hand-off, phone.");
await browser.close();
