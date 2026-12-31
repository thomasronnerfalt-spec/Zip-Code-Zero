// City-block roofs and facade trim for the AA art pass (docs/aa-art-plan.md, step 2).
// Stockholm-style stone-city blocks: a sloped sheet-metal band all around the block (street side and courtyard side)
// with a flat top, no slope against a neighbour (party wall → the roofs meet, taller neighbours show a fire wall).
// Plus cornice and plinth strips that stand out from the wall. All render-only geometry, merged into the buildings.
import { BufferGeometry, Color, Float32BufferAttribute, ShapeGeometry, Shape, Vector2 } from "three";
import type { Ring } from "../mapgen/types";

export interface RingInfo { ring: Ring; hole: boolean }

/** Point in polygon (even-odd). */
export function inRing(r: Ring, x: number, z: number) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i]!, b = r[j]!;
    if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}

export function inBuilding(outer: Ring, holes: Ring[], x: number, z: number) {
  return inRing(outer, x, z) && !holes.some((h) => inRing(h, x, z));
}

/** Unit normal of edge i (from vertex i to i+1) pointing into the building (away from the outside / the hole). */
export function inwardNormals(r: Ring, outer: Ring, holes: Ring[]): [number, number][] {
  return r.map((a, i) => {
    const b = r[(i + 1) % r.length]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    let nx = -(b[1] - a[1]) / len, nz = (b[0] - a[0]) / len;
    const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
    if (!inBuilding(outer, holes, mx + nx * 0.08, mz + nz * 0.08)) { nx = -nx; nz = -nz; }
    return [nx, nz];
  });
}

/** Offset a ring inward by a distance per edge (0 keeps the edge in place). Vertices: intersection of offset lines. */
export function offsetRing(r: Ring, normals: [number, number][], d: number[]): Ring {
  const n = r.length;
  return r.map((v, i) => {
    const p = (i - 1 + n) % n;
    const [ax, az] = normals[p]!, [bx, bz] = normals[i]!;
    const da = d[p]!, db = d[i]!;
    const det = ax * bz - az * bx;
    let x: number, z: number;
    if (Math.abs(det) < 0.08) {
      const k = (da + db) / 2;
      x = v[0] + ((ax + bx) / 2) * k; z = v[1] + ((az + bz) / 2) * k;
    } else {
      // n_a · p = n_a · v + da, n_b · p = n_b · v + db
      const ca = ax * v[0] + az * v[1] + da, cb = bx * v[0] + bz * v[1] + db;
      x = (ca * bz - az * cb) / det; z = (ax * cb - ca * bx) / det;
    }
    const lim = 3 * Math.max(da, db, 0.01), dx = x - v[0], dz = z - v[1], len = Math.hypot(dx, dz);
    if (len > lim) { x = v[0] + (dx / len) * lim; z = v[1] + (dz / len) * lim; }
    return [x, z] as [number, number];
  });
}

const segX = (a: [number, number], b: [number, number], c: [number, number], d: [number, number]) => {
  const o = (p: [number, number], q: [number, number], r: [number, number]) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
};

function ringsCross(rings: Ring[]) {
  const edges: [[number, number], [number, number]][] = [];
  for (const r of rings) for (let i = 0; i < r.length; i++) edges.push([r[i]!, r[(i + 1) % r.length]!]);
  if (edges.length > 400) return true;
  for (let i = 0; i < edges.length; i++)
    for (let j = i + 1; j < edges.length; j++) {
      const [a, b] = edges[i]!, [c, d] = edges[j]!;
      if (a === c || a === d || b === c || b === d) continue;
      if (segX(a, b, c, d)) return true;
    }
  return false;
}

export const ringArea = (r: Ring) => {
  let s = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j]![0] - r[i]![0]) * (r[j]![1] + r[i]![1]);
  return s / 2;
};

export interface BandRoof { geo: BufferGeometry; dormerEdges: { a: [number, number]; b: [number, number]; n: [number, number] }[]; slope: number; depth: number }

/**
 * Sloped band roof over a block: every free edge (not against a neighbour) slopes up and inward over `depth` m to
 * `rise` m, the rest is a flat top. Returns null when the footprint is too thin or odd for a clean inset.
 */
