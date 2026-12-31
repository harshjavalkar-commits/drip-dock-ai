import {
  along,
  clamp,
  cone,
  crease,
  curve,
  ell,
  loft,
  mix,
  noise,
  smax,
  smin,
  step,
  type Sdf,
  type V3,
} from "./sdf.ts";

/**
 * The character and wardrobe, sculpted as distance functions. Units: about 1.9 tall, feet at 0,
 * facing +z. Clothes are grown from the same limbs as the body, so everything fits together.
 */

// Skeleton, right-hand side (+x). The left mirrors it.
const SHOULDER: V3 = [0.178, 1.15, -0.005];
const ELBOW: V3 = [0.252, 0.94, -0.02];
const WRIST: V3 = [0.298, 0.752, 0.03];
const HIP: V3 = [0.082, 0.7, 0];
const KNEE: V3 = [0.096, 0.4, 0.012];
const ANKLE: V3 = [0.102, 0.09, -0.012];
const TOE_OUT = 0.16;

const mirror =
  (f: Sdf): Sdf =>
  (x, y, z) =>
    f(Math.abs(x), y, z);
const union =
  (...fs: Sdf[]): Sdf =>
  (x, y, z) => {
    let d = Infinity;
    for (const f of fs) d = Math.min(d, f(x, y, z));
    return d;
  };
const soft =
  (k: number, ...fs: Sdf[]): Sdf =>
  (x, y, z) => {
    let d = fs[0]!(x, y, z);
    for (let i = 1; i < fs.length; i++) d = smin(d, fs[i]!(x, y, z), k);
    return d;
  };
const grow =
  (f: Sdf, by: number): Sdf =>
  (x, y, z) =>
    f(x, y, z) - by;

/* ---------------------------------- Body --------------------------------- */

const torso = soft(
  0.07,
  ell([0, 1.06, -0.004], [0.158, 0.16, 0.108]),
  mirror(cone([0, 1.17, -0.012], [0.15, 1.155, -0.008], 0.055, 0.05)),
  ell([0, 0.9, 0], [0.135, 0.17, 0.095]),
  mirror(ell([0.045, 0.745, -0.006], [0.107, 0.1, 0.108])),
);
const neck = cone([0, 1.15, -0.012], [0, 1.4, 0], 0.062, 0.056);
const arm = soft(0.02, cone(SHOULDER, ELBOW, 0.051, 0.041), cone(ELBOW, WRIST, 0.041, 0.03));
const leg = soft(0.03, cone(HIP, KNEE, 0.083, 0.057), cone(KNEE, ANKLE, 0.057, 0.04));

const palm: V3 = [0.313, 0.694, 0.046];
const FINGERS: [z: number, length: number][] = [
  [-0.03, 0.82],
  [-0.0095, 0.97],
  [0.0115, 1],
  [0.0325, 0.9],
];
/** Relaxed: fingers together and slightly curled, thumb forward. */
const hand = soft(
  0.018,
  ell(palm, [0.027, 0.05, 0.043]),
  cone(WRIST, palm, 0.03, 0.03),
  soft(
    0.01,
    cone([0.31, 0.722, 0.074], [0.303, 0.682, 0.104], 0.0175, 0.0155),
    cone([0.303, 0.682, 0.104], [0.297, 0.655, 0.106], 0.0155, 0.013),
  ),
  ...FINGERS.map(([z, l]) => {
    const knuckle: V3 = [0.317, 0.668, 0.045 + z];
    const joint: V3 = [0.313, 0.668 - 0.05 * l, 0.047 + z * 0.94];
    const tip: V3 = [0.293, 0.668 - 0.079 * l, 0.049 + z * 0.88];
    return soft(0.004, cone(knuckle, joint, 0.0142, 0.0132), cone(joint, tip, 0.0132, 0.0118));
  }),
);

/** Moves a point into a foot's own frame: x across, z heel to toe. */
const footFrame =
  (f: Sdf): Sdf =>
  (x, y, z) => {
    const px = Math.abs(x) - ANKLE[0];
    const s = Math.sin(TOE_OUT);
    const c = Math.cos(TOE_OUT);
    return f(px * c - z * s, y, px * s + z * c);
  };
const foot = footFrame(
  soft(
    0.03,
    cone([0, 0.055, -0.035], [0.004, 0.036, 0.1], 0.036, 0.03),
    cone([0, 0.12, -0.012], [0, 0.05, -0.02], 0.038, 0.038),
    ell([-0.004, 0.034, 0.105], [0.042, 0.026, 0.04]),
  ),
);

const skull = soft(
  0.09,
  ell([0, 1.56, -0.012], [0.222, 0.222, 0.222]),
  ell([0, 1.435, 0.03], [0.168, 0.125, 0.165]),
  ell([0, 1.348, 0.095], [0.055, 0.032, 0.05]),
);
const ear: Sdf = mirror((x, y, z) => {
  const outer = ell([0.222, 1.475, -0.012], [0.022, 0.05, 0.034])(x, y, z);
  return smax(outer, -ell([0.243, 1.48, -0.006], [0.013, 0.032, 0.02])(x, y, z), 0.008);
});
const nose = cone([0, 1.462, 0.19], [0, 1.442, 0.203], 0.006, 0.0125);
const head = soft(0.022, skull, ear, nose);

export const body: Sdf = soft(0.03, head, neck, soft(0.045, torso, mirror(arm), mirror(leg)));
const extremities = union(mirror(hand), foot);
export const fullBody: Sdf = soft(0.02, body, extremities);

