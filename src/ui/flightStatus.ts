const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export interface FlightStatus { step(text: string): void; scanning(on: boolean): void; remove(): void }

/** Small status line during the dive ("Fetching map…", "Scanning area…") – the flight itself is the loading screen. */
export function showFlightStatus(root: HTMLElement, place: string): FlightStatus {
  const el = document.createElement("div");
  el.className = "flight-layer";
  el.innerHTML = `<div class="flight-status"><b>${esc(place)}</b><span data-step></span><span class="scan" data-scan hidden>Scanning area…</span></div>
    <footer>Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a></footer>`;
  root.appendChild(el);
  const stepEl = el.querySelector<HTMLElement>("[data-step]")!, scan = el.querySelector<HTMLElement>("[data-scan]")!;
  return {
    step: (t) => { stepEl.textContent = t; },
    scanning: (on) => { scan.hidden = !on; },
    remove: () => el.remove(),
  };
}
