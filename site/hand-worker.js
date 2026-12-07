// Worker nhận dạng bàn tay: chạy MediaPipe ngoài luồng chính để hình game luôn mượt.
// Worker kiểu classic: thư viện MediaPipe cần importScripts để nạp phần WASM.
self.module = { exports: {} }; self.exports = self.module.exports;
importScripts('vendor/mediapipe/vision_bundle.js');
const { FilesetResolver, HandLandmarker } = self.module.exports;

let lm = null, busy = false;
const TIP = 8;

async function make(base, delegate) {
  const fileset = await FilesetResolver.forVisionTasks(base + 'vendor/mediapipe/wasm');
  return HandLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: base + 'models/hand_landmarker.task', delegate },
    runningMode: 'VIDEO', numHands: 2,
    minHandDetectionConfidence: 0.35, minHandPresenceConfidence: 0.35, minTrackingConfidence: 0.3,
  });
}

self.onmessage = async e => {
  const m = e.data;
  if (m.type === 'init') {
    let delegate = m.delegate || 'GPU';
    try { lm = await make(m.base, delegate); }
    catch (err) {
      if (delegate === 'CPU') { self.postMessage({ type: 'error', msg: String(err) }); return; }
      try { delegate = 'CPU'; lm = await make(m.base, 'CPU'); }
      catch (err2) { self.postMessage({ type: 'error', msg: String(err2) }); return; }
    }
    self.postMessage({ type: 'ready', delegate });
  } else if (m.type === 'frame') {
    if (!lm || busy) { m.bmp.close(); return; }
    busy = true;
    const t0 = performance.now();
    try {
      const r = lm.detectForVideo(m.bmp, m.ts);
      const hands = (r.landmarks || []).map((l, i) => {
        const h = r.handedness && r.handedness[i] && r.handedness[i][0];
        return { id: h ? h.categoryName : 'H' + i, x: l[TIP].x, y: l[TIP].y, pts: l.map(p => [p.x, p.y]) };
      });
      if (hands.length === 2 && hands[0].id === hands[1].id) { hands[0].id = 'A'; hands[1].id = 'B'; }
      self.postMessage({ type: 'hands', hands, ts: m.ts, ms: performance.now() - t0 });
    } catch (err) {
      self.postMessage({ type: 'hands', hands: [], ts: m.ts, ms: 0, err: String(err) });
    }
    m.bmp.close(); busy = false;
  }
};
