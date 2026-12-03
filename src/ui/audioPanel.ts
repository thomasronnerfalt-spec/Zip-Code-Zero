import type { AudioEngine, VolumeKey } from "../audio/engine";

/** Speaker button (top right, always there) with volume sliders + mute. M toggles mute from anywhere. */
export function showAudioPanel(root: HTMLElement, engine: AudioEngine) {
  const el = document.createElement("div");
  el.className = "audio-ui";
  const rows: [VolumeKey, string][] = [["master", "Master"], ["music", "Music"], ["sfx", "Effects"], ["ambience", "Ambience"]];
  el.innerHTML = `
    <button type="button" class="audio-btn" data-toggle aria-label="Sound settings" title="Sound (M = mute)"></button>
    <div class="audio-panel" data-panel hidden>
      ${rows.map(([k, label]) => `<label>${label}<input type="range" min="0" max="1" step="0.05" data-vol="${k}" /></label>`).join("")}
      <label class="mute"><input type="checkbox" data-mute /> Mute (M)</label>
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
  refresh();
  return { refresh };
}
