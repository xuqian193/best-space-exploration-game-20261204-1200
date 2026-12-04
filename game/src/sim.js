// Farlight simulation: game state, flight physics, survey, surface rover,
// station economy, encounters, scoring and win/lose. Pure logic where
// possible (no canvas, no DOM) so Node tests can drive it.
import { GAME, TUNE, SITE_KINDS, EVENTS, LOG_FLAVOR } from './config.js';
import {
  generateGalaxy, warpCost, updateOrbits,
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
    muted: false,
    showHelp: false,
    thrustSound: 0,
  };
}

export function addLog(game, text) {
  game.log.unshift({ sol: game.sol, text });
  if (game.log.length > 40) game.log.length = 40;
}

export function toast(game, text) {
  game.message = text;
  game.messageT = 3;
}

export function cargoMax(game) {
  return TUNE.cargoStart + game.upgrades.cargo * 8;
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
    + game.credits
    + game.fragments * TUNE.scorePerFragment;
}

// --- damage / resources -------------------------------------------------
export function damageHull(game, amount, cause) {
  const blocked = Math.min(shieldBlock(game), amount);
  const net = Math.max(0, amount - blocked);
  game.hull = Math.max(0, game.hull - net);
  if (net > 0) toast(game, `${cause}: hull -${net}`);
  if (game.hull <= 0) endGame(game, 'lost');
  return net;
}

export function canWarp(game, target) {
  if (!target || target === game.currentSystem) return { ok: false, why: 'Already there.' };
  if (target.hidden && game.fragments < GAME.beaconFragmentsNeeded) {
    return { ok: false, why: 'The Ember Heart is hidden. Recover 3 beacon fragments.' };
  }
  const cost = warpCost(game.currentSystem, target);
  if (game.fuel < cost) return { ok: false, why: `Need ${cost} fuel to warp (have ${Math.floor(game.fuel)}).` };
  return { ok: true, cost };
}

export function startWarp(game, target) {
  const check = canWarp(game, target);
  if (!check.ok) { toast(game, check.why); return false; }
  game.fuel -= check.cost;
  game.warpTarget = target;
  game.warpAnim = 1.6;
  game.stats.warps++;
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
  if (!target.charted) {
    target.charted = true;
    addLog(game, LOG_FLAVOR.charted(target.name));
  }
  target.visited = true;
  addLog(game, LOG_FLAVOR.warp(target.name));
  const spawn = safeSpawn(target);
  game.ship.x = spawn.x;
  game.ship.y = spawn.y;
  game.ship.vx = 0; game.ship.vy = 0;
  game.ship.angle = Math.PI;
  game.camera.x = game.ship.x; game.camera.y = game.ship.y;
  spawnAsteroids(game);
  // Random encounter (not on the first arrival, not in the hidden system).
  if (game.stats.warps > 1 && !target.hidden && Math.random() < 0.3) {
    const def = EVENTS[Math.floor(Math.random() * EVENTS.length)];
    game.event = { def, stage: 'offer' };
    game.stats.events++;
    game.mode = 'event';
    return def;
  }
  game.mode = 'flight';
  checkEnd(game);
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
export function updateFlight(game, dt, input) {
  const ship = game.ship;
  updateOrbits(game.galaxy, dt);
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
  // Drag + speed cap.
  const damp = Math.pow(TUNE.damping, dt);
  ship.vx *= damp;
  ship.vy *= damp;
  const sp = Math.hypot(ship.vx, ship.vy);
  if (sp > speed) { ship.vx *= speed / sp; ship.vy *= speed / sp; }
  ship.x += ship.vx * dt;
  ship.y += ship.vy * dt;
  // Keep inside the system.
  const rr = Math.hypot(ship.x, ship.y);
  if (rr > 950) {
    const s = 950 / rr;
    ship.x *= s; ship.y *= s;
    ship.vx *= -0.3; ship.vy *= -0.3;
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
      burst(game, ship.x, ship.y, 14, '#ffb066');
    }
  }
  // Planet collision.
  for (const p of game.currentSystem.planets) {
    const d = dist(ship.x, ship.y, p.x, p.y);
    if (d < p.radius + TUNE.shipRadius - 2) {
      damageHull(game, TUNE.planetHitDamage, 'Hard landing on ' + p.name);
      const ang = Math.atan2(ship.y - p.y, ship.x - p.x);
      ship.x = p.x + Math.cos(ang) * (p.radius + TUNE.shipRadius + 4);
      ship.y = p.y + Math.sin(ang) * (p.radius + TUNE.shipRadius + 4);
      ship.vx = Math.cos(ang) * 160; ship.vy = Math.sin(ang) * 160;
      burst(game, ship.x, ship.y, 12, '#ff8a7a');
    }
  }
  // Star collision (fatal-ish).
  const sd = Math.hypot(ship.x, ship.y);
  if (sd < 64) {
    damageHull(game, 25, 'Solar flare burn');
    const ang = Math.atan2(ship.y, ship.x);
    ship.x = Math.cos(ang) * 90; ship.y = Math.sin(ang) * 90;
    ship.vx = Math.cos(ang) * 260; ship.vy = Math.sin(ang) * 260;
  }
  // Thrust particles.
  if (ship.thrusting) {
    burst(game, ship.x - Math.cos(ship.angle) * 16, ship.y - Math.sin(ship.angle) * 16, 1, '#7ec8ff', 0.35);
  }
  updateParticles(game, dt);
  game.time += dt;
  if (game.messageT > 0) game.messageT -= dt;
}

