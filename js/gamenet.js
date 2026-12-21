// ゲーム中の通信（位置・弾・敵のスナップショット・命中）
import { INFINITY } from './data.js?v=6.0.0';
import { SKILLS } from './content.js?v=6.0.0';
import { DUEL_MODES } from './shared.js?v=6.0.0';
import { sfx } from './audio.js?v=6.0.0';

export class NetMixin {
  // ---------- ネットワーク ----------
  send(msg) { if (this.net && this.mode?.startsWith('online')) this.net.game(msg); }

  updateNet(dt) {
    if (!this.net) { this.outVol.length = 0; this.outShots.length = 0; return; }
    this.netTimer -= dt;
    const me = this.local;
    if (this.netTimer <= 0 && me) {
      this.netTimer = 1 / 20;
      this.send({ k: 'p', id: me.id, x: Math.round(me.x), y: Math.round(me.y), a: +me.angle.toFixed(2), hp: Math.round(me.hp), m: me.maxHp, al: me.alive ? 1 : 0, lv: me.level, sh: me.shape,
        ...(this.mode === 'online-coop' ? { sx: [me.st.chain, me.st.emp, me.st.execute], ev: Object.keys(me.evo).join() } : {}) });
    }
    if (me && (this.outVol.length || this.outShots.length) && this.flushT <= 0) {
      // 弾は 20Hz でまとめて送る（Lv100 の大量発射でも通信が詰まらない）
      if (this.outVol.length) this.send({ k: 'vs', id: me.id, v: this.outVol });
      if (this.outShots.length) this.send({ k: 'shot', id: me.id, b: this.outShots });
      this.outVol = []; this.outShots = [];
      this.flushT = 1 / 20;
    }
    this.flushT = (this.flushT || 0) - dt;
    this.flushHits(dt);
    if (this.mode === 'online-coop' && this.isHost) {
      this.snapTimer -= dt;
      if (this.snapTimer <= 0) {
        this.snapTimer = 1 / 15;
        // 通信量削減：1秒ごとに全情報、それ以外は新しい敵だけ全情報で他は位置とHPだけ
        this.fullT = (this.fullT || 0) - 1 / 15;
        const full = this.fullT <= 0; if (full) { this.fullT = 1; this.sentIds = new Set(); }
        const num = v => (Math.abs(v) < 1e15 ? Math.round(v) : +v.toPrecision(6));
        this.send({ k: 'w', e: this.enemies.slice(0, 120).map(e => {
          if (this.sentIds.has(e.id)) return [e.id, Math.round(e.x), Math.round(e.y), num(e.hp)];
          this.sentIds.add(e.id);
          return [e.id, e.type, Math.round(e.x), Math.round(e.y), num(e.hp), num(e.maxHp), e.r, e.color, e.boss ? e.name : 0, e.kind || 0];
        }), full, tm: +(this.slowWorldT || 0).toFixed(2),
          ...(this.map.ver ? { mp: [this.map.obstacles.filter(o => o.ttl).map(o => [o.x, o.y, o.w, o.h].map(Math.round)), this.map.hazards.filter(h => h.ttl).map(h => [Math.round(h.x), Math.round(h.y), Math.round(h.r), +Math.max(0, h.warn).toFixed(1)])] } : {}),
          eb: this.ebullets.slice(0, 200).map(b => [Math.round(b.x), Math.round(b.y), Math.round(b.vx), Math.round(b.vy), b.r, b.dmg, b.tru || 0]),
          bf: this.boss?.inf ? [this.boss.beam ? +this.boss.beam.a.toFixed(3) : null, this.boss.beam?.warn || 0, this.boss.beam?.fire || 0, this.boss.hole, this.boss.phase, this.boss.shieldT] : 0,
          wave: this.wave, score: this.score, kills: this.kills, xp: this.xpPool });
      }
    }
  }

  // 協力ゲストの命中（ラグ補正）：自分の画面で当たった弾を敵ごとにまとめてホストへ送る
  guestHit(e, b) {
    const me = this.local, m = (this.hitAgg ||= new Map());
    let a = m.get(e.id);
    if (!a) m.set(e.id, a = { d: 0, c: 0, fx: b.fx, aoe: b.aoe });
    a.d += b.dmg; if (b.crit) a.c = 1;
    if (b.crit || e.boss) this.texts.push({ x: e.x, y: e.y - e.r, text: this.fmt(b.dmg) + (b.crit ? '!' : ''), life: 0.6, color: b.crit ? '#ffe66d' : '#fff' });
    if (me?.st.leech && !this.infActive && me.alive) me.hp = Math.min(me.maxHp, me.hp + b.dmg * me.st.leech);
    // 雑魚は撃破を先読みして、すぐ倒れたように見せる（次の同期で正しい値に直る）
    if (!e.boss && !e.parent && !e.predicted && a.d >= e.hp) { e.predicted = true; this.evoKill(me, e); this.burst(e.x, e.y, e.color, 8, 160); }
  }

