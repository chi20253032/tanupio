// 2D キャンバスへの描画（カメラ・敵・弾・ミニマップ）
import { W, H, VIEW } from './data.js?v=6.0.0';
import { rand, clamp } from './shared.js?v=6.0.0';
import { BEAM_LEN, BEAM_W } from './skills.js?v=6.0.0';

export class RenderMixin {
  // ---------- 描画 ----------
  resize() {
    const q = this.settings.quality;
    const dpr = Math.min(window.devicePixelRatio || 1, q === 'high' ? 2 : q === 'low' ? 1 : 1.5);
    this.r3d?.resize();
    const c = this.canvas;
    c.width = Math.floor(c.clientWidth * dpr); c.height = Math.floor(c.clientHeight * dpr);
    // スマホなど小さい画面では少しズームイン
    const view = clamp(Math.min(c.clientWidth, c.clientHeight) * 1.6, 640, VIEW);
    this.scale = Math.min(c.width, c.height) / view;
    this.dpr = dpr;
    this.updateCamera(0, true);
  }

  // 観戦：倒れている間は生きている味方・相手を追う（タップで切替）
  spectateTarget() {
    const alive = this.players.filter(p => p.alive && p !== this.local);
    return alive.find(p => p.id === this.spectateId) || alive[0] || null;
  }
  nextSpectate() {
    const alive = this.players.filter(p => p.alive && p !== this.local);
    if (!alive.length) return;
    const i = alive.findIndex(p => p.id === this.spectateTarget()?.id);
    this.spectateId = alive[(i + 1) % alive.length].id;
  }

  // カメラ：自分（観戦時は先頭のプレイヤー）を中心に追従
  updateCamera(dt, snap = false) {
    const c = this.canvas;
    const f = (this.local?.alive ? this.local : this.spectateTarget() || this.local || this.players[0]) || { x: W / 2, y: H / 2 };
    if (this.camX === undefined || snap) { this.camX = f.x; this.camY = f.y; }
    const k = snap ? 1 : Math.min(1, dt * 8);
    this.camX += (f.x - this.camX) * k; this.camY += (f.y - this.camY) * k;
    const vw = c.width / this.scale, vh = c.height / this.scale;
    this.camX = vw >= W ? W / 2 : clamp(this.camX, vw / 2, W - vw / 2);
    this.camY = vh >= H ? H / 2 : clamp(this.camY, vh / 2, H - vh / 2);
    this.ox = c.width / 2 - this.camX * this.scale;
    this.oy = c.height / 2 - this.camY * this.scale;
  }

  toWorld(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const x = (clientX - rect.left) * this.dpr, y = (clientY - rect.top) * this.dpr;
    return { x: (x - this.ox) / this.scale, y: (y - this.oy) / this.scale };
  }

