import { expect, test, type Page } from "@playwright/test";
import { readdirSync, readFileSync } from "node:fs";
import { tilesForLevel } from "../../src/mapgen/enrich";

const fixtures = readdirSync("fixtures").filter((f) => f.endsWith(".json")).map((f) => f.replace(/\.json$/, "")).sort();

// realism enrichment (mapgen/enrich.ts) is fetched from GitHub Pages for real places: tests never hit the network –
// by default it answers with an empty index (= plain level), and the enrichment test below serves its own tile.
const ENRICH = /realism-pipeline[/]v1[/]/;
const json = (body: unknown) => ({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(body) });
test.beforeEach(async ({ page }) => {
  await page.route(ENRICH, (route) => route.fulfill(json({ format: 1, tiles: [] })));
});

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

  // shoot a drone with Hawk from 8 m away (placed on an open stretch, looking away)
  const spot = (await page.evaluate(() => window.__zcz.openSpot!(10)))!;
  expect(spot).not.toBeNull();
  const drone = (await page.evaluate(() => window.__zcz.aliens!().list.find((a) => a.kind === "drone" && a.alive)))!;
  const target = { x: spot.x + spot.dx * 8, z: spot.z + spot.dz * 8 };
  await page.evaluate(([s, t, id, f]) => { window.__zcz.teleport!(s.x, s.z); window.__zcz.placeAlien!(id, t.x, t.z, f); },
    [spot, target, drone.id, Math.atan2(spot.dx, spot.dz)] as const);
  const before = await page.evaluate(() => window.__zcz.aliens!().alive);
  await page.waitForTimeout(300);
  await page.evaluate((t) => window.__zcz.fireAt!(t), target);
  // keep firing until the drone drops (software GL in CI can run at ~20 fps, so no fixed wall-clock wait)
  await expect.poll(() => page.evaluate(() => window.__zcz.aliens!().alive), { timeout: 8000 }).toBeLessThan(before);
  await page.screenshot({ path: "test-results/screenshots/m4-firefight.png" });
  await page.evaluate(() => window.__zcz.fireAt!(null));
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

test("M5 stealth: cones + detection, takedown from behind, distraction, alert status", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("./");
  await page.getByText("Dev menu").click();
  await page.locator(`[data-fixture="city-block"]`).click();
  await page.waitForFunction(() => window.__zcz?.state === "playing", null, { timeout: 30_000 });
  await expect(page.locator(".hud-alert")).toHaveText("HIDDEN");

  const spot = (await page.evaluate(() => window.__zcz.openSpot!(14)))!;
  const drones = (await page.evaluate(() => window.__zcz.aliens!().list.filter((a) => a.kind === "drone" && a.alive)))!;
  const [d1, d2] = [drones[0]!, drones[1]!];
  const face = Math.atan2(spot.dx, spot.dz); // direction along the open stretch

  // 1) Takedown: drone 1.2 m ahead of Hawk, looking away from him.
  await page.keyboard.press("KeyC"); // sneak: crouched
  await page.evaluate(([s, id, f]) => {
    window.__zcz.teleport!(s.x, s.z);
    window.__zcz.placeAlien!(id, s.x + s.dx * 1.3, s.z + s.dz * 1.3, f);
  }, [spot, d1.id, face] as const);
  await page.keyboard.press("KeyH"); // others hold so they don't wander into the drone's view
  await expect(page.locator(".hud-prompt")).toContainText("takedown");
  await page.keyboard.press("KeyF");
  await page.waitForTimeout(400);
  expect((await page.evaluate(() => window.__zcz.stats!()))!.takedowns).toBe(1);

  await page.keyboard.press("KeyC"); // stand up again
  // 2) Detection: a drone 12 m ahead looking straight at the squad → suspicious → ALERT.
  await page.evaluate(([s, id, f]) => window.__zcz.placeAlien!(id, s.x + s.dx * 12, s.z + s.dz * 12, f + Math.PI), [spot, d2.id, face] as const);
  await page.waitForTimeout(700);
  await page.screenshot({ path: "test-results/screenshots/m5-detection.png" });
  // It spots the squad and goes on alert (the others, in a fight now, will likely shoot it right after).
  await page.waitForFunction((id) => window.__zcz.aliens!().list[id]!.state === "alert", d2.id, { timeout: 8000 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: "test-results/screenshots/m5-alert.png" });

  // 3) Distraction throw is counted down on the card.
  await expect(page.locator(".sq-card.active")).toContainText("G×2");
  await page.keyboard.press("KeyG");
  await expect(page.locator(".sq-card.active")).toContainText("G×1");

  // 4) V toggles cones without errors.
  await page.keyboard.press("KeyV");
  await page.keyboard.press("KeyV");
  expect(errors).toEqual([]);
});

