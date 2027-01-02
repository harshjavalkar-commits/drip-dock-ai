/**
 * Sculpts the Today's fit character and wardrobe into small mesh files in public/figure.
 * Only needed after changing the shapes: npm run figure [part ...]
 */
import { mkdir, writeFile } from "node:fs/promises";
import { lockMesh, STYLES, type Style } from "./locks.ts";
import { mesh, type Mesh } from "./mesh.ts";
import { smin, type Sdf } from "./sdf.ts";
import { fullBody, PARTS, scalp } from "./shapes.ts";

const out = new URL("../../public/figure/", import.meta.url);
await mkdir(out, { recursive: true });
const SCALE = 32767 / 2.2;

/** How enclosed each point is, from 0 (hidden) to 255 (open). Gives soft contact shadows. */
function occlusion(m: Mesh, around: Sdf) {
  const ao = new Uint8Array(m.position.length / 3);
  for (let i = 0; i < ao.length; i++) {
    const [px, py, pz] = m.position.subarray(i * 3, i * 3 + 3) as unknown as number[];
    const [nx, ny, nz] = m.normal.subarray(i * 3, i * 3 + 3) as unknown as number[];
    let dark = 0;
    for (let s = 1; s <= 5; s++) {
      const h = 0.028 * s;
      const d = around(px! + nx! * h, py! + ny! * h, pz! + nz! * h);
      dark += Math.max(0, h - d) / h / 1.55 ** s;
    }
    ao[i] = Math.round(255 * Math.max(0, 1 - dark * 0.85));
  }
  return ao;
}

/** Layout: header length, JSON header, then for each piece positions, normals, shade, indices. */
function pack(pieces: { paint: string; mesh: Mesh; ao: Uint8Array }[]) {
  const chunks: Buffer[] = [];
  let offset = 0;
  const add = (data: Int16Array | Int8Array | Uint8Array | Uint16Array) => {
    const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    const padded = Buffer.concat([bytes, Buffer.alloc((4 - (bytes.length % 4)) % 4)]);
    chunks.push(padded);
    const at = offset;
    offset += padded.length;
    return at;
  };
  const header = pieces.map(({ paint, mesh: m, ao }) => {
    const count = m.position.length / 3;
    if (count > 65535) throw new Error(`${paint}: too many points (${count})`);
    // Four values per point keeps the graphics chip's memory access aligned. The fourth is shade.
    const normals = new Int8Array(count * 4);
    const positions = new Int16Array(count * 4);
    for (let i = 0; i < count; i++)
      for (let a = 0; a < 3; a++) {
        positions[i * 4 + a] = Math.round(m.position[i * 3 + a]! * SCALE);
        normals[i * 4 + a] = Math.round(m.normal[i * 3 + a]! * 127);
      }
    for (let i = 0; i < count; i++) normals[i * 4 + 3] = Math.round((ao[i]! / 255) * 127);
    return {
      paint,
      points: count,
      indices: m.index.length,
      position: add(positions),
      normal: add(normals),
      index: add(new Uint16Array(m.index)),
    };
  });
  let json = JSON.stringify(header);
  json += " ".repeat((4 - (json.length % 4)) % 4);
  const size = Buffer.alloc(4);
  size.writeUInt32LE(json.length);
  return Buffer.concat([size, Buffer.from(json), ...chunks]);
}

const wanted = process.argv.slice(2);
const names = [...Object.keys(PARTS), ...Object.keys(STYLES).map((style) => `hair-${style}`)];
for (const name of names) {
  if (wanted.length && !wanted.includes(name)) continue;
  const started = Date.now();
  const pieces = [];
  const style = PARTS[name] ? null : (name.slice(5) as Style);
  const parts = PARTS[name] ?? [
    {
      paint: "main",
      sdf: scalp(...STYLES[style!].scalp),
      lo: [-0.3, 1.3, -0.3] as [number, number, number],
      hi: [0.3, 1.85, 0.3] as [number, number, number],
      cell: 0.012,
    },
  ];
  const own: Sdf = (x, y, z) => {
    let d = fullBody(x, y, z);
    for (const p of parts)
      if (x > p.lo[0] && x < p.hi[0] && y > p.lo[1] && y < p.hi[1])
        d = smin(d, p.sdf(x, y, z), 0.004);
    return d;
  };
  for (const p of parts) {
    const m = await mesh(p.sdf, p.lo, p.hi, p.cell ?? 0.0105);
    if (!m.index.length) throw new Error(`${name}: an empty ${p.paint} piece`);
    pieces.push({
      paint: p.paint,
      mesh: m,
      // A beard would be one black patch under the chin.
      ao: name.startsWith("beard")
        ? new Uint8Array(m.position.length / 3).fill(255)
        : occlusion(m, own),
    });
  }
  if (style) {
    const m = lockMesh(style);
    pieces.push({ paint: "main", mesh: m, ao: new Uint8Array(m.position.length / 3).fill(255) });
  }
  const file = pack(pieces);
  await writeFile(new URL(`${name}.bin`, out), file);
  const triangles = pieces.reduce((sum, p) => sum + p.mesh.index.length / 3, 0);
  console.log(
    `${name.padEnd(13)} ${String(triangles).padStart(6)} triangles ${(file.length / 1024).toFixed(0).padStart(5)} KB ${Date.now() - started} ms`,
  );
}
