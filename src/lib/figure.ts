import * as THREE from "three";
import {
  CUT_REACH,
  CUT_STEPS,
  LEGS_BY,
  PRINT,
  shapeOf,
  TRUNK_BY,
  type Fabric,
  type Garment,
} from "./figure-fabric";
import { slotOf } from "./styling";
import { FACE_PARTS, type FaceShape, type FigureLook } from "./figure-look";

/**
 * The Today's fit character: a small 3D figure dressed from the person's own garments.
 * The shapes are sculpted ahead of time (scripts/figure) and chosen by category. The front is
 * painted with the real cutout, and its cloth continues over the sleeves and the back (see
 * figure-fabric.ts). Drawn like an illustration: three flat tones, ink outlines, a drawn face.
 * Built for old phones: no shadow maps, no post-processing, small files.
 */

const HEAD_BY = 0.84;
const HEAD_PIECES = ["cap", "sunglasses", "hair", "beard", "glasses"];

/** How the cloth of each shape is drawn: 1 jersey, 2 denim, 3 knit, 4 shirting, 5 wool. */
const CLOTH: Record<string, number> = {
  tee: 1,
  polo: 1,
  hoodie: 1,
  jeans: 2,
  sweater: 3,
  shirt: 4,
  kurta: 4,
  tank: 1,
  scoop: 1,
  slip: 4,
  gown: 4,
  dress: 4,
  skirt: 4,
  trousers: 5,
  shorts: 5,
  jacket: 5,
  coat: 5,
};
/** Seam layouts, matched in the fragment shader. */
const SEAMS: Record<string, number> = {
  tee: 1,
  polo: 1,
  shirt: 2,
  sweater: 3,
  hoodie: 3,
  jacket: 4,
  coat: 5,
  jeans: 6,
  trousers: 7,
  shorts: 8,
  kurta: 2,
};

type Piece = { paint: string; geometry: THREE.BufferGeometry };
const loaded = new Map<string, Promise<Piece[]>>();

