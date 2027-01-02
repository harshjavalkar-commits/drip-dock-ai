// The demo build, served as plain files from a sub-folder: no server, no account, no outside requests.
//   npm run build:demo && node tests/demo-smoke.mjs
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdir, readFile } from "node:fs/promises";

const output = process.env.DRIPDOCK_TEST_ARTIFACTS || "/tmp/dripdock-test-artifacts";
await mkdir(output, { recursive: true });
const types = { html: "text/html", js: "text/javascript", css: "text/css", webp: "image/webp", wasm: "application/wasm" };
const server = createServer(async (request, response) => {
  const path = new URL(request.url, "http://x").pathname.replace(/^\/some\/folder\//, "") || "index.html";
  try {
    const body = await readFile(new URL(`../dist-demo/${path}`, import.meta.url));
    response.writeHead(200, { "content-type": types[path.split(".").pop()] ?? "application/octet-stream" }).end(body);
  } catch { response.writeHead(404).end(); }
}).listen(0, "127.0.0.1");
await new Promise((done) => server.once("listening", done));
const home = `http://127.0.0.1:${server.address().port}/some/folder/`;
const executablePath = process.env.DRIPDOCK_CHROMIUM_PATH;
const browser = await chromium.launch(executablePath ? { executablePath, args: ["--no-sandbox"] } : {});
const context = await browser.newContext({ viewport: { width: 400, height: 860 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const page = await context.newPage();
page.setDefaultTimeout(15000);
const problems = [];
page.on("pageerror", (error) => problems.push(error.message));
page.on("request", (r) => { if (/^https?:/.test(r.url()) && !r.url().startsWith(home)) problems.push(`outside: ${r.url()}`); });
page.on("response", (r) => { if (r.status() >= 400) problems.push(`${r.status()} ${r.url()}`); });
const shot = (name) => page.screenshot({ path: `${output}/demo-${name}.png` });
const tab = async (name) => { await page.getByRole("navigation").last().getByRole("link", { name }).tap(); await page.waitForTimeout(900); };

await page.goto(home);
await page.getByRole("region", { name: "Today's fit" }).locator("canvas").waitFor();
await page.waitForTimeout(1200);
await shot("home");
await tab("Wardrobe");
await page.getByText("Sunset tee").first().waitFor();
await shot("wardrobe");
await tab("Outfits");
await shot("outfits");
await tab("Stylist");
assert.equal(await page.getByRole("button", { name: "Ask the AI stylist" }).count(), 0);
await shot("stylist");
await tab("Planner");
await shot("planner");

// A trip, packed from the demo's clothes. Ticks and deleting survive a reload.
await page.getByRole("link", { name: "Pack for a trip" }).tap();
await page.getByLabel("Destination").fill("Goa");
await page.getByRole("button", { name: "Hot & dry" }).tap();
await page.getByRole("button", { name: "Beach" }).tap();
await page.getByRole("button", { name: "One day less" }).tap();
await shot("packing-form");
await page.getByRole("button", { name: "Build list" }).tap();
const list = page.locator("article", { hasText: "Goa" });
await list.getByText("Beach · Hot & dry · 4 days").waitFor();
const boxes = list.getByRole("checkbox");
const total = await boxes.count();
assert.ok(total > 5, `only ${total} things packed`);
for (const index of [0, 1, 2]) await boxes.nth(index).tap({ delay: 0 });
await list.getByText(`3 of ${total} packed`).waitFor();
await page.waitForTimeout(900);
await shot("packing-list");
await page.reload();
await tab("Planner");
await page.getByRole("link", { name: "Pack for a trip" }).tap();
await list.getByText(`3 of ${total} packed`).waitFor();
await list.getByRole("button", { name: "Delete Goa list" }).tap();
await list.waitFor({ state: "detached" });
await page.getByRole("button", { name: "Undo" }).tap();
await list.getByText(`3 of ${total} packed`).waitFor();
await list.getByRole("button", { name: "Delete Goa list" }).tap();
await list.waitFor({ state: "detached" });

// The stylist's notes change the match, and the page says what it understood.
await tab("Stylist");
await page.getByLabel("Anything else").fill("Chilly, no jeans");
await page.getByRole("button", { name: "Quick match, no AI" }).tap();
await page.getByText("Your notes: dressed for cool weather, no jeans.").waitFor();
await page.waitForTimeout(900);
await shot("stylist-notes");

// Add a piece from a photo. It is still there after a reload.
await tab("Home");
await page.getByRole("link", { name: /add clothes|add a piece|add/i }).first().tap();
await page.getByText("Add your own clothes in the DripDock app.").waitFor();
await shot("notice");
await page.getByRole("button", { name: "Try it here" }).tap();
const photo = await page.evaluate(() => {
  const c = document.createElement("canvas"); c.width = 600; c.height = 700;
  const g = c.getContext("2d"); g.fillStyle = "#f4f2ee"; g.fillRect(0, 0, 600, 700);
  g.fillStyle = "#8d2f3d"; g.fillRect(170, 120, 260, 460); g.fillRect(90, 120, 420, 130);
  return c.toDataURL("image/png").split(",")[1];
});
await page.getByLabel(/choose|photos/i).and(page.locator("input[type=file]")).first().setInputFiles({ name: "tee.png", mimeType: "image/png", buffer: Buffer.from(photo, "base64") });
await page.getByRole("button", { name: /^Edit / }).tap();
await page.getByLabel("Piece name").fill("My red tee");
await shot("upload");
await page.getByRole("button", { name: "Add 1 piece" }).tap();
await page.getByText("1 piece added. Your next look is waiting.").waitFor();
await page.reload();
await page.getByRole("region", { name: "Today's fit" }).waitFor();
await tab("Wardrobe");
await page.getByText("My red tee").waitFor();
await shot("added");
await page.getByText("My red tee").tap();
await page.getByRole("button", { name: "Edit details and picture" }).tap();
await page.getByText("Cutout ready").waitFor();
await page.getByText("No refined picture").waitFor();
assert.equal(await page.getByText("Approved", { exact: true }).count(), 0);
await shot("piece");
await tab("Home");
await page.getByRole("link", { name: "Phone display" }).first().tap();
await page.locator("main.dark canvas").waitFor();
await page.waitForTimeout(1200);
await shot("display");
assert.deepEqual(problems, []);
console.log("PASS: demo opens from any folder, every tab, add a piece and keep it, phone display, no outside requests.");
await browser.close();
server.close();
