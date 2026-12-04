// Full-page screenshot of a playtest report (dev check).
import { chromium } from "@playwright/test";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const file = resolve(process.argv[2] ?? "playtest-report/night/index.html");
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
await p.goto(pathToFileURL(file).href);
await p.screenshot({ path: process.argv[3] ?? "test-results/screenshots/report.png", fullPage: true });
await b.close();
