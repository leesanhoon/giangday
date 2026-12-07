// Chém Đáp Án – câu hỏi hiện trên, đáp án bay lên, chém đáp án đúng.
// Chơi bằng cảm ứng/chuột hoặc ngón tay qua camera (MediaPipe, chạy trên máy).
import * as SFX from './audio.js?v=__V__';
import { HandTracker } from './hand.js?v=__V__';

const Q = new URLSearchParams(location.search);
const HW = Q.get('hw');            // mã bài về nhà
let HWA = null;                     // bài về nhà đã tải
let MON = Q.get('mon') || 'toan';
let SUBJ = subjectById(MON) || SUBJECTS[0];
const cv = document.getElementById('cv'), cx = cv.getContext('2d');
const video = document.getElementById('cam');
const $ = id => document.getElementById(id);
let W = 0, H = 0, DPR = 1, MIN = 0, bgCache = null;
const FONT = "'Baloo 2', system-ui, sans-serif";
const TEAM = [{ name: 'Đội Xanh', col: '#3d9bff' }, { name: 'Đội Đỏ', col: '#ff5a5a' }];
const BUB_COLS = [['#ff6b6b', '#c73a3a'], ['#4dabf7', '#1f6fb8'], ['#ffb02e', '#c27100'], ['#51cf66', '#2b8a3e'], ['#b197fc', '#6741d9']];
const SPEED = { slow: 0.11, mid: 0.16, fast: 0.23 };
const PREF_KEY = 'gd_pref_v1';

// ---------- cài đặt ----------
const pref = Object.assign({ n: '10', speed: 'mid', teams: '1' }, JSON.parse(localStorage.getItem(PREF_KEY) || '{}'));
let lessons = lessonsOf(MON), lessonId = null;

const S = {
  scene: 'setup', mode: 'touch', t: 0, teams: 1, items: [], qi: 0, areas: [], bubs: [], pieces: [], parts: [], texts: [], blades: {},
  shake: 0, flash: 0, flashCol: '#fff', starter: null, check: null, hands: [], handSeenT: 0, log: [], nextT: null, G: 0,
};
window.game = { S, step: dt => step(dt), slice: (a, b, c, d) => sliceSeg('test', a, b, c, d, 1e5), tap: (x, y) => tapAt('test', x, y) };

function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = innerWidth; H = innerHeight; MIN = Math.min(W, H);
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  cx.setTransform(DPR, 0, 0, DPR, 0, 0); bgCache = null;
  if (S.teams) layoutAreas();
}
addEventListener('resize', resize);

function buildSetup() {
  $('title').textContent = SUBJ.game; $('subt').textContent = `${SUBJ.name} · Lớp 4`;
  document.title = `${SUBJ.game} – ${SUBJ.name} lớp 4`;
  document.documentElement.style.setProperty('--c1', SUBJ.c1);
  lessons = lessonsOf(MON);
  const want = Q.get('bai') || localStorage.getItem('gd_lesson_' + MON);
  lessonId = (lessons.find(l => l.id === want) || lessons[0] || {}).id;
  $('lessons').innerHTML = lessons.map(l => `<button data-id="${esc(l.id)}" class="${l.id === lessonId ? 'on' : ''}">${esc(l.name)}${l.custom ? '<span class="co">của cô</span>' : ''}${l.review ? '<span class="co">lớp hay sai</span>' : ''}</button>`).join('')
    || '<p>Môn này chưa có câu hỏi.</p>';
  $('gameTabs').innerHTML = GAMES.map(g => `<a class="${g.id === 'quiz' ? 'on' : ''}" href="${g.url(MON)}">${g.name}</a>`).join('');
  Turns.onChange = m => { $('teamSeg').style.opacity = m === 'off' ? 1 : 0.35; $('teamSeg').title = m === 'off' ? '' : 'Khi chơi theo lớp, mỗi lượt 1 bạn'; };
  Turns.setupUI($('turnBox'));
  $('lessons').onclick = e => { const b = e.target.closest('button'); if (!b) return; lessonId = b.dataset.id; localStorage.setItem('gd_lesson_' + MON, lessonId); [...$('lessons').children].forEach(x => x.classList.toggle('on', x === b)); SFX.play('click'); };
  document.querySelectorAll('#setup .seg[data-k]').forEach(seg => {
    const k = seg.dataset.k;
    const sync = () => [...seg.children].forEach(b => b.classList.toggle('on', b.dataset.v === pref[k]));
    sync();
    seg.onclick = e => { const b = e.target.closest('button'); if (!b) return; pref[k] = b.dataset.v; localStorage.setItem(PREF_KEY, JSON.stringify(pref)); sync(); };
  });
}

// ---------- khu vực chơi (1 hoặc 2 đội) ----------
function qbarBottom() {
  const el = $('qbar0'); const r = el.getBoundingClientRect();
  return r.height ? r.bottom : H * 0.2;
}
function layoutAreas() {
  const n = S.teams;
  S.areas = [...Array(n)].map((_, i) => Object.assign(S.areas[i] || { score: 0, state: 'idle', frozen: 0, wrong: false, streak: 0 }, { i, x0: (W / n) * i, x1: (W / n) * (i + 1) }));
}

