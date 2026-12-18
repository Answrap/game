import { sfx, unlockAudio, preloadAudio, setMuted } from './audio.js';
import { Net } from './net.js';
import { ViewModel } from './gun.js';
import { Motion } from './motion.js';
import { Detector } from './detector.js';

{
// ------------------------------------------------------------------ config
const MAX_HP = 100, MAG = 10, RELOAD_MS = 1500, FIRE_MS = 240;
const KILLS_TO_WIN = 5, RESPAWN_MS = 5000, SPAWN_SHIELD_MS = 2000, SOLO_SECONDS = 60;
const DMG = { head: 34, body: 20, limb: 12 };
const AIM_TOLERANCE = 12; // px of forgiveness around the crosshair

// ------------------------------------------------------------------ i18n
const RU = navigator.language && navigator.language.toLowerCase().startsWith('ru');
const T = RU ? {
  tagline: 'Лазертаг через камеру телефона. Наведи на друга, жми на курок, нейросеть засчитает попадание.',
  create: 'Создать матч', join: 'Войти', solo: 'Тренировка (соло)', roomCode: 'Код комнаты',
  waiting: 'Ждём соперника…', start: 'Старт', leave: 'Выйти', keepInView: 'Держи соперника в кадре',
  reloading: 'перезарядка', fire: 'ОГОНЬ', paused: 'Пауза', resume: 'Продолжить', quit: 'Выйти из матча',
  killshots: 'Твои килшоты: нажми, чтобы поделиться', you: 'ВЫ', them: 'ОН', kills: 'ФРАГИ', time: 'ВРЕМЯ', again: 'Реванш', home: 'Меню', share: 'Поделиться',
  save: 'Сохранить', close: 'Закрыть', rotate: 'Поверни телефон горизонтально',
  safety: 'Играй только с друзьями, которые согласны, и в безопасном месте. Не целься в незнакомых.',
  loadingAI: 'Загружаю нейросеть', aiReady: 'Нейросеть готова', aiFail: 'Не удалось загрузить нейросеть',
  camFail: 'Нет доступа к камере. Разреши камеру в настройках браузера.', connected: 'Соперник на месте!',
  guestWait: 'Подключено. Ждём, когда хост нажмёт «Старт»', notFound: 'Комната не найдена', netErr: 'Ошибка сети',
  full: 'Комната уже занята', oppLeft: 'Соперник вышел', eliminated: 'УБИТ', respawn: 'Возрождение через',
  youWin: 'Победа', youLose: 'Поражение', go: 'В БОЙ', headshot: 'В ГОЛОВУ', kill: 'ФРАГ',
  noShots: 'Пока ни одного килшота', soloDone: 'Тренировка окончена', soloSub: (k, d) => `Фрагов: ${k} · урон: ${d}`,
  matchSub: (k, d) => `Счёт ${k} : ${d}`, invite: 'Позвать друга', copied: 'Ссылка скопирована',
  joinPh: 'КОД', enterCode: 'Введи код из 4 символов', shareText: 'Я снял тебя в SNAPSHOT 🎯',
  optSound: 'Звук', optVibe: 'Вибрация', optLefty: 'Левша',
  iosHint: 'Совет: для полного экрана нажми «Поделиться» → «На экран „Домой“» и запускай игру с иконки.',
} : {
  tagline: 'Laser tag through your phone camera. Aim at a friend, pull the trigger: AI counts the hit.',
  create: 'Create match', join: 'Join', solo: 'Training (solo)', roomCode: 'Room code',
  waiting: 'Waiting for opponent…', start: 'Start', leave: 'Leave', keepInView: 'Keep the player in view',
  reloading: 'reloading', fire: 'FIRE', paused: 'Paused', resume: 'Resume', quit: 'Quit match',
  killshots: 'Your killshots: tap to share', you: 'YOU', them: 'THEM', kills: 'KILLS', time: 'TIME', again: 'Rematch', home: 'Menu', share: 'Share',
  save: 'Save', close: 'Close', rotate: 'Turn your phone sideways',
  safety: 'Play only with friends who agree to it, in a safe place. Never aim at strangers.',
  loadingAI: 'Loading AI', aiReady: 'AI ready', aiFail: 'Could not load the AI model',
  camFail: 'No camera access. Allow the camera in your browser settings.', connected: 'Opponent is here!',
  guestWait: 'Connected. Waiting for the host to press Start', notFound: 'Room not found', netErr: 'Network error',
  full: 'Room is full', oppLeft: 'Opponent left', eliminated: 'ELIMINATED', respawn: 'Respawn in',
  youWin: 'Victory', youLose: 'Defeat', go: 'GO', headshot: 'HEADSHOT', kill: 'KILL',
  noShots: 'No killshots yet', soloDone: 'Training over', soloSub: (k, d) => `Kills: ${k} · damage: ${d}`,
  matchSub: (k, d) => `Score ${k} : ${d}`, invite: 'Invite a friend', copied: 'Link copied',
  joinPh: 'CODE', enterCode: 'Enter the 4-character code', shareText: 'Got you in SNAPSHOT 🎯',
  optSound: 'Sound', optVibe: 'Vibration', optLefty: 'Left-handed',
  iosHint: 'Tip: for full screen tap Share → Add to Home Screen and start the game from the icon.',
};
if (RU) document.documentElement.lang = 'ru';
document.querySelectorAll('[data-i18n]').forEach((el) => { const v = T[el.dataset.i18n]; if (typeof v === 'string') el.textContent = v; });

// ------------------------------------------------------------------ dom
const $ = (id) => document.getElementById(id);
const cam = $('cam'), fx = $('fx'), g = fx.getContext('2d');
const screens = ['menu', 'lobby', 'hud', 'pause', 'result', 'photo'];
function show(...ids) {
  screens.forEach((s) => $(s).classList.toggle('on', ids.includes(s)));
  document.body.classList.toggle('playing', ids.includes('hud'));
  const inMenu = ids.includes('menu');
  document.body.classList.toggle('menu-bg', inMenu);
  cam.classList.toggle('on', !inMenu && !!stream);
  vm && vm.setMode(inMenu ? 'menu' : 'play');
  if (inMenu) placeShowcase();
}
$('joinCode').placeholder = T.joinPh;
$('ammoTicks').innerHTML = Array.from({ length: MAG }, () => '<i></i>').join('');

// ------------------------------------------------------------------ settings
const OPTS = Object.assign({ sound: true, vibe: true, lefty: false }, (() => { try { return JSON.parse(localStorage.getItem('snap-opts')) || {}; } catch (_) { return {}; } })());
function applyOpts() {
  setMuted(!OPTS.sound);
  document.body.classList.toggle('lefty', !!OPTS.lefty);
  document.querySelectorAll('.opt').forEach((b) => b.classList.toggle('on', !!OPTS[b.dataset.opt]));
  try { localStorage.setItem('snap-opts', JSON.stringify(OPTS)); } catch (_) {}
}
document.querySelectorAll('.opt').forEach((b) => b.addEventListener('click', () => {
  OPTS[b.dataset.opt] = !OPTS[b.dataset.opt]; applyOpts();
  if (b.dataset.opt === 'sound' && OPTS.sound) { unlockAudio(); sfx.beep(true); }
  if (b.dataset.opt === 'vibe' && OPTS.vibe) vibe(30);
}));
const IOS = /iP(hone|od|ad)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const STANDALONE = navigator.standalone || matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches;
if (IOS && !STANDALONE) { $('iosHint').textContent = T.iosHint; $('iosHint').hidden = false; }

// ------------------------------------------------------------------ state
const S = {
  mode: null, phase: 'menu', hp: MAX_HP, ammo: MAG, reloading: false, lastShot: 0,
  kills: 0, deaths: 0, dmgDealt: 0, enemyHp: MAX_HP, shieldUntil: 0, firing: false,
  soloEnd: 0, pausedLeft: 0, paused: false, lastHit: null, killshots: [], noTargetSince: 0, _left: SOLO_SECONDS,
};
let net = null, stream = null, vm = null;
const det = new Detector();
const motion = new Motion();
let targets = [], W = innerWidth, H = innerHeight, DPR = 1, lastPoseStamp = 0;
const floats = [];
const timers = new Set();
const later = (fn, ms) => { const id = setTimeout(() => { timers.delete(id); fn(); }, ms); timers.add(id); return id; };
const clearTimers = () => { timers.forEach(clearTimeout); timers.clear(); };

// ------------------------------------------------------------------ 3D gun
try { vm = new ViewModel($('gl')); } catch (e) { console.error('WebGL unavailable', e); }
function placeShowcase() {
  if (!vm) return;
  const r = $('showcase').getBoundingClientRect();
  if (!r.width) return;
  vm.setShowcase(((r.left + r.width / 2) / W) * 2 - 1, -(((r.top + r.height / 2) / H) * 2 - 1));
}

// ------------------------------------------------------------------ AI
function setLoad() {
  const el = $('loadState');
  el.textContent = det.state === 'loading' ? `${T.loadingAI}… ${det.pct}%` : det.state === 'ready' ? `✓ ${T.aiReady}` : det.state === 'fail' ? T.aiFail : '';
  if (S.phase === 'countdown' && det.state === 'loading') centerMsg(`${T.loadingAI}<small>${det.pct}%</small>`);
}
const loadAI = () => det.load(setLoad);

// ------------------------------------------------------------------ camera
async function startCamera() {
  if (stream) return true;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
    cam.srcObject = stream; await cam.play().catch(() => {});
    return true;
  } catch (e) { console.error(e); toast(T.camFail, 4000); return false; }
}
let wakeLock = null;
async function goImmersive() {
  unlockAudio();
  const perm = motion.request(); // must start inside the tap
  try { if (!document.fullscreenElement && document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); } catch (_) {}
  try { await screen.orientation.lock('landscape'); } catch (_) {}
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch (_) {}
  await perm;
}
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'visible' && S.phase !== 'menu') { try { wakeLock = await navigator.wakeLock?.request('screen'); } catch (_) {} }
});

