import type { Level, Prop, PropKind, Ring, Road, Vec2 } from "./types";

// Cell flags
export const BLOCK_MOVE = 1;
export const BLOCK_SIGHT = 2;
export const COVER = 4; // low cover (cars, crates, fences, trees)
export const ROAD = 8;
export const WATER = 16;
export const BRIDGE = 32; // a bridge deck (walkable, drawn raised – see `deck`)
export const UNDER = 64; // a bridge deck over a road/rail that is also walkable at ground level
/** Bridges are at least this wide to walk on (OSM footbridges are often 2 m – too tight for a squad). */
export const BRIDGE_MIN_HALF_WIDTH = 1.6;

/** Deck height of a bridge `s` meters along a bridge of length `len`; ramps down at ends that aren't clipped. */
export function deckHeight(s: number, len: number, deckM: number, rampStart: boolean, rampEnd: boolean) {
  const ramp = Math.max(1, Math.min(len * 0.35, deckM * 7));
  let k = 1;
  if (rampStart) k = Math.min(k, s / ramp);
  if (rampEnd) k = Math.min(k, (len - s) / ramp);
  k = Math.max(0, Math.min(1, k));
  return deckM * k * k * (3 - 2 * k);
}

/**
 * Which height something standing at a cell is drawn at. Pure 2D gameplay, but bridges over roads are two levels:
 * on a deck-only cell you're up, off the bridge you're down, and over the road below you keep what you were.
 */
export function standHeight(g: Grid, x: number, z: number, wasOnDeck: boolean): { y: number; onDeck: boolean } {
  const ix = g.cellX(x), iz = g.cellZ(z);
  if (!g.inBounds(ix, iz)) return { y: 0, onDeck: false };
  const i = g.idx(ix, iz), f = g.flags[i]!;
  if (!(f & BRIDGE)) return { y: 0, onDeck: false };
  const onDeck = f & UNDER ? wasOnDeck : true;
  return { y: onDeck ? g.deck[i]! : 0, onDeck };
}

/** Footprint (length along local X, width along local Z) in meters. */
export const PROP_SIZE: Record<PropKind, [number, number]> = {
  car: [4.4, 1.9],
  dumpster: [2.0, 1.3],
  busstop: [3.2, 1.4],
  fence: [2.5, 0.25],
  hedge: [2.5, 0.8],
  wall: [2.5, 0.35],
  crates: [1.4, 1.4],
};

/** 1 m walkability grid covering [-half, half]² in local meters. */
export class Grid {
  readonly size: number; // cells per side
  readonly half: number;
  readonly flags: Uint8Array;
  /** Index into level.buildings, or -1. */
  readonly buildingId: Int32Array;
  /** Bridge deck height per cell (0 = no bridge). */
  readonly deck: Float32Array;

  constructor(sizeM: number) {
    this.size = Math.round(sizeM);
    this.half = this.size / 2;
    this.flags = new Uint8Array(this.size * this.size);
    this.buildingId = new Int32Array(this.size * this.size).fill(-1);
    this.deck = new Float32Array(this.size * this.size);
  }

  idx(ix: number, iz: number) { return iz * this.size + ix; }
  inBounds(ix: number, iz: number) { return ix >= 0 && iz >= 0 && ix < this.size && iz < this.size; }
  cellX(x: number) { return Math.floor(x + this.half); }
  cellZ(z: number) { return Math.floor(z + this.half); }
  center(ix: number, iz: number): Vec2 { return [ix - this.half + 0.5, iz - this.half + 0.5]; }

  flagsAt(x: number, z: number): number {
    const ix = this.cellX(x), iz = this.cellZ(z);
    return this.inBounds(ix, iz) ? this.flags[this.idx(ix, iz)]! : BLOCK_MOVE;
  }
  blocked(ix: number, iz: number): boolean {
    return !this.inBounds(ix, iz) || (this.flags[this.idx(ix, iz)]! & BLOCK_MOVE) !== 0;
  }
  walkableAt(x: number, z: number) { return (this.flagsAt(x, z) & BLOCK_MOVE) === 0; }

