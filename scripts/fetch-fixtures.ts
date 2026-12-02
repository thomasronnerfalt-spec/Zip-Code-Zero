// Fetch a few real Overpass responses into fixtures/ (run rarely – respects rate limits).
// Usage: npx tsx scripts/fetch-fixtures.ts
import { writeFileSync } from "node:fs";
import { fetchOverpass } from "../src/mapgen/net/overpass";

const PLACES = [
  { file: "real-stockholm-sodermalm", lat: 59.3165, lon: 18.0718 },
  { file: "real-naperville-suburb", lat: 41.7445, lon: -88.1745 },
  { file: "real-paris-eiffel", lat: 48.8566, lon: 2.2945 },
];

for (const p of PLACES) {
  const t = Date.now();
  const { data } = await fetchOverpass(p.lat, p.lon, 400, {
    headers: { "User-Agent": "zip-code-zero-fixtures/0.1 (game dev test data)" },
    onStatus: (m) => console.log(m),
  });
  const out = { meta: { lat: p.lat, lon: p.lon, sizeM: 400, fetched: new Date().toISOString().slice(0, 10) }, ...data };
  writeFileSync(`fixtures/${p.file}.json`, JSON.stringify(out));
  console.log(`${p.file}: ${data.elements.length} elements in ${Date.now() - t} ms`);
  await new Promise((r) => setTimeout(r, 5000));
}
