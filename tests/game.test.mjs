// Farlight unit + playtest coverage (Node's built-in test runner).
// Run: node --test tests/game.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateGalaxy, warpCost, countCharted, countDiscoveries, sitesRemaining, updateOrbits } from '../game/src/world.js';
import {
  createGame, canWarp, startWarp, finishWarp, surveySite, refineFuel,
  damageHull, computeScore, startSurface, abortSurface, updateSurface, finishSurface,
  buyAtStation, applyEventChoice, endGame, checkExpeditionEnd, updateFlight,
  maxSpeed, scanRange, cargoMax, cargoUsed, stowCargo, chartRoute, decodeBeaconClue,
  revealBeacon, revealOutpostLog, checkHeartCountdown, selectLandingSite,
  emergencyRefuel, roverSampleData, currentRichness, annotateEventChoices,
  isStranded, refreshStranded, slingshotAssist, minWarpCost,
} from '../game/src/sim.js';
import { richnessTier, richnessMultiplier } from '../game/src/world.js';
import { GAME, TUNE, SLINGSHOT, OUTPOST_LOGS } from '../game/src/config.js';
import { EVENTS } from '../game/src/config.js';

test('galaxy: 13 systems, 12 charted + 1 hidden, deterministic per seed', () => {
  const a = generateGalaxy(1);
  const b = generateGalaxy(1);
  const c = generateGalaxy(2);
  assert.equal(a.systems.length, 13);
  assert.equal(a.systems.filter((s) => s.hidden).length, 1);
  assert.equal(a.systems[12].name, 'The Ember Heart');
  assert.deepEqual(
    a.systems.map((s) => [s.name, s.x, s.y]),
    b.systems.map((s) => [s.name, s.x, s.y]),
  );
  assert.notDeepEqual(
    a.systems.map((s) => [s.x, s.y]),
    c.systems.map((s) => [s.x, s.y]),
  );
  // Exactly three systems hold a beacon fragment.
  let frags = 0;
  for (const s of a.systems) for (const p of s.planets) for (const site of p.sites) if (site.fragment) frags++;
  assert.equal(frags, 3);
  // Every system has 2-4 planets; every planet has >= 1 site.
  for (const s of a.systems) {
    assert.ok(s.planets.length >= 2 && s.planets.length <= 4, s.name);
    for (const p of s.planets) assert.ok(p.sites.length >= 1);
  }
  // Chart positions stay inside the chart and apart (min 140px, home at left).
  for (let i = 0; i < a.systems.length - 1; i++) {
    const s = a.systems[i];
    assert.ok(s.x >= 0 && s.x <= 1120 && s.y >= 0 && s.y <= 560, s.name);
    for (let j = i + 1; j < a.systems.length - 1; j++) {
      const o = a.systems[j];
      assert.ok(Math.hypot(s.x - o.x, s.y - o.y) >= 140, `${s.name} vs ${o.name}`);
    }
  }
  assert.ok(a.systems[0].x < 150, 'home system at left edge');
});

test('galaxy: orbits move planets around their star', () => {
  const g = generateGalaxy(5);
  const p = g.systems[3].planets[0];
  const before = Math.hypot(p.x, p.y);
  updateOrbits(g, 10);
  const after = Math.hypot(p.x, p.y);
  assert.ok(Math.abs(after - p.orbitRadius) < 0.001, 'planet stays on its orbit');
  assert.ok(Math.abs(before - after) < 0.001, 'radius constant');
  assert.notEqual(p.angle, 0);
});

test('warp: cost scales with distance; hidden system locked until 3 fragments', () => {
  const game = createGame(1);
  const home = game.galaxy.systems[0];
  const far = game.galaxy.systems[5];
  const cost = warpCost(home, far);
  assert.ok(cost >= TUNE.warpMinFuel);
  assert.equal(warpCost(home, home), TUNE.warpMinFuel);
  const hidden = game.galaxy.systems[12];
  assert.equal(canWarp(game, hidden).ok, false);
  assert.equal(canWarp(game, home).ok, false);
  game.fuel = 0;
  assert.equal(canWarp(game, far).ok, false);
  game.fuel = 100;
  assert.equal(canWarp(game, far).ok, true);
  assert.equal(canWarp(game, far).cost, cost);
});

test('warp: startWarp deducts fuel and finishWarp charts the system', () => {
  const game = createGame(1);
  const target = game.galaxy.systems[1];
  const cost = warpCost(game.currentSystem, target);
  const fuelBefore = game.fuel;
  assert.equal(startWarp(game, target), true);
  assert.equal(game.fuel, fuelBefore - cost);
  assert.equal(game.warpAnim, 1.6);
  game.warpAnim = 0;
  // Suppress the random encounter for a deterministic test.
  const realRandom = Math.random;
  Math.random = () => 0.99;
  try {
    finishWarp(game);
  } finally {
    Math.random = realRandom;
  }
  assert.equal(game.currentSystem, target);
  assert.equal(target.charted, true);
  assert.equal(game.sol, 2);
  assert.equal(game.mode, 'flight');
});

test('survey: yields resources, marks sites, counts discoveries', () => {
  const game = createGame(1);
  const planet = game.galaxy.systems[0].planets[0];
  const before = countDiscoveries(game.galaxy);
  const r = surveySite(game, planet);
  assert.equal(r.ok, true);
  // One site surveyed (+1); if it was the planet's only site, the planet
  // itself also counts as a discovery (+1 more).
  assert.ok(countDiscoveries(game.galaxy) >= before + 1);
  assert.equal(game.stats.surveys, 1);
  assert.ok(game.log.length >= 1);
  // Survey the whole planet: planet becomes surveyed.
  let guard = 0;
  while (planet.sites.some((s) => !s.surveyed) && guard++ < 8) surveySite(game, planet);
  assert.equal(planet.surveyed, true);
  assert.equal(surveySite(game, planet).ok, false);
});

