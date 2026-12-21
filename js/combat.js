// 射撃・弾の移動と当たり判定・ガジェット
import { W, H, WEAPONS } from './data.js?v=6.0.0';
import { rand, clamp, d2, DUEL_MODES } from './shared.js?v=6.0.0';
import { sfx } from './audio.js?v=6.0.0';

export class CombatMixin {
  // 発射：1回ぶんの弾をまとめた「ボレー」を作る。上限なし（弾数・連射とも）
  fire(p, dt = 1 / 60) {
    // 連射間隔が1フレームより短いときは、その回数ぶんの威力を込める
    const per = 1 / (p.st.rate * (p.overT > 0 ? 1.6 : 1)), times = Math.max(1, (dt - p.fireCd) / per);
    p.fireCd = Math.max(p.fireCd + per * Math.ceil(times), per * 0.5);
    const w = p.weapon || WEAPONS[0], st = p.st;
    const n = (w.pellets || 1) + st.multi - 1;
    const rage = st.berserk && p.hp < p.maxHp * 0.5 ? 1 + st.berserk : 1;
    const V = [Math.round(p.x), Math.round(p.y), +p.angle.toFixed(3), n, +Math.min(w.spread || 0.12, Math.PI * 2 / n).toFixed(4), st.back, st.side,
      +(st.dmg * rage * (times > 1 ? times : 1)).toPrecision(6), Math.round(Math.min(st.bspeed, 1e9)), +(4 * st.bsize).toPrecision(5), st.pierce, w.kind || 0,
      Math.max(w.aoe || 0, st.aoe), Math.round((w.life || 1.4) * 100), this.bulletFx(p) || 0, w.pellets ? 1 : 0];
    // オートエイム：全弾がそれぞれ近くの敵を狙う
    if (p.ctrl === 'local' && (this.settings.autoAim || st.auto) && this.hasEnemies) V.push(1);
    this.spawnVolley(V, p, true);
    if (p.ctrl === 'local') sfx('shoot');
    if (p.ctrl === 'local') this.outVol.push(V);
    // 分身：同じ弾を半分の威力で撃つ
    for (const c of this.clonePos(p)) {
      const C = [...V]; C[0] = Math.round(c.x); C[1] = Math.round(c.y); C[7] = +(V[7] * 0.5).toPrecision(6);
      this.spawnVolley(C, p, true);
      if (p.ctrl === 'local') this.outVol.push(C);
    }
  }

  bulletFx(p) {
    const st = p.st;
    return (st.bounce || st.homing || st.split || st.burn || st.frost) ? { bo: st.bounce, ho: st.homing, sp: st.split, bu: st.burn, fr: st.frost, ...(p.evo.ricochet ? { ri: 1 } : {}) } : null;
  }

  // ボレーから弾を生成（ローカルでもリモートでも同じ形になる）
  spawnVolley(V, p, own) {
    const [x, y, a, n, spread, back, side, dmg, sp, r, pierce, kind, aoe, life, fx, jit, aim] = V;
    const st = p.st;
    const tg = aim ? this.aimTargets(x, y, n + back + side * 2) : null;
    let ti = 0;
    const mk = ang0 => {
      let ang = ang0;
      if (tg) { const t = tg[ti++ % tg.length]; ang = Math.atan2(t.y - y, t.x - x) + (tg.length === 1 && n > 1 ? (ang0 - a) * 0.15 : 0); }
      const crit = own && Math.random() < st.crit;
      this.bullets.push({ x: x + Math.cos(ang) * 20, y: y + Math.sin(ang) * 20, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, r,
        dmg: dmg * (crit ? st.critMul : 1), crit, pierce, owner: p.id, color: p.color, life: life / 100, hitIds: [], kind, aoe, fx: fx || null, bounce: fx?.bo || 0,
        visual: this.visualFor(p) });
    };
    for (let k = 0; k < n; k++) mk(a + (k - (n - 1) / 2) * spread + (jit && own ? rand(-0.04, 0.04) : 0));
    const bs = Math.min(0.15, Math.PI / Math.max(1, back));
    for (let k = 0; k < back; k++) mk(a + Math.PI + (k - (back - 1) / 2) * bs);
    const ss = Math.min(0.15, (Math.PI / 2) / Math.max(1, side));
    for (let k = 0; k < side; k++) { mk(a + Math.PI / 2 - k * ss); mk(a - Math.PI / 2 + k * ss); }
  }

