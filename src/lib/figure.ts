import * as THREE from "three";
import type { ClothingItem } from "./wardrobe";
import { slotOf } from "./styling";
import type { FigureLook } from "./figure-look";

/**
 * The Today's fit character: a small 3D figure dressed from the person's own garments.
 * The shapes are sculpted ahead of time (scripts/figure) and chosen by category. The front is
 * painted with the real cutout and the rest takes its main colour, because only the front has
 * been photographed. Drawn like an illustration: three flat tones, ink outlines, a drawn face.
 * Built for old phones: no shadow maps, no post-processing, small files.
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

const REPEATS = ["Striped", "Checked", "Plaid", "Floral", "Camo", "Textured"];
/** Garment category to sculpted shape. Anything not listed is only named, never drawn. */
const SHAPES: Record<string, string> = {
  "T-Shirts": "tee",
  Tops: "tee",
  Polos: "polo",
  Shirts: "shirt",
  Sweaters: "sweater",
  Hoodies: "hoodie",
  Jackets: "jacket",
  Coats: "coat",
  Jeans: "jeans",
  Trousers: "trousers",
  Shorts: "shorts",
  Skirts: "skirt",
  Dresses: "dress",
  "Ethnic wear": "kurta",
  Sneakers: "sneakers",
  Boots: "boots",
  Shoes: "shoes",
  "Formal shoes": "shoes",
  Sandals: "sandals",
  Caps: "cap",
  Sunglasses: "sunglasses",
  Bags: "bag",
  Watches: "watch",
  Bracelets: "watch",
  Necklaces: "necklace",
  Belts: "belt",
};
/** Where the garment photo sits on each shape: half-width, bottom and top. */
const PRINT: Record<string, [half: number, bottom: number, top: number]> = {
  tee: [0.19, 0.67, 1.25],
  polo: [0.19, 0.67, 1.25],
  shirt: [0.19, 0.655, 1.25],
  sweater: [0.2, 0.68, 1.25],
  hoodie: [0.2, 0.68, 1.27],
  jacket: [0.22, 0.69, 1.26],
  coat: [0.26, 0.385, 1.26],
  jeans: [0.19, 0.06, 0.89],
  trousers: [0.185, 0.066, 0.89],
  shorts: [0.2, 0.44, 0.89],
  skirt: [0.25, 0.44, 0.89],
  dress: [0.28, 0.4, 1.25],
  kurta: [0.22, 0.43, 1.26],
};

type Piece = { paint: string; geometry: THREE.BufferGeometry };
const loaded = new Map<string, Promise<Piece[]>>();

/** Reads a shape made by scripts/figure/build.ts. Kept in memory: there are only a few dozen. */
function loadShape(name: string): Promise<Piece[]> {
  let shape = loaded.get(name);
  if (!shape) {
    shape = fetch(`/figure/${name}.bin`).then(async (response) => {
      if (!response.ok) throw new Error(`Shape ${name}: ${response.status}`);
      const buffer = await response.arrayBuffer();
      const size = new DataView(buffer).getUint32(0, true);
      const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size))) as {
        paint: string;
        points: number;
        indices: number;
        position: number;
        normal: number;
        index: number;
      }[];
      const base = 4 + size;
      return header.map((h) => {
        const geometry = new THREE.BufferGeometry();
        const position = new Int16Array(buffer, base + h.position, h.points * 4);
        const normal = new Int8Array(buffer, base + h.normal, h.points * 4);
        geometry.setAttribute("position", new THREE.BufferAttribute(position, 4, true));
        geometry.setAttribute("shape", new THREE.BufferAttribute(normal, 4, true));
        geometry.setIndex(
          new THREE.BufferAttribute(new Uint16Array(buffer, base + h.index, h.indices), 1),
        );
        return { paint: h.paint, geometry };
      });
    });
    loaded.set(name, shape);
    shape.catch(() => loaded.delete(name)); // Try again next time.
  }
  return shape;
}

const VERTEX = `
  attribute vec4 shape;
  uniform float uInk;
  uniform float uSlim;
  varying vec3 vNormal;
  varying vec3 vPoint;
  varying float vOpen;
  void main() {
    vec3 point = position * 2.2;
    // A full skirt is pressed in under a long coat.
    point.xz *= 1.0 - uSlim * smoothstep(0.86, 0.6, point.y);
    vNormal = normalize(mat3(modelMatrix) * shape.xyz);
    vOpen = shape.w;
    vPoint = point;
    vec4 view = modelViewMatrix * vec4(point, 1.0);
    if (uInk > 0.0) {
      vec3 n = normalize(normalMatrix * shape.xyz);
      view.xyz += n * uInk * -view.z;
    }
    gl_Position = projectionMatrix * view;
  }`;

