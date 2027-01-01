import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";

// Supabase and Open-Meteo are both mocked: no live data and no real requests. Run against the dev server.
const base = process.env.DRIPDOCK_TEST_URL || "http://127.0.0.1:5173";
const output = process.env.DRIPDOCK_TEST_ARTIFACTS || "/tmp/dripdock-test-artifacts";
await mkdir(output, { recursive: true });
const executablePath = process.env.DRIPDOCK_CHROMIUM_PATH;
const browser = await chromium.launch(executablePath ? { executablePath, args: ["--no-sandbox"] } : {});

const userId = "11111111-1111-4111-8111-111111111111";
const user = { id: userId, aud: "authenticated", role: "authenticated", email: "preview@example.test", created_at: new Date().toISOString(), app_metadata: {}, user_metadata: {} };
const part = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
const token = `${part({ alg: "HS256", typ: "JWT" })}.${part({ sub: userId, exp: 4102444800, role: "authenticated" })}.test`;
const pieces = [
  ["Green logo tee", "T-Shirts", "Green", "#3f7a55"], ["Striped shirt", "Shirts", "White", "#f2efe6"],
  ["Blue jeans", "Jeans", "Blue", "#4d72a5"], ["Beige shorts", "Shorts", "Beige", "#d0b98f"],
  ["White sneakers", "Sneakers", "White", "#eeeae2"], ["Brown sandals", "Sandals", "Brown", "#6d4a33"],
  ["Camel coat", "Coats", "Brown", "#b08a5b"], ["Red cap", "Caps", "Red", "#b03a34"],
];
const items = pieces.map(([name, category, color], i) => ({
  id: `piece-${i}`, user_id: userId, name, category, color, brand: i === 0 ? "Acme" : null, pattern: i === 1 ? "Striped" : null, material: null,
  image_url: `${userId}/${i}/sticker.png`, extracted_image_url: `${userId}/${i}/sticker.png`,
  occasions: [], seasons: [], favorite: false, wear_count: 0, last_worn_at: null, created_at: new Date().toISOString(),
}));
const db = { plans: [], wears: [], city: null };
const weather = { feels: 4, rain: 80, down: false };
const asked = [];
let images = [];

async function open(options) {
  const context = await browser.newContext(options);
  await context.addInitScript(({ user, token }) => {
    localStorage.setItem("sb-sdkkoovlyrcwtuagftnj-auth-token", JSON.stringify({ access_token: token, refresh_token: "t", expires_at: 4102444800, expires_in: 3600, token_type: "bearer", user }));
  }, { user, token });
  await context.route("https://**.open-meteo.com/**", (route) => {
    const url = new URL(route.request().url());
    asked.push(url.href);
    if (weather.down) return route.fulfill({ status: 503, body: "" });
    const body = url.hostname.startsWith("geocoding")
      ? { results: [{ name: "London", admin1: "England", country: "United Kingdom", latitude: 51.5, longitude: -0.12 }, { name: "London", admin1: "Ontario", country: "Canada", latitude: 42.98, longitude: -81.23 }] }
      : { current: { apparent_temperature: weather.feels, weather_code: 61 }, daily: { temperature_2m_max: [weather.feels + 4], temperature_2m_min: [weather.feels - 2], apparent_temperature_max: [weather.feels + 2], apparent_temperature_min: [weather.feels - 3], precipitation_probability_max: [weather.rain], weather_code: [61] } };
    return route.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(body) });
  });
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
    if (table === "clothing_items") {
      if (method === "PATCH") { items.filter((i) => i.id === id).forEach((i) => Object.assign(i, body)); return json([]); }
      const only = url.searchParams.get("id")?.match(/^in\.\((.*)\)$/)?.[1].replaceAll('"', "").split(",");
      return json(only ? items.filter((i) => only.includes(i.id)) : items);
    }
    if (table === "calendar_plans") { if (method === "POST") { db.plans.push({ id: `plan-${db.plans.length}`, ...body }); return json([], 201); } return json(db.plans); }
    if (table === "wear_logs") { if (method === "POST") { db.wears.push(...body); return json([], 201); } return json(db.wears); }
    if (table === "profiles") {
      if (method === "PATCH") { db.city = body.home_city; return json([]); }
      const row = { display_name: "Preview", home_city: db.city };
      return json(single ? row : [row]);
    }
    return json(single ? null : []);
  });
  const page = await context.newPage();
  page.errors = [];
  page.on("pageerror", (error) => page.errors.push(error.message));
  return page;
}
const button = (page, name) => page.getByRole("button", { name, exact: true });
/** Share of the figure's canvas that is painted, and its average colour. */
const painted = (page) => page.locator("canvas").evaluate((canvas) => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => {
  const c = document.createElement("canvas"); c.width = 60; c.height = 80;
  const x = c.getContext("2d");
  const read = () => { x.drawImage(canvas, 0, 0, 60, 80); const d = x.getImageData(0, 0, 60, 80).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 40) n++; return n / 4800; };
  let best = 0, tries = 0; const loop = () => { best = Math.max(best, read()); ++tries < 20 ? requestAnimationFrame(loop) : done(best); }; loop();
}))));

