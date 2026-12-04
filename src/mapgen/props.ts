import { distToSegment, dist, pointInPolygon, polylineLength } from "./geom";
import { BLOCK_MOVE, BRIDGE, ROAD, WATER, type Grid } from "./grid";
import { isCarRoad } from "./classify";
import type { Rng } from "./rng";
import type { Area, Prop, Road, Vec2 } from "./types";

const angleOf = (a: Vec2, b: Vec2) => Math.atan2(-(b[1] - a[1]), b[0] - a[0]);

/** Point + direction at distance `d` along a polyline. */
function along(line: Vec2[], d: number): { p: Vec2; a: Vec2; b: Vec2 } | null {
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i]!, b = line[i + 1]!;
    const len = dist(a, b);
    if (d <= len && len > 0) {
      const t = d / len;
      return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], a, b };
    }
    d -= len;
  }
  return null;
}

const PARK_PROB: Partial<Record<string, number>> = { residential: 0.55, service: 0.3, tertiary: 0.45, secondary: 0.35, primary: 0.25 };

/** True if p is within `margin` of the centre line of any road other than `self` (keeps cars out of junctions). */
function nearOtherRoad(p: Vec2, roads: Road[], self: Road, margin: number): boolean {
  for (const r of roads) {
    if (r === self || !isCarRoad(r.kind)) continue;
    for (let i = 0; i < r.line.length - 1; i++) {
      if (distToSegment(p, r.line[i]!, r.line[i + 1]!) < r.widthM / 2 + margin) return true;
    }
  }
  return false;
}

/** Scatter cover props deterministically. Each placed prop is rasterised into the grid immediately. */
export function scatterProps(
  grid: Grid, rng: Rng, roads: Road[], areas: Area[],
  busStops: Vec2[], barriers: Vec2[][],
): Prop[] {
  const props: Prop[] = [];
  const tryPlace = (raw: Prop, avoid = BLOCK_MOVE | WATER | BRIDGE): boolean => {
    const p = normProp(raw);
    if (!grid.propFits(p, avoid)) return false;
    props.push(p);
    grid.addProp(p);
    return true;
  };

  // Parked cars, dumpsters and crates along roads.
  for (const road of roads) {
    if (!isCarRoad(road.kind) || road.kind === "motorway") continue;
    const len = polylineLength(road.line);
    const prob = PARK_PROB[road.kind] ?? 0.3;
    for (let d = 4 + rng() * 10; d < len - 4; d += 7 + rng() * 16) {
      const at = along(road.line, d);
      if (!at) break;
      const roll = rng();
      const side = rng() < 0.5 ? -1 : 1;
      const rot = angleOf(at.a, at.b);
      const nx = Math.sin(rot) * side, nz = Math.cos(rot) * side; // local Z axis (road normal)
      if (roll < prob) {
        const off = road.widthM / 2 - 1.1;
        const pos: Vec2 = [at.p[0] + nx * off, at.p[1] + nz * off];
        if (nearOtherRoad(pos, roads, road, 3)) continue;
        tryPlace({ kind: "car", pos, rotY: rot + (rng() < 0.5 ? 0 : Math.PI) });
      } else if (roll < prob + 0.05 && (road.kind === "service" || road.kind === "residential")) {
        const off = road.widthM / 2 + 1.4;
        const pos: Vec2 = [at.p[0] + nx * off, at.p[1] + nz * off];
        if (nearOtherRoad(pos, roads, road, 2)) continue;
        tryPlace({ kind: rng() < 0.6 ? "dumpster" : "crates", pos, rotY: rot });
      }
    }
  }

  // Rows of cars in parking lots, aligned with the lot's longest edge.
  for (const area of areas) {
    if (area.kind !== "parking") continue;
    const poly = area.polygon;
    let best = 0, rot = 0;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!, b = poly[(i + 1) % poly.length]!;
      const l = dist(a, b);
      if (l > best) { best = l; rot = angleOf(a, b); }
    }
    const ux = Math.cos(rot), uz = -Math.sin(rot), vx = Math.sin(rot), vz = Math.cos(rot);
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const p of poly) {
      const u = p[0] * ux + p[1] * uz, v = p[0] * vx + p[1] * vz;
      minU = Math.min(minU, u); maxU = Math.max(maxU, u); minV = Math.min(minV, v); maxV = Math.max(maxV, v);
    }
    let count = 0;
    // Cars stand perpendicular to the rows: step 2.7 m along U, rows every 7 m along V (aisles between).
    for (let v = minV + 3; v < maxV - 2 && count < 80; v += 7) {
      for (let u = minU + 2; u < maxU - 1.5 && count < 80; u += 2.7) {
        if (rng() > 0.55) continue;
        const pos: Vec2 = [u * ux + v * vx, u * uz + v * vz];
        if (!pointInPolygon(pos, poly, area.holes)) continue;
        if (tryPlace({ kind: "car", pos, rotY: rot + Math.PI / 2 + (rng() < 0.5 ? 0 : Math.PI) }, BLOCK_MOVE | WATER | ROAD | BRIDGE)) count++;
      }
    }
  }

  // Bus stops from OSM nodes, oriented along the nearest road.
  for (const s of busStops) {
    let bestD = Infinity, rot = 0, bestRoad: Road | null = null;
    for (const r of roads) {
      if (!isCarRoad(r.kind)) continue;
      for (let i = 0; i < r.line.length - 1; i++) {
        const d = distToSegment(s, r.line[i]!, r.line[i + 1]!);
        if (d < bestD) { bestD = d; rot = angleOf(r.line[i]!, r.line[i + 1]!); bestRoad = r; }
      }
    }
    if (!bestRoad || bestD > 25) continue;
    tryPlace({ kind: "busstop", pos: s, rotY: rot });
  }

  // Fences/walls/hedges from OSM barrier lines, in 2.5 m segments.
  let fences = 0;
  for (const line of barriers) {
    for (let i = 0; i < line.length - 1 && fences < 600; i++) {
      const a = line[i]!, b = line[i + 1]!;
      const len = dist(a, b);
      const n = Math.max(1, Math.round(len / 2.5));
      const rot = angleOf(a, b);
      for (let k = 0; k < n && fences < 600; k++) {
        const t = (k + 0.5) / n;
        const pos: Vec2 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        // Fences may sit right next to buildings, but never on roads (keeps streets open).
        const p = normProp({ kind: "fence", pos, rotY: rot });
        let onRoad = false, inBuilding = false;
        grid.forEachCellInRect(p.pos, p.rotY, 2.5, 0.25, (c) => {
          if (grid.flags[c]! & ROAD) onRoad = true;
          if (grid.buildingId[c] !== -1 || grid.flags[c]! & WATER) inBuilding = true;
        });
        if (onRoad || inBuilding) continue;
        props.push(p);
        grid.addProp(p);
        fences++;
      }
    }
  }
  return props;
}

