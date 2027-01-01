// Open-wheel car physics. Units: metres, seconds, radians, kilograms.
//
// Three vehicle kinds share this model: the single-seater ('car'), a superbike ('bike') and a race truck
// ('truck', TRUCK block below: speed limiter, brake fade, body roll; trucks race only trucks). Every
// vehicle-specific number lives in a spec (SPECS.car === P, SPECS.bike); each vehicle carries its own
// spec in c.spec, so cars and bikes can share a race. Bikes also get lean, wheelie, stoppie and tuck
// values for the visuals, and they crash: a big hit throws the rider off (c.fallen), the bike slides on
// its side, and the rider remounts on the track a moment later.
//
// Planar "bicycle" model: each car carries forward speed v, lateral speed vy (car frame, + = to the
// driver's right) and yaw rate. Front and rear tyres make lateral force from their slip angles up to a
// grip limit, so the car can understeer (front saturates), oversteer (rear saturates, e.g. full throttle
// on a slow exit) and slide, and it recovers by itself once the driver stops asking too much.
// Grip rises with speed (downforce). Weight moves forward under braking and back under power.
// Impacts with barriers and other cars are momentum impulses at the contact point, which can spin a car
// and damage it. Slipstream, dirty air, kerbs and cold tyres change drag and grip.
import { locate, wrapAngle } from './track.js';
// IMPACT: severity bands, barrier types, part breakage, bike crash types, rider ragdoll-lite (src/impact.js)
import { applyImpact, classOf, barrierAt, wallCoeffs, pairCoeffs, capYaw, kinetic, wingFromParts, fixParts,
  decayKick, breakParts, classifyBikeCrash, hashRand, launchRider, riderStep, RIDER } from './impact.js';
// TYRES: per-wheel wear, flat spots and punctures for every vehicle (src/tyres.js)
import { makeTyres, tyreGrip, tyreStep, tyreHit } from './tyres.js';
const TY_IO = { sp: 0, brakeIn: 0, lock: 0, exF: 0, exR: 0, xF: 0, xR: 0, spin: 0, ay: 0, kerb: false, steer: 0, lean: 0 };
const TAP_GRIP = 0.5;   // IMPACT: rear grip lost while a rear-quarter tap spins the car
const NOFX = Object.freeze({ front: 0, rear: 0, df: 0, pull: 0, eng: 0, drag: 0, wobble: 0 });
const NOTY = Object.freeze({ gF: 1, gR: 1, brk: 1, pull: 0, driveK: 1, drag: 0 });   // TYRES: no tyre state (old saves / proxies)

export const P = {
  G: 9.81,
  MU: 1.55,          // tyre grip
  DF: 0.00125,       // downforce: extra grip per (m/s)^2
  VTOP: 92,          // ~331 km/h
  ENG0: 12.5,        // launch acceleration, m/s^2
  ENGK: 0.55,        // engine fall-off with speed
  DRAG: 0.00066,
  ROLL: 0.4,
  BRAKE0: 20, BRAKEDF: 0.0026,
  WB: 3.6,           // wheelbase
  STEER0: 0.42, STEER1: 0.30, STEERV: 60, // max steer angle: STEER0 at rest, minus STEER1 by STEERV m/s
  STEER_RATE: 2.4,   // rad/s the steering can move
  HZ: 119,           // internal physics rate
  WHEEL_R: 0.36,     // wheel radius for c.wheelRot
  // Off track: grass/sand rolls hard, the tyres spin up, brakes lock and the floor loses its seal.
  GRASS_MU: 0.45, GRASS_DRAG: 0.6, GRASS_DRAGV: 0.09, GRASS_DRIVE: 0.45, GRASS_BRAKE: 0.4, GRASS_DF: 0.35,
  // Street circuits have dirty tarmac run-off: a smaller penalty.
  RUNOFF_MU: 0.8, RUNOFF_DRAG: 0.6, RUNOFF_DRIVE: 0.85, RUNOFF_BRAKE: 0.8,

  // --- chassis / tyres (slide model) ---
  M: 800,            // kg, car + driver
  A: 1.98,           // CG to front axle (m); 55% of the weight on the rear
  B: 1.62,           // CG to rear axle (m)
  KZ2: 2.4,          // yaw radius of gyration squared (m^2): Iz = M * KZ2
  MU_F: 1.0,         // front grip relative to MU (a touch of understeer keeps it stable)
  MU_R: 1.2,         // rear grip relative to MU
  ALPHA_PEAK: 0.10,  // front slip angle (rad) where the tyre gives peak force
  ALPHA_PEAK_R: 0.07, // rear: stiffer, so the car tracks without big body slip
  FALL_F: 0.04,      // front force drop past the peak (0 = flat)
  FALL_R: 0.10,      // rear force drop past the peak: what makes slides feel like slides
  TRANSFER: 0.035,   // load moved front/rear per m/s^2 of acceleration (h/L), capped below
  TRANSFER_CAP: 0.06, // max fraction of the load moved
  BRAKE_LAT: 0.32,   // front lateral grip lost at full brake pedal (combined slip)
  // FEEL (weight transfer + combined slip): the load moves with the car's real, lagged longitudinal g (the chassis
  // pitches over ~PITCH_TAU s), not the pedal; each axle's cornering grip shrinks on a friction ellipse as its tyres
  // also brake (BRK_F / BRK_R: share of the ellipse a full pedal uses), and a loaded tyre's grip grows less than its
  // load (LOAD_SENS). Together: trail braking loads the front and turns the car in, a big stop while turning
  // lightens the rear, a lift mid-corner tucks the nose, and the stability assist still catches a keyboard driver.
  PITCH_TAU: 0.07, XFER: 0.07, XFER_CAP: 0.2, LOAD_SENS: 0.12, BRK_F: 0.8, BRK_R: 0.5,
  TRACTION: 1.8,     // rear traction circle size relative to grip; smaller = more power oversteer
  TC: 0.7,           // how hard the drive is cut once the rear slides (0 = no traction control)
  SCRUB: 0.9,        // speed scrubbed by sliding tyres (fraction of the sliding force)
  U0: 5,             // slip-angle speed floor, keeps the low-speed tyre model stable
  ASSIST: 3,         // stability assist strength (1/s); 0 = off, a raw car that snaps on lift-off

  // --- racing ---
  TOW_RANGE: 45, TOW_WIDTH: 3, TOW_DRAG: 0.30,
  DIRTY_RANGE: 20, DIRTY_GRIP: 0.05,
  KERB_W: 1.3, KERB_CURV: 0.006, KERB_GRIP: 0.94,
  KERB_V: 0.05, KERB_WET: 0.22,   // FEEL: kerb grip lost at speed (0.94 -> 0.89 at 250 km/h) and on wet paint
  WET_FALL: 0.12,    // FEEL: extra force drop past the peak in the wet (a wet slide is harder to catch)
  WARM_T: 10, WARM_GRIP: 0.04, // tyres reach full grip over the first ~10 s of running

  // --- impacts / damage ---
  // Touch-band (< 4 m/s) contact numbers; harder hits blend to impact.js (BARRIERS, IMPACT_CLASS)
  E_CAR: 0.3, E_WALL: 0.2,     // restitution
  FR_CAR: 0.25, FR_WALL: 0.45, // contact friction
  DMG_V0: 4,                   // m/s normal speed before anything breaks
  DMG_V1: 56,                  // normal speed that wrecks the car outright
  WING_V1: 25,                 // normal speed that takes the front wing off
  WING_GRIP: 0.10,             // DAMAGE: front grip lost with no front wing (was 0.30: +23% lap time)
  WING_PULL: 0.025,            // rad of steering pull with no front wing
  // DAMAGE: what c.damage (0..1) costs every driver, player and AI alike (tests/damage.mjs holds the bands:
  // 30% ~+2-3% lap time, 60% ~+5-7%, 90% limping ~+12-20%; trucks less, they are built tougher)
  DMG_ENGINE: 0.30,            // engine loss at full damage (was 0.21)
  DMG_DRAG: 0.20,              // extra drag at full damage (loose bodywork, a damaged floor)
  DMG_GRIP: 0.10,              // grip lost at full damage (bent suspension, cracked floor)
  DMG_LIMP: 0.24, DMG_LIMP0: 0.7, DMG_LIMP1: 0.95, // heavy damage: extra power lost from LIMP0 to LIMP1 (limping)
  DMG_SHAKE: 0.006,            // rad of steering shimmy at full damage (starts at 40%): a damaged car is twitchy
  // collision shape: two circles of radius COLL_R at +-COLL_OFF along the body; barrier corners (fwd, lat)
  COLL_R: 1.15, COLL_OFF: 1.45,
  CORNERS: [[2.5, 0.95], [2.5, -0.95], [-2.2, 0.95], [-2.2, -0.95], [0, 1.0], [0, -1.0]],
  // computer drivers
  AI_MARGIN: 0.985, AI_FOLLOW_DECEL: 22,
};

