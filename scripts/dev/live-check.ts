// Live smoke check of the deployed game (GitHub Pages): load a Stockholm level, report state, mood and errors.
import { chromium } from "@playwright/test";
const url = "https://thomasronnerfalt-spec.github.io/Zip-Code-Zero/?lat=59.3165&lon=18.0718&size=400&seed=2&mission=beacon&fx=high&mood=dusk&name=S%C3%B6dermalm";
const browser = await chromium.launch({ args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 160)); });
await page.goto(url);
await page.waitForFunction(() => (window as any).__zcz?.state === "playing", null, { timeout: 180_000 });
await page.waitForTimeout(4000);
await page.evaluate(() => (window as any).__zcz.setCameraDistance(70));
await page.waitForTimeout(1500);
await page.screenshot({ path: "test-results/aa/live-dusk.png" });
console.log(JSON.stringify({ state: await page.evaluate(() => (window as any).__zcz.state), mood: await page.evaluate(() => (window as any).__zcz.mood), fps: await page.evaluate(() => Math.round((window as any).__zcz.fps)), errors }));
await browser.close();
