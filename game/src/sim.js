// Farlight simulation: game state, flight physics, survey, surface rover,
// station economy, encounters, scoring and win/lose. Pure logic where
// possible (no canvas, no DOM) so Node tests can drive it.
import { GAME, TUNE, SLINGSHOT, SITE_KINDS, EVENTS, LOG_FLAVOR, OUTPOST_LOGS } from './config.js';
import {
  generateGalaxy, warpCost, updateOrbits, richnessMultiplier,
  countCharted, countDiscoveries, sitesRemaining,
} from './world.js';
import { clamp, dist, wrapAngle } from './random.js';

export const MODES = ['title', 'chart', 'flight', 'surface', 'station', 'event', 'pause', 'over', 'win'];

export function createGame(seed = 1) {
  const galaxy = generateGalaxy(seed);
  const spawn = safeSpawn(galaxy.systems[0]);
  return {
    seed,
    galaxy,
    mode: 'title',
    modeBeforePause: 'chart',
    sol: 1,
    fuel: TUNE.fuelStart,
    hull: TUNE.hullStart,
    credits: TUNE.creditsStart,
    alloys: 0,
    helium3: 0,
    crystals: 0,
    data: 0,
    fragments: 0,
    clues: [], // beacon-clue trail: system names decoded from ruins
    beaconLocated: false, // orbit scan found the Ancient Beacon
    score: 0,
    log: [],
    currentSystem: galaxy.systems[0],
    ship: { x: spawn.x, y: spawn.y, vx: 0, vy: 0, angle: -Math.PI / 2, thrusting: false },
    camera: { x: spawn.x, y: spawn.y },
    asteroids: [],
    particles: [],
    message: '',
    messageT: 0,
    time: 0,
    warpAnim: 0, // >0 while warping (seconds left)
    warpTarget: null,
    pendingEvent: null,
    event: null,
    surface: null,
    stationOpen: false,
    upgrades: { engine: 0, scanner: 0, cargo: 0, shield: 0 },
    stats: { warps: 0, surveys: 0, landings: 0, events: 0 },
    endReason: null, // 'lost' | 'recalled' | 'beacon'
    stranded: false, // fuel below the cheapest warp, with no way to make more (render draws the banner)
    slingshotCooldown: 0, // seconds until the next gravity assist can fire
    slingshotBoostT: 0, // seconds the raised speed cap lasts after an assist
    slingshotFlashT: 0, // seconds the golden trail lingers after an assist
    slingshotTrail: [], // recent ship positions, drawn gold while flashT > 0
    landingTarget: null, // planet name the F key will land on (render shows it)
    winSubtitle: '', // finale line from OUTPOST_LOGS, set on a beacon win
    flags: { logsSeen: [], heart50: false, heart55: false },
    muted: false,
    showHelp: false,
    thrustSound: 0,
  };
}

export function addLog(game, text) {
  game.log.unshift({ sol: game.sol, text });
  if (game.log.length > 40) game.log.length = 40;
}

export function pushNotice(game, text) {
  game.message = text;
  game.messageT = 3;
}

export function cargoMax(game) {
  return TUNE.cargoStart + game.upgrades.cargo * 8;
}

// Physical cargo in the bay: alloys, helium-3 and crystals. Data is
// information, not cargo, and credits are scrip — neither takes a slot.
export function cargoUsed(game) {
  return game.alloys + game.helium3 + game.crystals;
}

// Stow a mined resource, clamped to the bay's free space. Returns how much
// actually fit (0 when the bay is full); the caller reports the shortfall.
export function stowCargo(game, kind, amount) {
  const room = Math.max(0, cargoMax(game) - cargoUsed(game));
  const gained = Math.min(amount, room);
  if (gained > 0) game[kind] += gained;
  return gained;
}

export function scanRange(game) {
  return TUNE.scanRangeBase + (game.upgrades.scanner > 0 ? TUNE.scanRangeBonus : 0);
}

export function maxSpeed(game) {
  return TUNE.maxSpeed + game.upgrades.engine * TUNE.upgradeEngineSpeed;
}

export function shieldBlock(game) {
  return game.upgrades.shield * TUNE.upgradeShieldBlock;
}

export function computeScore(game) {
  const g = game.galaxy;
  return countCharted(g) * TUNE.scorePerSystem
    + countDiscoveries(g) * TUNE.scorePerDiscovery
    + game.data * TUNE.scorePerData
    + game.alloys * TUNE.scorePerAlloy
    + game.crystals * TUNE.scorePerCrystal
    + game.credits
    + game.fragments * TUNE.scorePerFragment;
}

// --- damage / resources -------------------------------------------------
export function damageHull(game, amount, cause) {
  const blocked = Math.min(shieldBlock(game), amount);
  const net = Math.max(0, amount - blocked);
  game.hull = Math.max(0, game.hull - net);
  if (net > 0) pushNotice(game, `${cause}: hull -${net}`);
  if (game.hull <= 0) endGame(game, 'lost');
  return net;
}

export function canWarp(game, target) {
  const route = chartRoute(game, target);
  if (!route.ok) return { ok: false, why: route.why };
  return { ok: true, cost: route.cost };
}

