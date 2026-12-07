// Âm thanh: Kenney (CC0) – RPG Audio, Impact Sounds, Interface Sounds. Phát qua WebAudio.
const NAMES = ['slice1', 'slice2', 'chop', 'swish1', 'swish2', 'squish1', 'squish2', 'boom', 'boom2', 'combo', 'miss', 'start', 'gold', 'click'];
let ctx = null, master = null;
const buf = {};
export let muted = localStorage.getItem('cg_mute') === '1';

export function unlock() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0.9; master.connect(ctx.destination);
    for (const n of NAMES) fetch(`snd/${n}.mp3`).then(r => r.arrayBuffer()).then(a => ctx.decodeAudioData(a)).then(b => { buf[n] = b; }).catch(() => {});
  } catch (e) { ctx = null; }
}

export function play(name, vol = 1, rate = 1) {
  if (muted || !ctx || !buf[name]) return;
  const s = ctx.createBufferSource(); s.buffer = buf[name];
  s.playbackRate.value = rate * (0.94 + Math.random() * 0.12);
  const g = ctx.createGain(); g.gain.value = vol;
  s.connect(g); g.connect(master); s.start();
}

// tiếng "vút" tổng hợp (không cần file) cho nhát vung tay
export function whoosh(strength = 1) {
  if (muted || !ctx) return;
  const d = 0.22, n = ctx.sampleRate * d, b = ctx.createBuffer(1, n, ctx.sampleRate), ch = b.getChannelData(0);
  for (let i = 0; i < n; i++) ch[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * i / n) ** 2;
  const s = ctx.createBufferSource(); s.buffer = b;
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.2;
  f.frequency.setValueAtTime(700, ctx.currentTime); f.frequency.exponentialRampToValueAtTime(2600, ctx.currentTime + d);
  const g = ctx.createGain(); g.gain.value = 0.16 * Math.min(1.5, strength);
  s.connect(f); f.connect(g); g.connect(master); s.start();
}

export function toggleMute() { muted = !muted; localStorage.setItem('cg_mute', muted ? '1' : '0'); return muted; }