// light estimate from the camera picture, so the gun is lit like the room
const probe = document.createElement('canvas'); probe.width = 8; probe.height = 6;
const pg = probe.getContext('2d', { willReadFrequently: true });
let lastProbe = 0;
function probeLight(now) {
  if (!vm || !stream || cam.readyState < 2 || now - lastProbe < 400) return;
  lastProbe = now;
  try {
    pg.drawImage(cam, 0, 0, 8, 6);
    const d = pg.getImageData(0, 0, 8, 6).data; let r = 0, gg = 0, b = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; }
    const n = d.length / 4; r /= n * 255; gg /= n * 255; b /= n * 255;
    const l = 0.2126 * r + 0.7152 * gg + 0.0722 * b, m = Math.max(r, gg, b, 0.01);
    vm.setLighting(Math.min(1, l * 1.4), r / m, gg / m, b / m);
  } catch (_) {}
}

// ------------------------------------------------------------------ geometry
function cover(vw, vh) {
  const s = Math.max(W / vw, H / vh), dw = vw * s, dh = vh * s;
  return { s, dw, dh, ox: (W - dw) / 2, oy: (H - dh) / 2 };
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function segDist(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
function inPoly(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
// Screen-space hit zones (head circle, torso polygon, limb capsules) from 33 pose landmarks [x, y, visibility].
function buildTarget(lm, m) {
  const P = lm.map((l) => ({ x: m.ox + l[0] * m.dw, y: m.oy + l[1] * m.dh, v: l[2] }));
  const vis = (i) => P[i].v > 0.35;
  if (!vis(11) && !vis(12) && !vis(0)) return null;
  const sh = vis(11) && vis(12) ? dist(P[11], P[12]) : 0;
  const unit = Math.max(sh, vis(7) && vis(8) ? dist(P[7], P[8]) * 1.9 : 0, 24);
  const headIdx = [0, 2, 5, 7, 8].filter(vis);
  let head = null;
  if (headIdx.length) {
    const hx = headIdx.reduce((s, i) => s + P[i].x, 0) / headIdx.length;
    const hy = headIdx.reduce((s, i) => s + P[i].y, 0) / headIdx.length;
    head = { x: hx, y: hy - unit * 0.06, r: Math.max(vis(7) && vis(8) ? dist(P[7], P[8]) * 0.72 : 0, unit * 0.3) };
  }
  let torso = null;
  if (vis(11) && vis(12)) {
    const lh = vis(23) ? P[23] : { x: P[11].x, y: P[11].y + unit * 1.45 };
    const rh = vis(24) ? P[24] : { x: P[12].x, y: P[12].y + unit * 1.45 };
    const quad = [P[11], P[12], rh, lh];
    const c = { x: quad.reduce((s, q) => s + q.x, 0) / 4, y: quad.reduce((s, q) => s + q.y, 0) / 4 };
    torso = quad.map((q) => ({ x: c.x + (q.x - c.x) * 1.18, y: c.y + (q.y - c.y) * 1.1 }));
  }
  const limbs = [];
  const add = (a, b, w) => { if (vis(a) && vis(b)) limbs.push({ a: P[a], b: P[b], w: unit * w }); };
  add(11, 13, 0.16); add(13, 15, 0.13); add(12, 14, 0.16); add(14, 16, 0.13);
  add(23, 25, 0.2); add(25, 27, 0.16); add(24, 26, 0.2); add(26, 28, 0.16);
  return { head, torso, limbs };
}
function hitTest(x, y) {
  const p = { x, y }; let best = null;
  const rank = { head: 3, body: 2, limb: 1 };
  for (const t of targets) {
    let zone = null;
    if (t.head && dist(p, t.head) <= t.head.r + AIM_TOLERANCE * 0.5) zone = 'head';
    else if (t.torso && (inPoly(p, t.torso) || t.torso.some((q, i) => segDist(p, q, t.torso[(i + 1) % 4]) <= AIM_TOLERANCE))) zone = 'body';
    else if (t.limbs.some((l) => segDist(p, l.a, l.b) <= l.w + AIM_TOLERANCE)) zone = 'limb';
    if (zone && (!best || rank[zone] > rank[best.zone])) best = { zone, target: t };
  }
  return best;
}

// ------------------------------------------------------------------ frame loop
function resize() {
  W = innerWidth; H = innerHeight; DPR = Math.min(devicePixelRatio || 1, 2);
  fx.width = Math.round(W * DPR); fx.height = Math.round(H * DPR);
  vm && vm.resize(); placeShowcase();
}
addEventListener('resize', resize); resize();
const settle = () => { resize(); setTimeout(resize, 120); setTimeout(resize, 400); };
addEventListener('orientationchange', settle);
screen.orientation && screen.orientation.addEventListener && screen.orientation.addEventListener('change', settle);
// stop holding the trigger if the phone is turned to portrait mid-fight
matchMedia('(orientation: portrait)').addEventListener?.('change', (e) => { if (e.matches) { S.firing = false; ['fireL', 'fireR'].forEach((id) => $(id).classList.remove('down')); } });

let lastT = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
  const active = S.phase !== 'menu' && stream;
  if (active) det.feed(cam);
  if (det.stamp !== lastPoseStamp) {
    lastPoseStamp = det.stamp;
    const m = cover(det.size.w, det.size.h);
    targets = det.poses.map((lm) => buildTarget(lm, m)).filter(Boolean);
  }
  if (!active || now - (det.stamp || 0) > 600) targets = [];

  const aim = hitTest(W / 2, H / 2);
  $('cross').classList.toggle('lock', !!aim);
  if (S.firing) tryFire();

  if (targets.length) S.noTargetSince = now; else if (!S.noTargetSince) S.noTargetSince = now;
  $('hint').classList.toggle('on', S.phase === 'play' && now - S.noTargetSince > 1500);

  if (S.mode === 'solo' && S.phase === 'play' && !S.paused) {
    const left = Math.max(0, Math.ceil((S.soloEnd - now) / 1000));
    if (left !== S._left) { S._left = left; renderScore(); }
    if (left <= 0) endMatch();
  }
  motion.update(dt);
  probeLight(now);
  if (vm) { vm.update(dt, motion); vm.render(); }
  drawFx(now);
}
requestAnimationFrame(frame);

function drawFx(now) {
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  g.clearRect(0, 0, W, H);
  for (let i = floats.length - 1; i >= 0; i--) {
    const f = floats[i], k = (now - f.t) / 850;
    if (k >= 1) { floats.splice(i, 1); continue; }
    g.globalAlpha = 1 - k * k; g.fillStyle = f.c; g.font = `500 ${f.big ? 24 : 20}px Oswald, sans-serif`; g.textAlign = 'left';
    g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 6;
    g.fillText(f.txt, f.x, f.y - k * 40); g.globalAlpha = 1; g.shadowBlur = 0;
  }
}

// ------------------------------------------------------------------ shooting
const canShoot = () => S.phase === 'play' && !S.paused;
function tryFire() {
  if (!canShoot() || S.reloading) return;
  const now = performance.now();
  if (now - S.lastShot < FIRE_MS) return;
  S.lastShot = now;
  if (S.ammo <= 0) { sfx.empty(); vm && vm.fire(true); startReload(); S.firing = false; return; }
  S.ammo--; renderAmmo();
  sfx.shot(); vibe(14);
  vm && vm.fire(false);
  if (S.ammo === 0) vm && vm.setEmpty(true);
  const cr = $('cross'); cr.classList.add('kick'); later(() => cr.classList.remove('kick'), 110);
  const hit = hitTest(W / 2, H / 2);
  if (hit) onHit(hit.zone);
  if (S.mode !== 'solo' && net) net.send({ t: 'shot', hit: !!hit, near: !hit && nearMiss() });
  if (S.ammo === 0) later(startReload, 350);
}
function startReload() {
  if (S.reloading || S.ammo === MAG || S.phase === 'menu') return;
  S.reloading = true; $('ammoBox').classList.add('rl'); sfx.reload(RELOAD_MS / 1000, S.ammo === 0);
  vm && vm.reload(RELOAD_MS / 1000);
  later(() => { S.reloading = false; S.ammo = MAG; renderAmmo(); $('ammoBox').classList.remove('rl'); }, RELOAD_MS);
}

// a shot that missed but went close to the player on screen: the victim hears it whiz past
function nearMiss() {
  const lim = Math.min(W, H) * 0.22;
  return targets.some((t) => {
    const c = t.torso ? { x: (t.torso[0].x + t.torso[2].x) / 2, y: (t.torso[0].y + t.torso[2].y) / 2 } : t.head;
    return c && dist(c, { x: W / 2, y: H / 2 }) < lim;
  });
}
function onHit(zone) {
  const dmg = DMG[zone];
  S.dmgDealt += dmg;
  const hm = $('hitmark'); hm.classList.remove('on', 'head'); void hm.offsetWidth; hm.classList.add('on'); if (zone === 'head') hm.classList.add('head');
  zone === 'head' ? sfx.head() : sfx.hit();
  floats.push({ x: W / 2 + 22, y: H / 2 - 20, txt: zone === 'head' ? `${dmg}  ${T.headshot}` : `${dmg}`, c: zone === 'head' ? '#ff5a45' : '#fff', t: performance.now(), big: zone === 'head' });
  S.lastHit = { frame: captureFrame(), zone };
  if (S.mode === 'solo') {
    S.enemyHp -= dmg;
    if (S.enemyHp <= 0) { S.kills++; S.enemyHp = MAX_HP; scoredKill(S.lastHit); }
    renderEnemy(); renderScore();
  } else {
    net.send({ t: 'hit', dmg, zone });
  }
}
function scoredKill(hit) {
  sfx.kill(); vibe([30, 40, 30]);
  centerMsg(`+1<small>${hit && hit.zone === 'head' ? T.headshot : T.kill}</small>`, 1100);
  if (hit && hit.frame) makeKillshot(hit.frame, hit.zone);
}

// ------------------------------------------------------------------ taking damage (multiplayer)
function takeHit(m) {
  if (S.phase !== 'play' || performance.now() < S.shieldUntil) return;
  const dmg = Math.max(0, Math.min(DMG.head, +m.dmg || 0));
  S.hp = Math.max(0, S.hp - dmg);
  renderHp(); sfx.hurt(); vibe(m.zone === 'head' ? [60, 30, 60] : 50);
  vm && vm.hurt();
  const v = $('vignette'); v.classList.add('hit'); requestAnimationFrame(() => requestAnimationFrame(() => v.classList.remove('hit')));
  net.send({ t: 'hp', hp: S.hp });
  if (S.hp <= 0) die(m.zone);
}
function die(zone) {
  S.deaths++; S.phase = 'dead'; S.firing = false; $('hud').classList.add('dead'); renderScore(); sfx.die(); sfx.heartbeat(0);
  net.send({ t: 'dead', zone });
  if (S.deaths >= KILLS_TO_WIN) { later(() => endMatch(), 1200); centerMsg(T.eliminated); return; }
  let n = Math.round(RESPAWN_MS / 1000);
  const tick = () => {
    if (S.phase !== 'dead') return;
    if (n <= 0) {
      S.hp = MAX_HP; S.ammo = MAG; renderHp(); renderAmmo(); vm && vm.setEmpty(false);
      S.phase = 'play'; $('hud').classList.remove('dead'); S.shieldUntil = performance.now() + SPAWN_SHIELD_MS;
      net.send({ t: 'hp', hp: S.hp }); centerMsg(''); sfx.beep(true); return;
    }
    centerMsg(`${T.eliminated}<small>${T.respawn} ${n}</small>`); n--; later(tick, 1000);
  };
  tick();
}

// ------------------------------------------------------------------ killshot photos
function captureFrame() {
  if (!cam.videoWidth) return null;
  const m = cover(cam.videoWidth, cam.videoHeight);
  const sx = -m.ox / m.s, sy = -m.oy / m.s, sw = W / m.s, sh = H / m.s;
  const outW = Math.min(1280, Math.round(sw)), outH = Math.round(outW * H / W);
  const c = document.createElement('canvas'); c.width = outW; c.height = outH;
  const x = c.getContext('2d');
  x.drawImage(cam, sx, sy, sw, sh, 0, 0, outW, outH);
  try { if (vm) x.drawImage($('gl'), 0, 0, outW, outH); } catch (_) {}
  return c;
}
function makeKillshot(c, zone) {
  const x = c.getContext('2d'), w = c.width, h = c.height, u = Math.min(w, h) / 100;
  const vg = x.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.75);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.45)');
  x.fillStyle = vg; x.fillRect(0, 0, w, h);
  x.strokeStyle = '#ff4433'; x.lineWidth = u * 0.5; x.lineCap = 'round';
  const cx = w / 2, cy = h / 2, r = u * 2.2, L = u * 2.4;
  x.beginPath();
  x.moveTo(cx, cy - r - L); x.lineTo(cx, cy - r); x.moveTo(cx, cy + r); x.lineTo(cx, cy + r + L);
  x.moveTo(cx - r - L, cy); x.lineTo(cx - r, cy); x.moveTo(cx + r, cy); x.lineTo(cx + r + L, cy); x.stroke();
  x.fillStyle = '#ff4433'; x.beginPath(); x.arc(cx, cy, u * 0.6, 0, Math.PI * 2); x.fill();
  x.textBaseline = 'alphabetic';
  x.font = `500 ${u * 9}px Oswald, sans-serif`; x.fillStyle = '#fff'; x.shadowColor = 'rgba(0,0,0,.5)'; x.shadowBlur = u * 2;
  x.fillText(zone === 'head' ? T.headshot : T.eliminated, u * 5, h - u * 6);
  x.font = `500 ${u * 4.2}px Oswald, sans-serif`; x.textAlign = 'right';
  x.fillText('SNAP', w - u * 4 - x.measureText('SHOT').width, u * 8);
  x.fillStyle = '#ff4433'; x.fillText('SHOT', w - u * 4, u * 8);
  c.toBlob((blob) => { if (blob) S.killshots.push({ blob, url: URL.createObjectURL(blob) }); }, 'image/jpeg', 0.9);
}

