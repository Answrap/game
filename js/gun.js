// First-person 3D pistol + gloved hand + sleeve, rendered over the camera feed.
// Everything is built from code (no external model files), so it is ours to ship.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// ---------------------------------------------------------------- helpers
// Gun space: x = right side of the gun, y = up, z = backwards (barrel points to -z).
// Profiles are drawn as (u = forward, v = up) and extruded across x.
const P = (x, v, u) => new THREE.Vector3(x, v, -u);

function profile(pts, depth, bevel = 0.0015, holes = []) {
  const s = new THREE.Shape(pts.map(([u, v]) => new THREE.Vector2(u, v)));
  for (const h of holes) s.holes.push(new THREE.Path(h.map(([u, v]) => new THREE.Vector2(u, v))));
  const core = depth - 2 * bevel;
  const g = new THREE.ExtrudeGeometry(s, { depth: core, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 10 });
  g.translate(0, 0, -core / 2);
  g.rotateY(Math.PI / 2);
  g.computeVertexNormals();
  return g;
}
function box(w, h, l, x, v, u, mat, r = 0) {
  const g = r > 0 ? new RoundedBoxGeometry(w, h, l, 2, r) : new THREE.BoxGeometry(w, h, l);
  const m = new THREE.Mesh(g, mat); m.position.copy(P(x, v, u)); return m;
}
function tube(points, radius, mat, caps = true) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => P(...p)), false, 'centripetal');
  const grp = new THREE.Group();
  grp.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 24, radius, 12, false), mat));
  if (caps) {
    for (const t of [0, 1]) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(radius, 14, 10), mat);
      s.position.copy(curve.getPoint(t)); grp.add(s);
    }
  }
  return grp;
}
function canvasTex(w, h, draw, color = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}
// Height field -> tangent-space normal map
function normalMap(size, heightFn, strength = 2) {
  const hgt = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) hgt[y * size + x] = heightFn(x / size, y / size);
  return canvasTex(size, size, (g) => {
    const img = g.createImageData(size, size);
    const H = (x, y) => hgt[((y + size) % size) * size + ((x + size) % size)];
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const dx = (H(x + 1, y) - H(x - 1, y)) * strength, dy = (H(x, y + 1) - H(x, y - 1)) * strength;
      const l = Math.hypot(dx, dy, 1), i = (y * size + x) * 4;
      img.data[i] = (-dx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (dy / l * 0.5 + 0.5) * 255; img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }, false);
}
function hash(x, y) { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); }
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const seg = (p, a, b) => clamp01((p - a) / (b - a));
const easeInOut = (t) => t * t * (3 - 2 * t);
const easeOut = (t) => 1 - (1 - t) * (1 - t);
const easeIn = (t) => t * t;

// Damped spring for a scalar
class Spring {
  constructor(k, damp) { this.k = k; this.c = damp; this.x = 0; this.v = 0; }
  step(dt, target = 0) { const a = -this.k * (this.x - target) - this.c * this.v; this.v += a * dt; this.x += this.v * dt; return this.x; }
}

// ---------------------------------------------------------------- the view model
export class ViewModel {
  constructor(canvas) {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
    r.setClearColor(0x000000, 0);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(46, 2, 0.01, 20);

    const pmrem = new THREE.PMREMGenerator(r);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(r), 0.03).texture;

    this.hemi = new THREE.HemisphereLight(0xffffff, 0x3a3530, 0.9);
    this.key = new THREE.DirectionalLight(0xffffff, 2.2); this.key.position.set(-0.6, 1.2, 0.6);
    this.key.castShadow = true; this.key.shadow.mapSize.set(1024, 1024);
    Object.assign(this.key.shadow.camera, { left: -0.18, right: 0.18, top: 0.18, bottom: -0.18, near: 0.05, far: 2 });
    this.key.shadow.bias = -0.0004; this.key.shadow.normalBias = 0.0015;
    this.scene.add(this.key.target);
    this.rim = new THREE.DirectionalLight(0xdfe8ff, 1.4); this.rim.position.set(1, 0.4, -1);
    this.flashLight = new THREE.PointLight(0xffa040, 0, 1.2, 1.6);
    this.scene.add(this.hemi, this.key, this.rim, this.flashLight);

