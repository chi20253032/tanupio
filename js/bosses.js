// ボスの行動
import { W, H, ENEMIES } from './data.js?v=6.0.0';
import { rand, pick, clamp, d2 } from './shared.js?v=6.0.0';
import { sfx } from './audio.js?v=6.0.0';

const TRUE_PCT = 0.06; // 真ダメージ弾：最大HPの6%

export class BossMixin {
  updateBoss(e, tgt, dt, dx, dy, dist) {
    if (e.frzT > 0) { e.frzT -= dt; dt *= 0.5; } // 絶対零度：ボスは凍らず減速
    if (e.hint && !e.hinted && e.t > 2.2) { e.hinted = true; this.banner(e.hint); }
    if (e.kind) this.updateGimmick(e, tgt, dt);
    if (!e.inf) { this.updateBossCore(e, tgt, dt, dx, dy, dist); return; }
    e.shieldT = (e.shieldT || 0) - dt;
    // フェーズ：HP 66% / 33% で強化（短い無敵・弾消し）
    const ph = e.hp < e.maxHp / 3 ? 3 : e.hp < e.maxHp * 2 / 3 ? 2 : 1;
    if (ph > e.phase) {
      e.phase = ph; e.shieldT = 1.5; e.sp *= 1.3; this.ebullets = this.ebullets.filter(b => !b.tru);
      this.rings.push({ x: e.x, y: e.y, r: 10, max: 600, color: '#ffe66d', life: 0.45 }); this.shake = 20;
      this.banner(`∞ PHASE ${ph}`);
    }
    const n0 = this.ebullets.length;
    this.updateBossCore(e, tgt, dt * (1 + (e.phase - 1) * 0.35), dx, dy, dist);
    for (let i = n0; i < this.ebullets.length; i++) this.ebullets[i].tru = TRUE_PCT + 0.02 * (e.phase - 1) + (e.truAdd || 0);
    this.infBossFx(e, dt);
  }

