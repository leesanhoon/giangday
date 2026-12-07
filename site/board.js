// Game kéo thả: Phân loại (kéo thẻ vào đúng rổ) và Ghép đôi (kéo thẻ trái sang thẻ phải đúng cặp).
// Cảm ứng/chuột: kéo thả hoặc chạm thẻ rồi chạm đích. Camera: ngón trỏ là con trỏ, chụm ngón cái + trỏ để cầm, mở ra để thả.
import * as SFX from './audio.js?v=__V__';
import { HandTracker } from './hand.js?v=__V__';

const $ = id => document.getElementById(id);
const Q = new URLSearchParams(location.search);
const KIND = Q.get('kind') === 'pairs' ? 'pairs' : 'sort';
const HW = Q.get('hw');
let HWA = null;
let MON = Q.get('mon') || 'toan';
let SUBJ = subjectById(MON) || SUBJECTS[0];
const GAME = GAMES.find(g => g.id === KIND);
const video = $('cam');
const S = { set: null, units: [], ui: 0, score: 0, right: 0, wrongs: [], mode: 'touch', tries: {}, page: 0, startT: 0, scene: 'setup' };
let sets = [], setId = null, tracker = null, camOK = false;

function show(id) { ['setup', 'loading', 'over'].forEach(x => $(x).classList.toggle('hide', x !== id)); $('stage').classList.toggle('hide', id !== null); }
const syncMute = () => { $('bMute').textContent = 'Âm thanh: ' + (SFX.muted ? 'tắt' : 'bật'); };
window.SFXBeep = ok => SFX.play(ok ? 'gold' : 'click', ok ? 0.9 : 0.35, ok ? 1 : 1.4);

function buildSetup() {
  $('title').textContent = GAME.name + ' – ' + SUBJ.name; $('subt').textContent = KIND === 'sort' ? 'Kéo từng thẻ vào đúng rổ' : 'Kéo thẻ bên trái tới thẻ bên phải đúng cặp';
  document.title = `${GAME.name} – ${SUBJ.name} lớp 4`;
  document.documentElement.style.setProperty('--c1', SUBJ.c1);
  $('gameTabs').innerHTML = GAMES.map(g => `<a class="${g.id === KIND ? 'on' : ''}" href="${g.url(MON)}">${g.name}</a>`).join('');
  sets = setsOf(KIND, MON);
  const want = Q.get('bai') || localStorage.getItem(`gd_${KIND}_${MON}`);
  setId = (sets.find(s => s.id === want) || sets[0] || {}).id;
  $('lessons').innerHTML = sets.map(s => `<button data-id="${esc(s.id)}" class="${s.id === setId ? 'on' : ''}">${esc(s.name)}${s.custom ? '<span class="co">của cô</span>' : ''}</button>`).join('') || '<p>Môn này chưa có bài. Cô có thể tự soạn ở trang <a href="soan.html">Soạn câu hỏi</a>.</p>';
  $('lessons').onclick = e => { const b = e.target.closest('button'); if (!b) return; setId = b.dataset.id; localStorage.setItem(`gd_${KIND}_${MON}`, setId); [...$('lessons').children].forEach(x => x.classList.toggle('on', x === b)); SFX.play('click'); };
  Turns.setupUI($('turnBox'), { unit: KIND === 'sort' ? 'thẻ' : 'cặp' });
  $('howNote').innerHTML = KIND === 'sort'
    ? 'Cảm ứng: kéo thẻ thả vào rổ, hoặc chạm thẻ rồi chạm rổ. Camera: đưa ngón trỏ tới thẻ, <b>chụm ngón cái với ngón trỏ</b> để cầm, di tới rổ rồi mở tay để thả.'
    : 'Cảm ứng: kéo thẻ bên trái thả lên thẻ đúng bên phải, hoặc chạm lần lượt hai thẻ. Camera: <b>chụm ngón cái với ngón trỏ</b> để cầm thẻ, mở tay để thả.';
}

