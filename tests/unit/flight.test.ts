import { describe, expect, it } from "vitest";
import { tuning } from "../../src/game/tuning";
import { Flight, gameplayPose, mapAlphaAt, poseCamera, type FlightFrame } from "../../src/intro/flight";
import { latToTileY, lonToTileX, tileSizeM, tileXToLon, tileYToLat, tilesAround } from "../../src/mapgen/tilemath";

describe("tile math", () => {
  it("round-trips lat/lon through tile coordinates", () => {
    for (const [lat, lon] of [[59.3251, 18.0706], [-33.86, 151.21], [0, 0], [40.7262, -73.5148]]) {
      for (const z of [0, 5, 16]) {
        expect(tileYToLat(latToTileY(lat!, z), z)).toBeCloseTo(lat!, 6);
        expect(tileXToLon(lonToTileX(lon!, z), z)).toBeCloseTo(lon!, 6);
      }
    }
    expect(lonToTileX(0, 1)).toBe(1);
    expect(latToTileY(0, 1)).toBeCloseTo(1, 9);
    expect(tileSizeM(0, 0)).toBeCloseTo(40075016.686, 0);
  });

  it("picks an n×n block with the point near the middle, wrapping x at the date line", () => {
    const { tiles, safeTiles } = tilesAround(59.3251, 18.0706, 16, 3);
    expect(tiles).toHaveLength(9);
    expect(safeTiles).toBe(1);
    const fx = lonToTileX(18.0706, 16), fy = latToTileY(59.3251, 16);
    const xs = tiles.map((t) => t.x), ys = tiles.map((t) => t.y);
    expect(Math.min(...xs) + 1).toBeLessThanOrEqual(fx);
    expect(Math.max(...xs)).toBeGreaterThan(fx);
    expect(Math.min(...ys) + 1).toBeLessThanOrEqual(fy);
    const four = tilesAround(10, 10, 12, 4);
    expect(four.tiles).toHaveLength(16);
    expect(four.safeTiles).toBe(1.5);
    const edge = tilesAround(0, 179.99, 4, 3);
    expect(edge.tiles.some((t) => t.x === 16 && t.wx === 0)).toBe(true);
  });
});

function runAll(f: Flight, ready: (t: number) => boolean, dt = 1 / 60) {
  const frames: FlightFrame[] = [];
  for (let t = 0; t < 60; t += dt) {
    const fr = f.update(dt, ready(t));
    frames.push(fr);
    if (fr.done) break;
  }
  return frames;
}

describe("Flight", () => {
  const spawn = { x: -120, z: 80 };
  const target = { lat: 59.3251, lon: 18.0706 };

  it("dive: turns, descends monotonically, and lands exactly on the gameplay camera", () => {
    const f = new Flight({ kind: "dive", target, spawn, from: { lat: 10, lon: -60, altM: tuning.flight.globeAltM } });
    const frames = runAll(f, () => true);
    const last = frames.at(-1)!;
    expect(last.done).toBe(true);
    const total = tuning.flight.turnSeconds + tuning.flight.diveSeconds + tuning.flight.landSeconds;
    expect(frames.length / 60).toBeGreaterThan(total - 0.1);
    expect(frames.length / 60).toBeLessThan(total + 0.2);
    // altitude never goes up during the dive/landing
    const descent = frames.filter((fr) => fr.phase !== "turn");
    for (let i = 1; i < descent.length; i++) expect(descent[i]!.altM).toBeLessThanOrEqual(descent[i - 1]!.altM + 1e-6);
    // the turn brings the target to the front
    expect(frames.find((fr) => fr.phase === "dive")!.viewLon).toBeCloseTo(target.lon, 5);
    // end pose = gameplay pose (seamless hand-over to the CameraRig)
    const end = poseCamera(last.local), want = poseCamera(gameplayPose(spawn));
    expect(end.pos.x).toBeCloseTo(want.pos.x, 4);
    expect(end.pos.y).toBeCloseTo(want.pos.y, 4);
    expect(end.pos.z).toBeCloseTo(want.pos.z, 4);
    expect(last.rise).toBe(1);
    expect(last.mapAlpha).toBe(1);
    // the map fades in on the way down, buildings only rise during the landing
    expect(frames.some((fr) => fr.mapAlpha > 0 && fr.mapAlpha < 1)).toBe(true);
    expect(frames.filter((fr) => fr.rise > 0).every((fr) => fr.phase === "land" || fr.phase === "done")).toBe(true);
  });

  it("hovers at scanning height until the level is ready", () => {
    const f = new Flight({ kind: "short", target, spawn });
    const frames = runAll(f, (t) => t > 6);
    const hover = frames.filter((fr) => fr.phase === "hover");
    expect(hover.length / 60).toBeGreaterThan(3.5);
    for (const fr of hover) expect(Math.abs(fr.altM - tuning.flight.hoverAltM)).toBeLessThan(tuning.flight.hoverAltM * 0.05);
    expect(f.waited).toBeGreaterThan(3.5);
    expect(frames.at(-1)!.done).toBe(true);
    expect(frames[0]!.altM).toBeLessThanOrEqual(tuning.flight.shortStartAltM);
  });

  it("ascend: buildings sink and the camera climbs back to the globe", () => {
    const f = new Flight({ kind: "ascend", target, fromPose: { ...gameplayPose(spawn), yaw: 2.5 } });
    const frames = runAll(f, () => true);
    const last = frames.at(-1)!;
    expect(last.done).toBe(true);
    expect(frames[0]!.rise).toBeCloseTo(1, 3);
    expect(last.rise).toBe(0);
    expect(last.altM).toBeCloseTo(tuning.flight.globeAltM, -2);
    expect(last.mapAlpha).toBe(0);
    expect(last.globeOffset).toBe(1);
  });

  it("map alpha follows altitude", () => {
    expect(mapAlphaAt(tuning.flight.mapFadeStartM * 2)).toBe(0);
    expect(mapAlphaAt(tuning.flight.mapFadeEndM / 2)).toBe(1);
  });
});
