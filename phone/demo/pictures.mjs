// Draws the demo's garment pictures. Run with the website's dev server up:
//   node phone/demo/pictures.mjs
import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import { SAMPLES } from "./wardrobe.ts";

const base = process.env.DRIPDOCK_TEST_URL || "http://127.0.0.1:5173";
const executablePath = process.env.DRIPDOCK_CHROMIUM_PATH;
const browser = await chromium.launch(
  executablePath ? { executablePath, args: ["--no-sandbox"] } : {},
);
const page = await browser.newPage();
page.on("pageerror", (error) => console.error(error));
await page.goto(`${base}/manifest.webmanifest`);
await page.setContent("<body></body>");
const out = new URL("./pictures/", import.meta.url);
await mkdir(out, { recursive: true });
for (const [i, item] of SAMPLES.entries()) {
  const data = await page.evaluate(async (item) => {
    const THREE = await import("/node_modules/.vite/deps/three.js");
    const f = await import("/src/lib/figure.ts");
    const fabric = f.plainFabric(item);
    if (item.pattern) {
      const c = document.createElement("canvas");
      c.width = 384;
      c.height = 576;
      const g = c.getContext("2d");
      g.fillStyle = fabric.color;
      g.fillRect(0, 0, 384, 576);
      if (item.pattern === "Striped") {
        g.fillStyle = "#2b3a5c";
        for (let y = 130; y < 540; y += 44) g.fillRect(0, y, 384, 15);
      } else {
        g.beginPath();
        g.ellipse(192, 215, 78, 72, 0, 0, 7);
        g.clip();
        ["#e9b44c", "#d9693b", "#a63d40"].forEach((k, n) => {
          g.fillStyle = k;
          g.fillRect(100, 143 + n * 49, 190, n < 2 ? 41 : 60);
        });
      }
      fabric.front = c;
    }
    const look = { skin: "#cf9468", hair: "none", hairColor: "#1d1916", pixel: false };
    const { root } = await f.buildFigure([{ item, fabric }], look);
    // Keep only the garment: no body, no stand-in underclothes, no shadow.
    for (const mesh of [...root.children]) {
      const u = mesh.material.uniforms;
      if (!u || u.uSkin.value || u.uColor.value.getHexString() === "cfc8bd") root.remove(mesh);
      // The outline grows with distance, and this camera stands far back.
      else if (u.uInk.value) u.uInk.value *= 0.16;
    }
    const scene = new THREE.Scene();
    scene.add(root);
    root.rotation.y = /Sneak|Boots|shoes/.test(item.category)
      ? 0.55
      : item.category === "Bags"
        ? 1.3
        : 0;
    const camera = new THREE.PerspectiveCamera(6, 1, 1, 40);
    camera.position.set(0, 1.1, 21.5);
    camera.lookAt(0, 1, 0);
    const size = 2400;
    const renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: false,
      preserveDrawingBuffer: true,
    });
    renderer.setSize(size, size);
    renderer.render(scene, camera);
    const flat = document.createElement("canvas");
    flat.width = flat.height = size;
    const x = flat.getContext("2d", { willReadFrequently: true });
    x.drawImage(renderer.domElement, 0, 0);
    const d = x.getImageData(0, 0, size, size).data;
    let [l, r, t, b] = [size, 0, size, 0];
    for (let yy = 0; yy < size; yy++)
      for (let xx = 0; xx < size; xx++)
        if (d[(yy * size + xx) * 4 + 3] > 40) {
          l = Math.min(l, xx);
          r = Math.max(r, xx);
          t = Math.min(t, yy);
          b = Math.max(b, yy);
        }
    const pad = 16,
      scale = Math.min(1, 560 / Math.max(r - l, b - t));
    const done = document.createElement("canvas");
    done.width = Math.round((r - l) * scale) + pad * 2;
    done.height = Math.round((b - t) * scale) + pad * 2;
    const g = done.getContext("2d");
    g.imageSmoothingQuality = "high";
    g.drawImage(flat, l, t, r - l, b - t, pad, pad, done.width - pad * 2, done.height - pad * 2);
    renderer.dispose();
    return done.toDataURL("image/webp", 0.9).split(",")[1];
  }, item);
  await writeFile(new URL(`${i}.webp`, out), Buffer.from(data, "base64"));
}
await browser.close();