// Chart a route before flying it: the full price of the decision, not just
// the warp itself. fuelAfter is what the tanks hold on arrival; returnCost
// is the warp home from the target, so the player can see whether the leg
// strands them; canReturn is false when the return leg is unaffordable.
export function chartRoute(game, target) {
  const home = game.galaxy.systems[0];
  if (!target || target === game.currentSystem) {
    return { ok: false, why: 'Already there.', cost: 0, fuelAfter: game.fuel, returnCost: 0, canReturn: true, warning: null };
  }
  if (target.hidden && game.fragments < GAME.beaconFragmentsNeeded) {
    return { ok: false, why: 'The Ember Heart is hidden. Recover 3 beacon fragments.', cost: 0, fuelAfter: game.fuel, returnCost: 0, canReturn: true, warning: null };
  }
  const cost = warpCost(game.currentSystem, target);
  const fuelAfter = game.fuel - cost;
  // The Ember Heart is a one-way leg by design: the expedition ends there,
  // so no return leg is priced for it.
  const returnCost = target.hidden ? 0 : target === home ? 0 : warpCost(target, home);
  const canReturn = fuelAfter >= returnCost;
  const warning = !canReturn
    ? `No fuel for the trip home from ${target.name} (need ${returnCost}, will have ${Math.floor(Math.max(0, fuelAfter))}). Refine (R) or find helium-3 out there.`
    : null;
  if (game.fuel < cost) {
    return { ok: false, why: `Need ${cost} fuel to warp (have ${Math.floor(game.fuel)}).`, cost, fuelAfter, returnCost, canReturn, warning };
  }
  return { ok: true, cost, fuelAfter, returnCost, canReturn, warning };
}

// Cheapest warp out of the current system, priced by the same warpCost
// chartRoute uses: a warp can never cost less than this, so fuel below it
// is unspendable. The hidden system is skipped until its fragments are
// recovered — it is not a warp the player can actually buy.
export function minWarpCost(game) {
  let min = Infinity;
  for (const s of game.galaxy.systems) {
    if (s === game.currentSystem) continue;
    if (s.hidden && game.fragments < GAME.beaconFragmentsNeeded) continue;
    min = Math.min(min, warpCost(game.currentSystem, s));
  }
  return min === Infinity ? TUNE.warpMinFuel : min;
}

// Stranded means: no warp is affordable, and no way to make fuel — not
// enough helium-3 to refine, not enough credits to synthesize, and nothing
// to buy fuel with at the station. Fuel 1–7 is stranded too: the cheapest
// warp costs 8, so it can never be spent. Surveying can still dig the
// expedition out, so this is a warning, not a game over.
export function isStranded(game) {
  if (game.fuel >= minWarpCost(game)) return false;
  if (game.helium3 >= 5) return false;
  if (game.credits >= TUNE.emergencyFuelCost) return false;
  if (game.currentSystem.hasStation && (game.credits >= 12 || game.data >= 10)) return false;
  return true;
}

// Recompute game.stranded (render reads the flag for the red banner) and
// explain the way out once, when the expedition first becomes stranded.
export function refreshStranded(game) {
  const was = game.stranded;
  game.stranded = isStranded(game);
  if (game.stranded && !was) {
    pushNotice(game, 'STRANDED — no fuel to warp. Survey nearby sites for helium-3 or credits.');
  }
  return game.stranded;
}

export function startWarp(game, target) {
  // A warp already running cannot be started again: without this guard a
  // double-click paid twice and threw the first warp away.
  if (game.warpAnim > 0) { pushNotice(game, 'Warp already in progress.'); return false; }
  const route = chartRoute(game, target);
  if (!route.ok) { pushNotice(game, route.why); return false; }
  game.fuel -= route.cost;
  game.warpTarget = target;
  game.warpAnim = 1.6;
  game.stats.warps++;
  if (route.warning) pushNotice(game, route.warning);
  return true;
}

// A spawn point in a system: away from the star and clear of every planet.
export function safeSpawn(system) {
  for (let attempt = 0; attempt < 24; attempt++) {
    const a = Math.random() * Math.PI * 2;
    const r = 240 + Math.random() * 120;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (system.planets.every((p) => dist(x, y, p.x, p.y) > p.radius + 130)) return { x, y };
  }
  return { x: 280, y: 0 };
}

// Finish a warp once the animation ends. Returns the event that fired, if any.
export function finishWarp(game) {
  const target = game.warpTarget;
  game.warpTarget = null;
  game.currentSystem = target;
  game.sol = Math.min(GAME.expeditionDays + 1, game.sol + TUNE.warpDays);
  checkHeartCountdown(game);
  if (!target.charted) {
    target.charted = true;
    addLog(game, LOG_FLAVOR.charted(target.name));
    revealOutpostLog(game, target);
  }
  target.visited = true;
  addLog(game, LOG_FLAVOR.warp(target.name, Math.floor(game.fuel)));
  const spawn = safeSpawn(target);
  game.ship.x = spawn.x;
  game.ship.y = spawn.y;
  game.ship.vx = 0; game.ship.vy = 0;
  game.ship.angle = Math.PI;
  game.camera.x = game.ship.x; game.camera.y = game.ship.y;
  spawnAsteroids(game);
  // A warp that finishes while paused stays paused: the arrival waits for
  // the player instead of the warp cancelling the pause (and no encounter
  // fires until the game is resumed and the next warp lands).
  if (game.mode === 'pause') {
    game.modeBeforePause = 'flight';
    checkExpeditionEnd(game);
    return null;
  }
  // Random encounter (not on the first arrival, not in the hidden system).
  if (game.stats.warps > 1 && !target.hidden && Math.random() < 0.3) {
    const def = EVENTS[Math.floor(Math.random() * EVENTS.length)];
    game.event = { def: annotateEventChoices(game, def), stage: 'offer' };
    game.stats.events++;
    game.mode = 'event';
    return def;
  }
  game.mode = 'flight';
  checkExpeditionEnd(game);
  return null;
}

export function spawnAsteroids(game) {
  const asteroids = [];
  for (let i = 0; i < TUNE.asteroidCount; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 420 + Math.random() * 320;
    asteroids.push({
      x: Math.cos(a) * r, y: Math.sin(a) * r,
      vx: (Math.random() - 0.5) * 14, vy: (Math.random() - 0.5) * 14,
      r: 6 + Math.random() * 14, rot: Math.random() * Math.PI * 2, vr: (Math.random() - 0.5) * 0.6,
    });
  }
  game.asteroids = asteroids;
}

