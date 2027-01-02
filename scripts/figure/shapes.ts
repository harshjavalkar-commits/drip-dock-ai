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
const ELBOW: V3 = [0.246, 0.94, -0.02];
const WRIST: V3 = [0.286, 0.752, 0.03];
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

/*
 * Folds are placed by hand as smooth waves where cloth really gathers: inside the elbow, above
 * the cuff, behind the knee, over the shoe. Random noise was tried first. The flat-tone shading
 * turned it into blotches that looked like stains.
 */
const bell = (v: number, width: number) => Math.exp(-((v / width) ** 2));
/** A soft ridge-and-valley wave around zero, a little sharper in the valley. */
const wave = (phase: number) => (Math.exp(0.8 * Math.sin(phase)) - 1.166) * 0.62;

const UPPER = Math.hypot(...ELBOW.map((v, i) => v - SHOULDER[i]!));
const LOWER = Math.hypot(...WRIST.map((v, i) => v - ELBOW[i]!));
const axis = (a: V3, b: V3) => {
  const d = b.map((v, i) => v - a[i]!);
  const l = Math.hypot(...d);
  return d.map((v) => v / l) as V3;
};
const UP_ARM = axis(SHOULDER, ELBOW);
const FOREARM = axis(ELBOW, WRIST);
const dot = (x: number, y: number, z: number, o: V3, d: V3) =>
  (x - o[0]) * d[0] + (y - o[1]) * d[1] + (z - o[2]) * d[2];
/** Runs through the elbow smoothly, so folds don't tear where the two halves meet. */
const BEND = axis([0, 0, 0], UP_ARM.map((v, i) => v + FOREARM[i]!) as V3);

/** Cuts sleeves square. `at` is metres from the elbow: negative is on the upper arm. */
const armCut = (at: number): Sdf => {
  const [o, d] = at < 0 ? [SHOULDER, UP_ARM] : [ELBOW, FOREARM];
  const length = at < 0 ? UPPER + at : at;
  return (x, y, z) => dot(Math.abs(x), y, z, o, d) - length;
};
const CUFF = LOWER + 0.03;
/** Cuts a shape with a plane or another shape and rolls a neat hem along the edge. */
const hem =
  (f: Sdf, cut: Sdf, roll = 0.006): Sdf =>
  (x, y, z) => {
    const d = f(x, y, z);
    const c = cut(x, y, z);
    return smin(smax(d, c, 0.006), Math.hypot(d + roll * 0.7, c + roll) - roll, 0.004);
  };
/**
 * A sleeve with its own hem, cut `to` metres from the elbow (negative: on the upper arm). It is
 * cut before it joins the trunk, so the cut can't nick the side of the body.
 */
function sleeve(ra: number, re: number, rw: number, folds: number, to: number, roll = 0.006): Sdf {
  const end = WRIST.map((v, i) => v + FOREARM[i]! * 0.07) as V3;
  const tube: Sdf = (x, y, z) => {
    const ax = Math.abs(x);
    const [t1, d1] = along(ax, y, z, SHOULDER, ELBOW);
    const [t2, d2] = along(ax, y, z, ELBOW, end);
    const d = smin(d1 - mix(ra, re, t1), d2 - mix(re, rw, t2), 0.035);
    if (!folds) return d;
    const at = dot(ax, y, z, ELBOW, BEND); // Metres past the elbow
    const tilt = (z - ELBOW[2]) * 34 + (ax - 0.25) * 20 * Math.sign(x || 1);
    const elbow = bell(at - 0.005, 0.062) * (0.55 + 0.45 * step(-0.06, 0.04, z));
    const cuff = bell(at - LOWER + 0.045, 0.045) * 0.75;
    return d - folds * (elbow * wave(at * 128 + tilt) + cuff * wave(at * 165 - tilt * 0.8 + 1));
  };
  return hem(tube, armCut(to), roll);
}
const floorAt =
  (y0: number, dip = 0): Sdf =>
  (_x, y, z) =>
    y0 - dip * Math.abs(z) - y;
const above =
  (f: Sdf, y0: number, round = 0.01): Sdf =>
  (x, y, z) =>
    smax(f(x, y, z), y0 - y, round);
