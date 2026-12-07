// Dữ liệu chung: môn học, kho câu hỏi, bộ đề của cô, lớp học, thống kê câu sai, đồng bộ tài khoản.
window.SUBJECTS = [
  { id: 'toan', name: 'Toán', game: 'Chém Số', desc: 'Nhân chia nhẩm, phân số, đổi đơn vị, trung bình cộng', c1: '#ff7a45', c2: '#ffc04d' },
  { id: 'tieng-viet', name: 'Tiếng Việt', game: 'Chém Chữ', desc: 'Danh từ, động từ, tính từ, câu, chính tả', c1: '#e94f8a', c2: '#ff9ec4' },
  { id: 'tieng-anh', name: 'Tiếng Anh', game: 'Chém Từ Vựng', desc: 'Từ vựng, mẫu câu, nhìn hình và nghe', c1: '#4a7dff', c2: '#8fd0ff' },
  { id: 'khoa-hoc', name: 'Khoa học', game: 'Nhà Khoa Học Nhí', desc: 'Nước, không khí, ánh sáng, âm thanh, sinh vật', c1: '#1fb57a', c2: '#8ee6b8' },
  { id: 'lich-su-dia-ly', name: 'Lịch sử và Địa lý', game: 'Du Hành Đất Việt', desc: 'Các vùng miền, di tích và lễ hội', c1: '#c9871c', c2: '#ffd27a' },
  { id: 'dao-duc', name: 'Đạo đức', game: 'Chọn Việc Tốt', desc: 'Ứng xử đúng trong các tình huống', c1: '#8a5cf0', c2: '#c8b0ff' },
];
window.GAMES = [
  { id: 'quiz', name: 'Chém đáp án', url: (mon, q = '') => `play.html?mon=${mon}${q}` },
  { id: 'sort', name: 'Phân loại', url: (mon, q = '') => `board.html?kind=sort&mon=${mon}${q}` },
  { id: 'pairs', name: 'Ghép đôi', url: (mon, q = '') => `board.html?kind=pairs&mon=${mon}${q}` },
];
window.BANKS = {}; window.SORTS = {}; window.PAIRSETS = {};
window.BANK = function (id, lessons) { window.BANKS[id] = (window.BANKS[id] || []).concat(lessons); };
window.BANK_ADD = function (id, lesson) { (window.BANKS[id] = window.BANKS[id] || []).push(lesson); };
window.SORT = function (id, sets) { window.SORTS[id] = (window.SORTS[id] || []).concat(sets); };
window.PAIRS = function (id, sets) { window.PAIRSETS[id] = (window.PAIRSETS[id] || []).concat(sets); };

window.esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
window.uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
window.shuffle = function (a, rnd = Math.random) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
window.subjectById = id => SUBJECTS.find(s => s.id === id);

// ---------- lưu trữ trong máy + tự đồng bộ lên tài khoản ----------
const KV = { sets: 'gd_custom_v1', classes: 'gd_classes_v1', stats: 'gd_stats_v1' };
window.Store = {
  get(k, def) { try { const v = localStorage.getItem(KV[k]); return v ? JSON.parse(v) : def; } catch (e) { return def; } },
  set(k, v, { silent } = {}) {
    localStorage.setItem(KV[k], JSON.stringify(v));
    localStorage.setItem('gd_ts_' + k, String(Date.now()));
    if (!silent) Cloud.queue(k);
  },
};