function prepare() {
  const set = HWA ? HWA.payload : sets.find(s => s.id === setId);
  if (!set) { alert('Chưa có bài để chơi.'); return false; }
  S.set = set; S.score = 0; S.right = 0; S.wrongs = []; S.tries = {}; S.ui = 0; S.page = 0;
  S.units = KIND === 'sort' ? shuffle(set.cards).map(([t, b]) => ({ t, b })) : shuffle(set.pairs).map(([l, r]) => ({ l, r }));
  return true;
}

// ---------- vẽ màn chơi ----------
function renderStage() {
  $('bTitle').textContent = S.set.name || HWA?.title || '';
  $('bins').style.display = KIND === 'sort' ? '' : 'none';
  $('pairs').style.display = KIND === 'pairs' ? '' : 'none';
  $('tray').style.display = KIND === 'sort' ? '' : 'none';
  if (KIND === 'sort') {
    const cols = S.set.bins.length;
    $('bins').style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
    $('bins').innerHTML = S.set.bins.map((b, i) => `<div class="bin drop" data-bin="${esc(b)}" style="--bc:${TO_COLORS[(i + 1) % TO_COLORS.length]}"><h3>${esc(b)}</h3><div class="got"></div></div>`).join('');
  }
  updateHud();
}
function updateHud() {
  $('bScore').querySelector('b').textContent = S.score;
  const total = S.units.length;
  $('bProg').textContent = KIND === 'sort' ? `Thẻ ${Math.min(S.ui + 1, total)}/${total}` : `Đã ghép ${S.right + S.wrongs.filter(w => w.gave).length}/${total}`;
  $('bSub').textContent = Turns.active && Turns.cur ? `Lượt của ${Turns.cur.name}` : '';
}
// Phân loại: hiện từng thẻ một
function showCard() {
  const u = S.units[S.ui];
  $('tray').innerHTML = `<div class="card drag pop" data-k="${S.ui}">${esc(u.t)}</div>`;
  updateHud();
}
// Ghép đôi: mỗi trang tối đa 6 cặp
const PER_PAGE = 6;
function showPage() {
  const from = S.page * PER_PAGE, list = S.units.slice(from, from + PER_PAGE);
  S.pageLeft = list.length;
  $('colL').innerHTML = list.map((u, i) => `<div class="card drag" data-k="${from + i}">${esc(u.l)}</div>`).join('');
  $('colR').innerHTML = shuffle(list.map((u, i) => ({ u, i: from + i }))).map(x => `<div class="card drop tgt" data-k="${x.i}">${esc(x.u.r)}</div>`).join('');
  updateHud();
}

// ---------- kéo thả (dùng chung cảm ứng, chuột, camera) ----------
const drag = { el: null, k: -1, ox: 0, oy: 0, by: '', sel: null };
function pick(el, x, y, by) {
  if (!el || el.classList.contains('done')) return;
  const r = el.getBoundingClientRect();
  drag.el = el; drag.k = +el.dataset.k; drag.by = by; drag.ox = x - r.left; drag.oy = y - r.top; drag.moved = false; drag.x0 = x; drag.y0 = y;
  const g = $('ghost'); g.textContent = el.textContent; g.className = 'card'; g.style.minWidth = r.width + 'px'; g.style.minHeight = r.height + 'px';
  g.style.transform = `translate(${r.left}px,${r.top}px) scale(1.06)`; g.classList.remove('hide');
  el.classList.add('lift'); SFX.play('click', 0.4, 1.2);
}
function moveTo(x, y) {
  if (!drag.el) return;
  if (Math.hypot(x - drag.x0, y - drag.y0) > 12) drag.moved = true;
  $('ghost').style.transform = `translate(${x - drag.ox}px,${y - drag.oy}px) scale(1.06)`;
  const t = dropAt(x, y); document.querySelectorAll('.drop.hover').forEach(e => e !== t && e.classList.remove('hover')); if (t) t.classList.add('hover');
}
function dropAt(x, y) {
  const g = $('ghost'); g.style.visibility = 'hidden';
  const el = document.elementFromPoint(x, y); g.style.visibility = '';
  const t = el && el.closest('.drop');
  return t && !t.classList.contains('done') ? t : null;
}
function release(x, y) {
  if (!drag.el) return;
  const el = drag.el, t = dropAt(x, y);
  document.querySelectorAll('.drop.hover').forEach(e => e.classList.remove('hover'));
  $('ghost').classList.add('hide'); el.classList.remove('lift');
  drag.el = null;
  if (t) { judge(el, t); clearSel(); return; }
  // chạm (không kéo): chọn thẻ, chạm đích sau
  if (!drag.moved && drag.by === 'touch') { clearSel(); drag.sel = el; el.classList.add('sel'); }
}
function clearSel() { if (drag.sel) drag.sel.classList.remove('sel'); drag.sel = null; }