const FRAGMENT = `
  precision highp float;
  uniform vec3 uColor;
  uniform float uInk;
  uniform float uSoft;
  uniform float uCap;
  uniform float uTuck;
  uniform float uTrim;
  uniform float uUnder;
  uniform float uSkin;
  uniform vec4 uPrint;
  uniform sampler2D uMap;
  uniform sampler2D uFace;
  varying vec3 vNormal;
  varying vec3 vPoint;
  varying float vOpen;
  const vec3 LIGHT = vec3(-0.42, 0.62, 0.66);
  void main() {
    // Hair is hidden under a cap.
    if (uCap > 0.0 && vPoint.y > 1.63 + vPoint.z * 0.12) discard;
    // Boot shafts disappear inside long trousers.
    if (vPoint.y > uTrim) discard;
    // Sleeves under a jacket would push through it.
    if (abs(vPoint.x) > uUnder) discard;
    // A top is tucked into a skirt.
    if (vPoint.y < uTuck && abs(vPoint.x) < 0.212) discard;
    vec3 base = uColor;
    if (uPrint.x > 0.0 && (uPrint.w > 0.5 || vPoint.z > 0.0)) {
      float u = vPoint.x / uPrint.x * 0.5 + 0.5;
      float v = (vPoint.y - uPrint.y) / (uPrint.z - uPrint.y);
      // Stripes and checks carry on along the sleeves. A single print stays on the chest.
      if (uPrint.w > 0.5) u = 1.0 - abs(1.0 - mod(u, 2.0));
      float inside = step(0.0, u) * step(u, 1.0);
      base = mix(base, texture2D(uMap, vec2(clamp(u, 0.01, 0.99), clamp(v, 0.01, 0.99))).rgb, inside);
    }
    float light = dot(base, vec3(0.2126, 0.7152, 0.0722));
    if (uInk > 0.0) {
      gl_FragColor = vec4(mix(base * 0.22, vec3(0.012, 0.008, 0.02), 0.55), 1.0);
    } else {
      vec3 n = normalize(vNormal);
      float lit = dot(n, normalize(LIGHT)) * 0.5 + 0.5;
      lit = lit * mix(0.5, 1.0, vOpen) + (vOpen - 1.0) * 0.12;
      // Three flat tones with a thin blend between them, so edges stay clean.
      float mid = smoothstep(0.5 - uSoft, 0.5 + uSoft, lit);
      float deep = smoothstep(0.27 - uSoft, 0.27 + uSoft, lit);
      float high = smoothstep(0.875 - uSoft, 0.875 + uSoft, lit);
      vec3 cool = mix(vec3(0.5, 0.46, 0.66), vec3(0.76, 0.42, 0.36), uSkin);
      vec3 shade = base * cool + vec3(0.006, 0.004, 0.016);
      vec3 dark = shade * mix(vec3(0.52, 0.5, 0.62), vec3(0.62, 0.46, 0.5), uSkin);
      vec3 color = mix(dark, mix(shade, base, mid), deep);
      color = mix(color, base * 1.12 + 0.02 * (1.0 - light), high * (1.0 - uSkin * 0.6));
      // A cool light from behind lifts dark clothes off a dark screen.
      float rim = smoothstep(0.55, 0.62, 1.0 - abs(n.z)) * step(0.15, n.x) * step(0.45, vOpen);
      color += rim * vec3(0.05, 0.065, 0.1) * (1.0 - uSkin * 0.5);
      if (uSkin > 0.5 && vPoint.y > 1.27 && vPoint.z > 0.05) {
        vec2 f = vec2(vPoint.x / 0.4 + 0.5, (vPoint.y - 1.3) / 0.4);
        if (f.x > 0.0 && f.x < 1.0 && f.y > 0.0 && f.y < 1.0) {
          vec4 face = texture2D(uFace, f);
          color = mix(color, face.rgb, face.a);
        }
      }
      gl_FragColor = vec4(color, 1.0);
    }
    #include <colorspace_fragment>
  }`;

