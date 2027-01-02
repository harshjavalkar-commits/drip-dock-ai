import type { FaceShape, FigureLook } from "./figure-look";

/**
 * Turns one selfie into the character's options. Works on plain numbers and pixels, so that it can
 * be tested without a browser. The models that find the face are in face-reader.ts.
 */
export type Point = { x: number; y: number; z: number };
export type Selfie = {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  /** The 478 points of MediaPipe's face model. x and y from 0 to 1, z on the scale of x. */
  marks: Point[];
  /** How surely each pixel is hair, from 0 to 1. */
  hair: Float32Array;
};
export type Likeness = Omit<FigureLook, "pixel" | "body"> & { face: FaceShape };

type Rgb = [number, number, number];
const clamp = (v: number, a = -1, b = 1) => Math.min(b, Math.max(a, v));
const hex = (c: Rgb) =>
  `#${c
    .map((v) =>
      Math.round(clamp(v, 0, 255))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
const light = (c: Rgb) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
const mixed = (a: Rgb, b: Rgb, t: number) => a.map((v, i) => v + (b[i]! - v) * t) as Rgb;
/** The value this far up the sorted list: 0.5 is the middle one. */
const ranked = (list: number[], at = 0.5) =>
  list.length ? [...list].sort((a, b) => a - b)[Math.floor((list.length - 1) * at)]! : 0;

/** Skin as it is drawn, from dark to light. */
const TONES: Rgb[] = [
  "#3a2117",
  "#5f3a25",
  "#8a5635",
  "#b27a4f",
  "#d3a071",
  "#ecc19e",
  "#f9dfcd",
].map((c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) as Rgb);
/** A photo's skin is paler and greyer than a drawing's. Keeps its depth and some of its hue. */
function drawnSkin(seen: Rgb): Rgb {
  const want = light(seen);
  const i = Math.max(
    1,
    TONES.findIndex((c) => light(c) >= want),
  );
  const [a, b] = want > light(TONES.at(-1)!) ? TONES.slice(-2) : TONES.slice(i - 1, i + 1);
  const t = clamp((want - light(a!)) / (light(b!) - light(a!)), 0, 1);
  return mixed(mixed(a!, b!, t), seen, 0.35);
}

/** Averages of a face seen straight on, and how far real faces spread around them. */
const USUAL = {
  wide: [0.775, 0.036],
  jaw: [0.755, 0.03],
  chin: [0.198, 0.023],
  eyeSize: [0.21, 0.013],
  eyeOpen: [0.315, 0.045],
  eyeGap: [0.497, 0.018],
  eyeTilt: [0.03, 0.04],
  browThick: [0.038, 0.011],
  browLift: [0.108, 0.013],
  browTilt: [-0.055, 0.035],
  noseWide: [0.322, 0.03],
  noseLong: [0.3, 0.012],
  lipWide: [0.392, 0.032],
  lipFull: [0.125, 0.024],
} as const;

export const FACE_TURNED = "Look straight into the camera, with your whole face in the picture.";

export const readLikeness = (photo: Selfie): Likeness => examine(photo).look;

/** The character's options, and the measures they came from, for tests and tuning. */
export function examine(photo: Selfie) {
  const facts: Record<string, unknown> = {};
  const { width, height, rgba, marks, hair } = photo;
  const at = (i: number): [number, number, number] => [
    marks[i]!.x * width,
    marks[i]!.y * height,
    marks[i]!.z * width,
  ];
  const minus = (a: number[], b: number[]) => a.map((v, i) => v - b[i]!);
  const dot = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + v * b[i]!, 0);
  const unit = (a: number[]) => a.map((v) => v / (Math.hypot(...a) || 1));
  // The face's own axes, so that a tilted or slightly turned head measures the same.
  const across = unit(minus(at(454), at(234)));
  const long = minus(at(152), at(10));
  const down = unit(
    minus(
      long,
      across.map((v) => v * dot(long, across)),
    ),
  );
  // A head turned or tipped this far hides what has to be measured.
  if (Math.abs(across[2]!) > 0.42 || Math.abs(down[2]!) > 0.5) throw new Error(FACE_TURNED);
  const middle = at(168);
  /** A landmark in face coordinates: x across from the nose, y down from between the eyes. */
  const on = (i: number) => {
    const d = minus(at(i), middle);
    return [dot(d, across), dot(d, down)] as const;
  };
  const gap = (a: number, b: number) => Math.hypot(on(a)[0] - on(b)[0], on(a)[1] - on(b)[1]);
  const wide = gap(234, 454);
  const tall = gap(10, 152);
  if (wide < 50) throw new Error("Your face is too small in this picture. Come a little closer.");

  const both = (f: (side: 0 | 1) => number) => (f(0) + f(1)) / 2;
  const pair = (a: number, b: number) => (side: 0 | 1) => (side ? b : a);
  const outer = pair(33, 263);
  const inner = pair(133, 362);
  const eye = both((s) => gap(outer(s), inner(s)));
  /** Slope from the inner to the outer end: positive rises outwards. */
  const slope = (from: number, to: number) =>
    (on(from)[1] - on(to)[1]) / Math.abs(on(to)[0] - on(from)[0]);
  const measured = {
    wide: wide / tall,
    jaw: (gap(172, 397) + gap(136, 365)) / 2 / wide,
    chin: gap(17, 152) / tall,
    eyeSize: eye / wide,
    eyeOpen: both((s) => gap(pair(159, 386)(s), pair(145, 374)(s))) / eye,
    eyeGap: gap(468, 473) / wide,
    eyeTilt: both((s) => slope(inner(s), outer(s))),
    browThick: 0,
    browLift: both((s) => gap(pair(52, 282)(s), pair(159, 386)(s))) / tall,
    browTilt: both((s) => slope(pair(55, 285)(s), pair(46, 276)(s))),
    noseWide: gap(129, 358) / wide,
    noseLong: on(2)[1] / tall,
    lipWide: gap(61, 291) / wide,
    lipFull: (gap(0, 13) + gap(14, 17)) / tall,
  };

  /* Colours */
  const pixel = (x: number, y: number): Rgb | null => {
    const i = (Math.round(y) * width + Math.round(x)) * 4;
    return x < 0 || y < 0 || x > width - 1 || y > height - 1
      ? null
      : [rgba[i]!, rgba[i + 1]!, rgba[i + 2]!];
  };
  const hairAt = (x: number, y: number) =>
    x < 0 || y < 0 || x > width - 1 || y > height - 1
      ? 0
      : hair[Math.round(y) * width + Math.round(x)]!;
  /*
   * For picking pixels, the same two axes as they lie in the picture. Depth is left out, or the
   * nose and the chin of a tipped head would be looked for in the wrong place.
   */
  const right = across.slice(0, 2).map((v) => v / (Math.hypot(across[0]!, across[1]!) || 1));
  const below = down.slice(0, 2).map((v) => v / (Math.hypot(down[0]!, down[1]!) || 1));
  const area = right[0]! * below[1]! - right[1]! * below[0]!;
  const flat = (i: number) => {
    const [x, y] = minus(at(i), middle) as [number, number];
    return [
      (x * below[1]! - y * below[0]!) / area,
      (right[0]! * y - right[1]! * x) / area,
    ] as const;
  };
  const spot = (x: number, y: number) =>
    [
      middle[0]! + right[0]! * x + below[0]! * y,
      middle[1]! + right[1]! * x + below[1]! * y,
    ] as const;
  /** The pixels in a small square around a place, in order of brightness. */
  const patch = (x: number, y: number, size: number) => {
    const found: Rgb[] = [];
    for (let a = -3; a <= 3; a++)
      for (let b = -3; b <= 3; b++) {
        const p = spot(x + (a / 3) * size, y + (b / 3) * size);
        const color = pixel(...p);
        if (color && hairAt(...p) < 0.3) found.push(color);
      }
    return found.sort((a, b) => light(a) - light(b));
  };
  const middleOf = (list: Rgb[], rank = 0.5): Rgb =>
    [0, 1, 2].map((k) =>
      ranked(
        list.map((c) => c[k]!),
        rank,
      ),
    ) as Rgb;
  const small = wide * 0.045;
  // From all over the cheeks, nose and forehead. Light from one side burns out half a face, so the
  // colour comes from a little below the middle: neither shine nor deep shade.
  const bare = [50, 280, 205, 425, 151, 9, 108, 337, 5, 195, 101, 330, 117, 346]
    .flatMap((i) => patch(...flat(i), small * 1.3))
    .sort((a, b) => light(a) - light(b));
  const seen = middleOf(bare.slice(Math.floor(bare.length * 0.28), Math.ceil(bare.length * 0.5)));
  const skin = drawnSkin(seen);

  // The points keep a fixed distance across a brow, so its thickness is read from the picture.
  measured.browThick = ranked(
    [105, 334, 66, 296, 63, 293].map((i) => {
      const [x, y] = flat(i);
      const lights: number[] = [];
      for (let k = -8; k <= 24; k++) {
        const c = pixel(...spot(x, y + (k / 300) * tall));
        if (c) lights.push(light(c));
      }
      const limit = (light(seen) * 0.9 + Math.min(...lights)) / 2;
      return lights.filter((v) => v < limit).length / 300;
    }),
  );
  facts["measured"] = measured;
  facts["skin"] = seen;

  const face = Object.fromEntries(
    Object.entries(USUAL).map(([key, [usual, spread]]) => [
      key,
      // Smoothly levelled off, so that an unusual face doesn't turn into a mask.
      Math.round(Math.tanh((measured[key as keyof typeof USUAL] - usual) / spread / 1.6) * 100) /
        100,
    ]),
  ) as unknown as FaceShape;

  const irises = [
    [469, 471, 468],
    [474, 476, 473],
  ].flatMap(([a, b, c]) => {
    const r = gap(a!, b!) / 2;
    const [x, y] = flat(c!);
    const ring: Rgb[] = [];
    // The lower sides of the iris: clear of the pupil, the lid and most reflections.
    for (const angle of [-0.3, 0, 0.3, 0.6, 2.5, 2.8, 3.14, 3.44]) {
      const color = pixel(...spot(x + Math.cos(angle) * r * 0.68, y + Math.sin(angle) * r * 0.68));
      if (color) ring.push(color);
    }
    return ring;
  });
  const iris = middleOf(irises, 0.4);
  // Seen this small, an iris loses its colour to lashes and shadow. Brown is also the likeliest.
  const blueish = iris[2] - iris[0];
  face.eyes =
    light(iris) < 62 || blueish < -28
      ? hex(mixed(iris, [92, 52, 28], 0.6))
      : hex(iris.map((v) => (v - light(iris)) * 2.4 + light(iris) * 1.15) as Rgb);
  const brows = [105, 334, 66, 296].flatMap((i) => patch(...flat(i), small * 0.7).slice(0, 16));
  face.brows = hex(middleOf(brows));
  face.lips = hex(
    middleOf([...patch(...flat(17), small * 0.5), ...patch(...flat(0), small * 0.3)]),
  );

  const hairdo = readHair(photo, { on: flat, spot, wide, tall, hairAt }, light(seen), facts);
  const beard = readBeard({ on: flat, patch, wide, skin: seen }, facts);
  face.skin = hex(skin);
  face.hair = hairdo.hairColor;
  const look: Likeness = {
    skin: hex(skin),
    face,
    ...hairdo,
    ...beard,
    beardColor: beard.beardColor ?? hairdo.hairColor,
    glasses: readGlasses({ on: flat, wide, skin: seen, pixel, spot }, facts),
  };
  return { look, facts };
}

type View = {
  on: (i: number) => readonly [number, number];
  spot: (x: number, y: number) => readonly [number, number];
  patch: (x: number, y: number, size: number) => Rgb[];
  pixel: (x: number, y: number) => Rgb | null;
  hairAt: (x: number, y: number) => number;
  wide: number;
  tall: number;
  skin: Rgb;
};

const hairFacts = ({
  on,
  spot,
  wide,
  tall,
  hairAt,
}: Pick<View, "on" | "spot" | "wide" | "tall" | "hairAt">) => {
  const top = on(10)[1];
  const chin = on(152)[1];
  /** Share of a line that is hair. */
  const along = (from: [number, number], to: [number, number]) => {
    let n = 0;
    for (let i = 0; i <= 20; i++) {
      const t = i / 20;
      if (hairAt(...spot(from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t)) > 0.5)
        n++;
    }
    return n / 21;
  };
  // Hair above the forehead, in face heights
  const crown =
    ([-0.2, -0.1, 0, 0.1, 0.2].reduce(
      (sum, x) => sum + along([x * wide, top + 0.06 * tall], [x * wide, top - 0.9 * tall]),
      0,
    ) /
      5) *
    0.96;
  /** Hair beside the face at a height: 0 is the eyes, 1 the chin. Width in face widths. */
  const beside = (h: number) =>
    [-1, 1].map((s) => along([s * wide * 0.44, chin * h], [s * wide * 1.24, chin * h]) * 0.8);
  const sides = [0, 0.3, 0.55, 0.8, 1, 1.2, 1.5].map((h) => {
    const [a, b] = beside(h);
    return (a! + b!) / 2;
  });
  // Hair over the brow, left to right, between the eyebrows and the top of the forehead
  const brow = [-0.3, -0.18, -0.06, 0.06, 0.18, 0.3].map((x) =>
    along([x * wide, top * 0.5], [x * wide, top * 0.85]),
  );
  const fringe = brow.reduce((a, b) => a + b) / brow.length;
  // Width of the hair at heights above the forehead
  const knot = (h: number) => along([-0.5 * wide, top - h * tall], [0.5 * wide, top - h * tall]);
  const knots = [0.1, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45].map(knot);
  return { crown, sides, brow, fringe, knots };
};

/** How much light and dark alternate at random in the hair: high for curls, low for smooth hair. */
function roughness({ rgba, hair, width, height }: Selfie, step: number) {
  let xx = 0;
  let sum = 0;
  const cell = Math.max(8, Math.round(step * 4));
  for (let y = cell; y < height - cell * 2; y += cell)
    for (let x = cell; x < width - cell * 2; x += cell) {
      let gxx = 0;
      let gyy = 0;
      let gxy = 0;
      let n = 0;
      for (let b = 0; b < cell; b++)
        for (let a = 0; a < cell; a++) {
          const i = (y + b) * width + x + a;
          if (hair[i]! < 0.8) continue;
          const g = (k: number) => rgba[k * 4]! + rgba[k * 4 + 1]! + rgba[k * 4 + 2]!;
          const gx = g(i + 1) - g(i - 1);
          const gy = g(i + width) - g(i - width);
          gxx += gx * gx;
          gyy += gy * gy;
          gxy += gx * gy;
          n++;
        }
      if (n < cell * cell * 0.9) continue;
      const total = gxx + gyy;
      // Strands that run one way give 1, a tangle gives 0. Busy places count more.
      const same = Math.hypot(gxx - gyy, 2 * gxy) / (total || 1);
      const weight = Math.sqrt(total / n);
      xx += (1 - same) * weight;
      sum += weight;
    }
  return sum ? xx / sum : 0;
}

function readHair(
  photo: Selfie,
  view: Parameters<typeof hairFacts>[0],
  skinLight: number,
  facts: Record<string, unknown>,
): { hair: FigureLook["hair"]; hairColor: string } {
  const { crown, sides, fringe, knots } = hairFacts(view);
  const { rgba, hair } = photo;
  const colors: Rgb[] = [];
  for (let i = 0; i < hair.length; i += 7)
    if (hair[i]! > 0.9) colors.push([rgba[i * 4]!, rgba[i * 4 + 1]!, rgba[i * 4 + 2]!]);
  const tangled = roughness(photo, view.wide / 90);
  facts["hair"] = { crown, sides, fringe, knots, tangled };
  const color = colors.length
    ? ([0, 1, 2].map((k) =>
        ranked(
          colors.map((c) => c[k]!),
          0.5,
        ),
      ) as Rgb)
    : ([40, 32, 28] as Rgb);
  // A camera greys out red and blond hair, and gives black hair the colour of the room's light.
  const hairColor = hex(
    color.map((v) => light(color) + (v - light(color)) * (light(color) > 60 ? 1.35 : 0.35)) as Rgb,
  );
  const low = (sides[4]! + sides[5]!) / 2; // Beside and just under the chin
  const contrast = Math.abs(light(color) - skinLight);
  const style = (): FigureLook["hair"] => {
    if (crown < 0.035) return "none";
    // A narrow knot that stands on top of the head. Other tall hair gets narrower upwards.
    if (low < 0.1 && knots[6]! > 0.04 && knots[6]! < 0.65 && knots[6]! > knots[4]! - 0.05)
      return "bun";
    // So short that the skin shows through, with no strands to see
    if (crown < 0.08 || (crown < 0.2 && contrast < 60 && tangled > 0.4)) return "buzz";
    if (tangled > 0.53) return sides[1]! > 0.35 ? "afro" : "curls";
    if (sides[6]! > 0.14) return fringe > 0.3 ? "long" : "parted";
    if (low > 0.14) return "bob";
    if (sides[0]! > 0.12 && fringe < 0.4) return "wavy";
    return fringe > 0.15 ? "short" : "swept";
  };
  return { hair: style(), hairColor };
}

function readBeard(
  { on, patch, wide, skin }: Pick<View, "on" | "patch" | "wide" | "skin">,
  facts: Record<string, unknown>,
): {
  beard: NonNullable<FigureLook["beard"]>;
  beardColor?: string;
} {
  const size = wide * 0.035;
  /** How far a place differs from the bare cheeks: darker, or greyer on a white beard. */
  const grown = (places: [number, number][]) => {
    const list = places.flatMap(([x, y]) => patch(x, y, size)).sort((a, b) => light(a) - light(b));
    const c = middleOfAll(list);
    // Bare skin between the hairs would make a dark beard look grey.
    const strands = middleOfAll(list.slice(0, Math.ceil(list.length * 0.4)));
    const warm = (v: Rgb) => (v[0] - v[2]) / (light(v) + 20);
    const rough = list.length
      ? light(list[Math.floor(list.length * 0.85)]!) - light(list[Math.floor(list.length * 0.15)]!)
      : 0;
    return {
      c,
      strands,
      pale: middleOfAll(list.slice(Math.floor(list.length * 0.55))),
      darker: 1 - light(c) / light(skin),
      greyer: warm(skin) - warm(c),
      rough: rough / light(skin),
    };
  };
  const between = (a: number, b: number, t = 0.5): [number, number] => [
    on(a)[0] + (on(b)[0] - on(a)[0]) * t,
    on(a)[1] + (on(b)[1] - on(a)[1]) * t,
  ];
  const lip = grown([between(2, 0), between(2, 0), between(98, 61, 0.6), between(327, 291, 0.6)]);
  const chin = grown([between(17, 152, 0.6), between(17, 152, 0.75), on(176) as [number, number]]);
  const jaw = grown([210, 214, 192, 430, 434, 416].map((i) => on(i) as [number, number]));
  facts["beard"] = { lip, chin, jaw };
  const below = grown([-0.05, 0, 0.05].map((x) => [x * wide, on(152)[1] * 1.22]));
  const far = (a: Rgb, b: Rgb) => Math.hypot(...a.map((v, i) => v - b[i]!));
  /** A beard that hangs below the chin looks the same there as on it. Otherwise that is the neck. */
  const long = far(below.c, chin.c) < 40 && far(chin.c, skin) > 90;
  const whole = long ? "full" : "short";
  const amount = (p: typeof lip) => p.darker + Math.max(0, p.greyer) * 0.7;
  const [l, c, j] = [amount(lip), amount(chin), amount(jaw)];
  const colour = hex(chin.darker > 0.3 ? chin.strands : lip.strands);
  // White hair is no darker than skin, only without its warmth. Red hair has more of it.
  if (Math.min(lip.greyer, chin.greyer) > 0.17 && chin.darker < 0.25)
    return { beard: whole, beardColor: hex(chin.pale) };
  if (Math.max(lip.greyer, chin.greyer) < -0.2) return { beard: whole };
  if (j > 0.26 && c > 0.42) return { beard: whole, beardColor: colour };
  if (c > 0.42) return { beard: "goatee", beardColor: colour };
  if (l > 0.33)
    return { beard: "moustache", beardColor: lip.darker > 0.3 ? colour : hex(lip.pale) };
  if (l > 0.2 && c > 0.07) return { beard: "stubble" };
  return { beard: "none" };
}
const middleOfAll = (list: Rgb[]): Rgb =>
  [0, 1, 2].map((k) => ranked(list.map((c) => c[k]!))) as Rgb;

/** Looks for a frame that crosses the bridge of the nose and runs under the eyes. */
function readGlasses(
  { on, pixel, spot, wide, skin }: Pick<View, "on" | "pixel" | "spot" | "wide" | "skin">,
  facts: Record<string, unknown>,
): NonNullable<FigureLook["glasses"]> {
  /** The strongest sudden step in brightness along a line, against the skin's own. */
  const edge = (from: readonly [number, number], to: readonly [number, number]) => {
    let most = 0;
    let darkest = 1;
    const lights: number[] = [];
    for (let i = 0; i <= 30; i++) {
      const t = i / 30;
      const c = pixel(...spot(from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t));
      if (c) lights.push(light(c) / light(skin));
    }
    for (let i = 3; i < lights.length; i++) {
      most = Math.max(most, Math.abs(lights[i]! - lights[i - 3]!));
      darkest = Math.min(darkest, lights[i]!);
    }
    return { most, darkest };
  };
  const bridge = [-0.012, 0, 0.012].map((x) =>
    edge([x * wide, on(9)[1] * 0.45], [x * wide, on(5)[1] * 0.75]),
  );
  const under = [
    [145, 1],
    [374, 1],
  ].map(([i]) => edge([on(i!)[0], on(i!)[1] + wide * 0.05], [on(i!)[0], on(i!)[1] + wide * 0.24]));
  const at = (list: { most: number }[]) => ranked(list.map((e) => e.most));
  facts["glasses"] = { bridge, under };
  if (at(bridge) < 0.3 || Math.min(...under.map((e) => e.most)) < 0.3) return "none";
  // Thick dark frames are mostly square, thin light ones mostly round. A guess the person can change.
  return Math.max(...under.map((e) => e.darkest)) < 0.45 ? "square" : "round";
}