  render() {
    const c = this.ctx, cv = this.canvas;
    if (!this.scale) this.resize();
    const now = performance.now();
    const ft = now - (this.lastRender || now);
    // 処理落ちが2秒続いたら自動で低負荷モードへ（設定でOFF可）
    if (this.running && !this.paused && ft > 0 && ft < 500) {
      this.perfEma = this.perfEma * 0.95 + ft * 0.05;
      this.slowT = this.perfEma > 34 ? (this.slowT || 0) + ft / 1000 : 0;
      if (this.slowT > 2 && this.settings.autoLow !== false && this.settings.quality !== 'low') {
        this.settings.quality = 'low'; this.slowT = 0; this.resize();
        this.banner('処理が重いため低負荷モードにしました'); this.hooks.onAutoLow?.();
      }
    }
    this.updateCamera(Math.min(0.05, ft / 1000));
    this.lastRender = now;
    c.setTransform(1, 0, 0, 1, 0, 0);
    if (this.r3d && this.settings.graphics3D) {
      // 3D 表示中は 2D キャンバスは透明にしてミニマップ等だけ重ねる
      c.clearRect(0, 0, cv.width, cv.height);
      this.r3d.render(this);
      this.drawOffscreen(c);
      if (this.running || this.over) this.drawMinimap(c);
      return;
    }
    c.fillStyle = '#05060f'; c.fillRect(0, 0, cv.width, cv.height);
    const sx = this.shake ? rand(-this.shake, this.shake) : 0, sy = this.shake ? rand(-this.shake, this.shake) : 0;
    c.setTransform(this.scale, 0, 0, this.scale, this.ox + sx * this.scale, this.oy + sy * this.scale);

    // 背景
    c.fillStyle = '#080a1c'; c.fillRect(0, 0, W, H);
    c.strokeStyle = 'rgba(76,201,240,0.07)'; c.lineWidth = 1;
    c.beginPath();
    const off = (this.time * 20) % 80;
    for (let x = -off; x <= W; x += 80) { c.moveTo(x, 0); c.lineTo(x, H); }
    for (let y = -off; y <= H; y += 80) { c.moveTo(0, y); c.lineTo(W, y); }
    c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.5)';
    for (const s of this.stars) c.fillRect(s.x, s.y, s.s, s.s);
    c.strokeStyle = this.duel ? 'rgba(255,92,205,0.6)' : 'rgba(76,201,240,0.5)'; c.lineWidth = 3;
    c.strokeRect(1.5, 1.5, W - 3, H - 3);
    if (this.slowWorldT > 0) { c.fillStyle = 'rgba(76,201,240,.07)'; c.fillRect(0, 0, W, H); }
    for (const h of this.map.hazards) {
      if (h.warn > 0) { // 出現予告
        c.strokeStyle = `rgba(255,179,92,${0.5 + Math.sin(this.time * 20) * 0.4})`; c.lineWidth = 4; c.setLineDash([14, 10]);
        c.beginPath(); c.arc(h.x, h.y, h.r, 0, Math.PI * 2); c.stroke(); c.setLineDash([]); continue;
      }
      c.fillStyle = `rgba(255,42,109,${0.12 + Math.sin(this.time * 3) * 0.05})`; c.strokeStyle = 'rgba(255,42,109,.6)'; c.lineWidth = 2;
      c.setLineDash([10, 10]); c.beginPath(); c.arc(h.x, h.y, h.r, 0, Math.PI * 2); c.fill(); c.stroke(); c.setLineDash([]);
    }
    for (const h of this.map.heal) {
      c.fillStyle = `rgba(124,255,178,${0.12 + Math.sin(this.time * 2) * 0.04})`; c.strokeStyle = 'rgba(124,255,178,.6)'; c.lineWidth = 2;
      c.beginPath(); c.arc(h.x, h.y, h.r, 0, Math.PI * 2); c.fill(); c.stroke();
    }
    for (const o of this.map.obstacles) {
      c.fillStyle = '#121838'; c.fillRect(o.x, o.y, o.w, o.h);
      c.strokeStyle = o.ttl ? 'rgba(255,179,92,.9)' : 'rgba(160,196,255,.75)'; c.lineWidth = 2; c.strokeRect(o.x + 1, o.y + 1, o.w - 2, o.h - 2);
    }
    if (this.duel) { c.setLineDash([12, 14]); c.beginPath(); if (W >= H) { c.moveTo(W / 2, 0); c.lineTo(W / 2, H); } else { c.moveTo(0, H / 2); c.lineTo(W, H / 2); } c.strokeStyle = 'rgba(255,92,205,0.15)'; c.stroke(); c.setLineDash([]); }

