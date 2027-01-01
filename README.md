# Apex Line

A 3D open-wheel racing game in your browser. Race eleven computer drivers on twelve original circuits around the world. Pick **Arcade** to fight with items and dodge hazards, or **Grand Prix** for pure racing.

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

Pick **Single-seater**, **Superbike** or **Race truck** in the menu. Bikes lean into corners (up to about 57°), lift the front under hard acceleration and the rear under hard braking, and a big hit throws the rider off; after 2.5 s they remount on the track. Bikes are about 15% slower per lap than the cars. They race in Grand Prix and Arcade modes on every circuit. Add `?vehicle=bike` to the URL to start on bikes.

**Race trucks** are original cab-over tractor units (no trailer) in the team colours: 5,300 kg, a 160 km/h speed limiter, 0-100 km/h in about 5 s and water-cooled brakes that stop from 160 km/h in about 100 m, but fade a little when they get hot (above about 60 km/h you see the cooling water spray off the wheels). They are heavy to turn, their tall bodies roll 3-5° in the corners and pitch under braking and power, with the cab swaying a moment behind the chassis on its own springs, and their big frontal area gives a strong slipstream. In contact they lean on each other and push rather than bounce. Black diesel smoke puffs from the stacks on full throttle. Trucks race only trucks, in Grand Prix and Arcade, and lap about 30-50% slower than the cars (75% on Red Gum Downs, where the limiter holds them back on the long straights). The chase camera sits higher and further back; the cockpit view is from the driver's seat. With sound on (M) you hear a diesel note and the air brakes hiss. Add `?vehicle=truck` to the URL to start on trucks.

## Circuits

| Circuit | Region | Character |
|---|---|---|
| Lakeside Park | Alps, Europe | Mountain lake, long start straight |
| Dune Lights | Arabian desert | Floodlit at night, 1.3 km straight into a hairpin |
| Marina Quay | Harbour city, Southeast Asia | Tight street circuit at sunset, walls close |
| Palm Reef | Caribbean coast | Flowing seaside sweepers |
| Maple Ridge | New England | Autumn esses through the forest |
| Red Gum Downs | Australian outback | Wide and very fast |
| Rani Bagh Ring | Rajasthan, India | Fast and flowing below a hill fort, two slow bazaar corners |
| Cape Point Ring | Cape Town, South Africa | Atlantic sweepers, esses and a hairpin below a flat-topped mountain |
| Ravnfjord Ring | Fjord country, Norway | Dusk under the northern lights: fast sweepers by still water, a hairpin up the valley side |
| Cerro Viento | Patagonian Andes | Very long straights and high-speed kinks under granite spires, wide run-off, strong wind |
| Nyika Plains | East African savanna | Golden hour: flowing medium-speed bends, red-earth run-off, herds and a snow-capped volcano |
| Porto Lefko | Aegean island | Tight street circuit up a whitewashed hill town, a covered section and a fast sea-front straight |

Time of day can be the circuit's default (Ravnfjord starts at dusk, with the aurora coming out), day, sunset, night, or "day into night" during the race. Clouds drift, stars come out, and floodlights and city windows switch on as it gets dark.

The scenery is built to look like the real places. Mountains are sculpted from warped ridged noise with valleys carved in and a few passes of erosion, so cliffs shed scree. They are coloured by height, slope and hollows: meadows, dark conifer forest up to a ragged tree line, alpine grass, banded rock, and snow that blows off the ridges and lies longer in gullies. Dunes have sharp crests and steep slip faces. Mesas have red and cream strata under a dark caprock. Far ranges fade into the sky the way real ones do, turning bluer and paler with distance, and two hazier bands of distant ridges stand behind them. The sky has a bright horizon, a sun with a glow, sunset colour on the sun's side with the pink Belt of Venus opposite, high cirrus, sunlit cumulus with grey flat bases, and cloud shadows drifting over the land. At night it has stars, the Milky Way and a moon with a phase.

## Weather

Pick it in the menu. **Changeable** (the default) brings rain part-way through about one race in three:
clouds roll in first, then "Rain! Grip is dropping". A shower may pass or set in for the rest of the race.
When it stops, the track dries over a couple of minutes and the racing line dries first. **Dry** and **Wet**
are also available. Rain affects every driver, cars and bikes alike: less grip, longer braking (laps about
11-19% slower in full wet), spray behind every car, a darker sky, a glossy road with puddles, rain lights,
umbrellas in the stands and drops on the screen in the cockpit view. In the rain a grey stratus deck closes in with low scud under it, you can see rain curtains in the distance, visibility drops and the mountains fade, and drops splash on the ground around you. Heavy storms sometimes bring lightning (visual only). When a shower clears and the sun is low enough, a faint rainbow may appear.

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