    this.mats = this.makeMaterials();
    this.envTargets = [];

    // hierarchy: base (pose on screen) -> sway (springs, bob) -> reload -> recoil -> model
    this.sway = new THREE.Group(); this.base = new THREE.Group(); this.reloadG = new THREE.Group(); this.recoilG = new THREE.Group();
    this.scene.add(this.base); this.base.add(this.sway); this.sway.add(this.reloadG); this.reloadG.add(this.recoilG);
    this.pistol = this.buildPistol(); this.arm = this.buildArm();
    this.recoilG.add(this.pistol, this.arm);
    this.base.rotation.order = 'YXZ'; this.sway.rotation.order = 'YXZ';

    this.buildFx();

    this.sp = {
      x: new Spring(90, 13), y: new Spring(90, 13), yaw: new Spring(110, 14), pitch: new Spring(110, 14), roll: new Spring(80, 11),
      kz: new Spring(420, 26), kp: new Spring(260, 19), kr: new Spring(200, 16), ky: new Spring(200, 16), ty: new Spring(300, 22),
    };
    this.t = 0; this.bobPhase = 0; this.bobAmp = 0;
    this.slideT = 1; this.slideLocked = false; this.reloadP = -1; this.reloadDur = 1.5; this.wasEmpty = false;
    this.mode = 'menu'; this.modeBlend = 0; this.showcaseNdc = { x: -0.5, y: 0 };
    this.flashT = 1;
    this.light = { l: 0.6, r: 1, g: 1, b: 1 };
    this.resize();
  }

  makeMaterials() {
    const stipple = normalMap(256, (x, y) => vnoise(x * 128, y * 128) * 0.8 + vnoise(x * 32, y * 32) * 0.2, 2.2);
    stipple.repeat.set(7, 7);
    const brushed = normalMap(256, (x, y) => vnoise(x * 2, y * 200) * 0.12, 1);
    const fabric = normalMap(256, (x, y) => {
      const wx = Math.sin((x + y) * 2 * Math.PI * 48), wy = Math.sin((x - y) * 2 * Math.PI * 48);
      return (wx * wy) * 0.25 + vnoise(x * 64, y * 64) * 0.25;
    }, 2.5);
    fabric.repeat.set(5, 5);
    const folds = normalMap(256, (x, y) => Math.sin((y + vnoise(x * 3, y * 2) * 0.35) * 2 * Math.PI * 5) * 0.5 + vnoise(x * 60, y * 60) * 0.12, 4);
    folds.repeat.set(2, 1);
    const knit = normalMap(128, (x, y) => Math.abs(Math.sin(x * Math.PI * 32)) * 0.5 + vnoise(x * 40, y * 40) * 0.3, 2);
    knit.repeat.set(6, 2);
    const env = (m, k) => { m.envMapIntensity = k; return m; };
    return {
      steel: env(new THREE.MeshPhysicalMaterial({ color: 0x2b2d31, metalness: 0.78, roughness: 0.3, normalMap: brushed, normalScale: new THREE.Vector2(0.3, 0.3), clearcoat: 0.5, clearcoatRoughness: 0.25 }), 1.5),
      steelDark: env(new THREE.MeshStandardMaterial({ color: 0x151618, metalness: 0.7, roughness: 0.45 }), 1.2),
      polymer: env(new THREE.MeshStandardMaterial({ color: 0x1d1e21, metalness: 0.0, roughness: 0.5 }), 0.9),
      grip: env(new THREE.MeshStandardMaterial({ color: 0x1b1c1f, metalness: 0, roughness: 0.78, normalMap: stipple, normalScale: new THREE.Vector2(1, 1) }), 0.8),
      barrel: env(new THREE.MeshStandardMaterial({ color: 0x9a968e, metalness: 1, roughness: 0.22 }), 1.4),
      black: new THREE.MeshBasicMaterial({ color: 0x050505 }),
      brass: env(new THREE.MeshStandardMaterial({ color: 0xd8aa52, metalness: 1, roughness: 0.2 }), 1.5),
      glow: new THREE.MeshBasicMaterial({ color: 0xa8ff6e, toneMapped: false }),
      glove: env(new THREE.MeshStandardMaterial({ color: 0x1c1d20, metalness: 0, roughness: 0.72, normalMap: fabric, normalScale: new THREE.Vector2(0.6, 0.6) }), 0.7),
      gloveLeather: env(new THREE.MeshStandardMaterial({ color: 0x1a1b1d, metalness: 0.05, roughness: 0.42 }), 1),
      sleeve: env(new THREE.MeshStandardMaterial({ color: 0x707379, metalness: 0, roughness: 0.95, normalMap: folds, normalScale: new THREE.Vector2(0.9, 0.9), side: THREE.DoubleSide }), 0.6),
      sleeveCuff: env(new THREE.MeshStandardMaterial({ color: 0x63666c, metalness: 0, roughness: 0.97, normalMap: knit, normalScale: new THREE.Vector2(1, 1) }), 0.6),
    };
  }

  buildPistol() {
    const M = this.mats, g = new THREE.Group();
    // ---- slide (moves back on each shot)
    const slide = this.slide = new THREE.Group();
    slide.add(new THREE.Mesh(profile([[-0.002, 0.001], [0.184, 0.001], [0.186, 0.004], [0.186, 0.02], [0.18, 0.0285], [0.004, 0.0295], [-0.002, 0.026]], 0.0245, 0.0032), M.steel));
    for (const side of [1, -1]) {
      for (let i = 0; i < 8; i++) slide.add(box(0.0012, 0.017, 0.0016, side * 0.01255, 0.0135, 0.008 + i * 0.0037, M.steelDark));
      for (let i = 0; i < 5; i++) slide.add(box(0.0012, 0.013, 0.0014, side * 0.01245, 0.0125, 0.151 + i * 0.0036, M.steelDark));
    }
    slide.add(box(0.0016, 0.0105, 0.04, 0.0118, 0.022, 0.096, M.black));             // ejection port (right)
    slide.add(box(0.0128, 0.003, 0.036, 0.001, 0.0288, 0.096, M.barrel));            // barrel hood in the port
    slide.add(box(0.0185, 0.021, 0.0016, 0, 0.0145, -0.0028, M.polymer, 0.0006));     // rear slide plate
    slide.add(box(0.0058, 0.0048, 0.0075, 0.0064, 0.0318, 0.006, M.steelDark, 0.0008)); // rear sight posts
    slide.add(box(0.0058, 0.0048, 0.0075, -0.0064, 0.0318, 0.006, M.steelDark, 0.0008));
    slide.add(box(0.0034, 0.0048, 0.006, 0, 0.0318, 0.176, M.steelDark, 0.0007));      // front sight
    for (const [x, u] of [[0, 0.1728], [0.0064, 0.0021], [-0.0064, 0.0021]]) {
      const d = new THREE.Mesh(new THREE.SphereGeometry(0.00095, 10, 8), M.glow); d.position.copy(P(x, 0.0325, u)); slide.add(d);
    }
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.0058, 0.0058, 0.003, 28), M.barrel); ring.rotation.x = Math.PI / 2; ring.position.copy(P(0, 0.0135, 0.1855)); slide.add(ring);
    const bore = new THREE.Mesh(new THREE.CylinderGeometry(0.0043, 0.0043, 0.0032, 24), M.black); bore.rotation.x = Math.PI / 2; bore.position.copy(P(0, 0.0135, 0.1862)); slide.add(bore);
    for (const side of [1, -1]) {
      const engr = new THREE.Mesh(new THREE.PlaneGeometry(0.046, 0.0055), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.45, depthWrite: false, map: canvasTex(512, 64, (c, w, h) => { c.fillStyle = '#d8d8d8'; c.font = '600 42px Manrope, Arial, sans-serif'; c.textBaseline = 'middle'; c.fillText(side > 0 ? 'SNAPSHOT  S-17   9×19' : 'SNAPSHOT  ARMS', 6, h / 2 + 2); }) }));
      engr.rotation.y = side * Math.PI / 2; engr.position.copy(P(side * 0.01262, 0.0085, side > 0 ? 0.147 : 0.07)); slide.add(engr);
    }
    g.add(slide);

    // ---- polymer frame with trigger guard + grip
    const frame = [[-0.004, 0], [0.176, 0], [0.176, -0.0118], [0.104, -0.0152], [0.1025, -0.028], [0.098, -0.0405], [0.087, -0.0468], [0.062, -0.046], [0.055, -0.048],
      [0.0405, -0.111], [0.037, -0.117], [-0.012, -0.117], [-0.0155, -0.111], [-0.0045, -0.041], [-0.01, -0.024], [-0.0115, -0.012], [-0.008, -0.004]];
    const guardHole = [[0.0955, -0.0182], [0.0945, -0.031], [0.0895, -0.0392], [0.0665, -0.0398], [0.061, -0.0255], [0.063, -0.0182]];
    g.add(new THREE.Mesh(profile(frame, 0.0222, 0.0028, [guardHole]), M.polymer));
    g.add(new THREE.Mesh(profile([[0.0005, -0.046], [0.0515, -0.0525], [0.0395, -0.107], [-0.0115, -0.107], [-0.0035, -0.046]], 0.0262, 0.0022), M.grip));
    for (let i = 0; i < 3; i++) g.add(box(0.0232, 0.0028, 0.0035, 0, -0.013, 0.137 + i * 0.011, M.black));
    g.add(box(0.0016, 0.0035, 0.011, 0.0118, -0.006, 0.086, M.steelDark, 0.0006));     // takedown lever
    g.add(box(0.0016, 0.0045, 0.019, -0.0118, -0.0035, 0.058, M.steelDark, 0.0007));  // slide stop
    g.add(box(0.0016, 0.006, 0.005, -0.0116, -0.042, 0.052, M.steelDark, 0.0006));    // mag release
    const trig = tube([[0, -0.0155, 0.0785], [0, -0.0245, 0.0805], [0, -0.0335, 0.078], [0, -0.0385, 0.0728]], 0.0025, M.polymer);
    trig.scale.x = 0.8; this.trigger = trig; g.add(trig);

    // ---- magazine (separate so it can drop out on reload)
    const magAngle = -0.23;
    const mag = this.mag = new THREE.Group();
    mag.position.copy(P(0, -0.074, 0.02)); mag.rotation.x = magAngle;
    mag.add(box(0.0195, 0.095, 0.03, 0, 0, 0, M.steelDark, 0.002));
    const bullet = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.016, 16), M.brass); bullet.rotation.x = Math.PI / 2; bullet.position.set(0, 0.049, -0.004); mag.add(bullet);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.0045, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), M.brass); tip.rotation.x = -Math.PI / 2; tip.position.set(0, 0.049, -0.012); mag.add(tip);
    const plate = box(0.0255, 0.0075, 0.05, 0, 0, 0, M.polymer, 0.0025); plate.rotation.x = -magAngle; plate.position.set(0, -0.0505, 0.004); mag.add(plate);
    this.magHome = mag.position.clone(); this.magAxis = new THREE.Vector3(0, Math.cos(magAngle), Math.sin(magAngle)).negate();
    g.add(mag);
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    return g;
  }

  buildArm() {
    const M = this.mats, g = new THREE.Group();
    const ga = -0.23; // grip angle
    const uf = (v) => 0.055 + 0.234 * (v + 0.048); // front strap
    const ub = (v) => -0.0045 + 0.157 * (v + 0.041); // back strap
    const ell = (r, sx, sy, sz, x, v, u, mat = M.glove) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 18), mat); m.scale.set(sx, sy, sz); m.position.copy(P(x, v, u)); m.rotation.x = ga; return m;
    };
    // back of the hand on the right side of the grip + heel over the back strap
    g.add(ell(0.03, 0.55, 1.15, 1.05, 0.024, -0.072, 0.016));
    g.add(ell(0.02, 1.15, 1.9, 1.0, 0.004, -0.074, ub(-0.074) - 0.012));
    // thenar (base of the thumb) on the left side
    g.add(ell(0.022, 0.62, 1.2, 1.0, -0.019, -0.06, 0.008));
    g.add(ell(0.017, 0.9, 0.9, 0.9, 0.0, -0.035, -0.012)); // web of the hand under the beavertail
    // thumb: rides high on the left side, pointing forward
    g.add(tube([[-0.017, -0.034, -0.006], [-0.0205, -0.0235, 0.016], [-0.0215, -0.0185, 0.038], [-0.0205, -0.0175, 0.053]], 0.0088, M.glove));
    g.add(ell(0.0088, 1, 0.85, 1.3, -0.0205, -0.0175, 0.056, M.gloveLeather));
    // middle, ring and little fingers wrap the front strap and end on the left side
    [[-0.0585, 0.0089], [-0.0775, 0.0086], [-0.0955, 0.0077]].forEach(([v, r], i) => {
      const f = uf(v);
      g.add(tube([[0.026, v + 0.003, f - 0.018], [0.024, v + 0.0015, f + 0.0005], [0.013, v, f + 0.0108], [-0.006, v - 0.001, f + 0.0112], [-0.0175, v - 0.002, f + 0.0005 - i * 0.002]], r, M.glove));
      g.add(ell(r * 1.12, 1, 0.95, 1, 0.0035, v, f + 0.0112, M.gloveLeather));
    });
    // knuckle line on the right side
    g.add(tube([[0.027, -0.04, 0.036], [0.029, -0.058, 0.035], [0.0285, -0.078, 0.031], [0.026, -0.097, 0.026]], 0.0105, M.glove));
    // index finger on the trigger
    g.add(tube([[0.026, -0.04, 0.034], [0.019, -0.033, 0.058], [0.011, -0.0305, 0.0715], [0.002, -0.0315, 0.0785]], 0.0083, M.glove));

    // wrist, knit cuff and hoodie sleeve going off screen
    const W = P(0.016, -0.108, -0.026);
    const D = new THREE.Vector3(0.28, -0.52, 0.8).normalize();
    const up = new THREE.Vector3(0, 1, 0);
    const along = (mesh, start, len) => { mesh.quaternion.setFromUnitVectors(up, D.clone().negate()); mesh.position.copy(W).addScaledVector(D, start + len / 2); };
    const wrist = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.028, 0.07, 28), M.glove); along(wrist, -0.015, 0.07); g.add(wrist);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.033, 0.03, 32, 1, true), M.sleeveCuff); along(cuff, 0.04, 0.03); g.add(cuff);
    const sg = new THREE.CylinderGeometry(0.036, 0.064, 0.5, 40, 20, true);
    const pos = sg.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), a = Math.atan2(z, x);
      const k = 1 + 0.08 * Math.sin(a * 3 + y * 25) * (0.5 + (0.25 - y)) + 0.045 * Math.sin(a * 7 - y * 40) + 0.03 * Math.sin(y * 60 + a);
      pos.setX(i, x * k); pos.setZ(i, z * k);
    }
    sg.computeVertexNormals();
    const sleeve = new THREE.Mesh(sg, M.sleeve); along(sleeve, 0.065, 0.5); g.add(sleeve);
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    return g;
  }

  buildFx() {
    const M = this.mats;
    const flashTex = canvasTex(256, 256, (c, w, h) => {
      c.translate(w / 2, h / 2);
      for (let i = 0; i < 7; i++) {
        c.rotate(Math.PI * 2 / 7 + (hash(i, 3) - 0.5) * 0.4);
        const gr = c.createLinearGradient(0, 0, w * 0.48, 0); gr.addColorStop(0, 'rgba(255,240,200,1)'); gr.addColorStop(0.5, 'rgba(255,170,60,.8)'); gr.addColorStop(1, 'rgba(255,120,20,0)');
        c.fillStyle = gr; c.beginPath(); c.moveTo(0, -10); c.lineTo(w * (0.3 + hash(i, 1) * 0.18), 0); c.lineTo(0, 10); c.fill();
      }
      const rg = c.createRadialGradient(0, 0, 0, 0, 0, w * 0.22); rg.addColorStop(0, 'rgba(255,255,240,1)'); rg.addColorStop(0.4, 'rgba(255,200,90,.9)'); rg.addColorStop(1, 'rgba(255,120,30,0)');
      c.fillStyle = rg; c.beginPath(); c.arc(0, 0, w * 0.22, 0, Math.PI * 2); c.fill();
    });
    const sideTex = canvasTex(256, 64, (c, w, h) => {
      const gr = c.createLinearGradient(0, 0, w, 0); gr.addColorStop(0, 'rgba(255,250,220,1)'); gr.addColorStop(0.3, 'rgba(255,180,70,.85)'); gr.addColorStop(1, 'rgba(255,110,20,0)');
      c.fillStyle = gr; c.beginPath(); c.moveTo(0, h * 0.3); c.quadraticCurveTo(w * 0.5, 0, w, h / 2); c.quadraticCurveTo(w * 0.5, h, 0, h * 0.7); c.fill();
    });
    const fm = (map) => new THREE.MeshBasicMaterial({ map, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    const flash = this.flash = new THREE.Group();
    const front = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.11), fm(flashTex)); flash.add(front); this.flashFront = front;
    for (const rot of [0, Math.PI / 2]) {
      const s = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.03), fm(sideTex));
      s.geometry.translate(0.06, 0, 0); s.rotation.set(rot, -Math.PI / 2, 0, 'YXZ'); flash.add(s);
    }
    flash.position.copy(P(0, 0.0135, 0.192)); flash.visible = false;
    this.recoilG.add(flash);
    this.muzzleLocal = P(0, 0.0135, 0.2);

    // smoke puffs and shell casings live in camera space, so they fly free of the gun
    const smokeTex = canvasTex(128, 128, (c, w) => {
      const rg = c.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); rg.addColorStop(0, 'rgba(220,220,220,.55)'); rg.addColorStop(1, 'rgba(220,220,220,0)');
      c.fillStyle = rg; c.fillRect(0, 0, w, w);
    });
    this.smokes = Array.from({ length: 6 }, () => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex, transparent: true, depthWrite: false, opacity: 0 }));
      s.visible = false; this.scene.add(s); return { s, t: 9, v: new THREE.Vector3() };
    });
    const shellGeo = new THREE.CylinderGeometry(0.0028, 0.0028, 0.011, 14);
    this.shells = Array.from({ length: 6 }, () => {
      const m = new THREE.Mesh(shellGeo, M.brass); m.visible = false; this.scene.add(m);
      return { m, t: 9, v: new THREE.Vector3(), w: new THREE.Vector3() };
    });
  }

  // ------------------------------------------------------------ public API
  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // keep at least ~70° horizontal view so the gun stays the same size in portrait
    this.camera.fov = Math.max(46, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(35)) / this.camera.aspect)));
    this.camera.updateProjectionMatrix();
  }
  setMode(mode) { this.mode = mode; this.arm.visible = true; }
  setShowcase(ndcX, ndcY) { this.showcaseNdc = { x: ndcX, y: ndcY }; }
  setLighting(l, r, g, b) { this.light = { l, r, g, b }; }

  fire(empty) {
    this.trigPull = 1;
    if (empty) { this.sp.kp.v += 1.5; return; }
    const s = this.sp;
    s.kz.v += 1.9; s.kp.v += 15 + Math.random() * 3; s.kr.v += (Math.random() - 0.4) * 6; s.ky.v += (Math.random() - 0.5) * 4; s.ty.v += 0.25;
    this.slideT = 0; this.flashT = 0;
    this.flash.visible = true; this.flash.rotation.z = Math.random() * Math.PI; this.flash.scale.setScalar(0.75 + Math.random() * 0.5);
    this.flashFront.rotation.z = Math.random() * Math.PI * 2;
    this.flashLight.intensity = 4;
    this.spawnShell(); this.spawnSmoke();
  }
  setEmpty(e) { this.slideLocked = e; }
  reload(duration) { this.reloadP = 0; this.reloadDur = duration; this.wasEmpty = this.slideLocked; }
  hurt() { this.sp.kp.v -= 6; this.sp.kr.v += 8; this.sp.ty.v -= 0.5; }

  spawnShell() {
    const sh = this.shells.find((x) => x.t > 0.8) || this.shells[0];
    this.recoilG.updateWorldMatrix(true, false);
    sh.m.position.copy(P(0.012, 0.026, 0.095)).applyMatrix4(this.recoilG.matrixWorld);
    sh.v.set(0.45 + Math.random() * 0.2, 0.5 + Math.random() * 0.2, -0.05 + Math.random() * 0.08);
    sh.w.set(Math.random() * 30, Math.random() * 10, 25 + Math.random() * 20);
    sh.m.rotation.set(0, 0, Math.PI / 2); sh.t = 0; sh.m.visible = true;
  }
  spawnSmoke() {
    const sm = this.smokes.find((x) => x.t > 0.9) || this.smokes[0];
    this.recoilG.updateWorldMatrix(true, false);
    sm.s.position.copy(this.muzzleLocal).applyMatrix4(this.recoilG.matrixWorld);
    sm.v.set((Math.random() - 0.5) * 0.04, 0.05, -0.05); sm.t = 0; sm.s.visible = true;
  }

  // motion: { yawRate, pitchRate, rollRate (rad/s, screen space), bob (0..1) }
  update(dt, motion) {
    dt = Math.min(dt, 1 / 20);
    this.t += dt;
    const s = this.sp, cam = this.camera;
    this.modeBlend += ((this.mode === 'menu' ? 1 : 0) - this.modeBlend) * Math.min(1, dt * 5);
    const mb = easeInOut(clamp01(this.modeBlend));

    // --- lighting follows the camera feed brightness/colour
    const L = this.light;
    this.hemi.intensity += ((0.45 + L.l * 1.6) - this.hemi.intensity) * Math.min(1, dt * 3);
    this.key.intensity = 1.1 + L.l * 2.2;
    this.hemi.color.setRGB(0.7 + 0.3 * L.r, 0.7 + 0.3 * L.g, 0.7 + 0.3 * L.b);
    this.renderer.toneMappingExposure = 0.85 + L.l * 0.45;

    // --- play pose (bottom right, slightly turned in)
    const aspect = cam.aspect;
    const z = -0.21, halfH = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * -z, halfW = halfH * aspect;
    const play = this.poseOverride || { x: Math.min(halfW * 0.46, 0.09), y: -halfH * 0.62, z, yaw: 0.42, pitch: 0.08, roll: -0.16 };
    // --- menu showcase pose (side view, slowly turning)
    const mz = -0.42, mH = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * -mz, mW = mH * aspect;
    const menu = { x: this.showcaseNdc.x * mW, y: this.showcaseNdc.y * mH + 0.045, z: mz, yaw: -Math.PI / 2 + 0.35 + Math.sin(this.t * 0.5) * 0.35, pitch: 0.12 + Math.sin(this.t * 0.37) * 0.05, roll: 0.05 };
    const lerp = (a, b) => a + (b - a) * mb;
    this.base.position.set(lerp(play.x, menu.x), lerp(play.y, menu.y), lerp(play.z, menu.z));
    this.base.rotation.set(lerp(play.pitch, menu.pitch), lerp(play.yaw, menu.yaw), lerp(play.roll, menu.roll));
    this.key.target.position.copy(this.base.position);
    this.key.position.copy(this.base.position).add(new THREE.Vector3(-0.35, 0.7, 0.45));
    // in the menu the pistol turns around its own middle
    this.recoilG.position.set(0, 0.05 * mb, 0.09 * mb);
    this.arm.visible = mb < 0.5;

    // --- sway from phone rotation (the gun lags behind the camera)
    const m = motion || { yawRate: 0, pitchRate: 0, rollRate: 0, bob: 0 };
    const cl = (v, a) => Math.max(-a, Math.min(a, v));
    s.x.step(dt, cl(-m.yawRate * 0.010, 0.03)); s.y.step(dt, cl(-m.pitchRate * 0.008, 0.025));
    s.yaw.step(dt, cl(m.yawRate * 0.05, 0.16)); s.pitch.step(dt, cl(m.pitchRate * 0.045, 0.14)); s.roll.step(dt, cl(m.yawRate * 0.06 + m.rollRate * 0.02, 0.2));
    this.bobAmp += (m.bob - this.bobAmp) * Math.min(1, dt * 4);
    this.bobPhase += dt * (6 + this.bobAmp * 4);
    const breath = Math.sin(this.t * 1.3), drift = Math.sin(this.t * 0.7);
    const bx = Math.sin(this.bobPhase) * 0.004 * this.bobAmp + drift * 0.0012;
    const by = -Math.abs(Math.cos(this.bobPhase)) * 0.005 * this.bobAmp + breath * 0.0014;
    const k = 1 - mb;
    this.sway.position.set((s.x.x + bx) * k, (s.y.x + by + s.ty.x * 0.01) * k, 0);
    this.sway.rotation.set((s.pitch.x + breath * 0.004) * k, s.yaw.x * k, s.roll.x * k);

    // --- recoil springs
    s.kz.step(dt); s.kp.step(dt); s.kr.step(dt); s.ky.step(dt); s.ty.step(dt);
    this.recoilG.position.z += s.kz.x * 0.03;
    this.recoilG.rotation.set(s.kp.x * 0.012, s.ky.x * 0.01, s.kr.x * 0.012);

    // --- slide blowback
    this.slideT += dt;
    let sz;
    if (this.slideT < 0.025) sz = easeOut(this.slideT / 0.025);
    else if (this.slideT < 0.09) sz = this.slideLocked ? 1 : 1 - easeInOut((this.slideT - 0.025) / 0.065);
    else sz = this.slideLocked ? 1 : 0;
    if (this.reloadP >= 0 && this.wasEmpty) { const p = this.reloadP; sz = p < 0.7 ? 1 : p < 0.75 ? 1 - easeIn(seg(p, 0.7, 0.75)) : 0; }
    this.slide.position.z = sz * 0.028;
    this.trigPull = Math.max(0, (this.trigPull || 0) - dt * 9);
    this.trigger.position.z = this.trigPull * 0.004;

    // --- reload choreography
    this.reloadG.rotation.set(0, 0, 0); this.reloadG.position.set(0, 0, 0);
    this.mag.position.copy(this.magHome); this.mag.visible = true;
    if (this.reloadP >= 0) {
      const p = this.reloadP += dt / this.reloadDur;
      if (p >= 1) { this.reloadP = -1; this.slideLocked = false; }
      else {
        const tilt = easeInOut(seg(p, 0, 0.18)) * (1 - easeInOut(seg(p, 0.8, 1)));
        this.reloadG.rotation.set(tilt * 0.3, tilt * 0.1, tilt * 0.45);
        this.reloadG.position.set(tilt * 0.004, -tilt * 0.03 + (p > 0.6 && p < 0.66 ? Math.sin(seg(p, 0.6, 0.66) * Math.PI) * 0.004 : 0), tilt * 0.02);
        let d = 0;
        if (p < 0.15) d = 0;
        else if (p < 0.38) d = easeIn(seg(p, 0.15, 0.38)) * 0.22;           // old mag falls out
        else if (p < 0.42) { d = 0.22; this.mag.visible = false; }
        else if (p < 0.6) d = (1 - easeOut(seg(p, 0.42, 0.6))) * 0.11;     // new mag slides in
        this.mag.position.copy(this.magHome).addScaledVector(this.magAxis, d);
        if (p > 0.6 && p < 0.62) this.sp.kp.v -= 1;
      }
    }

    // --- muzzle flash
    this.flashT += dt;
    if (this.flashT > 0.05) this.flash.visible = false;
    this.flashLight.intensity *= Math.exp(-dt * 40);
    this.recoilG.updateWorldMatrix(true, false);
    this.flashLight.position.copy(this.muzzleLocal).applyMatrix4(this.recoilG.matrixWorld);

    for (const sh of this.shells) {
      if (sh.t > 0.8) { sh.m.visible = false; continue; }
      sh.t += dt; sh.v.y -= 3.2 * dt;
      sh.m.position.addScaledVector(sh.v, dt);
      sh.m.rotation.x += sh.w.x * dt; sh.m.rotation.y += sh.w.y * dt; sh.m.rotation.z += sh.w.z * dt;
    }
    for (const sm of this.smokes) {
      if (sm.t > 0.9) { sm.s.visible = false; continue; }
      sm.t += dt; sm.s.position.addScaledVector(sm.v, dt);
      sm.s.scale.setScalar(0.02 + sm.t * 0.12); sm.s.material.opacity = 0.35 * (1 - sm.t / 0.9);
    }
  }

  render() { this.renderer.render(this.scene, this.camera); }

  // muzzle position in screen pixels (for effects drawn in 2D)
  muzzleScreen() {
    const v = this.muzzleLocal.clone().applyMatrix4(this.recoilG.matrixWorld).project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight };
  }
}
