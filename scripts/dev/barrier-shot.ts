// Screenshot of the M11 energy barrier at the level edge (dev check). Needs `npx vite --port 5199`.
import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";
const fx = JSON.parse(readFileSync("fixtures/real-stockholm-sodermalm.json", "utf8"));
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await page.route(/interpreter/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(fx) }));
await page.goto(`http://localhost:5199/?lat=${fx.meta.lat}&lon=${fx.meta.lon}&size=400&seed=2&mission=beacon&name=Barrier`);
await page.waitForFunction(() => (window as any).__zcz?.state === "playing", null, { timeout: 90_000 });
await page.waitForTimeout(3500);
await page.evaluate(() => { const z = (window as any).__zcz; const s = z.squad(); z.setCameraDistance(70); return s; });
await page.waitForTimeout(1500);
await page.screenshot({ path: "test-results/screenshots/m11-barrier.png" });
await browser.close();
