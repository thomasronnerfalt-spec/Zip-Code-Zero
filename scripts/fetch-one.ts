// Fetch one real Overpass response into fixtures/. Usage: npx tsx scripts/fetch-one.ts <name> <lat> <lon>
import { writeFileSync } from "node:fs";
import { fetchOverpass } from "../src/mapgen/net/overpass";
import { trimOsm } from "../src/mapgen/trim";
const [name, lat, lon] = process.argv.slice(2);
const { data: raw } = await fetchOverpass(Number(lat), Number(lon), 400, { headers: { "User-Agent": "zip-code-zero-fixtures/0.1 (game dev test data)" }, onStatus: console.log });
const data = trimOsm(raw, Number(lat), Number(lon), 400);
writeFileSync(`fixtures/${name}.json`, JSON.stringify({ meta: { lat: Number(lat), lon: Number(lon), sizeM: 400, fetched: new Date().toISOString().slice(0, 10) }, ...data }));
console.log(name, data.elements.length, "elements");
