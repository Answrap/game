// Tiny synthesized sound kit: no audio files needed.
let ctx = null, master = null, noiseBuf = null;

export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.7;
    master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
}

function env(node, t, a, peak, dur) {
  node.gain.setValueAtTime(0.0001, t);
  node.gain.exponentialRampToValueAtTime(peak, t + a);
  node.gain.exponentialRampToValueAtTime(0.0001, t + dur);
}

function noise(dur, freq, q, peak, type = 'bandpass') {
  const t = ctx.currentTime;
  const src = ctx.createBufferSource(); src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain(); env(g, t, 0.002, peak, dur);
  src.connect(f).connect(g).connect(master);
  src.start(t); src.stop(t + dur + 0.05);
}

function tone(f0, f1, dur, peak, type = 'square', delay = 0) {
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t + dur);
  const g = ctx.createGain(); env(g, t, 0.004, peak, dur);
  o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.05);
}

export const sfx = {
  shot() { if (!ctx) return; noise(0.18, 1800, 0.7, 0.9); tone(180, 40, 0.16, 0.6, 'triangle'); },
  empty() { if (!ctx) return; tone(1400, 1200, 0.03, 0.25, 'square'); },
  // timed to the reload animation: mag out, mag in, slide release
  reload(dur = 1.5, slide = false) {
    if (!ctx) return;
    setTimeout(() => ctx && (noise(0.04, 3200, 3, 0.35), tone(700, 500, 0.04, 0.15)), dur * 180);
    setTimeout(() => ctx && (noise(0.07, 1800, 2, 0.6), tone(220, 120, 0.06, 0.35, 'triangle')), dur * 600);
    if (slide) setTimeout(() => ctx && (noise(0.06, 2600, 2, 0.55), tone(1000, 600, 0.05, 0.2)), dur * 720);
  },
  hit() { if (!ctx) return; tone(1800, 1500, 0.06, 0.35, 'square'); },
  head() { if (!ctx) return; tone(2400, 2300, 0.09, 0.35, 'square'); tone(3200, 3100, 0.12, 0.25, 'sine', 0.05); },
  kill() { if (!ctx) return; [660, 880, 1320].forEach((f, i) => tone(f, f, 0.14, 0.3, 'square', i * 0.07)); },
  hurt() { if (!ctx) return; tone(140, 60, 0.25, 0.7, 'sawtooth'); noise(0.12, 600, 1, 0.5); },
  die() { if (!ctx) return; tone(400, 50, 0.9, 0.6, 'sawtooth'); },
  beep(hi) { if (!ctx) return; tone(hi ? 1320 : 660, hi ? 1320 : 660, hi ? 0.35 : 0.12, 0.3, 'square'); },
  win() { if (!ctx) return; [523, 659, 784, 1046].forEach((f, i) => tone(f, f, 0.22, 0.3, 'square', i * 0.12)); },
  lose() { if (!ctx) return; [392, 330, 262].forEach((f, i) => tone(f, f * 0.98, 0.3, 0.3, 'triangle', i * 0.18)); },
};
