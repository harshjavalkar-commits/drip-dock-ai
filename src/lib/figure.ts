import * as THREE from "three";
import type { ClothingItem } from "./wardrobe";
import { slotOf } from "./styling";
import type { FigureLook } from "./figure-look";

/**
 * The Today's fit character: a small 3D figure dressed from the person's own garments.
 * Shapes come from each garment's category. The front is painted with the real cutout and the
 * rest takes its main colour, because only the front has been photographed.
 * Built for old phones: no shadow maps, no post-processing, small textures.
 */

export type Garment = Pick<ClothingItem, "id" | "category" | "color" | "pattern">;
/** What the figure needs from a garment photo. `front` is null when there is no clean cutout. */
export type Fabric = { color: string; front: HTMLCanvasElement | null };

const NAMED: Record<string, string> = {
  Black: "#262422",
  White: "#f2efe8",
  Grey: "#8d8c89",
  Navy: "#26324d",
  Blue: "#4f78ab",
  Beige: "#d3bf9f",
  Brown: "#6f4c34",
  Cream: "#efe4cd",
  Green: "#4a7a52",
  Olive: "#6b6b3f",
  Red: "#b23a34",
  Burgundy: "#6a2434",
  Pink: "#dd9fae",
  Purple: "#75559a",
  Yellow: "#e0bd4b",
  Orange: "#d5803c",
  Silver: "#bcbfc3",
  Gold: "#c9a24f",
};
export const plainFabric = (item: Garment): Fabric => ({
  color: NAMED[item.color ?? ""] ?? "#a39b8f",
  front: null,
});

/** Reads the main colour from a cutout and crops the part that covers the body. */
export function readFabric(image: ImageBitmap, item: Garment): Fabric {
  const scale = Math.min(1, 256 / Math.max(image.width, image.height));
  const w = Math.max(1, Math.round(image.width * scale));
  const h = Math.max(1, Math.round(image.height * scale));
  const source = document.createElement("canvas");
  source.width = w;
  source.height = h;
  const ctx = source.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  const solid = (x: number, y: number) => data[(y * w + x) * 4 + 3]! > 128;

  let left = w;
  let right = -1;
  let top = h;
  let bottom = -1;
  let count = 0;
  const buckets = new Map<number, [number, number, number, number]>();
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!solid(x, y)) continue;
      count++;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      const i = (y * w + x) * 4;
      const key = ((data[i]! >> 5) << 6) | ((data[i + 1]! >> 5) << 3) | (data[i + 2]! >> 5);
      const b = buckets.get(key) ?? [0, 0, 0, 0];
      b[0] += data[i]!;
      b[1] += data[i + 1]!;
      b[2] += data[i + 2]!;
      b[3]++;
      buckets.set(key, b);
    }
  // A photo that still has its background would paint the wall onto the clothes.
  if (count < 50 || count > w * h * 0.97) return plainFabric(item);
  const main = [...buckets.values()].sort((a, b) => b[3] - a[3])[0]!;
  const color = `rgb(${main
    .slice(0, 3)
    .map((v) => Math.round(v / main[3]))
    .join(",")})`;

  // Sleeves stick out sideways in a flat photo. The hem shows how wide the body really is.
  if (["top", "outer"].includes(slotOf(item.category))) {
    const rows: [number, number][] = [];
    for (let y = Math.round(bottom - (bottom - top) * 0.2); y < bottom; y++) {
      let a = left;
      let b = right;
      while (a < b && !solid(a, y)) a++;
      while (b > a && !solid(b, y)) b--;
      if (b > a) rows.push([a, b]);
    }
    rows.sort((a, b) => a[1] - a[0] - (b[1] - b[0]));
    const typical = rows[Math.floor(rows.length / 2)];
    if (typical && typical[1] - typical[0] > (right - left) * 0.25) [left, right] = typical;
  }
  const front = document.createElement("canvas");
  front.width = 128;
  front.height = 192;
  const paint = front.getContext("2d")!;
  paint.fillStyle = color;
  paint.fillRect(0, 0, 128, 192);
  paint.drawImage(source, left, top, right - left + 1, bottom - top + 1, 0, 0, 128, 192);
  return { color, front };
}

type Profile = [radius: number, y: number][];
const REPEATS = ["Striped", "Checked", "Plaid", "Floral", "Camo", "Textured"];

class Builder {
  root = new THREE.Group();
  private materials = new Map<string, THREE.Material>();