// --- flight update ------------------------------------------------------
// Gravity assist (slingshot): a ship sweeping past a planet inside its
// gravity ring, moving roughly along the tangent, borrows the planet's
// pull — free speed along the tangent plus a fuel refund. The angle gate
// keeps head-on dives from triggering, the edge gate keeps the ship out
// of the collision band, the cooldown stops chain-firing, and the boost
// is hard-capped, so an assist can never throw the ship out of control.
export function slingshotAssist(game, planet) {
  if (!planet) return { ok: false, why: 'no planet' };
  if (game.slingshotCooldown > 0) return { ok: false, why: 'cooling down' };
  const ship = game.ship;
  const dx = planet.x - ship.x;
  const dy = planet.y - ship.y;
  const d = Math.hypot(dx, dy);
  if (d < 1) return { ok: false, why: 'too close' };
  const edge = d - planet.radius;
  if (edge < SLINGSHOT.minEdge || edge > SLINGSHOT.ringRadius) {
    return { ok: false, why: 'out of ring' };
  }
  const sp = Math.hypot(ship.vx, ship.vy);
  if (sp < SLINGSHOT.minSpeed) return { ok: false, why: 'too slow' };
  // Tangent to the radial line, on the side the ship is already moving
  // toward — the assist bends the flight, it never reverses it.
  let tx = -dy / d;
  let ty = dx / d;
  if (ship.vx * tx + ship.vy * ty < 0) { tx = -tx; ty = -ty; }
  const cos = (ship.vx * tx + ship.vy * ty) / sp;
  if (cos < Math.cos((SLINGSHOT.maxTangentAngle * Math.PI) / 180)) {
    return { ok: false, why: 'angle too steep' };
  }
  const newSp = Math.min(sp + SLINGSHOT.boost, SLINGSHOT.maxSpeed);
  ship.vx = tx * newSp;
  ship.vy = ty * newSp;
  const saved = Math.min(SLINGSHOT.fuelSave, TUNE.fuelMax - game.fuel);
  game.fuel += saved;
  game.slingshotCooldown = SLINGSHOT.cooldown;
  game.slingshotBoostT = SLINGSHOT.boostTime;
  game.slingshotFlashT = SLINGSHOT.flashTime;
  // Seed the golden trail with the approach leg so it reads at once.
  game.slingshotTrail = [];
  for (let i = 8; i >= 1; i--) {
    game.slingshotTrail.push({ x: ship.x - tx * newSp * 0.06 * i, y: ship.y - ty * newSp * 0.06 * i });
  }
  spawnParticleBurst(game, ship.x, ship.y, 18, '#ffd97a');
  pushNotice(game, `SLINGSHOT! +${saved} fuel saved`);
  addLog(game, `Slingshot around ${planet.name}: +${saved} fuel.`);
  return { ok: true, saved };
}

