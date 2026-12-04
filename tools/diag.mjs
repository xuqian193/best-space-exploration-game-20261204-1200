// Diagnose: load the game in the live Chrome tab and report console errors
// + a canvas pixel sample.
const CDP_HTTP = 'http://127.0.0.1:9341';
const target = await (await fetch(`${CDP_HTTP}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0;
const pending = new Map();
const consoleMsgs = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  else if (m.method === 'Runtime.consoleAPICalled') consoleMsgs.push(m.params.type + ': ' + (m.params.args || []).map((a) => a.value ?? a.description ?? '').join(' '));
  else if (m.method === 'Runtime.exceptionThrown') consoleMsgs.push('EXCEPTION: ' + JSON.stringify(m.params.exceptionDetails).slice(0, 900));
};
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
const url = process.argv[2] || 'http://127.0.0.1:8901/index.html?shot=title&seed=1';
await send('Page.navigate', { url });
await sleep(2500);
const evalRes = await send('Runtime.evaluate', {
  expression: `(() => { const c = document.getElementById('game'); if (!c) return 'NO CANVAS'; const x = c.getContext('2d'); const d = x.getImageData(0, 0, 1280, 720).data; let nonBlack = 0; for (let i = 0; i < d.length; i += 400) { if (d[i] + d[i+1] + d[i+2] > 30) nonBlack++; } return JSON.stringify({ title: document.title, canvas: c.width + 'x' + c.height, nonBlackSamples: nonBlack, status: document.getElementById('status')?.textContent }); })()`,
  returnByValue: true,
});
console.log('EVAL:', evalRes.result?.result?.value);
console.log('CONSOLE:', JSON.stringify(consoleMsgs.slice(0, 10), null, 1));
process.exit(0);