/** The face is drawn, not sculpted, so that it stays crisp and readable at a small size. */
function drawFace(look: FigureLook, closed: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const c = canvas.getContext("2d")!;
  const skin = new THREE.Color(look.skin);
  const tone = (r: number, g: number, b: number) =>
    `#${skin
      .clone()
      .multiply(new THREE.Color(r, g, b))
      .getHexString()}`;
  const ink = "#1c1418";
  c.lineCap = "round";
  c.lineJoin = "round";
  // Warm cheeks
  for (const s of [-1, 1]) {
    const x = 256 + s * 142;
    const blush = c.createRadialGradient(x, 322, 4, x, 322, 42);
    const warm = tone(1.05, 0.42, 0.4);
    blush.addColorStop(0, `${warm}80`);
    blush.addColorStop(1, `${warm}00`);
    c.fillStyle = blush;
    c.fillRect(x - 46, 276, 92, 92);
  }
  for (const s of [-1, 1]) {
    c.save();
    c.translate(256 + s * 108, 268);
    c.scale(s * 1.2, 1.24); // +x now points to the outer corner
    if (closed) {
      c.strokeStyle = ink;
      c.lineWidth = 9;
      c.beginPath();
      c.moveTo(-42, 6);
      c.quadraticCurveTo(2, 34, 46, 2);
      c.stroke();
    } else {
      const shape = () => {
        c.beginPath();
        c.moveTo(-41, 6);
        c.quadraticCurveTo(-30, -38, 6, -42);
        c.quadraticCurveTo(40, -40, 47, -8);
        c.quadraticCurveTo(44, 34, 8, 42);
        c.quadraticCurveTo(-28, 40, -41, 6);
        c.closePath();
      };
      c.save();
      shape();
      c.fillStyle = "#fbf6f0";
      c.fill();
      c.clip();
      const iris = c.createLinearGradient(0, -36, 0, 40);
      iris.addColorStop(0, "#2a1712");
      iris.addColorStop(0.5, "#6b3d22");
      iris.addColorStop(1, "#c07a3c");
      c.fillStyle = iris;
      c.beginPath();
      c.ellipse(1, 0, 29, 39, 0, 0, 7);
      c.fill();
      c.lineWidth = 5;
      c.strokeStyle = "#24130f";
      c.stroke();
      c.fillStyle = "#140b0b";
      c.beginPath();
      c.ellipse(1, -2, 12, 18, 0, 0, 7);
      c.fill();
      // Shadow of the upper lid
      c.fillStyle = "rgba(30,14,24,.42)";
      c.beginPath();
      c.ellipse(2, -46, 58, 23, 0, 0, 7);
      c.fill();
      c.restore();
      // Both catchlights sit on the same side, as they would under one lamp.
      c.fillStyle = "#fff";
      c.beginPath();
      c.ellipse(1 - s * 10, -14, 9.5, 11.5, 0, 0, 7);
      c.fill();
      c.beginPath();
      c.ellipse(1 + s * 11, 17, 5, 6, 0, 0, 7);
      c.fill();
      // Upper lashes thicken outwards
      c.fillStyle = ink;
      c.beginPath();
      c.moveTo(-45, 8);
      c.quadraticCurveTo(-34, -44, 6, -49);
      c.quadraticCurveTo(42, -49, 58, -14);
      c.quadraticCurveTo(48, -20, 45, -8);
      c.quadraticCurveTo(38, -36, 6, -37);
      c.quadraticCurveTo(-26, -34, -45, 8);
      c.fill();
      c.strokeStyle = tone(0.4, 0.24, 0.24);
      c.lineWidth = 4;
      c.beginPath();
      c.moveTo(-18, 38);
      c.quadraticCurveTo(10, 48, 34, 30);
      c.stroke();
    }
    // Brow
    c.fillStyle = look.hair === "none" ? "#3a2a24" : look.hairColor;
    c.beginPath();
    c.moveTo(-44, -66);
    c.quadraticCurveTo(2, -92, 54, -70);
    c.quadraticCurveTo(4, -80, -42, -54);
    c.closePath();
    c.fill();
    c.restore();
  }
  // Nose shadow and mouth
  c.fillStyle = tone(0.62, 0.36, 0.34);
  c.beginPath();
  c.ellipse(262, 334, 8, 4.5, 0.2, 0, 7);
  c.fill();
  c.strokeStyle = tone(0.34, 0.12, 0.13);
  c.lineWidth = 6.5;
  c.beginPath();
  c.moveTo(231, 391);
  c.quadraticCurveTo(258, 405, 287, 387);
  c.stroke();
  c.strokeStyle = tone(0.7, 0.45, 0.42);
  c.lineWidth = 5;
  c.beginPath();
  c.moveTo(246, 415);
  c.quadraticCurveTo(258, 419, 270, 414);
  c.stroke();
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

type Paint = { color: THREE.Color; print?: { map: THREE.Texture; area: THREE.Vector4 } };
const shade = (color: THREE.Color, by: number) => {
  const hsl = { h: 0, s: 0, l: 0 };
  color.getHSL(hsl);
  // Light cloth gets a darker trim and near-black cloth a lighter one, so seams stay visible.
  const l = hsl.l < 0.16 ? hsl.l + 0.055 : hsl.l * by;
  return new THREE.Color().setHSL(hsl.h, hsl.s, l);
};

export type Figure = {
  root: THREE.Group;
  blink: (closed: boolean) => void;
  dispose: () => void;
};

export async function buildFigure(
  garments: { item: Garment; fabric: Fabric }[],
  look: FigureLook,
): Promise<Figure> {
  const slots = new Set(garments.map((g) => slotOf(g.item.category)));
  const wearing = garments.map((g) => ({ ...g, shape: SHAPES[g.item.category] }));
  const full = slots.has("full");
  const ethnic = garments.some((g) => g.item.category === "Ethnic wear");
  const names = ["body"];
  // Nothing is invented for a missing garment: the figure shows a plain undersuit there.
  if (!slots.has("top") && !full) names.push("under-top");
  if (!slots.has("bottom") && (!full || ethnic)) names.push("under-bottom");
  if (look.hair !== "none") names.push(`hair-${look.hair}`);
  const shapes = await Promise.all([
    ...names.map(async (name) => ({ name, garment: undefined, pieces: await loadShape(name) })),
    ...wearing
      .filter((g) => g.shape)
      .map(async (g) => ({ name: g.shape!, garment: g, pieces: await loadShape(g.shape!) })),
  ]);

  const root = new THREE.Group();
  const owned: { dispose: () => void }[] = [];
  const faces = [drawFace(look, false), drawFace(look, true)] as const;
  const blank = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  blank.needsUpdate = true;
  owned.push(...faces, blank);
  const uFace = { value: faces[0] as THREE.Texture };
  const tucked = garments.some((g) => g.item.category === "Skirts");
  const coat = garments.some((g) => g.item.category === "Coats");
  const longLegs = garments.some((g) => ["Jeans", "Trousers"].includes(g.item.category));
  const closedShoes = garments.some(
    (g) => slotOf(g.item.category) === "shoes" && g.item.category !== "Sandals",
  );
  const capped = garments.some((g) => g.item.category === "Caps");

  for (const { name, garment, pieces } of shapes) {
    const slot = garment && slotOf(garment.item.category);
    const isHair = name.startsWith("hair");
    const main = new THREE.Color(
      isHair
        ? look.hairColor
        : garment
          ? garment.fabric.color
          : name === "body"
            ? look.skin
            : UNDER,
    );
    let print: Paint["print"];
    const area = PRINT[name];
    if (garment?.fabric.front && area) {
      const map = new THREE.CanvasTexture(garment.fabric.front);
      map.colorSpace = THREE.SRGBColorSpace;
      owned.push(map);
      const repeats = REPEATS.includes(garment.item.pattern ?? "");
      print = { map, area: new THREE.Vector4(...area, repeats ? 1 : 0) };
    }
    for (const [index, { paint, geometry }] of pieces.entries()) {
      if (name === "body" && index === FOOT && closedShoes) continue;
      const color =
        paint === "trim"
          ? shade(main, 0.8)
          : paint === "light"
            ? new THREE.Color("#f1ece2")
            : paint === "dark"
              ? new THREE.Color("#26211f")
              : paint === "metal"
                ? new THREE.Color("#c3b89f")
                : main;
      const skin = name === "body" ? 1 : 0;
      const uniforms = {
        uColor: { value: color },
        uSoft: { value: look.pixel ? 0.001 : 0.012 },
        uCap: { value: isHair && capped ? 1 : 0 },
        uTuck: { value: tucked && slot === "top" ? 0.845 : -1 },
        uSlim: { value: coat && ["dress", "skirt"].includes(name) ? 0.3 : 0 },
        uTrim: { value: name === "boots" && longLegs ? 0.13 : 9 },
        uUnder: { value: slots.has("outer") && slot === "top" ? 0.16 : 9 },
        uSkin: { value: skin },
        uPrint: { value: paint === "main" && print ? print.area : new THREE.Vector4() },
        uMap: { value: print?.map ?? blank },
        uFace,
      };
      for (const ink of [0, INK]) {
        const material = new THREE.ShaderMaterial({
          vertexShader: VERTEX,
          fragmentShader: FRAGMENT,
          uniforms: { ...uniforms, uInk: { value: ink } },
          side: ink ? THREE.BackSide : capped && isHair ? THREE.DoubleSide : THREE.FrontSide,
        });
        owned.push(material);
        const mesh = new THREE.Mesh(geometry, material);
        mesh.frustumCulled = false; // Points are scaled in the shader, so bounds would be wrong.
        root.add(mesh);
      }
    }
  }

  const spot = new THREE.Mesh(
    new THREE.CircleGeometry(0.3, 40),
    new THREE.MeshBasicMaterial({ color: "#140d1c", transparent: true, opacity: 0.34 }),
  );
  spot.rotation.x = -Math.PI / 2;
  spot.position.y = -0.004;
  spot.scale.set(1, 0.8, 1);
  owned.push(spot.geometry, spot.material);
  root.add(spot);
  return {
    root,
    blink: (closed) => {
      uFace.value = faces[closed ? 1 : 0];
    },
    dispose: () => owned.forEach((o) => o.dispose()),
  };
}
const UNDER = "#cfc8bd";
const INK = 0.00125;
/** The bare feet are the fourth piece of the body file. */
const FOOT = 3;

/** Runs the figure on a canvas. Slow turning, capped frame rate, still while hidden. */
export class FigureStage {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(20, 1, 0.5, 30);
  private figure: Figure | null = null;
  private frame = 0;
  private last = 0;
  private clock = 0;
  private request = 0;
  private observer: ResizeObserver;
  private held = false;
  private angle = 0.42;
  private readonly still = matchMedia("(prefers-reduced-motion: reduce)").matches;

  constructor(
    private canvas: HTMLCanvasElement,
    private pixel: boolean,
    private onFail: () => void,
  ) {
    // Smooth edges come from drawing at double size. Built-in smoothing leaves pinholes between
    // triangles and would blur the pixel style.
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false });
    canvas.addEventListener("webglcontextlost", onFail);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas.parentElement!);
    this.frame = requestAnimationFrame(this.tick);
  }

  async dress(garments: { item: Garment; fabric: Fabric }[], look: FigureLook) {
    const request = ++this.request;
    try {
      const next = await buildFigure(garments, look);
      // A newer outfit, or leaving the page, wins over a slow download.
      if (request !== this.request) return next.dispose();
      if (this.figure) {
        this.scene.remove(this.figure.root);
        this.figure.dispose();
      }
      this.figure = next;
      this.scene.add(next.root);
      this.resize();
    } catch {
      if (request === this.request && !this.figure) this.onFail();
    }
  }

  turn(radians: number) {
    this.angle += radians;
    if (this.still) this.draw();
  }
  hold(held: boolean) {
    this.held = held;
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas.parentElement!;
    if (!w || !h) return;
    this.renderer.setPixelRatio(this.pixel ? 260 / h : 2);
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    // Fit the whole figure, on narrow screens too.
    const distance = Math.max(2.12, 0.98 / this.camera.aspect) / 2 / Math.tan(Math.PI / 18);
    this.camera.position.set(0, 1.32, distance);
    this.camera.lookAt(0, 0.955, 0);
    this.camera.updateProjectionMatrix();
    this.draw();
  }

  private tick = (now: number) => {
    this.frame = requestAnimationFrame(this.tick);
    const elapsed = now - this.last;
    if (this.still || elapsed < 32) return;
    this.last = now;
    this.clock += Math.min(elapsed, 100);
    // Lingers a little on the front, where the clothes are.
    if (!this.held)
      this.angle += Math.min(elapsed, 100) * (0.00046 - 0.00016 * Math.cos(this.angle));
    this.draw();
  };

  private draw() {
    if (!this.figure) return;
    this.figure.root.rotation.y = this.angle;
    this.figure.root.scale.y = 1 + Math.sin(this.clock / 850) * 0.0035;
    this.figure.blink(this.clock % 4300 > 4170);
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.request++;
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.figure?.dispose();
    this.renderer.dispose();
  }
}