  flushHits(dt) {
    this.hitT = (this.hitT || 0) - dt;
    if (this.hitT > 0 || !(this.pendingHits?.length || this.hitAgg?.size)) return;
    this.hitT = 1 / 20;
    const h = [...(this.pendingHits || [])];
    for (const [id, a] of this.hitAgg || []) h.push([id, +Math.min(a.d, 1e300).toPrecision(6), a.c, 1, a.aoe || 0, a.fx?.bu || 0, a.fx?.fr || 0, a.fx?.sp || 0]);
    this.pendingHits = []; this.hitAgg?.clear();
    for (let i = 0; i < h.length; i += 150) this.send({ k: 'hit', id: this.local?.id, h: h.slice(i, i + 150) });
  }

  applyRemoteHit(p, row) {
    const [id, dmg, crit, bullet, aoe, bu, fr, sp] = row;
    const e = this.enemies.find(x => x.id === id);
    if (!e || !(dmg > 0)) return;
    this.damageEnemy(e, dmg, p.id, !!crit, !bullet);
    if (!bullet) return;
    if (aoe > 0) this.explode({ x: e.x, y: e.y, aoe, dmg, owner: p.id, color: p.color }, e);
    if (bu) { e.burn = Math.max(e.burn || 0, bu); e.burnT = 3; e.burnOwner = p.id; }
    if (fr) { e.slow = fr; e.slowT = 2; }
    if (sp) this.shrapnel(e, { dmg, owner: p.id }, sp * 2);
  }

  // 通常版の対戦：あり得ない弾（数・威力・速度）は無視する（インフィニティは無制限）
  saneVolley(V) {
    if (INFINITY || !DUEL_MODES.has(this.mode)) return true;
    const [, , , n, , back, side, dmg, sp] = V;
    return n >= 0 && n <= 400 && back <= 200 && side <= 200 && dmg >= 0 && dmg <= 1e7 && sp <= 1e5;
  }

