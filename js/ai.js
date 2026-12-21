// 自律AI：脅威評価・距離管理・弾回避・スキル判断
import { W, H } from './data.js?v=6.0.0';

export function aiControl(game, p, dt) {
  const duel = !game.hasEnemies;
  const foes = duel ? game.foesOf(p) : game.enemies;
  const hostileBullets = duel ? game.bullets.filter(b => { const o = game.players.find(q => q.id === b.owner); return !o || !game.sameSide(o, p); }) : game.ebullets;

  // 目標選択：近さ・ボス・狙撃型を優先
  let target = null, bestScore = Infinity;
  for (const e of foes) {
    const d = Math.hypot(e.x - p.x, e.y - p.y);
    const s = d - (e.boss ? 150 : 0) - (e.type === 'sniper' ? 120 : 0) + (e.hp / (e.maxHp || 1)) * 40;
    if (s < bestScore) { bestScore = s; target = e; }
  }

  let mx = 0, my = 0, dash = false, nova = false;

  // 距離管理（カイティング）
  if (target) {
    const dx = target.x - p.x, dy = target.y - p.y, d = Math.hypot(dx, dy) || 1;
    const ideal = duel ? 330 : target.boss ? 300 : 210;
    const k = (d - ideal) / ideal;
    mx += (dx / d) * k * 1.2; my += (dy / d) * k * 1.2;
    // 円運動でぐるぐる回る
    const orbit = p.orbitDir || (p.orbitDir = Math.random() < 0.5 ? 1 : -1);
    mx += (-dy / d) * 0.55 * orbit; my += (dx / d) * 0.55 * orbit;
    if (Math.random() < dt * 0.25) p.orbitDir = -orbit;
  } else {
    mx += (W / 2 - p.x) / W; my += (H / 2 - p.y) / H;
  }

  // 近接敵からの反発
  let crowd = 0;
  if (!duel) for (const e of game.enemies) {
    const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy) || 1, danger = 140 + e.r;
    if (d < danger) { const f = (danger - d) / danger; mx += (dx / d) * f * 3; my += (dy / d) * f * 3; if (d < 90) crowd++; }
  }

  // 弾回避：予測位置での最接近を評価し、弾道に垂直に逃げる
  let threat = 0;
  for (const b of hostileBullets) {
    const rx = p.x - b.x, ry = p.y - b.y;
    const sp2 = b.vx * b.vx + b.vy * b.vy || 1;
    const t = (rx * b.vx + ry * b.vy) / sp2;
    if (t < 0 || t > 0.9) continue;
    const cx = b.x + b.vx * t - p.x, cy = b.y + b.vy * t - p.y, miss = Math.hypot(cx, cy);
    const margin = p.r + b.r + 26;
    if (miss < margin) {
      const sp = Math.sqrt(sp2);
      let nx = -b.vy / sp, ny = b.vx / sp;
      if (nx * -cx + ny * -cy < 0) { nx = -nx; ny = -ny; }
      const w = (1 - miss / margin) * (1.2 - t) * 4;
      mx += nx * w; my += ny * w;
      if (t < 0.22) threat++;
    }
  }

  // 壁回避
  const m = 120;
  if (p.x < m) mx += (m - p.x) / m * 2; if (p.x > W - m) mx -= (p.x - (W - m)) / m * 2;
  if (p.y < m) my += (m - p.y) / m * 2; if (p.y > H - m) my -= (p.y - (H - m)) / m * 2;

  // 障害物・危険地帯を避ける（3.0）
  const map = game.map;
  if (map) {
    for (const o of map.obstacles) {
      const cx = Math.max(o.x, Math.min(p.x, o.x + o.w)), cy = Math.max(o.y, Math.min(p.y, o.y + o.h));
      const dx = p.x - cx, dy = p.y - cy, d = Math.hypot(dx, dy) || 1;
      if (d < 70) { mx += dx / d * (70 - d) / 35; my += dy / d * (70 - d) / 35; }
    }
    for (const h of map.hazards) {
      const dx = p.x - h.x, dy = p.y - h.y, d = Math.hypot(dx, dy) || 1;
      if (d < h.r + 80) { mx += dx / d * 2.5; my += dy / d * 2.5; }
    }
  }

  // 味方とのばらけ
  for (const o of game.players) {
    if (o === p || !o.alive || duel) continue;
    const dx = p.x - o.x, dy = p.y - o.y, d = Math.hypot(dx, dy) || 1;
    if (d < 120) { mx += dx / d * 0.6; my += dy / d * 0.6; }
  }

  // スキル判断
  if ((threat >= 2 || crowd >= 3 || (p.hp < p.maxHp * 0.35 && threat)) && p.dashCd <= 0) dash = true;
  if (!duel && p.novaCd <= 0 && (crowd >= 3 || threat >= 4 || (target?.boss && Math.hypot(target.x - p.x, target.y - p.y) < 250))) nova = true;
  if (duel && p.novaCd <= 0 && threat >= 2) nova = true;

  // 偏差射撃
  let ax = p.x + Math.cos(p.angle) * 50, ay = p.y + Math.sin(p.angle) * 50, fire = false;
  if (target) {
    const d = Math.hypot(target.x - p.x, target.y - p.y);
    const lt = d / p.st.bspeed;
    const tvx = target.vx ?? 0, tvy = target.vy ?? 0;
    ax = target.x + tvx * lt; ay = target.y + tvy * lt;
    fire = d < 900;
  }
  const skill = !!target && p.skillCd <= 0 && Math.hypot(target.x - p.x, target.y - p.y) < 480 && Math.random() < dt * 1.5;
  return { mx, my, ax, ay, fire, dash, nova, skill };
}