// Bộ đề của cô: {id, name, mon, kind:'quiz'|'sort'|'pairs', items | bins+cards | pairs, at}
window.Custom = {
  all(kind) { const l = Store.get('sets', []).filter(s => !s.deleted); l.forEach(s => { s.kind = s.kind || 'quiz'; }); return kind ? l.filter(s => s.kind === kind) : l; },
  raw() { return Store.get('sets', []); },
  get(id) { return this.all().find(s => s.id === id); },
  put(set) { set.at = Date.now(); set.kind = set.kind || 'quiz'; const l = this.raw(); const i = l.findIndex(s => s.id === set.id); if (i >= 0) l[i] = set; else l.unshift(set); Store.set('sets', l); },
  // xoá mềm để máy khác khi đồng bộ cũng xoá theo
  del(id) { const l = this.raw(); const s = l.find(x => x.id === id); if (s) { for (const k of Object.keys(s)) if (!['id'].includes(k)) delete s[k]; s.deleted = true; s.at = Date.now(); } Store.set('sets', l); },
  // Mỗi dòng: Câu hỏi | đáp án đúng | sai 1 | sai 2 | sai 3
  parse(text) {
    const items = [], errors = [];
    text.split(/\r?\n/).forEach((line, i) => {
      if (!line.trim()) return;
      const p = line.split('|').map(s => s.trim()).filter(s => s !== '');
      if (p.length < 3) { errors.push({ line: i + 1, msg: 'Cần ít nhất: câu hỏi | đáp án đúng | 1 đáp án sai' }); return; }
      const [q, a, ...w] = p;
      if (w.length > 3) { errors.push({ line: i + 1, msg: 'Tối đa 3 đáp án sai' }); return; }
      if (w.some(x => x.toLowerCase() === a.toLowerCase())) { errors.push({ line: i + 1, msg: 'Đáp án sai trùng với đáp án đúng' }); return; }
      const long = [a, ...w].find(x => x.length > 22);
      if (long) { errors.push({ line: i + 1, msg: `Đáp án "${long}" dài quá (tối đa 22 ký tự)` }); return; }
      items.push({ q, a, w });
    });
    return { items, errors };
  },
  toText(items) { return items.map(it => [it.q, it.a, ...it.w].join(' | ')).join('\n'); },
  // Phân loại: dòng đầu "Rổ: A | B | C", sau đó mỗi dòng "thẻ | tên rổ"
  parseSort(text) {
    const errors = [], cards = []; let bins = [];
    text.split(/\r?\n/).forEach((line, i) => {
      const t = line.trim(); if (!t) return;
      const m = t.match(/^rổ\s*:\s*(.*)$/i);
      if (m) { bins = m[1].split('|').map(s => s.trim()).filter(Boolean); if (bins.length < 2 || bins.length > 3) errors.push({ line: i + 1, msg: 'Cần 2 hoặc 3 rổ' }); return; }
      const p = t.split('|').map(s => s.trim());
      if (p.length !== 2 || !p[0] || !p[1]) { errors.push({ line: i + 1, msg: 'Viết: thẻ | tên rổ' }); return; }
      if (bins.length && !bins.includes(p[1])) { errors.push({ line: i + 1, msg: `Không có rổ "${p[1]}"` }); return; }
      if (p[0].length > 22) { errors.push({ line: i + 1, msg: 'Thẻ dài quá (tối đa 22 ký tự)' }); return; }
      if (cards.some(c => c[0] === p[0])) { errors.push({ line: i + 1, msg: 'Thẻ bị trùng' }); return; }
      cards.push([p[0], p[1]]);
    });
    if (!bins.length && cards.length) errors.push({ line: 1, msg: 'Thiếu dòng đầu "Rổ: tên rổ 1 | tên rổ 2"' });
    return { bins, cards: bins.length ? cards : [], errors };
  },
  toSortText(s) { return ['Rổ: ' + s.bins.join(' | '), ...s.cards.map(c => c.join(' | '))].join('\n'); },
  parsePairs(text) {
    const errors = [], pairs = [];
    text.split(/\r?\n/).forEach((line, i) => {
      const t = line.trim(); if (!t) return;
      const p = t.split('|').map(s => s.trim());
      if (p.length !== 2 || !p[0] || !p[1]) { errors.push({ line: i + 1, msg: 'Viết: vế trái | vế phải' }); return; }
      if (p.some(x => x.length > 26)) { errors.push({ line: i + 1, msg: 'Dài quá (tối đa 26 ký tự mỗi vế)' }); return; }
      if (pairs.some(x => x[0] === p[0] || x[1] === p[1])) { errors.push({ line: i + 1, msg: 'Trùng với một dòng khác' }); return; }
      pairs.push([p[0], p[1]]);
    });
    return { pairs, errors };
  },
  toPairsText(s) { return s.pairs.map(p => p.join(' | ')).join('\n'); },
};