  solid(color: string) {
    let material = this.materials.get(color);
    if (!material) {
      material = new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide });
      this.materials.set(color, material);
    }
    return material;
  }

  /** Front panel on the left half of the texture, back panel on the right half. */
  cloth(item: Garment, fabric: Fabric) {
    const known = this.materials.get(item.id);
    if (known) return known;
    if (!fabric.front) return this.solid(fabric.color);
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 192;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = fabric.color;
    ctx.fillRect(0, 0, 256, 192);
    ctx.drawImage(fabric.front, 0, 0);
    // A logo belongs on the front only, but stripes and checks go all the way round.
    if (REPEATS.includes(item.pattern ?? "")) ctx.drawImage(fabric.front, 128, 0);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide });
    this.materials.set(item.id, material);
    return material;
  }

  add(geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    this.root.add(mesh);
    return mesh;
  }

  ball(color: string, r: [number, number, number], at: [number, number, number]) {
    const mesh = this.add(new THREE.SphereGeometry(1, 20, 14), this.solid(color), ...at);
    mesh.scale.set(...r);
    return mesh;
  }

  /** A tube between two points, for limbs, sleeves and straps. */
  limb(
    from: THREE.Vector3,
    to: THREE.Vector3,
    r0: number,
    r1: number,
    material: THREE.Material,
    panel?: Panel,
  ) {
    const axis = to.clone().sub(from);
    const geometry = new THREE.CylinderGeometry(r0, r1, axis.length(), 14, 4);
    geometry.applyQuaternion(
      new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, -1, 0),
        axis.clone().normalize(),
      ),
    );
    geometry.translate(...from.clone().add(to).multiplyScalar(0.5).toArray());
    return this.add(panel ? project(geometry, panel) : geometry, material);
  }

  /** A turned shape flattened front to back. `gap` opens it at the front, in radians. */
  shell(profile: Profile, depth: number, material: THREE.Material, panel?: Panel, gap = 0) {
    const geometry = new THREE.LatheGeometry(
      profile.map(([r, y]) => new THREE.Vector2(r, y)),
      32,
      gap / 2,
      Math.PI * 2 - gap,
    );
    geometry.scale(1, 1, depth);
    return this.add(panel ? project(geometry, panel) : geometry, material);
  }

  dispose() {
    this.root.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose());
    for (const material of this.materials.values()) {
      (material as THREE.MeshLambertMaterial).map?.dispose();
      material.dispose();
    }
  }
}

type Panel = { half: number; bottom: number; top: number };

/** Lays the photo flat onto the shape from the front, the way a printed panel would sit. */
function project(source: THREE.BufferGeometry, { half, bottom, top }: Panel) {
  const geometry = source.index ? source.toNonIndexed() : source;
  if (geometry !== source) source.dispose();
  const p = geometry.getAttribute("position");
  const uv = new Float32Array(p.count * 2);
  const clamp = (v: number) => Math.min(0.99, Math.max(0.01, v));
  for (let i = 0; i < p.count; i += 3) {
    const back = p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2) < 0;
    for (let j = i; j < i + 3; j++) {
      const u = clamp((p.getX(j) / half + 1) / 2);
      uv[j * 2] = back ? 0.5 + (1 - u) / 2 : u / 2;
      uv[j * 2 + 1] = clamp((p.getY(j) - bottom) / (top - bottom));
    }
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return geometry;
}

const v = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);
const UNDERSUIT = "#c9c1b4";
const DEPTH = 0.62;
const SHOULDER = (s: number) => v(s * 0.225, 1.33);
const HAND = (s: number) => v(s * 0.36, 0.84, 0.04);
const HIP = (s: number) => v(s * 0.105, 0.88);
const ANKLE = (s: number) => v(s * 0.125, 0.1);
const TORSO: Profile = [
  [0.001, 0.8],
  [0.2, 0.81],
  [0.205, 0.92],
  [0.185, 1.08],
  [0.215, 1.25],
  [0.225, 1.34],
  [0.15, 1.41],
  [0.07, 1.43],
];
const grow = (profile: Profile, by: number, from = 0): Profile =>
  profile.filter(([, y]) => y >= from).map(([r, y]) => [r + by, y]);

