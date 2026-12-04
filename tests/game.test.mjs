// Farlight unit + playtest coverage (Node's built-in test runner).
// Run: node --test tests/game.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateGalaxy, warpCost, countCharted, countDiscoveries, sitesRemaining, updateOrbits } from '../game/src/world.js';
import {
  createGame, canWarp, startWarp, finishWarp, surveySite, refineFuel,
  damageHull, computeScore, startSurface, updateSurface, finishSurface,
  buyAtStation, applyEventChoice, endGame, checkEnd, updateFlight,
  maxSpeed, scanRange, cargoMax,
} from '../game/src/sim.js';
import { GAME, TUNE } from '../game/src/config.js';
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
  assert.equal(refineFuel(game).ok, false); // no helium
  game.helium3 = 5;
  game.fuel = 90;
  assert.equal(refineFuel(game).ok, true);
  assert.equal(game.helium3, 0);
  assert.equal(game.fuel, 100); // capped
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
  checkEnd(game);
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
