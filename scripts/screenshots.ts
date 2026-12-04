// Screenshots for art review: the character lineup and every fixture (play + overview) with full effects.
//   npm run build && npx vite preview --port 4174 &   then   npx tsx scripts/screenshots.ts [outDir] [baseUrl]
// Uses the real GPU (ANGLE/D3D11 on Windows) – software GL in plain headless is too slow for the effect passes.
import { chromium } from "@playwright/test";
import { mkdirSync, readdirSync } from "node:fs";

const out = process.argv[2] ?? "docs/screenshots/g-after";
const base = process.argv[3] ?? "http://localhost:4174/";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ["--use-angle=d3d11", "--ignore-gpu-blocklist", "--enable-gpu"] });
const page = await browser.newPage({ viewport: { width: 1400, height: 800 } });

await page.goto(base + "lineup.html");
await page.waitForFunction(() => (window as unknown as { __lineupReady?: boolean }).__lineupReady);
await page.waitForTimeout(800);
await page.screenshot({ path: `${out}/lineup.png` });
console.log("lineup");

const only = process.argv[4];
for (const name of readdirSync("fixtures").filter((f) => f.endsWith(".json")).map((f) => f.replace(/\.json$/, "")).sort()) {
  if (only && name !== only) continue;
  await page.goto(base + "?fx=high&terrain=on");
  await page.getByText("Dev menu").click();
  await page.locator(`[data-fixture="${name}"]`).click();
  await page.waitForFunction(() => (window as unknown as { __zcz: { state: string } }).__zcz.state === "playing", null, { timeout: 60_000 });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${out}/${name}-play.png` });
  // close-up of the squad with a drone and a brute next to them (character scale check)
  await page.evaluate(() => {
    type Z = { squad(): { members: { x: number; z: number }[] }; aliens(): { list: { kind: string }[] };
      placeAlien(i: number, x: number, z: number, facing: number): void; setCameraDistance(d: number): void };
    const z = (window as unknown as { __zcz: Z }).__zcz;
    const m = z.squad().members[0]!, list = z.aliens().list;
    const drone = list.findIndex((a) => a.kind !== "brute"), brute = list.findIndex((a) => a.kind === "brute");
    if (drone >= 0) z.placeAlien(drone, m.x + 3, m.z + 2.5, Math.PI);
    if (brute >= 0) z.placeAlien(brute, m.x - 3.5, m.z + 3, Math.PI);
    z.setCameraDistance(20);
  });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/${name}-closeup.png` });
  await page.evaluate(() => { const z = (window as unknown as { __zcz: { teleport(x: number, z: number): void; setCameraDistance(d: number): void } }).__zcz; z.teleport(0, 0); z.setCameraDistance(330); });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/${name}-overview.png` });
  console.log(name);
}
await browser.close();