## Tyres

Every driver's tyres wear, the computer drivers' included, on cars, bikes and trucks alike. Each wheel (four on a car or truck, two on a bike) tracks its tread wear, any flat spot, a little heat, and whether it is punctured. Tread wears from sliding past the tyre's grip limit, wheelspin, lock-ups, kerbs and distance. A tidy lap costs about 1-2% and a sawing, sliding lap about 10%. Worn rubber grips up to 12% less.

**Braking too hard can cause a puncture.** Stand on the brakes while the wheel is turned and a front tyre locks: hold it for more than a tenth of a second and it grinds a flat spot (the inside front on a car or truck, the front on a bike when you grab the front brake at lean). The faster and harder the lock-up, the deeper the spot, and trucks flat-spot about twice as fast. A flat spot shakes the car once per wheel turn and brakes a little worse. Deep flat spots that keep being braked on, big lock-ups over kerbs, tread worn past about 70%, and heavy hits on a wheel can puncture the tyre. The odds come from each car's own seeded dice, so a race with the same seed plays out the same way. A punctured car loses most of that wheel's grip, pulls toward the punctured side and tops out at about 120 km/h (a truck at about 85). The tyre squashes flat, the rubber shreds off after a few seconds, and then the rim throws sparks. A bike's front puncture makes the steering weave; a rear puncture lets the rear slide. Abuse a punctured bike and it lowsides, but it is usually rideable at a moderate pace.

The computer drivers use the same physics. Now and then they over-brake into a turn and lock up: about one braking zone in seven for Easy rivals and one in twenty for Hard. On worn or flat-spotted tyres they brake a little earlier, and with a puncture they slow down and keep off the racing line. Over a normal 3-lap race, about 1 car in 100 picks up a puncture. Your tyres show on the HUD damage diagram: each wheel is outlined green, amber or red by wear, a white bar marks a flat spot, and a punctured wheel flashes red. Captions call "Lock-up! Flat spot front-left" (at most every 4 s) and "Puncture! Rear-right", and the commentators call anyone's puncture. With sound on (M) you also hear a pop and the flat tyre flapping. Replays keep each tyre's state, the lock-up puffs and the rim sparks.

Repairs do not renew tyres: the R reset, the Arcade lap fix and part repairs leave them as they are. Only a pit stop fits new ones (`freshTyres` in `src/tyres.js`, called by the pit-stop code, which lives in its own module). If you stay out, a punctured car limps to the flag. For a driver aid, `tyreState(c)` summarises a car's tyres and `lockupRisk(c, input)` says how close the current braking is to flat-spotting a tyre. Circuits with lower gravity (`T.gF`) or slicker surfaces (`T.mu`) put less load into the rubber and wear it more slowly.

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
| R | Reset onto the track |
| P / Esc | Pause |
| M | Sound on/off: engine, tyres, other cars, crowd (silent by default; trucks add an air-brake hiss) |
| V | Commentary captions on/off |
| Gamepad | Left stick steers, right trigger drives, left trigger brakes |
| Touch | Drag anywhere on the left half to steer (a knob follows your thumb). Gas and Brake on the right, plus Fire and Item in Arcade. Cam, Reset and Pause sit top right; Sound and Menu are on the pause screen. Several fingers work at once |

The touch controls appear on touch screens and hide again when you use a keyboard or gamepad.

Your best lap on each circuit is saved in the browser, along with a ghost of it.

## Graphics

The **Graphics** menu setting (or `?quality=low|medium|high`) scales the detail. Low is the cheap path: no post-processing, plain ground and static trees. Medium and High add:

- **Ambient occlusion** from the depth buffer at half size, so cars sit on the road and walls, kerbs and tyre stacks meet the ground. It looks at opposite pairs of samples, so flat ground stays clean at any angle.
- **AgX tone curve** with a little extra contrast: bright paint and skies roll off to white instead of shifting hue, and shadows keep their detail. Exposure opens a little at night. `?tone=aces` shows the old curve and `?aodebug` shows the AO buffer.
- **Ground that doesn't repeat**: a second, rotated sample of the grass texture, light and dark patches at three sizes, drier yellow patches, and fine blade normals near the camera.
- **Wind**: tree canopies and palm fronds sway, each tree out of step with its neighbours.

