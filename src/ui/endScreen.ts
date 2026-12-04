import type { MissionResult } from "../game/mission";
import { MISSIONS } from "../game/missions";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export interface EndStats extends MissionResult { kills: number; aliensTotal: number; takedowns: number; place: string }

/** Mission over: success/fail, time, kills, takedowns, survivors; Retry, New location, Copy link. */
export function showEndScreen(root: HTMLElement, r: EndStats, h: { retry(): void; newLocation(): void; link(): string }): () => void {
  const el = document.createElement("div");
  el.className = "endscreen";
  el.innerHTML = `
    <div class="card ${r.success ? "win" : "lose"}" role="dialog" aria-label="Mission result">
      <h2>${r.success ? "Mission complete!" : "Mission failed"}</h2>
      <p class="place">${esc(MISSIONS[r.type].name)} · ${esc(r.place)}</p>
      <dl>
        <dt>Time</dt><dd data-stat="time">${clock(r.timeSeconds)}</dd>
        <dt>Aliens taken out</dt><dd data-stat="kills">${r.kills} / ${r.aliensTotal}</dd>
        <dt>Stealth takedowns</dt><dd data-stat="takedowns">${r.takedowns}</dd>
        <dt>Squad extracted</dt><dd data-stat="survived">${r.survived} / ${r.squadSize}</dd>
        ${r.type === "rescue" ? `<dt>Neighbors rescued</dt><dd data-stat="rescued">${r.rescued}</dd>` : ""}
        ${r.type === "steal" && r.success ? `<dt>Stealth bonus</dt><dd data-stat="bonus">${r.stealthBonus ? "Unseen ★" : "Spotted"}</dd>` : ""}
      </dl>
      <div class="buttons">
        <button type="button" data-retry>Retry</button>
        <button type="button" data-new>New location</button>
        <button type="button" data-link>Copy link</button>
      </div>
    </div>`;
  root.appendChild(el);
  el.querySelector("[data-retry]")!.addEventListener("click", h.retry);
  el.querySelector("[data-new]")!.addEventListener("click", h.newLocation);
  const linkBtn = el.querySelector<HTMLButtonElement>("[data-link]")!;
  linkBtn.addEventListener("click", async () => {
    const url = h.link();
    try {
      await navigator.clipboard.writeText(url);
      linkBtn.textContent = "Link copied ✓";
    } catch {
      window.prompt("Copy this link:", url);
    }
  });
  el.querySelector<HTMLButtonElement>("[data-retry]")!.focus();
  return () => el.remove();
}