/* --------------------------------- Clothes -------------------------------- */

/** Creases gather where a limb bends. */
function sleeve(ra: number, re: number, rw: number, folds: number, bend = 1): Sdf {
  return (x, y, z) => {
    const ax = Math.abs(x);
    const [t1, d1] = along(ax, y, z, SHOULDER, ELBOW);
    const [t2, d2] = along(ax, y, z, ELBOW, WRIST);
    const d = smin(d1 - mix(ra, re, t1), d2 - mix(re, rw, t2), 0.03);
    const at = (t1 < 1 ? t1 : 1 + t2) - 1;
    const elbow = Math.exp(-((at / 0.45) ** 2)) * bend + Math.exp(-(((at - 0.85) / 0.3) ** 2));
    const swirl = crease(x * 13 + z * 9, y * 26 + ax * 14, z * 11 - x * 4);
    return d - folds * (elbow * swirl - 0.35 * elbow);
  };
}
/** Cuts a limb shape square across, at a distance along shoulder, elbow, wrist (0 to 2). */
const cutArm =
  (f: Sdf, to: number, round = 0.008): Sdf =>
  (x, y, z) => {
    const [a, b, t]: [V3, V3, number] = to <= 1 ? [SHOULDER, ELBOW, to] : [ELBOW, WRIST, to - 1];
    const dir = a.map((v, i) => b[i]! - v);
    const len = Math.hypot(...dir);
    const p = [Math.abs(x), y, z];
    const h = p.reduce((s, v, i) => s + ((v - a[i]!) * dir[i]!) / len, 0) - t * len;
    return smax(f(x, y, z), h, round);
  };
const above =
  (f: Sdf, y0: number, round = 0.01): Sdf =>
  (x, y, z) =>
    smax(f(x, y, z), y0 - y, round);
const below =
  (f: Sdf, y1: number, round = 0.01): Sdf =>
  (x, y, z) =>
    smax(f(x, y, z), y - y1, round);
/** Opens the neckline so the throat shows. Lower at the front. */
const neckline =
  (f: Sdf, r: number, drop: number): Sdf =>
  (x, y, z) =>
    smax(f(x, y, z), -ell([0, 1.262, 0.012], [r, 0.06 + drop, r])(x, y, z), 0.008);

type Fit = { chest: number; waist: number; hem: number; depth: number; y: number; folds: number };
function trunk({ chest, waist, hem, depth, y: hemY, folds }: Fit): Sdf {
  const w = curve([
    [1.27, 0.062],
    [1.225, 0.084],
    [1.18, 0.142],
    [1.12, chest * 0.985],
    [1.03, chest],
    [0.9, waist],
    [0.72, hem],
    [Math.min(hemY, 0.7), hem],
  ]);
  const d = curve([
    [1.27, 0.062],
    [1.225, 0.08],
    [1.17, 0.102],
    [1.08, depth],
    [0.92, depth * 0.985],
    [0.72, depth * 1.03],
    [Math.min(hemY, 0.7), depth * 1.03],
  ]);
  const shape = loft(w, d, 2.35);
  return (x, y, z) => {
    // Pulls from the armpits towards the waist, and slack above the hem.
    const pull = step(0.05, 0.16, Math.abs(x)) * step(1.16, 1.0, y) * step(0.8, 0.98, y);
    const slack = step(0.98, 0.84, y) * step(hemY - 0.02, hemY + 0.1, y);
    const c1 = crease(x * 9 + y * 13 * Math.sign(x || 1), y * 9, z * 5);
    const c2 = crease(x * 6 + 3, y * 21 + Math.abs(x) * 9, z * 6 + 7);
    return shape(x, y, z) - folds * (pull * (c1 - 0.45) + slack * (c2 - 0.4));
  };
}

export type Part = {
  /** Which colour it takes at run time. */
  paint: "main" | "trim" | "dark" | "light" | "metal" | "skin" | "under";
  sdf: Sdf;
  lo: V3;
  hi: V3;
  cell?: number;
};
const TOP: [V3, V3] = [
  [-0.42, 0.6, -0.24],
  [0.42, 1.34, 0.26],
];
const part = (paint: Part["paint"], sdf: Sdf, box: [V3, V3] = TOP, cell = 0.0105): Part => ({
  paint,
  sdf,
  lo: box[0],
  hi: box[1],
  cell,
});

/** Where a shape's front surface is, for buttons and seams. */
function frontOf(f: Sdf, x: number, y: number) {
  let z = 0.3;
  for (let i = 0; i < 200 && f(x, y, z) > 0.0003; i++) z -= f(x, y, z) * 0.4;
  return z;
}
const buttons = (on: Sdf, ys: number[], x = 0, r = 0.0085): Sdf =>
  union(...ys.map((y) => ell([x, y, frontOf(on, x, y) + 0.003], [r, r, 0.005] as V3)));
/** A raised strip or panel lying on a surface. */
const panel =
  (on: Sdf, by: number, mask: (x: number, y: number) => number, front = 1): Sdf =>
  (x, y, z) =>
    smax(smax(on(x, y, z) - by, mask(x, y), 0.004), 0.02 - z * front, 0.004);

