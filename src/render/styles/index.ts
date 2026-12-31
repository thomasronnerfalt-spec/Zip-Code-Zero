// Regional style packs (docs/regional-style-packs.md): data files that re-skin the generated buildings and add a
// few street details. A pack is picked per building from the region (coarse lookup from lat/lon) + building
// context; explicit OSM colour tags still win. Places outside every pack keep the default palette (palette.ts).
import type { Building } from "../../mapgen/types";
import type { Region } from "../../mapgen/region";
import stoneCity from "./nordic-stone-city.json";
import villa from "./nordic-villa.json";
import usSuburb from "./us-suburb.json";
import ukTerrace from "./uk-terrace.json";
import mediterranean from "./mediterranean.json";
import usDowntown from "./us-downtown.json";
import ukCity from "./uk-city.json";
import medCity from "./med-city.json";
import euroCity from "./euro-city.json";
import danishCity from "./danish-city.json";
import danishVilla from "./danish-villa.json";
import dutchCity from "./dutch-city.json";
import dutchVilla from "./dutch-villa.json";
import germanCity from "./german-city.json";
import germanVilla from "./german-villa.json";

export interface StylePack {
  id: string;
  name: string;
  regions: Region[];
  context: "city" | "villa";
  facades: string[];
  trim: string;
  facadeStyle: import("../villaEra").FacadeKind;
  roofsFlat: string[];
  roofsPitched: string[];
  roofsLandmark: string[];
  roofShape: "flat" | "gabled";
  dormers: boolean;
  street: string[];
  /** Villa eras (house types by age) – see render/villaEra.ts. */
  eras?: Record<string, import("../villaEra").EraLook>;
  eraMix?: import("../villaEra").EraMix;
  /** City packs: a separate look for high-rises (US downtown glass towers). */
  /** City packs: narrow city buildings get a steep street-facing gable (Dutch canal houses). */
  cityGables?: boolean;
  tall?: { minHeightM: number; facades: string[]; facadeStyle: import("../villaEra").FacadeKind; roofs: string[] };
  /** City packs: buildings with a measured build year (realism enrichment) from this year on get a post-war look
   *  instead of the historic one (no canal gables, no dormers). */
  /** City packs (AA pass): sloped sheet-metal band roofs on blocks (Stockholm stone city), see render/cityRoof.ts. */
  cityRoof?: { depthM: number; rise: number; minHeightM: number; roofs: string[] };
  /** City packs: plinth (socle) colour for the strip along the street. */
  plinth?: string;
  /** City packs: free-standing slabs (no party walls, no courtyard) get a post-war look even without a build year. */
  slab?: { facades: string[]; facadeStyle: import("../villaEra").FacadeKind; roofs: string[] };
  modern?: { fromYear: number; facades: string[]; facadeStyle: import("../villaEra").FacadeKind; roofs: string[] };
}

export const STYLE_PACKS: StylePack[] = [stoneCity, villa, usSuburb, ukTerrace, mediterranean, usDowntown, ukCity, medCity, euroCity, danishCity, danishVilla, dutchCity, dutchVilla, germanCity, germanVilla] as unknown as StylePack[];

const HOUSE_TYPES = new Set(["house", "detached", "semidetached_house", "bungalow", "cabin", "farm", "farmhouse", "garage", "garages", "shed", "hut", "villa", "residential_house"]);
const CITY_TYPES = new Set(["apartments", "commercial", "retail", "office", "civic", "public", "hotel", "church", "cathedral", "chapel", "school", "university", "terrace", "dormitory", "government", "train_station"]);

/** The pack for one building, or null (default look). Explicit building=* types decide before size/kind. */
export function pickPack(region: Region | undefined, b: Building, areaM2: number): StylePack | null {
  if (!region) return null;
  const packs = STYLE_PACKS.filter((p) => p.regions.includes(region));
  if (!packs.length) return null;
  const by = (c: StylePack["context"]) => packs.find((p) => p.context === c) ?? null;
  const t = b.style?.type;
  if (t && HOUSE_TYPES.has(t)) return by("villa");
  if (t && CITY_TYPES.has(t)) return by("city");
  if (b.kind === "industrial") return null;
  const levels = b.style?.levels;
  const low = levels !== undefined ? levels <= 2 : b.heightM <= 10;
  if ((b.kind === "residential" || b.kind === "other") && low && areaM2 < 450) return by("villa");
  return by("city");
}

/** Landmarks get the copper-green roof: churches, tagged copper roofs, and very tall city buildings. */
export function isLandmark(b: Building): boolean {
  const m = b.style?.roofMaterial;
  return b.kind === "church" || m === "copper" || b.heightM >= 32;
}