// ---------- thống kê câu sai ----------
window.Stats = {
  key: (mon, it) => mon + '|' + it.q + (it.img ? '|' + it.img : '') + (it.say ? '|' + it.say : ''),
  all() { return Store.get('stats', {}); },
  record(mon, it, ok) {
    if (!it || !it.q) return;
    const s = this.all(), k = this.key(mon, it);
    const r = s[k] || { mon, q: it.q, a: it.a, w: it.w, img: it.img, say: it.say, wrong: 0, right: 0 };
    if (ok) r.right++; else r.wrong++;
    r.last = Date.now(); s[k] = r;
    const keys = Object.keys(s); if (keys.length > 1500) keys.sort((a, b) => s[a].last - s[b].last).slice(0, keys.length - 1500).forEach(x => delete s[x]);
    Store.set('stats', s);
  },
  weak(mon) { return Object.values(this.all()).filter(r => (!mon || r.mon === mon) && r.wrong > 0 && r.wrong >= r.right).sort((a, b) => (b.wrong - b.right) - (a.wrong - a.right) || b.wrong - a.wrong); },
  score(mon, it) { const r = this.all()[this.key(mon, it)]; return r ? r.wrong - r.right : 0; },
  clear(mon) { const s = this.all(); for (const k of Object.keys(s)) if (s[k].mon === mon) delete s[k]; Store.set('stats', s); },
};

// Các bài chém đáp án của một môn (kho + "ôn câu hay sai" + bộ đề của cô)
window.lessonsOf = function (mon) {
  const base = (BANKS[mon] || []).map(l => { l.mon = mon; return l; });
  const extra = [];
  const weak = Stats.weak(mon);
  if (weak.length >= 3) extra.push({ id: 'on-sai', name: `Ôn câu hay sai (${weak.length})`, items: weak.map(r => ({ q: r.q, a: r.a, w: r.w, img: r.img, say: r.say })), mon, review: true });
  const mine = Custom.all('quiz').filter(s => s.mon === mon).map(s => ({ id: 'co:' + s.id, name: s.name, items: s.items, mon: s.mon, custom: true }));
  return base.concat(extra, mine);
};
window.setsOf = function (kind, mon) {
  const src = kind === 'sort' ? SORTS : PAIRSETS;
  return (src[mon] || []).map(s => ({ ...s, mon })).concat(Custom.all(kind).filter(s => s.mon === mon).map(s => ({ ...s, id: 'co:' + s.id, custom: true })));
};
// Lấy n câu: ưu tiên câu lớp hay sai (tối đa 1/3), còn lại ngẫu nhiên
window.pickItems = function (lesson, n) {
  if (lesson.gen) {
    const out = [], seen = new Set();
    for (let k = 0; out.length < n && k < n * 30; k++) { const it = lesson.gen(); if (!seen.has(it.q)) { seen.add(it.q); out.push(it); } }
    return out;
  }
  const all = shuffle(lesson.items || []);
  if (lesson.review) return all.slice(0, n);
  const weak = all.filter(it => Stats.score(lesson.mon, it) > 0).sort((a, b) => Stats.score(lesson.mon, b) - Stats.score(lesson.mon, a)).slice(0, Math.ceil(n / 3));
  const rest = all.filter(it => !weak.includes(it));
  return shuffle(weak.concat(rest.slice(0, n - weak.length)));
};