export function updateFlight(game, dt, input) {
  const ship = game.ship;
  updateOrbits(game.galaxy, dt);
  // Slingshot timers tick down in flight; the trail records the ship's
  // path while the flash lasts so render can draw the golden remnant.
  if (game.slingshotCooldown > 0) game.slingshotCooldown -= dt;
  if (game.slingshotBoostT > 0) game.slingshotBoostT -= dt;
  if (game.slingshotFlashT > 0) game.slingshotFlashT -= dt;
  const speed = maxSpeed(game);
  let ax = 0;
  let ay = 0;
  // Thrust along facing: W/Up accelerates forward, S/Down brakes.
  const thrusting = input.up || input.left || input.right || input.down;
  ship.thrusting = !!input.up;
  if (input.left) ship.angle -= 2.6 * dt;
  if (input.right) ship.angle += 2.6 * dt;
  if (input.up) {
    ax = Math.cos(ship.angle) * TUNE.thrust;
    ay = Math.sin(ship.angle) * TUNE.thrust;
  }
  if (input.down) { // retro-burn: damp velocity hard
    ship.vx *= Math.pow(0.12, dt);
    ship.vy *= Math.pow(0.12, dt);
  }
  // Gravity from nearby planets.
  for (const p of game.currentSystem.planets) {
    const d = dist(ship.x, ship.y, p.x, p.y);
    const pull = Math.min(TUNE.gravityCap, (TUNE.gravity * p.radius) / (d * d + 400));
    if (d > p.radius + 30) {
      ax += ((p.x - ship.x) / d) * pull;
      ay += ((p.y - ship.y) / d) * pull;
    }
  }
  ship.vx += ax * dt;
  ship.vy += ay * dt;
  // Drag + speed cap. The cap sits higher while a slingshot boost lasts,
  // so the assist is not instantly damped back to cruising speed — but it
  // still decays toward the normal cap as the boost timer runs out.
  const damp = Math.pow(TUNE.damping, dt);
  ship.vx *= damp;
  ship.vy *= damp;
  const cap = speed + (game.slingshotBoostT > 0 ? SLINGSHOT.boostCapExtra : 0);
  const sp = Math.hypot(ship.vx, ship.vy);
  if (sp > cap) { ship.vx *= cap / sp; ship.vy *= cap / sp; }
  ship.x += ship.vx * dt;
  ship.y += ship.vy * dt;
  // Keep inside the system.
  const rr = Math.hypot(ship.x, ship.y);
  if (rr > 950) {
    const s = 950 / rr;
    ship.x *= s; ship.y *= s;
    ship.vx *= -0.3; ship.vy *= -0.3;
  }
  // Gravity assist: one clean flyby per cooldown, nearest planet first.
  // A successful assist sets the cooldown, so this cannot chain-fire.
  if (game.slingshotCooldown <= 0) {
    for (const p of game.currentSystem.planets) {
      if (slingshotAssist(game, p).ok) break;
    }
  }
  // Golden trail: record the path while the flash lasts.
  if (game.slingshotFlashT > 0) {
    game.slingshotTrail.push({ x: ship.x, y: ship.y });
    if (game.slingshotTrail.length > 40) game.slingshotTrail.shift();
  }
  // Camera follows.
  game.camera.x += (ship.x - game.camera.x) * Math.min(1, dt * 4);
  game.camera.y += (ship.y - game.camera.y) * Math.min(1, dt * 4);
  // Asteroids drift + collide.
  for (const a of game.asteroids) {
    a.x += a.vx * dt; a.y += a.vy * dt; a.rot += a.vr * dt;
    if (Math.hypot(a.x, a.y) > 900) { a.x *= -0.95; a.y *= -0.95; }
    const d = dist(ship.x, ship.y, a.x, a.y);
    if (d < a.r + TUNE.shipRadius) {
      damageHull(game, TUNE.asteroidHitDamage, 'Asteroid strike');
      // Bounce the ship away and remove the rock.
      const ang = Math.atan2(ship.y - a.y, ship.x - a.x);
      ship.vx = Math.cos(ang) * 220; ship.vy = Math.sin(ang) * 220;
      a.x = 9999; a.y = 9999;
      spawnParticleBurst(game, ship.x, ship.y, 14, '#ffb066');
    }
  }
  // Planet collision.
  for (const p of game.currentSystem.planets) {
    const d = dist(ship.x, ship.y, p.x, p.y);
    if (d < p.radius + TUNE.shipRadius - 2) {
      damageHull(game, TUNE.planetHitDamage, 'Collision with ' + p.name);
      const ang = Math.atan2(ship.y - p.y, ship.x - p.x);
      ship.x = p.x + Math.cos(ang) * (p.radius + TUNE.shipRadius + 4);
      ship.y = p.y + Math.sin(ang) * (p.radius + TUNE.shipRadius + 4);
      ship.vx = Math.cos(ang) * 160; ship.vy = Math.sin(ang) * 160;
      spawnParticleBurst(game, ship.x, ship.y, 12, '#ff8a7a');
    }
  }
  // Star collision (fatal-ish).
  const sd = Math.hypot(ship.x, ship.y);
  if (sd < 64) {
    damageHull(game, 25, 'Flew into the star');
    const ang = Math.atan2(ship.y, ship.x);
    ship.x = Math.cos(ang) * 90; ship.y = Math.sin(ang) * 90;
    ship.vx = Math.cos(ang) * 260; ship.vy = Math.sin(ang) * 260;
  }
  // Thrust particles.
  if (ship.thrusting) {
    spawnParticleBurst(game, ship.x - Math.cos(ship.angle) * 16, ship.y - Math.sin(ship.angle) * 16, 1, '#7ec8ff', 0.35);
  }
  updateParticles(game, dt);
  game.time += dt;
  // (messageT now ticks down in main.js gameLoop, in every mode.)
  // The F key lands on the nearest planet in scan range: keep its name on
  // the game so the prompt can show the landing target ("F — Land on X").
  const near = nearestPlanetInRange(game);
  game.landingTarget = near ? near.name : null;
}

export function spawnParticleBurst(game, x, y, n, color, life = 0.8) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 40 + Math.random() * 160;
    game.particles.push({
      x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
      life: life * (0.5 + Math.random() * 0.5), maxLife: life,
      color, r: 1.5 + Math.random() * 2.5,
    });
  }
}

export function updateParticles(game, dt) {
  for (const p of game.particles) {
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.vx *= Math.pow(0.4, dt); p.vy *= Math.pow(0.4, dt);
    p.life -= dt;
  }
  game.particles = game.particles.filter((p) => p.life > 0);
}

// Nearest planet within scan range (for the survey prompt).
export function nearestPlanetInRange(game) {
  const range = scanRange(game);
  let best = null;
  let bestD = Infinity;
  for (const p of game.currentSystem.planets) {
    const d = dist(game.ship.x, game.ship.y, p.x, p.y) - p.radius;
    if (d < range && d < bestD) { best = p; bestD = d; }
  }
  return best;
}

export function nextUnsurveyedSite(planet) {
  return planet.sites.find((s) => !s.surveyed) || null;
}

// Which system a planet belongs to (for richness and clues).
export function systemOf(game, planet) {
  return game.galaxy.systems.find((s) => s.planets.includes(planet)) || null;
}

// Yield multiplier of the system the ship is in right now.
export function currentRichness(game) {
  return richnessMultiplier(game.currentSystem, game.galaxy);
}

// Data one rover sample is worth here (base x system richness).
export function roverSampleData(game) {
  return Math.max(1, Math.round(TUNE.roverSampleData * currentRichness(game)));
}

// The lost outpost logs: one per system, found on first arrival. Each
// names the nearest system that still holds an unrecovered beacon fragment,
// so the story doubles as navigation; the last log is the expedition's
// truth. Returns the log line, or null when already seen / no log here.
export function revealOutpostLog(game, system) {
  if (!system || system.index >= OUTPOST_LOGS.length) return null;
  if (!game.flags) game.flags = { logsSeen: [], heart50: false, heart55: false };
  if (game.flags.logsSeen.includes(system.index)) return null;
  game.flags.logsSeen.push(system.index);
  const pending = game.galaxy.fragmentSystems
    .map((i) => game.galaxy.systems[i])
    .filter((s) => s.planets.some((p) => p.sites.some((x) => x.fragment && !x.surveyed)));
  let next = null;
  if (pending.length) {
    next = pending.sort((a, b) => warpCost(game.currentSystem, a) - warpCost(game.currentSystem, b))[0];
  } else {
    next = game.galaxy.systems.find((s) => s.hidden);
  }
  const line = OUTPOST_LOGS[system.index].replace('{next}', next ? next.name : 'the Ember Heart');
  addLog(game, line);
  return line;
}

