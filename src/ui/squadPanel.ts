import type { Squad } from "../game/squad";

const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;

export interface SquadPanel { update(): void; remove(): void }

/**
 * Bottom-left squad cards: name/role, health bar, ammo (with reload bar), crouch, plus the follow/hold mode.
 * Clicking a card selects that soldier. Rebuilt only when squad.version changes; reload bars update every frame.
 */
export function showSquadPanel(root: HTMLElement, squad: Squad, items: (i: number) => string = () => ""): SquadPanel {
  const el = document.createElement("div");
  el.className = "squad";
  el.innerHTML = `
    ${squad.members.map((m, i) => `
      <button type="button" class="sq-card" data-i="${i}" style="--c:${hex(m.color)}">
        <span class="sq-key">${i + 1}</span>
        <span class="sq-name">${m.name} <small>${m.role}</small></span>
        <span class="sq-hp"><span data-hp></span></span>
        <span class="sq-ammo"><span data-ammo></span> <small>${m.weapon.name}</small><span class="sq-reload"><span data-reload></span></span></span>
        <span class="sq-tags"><span data-tags></span><span class="sq-items" data-items></span></span>
      </button>`).join("")}
    <div class="sq-mode" data-mode></div>`;
  root.appendChild(el);
  const cards = [...el.querySelectorAll<HTMLButtonElement>(".sq-card")];
  cards.forEach((c, i) => c.addEventListener("click", () => squad.select(i)));
  const modeEl = el.querySelector<HTMLElement>("[data-mode]")!;
  let seen = -1;

  return {
    update() {
      squad.members.forEach((m, i) => {
        const card = cards[i]!;
        const bar = card.querySelector<HTMLElement>("[data-reload]")!;
        bar.style.width = m.reloadLeft > 0 ? `${(1 - m.reloadLeft / m.weapon.reloadSeconds) * 100}%` : "0%";
      });
      if (squad.version === seen) return;
      seen = squad.version;
      squad.members.forEach((m, i) => {
        const card = cards[i]!;
        card.classList.toggle("active", i === squad.active);
        card.classList.toggle("dead", !m.alive);
        card.querySelector<HTMLElement>("[data-hp]")!.style.width = `${m.hp}%`;
        card.querySelector<HTMLElement>("[data-ammo]")!.textContent = m.alive ? `${m.mag}/${m.weapon.magSize}` : "–";
        card.querySelector<HTMLElement>("[data-tags]")!.textContent = !m.alive ? "DOWN" : m.reloadLeft > 0 ? "RELOADING" : m.crouched ? "CROUCHED" : "";
        card.querySelector<HTMLElement>("[data-items]")!.textContent = m.alive ? items(i) : "";
      });
      modeEl.textContent = squad.mode === "follow" ? "Squad: FOLLOW  (H to hold)" : "Squad: HOLD  (H to follow)";
    },
    remove: () => el.remove(),
  };
}
