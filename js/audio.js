// Sound engine: real recorded gunshots and handling sounds (all CC0, see CREDITS.md) played through
// WebAudio with a small room reverb and a bus compressor, plus synthesized UI cues.
let ctx = null, bus = null, master = null, verbIn = null, noiseBuf = null;
let volume = 1, muted = false;
const S = {}; // decoded samples
const FILES = ['shot1', 'shot2', 'shot3', 'shot4', 'shot5', 'far1', 'far2', 'dry', 'magout', 'magin', 'slide', 'heart'];
let loading = null;

function makeContext() {
  if (ctx) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC({ latencyHint: 'interactive' });
  master = ctx.createGain(); master.gain.value = muted ? 0 : volume;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.knee.value = 8; comp.ratio.value = 4; comp.attack.value = 0.002; comp.release.value = 0.18;
  bus = ctx.createGain(); bus.gain.value = 0.9;
  bus.connect(comp).connect(master).connect(ctx.destination);
  // short "room" reverb from a generated impulse response
  const conv = ctx.createConvolver();
  const len = Math.floor(ctx.sampleRate * 1.3), ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    for (let i = 0; i < len; i++) {
      const t = i / ctx.sampleRate;
      const early = t < 0.06 && Math.random() < 0.012 ? (Math.random() - 0.5) * 1.2 : 0;
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2) * Math.exp(-t * 2.4) + early;
    }
  }
  conv.buffer = ir;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5200;
  verbIn = ctx.createGain(); verbIn.gain.value = 0.55;
  verbIn.connect(lp).connect(conv).connect(bus);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
  const nd = noiseBuf.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
}

// Start downloading and decoding the samples (works before the first tap: the context starts suspended).
export function preloadAudio() {
  makeContext();
  if (!ctx || loading) return loading;
  const decode = (buf) => new Promise((res, rej) => { const p = ctx.decodeAudioData(buf, res, rej); if (p && p.then) p.then(res, rej); });
  loading = Promise.all(FILES.map(async (f) => {
    try {
      const r = await fetch(`sounds/${f}.mp3`);
      S[f] = await decode(await r.arrayBuffer());
    } catch (e) { console.warn('sound', f, e); }
  }));
  return loading;
}

export function unlockAudio() {
  makeContext();
  if (!ctx) return;
  if (ctx.state !== 'running') ctx.resume();
  // iOS: play one silent buffer inside the gesture so the output really opens
  const b = ctx.createBufferSource(); b.buffer = ctx.createBuffer(1, 1, 22050); b.connect(ctx.destination); b.start(0);
  preloadAudio();
}

export function setVolume(v) { volume = v; if (master) master.gain.value = muted ? 0 : v; }
export function setMuted(m) { muted = m; if (master) master.gain.value = m ? 0 : volume; }
export function audioReady() { return !!S.shot1; }

function play(name, { gain = 1, rate = 1, verb = 0, delay = 0, pan = 0, lowpass = 0 } = {}) {
  const buf = S[name];
  if (!ctx || !buf) return null;
  const t = ctx.currentTime + delay;
  const src = ctx.createBufferSource(); src.buffer = buf; src.playbackRate.value = rate;
  let node = src;
  if (lowpass) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lowpass; node.connect(f); node = f; }
  const g = ctx.createGain(); g.gain.value = gain; node.connect(g); node = g;
  if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; node.connect(p); node = p; }
  node.connect(bus);
  if (verb) { const s = ctx.createGain(); s.gain.value = verb; node.connect(s); s.connect(verbIn); }
  src.start(t);
  return src;
}

function env(node, t, a, peak, dur) {
  node.gain.setValueAtTime(0.0001, t);
  node.gain.exponentialRampToValueAtTime(peak, t + a);
  node.gain.exponentialRampToValueAtTime(0.0001, t + dur);
}
function noise(dur, freq, q, peak, type = 'bandpass', delay = 0, f1 = 0) {
  const t = ctx.currentTime + delay;
  const src = ctx.createBufferSource(); src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain(); env(g, t, 0.002, peak, dur);
  src.connect(f).connect(g).connect(bus);
  src.start(t); src.stop(t + dur + 0.05);
}
function tone(f0, f1, dur, peak, type = 'square', delay = 0) {
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t + dur);
  const g = ctx.createGain(); env(g, t, 0.004, peak, dur);
  o.connect(g).connect(bus); o.start(t); o.stop(t + dur + 0.05);
}

let lastShot = -1;
let heart = null, heartGain = null;

