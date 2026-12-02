// Pure data types – no Three.js / DOM. Coordinates: local meters, origin = level centre,
// x = east, z = south.

export type Vec2 = [number, number];
export type Ring = Vec2[]; // open ring (first point NOT repeated at the end)

export type BuildingKind = "residential" | "commercial" | "industrial" | "school" | "church" | "other";
export type AreaKind = "park" | "grass" | "forest" | "water" | "parking" | "plaza";
export type PropKind = "car" | "dumpster" | "busstop" | "fence" | "crates";
export type RoadKind =
  | "motorway" | "primary" | "secondary" | "tertiary" | "residential" | "service"
  | "pedestrian" | "footway" | "path" | "cycleway" | "steps" | "track" | "rail" | "other";

export interface Building {
  id: string;
  polygon: Ring;
  holes?: Ring[];
  heightM: number;
  kind: BuildingKind;
}

export interface Road {
  id: string;
  line: Vec2[];
  widthM: number;
  kind: RoadKind;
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
}

// ---- Raw Overpass JSON ------------------------------------------------------

export type Tags = Record<string, string>;
export interface OsmNode { type: "node"; id: number; lat: number; lon: number; tags?: Tags }
export interface OsmWay { type: "way"; id: number; nodes: number[]; tags?: Tags }
export interface OsmMember { type: "node" | "way" | "relation"; ref: number; role: string }
export interface OsmRelation { type: "relation"; id: number; members: OsmMember[]; tags?: Tags }
export type OsmElement = OsmNode | OsmWay | OsmRelation;
export interface OverpassResponse { elements: OsmElement[]; [k: string]: unknown }
