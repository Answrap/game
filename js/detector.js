// Pose detection: in a worker when possible, otherwise on the main thread.
const LIB = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.cjs';
const LIB_ESM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs';
const WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
const MODEL = 'models/pose_landmarker_lite.task';

export class Detector {
  constructor() {
    this.state = 'idle'; this.pct = 0; this.poses = []; this.size = { w: 1, h: 1 };
    this.worker = null; this.main = null; this.busy = false; this.lastTime = -1; this.id = 0; this.lastMain = 0;
  }

  async load(onProgress) {
    if (this.state === 'loading' || this.state === 'ready') return this._p;
    this.state = 'loading';
    this._p = (async () => {
      try {
        const res = await fetch(MODEL);
        const total = +res.headers.get('content-length') || 5777746;
        const reader = res.body.getReader(); const chunks = []; let got = 0;
        for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); got += value.length; this.pct = Math.min(99, Math.round(got / total * 100)); onProgress && onProgress(); }
        const buf = new Uint8Array(got); let o = 0; for (const c of chunks) { buf.set(c, o); o += c.length; }
        let ok = false;
        if (typeof Worker !== 'undefined' && typeof createImageBitmap === 'function') ok = await this.startWorker(buf.slice().buffer);
        if (!ok) await this.startMain(buf);
        this.state = 'ready';
      } catch (e) { console.error(e); this.state = 'fail'; }
      onProgress && onProgress();
    })();
    return this._p;
  }

  startWorker(model) {
    return new Promise((resolve) => {
      let w;
      try { w = new Worker('js/pose-worker.js'); } catch (_) { resolve(false); return; }
      const to = setTimeout(() => { w.terminate(); resolve(false); }, 45000);
      w.onmessage = (e) => {
        const d = e.data;
        if (d.type === 'ready') { clearTimeout(to); this.worker = w; w.onmessage = (ev) => this.onResult(ev.data); resolve(true); }
        else if (d.type === 'error') { clearTimeout(to); console.warn('worker failed:', d.msg); w.terminate(); resolve(false); }
      };
      w.onerror = (e) => { clearTimeout(to); console.warn('worker error', e.message); w.terminate(); resolve(false); };
      w.postMessage({ type: 'init', lib: LIB, wasm: WASM, model }, [model]);
    });
  }

  async startMain(buf) {
    const V = await import(LIB_ESM);
    const files = await V.FilesetResolver.forVisionTasks(WASM);
    const opts = (delegate) => ({ baseOptions: { modelAssetBuffer: buf, delegate }, runningMode: 'VIDEO', numPoses: 2,
      minPoseDetectionConfidence: 0.45, minPosePresenceConfidence: 0.45, minTrackingConfidence: 0.45 });
    try { this.main = await V.PoseLandmarker.createFromOptions(files, opts('GPU')); }
    catch (_) { this.main = await V.PoseLandmarker.createFromOptions(files, opts('CPU')); }
  }

  onResult(d) {
    this.busy = false;
    if (d.type === 'result' && d.id === this.id) { this.poses = d.poses; this.stamp = performance.now(); }
  }

  // call every frame; sends the newest camera frame when the detector is free
  feed(video) {
    if (this.state !== 'ready' || video.readyState < 2 || !video.videoWidth) return;
    if (video.currentTime === this.lastTime) return;
    this.size = { w: video.videoWidth, h: video.videoHeight };
    const now = performance.now();
    if (this.worker) {
      if (this.busy) return;
      this.busy = true; this.lastTime = video.currentTime; const id = ++this.id;
      createImageBitmap(video).then((bmp) => this.worker.postMessage({ type: 'frame', bmp, ts: now, id }, [bmp]))
        .catch(() => { this.busy = false; });
    } else if (this.main && now - this.lastMain > 45) {
      this.lastMain = now; this.lastTime = video.currentTime;
      try {
        const r = this.main.detectForVideo(video, now);
        this.poses = (r.landmarks || []).map((lm) => lm.map((p) => [p.x, p.y, p.visibility ?? 1])); this.stamp = now;
      } catch (e) { console.warn(e); }
    }
  }
  clear() { this.poses = []; }
}