test('survey: fragment sites advance the beacon quest and reveal the hidden system', () => {
  const game = createGame(1);
  const fragSystems = [4, 7, 10];
  for (const idx of fragSystems) {
    const sys = game.galaxy.systems[idx];
    const host = sys.planets.find((p) => p.sites.some((s) => s.fragment));
    assert.ok(host, `system ${idx} has a fragment host`);
    let guard = 0;
    while (game.fragments < fragSystems.indexOf(idx) + 1 && guard++ < 8) surveySite(game, host);
  }
  assert.equal(game.fragments, 3);
  assert.equal(game.galaxy.systems[12].charted, true);
  assert.equal(canWarp(game, game.galaxy.systems[12]).ok, true);
});

test('score: charted systems, discoveries, data, credits and fragments add up', () => {
  const game = createGame(1);
  game.data = 10;
  game.credits = 50;
  game.fragments = 1;
  const expected = 1 * TUNE.scorePerSystem + 0 + 10 * TUNE.scorePerData + 50 + 1 * TUNE.scorePerFragment;
  assert.equal(computeScore(game), expected);
  // Charting a second system adds 100.
  game.galaxy.systems[1].charted = true;
  assert.equal(computeScore(game), expected + 100);
});

test('damage: shield upgrade blocks damage; hull 0 ends the game lost', () => {
  const game = createGame(1);
  game.upgrades.shield = 1;
  const net = damageHull(game, 10, 'test');
  assert.equal(net, 10 - TUNE.upgradeShieldBlock);
  assert.equal(game.hull, TUNE.hullStart - net);
  game.hull = 5;
  damageHull(game, 50, 'test');
  assert.equal(game.mode, 'over');
  assert.equal(game.endReason, 'lost');
});

test('refine: 5 helium-3 becomes 25 fuel, with guards', () => {
  const game = createGame(1);
  game.credits = 0; // broke and no helium: nothing to refine with
  assert.equal(refineFuel(game).ok, false); // no helium, no credits
  game.helium3 = 5;
  game.fuel = 90;
  assert.equal(refineFuel(game).ok, true);
  assert.equal(game.helium3, 0);
  assert.equal(game.fuel, 100); // capped
});

test('emergencyRefuel: credits buy fuel when helium is short, closing the soft-lock', () => {
  const game = createGame(1);
  // The old stranding: far from home, 4 helium (one short of refine),
  // plenty of credits, warp home unaffordable.
  game.credits = 389;
  game.helium3 = 4;
  game.fuel = 28;
  const r = refineFuel(game);
  assert.equal(r.ok, true);
  assert.equal(game.fuel, 48);
  assert.equal(game.credits, 349);
  // Broke player still cannot: 0 credits, 0 helium.
  const broke = createGame(1);
  broke.credits = 0;
  broke.fuel = 10;
  assert.equal(refineFuel(broke).ok, false);
  // Full tanks refuse.
  const full = createGame(1);
  full.credits = 500;
  full.fuel = 100;
  assert.equal(refineFuel(full).ok, false);
});

test('station: fuel, repair, sell-data and upgrades', () => {
  const game = createGame(1);
  game.credits = 1000;
  game.fuel = 50;
  assert.equal(buyAtStation(game, 'fuel').ok, true);
  assert.equal(game.fuel, 75);
  assert.equal(game.credits, 988);
  game.hull = 50;
  assert.equal(buyAtStation(game, 'repair').ok, true);
  assert.equal(game.hull, 75);
  game.data = 10;
  assert.equal(buyAtStation(game, 'sell-data').ok, true);
  assert.equal(game.data, 0);
  assert.equal(game.credits, 988 - 12 + 25);
  const before = maxSpeed(game);
  assert.equal(buyAtStation(game, 'engine').ok, true);
  assert.equal(maxSpeed(game), before + TUNE.upgradeEngineSpeed);
  assert.equal(buyAtStation(game, 'engine').ok, true); // Mk III
  assert.equal(buyAtStation(game, 'engine').ok, false); // maxed
  assert.equal(buyAtStation(game, 'scanner').ok, true);
  assert.equal(scanRange(game), TUNE.scanRangeBase + TUNE.scanRangeBonus);
  assert.equal(buyAtStation(game, 'cargo').ok, true);
  assert.equal(cargoMax(game), TUNE.cargoStart + 8);
  // Broke player cannot buy.
  game.credits = 0;
  assert.equal(buyAtStation(game, 'fuel').ok, false);
});

test('surface: landing needs a site; rover collects samples and returns', () => {
  const game = createGame(1);
  const planet = game.galaxy.systems[0].planets[0];
  const r = startSurface(game, planet);
  assert.equal(r.ok, true);
  assert.equal(game.mode, 'surface');
  const s = game.surface;
  assert.equal(s.nodes.length, TUNE.samplesPerSite + 1);
  assert.equal(s.storms.length, 3);
  // Teleport the rover onto each node (proximity collection, real update).
  for (const node of s.nodes.slice(0, 3)) {
    s.rover.x = node.x;
    s.rover.y = node.y;
    updateSurface(game, 0.05, {});
  }
  assert.equal(s.collected, 3);
  // Walk home: returning with 3 samples finishes the expedition.
  s.rover.x = s.lander.x;
  s.rover.y = s.lander.y;
  updateSurface(game, 0.05, {});
  assert.equal(game.mode, 'flight');
  assert.equal(game.surface, null);
  assert.ok(planet.sites.some((x) => x.surveyed));
});

test('surface: power out tows the rover back without finishing the site', () => {
  const game = createGame(1);
  const planet = game.galaxy.systems[0].planets[0];
  startSurface(game, planet);
  game.surface.rover.power = 0.01;
  updateSurface(game, 0.1, {});
  assert.equal(game.mode, 'flight');
  assert.equal(planet.sites.every((x) => !x.surveyed), true);
});

