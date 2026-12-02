import { areaKind, buildingHeight, buildingKind, roadInfo, waterwayWidth } from "./classify";
import { bufferSegments, clipPolyline, clipRingToSquare, openRing, pointInRing, polygonArea, ringArea, simplifyLine, simplifyRing } from "./geom";
import { Grid } from "./grid";
import { indexOsm, isClosed, relationRings, type OsmIndex } from "./osm";
import { makeProjection } from "./project";
import { scatterProps, scatterTrees } from "./props";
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
      buildings.push({ id, polygon: outer, ...(holes.length ? { holes } : {}), heightM: r2(buildingHeight(tags, kind)), kind });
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
      if (info) roads.push({ id, line: part, widthM: info.widthM, kind: info.kind });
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
  const AREA_ORDER: Record<AreaKind, number> = { grass: 0, park: 1, forest: 2, plaza: 3, parking: 4, water: 5 };
  areas.sort((a, b) => AREA_ORDER[a.kind] - AREA_ORDER[b.kind]);

  // ---- grid + scatter ----
  t = now();
  const grid = new Grid(sizeM);
  buildings.forEach((b, i) => grid.addBuilding(i, b.polygon, b.holes));
  for (const a of areas) if (a.kind === "water") grid.addWater(a.polygon, a.holes);
  for (const r of roads) grid.addRoad(r.line, r.widthM);
  mark("grid", t);

  t = now();
  const rng = rngFor("level", opts.lat.toFixed(5), opts.lon.toFixed(5), sizeM, seed);
  const trees = scatterTrees(grid, rng, treeNodes, treeRows, areas);
  const props = scatterProps(grid, rng, roads, areas, busStops, barriers);
  grid.addBorder();
  mark("scatter", t);

  t = now();
  const spawns = placeSpawns(grid, rng);
  mark("spawns", t);

  const level: Level = {
    version: 1,
    meta: {
      name: opts.name ?? `${opts.lat.toFixed(4)}, ${opts.lon.toFixed(4)}`,
      lat: opts.lat, lon: opts.lon, sizeM, seed, source: "OpenStreetMap",
      generated: opts.generated ?? new Date().toISOString(),
    },
    buildings, roads, areas, trees, props, spawns,
  };
  timings.total = Math.round((now() - t0) * 10) / 10;
  const counts = {
    elements: osm.elements?.length ?? 0, buildings: buildings.length, roads: roads.length, areas: areas.length,
    trees: trees.length, props: props.length, aliens: spawns.aliens.length,
  };
  return { level, grid, stats: { timingsMs: timings, counts } };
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
