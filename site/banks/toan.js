// Toán lớp 4: câu hỏi sinh ngẫu nhiên, mỗi lần chơi một bộ mới.
(function () {
  const R = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
  const fmt = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  // 3 đáp án sai gần đúng, khác nhau, khác đáp án đúng
  function near(a, cands, f = String) {
    const out = new Set(), A = f(a);
    for (const c of shuffle(cands)) { const s = f(c); if (s !== A && !out.has(s) && !(typeof c === 'number' && c < 0)) out.add(s); if (out.size === 3) break; }
    let k = 2; while (out.size < 3) { const s = f(a + k++); if (s !== A) out.add(s); }
    return [...out];
  }
  const gcd = (a, b) => b ? gcd(b, a % b) : a;
  const frac = (n, d) => `${n}/${d}`;

  const lessons = [
    { id: 'nhan', name: 'Phép nhân', gen() {
      const t = R(0, 2);
      if (t === 0) { const a = R(3, 9), b = R(3, 9) * (R(0, 1) ? 10 : 1); const r = a * b; return { q: `${a} × ${b} = ?`, a: fmt(r), w: near(r, [r + a, r - a, r + b, r - b, r + 10, r - 10], fmt) }; }
      if (t === 1) { const a = R(12, 99), b = R(2, 9); const r = a * b; return { q: `${a} × ${b} = ?`, a: fmt(r), w: near(r, [r + b, r - b, r + 10, r - 10, r + 100], fmt) }; }
      const a = R(11, 99), z = [10, 100, 1000][R(0, 2)]; const r = a * z; return { q: `${a} × ${fmt(z)} = ?`, a: fmt(r), w: near(r, [a * z * 10, a * z / 10, a * 10 + z, a + z], fmt) };
    } },
    { id: 'chia', name: 'Phép chia', gen() {
      const t = R(0, 1);
      if (t === 0) { const b = R(3, 9), r = R(4, 30), a = b * r; return { q: `${a} : ${b} = ?`, a: String(r), w: near(r, [r + 1, r - 1, r + 2, r + 10, r - 10, b]) }; }
      const z = [10, 100][R(0, 1)], r = R(2, 99), a = r * z; return { q: `${fmt(a)} : ${z} = ?`, a: fmt(r), w: near(r, [r * 10, r * 100, r + z, Math.round(r / 10) || r + 3], fmt) };
    } },
    { id: 'so-lon', name: 'Số có nhiều chữ số', gen() {
      const t = R(0, 2);
      if (t === 0) { const n = R(1, 9) * 1e6 + R(0, 999999), s = String(n), pos = R(0, 3), d = +s[pos]; if (!d) return this.gen(); const place = 10 ** (s.length - 1 - pos), v = d * place;
        return { q: `Chữ số ${d} trong số ${fmt(n)} có giá trị là?`, a: fmt(v), w: near(v, [d * place * 10, d * place / 10, d * place * 100, d].filter(x => Number.isInteger(x) && x > 0), fmt) }; }
      if (t === 1) { const n = R(100, 999) * 1000 + R(1, 999), r = Math.round(n / 1e5) * 1e5; return { q: `Làm tròn ${fmt(n)} đến hàng trăm nghìn`, a: fmt(r), w: near(r, [r + 1e5, r - 1e5, Math.round(n / 1e4) * 1e4, Math.round(n / 1e3) * 1e3].filter(x => x !== r), fmt) }; }
      const xs = [R(10000, 99999), R(10000, 99999), R(10000, 99999), R(10000, 99999)]; if (new Set(xs).size < 4) return this.gen(); const m = Math.max(...xs);
      return { q: 'Số nào lớn nhất?', a: fmt(m), w: xs.filter(x => x !== m).map(fmt) };
    } },
    { id: 'phan-so', name: 'Phân số', gen() {
      const t = R(0, 3);
      if (t === 0) { let n = R(1, 5), d = R(n + 1, 9); const g = gcd(n, d); n /= g; d /= g; const k = R(2, 5);
        return { q: `Rút gọn phân số ${n * k}/${d * k}`, a: frac(n, d), w: near(0, [frac(n * k, d), frac(n, d * k), frac(d, n), frac(n + 1, d), frac(n * 2, d * 3)].filter(f => f !== frac(n, d))) }; }
      if (t === 1) { const d = R(5, 12), a = R(1, d - 2), b = R(1, d - 1 - a);
        return { q: `${a}/${d} + ${b}/${d} = ?`, a: frac(a + b, d), w: near(0, [frac(a + b, d * 2), frac(a + b + 1, d), frac(a * b, d), frac(Math.abs(a - b) || 1, d)].filter(f => f !== frac(a + b, d))) }; }
      if (t === 2) { const d = R(5, 12), a = R(3, d - 1), b = R(1, a - 1);
        return { q: `${a}/${d} − ${b}/${d} = ?`, a: frac(a - b, d), w: near(0, [frac(a + b, d), frac(a - b, 0 || d * 2), frac(a - b + 1, d), frac(a, d - b)].filter(f => f !== frac(a - b, d))) }; }
      const d = R(5, 12), xs = shuffle([...Array(d - 1)].map((_, i) => i + 1)).slice(0, 4), m = Math.max(...xs);
      return { q: 'Phân số nào lớn nhất?', a: frac(m, d), w: xs.filter(x => x !== m).map(x => frac(x, d)) };
    } },
    { id: 'don-vi', name: 'Đổi đơn vị đo', gen() {
      const T = [
        ['tấn', 'kg', 1000], ['tạ', 'kg', 100], ['yến', 'kg', 10], ['tấn', 'tạ', 10], ['tấn', 'yến', 100],
        ['thế kỷ', 'năm', 100], ['giờ', 'phút', 60], ['phút', 'giây', 60],
        ['m²', 'dm²', 100], ['dm²', 'cm²', 100], ['km', 'm', 1000], ['m', 'cm', 100],
      ][R(0, 11)];
      const k = T[2] === 60 ? R(1, 5) : R(1, 9), r = k * T[2];
      const ws = T[2] === 60 ? [k * 100, k * 10, k * 30 , k * 60 + 60] : [r * 10, r / 10, r * 100, r + T[2]];
      return { q: `${k} ${T[0]} = ? ${T[1]}`, a: fmt(r), w: near(r, ws.filter(x => Number.isInteger(x) && x > 0), fmt) };
    } },
    { id: 'tb-cong', name: 'Trung bình cộng', gen() {
      const n = R(2, 4), avg = R(10, 60), xs = []; let s = 0;
      for (let i = 0; i < n - 1; i++) { const x = avg + R(-9, 9); xs.push(x); s += x; } xs.push(avg * n - s);
      if (xs.some(x => x <= 0)) return this.gen();
      return { q: `Trung bình cộng của ${xs.join(', ')} là?`, a: String(avg), w: near(avg, [avg * n, avg + 1, avg - 1, avg + 2, avg + 5, avg - 5]) };
    } },
  ];
  // bài trộn tất cả
  lessons.push({ id: 'tong-hop', name: 'Ôn tập tổng hợp', gen() { return lessons[R(0, lessons.length - 2)].gen(); } });
  lessons.forEach(l => { Object.defineProperty(l, 'items', { get() { return [...Array(12)].map(() => l.gen()); } }); });
  BANK('toan', lessons);
})();