// ------------------------------------------------------------------ HUD rendering
function renderHp() {
  const p = S.hp / MAX_HP;
  $('hpFill').style.height = `${p * 100}%`;
  $('hpFill').style.background = p > 0.3 ? '#fff' : '#ff4433';
  $('hpNum').textContent = S.hp;
  $('lowhp').classList.toggle('on', S.hp > 0 && p <= 0.3);
  sfx.heartbeat(S.hp > 0 && p <= 0.3 && S.phase !== 'menu' ? 1 - p / 0.3 + 0.2 : 0);
}
function renderAmmo() {
  $('ammo').textContent = S.ammo; $('ammoMax').textContent = MAG;
  $('ammoBox').classList.toggle('low', S.ammo <= 3);
  [...$('ammoTicks').children].forEach((t, i) => t.classList.toggle('off', i >= S.ammo));
}
function renderEnemy() { $('enemyFill').style.width = `${Math.max(0, S.enemyHp) / MAX_HP * 100}%`; }
function renderScore() {
  const sc = $('score');
  if (S.mode === 'solo') sc.innerHTML = `<small>${T.kills}</small><span class="me">${S.kills}</span><i>|</i><span class="them">${S._left}s</span>`;
  else sc.innerHTML = `<small>${T.you}</small><span class="me">${S.kills}</span><i>:</i><span class="them">${S.deaths}</span><small>${T.them}</small>`;
}
let centerTimer = 0;
function centerMsg(html, ms) {
  const el = $('center'); clearTimeout(centerTimer);
  el.innerHTML = html; el.classList.toggle('on', !!html);
  if (ms) centerTimer = setTimeout(() => el.classList.remove('on'), ms);
}
let toastTimer = 0;
function toast(txt, ms = 2200) {
  const el = $('toast'); el.textContent = txt; el.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('on'), ms);
  if (S.phase === 'menu') $('loadState').textContent = txt;
}
function vibe(p) { if (!OPTS.vibe) return; try { navigator.vibrate && navigator.vibrate(p); } catch (_) {} }