// The Heart wakes on a schedule, not all at once: the log marks the last
// ten sols so the countdown has a voice, not just a number.
export function checkHeartCountdown(game) {
  if (!game.flags) game.flags = { logsSeen: [], heart50: false, heart55: false };
  if (game.sol >= 50 && !game.flags.heart50) {
    game.flags.heart50 = true;
    addLog(game, 'The Heart stirs. Something vast is waking in the dark.');
  }
  if (game.sol >= 55 && !game.flags.heart55) {
    game.flags.heart55 = true;
    addLog(game, 'The Heart wakes in 5 sol. The Reach holds its breath.');
  }
}

// A ruins survey decodes part of the beacon's star-map: it names the
// nearest system that still holds an unrecovered fragment, so the discovery
// changes the next move — the player routes there instead of guessing.
// Each system is named once; once all fragments are found the clue points
// at the Ember Heart itself. Returns the named system, or null.
export function decodeBeaconClue(game) {
  const pending = game.galaxy.fragmentSystems
    .map((i) => game.galaxy.systems[i])
    .filter((s) => s.planets.some((p) => p.sites.some((x) => x.fragment && !x.surveyed)));
  let target;
  if (pending.length) {
    target = pending.sort((a, b) => warpCost(game.currentSystem, a) - warpCost(game.currentSystem, b))[0];
  } else {
    target = game.galaxy.systems.find((s) => s.hidden);
  }
  if (!target || game.clues.includes(target.name)) return null;
  game.clues.push(target.name);
  addLog(game, LOG_FLAVOR.clue(target.name));
  return target.name;
}

// Scanning the Ancient Beacon from orbit only locates it: the beacon must
// be woken by landing the rover on its planet and completing the run.
// The site is deliberately left unsurveyed, so it stays the rover's target
// (see selectLandingSite) and an orbit scan never wins the game.
export function revealBeacon(game, planet, site) {
  game.beaconLocated = true;
  addLog(game, LOG_FLAVOR.beaconFound(planet.name));
  pushNotice(game, 'The Ancient Beacon hums below — land the rover (F) to wake it.');
  return { ok: true, site, gained: 'Beacon located — land the rover (F) to wake it.' };
}

// Survey one site on a planet from orbit. Returns a result object.
export function surveySite(game, planet) {
  const site = nextUnsurveyedSite(planet);
  if (!site) return { ok: false, why: 'All sites on ' + planet.name + ' surveyed.' };
  // The beacon answers only to the rover, never to an orbit scan.
  if (site.kind === 'anomaly' && site.beacon) {
    game.stats.surveys++;
    game.sol = Math.min(GAME.expeditionDays + 1, game.sol + TUNE.surveyDays);
    const located = revealBeacon(game, planet, site);
    checkExpeditionEnd(game);
    return located;
  }
  site.surveyed = true;
  game.stats.surveys++;
  game.sol = Math.min(GAME.expeditionDays + 1, game.sol + TUNE.surveyDays);
  checkHeartCountdown(game);
  const info = SITE_KINDS[site.kind];
  // Far systems pay more: survey yields scale with the system's richness.
  const mult = richnessMultiplier(systemOf(game, planet), game.galaxy);
  const y = Math.max(1, Math.round(site.yield * mult));
  const rich = mult > 1 ? ` (rich system ×${mult})` : '';
  let gained = '';
  if (site.kind === 'cache') {
    game.credits += y;
    gained = `+${y} credits${rich}`;
  } else if (site.kind === 'anomaly' && site.fragment) {
    game.fragments++;
    gained = `Beacon fragment ${game.fragments} of ${GAME.beaconFragmentsNeeded}!`;
    addLog(game, LOG_FLAVOR.fragment(game.fragments));
    if (game.fragments >= GAME.beaconFragmentsNeeded) {
      const hidden = game.galaxy.systems.find((s) => s.hidden);
      hidden.charted = true;
      addLog(game, LOG_FLAVOR.hidden());
      pushNotice(game, 'The Ember Heart is on the chart!');
    }
  } else if (info.res === 'data') {
    game.data += y * 2;
    gained = `+${y * 2} data${rich}`;
  } else if (info.res === 'helium3') {
    const got = stowCargo(game, 'helium3', y);
    gained = `+${got} helium-3${rich}` + (got < y ? ' — cargo bay full' : '');
  } else if (info.res === 'crystals') {
    const got = stowCargo(game, 'crystals', y);
    gained = `+${got} xenocrystals${rich}` + (got < y ? ' — cargo bay full' : '');
  } else {
    const got = stowCargo(game, 'alloys', y);
    gained = `+${got} alloys${rich}` + (got < y ? ' — cargo bay full' : '');
  }
  // Ruins hold the beacon's star-map: decoding one names the next fragment.
  if (site.kind === 'ruins') decodeBeaconClue(game);
  addLog(game, LOG_FLAVOR.surveyed(planet.name, site.label));
  if (planet.sites.every((s) => s.surveyed)) planet.surveyed = true;
  pushNotice(game, `${info.verb} ${site.label}: ${gained}`);
  checkExpeditionEnd(game);
  return { ok: true, site, gained };
}

// Emergency refuel: with no helium-3 to refine, burn credits to synthesize
// fuel at ~4x the station rate. Expensive enough that the station trip
// stays attractive, cheap enough that a stranded expedition can always buy
// its way home — there is no fuel soft-lock.
export function emergencyRefuel(game) {
  if (game.fuel >= TUNE.fuelMax) return { ok: false, why: 'Fuel tanks full.' };
  if (game.credits < TUNE.emergencyFuelCost) {
    return { ok: false, why: `Emergency synthesis needs ${TUNE.emergencyFuelCost} credits (have ${game.credits}).` };
  }
  game.credits -= TUNE.emergencyFuelCost;
  game.fuel = Math.min(TUNE.fuelMax, game.fuel + TUNE.emergencyFuelGain);
  pushNotice(game, `Emergency synthesis: -${TUNE.emergencyFuelCost} credits, +${TUNE.emergencyFuelGain} fuel.`);
  return { ok: true };
}

