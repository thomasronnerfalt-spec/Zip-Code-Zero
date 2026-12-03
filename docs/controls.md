# Controls

Current (milestone 5 – aliens & stealth):

| Input | Action |
|---|---|
| W A S D / arrows | Move the active soldier (camera-relative, collides with buildings, water, props) |
| Mouse | Aim – the active soldier always faces the cursor |
| Left click (hold) | Fire (holding repeats at the weapon's fire rate) |
| R | Reload (also automatic when the magazine runs dry) |
| C | Crouch toggle: slower, quieter, harder to spot, tighter aim (Ghost crouches fastest). Followers copy the leader's crouch. |
| F | Takedown – when right behind an alien that is not alerted (a prompt appears). Ghost does it silently; the others make a little noise. |
| G | Throw a distraction toward the cursor (2 per soldier): beeps 4 times and pulls aliens within 20 m to investigate |
| X | Brick only: throw a charge (2). Explodes after 1.5 s – area damage (also to your own squad!) and very loud |
| V | Toggle alien vision cones |
| Tab / Shift+Tab, 1 2 3 | Switch active soldier (Hawk, Brick, Ghost). Downed soldiers are skipped. Clicking a squad card works too. |
| H | Toggle the others between **follow** (formation behind the leader) and **hold** (stay where they are) |
| Right- or middle-drag | Look around: drag sideways to turn the camera, up/down to tilt |
| Q / E | Snap the camera to the next 90° step |
| Mouse wheel | Zoom |
| Esc / Menu | Back to start screen |
| Minimap (bottom right) | North-up overview: squad arrows (active one outlined white), camera view, beacon, exit. Aliens are not shown. |
| Report bad map | Copies location + seed + your note to the clipboard |

Inactive soldiers return fire at aliens they can see – but only once the squad is in a fight (someone fired in the last 10 s, or an alien is on alert), so they never break stealth on their own.

## Stealth, in short

- You only see aliens your squad has line of sight to. Lost sight of one? A faded silhouette marks where it was last seen for about 10 s. Hawk's hits **tag** aliens: they stay visible through walls for 10 s.
- Alien vision cones (white = patrolling, yellow = suspicious, red = alert) are cut off by buildings. A bar over an alien's head fills while it is noticing you – faster when you are close, standing, moving, and in the middle of its cone. **Crouched behind a car, fence or crates you are invisible.**
- **?** = suspicious: it investigates what it saw or heard. **!** = alert: it hunts and attacks, and calls aliens nearby (drones shriek far, brutes roar). If it loses you, it searches your last known position and then goes back to patrol.
- Noise: walking upright (4 m), shots (pistol 4 m, shotgun 35 m, rifle 45 m), takedowns (6 m, Ghost silent), distractions (20 m), charges (55 m). Rings on the ground show how far your noise carried.
- Drones are weak, patrol routes and shoot from range. Brutes guard the beacon area, are tough and smash you up close.
- The badge at the top shows the overall status: HIDDEN, SUSPICIOUS or ALERT!

Planned controls for later milestones are listed in `docs/spec.md` (section 7).