test("M6 mission: objective HUD, tactical pause + orders, beacon, extraction, end screen, retry", async ({ page }) => {
  const errors = collectErrors(page);
  page.on("dialog", (d) => d.dismiss()); // clipboard fallback prompt in headless
  await page.goto("./?mission=beacon");
  await page.getByText("Dev menu").click();
  await page.locator(`[data-fixture="city-block"]`).click();
  await page.waitForFunction(() => window.__zcz?.state === "playing", null, { timeout: 30_000 });
  await expect(page.locator(".hud-objective")).toContainText("Disable the alien beacon");
  await expect(page.locator(".hud-compass")).toContainText("BEACON");
  await expect(page.locator(".hud-banner")).toBeVisible();

  // 1) Tactical pause: time stops, a right-click gives a move order, Space resumes and the soldier walks it.
  await page.keyboard.press("Space");
  await expect(page.locator(".hud-pause")).toBeVisible();
  const t0 = (await page.evaluate(() => window.__zcz.mission!()))!.time;
  const spot = (await page.evaluate(() => window.__zcz.openSpot!(10)))!;
  await page.evaluate(([s]) => window.__zcz.orderMove!(1, s.x + s.dx * 8, s.z + s.dz * 8), [spot] as const);
  const box = (await page.locator("#viewport canvas").boundingBox())!;
  await page.mouse.click(box.x + box.width / 2 + 60, box.y + box.height / 2 + 40, { button: "right" });
  await page.waitForTimeout(500);
  const paused = (await page.evaluate(() => window.__zcz.mission!()))!;
  expect(paused.time).toBe(t0);
  expect(paused.paused).toBe(true);
  const snap = (await page.evaluate(() => window.__zcz.squad!()))!;
  expect(snap.members[1]!.orders).toBe(1);
  expect(snap.members[0]!.orders).toBe(1); // the right-click order for the active soldier
  await page.screenshot({ path: "test-results/screenshots/m6-pause.png" });
  await page.keyboard.press("Space");
  await expect(page.locator(".hud-pause")).toBeHidden();
  await page.waitForTimeout(600);
  expect((await page.evaluate(() => window.__zcz.mission!()))!.time).toBeGreaterThan(t0);

  // 2) Beacon: (aliens removed so the test is about the mission flow) hold E for 5 s next to it.
  await page.evaluate(() => window.__zcz.clearAliens!());
  const m = (await page.evaluate(() => window.__zcz.mission!()))!;
  await page.evaluate(([o]) => {
    window.__zcz.teleport!(o.x - 1.5, o.z);
    [0, 1, 2].forEach((i) => window.__zcz.placeSoldier!(i, o.x - 1.5 - i, o.z + 1));
  }, [m.objective] as const);
  await expect(page.locator(".hud-prompt")).toContainText("disable the beacon");
  await page.keyboard.down("KeyE");
  await page.waitForTimeout(2500);
  await page.screenshot({ path: "test-results/screenshots/m6-beacon.png" });
  await page.waitForFunction(() => window.__zcz.mission!()!.phase === "extract", null, { timeout: 8000 });
  await page.keyboard.up("KeyE");
  await expect(page.locator(".hud-objective")).toContainText("extraction");
  await expect(page.locator(".hud-compass")).toContainText("EXTRACTION");

  // 3) Everyone into the zone → success → end screen.
  await page.evaluate(([x]) => {
    window.__zcz.teleport!(x.x, x.z);
    [0, 1, 2].forEach((i) => window.__zcz.placeSoldier!(i, x.x + i - 1, x.z));
  }, [m.extraction] as const);
  await page.waitForFunction(() => window.__zcz.state === "ended", null, { timeout: 8000 });
  await expect(page.locator(".endscreen h2")).toHaveText("Mission complete!");
  await expect(page.locator('[data-stat="survived"]')).toHaveText("3 / 3");
  await page.screenshot({ path: "test-results/screenshots/m6-end.png" });
  const link = await page.evaluate(() => window.__zcz.shareLink!());
  expect(link).toMatch(/lat=.*lon=.*seed=1/);
  await page.getByRole("button", { name: "Copy link" }).click();

  // 4) Retry starts the same level fresh.
  await page.getByRole("button", { name: "Retry" }).click();
  await page.waitForFunction(() => window.__zcz.state === "playing", null, { timeout: 30_000 });
  await expect(page.locator(".endscreen")).toHaveCount(0);
  const again = (await page.evaluate(() => window.__zcz.mission!()))!;
  expect(again.phase).toBe("objective");
  expect(again.type).toBe("beacon");
  expect((await page.evaluate(() => window.__zcz.aliens!()))!.alive).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test("M7 hook: globe start screen, dive into a level, climb back out", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("./");
  await expect(page.getByText("click anywhere on the globe")).toBeVisible();
  expect(await page.evaluate(() => window.__zcz.state)).toBe("start");
  // click the globe (right half of the screen) → "Drop in here" popup with coordinates
  await page.waitForTimeout(500);
  await page.mouse.click(850, 360);
  await expect(page.locator(".drop")).toBeVisible();
  await expect(page.locator(".drop")).toContainText("°");
  await page.screenshot({ path: "test-results/screenshots/m7-globe.png" });
  await page.locator("[data-drop-x]").click();
  await expect(page.locator(".drop")).toBeHidden();

  // dive (fixture data, so no network): record the phases on the way down
  await page.getByText("Dev menu").click();
  await page.locator('[data-fixture="city-block"]').click();
  await page.waitForFunction(() => !!window.__zcz.flight?.(), null, { timeout: 10_000 });
  const phases = new Set<string>();
  for (let i = 0; i < 80; i++) {
    const f = await page.evaluate(() => window.__zcz.flight!());
    if (!f) break;
    phases.add(f.phase);
    if (i === 12) await page.screenshot({ path: "test-results/screenshots/m7-dive.png" });
    await page.waitForTimeout(150);
  }
  await page.waitForFunction(() => window.__zcz.state === "playing", null, { timeout: 30_000 });
  expect([...phases]).toEqual(expect.arrayContaining(["turn", "dive", "land"]));
  await expect(page.locator(".hud-objective")).toBeVisible();

  // Esc: the level sinks, the camera climbs back to the globe and the start panel returns
  await page.keyboard.press("Escape");
  await expect.poll(() => page.evaluate(() => window.__zcz.flight?.()?.kind ?? null)).toBe("ascend");
  await page.waitForFunction(() => window.__zcz.state === "start", null, { timeout: 15_000 });
  await expect(page.getByPlaceholder("Enter your street or any place")).toBeVisible();
  expect(errors).toEqual([]);
});

test("M7 share link opens straight into the level with a short dive", async ({ page }) => {
  const errors = collectErrors(page);
  const fixture = JSON.parse(readFileSync("fixtures/real-stockholm-gamla-stan.json", "utf8"));
  await page.route(/interpreter/, (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(fixture) }));
  await page.goto(`./?lat=${fixture.meta.lat}&lon=${fixture.meta.lon}&size=400&seed=3&name=Gamla%20stan`);
  await expect.poll(() => page.evaluate(() => window.__zcz.flight?.()?.kind ?? null)).toBe("short");
  await page.waitForFunction(() => window.__zcz.state === "playing", null, { timeout: 30_000 });
  await expect(page.locator(".hud-title")).toHaveText("Gamla stan");
  const link = await page.evaluate(() => window.__zcz.shareLink!());
  expect(link).toContain("seed=3");
  expect(page.url()).toContain("lat=");
  expect(errors).toEqual([]);
});