  /** Call `fn` for every cell whose centre lies inside the polygon (even–odd over all rings). */
  forEachCellInPolygon(rings: Ring[], fn: (i: number) => void) {
    let minZ = Infinity, maxZ = -Infinity;
    for (const r of rings) for (const p of r) { if (p[1] < minZ) minZ = p[1]; if (p[1] > maxZ) maxZ = p[1]; }
    const z0 = Math.max(0, Math.ceil(minZ + this.half - 0.5));
    const z1 = Math.min(this.size - 1, Math.floor(maxZ + this.half - 0.5));
    const xs: number[] = [];
    for (let iz = z0; iz <= z1; iz++) {
      const zc = iz - this.half + 0.5;
      xs.length = 0;
      for (const r of rings) {
        for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
          const a = r[j]!, b = r[i]!;
          if ((a[1] <= zc && b[1] > zc) || (b[1] <= zc && a[1] > zc)) {
            xs.push(a[0] + ((zc - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
          }
        }
      }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const x0 = Math.max(0, Math.ceil(xs[k]! + this.half - 0.5));
        const x1 = Math.min(this.size - 1, Math.floor(xs[k + 1]! + this.half - 0.5));
        for (let ix = x0; ix <= x1; ix++) fn(iz * this.size + ix);
      }
    }
  }

  /** Cells within `radius` of a polyline segment chain. */
  forEachCellNearLine(line: Vec2[], radius: number, fn: (i: number) => void) {
    for (let s = 0; s < line.length - 1; s++) {
      const a = line[s]!, b = line[s + 1]!;
      const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0]) - radius + this.half));
      const x1 = Math.min(this.size - 1, Math.floor(Math.max(a[0], b[0]) + radius + this.half));
      const z0 = Math.max(0, Math.floor(Math.min(a[1], b[1]) - radius + this.half));
      const z1 = Math.min(this.size - 1, Math.floor(Math.max(a[1], b[1]) + radius + this.half));
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const len2 = dx * dx + dz * dz || 1;
      const r2 = radius * radius;
      for (let iz = z0; iz <= z1; iz++) {
        const pz = iz - this.half + 0.5;
        for (let ix = x0; ix <= x1; ix++) {
          const px = ix - this.half + 0.5;
          let t = ((px - a[0]) * dx + (pz - a[1]) * dz) / len2;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const ex = px - (a[0] + dx * t), ez = pz - (a[1] + dz * t);
          if (ex * ex + ez * ez <= r2) fn(iz * this.size + ix);
        }
      }
    }
  }

  /** Cells under an oriented rectangle (length along local X, width along local Z). */
  forEachCellInRect(pos: Vec2, rotY: number, length: number, width: number, fn: (i: number) => void) {
    const ux = Math.cos(rotY), uz = -Math.sin(rotY); // local X in world
    const vx = Math.sin(rotY), vz = Math.cos(rotY); // local Z in world
    const hl = length / 2, hw = width / 2;
    const ext = Math.hypot(hl, hw);
    const x0 = Math.max(0, Math.floor(pos[0] - ext + this.half));
    const x1 = Math.min(this.size - 1, Math.floor(pos[0] + ext + this.half));
    const z0 = Math.max(0, Math.floor(pos[1] - ext + this.half));
    const z1 = Math.min(this.size - 1, Math.floor(pos[1] + ext + this.half));
    for (let iz = z0; iz <= z1; iz++) {
      for (let ix = x0; ix <= x1; ix++) {
        const dx = ix - this.half + 0.5 - pos[0], dz = iz - this.half + 0.5 - pos[1];
        if (Math.abs(dx * ux + dz * uz) <= hl && Math.abs(dx * vx + dz * vz) <= hw) fn(iz * this.size + ix);
      }
    }
    // Always mark at least the centre cell so small props still count.
    const cx = this.cellX(pos[0]), cz = this.cellZ(pos[1]);
    if (this.inBounds(cx, cz)) fn(this.idx(cx, cz));
  }

  // ---- layer helpers (used by both generation and buildGrid, so results are identical) ----

  addBuilding(index: number, outer: Ring, holes: Ring[] = []) {
    this.forEachCellInPolygon([outer, ...holes], (i) => {
      this.flags[i]! |= BLOCK_MOVE | BLOCK_SIGHT;
      this.buildingId[i] = index;
    });
  }
  addWater(outer: Ring, holes: Ring[] = []) {
    this.forEachCellInPolygon([outer, ...holes], (i) => { this.flags[i]! |= BLOCK_MOVE | WATER; });
  }
  addRoad(line: Vec2[], width: number) {
    this.forEachCellNearLine(line, width / 2, (i) => { this.flags[i]! |= ROAD; });
  }
  /**
   * A bridge deck: walkable even over water, raised to `deckM` with ramps at the (unclipped) ends. Cells where a
   * normal road/rail runs underneath get UNDER (two levels there). Call after water and normal roads.
   */
  addBridge(line: Vec2[], width: number, deckM: number) {
    const cum = [0];
    for (let k = 1; k < line.length; k++) cum.push(cum[k - 1]! + Math.hypot(line[k]![0] - line[k - 1]![0], line[k]![1] - line[k - 1]![1]));
    const len = cum[cum.length - 1]!;
    const edge = (p: Vec2) => Math.max(Math.abs(p[0]), Math.abs(p[1])) >= this.half - 1;
    const rampA = !edge(line[0]!), rampB = !edge(line[line.length - 1]!);
    const r = Math.max(width / 2, BRIDGE_MIN_HALF_WIDTH);
    for (let s = 0; s < line.length - 1; s++) {
      const seg = [line[s]!, line[s + 1]!];
      const a = seg[0]!, b = seg[1]!, segLen = cum[s + 1]! - cum[s]!;
      this.forEachCellNearLine(seg, r, (i) => {
        const ix = i % this.size, iz = (i / this.size) | 0;
        const px = ix - this.half + 0.5, pz = iz - this.half + 0.5;
        const dx = b[0] - a[0], dz = b[1] - a[1];
        const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / (dx * dx + dz * dz || 1)));
        const h = deckHeight(cum[s]! + t * segLen, len, deckM, rampA, rampB);
        const f = this.flags[i]!;
        if ((f & ROAD) && !(f & BRIDGE) && h > 1.2) this.flags[i] = f | UNDER;
        if (this.buildingId[i] === -1) this.flags[i]! &= ~(BLOCK_MOVE | WATER);
        this.flags[i]! |= ROAD | BRIDGE;
        if (h > this.deck[i]!) this.deck[i] = h;
      });
    }
  }
  deckAt(x: number, z: number) {
    const ix = this.cellX(x), iz = this.cellZ(z);
    return this.inBounds(ix, iz) ? this.deck[this.idx(ix, iz)]! : 0;
  }
  addTree(p: Vec2) {
    const ix = this.cellX(p[0]), iz = this.cellZ(p[1]);
    if (this.inBounds(ix, iz)) this.flags[this.idx(ix, iz)]! |= BLOCK_MOVE | COVER;
  }
  addProp(p: Prop) {
    const [l, w] = PROP_SIZE[p.kind];
    this.forEachCellInRect(p.pos, p.rotY, l, w, (i) => { this.flags[i]! |= BLOCK_MOVE | COVER; });
  }
  /** True if every cell under the prop footprint is free (no move-block) and none is a building. */
  propFits(p: Prop, avoidMask = BLOCK_MOVE): boolean {
    const [l, w] = PROP_SIZE[p.kind];
    let ok = true;
    this.forEachCellInRect(p.pos, p.rotY, l + 0.6, w + 0.6, (i) => { if (this.flags[i]! & avoidMask) ok = false; });
    return ok;
  }
  addBorder() {
    const n = this.size;
    for (let k = 0; k < n; k++) {
      this.flags[k]! |= BLOCK_MOVE;
      this.flags[(n - 1) * n + k]! |= BLOCK_MOVE;
      this.flags[k * n]! |= BLOCK_MOVE;
      this.flags[k * n + n - 1]! |= BLOCK_MOVE;
    }
  }
}