// ------------------------------------------------------------------ match flow
function resetMatch() {
  clearTimers(); $('hud').classList.remove('dead');
  Object.assign(S, { hp: MAX_HP, ammo: MAG, reloading: false, kills: 0, deaths: 0, dmgDealt: 0, enemyHp: MAX_HP, shieldUntil: 0, firing: false, paused: false, lastHit: null, _left: SOLO_SECONDS });
  S.killshots.forEach((k) => URL.revokeObjectURL(k.url)); S.killshots = [];
  $('ammoBox').classList.remove('rl'); vm && vm.setEmpty(false);
  $('enemyBar').style.display = '';
  renderHp(); renderAmmo(); renderEnemy(); renderScore();
}
async function countdown() {
  if (S.phase === 'countdown') return;
  resetMatch(); show('hud'); S.phase = 'countdown';
  if (det.state !== 'ready') {
    loadAI(); setLoad();
    await det._p;
    if (det.state === 'fail') { centerMsg(T.aiFail); return; }
    if (S.phase !== 'countdown') return;
  }
  let n = 3;
  const tick = () => {
    if (S.phase !== 'countdown') return;
    if (n === 0) { centerMsg(T.go, 700); sfx.beep(true); S.phase = 'play'; S.noTargetSince = performance.now(); if (S.mode === 'solo') S.soloEnd = performance.now() + SOLO_SECONDS * 1000; return; }
    centerMsg(String(n)); sfx.beep(false); n--; later(tick, 800);
  };
  tick();
}
function endMatch(msg) {
  if (S.phase === 'over') return;
  clearTimers(); S.phase = 'over'; S.firing = false; centerMsg(''); sfx.heartbeat(0);
  let title, sub;
  if (S.mode === 'solo') { title = T.soloDone; sub = T.soloSub(S.kills, S.dmgDealt); sfx.win(); }
  else { const won = S.kills > S.deaths; title = msg || (won ? T.youWin : T.youLose); sub = T.matchSub(S.kills, S.deaths); won ? sfx.win() : sfx.lose(); }
  $('resTitle').textContent = title; $('resSub').textContent = sub;
  $('btnAgain').style.display = S.mode === 'solo' || (net && net.connected) ? '' : 'none';
  setTimeout(renderShots, 200);
  show('hud', 'result');
}
function renderShots() {
  const box = $('shots'); box.textContent = '';
  if (!S.killshots.length) { const p = document.createElement('p'); p.textContent = T.noShots; box.append(p); return; }
  S.killshots.forEach((k) => { const img = new Image(); img.src = k.url; img.alt = 'Killshot'; img.onclick = () => openPhoto(k); box.append(img); });
}
let current = null;
function openPhoto(k) { current = k; $('photoImg').src = k.url; $('btnSave').href = k.url; show('hud', 'photo'); }