test('surface: landing on a fully surveyed planet is a sample run, not a lockout', () => {
  const game = createGame(1);
  const planet = game.galaxy.systems[0].planets[0];
  // Survey every site from orbit first (the old E-before-F trap).
  let guard = 0;
  while (planet.sites.some((s) => !s.surveyed) && guard++ < 8) surveySite(game, planet);
  assert.equal(planet.surveyed, true);
  const r = startSurface(game, planet);
  assert.equal(r.ok, true);
  assert.equal(game.mode, 'surface');
  const s = game.surface;
  assert.equal(s.site, null);
  for (const node of s.nodes.slice(0, 3)) {
    s.rover.x = node.x;
    s.rover.y = node.y;
    updateSurface(game, 0.05, {});
  }
  s.rover.x = s.lander.x;
  s.rover.y = s.lander.y;
  updateSurface(game, 0.05, {});
  assert.equal(game.mode, 'flight');
  assert.equal(game.surface, null);
});

test('events: choices apply their effects', () => {
  const game = createGame(1);
  // Raider, pay path.
  game.event = { def: EVENTS.find((e) => e.id === 'raider'), stage: 'offer' };
  game.credits = 100;
  const r1 = applyEventChoice(game, 'raider_pay');
  assert.equal(r1.ok, true);
  assert.equal(game.credits, 60);
  assert.equal(game.mode, 'flight');
  // Raider, cannot pay: hull damage instead.
  game.event = { def: EVENTS.find((e) => e.id === 'raider'), stage: 'offer' };
  game.credits = 0;
  const hullBefore = game.hull;
  applyEventChoice(game, 'raider_pay');
  assert.ok(game.hull < hullBefore);
  // Derelict boarding pays alloys + data.
  game.event = { def: EVENTS.find((e) => e.id === 'derelict'), stage: 'offer' };
  applyEventChoice(game, 'derelict_board');
  assert.equal(game.alloys, 6);
  assert.equal(game.data, 4);
  // Cache take: fuel + credits.
  game.event = { def: EVENTS.find((e) => e.id === 'cache'), stage: 'offer' };
  game.fuel = 50;
  applyEventChoice(game, 'cache_take');
  assert.equal(game.fuel, 65);
  assert.equal(game.credits, 20);
});

test('end: sol 61 recalls the expedition; beacon wins it', () => {
  const game = createGame(1);
  game.sol = 61;
  checkExpeditionEnd(game);
  assert.equal(game.mode, 'over');
  assert.equal(game.endReason, 'recalled');
  const game2 = createGame(1);
  endGame(game2, 'beacon');
  assert.equal(game2.mode, 'win');
  assert.equal(game2.endReason, 'beacon');
  assert.ok(game2.score >= 0);
});

test('flight: thrust accelerates the ship and the speed cap holds', () => {
  const game = createGame(1);
  game.mode = 'flight';
  game.ship.x = 400;
  game.ship.y = 0;
  game.ship.angle = 0;
  const input = { up: true, down: false, left: false, right: false };
  updateFlight(game, 1, input);
  assert.ok(game.ship.vx > 50, 'thrust accelerates forward');
  for (let i = 0; i < 20; i++) updateFlight(game, 0.5, input);
  const sp = Math.hypot(game.ship.vx, game.ship.vy);
  assert.ok(sp <= maxSpeed(game) + 1, `speed capped at ${maxSpeed(game)}, got ${sp}`);
});

test('flight: steering turns the ship', () => {
  const game = createGame(1);
  game.mode = 'flight';
  game.ship.x = 400;
  game.ship.y = 0;
  const a0 = game.ship.angle;
  updateFlight(game, 0.5, { up: false, down: false, left: true, right: false });
  assert.ok(game.ship.angle < a0);
});

test('beacon: orbit scan locates but never wakes; the rover run wakes it', () => {
  const game = createGame(1);
  game.fragments = 3;
  const hidden = game.galaxy.systems[12];
  hidden.charted = true;
  game.currentSystem = hidden;
  game.mode = 'flight';
  const planet = hidden.planets[1];
  const beacon = planet.sites.find((s) => s.beacon);
  assert.ok(beacon, 'beacon site exists');
  // Survey the regular sites first (the beacon is last in array order).
  let guard = 0;
  while (planet.sites.find((s) => !s.surveyed && !s.beacon) && guard++ < 8) surveySite(game, planet);
  assert.equal(game.mode, 'flight');
  // Orbit scan of the beacon: located, not won, site stays unsurveyed.
  const r = surveySite(game, planet);
  assert.equal(r.ok, true);
  assert.equal(game.beaconLocated, true);
  assert.equal(game.mode, 'flight');
  assert.equal(beacon.surveyed, false);
  assert.match(r.gained, /land the rover/);
  // Landing targets the beacon site, and completing the run wins.
  const started = startSurface(game, planet);
  assert.equal(started.ok, true);
  assert.equal(game.surface.site, beacon);
  const s = game.surface;
  for (const node of s.nodes.slice(0, 3)) {
    s.rover.x = node.x;
    s.rover.y = node.y;
    updateSurface(game, 0.05, {});
  }
  s.rover.x = s.lander.x;
  s.rover.y = s.lander.y;
  updateSurface(game, 0.05, {});
  assert.equal(game.mode, 'win');
  assert.equal(game.endReason, 'beacon');
});

test('beacon: landing blind on the beacon planet also targets the beacon', () => {
  const game = createGame(1);
  game.fragments = 3;
  const hidden = game.galaxy.systems[12];
  hidden.charted = true;
  game.currentSystem = hidden;
  game.mode = 'flight';
  const planet = hidden.planets[1];
  // Never scanned anything: F straight away still lands on the beacon site.
  const started = startSurface(game, planet);
  assert.equal(started.ok, true);
  assert.equal(game.surface.site.kind, 'anomaly');
  assert.equal(game.surface.site.beacon, true);
  assert.equal(selectLandingSite(planet).beacon, true);
});