  updateBossCore(e, tgt, dt, dx, dy, dist) {
    if (e.charge > 0) {
      e.charge -= dt; e.x += e.cvx * dt; e.y += e.cvy * dt;
      e.x = clamp(e.x, e.r, W - e.r); e.y = clamp(e.y, e.r, H - e.r);
    } else {
      const want = dist > 340 ? 1 : dist < 220 ? -1 : 0;
      const t = dx;
      e.x += (dx * want + -dy * 0.5) * e.sp * dt; e.y += (dy * want + t * 0.5) * e.sp * dt;
      e.x = clamp(e.x, e.r, W - e.r); e.y = Math.min(e.y, H - e.r);
    }
    this.collide(e);
    if (e.spiral > 0) {
      e.spiral -= dt; e.spiralT = (e.spiralT || 0) - dt;
      if (e.spiralT <= 0) {
        e.spiralT = 0.07; e.spiralA = (e.spiralA || 0) + 0.38;
        for (let k = 0; k < 3; k++) this.enemyShot(e.x, e.y, e.spiralA + k * Math.PI * 2 / 3, 230, 14);
      }
    }
    const enraged = e.hp < e.maxHp * 0.4;
    e.cd -= dt * (enraged ? 1.5 : 1);
    if (e.cd > 0) return;
    const pat = e.pat[e.patI++ % e.pat.length];
    e.cd = 2.2;
    const aim = Math.atan2(tgt.y - e.y, tgt.x - e.x);
    if (pat === 'ring') { const n = enraged ? 28 : 20; for (let k = 0; k < n; k++) this.enemyShot(e.x, e.y, k / n * Math.PI * 2 + e.t, 210, 14); }
    else if (pat === 'spread') { for (let k = -3; k <= 3; k++) this.enemyShot(e.x, e.y, aim + k * 0.13, 320, 14); }
    else if (pat === 'spiral') { e.spiral = 1.6; e.cd = 2.8; }
    else if (pat === 'charge') { e.charge = 0.75; e.cvx = Math.cos(aim) * 620; e.cvy = Math.sin(aim) * 620; }
    else if (pat === 'snipe') { for (let k = 0; k < 3; k++) setTimeout(() => this.running && this.enemies.includes(e) && !this.isGuest && this.enemyShot(e.x, e.y, Math.atan2(tgt.y - e.y, tgt.x - e.x), 620, 18, 6), k * 160); }
    else if (pat === 'mines') { for (let k = 0; k < 6; k++) { const a = rand(0, Math.PI * 2), d = rand(120, 420); this.ebullets.push({ x: clamp(tgt.x + Math.cos(a) * d, 20, W - 20), y: clamp(tgt.y + Math.sin(a) * d, 20, H - 20), vx: 0, vy: 0, r: 10, dmg: 20, life: 7, mine: true }); } }
    else if (pat === 'wall') {
      const gap = Math.floor(rand(4, 11)), px = -Math.sin(aim), py = Math.cos(aim);
      for (let k = 0; k < 15; k++) { if (Math.abs(k - gap) < 2) continue; const o = (k - 7) * 34; this.ebullets.push({ x: e.x + px * o, y: e.y + py * o, vx: Math.cos(aim) * 240, vy: Math.sin(aim) * 240, r: 8, dmg: 16, life: 6 }); }
    }
    else if (pat === 'orbit') { for (let k = 0; k < 12; k++) this.ebullets.push({ x: e.x, y: e.y, vx: 0, vy: 0, r: 8, dmg: 15, life: 6, orbit: { e, a: k / 12 * Math.PI * 2, t: 1.4, d: e.r + 40 } }); }
    else if (pat === 'terra') this.terraform(e, tgt);
    else if (pat === 'beam') { e.beam = { a: aim, warn: 0.9, fire: 0.8 + e.phase * 0.3 }; e.cd = 2.6; }
    else if (pat === 'blackhole') { e.hole = 2.6; for (let k = 0; k < 24; k++) this.enemyShot(e.x, e.y, k / 24 * Math.PI * 2, 160, 14); }
    else if (pat === 'summon') { for (let k = 0; k < 4; k++) { const a = k / 4 * Math.PI * 2; this.spawnEnemy(pick(['chaser', 'runner']), e.x + Math.cos(a) * 80, e.y + Math.sin(a) * 80); } }
    sfx('eshot');
  }

  // ---------- 6.0: ギミックボス ----------
  children(e) { return this.enemies.filter(o => o.parent === e.id && o.hp > 0); }

  addChild(e, type, a, d, hpRate, extra = {}) {
    const c = this.spawnEnemy(type, clamp(e.x + Math.cos(a) * d, 30, W - 30), clamp(e.y + Math.sin(a) * d, 30, H - 30));
    c.hp = c.maxHp = Math.max(20, e.maxHp * hpRate);
    return Object.assign(c, { parent: e.id, color: e.color, cd: rand(0.8, 2.4) }, extra);
  }

