# Apex Line

A 3D open-wheel racing game in your browser. Race eleven computer drivers on eight original circuits around the world. Pick **Arcade** to fight with items and dodge hazards, or **Grand Prix** for pure racing.

**Play it:** https://ankitmishra01.github.io/apex-line/

Built with [three.js](https://threejs.org/) and [Claude Code](https://claude.com/claude-code). There's no install, no build step and no tracking, and the game is silent unless you press M.

## The field

Twelve on the grid: you start from the back (slot 12) and the eleven computer drivers line up quickest first. Names, teams and liveries are all made up; bikes use the same roster.

| No. | Driver | Team | Colours |
|---|---|---|---|
| 7 | R. Okafor | Aqualis Racing | teal / white |
| 12 | E. Lindqvist | Nordhav Racing | sky blue / deep navy |
| 19 | L. Moreau | Norvel GP | navy / yellow |
| 21 | K. Mensah | Akoma GP | copper / cream |
| 28 | S. Tanaka | Hoshiro Works | magenta / black |
| 36 | Y. Haddad | Cedrus Racing | red / white |
| 42 | M. Ferreira | Verdanta Racing | lime / black |
| 58 | P. Raghavan | Suryan Motorsport | yellow / maroon |
| 64 | A. Novak | Morava Corse | purple / white |
| 71 | I. Valdivia | Andesta Corse | white / coral |
| 86 | H. Seo | Hanul Motorsport | graphite / aqua |
| 93 | You | Ember Works | orange / black |

The grid is two staggered columns, 8 m apart (98 m from pole to slot 12), painted with numbered boxes on every circuit (`src/grid.js`). The timing tower by the pits shows all twelve positions, and the pit crew wear the team colours.

## Championship

Pick **Championship** in the Mode menu to race a season: every circuit in a fixed order (or a short
season of four spread through the calendar), under Grand Prix rules. On the full 12-car grid the top ten score
25-18-15-12-10-8-6-4-2-1 (the table scales with the grid: a six-car grid would score 10-8-6-5-4-3).
After each race the results screen shows the season standings (points and wins) and a **Next race** button;
after the last race it crowns the champion. The season is saved in your browser, so **Continue season**
picks it up after a reload; **New season** starts again. The vehicle and lap count are fixed for the season.

## Ghost car

Every lap you drive is recorded. When a lap beats your best for that circuit, vehicle and rules (Arcade or
Grand Prix/Championship), it's saved in the browser, and from then on a see-through copy of your car (or bike)
drives that lap alongside you, starting each time you cross the line. It doesn't collide with anything and the
computer drivers, items and guns ignore it. Next to the lap times the HUD shows how far ahead (green, −0.31)
or behind (red, +0.42) you are against the ghost at the same point of the lap. Set **Ghost: Off** in the menu
to hide it. For a quiet run, set **Rivals: None (time trial)** to race alone. Ghosts are compact (about
12-17 KB a lap); all of them together are kept under about 200 KB, dropping the oldest first.
It also plays on phones and tablets: open the link, turn the phone sideways and use the on-screen touch controls. Phones start on Low graphics when Graphics is set to Auto.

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
| Rani Bagh Ring | Rajasthan, India | Desert circuit with local scenery |
| Cape Point Ring | Cape Town, South Africa | Coastal circuit under a flat-topped mountain |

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

## Commentary

Two made-up commentators call the race as it happens: **Callum Reade** on play-by-play and **Marisol Vey**, the analyst, who adds an opinion after the big moments. They call the lights and the getaway, passes and lead changes (naming the corner: "into Turn 4", "at the Turn 8 hairpin", "down the back straight"), close battles, your progress, fastest laps and personal bests, spins, contact, lost front wings, riders thrown off, Arcade hits and shield saves, rain arriving and the track drying, the final lap, photo finishes, the winner, the podium and your result against your grid slot. No line is repeated in a race, big news cuts in ahead of chatter, and there are gaps of silence.

Pick it in the menu: **Captions only** (the default), **Captions + voice** or **Off**. The choice is saved in the browser. Captions sit in a lower third with the speaker's name; press **V** to hide or show them. The voice uses your browser's built-in speech (nothing is downloaded or sent anywhere), two different voices where available, and the engine note dips while they talk. It only speaks when sound is on (**M**), so the game stays silent by default.

## After the race: podium and replay

When you cross the line the top three drive onto a podium in the pit lane (or beside the start straight)
while confetti in their colours comes down, and the results slide in next to it. **Watch replay** plays the
whole race back like a TV broadcast: the director cuts between 8 to 12 trackside cameras per circuit (placed on
the outside of the bends and on the long straights, zooming to keep the car framed), a helicopter shot and an
onboard camera. Follow the leader or yourself, play at ½×, 1× or 2×, drag the timeline, skip to the end or
exit back to the results. Keys: Space play/pause, ← → jump 5 s, End skip to the end, Esc or P exit.

The recorder keeps every car's position, heading, steering, wheel spin, brake light, bike lean, wheelie and
crash state at 30 Hz in a ring buffer covering the last 5 minutes (about 12 MB with 12 cars). Weather and
time of day aren't replayed: the replay shows the conditions at the finish.

## Menu and HUD

The menu shows the selected circuit as a large track map: the centre line is chalk where it's flat out and
amber where you brake, corners are numbered in race order, and a marker laps it at four times the speed the
computer drivers aim for. Pick the circuit from the thumbnails or the arrows; pick race type and vehicle from
the cards. In the race the left side shows your position and lap and a running order with the interval to the
leader (on short screens it shows the leaders plus you and the cars either side of you). Bottom right is
the rev lights, gear and speed; the rev lights flash at the shift point. Animations are switched off when your
system asks for reduced motion. With touch controls the speed moves to the bottom centre between the stick and
the pedals, and on a phone held sideways the minimap takes the running order's place.

## Driving

Cars slide when pushed past the grip limit, and grip rises with downforce. Following another car gives you a slipstream on the straights, but dirty air costs grip in corners. Hitting walls or cars damages you: a hard hit can knock off the front wing, which makes the car understeer.

## Crashes and barriers

Every contact is graded by its closing speed into the same bands the game uses everywhere: Touch (1.5-4 m/s),
Hit (4-12), Heavy (12-25) and Big (25+). Light rubbing behaves exactly as before; harder hits use the barrier
that is actually there. Each circuit section has its own barrier, picked from the same rules that build the
scenery: concrete on street and floodlit circuits and along the start straight, steel guardrail on the
countryside circuits, tyre walls outside the slowest corners, plastic energy blocks at street-circuit corners
after a fast straight, and a steel-and-foam wall outside fast corners under floodlights. Concrete bounces
the most and tyre walls and blocks catch the car; gravel traps slow you but are never walls.

Parts break at their own impact speed, once: a front wing endplate (10 m/s, a little front grip), the front
wing (20 m/s on the nose: understeer and a pull), a wheel corner (24 m/s: the car pulls and loses power), the
rear wing (20 m/s: less rear grip, a bit more top speed) and the sidepods (15 m/s: less downforce). A tap on
the rear quarter at 3-8 m/s with a sideways push spins the car round, and one hit can never add more than a
set amount of spin (car 7, bike 3, truck 1.5 rad/s). Superbikes crash as a lowside (front tucks under braking
and lean: the rider slides beside the bike) or a highside (the rear slides then grips, or a big hit: the rider
is thrown 1-2 m up and the fairing breaks); the rider slides on their own friction and only remounts once
they have stopped. Heavy trucks push other vehicles instead of bouncing off them and roll over only when tripped.

The feedback scales with the band. Heavy and Big hits shake the camera, widen the view for a moment and briefly slow time (at most 0.15 s). A Big crash cuts to a trackside camera in slow motion for about a second; press any key to skip it. Shards and loose wings and wheels scatter and come to rest. Tyre walls squash and stay pushed back, guardrails throw a trail of sparks, and gravel traps kick up dust. The small diagram next to your speed shows which parts are damaged, and lost parts are outlined. A gamepad rumbles on contact. The **Camera shake** menu option has three settings: Full, Reduced (light shake only, with no slow motion, freeze or zoom) and Off. Reduced is the default when your system asks for reduced motion.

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
| V | Commentary captions on/off |
| Gamepad | Left stick steers, right trigger drives, left trigger brakes |
| Touch | Drag anywhere on the left half to steer (a knob follows your thumb). Gas and Brake on the right, plus Fire and Item in Arcade. Cam, Reset and Pause sit top right; Sound and Menu are on the pause screen. Several fingers work at once |

The touch controls appear on touch screens and hide again when you use a keyboard or gamepad.

Your best lap on each circuit is saved in the browser, along with a ghost of it.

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
| `src/effects.js` | Sparks, tyre smoke, dust, gravel plumes, instanced debris and loose parts, barrier responses (tyre-wall squash, energy blocks, guardrail spark trails), all in fixed pools sized by graphics quality |
| `src/feel.js` | Impact feedback: severity bands, camera trauma shake (smooth seeded noise), hit-stop, FOV punch, slow-motion crash cam, gamepad rumble, the HUD damage diagram |
| `src/track.js` | Builds the circuit from a closed spline, plus a racing line and a speed profile for the computer drivers |
| `src/physics.js` | Arcade car model: engine, drag, braking, grip that rises with downforce, grass, barriers, car-to-car contact |
| `src/impact.js` | Impact model: severity bands, barrier types per section, contact numbers per class (car, bike, truck), part breakage and its handling cost, animation kicks, bike lowside / highside, the rider's ragdoll-lite slide |
| `src/ai.js` | Computer drivers: pure-pursuit steering on the racing line, braking to the speed profile, simple overtaking |
| `src/carMesh.js` | The low-poly single-seater: nose, wings, sidepods, halo, steering and rolling wheels |
| `src/world.js` | Asphalt, kerbs, barriers, start gantry with race lights, grandstands, trees, verge grass and stones |
| `src/terrain.js` | Sculpted far terrain from fractal noise: mountain ranges with snow, hills with woodland, dunes, mesas, the Cape's flat-topped mountain and the fort hill, coloured by height and slope with distance haze |
| `src/crowd.js` | 2,400 animated fans with faces, hair, caps and waving flags |
| `src/landmarks.js` | Local scenery for Rajasthan and Cape Town |
| `src/weather.js` | Dry / wet / changeable weather: rain, track water, drying line, cloud cover (seeded) |
| `src/rain.js` | Falling rain around the camera, computed on the GPU (one draw call) |
| `src/skids.js` | Skid marks from lock-ups and slides (ring buffer, fades over time) |
| `src/people.js` | Marshals with flags, photographers, pit crew and the starter |
| `src/post.js` | Post-processing in core three.js: HDR scene target, bloom, per-region colour grade, vignette, speed blur, FXAA |
| `src/ghost.js` | Ghost car: 20 Hz lap recorder, compact encoding (quantised, delta-coded varints, base64), localStorage with a size budget, playback and live delta, see-through mesh |
| `src/championship.js` | Championship: season order, points tables for any grid size, standings with count-back, save and load |
| `src/quality.js` | Graphics setting (Auto / Low / Medium / High): pixel ratio, shadow size, post passes, scenery density; Auto starts phones on Low |
| `src/input.js` | Keyboard, gamepad and multi-touch controls |
| `src/replay.js` | Replay recorder (30 Hz ring buffer, any grid size) and the TV director: trackside, helicopter and onboard cameras |
| `src/podium.js` | Post-race podium: steps, backboard, confetti, camera swing |
| `src/grid.js` | The 12-slot starting grid shared by the race, the painted grid boxes and the tests |
| `src/lod.js` | Low graphics: only the 4 vehicles nearest the camera cast shadows, and small parts are hidden on vehicles beyond 120 m |
| `src/main.js` | Game loop (fixed 120 Hz physics), race flow, cameras, HUD (position tower, rev lights), minimap, menu track map |
| `src/audio.js` | Engine note made with Web Audio, following RPM through an 8-speed gearbox |
| `src/commentary.js` | Race commentary: watches positions, gaps, laps, incidents, Arcade events and weather; picks lines from template banks with priority, rate limiting and no repeats; lower-third captions and optional speechSynthesis voices |

Debug URL options:
- `?auto`: the computer drives your car.
- `?ts=4`: runs time four times faster.
- `__apex.watchReplay()`, `__apex.replaySeek(0..1)`, `__apex.replayShot('trackside'|'heli'|'onboard'|'chase')`, `__apex.exitReplay()`, `__apex.replay`, `__apex.replayFrames`: replay hooks for tests.
- `?autostart`, `?laps=5`, `?cam=cockpit`, `?debug`, `?circuit=marina-quay`, `?time=night`, `?mode=gp`, `?vehicle=bike`, `?quality=low|medium|high`, `?weather=dry|wet|changeable`, `?seed=N` (fixed weather), `?shake=0|calm|1` (camera shake off / reduced / full), `?slowmo=0` (no hit-stop or slow motion), `?rumble=0`. `?ghostauto` lets `?auto` laps save a ghost (for testing).

## Tests

```bash
node tests/sim.mjs          # physics: impacts, slides, slipstream, spin recovery, 12-car race from the grid
node tests/circuits.mjs     # every circuit: geometry checks, the 12-slot grid fits, a 12-car race
node tests/arcade.mjs       # Arcade: items, hits, hazards on two circuits
node tests/bikes.mjs        # superbikes: performance, lean, crashes, races
node tests/impact.mjs       # impacts: severity bands, energy and momentum, restitution, barrier decel, yaw caps and the rear-quarter spin, parts, trucks, bike crash types, rider slide
node tests/weather.mjs      # rain: wet grip, AI in the wet, changeable showers, drying line
node tests/replay.mjs       # replay: ring buffer, interpolation, 6 and 12 cars, trackside cameras on every circuit
node tests/championship.mjs # championship points/standings for 6 and 12 cars, ghost encode/decode round trip and storage
node tests/commentary.mjs   # commentary: start, passes, lead changes, rain, final lap, finish; no repeats, rate limit (--print for transcripts)
node tests/feel.mjs         # impact feedback: trauma decay, hit-stop caps, reduced motion, deterministic shake, 200-impact pool stress
node tests/commentary-ui.mjs # commentary UI with stubs: never speaks muted or in captions/off mode, cancel, duck (also run by commentary.mjs)
python3 -m http.server 8742 & node tests/browser.mjs   # boots the game in headless Chrome and races a lap
```

## Licence

MIT. three.js is vendored in `vendor/` under its own MIT licence (`vendor/three-LICENSE`). The cars, circuits, items and names are original. It isn't affiliated with any racing series or game.
