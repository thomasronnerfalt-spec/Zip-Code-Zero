import { areaKind, bridgeLayer, buildingHeight, buildingKind, buildingStyle, roadInfo, waterwayWidth } from "./classify";
import { regionOf } from "./region";
import { tileAt } from "./worldTiles";
import { bufferSegments, clipPolyline, clipRingToSquare, openRing, pointInRing, polygonArea, ringArea, simplifyLine, simplifyRing } from "./geom";
import { BRIDGE, Grid, ROAD, WATER } from "./grid";
import { indexOsm, isClosed, relationRings, type OsmIndex } from "./osm";
import { makeProjection } from "./project";
import { computeProfile } from "./profile";
import { scatterProps, scatterTrees } from "./props";
import { makePlots } from "./plots";
import { rngFor } from "./rng";
import { placeSpawns } from "./spawns";
import type { Area, AreaKind, Building, Level, OverpassResponse, Ring, Road, Tags, Vec2 } from "./types";

export interface GenerateOptions {
  lat: number;
  lon: number;
  sizeM?: number; // default 400, max 600
  seed?: number;
  name?: string;
  /** ISO timestamp for meta.generated (pass a fixed value for reproducible output). */
  generated?: string;
}

export interface GenerateStats {
  timingsMs: Record<string, number>;
  counts: Record<string, number>;
}

export interface GenerateResult { level: Level; grid: Grid; stats: GenerateStats }

export const DEFAULT_SIZE_M = 400;
export const MAX_SIZE_M = 600;
const SIMPLIFY_TOL = 0.5;
const MIN_BUILDING_M2 = 12;

const r2 = (v: number) => Math.round(v * 100) / 100 + 0;
const roundPt = (p: Vec2): Vec2 => [r2(p[0]), r2(p[1])];

