// Screenshots of the regional style packs on real places (docs/regional-style-packs.md: "validate with Playwright
// screenshots of 3–5 real locations"). OSM data comes from the on-disk Overpass cache (fetched politely once).
// Usage: start `npx vite --port 5199`, then `npx tsx scripts/dev/style-shots.ts`.
import { mkdirSync } from "node:fs";
import { chromium } from "@playwright/test";
import { loadOsm } from "../lib/places";

const ONLY = process.argv[2];
const PLACES_ALL = [
  { name: "Gamla stan", lat: 59.3251, lon: 18.0706, fixture: "real-stockholm-gamla-stan", pack: "nordic-stone-city" },
  { name: "Södermalm", lat: 59.3165, lon: 18.0718, fixture: "real-stockholm-sodermalm", pack: "nordic-stone-city" },
  { name: "Vasastan", lat: 59.3435, lon: 18.0445, pack: "nordic-stone-city" },
  { name: "Djursholm", lat: 59.3985, lon: 18.0866, pack: "nordic-villa" },
  { name: "Enskede", lat: 59.2862, lon: 18.0745, pack: "nordic-villa" },
  { name: "Slagrutevagen", lat: 59.4029, lon: 18.0267, pack: "nordic-villa", spot: { x: 0, z: 0 } },
  { name: "Levittown", lat: 40.7330, lon: -73.5230, pack: "us-suburb" },
  { name: "Pasadena", lat: 34.1585, lon: -118.1270, pack: "us-suburb" },
  { name: "Stoneleigh", lat: 51.3630, lon: -0.2480, pack: "uk-terrace" },
  { name: "Leeds", lat: 53.8105, lon: -1.5150, pack: "uk-terrace" },
  { name: "Sant Cugat", lat: 41.4728, lon: 2.0861, pack: "mediterranean" },
  { name: "Torrelodones", lat: 40.5770, lon: -3.9260, pack: "mediterranean" },
  { name: "Chicago Loop", lat: 41.8810, lon: -87.6290, pack: "us-downtown" },
  { name: "Back Bay", lat: 42.3505, lon: -71.0810, pack: "us-downtown" },
  { name: "Islington", lat: 51.5362, lon: -0.1031, pack: "uk-city" },
  { name: "York", lat: 53.9590, lon: -1.0815, pack: "uk-city" },
  { name: "Eixample", lat: 41.3917, lon: 2.1649, pack: "med-city" },
  { name: "Trastevere", lat: 41.8890, lon: 12.4700, pack: "med-city" },
  { name: "Marais", lat: 48.8590, lon: 2.3610, pack: "euro-city" },
  { name: "Prenzlauer Berg", lat: 52.5390, lon: 13.4130, pack: "german-city" },
  { name: "Norrebro", lat: 55.6930, lon: 12.5530, pack: "danish-city" },
  { name: "Gentofte", lat: 55.7480, lon: 12.5500, pack: "danish-villa" },
  { name: "Jordaan", lat: 52.3740, lon: 4.8820, pack: "dutch-city" },
  { name: "Utrecht", lat: 52.0910, lon: 5.1200, pack: "dutch-city" },
  { name: "Amstelveen", lat: 52.3000, lon: 4.8600, pack: "dutch-villa" },
  { name: "Schwabing", lat: 48.1590, lon: 11.5800, pack: "german-city" },
  { name: "Kleinmachnow", lat: 52.4060, lon: 13.2280, pack: "german-villa" },
];
const PLACES = ONLY ? PLACES_ALL.filter((p) => ONLY.split(",").includes(p.name)) : PLACES_ALL;
const out = "test-results/screenshots/style-packs";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
for (const p of PLACES) {
  let osm;
  try { osm = await loadOsm(p, 400, ".cache", 15); } catch (e) { console.log("skip", p.name, (e as Error).message.slice(0, 80)); continue; }
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on("pageerror", (e) => console.log("pageerror", p.name, e.message));
  await page.route(/interpreter/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(osm) }));
  await page.goto(`http://localhost:5199/?lat=${p.lat}&lon=${p.lon}&size=400&seed=2&mission=beacon&name=${encodeURIComponent(p.name)}`);
  await page.waitForFunction(() => (window as any).__zcz?.state === "playing", null, { timeout: 90_000 });
  await page.waitForTimeout(3500); // let the mission banner fade
  const spot = await page.evaluate(([id, fixed]) => { const z = (window as any).__zcz; const s = fixed ?? z.packSpot(id); if (s) z.teleport(s.x, s.z); return s; }, [p.pack, (p as { spot?: { x: number; z: number } }).spot ?? null] as const);
  console.log(p.name, p.pack, spot);
  await page.waitForTimeout(1200);
  const file = p.name.toLowerCase().replace(/[^a-z]+/g, "-");
  await page.screenshot({ path: `${out}/${file}.png` });
  await page.evaluate(() => (window as any).__zcz.setCameraDistance(62));
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${out}/${file}-wide.png` });
  console.log("shot", p.name);
  await page.close();
}
await browser.close();
