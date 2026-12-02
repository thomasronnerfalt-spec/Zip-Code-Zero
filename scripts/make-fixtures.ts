// Generates the small hand-made OSM fixtures in fixtures/ (Overpass JSON format).
// Shapes are laid out in local meters (x = east, z = south) and converted to lat/lon.
// Usage: npx tsx scripts/make-fixtures.ts
import { writeFileSync } from "node:fs";
import { makeProjection } from "../src/mapgen/project";
import type { OsmElement, Tags, Vec2 } from "../src/mapgen/types";

class Builder {
  els: OsmElement[] = [];
  private nid = 1;
  private wid = 1;
  private rid = 1;
  private proj;
  constructor(readonly lat: number, readonly lon: number) { this.proj = makeProjection(lat, lon); }
  node(p: Vec2, tags?: Tags) {
    const { lat, lon } = this.proj.toLatLon(p[0], p[1]);
    const id = this.nid++;
    this.els.push({ type: "node", id, lat: +lat.toFixed(7), lon: +lon.toFixed(7), ...(tags ? { tags } : {}) });
    return id;
  }
  way(pts: Vec2[], tags?: Tags, closed = false) {
    const ids = pts.map((p) => this.node(p));
    if (closed) ids.push(ids[0]!);
    const id = this.wid++;
    this.els.push({ type: "way", id, nodes: ids, ...(tags ? { tags } : {}) });
    return id;
  }
  poly(pts: Vec2[], tags?: Tags) { return this.way(pts, tags, true); }
  rect(x: number, z: number, w: number, d: number, tags: Tags) {
    return this.poly([[x, z], [x + w, z], [x + w, z + d], [x, z + d]], tags);
  }
  multipolygon(outer: Vec2[], inners: Vec2[][], tags: Tags) {
    const o = this.poly(outer);
    const is = inners.map((r) => this.poly(r));
    this.els.push({
      type: "relation", id: this.rid++,
      members: [{ type: "way", ref: o, role: "outer" }, ...is.map((ref) => ({ type: "way" as const, ref, role: "inner" }))],
      tags: { type: "multipolygon", ...tags },
    });
  }
  write(file: string, name: string) {
    writeFileSync(`fixtures/${file}.json`, JSON.stringify({ meta: { name, lat: this.lat, lon: this.lon, sizeM: 400, handmade: true }, elements: this.els }, null, 0));
    console.log(`${file}: ${this.els.length} elements`);
  }
}

// ---------- 1. City block grid (Stockholm-ish) ----------
{
  const b = new Builder(59.3165, 18.0718);
  const S = 90; // street spacing
  for (let k = -3; k <= 3; k++) {
    const main = k === 0;
    b.way([[-260, k * S], [260, k * S]], { highway: main ? "primary" : "residential", name: `Gata ${k}` });
    b.way([[k * S, -260], [k * S, 260]], { highway: k === 1 ? "secondary" : "residential" });
  }
  // sidewalks along the main street
  b.way([[-260, -8], [260, -8]], { highway: "footway" });
  b.way([[-260, 8], [260, 8]], { highway: "footway" });
  // perimeter blocks: 4 slabs around a courtyard per block
  let n = 0;
  for (let bx = -3; bx < 3; bx++) for (let bz = -3; bz < 3; bz++) {
    const x0 = bx * S + 9, z0 = bz * S + 9, w = S - 18;
    n++;
    if (bx === 0 && bz === -1) { // a plaza block with a church
      b.rect(x0, z0, w, w, { place: "square", name: "Torget" });
      b.rect(x0 + 20, z0 + 15, 18, 30, { building: "church", "building:levels": "3", height: "22" });
      continue;
    }
    if (bx === -1 && bz === 0) { // courtyard building as a multipolygon
      b.multipolygon([[x0, z0], [x0 + w, z0], [x0 + w, z0 + w], [x0, z0 + w]],
        [[[x0 + 14, z0 + 14], [x0 + w - 14, z0 + 14], [x0 + w - 14, z0 + w - 14], [x0 + 14, z0 + w - 14]]],
        { building: "apartments", "building:levels": "6" });
      continue;
    }
    if (bx === 1 && bz === 1) { // parking lot + shop
      b.rect(x0, z0, w, w * 0.6, { amenity: "parking" });
      b.rect(x0 + 5, z0 + w * 0.65, w - 10, w * 0.3, { building: "retail", "building:levels": "1" });
      continue;
    }
    if (bx === -2 && bz === 1) { // small park
      b.rect(x0, z0, w, w, { leisure: "park" });
      for (let t = 0; t < 7; t++) b.node([x0 + 8 + ((t * 23) % (w - 16)), z0 + 8 + ((t * 37) % (w - 16))], { natural: "tree" });
      b.way([[x0, z0 + w / 2], [x0 + w, z0 + w / 2]], { highway: "footway" });
      continue;
    }
    const lv = String(4 + ((n * 3) % 4));
    const d = 13;
    b.rect(x0, z0, w, d, { building: "apartments", "building:levels": lv });
    b.rect(x0, z0 + w - d, w, d, { building: "apartments", "building:levels": lv });
    b.rect(x0, z0 + d + 2, d, w - 2 * d - 4, { building: n % 3 ? "apartments" : "commercial", "building:levels": lv });
    b.rect(x0 + w - d, z0 + d + 2, d, w - 2 * d - 4, { building: "yes" });
    b.rect(x0 + 20, z0 + 26, 8, 6, { building: "shed" }); // courtyard shed
  }
  for (let x = -250; x < 250; x += 15) b.node([x, -12], { natural: "tree" }); // street trees
  b.node([30, -6], { highway: "bus_stop" });
  b.node([-120, 6], { highway: "bus_stop" });
  b.write("city-block", "Fixture: city block");
}