test('clues: a ruins survey names the nearest unrecovered fragment system', () => {
  const game = createGame(1);
  game.mode = 'flight';
  // Find a ruins site anywhere and survey up to it.
  let ruinsPlanet = null;
  outer: for (const sys of game.galaxy.systems) {
    if (sys.hidden) continue;
    for (const p of sys.planets) {
      if (p.sites.some((s) => s.kind === 'ruins')) { ruinsPlanet = p; break outer; }
    }
  }
  assert.ok(ruinsPlanet, 'a ruins site exists');
  const ruinsSite = ruinsPlanet.sites.find((s) => s.kind === 'ruins');
  const before = game.clues.length;
  // Survey up to and including the ruins site (it may not be first).
  let guard = 0;
  while (!ruinsSite.surveyed && guard++ < 8) surveySite(game, ruinsPlanet);
  assert.equal(ruinsSite.surveyed, true);
  assert.equal(game.clues.length, before + 1);
  const named = game.clues[game.clues.length - 1];
  assert.ok([4, 7, 10].includes(game.galaxy.systems.find((s) => s.name === named).index), `clue names a fragment system, got ${named}`);
  assert.ok(game.log.some((e) => e.text.includes(named)), 'clue is in the discovery log');
  // A second ruins survey naming the same system adds no duplicate clue.
  const again = decodeBeaconClue(game);
  assert.equal(again, null);
  assert.equal(game.clues.length, before + 1);
});

test('richness: far systems pay more than near ones', () => {
  const game = createGame(1);
  const g = game.galaxy;
  const home = g.systems[0];
  const near = g.systems.reduce((a, s) => (Math.hypot(s.x - home.x, s.y - home.y) < Math.hypot(a.x - home.x, a.y - home.y) ? s : a), g.systems[1]);
  const far = g.systems.reduce((a, s) => (Math.hypot(s.x - home.x, s.y - home.y) > Math.hypot(a.x - home.x, a.y - home.y) ? s : a), g.systems[1]);
  assert.equal(richnessTier(near, g), 0);
  assert.ok(richnessTier(far, g) >= 1, `far system tier ${richnessTier(far, g)}`);
  assert.ok(richnessMultiplier(far, g) > richnessMultiplier(near, g));
  // Same site yield, surveyed in each system: the far one pays more.
  const mkPlanet = (sys) => {
    const p = sys.planets[0];
    p.sites.forEach((s) => { s.surveyed = true; });
    p.sites.push({ id: 't', kind: 'mine', label: 'Mineral deposit', angle: 0, yield: 2, surveyed: false });
    return p;
  };
  game.currentSystem = near;
  const pn = mkPlanet(near);
  const alloysBefore = game.alloys;
  surveySite(game, pn);
  const nearGain = game.alloys - alloysBefore;
  game.currentSystem = far;
  const pf = mkPlanet(far);
  const alloysBeforeFar = game.alloys;
  surveySite(game, pf);
  const farGain = game.alloys - alloysBeforeFar;
  assert.ok(farGain > nearGain, `far gain ${farGain} > near gain ${nearGain}`);
  // Rover samples scale the same way.
  game.currentSystem = far;
  assert.ok(roverSampleData(game) > 4 || currentRichness(game) > 1);
});

test('chartRoute: the return leg is priced, and a stranding warp warns', () => {
  const game = createGame(1);
  const home = game.galaxy.systems[0];
  const far = game.galaxy.systems.reduce((a, s) => (warpCost(home, s) > warpCost(home, a) ? s : a), game.galaxy.systems[1]);
  // Plenty of fuel: no warning.
  game.fuel = 100;
  const okRoute = chartRoute(game, far);
  assert.equal(okRoute.ok, true);
  assert.equal(okRoute.warning, null);
  assert.equal(okRoute.cost, warpCost(home, far));
  assert.equal(okRoute.returnCost, warpCost(far, home));
  // Enough to get there, not enough to get home: warns, still allows.
  game.fuel = okRoute.cost + 5;
  const risky = chartRoute(game, far);
  assert.equal(risky.ok, true);
  assert.equal(risky.canReturn, false);
  assert.match(risky.warning, /trip home/);
  // canWarp keeps its old shape on top of chartRoute.
  assert.equal(canWarp(game, far).ok, true);
  assert.equal(canWarp(game, home).ok, false);
  game.fuel = 0;
  assert.equal(canWarp(game, far).ok, false);
});

test('warp: fuel now costs 5 per 100px, so the beeline needs a fuel plan', () => {
  const game = createGame(1);
  const home = game.galaxy.systems[0];
  const voss = game.galaxy.systems[1];
  const cost = warpCost(home, voss);
  assert.ok(cost > 31, `Voss warp now ${cost} (was 31 at 4/100px)`);
  assert.equal(cost, Math.max(8, Math.ceil((Math.hypot(voss.x - home.x, voss.y - home.y) / 100) * 5)));
});

test('warp guard: a second startWarp while warping is refused, no double charge', () => {
  const game = createGame(1);
  const a = game.galaxy.systems[1];
  const b = game.galaxy.systems[2];
  assert.equal(startWarp(game, a), true);
  const fuelAfterFirst = game.fuel;
  assert.equal(game.warpAnim, 1.6);
  assert.equal(startWarp(game, b), false);
  assert.equal(game.fuel, fuelAfterFirst);
  assert.equal(game.stats.warps, 1);
  assert.equal(game.warpTarget, a);
});