function toMenu(msg) {
  clearTimers(); S.phase = 'menu'; S.mode = null; S.firing = false; sfx.heartbeat(0);
  if (net) { net.send({ t: 'bye' }); net.destroy(); net = null; }
  show('menu'); setLoad();
  if (msg) toast(msg, 3500);
}

// ------------------------------------------------------------------ networking
function makeNet() {
  return new Net({
    onOpen(code) { $('roomCode').textContent = code; },
    onConnect() {
      $('lobbyMsg').textContent = net.isHost ? T.connected : T.guestWait;
      $('btnStart').disabled = !net.isHost; $('btnStart').style.display = net.isHost ? '' : 'none';
      $('btnInvite').style.display = 'none';
      sfx.beep(true); vibe(40);
    },
    onMessage(m) {
      switch (m.t) {
        case 'start': case 'rematch': countdown(); break;
        case 'hit': takeHit(m); break;
        case 'shot': if (S.phase === 'play' || S.phase === 'dead') sfx.remoteShot(!!m.near); break;
        case 'hp': S.enemyHp = Math.max(0, Math.min(MAX_HP, +m.hp || 0)); renderEnemy(); break;
        case 'dead':
          S.kills++; S.enemyHp = 0; renderEnemy(); renderScore();
          scoredKill(S.lastHit && { ...S.lastHit, zone: m.zone || S.lastHit.zone }); S.lastHit = null;
          if (S.kills >= KILLS_TO_WIN) later(() => endMatch(), 1200);
          break;
        case 'full': toMenu(T.full); break;
        case 'bye': onLeft(); break;
      }
    },
    onClose() { onLeft(); },
    onError(kind) { if (net && net.connected) return; toMenu(kind === 'peer-unavailable' ? T.notFound : T.netErr); },
  });
}
function onLeft() {
  if (!net) return;
  if (S.phase === 'play' || S.phase === 'dead' || S.phase === 'countdown') { net.destroy(); net = null; endMatch(T.oppLeft); }
  else if (S.phase === 'over') { $('btnAgain').style.display = 'none'; toast(T.oppLeft); net.destroy(); net = null; }
  else toMenu(T.oppLeft);
}