// ---------- bong bóng đáp án ----------
function fontSize() { return Math.round(Math.max(24, Math.min(58, MIN * (S.teams === 2 ? 0.042 : 0.05)))); }
function wrapText(txt, fs, maxW) {
  cx.font = `800 ${fs}px ${FONT}`;
  if (cx.measureText(txt).width <= maxW || !txt.includes(' ')) return [txt];
  const words = txt.split(' '); let best = null;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' '), b = words.slice(i).join(' ');
    const w = Math.max(cx.measureText(a).width, cx.measureText(b).width);
    if (!best || w < best.w) best = { w, lines: [a, b] };
  }
  return best.lines;
}
function makeBubble(txt, ok, area, lane, nLanes, delay, colIdx) {
  const aw = area.x1 - area.x0, laneW = aw / nLanes;
  let fs = fontSize();
  const padX = fs * 0.7, padY = fs * 0.42, maxTW = laneW * 0.92 - padX * 2;
  let lines = wrapText(txt, fs, maxTW);
  cx.font = `800 ${fs}px ${FONT}`;
  let tw = Math.max(...lines.map(l => cx.measureText(l).width));
  if (tw > maxTW) { fs = Math.max(18, Math.floor(fs * maxTW / tw)); cx.font = `800 ${fs}px ${FONT}`; lines = wrapText(txt, fs, maxTW); tw = Math.max(...lines.map(l => cx.measureText(l).width)); }
  const hw = Math.max(fs * 1.3, tw / 2 + padX), hh = (lines.length * fs * 1.05) / 2 + padY;
  const top = qbarBottom() + hh + MIN * 0.03;
  const peakY = Math.min(H * 0.62, top + (lane % 2 ? H * 0.17 : 0) + Math.random() * H * 0.06);
  const x = area.x0 + laneW * (lane + 0.5) + (Math.random() - 0.5) * laneW * 0.12;
  const y0 = H + hh + 4, G = S.G;
  const vy = -Math.sqrt(2 * G * (y0 - peakY));
  const b = { txt, lines, fs, ok, area: area.i, x, y: y0, vx: (Math.random() - 0.5) * laneW * 0.06, vy, hw, hh, delay, alive: true, launched: false, wob: Math.random() * 6, col: BUB_COLS[colIdx % BUB_COLS.length], glow: 0, fade: 0, hist: [] };
  S.bubs.push(b); return b;
}
function renderBar(i, it) {
  const bar = $('qbar' + i); bar.classList.remove('reveal', 'frozen');
  bar.querySelector('.qn').textContent = `Câu ${S.qi + 1}/${S.items.length}`;
  bar.querySelector('.qt').textContent = it.q;
  bar.querySelectorAll('.qimg,.qcred,.qsay').forEach(e => e.remove());
  if (it.img) {
    const im = document.createElement('img'); im.className = 'qimg'; im.src = it.img; im.alt = ''; bar.appendChild(im);
    im.onload = () => { if (S.bubs.length) relayoutBubbles(); };
    if (it.credit) { const c = document.createElement('div'); c.className = 'qcred'; c.textContent = 'Ảnh: ' + it.credit; bar.appendChild(c); }
  }
  if (it.say) { const b = document.createElement('button'); b.className = 'qsay'; b.textContent = 'Nghe lại'; b.onclick = e => { e.stopPropagation(); speak(it.say); }; bar.appendChild(b); }
}
// ảnh tải xong làm thanh câu hỏi cao lên: đẩy điểm bay cao nhất của bong bóng xuống cho khỏi che
function relayoutBubbles() {
  const top = qbarBottom();
  for (const b of S.bubs) {
    if (!b.alive || b.vy > 0) continue;
    const minPeak = top + b.hh + MIN * 0.03, g = S.G;
    const peak = b.y - (b.vy * b.vy) / (2 * g);
    if (peak < minPeak) b.vy = -Math.sqrt(Math.max(0, 2 * g * (b.y - minPeak)));
  }
}
let voices = [];
function loadVoices() { try { voices = speechSynthesis.getVoices(); } catch (e) {} }
if ('speechSynthesis' in window) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }
function speak(txt) {
  if (!('speechSynthesis' in window)) return;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(txt); u.lang = 'en-US'; u.rate = 0.85;
    const v = voices.find(v => /^en[-_]US/i.test(v.lang) && /Google|Samantha|Microsoft (Aria|Jenny|Zira)/i.test(v.name)) || voices.find(v => /^en[-_]US/i.test(v.lang)) || voices.find(v => /^en/i.test(v.lang));
    if (v) u.voice = v;
    speechSynthesis.speak(u);
  } catch (e) {}
}
function launchQuestion() {
  const it = S.items[S.qi];
  const opts = shuffle([{ t: it.a, ok: true }, ...it.w.map(t => ({ t, ok: false }))]);
  const colOff = Math.floor(Math.random() * BUB_COLS.length);
  for (let i = 0; i < S.teams; i++) renderBar(i, it);
  if (it.say) speak(it.say);
  for (const a of S.areas) {
    a.state = 'live'; a.wrong = false; a.frozen = 0;
    const lanes = shuffle([...Array(opts.length).keys()]);
    opts.forEach((o, k) => makeBubble(o.t, o.ok, a, lanes[k], opts.length, 0.25 + k * 0.32, colOff + k));
  }
  SFX.play('swish1', 0.3, 1.2);
}