test('pause: finishWarp while paused leaves the game paused, no event fires', () => {
  const game = createGame(1);
  const target = game.galaxy.systems[1];
  startWarp(game, target);
  game.mode = 'pause';
  game.modeBeforePause = 'flight';
  const realRandom = Math.random;
  Math.random = () => 0.01; // would force an encounter if the guard were missing
  try {
    finishWarp(game);
  } finally {
    Math.random = realRandom;
  }
  assert.equal(game.currentSystem, target);
  assert.equal(game.mode, 'pause');
  assert.equal(game.modeBeforePause, 'flight');
  assert.equal(game.event, null);
});

test('toast ownership: sim updates no longer tick messageT down (gameLoop owns it)', () => {
  const game = createGame(1);
  game.mode = 'flight';
  game.ship.x = 400;
  game.ship.y = 0;
  game.messageT = 3;
  updateFlight(game, 1, {});
  assert.equal(game.messageT, 3);
  startSurface(game, game.galaxy.systems[0].planets[0]);
  game.messageT = 3;
  updateSurface(game, 1, {});
  assert.equal(game.messageT, 3);
});

test('events: dying to an encounter choice logs the loss once and stays over', () => {
  const game = createGame(1);
  game.mode = 'event';
  game.hull = 5;
  game.event = { def: EVENTS.find((e) => e.id === 'flare'), stage: 'offer' };
  const r = applyEventChoice(game, 'flare_ride');
  assert.equal(r.ok, true);
  assert.equal(game.mode, 'over');
  assert.equal(game.endReason, 'lost');
  assert.equal(game.log.filter((e) => e.text.includes('The Farlight is lost.')).length, 1);
  assert.equal(game.log.some((e) => e.text.startsWith('Encounter:')), false);
});

test('events: unaffordable choices are disabled at creation and refused if taken', () => {
  const game = createGame(1);
  game.credits = 10;
  game.fuel = 2;
  const raider = annotateEventChoices(game, EVENTS.find((e) => e.id === 'raider'));
  const pay = raider.choices.find((c) => c.effect === 'raider_pay');
  assert.equal(pay.disabled, true);
  assert.match(pay.disabledReason, /40/);
  assert.equal(raider.choices.find((c) => c.effect === 'raider_run').disabled, false);
  const flare = annotateEventChoices(game, EVENTS.find((e) => e.id === 'flare'));
  const shelter = flare.choices.find((c) => c.effect === 'flare_shelter');
  assert.equal(shelter.disabled, true);
  assert.match(shelter.disabledReason, /4 fuel/);
  // Affordable: nothing disabled.
  game.credits = 100;
  game.fuel = 50;
  const rich = annotateEventChoices(game, EVENTS.find((e) => e.id === 'raider'));
  assert.equal(rich.choices.every((c) => c.disabled === false), true);
  assert.equal(rich.choices.every((c) => c.disabledReason === ''), true);
  // The shared EVENTS table is never mutated by annotation.
  assert.equal(EVENTS.find((e) => e.id === 'raider').choices[0].disabled, undefined);
  // A disabled choice cannot be forced through applyEventChoice.
  game.mode = 'event';
  game.credits = 10;
  game.event = { def: annotateEventChoices(game, EVENTS.find((e) => e.id === 'raider')), stage: 'offer' };
  const hullBefore = game.hull;
  assert.equal(applyEventChoice(game, 'raider_pay').ok, false);
  assert.equal(game.hull, hullBefore);
  assert.equal(game.credits, 10);
  assert.notEqual(game.event, null);
});

test('surface: Q aborts the run early, keeps samples, never wakes the beacon', () => {
  const game = createGame(1);
  const planet = game.galaxy.systems[0].planets[0];
  startSurface(game, planet);
  const s = game.surface;
  // Pin the nodes (see the P0-9 test): two nodes spawned within
  // collection range would make one teleport collect two samples and
  // break the collected === 1 assertion below.
  const spots = [[220, 180], [420, 180], [620, 180], [820, 180]];
  s.nodes.forEach((n, i) => { n.x = spots[i][0]; n.y = spots[i][1]; });
  s.rover.x = s.nodes[0].x;
  s.rover.y = s.nodes[0].y;
  updateSurface(game, 0.05, {});
  assert.equal(s.collected, 1);
  const dataBefore = game.data;
  assert.ok(dataBefore > 0);
  const r = abortSurface(game);
  assert.equal(r.ok, true);
  assert.equal(game.mode, 'flight');
  assert.equal(game.surface, null);
  assert.equal(game.data, dataBefore);
  assert.equal(game.sol, 1.5);
  assert.equal(planet.sites.some((x) => x.surveyed), false);
  // Aborting on the beacon planet does not win the game.
  const game2 = createGame(1);
  game2.fragments = 3;
  const hidden = game2.galaxy.systems[12];
  hidden.charted = true;
  game2.currentSystem = hidden;
  const beaconPlanet = hidden.planets[1];
  startSurface(game2, beaconPlanet);
  assert.equal(game2.surface.site.beacon, true);
  abortSurface(game2);
  assert.equal(game2.mode, 'flight');
  assert.equal(game2.endReason, null);
});

test('stranded: fuel 0 with no way to make more flags stranded, with an out', () => {
  const game = createGame(1);
  game.fuel = 0;
  game.helium3 = 0;
  game.credits = 0;
  game.data = 0;
  assert.equal(isStranded(game), true);
  assert.equal(refreshStranded(game), true);
  assert.equal(game.stranded, true);
  assert.match(game.message, /STRANDED/);
  // Helium to refine is a way out.
  game.helium3 = 5;
  assert.equal(isStranded(game), false);
  game.helium3 = 0;
  // Credits to synthesize are a way out.
  game.credits = 40;
  assert.equal(isStranded(game), false);
  game.credits = 0;
  // At the station, 12 credits buys fuel; 10 data sells for the fare.
  game.credits = 12;
  assert.equal(isStranded(game), false);
  game.credits = 0;
  game.data = 10;
  assert.equal(isStranded(game), false);
  game.data = 0;
  // Fuel below the cheapest warp is stranded too: the cheapest warp costs
  // 8, so 1–7 fuel can never be spent on a warp.
  game.fuel = 1;
  assert.equal(isStranded(game), true);
  // Exactly the cheapest warp cost buys a way out.
  game.fuel = minWarpCost(game);
  assert.equal(isStranded(game), false);
});

