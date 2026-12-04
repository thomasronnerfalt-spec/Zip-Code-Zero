import { describe, expect, it } from "vitest";
import { generateLevel } from "../../src/mapgen/generate";
import { BLOCK_MOVE, buildGrid } from "../../src/mapgen/grid";
import { tuning } from "../../src/game/tuning";
import { findPath, lineOfSight, walkableLine } from "../../src/mapgen/pathfind";
import { fixtureNames, loadFixture } from "./fixtures";

const gen = (name: string, seed = 1) => {
  const f = loadFixture(name);
  return generateLevel(f, { lat: f.meta.lat, lon: f.meta.lon, sizeM: 400, seed, generated: "fixed" });
};

describe.each(fixtureNames)("fixture %s", (name) => {
  const { level, grid, stats } = gen(name);

  it("produces geometry inside the square", () => {
    const h = level.meta.sizeM / 2 + 1e-6;
    for (const b of level.buildings) for (const [x, z] of b.polygon) expect(Math.abs(x) <= h && Math.abs(z) <= h).toBe(true);
    for (const r of level.roads) for (const [x, z] of r.line) expect(Math.abs(x) <= h && Math.abs(z) <= h).toBe(true);
    expect(level.roads.length + level.buildings.length).toBeGreaterThan(0);
  });

  it("places countFloor–countMax aliens and all spawns are walkable and reachable", () => {
    const s = level.spawns;
    expect(s.aliens.length).toBeGreaterThanOrEqual(tuning.aliens.countFloor);
    expect(s.aliens.length).toBeLessThanOrEqual(tuning.aliens.countMax);
    for (const p of [s.player, s.objective, s.extraction, ...s.aliens]) {
      expect(grid.flagsAt(p[0], p[1]) & BLOCK_MOVE).toBe(0);
      expect(findPath(grid, s.player, p)).not.toBeNull();
    }
  });

  it("puts the player near an edge and the objective nearer the centre", () => {
    const s = level.spawns;
    const h = level.meta.sizeM / 2;
    expect(Math.max(Math.abs(s.player[0]), Math.abs(s.player[1]))).toBeGreaterThan(h - 50);
    expect(Math.hypot(...s.objective)).toBeLessThan(Math.hypot(...s.player));
  });

  it("is deterministic and the grid can be rebuilt from the level", () => {
    const again = gen(name);
    expect(again.level).toEqual(level);
    const rebuilt = buildGrid(level);
    expect(rebuilt.flags).toEqual(grid.flags);
  });

  it("generates in well under a second", () => {
    expect(stats.timingsMs.total).toBeLessThan(1000);
  });
});

describe("mapgen details", () => {
  it("different seeds give different alien placement", () => {
    const a = gen("city-block", 1).level.spawns.aliens;
    const b = gen("city-block", 2).level.spawns.aliens;
    expect(a).not.toEqual(b);
  });

  it("drops tiny buildings and keeps multipolygon courtyards", () => {
    const { level } = gen("city-block");
    expect(level.buildings.every((b) => b.heightM >= 2.5)).toBe(true);
    const courtyard = level.buildings.find((b) => b.id.startsWith("r"));
    expect(courtyard?.holes?.length).toBe(1);
  });

  it("water blocks movement but not sight; buildings block both", () => {
    const { level, grid } = gen("park-water");
    const lake = level.areas.find((a) => a.kind === "water" && a.holes);
    expect(lake).toBeDefined();
    // straight across the lake: visible, but not walkable in a straight line
    expect(lineOfSight(grid, [-150, 50], [60, 50])).toBe(true);
    expect(walkableLine(grid, [-150, 50], [60, 50])).toBe(false);
    // through the kiosk building: blocked
    const kiosk = level.buildings.find((b) => b.heightM > 0 && Math.abs(b.polygon[0]![0] + 130) < 1)!;
    const [kx, kz] = [kiosk.polygon[0]![0] + 4, kiosk.polygon[0]![1] + 3];
    expect(lineOfSight(grid, [kx - 10, kz], [kx + 10, kz])).toBe(false);
  });

  it("serialises to JSON and back", () => {
    const { level } = gen("suburb");
    expect(JSON.parse(JSON.stringify(level))).toEqual(level);
  });
});
