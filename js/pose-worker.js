// Classic worker: runs pose detection off the main thread so the gun animates at full frame rate.
/* eslint-disable no-undef */
self.module = { exports: {} }; self.exports = self.module.exports;
var SNAP_LM = null;

self.onmessage = async function (e) {
  var d = e.data;
  if (d.type === 'init') {
    try {
      var code = await (await fetch(d.lib)).text();
      importScripts(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
      var VIS = self.module.exports;
      var files = await VIS.FilesetResolver.forVisionTasks(d.wasm);
      var opts = function (delegate) {
        return { baseOptions: { modelAssetBuffer: new Uint8Array(d.model), delegate: delegate }, runningMode: 'VIDEO', numPoses: 2,
          minPoseDetectionConfidence: 0.45, minPosePresenceConfidence: 0.45, minTrackingConfidence: 0.45 };
      };
      try { SNAP_LM = await VIS.PoseLandmarker.createFromOptions(files, opts('GPU')); }
      catch (err) { SNAP_LM = await VIS.PoseLandmarker.createFromOptions(files, opts('CPU')); }
      self.postMessage({ type: 'ready' });
    } catch (err) { self.postMessage({ type: 'error', msg: String(err && err.message || err) }); }
  } else if (d.type === 'frame') {
    var out = null;
    try {
      var r = SNAP_LM.detectForVideo(d.bmp, d.ts);
      out = (r.landmarks || []).map(function (lm) { return lm.map(function (p) { return [p.x, p.y, p.visibility == null ? 1 : p.visibility]; }); });
    } catch (err) { out = []; }
    d.bmp.close();
    self.postMessage({ type: 'result', poses: out, id: d.id });
  }
};
