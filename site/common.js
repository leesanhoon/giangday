// Dữ liệu chung: danh sách môn, kho câu hỏi, bộ đề cô tự soạn (lưu trong máy).
window.SUBJECTS = [
  { id: 'toan', name: 'Toán', game: 'Chém Số', desc: 'Nhân chia nhẩm, phân số, đổi đơn vị, trung bình cộng', c1: '#ff7a45', c2: '#ffc04d', bg: 'grid' },
  { id: 'tieng-viet', name: 'Tiếng Việt', game: 'Chém Chữ', desc: 'Danh từ, động từ, tính từ, câu, chính tả', c1: '#e94f8a', c2: '#ff9ec4', bg: 'lines' },
  { id: 'tieng-anh', name: 'Tiếng Anh', game: 'Chém Từ Vựng', desc: 'Từ vựng và mẫu câu Tiếng Anh 4', c1: '#4a7dff', c2: '#8fd0ff', bg: 'dots' },
  { id: 'khoa-hoc', name: 'Khoa học', game: 'Nhà Khoa Học Nhí', desc: 'Nước, không khí, ánh sáng, âm thanh, sinh vật', c1: '#1fb57a', c2: '#8ee6b8', bg: 'dots' },
  { id: 'lich-su-dia-ly', name: 'Lịch sử và Địa lý', game: 'Du Hành Đất Việt', desc: 'Các vùng miền, di tích và lễ hội', c1: '#c9871c', c2: '#ffd27a', bg: 'map' },
  { id: 'dao-duc', name: 'Đạo đức', game: 'Chọn Việc Tốt', desc: 'Ứng xử đúng trong các tình huống', c1: '#8a5cf0', c2: '#c8b0ff', bg: 'dots' },
];
window.BANKS = {};
window.BANK = function (id, lessons) { window.BANKS[id] = lessons; };

// Bộ đề của cô: [{id, name, mon, items:[{q,a,w:[]}], at}]
window.Custom = {
  KEY: 'gd_custom_v1',
  all() { try { return JSON.parse(localStorage.getItem(this.KEY) || '[]'); } catch (e) { return []; } },
  save(list) { localStorage.setItem(this.KEY, JSON.stringify(list)); },
  get(id) { return this.all().find(s => s.id === id); },
  put(set) { const l = this.all(); const i = l.findIndex(s => s.id === set.id); if (i >= 0) l[i] = set; else l.unshift(set); this.save(l); },
  del(id) { this.save(this.all().filter(s => s.id !== id)); },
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
};

window.subjectById = id => SUBJECTS.find(s => s.id === id);
// Các bài của một môn (kể cả bộ đề cô gắn vào môn đó)
window.lessonsOf = function (mon) {
  const base = (BANKS[mon] || []).map(l => ({ ...l, mon }));
  const mine = Custom.all().filter(s => s.mon === mon || (mon === 'cua-co')).map(s => ({ id: 'co:' + s.id, name: s.name, items: s.items, mon: s.mon, custom: true }));
  return base.concat(mine);
};
window.shuffle = function (a, rnd = Math.random) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
// Lấy n câu từ một bài (bài sinh tự động thì sinh mới, không trùng câu hỏi)
window.pickItems = function (lesson, n) {
  if (lesson.gen) {
    const out = [], seen = new Set();
    for (let k = 0; out.length < n && k < n * 30; k++) { const it = lesson.gen(); if (!seen.has(it.q)) { seen.add(it.q); out.push(it); } }
    return out;
  }
  return shuffle(lesson.items).slice(0, n);
};
window.esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