export function burst(game, x, y, n, color, life = 0.8) {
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

// Survey one site on a planet from orbit. Returns a result object.
export function surveySite(game, planet) {
  const site = nextUnsurveyedSite(planet);
  if (!site) return { ok: false, why: 'All sites on ' + planet.name + ' surveyed.' };
  site.surveyed = true;
  game.stats.surveys++;
  game.sol = Math.min(GAME.expeditionDays + 1, game.sol + TUNE.surveyDays);
  const info = SITE_KINDS[site.kind];
  let gained = '';
  if (site.kind === 'cache') {
    game.credits += site.yield;
    gained = `+${site.yield} credits`;
  } else if (site.kind === 'anomaly' && site.fragment) {
    game.fragments++;
    gained = `Beacon fragment ${game.fragments} of ${GAME.beaconFragmentsNeeded}!`;
    addLog(game, LOG_FLAVOR.fragment(game.fragments));
    if (game.fragments >= GAME.beaconFragmentsNeeded) {
      const hidden = game.galaxy.systems.find((s) => s.hidden);
      hidden.charted = true;
      addLog(game, LOG_FLAVOR.hidden());
      toast(game, 'The Ember Heart is on the chart!');
    }
  } else if (site.kind === 'anomaly' && site.beacon) {
    endGame(game, 'beacon');
    return { ok: true, site, gained: 'The Ancient Beacon answers.' };
  } else if (info.res === 'data') {
    game.data += site.yield * 2;
    gained = `+${site.yield * 2} data`;
  } else if (info.res === 'helium3') {
    game.helium3 += site.yield;
    gained = `+${site.yield} helium-3`;
  } else if (info.res === 'crystals') {
    game.crystals += site.yield;
    gained = `+${site.yield} xenocrystals`;
  } else {
    game.alloys += site.yield;
    gained = `+${site.yield} alloys`;
  }
  addLog(game, LOG_FLAVOR.surveyed(planet.name, site.label));
  if (planet.sites.every((s) => s.surveyed)) planet.surveyed = true;
  toast(game, `${info.verb} ${site.label}: ${gained}`);
  checkEnd(game);
  return { ok: true, site, gained };
}

// Refine helium-3 into fuel (in flight or at station).
export function refineFuel(game) {
  if (game.helium3 < 5) return { ok: false, why: 'Need 5 helium-3 to refine.' };
  if (game.fuel >= TUNE.fuelMax) return { ok: false, why: 'Fuel tanks full.' };
  game.helium3 -= 5;
  game.fuel = Math.min(TUNE.fuelMax, game.fuel + 25);
  toast(game, 'Refined 5 helium-3 into +25 fuel.');
  return { ok: true };
}

// --- surface expedition (rover) ------------------------------------------
// The rover drives a top-down terrain patch on the planet: collect sample
// nodes, dodge storm cells, get back to the lander before power runs out.
// Landing works even on a fully surveyed planet: then it is a sample run
// (data + credits, no site marked) instead of a site survey.
export function startSurface(game, planet) {
  const site = nextUnsurveyedSite(planet);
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
      if (Math.random() < dt * 2) toast(game, 'Storm cell — rover power draining!');
    }
  }
  // Collect nodes.
  for (const n of s.nodes) {
    if (!n.taken && dist(r.x, r.y, n.x, n.y) < n.r + 14) {
      n.taken = true;
      s.collected++;
      if (n.kind === 'sample') {
        game.data += 3;
        toast(game, `Sample secured (${s.collected}/${s.needed}). +3 data`);
      } else {
        game.credits += 30;
        toast(game, 'Supply cache: +30 credits');
      }
      burst(game, n.x, n.y, 10, '#9fe8a8');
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
  if (game.messageT > 0) game.messageT -= dt;
}

export function finishSurface(game, completed) {
  const s = game.surface;
  if (!s) return;
  game.surface = null;
  game.sol = Math.min(GAME.expeditionDays + 1, game.sol + TUNE.surfaceDays);
  if (completed) {
    const site = s.site;
    const planet = s.planet;
    if (site) {
      // The surface run surveys the planet's next site, plus sample data.
      site.surveyed = true;
      game.stats.surveys++;
      addLog(game, LOG_FLAVOR.surveyed(planet.name, site.label));
      if (planet.sites.every((x) => x.surveyed)) planet.surveyed = true;
      toast(game, `Expedition complete on ${planet.name}.`);
      if (site.fragment) {
        game.fragments++;
        addLog(game, LOG_FLAVOR.fragment(game.fragments));
        toast(game, `Beacon fragment ${game.fragments} of ${GAME.beaconFragmentsNeeded}!`);
        if (game.fragments >= GAME.beaconFragmentsNeeded) {
          const hidden = game.galaxy.systems.find((x) => x.hidden);
          hidden.charted = true;
          addLog(game, LOG_FLAVOR.hidden());
        }
      }
      if (site.beacon) { endGame(game, 'beacon'); return; }
    } else {
      // Sample run on a fully surveyed planet: samples only, no site marked.
      addLog(game, LOG_FLAVOR.returned(planet.name));
      toast(game, `Sample run complete on ${planet.name}.`);
    }
    addLog(game, LOG_FLAVOR.returned(planet.name));
  } else {
    toast(game, 'Rover power out — towed back to the lander.');
    addLog(game, LOG_FLAVOR.returned(s.planet.name));
  }
  game.mode = 'flight';
  checkEnd(game);
}

// --- station --------------------------------------------------------------
// The Reach Station orbits Hearthgate (system 0). Fuel, repairs, upgrades,
// and selling data for credits.
export const STATION_STOCK = [
  { id: 'fuel', name: 'Fuel (+25)', cost: 12, desc: 'Refuel the tanks' },
  { id: 'repair', name: 'Hull repair (+25)', cost: 12, desc: 'Patch the plating' },
  { id: 'sell-data', name: 'Sell 10 data (+25 cr)', cost: 0, desc: 'Survey data pays well' },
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
export function applyEventChoice(game, effect) {
  const ev = game.event;
  if (!ev) return { ok: false };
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
    case 'derelict_board':
      game.alloys += 6;
      game.data += 4;
      text = 'Her holds are intact: +6 alloys, +4 data. Her crew is long gone.';
      break;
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
  addLog(game, LOG_FLAVOR.event(ev.def.title));
  toast(game, text);
  game.mode = 'flight';
  checkEnd(game);
  return { ok: true, text };
}

// --- end of expedition ----------------------------------------------------
export function endGame(game, reason) {
  if (game.mode === 'over' || game.mode === 'win') return;
  game.endReason = reason;
  game.score = computeScore(game);
  game.mode = reason === 'beacon' ? 'win' : 'over';
  if (reason === 'beacon') {
    addLog(game, 'The Ancient Beacon answers. The Reach is charted at last.');
  } else if (reason === 'lost') {
    addLog(game, 'The Farlight is lost. The expedition ends here.');
  } else {
    addLog(game, 'Sol 60. The expedition is recalled. The Reach keeps its secrets — for now.');
  }
}

export function checkEnd(game) {
  if (game.mode === 'over' || game.mode === 'win') return;
  if (game.hull <= 0) { endGame(game, 'lost'); return; }
  if (game.sol > GAME.expeditionDays) { endGame(game, 'recalled'); }
}

// Advance the clock by one sol (used after station visits that take time).
export function advanceSol(game, days = 1) {
  game.sol = Math.min(GAME.expeditionDays + 1, game.sol + days);
  checkEnd(game);
}