/** A folded collar: a band around the neck that leans outwards, open at the front. */
function collar(size: number, open: number, lift = 0): Sdf {
  return (x, y, z) => {
    const zz = z + 0.006;
    const angle = Math.abs(Math.atan2(x, zz));
    // Points drop at the front.
    const dip = step(1.3, 0.35, angle) * size * 0.75;
    const top = 1.27 + lift - step(0.9, 0.1, angle) * 0.022;
    const bottom = 1.222 + lift - size * 0.35 - dip;
    const lean = clamp((top - y) / (top - bottom), -0.3, 1.2);
    const r = 0.073 + lean * (0.04 + size * 0.42) + step(1.2, 0.2, angle) * lean * 0.016;
    const wall = Math.abs(Math.hypot(x, zz * 1.04) - r) - 0.0115;
    const cut = open + lean * 0.42 - angle;
    return smax(smax(wall, Math.max(y - top, bottom - y), 0.008), cut * 0.075, 0.006);
  };
}
const ring = (y: number, r: number, tube: number, tilt = 0.18): Sdf => {
  return (x, py, z) => {
    const q = Math.hypot(x, (z - 0.004) * 1.02) - r;
    return Math.hypot(q, py - (y - z * tilt)) - tube;
  };
};

/** Trunk, sleeves and the slope of the shoulders, which hangs a little clear of the body. */
const tShape = (fit: Fit, arms: Sdf, k = 0.035, clear = 0.013) =>
  soft(k, trunk(fit), arms, grow(torso, clear));
const REGULAR: Fit = {
  chest: 0.186,
  waist: 0.178,
  hem: 0.183,
  depth: 0.128,
  y: 0.67,
  folds: 0.013,
};

const teeShape = tShape(REGULAR, cutArm(sleeve(0.073, 0.077, 0.077, 0.006, 0), 0.72));
const tee = above(neckline(teeShape, 0.083, 0.016), REGULAR.y);
const shirtFit: Fit = { ...REGULAR, chest: 0.188, y: 0.655 };
const shirtShape = above(
  neckline(tShape(shirtFit, cutArm(sleeve(0.072, 0.063, 0.05, 0.012), 1.9)), 0.07, 0.012),
  0.655,
);
const cuffs = (r: number, from: number, to: number): Sdf =>
  cutArm(
    (x, y, z) => {
      const [t, d] = along(Math.abs(x), y, z, ELBOW, WRIST);
      return smax(d - r, (from - 1 - t) * 0.2, 0.006);
    },
    to,
    0.006,
  );
const knitFit: Fit = {
  chest: 0.2,
  waist: 0.2,
  hem: 0.19,
  depth: 0.146,
  y: 0.69,
  folds: 0.017,
};
const knitShape = above(
  neckline(
    tShape(knitFit, cutArm(sleeve(0.082, 0.08, 0.066, 0.017), 1.86), 0.045, 0.024),
    0.082,
    0.004,
  ),
  0.705,
  0.03,
);
const waistband = (w: number, d: number, y0: number, y1: number): Sdf =>
  below(
    above(
      loft(
        () => w,
        () => d,
        2.35,
      ),
      y0,
      0.012,
    ),
    y1,
    0.012,
  );

const hood = soft(
  0.03,
  (x, y, z) => {
    const a = Math.atan2(x, -(z + 0.005)); // 0 at the back
    const back = step(2.6, 0.4, Math.abs(a));
    const r = 0.088 + back * 0.028;
    const q = Math.hypot(x, z + 0.005) - r;
    const h = y - (1.222 + z * -0.12 - back * 0.012);
    const tube = 0.027 + back * 0.02;
    return Math.hypot(q, h * (1 - back * 0.25)) - tube + 0.006 * crease(x * 18, y * 12, z * 14);
  },
  ell([0, 1.165, -0.142], [0.088, 0.075, 0.045]),
);

function open(f: Sdf, gap: (y: number) => number, wall = 0.018): Sdf {
  return (x, y, z) => {
    const d = f(x, y, z);
    const shell = smax(d, -(d + wall), 0.006);
    return smax(shell, Math.min(gap(y) - Math.abs(x), z + 0.02), 0.012);
  };
}
/** Hollow at the hem but solid in the arms, so the layer underneath can be seen. */
const jacketFit: Fit = {
  chest: 0.216,
  waist: 0.216,
  hem: 0.204,
  depth: 0.165,
  y: 0.7,
  folds: 0.017,
};
const jacketSleeves = cutArm(sleeve(0.094, 0.087, 0.07, 0.018), 1.88);
const jacketTrunk = soft(0.045, trunk(jacketFit), grow(torso, 0.036));
const jacketOuter = soft(0.03, jacketTrunk, jacketSleeves);
const jacketGap = curve([
  [0.6, 0.075],
  [0.9, 0.062],
  [1.1, 0.058],
  [1.24, 0.07],
]);
const jacket = above(
  neckline(soft(0.03, open(jacketTrunk, jacketGap, 0.02), jacketSleeves), 0.086, 0.0),
  0.715,
  0.012,
);
const coatFit: Fit = {
  chest: 0.216,
  waist: 0.212,
  hem: 0.226,
  depth: 0.168,
  y: 0.4,
  folds: 0.013,
};
const coatTrunk = trunk(coatFit);
const coatSkirt = loft(
  curve([
    [0.8, 0.216],
    [0.6, 0.232],
    [0.36, 0.262],
  ]),
  curve([
    [0.8, 0.17],
    [0.6, 0.178],
    [0.36, 0.2],
  ]),
  2.35,
);
const coatBody: Sdf = soft(
  0.045,
  (x, y, z) => {
    const drape =
      step(0.72, 0.42, y) * 0.011 * Math.sin(Math.atan2(x, z) * 9 + noise(x * 4, 1, z * 4) * 3);
    return y > 0.78
      ? coatTrunk(x, y, z)
      : mix(coatSkirt(x, y, z) - drape, coatTrunk(x, y, z), step(0.68, 0.78, y));
  },
  grow(torso, 0.036),
);
const coatSleeves = cutArm(sleeve(0.092, 0.084, 0.07, 0.013), 1.93);
const coatOuter = soft(0.022, coatBody, coatSleeves);
const coatGap = curve([
  [0.35, 0.1],
  [0.7, 0.068],
  [0.95, 0.045],
  [1.15, 0.062],
  [1.25, 0.075],
]);
const coat = above(
  neckline(soft(0.022, open(coatBody, coatGap, 0.02), coatSleeves), 0.086, 0),
  0.385,
  0.012,
);
const lapel = panel(coatOuter, 0.013, (x, y) =>
  Math.max(
    Math.abs(x) - (coatGap(y) + 0.012 + clamp((y - 0.93) / 0.2) * 0.062),
    0.93 - y,
    y - 1.19 + Math.abs(x) * 0.25,
    (coatGap(y) - Math.abs(x)) * 1,
  ),
);