/** Normal roads first, then bridges (lowest layer first) so a deck knows what runs under it. */
export function addRoadsAndBridges(g: Grid, roads: Road[]) {
  for (const r of roads) if (!r.bridge) g.addRoad(r.line, r.widthM);
  const bridges = roads.filter((r) => r.bridge).sort((a, b) => a.bridge!.layer - b.bridge!.layer);
  for (const r of bridges) g.addBridge(r.line, r.widthM, r.bridge!.deckM);
}

/** Rebuild the walkability grid from a finished Level (same result as during generation). */
export function buildGrid(level: Level): Grid {
  const g = new Grid(level.meta.sizeM);
  level.buildings.forEach((b, i) => g.addBuilding(i, b.polygon, b.holes));
  for (const a of level.areas) if (a.kind === "water") g.addWater(a.polygon, a.holes);
  addRoadsAndBridges(g, level.roads);
  for (const t of level.trees) g.addTree(t);
  for (const p of level.props) g.addProp(p);
  g.addBorder();
  return g;
}

/** Chebyshev distance (cells) to the nearest move-blocked cell, capped. */
export function clearanceMap(g: Grid, cap = 12): Uint8Array {
  const n = g.size;
  const d = new Uint8Array(n * n).fill(cap);
  const queue = new Int32Array(n * n);
  let head = 0, tail = 0;
  for (let i = 0; i < n * n; i++) if (g.flags[i]! & BLOCK_MOVE) { d[i] = 0; queue[tail++] = i; }
  while (head < tail) {
    const i = queue[head++]!;
    const nd = d[i]! + 1;
    if (nd >= cap) continue;
    const ix = i % n, iz = (i / n) | 0;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const x = ix + dx, z = iz + dz;
      if (x < 0 || z < 0 || x >= n || z >= n) continue;
      const j = z * n + x;
      if (d[j]! > nd) { d[j] = nd; queue[tail++] = j; }
    }
  }
  return d;
}