export function buildFigure(
  garments: { item: Garment; fabric: Fabric }[],
  look: FigureLook,
): { root: THREE.Group; dispose: () => void } {
  const b = new Builder();
  const skin = b.solid(look.skin);
  const under = b.solid(UNDERSUIT);
  const find = (slot: string) => garments.find((g) => slotOf(g.item.category) === slot);
  const top = find("top");
  const full = find("full");
  const outer = find("outer");
  const bottom = find("bottom");
  const shoes = find("shoes");
  const bareLegs =
    full?.item.category === "Dresses" || ["Shorts", "Skirts"].includes(bottom?.item.category ?? "");

  // Body. Anything without a garment stays in a plain undersuit instead of invented clothes.
  b.shell(TORSO, DEPTH, under);
  for (const side of [-1, 1]) {
    b.limb(SHOULDER(side), HAND(side), 0.058, 0.042, skin);
    b.ball(look.skin, [0.05, 0.062, 0.05], HAND(side).toArray());
    b.limb(HIP(side), ANKLE(side), 0.088, 0.055, bareLegs ? skin : under);
  }
  b.limb(v(0, 1.38), v(0, 1.52), 0.062, 0.062, skin);
  const head = v(0, 1.68);
  b.ball(look.skin, [0.2, 0.215, 0.195], head.toArray());
  for (const side of [-1, 1]) {
    b.ball("#241d19", [0.021, 0.031, 0.012], [side * 0.075, 1.675, 0.176]);
    b.ball(look.skin, [0.03, 0.045, 0.03], [side * 0.198, 1.665, 0]);
  }
  b.ball(look.skin, [0.017, 0.02, 0.02], [0, 1.635, 0.192]);
  b.ball("#9b5a4b", [0.028, 0.007, 0.01], [0, 1.595, 0.176]);
  const hasCap = garments.some((g) => g.item.category === "Caps");
  hair(b, look, hasCap);

  // Trousers, shorts and skirts
  if (bottom) {
    const { item, fabric } = bottom;
    const cloth = b.cloth(item, fabric);
    const hem = item.category === "Shorts" ? 0.56 : item.category === "Skirts" ? 0.46 : 0.1;
    const panel = { half: 0.24, bottom: hem, top: 0.97 };
    if (item.category === "Skirts")
      b.shell(
        [
          [0.29, hem],
          [0.238, 0.82],
          [0.226, 0.96],
          [0.18, 0.965],
        ],
        0.7,
        cloth,
        { ...panel, half: 0.29 },
      );
    else {
      b.shell(
        [
          [0.001, 0.77],
          [0.17, 0.79],
          [0.218, 0.85],
          [0.202, 0.97],
        ],
        0.68,
        cloth,
        panel,
      );
      for (const side of [-1, 1]) {
        const end = HIP(side).lerp(ANKLE(side), (0.88 - hem) / 0.78);
        b.limb(HIP(side), end, 0.108, hem > 0.3 ? 0.112 : 0.082, cloth, panel);
      }
    }
  }

  // Tops, dresses and layers
  const sleeves = (
    { item, fabric }: { item: Garment; fabric: Fabric },
    length: number,
    r: number,
    panel: Panel,
  ) => {
    const repeats = REPEATS.includes(item.pattern ?? "");
    const cloth = repeats ? b.cloth(item, fabric) : b.solid(fabric.color);
    for (const side of [-1, 1]) {
      const end = SHOULDER(side).lerp(HAND(side), length);
      b.limb(
        SHOULDER(side),
        end,
        r,
        r * 0.92,
        cloth,
        repeats ? { ...panel, half: 0.45 } : undefined,
      );
      b.ball(fabric.color, [r, r * 0.95, r], SHOULDER(side).toArray());
    }
  };
  if (top) {
    const thick = ["Hoodies", "Sweaters"].includes(top.item.category);
    const short = ["T-Shirts", "Polos", "Tops"].includes(top.item.category);
    const panel = { half: 0.24, bottom: 0.84, top: 1.43 };
    b.shell(
      [[thick ? 0.215 : 0.224, 0.84], ...grow(TORSO, thick ? 0.03 : 0.014, 0.9)],
      0.68,
      b.cloth(top.item, top.fabric),
      panel,
    );
    sleeves(top, short ? 0.42 : 0.9, thick ? 0.08 : 0.07, panel);
    if (top.item.category === "Hoodies") {
      const hood = b.add(new THREE.TorusGeometry(0.1, 0.045, 10, 20), b.solid(top.fabric.color));
      hood.position.set(0, 1.42, -0.03);
      hood.rotation.x = Math.PI / 2 - 0.35;
    } else if (["Shirts", "Polos"].includes(top.item.category)) {
      const collar = b.add(new THREE.TorusGeometry(0.075, 0.02, 8, 18), b.solid(top.fabric.color));
      collar.position.set(0, 1.44, 0);
      collar.rotation.x = Math.PI / 2 + 0.2;
    }
  }
  if (full) {
    const kurta = full.item.category === "Ethnic wear";
    const hem = kurta ? 0.45 : 0.42;
    const panel = { half: 0.27, bottom: hem, top: 1.43 };
    b.shell(
      [[kurta ? 0.265 : 0.33, hem], [0.235, 0.82], ...grow(TORSO, 0.016, 0.9)],
      0.7,
      b.cloth(full.item, full.fabric),
      panel,
    );
    sleeves(full, kurta ? 0.9 : 0.35, 0.07, panel);
  }
  if (outer) {
    const long = outer.item.category === "Coats";
    const hem = long ? 0.42 : 0.8;
    const panel = { half: 0.29, bottom: hem, top: 1.44 };
    b.shell(
      [[long ? 0.295 : 0.262, hem], [0.265, 0.86], ...grow(TORSO, 0.045, 0.9)],
      0.74,
      b.cloth(outer.item, outer.fabric),
      panel,
      top || full ? 0.85 : 0,
    );
    sleeves(outer, 0.92, 0.088, panel);
  }

  // Shoes
  for (const side of [-1, 1]) {
    const x = ANKLE(side).x;
    const kind = shoes?.item.category;
    if (!shoes || !kind) {
      b.ball(look.skin, [0.06, 0.045, 0.11], [x, 0.045, 0.045]);
      continue;
    }
    const color = shoes.fabric.color;
    const sole = kind === "Sneakers" ? "#f1ede4" : "#2b2622";
    b.ball(sole, [0.08, 0.028, 0.142], [x, 0.026, 0.05]);
    if (kind === "Sandals") {
      b.ball(look.skin, [0.06, 0.04, 0.11], [x, 0.06, 0.045]);
      b.ball(color, [0.068, 0.045, 0.03], [x, 0.065, 0.085]);
    } else {
      b.ball(color, [0.074, 0.066, 0.132], [x, 0.068, 0.045]);
      const shaft = kind === "Boots" ? 0.27 : 0.13;
      b.limb(v(x, shaft), v(x, 0.05), kind === "Boots" ? 0.088 : 0.068, 0.07, b.solid(color));
    }
  }

  // Accessories that have a clear place on the body. The rest are only listed by name.
  for (const { item, fabric } of garments) accessory(b, item, fabric.color);

  const shadow = b.add(
    new THREE.CircleGeometry(0.36, 28),
    new THREE.MeshBasicMaterial({ color: "#000", transparent: true, opacity: 0.22 }),
    0,
    0.001,
  );
  shadow.rotation.x = -Math.PI / 2;
  return {
    root: b.root,
    dispose: () => {
      (shadow.material as THREE.Material).dispose();
      b.dispose();
    },
  };
}

