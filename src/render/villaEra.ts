// Villa "eras" for the nordic-villa pack: real villa streets mix house types of different ages – cottages, 1.5-storey
// egnahem with steep gables, two-storey turn-of-the-century villas with gambrel roofs, white functionalist cubes and
// 60s–70s chain houses. OSM rarely says which, so we infer it from the footprint: rows of near-identical footprints
// are chain/terraced houses; otherwise the size picks a likely mix (stable hash per house).
import type { Building } from "../mapgen/types";
import { hash2, orientedBox } from "./buildings";
import type { StylePack } from "./styles";

export type EraId = "cottage" | "egnahem" | "sekelskifte" | "funkis" | "kedjehus";
export interface EraLook {
  name: string; facades: string[]; roofs: string[];
  roof: "gabled" | "gambrel" | "low" | "flat";
  eaveM: number; pitch: number; maxRoofM: number; porch: boolean; facadeStyle: "wood" | "render";
}

const pick = (v: number, table: [EraId, number][]): EraId => {
  let acc = 0;
  for (const [e, w] of table) { acc += w; if (v < acc) return e; }
  return table[table.length - 1]![0];
};

/** Era per building (null for buildings that aren't villas of a pack with eras). */
export function villaEras(buildings: Building[], packs: (StylePack | null)[], areas: number[]): (EraId | null)[] {
  const isV = (i: number) => packs[i]?.context === "villa" && !!packs[i]?.eras && (buildings[i]!.kind === "residential" || buildings[i]!.kind === "other") && areas[i]! >= 45;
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
    if (twins >= 3) return "kedjehus";
    const levels = b.style?.levels;
    const v = hash2(me.cx * 0.7, me.cz * 1.3);
    if (levels !== undefined && levels >= 2) return pick(v, [["sekelskifte", 0.6], ["funkis", 0.4]]);
    if (me.a > 170) return pick(v, [["sekelskifte", 0.5], ["egnahem", 0.32], ["funkis", 0.18]]);
    if (me.a >= 90) return pick(v, [["egnahem", 0.62], ["sekelskifte", 0.16], ["funkis", 0.12], ["cottage", 0.1]]);
    return pick(v, [["cottage", 0.55], ["egnahem", 0.45]]);
  });
}