- **Sun glare** when you look toward the sun: a soft veil, a faint streak and small lens ghosts, hidden when something blocks the sun.

After dark, the floodlights light pools of track (on every setting), cars and bikes light the road ahead and glow red behind, and on a wet track the lights leave long streaks on the asphalt (Medium/High). On Medium the nearest floodlight tower also casts real shadows, on High the nearest two. Tunnels (Porto Lefko) light a warm pool of road under each strip lamp, day and night.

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
| `src/circuits.js` | The twelve circuits: layout points, width, run-off, region, time of day |
| `src/themes.js`, `src/sky.js` | Region look (ground, trees, backdrop, water) and the time-of-day sky: an analytic dome with sun glow, sunset colours, stars, the Milky Way and the moon's phase. It also draws cirrus, a stratus deck, scud, distant ranges (`FAR_RANGES`), rain curtains, lightning and rainbows, plus lit billboard cumulus and cloud shadows (`addCloudShadows`), and the fjord's aurora |
| `src/items.js` | Arcade mode: pickups, items, projectiles, hazards, boost pads, AI item use |
| `src/effects.js` | Sparks, tyre smoke, dust, gravel plumes, instanced debris and loose parts, barrier responses (tyre-wall squash, energy blocks, guardrail spark trails), all in fixed pools sized by graphics quality |
| `src/feel.js` | Impact feedback: severity bands, camera trauma shake (smooth seeded noise), hit-stop, FOV punch, slow-motion crash cam, gamepad rumble, the HUD damage diagram |
| `src/track.js` | Builds the circuit from a closed spline, plus a racing line and a speed profile for the computer drivers |
| `src/physics.js` | Vehicle model (car, bike and truck specs): engine, drag, braking, grip that rises with downforce, grass, barriers, car-to-car contact; truck speed limiter, brake fade, body roll and low-bounce contact |
| `src/impact.js` | Impact model: severity bands, barrier types per section, contact numbers per class (car, bike, truck), part breakage and its handling cost, animation kicks, bike lowside / highside, the rider's ragdoll-lite slide |
| `src/tyres.js` | Tyre condition for every vehicle: per-wheel wear, flat spots from lock-ups, heat and seeded punctures; grip, braking, pull and speed-cap effects (physics `// TYRES` hooks); `tyreState` / `lockupRisk` for driver aids, `freshTyres` / `tyreNeedsPit` for pit stops; HUD marks, lock-up puffs, shredded rubber and rim sparks, deflated meshes, replay packing |
| `src/ai.js` | Computer drivers: pure-pursuit steering on the racing line, braking to the speed profile, simple overtaking |
| `src/carMesh.js` | The low-poly single-seater: nose, wings, sidepods, halo, steering and rolling wheels |
| `src/bikeMesh.js` | The superbike and rider: lean, wheelie, stoppie, tuck, crashes |
| `src/truckMesh.js` | The race truck: cab with livery and door numbers, grille, splitter, stacks, mirrors, driver in the cab; body roll with a lagging cab, diesel smoke and brake water spray |
| `src/world.js` | Asphalt, kerbs, barriers, start gantry with race lights, grandstands, trees, verge grass and stones |
| `src/terrain.js` | Sculpted far terrain: warped ridged noise, carved valleys and thermal erosion. Mountains, hills, dunes and mesas are kinds in a registry (`registerTerrain`). Colour comes from height, slope and curvature. The shader adds triplanar rock detail with bump, cloud shadows and aerial perspective (height fog that turns bluer with distance). Circuit kinds also include the Cape's flat-topped mountain and the fort hill, fjord cliffs, granite spires with a glacier, the savanna plain and its volcano, the Aegean hill |
| `src/crowd.js` | 2,400 animated fans with faces, hair, caps and waving flags |
| `src/landmarks.js` | Local scenery: the Rajasthan fort, Cape Town, fjord waterfalls and timber houses, Andes wind-bent shrubs and flags, savanna acacias, termite mounds and herds, the Aegean town, tunnel and harbour |
| `src/weather.js` | Dry / wet / changeable weather: rain, track water, drying line, cloud cover (seeded) |
| `src/rain.js` | Rain computed on the GPU: streaks round the camera, splashes on the ground, rain sheets in the middle distance (Medium/High) and lightning in heavy storms |
| `src/lights.js` | After dark: floodlight light pools on the track, real spot lights with shadows for the nearest towers (Medium 1, High 2), headlight cones and tail-light glows on every vehicle (`setLightProfile(kind, …)` for new vehicle kinds), light streaks on a wet track |
| `src/skids.js` | Skid marks: one ring-buffer mesh, faded in the shader, with soft edges and tread grooves |
| `src/people.js` | Marshals with flags, photographers, pit crew and the starter |
| `src/post.js` | Post-processing in core three.js: HDR scene target, depth-only ambient occlusion (contact shading under cars, at wall feet), bloom, sun glare, AgX tone curve, per-region colour grade, vignette, speed blur, FXAA |
| `src/materials.js` | Scenery surfaces: animated water that reflects the live sky, anti-tiling ground with grass normal detail, wind sway for trees, shadow tuning |
| `src/ghost.js` | Ghost car: 20 Hz lap recorder, compact encoding (quantised, delta-coded varints, base64), localStorage with a size budget, playback and live delta, see-through mesh |
| `src/championship.js` | Championship: season order, points tables for any grid size, standings with count-back, save and load |
| `src/quality.js` | Graphics setting (Auto / Low / Medium / High): pixel ratio, shadow size, post passes, scenery density; Auto starts phones on Low |
| `src/input.js` | Keyboard, gamepad and multi-touch controls |
| `src/replay.js` | Replay recorder (30 Hz ring buffer, any grid size) and the TV director: trackside, helicopter and onboard cameras |
| `src/podium.js` | Post-race podium: steps, backboard, confetti, camera swing |
| `src/grid.js` | The 12-slot starting grid shared by the race, the painted grid boxes and the tests |
| `src/lod.js` | Low graphics: only the 4 vehicles nearest the camera cast shadows, and small parts are hidden on vehicles beyond 120 m |
| `src/main.js` | Game loop (fixed 120 Hz physics), race flow, cameras, HUD (position tower, rev lights), minimap, menu track map |
| `src/audio.js` | Engine voices per vehicle class (`AUDIO_PROFILES`: car, bike, truck), virtual gearbox with shift events, master mute gate |
| `src/sfx.js` | Tyres, kerbs, surfaces, wind, impacts, nearest-three AI cars with Doppler and air absorption, tunnel/grandstand reverb, crowd, view mix and commentary ducking |
| `src/commentary.js` | Race commentary: watches positions, gaps, laps, incidents, Arcade events and weather; picks lines from template banks with priority, rate limiting and no repeats; lower-third captions and optional speechSynthesis voices |

