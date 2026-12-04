import { describe, expect, it } from "vitest";
import { buildingStyle } from "../../src/mapgen/classify";
import { TILE_M, neighbor, parseTileId, tileAt } from "../../src/mapgen/worldTiles";

describe("world tiles", () => {
  it("ids are stable for every point inside a tile, and the tile contains the point", () => {
    const t = tileAt(59.3251, 18.0706);
    expect(tileAt(t.lat, t.lon).id).toBe(t.id);
    expect(tileAt(t.south + 1e-6, t.west + 1e-6).id).toBe(t.id);
    expect(tileAt(t.north - 1e-6, t.east - 1e-6).id).toBe(t.id);
    expect(59.3251).toBeGreaterThanOrEqual(t.south);
    expect(59.3251).toBeLessThan(t.north);
    expect(parseTileId(t.id)).toEqual(t);
  });

  it("tiles are ~400 m on each side, also far north", () => {
    for (const lat of [0, 45, 59.33, 70]) {
      const t = tileAt(lat, 10);
      const h = (t.north - t.south) * 111_320, w = (t.east - t.west) * 111_320 * Math.cos((t.lat * Math.PI) / 180);
      expect(h).toBeCloseTo(TILE_M, 0);
      expect(Math.abs(w - TILE_M)).toBeLessThan(2);
    }
  });

  it("neighbours are adjacent and walking E then W comes back", () => {
    const t = tileAt(48.8584, 2.2945);
    const e = neighbor(t, "E"), n = neighbor(t, "N");
    expect(e.west).toBeCloseTo(t.east, 9);
    expect(n.south).toBeCloseTo(t.north, 9);
    expect(neighbor(e, "W").id).toBe(t.id);
    expect(neighbor(neighbor(t, "N"), "S").id).toBe(t.id);
    expect(tileAt(0, 179.9999).id).not.toBe(tileAt(0, -179.9999).id);
    expect(neighbor(tileAt(0, 179.9999), "E").id).toBe(tileAt(0, -179.9999).id);
  });
});

describe("building style tags", () => {
  it("keeps roof/colour/material tags and drops empty ones", () => {
    expect(buildingStyle({ building: "yes" })).toBeUndefined();
    expect(buildingStyle({ building: "apartments", "roof:shape": "gabled", "roof:colour": "#7a3", "building:material": "brick", "building:levels": "5" }))
      .toEqual({ type: "apartments", roofShape: "gabled", roofColour: "#7a3", material: "brick", levels: 5 });
  });
});