// Superbike class (bike + rider): ~300 km/h, 0-100 km/h in ~3 s (wheelie-limited), almost no
// downforce, ~1.4 g lean-limited cornering, ~1.3 g braking (stoppie-limited), 1.4 m wheelbase, 240 kg.
const BIKE = {
  KIND: 'bike',
  MU: 1.5, DF: 0.00004,
  VTOP: 84,
  ENG0: 10.6,        // wheelie limit: the front lifts above ~1.1 g
  ENGK: 0.49,
  DRAG: 0.00075, ROLL: 0.3,
  BRAKE0: 11.8, BRAKEDF: 0,   // ~1.2 g from the tyres, ~1.4 g with drag: the rear lifts (stoppie) past that
  WB: 1.4,
  STEER0: 0.36, STEER1: 0.30, STEERV: 45,
  STEER_RATE: 2.0,
  HZ: 240,           // short wheelbase and small yaw inertia: a finer step keeps it stable
  WHEEL_R: 0.31,
  M: 240, A: 0.70, B: 0.70, KZ2: 0.36,
  MU_F: 1.0, MU_R: 1.25,  // a planted rear: a bike that slides is a bike that crashes
  ALPHA_PEAK: 0.09, ALPHA_PEAK_R: 0.09,
  FALL_F: 0.08, FALL_R: 0.0,
  TRANSFER: 0.06, TRANSFER_CAP: 0.2,
  BRAKE_LAT: 0.4,
  PITCH_TAU: 0.1, XFER: 0.1, XFER_CAP: 0.3, LOAD_SENS: 0.08, BRK_F: 0.85, BRK_R: 0.55,   // FEEL: tall and short: big pitch
  TRACTION: 2.2, TC: 0.85,
  ASSIST: 8,
  GRASS_MU: 0.4, GRASS_DF: 1,
  DMG_V0: 4, DMG_V1: 50, WING_V1: Infinity, WING_GRIP: 0, WING_PULL: 0,
  DMG_ENGINE: 0.38, DMG_DRAG: 0.25, DMG_GRIP: 0.1, DMG_LIMP: 0.27, DMG_SHAKE: 0.004,   // DAMAGE
  COLL_R: 0.45, COLL_OFF: 0.5,
  CORNERS: [[1.0, 0.4], [1.0, -0.4], [-0.95, 0.4], [-0.95, -0.4], [0, 0.45], [0, -0.45]],
  AI_MARGIN: 0.975, AI_FOLLOW_DECEL: 10, AI_LOOK: 1.12,   // FEEL: looks further ahead, so it starts leaning in time
  // bike only
  CRASH_V: 14,       // normal impact speed (m/s) that throws the rider off
  CRASH_SPIN: 0.7,   // Arcade spinOut strength that does the same
  FALL_T: 2.5,       // seconds on the ground before the rider remounts
  SLIDE_MU: 0.5, SLIDE_MU_GRASS: 0.9, // a bike sliding on its side (tarmac / gravel and grass)
  REMOUNT_V: 6,      // speed after remounting
  REMOUNT_GRACE: 1.5, // seconds after remounting before another crash can happen
  LEAN_MAX: 1.05,    // ~60 degrees
  // FEEL: lean dynamics. The rider has to lay the bike over (counter-steer) before it can turn: the roll angle the
  // handlebar asks for builds at up to LEAN_RATE rad/s (slower at speed: the wheels' gyroscopic stiffness), and the
  // front wheel can only be turned as far as the current lean (plus LEAN_SLACK g of grip) supports. A bike turns in a
  // beat later than a car, and a fast left-right flick takes real time.
  LEAN_RATE: 2.8, LEAN_V: 25, LEAN_SLACK: 0.2,
};
// ---- TRUCK class (race truck) ----
// Cab-over race truck (tractor unit, no trailer): ~5,300 kg, ~1,100 kW of diesel torque, 160 km/h speed
// limiter, 0-100 km/h in ~5 s, almost no downforce, ~1.1 g on its tyres, water-cooled brakes (~1 g, fade
// when they get hot), 3.7 m wheelbase. Much more yaw inertia and slower steering than a car, and a high
// centre of mass: the body rolls and pitches visibly (c.roll, c.pitch, see truckAttitude) and loaded-up
// outer tyres cost a little grip (LLT_MU). The big frontal area means a strong slipstream.
const TRUCK = {
  KIND: 'truck',
  MU: 1.2, DF: 0.00003,
  VTOP: 44.45,        // the speed limiter: 160 km/h
  LIMIT: 44.45,       // drive is cut above this (nitro in Arcade lifts it by 10%)
  ENG0: 6.6,          // big torque off the line, traction-limited
  ENGK: 0.33,
  DRAG: 0.00058, ROLL: 0.3,   // 0.5 * rho * CdA / M with CdA ~5 m^2
  BRAKE0: 9.6, BRAKEDF: 0,    // ~1 g from cold brakes
  FADE: 0.15,         // up to 15% less braking once the brakes are hot (heat 0.5 -> 1)
  HEAT_IN: 0.0021,    // brake heat per (m/s of speed x m/s^2 of braking) per second
  HEAT_OUT: 0.18,     // cooling per second (the water spray roughly doubles it while braking)
  WB: 3.7,
  STEER0: 0.5, STEER1: 0.32, STEERV: 32,
  STEER_RATE: 1.25,   // slow, heavy steering
  HZ: 119,
  WHEEL_R: 0.52,
  M: 5300, A: 1.55, B: 2.15, // engine under the cab: ~58% of the weight on the front axle
  KZ2: 4.0,           // yaw radius of gyration^2: much more inertia than a car (2.4)
  MU_F: 1.0, MU_R: 1.12,
  ALPHA_PEAK: 0.12, ALPHA_PEAK_R: 0.1,
  FALL_F: 0.06, FALL_R: 0.08,
  TRANSFER: 0.05, TRANSFER_CAP: 0.12,
  BRAKE_LAT: 0.35,
  PITCH_TAU: 0.15, XFER: 0.07, XFER_CAP: 0.16, LOAD_SENS: 0.1, BRK_F: 0.8, BRK_R: 0.6,   // FEEL: heavy, slower to pitch than a car (a longer lag, 0.22 s, let the load swing out of phase and set a truck snaking on ice)
  TRACTION: 2.0, TC: 0.6, // no TC or ABS in the series; this light cut stands in for the driver feathering 5,500 Nm (keyboard / AI)
  ASSIST: 3,
  LLT_MU: 0.05,       // grip lost at full body roll (load piled onto the outside tyres)
  ROLL_K: 0.0072,     // rad of body roll per m/s^2 of lateral acceleration (~4.5 deg at 1.1 g; target 3-5)
  ROLL_MAX: 0.09,
  ROLL_W: 11, ROLL_Z: 0.45,   // chassis roll / pitch ~1.75 Hz (target 1.5-2 Hz), damping ratio; the cab lags on its own
                              // ~1.2 Hz spring in truckMesh.js. Rollover only if tripped: none in steady cornering
  PITCH_K: 0.0045, PITCH_MAX: 0.05,
  TOW_RANGE: 55, TOW_WIDTH: 3.5, TOW_DRAG: 0.42,  // a big hole in the air
  DIRTY_GRIP: 0.02,
  WET_MU: 0.28,
  GRASS_MU: 0.45, GRASS_DF: 1, GRASS_DRIVE: 0.6,
  DMG_V0: 5, DMG_V1: 60, WING_V1: Infinity, WING_GRIP: 0, WING_PULL: 0,
  DMG_ENGINE: 0.25, DMG_DRAG: 0.15, DMG_GRIP: 0.05, DMG_LIMP: 0.28, DMG_SHAKE: 0.003,   // DAMAGE: tougher, smaller effects
  E_CAR: 0.1, E_WALL: 0.12, FR_CAR: 0.6,   // trucks lean on each other and push, they don't bounce
  COLL_R: 1.3, COLL_OFF: 1.6,
  CORNERS: [[2.95, 1.25], [2.95, -1.25], [-2.95, 1.25], [-2.95, -1.25], [0, 1.28], [0, -1.28]],
  AI_MARGIN: 0.97, AI_FOLLOW_DECEL: 7,
  AI_LOOK: 1.3, AI_GAP: 3.4, AI_ALONG: 7.5, AI_UNSTICK: 2.2,   // AI_UNSTICK: s crawling before it reverses (slow to get going)   // AI: look further ahead, leave wider gaps
  AI_BRAKE: 0.7,      // the AI plans its braking zones on 70% of the brakes (car / bike 80%): brake early
  SPIN_YAW: 1.5, SPIN_SLOW: 0.45, SPIN_T: 0.9, HOP_H: 0.5, // Arcade hits on 5.3 t: yaw capped at 1.5 rad/s per hit, still a big loss
};
// ---- STOCK class (stock car) ----
// Original American-style stock car: a closed-roof, fendered V8 sedan, ~1,550 kg with the driver, ~600 kW,
// four-speed box, 0-100 km/h in ~3.6 s and ~300 km/h on a long straight. Little downforce (a splitter and a rear
// spoiler, ~1/7 of the single-seater's), lots of drag, narrower, harder tyres: it brakes ~1.3 g and corners
// ~1.35-1.6 g, so it is much slower through the turns than a single-seater but not on the straights. Heavy
// and softly sprung: the weight moves a lot (XFER), the rear lets go first and it slides (FALL_R, TRACTION),
// and the big blunt shape punches a big hole in the air: a stronger, longer tow than a single-seater's.
// Stock cars race only stock cars (like trucks). The mesh (stockMesh.js) shows the body roll from its springs.
const STOCK = {   // STOCK
  KIND: 'stock',
  MU: 1.33, DF: 0.00018,
  VTOP: 84,           // 302 km/h reference; DRAG/ENGK balance to ~300 km/h flat out
  ENG0: 8.6,          // traction-limited launch on narrow rear tyres
  ENGK: 0.47,
  DRAG: 0.0006, ROLL: 0.35,
  BRAKE0: 12.2, BRAKEDF: 0.0003,
  WB: 2.8,
  STEER0: 0.44, STEER1: 0.31, STEERV: 50,
  STEER_RATE: 2.0,    // heavier steering than a single-seater's
  HZ: 119,
  WHEEL_R: 0.36,
  M: 1550, A: 1.33, B: 1.47,   // ~52% of the weight on the front axle (front V8)
  KZ2: 2.7,           // a long, heavy body: a little more yaw inertia per kg than the single-seater
  MU_F: 1.0, MU_R: 1.18,
  ALPHA_PEAK: 0.11, ALPHA_PEAK_R: 0.085,
  FALL_F: 0.05, FALL_R: 0.1,   // the rear falls off more past the peak: it slides, and it can be held
  TRANSFER: 0.05, TRANSFER_CAP: 0.1,
  BRAKE_LAT: 0.34,
  PITCH_TAU: 0.11, XFER: 0.08, XFER_CAP: 0.22, LOAD_SENS: 0.12, BRK_F: 0.8, BRK_R: 0.5,   // FEEL: soft springs, tall body
  TRACTION: 1.65, TC: 0.6,   // ~600 kW on a narrow rear tyre: it steps out on the power
  ASSIST: 4,          // a touch more stability help: the heavy rear snaps if it lets go under trail braking
  TOW_RANGE: 60, TOW_WIDTH: 3.2, TOW_DRAG: 0.42,   // a big hole in the air: a long, strong draft
  DIRTY_RANGE: 16, DIRTY_GRIP: 0.025,              // little downforce to lose in the wake
  WET_MU: 0.28,
  GRASS_MU: 0.45, GRASS_DF: 1, GRASS_DRIVE: 0.5,
  DMG_V0: 4.5, DMG_V1: 58, WING_V1: Infinity, WING_GRIP: 0, WING_PULL: 0,   // no front wing to lose
  DMG_ENGINE: 0.27, DMG_DRAG: 0.18, DMG_GRIP: 0.08, DMG_LIMP: 0.26, DMG_SHAKE: 0.005,   // DAMAGE: built to rub
  E_CAR: 0.18, FR_CAR: 0.4,   // fenders touch and lean on each other more than they bounce
  COLL_R: 1.0, COLL_OFF: 1.55,
  CORNERS: [[2.6, 0.98], [2.6, -0.98], [-2.5, 0.98], [-2.5, -0.98], [0, 1.0], [0, -1.0]],
  AI_MARGIN: 0.975, AI_FOLLOW_DECEL: 8,   // AI: plans to follow on ~65% of its brakes (weaker brakes, a strong tow)
  AI_LOOK: 1.12, AI_GAP: 3.2, AI_ALONG: 6.5,   // AI: a longer car, looks a little further ahead
  AI_BRAKE: 0.75,
  SPIN_YAW: 4.5, SPIN_SLOW: 0.55, SPIN_T: 1.1, HOP_H: 0.8,   // Arcade hits on 1.55 t
};
export const SPECS = { car: P, bike: { ...P, ...BIKE }, truck: { ...P, ...TRUCK }, stock: { ...P, ...STOCK } };   // STOCK
P.KIND = 'car';
const specOf = (c) => c.spec || P;

