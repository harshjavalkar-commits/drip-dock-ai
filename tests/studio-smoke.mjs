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
      return json(items);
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
const on = (name) => page.locator(`[data-object][aria-label^="${name}"]`).first();
const center = async (locator) => { const b = await locator.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
const drag = async (from, to, steps = 8) => { await page.mouse.move(...from); await page.mouse.down(); await page.mouse.move(...to, { steps }); await page.mouse.up(); };
const button = (name) => page.getByRole("button", { name, exact: true });

// Home
await page.goto(`${base}/home`);
await page.getByText("Hello, Preview.").waitFor();
await page.getByText("Today's ideas").waitFor();
await page.waitForTimeout(500);
await page.screenshot({ path: `${output}/desktop-home.png`, fullPage: true });

// Tray drag places the piece where it is dropped
await page.goto(`${base}/studio`);
await button("Add Oxford shirt").waitFor();
await page.waitForTimeout(400);
const stage = await page.getByTestId("studio-stage").boundingBox();
const at = (fx, fy) => [stage.x + stage.width * fx, stage.y + stage.height * fy];
await drag(await center(button("Add Oxford shirt")), at(0.35, 0.3));
let [shirt] = await objects();
assert.ok(Math.abs(shirt.x - 378) < 8 && Math.abs(shirt.y - 405) < 8, `drop position ${shirt.x},${shirt.y}`);
assert.ok(Math.abs(shirt.w / shirt.h - 280 / 320) < 0.03, "box follows image proportions");

// Click to add, then move, resize, rotate with the pointer
await button("Add Black trousers").click();
await button("Add White sneakers").click();
assert.equal((await objects()).length, 3);
await drag(await center(on("Oxford shirt")), at(0.6, 0.35));
let after = (await objects())[0];
assert.ok(Math.abs(after.x - 648) < 14, `moved x ${after.x}`);
const corner = page.locator('[data-handle="resize"]').last();
const [cx, cy] = await center(corner);
await drag([cx, cy], [cx + 50, cy + 57]);
const resized = (await objects())[0];
assert.ok(resized.w > after.w * 1.15 && Math.abs(resized.w / resized.h - after.w / after.h) < 0.01, "resize keeps ratio");
const [rx, ry] = await center(page.locator('[data-handle="rotate"]'));
await drag([rx, ry], [rx + 60, ry + 14]);
assert.ok(Math.abs((await objects())[0].rotation) > 8, "rotated");

// One drag is one undo step
await page.keyboard.press("Control+z");
assert.deepEqual((await objects())[0], resized, "undo rotation");
await page.keyboard.press("Control+Shift+z");
assert.notEqual((await objects())[0].rotation, 0, "redo rotation");

// Lock: cannot be dragged or deleted, and survives shuffles unchanged
await on("Black trousers").focus(); await page.keyboard.press("Enter"); await page.keyboard.press("l");
const locked = (await objects()).find((o) => o.itemId === "piece-2");
assert.equal(locked.locked, true);
await drag(await center(on("Black trousers")), at(0.9, 0.2));
await page.keyboard.press("Delete");
await page.getByRole("tab", { name: "Shuffle" }).click();
for (let i = 0; i < 4; i++) {
  await page.getByRole("button", { name: /^Shuffle around 1 locked/ }).click();
  const all = await objects();
  assert.deepEqual(all.find((o) => o.itemId === "piece-2"), locked, "locked piece untouched");
  assert.ok(!all.some((o) => o.itemId === "piece-3"), "no second pair of trousers");
}
await page.getByRole("list", { name: "Alternatives" }).waitFor();
await page.screenshot({ path: `${output}/desktop-studio.png` });

// Marquee, group, duplicate, layers
await drag([stage.x + 4, stage.y + 4], [stage.x + stage.width - 4, stage.y + stage.height - 4]);
const count = (await objects()).length;
assert.equal(await page.locator('[data-object][aria-pressed="true"]').count(), count, "marquee selects all");
await button("Group").click();
assert.equal(new Set((await objects()).map((o) => o.groupId)).size, 1);
await button("Ungroup").click();
await page.keyboard.press("Escape");
const first = (await objects())[0];
await page.locator(`[data-object="${first.id}"]`).focus(); await page.keyboard.press("Enter");
await button("Bring to front").click();
assert.equal((await objects()).at(-1).id, first.id);
await page.keyboard.press("Control+d");
assert.equal((await objects()).length, count + 1);
await page.keyboard.press("Delete");
assert.equal((await objects()).length, count);

// Text, background, structured mode, size
await button("Add text").click();
await page.getByLabel("Text", { exact: true }).fill("Monday");
await page.getByRole("tab", { name: "Canvas" }).click();
await button("Olive background").click();
await button("structured").click();
await button("Square 1:1").click();
await settle();
let doc = await draft();
assert.deepEqual([doc.background, doc.mode, doc.width, doc.height], ["#dce0cf", "structured", 1080, 1080]);
assert.equal(doc.objects.at(-1).text, "Monday");
await button("freeform").click();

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
await button("Add Navy tee").or(page.getByRole("tab", { name: "Wardrobe" })).first().click();
await button("Add Navy tee").click();
await button("Save").click(); await button("Saved").waitFor();
assert.equal(db.outfits.length, 1, "second save updates the same look");
// Undo past the save, save again: still the same row
await page.keyboard.press("Control+z"); await button("Save").click(); await button("Saved").waitFor();
assert.equal(db.outfits.length, 1);

// Draft and saved look both survive a reload
const before = await objects();
await page.reload(); await on("Black trousers").waitFor();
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

// Export
await button("Export").click();
const shot = page.getByAltText("Your exported look");
await shot.waitFor();
assert.deepEqual(await shot.evaluate((i) => [i.naturalWidth, i.naturalHeight]), [2160, 2160]);
await page.getByLabel("Transparent").check();
await page.waitForTimeout(1200);
assert.equal(await shot.evaluate(async (i) => { const c = document.createElement("canvas"); c.width = c.height = 4; const x = c.getContext("2d"); x.drawImage(i, 0, 0, 4, 4, 0, 0, 4, 4); return x.getImageData(0, 0, 1, 1).data[3]; }), 0, "transparent export");
await page.screenshot({ path: `${output}/desktop-export.png` });
await page.keyboard.press("Escape");

// Planner uses the local calendar day (UTC+5:30 used to shift plans by one day)
await page.goto(`${base}/calendar`);
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
await button("Plan this day").waitFor();
await page.locator("main").getByRole("button", { name: String(Number(today.slice(8))), exact: true }).click();
await page.getByRole("combobox").last().click(); await page.getByRole("option", { name: "Monday look" }).click();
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
await page.getByRole("link", { name: "Edit in Studio" }).first().click();
await page.waitForURL("**/studio");
assert.ok((await objects()).length >= 2);
assert.deepEqual(page.errors, []);

// Phone
const phone = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
await phone.goto(`${base}/studio`);
await phone.getByRole("button", { name: "Add Oxford shirt" }).tap();
await phone.getByRole("button", { name: "Add Blue jeans" }).tap();
const cdp = await phone.context().newCDPSession(phone);
const touch = async (from, to) => {
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: from[0], y: from[1] }] });
  for (let i = 1; i <= 6; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from[0] + ((to[0] - from[0]) * i) / 6, y: from[1] + ((to[1] - from[1]) * i) / 6 }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
};
const phoneObjects = async () => { await phone.waitForTimeout(450); return phone.evaluate((id) => JSON.parse(localStorage.getItem(`dripdock:studio-draft:${id}`)).objects, userId); };
const start = await phoneObjects();
const p = await center(phone.locator('[data-object][aria-label="Oxford shirt"]'));
await touch(p, [p[0] + 60, p[1] + 20]);
assert.ok((await phoneObjects())[0].x > start[0].x + 60, "touch drag moves a garment");
const board = await phone.getByTestId("studio-stage").boundingBox();
await touch(await center(phone.getByRole("button", { name: "Add Black trousers" })), [board.x + board.width * 0.6, board.y + board.height * 0.7]);
assert.equal((await phoneObjects()).length, 3, "touch drag from tray");
assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight + 1), "studio fits the phone screen");
await phone.screenshot({ path: `${output}/mobile-studio.png` });
await phone.goto(`${base}/home`); await phone.getByText("Today's ideas").waitFor(); await phone.waitForTimeout(500);
assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "home fits");
await phone.screenshot({ path: `${output}/mobile-home.png` });
assert.deepEqual(phone.errors, []);
console.log("PASS: studio drag/resize/rotate, undo, locks, shuffle, marquee, groups, layers, text, modes, save/reload/duplicate/delete, export, planner dates, wear logging, stylist hand-off, phone touch.");
await browser.close();