export const sfx = {
  shot() {
    if (!ctx) return;
    let i; do { i = 1 + Math.floor(Math.random() * 5); } while (i === lastShot);
    lastShot = i;
    if (!play('shot' + i, { gain: 1, rate: 0.95 + Math.random() * 0.1, verb: 0.32 })) { noise(0.18, 1800, 0.7, 0.9); tone(180, 40, 0.16, 0.6, 'triangle'); return; }
    // body: a short low thump that a small phone speaker still reproduces
    tone(190, 70, 0.09, 0.35, 'sine');
  },
  // the other player's shot, heard from across the room; near = it flew close by
  remoteShot(near) {
    if (!ctx) return;
    if (!play(Math.random() < 0.5 ? 'far1' : 'far2', { gain: 0.75, rate: 0.96 + Math.random() * 0.08, verb: 0.6, lowpass: 3800, pan: (Math.random() - 0.5) * 0.6 })) noise(0.2, 900, 0.7, 0.5);
    if (near) sfx.whiz();
  },
  // bullet passing close by
  whiz() {
    if (!ctx) return;
    const side = Math.random() < 0.5 ? -1 : 1;
    const t = ctx.currentTime + 0.03;
    const src = ctx.createBufferSource(); src.buffer = noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 6; f.frequency.setValueAtTime(4200, t); f.frequency.exponentialRampToValueAtTime(700, t + 0.22);
    const g = ctx.createGain(); env(g, t, 0.03, 0.5, 0.24);
    let node = src.connect(f).connect(g);
    if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.setValueAtTime(side * 0.9, t); p.pan.linearRampToValueAtTime(-side * 0.6, t + 0.22); node = node.connect(p); }
    node.connect(bus); src.start(t); src.stop(t + 0.3);
  },
  empty() { if (!ctx) return; if (!play('dry', { gain: 1, rate: 0.97 + Math.random() * 0.06 })) tone(1400, 1200, 0.03, 0.25, 'square'); },
  // timed to the reload animation in gun.js: mag drops at 15%, new mag seats at 60%, slide closes at 75%
  reload(dur = 1.5, slide = false) {
    if (!ctx) return;
    play('magout', { gain: 0.9, delay: dur * 0.15, verb: 0.15 });
    play('magin', { gain: 1, delay: dur * 0.6 - 0.05, verb: 0.15 });
    if (slide) play('slide', { gain: 1, delay: Math.max(0, dur * 0.75 - 0.23), verb: 0.15 });
  },
  hit() { if (!ctx) return; noise(0.05, 3800, 4, 0.5); tone(1900, 1700, 0.05, 0.22, 'square'); },
  head() { if (!ctx) return; noise(0.05, 4200, 4, 0.55); tone(2400, 2300, 0.09, 0.3, 'square'); tone(3400, 3300, 0.16, 0.22, 'sine', 0.05); },
  kill() { if (!ctx) return; tone(120, 50, 0.25, 0.6, 'sine'); [660, 880, 1320].forEach((f, i) => tone(f, f, 0.16, 0.22, 'triangle', 0.04 + i * 0.07)); },
  hurt() { if (!ctx) return; tone(140, 50, 0.3, 0.8, 'sine'); noise(0.12, 500, 1, 0.6); },
  die() { if (!ctx) return; tone(300, 40, 1.1, 0.6, 'sawtooth'); noise(0.8, 400, 0.8, 0.4, 'lowpass', 0, 120); },
  beep(hi) { if (!ctx) return; tone(hi ? 1320 : 660, hi ? 1320 : 660, hi ? 0.35 : 0.12, 0.28, 'square'); },
  win() { if (!ctx) return; [523, 659, 784, 1046].forEach((f, i) => tone(f, f, 0.22, 0.26, 'square', i * 0.12)); },
  lose() { if (!ctx) return; [392, 330, 262].forEach((f, i) => tone(f, f * 0.98, 0.3, 0.26, 'triangle', i * 0.18)); },
  // heartbeat loop while low on health; level 0..1 (1 = almost dead), 0 stops it
  heartbeat(level) {
    if (!ctx) return;
    if (level <= 0 || !S.heart) {
      if (heart) { const h = heart; heartGain.gain.setTargetAtTime(0, ctx.currentTime, 0.15); setTimeout(() => { try { h.stop(); } catch {} }, 800); heart = null; }
      return;
    }
    if (!heart) {
      heart = ctx.createBufferSource(); heart.buffer = S.heart; heart.loop = true;
      heartGain = ctx.createGain(); heartGain.gain.value = 0;
      heart.connect(heartGain).connect(bus); heart.start();
    }
    heart.playbackRate.setTargetAtTime(1 + level * 0.45, ctx.currentTime, 0.3);
    heartGain.gain.setTargetAtTime(0.35 + level * 0.5, ctx.currentTime, 0.3);
  },
};
