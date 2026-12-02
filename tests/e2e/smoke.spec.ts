import { expect, test } from "@playwright/test";

test("start screen → test range renders without errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto("./");
  await expect(page.getByRole("heading", { name: /REAL XCOM/ })).toBeVisible();
  await expect(page.getByText("OpenStreetMap contributors").first()).toBeVisible();

  await page.getByRole("button", { name: /Test range/ }).click();
  await page.waitForFunction(() => window.__zcz?.state === "playing");

  // Move a bit and rotate the camera to exercise input.
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(600);
  await page.keyboard.up("KeyW");
  await page.keyboard.press("KeyE");
  await page.waitForTimeout(1500);

  await page.screenshot({ path: "test-results/screenshots/test-range.png" });

  const fps = await page.evaluate(() => window.__zcz.fps);
  // Headless CI GPUs are slow/software – keep the bar low; real target is 60.
  expect(fps).toBeGreaterThan(5);
  expect(errors).toEqual([]);
});
