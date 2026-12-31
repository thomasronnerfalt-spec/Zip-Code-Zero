import { describe, expect, it } from "vitest";
import { MOODS, pickMood } from "../../src/render/mood";
import { buildWater } from "../../src/render/groundPaint";
import { buildEdgeFill } from "../../src/render/ambience";
import type { Area } from "../../src/mapgen/types";

describe("AA pass: moods", () => {
  it("is stable per level and can be overridden", () => {
    expect(pickMood(2, 59.3165, 18.0718).id).toBe(pickMood(2, 59.3165, 18.0718).id);
    expect(pickMood(2, 59.3165, 18.0718, "dusk")).toBe(MOODS.dusk);
    expect(pickMood(2, 59.3165, 18.0718, "nonsense").id).toBe(pickMood(2, 59.3165, 18.0718).id);
  });
  it("spreads over all moods", () => {
    const seen = new Set<string>();
    for (let s = 1; s < 200; s++) seen.add(pickMood(s, 52.37, 4.88).id);
    expect([...seen].sort()).toEqual(["day", "dusk", "golden", "overcast"]);
  });
});

describe("AA pass: water", () => {
  const harbour: Area = { id: "w1", kind: "water", polygon: [[-60, -20], [60, -20], [60, 40], [-60, 40]] };
  it("sinks the surface below the bank and builds quay walls", () => {
    const w = buildWater([harbour], () => 0, 200, true, 0x5f9fb8)!;
    const surf = w.meshes.find((m) => m.name === "water")!;
    const pos = surf.geometry.attributes.position!;
    for (let i = 0; i < pos.count; i++) expect(pos.getY(i)).toBeCloseTo(-0.55);
    expect(w.meshes.some((m) => m.name === "quays")).toBe(true);
    expect(w.meshes.some((m) => m.name === "boats")).toBe(true); // a harbour this size gets moored boats
    w.dispose();
  });
  it("has no boats without quays and nothing without water", () => {
    const w = buildWater([harbour], () => 0, 200, false, 0x5f9fb8)!;
    expect(w.meshes.some((m) => m.name === "boats")).toBe(false);
    expect(buildWater([], () => 0, 200, true, 0)).toBeNull();
  });
});

describe("AA pass: edge fill", () => {
  it("only fills outside the level", () => {
    const f = buildEdgeFill(400, "dense", [0xffffff], [0x333333], 0);
    expect(f.group.children.length).toBeGreaterThan(0);
    for (const c of f.group.children) {
      const m = c as import("three").InstancedMesh;
      const v = new (m.instanceMatrix.array.constructor as Float32ArrayConstructor)(16);
      for (let i = 0; i < m.count; i++) {
        v.set(m.instanceMatrix.array.subarray(i * 16, i * 16 + 16));
        expect(Math.max(Math.abs(v[12]!), Math.abs(v[14]!))).toBeGreaterThan(200);
      }
    }
    f.dispose();
  });
});