/** Trees: OSM tree nodes + tree rows + scattered in forests/parks. Rasterised into the grid as they go. */
export function scatterTrees(grid: Grid, rng: Rng, treeNodes: Vec2[], treeRows: Vec2[][], areas: Area[]): Vec2[] {
  const trees: Vec2[] = [];
  const MAX = 4000;
  const add = (p: Vec2) => {
    if (trees.length >= MAX) return;
    const f = grid.flagsAt(p[0], p[1]);
    if (f & (BLOCK_MOVE | ROAD)) return;
    const t: Vec2 = [round2(p[0]), round2(p[1])];
    trees.push(t);
    grid.addTree(t);
  };
  for (const t of treeNodes) add(t);
  for (const row of treeRows) {
    const len = polylineLength(row);
    for (let d = 0; d <= len; d += 8) { const at = along(row, Math.min(d, len - 0.01)); if (at) add(at.p); }
  }
  for (const a of areas) {
    const spacing = a.kind === "forest" ? 6 : a.kind === "park" ? 13 : a.kind === "grass" ? 18 : 0;
    if (!spacing) continue;
    const prob = a.kind === "forest" ? 0.85 : a.kind === "park" ? 0.35 : 0.12;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of a.polygon) { minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minZ = Math.min(minZ, p[1]); maxZ = Math.max(maxZ, p[1]); }
    for (let z = minZ + spacing / 2; z < maxZ; z += spacing) {
      for (let x = minX + spacing / 2; x < maxX; x += spacing) {
        const p: Vec2 = [x + (rng() - 0.5) * spacing * 0.8, z + (rng() - 0.5) * spacing * 0.8];
        if (rng() > prob) continue;
        if (!pointInPolygon(p, a.polygon, a.holes)) continue;
        add(p);
      }
    }
  }
  return trees;
}

const round2 = (v: number) => Math.round(v * 100) / 100 + 0;
/** Round stored values so the level JSON is compact and the grid rebuilt from it is identical. */
const normProp = (p: Prop): Prop => ({ kind: p.kind, pos: [round2(p.pos[0]), round2(p.pos[1])], rotY: Math.round(p.rotY * 1000) / 1000 + 0 });

/**
 * Hedges along residential plots (design update §6: villa areas get hedges/gardens as stealth routes). Planted in
 * 2.5 m segments just outside the sidewalk of residential/service streets, but only where a small house stands
 * behind them – with a gap every 12.5 m (gates, driveways) so gardens stay reachable. Deterministic, no RNG.
 */
export function plantHedges(grid: Grid, roads: Road[], buildings: { kind: string; heightM: number }[], max = 900): Prop[] {
  const out: Prop[] = [];
  const isHouse = (bi: number) => { const b = buildings[bi]; return !!b && b.kind === "residential" && b.heightM <= 10; };
  for (const road of roads) {
    if (road.bridge || !(road.kind === "residential" || road.kind === "service" || road.kind === "tertiary")) continue;
    const len = polylineLength(road.line);
    for (let d = 1.25, k = 0; d < len - 1.25 && out.length < max; d += 2.5, k++) {
      const at = along(road.line, d);
      if (!at) break;
      const sl = dist(at.a, at.b) || 1;
      const nx = -(at.b[1] - at.a[1]) / sl, nz = (at.b[0] - at.a[0]) / sl;
      const rot = angleOf(at.a, at.b);
      for (const side of [-1, 1]) {
        if ((k + (side > 0 ? 2 : 0)) % 5 === 0) continue; // gate
        const off = road.widthM / 2 + 1.6;
        // a small house within 14 m behind the hedge line?
        let house = false;
        for (let s = off + 1; s <= off + 14; s += 1) {
          const ix = grid.cellX(at.p[0] + nx * side * s), iz = grid.cellZ(at.p[1] + nz * side * s);
          if (!grid.inBounds(ix, iz)) break;
          const bi = grid.buildingId[grid.idx(ix, iz)]!;
          if (bi >= 0) { house = isHouse(bi); break; }
        }
        if (!house) continue;
        const p = normProp({ kind: "hedge", pos: [at.p[0] + nx * side * off, at.p[1] + nz * side * off], rotY: rot });
        let bad = false;
        grid.forEachCellInRect(p.pos, p.rotY, 2.5, 0.8, (c) => {
          if (grid.flags[c]! & (ROAD | WATER | BRIDGE) || grid.buildingId[c] !== -1) bad = true;
        });
        if (bad || grid.flagsAt(p.pos[0], p.pos[1]) & BLOCK_MOVE) continue;
        out.push(p);
        grid.addProp(p);
      }
    }
  }
  return out;
}
