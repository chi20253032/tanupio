import { STORE_PREFIX } from './data.js?v=6.0.0';
// Web Audio で合成する効果音（外部ファイル不要）
let ctx = null;
let enabled = true;
try { enabled = localStorage.getItem(STORE_PREFIX + 'sound') !== 'off'; } catch {}

const SOUNDS = {
  shoot:   { type: 'square',   f: [880, 440],  d: 0.06, v: 0.04 },
  hit:     { type: 'triangle', f: [300, 120],  d: 0.08, v: 0.08 },
  kill:    { type: 'sawtooth', f: [500, 60],   d: 0.18, v: 0.07 },
  hurt:    { type: 'sawtooth', f: [200, 50],   d: 0.25, v: 0.12 },
  dash:    { type: 'sine',     f: [200, 900],  d: 0.15, v: 0.08 },
  nova:    { type: 'sawtooth', f: [120, 1200], d: 0.4,  v: 0.12 },
  gem:     { type: 'sine',     f: [1200, 1800],d: 0.05, v: 0.04 },
  level:   { type: 'triangle', f: [440, 1320], d: 0.5,  v: 0.12 },
  boss:    { type: 'sawtooth', f: [60, 40],    d: 1.2,  v: 0.18 },
  eshot:   { type: 'square',   f: [300, 200],  d: 0.07, v: 0.03 },
  win:     { type: 'triangle', f: [523, 1046], d: 0.8,  v: 0.14 },
  lose:    { type: 'sawtooth', f: [300, 40],   d: 1.0,  v: 0.14 },
  skill:   { type: 'sawtooth', f: [220, 1400], d: 0.35, v: 0.1 },
  evolve:  { type: 'triangle', f: [330, 1760], d: 0.9,  v: 0.15 },
  click:   { type: 'sine',     f: [660, 880],  d: 0.05, v: 0.05 },
};

const lastPlayed = {};

export function sfx(name) {
  if (!enabled) return;
  const s = SOUNDS[name];
  if (!s) return;
  const now = performance.now();
  if (lastPlayed[name] && now - lastPlayed[name] < 35) return; // 連続再生の間引き
  lastPlayed[name] = now;
  try {
    ctx ||= new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = s.type;
    osc.frequency.setValueAtTime(s.f[0], t);
    osc.frequency.exponentialRampToValueAtTime(s.f[1], t + s.d);
    gain.gain.setValueAtTime(s.v, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + s.d);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + s.d + 0.02);
  } catch {}
}

export function audioCtx() {
  try { ctx ||= new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === 'suspended') ctx.resume(); } catch {}
  return ctx;
}

export const isSoundOn = () => enabled;
export function setSound(on) {
  enabled = on;
  try { localStorage.setItem(STORE_PREFIX + 'sound', on ? 'on' : 'off'); } catch {}
}
