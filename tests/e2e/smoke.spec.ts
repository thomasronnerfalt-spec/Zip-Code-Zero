import { expect, test, type Page } from "@playwright/test";
import { readdirSync } from "node:fs";

const fixtures = readdirSync("fixtures").filter((f) => f.endsWith(".json")).map((f) => f.replace(/\.json$/, "")).sort();

function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

test("start screen shows search, featured places and attribution", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("./");
  await expect(page.getByRole("heading", { name: /NOT ON MY STREET/ })).toBeVisible();
  await expect(page.getByPlaceholder("Enter your street or any place")).toBeVisible();
  await expect(page.getByRole("button", { name: /Eiffel/ })).toBeVisible();
  await expect(page.getByText("OpenStreetMap contributors").first()).toBeVisible();
  expect(errors).toEqual([]);
});

for (const name of fixtures) {
  test(`fixture ${name} loads, renders and runs`, async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto("./");
    await page.getByText("Dev menu").click();
    await page.locator(`[data-fixture="${name}"]`).click();
    await page.waitForFunction(() => window.__zcz?.state === "playing", null, { timeout: 30_000 });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `test-results/screenshots/${name}-play.png` });

    // walk toward the objective for a bit (exercises collision + building fade)
    await page.keyboard.down("KeyW");
    await page.waitForTimeout(1500);
    await page.keyboard.up("KeyW");

    // overview shot for eyeballing the whole level
    await page.evaluate(() => { window.__zcz.teleport?.(0, 0); window.__zcz.setCameraDistance?.(330); });
    await page.waitForTimeout(800);
    await page.screenshot({ path: `test-results/screenshots/${name}-overview.png` });

    const info = await page.evaluate(() => ({ fps: window.__zcz.fps, level: window.__zcz.level }));
    console.log(name, JSON.stringify({ fps: Math.round(info.fps), drawCalls: info.level?.drawCalls, tris: info.level?.triangles, gen: info.level?.stats.timingsMs.total }));
    // Headless CI uses software GL – keep the bar low; the real 60 fps target is checked on hardware.
    expect(info.fps).toBeGreaterThan(3);
    expect(errors).toEqual([]);
  });
}

test("right-drag orbits the camera and the minimap is shown", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("./");
  await page.getByText("Dev menu").click();
  await page.locator(`[data-fixture="real-stockholm-gamla-stan"]`).click();
  await page.waitForFunction(() => window.__zcz?.state === "playing", null, { timeout: 30_000 });
  await expect(page.locator(".minimap canvas")).toBeVisible();
  const before = await page.evaluate(() => window.__zcz.cameraYaw!());
  await page.mouse.move(600, 360);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(760, 330, { steps: 8 });
  await page.mouse.up({ button: "right" });
  await page.waitForTimeout(400);
  const after = await page.evaluate(() => window.__zcz.cameraYaw!());
  expect(Math.abs(after - before)).toBeGreaterThan(0.5);
  await page.screenshot({ path: "test-results/screenshots/orbit-minimap.png" });
  expect(errors).toEqual([]);
});
