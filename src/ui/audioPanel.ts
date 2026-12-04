import type { AudioEngine, VolumeKey } from "../audio/engine";
import type { GfxSettings } from "../render/post";

/** Speaker button (top right, always there) with volume sliders + mute. M toggles mute from anywhere. */
export interface GfxControl { get(): GfxSettings; set(s: GfxSettings): void }

export function showAudioPanel(root: HTMLElement, engine: AudioEngine, gfx?: GfxControl) {
  const el = document.createElement("div");
  el.className = "audio-ui";
  const rows: [VolumeKey, string][] = [["master", "Master"], ["music", "Music"], ["sfx", "Effects"], ["ambience", "Ambience"]];
  el.innerHTML = `
    <button type="button" class="audio-btn" data-toggle aria-label="Sound settings" title="Sound (M = mute)"></button>
    <div class="audio-panel" data-panel hidden>
      ${rows.map(([k, label]) => `<label>${label}<input type="range" min="0" max="1" step="0.05" data-vol="${k}" /></label>`).join("")}
      <label class="mute"><input type="checkbox" data-mute /> Mute (M)</label>
      ${gfx ? `<div class="gfx-title">Graphics</div>
      <label class="mute"><input type="checkbox" data-fx /> Effects (soft shadows, glow)</label>
      <label class="mute"><input type="checkbox" data-tilt /> Miniature look (tilt-shift)</label>` : ""}
    </div>`;
  root.appendChild(el);
  const btn = el.querySelector<HTMLButtonElement>("[data-toggle]")!;
  const panel = el.querySelector<HTMLElement>("[data-panel]")!;
  const mute = el.querySelector<HTMLInputElement>("[data-mute]")!;
  const refresh = () => {
    btn.textContent = engine.settings.muted ? "🔇" : "🔊";
    mute.checked = engine.settings.muted;
    el.querySelectorAll<HTMLInputElement>("[data-vol]").forEach((i) => { i.value = String(engine.settings[i.dataset.vol as VolumeKey]); });
  };
  btn.addEventListener("click", () => { panel.hidden = !panel.hidden; });
  el.querySelectorAll<HTMLInputElement>("[data-vol]").forEach((i) => i.addEventListener("input", () => engine.setVolume(i.dataset.vol as VolumeKey, Number(i.value))));
  mute.addEventListener("change", () => { if (mute.checked !== engine.settings.muted) engine.toggleMute(); refresh(); });
  const fx = el.querySelector<HTMLInputElement>("[data-fx]"), tilt = el.querySelector<HTMLInputElement>("[data-tilt]");
  if (gfx && fx && tilt) {
    fx.checked = gfx.get().quality === "high";
    tilt.checked = gfx.get().tiltShift;
    const upd = () => gfx.set({ quality: fx.checked ? "high" : "low", tiltShift: tilt.checked });
    fx.addEventListener("change", upd);
    tilt.addEventListener("change", upd);
  }
  refresh();
  return { refresh };
}