  // 協力オンライン：命中は撃った本人の画面で判定する（ラグ補正）。他人の弾は見た目だけ
  visualFor(p) { return this.mode === 'online-coop' && (this.isGuest || p.ctrl === 'remote'); }

  // 1発ぶんの弾を作る（強化効果をすべて載せる）
  shoot(p, a, shots, mul = 1, from = null) {
    const w = p.weapon || WEAPONS[0], st = p.st;
    const crit = Math.random() < st.crit;
    const rage = st.berserk && p.hp < p.maxHp * 0.5 ? 1 + st.berserk : 1;
    const ox = from ? from.x : p.x + Math.cos(a) * 20, oy = from ? from.y : p.y + Math.sin(a) * 20;
    const b = { x: ox, y: oy, vx: Math.cos(a) * st.bspeed, vy: Math.sin(a) * st.bspeed,
      r: 4 * st.bsize, dmg: st.dmg * mul * rage * (crit ? st.critMul : 1) * (from ? 0.6 : 1), crit, pierce: st.pierce, owner: p.id, color: p.color, life: w.life || 1.4, hitIds: [],
      kind: w.kind || 0, aoe: Math.max(w.aoe || 0, st.aoe), fx: this.bulletFx(p) };
    if (b.fx) b.bounce = st.bounce;
    b.visual = this.visualFor(p);
    this.bullets.push(b);
    shots.push([Math.round(b.x), Math.round(b.y), Math.round(b.vx), Math.round(b.vy), +b.dmg.toFixed(1), b.pierce, +b.r.toFixed(1), b.kind, b.aoe, Math.round(b.life * 100), b.fx || 0]);
    return b;
  }

  // 支援ドローン・オービタル・ショックパルス・バリア再生
  updateGadgets(p, dt) {
    const st = p.st;
    if (st.drone) {
      p.droneCd -= dt;
      if (p.droneCd <= 0) {
        // 間隔がフレームより短いときは、その回数ぶんの威力を1発に込める（上限なし）
        const iv = 0.7 / st.drone, n = Math.floor(-p.droneCd / iv) + 1;
        p.droneCd += n * iv;
        const t = this.threatTarget(p);
        if (t) {
          const k = (this.time * 2) % (Math.PI * 2), from = { x: p.x + Math.cos(k) * 34, y: p.y + Math.sin(k) * 34 };
          this.shoot(p, Math.atan2(t.y - from.y, t.x - from.x), this.outShots, n * (p.evo.wing ? 2 : 1), from);
        }
      }
    }
    if (!this.hasEnemies) return;
    if (st.orbit) {
      p.orbA += dt * 3;
      const n = st.orbit, boost = p.evo.saturn ? 2.5 : 1, R = p.evo.saturn ? 110 : 70;
      for (let k = 0; k < n; k++) {
        const a = p.orbA + k / n * Math.PI * 2, ox = p.x + Math.cos(a) * R, oy = p.y + Math.sin(a) * R;
        if (p.evo.saturn) for (const b of this.ebullets) if ((b.x - ox) ** 2 + (b.y - oy) ** 2 < (b.r + 16) ** 2) b.life = 0;
        for (const e of this.enemies) {
          if (e.hp <= 0 || (e.orbCd || 0) > this.time) continue;
          if ((e.x - ox) ** 2 + (e.y - oy) ** 2 < (e.r + 12) ** 2) { e.orbCd = this.time + 0.3; this.hitEnemy(e, st.dmg * 0.8 * boost, p.id); }
        }
      }
    }
    if (st.pulse) {
      p.pulseCd -= dt;
      if (p.pulseCd <= 0) {
        p.pulseCd = 5;
        const g = p.evo.gravity, R = g ? 300 : 150;
        if (g && !this.isGuest) for (const e of this.enemies) if (!e.boss && !e.parent) { const d = Math.hypot(e.x - p.x, e.y - p.y) || 1; if (d < R + e.r && d > 90) { e.x -= (e.x - p.x) / d * 90; e.y -= (e.y - p.y) / d * 90; } }
        this.shockwave(p, R, 25 * st.pulse * (g ? 3 : 1), p.color);
      }
    }
    if (st.barrier) {
      p.barrierCd -= dt;
      if (p.barrierCd <= 0) { p.barrierCd = 24 / (1 + 0.5 * (st.barrier - 1)); if (p.shield < st.barrier) p.shield++; }
    }
    if (p.evo.fortress) {
      p.fortCd = (p.fortCd ?? 12) - dt;
      if (p.fortCd <= 0) { p.fortCd = 12; if (p.shield < 3 + st.barrier) p.shield++; }
    }
    if (st.dashDmg && p.dashT > 0) {
      for (const e of [...this.enemies]) if (!p.dashHit.has(e.id) && Math.hypot(e.x - p.x, e.y - p.y) < e.r + p.r + 20) { p.dashHit.add(e.id); this.hitEnemy(e, st.dashDmg, p.id); }
    }
  }