// ---------- 2. Suburb (US-style) ----------
{
  const b = new Builder(41.7508, -88.1535);
  // gently curving streets
  const curve = (z: number) => Array.from({ length: 27 }, (_, i): Vec2 => { const x = -260 + i * 20; return [x, z + Math.sin(x / 70) * 12]; });
  for (const z of [-150, -50, 50, 150]) b.way(curve(z), { highway: "residential" });
  b.way([[0, -260], [0, 260]], { highway: "tertiary" });
  b.way([[-200, -260], [-200, 260]], { highway: "residential" });
  b.way([[200, -260], [200, 260]], { highway: "residential" });
  // houses + driveways + back fences along each street
  let h = 0;
  for (const z of [-150, -50, 50, 150]) {
    for (let x = -240; x < 240; x += 26) {
      if (Math.abs(x) < 14 || Math.abs(Math.abs(x) - 200) < 14) continue;
      for (const side of [-1, 1]) {
        const zc = z + Math.sin(x / 70) * 12 + side * 18;
        h++;
        b.rect(x - 6, zc - 5, 12, 10, { building: h % 7 === 0 ? "detached" : "house", ...(h % 5 === 0 ? { "building:levels": "2" } : {}) });
        if (h % 3 === 0) b.rect(x + 7, zc - 3, 5, 6, { building: "garage" });
        b.way([[x + 9, zc], [x + 9, z + Math.sin(x / 70) * 12 + side * 4]], { highway: "service", service: "driveway" });
        b.way([[x - 13, zc + side * 9], [x + 13, zc + side * 9]], { barrier: "fence" });
        if (h % 2) b.node([x - 9, zc + side * 6], { natural: "tree" });
      }
    }
  }
  // school + park
  b.rect(40, -30, 120, 60, { amenity: "school" });
  b.rect(60, -20, 60, 30, { building: "school", "building:levels": "2" });
  b.rect(-180, 70, 160, 60, { leisure: "park" });
  b.rect(-150, 80, 40, 30, { leisure: "pitch" });
  b.rect(130, 95, 50, 40, { amenity: "parking" });
  b.write("suburb", "Fixture: suburb");
}

// ---------- 3. Park with water ----------
{
  const b = new Builder(59.3326, 18.0649);
  b.rect(-240, -240, 480, 480, { leisure: "park", name: "Fixture park" });
  // lake with an island (multipolygon)
  const lake: Vec2[] = Array.from({ length: 24 }, (_, i) => { const a = (i / 24) * Math.PI * 2; return [-40 + Math.cos(a) * 90, 30 + Math.sin(a) * 60]; });
  const island: Vec2[] = Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * Math.PI * 2; return [-30 + Math.cos(a) * 18, 30 + Math.sin(a) * 12]; });
  b.multipolygon(lake, [island], { natural: "water" });
  b.way([[220, -260], [180, -100], [150, 50], [170, 260]], { waterway: "river", name: "Fixture river" });
  b.way([[150, 0], [210, 0]], { highway: "footway", bridge: "yes" });
  b.rect(-240, -240, 160, 120, { landuse: "forest" });
  b.poly([[-240, 140], [-60, 160], [-80, 240], [-240, 240]], { natural: "wood" });
  // paths
  b.way([[-260, -100], [-120, -60], [-20, -60], [100, -20], [150, 0]], { highway: "footway" });
  b.way([[-40, -260], [-40, -60]], { highway: "path" });
  b.way([[-260, 100], [-140, 110], [-40, 110], [80, 120], [260, 130]], { highway: "footway" });
  b.way([[-260, 260], [260, 230]], { highway: "residential" });
  b.way([[-260, -250], [260, -250]], { highway: "residential" });
  // a café, kiosk and a boathouse
  b.rect(40, -100, 20, 12, { building: "commercial", amenity: "cafe" });
  b.rect(-130, 30, 8, 6, { building: "yes" }); // kiosk by the lake
  b.rect(70, 160, 30, 18, { building: "yes" });
  b.rect(60, 190, 50, 30, { amenity: "parking" });
  b.way([[60, -140], [120, -140], [120, -90]], { natural: "tree_row" });
  b.write("park-water", "Fixture: park with water");
}
