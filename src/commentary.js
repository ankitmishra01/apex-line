// Live race commentary: a two-person booth of made-up commentators who react to what is
// actually happening in the race. Pure logic first (no DOM, runs in Node tests), then a small
// browser-only UI: a lower-third caption and optional speech through the browser's own
// speechSynthesis (no downloads, nothing sent anywhere). The game stays silent by default:
// the voice only speaks when sound is on (M) AND the menu says "Captions + voice".
//
// How it is wired: main.js calls commentary.reset() when a race is set up, commentary.update()
// every physics step, and forwards Arcade events to commentary.event(). Everything else
// (positions, passes, battles, laps, spins, damage, weather) is read straight off the car and
// weather state, so the rest of the game does not need to know the booth exists.
//
// Live, like TV: race news is said and captioned within LIVE_TTL (1 s) of the moment it happened or
// dropped; bigger news cuts off chatter, replies and lesser calls (CUT_MIN after they start); status
// summaries (your start, your lap, the podium, your result) wait for the first gap; chatter waits for
// a proper silence. No line is said twice in a race. Corners come from the track's curvature
// (mapCorners), so passes and incidents are placed: "into Turn 4", "at the Turn 8 hairpin",
// "down the back straight".

// ---------------------------------------------------------------------------------------------
// The booth (original characters)
import { moodOf, humanize, prosody } from './booth-voice.js';
import { MORE } from './commentary-lines.js';
import { spokenWork } from './pitcrew.js';   // PITCREW: "new tyres and a new front wing"

export const CREW = {
  lead: { id: 'lead', name: 'Callum Reade', role: 'Play-by-play' },   // calls every moment as it happens
  colour: { id: 'colour', name: 'Marisol Vey', role: 'Analyst' },      // adds an opinion a beat later, after the big moments only
};

// Tiny event bus, so other modules can talk to the booth (or listen to it) without imports.
export function createBus() {
  const subs = new Map();
  return {
    on(type, fn) { if (!subs.has(type)) subs.set(type, new Set()); subs.get(type).add(fn); return () => subs.get(type)?.delete(fn); },
    emit(type, data) { for (const fn of subs.get(type) || []) { try { fn(data); } catch { /* never break the race */ } } for (const fn of subs.get('*') || []) { try { fn(type, data); } catch {} } },
  };
}
export const bus = createBus();

