// Screenshot staging: puts the real simulation into a photogenic state for
// each shot, using only the game's own functions (warp, survey, land). The
// staged state is reachable through normal play; staging just fast-forwards
// to it. Math.random is seeded during staging so shots are reproducible.
import { createGame, startWarp, finishWarp, surveySite, startSurface, updateSurface, endGame, addLog, applyEventChoice, slingshotAssist } from './sim.js';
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
  if (system === game.currentSystem) { game.fuel = 100; return; }
  game.fuel = 100;
  startWarp(game, system);
  game.warpAnim = 0;
  finishWarp(game);
  // A warp can throw a random encounter: resolve it at once with its first
  // choice, as a player would, so staging never leaves an open event behind.
  if (game.event) applyEventChoice(game, game.event.def.choices[0].effect);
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
      const target = game.galaxy.systems[6]; // Caldera: 3 planets, red dwarf
      warpTo(game, target);
      // Survey for real so the log and resources read live: the first
      // two planets fully, the third only once — its remaining sites stay
      // unsurveyed, so the prompt still offers a survey and a landing.
      surveyPlanetFully(game, target.planets[0]);
      surveyPlanetFully(game, target.planets[1]);
      surveySite(game, target.planets[2]);
      // Slingshot staging: park inside the third planet's gravity ring on
      // its starward side, moving along the tangent, and fire the real
      // slingshotAssist — so the toast, the golden trail and the fuel
      // refund are live state, not drawn-on props. The star, the other
      // planets and the asteroid field stay in frame, and the third planet
      // (sites still unsurveyed) is in scan range, so the survey prompt
      // and scan beam show. Fuel is set to 60 first so the +18 refund
      // reads in full. The assist's flash timer is stretched to 3 s so
      // the golden trail survives the ~2.2 s the screenshot runner waits
      // before capturing (the 3 s toast survives on its own).
      const p3 = target.planets[2];
      const pr = Math.hypot(p3.x, p3.y) || 1;
      const rx = -(p3.x / pr);
      const ry = -(p3.y / pr);
      const tx = -ry;
      const ty = rx;
      game.ship.x = p3.x + rx * (p3.radius + 60);
      game.ship.y = p3.y + ry * (p3.radius + 60);
      // 120 px/s along the tangent: above the 100 px/s slingshot floor,
      // so the real assist fires (a 50 px/s drift no longer qualifies).
      game.ship.vx = tx * 120;
      game.ship.vy = ty * 120;
      game.ship.angle = Math.atan2(game.ship.vy, game.ship.vx);
      game.fuel = 60;
      slingshotAssist(game, p3);
      game.slingshotFlashT = 3;
      game.camera.x = game.ship.x;
      game.camera.y = game.ship.y;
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
      // Park the rover close to the third sample, heading for it: rover
      // and target node read as one composition even at thumbnail size.
      const third = s.nodes[2];
      s.rover.x = s.rover.x + (third.x - s.rover.x) * 0.75;
      s.rover.y = s.rover.y + (third.y - s.rover.y) * 0.75;
      s.rover.angle = Math.atan2(third.y - s.rover.y, third.x - s.rover.x);
      game.mode = 'surface';
      return game;
    }
    if (shot === 'beacon') {
      // Play a real full expedition: open with a landing (3 samples, back
      // to the lander), meet a real encounter, chart all 12 systems and
      // recover all 3 fragments, then warp to the Ember Heart and wake
      // the beacon. The win screen's report is the real expedition's.
      game.mode = 'chart';
      warpTo(game, game.galaxy.systems[1]); // Voss
      const gale = game.galaxy.systems[1].planets[0];
      if (startSurface(game, gale).ok) {
        const s = game.surface;
        for (let i = 0; i < 3; i++) {
          const node = s.nodes[i];
          s.rover.x = node.x;
          s.rover.y = node.y;
          s.rover.vx = 0;
          s.rover.vy = 0;
          updateSurface(game, 0.05, {});
        }
        s.rover.x = s.lander.x;
        s.rover.y = s.lander.y;
        updateSurface(game, 0.05, {});
      }
      game.mode = 'chart';
      // Hunt one real encounter (warp Voss <-> Kestrel Deep until one
      // fires; warpTo resolves it with its first choice).
      let hunts = 0;
      while (game.stats.events < 1 && hunts++ < 14) {
        const tgt = game.currentSystem === game.galaxy.systems[1]
          ? game.galaxy.systems[2]
          : game.galaxy.systems[1];
        warpTo(game, tgt);
      }
      // Chart the whole Reach: every system; fragment hosts until the
      // fragment, other systems' first planet fully.
      for (let idx = 0; idx < 12; idx++) {
        const sys = game.galaxy.systems[idx];
        warpTo(game, sys);
        const host = sys.planets.find((p) => p.sites.some((x) => x.fragment));
        if (host) surveyUntilFragment(game, host);
        else surveyPlanetFully(game, sys.planets[0]);
      }
      const hidden = game.galaxy.systems[12];
      warpTo(game, hidden);
      const beaconPlanet = hidden.planets[1];
      // Orbit scans locate the beacon but never wake it: survey until the
      // scan finds it, then stop — re-scanning would only repeat the
      // locate log and inflate surveys/sol. Then land the rover for real:
      // selectLandingSite picks the beacon, the run collects 3 samples,
      // and finishSurface wakes the beacon and wins. No forced endGame.
      let guard = 0;
      while (!game.beaconLocated && guard++ < 8) surveySite(game, beaconPlanet);
      if (startSurface(game, beaconPlanet).ok) {
        const s = game.surface;
        for (let i = 0; i < 3; i++) {
          const node = s.nodes[i];
          s.rover.x = node.x;
          s.rover.y = node.y;
          s.rover.vx = 0;
          s.rover.vy = 0;
          updateSurface(game, 0.05, {});
        }
        s.rover.x = s.lander.x;
        s.rover.y = s.lander.y;
        updateSurface(game, 0.05, {});
      }
      // finishSurface ends the game via the beacon site when the rover run
      // completes; only fall back if something left the run unfinished.
      if (game.mode !== 'win') endGame(game, 'beacon');
      return game;
    }
    game.mode = 'title';
    return game;
  });
}
