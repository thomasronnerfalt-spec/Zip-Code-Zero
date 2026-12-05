// Villa plots (tomter): OSM almost never maps gardens, so we derive them. Every small house claims the open ground
// around it (a multi-source flood fill on the 1 m grid, stopped by roads, water, other buildings and a max reach);
// where two houses' claims meet is the boundary between their plots, like on a real plot map. From that:
//  - a lawn polygon per plot (area kind "garden"),
//  - a hedge / picket fence along the street side with a gate where the driveway meets the street,
//  - fences or hedges along the shared boundaries (with the odd gap, so gardens stay walkable),
//  - a driveway from the street to the house (area kind "driveway"),
//  - garden trees, mostly behind the house.
import { simplifyRing } from "./geom";
import { BLOCK_MOVE, BRIDGE, ROAD, WATER, type Grid } from "./grid";
import type { Region } from "./region";
import type { Rng } from "./rng";
import type { Area, Building, Prop, Ring, Vec2 } from "./types";

export interface Plot {
  /** Index into level.buildings (the house). */
  building: number;
  polygon: Ring;
  /** Unit direction from the house toward the street (null when the plot doesn't touch a street). */
  front: Vec2 | null;
  /** What the street side is lined with. */
  edge: PlotEdge;
}

export type PlotEdge = "hedge" | "fence" | "wall" | "open";
type Mix = [PlotEdge, number][];
/** How plots are bounded, per region: street side, shared sides (one pick per plot) and the chance of a gap. */
export interface PlotStyle {
  street: Mix; side: Mix; sideGap: number;
  /** Shrubs along the house front (US "foundation planting") – also keeps some cover on open front lawns. */
  foundationShrubs?: boolean;
}
export const PLOT_STYLES: Record<Region | "default", PlotStyle> = {
  // Swedish villa: clipped hedge or picket fence to the street, hedges/fences between neighbours
  nordic: { street: [["hedge", 0.55], ["fence", 0.3], ["open", 0.15]], side: [["hedge", 0.5], ["fence", 0.5]], sideGap: 0.4 },
  // North American suburb: many open front lawns, low hedges on others, foundation shrubs, privacy fences between
  // back yards (with plenty of gaps: fewer gaps made bots clearly lose more – see DECISIONS.md)
  na: { street: [["open", 0.4], ["hedge", 0.45], ["fence", 0.15]], side: [["fence", 0.65], ["open", 0.35]], sideGap: 0.45, foundationShrubs: true },
  // British semis: low brick front wall or hedge, panel fences between gardens
  uk: { street: [["wall", 0.5], ["hedge", 0.38], ["open", 0.12]], side: [["fence", 0.65], ["hedge", 0.35]], sideGap: 0.4 },
  // Mediterranean: rendered walls all round, the odd railing
  med: { street: [["wall", 0.85], ["fence", 0.1], ["open", 0.05]], side: [["wall", 0.8], ["hedge", 0.2]], sideGap: 0.45 },
  // Denmark: beech/privet hedges almost everywhere
  dk: { street: [["hedge", 0.7], ["open", 0.2], ["fence", 0.1]], side: [["hedge", 0.7], ["fence", 0.3]], sideGap: 0.4 },
  // Netherlands: low hedges or open front gardens, wooden "schuttingen" between back gardens
  nl: { street: [["hedge", 0.5], ["open", 0.3], ["fence", 0.2]], side: [["fence", 0.55], ["hedge", 0.45]], sideGap: 0.4 },
  // Germany/Austria: garden fences or hedges to the street, hedges and fences between neighbours
  de: { street: [["fence", 0.45], ["hedge", 0.4], ["open", 0.15]], side: [["hedge", 0.5], ["fence", 0.5]], sideGap: 0.4 },
  // continental Europe and elsewhere: unchanged from before regions existed (same mix as nordic), so those levels
  // and replays stay the same
  eu: { street: [["hedge", 0.55], ["fence", 0.3], ["open", 0.15]], side: [["hedge", 0.5], ["fence", 0.5]], sideGap: 0.4 },
  default: { street: [["hedge", 0.55], ["fence", 0.3], ["open", 0.15]], side: [["hedge", 0.5], ["fence", 0.5]], sideGap: 0.4 },
};
const pickMix = (v: number, m: Mix): PlotEdge => { let acc = 0; for (const [k, w] of m) { acc += w; if (v < acc) return k; } return m[m.length - 1]![0]; };
const PROP_W: Record<Exclude<PlotEdge, "open">, number> = { hedge: 0.8, fence: 0.25, wall: 0.35 };

