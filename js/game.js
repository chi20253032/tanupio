// ゲーム本体：シミュレーションと描画
import { W, H, VIEW, SEASONS, RUSH_BOSSES, ENEMIES, UPGRADES, STAGES, HIDDEN_BOSS, PLAYER_COLORS } from './data.js?v=2.2.0';
import { sfx } from './audio.js?v=2.2.0';
import { aiControl } from './ai.js?v=2.2.0';

const rand = (a, b) => a + Math.random() * (b - a);
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const d2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

export const MODE_NAMES = {
  survival: 'SURVIVAL', 'boss-rush': 'BOSS RUSH', seasonal: 'SEASONAL RAID', story: 'STORY', demo: 'AI DEMO', 'ai-coop': 'AI CO-OP',
  'ai-versus': 'AI VERSUS', 'online-coop': 'ONLINE CO-OP', 'online-duel': 'ONLINE DUEL',
};
const DUEL_MODES = new Set(['ai-versus', 'online-duel']);
// セーブ（チェックポイント）対象のモード
export const SAVE_MODES = new Set(['survival', 'story', 'seasonal', 'boss-rush', 'ai-coop']);
const ROUNDS_TO_WIN = 3;

let uid = 1;

function makePlayer({ id, name, ctrl, color, x, y }) {
  return {
    id, name, ctrl, color, x, y, vx: 0, vy: 0, r: 16, angle: 0,
    hp: 100, maxHp: 100, alive: true, inv: 0, fireCd: 0, dashCd: 0, dashT: 0, novaCd: 0, shield: 0, supportCd: 3,
    level: 1, xp: 0, xpNext: 5, ups: {},
    st: { dmg: 10, rate: 6, multi: 1, pierce: 0, speed: 260, regen: 0, magnet: 90, dashCd: 1.6, crit: 0.05,
          bspeed: 720, bsize: 1, novaCd: 9, novaDmg: 60, auto: false,
          chain: 0, phase: 0, emp: 0, vamp: 0, aiSupport: 0 },
    // リモート補間用
    tx: x, ty: y,
  };
}

export class Game {
  constructor(canvas, hooks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.hooks = hooks;
    this.input = { mx: 0, my: 0, ax: W / 2, ay: H / 2, firing: false, dash: false, nova: false, aimStick: false };
    this.running = false;
    this.paused = false;
    this.shake = 0;
    // 設定：auto-aim（向いている方向の敵をロック）、描画品質、3D表示
    this.settings = { autoAim: false, quality: 'balanced', graphics3D: false };
    this.r3d = null;
    this.stars = Array.from({ length: 90 }, () => ({ x: Math.random() * W, y: Math.random() * H, s: Math.random() * 1.6 + 0.3 }));
    this.reset();
  }

  reset() {
    this.players = []; this.enemies = []; this.bullets = []; this.ebullets = [];
    this.gems = []; this.parts = []; this.texts = []; this.rings = [];
    this.score = 0; this.kills = 0; this.time = 0; this.wave = 0;
    this.spawnLeft = 0; this.spawnTimer = 0; this.waveDelay = 0;
    this.stageKills = 0; this.bossSpawned = false; this.boss = null; this.hiddenBossDone = false;
    this.pendingLevels = 0; this.over = false; this.result = null;
    this.duel = null; this.net = null; this.isHost = true; this.xpPool = 0; this.xpSeen = 0;
    this.netTimer = 0; this.snapTimer = 0;
    this.zaps = []; this.rushCount = 0; this.rushDelay = 0;
  }

  // ---------- 開始 ----------
  start(mode, opts = {}) {
    this.reset();
    this.gen = (this.gen || 0) + 1;
    this.mode = mode;
    this.stageIndex = opts.stage || 0;
    this.stage = mode === 'story' ? STAGES[this.stageIndex] : null;
    this.season = mode === 'seasonal' ? (SEASONS.find(s => s.id === opts.season) || SEASONS[0]) : null;
    this.net = opts.net || null;
    this.isHost = opts.isHost !== false;
    this.selfId = opts.selfId || 'local';
    this.stars = Array.from({ length: 500 }, () => ({ x: Math.random() * W, y: Math.random() * H, s: Math.random() * 1.6 + 0.3 }));
    this.resize();

    if (mode === 'online-coop' || mode === 'online-duel') {
      const roster = opts.roster;
      roster.forEach((r, i) => {
        const p = makePlayer({ id: r.id, name: r.name, ctrl: r.id === this.selfId ? 'local' : 'remote', color: PLAYER_COLORS[i % 10], x: 0, y: 0 });
        this.players.push(p);
      });
    } else if (mode === 'demo') {
      this.players.push(makePlayer({ id: 'ai1', name: 'NEON-AI', ctrl: 'ai', color: PLAYER_COLORS[0], x: 0, y: 0 }));
    } else {
      this.players.push(makePlayer({ id: 'local', name: 'YOU', ctrl: 'local', color: PLAYER_COLORS[0], x: 0, y: 0 }));
      if (mode === 'ai-coop') this.players.push(makePlayer({ id: 'ai1', name: 'PARTNER AI', ctrl: 'ai', color: PLAYER_COLORS[2], x: 0, y: 0 }));
      if (mode === 'ai-versus') this.players.push(makePlayer({ id: 'ai1', name: 'RIVAL AI', ctrl: 'ai', color: PLAYER_COLORS[3], x: 0, y: 0 }));
    }
    this.placePlayers();
    if (DUEL_MODES.has(mode)) {
      this.duel = { scores: Object.fromEntries(this.players.map(p => [p.id, 0])), pause: 1.2, round: 1 };
      this.banner('ROUND 1');
    } else if (mode === 'story') {
      this.banner(`STAGE ${this.stageIndex + 1}: ${this.stage.name}`);
    } else if (mode === 'boss-rush') {
      this.rushDelay = 1.5;
      this.banner('BOSS RUSH · SURVIVE THE GAUNTLET');
    } else {
      this.nextWave();
    }
    this.local = this.players.find(p => p.ctrl === 'local') || null;
    this.running = true;
    this.paused = false;
  }

  placePlayers() {
    const n = this.players.length;
    this.players.forEach((p, i) => {
      if (DUEL_MODES.has(this.mode)) {
        p.x = W / 2 + (i === 0 ? -360 : 360); p.y = H / 2; p.angle = i === 0 ? 0 : Math.PI;
      }
      else { const a = (i / n) * Math.PI * 2; p.x = W / 2 + (n > 1 ? Math.cos(a) * 70 : 0); p.y = H / 2 + (n > 1 ? Math.sin(a) * 70 : 0); }
      p.tx = p.x; p.ty = p.y; p.vx = p.vy = 0;
    });
  }