function hair(b: Builder, { hair: style, hairColor }: FigureLook, hasCap: boolean) {
  if (style === "none") return;
  if (!hasCap) {
    const crown = b.add(
      new THREE.SphereGeometry(0.222, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.52),
      b.solid(hairColor),
      0,
      1.7,
      -0.022,
    );
    crown.rotation.x = -0.42;
  }
  b.ball(hairColor, [0.19, 0.15, 0.1], [0, 1.67, -0.12]);
  if (style === "long") {
    b.ball(hairColor, [0.2, 0.27, 0.085], [0, 1.52, -0.15]);
    for (const s of [-1, 1]) b.ball(hairColor, [0.045, 0.17, 0.07], [s * 0.2, 1.6, -0.03]);
  }
  if (style === "bun") b.ball(hairColor, [0.09, 0.09, 0.09], [0, hasCap ? 1.62 : 1.92, -0.13]);
  if (style === "curls")
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const high = i % 2 === 0;
      if (hasCap && high) continue;
      const r = high ? 0.12 : 0.2;
      // Leave the face clear.
      if (!high && Math.sin(a) > 0.35) continue;
      b.ball(
        hairColor,
        [0.08, 0.08, 0.08],
        [Math.cos(a) * r, high ? 1.87 : 1.74, Math.sin(a) * r - 0.02],
      );
    }
}

