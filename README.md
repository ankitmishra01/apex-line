# Apex Line

A 3D open-wheel racing game that runs in your browser. Race five computer drivers over 1, 3 or 5 laps of an original 3.5 km circuit, from a five-light standing start.

**Play it:** https://ankitmishra01.github.io/apex-line/

Built with [three.js](https://threejs.org/) and [Claude Code](https://claude.com/claude-code). No install, no build step, no tracking.

## Controls

| Key | Action |
|---|---|
| ↑ / W | Throttle |
| ↓ / S / Space | Brake (hold when stopped to reverse) |
| ← → / A D | Steer |
| C | Chase or cockpit camera |
| R | Reset onto the track |
| P / Esc | Pause |
| M | Engine sound on/off (silent by default) |
| Gamepad | Left stick steers, right trigger drives, left trigger brakes |

Tip: grip rises with speed, as with real downforce. The fast bends can be taken flat out, but the hairpin and the esses need hard braking. Your best lap is saved in the browser.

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
| `src/track.js` | Builds the circuit from a closed spline, plus a racing line and a speed profile for the computer drivers |
| `src/physics.js` | Arcade car model: engine, drag, braking, grip that rises with downforce, grass, barriers, car-to-car contact |
| `src/ai.js` | Computer drivers: pure-pursuit steering on the racing line, braking to the speed profile, simple overtaking |
| `src/carMesh.js` | The low-poly single-seater: nose, wings, sidepods, halo, steering and rolling wheels |
| `src/world.js` | Asphalt, kerbs, barriers, start gantry with race lights, grandstands, trees |
| `src/main.js` | Game loop (fixed 120 Hz physics), race flow, cameras, HUD, minimap |
| `src/audio.js` | Engine note made with Web Audio, following RPM through an 8-speed gearbox |

Debug URL options:
- `?auto`: the computer drives your car.
- `?ts=4`: runs time four times faster.
- `?autostart`, `?laps=5`, `?cam=cockpit`, `?debug`.

## Tests

```bash
node tests/sim.mjs          # track sanity + six computer cars race three laps (no browser)
python3 -m http.server 8742 & node tests/browser.mjs   # boots the game in headless Chrome and races a lap
```

## Licence

MIT. three.js is vendored in `vendor/` under its own MIT licence (`vendor/three-LICENSE`). The cars, track and names are original; this is not affiliated with any racing series.