// Limits for a spec S (default: the car). gF: the circuit's gravity as a fraction of Earth's (T.gravity,
// default 1). Low gravity cuts the weight on the tyres, so mechanical grip and tyre-limited braking fall with
// it; the aero part (downforce) is the same on every world, so fast corners lose much less than slow ones.
export const latLimit = (v, mu, S = P, gF = 1) => (mu === undefined ? S.MU : mu) * (S.G * gF + S.DF * v * v);
export const brakeDecel = (v, S = P, gF = 1) => S.BRAKE0 * gF + S.BRAKEDF * v * v;
export const engineAccel = (v, S = P) => S.ENG0 * Math.max(0, 1 - (S.ENGK * v) / S.VTOP);
export const maxSteerAt = (v, S = P) => S.STEER0 - S.STEER1 * Math.min(1, Math.abs(v) / S.STEERV);

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
// DAMAGE: power left at damage d (the engine loss grows, then the car limps from DMG_LIMP0 to DMG_LIMP1)
const limpK = (d, S) => { const x = clamp((d - S.DMG_LIMP0) / (S.DMG_LIMP1 - S.DMG_LIMP0), 0, 1); return x * x * (3 - 2 * x); };
export const damagePower = (c, S = specOf(c)) => (1 - S.DMG_ENGINE * (c.damage || 0) - (S.DMG_LIMP || 0) * limpK(c.damage || 0, S)) * (1 - (c.partsFx || NOFX).eng);
// DAMAGE: grip a damaged car really has, as fractions of an intact car's: front and rear axle, downforce.
// The AI plans its corner speeds with these, so it drives within the damaged car's limits (shared scratch).
const DG = { front: 1, rear: 1, df: 1 };
export function damageGrip(c, S = specOf(c)) {
  const PF = c.partsFx || NOFX, g = 1 - (S.DMG_GRIP || 0) * (c.damage || 0);
  DG.front = g * (1 - S.WING_GRIP * (c.wingDamage || 0)) * (1 - PF.front);
  DG.rear = g * (1 - PF.rear); DG.df = 1 - PF.df;
  return DG;
}
const IZ = (c) => { const S = specOf(c); return S.M * S.KZ2; };

// Lateral tyre force (per unit grip) for a normalised slip x = alpha / ALPHA_PEAK.
// Smooth rise to 1 at the peak, then a gentle drop toward 1 - fall when sliding.
function tyreCurve(x, fall) {
  const ax = Math.abs(x);
  if (ax <= 1) return x * (1.5 - 0.5 * ax * ax);
  return Math.sign(x) * (1 - fall * Math.min(1, (ax - 1) / 3));
}

// kind: 'car' (single-seater), 'bike' (superbike), 'truck' (race truck) or 'stock' (stock car, STOCK).
export function makeCar(T, i, lat, kind = 'car') {
  const spec = SPECS[kind] || P;
  const c = {
    x: T.px[i] + T.nx[i] * lat, z: T.pz[i] + T.nz[i] * lat, h: T.ang[i],
    v: 0, vy: 0, yawRate: 0, steer: 0, idx: i, lat, s: T.s[i], onGrass: false, slip: 0,
    wheelRot: 0, hitCool: 0,
    damage: 0, wingDamage: 0, impact: null, slipAngle: 0, lockup: 0, tow: 0, dirty: 0, kerb: false,
    tyreT: 0, t: 0, pullDir: i % 2 ? 1 : -1,
    fx: {}, air: 0, airY: 0,
    kind: spec.KIND, spec,
    // IMPACT: contract fields (see impact.js)
    kick: { pitch: 0, roll: 0, head: 0 }, kickSeq: 0, partsLost: {}, partsFx: null, crashType: null,
    tyres: makeTyres(spec.KIND, (i * 2654435761 + Math.round(lat * 100) * 40503) >>> 0),   // TYRES (main reseeds per race)
  };
  if (spec.KIND === 'bike') {
    Object.assign(c, { lean: 0, wheelie: 0, stoppie: 0, tuck: 0, fallen: 0, fallenT: 0, fallSide: 1,
      rider: null, crashes: 0, grace: 0, ay: 0 });
  }
  if (spec.KIND === 'truck') {   // TRUCK: body roll / pitch (rad, + = leaning right / nose up) and brake heat 0..1
    Object.assign(c, { roll: 0, rollV: 0, pitch: 0, pitchV: 0, ay: 0, ax: 0, brakeHeat: 0, water: 0 });
  }
  return c;
}

// Bike: throw the rider off. The bike slides on its side for spec.FALL_T seconds, then remounts.
// impactVn: closing speed of the hit from another vehicle that caused it (0 if none).
export function crashBike(c, impactVn = 0) {
  const S = specOf(c);
  if (S.KIND !== 'bike' || c.fallen > 0 || c.grace > 0) return false;
  const [vx, vz] = worldVel(c);
  c.fallen = S.FALL_T; c.fallenT = 0;
  c.fallSide = Math.sign(c.lean || 0) || Math.sign(c.vy || 0) || (c.pullDir || 1);
  // IMPACT: lowside / highside from the state at the moment the rider came off; the rider gets
  // the matching launch (slide beside the bike, or thrown up and toward the outside).
  c.crashes = (c.crashes || 0) + 1;
  c.crashType = classifyBikeCrash({ brake: c._brk || 0, lean: c.lean || 0, leanMax: S.LEAN_MAX, frontSlide: c._exF || 0,
    rearSlideT: c.rSlideT || 0, rearGrip: !!c.rearGrip, impactVn, wet: c._wetK || 0 },
  hashRand(c.crashes, Math.round((c.t || 0) * 240), Math.round((c.s || 0) * 10)));
  const ch = Math.cos(c.h), sh = Math.sin(c.h), out = c.crashType === 'highside' ? -c.fallSide : c.fallSide;
  if (c.crashType === 'highside') c.fallSide = -c.fallSide;     // the bike flicks over toward the outside
  c.rider = launchRider(c._rd || (c._rd = {}), c.crashType, c.x, c.z, vx, vz, -sh * out, ch * out, Math.hypot(vx, vz));
  if (c.crashType === 'highside') breakParts(c, classOf(c), 'side', 0, true);   // fairing pieces fly
  c.wheelie = 0; c.stoppie = 0; c.tuck = 0; c.lockup = 0; c.slipAngle = 0;
  if (c.fx) c.fx.spin = 0;
  return true;
}

