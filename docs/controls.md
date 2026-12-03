# Controls

Current (milestone 4 – squad):

| Input | Action |
|---|---|
| W A S D / arrows | Move the active soldier (camera-relative, collides with buildings, water, props) |
| Mouse | Aim – the active soldier always faces the cursor |
| Left click (hold) | Fire (holding repeats at the weapon's fire rate) |
| R | Reload (also automatic when the magazine runs dry) |
| C | Crouch toggle: slower, tighter aim (Ghost crouches fastest). Followers copy the leader's crouch. |
| Tab / Shift+Tab, 1 2 3 | Switch active soldier (Hawk, Brick, Ghost). Downed soldiers are skipped. Clicking a squad card works too. |
| H | Toggle the others between **follow** (formation behind the leader) and **hold** (stay where they are) |
| Right- or middle-drag | Look around: drag sideways to turn the camera, up/down to tilt |
| Q / E | Snap the camera to the next 90° step |
| Mouse wheel | Zoom |
| Esc / Menu | Back to start screen |
| Minimap (bottom right) | North-up overview: squad arrows (active one outlined white), camera view, beacon, exit. Aliens are not shown. |
| Report bad map | Copies location + seed + your note to the clipboard |

Inactive soldiers return fire at aliens they can see – but only once the squad is in a fight (someone fired in the last 10 s), so they never break stealth on their own.

Planned controls for later milestones are listed in `docs/spec.md` (section 7).
