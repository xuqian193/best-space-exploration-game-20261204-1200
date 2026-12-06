// Farlight boot + game loop: wires input, simulation, rendering and audio.
// Also honours ?shot=<name>&seed=<n> for screenshot staging.
import { GAME, TUNE } from './config.js';
import {
  createGame, addLog, pushNotice, startWarp, finishWarp, surveySite, refineFuel,
  startSurface, abortSurface, updateSurface, updateFlight, nearestPlanetInRange,
  buyAtStation, applyEventChoice, checkExpeditionEnd, endGame, damageHull,
  refreshStranded,
} from './sim.js';
import { render } from './render.js';
import { createInput, attachInput, wasPressed, consumeClick, endFrame } from './input.js';
import { createAudio, playClick, playPickup, playSurvey, playWarp, playAlarm, playWin, playLose, playLand, setEngine, setMuted } from './audio.js';
import { stageShot } from './shots.js';

const canvas = document.getElementById('game');
const statusEl = document.getElementById('status');
const ctx = canvas.getContext('2d');

function fitCanvas() {
  const scale = Math.min(window.innerWidth / GAME.width, window.innerHeight / GAME.height);
  canvas.style.width = `${Math.floor(GAME.width * scale)}px`;
  canvas.style.height = `${Math.floor(GAME.height * scale)}px`;
}
canvas.width = GAME.width;
canvas.height = GAME.height;
window.addEventListener('resize', fitCanvas);
fitCanvas();

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seed = parseInt(params.get('seed') || '1', 10) || 1;
// ?seed=<n> pins the galaxy for testing; without it each expedition is new.
let game = shot ? stageShot(shot, seed) : createGame(params.has('seed') ? seed : Date.now() % 2147483647);
// Debug hook for playtesting (read-only state inspection, no gameplay effect).
window.__farlight = { get state() { return game; }, get zones() { return zones; } };
const input = createInput();
attachInput(input, canvas);
const audio = createAudio();
audio.muted = !!shot;

let zones = [];
let last = performance.now();
let statusText = '';

function setStatus(text) {
  if (text !== statusText) {
    statusText = text;
    if (statusEl) statusEl.textContent = text;
  }
}

function newGame() {
  game = createGame(Date.now() % 2147483647);
  game.mode = 'chart';
  addLog(game, 'Expedition begins. Chart the Ember Reach.');
}

function handleZones() {
  const click = consumeClick(input);
  if (!click) return;
  for (const z of zones) {
    if (z.disabled) continue;
    if (click.x >= z.x && click.x <= z.x + z.w && click.y >= z.y && click.y <= z.y + z.h) {
      handleZone(z.id, z.data);
      return;
    }
  }
}

function handleZone(id, data) {
  if (id === 'start') {
    playClick(audio);
    game.mode = 'chart';
    addLog(game, 'Expedition begins. Chart the Ember Reach.');
    return;
  }
  if (id === 'restart') {
    newGame();
    return;
  }
  if (id === 'resume') {
    game.mode = game.modeBeforePause;
    return;
  }
  if (id === 'warp') {
    const sys = game.galaxy.systems.find((s) => s.id === data);
    if (!sys) return;
    if (startWarp(game, sys)) playWarp(audio);
    return;
  }
  if (id === 'leave-station') {
    playClick(audio);
    game.mode = 'flight';
    return;
  }
  if (id.startsWith('buy:')) {
    const r = buyAtStation(game, id.slice(4));
    if (r.ok) { playPickup(audio); pushNotice(game, r.text); }
    else pushNotice(game, r.why);
    return;
  }
  if (id.startsWith('event:')) {
    playClick(audio);
    applyEventChoice(game, id.slice(6));
  }
}

function globalKeys() {
  if (wasPressed(input, 'KeyM')) {
    game.muted = !game.muted;
    setMuted(audio, game.muted);
    pushNotice(game, game.muted ? 'Sound off.' : 'Sound on.');
  }
  if (wasPressed(input, 'KeyH')) game.showHelp = !game.showHelp;
  if (wasPressed(input, 'Escape')) {
    if (game.showHelp) { game.showHelp = false; return; }
    if (game.mode === 'pause') { game.mode = game.modeBeforePause; return; }
    if (['flight', 'chart', 'surface'].includes(game.mode)) {
      game.modeBeforePause = game.mode;
      game.mode = 'pause';
    }
  }
  if (wasPressed(input, 'Enter') || wasPressed(input, 'NumpadEnter')) {
    if (game.mode === 'title') {
      game.mode = 'chart';
      addLog(game, 'Expedition begins. Chart the Ember Reach.');
    }
  }
  if (wasPressed(input, 'KeyR')) {
    if (game.mode === 'over' || game.mode === 'win') newGame();
    else if (game.mode === 'flight') {
      // Refine helium-3, or — with no helium — emergency synthesis for
      // 40 credits. A failed refine now says why instead of staying silent.
      const r = refineFuel(game);
      if (!r.ok) pushNotice(game, r.why);
    }
  }
}