// ---------- lớp học: học sinh, tổ, điểm ----------
window.Classes = {
  all() { return Store.get('classes', []).filter(c => !c.deleted); },
  raw() { return Store.get('classes', []); },
  save(l) { Store.set('classes', l); },
  get(id) { return this.all().find(c => c.id === id); },
  current() { const l = this.all(); return l.find(c => c.id === localStorage.getItem('gd_class_cur')) || l[0] || null; },
  setCurrent(id) { localStorage.setItem('gd_class_cur', id); },
  put(c) { c.at = Date.now(); const l = this.raw(); const i = l.findIndex(x => x.id === c.id); if (i >= 0) l[i] = c; else l.push(c); this.save(l); },
  del(id) { this.save(this.raw().map(c => c.id === id ? { id, deleted: true, at: Date.now(), students: [], log: [] } : c)); },
  // Dán danh sách: mỗi dòng "Tên" hoặc "Tên | tổ". Chưa ghi tổ thì chia đều nTo tổ.
  parse(text, old = [], nTo = 4) {
    const out = [];
    text.split(/\r?\n/).forEach(line => {
      const p = line.split(/[|\t]/).map(s => s.trim()); if (!p[0]) return;
      const name = p[0].replace(/^\d+\s*[.)-]\s*/, '');
      if (!name) return;
      const to = Math.max(0, Math.min(6, parseInt(p[1], 10) || 0));
      const prev = old.find(s => s.name === name);
      out.push({ id: prev ? prev.id : uid(), name, to });
    });
    const n = out.length, per = Math.ceil(n / nTo) || 1;
    out.forEach((s, i) => { if (!s.to) s.to = Math.min(nTo, Math.floor(i / per) + 1); });
    return out;
  },
  addPoints(classId, sid, pts, info = {}) {
    const l = this.raw(), c = l.find(x => x.id === classId && !x.deleted); if (!c) return;
    (c.log = c.log || []).push({ at: Date.now(), sid, pts, ...info }); c.at = Date.now();
    if (c.log.length > 5000) c.log = c.log.slice(-5000);
    this.save(l);
  },
  weekStart() { const d = new Date(); const day = (d.getDay() + 6) % 7; d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - day); return d.getTime(); },
  board(c, since = 0) {
    const m = {}; for (const s of c.students) m[s.id] = { ...s, pts: 0, turns: 0, right: 0 };
    for (const e of c.log || []) if (e.at >= since && m[e.sid]) { m[e.sid].pts += e.pts; m[e.sid].turns++; if (e.ok) m[e.sid].right++; }
    return Object.values(m).sort((a, b) => b.pts - a.pts || a.name.localeCompare(b.name, 'vi'));
  },
  toBoard(c, since = 0) {
    const t = {}; for (const s of c.students) { t[s.to] = t[s.to] || { to: s.to, pts: 0, n: 0 }; t[s.to].n++; }
    const by = Object.fromEntries(c.students.map(s => [s.id, s.to]));
    for (const e of c.log || []) if (e.at >= since && by[e.sid] && t[by[e.sid]]) t[by[e.sid]].pts += e.pts;
    return Object.values(t).sort((a, b) => a.to - b.to);
  },
};
window.TO_COLORS = ['#3d9bff', '#ff5a5a', '#2fbf71', '#ffb02e', '#a06bff', '#ff7ac6'];