function trousers(rh: number, rk: number, ra: number, folds: number, hem: number): Sdf {
  const hips = loft(
    curve([
      [0.9, 0.146],
      [0.8, 0.162],
      [0.7, 0.178],
      [0.6, 0.178],
    ]),
    curve([
      [0.9, 0.105],
      [0.8, 0.119],
      [0.7, 0.124],
      [0.6, 0.1],
    ]),
    2.25,
  );
  const seat = below(above(hips, 0.655, 0.05), 0.885, 0.008);
  return above(
    (x, y, z) => {
      const ax = Math.abs(x);
      const [t1, d1] = along(ax, y, z, HIP, KNEE);
      const [t2, d2] = along(ax, y, z, KNEE, [ANKLE[0], 0.03, -0.036]);
      const limb = smin(d1 - mix(rh, rk, t1), d2 - mix(rk, ra, t2), 0.04);
      const knee = Math.exp(-(((y - 0.4) / 0.09) ** 2)) * 0.75;
      const ankle = step(0.3, 0.1, y);
      const crotch =
        Math.exp(-(((y - 0.63) / 0.07) ** 2)) * step(0.17, 0.03, ax) * step(-0.02, 0.05, z);
      const c1 = crease(x * 9 + 2, y * 25 + z * 12 * Math.sign(x || 1), z * 9);
      const c2 = crease(x * 8 + 9, y * 22 + ax * 34, z * 6);
      const d = smin(limb, seat(x, y, z), 0.035);
      return d - folds * ((knee + ankle) * (c1 - 0.42) + crotch * 0.8 * (c2 - 0.5));
    },
    hem,
    0.008,
  );
}
const jeans = trousers(0.095, 0.085, 0.083, 0.017, 0.062);
const slacks = trousers(0.092, 0.077, 0.073, 0.009, 0.066);
const shortsShape = trousers(0.1, 0.108, 0.1, 0.012, 0.44);
const LEGS: [V3, V3] = [
  [-0.27, 0.0, -0.2],
  [0.27, 0.94, 0.22],
];
const belt = (y0: number, y1: number, by: number): Sdf => {
  const f = loft(
    curve([
      [0.9, 0.146 + by],
      [0.8, 0.162 + by],
    ]),
    curve([
      [0.9, 0.105 + by],
      [0.8, 0.119 + by],
    ]),
    2.25,
  );
  return (x, y, z) => smax(f(x, y, z), Math.max(y0 - y, y - y1), 0.005);
};

const pleats =
  (count: number, deep: number, from: number, to: number) => (x: number, y: number, z: number) =>
    step(from, to, y) * deep * (Math.abs(((Math.atan2(x, z) * count) / Math.PI) % 2) - 1);
const skirtShape = loft(
  curve([
    [0.9, 0.16],
    [0.8, 0.178],
    [0.6, 0.222],
    [0.4, 0.262],
  ]),
  curve([
    [0.9, 0.118],
    [0.8, 0.136],
    [0.6, 0.182],
    [0.4, 0.222],
  ]),
  2.1,
);
const skirtPleat = pleats(14, 0.013, 0.86, 0.6);
const skirt = below(
  above((x, y, z) => skirtShape(x, y, z) + skirtPleat(x, y, z), 0.44, 0.006),
  0.885,
  0.006,
);

