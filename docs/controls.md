# Controls

## Start screen (globe)

- **Drag** to spin the Earth, **mouse wheel** to zoom. It spins slowly by itself when left alone.
- **Glowing pins** = featured places: hover for the name, click to dive in.
- **Click anywhere** else on the globe → "Drop in here" with the coordinates.
- Or search for a street/place in the panel. Pick the area size (400/600 m) before you go.
- The camera then dives from orbit down to the street while the map loads. If loading takes longer, it hovers with "Scanning area…".
- **Share links** (`?lat=…&lon=…&seed=…`, from "Copy link" on the end screen) skip the globe and dive straight from city height.

## In the level

Current (milestone 8 + 9):

| Input | Action |
|---|---|
| W A S D / arrows | Move the active soldier (camera-relative, collides with buildings, water, props) |
| Shift (hold) | Run: 6.8 m/s instead of 4.2. Loud footsteps (aliens hear you ~11 m away) and wild aim. Followers run along. |
| Mouse | Aim – the active soldier always faces the cursor |
| Left click (hold) | Fire (holding repeats at the weapon's fire rate) |
| R | Reload (also automatic when the magazine runs dry) |
| C | Crouch toggle: slower, quieter, harder to spot, tighter aim (Ghost crouches fastest). Followers copy the leader's crouch. |
| F | Takedown – when right behind an alien that is not alerted (a prompt appears). Ghost does it silently; the others make a little noise. |
| G | Throw a distraction toward the cursor (2 per soldier): beeps 4 times and pulls aliens within 20 m to investigate |
| X | Brick only: throw a charge (2). Explodes after 1.5 s – area damage (also to your own squad!) and very loud |
| E (hold) | Interact: disable the beacon (5 s) / leave from the extraction zone without the others (1.5 s). When there is nothing to interact with, E turns the camera. |
| Space | **Tactical pause** on/off (see below) |
| V | Toggle alien vision cones |
| Tab / Shift+Tab, 1 2 3 | Switch active soldier (Hawk, Brick, Ghost). Downed soldiers are skipped. Clicking a squad card works too. |
| H | Toggle the others between **follow** (formation behind the leader) and **hold** (stay where they are). If soldiers are parked by orders, H first calls them back. |
| Right- or middle-drag | Look around: drag sideways to turn the camera, up/down to tilt. Tilt all the way down (14° above the horizon) to look far ahead – the view then shifts forward so your soldier sits low on screen. |
| Q / E | Snap the camera to the next 90° step |
| Mouse wheel | Zoom |
| Esc / Menu | Fly back up to the globe |
| Minimap (bottom right) | North-up overview: squad arrows (active one outlined white), camera view, beacon, exit. Aliens are not shown. |
| Report bad map | Copies location + seed + your note to the clipboard |
| M | Mute / unmute all sound |
| Speaker button (top right) | Volume sliders: master, music, effects, ambience (saved) |

Inactive soldiers return fire at aliens they can see – but only once the squad is in a fight (someone fired in the last 10 s, or an alien is on alert), so they never break stealth on their own.

## Missions (M10)

Pick one on the start screen (**Mission**: Auto picks what fits the place) or with `?mission=beacon|rescue|spire|hold|steal` in the link.

- **Disable the Beacon:** see below.
- **Rescue:** hold E at an alien pod for 2.5 s to free the neighbor inside. Two freed opens the extraction; the third is a bonus. Freed neighbors follow you, and aliens ignore them.
- **Destroy the Spire:** hold E at the spire for 3 s to plant charges, then **get clear**. 10 s later the blast hurts anyone near it and alerts every alien around.
- **Hold the Line:** step into the teal ring. Three waves come; a wave ends when it is beaten or after 45 s with someone in the ring.
- **Steal the Tech:** hold E for 2 s at the device (silent), then extract. Never letting an alien go on alert earns the stealth bonus.

## Mission: Disable the Beacon

1. Find the alien beacon (the compass at the top and the minimap show where). Stand next to it and **hold E for 5 s**. You can let go and continue later. While you work, it hums – aliens nearby come to look.
2. When it goes down, every alien within 45 m is alerted. Run!
3. Get to the yellow **extraction** zone. When everyone still standing is inside, the mission is won. (Or hold E in the zone to leave without the others.)
4. All three down = mission failed. The end screen has Retry, New location and **Copy link** (the link opens straight into the same level).

## Tactical pause (Space)

Time stops. Then:
- **1-3 / Tab / click a soldier** – choose who gets orders.
- **Right-click** the ground – move order. **Shift+right-click** adds waypoints (up to 6). A right-*drag* still turns the camera.
- **Click an alien** – that soldier focuses fire on it whenever they can see it (even while sneaking). Click it again to cancel.
- **Del** – clear the chosen soldier's orders. **WASD** pans the camera.
- **Space** – resume: everyone carries out their orders. Soldiers stay where their last waypoint was; press **H** to call them back. The soldier you control drops its orders as soon as you move with WASD.

## Stealth, in short

- You only see aliens your squad has line of sight to. Lost sight of one? A faded silhouette marks where it was last seen for about 10 s. Hawk's hits **tag** aliens: they stay visible through walls for 10 s.
- Alien vision cones (white = patrolling, yellow = suspicious, red = alert) are cut off by buildings. A bar over an alien's head fills while it is noticing you – faster when you are close, standing, moving, and in the middle of its cone. **Crouched behind a car, fence or crates you are invisible.**
- **?** = suspicious: it investigates what it saw or heard. **!** = alert: it hunts and attacks, and calls aliens nearby (drones shriek far, brutes roar). If it loses you, it searches your last known position and then goes back to patrol.
- Noise: walking upright (4 m), shots (pistol 4 m, assault rifle 40 m – Brick fires automatically while you hold the button, sniper rifle 45 m), takedowns (6 m, Ghost silent), distractions (20 m), charges (55 m). Rings on the ground show how far your noise carried.
- Drones are weak, patrol routes and shoot from range. Brutes guard the beacon area, are tough and smash you up close.
- The badge at the top shows the overall status: HIDDEN, SUSPICIOUS or ALERT!

Planned controls for later milestones are listed in `docs/spec.md` (section 7).