function accessory(b: Builder, item: Garment, color: string) {
  const ring = (r: number, tube: number, at: THREE.Vector3, flat = 1) => {
    const mesh = b.add(new THREE.TorusGeometry(r, tube, 8, 24), b.solid(color), ...at.toArray());
    mesh.rotation.x = Math.PI / 2;
    mesh.scale.y = flat;
    return mesh;
  };
  switch (item.category) {
    case "Caps": {
      b.add(
        new THREE.SphereGeometry(0.226, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2),
        b.solid(color),
        0,
        1.74,
        -0.01,
      );
      b.ball(color, [0.15, 0.014, 0.14], [0, 1.75, 0.2]);
      break;
    }
    case "Sunglasses":
      for (const s of [-1, 1]) b.ball("#171513", [0.055, 0.04, 0.016], [s * 0.075, 1.68, 0.19]);
      b.ball(color, [0.05, 0.008, 0.012], [0, 1.695, 0.198]);
      break;
    case "Bags": {
      b.add(new THREE.BoxGeometry(0.1, 0.2, 0.22), b.solid(color), 0.33, 0.66, -0.03);
      b.limb(v(0.33, 0.76, -0.03), v(0.355, 0.86, 0.02), 0.012, 0.012, b.solid(color));
      break;
    }
    case "Watches":
    case "Bracelets":
      ring(0.05, 0.014, SHOULDER(1).lerp(HAND(1), 0.92));
      break;
    case "Necklaces":
      ring(0.115, 0.008, v(0, 1.4, 0.045), 0.85).rotation.x = Math.PI / 2 + 0.5;
      break;
    case "Belts":
      ring(0.215, 0.016, v(0, 0.95), 0.7);
      break;
  }
}

/** Runs the figure on a canvas. Slow turning, capped frame rate, still while hidden. */
export class FigureStage {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(24, 1, 0.1, 20);
  private figure: ReturnType<typeof buildFigure> | null = null;
  private frame = 0;
  private last = 0;
  private observer: ResizeObserver;
  private held = false;
  private angle = 0.35;
  private readonly still = matchMedia("(prefers-reduced-motion: reduce)").matches;

  constructor(
    private canvas: HTMLCanvasElement,
    private pixel: boolean,
    onLost: () => void,
  ) {
    // Blended edges would blur the pixel style, and dense phone screens don't need them.
    const antialias = !pixel && devicePixelRatio < 2;
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias });
    canvas.addEventListener("webglcontextlost", onLost);
    const sun = new THREE.DirectionalLight("#fff3e2", 2.3);
    sun.position.set(1.4, 2.6, 2.6);
    const rim = new THREE.DirectionalLight("#cfdcff", 0.9);
    rim.position.set(-2, 1.5, -2);
    this.scene.add(new THREE.HemisphereLight("#ffffff", "#8b7d6d", 1.7), sun, rim);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas.parentElement!);
    this.frame = requestAnimationFrame(this.tick);
  }

  dress(garments: { item: Garment; fabric: Fabric }[], look: FigureLook) {
    this.figure?.dispose();
    if (this.figure) this.scene.remove(this.figure.root);
    this.figure = buildFigure(garments, look);
    this.scene.add(this.figure.root);
    this.resize();
  }

  turn(radians: number) {
    this.angle += radians;
    if (this.still) this.draw(0);
  }
  hold(held: boolean) {
    this.held = held;
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas.parentElement!;
    if (!w || !h) return;
    this.renderer.setPixelRatio(this.pixel ? 170 / h : Math.min(devicePixelRatio, 2));
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    // Fit the whole figure, on narrow screens too.
    const distance = Math.max(2.12, 1.1 / this.camera.aspect) / 2 / Math.tan((12 * Math.PI) / 180);
    this.camera.position.set(0, 1.25, distance + 0.3);
    this.camera.lookAt(0, 0.97, 0);
    this.camera.updateProjectionMatrix();
    this.draw(0);
  }

  private tick = (now: number) => {
    this.frame = requestAnimationFrame(this.tick);
    const elapsed = now - this.last;
    if (this.still || elapsed < 40) return;
    this.last = now;
    if (!this.held) this.angle += Math.min(elapsed, 100) * 0.00042;
    this.draw(now);
  };

  private draw(now: number) {
    if (!this.figure) return;
    this.figure.root.rotation.y = this.angle;
    this.figure.root.scale.y = 1 + Math.sin(now / 900) * 0.004;
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.figure?.dispose();
    this.renderer.dispose();
  }
}