  updateGimmick(e, tgt, dt) {
    e.vulnT = Math.max(0, (e.vulnT || 0) - dt);
    if (e.kind === 'parts') {
      // 部位破壊：砲台が残っている間は本体が無敵。全部壊すと9秒だけ弱点が出る
      if (!e.parts || (e.exposed && e.vulnT <= 0)) {
        if (e.exposed) this.banner('砲台が再生した！');
        e.parts = true; e.exposed = false;
        for (let k = 0; k < 6; k++) this.addChild(e, 'turret', k / 6 * Math.PI * 2, e.r + 48, 0.03, { slot: k });
      }
      const ch = this.children(e);
      for (const c of ch) { const a = e.t * 0.5 + c.slot / 6 * Math.PI * 2; c.x = e.x + Math.cos(a) * (e.r + 48); c.y = e.y + Math.sin(a) * (e.r + 48); }
      e.locked = ch.length > 0;
      if (!ch.length && !e.exposed) { e.exposed = true; e.vulnT = 9; this.shake = 14; this.banner('コア露出！ 今のうちに撃て（威力1.5倍）'); }
    } else if (e.kind === 'gemini') {
      // 分裂と合体：HP 66% / 33% で2体に分かれる
      const th = [2 / 3, 1 / 3][e.splits || 0];
      if (!e.splitT && th && e.hp < e.maxHp * th) {
        e.splits = (e.splits || 0) + 1; e.splitT = 15; e.locked = true;
        this.addChild(e, 'twin', 0, 130, 0.08); this.addChild(e, 'twin', Math.PI, 130, 0.08);
        this.banner('分裂！ 15秒以内に2体とも倒せ');
      }
      if (e.splitT > 0) {
        e.splitT -= dt;
        const ch = this.children(e);
        if (!ch.length) { e.splitT = 0; e.locked = false; e.vulnT = 6; this.shake = 14; this.banner('合体失敗！ 威力2倍のチャンス'); }
        else if (e.splitT <= 0) {
          for (const c of ch) { e.hp = Math.min(e.maxHp, e.hp + c.hp); c.hp = 0; }
          e.splitT = 0; e.locked = false;
          for (let k = 0; k < 32; k++) this.enemyShot(e.x, e.y, k / 32 * Math.PI * 2, 240, 14);
          this.banner('再合体してHPが回復した');
        }
      }
    }
  }

  updateChild(e, tgt, dt, dist) {
    e.cd -= dt;
    if (e.cd > 0 || dist > 950) return;
    const a = Math.atan2(tgt.y - e.y, tgt.x - e.x);
    if (e.type === 'turret') { e.cd = 2.6; this.enemyShot(e.x, e.y, a, 300, 12, 6); }
    else { e.cd = 1.9; for (let k = -2; k <= 2; k++) this.enemyShot(e.x, e.y, a + k * 0.16, 280, 13); }
  }

  // ---------- 動く地形 ----------
  // マップは毎回コピーして使う（元データを書き換えない）
  terraform(e, tgt) {
    const m = this.map;
    if (m.hazards.filter(h => h.ttl).length < 6) for (let k = 0; k < 2; k++) {
      const a = rand(0, Math.PI * 2), d = k ? rand(180, 420) : rand(0, 60);
      m.hazards.push({ x: clamp(tgt.x + Math.cos(a) * d, 60, W - 60), y: clamp(tgt.y + Math.sin(a) * d, 60, H - 60), r: rand(90, 140), warn: 1.3, ttl: 9 });
    }
    if (m.obstacles.filter(o => o.ttl).length < 6) for (let k = 0; k < 2; k++) {
      const a = rand(0, Math.PI * 2), d = rand(200, 340), hz = Math.random() < 0.5, w = hz ? 220 : 40, h = hz ? 40 : 220;
      const o = { x: clamp(tgt.x + Math.cos(a) * d - w / 2, 10, W - w - 10), y: clamp(tgt.y + Math.sin(a) * d - h / 2, 10, H - h - 10), w, h, ttl: 10 };
      if (!this.players.some(p => p.x > o.x - 40 && p.x < o.x + w + 40 && p.y > o.y - 40 && p.y < o.y + h + 40)) m.obstacles.push(o);
    }
    m.ver++;
    this.shake = Math.max(this.shake, 8);
  }

  updateTerrain(dt) {
    const m = this.map;
    let ch = false;
    for (const h of m.hazards) if (h.ttl) { if (h.warn > 0) { h.warn -= dt; if (h.warn <= 0) ch = true; } else h.ttl -= dt; }
    for (const o of m.obstacles) if (o.ttl) o.ttl -= dt;
    const live = o => o.ttl === undefined || o.ttl > 0, n = m.hazards.length + m.obstacles.length;
    m.hazards = m.hazards.filter(live); m.obstacles = m.obstacles.filter(live);
    if (ch || n !== m.hazards.length + m.obstacles.length) m.ver++;
  }

  clearTerrain() {
    const m = this.map;
    m.hazards = m.hazards.filter(h => h.ttl === undefined); m.obstacles = m.obstacles.filter(o => o.ttl === undefined); m.ver++;
  }
}
