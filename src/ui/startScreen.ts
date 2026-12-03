import type { Place } from "../mapgen/net/nominatim";

export interface LocationChoice { lat: number; lon: number; name: string; sizeM: number }

export interface StartScreenHandlers {
  search(q: string): Promise<Place[]>;
  play(c: LocationChoice): void;
  playFixture(name: string): void;
  fixtures: string[];
}

export const FEATURED = [
  { label: "Stockholm – Södermalm", lat: 59.3165, lon: 18.0718 },
  { label: "US suburb – Levittown, NY", lat: 40.7262, lon: -73.5148 },
  { label: "Paris – by the Eiffel Tower", lat: 48.8566, lon: 2.2945 },
];

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function showStartScreen(root: HTMLElement, h: StartScreenHandlers): () => void {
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
      </div>
      <p class="label">Or drop in at:</p>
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
    <footer>Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a></footer>
  `;
  root.appendChild(el);

  const results = el.querySelector<HTMLElement>("[data-results]")!;
  const sizeSel = el.querySelector<HTMLSelectElement>("select[name=size]")!;
  const form = el.querySelector("form")!;
  const input = form.querySelector("input")!;
  const sizeM = () => Number(sizeSel.value);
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
  el.querySelectorAll<HTMLButtonElement>("[data-fixture]").forEach((b) =>
    b.addEventListener("click", () => h.playFixture(b.dataset.fixture!)));

  return () => el.remove();
}