// Refine helium-3 into fuel (in flight or at station).
export function refineFuel(game) {
  if (game.helium3 >= 5) {
    if (game.fuel >= TUNE.fuelMax) return { ok: false, why: 'Fuel tanks full.' };
    game.helium3 -= 5;
    game.fuel = Math.min(TUNE.fuelMax, game.fuel + 25);
    pushNotice(game, 'Refined 5 helium-3 into +25 fuel.');
    return { ok: true };
  }
  return emergencyRefuel(game);
}

// --- surface expedition (rover) ------------------------------------------
// The rover drives a top-down terrain patch on the planet: collect sample
// nodes, dodge storm cells, get back to the lander before power runs out.
// Landing works even on a fully surveyed planet: then it is a sample run
// (data + credits, no site marked) instead of a site survey.
// Which site a landing targets. The Ancient Beacon always comes first:
// landing on its planet is a beacon run, so the rover is how the game is
// won. Anywhere else it is the next unsurveyed site, as before.
export function selectLandingSite(planet) {
  return planet.sites.find((s) => s.beacon && !s.surveyed) || nextUnsurveyedSite(planet);
}

export function startSurface(game, planet) {
  const site = selectLandingSite(planet);
  const rng = Math.random;
  const nodes = [];
  const total = TUNE.samplesPerSite + 1;
  for (let i = 0; i < total; i++) {
    nodes.push({
      x: 140 + rng() * 1000, y: 120 + rng() * 480,
      r: 12, taken: false,
      kind: i < TUNE.samplesPerSite ? 'sample' : 'cache',
    });
  }
  const storms = [];
  for (let i = 0; i < 3; i++) {
    storms.push({
      x: 200 + rng() * 880, y: 120 + rng() * 480,
      vx: (rng() - 0.5) * 46, vy: (rng() - 0.5) * 46, r: 46 + rng() * 26,
    });
  }
  const craters = [];
  for (let i = 0; i < 7; i++) {
    craters.push({ x: 140 + rng() * 1000, y: 120 + rng() * 480, r: 22 + rng() * 26 });
  }
  game.surface = {
    planet,
    site,
    rover: { x: 640, y: 540, vx: 0, vy: 0, angle: -Math.PI / 2, power: TUNE.roverPowerMax },
    lander: { x: 640, y: 540 },
    nodes,
    storms,
    craters,
    collected: 0,
    needed: TUNE.samplesPerSite,
    returned: false,
    time: 0,
  };
  game.mode = 'surface';
  game.stats.landings++;
  addLog(game, LOG_FLAVOR.landed(planet.name));
  return { ok: true };
}

export function updateSurface(game, dt, input) {
  const s = game.surface;
  if (!s) return;
  const r = s.rover;
  s.time += dt;
  // Drive: arrows/WASD move the rover directly (arcade handling).
  let mx = 0;
  let my = 0;
  if (input.left) mx -= 1;
  if (input.right) mx += 1;
  if (input.up) my -= 1;
  if (input.down) my += 1;
  const moving = mx !== 0 || my !== 0;
  if (moving) {
    const len = Math.hypot(mx, my);
    mx /= len; my /= len;
    r.vx += mx * 620 * dt;
    r.vy += my * 620 * dt;
    r.angle = Math.atan2(my, mx);
  }
  r.vx *= Math.pow(0.12, dt);
  r.vy *= Math.pow(0.12, dt);
  const sp = Math.hypot(r.vx, r.vy);
  if (sp > TUNE.roverSpeed) { r.vx *= TUNE.roverSpeed / sp; r.vy *= TUNE.roverSpeed / sp; }
  r.x = clamp(r.x + r.vx * dt, 60, 1220);
  r.y = clamp(r.y + r.vy * dt, 60, 660);
  // Power drain.
  r.power -= (moving ? TUNE.roverPowerDrain : TUNE.roverPowerIdle) * dt;
  // Craters slow the rover.
  for (const c of s.craters) {
    if (dist(r.x, r.y, c.x, c.y) < c.r) { r.vx *= 0.96; r.vy *= 0.96; }
  }
  // Storms drift and hurt.
  for (const st of s.storms) {
    st.x += st.vx * dt; st.y += st.vy * dt;
    if (st.x < 60 || st.x > 1220) st.vx *= -1;
    if (st.y < 60 || st.y > 660) st.vy *= -1;
    if (dist(r.x, r.y, st.x, st.y) < st.r + 10) {
      r.power -= TUNE.stormDamage * dt;
      if (Math.random() < dt * 2) pushNotice(game, 'Storm cell — rover power draining!');
    }
  }
  // Collect nodes. Only sample nodes count toward the 3 samples the HUD
  // promises ("Samples X/3"): a supply cache pays credits, not progress.
  for (const n of s.nodes) {
    if (!n.taken && dist(r.x, r.y, n.x, n.y) < n.r + 14) {
      n.taken = true;
      if (n.kind === 'sample') {
        s.collected++;
        const amt = roverSampleData(game);
        game.data += amt;
        pushNotice(game, `Sample secured (${s.collected}/${s.needed}). +${amt} data`);
      } else {
        const amt = Math.round(TUNE.surfaceCacheCredits * currentRichness(game));
        game.credits += amt;
        pushNotice(game, `Supply cache: +${amt} credits`);
      }
      spawnParticleBurst(game, n.x, n.y, 10, '#9fe8a8');
    }
  }
  // Return to the lander to finish.
  const nearLander = dist(r.x, r.y, s.lander.x, s.lander.y) < 46;
  if (nearLander && s.collected >= s.needed) {
    finishSurface(game, true);
    return;
  }
  if (r.power <= 0) {
    // Towed back: keep what was collected, lose the rest.
    finishSurface(game, false);
    return;
  }
  updateParticles(game, dt);
  game.time += dt;
  // (messageT now ticks down in main.js gameLoop, in every mode.)
}

