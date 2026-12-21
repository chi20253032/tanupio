// ゲーム全体で共有する小さな道具と定数
export const rand = (a, b) => a + Math.random() * (b - a);
export const pick = arr => arr[Math.floor(Math.random() * arr.length)];
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const d2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
export const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
export const ids = { n: 1 }; // 敵の通し番号

export const DUEL_MODES = new Set(['ai-versus', 'ai-team', 'online-duel']);

// クラスを機能ごとのファイルに分けるための合成（メソッドと getter をコピー）
export function mixin(target, ...sources) {
  for (const src of sources) for (const k of Object.getOwnPropertyNames(src.prototype)) {
    if (k === 'constructor') continue;
    if (Object.hasOwn(target.prototype, k)) throw new Error('mixin 重複: ' + k);
    Object.defineProperty(target.prototype, k, Object.getOwnPropertyDescriptor(src.prototype, k));
  }
}
