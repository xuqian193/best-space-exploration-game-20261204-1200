// Farlight rendering: every screen drawn on one canvas. No images, no
// external assets: all art is procedural (gradients, vector shapes, stars).
import { GAME, TUNE, STAR_TYPES, PLANET_KINDS, SITE_KINDS } from './config.js';
import { STATION_STOCK } from './sim.js';
import { CHART_W, CHART_H, countCharted, countDiscoveries, sitesRemaining, warpCost } from './world.js';
import { dist, clamp } from './random.js';

const W = GAME.width;
const H = GAME.height;
const CHART_OX = 40;
const CHART_OY = 96;

function panel(ctx, x, y, w, h, fill = 'rgba(8, 14, 28, 0.82)', border = 'rgba(120, 180, 255, 0.35)') {
  ctx.fillStyle = fill;
  ctx.strokeStyle = border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 8);
  ctx.fill();
  ctx.stroke();
}

function text(ctx, str, x, y, { size = 14, color = '#dfe9ff', weight = '400', align = 'left', font = 'system-ui, sans-serif' } = {}) {
  ctx.fillStyle = color;
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
}

function wrapText(ctx, str, x, y, maxW, lineH, opts = {}) {
  const words = str.split(' ');
  let line = '';
  let cy = y;
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxW && line) {
      text(ctx, line, x, cy, opts);
      line = word;
      cy += lineH;
    } else {
      line = test;
    }
  }
  if (line) text(ctx, line, x, cy, opts);
  return cy;
}

function button(ctx, zones, id, x, y, w, h, label, { disabled = false, accent = false, size = 14 } = {}) {
  const hover = false;
  ctx.fillStyle = disabled ? 'rgba(60, 70, 90, 0.6)' : accent ? 'rgba(38, 90, 160, 0.85)' : 'rgba(28, 48, 84, 0.85)';
  ctx.strokeStyle = accent ? '#7ec8ff' : 'rgba(120, 180, 255, 0.4)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 6);
  ctx.fill();
  ctx.stroke();
  text(ctx, label, x + w / 2, y + h / 2 + 0.5, {
    size, color: disabled ? '#8a94a8' : '#eaf2ff', weight: accent ? '700' : '500', align: 'center',
  });
  zones.push({ id, x, y, w, h, disabled });
  return hover;
}

