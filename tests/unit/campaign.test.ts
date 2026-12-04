import { describe, expect, it } from "vitest";
import { loadCampaign, newCampaign, playable, recordWin, saveCampaign, status, tileWindow, unlock, unlockChoices } from "../../src/game/campaign";
import { neighbor, parseTileId } from "../../src/mapgen/worldTiles";

const start = () => newCampaign(59.3165, 18.0718, "Södermalm");

describe("M11 campaign", () => {
  it("starts on the home tile, surrounded by alien-held neighbours", () => {
    const s = start();
    expect(status(s, s.home)).toBe("open");
    expect(playable(s, s.home)).toBe(true);
    for (const c of unlockChoices(s, s.home)) expect(c.status).toBe("alien");
  });

  it("a win frees the tile, pays out and spreads the invasion by one tile", () => {
    const s = recordWin(start(), start().home, { rescued: 2, stealthBonus: true });
    expect(status(s, s.home)).toBe("freed");
    expect(s.resources).toBe(15);
    expect(s.recruits).toBe(1);
    expect(s.alien.length).toBe(5);
    expect(recordWin(start(), start().home, { rescued: 2, stealthBonus: true })).toEqual(s); // deterministic
  });

  it("the barrier collapses toward the chosen neighbour only; it becomes playable, others stay locked", () => {
    let s = recordWin(start(), start().home, { rescued: 0, stealthBonus: false });
    const east = neighbor(parseTileId(s.home)!, "E").id, north = neighbor(parseTileId(s.home)!, "N").id;
    expect(playable(s, east)).toBe(false);
    s = unlock(s, s.home, "E");
    expect(status(s, east)).toBe("open");
    expect(playable(s, north)).toBe(false);
    s = recordWin(s, east, { rescued: 0, stealthBonus: false });
    expect(s.freed).toEqual([s.home, east]);
    // can't unlock from a tile that isn't freed, or win on a locked one
    expect(unlock(s, north, "N")).toBe(s);
    expect(recordWin(s, north, { rescued: 0, stealthBonus: false })).toBe(s);
  });

  it("the campaign map window is centred on home", () => {
    const s = start();
    const w = tileWindow(s, 2);
    expect(w.length).toBe(5);
    expect(w[2]![2]!.id).toBe(s.home);
    expect(w[1]![2]!.id).toBe(neighbor(parseTileId(s.home)!, "N").id);
  });

  it("saves to and loads from storage", () => {
    const mem = new Map<string, string>();
    const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
    const s = start();
    saveCampaign(s, store);
    expect(loadCampaign(store)).toEqual(s);
    saveCampaign(null, store);
    expect(loadCampaign(store)).toBeNull();
  });
});