// Bike: put the rider back on at the nearest point of the track, facing forward, at low speed.
// Also handy for a manual reset (main's R key) of a bike.
export function remount(c, T) {
  const S = specOf(c);
  const loc = locate(T, c.x, c.z, c.idx);
  const i = loc.i, lim = T.hw - 1.5;
  const lat = clamp(loc.lat, -lim, lim);
  c.x = T.px[i] + T.nx[i] * lat; c.z = T.pz[i] + T.nz[i] * lat; c.h = T.ang[i];
  c.idx = i; c.lat = lat; c.s = T.s[i];
  c.v = Math.min(Math.max(0, Math.hypot(c.v, c.vy)), S.REMOUNT_V ?? 6);
  c.vy = 0; c.yawRate = 0; c.steer = 0; c.slipAngle = 0; c.lockup = 0;
  c.fallen = 0; c.rider = null; c.grace = S.REMOUNT_GRACE ?? 1.5;
  c.crashType = null; c.rSlideT = 0;   // IMPACT
  c.lean = 0; c.leanP = 0; c.wheelie = 0; c.stoppie = 0; c.tuck = 0;
  if (S.KIND === 'truck') { c.roll = 0; c.rollV = 0; c.pitch = 0; c.pitchV = 0; }
  c.onGrass = false; c.kerb = false; c.air = c.airT = 0; c.airY = 0;   // back on the ground, not mid-jump
  c._lx = c.x; c._lz = c.z;
}

export function repairCar(c) {
  c.damage = 0; c.wingDamage = 0; c.impact = null;
  fixParts(c);   // IMPACT
}

// Arcade: knock the car into a spin. strength 0..1.
// Bikes: strength >= spec.CRASH_SPIN throws the rider off; below that it is a wobble.
export function spinOut(c, s = 1) {
  s = clamp(s, 0, 1);
  if (c.kind === 'bike') {
    if (s >= specOf(c).CRASH_SPIN) { crashBike(c); c.v *= 1 - 0.3 * s; return; }
    c.yawRate = (c.yawRate || 0) + (c.pullDir || 1) * 1.2 * s;
    c.v *= 1 - 0.35 * s;
    return;
  }
  if (!c.fx) c.fx = {};
  const S = specOf(c);   // TRUCK: a 5.3 t truck rotates less (SPIN_YAW) but still loses a lot of speed
  c.fx.spin = Math.max(c.fx.spin || 0, S.SPIN_T ?? 1.2);
  const dir = Math.sign(c.yawRate || 0) || (Math.sign(c.vy || 0) || (c.pullDir || 1));
  c.yawRate = (c.yawRate || 0) + dir * (S.SPIN_YAW ?? 6) * s;
  c.v *= 1 - (S.SPIN_SLOW ?? 0.6) * s;
}

// Arcade: a hop over a hazard: s * 0.6 s of airtime with no grip or steering. main reads c.airY.
export function hop(c, s = 1) {
  s = clamp(s, 0, 1.5);
  c.airT = c.air = s * 0.6;
  c.airH = (0.35 + 0.9 * s) * (specOf(c).HOP_H ?? 1); c.crestAir = false;   // TRUCK: 5.3 t barely leaves the ground
}

// Speed along the car's direction of travel in the world frame.
const worldVel = (c) => {
  const ch = Math.cos(c.h), sh = Math.sin(c.h);
  return [ch * c.v - sh * c.vy, sh * c.v + ch * c.vy];
};
const setWorldVel = (c, vx, vz) => {
  const ch = Math.cos(c.h), sh = Math.sin(c.h);
  c.v = vx * ch + vz * sh;
  c.vy = -vx * sh + vz * ch;
};

// Apply impulse (jx, jz) [N s] at world offset (rx, rz) from the car's centre.
function applyImpulse(c, jx, jz, rx, rz) {
  const [vx, vz] = worldVel(c);
  const M = specOf(c).M;
  setWorldVel(c, vx + jx / M, vz + jz / M);
  c.yawRate += (rx * jz - rz * jx) / IZ(c);
}

// Damage from a hit with normal closing speed vn (m/s). front: the hit landed on the nose.
// fromVehicle: the hit came from another vehicle (a hard one launches a bike rider: highside).
function addDamage(c, vn, front, fromVehicle = false) {
  const S = specOf(c);
  if (S.KIND === 'bike' && vn > S.CRASH_V) crashBike(c, fromVehicle ? vn : 0);
  if (vn <= S.DMG_V0) return;
  const k = (vn - S.DMG_V0) / (S.DMG_V1 - S.DMG_V0);
  c.damage = Math.min(1, c.damage + Math.pow(k, 1.5));
  let partial = c.wingDamage || 0;
  if (front) {
    const w = (vn - S.DMG_V0) / (S.WING_V1 - S.DMG_V0);
    partial = Math.min(1, partial + Math.pow(Math.min(1, w), 1.3));
  }
  // IMPACT: the wing only comes off at its break speed (impact.js parts); below that it chips.
  c.wingDamage = wingFromParts(c, partial);
}

export function stepCar(c, inp, dt, T) {
  // Fixed internal step so the tyre model stays stable whatever the caller's dt.
  const n = Math.max(1, Math.ceil(dt / (1 / specOf(c).HZ)));
  for (let k = 0; k < n; k++) step(c, inp, dt / n, T);
}