function judge(el, t) {
  const k = +el.dataset.k, u = S.units[k];
  const ok = KIND === 'sort' ? t.dataset.bin === u.b : +t.dataset.k === k;
  const tries = S.tries[k] = (S.tries[k] || 0) + 1;
  if (ok) {
    const pts = tries === 1 ? 10 : 5;
    S.score += pts; if (tries === 1) S.right++;
    SFX.play('gold'); burst(t, '+' + pts);
    Turns.unitDone(pts, tries === 1, { mon: MON, game: KIND });
    if (KIND === 'sort') {
      t.querySelector('.got').insertAdjacentHTML('beforeend', `<span class="${tries === 1 ? '' : 'late'}">${esc(u.t)}</span>`);
      el.remove(); S.ui++;
      setTimeout(nextUnit, 380);
    } else {
      el.classList.add('done'); t.classList.add('done'); el.style.setProperty('--pc', TO_COLORS[k % TO_COLORS.length]); t.style.setProperty('--pc', TO_COLORS[k % TO_COLORS.length]);
      S.pageLeft--; S.ui++;
      setTimeout(nextUnit, 420);
    }
  } else {
    SFX.play('miss', 0.6); t.classList.add('no'); el.classList.add('no'); setTimeout(() => { t.classList.remove('no'); el.classList.remove('no'); }, 500);
    if (tries === 1) S.wrongs.push(KIND === 'sort' ? { q: u.t, a: u.b, got: t.dataset.bin } : { q: u.l, a: u.r, got: t.textContent });
    if (tries >= 3) { // sai 3 lần: tự đưa vào đúng chỗ để chơi tiếp
      const right = KIND === 'sort' ? [...document.querySelectorAll('.bin')].find(b => b.dataset.bin === u.b) : document.querySelector(`#colR .card[data-k="${k}"]`);
      S.tries[k] = 99; const w = S.wrongs.find(w => w.q === (u.t || u.l)); if (w) w.gave = true;
      Turns.unitDone(0, false, { mon: MON, game: KIND });
      setTimeout(() => {
        if (KIND === 'sort') { right.querySelector('.got').insertAdjacentHTML('beforeend', `<span class="late">${esc(u.t)}</span>`); el.remove(); S.ui++; }
        else { el.classList.add('done', 'gave'); right.classList.add('done', 'gave'); S.pageLeft--; S.ui++; }
        nextUnit();
      }, 600);
    }
  }
  updateHud();
}
function burst(t, txt) {
  const r = t.getBoundingClientRect(), b = document.createElement('div');
  b.className = 'burst'; b.textContent = txt; b.style.left = (r.left + r.width / 2) + 'px'; b.style.top = (r.top + 10) + 'px';
  document.body.appendChild(b); setTimeout(() => b.remove(), 900);
}
async function nextUnit() {
  if (S.ui >= S.units.length) return finish();
  if (KIND === 'pairs' && S.pageLeft <= 0) { S.page++; }
  if (Turns.needPick()) { S.scene = 'pick'; await Turns.beforeUnit(); S.scene = 'play'; }
  if (KIND === 'sort') showCard(); else if (S.pageLeft <= 0 || !$('colL').children.length) showPage(); else updateHud();
}
async function start() {
  show(null); S.scene = 'play'; S.startT = performance.now();
  Turns.begin({ allow: !HW });
  renderStage();
  if (Turns.needPick()) { S.scene = 'pick'; await Turns.beforeUnit(); S.scene = 'play'; }
  if (KIND === 'sort') showCard(); else showPage();
}
function finish() {
  S.scene = 'over'; Turns.hideHud();
  const N = S.units.length, stars = S.right >= N * 0.9 ? 3 : S.right >= N * 0.6 ? 2 : S.right >= N * 0.3 ? 1 : 0;
  $('overTitle').textContent = stars === 3 ? 'Xuất sắc!' : stars === 2 ? 'Giỏi lắm!' : stars ? 'Cố lên nhé!' : 'Thử lại nào!';
  $('overScore').innerHTML = `<div class="stars">${'★'.repeat(stars)}<span>${'★'.repeat(3 - stars)}</span></div><p class="big">${S.score} điểm · đúng ngay ${S.right}/${N}</p>`;
  $('review').innerHTML = Turns.summaryHTML() + (S.wrongs.length
    ? `<h4>Cần ôn lại</h4><ul class="miss">${S.wrongs.map(w => `<li>${esc(w.q)} → <b>${esc(w.a)}</b> <small>(lần đầu chọn: ${esc(w.got)})</small></li>`).join('')}</ul>`
    : '<h4>Không sai lần nào. Tuyệt vời!</h4>');
  SFX.play(stars >= 2 ? 'gold' : 'click');
  show('over'); $('stage').classList.remove('hide');
  if (HW) { $('btnSetup').classList.add('hide'); submitHomework(); }
}
async function submitHomework() {
  const box = document.createElement('p'); box.className = 'note'; box.textContent = 'Đang nộp bài…'; $('overScore').after(box);
  try {
    await Cloud.call('POST', `/api/a/${HW}/submit`, { student: localStorage.getItem('gd_student') || 'Học sinh', score: S.score, correct: S.right, total: S.units.length, seconds: Math.round((performance.now() - S.startT) / 1000), wrong: S.wrongs.map(w => `${w.q} → ${w.a}`).slice(0, 50) }, { noauth: true });
    box.innerHTML = '<b style="color:#1d9b62">Đã nộp bài cho cô.</b> Em có thể làm lại, cô xem được mọi lần nộp.';
  } catch (e) { box.innerHTML = `<b style="color:#c0392b">Chưa nộp được:</b> ${esc(e.message)}`; }
}