// ---------- chém ----------
function segRect(ax, ay, bx, by, x0, y0, x1, y1) {
  // Liang–Barsky: đoạn AB có cắt hình chữ nhật không
  let t0 = 0, t1 = 1; const dx = bx - ax, dy = by - ay;
  for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dy, ay - y0], [dy, y1 - ay]]) {
    if (p === 0) { if (q < 0) return false; continue; }
    const r = q / p;
    if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
  }
  return true;
}
function hitBub(b, ax, ay, bx, by, cam) {
  const m = cam ? MIN * 0.035 : MIN * 0.008;
  if (segRect(ax, ay, bx, by, b.x - b.hw - m, b.y - b.hh - m, b.x + b.hw + m, b.y + b.hh + m)) return true;
  if (cam) for (const h of b.hist) if (segRect(ax, ay, bx, by, h.x - b.hw - m, h.y - b.hh - m, h.x + b.hw + m, h.y + b.hh + m)) return true;
  return false;
}
function areaAt(x) { return S.teams === 2 ? (x < W / 2 ? 0 : 1) : 0; }
function sliceSeg(id, ax, ay, bx, by, speed) {
  const CAM = S.mode === 'camera';
  if (CAM && speed < MIN * 0.3) return;
  const ang = Math.atan2(by - ay, bx - ax);
  if (S.starter && S.starter.alive && segRect(ax, ay, bx, by, S.starter.x - S.starter.hw, S.starter.y - S.starter.hh, S.starter.x + S.starter.hw, S.starter.y + S.starter.hh)) {
    S.starter.alive = false; cutBub(S.starter, ang, true); S.starter = null; countdown(); return;
  }
  if (S.scene !== 'play') return;
  for (const b of S.bubs) {
    if (!b.alive || !b.launched || b.fade) continue;
    const a = S.areas[b.area];
    if (a.state !== 'live' || a.frozen > 0) continue;
    if (S.teams === 2 && areaAt((ax + bx) / 2) !== b.area) continue; // mỗi đội chỉ chém phần sân của mình
    if (!hitBub(b, ax, ay, bx, by, CAM)) continue;
    choose(b, ang); break; // mỗi nhát chỉ tính 1 đáp án
  }
}
function tapAt(id, x, y) {
  if (S.mode === 'camera') return;
  sliceSeg(id, x - 1, y - 1, x + 1, y + 1, 1e5);
}
function choose(b, ang) {
  const a = S.areas[b.area], it = S.items[S.qi];
  b.alive = false; cutBub(b, ang, b.ok);
  if (b.ok) {
    const first = !a.wrong;
    let pts = first ? 10 : 5;
    if (first) { a.streak++; if (a.streak >= 3) pts += 5; } else a.streak = 0;
    a.score += pts; a.state = 'done';
    popText(`+${pts}`, b.x, b.y - b.hh, '#7dffb0', 1.3);
    if (first && a.streak >= 3) popText(`Chuỗi ${a.streak} câu!`, b.x, b.y + b.hh + 20, '#ffe34d', 1);
    SFX.play('gold', 0.8); SFX.play('combo', 0.5, 1.2);
    confetti(b.x, b.y);
    S.log.push({ q: it.q, a: it.a, ok: S.teams === 1 ? first : true, team: a.i, qi: S.qi });
    if (S.teams === 1) unitResult(it, first, pts);
    if (S.teams === 2) {
      const o = S.areas[1 - a.i]; if (o.state === 'live') o.state = 'lost';
      for (const x of S.bubs) if (x.alive) x.fade = 0.001;
      $('qbar' + a.i).classList.add('reveal'); $('qbar' + (1 - a.i)).classList.add('reveal');
      $('qbar' + (1 - a.i)).querySelector('.qt').textContent = `${TEAM[a.i].name} trả lời đúng: ${it.a}`;
    } else for (const x of S.bubs) if (x.alive && x.area === a.i) x.fade = 0.001;
    $('qbar' + a.i).querySelector('.qt').textContent = `✔ ${it.a}`;
    updateHud(); S.nextT = S.t + 1.4;
  } else {
    a.wrong = true; a.streak = 0;
    S.shake = 0.35; SFX.play('chop', 0.9, 0.8); SFX.play('miss', 0.6);
    popText('Sai rồi!', b.x, b.y - b.hh, '#ff6b5b', 1.2);
    if (S.teams === 2) { a.frozen = 2; $('qbar' + a.i).classList.add('frozen'); popText('Đóng băng 2 giây', (a.x0 + a.x1) / 2, H * 0.55, '#bfe6ff', 1); }
    else { a.frozen = 0.7; for (const x of S.bubs) if (x.alive && x.ok && x.area === a.i) x.glow = 1; } // nghỉ ngắn để không vung bừa; gợi ý đáp án đúng
  }
}
function cutBub(b, ang, good) {
  const n = ang + Math.PI / 2, sp = MIN * 0.25;
  for (const side of [-1, 1]) S.pieces.push({ b, x: b.x, y: b.y, cutAng: ang, side, rot: 0, vx: (b.vx || 0) * 0.4 + Math.cos(n) * sp * side, vy: Math.sin(n) * sp * side - MIN * 0.15, vr: side * (1 + Math.random() * 2), life: 1.6, gray: !good });
  for (let i = 0; i < 18; i++) {
    const a = Math.random() * Math.PI * 2, s = (0.4 + Math.random()) * MIN * 0.5;
    S.parts.push({ x: b.x, y: b.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - MIN * 0.2, r: 3 + Math.random() * 5, col: good ? b.col[0] : '#888', life: 0.6, max: 0.6, g: 1 });
  }
  SFX.play(Math.random() < 0.5 ? 'slice1' : 'slice2', 0.8);
}
function confetti(x, y) {
  const cols = ['#ffe34d', '#7dffb0', '#6cc4ff', '#ff8ad8', '#fff'];
  for (let i = 0; i < 40; i++) {
    const a = Math.random() * Math.PI * 2, s = (0.5 + Math.random()) * MIN * 0.7;
    S.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - MIN * 0.3, r: 4 + Math.random() * 5, col: cols[i % 5], life: 1.1, max: 1.1, g: 0.8, sq: true, rot: Math.random() * 6 });
  }
  S.flash = 0.18; S.flashCol = '#eaffef';
}
function popText(txt, x, y, col, scale = 1) { S.texts.push({ txt, x: Math.max(120, Math.min(W - 120, x)), y, col, scale, life: 1.1 }); }

// ---------- lưỡi dao ----------
function bladeMove(id, x, y, t, jump = false) {
  const b = S.blades[id] || (S.blades[id] = { pts: [], last: null });
  if (b.last && !jump) {
    const dt = Math.max(1 / 120, t - b.last.t), d = Math.hypot(x - b.last.x, y - b.last.y), speed = d / dt;
    b.speed = speed;
    if (speed > MIN * 0.5 && d > 6 && (!b.lastWhoosh || t - b.lastWhoosh > 0.25)) { SFX.whoosh(speed / (MIN * 3)); b.lastWhoosh = t; }
    sliceSeg(id, b.last.x, b.last.y, x, y, speed);
  } else b.pts.length = 0;
  b.pts.push({ x, y, t }); b.last = { x, y, t };
}
function bladeEnd(id) { const b = S.blades[id]; if (b) b.last = null; }
const ptr = {};
cv.addEventListener('pointerdown', e => { SFX.unlock(); ptr[e.pointerId] = 1; bladeMove('p' + e.pointerId, e.clientX, e.clientY, S.t, true); tapAt('p' + e.pointerId, e.clientX, e.clientY); });
cv.addEventListener('pointermove', e => {
  if (!ptr[e.pointerId]) return;
  const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
  for (const ev of evs) bladeMove('p' + e.pointerId, ev.clientX, ev.clientY, S.t);
});
const up = e => { delete ptr[e.pointerId]; bladeEnd('p' + e.pointerId); };
cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up); cv.addEventListener('pointerleave', up);