function modeKeys(dt) {
  if (game.mode === 'chart') {
    if (wasPressed(input, 'Tab')) game.mode = 'flight';
    if (wasPressed(input, 'KeyD') && game.currentSystem.hasStation) game.mode = 'station';
  } else if (game.mode === 'flight') {
    if (wasPressed(input, 'Tab')) game.mode = 'chart';
    if (wasPressed(input, 'KeyD') && game.currentSystem.hasStation) game.mode = 'station';
    if (wasPressed(input, 'KeyE')) {
      const planet = nearestPlanetInRange(game);
      if (planet) {
        const r = surveySite(game, planet);
        if (r.ok) playSurvey(audio);
        else pushNotice(game, r.why);
      } else {
        pushNotice(game, 'No planet in scan range. Fly closer.');
      }
    }
    if (wasPressed(input, 'KeyF')) {
      const planet = nearestPlanetInRange(game);
      game.landingTarget = planet ? planet.name : null;
      if (planet) {
        const r = startSurface(game, planet);
        if (r.ok) playLand(audio);
        else pushNotice(game, r.why);
      } else {
        pushNotice(game, 'No planet in range to land on.');
      }
    }
  } else if (game.mode === 'surface') {
    // Q aborts the surface run early: samples kept, half a sol, no beacon.
    if (wasPressed(input, 'KeyQ')) abortSurface(game);
  } else if (game.mode === 'event') {
    // Encounters answer to 1 / 2 as well as to clicks — the only
    // mouse-only interaction in the game otherwise. A disabled choice
    // refuses itself inside applyEventChoice, so the keys cannot force it.
    const choices = game.event ? game.event.def.choices : [];
    if ((wasPressed(input, 'Digit1') || wasPressed(input, 'Numpad1')) && choices[0]) {
      applyEventChoice(game, choices[0].effect);
    }
    if ((wasPressed(input, 'Digit2') || wasPressed(input, 'Numpad2')) && choices[1]) {
      applyEventChoice(game, choices[1].effect);
    }
  }
}

function gameLoop(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  // Toasts tick down in every mode (chart, station, pause included), so a
  // message can never stick on screen forever; the stranded flag is
  // recomputed every frame for the same reason.
  if (game.messageT > 0) game.messageT -= dt;
  refreshStranded(game);
  globalKeys();
  modeKeys(dt);
  handleZones();
  // A warp counts down in chart and flight alike: starting one from the
  // chart must still arrive (finishWarp switches to flight). It does NOT
  // count down while paused — Esc has to mean something.
  if (game.warpAnim > 0 && game.mode !== 'pause') {
    game.warpAnim -= dt;
    if (game.warpAnim <= 0) {
      const ev = finishWarp(game);
      if (!ev) playWarp(audio);
      else playAlarm(audio);
    }
  }
  if (game.mode === 'flight') {
    updateFlight(game, dt, input);
    setEngine(audio, game.ship.thrusting && !game.muted);
    if (game.mode === 'win') playWin(audio);
    if (game.mode === 'over') playLose(audio);
  } else if (game.mode === 'surface') {
    updateSurface(game, dt, input);
    setEngine(audio, false);
  } else if (game.mode === 'chart' || game.mode === 'title') {
    game.time += dt;
    setEngine(audio, false);
  }
  if (game.mode === 'over' || game.mode === 'win') setEngine(audio, false);
  zones = render(ctx, game, input);
  // Screen-reader status line.
  const modeText = {
    title: 'Farlight title screen. Press Enter to begin.',
    chart: `Star chart. ${game.currentSystem.name}. Sol ${game.sol} of 60. Fuel ${Math.floor(game.fuel)}.`,
    flight: `Flying in ${game.currentSystem.name}. Sol ${game.sol}. Fuel ${Math.floor(game.fuel)}, hull ${Math.floor(game.hull)}.`,
    surface: 'Rover on the surface. Collect samples and return to the lander.',
    station: 'Docked at the Reach Station.',
    event: 'An encounter needs your decision.',
    pause: 'Paused.',
    over: 'Expedition over.',
    win: 'Expedition complete — the beacon answers.',
  };
  setStatus(modeText[game.mode] || '');
  endFrame(input);
  requestAnimationFrame(gameLoop);
}

requestAnimationFrame(gameLoop);