export const PLOTS = {
  reachM: 16, // a house claims ground up to this far away
  minCells: 60, // smaller claims (squeezed between roads) are not plots
  maxPlots: 400,
  maxProps: 1400,
  maxTrees: 900,
};

const HOUSE_TYPES = new Set(["house", "detached", "semidetached_house", "bungalow", "cabin", "farm", "villa", "residential_house"]);

/** Small residential buildings that get a plot. Garages and sheds (< 45 m²) are not houses but may stand on one. */
export function isVilla(b: Building, area: number): boolean {
  if (b.style?.type && HOUSE_TYPES.has(b.style.type)) return area >= 45;
  return (b.kind === "residential" || b.kind === "other") && b.heightM <= 10 && area >= 45 && area <= 420;
}

const shoelace = (r: Ring) => { let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j]![0] - r[i]![0]) * (r[j]![1] + r[i]![1]); return Math.abs(s / 2); };
const round2 = (v: number) => Math.round(v * 100) / 100 + 0;

export function makePlots(grid: Grid, buildings: Building[], rng: Rng, region?: Region): { plots: Plot[]; areas: Area[]; props: Prop[]; trees: Vec2[] } {
  const N = grid.size;
  const style = PLOT_STYLES[region ?? "default"];
  const owner = new Int32Array(N * N).fill(-1); // plot slot per cell
  const dist = new Float32Array(N * N).fill(Infinity);
  const villas: number[] = [];
  buildings.forEach((b, i) => { if (villas.length < PLOTS.maxPlots && isVilla(b, shoelace(b.polygon))) villas.push(i); });
  const slotOf = new Map<number, number>(villas.map((bi, s) => [bi, s]));
  const small = (bi: number) => bi >= 0 && shoelace(buildings[bi]!.polygon) < 45; // garage/shed: can stand on a plot

  // ---- flood fill (Dijkstra-ish with 8 neighbours, BFS by rings is enough on a 1 m grid) ----
  let frontier: number[] = [];
  for (let i = 0; i < N * N; i++) {
    const s = slotOf.get(grid.buildingId[i]!);
    if (s !== undefined) { owner[i] = s; dist[i] = 0; frontier.push(i); }
  }
  const passable = (i: number) => {
    const bi = grid.buildingId[i]!;
    if (bi >= 0 && !small(bi)) return false;
    return !(grid.flags[i]! & (ROAD | WATER | BRIDGE));
  };
  const D8 = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.41], [1, -1, 1.41], [-1, 1, 1.41], [-1, -1, 1.41]] as const;
  while (frontier.length) {
    const next: number[] = [];
    for (const i of frontier) {
      const x = i % N, z = (i / N) | 0;
      for (const [dx, dz, c] of D8) {
        const nx = x + dx, nz = z + dz;
        if (nx < 1 || nz < 1 || nx >= N - 1 || nz >= N - 1) continue;
        const j = nz * N + nx;
        const d = dist[i]! + c;
        if (d > PLOTS.reachM || d >= dist[j]! || !passable(j)) continue;
        dist[j] = d; owner[j] = owner[i]!;
        next.push(j);
      }
    }
    frontier = next;
  }

  // ---- per plot: cells, outline, street side ----
  const cells: number[][] = villas.map(() => []);
  for (let i = 0; i < N * N; i++) if (owner[i]! >= 0 && grid.buildingId[i] === -1) cells[owner[i]!]!.push(i);
  const plots: Plot[] = [], areas: Area[] = [], props: Prop[] = [], trees: Vec2[] = [];
  const isRoad = (x: number, z: number) => x >= 0 && z >= 0 && x < N && z < N && !!(grid.flags[z * N + x]! & ROAD);
  const center = (i: number): Vec2 => grid.center(i % N, (i / N) | 0);

  villas.forEach((bi, s) => {
    const cs = cells[s]!;
    if (cs.length < PLOTS.minCells) return;
    const outline = traceOutline(cs, N, grid);
    if (!outline) return;
    const b = buildings[bi]!;
    const hc: Vec2 = b.polygon.reduce<Vec2>((a, p) => [a[0] + p[0] / b.polygon.length, a[1] + p[1] / b.polygon.length], [0, 0]);
    // street side: plot cells next to a road
    let fx = 0, fz = 0, fn = 0;
    for (const i of cs) {
      const x = i % N, z = (i / N) | 0;
      if (isRoad(x + 1, z) || isRoad(x - 1, z) || isRoad(x, z + 1) || isRoad(x, z - 1)) { const c = center(i); fx += c[0]; fz += c[1]; fn++; }
    }
    let front: Vec2 | null = null;
    if (fn >= 3) { const dx = fx / fn - hc[0], dz = fz / fn - hc[1], l = Math.hypot(dx, dz) || 1; front = [round2(dx / l), round2(dz / l)]; }
    const v = rng();
    const edge: PlotEdge = !front ? "open" : pickMix(v, style.street);
    plots.push({ building: bi, polygon: outline, front, edge });
    areas.push({ id: `plot_${b.id}`, polygon: outline, kind: "garden" });

    // driveway: straight from the house toward the street, gate gap in the street-side hedge
    let gate: Vec2 | null = null;
    if (front) {
      const start = edgePoint(b.polygon, hc, front);
      for (let d = 0; d < PLOTS.reachM + 2; d += 0.5) {
        const p: Vec2 = [start[0] + front[0] * d, start[1] + front[1] * d];
        if (isRoad(grid.cellX(p[0]), grid.cellZ(p[1]))) {
          if (d > 1.5) {
            gate = p;
            areas.push({ id: `drive_${b.id}`, polygon: strip(start, p, 1.5), kind: "driveway" });
          }
          break;
        }
        const i = grid.idx(grid.cellX(p[0]), grid.cellZ(p[1]));
        if (owner[i] !== s && grid.buildingId[i] === -1) break; // left the plot – no straight driveway
      }
    }

    // foundation shrubs: a row of low hedge pieces 1.4 m in front of the facade, leaving the driveway side free
    if (style.foundationShrubs && front) {
      const e = edgePoint(b.polygon, hc, front);
      const sx = -front[1], sz = front[0];
      for (const side of [-1, 1]) {
        if (rng() < 0.25) continue;
        const off = side * (2.2 + rng() * 1.5);
        const p: Vec2 = [round2(e[0] + front[0] * 1.4 + sx * off), round2(e[1] + front[1] * 1.4 + sz * off)];
        const prop: Prop = { kind: "hedge", pos: p, rotY: Math.round(Math.atan2(-sz, sx) * 1000) / 1000 + 0 };
        let bad = false;
        grid.forEachCellInRect(prop.pos, prop.rotY, 2.6, 1.0, (i) => {
          if (grid.flags[i]! & (ROAD | WATER | BRIDGE | BLOCK_MOVE) || grid.buildingId[i] !== -1 || owner[i] !== s) bad = true;
        });
        if (gate && Math.hypot(p[0] - gate[0], p[1] - gate[1]) < 2) bad = true;
        if (bad || props.length >= PLOTS.maxProps) continue;
        // keep the driveway clear
        const ds = (p[0] - e[0]) * sx + (p[1] - e[1]) * sz;
        if (gate && Math.abs(ds) < 2.4) continue;
        props.push(prop);
        grid.addProp(prop);
      }
    }

    // boundary props along the outline (inset 0.5 m into the plot)
    const sideKind = pickMix(rng(), style.side);
    for (let k = 0; k < outline.length && props.length < PLOTS.maxProps; k++) {
      const a = outline[k]!, c = outline[(k + 1) % outline.length]!;
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
      if (len < 2) continue;
      const ux = (c[0] - a[0]) / len, uz = (c[1] - a[1]) / len;
      // inward normal: test which side the plot is on
      let nx = -uz, nz = ux;
      const mid: Vec2 = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
      if (!inPlot(mid[0] + nx * 1.2, mid[1] + nz * 1.2)) { nx = -nx; nz = -nz; }
      // what's on the other side: street, another plot, or something else
      const ox = mid[0] - nx * 1.2, oz = mid[1] - nz * 1.2;
      const oix = grid.cellX(ox), oiz = grid.cellZ(oz);
      const street = isRoad(oix, oiz) || isRoad(grid.cellX(ox - nx), grid.cellZ(oz - nz));
      const other = grid.inBounds(oix, oiz) ? owner[grid.idx(oix, oiz)]! : -1;
      let k0: PlotEdge;
      if (street) k0 = edge;
      else if (other >= 0 && other !== s) { if (other < s) continue; k0 = sideKind; } // shared edge: drawn once
      else continue; // back onto a park/forest/building: leave open
      if (k0 === "open") continue;
      const kind = k0;
      const n = Math.floor(len / 2.5);
      const gapAt = !street && rng() < style.sideGap ? Math.floor(rng() * n) : -1;
      for (let m = 0; m < n && props.length < PLOTS.maxProps; m++) {
        if (m === gapAt) continue;
        const d = (len - n * 2.5) / 2 + 1.25 + m * 2.5;
        const p: Vec2 = [a[0] + ux * d + nx * 0.5, a[1] + uz * d + nz * 0.5];
        if (street && gate && Math.hypot(p[0] - gate[0], p[1] - gate[1]) < 3.2) continue; // the gate
        const prop: Prop = { kind, pos: [round2(p[0]), round2(p[1])], rotY: Math.round(Math.atan2(-uz, ux) * 1000) / 1000 + 0 };
        let bad = false;
        grid.forEachCellInRect(prop.pos, prop.rotY, 2.4, PROP_W[kind], (i) => {
          if (grid.flags[i]! & (ROAD | WATER | BRIDGE | BLOCK_MOVE) || grid.buildingId[i] !== -1) bad = true;
        });
        if (bad) continue;
        props.push(prop);
        grid.addProp(prop);
      }
    }

    // garden trees: 1–4, at least 3.5 m from the house and 2 m inside the plot, preferably behind the house
    const want = Math.min(4, 1 + Math.floor(cs.length / 160));
    const spots = cs.filter((i) => dist[i]! >= 3.5 && interior(i, s, 2));
    let planted = 0;
    for (let t = 0; t < want * 4 && planted < want && spots.length && trees.length < PLOTS.maxTrees; t++) {
      const i = spots[Math.floor(rng() * spots.length)]!;
      const c = center(i);
      if (front && (c[0] - hc[0]) * front[0] + (c[1] - hc[1]) * front[1] > 2 && rng() < 0.7) continue; // mostly behind
      if (grid.flags[i]! & BLOCK_MOVE) continue;
      if (trees.some((q) => Math.hypot(q[0] - c[0], q[1] - c[1]) < 4.5)) continue;
      const p: Vec2 = [round2(c[0] + (rng() - 0.5) * 0.6), round2(c[1] + (rng() - 0.5) * 0.6)];
      trees.push(p);
      grid.addTree(p);
      planted++;
    }

    function inPlot(x: number, z: number) {
      const ix = grid.cellX(x), iz = grid.cellZ(z);
      if (!grid.inBounds(ix, iz)) return false;
      const i = grid.idx(ix, iz);
      return owner[i] === s || grid.buildingId[i] === bi;
    }
  });

  function interior(i: number, s: number, r: number) {
    const x = i % N, z = (i / N) | 0;
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      const j = (z + dz) * N + (x + dx);
      if (j < 0 || j >= N * N || (owner[j] !== s && grid.buildingId[j] !== villas[s])) return false;
    }
    return true;
  }
  return { plots, areas, props, trees };
}

