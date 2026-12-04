// M11 campaign map: the player's area as a grid of ~400 m tiles – freed (green), unlocked (ready to play),
// alien-held (purple, hatched) and fog. Click a freed or unlocked tile to fly there.
import { status, tileWindow, type CampaignState, type TileStatus } from "../game/campaign";
import type { WorldTile } from "../mapgen/worldTiles";

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const LABEL: Record<TileStatus, string> = { freed: "Freed", open: "Unlocked – ready", alien: "Alien-held", unknown: "Unexplored" };
const ICON: Record<TileStatus, string> = { freed: "✔", open: "▶", alien: "✖", unknown: "" };

export function showCampaignMap(root: HTMLElement, s: CampaignState, h: { play(t: WorldTile): void; reset(): void; close(): void; current?: string }): () => void {
  const rows = tileWindow(s, 4);
  const C = 46, n = rows.length;
  const cells = rows.flatMap((row, r) => row.map((t, c) => {
    const st = status(s, t.id), home = t.id === s.home, here = t.id === h.current;
    const clickable = st === "freed" || st === "open";
    return `<g class="tile ${st}${clickable ? " go" : ""}" ${clickable ? `data-tile="${t.id}" tabindex="0" role="button" aria-label="${LABEL[st]} tile${home ? " (home)" : ""}"` : ""}>
      <rect x="${c * C + 1}" y="${r * C + 1}" width="${C - 2}" height="${C - 2}" rx="6"/>
      <title>${LABEL[st]}${home ? " · home" : ""} · ${t.lat.toFixed(4)}, ${t.lon.toFixed(4)}</title>
      ${home ? `<text x="${c * C + C / 2}" y="${r * C + C / 2 + 7}" class="home">★</text>` : ICON[st] ? `<text x="${c * C + C / 2}" y="${r * C + C / 2 + 6}">${ICON[st]}</text>` : ""}
      ${here ? `<rect x="${c * C + 3}" y="${r * C + 3}" width="${C - 6}" height="${C - 6}" rx="5" class="here"/>` : ""}
    </g>`;
  })).join("");
  const el = document.createElement("div");
  el.className = "endscreen campaign";
  el.innerHTML = `
    <div class="card" role="dialog" aria-label="Campaign map">
      <h2>Campaign · ${esc(s.homeName)}</h2>
      <p class="place">${plural(s.freed.length, "tile")} freed · ${s.resources} resources · ${plural(s.recruits, "recruit")} · ${plural(s.wins, "win")}</p>
      <svg viewBox="0 0 ${n * C} ${n * C}" width="${Math.min(414, n * C)}" class="cmap">
        <defs><pattern id="hatch" width="8" height="8" patternTransform="rotate(45)" patternUnits="userSpaceOnUse"><rect width="8" height="8" class="hatch-bg"/><line x1="0" y1="0" x2="0" y2="8" class="hatch-line"/></pattern></defs>
        ${cells}
      </svg>
      <div class="legend">${(["freed", "open", "alien", "unknown"] as TileStatus[]).map((k) => `<span><i class="sw ${k}"></i>${ICON[k] ? ICON[k] + " " : ""}${LABEL[k]}</span>`).join("")}<span>★ Home</span></div>
      <p class="hint">North is up. Win a mission to free a tile, then pick which neighbour's barrier to bring down.</p>
      <div class="buttons"><button type="button" data-close>Close</button><button type="button" class="secondary" data-reset>New campaign…</button></div>
    </div>`;
  root.appendChild(el);
  const close = () => el.remove();
  const byId = new Map(rows.flat().map((t) => [t.id, t]));
  el.querySelectorAll<SVGGElement>("[data-tile]").forEach((g) => {
    const go = () => { close(); h.play(byId.get(g.dataset.tile!)!); };
    g.addEventListener("click", go);
    g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") go(); });
  });
  el.querySelector("[data-close]")!.addEventListener("click", () => { close(); h.close(); });
  el.querySelector("[data-reset]")!.addEventListener("click", () => {
    if (window.confirm("Start over? Your freed tiles will be forgotten.")) { close(); h.reset(); }
  });
  el.querySelector<HTMLButtonElement>("[data-close]")!.focus();
  return close;
}
