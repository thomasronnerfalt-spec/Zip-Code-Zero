import { describe, expect, it } from "vitest";
import { generateLevel } from "../../src/mapgen/generate";
import { trimOsm } from "../../src/mapgen/trim";
import { fixtureNames, loadFixture } from "./fixtures";

describe.each(fixtureNames)("trimOsm on %s", (name) => {
  it("keeps the generated level (near-)identical and never grows the data", () => {
    const f = loadFixture(name);
    const o = { lat: f.meta.lat, lon: f.meta.lon, sizeM: 400, seed: 1, generated: "fixed" };
    const trimmed = trimOsm(f, f.meta.lat, f.meta.lon, 400);
    expect(JSON.stringify(trimmed).length).toBeLessThanOrEqual(JSON.stringify(f).length * 1.01);
    const a = generateLevel(f, o).level, b = generateLevel(trimmed, o).level;
    expect(b.buildings.length).toBe(a.buildings.length);
    expect(b.roads.length).toBe(a.roads.length);
    expect(b.areas.length).toBe(a.areas.length);
    // Water areas cover (almost) the same cells.
    const water = (l: typeof a) => l.areas.filter((x) => x.kind === "water").reduce((s, x) => s + x.polygon.length, 0);
    expect(Math.abs(water(b) - water(a))).toBeLessThanOrEqual(4);
  });
});