  updateBullets(dt) {
    const duel = DUEL_MODES.has(this.mode);
    // 敵を格子に分けて当たり判定を高速化（弾が数万発でも全組み合わせを調べない）
    const CELL = 128, grid = new Map();
    let maxR = 0;
    for (const e of this.enemies) {
      maxR = Math.max(maxR, e.r);
      const key = Math.floor(e.x / CELL) * 4096 + Math.floor(e.y / CELL);
      let arr = grid.get(key); if (!arr) grid.set(key, arr = []); arr.push(e);
    }
    const near = (x0, y0, x1, y1, pad) => {
      // 線分（前の位置→今の位置）を囲む範囲の格子にいる敵
      const cx0 = Math.floor((Math.min(x0, x1) - pad) / CELL), cx1 = Math.floor((Math.max(x0, x1) + pad) / CELL);
      const cy0 = Math.floor((Math.min(y0, y1) - pad) / CELL), cy1 = Math.floor((Math.max(y0, y1) + pad) / CELL);
      if ((cx1 - cx0 + 1) * (cy1 - cy0 + 1) > grid.size) return this.enemies;
      const out = [];
      for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) { const arr = grid.get(cx * 4096 + cy); if (arr) out.push(...arr); }
      return out;
    };
    // 線分と円の当たり（超高速弾のすり抜け防止）
    const segHit = (x0, y0, x1, y1, cx, cy, rr) => {
      const dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy;
      const t = l2 ? clamp(((cx - x0) * dx + (cy - y0) * dy) / l2, 0, 1) : 0;
      const px = x0 + dx * t - cx, py = y0 + dy * t - cy;
      return px * px + py * py < rr * rr;
    };
    for (const b of this.bullets) {
      const turn = b.kind === 1 ? 5 : (b.fx?.ho || 0);
      if (turn) {
        // ミサイル／ホーミング：近い標的へ旋回（標的探しは0.15秒ごと）
        b.seek = (b.seek || 0) - dt;
        if (b.seek <= 0 || (b.tgt && (b.tgt.hp <= 0 || b.tgt.alive === false))) {
          b.seek = 0.15; b.tgt = null;
          const foes = duel ? this.foesOf(this.players.find(p => p.id === b.owner) || { id: b.owner }) : near(b.x, b.y, b.x, b.y, 520);
          let bd = 520 * 520;
          for (const f of foes) { const v = d2(b, f); if (v < bd) { bd = v; b.tgt = f; } }
        }
        const t = b.tgt;
        if (t) {
          const sp = Math.hypot(b.vx, b.vy), cur = Math.atan2(b.vy, b.vx), want = Math.atan2(t.y - b.y, t.x - b.x);
          let da = want - cur; da = Math.atan2(Math.sin(da), Math.cos(da));
          const na = cur + clamp(da, -turn * dt, turn * dt);
          b.vx = Math.cos(na) * sp; b.vy = Math.sin(na) * sp;
        }
      }
      const ox = b.x, oy = b.y;
      b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
      if (b.bounce > 0 && (b.x < 0 || b.x > W || b.y < 0 || b.y > H)) {
        // 跳弾：画面端で反射
        if (b.x < 0 || b.x > W) b.vx = -b.vx; else b.vy = -b.vy;
        if (b.fx?.ri) b.dmg *= 1.3;
        b.x = clamp(b.x, 0, W); b.y = clamp(b.y, 0, H); b.bounce--; b.life += 0.4;
      }
      if (b.bounce > 0 && b.kind !== 3 && this.blocked(b.x, b.y)) {
        if (!this.blocked(b.x - b.vx * dt, b.y)) b.vx = -b.vx; else b.vy = -b.vy;
        if (b.fx?.ri) b.dmg *= 1.3;
        b.x += b.vx * dt * 2; b.y += b.vy * dt * 2; b.bounce--; b.life += 0.4;
      }
      const ex = clamp(b.x, -20, W + 20), ey = clamp(b.y, -20, H + 20); // 判定は場内の範囲まで
      if (duel) {
        const own = this.players.find(q => q.id === b.owner);
        for (const p of this.players) {
          if (p.id === b.owner || !p.alive || p.ctrl === 'remote' || (own && this.sameSide(own, p))) continue;
          if (segHit(ox, oy, ex, ey, p.x, p.y, b.r + p.r)) { b.life = 0; this.hurtPlayer(p, b.dmg * 0.7, b.x, b.y); }
        }
      } else if (b.life > 0) {
        for (const e of near(ox, oy, ex, ey, b.r + maxR)) {
          if (e.hp <= 0 || b.hitIds.includes(e.id)) continue;
          if (!segHit(ox, oy, ex, ey, e.x, e.y, b.r + e.r)) continue;
          b.hitIds.push(e.id);
          if (b.visual) { this.burst(e.x, e.y, b.color, 3, 80); e.flash = 0.08; if (b.owner === this.selfId) this.guestHit(e, b); }
          else {
            this.damageEnemy(e, b.dmg, b.owner, b.crit);
            if (b.aoe) this.explode({ ...b, x: e.x, y: e.y }, e);
            const fx = b.fx;
            if (fx?.bu) { e.burn = Math.max(e.burn || 0, fx.bu); e.burnT = 3; e.burnOwner = b.owner; }
            if (fx?.fr) { e.slow = fx.fr; e.slowT = 2; }
            if (fx?.sp) this.shrapnel(e, b, fx.sp * 2);
          }
          if (b.pierce-- <= 0) { b.life = 0; break; }
        }
      }
      if (b.x < -20 || b.x > W + 20 || b.y < -20 || b.y > H + 20) b.life = 0;
      if (b.life > 0 && b.kind !== 3 && this.blocked(b.x, b.y)) { b.life = 0; this.burst(b.x, b.y, b.color, 3, 80); if (b.aoe && (!b.visual || b.owner === this.selfId)) this.explode(b); }
    }
    this.bullets = this.bullets.filter(b => b.life > 0);
    this.enemies = this.enemies.filter(e => e.hp > 0);

    if (this.slowWorldT > 0) dt *= 0.35; // タイムスロー
    for (const b of this.ebullets) {
      if (b.orbit) {
        const o = b.orbit; o.a += dt * 3; o.t -= dt;
        b.x = o.e.x + Math.cos(o.a) * o.d; b.y = o.e.y + Math.sin(o.a) * o.d;
        if (o.t <= 0 || o.e.hp <= 0) { b.vx = Math.cos(o.a) * 260; b.vy = Math.sin(o.a) * 260; b.orbit = null; }
      }
      b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
      if (b.x < -30 || b.x > W + 30 || b.y < -30 || b.y > H + 30) b.life = 0;
      if (!b.mine && !b.orbit && this.blocked(b.x, b.y)) b.life = 0;
      for (const p of this.players) {
        if (p.ctrl === 'remote' || !p.alive || b.life <= 0) continue;
        if (d2(b, p) < (b.r + p.r - 4) ** 2) { b.life = 0; this.hurtPlayer(p, b.dmg, b.x, b.y, b.tru || 0); }
      }
    }
    this.ebullets = this.ebullets.filter(b => b.life > 0);
  }
}
