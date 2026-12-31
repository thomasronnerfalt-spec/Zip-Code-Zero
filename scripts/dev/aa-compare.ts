// Side-by-side before/after sheets from scripts/dev/aa-shots.ts output (test-results/aa/<label>/).
// Usage: npx tsx scripts/dev/aa-compare.ts [before] [after]
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";

const [a = "before", b = "after"] = process.argv.slice(2);
const dir = resolve("test-results/aa");
const places = ["sodermalm", "gamla-stan", "ostermalm", "hammarby-sjostad", "danderyd", "tensta"];
const img = (label: string, f: string) => { const p = join(dir, label, f); return existsSync(p) ? `data:image/png;base64,${readFileSync(p).toString("base64")}` : ""; };
const browser = await chromium.launch();
for (const view of ["wide", "close"]) {
  const rows = places.map((p) => `<tr><td class="n">${p}</td><td><img src="${img(a, `${p}-${view}.png`)}"></td><td><img src="${img(b, `${p}-${view}.png`)}"></td></tr>`).join("");
  const page = await browser.newPage({ viewport: { width: 1400, height: 800 } });
  await page.setContent(`<style>body{margin:0;font:16px system-ui;background:#1e2126;color:#eee}table{border-spacing:6px}img{width:640px;display:block;border-radius:6px}.n{writing-mode:vertical-rl;transform:rotate(180deg);font-weight:600}th{font-size:20px}</style>
<table><tr><th></th><th>Före</th><th>Efter (AA-passet)</th></tr>${rows}</table>`);
  await page.screenshot({ path: join(dir, `compare-${view}.png`), fullPage: true });
  await page.close();
}
await browser.close();
console.log("→", join(dir, "compare-wide.png"), join(dir, "compare-close.png"));
