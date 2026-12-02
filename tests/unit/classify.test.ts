import { describe, expect, it } from "vitest";
import { areaKind, buildingHeight, buildingKind, parseLength, roadInfo } from "../../src/mapgen/classify";

describe("height rules", () => {
  it("uses the height tag first", () => {
    expect(buildingHeight({ building: "yes", height: "23.5", "building:levels": "2" }, "other")).toBe(23.5);
    expect(buildingHeight({ building: "yes", height: "12 m" }, "other")).toBe(12);
  });
  it("then building:levels × 3.2", () => {
    expect(buildingHeight({ building: "apartments", "building:levels": "5" }, "residential")).toBeCloseTo(16);
  });
  it("then defaults by kind", () => {
    expect(buildingHeight({ building: "house" }, "residential")).toBe(7);
    expect(buildingHeight({ building: "apartments" }, "residential")).toBe(15);
    expect(buildingHeight({ building: "retail" }, "commercial")).toBe(10);
    expect(buildingHeight({ building: "warehouse" }, "industrial")).toBe(8);
    expect(buildingHeight({ building: "garage" }, "other")).toBe(3);
  });
  it("parses feet and lists", () => {
    expect(parseLength("10'")).toBeCloseTo(3.048);
    expect(parseLength("12;15")).toBe(12);
    expect(parseLength("abc")).toBeUndefined();
  });
});

describe("classification", () => {
  it("building kinds", () => {
    expect(buildingKind({ building: "detached" })).toBe("residential");
    expect(buildingKind({ building: "office" })).toBe("commercial");
    expect(buildingKind({ building: "yes", amenity: "place_of_worship" })).toBe("church");
    expect(buildingKind({ building: "school" })).toBe("school");
    expect(buildingKind({ building: "yes" })).toBe("other");
  });
  it("road widths", () => {
    expect(roadInfo({ highway: "primary" })).toEqual({ kind: "primary", widthM: 11 });
    expect(roadInfo({ highway: "footway" })?.widthM).toBe(2);
    expect(roadInfo({ highway: "residential", width: "9" })?.widthM).toBe(9);
    expect(roadInfo({ highway: "primary", tunnel: "yes" })).toBeNull();
    expect(roadInfo({ highway: "proposed" })).toBeNull();
  });
  it("area kinds", () => {
    expect(areaKind({ leisure: "park" })).toBe("park");
    expect(areaKind({ natural: "water" })).toBe("water");
    expect(areaKind({ landuse: "forest" })).toBe("forest");
    expect(areaKind({ amenity: "parking" })).toBe("parking");
    expect(areaKind({ amenity: "parking", parking: "underground" })).toBeNull();
    expect(areaKind({ landuse: "residential" })).toBeNull();
  });
});