/** Reads a shape made by scripts/figure/build.ts. Kept in memory: there are only a few dozen. */
function loadShape(name: string): Promise<Piece[]> {
  let shape = loaded.get(name);
  if (!shape) {
    shape = fetch(`${import.meta.env.BASE_URL}figure/${name}.bin`).then(async (response) => {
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
  uniform float uBack;
  uniform float uHead;
  uniform vec3 uShape;
  uniform float uLong;
  uniform float uFlare;
  uniform vec2 uBuild;
  uniform float uLimbs;
  uniform vec3 uLegs;
  varying vec3 vNormal;
  varying vec3 vPoint;
  varying float vOpen;
  float ramp(float a, float b, float v) { return clamp((v - a) / (b - a), 0.0, 1.0); }
  float stretch(float y) {
    return y + ${LEGS_BY} * ramp(0.13, 0.68, y) + ${TRUNK_BY} * ramp(0.72, 1.2, y);
  }
  float bump(float v, float middle, float width) {
    float t = (v - middle) / width;
    return exp(-t * t);
  }
  /**
   * Gives the shared shapes a man's or a woman's build. Body and clothes move together, so every
   * piece fits both.
   */
  vec3 build(vec3 p) {
    float side = p.x < 0.0 ? -1.0 : 1.0;
    float x = abs(p.x);
    float y = p.y;
    float z = p.z;
    // Trouser legs as wide as the real ones, at the thigh, the knee and the hem. Each leg grows
    // around its own middle and stops where the two meet.
    float legs = y > 0.4 ? mix(uLegs.y, uLegs.x, ramp(0.4, 0.62, y)) : mix(uLegs.z, uLegs.y, ramp(0.06, 0.4, y));
    // The shape's folds at the knee would grow into a bulge.
    legs *= 1.0 - 0.16 * clamp(uLegs.z - 1.0, 0.0, 1.0) * bump(y, 0.4, 0.07);
    legs = mix(legs, 1.0, smoothstep(0.59, 0.76, y));
    vec2 bare = vec2(x, z);
    vec2 leg = vec2(0.1, -0.012);
    // Less from front to back, or the hem would flare out behind the heels.
    bare = leg + (bare - leg) * vec2(legs, mix(1.0, legs, 0.55));
    x = max(min(x, 0.004), bare.x);
    z = bare.y;
    float f = uBuild.x;
    float m = uBuild.y;
    // How much of this point belongs to an arm
    float inner = 0.15 + 0.2 * clamp(1.1 - y, 0.0, 0.35);
    float arm = smoothstep(inner, inner + 0.055, x) * smoothstep(0.52, 0.6, y) * (1.0 - smoothstep(1.16, 1.24, y));
    float wide = 1.0
      + f * (-0.15 * bump(y, 0.945, 0.1) + 0.075 * bump(y, 0.73, 0.12) - 0.085 * smoothstep(1.0, 1.14, y))
      + m * (0.09 * smoothstep(0.94, 1.1, y) - 0.035 * bump(y, 0.74, 0.12));
    float deep = 1.0 - f * 0.1 * bump(y, 0.95, 0.1) + m * 0.05 * bump(y, 1.07, 0.12);
    // Arms keep their shape and move with the shoulder.
    float down = clamp(1.15 - y, 0.0, 0.5);
    float low = clamp(0.94 - y, 0.0, 0.25);
    vec2 bone = vec2(0.178 + min(down, 0.21) * 0.324 + low * 0.213, -0.005 - min(down, 0.21) * 0.071 + low * 0.266);
    float thick = 1.0 - f * 0.12 + m * 0.13;
    vec2 limb = bone + (vec2(x, z) - bone) * thick + vec2((-0.019 + 0.02 * smoothstep(1.0, 0.72, y)) * f + 0.021 * m, 0.0);
    vec2 trunk = vec2(x * wide, z * deep);
    // Bust and seat
    trunk.y += f * (0.034 * bump(x, 0.062, 0.05) * bump(y, 1.045, 0.055) * smoothstep(0.0, 0.07, z)
      - 0.014 * bump(x, 0.07, 0.06) * bump(y, 0.74, 0.07) * smoothstep(0.0, -0.06, z));
    vec2 q = mix(trunk, limb, arm);
    // Calves and ankles
    float shin = (1.0 - smoothstep(0.42, 0.62, y)) * smoothstep(0.0, 0.05, x) * uLimbs;
    q = mix(q, vec2(0.1, 0.0) + (q - vec2(0.1, 0.0)) * (1.0 - f * 0.1 + m * 0.04), shin);
    // Neck, then the jaw
    float neck = bump(y, 1.27, 0.05) * (1.0 - smoothstep(0.1, 0.16, x));
    q *= 1.0 + neck * (m * 0.12 - f * 0.1);
    q.x *= 1.0 + uHead * bump(y, 1.4, 0.06) * (m * 0.05 - f * 0.05);
    if (uHead > 0.5) {
      // The person's own face: its width, its jaw and the length of its chin
      q.x *= 1.0 + uShape.x * 0.1 * smoothstep(1.3, 1.42, y) * (1.0 - 0.7 * smoothstep(1.55, 1.75, y));
      q.x *= 1.0 + uShape.y * 0.15 * bump(y, 1.365, 0.065);
      y -= uShape.z * 0.028 * smoothstep(1.43, 1.33, y) * smoothstep(-0.02, 0.07, z) * smoothstep(1.24, 1.3, y);
    }
    return vec3(q.x * side, y, q.y);
  }
  void main() {
    vec3 point = position * 2.2;
    // A full skirt is pressed in under a long coat.
    point.xz *= 1.0 - uSlim * smoothstep(0.86, 0.6, point.y);
    // The surface turns with the build: compare the movement of three neighbouring points.
    vec3 built = build(point);
    vec3 bx = build(point + vec3(0.004, 0.0, 0.0)) - built;
    vec3 by = build(point + vec3(0.0, 0.004, 0.0)) - built;
    vec3 bz = build(point + vec3(0.0, 0.0, 0.004)) - built;
    vec3 facing = normalize(cross(by, bz) * shape.x + cross(bz, bx) * shape.y + cross(bx, by) * shape.z);
    vNormal = normalize(mat3(modelMatrix) * facing);
    vOpen = shape.w;
    vPoint = point;
    point = built;
    // A full skirt spreads from the waist to the hem.
    point.xz *= 1.0 + uFlare * smoothstep(0.88, 0.45, point.y);
    // A lengthened skirt clears the hips, which it now passes higher up.
    point.xz *= 1.0 + 0.16 * uLong * smoothstep(0.87, 0.77, point.y);
    point.y -= max(0.0, 0.84 - point.y) * uLong;
    if (uHead > 0.5) {
      // The neck keeps its width, so the head still sits on it.
      point.xz *= mix(1.0, ${HEAD_BY}, smoothstep(1.2, 1.3, point.y));
      point.y = stretch(1.25) + (point.y - 1.25) * ${HEAD_BY};
    } else {
      point.y = stretch(point.y);
    }
    vec4 view = modelViewMatrix * vec4(point, 1.0);
    if (uInk > 0.0) {
      vec3 n = normalize(normalMatrix * facing);
      view.xyz += n * uInk * -view.z;
      // Set back a little, or specks of outline show through shallow folds.
      view.xyz *= 1.0 + uBack / -view.z;
    }
    gl_Position = projectionMatrix * view;
  }`;

const FRAGMENT = `
  precision highp float;
  #define CUT_STEPS ${CUT_STEPS}
  uniform vec3 uColor;
  uniform float uInk;
  uniform float uSoft;
  uniform float uCap;
  uniform float uTuck;
  uniform float uTrim;
  uniform vec3 uOver;
  uniform vec3 uBehind;
  uniform float uCalf;
  uniform float uHeel;
  uniform float uUnder;
  uniform float uSkin;
  uniform float uCloth;
  uniform float uSeams;
  uniform float uRib;
  uniform vec4 uPrint;
  uniform float uSleeve;
  uniform float uCut;
  uniform float uFront[CUT_STEPS];
  uniform float uRear[CUT_STEPS];
  uniform sampler2D uMap;
  uniform sampler2D uFace;
  uniform vec4 uStubble;
  varying vec3 vNormal;
  varying vec3 vPoint;
  varying float vOpen;
  const vec3 LIGHT = vec3(-0.42, 0.62, 0.66);

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float grain(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
               mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y) - 0.5;
  }
  /** A regular pattern that fades out before it gets too small to draw cleanly. */
  float weave(float phase) {
    return sin(phase) * (1.0 - smoothstep(1.0, 2.4, fwidth(phase)));
  }
  float line(float d, float width) {
    float edge = max(fwidth(d), 0.0005);
    return 1.0 - smoothstep(width - edge * 0.5, width + edge, abs(d));
  }
  float stitches(float d, float along) {
    return line(d, 0.0011) * smoothstep(-0.5, 0.0, sin(along * 420.0));
  }
  float between(float a, float b, float v) { return step(a, v) * step(v, b); }

  /** Length along the forearm, or along the upper arm, in metres. */
  float foreArm(vec3 p) { return dot(p - vec3(0.246, 0.94, -0.02), vec3(0.2018, -0.9484, 0.2522)); }
  float upperArm(vec3 p) { return dot(p - vec3(0.178, 1.15, -0.005), vec3(0.3075, -0.9496, -0.0678)); }

  /** Where a sleeve begins: negative on the body, positive on the arm. */
  float onSleeve(vec3 p) {
    float ax = abs(p.x);
    return min(ax - 0.157 - (1.2 - p.y) * 0.05 - max(0.0, 1.11 - p.y) * 0.3, p.y - 0.6);
  }
  float mirrored(float v) { return clamp(1.0 - abs(1.0 - mod(v, 2.0)), 0.01, 0.99); }
  /** Half sideways distance, half angle: pictures look flat in front and still wrap the sides. */
  float wrap(float across, float deep) {
    float turn = atan(across, abs(deep) + 0.0001);
    return mix(sin(turn), turn / 1.5708, 0.5);
  }
  vec3 garment(vec3 p) {
    float ax = abs(p.x);
    float side = p.x < 0.0 ? -1.0 : 1.0;
    float v = (p.y - uPrint.y) / (uPrint.z - uPrint.y);
    float u = wrap(ax, p.z * 1.3);
    if (uPrint.w > 1.5) {
      // Each trouser leg is wrapped on its own.
      float leg = (0.095 + 0.085 * wrap(ax - 0.095, p.z)) / uPrint.x;
      u = mix(u, leg, smoothstep(0.74, 0.64, p.y));
    }
    u = clamp(0.5 + 0.5 * side * u, 0.01, 0.99);
    v = clamp(v, 0.01, 0.99);
    vec3 front = texture2D(uMap, vec2(u * 0.5, v)).rgb;
    vec3 back = texture2D(uMap, vec2(0.5 + u * 0.5, v)).rgb;
    vec3 cloth = mix(back, front, smoothstep(-0.02, 0.02, p.z));
    float sleeve = uPrint.w > 1.5 ? 0.0 : smoothstep(-0.003, 0.003, onSleeve(p));
    if (sleeve > 0.0) {
      float along = p.y > 0.94 ? upperArm(vec3(ax, p.yz)) : 0.221 + foreArm(vec3(ax, p.yz));
      vec3 q = vec3(ax, p.yz) - vec3(0.178, 1.15, -0.005) - vec3(0.3075, -0.9496, -0.0678) * min(along, 0.221);
      float turn = atan(q.x + q.y * 0.3, q.z) * 0.065;
      vec2 at = vec2(mirrored(0.5 + side * turn / (uPrint.x * 1.64)), mirrored((1.12 - along - uPrint.y) / (uPrint.z - uPrint.y)));
      cloth = mix(cloth, texture2D(uMap, vec2(0.5 + at.x * 0.5, at.y)).rgb, sleeve);
    }
    return cloth;
  }
  /** Height where the cloth ends at this distance from the middle. */
  float neckline(float ax, float z) {
    float at = clamp(ax / ${CUT_REACH} * float(CUT_STEPS) - 0.5, 0.0, float(CUT_STEPS) - 1.001);
    int i = int(at);
    float front = mix(uFront[i], uFront[i + 1], fract(at));
    float rear = mix(uRear[i], uRear[i + 1], fract(at));
    return mix(rear, front, smoothstep(-0.03, 0.03, z));
  }

  /** Seams in x, topstitching in y. */
  vec2 seams(vec3 p) {
    float ax = abs(p.x);
    float front = step(0.0, p.z);
    float seam = 0.0;
    float stitch = 0.0;
    if (uSeams < 5.5) {
      // Armholes
      if (uSeams != 5.0 || p.y > 1.0)
        seam = line(ax - 0.157 - (1.2 - p.y) * 0.05 - max(0.0, 1.11 - p.y) * 0.3, 0.0016) * between(1.05, 1.24, p.y);
      if (uSeams < 1.5) {
        stitch = stitches(p.y - 0.69 + 0.07 * abs(p.z), atan(p.x, p.z) * 0.16) * step(ax, 0.19);
        stitch += stitches(upperArm(p) - 0.143, p.z) * step(0.16, ax) * step(0.9, p.y);
      } else if (uSeams < 2.5) {
        seam += line(p.y - 1.17 + ax * 0.12, 0.0013) * (1.0 - front) * step(ax, 0.155); // Yoke
      } else if (uSeams < 4.5 && uSeams > 3.5) {
        float d = abs(ax - 0.115 - (p.y - 0.85) * 0.18);
        seam += line(d, 0.0022) * front * between(0.79, 0.9, p.y); // Slanted pockets
      } else if (uSeams > 4.5) {
        seam += line(p.x, 0.0014) * (1.0 - front) * step(p.y, 1.2);
        stitch = stitches(p.y - 0.385, atan(p.x, p.z) * 0.2);
      }
    } else {
      float side = line(p.z + 0.004, 0.0014) * step(0.1, ax) * step(p.y, 0.85);
      seam = side;
      if (uSeams < 6.5) {
        seam += line(p.x, 0.0014) * step(0.63, p.y) * step(p.y, 0.85);
        float scoop = length(vec2((ax - 0.155) / 0.082, (p.y - 0.856) / 0.058)) - 1.0;
        float in1 = front * step(p.y, 0.85) * step(ax, 0.16);
        seam += line(scoop * 0.06, 0.0015) * in1;
        stitch = stitches(scoop * 0.06 - 0.0065, ax + p.y) * in1;
        // Fly
        float fly = p.y > 0.735 ? p.x - 0.03 : length(vec2(p.x, p.y - 0.735)) - 0.03;
        stitch += stitches(fly, p.y) * front * step(0.0, p.x) * between(0.7, 0.85, p.y);
        // Back pockets and yoke
        float yoke = p.y - 0.815 - ax * 0.12;
        stitch += stitches(yoke, ax) * (1.0 - front);
        vec2 b = vec2(abs(ax - 0.083) - 0.036, abs(p.y - 0.69) - 0.04);
        float pocket = max(b.x, max(b.y, (0.653 + abs(ax - 0.083) * 0.45) - p.y));
        stitch += (stitches(pocket, ax + p.y) + line(pocket - 0.004, 0.0012)) * (1.0 - front);
        stitch += stitches(p.y - 0.068, atan(ax - 0.103, p.z) * 0.07);
      } else {
        float slit = ax - 0.118 - (0.85 - p.y) * 0.3;
        seam += line(slit, 0.0016) * front * between(0.76, 0.85, p.y);
        seam += line(p.x, 0.0014) * step(0.63, p.y) * step(p.y, 0.855);
        if (uSeams > 7.5) stitch = stitches(p.y - 0.455, atan(ax - 0.1, p.z) * 0.09);
      }
    }
    return clamp(vec2(seam, stitch), 0.0, 1.0);
  }

  /** How much lighter or darker the cloth is at this point. */
  float cloth(vec3 p, vec3 n) {
    // Threads run around the body and down the limb.
    float u = abs(n.z) > abs(n.x) ? p.x : p.z;
    vec2 q = vec2(u, p.y);
    if (uCloth < 1.5) return grain(q * vec2(330.0, 420.0)) * 0.05;
    if (uCloth < 2.5) {
      float worn = exp(-pow((abs(p.x) - 0.095) / 0.042, 2.0)) * smoothstep(-0.01, 0.05, p.z)
        * smoothstep(0.16, 0.34, p.y) * smoothstep(0.78, 0.6, p.y);
      return weave((u + p.y * 0.8) * 760.0) * 0.045 + grain(q * vec2(420.0, 46.0)) * 0.11 + worn * 0.17 - 0.03;
    }
    if (uCloth < 3.5) {
      float column = u * 230.0;
      float loop = weave(p.y * 520.0 + abs(fract(column / 6.2832) - 0.5) * 7.0);
      return loop * 0.055 + weave(column) * 0.045;
    }
    if (uCloth < 4.5) return grain(q * vec2(520.0, 90.0)) * 0.035;
    return (grain(q * 420.0) + grain(q * vec2(190.0, 230.0))) * 0.075;
  }
  /** Ribbed bands at the neck, wrists and waist. */
  float ribs(vec3 p) {
    float across = abs(p.x) > 0.205 ? (abs(p.x) * 0.97 + p.y * 0.21) * 620.0 : atan(p.x, p.z) * (p.y > 1.1 ? 46.0 : 74.0);
    return weave(across);
  }

  /** How high a beard grows at this angle from the front. The same line as in shapes.ts. */
  float beardTop(float a) {
    float y = mix(1.424, 1.408, smoothstep(0.22, 0.42, a));
    y = mix(y, 1.436, smoothstep(0.8, 1.1, a));
    y = mix(y, 1.5, smoothstep(1.1, 1.35, a));
    return mix(y, 1.58, smoothstep(1.35, 1.6, a));
  }

  void main() {
    // Hair is hidden under a cap.
    if (uCap > 0.0 && vPoint.y > 1.63 + vPoint.z * 0.12) discard;
    // Boot shafts disappear inside long trousers.
    if (vPoint.y > uTrim) discard;
    // A waistband under a loose top would push through it. The cloth ends just above the top's hem,
    // which curves up at the sides on a shirt.
    vec3 over = vPoint.z < 0.0 ? uBehind : uOver;
    if (over.x < 2.0 && vPoint.y > min(0.715, over.x - over.y * exp(-pow(vPoint.x / 0.1, 2.0)) + over.z)) discard;
    // Sleeves and collar backs under a jacket would push through it.
    if (abs(vPoint.x) > uUnder || (uUnder < 1.0 && vPoint.z < -0.03)) discard;
    // Calves stay inside boots, and heels inside long trousers.
    if (vPoint.y < uCalf) discard;
    if (uHeel > 0.5 && vPoint.z < -0.01 && vPoint.y > 0.066) discard;
    // A top is tucked into a skirt.
    if (vPoint.y < uTuck && abs(vPoint.x) < 0.212) discard;
    vec3 base = uColor;
    float edge = 1.0; // Distance to a cut edge, for its hem
    if (uCut > 0.5) edge = neckline(abs(vPoint.x), vPoint.z) - vPoint.y;
    if (uSleeve < 1.0 && onSleeve(vPoint) > -0.004)
      edge = min(edge, uSleeve - upperArm(vec3(abs(vPoint.x), vPoint.yz)));
    if (edge < 0.0) discard;
    if (uPrint.x > 0.0) base = garment(vPoint);
    float light = dot(base, vec3(0.2126, 0.7152, 0.0722));
    if (uInk > 0.0) {
      gl_FragColor = vec4(mix(base * 0.22, vec3(0.012, 0.008, 0.02), 0.55), 1.0);
    } else {
      vec3 n = normalize(vNormal);
      float lit = dot(n, normalize(LIGHT)) * 0.5 + 0.5;
      float fabric = step(0.5, uCloth);
      if (fabric > 0.5) {
        base *= 1.0 + cloth(vPoint, n) * (uRib > 0.5 ? 0.3 : 1.0);
        if (uRib > 0.5) base *= 0.97 + 0.1 * ribs(vPoint);
        else if (uSeams > 0.5) {
          vec2 sewn = seams(vPoint);
          // Dark cloth shows its seams as lighter lines.
          base = mix(base, light < 0.03 ? base * 2.1 + 0.006 : base * 0.52, sewn.x * 0.8);
          vec3 thread = uCloth > 1.5 && uCloth < 2.5 ? vec3(0.62, 0.34, 0.12) : light < 0.03 ? base * 2.0 + 0.008 : base * 0.62;
          base = mix(base, thread, sewn.y * 0.85);
        }
      }
      lit = lit * mix(mix(0.5, 0.62, fabric), 1.0, vOpen) + (vOpen - 1.0) * 0.1;
      // Flat tones with a blend between them: thin on skin, wider on cloth, which has no hard edges.
      float soft = uSoft * (1.0 + fabric * 3.2);
      float mid = smoothstep(0.5 - soft, 0.5 + soft, lit);
      float deep = smoothstep(0.27 - soft, 0.27 + soft, lit);
      float high = smoothstep(0.875 - soft, 0.875 + soft, lit);
      vec3 cool = mix(vec3(0.5, 0.46, 0.66), vec3(0.76, 0.42, 0.36), uSkin);
      cool = mix(cool, vec3(0.6, 0.57, 0.71), fabric);
      vec3 shade = base * cool + vec3(0.006, 0.004, 0.016);
      vec3 dark = shade * mix(vec3(0.52, 0.5, 0.62), vec3(0.62, 0.46, 0.5), uSkin);
      vec3 color = mix(dark, mix(shade, base, mid), deep);
      color = mix(color, base * 1.12 + 0.02 * (1.0 - light), high * (1.0 - uSkin * 0.6) * (1.0 - fabric * 0.65));
      // A cool light from behind lifts dark clothes off a dark screen.
      float rim = smoothstep(0.55, 0.62, 1.0 - abs(n.z)) * step(0.15, n.x) * step(0.45, vOpen);
      color += rim * vec3(0.05, 0.065, 0.1) * (1.0 - uSkin * 0.5) * (1.0 - fabric * 0.5);
      if (uStubble.a > 0.0 && vPoint.z > 0.0 && vPoint.y > 1.29) {
        float top = beardTop(atan(abs(vPoint.x), vPoint.z));
        float lips = length(vec2(vPoint.x / 0.048, (vPoint.y - 1.3925) / 0.015));
        float grown = smoothstep(top + 0.006, top - 0.014, vPoint.y) * smoothstep(0.9, 1.15, lips) * smoothstep(0.0, 0.03, vPoint.z);
        color = mix(color, color * mix(vec3(0.5), uStubble.rgb, 0.45), grown * uStubble.a);
      }
      if (uSkin > 0.5 && vPoint.y > 1.27 && vPoint.z > 0.05) {
        vec2 f = vec2(vPoint.x / 0.4 + 0.5, (vPoint.y - 1.3) / 0.4);
        if (f.x > 0.0 && f.x < 1.0 && f.y > 0.0 && f.y < 1.0) {
          vec4 face = texture2D(uFace, f);
          color = mix(color, face.rgb, face.a);
        }
      }
      // The rolled edge of a neckline or armhole, and the inside of the cloth behind it
      if (edge < 0.0075) color *= mix(0.55, 0.84, step(0.0016, edge));
      if (!gl_FrontFacing) color = base * vec3(0.3, 0.27, 0.36);
      gl_FragColor = vec4(color, 1.0);
    }
    #include <colorspace_fragment>
  }`;

const PLAIN = Object.fromEntries(FACE_PARTS.map((part) => [part, 0])) as Record<
  (typeof FACE_PARTS)[number],
  number
>;

/** An iris from its dark top to its light lower edge. */
function irisTones(color?: string): [number, string][] {
  if (!color)
    return [
      [0, "#2a1712"],
      [0.5, "#6b3d22"],
      [1, "#c07a3c"],
    ];
  return [
    [0, blend(color, "#120a0c", 0.8)],
    [0.5, blend(color, "#120a0c", 0.25)],
    [1, blend(color, "#ffe2b0", 0.3)],
  ];
}

type Tone = (r: number, g: number, b: number) => string;
/** The wings of the nose, and lips as wide and as full as the person's own. */
function drawOwnNoseAndMouth(
  c: CanvasRenderingContext2D,
  face: FaceShape,
  female: boolean,
  tone: Tone,
) {
  const nose = 331 + face.noseLong * 9;
  const wing = 17 + face.noseWide * 9;
  c.strokeStyle = tone(0.55, 0.32, 0.31);
  c.lineWidth = 4.5;
  c.beginPath();
  c.moveTo(256 - wing, nose - 10);
  c.quadraticCurveTo(256 - wing - 7, nose + 3, 256 - wing + 6, nose + 4);
  c.moveTo(256 + wing, nose - 10);
  c.quadraticCurveTo(256 + wing + 7, nose + 3, 256 + wing - 6, nose + 4);
  c.moveTo(247, nose + 7);
  c.quadraticCurveTo(256, nose + 11, 265, nose + 7);
  c.stroke();
  const half = 35 + face.lipWide * 8;
  const full = 1 + face.lipFull * 0.5;
  const at = 392;
  c.fillStyle = `${blend(tone(0.86, 0.5, 0.48), face.lips, female ? 0.8 : 0.65)}`;
  c.beginPath();
  c.moveTo(256 - half, at);
  c.quadraticCurveTo(256 - half * 0.4, at - 13 * full, 256, at - 6 * full);
  c.quadraticCurveTo(256 + half * 0.4, at - 13 * full, 256 + half, at);
  c.quadraticCurveTo(256, at + 30 * full, 256 - half, at);
  c.fill();
  c.strokeStyle = tone(0.32, 0.12, 0.13);
  c.lineWidth = 4.5;
  c.beginPath();
  c.moveTo(256 - half - 2, at - 1);
  c.quadraticCurveTo(256, at + 7, 256 + half + 2, at - 1);
  c.stroke();
}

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
  const female = look.body === "female";
  // A real face is a little less doll-like than the standard one.
  const own = look.face ?? PLAIN;
  const calm = look.face ? 0.93 : 1;
  const size = calm * (1 + own.eyeSize * 0.16);
  const thick = own.browThick * 7;
  for (const s of [-1, 1]) {
    c.save();
    c.translate(256 + s * (108 + own.eyeGap * 13), 268);
    c.save();
    c.rotate(-s * own.eyeTilt * 0.2);
    // +x now points to the outer corner
    c.scale(s * 1.2 * size, (female ? 1.3 : 1.12) * size * (1 + own.eyeOpen * 0.24));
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
      for (const [at, color] of irisTones(look.face?.eyes)) iris.addColorStop(at, color);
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
      if (female) {
        c.strokeStyle = ink;
        c.lineWidth = 5.5;
        for (const [x, y, dx, dy] of [
          [55, -15, 17, -9],
          [50, -28, 15, -14],
          [40, -39, 10, -16],
        ] as const) {
          c.beginPath();
          c.moveTo(x, y);
          c.quadraticCurveTo(x + dx * 0.7, y + dy * 0.3, x + dx, y + dy);
          c.stroke();
        }
      }
      c.strokeStyle = tone(0.4, 0.24, 0.24);
      c.lineWidth = 4;
      c.beginPath();
      c.moveTo(-18, 38);
      c.quadraticCurveTo(10, 48, 34, 30);
      c.stroke();
    }
    c.restore();
    // Brow
    c.translate(0, -own.browLift * 11);
    c.rotate(-s * own.browTilt * 0.17);
    c.scale(s * 1.2, female ? 1.3 : 1.12);
    c.fillStyle =
      look.hair === "none" && !look.face
        ? "#3a2a24"
        : look.face
          ? blend(look.face.brows, "#1c1418", 0.3)
          : look.hairColor;
    c.beginPath();
    if (female) {
      c.moveTo(-36, -68);
      c.quadraticCurveTo(10, -96 - thick * 0.4, 56, -68);
      c.quadraticCurveTo(10, -86 + thick * 0.6, -35, -60 + thick * 0.7);
    } else {
      c.moveTo(-48, -64);
      c.quadraticCurveTo(4, -92 - thick * 0.5, 58, -72);
      c.quadraticCurveTo(6, -74 + thick, -45, -47 + thick * 0.8);
    }
    c.closePath();
    c.fill();
    c.restore();
  }
  if (look.face) drawOwnNoseAndMouth(c, look.face, female, tone);
  else {
    // Nose shadow and mouth
    c.fillStyle = tone(0.62, 0.36, 0.34);
    c.beginPath();
    c.ellipse(262, 334, 8, 4.5, 0.2, 0, 7);
    c.fill();
    if (female) {
      c.fillStyle = tone(0.86, 0.3, 0.33);
      c.beginPath();
      c.moveTo(233, 391);
      c.quadraticCurveTo(250, 384, 258, 389);
      c.quadraticCurveTo(267, 383, 285, 388);
      c.quadraticCurveTo(259, 420, 233, 391);
      c.fill();
    }
    c.strokeStyle = tone(0.34, 0.12, 0.13);
    c.lineWidth = female ? 4.5 : 6.5;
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
  }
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
  // These are linear values, where 0.015 already looks almost black.
  const l = hsl.l < 0.015 ? hsl.l + 0.01 : hsl.l * (hsl.l > 0.75 ? (by + 1) / 2 : by);
  return new THREE.Color().setHSL(hsl.h, hsl.s, l);
};

const blend = (a: string, b: string, by: number) =>
  `#${new THREE.Color(a).lerp(new THREE.Color(b), by).getHexString()}`;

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
  const wearing = garments.map((g) => {
    const shape = shapeOf(g.item);
    const { sleeveless, front, longSleeves } = g.fabric.cut;
    if (longSleeves && shape === "tee") return { ...g, shape: "sweater" };
    if (longSleeves && shape === "dress") return { ...g, shape: "gown" };
    if (shape === "tee" && (sleeveless || front))
      return { ...g, shape: sleeveless ? "tank" : "scoop" };
    return { ...g, shape: shape === "dress" && sleeveless ? "slip" : shape };
  });
  const full = slots.has("full");
  const ethnic = garments.some((g) => g.item.category === "Ethnic wear");
  const own = look.face ?? PLAIN;
  const names = ["body"];
  // Nothing is invented for a missing garment: the figure shows a plain undersuit there.
  if (!slots.has("top") && !full) names.push("under-top");
  if (!slots.has("bottom") && (!full || ethnic)) names.push("under-bottom");
  if (look.hair !== "none") names.push(`hair-${look.hair}`);
  const beard = look.beard ?? "none";
  if (beard !== "none" && beard !== "stubble") names.push(`beard-${beard}`);
  // Sunglasses take the place of the person's own glasses.
  if (look.glasses && look.glasses !== "none" && !wearing.some((g) => g.shape === "sunglasses"))
    names.push(`glasses-${look.glasses}`);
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
  const booted = garments.some((g) => g.item.category === "Boots");
  const loose = slots.has("top") && !tucked;
  const coat = garments.some((g) => g.item.category === "Coats");
  const longLegs = garments.some((g) => ["Jeans", "Trousers"].includes(g.item.category));
  const closedShoes = garments.some(
    (g) => slotOf(g.item.category) === "shoes" && g.item.category !== "Sandals",
  );
  const capped = garments.some((g) => g.item.category === "Caps");

  const top = shapes.find((s) => s.garment && slotOf(s.garment.item.category) === "top");
  const hem = HEMS[top?.name ?? ""] ?? STRAIGHT;

  for (const { name, garment, pieces } of shapes) {
    const slot = garment && slotOf(garment.item.category);
    const isHair = name.startsWith("hair");
    const main = new THREE.Color(
      isHair
        ? look.hair === "buzz"
          ? blend(look.hairColor, look.skin, 0.25)
          : look.hairColor
        : name.startsWith("beard")
          ? (look.beardColor ?? look.hairColor)
          : garment
            ? garment.fabric.color
            : name === "body"
              ? look.skin
              : UNDER,
    );
    let print: Paint["print"];
    const area = PRINT[name];
    const cut = garment?.fabric.cut;
    if (garment?.fabric.cloth && area) {
      const map = new THREE.CanvasTexture(garment.fabric.cloth);
      map.colorSpace = THREE.SRGBColorSpace;
      owned.push(map);
      map.anisotropy = 4;
      print = {
        map,
        area: new THREE.Vector4(...area, slot === "bottom" && name !== "skirt" ? 2 : 1),
      };
    }
    for (const [index, { paint, geometry }] of pieces.entries()) {
      if (name === "body" && index === FOOT && closedShoes) continue;
      // A belt isn't added to a dress whose photo we have.
      if (print && name === "dress" && paint === "trim") continue;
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
      const under = (edge: Hem) =>
        slot === "bottom" && loose
          ? new THREE.Vector3(...edge, overlap(cut?.legs?.[0] ?? 1))
          : new THREE.Vector3(9, 0, 0);
      const uniforms = {
        uColor: { value: color },
        uSoft: { value: look.pixel ? 0.001 : 0.012 },
        uCap: { value: isHair && capped ? 1 : 0 },
        uTuck: { value: tucked && slot === "top" ? 0.845 : -1 },
        uSlim: { value: coat && ["dress", "slip", "gown", "skirt"].includes(name) ? 0.3 : 0 },
        uTrim: { value: name === "boots" && longLegs ? 0.13 : 9 },
        uOver: { value: under(hem) },
        // Under a jacket only the front of a top is drawn, so the jacket's hem counts behind.
        uBehind: { value: under(slots.has("outer") ? STRAIGHT : hem) },
        uCalf: { value: name === "body" && index === 0 && booted ? 0.25 : -1 },
        uHeel: { value: slot === "shoes" && longLegs ? 1 : 0 },
        uUnder: { value: slots.has("outer") && slot === "top" ? 0.16 : 9 },
        uSkin: { value: skin },
        uHead: {
          value:
            HEAD_PIECES.includes(name.split("-")[0]!) || (name === "body" && index === HEAD)
              ? 1
              : 0,
        },
        uShape: {
          // A narrow face is also a longer one.
          value: new THREE.Vector3(own.wide, own.jaw, own.chin - own.wide * 0.5),
        },
        uStubble: {
          value:
            name === "body" && index === HEAD && beard !== "none" && beard !== "moustache"
              ? new THREE.Vector4(
                  ...new THREE.Color(look.beardColor ?? look.hairColor).toArray(),
                  beard === "goatee" ? 0 : beard === "stubble" ? 0.5 : 0.8,
                )
              : new THREE.Vector4(0, 0, 0, 0),
        },
        uBack: { value: CLOTH[name] ? 0.016 : 0 },
        uCloth: { value: ["main", "trim"].includes(paint) ? (CLOTH[name] ?? 0) : 0 },
        uSeams: { value: paint === "main" && index === 0 ? (SEAMS[name] ?? 0) : 0 },
        uRib: { value: paint === "trim" && RIBBED.includes(name) ? 1 : 0 },
        uPrint: { value: paint === "main" && print ? print.area : new THREE.Vector4() },
        uSleeve: { value: cut?.sleeve ?? 9 },
        uCut: { value: cut?.front ? 1 : 0 },
        uFront: { value: cut?.front ?? NO_LINE },
        uRear: { value: cut?.back ?? NO_LINE },
        uLong: { value: (cut?.long ?? 0) * (name === "skirt" ? 0.8 : 0.62) },
        uFlare: { value: coat ? 0 : (cut?.flare ?? 0) },
        uLegs: { value: new THREE.Vector3(...(cut?.legs ?? [1, 1, 1])) },
        // A skirt hangs clear of the legs.
        uLimbs: { value: SKIRTS.includes(name) ? 0 : 1 },
        uBuild: {
          value: new THREE.Vector2(look.body === "female" ? 1 : 0, look.body === "male" ? 1 : 0),
        },
        uMap: { value: print?.map ?? blank },
        uFace,
      };
      for (const ink of [0, INK]) {
        const material = new THREE.ShaderMaterial({
          vertexShader: VERTEX,
          fragmentShader: FRAGMENT,
          uniforms: { ...uniforms, uInk: { value: ink } },
          side: ink
            ? THREE.BackSide
            : (capped && isHair) || cut?.front || cut?.sleeve
              ? THREE.DoubleSide
              : THREE.FrontSide,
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
  root.scale.setScalar(look.body === "female" ? 0.965 : 1);
  return {
    root,
    blink: (closed) => {
      uFace.value = faces[closed ? 1 : 0];
    },
    dispose: () => owned.forEach((o) => o.dispose()),
  };
}
/** Lowest edge of each top at its sides, and how much lower it hangs in the middle. */
type Hem = [side: number, drop: number];
const HEMS: Record<string, Hem> = { shirt: [0.7, 0.045] };
const STRAIGHT: Hem = [0.675, 0];
/** How far trousers reach up under a top. Wide ones would stick out past it, so they reach less. */
const overlap = (thigh: number) => Math.max(0.008, 0.043 - Math.max(0, thigh - 1) / 3);
const NO_LINE = new Array<number>(CUT_STEPS).fill(9);
const UNDER = "#cfc8bd";
const INK = 0.00125;
const SKIRTS = ["skirt", "dress", "slip", "gown", "kurta", "coat"];
const RIBBED = ["tee", "sweater", "hoodie", "jacket"];
/** The head is the second piece of the body file. */
const HEAD = 1;
/** The bare feet are the fourth piece of the body file. */
const FOOT = 3;

/** Height of the middle of the face on the finished figure. */
const FACE_AT = 1.66;

/** How long a flick takes to lose about two thirds of its speed, in milliseconds. */
const SETTLE = 420;
/** Faster than this the figure is only a blur. */
const MAX_SPIN = 0.022;

/** A page or a sheet is moving, or covers the figure. All of the phone's time goes there. */
const NAMED = typeof CSS !== "undefined" && CSS.supports("selector(:active-view-transition)");
const busy = () =>
  (NAMED && document.documentElement.matches(":active-view-transition")) ||
  !!document.querySelector("[data-vaul-drawer]");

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
  /** Radians per millisecond left from a flick, on top of the slow turn. */
  private spin = 0;
  private seen = true;
  private watch: IntersectionObserver;
  private size = "";
  /** What the figure wears, and what it wears and looks like. Empty until it is drawn. */
  private outfit = "";
  private drawn = "";
  private readonly still = matchMedia("(prefers-reduced-motion: reduce)").matches;

  constructor(
    private canvas: HTMLCanvasElement,
    private pixel: boolean,
    private onFail: () => void,
    /** Shows the face instead of the whole figure, turning only a little to each side. */
    private face = false,
  ) {
    // Smooth edges come from drawing at double size. Built-in smoothing leaves pinholes between
    // triangles and would blur the pixel style.
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false });
    // Asking for errors makes the page wait for every shader.
    this.renderer.debug.checkShaderErrors = import.meta.env.DEV;
    canvas.addEventListener("webglcontextlost", () => this.onFail());
    this.observer = new ResizeObserver(() => this.resize());
    // Nothing is drawn while the figure is scrolled away. That keeps scrolling light on old phones.
    this.watch = new IntersectionObserver(([entry]) => (this.seen = entry!.isIntersecting));
  }

  /** Starts in the canvas's place on the page. */
  wake(onFail: () => void) {
    this.onFail = onFail;
    this.observer.observe(this.canvas.parentElement!);
    this.watch.observe(this.canvas.parentElement!);
    cancelAnimationFrame(this.frame);
    // The page comes first: its own frame is busy enough on an old phone.
    this.last = performance.now() + 60;
    this.frame = requestAnimationFrame(this.tick);
  }

  /** Stops, but keeps everything ready. Starting over takes a phone a quarter of a second. */
  rest() {
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.watch.disconnect();
    this.onFail = () => {};
    this.hold(false);
  }

  /** Android took the drawing away, which it may do while the app is in the background. */
  get lost() {
    return this.renderer.getContext().isContextLost();
  }

  wears(outfit: string, look: FigureLook) {
    return this.drawn === outfit + JSON.stringify(look);
  }

  /** `outfit` names the clothes, so that the same ones aren't made twice. */
  async dress(garments: { item: Garment; fabric: Fabric }[], look: FigureLook, outfit: string) {
    const request = ++this.request;
    if (this.wears(outfit, look)) return;
    try {
      const next = await buildFigure(garments, look);
      // A newer outfit, or leaving the page, wins over a slow download.
      if (request !== this.request) return next.dispose();
      // Prepared aside where the phone can, so that the page keeps moving.
      await this.renderer.compileAsync(next.root, this.camera, this.scene).catch(() => {});
      if (request !== this.request) return next.dispose();
      if (this.figure) {
        this.scene.remove(this.figure.root);
        this.figure.dispose();
        // A new outfit arrives with a twirl, which ends about one turn further on.
        // A new look for the same outfit, such as another hair colour, comes without it.
        if (outfit !== this.outfit && !this.still && !this.held) this.spin = (Math.PI * 2) / SETTLE;
      }
      this.figure = next;
      this.outfit = outfit;
      this.drawn = outfit + JSON.stringify(look);
      this.scene.add(next.root);
      this.resize();
      this.draw();
    } catch {
      if (request === this.request && !this.figure) this.onFail();
    }
  }

  turn(radians: number) {
    this.angle += radians;
    if (this.still) this.draw();
  }
  /** While held, the figure follows the finger alone. Let go, it keeps the speed it was given. */
  hold(held: boolean, speed = 0) {
    this.held = held;
    this.spin = held || this.still ? 0 : Math.max(-MAX_SPIN, Math.min(MAX_SPIN, speed));
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas.parentElement!;
    if (!w || !h) return;
    // Setting a size clears the picture, even when it is the same size.
    if (this.size === `${w} ${h}`) return void (this.still && this.draw());
    this.size = `${w} ${h}`;
    this.fit(w, h);
    this.draw();
  }

  private fit(w: number, h: number) {
    this.renderer.setPixelRatio(this.pixel ? 260 / h : 2);
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    // Fit the whole figure, on narrow screens too.
    const distance = Math.max(2.22, 1.0 / this.camera.aspect) / 2 / Math.tan(Math.PI / 18);
    if (this.face) {
      this.camera.position.set(0, FACE_AT + 0.02, distance * 0.34);
      this.camera.lookAt(0, FACE_AT, 0);
    } else {
      this.camera.position.set(0, 1.36, distance);
      this.camera.lookAt(0, 0.995, 0);
    }
    this.camera.updateProjectionMatrix();
  }

  /** The character as a picture with a clear background, turned to `angle`. Null before it is drawn. */
  picture(width: number, height: number, angle: number): HTMLCanvasElement | null {
    if (!this.figure || this.lost) return null;
    const copy = document.createElement("canvas");
    Object.assign(copy, { width, height });
    const context = copy.getContext("2d")!;
    context.imageSmoothingEnabled = !this.pixel;
    context.imageSmoothingQuality = "high";
    const before = { angle: this.angle, clock: this.clock };
    Object.assign(this, { angle, clock: 0 }); // Eyes open.
    this.fit(width, height);
    this.draw();
    // Read at once: the drawing is gone after this task.
    context.drawImage(this.canvas, 0, 0, width, height);
    Object.assign(this, before);
    this.size = "";
    this.resize();
    return copy;
  }

  private tick = (now: number) => {
    this.frame = requestAnimationFrame(this.tick);
    const elapsed = now - this.last;
    // Half the frames are enough for the slow turn. A finger or a flick gets all of them.
    const lively = this.held || Math.abs(this.spin) > 0.0006;
    if (this.still || !this.seen || (!this.face && busy()) || (!lively && elapsed < 32)) return;
    this.last = now;
    this.clock += Math.min(elapsed, 100);
    if (this.face && !this.held) {
      // Any turn a finger gave it fades, back to a slow look from side to side.
      this.angle += (0.32 * Math.sin(this.clock / 1500) - this.angle) * 0.06;
    } else if (!this.held) {
      // Lingers a little on the front, where the clothes are.
      const step = Math.min(elapsed, 100);
      this.angle += step * (0.00046 - 0.00016 * Math.cos(this.angle));
      // Speed fades evenly with time, whatever the frame rate.
      const left = this.spin * Math.exp(-step / SETTLE);
      this.angle += (this.spin - left) * SETTLE;
      this.spin = Math.abs(left) < 0.00002 ? 0 : left;
    }
    this.draw();
  };

  private draw() {
    if (!this.figure) return;
    this.figure.root.rotation.y = this.angle;
    this.figure.root.scale.y = this.figure.root.scale.x + Math.sin(this.clock / 850) * 0.0035;
    this.figure.blink(this.clock % 4300 > 4170);
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.request++;
    this.rest();
    this.figure?.dispose();
    this.renderer.dispose();
  }
}
