import { DIFFICULTIES, DIFFICULTY_LABEL } from "../game/difficulty";
import { MISSIONS, MISSION_TYPES } from "../game/missions";
import type { Place } from "../mapgen/net/nominatim";

export interface LocationChoice { lat: number; lon: number; name: string; sizeM: number }

export interface StartScreenHandlers {
  search(q: string): Promise<Place[]>;
  play(c: LocationChoice): void;
  playFixture(name: string): void;
  fixtures: string[];
  /** Mission picked in the panel: "auto" (fits the place) or a mission type. */
  mission: string;
  setMission(v: string): void;
  /** Difficulty picked in the panel (easy / normal / hard). */
  difficulty: string;
  setDifficulty(v: string): void;
  /** M11: an ongoing campaign (home name + stats) – shows a button that opens the campaign map. */
  campaign?: { label: string; open(): void };
}

export interface StartScreen {
  close(): void;
  /** Area size picked in the panel (meters). */
  size(): number;
  /** "Drop in here?" popup at a screen point for a clicked spot on the globe. */
  showDrop(lat: number, lon: number, clientX: number, clientY: number): void;
  /** Pin tooltip (null hides). */
  tip(text: string | null, clientX?: number, clientY?: number): void;
}

export const FEATURED = [
  { label: "Stockholm – Södermalm", lat: 59.3165, lon: 18.0718 },
  { label: "US suburb – Levittown, NY", lat: 40.7262, lon: -73.5148 },
  { label: "Paris – by the Eiffel Tower", lat: 48.8566, lon: 2.2945 },
];

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const fmt = (lat: number, lon: number) => `${Math.abs(lat).toFixed(3)}°${lat >= 0 ? "N" : "S"} ${Math.abs(lon).toFixed(3)}°${lon >= 0 ? "E" : "W"}`;

export function showStartScreen(root: HTMLElement, h: StartScreenHandlers): StartScreen {
  const el = document.createElement("div");
  el.className = "screen start";
  el.innerHTML = `
    <div class="card">
      <h1>NOT ON MY <span>STREET</span><small>Alien Invasion</small></h1>
      <p class="tag">The invasion is on your street.</p>
      <form class="search" autocomplete="off">
        <input name="q" type="search" placeholder="Enter your street or any place" aria-label="Location search" required />
        <button type="submit">Search</button>
      </form>
      <div class="results" data-results></div>
      <div class="row">
        <label class="size">Area
          <select name="size" aria-label="Area size">
            <option value="400" selected>400 m</option>
            <option value="600">600 m</option>
          </select>
        </label>
        <label class="size">Mission
          <select name="mission" aria-label="Mission">
            <option value="auto">Auto – fits the place</option>
            ${MISSION_TYPES.map((m) => `<option value="${m}">${esc(MISSIONS[m].name)}</option>`).join("")}
          </select>
        </label>
        <label class="size">Difficulty
          <select name="difficulty" aria-label="Difficulty">
            ${DIFFICULTIES.map((d) => `<option value="${d}">${DIFFICULTY_LABEL[d]}</option>`).join("")}
          </select>
        </label>
      </div>
      ${h.campaign ? `<button type="button" class="campaign-btn" data-campaign>${esc(h.campaign.label)}</button>` : ""}
      <p class="label">Or drop in at a glowing pin – or click anywhere on the globe:</p>
      <div class="featured">
        ${FEATURED.map((f, i) => `<button type="button" data-featured="${i}">${esc(f.label)}</button>`).join("")}
      </div>
      <details class="dev">
        <summary>Dev menu</summary>
        <div class="fixtures">
          ${h.fixtures.map((f) => `<button type="button" data-fixture="${esc(f)}">${esc(f)}</button>`).join("")}
        </div>
      </details>
    </div>
    <div class="drop" data-drop hidden><span data-drop-text></span><button type="button" data-drop-go>Drop in here</button><button type="button" class="secondary" data-drop-x aria-label="Close">✕</button></div>
    <div class="pin-tip" data-tip hidden></div>
    <footer>Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a></footer>
  `;
  root.appendChild(el);

  const results = el.querySelector<HTMLElement>("[data-results]")!;
  const sizeSel = el.querySelector<HTMLSelectElement>("select[name=size]")!;
  const form = el.querySelector("form")!;
  const input = form.querySelector("input")!;
  const sizeM = () => Number(sizeSel.value);
  const missionSel = el.querySelector<HTMLSelectElement>("select[name=mission]")!;
  missionSel.value = h.mission;
  missionSel.addEventListener("change", () => h.setMission(missionSel.value));
  const diffSel = el.querySelector<HTMLSelectElement>("select[name=difficulty]")!;
  diffSel.value = h.difficulty;
  diffSel.addEventListener("change", () => h.setDifficulty(diffSel.value));
  let busy = false;

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (busy) return;
    busy = true;
    results.innerHTML = `<p class="muted">Searching…</p>`;
    try {
      const places = await h.search(input.value);
      if (!places.length) {
        results.innerHTML = `<p class="muted">No places found. Try a street and city, e.g. “Götgatan, Stockholm”.</p>`;
      } else {
        results.innerHTML = places.map((p, i) => `<button type="button" class="result" data-result="${i}">
          <b>${esc(p.name)}</b><small>${esc(p.displayName)}</small></button>`).join("");
        results.querySelectorAll<HTMLButtonElement>("[data-result]").forEach((b) =>
          b.addEventListener("click", () => {
            const p = places[Number(b.dataset.result)]!;
            h.play({ lat: p.lat, lon: p.lon, name: p.name, sizeM: sizeM() });
          }));
      }
    } catch (err) {
      results.innerHTML = `<p class="error">${esc((err as Error).message)}</p>`;
    } finally {
      busy = false;
    }
  });
  el.querySelectorAll<HTMLButtonElement>("[data-featured]").forEach((b) =>
    b.addEventListener("click", () => {
      const f = FEATURED[Number(b.dataset.featured)]!;
      h.play({ lat: f.lat, lon: f.lon, name: f.label, sizeM: sizeM() });
    }));
  el.querySelector("[data-campaign]")?.addEventListener("click", () => h.campaign?.open());
  el.querySelectorAll<HTMLButtonElement>("[data-fixture]").forEach((b) =>
    b.addEventListener("click", () => h.playFixture(b.dataset.fixture!)));

  const drop = el.querySelector<HTMLElement>("[data-drop]")!;
  const tipEl = el.querySelector<HTMLElement>("[data-tip]")!;
  let dropAt: { lat: number; lon: number } | null = null;
  el.querySelector("[data-drop-go]")!.addEventListener("click", () => {
    if (dropAt) h.play({ lat: dropAt.lat, lon: dropAt.lon, name: `Dropped pin ${fmt(dropAt.lat, dropAt.lon)}`, sizeM: sizeM() });
  });
  el.querySelector("[data-drop-x]")!.addEventListener("click", () => { drop.hidden = true; dropAt = null; });

  return {
    close: () => el.remove(),
    size: sizeM,
    showDrop(lat, lon, x, y) {
      dropAt = { lat, lon };
      el.querySelector("[data-drop-text]")!.textContent = fmt(lat, lon);
      drop.hidden = false;
      drop.style.left = `${Math.min(x, window.innerWidth - 300)}px`;
      drop.style.top = `${Math.max(10, y - 60)}px`;
    },
    tip(text, x = 0, y = 0) {
      tipEl.hidden = !text;
      if (!text) return;
      tipEl.textContent = text;
      tipEl.style.left = `${x + 14}px`;
      tipEl.style.top = `${y + 10}px`;
    },
  };
}