    c.globalCompositeOperation = 'lighter';
    for (const g of this.gems) {
      const pulse = 1 + Math.sin(g.t * 8) * 0.2;
      c.fillStyle = g.v >= 3 ? '#ffe66d' : '#80ff72';
      c.beginPath(); c.moveTo(g.x, g.y - 6 * pulse); c.lineTo(g.x + 5, g.y); c.lineTo(g.x, g.y + 6 * pulse); c.lineTo(g.x - 5, g.y); c.fill();
    }
    for (const q of this.parts) { c.globalAlpha = Math.max(0, q.life / q.max); c.fillStyle = q.color;
      if (q.shard === undefined) { c.fillRect(q.x - q.size / 2, q.y - q.size / 2, q.size, q.size); continue; }
      // 破片：回転する三角形
      const a = q.shard + q.life * 9, s = q.size;
      c.beginPath(); c.moveTo(q.x + Math.cos(a) * s, q.y + Math.sin(a) * s); c.lineTo(q.x + Math.cos(a + 2.4) * s, q.y + Math.sin(a + 2.4) * s); c.lineTo(q.x + Math.cos(a - 2.4) * s, q.y + Math.sin(a - 2.4) * s); c.fill();
    }
    c.globalAlpha = 1;
    c.strokeStyle = '#b8f2ff'; c.lineWidth = 3;
    for (const z of this.zaps) {
      c.globalAlpha = z.life / 0.15; c.beginPath(); c.moveTo(z.x1, z.y1);
      c.lineTo((z.x1 + z.x2) / 2 + rand(-12, 12), (z.y1 + z.y2) / 2 + rand(-12, 12)); c.lineTo(z.x2, z.y2); c.stroke();
    }
    for (const r of this.rings) { c.globalAlpha = clamp(r.life / 0.45, 0, 1); c.strokeStyle = r.color; c.lineWidth = 6; c.beginPath(); c.arc(r.x, r.y, r.r, 0, Math.PI * 2); c.stroke(); }
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';

    for (const e of this.enemies) this.drawEnemy(c, e);
    for (const e of this.enemies) if (e.inf) this.drawInfFx(c, e);
    for (const k of this.decoys) { c.globalAlpha = 0.5; c.strokeStyle = k.color; c.lineWidth = 3; c.beginPath(); c.arc(k.x, k.y, 16, 0, Math.PI * 2); c.stroke(); c.globalAlpha = 1; }
    for (const p of this.players) { this.drawSkill(c, p); this.drawPlayer(c, p); }

    c.globalCompositeOperation = 'lighter';
    // 弾は色ごとにまとめて1回で描く（数万発でも軽く）。表示の太さだけは画面が埋まらない程度に抑える
    const many = this.bullets.length > 800, byColor = new Map();
    for (const b of this.bullets) { let a = byColor.get(b.color); if (!a) byColor.set(b.color, a = []); a.push(b); }
    c.lineCap = 'round';
    for (const [color, list] of byColor) {
      c.strokeStyle = color; c.fillStyle = color;
      if (many) {
        for (const b of list) { const s = Math.min(b.r * 1.6, 24); c.fillRect(b.x - s / 2, b.y - s / 2, s, s); }
        continue;
      }
      for (const b of list) {
        if (b.kind === 1) {
          const a = Math.atan2(b.vy, b.vx);
          c.save(); c.translate(b.x, b.y); c.rotate(a); c.beginPath(); c.moveTo(10, 0); c.lineTo(-7, -5); c.lineTo(-7, 5); c.fill(); c.restore();
          continue;
        }
        const sp = Math.hypot(b.vx, b.vy) || 1, len = Math.min(sp * (b.kind === 2 ? 0.035 : b.kind === 3 ? 0.04 : 0.02), 160);
        c.lineWidth = Math.min(b.r * (b.kind === 3 ? 2.2 : 1.6), 40);
        c.beginPath(); c.moveTo(b.x, b.y); c.lineTo(b.x - b.vx / sp * len, b.y - b.vy / sp * len); c.stroke();
      }
    }
    for (const b of this.ebullets) {
      c.fillStyle = b.mine ? (Math.floor(this.time * 6) % 2 ? '#ff6b35' : '#ffd23f') : '#ff2a6d'; c.beginPath(); c.arc(b.x, b.y, b.r + 3, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#ffd6e0'; c.beginPath(); c.arc(b.x, b.y, b.r * 0.55, 0, Math.PI * 2); c.fill();
    }
    c.globalCompositeOperation = 'source-over';

    c.font = 'bold 18px system-ui, sans-serif'; c.textAlign = 'center';
    for (const t of this.texts) { c.globalAlpha = Math.min(1, t.life * 2); c.fillStyle = t.color; c.fillText(t.text, t.x, t.y); }
    c.globalAlpha = 1;
    this.drawOffscreen(c);
    if (this.running || this.over) this.drawMinimap(c);
  }