function step(c, inp, dt, T) {
  const S = specOf(c);
  if (c.vy === undefined) { c.vy = 0; c.yawRate = 0; }
  // A teleport (reset onto the track) clears the slide state.
  if (c._lx !== undefined && Math.hypot(c.x - c._lx, c.z - c._lz) > 3 + Math.abs(c.v) * dt * 3) {
    c.vy = 0; c.yawRate = 0;
  }
  c.t = (c.t || 0) + dt;
  const tarmacRunoff = (T.runoff ?? 11) <= 4;          // street circuit: run-off is tarmac
  // Arcade effects (items): timers in seconds, counted down here. Missing keys mean off.
  const fx = c.fx;
  let spin = false, slick = false, nitro = false, emp = false, boost = false, surge = false, bog = false;
  if (fx) {
    for (const k in fx) if (typeof fx[k] === 'number' && fx[k] > 0) fx[k] = Math.max(0, fx[k] - dt);
    spin = fx.spin > 0; slick = fx.slick > 0; nitro = fx.nitro > 0; emp = fx.emp > 0; boost = fx.boost > 0;
    surge = fx.surge > 0; bog = fx.bog > 0;   // ARCADE BOOST: slide / launch / Overdrive surge, a bogged launch
    if (boost && !c._boosted) { c.v = c.v > 0 ? c.v * 1.15 : c.v + 6; c._boosted = true; }
    if (!boost) c._boosted = false;
  }
  const airborne = c.air > 0;
  if (airborne) {
    c.air = Math.max(0, c.air - dt);
    const k = 1 - c.air / (c.airT || 1);
    c.airY = c.air > 0 ? 4 * (c.airH || 1) * k * (1 - k) : 0;
  } else c.airY = 0;
  decayKick(c, dt);   // IMPACT
  if (S.KIND === 'bike') {
    if (c.grace > 0) c.grace = Math.max(0, c.grace - dt);
    if (c.fallen > 0) { fallenStep(c, dt, T, S); return; }
  }
  const PF = c.partsFx || NOFX;   // IMPACT: handling cost of broken parts (all zero when intact)
  const v = c.v, sp = Math.abs(v);
  // ARCADE BOOST: c.vK stretches the engine curve and cuts the drag so the top speed scales by vK (Charge Cells,
  // Overdrive, surges); c.vCap is the ceiling every boost together may reach. Both unset outside Arcade: vK = 1.
  const vK = c.vK > 0 ? c.vK : 1, vCap = c.vCap > 0 ? c.vCap : Infinity;
  const gF = T.gravity ?? 1;                            // circuit gravity (space circuits), 1 = Earth
  const throttle = spin ? 0 : clamp(inp.throttle || 0, 0, 1), brakeIn = clamp(inp.brake || 0, 0, 1);
  const TY = tyreGrip(c, S, sp) || NOTY;   // TYRES: grip, braking, pull and speed cap from the tyres' state

  // Steering: the wheels follow the input at a finite rate; a broken wing pulls to one side.
  let pull = (c.wingDamage || 0) * S.WING_PULL * (c.pullDir || 1) + PF.pull + TY.pull;   // TYRES: puncture pull, flat-spot shake
  // DAMAGE: a heavily damaged car shimmies, a bent wheel / fork wobbles (deterministic: the car's own clock)
  const dmg = c.damage || 0, tt = c.t || 0;
  if (dmg > 0.4) pull += (S.DMG_SHAKE || 0) * ((dmg - 0.4) / 0.6) * Math.sin(tt * 9 + (c.pullDir || 1));
  if (PF.wobble) pull += PF.wobble * Math.sin(tt * (5 + 0.06 * sp));
  let target = clamp(inp.steer, -1, 1) * maxSteerAt(v, S) + pull;
  if (S.LEAN_RATE && !airborne) target = leanSteer(c, S, target, v, sp, gF, dt);   // FEEL: a bike turns only as hard as it is leaned
  else if (S.LEAN_RATE) c.leanP = (c.leanP || 0) * Math.max(0, 1 - S.LEAN_RATE * 2 * dt);   // FEEL: in the air the bike is stood up (as drawn), so it lands upright, not with a stale lean
  if (!airborne) c.steer += clamp(target - c.steer, -dt * S.STEER_RATE, dt * S.STEER_RATE);
  const d = c.steer, cd = Math.cos(d), sd = Math.sin(d);

  // ---- rain: water on the track (T.wet, set by weather.js) costs grip and braking for every car.
  // A dry line forms on the racing line as the rain stops (T.lineDry); off it the track stays wet.
  let wetK = 0;
  if (T.wet > 0) {
    const off = Math.min(1, Math.abs((c.lat || 0) - (T.line ? T.line[c.idx] || 0 : 0)) / 3);
    wetK = T.wet * (1 - (T.lineDry || 0) * 0.85 * (1 - off));
  }
  const WM = S.WET_MU ?? (S.KIND === 'bike' ? 0.3 : 0.27);

  // ---- longitudinal command ----
  const dmgEng = damagePower(c, S);   // DAMAGE: engine loss, limping, broken parts
  let a = 0, reversing = false, drive = 0, braking = 0;
  if (throttle > 0 && v > -0.5 && !emp && !airborne) {
    drive = throttle * dmgEng * (nitro
      ? S.ENG0 * Math.max(0, 1 - (S.ENGK * sp) / (S.VTOP * 1.12 * vK)) * (1.6 - 0.36 * Math.min(1.1, sp / (S.VTOP * vK)))
      : engineAccel(sp / vK, S));
    // Traction control by feel: once the rear is sliding, part of the drive is cut so a keyboard
    // driver at full throttle gets a slide, not a doughnut. S.TC = 0 turns it off.
    const slideR = Math.abs(c.slipAngle || 0) / S.ALPHA_PEAK_R - 1;
    if (slideR > 0) drive *= Math.max(0.3, 1 - S.TC * slideR);
    if (c.onGrass) drive *= tarmacRunoff ? S.RUNOFF_DRIVE : S.GRASS_DRIVE + (1 - S.GRASS_DRIVE) * 0.6 * Math.max(0, 1 - sp / 20); // wheelspin off the track, less when crawling
    if (gF < 1) drive = Math.min(drive, lowGTraction(c, S, gF, sp, T));   // low gravity: the rear tyres spin up
    if (S.LIMIT) drive *= clamp((S.LIMIT * (nitro ? 1.1 : 1) * vK - sp) / 0.6, 0, 1);   // TRUCK: speed limiter
    drive *= TY.driveK;   // TYRES: a punctured tyre caps the speed
    if (bog) drive *= 0.4;   // ARCADE BOOST: on the throttle too early at the start
    a += drive;
    if (surge) a += (c.surgeA || 0) * clamp((vCap - sp) / 2, 0, 1) * (c.onGrass ? 0.4 : 1);   // ARCADE BOOST
  }
  if (brakeIn > 0) {
    if (airborne) { /* no tyre contact */ }
    else if (v > 0.5) {
      braking = brakeIn * brakeDecel(v, S, gF) * (1 - 0.85 * WM * wetK);
      if (T.mu) braking *= T.mu[c.idx];                 // polished ice (space circuits): less bite
      if (S.FADE) braking *= 1 - S.FADE * clamp(((c.brakeHeat || 0) - 0.5) / 0.5, 0, 1);   // TRUCK: brake fade
      if (c.onGrass) braking *= tarmacRunoff ? S.RUNOFF_BRAKE : S.GRASS_BRAKE;   // wheels lock on grass
      braking *= TY.brk;   // TYRES: flat spots and punctures brake less well
      a -= braking;
    }
    else if (throttle <= 0) { reversing = true; if (v > -9) a -= (c.onGrass ? 7 : 5) * brakeIn; }
  }
  if (throttle > 0 && v < -0.5) a += brakeDecel(0, S);      // throttle stops a reversing car
  const drag = S.DRAG * (1 - S.TOW_DRAG * (c.tow || 0)) * (boost ? 0.5 : 1) * (1 + PF.drag + (S.DMG_DRAG || 0) * dmg) / (vK * vK);   // DAMAGE: bodywork drag
  a -= Math.sign(v) * (drag * v * v + S.ROLL + TY.drag);   // TYRES: a flapping tyre drags
  if (sp > vCap) a -= Math.sign(v) * (sp - vCap) * 4;   // ARCADE BOOST: stacked boosts bleed back to the ceiling
  if (c.onGrass) a -= Math.sign(v) * (tarmacRunoff ? S.RUNOFF_DRAG : S.GRASS_DRAG + S.GRASS_DRAGV * sp);
  // FEEL: two wheels off (c.edge 0..1, set below from the position): half the car on the grass pays half the price
  const edge = c.onGrass || c.kerb || tarmacRunoff ? 0 : c.edge || 0;
  if (edge) a -= Math.sign(v) * edge * 0.5 * (S.GRASS_DRAG + S.GRASS_DRAGV * sp);

  // ---- grip ----
  let mu = S.MU;
  if (spin) mu *= 0.3;
  if (slick) mu *= 0.35;
  if (c.onGrass) mu *= tarmacRunoff ? S.RUNOFF_MU : S.GRASS_MU;
  // FEEL: kerbs: the bumps cost more grip the faster you hit them, and painted kerbs are slippery in the rain
  else if (c.kerb) mu *= S.KERB_GRIP - S.KERB_V * Math.min(1, sp / 70) - S.KERB_WET * wetK;
  else if (edge) mu *= 1 - edge * 0.5 * (1 - S.GRASS_MU);
  mu *= 1 - S.DIRTY_GRIP * (c.dirty || 0);
  mu *= 1 - WM * wetK;
  mu *= 1 - (S.DMG_GRIP || 0) * dmg;   // DAMAGE: bent suspension, damaged floor
  if (T.mu) mu *= T.mu[c.idx];                          // per-sample surface grip (polished ice sectors)
  if (sp > 3) c.tyreT = (c.tyreT || 0) + dt;
  mu *= 1 - S.WARM_GRIP * Math.max(0, 1 - (c.tyreT || 0) / S.WARM_T);
  if (S.LLT_MU) mu *= 1 - S.LLT_MU * Math.min(1, Math.abs(c.roll || 0) / S.ROLL_MAX);   // TRUCK: rolled onto the outside tyres
  c.gripK = mu / S.MU;   // FEEL: surface / weather / damage grip factor this step (tests, sound)
  const load = S.G * gF + S.DF * v * v * (c.onGrass && !tarmacRunoff ? S.GRASS_DF : 1) * (1 - PF.df); // vertical load per unit mass
  // FEEL: weight transfer from the chassis' lagged longitudinal acceleration (c.axW, + = speeding up: load moves back)
  // low gravity (space circuits): the brakes and the air do not get weaker with gravity but the load does, so the
  // transfer there is capped like the old model and the rear keeps its braking grip (kG fades the new effects)
  const kG = gF >= 1 ? 1 : gF * gF, xCap = (S.XFER_CAP * kG + S.TRANSFER_CAP * (1 - kG)) * load;
  const dF = clamp((c.axW || 0) * S.XFER, -xCap, xCap);
  const fzF0 = load * (S.B / S.WB), fzR0 = load * (S.A / S.WB);
  const fzF = fzF0 - dF, fzR = fzR0 + dF;
  c.loadF = fzF / (fzF + fzR);   // FEEL: share of the weight on the front axle (tests, camera, sound)
  // load sensitivity: a tyre pressed harder gives less grip per newton (so the loaded axle gains less than the other loses)
  const lsF = 1 - S.LOAD_SENS * (fzF / fzF0 - 1), lsR = 1 - S.LOAD_SENS * (fzR / fzR0 - 1);
  // combined slip: the friction ellipse of each axle, shared between braking and cornering
  const bOn = braking > 0 ? brakeIn : 0, uF = S.BRK_F * bOn, uR = S.BRK_R * bOn * kG;
  const ellF = Math.sqrt(Math.max(0.05, 1 - uF * uF)), ellR = Math.sqrt(Math.max(0.05, 1 - uR * uR));
  // Lock-up: hard braking while the front tyres are also asked to turn.
  const lockDemand = brakeIn * (0.55 + Math.min(1.2, Math.abs(d) * 4)) * (braking > 0 ? 1 : 0);
  c.lockup = clamp((lockDemand - 0.85) * 2.5, 0, 1);
  const capF = mu * S.MU_F * fzF * lsF * ellF * (1 - 0.3 * c.lockup)
    * (1 - S.WING_GRIP * (c.wingDamage || 0)) * (1 - PF.front) * TY.gF;   // TYRES: front tyres' grip
  // IMPACT: a rear-quarter tap knocks the rear loose for a moment (c.tapSpin s, set by impact.js)
  const tapK = c.tapSpin > 0 ? (c.tapSpin = Math.max(0, c.tapSpin - dt), TAP_GRIP) : 0;
  const capR0 = mu * S.MU_R * fzR * lsR * ellR * (1 - PF.rear) * (1 - tapK) * TY.gR;   // TYRES: rear tyres' grip
  const tr = drive / (capR0 * S.TRACTION);
  const capR = capR0 * Math.sqrt(Math.max(0.25, 1 - tr * tr));

  // ---- tyre forces (per unit mass) ----
  const r = c.yawRate;
  const vxf = v, vyf = c.vy + S.A * r;
  const vLongW = vxf * cd + vyf * sd, vLatW = -vxf * sd + vyf * cd;
  const aF = Math.atan2(vLatW, Math.max(Math.abs(vLongW), S.U0));
  const vLatR = c.vy - S.B * r;
  const aR = Math.atan2(vLatR, Math.max(Math.abs(v), S.U0));
  const wf = S.WET_FALL * wetK;   // FEEL: wet rubber falls off harder past the peak
  const Fw = airborne ? 0 : -capF * tyreCurve(aF / S.ALPHA_PEAK, S.FALL_F + wf);
  const Fr = airborne ? 0 : -capR * tyreCurve(aR / S.ALPHA_PEAK_R, S.FALL_R + wf);
  const exF = Math.max(0, Math.abs(aF) / S.ALPHA_PEAK - 1), exR = Math.max(0, Math.abs(aR) / S.ALPHA_PEAK_R - 1);
  // Sliding tyres scrub speed.
  const scrub = S.SCRUB * (Math.min(1, exF) * capF * 0.5 + Math.min(1, exR) * capR * 0.5);
  const Ffx = -Fw * sd, Ffy = Fw * cd;
  const ay = Ffy + Fr;
  const ax = a + Ffx - Math.sign(v) * scrub;

  // ---- integrate (car frame) ----
  // Brakes, drag and scrub stop the car but never drive it backwards; the r*vy term (sideways speed
  // turning into forward speed as the car rotates, e.g. in a spin) is kinematics and not clamped.
  let nv = v + ax * dt;
  if (!reversing && v >= 0 && nv < 0) nv = 0;
  if (v < 0 && nv > 0 && !(throttle > 0)) nv = 0;
  nv += r * c.vy * dt;
  if (Math.abs(nv) < 0.05 && !(throttle > 0) && !reversing && Math.abs(c.vy) < 0.5) nv = 0;
  c.vy += (ay - r * v) * dt;
  c.yawRate += ((S.A * Ffy - S.B * Fr) / S.KZ2) * dt;
  // Stability assist (keeps keyboard driving fun): when the car rotates faster than the steering asks
  // for (oversteer, snap on a direction change), gently pull the yaw rate back. Off during item spins
  // and in the air, and it never adds rotation.
  if (S.ASSIST > 0 && !spin && !airborne && sp > 8 && !tapK) {
    const rMax = (latLimit(sp, mu, S, gF) / sp) * 1.05;
    const rRef = clamp((v * Math.tan(d)) / S.WB, -rMax, rMax);
    const over = Math.sign(c.yawRate) !== Math.sign(rRef) ? c.yawRate : c.yawRate - rRef;
    if (Math.abs(c.yawRate) > Math.abs(rRef) || Math.sign(c.yawRate) !== Math.sign(rRef)) {
      c.yawRate -= over * Math.min(1, S.ASSIST * dt);
    }
  }
  // FEEL: the chassis pitches toward the new longitudinal g over PITCH_TAU (the weight transfer lags the pedals)
  c.axW = (c.axW || 0) + (clamp(ax, -60, 30) - (c.axW || 0)) * Math.min(1, dt / S.PITCH_TAU);
  // Parked car: settle completely.
  if (nv === 0 && Math.abs(c.vy) < 0.05 && Math.abs(c.yawRate) < 0.02) { c.vy = 0; c.yawRate = 0; }
  c.v = nv;

  c.h = wrapAngle(c.h + c.yawRate * dt);
  const ch = Math.cos(c.h), sh = Math.sin(c.h);
  c.x += (ch * c.v - sh * c.vy) * dt;
  c.z += (sh * c.v + ch * c.vy) * dt;
  c.wheelRot += (c.v * dt) / S.WHEEL_R;
  c.slipAngle = Math.abs(c.v) > 2 || Math.abs(c.vy) > 2 ? aR : 0;
  c.frontSlip = Math.abs(c.v) > 2 ? Math.abs(aF) / S.ALPHA_PEAK : 0;   // FEEL: front slip over its peak (understeer sound)
  c.slip = clamp(Math.max(exF * 0.8, exR * 1.2, c.lockup), 0, 1);
  if (S.KIND === 'bike') {
    bikeAttitude(c, S, dt, ay, drive, brakeIn, braking, throttle, sp, gF);
    // IMPACT: state for the crash classifier (lowside / highside)
    c._brk = brakeIn; c._exF = exF; c._wetK = wetK; c.rearGrip = exR < 0.2;
    c.rSlideT = exR > 0.5 ? 0.35 : Math.max(0, (c.rSlideT || 0) - dt);
  }
  if (S.KIND === 'truck') truckAttitude(c, S, dt, ay, airborne ? 0 : drive - braking, braking, sp);
  // TYRES: wear, flat spots and puncture odds from this step's slip (a bike abused on a punctured tyre goes down)
  if (c.tyres && !airborne) {
    const io = TY_IO;
    io.sp = Math.abs(c.v); io.brakeIn = braking > 0 ? brakeIn : 0; io.exF = exF; io.exR = exR;
    io.xF = Math.abs(aF) / S.ALPHA_PEAK; io.xR = Math.abs(aR) / S.ALPHA_PEAK_R; io.spin = drive > 0 ? tr : 0;
    io.ay = ay; io.kerb = c.kerb; io.steer = d; io.lean = c.lean || 0;
    // a bike's front locks under a big handful of front brake while leaned over
    io.lock = S.KIND === 'bike' ? Math.max(c.lockup, braking > 0 ? clamp((brakeIn - 0.9) / 0.1, 0, 1) * clamp((Math.abs(c.lean || 0) - 0.25) / 0.3, 0, 1) : 0) : c.lockup;   // FEEL: from 0.25 rad, the ellipse shares the front with braking
    if (tyreStep(c, T, dt, io) && S.KIND === 'bike') { c._brk = brakeIn; c._exF = Math.max(exF, 0.6); crashBike(c); }
  }

  const s0 = c.s;
  const loc = locate(T, c.x, c.z, c.idx);
  c.idx = loc.i; c.lat = loc.lat; c.s = loc.s;
  const alat = Math.abs(loc.lat);
  c.kerb = alat > T.hw && alat <= T.hw + S.KERB_W && Math.abs(T.curvS[loc.i]) > S.KERB_CURV;
  c.onGrass = !c.kerb && alat > T.hw + 0.7;
  c.edge = c.onGrass || c.kerb ? 0 : clamp((alat - T.hw - 0.2) / 0.5, 0, 1);   // FEEL: the outside wheels on the grass
  if (c.pitPaved) { c.onGrass = false; c.kerb = false; c.edge = 0; }   // PITS: the pit road and lane are tarmac (pits.js)
  if (T.crests && !airborne) crestLaunch(c, T, s0, gF);

  c.hitCool = Math.max(0, c.hitCool - dt);
  wallContact(c, T, loc);
  c._lx = c.x; c._lz = c.z;
}

