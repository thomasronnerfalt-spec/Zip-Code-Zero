import type { AreaKind, BuildingKind, BuildingStyle, RoadKind, Tags } from "./types";

/** Parse OSM length values like "12", "12 m", "12.5m", "40'", "12;15" → meters. */
export function parseLength(v: string | undefined): number | undefined {
  if (!v) return undefined;
  const first = v.split(";")[0]!.trim();
  const feet = /^(\d+(?:\.\d+)?)\s*(?:'|ft)\s*(?:(\d+(?:\.\d+)?)\s*(?:"|in))?$/.exec(first);
  if (feet) return Number(feet[1]) * 0.3048 + (feet[2] ? Number(feet[2]) * 0.0254 : 0);
  const m = /^(-?\d+(?:[.,]\d+)?)\s*(m|meters?)?$/.exec(first);
  if (!m) return undefined;
  const n = Number(m[1]!.replace(",", "."));
  return Number.isFinite(n) ? n : undefined;
}

const RESIDENTIAL = new Set(["house", "detached", "semidetached_house", "terrace", "bungalow", "apartments", "residential", "dormitory", "farm", "cabin", "houseboat", "static_caravan"]);
const APARTMENT = new Set(["apartments", "residential", "dormitory"]);
const COMMERCIAL = new Set(["commercial", "retail", "office", "supermarket", "hotel", "kiosk", "shop", "mall", "civic", "public", "government", "hospital", "train_station", "transportation"]);
const INDUSTRIAL = new Set(["industrial", "warehouse", "factory", "manufacture", "hangar", "storage_tank", "service"]);
const SCHOOL = new Set(["school", "university", "college", "kindergarten"]);
const CHURCH = new Set(["church", "chapel", "cathedral", "mosque", "synagogue", "temple", "religious", "shrine", "monastery"]);
const SMALL = new Set(["garage", "garages", "shed", "carport", "hut", "roof", "kiosk", "toilets", "greenhouse"]);

export function buildingKind(tags: Tags): BuildingKind {
  const b = tags.building ?? "yes";
  if (RESIDENTIAL.has(b)) return "residential";
  if (COMMERCIAL.has(b)) return "commercial";
  if (INDUSTRIAL.has(b)) return "industrial";
  if (SCHOOL.has(b)) return "school";
  if (CHURCH.has(b)) return "church";
  const a = tags.amenity;
  if (a === "school" || a === "university" || a === "college" || a === "kindergarten") return "school";
  if (a === "place_of_worship") return "church";
  if (tags.shop || tags.office || a === "restaurant" || a === "cafe" || a === "bank") return "commercial";
  return "other";
}

/** The style-related tags we keep (section 8 of the spec: regional style packs later). */
export function buildingStyle(tags: Tags): BuildingStyle | undefined {
  const s: BuildingStyle = {};
  const str = (k: string) => { const v = tags[k]?.trim(); return v ? v.slice(0, 40) : undefined; };
  const num = (k: string) => { const v = parseLength(tags[k]); return v !== undefined && v >= 0 && v < 200 ? v : undefined; };
  const set = <K extends keyof BuildingStyle>(k: K, v: BuildingStyle[K] | undefined) => { if (v !== undefined) s[k] = v; };
  set("roofShape", str("roof:shape"));
  set("roofColour", str("roof:colour"));
  set("roofMaterial", str("roof:material"));
  set("colour", str("building:colour"));
  set("material", str("building:material"));
  set("levels", num("building:levels"));
  set("roofLevels", num("roof:levels"));
  if (tags.building && tags.building !== "yes") set("type", str("building"));
  return Object.keys(s).length ? s : undefined;
}

export const HEIGHT_PER_LEVEL = 3.2;

/** height tag → building:levels × 3.2 m → defaults by kind. */
export function buildingHeight(tags: Tags, kind: BuildingKind): number {
  const h = parseLength(tags.height);
  if (h !== undefined && h > 0) return clampH(h);
  const lv = parseLength(tags["building:levels"]);
  if (lv !== undefined && lv > 0) return clampH(lv * HEIGHT_PER_LEVEL + (tags["roof:levels"] ? 1.5 : 0));
  const b = tags.building ?? "yes";
  if (SMALL.has(b)) return 3;
  switch (kind) {
    case "residential": return APARTMENT.has(b) ? 15 : 7;
    case "commercial": return 10;
    case "industrial": return 8;
    case "school": return 10;
    case "church": return 14;
    default: return 8;
  }
}

const clampH = (h: number) => Math.min(250, Math.max(2.5, h));

const ROAD_TYPES: Record<string, { kind: RoadKind; width: number }> = {
  motorway: { kind: "motorway", width: 14 }, motorway_link: { kind: "motorway", width: 7 },
  trunk: { kind: "primary", width: 12 }, trunk_link: { kind: "primary", width: 7 },
  primary: { kind: "primary", width: 11 }, primary_link: { kind: "primary", width: 7 },
  secondary: { kind: "secondary", width: 10 }, secondary_link: { kind: "secondary", width: 7 },
  tertiary: { kind: "tertiary", width: 8 }, tertiary_link: { kind: "tertiary", width: 6 },
  residential: { kind: "residential", width: 7 }, unclassified: { kind: "residential", width: 6 },
  living_street: { kind: "residential", width: 5 }, road: { kind: "residential", width: 6 },
  service: { kind: "service", width: 4 }, busway: { kind: "service", width: 4 },
  pedestrian: { kind: "pedestrian", width: 5 },
  footway: { kind: "footway", width: 2 }, path: { kind: "path", width: 1.5 }, bridleway: { kind: "path", width: 2 },
  cycleway: { kind: "cycleway", width: 2 }, steps: { kind: "steps", width: 2 }, track: { kind: "track", width: 3 },
  corridor: { kind: "footway", width: 2 },
};

/** OSM bridge=* → layer (≥1), or 0 for no bridge. */
export function bridgeLayer(tags: Tags): number {
  const b = tags.bridge;
  if (!b || b === "no") return 0;
  const l = parseInt(tags.layer ?? "1", 10);
  return Number.isFinite(l) && l > 1 ? Math.min(l, 4) : 1;
}

export function roadInfo(tags: Tags): { kind: RoadKind; widthM: number } | null {
  if (tags.tunnel && tags.tunnel !== "no") return null;
  if (tags.indoor === "yes" || tags.level?.startsWith("-")) return null;
  if (tags.highway) {
    if (tags.area === "yes") return null; // pedestrian areas become plazas
    const t = ROAD_TYPES[tags.highway];
    if (!t) return null;
    const w = parseLength(tags.width);
    const widthM = w !== undefined && w > 0.5 && w < 40 ? w : t.width;
    return { kind: t.kind, widthM };
  }
  if (tags.railway === "rail" || tags.railway === "light_rail" || tags.railway === "tram") {
    return { kind: "rail", widthM: tags.railway === "rail" ? 3.5 : 3 };
  }
  return null;
}

export const isCarRoad = (k: RoadKind) =>
  k === "motorway" || k === "primary" || k === "secondary" || k === "tertiary" || k === "residential" || k === "service";

export function areaKind(tags: Tags): AreaKind | null {
  const { leisure, landuse, natural, amenity, place, highway, water, waterway } = tags;
  if (natural === "water" || water || waterway === "riverbank" || waterway === "dock" || landuse === "reservoir" || landuse === "basin" || leisure === "swimming_pool") return "water";
  if (landuse === "forest" || natural === "wood" || natural === "scrub") return "forest";
  if (leisure === "park" || leisure === "garden" || leisure === "playground" || leisure === "dog_park" || landuse === "cemetery") return "park";
  if (landuse === "grass" || landuse === "meadow" || landuse === "recreation_ground" || landuse === "village_green" || natural === "grassland" || natural === "heath" || leisure === "pitch" || leisure === "golf_course" || landuse === "allotments") return "grass";
  if (amenity === "parking" && tags.parking !== "underground" && tags.parking !== "multi-storey") return "parking";
  if (place === "square" || (highway === "pedestrian" && tags.area === "yes") || amenity === "marketplace") return "plaza";
  return null;
}

/** Waterways given only as centre lines, with a default width. */
export function waterwayWidth(tags: Tags): number | null {
  if (tags.tunnel && tags.tunnel !== "no") return null;
  const w = parseLength(tags.width);
  switch (tags.waterway) {
    case "river": return w ?? 14;
    case "canal": return w ?? 10;
    case "stream": return w ?? 2;
    default: return null;
  }
}
