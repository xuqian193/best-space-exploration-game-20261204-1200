// Render regression tests (render.js): the event screen used to freeze the
// whole game (drawEvent read ev.def.choices on an already-unwrapped def),
// so these tests render real frames through render() with a minimal mock
// 2D context instead of trusting the logic layer alone. Run with:
//   node --test tests/render.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../game/src/sim.js';
import { EVENTS } from '../game/src/config.js';
import { render } from '../game/src/render.js';
import { stageShot } from '../game/src/shots.js';
import { generateGalaxy } from '../game/src/world.js';

// Minimal 2D context: records every fillText call and answers measureText
// with a fixed per-character width, so render code can run in Node.
function makeCtx() {
  const gradient = { addColorStop() {} };
  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'middle',
    globalAlpha: 1,
    texts: [],
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    scale() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    ellipse() {},
    rect() {},
    roundRect() {},
    quadraticCurveTo() {},
    clip() {},
    fill() {},
    stroke() {},
    fillRect() {},
    clearRect() {},
    setLineDash() {},
    createRadialGradient() { return gradient; },
    createLinearGradient() { return gradient; },
    measureText(s) { return { width: String(s).length * 7 }; },
    fillText(str, x, y) { this.texts.push({ str: String(str), x, y, font: this.font }); },
  };
  return ctx;
}

const noMouse = { mouse: { x: -9999, y: -9999 } };
const said = (ctx, needle) => ctx.texts.some((t) => t.str.includes(needle));

test('event: every encounter renders one frame without throwing', () => {
  for (const def of EVENTS) {
    const game = createGame(1);
    game.event = { def, stage: 'offer' };
    game.mode = 'event';
    const zones = render(makeCtx(), game, noMouse);
    const buttons = zones.filter((z) => z.id.startsWith('event:'));
    assert.equal(buttons.length, def.choices.length, `${def.id} should draw one button per choice`);
  }
});

test('event: a disabled choice renders greyed out with its reason', () => {
  const def = structuredClone(EVENTS.find((e) => e.id === 'raider'));
  def.choices[0].disabled = true;
  def.choices[0].disabledReason = "can't afford";
  const game = createGame(1);
  game.credits = 10;
  game.event = { def, stage: 'offer' };
  game.mode = 'event';
  const ctx = makeCtx();
  const zones = render(ctx, game, noMouse);
  const pay = zones.find((z) => z.id === 'event:raider_pay');
  assert.ok(pay, 'pay button zone exists');
  assert.equal(pay.disabled, true, 'pay button is disabled');
  assert.ok(said(ctx, "Pay 40 credits (can't afford)"), 'label carries the reason');
  const run = zones.find((z) => z.id === 'event:raider_run');
  assert.equal(run.disabled, false, 'the other choice stays enabled');
});

test('HUD: the heart-wakes countdown shows beside SOL and turns urgent late', () => {
  const game = createGame(1);
  game.mode = 'flight';
  const ctx = makeCtx();
  render(ctx, game, noMouse);
  assert.ok(said(ctx, 'THE HEART WAKES IN 59 SOL'), 'sol 1 counts down from 59');
  game.sol = 57;
  const late = makeCtx();
  render(late, game, noMouse);
  assert.ok(said(late, 'THE HEART WAKES IN 3 SOL'), 'sol 57 leaves 3 sols');
  const urgent = late.texts.find((t) => t.str.includes('THE HEART WAKES IN 3 SOL'));
  assert.equal(urgent.font.includes('700'), true, 'urgent countdown is bold');
});

test('HUD: STRANDED banner draws only when the expedition is stranded', () => {
  const game = createGame(1);
  game.mode = 'flight';
  const plain = makeCtx();
  render(plain, game, noMouse);
  assert.equal(said(plain, 'STRANDED'), false, 'no banner when fuel remains');
  game.stranded = true;
  const stuck = makeCtx();
  render(stuck, game, noMouse);
  assert.ok(said(stuck, 'STRANDED — no fuel to warp'), 'banner names the problem');
});

test('flight prompt: F names the landing target when sim sets one', () => {
  const game = stageShot('flight', 1);
  const plain = makeCtx();
  render(plain, game, noMouse);
  assert.ok(said(plain, 'F — Land the rover'), 'no target set: old wording kept');
  game.landingTarget = 'Quill III';
  const named = makeCtx();
  render(named, game, noMouse);
  assert.ok(said(named, 'F — Land on Quill III'), 'prompt names the landing planet');
});

test('chart hover: tooltip shows the return leg priced by chartRoute', () => {
  const galaxy = generateGalaxy(1);
  const voss = galaxy.systems[1];
  const hover = { mouse: { x: 40 + voss.x, y: 96 + voss.y } };
  const rich = createGame(1);
  rich.mode = 'chart';
  rich.fuel = 100;
  const ctx = makeCtx();
  render(ctx, rich, hover);
  assert.ok(said(ctx, 'Warp: 38 fuel'), 'outbound leg priced');
  assert.ok(said(ctx, 'Return: 38 fuel'), 'return leg priced when affordable');
  const poor = createGame(1);
  poor.mode = 'chart';
  poor.fuel = 30;
  const ctx2 = makeCtx();
  render(ctx2, poor, hover);
  assert.ok(said(ctx2, 'No fuel for the trip home'), 'stranding warning when the return is unaffordable');
});