// ---------------------------------------------------------------------------------------------
// Line banks. {A} subject, {B} other car, {C} third car, {where} a place on the circuit,
// {pos} "P3", {posw} "third", {gap} seconds, {lap}/{laps}/{left}, {circuit}, {region}, {time},
// {n}, {nth}, {rankw}, {item}, {field} cars/bikes, {colA}/{colB} livery colour.
// Banks starting "c_" belong to the colour analyst; everything else is the lead voice.
// Player banks speak to the player as "you".
const B = {
  intro: [
    'Welcome to {circuit}. {n} {field} on the grid, {laps} to run, and the lights are about to come on.',
    'We are set at {circuit}, {region}. {pole} starts from pole. Here we go.',
    '{n} {field}, {laps}, one {circuit}. Grid is formed up.',
    'Good to have you with us at {circuit}. {pole} has the best seat in the house.',
    'Everyone settled on the grid at {circuit}. {laps} of racing ahead of us.',
  ],
  intro_wet: [
    '{circuit} is soaking wet. {n} {field}, {laps}, and not much grip anywhere.',
    'Spray everywhere on the grid at {circuit}. This could be chaos.',
    'A wet one at {circuit}. {pole} on pole, but pole means less in the rain.',
  ],
  // QUALI: after a qualifying lap the intro talks about your grid slot ({gridw} = sixth ...)
  intro_pole_you: [
    'Pole position for you at {circuit}. Now you have to keep it.',
    'You qualified on pole at {circuit}. {laps} to defend it.',
    'Nobody went quicker than you in qualifying. You start from pole at {circuit}.',
  ],
  intro_grid_you: [
    'Qualifying put you {gridw} on the grid at {circuit}. {laps} to move forward.',
    'You line up {gridw} at {circuit} after that qualifying lap.',
    'After qualifying you start {gridw} at {circuit}. Let us see what you can do from there.',
  ],
  intro_night: [
    'Under the lights at {circuit}. {n} {field}, {laps} to go.',
    'Night racing at {circuit}, and the floodlights are blazing. {pole} on pole.',
  ],
  lights: [
    'Lights out and away we go!',
    'And it is lights out at {circuit}!',
    'Five reds... and they are gone!',
    'Lights out! Here comes the charge to {t1}!',
    'They are away! Racing at {circuit}!',
    'Go, go, go! Lights out!',
  ],
  start_hold: [
    '{A} keeps it clean off the line and leads into {t1}.',
    'Good launch from {A}, still out front.',
    '{A} converts pole into the lead. Textbook.',
    'No drama for {A} at the front.',
    '{A} away cleanly and already pulling a gap.',
  ],
  start_hold_you: [
    'Clean launch from pole! You lead into {t1}.',
    'You convert pole into the lead. Textbook start.',
    'No drama for you at the front. You lead them away.',
    'A perfect getaway from pole, and you are already pulling a gap.',
  ],
  start_steal_you: [
    '{A} beats you off the line! {A} leads into {t1}.',
    'Slow away from pole! {A} sweeps past you into the lead.',
    'You bogged down on pole, and {A} pounces. {A} leads.',
  ],
  start_steal: [
    '{A} has beaten {B} off the line! {A} leads!',
    'Brilliant getaway from {A}, round the outside of {B} and into the lead!',
    '{B} bogged down and {A} pounces. New leader already!',
    'What a launch from {A}! Pole-sitter {B} is beaten to {t1}.',
  ],
  start_player_up: [
    'You have launched well there, up to {pos} already!',
    'Great getaway! {n} gained on the run to {t1}.',
    'Look at that start! From {gridw} on the grid to {posw}.',
    'Fantastic reactions! You are up to {pos} before the first corner.',
  ],
  start_player_down: [
    'Slow away for you, down to {pos}.',
    'Bit of wheelspin there, and you have dropped to {pos}.',
    'Not the start you wanted. {pos} now.',
  ],
  start_player_same: [
    'A tidy start, and you hold {pos}.',
    'Holding station in {pos} through the opening corners.',
    'Steady away, {pos} for now. Patience.',
  ],
  c_start: [
    'The first corner is where races get lost, not won. Nobody wanted to be a hero there.',
    'You could hear the clutches biting. Proper getaway.',
    'Grip off the line is all about the first ten metres, and {A} nailed it.',
    'Clean, sensible stuff. Everyone came through {t1} in one piece.',
    'Cold tyres, full tanks of adrenaline. Always a nervy first lap.',
  ],
  lap1_player_up: [
    'End of lap one, and you have gained {n} already.',
    'First lap done: you are {posw}, up from {gridw} on the grid.',
    'Lap one in the books and you are on the march. {pos}.',
  ],
  lap1_player_down: [
    'A tough opening lap: {n} lost, {pos} now.',
    'Lap one done and you have slipped back to {pos}. Plenty of time.',
  ],
  lap1_player_same: [
    'One lap gone, and you are still {posw}. Time to get to work.',
    'End of lap one, holding {pos}.',
  ],
  c_lap1_mover: [
    'Biggest winner on lap one? {A}. Up {n} already.',
    'Keep an eye on {A}: {n} gained since the lights went out.',
    '{A} has made up {n} on that opening lap. Superb.',
  ],
  pass: [
    '{A} goes past {B} {where}!',
    'And {A} is through on {B} {where}.',
    '{A} dives down the inside of {B} {where}. That is {posw}.',
    '{B} cannot hold off {A}. {A} takes {pos} {where}.',
    'Lovely move from {A}, around {B} {where}.',
    'There it is! {A} past {B} {where} for {pos}.',
    '{A} gets the run on {B} and makes it stick {where}.',
    '{B} leaves the door open and {A} is straight through {where}.',
    '{A} up to {pos}! {B} had no answer {where}.',
    'Late on the brakes, {A}, and past {B} {where}.',
    '{A} slices past {B} {where}. Up into {pos}.',
    'Down goes {B}, up comes {A}. {pos} changes hands {where}.',
    '{A} through on {B} {where}. Neat and tidy.',
    'Side by side... and {A} has it! Past {B} {where}.',
  ],
  pass_again: [
    '{A} again! That is {A}\'s {nth} overtake this lap, now past {B}.',
    '{A} is on a charge: past {B}, the {nth} pass this lap.',
    'Another one for {A}! {B} goes, that is {nth} this lap.',
    '{A} picks off {B} as well, the {nth} move this lap, and up to {pos}.',
  ],
  pass_trouble: [
    '{B} is still gathering it up and {A} takes full advantage {where}.',
    '{A} picks up the pieces and nips past a wounded {B}.',
    'One driver\'s misfortune: {A} sails past the stricken {B} {where}.',
  ],
  lead_change: [
    'New leader! {A} takes the lead from {B} {where}!',
    '{A} into the lead! {B} is demoted to second!',
    'Change at the front! {A} past {B} {where} for the lead!',
    'And {A} leads the race! What a move on {B}!',
    'It is {A} in front now! {B} could not hold on {where}.',
    '{A} has done it, through on {B} for P1 {where}!',
    'We have a new race leader: {A}, past {B} {where}!',
    'The lead changes hands! {A} gets {B} {where}!',
  ],
  lead_back: [
    'And {A} takes it straight back! {B} only led for a moment.',
    'They swap again! {A} is back in front {where}!',
    'Back and forth at the front: {A} retakes the lead from {B} {where}!',
    '{A} hits straight back! The lead is {A}\'s again.',
  ],
  c_lead_back: [
    'This is a proper duel. Neither of them will settle for second.',
    'Pass, re-pass. This is what we came for.',
    '{B} got the move done and then left the door open on the very next straight.',
  ],
  c_lead_change: [
    'That had been coming. {A} was quicker everywhere.',
    '{B} will be kicking themselves, that door was wide open.',
    'Proper racecraft. {A} set that up a full corner earlier.',
    'Now {A} has to defend, and that is a different job altogether.',
    '{B} is not done yet. Watch the gap on the next straight.',
    'Bold, but fair. You leave a car\'s width, you get a clean pass.',
    'That is lead change number {n} today. What a race.',
  ],
  player_pass: [
    'You are through on {B} {where}! Up to {pos}!',
    'And you have done {B} {where}. That is {pos}!',
    'Brilliant move on {B} {where}, you are now {posw}!',
    'Past {B}! Up to {pos} {where}.',
    'You have found a way past {B} {where}. Lovely!',
    'Down the inside of {B} {where}, and it sticks! {pos}.',
    'Great exit, great move: {B} dispatched {where}. {pos}.',
    '{B} is in your mirrors now! {pos} {where}.',
  ],
  player_pass_multi: [
    'Two in one go! You are up to {pos}!',
    'You have picked off {n} cars there. Into {pos}!',
    'A double move! {pos} now, and still climbing.',
  ],
  player_lead: [
    'You are leading the race! Past {B} {where}!',
    'Into the lead! {B} is powerless {where}!',
    'P1! You have taken the lead from {B} {where}!',
    'You are in front! What a move on {B}!',
  ],
  player_passed: [
    '{A} gets you {where}. Down to {pos}.',
    'You lose a place to {A} {where}.',
    '{A} is through on you {where}, that is {pos} now.',
    'Ah, {A} slips past you {where}.',
    '{A} had the run on you there. You drop to {pos}.',
    '{A} sneaks up the inside {where}. {pos} for you.',
  ],
  player_lost_lead: [
    '{A} takes the lead from you {where}!',
    'You have lost the lead! {A} gets by {where}.',
    '{A} snatches P1 from you {where}! Fight back!',
  ],
  c_player_pass: [
    'That is how you do it. Patient on the exit, decisive on the brakes.',
    'You set that one up beautifully.',
    'Nice. Kept it tight, no way back for {B}.',
    '{B} will not enjoy watching that replay.',
    'That is {n} made up since the start now.',
    'Commitment. That is what passes look like.',
  ],
  c_player_passed: [
    'Do not panic. Get a good exit and the tow will bring you back.',
    '{A} was simply faster there. Regroup and go again.',
    'You covered the inside and {A} went round the outside. It happens.',
    'Stay with {A}. The next straight is your chance.',
  ],
  battle: [
    '{A} and {B} nose to tail, only {gap} seconds apart.',
    'Look at this scrap for {pos}: {B} all over the back of {A}.',
    '{B} is right in {A}\'s mirrors. {gap} seconds between them.',
    'Great battle brewing for {pos}. {A} leads {B} by {gap}.',
    '{A} is under real pressure from {B} now.',
    '{B} hunting down {A}: just {gap} seconds in it.',
    'Tight one for {pos}: {A} ahead, {B} sniffing for a gap.',
  ],
  battle_lead: [
    'Fight for the lead! {B} is {gap} seconds behind {A}.',
    '{A} leads, but {B} is right there, {gap} seconds back.',
    'The lead is under threat: {B} glued to the gearbox of {A}.',
    'Nothing in it at the front. {A} from {B}, {gap} seconds.',
  ],
  battle_you_ahead: [
    '{B} is right on your tail, {gap} seconds back.',
    'Watch your mirrors, {B} is all over you.',
    'You are defending {pos} from {B}. {gap} seconds in it.',
    '{B} wants your {pos}. Keep it tight into the corners.',
  ],
  battle_you_behind: [
    'You are right with {A} now, {gap} seconds back.',
    '{A} is in range! Look for the tow.',
    'Closing on {A} for {pos}. {gap} seconds.',
    'You have caught {A}! Now find a way by.',
  ],
  c_battle: [
    '{B} needs a better exit out of the last corner to get alongside.',
    'Two drivers who never give an inch. Watch this.',
    'Dirty air costs grip in the corners. {B} has to be patient.',
    'This could go on for laps.',
    'The one behind always looks quicker. Doing something about it is the hard part.',
  ],
  spin: [
    '{A} has spun {where}!',
    'Oh, {A} is round! Spin {where}.',
    'Big moment for {A}, facing the wrong way {where}.',
    '{A} loses it {where} and spins!',
    'Trouble for {A}! Round {where}.',
  ],
  spin_wet: [
    '{A} spins {where}. The grip just is not there in these conditions.',
    'Aquaplaning! {A} is round {where}.',
    '{A} caught out by the wet {where}. Spun!',
  ],
  // TYRES: punctures (tyres.js, through commentary.event({ type: 'puncture', target, wheel }))
  puncture: [
    '{A} has a puncture!',
    'Puncture for {A}! That {wheel} tyre is gone.',
    '{A} has picked up a puncture {where}. A long way home on that.',
    'Oh, trouble for {A}: the {wheel} tyre has let go.',
  ],
  puncture_you: [
    'You have a puncture! Bring it home gently.',
    'Puncture on your {wheel}! Nurse it round.',
    'That is a puncture for you. Keep it out of the way and limp on.',
  ],
  c_puncture: [
    'All those lock-ups caught up with the tyre in the end.',
    'Flat-spotted it earlier, and now it has paid the price.',
    'Watch the speed drop. You cannot race on a rim.',
  ],
  spin_you: [
    'You have spun {where}!',
    'Round you go {where}. Get it pointed the right way!',
    'Oh no, a spin for you {where}.',
  ],
  c_spin: [
    'Too much throttle on the exit. Easy to do.',
    'Once the rear goes at that speed, you are a passenger.',
    'That has cost a handful of seconds, maybe more.',
    'Cold, wet or tired tyres: one of those caught {A} out.',
  ],
  contact: [
    'Contact! {A} and {B} touch {where}.',
    'Wheel to wheel and they have banged together, {A} and {B}!',
    '{A} and {B} make contact {where}!',
    'A bump between {A} and {B} {where}. Both carry on.',
  ],
  contact_you: [
    'Contact! You and {B} touch {where}.',
    'You have banged wheels with {B}!',
    'Bump! You and {B} {where}.',
  ],
  wall: [
    '{A} clips the barrier {where}!',
    '{A} finds the wall {where}. That will hurt.',
    'Into the barrier for {A} {where}!',
  ],
  wall_you: [
    'You have hit the wall {where}!',
    'Ouch. Into the barrier {where}.',
  ],
  // Big band (closing speed 25 m/s and up, impact.band 4)
  wall_big: [
    'Huge impact for {A} {where}! That was a very big hit.',
    '{A} has gone in hard {where}. Debris everywhere.',
    'A massive one for {A} {where}. The barrier took all of that.',
  ],
  wall_big_you: [
    'A huge hit for you {where}! Is the car still in one piece?',
    'That was enormous. You have gone in hard {where}.',
  ],
  contact_big: [
    'Big contact between {A} and {B} {where}! Bits of car flying.',
    'A heavy collision, {A} and {B} {where}!',
  ],
  wing: [
    '{A} has lost the front wing!',
    'Front wing gone for {A}, there is carbon all over the track.',
    '{A} damaged, front wing off. That car will understeer everywhere now.',
  ],
  wing_you: [
    'Your front wing is gone! Expect understeer.',
    'That is your front wing off. Careful into the slow corners.',
  ],
  c_wing: [
    'Without the front wing the car just will not turn in. Every hairpin is a struggle now.',
    'Losing that much downforce at the front costs seconds a lap.',
  ],
  // DAMAGE: any driver, once per state (debounced across the field)
  dmg_slow: [
    '{A} is slowing with damage. That car is not right.',
    '{A} is losing time now, the damage is starting to tell.',
    'Trouble for {A}. Down on speed with that damage.',
  ],
  dmg_slow_you: [
    'You are losing speed with that damage. Keep it on the road.',
    'The damage is costing you on the straights now.',
  ],
  dmg_smoke: [
    '{A} is smoking badly!',
    'Look at the smoke from {A}. That car is limping.',
    '{A} is in real trouble, smoke pouring out of the back.',
  ],
  dmg_smoke_you: [
    'You are smoking badly! Nurse it home.',
    'There is smoke coming off your car. It is limping now.',
  ],
  dmg_wheel: [
    '{A} has a bent wheel, you can see it wobbling.',
    '{A} is pulling to one side. Something is bent on that car.',
  ],
  dmg_wheel_you: [
    'That wheel is bent. The car will pull to one side.',
  ],
  c_dmg: [
    'Once a car is damaged like that, everyone behind smells blood.',
    'The damage costs a little everywhere: on the straights, under braking, in every corner.',
    'That car will be a sitting duck on the next straight.',
  ],
  // PITS: pit stops (main.js forwards pits.js events through commentary.event())
  pit_in: [
    '{A} dives into the pits.',
    '{A} peels off into the pit lane.',
    'And {A} is coming in! {A} heads down the pit lane.',
    '{A} takes to the pit lane. Repairs coming.',
  ],
  pit_in_you: [
    'You dive into the pits.',
    'Into the pit lane you go. The crew is ready for you.',
    'You are coming in. Watch the limiter.',
  ],
  pit_stop: [
    'A {stop}-second stop for {A}.',   // PITCREW: {stop} is the time stationary; {secs} the whole pit lane
    '{A} is back out after {secs} seconds in the pit lane.',
    'That stop cost {A} {secs} seconds.',
  ],
  pit_stop_you: [
    'A {stop}-second stop for you.',
    'You are away after {secs} seconds in the pit lane.',
  ],
  c_pit_out: [
    '{A} comes out of the pits in {pos}.',
    'And {A} rejoins in {pos}.',
    '{A} is back in the race, {pos} now.',
  ],
  c_pit_out_you: [
    'You come out of the pits in {pos}.',
    'You rejoin in {pos}. Go and get them.',
  ],
  c_wing_arcade: [
    'In Arcade the crew patches it at the line. Survive until then.',
    'They will bolt a new wing on as they cross the line. Just get there.',
  ],
  crash_bike: [
    '{A} is down! Rider thrown off {where}!',
    'Big crash for {A}! The bike is sliding away {where}.',
    '{A} high-sides {where} and is off the bike!',
    'Oh, {A} falls {where}! The rider looks okay.',
  ],
  crash_bike_you: [
    'You are down! Thrown off {where}!',
    'Off the bike! Hang on, you will be back on in a moment.',
  ],
  c_crash_bike: [
    'The rider is up and running. That is the main thing.',
    'Lose the front at that lean angle and there is nothing you can do.',
    'A couple of seconds to remount, and a lot of places gone.',
  ],
  hit_cannon: [
    '{A} lights up {B} with the Pulse Cannon!',
    'Pulse Cannon hit from {A}, and {B} is shaken!',
    'Zap! {A} tags {B} with a cannon bolt.',
    '{B} takes a Pulse Cannon round from {A}!',
  ],
  hit_seeker: [
    'Seeker away from {A}... and it finds {B}!',
    '{A}\'s missile homes in on {B}. Direct hit!',
    'Boom! {B} takes a Seeker from {A}.',
    'Locked on and launched: {A}\'s Seeker nails {B}.',
  ],
  hit_oil: [
    '{B} hits the oil! That is {A}\'s slick.',
    '{B} is sliding all over {A}\'s oil.',
    'Oil from {A} catches out {B}!',
    '{B} through the slick that {A} left behind. Lucky to keep it on the road.',
  ],
  hit_mine: [
    '{B} drives straight over {A}\'s mine! Up in the air!',
    'Spike Mine! {B} is launched, courtesy of {A}.',
    'Boom! {A}\'s mine claims {B}.',
    '{B} never saw {A}\'s mine. Airborne!',
  ],
  hit_emp: [
    'EMP from {A}! {B} is powerless.',
    '{A} sets off the EMP. {B} is caught in the blast.',
    'Lights out for {B}\'s electrics! {A} with the EMP.',
  ],
  hit_emp_multi: [
    '{A}\'s EMP knocks out {n} cars at once!',
    'Massive EMP from {A}, and {n} cars lose power!',
  ],
  hit_gun: [
    '{A} rakes {B} with the twin guns, and {B} spins!',
    '{A} empties the guns into {B}, and {B} is round!',
    'Gunfire from {A}, and {B} is spun around!',
    '{A} peppers {B} until the rear lets go. Spin!',
  ],
  hit_by_you: [
    'Got {B}! Your {item} hits home.',
    'Direct hit on {B}!',
    'You have nailed {B} with the {item}!',
    '{item} from you, and {B} is in trouble!',
    'Bullseye! {B} feels your {item}.',
  ],
  hit_on_you: [
    'You have been hit! {A}\'s {item}.',
    '{A} gets you with the {item}!',
    'Ouch, {item} from {A} catches you.',
    'You are the target! {A} with the {item}.',
  ],
  hit_on_you_hazard: [
    'You are caught out by the {item}!',
    'That {item} has got you. Hang on!',
  ],
  shield: [
    '{B}\'s shield soaks up {A}\'s {item}!',
    'Shield up! {B} shrugs off the {item} from {A}.',
    'Blocked! {B} was ready for that one.',
  ],
  shield_you: [
    'Your shield took that! Perfect timing.',
    'Blocked! {A}\'s {item} bounces off your shield.',
  ],
  c_hit: [
    'Arcade rules: nobody is safe in front.',
    '{B} has taken {nhits} hits this race already.',
    'That is {A}\'s {nth} hit of the race.',
    'Timing those items is an art. {A} waited for the perfect moment.',
    'Hold a shield in reserve and that would never have happened.',
  ],
  intro_dust: [
    '{circuit} is under a dust storm. {n} {field}, {laps}, and the visibility is poor.',
    'Dust in the air at {circuit}. {pole} on pole, but nobody can see far ahead.',
  ],
  intro_ash: [
    'Ash is falling on {circuit}. {n} {field}, {laps}, and a gritty track.',
    'An ash storm at {circuit}. {pole} on pole, and grip will be hard to find.',
  ],
  spin_dust: ['{A} lost it in the dust {where}. Spun!', 'No grip on that dusty surface for {A}. A spin {where}.'],
  spin_ash: ['{A} caught out by the ash {where}. Spun!', 'The ash bites {A} {where}. Round they go.'],
  clouds_dust: ['A dust front is building on the horizon at {circuit}.', 'The sky is turning brown. A dust storm could be on the way.'],
  clouds_ash: ['The volcano is throwing up more ash over {circuit}.', 'The sky is going dark with ash. It could start falling soon.'],
  storm_dust: ['Here comes the dust storm! Grip and visibility are both dropping.', 'Dust is blowing across {circuit}. This changes everything.'],
  storm_ash: ['Ash is coming down at {circuit}! The track is getting gritty.', 'An ash fall! Grip is dropping all round {circuit}.'],
  clear_dust: ['The dust storm is passing. The track should clean up now.', 'The dust is settling at {circuit}.'],
  clear_ash: ['The ash fall is easing. The racing line will clear first.', 'No more ash falling at {circuit}.'],
  clouds: [
    'The clouds are getting darker over {circuit}.',
    'The sky is turning grey. Rain could be on the way.',
    'Look at those clouds rolling in. The teams will be watching the radar.',
  ],
  rain: [
    'And here comes the rain! Grip is dropping all round {circuit}.',
    'Rain is falling! This changes everything.',
    'Spots on the visors... and now it is properly coming down.',
    'It is raining at {circuit}! Who adapts quickest?',
  ],
  c_rain: [
    'Brake earlier, be smoother on the throttle. The painted lines will be like ice.',
    'The kerbs are treacherous when they are wet. Stay off them.',
    'Patience wins in the wet. Whoever gets greedy goes off.',
  ],
  wet_deep: [
    'Standing water now. Lap times are going up and up.',
    'The track is properly wet. Grip is way down everywhere.',
    'Spray everywhere, visibility poor. This is proper wet racing.',
  ],
  clearing: [
    'The rain is easing. A dry line should start to form.',
    'The shower is passing. Now it is all about the drying track.',
    'Rain has stopped at {circuit}!',
  ],
  dry_line: [
    'There is a dry line forming! Stay on it.',
    'You can see a dry line appearing through the corners.',
    'A dry line is coming through. Off it, it is still slippery.',
  ],
  c_dry_line: [
    'Step off the dry line to pass and you are on ice. Tricky.',
    'Lap times will tumble now, every lap a little quicker.',
  ],
  dry: [
    'The track is dry again at {circuit}.',
    'Back to full grip: the track has dried out.',
  ],
  lap_lead: [
    'Lap {lap} of {laps}. {A} leads by {gap} seconds.',
    'Into lap {lap}, and {A} still in front.',
    '{left} to go. {A} leads {B} by {gap}.',
    'Lap {lap} begins with {A} out front, {gap} seconds clear of {B}.',
  ],
  final_lap: [
    'Final lap! {A} leads {B} by {gap} seconds!',
    'Last lap at {circuit}! Can anyone stop {A}?',
    'One lap to go! {A} in front, {B} {gap} seconds back.',
    'Here comes the last lap! {A} leads the way.',
  ],
  final_lap_close: [
    'Final lap and it is tight! {B} just {gap} seconds behind {A}!',
    'Last lap, and {B} is right on {A}\'s tail! {gap} seconds!',
  ],
  final_lap_you_lead: [
    'Final lap, and you are leading! {B} is {gap} seconds behind.',
    'Last lap! You are in front. Bring it home!',
    'One lap to go and you lead the race. {B} is {gap} seconds back.',
  ],
  lap_lead_you: [
    'Lap {lap} of {laps}, and you are leading by {gap} seconds.',
    'You lead {B} by {gap} as we start lap {lap}.',
  ],
  podium_you1: [
    'You win from {B} and {C}. What a podium!',
    'The podium: you on the top step, {B} second, {C} third.',
  ],
  podium_you2: [
    '{A} wins, and you take second ahead of {C}.',
    'The podium: {A}, then you in second, and {C} third.',
  ],
  podium_you3: [
    '{A} wins from {B}, and you complete the podium!',
    'The podium: {A}, {B}, and you in third. Brilliant.',
  ],
  final_lap_you: [
    'Last lap for you, running {pos}. Give it everything!',
    'Final lap, you are {posw}. One more push!',
  ],
  fastest_lap: [
    'Fastest lap of the race for {A}! A {time}.',
    '{A} goes quickest of all: {time}.',
    'Quickest lap yet from {A}, {time}.',
    'Purple sectors for {A}, and a {time}. Fastest of the race.',
  ],
  fastest_lap_you: [
    'Fastest lap of the race! You have done a {time}.',
    'You have just set the fastest lap: {time}!',
    'Nobody has gone quicker today: a {time} from you!',
  ],
  you_pb: [
    'Personal best for you: {time}. That is the {rankw} fastest lap of the race.',
    'A {time}, your best yet, and the {rankw} quickest of anyone so far.',
    'Faster again! {time} for you, {rankw} best lap of the race.',
  ],
  you_pb_plain: [
    'A {time} for you. Your best lap so far.',
    'Personal best! {time}, and you are finding the rhythm.',
    'Quicker again from you: {time}.',
  ],
  c_fastest: [
    'The car has come alive. That pace wins races.',
    'Clean lap, every apex clipped. Lovely to watch.',
    'That is a marker for everyone else.',
  ],
  winner: [
    '{A} wins at {circuit}!',
    'Chequered flag! {A} takes victory!',
    'And {A} crosses the line to win!',
    'Victory for {A} at {circuit}! What a drive!',
  ],
  winner_you: [
    'You have won at {circuit}! What a drive!',
    'Chequered flag, and you win it!',
    'Victory! You take the win at {circuit}!',
  ],
  photo: [
    'Photo finish! {A} by a whisker from {B}!',
    'Side by side to the line, and {A} gets it by {gap} seconds!',
    'Too close to call... it is {A}, by {gap} from {B}!',
  ],
  podium: [
    '{A} wins, {B} second, {C} completes the podium.',
    'The podium: {A}, {B} and {C}.',
    'Top three: {A} from {B}, with {C} in third.',
  ],
  you_result_up: [
    'You take the flag in {pos}, {n} up on your grid slot. Great drive.',
    '{posw} at the flag for you, up {n} from {gridw} on the grid.',
    'From {gridw} to {posw}. That is {n} gained. Well driven.',
  ],
  you_result_same: [
    '{posw} at the flag, exactly where you started.',
    'You finish {posw}. Same as the grid, but plenty learned.',
  ],
  you_result_down: [
    '{posw} for you, {n} down from the grid. One to learn from.',
    'You cross the line {posw}. A tough day: {n} lost from {gridw}.',
  ],
  c_result: [
    'That was a proper race from start to finish.',
    '{A} drove a mature race. Barely put a wheel wrong.',
    'They will be celebrating in the {colA} garage tonight.',
    'A deserved win. {A} was the class of the field.',
  ],
  // ---- the two of them talking to each other, like a TV booth ----
  // Callum throws to Marisol (appended to his line when she is about to answer)
  // and picks her point back up afterwards.
  ack: [
    'Could not agree more, Marisol.',
    'Spot on.',
    'Ha! Well said.',
    'You called that one, Marisol.',
    'Fair point, and it is showing on the timing screens.',
    'I think you are right.',
    'Absolutely. And they are not done yet.',
    'Great shout.',
    'That is why we have you in the booth, Marisol.',
    'Yeah, I was thinking exactly the same.',
    'Ha! You are not wrong.',
    'And that is the beauty of this place.',
    'Exactly right.',
    'Mm. Good point.',
    'Well, we will find out soon enough!',
  ],
  idle_you_closing: [
    'You are reeling in {B}! {gap} seconds now, and closing.',
    'Look at you go: {gap} seconds to {B}, and the gap is coming down every corner.',
    'You have got {B} in your sights. {gap} seconds. Keep pushing!',
  ],
  idle_you_pressure: [
    '{B} is right on your tail, {gap} seconds back. Stay calm and hit your marks.',
    'Check your mirrors: {B} is {gap} seconds behind and closing.',
    'Pressure from behind! {B}, just {gap} seconds back.',
  ],
  idle_you_alone: [
    'A lonely race for you in {pos}, but every tenth still counts.',
    'You are holding {pos}. Nobody close ahead or behind, so it is you against the clock.',
  ],
  idle_gap: [
    '{A} leads by {gap} seconds with {left} to go.',
    'At the front it is {A}, {gap} seconds ahead of {B}.',
    '{A} controlling things from the front. {gap} seconds the margin.',
  ],
  idle_you: [
    'You are running {posw}, {gap} seconds behind {B}.',
    '{pos} for you right now. {B} is {gap} seconds up the road.',
    'Your target is {B}, {gap} seconds ahead in {posB}.',
  ],
  // Callum alone in the quiet moments (Marisol only speaks after the big ones)
  idle_chat: [
    '{circuit} rewards a good exit far more than a late brake.',
    'The quick drivers here are the ones who are patient on the throttle.',
    'You can lose a race in one corner here and never get it back.',
    'Track temperature is climbing. The tyres will start to feel it.',
    'Look at the crowd. They have come a long way for this.',
  ],
  idle_fastest: [
    '{A} still holds the fastest lap of the race, a {time}.',
  ],
  idle_hits: [
    '{A} has landed {n} hits today, more than anyone.',
    'Top gun so far: {A}, with {n} hits.',
  ],
};
// the big pools: every kind of moment gets plenty of fresh lines (src/commentary-lines.js)
for (const [k, v] of Object.entries(MORE)) B[k] = [...(B[k] || []), ...v.filter((t) => !(B[k] || []).includes(t))];
export const BANKS = B;   // read-only view for tests

