// Villa "eras" (house types by age) for the villa packs – here the nordic example: real villa streets mix house types of different ages – cottages, 1.5-storey
// egnahem with steep gables, two-storey turn-of-the-century villas with gambrel roofs, white functionalist cubes and
// 60s–70s chain houses. OSM rarely says which, so we infer it from the footprint: rows of near-identical footprints
// are chain/terraced houses; otherwise the size picks a likely mix (stable hash per house).
import type { Building } from "../mapgen/types";
import { hash2, orientedBox } from "./buildings";
import type { StylePack } from "./styles";

export type EraId = string;
export type FacadeKind = "wood" | "render" | "brick" | "siding" | "stone" | "shutters" | "glass" | "altbau" | "timber" | "slab";
export interface EraLook {
  name: string; facades: string[]; roofs: string[];
  roof: "gabled" | "gambrel" | "hipped" | "low" | "flat";
  eaveM: number; pitch: number; maxRoofM: number; porch: boolean; facadeStyle: FacadeKind;
}
/** Which eras a pack mixes, per size bucket (weights in order), and the era for rows of identical houses. */
export interface EraMix {
  tall: [EraId, number][]; large: [EraId, number][]; mid: [EraId, number][]; small: [EraId, number][]; row?: EraId;
  /** When the real build year is known (realism enrichment): first entry whose year bound is above it wins, e.g. [[1945,"a"],[1990,"b"],[9999,"c"]]. */
  byYear?: [number, EraId][];
}

const pick = (v: number, table: [EraId, number][]): EraId => {
  if (!table.length) return "";
  let acc = 0;
  for (const [e, w] of table) { acc += w; if (v < acc) return e; }
  return table[table.length - 1]![0];
};

/** Era per building (null for buildings that aren't villas of a pack with eras). */
export function villaEras(buildings: Building[], packs: (StylePack | null)[], areas: number[], years?: (number | undefined)[]): (EraId | null)[] {
  const isV = (i: number) => packs[i]?.context === "villa" && !!packs[i]?.eras && !!packs[i]?.eraMix && (buildings[i]!.kind === "residential" || buildings[i]!.kind === "other") && areas[i]! >= 45;
  const info = buildings.map((b, i) => {
    if (!isV(i)) return null;
    const o = orientedBox(b.polygon);
    return { cx: o.cx, cz: o.cz, ang: ((Math.atan2(o.uz, o.ux) % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2), a: areas[i]! };
  });
  return buildings.map((b, i) => {
    const me = info[i];
    if (!me) return null;
    // chain / terraced houses: ≥ 3 near-identical, equally oriented footprints close by
    let twins = 0;
    for (const o of info) {
      if (!o || o === me) continue;
      if (Math.hypot(o.cx - me.cx, o.cz - me.cz) > 45) continue;
      const da = Math.abs(o.ang - me.ang);
      if (Math.abs(o.a / me.a - 1) < 0.1 && Math.min(da, Math.PI / 2 - da) < 0.1) twins++;
    }
    const mix = packs[i]!.eraMix!;
    if (twins >= 3 && mix.row) return mix.row;
    const year = years?.[i];
    if (year !== undefined && mix.byYear) { const hit = mix.byYear.find(([y]) => year < y); if (hit) return hit[1]; }
    const levels = b.style?.levels;
    const v = hash2(me.cx * 0.7, me.cz * 1.3);
    const e = pick(v, levels !== undefined && levels >= 2 ? mix.tall : me.a > 170 ? mix.large : me.a >= 90 ? mix.mid : mix.small);
    return e || null;
  });
}