test('event: choices show their keyboard shortcuts', () => {
  const def = structuredClone(EVENTS.find((e) => e.id === 'raider'));
  const game = createGame(1);
  game.event = { def, stage: 'offer' };
  game.mode = 'event';
  const ctx = makeCtx();
  render(ctx, game, noMouse);
  assert.ok(said(ctx, '[1] Pay 40 credits'), 'first choice shows [1]');
  assert.ok(said(ctx, '[2] Outrun them'), 'second choice shows [2]');
});

test('win: the victory subtitle is the outpost logs\' last line', () => {
  const game = stageShot('beacon', 1);
  assert.equal(game.mode, 'win', 'beacon staging ends in a real win');
  assert.equal(game.winSubtitle, 'It waited a century. Now we answer.');
  const ctx = makeCtx();
  render(ctx, game, noMouse);
  assert.ok(said(ctx, 'It waited a century. Now we answer.'), 'finale line is drawn on the win screen');
  assert.equal(said(ctx, 'The Ancient Beacon wakes'), false, 'old hard-coded subtitle is gone');
});

test('log panel: at most 6 entries draw, the 7th never renders', () => {
  const game = createGame(1);
  game.mode = 'flight';
  for (let i = 0; i < 8; i++) game.log.push({ sol: 1, text: `ENTRY-${i}` });
  // addLog unshifts (newest first); push above keeps insertion order, so
  // slice(0, 6) must draw ENTRY-0..ENTRY-5 and never ENTRY-6/ENTRY-7.
  const ctx = makeCtx();
  render(ctx, game, noMouse);
  for (let i = 0; i < 6; i++) assert.ok(said(ctx, `ENTRY-${i}`), `entry ${i} is drawn`);
  assert.equal(said(ctx, 'ENTRY-6'), false, '7th entry is not drawn');
  assert.equal(said(ctx, 'ENTRY-7'), false, '8th entry is not drawn');
});

test('station: sell-alloys / sell-crystals are disabled when the hold is empty', () => {
  const game = createGame(1);
  game.mode = 'station';
  game.alloys = 0;
  game.crystals = 0;
  game.data = 0;
  let zones = render(makeCtx(), game, noMouse);
  assert.equal(zones.find((z) => z.id === 'buy:sell-alloys').disabled, true, 'no alloys: sell-alloys greyed');
  assert.equal(zones.find((z) => z.id === 'buy:sell-crystals').disabled, true, 'no crystals: sell-crystals greyed');
  assert.equal(zones.find((z) => z.id === 'buy:sell-data').disabled, true, 'no data: sell-data greyed (old rule)');
  game.alloys = 5;
  game.crystals = 3;
  game.data = 10;
  zones = render(makeCtx(), game, noMouse);
  assert.equal(zones.find((z) => z.id === 'buy:sell-alloys').disabled, false, '5 alloys: sell-alloys live');
  assert.equal(zones.find((z) => z.id === 'buy:sell-crystals').disabled, false, '3 crystals: sell-crystals live');
});

test('help: Q abort and R emergency synthesis are documented', () => {
  const game = createGame(1);
  game.mode = 'flight';
  game.showHelp = true;
  const ctx = makeCtx();
  render(ctx, game, noMouse);
  assert.ok(said(ctx, 'Q aborts the run'), 'help names the Q abort');
  assert.ok(said(ctx, '40 cr for 20 fuel'), 'help names the R emergency synthesis');
  assert.ok(said(ctx, 'M mute · H help · Esc pause'), 'last help line still draws');
});

test('flight: slingshot arc and golden trail render without throwing', () => {
  const game = stageShot('flight', 1);
  assert.ok(game.message.includes('SLINGSHOT'), 'staged flight carries the slingshot toast');
  assert.ok(game.slingshotTrail.length > 0, 'staged flight carries the golden trail');
  const ctx = makeCtx();
  const zones = render(ctx, game, noMouse);
  assert.ok(Array.isArray(zones), 'frame renders');
  assert.ok(said(ctx, 'SLINGSHOT'), 'the arc label draws');
  assert.ok(said(ctx, 'SLINGSHOT! +18 fuel saved'), 'the toast draws');
});

test('staged shots: title, flight, surface and beacon each render a frame', () => {
  for (const shot of ['title', 'flight', 'surface', 'beacon']) {
    const game = stageShot(shot, 1);
    const zones = render(makeCtx(), game, noMouse);
    assert.ok(Array.isArray(zones), `${shot} returns zones`);
  }
  const beacon = stageShot('beacon', 1);
  assert.equal(beacon.mode, 'win', 'beacon staging ends in a real win');
  assert.equal(beacon.stats.landings, 2, 'beacon win includes the rover landing');
});
