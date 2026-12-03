// Map tiles for the globe and the dive. Behind an interface so we can swap OSM (dev) for a commercial or
// self-hosted provider before launch, and use generated tiles in tests / offline.

export interface TileProvider {
  readonly id: string;
  readonly maxZoom: number;
  /** Text + link shown on screen while these tiles are visible. */
  readonly attribution: { text: string; url: string };
  /** Resolves to a 256×256 image, or rejects. */
  load(z: number, x: number, y: number): Promise<CanvasImageSource>;
}

/**
 * OpenStreetMap's standard tiles. Tile usage policy: https://operations.osmfoundation.org/policies/tiles/ –
 * fine for development and light use: the browser sends its normal referer/user agent and caches tiles (we never
 * send no-cache headers), we only load what the dive shows (~80 tiles) with at most 4 requests at a time, and the
 * attribution is always on screen. Switch providers before any heavy public traffic.
 */
export const osmTiles: TileProvider = {
  id: "osm",
  maxZoom: 19,
  attribution: { text: "© OpenStreetMap contributors", url: "https://www.openstreetmap.org/copyright" },
  load: (z, x, y) => queued(() => loadImage(`https://tile.openstreetmap.org/${z}/${x}/${y}.png`)),
};

/** Generated stand-in tiles (tests, offline, or ?tiles=off): ocean/land blobs from far away, a street grid up close. */
export const generatedTiles: TileProvider = {
  id: "generated",
  maxZoom: 19,
  attribution: { text: "© OpenStreetMap contributors", url: "https://www.openstreetmap.org/copyright" },
  load: (z, x, y) => Promise.resolve(drawTile(z, x, y)),
};

export function pickTileProvider(): TileProvider {
  const q = new URLSearchParams(location.search).get("tiles");
  if (q === "osm") return osmTiles;
  return q === "off" || navigator.webdriver ? generatedTiles : osmTiles;
}

// ---------------------------------------------------------------- helpers
const MAX_PARALLEL = 4;
let active = 0;
const waiting: (() => void)[] = [];
const cache = new Map<string, Promise<CanvasImageSource>>();

function queued(job: () => Promise<CanvasImageSource>): Promise<CanvasImageSource> {
  return new Promise((resolve, reject) => {
    const run = () => {
      active++;
      job().then(resolve, reject).finally(() => {
        active--;
        waiting.shift()?.();
      });
    };
    if (active < MAX_PARALLEL) run();
    else waiting.push(run);
  });
}

function loadImage(url: string): Promise<CanvasImageSource> {
  const hit = cache.get(url);
  if (hit) return hit;
  const p = new Promise<CanvasImageSource>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => { cache.delete(url); reject(new Error(`tile failed: ${url}`)); };
    img.src = url;
  });
  cache.set(url, p);
  return p;
}

function hash(a: number, b: number, c: number) {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function drawTile(z: number, x: number, y: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  if (z <= 6) {
    // far away: blue ocean with a few soft "continents"
    g.fillStyle = "#aad3df";
    g.fillRect(0, 0, 256, 256);
    g.fillStyle = "#e9e5d6";
    for (let i = 0; i < 6; i++) {
      if (hash(x, y, z * 10 + i) < 0.45) continue;
      g.beginPath();
      g.arc(hash(x, i, z) * 256, hash(i, y, z) * 256, 30 + hash(x + i, y, z) * 70, 0, Math.PI * 2);
      g.fill();
    }
    return c;
  }
  // close up: land with a street grid that gets denser with zoom
  g.fillStyle = "#f2efe9";
  g.fillRect(0, 0, 256, 256);
  if (hash(x, y, z) < 0.25) { g.fillStyle = "#cdebb0"; g.fillRect(40, 60, 120, 90); }
  g.strokeStyle = "#ffffff";
  g.lineWidth = z > 14 ? 10 : 4;
  const n = z > 14 ? 3 : 5;
  for (let i = 0; i <= n; i++) {
    const o = (i / n) * 256 + (hash(x, y, i) - 0.5) * 20;
    g.beginPath(); g.moveTo(o, 0); g.lineTo(o, 256); g.stroke();
    g.beginPath(); g.moveTo(0, o); g.lineTo(256, o); g.stroke();
  }
  return c;
}