  banner(text) { this.hooks.onBanner?.(text); }

  get isGuest() { return this.mode === 'online-coop' && !this.isHost; }
  get hasEnemies() { return !DUEL_MODES.has(this.mode); }

  // ---------- ウェーブ / ステージ ----------
  nextWave() {
    this.wave++;
    const w = this.wave;
    this.spawnLeft = 6 + Math.floor(w * 3.5);
    this.spawnTimer = 0.5;
    this.banner(`WAVE ${w}`);
    for (const p of this.players) if (!p.alive && p.ctrl !== 'remote') this.revive(p);
    if (w % 5 === 0) {
      const tier = w / 5;
      const names = ['OVERSEER', 'PRISM TITAN', 'STORM ENGINE', 'NEON HYDRA', 'ECLIPSE'];
      this.spawnBoss({ name: names[(tier - 1) % names.length] + (tier > 5 ? ` MK${tier}` : ''), hp: 1000 * tier ** 1.25, color: pick(['#ff4d6d', '#4cc9f0', '#ffb703', '#f72585']),
        pat: ['ring', 'spread', 'spiral', 'charge', 'snipe', 'summon'].slice(0, 2 + Math.min(4, tier)) });
    }
  }

  difficulty() {
    if (this.stage) return { hp: this.stage.hpMul, sp: this.stage.spMul };
    const w = Math.max(1, this.wave);
    const party = this.mode === 'online-coop' ? 1 + (this.players.length - 1) * 0.35 : this.mode === 'ai-coop' ? 1.3 : 1;
    return { hp: (1 + (w - 1) * 0.16) * party, sp: 1 + Math.min(0.8, (w - 1) * 0.03) };
  }

  enemyMix() {
    if (this.stage) return this.stage.mix;
    const w = this.wave, mix = ['chaser', 'chaser'];
    if (w >= 2) mix.push('runner');
    if (w >= 3) mix.push('splitter');
    if (w >= 4) mix.push('sniper');
    if (w >= 6) mix.push('tank');
    if (w >= 5) mix.push('artillery');
    if (w >= 7) mix.push('phase-stalker');
    if (this.season) return this.season.mix;
    if (this.mode === 'boss-rush') return ['chaser', 'runner', 'sniper'];
    return mix;
  }

  // 誰かの視界のすぐ外に出現させる（広いマップでも敵がすぐ来る）
  edgePoint() {
    const alive = this.players.filter(p => p.alive);
    const c = alive.length ? pick(alive) : { x: W / 2, y: H / 2 };
    const a = Math.random() * Math.PI * 2, d = VIEW * 0.85 + rand(0, 200);
    return { x: clamp(c.x + Math.cos(a) * d, 20, W - 20), y: clamp(c.y + Math.sin(a) * d, 20, H - 20) };
  }

  spawnEnemy(type, x, y) {
    const def = ENEMIES[type];
    const dif = this.difficulty();
    if (x === undefined) ({ x, y } = this.edgePoint());
    const color = this.season ? this.season.colors[Object.keys(ENEMIES).indexOf(type) % this.season.colors.length] : def.color;
    const e = { id: uid++, type, x, y, r: def.r, hp: def.hp * dif.hp, maxHp: def.hp * dif.hp, sp: def.sp * dif.sp * rand(0.9, 1.1),
      dmg: def.dmg, color, xp: def.xp, score: def.score, cd: rand(1, 2.5), t: Math.random() * 10, flash: 0, tx: x, ty: y };
    this.enemies.push(e);
    return e;
  }

  spawnBoss(def, type = 'boss') {
    const hpMul = this.mode === 'online-coop' ? 1 + (this.players.length - 1) * 0.5 : this.mode === 'ai-coop' ? 1.4 : 1;
    const hp = Math.round(def.hp * hpMul);
    const sp = this.edgePoint();
    const e = { id: uid++, type, boss: true, name: def.name, x: sp.x, y: sp.y, r: 46, hp, maxHp: hp, sp: 70, dmg: 25,
      color: def.color, xp: 30, score: 1000, cd: 2, t: 0, pat: def.pat, patI: 0, flash: 0, spiral: 0, charge: 0, cvx: 0, cvy: 0, tx: W / 2, ty: -60 };
    this.enemies.push(e);
    this.boss = e;
    this.banner(`⚠ ${def.name}`);
    sfx('boss');
    this.shake = 14;
    return e;
  }

  // サバイバル25体撃破後、低確率で隠しボス
  trySpawnHidden(force = false) {
    if (this.mode !== 'survival' || this.hiddenBossDone || this.boss || this.kills < 25) return false;
    if (!force && Math.random() > 0.004) return false;
    this.hiddenBossDone = true;
    this.spawnBoss(HIDDEN_BOSS, 'null-omega');
    return true;
  }

