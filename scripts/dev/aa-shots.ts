// Fixed Stockholm views for the AA art pass (docs/aa-art-plan.md): the same six places, seed and cameras every time,
// so before/after images line up. Also records a static scene budget per place.
// Usage: start `npx vite --port 5199`, then `npx tsx scripts/dev/aa-shots.ts <label> ["Place,Place"]`
// Output: test-results/aa/<label>/<place>-{play,close,wide}.png + budget.json
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { loadOsm } from "../lib/places";

const [label = "now", only] = process.argv.slice(2);
export const AA_PLACES = [
  { name: "Södermalm", lat: 59.3165, lon: 18.0718 },
  { name: "Gamla stan", lat: 59.3251, lon: 18.0706 },
  { name: "Östermalm", lat: 59.3380, lon: 18.0820 },
  { name: "Hammarby Sjöstad", lat: 59.3040, lon: 18.1020 },
  { name: "Danderyd", lat: 59.4029, lon: 18.0267 },
  { name: "Tensta", lat: 59.3940, lon: 17.9020 },
];
const places = only ? AA_PLACES.filter((p) => only.split(",").includes(p.name)) : AA_PLACES;
const out = join("test-results", "aa", label);
mkdirSync(out, { recursive: true });
// A real GPU when there is one (D3D11 through ANGLE); SwiftShader is far too slow for the full post chain.
const gpu = process.env.AA_GPU !== "0";
const browser = await chromium.launch({ args: gpu ? ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const budget: Record<string, unknown> = {};
for (const p of places) {
  let osm;
  try { osm = await loadOsm(p, 400, ".cache", 15); } catch (e) { console.log("skip", p.name, (e as Error).message.slice(0, 80)); continue; }
  const file = p.name.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z]+/g, "-");
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on("pageerror", (e) => console.log("pageerror", p.name, e.message));
  await page.route(/interpreter/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(osm) }));
  await page.goto(`http://localhost:5199/?lat=${p.lat}&lon=${p.lon}&size=400&seed=2&mission=beacon&fx=high${process.env.AA_MOOD ? `&mood=${process.env.AA_MOOD}` : ""}&name=${encodeURIComponent(p.name)}`);
  await page.waitForFunction(() => (window as any).__zcz?.state === "playing", null, { timeout: 120_000 });
  await page.waitForTimeout(4000);
  await page.screenshot({ path: join(out, `${file}-play.png`) });
  const fps = await page.evaluate(() => (window as any).__zcz.fps as number);
  await page.evaluate(() => { const z = (window as any).__zcz; z.setCameraDistance(26); z.tilt(-160); });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: join(out, `${file}-close.png`) });
  await page.evaluate(() => { const z = (window as any).__zcz; z.tilt(160); z.setCameraDistance(95); });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: join(out, `${file}-wide.png`) });
  // a view of the water and quays, where the level has any
  const ws = await page.evaluate(() => (window as any).__zcz.waterSpot());
  if (ws) {
    await page.evaluate((p) => { const z = (window as any).__zcz; z.teleport(p.x, p.z); z.setCameraDistance(34); z.tilt(-90); }, ws);
    await page.waitForTimeout(1800);
    await page.screenshot({ path: join(out, `${file}-water.png`) });
  }
  const b = await page.evaluate(() => (window as any).__zcz.sceneBudget());
  budget[p.name] = { ...b, fpsAtStart: Math.round(fps) };
  console.log(p.name, budget[p.name]);
  await page.close();
}
await browser.close();
writeFileSync(join(out, "budget.json"), JSON.stringify(budget, null, 2));
console.log("→", out);
