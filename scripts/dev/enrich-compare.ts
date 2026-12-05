// Plain vs enriched (realism-pipeline) screenshots of the same level and camera, for the pilot report.
// Usage: start `npx vite --port 5199`, then
//   npx tsx scripts/dev/enrich-compare.ts <pipeline docs/v1 dir> <report dir> ["Place,Place"]
// The enrichment tiles are served from disk (routed), so the comparison works before anything is published.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { loadOsm } from "../lib/places";

const [dataDir = "../realism-pipeline/docs/v1", reportDir = "../realism-pipeline/docs/report", only] = process.argv.slice(2);
const PLACES_ALL = [
  { name: "Jordaan", lat: 52.3740, lon: 4.8820 },
  { name: "Herengracht", lat: 52.3700, lon: 4.8890 },
  { name: "Westerkerk", lat: 52.3752, lon: 4.8840 },
  { name: "Utrecht Dom", lat: 52.0907, lon: 5.1214 },
  { name: "Oudegracht", lat: 52.0880, lon: 5.1190 },
  { name: "Södermalm", lat: 59.3165, lon: 18.0718 },
  { name: "Gamla stan", lat: 59.3251, lon: 18.0706 },
  { name: "Östermalm", lat: 59.3380, lon: 18.0820 },
  { name: "Hammarby Sjöstad", lat: 59.3040, lon: 18.1020 },
  { name: "Danderyd", lat: 59.4029, lon: 18.0267 },
  { name: "Tensta", lat: 59.3940, lon: 17.9020 },
];
const PLACES = only ? PLACES_ALL.filter((p) => only.split(",").includes(p.name)) : PLACES_ALL;
mkdirSync(join(reportDir, "img"), { recursive: true });
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const rows: { name: string; file: string; enriched: number; buildings: number; green?: number }[] = [];
for (const p of PLACES) {
  let osm;
  try { osm = await loadOsm(p, 400, ".cache", 15); } catch (e) { console.log("skip", p.name, (e as Error).message.slice(0, 80)); continue; }
  const file = p.name.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z]+/g, "-");
  let enriched = 0, buildings = 0, green: number | undefined;
  for (const mode of ["plain", "enriched"] as const) {
    const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
    page.on("pageerror", (e) => console.log("pageerror", p.name, e.message));
    await page.route(/interpreter/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(osm) }));
    await page.route(/^https:\/\/enrich\.test\//, (r) => {
      const f = join(dataDir, new URL(r.request().url()).pathname.replace(/^\/v1\//, ""));
      return existsSync(f) ? r.fulfill({ status: 200, contentType: "application/json", body: readFileSync(f, "utf8") }) : r.fulfill({ status: 404, body: "" });
    });
    const q = `lat=${p.lat}&lon=${p.lon}&size=400&seed=2&mission=beacon&name=${encodeURIComponent(p.name)}&enrichBase=${encodeURIComponent("https://enrich.test/v1/")}${mode === "plain" ? "&enrich=0" : ""}`;
    await page.goto(`http://localhost:5199/?${q}`);
    await page.waitForFunction(() => (window as any).__zcz?.state === "playing", null, { timeout: 90_000 });
    await page.waitForTimeout(3500);
    const info = await page.evaluate(() => { const z = (window as any).__zcz; z.setCameraDistance(95); return { enriched: z.enriched ?? 0, buildings: z.level?.stats?.counts?.buildings ?? 0, green: z.green as number | undefined }; });
    if (mode === "enriched") { enriched = info.enriched; buildings = info.buildings; green = info.green; }
    await page.waitForTimeout(1500);
    await page.screenshot({ path: join(reportDir, "img", `${file}-${mode}.png`) });
    await page.close();
  }
  rows.push({ name: p.name, file, enriched, buildings, green });
  console.log("shot", p.name, `${enriched}/${buildings} buildings enriched`);
}
await browser.close();
// check images made by the pipeline repo's scripts (flat-check.ts, colour-check.ts)
const CHECKS = [
  { img: "green-check.png", title: "Check: vegetation masks", text: "Per place the sampled aerial image (left) and the cells counted as vegetation (right). Top three: Lantmäteriet 10 m overviews (Danderyd, Tensta, Gamla stan); bottom three: PDOK (Jordaan, Utrecht, Vondelpark)." },
  { img: "colour-check-utrecht.png", title: "Check: roof colours (Utrecht)", text: "Aerial crop with the footprint (cyan); band below: raw median (left third) and the palette colour the game uses (right)." },
  { img: "flat-check-large.png", title: "Check: large roofs classed flat", text: "Top row: nearly pure flats. Rest: flats with 10–30 % sloped area (yellow bar = sloped share × 2). They are flat blocks with small pitched parts." },
  { img: "flat-check-small.png", title: "Check: small roofs classed flat (≤ 250 m²)", text: "Mostly canal houses with a narrow pitched/mansard front and a flat roof behind, so “flat” is the better primitive." },
];
const metrics = existsSync(join(dataDir, "metrics.json")) ? readFileSync(join(dataDir, "metrics.json"), "utf8") : "{}";
writeFileSync(join(reportDir, "index.html"), `<!doctype html><meta charset="utf-8"><title>Realism pilot – plain vs enriched</title>
<style>body{font:15px system-ui;margin:24px;background:#f6f4ef;color:#222}h2{margin-top:32px}.pair{display:flex;gap:10px}.pair figure{margin:0;flex:1}.pair img{width:100%;border-radius:8px}figcaption{font-weight:600;margin:4px 0}pre{background:#fff;padding:12px;border-radius:8px;overflow:auto}td,th{padding:4px 10px;text-align:left}</style>
<h1>Realism pilot – plain vs enriched</h1>
<p>Same level, seed and camera. Left: the game today (OSM + style packs). Right: with realism-pipeline roof shapes, ridge directions and heights (3DBAG) and roof colours from aerial photos (Beeldmateriaal.nl); greenery (ground tint, grass tufts) from aerial photos in both countries. Stockholm has greenery only (see the pipeline's DECISIONS.md). Score each place 1–5 for “looks more like the real place”.</p>
<table><tr><th>Place</th><th>Buildings with real roof data</th><th>Green share</th><th>Score (1–5)</th></tr>${rows.map((r) => `<tr><td>${r.name}</td><td>${r.enriched} / ${r.buildings}</td><td>${r.green ?? "–"}</td><td></td></tr>`).join("")}</table>
${rows.map((r) => `<h2>${r.name}</h2><div class="pair"><figure><figcaption>Plain</figcaption><img src="img/${r.file}-plain.png"></figure><figure><figcaption>Enriched</figcaption><img src="img/${r.file}-enriched.png"></figure></div>`).join("\n")}
${CHECKS.filter((c) => existsSync(join(reportDir, "img", c.img))).map((c) => `<h2>${c.title}</h2><p>${c.text}</p><img src="img/${c.img}" style="max-width:100%;border-radius:8px">`).join("\n")}
<h2>Pipeline metrics</h2><pre>${metrics.replace(/[<>&]/g, "")}</pre>
<p><small>Map data © OpenStreetMap contributors (ODbL) · 3D building data © 3DBAG by tudelft3d and 3DGI (CC BY 4.0) · Aerial photos © Beeldmateriaal.nl (CC BY 4.0) · Aerial photos © Lantmäteriet (CC BY 4.0)</small></p>`);
console.log("report →", join(reportDir, "index.html"));