// ---------------------------------------------------------------------------------------------
// Helpers
const ORD = ['zeroth', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth',
  'eleventh', 'twelfth', 'thirteenth', 'fourteenth', 'fifteenth', 'sixteenth', 'seventeenth', 'eighteenth', 'nineteenth', 'twentieth'];
const ordw = (k) => ORD[k] || `${k}th`;
const NUMW = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const numw = (k) => NUMW[k] ?? String(k);
const places = (k) => `${numw(k)} place${k === 1 ? '' : 's'}`;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
// a gap in tenths never reads "0.0 seconds" (QA #11): under a tenth is said as 0.1
const gap1 = (g) => Math.max(0.1, g).toFixed(1);
const fmtLap = (t) => {
  if (!isFinite(t)) return '';
  const m = Math.floor(t / 60), s = t - m * 60;
  return m ? `${m}:${s.toFixed(3).padStart(6, '0')}` : s.toFixed(3);
};
// every name is a singular noun: the lines say "{item} catches you", "your {item} finds {B}" (QA: "twin guns catches")
const ITEM_NAME = { cannon: 'Pulse Cannon', seeker: 'Seeker', oil: 'oil', mine: 'Spike Mine', emp: 'EMP', gun: 'gun burst', nitro: 'Nitro', shield: 'Shield',
  nitro3: 'Nitro Pack', overdrive: 'Overdrive', ammo: 'Ammo Crate' };

// order helpers (no allocation): same cars in the same order?
function sameOrder(x, y) {
  if (x.length !== y.length) return false;
  for (let k = 0; k < x.length; k++) if (x[k] !== y[k]) return false;
  return true;
}
function copyInto(dst, src) { dst.length = src.length; for (let k = 0; k < src.length; k++) dst[k] = src[k]; return dst; }
const DETECT_DT = 0.05;      // detectors run at 20 Hz; only impacts are sampled every physics step
const DROPPED_MAX = 200;
// REALTIME: race news is said (and captioned) within LIVE_TTL s of the moment it happened, or dropped.
const LIVE_TTL = 1.0;
const CUT_MIN = 0.6;        // news may cut off the line being said once it has had this long to land
const STATUS_TTL = 6;      // status summaries are said within 6 s or dropped...
const FINISH_TTL = 12;     // ...except the podium and your result, said once the winner call and its reply are done
const BIG_PRI = 6;          // the analyst only answers lines at least this important
// status lines: summaries that wait for the first gap rather than being dropped (they stay true for a while)
const STATUS = /^(intro|pit_|lap_lead|lap1_|final_lap_you$|start_player_|podium|you_result|idle|clouds|ack)/;