// ---- space circuits (see circuits.js: gravity, crests) ----
// Low gravity: the drive the rear tyres can put down before they spin (weight on the rear axle plus
// downforce, times grip and the traction circle). Only called when gF < 1, so Earth circuits are unchanged.
// Launch control on soft space tyres: at low speed on grippy ground the cap grows as gravity falls (up to
// 1/sqrt(g)), fading out by 24 m/s and on ice, so a 0.25 g launch reaches 90 km/h in about 4 s (Earth 2.3 s)
// instead of 8 while corner exits on ice keep their wheelspin.
function lowGTraction(c, S, gF, sp, T) {
  const load = S.G * gF + S.DF * sp * sp, mu = T.mu ? T.mu[c.idx] : 1;
  const launch = 1 + (1 / Math.sqrt(gF) - 1) * Math.max(0, 1 - sp / 24) * clamp((mu - 0.8) / 0.2, 0, 1);
  return S.MU * S.MU_R * load * (S.A / S.WB) * 1.3 * launch * mu;
}
// Crests (T.crests: [{ s, angle }], arc length in metres): a car that crosses one fast enough to leave the
// ground flies a ballistic arc. Take-off happens when v^2 / R > g (R = crest radius); the airtime
// 2 v sin(angle) / g and height (v sin(angle))^2 / 2g both grow as gravity falls. main.js draws c.airY.
function crestLaunch(c, T, s0, gF) {
  const g = (specOf(c).G || 9.81) * gF;
  for (const cr of T.crests) {
    if (!(s0 < cr.s && c.s >= cr.s && c.s - s0 < 10)) continue;
    const v = Math.max(0, c.v), R = cr.radius ?? 60;
    if (v * v < g * R) return;
    const vy = v * Math.sin(cr.angle ?? 0.06);
    const soak = specOf(c).HOP_H ?? 1;               // TRUCK: long-travel suspension soaks up most of the crest
    const air = Math.min(cr.maxAir ?? 2.4, (2 * vy) / g) * soak;
    if (air < 0.15) return;
    c.air = c.airT = air;
    c.airH = Math.min(6, (vy * vy) / (2 * g)) * soak * soak; c.crestAir = true;
    c.jumps = (c.jumps || 0) + 1;
    return;
  }
}