Debug URL options:
- `?auto`: the computer drives your car.
- `?ts=4`: runs time four times faster.
- `__apex.watchReplay()`, `__apex.replaySeek(0..1)`, `__apex.replayShot('trackside'|'heli'|'onboard'|'chase')`, `__apex.exitReplay()`, `__apex.replay`, `__apex.replayFrames`: replay hooks for tests.
- `__apex.audioProbe()`: sound state for tests (gear, rpm, expected and measured engine fundamental, squeal level, voices, reverb zone); reads nothing until sound is on.
- `?autostart`, `?laps=5`, `?cam=cockpit`, `?debug`, `?circuit=marina-quay` (ids: lakeside-park, dune-lights, marina-quay, palm-reef, maple-ridge, red-gum-downs, rani-bagh, cape-point, ravnfjord-ring, cerro-viento, nyika-plains, porto-lefko), `?time=night`, `?mode=gp`, `?vehicle=bike|truck`, `?quality=low|medium|high`, `?weather=dry|wet|changeable`, `?seed=N` (fixed weather), `?shake=0|calm|1` (camera shake off / reduced / full), `?slowmo=0` (no hit-stop or slow motion), `?rumble=0`. `?ghostauto` lets `?auto` laps save a ghost (for testing).

## Tests

```bash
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
python3 -m http.server 8742 & node tests/browser.mjs   # boots the game in headless Chrome and races a lap
node tests/audio-browser.mjs   # (server running) renders engines offline: f0 per class, upshift dip, Doppler, muted RMS = 0; in game: no audio before M, pitch tracks rpm
```

## Licence

MIT. three.js is vendored in `vendor/` under its own MIT licence (`vendor/three-LICENSE`). The cars, circuits, items and names are original. It isn't affiliated with any racing series or game.
