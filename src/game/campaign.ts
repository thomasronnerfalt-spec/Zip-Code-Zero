// M11 (spec §7): neighbouring tiles & a small campaign around the player's own address. Pure state + rules; the UI
// keeps it in localStorage. Tiles are the fixed ~400 m world tiles from mapgen/worldTiles.ts.
//  - The home tile is where the campaign started. Winning a mission on a tile frees it.
//  - After a win the barrier collapses toward ONE neighbour of the player's choice (N/E/S/W) – that tile is
//    generated only when the player goes there.
//  - Each win the invasion also spreads: one more tile near the freed area turns alien-held (deterministic).
//  - Freed tiles give resources; rescue missions sometimes bring a new recruit.
import { neighbor, parseTileId, tileAt, type TileDir, type WorldTile } from "../mapgen/worldTiles";

export const DIRS: readonly TileDir[] = ["N", "E", "S", "W"];

export interface CampaignState {
  version: 1;
  home: string;
  homeName: string;
  freed: string[];
  /** Tiles the invasion has visibly spread to (shown purple on the map; the rest is fog). */
  alien: string[];
  /** Neighbours unlocked by a win (the player's choice) that are not freed yet. */
  open: string[];
  resources: number;
  recruits: number;
  wins: number;
}

export type TileStatus = "freed" | "open" | "alien" | "unknown";

export const CAMPAIGN = {
  resourcesPerTile: 10,
  stealthBonus: 5,
  /** Rescue wins bring a recruit when at least this many neighbours were rescued. */
  recruitRescued: 2,
};

export function newCampaign(lat: number, lon: number, name: string): CampaignState {
  const home = tileAt(lat, lon);
  const ring = DIRS.map((d) => neighbor(home, d).id);
  return { version: 1, home: home.id, homeName: name, freed: [], alien: ring, open: [home.id], resources: 0, recruits: 0, wins: 0 };
}

export function status(s: CampaignState, id: string): TileStatus {
  if (s.freed.includes(id)) return "freed";
  if (s.open.includes(id)) return "open";
  if (s.alien.includes(id)) return "alien";
  return "unknown";
}

/** Can the player start a campaign mission on this tile? (home at the start, or a neighbour they unlocked) */
export const playable = (s: CampaignState, id: string) => s.open.includes(id) || s.freed.includes(id);

/** Neighbours of a tile that a win there can unlock. */
export function unlockChoices(s: CampaignState, id: string): { dir: TileDir; tile: WorldTile; status: TileStatus }[] {
  const t = parseTileId(id);
  if (!t) return [];
  return DIRS.map((dir) => { const n = neighbor(t, dir); return { dir, tile: n, status: status(s, n.id) }; });
}

/** A mission on `id` was won: free it, pay out, spread the invasion by one tile. */
export function recordWin(s: CampaignState, id: string, r: { rescued: number; stealthBonus: boolean }): CampaignState {
  if (!playable(s, id)) return s;
  const fresh = !s.freed.includes(id);
  const n: CampaignState = {
    ...s,
    freed: fresh ? [...s.freed, id] : s.freed,
    open: s.open.filter((x) => x !== id),
    alien: s.alien.filter((x) => x !== id),
    resources: s.resources + (fresh ? CAMPAIGN.resourcesPerTile : 2) + (r.stealthBonus ? CAMPAIGN.stealthBonus : 0),
    recruits: s.recruits + (r.rescued >= CAMPAIGN.recruitRescued ? 1 : 0),
    wins: s.wins + 1,
  };
  return spread(n);
}

/** Collapse the barrier toward one neighbour of a won tile. */
export function unlock(s: CampaignState, from: string, dir: TileDir): CampaignState {
  const t = parseTileId(from);
  if (!t || !s.freed.includes(from)) return s;
  const id = neighbor(t, dir).id;
  if (s.freed.includes(id) || s.open.includes(id)) return s;
  return { ...s, open: [...s.open, id], alien: s.alien.filter((x) => x !== id) };
}

/** The invasion creeps outward: the fogged tile next to the alien/freed area that is nearest home turns alien. */
function spread(s: CampaignState): CampaignState {
  const known = new Set([...s.freed, ...s.alien, ...s.open]);
  const home = parseTileId(s.home)!;
  const cands = new Map<string, number>();
  for (const id of known) {
    const t = parseTileId(id);
    if (!t) continue;
    for (const d of DIRS) {
      const n = neighbor(t, d);
      if (known.has(n.id)) continue;
      const dist = Math.hypot(n.row - home.row, (n.lon - home.lon) / (home.east - home.west));
      cands.set(n.id, dist);
    }
  }
  if (!cands.size) return s;
  // nearest first; ties broken by a stable hash of id + wins so the spread looks organic but replays the same
  const pick = [...cands.entries()].sort((a, b) => a[1] - b[1] || hash(a[0] + s.wins) - hash(b[0] + s.wins))[0]![0];
  return { ...s, alien: [...s.alien, pick] };
}

function hash(str: string) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Tile grid around home for the campaign map: rows north→south, columns west→east. */
export function tileWindow(s: CampaignState, radius = 4): WorldTile[][] {
  const home = parseTileId(s.home)!;
  const rows: WorldTile[][] = [];
  let rowStart = home;
  for (let k = 0; k < radius; k++) rowStart = neighbor(rowStart, "N");
  for (let r = 0; r <= radius * 2; r++) {
    let t = rowStart;
    for (let k = 0; k < radius; k++) t = neighbor(t, "W");
    const row: WorldTile[] = [];
    for (let c = 0; c <= radius * 2; c++) { row.push(t); t = neighbor(t, "E"); }
    rows.push(row);
    rowStart = neighbor(rowStart, "S");
  }
  return rows;
}

const KEY = "zcz.campaign.v1";
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function loadCampaign(store: Store | undefined = globalThis.localStorage): CampaignState | null {
  try {
    const s = JSON.parse(store?.getItem(KEY) ?? "null") as CampaignState | null;
    return s && s.version === 1 && parseTileId(s.home) ? s : null;
  } catch { return null; }
}
export function saveCampaign(s: CampaignState | null, store: Store | undefined = globalThis.localStorage) {
  try { if (s) store?.setItem(KEY, JSON.stringify(s)); else store?.removeItem(KEY); } catch { /* private mode */ }
}
