# Apex Line

A 3D open-wheel racing game in your browser. Race five computer drivers on eight original circuits around the world. Pick **Arcade** to fight with items and dodge hazards, or **Grand Prix** for pure racing.

**Play it:** https://ankitmishra01.github.io/apex-line/

Built with [three.js](https://threejs.org/) and [Claude Code](https://claude.com/claude-code). There's no install, no build step and no tracking, and the game is silent unless you press M.

## Vehicles

Pick **Single-seater** or **Superbike** in the menu. Bikes lean into corners (up to about 57°), lift the front under hard acceleration and the rear under hard braking, and a big hit throws the rider off; after 2.5 s they remount on the track. Bikes are about 15% slower per lap than the cars. They race in Grand Prix and Arcade modes on every circuit. Add `?vehicle=bike` to the URL to start on bikes.

## Circuits

| Circuit | Region | Character |
|---|---|---|
| Lakeside Park | Alps, Europe | Mountain lake, long start straight |
| Dune Lights | Arabian desert | Floodlit at night, 1.3 km straight into a hairpin |
| Marina Quay | Harbour city, Southeast Asia | Tight street circuit at sunset, walls close |
| Palm Reef | Caribbean coast | Flowing seaside sweepers |
| Maple Ridge | New England | Autumn esses through the forest |
| Red Gum Downs | Australian outback | Wide and very fast |

Time of day can be the circuit's default, day, sunset, night, or "day into night" during the race. Clouds drift, stars come out, and floodlights and city windows switch on as it gets dark.

## Weather

Pick it in the menu. **Changeable** (the default) brings rain part-way through about one race in three:
clouds roll in first, then "Rain! Grip is dropping". A shower may pass or set in for the rest of the race.
When it stops, the track dries over a couple of minutes and the racing line dries first. **Dry** and **Wet**
are also available. Rain affects every driver, cars and bikes alike: less grip, longer braking (laps about
11-19% slower in full wet), spray behind every car, a darker sky, a glossy road with puddles, rain lights,
umbrellas in the stands and drops on the screen in the cockpit view.

## Arcade guns

Every car carries twin guns with 20 rounds. Hold **F** (or Ctrl, or the right bumper) to fire at the cars ahead. Each round that lands costs the target a little speed, and a burst of six quick hits spins it. The magazine refills every time you cross the start line, so spend it. Shields shrug off bullets, and nobody can fire in the first 4 seconds of a race. The computer drivers shoot too, when a rival is lined up in front of them. A computer car stuck for 3 seconds is put back on the track.

## Arcade items

Drive through the glowing drones to pick up an item. Cars further back get stronger ones.

| Item | What it does |
|---|---|
| Pulse Cannon | Three bolts fired straight ahead; a hit spins the car |
| Seeker | Homing missile that hunts the car ahead |
| Oil Slick | Dropped behind you; cars slide |
| Spike Mine | Dropped behind you; cars get thrown into the air |
| Nitro | Three seconds of extra power |
| Shield | Blocks one hit |
| EMP | Cuts the power of every car near you |

The track also has cones and tyre stacks, oil patches, and chevron boost pads. Your car is repaired a little at the end of each lap.

## Driving

Cars slide when pushed past the grip limit, and grip rises with downforce. Following another car gives you a slipstream on the straights, but dirty air costs grip in corners. Hitting walls or cars damages you: a hard hit can knock off the front wing, which makes the car understeer.

## Controls

| Key | Action |
|---|---|
| ↑ / W | Throttle |
| ↓ / S / Space | Brake (hold when stopped to reverse) |
| F / Ctrl (hold) | Fire the twin guns (Arcade): 20 rounds a lap, refilled when you cross the line |
| X / Shift | Use your item (Arcade) |
| ← → / A D | Steer |
| C | Chase or cockpit camera |
| R | Reset onto the track |
| P / Esc | Pause |
| M | Engine sound on/off (silent by default) |
| Gamepad | Left stick steers, right trigger drives, left trigger brakes |

Your best lap on each circuit is saved in the browser.

## Graphics

The **Graphics** menu setting (or `?quality=low|medium|high`) scales the detail. Low is the cheap path: no post-processing, plain ground and static trees. Medium and High add:

- **Ambient occlusion** from the depth buffer at half size, so cars sit on the road and walls, kerbs and tyre stacks meet the ground. It looks at opposite pairs of samples, so flat ground stays clean at any angle.
- **AgX tone curve** with a little extra contrast: bright paint and skies roll off to white instead of shifting hue, and shadows keep their detail. Exposure opens a little at night. `?tone=aces` shows the old curve and `?aodebug` shows the AO buffer.
- **Ground that doesn't repeat**: a second, rotated sample of the grass texture, light and dark patches at three sizes, drier yellow patches, and fine blade normals near the camera.
- **Wind**: tree canopies and palm fronds sway, each tree out of step with its neighbours.

- **Sun glare** when you look toward the sun: a soft veil, a faint streak and small lens ghosts, hidden when something blocks the sun.

After dark, the floodlights light pools of track (on every setting), cars and bikes light the road ahead and glow red behind, and on a wet track the lights leave long streaks on the asphalt (Medium/High). On Medium the nearest floodlight tower also casts real shadows, on High the nearest two.

On every setting, water shows animated ripples and reflects the live sky (Fresnel, sun glint), and shadows stay attached to the car. High also gets a tighter shadow box for sharper shadows, MSAA, more AO samples and the speed blur.

## Run it yourself

```bash
git clone https://github.com/ankitmishra01/apex-line.git
cd apex-line
python3 -m http.server 8000
# open http://localhost:8000
```

Any static file server works. ES modules don't load from `file://`, so you do need a server.

## How it works

| File | What it does |
|---|---|
| `src/circuits.js` | The eight circuits: layout points, width, run-off, region, time of day |
| `src/themes.js`, `src/sky.js` | Region look (ground, trees, backdrop, water) and the time-of-day sky |
| `src/items.js` | Arcade mode: pickups, items, projectiles, hazards, boost pads, AI item use |
| `src/effects.js` | Sparks, tyre smoke, dust and flying debris |
| `src/track.js` | Builds the circuit from a closed spline, plus a racing line and a speed profile for the computer drivers |
| `src/physics.js` | Arcade car model: engine, drag, braking, grip that rises with downforce, grass, barriers, car-to-car contact |
| `src/ai.js` | Computer drivers: pure-pursuit steering on the racing line, braking to the speed profile, simple overtaking |
| `src/carMesh.js` | The low-poly single-seater: nose, wings, sidepods, halo, steering and rolling wheels |
| `src/world.js` | Asphalt, kerbs, barriers, start gantry with race lights, grandstands, trees, verge grass and stones |
| `src/terrain.js` | Sculpted far terrain from fractal noise: mountain ranges with snow, hills with woodland, dunes, mesas, the Cape's flat-topped mountain and the fort hill, coloured by height and slope with distance haze |
| `src/crowd.js` | 2,400 animated fans with faces, hair, caps and waving flags |
| `src/landmarks.js` | Local scenery for Rajasthan and Cape Town |
| `src/weather.js` | Dry / wet / changeable weather: rain, track water, drying line, cloud cover (seeded) |
| `src/rain.js` | Falling rain around the camera, computed on the GPU (one draw call) |
| `src/lights.js` | After dark: floodlight light pools on the track, real spot lights with shadows for the nearest towers (Medium 1, High 2), headlight cones and tail-light glows on every vehicle (`setLightProfile(kind, …)` for new vehicle kinds), light streaks on a wet track |
| `src/skids.js` | Skid marks from lock-ups and slides (ring buffer, fades over time) |
| `src/people.js` | Marshals with flags, photographers, pit crew and the starter |
| `src/post.js` | Post-processing in core three.js: HDR scene target, depth-only ambient occlusion (contact shading under cars, at wall feet), bloom, AgX tone curve, per-region colour grade, vignette, speed blur, FXAA |
| `src/materials.js` | Scenery surfaces: animated water that reflects the live sky, anti-tiling ground with grass normal detail, wind sway for trees, shadow tuning |
| `src/skids.js` | Skid marks: one ring-buffer mesh, faded in the shader, with soft edges and tread grooves |
| `src/quality.js` | Graphics setting (Auto / Low / Medium / High): pixel ratio, shadow size, post passes, scenery density |
| `src/main.js` | Game loop (fixed 120 Hz physics), race flow, cameras, HUD, minimap |
| `src/audio.js` | Engine note made with Web Audio, following RPM through an 8-speed gearbox |

Debug URL options:
- `?auto`: the computer drives your car.
- `?ts=4`: runs time four times faster.
- `?autostart`, `?laps=5`, `?cam=cockpit`, `?debug`, `?circuit=marina-quay`, `?time=night`, `?mode=gp`, `?vehicle=bike`, `?quality=low|medium|high`, `?weather=dry|wet|changeable`, `?seed=N` (fixed weather).

## Tests

```bash
node tests/sim.mjs          # physics: impacts, slides, slipstream, spin recovery, six-car race
node tests/circuits.mjs     # every circuit: geometry checks + a six-car race
node tests/arcade.mjs       # Arcade: items, hits, hazards on two circuits
node tests/bikes.mjs        # superbikes: performance, lean, crashes, races
node tests/weather.mjs      # rain: wet grip, AI in the wet, changeable showers, drying line
python3 -m http.server 8742 & node tests/browser.mjs   # boots the game in headless Chrome and races a lap
```

## Licence

MIT. three.js is vendored in `vendor/` under its own MIT licence (`vendor/three-LICENSE`). The cars, circuits, items and names are original. It isn't affiliated with any racing series or game.
