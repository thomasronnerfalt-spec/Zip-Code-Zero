# Decisions

Choices made while building the demo, and why. Newest at the bottom.

## Milestone 1 – Setup

- **Repo name vs title.** Repo is `Zip-Code-Zero`; in-game working title stays "Real XCOM" per the brief.
- **Vite `base: "./"`.** Relative asset URLs so one build works both on GitHub Pages (served under `/Zip-Code-Zero/`) and as plain static files on a NAS, in any subfolder.
- **No UI framework.** Plain DOM + one CSS file (`src/ui/style.css`).
- **Camera.** Perspective, 40° FOV, 57° pitch, zoom = distance 14–70 m with exponential smoothing. Yaw 0 = camera south of the target looking north. Q/E rotate in 90° steps. Numbers live in `src/game/tuning.ts`.
- **Debug hook.** `window.__zcz` exposes `{ state, fps, frames }` so Playwright can wait for the scene and read FPS without scraping the DOM.
- **Smoke-test FPS threshold is 5**, not 60: headless Chromium in CI uses software rendering. The real 60 fps target gets checked by hand and in M9.
- **TypeScript strict + `noUncheckedIndexedAccess`.** Catches out-of-range array reads, which matter a lot in grid/polygon code.
- **Line endings.** `.gitattributes` forces LF so Windows and Linux CI produce identical files.
- **GitHub Pages.** The repo is private and the account plan does not allow Pages on private repos (API: HTTP 422). The workflow is in place; it deploys as soon as Pages can be enabled (repo made public, or a plan that supports private Pages).