const dressTrunk = trunk({
  chest: 0.178,
  waist: 0.153,
  hem: 0.18,
  depth: 0.122,
  y: 0.66,
  folds: 0.008,
});
const dressSkirt = loft(
  curve([
    [0.95, 0.15],
    [0.86, 0.152],
    [0.74, 0.186],
    [0.55, 0.252],
    [0.36, 0.292],
  ]),
  curve([
    [0.95, 0.118],
    [0.86, 0.118],
    [0.74, 0.146],
    [0.55, 0.21],
    [0.36, 0.25],
  ]),
  2.1,
);
const dress = above(
  neckline(
    soft(
      0.03,
      (x, y, z) => {
        const a = Math.atan2(x, z);
        const wave = step(0.82, 0.45, y) * 0.016 * Math.sin(a * 11 + Math.sin(a * 3) * 1.2);
        return mix(dressSkirt(x, y, z) - wave, dressTrunk(x, y, z), step(0.84, 0.92, y));
      },
      cutArm(sleeve(0.07, 0.074, 0.07, 0.007, 0), 0.5),
      below(above(grow(torso, 0.012), 1.0), 1.4),
    ),
    0.094,
    0.03,
  ),
  0.4,
  0.008,
);
const kurtaSkirt = loft(
  curve([
    [0.9, 0.18],
    [0.7, 0.198],
    [0.4, 0.22],
  ]),
  curve([
    [0.9, 0.132],
    [0.7, 0.146],
    [0.4, 0.156],
  ]),
  2.4,
);
const kurtaTrunk = trunk({ ...REGULAR, y: 0.6 });
const kurtaShape = neckline(
  soft(
    0.035,
    (x, y, z) => {
      const slit = step(0.62, 0.42, y) * step(0.045, 0, Math.abs(z)) * 0.02;
      const fall = step(0.75, 0.45, y) * 0.007 * Math.sin(Math.atan2(x, z) * 8 + x * 9);
      return mix(kurtaSkirt(x, y, z) - fall + slit, kurtaTrunk(x, y, z), step(0.76, 0.9, y));
    },
    cutArm(sleeve(0.075, 0.066, 0.058, 0.012), 1.9),
    grow(torso, 0.013),
  ),
  0.073,
  0.004,
);
const kurta = above(kurtaShape, 0.43, 0.008);

/* ---------------------------------- Shoes --------------------------------- */

const FEET: [V3, V3] = [
  [-0.23, -0.01, -0.14],
  [0.23, 0.34, 0.24],
];
/** A sole-shaped slab: longer than it is wide, slightly pinched at the arch. */
const slab = (y0: number, y1: number, r: number, toe: number, heel = -0.055): Sdf =>
  footFrame((x, y, z) => {
    const t = clamp((z - heel) / (toe - heel));
    const width =
      r * (0.9 + 0.17 * step(0.35, 0.8, t) - 0.07 * Math.exp(-(((t - 0.4) / 0.18) ** 2)));
    const d = Math.hypot(x, z - mix(heel, toe, t)) - width;
    return smax(d, Math.max(y0 - y, y - y1), 0.012);
  });
const sneaker = footFrame(
  soft(
    0.035,
    cone([0, 0.066, -0.047], [0, 0.056, 0.105], 0.052, 0.044),
    cone([0, 0.135, -0.022], [0, 0.075, -0.024], 0.05, 0.052),
    cone([0, 0.128, 0.02], [0, 0.072, 0.09], 0.03, 0.034),
  ),
);
const laces = footFrame((x, y, z) => {
  let d = Infinity;
  for (let i = 0; i < 4; i++) {
    const t = i / 3;
    const zz = mix(0.043, 0.093, t);
    const yy = mix(0.143, 0.111, t);
    const [, dist] = along(Math.abs(x), y, z, [0, yy + 0.001, zz], [0.027, yy - 0.012, zz]);
    d = Math.min(d, dist - 0.0058);
  }
  return d;
});
const boot = footFrame(
  soft(0.03, cone([0, 0.075, -0.045], [0, 0.066, 0.1], 0.055, 0.05), (x, y, z) => {
    const d = cone([0, 0.27, -0.018], [0, 0.08, -0.02], 0.062, 0.058)(x, y, z);
    return smax(d, y - 0.272, 0.008) - 0.004 * crease(x * 12, y * 34, z * 12) * step(0.25, 0.12, y);
  }),
);
const oxford = footFrame(
  soft(
    0.03,
    cone([0, 0.06, -0.047], [0, 0.046, 0.118], 0.047, 0.035),
    cone([0, 0.115, -0.024], [0, 0.07, -0.024], 0.045, 0.048),
    cone([0, 0.108, 0.02], [0, 0.06, 0.09], 0.028, 0.032),
  ),
);
const straps = footFrame(
  union(
    (x, y, z) => {
      const d = Math.hypot(x, (y - 0.034) * 1.05) - 0.054;
      return smax(Math.abs(d) - 0.007, Math.max(Math.abs(z - 0.075) - 0.018, 0.02 - y), 0.004);
    },
    (x, y, z) => {
      const d = Math.hypot(x, (y - 0.04) * 0.75, 0) - 0.053;
      return smax(Math.abs(d) - 0.007, Math.max(Math.abs(z - 0.018) - 0.015, 0.02 - y), 0.004);
    },
  ),
);

/* ------------------------------- Accessories ------------------------------ */

