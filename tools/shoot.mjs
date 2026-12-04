// Farlight screenshot runner (no dependencies): captures the four staged
// shots from shots.json via raw CDP over the built-in WebSocket client.
// Uses file:// URLs: this Chrome build blocks http://127.0.0.1 navigation
// (Local Network Access checks), and file access for modules needs the
// --allow-file-access-from-files launch flag. Usage: node tools/shoot.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SHOTS = JSON.parse(readFileSync(join(ROOT, 'shots.json'), 'utf8'));
const CDP_HTTP = 'http://127.0.0.1:9341';
const GAME_URL = `file://${join(ROOT, 'game', 'index.html')}`;

const target = await (await fetch(`${CDP_HTTP}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.onopen = resolve;
  ws.onerror = reject;
});
let msgId = 0;
const pending = new Map();
const events = [];
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  } else if (msg.method) {
    events.push(msg);
  }
};
function send(method, params = {}) {
  return new Promise((resolve) => {
    const id = ++msgId;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });

for (const shot of SHOTS) {
  const url = `${GAME_URL}${shot.query}`;
  await send('Page.navigate', { url });
  await sleep(2200);
  const shotRes = await send('Page.captureScreenshot', { format: 'jpeg', quality: 85 });
  const out = join(ROOT, 'screenshots', shot.name);
  writeFileSync(out, Buffer.from(shotRes.result.data, 'base64'));
  console.log(`shot ${shot.name} <- ${shot.query}`);
  const errs = events.filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error'));
  for (const e of errs) console.log('  page error:', JSON.stringify(e.params).slice(0, 300));
  events.length = 0;
}
ws.close();
console.log('done');
process.exit(0);
