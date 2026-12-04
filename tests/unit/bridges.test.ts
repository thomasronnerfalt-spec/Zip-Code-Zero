import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { generateLevel } from "../../src/mapgen/generate";
import { BLOCK_MOVE, BRIDGE, Grid, UNDER, addRoadsAndBridges, buildGrid, deckHeight, standHeight } from "../../src/mapgen/grid";
import type { Road } from "../../src/mapgen/types";

const square = (x0: number, z0: number, x1: number, z1: number) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]] as [number, number][];

describe("bridges", () => {
  it("deck ramps up from both ends, stays level when an end is clipped", () => {
    expect(deckHeight(0, 60, 5, true, true)).toBe(0);
    expect(deckHeight(30, 60, 5, true, true)).toBe(5);
    expect(deckHeight(60, 60, 5, true, true)).toBe(0);
    expect(deckHeight(0, 60, 5, false, true)).toBe(5);
  });

  it("a bridge over water is walkable; the water beside it is not", () => {
    const g = new Grid(100);
    g.addWater(square(-50, -10, 50, 10));
    expect(g.walkableAt(0, 0)).toBe(false);
    const roads: Road[] = [{ id: "b", line: [[0, -20], [0, 20]], widthM: 2, kind: "footway", bridge: { layer: 1, deckM: 1.8 } }];
    addRoadsAndBridges(g, roads);
    expect(g.walkableAt(0, 0)).toBe(true);
    expect(g.walkableAt(1.2, 0)).toBe(true); // min walkable width
    expect(g.walkableAt(5, 0)).toBe(false);
    expect(g.deckAt(0, 0)).toBeGreaterThan(1.7);
  });

  it("an overpass marks the road below as two-level; walkers keep their level there", () => {
    const g = new Grid(200);
    const roads: Road[] = [
      { id: "low", line: [[-100, 0], [100, 0]], widthM: 8, kind: "primary" },
      { id: "high", line: [[0, -60], [0, 60]], widthM: 8, kind: "primary", bridge: { layer: 1, deckM: 5 } },
    ];
    addRoadsAndBridges(g, roads);
    const i = g.idx(g.cellX(0), g.cellZ(0));
    expect(g.flags[i]! & (BRIDGE | UNDER)).toBe(BRIDGE | UNDER);
    expect(g.flags[i]! & BLOCK_MOVE).toBe(0);
    // walking along the deck onto the crossing: stays up
    let s = standHeight(g, 0, -20, false);
    expect(s.onDeck).toBe(true);
    s = standHeight(g, 0, 0, s.onDeck);
    expect(s.y).toBeCloseTo(5);
    // walking along the road below into the crossing: stays down
    s = standHeight(g, -30, 0, false);
    expect(s.onDeck).toBe(false);
    s = standHeight(g, 0, 0, s.onDeck);
    expect(s.y).toBe(0);
  });

  it("generation picks deck heights and rebuilds the same grid (Södermalm fixture)", () => {
    const d = JSON.parse(readFileSync("fixtures/real-stockholm-sodermalm.json", "utf8"));
    const { level, grid } = generateLevel(d, { lat: d.meta.lat, lon: d.meta.lon, sizeM: d.meta.sizeM ?? 400, seed: 1, generated: "x" });
    const bridges = level.roads.filter((r) => r.bridge);
    expect(bridges.length).toBeGreaterThan(0);
    for (const b of bridges) expect(b.bridge!.deckM).toBeGreaterThan(0);
    const again = buildGrid(JSON.parse(JSON.stringify(level)));
    expect(Buffer.from(again.flags).equals(Buffer.from(grid.flags))).toBe(true);
    expect(Buffer.from(again.deck.buffer).equals(Buffer.from(grid.deck.buffer))).toBe(true);
    for (const p of [level.spawns.player, level.spawns.objective, level.spawns.extraction]) expect(grid.flagsAt(p[0], p[1]) & BRIDGE).toBe(0);
  });
});
