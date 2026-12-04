// Synthesized sound effects via WebAudio. No audio files: every sound is
// generated at run time, so the game ships zero audio assets.
export function createAudio() {
  return {
    ctx: null,
    master: null,
    muted: false,
    engineNodes: null,
  };
}

function ensureCtx(audio) {
  if (!audio.ctx) {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      audio.ctx = new AC();
      audio.master = audio.ctx.createGain();
      audio.master.gain.value = 0.5;
      audio.master.connect(audio.ctx.destination);
    } catch {
      audio.ctx = null;
    }
  }
  if (audio.ctx && audio.ctx.state === 'suspended') audio.ctx.resume();
  return audio.ctx;
}

function tone(audio, { freq = 440, freqEnd = null, dur = 0.15, type = 'sine', vol = 0.2, when = 0 }) {
  const ctx = ensureCtx(audio);
  if (!ctx || audio.muted) return;
  const t0 = ctx.currentTime + when;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (freqEnd !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(1, freqEnd), t0 + dur);
  gain.gain.setValueAtTime(0, t0);
  gain.gain.linearRampToValueAtTime(vol, t0 + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain);
  gain.connect(audio.master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

export function playClick(audio) { tone(audio, { freq: 660, dur: 0.06, type: 'square', vol: 0.08 }); }
export function playPickup(audio) {
  tone(audio, { freq: 520, dur: 0.1, vol: 0.16 });
  tone(audio, { freq: 780, dur: 0.14, vol: 0.16, when: 0.08 });
}
export function playSurvey(audio) {
  tone(audio, { freq: 440, freqEnd: 880, dur: 0.35, type: 'triangle', vol: 0.14 });
  tone(audio, { freq: 1320, dur: 0.12, vol: 0.1, when: 0.3 });
}
export function playWarp(audio) {
  tone(audio, { freq: 180, freqEnd: 1400, dur: 0.7, type: 'sawtooth', vol: 0.1 });
  tone(audio, { freq: 90, freqEnd: 700, dur: 0.7, type: 'sine', vol: 0.12 });
}
export function playAlarm(audio) {
  tone(audio, { freq: 220, dur: 0.18, type: 'square', vol: 0.12 });
  tone(audio, { freq: 220, dur: 0.18, type: 'square', vol: 0.12, when: 0.22 });
}
export function playWin(audio) {
  [523, 659, 784, 1047].forEach((f, i) => tone(audio, { freq: f, dur: 0.3, vol: 0.14, when: i * 0.14 }));
}
export function playLose(audio) {
  [392, 330, 262, 196].forEach((f, i) => tone(audio, { freq: f, dur: 0.35, type: 'triangle', vol: 0.14, when: i * 0.16 }));
}
export function playLand(audio) {
  tone(audio, { freq: 300, freqEnd: 120, dur: 0.4, type: 'triangle', vol: 0.16 });
}

// Engine hum while thrusting: a low sawtooth whose gain follows thrust.
export function setEngine(audio, on) {
  const ctx = ensureCtx(audio);
  if (!ctx) return;
  if (on && !audio.engineNodes) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    osc.type = 'sawtooth';
    osc.frequency.value = 55;
    filter.type = 'lowpass';
    filter.frequency.value = 220;
    gain.gain.value = audio.muted ? 0 : 0.05;
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(audio.master);
    osc.start();
    audio.engineNodes = { osc, gain };
  } else if (!on && audio.engineNodes) {
    try { audio.engineNodes.osc.stop(); } catch { /* already stopped */ }
    audio.engineNodes = null;
  } else if (audio.engineNodes) {
    audio.engineNodes.gain.gain.value = audio.muted ? 0 : 0.05;
  }
}

export function setMuted(audio, muted) {
  audio.muted = muted;
  if (audio.master) audio.master.gain.value = muted ? 0 : 0.5;
  if (audio.engineNodes) audio.engineNodes.gain.gain.value = muted ? 0 : 0.05;
}
