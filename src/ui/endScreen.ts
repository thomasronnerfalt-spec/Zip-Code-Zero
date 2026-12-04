import type { MissionResult } from "../game/mission";
import { MISSIONS } from "../game/missions";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export interface EndStats extends MissionResult { kills: number; aliensTotal: number; takedowns: number; place: string }

/** Mission over: success/fail, time, kills, takedowns, survivors; Retry, New location, Copy link. */
/** M11: after a campaign win – pick which neighbour's barrier comes down. */
export interface EndCampaign {
  resources: number; recruits: number; gained: number; recruit: boolean;
  choices: { dir: "N" | "E" | "S" | "W"; status: "freed" | "open" | "alien" | "unknown" }[];
  free(dir: "N" | "E" | "S" | "W"): void;
  map(): void;
}
const DIR_NAME = { N: "North", E: "East", S: "South", W: "West" } as const;

export function showEndScreen(root: HTMLElement, r: EndStats, h: { retry(): void; newLocation(): void; link(): string; campaign?: EndCampaign }): () => void {
  const c = h.campaign;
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
      ${c ? `<div class="campaign-pick">
        <p><b>Tile freed!</b> +${c.gained} resources${c.recruit ? " · a rescued neighbor joins as a recruit" : ""} · total ${c.resources} / ${c.recruits} recruits</p>
        <p>Bring down the barrier to a neighboring tile:</p>
        <div class="dirs">${c.choices.map((x) => `<button type="button" data-dir="${x.dir}" ${x.status === "freed" ? "disabled" : ""}>${DIR_NAME[x.dir]}${x.status === "freed" ? " ✔" : x.status === "open" ? " ▶" : ""}</button>`).join("")}</div>
      </div>` : ""}
      <div class="buttons">
        <button type="button" data-retry>Retry</button>
        <button type="button" data-new>New location</button>
        <button type="button" data-link>Copy link</button>
        ${c ? `<button type="button" data-map>Campaign map</button>` : ""}
      </div>
    </div>`;
  root.appendChild(el);
  el.querySelector("[data-retry]")!.addEventListener("click", h.retry);
  el.querySelector("[data-new]")!.addEventListener("click", h.newLocation);
  if (c) {
    el.querySelectorAll<HTMLButtonElement>("[data-dir]").forEach((b) => b.addEventListener("click", () => c.free(b.dataset.dir as "N")));
    el.querySelector("[data-map]")!.addEventListener("click", c.map);
  }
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
