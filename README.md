# Apex Line

**A 3D racing game that runs in the browser: single-seaters and superbikes on <!-- circuits:count -->eight<!-- /circuits:count --> original circuits around the world, with rain, night racing and an Arcade mode.**

**[Play it now](https://ankitmishra01.github.io/apex-line/)** · no install, no sign-up, no tracking · silent unless you press M

![Single-seaters racing at sunset on the Rani Bagh Ring](docs/hero.jpg)

![Gameplay: Arcade racing, a night race and superbikes](docs/gameplay.gif)

Apex Line was built by Ankit Mishra with [Claude Code](https://claude.com/claude-code), directing it and several AI agents working in parallel in plain English. See [How it was built](#how-it-was-built).

## Features

- **<!-- circuits:num -->8<!-- /circuits:num --> circuits** on five continents, each with its own scenery, terrain and light: Alpine lake, floodlit desert, harbour street circuit, Caribbean coast, New England forest, Australian outback, a Rajasthan palace ring and the Cape Town coast.
- **Two vehicle classes.** Single-seaters with downforce, slipstream and dirty air; superbikes that lean up to about 57°, wheelie, stoppie and throw the rider off in a big crash.
- **Five computer rivals** that follow a racing line, brake for corners, overtake, and fight back in Arcade.
- **Two modes.** Grand Prix is pure racing. Arcade adds seven items, twin guns, oil, mines and boost pads.
- **Weather.** Dry, wet, or changeable, where a shower can arrive mid-race. Rain cuts grip for every driver, and the track dries along the racing line first.
- **Time of day.** Day, sunset, night, or day turning into night during the race, with floodlights and city lights switching on.
- **People and scenery.** 2,400 animated fans with faces and flags, marshals, photographers, pit crews, and sculpted terrain out to the horizon.
- **Damage and contact.** Hard hits cost speed and can knock off the front wing, which makes the car understeer.
- **Graphics settings** (Auto / Low / Medium / High) with bloom, colour grading, speed blur and FXAA. Auto drops a level if frames run long.
- Keyboard and gamepad. Best lap on each circuit is saved in your browser.

**Being added now** (merging in the next update):

- More circuits on Earth: a Nordic fjord under the aurora, the Patagonian Andes, an East African savanna and a Mediterranean cliff-town street circuit
- Space circuits on other planets, each with its own gravity
- Racing trucks as a third vehicle class
- Live commentary from a two-person booth
- More realistic people, mountains and sky
- Touch controls for phones
- Ghost car of your best lap
- Championship season across the circuits
- Instant replays with TV-style cameras
- Podium scene after the race
- Redesigned menu and HUD
- Full grids of 12 cars or 12 bikes

<!-- TODO(merge): when the features above are merged:
  1. Move each merged item into the Features list and delete this block.
  2. Run `node tools/readme-circuits.mjs` (rewrites the circuit count and table from src/circuits.js). Then fix the
     hand-written circuit wording: "on five continents" + the list of places in the first Features bullet, and add a
     planet/gravity column or a separate "Space circuits" table if the space circuits carry gravity in src/circuits.js.
  3. "Two vehicle classes" -> three (trucks); add a Trucks paragraph under Vehicles; add `?vehicle=truck` (check the
     real value in src/main.js) to URL options.
  4. "Five computer rivals" -> the real grid size (check src/main.js).
  5. Add the new circuit ids to the `?circuit=` list under URL options.
  6. Re-run `node tools/capture.mjs http://localhost:8765/` (consider adding a space-circuit and a truck shot to SHOTS).
-->

## Screenshots

| | |
|---|---|
| ![Night race under floodlights at Dune Lights](docs/shots/night-dune-lights.jpg) | ![Racing in the rain at Maple Ridge](docs/shots/rain-maple-ridge.jpg) |
| Night race under floodlights, Dune Lights | Full wet at Maple Ridge |
| ![Superbikes leaning through a corner at Cape Point](docs/shots/superbikes-cape-point.jpg) | ![Arcade mode on the Marina Quay street circuit](docs/shots/arcade-marina-quay.jpg) |
| Superbikes at Cape Point | Arcade mode at Marina Quay |
| ![Cockpit view at Palm Reef](docs/shots/cockpit-palm-reef.jpg) | ![Grandstand crowd at Lakeside Park](docs/shots/crowd-lakeside-park.jpg) |
| Cockpit view at Palm Reef | The grandstand at Lakeside Park |

## How it was built

Ankit built Apex Line by describing what he wanted to [Claude Code](https://claude.com/claude-code) in plain English: the circuits, how the cars and bikes should handle, what rain should do, what was wrong in each screenshot. The first commit is dated 30 December 2026; the first 11 commits, from an empty repository to <!-- circuits:count -->eight<!-- /circuits:count --> circuits with superbikes, weather and post-processing, span about 9.5 hours (30 Dec 16:45 to 31 Dec 02:11 ET).

**Parallel agents.** Larger changes were split across several Claude Code agents working at the same time on separate parts of the game: one on the track, one on the vehicles, one on the people and scenery, one on the weather. A second round is adding new circuits on Earth and in space, racing trucks, commentary, touch controls, the ghost car, the championship, replays, the podium, the menu and HUD, and the larger grids.<!-- TODO(merge): turn this into past tense and give the agent count only if it is recorded somewhere checkable. --> An orchestrating session hands out the work, merges each agent's branch, and runs every check below before anything is committed.

**Quality gates.** Every change has to pass these before it is merged:

| Gate | What it checks | Checks |
|---|---|---|
| `tests/sim.mjs` | Physics: impacts, slides, slipstream, spin recovery, grass, a six-car race | 46 |
| `tests/circuits.mjs` | Every circuit: lap length, track spacing, corner radius, then an AI race on each | 187 |
| `tests/arcade.mjs` | Arcade items, guns and hazards on two circuits | 80 |
| `tests/bikes.mjs` | Superbike performance, lean, crashes and races | 112 |
| `tests/weather.mjs` | Wet grip, AI in the wet, changeable showers, drying line | 31 |
| `tests/browser.mjs` | Boots the real game in headless Chrome, drives, steers, races a lap to the results screen, fails on any page error | 10 |

That is 466 checks; the five simulation suites run in Node without a browser in about a minute. On top of the tests:

- **Screenshot review.** Headless Chrome captures every circuit, and the screenshots are reviewed after each visual change.
- **Performance budgets.** Each graphics tier sets pixel ratio, shadow-map size (1024 / 2048 / 4096), terrain detail, scenery density and post-processing passes. On Auto, the game averages frame time over about two seconds and steps down a tier when it is above 22 ms.
- **Repeatable images.** The pictures in this README are produced by [`tools/capture.mjs`](tools/capture.mjs), which drives the game's clock frame by frame in headless Chrome.

**Size** (at the time of writing): 23 JavaScript modules in `src/` (9,279 lines), 6 test files (962 lines), one HTML page. three.js is the only dependency, vendored. No build step.

<!-- TODO(merge): recount modules, lines, tests and checks after the merge (run each test, count PASS lines; `cat src/*.js | wc -l`; `git rev-list --count HEAD`). -->

## Circuits

<!-- circuits:table -->
| Circuit | Region | Lap | Default time | Character |
|---|---|---|---|---|
| Lakeside Park | Alps, Europe | 3.45 km | Day | A classic mountain-lake circuit with a long start straight, quick direction changes and a loop above the water. |
| Dune Lights | Arabian Desert, Middle East | 5.19 km | Night | A floodlit desert speedway with a 1.3 km main straight into a heavy-braking hairpin, then fast sweepers across the dunes. |
| Marina Quay | Harbour city, Southeast Asia | 2.88 km | Sunset | A tight street circuit of right-angle junctions between close walls, with a pier hairpin that pokes out over the harbour. |
| Palm Reef | Caribbean coast | 3.63 km | Day | Flowing coastal sweepers along the beach road, broken up by one tight inland hairpin. |
| Maple Ridge | New England, North America | 3.70 km | Day | A narrow forest road of linked esses and rolling sweepers that rewards rhythm more than raw speed. |
| Red Gum Downs | Outback, Australia | 5.19 km | Day | A wide, fast plain circuit of long-radius bends where the cars run flat out for most of the lap. |
| Rani Bagh Ring | Rajasthan, India | 4.72 km | Sunset | A fast, flowing run through old palace grounds below a hill fort, with sweeping curves past the lake and two slow corners through the bazaar. |
| Cape Point Ring | Cape Town, South Africa | 4.79 km | Day | A coastal circuit of fast seaside sweepers along the Atlantic, a quick climb-and-dip through the esses and a tight hairpin at the mountain end. |
<!-- /circuits:table -->

The table is generated from `src/circuits.js` by `node tools/readme-circuits.mjs`. Any circuit can also be raced by day, at sunset, at night, or from day into night.

## Vehicles

Pick **Single-seater** or **Superbike** in the menu. Bikes lean into corners (up to about 57°), lift the front under hard acceleration and the rear under hard braking, and a big hit throws the rider off; after 2.5 s they remount on the track. Bikes are about 15% slower per lap than the cars. They race in Grand Prix and Arcade modes on every circuit. Add `?vehicle=bike` to the URL to start on bikes.

## Weather

Pick it in the menu. **Changeable** (the default) brings rain part-way through about one race in three: clouds roll in first, then "Rain! Grip is dropping". A shower may pass or set in for the rest of the race. When it stops, the track dries over a couple of minutes and the racing line dries first. **Dry** and **Wet** are also available. Rain affects every driver, cars and bikes alike: less grip, longer braking (laps about 11-19% slower in full wet), spray behind every car, a darker sky, a glossy road with puddles, rain lights, umbrellas in the stands and drops on the screen in the cockpit view.

## Arcade mode

**Guns.** Every car carries twin guns with 20 rounds. Hold **F** (or Ctrl, or the right bumper) to fire at the cars ahead. Each round that lands costs the target a little speed, and a burst of six quick hits spins it. The magazine refills every time you cross the start line, so spend it. Shields shrug off bullets, and nobody can fire in the first 4 seconds of a race. The computer drivers shoot too, when a rival is lined up in front of them. A computer car stuck for 3 seconds is put back on the track.

**Items.** Drive through the glowing drones to pick up an item. Cars further back get stronger ones.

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

Cars slide when pushed past the grip limit, and grip rises with downforce. Following another car gives you a slipstream on the straights, but dirty air costs grip in corners. Running onto the grass costs more the faster you go: drag, wheelspin, weaker brakes and lost downforce. Hitting walls or cars damages you: a hard hit can knock off the front wing, which makes the car understeer.

## Controls

| Key | Action |
|---|---|
| ↑ / W | Throttle |
| ↓ / S / Space | Brake (hold when stopped to reverse) |
| ← → / A D | Steer |
| F / Ctrl (hold) | Fire the twin guns (Arcade): 20 rounds a lap, refilled when you cross the line |
| X / Shift | Use your item (Arcade) |
| C | Chase or cockpit camera |
| R | Reset onto the track |
| P / Esc | Pause |
| M | Engine sound on/off (silent by default) |
| Gamepad | Left stick steers, right trigger drives, left trigger brakes |

<!-- TODO(merge): add touch controls and any new keys (replay, ghost, commentary on/off) once merged; check src/input.js and src/main.js handleKeys. -->

## URL options

Add these to the address, for example `?circuit=dune-lights&vehicle=bike&weather=wet`:

- `?circuit=<id>`: `lakeside-park`, `dune-lights`, `marina-quay`, `palm-reef`, `maple-ridge`, `red-gum-downs`, `rani-bagh`, `cape-point`
- `?vehicle=car|bike`, `?mode=arcade|gp`, `?laps=1|3|5`
- `?time=circuit|day|sunset|night`, `?weather=dry|wet|changeable`, `?seed=N` (fixed weather)
- `?quality=low|medium|high`, `?cam=cockpit`
- Testing: `?autostart` (skip the menu), `?auto` (the computer drives your car), `?ts=4` (time runs four times faster), `?debug`

## Run it yourself

```bash
git clone https://github.com/ankitmishra01/apex-line.git
cd apex-line
python3 -m http.server 8000
# open http://localhost:8000
```

Any static file server works. ES modules don't load from `file://`, so you do need a server.

### Tests

```bash
node tests/sim.mjs          # physics: impacts, slides, slipstream, spin recovery, six-car race
node tests/circuits.mjs     # every circuit: geometry checks + a six-car race
node tests/arcade.mjs       # Arcade: items, hits, hazards on two circuits
node tests/bikes.mjs        # superbikes: performance, lean, crashes, races
node tests/weather.mjs      # rain: wet grip, AI in the wet, changeable showers, drying line
python3 -m http.server 8742 & node tests/browser.mjs   # boots the game in headless Chrome and races a lap
```

### README images

```bash
python3 -m http.server 8765 &
node tools/capture.mjs http://localhost:8765/                 # all images and the GIF
node tools/capture.mjs http://localhost:8765/ --only=hero,gif # just some of them
node tools/readme-circuits.mjs                                # refresh the circuit table
```

`capture.mjs` needs Node 22+ and Google Chrome (set `CHROME=` to another path). It encodes the GIF with ffmpeg if it is installed and with its own encoder if not.

## How the code is organised

| File | What it does |
|---|---|
| `src/circuits.js` | The circuits: layout points, width, run-off, region, time of day |
| `src/themes.js`, `src/sky.js` | Region look (ground, trees, backdrop, water) and the time-of-day sky |
| `src/items.js` | Arcade mode: pickups, items, projectiles, hazards, boost pads, AI item use |
| `src/effects.js` | Sparks, tyre smoke, dust and flying debris |
| `src/track.js` | Builds the circuit from a closed spline, plus a racing line and a speed profile for the computer drivers |
| `src/physics.js` | Car and bike model: engine, drag, braking, grip that rises with downforce, grass, barriers, car-to-car contact |
| `src/ai.js` | Computer drivers: pure-pursuit steering on the racing line, braking to the speed profile, simple overtaking |
| `src/carMesh.js`, `src/bikeMesh.js` | The single-seater, and the superbike with its rider: steering, rolling wheels, lean |
| `src/world.js` | Asphalt, kerbs, barriers, start gantry with race lights, grandstands, trees, verge grass and stones |
| `src/terrain.js` | Sculpted far terrain from fractal noise: mountain ranges with snow, hills with woodland, dunes, mesas, the Cape's flat-topped mountain and the fort hill, coloured by height and slope with distance haze |
| `src/crowd.js` | 2,400 animated fans with faces, hair, caps and waving flags |
| `src/landmarks.js` | Local scenery for Rajasthan and Cape Town |
| `src/weather.js` | Dry / wet / changeable weather: rain, track water, drying line, cloud cover (seeded) |
| `src/rain.js` | Falling rain around the camera, computed on the GPU (one draw call) |
| `src/skids.js` | Skid marks from lock-ups and slides (ring buffer, fades over time) |
| `src/people.js` | Marshals with flags, photographers, pit crew and the starter |
| `src/post.js` | Post-processing in core three.js: HDR scene target, bloom, per-region colour grade, vignette, speed blur, FXAA |
| `src/quality.js` | Graphics setting (Auto / Low / Medium / High): pixel ratio, shadow size, post passes, scenery density |
| `src/main.js` | Game loop (fixed 120 Hz physics), race flow, cameras, HUD, minimap |
| `src/input.js`, `src/audio.js` | Keyboard and gamepad; engine note made with Web Audio, following RPM through an 8-speed gearbox |
| `tools/capture.mjs` | Makes the README images and GIF in headless Chrome |
| `tools/readme-circuits.mjs` | Writes the circuit table above from `src/circuits.js` |

## Licence

MIT. three.js is vendored in `vendor/` under its own MIT licence (`vendor/three-LICENSE`). The cars, circuits, items and names are original. It isn't affiliated with any racing series or game.
