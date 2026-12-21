// その場で合成するBGM。戦況（intensity 0〜3）に合わせて楽器が増える
import { audioCtx, isSoundOn } from './audio.js?v=6.0.0';
import { STORE_PREFIX } from './data.js?v=6.0.0';

let enabled = true;
try { enabled = localStorage.getItem(STORE_PREFIX + 'bgm') !== 'off'; } catch {}
export const isBgmOn = () => enabled;
export function setBgm(on) { enabled = on; try { localStorage.setItem(STORE_PREFIX + 'bgm', on ? 'on' : 'off'); } catch {} if (!on) stop(); }

const ROOTS = [45, 41, 48, 43];            // Am F C G
const ARP = [0, 7, 12, 15, 12, 7, 19, 12]; // 分散和音
const hz = n => 440 * 2 ** ((n - 69) / 12);
let master = null, nextT = 0, step = 0, noise = null, playing = false;

function note(ac, t, n, d, v, type, cut) {
  const o = ac.createOscillator(), g = ac.createGain(), f = ac.createBiquadFilter();
  o.type = type; o.frequency.value = hz(n); f.type = 'lowpass'; f.frequency.value = cut;
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  o.connect(f).connect(g).connect(master); o.start(t); o.stop(t + d + 0.02);
}
function kick(ac, t) {
  const o = ac.createOscillator(), g = ac.createGain();
  o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.12);
  g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
  o.connect(g).connect(master); o.start(t); o.stop(t + 0.18);
}
function hat(ac, t, v) {
  if (!noise) { noise = ac.createBuffer(1, ac.sampleRate * 0.05, ac.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const s = ac.createBufferSource(), g = ac.createGain(), f = ac.createBiquadFilter();
  s.buffer = noise; f.type = 'highpass'; f.frequency.value = 7000;
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
  s.connect(f).connect(g).connect(master); s.start(t);
}

export function stop() {
  if (!playing) return;
  playing = false;
  try { const g = master; g.gain.setTargetAtTime(0, g.context.currentTime, 0.2); setTimeout(() => g.disconnect(), 1200); } catch {}
  master = null;
}

// 100ms ごとに呼ぶ。少し先の音まで予約する
export function tick(active, intensity) {
  if (!active || !enabled || !isSoundOn()) { stop(); return; }
  const ac = audioCtx();
  if (!ac || ac.state !== 'running') return;
  if (!playing) { playing = true; master = ac.createGain(); master.gain.value = 0.16; master.connect(ac.destination); nextT = ac.currentTime + 0.05; step = 0; }
  if (nextT < ac.currentTime - 0.3) nextT = ac.currentTime + 0.05; // タブが裏にいた間のずれを飛ばす
  const len = 60 / (intensity >= 3 ? 138 : 124) / 4;
  while (nextT < ac.currentTime + 0.35) {
    const s = step % 16, root = ROOTS[Math.floor(step / 16) % 4];
    if (s % 4 === 0) note(ac, nextT, root - 12 + (s === 12 ? 7 : 0), len * 3.5, 0.45, 'sawtooth', 380);
    if (s === 0) for (const k of [0, 7, 15]) note(ac, nextT, root + 12 + k, len * 15, 0.09, 'triangle', 1400);
    if (intensity >= 1 && s % 2 === 0) note(ac, nextT, root + 12 + ARP[(step / 2) % 8], len * 1.6, 0.16, 'square', 1700);
    if (intensity >= 2) { if (s % 4 === 0) kick(ac, nextT); if (s % 4 === 2) hat(ac, nextT, 0.18); }
    if (intensity >= 3) { hat(ac, nextT, 0.07); if (s % 8 === 3 || s % 8 === 6) note(ac, nextT, root + 24 + (s % 8 === 3 ? 3 : 7), len * 2, 0.15, 'sawtooth', 2400); }
    nextT += len; step++;
  }
}