// FEEL: bike lean dynamics (see BIKE.LEAN_RATE). c.leanP: the roll angle the chassis has reached (+ = right); the
// visual lean (bikeAttitude) still follows the real lateral acceleration. Returns the steering angle allowed.
function leanSteer(c, S, target, v, sp, gF, dt) {
  const g = S.G * gF;
  const lim = (c.gripK ?? 1) * S.MU * (g + S.DF * v * v);
  const ayReq = clamp((v * v * Math.tan(target)) / S.WB, -lim, lim);
  const leanReq = clamp(Math.atan(ayReq / g), -S.LEAN_MAX, S.LEAN_MAX);
  const rate = S.LEAN_RATE * (0.55 + 0.45 * Math.min(1, S.LEAN_V / Math.max(1, sp)));
  const lp = c.leanP || 0;
  c.leanP = lp + clamp(leanReq - lp, -rate * dt, rate * dt);
  if (sp < 8) return target;   // walking pace: balance, not lean, is the limit
  const into = Math.max(0, c.leanP * Math.sign(target));
  const aCap = g * (Math.tan(Math.min(into, S.LEAN_MAX)) + S.LEAN_SLACK);
  const dCap = Math.atan((S.WB * aCap) / Math.max(1, v * v)) + S.ALPHA_PEAK * (0.3 + Math.min(1, into / 0.6));   // + slip angle: a little upright, all of it once leaned over
  return Math.abs(target) > dCap ? Math.sign(target) * dCap : target;
}

// Bike visuals: lean from lateral acceleration, wheelie under hard throttle at low speed, stoppie under
// hard braking, and a tuck on fast straights. All smoothed; lean in radians (+ = to the right), others 0..1.
function bikeAttitude(c, S, dt, ay, drive, brakeIn, braking, throttle, sp, gF = 1) {
  const ease = (cur, want, up, down) => cur + clamp(want - cur, -down * dt, up * dt);
  c.ay = ay;
  const leanT = clamp(Math.atan(ay / (S.G * gF)), -S.LEAN_MAX, S.LEAN_MAX);   // balance against local gravity
  c.lean += (leanT - c.lean) * Math.min(1, dt * 9);
  const flat = clamp(1 - Math.abs(ay) / 6, 0, 1);       // no wheelies or stoppies at full lean
  const ground = c.onGrass || c.air > 0 ? 0 : 1;
  const wh = throttle > 0.6 ? clamp((drive / S.ENG0 - 0.8) / 0.2, 0, 1) * flat * ground : 0;
  c.wheelie = clamp(ease(c.wheelie, wh, 2.5, 4), 0, 1);
  const so = braking > 0 ? clamp((brakeIn - 0.85) / 0.15, 0, 1) * clamp((sp - 3) / 10, 0, 1) * flat * ground : 0;
  c.stoppie = clamp(ease(c.stoppie, so, 4, 5), 0, 1);
  const tk = clamp((sp - 30) / 25, 0, 1) * clamp(1 - Math.abs(c.lean) / 0.35, 0, 1) * (throttle > 0.5 ? 1 : 0.4);
  c.tuck = clamp(ease(c.tuck, tk, 2, 3), 0, 1);
}

// ---- TRUCK: body roll and pitch on the suspension, brake heat and the water spray ----
// Roll and pitch are damped springs driven by the lateral / longitudinal acceleration, so the body leans
// out of a corner, overshoots a little on a quick direction change and settles; c.roll + = leaning right.
// Brake heat rises with braking power and falls by itself; the water spray (c.water 0..1, an effect) runs
// while the brakes are working hot and speeds up the cooling.
function truckAttitude(c, S, dt, ay, ax, braking, sp) {
  c.ay = ay; c.ax = ax;
  const w = S.ROLL_W, z = S.ROLL_Z;
  const rT = clamp(-S.ROLL_K * ay, -S.ROLL_MAX, S.ROLL_MAX);
  c.rollV += (w * w * (rT - c.roll) - 2 * z * w * c.rollV) * dt;
  c.roll = clamp(c.roll + c.rollV * dt, -S.ROLL_MAX * 1.25, S.ROLL_MAX * 1.25);
  const pT = clamp(S.PITCH_K * ax, -S.PITCH_MAX, S.PITCH_MAX);
  c.pitchV += (w * w * 1.4 * (pT - c.pitch) - 2 * z * w * 1.2 * c.pitchV) * dt;
  c.pitch = clamp(c.pitch + c.pitchV * dt, -S.PITCH_MAX * 1.3, S.PITCH_MAX * 1.3);
  const want = braking > 2 && sp > 16.7 && c.brakeHeat > 0.25 ? 1 : 0;   // spray works above ~60 km/h
  c.water += (want - c.water) * Math.min(1, dt * (want ? 6 : 2.5));
  c.brakeHeat = clamp(c.brakeHeat + (S.HEAT_IN * braking * sp - S.HEAT_OUT * (1 + c.water) * c.brakeHeat) * dt, 0, 1);
}

// A fallen bike: no rider input, it slides on its side and slows (harder on grass/gravel), still hits
// barriers; the rider tumbles separately (c.rider, world coordinates). Remounts after spec.FALL_T.
function fallenStep(c, dt, T, S) {
  c.fallen = Math.max(0, c.fallen - dt);
  c.fallenT = (c.fallenT || 0) + dt;
  c.steer = 0; c.lockup = 0; c.slipAngle = 0; c.slip = 0;
  c.wheelie = 0; c.stoppie = 0; c.tuck = 0;
  c.lean += (c.fallSide * 1.45 - c.lean) * Math.min(1, dt * 6);
  const [vx, vz] = worldVel(c);
  const sp = Math.hypot(vx, vz);
  const decel = (c.onGrass ? S.SLIDE_MU_GRASS : S.SLIDE_MU) * S.G * (T.gravity ?? 1);
  const k = sp > 0 ? Math.max(0, sp - decel * dt) / sp : 0;
  setWorldVel(c, vx * k, vz * k);
  c.yawRate *= Math.exp(-2 * dt);
  c.h = wrapAngle(c.h + c.yawRate * dt);
  c.x += vx * k * dt; c.z += vz * k * dt;
  c.wheelRot += (c.v * dt) / S.WHEEL_R * 0.3;
  const loc = locate(T, c.x, c.z, c.idx);
  c.idx = loc.i; c.lat = loc.lat; c.s = loc.s;
  const alat = Math.abs(loc.lat);
  c.kerb = alat > T.hw && alat <= T.hw + S.KERB_W && Math.abs(T.curvS[loc.i]) > S.KERB_CURV;
  c.onGrass = !c.kerb && alat > T.hw + 0.7;
  c.hitCool = Math.max(0, c.hitCool - dt);
  wallContact(c, T, loc);
  // The rider (IMPACT: ragdoll-lite in impact.js): flies and slides on its own friction, beside the bike.
  const r = c.rider;
  let riderRest = true;
  if (r) {
    const rl0 = locate(T, r.x, r.z, c.idx);
    const onTrack = Math.abs(rl0.lat) <= T.hw + 0.7;
    riderStep(r, dt, onTrack || (T.runoff ?? 11) <= 4 ? RIDER.MU : RIDER.MU_GRASS, T.gravity ?? 1);   // space: the rider falls slower
    const rl = locate(T, r.x, r.z, rl0.i);
    const lim = T.wall - 0.6;
    if (Math.abs(rl.lat) > lim) {
      const push = Math.abs(rl.lat) - lim, sd = Math.sign(rl.lat);
      r.x -= T.nx[rl.i] * sd * push; r.z -= T.nz[rl.i] * sd * push;
      const vn = (r.vx * T.nx[rl.i] + r.vz * T.nz[rl.i]) * sd;
      if (vn > 0) { r.vx -= T.nx[rl.i] * sd * vn * 1.3; r.vz -= T.nz[rl.i] * sd * vn * 1.3; }
    }
    riderRest = r.y <= RIDER.GROUND_Y + 0.01 && Math.hypot(r.vx, r.vz) < RIDER.REST_V;
  }
  // IMPACT: never put the rider back on mid-slide: wait for them to stop (at most 3.5 s more).
  if (c.fallen <= 0 && !riderRest && c.fallenT < S.FALL_T + 3.5) c.fallen = 1e-3;
  c._lx = c.x; c._lz = c.z;
  if (c.fallen <= 0) remount(c, T);
}