export function finishSurface(game, completed) {
  const s = game.surface;
  if (!s) return;
  game.surface = null;
  game.sol = Math.min(GAME.expeditionDays + 1, game.sol + TUNE.surfaceDays);
  checkHeartCountdown(game);
  if (completed) {
    const site = s.site;
    const planet = s.planet;
    if (site) {
      // The surface run surveys the planet's next site, plus sample data.
      site.surveyed = true;
      game.stats.surveys++;
      addLog(game, LOG_FLAVOR.surveyed(planet.name, site.label));
      if (planet.sites.every((x) => x.surveyed)) planet.surveyed = true;
      pushNotice(game, `Expedition complete on ${planet.name}.`);
      if (site.fragment) {
        game.fragments++;
        addLog(game, LOG_FLAVOR.fragment(game.fragments));
        pushNotice(game, `Beacon fragment ${game.fragments} of ${GAME.beaconFragmentsNeeded}!`);
        if (game.fragments >= GAME.beaconFragmentsNeeded) {
          const hidden = game.galaxy.systems.find((x) => x.hidden);
          hidden.charted = true;
          addLog(game, LOG_FLAVOR.hidden());
        }
      }
      if (site.beacon) { endGame(game, 'beacon'); return; }
    } else {
      // Sample run on a fully surveyed planet: samples only, no site marked.
      pushNotice(game, `Sample run complete on ${planet.name}.`);
    }
    // One "Rover back aboard" line, for either kind of completed run.
    addLog(game, LOG_FLAVOR.returned(planet.name));
  } else {
    pushNotice(game, 'Rover power out — towed back to the lander.');
    addLog(game, LOG_FLAVOR.returned(s.planet.name));
  }
  game.mode = 'flight';
  checkExpeditionEnd(game);
}

// Abort a surface run early (Q key): keep whatever samples were already
// collected, pay half a sol, and leave without surveying the site — an
// aborted run never wakes the beacon.
export function abortSurface(game) {
  const s = game.surface;
  if (!s) return { ok: false, why: 'Not on the surface.' };
  const planet = s.planet;
  game.surface = null;
  game.sol = Math.min(GAME.expeditionDays + 1, game.sol + 0.5);
  checkHeartCountdown(game);
  addLog(game, `Surface run aborted on ${planet.name} — samples kept.`);
  pushNotice(game, 'Surface run aborted (−0.5 sol). Samples kept, site untouched.');
  game.mode = 'flight';
  checkExpeditionEnd(game);
  return { ok: true };
}

// --- station --------------------------------------------------------------
// The Reach Station orbits Hearthgate (system 0). Fuel, repairs, upgrades,
// and selling data for credits.
export const STATION_STOCK = [
  { id: 'fuel', name: 'Fuel (+25)', cost: 12, desc: 'Refuel the tanks' },
  { id: 'repair', name: 'Hull repair (+25)', cost: 12, desc: 'Patch the plating' },
  { id: 'sell-data', name: 'Sell 10 data (+25 cr)', cost: 0, desc: 'Survey data pays well' },
  { id: 'sell-alloys', name: 'Sell 5 alloys (+25 cr)', cost: 0, desc: 'Alloys pay 5 cr each' },
  { id: 'sell-crystals', name: 'Sell 3 crystals (+24 cr)', cost: 0, desc: 'Crystals pay 8 cr each' },
  { id: 'engine', name: 'Engine Mk II/III', cost: TUNE.upgradeEngineCost, desc: '+90 max speed' },
  { id: 'scanner', name: 'Deep Scanner', cost: TUNE.upgradeScannerCost, desc: '+90 scan range' },
  { id: 'cargo', name: 'Cargo Bay', cost: TUNE.upgradeCargoCost, desc: '+8 cargo slots' },
  { id: 'shield', name: 'Shield Plating', cost: TUNE.upgradeShieldCost, desc: 'Block 6 damage' },
];

export function buyAtStation(game, itemId) {
  const item = STATION_STOCK.find((x) => x.id === itemId);
  if (!item) return { ok: false, why: 'No such item.' };
  if (itemId === 'fuel') {
    if (game.credits < item.cost) return { ok: false, why: 'Not enough credits.' };
    if (game.fuel >= TUNE.fuelMax) return { ok: false, why: 'Fuel tanks full.' };
    game.credits -= item.cost;
    game.fuel = Math.min(TUNE.fuelMax, game.fuel + 25);
    return { ok: true, text: 'Fuel +25.' };
  }
  if (itemId === 'repair') {
    if (game.credits < item.cost) return { ok: false, why: 'Not enough credits.' };
    if (game.hull >= TUNE.hullMax) return { ok: false, why: 'Hull already at full.' };
    game.credits -= item.cost;
    game.hull = Math.min(TUNE.hullMax, game.hull + 25);
    return { ok: true, text: 'Hull +25.' };
  }
  if (itemId === 'sell-data') {
    if (game.data < 10) return { ok: false, why: 'Need 10 data to sell.' };
    game.data -= 10;
    game.credits += 25;
    return { ok: true, text: 'Sold 10 data for +25 credits.' };
  }
  if (itemId === 'sell-alloys') {
    if (game.alloys < 5) return { ok: false, why: 'Need 5 alloys to sell.' };
    game.alloys -= 5;
    game.credits += 25;
    return { ok: true, text: 'Sold 5 alloys for +25 credits.' };
  }
  if (itemId === 'sell-crystals') {
    if (game.crystals < 3) return { ok: false, why: 'Need 3 crystals to sell.' };
    game.crystals -= 3;
    game.credits += 24;
    return { ok: true, text: 'Sold 3 crystals for +24 credits.' };
  }
  const key = itemId; // engine | scanner | cargo | shield
  const level = game.upgrades[key];
  const maxLevel = key === 'engine' ? 2 : 1;
  if (level >= maxLevel) return { ok: false, why: 'Already at max level.' };
  const cost = item.cost * (level + 1);
  if (game.credits < cost) return { ok: false, why: `Need ${cost} credits.` };
  game.credits -= cost;
  game.upgrades[key]++;
  addLog(game, LOG_FLAVOR.upgrade(item.name));
  return { ok: true, text: `Installed: ${item.name}.` };
}

