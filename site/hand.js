// Nhận dạng bàn tay bằng MediaPipe Hand Landmarker (Apache-2.0), chạy hoàn toàn trên máy người chơi.
// Ưu tiên chạy trong Web Worker (hình game không bị giật); trình duyệt nào không hỗ trợ thì chạy luồng chính.
import { FilesetResolver, HandLandmarker } from './vendor/mediapipe/vision_bundle.mjs';

const TIP = 8; // đầu ngón trỏ
const BASE = new URL('./', location.href).href;

export class HandTracker {
  constructor(video) {
    this.video = video; this.lm = null; this.worker = null; this.pending = false;
    this.lastVT = -1; this.queue = []; this.ms = 0; this.delegate = ''; this.mode = '';
  }

  async load(onMsg) {
    const q = new URLSearchParams(location.search);
    const delegate = q.get('delegate') || 'GPU';
    if (q.get('worker') !== '0' && typeof Worker !== 'undefined' && typeof createImageBitmap === 'function') {
      try { await this.loadWorker(delegate); this.mode = 'worker'; return; }
      catch (e) { console.warn('worker failed, fallback main thread', e); if (this.worker) this.worker.terminate(); this.worker = null; }
    }
    onMsg && onMsg('Đang tải bộ nhận dạng bàn tay…');
    const fileset = await FilesetResolver.forVisionTasks(BASE + 'vendor/mediapipe/wasm');
    const opts = d => ({
      baseOptions: { modelAssetPath: BASE + 'models/hand_landmarker.task', delegate: d },
      runningMode: 'VIDEO', numHands: 2,
      minHandDetectionConfidence: 0.35, minHandPresenceConfidence: 0.35, minTrackingConfidence: 0.3,
    });
    if (delegate === 'CPU') { this.lm = await HandLandmarker.createFromOptions(fileset, opts('CPU')); this.delegate = 'CPU'; }
    else {
      try { this.lm = await HandLandmarker.createFromOptions(fileset, opts('GPU')); this.delegate = 'GPU'; }
      catch (e) { this.lm = await HandLandmarker.createFromOptions(fileset, opts('CPU')); this.delegate = 'CPU'; }
    }
    this.mode = 'main';
  }

  loadWorker(delegate) {
    return new Promise((res, rej) => {
      const w = new Worker(new URL('./hand-worker.js?v=__V__', import.meta.url));
      this.worker = w;
      const to = setTimeout(() => rej(new Error('worker timeout')), 45000);
      w.onerror = e => { clearTimeout(to); rej(e); };
      w.onmessage = e => {
        const m = e.data;
        if (m.type === 'ready') { clearTimeout(to); this.delegate = m.delegate; w.onmessage = ev => this.onWorker(ev.data); res(); }
        else if (m.type === 'error') { clearTimeout(to); rej(new Error(m.msg)); }
      };
      w.postMessage({ type: 'init', base: BASE, delegate });
    });
  }

  onWorker(m) {
    if (m.type !== 'hands') return;
    this.pending = false; this.ms = this.ms * 0.8 + m.ms * 0.2; this.results = (this.results || 0) + 1;
    if (m.err) this.lastErr = m.err;
    this.queue.push(m.hands);
  }

  // Worker không trả kết quả sau vài giây (một số trình duyệt) -> chạy luồng chính
  async fallbackMain() {
    if (this.worker) { this.worker.terminate(); this.worker = null; }
    const q = new URLSearchParams(location.search);
    const fileset = await FilesetResolver.forVisionTasks(BASE + 'vendor/mediapipe/wasm');
    const opts = d => ({ baseOptions: { modelAssetPath: BASE + 'models/hand_landmarker.task', delegate: d }, runningMode: 'VIDEO', numHands: 2,
      minHandDetectionConfidence: 0.35, minHandPresenceConfidence: 0.35, minTrackingConfidence: 0.3 });
    try { this.lm = await HandLandmarker.createFromOptions(fileset, opts(q.get('delegate') || 'GPU')); this.delegate = q.get('delegate') || 'GPU'; }
    catch (e) { this.lm = await HandLandmarker.createFromOptions(fileset, opts('CPU')); this.delegate = 'CPU'; }
    this.mode = 'main'; this.lastVT = -1;
  }

  // Gọi mỗi khung hình. Trả về null nếu chưa có kết quả mới; ngược lại mảng {id, x, y} (0..1, ảnh gốc chưa lật).
  detect(now) {
    const v = this.video;
    if (this.worker) {
      if (!this.pending && v.readyState >= 2 && v.currentTime !== this.lastVT) {
        this.lastVT = v.currentTime; this.pending = true;
        createImageBitmap(v).then(bmp => this.worker.postMessage({ type: 'frame', bmp, ts: now }, [bmp]))
          .catch(() => { this.pending = false; });
      }
      return this.queue.length ? this.queue.shift() : null;
    }
    if (!this.lm || v.readyState < 2 || v.currentTime === this.lastVT) return null;
    this.lastVT = v.currentTime; this.results = (this.results || 0) + 1;
    const t0 = performance.now();
    const r = this.lm.detectForVideo(v, now);
    this.ms = this.ms * 0.8 + (performance.now() - t0) * 0.2;
    const out = (r.landmarks || []).map((l, i) => {
      const h = r.handedness && r.handedness[i] && r.handedness[i][0];
      return { id: h ? h.categoryName : 'H' + i, x: l[TIP].x, y: l[TIP].y, pts: l.map(p => [p.x, p.y]) };
    });
    if (out.length === 2 && out[0].id === out[1].id) { out[0].id = 'A'; out[1].id = 'B'; }
    return out;
  }
}