const HEAD: [V3, V3] = [
  [-0.36, 1.2, -0.36],
  [0.36, 1.96, 0.42],
];
/** The line a cap sits on. Hair above it is hidden at run time (see CAP_LINE in figure.ts). */
const capLine = (z: number) => 1.625 + z * 0.12;
const capCrown: Sdf = (x, y, z) => {
  const dome = ell([0, 1.6, -0.015], [0.262, 0.25, 0.262])(x, y, z);
  const seam = 0.004 * step(0.02, 0, Math.abs(Math.sin(Math.atan2(x, z + 0.015) * 3)) * 0.2);
  return smax(dome + seam, capLine(z) - y, 0.012);
};
const capBrim: Sdf = (x, y, z) => {
  const out = Math.hypot(x / 0.2, (z - 0.17) / 0.235) - 1;
  const h = y - (1.652 - x * x * 1.5 - Math.max(0, z - 0.2) * 0.12);
  return smax(smax(out * 0.2, Math.abs(h) - 0.009, 0.008), 0.18 - z, 0.01);
};
const lens: Sdf = mirror((x, y, z) => {
  const q =
    ((Math.abs(x - 0.09) / 0.073) ** 2.8 + (Math.abs(y - 1.488) / 0.052) ** 2.8) ** (1 / 2.8);
  return smax((q - 1) * 0.052, Math.abs(z - (0.222 - x * x * 1.3)) - 0.007, 0.006);
});
const frames: Sdf = mirror(
  union(
    cone([0, 1.505, 0.222], [0.03, 1.502, 0.221], 0.0075),
    cone([0.16, 1.51, 0.188], [0.236, 1.5, -0.01], 0.0075),
  ),
);
const bag: Sdf = (x, y, z) => {
  const q = [Math.abs(x - 0.352) - 0.034, Math.abs(y - 0.475) - 0.082, Math.abs(z - 0.045) - 0.105];
  return Math.hypot(...q.map((v) => Math.max(v, 0))) + Math.min(Math.max(...q), 0) - 0.02;
};
const handles: Sdf = (x, y, z) => {
  const q = Math.hypot(z - 0.045, (y - 0.565) * 0.72) - 0.05;
  return smax(Math.hypot(q, x - 0.335) - 0.0095, 0.55 - y, 0.004);
};
const wrist =
  (r: number, tube: number): Sdf =>
  (x, y, z) => {
    const c = ELBOW.map((v, i) => mix(v, WRIST[i]!, 0.97)) as V3;
    const dir = ELBOW.map((v, i) => WRIST[i]! - v);
    const len = Math.hypot(...dir);
    const p = [x - c[0], y - c[1], z - c[2]];
    const h = p.reduce((s, v, i) => s + (v * dir[i]!) / len, 0);
    const radial = Math.sqrt(Math.max(0, p.reduce((s, v) => s + v * v, 0) - h * h));
    return smax(Math.abs(radial - r) - tube, Math.abs(h) - tube * 1.7, 0.004);
  };

/* ---------------------------------- Hair ---------------------------------- */

/** Skull offset, cut away from the face and neck. Locks are laid over it in locks.ts. */
export const scalp =
  (by: number, napeAt = 1.395, back = 0): Sdf =>
  (x, y, z) => {
    const cap = grow(ell([0, 1.56, -0.012], [0.222, 0.222, 0.222]), by)(x, y, z);
    // Hairline: high over the brow, down in front of the ears, round behind them to the nape.
    const face = back + z - (y > 1.6 ? 0.02 + (y - 1.6) * 1.9 : 0.02 - (1.6 - y) * 0.42);
    const nape = napeAt - y;
    return smax(smax(cap, face, 0.03), nape, 0.03);
  };
const bunCenter: V3 = [0, 1.845, -0.12];
const combed: Sdf = (x, y, z) => {
  // Fine grooves that run from the hairline up to the bun.
  const a = Math.atan2(x, z - bunCenter[2] - 0.0001);
  const groove = 0.0045 * Math.abs(Math.sin(a * 15 + noise(x * 5, y * 5, z * 5) * 2));
  return scalp(0.022)(x, y, z) + groove;
};
const bun: Sdf = (x, y, z) => {
  const a = Math.atan2(x, z - bunCenter[2]);
  return (
    ell(bunCenter, [0.092, 0.08, 0.092])(x, y, z) +
    0.006 * Math.abs(Math.sin(a * 4 + (y - bunCenter[1]) * 34))
  );
};
function curls(): Sdf {
  const balls: [V3, number][] = [];
  const count = 150;
  for (let i = 0; i < count; i++) {
    const u = 1 - (2 * (i + 0.5)) / count;
    const a = i * 2.399963;
    const s = Math.sqrt(1 - u * u);
    const n: V3 = [Math.cos(a) * s, u, Math.sin(a) * s];
    const p: V3 = [n[0] * 0.244, 1.572 + n[1] * 0.246, -0.02 + n[2] * 0.244];
    if (p[1] < 1.42 || (p[2] > 0.02 + Math.max(0, p[1] - 1.62) * 2 && p[1] < 1.72)) continue;
    balls.push([p, 0.043 + noise(i * 3.1, 2, 5) * 0.022]);
  }
  return (x, y, z) => {
    let d = scalp(0.02)(x, y, z);
    for (const [c, r] of balls) {
      const q = Math.hypot(x - c[0], y - c[1], z - c[2]);
      if (q - r < d + 0.02) d = smin(d, q - r - 0.003 * Math.sin((x + y) * 120), 0.01);
    }
    return d;
  };
}

/* ---------------------------------- Parts --------------------------------- */

const undershirt = above(
  neckline(grow(soft(0.045, torso, cutArm(mirror(grow(arm, 0.004)), 0.12)), 0.006), 0.085, 0.03),
  0.78,
);
const undershorts = below(
  above(grow(soft(0.045, torso, mirror(leg)), 0.009), 0.52, 0.006),
  0.86,
  0.006,
);