// ---------- camera ----------
let tracker = null, camOK = false;
const smooth = {};
async function startCamera() {
  show('loading'); $('loadTxt').textContent = 'Đang bật camera…';
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('nocam');
    if (!camOK) {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60 } } });
      video.srcObject = stream; await video.play();
      $('loadTxt').textContent = 'Đang tải bộ nhận dạng bàn tay… (lần đầu hơi lâu)';
      tracker = new HandTracker(video);
      await tracker.load(m => { $('loadTxt').textContent = m; });
      camOK = true; S.camT = S.t; window.game.tracker = tracker;
    }
    S.mode = 'camera'; checkScene();
  } catch (e) {
    console.warn(e); show('setup');
    alert(e && e.name === 'NotAllowedError'
      ? 'Chưa cho phép dùng camera. Bấm biểu tượng ổ khoá trên thanh địa chỉ → cho phép Camera, rồi thử lại. Hoặc chơi bằng cảm ứng.'
      : 'Không bật được camera trên máy này. Hãy chơi bằng cảm ứng / chuột.');
  }
}
function camToScreen(nx, ny) {
  const vw = video.videoWidth || 640, vh = video.videoHeight || 480;
  const s = Math.max(W / vw, H / vh), dw = vw * s, dh = vh * s;
  return { x: (W - dw) / 2 + (1 - nx) * dw, y: (H - dh) / 2 + ny * dh };
}
function trackHands(nowMs) {
  if (!camOK || !tracker || S.mode !== 'camera') return;
  const hands = tracker.detect(nowMs); if (!hands) return;
  const seen = new Set();
  S.hands = hands.map(h => h.pts ? h.pts.map(([x, y]) => camToScreen(x, y)) : []);
  for (const h of hands) {
    const p = camToScreen(h.x, h.y), id = 'h' + h.id, s = smooth[id];
    const jump = !s || S.t - s.t > 0.9, k = 0.75;
    const x = jump ? p.x : s.x + (p.x - s.x) * k, y = jump ? p.y : s.y + (p.y - s.y) * k;
    smooth[id] = { x, y, t: S.t }; bladeMove(id, x, y, S.t, jump); seen.add(id);
  }
  if (hands.length) S.handSeenT = S.t;
  for (const id in smooth) if (!seen.has(id) && S.t - smooth[id].t > 0.9) { bladeEnd(id); delete smooth[id]; }
}

// ---------- kiểm tra ngón tay ----------
const CHECK_HOLD = 0.5;
function checkScene() {
  show(null); S.scene = 'check'; S.bubs = []; S.starter = null; $('hud').classList.add('hide'); $('checkBar').classList.remove('hide');
  const r = Math.max(50, MIN * 0.075);
  S.check = { i: 0, hold: 0, t0: S.t, done: false, targets: [[0.3, 0.4], [0.5, 0.62], [0.7, 0.4]].map(([x, y]) => ({ x: W * x, y: H * y, r, ok: false })) };
  center('Kiểm tra ngón tay<small>Đưa đầu ngón trỏ vào vòng tròn đang sáng và giữ yên</small>');
}
function stepCheck(dt) {
  const c = S.check; if (!c || c.done) return;
  const tg = c.targets[c.i];
  const inside = Object.values(smooth).some(s => S.t - s.t < 0.4 && Math.hypot(s.x - tg.x, s.y - tg.y) < tg.r * 1.15);
  c.hold = inside ? c.hold + dt : Math.max(0, c.hold - dt * 1.5);
  if (c.hold >= CHECK_HOLD) {
    tg.ok = true; c.hold = 0; SFX.play('combo', 0.6, 1 + c.i * 0.15);
    if (++c.i >= c.targets.length) { c.done = true; center('Đã nhận ngón tay!'); setTimeoutGame(() => { if (S.scene === 'check') readyScene(); }, 1.2); }
  }
  const tr = tracker || {}, el = $('checkMsg'), seenAgo = S.t - S.handSeenT, waited = S.t - c.t0;
  let msg, cls = '';
  if (!tr.results && waited > 4) { msg = 'Máy chưa xử lý được hình camera. Thử tải lại trang, hoặc dùng Chrome.'; cls = 'bad'; }
  else if (seenAgo < 0.5) { msg = `✔ Đã thấy ${S.hands.length} bàn tay`; cls = 'good'; }
  else if (waited > 5) { msg = 'Chưa thấy tay – đứng cách camera 1–2 m, bật thêm đèn, xoè bàn tay hướng vào camera'; cls = 'bad'; }
  else msg = 'Đang tìm bàn tay… giơ tay lên trước camera';
  if (el.textContent !== msg) { el.textContent = msg; el.className = cls; }
}
const HAND_LINKS = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];
function drawSkeleton(alpha) {
  if (!S.hands || S.t - S.handSeenT > 0.5) return;
  cx.save(); cx.globalAlpha = alpha; cx.lineCap = 'round';
  for (const pts of S.hands) {
    if (pts.length < 21) continue;
    cx.strokeStyle = 'rgba(255,255,255,.85)'; cx.lineWidth = 4;
    cx.beginPath(); for (const [a, b] of HAND_LINKS) { cx.moveTo(pts[a].x, pts[a].y); cx.lineTo(pts[b].x, pts[b].y); } cx.stroke();
    for (let i = 0; i < 21; i++) { cx.fillStyle = i === 8 ? '#7dffb0' : '#ffb02e'; cx.beginPath(); cx.arc(pts[i].x, pts[i].y, i === 8 ? 10 : 5, 0, Math.PI * 2); cx.fill(); }
  }
  cx.restore();
}
function drawCheck() {
  const c = S.check; if (!c) return;
  c.targets.forEach((tg, i) => {
    const active = i === c.i && !c.done, pulse = active ? 1 + Math.sin(S.t * 5) * 0.06 : 1;
    cx.save(); cx.translate(tg.x, tg.y); cx.lineWidth = 6;
    cx.strokeStyle = tg.ok ? '#7dffb0' : active ? 'rgba(255,255,255,.95)' : 'rgba(255,255,255,.3)';
    cx.fillStyle = tg.ok ? 'rgba(125,255,176,.25)' : active ? 'rgba(255,176,46,.18)' : 'rgba(0,0,0,.15)';
    cx.beginPath(); cx.arc(0, 0, tg.r * pulse, 0, Math.PI * 2); cx.fill(); cx.stroke();
    if (active && c.hold > 0) { cx.strokeStyle = '#7dffb0'; cx.lineWidth = 10; cx.beginPath(); cx.arc(0, 0, tg.r * pulse + 9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, c.hold / CHECK_HOLD)); cx.stroke(); }
    cx.fillStyle = '#fff'; cx.font = `800 ${tg.r * 0.8 | 0}px ${FONT}`; cx.textAlign = 'center'; cx.textBaseline = 'middle';
    cx.fillText(tg.ok ? '✓' : String(i + 1), 0, 2); cx.restore();
  });
}