const page = await open({ viewport: { width: 1280, height: 900 } });
await page.goto(base);
// Synthetic garment cutouts. Test data only, never shipped.
images = (await page.evaluate((list) => list.map(([category, color], n) => {
  const long = ["Jeans", "Coats"].includes(category), low = ["Sneakers", "Sandals", "Caps"].includes(category);
  const c = document.createElement("canvas"); c.width = low ? 360 : 300; c.height = low ? 200 : long ? 460 : 320;
  const x = c.getContext("2d"), w = c.width, h = c.height;
  const shape = ["Jeans", "Shorts"].includes(category) ? [[.15,.02],[.85,.02],[.95,.98],[.56,.98],[.5,.35],[.44,.98],[.05,.98]] : low ? [[.05,.2],[.4,.2],[.55,.5],[.95,.6],[.97,.9],[.04,.9]] : [[.3,.03],[.7,.03],[.98,.28],[.84,.44],[.74,.36],[.74,.98],[.26,.98],[.26,.36],[.16,.44],[.02,.28]];
  x.beginPath(); shape.forEach(([a, b], i) => x[i ? "lineTo" : "moveTo"](a * w, b * h)); x.closePath(); x.fillStyle = color; x.fill(); x.clip();
  if (n === 0) { x.fillStyle = "#f3e6b8"; x.beginPath(); x.arc(w / 2, h * .42, 34, 0, 7); x.fill(); }
  if (n === 1) { x.fillStyle = "#3f5f95"; for (let i = 0; i < w; i += 26) x.fillRect(i, 0, 9, h); }
  return c.toDataURL().split(",")[1];
}), pieces.map((p) => [p[1], p[3]]))).map((b) => Buffer.from(b, "base64"));

// Without a city: works from the season and says how to get the weather
await page.goto(`${base}/home`);
const card = page.getByRole("region", { name: "Today's fit" });
await card.getByText("Add your city in Settings").waitFor();
assert.equal(asked.length, 0, "no weather request before a city is chosen");
assert.ok((await painted(page)) > 0.05, "the character is drawn");

// Choose a city: cold and wet, so a coat and no sandals or shorts
await button(card, "Settings").click();
await page.getByLabel("City", { exact: true }).fill("London");
await button(page, "Search").click();
await button(page, "London, England, United Kingdom").click();
await page.getByRole("button", { name: "Remove" }).waitFor();
assert.equal(db.city, "London, England, United Kingdom");
await button(page, "Long").click();
await page.keyboard.press("Escape");
await card.getByText("Feels like 4°. Take an umbrella.").waitFor();
const names = async (scope) => (await scope.locator("li").allInnerTexts()).map((t) => t.split("\n")[0]);
let shown = await names(card);
assert.ok(shown.includes("Camel coat") && !shown.includes("Brown sandals") && !shown.includes("Beige shorts"), shown.join());
assert.ok(asked.every((u) => !u.includes(userId) && !u.includes("preview")), "nothing personal is sent");
await page.waitForTimeout(600);
await page.screenshot({ path: `${output}/today-home.png` });

// The pick survives a reload; a swap changes it and survives too
await page.reload(); await card.getByText("Feels like").waitFor();
assert.deepEqual(await names(card), shown);
await button(card, "Swap").click();
const swapped = await names(card);
assert.notDeepEqual(swapped, shown);
weather.feels = 9; // The forecast drifts, the outfit doesn't
await page.reload(); await card.getByText("Feels like 9°").waitFor();
assert.deepEqual(await names(card), swapped);

// Wearing it logs each piece once and makes it today's plan
await button(card, "Wear this").click();
await button(page, "Worn today").waitFor();
const date = new Intl.DateTimeFormat("en-CA").format(new Date());
assert.equal(db.plans.length, 1);
assert.deepEqual([db.plans[0].plan_date, db.wears.length], [date, swapped.length]);
assert.ok(db.wears.every((w) => w.worn_on === date));