// --- encounters -----------------------------------------------------------
// Stamp each event choice with whether it can be taken right now, so the
// event panel can grey out unaffordable options instead of lying about
// them. Returns a copy: the shared EVENTS table is never mutated.
export function annotateEventChoices(game, def) {
  const choices = def.choices.map((c) => {
    let disabled = false;
    let disabledReason = '';
    if (c.effect === 'raider_pay' && game.credits < 40) {
      disabled = true;
      // The button label already says "Pay 40 credits": the reason only
      // adds the shortfall, it does not repeat the price.
      disabledReason = 'need 40 credits';
    }
    if (c.effect === 'flare_shelter' && game.fuel < 4) {
      disabled = true;
      disabledReason = 'need 4 fuel';
    }
    return { ...c, disabled, disabledReason };
  });
  return { ...def, choices };
}

export function applyEventChoice(game, effect) {
  const ev = game.event;
  if (!ev) return { ok: false };
  // A choice the panel greyed out cannot be taken (e.g. by keyboard).
  const choice = ev.def.choices.find((c) => c.effect === effect);
  if (choice && choice.disabled) {
    return { ok: false, why: choice.disabledReason || 'That choice is not available.' };
  }
  game.event = null;
  let text = '';
  switch (effect) {
    case 'flare_ride':
      damageHull(game, 8, 'Solar flare');
      text = 'The flare washes over the hull. Systems flicker, then hold.';
      break;
    case 'flare_shelter': {
      const cost = Math.min(4, game.fuel);
      game.fuel -= cost;
      text = 'You burn behind the nearest rock and wait the flare out.';
      break;
    }
    case 'raider_pay':
      if (game.credits >= 40) { game.credits -= 40; text = 'You pay. The raider peels away, laughing.'; }
      else { damageHull(game, 12, 'Raider attack'); text = 'You cannot pay. The raider takes its due in hull plating.'; }
      break;
    case 'raider_run':
      if (game.upgrades.engine > 0 || Math.random() < 0.5) {
        text = 'You pour on thrust and leave the raider in your wake.';
      } else {
        damageHull(game, 10, 'Raider attack');
        text = 'The raider clips you as you run. Hull scorched, but you escape.';
      }
      break;
    case 'derelict_board': {
      const got = stowCargo(game, 'alloys', 6);
      game.data += 4;
      text = `Her holds are intact: +${got} alloys, +4 data. Her crew is long gone.`
        + (got < 6 ? ' (cargo bay full)' : '');
      break;
    }
    case 'derelict_leave':
      text = 'You let the dead ship keep its silence.';
      break;
    case 'cache_take':
      game.fuel = Math.min(TUNE.fuelMax, game.fuel + 15);
      game.credits += 20;
      text = 'Fuel cells and scrip: +15 fuel, +20 credits.';
      break;
    case 'cache_leave':
      text = 'Some other surveyor may need it more.';
      break;
    default:
      text = 'You move on.';
  }
  // If a choice killed the ship, the expedition is already over: stop here
  // instead of logging the encounter and flipping the mode back to flight
  // (which used to write "The Farlight is lost." twice).
  if (game.mode === 'over' || game.mode === 'win') return { ok: true, text };
  addLog(game, LOG_FLAVOR.event(ev.def.title));
  pushNotice(game, text);
  game.mode = 'flight';
  checkExpeditionEnd(game);
  return { ok: true, text };
}

// --- end of expedition ----------------------------------------------------
export function endGame(game, reason) {
  if (game.mode === 'over' || game.mode === 'win') return;
  game.endReason = reason;
  game.score = computeScore(game);
  game.mode = reason === 'beacon' ? 'win' : 'over';
  if (reason === 'beacon') {
    // The victory subtitle is the outpost logs' last line: the truth the
    // whole expedition was sailing toward (render reads game.winSubtitle).
    // Log it only if the player has not already found it in Umbra's
    // outpost log — revealOutpostLog writes the same line on first visit,
    // and the finale must appear in the log exactly once.
    game.winSubtitle = OUTPOST_LOGS[OUTPOST_LOGS.length - 1];
    if (!game.log.some((e) => e.text === game.winSubtitle)) addLog(game, game.winSubtitle);
  } else if (reason === 'lost') {
    addLog(game, 'The Farlight is lost. The expedition ends here.');
  } else {
    addLog(game, 'Sol 60. The expedition is recalled. The Reach keeps its secrets — for now.');
  }
}

export function checkExpeditionEnd(game) {
  if (game.mode === 'over' || game.mode === 'win') return;
  if (game.hull <= 0) { endGame(game, 'lost'); return; }
  if (game.sol > GAME.expeditionDays) { endGame(game, 'recalled'); }
}

// Advance the clock by one sol (used after station visits that take time).
export function advanceSol(game, days = 1) {
  game.sol = Math.min(GAME.expeditionDays + 1, game.sol + days);
  checkExpeditionEnd(game);
}