// Audit P1-1: fuel 2 with no helium, no credits and no data is stranded —
// the cheapest warp costs 8, so the 2 fuel is unspendable and the STRANDED
// banner / recovery hint must fire.
test('stranded: fuel 2 with no way to make more flags stranded', () => {
  const game = createGame(1);
  game.fuel = 2;
  game.helium3 = 0;
  game.credits = 0;
  game.data = 0;
  assert.equal(isStranded(game), true);
  assert.equal(refreshStranded(game), true);
  assert.equal(game.stranded, true);
  assert.match(game.message, /STRANDED/);
});

test('surface: a completed sample run logs "Rover back aboard" exactly once', () => {
  const game = createGame(1);
  const planet = game.galaxy.systems[0].planets[0];
  let guard = 0;
  while (planet.sites.some((s) => !s.surveyed) && guard++ < 8) surveySite(game, planet);
  startSurface(game, planet);
  const s = game.surface;
  // Nodes spawn with unseeded Math.random and can land next to the
  // lander: collecting the 3rd sample while standing on such a node
  // finishes the run during the collection loop (correct behaviour —
  // the rover is already home), which broke the before+1 count below.
  // Pin the three sample nodes far from the lander so the test is
  // deterministic; the return leg is what this test measures.
  const spots = [[220, 180], [420, 180], [620, 180]];
  s.nodes.slice(0, 3).forEach((n, i) => { n.x = spots[i][0]; n.y = spots[i][1]; });
  for (const node of s.nodes.slice(0, 3)) {
    s.rover.x = node.x;
    s.rover.y = node.y;
    updateSurface(game, 0.05, {});
  }
  const before = game.log.filter((e) => e.text.includes('Rover back aboard')).length;
  s.rover.x = s.lander.x;
  s.rover.y = s.lander.y;
  updateSurface(game, 0.05, {});
  assert.equal(game.mode, 'flight');
  assert.equal(game.log.filter((e) => e.text.includes('Rover back aboard')).length, before + 1);
});

test('collisions: planet and star toasts name the cause, not a landing or flare', () => {
  const game = createGame(1);
  game.mode = 'flight';
  const planet = game.currentSystem.planets[0];
  game.ship.x = planet.x;
  game.ship.y = planet.y;
  updateFlight(game, 0.05, {});
  assert.match(game.message, new RegExp(`Collision with ${planet.name}`));
  const game2 = createGame(1);
  game2.mode = 'flight';
  game2.ship.x = 0;
  game2.ship.y = 0;
  updateFlight(game2, 0.05, {});
  assert.match(game2.message, /Flew into the star/);
});

test('cargo: the bay caps physical cargo; the upgrade raises the cap', () => {
  const game = createGame(1);
  assert.equal(cargoMax(game), TUNE.cargoStart);
  assert.equal(stowCargo(game, 'alloys', 5), 5);
  assert.equal(game.alloys, 5);
  assert.equal(cargoUsed(game), 5);
  // Only 7 slots left: a 10-unit stow fits 7.
  assert.equal(stowCargo(game, 'helium3', 10), 7);
  assert.equal(game.helium3, 7);
  assert.equal(stowCargo(game, 'crystals', 1), 0);
  // A survey into a full bay gains nothing and says so.
  const planet = game.galaxy.systems[0].planets[0];
  planet.sites.forEach((s) => { s.surveyed = true; });
  planet.sites.push({ id: 't', kind: 'mine', label: 'Mineral deposit', angle: 0, yield: 2, surveyed: false });
  const alloysBefore = game.alloys;
  const r = surveySite(game, planet);
  assert.equal(r.ok, true);
  assert.match(r.gained, /cargo bay full/);
  assert.equal(game.alloys, alloysBefore);
  // Cargo Bay +8 frees the survey: the next mine pays out.
  game.credits = 1000;
  assert.equal(buyAtStation(game, 'cargo').ok, true);
  assert.equal(cargoMax(game), TUNE.cargoStart + 8);
  planet.sites.push({ id: 't2', kind: 'mine', label: 'Mineral deposit', angle: 0, yield: 2, surveyed: false });
  surveySite(game, planet);
  assert.ok(game.alloys > alloysBefore);
});

test('station: alloys and crystals sell, and both count in the score', () => {
  const game = createGame(1);
  game.credits = 0;
  game.alloys = 5;
  assert.equal(buyAtStation(game, 'sell-alloys').ok, true);
  assert.equal(game.alloys, 0);
  assert.equal(game.credits, 25);
  game.alloys = 4;
  assert.equal(buyAtStation(game, 'sell-alloys').ok, false);
  game.crystals = 3;
  assert.equal(buyAtStation(game, 'sell-crystals').ok, true);
  assert.equal(game.crystals, 0);
  assert.equal(game.credits, 25 + 24);
  game.crystals = 2;
  assert.equal(buyAtStation(game, 'sell-crystals').ok, false);
  // Scoring: 5 alloys x1 + 3 crystals x2 = 11 on top of home system + credits.
  const game2 = createGame(1);
  game2.alloys = 5;
  game2.crystals = 3;
  assert.equal(computeScore(game2), 100 + 11 + 120);
});

