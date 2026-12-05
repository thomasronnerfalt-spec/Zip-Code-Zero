// Pure data types – no Three.js / DOM. Coordinates: local meters, origin = level centre,
// x = east, z = south.

export type Vec2 = [number, number];
export type Ring = Vec2[]; // open ring (first point NOT repeated at the end)

export type BuildingKind = "residential" | "commercial" | "industrial" | "school" | "church" | "other";
export type AreaKind = "park" | "grass" | "forest" | "water" | "parking" | "plaza" | "garden" | "driveway";
export type PropKind = "car" | "dumpster" | "busstop" | "fence" | "crates" | "hedge" | "wall";
export type RoadKind =
  | "motorway" | "primary" | "secondary" | "tertiary" | "residential" | "service"
  | "pedestrian" | "footway" | "path" | "cycleway" | "steps" | "track" | "rail" | "other";

export interface Building {
  id: string;
  polygon: Ring;
  holes?: Ring[];
  heightM: number;
  kind: BuildingKind;
  /** Style-related OSM tags, stored as-is for regional style packs later (only the ones present). */
  style?: BuildingStyle;
}

export interface BuildingStyle {
  roofShape?: string;
  roofColour?: string;
  roofMaterial?: string;
  colour?: string;
  material?: string;
  levels?: number;
  roofLevels?: number;
  /** Original building=* value (house, apartments, church…). */
  type?: string;
}

export interface Road {
  id: string;
  line: Vec2[];
  widthM: number;
  kind: RoadKind;
  /** Set for bridges: OSM layer (≥1) and the deck height in meters (5 m over roads/rail, lower over water). */
  bridge?: { layer: number; deckM: number };
}

export interface Area {
  id: string;
  polygon: Ring;
  holes?: Ring[];
  kind: AreaKind;
}

export interface Prop {
  kind: PropKind;
  pos: Vec2;
  /** Radians about +Y (Three.js convention): local +X points to (cos r, -sin r) in (x, z). */
  rotY: number;
}

export interface Spawns {
  player: Vec2;
  aliens: Vec2[];
  objective: Vec2;
  extraction: Vec2;
}

export interface LevelMeta {
  name: string;
  lat: number;
  lon: number;
  sizeM: number;
  seed: number;
  source: "OpenStreetMap";
  generated: string;
  /** Stable id of the ~400 m world tile the centre lies in (see mapgen/worldTiles.ts). */
  tileId?: string;
  /** Coarse region from lat/lon (mapgen/region.ts) – picks the regional style pack. */
  region?: import("./region").Region;
}

export interface Level {
  version: 1;
  meta: LevelMeta;
  buildings: Building[];
  roads: Road[];
  areas: Area[];
  trees: Vec2[];
  props: Prop[];
  spawns: Spawns;
  /** Ground height (optional – flat when missing). Drawn only: gameplay stays on the 2D grid. */
  terrain?: Terrain;
  /** What kind of place this is (M10, design update §6) – missions and alien placement react to it. */
  profile?: TerrainProfile;
  /** Villa plots derived around small houses (mapgen/plots.ts): lawn outline + which way the street is. */
  plots?: { building: number; polygon: Ring; front: Vec2 | null; edge: "hedge" | "fence" | "wall" | "open" }[];
  /** Real roof shapes/heights from the realism pipeline (mapgen/enrich.ts). Render only. */
  enrichment?: import("./enrich").Enrichment;
}

import type { Terrain } from "./elevation";
import type { TerrainProfile } from "./profile";

// ---- Raw Overpass JSON ------------------------------------------------------

export type Tags = Record<string, string>;
export interface OsmNode { type: "node"; id: number; lat: number; lon: number; tags?: Tags }
export interface OsmWay { type: "way"; id: number; nodes: number[]; tags?: Tags }
export interface OsmMember { type: "node" | "way" | "relation"; ref: number; role: string }
export interface OsmRelation { type: "relation"; id: number; members: OsmMember[]; tags?: Tags }
export type OsmElement = OsmNode | OsmWay | OsmRelation;
export interface OverpassResponse { elements: OsmElement[]; [k: string]: unknown }
