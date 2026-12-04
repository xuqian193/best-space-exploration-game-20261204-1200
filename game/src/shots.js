// Screenshot staging: puts the real simulation into a photogenic state for
// each shot, using only the game's own functions (warp, survey, land). The
// staged state is reachable through normal play; staging just fast-forwards
// to it. Math.random is seeded during staging so shots are reproducible.
import { createGame, startWarp, finishWarp, surveySite, startSurface, updateSurface, endGame, addLog } from './sim.js';
import { mulberry32 } from './random.js';

function withSeededRandom(seed, fn) {
  const real = Math.random;
  Math.random = mulberry32(seed);
  try {
    return fn();
  } finally {
    Math.random = real;
  }
}

function warpTo(game, system) {
  game.fuel = 100;
  startWarp(game, system);
  game.warpAnim = 0;
  finishWarp(game);
}

function surveyPlanetFully(game, planet) {
  let guard = 0;
  while (planet.sites.some((s) => !s.surveyed) && guard++ < 8) {
    surveySite(game, planet);
  }
}

function surveyUntilFragment(game, planet) {
  const before = game.fragments;
  let guard = 0;
  while (game.fragments === before && guard++ < 8) {
    const r = surveySite(game, planet);
    if (!r.ok) break;
  }
}

// Stage the game for a named shot. Returns the game.
export function stageShot(shot, seed = 1) {
  return withSeededRandom(seed, () => {
    const game = createGame(seed);
    game.muted = true;
    if (shot === 'title' || !shot) {
      game.mode = 'title';
      return game;
    }
    if (shot === 'flight') {
      game.mode = 'chart';
      const target = game.galaxy.systems[1]; // Voss
      warpTo(game, target);
      // Survey two sites for real so the log and resources read live.
      const planet = target.planets[0];
      surveySite(game, planet);
      surveySite(game, planet);
      // Park the ship just outside the next planet, in scan range.
      const p2 = target.planets[1];
      game.ship.x = p2.x + p2.radius + 120;
      game.ship.y = p2.y - 40;
      game.ship.vx = 0;
      game.ship.vy = 0;
      game.ship.angle = Math.atan2(p2.y - game.ship.y, p2.x - game.ship.x);
      game.camera.x = game.ship.x;
      game.camera.y = game.ship.y;
      addLog(game, 'Surveyed Mineral deposit on ' + planet.name + '.');
      game.mode = 'flight';
      return game;
    }
    if (shot === 'surface') {
      game.mode = 'chart';
      const target = game.galaxy.systems[2]; // Kestrel Deep
      warpTo(game, target);
      // Land on the planet with the most sites (a landing needs an
      // unsurveyed site, so do not survey anything first).
      const planet = target.planets.reduce((best, p) => (p.sites.length > best.sites.length ? p : best), target.planets[0]);
      const started = startSurface(game, planet);
      if (!started.ok) return game;
      // Drive the rover onto two nodes for real (proximity collection).
      const s = game.surface;
      for (let i = 0; i < 2; i++) {
        const node = s.nodes[i];
        s.rover.x = node.x;
        s.rover.y = node.y;
        s.rover.vx = 0;
        s.rover.vy = 0;
        updateSurface(game, 0.05, {});
      }
      // Park the rover mid-field, heading for the third sample.
      const third = s.nodes[2];
      s.rover.x = (s.rover.x + third.x) / 2;
      s.rover.y = (s.rover.y + third.y) / 2;
      s.rover.angle = Math.atan2(third.y - s.rover.y, third.x - s.rover.x);
      game.mode = 'surface';
      return game;
    }
    if (shot === 'beacon') {
      // Play a real mini-expedition: chart systems, recover all 3 fragments,
      // then warp to the Ember Heart and wake the beacon.
      game.mode = 'chart';
      for (const idx of [1, 4, 7, 10]) {
        const sys = game.galaxy.systems[idx];
        warpTo(game, sys);
        const host = sys.planets.find((p) => p.sites.some((s) => s.fragment));
        if (host) surveyUntilFragment(game, host);
        else surveyPlanetFully(game, sys.planets[0]);
      }
      const hidden = game.galaxy.systems[12];
      warpTo(game, hidden);
      const beaconPlanet = hidden.planets[1];
      surveyPlanetFully(game, beaconPlanet);
      // surveyPlanetFully ends the game via the beacon site; if the beacon
      // site was already covered by the loop, end it explicitly.
      if (game.mode !== 'win') endGame(game, 'beacon');
      return game;
    }
    game.mode = 'title';
    return game;
  });
}