test('world: a fragment is not always the last site on its planet', () => {
  let nonLast = 0;
  let beaconNonLast = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const g = generateGalaxy(seed);
    for (const i of g.fragmentSystems) {
      const host = g.systems[i].planets.find((p) => p.sites.some((s) => s.fragment));
      const idx = host.sites.findIndex((s) => s.fragment);
      if (idx < host.sites.length - 1) nonLast++;
    }
    const bp = g.systems[12].planets[1];
    const bIdx = bp.sites.findIndex((s) => s.beacon);
    if (bIdx < bp.sites.length - 1) beaconNonLast++;
  }
  assert.ok(nonLast > 0, 'some seed puts a fragment before the last site');
  assert.ok(beaconNonLast > 0, 'some seed puts the beacon before the last site');
});

// Audit P1-3: no planet ever holds two sites of the same kind, so two
// surveys on one planet can never log identical lines.
test('world: site kinds are unique within each planet', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const g = generateGalaxy(seed);
    for (const sys of g.systems) {
      for (const p of sys.planets) {
        const kinds = p.sites.map((s) => s.kind);
        assert.equal(new Set(kinds).size, kinds.length,
          `seed ${seed} ${sys.name} ${p.name} repeats a site kind: ${kinds.join(',')}`);
      }
    }
  }
});

test('rover: power 70 with a 14/s storm drains out when the rover lingers', () => {
  assert.equal(TUNE.roverPowerMax, 70);
  const game = createGame(1);
  startSurface(game, game.galaxy.systems[0].planets[0]);
  const s = game.surface;
  let steps = 0;
  while (game.mode === 'surface' && steps < 120) {
    // Linger inside a storm cell (re-centre each tick: storms drift).
    s.rover.x = s.storms[0].x;
    s.rover.y = s.storms[0].y;
    updateSurface(game, 0.1, {});
    steps++;
  }
  assert.equal(game.mode, 'flight');
  assert.ok(steps < 120, `rover drained in ${steps} ticks`);
  assert.equal(game.surface, null);
});

test('landing: updateFlight keeps the F target on the game', () => {
  const game = createGame(1);
  game.mode = 'flight';
  const planet = game.currentSystem.planets[0];
  game.ship.x = planet.x;
  game.ship.y = planet.y;
  updateFlight(game, 0.05, {});
  assert.equal(game.landingTarget, planet.name);
  // Far from every planet: no target.
  game.ship.x = 850;
  game.ship.y = 0;
  game.ship.vx = 0;
  game.ship.vy = 0;
  updateFlight(game, 0.05, {});
  assert.equal(game.landingTarget, null);
});

test('surface: a supply cache pays credits but never counts as a sample', () => {
  const game = createGame(1);
  const planet = game.galaxy.systems[0].planets[0];
  startSurface(game, planet);
  const s = game.surface;
  assert.equal(s.nodes.filter((n) => n.kind === 'sample').length, 3);
  assert.equal(s.nodes.filter((n) => n.kind === 'cache').length, 1);
  // Same unseeded-placement hazard as the P0-9 test: pin every node to a
  // fixed spot far from the others and from the lander, so each teleport
  // collects exactly one node and the lander return cannot sweep up a
  // stray sample on the way in.
  const spots = [[220, 180], [420, 180], [620, 180], [820, 180]];
  s.nodes.forEach((n, i) => { n.x = spots[i][0]; n.y = spots[i][1]; });
  const cache = s.nodes.find((n) => n.kind === 'cache');
  const creditsBefore = game.credits;
  s.rover.x = cache.x;
  s.rover.y = cache.y;
  updateSurface(game, 0.05, {});
  assert.equal(s.collected, 0);
  assert.ok(game.credits > creditsBefore);
  // Two samples + the cache: still 2/3, and the lander does not finish it.
  const samples = s.nodes.filter((n) => n.kind === 'sample');
  for (const node of samples.slice(0, 2)) {
    s.rover.x = node.x;
    s.rover.y = node.y;
    updateSurface(game, 0.05, {});
  }
  assert.equal(s.collected, 2);
  s.rover.x = s.lander.x;
  s.rover.y = s.lander.y;
  updateSurface(game, 0.05, {});
  assert.equal(game.mode, 'surface');
  // Third sample: now the run can finish.
  s.rover.x = samples[2].x;
  s.rover.y = samples[2].y;
  updateSurface(game, 0.05, {});
  assert.equal(s.collected, 3);
  s.rover.x = s.lander.x;
  s.rover.y = s.lander.y;
  updateSurface(game, 0.05, {});
  assert.equal(game.mode, 'flight');
});

test('outpost logs: first visit writes a log naming the next fragment, once only', () => {
  assert.equal(OUTPOST_LOGS.length, 12);
  for (const line of OUTPOST_LOGS) {
    assert.ok(line.replace('{next}', 'The Ember Heart').length <= 90, line);
  }
  // Tripwire for the log panel's 228 px cut (12px text): every line was
  // measured in Chrome at ≤218 px with the longest name substituted; a
  // line over 40 chars is long enough to risk the cut again.
  for (const line of OUTPOST_LOGS) {
    assert.ok(line.replace('{next}', 'The Ember Heart').length <= 40, line);
  }
  const game = createGame(1);
  const sys = game.galaxy.systems[1];
  const line = revealOutpostLog(game, sys);
  assert.match(line, /Tessell|Nerys|Sable|The Ember Heart/);
  assert.equal(game.log[0].text, line);
  assert.deepEqual(game.flags.logsSeen, [1]);
  assert.equal(revealOutpostLog(game, sys), null);
  assert.equal(game.flags.logsSeen.length, 1);
  // The hidden system has no outpost log.
  assert.equal(revealOutpostLog(game, game.galaxy.systems[12]), null);
  // The win screen carries the logs' last line.
  const game2 = createGame(1);
  endGame(game2, 'beacon');
  assert.equal(game2.winSubtitle, OUTPOST_LOGS[11]);
  assert.equal(game2.log[0].text, OUTPOST_LOGS[11]);
});