/** Convert raw Overpass JSON into a playable Level. Pure & deterministic for a given input + seed. */
export function generateLevel(osm: OverpassResponse, opts: GenerateOptions): GenerateResult {
  const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
  const t0 = now();
  const timings: Record<string, number> = {};
  const mark = (k: string, since: number) => (timings[k] = Math.round((now() - since) * 10) / 10);

  const sizeM = Math.min(MAX_SIZE_M, Math.max(100, Math.round(opts.sizeM ?? DEFAULT_SIZE_M)));
  const half = sizeM / 2;
  const seed = opts.seed ?? 1;
  const proj = makeProjection(opts.lat, opts.lon);

  let t = now();
  const idx = indexOsm(osm);
  const coords = (ids: number[]): Ring | null => {
    const out: Ring = [];
    for (const id of ids) {
      const nd = idx.nodes.get(id);
      if (!nd) return null;
      out.push(proj.toLocal(nd.lat, nd.lon));
    }
    return out;
  };
  mark("parse", t);

  // ---- polygons (buildings + areas), from closed ways and multipolygon relations ----
  t = now();
  const buildings: Building[] = [];
  const areas: Area[] = [];
  const addPolygon = (id: string, tags: Tags, outerIds: number[], innerIds: number[][]) => {
    const isBuilding = !!tags.building && tags.building !== "no" && !tags["building:part"];
    const ak = isBuilding ? null : areaKind(tags);
    if (!isBuilding && !ak) return;
    const outerRaw = coords(outerIds);
    if (!outerRaw) return;
    const outer = clipAndSimplify(outerRaw, half);
    if (!outer) return;
    const holes: Ring[] = [];
    for (const ids of innerIds) {
      const h = coords(ids);
      if (!h || !h[0] || !pointInRing(h[0], outerRaw)) continue; // hole belongs to another outer ring
      const hc = clipAndSimplify(h, half);
      if (hc) holes.push(hc);
    }
    if (isBuilding) {
      if (polygonArea(outer, holes) < MIN_BUILDING_M2) return;
      const kind = buildingKind(tags);
      const style = buildingStyle(tags);
      buildings.push({ id, polygon: outer, ...(holes.length ? { holes } : {}), heightM: r2(buildingHeight(tags, kind)), kind, ...(style ? { style } : {}) });
    } else if (ak) {
      if (ringArea(outer) < 4) return;
      areas.push({ id, polygon: outer, ...(holes.length ? { holes } : {}), kind: ak });
    }
  };
  for (const w of idx.wayList) {
    if (w.tags && isClosed(w)) addPolygon(`w${w.id}`, w.tags, w.nodes, []);
  }
  for (const rel of idx.relations) {
    const tags = rel.tags;
    if (!tags || (tags.type !== "multipolygon" && tags.type !== "building")) continue;
    const mp = relationRings(idx, rel);
    // Each hole is attached to the outer ring that contains its first point (see addPolygon).
    mp.outers.forEach((o, k) => addPolygon(`r${rel.id}${mp.outers.length > 1 ? "_" + k : ""}`, tags, o, mp.inners));
  }
  mark("polygons", t);

  // ---- roads, rivers as lines, barriers, trees, bus stops ----
  t = now();
  const roads: Road[] = [];
  const treeRows: Vec2[][] = [];
  const barriers: Vec2[][] = [];
  for (const w of idx.wayList) {
    const tags = w.tags;
    if (!tags) continue;
    const info = roadInfo(tags);
    const ww = info ? null : waterwayWidth(tags);
    const isBarrier = tags.barrier === "fence" || tags.barrier === "wall" || tags.barrier === "hedge";
    const isTreeRow = tags.natural === "tree_row";
    if (!info && !ww && !isBarrier && !isTreeRow) continue;
    const line = coords(w.nodes);
    if (!line) continue;
    const parts = clipPolyline(line, half).map((p) => simplifyLine(p, SIMPLIFY_TOL).map(roundPt));
    parts.forEach((part, k) => {
      if (part.length < 2) return;
      const id = `w${w.id}${parts.length > 1 ? "_" + k : ""}`;
      const layer = info ? bridgeLayer(tags) : 0;
      if (info) roads.push({ id, line: part, widthM: info.widthM, kind: info.kind, ...(layer ? { bridge: { layer, deckM: 0 } } : {}) });
      else if (ww) bufferSegments(part, ww).forEach((q, j) => areas.push({ id: `${id}_${j}`, polygon: q.map(roundPt), kind: "water" }));
      else if (isBarrier) barriers.push(part);
      else if (isTreeRow) treeRows.push(part);
    });
  }
  const treeNodes: Vec2[] = [];
  const busStops: Vec2[] = [];
  for (const nd of idx.taggedNodes) {
    const p = proj.toLocal(nd.lat, nd.lon);
    if (Math.abs(p[0]) >= half || Math.abs(p[1]) >= half) continue;
    if (nd.tags!.natural === "tree") treeNodes.push(p);
    else if (nd.tags!.highway === "bus_stop" || nd.tags!.public_transport === "platform") busStops.push(p);
  }
  mark("lines", t);

  // Draw order: big soft areas first, water last.
  const AREA_ORDER: Record<AreaKind, number> = { grass: 0, park: 1, forest: 2, garden: 2.5, plaza: 3, driveway: 3.5, parking: 4, water: 5 };
  areas.sort((a, b) => AREA_ORDER[a.kind] - AREA_ORDER[b.kind]);

  // ---- grid + scatter ----
  t = now();
  const grid = new Grid(sizeM);
  buildings.forEach((b, i) => grid.addBuilding(i, b.polygon, b.holes));
  for (const a of areas) if (a.kind === "water") grid.addWater(a.polygon, a.holes);
  for (const r of roads) if (!r.bridge) grid.addRoad(r.line, r.widthM);
  // Bridges: deck height from what they cross (traffic → full clearance, water → low), then the decks.
  for (const r of roads.filter((x) => x.bridge).sort((a, b) => a.bridge!.layer - b.bridge!.layer)) {
    const under = sampleUnder(grid, r.line, Math.max(4, r.widthM));
    r.bridge!.deckM = under.traffic ? BRIDGE_CLEARANCE_M * r.bridge!.layer : under.water ? BRIDGE_WATER_M : BRIDGE_LOW_M;
    grid.addBridge(r.line, r.widthM, r.bridge!.deckM);
  }
  mark("grid", t);

  t = now();
  const rng = rngFor("level", opts.lat.toFixed(5), opts.lon.toFixed(5), sizeM, seed);
  const trees = scatterTrees(grid, rng, treeNodes, treeRows, areas);
  const props = scatterProps(grid, rng, roads, areas, busStops, barriers);
  // villa plots (own RNG stream, so the rest of the scatter is unchanged)
  const plotGen = makePlots(grid, buildings, rngFor("plots", opts.lat.toFixed(5), opts.lon.toFixed(5), sizeM, seed), regionOf(opts.lat, opts.lon));
  props.push(...plotGen.props);
  trees.push(...plotGen.trees);
  areas.push(...plotGen.areas);
  areas.sort((a, b) => AREA_ORDER[a.kind] - AREA_ORDER[b.kind]);
  grid.addBorder();
  mark("scatter", t);

  t = now();
  const spawns = placeSpawns(grid, rng);
  mark("spawns", t);

  const level: Level = {
    version: 1,
    meta: {
      name: opts.name ?? `${opts.lat.toFixed(4)}, ${opts.lon.toFixed(4)}`,
      lat: opts.lat, lon: opts.lon, sizeM, seed, source: "OpenStreetMap", region: regionOf(opts.lat, opts.lon),
      generated: opts.generated ?? new Date().toISOString(),
      tileId: tileAt(opts.lat, opts.lon).id,
    },
    buildings, roads, areas, trees, props, spawns, plots: plotGen.plots,
    profile: computeProfile(grid, buildings, areas),
  };
  timings.total = Math.round((now() - t0) * 10) / 10;
  const counts = {
    elements: osm.elements?.length ?? 0, buildings: buildings.length, roads: roads.length, areas: areas.length,
    trees: trees.length, props: props.length, aliens: spawns.aliens.length,
    bridges: roads.filter((r) => r.bridge).length, styledBuildings: buildings.filter((b) => b.style).length,
  };
  return { level, grid, stats: { timingsMs: timings, counts } };
}

