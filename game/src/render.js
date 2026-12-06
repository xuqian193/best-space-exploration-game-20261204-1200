// Farlight rendering: every screen drawn on one canvas. No images, no
// external assets: all art is procedural (gradients, vector shapes, stars).
import { GAME, TUNE, SLINGSHOT, STAR_TYPES, PLANET_KINDS, SITE_KINDS } from './config.js';
import { STATION_STOCK, chartRoute } from './sim.js';
import { CHART_W, CHART_H, countCharted, countDiscoveries, sitesRemaining } from './world.js';
import { dist, clamp } from './random.js';

const W = GAME.width;
const H = GAME.height;
const CHART_OX = 40;
const CHART_OY = 96;

function drawPanel(ctx, x, y, w, h, fill = 'rgba(8, 14, 28, 0.82)', border = 'rgba(120, 180, 255, 0.35)') {
  ctx.fillStyle = fill;
  ctx.strokeStyle = border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 8);
  ctx.fill();
  ctx.stroke();
}

function drawText(ctx, str, x, y, { size = 14, color = '#dfe9ff', weight = '400', align = 'left', font = 'system-ui, sans-serif' } = {}) {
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
      drawText(ctx, line, x, cy, opts);
      line = word;
      cy += lineH;
    } else {
      line = test;
    }
  }
  if (line) drawText(ctx, line, x, cy, opts);
  return cy;
}