test('outpost logs: the finale line is logged exactly once when the win follows a visit to Umbra', () => {
  const game = createGame(1);
  // Visit system 11 first: its outpost log IS the finale line.
  const line = revealOutpostLog(game, game.galaxy.systems[11]);
  assert.equal(line, OUTPOST_LOGS[11]);
  assert.equal(game.log.filter((e) => e.text === OUTPOST_LOGS[11]).length, 1);
  // Winning must not log it a second time.
  endGame(game, 'beacon');
  assert.equal(game.mode, 'win');
  assert.equal(game.winSubtitle, OUTPOST_LOGS[11]);
  assert.equal(game.log.filter((e) => e.text === OUTPOST_LOGS[11]).length, 1);
});

test('heart countdown: sol 50 and sol 55 each write one log line', () => {
  const game = createGame(1);
  game.sol = 49;
  checkHeartCountdown(game);
  assert.equal(game.log.some((e) => e.text.includes('The Heart')), false);
  game.sol = 50;
  checkHeartCountdown(game);
  assert.equal(game.log.filter((e) => e.text.includes('The Heart stirs')).length, 1);
  checkHeartCountdown(game);
  assert.equal(game.log.filter((e) => e.text.includes('The Heart stirs')).length, 1);
  game.sol = 55;
  checkHeartCountdown(game);
  assert.equal(game.log.filter((e) => e.text.includes('The Heart wakes in 5 sol')).length, 1);
});

test('chartRoute: returns the full route shape the chart hover needs', () => {
  const game = createGame(1);
  const far = game.galaxy.systems[5];
  const route = chartRoute(game, far);
  for (const key of ['cost', 'fuelAfter', 'returnCost', 'canReturn']) {
    assert.ok(key in route, `missing ${key}`);
  }
  assert.equal(typeof route.cost, 'number');
  assert.equal(typeof route.fuelAfter, 'number');
  assert.equal(typeof route.returnCost, 'number');
  assert.equal(typeof route.canReturn, 'boolean');
  assert.equal(route.cost, warpCost(game.currentSystem, far));
});

test('refine: R with no helium falls back to emergency synthesis', () => {
  const game = createGame(1);
  game.helium3 = 0;
  game.credits = 100;
  game.fuel = 10;
  const r = refineFuel(game);
  assert.equal(r.ok, true);
  assert.equal(game.fuel, 30);
  assert.equal(game.credits, 60);
});

test('slingshot: a tangential flyby inside the ring boosts and refunds fuel', () => {
  const game = createGame(1);
  const planet = game.currentSystem.planets[0];
  // Park 60 px off the planet's +x edge, moving straight along the tangent
  // at 120 px/s — above the 100 px/s floor for a deliberate fast flyby.
  game.ship.x = planet.x + planet.radius + 60;
  game.ship.y = planet.y;
  game.ship.vx = 0;
  game.ship.vy = 120;
  game.fuel = 50;
  const r = slingshotAssist(game, planet);
  assert.equal(r.ok, true, 'tangential flyby triggers');
  assert.equal(r.saved, 18, 'full fuel refund');
  assert.equal(game.fuel, 68, 'fuel is refunded, not just promised');
  assert.equal(Math.hypot(game.ship.vx, game.ship.vy), 170, 'speed gains the boost');
  assert.equal(game.ship.vx, 0, 'boost is purely tangential — no radial kick');
  assert.ok(game.slingshotCooldown > 0, 'cooldown starts');
  assert.equal(game.message, 'SLINGSHOT! +18 fuel saved');
  assert.equal(game.slingshotTrail.length, 8, 'golden trail is seeded');
});

test('slingshot: cooldown blocks a second trigger, steep dives refuse, speed is capped', () => {
  const game = createGame(1);
  const planet = game.currentSystem.planets[0];
  game.ship.x = planet.x + planet.radius + 60;
  game.ship.y = planet.y;
  game.ship.vx = 0;
  game.ship.vy = 120;
  game.fuel = 50;
  assert.equal(slingshotAssist(game, planet).ok, true, 'first flyby triggers');
  assert.equal(slingshotAssist(game, planet).ok, false, 'cooldown blocks the immediate re-trigger');
  // A head-on dive at the planet is 90° off the tangent: no assist.
  game.slingshotCooldown = 0;
  game.ship.vx = -120;
  game.ship.vy = 0;
  assert.equal(slingshotAssist(game, planet).ok, false, 'steep dive refuses');
  // Entering at 400, the boost still lands under the absolute cap.
  game.slingshotCooldown = 0;
  game.ship.vx = 0;
  game.ship.vy = 400;
  assert.equal(slingshotAssist(game, planet).ok, true, 'fast flyby triggers');
  assert.ok(
    Math.hypot(game.ship.vx, game.ship.vy) <= SLINGSHOT.maxSpeed,
    `boosted speed stays under the ${SLINGSHOT.maxSpeed} cap`,
  );
  // Too slow to borrow anything: no assist, no refund, no cooldown.
  game.slingshotCooldown = 0;
  game.ship.vx = 0;
  game.ship.vy = 20;
  const fuelBefore = game.fuel;
  assert.equal(slingshotAssist(game, planet).ok, false, 'a crawl refuses');
  assert.equal(game.fuel, fuelBefore, 'no refund without a trigger');
  // Routine drift speed (60) is below the 100 floor too: the assist only
  // fires on a deliberate fast flyby, not on an ordinary approach.
  game.ship.vx = 0;
  game.ship.vy = 60;
  assert.equal(slingshotAssist(game, planet).ok, false, 'a 60 px/s drift refuses');
  assert.equal(game.fuel, fuelBefore, 'no refund for a slow approach');
});
