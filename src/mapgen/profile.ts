// Terrain profile (design update §6): a coarse "what kind of place is this" tag so missions and aliens can react –
// parks/open ground (long sightlines), villa areas (hedges, gardens), dense city cores (alleys), water (chokepoints).
import { polygonArea } from "./geom";
import { WATER, type Grid } from "./grid";
import type { Area, Building } from "./types";

export type ProfileKind = "dense" | "residential" | "open" | "water" | "mixed";

export interface TerrainProfile {
  kind: ProfileKind;
  /** Fractions of the level square. */
  buildingShare: number;
  greenShare: number;
  waterShare: number;
  /** Fraction of buildings that are small houses (residential, ≤ 10 m). */
  houseShare: number;
  avgHeightM: number;
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;

export function computeProfile(grid: Grid, buildings: Building[], areas: Area[]): TerrainProfile {
  const total = grid.size * grid.size;
  let built = 0, water = 0;
  for (let i = 0; i < total; i++) {
    if (grid.buildingId[i]! >= 0) built++;
    else if (grid.flags[i]! & WATER) water++;
  }
  let green = 0;
  for (const a of areas) if (a.kind === "park" || a.kind === "grass" || a.kind === "forest") green += polygonArea(a.polygon, a.holes);
  const houses = buildings.filter((b) => b.kind === "residential" && b.heightM <= 10).length;
  const avgHeightM = buildings.length ? buildings.reduce((s, b) => s + b.heightM, 0) / buildings.length : 0;
  const p = {
    buildingShare: r3(built / total), greenShare: r3(Math.min(1, green / total)), waterShare: r3(water / total),
    houseShare: r3(buildings.length ? houses / buildings.length : 0), avgHeightM: Math.round(avgHeightM * 10) / 10,
  };
  const kind: ProfileKind =
    p.waterShare >= 0.12 ? "water"
      : p.buildingShare >= 0.3 || (p.buildingShare >= 0.22 && p.avgHeightM >= 13) ? "dense"
        : p.greenShare >= 0.3 || p.buildingShare < 0.08 ? "open"
          : p.houseShare >= 0.5 ? "residential"
            : "mixed";
  return { kind, ...p };
}
