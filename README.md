# Apex Line

**A 3D racing game that runs in the browser. Race single-seaters, superbikes or race trucks against eleven computer drivers on <!-- circuits:count -->eighteen<!-- /circuits:count --> original circuits on Earth and in space, in a one-off race or a full championship.**

**[Play it now](https://ankitmishra01.github.io/apex-line/)**: no install, no sign-up and no tracking. It works on phones too, and stays silent until you press M.

![Single-seaters racing at sunset on the Rani Bagh Ring](docs/hero.jpg)

![Gameplay: an Arcade race, a night race and superbikes](docs/gameplay.gif)

Ankit Mishra built Apex Line with [Claude Code](https://claude.com/claude-code), directing Claude and several AI agents working in parallel in plain English. See [How it was built](#how-it-was-built).

## Features

- **<!-- earth:num -->12<!-- /earth:num --> Earth circuits** on six continents, each with its own scenery, terrain and light. You race past an Alpine lake, a floodlit desert, a harbour street circuit, the Caribbean coast, a New England forest, the Australian outback, a Rajasthan palace ring, the Cape Town coast, a Norwegian fjord under the aurora, the Patagonian Andes, the East African savanna and an Aegean hill town.
- **<!-- space:num -->6<!-- /space:num --> space circuits** on invented worlds, from 0.25 g on an ice moon to 1.2 g on a volcanic planet. Gravity changes grip, braking and airtime for every driver, and each world has its own sky and its own alien spectators. The championship stays on Earth.
- **Four vehicle classes.** Single-seaters with downforce, slipstream and dirty air. Superbikes that lean up to about 57°, wheelie, stoppie and crash as a lowside or highside. 5,300 kg race trucks with a 160 km/h limiter, brake fade and body roll. 1.55 t V8 stock cars with a long bonnet, roll cage and big slipstream.
- **A full field of 12**, made-up drivers and teams, each with its own livery pattern, helmet design, number plate and part colours, shown again on the HUD and the podium. **Qualifying:** set a solo flying lap to earn your grid slot (the rivals' times come from real reference laps), or start from the back or a random slot. On your first visit a **How to drive** card shows the keys (or the touch controls) on that qualifying lap, and **Race again** keeps the grid you qualified for.
- **Championship** across the circuits on Earth (full season or a short one of four races), with points, standings and a save that survives a reload.
- **Ghost car** of your best lap on each circuit and vehicle, with a live gap shown on the HUD. **Time trial** if you'd rather drive alone.
- **Replays like a TV broadcast.** A director cuts between 8 to 12 trackside cameras per circuit, a helicopter and an onboard view. After the race the top three climb out on the **podium**: the winner jumps and lifts the trophy, second place shakes their head and then applauds, third celebrates, all with changing faces and close-up camera cuts. The drivers have tapered limbs, shoulders, gloved hands and boots, and the rank beside each name sits in an amber chip.
- **Live commentary** from two made-up commentators, a play-by-play caller and an analyst. They call passes and lead changes by corner name within about a second, crashes, rain and the finish, with real gaps of silence, as captions with an optional browser voice.
- **Two modes.** Grand Prix (the default) is pure racing. Arcade adds seven items, twin guns, oil, mines and boost pads, plus boosts: Charge Cells to collect, a Slide Charge for drifting, a Launch Boost off the line, and Nitro Pack, Overdrive and Ammo Crate pickups, with better items for drivers further back.
- **Weather and night.** It can be dry, wet or changeable, with showers mid-race, a track that dries along the racing line, and rain curtains, lightning and rainbows. Floodlights light pools of track after dark, cars light the road, and wet asphalt shows light streaks.
- **People.** Up to 2,400 fans: men, women and children of different builds and skin tones, dressed for the region and their team, with varied heights, hair, hats and poses. Each space world has its own alien species with individual markings that flash as the leader passes. They follow the cars with their heads, wave flags and stand up for the leader. Marshals in hi-vis carry flags and radios, photographers have long lenses, and every team has a pit crew in its own colours.
- **Crashes with consequences.** Every hit is graded by speed against the barrier that is really there (concrete, guardrail, tyre wall or energy blocks). Wings, wheels and sidepods break off at their own impact speeds and change the handling. Bikes throw their riders.
- **Crash feel.** Camera shake, a brief hit-stop, a slow-motion trackside cut for big crashes and a damage diagram on the HUD. All of it can be reduced or switched off.
- **Sound engine.** Every sound is synthesised from the physics, with no recordings: a V6, an inline-4 or a turbodiesel, gear changes, tyres, kerbs, Doppler pass-bys and the crowd. **It stays silent until you press M.**
- **Damage for every driver.** The same physics slows you and the computer drivers: lower top speed, less grip, a bent wheel that pulls, and a car that limps and smokes near the end. A wounded rival is a real chance to pass.
- **Tyres that wear and puncture.** Each wheel wears, locks up and flat-spots under heavy braking, and a hard hit or a long lock-up can cause a puncture, for you and the computer drivers alike.
- **Pit stops.** Press B (or BOX on touch) to come in for new tyres, a new front wing and body repairs. The pit crew acts out every stop (jacks, wheel changes, a new wing, the lollipop) for every vehicle class. The computer drivers box too, and a stop costs about 20 seconds.
- **Driving aids by difficulty.** Easy shows a colour-coded racing line, brake markers and overtaking and firing tips; Medium shows less; Hard shows none.
- **Plays anywhere.** Keyboard, gamepad or on-screen touch controls. Graphics run at Low, Medium or High, and Auto picks one for your device.


## Screenshots

| | |
|---|---|
| ![Night race under floodlights at Dune Lights](docs/shots/night-dune-lights.jpg) | ![Racing in the rain at Maple Ridge](docs/shots/rain-maple-ridge.jpg) |
| Night race under floodlights, Dune Lights | Full wet at Maple Ridge |
| ![Superbikes leaning through a corner at Cape Point](docs/shots/superbikes-cape-point.jpg) | ![Arcade mode on the Marina Quay street circuit](docs/shots/arcade-marina-quay.jpg) |
| Superbikes at Cape Point | Arcade mode at Marina Quay |
| ![Cockpit view at Palm Reef](docs/shots/cockpit-palm-reef.jpg) | ![Grandstand crowd at Lakeside Park](docs/shots/crowd-lakeside-park.jpg) |
| Cockpit view at Palm Reef | The grandstand at Lakeside Park |
| ![Pit crew changing wheels during a pit stop at Lakeside Park](docs/shots/pit-crew-lakeside-park.jpg) | ![Arcade mode with Launch Boost and Overdrive active at Marina Quay](docs/shots/arcade-boost-marina-quay.jpg) |
| Pit crew at work, Lakeside Park | Launch Boost and Overdrive in Arcade mode, Marina Quay |
| ![Three cars in different team liveries and helmets on the grid at Palm Reef](docs/shots/liveries-palm-reef.jpg) | ![Alien crowd of glowing floaters in the stands at Prism Grove](docs/shots/aliens-prism-grove.jpg) |
| Team liveries and helmets on the grid, Palm Reef | Alien crowd in the stands, Prism Grove |

## How it was built

Ankit built Apex Line by describing what he wanted to [Claude Code](https://claude.com/claude-code) in plain English: how the cars, bikes and trucks should handle, what rain should do, how a crowd should react, and what was wrong in each screenshot. The first commit is dated 30 December 2026. Release 1 shipped on 31 December after more than 100 commits, and Release 2 (damage, tyres, pit stops, driver aids and the space circuits) followed the same night.

**Parallel agents.** The work was split across several Claude Code agents, each on its own git worktree and branch, working at the same time on separate parts of the game. The first round covered the track, the vehicles, the people and scenery, and the weather. Later rounds covered the new circuits, race trucks, commentary, touch controls, the ghost car, the championship, replays and the podium, the menu and HUD, the 12-car grid, crash physics, crash feel, the sound engine, graphics and crowd realism. An orchestrating Claude Code session handed out the work, merged each branch into an integration branch, settled conflicts, and ran the checks below before anything reached `main`.

**Quality gates.** Every merge has to pass these. Counts are the PASS lines each suite printed at integrate 1f29d69 (`node tools/count-checks.mjs`):

<!-- checks:table -->
| Suite | What it checks | Checks |
|---|---|---|
| `tests/sim.mjs` | Physics: impacts, slides, slipstream, spin recovery, a 12-car race from the grid | 70 |
| `tests/circuits.mjs` | Every circuit: lap length, track spacing, corner radius, the grid fits, a 12-car race on each | 459 |
| `tests/arcade.mjs` | Arcade items, guns and hazards | 116 |
| `tests/bikes.mjs` | Superbike performance, lean, crashes and races | 144 |
| `tests/trucks.mjs` | Truck limiter, braking and fade, roll and cab lag, contact, 12-truck races | 152 |
| `tests/impact.mjs` | Severity bands, energy and momentum, barriers, yaw caps, parts, bike crash types | 57 |
| `tests/springs.mjs` | Suspension and body-motion springs: frequency, damping, stability | 67 |
| `tests/feel.mjs` | Shake decay, hit-stop caps, reduced motion, a 200-impact stress test | 71 |
| `tests/weather.mjs` | Wet grip, AI in the wet, changeable showers, drying line | 31 |
| `tests/replay.mjs` | Ring buffer, interpolation, 6 and 12 cars, trackside cameras on every circuit | 31 |
| `tests/championship.mjs` | Points and standings for 6 and 12 cars, ghost encoding and storage | 69 |
| `tests/commentary.mjs` | Calls for the start, passes, rain, final lap and finish; no repeats, rate limit | 60 |
| `tests/commentary-ui.mjs` | Never speaks when muted or set to captions only; cancel and ducking | 24 |
| `tests/audio.mjs` | Engine orders per class, gearbox ratios and shifts, silent by default | 70 |
| `tests/sfx.mjs` | Doppler, air absorption, tyre squeal gate, voice and node budgets, ducking | 44 |
| **15 Node suites** | | **1,465** |
<!-- /checks:table -->

The Node suites need no browser. On top of them:

- **Browser tests.** `tests/browser.mjs` boots the real game in headless Chrome, drives, steers and races to the results screen (cars still out show as running, and the table turns final once every car is home or 45 s after you finish), and fails on any page error. `tests/audio-browser.mjs` renders the engines offline and checks pitch, shift dips and Doppler, that the output is exactly silent when muted, and that no audio exists before M is pressed.
- **Screenshot review.** Headless Chrome captures every circuit, and the shots are reviewed after each visual change.
- **Performance budgets.** Each graphics tier sets the pixel ratio, shadow-map size (1024 / 2048 / 4096), terrain detail, scenery density and post-processing passes. On Auto, the game steps down a tier when a 2-second average frame takes over 22 ms, and steps back up after 10 seconds at a steady 60 fps (never to a tier that already had to step down that session, so it settles instead of see-sawing; a single load hitch does not count). Phones start on Low and never step up (heat and battery). On space circuits the alien crowd follows the tier live (simpler shapes and fewer fans), so a step down on Meridian Station cuts the crowd from about 1.36M to 0.12M triangles without reloading. Space scenery (habitat modules, solar wings, gantries, masts, tunnel rings) is merged once built, per material and per 400 m cell, so Meridian Station draws about 300 objects on Low instead of 570 while off-screen cells are still culled. On Low, only the 3 vehicles nearest the camera cast shadows; on Medium and High a vehicle more than 80 m from the camera casts none while racing (its shadow would be a few pixels in the far shadow cascade, and each one cost about 20 extra draw calls), and its small parts stop casting beyond 45 m.
- **Repeatable images.** The pictures above are made by [`tools/capture.mjs`](tools/capture.mjs), which drives the game's clock frame by frame in headless Chrome.

**Size at release 2:** 44 JavaScript modules in `src/` (22,997 lines), 24 test files (4,662 lines) and one HTML page. three.js is the only dependency, vendored. There is no build step.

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
| Ravnfjord Ring | Fjord country, Norway | 4.02 km | Dusk | A fjord-side road under dark cliffs and waterfalls: fast sweepers along the still water, a climb to a tight hairpin up the valley side, and a quick run back along the foot of the cliffs. Races start at dusk, with the northern lights overhead. |
| Cerro Viento | Patagonian Andes, South America | 4.92 km | Day | A wide, windswept plateau circuit below granite spires and a glacier: very long straights by a turquoise lake, high-speed kinks and huge run-off. |
| Nyika Plains | Savanna, East Africa | 3.12 km | Sunset | A flowing run across the golden grass plains, with linked medium-speed bends, red-earth run-off and a lone snow-capped volcano on the horizon. |
| Porto Lefko | Aegean island, Mediterranean | 2.70 km | Day | A tight street circuit climbing through a whitewashed hill town: a fast sea-front straight, then right-angle turns between close walls and a tunnel under the old town. |
<!-- /circuits:table -->

The table is generated from `src/circuits.js` by `node tools/readme-circuits.mjs`.

Time of day can be the circuit's default (Ravnfjord starts at dusk, with the aurora coming out), day, sunset, night, or "day into night" during the race. Clouds drift, an airliner's contrail sometimes crosses a clear sky (soft, breaking up with age and thinning toward the horizon), stars come out, and floodlights and city windows switch on as it gets dark.

The scenery is built to look like the real places. Mountains are sculpted from warped ridged noise with valleys carved in and a few passes of erosion, so cliffs shed scree. They are coloured by height, slope and hollows: meadows, dark conifer forest up to a ragged tree line, alpine grass, banded rock, and snow that blows off the ridges and lies longer in gullies. Dunes have sharp crests and steep slip faces. Mesas have red and cream strata under a dark caprock. Far ranges fade into the sky the way real ones do, turning bluer and paler with distance, and two hazier bands of distant ridges stand behind them. The sky has a bright horizon, a sun with a glow, sunset colour on the sun's side with the pink Belt of Venus opposite, high cirrus, sunlit cumulus with grey flat bases, and cloud shadows drifting over the land. At night it has stars, the Milky Way and a moon with a phase.

## Space circuits

Six invented worlds, grouped under **Space** in the circuit menu. Each has its own sky (starfields, planets,
moons, rings, nebulae and suns drawn in one dome shader), its own scenery and its own alien spectators.

| Circuit | World | Length | Gravity | Weather | Character |
|---|---|---|---|---|---|
| Ochre Mesa | Red desert planet Ruvane | 3.05 km | 0.38 g | Dust storms | Rust dunes and mesas below a vast shield volcano, a butterscotch sky with a small sun and two tiny moons, dust devils |
| Rimefall | Ice moon Nivra | 4.12 km | 0.25 g | None (airless) | A ringed gas giant fills a third of the black sky; a frozen sea with glowing fissures, geysers, polished-ice sectors with less grip |
| Cinder Reach | Volcanic world Pyrrhos | 3.16 km | 1.2 g | Ash storms | Night on black basalt between lava lakes and rivers, distant eruptions, falling ash and embers |
| Prism Grove | Crystal forest world Lumora | 3.39 km | 0.7 g | Rain | Giant translucent crystal spires, glowing plants and floating rocks under a gold sun and a teal sun |
| Meridian Station | Orbital ring habitat above Calder | 3.03 km | 1.0 g (spin) | None | Metal deck bands around the track with neon strips and tunnels; habitat modules, solar arrays and docking arms off the edges, the planet showing through the gaps, and the lit ring curving up into the sky at both ends |
| Driftstone | Asteroid belt of the Hesper system | 3.23 km | 0.6 g | None (airless) | Cratered regolith, kicker ramps that throw the cars into long low-gravity jumps, asteroids drifting across a bright nebula |

**Gravity.** A circuit may set `gravity` (a fraction of Earth's, default 1, so the Earth circuits drive exactly as
before). It scales the tyre load from weight (not downforce), engine traction, braking and how fast an airborne
car falls, and the computer drivers plan their speeds and braking with it, so low gravity means less grip, longer
braking and longer airtime. `surface` lowers grip on parts of a lap (polished ice) and `crests` mark jumps.
Bikes lean against the local gravity. Spectators on these circuits are aliens, one species per world: tall
long-necked dune striders, squat plated frost hobs with glowing blue spots, rock-skinned magma kin with glowing
cracks, translucent jellyfish-like drift bells floating over the stands, small many-eyed rock skitters clinging
to boulders, and a mix of all of them on the station. They wave, bob, jump and hold up glowing signs.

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

## Vehicles

Pick **Single-seater**, **Superbike**, **Race truck** or **Stock car** in the menu. Bikes lean into corners (up to about 57°), lift the front under hard acceleration and the rear under hard braking, and a big hit throws the rider off; after 2.5 s they remount on the track. Bikes are about 15% slower per lap than the cars. They race in Grand Prix and Arcade modes on every circuit. Add `?vehicle=bike` to the URL to start on bikes.

**Race trucks** are original cab-over tractor units (no trailer) in the team colours: 5,300 kg, a 160 km/h speed limiter, 0-100 km/h in about 5 s and water-cooled brakes that stop from 160 km/h in about 100 m, but fade a little when they get hot (above about 60 km/h you see the cooling water spray off the wheels). They are heavy to turn, their tall bodies roll 3-5° in the corners and pitch under braking and power, with the cab swaying a moment behind the chassis on its own springs, and their big frontal area gives a strong slipstream. In contact they lean on each other and push rather than bounce. Black diesel smoke puffs from the stacks on full throttle. Trucks race only trucks, in Grand Prix and Arcade, and lap about 30-50% slower than the cars (75% on Red Gum Downs, where the limiter holds them back on the long straights). The chase camera sits higher and further back; the cockpit view is from the driver's seat. With sound on (M) you hear a diesel note and the air brakes hiss. Add `?vehicle=truck` to the URL to start on trucks.

## Championship

Pick **Championship** in the Mode menu to race a season: the 12 Earth circuits in a fixed order (or a
short season of four spread through the calendar), under Grand Prix rules. The space circuits stay one-off races. On the full 12-car grid the top ten score
25-18-15-12-10-8-6-4-2-1 (the table scales with the grid: a six-car grid would score 10-8-6-5-4-3).
After each race the results screen shows the season standings (points and wins) and a **Next race** button;
points are given once the order is final (every car home, or 45 s after you finish, when the cars still out are
classified by where they are; leaving the results early classifies them at that moment);
after the last race it crowns the champion. The season is saved in your browser, so **Continue season**
picks it up after a reload; **New season** starts again. The vehicle and lap count are fixed for the season.

## Ghost car and time trial

Every lap you drive is recorded. When a lap beats your best for that circuit, vehicle and rules (Arcade or
Grand Prix/Championship), it's saved in the browser, and from then on a see-through copy of your car (or bike)
drives that lap alongside you, starting each time you cross the line. It doesn't collide with anything and the
computer drivers, items and guns ignore it. Next to the lap times the HUD shows how far ahead (green, −0.31)
or behind (red, +0.42) you are against the ghost at the same point of the lap. Set **Ghost: Off** in the menu
to hide it. For a quiet run, set **Rivals: None (time trial)** to race alone. Ghosts are compact (about
12-17 KB a lap); all of them together are kept under about 200 KB, dropping the oldest first.

## Weather

Pick it in the menu. **Changeable** (the default) brings rain part-way through about one race in three:
clouds roll in first, then "Rain! Grip is dropping". A shower may pass or set in for the rest of the race.
When it stops, the track dries over a couple of minutes and the racing line dries first. **Dry** and **Wet**
are also available. Rain affects every driver, cars and bikes alike: less grip, longer braking (laps about
11-19% slower in full wet), spray behind every car, a darker sky, a glossy road with puddles, rain lights,
umbrellas in the stands and drops on the screen in the cockpit view. In the rain a grey stratus deck closes in with low scud under it, you can see rain curtains in the distance, visibility drops and the mountains fade, and drops splash on the ground around you. Heavy storms sometimes bring lightning (visual only). When a shower clears and the sun is low enough, a faint rainbow may appear.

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

## Commentary

Two made-up commentators call the race as it happens: **Callum Reade** on play-by-play and **Marisol Vey**, the analyst, who adds an opinion after the big moments. They call the lights and the getaway, passes and lead changes (naming the corner: "into Turn 4", "at the Turn 8 hairpin", "down the back straight"), close battles, your progress, fastest laps and personal bests, spins, contact, lost front wings, riders thrown off, Arcade hits and shield saves, rain arriving and the track drying, the final lap, photo finishes, the winner, the podium and your result against your grid slot. No line is repeated in a race, big news cuts in ahead of chatter, and there are gaps of silence. Every waiting line is checked again at the moment it would be spoken: a "holds the lead into Turn 1" call whose leader has already lost the lead, or a pass that was undone, is dropped rather than read out over a screen that says otherwise. When Callum throws to Marisol ("Marisol, your thoughts?") her answer is held for her, so she always replies: big news (a lead change, the winner) can come in first once, after that only the final lap and the flag, and Callum does not throw to her again until she has answered. At most 10 lines are spoken in any 20 seconds, the tenth kept for the key calls. A "hairpin" is a bend that turns back on itself, or turns well past a right angle on a very tight radius; a 90-degree street corner is a right- or left-hander. Once the winner is home the booth stays on the finish (the podium, the results, you and the top three), a race that starts in the rain is not greeted with "here's the rain", a gap under a tenth is said as 0.1 seconds, never 0.0, and on a bike or truck grid the lines say bikes or trucks, not cars.

Pick it in the menu: **Captions only** (the default), **Captions + voice** or **Off**. The choice is saved in the browser. Captions sit in a lower third with the speaker's name; press **V** to hide or show them. The voice uses your browser's built-in speech (nothing is downloaded or sent anywhere), two different voices where available, and the engine note dips while they talk. It only speaks when sound is on (**M**), so the game stays silent by default.

## After the race: podium and replay

When you cross the line the top three drive onto a podium in the pit lane (or beside the start straight)
while confetti in their colours comes down, and the results slide in next to it. The table stays live while the
rest of the field finishes: cars still out show "Running, lap N" and fill in with their time or laps down as they
cross the line. **Race again** keeps the grid you qualified for (qualify again from the menu). **Watch replay** plays the
whole race back like a TV broadcast: the director cuts between 8 to 12 trackside cameras per circuit (placed on
the outside of the bends and on the long straights, zooming to keep the car framed), a helicopter shot (a long lens from about 37 m that keeps the car a sixth of the frame tall) and an
onboard camera. Follow the leader or yourself, play at ½×, 1× or 2×, drag the timeline, skip to the end or
exit back to the results. Keys: Space play/pause, ← → jump 5 s, End skip to the end, Esc or P exit.

The recorder keeps every car's position, heading, steering, wheel spin, brake light, bike lean, wheelie and
crash state at 30 Hz in a ring buffer covering the last 5 minutes (about 15.7 MB with 12 cars: 38 values per car per frame). Weather and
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
On touch screens the commentary caption docks at the top centre, clear of the stick, the pedals and BOX, and waits
while the How-to-drive card is up. Turning a phone upright during a race (or at the start lights) pauses it behind a
full-screen "turn your phone sideways" card, and the pause menu is waiting when you turn it back; the menu and the
results still work upright. On the results screen the caption moves to the top left on every screen size.

## Sound

The game is silent until you press **M** (or Sound on the pause screen); nothing audio-related is even created before that. Every sound is synthesised live with Web Audio from the physics; there are no recordings.

- **Engines** follow real engine orders: the single-seater is an even-firing 1.6 L V6 (600 Hz at 12,000 rpm), the superbike a crossplane inline-4 with the uneven half-order growl, and the race truck a 13 L inline-6 turbodiesel (125 Hz at 2,500 rpm) with turbo whistle. Separate on-throttle and off-throttle tones, firing-rate pulses, gear whine and turbo hiss.
- **Gear changes**: a virtual gearbox per vehicle shifts with hysteresis and drops the revs by the real gear ratio, so short low gears drop far and tall top gears barely move. Upshifts cut the sound briefly (a sharp crack on the car, an ignition-cut pop on the bike, a slow air-dump on the truck); downshifts blip the throttle, one per gear, spaced like a real braking chain into a hairpin; lifting at high revs gives overrun pops; the truck barks on its exhaust brake, hisses when the air brakes release and sits on a 160 km/h speed governor.
- **Tyres and surfaces**: squeal only when the tyres slide past their grip peak (not on every corner), a higher-pitched edge when they go well past it, scrub on lock-ups, traction-control stutter on slippery exits, kerb rumble at the stripe rate, grass swish, gravel stones and rumble, wind and road roar rising with speed.
- **Other cars**: the three nearest cars are heard with Doppler (an 8-semitone drop as one passes at 290 km/h), distance falloff, air absorption (far cars sound dull) and a whoosh on close passes.
- **Places and crowd**: slap echo by the grandstands, tunnel reverb wherever a circuit has a tunnel, a crowd that swells for overtakes, lead changes, crashes and the finish.
- **Mix**: onboard view brings up wind, tyres and gear whine and muffles other cars; the engine, other cars and crowd dip while the commentators speak; impacts dip the engine but never silence it. Pause, menus, replays and hidden tabs are silent.

## Driving

Cars slide when pushed past the grip limit, and grip rises with downforce. Following another car gives you a slipstream on the straights, but dirty air costs grip in corners. Hitting walls or cars damages you: a hard hit can knock off the front wing, which makes the car understeer.

## Damage

Damage works the same for every driver, you and the computer alike: the physics slows the damaged car, the AI
only drives it within its real limits (earlier braking, lower corner speeds). At 30% damage a lap costs about
2-3%, at 60% about 5-7% with a clear drop in top speed and a twitchy car, and from about 85% the car limps
(12-20% slower) and smokes. A lost front wing means understeer and 3-5% a lap; a wheel bent by a 12+ m/s
corner hit pulls to its side, wobbles and costs 3-6%. On a superbike a bent fork and a lost fairing work the
same way; trucks are built tougher and lose about half as much. A badly damaged AI car runs wide more often,
stops defending and moves off the line on a straight to let faster cars through. Damaged cars smoke from 60%
(darker from 85%) and a dragging part throws sparks, within a per-frame particle budget for each graphics
level, and the commentators call it: who is slowing, who has lost a wing, who is smoking badly.
`node tests/damage-measure.mjs` prints the numbers for car, bike and truck.

## Tyres

Every driver's tyres wear, the computer drivers' included, on cars, bikes and trucks alike. Each wheel (four on a car or truck, two on a bike) tracks its tread wear, any flat spot, a little heat, and whether it is punctured. Tread wears from sliding past the tyre's grip limit, wheelspin, lock-ups, kerbs and distance. A tidy lap costs about 1-2% and a sawing, sliding lap about 10%. Worn rubber grips up to 12% less.

**Braking too hard can cause a puncture.** Stand on the brakes while the wheel is turned and a front tyre locks: hold it for more than a tenth of a second and it grinds a flat spot (the inside front on a car or truck, the front on a bike when you grab the front brake at lean). The faster and harder the lock-up, the deeper the spot, and trucks flat-spot about twice as fast. A flat spot shakes the car once per wheel turn and brakes a little worse. Deep flat spots that keep being braked on, big lock-ups over kerbs, tread worn past about 70%, and heavy hits on a wheel can puncture the tyre. The odds come from each car's own seeded dice, so a race with the same seed plays out the same way. A punctured car loses most of that wheel's grip, pulls toward the punctured side and tops out at about 120 km/h (a truck at about 85). The tyre squashes flat, the rubber shreds off after a few seconds, and then the rim throws sparks. A bike's front puncture makes the steering weave; a rear puncture lets the rear slide. Abuse a punctured bike and it lowsides, but it is usually rideable at a moderate pace.

The computer drivers use the same physics. Now and then they over-brake into a turn and lock up: about one braking zone in seven for Easy rivals and one in twenty for Hard. On worn or flat-spotted tyres they brake a little earlier, and with a puncture they slow down and keep off the racing line. Over a normal 3-lap race, about 1 car in 100 picks up a puncture. Your tyres show on the HUD damage diagram: each wheel is outlined green, amber or red by wear, a white bar marks a flat spot, and a punctured wheel flashes red. Captions call "Lock-up! Flat spot front-left" (at most every 4 s) and "Puncture! Rear-right", and the commentators call anyone's puncture. With sound on (M) you also hear a pop and the flat tyre flapping. Replays keep each tyre's state, the lock-up puffs and the rim sparks.

Repairs do not renew tyres: the R reset, the Arcade lap fix and part repairs leave them as they are. Only a pit stop fits new ones (`freshTyres` in `src/tyres.js`, called by the pit-stop code, which lives in its own module). If you stay out, a punctured car limps to the flag. For a driver aid, `tyreState(c)` summarises a car's tyres and `lockupRisk(c, input)` says how close the current braking is to flat-spotting a tyre. Circuits with lower gravity (`T.gF`) or slicker surfaces (`T.mu`) put less load into the rubber and wear it more slowly.

## Pit stops

Every driver can come into the pits for repairs, on circuits that have a pit lane (everywhere a pit building
stands; with none there is no pit lane and no pit UI). Steer into the pit entry road on the pit side of the start
straight, or press **B** (touch: **BOX**, shown only when it matters) to arm a stop for your next pass; press B
again to pick Full repair or Tyres only, or again to cancel. The default repairs what is needed. Past the pit
line the **PIT LIMITER** holds you to 80 km/h (bikes 70, trucks 60); the pit lane is tarmac, walled off from the
track, and only opens at the entry and exit roads, so it can never be used as a short cut, and laps and positions
count normally when the lane crosses the start line. The last metres into your team's garage (the same box its
crew stands at), the stop and pulling out are automatic; on touch the whole lane is.

The crew fits what is needed, shown in a panel with a countdown: tyres 3 s (trucks 4 s, a bike 2.8 s per wheel),
a new front wing 4 s (in parallel with the tyres), body repairs 1.5 s per 10% damage, 1.5 s per other lost part,
bent wheels straightened with the tyres. A stop costs about 18-25 s in a car, lane included (tyres only about 19 s,
30% damage about 23 s). The car is held in its box while a car passes in the fast lane (no unsafe release), and
teammates queue short of the box. Computer drivers box at 45% damage, a lost front wing or wheel, a badly bent
wheel, or (when tyre data exists) a puncture or 80% wear, but not on the last lap unless crippled (75% damage,
a lost wheel or a puncture). The HUD suggests "Box this lap?" once per problem, shows the time the stop cost,
and the results table counts stops. Pits are on in normal races, championship, Arcade and 1-lap races; time trial
has none, and a ghost lap is any lap you drive, a stop included. **R only puts you back on the track: it never
repairs anything** (and you keep the respawn penalty).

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
and lean: the rider slides beside the bike) or a highside (the rear slides then grips, or a big hit from another vehicle: the rider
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
| B | Box this lap; again for Full repair / Tyres only / cancel |
| R | Reset onto the track (never repairs: box for that) |
| P / Esc | Pause |
| M | Sound on/off: engine, tyres, other cars, crowd (silent by default; trucks add an air-brake hiss) |
| V | Commentary captions on/off |
| Gamepad | Left stick steers, right trigger (or A) drives, left trigger (or B / X) brakes, RB fires, LB uses your item, Y switches camera, D-pad down boxes, Back resets. **Start** is go and stop: it starts the race from the menu (A works there too), races again from the results, pauses and resumes, and leaves a replay. D-pad left/right picks the circuit in the menu |
| Touch | Drag anywhere on the left half to steer (a knob follows your thumb). Gas and Brake on the right, plus Fire and Item in Arcade, and BOX when a stop makes sense. Cam, Reset and Pause sit top right; Sound and Menu are on the pause screen. Several fingers work at once |

The touch controls appear on touch screens and hide again when you use a keyboard or gamepad. It also plays on phones and tablets: open the link, turn the phone sideways and use the on-screen touch controls. Phones start on Low graphics when Graphics is set to Auto.

**Driving aids** (menu setting, or `?assist=full|light|off`; saved in the browser). Auto follows Rivals: Easy gets Full, Medium and time trial get Light, Hard gets Off.

- **Full**: a racing line on the road for the next 150-250 m, green where you can accelerate, amber where you should ease off and red where you must brake at your current speed. Before each corner, red chevrons on the road mark your braking point, an amber dot marks the apex, and a short hint counts down ("Turn 4 · Brake in 120 m → 95 km/h", then "Brake", "Turn in", "On throttle"). It also tells you when to pass ("Overtake on the inside into Turn 4", "Slipstream: pull out now"), and in Arcade when a clear shot is lined up ("Fire now (F)"). If you arrive far too fast, it adds a little brake (at most a third of the pedal).
- **Light**: short dashes of the line only in braking and turn-in zones, the brake chevrons, the inside-overtake cue and the Arcade fire cue. No brake help.
- **Off**: nothing.

The aids are only for your car. The line and hints follow your vehicle (bikes and trucks brake earlier), the rain and the circuit's grip. They never show in replays, on the podium or for the ghost, and they don't change the computer drivers.

Your best lap on each circuit is saved in the browser, along with a ghost of it.


## Graphics

The **Graphics** menu setting (or `?quality=low|medium|high`) scales the detail. Low is the cheap path: no post-processing, plain ground and static trees. Medium and High add:

- **Ambient occlusion** from the depth buffer at half size, so cars sit on the road and walls, kerbs and tyre stacks meet the ground. It looks at opposite pairs of samples, so flat ground stays clean at any angle.
- **AgX tone curve** with a little extra contrast: bright paint and skies roll off to white instead of shifting hue, and shadows keep their detail. Exposure opens a little at night. `?tone=aces` shows the old curve and `?aodebug` shows the AO buffer.
- **Ground that doesn't repeat**: a second, rotated sample of the grass texture, light and dark patches at three sizes, drier yellow patches, and fine blade normals near the camera.
- **Wind**: tree canopies and palm fronds sway, each tree out of step with its neighbours.

- **Sun glare** when you look toward the sun: a soft veil, a faint streak and small lens ghosts, hidden when something blocks the sun.

After dark, the floodlights light pools of track (on every setting), cars and bikes light the road ahead and glow red behind, and on a wet track the lights leave long streaks on the asphalt (Medium/High). On Medium the nearest floodlight tower also casts real shadows, on High the nearest two. Tunnels (Porto Lefko) light a warm pool of road under each strip lamp, day and night.

On every setting, water shows animated ripples and reflects the live sky (Fresnel, sun glint), and shadows stay attached to the car.

**High** adds:

- **Cascaded sun shadows.** The sun is a `SunLight` (a three.js r188 addon) with two shadow maps of 2,048 texels that are fitted to the view every frame: a sharp near one for the cars and kerbs, and a far one so grandstands, gantries, pit buildings and trees still cast shadows out to 160 m (further out only added shadow draw calls for shadows too small to see). Cars more than 80 m away skip the shadow pass while racing (see Performance budgets). Medium and Low keep one shadow box that follows your car.
- MSAA, more AO samples and the speed blur.

**Built structures** on every setting: grandstands are cast concrete with formwork seams, panel joints, broad stains and rain streaks running down the walls, dark undersides and shade where the walls meet the ground and under the roof. Roofs are corrugated sheet metal with a rounded capping along the fascia and a drip edge, and the pit buildings have painted cladding panels. Low keeps only the dark undersides and ground shade.

**Asphalt** reads as an even dark grey at race distance (the aggregate contrast is about 40% lower than before), with the fine stones only close to the camera, a darker rubbered racing line, tyre marbles off line in corners and braking marks before the slow corners. The road maps are filtered at 16x anisotropy so they don't shimmer at grazing angles.

## URL options

Add these to the address, for example `?circuit=cerro-viento&vehicle=truck&weather=wet`:

- `?circuit=<id>`: <!-- circuits:ids -->`lakeside-park`, `dune-lights`, `marina-quay`, `palm-reef`, `maple-ridge`, `red-gum-downs`, `rani-bagh`, `cape-point`, `ravnfjord-ring`, `cerro-viento`, `nyika-plains`, `porto-lefko`, `ochre-mesa`, `rimefall`, `cinder-reach`, `prism-grove`, `meridian-station`, `driftstone`<!-- /circuits:ids -->
- `?vehicle=car|bike|truck|stock`, `?grid=quali|back|random`, `?mode=arcade|gp|championship`, `?laps=1|3|5`
- `?time=circuit|day|sunset|night`, `?weather=dry|wet|changeable`, `?seed=N` (fixed weather)
- `?quality=low|medium|high`, `?cam=cockpit`
- `?shake=0|calm|1` (camera shake off / reduced / full), `?slowmo=0` (no hit-stop or slow motion), `?rumble=0`
- Testing: `?autostart` (skip the menu), `?auto` (the computer drives your car), `?ts=4` (time runs four times faster; at most 8), `?debug` (a live state line for tests; never shown without it), `?ghostauto` (lets `?auto` laps save a ghost), `?tone=aces`, `?aodebug`, `?aa=smaa` (SMAA, a three.js r188 addon, instead of FXAA as the last pass: it finds real edges, so fence wires and thin wings stay clean while the asphalt keeps its detail, but costs about 5 fps, so it is off by default), `?sun=single` (High with one shadow box instead of the cascades, for comparisons)
- Test hooks: `__apex.watchReplay()`, `__apex.replaySeek(0..1)`, `__apex.replayShot('trackside'|'heli'|'onboard'|'chase')`, `__apex.exitReplay()`, `__apex.audioProbe()`, `__apex.pits`, `__apex.box(plan)`, `__apex.pitCar(k, plan)`, `__apex.setDamage(k, d, wing)`, `__apex.pitPoint(rel, m)`, `__apex.view(pos, at, fov)` (free camera)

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
node tools/count-checks.mjs  # runs every Node suite below and prints the checks table
bash tests/run-all.sh       # runs every Node suite and prints pass/fail per file
node tests/boot.mjs         # boot robustness: unknown ?quality= / saved values fall back to Auto, every storage call guarded, the boot error's settings reset
node tests/gamepad.mjs      # gamepad: every one-shot button (Start, Back, LB, Y, D-pad, A) sends its code once per press, and the game acts on each
node tests/sim.mjs          # physics: impacts, slides, slipstream, spin recovery, 12-car race from the grid
node tests/circuits.mjs     # every circuit: geometry checks, the 12-slot grid fits, a 12-car race
node tests/arcade.mjs       # Arcade: items, hits, hazards on two circuits
node tests/bikes.mjs        # superbikes: performance, lean, crashes, races
node tests/trucks.mjs       # race trucks: limiter, braking and fade, body roll and cab lag, contact, 12-truck races, lap ratio vs cars, Arcade, mesh
node tests/impact.mjs       # impacts: severity bands, energy and momentum, restitution, barrier decel, yaw caps and the rear-quarter spin, parts, trucks, bike crash types, rider slide
node tests/tyres.mjs        # tyres: smooth-lap wear, lock-up flat spots (car, truck, bike), seeded punctures under abuse, speed cap and pull, AI wear and lock-ups by skill, puncture share, replay round trip
node tests/weather.mjs      # rain: wet grip, AI in the wet, changeable showers, drying line
node tests/replay.mjs       # replay: ring buffer, interpolation, 6 and 12 cars, trackside cameras on every circuit
node tests/championship.mjs # championship points/standings for 6 and 12 cars, ghost encode/decode round trip and storage
node tests/commentary.mjs   # commentary: start, passes, lead changes, rain, final lap, finish; no repeats, rate limit (--print for transcripts)
node tests/feel.mjs         # impact feedback: trauma decay, hit-stop caps, reduced motion, deterministic shake, 200-impact pool stress
node tests/commentary-ui.mjs # commentary UI with stubs: never speaks muted or in captions/off mode, cancel, duck (also run by commentary.mjs)
node tests/audio.mjs       # engine orders, per-class profiles, gearbox sweep/ratios/hysteresis/downshift chains, silent by default
node tests/sfx.mjs         # Doppler, air absorption, squeal gate, kerb/stone rates, voice ranking, node and one-shot budgets, ducking
node tests/damage.mjs       # damage: lap-time bands per state (car, bike, truck), same physics for player and AI, overtaking a damaged car, smoke budget, booth, determinism
node tests/pits.mjs         # pit stops: right garage, service times, repairs, total loss, laps through the line, limiter, AI, queue, unsafe release, hooks, every circuit
node tests/assist.mjs      # driving aids: levels, line colour, brake points per vehicle, overtake cue, same AI lap times on/off, clear()
node tests/graphics.mjs    # graphics wiring: SunLight cascades on High only, vendored addons (notice, imports), concrete/sheet structures in metre uvs, asphalt anisotropy, SMAA only with ?aa=smaa, canvas textures written in sRGB (no dark-green verge), no NaN in the sky shaders
python3 -m http.server 8742 & node tests/browser.mjs   # boots the game in headless Chrome and races a lap
node tests/budget.mjs [low|medium]   # (server running) triangles per frame incl. shadow pass on every circuit, Earth and space, vs TRI_BUDGET in src/quality.js (Low cap 550k, target 500k; Medium 1.3M)
node tests/audio-browser.mjs   # (server running) engine pitch, shift dips, Doppler, silence before M
```

### README images

```bash
python3 -m http.server 8765 &
node tools/capture.mjs http://localhost:8765/                 # hero, social preview, 6 screenshots, GIF
node tools/capture.mjs http://localhost:8765/ --only=hero,gif # just some of them
node tools/readme-circuits.mjs                                # refresh the circuit count, ids and table
```

`capture.mjs` needs Node 22+ and Google Chrome (set `CHROME=` for another path). It encodes the GIF with ffmpeg when that is installed, and with its own encoder when it isn't.

## How the code is organised

| File | What it does |
|---|---|
| `src/circuits.js` | The circuits: layout points, width, run-off, region, time of day |
| `src/themes.js`, `src/sky.js` | Region look (ground, trees, backdrop, water) and the time-of-day sky: an analytic dome with sun glow, sunset colours, stars, the Milky Way and the moon's phase. It also draws cirrus, a stratus deck, scud, distant ranges (`FAR_RANGES`), rain curtains, lightning and rainbows, plus lit billboard cumulus and cloud shadows (`addCloudShadows`), and the fjord's aurora |
| `src/items.js` | Arcade mode: pickups, items, projectiles, hazards, boost pads, AI item use |
| `src/effects.js` | Sparks, tyre smoke, dust, gravel plumes, instanced debris and loose parts, barrier responses (tyre-wall squash, energy blocks, guardrail spark trails), all in fixed pools sized by graphics quality |
| `src/springs.js` | Damped springs for body motion: suspension pitch, roll and heave, driver and rider heads, the truck cab |
| `src/feel.js` | Impact feedback: severity bands, camera trauma shake (smooth seeded noise), hit-stop, FOV punch, slow-motion crash cam, gamepad rumble, the HUD damage diagram |
| `src/track.js` | Builds the circuit from a closed spline, plus a racing line and a speed profile for the computer drivers |
| `src/physics.js` | Vehicle model (car, bike and truck specs): engine, drag, braking, grip that rises with downforce, grass, barriers, car-to-car contact; truck speed limiter, brake fade, body roll and low-bounce contact |
| `src/impact.js` | Impact model: severity bands, barrier types per section, contact numbers per class (car, bike, truck), part breakage and its handling cost, animation kicks, bike lowside / highside, the rider's ragdoll-lite slide |
| `src/ai.js` | Computer drivers: pure-pursuit steering on the racing line, braking to the speed profile, simple overtaking |
| `src/assist.js` | Driving aids for the player (Full / Light / Off): the speed-coloured racing line (one ribbon mesh, vertex colours rewritten in place), brake chevrons, apex dot, the HUD hint (corner coaching, overtake, Arcade fire), Full's gentle brake help. Reads the optional `T.mu` / `T.gF` grip and gravity |
| `src/carMesh.js` | The low-poly single-seater: nose, wings, sidepods, halo, steering and rolling wheels |
| `src/bikeMesh.js` | The superbike and rider: lean, wheelie, stoppie, tuck, crashes |
| `src/truckMesh.js` | The race truck: cab with livery and door numbers, grille, splitter, stacks, mirrors, driver in the cab; body roll with a lagging cab, diesel smoke and brake water spray |
| `src/world.js` | Asphalt, kerbs, barriers, start gantry with race lights, grandstands, trees, verge grass and stones |
| `src/terrain.js` | Sculpted far terrain: warped ridged noise, carved valleys and thermal erosion. Mountains, hills, dunes and mesas are kinds in a registry (`registerTerrain`). Colour comes from height, slope and curvature. The shader adds triplanar rock detail with bump, cloud shadows and aerial perspective (height fog that turns bluer with distance). Circuit kinds also include the Cape's flat-topped mountain and the fort hill, fjord cliffs, granite spires with a glacier, the savanna plain and its volcano, the Aegean hill |
| `src/crowd.js` | Up to 2,400 fans: sculpted bodies (men, women, children; varied height, build and skin tone), heads with a face atlas, hair styles, caps, beanies and sun hats, sunglasses on sunny circuits, jackets, hoodies, scarves and team merch with fabric folds. They breathe, sway, clap, wave, fly flags, turn their heads to follow the cars, and stand up and cheer when the leader or the player goes by. Full detail near the camera, a lighter body further off and a single merged mesh in the distance, per 36 m cell |
| `src/landmarks.js` | Local scenery: the Rajasthan fort, Cape Town, fjord waterfalls and timber houses, Andes wind-bent shrubs and flags, savanna acacias, termite mounds and herds, the Aegean town, tunnel and harbour |
| `src/spacesky.js` | Skies of the space circuits: one dome shader with stars, nebula, suns, lit moons and planets (gas bands, oceans, rings with shadows, atmosphere rims) and the station ring; lights and fog per world |
| `src/space.js` | Scenery of the space circuits: dunes, mesas and the shield volcano, ice fissures and geysers, lava lakes and eruptions, crystal spires, station modules and tunnels, asteroids and jump ramps; dust and ash storms; static scenery merged per material and 400 m cell (`bakeStatic`) |
| `src/aliens.js` | Alien spectators for the space circuits: six original species, instanced, animated in the vertex shader |
| `src/weather.js` | Dry / wet / changeable weather: rain, track water, drying line, cloud cover (seeded) |
| `src/rain.js` | Rain computed on the GPU: streaks round the camera, splashes on the ground, rain sheets in the middle distance (Medium/High) and lightning in heavy storms |
| `src/lights.js` | After dark: floodlight light pools on the track, real spot lights with shadows for the nearest towers (Medium 1, High 2), headlight cones and tail-light glows on every vehicle (`setLightProfile(kind, …)` for new vehicle kinds), light streaks on a wet track |
| `src/skids.js` | Skid marks: one ring-buffer mesh, faded in the shader, with soft edges and tread grooves |
| `src/people.js` | Marshals in hi-vis overalls with flags and radios, photographers with long lenses on monopods, a pit crew per team in front of its garage (wheel guns, tyre carriers, crew chief) and the starter |
| `src/post.js` | Post-processing in core three.js: HDR scene target, depth-only ambient occlusion (contact shading under cars, at wall feet), bloom, sun glare, AgX tone curve, per-region colour grade, vignette, speed blur, FXAA (SMAA with `?aa=smaa`) |
| `src/materials.js` | Scenery surfaces: animated water that reflects the live sky, anti-tiling ground with grass normal detail, wind sway for trees, asphalt aggregate close up, `structureDetail` (cast concrete and sheet-metal roofs for grandstands and pit buildings), shadow tuning (including the High cascades) |
| `vendor/addons/` | three.js r188 addons, copied unchanged except for their import paths: `SunLight.js` + `SunLightShadow.js` (cascaded sun shadows on High), `SMAAPass.js` + `SMAAShader.js` + `Pass.js` (SMAA with `?aa=smaa`) |
| `src/ghost.js` | Ghost car: 20 Hz lap recorder, compact encoding (quantised, delta-coded varints, base64), localStorage with a size budget, playback and live delta, see-through mesh |
| `src/championship.js` | Championship: season order, points tables for any grid size, standings with count-back, save and load |
| `src/quality.js` | Graphics setting (Auto / Low / Medium / High): pixel ratio, shadow size, post passes, scenery density; Auto starts phones on Low |
| `src/input.js` | Keyboard, gamepad (sticks, triggers and edge-detected one-shot buttons) and multi-touch controls |
| `src/replay.js` | Replay recorder (30 Hz ring buffer, any grid size) and the TV director: trackside, helicopter and onboard cameras |
| `src/podium.js` | Post-race podium: steps, backboard, confetti, camera swing |
| `src/grid.js` | The 12-slot starting grid shared by the race, the painted grid boxes and the tests |
| `src/lod.js` | Low graphics: only the 4 vehicles nearest the camera cast shadows, and small parts are hidden on vehicles beyond 120 m |
| `src/forceCrash.js` | Test and debug only: forces a crash on a vehicle so the animation can be checked |
| `src/main.js` | Game loop (fixed 120 Hz physics), race flow, cameras, HUD (position tower, rev lights), minimap, menu track map |
| `src/audio.js` | Engine voices per vehicle class (`AUDIO_PROFILES`: car, bike, truck), virtual gearbox with shift events, master mute gate |
| `src/sfx.js` | Tyres, kerbs, surfaces, wind, impacts, nearest-three AI cars with Doppler and air absorption, tunnel/grandstand reverb, crowd, view mix and commentary ducking |
| `src/pits.js` | Pit stops: the lane (entry and exit roads, limiter, walls with gaps), the autopilot into the team's box, service plan and times, unsafe-release hold, teammate queue, AI decisions, `pitAdvice(c)`, `registerPitService(fn)` / `pitService(c, plan)` hook for tyre models, crew targets |
| `src/tyres.js` | Tyre condition for every vehicle: per-wheel wear, flat spots from lock-ups, heat and seeded punctures; grip, braking, pull and speed-cap effects (physics `// TYRES` hooks); `tyreState` / `lockupRisk` for driver aids, `freshTyres` / `tyreNeedsPit` for pit stops; HUD marks, lock-up puffs, shredded rubber and rim sparks, deflated meshes, replay packing |
| `src/commentary.js` | Race commentary: watches positions, gaps, laps, incidents, Arcade events and weather; picks lines from template banks with priority, rate limiting and no repeats; lower-third captions and optional speechSynthesis voices |
| `tools/capture.mjs` | Makes the README images and GIF in headless Chrome |
| `tools/readme-circuits.mjs` | Writes the circuit count, ids and table in this README from `src/circuits.js` |
| `tools/count-checks.mjs` | Runs the Node test suites and prints the checks table |

## Licence

MIT. three.js is vendored in `vendor/` under its own MIT licence (`vendor/three-LICENSE`), and so are five of its r188 addons in `vendor/addons/` (SunLight, SunLightShadow, SMAAPass, SMAAShader, Pass; each file says where it came from). The cars, bikes, trucks, circuits, drivers, teams, commentators, items and names are original. It isn't affiliated with any racing series or game.