test("realism enrichment: real roof data is used for a real place and credited in the HUD", async ({ page }) => {
  const errors = collectErrors(page);
  const fixture = JSON.parse(readFileSync("fixtures/real-stockholm-gamla-stan.json", "utf8"));
  const tile = tilesForLevel(fixture.meta.lat, fixture.meta.lon, 400)[0]!;
  const buildings = Object.fromEntries((fixture.elements as { type: string; id: number; tags?: Record<string, string> }[])
    .filter((e) => e.type === "way" && e.tags?.building).map((e) => [`w${e.id}`, { roofShape: "gabled", ridgeDir: 0, eaveHeightM: 12, ridgeHeightM: 16, confidence: 0.9 }]));
  await page.unroute(ENRICH);
  await page.route(ENRICH, (route) => route.fulfill(json(route.request().url().endsWith("index.json")
    ? { format: 1, tiles: [tile] }
    : { format: 1, tile, attribution: ["3D building data © 3DBAG by tudelft3d and 3DGI (CC BY 4.0)"], buildings })));
  await page.route(/interpreter/, (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(fixture) }));
  await page.goto(`./?lat=${fixture.meta.lat}&lon=${fixture.meta.lon}&size=400&seed=3&name=Gamla%20stan`);
  await page.waitForFunction(() => window.__zcz.state === "playing", null, { timeout: 30_000 });
  expect(await page.evaluate(() => window.__zcz.enriched ?? 0)).toBeGreaterThan(20);
  await expect(page.locator(".hud footer")).toContainText("3DBAG");
  expect(errors).toEqual([]);
});