  // ミニマップ（右上）：マップ全体の位置関係
  drawMinimap(c) {
    const cv = this.canvas, d = this.dpr;
    const mw = Math.min(180, cv.width / d * 0.3) * d, mh = mw * H / W;
    const x0 = cv.width - mw - 12 * d, y0 = 58 * d, k = mw / W;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = 'rgba(5,6,15,.7)'; c.fillRect(x0, y0, mw, mh);
    c.strokeStyle = 'rgba(76,201,240,.5)'; c.lineWidth = d; c.strokeRect(x0, y0, mw, mh);
    c.fillStyle = 'rgba(160,196,255,.45)';
    for (const o of this.map.obstacles) c.fillRect(x0 + o.x * k, y0 + o.y * k, o.w * k, o.h * k);
    c.fillStyle = 'rgba(255,42,109,.3)';
    for (const h of this.map.hazards) { c.beginPath(); c.arc(x0 + h.x * k, y0 + h.y * k, h.r * k, 0, Math.PI * 2); c.fill(); }
    const vw = cv.width / this.scale, vh = cv.height / this.scale;
    c.strokeStyle = 'rgba(255,255,255,.35)';
    c.strokeRect(x0 + (this.camX - vw / 2) * k, y0 + (this.camY - vh / 2) * k, vw * k, vh * k);
    for (const e of this.enemies) {
      c.fillStyle = e.boss ? '#ff2a6d' : e.color;
      const s = (e.boss ? 5 : 1.6) * d;
      c.fillRect(x0 + e.x * k - s / 2, y0 + e.y * k - s / 2, s, s);
    }
    for (const p of this.players) {
      if (!p.alive) continue;
      c.fillStyle = p.color;
      c.beginPath(); c.arc(x0 + p.x * k, y0 + p.y * k, (p === this.local ? 3.5 : 2.5) * d, 0, Math.PI * 2); c.fill();
    }
  }

  // 画面外のボスの方向を矢印で示す
  drawOffscreen(c) {
    if (!this.boss) return;
    const cv = this.canvas, b = this.boss;
    const sx = b.x * this.scale + this.ox, sy = b.y * this.scale + this.oy;
    if (sx > 0 && sy > 0 && sx < cv.width && sy < cv.height) return;
    const cx = cv.width / 2, cy = cv.height / 2, a = Math.atan2(sy - cy, sx - cx);
    const m = 40 * this.dpr;
    const t = Math.min((cv.width / 2 - m) / Math.abs(Math.cos(a) || 1e-6), (cv.height / 2 - m) / Math.abs(Math.sin(a) || 1e-6));
    c.setTransform(1, 0, 0, 1, cx + Math.cos(a) * t, cy + Math.sin(a) * t);
    c.rotate(a);
    const s = 14 * this.dpr;
    c.fillStyle = '#ff2a6d'; c.globalAlpha = 0.6 + Math.sin(this.time * 8) * 0.3;
    c.beginPath(); c.moveTo(s, 0); c.lineTo(-s, -s * 0.8); c.lineTo(-s, s * 0.8); c.fill();
    c.globalAlpha = 1;
  }

  // 必殺技の見た目（レーザー・盾・分身）
  drawSkill(c, p) {
    if (!(p.skT > 0) || !p.alive) return;
    if (p.skId === 'beam') {
      const x2 = p.x + Math.cos(p.angle) * BEAM_LEN, y2 = p.y + Math.sin(p.angle) * BEAM_LEN;
      c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
      for (const [w, col, al] of [[BEAM_W * 2, p.color, 0.35], [BEAM_W, p.color, 0.7], [BEAM_W * 0.4, '#ffffff', 0.95]]) {
        c.globalAlpha = al; c.strokeStyle = col; c.lineWidth = w * (0.92 + Math.sin(this.time * 40) * 0.08);
        c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(x2, y2); c.stroke();
      }
      c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    } else if (p.skId === 'bastion') {
      c.strokeStyle = p.color; c.fillStyle = 'rgba(255,255,255,.06)'; c.lineWidth = 4;
      c.beginPath(); for (let k = 0; k <= 6; k++) { const a = k / 6 * Math.PI * 2 + this.time; c.lineTo(p.x + Math.cos(a) * 140, p.y + Math.sin(a) * 140); }
      c.fill(); c.stroke();
    } else if (p.skId === 'clone') {
      for (const q of this.clonePos(p)) {
        c.save(); c.translate(q.x, q.y); c.rotate(p.angle); c.globalAlpha = 0.5; c.fillStyle = p.color;
        c.beginPath(); c.moveTo(22, 0); c.lineTo(-14, -14); c.lineTo(-7, 0); c.lineTo(-14, 14); c.closePath(); c.fill(); c.restore();
      }
      c.globalAlpha = 1;
    }
  }