// ---------- cảnh ----------
const timers = [];
function setTimeoutGame(fn, s) { timers.push({ t: S.t + s, fn }); }
function show(id) { for (const p of ['setup', 'loading', 'over']) $(p).classList.toggle('hide', p !== id); }
function center(html) { const c = $('center'); c.innerHTML = html || ''; c.classList.toggle('hide', !html); }
function unitResult(it, ok, pts) {
  if (!HW) Stats.record(S.lesson.mon || MON, it, ok);
  Turns.unitDone(pts, ok, { mon: MON, game: 'quiz' });
}
function prepareRound() {
  const L = HWA ? { id: 'hw', name: HWA.title, items: HWA.payload.items, mon: MON } : (lessons.find(l => l.id === lessonId) || lessons[0]);
  if (!L) { alert('Môn này chưa có câu hỏi.'); return false; }
  S.lesson = L; S.teams = HW || Turns.pref.mode !== 'off' ? 1 : +pref.teams; S.G = H * SPEED[pref.speed];
  if (HWA) pref.n = String(Math.min(HWA.n || 99, L.items.length));
  S.t0play = 0;
  const n = +pref.n; let items = pickItems(L, n);
  while (items.length < n && !L.gen && L.items.length) items = items.concat(pickItems(L, n - items.length)); // bài ít câu thì lặp lại
  S.items = items.slice(0, n); S.qi = 0; S.log = []; S.bubs = []; S.areas = [];
  document.body.classList.toggle('teams', S.teams === 2);
  layoutAreas();
  $('sc0').querySelector('small').textContent = S.teams === 2 ? TEAM[0].name : 'Điểm';
  $('sc1').querySelector('small').textContent = TEAM[1].name;
  return true;
}
function readyScene() {
  show(null); $('checkBar').classList.add('hide'); S.check = null; S.scene = 'ready'; S.bubs = [];
  $('hud').classList.add('hide');
  const fs = Math.round(MIN * 0.06); cx.font = `800 ${fs}px ${FONT}`;
  const hw = cx.measureText('BẮT ĐẦU').width / 2 + fs * 0.9, hh = fs * 0.95;
  S.starter = { txt: 'BẮT ĐẦU', lines: ['BẮT ĐẦU'], fs, x: W / 2, y: H * 0.58, hw, hh, alive: true, col: ['#ffb02e', '#c27100'], bob: 0, glow: 1 };
  center(S.mode === 'camera' ? `${esc(S.lesson.name)}<small>Vung ngón trỏ thật nhanh qua nút BẮT ĐẦU</small>` : `${esc(S.lesson.name)}<small>Vuốt qua hoặc chạm vào nút BẮT ĐẦU</small>`);
  SFX.play('start', 0.6);
}
function countdown() {
  center(''); S.scene = 'count';
  [3, 2, 1].forEach((n, i) => setTimeoutGame(() => { center(String(n)); SFX.play('click', 0.8, 1 + i * 0.2); }, 0.3 + i * 0.7));
  setTimeoutGame(() => { center(''); startPlay(); }, 2.4);
}
function startPlay() {
  S.scene = 'play'; $('hud').classList.remove('hide'); updateHud(); S.t0play = S.t;
  Turns.begin({ allow: !HW && S.teams === 1 });
  goQuestion();
}
function goQuestion() {
  if (Turns.needPick()) {
    S.scene = 'pick'; $('hud').classList.add('hide');
    Turns.beforeUnit().then(() => { S.scene = 'play'; $('hud').classList.remove('hide'); launchQuestion(); });
  } else launchQuestion();
}
function nextQuestion() {
  S.nextT = null; S.bubs = []; S.qi++;
  if (S.qi >= S.items.length) return finish();
  goQuestion();
}
function finish() {
  S.scene = 'over'; $('hud').classList.add('hide'); center('');
  const N = S.items.length, html = [];
  if (S.teams === 1) {
    const ok = S.log.filter(l => l.ok).length, ratio = ok / N;
    const stars = ratio >= 0.9 ? 3 : ratio >= 0.7 ? 2 : ratio >= 0.4 ? 1 : 0;
    $('overTitle').textContent = ['Cố lên nhé!', 'Khá lắm!', 'Giỏi quá!', 'Xuất sắc!'][stars];
    html.push(`<div><div class="stars">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</div><div class="lab">Đúng ngay lần đầu ${ok}/${N} câu</div></div>`);
    html.push(`<div><div class="big">${S.areas[0].score}</div><div class="lab">điểm</div></div>`);
  } else {
    const [a, b] = S.areas.map(x => x.score);
    $('overTitle').textContent = a === b ? 'Hai đội hoà!' : `${TEAM[a > b ? 0 : 1].name} thắng!`;
    S.areas.forEach((x, i) => html.push(`<div class="t${i}"><div class="big">${x.score}</div><div class="lab">${TEAM[i].name} · đúng ${S.log.filter(l => l.team === i).length} câu</div></div>`));
  }
  $('overScore').innerHTML = html.join('');
  Turns.hideHud();
  const missed = S.teams === 1 ? S.items.filter((it, i) => !S.log.some(l => l.qi === i && l.ok)) : S.items.filter((it, i) => !S.log.some(l => l.qi === i));
  $('review').innerHTML = missed.length
    ? `<h4>Câu cần ôn lại (${missed.length})</h4>` + missed.map(it => `<div>${it.img ? `<img src="${esc(it.img)}" alt="" style="height:40px;vertical-align:middle;border-radius:6px;margin-right:6px">` : ''}${esc(it.q)}${it.say ? ` <i>“${esc(it.say)}”</i>` : ''} → <span class="a">${esc(it.a)}</span></div>`).join('')
    : '<h4>Không sai câu nào. Tuyệt vời!</h4>';
  $('review').insertAdjacentHTML('afterbegin', Turns.summaryHTML());
  if (HW) { submitHomework(missed); $('btnSetup').classList.add('hide'); }
  show('over'); SFX.play('combo', 0.9, 0.9);
}
function updateHud() {
  $('sc0').querySelector('b').textContent = S.areas[0] ? S.areas[0].score : 0;
  if (S.areas[1]) $('sc1').querySelector('b').textContent = S.areas[1].score;
}
async function submitHomework(missed) {
  const ok = S.log.filter(l => l.ok).length, N = S.items.length;
  const box = document.createElement('p'); box.className = 'note'; box.id = 'hwState'; box.textContent = 'Đang nộp bài…';
  $('overScore').after(box);
  try {
    await Cloud.call('POST', `/api/a/${HW}/submit`, { student: localStorage.getItem('gd_student') || 'Học sinh', score: S.areas[0].score, correct: ok, total: N, seconds: Math.round(S.t - S.t0play), wrong: missed.map(it => (it.img || it.say) ? `${it.q} (${it.say || it.img.split('/').pop()}) → ${it.a}` : `${it.q} → ${it.a}`).slice(0, 50) }, { noauth: true });
    box.innerHTML = '<b style="color:#1d9b62">Đã nộp bài cho cô.</b> Em có thể làm lại để được điểm cao hơn, cô xem được mọi lần nộp.';
  } catch (e) { box.innerHTML = `<b style="color:#c0392b">Chưa nộp được:</b> ${esc(e.message)} <button class="btn sm" id="hwRetry">Nộp lại</button>`; $('hwRetry').onclick = () => { box.remove(); submitHomework(missed); }; }
}
function toSetup() { if (HW) { location.reload(); return; } S.scene = 'setup'; S.bubs = []; S.starter = null; S.check = null; timers.length = 0; Turns.active = false; Turns.hideHud(); const tw = $('turnWheel'); if (tw) tw.classList.add('hide'); $('hud').classList.add('hide'); $('checkBar').classList.add('hide'); center(''); buildSetup(); show('setup'); }