export function bandRoof(outer: Ring, holes: Ring[], party: boolean[][], eave: number, depth: number, rise: number, roof: Color, top: Color): BandRoof | null {
  const rings = [outer, ...holes];
  if (rings.some((r) => r.length < 3 || r.length > 120)) return null;
  const normals = rings.map((r) => inwardNormals(r, outer, holes));
  for (const k of [1, 0.7, 0.5]) {
    const d = depth * k;
    const dists = rings.map((r, ri) => r.map((_, i) => (party[ri]?.[i] ? 0 : d)));
    if (dists.every((ds) => ds.every((x) => x === 0))) return null;
    const inset = rings.map((r, ri) => offsetRing(r, normals[ri]!, dists[ri]!));
    // valid: same orientation, not collapsed, no crossings, moved vertices stay inside the building
    const ok = inset.every((r, ri) => {
      const a0 = ringArea(rings[ri]!), a1 = ringArea(r);
      return Math.sign(a0) === Math.sign(a1) && (ri > 0 || Math.abs(a1) > Math.abs(a0) * 0.06);
    }) && !ringsCross(inset) && inset.every((r, ri) => r.every((p, i) => {
      const ds = dists[ri]!, prev = ds[(i - 1 + ds.length) % ds.length]!;
      return ds[i] === 0 || prev === 0 || inBuilding(outer, holes, p[0], p[1]);
    }));
    if (!ok) continue;
    const pos: number[] = [], col: number[] = [];
    const ov = 0.32, rise_ = rise * k, y1 = eave + rise_;
    const quad = (p: number[][], c: Color) => {
      // wind so the face points up
      const [a, b, cc, dd] = p as [number[], number[], number[], number[]];
      const ux = b[0]! - a[0]!, uy = b[1]! - a[1]!, uz = b[2]! - a[2]!, vx = cc[0]! - a[0]!, vy = cc[1]! - a[1]!, vz = cc[2]! - a[2]!;
      const ny = uz * vx - ux * vz;
      void uy; void vy;
      const t = ny >= 0 ? [a, b, cc, a, cc, dd] : [a, cc, b, a, dd, cc];
      for (const q of t) { pos.push(q[0]!, q[1]!, q[2]!); col.push(c.r, c.g, c.b); }
    };
    const dormerEdges: BandRoof["dormerEdges"] = [];
    rings.forEach((r, ri) => {
      const n = normals[ri]!, ds = dists[ri]!, ins = inset[ri]!;
      // outer edge pushed out by the overhang (free edges only) and dropped a little below the eave
      const out = offsetRing(r, n, ds.map((x) => (x > 0 ? -ov : 0)));
      const y0 = eave - ov * (rise_ / d);
      for (let i = 0; i < r.length; i++) {
        if (ds[i] === 0) continue;
        const j = (i + 1) % r.length;
        quad([[out[i]![0], y0, out[i]![1]], [out[j]![0], y0, out[j]![1]], [ins[j]![0], y1, ins[j]![1]], [ins[i]![0], y1, ins[i]![1]]], roof);
        // soffit under the overhang
        quad([[r[i]![0], eave - 0.02, r[i]![1]], [r[j]![0], eave - 0.02, r[j]![1]], [out[j]![0], y0 - 0.02, out[j]![1]], [out[i]![0], y0 - 0.02, out[i]![1]]], roof.clone().multiplyScalar(0.6));
        const a = r[i]!, b = r[j]!;
        if (ri === 0 && Math.hypot(b[0] - a[0], b[1] - a[1]) >= 8) dormerEdges.push({ a, b, n: n[i]! });
      }
    });
    const shape = new Shape(inset[0]!.map(([x, z]) => new Vector2(x, -z)));
    for (const h of inset.slice(1)) shape.holes.push(new Shape(h.map(([x, z]) => new Vector2(x, -z))));
    const flat = new ShapeGeometry(shape).toNonIndexed();
    flat.rotateX(-Math.PI / 2);
    const fp = flat.attributes.position!;
    for (let i = 0; i < fp.count; i++) { pos.push(fp.getX(i), y1, fp.getZ(i)); col.push(top.r, top.g, top.b); }
    flat.dispose();
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new Float32BufferAttribute(col, 3));
    // roof code -2: standing-seam sheet metal (shader); the flat top gets the same, it reads as one roof
    g.setAttribute("facade", new Float32BufferAttribute(new Float32Array((pos.length / 3) * 4).map((_, k) => (k % 4 === 3 ? -2 : 0)), 4));
    g.computeVertexNormals();
    return { geo: g, dormerEdges, slope: rise_ / d, depth: d };
  }
  return null;
}

/**
 * A strip standing out from the wall along the given edges (cornice, plinth, string course): outer face, top and
 * bottom. `out` m proud of the wall, from y0 to y1.
 */
