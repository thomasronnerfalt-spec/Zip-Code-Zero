import { BLOCK_MOVE, BLOCK_SIGHT, type Grid } from "./grid";
import type { Vec2 } from "./types";

const SQRT2 = Math.SQRT2;

/** A* over the grid, 8-directional without corner cutting. Returns cell-centre waypoints or null. */
export function findPath(g: Grid, from: Vec2, to: Vec2, maxExpand = 200_000): Vec2[] | null {
  const n = g.size;
  const sx = g.cellX(from[0]), sz = g.cellZ(from[1]);
  const tx = g.cellX(to[0]), tz = g.cellZ(to[1]);
  if (g.blocked(sx, sz) || g.blocked(tx, tz)) return null;
  const start = sz * n + sx, goal = tz * n + tx;
  if (start === goal) return [g.center(tx, tz)];

  const gScore = new Float32Array(n * n).fill(Infinity);
  const came = new Int32Array(n * n).fill(-1);
  const closed = new Uint8Array(n * n);
  const heap = new MinHeap();
  const h = (i: number) => {
    const dx = Math.abs((i % n) - tx), dz = Math.abs(((i / n) | 0) - tz);
    return Math.max(dx, dz) + (SQRT2 - 1) * Math.min(dx, dz);
  };
  gScore[start] = 0;
  heap.push(start, h(start));
  let expanded = 0;

  while (heap.size) {
    const cur = heap.pop();
    if (cur === goal) break;
    if (closed[cur]) continue;
    closed[cur] = 1;
    if (++expanded > maxExpand) return null;
    const cx = cur % n, cz = (cur / n) | 0;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const x = cx + dx, z = cz + dz;
        if (g.blocked(x, z)) continue;
        if (dx && dz && (g.blocked(cx + dx, cz) || g.blocked(cx, cz + dz))) continue; // no corner cutting
        const j = z * n + x;
        if (closed[j]) continue;
        const ng = gScore[cur]! + (dx && dz ? SQRT2 : 1);
        if (ng < gScore[j]!) {
          gScore[j] = ng;
          came[j] = cur;
          heap.push(j, ng + h(j));
        }
      }
    }
  }
  if (came[goal] === -1) return null;
  const path: Vec2[] = [];
  for (let i = goal; i !== -1; i = came[i]!) path.push(g.center(i % n, (i / n) | 0));
  return path.reverse();
}

/** Grid raycast (DDA). True if no cell along the segment has any bit of `mask` set. */
export function lineOfSight(g: Grid, a: Vec2, b: Vec2, mask = BLOCK_SIGHT): boolean {
  let ix = g.cellX(a[0]), iz = g.cellZ(a[1]);
  const ex = g.cellX(b[0]), ez = g.cellZ(b[1]);
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const stepX = dx > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
  const tDX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const tDZ = dz !== 0 ? Math.abs(1 / dz) : Infinity;
  const fx = a[0] + g.half - ix, fz = a[1] + g.half - iz; // position inside the cell (0..1)
  let tMaxX = dx !== 0 ? (dx > 0 ? 1 - fx : fx) * tDX : Infinity;
  let tMaxZ = dz !== 0 ? (dz > 0 ? 1 - fz : fz) * tDZ : Infinity;
  for (let guard = 0; guard < 4 * g.size; guard++) {
    if (!g.inBounds(ix, iz)) return false;
    if (g.flags[g.idx(ix, iz)]! & mask) return false;
    if (ix === ex && iz === ez) return true;
    if (tMaxX < tMaxZ) { tMaxX += tDX; ix += stepX; } else { tMaxZ += tDZ; iz += stepZ; }
  }
  return true;
}

/**
 * Grid raycast from `from` along unit direction (dx, dz). Returns the distance to the first cell with any bit of
 * `mask` set (or leaving the grid), capped at maxDist. Also reports the distance to the first cell with `softMask`
 * (e.g. low cover) so callers can treat it separately.
 */
export function raycast(g: Grid, from: Vec2, dx: number, dz: number, maxDist: number, mask = BLOCK_SIGHT, softMask = 0): { dist: number; softDist: number } {
  let ix = g.cellX(from[0]), iz = g.cellZ(from[1]);
  const stepX = dx > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
  const tDX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const tDZ = dz !== 0 ? Math.abs(1 / dz) : Infinity;
  const fx = from[0] + g.half - ix, fz = from[1] + g.half - iz;
  let tMaxX = dx !== 0 ? (dx > 0 ? 1 - fx : fx) * tDX : Infinity;
  let tMaxZ = dz !== 0 ? (dz > 0 ? 1 - fz : fz) * tDZ : Infinity;
  let t = 0, softDist = Infinity, first = true;
  while (t <= maxDist) {
    if (!g.inBounds(ix, iz)) return { dist: Math.min(t, maxDist), softDist };
    const f = g.flags[g.idx(ix, iz)]!;
    // The starting cell never counts (you can stand right next to a wall or behind a car).
    if (!first && f & mask) return { dist: Math.min(t, maxDist), softDist };
    if (softMask && !first && f & softMask && softDist === Infinity) softDist = t;
    first = false;
    if (tMaxX < tMaxZ) { t = tMaxX; tMaxX += tDX; ix += stepX; } else { t = tMaxZ; tMaxZ += tDZ; iz += stepZ; }
  }
  return { dist: maxDist, softDist };
}

/** Walkable straight line (for path smoothing): no move-blocked cell along it. */
export const walkableLine = (g: Grid, a: Vec2, b: Vec2) => lineOfSight(g, a, b, BLOCK_MOVE);

class MinHeap {
  private items: number[] = [];
  private prio: number[] = [];
  get size() { return this.items.length; }
  push(item: number, p: number) {
    const it = this.items, pr = this.prio;
    let i = it.length;
    it.push(item); pr.push(p);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (pr[parent]! <= p) break;
      it[i] = it[parent]!; pr[i] = pr[parent]!;
      i = parent;
    }
    it[i] = item; pr[i] = p;
  }
  pop(): number {
    const it = this.items, pr = this.prio;
    const top = it[0]!;
    const lastI = it.pop()!, lastP = pr.pop()!;
    if (it.length) {
      let i = 0;
      const len = it.length;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i, mp = lastP;
        if (l < len && pr[l]! < mp) { m = l; mp = pr[l]!; }
        if (r < len && pr[r]! < mp) { m = r; mp = pr[r]!; }
        if (m === i) break;
        it[i] = it[m]!; pr[i] = pr[m]!;
        i = m;
      }
      it[i] = lastI; pr[i] = lastP;
    }
    return top;
  }
}
