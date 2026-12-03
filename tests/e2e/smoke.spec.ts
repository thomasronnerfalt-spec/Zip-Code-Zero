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

test("M4 squad: switch, crouch, follow/hold, shoot an alien", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("./");
  await page.getByText("Dev menu").click();
  await page.locator(`[data-fixture="city-block"]`).click();
  await page.waitForFunction(() => window.__zcz?.state === "playing", null, { timeout: 30_000 });
  await expect(page.locator(".sq-card")).toHaveCount(3);
  await expect(page.locator(".sq-card.active")).toContainText("Hawk");

  // walk: followers come along
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(2000);
  await page.keyboard.up("KeyW");
  await page.waitForTimeout(1500);
  let s = (await page.evaluate(() => window.__zcz.squad!()))!;
  for (const m of s.members.slice(1)) expect(Math.hypot(m.x - s.members[0]!.x, m.z - s.members[0]!.z)).toBeLessThan(6);

  // switch + crouch + hold
  await page.keyboard.press("Tab");
  await expect(page.locator(".sq-card.active")).toContainText("Brick");
  await page.keyboard.press("Digit3");
  await expect(page.locator(".sq-card.active")).toContainText("Ghost");
  await page.keyboard.press("KeyC");
  await expect(page.locator(".sq-card.active")).toContainText("CROUCHED");
  await page.keyboard.press("KeyH");
  await expect(page.locator(".sq-mode")).toContainText("HOLD");
  await page.keyboard.press("KeyH");
  await page.keyboard.press("KeyC");
  await page.keyboard.press("Digit1");

  // shoot the nearest alien with Hawk from 8 m away
  const target = (await page.evaluate(() => window.__zcz.aliens!().nearest))!;
  const before = await page.evaluate(() => window.__zcz.aliens!().alive);
  await page.evaluate((t) => window.__zcz.teleport!(t.x, t.z + 8), target);
  await page.waitForTimeout(300);
  await page.evaluate((t) => window.__zcz.fireAt!(t), target);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: "test-results/screenshots/m4-firefight.png" });
  await page.evaluate(() => window.__zcz.fireAt!(null));
  const after = await page.evaluate(() => window.__zcz.aliens!().alive);
  expect(after).toBeLessThan(before);
  s = (await page.evaluate(() => window.__zcz.squad!()))!;
  expect(s.members[0]!.mag).toBeLessThan(5);

  // health: a downed member shows as DOWN and is skipped when switching
  await page.evaluate(() => window.__zcz.damage!(1, 200));
  await expect(page.locator(".sq-card.dead")).toContainText("DOWN");
  await page.keyboard.press("Tab");
  await expect(page.locator(".sq-card.active")).toContainText("Ghost");
  await page.waitForTimeout(500);
  await page.screenshot({ path: "test-results/screenshots/m4-squad.png" });
  expect(errors).toEqual([]);
});