export const PARTS: Record<string, Part[]> = {
  body: [
    part(
      "skin",
      soft(0.03, neck, soft(0.045, torso, mirror(arm), mirror(leg))),
      [
        [-0.36, 0.03, -0.2],
        [0.36, 1.34, 0.2],
      ],
      0.012,
    ),
    part("skin", (x, y, z) => smax(soft(0.03, head, neck)(x, y, z), 1.2 - y, 0.01), HEAD, 0.0095),
    part(
      "skin",
      mirror(hand),
      [
        [-0.37, 0.56, -0.03],
        [0.37, 0.79, 0.13],
      ],
      0.0055,
    ),
    part("skin", foot, FEET, 0.0095),
  ],
  "under-top": [part("under", undershirt)],
  "under-bottom": [part("under", undershorts, LEGS)],
  tee: [part("main", tee), part("trim", ring(1.216, 0.083, 0.0105, 0.2))],
  polo: [
    part("main", tee),
    part("trim", collar(0.07, 0.16), TOP, 0.006),
    part(
      "trim",
      panel(teeShape, 0.005, (x, y) => Math.max(Math.abs(x) - 0.017, 1.05 - y, y - 1.21)),
    ),
    part("light", buttons(grow(teeShape, 0.005), [1.17, 1.115]), TOP, 0.004),
  ],
  shirt: [
    part("main", shirtShape),
    part("main", collar(0.085, 0.13), TOP, 0.006),
    part("trim", cuffs(0.053, 1.74, 1.95)),
    part(
      "trim",
      panel(shirtShape, 0.005, (x, y) => Math.max(Math.abs(x) - 0.016, 0.665 - y, y - 1.21)),
    ),
    part("light", buttons(grow(shirtShape, 0.005), [1.16, 1.06, 0.96, 0.86, 0.76]), TOP, 0.004),
  ],
  sweater: [
    part("main", knitShape),
    part("trim", ring(1.226, 0.081, 0.017, 0.16)),
    part("trim", cuffs(0.05, 1.8, 2.02)),
    part("trim", waistband(0.178, 0.137, 0.668, 0.73)),
  ],
  hoodie: [
    part("main", knitShape),
    part("main", hood),
    part("trim", cuffs(0.05, 1.8, 2.02)),
    part("trim", waistband(0.178, 0.137, 0.668, 0.73)),
    part(
      "main",
      panel(knitShape, 0.011, (x, y) =>
        Math.max(Math.abs(x) - 0.128 + clamp((y - 0.79) / 0.1) * 0.05, 0.745 - y, y - 0.885),
      ),
    ),
    part(
      "light",
      mirror(
        union(
          cone([0.036, 1.195, 0.125], [0.04, 1.07, frontOf(knitShape, 0.04, 1.07) + 0.004], 0.0058),
          cone(
            [0.04, 1.07, frontOf(knitShape, 0.04, 1.07) + 0.004],
            [0.041, 1.045, frontOf(knitShape, 0.041, 1.045) + 0.004],
            0.0085,
          ),
        ),
      ),
      TOP,
      0.0055,
    ),
  ],
  jacket: [
    part("main", jacket, TOP, 0.0095),
    part("trim", collar(0.03, 0.72, 0.016), TOP, 0.006),
    part("trim", cuffs(0.056, 1.82, 2.03)),
    part(
      "trim",
      open(waistband(0.197, 0.16, 0.672, 0.74), () => 0.073, 0.02),
      TOP,
      0.0095,
    ),
    part(
      "metal",
      panel(jacketOuter, 0.002, (x, y) =>
        Math.max(Math.abs(Math.abs(x) - jacketGap(y) - 0.012) - 0.006, 0.69 - y, y - 1.17),
      ),
      TOP,
      0.007,
    ),
  ],
  coat: [
    part(
      "main",
      coat,
      [
        [-0.42, 0.34, -0.27],
        [0.42, 1.3, 0.27],
      ],
      0.0105,
    ),
    part("trim", lapel, TOP, 0.008),
    part("trim", collar(0.075, 0.95, 0.01), TOP, 0.006),
    part(
      "dark",
      mirror(buttons(grow(coatOuter, 0.002), [0.88, 0.76, 0.64], 0.095, 0.012)),
      [
        [-0.2, 0.55, 0.05],
        [0.2, 0.95, 0.3],
      ],
      0.005,
    ),
    part(
      "trim",
      panel(coatOuter, 0.007, (x, y) =>
        Math.max(
          Math.abs(Math.abs(x) - 0.172) - 0.048,
          Math.abs(y - 0.735 + Math.abs(x) * 0.1) - 0.019,
        ),
      ),
      [
        [-0.3, 0.6, 0.0],
        [0.3, 0.85, 0.3],
      ],
      0.008,
    ),
  ],
  jeans: [
    part("main", jeans, LEGS),
    part("trim", belt(0.845, 0.893, 0.004), LEGS),
    part(
      "trim",
      mirror((x, y, z) => {
        const [, d] = along(x, y, z, KNEE, [ANKLE[0], 0.03, -0.036]);
        return smax(d - 0.0915, Math.max(0.058 - y, y - 0.105), 0.008);
      }),
      LEGS,
    ),
    part("metal", buttons(belt(0.845, 0.893, 0.004), [0.869], 0, 0.0095), LEGS, 0.004),
  ],
  trousers: [part("main", slacks, LEGS), part("trim", belt(0.85, 0.893, 0.003), LEGS)],
  shorts: [part("main", shortsShape, LEGS), part("trim", belt(0.85, 0.893, 0.004), LEGS)],
  skirt: [
    part("main", skirt, [
      [-0.31, 0.4, -0.28],
      [0.31, 0.92, 0.28],
    ]),
    part("trim", belt(0.85, 0.893, 0.02), LEGS),
  ],
  dress: [
    part("main", dress, [
      [-0.36, 0.36, -0.31],
      [0.36, 1.32, 0.31],
    ]),
    part("trim", (x, y, z) =>
      smax(
        Math.min(dressTrunk(x, y, z), dressSkirt(x, y, z)) - 0.007,
        Math.abs(y - 0.878) - 0.014,
        0.006,
      ),
    ),
  ],
  kurta: [
    part("main", kurta, [
      [-0.42, 0.38, -0.22],
      [0.42, 1.32, 0.24],
    ]),
    part("trim", collar(0.004, 0.2, 0.014), TOP, 0.006),
    part(
      "trim",
      panel(kurtaShape, 0.005, (x, y) => Math.max(Math.abs(x) - 0.021, 0.96 - y, y - 1.225)),
    ),
    part("metal", buttons(grow(kurtaShape, 0.005), [1.18, 1.11, 1.04]), TOP, 0.004),
  ],
  sneakers: [
    part("main", (x, y, z) => smax(sneaker(x, y, z), 0.028 - y, 0.006), FEET, 0.0085),
    part("light", slab(0, 0.042, 0.055, 0.112), FEET, 0.0085),
    part(
      "light",
      footFrame((x, y, z) => smax(smax(sneakerToe(x, y, z), 0.118 - z, 0.006), y - 0.078, 0.01)),
      FEET,
      0.007,
    ),
    part("light", laces, FEET, 0.005),
    part(
      "trim",
      footFrame((x, y, z) =>
        smax(sneakerToe(x, y, z), Math.max(z + 0.062, Math.abs(y - 0.1) - 0.032), 0.006),
      ),
      FEET,
      0.007,
    ),
  ],
  boots: [
    part("main", (x, y, z) => smax(boot(x, y, z), 0.03 - y, 0.006), FEET, 0.0085),
    part("dark", slab(0, 0.04, 0.059, 0.108), FEET, 0.0085),
    part(
      "trim",
      footFrame((x, y, z) =>
        smax(
          cone([0, 0.27, -0.018], [0, 0.24, -0.018], 0.067, 0.067)(x, y, z),
          Math.abs(y - 0.262) - 0.014,
          0.006,
        ),
      ),
      FEET,
      0.007,
    ),
  ],
  shoes: [
    part("main", (x, y, z) => smax(oxford(x, y, z), 0.02 - y, 0.006), FEET, 0.0085),
    part("dark", slab(0, 0.026, 0.049, 0.115), FEET, 0.0085),
    part("dark", laces2(), FEET, 0.005),
  ],
  sandals: [
    part("dark", slab(0, 0.026, 0.052, 0.102), FEET, 0.0085),
    part("main", straps, FEET, 0.006),
  ],
  cap: [
    part("main", capCrown, HEAD),
    part("trim", capBrim, HEAD, 0.008),
    part("trim", ell([0, 1.85, -0.015], [0.014, 0.01, 0.014]), HEAD, 0.006),
  ],
  sunglasses: [part("dark", lens, HEAD, 0.006), part("main", frames, HEAD, 0.006)],
  bag: [
    part("main", bag, [
      [0.25, 0.33, -0.12],
      [0.45, 0.62, 0.2],
    ]),
    part(
      "trim",
      handles,
      [
        [0.28, 0.5, -0.05],
        [0.4, 0.72, 0.14],
      ],
      0.006,
    ),
  ],
  watch: [
    part(
      "main",
      wrist(0.036, 0.007),
      [
        [0.22, 0.68, -0.06],
        [0.38, 0.84, 0.12],
      ],
      0.005,
    ),
    part(
      "light",
      ell([0.337, 0.763, 0.035], [0.008, 0.022, 0.022]),
      [
        [0.3, 0.72, 0],
        [0.37, 0.81, 0.08],
      ],
      0.004,
    ),
  ],
  necklace: [
    part(
      "main",
      (x, y, z) => {
        const zz = z + 0.005;
        const a = Math.atan2(x, zz);
        const front = step(1.6, 0, Math.abs(a));
        const r = 0.085 + front * 0.045;
        return Math.hypot(Math.hypot(x, zz) - r, y - (1.215 - front * 0.045)) - 0.0062;
      },
      TOP,
      0.005,
    ),
  ],
  belt: [
    part("main", belt(0.852, 0.888, 0.009), LEGS, 0.008),
    part(
      "metal",
      (x, y, z) => {
        const q = Math.max(Math.abs(x) - 0.024, Math.abs(y - 0.87) - 0.021);
        const hole = Math.max(Math.abs(x) - 0.014, Math.abs(y - 0.87) - 0.011);
        return smax(Math.max(q, -hole), Math.abs(z - 0.118) - 0.012, 0.003);
      },
      LEGS,
      0.0045,
    ),
  ],
  "hair-bun": [part("main", combed, HEAD, 0.008), part("main", bun, HEAD, 0.008)],
  "hair-curls": [part("main", curls(), HEAD, 0.0095)],
};

function sneakerToe(x: number, y: number, z: number) {
  return (
    soft(
      0.035,
      cone([0, 0.066, -0.047], [0, 0.056, 0.105], 0.052, 0.044),
      cone([0, 0.135, -0.022], [0, 0.075, -0.024], 0.05, 0.052),
    )(x, y, z) - 0.0045
  );
}
function laces2(): Sdf {
  return footFrame((x, y, z) => {
    let d = Infinity;
    for (let i = 0; i < 3; i++) {
      const zz = 0.045 + i * 0.017;
      const yy = 0.121 - i * 0.0125;
      const [, dist] = along(Math.abs(x), y, z, [0, yy, zz], [0.022, yy - 0.01, zz]);
      d = Math.min(d, dist - 0.0042);
    }
    return d;
  });
}