/** 4-connected components of walkable cells. Returns labels (-1 = blocked) and the largest label. */
export function components(g: Grid): { labels: Int32Array; largest: number; sizes: number[] } {
  const n = g.size;
  const labels = new Int32Array(n * n).fill(-1);
  const sizes: number[] = [];
  const queue = new Int32Array(n * n);
  for (let s = 0; s < n * n; s++) {
    if (labels[s] !== -1 || g.flags[s]! & BLOCK_MOVE) continue;
    const label = sizes.length;
    let head = 0, tail = 0, count = 0;
    queue[tail++] = s;
    labels[s] = label;
    while (head < tail) {
      const i = queue[head++]!;
      count++;
      const ix = i % n;
      const nb = [ix > 0 ? i - 1 : -1, ix < n - 1 ? i + 1 : -1, i - n, i + n];
      for (const j of nb) {
        if (j < 0 || j >= n * n || labels[j] !== -1 || g.flags[j]! & BLOCK_MOVE) continue;
        labels[j] = label;
        queue[tail++] = j;
      }
    }
    sizes.push(count);
  }
  let largest = -1, best = 0;
  sizes.forEach((c, i) => { if (c > best) { best = c; largest = i; } });
  return { labels, largest, sizes };
}

/** BFS step distance (4-connected) from a cell over walkable cells; -1 = unreachable. */
export function bfsDistance(g: Grid, startIdx: number): Int32Array {
  const n = g.size;
  const d = new Int32Array(n * n).fill(-1);
  const queue = new Int32Array(n * n);
  let head = 0, tail = 0;
  d[startIdx] = 0;
  queue[tail++] = startIdx;
  while (head < tail) {
    const i = queue[head++]!;
    const ix = i % n;
    const nb = [ix > 0 ? i - 1 : -1, ix < n - 1 ? i + 1 : -1, i - n, i + n];
    for (const j of nb) {
      if (j < 0 || j >= n * n || d[j] !== -1 || g.flags[j]! & BLOCK_MOVE) continue;
      d[j] = d[i]! + 1;
      queue[tail++] = j;
    }
  }
  return d;
}
