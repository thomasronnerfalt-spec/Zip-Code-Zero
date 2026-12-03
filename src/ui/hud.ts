const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export type HudAlert = "hidden" | "suspicious" | "alert";

export interface Hud {
  setFps(fps: number): void;
  /** Overall alien alert status (top centre). */
  setAlert(level: HudAlert): void;
  /** Context prompt above the squad cards, e.g. "F – takedown" (null hides it). */
  setPrompt(text: string | null): void;
  remove(): void;
}

/** HUD: level name, FPS, alert status, context prompt, controls hint, report-bad-map, OSM attribution. */
export function showHud(root: HTMLElement, o: { name: string; reportText: () => string; onMenu: () => void }): Hud {
  const el = document.createElement("div");
  el.className = "hud";
  el.innerHTML = `
    <div class="hud-title">${esc(o.name)}</div>
    <div class="hud-top"><span data-fps>– fps</span>
      <button type="button" data-report title="Copy location + seed to clipboard">Report bad map</button>
      <button type="button" data-menu>Menu</button></div>
    <div class="hud-alert" data-alert>HIDDEN</div>
    <div class="hud-prompt" data-prompt hidden></div>
    <div class="hud-help">WASD move · Mouse aim · Click fire · R reload · C crouch · F takedown · G distraction · X charge (Brick) · Tab/1-3 switch · H follow/hold · V cones · Right-drag look · Q/E turn · Esc menu</div>
    <footer>© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a></footer>`;
  root.appendChild(el);
  const fpsEl = el.querySelector<HTMLElement>("[data-fps]")!;
  const alertEl = el.querySelector<HTMLElement>("[data-alert]")!;
  const promptEl = el.querySelector<HTMLElement>("[data-prompt]")!;
  let lastAlert = "", lastPrompt: string | null = "";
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
    setAlert(level) {
      if (level === lastAlert) return;
      lastAlert = level;
      alertEl.textContent = level === "alert" ? "ALERT!" : level === "suspicious" ? "SUSPICIOUS" : "HIDDEN";
      alertEl.className = `hud-alert ${level}`;
    },
    setPrompt(text) {
      if (text === lastPrompt) return;
      lastPrompt = text;
      promptEl.hidden = !text;
      promptEl.textContent = text ?? "";
    },
    remove: () => el.remove(),
  };
}
