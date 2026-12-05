import { describe, expect, it } from "vitest";
import { enrichmentCredit, loadEnrichment, tilesForLevel } from "../../src/mapgen/enrich";
import { tileAt } from "../../src/mapgen/worldTiles";

const res = (body: unknown, ok = true) => ({ ok, json: async () => body });

describe("realism enrichment loader", () => {
  it("a 400 m level overlaps its own tile and a few neighbours", () => {
    const ids = tilesForLevel(52.374, 4.882, 400);
    expect(ids).toContain(tileAt(52.374, 4.882).id);
    expect(ids.length).toBeGreaterThanOrEqual(4);
    expect(ids.length).toBeLessThanOrEqual(9);
  });

  it("fetches only tiles listed in the index and merges their buildings", async () => {
    const ids = tilesForLevel(52.374, 4.882, 400);
    const asked: string[] = [];
    const f = async (u: string) => {
      asked.push(u);
      if (u.endsWith("index.json")) return res({ format: 1, tiles: [ids[0], ids[1], "t1_1"] });
      const id = /tiles\/(.*)\.json/.exec(u)![1]!;
      return res({ format: 1, attribution: ["Map data © OpenStreetMap contributors (ODbL)", "3D building data © 3DBAG by tudelft3d and 3DGI (CC BY 4.0)"], buildings: { [`w_${id}`]: { roofShape: "gabled", ridgeDir: 90, confidence: 0.9 } } });
    };
    const e = await loadEnrichment(52.374, 4.882, 400, "https://x.test/v1/", f);
    expect(Object.keys(e!.buildings).sort()).toEqual([`w_${ids[0]}`, `w_${ids[1]}`].sort());
    expect(asked.filter((u) => u.includes("tiles/")).length).toBe(2);
    expect(enrichmentCredit(e)).toBe("© 3DBAG by tudelft3d and 3DGI");
  });

  it("no index, wrong format, or network errors → null (plain level)", async () => {
    expect(await loadEnrichment(52.374, 4.882, 400, "https://a.test/", async () => res(null, false))).toBeNull();
    expect(await loadEnrichment(52.374, 4.882, 400, "https://b.test/", async () => res({ format: 99, tiles: [] }))).toBeNull();
    expect(await loadEnrichment(52.374, 4.882, 400, "https://c.test/", async () => { throw new Error("offline"); })).toBeNull();
    expect(await loadEnrichment(59.3, 18.07, 400, "https://d.test/", async (u) => res(u.endsWith("index.json") ? { format: 1, tiles: ["t1_1"] } : null))).toBeNull();
    expect(enrichmentCredit(null)).toBe("");
  });
});

describe("greenery", () => {
  it("averages tile green shares, keeps green-only tiles (Sweden) and maps green to tint and tuft count", async () => {
    const { loadEnrichment } = await import("../../src/mapgen/enrich");
    const { groundTint, tuftCount } = await import("../../src/render/greenery");
    const files: Record<string, unknown> = {
      "index.json": { format: 1, tiles: ["t41557_28120"] },
      "tiles/t41557_28120.json": { format: 1, attribution: ["Aerial photos © Lantmäteriet (CC BY 4.0)"], green: 0.4, buildings: {} },
    };
    const fetchFn = async (u: string) => { const k = u.replace("https://green.test/v1/", ""); return { ok: k in files, json: async () => files[k] }; };
    const e = await loadEnrichment(59.3251, 18.0706, 100, "https://green.test/v1/", fetchFn);
    expect(e?.green).toBe(0.4);
    expect(Object.keys(e!.buildings)).toHaveLength(0);
    expect(groundTint(0xd8dcb8)).toBe(0xd8dcb8);
    expect(groundTint(0xd8dcb8, 0.8)).not.toBe(groundTint(0xd8dcb8, 0.05));
    expect(tuftCount(0.1, 160000)).toBe(0);
    expect(tuftCount(0.8, 160000)).toBeGreaterThan(tuftCount(0.4, 160000));
  });
});
