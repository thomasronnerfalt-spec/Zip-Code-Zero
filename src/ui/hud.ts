import { tuning } from "../game/tuning";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export type HudAlert = "hidden" | "suspicious" | "alert";

export interface Hud {
  setFps(fps: number): void;
  /** Overall alien alert status (top centre). */
  setAlert(level: HudAlert): void;
  /** Context prompt above the squad cards, e.g. "F – takedown" (null hides it). */
  setPrompt(text: string | null, progress?: number): void;
  /** Objective line under the title. */
  setObjective(text: string): void;
  /** Arrow toward the current objective: screen angle (radians, 0 = up, clockwise) and distance; null hides it. */
  setCompass(angle: number | null, distM: number, label: string): void;
  /** Tactical pause overlay. */
  setPaused(on: boolean): void;
  /** Big centred banner for a few seconds. */
  banner(text: string, sub?: string): void;
  remove(): void;
}

/** HUD: level name, FPS, alert status, context prompt, controls hint, report-bad-map, OSM attribution. */
export function showHud(root: HTMLElement, o: { name: string; reportText: () => string; onMenu: () => void; credit?: string }): Hud {
  const el = document.createElement("div");
  el.className = "hud";
  el.innerHTML = `
    <div class="hud-title">${esc(o.name)}</div>
    <div class="hud-top"><span data-fps>– fps</span>
      <button type="button" data-report title="Copy location + seed to clipboard">Report bad map</button>
      <button type="button" data-menu>Menu</button></div>
    <div class="hud-objective" data-objective></div>
    <div class="hud-alert" data-alert>HIDDEN</div>
    <div class="hud-compass" data-compass hidden><span class="hc-arrow" data-arrow>▲</span><span data-clabel></span></div>
    <div class="hud-prompt" data-prompt hidden><span data-ptext></span><span class="hp-bar"><span data-pbar></span></span></div>
    <div class="hud-pause" data-pause hidden>
      <b>TACTICAL PAUSE</b>
      <span>1-3 / Tab / click a soldier: choose · Right-click: move order (Shift = add waypoint) · Click an alien: focus fire · Del: clear orders · WASD: pan · Space: resume</span>
    </div>
    <div class="hud-banner" data-banner hidden><b data-btitle></b><span data-bsub></span></div>
    <div class="hud-help">WASD move · Shift run · Click fire · E interact · Space pause · C crouch · F takedown · G/X throw · Tab/1-3 switch · H follow/hold · V cones · Q/E turn · Esc menu</div>
    <footer>© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>${o.credit ? o.credit.split(" · ").map((c, i) => `<br><span class="credit3d">${i === 0 && /3DBAG|3D/i.test(c) ? "3D: " : ""}${c.replace(/[<>&]/g, "")}</span>`).join("") : ""}</footer>`;
  root.appendChild(el);
  // each extra credit line lifts the minimap so the attribution stays readable
  const extra = Math.max(0, (o.credit ? o.credit.split(" · ").length : 0) - 1);
  document.documentElement.style.setProperty("--credit-extra", `${extra ? extra * 15 + 12 : 0}px`);
  const fpsEl = el.querySelector<HTMLElement>("[data-fps]")!;
  const alertEl = el.querySelector<HTMLElement>("[data-alert]")!;
  const promptEl = el.querySelector<HTMLElement>("[data-prompt]")!;
  const ptext = el.querySelector<HTMLElement>("[data-ptext]")!, pbar = el.querySelector<HTMLElement>("[data-pbar]")!;
  const objEl = el.querySelector<HTMLElement>("[data-objective]")!;
  const compass = el.querySelector<HTMLElement>("[data-compass]")!, arrow = el.querySelector<HTMLElement>("[data-arrow]")!, clabel = el.querySelector<HTMLElement>("[data-clabel]")!;
  const pauseEl = el.querySelector<HTMLElement>("[data-pause]")!;
  const bannerEl = el.querySelector<HTMLElement>("[data-banner]")!;
  let lastAlert = "", lastPrompt: string | null = "", lastObj = "", lastLabel = "", bannerTimer = 0;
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
    setPrompt(text, progress) {
      pbar.parentElement!.hidden = progress === undefined;
      if (progress !== undefined) pbar.style.width = `${Math.round(progress * 100)}%`;
      if (text === lastPrompt) return;
      lastPrompt = text;
      promptEl.hidden = !text;
      ptext.textContent = text ?? "";
    },
    setObjective(text) {
      if (text === lastObj) return;
      lastObj = text;
      objEl.textContent = `▸ ${text}`;
    },
    setCompass(angle, d, label) {
      compass.hidden = angle === null;
      if (angle === null) return;
      arrow.style.transform = `rotate(${angle}rad)`;
      const l = `${label} ${Math.round(d)} m`;
      if (l !== lastLabel) { lastLabel = l; clabel.textContent = l; }
    },
    setPaused(on) {
      pauseEl.hidden = !on;
      el.classList.toggle("paused", on);
    },
    banner(text, sub = "") {
      el.querySelector<HTMLElement>("[data-btitle]")!.textContent = text;
      el.querySelector<HTMLElement>("[data-bsub]")!.textContent = sub;
      bannerEl.hidden = false;
      bannerEl.classList.remove("show");
      void bannerEl.offsetWidth; // restart the animation
      bannerEl.classList.add("show");
      clearTimeout(bannerTimer);
      bannerTimer = window.setTimeout(() => (bannerEl.hidden = true), tuning.mission.bannerSeconds * 1000);
    },
    remove: () => { el.remove(); document.documentElement.style.removeProperty("--credit-extra"); },
  };
}