function drawStarfield(ctx, game, camX, camY, scale = 1) {
  const t = game.time;
  for (const s of game.galaxy.stars) {
    const px = (((s.x - camX * 0.12 * (s.layer + 1)) % W) + W) % W;
    const py = (((s.y - camY * 0.12 * (s.layer + 1)) % H) + H) % H;
    const tw = 0.45 + 0.55 * Math.abs(Math.sin(t * 0.9 + s.tw));
    ctx.globalAlpha = tw * (1 - s.layer * 0.25) * scale;
    ctx.fillStyle = s.layer === 2 ? '#cfe0ff' : '#ffffff';
    ctx.beginPath();
    ctx.arc(px, py, s.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawPlanet(ctx, x, y, r, kind, t, seed = 0) {
  const info = PLANET_KINDS[kind];
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  g.addColorStop(0, info.color);
  g.addColorStop(0.75, info.color);
  g.addColorStop(1, info.dark);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  // Bands for gas giants, craters for rocky worlds.
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.clip();
  if (kind === 'gas') {
    for (let i = -2; i <= 2; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.12)';
      ctx.fillRect(x - r, y + i * r * 0.34 - r * 0.1, r * 2, r * 0.2);
    }
  } else if (kind === 'ocean') {
    ctx.fillStyle = 'rgba(20, 90, 60, 0.35)';
    ctx.beginPath();
    ctx.ellipse(x - r * 0.3, y + r * 0.2, r * 0.45, r * 0.22, 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(x + r * 0.35, y - r * 0.3, r * 0.35, r * 0.18, -0.5, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Craters: deterministic pseudo-random from seed.
    let s = seed * 7919 + 13;
    const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let i = 0; i < 5; i++) {
      const cx = x + (rnd() - 0.5) * r * 1.2;
      const cy = y + (rnd() - 0.5) * r * 1.2;
      const cr = r * (0.08 + rnd() * 0.14);
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.beginPath();
      ctx.arc(cx, cy, cr, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Terminator shadow on the night side.
  const sh = ctx.createLinearGradient(x - r, y - r, x + r, y + r);
  sh.addColorStop(0, 'rgba(0,0,10,0)');
  sh.addColorStop(1, 'rgba(0,0,10,0.45)');
  ctx.fillStyle = sh;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
  ctx.restore();
  // Ring for gas giants.
  if (kind === 'gas') {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.35);
    ctx.strokeStyle = 'rgba(220, 200, 160, 0.55)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.7, r * 0.42, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

function drawShip(ctx, x, y, angle, thrusting, t) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  if (thrusting) {
    const flick = 10 + Math.random() * 8;
    const g = ctx.createLinearGradient(-14, 0, -14 - flick - 12, 0);
    g.addColorStop(0, 'rgba(255, 200, 90, 0.95)');
    g.addColorStop(1, 'rgba(255, 120, 40, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-13, -4);
    ctx.lineTo(-14 - flick - 10, 0);
    ctx.lineTo(-13, 4);
    ctx.closePath();
    ctx.fill();
  }
  // Hull: a dart with swept wings.
  ctx.fillStyle = '#dfe9ff';
  ctx.strokeStyle = '#7ec8ff';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(18, 0);
  ctx.lineTo(-8, -9);
  ctx.lineTo(-13, -4);
  ctx.lineTo(-10, 0);
  ctx.lineTo(-13, 4);
  ctx.lineTo(-8, 9);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#2a6db0';
  ctx.beginPath();
  ctx.arc(4, 0, 3.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawRover(ctx, x, y, angle) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = '#e8b64c';
  ctx.strokeStyle = '#7a5a1a';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(-13, -8, 26, 16, 4);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#2a4a6b';
  ctx.beginPath();
  ctx.roundRect(2, -5, 9, 10, 2);
  ctx.fill();
  // Wheels.
  ctx.fillStyle = '#222';
  for (const [wx, wy] of [[-9, -10], [7, -10], [-9, 10], [7, 10]]) {
    ctx.beginPath();
    ctx.arc(wx, wy, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
  // Mast + dish.
  ctx.strokeStyle = '#dfe9ff';
  ctx.beginPath();
  ctx.moveTo(-4, -8);
  ctx.lineTo(-4, -16);
  ctx.stroke();
  ctx.fillStyle = '#9fe8a8';
  ctx.beginPath();
  ctx.arc(-4, -16, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// --- HUD ------------------------------------------------------------------
function drawHUD(ctx, game) {
  panel(ctx, 0, 0, W, 46, 'rgba(6, 10, 22, 0.88)', 'rgba(120, 180, 255, 0.25)');
  const items = [
    [`SOL ${Math.min(game.sol, GAME.expeditionDays)} / ${GAME.expeditionDays}`, '#ffd97a'],
    [`FUEL ${Math.floor(game.fuel)}`, game.fuel < 20 ? '#ff7a6a' : '#7ec8ff'],
    [`HULL ${Math.floor(game.hull)}`, game.hull < 30 ? '#ff7a6a' : '#9fe8a8'],
    [`CR ${game.credits}`, '#e8c96a'],
    [`ALLOY ${game.alloys}`, '#d8b48a'],
    [`He-3 ${game.helium3}`, '#b48ce0'],
    [`XTAL ${game.crystals}`, '#c98ae0'],
    [`DATA ${game.data}`, '#8ad8c9'],
  ];
  let x = 18;
  for (const [label, color] of items) {
    text(ctx, label, x, 24, { size: 14, weight: '700', color });
    x += ctx.measureText(label).width + 22;
  }
  // Beacon fragments (top right).
  const fx = W - 210;
  text(ctx, 'BEACON', fx, 24, { size: 13, weight: '700', color: '#ffb066' });
  for (let i = 0; i < GAME.beaconFragmentsNeeded; i++) {
    ctx.fillStyle = i < game.fragments ? '#ffb066' : 'rgba(255,176,102,0.25)';
    ctx.beginPath();
    ctx.arc(fx + 62 + i * 22, 23, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffb066';
    ctx.stroke();
  }
  // Discovery log (right panel).
  panel(ctx, W - 268, 56, 256, 196, 'rgba(8, 14, 28, 0.78)');
  text(ctx, 'DISCOVERY LOG', W - 254, 74, { size: 12, weight: '700', color: '#8ad8c9' });
  const entries = game.log.slice(0, 7);
  let ly = 96;
  for (const e of entries) {
    text(ctx, `Sol ${e.sol}`, W - 254, ly, { size: 11, color: '#7a8aa8', weight: '700' });
    const saved = ctx.font;
    ctx.font = '12px system-ui, sans-serif';
    const tw = ctx.measureText(e.text).width;
    let shown = e.text;
    while (ctx.measureText(shown).width > 228 && shown.length > 4) shown = shown.slice(0, -4) + '…';
    text(ctx, shown, W - 254, ly + 13, { size: 12, color: '#dfe9ff' });
    ctx.font = saved;
    ly += 26;
  }
  if (entries.length === 0) {
    text(ctx, 'No discoveries yet.', W - 254, 110, { size: 12, color: '#7a8aa8' });
    text(ctx, 'Warp to a new system,', W - 254, 128, { size: 12, color: '#7a8aa8' });
    text(ctx, 'then survey its planets.', W - 254, 146, { size: 12, color: '#7a8aa8' });
  }
  // Toast message (kept clear of the hints line at the very bottom).
  if (game.messageT > 0 && game.message) {
    const mw = ctx.measureText(game.message).width + 28;
    panel(ctx, (W - mw) / 2, H - 78, mw, 34, 'rgba(8, 14, 28, 0.9)', '#ffb066');
    text(ctx, game.message, W / 2, H - 60, { size: 14, color: '#ffe9c8', align: 'center' });
  }
}

function drawHints(ctx, lines) {
  let y = H - 26;
  text(ctx, lines.join('   ·   '), W / 2, y, { size: 13, color: '#9ab0cc', align: 'center' });
}

function drawHelp(ctx) {
  panel(ctx, W / 2 - 320, H / 2 - 190, 640, 380, 'rgba(6, 10, 22, 0.96)', '#7ec8ff');
  text(ctx, 'HOW TO PLAY', W / 2, H / 2 - 160, { size: 20, weight: '800', color: '#eaf2ff', align: 'center' });
  const lines = [
    'Goal: chart the Ember Reach in 60 sols. Recover 3 beacon',
    'fragments to reveal the hidden system and find the Ancient Beacon.',
    '',
    'STAR CHART (Tab): click a system to warp there. Warps cost fuel',
    'and one sol. The station at Hearthgate sells fuel and upgrades.',
    '',
    'FLIGHT: W / arrows thrust, A/D steer, S brakes. Fly close to a',
    'planet and press E to survey its sites, F to land the rover.',
    'Press R to refine 5 helium-3 into 25 fuel.',
    '',
    'SURFACE: drive the rover with WASD / arrows. Collect 3 samples,',
    'dodge the storm cells, and return to the lander before its',
    'power runs out. Craters slow you down.',
    '',
    'Lose the ship (hull 0) or run out of sols and the expedition ends.',
    'M mute · H help · Esc pause',
  ];
  let y = H / 2 - 128;
  for (const line of lines) {
    text(ctx, line, W / 2, y, { size: 14, color: '#c8d8f0', align: 'center' });
    y += 22;
  }
}

// --- screens ----------------------------------------------------------------
function drawTitle(ctx, game, zones) {
  drawStarfield(ctx, game, 0, 0);
  // Hero planet with rings, lower right (kept clear of the footer line).
  drawPlanet(ctx, 1040, 580, 140, 'gas', game.time, 7);
  drawPlanet(ctx, 210, 150, 42, 'ocean', game.time, 3);
  drawPlanet(ctx, 320, 90, 20, 'ice', game.time, 11);
  drawShip(ctx, 640, 430, -Math.PI / 2 + Math.sin(game.time * 0.5) * 0.08, true, game.time);
  // Title block.
  text(ctx, GAME.title, 640, 190, { size: 84, weight: '900', color: '#f2f7ff', align: 'center', font: 'Georgia, serif' });
  text(ctx, GAME.subtitle, 640, 248, { size: 26, weight: '400', color: '#ffb066', align: 'center', font: 'Georgia, serif' });
  text(ctx, 'A 60-sol survey expedition across 12 systems — find the Ancient Beacon.', 640, 300, { size: 16, color: '#c8d8f0', align: 'center' });
  text(ctx, 'Command the survey vessel SSV Farlight. Chart systems, survey planets,', 640, 326, { size: 16, color: '#c8d8f0', align: 'center' });
  text(ctx, 'land the rover, and bring the Reach home.', 640, 352, { size: 16, color: '#c8d8f0', align: 'center' });
  const pulse = 0.85 + 0.15 * Math.sin(game.time * 2.4);
  ctx.globalAlpha = pulse;
  text(ctx, 'CLICK OR PRESS ENTER TO BEGIN', 640, 520, { size: 18, weight: '700', color: '#ffe9c8', align: 'center' });
  ctx.globalAlpha = 1;
  text(ctx, 'WASD / arrows fly · E survey · F land · Tab star chart · M mute · H help', 640, 560, { size: 13, color: '#9ab0cc', align: 'center' });
  text(ctx, 'An original game — no network, no accounts, just the Reach.', 640, 664, { size: 12, color: '#6a7a96', align: 'center' });
  zones.push({ id: 'start', x: 0, y: 0, w: W, h: H });
}

function drawChart(ctx, game, zones, input) {
  drawStarfield(ctx, game, 0, 0);
  drawHUD(ctx, game);
  text(ctx, 'STAR CHART — THE EMBER REACH', 40, 72, { size: 18, weight: '800', color: '#eaf2ff' });
  text(ctx, `${countCharted(game.galaxy)} / 12 systems charted · ${countDiscoveries(game.galaxy)} discoveries · ${sitesRemaining(game.galaxy)} sites left`, 40, 94, { size: 13, color: '#9ab0cc' });
  text(ctx, `Fuel ${Math.floor(game.fuel)} — click a system to warp (cost shown on hover)`, 880, 72, { size: 13, color: '#9ab0cc', align: 'right' });
  // Links from the current system to its neighbours (faint).
  const cur = game.currentSystem;
  ctx.strokeStyle = 'rgba(120, 180, 255, 0.14)';
  ctx.lineWidth = 1;
  for (const s of game.galaxy.systems) {
    if (s.hidden && game.fragments < GAME.beaconFragmentsNeeded) continue;
    ctx.beginPath();
    ctx.moveTo(CHART_OX + cur.x, CHART_OY + cur.y);
    ctx.lineTo(CHART_OX + s.x, CHART_OY + s.y);
    ctx.stroke();
  }
  // Systems.
  for (const s of game.galaxy.systems) {
    const hidden = s.hidden && game.fragments < GAME.beaconFragmentsNeeded;
    const cx = CHART_OX + s.x;
    const cy = CHART_OY + s.y;
    if (hidden) {
      ctx.fillStyle = 'rgba(255, 122, 60, 0.25)';
      ctx.beginPath();
      ctx.arc(cx, cy, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 122, 60, 0.7)';
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      text(ctx, '?', cx, cy + 0.5, { size: 16, weight: '800', color: '#ffb066', align: 'center' });
      text(ctx, '???', cx, cy + 28, { size: 12, color: '#8a7a6a', align: 'center' });
      continue;
    }
    // Star glow.
    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, 26);
    g.addColorStop(0, s.star.glow);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = s.star.color;
    ctx.beginPath();
    ctx.arc(cx, cy, s.hidden ? 11 : 8, 0, Math.PI * 2);
    ctx.fill();
    // Orbit dots for planets.
    for (let i = 0; i < s.planets.length; i++) {
      ctx.fillStyle = 'rgba(223, 233, 255, 0.65)';
      ctx.beginPath();
      ctx.arc(cx + 14 + i * 7, cy + 14, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    if (s === cur) {
      ctx.strokeStyle = '#7ec8ff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 18, 0, Math.PI * 2);
      ctx.stroke();
      // Ship marker.
      drawShip(ctx, cx + 24, cy - 20, -Math.PI / 4, false, game.time);
    }
    if (s.hasStation) {
      text(ctx, '◈ STATION', cx, cy - 26, { size: 10, weight: '700', color: '#9fe8a8', align: 'center' });
    }
    text(ctx, s.name, cx, cy + 30, { size: 13, weight: s === cur ? '800' : '500', color: s.charted ? '#eaf2ff' : '#9ab0cc', align: 'center' });
    if (!s.charted) text(ctx, 'uncharted', cx, cy + 46, { size: 11, color: '#6a7a96', align: 'center' });
    zones.push({ id: 'warp', data: s.id, x: cx - 30, y: cy - 30, w: 60, h: 76 });
  }
  // Hover tooltip with warp cost.
  const mx = input.mouse.x;
  const my = input.mouse.y;
  for (const s of game.galaxy.systems) {
    if (s.hidden && game.fragments < GAME.beaconFragmentsNeeded) continue;
    const cx = CHART_OX + s.x;
    const cy = CHART_OY + s.y;
    if (dist(mx, my, cx, cy) < 30) {
      const cost = s === cur ? 0 : warpCost(cur, s);
      const label = s === cur ? 'You are here' : `Warp: ${cost} fuel · 1 sol`;
      const w = ctx.measureText(label).width + 20;
      panel(ctx, clamp(cx - w / 2, 8, W - w - 8), cy - 62, w, 26, 'rgba(8,14,28,0.95)', '#7ec8ff');
      text(ctx, label, clamp(cx, 8 + w / 2, W - w / 2 - 8), cy - 48, { size: 12, color: '#eaf2ff', align: 'center' });
    }
  }
  drawHints(ctx, ['Click a system to warp', 'Tab / Esc return to flight', 'D dock at Hearthgate station']);
}

function drawFlight(ctx, game, zones, input) {
  const cam = game.camera;
  const cx = W / 2 - cam.x;
  const cy = H / 2 - cam.y;
  drawStarfield(ctx, game, cam.x, cam.y);
  // Star at system centre.
  const star = game.currentSystem.star;
  const sg = ctx.createRadialGradient(cx, cy, 4, cx, cy, 90);
  sg.addColorStop(0, star.color);
  sg.addColorStop(0.25, star.glow);
  sg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.arc(cx, cy, 90, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = star.color;
  ctx.beginPath();
  ctx.arc(cx, cy, 26, 0, Math.PI * 2);
  ctx.fill();
  text(ctx, game.currentSystem.name, cx, cy + 44, { size: 12, weight: '700', color: '#eaf2ff', align: 'center' });
  // Orbit rings.
  for (const p of game.currentSystem.planets) {
    ctx.strokeStyle = 'rgba(120, 180, 255, 0.12)';
    ctx.beginPath();
    ctx.arc(cx, cy, p.orbitRadius, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Asteroids.
  for (const a of game.asteroids) {
    ctx.save();
    ctx.translate(cx + a.x, cy + a.y);
    ctx.rotate(a.rot);
    ctx.fillStyle = '#8a7a68';
    ctx.strokeStyle = '#5a4a3a';
    ctx.beginPath();
    ctx.moveTo(-a.r, -a.r * 0.4);
    ctx.lineTo(-a.r * 0.3, -a.r);
    ctx.lineTo(a.r * 0.7, -a.r * 0.5);
    ctx.lineTo(a.r, a.r * 0.4);
    ctx.lineTo(a.r * 0.2, a.r);
    ctx.lineTo(-a.r * 0.6, a.r * 0.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  // Planets + site markers.
  for (const p of game.currentSystem.planets) {
    const px = cx + p.x;
    const py = cy + p.y;
    drawPlanet(ctx, px, py, p.radius, p.kind, game.time, p.id.charCodeAt(1) * 7 + p.id.charCodeAt(3));
    const unsurveyed = p.sites.filter((s) => !s.surveyed).length;
    if (unsurveyed > 0) {
      ctx.fillStyle = '#ffd97a';
      ctx.beginPath();
      ctx.arc(px + p.radius * 0.7, py - p.radius * 0.7, 5, 0, Math.PI * 2);
      ctx.fill();
      text(ctx, String(unsurveyed), px + p.radius * 0.7, py - p.radius * 0.7 + 0.5, { size: 9, weight: '800', color: '#201a08', align: 'center' });
    }
    text(ctx, p.name, px, py + p.radius + 14, { size: 12, weight: '600', color: '#dfe9ff', align: 'center' });
  }
  // Particles.
  for (const pt of game.particles) {
    ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(cx + pt.x, cy + pt.y, pt.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // Ship + scan ring.
  const ship = game.ship;
  const sx = cx + ship.x;
  const sy = cy + ship.y;
  ctx.strokeStyle = 'rgba(126, 200, 255, 0.25)';
  ctx.setLineDash([6, 8]);
  ctx.beginPath();
  ctx.arc(sx, sy, 150 + (game.upgrades.scanner > 0 ? 90 : 0), 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  drawShip(ctx, sx, sy, ship.angle, ship.thrusting, game.time);
  // Mini chart (top-left under HUD).
  drawMiniChart(ctx, game);
  drawHUD(ctx, game);
  // Context prompt: top-center, clear of planet labels and the toast below.
  const near = nearestPlanetPrompt(game);
  if (near) {
    panel(ctx, W / 2 - 190, 56, 380, 40, 'rgba(8, 14, 28, 0.9)', '#ffd97a');
    text(ctx, near, W / 2, 77, { size: 15, weight: '700', color: '#ffe9c8', align: 'center' });
  }
  if (game.currentSystem.hasStation) {
    text(ctx, 'Press D to dock at the Reach Station', W / 2, 116, { size: 13, color: '#9fe8a8', align: 'center' });
  }
  // Warp animation overlay.
  if (game.warpAnim > 0) {
    ctx.fillStyle = `rgba(6, 10, 22, ${clamp(1 - game.warpAnim / 1.6, 0, 0.85)})`;
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2 + game.time;
      const r0 = 60 + ((game.time * 400 + i * 37) % 500);
      ctx.beginPath();
      ctx.moveTo(W / 2 + Math.cos(a) * r0, H / 2 + Math.sin(a) * r0);
      ctx.lineTo(W / 2 + Math.cos(a) * (r0 + 60), H / 2 + Math.sin(a) * (r0 + 60));
      ctx.stroke();
    }
    text(ctx, 'WARPING…', W / 2, H / 2, { size: 26, weight: '800', color: '#eaf2ff', align: 'center' });
  }
  drawHints(ctx, ['W thrust · A/D steer · S brake', 'E survey · F land · R refine fuel · Tab chart · Esc pause']);
  zones.push({ id: 'flight', x: 0, y: 0, w: W, h: H });
}

function nearestPlanetPrompt(game) {
  // Inline copy of the range check so render stays dependency-light.
  const range = 150 + (game.upgrades.scanner > 0 ? 90 : 0);
  let best = null;
  let bestD = Infinity;
  for (const p of game.currentSystem.planets) {
    const d = dist(game.ship.x, game.ship.y, p.x, p.y) - p.radius;
    if (d < range && d < bestD) { best = p; bestD = d; }
  }
  if (!best) return null;
  const site = best.sites.find((s) => !s.surveyed);
  if (!site) return `${best.name} fully surveyed.`;
  return `E — Survey ${site.label} on ${best.name}   ·   F — Land the rover`;
}

function drawMiniChart(ctx, game) {
  const mw = 150;
  const mh = 76;
  const mx = 12;
  const my = 56;
  panel(ctx, mx, my, mw, mh, 'rgba(8, 14, 28, 0.7)');
  for (const s of game.galaxy.systems) {
    if (s.hidden && game.fragments < 3) continue;
    const px = mx + 8 + (s.x / CHART_W) * (mw - 16);
    const py = my + 8 + (s.y / CHART_H) * (mh - 16);
    ctx.fillStyle = s === game.currentSystem ? '#7ec8ff' : s.charted ? '#dfe9ff' : '#5a6a86';
    ctx.beginPath();
    ctx.arc(px, py, s === game.currentSystem ? 4 : 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
  text(ctx, 'REACH', mx + 8, my + mh - 8, { size: 9, color: '#7a8aa8', weight: '700' });
}

function drawSurface(ctx, game, zones) {
  const s = game.surface;
  const planet = s.planet;
  // Terrain: dusty gradient + speckles.
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#3a2c22');
  g.addColorStop(0.5, '#57402e');
  g.addColorStop(1, '#2c211a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // Speckled ground.
  let seed = planet.id.charCodeAt(1) * 131 + planet.id.charCodeAt(3) * 17;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 260; i++) {
    ctx.fillStyle = `rgba(0,0,0,${0.05 + rnd() * 0.12})`;
    ctx.beginPath();
    ctx.arc(rnd() * W, rnd() * H, 1 + rnd() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  // Craters.
  for (const c of s.craters) {
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.beginPath();
    ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Storm cells.
  for (const st of s.storms) {
    const sg = ctx.createRadialGradient(st.x, st.y, 4, st.x, st.y, st.r);
    sg.addColorStop(0, 'rgba(255, 90, 60, 0.4)');
    sg.addColorStop(1, 'rgba(255, 90, 60, 0)');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Lander.
  ctx.fillStyle = '#c8d8e8';
  ctx.strokeStyle = '#7ec8ff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(s.lander.x - 22, s.lander.y + 14);
  ctx.lineTo(s.lander.x - 12, s.lander.y - 12);
  ctx.lineTo(s.lander.x + 12, s.lander.y - 12);
  ctx.lineTo(s.lander.x + 22, s.lander.y + 14);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = '#c8d8e8';
  ctx.beginPath();
  ctx.moveTo(s.lander.x - 22, s.lander.y + 14);
  ctx.lineTo(s.lander.x - 30, s.lander.y + 24);
  ctx.moveTo(s.lander.x + 22, s.lander.y + 14);
  ctx.lineTo(s.lander.x + 30, s.lander.y + 24);
  ctx.stroke();
  text(ctx, 'LANDER', s.lander.x, s.lander.y + 38, { size: 11, weight: '700', color: '#c8d8e8', align: 'center' });
  // Sample nodes.
  for (const n of s.nodes) {
    if (n.taken) continue;
    const pulse = 0.6 + 0.4 * Math.sin(game.time * 3 + n.x);
    ctx.globalAlpha = pulse;
    ctx.fillStyle = n.kind === 'sample' ? '#9fe8a8' : '#ffd97a';
    ctx.beginPath();
    ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#eaf2ff';
    ctx.beginPath();
    ctx.arc(n.x, n.y, n.r + 4, 0, Math.PI * 2);
    ctx.stroke();
    text(ctx, n.kind === 'sample' ? '◈' : '$', n.x, n.y + 0.5, { size: 13, weight: '800', color: '#1a2a1a', align: 'center' });
  }
  // Particles.
  for (const pt of game.particles) {
    ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // Rover.
  drawRover(ctx, s.rover.x, s.rover.y, s.rover.angle);
  drawHUD(ctx, game);
  // Surface status bar.
  panel(ctx, 24, 60, 300, 86, 'rgba(8, 14, 28, 0.82)');
  text(ctx, `SURFACE — ${planet.name}`, 38, 78, { size: 14, weight: '800', color: '#eaf2ff' });
  text(ctx, `Samples ${s.collected} / ${s.needed}   ·   Rover power ${Math.max(0, Math.floor(s.rover.power))}`, 38, 100, { size: 13, color: '#dfe9ff' });
  ctx.fillStyle = 'rgba(255,255,255,0.15)';
  ctx.fillRect(38, 112, 272, 8);
  ctx.fillStyle = s.rover.power < 25 ? '#ff7a6a' : '#9fe8a8';
  ctx.fillRect(38, 112, 272 * clamp(s.rover.power / 100, 0, 1), 8);
  text(ctx, 'Return to the lander once you have 3 samples.', 38, 136, { size: 12, color: '#9ab0cc' });
  drawHints(ctx, ['WASD / arrows drive the rover', 'Collect 3 samples · avoid red storm cells', 'Esc pause']);
}

function drawStation(ctx, game, zones) {
  drawStarfield(ctx, game, 0, 0);
  drawHUD(ctx, game);
  panel(ctx, W / 2 - 330, 70, 660, 560, 'rgba(6, 10, 22, 0.94)', '#9fe8a8');
  text(ctx, '◈ THE REACH STATION — HEARTHGATE', W / 2, 102, { size: 20, weight: '800', color: '#eaf2ff', align: 'center' });
  text(ctx, `Credits: ${game.credits}   ·   Fuel ${Math.floor(game.fuel)}/100   ·   Hull ${Math.floor(game.hull)}/100   ·   Data ${game.data}`, W / 2, 130, { size: 14, color: '#c8d8f0', align: 'center' });
  let y = 160;
  for (const item of STATION_STOCK) {
    const level = game.upgrades[item.id];
    const maxed = level !== undefined && level >= (item.id === 'engine' ? 2 : 1);
    const cost = level !== undefined ? item.cost * (level + 1) : item.cost;
    const disabled = maxed || (item.id === 'sell-data' ? game.data < 10 : game.credits < cost);
    panel(ctx, W / 2 - 290, y, 580, 52, 'rgba(20, 32, 56, 0.7)');
    text(ctx, item.name, W / 2 - 272, y + 18, { size: 15, weight: '700', color: '#eaf2ff' });
    text(ctx, item.desc, W / 2 - 272, y + 38, { size: 12, color: '#9ab0cc' });
    const label = maxed ? 'MAXED' : item.id === 'sell-data' ? 'SELL' : `${cost} cr`;
    button(ctx, zones, `buy:${item.id}`, W / 2 + 170, y + 11, 100, 30, label, { disabled, accent: !disabled });
    y += 62;
  }
  text(ctx, 'Docking takes no time. The expedition clock keeps running only when you fly.', W / 2, y + 8, { size: 12, color: '#7a8aa8', align: 'center' });
  button(ctx, zones, 'leave-station', W / 2 - 70, 580, 140, 36, 'LEAVE STATION', { accent: true });
}

function drawEvent(ctx, game, zones) {
  // Dim the flight scene behind.
  ctx.fillStyle = 'rgba(4, 6, 14, 0.72)';
  ctx.fillRect(0, 0, W, H);
  const ev = game.event.def;
  panel(ctx, W / 2 - 300, H / 2 - 150, 600, 300, 'rgba(8, 14, 28, 0.96)', '#ffb066');
  text(ctx, ev.title.toUpperCase(), W / 2, H / 2 - 116, { size: 22, weight: '800', color: '#ffe9c8', align: 'center' });
  wrapText(ctx, ev.text, W / 2 - 260, H / 2 - 70, 520, 22, { size: 15, color: '#dfe9ff', align: 'center' });
  let y = H / 2 + 30;
  for (const choice of ev.def.choices) {
    button(ctx, zones, `event:${choice.effect}`, W / 2 - 180, y, 360, 38, choice.label, { accent: true, size: 15 });
    y += 50;
  }
}

function drawPause(ctx, game, zones) {
  ctx.fillStyle = 'rgba(4, 6, 14, 0.7)';
  ctx.fillRect(0, 0, W, H);
  text(ctx, 'PAUSED', W / 2, H / 2 - 40, { size: 40, weight: '900', color: '#eaf2ff', align: 'center' });
  text(ctx, 'The Reach waits.', W / 2, H / 2 + 4, { size: 16, color: '#9ab0cc', align: 'center' });
  button(ctx, zones, 'resume', W / 2 - 80, H / 2 + 40, 160, 38, 'RESUME', { accent: true });
  drawHints(ctx, ['Esc resume', 'H help']);
}

function drawEnd(ctx, game, zones, won) {
  drawStarfield(ctx, game, 0, 0);
  const title = won ? 'THE BEACON ANSWERS' : game.endReason === 'lost' ? 'THE FARLIGHT IS LOST' : 'EXPEDITION RECALLED';
  const color = won ? '#ffd97a' : '#ff8a7a';
  text(ctx, title, W / 2, 150, { size: 44, weight: '900', color, align: 'center', font: 'Georgia, serif' });
  const sub = won
    ? 'The Ancient Beacon wakes. The mystery is solved —'
    : game.endReason === 'lost'
      ? 'Hull zero. The Farlight breaks apart over an uncharted world.'
      : 'Sol 60. The survey corps calls the Farlight home, the Reach half-charted.';
  text(ctx, sub, W / 2, 196, { size: 16, color: '#c8d8f0', align: 'center' });
  if (won) text(ctx, 'the Ember Reach is yours, Captain.', W / 2, 222, { size: 16, color: '#c8d8f0', align: 'center' });
  panel(ctx, W / 2 - 260, 260, 520, 240, 'rgba(8, 14, 28, 0.88)');
  const rows = [
    ['Systems charted', `${countCharted(game.galaxy)} / 12`],
    ['Discoveries', String(countDiscoveries(game.galaxy))],
    ['Beacon fragments', `${game.fragments} / 3`],
    ['Surveys made', String(game.stats.surveys)],
    ['Landings', String(game.stats.landings)],
    ['Encounters', String(game.stats.events)],
    ['Data recovered', String(game.data)],
    ['SCORE', String(game.score)],
  ];
  let y = 288;
  for (const [k, v] of rows) {
    text(ctx, k, W / 2 - 230, y, { size: 15, color: '#9ab0cc', weight: k === 'SCORE' ? '800' : '400' });
    text(ctx, v, W / 2 + 230, y, { size: 15, color: k === 'SCORE' ? '#ffd97a' : '#eaf2ff', weight: '700', align: 'right' });
    y += 28;
  }
  text(ctx, 'Press R for a new expedition', W / 2, 560, { size: 16, weight: '700', color: '#ffe9c8', align: 'center' });
  zones.push({ id: 'restart', x: 0, y: 0, w: W, h: H });
}

// --- dispatcher -------------------------------------------------------------
export function render(ctx, game, input) {
  const zones = [];
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#05070f';
  ctx.fillRect(0, 0, W, H);
  switch (game.mode) {
    case 'title': drawTitle(ctx, game, zones); break;
    case 'chart': drawChart(ctx, game, zones, input); break;
    case 'flight': drawFlight(ctx, game, zones, input); break;
    case 'surface': drawSurface(ctx, game, zones); break;
    case 'station': drawStation(ctx, game, zones); break;
    case 'event': drawEvent(ctx, game, zones); break;
    case 'pause': drawPause(ctx, game, zones); break;
    case 'over': drawEnd(ctx, game, zones, false); break;
    case 'win': drawEnd(ctx, game, zones, true); break;
    default: drawTitle(ctx, game, zones);
  }
  if (game.showHelp && game.mode !== 'title') drawHelp(ctx);
  return zones;
}
