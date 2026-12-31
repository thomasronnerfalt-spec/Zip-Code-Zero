import { describe, expect, it } from "vitest";
import { Color } from "three";
import { bandRoof, FootprintIndex, inwardNormals, offsetRing, wallStrip } from "../../src/render/cityRoof";
import type { Ring } from "../../src/mapgen/types";

const rect = (x0: number, z0: number, x1: number, z1: number): Ring => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
const c = new Color(0x444444);

describe("city block roofs", () => {
  it("offsets a rectangle inward per edge", () => {
    const r = rect(0, 0, 20, 10);
    const n = inwardNormals(r, r, []);
    const o = offsetRing(r, n, [2, 2, 2, 2]);
    expect(o[0]![0]).toBeCloseTo(2); expect(o[0]![1]).toBeCloseTo(2);
    expect(o[2]![0]).toBeCloseTo(18); expect(o[2]![1]).toBeCloseTo(8);
    // a party edge (d = 0) stays on the wall line
    const p = offsetRing(r, n, [0, 2, 2, 2]);
    expect(p[0]![1]).toBeCloseTo(0);
  });

  it("builds a band roof whose faces point up and stay inside the rise", () => {
    const r = rect(0, 0, 30, 14);
    const roof = bandRoof(r, [], [[false, false, false, false]], 15, 5, 4, c, c)!;
    expect(roof).not.toBeNull();
    const pos = roof.geo.attributes.position!, nor = roof.geo.attributes.normal!;
    let maxY = -Infinity;
    for (let i = 0; i < pos.count; i++) maxY = Math.max(maxY, pos.getY(i));
    expect(maxY).toBeCloseTo(19, 1);
    let up = 0;
    for (let i = 0; i < nor.count; i++) if (nor.getY(i) > 0) up++;
    expect(up / nor.count).toBeGreaterThan(0.7); // slopes + top up; only the soffits face down
    expect(roof.dormerEdges.length).toBe(4);
  });

  it("works on an L-shaped block with a courtyard hole, and gives up on slivers", () => {
    const L: Ring = [[0, 0], [40, 0], [40, 14], [14, 14], [14, 40], [0, 40]];
    expect(bandRoof(L, [], [L.map(() => false)], 12, 5, 4, c, c)).not.toBeNull();
    const block = rect(0, 0, 50, 50), yard = rect(15, 15, 35, 35);
    expect(bandRoof(block, [yard], [block.map(() => false), yard.map(() => false)], 18, 5, 4, c, c)).not.toBeNull();
    expect(bandRoof(rect(0, 0, 30, 3), [], [[false, false, false, false]], 12, 5, 4, c, c)).toBeNull();
  });

  it("finds party walls between touching footprints", () => {
    const a = rect(0, 0, 20, 15), b = rect(20, 0, 40, 15);
    const idx = new FootprintIndex([{ outer: a, holes: [] }, { outer: b, holes: [] }]);
    const party = idx.party(0, a, inwardNormals(a, a, []));
    expect(party).toEqual([false, true, false, false]); // only the edge x = 20 touches b
  });

  it("makes a strip only on the chosen edges", () => {
    const r = rect(0, 0, 10, 10);
    const g = wallStrip(r, inwardNormals(r, r, []), [true, false, false, false], 0.3, 9, 9.5, c)!;
    const pos = g.attributes.position!;
    for (let i = 0; i < pos.count; i++) expect(pos.getZ(i)).toBeLessThanOrEqual(0.001);
    expect(wallStrip(r, inwardNormals(r, r, []), [false, false, false, false], 0.3, 9, 9.5, c)).toBeNull();
  });
});