// Barrier: find the deepest body corner past the barrier face, push the car out and apply an impulse
// there (restitution + friction), which scrubs the normal speed and yaws the car.
export function wallContact(c, T, loc) {   // exported for tests/impact.mjs
  const S = specOf(c);
  const i = loc.i, nx = T.nx[i], nz = T.nz[i];
  const face = T.wall - 0.15;
  // PITS: a car in the pits runs between its own walls (pit wall and garage fronts, open at the entry and
  // exit gaps): pits.js sets c.pitBounds = [lo, hi] in lateral metres; otherwise the two barriers
  const pb = c.pitBounds, lo = pb ? pb[0] : -face, hi = pb ? pb[1] : face;
  const ch = Math.cos(c.h), sh = Math.sin(c.h);
  let best = 0, brx = 0, brz = 0, side = 0, bf = 0, bl = 0;
  for (const [f, l] of S.CORNERS) {
    const rx = ch * f - sh * l, rz = sh * f + ch * l;
    const lat = loc.lat + rx * nx + rz * nz;
    const pen = Math.max(lat - hi, lo - lat);
    if (pen > best) { best = pen; brx = rx; brz = rz; side = lat - hi > lo - lat ? 1 : -1; bf = f; bl = l; }
  }
  if (best <= 0) return;
  // Wall normal, pointing out of the track into the barrier.
  const Nx = nx * side, Nz = nz * side;
  c.x -= Nx * best; c.z -= Nz * best;
  c.lat -= side * best;
  const [vx, vz] = worldVel(c);
  const pvx = vx - c.yawRate * brz, pvz = vz + c.yawRate * brx;
  const vn = pvx * Nx + pvz * Nz;
  if (vn <= 0) return;
  // IMPACT: barrier type here sets restitution and friction (Touch-band contacts keep the old numbers)
  const cls = classOf(c), barrier = barrierAt(T, i, side), W = wallCoeffs(vn, barrier, cls);
  const r0 = c.yawRate, ke0 = kinetic(S.M, IZ(c), vx, vz, r0);
  const rn = brx * Nz - brz * Nx;
  const jn = ((1 + W.e) * vn) / (1 / S.M + (rn * rn) / IZ(c));
  applyImpulse(c, -Nx * jn, -Nz * jn, brx, brz);
  // Tangential friction along the barrier.
  const tx = -Nz, tz = Nx;
  const [vx2, vz2] = worldVel(c);
  const vt = (vx2 - c.yawRate * brz) * tx + (vz2 + c.yawRate * brx) * tz;
  const rt = brx * tz - brz * tx;
  let jt = -vt / (1 / S.M + (rt * rt) / IZ(c));
  jt = clamp(jt, -W.mu * jn, W.mu * jn);
  applyImpulse(c, tx * jt, tz * jt, brx, brz);
  // IMPACT: cap the spin one hit can add, never gain energy, then parts / kick / report
  capYaw(c, r0, cls);
  energyGuard(c, null, ke0);
  applyImpact(c, { vn, vt: Math.abs(vt), nx: Nx, nz: Nz, x: c.x + brx, z: c.z + brz, f: bf, l: bl, kind: 'wall', barrier }, cls);
  tyreHit(c, vn, bf, bl);   // TYRES: a heavy hit on a corner can cut that tyre
  addDamage(c, vn, bf > 1);
}

// IMPACT: total kinetic energy (linear + yaw) of `cars` must not exceed ke0 after a contact.
// Only the yaw capping can break that; if it did, take the excess out of the yaw.
const keOf = (q) => {
  const ch = Math.cos(q.h), sh = Math.sin(q.h), vx = ch * q.v - sh * q.vy, vz = sh * q.v + ch * q.vy;
  return kinetic(specOf(q).M, IZ(q), vx, vz, q.yawRate);
};
function energyGuard(a, b, ke0) {   // b may be null (barrier contact)
  let ke = keOf(a) + (b ? keOf(b) : 0);
  for (let k = 0; k < 2 && ke > ke0; k++) {
    const q = k === 0 ? a : b;
    if (!q) break;
    const rot = 0.5 * IZ(q) * q.yawRate * q.yawRate;
    if (rot <= 0) continue;
    const cut = Math.min(rot, ke - ke0);
    q.yawRate *= Math.sqrt((rot - cut) / rot);
    ke -= cut;
  }
}

// Car-to-car: two circles per car. Overlaps are pushed apart and resolved with an impulse along the
// contact normal (restitution + friction) at the contact point, so off-centre hits yaw the cars.
// Also works out slipstream (c.tow) and dirty air (c.dirty) for the next physics step.
export function collideCars(cars, dt = 1 / 120) {
  for (const c of cars) { c.tow = 0; c.dirty = 0; }
  for (let a = 0; a < cars.length; a++) {
    for (let b = a + 1; b < cars.length; b++) {
      const A = cars[a], B = cars[b];
      const SA = specOf(A), SB = specOf(B), same = SA === SB;
      const RR = SA.COLL_R + SB.COLL_R;   // contact distance (2R for two of a kind)
      if ((A.crestAir && A.airY > 1) || (B.crestAir && B.airY > 1)) continue;   // one is flying off a crest: no contact, no tow
      const ddx = B.x - A.x, ddz = B.z - A.z, d2 = ddx * ddx + ddz * ddz;
      const TR = Math.max(SA.TOW_RANGE, SB.TOW_RANGE);
      if (d2 < TR * TR) { aero(A, B, ddx, ddz); aero(B, A, -ddx, -ddz); }
      if (d2 > 64) continue;
      // A fallen bike's rider is off: the sliding bike is a low obstacle; still collide with it.
      for (const ka of [-SA.COLL_OFF, SA.COLL_OFF]) for (const kb of [-SB.COLL_OFF, SB.COLL_OFF]) {
        const cha = Math.cos(A.h), sha = Math.sin(A.h), chb = Math.cos(B.h), shb = Math.sin(B.h);
        const ax = A.x + cha * ka, az = A.z + sha * ka;
        const bx = B.x + chb * kb, bz = B.z + shb * kb;
        const dx = bx - ax, dz = bz - az, d = Math.hypot(dx, dz);
        if (d < 0.001 || d >= RR) continue;
        const ux = dx / d, uz = dz / d;
        const push = (RR - d) / 2;
        // Push apart by inverse mass (equal halves for two of a kind).
        const wa = same ? 1 : (2 * SB.M) / (SA.M + SB.M), wb = same ? 1 : 2 - wa;
        A.x -= ux * push * wa; A.z -= uz * push * wa; B.x += ux * push * wb; B.z += uz * push * wb;
        // Contact point and lever arms.
        const px = (ax + bx) / 2, pz = (az + bz) / 2;
        const rax = px - A.x, raz = pz - A.z, rbx = px - B.x, rbz = pz - B.z;
        const [avx, avz] = worldVel(A), [bvx, bvz] = worldVel(B);
        const vax = avx - A.yawRate * raz, vaz = avz + A.yawRate * rax;
        const vbx = bvx - B.yawRate * rbz, vbz = bvz + B.yawRate * rbx;
        const rvx = vbx - vax, rvz = vbz - vaz;
        const vn = rvx * ux + rvz * uz;          // < 0: closing
        A.bump = B.bump = 0.2;
        if (vn >= 0) continue;
        // IMPACT: class-pair coefficients (Touch-band car contacts keep the old numbers), energy, yaw
        const clsA = classOf(A), clsB = classOf(B), PC = pairCoeffs(-vn, clsA, clsB);
        const ra0 = A.yawRate, rb0 = B.yawRate;
        const ke0 = kinetic(SA.M, IZ(A), avx, avz, ra0) + kinetic(SB.M, IZ(B), bvx, bvz, rb0);
        const ran = rax * uz - raz * ux, rbn = rbx * uz - rbz * ux;
        const K = same ? 2 / SA.M + (ran * ran + rbn * rbn) / IZ(A)
          : 1 / SA.M + 1 / SB.M + (ran * ran) / IZ(A) + (rbn * rbn) / IZ(B);
        const jn = (-(1 + PC.e) * vn) / K;
        applyImpulse(A, -ux * jn, -uz * jn, rax, raz);
        applyImpulse(B, ux * jn, uz * jn, rbx, rbz);
        // friction
        const tx = -uz, tz = ux;
        const vt = rvx * tx + rvz * tz;
        const rat = rax * tz - raz * tx, rbt = rbx * tz - rbz * tx;
        let jt = -vt / (same ? 2 / SA.M + (rat * rat + rbt * rbt) / IZ(A)
          : 1 / SA.M + 1 / SB.M + (rat * rat) / IZ(A) + (rbt * rbt) / IZ(B));
        jt = clamp(jt, -PC.mu * jn, PC.mu * jn);
        applyImpulse(A, -tx * jt, -tz * jt, rax, raz);
        applyImpulse(B, tx * jt, tz * jt, rbx, rbz);
        capYaw(A, ra0, clsA); capYaw(B, rb0, clsB);
        energyGuard(A, B, ke0);
        const closing = -vn;
        // The nose took the hit if the contact is on its front circle and ahead of it.
        const aFront = ka > 0 && ux * cha + uz * sha > 0.35;
        const bFront = kb > 0 && -(ux * chb + uz * shb) > 0.35;
        // IMPACT: contact point in each car's frame, then parts / kick / report, then damage
        applyImpact(A, { vn: closing, vt: Math.abs(vt), nx: ux, nz: uz, x: px, z: pz, f: rax * cha + raz * sha,
          l: -rax * sha + raz * cha, kind: 'car', other: B }, clsA);
        applyImpact(B, { vn: closing, vt: Math.abs(vt), nx: -ux, nz: -uz, x: px, z: pz, f: rbx * chb + rbz * shb,
          l: -rbx * shb + rbz * chb, kind: 'car', other: A }, clsB);
        addDamage(A, closing, aFront, true); addDamage(B, closing, bFront, true);
        tyreHit(A, closing, rax * cha + raz * sha, -rax * sha + raz * cha);   // TYRES: wheel-to-wheel contact
        tyreHit(B, closing, rbx * chb + rbz * shb, -rbx * shb + rbz * chb);
      }
    }
  }
}

// Slipstream and dirty air on `c` from a car `o` at offset (dx, dz).
function aero(c, o, dx, dz) {
  const S = specOf(c);   // car and bike: P's values; TRUCK: longer, wider tow
  const ch = Math.cos(c.h), sh = Math.sin(c.h);
  const fwd = dx * ch + dz * sh, side = Math.abs(-dx * sh + dz * ch);
  if (fwd < 3 || side > S.TOW_WIDTH) return;
  const lat = 1 - 0.5 * (side / S.TOW_WIDTH);
  const tow = clamp(1 - (fwd - 3) / (S.TOW_RANGE - 3), 0, 1) * lat;
  if (tow > c.tow) c.tow = tow;
  if (fwd < S.DIRTY_RANGE) {
    const dirty = (1 - fwd / S.DIRTY_RANGE) * lat;
    if (dirty > c.dirty) c.dirty = dirty;
  }
}
