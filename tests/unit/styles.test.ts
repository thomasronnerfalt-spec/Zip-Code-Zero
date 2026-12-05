import { describe, expect, it } from "vitest";
import { regionOf } from "../../src/mapgen/region";
import type { Building } from "../../src/mapgen/types";
import { isLandmark, pickPack, STYLE_PACKS } from "../../src/render/styles";
import { PLOT_STYLES } from "../../src/mapgen/plots";

const b = (o: Partial<Building>): Building => ({ id: "b", polygon: [[0, 0], [10, 0], [10, 8], [0, 8]], heightM: 7, kind: "residential", ...o });

describe("regional style packs", () => {
  it("coarse region lookup: Swedish/Norwegian/Finnish places are nordic, Denmark is its own region", () => {
    expect(regionOf(59.3251, 18.0706)).toBe("nordic"); // Gamla stan
    expect(regionOf(59.9139, 10.7522)).toBe("nordic"); // Oslo
    expect(regionOf(60.1699, 24.9384)).toBe("nordic"); // Helsinki
    expect(regionOf(55.6050, 13.0038)).toBe("nordic"); // Malmö
    expect(regionOf(55.6761, 12.5683)).toBe("dk"); // Copenhagen
    expect(regionOf(56.05, 12.69)).toBe("nordic"); // Helsingborg, across the sound
    expect(regionOf(54.78, 9.43)).toBe("de"); // Flensburg, just south of the border
    expect(regionOf(48.8566, 2.2945)).toBe("eu"); // Paris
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

  it("regions beyond the Nordics: North America, UK/Ireland, Mediterranean – and not their neighbours", () => {
    expect(regionOf(40.71, -74.0)).toBe("na"); // New York
    expect(regionOf(43.65, -79.38)).toBe("na"); // Toronto
    expect(regionOf(31.76, -106.49)).toBe("na"); // El Paso
    expect(regionOf(31.69, -106.42)).toBeUndefined(); // Ciudad Juárez
    expect(regionOf(32.52, -117.03)).toBeUndefined(); // Tijuana
    expect(regionOf(51.5, -0.12)).toBe("uk"); // London
    expect(regionOf(53.35, -6.26)).toBe("uk"); // Dublin
    expect(regionOf(40.42, -3.7)).toBe("med"); // Madrid
    expect(regionOf(41.9, 12.5)).toBe("med"); // Rome
    expect(regionOf(37.98, 23.73)).toBe("med"); // Athens
    expect(regionOf(36.8, 10.18)).toBeUndefined(); // Tunis
    expect(regionOf(35.77, -5.8)).toBeUndefined(); // Tangier
    expect(regionOf(42.7, 23.32)).toBeUndefined(); // Sofia
    expect(regionOf(52.52, 13.4)).toBe("de"); // Berlin
    expect(regionOf(48.21, 16.37)).toBe("de"); // Vienna
    expect(regionOf(47.37, 8.54)).toBe("de"); // Zurich
    expect(regionOf(50.08, 14.42)).toBe("eu"); // Prague
    expect(regionOf(53.43, 14.55)).toBe("eu"); // Szczecin
    expect(regionOf(49.61, 6.13)).toBe("eu"); // Luxembourg
    expect(regionOf(52.37, 4.9)).toBe("nl"); // Amsterdam
    expect(regionOf(51.22, 4.4)).toBe("nl"); // Antwerp
    expect(regionOf(51.23, 6.78)).toBe("de"); // Düsseldorf
    expect(regionOf(50.63, 3.06)).toBe("eu"); // Lille
    expect(regionOf(44.84, -0.58)).toBe("eu"); // Bordeaux
    expect(regionOf(43.3, 5.37)).toBe("med"); // Marseille
  });

  it("each region has a villa pack with eras and a valid era mix", () => {
    for (const [region, id] of [["na", "us-suburb"], ["uk", "uk-terrace"], ["med", "mediterranean"], ["nordic", "nordic-villa"], ["dk", "danish-villa"], ["nl", "dutch-villa"], ["de", "german-villa"]] as const) {
      const p = pickPack(region, b({}), 120)!;
      expect(p.id).toBe(id);
      const mix = p.eraMix!;
      for (const bucket of [mix.tall, mix.large, mix.mid, mix.small]) {
        expect(bucket.reduce((s, [, w]) => s + w, 0)).toBeCloseTo(1, 5);
        for (const [e] of bucket) expect(p.eras![e], `${id}.${e}`).toBeDefined();
      }
      if (mix.row) expect(p.eras![mix.row]).toBeDefined();
    }
    expect(new Set(STYLE_PACKS.map((p) => p.id)).size).toBe(STYLE_PACKS.length);
  });

  it("each region has a city pack; US high-rises get the glass look", () => {
    for (const [region, id] of [["nordic", "nordic-stone-city"], ["na", "us-downtown"], ["uk", "uk-city"], ["med", "med-city"], ["eu", "euro-city"], ["dk", "danish-city"], ["nl", "dutch-city"], ["de", "german-city"]] as const) {
      const p = pickPack(region, b({ heightM: 20, style: { type: "apartments" } }), 900)!;
      expect(p.id).toBe(id);
      expect(p.context).toBe("city");
      expect(p.street.length).toBeGreaterThan(0);
    }
    expect(pickPack("eu", b({}), 80)).toBeNull(); // no continental villa pack yet
    const dt = STYLE_PACKS.find((p) => p.id === "us-downtown")!;
    expect(dt.tall?.facadeStyle).toBe("glass");
    expect(PLOT_STYLES.eu).toEqual(PLOT_STYLES.default); // same plots (and RNG draws) as before the region existed
  });

  it("plot boundary mixes add up per region", () => {
    for (const st of Object.values(PLOT_STYLES)) {
      expect(st.street.reduce((s, [, w]) => s + w, 0)).toBeCloseTo(1, 5);
      expect(st.side.reduce((s, [, w]) => s + w, 0)).toBeCloseTo(1, 5);
    }
  });
});

describe("villa eras from real build years", () => {
  it("Dutch villas use the measured build year when the realism enrichment has one", async () => {
    const { villaEras } = await import("../../src/render/villaEra");
    const villa = STYLE_PACKS.find((p) => p.id === "dutch-villa")!;
    const sq = (x: number, s: number): [number, number][] => [[x, 0], [x + s, 0], [x + s, s * 0.8], [x, s * 0.8]];
    const hs = [b({ id: "a", polygon: sq(0, 12) }), b({ id: "c", polygon: sq(60, 11) }), b({ id: "d", polygon: sq(120, 13) })];
    const areas = [115, 97, 135];
    expect(villaEras(hs, hs.map(() => villa), areas, [1928, 1968, 2004])).toEqual(["vrijstaand", "twee", "nieuwbouw"]);
    const guessed = villaEras(hs, hs.map(() => villa), areas);
    guessed.forEach((e) => expect(Object.keys(villa.eras!)).toContain(e));
  });
});
