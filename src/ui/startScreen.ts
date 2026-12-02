export type StartChoice = { kind: "testRange" };

const FEATURED = [
  { label: "Stockholm – Södermalm block", lat: 59.3165, lon: 18.0718 },
  { label: "US suburb – Naperville, IL", lat: 41.7508, lon: -88.1535 },
  { label: "Paris – near the Eiffel Tower", lat: 48.8566, lon: 2.2945 },
];

/** Start screen shell. Search + featured places are wired up in later milestones. */
export function showStartScreen(root: HTMLElement, onStart: (c: StartChoice) => void): () => void {
  const el = document.createElement("div");
  el.className = "screen start";
  el.innerHTML = `
    <div class="card">
      <h1>REAL <span>XCOM</span></h1>
      <p class="tag">The invasion is on your street.</p>
      <form class="search" autocomplete="off">
        <input name="q" type="search" placeholder="Enter your street or any place" aria-label="Location search" />
        <button type="submit">Search</button>
      </form>
      <p class="hint" data-hint hidden>Live location search arrives in milestone 2–3. Try the test range below.</p>
      <div class="featured">
        ${FEATURED.map((f) => `<button type="button" disabled title="Coming in milestone 7">${f.label}</button>`).join("")}
      </div>
      <details class="dev" open>
        <summary>Dev menu</summary>
        <button type="button" data-action="testRange">Test range (empty scene)</button>
      </details>
    </div>
    <footer>Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a></footer>
  `;
  root.appendChild(el);

  el.querySelector("form")!.addEventListener("submit", (e) => {
    e.preventDefault();
    el.querySelector<HTMLElement>("[data-hint]")!.hidden = false;
  });
  el.querySelector('[data-action="testRange"]')!.addEventListener("click", () => onStart({ kind: "testRange" }));

  return () => el.remove();
}
