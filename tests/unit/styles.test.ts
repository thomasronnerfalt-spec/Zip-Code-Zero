import { describe, expect, it } from "vitest";
import { regionOf } from "../../src/mapgen/region";
import type { Building } from "../../src/mapgen/types";
import { isLandmark, pickPack } from "../../src/render/styles";

const b = (o: Partial<Building>): Building => ({ id: "b", polygon: [[0, 0], [10, 0], [10, 8], [0, 8]], heightM: 7, kind: "residential", ...o });

describe("regional style packs", () => {
  it("coarse region lookup: Swedish/Norwegian/Finnish places are nordic, Denmark and Paris are not", () => {
    expect(regionOf(59.3251, 18.0706)).toBe("nordic"); // Gamla stan
    expect(regionOf(59.9139, 10.7522)).toBe("nordic"); // Oslo
    expect(regionOf(60.1699, 24.9384)).toBe("nordic"); // Helsinki
    expect(regionOf(55.6050, 13.0038)).toBe("nordic"); // Malmö
    expect(regionOf(55.6761, 12.5683)).toBeUndefined(); // Copenhagen
    expect(regionOf(48.8566, 2.2945)).toBeUndefined();
  });

  it("picks villa for small houses, stone city for blocks; explicit building=* types win; none outside the region", () => {
    expect(pickPack("nordic", b({}), 80)?.id).toBe("nordic-villa");
    expect(pickPack("nordic", b({ heightM: 20 }), 900)?.id).toBe("nordic-stone-city");
    expect(pickPack("nordic", b({ heightM: 20, style: { type: "house" } }), 900)?.id).toBe("nordic-villa");
    expect(pickPack("nordic", b({ style: { type: "apartments" } }), 80)?.id).toBe("nordic-stone-city");
    expect(pickPack("nordic", b({ kind: "industrial", heightM: 9 }), 2000)).toBeNull();
    expect(pickPack(undefined, b({}), 80)).toBeNull();
  });

  it("landmarks (churches, copper roofs) get the copper-green roof", () => {
    expect(isLandmark(b({ kind: "church" }))).toBe(true);
    expect(isLandmark(b({ style: { roofMaterial: "copper" } }))).toBe(true);
    expect(isLandmark(b({}))).toBe(false);
  });
});