export function wallStrip(r: Ring, normals: [number, number][], use: boolean[], out: number, y0: number, y1: number, c: Color, code = -1): BufferGeometry | null {
  const o = offsetRing(r, normals, r.map(() => -out));
  const pos: number[] = [], nor: number[] = [], col: number[] = [];
  const face = (p: number[][], nx: number, ny: number, nz: number) => {
    const [a, b, cc, d] = p as [number[], number[], number[], number[]];
    // wind so the geometric normal matches (nx, ny, nz)
    const ux = b[0]! - a[0]!, uy = b[1]! - a[1]!, uz = b[2]! - a[2]!, vx = cc[0]! - a[0]!, vy = cc[1]! - a[1]!, vz = cc[2]! - a[2]!;
    const gx = uy * vz - uz * vy, gy = uz * vx - ux * vz, gz = ux * vy - uy * vx;
    const t = gx * nx + gy * ny + gz * nz >= 0 ? [a, b, cc, a, cc, d] : [a, cc, b, a, d, cc];
    for (const q of t) { pos.push(q[0]!, q[1]!, q[2]!); nor.push(nx, ny, nz); col.push(c.r, c.g, c.b); }
  };
  let any = false;
  for (let i = 0; i < r.length; i++) {
    if (!use[i]) continue;
    any = true;
    const j = (i + 1) % r.length;
    const [nx, nz] = normals[i]!; // inward → the strip faces -n
    const a = r[i]!, b = r[j]!, A = o[i]!, B = o[j]!;
    face([[A[0], y0, A[1]], [B[0], y0, B[1]], [B[0], y1, B[1]], [A[0], y1, A[1]]], -nx, 0, -nz);
    face([[a[0], y1, a[1]], [b[0], y1, b[1]], [B[0], y1, B[1]], [A[0], y1, A[1]]], 0, 1, 0);
    face([[a[0], y0, a[1]], [b[0], y0, b[1]], [B[0], y0, B[1]], [A[0], y0, A[1]]], 0, -1, 0);
    // close the strip ends where the next/previous edge is not stripped
    if (!use[(i - 1 + r.length) % r.length]) face([[a[0], y0, a[1]], [A[0], y0, A[1]], [A[0], y1, A[1]], [a[0], y1, a[1]]], -(b[0] - a[0]), 0, -(b[1] - a[1]));
    if (!use[j]) face([[b[0], y0, b[1]], [B[0], y0, B[1]], [B[0], y1, B[1]], [b[0], y1, b[1]]], b[0] - a[0], 0, b[1] - a[1]);
  }
  if (!any) return null;
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new Float32BufferAttribute(col, 3));
  g.setAttribute("facade", new Float32BufferAttribute(new Float32Array((pos.length / 3) * 4).map((_, k) => (k % 4 === 3 ? code : 0)), 4));
  return g;
}

/** Spatial lookup of footprints, for "is this edge against a neighbour?" (party walls). */
export class FootprintIndex {
  private cells = new Map<string, number[]>();
  constructor(private rings: { outer: Ring; holes: Ring[] }[], private cell = 24) {
    rings.forEach((r, i) => {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const [x, z] of r.outer) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
      for (let cx = Math.floor(x0 / cell); cx <= Math.floor(x1 / cell); cx++)
        for (let cz = Math.floor(z0 / cell); cz <= Math.floor(z1 / cell); cz++) {
          const k = cx + "," + cz;
          if (!this.cells.has(k)) this.cells.set(k, []);
          this.cells.get(k)!.push(i);
        }
    });
  }
  /** Index of another footprint containing (x, z), or -1. */
  at(x: number, z: number, not: number) {
    for (const i of this.cells.get(Math.floor(x / this.cell) + "," + Math.floor(z / this.cell)) ?? []) {
      if (i === not) continue;
      const r = this.rings[i]!;
      if (inBuilding(r.outer, r.holes, x, z)) return i;
    }
    return -1;
  }
  /** Per edge: true when the edge runs against another building (2 of 3 probes just outside land in one). */
  party(i: number, ring: Ring, normals: [number, number][]): boolean[] {
    return ring.map((a, e) => {
      const b = ring[(e + 1) % ring.length]!;
      const [nx, nz] = normals[e]!;
      let hits = 0;
      for (const t of [0.2, 0.5, 0.8]) {
        const x = a[0] + (b[0] - a[0]) * t - nx * 0.7, z = a[1] + (b[1] - a[1]) * t - nz * 0.7;
        if (this.at(x, z, i) >= 0) hits++;
      }
      return hits >= 2;
    });
  }
}
