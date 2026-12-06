// Galaxy generation for the Ember Reach: systems, stars, planets, survey
// sites and the hidden system. Pure data, no DOM or canvas: fully testable
// from Node. Deterministic for a given seed.
import {
  GAME, TUNE, STAR_TYPES, PLANET_KINDS, SITE_KINDS,
  SYSTEM_NAMES, HIDDEN_SYSTEM_NAME, PLANET_NAME_BITS,
} from './config.js';
import { makeRng, clamp } from './random.js';

const CHART_W = 1120;
const CHART_H = 560;

// Which systems hold a beacon fragment anomaly (spread across the Reach).
const FRAGMENT_SYSTEMS = [4, 7, 10]; // 0-based: Tessell, Nerys, Sable

function makePlanet(rng, systemIndex, planetIndex) {
  const kindKeys = Object.keys(PLANET_KINDS);
  const kind = rng.pick(kindKeys);
  const info = PLANET_KINDS[kind];
  const orbitRadius = 120 + planetIndex * rng.range(95, 130) + rng.range(0, 40);
  const orbitSpeed = rng.range(0.02, 0.07) * (rng.chance(0.5) ? 1 : -1);
  const angle = rng.range(0, Math.PI * 2);
  const radius = kind === 'gas' ? rng.range(30, 44) : rng.range(13, 26);
  const name = `${rng.pick(PLANET_NAME_BITS)} ${['I', 'II', 'III', 'IV', 'V'][planetIndex] || 'VI'}`;
  const siteCount = rng.int(1, 3);
  const sites = [];
  const siteKinds = Object.keys(SITE_KINDS).filter((k) => k !== 'anomaly');
  // One kind per planet: kinds are picked without replacement, so two
  // sites on the same planet can never log identical survey lines
  // ("Surveyed Derelict ship on Ash II." twice). Five kinds for at most
  // three sites, so the pool never runs dry; the fallback only guards
  // against a future siteCount above the kind count.
  const usedKinds = new Set();
  for (let s = 0; s < siteCount; s++) {
    const remaining = siteKinds.filter((k) => !usedKinds.has(k));
    const sk = rng.pick(remaining.length ? remaining : siteKinds);
    usedKinds.add(sk);
    sites.push({
      id: `s${systemIndex}p${planetIndex}w${s}`,
      kind: sk,
      label: SITE_KINDS[sk].label,
      // Site position on the planet surface, in degrees around it.
      angle: rng.range(0, Math.PI * 2),
      yield: sk === 'cache' ? rng.int(25, 60) : rng.int(2, 4),
      surveyed: false,
    });
  }
  return {
    id: `p${systemIndex}-${planetIndex}`,
    name,
    kind,
    color: info.color,
    dark: info.dark,
    res: info.res,
    orbitRadius,
    orbitSpeed,
    angle,
    radius,
    sites,
    surveyed: false,
    // Runtime-only fields (not part of generation): x, y are system-local,
    // relative to the star at (0, 0); set by updateOrbits.
    x: Math.cos(angle) * orbitRadius,
    y: Math.sin(angle) * orbitRadius,
  };
}

function makeSystem(rng, index) {
  // Chart positions: spread across the chart with a minimum separation so
  // nodes never overlap; retries keep it simple and deterministic.
  let x = 0;
  let y = 0;
  for (let attempt = 0; attempt < 200; attempt++) {
    x = 60 + rng.range(0, CHART_W - 120);
    y = 60 + rng.range(0, CHART_H - 120);
    // Home system Hearthgate sits near the left edge.
    if (index === 0) { x = 70 + rng.range(0, 40); y = CHART_H / 2 + rng.range(-60, 60); break; }
    let ok = true;
    for (const other of makeSystem._placed) {
      if (Math.hypot(other.x - x, other.y - y) < 150) { ok = false; break; }
    }
    if (ok) break;
  }
  makeSystem._placed.push({ x, y });
  const star = rng.pick(STAR_TYPES);
  const planetCount = rng.int(2, 4);
  const planets = [];
  for (let p = 0; p < planetCount; p++) planets.push(makePlanet(rng, index, p));
  // One anomaly site hides a beacon fragment in three chosen systems.
  // It is spliced in at a random position, not pushed last: the fragment
  // can be the first site a survey finds, so discovering the signal
  // changes the next move instead of adding a queue to stand in.
  if (FRAGMENT_SYSTEMS.includes(index)) {
    const host = rng.pick(planets);
    host.sites.splice(rng.int(0, host.sites.length), 0, {
      id: `frag-${index}`,
      kind: 'anomaly',
      label: SITE_KINDS.anomaly.label,
      angle: rng.range(0, Math.PI * 2),
      yield: 1,
      surveyed: false,
      fragment: true,
    });
  }
  return {
    id: `sys-${index}`,
    index,
    name: SYSTEM_NAMES[index],
    x,
    y,
    star,
    planets,
    charted: index === 0, // home system starts charted
    visited: index === 0,
    hasStation: index === 0,
    hidden: false,
  };
}
makeSystem._placed = [];

