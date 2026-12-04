import { Box3, type Object3D } from "three";
import { describe, expect, it } from "vitest";
import { CHIBI_SOLDIER_HEIGHT, makeChibiBrute, makeChibiDrone, makeChibiSoldier } from "../../src/render/chibi";

const size = (o: Object3D) => {
  o.updateMatrixWorld(true);
  const b = new Box3();
  o.traverse((c) => { if ((c as { isMesh?: boolean }).isMesh && c.name !== "outline" && c.name !== "blob-shadow") b.expandByObject(c, true); });
  return { h: b.max.y - b.min.y, w: b.max.x - b.min.x };
};

describe("chibi characters at real scale", () => {
  it.each(["hawk", "brick", "ghost"] as const)("%s is about 1.8 m tall and person-wide", (look) => {
    const s = size(makeChibiSoldier(look));
    expect(Math.abs(s.h - CHIBI_SOLDIER_HEIGHT)).toBeLessThan(0.15);
    expect(s.w).toBeLessThan(0.85); // a real person's shoulders ~0.5 m; old placeholder was ~1.25 m
  });
  it("aliens: drone smaller than a soldier, brute well taller but under a storey", () => {
    expect(size(makeChibiDrone()).h).toBeLessThan(1.6);
    const brute = size(makeChibiBrute()).h;
    expect(brute).toBeGreaterThan(2.2);
    expect(brute).toBeLessThan(3.2);
  });
  it("every soldier exposes its gun for the recoil animation", () => {
    for (const look of ["hawk", "brick", "ghost"] as const) expect(makeChibiSoldier(look).userData.gun).toBeDefined();
  });
});