  drawPlayer(c, p) {
    if (!p.alive) {
      c.globalAlpha = 0.35; c.strokeStyle = p.color; c.setLineDash([4, 6]);
      c.beginPath(); c.arc(p.x, p.y, p.r, 0, Math.PI * 2); c.stroke(); c.setLineDash([]); c.globalAlpha = 1;
      return;
    }
    if (p.inv > 0 && Math.floor(this.time * 20) % 2) c.globalAlpha = 0.4;
    c.save(); c.translate(p.x, p.y); c.rotate(p.angle);
    c.shadowColor = p.color; c.shadowBlur = this.settings.quality === 'low' ? 0 : 18;
    c.fillStyle = p.color;
    c.beginPath();
    if (p.shape === 'dart') { c.moveTo(26, 0); c.lineTo(-12, -9); c.lineTo(-4, 0); c.lineTo(-12, 9); }
    else if (p.shape === 'wide') { c.moveTo(20, 0); c.lineTo(4, -18); c.lineTo(-14, -18); c.lineTo(-8, 0); c.lineTo(-14, 18); c.lineTo(4, 18); }
    else if (p.shape === 'star') { for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2, rr = k % 2 ? 8 : 20; c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } }
    else { c.moveTo(22, 0); c.lineTo(-14, -14); c.lineTo(-7, 0); c.lineTo(-14, 14); }
    c.closePath(); c.fill();
    c.shadowBlur = 0;
    c.fillStyle = '#fff'; c.beginPath(); c.arc(2, 0, 4, 0, Math.PI * 2); c.fill();
    c.restore();
    if (p.lock && p.ctrl === 'local') { c.strokeStyle = 'rgba(255,230,109,.8)'; c.lineWidth = 2; c.beginPath(); c.arc(p.lock.x, p.lock.y, p.lock.r + 10, 0, Math.PI * 2); c.stroke(); }
    if (p.st.orbit) {
      const n = p.st.orbit, R = p.evo.saturn ? 110 : 70, s = p.evo.saturn ? 11 : 7;
      c.fillStyle = p.color;
      for (let k = 0; k < n; k++) { const a = p.orbA + k / n * Math.PI * 2; c.beginPath(); c.arc(p.x + Math.cos(a) * R, p.y + Math.sin(a) * R, s, 0, Math.PI * 2); c.fill(); }
    }
    if (p.st.drone) { const k = (this.time * 2) % (Math.PI * 2); c.fillStyle = '#fff'; c.fillRect(p.x + Math.cos(k) * 34 - 4, p.y + Math.sin(k) * 34 - 4, 8, 8); }
    if (p.shield > 0) { c.strokeStyle = 'rgba(101,244,255,.7)'; c.lineWidth = 2; c.beginPath(); c.arc(p.x, p.y, p.r + 8, 0, Math.PI * 2); c.stroke(); }
    c.globalAlpha = 1;
    if (this.players.length > 1 || p.ctrl !== 'local') {
      c.font = '12px system-ui, sans-serif'; c.textAlign = 'center'; c.fillStyle = p.color;
      c.fillText(p.name, p.x, p.y - 30);
      c.fillStyle = 'rgba(255,255,255,.15)'; c.fillRect(p.x - 20, p.y + 24, 40, 4);
      c.fillStyle = p.color; c.fillRect(p.x - 20, p.y + 24, 40 * Math.max(0, p.hp / p.maxHp), 4);
    }
  }

  // ∞ボス：ビーム（予告線→本体）とブラックホール
  drawInfFx(c, e) {
    const t = this.time;
    if (e.hole > 0) {
      c.strokeStyle = 'rgba(183,138,255,.55)'; c.lineWidth = 3;
      for (let k = 0; k < 4; k++) { const rr = ((t * 260 + k * 160) % 640) ; c.beginPath(); c.arc(e.x, e.y, 700 - rr, 0, Math.PI * 2); c.stroke(); }
    }
    if (e.beam) {
      const b = e.beam, L = 4000, x2 = e.x + Math.cos(b.a) * L, y2 = e.y + Math.sin(b.a) * L;
      c.lineCap = 'butt';
      if (b.warn > 0) { c.strokeStyle = `rgba(255,42,109,${0.35 + Math.sin(t * 30) * 0.25})`; c.lineWidth = 4; c.setLineDash([18, 12]); }
      else { c.strokeStyle = 'rgba(255,230,109,.85)'; c.lineWidth = 68; c.shadowColor = '#ffe66d'; c.shadowBlur = 30; }
      c.beginPath(); c.moveTo(e.x, e.y); c.lineTo(x2, y2); c.stroke();
      if (b.warn <= 0) { c.strokeStyle = '#fff'; c.lineWidth = 18; c.beginPath(); c.moveTo(e.x, e.y); c.lineTo(x2, y2); c.stroke(); }
      c.setLineDash([]); c.shadowBlur = 0;
    }
    if (e.shieldT > 0) { c.strokeStyle = 'rgba(255,255,255,.8)'; c.lineWidth = 4; c.beginPath(); c.arc(e.x, e.y, e.r + 16, 0, Math.PI * 2); c.stroke(); }
    c.fillStyle = '#05060f'; c.font = `bold ${Math.round(e.r * 0.9)}px system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('∞', e.x, e.y + 2); c.textBaseline = 'alphabetic';
  }

  drawEnemy(c, e) {
    c.save(); c.translate(e.x, e.y);
    const col = e.flash > 0 ? '#ffffff' : e.color;
    c.strokeStyle = col; c.fillStyle = col + '33'; c.lineWidth = e.boss ? 4 : 2.5;
    c.shadowColor = e.color; c.shadowBlur = this.settings.quality === 'low' ? 0 : e.boss ? 30 : 12;
    c.beginPath();
    const t = e.t || 0;
    if (e.boss) {
      const n = 8;
      for (let k = 0; k <= n * 2; k++) { const a = k / (n * 2) * Math.PI * 2 + t * 0.6, rr = k % 2 ? e.r * 0.72 : e.r; c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
      c.fill(); c.stroke();
      c.beginPath(); c.arc(0, 0, e.r * 0.35 + Math.sin(t * 5) * 3, 0, Math.PI * 2); c.fillStyle = col; c.fill();
      if (e.locked) { c.strokeStyle = '#7ae7ff'; c.lineWidth = 3; c.setLineDash([10, 8]); c.beginPath(); c.arc(0, 0, e.r + 14, 0, Math.PI * 2); c.stroke(); c.setLineDash([]); }
      else if (e.vulnT > 0) { c.strokeStyle = '#ffe66d'; c.lineWidth = 5; c.beginPath(); c.arc(0, 0, e.r + 10 + Math.sin(t * 14) * 5, 0, Math.PI * 2); c.stroke(); }
    } else if (e.type === 'turret') {
      for (let k = 0; k <= 6; k++) { const a = k / 6 * Math.PI * 2 + t; c.lineTo(Math.cos(a) * e.r, Math.sin(a) * e.r); }
      c.fill(); c.stroke(); c.beginPath(); c.arc(0, 0, e.r * 0.4, 0, Math.PI * 2); c.fillStyle = col; c.fill();
    } else if (e.type === 'twin') {
      for (let k = 0; k <= 10; k++) { const a = k / 10 * Math.PI * 2 - t, rr = k % 2 ? e.r * 0.65 : e.r; c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
      c.fill(); c.stroke();
    } else if (e.type === 'dummy') {
      for (const k of [1, 0.62, 0.25]) { c.beginPath(); c.arc(0, 0, e.r * k, 0, Math.PI * 2); c.stroke(); }
    } else if (e.type === 'runner') {
      c.rotate(t * 8); c.moveTo(e.r, 0); c.lineTo(-e.r, e.r * 0.8); c.lineTo(-e.r, -e.r * 0.8); c.closePath(); c.fill(); c.stroke();
    } else if (e.type === 'tank') {
      c.rotate(t * 0.5); c.rect(-e.r, -e.r, e.r * 2, e.r * 2); c.fill(); c.stroke();
    } else if (e.type === 'sniper') {
      for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; c.lineTo(Math.cos(a) * e.r, Math.sin(a) * e.r); }
      c.closePath(); c.fill(); c.stroke(); c.beginPath(); c.arc(0, 0, 3, 0, Math.PI * 2); c.fillStyle = col; c.fill();
    } else if (e.type === 'artillery') {
      c.rotate(Math.atan2(this.camY - e.y, this.camX - e.x));
      c.moveTo(e.r, 0); c.lineTo(-e.r * 0.8, e.r); c.lineTo(-e.r * 0.4, 0); c.lineTo(-e.r * 0.8, -e.r); c.closePath(); c.fill(); c.stroke();
      c.beginPath(); c.arc(0, 0, e.r * 0.35, 0, Math.PI * 2); c.stroke();
    } else if (e.type === 'phase-stalker') {
      c.globalAlpha = 0.55 + Math.sin(t * 9) * 0.35;
      c.moveTo(0, -e.r * 1.3); c.lineTo(e.r, 0); c.lineTo(0, e.r * 1.3); c.lineTo(-e.r, 0); c.closePath(); c.fill(); c.stroke();
      c.globalAlpha = 1;
    } else if (e.type === 'bomber') {
      const f = e.fuse > 0 && Math.floor(t * 20) % 2;
      c.arc(0, 0, e.r, 0, Math.PI * 2); c.fillStyle = f ? '#fff' : col + '55'; c.fill(); c.stroke();
      c.beginPath(); c.moveTo(-e.r * 0.5, 0); c.lineTo(e.r * 0.5, 0); c.moveTo(0, -e.r * 0.5); c.lineTo(0, e.r * 0.5); c.stroke();
    } else if (e.type === 'healer') {
      c.rect(-e.r * 0.35, -e.r, e.r * 0.7, e.r * 2); c.rect(-e.r, -e.r * 0.35, e.r * 2, e.r * 0.7); c.fill(); c.stroke();
    } else if (e.type === 'swarm') {
      c.rotate(Math.atan2(this.camY - e.y, this.camX - e.x)); c.moveTo(e.r * 1.3, 0); c.lineTo(-e.r, e.r); c.lineTo(-e.r, -e.r); c.closePath(); c.fill(); c.stroke();
    } else if (e.type === 'minion') {
      c.rotate(t);
      for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2, rr = k % 2 ? e.r * 0.5 : e.r * 1.1; c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
      c.closePath(); c.fill(); c.stroke();
    } else if (e.type === 'splitter') {
      c.rotate(t * 2); for (let k = 0; k < 4; k++) { const a = k / 4 * Math.PI * 2; c.lineTo(Math.cos(a) * e.r, Math.sin(a) * e.r); }
      c.closePath(); c.fill(); c.stroke();
    } else {
      c.arc(0, 0, e.r, 0, Math.PI * 2); c.fill(); c.stroke();
    }
    c.restore();
    if (e.frzT > 0) { c.fillStyle = 'rgba(168,240,255,.4)'; c.beginPath(); c.arc(e.x, e.y, e.r + 4, 0, Math.PI * 2); c.fill(); }
    if (!e.boss && e.hp < e.maxHp) {
      c.fillStyle = 'rgba(255,255,255,.15)'; c.fillRect(e.x - e.r, e.y - e.r - 8, e.r * 2, 3);
      c.fillStyle = e.color; c.fillRect(e.x - e.r, e.y - e.r - 8, e.r * 2 * Math.max(0, e.hp / e.maxHp), 3);
    }
  }
}