// ---------- cảm ứng / chuột ----------
const stage = $('stage');
stage.addEventListener('pointerdown', e => {
  if (S.mode !== 'touch' || S.scene !== 'play') return;
  SFX.unlock();
  const c = e.target.closest('.drag'), t = e.target.closest('.drop');
  if (drag.sel && t) { const el = drag.sel; clearSel(); judge(el, t); return; }
  if (c) { e.preventDefault(); stage.setPointerCapture(e.pointerId); pick(c, e.clientX, e.clientY, 'touch'); }
});
stage.addEventListener('pointermove', e => { if (drag.by === 'touch') moveTo(e.clientX, e.clientY); });
stage.addEventListener('pointerup', e => { if (drag.by === 'touch') release(e.clientX, e.clientY); });
stage.addEventListener('pointercancel', () => { if (drag.el) { $('ghost').classList.add('hide'); drag.el.classList.remove('lift'); drag.el = null; } });

// ---------- camera: con trỏ ngón trỏ + chụm để cầm ----------
async function startCamera() {
  show('loading'); $('loadTxt').textContent = 'Đang bật camera…';
  try {
    if (!camOK) {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } } });
      video.srcObject = stream; await video.play();
      $('loadTxt').textContent = 'Đang tải bộ nhận dạng bàn tay… (lần đầu hơi lâu)';
      tracker = new HandTracker(video); await tracker.load(m => { $('loadTxt').textContent = m; });
      camOK = true; window.bgame && (window.bgame.tracker = tracker);
    }
    S.mode = 'camera'; document.body.classList.add('camon'); start();
  } catch (e) {
    console.warn(e); show('setup');
    alert(e && e.name === 'NotAllowedError' ? 'Chưa cho phép dùng camera. Bấm biểu tượng ổ khoá trên thanh địa chỉ → cho phép Camera, rồi thử lại.' : 'Không bật được camera trên máy này. Hãy chơi bằng cảm ứng / chuột.');
  }
}
const hand = { x: 0, y: 0, pinch: false, seen: 0, has: false };
function camToScreen(nx, ny) {
  const W = innerWidth, H = innerHeight, vw = video.videoWidth || 640, vh = video.videoHeight || 480;
  const s = Math.max(W / vw, H / vh), dw = vw * s, dh = vh * s;
  return { x: (W - dw) / 2 + (1 - nx) * dw, y: (H - dh) / 2 + ny * dh };
}
function trackHand(ms) {
  if (!camOK || S.mode !== 'camera') return;
  const hands = tracker.detect(ms); if (!hands) return;
  const h = hands.find(h => h.pts) ;
  const cur = $('cursor');
  if (!h) { if (ms - hand.seen > 700) { cur.classList.add('hide'); $('camTip').classList.toggle('hide', S.scene !== 'play'); if (drag.el && drag.by === 'cam') release(-1, -1); } return; }
  hand.seen = ms; $('camTip').classList.add('hide');
  const P = h.pts, d = (a, b) => Math.hypot(P[a][0] - P[b][0], P[a][1] - P[b][1]);
  const size = d(0, 9) || 0.1, gap = d(4, 8) / size;
  // con trỏ: điểm giữa ngón cái và ngón trỏ (ổn định khi chụm)
  const p = camToScreen((P[4][0] + P[8][0]) / 2, (P[4][1] + P[8][1]) / 2);
  const k = hand.has ? 0.55 : 1; hand.x += (p.x - hand.x) * k; hand.y += (p.y - hand.y) * k; hand.has = true;
  const was = hand.pinch; hand.pinch = was ? gap < 0.5 : gap < 0.3;
  cur.classList.remove('hide'); cur.classList.toggle('pinch', hand.pinch);
  cur.style.transform = `translate(${hand.x}px,${hand.y}px)`;
  if (S.scene !== 'play') { if (hand.pinch && !was) camClick(); return; }
  if (hand.pinch && !was) {
    cur.style.visibility = 'hidden'; const el = document.elementFromPoint(hand.x, hand.y); cur.style.visibility = '';
    const c = el && el.closest('.drag');
    if (c) pick(c, hand.x, hand.y, 'cam'); else { const b = el && el.closest('button,a'); if (b) b.click(); }
  } else if (hand.pinch && drag.el) moveTo(hand.x, hand.y);
  else if (!hand.pinch && was && drag.el) release(hand.x, hand.y);
  // rê qua thẻ thì sáng lên cho dễ nhắm
  document.querySelectorAll('.drag.aim').forEach(e => e.classList.remove('aim'));
  if (!drag.el) { cur.style.visibility = 'hidden'; const el = document.elementFromPoint(hand.x, hand.y); cur.style.visibility = ''; const c = el && el.closest('.drag'); if (c) c.classList.add('aim'); }
}
// ở màn kết thúc / chọn tên: chụm = bấm nút dưới con trỏ
function camClick() {
  const cur = $('cursor'); cur.style.visibility = 'hidden'; const el = document.elementFromPoint(hand.x, hand.y); cur.style.visibility = '';
  const b = el && el.closest('button,a'); if (b) b.click();
}
function loop(ms) { trackHand(ms); requestAnimationFrame(loop); }
requestAnimationFrame(loop);