$('btnTouch').onclick = () => { SFX.unlock(); SFX.play('click'); if (!prepareRound()) return; S.mode = 'touch'; readyScene(); };
$('btnCam').onclick = () => { SFX.unlock(); SFX.play('click'); if (!prepareRound()) return; startCamera(); };
$('btnSkip').onclick = () => { SFX.play('click'); readyScene(); };
$('btnToTouch').onclick = () => { SFX.play('click'); S.mode = 'touch'; readyScene(); };
$('btnAgain').onclick = () => { SFX.play('click'); if (!prepareRound()) return; readyScene(); };
$('btnSetup').onclick = () => { SFX.play('click'); toSetup(); };
$('btnQuit').onclick = () => { SFX.play('click'); toSetup(); };
window.SFXBeep = ok => SFX.play(ok ? 'gold' : 'click', ok ? 0.9 : 0.35, ok ? 1 : 1.4);
const syncMute = () => { $('btnMute').textContent = SFX.muted ? 'Âm thanh: tắt' : 'Âm thanh: bật'; };
$('btnMute').onclick = () => { SFX.toggleMute(); syncMute(); };
addEventListener('keydown', e => { if (e.key === 'm' || e.key === 'M') { SFX.toggleMute(); syncMute(); } if (e.key === 'Escape' && S.scene !== 'setup') toSetup(); });

// ---------- cập nhật ----------
function step(dt) {
  S.t += dt;
  if (S.scene === 'check') stepCheck(dt);
  for (let i = timers.length - 1; i >= 0; i--) if (S.t >= timers[i].t) { const f = timers[i].fn; timers.splice(i, 1); f(); }
  const g = S.G || H * 0.16;
  for (const b of S.bubs) {
    if (!b.launched) { b.delay -= dt; if (b.delay <= 0) { b.launched = true; SFX.play('swish' + (1 + (Math.random() * 2 | 0)), 0.18, 1.4); } else continue; }
    b.vy += g * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.wob += dt;
    const a = S.areas[b.area]; if (a) b.x = Math.max(a.x0 + b.hw + 16, Math.min(a.x1 - b.hw - 16, b.x));
    if (S.mode === 'camera') { b.hist.push({ t: S.t, x: b.x, y: b.y }); while (b.hist.length && S.t - b.hist[0].t > 0.35) b.hist.shift(); }
    if (b.fade) { b.fade += dt * 3; if (b.fade >= 1) b.alive = false; }
    if (b.alive && b.vy > 0 && b.y > H + b.hh + 4) b.alive = false;
  }
  S.bubs = S.bubs.filter(b => b.alive || !b.launched);
  if (S.scene === 'play' && S.nextT === null) {
    for (const a of S.areas) {
      a.frozen = Math.max(0, a.frozen - dt);
      if (!a.frozen) $('qbar' + a.i).classList.remove('frozen');
      // đáp án đúng đã rơi khỏi màn hình mà chưa ai chém
      if (a.state === 'live' && !S.bubs.some(b => b.area === a.i && b.ok)) {
        a.state = 'missed'; a.streak = 0;
      }
    }
    if (S.areas.length && S.areas.every(a => a.state !== 'live')) {
      const it = S.items[S.qi];
      if (!S.log.some(l => l.q === it.q && l.qi === S.qi)) {
        if (S.teams === 1) { S.log.push({ q: it.q, a: it.a, ok: false, team: -1, qi: S.qi }); unitResult(it, false, 0); }
      }
      for (let i = 0; i < S.teams; i++) { const bar = $('qbar' + i); bar.classList.add('reveal'); bar.querySelector('.qt').textContent = `Đáp án đúng: ${it.a}`; }
      SFX.play('miss', 0.5); S.nextT = S.t + 2.2;
    }
  }
  if (S.nextT !== null && S.t >= S.nextT && S.scene === 'play') nextQuestion();
  if (S.starter) S.starter.bob += dt;
  for (const p of S.pieces) { p.vy += H * 1.4 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt; p.life -= dt; }
  S.pieces = S.pieces.filter(p => p.life > 0 && p.y < H + 200);
  for (const p of S.parts) { p.vy += H * 1.2 * p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; if (p.rot !== undefined) p.rot += dt * 8; }
  S.parts = S.parts.filter(p => p.life > 0);
  for (const t of S.texts) { t.life -= dt; t.y -= dt * 40; }
  S.texts = S.texts.filter(t => t.life > 0);
  const life = S.mode === 'camera' ? 0.4 : 0.16;
  for (const id in S.blades) S.blades[id].pts = S.blades[id].pts.filter(p => S.t - p.t < life);
  S.shake = Math.max(0, S.shake - dt); S.flash = Math.max(0, S.flash - dt * 1.6);
  $('handTip').classList.toggle('hide', !(S.mode === 'camera' && (S.scene === 'play' || S.scene === 'ready') && S.t - S.handSeenT > 1.5));
  if (camOK && tracker && tracker.worker && !tracker.results && !tracker.switching && S.t - (S.camT || 0) > 6) { tracker.switching = true; tracker.fallbackMain().catch(e => console.warn(e)); }
}