  updateSpawning(dt) {
    if (this.isGuest || !this.hasEnemies) return;
    if (this.mode === 'story') {
      if (!this.bossSpawned) {
        this.spawnTimer -= dt;
        const cap = 10 + this.stageIndex * 3;
        if (this.spawnTimer <= 0 && this.enemies.length < cap) {
          this.spawnTimer = Math.max(0.25, 1.1 - this.stageIndex * 0.1);
          this.spawnEnemy(pick(this.enemyMix()));
        }
        if (this.stageKills >= this.stage.kills) { this.bossSpawned = true; this.spawnBoss(this.stage.boss); for (const p of this.players) if (!p.alive) this.revive(p); }
      } else if (this.boss) {
        this.spawnTimer -= dt;
        if (this.spawnTimer <= 0 && this.enemies.length < 6) { this.spawnTimer = 3; this.spawnEnemy(pick(this.enemyMix())); }
      }
      return;
    }
    if (this.mode === 'boss-rush') {
      if (!this.boss) {
        this.rushDelay -= dt;
        if (this.rushDelay <= 0) {
          const n = this.rushCount, def = RUSH_BOSSES[n % RUSH_BOSSES.length];
          const loop = Math.floor(n / RUSH_BOSSES.length);
          this.spawnBoss({ ...def, name: def.name + (loop ? ` +${loop}` : ''), hp: Math.round(900 * 1.35 ** n) }, 'boss');
        }
      } else {
        this.spawnTimer -= dt;
        if (this.spawnTimer <= 0 && this.enemies.length < 6) { this.spawnTimer = 2.5; this.spawnEnemy(pick(this.enemyMix())); }
      }
      return;
    }
    if (this.season && !this.bossSpawned && this.stageKills >= this.season.kills) {
      this.bossSpawned = true;
      this.spawnBoss(this.season.boss, 'seasonal-boss');
    }
    if (this.waveDelay > 0) { this.waveDelay -= dt; if (this.waveDelay <= 0) this.nextWave(); return; }
    if (this.spawnLeft > 0) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this.spawnTimer = Math.max(0.18, 0.9 - this.wave * 0.04);
        this.spawnLeft--;
        this.spawnEnemy(pick(this.enemyMix()));
        this.trySpawnHidden();
      }
    } else if (this.enemies.length === 0) {
      this.waveDelay = 2;
    }
  }

  // ---------- 更新 ----------
  update(dt) {
    if (!this.running || this.paused) return;
    dt = Math.min(dt, 0.05);
    this.time += dt;
    if (this.duel && this.duel.pause > 0) {
      this.duel.pause -= dt;
      this.updateEffects(dt);
      return;
    }
    this.updateSpawning(dt);
    for (const p of this.players) this.updatePlayer(p, dt);
    this.updateEnemies(dt);
    this.updateBullets(dt);
    this.updateGems(dt);
    this.updateEffects(dt);
    this.updateNet(dt);
    this.checkEnd();
    this.hooks.onHud?.(this.hud());
  }

  revive(p) { p.alive = true; p.hp = Math.ceil(p.maxHp * 0.5); p.inv = 2; }

  updatePlayer(p, dt) {
    if (p.ctrl === 'remote') {
      p.x += (p.tx - p.x) * Math.min(1, dt * 15);
      p.y += (p.ty - p.y) * Math.min(1, dt * 15);
      return;
    }
    if (!p.alive) return;
    let mx = 0, my = 0, ax = p.x + Math.cos(p.angle), ay = p.y + Math.sin(p.angle), fire = false, dash = false, nova = false;
    if (p.ctrl === 'local') {
      const i = this.input;
      mx = i.mx; my = i.my; fire = i.firing; dash = i.dash; nova = i.nova;
      i.dash = false; i.nova = false;
      ax = i.ax; ay = i.ay;
      if (p.st.auto) {
        const t = this.threatTarget(p);
        if (t) { ax = t.x; ay = t.y; fire = true; }
      } else if (this.settings.autoAim && this.hasEnemies) {
        const t = this.coneTarget(p, Math.atan2(ay - p.y, ax - p.x));
        if (t) { ax = t.x; ay = t.y; }
      }
      p.lock = this.settings.autoAim && !p.st.auto ? this.coneTarget(p, Math.atan2(ay - p.y, ax - p.x)) : null;
    } else {
      const c = aiControl(this, p, dt);
      mx = c.mx; my = c.my; ax = c.ax; ay = c.ay; fire = c.fire; dash = c.dash; nova = c.nova;
    }
    const len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }
    p.angle = Math.atan2(ay - p.y, ax - p.x);

    p.dashCd -= dt; p.novaCd -= dt; p.inv -= dt; p.fireCd -= dt;
    if (dash && p.dashCd <= 0 && (mx || my)) {
      p.dashT = 0.16; p.dashCd = p.st.dashCd; p.inv = Math.max(p.inv, 0.25);
      p.dvx = (mx || Math.cos(p.angle)) * 900; p.dvy = (my || Math.sin(p.angle)) * 900;
      if (p.ctrl === 'local') sfx('dash');
      this.burst(p.x, p.y, p.color, 10, 160);
    }
    if (p.dashT > 0) { p.dashT -= dt; p.vx = p.dvx; p.vy = p.dvy; }
    else {
      const acc = Math.min(1, dt * 14);
      p.vx += (mx * p.st.speed - p.vx) * acc;
      p.vy += (my * p.st.speed - p.vy) * acc;
    }
    p.x = clamp(p.x + p.vx * dt, p.r, W - p.r);
    p.y = clamp(p.y + p.vy * dt, p.r, H - p.r);
    if (p.st.regen) p.hp = Math.min(p.maxHp, p.hp + p.st.regen * dt);

    if (fire && p.fireCd <= 0) this.fire(p);
    // AI CO-OP の味方AIは定期的にプレイヤーを回復（AI支援コアで強化）
    if (p.ctrl === 'ai' && this.mode === 'ai-coop' && this.local?.alive) {
      const lv = this.local.st.aiSupport;
      p.supportCd -= dt;
      if (p.supportCd <= 0) {
        p.supportCd = Math.max(1.35, 3.2 - lv * 0.3) * (lv ? 1 : 2.5);
        const me = this.local;
        me.hp = Math.min(me.maxHp, me.hp + 9 + lv * 5);
        this.burst(me.x, me.y, '#8affb6', 7, 120);
      }
    }
    if (nova && p.novaCd <= 0) this.nova(p);
  }

  threatTarget(p) {
    let best = null, bs = Infinity;
    const foes = this.hasEnemies ? this.enemies : this.players.filter(o => o !== p && o.alive);
    for (const e of foes) {
      const dd = Math.sqrt(d2(p, e));
      if (dd > 700) continue;
      const s = dd - (e.boss ? 120 : 0) - (e.type === 'sniper' ? 80 : 0);
      if (s < bs) { bs = s; best = e; }
    }
    return best;
  }

  fire(p) {
    p.fireCd = 1 / p.st.rate;
    const n = p.st.multi, spread = 0.12;
    const shots = [];
    for (let k = 0; k < n; k++) {
      const a = p.angle + (k - (n - 1) / 2) * spread;
      const crit = Math.random() < p.st.crit;
      const b = { x: p.x + Math.cos(a) * 20, y: p.y + Math.sin(a) * 20, vx: Math.cos(a) * p.st.bspeed, vy: Math.sin(a) * p.st.bspeed,
        r: 4 * p.st.bsize, dmg: p.st.dmg * (crit ? 2.5 : 1), crit, pierce: p.st.pierce, owner: p.id, color: p.color, life: 1.4, hitIds: [] };
      if (this.isGuest) b.visual = true;
      this.bullets.push(b);
      shots.push([Math.round(b.x), Math.round(b.y), Math.round(b.vx), Math.round(b.vy), +b.dmg.toFixed(1), b.pierce, +b.r.toFixed(1)]);
    }
    if (p.ctrl === 'local') { sfx('shoot'); this.send({ k: 'shot', id: p.id, b: shots }); }
  }

  nova(p) {
    p.novaCd = p.st.novaCd;
    this.rings.push({ x: p.x, y: p.y, r: 10, max: 260, color: p.color, life: 0.45 });
    sfx('nova');
    this.shake = Math.max(this.shake, 8);
    this.send({ k: 'nova', id: p.id, x: Math.round(p.x), y: Math.round(p.y), d: p.st.novaDmg });
    this.applyNova(p.id, p.x, p.y, p.st.novaDmg);
  }

  applyNova(owner, x, y, dmg) {
    this.ebullets = this.ebullets.filter(b => (b.x - x) ** 2 + (b.y - y) ** 2 > 260 ** 2);
    if (this.isGuest) return;
    const op = this.players.find(p => p.id === owner);
    if (op?.st.emp && this.hasEnemies) {
      // EMPパルス：画面内の全敵にダメージ
      this.rings.push({ x, y, r: 10, max: VIEW * 0.8, color: '#b78aff', life: 0.45 });
      for (const e of [...this.enemies]) if (Math.hypot(e.x - x, e.y - y) < VIEW * 0.8) this.damageEnemy(e, 130 * op.st.emp, owner);
    }
    if (this.hasEnemies) {
      for (const e of this.enemies) {
        const dd = Math.hypot(e.x - x, e.y - y);
        if (dd < 260 + e.r) {
          this.damageEnemy(e, dmg, owner);
          if (!e.boss && dd > 0) { e.x += (e.x - x) / dd * 60; e.y += (e.y - y) / dd * 60; }
        }
      }
    }
  }

  updateEnemies(dt) {
    if (this.isGuest) {
      const me = this.local;
      for (const e of this.enemies) {
        e.x += (e.tx - e.x) * Math.min(1, dt * 12); e.y += (e.ty - e.y) * Math.min(1, dt * 12); e.flash -= dt; e.t = (e.t || 0) + dt;
        if (me?.alive && d2(e, me) < (e.r + me.r) ** 2) this.hurtPlayer(me, e.boss ? 25 : (ENEMIES[e.type]?.dmg || 10), e.x, e.y);
      }
      return;
    }
    const alive = this.players.filter(p => p.alive);
    for (const e of this.enemies) {
      e.t += dt; e.flash -= dt;
      let tgt = null, best = Infinity;
      for (const p of alive) { const v = d2(e, p); if (v < best) { best = v; tgt = p; } }
      if (!tgt) { tgt = { x: W / 2, y: H / 2 }; best = d2(e, tgt); }
      const dist = Math.sqrt(best) || 1;
      let dx = (tgt.x - e.x) / dist, dy = (tgt.y - e.y) / dist;
      if (e.boss) { this.updateBoss(e, tgt, dt, dx, dy, dist); continue; }
      if (e.type === 'sniper') {
        if (dist < 320) { dx = -dx; dy = -dy; } else if (dist < 460) { const t = dx; dx = -dy * 0.6; dy = t * 0.6; }
        e.cd -= dt;
        if (e.cd <= 0 && dist < 900) {
          e.cd = rand(1.8, 2.4);
          const lead = dist / 420;
          const a = Math.atan2(tgt.y + (tgt.vy || 0) * lead * 0.5 - e.y, tgt.x + (tgt.vx || 0) * lead * 0.5 - e.x);
          this.enemyShot(e.x, e.y, a, 420, e.dmg);
          sfx('eshot');
        }
      } else if (e.type === 'artillery') {
        if (dist < 380) { dx = -dx; dy = -dy; } else if (dist < 520) { dx *= 0.1; dy *= 0.1; }
        e.cd -= dt;
        if (e.cd <= 0 && dist < 950) {
          e.cd = 2.2;
          const a = Math.atan2(tgt.y - e.y, tgt.x - e.x);
          for (let k = -1; k <= 1; k++) this.enemyShot(e.x, e.y, a + k * 0.22, 220, e.dmg, 6);
          sfx('eshot');
        }
      } else if (e.type === 'phase-stalker') {
        e.cd -= dt;
        if (e.cd <= 0 && dist < 900 && tgt.r) {
          // 標的の背後へワープ
          e.cd = 3.4;
          this.burst(e.x, e.y, e.color, 8, 140);
          const back = Math.atan2(e.y - tgt.y, e.x - tgt.x) + Math.PI + rand(-0.6, 0.6);
          e.x = clamp(tgt.x + Math.cos(back) * 145, 20, W - 20); e.y = clamp(tgt.y + Math.sin(back) * 145, 20, H - 20);
          this.burst(e.x, e.y, e.color, 8, 140);
          continue;
        }
        dx *= 0.7; dy *= 0.7;
      } else if (e.type === 'runner') {
        const wob = Math.sin(e.t * 6) * 0.5; const t = dx; dx += -dy * wob; dy += t * wob;
      }
      e.x += dx * e.sp * dt; e.y += dy * e.sp * dt;
    }
    // 敵同士の押し合い
    const es = this.enemies;
    for (let i = 0; i < es.length; i++) for (let j = i + 1; j < es.length; j++) {
      const a = es[i], b = es[j], dx = b.x - a.x, dy = b.y - a.y, rr = a.r + b.r, dd = dx * dx + dy * dy;
      if (dd < rr * rr && dd > 0.01) {
        const d = Math.sqrt(dd), push = (rr - d) / 2, nx = dx / d, ny = dy / d;
        const wa = a.boss ? 0.1 : 1, wb = b.boss ? 0.1 : 1;
        a.x -= nx * push * wa; a.y -= ny * push * wa; b.x += nx * push * wb; b.y += ny * push * wb;
      }
    }
    // 接触ダメージ
    for (const e of this.enemies) for (const p of this.players) {
      if (p.ctrl === 'remote' || !p.alive) continue;
      if (d2(e, p) < (e.r + p.r) ** 2) this.hurtPlayer(p, e.dmg, e.x, e.y);
    }
  }

  updateBoss(e, tgt, dt, dx, dy, dist) {
    if (e.charge > 0) {
      e.charge -= dt; e.x += e.cvx * dt; e.y += e.cvy * dt;
      e.x = clamp(e.x, e.r, W - e.r); e.y = clamp(e.y, e.r, H - e.r);
    } else {
      const want = dist > 340 ? 1 : dist < 220 ? -1 : 0;
      const t = dx;
      e.x += (dx * want + -dy * 0.5) * e.sp * dt; e.y += (dy * want + t * 0.5) * e.sp * dt;
      e.x = clamp(e.x, e.r, W - e.r); e.y = Math.min(e.y, H - e.r);
    }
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
    else if (pat === 'summon') { for (let k = 0; k < 4; k++) { const a = k / 4 * Math.PI * 2; this.spawnEnemy(pick(['chaser', 'runner']), e.x + Math.cos(a) * 80, e.y + Math.sin(a) * 80); } }
    sfx('eshot');
  }

  enemyShot(x, y, a, sp, dmg, r = 7) {
    this.ebullets.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r, dmg, life: 6 });
  }

  updateBullets(dt) {
    const duel = DUEL_MODES.has(this.mode);
    for (const b of this.bullets) {
      b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
      if (b.x < -20 || b.x > W + 20 || b.y < -20 || b.y > H + 20) b.life = 0;
      if (b.life <= 0) continue;
      if (duel) {
        for (const p of this.players) {
          if (p.id === b.owner || !p.alive || p.ctrl === 'remote') continue;
          if (d2(b, p) < (b.r + p.r) ** 2) {
            b.life = 0;
            this.hurtPlayer(p, b.dmg * 0.7, b.x, b.y);
          }
        }
        continue;
      }
      for (const e of this.enemies) {
        if (b.hitIds.includes(e.id)) continue;
        if (d2(b, e) < (b.r + e.r) ** 2) {
          b.hitIds.push(e.id);
          if (b.visual) { this.burst(b.x, b.y, b.color, 3, 80); e.flash = 0.08; }
          else this.damageEnemy(e, b.dmg, b.owner, b.crit);
          if (b.pierce-- <= 0) { b.life = 0; break; }
        }
      }
    }
    this.bullets = this.bullets.filter(b => b.life > 0);
    this.enemies = this.enemies.filter(e => e.hp > 0);

    for (const b of this.ebullets) {
      b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
      if (b.x < -30 || b.x > W + 30 || b.y < -30 || b.y > H + 30) b.life = 0;
      for (const p of this.players) {
        if (p.ctrl === 'remote' || !p.alive || b.life <= 0) continue;
        if (d2(b, p) < (b.r + p.r - 4) ** 2) { b.life = 0; this.hurtPlayer(p, b.dmg, b.x, b.y); }
      }
    }
    this.ebullets = this.ebullets.filter(b => b.life > 0);
  }

  damageEnemy(e, dmg, owner, crit, chained = false) {
    if (e.hp <= 0) return;
    e.hp -= dmg; e.flash = 0.08;
    if (crit || e.boss) this.texts.push({ x: e.x + rand(-10, 10), y: e.y - e.r, text: Math.round(dmg) + (crit ? '!' : ''), life: 0.6, color: crit ? '#ffe66d' : '#fff' });
    sfx('hit');
    if (e.hp <= 0) this.killEnemy(e, owner);
    // プラズマ連鎖（連鎖ダメージ自体は連鎖しない）
    const op = chained ? null : this.players.find(p => p.id === owner);
    if (op?.st.chain) {
      let best = null, bd = 160 * 160;
      for (const o of this.enemies) { if (o === e || o.hp <= 0) continue; const v = d2(o, e); if (v < bd) { bd = v; best = o; } }
      if (best) {
        this.zaps.push({ x1: e.x, y1: e.y, x2: best.x, y2: best.y, life: 0.15 });
        this.damageEnemy(best, dmg * 0.35 * op.st.chain, owner, false, true);
      }
    }
  }

  killEnemy(e, owner) {
    const killer = this.players.find(p => p.id === owner && p.ctrl !== 'remote');
    if (killer?.alive && killer.st.vamp && Math.random() < killer.st.vamp) killer.hp = Math.min(killer.maxHp, killer.hp + 5);
    this.kills++; this.stageKills++;
    this.score += e.score;
    this.burst(e.x, e.y, e.color, e.boss ? 60 : 16, e.boss ? 420 : 220);
    sfx('kill');
    if (e.type === 'splitter') for (let k = 0; k < 2; k++) this.spawnEnemy('runner', e.x + rand(-12, 12), e.y + rand(-12, 12));
    if (this.mode === 'online-coop') this.xpPool += e.xp;
    else {
      const n = e.boss ? 12 : 1;
      for (let k = 0; k < n; k++) this.gems.push({ x: e.x + rand(-20, 20) * (n > 1), y: e.y + rand(-20, 20) * (n > 1), v: e.boss ? 3 : e.xp, t: 0 });
    }
    if (e.boss) {
      this.shake = 20;
      if (this.boss === e) this.boss = null;
      if (this.mode === 'story' || (this.season && e.type === 'seasonal-boss')) { this.ebullets = []; this.finish(true); }
      else if (this.mode === 'boss-rush') {
        this.rushCount++; this.rushDelay = 2.5; this.score += 2000 * this.rushCount;
        for (const p of this.players) if (p.alive && p.ctrl !== 'remote') p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.25);
        this.banner(`BOSS ${this.rushCount} DOWN!`);
      }
      else this.score += 2000;
    }
  }

  hurtPlayer(p, dmg, sx, sy) {
    if (p.inv > 0 || !p.alive) return;
    if (this.godMode && p.ctrl === 'local') return;
    if (p.shield > 0) {
      p.shield--; p.inv = 1.2;
      this.rings.push({ x: p.x, y: p.y, r: 10, max: 60, color: '#65f4ff', life: 0.3 });
      if (p.ctrl === 'local') this.banner('SHIELD!');
      return;
    }
    p.hp -= dmg; p.inv = 0.6 * (1 + p.st.phase);
    this.burst(p.x, p.y, '#ff4d6d', 8, 160);
    if (p.ctrl === 'local') { sfx('hurt'); this.shake = Math.max(this.shake, 7); this.hooks.onHurt?.(); }
    if (p.hp <= 0) {
      p.hp = 0; p.alive = false;
      this.burst(p.x, p.y, p.color, 40, 300);
      if (DUEL_MODES.has(this.mode)) this.roundLost(p);
      if (p.ctrl === 'local') this.send({ k: 'dead', id: p.id });
    }
  }

  // ---------- 対戦ラウンド ----------
  roundLost(loser) {
    const winner = this.players.find(p => p !== loser);
    if (!winner || !this.duel || this.duel.pause > 0) return;
    this.duel.scores[winner.id]++;
    const ws = this.duel.scores[winner.id];
    if (ws >= ROUNDS_TO_WIN) {
      const won = winner.ctrl === 'local';
      this.duel.pause = 99;
      const gen = this.gen;
      setTimeout(() => { if (this.gen === gen) this.finish(won); }, 900);
      return;
    }
    this.duel.round++;
    this.duel.pause = 1.6;
    this.banner(`${winner.name} WINS ROUND · ROUND ${this.duel.round}`);
    const gen = this.gen;
    setTimeout(() => {
      if (!this.running || this.gen !== gen) return;
      for (const p of this.players) { p.hp = p.maxHp; p.alive = true; p.inv = 1; }
      this.bullets = [];
      this.placePlayers();
      // ラウンド毎に双方へ同じ強化を1つ付与（対戦にも成長要素）
      const pool = UPGRADES.filter(u => !['auto', 'magnet', 'nova', 'regen'].includes(u.id));
      const up = pool[(this.duel.round * 5) % pool.length]; // 両クライアントで同じ強化になるよう決定的に選ぶ
      for (const p of this.players) this.applyUpgradeTo(p, up);
      this.banner(`ROUND ${this.duel.round} · 全員に ${up.name}`);
    }, 1100);
  }

  // ---------- 経験値 ----------
  updateGems(dt) {
    for (const g of this.gems) {
      g.t += dt;
      let best = null, bd = Infinity;
      for (const p of this.players) { if (!p.alive || p.ctrl === 'remote') continue; const v = d2(g, p); if (v < bd) { bd = v; best = p; } }
      if (!best) continue;
      const d = Math.sqrt(bd);
      if (d < best.st.magnet) { const s = 500 * dt / Math.max(d, 1); g.x += (best.x - g.x) * Math.min(1, s * 1.2); g.y += (best.y - g.y) * Math.min(1, s * 1.2); }
      if (d < best.r + 8) { g.dead = true; this.gainXp(g.v); sfx('gem'); }
    }
    this.gems = this.gems.filter(g => !g.dead && g.t < 30);
    if (this.mode === 'online-coop' && this.xpPool > this.xpSeen) { const v = this.xpPool - this.xpSeen; this.xpSeen = this.xpPool; this.gainXp(v); }
  }

  // XP はパーティ共有。人間プレイヤーが選択、AIは自動選択
  gainXp(v) {
    const lead = this.local || this.players[0];
    if (!lead) return;
    lead.xp += v;
    while (lead.xp >= lead.xpNext) {
      lead.xp -= lead.xpNext; lead.level++; lead.xpNext = Math.round(5 + lead.level * 3.2 + lead.level ** 1.5);
      for (const p of this.players) if (p !== lead && p.ctrl === 'ai') { this.applyUpgradeTo(p, pick(this.choicesFor(p, 1))); p.level = lead.level; }
      sfx('level');
      lead.hp = Math.min(lead.maxHp, lead.hp + Math.max(12, lead.maxHp * 0.12)); // レベルアップで少し回復
      if (lead.ctrl === 'ai') this.applyUpgradeTo(lead, pick(this.choicesFor(lead, 3)));
      else this.pendingLevels++;
    }
    if (this.pendingLevels > 0 && !this.choosing) this.offerUpgrade();
  }

  choicesFor(p, n) {
    const pool = UPGRADES.filter(u => (!u.max || (p.ups[u.id] || 0) < u.max) && (!u.coop || this.mode === 'ai-coop'));
    const out = [];
    // 最初のレベルアップではオートファイアを必ず候補に出す
    if (p.ctrl === 'local' && !p.st.auto && !p.autoOffered && n > 1) {
      p.autoOffered = true;
      out.push(pool.splice(pool.findIndex(u => u.id === 'auto'), 1)[0]);
    }
    while (out.length < n && pool.length) out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
    return out;
  }

  offerUpgrade() {
    const p = this.local;
    if (!p) return;
    this.choosing = true;
    const online = this.mode.startsWith('online');
    if (!online) this.paused = true;
    this.hooks.onLevelUp?.(this.choicesFor(p, 3), up => {
      this.applyUpgradeTo(p, up);
      this.pendingLevels--;
      this.choosing = false;
      if (!online) this.paused = false;
      if (this.pendingLevels > 0) this.offerUpgrade();
    });
  }

  applyUpgradeTo(p, up) {
    if (!up) return;
    up.apply(p);
    p.ups[up.id] = (p.ups[up.id] || 0) + 1;
    if (up.id === 'aisupport') for (const o of this.players) if (o.ctrl === 'ai') o.st.dmg *= 1.25;
  }

  // ---------- 終了判定 ----------
  checkEnd() {
    if (this.over || DUEL_MODES.has(this.mode) || this.isGuest) return;
    if (this.players.every(p => !p.alive)) this.finish(false);
  }

  finish(win) {
    if (this.over) return;
    this.over = true;
    this.running = false;
    let title, sub;
    if (DUEL_MODES.has(this.mode)) {
      const s = this.players.map(p => this.duel.scores[p.id]).join(' - ');
      title = win ? 'VICTORY' : 'DEFEAT'; sub = `スコア ${s}`;
    } else if (this.mode === 'story') {
      title = win ? 'STAGE CLEAR' : 'GAME OVER';
      sub = win ? (this.stageIndex === STAGES.length - 1 ? 'すべてのステージを制覇した！' : `${this.stage.name} を突破` ) : `${this.stage.name} · 撃破 ${this.kills}`;
    } else if (this.season) {
      title = win ? 'SEASON CLEAR' : 'GAME OVER';
      sub = win ? `${this.season.boss.name} を討伐！ 報酬「${this.season.reward}」を獲得` : `${this.season.title} · 撃破 ${this.kills}`;
    } else if (this.mode === 'boss-rush') {
      title = 'GAME OVER'; sub = `ボス撃破 ${this.rushCount} · スコア ${this.score}`;
    } else {
      title = 'GAME OVER'; sub = `WAVE ${this.wave} · 撃破 ${this.kills} · スコア ${this.score}`;
    }
    sfx(win ? 'win' : 'lose');
    if (this.mode === 'online-coop' && this.isHost) this.send({ k: 'over', title, sub });
    this.result = { win, title, sub, mode: this.mode, score: this.score, wave: this.wave, stage: this.stageIndex, season: this.season?.id, rush: this.rushCount };
    this.hooks.onOver?.(this.result);
  }

  stop() { this.running = false; }

  // ---------- ネットワーク ----------
  send(msg) { if (this.net && this.mode?.startsWith('online')) this.net.game(msg); }

  updateNet(dt) {
    if (!this.net) return;
    this.netTimer -= dt;
    const me = this.local;
    if (this.netTimer <= 0 && me) {
      this.netTimer = 1 / 20;
      this.send({ k: 'p', id: me.id, x: Math.round(me.x), y: Math.round(me.y), a: +me.angle.toFixed(2), hp: Math.round(me.hp), m: me.maxHp, al: me.alive ? 1 : 0, lv: me.level });
    }
    if (this.mode === 'online-coop' && this.isHost) {
      this.snapTimer -= dt;
      if (this.snapTimer <= 0) {
        this.snapTimer = 1 / 15;
        this.send({ k: 'w', e: this.enemies.slice(0, 120).map(e => [e.id, e.type, Math.round(e.x), Math.round(e.y), Math.round(e.hp), Math.round(e.maxHp), e.r, e.color, e.boss ? e.name : 0]),
          eb: this.ebullets.slice(0, 200).map(b => [Math.round(b.x), Math.round(b.y), Math.round(b.vx), Math.round(b.vy), b.r, b.dmg]),
          wave: this.wave, score: this.score, kills: this.kills, xp: this.xpPool });
      }
    }
  }

  onNet(msg) {
    if (!this.running && msg.k !== 'over') return;
    const p = this.players.find(q => q.id === msg.id);
    if (msg.k === 'p' && p && p.ctrl === 'remote') {
      p.tx = msg.x; p.ty = msg.y; p.angle = msg.a; p.hp = msg.hp; p.maxHp = msg.m; p.level = msg.lv;
      const wasAlive = p.alive; p.alive = !!msg.al;
      if (wasAlive && !p.alive) this.burst(p.x, p.y, p.color, 40, 300);
    } else if (msg.k === 'shot' && p && p.ctrl === 'remote') {
      for (const s of msg.b) this.bullets.push({ x: s[0], y: s[1], vx: s[2], vy: s[3], dmg: s[4], pierce: s[5], r: s[6], owner: p.id, color: p.color, life: 1.4, hitIds: [],
        visual: this.isGuest });
    } else if (msg.k === 'nova' && p && p.ctrl === 'remote') {
      this.rings.push({ x: msg.x, y: msg.y, r: 10, max: 260, color: p.color, life: 0.45 });
      this.applyNova(p.id, msg.x, msg.y, msg.d);
    } else if (msg.k === 'dead' && p && DUEL_MODES.has(this.mode)) {
      p.alive = false; p.hp = 0;
      this.roundLost(p);
    } else if (msg.k === 'w' && this.isGuest) {
      const map = new Map(this.enemies.map(e => [e.id, e]));
      const next = [];
      let boss = null;
      for (const [id, type, x, y, hp, maxHp, r, color, bossName] of msg.e) {
        let e = map.get(id);
        if (!e) e = { id, type, x, y, r, color, flash: 0, t: 0 };
        if (e.hp !== undefined && hp < e.hp) e.flash = 0.08;
        Object.assign(e, { tx: x, ty: y, hp, maxHp, r, color, boss: !!bossName, name: bossName || undefined });
        if (bossName) boss = e;
        next.push(e);
      }
      for (const e of this.enemies) if (!next.some(n => n.id === e.id)) this.burst(e.x, e.y, e.color, 12, 200);
      this.enemies = next; this.boss = boss;
      this.ebullets = msg.eb.map(([x, y, vx, vy, r, dmg]) => ({ x, y, vx, vy, r, dmg, life: 1 }));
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
    if (this.mode === 'online-duel' && this.running) { this.duel.pause = 99; this.finish(true); }
    // 協力のゲストは敵をホストに任せているため、ホストが抜けたら続行できない
    if (this.mode === 'online-coop' && this.isGuest && this.running && i === 0) {
      this.over = true; this.running = false;
      this.result = { win: false, title: 'DISCONNECTED', sub: 'ホストが退出しました', mode: this.mode };
      this.hooks.onOver?.(this.result);
    }
  }

  // ---------- エフェクト ----------
  // オートエイム：照準方向 ±75° 以内で最も近い敵
  coneTarget(p, facing) {
    let best = null, bd = 650;
    for (const e of this.enemies) {
      const dx = e.x - p.x, dy = e.y - p.y, d = Math.hypot(dx, dy);
      if (d > bd) continue;
      const delta = Math.atan2(Math.sin(Math.atan2(dy, dx) - facing), Math.cos(Math.atan2(dy, dx) - facing));
      if (Math.abs(delta) < Math.PI * 0.42) { bd = d; best = e; }
    }
    return best;
  }

  // ---------- セーブ / 再開 ----------
  serialize() {
    if (!this.running || this.over || !SAVE_MODES.has(this.mode)) return null;
    const keep = ['id', 'x', 'y', 'angle', 'hp', 'maxHp', 'alive', 'level', 'xp', 'xpNext', 'ups', 'st', 'shield', 'autoOffered'];
    return {
      v: 1, mode: this.mode, stage: this.stageIndex, season: this.season?.id, savedAt: Date.now(),
      score: this.score, kills: this.kills, wave: this.wave, stageKills: this.stageKills, bossSpawned: this.bossSpawned,
      rushCount: this.rushCount, hiddenBossDone: this.hiddenBossDone, spawnLeft: this.spawnLeft, time: this.time,
      players: this.players.map(p => Object.fromEntries(keep.map(k => [k, p[k]]))),
      enemies: this.enemies.map(e => ({ ...e })), gems: this.gems.map(g => ({ ...g })),
    };
  }

  restore(d) {
    this.start(d.mode, { stage: d.stage, season: d.season });
    for (const k of ['score', 'kills', 'wave', 'stageKills', 'bossSpawned', 'rushCount', 'hiddenBossDone', 'spawnLeft', 'time']) if (d[k] !== undefined) this[k] = d[k];
    for (const sp of d.players || []) {
      const p = this.players.find(q => q.id === sp.id);
      if (p) Object.assign(p, sp, { tx: sp.x, ty: sp.y, inv: 1.5 });
    }
    this.enemies = d.enemies || [];
    this.gems = d.gems || [];
    this.boss = this.enemies.find(e => e.boss) || null;
    uid = Math.max(uid, ...this.enemies.map(e => e.id + 1));
    this.waveDelay = 0; this.rushDelay = this.boss ? 0 : 1.5;
    this.resize();
    this.banner('RESUME');
  }

  burst(x, y, color, n, sp) {
    if (this.parts.length > 900) return;
    if (this.settings.quality === 'low') n = Math.ceil(n / 2);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = rand(0.2, 1) * sp;
      this.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(0.3, 0.7), max: 0.7, color, size: rand(1.5, 3.5) });
    }
  }

  updateEffects(dt) {
    for (const q of this.parts) { q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= 0.93; q.vy *= 0.93; q.life -= dt; }
    this.parts = this.parts.filter(q => q.life > 0);
    for (const t of this.texts) { t.y -= 40 * dt; t.life -= dt; }
    this.texts = this.texts.filter(t => t.life > 0);
    for (const r of this.rings) { r.life -= dt; r.r += (r.max - r.r) * Math.min(1, dt * 12); }
    for (const z of this.zaps) z.life -= dt;
    this.zaps = this.zaps.filter(z => z.life > 0);
    this.rings = this.rings.filter(r => r.life > 0);
    this.shake = Math.max(0, this.shake - dt * 40);
  }

  hud() {
    const p = this.local || this.players[0];
    let label;
    if (this.duel) label = `ROUND ${this.duel.round} · ${this.players.map(q => `${q.name} ${this.duel.scores[q.id] ?? 0}`).join(' / ')}`;
    else if (this.mode === 'story') label = this.bossSpawned ? `STAGE ${this.stageIndex + 1} · BOSS` : `STAGE ${this.stageIndex + 1} · ${Math.min(this.stageKills, this.stage.kills)}/${this.stage.kills}`;
    else if (this.season) label = this.bossSpawned ? `${this.season.title} · BOSS` : `${this.season.title} · ${Math.min(this.stageKills, this.season.kills)}/${this.season.kills}`;
    else if (this.mode === 'boss-rush') label = `BOSS RUSH · 撃破 ${this.rushCount}`;
    else label = `WAVE ${this.wave}`;
    return {
      mode: MODE_NAMES[this.mode], label, score: this.score, kills: this.kills,
      hp: p ? p.hp / p.maxHp : 0, hpText: p ? `${Math.ceil(p.hp)}/${p.maxHp}` : '',
      xp: p ? p.xp / p.xpNext : 0, level: p ? p.level : 1,
      dash: p ? clamp(1 - p.dashCd / p.st.dashCd, 0, 1) : 0, nova: p ? clamp(1 - p.novaCd / p.st.novaCd, 0, 1) : 0,
      boss: this.boss ? { name: this.boss.name, hp: this.boss.hp / this.boss.maxHp } : null,
      allies: this.players.filter(q => q !== p).map(q => ({ name: q.name, color: q.color, hp: q.hp / q.maxHp, alive: q.alive })),
    };
  }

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

  // カメラ：自分（観戦時は先頭のプレイヤー）を中心に追従
  updateCamera(dt, snap = false) {
    const c = this.canvas;
    const f = (this.local?.alive ? this.local : this.players.find(p => p.alive) || this.local || this.players[0]) || { x: W / 2, y: H / 2 };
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
    this.updateCamera(Math.min(0.05, (now - (this.lastRender || now)) / 1000));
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
    if (this.duel) { c.setLineDash([12, 14]); c.beginPath(); if (W >= H) { c.moveTo(W / 2, 0); c.lineTo(W / 2, H); } else { c.moveTo(0, H / 2); c.lineTo(W, H / 2); } c.strokeStyle = 'rgba(255,92,205,0.15)'; c.stroke(); c.setLineDash([]); }

    c.globalCompositeOperation = 'lighter';
    for (const g of this.gems) {
      const pulse = 1 + Math.sin(g.t * 8) * 0.2;
      c.fillStyle = g.v >= 3 ? '#ffe66d' : '#80ff72';
      c.beginPath(); c.moveTo(g.x, g.y - 6 * pulse); c.lineTo(g.x + 5, g.y); c.lineTo(g.x, g.y + 6 * pulse); c.lineTo(g.x - 5, g.y); c.fill();
    }
    for (const q of this.parts) { c.globalAlpha = Math.max(0, q.life / q.max); c.fillStyle = q.color; c.fillRect(q.x - q.size / 2, q.y - q.size / 2, q.size, q.size); }
    c.globalAlpha = 1;
    c.strokeStyle = '#b8f2ff'; c.lineWidth = 3;
    for (const z of this.zaps) {
      c.globalAlpha = z.life / 0.15; c.beginPath(); c.moveTo(z.x1, z.y1);
      c.lineTo((z.x1 + z.x2) / 2 + rand(-12, 12), (z.y1 + z.y2) / 2 + rand(-12, 12)); c.lineTo(z.x2, z.y2); c.stroke();
    }
    for (const r of this.rings) { c.globalAlpha = r.life / 0.45; c.strokeStyle = r.color; c.lineWidth = 6; c.beginPath(); c.arc(r.x, r.y, r.r, 0, Math.PI * 2); c.stroke(); }
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';

    for (const e of this.enemies) this.drawEnemy(c, e);
    for (const p of this.players) this.drawPlayer(c, p);

    c.globalCompositeOperation = 'lighter';
    for (const b of this.bullets) {
      c.strokeStyle = b.color; c.lineWidth = b.r * 1.6; c.lineCap = 'round';
      c.beginPath(); c.moveTo(b.x, b.y); c.lineTo(b.x - b.vx * 0.02, b.y - b.vy * 0.02); c.stroke();
    }
    for (const b of this.ebullets) {
      c.fillStyle = '#ff2a6d'; c.beginPath(); c.arc(b.x, b.y, b.r + 3, 0, Math.PI * 2); c.fill();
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
    c.beginPath(); c.moveTo(22, 0); c.lineTo(-14, -14); c.lineTo(-7, 0); c.lineTo(-14, 14); c.closePath(); c.fill();
    c.shadowBlur = 0;
    c.fillStyle = '#fff'; c.beginPath(); c.arc(2, 0, 4, 0, Math.PI * 2); c.fill();
    c.restore();
    if (p.lock && p.ctrl === 'local') { c.strokeStyle = 'rgba(255,230,109,.8)'; c.lineWidth = 2; c.beginPath(); c.arc(p.lock.x, p.lock.y, p.lock.r + 10, 0, Math.PI * 2); c.stroke(); }
    if (p.shield > 0) { c.strokeStyle = 'rgba(101,244,255,.7)'; c.lineWidth = 2; c.beginPath(); c.arc(p.x, p.y, p.r + 8, 0, Math.PI * 2); c.stroke(); }
    c.globalAlpha = 1;
    if (this.players.length > 1 || p.ctrl !== 'local') {
      c.font = '12px system-ui, sans-serif'; c.textAlign = 'center'; c.fillStyle = p.color;
      c.fillText(p.name, p.x, p.y - 30);
      c.fillStyle = 'rgba(255,255,255,.15)'; c.fillRect(p.x - 20, p.y + 24, 40, 4);
      c.fillStyle = p.color; c.fillRect(p.x - 20, p.y + 24, 40 * Math.max(0, p.hp / p.maxHp), 4);
    }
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
    if (!e.boss && e.hp < e.maxHp) {
      c.fillStyle = 'rgba(255,255,255,.15)'; c.fillRect(e.x - e.r, e.y - e.r - 8, e.r * 2, 3);
      c.fillStyle = e.color; c.fillRect(e.x - e.r, e.y - e.r - 8, e.r * 2 * Math.max(0, e.hp / e.maxHp), 3);
    }
  }
}