// ---------- nút ----------
$('btnTouch').onclick = () => { SFX.unlock(); SFX.play('click'); if (!prepare()) return; S.mode = 'touch'; document.body.classList.remove('camon'); start(); };
$('btnCam').onclick = () => { SFX.unlock(); SFX.play('click'); if (!prepare()) return; startCamera(); };
$('btnAgain').onclick = () => { SFX.play('click'); if (!prepare()) return; start(); };
$('btnSetup').onclick = () => { SFX.play('click'); toSetup(); };
$('bQuit').onclick = () => toSetup();
$('bMute').onclick = () => { SFX.toggleMute(); syncMute(); };
function toSetup() { if (HW) { location.reload(); return; } S.scene = 'setup'; Turns.active = false; Turns.hideHud(); const tw = $('turnWheel'); if (tw) tw.classList.add('hide'); clearSel(); buildSetup(); show('setup'); $('stage').classList.add('hide'); }
addEventListener('keydown', e => { if (e.key === 'Escape' && S.scene !== 'setup') toSetup(); });
syncMute();

async function boot() {
  if (!HW) { buildSetup(); addEventListener('gd-sync', () => { if (S.scene === 'setup') buildSetup(); }); return; }
  $('setup').innerHTML = '<div class="spin"></div><p>Đang tải bài…</p>';
  try { HWA = await Cloud.call('GET', '/api/a/' + encodeURIComponent(HW), undefined, { noauth: true }); }
  catch (e) { $('setup').innerHTML = `<h2>Không mở được bài</h2><p class="sub">${esc(e.message)}</p><a class="btn" href="./">Về trang chủ</a>`; return; }
  MON = HWA.mon; SUBJ = subjectById(MON) || SUBJECTS[0];
  document.documentElement.style.setProperty('--c1', SUBJ.c1); document.title = HWA.title + ' – Bài về nhà';
  const due = HWA.due ? new Date(HWA.due).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : '';
  const closed = HWA.closed || (HWA.due && Date.now() > HWA.due);
  $('setup').innerHTML = `<h1>${esc(HWA.title)}</h1><p class="sub">Bài về nhà · ${esc(SUBJ.name)} · cô ${esc(HWA.teacher || '')}</p>
    <p class="hwmeta">${GAME.name}${due ? ' · hạn nộp ' + due : ''}</p>
    ${closed ? '<p class="sub" style="color:#c0392b"><b>Bài đã hết hạn nộp.</b> Em vẫn có thể làm để ôn tập.</p>' : ''}
    <div class="hwbox"><label class="hwmeta" for="stName">Họ và tên của em</label><input id="stName" maxlength="40" placeholder="Ví dụ: Nguyễn Minh An" value="${esc(localStorage.getItem('gd_student') || '')}"></div>
    <div class="go"><button id="btnHw" class="btn big">Bắt đầu làm bài ▸</button></div>
    <p class="note">${KIND === 'sort' ? 'Kéo từng thẻ vào đúng rổ.' : 'Kéo thẻ bên trái thả lên thẻ đúng cặp bên phải.'} Làm xong bài sẽ tự nộp cho cô.</p>`;
  $('btnHw').onclick = () => {
    const nm = $('stName').value.trim();
    if (nm.length < 2) { $('stName').focus(); $('stName').style.borderColor = '#e05a4a'; return; }
    localStorage.setItem('gd_student', nm); SFX.unlock(); if (!prepare()) return; S.mode = 'touch'; start();
  };
}
boot();
window.bgame = Object.assign(window.bgame || {}, { S, judge, prepare, start, ready: true });
