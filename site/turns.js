// Chơi theo lớp: gọi tên ngẫu nhiên từng bạn, hoặc thi đua theo tổ. Dùng chung cho mọi game.
// Mỗi game gọi: Turns.setupUI(el) ở màn cài đặt; Turns.begin(opts) khi bắt đầu;
// await Turns.beforeUnit() trước mỗi câu/thẻ; Turns.unitDone(pts, ok, info) sau mỗi câu/thẻ;
// Turns.summaryHTML() ở màn kết thúc.
(function () {
  const PK = 'gd_turn_pref_v1';
  const pref = Object.assign({ mode: 'off', per: '3', classId: '' }, JSON.parse(localStorage.getItem(PK) || '{}'));
  const savePref = () => localStorage.setItem(PK, JSON.stringify(pref));
  const T = window.Turns = {
    pref, active: false, cls: null, cur: null, left: 0, toIdx: -1, session: {}, toSession: {}, onChange: null,
    get mode() { return this.active ? pref.mode : 'off'; },

    setupUI(el, { unit = 'câu' } = {}) {
      const classes = Classes.all();
      if (!classes.length) {
        el.innerHTML = `<h3>Chơi theo lớp</h3><p class="note" style="margin:2px 0 0">Muốn gọi tên học sinh lên bảng hoặc thi đua tổ: vào <a href="lop.html">Lớp học</a> để nhập danh sách lớp trước.</p>`;
        pref.mode = 'off'; return;
      }
      if (!classes.find(c => c.id === pref.classId)) pref.classId = (Classes.current() || classes[0]).id;
      el.innerHTML = `<h3>Chơi theo lớp</h3>
        <div class="seg" data-tk="mode"><button data-v="off">Không</button><button data-v="goi">Gọi tên từng bạn</button><button data-v="to">Thi đua tổ</button></div>
        <div class="turnopts">
          <label>Lớp <select data-tk="classId">${classes.map(c => `<option value="${c.id}">${esc(c.name)} (${c.students.length} bạn)</option>`).join('')}</select></label>
          <label>Mỗi bạn <select data-tk="per">${[1, 2, 3, 5].map(n => `<option value="${n}">${n} ${unit}</option>`).join('')}</select></label>
        </div>`;
      const sync = () => {
        el.querySelectorAll('[data-tk="mode"] button').forEach(b => b.classList.toggle('on', b.dataset.v === pref.mode));
        el.querySelector('.turnopts').style.display = pref.mode === 'off' ? 'none' : '';
        el.querySelector('[data-tk="classId"]').value = pref.classId; el.querySelector('[data-tk="per"]').value = pref.per;
        T.onChange && T.onChange(pref.mode);
      };
      el.querySelector('[data-tk="mode"]').onclick = e => { const b = e.target.closest('button'); if (!b) return; pref.mode = b.dataset.v; savePref(); sync(); };
      el.querySelectorAll('select').forEach(s => s.onchange = () => { pref[s.dataset.tk] = s.value; savePref(); Classes.setCurrent(pref.classId); });
      sync();
    },

    begin({ allow = true } = {}) {
      this.active = allow && pref.mode !== 'off' && !!Classes.get(pref.classId);
      this.cls = this.active ? Classes.get(pref.classId) : null;
      this.cur = null; this.left = 0; this.toIdx = -1; this.session = {}; this.toSession = {};
      if (this.active && !this.cls.students.length) this.active = false;
      this.hud();
      return this.active;
    },
    tos() { return [...new Set(this.cls.students.map(s => s.to))].sort((a, b) => a - b); },
    // chọn bạn ít lượt nhất trong buổi (và ít lượt tuần này), ngẫu nhiên giữa các bạn ngang nhau
    choose(pool) {
      const week = Classes.weekStart(), wk = {};
      for (const e of this.cls.log || []) if (e.at >= week) wk[e.sid] = (wk[e.sid] || 0) + 1;
      const score = s => (this.session[s.id] ? this.session[s.id].turns : 0) * 1000 + (wk[s.id] || 0);
      const min = Math.min(...pool.map(score));
      const c = pool.filter(s => score(s) === min);
      return c[Math.floor(Math.random() * c.length)];
    },
    needPick() { return this.active && this.left <= 0; },
    async beforeUnit() {
      if (!this.needPick()) return this.cur;
      let pool = this.cls.students, label = '';
      if (pref.mode === 'to') {
        const tos = this.tos(); this.toIdx = (this.toIdx + 1) % tos.length;
        const to = tos[this.toIdx]; pool = pool.filter(s => s.to === to); label = 'Lượt của Tổ ' + to;
      }
      const s = await this.wheel(pool, label);
      this.cur = s; this.left = +pref.per;
      const r = this.session[s.id] = this.session[s.id] || { name: s.name, to: s.to, pts: 0, turns: 0, right: 0, units: 0 };
      r.turns++;
      this.hud();
      return s;
    },
    unitDone(pts, ok, info = {}) {
      if (!this.active || !this.cur) return;
      const r = this.session[this.cur.id]; r.pts += pts; r.units++; if (ok) r.right++;
      this.toSession[this.cur.to] = (this.toSession[this.cur.to] || 0) + pts;
      Classes.addPoints(this.cls.id, this.cur.id, pts, { ok: !!ok, ...info });
      this.left--; this.hud();
    },
    // vòng quay: tên chạy nhanh rồi chậm dần, dừng ở bạn được chọn
    wheel(pool, label) {
      return new Promise(resolve => {
        const pick = this.choose(pool);
        let ov = document.getElementById('turnWheel');
        if (!ov) { ov = document.createElement('div'); ov.id = 'turnWheel'; document.body.appendChild(ov); }
        const toCol = s => TO_COLORS[(s.to - 1) % TO_COLORS.length];
        ov.innerHTML = `<div class="tw-box"><p class="tw-lab">${esc(label || 'Mời bạn lên bảng')}</p><div class="tw-name"></div><p class="tw-to"></p>
          <div class="tw-btns hide"><button class="btn big" data-a="go">Vào chơi ▸</button><button class="btn ghost" data-a="again">Chọn bạn khác</button></div></div>`;
        ov.classList.remove('hide');
        const nameEl = ov.querySelector('.tw-name'), toEl = ov.querySelector('.tw-to');
        const names = shuffle(pool.length > 1 ? pool : pool.concat(pool));
        let i = 0, delay = 45, t0 = performance.now();
        const show = s => { nameEl.textContent = s.name; toEl.textContent = 'Tổ ' + s.to; nameEl.style.color = toCol(s); };
        const tick = () => {
          const el = performance.now() - t0;
          if (el > 1900) { show(pick); nameEl.classList.add('final'); try { window.SFXBeep && SFXBeep(true); } catch (e) {} ov.querySelector('.tw-btns').classList.remove('hide'); return; }
          show(names[i++ % names.length]); try { window.SFXBeep && SFXBeep(false); } catch (e) {}
          delay = 45 + (el / 1900) ** 2 * 260; setTimeout(tick, delay);
        };
        nameEl.classList.remove('final'); tick();
        ov.onclick = e => {
          const a = e.target.closest('button'); if (!a) return;
          if (a.dataset.a === 'go') { ov.classList.add('hide'); resolve(pick); }
          else { ov.classList.add('hide'); this.wheel(pool.filter(s => s.id !== pick.id).length ? pool.filter(s => s.id !== pick.id) : pool, label).then(resolve); }
        };
      });
    },
    hud() {
      let el = document.getElementById('turnHud');
      if (!this.active) { if (el) el.classList.add('hide'); return; }
      if (!el) { el = document.createElement('div'); el.id = 'turnHud'; document.body.appendChild(el); }
      el.classList.remove('hide');
      const cur = this.cur ? `<div class="th-cur" style="border-color:${TO_COLORS[(this.cur.to - 1) % TO_COLORS.length]}"><small>Đang chơi · Tổ ${this.cur.to}</small><b>${esc(this.cur.name)}</b><small>còn ${Math.max(0, this.left)} lượt trả lời</small></div>` : '';
      const tos = pref.mode === 'to' ? `<div class="th-tos">${this.tos().map(t => `<span style="background:${TO_COLORS[(t - 1) % TO_COLORS.length]}">Tổ ${t}: <b>${this.toSession[t] || 0}</b></span>`).join('')}</div>` : '';
      el.innerHTML = cur + tos;
    },
    hideHud() { const el = document.getElementById('turnHud'); if (el) el.classList.add('hide'); },
    summaryHTML() {
      if (!this.active) return '';
      const rows = Object.values(this.session).sort((a, b) => b.pts - a.pts);
      let h = '';
      if (pref.mode === 'to') {
        const tos = this.tos().map(t => ({ t, p: this.toSession[t] || 0 })).sort((a, b) => b.p - a.p);
        h += `<h4>Thi đua tổ</h4><div class="tw-rank">${tos.map((x, i) => `<div><span class="medal">${i + 1}</span> Tổ ${x.t} <b>${x.p} điểm</b></div>`).join('')}</div>`;
      }
      h += `<h4>Các bạn đã lên bảng</h4><div class="tw-rank">${rows.map(r => `<div>${esc(r.name)} <small>(Tổ ${r.to})</small> <b>${r.pts} điểm</b> <small>đúng ${r.right}/${r.units}</small></div>`).join('') || '<div>Chưa có ai.</div>'}</div>
        <p class="note">Điểm đã cộng vào bảng xếp hạng tuần ở trang <a href="lop.html">Lớp học</a>.</p>`;
      return h;
    },
  };
})();