// The phone display is another device: no local settings, yet it shows the same outfit
const phoneOptions = { viewport: { width: 412, height: 824 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2.625 };
const phone = await open(phoneOptions);
await phone.addInitScript(() => {
  window.locks = 0;
  Object.defineProperty(navigator, "wakeLock", { value: { request: async () => { window.locks++; const s = new EventTarget(); s.released = false; s.release = async () => { s.released = true; }; window.lastLock = s; return s; } } });
});
await phone.goto(`${base}/today`);
await phone.getByText("The screen will stay on").waitFor();
await phone.locator("canvas").waitFor();
assert.deepEqual(await names(phone), swapped);
assert.ok((await painted(phone)) > 0.05);
await phone.screenshot({ path: `${output}/today-controls.png` });
// The browser drops the lock when the page is hidden; it must be taken again
const locksBefore = await phone.evaluate(() => window.locks);
await phone.evaluate(() => { window.lastLock.released = true; window.lastLock.dispatchEvent(new Event("release")); document.dispatchEvent(new Event("visibilitychange")); });
await phone.waitForFunction((before) => window.locks === before + 1, locksBefore);
await phone.locator("main").tap({ position: { x: 200, y: 300 } }); // The controls hide after 8 seconds.
await button(phone, "Start").tap();
await button(phone, "Start").waitFor({ state: "detached" });
assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight));
await phone.waitForTimeout(800);
await phone.screenshot({ path: `${output}/today-phone.png` });
await phone.evaluate(() => document.fullscreenElement && document.exitFullscreen()); // Chromium refuses to resize a full screen.
await phone.setViewportSize({ width: 824, height: 412 });
await phone.waitForTimeout(500);
await phone.screenshot({ path: `${output}/today-landscape.png` });
assert.deepEqual(phone.errors, []);

// Midnight: a new day gets a new outfit on a display that was left running, and dims at night
db.plans = []; db.wears = []; items.forEach((i) => { i.last_worn_at = null; });
const night = await open(phoneOptions);
await night.clock.install({ time: new Date("2027-01-04T23:58:30") });
await night.goto(`${base}/today`);
await night.getByText("Monday").waitFor();
await night.locator("canvas").waitFor();
await night.clock.fastForward(120_000);
await night.getByText("Tuesday").waitFor();
await night.locator("li").first().waitFor();
assert.equal(await night.locator("main > div").evaluate((e) => e.style.opacity), "0.35");
assert.deepEqual(night.errors, []);

// Weather down: still an outfit, and it says so
weather.down = true;
const offline = await open({ viewport: { width: 390, height: 844 } });
await offline.goto(`${base}/home`);
await offline.getByText("The weather isn't available").waitFor({ timeout: 20_000 });
await offline.locator("canvas").waitFor();
assert.ok(await offline.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "home fits the phone");
await offline.screenshot({ path: `${output}/today-home-phone.png`, fullPage: true });
assert.deepEqual([...page.errors, ...offline.errors], []);
// A wardrobe with one piece, then with none: the character is still there, and stand-ins are named as such.
weather.down = false;
db.plans.length = 0;
db.city = null;
const jeans = items.find((item) => item.category === "Jeans");
const starter = await open({ viewport: { width: 400, height: 860 }, deviceScaleFactor: 2 });
for (const own of [[jeans], []]) {
  items.splice(0, items.length, ...own);
  await starter.goto(`${base}/home`);
  const card = starter.getByRole("region", { name: "Today's fit" });
  await card.getByRole("img", { name: /^Character wearing .*Plain top/ }).waitFor();
  assert.equal(await card.getByText("Stand-in, not yours").count(), own.length ? 2 : 3);
  await card.getByRole("link", { name: own.length ? "Add a top and shoes to complete it." : "Add a top, a bottom and shoes to complete it." }).waitFor();
  assert.equal(await card.getByRole("button", { name: "Wear this" }).count(), own.length);
  await starter.waitForTimeout(1500);
  await card.scrollIntoViewIfNeeded();
  await starter.screenshot({ path: `${output}/today-with-${own.length}.png` });
  await starter.goto(`${base}/today?screensaver`);
  await starter.getByText("Stand-in, not yours").first().waitFor();
  await starter.waitForTimeout(1500);
  await starter.screenshot({ path: `${output}/display-with-${own.length}.png` });
}
assert.deepEqual(starter.errors, []);
console.log("PASS: daily pick, weather, city search, swap, wear logging, second device, wake lock, fullscreen, midnight rollover, night dimming, weather outage, one piece and empty wardrobes.");
await browser.close();
