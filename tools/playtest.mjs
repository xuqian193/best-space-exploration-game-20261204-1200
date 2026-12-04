// Farlight interactive playtest: drives the real game in Chrome via CDP
// (clicks + keys, no staging) and saves state snapshots + screenshots to
// /tmp/farlight-playtest/. Usage: node tools/playtest.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = '/tmp/farlight-playtest';
mkdirSync(OUT, { recursive: true });
const CDP_HTTP = 'http://127.0.0.1:9341';
const GAME_URL = `file://${join(ROOT, 'game', 'index.html')}?seed=1`;

// Voss (systems[1]) chart position for seed 1, from world generation.
import { generateGalaxy } from '../game/src/world.js';
import { CHART_W, CHART_H } from '../game/src/world.js';
const galaxy = generateGalaxy(1);
const voss = galaxy.systems[1];
const vossScreen = { x: 40 + voss.x, y: 96 + voss.y };
console.log('Voss chart pos:', vossScreen, 'name:', voss.name);

const target = await (await fetch(`${CDP_HTTP}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
let msgId = 0;
const pending = new Map();
const errors = [];
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  else if (msg.method === 'Runtime.exceptionThrown') errors.push(JSON.stringify(msg.params.exceptionDetails).slice(0, 400));
};
const send = (method, params = {}) => new Promise((resolve) => { const i = ++msgId; pending.set(i, resolve); ws.send(JSON.stringify({ id: i, method, params })); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const state = async () => {
  const r = await send('Runtime.evaluate', { expression: `(() => { const g = window.__farlight.state; return JSON.stringify({ mode: g.mode, sol: g.sol, fuel: Math.floor(g.fuel), hull: Math.floor(g.hull), credits: g.credits, system: g.currentSystem.name, log: g.log.slice(0, 3).map(e => e.text), ship: [Math.round(g.ship.x), Math.round(g.ship.y)], fragments: g.fragments }); })()`, returnByValue: true });
  return r.result?.result?.value;
};
const shot = async (name) => {
  const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 85 });
  writeFileSync(join(OUT, name), Buffer.from(r.result.data, 'base64'));
  console.log('saved', name);
};
const key = async (code, keyName, ms = 120) => {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', code, key: keyName });
  await sleep(ms);
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: keyName });
};
const click = async (x, y) => {
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
};

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: GAME_URL });
await sleep(1500);
console.log('1 title:', await state());
await shot('p1-title.jpg');
// Start the game with Enter.
await key('Enter', 'Enter');
await sleep(500);
console.log('2 chart:', await state());
await shot('p2-chart.jpg');
// Warp to Voss by clicking its node.
await click(vossScreen.x, vossScreen.y);
await sleep(2500);
console.log('3 flight after warp:', await state());
await shot('p3-flight.jpg');
// Thrust forward for 2s (hold W via raw key events).
await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyW', key: 'w' });
await sleep(2000);
await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyW', key: 'w' });
console.log('4 after thrust:', await state());
await shot('p4-thrust.jpg');
// Open help, then close it.
await key('KeyH', 'h');
await sleep(400);
await shot('p5-help.jpg');
await key('KeyH', 'h');
await sleep(200);
// Pause, then resume.
await key('Escape', 'Escape');
await sleep(400);
console.log('5 paused:', await state());
await shot('p6-pause.jpg');
await key('Escape', 'Escape');
await sleep(400);
console.log('6 resumed:', await state());
// Back to chart.
await key('Tab', 'Tab');
await sleep(400);
console.log('7 chart again:', await state());
await shot('p7-chart2.jpg');
console.log('page errors:', errors.length ? errors : 'none');
process.exit(0);