// ------------------------------------------------------------------ buttons
async function begin(mode) {
  await goImmersive();
  if (!(await startCamera())) return;
  loadAI();
  S.mode = mode;
  if (mode === 'solo') { $('enemyBar').style.display = ''; countdown(); return; }
  S.phase = 'lobby';
  $('roomCode').textContent = '····'; $('lobbyMsg').textContent = T.waiting;
  $('btnStart').disabled = true; $('btnStart').style.display = mode === 'host' ? '' : 'none';
  $('btnInvite').style.display = mode === 'host' ? '' : 'none';
  show('lobby');
  net = makeNet();
  if (mode === 'host') net.host(); else { const code = $('joinCode').value.trim().toUpperCase(); $('roomCode').textContent = code; net.join(code); }
}
$('btnCreate').onclick = () => begin('host');
$('btnSolo').onclick = () => begin('solo');
$('btnJoin').onclick = () => {
  const v = $('joinCode').value.trim();
  if (!/^[A-Za-z0-9]{4}$/.test(v)) { toast(T.enterCode); $('joinCode').focus(); return; }
  begin('guest');
};
$('joinCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btnJoin').click(); });
$('btnStart').onclick = () => { if (net && net.connected) { net.send({ t: 'start' }); countdown(); } };
$('btnLeave').onclick = () => toMenu();
$('btnInvite').onclick = async () => {
  if (!net) return;
  const url = `${location.origin}${location.pathname}?room=${net.code}`;
  try { if (navigator.share) { await navigator.share({ title: 'SNAPSHOT', text: `${T.roomCode}: ${net.code}`, url }); return; } } catch (_) { return; }
  try { await navigator.clipboard.writeText(url); toast(T.copied); } catch (_) { toast(url, 5000); }
};