test("M9 audio: unlocks on first input, music layers start, game sounds play, M mutes", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("./");
  expect((await page.evaluate(() => window.__zcz.audio!()))!.state).toBe("none"); // nothing before a gesture
  await page.getByText("Dev menu").click(); // first user gesture unlocks audio
  await expect.poll(() => page.evaluate(() => window.__zcz.audio!().state)).toBe("running");
  await expect.poll(() => page.evaluate(() => window.__zcz.audio!().musicLayers), { timeout: 10_000 }).toBe(4);
  await page.locator('[data-fixture="city-block"]').click();
  await page.waitForFunction(() => window.__zcz.state === "playing", null, { timeout: 30_000 });
  const before = (await page.evaluate(() => window.__zcz.audio!()))!.played;
  const spot = (await page.evaluate(() => window.__zcz.openSpot!(10)))!;
  await page.evaluate(([s]) => window.__zcz.fireAt!({ x: s.x + s.dx * 8, z: s.z + s.dz * 8 }), [spot] as const);
  await page.waitForTimeout(800);
  await page.evaluate(() => window.__zcz.fireAt!(null));
  expect((await page.evaluate(() => window.__zcz.audio!()))!.played).toBeGreaterThan(before);
  // volume panel + mute
  await page.locator(".audio-btn").click();
  await expect(page.locator(".audio-panel")).toBeVisible();
  await page.keyboard.press("KeyM");
  expect((await page.evaluate(() => window.__zcz.audio!()))!.muted).toBe(true);
  await expect(page.locator("[data-mute]")).toBeChecked();
  await page.keyboard.press("KeyM");
  expect((await page.evaluate(() => window.__zcz.audio!()))!.muted).toBe(false);
  await page.screenshot({ path: "test-results/screenshots/m9-audio.png" });
  expect(errors).toEqual([]);
});