// ---------- tài khoản + đồng bộ ----------
window.Cloud = {
  API: localStorage.getItem('gd_api') || (/^(127\.0\.0\.1|localhost)$/.test(location.hostname) ? 'http://127.0.0.1:8098' : 'https://giangday-api.tanninh.id.vn'),
  get token() { return localStorage.getItem('gd_token') || ''; },
  get user() { try { return JSON.parse(localStorage.getItem('gd_user') || 'null'); } catch (e) { return null; } },
  async call(method, path, body, opt = {}) {
    const h = {};
    if (this.token && !opt.noauth) h.Authorization = 'Bearer ' + this.token;
    let data;
    if (body instanceof Blob) { h['Content-Type'] = body.type; data = body; }
    else if (body !== undefined) { h['Content-Type'] = 'application/json'; data = JSON.stringify(body); }
    let r;
    try { r = await fetch(this.API + path, { method, headers: h, body: data }); }
    catch (e) { throw new Error('Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.'); }
    let j = {}; try { j = await r.json(); } catch (e) {}
    if (r.status === 401 && this.token && !opt.noauth) this.logout();
    if (!r.ok) throw new Error(j.error || ('Lỗi ' + r.status));
    return j;
  },
  async login(username, password) { const j = await this.call('POST', '/api/login', { username, password }, { noauth: true }); this._set(j); await this.sync(true); return j; },
  async register(username, password, name) { const j = await this.call('POST', '/api/register', { username, password, name }, { noauth: true }); this._set(j); await this.sync(true); return j; },
  _set(j) { localStorage.setItem('gd_token', j.token); localStorage.setItem('gd_user', JSON.stringify(j.user)); },
  logout() { localStorage.removeItem('gd_token'); localStorage.removeItem('gd_user'); },
  // Bộ đề: gộp theo id, bản sửa sau cùng thắng. Lớp học + thống kê: bản lưu sau cùng thắng.
  async sync(firstLogin = false) {
    if (!this.token) return { skipped: true };
    const j = await this.call('GET', '/api/kv'), remote = j.items || {};
    const changed = [];
    for (const k of Object.keys(KV)) {
      const r = remote[k], lts = +localStorage.getItem('gd_ts_' + k) || 0, hasLocal = !!localStorage.getItem(KV[k]);
      if (k === 'sets') {
        const loc = Store.get('sets', []), rem = (r && r.value) || [];
        const m = new Map(); for (const s of rem.concat(loc)) { const o = m.get(s.id); if (!o || (s.at || 0) > (o.at || 0)) m.set(s.id, s); }
        const merged = [...m.values()].sort((a, b) => (b.at || 0) - (a.at || 0));
        if (JSON.stringify(merged) !== JSON.stringify(loc)) { Store.set('sets', merged, { silent: true }); changed.push(k); }
        if (merged.length && (!r || JSON.stringify(merged) !== JSON.stringify(rem))) await this.push(k);
      } else if (k !== 'sets' && r && hasLocal && JSON.stringify(r.value) !== localStorage.getItem(KV[k])) {
        // máy này có dữ liệu riêng + tài khoản cũng có: gộp, không ghi đè
        const merged = k === 'classes' ? mergeClasses(r.value || [], Store.get(k, [])) : mergeStats(r.value || {}, Store.get(k, {}));
        Store.set(k, merged, { silent: true }); changed.push(k); await this.push(k);
      } else if (r && (r.updated_at > lts || (firstLogin && !hasLocal))) {
        localStorage.setItem(KV[k], JSON.stringify(r.value)); localStorage.setItem('gd_ts_' + k, String(r.updated_at)); changed.push(k);
      } else if (hasLocal && (!r || lts > r.updated_at)) await this.push(k);
    }
    localStorage.setItem('gd_last_sync', String(Date.now()));
    return { changed };
  },
  async push(k) {
    const v = Store.get(k, null); if (v == null) return;
    const j = await this.call('PUT', '/api/kv/' + k, { value: v });
    localStorage.setItem('gd_ts_' + k, String(j.updated_at));
  },
  _q: new Set(), _t: null,
  queue(k) {
    if (!this.token) return;
    this._q.add(k); clearTimeout(this._t);
    this._t = setTimeout(() => this.flush(), 1200);
  },
  async flush() { const ks = [...this._q]; this._q.clear(); for (const x of ks) { try { await this.push(x); } catch (e) { console.warn('sync', e); } } },
  async upload(blob) { return (await this.call('POST', '/api/upload', blob)).url; },
};
// Gộp lớp: theo id lớp; học sinh gộp theo id; nhật ký điểm gộp không trùng (thời điểm + học sinh)
function mergeClasses(a, b) {
  const m = new Map();
  for (const c of a.concat(b)) {
    const o = m.get(c.id);
    if (!o) { m.set(c.id, JSON.parse(JSON.stringify(c))); continue; }
    const newer = (c.at || 0) >= (o.at || 0) ? c : o;
    const st = new Map(); for (const s of o.students.concat(c.students)) st.set(s.id, s);
    for (const s of newer.students) st.set(s.id, s);
    const lg = new Map(); for (const e of (o.log || []).concat(c.log || [])) lg.set(e.at + '|' + e.sid, e);
    const resetAt = Math.max(c.resetAt || 0, o.resetAt || 0);
    if (newer.deleted) { m.set(c.id, newer); continue; }
    m.set(c.id, { ...newer, resetAt, students: newer.students.length ? [...newer.students] : [...st.values()], log: [...lg.values()].filter(e => e.at >= resetAt).sort((x, y) => x.at - y.at).slice(-5000), at: Math.max(c.at || 0, o.at || 0) });
  }
  return [...m.values()];
}
function mergeStats(a, b) { const out = { ...a }; for (const [k, v] of Object.entries(b)) if (!out[k] || (v.last || 0) > (out[k].last || 0)) out[k] = v; return out; }
window.addEventListener('DOMContentLoaded', () => {
  if (!Cloud.token) return;
  Cloud.sync().then(r => { if (r.changed && r.changed.length) dispatchEvent(new CustomEvent('gd-sync', { detail: r.changed })); }).catch(e => console.warn('sync', e));
  addEventListener('pagehide', () => {
    if (!Cloud._q.size) return; clearTimeout(Cloud._t);
    for (const k of Cloud._q) { try { fetch(Cloud.API + '/api/kv/' + k, { method: 'PUT', keepalive: true, headers: { Authorization: 'Bearer ' + Cloud.token, 'Content-Type': 'application/json' }, body: JSON.stringify({ value: Store.get(k, null) }) }); } catch (e) {} }
    Cloud._q.clear();
  });
});