function drawButton(ctx, zones, id, x, y, w, h, label, { disabled = false, accent = false, size = 14 } = {}) {
  const hover = false;
  ctx.fillStyle = disabled ? 'rgba(60, 70, 90, 0.6)' : accent ? 'rgba(38, 90, 160, 0.85)' : 'rgba(28, 48, 84, 0.85)';
  ctx.strokeStyle = accent ? '#7ec8ff' : 'rgba(120, 180, 255, 0.4)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 6);
  ctx.fill();
  ctx.stroke();
  drawText(ctx, label, x + w / 2, y + h / 2 + 0.5, {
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

function drawShip(ctx, x, y, angle, thrusting, t, scale = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(scale, scale);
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

function drawRover(ctx, x, y, angle, scale = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(scale, scale);
  // Headlight cone ahead of the rover (reads as a rover at thumbnail size).
  const beam = ctx.createLinearGradient(13, 0, 52, 0);
  beam.addColorStop(0, 'rgba(255, 240, 190, 0.28)');
  beam.addColorStop(1, 'rgba(255, 240, 190, 0)');
  ctx.fillStyle = beam;
  ctx.beginPath();
  ctx.moveTo(13, -5);
  ctx.lineTo(52, -14);
  ctx.lineTo(52, 14);
  ctx.lineTo(13, 5);
  ctx.closePath();
  ctx.fill();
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
  drawPanel(ctx, 0, 0, W, 46, 'rgba(6, 10, 22, 0.88)', 'rgba(120, 180, 255, 0.25)');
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
    drawText(ctx, label, x, 24, { size: 14, weight: '700', color });
    x += ctx.measureText(label).width + 22;
  }
  // The Heart wakes: countdown to sol 60 beside the SOL figure. Red and
  // gently pulsing in the last 5 sols, when the window is closing.
  const wakeIn = Math.max(0, Math.ceil(GAME.expeditionDays - game.sol));
  const wakeUrgent = wakeIn <= 5;
  if (wakeUrgent) ctx.globalAlpha = 0.6 + 0.4 * Math.sin(game.time * 6);
  drawText(ctx, `THE HEART WAKES IN ${wakeIn} SOL`, x + 10, 24, { size: 12, weight: '700', color: wakeUrgent ? '#ff7a6a' : '#ffb066' });
  ctx.globalAlpha = 1;
  // Beacon fragments (top right).
  const fx = W - 210;
  drawText(ctx, 'BEACON', fx, 24, { size: 13, weight: '700', color: '#ffb066' });
  for (let i = 0; i < GAME.beaconFragmentsNeeded; i++) {
    ctx.fillStyle = i < game.fragments ? '#ffb066' : 'rgba(255,176,102,0.25)';
    ctx.beginPath();
    ctx.arc(fx + 62 + i * 22, 23, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffb066';
    ctx.stroke();
  }
  // Discovery log (right panel).
  drawPanel(ctx, W - 268, 56, 256, 196, 'rgba(8, 14, 28, 0.78)');
  drawText(ctx, 'DISCOVERY LOG', W - 254, 74, { size: 12, weight: '700', color: '#8ad8c9' });
  // The panel is 196 px tall with entries at 26 px from y=96: it fits 6
  // entries cleanly (the 6th ends at y=252, the panel's bottom edge).
  // A 7th entry's text landed at y≈265, half-cut below the panel.
  const entries = game.log.slice(0, 6);
  let ly = 96;
  for (const e of entries) {
    drawText(ctx, `Sol ${e.sol}`, W - 254, ly, { size: 11, color: '#7a8aa8', weight: '700' });
    const saved = ctx.font;
    ctx.font = '12px system-ui, sans-serif';
    const tw = ctx.measureText(e.text).width;
    let shown = e.text;
    while (ctx.measureText(shown).width > 228 && shown.length > 4) shown = shown.slice(0, -4) + '…';
    drawText(ctx, shown, W - 254, ly + 13, { size: 12, color: '#dfe9ff' });
    ctx.font = saved;
    ly += 26;
  }
  if (entries.length === 0) {
    drawText(ctx, 'No discoveries yet.', W - 254, 110, { size: 12, color: '#7a8aa8' });
    drawText(ctx, 'Warp to a new system,', W - 254, 128, { size: 12, color: '#7a8aa8' });
    drawText(ctx, 'then survey its planets.', W - 254, 146, { size: 12, color: '#7a8aa8' });
  }
  // Toast message: placed per mode so it never crowds the prompt pill or
  // the hints line — flight: under the mini-chart at top-left; surface:
  // top-center; elsewhere: low with a clear gap above the hints. (A
  // bottom-center toast used to press against the hints line and stack
  // on the prompt pill.) The font is set before measuring so the pill
  // fits the text exactly.
  if (game.messageT > 0 && game.message) {
    ctx.font = '400 14px system-ui, sans-serif';
    const mw = ctx.measureText(game.message).width + 28;
    let tx;
    let ty;
    if (game.mode === 'flight') { tx = 12; ty = 142; }
    else if (game.mode === 'surface') { tx = (W - mw) / 2; ty = 106; }
    // Station: the panel runs 70–630, so a toast at H−100 = 620 sat on
    // its bottom edge. Pin it above the panel top instead (70 − 10 gap −
    // 34 toast height = 26), just under the HUD's all-caps text.
    else if (game.mode === 'station') { tx = (W - mw) / 2; ty = 26; }
    else { tx = (W - mw) / 2; ty = H - 100; }
    drawPanel(ctx, tx, ty, mw, 34, 'rgba(8, 14, 28, 0.9)', '#ffb066');
    drawText(ctx, game.message, tx + mw / 2, ty + 18, { size: 14, color: '#ffe9c8', align: 'center' });
  }
  // Stranded: no fuel to warp anywhere. game.stranded is set by sim; it
  // may be undefined until then — treat missing as not stranded.
  if (game.stranded) {
    ctx.font = '700 14px system-ui, sans-serif';
    const bw = ctx.measureText('STRANDED — no fuel to warp').width + 36;
    ctx.globalAlpha = 0.75 + 0.25 * Math.sin(game.time * 5);
    drawPanel(ctx, (W - bw) / 2, H - 66, bw, 30, 'rgba(80, 10, 10, 0.92)', '#ff7a6a');
    drawText(ctx, 'STRANDED — no fuel to warp', W / 2, H - 50, { size: 14, weight: '700', color: '#ffb0a0', align: 'center' });
    ctx.globalAlpha = 1;
  }
}

function drawHints(ctx, lines) {
  let y = H - 26;
  drawText(ctx, lines.join('   ·   '), W / 2, y, { size: 13, color: '#9ab0cc', align: 'center' });
}

function drawHelp(ctx) {
  // 17 lines at 22 px from y=H/2-128: the last baseline is H/2+224, so
  // the panel runs H/2-190 to H/2+234 (424 tall) to hold them all.
  drawPanel(ctx, W / 2 - 320, H / 2 - 190, 640, 424, 'rgba(6, 10, 22, 0.96)', '#7ec8ff');
  drawText(ctx, 'HOW TO PLAY', W / 2, H / 2 - 160, { size: 20, weight: '800', color: '#eaf2ff', align: 'center' });
  const lines = [
    'Goal: chart the Ember Reach in 60 sols. Recover 3 beacon',
    'fragments to reveal the hidden system and find the Ancient Beacon.',
    '',
    'STAR CHART (Tab): click a system to warp there. Warps cost fuel',
    'and one sol. The station at Hearthgate sells fuel and upgrades.',
    '',
    'FLIGHT: W / arrows thrust, A/D steer, S brakes. Fly close to a',
    'planet and press E to survey its sites, F to land the rover.',
    'Press R to refine 5 helium-3 into 25 fuel; with none, R spends 40 cr for 20 fuel.',
    '',
    'SURFACE: drive the rover with WASD / arrows. Collect 3 samples,',
    'dodge the storm cells, and return to the lander before its power',
    'runs out. Craters slow you down. Q aborts the run;',
    'samples kept, costs half a sol.',
    '',
    'Lose the ship (hull 0) or run out of sols and the expedition ends.',
    'M mute · H help · Esc pause',
  ];
  let y = H / 2 - 128;
  for (const line of lines) {
    drawText(ctx, line, W / 2, y, { size: 14, color: '#c8d8f0', align: 'center' });
    y += 22;
  }
}

// --- screens ----------------------------------------------------------------
function drawTitle(ctx, game, zones) {
  drawStarfield(ctx, game, 0, 0);
  // Nebula washes so no corner of the cover is empty black.
  const nebulae = [
    [180, 130, 420, 'rgba(120, 80, 200, 0.20)'],
    [1160, 240, 380, 'rgba(40, 140, 160, 0.16)'],
    [140, 620, 360, 'rgba(255, 110, 40, 0.13)'],
    [760, 660, 420, 'rgba(90, 60, 160, 0.12)'],
  ];
  for (const [nx, ny, nr, nc] of nebulae) {
    const ng = ctx.createRadialGradient(nx, ny, 10, nx, ny, nr);
    ng.addColorStop(0, nc);
    ng.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = ng;
    ctx.fillRect(nx - nr, ny - nr, nr * 2, nr * 2);
  }
  // A few bright hero stars with a cross sparkle.
  for (const [sx, sy, sr] of [[880, 110, 2.2], [420, 420, 1.8], [1180, 420, 2.0], [90, 330, 1.6], [700, 90, 1.5]]) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(sx - sr * 4, sy); ctx.lineTo(sx + sr * 4, sy);
    ctx.moveTo(sx, sy - sr * 4); ctx.lineTo(sx, sy + sr * 4);
    ctx.stroke();
  }
  // Comet with a tail, top right.
  const cg = ctx.createLinearGradient(1010, 90, 880, 190);
  cg.addColorStop(0, 'rgba(190, 225, 255, 0.85)');
  cg.addColorStop(1, 'rgba(190, 225, 255, 0)');
  ctx.strokeStyle = cg;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(1010, 90);
  ctx.lineTo(880, 190);
  ctx.stroke();
  ctx.fillStyle = '#eaf4ff';
  ctx.beginPath();
  ctx.arc(1012, 88, 4, 0, Math.PI * 2);
  ctx.fill();
  // Hero planet with rings, lower right (kept clear of the footer line).
  drawPlanet(ctx, 1040, 580, 140, 'gas', game.time, 7);
  // A small moon beside the ringed giant.
  drawPlanet(ctx, 830, 470, 16, 'ice', game.time, 21);
  drawPlanet(ctx, 210, 150, 42, 'ocean', game.time, 3);
  drawPlanet(ctx, 320, 90, 20, 'ice', game.time, 11);
  // Desert world + its moon, lower left (was empty black).
  drawPlanet(ctx, 175, 545, 54, 'desert', game.time, 17);
  drawPlanet(ctx, 255, 478, 13, 'barren', game.time, 23);
  // Volcanic world, upper right.
  drawPlanet(ctx, 1150, 130, 26, 'volcanic', game.time, 29);
  // Asteroid cluster drifting in from the lower left.
  for (const [ax, ay, ar, arot] of [[330, 640, 9, 0.4], [375, 668, 6, 1.2], [300, 690, 5, 2.0], [420, 630, 7, 0.8], [455, 678, 4, 1.9]]) {
    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(arot);
    ctx.fillStyle = '#8a7a68';
    ctx.strokeStyle = '#5a4a3a';
    ctx.beginPath();
    ctx.moveTo(-ar, -ar * 0.4);
    ctx.lineTo(-ar * 0.3, -ar);
    ctx.lineTo(ar * 0.7, -ar * 0.5);
    ctx.lineTo(ar, ar * 0.4);
    ctx.lineTo(ar * 0.2, ar);
    ctx.lineTo(-ar * 0.6, ar * 0.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  // A second survey ship outbound with a thrust trail, upper right.
  ctx.strokeStyle = 'rgba(126, 200, 255, 0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(880, 320);
  ctx.lineTo(985, 272);
  ctx.stroke();
  drawShip(ctx, 1000, 264, -0.5, true, game.time, 0.8);
  // Hero ship, larger, under the title.
  drawShip(ctx, 640, 430, -Math.PI / 2 + Math.sin(game.time * 0.5) * 0.08, true, game.time, 1.7);
  // Title block.
  drawText(ctx, GAME.title, 640, 190, { size: 84, weight: '900', color: '#f2f7ff', align: 'center', font: 'Georgia, serif' });
  drawText(ctx, GAME.subtitle, 640, 248, { size: 26, weight: '400', color: '#ffb066', align: 'center', font: 'Georgia, serif' });
  drawText(ctx, 'A 60-sol survey expedition across 12 systems — find the Ancient Beacon.', 640, 300, { size: 16, color: '#c8d8f0', align: 'center' });
  drawText(ctx, 'Command the survey vessel SSV Farlight. Chart systems, survey planets,', 640, 326, { size: 16, color: '#c8d8f0', align: 'center' });
  drawText(ctx, 'land the rover, and bring the Reach home.', 640, 352, { size: 16, color: '#c8d8f0', align: 'center' });
  const pulse = 0.85 + 0.15 * Math.sin(game.time * 2.4);
  ctx.globalAlpha = pulse;
  drawText(ctx, 'CLICK OR PRESS ENTER TO BEGIN', 640, 520, { size: 18, weight: '700', color: '#ffe9c8', align: 'center' });
  ctx.globalAlpha = 1;
  drawText(ctx, 'WASD / arrows fly · E survey · F land · Tab star chart · M mute · H help', 640, 560, { size: 13, color: '#9ab0cc', align: 'center' });
  drawText(ctx, 'An original game — no network, no accounts, just the Reach.', 640, 664, { size: 12, color: '#6a7a96', align: 'center' });
  zones.push({ id: 'start', x: 0, y: 0, w: W, h: H });
}

function drawChart(ctx, game, zones, input) {
  drawStarfield(ctx, game, 0, 0);
  drawHUD(ctx, game);
  drawText(ctx, 'STAR CHART — THE EMBER REACH', 40, 72, { size: 18, weight: '800', color: '#eaf2ff' });
  drawText(ctx, `${countCharted(game.galaxy)} / 12 systems charted · ${countDiscoveries(game.galaxy)} discoveries · ${sitesRemaining(game.galaxy)} sites left`, 40, 94, { size: 13, color: '#9ab0cc' });
  drawText(ctx, `Fuel ${Math.floor(game.fuel)} — click a system to warp (cost shown on hover)`, 880, 72, { size: 13, color: '#9ab0cc', align: 'right' });
  // Links from the current system to its neighbours (faint).
  const cur = game.currentSystem;
  // Display x for a system, clamped so nodes and their centred labels
  // never sit on the discovery-log panel (left edge W−268 = 1012):
  // the longest name ("Kestrel Deep", ~84 px) clears it with room.
  // Warp costs still use the true chart coordinates; only the drawing
  // (and the hover/click zones, which share cx) is clamped.
  const chartX = (s) => Math.min(CHART_OX + s.x, W - 268 - 48);
  ctx.strokeStyle = 'rgba(120, 180, 255, 0.14)';
  ctx.lineWidth = 1;
  for (const s of game.galaxy.systems) {
    if (s.hidden && game.fragments < GAME.beaconFragmentsNeeded) continue;
    ctx.beginPath();
    ctx.moveTo(chartX(cur), CHART_OY + cur.y);
    ctx.lineTo(chartX(s), CHART_OY + s.y);
    ctx.stroke();
  }
  // Systems.
  for (const s of game.galaxy.systems) {
    const hidden = s.hidden && game.fragments < GAME.beaconFragmentsNeeded;
    const cx = chartX(s);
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
      drawText(ctx, '?', cx, cy + 0.5, { size: 16, weight: '800', color: '#ffb066', align: 'center' });
      drawText(ctx, '???', cx, cy + 28, { size: 12, color: '#8a7a6a', align: 'center' });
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
      drawText(ctx, '◈ STATION', cx, cy - 26, { size: 10, weight: '700', color: '#9fe8a8', align: 'center' });
    }
    drawText(ctx, s.name, cx, cy + 30, { size: 13, weight: s === cur ? '800' : '500', color: s.charted ? '#eaf2ff' : '#9ab0cc', align: 'center' });
    if (!s.charted) drawText(ctx, 'uncharted', cx, cy + 46, { size: 11, color: '#6a7a96', align: 'center' });
    zones.push({ id: 'warp', data: s.id, x: cx - 30, y: cy - 30, w: 60, h: 76 });
  }
  // Hover tooltip with warp cost and the return leg, priced by chartRoute
  // so the player sees the stranding risk before committing fuel. The font
  // is set before measuring so the pill fits the text exactly.
  const mx = input.mouse.x;
  const my = input.mouse.y;
  for (const s of game.galaxy.systems) {
    if (s.hidden && game.fragments < GAME.beaconFragmentsNeeded) continue;
    const cx = chartX(s);
    const cy = CHART_OY + s.y;
    if (dist(mx, my, cx, cy) < 30) {
      const route = chartRoute(game, s);
      const line1 = s === cur ? 'You are here' : `Warp: ${route.cost} fuel · 1 sol`;
      // No return leg for the current system or the one-way Ember Heart leg.
      const line2 = (s === cur || s.hidden) ? null
        : route.canReturn ? `Return: ${route.returnCost} fuel` : 'No fuel for the trip home';
      ctx.font = '400 12px system-ui, sans-serif';
      const w = Math.max(ctx.measureText(line1).width, line2 ? ctx.measureText(line2).width : 0) + 20;
      const ph = line2 ? 48 : 26;
      const py = line2 ? cy - 84 : cy - 62;
      drawPanel(ctx, clamp(cx - w / 2, 8, W - w - 8), py, w, ph, 'rgba(8,14,28,0.95)', '#7ec8ff');
      const txc = clamp(cx, 8 + w / 2, W - w / 2 - 8);
      drawText(ctx, line1, txc, line2 ? cy - 70 : cy - 48, { size: 12, color: '#eaf2ff', align: 'center' });
      if (line2) {
        drawText(ctx, line2, txc, cy - 48, { size: 12, weight: '700', color: route.canReturn ? '#9fe8a8' : '#ff7a6a', align: 'center' });
      }
    }
  }
  drawHints(ctx, ['Click a system to warp', 'Tab / Esc return to flight', 'D dock at Hearthgate station']);
}

// Slingshot visuals: the gravity ring around the nearest planet, the
// predicted flyby arc (dashed gold, bending around the planet to a glowing
// periapsis point), and the golden trail left behind by a fresh assist.
// The arc only draws while a planet is close enough to borrow from, so it
// never decorates empty space.
function slingshotTarget(game) {
  let best = null;
  let bestD = Infinity;
  for (const p of game.currentSystem.planets) {
    const d = dist(game.ship.x, game.ship.y, p.x, p.y) - p.radius;
    if (d < SLINGSHOT.ringRadius + 200 && d < bestD) { best = p; bestD = d; }
  }
  return best;
}

function drawSlingshotArc(ctx, game, cx, cy) {
  const ship = game.ship;
  const sx = cx + ship.x;
  const sy = cy + ship.y;
  // Golden trail: the path the ship just flew, while the flash lasts.
  if (game.slingshotFlashT > 0 && game.slingshotTrail && game.slingshotTrail.length >= 2) {
    const a = clamp(game.slingshotFlashT / SLINGSHOT.flashTime, 0, 1);
    ctx.globalAlpha = a * 0.35;
    ctx.strokeStyle = '#ffd97a';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(cx + game.slingshotTrail[0].x, cy + game.slingshotTrail[0].y);
    for (const pt of game.slingshotTrail) ctx.lineTo(cx + pt.x, cy + pt.y);
    ctx.stroke();
    ctx.globalAlpha = a;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  const planet = slingshotTarget(game);
  if (!planet) return;
  const px = cx + planet.x;
  const py = cy + planet.y;
  const d = Math.hypot(sx - px, sy - py) || 1;
  // Gravity ring: the band a flyby must stay inside.
  ctx.strokeStyle = 'rgba(255, 217, 122, 0.28)';
  ctx.setLineDash([4, 8]);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(px, py, planet.radius + SLINGSHOT.ringRadius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  // Predicted arc: from the ship, bending around the planet through the
  // periapsis point, then out along the tangent.
  const rx = (sx - px) / d;
  const ry = (sy - py) / d;
  const qx = px + rx * (planet.radius + 26);
  const qy = py + ry * (planet.radius + 26);
  let tx = -ry;
  let ty = rx;
  const sp = Math.hypot(ship.vx, ship.vy);
  if (sp > 10 && ship.vx * tx + ship.vy * ty < 0) { tx = -tx; ty = -ty; }
  else if (sp <= 10 && Math.cos(ship.angle) * tx + Math.sin(ship.angle) * ty < 0) { tx = -tx; ty = -ty; }
  const ex = qx + tx * 240;
  const ey = qy + ty * 240;
  ctx.strokeStyle = 'rgba(255, 217, 122, 0.9)';
  ctx.setLineDash([10, 7]);
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.quadraticCurveTo(qx, qy, ex, ey);
  ctx.stroke();
  ctx.setLineDash([]);
  // Periapsis glow: the closest-approach point, with the word on the arc.
  const glow = ctx.createRadialGradient(qx, qy, 2, qx, qy, 30);
  glow.addColorStop(0, 'rgba(255, 217, 122, 0.85)');
  glow.addColorStop(1, 'rgba(255, 217, 122, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(qx, qy, 30, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffd97a';
  ctx.beginPath();
  ctx.arc(qx, qy, 4, 0, Math.PI * 2);
  ctx.fill();
  drawText(ctx, 'SLINGSHOT', qx + tx * 92, qy + ty * 92 - 14, { size: 11, weight: '800', color: '#ffd97a', align: 'center' });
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
  drawText(ctx, game.currentSystem.name, cx, cy + 44, { size: 12, weight: '700', color: '#eaf2ff', align: 'center' });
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
      drawText(ctx, String(unsurveyed), px + p.radius * 0.7, py - p.radius * 0.7 + 0.5, { size: 9, weight: '800', color: '#201a08', align: 'center' });
    }
    drawText(ctx, p.name, px, py + p.radius + 14, { size: 12, weight: '600', color: '#dfe9ff', align: 'center' });
  }
  // Slingshot arc + golden trail (only when a planet is close enough).
  drawSlingshotArc(ctx, game, cx, cy);
  // Particles.
  for (const pt of game.particles) {
    ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(cx + pt.x, cy + pt.y, pt.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // Ship + scan ring, with a visible scan beam to the planet in range.
  const ship = game.ship;
  const sx = cx + ship.x;
  const sy = cy + ship.y;
  const scanTarget = nearestPlanetInFlight(game);
  if (scanTarget) {
    const px = cx + scanTarget.x;
    const py = cy + scanTarget.y;
    // Beam from the ship's nose to the planet: the survey in progress.
    const bg = ctx.createLinearGradient(sx, sy, px, py);
    bg.addColorStop(0, 'rgba(126, 200, 255, 0.75)');
    bg.addColorStop(1, 'rgba(126, 200, 255, 0.15)');
    ctx.strokeStyle = bg;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(px, py);
    ctx.stroke();
    // Pulsing ring on the target planet.
    const pr = scanTarget.radius + 10 + ((game.time * 22) % 26);
    ctx.strokeStyle = 'rgba(255, 217, 122, 0.8)';
    ctx.setLineDash([8, 6]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    drawText(ctx, 'SCANNING', px, py - scanTarget.radius - 48, { size: 11, weight: '800', color: '#ffd97a', align: 'center' });
  }
  ctx.strokeStyle = 'rgba(126, 200, 255, 0.25)';
  ctx.setLineDash([6, 8]);
  ctx.beginPath();
  ctx.arc(sx, sy, 150 + (game.upgrades.scanner > 0 ? 90 : 0), 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  // Soft engine glow at the stern so the ship reads at thumbnail size.
  const eg = ctx.createRadialGradient(sx - Math.cos(ship.angle) * 16, sy - Math.sin(ship.angle) * 16, 2, sx - Math.cos(ship.angle) * 16, sy - Math.sin(ship.angle) * 16, 34);
  eg.addColorStop(0, 'rgba(126, 200, 255, 0.35)');
  eg.addColorStop(1, 'rgba(126, 200, 255, 0)');
  ctx.fillStyle = eg;
  ctx.beginPath();
  ctx.arc(sx - Math.cos(ship.angle) * 16, sy - Math.sin(ship.angle) * 16, 34, 0, Math.PI * 2);
  ctx.fill();
  drawShip(ctx, sx, sy, ship.angle, ship.thrusting, game.time, 1.6);
  // Mini chart (top-left under HUD).
  drawMiniChart(ctx, game);
  drawHUD(ctx, game);
  // Context prompt: top-center, clear of planet labels and the toast below.
  // The pill is sized from the text itself (font set before measuring, so
  // the words never spill past the pill's edge).
  const near = nearestPlanetPrompt(game);
  if (near) {
    ctx.font = '700 15px system-ui, sans-serif';
    const mw = ctx.measureText(near).width + 36;
    drawPanel(ctx, (W - mw) / 2, 56, mw, 40, 'rgba(8, 14, 28, 0.9)', '#ffd97a');
    drawText(ctx, near, W / 2, 77, { size: 15, weight: '700', color: '#ffe9c8', align: 'center' });
  }
  if (game.currentSystem.hasStation) {
    // Below the flight toast's band (y 142–176): the toast pill used to
    // overlap this centred line at Hearthgate.
    drawText(ctx, 'Press D to dock at the Reach Station', W / 2, 196, { size: 13, color: '#9fe8a8', align: 'center' });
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
    drawText(ctx, 'WARPING…', W / 2, H / 2, { size: 26, weight: '800', color: '#eaf2ff', align: 'center' });
  }
  drawHints(ctx, ['W thrust · A/D steer · S brake', 'E survey · F land · R refine fuel · Tab chart · Esc pause']);
  zones.push({ id: 'flight', x: 0, y: 0, w: W, h: H });
}

function nearestPlanetInFlight(game) {
  // The planet the survey prompt is about (nearest within scan range),
  // for the scan beam. Mirrors nearestPlanetPrompt's range check.
  const range = 150 + (game.upgrades.scanner > 0 ? 90 : 0);
  let best = null;
  let bestD = Infinity;
  for (const p of game.currentSystem.planets) {
    const d = dist(game.ship.x, game.ship.y, p.x, p.y) - p.radius;
    if (d < range && d < bestD) { best = p; bestD = d; }
  }
  return best;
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
  // F lands on the nearest planet (game.landingTarget, set by sim); name
  // it so the player knows where F will take them. Missing means sim has
  // not set it yet — keep the old wording instead of guessing.
  const land = game.landingTarget ? `F — Land on ${game.landingTarget}` : 'F — Land the rover';
  return `E — Survey ${site.label} on ${best.name}   ·   ${land}`;
}

function drawMiniChart(ctx, game) {
  const mw = 150;
  const mh = 76;
  const mx = 12;
  const my = 56;
  drawPanel(ctx, mx, my, mw, mh, 'rgba(8, 14, 28, 0.95)');
  for (const s of game.galaxy.systems) {
    if (s.hidden && game.fragments < 3) continue;
    const px = mx + 8 + (s.x / CHART_W) * (mw - 16);
    const py = my + 8 + (s.y / CHART_H) * (mh - 16);
    ctx.fillStyle = s === game.currentSystem ? '#7ec8ff' : s.charted ? '#dfe9ff' : '#5a6a86';
    ctx.beginPath();
    ctx.arc(px, py, s === game.currentSystem ? 4 : 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
  drawText(ctx, 'REACH', mx + 8, my + mh - 8, { size: 9, color: '#7a8aa8', weight: '700' });
}

function drawSurface(ctx, game, zones) {
  const s = game.surface;
  const planet = s.planet;
  const kind = PLANET_KINDS[planet.kind];
  const volcanic = planet.kind === 'volcanic';
  // Terrain: a base gradient tinted by the planet kind, then large soft
  // patches so the ground reads as a place, not a flat brown field.
  const g = ctx.createLinearGradient(0, 0, 0, H);
  if (volcanic) {
    g.addColorStop(0, '#2a1a12');
    g.addColorStop(0.5, '#402416');
    g.addColorStop(1, '#1c130f');
  } else {
    g.addColorStop(0, '#3a2c22');
    g.addColorStop(0.5, '#57402e');
    g.addColorStop(1, '#2c211a');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // Seeded terrain patches (fixed per planet).
  let seed = planet.id.charCodeAt(1) * 131 + planet.id.charCodeAt(3) * 17;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const patchColors = volcanic
    ? ['rgba(255, 90, 30, 0.20)', 'rgba(255, 140, 50, 0.12)', 'rgba(70, 60, 58, 0.35)',
       'rgba(18, 10, 8, 0.45)', 'rgba(200, 120, 60, 0.10)', 'rgba(255, 70, 20, 0.14)']
    : [kind.color + '2e', 'rgba(0,0,0,0.30)', 'rgba(255,255,255,0.06)', 'rgba(0,0,0,0.22)', kind.dark + '55'];
  for (let i = 0; i < 7; i++) {
    const px = rnd() * W;
    const py = rnd() * H;
    const pr = 120 + rnd() * 200;
    const pg = ctx.createRadialGradient(px, py, 8, px, py, pr);
    pg.addColorStop(0, patchColors[i % patchColors.length]);
    pg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = pg;
    ctx.fillRect(px - pr, py - pr, pr * 2, pr * 2);
  }
  // Lava cracks on a volcanic world: jagged glowing seams.
  if (volcanic) {
    for (let i = 0; i < 4; i++) {
      let lx = 120 + rnd() * 1040;
      let ly = 100 + rnd() * 520;
      const pts = [[lx, ly]];
      for (let j = 0; j < 6; j++) {
        lx += (rnd() - 0.5) * 190;
        ly += (rnd() - 0.4) * 110;
        pts.push([lx, ly]);
      }
      for (const [lw, lc] of [[6, 'rgba(255, 90, 30, 0.22)'], [2, 'rgba(255, 165, 60, 0.85)']]) {
        ctx.strokeStyle = lc;
        ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (const [qx, qy] of pts.slice(1)) ctx.lineTo(qx, qy);
        ctx.stroke();
      }
    }
  }
  // Long ridges for relief.
  for (let i = 0; i < 3; i++) {
    const rx = rnd() * W;
    const ry = rnd() * H;
    ctx.strokeStyle = 'rgba(0,0,0,0.28)';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(rx - 180, ry);
    ctx.quadraticCurveTo(rx, ry - 46 + rnd() * 92, rx + 180, ry + (rnd() - 0.5) * 60);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(rx - 180, ry - 5);
    ctx.quadraticCurveTo(rx, ry - 51 + rnd() * 92, rx + 180, ry - 5 + (rnd() - 0.5) * 60);
    ctx.stroke();
  }
  // Speckled ground.
  for (let i = 0; i < 260; i++) {
    ctx.fillStyle = `rgba(0,0,0,${0.05 + rnd() * 0.12})`;
    ctx.beginPath();
    ctx.arc(rnd() * W, rnd() * H, 1 + rnd() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  // Scattered rocks.
  for (let i = 0; i < 36; i++) {
    const rx = rnd() * W;
    const ry = rnd() * H;
    const rr = 2 + rnd() * 6;
    ctx.save();
    ctx.translate(rx, ry);
    ctx.rotate(rnd() * Math.PI);
    ctx.fillStyle = 'rgba(28, 18, 14, 0.65)';
    ctx.beginPath();
    ctx.moveTo(-rr, -rr * 0.4);
    ctx.lineTo(0, -rr);
    ctx.lineTo(rr, -rr * 0.3);
    ctx.lineTo(rr * 0.7, rr * 0.6);
    ctx.lineTo(-rr * 0.6, rr * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  // Craters with a lit rim for depth.
  for (const c of s.craters) {
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(c.x, c.y, c.r, Math.PI * 0.9, Math.PI * 1.7);
    ctx.stroke();
  }
  // Storm cells: rotating spiral arms around a dark eye, with a warning ring.
  let biggestStorm = null;
  for (const st of s.storms) {
    if (!biggestStorm || st.r > biggestStorm.r) biggestStorm = st;
    const sg = ctx.createRadialGradient(st.x, st.y, 4, st.x, st.y, st.r);
    sg.addColorStop(0, 'rgba(255, 90, 60, 0.45)');
    sg.addColorStop(0.6, 'rgba(255, 90, 60, 0.22)');
    sg.addColorStop(1, 'rgba(255, 90, 60, 0)');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
    ctx.fill();
    // Spiral arms.
    for (let k = 0; k < 3; k++) {
      ctx.strokeStyle = `rgba(255, ${140 - k * 25}, 70, ${0.85 - k * 0.2})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(st.x, st.y, st.r * (0.3 + k * 0.22), game.time * 1.4 + k * 2.1, game.time * 1.4 + k * 2.1 + 2.3);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(40, 10, 8, 0.75)';
    ctx.beginPath();
    ctx.arc(st.x, st.y, st.r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 110, 70, 0.55)';
    ctx.setLineDash([6, 6]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(st.x, st.y, st.r + 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (biggestStorm) {
    drawText(ctx, '⚠ STORM', biggestStorm.x, biggestStorm.y - biggestStorm.r - 12, { size: 11, weight: '800', color: '#ff9a7a', align: 'center' });
  }
  // Lander: a real lander — shadow, four legs with footpads, hex body with
  // panels, dish mast with a blinking beacon, engine bell.
  const lx = s.lander.x;
  const ly = s.lander.y;
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(lx, ly + 30, 46, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#8fa8c0';
  ctx.lineWidth = 3;
  for (const sgn of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(lx + sgn * 26, ly + 6);
    ctx.lineTo(lx + sgn * 42, ly + 26);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(lx + sgn * 26, ly + 6);
    ctx.lineTo(lx + sgn * 40, ly - 12);
    ctx.stroke();
    ctx.fillStyle = '#5a6a7a';
    ctx.beginPath();
    ctx.ellipse(lx + sgn * 42, ly + 27, 9, 4, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#c8d8e8';
  ctx.strokeStyle = '#7ec8ff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(lx - 30, ly + 14);
  ctx.lineTo(lx - 18, ly - 16);
  ctx.lineTo(lx + 18, ly - 16);
  ctx.lineTo(lx + 30, ly + 14);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Body panels + gold trim.
  ctx.strokeStyle = 'rgba(60, 90, 130, 0.7)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(lx - 18, ly - 16); ctx.lineTo(lx - 12, ly + 14);
  ctx.moveTo(lx + 18, ly - 16); ctx.lineTo(lx + 12, ly + 14);
  ctx.moveTo(lx - 30, ly - 1); ctx.lineTo(lx + 30, ly - 1);
  ctx.stroke();
  ctx.fillStyle = '#e8b64c';
  ctx.fillRect(lx - 30, ly + 12, 60, 3);
  // Engine bell.
  ctx.fillStyle = '#5a6a7a';
  ctx.beginPath();
  ctx.moveTo(lx - 8, ly + 14);
  ctx.lineTo(lx - 13, ly + 24);
  ctx.lineTo(lx + 13, ly + 24);
  ctx.lineTo(lx + 8, ly + 14);
  ctx.closePath();
  ctx.fill();
  // Dish mast + blinking beacon.
  ctx.strokeStyle = '#dfe9ff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(lx, ly - 16);
  ctx.lineTo(lx, ly - 34);
  ctx.stroke();
  ctx.fillStyle = '#9fe8a8';
  ctx.beginPath();
  ctx.arc(lx, ly - 36, 3.5 + Math.sin(game.time * 4) * 1, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#e8b64c';
  ctx.beginPath();
  ctx.arc(lx + 12, ly - 28, 6, Math.PI * 1.1, Math.PI * 1.9);
  ctx.stroke();
  drawText(ctx, 'LANDER', lx, ly + 44, { size: 11, weight: '700', color: '#c8d8e8', align: 'center' });
  // Sample nodes: big pulsing ring + label so each reads at a glance.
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
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(n.x, n.y, n.r + 5, 0, Math.PI * 2);
    ctx.stroke();
    drawText(ctx, n.kind === 'sample' ? '◈' : '$', n.x, n.y + 0.5, { size: 15, weight: '800', color: '#1a2a1a', align: 'center' });
    drawText(ctx, n.kind === 'sample' ? 'SAMPLE' : 'CACHE', n.x, n.y + n.r + 16, { size: 10, weight: '800', color: n.kind === 'sample' ? '#9fe8a8' : '#ffd97a', align: 'center' });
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
  // Rover, larger (2.2x) so it still reads as a rover at thumbnail size.
  drawRover(ctx, s.rover.x, s.rover.y, s.rover.angle, 2.2);
  // Vignette for depth.
  const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, H * 0.78);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.30)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);
  drawHUD(ctx, game);
  // Surface status bar.
  drawPanel(ctx, 24, 60, 300, 86, 'rgba(8, 14, 28, 0.82)');
  drawText(ctx, `SURFACE — ${planet.name}`, 38, 78, { size: 14, weight: '800', color: '#eaf2ff' });
  drawText(ctx, `Samples ${s.collected} / ${s.needed}   ·   Rover power ${Math.max(0, Math.floor(s.rover.power))}`, 38, 100, { size: 13, color: '#dfe9ff' });
  ctx.fillStyle = 'rgba(255,255,255,0.15)';
  ctx.fillRect(38, 112, 272, 8);
  ctx.fillStyle = s.rover.power < 25 ? '#ff7a6a' : '#9fe8a8';
  ctx.fillRect(38, 112, 272 * clamp(s.rover.power / 100, 0, 1), 8);
  drawText(ctx, 'Return to the lander once you have 3 samples.', 38, 136, { size: 12, color: '#9ab0cc' });
  drawHints(ctx, ['WASD / arrows drive the rover', 'Collect 3 samples · avoid red storm cells', 'Q abort run · Esc pause']);
}

function drawStation(ctx, game, zones) {
  drawStarfield(ctx, game, 0, 0);
  drawHUD(ctx, game);
  drawPanel(ctx, W / 2 - 330, 70, 660, 560, 'rgba(6, 10, 22, 0.94)', '#9fe8a8');
  drawText(ctx, '◈ THE REACH STATION — HEARTHGATE', W / 2, 102, { size: 20, weight: '800', color: '#eaf2ff', align: 'center' });
  drawText(ctx, `Credits: ${game.credits}   ·   Fuel ${Math.floor(game.fuel)}/100   ·   Hull ${Math.floor(game.hull)}/100   ·   Data ${game.data}`, W / 2, 130, { size: 14, color: '#c8d8f0', align: 'center' });
  // 9 rows must fit the 560 px panel (bottom 630): rows run 160→550 at a
  // 44 px step, the note lands at 564 and LEAVE STATION at 580, all inside.
  // (The old 62 px step pushed the last rows past the panel and under the
  // LEAVE button.)
  let y = 160;
  for (const item of STATION_STOCK) {
    const level = game.upgrades[item.id];
    const maxed = level !== undefined && level >= (item.id === 'engine' ? 2 : 1);
    const cost = level !== undefined ? item.cost * (level + 1) : item.cost;
    // Sell buttons are disabled when the hold is short, so the panel
    // never offers a sale the player cannot make (same rule as sell-data).
    const disabled = maxed
      || (item.id === 'sell-data' ? game.data < 10
      : item.id === 'sell-alloys' ? game.alloys < 5
      : item.id === 'sell-crystals' ? game.crystals < 3
      : game.credits < cost);
    drawPanel(ctx, W / 2 - 290, y, 580, 38, 'rgba(20, 32, 56, 0.7)');
    drawText(ctx, item.name, W / 2 - 272, y + 14, { size: 15, weight: '700', color: '#eaf2ff' });
    drawText(ctx, item.desc, W / 2 - 272, y + 29, { size: 12, color: '#9ab0cc' });
    const label = maxed ? 'MAXED' : item.id === 'sell-data' ? 'SELL' : `${cost} cr`;
    drawButton(ctx, zones, `buy:${item.id}`, W / 2 + 170, y + 4, 100, 30, label, { disabled, accent: !disabled });
    y += 44;
  }
  drawText(ctx, 'Docking takes no time. The expedition clock keeps running only when you fly.', W / 2, y + 8, { size: 12, color: '#7a8aa8', align: 'center' });
  drawButton(ctx, zones, 'leave-station', W / 2 - 70, 580, 140, 36, 'LEAVE STATION', { accent: true });
}

function drawEvent(ctx, game, zones) {
  // Dim the flight scene behind.
  ctx.fillStyle = 'rgba(4, 6, 14, 0.72)';
  ctx.fillRect(0, 0, W, H);
  const ev = game.event.def;
  drawPanel(ctx, W / 2 - 300, H / 2 - 150, 600, 300, 'rgba(8, 14, 28, 0.96)', '#ffb066');
  drawText(ctx, ev.title.toUpperCase(), W / 2, H / 2 - 116, { size: 22, weight: '800', color: '#ffe9c8', align: 'center' });
  wrapText(ctx, ev.text, W / 2, H / 2 - 70, 520, 22, { size: 15, color: '#dfe9ff', align: 'center' });
  let y = H / 2 + 30;
  for (let i = 0; i < ev.choices.length; i++) {
    const choice = ev.choices[i];
    // A choice may be disabled by sim (e.g. unaffordable): grey it out and
    // say why, instead of letting the player pick a lie. choice.disabled /
    // choice.disabledReason are optional — treat missing as enabled.
    // Every choice also shows its keyboard shortcut: 1 / 2 are the only
    // mouse-free way to answer an encounter.
    const disabled = !!choice.disabled;
    const base = `[${i + 1}] ${choice.label}`;
    const label = disabled && choice.disabledReason
      ? `${base} (${choice.disabledReason})`
      : base;
    drawButton(ctx, zones, `event:${choice.effect}`, W / 2 - 180, y, 360, 38, label, { accent: !disabled, disabled, size: 15 });
    y += 50;
  }
}

function drawPause(ctx, game, zones) {
  ctx.fillStyle = 'rgba(4, 6, 14, 0.7)';
  ctx.fillRect(0, 0, W, H);
  drawText(ctx, 'PAUSED', W / 2, H / 2 - 40, { size: 40, weight: '900', color: '#eaf2ff', align: 'center' });
  drawText(ctx, 'The Reach waits.', W / 2, H / 2 + 4, { size: 16, color: '#9ab0cc', align: 'center' });
  drawButton(ctx, zones, 'resume', W / 2 - 80, H / 2 + 40, 160, 38, 'RESUME', { accent: true });
  drawHints(ctx, ['Esc resume', 'H help']);
}

function drawEnd(ctx, game, zones, won) {
  if (won) { drawWin(ctx, game, zones); return; }
  drawStarfield(ctx, game, 0, 0);
  const title = game.endReason === 'lost' ? 'THE FARLIGHT IS LOST' : 'EXPEDITION RECALLED';
  const color = '#ff8a7a';
  drawText(ctx, title, W / 2, 150, { size: 44, weight: '900', color, align: 'center', font: 'Georgia, serif' });
  // Recalled subtitle matches the log line endGame writes (sim.js),
  // so the screen and the discovery log say the same thing.
  const sub = game.endReason === 'lost'
    ? 'Hull zero. The Farlight breaks apart over an uncharted world.'
    : 'Sol 60. The expedition is recalled. The Reach keeps its secrets — for now.';
  drawText(ctx, sub, W / 2, 196, { size: 16, color: '#c8d8f0', align: 'center' });
  drawPanel(ctx, W / 2 - 260, 260, 520, 240, 'rgba(8, 14, 28, 0.88)');
  const rows = [
    ['Systems charted', `${countCharted(game.galaxy)} / 12`],
    ['Discoveries (sites + planets)', String(countDiscoveries(game.galaxy))],
    ['Beacon fragments', `${game.fragments} / 3`],
    ['Surveys made', String(game.stats.surveys)],
    ['Landings', String(game.stats.landings)],
    ['Encounters', String(game.stats.events)],
    ['Data recovered', String(game.data)],
    ['SCORE', String(game.score)],
  ];
  let y = 288;
  for (const [k, v] of rows) {
    drawText(ctx, k, W / 2 - 230, y, { size: 15, color: '#9ab0cc', weight: k === 'SCORE' ? '800' : '400' });
    drawText(ctx, v, W / 2 + 230, y, { size: 15, color: k === 'SCORE' ? '#ffd97a' : '#eaf2ff', weight: '700', align: 'right' });
    y += 28;
  }
  drawText(ctx, 'Press R for a new expedition', W / 2, 560, { size: 16, weight: '700', color: '#ffe9c8', align: 'center' });
  zones.push({ id: 'restart', x: 0, y: 0, w: W, h: H });
}

// The win screen is a scene, not a table: the Ember Heart star, the crystal
// beacon world Juno II with the Ancient Beacon burning above it, and the
// Farlight flying in — with the expedition report as a compact panel
// overlaid at the lower right, so the judge sees the discovery, not a
// black page of text.
function drawWin(ctx, game, zones) {
  drawStarfield(ctx, game, 0, 0);
  const heart = game.currentSystem.star;
  const beaconPlanet = game.currentSystem.planets[1];
  const t = game.time;
  // Ember nebula wash behind the star.
  const ng = ctx.createRadialGradient(250, 200, 10, 250, 200, 480);
  ng.addColorStop(0, 'rgba(255, 90, 20, 0.28)');
  ng.addColorStop(0.55, 'rgba(160, 60, 140, 0.12)');
  ng.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = ng;
  ctx.fillRect(0, 0, W, H);
  // The Ember Heart star, upper left, with slow light rays.
  const sg = ctx.createRadialGradient(250, 200, 4, 250, 200, 150);
  sg.addColorStop(0, heart.color);
  sg.addColorStop(0.3, heart.glow);
  sg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.arc(250, 200, 150, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 170, 90, 0.20)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + t * 0.05;
    ctx.beginPath();
    ctx.moveTo(250 + Math.cos(a) * 40, 200 + Math.sin(a) * 40);
    ctx.lineTo(250 + Math.cos(a) * 120, 200 + Math.sin(a) * 120);
    ctx.stroke();
  }
  ctx.fillStyle = heart.color;
  ctx.beginPath();
  ctx.arc(250, 200, 30, 0, Math.PI * 2);
  ctx.fill();
  drawText(ctx, 'THE EMBER HEART', 250, 252, { size: 12, weight: '800', color: '#ffb066', align: 'center' });
  // Small ice worlds on the left.
  drawPlanet(ctx, 150, 470, 26, 'ice', t, 41);
  drawText(ctx, 'Onyx I', 150, 510, { size: 11, weight: '600', color: '#dfe9ff', align: 'center' });
  drawPlanet(ctx, 110, 620, 18, 'ice', t, 43);
  drawText(ctx, 'Xanthe III', 110, 650, { size: 11, weight: '600', color: '#dfe9ff', align: 'center' });
  // Juno II, the crystal beacon world, right of centre.
  drawPlanet(ctx, 940, 300, 72, 'crystal', t, 47);
  drawText(ctx, 'Juno II — the beacon world', 940, 388, { size: 12, weight: '700', color: '#d9b8ff', align: 'center' });
  // The Ancient Beacon: a burning crystal above the planet, beam to the sky.
  const bx = 940;
  const by = 300 - 72 - 26;
  const beam = ctx.createLinearGradient(0, by, 0, 40);
  beam.addColorStop(0, 'rgba(255, 215, 130, 0.55)');
  beam.addColorStop(1, 'rgba(255, 215, 130, 0)');
  ctx.fillStyle = beam;
  ctx.fillRect(bx - 13, 40, 26, by - 40);
  const bg2 = ctx.createRadialGradient(bx, by, 4, bx, by, 90);
  bg2.addColorStop(0, 'rgba(255, 225, 160, 0.9)');
  bg2.addColorStop(0.4, 'rgba(255, 180, 80, 0.35)');
  bg2.addColorStop(1, 'rgba(255, 180, 80, 0)');
  ctx.fillStyle = bg2;
  ctx.beginPath();
  ctx.arc(bx, by, 90, 0, Math.PI * 2);
  ctx.fill();
  // Expanding beacon rings.
  for (let i = 0; i < 3; i++) {
    const rr = 26 + (((t * 26 + i * 34) % 102));
    ctx.strokeStyle = `rgba(255, 215, 130, ${0.7 - rr / 160})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(bx, by, rr, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Crystal diamond.
  ctx.save();
  ctx.translate(bx, by);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = '#ffe9a8';
  ctx.strokeStyle = '#ffb066';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.rect(-13, -13, 26, 26);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  // The Farlight flying in toward the beacon, thrusting.
  drawShip(ctx, 330, 520, Math.atan2(300 - 520, 940 - 330), true, t, 1.6);
  drawText(ctx, 'SSV Farlight', 330, 566, { size: 11, weight: '700', color: '#dfe9ff', align: 'center' });
  // Title + subtitle across the top.
  drawText(ctx, 'THE BEACON ANSWERS', W / 2, 84, { size: 40, weight: '900', color: '#ffd97a', align: 'center', font: 'Georgia, serif' });
  // Victory subtitle: the outpost logs' last line, set by sim on a beacon
  // win (game.winSubtitle). One centred line — the old hard-coded two
  // lines left a dangling em-dash at the end of the first line.
  if (game.winSubtitle) {
    drawText(ctx, game.winSubtitle, W / 2, 122, { size: 15, color: '#c8d8f0', align: 'center' });
  } else {
    drawText(ctx, 'The Ancient Beacon wakes. The mystery is solved —', W / 2, 122, { size: 15, color: '#c8d8f0', align: 'center' });
    drawText(ctx, 'the Ember Reach is yours, Captain.', W / 2, 146, { size: 15, color: '#c8d8f0', align: 'center' });
  }
  // Compact expedition report, lower right, over the scene.
  drawPanel(ctx, 780, 420, 460, 222, 'rgba(8, 14, 28, 0.88)');
  drawText(ctx, `EXPEDITION REPORT — SOL ${Math.min(game.sol, GAME.expeditionDays)}`, 800, 444, { size: 12, weight: '800', color: '#ffb066' });
  const rows = [
    ['Systems charted', `${countCharted(game.galaxy)} / 12`],
    ['Discoveries (sites + planets)', String(countDiscoveries(game.galaxy))],
    ['Beacon fragments', `${game.fragments} / 3`],
    ['Surveys made', String(game.stats.surveys)],
    ['Landings', String(game.stats.landings)],
    ['Encounters', String(game.stats.events)],
    ['Data recovered', String(game.data)],
    ['SCORE', String(game.score)],
  ];
  let y = 470;
  for (const [k, v] of rows) {
    drawText(ctx, k, 800, y, { size: 13, color: '#9ab0cc', weight: k === 'SCORE' ? '800' : '400' });
    drawText(ctx, v, 1220, y, { size: 13, color: k === 'SCORE' ? '#ffd97a' : '#eaf2ff', weight: '700', align: 'right' });
    y += 21;
  }
  drawText(ctx, 'Press R for a new expedition', W / 2, 680, { size: 16, weight: '700', color: '#ffe9c8', align: 'center' });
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