test("M8 bridges: walk up onto a raised deck; low camera angle; Brick is Assault", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("./");
  await page.getByText("Dev menu").click();
  await page.locator('[data-fixture="real-stockholm-sodermalm"]').click();
  await page.waitForFunction(() => window.__zcz.state === "playing", null, { timeout: 30_000 });
  await expect(page.locator(".squad").getByText("Assault").first()).toBeVisible();
  await expect(page.locator(".squad").getByText("RK-7 Rowhouse rifle")).toBeVisible();
  expect((await page.evaluate(() => window.__zcz.aliens!())).total).toBeGreaterThanOrEqual(8);
  const bridges = await page.evaluate(() => window.__zcz.bridges!());
  const high = bridges.sort((a, b) => b.deckM - a.deckM)[0]!;
  expect(high.deckM).toBeGreaterThan(1);
  const a = high.line[0]!, b = high.line[high.line.length - 1]!;
  const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as const;
  // stand at one end, walk to the middle along the deck
  await page.evaluate(([x, z]) => { window.__zcz.clearAliens!(); window.__zcz.placeSoldier!(0, x, z); }, a);
  await page.evaluate(([x, z]) => window.__zcz.orderMove!(0, x, z), mid);
  await expect.poll(() => page.evaluate(() => window.__zcz.soldierY!(0)), { timeout: 15_000 }).toBeGreaterThan(high.deckM * 0.6);
  await page.screenshot({ path: "test-results/screenshots/m8-bridge.png" });
  await page.evaluate(() => window.__zcz.tilt!(-400)); // as low as it goes
  await page.waitForTimeout(600);
  await page.screenshot({ path: "test-results/screenshots/m8-low-camera.png" });
  expect(errors).toEqual([]);
});

test("G lineup page renders the new characters for review", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("./lineup.html");
  await page.waitForFunction(() => (window as unknown as { __lineupReady?: boolean }).__lineupReady);
  await expect(page.getByText("Brick · Assault · RK-7 Rowhouse")).toBeVisible();
  await page.screenshot({ path: "test-results/screenshots/g-lineup.png" });
  expect(errors).toEqual([]);
});

test("Difficulty: the start screen picker is used, remembered and shared", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("./");
  await expect(page.locator("select[name=difficulty]")).toHaveValue("normal");
  await page.locator("select[name=difficulty]").selectOption("hard");
  await page.getByText("Dev menu").click();
  await page.locator(`[data-fixture="suburb"]`).click();
  await page.waitForFunction(() => window.__zcz?.state === "playing", null, { timeout: 30_000 });
  expect(await page.evaluate(() => window.__zcz.difficulty)).toBe("hard");
  expect(await page.evaluate(() => window.__zcz.shareLink!())).toContain("diff=hard");
  await page.goto("./");
  await expect(page.locator("select[name=difficulty]")).toHaveValue("hard"); // remembered
  expect(errors).toEqual([]);
});

test("M10 missions: the picker starts each mission type with its own objects and objective", async ({ page }) => {
  test.setTimeout(120_000); // four level loads in a row on software GL
  const errors = collectErrors(page);
  const seen: Record<string, string> = {};
  for (const type of ["rescue", "spire", "hold", "steal"]) {
    await page.goto("./");
    await page.locator("select[name=mission]").selectOption(type);
    await page.getByText("Dev menu").click();
    await page.locator(`[data-fixture="suburb"]`).click();
    await page.waitForFunction(() => window.__zcz?.state === "playing", null, { timeout: 30_000 });
    const m = (await page.evaluate(() => window.__zcz.mission!()))!;
    expect(m.type).toBe(type);
    seen[type] = (await page.locator(".hud-objective").textContent()) ?? "";
    if (type === "rescue") expect(m.pods.length).toBe(3);
    const at = type === "rescue" ? m.pods[0]! : m.objective;
    await page.evaluate((p) => { window.__zcz.teleport?.(p.x - 7, p.z + 3); window.__zcz.setCameraDistance?.(28); }, at);
    await page.waitForTimeout(800);
    await page.screenshot({ path: `test-results/screenshots/m10-${type}.png` });
    expect(await page.evaluate(() => window.__zcz.shareLink!())).toContain(`mission=${type}`);
  }
  expect(seen.rescue).toMatch(/Free the trapped neighbors/);
  expect(seen.spire).toMatch(/spire/i);
  expect(seen.hold).toMatch(/Reach the marked position/);
  expect(seen.steal).toMatch(/device/);
  expect(errors).toEqual([]);
});

