import { describe, expect, it } from "vitest";
import { MemoryCache } from "../../src/mapgen/net/cache";
import { buildOverpassQuery, fetchOverpass, overpassCacheKey } from "../../src/mapgen/net/overpass";

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

/** Fake fetch: per-host behaviour "hang" | "fail" | "ok", records which hosts were asked. */
function fakeFetch(plan: Record<string, "hang" | "fail" | "ok">, asked: string[], aborted: string[]): typeof fetch {
  return (async (url: string, init?: RequestInit) => {
    const host = new URL(url).host;
    asked.push(host);
    const mode = plan[host];
    if (mode === "fail") return new Response("busy", { status: 502 });
    if (mode === "ok") return ok({ elements: [{ type: "node", id: 1, lat: 0, lon: 0 }] });
    return new Promise((_, reject) => init?.signal?.addEventListener("abort", () => { aborted.push(host); reject(Object.assign(new Error("aborted"), { name: "AbortError" })); }));
  }) as typeof fetch;
}

const M = ["https://a.test/api", "https://b.test/api", "https://c.test/api"];

describe("overpass client", () => {
  it("builds a bbox query covering buildings, roads and trees", () => {
    const q = buildOverpassQuery(59.3, 18.0, 400);
    expect(q).toContain("[bbox:");
    expect(q).toContain('way["building"]');
    expect(q).toContain('node["natural"="tree"]');
  });

  it("hedges: a slow mirror doesn't block, a failing one is skipped, the winner aborts the rest", async () => {
    const asked: string[] = [], aborted: string[] = [];
    const cache = new MemoryCache();
    const r = await fetchOverpass(59.3, 18.0, 400, { mirrors: M, hedgeMs: 20, cache, fetchImpl: fakeFetch({ "a.test": "hang", "b.test": "fail", "c.test": "ok" }, asked, aborted) });
    expect(r.host).toBe("c.test");
    expect(r.data.elements).toHaveLength(1);
    expect(aborted).toContain("a.test");
    expect(await cache.get(overpassCacheKey(59.3, 18.0, 400))).toBeDefined();
  });

  it("serves from cache without any request", async () => {
    const asked: string[] = [];
    const cache = new MemoryCache();
    await cache.set(overpassCacheKey(1, 2, 400), JSON.stringify({ elements: [] }));
    const r = await fetchOverpass(1, 2, 400, { mirrors: M, cache, fetchImpl: fakeFetch({}, asked, []) });
    expect(r.fromCache).toBe(true);
    expect(asked).toEqual([]);
  });

  it("gives a readable error when every mirror fails", async () => {
    const asked: string[] = [];
    await expect(fetchOverpass(1, 2, 400, { mirrors: M, hedgeMs: 10, fetchImpl: fakeFetch({ "a.test": "fail", "b.test": "fail", "c.test": "fail" }, asked, []) }))
      .rejects.toThrow(/busy/);
    expect(asked.length).toBe(6); // two rounds
  }, 10_000);
});