// Thu nhỏ ảnh trong trình duyệt -> Blob JPEG
window.shrinkImage = function (file, max = 900, q = 0.82) {
  return new Promise((res, rej) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      c.toBlob(b => b ? res(b) : rej(new Error('Không đọc được ảnh')), 'image/jpeg', q);
    };
    img.onerror = () => rej(new Error('Không đọc được ảnh')); img.src = url;
  });
};
window.blobToDataURL = b => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); });

// Thanh trên cùng dùng chung cho các trang quản lý
window.topNav = function (active) {
  const u = Cloud.user;
  const L = [['./', 'Các môn', 'home'], ['lop.html', 'Lớp học', 'lop'], ['soan.html', 'Soạn câu hỏi', 'soan'], ['giao-bai.html', 'Giao bài về nhà', 'giao'], ['tai-khoan.html', u ? (u.name || u.username) : 'Đăng nhập', 'tk']];
  return `<header class="top"><a class="brand" href="./"><img class="mark" src="img/icon.svg" alt=""><div><h1>Giảng Dạy</h1><small>Trò chơi học tập · Lớp 4</small></div></a>
  <nav>${L.map(([h, t, k]) => `<a class="nav${k === active ? ' on' : ''}" href="${h}">${k === 'tk' ? '<span class="dot' + (u ? ' in' : '') + '"></span>' : ''}${esc(t)}</a>`).join('')}</nav></header>`;
};
// Script chung cho các trang: nạp toàn bộ kho
window.BANK_FILES = ['toan', 'tieng-viet', 'tieng-anh', 'khoa-hoc', 'lich-su-dia-ly', 'dao-duc', 'hinh-tieng-anh', 'hinh-khoa-hoc', 'hinh-lich-su-dia-ly',
  'sort-toan', 'sort-tieng-viet', 'sort-tieng-anh', 'sort-khoa-hoc', 'sort-lich-su-dia-ly', 'sort-dao-duc',
  'pairs-toan', 'pairs-tieng-viet', 'pairs-tieng-anh', 'pairs-khoa-hoc', 'pairs-lich-su-dia-ly', 'pairs-dao-duc'];