function makeHiddenSystem(rng) {
  const star = { cls: 'M', color: '#ff7a3c', glow: '#ff4d00', name: 'ember giant' };
  const planets = [];
  for (let p = 0; p < 3; p++) {
    const planet = makePlanet(rng, 12, p);
    planet.kind = p === 1 ? 'crystal' : planet.kind;
    planet.color = PLANET_KINDS[planet.kind].color;
    planet.dark = PLANET_KINDS[planet.kind].dark;
    planet.res = PLANET_KINDS[planet.kind].res;
    planets.push(planet);
  }
  // The beacon itself sits at the heart system's middle planet, at a
  // random position in its site list like every other anomaly.
  planets[1].sites.splice(rng.int(0, planets[1].sites.length), 0, {
    id: 'beacon',
    kind: 'anomaly',
    label: 'The Ancient Beacon',
    angle: 0,
    yield: 1,
    surveyed: false,
    beacon: true,
  });
  return {
    id: 'sys-12',
    index: 12,
    name: HIDDEN_SYSTEM_NAME,
    x: CHART_W / 2,
    y: CHART_H / 2,
    star,
    planets,
    charted: false,
    visited: false,
    hasStation: false,
    hidden: true,
  };
}

// Build the whole galaxy for a seed. Returns a fresh object every call.
export function generateGalaxy(seed) {
  const rng = makeRng(seed);
  makeSystem._placed = [];
  const systems = [];
  for (let i = 0; i < GAME.systemsTotal - 1; i++) systems.push(makeSystem(rng, i));
  systems.push(makeHiddenSystem(rng));
  // Starfield: three parallax layers of fixed stars (screen space).
  const stars = [];
  for (let layer = 0; layer < 3; layer++) {
    for (let i = 0; i < 70 - layer * 15; i++) {
      stars.push({
        x: rng.range(0, GAME.width),
        y: rng.range(0, GAME.height),
        r: rng.range(0.5, 1.6 - layer * 0.3),
        tw: rng.range(0, Math.PI * 2),
        layer,
      });
    }
  }
  return { seed, systems, stars, fragmentSystems: FRAGMENT_SYSTEMS.slice() };
}

// Warp fuel cost between two chart points.
export function warpCost(from, to) {
  const d = Math.hypot(to.x - from.x, to.y - from.y);
  return Math.max(TUNE.warpMinFuel, Math.ceil((d / 100) * TUNE.warpFuelPerUnit));
}

// Map richness: how rewarding a system is, by chart distance from home.
// Near systems are cheap to reach and thin; far systems cost fuel but pay
// survey yields x1.5 (mid) or x2 (far). The route is the decision: burn
// fuel for a rich system, or stay near and thin.
export function richnessTier(system, galaxy) {
  if (!system || !galaxy) return 0;
  const home = galaxy.systems[0];
  const d = Math.hypot(system.x - home.x, system.y - home.y);
  if (d >= TUNE.richnessFarDist) return 2;
  if (d >= TUNE.richnessMidDist) return 1;
  return 0;
}

export function richnessMultiplier(system, galaxy) {
  const tier = richnessTier(system, galaxy);
  if (tier === 2) return TUNE.richnessFarMult;
  if (tier === 1) return TUNE.richnessMidMult;
  return 1;
}

// Advance planet orbits by dt seconds (mutates positions in place).
export function updateOrbits(galaxy, dt) {
  for (const sys of galaxy.systems) {
    for (const p of sys.planets) {
      p.angle += p.orbitSpeed * dt;
      p.x = Math.cos(p.angle) * p.orbitRadius;
      p.y = Math.sin(p.angle) * p.orbitRadius;
    }
  }
}

// Count helpers used by scoring and the HUD.
export function countCharted(galaxy) {
  return galaxy.systems.filter((s) => s.charted && !s.hidden).length;
}
export function countDiscoveries(galaxy) {
  let n = 0;
  for (const sys of galaxy.systems) {
    for (const p of sys.planets) {
      for (const site of p.sites) if (site.surveyed) n++;
      if (p.surveyed) n++;
    }
  }
  return n;
}
export function sitesRemaining(galaxy) {
  let n = 0;
  for (const sys of galaxy.systems) {
    if (sys.hidden) continue;
    for (const p of sys.planets) {
      for (const site of p.sites) if (!site.surveyed) n++;
    }
  }
  return n;
}
export function clampChart(x, y) {
  return { x: clamp(x, 0, CHART_W), y: clamp(y, 0, CHART_H) };
}
export { CHART_W, CHART_H };
