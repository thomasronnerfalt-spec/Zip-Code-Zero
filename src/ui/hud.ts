const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export interface Hud { setFps(fps: number): void; remove(): void }

/** M3 HUD: level name, FPS, controls hint, report-bad-map, OSM attribution. */
export function showHud(root: HTMLElement, o: { name: string; reportText: () => string; onMenu: () => void }): Hud {
  const el = document.createElement("div");
  el.className = "hud";
  el.innerHTML = `
    <div class="hud-title">${esc(o.name)}</div>
    <div class="hud-top"><span data-fps>– fps</span>
      <button type="button" data-report title="Copy location + seed to clipboard">Report bad map</button>
      <button type="button" data-menu>Menu</button></div>
    <div class="hud-help">WASD move · Mouse aim · Click fire · R reload · C crouch · Tab/1-3 switch · H follow/hold · Right-drag look · Q/E turn · Wheel zoom · Esc menu</div>
    <footer>© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a></footer>`;
  root.appendChild(el);
  const fpsEl = el.querySelector<HTMLElement>("[data-fps]")!;
  const report = el.querySelector<HTMLButtonElement>("[data-report]")!;
  report.addEventListener("click", async () => {
    const note = window.prompt("What looks wrong? (optional)") ?? "";
    const text = `${o.reportText()}\nNote: ${note}`;
    try {
      await navigator.clipboard.writeText(text);
      report.textContent = "Copied ✓";
    } catch {
      window.prompt("Copy this:", text);
    }
    setTimeout(() => (report.textContent = "Report bad map"), 2000);
  });
  el.querySelector("[data-menu]")!.addEventListener("click", o.onMenu);
  return {
    setFps: (fps) => (fpsEl.textContent = `${Math.round(fps)} fps`),
    remove: () => el.remove(),
  };
}