for (const id of ['fireL', 'fireR']) {
  const b = $(id);
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture?.(e.pointerId); b.classList.add('down'); S.firing = true; tryFire(); });
  const up = () => { b.classList.remove('down'); S.firing = ['fireL', 'fireR'].some((o) => $(o).classList.contains('down')); };
  b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('lostpointercapture', up);
}
$('btnReload').addEventListener('pointerdown', (e) => { e.preventDefault(); startReload(); });
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  if (e.code === 'Space') { e.preventDefault(); S.firing = true; tryFire(); }
  if (e.code === 'KeyR') startReload();
});
addEventListener('keyup', (e) => { if (e.code === 'Space') S.firing = false; });

$('btnMenu').onclick = () => {
  if (S.mode === 'solo' && S.phase === 'play') { S.paused = true; S.pausedLeft = S.soloEnd - performance.now(); }
  S.firing = false; show('hud', 'pause');
};
$('btnResume').onclick = () => { if (S.paused) { S.paused = false; S.soloEnd = performance.now() + S.pausedLeft; } show('hud'); };
$('btnQuit').onclick = () => toMenu();
$('btnAgain').onclick = () => {
  if (S.mode === 'solo') { S.phase = 'over-restart'; countdown(); return; }
  if (net && net.connected) { net.send({ t: 'rematch' }); S.phase = 'over-restart'; countdown(); }
};
$('btnHome').onclick = () => toMenu();
$('btnClose').onclick = () => show('hud', 'result');
$('btnShare').onclick = async () => {
  if (!current) return;
  const file = new File([current.blob], 'snapshot-killshot.jpg', { type: 'image/jpeg' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], text: T.shareText });
    else $('btnSave').click();
  } catch (_) {}
};

const qp = new URLSearchParams(location.search).get('room');
if (qp && /^[A-Za-z0-9]{4}$/.test(qp)) $('joinCode').value = qp.toUpperCase();

applyOpts();
show('menu');
renderHp(); renderAmmo(); renderScore();
loadAI();
preloadAudio();

// test hook for automated checks
window.__snap = { S, get targets() { return targets; }, hitTest, get aiState() { return det.state; }, vm, motion };
}