/** The point where a ray from the house centre in direction `d` leaves the footprint. */
function edgePoint(poly: Ring, c: Vec2, d: Vec2): Vec2 {
  let best = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!;
    const ex = b[0] - a[0], ez = b[1] - a[1];
    const den = d[0] * ez - d[1] * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((a[0] - c[0]) * ez - (a[1] - c[1]) * ex) / den;
    const u = ((a[0] - c[0]) * d[1] - (a[1] - c[1]) * d[0]) / den;
    if (t > 0 && u >= 0 && u <= 1) best = Math.max(best, t);
  }
  return [c[0] + d[0] * (best + 0.2), c[1] + d[1] * (best + 0.2)];
}

/** A 2·half m wide rectangle from a to b. */
function strip(a: Vec2, b: Vec2, half: number): Ring {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const nx = -(b[1] - a[1]) / l * half, nz = (b[0] - a[0]) / l * half;
  return [[a[0] + nx, a[1] + nz], [b[0] + nx, b[1] + nz], [b[0] - nx, b[1] - nz], [a[0] - nx, a[1] - nz]].map(([x, z]) => [round2(x!), round2(z!)] as Vec2);
}

/** Outline of a set of grid cells (the longest boundary loop), simplified. Cell edges are chained into loops. */
function traceOutline(cs: number[], N: number, grid: Grid): Ring | null {
  const inSet = new Set(cs);
  // directed edges with the region on the left: key = start corner → end corner
  const next = new Map<number, number[]>();
  const K = (x: number, z: number) => z * (N + 1) + x;
  const add = (x0: number, z0: number, x1: number, z1: number) => { const k = K(x0, z0); (next.get(k) ?? next.set(k, []).get(k)!).push(K(x1, z1)); };
  for (const i of cs) {
    const x = i % N, z = (i / N) | 0;
    if (!inSet.has(i - N)) add(x, z, x + 1, z);
    if (!inSet.has(i + 1)) add(x + 1, z, x + 1, z + 1);
    if (!inSet.has(i + N)) add(x + 1, z + 1, x, z + 1);
    if (!inSet.has(i - 1)) add(x, z + 1, x, z);
  }
  let best: number[] = [];
  const used = new Set<string>();
  for (const [start, ends] of next) {
    for (const e0 of ends) {
      if (used.has(`${start}>${e0}`)) continue;
      const loop = [start];
      let cur = start, nxt = e0;
      used.add(`${cur}>${nxt}`);
      for (let guard = 0; guard < 20000 && nxt !== start; guard++) {
        loop.push(nxt);
        const opts = (next.get(nxt) ?? []).filter((e) => !used.has(`${nxt}>${e}`));
        if (!opts.length) break;
        cur = nxt; nxt = opts[0]!;
        used.add(`${cur}>${nxt}`);
      }
      if (nxt === start && loop.length > best.length) best = loop;
    }
  }
  if (best.length < 8) return null;
  const ring: Ring = best.map((k) => [k % (N + 1) - grid.half, Math.floor(k / (N + 1)) - grid.half] as Vec2);
  const simple = simplifyRing(ring, 0.8).map(([x, z]) => [round2(x), round2(z)] as Vec2);
  return simple.length >= 3 ? simple : null;
}