/** Deck heights (m): over roads/rail (× layer), over water, over nothing we know of. */
export const BRIDGE_CLEARANCE_M = 5;
export const BRIDGE_WATER_M = 1.8;
export const BRIDGE_LOW_M = 1.2;

/** What runs under a bridge's centre line (sampled every meter; the ends, where the approach roads join, skipped). */
function sampleUnder(grid: Grid, line: Vec2[], margin: number) {
  let traffic = false, water = false;
  const segs = line.slice(1).map((b, k) => Math.hypot(b[0] - line[k]![0], b[1] - line[k]![1]));
  const len = segs.reduce((x, y) => x + y, 0);
  let s0 = 0;
  for (let k = 0; k < line.length - 1; s0 += segs[k]!, k++) {
    const a = line[k]!, b = line[k + 1]!, n = Math.max(1, Math.ceil(segs[k]!));
    for (let j = 0; j <= n; j++) {
      const s = s0 + (segs[k]! * j) / n;
      if (s < margin || s > len - margin) continue;
      const f = grid.flagsAt(a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n);
      if ((f & ROAD) && !(f & BRIDGE)) traffic = true;
      if (f & WATER) water = true;
    }
  }
  return { traffic, water };
}

function clipAndSimplify(ring: Ring, half: number): Ring | null {
  let r = openRing(ring);
  if (r.length < 3) return null;
  r = clipRingToSquare(r, half);
  if (r.length < 3) return null;
  r = simplifyRing(r, SIMPLIFY_TOL).map(roundPt);
  r = openRing(r);
  return r.length >= 3 ? r : null;
}

export type { OsmIndex };