test("M11 campaign: first real place becomes home, a win frees it and unlocks the chosen neighbour; map shows it", async ({ page }) => {
  const errors = collectErrors(page);
  const fixture = JSON.parse(readFileSync("fixtures/real-stockholm-sodermalm.json", "utf8"));
  await page.route(/interpreter/, (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(fixture) }));
  await page.goto(`./?lat=${fixture.meta.lat}&lon=${fixture.meta.lon}&size=400&seed=2&mission=beacon&name=S%C3%B6dermalm`);
  await page.waitForFunction(() => window.__zcz.state === "playing", null, { timeout: 30_000 });
  const c0 = await page.evaluate(() => window.__zcz.campaign!());
  expect(c0.state?.home).toBe(c0.here);
  expect(c0.tile).toBe(c0.here);
  await page.evaluate(() => window.__zcz.forceWin!());
  await page.waitForFunction(() => window.__zcz.state === "ended", null, { timeout: 8000 });
  await expect(page.locator(".campaign-pick")).toContainText("Tile freed");
  await page.screenshot({ path: "test-results/screenshots/m11-end.png" });
  const c1 = await page.evaluate(() => window.__zcz.campaign!());
  expect(c1.state!.freed).toEqual([c0.here]);
  // bring down the east barrier: the east tile is unlocked and we fly there (its map is not mocked here)
  await page.locator("[data-dir=E]").click();
  await page.waitForFunction(() => window.__zcz.state !== "ended", null, { timeout: 10_000 });
  const c2 = await page.evaluate(() => window.__zcz.campaign!());
  expect(c2.state!.open.length).toBe(1);
  expect(c2.state!.open[0]).not.toBe(c0.here);
  // the map from the start screen (campaign is kept in localStorage)
  await page.goto("./");
  await page.waitForFunction(() => window.__zcz.state === "start", null, { timeout: 15_000 });
  await page.locator("[data-campaign]").click();
  await expect(page.locator(".campaign .tile.freed")).toHaveCount(1);
  await expect(page.locator(".campaign .tile.open")).toHaveCount(1);
  await page.screenshot({ path: "test-results/screenshots/m11-map.png" });
  expect(errors).toEqual([]);
});

test("Shift runs: holding Shift + W covers clearly more ground than W alone", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("./");
  await page.getByText("Dev menu").click();
  await page.locator(`[data-fixture="city-block"]`).click();
  await page.waitForFunction(() => window.__zcz?.state === "playing", null, { timeout: 30_000 });
  await page.evaluate(() => window.__zcz.clearAliens!());
  const walk = async (shift: boolean) => {
    const spot = (await page.evaluate(() => window.__zcz.openSpot!(14)))!;
    await page.evaluate((p) => window.__zcz.teleport!(p.x, p.z), spot);
    // face the open stretch: W = camera forward, so read the leader's movement direction instead of assuming it
    const a = (await page.evaluate(() => window.__zcz.squad!()))!.members[0]!;
    if (shift) await page.keyboard.down("Shift");
    await page.keyboard.down("KeyW");
    await page.waitForTimeout(1000);
    await page.keyboard.up("KeyW");
    if (shift) await page.keyboard.up("Shift");
    const b = (await page.evaluate(() => window.__zcz.squad!()))!.members[0]!;
    return Math.hypot(b.x - a.x, b.z - a.z);
  };
  const w = await walk(false), r = await walk(true);
  expect(r).toBeGreaterThan(w * 1.3);
  expect(errors).toEqual([]);
});