// ---------- vẽ ----------
function drawBg() {
  if (camOK && S.mode === 'camera' && video.readyState >= 2 && S.scene !== 'setup' && S.scene !== 'over') {
    const vw = video.videoWidth, vh = video.videoHeight, s = Math.max(W / vw, H / vh);
    cx.save(); cx.translate(W, 0); cx.scale(-1, 1); cx.drawImage(video, (W - vw * s) / 2, (H - vh * s) / 2, vw * s, vh * s); cx.restore();
    cx.fillStyle = 'rgba(25,14,50,.42)'; cx.fillRect(0, 0, W, H);
  } else {
    if (!bgCache) {
      bgCache = document.createElement('canvas'); bgCache.width = W * DPR; bgCache.height = H * DPR;
      const g = bgCache.getContext('2d'); g.scale(DPR, DPR);
      const gr = g.createLinearGradient(0, 0, W, H); gr.addColorStop(0, '#2b1d52'); gr.addColorStop(1, '#14223f'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
      g.globalAlpha = 0.16; g.fillStyle = SUBJ.c2;
      const step = Math.max(48, MIN / 14);
      for (let y = step / 2, r = 0; y < H; y += step, r++) for (let x = (r % 2) * step / 2; x < W; x += step) { g.beginPath(); g.arc(x, y, 2.2, 0, Math.PI * 2); g.fill(); }
      g.globalAlpha = 0.22; const rg = g.createRadialGradient(W * 0.8, H * 0.1, 0, W * 0.8, H * 0.1, W * 0.6); rg.addColorStop(0, SUBJ.c1); rg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = rg; g.fillRect(0, 0, W, H);
    }
    cx.drawImage(bgCache, 0, 0, W, H);
  }
  if (S.teams === 2 && (S.scene === 'play' || S.scene === 'count')) {
    cx.save();
    S.areas.forEach((a, i) => {
      cx.fillStyle = i ? 'rgba(255,90,90,.08)' : 'rgba(61,155,255,.08)'; cx.fillRect(a.x0, 0, a.x1 - a.x0, H);
      if (a.frozen > 0) { cx.fillStyle = `rgba(180,225,255,${0.25 * Math.min(1, a.frozen)})`; cx.fillRect(a.x0, 0, a.x1 - a.x0, H); }
    });
    cx.strokeStyle = 'rgba(255,255,255,.35)'; cx.lineWidth = 4; cx.setLineDash([18, 14]);
    cx.beginPath(); cx.moveTo(W / 2, 0); cx.lineTo(W / 2, H); cx.stroke(); cx.restore();
  }
}
function rr(x, y, w, h, r) { cx.beginPath(); cx.moveTo(x + r, y); cx.arcTo(x + w, y, x + w, y + h, r); cx.arcTo(x + w, y + h, x, y + h, r); cx.arcTo(x, y + h, x, y, r); cx.arcTo(x, y, x + w, y, r); cx.closePath(); }
function drawBubShape(b, gray) {
  const { hw, hh } = b, r = Math.min(hh, hw);
  cx.fillStyle = 'rgba(0,0,0,.25)'; rr(-hw + 4, -hh + 8, hw * 2, hh * 2, r); cx.fill();
  const g = cx.createLinearGradient(0, -hh, 0, hh);
  g.addColorStop(0, gray ? '#999' : b.col[0]); g.addColorStop(1, gray ? '#666' : b.col[1]);
  cx.fillStyle = g; rr(-hw, -hh, hw * 2, hh * 2, r); cx.fill();
  cx.lineWidth = Math.max(3, b.fs * 0.08); cx.strokeStyle = 'rgba(255,255,255,.85)'; cx.stroke();
  cx.fillStyle = 'rgba(255,255,255,.28)'; rr(-hw + r * 0.5, -hh + hh * 0.18, hw * 2 - r, hh * 0.5, hh * 0.25); cx.fill();
  cx.font = `800 ${b.fs}px ${FONT}`; cx.textAlign = 'center'; cx.textBaseline = 'middle';
  cx.lineJoin = 'round'; cx.lineWidth = b.fs * 0.16; cx.strokeStyle = 'rgba(0,0,0,.45)'; cx.fillStyle = '#fff';
  const lh = b.fs * 1.05, y0 = -((b.lines.length - 1) * lh) / 2 + b.fs * 0.06;
  b.lines.forEach((l, i) => { cx.strokeText(l, 0, y0 + i * lh); cx.fillText(l, 0, y0 + i * lh); });
}
function drawBub(b) {
  const a = S.areas[b.area];
  cx.save(); cx.translate(b.x, b.y); cx.rotate(Math.sin(b.wob * 1.6) * 0.04);
  if (b.fade) cx.globalAlpha = Math.max(0, 1 - b.fade);
  else if (a && a.frozen > 0) cx.globalAlpha = 0.5;
  if (b.glow) {
    const k = 0.6 + 0.4 * Math.sin(S.t * 8);
    cx.shadowColor = `rgba(125,255,176,${k})`; cx.shadowBlur = 40;
    cx.strokeStyle = `rgba(125,255,176,${k})`; cx.lineWidth = 8; rr(-b.hw - 8, -b.hh - 8, b.hw * 2 + 16, b.hh * 2 + 16, Math.min(b.hh, b.hw) + 8); cx.stroke();
    cx.shadowBlur = 0;
  }
  drawBubShape(b, false);
  cx.restore();
}
function drawPiece(p) {
  cx.save(); cx.translate(p.x, p.y); cx.rotate(p.rot); cx.globalAlpha = Math.min(1, p.life * 1.5);
  cx.rotate(p.cutAng); cx.beginPath(); cx.rect(-p.b.hw * 3, p.side < 0 ? -p.b.hh * 4 : 0, p.b.hw * 6, p.b.hh * 4); cx.clip(); cx.rotate(-p.cutAng);
  drawBubShape(p.b, p.gray); cx.restore();
}
function drawBlade(b) {
  const pts = b.pts; if (pts.length < 2) return;
  const life = S.mode === 'camera' ? 0.4 : 0.16;
  cx.save(); cx.lineCap = 'round'; cx.lineJoin = 'round';
  for (const pass of [0, 1]) for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], c = pts[i], k = 1 - (S.t - c.t) / life; if (k <= 0) continue;
    cx.strokeStyle = pass ? `rgba(255,255,255,${k})` : `rgba(120,220,255,${k * 0.55})`;
    cx.lineWidth = (pass ? 5 : 16) * (0.3 + k * 0.9) * Math.max(0.7, MIN / 700);
    cx.beginPath(); cx.moveTo(a.x, a.y); cx.lineTo(c.x, c.y); cx.stroke();
  }
  cx.restore();
}
function drawCursor(id) {
  const b = S.blades[id]; if (!b || !b.last) return;
  const r = Math.max(10, MIN * 0.018);
  cx.save(); const g = cx.createRadialGradient(b.last.x, b.last.y, 0, b.last.x, b.last.y, r * 2.4);
  g.addColorStop(0, 'rgba(255,255,255,.95)'); g.addColorStop(0.4, 'rgba(120,220,255,.6)'); g.addColorStop(1, 'rgba(120,220,255,0)');
  cx.fillStyle = g; cx.beginPath(); cx.arc(b.last.x, b.last.y, r * 2.4, 0, Math.PI * 2); cx.fill(); cx.restore();
}
function draw() {
  cx.save();
  if (S.shake > 0) cx.translate((Math.random() - 0.5) * S.shake * 26, (Math.random() - 0.5) * S.shake * 26);
  drawBg();
  if (S.mode === 'camera') drawSkeleton(S.scene === 'check' ? 1 : 0.3);
  if (S.scene === 'check') drawCheck();
  for (const p of S.pieces) drawPiece(p);
  for (const b of S.bubs) if (b.launched && b.alive) drawBub(b);
  if (S.starter) { const st = S.starter, y0 = st.y; st.y = y0 + Math.sin(st.bob * 2.2) * 8; st.wob = 0; drawBub(st); st.y = y0; }
  for (const p of S.parts) {
    cx.globalAlpha = Math.max(0, Math.min(1, p.life / p.max * 1.5)); cx.fillStyle = p.col;
    if (p.sq) { cx.save(); cx.translate(p.x, p.y); cx.rotate(p.rot); cx.fillRect(-p.r, -p.r * 0.5, p.r * 2, p.r); cx.restore(); }
    else { cx.beginPath(); cx.arc(p.x, p.y, p.r, 0, Math.PI * 2); cx.fill(); }
  }
  cx.globalAlpha = 1;
  for (const id in S.blades) drawBlade(S.blades[id]);
  if (S.mode === 'camera') for (const id in smooth) drawCursor(id);
  for (const t of S.texts) {
    const k = t.life / 1.1, sc = t.scale * (1 + (1 - Math.min(1, (1.1 - t.life) * 8)) * 0.6);
    cx.save(); cx.globalAlpha = Math.min(1, k * 2); cx.translate(t.x, t.y); cx.scale(sc, sc);
    cx.font = `800 ${Math.round(Math.max(28, MIN * 0.05))}px ${FONT}`; cx.textAlign = 'center'; cx.textBaseline = 'middle';
    cx.lineWidth = 6; cx.strokeStyle = 'rgba(0,0,0,.75)'; cx.strokeText(t.txt, 0, 0); cx.fillStyle = t.col; cx.fillText(t.txt, 0, 0); cx.restore();
  }
  cx.restore();
  if (S.flash > 0) { cx.globalAlpha = Math.min(0.5, S.flash); cx.fillStyle = S.flashCol; cx.fillRect(0, 0, W, H); cx.globalAlpha = 1; }
}