function mulberry(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Livery colour to a word, so the booth can say "the teal car".
export function colourWord(hex) {
  const r = ((hex >> 16) & 255) / 255, g = ((hex >> 8) & 255) / 255, b = (hex & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (d < 0.12) return mx > 0.7 ? 'white' : mx < 0.25 ? 'black' : 'silver';
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  if (h < 15 || h >= 345) return 'red';
  if (h < 40) return 'orange';
  if (h < 65) return 'yellow';
  if (h < 100) return 'lime';
  if (h < 150) return 'green';
  if (h < 190) return 'teal';
  if (h < 250) return 'blue';
  if (h < 290) return 'purple';
  return 'pink';
}

// Corners from track curvature, numbered from the start line: Turn 1, Turn 2... plus the main
// and back straights, so any circuit (including ones added later) gets named places.
export function mapCorners(T) {
  let m = null;
  for (const th of [0.0065, 0.0045, 0.003, 0.002]) { m = mapCornersAt(T, th); if (m.corners.length >= 4) break; }   // fast, open circuits need a lower bar
  return m;
}
function mapCornersAt(T, TH) {
  const n = T.n, ds = T.ds;
  let i0 = 0, lo = Infinity;                       // start scanning from a straight bit
  for (let i = 0; i < n; i++) if (Math.abs(T.curvS[i]) < lo) { lo = Math.abs(T.curvS[i]); i0 = i; if (lo < 1e-4) break; }
  const segs = [];
  let cur = null;
  for (let k = 0; k < n; k++) {
    const i = (i0 + k) % n, c = T.curvS[i];
    if (Math.abs(c) > TH) {
      if (cur && Math.sign(c) === cur.sign && k - cur.endK <= Math.round(30 / ds)) { cur.endK = k; cur.ang += c * ds; cur.pk = Math.max(cur.pk, Math.abs(c)); }
      else { cur = { startK: k, endK: k, sign: Math.sign(c), ang: c * ds, pk: Math.abs(c) }; segs.push(cur); }
    }
  }
  const corners = segs.filter((g) => Math.abs(g.ang) > 0.3).map((g) => {
    const s0 = T.s[(i0 + g.startK) % n], s1 = T.s[(i0 + g.endK) % n];
    const a = Math.abs(g.ang);
    // a hairpin: the track turns back on itself (over ~130 degrees), or turns well past a right angle on a really
    // tight radius (under 15 m). A 90-degree street corner is a right- or left-hander, not a hairpin (QA #9)
    const kind = a > 2.3 || (a > 1.9 && g.pk > 1 / 15) ? 'hairpin' : a > 1.2 ? (g.sign > 0 ? 'right-hander' : 'left-hander') : 'kink';
    return { s0, s1: s1 < s0 ? s1 + T.L : s1, ang: g.ang, kind, radius: Math.round(1 / Math.max(1e-4, g.pk)) };
  }).sort((a, b) => a.s0 - b.s0);
  corners.forEach((c, k) => { c.num = k + 1; c.name = `Turn ${k + 1}`; });
  // straights between corners; the one through s = 0 is the main straight, the longest other is the back straight
  const straights = corners.map((c, k) => {
    const nx = corners[(k + 1) % corners.length];
    let a = c.s1 % T.L, b = nx.s0; if (b < a) b += T.L;
    return { a, b, len: b - a, to: nx };
  });
  const inS = (s, st) => { let x = s; if (x < st.a) x += T.L; return x >= st.a && x <= st.b; };
  const main = straights.find((st) => inS(0, st) || inS(T.L - 1e-6, st));
  let back = null;
  for (const st of straights) if (st !== main && st.len > 350 && (!back || st.len > back.len)) back = st;
  return { corners, main, back, inS };
}

export function placeName(map, s, L) {
  const { corners, main, back, inS } = map;
  if (!corners.length) return 'out on the circuit';
  const at = (c) => { let x = s; if (x < c.s0 - 250) x += L; return x; };
  for (const c of corners) {
    const x = at(c);
    if (x >= c.s0 - 8 && x <= c.s1) return c.kind === 'hairpin' ? `at the ${c.name} hairpin` : `in ${c.name}`;
  }
  for (const c of corners) {
    const x = at(c);
    if (x >= c.s0 - 220 && x < c.s0 - 8) return c.kind === 'hairpin' ? `into the ${c.name} hairpin` : `into ${c.name}`;
  }
  for (const c of corners) {
    let x = s; if (x < c.s1 - L / 2) x += L;
    if (x > c.s1 && x <= c.s1 + 90) return `out of ${c.name}`;
  }
  if (main && inS(s, main)) return 'down the main straight';
  if (back && inS(s, back)) return 'down the back straight';
  const nx = corners.find((c) => c.s0 > s) || corners[0];
  return `on the run to ${nx.name}`;
}

// ---------------------------------------------------------------------------------------------
// The engine: watches the race and decides what gets said, by whom, and when.
// Times: detection runs on race time; speaking pace runs on "talk time" = race time / pace,
// so at ?ts=4 the booth does not gabble four times faster than anyone can read.
export class Commentary {
  constructor({ seed = (Math.random() * 2 ** 32) >>> 0, pace = 1, enabled = true } = {}) {
    this.seed = seed; this.pace = pace; this.enabled = enabled;
    this.log = []; this.onLine = null;
    this.rng = mulberry(seed);
    this.ready = false;
  }

  // Call when the grid is set and the countdown starts.
  reset({ cars, T, circuit = {}, totalLaps = 3, weather = null, arcade = false, night = false, quali = false } = {}) {
    this.rng = mulberry(this.seed + (this.log.length * 7919));
    this.cars = cars; this.T = T; this.circuit = circuit; this.totalLaps = totalLaps; this.weather = weather; this.arcade = arcade;
    this.map = mapCorners(T);
    this.log = []; this.queue = []; this.dropped = []; this.used = new Set(); this.usedText = new Set(); this.usedThrow = new Set(); this.recentReact = []; this.lastDur = 0; this._ev = null;
    this.raceT = 0; this.talkT = 0; this.lastSaidT = -99; this.nextFree = 0; this.lastPri = 0;
    this.state = 'countdown'; this.started = false;
    this.info = new Map();
    this.pval = new Map();
    this.raw = cars.slice();
    const grid = this._sortRaw().slice();
    grid.forEach((c, k) => this.info.set(c, {
      grid: k + 1, passes: 0, passLap: -1, passesThisLap: 0, spinCool: 0, contactCool: 0, wingSaid: false,
      fallen: false, trouble: -99, hits: 0, hitsTaken: 0, laps: c.laps ?? -1, best: Infinity,
      candS: c.s, imp: null, btlAhead: null, btlT: 0, btlSaid: new Map(),
    }));
    this.recs = cars.map((c) => this.info.get(c));      // per-step impact sampling, aligned with cars
    this.order = grid; this.cand = grid.slice(); this.candT = 0;
    this.pole = grid[0];
    this.leadChanges = 0; this.detAcc = 0; this.allDone = false;
    this.lapTimes = []; this.fastest = Infinity; this.fastestBy = null;
    this.leaderLap = 0; this.finalSaid = false; this.finished = []; this.podiumSaid = false;
    this.wx = { rain: false, deep: false, clearing: false, dryLine: false, dry: true, clouds: false, everWet: (weather?.wet || 0) > 0.08 };
    this.arcBuf = []; this.pitBuf = []; this.boostSaid = {}; this.startChecked = false; this.lap1Checked = false; this.dmgCool = 0;
    this.night = night;
    this.player = cars.find((c) => c.player) || null;
    this.ready = true;
    if (!this.enabled) return;
    const wet = (weather?.wet || 0) > 0.4, px = this._px();
    const bank = wet ? (px ? 'intro_' + px : 'intro_wet') : night && this.rng() < 0.6 ? 'intro_night' : 'intro';
    const g = quali && !wet && this.player ? this.info.get(this.player).grid : 0;   // QUALI: your grid slot after qualifying
    if (g) this._say(g === 1 ? 'intro_pole_you' : 'intro_grid_you', { pri: 6, ttl: 4, vars: { gridw: ordw(g) } });
    else this._say(bank, { pri: 6, ttl: 4, vars: {} });
  }

  // dust or ash storms on space circuits use their own lines, never the rain ones
  _px() { const p = this.weather?.precip; return p && p !== 'rain' && p !== 'none' ? p : null; }

  _prog(c) { return (c.laps ?? -1) * this.T.L + c.s; }
  // running order into this.raw, in place (insertion sort: the order barely changes between ticks)
  _sortRaw() {
    const raw = this.raw, pv = this.pval;
    for (let k = 0; k < raw.length; k++) pv.set(raw[k], this._prog(raw[k]));
    for (let i = 1; i < raw.length; i++) {
      const c = raw[i], v = pv.get(c);
      let j = i - 1;
      while (j >= 0 && pv.get(raw[j]) < v) { raw[j + 1] = raw[j]; j--; }
      raw[j + 1] = c;
    }
    return raw;
  }
  clearQueue() { if (this.queue) this.queue.length = 0; }
  _name(c) { if (!c) return 'a hazard'; return c.player ? 'you' : String(c.name || '?').split(' ').pop(); }
  _pos(c) { return this.order.indexOf(c) + 1; }

  // Arcade events from items.js ({ type, by, target, item }).
  event(e) {
    if (!this.ready || !this.enabled || !e) return;
    if (e.type === 'puncture') {   // TYRES: any driver's puncture, said straight away
      const c = e.target; if (!c || !this.info.has(c)) return;
      const I = this.info.get(c); I.trouble = this.raceT;
      if (this.raceT - (I.punctSaid ?? -99) < 20) return;
      I.punctSaid = this.raceT;
      const vars = { A: c, wheel: e.wheel || 'tyre', where: placeName(this.map, c.s, this.T.L) };
      this._say(c.player ? 'puncture_you' : 'puncture', { pri: c.player ? 8 : this._pos(c) <= 3 ? 7 : 6, ttl: 3, vars, follow: c.player ? null : 'c_puncture', fp: 0.4, fvars: vars });
      return;
    }
    // PITS: { type: 'pit_in' | 'pit_out', car, secs } from pits.js
    if (e.type === 'pit_in' || e.type === 'pit_out' || e.type === 'pit_service') { (this.pitBuf || (this.pitBuf = [])).push({ ...e, t: this.raceT }); return; }   // PITCREW: + the crew's work
    if (e.type === 'boost' || e.type === 'haul' || (e.type === 'use' && e.item === 'overdrive')) { this._boostCall(e); return; }
    if (e.type !== 'hit' && e.type !== 'blocked') return;
    this.arcBuf.push({ ...e, t: this.raceT });
    const I = this.info.get(e.target);
    if (I && e.type === 'hit') I.hitT = this.raceT;      // so the spin it causes is not called twice
  }

  // ARCADE BOOST: Overdrive switched on, a big (tier 2) slide boost, a Launch Boost, a full haul of Charge Cells.
  // Live news like the rest: said now or dropped. Yours always (15 s apart per kind); rivals only near the
  // front, after the opening scramble, and at most one of each kind every 30 s. Rivals' launches are left to
  // the lights call.
  _boostCall(e) {
    const c = e.by;
    if (!c || !this.info.has(c) || c.finished) return;
    const bank = e.type === 'use' ? 'overdrive' : e.type === 'haul' ? 'cell_haul'
      : e.item === 'launch' ? 'launch_boost' : e.item === 'slide2' ? 'slide_boost' : null;
    if (!bank) return;
    const you = !!c.player;
    if (!you && (bank === 'launch_boost' || this.raceT < 7 || this._pos(c) > 4)) return;
    const key = (you ? 'you:' : '') + bank;
    this.boostSaid = this.boostSaid || {};
    if (this.raceT - (this.boostSaid[key] ?? -99) < (you ? 15 : 30)) return;
    this.boostSaid[key] = this.raceT;
    this._say(you ? `${bank}_you` : bank, { pri: you ? 5 : 4, ttl: 2.5, vars: { A: c, where: placeName(this.map, c.s, this.T.L) } });
  }

  // ctx: { state, raceT, progress(c), finishOrder }
  update(dt, ctx = {}) {
    if (!this.ready) return;
    const state = ctx.state || 'race';
    if (ctx.progress) this._prog = ctx.progress;
    this.talkT += dt / this.pace;
    if (state === 'countdown') { this._flush(true); return; }
    if (state !== 'race' && state !== 'done') return;
    this.raceT = ctx.raceT ?? this.raceT + dt;
    if (!this.enabled) return;
    if (!this.started) { this.started = true; this.queue = []; this._say('lights', { pri: 10, ttl: 3 }); this._flush(false); }
    if (this.allDone && !this.queue.length && !this.arcBuf.length) return;   // race over, booth has finished
    // impacts are consumed by main.js every step, so sample them every step (cheap, no allocation)
    const recs = this.recs, cars = this.cars;
    for (let k = 0; k < cars.length; k++) {
      const im = cars[k].impact;
      if (!im || (im.kind !== 'car' && im.kind !== 'wall')) continue;
      const r = recs[k];
      if (!r.imp || (im.strength || 0) > (r.imp.strength || 0)) r.imp = im;
    }
    this.detAcc += dt;
    if (this.detAcc < DETECT_DT) return;
    const ddt = this.detAcc; this.detAcc = 0;
    this._watchOrder(ddt);
    this._watchStart();
    this._watchLaps(ctx);
    this._watchIncidents(ddt);
    this._watchArcade();
    this._watchPits();   // PITS
    this._watchBattles(ddt);
    this._watchWeather();
    this._idle();
    this._flush(false);
  }

  // ---- detectors ----
  _watchOrder(dt) {
    const raw = this._sortRaw();
    if (!sameOrder(raw, this.cand)) {
      copyInto(this.cand, raw); this.candT = 0;
      for (let k = 0; k < raw.length; k++) this.info.get(raw[k]).candS = raw[k].s;   // where the move happened
      return;
    }
    this.candT += dt;
    // REALTIME: a change that holds for 0.3 s is a real pass (not two cars swapping for a frame);
    // the line is timed from the moment it happened, so the confirmation eats into its 1 s window
    if (this.candT < 0.3 || sameOrder(raw, this.order)) return;
    const evT = this.raceT - this.candT;
    // a confirmed change (rare): allocation is fine from here on
    const old = this.order; this.order = raw.slice();
    const moves = [];
    for (const a of raw) {
      const was = old.indexOf(a), now = raw.indexOf(a);
      if (now >= was) continue;
      // PITS: a car dropping back in the pit lane is not being overtaken, and one in the pits passes nobody
      const beaten = old.slice(0, was).filter((b) => raw.indexOf(b) > now && !b.finished && !b.pit?.phase);
      if (beaten.length && !a.finished && !a.pit?.phase) moves.push({ a, beaten, now: now + 1, oldLead: old[0], evT });
    }
    if (!moves.length) return;
    // count passes
    for (const m of moves) {
      const I = this.info.get(m.a);
      const lap = Math.max(0, m.a.laps ?? 0);
      if (I.passLap !== lap || this.raceT < 6) { I.passLap = lap; I.passesThisLap = 0; }
      I.passesThisLap += m.beaten.length; I.passes += m.beaten.length;
    }
    if (this.raceT < 6) {          // opening scramble: summarised by the start check, except the lead
      const lead = moves.find((m) => m.now === 1);
      if (lead && this.raceT > 3) this._pass(lead);
      return;
    }
    // the most important move: lead change, then anything with the player, then highest position
    moves.sort((x, y) => (x.now === 1 ? -10 : 0) - (y.now === 1 ? -10 : 0)
      || ((y.a.player || y.beaten.some((b) => b.player)) - (x.a.player || x.beaten.some((b) => b.player)))
      || x.now - y.now);
    this._pass(moves[0]);
    const ply = moves.find((m) => m !== moves[0] && (m.a.player || m.beaten.some((b) => b.player)));
    if (ply) this._pass(ply);
  }

  _pass(m) {
    this._ev = m.evT; this._passing = true;
    try { this._passSay(m); } finally { this._ev = null; this._passing = false; }
  }

  _passSay(m) {
    const { a, now } = m;
    const P = this.player;
    // name the car that mattered: the old leader for a lead change, else the player, else the first one passed
    const b = (now === 1 && m.beaten.includes(m.oldLead) && m.oldLead) || m.beaten.find((x) => x.player) || m.beaten[0];
    const I = this.info.get(a), Ib = this.info.get(b);
    const where = placeName(this.map, I.candS ?? a.s, this.T.L);
    const vars = { A: a, B: b, where, pos: `P${now}`, posw: ordw(now) };
    if (now === 1) {
      this.leadChanges++;
      const back = this.lastLead && this.lastLead.a === a && this.lastLead.b === b ? null : this.lastLead;
      const swapBack = back && back.a === b && back.b === a && this.raceT - back.t < 25;
      this.lastLead = { a, b, t: this.raceT };
      if (swapBack && !a.player && !b.player) { this._say('lead_back', { pri: 9, vars, follow: 'c_lead_back', fp: 0.7 }); return; }
    }
    if (a.player) {
      const gained = this.info.get(a).grid - now;
      if (now === 1) this._say('player_lead', { pri: 9, ttl: 5, vars, follow: 'c_player_pass', fp: 0.7, fvars: { n: places(Math.max(0, gained)) } });
      else if (m.beaten.length > 1) this._say('player_pass_multi', { pri: 7, vars: { ...vars, n: numw(m.beaten.length) } });
      else this._say('player_pass', { pri: 7, ttl: 4, vars, follow: gained >= 2 ? 'c_player_pass' : null, fp: 0.45, fvars: { n: places(gained) } });
      return;
    }
    if (P && m.beaten.includes(P) && !(now === 1 && m.oldLead !== P)) {
      vars.pos = `P${this._pos(P)}`; vars.posw = ordw(this._pos(P));
      if (now === 1 && m.oldLead === P) this._say('player_lost_lead', { pri: 9, ttl: 5, vars, follow: 'c_player_passed', fp: 0.6 });
      else this._say('player_passed', { pri: 6, ttl: 4, vars, follow: 'c_player_passed', fp: 0.35 });
      return;
    }
    if (now === 1) {
      this._say('lead_change', { pri: 9, vars, follow: 'c_lead_change', fp: 0.75, fvars: { n: numw(this.leadChanges) } });
      return;
    }
    // the sharp end matters most; midfield swaps fill the silences (big grids swap a lot)
    const front = now <= Math.max(3, Math.ceil(this.cars.length / 3));
    if (this.raceT - Ib.trouble < 4) { this._say('pass_trouble', { pri: front ? 5 : 3, vars }); return; }
    if (I.passesThisLap >= 2 && I.passesThisLap <= 4) { this._say('pass_again', { pri: front ? 5 : 3, vars: { ...vars, nth: ordw(I.passesThisLap) } }); return; }
    this._say('pass', { pri: front ? 5 : 3, ttl: 3.5, vars });
  }

  _watchStart() {
    if (this.startChecked || this.raceT < 5.5) return;
    this.startChecked = true;
    const lead = this.order[0];
    const t1 = this.map.corners[0]?.name || 'the first corner';
    if (this.leadChanges) { /* already called as it happened */ }
    else if (lead === this.pole) this._say(lead.player ? 'start_hold_you' : 'start_hold', { pri: 9, ttl: 10, vars: { A: lead, t1 }, valid: () => this.order[0] === lead });
    else this._say(lead.player ? 'player_lead' : this.pole.player ? 'start_steal_you' : 'start_steal', { pri: 9, ttl: 10, vars: { A: lead, B: this.pole, t1, where: `into ${t1}` }, valid: () => this.order[0] === lead });
    const P = this.player;
    if (P && P !== lead) {
      const g = this.info.get(P).grid, now = this._pos(P);
      const vars = { pos: `P${now}`, posw: ordw(now), gridw: ordw(g), n: places(Math.abs(g - now)), t1 };
      this._say(now < g ? 'start_player_up' : now > g ? 'start_player_down' : 'start_player_same', { pri: 7, ttl: 12, vars, follow: 'c_start', fp: 0.5, fvars: { A: lead, t1 } });
    }
  }

  _watchLaps(ctx) {
    const P = this.player;
    for (const c of this.cars) {
      const I = this.info.get(c);
      const laps = c.laps ?? -1;
      if (laps === I.laps) continue;
      I.laps = laps;
      if (laps >= 1 && isFinite(c.lastLap)) this._lapDone(c, c.lastLap);
      if (c.finished && !this.finished.includes(c)) this._finish(c, ctx);
      else if (c === P && laps === 1 && !this.lap1Checked && this.totalLaps > 1) {
        this.lap1Checked = true;
        const g = I.grid, now = this._pos(P);
        const vars = { pos: `P${now}`, posw: ordw(now), gridw: ordw(g), n: places(Math.abs(g - now)) };
        const mover = [...this.cars].filter((x) => x !== P).sort((x, y) => (this.info.get(y).grid - this._pos(y)) - (this.info.get(x).grid - this._pos(x)))[0];
        const mg = mover ? this.info.get(mover).grid - this._pos(mover) : 0;
        this._say(now < g ? 'lap1_player_up' : now > g ? 'lap1_player_down' : 'lap1_player_same', { pri: 4, ttl: 5, vars,
          follow: mg >= 2 ? 'c_lap1_mover' : null, fp: 0.8, fvars: { A: mover, n: places(mg) } });
      }
    }
    // leader starting a new lap
    const lead = this.order[0];
    const ll = (lead?.laps ?? 0) + 1;
    if (lead && !lead.finished && ll > this.leaderLap) {
      this.leaderLap = ll;
      const second = this.order[1];
      const gap = second ? this._gap(lead, second) : 0;
      const vars = { A: lead, B: second, gap: gap1(gap), lap: ll, laps: this.totalLaps, left: this._lapsLeft(ll) };
      if (ll === this.totalLaps && this.totalLaps > 1 && !this.finalSaid) {
        this.finalSaid = true;
        // the final lap is always called: it outranks other big news, and if it still cannot get in it is tried again
        const retry = () => { if (!lead.finished && (lead.laps ?? 0) + 1 === ll && lead.s < this.T.L * 0.5) { this.finalSaid = false; this.leaderLap = ll - 1; } };
        if (lead.player) this._say('final_lap_you_lead', { pri: 9.5, vars, retry });
        else this._say(gap < 1 ? 'final_lap_close' : 'final_lap', { pri: 9.5, vars, retry });
        if (P && P !== lead && !P.finished) this._say('final_lap_you', { pri: 6, ttl: 8, delay: 2, vars: { pos: `P${this._pos(P)}`, posw: ordw(this._pos(P)) } });
      } else if (ll >= 2 && ll < this.totalLaps) { this._say(lead.player ? 'lap_lead_you' : 'lap_lead', { pri: 3, ttl: 6, vars }); this.lastGapT = this.talkT; }
    }
  }

  _lapsLeft(lap) { const k = this.totalLaps - lap + 1; return k === 1 ? 'one lap' : `${numw(k)} laps`; }

  _gap(a, b) { return Math.max(0, (this._prog(a) - this._prog(b)) / Math.max(15, Math.abs(b.v || 0))); }

  _lapDone(c, t) {
    const I = this.info.get(c);
    this.lapTimes.push(t);
    const prevFast = this.fastest;
    const prevBest = I.best;
    I.best = Math.min(I.best, t);
    if (t < this.fastest) { this.fastest = t; this.fastestBy = c; }
    if (!isFinite(prevFast) || c.finished && c.player) return;   // the very first lap is a reference, not news; the result says the rest
    const vars = { A: c, time: fmtLap(t) };
    if (t < prevFast) {
      this._say(c.player ? 'fastest_lap_you' : 'fastest_lap', { pri: c.player ? 6 : 5, ttl: 5, vars, follow: 'c_fastest', fp: 0.3 });
    } else if (c.player && isFinite(prevBest) && t < prevBest) {
      const rank = this.lapTimes.filter((x) => x < t).length + 1;
      this._say(rank <= 3 ? 'you_pb' : 'you_pb_plain', { pri: 5, ttl: 5, vars: { ...vars, rankw: ordw(rank) } });
    }
  }

  _finish(c, ctx) {
    const fo = ctx.finishOrder?.length ? ctx.finishOrder : null;
    this.finished.push(c);
    if (this.finished.length >= this.cars.length) this.allDone = true;
    const k = fo ? fo.indexOf(c) + 1 || this.finished.length : this.finished.length;
    if (k === 1) {
      // the gap on the road (main.js ranks finished cars by finishing order, so measure laps + s directly)
      let second = null, best = -Infinity;
      for (const x of this.cars) { if (x === c) continue; const p = (x.laps ?? -1) * this.T.L + x.s; if (p > best) { best = p; second = x; } }
      const gap = second ? Math.max(0, ((c.laps ?? 0) * this.T.L + c.s - best) / Math.max(15, Math.abs(second.v || 0))) : 9;
      // a photo finish is the winner call (one breath: who won, and by how little)
      const photo = second && gap < 0.3;
      if (photo) this._say(c.player ? 'photo_you' : 'photo', { pri: 10, ttl: 4, vars: { A: c, B: second, gap: gap.toFixed(2) }, follow: c.player ? null : 'c_result', fp: 0.6, fvars: { A: c, colA: colourWord(c.livery?.main ?? 0xffffff) } });
      else this._say(c.player ? 'winner_you' : 'winner', { pri: 10, ttl: 6, vars: { A: c }, follow: c.player ? null : 'c_result', fp: 0.6, fvars: { A: c, colA: colourWord(c.livery?.main ?? 0xffffff) } });
    }
    if (c.player) {
      const g = this.info.get(c).grid;
      const vars = { pos: `P${k}`, posw: ordw(k), gridw: ordw(g), n: places(Math.abs(g - k)) };
      if (k > 1) this._say(k < g ? 'you_result_up' : k > g ? 'you_result_down' : 'you_result_same', { pri: 9, ttl: 20, vars });
      else this._say(g > 1 ? 'you_result_win' : 'you_result_pole', { pri: 9, ttl: 20, vars });   // a win, measured against the grid too
    }
    if (this.finished.length === 3 && !this.podiumSaid) {
      this.podiumSaid = true;
      const top3 = (fo && fo.length >= 3 ? fo : this.finished).slice(0, 3);
      const [a, b, d] = top3;
      const k = top3.findIndex((x) => x.player);
      this._say(k >= 0 ? `podium_you${k + 1}` : 'podium', { pri: 8, ttl: 25, vars: { A: a, B: b, C: d } });
    }
  }

  _watchIncidents(dt) {
    const wet = (this.weather?.wet || 0) > 0.3;
    for (const c of this.cars) {
      const I = this.info.get(c);
      I.spinCool -= dt; I.contactCool -= dt;
      if (c.finished) continue;

      // bikes: rider thrown off
      if (c.kind === 'bike') {
        const down = (c.fallen || 0) > 0;
        if (down && !I.fallen) {
          I.trouble = this.raceT;
          if (this.raceT - (I.hitT ?? -99) > 1.5)
            this._say(c.player ? 'crash_bike_you' : 'crash_bike', { pri: c.player ? 8 : 7, vars: { A: c, where: placeName(this.map, c.s, this.T.L) }, follow: 'c_crash_bike', fp: 0.45 });
          I.spinCool = 8;
        }
        I.fallen = down;
      }
      // spins: pointing well away from the direction of the track, at speed
      const off = Math.abs(wrap(c.h - this.T.ang[c.idx ?? 0]));
      if (off > 1.4 && Math.abs(c.v) > 3 && I.spinCool <= 0 && c.kind !== 'bike') {
        I.spinCool = 12; I.trouble = this.raceT;
        if (this.raceT > 4 && this.raceT - (I.hitT ?? -99) > 2)
          this._say(c.player ? 'spin_you' : wet && this.rng() < 0.6 ? (this._px() ? 'spin_' + this._px() : 'spin_wet') : 'spin', { pri: c.player ? 7 : this._pos(c) <= 2 ? 7 : 5, vars: { A: c, where: placeName(this.map, c.s, this.T.L) }, follow: 'c_spin', fp: 0.3 });
      }
      // front wing
      if ((c.wingDamage || 0) >= 0.9 && !I.wingSaid) {
        I.wingSaid = true; I.trouble = this.raceT;
        this._say(c.player ? 'wing_you' : 'wing', { pri: 7, ttl: 5, vars: { A: c, where: placeName(this.map, c.s, this.T.L) }, follow: this.arcade ? 'c_wing_arcade' : 'c_wing', fp: 0.6 });
      }
      if ((c.wingDamage || 0) < 0.5) I.wingSaid = false;
      this._watchDamage(c, I);   // DAMAGE
      // contact and barrier hits
      const im = I.imp; I.imp = null;
      if (im && I.contactCool <= 0 && this.raceT > 7 && (im.kind === 'car' || im.kind === 'wall') && (im.strength || 0) > (im.kind === 'car' ? 0.4 : 0.5)) {
        I.contactCool = 10;
        if (im.kind === 'car') {
          let o = null, od = Infinity;
          for (let q = 0; q < this.cars.length; q++) { const x = this.cars[q]; if (x === c) continue; const d = (x.x - c.x) ** 2 + (x.z - c.z) ** 2; if (d < od) { od = d; o = x; } }
          if (o) this.info.get(o).contactCool = 10;
          const you = o?.player ? o : c.player ? c : null;
          const other = you === c ? o : c;
          this._say(you ? 'contact_you' : (im.band ?? ((im.vn ?? (im.strength || 0) * 30) >= 25 ? 4 : 0)) >= 4 ? 'contact_big' : 'contact', { pri: you ? 6 : 5, ttl: 2.5, vars: { A: c, B: you ? other : o, where: placeName(this.map, c.s, this.T.L) } });
        } else this._say((im.band ?? ((im.vn ?? (im.strength || 0) * 30) >= 25 ? 4 : 0)) >= 4 ? (c.player ? 'wall_big_you' : 'wall_big') : c.player ? 'wall_you' : 'wall', { pri: c.player ? 6 : 4, ttl: 2.5, vars: { A: c, where: placeName(this.map, c.s, this.T.L) } });
      }
    }
  }

  // DAMAGE: slowing, smoking and bent-wheel lines for any driver. Each is said once per car (re-armed after a
  // repair), a few seconds after the damage arrives (so the hit itself is called first), and the whole field
  // shares one cooldown so a pile-up does not turn into a list.
  _watchDamage(c, I) {
    const d = c.damage || 0, wd = c.wheelDamage, bent = (Array.isArray(wd) && Math.max(wd[0] || 0, wd[1] || 0, wd[2] || 0, wd[3] || 0) >= 0.5) || !!c.partsLost?.fork;
    if (d < 0.4) { I.dmgSlowSaid = false; I.dmgSmokeSaid = false; }
    if (!bent) I.dmgWheelSaid = false;
    if (this.raceT < 5 || this.raceT < (this.dmgCool || 0)) return;
    const recent = this.raceT - (I.trouble ?? -99) < 3;
    const say = (bank, pri) => {
      I.trouble = this.raceT; this.dmgCool = this.raceT + 7;
      const flag = bank === 'dmg_smoke' ? 'dmgSmokeSaid' : bank === 'dmg_slow' ? 'dmgSlowSaid' : 'dmgWheelSaid';
      // the damage is still there: if the call could not get in live, try again at the next chance
      this._say(c.player ? bank + '_you' : bank, { pri: c.player ? pri + 1 : pri, vars: { A: c }, follow: c.player ? null : 'c_dmg', fp: 0.3,
        retry: () => { I[flag] = false; if (flag === 'dmgSmokeSaid') I.dmgSlowSaid = false; this.dmgCool = 0; } });
    };
    if (d >= 0.85 && !I.dmgSmokeSaid) { if (!recent) { I.dmgSmokeSaid = I.dmgSlowSaid = true; say('dmg_smoke', 7); } return; }
    if (d >= 0.5 && !I.dmgSlowSaid) { if (!recent) { I.dmgSlowSaid = true; say('dmg_slow', 6); } return; }
    if (bent && !I.dmgWheelSaid && !recent) { I.dmgWheelSaid = true; say('dmg_wheel', 5); }
  }

  _watchArcade() {
    if (!this.arcBuf.length) return;
    if (this.raceT - this.arcBuf[0].t < 0.25) return;    // gather simultaneous hits (an EMP hits several)
    const buf = this.arcBuf; this.arcBuf = [];
    const groups = new Map();
    for (const e of buf) {
      const key = `${e.type}|${e.item}|${e.by?.name || ''}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(e);
    }
    for (const list of groups.values()) {
      const e = list[0], by = e.by, tg = e.target;
      if (!tg) continue;
      if (by && this.info.has(by)) this.info.get(by).hits += list.length;
      for (const x of list) if (this.info.has(x.target)) { const Ix = this.info.get(x.target); Ix.hitsTaken++; Ix.hitT = this.raceT; Ix.trouble = this.raceT; }
      const vars = { A: by, B: tg, item: ITEM_NAME[e.item] || 'item', n: numw(list.length), where: placeName(this.map, tg.s, this.T.L) };
      this._ev = e.t;
      const top = this._pos(tg) === 1 || (by && this._pos(by) === 1);
      if (e.type === 'blocked') {
        this._say(tg.player ? 'shield_you' : 'shield', { pri: tg.player ? 6 : 4, ttl: 2.5, vars });
        continue;
      }
      const Iby = by ? this.info.get(by) : null;
      const fvars = { A: by, B: tg, nhits: numw(this.info.get(tg)?.hitsTaken || 1), nth: ordw(Iby?.hits || 1) };
      const follow = (Iby?.hits || 0) >= 2 || (this.info.get(tg)?.hitsTaken || 0) >= 3 ? 'c_hit' : null;
      if (by?.player) this._say('hit_by_you', { pri: 7, ttl: 2.5, vars: { ...vars, item: vars.item }, follow, fp: 0.35, fvars });
      else if (tg.player) this._say(by ? 'hit_on_you' : 'hit_on_you_hazard', { pri: 7, ttl: 2.5, vars, follow: null });
      else if (!by) continue;
      else if (e.item === 'emp' && list.length > 1) this._say('hit_emp_multi', { pri: 6, ttl: 2.5, vars });
      else if (this.raceT < 7 && !top) continue;      // the opening scramble is busy enough
      else if (B[`hit_${e.item}`]) this._say(`hit_${e.item}`, { pri: top ? 7 : 4, ttl: 2.5, vars, follow, fp: 0.3, fvars });
    }
    this._ev = null;
  }

  // PITS: into the pits, and the stop's length + where the car rejoins (a moment after, once the order settles)
  _watchPits() {
    const buf = this.pitBuf; if (!buf || !buf.length) return;
    for (let k = 0; k < buf.length; k++) {
      const e = buf[k], c = e.car;
      if (!c || !this.info.has(c) || c.finished) { buf.splice(k--, 1); continue; }
      if (e.type === 'pit_in') {
        buf.splice(k--, 1);
        this.info.get(c).trouble = this.raceT;
        this._say(c.player ? 'pit_in_you' : 'pit_in', { pri: c.player ? 6 : this._pos(c) <= 3 ? 6 : 5, ttl: 8, vars: { A: c } });
      } else if (e.type === 'pit_service') {
        // PITCREW: the crew's work, as the lollipop goes up: you, a top-five car, or a big repair job
        buf.splice(k--, 1);
        const sv = e.sv, work = spokenWork(sv), stop = (e.secs || 0).toFixed(1);
        const big = !!(sv?.plan && (sv.plan.wing || sv.plan.body || sv.plan.parts));
        if (!work || !(c.player || this._pos(c) <= 5 || big)) continue;
        const W = work.charAt(0).toUpperCase() + work.slice(1);
        this._say(c.player ? 'pit_work_you' : 'pit_work', { pri: c.player ? 6 : this._pos(c) <= 3 || big ? 5 : 4, ttl: 8, vars: { A: c, work, Work: W, stop },
          follow: !c.player && (e.secs || 0) < 4 ? 'c_pit_work' : null, fp: 0.3 });
      } else if (this.raceT - e.t > 1) {
        buf.splice(k--, 1);
        const secs = String(Math.round(e.secs || 0)), pos = `P${this._pos(c)}`, stop = (e.stop || 0).toFixed(1);
        this._say(c.player ? 'pit_stop_you' : 'pit_stop', { pri: c.player ? 6 : this._pos(c) <= 3 ? 5 : 4, ttl: 5, vars: { A: c, secs, stop },
          follow: c.player ? 'c_pit_out_you' : 'c_pit_out', fp: 1, fvars: { A: c, pos } });
      }
    }
  }

  _watchBattles(dt) {
    if (this.raceT < 15) return;
    for (let k = 0; k + 1 < this.order.length; k++) {
      const a = this.order[k], b = this.order[k + 1];
      if (a.finished || b.finished) continue;
      const Ib = this.info.get(b);                 // the battle lives on the car behind
      if (Ib.btlAhead !== a) { Ib.btlAhead = a; Ib.btlT = 0; }
      const gap = this._gap(a, b);
      Ib.btlT = gap < 0.6 ? Ib.btlT + dt : Math.max(0, Ib.btlT - dt * 2);
      if (Ib.btlT < 6 || this.raceT - (Ib.btlSaid.get(a) ?? -99) < 40) continue;
      Ib.btlSaid.set(a, this.raceT);
      const retry = () => { if (Ib.btlAhead === a) Ib.btlSaid.delete(a); };   // still fighting: call it at the next gap
      const vars = { A: a, B: b, gap: gap1(gap), pos: `P${k + 1}`, where: placeName(this.map, b.s, this.T.L) };
      if (b.player) this._say('battle_you_behind', { pri: 5, vars: { ...vars, pos: `P${k + 1}` }, retry });
      else if (a.player) this._say('battle_you_ahead', { pri: 5, vars, retry });
      else if (k === 0) this._say('battle_lead', { pri: 6, vars, follow: 'c_battle', fp: 0.5, retry });
      else this._say('battle', { pri: k < 3 ? 5 : 3, vars, follow: 'c_battle', fp: 0.25, retry });
    }
  }

  _watchWeather() {
    const w = this.weather; if (!w) return;
    const s = this.wx, px = this._px();
    // a race that starts in the rain (or the storm) is not news: "Here's the rain!" 10 s in was wrong (QA #10)
    if (!s.seen) { s.seen = true; if (w.rain > 0.12) { s.rain = true; s.everWet = true; } }
    if (px) {                                       // dust / ash: storm in, storm out; no rain, spray or dry-line talk
      if (!s.clouds && !s.rain && w.overcast > 0.55 && w.rain < 0.05 && this.raceT > 8) { s.clouds = true; this._say('clouds_' + px, { pri: 3, ttl: 5 }); }
      if (!s.rain && w.rain > 0.12) { s.rain = true; s.everWet = true; this._say('storm_' + px, { pri: 8, retry: () => { s.rain = false; } }); }
      if (s.rain && w.rain < 0.05) { s.rain = false; this._say('clear_' + px, { pri: 7, retry: () => { s.rain = true; } }); }
      return;
    }
    if (!s.clouds && !s.rain && w.overcast > 0.55 && w.rain < 0.05 && this.raceT > 8) { s.clouds = true; this._say('clouds', { pri: 3, ttl: 5 }); }
    if (!s.rain && w.rain > 0.12) {
      s.rain = true; s.clearing = false; s.dryLine = false; s.everWet = true;
      this._say('rain', { pri: 9, follow: 'c_rain', fp: 0.8, retry: () => { s.rain = false; } });
    }
    // the weather lasts: a call that could not get in live is made again at the next chance, while it is still true
    if (s.rain && !s.deep && w.wet > 0.55 && w.rain > 0.2) { s.deep = true; this._say('wet_deep', { pri: 5, retry: () => { s.deep = false; } }); }
    if (s.rain && w.rain < 0.05) { s.rain = false; s.clearing = true; this._say('clearing', { pri: 7, retry: () => { if (!s.rain) { s.rain = true; s.clearing = false; } } }); }
    if (!s.dryLine && s.everWet && w.wet > 0.08 && w.lineDry > 0.5 && w.rain < 0.2) { s.dryLine = true; this._say('dry_line', { pri: 6, follow: 'c_dry_line', fp: 0.4, retry: () => { s.dryLine = false; } }); }
    if (s.everWet && !s.rain && w.wet < 0.06 && !s.dryAgain) { s.dryAgain = true; this._say('dry', { pri: 6, retry: () => { s.dryAgain = false; } }); }
  }

  _idle() {
    if (this.raceT < 20 || this.queue.length || this.talkT - this.lastSaidT < 14) return;
    const r = this.rng();
    const lead = this.order[0], second = this.order[1], P = this.player;
    if (lead?.finished) return;
    const sinceIdle = this.talkT - (this.lastIdle ?? -99);
    if (sinceIdle < 10) return;
    this.lastIdle = this.talkT;
    if (r < 0.4 && second && this.talkT - (this.lastGapT ?? -99) > 30) {
      this.lastGapT = this.talkT;
      this._say('idle_gap', { pri: 2, ttl: 3, vars: { A: lead, B: second, gap: gap1(this._gap(lead, second)), left: this._lapsLeft(this.leaderLap) } });
    } else if ((r < 0.7 || this.lastIdleWasRace) && P && !P.finished) {
      // every other quiet moment is about you: who you are chasing, who is chasing you
      this.lastIdleWasRace = false;
      const k = this._pos(P), ahead = this.order[k - 2], behind = this.order[k];
      const gA = ahead ? this._gap(ahead, P) : 99, gB = behind && !behind.finished ? this._gap(P, behind) : 99;
      const prevA = this.lastGapAhead; this.lastGapAhead = ahead ? { c: ahead, g: gA } : null;
      const vars = { pos: `P${k}`, posw: ordw(k), posB: `P${k - 1}` };
      if (gB < 1.2) this._say('idle_you_pressure', { pri: 3, ttl: 3, vars: { ...vars, B: behind, gap: gap1(gB) }, follow: 'c_player_passed', fp: 0.2 });
      else if (ahead && prevA && prevA.c === ahead && gA < prevA.g - 0.3 && gA < 4) this._say('idle_you_closing', { pri: 3, ttl: 3, vars: { ...vars, B: ahead, gap: gap1(gA) } });
      else if (ahead && P !== lead) this._say('idle_you', { pri: 2, ttl: 3, vars: { ...vars, B: ahead, gap: gap1(gA) } });
      else this._say('idle_you_alone', { pri: 2, ttl: 3, vars });
      return;
    } else if (r < 0.72 && this.fastestBy && !this.fastestBy.player) {
      this._say('idle_fastest', { pri: 2, ttl: 3, vars: { A: this.fastestBy, time: fmtLap(this.fastest) } });
    } else if (r < 0.85 && this.arcade) {
      let top = null, n = 0;
      for (const [c, I] of this.info) if (I.hits > n) { n = I.hits; top = c; }
      if (top && n >= 2 && !top.player) this._say('idle_hits', { pri: 2, ttl: 3, vars: { A: top, n: numw(n) } });
    } else this._say('idle_chat', { pri: 2, ttl: 3 });
    this.lastIdleWasRace = true;
  }

  // ---- speaking ----
  _render(tpl, vars) {
    return tpl.replace(/\{(\w+)\}/g, (m, k) => {
      const v = vars[k];
      if (v && typeof v === 'object' && 'livery' in v) return this._name(v);
      if (v && typeof v === 'object' && 's' in v) return this._name(v);
      return v === undefined || v === null ? m : String(v);
    });
  }

  // Queue a line from a bank. pri 0..10. ttl: seconds of talk time before it is stale.
  // REALTIME: race news ("live" banks) is timed from the moment it happened (evT, race time) and is said
  // within LIVE_TTL of it or not at all. Status lines (the intro, pit stops, lap and result summaries,
  // idle chat) keep their own longer window. retry(): called if a live call is dropped, so a state that
  // is still true (rain, a smoking car) can be called again at the next chance instead of late.
  _say(bank, { pri = 4, ttl = 3, vars = {}, follow = null, fp = 0.5, fvars = null, delay = 0, isFollow = false, evT = null, retry = null, valid = null, reserved = false } = {}) {
    if (!this.enabled) return;
    const list = B[bank]; if (!list) return;
    // after the winner is home the booth talks about the finish: the podium, the results, you, and the top three.
    // Midfield damage or "slides in the oil" after "Victory for ..." sounds like nobody noticed (QA #12)
    // (a line already waiting when the winner crosses is dropped too: see `mid` in the scheduler)
    const mid = !isFollow && !/^(photo|winner|podium|you_result|final_lap)/.test(bank) && !/^player_|_you(\d|_|$)/.test(bank)
      && ![vars.A, vars.B].some((x) => x && typeof x === 'object' && this._pos(x) >= 1 && this._pos(x) <= 3);
    if (this.finished.length && mid) return;
    const live = !isFollow && !STATUS.test(bank);
    if (live) ttl = LIVE_TTL;
    else if (!isFollow && bank !== 'ack') ttl = Math.min(ttl, /^(podium|you_result)/.test(bank) ? FINISH_TTL : STATUS_TTL);
    if (isFollow || bank === 'ack') pri = Math.min(pri, bank === 'ack' ? 5 : 7);   // replies and banter never count as big news
    const speaker = bank.startsWith('c_') ? 'colour' : 'lead';
    const c = this.circuit || {};
    const lapn = Math.max(1, Math.min(this.totalLaps, this.leaderLap || 1));
    const all = {
      circuit: c.name || 'the circuit', region: (c.region || 'here').split(',')[0], laps: `${numw(this.totalLaps)} lap${this.totalLaps === 1 ? '' : 's'}`,
      n: numw(this.cars?.length || 0), field: ({ bike: 'bikes', truck: 'trucks', stock: 'stock cars' })[this.cars?.[0]?.kind] || 'cars', pole: this.pole,
      t1: this.map?.corners[0]?.name || 'the first corner', lapn, lapsn: this.totalLaps, left: this._lapsLeft(lapn),
      ...vars,
    };
    if (vars.laps !== undefined) all.laps = vars.laps;
    if (all.A && typeof all.A === 'object' && all.A.livery) all.colA = all.colA || colourWord(all.A.livery.main);
    // fresh template first; a used template only for important lines; never the same text twice in a race
    let fresh = list.map((t, k) => k).filter((k) => !this.used.has(`${bank}:${k}`));
    // name the corner whenever we know it: "into Turn 4", "at the Turn 8 hairpin", "down the back straight"
    if (typeof vars.where === 'string' && /Turn \d|straight/.test(vars.where)) { const w = fresh.filter((k) => list[k].includes('{where}')); if (w.length) fresh = w; }
    let pick = null, text = null;
    // third-person lines never get the player dropped in ("you has..."): player banks handle that
    const youOK = /you|player/.test(bank);
    const hasYou = (tpl) => !youOK && [...tpl.matchAll(/\{(\w+)\}/g)].some(([, k]) => all[k] && typeof all[k] === 'object' && all[k].player);
    const tryIdx = (idxs) => {
      const pool = [...idxs];
      while (pool.length) {
        const j = pool.splice(Math.floor(this.rng() * pool.length), 1)[0];
        if (hasYou(list[j])) continue;
        const t = this._render(list[j], all);
        if (/\{\w+\}/.test(t) || this.usedText.has(t)) continue;
        if (/\byou's\b/.test(t)) continue;
        return [j, t];
      }
      return null;
    };
    let got = tryIdx(fresh);
    if (!got && pri >= 5) got = tryIdx(list.map((t, k) => k));
    if (!got) { this._drop(bank, 'no fresh line'); return; }
    [pick, text] = got;
    // the lines are written about cars: on a bike or truck grid say bike(s) / truck(s) ("EMP wipes out three cars"; QA #8)
    const vk = this.cars?.[0]?.kind;
    if (vk === 'bike' || vk === 'truck') text = text.replace(/\b([Cc])ar(s?)\b/g, (m, c, pl) => (c === 'C' ? vk[0].toUpperCase() : vk[0]) + vk.slice(1) + pl);
    text = (text.charAt(0).toUpperCase() + text.slice(1)).replace(/([.!?] )([a-z])/g, (m, p, ch) => p + ch.toUpperCase());   // "...seconds. Three laps"
    // high-priority news pushes out stale chatter still waiting
    if (pri >= 8) this.queue = this.queue.filter((q) => q.pri >= 5);
    // the booth follows YOU first: player lines win ties with the rest of the race
    if (/you|player/.test(bank) && pri < 10) pri += 1;
    const ev = evT ?? this._ev ?? this.raceT;
    const since = live ? Math.max(0, (this.raceT - ev) / this.pace) : 0;   // detection delay counts against the window
    const at = this.talkT - since + delay;
    // FACTS: a queued line must still be true when it is spoken. A pass call (made inside _pass) holds only while
    // the passer is still ahead of the car it passed; callers can pass their own check (the start calls do).
    if (!valid && this._passing && vars.A?.livery !== undefined && vars.B?.livery !== undefined && vars.A !== vars.B) {
      const A = vars.A, Bc = vars.B;
      valid = () => { const a = this._pos(A), b = this._pos(Bc); return a > 0 && b > 0 && a < b; };
    }
    this.queue.push({ bank, k: pick, text, speaker, pri, at, until: at + ttl, follow, fp, fvars: fvars ? { ...all, ...fvars } : all, isFollow, live, retry, valid, reserved, mid });
  }

  _drop(bank, why) { if (this.dropped.length < DROPPED_MAX) this.dropped.push({ bank, why, t: this.raceT }); }

  _flush(countdown) {
    if (!this.queue.length) return;
    const now = this.talkT;
    let stale = false;
    for (const q of this.queue) if (q.until < now) { this._drop(q.bank, 'stale'); stale = true; if (q.retry) { try { q.retry(); } catch {} } }
    if (stale) this.queue = this.queue.filter((q) => q.until >= now);
    if (this.finished.length && this.queue.some((q) => q.mid)) this.queue = this.queue.filter((q) => !q.mid);   // the winner is home
    // FACTS: drop lines the race has overtaken (the "leader" is no longer leading, the pass was undone)
    const gone = this.queue.filter((q) => q.valid && !(() => { try { return q.valid(); } catch { return false; } })());
    if (gone.length) { for (const q of gone) this._drop(q.bank, 'no longer true'); this.queue = this.queue.filter((q) => !gone.includes(q)); }
    if (!this.queue.length) return;
    // THROW: after "Marisol, your thoughts?" her answer comes next; big news (pri 8+: the winner, the podium, a lead
    // change) may cut in once, after that only the final lap, the flag and the winner (pri 9.5+), so she still
    // answers within a line or two and the race's key calls are never held back
    const held = this.queue.find((x) => x.reserved);
    const cutPri = held && held.cuts ? 9.5 : 8;
    if (held) {
      const urgent = this.queue.some((x) => x !== held && x.at <= now && x.pri >= cutPri);
      if (!urgent) {
        if (held.at > now || now < this.nextFree) return;
        this.queue = [held, ...this.queue.filter((x) => x !== held)];
      }
    }
    // during the countdown only the intro, and nothing once the lights start coming on
    // best ready line; the analyst's reply goes straight after the line it answers, ahead of equal news
    let q = null, qr = -1;
    for (let k = 0; k < this.queue.length; k++) {
      const x = this.queue[k];
      if (x.at > now) continue;
      if (held && x === held && !this.queue.some((y) => y !== held && y.at <= now && y.pri >= cutPri)) { q = x; break; }
      // live race news first, then a reply to what was just said, then summaries and chatter: a status line never holds up news
      const r = x.isFollow ? Math.min(x.pri + 0.5, 5.9) : x.live && x.pri >= 5 ? x.pri + 10 : x.pri;
      if (r > qr || (r === qr && x.at < q.at)) { q = x; qr = r; }
    }
    if (!q) return;
    if (countdown && !/^intro/.test(q.bank)) return;
    // RATE: at most 10 lines in any 20 s, the 10th kept for the key calls (final lap, flag, winner: pri 9.5+; the
    // podium and your result, which wait up to FINISH_TTL and must not be starved by a busy finish);
    // the rest wait in the queue (or go stale) instead of turning a busy spell into a torrent
    let inWin = 0;
    for (let k = this.log.length - 1; k >= 0 && now - this.log[k].talkT < 20; k--) inWin++;
    if (inWin >= 10 || (inWin >= 9 && q.pri < 9.5 && !/^(podium|you_result)/.test(q.bank))) return;
    // pauses: a breath after every line; chatter waits for a proper silence (longer after a busy spell)
    const busy = this.log.length >= 3 && now - this.log[this.log.length - 3].talkT < 14;   // three lines in quick succession
    const gapNeeded = q.pri >= 8 || q.isFollow ? 0 : q.pri >= 5 ? 0.3 : 3 + (busy ? 2.5 : 0);
    const last = this.log[this.log.length - 1];
    const talking = !!last && now < this.lastSaidT + (this.lastDur || 0);
    let cut = false;
    if (now < this.nextFree + gapNeeded) {
      // REALTIME: news does not wait. Once the last line has had CUT_MIN to land, news cuts in over chatter,
      // a reply, or anything less important; with the last line already finished, news goes at once
      const news = q.live && q.pri >= 5;   // summaries never cut anyone off
      const ok = news && (!talking || (now - this.lastSaidT >= CUT_MIN && (q.pri > this.lastPri || last.reply || this.lastPri < 5)));
      if (!ok) return;
      cut = talking;
    }
    this.queue.splice(this.queue.indexOf(q), 1);
    if (held && q !== held) held.cuts = (held.cuts || 0) + 1;   // THROW: news went ahead of the reply
    // a reply that did not get in straight away is out of context now
    this.queue = this.queue.filter((x) => !x.isFollow || x.reserved);
    this.used.add(`${q.bank}:${q.k}`); this.usedText.add(q.text);
    // the human part: a mood and an excitement level, and the reactions that go with them
    const prevLine = this.log[this.log.length - 1] || null;
    const { mood, heat } = moodOf(q.bank, q.pri, q.speaker, q.isFollow ? prevLine : null);
    this.recentReact = this.recentReact || [];
    const hum = this.humanize === false ? { text: q.text, used: [] } : humanize(q.text, { mood, heat, speaker: q.speaker, rng: this.rng, recent: this.recentReact, bank: q.bank });
    // Marisol Vey, the analyst, gives an opinion a beat later, sometimes, and only after the big moments
    const big = q.pri >= BIG_PRI;
    q.willFollow = !!q.follow && (q.follow === 'ack' || (big && q.follow.startsWith('c_'))) && this.rng() < Math.min(0.9, q.fp + (q.follow === 'ack' ? 0 : 0.15));
    // never throw again while Marisol still owes a reply to the last throw (news can cut in before she answers)
    if (q.willFollow && q.speaker === 'lead' && q.follow.startsWith('c_') && q.pri < 9 && this.rng() < 0.3 && !/\?$/.test(q.text) && !this.queue.some((x) => x.reserved)) {
      const thr = ['Marisol?', 'What did you make of that, Marisol?', 'Marisol, your thoughts?', 'Talk us through it, Marisol.', 'How about that, Marisol?', 'Did you see that, Marisol?', 'Marisol, help me out here.'];
      const pickT = thr.filter((x) => !(this.recentReact || []).includes(x) && !this.usedThrow?.has(x));
      const th = pickT[Math.floor(this.rng() * pickT.length)];
      if (th) { (this.usedThrow = this.usedThrow || new Set()).add(th); this.recentReact.push(th); q.throwTo = th; }
    }
    const baseWords = q.text.split(/\s+/).length;
    q.text = hum.text + (q.throwTo ? ` ${q.throwTo}` : '');
    for (const u of hum.used) { this.recentReact.push(u); if (this.recentReact.length > 8) this.recentReact.shift(); }
    // roughly how long it takes to say; shouted reactions come out fast, so they cost less time
    const words = baseWords + 0.45 * Math.max(0, q.text.split(/\s+/).length - baseWords);
    const dur = 0.9 + words * 0.32;
    // a status summary can be talked over by any race news; a live call only by bigger news
    this.lastSaidT = now; this.lastPri = q.live || q.isFollow ? q.pri : Math.min(q.pri, 4.9); this.lastDur = dur;
    this.nextFree = now + dur + 0.6;
    const line = {
      t: +this.raceT.toFixed(2), talkT: +now.toFixed(2), speaker: q.speaker, name: CREW[q.speaker].name,
      text: q.text, bank: q.bank, pri: q.pri, mid: !!q.mid, dur: +dur.toFixed(2), late: +(now - q.at).toFixed(2), mood, heat, reply: !!q.isFollow, pre: hum.used[0] && q.text.startsWith(hum.used[0]) ? hum.used[0] : null,
      lap: Math.max(1, Math.min(this.totalLaps, this.leaderLap || 1)), live: !!q.live, cut,
    };
    this.log.push(line);
    bus.emit('line', line);
    if (this.onLine) { try { this.onLine(line); } catch {} }
    if (q.willFollow) {
      // the other voice picks it up a beat after this one finishes the sentence
      const next = q.follow;
      const back = next.startsWith('c_') && this.rng() < 0.5 ? 'ack' : null;   // Callum answers her back
      const beat = 0.35 + this.rng() * 0.55;
      // a thrown question is always answered: the reply is reserved (kept through news and held until spoken)
      this._say(next, { pri: q.throwTo ? Math.min(8, Math.max(6, q.pri + 1)) : Math.max(5, q.pri), ttl: q.throwTo ? 25 : 2.5, vars: q.fvars, delay: dur + beat, isFollow: true, follow: back, fp: 1, reserved: !!q.throwTo });
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Browser UI: lower-third caption + optional speech. Self-contained (injects its own styles).
export const COMMENTARY_MODES = ['captions', 'voice', 'off'];
const MODE_KEY = 'apex-line-commentary';

export class CommentaryUI {
  // engine: the audio Engine (muted flag; duck for engine volume). select: the menu <select>.
  constructor({ engine = null, select = null, commentary = null } = {}) {
    this.engine = engine; this.select = select; this.commentary = commentary;
    this.captions = true; this.hideT = null; this.cur = null; this.watchT = null;
    this.synth = typeof speechSynthesis !== 'undefined' ? speechSynthesis : null;
    let saved = null;
    try { saved = localStorage.getItem(MODE_KEY); } catch {}
    this.mode = COMMENTARY_MODES.includes(saved) ? saved : 'captions';
    if (typeof document === 'undefined') return;
    if (!document.getElementById('cmt-style')) {
      const st = document.createElement('style');
      st.id = 'cmt-style';
      st.textContent = `
#cmt { position: fixed; left: 50%; bottom: 92px; transform: translateX(-50%); width: min(640px, 88vw); pointer-events: none;
  display: flex; align-items: stretch; opacity: 0; transition: opacity .35s ease, transform .35s ease; z-index: 6;
  font-family: "Avenir Next Condensed", "Roboto Condensed", "Arial Narrow", system-ui, sans-serif; }
#cmt.on { opacity: 1; transform: translateX(-50%) translateY(-4px); }
#cmt .who { background: #ff6a13; color: #111; font-weight: 800; font-size: 13px; letter-spacing: .05em; text-transform: uppercase;
  padding: 6px 10px; border-radius: 8px 0 0 8px; display: flex; flex-direction: column; justify-content: center; white-space: nowrap; }
#cmt .who small { font-weight: 600; font-size: 10px; opacity: .75; letter-spacing: .08em; }
#cmt.colour .who { background: #2fd3c0; }
#cmt .txt { background: rgba(10,12,16,.82); color: #f6f7f9; font-size: 18px; line-height: 1.3; padding: 8px 14px; border-radius: 0 8px 8px 0;
  flex: 1; backdrop-filter: blur(4px); text-shadow: 0 1px 2px rgba(0,0,0,.5); }
#cmt.big .txt { font-weight: 700; }
#cmt .prev { position: absolute; left: 0; right: 0; bottom: calc(100% + 6px); font-size: 14px; line-height: 1.3; color: #d9dde3;
  background: rgba(10,12,16,.6); padding: 5px 12px; border-radius: 8px; opacity: 0; transition: opacity .3s; }
#cmt .prev.show { opacity: .85; }
#cmt .prev b { color: #ff6a13; font-weight: 800; }
#cmt .prev.colour b { color: #2fd3c0; }
#cmt.h2 .txt { font-weight: 700; }
#cmt.h3 .txt { font-weight: 800; font-size: 21px; letter-spacing: .01em; }
#cmt.h3.on { animation: cmtJolt .45s ease-out; }
#cmt.m-hype.h3 .txt, #cmt.m-joy.h3 .txt { box-shadow: 0 0 0 2px #ff6a13 inset, 0 0 22px rgba(255,106,19,.55); }
#cmt.m-joy .txt { border-left: 3px solid #5fd38a; }
#cmt.m-heartbreak .txt { background: rgba(14,20,34,.88); color: #dfe6f3; font-style: italic; }
#cmt.m-shock.h2 .txt, #cmt.m-shock.h3 .txt { box-shadow: 0 0 0 2px #ff3b3b inset; }
#cmt.m-tension .txt { border-left: 3px solid #ffb21f; }
#cmt.m-tension.h3 .txt { animation: cmtPulse .9s ease-in-out infinite; }
@keyframes cmtJolt { 0% { transform: translateX(-50%) scale(1.08); } 30% { transform: translateX(calc(-50% - 5px)) scale(1.03); }
  55% { transform: translateX(calc(-50% + 4px)); } 100% { transform: translateX(-50%) translateY(-4px); } }
@keyframes cmtPulse { 50% { box-shadow: 0 0 18px rgba(255,178,31,.6); } }
@media (prefers-reduced-motion: reduce) { #cmt.h3.on, #cmt.m-tension.h3 .txt { animation: none; } }
@media (max-width: 600px) { #cmt { bottom: 120px; } #cmt .txt { font-size: 15px; } #cmt.h3 .txt { font-size: 17px; } }
/* results: the caption moves to the top left so it never covers the table or the podium names (any screen size) */
body:has(#results:not(.hidden)) #cmt { top: 8px; bottom: auto; width: min(520px, 60vw); left: 4vw; transform: none; } body:has(#results:not(.hidden)) #cmt .prev { display: none; }
/* touch: the lower third would sit over the stick, the pedals and BOX; dock it top centre, narrower, one line of
   history hidden. While the first-race "How to drive" card is up the caption waits (it would cover the card). */
body.touch #cmt { top: calc(56px + env(safe-area-inset-top)); bottom: auto; width: min(460px, 50vw); }
body.touch #cmt.on { transform: translateX(-50%); }
body.touch #cmt .prev { display: none; }
body.touch #cmt .txt { font-size: 14px; padding: 5px 10px; } body.touch #cmt.h3 .txt { font-size: 15px; }
body.touch #cmt .who { font-size: 11px; padding: 4px 8px; }
body:has(#coach:not(.hidden)) #cmt { visibility: hidden; }`;
      document.head.appendChild(st);
    }
    this.el = document.getElementById('cmt');
    if (!this.el) {
      this.el = document.createElement('div');
      this.el.id = 'cmt';
      this.el.setAttribute('aria-live', 'polite');
      this.el.innerHTML = '<div class="prev"><b></b> <span></span></div><div class="who"><span></span><small></small></div><div class="txt"></div>';
      document.body.appendChild(this.el);
    }
    if (this.select) {
      this.select.value = this.mode;
      this.select.addEventListener('change', () => this.setMode(this.select.value));
    }
    if (this.synth) {
      this._pickVoices();
      this.synth.addEventListener?.('voiceschanged', () => this._pickVoices());
    }
    if (this.commentary) this.commentary.enabled = this.mode !== 'off';
    // never keep talking in a hidden tab or after the page goes away
    document.addEventListener?.('visibilitychange', () => { if (document.hidden) this.silence(); });
    if (typeof addEventListener === 'function') addEventListener('pagehide', () => this.silence());
  }

  get speaking() { return this.cur ? 1 : 0; }

  setMode(m) {
    if (!COMMENTARY_MODES.includes(m)) return;
    this.mode = m;
    try { localStorage.setItem(MODE_KEY, m); } catch {}
    if (this.select && this.select.value !== m) this.select.value = m;
    if (this.commentary) this.commentary.enabled = m !== 'off';
    if (m !== 'voice') this.silence();
    if (m === 'off') this.clear();
  }

  // V: captions on/off (the booth keeps talking in the log, and in the voice if that is on)
  // In Off mode there is nothing to caption: report "off" and leave the setting alone.
  toggleCaptions() {
    if (this.mode === 'off') return false;
    this.captions = !this.captions; if (!this.captions) this.clear(); return this.captions;
  }

  _pickVoices() {
    const all = (this.synth?.getVoices() || []).filter((v) => /^en/i.test(v.lang));
    if (!all.length) { this.voices = null; return; }
    // prefer the natural-sounding voices (Chrome's online Google voices, macOS Premium/Enhanced/Siri voices),
    // a man for the play-by-play and a woman for the analyst, so the two never sound like one robot
    const natural = (v) => /google|premium|enhanced|natural|neural|siri/i.test(v.name) ? 2 : /daniel|serena|kate|karen|moira|tessa|arthur|martha|samantha|alex/i.test(v.name) ? 1 : 0;
    const male = /male(?!\w)|daniel|arthur|alex|fred|oliver|tom|aaron|rishi|lee|james|george|guy/i, female = /female|serena|kate|karen|moira|tessa|martha|samantha|victoria|fiona|susan|allison|ava|zoe|libby|sonia|hazel/i;
    const rank = (v, want) => natural(v) * 4 + (want.test(v.name) ? 3 : 0) + (/en-GB/i.test(v.lang) ? 1 : 0) + (v.localService === false ? 1 : 0);
    const best = (want, not) => all.filter((v) => v !== not).sort((a, b) => rank(b, want) - rank(a, want))[0] || null;
    const lead = best(male) || all[0];
    const other = best(female, lead);
    this.voices = { lead, colour: other || lead, same: !other };
  }

  // the only gate to speech: voice mode AND sound on (M). Silent by default.
  voiceOn() {
    return this.mode === 'voice' && !!this.synth && typeof SpeechSynthesisUtterance === 'function' && !!this.engine && !this.engine.muted;
  }

  show(line) {
    if (this.mode === 'off') return;
    if (this.el && this.captions) {
      const who = this.el.querySelector('.who span'), role = this.el.querySelector('.who small'), txt = this.el.querySelector('.txt');
      // the line before stays on screen, smaller, above the new one, so you can follow the conversation
      const prev = this.el.querySelector('.prev'), pn = this.el.querySelector('.prev b'), pt = this.el.querySelector('.prev span');
      const now = Date.now();
      if (prev && this.last && now - this.last.at < 9000 && this.last.speaker !== line.speaker) {
        pn.textContent = this.last.name.split(' ')[0] + ':'; pt.textContent = this.last.text; prev.className = `prev show ${this.last.speaker}`;
      } else if (prev) prev.className = 'prev';
      this.last = { at: now, speaker: line.speaker, name: line.name, text: line.text };
      who.textContent = line.name; role.textContent = CREW[line.speaker].role; txt.textContent = line.text;
      this.el.className = `on ${line.speaker}${line.pri >= 8 ? ' big' : ''} m-${line.mood || 'calm'} h${line.heat ?? 1}`;
      if ((line.heat ?? 0) >= 3) { void this.el.offsetWidth; }
      clearTimeout(this.hideT);
      this.hideT = setTimeout(() => this.el.classList.remove('on'), Math.max(3000, line.dur * 1000 + 1200));
    }
    if (this.voiceOn()) this._speak(line);
  }

  _speak(line) {
    const s = this.synth;
    // keep the queue short: big news cuts off chatter; chatter is skipped if the booth is busy
    // REALTIME: a line the booth used to cut in (line.cut) stops the voice mid-sentence, like a commentator breaking off
    if ((s.speaking || s.pending) && !line.reply && (line.cut || (line.pri >= 6 && (this.curPri ?? 0) < line.pri))) s.cancel();
    else if ((s.speaking || s.pending) && line.pri < 6 && !line.reply) return;   // a reply is part of the conversation: it waits its turn
    if (!this.voices) this._pickVoices();
    // the shouted reaction ("OH MY WORD!") goes out hotter than the sentence after it
    if (line.pre && line.text.length > line.pre.length + 2) {
      const u0 = new SpeechSynthesisUtterance(line.pre);
      const v0 = this.voices?.[line.speaker]; if (v0) u0.voice = v0; u0.lang = v0?.lang || 'en-GB';
      const p0 = prosody({ mood: line.mood, heat: Math.min(3, (line.heat ?? 1) + 1), speaker: line.speaker });
      u0.rate = Math.min(1.5, p0.rate + 0.05); u0.pitch = Math.min(1.6, p0.pitch + (this.voices?.same ? (line.speaker === 'lead' ? 0.1 : -0.2) : 0)); u0.volume = 1;
      try { s.speak(u0); } catch {}
    }
    const u = new SpeechSynthesisUtterance(line.pre && line.text.length > line.pre.length + 2 ? line.text.slice(line.pre.length).trim() : line.text);
    const v = this.voices?.[line.speaker];
    if (v) u.voice = v;
    u.lang = v?.lang || 'en-GB';
    const lead = line.speaker === 'lead';
    const pr = prosody({ mood: line.mood, heat: line.heat ?? (line.pri >= 8 ? 2 : 1), speaker: line.speaker });
    const same = this.voices?.same || !v;   // one voice for both: keep them apart by pitch
    u.rate = pr.rate;
    u.pitch = same ? +(pr.pitch + (lead ? 0.1 : -0.2)).toFixed(2) : pr.pitch;
    u.volume = pr.volume;
    // this.cur is the utterance we duck for. Only its own end can un-duck, so a late onend from a
    // cancelled utterance never un-ducks a newer one; a watchdog un-ducks if the end never comes.
    const arm = () => {
      clearTimeout(this.watchT);
      this.watchT = setTimeout(() => { if (this.cur === u) { this.cur = null; this._duck(); } }, (line.dur + 3) * 1000);
    };
    u.onstart = () => { this.cur = u; this.curPri = line.pri; this._duck(); arm(); };
    u.onend = u.onerror = () => { if (this.cur === u) { this.cur = null; clearTimeout(this.watchT); this._duck(); } };
    this.cur = u; this.curPri = line.pri; this._duck(); arm();
    try { s.speak(u); } catch { this.cur = null; this._duck(); }
  }

  _duck() { if (this.engine) this.engine.duck = this.cur ? 0.3 : 1; }

  // All of these are safe to call any number of times, with or without speechSynthesis.
  silence() {
    this.cur = null; clearTimeout(this.watchT); this.watchT = null;
    try { this.synth?.cancel(); } catch {}
    this._duck();
  }
  clear() { if (this.el) this.el.classList.remove('on'); clearTimeout(this.hideT); this.hideT = null; }
  stop() { this.silence(); this.clear(); this.commentary?.clearQueue(); }   // menu, replay, podium
  pause(on) { if (on) this.stop(); }
  onMute(muted) { if (muted) this.silence(); }
}