const below =
  (f: Sdf, y1: number, round = 0.01): Sdf =>
  (x, y, z) =>
    smax(f(x, y, z), y - y1, round);

/** The opening for the neck. Deeper at the front. */
const opening = (r: number, drop: number): Sdf => {
  const hole = ell([0, 1.262, 0.012], [r, 0.056 + drop, r]);
  return (x, y, z) => -hole(x, y, z);
};
const neckline =
  (f: Sdf, r: number, drop: number): Sdf =>
  (x, y, z) =>
    smax(smax(f(x, y, z), y - 1.255, 0.006), opening(r, drop)(x, y, z), 0.008);
/** A band sewn exactly along the edge where the opening meets the cloth. */
const neckband =
  (f: Sdf, r: number, drop: number, width: number): Sdf =>
  (x, y, z) =>
    smax(
      Math.hypot(f(x, y, z) + 0.002, opening(r, drop)(x, y, z) * 0.62) - width,
      Math.max(1.1 - y, y - 1.262),
      0.004,
    );

type Fit = { chest: number; waist: number; hem: number; depth: number; folds: number };
function trunk({ chest, waist, hem: hemW, depth, folds }: Fit): Sdf {
  const shape = loft(
    curve([
      [1.27, 0.062],
      [1.225, 0.084],
      [1.18, 0.142],
      [1.12, chest * 0.97],
      [1.04, chest],
      [0.9, waist],
      [0.74, hemW],
      [0.55, hemW],
    ]),
    curve([
      [1.27, 0.062],
      [1.225, 0.08],
      [1.17, 0.102],
      [1.08, depth],
      [0.92, depth * 0.96],
      [0.74, depth * 1.02],
      [0.55, depth * 1.02],
    ]),
    2.35,
  );
  return (x, y, z) => {
    const d = shape(x, y, z);
    if (!folds) return d;
    const ax = Math.abs(x);
    // Two pulls fall from each armpit, and the hem swings in a few wide drapes.
    const pull = bell(ax - 0.148, 0.05) * step(1.1, 1.02, y) * step(0.84, 0.96, y);
    const a = Math.atan2(x, z);
    const drape = step(0.93, 0.7, y);
    return (
      d -
      folds *
        (pull * wave(y * 74 + ax * 62 * (z > 0 ? 1 : 0.8)) * 0.8 +
          drape * (Math.sin(a * 5 + 0.7 + Math.sin(a * 2) * 0.9) + 0.4) * 0.75)
    );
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
/** Small things on the middle of the front get their own fine grid. */
const FRONT: [V3, V3] = [
  [-0.03, 0.64, 0.04],
  [0.03, 1.24, 0.19],
];
const part = (paint: Part["paint"], sdf: Sdf, box: [V3, V3] = TOP, cell = 0.0078): Part => ({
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
const buttons = (on: Sdf, ys: number[], x = 0, r = 0.0078): Sdf =>
  union(...ys.map((y) => ell([x, y, frontOf(on, x, y) + 0.002], [r, r, 0.0055] as V3)));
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
    const dip = step(0.95, 0.3, angle) * size * 0.8;
    const top = 1.27 + lift - step(0.9, 0.1, angle) * 0.022;
    const bottom = 1.222 + lift - size * 0.35 - dip;
    const lean = clamp((top - y) / (top - bottom), -0.3, 1.2);
    const r = 0.073 + lean * (0.04 + size * 0.42) + step(1.2, 0.2, angle) * lean * 0.016;
    const wall = Math.abs(Math.hypot(x, zz * 1.04) - r) - 0.0105;
    const cut = open + lean * 0.42 - angle;
    return smax(smax(wall, Math.max(y - top, bottom - y), 0.008), cut * 0.075, 0.006);
  };
}

/** Trunk, sleeves and the slope of the shoulders, which hangs a little clear of the body. */
const tShape = (fit: Fit, arms: Sdf, k = 0.03, clear = 0.012) =>
  soft(k, trunk(fit), arms, grow(torso, clear));
const cuffBand = (r: number, length: number, to = CUFF + 0.004): Sdf => {
  const end = WRIST.map((v, i) => v + FOREARM[i]! * 0.07) as V3;
  return (x, y, z) => {
    const ax = Math.abs(x);
    const h = dot(ax, y, z, ELBOW, FOREARM);
    const [, d] = along(ax, y, z, ELBOW, end);
    return smax(d - r, Math.max(to - length - h, h - to), 0.007);
  };
};
const REGULAR: Fit = { chest: 0.179, waist: 0.174, hem: 0.185, depth: 0.128, folds: 0.004 };
const teeShape = tShape(REGULAR, sleeve(0.068, 0.067, 0.06, 0, -0.062));
const tee = neckline(hem(teeShape, floorAt(0.672, 0.07)), 0.08, 0.012);
/** Cuts the arms out of a sleeveless piece and rolls the edge. Nothing is cut below the armpit. */
const armhole: Sdf = (x, y) => Math.abs(x) - 0.136 - step(1.13, 1.045, y) * 0.1;
const tankShape = soft(0.03, trunk(REGULAR), grow(torso, 0.012));
const tank = neckline(hem(hem(tankShape, floorAt(0.672, 0.07)), armhole, 0.005), 0.108, 0.012);
/** A T-shirt with a wide neck, for necklines read from the photo. */
const scoop = neckline(hem(teeShape, floorAt(0.672, 0.07)), 0.108, 0.012);
const shirtShape = tShape(REGULAR, sleeve(0.068, 0.057, 0.046, 0.005, CUFF));
const shirtCut: Sdf = (x, y) => 0.7 - y - 0.045 * bell(x, 0.1); // Shirt tails
const shirt = neckline(hem(shirtShape, shirtCut, 0.005), 0.07, 0.01);
const knitFit: Fit = { chest: 0.19, waist: 0.19, hem: 0.184, depth: 0.136, folds: 0.006 };
const knitShape = tShape(
  knitFit,
  sleeve(0.077, 0.071, 0.058, 0.0075, CUFF - 0.022, 0.008),
  0.04,
  0.022,
);
const knit = neckline(above(knitShape, 0.712, 0.03), 0.082, 0.004);
const waistband = (w: number, d: number, y0: number, y1: number): Sdf => {
  const f = loft(
    () => w,
    () => d,
    2.35,
  );
  return (x, y, z) => smax(f(x, y, z), Math.max(y0 - y, y - y1), 0.012);
};

const hood = soft(
  0.03,
  (x, y, z) => {
    const a = Math.atan2(x, -(z + 0.005)); // 0 at the back
    const back = step(2.6, 0.4, Math.abs(a));
    const r = 0.088 + back * 0.028;
    const q = Math.hypot(x, z + 0.005) - r;
    const h = y - (1.222 + z * -0.12 - back * 0.012);
    const tube = 0.027 + back * 0.02;
    return Math.hypot(q, h * (1 - back * 0.25)) - tube - 0.003 * wave(a * 4 + y * 30);
  },
  ell([0, 1.165, -0.138], [0.088, 0.075, 0.045]),
);

function open(f: Sdf, gap: (y: number) => number, wall = 0.018): Sdf {
  return (x, y, z) => {
    const d = f(x, y, z);
    const shell = smax(d, -(d + wall), 0.006);
    const edge = Math.min(gap(y) - Math.abs(x), z + 0.02);
    return smax(shell, edge, 0.01);
  };
}
const jacketFit: Fit = { chest: 0.206, waist: 0.206, hem: 0.2, depth: 0.155, folds: 0.006 };
const jacketSleeves = sleeve(0.088, 0.079, 0.063, 0.008, CUFF - 0.016, 0.008);
const jacketTrunk = soft(0.04, trunk(jacketFit), grow(torso, 0.034));
const jacketOuter = soft(0.026, jacketTrunk, jacketSleeves);
const jacketGap = curve([
  [0.6, 0.07],
  [0.9, 0.058],
  [1.1, 0.054],
  [1.24, 0.07],
]);
const jacket = above(
  neckline(soft(0.026, open(jacketTrunk, jacketGap, 0.02), jacketSleeves), 0.086, 0),
  0.715,
  0.012,
);
const COAT_HEM = 0.36;
const coatBase = trunk({ chest: 0.206, waist: 0.2, hem: 0.208, depth: 0.157, folds: 0.005 });
const coatSkirt = loft(
  curve([
    [0.85, 0.201],
    [0.6, 0.216],
    [0.3, 0.244],
  ]),
  curve([
    [0.85, 0.153],
    [0.6, 0.166],
    [0.3, 0.19],
  ]),
  2.35,
);
const coatBody: Sdf = soft(
  0.04,
  (x, y, z) => {
    const a = Math.atan2(x, z);
    const drape = step(0.78, 0.4, y) * 0.0095 * Math.sin(a * 6 + Math.sin(a * 2 + 1) * 1.1);
    return mix(coatSkirt(x, y, z) - drape, coatBase(x, y, z), step(0.7, 0.86, y));
  },
  below(above(grow(torso, 0.034), 0.95, 0.03), 1.4),
);
const coatSleeves = sleeve(0.087, 0.077, 0.066, 0.006, CUFF + 0.008, 0.007);
const coatOuter = soft(0.022, coatBody, coatSleeves);
const coatGap = curve([
  [0.3, 0.085],
  [0.7, 0.06],
  [0.95, 0.043],
  [1.15, 0.06],
  [1.25, 0.075],
]);
const coat = neckline(
  hem(soft(0.022, open(coatBody, coatGap, 0.02), coatSleeves), floorAt(COAT_HEM), 0.006),
  0.086,
  0,
);
const lapel = panel(coatOuter, 0.012, (x, y) =>
  Math.max(
    Math.abs(x) - (coatGap(y) + 0.012 + clamp((y - 0.93) / 0.2) * 0.058),
    0.93 - y,
    y - 1.19 + Math.abs(x) * 0.25,
    coatGap(y) - Math.abs(x),
  ),
);

/** Where a trouser leg ends: slightly behind the ankle, so it falls over the heel. */
const LEG_END: V3 = [0.103, 0.02, -0.03];
type Leg = {
  thigh: number;
  knee: number;
  hem: number;
  folds: number;
  end: number;
  crease?: number;
};
const waistW: [number, number][] = [
  [0.9, 0.143],
  [0.8, 0.158],
  [0.72, 0.17],
  [0.6, 0.17],
];
const waistD: [number, number][] = [
  [0.9, 0.102],
  [0.8, 0.116],
  [0.72, 0.12],
  [0.6, 0.1],
];
function trousers({ thigh, knee, hem: hemR, folds, end, crease = 0 }: Leg): Sdf {
  const hips = loft(curve(waistW), curve(waistD), 2.25);
  const seat = below(above(hips, 0.635, 0.04), 0.885, 0.006);
  const shape: Sdf = (x, y, z) => {
    const ax = Math.abs(x);
    const [t1, d1] = along(ax, y, z, HIP, KNEE);
    const [t2, d2] = along(ax, y, z, KNEE, LEG_END);
    const limb = smin(d1 - mix(thigh, knee, t1), d2 - mix(knee, hemR, t2), 0.05);
    const d = smin(limb, seat(x, y, z), 0.03);
    const flip = Math.sign(x || 1);
    // Whiskers from the crotch, slack behind the knee, and a break over the shoe.
    const whisker =
      bell(y - 0.665, 0.038) *
      bell(ax - 0.07, 0.05) *
      step(-0.01, 0.05, z) *
      wave(y * 150 - ax * 120);
    const bend =
      bell(y - 0.4, 0.06) * (z < 0 ? 1 : 0.45) * wave(y * 92 + (ax - 0.1) * 26 * flip + 0.5);
    const stack = step(0.24, 0.1, y) * wave(y * 104 + (ax - 0.1) * 24 * flip - z * 16);
    const iron = crease * bell(ax - 0.095, 0.012) * step(0.02, 0.05, z) * step(0.8, 0.66, y);
    return d - folds * (whisker * 0.7 + bend * 0.55 + stack) - iron;
  };
  return hem(shape, floorAt(end), 0.0055);
}
const jeans = trousers({ thigh: 0.089, knee: 0.076, hem: 0.073, folds: 0.0068, end: 0.05 });
const slacks = trousers({
  thigh: 0.088,
  knee: 0.071,
  hem: 0.068,
  folds: 0.0035,
  end: 0.052,
  crease: 0.0035,
});
const shortsShape = trousers({ thigh: 0.091, knee: 0.087, hem: 0.085, folds: 0.004, end: 0.43 });
const LEGS: [V3, V3] = [
  [-0.27, 0.0, -0.2],
  [0.27, 0.94, 0.22],
];
const belt = (y0: number, y1: number, by: number): Sdf => {
  const f = loft(
    curve(waistW.map(([y, w]) => [y, w + by])),
    curve(waistD.map(([y, d]) => [y, d + by])),
    2.25,
  );
  return (x, y, z) => smax(f(x, y, z), Math.max(y0 - y, y - y1), 0.005);
};

const skirtShape = loft(
  curve([
    [0.9, 0.157],
    [0.8, 0.174],
    [0.6, 0.212],
    [0.36, 0.25],
  ]),
  curve([
    [0.9, 0.115],
    [0.8, 0.132],
    [0.6, 0.172],
    [0.36, 0.212],
  ]),
  2.1,
);
const skirt = below(
  hem(
    (x, y, z) => {
      const a = Math.atan2(x, z);
      return skirtShape(x, y, z) - step(0.88, 0.55, y) * 0.0105 * wave(a * 14);
    },
    floorAt(0.42),
    0.0045,
  ),
  0.885,
  0.006,
);

const dressTrunk = trunk({ chest: 0.172, waist: 0.149, hem: 0.175, depth: 0.118, folds: 0 });
const dressSkirt = loft(
  curve([
    [0.95, 0.147],
    [0.86, 0.149],
    [0.74, 0.18],
    [0.55, 0.234],
    [0.3, 0.276],
  ]),
  curve([
    [0.95, 0.115],
    [0.86, 0.115],
    [0.74, 0.142],
    [0.55, 0.194],
    [0.3, 0.236],
  ]),
  2.1,
);
const dressBody: Sdf = (x, y, z) => {
  const a = Math.atan2(x, z);
  const flow = step(0.84, 0.45, y) * 0.0135 * Math.sin(a * 9 + Math.sin(a * 2) * 1.3);
  return mix(dressSkirt(x, y, z) - flow, dressTrunk(x, y, z), step(0.84, 0.92, y));
};
const dressTop = below(above(grow(torso, 0.011), 1.0), 1.4);
const dressShape = soft(0.026, dressBody, sleeve(0.066, 0.064, 0.06, 0, -0.105, 0.005), dressTop);
const gownShape = soft(0.026, dressBody, sleeve(0.066, 0.06, 0.052, 0.005, CUFF - 0.004), dressTop);
/** A scarf: a soft roll around the neck, a little lower in front, and two ends hanging from it. */
const scarfLoop: Sdf = (x, y, z) => {
  const zz = z + 0.002;
  const a = Math.atan2(x, zz);
  const front = step(1.7, 0, Math.abs(a));
  const out = Math.hypot(x, zz) - (0.092 + front * 0.026);
  const up = y - (1.232 - front * 0.03);
  const folds = 0.004 * Math.sin(a * 5 + up * 60);
  return (Math.hypot(out / 0.031, up / 0.041) - 1) * 0.031 - folds;
};
/** Lies on whatever is worn, so it is thick enough to show over a coat. */
const scarfEnd = (middle: number, end: number, lift: number): Sdf => {
  const on = grow(torso, 0.05 + lift);
  const under = grow(torso, 0.006);
  return (x, y, z) => {
    const side = Math.abs(x - middle - (1.15 - y) * middle * 0.35) - 0.036;
    const fringe = 0.006 * Math.sin(x * 420) * step(end + 0.03, end, y);
    const flat = smax(side, Math.max(y - 1.2, end - y + fringe), 0.01);
    const ridge = 0.0025 * Math.sin((x - middle) * 190);
    return smax(smax(on(x, y, z) - ridge, flat, 0.012), Math.max(-under(x, y, z), 0.03 - z), 0.006);
  };
};
const slipShape = hem(hem(soft(0.026, dressBody, dressTop), armhole, 0.005), floorAt(0.36), 0.005);
const slip = neckline(slipShape, 0.108, 0.026);
const gown = neckline(hem(gownShape, floorAt(0.36), 0.005), 0.092, 0.026);
const dress = neckline(hem(dressShape, floorAt(0.36), 0.005), 0.092, 0.026);
const kurtaSkirt = loft(
  curve([
    [0.9, 0.172],
    [0.7, 0.186],
    [0.3, 0.208],
  ]),
  curve([
    [0.9, 0.124],
    [0.7, 0.136],
    [0.3, 0.15],
  ]),
  2.4,
);
const kurtaTrunk = trunk(REGULAR);
const kurtaShape = soft(
  0.03,
  (x, y, z) => {
    const slit = step(0.6, 0.45, y) * bell(z, 0.02) * 0.018;
    const a = Math.atan2(x, z);
    const fall = step(0.8, 0.45, y) * 0.0065 * Math.sin(a * 7 + Math.sin(a * 2) * 1.2);
    return mix(kurtaSkirt(x, y, z) - fall + slit, kurtaTrunk(x, y, z), step(0.76, 0.9, y));
  },
  sleeve(0.07, 0.06, 0.053, 0.0065, CUFF - 0.004),
  grow(torso, 0.012),
);
const kurta = neckline(hem(kurtaShape, floorAt(0.4), 0.005), 0.073, 0.004);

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
const BEARD: [V3, V3] = [
  [-0.27, 1.25, -0.06],
  [0.27, 1.62, 0.28],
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
function curls(count = 150, out = 0.244, size = 0.043, low = 1.42): Sdf {
  const balls: [V3, number][] = [];
  for (let i = 0; i < count; i++) {
    const u = 1 - (2 * (i + 0.5)) / count;
    const a = i * 2.399963;
    const s = Math.sqrt(1 - u * u);
    const n: V3 = [Math.cos(a) * s, u, Math.sin(a) * s];
    const p: V3 = [n[0] * out, 1.572 + n[1] * (out + 0.002), -0.02 + n[2] * out];
    if (p[1] < low || (p[2] > 0.02 + Math.max(0, p[1] - 1.62) * 2 && p[1] < 1.72)) continue;
    balls.push([p, size + noise(i * 3.1, 2, 5) * 0.022]);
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

/* ------------------------------ Beard, glasses ---------------------------- */

/** How high a beard grows, from under the nose (0) round to the ear. Repeated in figure.ts. */
const beardTop = curve([
  [0, 1.424],
  [0.22, 1.424],
  [0.42, 1.408],
  [0.8, 1.406],
  [1.1, 1.436],
  [1.35, 1.5],
  [1.6, 1.58],
]);
function beard(thick: number, reach: number): Sdf {
  const grown = soft(0.03, skull, ell([0, 1.345, 0.1], [0.06, 0.03 + thick, 0.055]));
  return (x, y, z) => {
    const ax = Math.abs(x);
    const a = Math.atan2(ax, z);
    // Thins out towards the ears.
    const d = grown(x, y, z) - thick * mix(1, 0.45, step(0.9, 1.5, a));
    const mouth = (Math.hypot(ax / 0.046, (y - 1.3925) / 0.0135) - 1) * 0.0135;
    const back = (0.005 - z) * 0.8;
    const edge = Math.max((y - beardTop(a)) * 0.8, back, (a - reach) * 0.17, -mouth, 1.285 - y);
    // Strands that run down and towards the chin
    const strands = Math.sin(a * 46 + noise(x * 22, y * 22, z * 22) * 5) * thick * 0.1;
    return smax(d + strands, edge, 0.007);
  };
}
const moustache: Sdf = (x, y, z) => {
  const ax = Math.abs(x);
  const middle = 1.4215 - 9 * ax * ax + 0.0035 * step(0.012, 0, ax);
  const half = 0.0125 * step(0.066, 0.03, ax);
  return smax(skull(x, y, z) - 0.013, Math.max(Math.abs(y - middle) - half, 0.05 - z), 0.006);
};
const rim = (w: number, h: number, power: number): Sdf =>
  mirror((x, y, z) => {
    const q =
      ((Math.abs(x - 0.085) / w) ** power + (Math.abs(y - 1.489) / h) ** power) ** (1 / power);
    return Math.hypot((q - 1) * h, z - (0.226 - x * x * 1.25)) - 0.0046;
  });

/* ---------------------------------- Parts --------------------------------- */

const undershirt = neckline(
  above(grow(soft(0.03, torso, hem(mirror(arm), armCut(-UPPER + 0.045), 0.005)), 0.006), 0.78),
  0.085,
  0.03,
);
const undershorts = below(
  hem(grow(soft(0.045, torso, mirror(leg)), 0.009), floorAt(0.52)),
  0.86,
  0.006,
);

const COAT_BOX: [V3, V3] = [
  [-0.42, 0.32, -0.27],
  [0.42, 1.3, 0.27],
];
export const PARTS: Record<string, Part[]> = {
  body: [
    part(
      "skin",
      soft(0.03, neck, soft(0.045, torso, mirror(arm), mirror(leg))),
      [
        [-0.36, 0.03, -0.2],
        [0.36, 1.34, 0.2],
      ],
      0.011,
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
  tee: [part("main", tee), part("trim", neckband(teeShape, 0.08, 0.012, 0.0085), TOP, 0.0055)],
  tank: [part("main", tank)],
  scoop: [part("main", scoop)],
  slip: [
    part("main", slip, [
      [-0.36, 0.32, -0.31],
      [0.36, 1.32, 0.31],
    ]),
  ],
  gown: [
    part("main", gown, [
      [-0.42, 0.32, -0.31],
      [0.42, 1.32, 0.31],
    ]),
  ],
  polo: [
    part("main", tee),
    part("trim", collar(0.046, 0.16), TOP, 0.0045),
    part(
      "trim",
      panel(teeShape, 0.005, (x, y) => Math.max(Math.abs(x) - 0.016, 1.06 - y, y - 1.21)),
      TOP,
      0.006,
    ),
    part("light", buttons(grow(teeShape, 0.005), [1.165, 1.11]), FRONT, 0.003),
  ],
  shirt: [
    part("main", shirt),
    part("main", collar(0.056, 0.13), TOP, 0.0045),
    part("trim", cuffBand(0.053, 0.046)),
    part(
      "trim",
      panel(shirtShape, 0.0045, (x, y) => Math.max(Math.abs(x) - 0.015, 0.662 - y, y - 1.21)),
      TOP,
      0.006,
    ),
    part(
      "light",
      buttons(grow(shirtShape, 0.0045), [1.16, 1.07, 0.98, 0.89, 0.8, 0.71]),
      TOP,
      0.004,
    ),
  ],
  sweater: [
    part("main", knit),
    part("trim", neckband(knitShape, 0.082, 0.004, 0.0125), TOP, 0.006),
    part("trim", cuffBand(0.053, 0.046)),
    part("trim", waistband(0.18, 0.133, 0.672, 0.732)),
  ],
  hoodie: [
    part("main", knit),
    part("main", hood),
    part("trim", cuffBand(0.053, 0.046)),
    part("trim", waistband(0.18, 0.133, 0.672, 0.732)),
    part(
      "main",
      panel(knitShape, 0.012, (x, y) =>
        Math.max(Math.abs(x) - 0.122 + clamp((y - 0.79) / 0.1) * 0.05, 0.745 - y, y - 0.885),
      ),
      TOP,
      0.006,
    ),
    part(
      "light",
      mirror(
        union(
          cone([0.036, 1.195, 0.12], [0.04, 1.07, frontOf(knitShape, 0.04, 1.07) + 0.004], 0.005),
          cone(
            [0.04, 1.07, frontOf(knitShape, 0.04, 1.07) + 0.004],
            [0.041, 1.045, frontOf(knitShape, 0.041, 1.045) + 0.004],
            0.0072,
          ),
        ),
      ),
      TOP,
      0.005,
    ),
  ],
  jacket: [
    part("main", jacket),
    part("trim", collar(0.03, 0.72, 0.016), TOP, 0.006),
    part("trim", cuffBand(0.058, 0.044, CUFF + 0.006)),
    part(
      "trim",
      open(waistband(0.195, 0.152, 0.672, 0.738), () => 0.069, 0.02),
    ),
    part(
      "metal",
      panel(jacketOuter, 0.0015, (x, y) =>
        Math.max(Math.abs(Math.abs(x) - jacketGap(y) - 0.011) - 0.0045, 0.69 - y, y - 1.17),
      ),
      TOP,
      0.005,
    ),
  ],
  coat: [
    part("main", coat, COAT_BOX, 0.0085),
    part("trim", lapel, TOP, 0.0065),
    part("trim", collar(0.075, 0.95, 0.01), TOP, 0.006),
    part(
      "dark",
      mirror(buttons(grow(coatOuter, 0.001), [0.86, 0.75, 0.64], 0.09, 0.0105)),
      [
        [-0.2, 0.55, 0.05],
        [0.2, 0.95, 0.3],
      ],
      0.0033,
    ),
    part(
      "trim",
      panel(coatOuter, 0.0075, (x, y) =>
        Math.max(
          Math.abs(Math.abs(x) - 0.158) - 0.04,
          Math.abs(y - 0.72 + Math.abs(x) * 0.1) - 0.016,
        ),
      ),
      [
        [-0.3, 0.6, 0.0],
        [0.3, 0.85, 0.3],
      ],
      0.0055,
    ),
  ],
  jeans: [
    part("main", jeans, LEGS),
    part("trim", belt(0.85, 0.893, 0.0035), LEGS),
    part("metal", buttons(belt(0.85, 0.893, 0.0035), [0.871], 0, 0.0085), FRONT, 0.003),
  ],
  trousers: [part("main", slacks, LEGS), part("trim", belt(0.855, 0.893, 0.003), LEGS)],
  shorts: [part("main", shortsShape, LEGS), part("trim", belt(0.855, 0.893, 0.0035), LEGS)],
  skirt: [
    part("main", skirt, [
      [-0.31, 0.38, -0.28],
      [0.31, 0.92, 0.28],
    ]),
    part("trim", belt(0.85, 0.893, 0.018), LEGS),
  ],
  dress: [
    part("main", dress, [
      [-0.36, 0.32, -0.31],
      [0.36, 1.32, 0.31],
    ]),
    part("trim", (x, y, z) =>
      smax(
        Math.min(dressTrunk(x, y, z), dressSkirt(x, y, z)) - 0.006,
        Math.abs(y - 0.878) - 0.013,
        0.006,
      ),
    ),
  ],
  kurta: [
    part("main", kurta, [
      [-0.42, 0.36, -0.22],
      [0.42, 1.32, 0.24],
    ]),
    part("trim", collar(0.004, 0.2, 0.014), TOP, 0.006),
    part(
      "trim",
      panel(kurtaShape, 0.0045, (x, y) => Math.max(Math.abs(x) - 0.02, 0.96 - y, y - 1.225)),
      TOP,
      0.006,
    ),
    part("metal", buttons(grow(kurtaShape, 0.0045), [1.18, 1.11, 1.04]), FRONT, 0.003),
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
  scarf: [
    part("main", scarfLoop, TOP, 0.0065),
    part("main", scarfEnd(0.05, 0.9, 0.012), TOP, 0.0065),
    part("main", scarfEnd(-0.04, 0.97, 0), TOP, 0.0065),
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
  "hair-afro": [part("main", curls(190, 0.285, 0.062, 1.34), HEAD, 0.0105)],
  "hair-buzz": [part("main", scalp(0.007, 1.4, -0.035), HEAD, 0.008)],
  "beard-short": [part("main", beard(0.009, 3), BEARD, 0.0062)],
  "beard-full": [part("main", beard(0.021, 3), BEARD, 0.0068)],
  "beard-goatee": [part("main", beard(0.014, 0.46), BEARD, 0.0062)],
  "beard-moustache": [part("main", moustache, BEARD, 0.005)],
  "glasses-square": [part("dark", union(rim(0.072, 0.05, 4.5), frames), HEAD, 0.005)],
  "glasses-round": [part("metal", union(rim(0.064, 0.056, 2), frames), HEAD, 0.005)],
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