// ---------- vòng lặp ----------
let last = 0;
function frame(ms) {
  const dt = Math.min(0.05, (ms - last) / 1000 || 0); last = ms;
  trackHands(ms); step(dt); draw();
  requestAnimationFrame(frame);
}
document.addEventListener('visibilitychange', () => { last = performance.now(); });
resize(); syncMute();
async function boot() {
  if (!HW) { buildSetup(); addEventListener('gd-sync', () => { if (S.scene === 'setup') buildSetup(); }); return; }
  // bài về nhà: tải đề, hỏi tên rồi chơi luôn bằng cảm ứng
  $('setup').innerHTML = '<div class="spin"></div><p>Đang tải bài…</p>';
  try { HWA = await Cloud.call('GET', '/api/a/' + encodeURIComponent(HW), undefined, { noauth: true }); }
  catch (e) { $('setup').innerHTML = `<h2>Không mở được bài</h2><p class="sub">${esc(e.message)}</p><a class="btn" href="./">Về trang chủ</a>`; return; }
  MON = HWA.mon; SUBJ = subjectById(MON) || SUBJECTS[0];
  document.documentElement.style.setProperty('--c1', SUBJ.c1); bgCache = null;
  document.title = HWA.title + ' – Bài về nhà';
  const due = HWA.due ? new Date(HWA.due).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : '';
  const closed = HWA.closed || (HWA.due && Date.now() > HWA.due);
  $('setup').innerHTML = `<h1>${esc(HWA.title)}</h1><p class="sub">Bài về nhà · ${esc(SUBJ.name)} · cô ${esc(HWA.teacher || '')}</p>
    <p class="hwmeta">${HWA.payload.items.length} câu · chém đáp án đúng${due ? ' · hạn nộp ' + due : ''}</p>
    ${closed ? '<p class="sub" style="color:#c0392b"><b>Bài đã hết hạn nộp.</b> Em vẫn có thể làm để ôn tập.</p>' : ''}
    <div class="hwbox"><label class="hwmeta" for="stName">Họ và tên của em</label><input id="stName" maxlength="40" autocomplete="name" placeholder="Ví dụ: Nguyễn Minh An" value="${esc(localStorage.getItem('gd_student') || '')}"></div>
    <div class="seg" data-k="speed" style="margin-top:12px"><button data-v="slow">Chậm</button><button data-v="mid">Vừa</button><button data-v="fast">Nhanh</button></div>
    <div class="go"><button id="btnHw" class="btn big">Bắt đầu làm bài ▸</button></div>
    <p class="note">Chạm hoặc vuốt qua đáp án đúng. Làm xong bài sẽ tự nộp cho cô.</p>`;
  const seg = $('setup').querySelector('.seg'); const sync = () => [...seg.children].forEach(b => b.classList.toggle('on', b.dataset.v === pref.speed)); sync();
  seg.onclick = e => { const b = e.target.closest('button'); if (!b) return; pref.speed = b.dataset.v; sync(); };
  $('btnHw').onclick = () => {
    const nm = $('stName').value.trim();
    if (nm.length < 2) { $('stName').focus(); $('stName').style.borderColor = '#e05a4a'; return; }
    localStorage.setItem('gd_student', nm);
    SFX.unlock(); if (!prepareRound()) return; S.mode = 'touch'; readyScene();
  };
}
boot();
document.fonts.load(`800 40px 'Baloo 2'`, 'Đáp án').catch(() => {}).then(() => {
  if (!Q.has('manual')) requestAnimationFrame(frame); else draw();
  Object.assign(window.game, { draw, ready: true, prepareRound, readyScene, startPlay, pref });
});
