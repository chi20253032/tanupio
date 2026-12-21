// 必殺技と合体進化の効果
import { VIEW, WEAPONS } from './data.js?v=6.0.0';
import { EVOLUTIONS, skillOf } from './content.js?v=6.0.0';
import { rand, d2, DUEL_MODES } from './shared.js?v=6.0.0';
import { sfx } from './audio.js?v=6.0.0';

export const BEAM_LEN = 1500, BEAM_W = 42;

export class SkillMixin {
  sameSide(a, b) { return a === b || (a.team != null && a.team === b.team); }
  foesOf(p) { return this.players.filter(o => o.alive && !this.sameSide(o, p)); }

  // ---------- 必殺技 ----------
  useSkill(p) {
    if (p.skillCd > 0 || !p.alive) return false;
    const s = skillOf(p);
    p.skillCd = s.cd * (this.rogue?.relics.includes('sand') ? 0.65 : 1);
    p.skillCdMax = p.skillCd;
    p.cnt.skill++;
    this.send({ k: 'sk', id: p.id, s: s.id, d: +(p.st.dmg * 6).toPrecision(5) });
    this.startSkill(p, s.id, s.dur);
    if (s.id === 'barrage') {
      const st = p.st, V = [Math.round(p.x), Math.round(p.y), +p.angle.toFixed(3), 36, +(Math.PI * 2 / 36).toFixed(4), 0, 0, +(st.dmg * 2).toPrecision(6),
        Math.round(Math.min(st.bspeed, 1e9)), +(6 * st.bsize).toPrecision(5), st.pierce + 2, 0, st.aoe, 140, 0, 0];
      this.spawnVolley(V, p, true);
      if (p.ctrl === 'local') this.outVol.push(V);
    }
    return true;
  }

  startSkill(p, id, dur, dmg = 0) {
    const duel = DUEL_MODES.has(this.mode);
    p.skId = id; p.skT = duel && id === 'bastion' ? dur / 2 : dur; p.skDmg = dmg; p.beamTick = 0;
    if (id === 'slow' && !duel) this.slowWorldT = dur;
    this.rings.push({ x: p.x, y: p.y, r: 10, max: 220, color: p.color, life: 0.45 });
    this.burst(p.x, p.y, p.color, 24, 320);
    this.shake = Math.max(this.shake, 6);
    sfx('skill');
  }

  // 毎フレーム（リモートのプレイヤーにも呼ぶ：見た目と対戦の当たり判定のため）
  updateSkill(p, dt) {
    p.skillCd = Math.max(0, (p.skillCd || 0) - dt);
    if (!(p.skT > 0)) return;
    p.skT -= dt;
    if (!p.alive) { p.skT = 0; return; }
    if (p.skId === 'bastion') this.ebullets = this.ebullets.filter(b => d2(b, p) > 140 * 140);
    if (p.skId !== 'beam') return;
    p.beamTick -= dt;
    if (p.beamTick > 0) return;
    p.beamTick = 0.1;
    const cx = Math.cos(p.angle), cy = Math.sin(p.angle);
    const hit = o => { const dx = o.x - p.x, dy = o.y - p.y, along = dx * cx + dy * cy; return along > 0 && along < BEAM_LEN && Math.abs(dx * cy - dy * cx) < BEAM_W + o.r; };
    if (this.hasEnemies) {
      if (p.ctrl !== 'remote') for (const e of [...this.enemies]) if (e.hp > 0 && hit(e)) this.hitEnemy(e, p.st.dmg * 6, p.id);
    } else for (const o of this.foesOf(p)) if (o.ctrl !== 'remote' && hit(o)) this.hurtPlayer(o, (p.ctrl === 'remote' ? p.skDmg : p.st.dmg * 6) * 0.4, p.x, p.y);
  }

  // 分身の位置（2体）
  clonePos(p) {
    if (!(p.skT > 0) || p.skId !== 'clone') return [];
    return [-1, 1].map(s => ({ x: p.x - Math.sin(p.angle) * 62 * s, y: p.y + Math.cos(p.angle) * 62 * s }));
  }

  // ---------- 合体進化 ----------
  evolutionsFor(p) {
    if (!this.hasEnemies) return [];
    return EVOLUTIONS.filter(v => !p.evo[v.id] && v.need.every(id => p.ups[id] > 0)).map(v => ({ ...v, evo: true }));
  }

  applyEvolution(p, ev) {
    if (p.evo[ev.id]) return;
    p.evo[ev.id] = true;
    ev.apply?.(p);
    this.rings.push({ x: p.x, y: p.y, r: 10, max: 320, color: '#ffe66d', life: 0.45 });
    this.burst(p.x, p.y, '#ffe66d', 40, 380);
    if (p.ctrl === 'local') { this.banner(`★ 合体進化：${ev.name}`); sfx('evolve'); }
  }

  // 敵を倒したとき（協力のゲストは自分の画面での撃破予測で呼ぶ）
  evoKill(p, e) {
    if (!p?.alive || p.ctrl === 'remote') return;
    if (p.evo.vampire && !this.infActive) p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.03);
    if (p.evo.overheat) p.overT = 3;
  }

  evoHit(op, e, dmg, owner) {
    if (!op.evo.thunder || (op.thT || 0) > this.time) return;
    op.thT = this.time + 0.08;
    const near = this.enemies.filter(o => o !== e && o.hp > 0 && d2(o, e) < 280 * 280).sort((a, b) => d2(a, e) - d2(b, e)).slice(0, 4);
    for (const o of near) { this.zaps.push({ x1: e.x, y1: e.y, x2: o.x, y2: o.y, life: 0.15 }); this.damageEnemy(o, dmg * 0.6, owner, false, true); }
  }

  // 獄炎：燃えた敵が倒れると爆発
  infernoBlast(e, op) {
    this.rings.push({ x: e.x, y: e.y, r: 10, max: 150, color: '#ff9f1c', life: 0.35 });
    this.burst(e.x, e.y, '#ff9f1c', 14, 260);
    const dmg = Math.min(e.maxHp, 1e290) * 0.3 + op.st.dmg * 3;
    for (const o of [...this.enemies]) if (o !== e && o.hp > 0 && d2(o, e) < (150 + o.r) ** 2) { o.burn = Math.max(o.burn || 0, 4); o.burnT = 3; o.burnOwner = op.id; this.damageEnemy(o, dmg, op.id, false, true); }
  }

  shockwave(p, r, dmg, color) {
    this.rings.push({ x: p.x, y: p.y, r: 10, max: r, color, life: 0.4 });
    if (this.hasEnemies) for (const e of [...this.enemies]) if (Math.hypot(e.x - p.x, e.y - p.y) < r + e.r) this.hitEnemy(e, dmg, p.id);
  }

  // ダッシュの残像
  updateDecoys(dt) {
    for (const k of this.decoys) {
      k.t -= dt;
      if (k.t > 0) continue;
      const p = this.players.find(q => q.id === k.owner);
      if (p) this.shockwave({ x: k.x, y: k.y, id: p.id }, 150, p.st.dmg * 6, k.color);
    }
    this.decoys = this.decoys.filter(k => k.t > 0);
  }
}
