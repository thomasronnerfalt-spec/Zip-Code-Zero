import { describe, expect, it } from "vitest";
import { tuning } from "../../src/game/tuning";

// Placeholder suite for M1 – mapgen tests arrive in milestone 2.
describe("tuning", () => {
  it("has a sane camera zoom range", () => {
    const c = tuning.camera;
    expect(c.zoomMin).toBeLessThan(c.zoomStart);
    expect(c.zoomStart).toBeLessThan(c.zoomMax);
  });
  it("uses the angled top-down pitch from the brief (55–60°)", () => {
    expect(tuning.camera.pitchDeg).toBeGreaterThanOrEqual(55);
    expect(tuning.camera.pitchDeg).toBeLessThanOrEqual(60);
  });
});