  onNet(msg) {
    if (!this.running && msg.k !== 'over') return;
    const p = this.players.find(q => q.id === msg.id);
    if (msg.k === 'p' && p && p.ctrl === 'remote') {
      p.tx = msg.x; p.ty = msg.y; p.angle = msg.a; p.hp = msg.hp; p.maxHp = msg.m; p.level = msg.lv; if (msg.sh) p.shape = msg.sh;
      if (Array.isArray(msg.sx)) [p.st.chain, p.st.emp, p.st.execute] = msg.sx.map(v => +v || 0);
      if (typeof msg.ev === 'string') p.evo = Object.fromEntries(msg.ev.split(',').filter(Boolean).map(k => [k, true]));
      const wasAlive = p.alive; p.alive = !!msg.al;
      if (wasAlive && !p.alive) this.burst(p.x, p.y, p.color, 40, 300);
    } else if (msg.k === 'shot' && p && p.ctrl === 'remote' && Array.isArray(msg.b) && (INFINITY || !DUEL_MODES.has(this.mode) || msg.b.every(s => s[4] <= 1e7))) {
      for (const s of msg.b) this.bullets.push({ x: s[0], y: s[1], vx: s[2], vy: s[3], dmg: s[4], pierce: s[5], r: s[6], owner: p.id, color: p.color,
        kind: s[7] || 0, aoe: s[8] || 0, life: s[9] ? s[9] / 100 : 1.4, hitIds: [], fx: s[10] || null, bounce: s[10]?.bo || 0,
        visual: this.visualFor(p) });
    } else if (msg.k === 'vs' && p && p.ctrl === 'remote' && Array.isArray(msg.v)) {
      for (const V of msg.v) if (Array.isArray(V) && V.length >= 15 && this.saneVolley(V)) this.spawnVolley(V, p, false);
    } else if (msg.k === 'hit' && this.isHost && this.mode === 'online-coop' && Array.isArray(msg.h)) {
      if (p) for (const row of msg.h) if (Array.isArray(row)) this.applyRemoteHit(p, row);
    } else if (msg.k === 'sk' && p && p.ctrl === 'remote') {
      const s = Object.values(SKILLS).find(x => x.id === msg.s);
      if (s) this.startSkill(p, s.id, s.dur, INFINITY ? +msg.d || 0 : Math.min(+msg.d || 0, 1e7));
    } else if (msg.k === 'nova' && p && p.ctrl === 'remote') {
      this.rings.push({ x: msg.x, y: msg.y, r: 10, max: 260, color: p.color, life: 0.45 });
      this.applyNova(p.id, msg.x, msg.y, msg.d);
    } else if (msg.k === 'dead' && p && DUEL_MODES.has(this.mode)) {
      p.alive = false; p.hp = 0;
      this.checkRound();
    } else if (msg.k === 'need-sync' && this.duel && this.isHost) {
      // 再読み込みから戻った人へ、いまの得点とラウンドを教える
      this.send({ k: 'sync', to: msg.id, r: this.duel.round, s: this.duel.scores });
    } else if (msg.k === 'sync' && this.duel && msg.to === this.selfId) {
      const me = this.local;
      if (msg.r !== this.duel.round && me) { me.alive = true; me.hp = me.maxHp; me.spectator = false; }
      this.duel.round = msg.r; this.duel.scores = { ...msg.s };
    } else if (msg.k === 'round' && this.duel && !this.isHost && msg.r === this.duel.round) {
      this.applyRound(msg.w);
    } else if (msg.k === 'w' && this.isGuest) {
      const map = new Map(this.enemies.map(e => [e.id, e]));
      const next = [];
      let boss = null;
      for (const row of msg.e) {
        if (row.length === 4) {
          const e = map.get(row[0]); if (!e) continue;
          if (row[3] < e.hp) e.flash = 0.08;
          e.predicted = false;
          Object.assign(e, { tx: row[1], ty: row[2], hp: row[3] }); if (e.boss) boss = e; next.push(e); continue;
        }
        const [id, type, x, y, hp, maxHp, r, color, bossName, kind] = row;
        let e = map.get(id);
        if (!e) e = { id, type, x, y, r, color, flash: 0, t: 0 };
        if (e.hp !== undefined && hp < e.hp) e.flash = 0.08;
        Object.assign(e, { tx: x, ty: y, hp, maxHp, r, color, boss: !!bossName, name: bossName || undefined, kind: kind || undefined });
        if (bossName) boss = e;
        next.push(e);
      }
      for (const e of this.enemies) if (!next.some(n => n.id === e.id)) this.burst(e.x, e.y, e.color, 12, 200);
      this.enemies = next; this.boss = boss;
      if (boss) boss.locked = next.some(o => o.type === 'turret' || o.type === 'twin');
      this.slowWorldT = msg.tm || 0;
      if (Array.isArray(msg.mp)) {
        // ボスが変えた地形
        const m = this.map, key = JSON.stringify(msg.mp);
        if (key !== this.mapKey) {
          this.mapKey = key; this.clearTerrain();
          m.obstacles.push(...msg.mp[0].map(([x, y, w, h]) => ({ x, y, w, h, ttl: 30 })));
          m.hazards.push(...msg.mp[1].map(([x, y, r, warn]) => ({ x, y, r, warn, ttl: 30 })));
        }
      }
      this.ebullets = msg.eb.map(([x, y, vx, vy, r, dmg, tru]) => ({ x, y, vx, vy, r, dmg, life: 1, tru: tru || 0 }));
      if (boss && Array.isArray(msg.bf)) {
        const [a, warn, fire, hole, phase, shieldT] = msg.bf;
        Object.assign(boss, { inf: true, beam: a == null ? null : { a, warn, fire }, hole, phase, shieldT });
      }
      if (msg.wave !== this.wave) { this.wave = msg.wave; this.banner(`WAVE ${msg.wave}`); const me = this.local; if (me && !me.alive) this.revive(me); }
      this.score = msg.score; this.kills = msg.kills; this.xpPool = msg.xp;
    } else if (msg.k === 'over' && this.isGuest) {
      this.over = true; this.running = false;
      this.result = { win: false, title: msg.title, sub: msg.sub, mode: this.mode };
      sfx('lose');
      this.hooks.onOver?.(this.result);
    }
  }

  playerLeft(id) {
    const i = this.players.findIndex(p => p.id === id);
    if (i < 0) return;
    const [p] = this.players.splice(i, 1);
    this.burst(p.x, p.y, p.color, 30, 250);
    if (this.duel) delete this.duel.scores[p.id];
    if (this.mode === 'online-duel' && this.running) {
      // 1人（1チーム）だけ残ったら勝利。それ以外は続行
      if (this.players.length <= 1 || (this.teams && new Set(this.players.map(q => q.team)).size < 2)) { this.duel.pause = 99; this.finish(true); }
      else this.checkRound();
    }
  }
}
