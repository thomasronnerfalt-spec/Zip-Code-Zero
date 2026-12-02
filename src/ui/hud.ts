/** Minimal M1 HUD: controls hint + FPS counter + OSM attribution. */
export function showHud(root: HTMLElement) {
  const el = document.createElement("div");
  el.className = "hud";
  el.innerHTML = `
    <div class="hud-top"><span data-fps>– fps</span></div>
    <div class="hud-help">WASD move · Q/E rotate · Wheel zoom · Esc menu</div>
    <footer>© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a></footer>
  `;
  root.appendChild(el);
  const fpsEl = el.querySelector<HTMLElement>("[data-fps]")!;
  return {
    setFps: (fps: number) => (fpsEl.textContent = `${Math.round(fps)} fps`),
    remove: () => el.remove(),
  };
}
