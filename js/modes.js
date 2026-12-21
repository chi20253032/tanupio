// ∞ TOWER とチュートリアル
import { W, H } from './data.js?v=6.0.0';
import { GIMMICK_BOSSES } from './content.js?v=6.0.0';
import { pick } from './shared.js?v=6.0.0';

const key = () => (typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches);
const STEPS = [
  { text: () => key() ? '画面の左側をドラッグして動いてみよう' : 'WASD か矢印キーで動いてみよう', done: g => g.tut.moved > 350 },
  { text: () => key() ? '画面の右側をドラッグして、的を3つ壊そう' : 'マウスで狙ってクリック。的を3つ壊そう', enter: g => g.dummies(3, 260), done: g => g.kills - g.tut.k0 >= 3 },
  { text: () => key() ? 'DASH ボタンで素早く移動（一瞬だけ無敵）' : '動きながら Space でダッシュ（一瞬だけ無敵）', done: g => g.local.cnt.dash > g.tut.c0.dash },
  { text: () => key() ? '囲まれたら NOVA ボタン。敵弾も消せる' : '囲まれたら E でノヴァ。敵弾も消せる', enter: g => { g.dummies(6, 130); g.local.novaCd = 0; }, done: g => g.local.cnt.nova > g.tut.c0.nova },
  { text: () => key() ? 'SKILL ボタンで必殺技。機体ごとに違う' : 'R で必殺技。機体ごとに違う', enter: g => { g.dummies(8, 220); g.local.skillCd = 0; }, done: g => g.local.cnt.skill > g.tut.c0.skill },
  { text: () => '敵が落とす光を集めるとレベルアップ。強化を1つ選ぼう', enter: g => { g.enemies = []; for (let k = 0; k < 8; k++) g.gems.push({ x: g.local.x + Math.cos(k) * 160, y: g.local.y + Math.sin(k) * 160, v: 1, t: 0 }); }, done: g => g.settings.noLevelUp || (g.local.level > 1 && !g.choosing && !g.pendingLevels) || (g.local.level === 1 && !g.gems.length) },
  { text: () => '仕上げ！ 本物の敵を6体倒そう', enter: g => { g.enemies = []; for (let k = 0; k < 6; k++) g.spawnEnemy('chaser'); }, done: g => g.kills - g.tut.k0 >= 6 || !g.enemies.length },
];

export class ModeMixin {
  // ---------- ∞ TOWER ----------
  spawnTowerFloor() {
    const n = this.towerFloor + 1, kind = [null, null, 'parts', 'terra', 'gemini'][n % 4 === 0 ? 4 : n % 4];
    const e = this.spawnInfBoss(1 + (n - 1) * 0.25);
    const g = kind && GIMMICK_BOSSES.find(b => b.kind === kind);
    e.name = `∞ CORE ${n}F${g ? ' · ' + g.name : ''}`;
    if (g) { e.kind = kind; e.color = g.color; e.hint = g.hint; if (kind === 'terra') e.pat = ['terra', ...e.pat]; }
    e.truAdd = Math.min(0.1, 0.005 * (n - 1));
    e.sp *= 1 + Math.min(1, 0.04 * (n - 1));
    e.minTime = this.players.some(p => p.breaker) ? 12 : 30;
    this.banner(`∞ TOWER ${n}F`);
    return e;
  }

  updateTower(dt) {
    if (!this.boss) { this.rushDelay -= dt; if (this.rushDelay <= 0) this.spawnTowerFloor(); return; }
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && this.enemies.length < 9) { this.spawnTimer = 2.2; this.spawnEnemy(pick(['chaser', 'runner', 'tank', 'bomber', 'phase-stalker'])); }
  }

  towerCleared() {
    this.towerFloor++; this.rushDelay = 4; this.boss = null; this.clearTerrain();
    for (const p of this.players) if (p.ctrl !== 'remote') { if (!p.alive) this.revive(p); p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.35); }
    this.banner(`${this.towerFloor}F 突破！ HP +35%`);
  }

  // ---------- チュートリアル ----------
  startTutorial() { this.tut = { i: -1, moved: 0, k0: 0, c0: {} }; }
  dummies(n, d) { for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2; this.spawnEnemy('dummy', Math.min(W - 40, Math.max(40, this.local.x + Math.cos(a) * d)), Math.min(H - 40, Math.max(40, this.local.y + Math.sin(a) * d))); } }

  updateTutorial(dt) {
    const t = this.tut, p = this.local;
    if (!p) return;
    if (t.i < 0) { this.tutorialStep(0); return; }
    t.moved += Math.hypot(p.vx, p.vy) * dt;
    if (!STEPS[t.i].done(this)) {
      // 的を全部壊してしまっても続けられるように補充する
      if (t.i >= 1 && t.i <= 4 && !this.enemies.length) this.dummies(3, 200);
      return;
    }
    if (t.i + 1 >= STEPS.length) { this.hooks.onTutorial?.(null); this.finish(true); return; }
    this.tutorialStep(t.i + 1);
  }

  tutorialStep(i) {
    const t = this.tut;
    t.i = i; t.moved = 0; t.k0 = this.kills; t.c0 = { ...this.local.cnt };
    STEPS[i].enter?.(this);
    this.hooks.onTutorial?.({ i: i + 1, n: STEPS.length, text: STEPS[i].text() });
  }
}
