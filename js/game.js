// ゲーム本体：シミュレーションと描画
import { W, H, VIEW, SEASONS, RUSH_BOSSES, ENEMIES, UPGRADES, STAGES, HIDDEN_BOSS, PLAYER_COLORS,
  WEAPONS, SHIPS, mapById, NEW_BOSSES, DAILY_GOAL, MAXTUNE_LEVEL, INF_VALUE, INFINITY } from './data.js?v=5.6.0';
import { sfx } from './audio.js?v=5.6.0';
import { aiControl } from './ai.js?v=5.6.0';

const rand = (a, b) => a + Math.random() * (b - a);
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const d2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

export const MODE_NAMES = {
  survival: 'SURVIVAL', 'boss-rush': 'BOSS RUSH', seasonal: 'SEASONAL RAID', story: 'STORY', demo: 'AI DEMO', 'ai-coop': 'AI CO-OP',
  'ai-versus': 'AI VERSUS', 'online-coop': 'ONLINE CO-OP', 'online-duel': 'ONLINE DUEL', daily: 'DAILY CHALLENGE',
  'inf-raid': '∞ INFINITE RAID',
};
// インフィニティ専用ボス。強化Lv100の相手を想定し、HPはプレイヤーの火力に合わせて決まり、
// 攻撃は回避・装甲・シールド・長い無敵時間を貫通する「真ダメージ」（最大HPの割合）
export const INF_BOSS = { name: '∞ INFINITY CORE', color: '#ffe66d', r: 70,
  pat: ['beam', 'ring', 'blackhole', 'spiral', 'wall', 'beam', 'orbit', 'summon'] };
// ウェーブ制で進むモード
const WAVE_MODES = new Set(['survival', 'demo', 'ai-coop', 'online-coop', 'seasonal', 'daily']);
const TRUE_PCT = 0.06; // 真ダメージ弾：最大HPの6%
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
          chain: 0, phase: 0, emp: 0, vamp: 0, aiSupport: 0,
          bounce: 0, homing: 0, split: 0, burn: 0, frost: 0, aoe: 0, back: 0, side: 0, drone: 0, orbit: 0, pulse: 0, thorns: 0,
          execute: 0, leech: 0, armor: 0, dodge: 0, berserk: 0, critMul: 2.5, xpBonus: 0, novaHeal: 0, dashDmg: 0, barrier: 0 },
    revives: 0, droneCd: 1, pulseCd: 5, barrierCd: 20, orbA: 0,
    // リモート補間用
    tx: x, ty: y,
  };
}

// 機体・武器・永続強化を反映する（3.0）
function applyLoadout(p, lo = {}) {
  const ship = SHIPS.find(s => s.id === lo.ship) || SHIPS[0];
  const weapon = WEAPONS.find(w => w.id === lo.weapon) || WEAPONS[0];
  ship.mod(p);
  weapon.mod(p.st);
  p.ship = ship.id; p.shape = ship.shape; p.weapon = weapon;
  if (lo.color !== false && lo.useShipColor) p.color = ship.color;
  const pk = lo.perks || {};
  if (pk.hp) { p.maxHp += 10 * pk.hp; p.hp = p.maxHp; }
  if (pk.dmg) p.st.dmg *= 1 + 0.06 * pk.dmg;
  if (pk.nova) p.st.novaCd *= 0.92 ** pk.nova; // 上限なしでも0にならないよう乗算
  if (pk.omega) { p.maxHp += 20 * pk.omega; p.hp = p.maxHp; p.st.dmg *= 1.08 ** pk.omega; p.st.rate *= 1.05 ** pk.omega; }
  // マキシマムチューン：全強化をレベル100で開始（1回で効果最大のものは1回）
  if (lo.breaker) p.breaker = true;
  if (lo.infTune) lo.maxTune = true;
  if (lo.maxTune) for (const up of UPGRADES) {
    const n = up.max ? Math.min(up.max, MAXTUNE_LEVEL) : MAXTUNE_LEVEL;
    for (let k = 0; k < n; k++) up.apply(p);
    p.ups[up.id] = n;
  }
  if (lo.maxTune) p.autoOffered = true;
  // ∞チューン：全強化・全パワーアップを実質無限に
  if (lo.infTune) {
    const st = p.st, I = INF_VALUE;
    p.maxHp = p.hp = I; st.dmg = I; st.regen = I; st.armor = I; st.dodge = 1; st.crit = 1;
    st.novaCd = 0.3; st.dashCd = 0.15; st.leech = 1; st.thorns = I; p.revives = 999;
    st.pierce = 1e9; st.execute = 1; st.novaHeal = I; p.shield = 999; p.infTune = true;
  }
  if (lo.glass) { p.maxHp = p.hp = 50; p.st.dmg *= 2; }
}
const randomLoadout = () => ({ ship: pick(SHIPS).id, weapon: pick(WEAPONS).id });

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
    this.settings = { autoAim: false, quality: 'balanced', graphics3D: false, autoLow: true, fixedSpeed: false, noLevelUp: false };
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
    this.bossKills = 0; this.firstHitWave = 0; this.xpMul = 1; this.daily = null;
    this.outVol = []; this.outShots = []; this.perfEma = 16; this.infKills = 0;
    this.map = mapById('grid');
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
    this.map = mapById(opts.map || this.stage?.map || 'grid');
    this.daily = mode === 'daily' ? opts.daily : null;
    this.loadout = opts.loadout || null;
    const lo = { ...(opts.loadout || {}), useShipColor: !mode.startsWith('online') };
    // 通常版の対戦は公平に：永続強化・最強アイテム・マキシマムチューンは無効（インフィニティは制限なし）
    if (DUEL_MODES.has(mode) && !INFINITY) {
      lo.perks = {}; lo.maxTune = false; lo.infTune = false; lo.breaker = false;
      if (SHIPS.find(x => x.id === lo.ship)?.best) lo.ship = 'vanguard';
      if (WEAPONS.find(x => x.id === lo.weapon)?.best) lo.weapon = 'blaster';
    }
    if (this.daily?.mod === 'glass') lo.glass = true;
    this.xpMul = 1 + 0.1 * (lo.perks?.xp || 0) + 0.1 * (lo.perks?.omega || 0);
    this.stars = Array.from({ length: 500 }, () => ({ x: Math.random() * W, y: Math.random() * H, s: Math.random() * 1.6 + 0.3 }));
    this.resize();

    if (mode === 'online-coop' || mode === 'online-duel') {
      const roster = opts.roster;
      roster.forEach((r, i) => {
        const p = makePlayer({ id: r.id, name: r.name, ctrl: r.id === this.selfId ? 'local' : 'remote', color: PLAYER_COLORS[i % 10], x: 0, y: 0 });
        applyLoadout(p, p.ctrl === 'local' ? lo : {});
        this.players.push(p);
      });
    } else if (mode === 'demo') {
      const ai = makePlayer({ id: 'ai1', name: 'NEON-AI', ctrl: 'ai', color: PLAYER_COLORS[0], x: 0, y: 0 });
      applyLoadout(ai, { ...randomLoadout(), useShipColor: true });
      this.players.push(ai);
    } else {
      const me = makePlayer({ id: 'local', name: 'YOU', ctrl: 'local', color: PLAYER_COLORS[0], x: 0, y: 0 });
      applyLoadout(me, lo);
      this.players.push(me);
      const mk = (name, color) => { const a = makePlayer({ id: 'ai1', name, ctrl: 'ai', color, x: 0, y: 0 }); applyLoadout(a, randomLoadout()); this.players.push(a); };
      if (mode === 'ai-coop') mk('PARTNER AI', PLAYER_COLORS[2]);
      if (mode === 'ai-versus') mk('RIVAL AI', PLAYER_COLORS[3]);
    }
    this.placePlayers();
    if (DUEL_MODES.has(mode)) {
      this.duel = { scores: Object.fromEntries(this.players.map(p => [p.id, 0])), pause: 1.2, round: 1 };
      this.banner('ROUND 1');
    } else if (mode === 'story') {
      this.banner(`STAGE ${this.stageIndex + 1}: ${this.stage.name}`);
    } else if (mode === 'inf-raid') {
      this.rushDelay = 3;
      this.banner('∞ INFINITE RAID · 限界を超えた存在が来る');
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
      if (DUEL_MODES.has(this.mode) && n <= 2) {
        p.x = W / 2 + (i === 0 ? -360 : 360); p.y = H / 2; p.angle = i === 0 ? 0 : Math.PI;
      } else if (DUEL_MODES.has(this.mode)) {
        // 3人以上のバトルロイヤル：円周上に配置して中央を向く
        const a = (i / n) * Math.PI * 2;
        p.x = W / 2 + Math.cos(a) * 640; p.y = H / 2 + Math.sin(a) * 640; p.angle = a + Math.PI;
        this.collide(p);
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
    if (this.mode === 'daily' && this.wave >= DAILY_GOAL) { this.finish(true); return; }
    this.wave++;
    const w = this.wave;
    this.spawnLeft = Math.round((6 + Math.floor(w * 3.5)) * (this.daily?.mod === 'swarm' ? 1.6 : 1));
    this.spawnTimer = 0.5;
    this.banner(`WAVE ${w}`);
    for (const p of this.players) if (!p.alive && p.ctrl !== 'remote') this.revive(p);
    if (w % 5 === 0) {
      const tier = w / 5;
      const names = ['OVERSEER', 'PRISM TITAN', 'STORM ENGINE', 'NEON HYDRA', 'ECLIPSE'];
      // インフィニティ版は10波ごとに専用ボス
      if (INFINITY && w % 10 === 0) { this.spawnInfBoss(w / 10); return; }
      // 偶数ティアは 3.0 の新ボス（地雷・弾幕の壁・周回弾）
      if (tier % 2 === 0) { const nb = NEW_BOSSES[(tier / 2 - 1) % NEW_BOSSES.length]; this.spawnBoss({ ...nb, hp: 1000 * tier ** 1.25 }); return; }
      this.spawnBoss({ name: names[(tier - 1) % names.length] + (tier > 5 ? ` MK${tier}` : ''), hp: 1000 * tier ** 1.25, color: pick(['#ff4d6d', '#4cc9f0', '#ffb703', '#f72585']),
        pat: ['ring', 'spread', 'spiral', 'charge', 'snipe', 'summon'].slice(0, 2 + Math.min(4, tier)) });
    }
  }

  difficulty() {
    if (this.stage) return { hp: this.stage.hpMul, sp: this.stage.spMul };
    const w = Math.max(1, this.wave);
    const fast = this.daily?.mod === 'fast' ? 1.35 : 1;
    const party = this.mode === 'online-coop' ? 1 + (this.players.length - 1) * 0.35 : this.mode === 'ai-coop' ? 1.3 : 1;
    return { hp: (1 + (w - 1) * 0.16) * party, sp: (1 + Math.min(0.8, (w - 1) * 0.03)) * fast };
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
    if (w >= 3) mix.push('swarm');
    if (w >= 4) mix.push('bomber');
    if (w >= 6) mix.push('healer');
    if (this.daily?.mod === 'gunners') return ['sniper', 'artillery', 'sniper', 'chaser', 'artillery'];
    if (this.daily?.mod === 'bombers') return ['bomber', 'bomber', 'bomber', 'chaser', 'swarm'];
    if (this.season) return this.season.mix;
    if (this.mode === 'boss-rush') return ['chaser', 'runner', 'sniper'];
    return mix;
  }

  // 誰かの視界のすぐ外に出現させる（広いマップでも敵がすぐ来る）
  edgePoint() {
    const alive = this.players.filter(p => p.alive);
    const c = alive.length ? pick(alive) : { x: W / 2, y: H / 2 };
    let pt;
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2, d = VIEW * 0.85 + rand(0, 200);
      pt = { x: clamp(c.x + Math.cos(a) * d, 30, W - 30), y: clamp(c.y + Math.sin(a) * d, 30, H - 30) };
      if (!this.blocked(pt.x, pt.y, 30) && !this.inHazard(pt.x, pt.y)) break;
    }
    return pt;
  }

  // ---------- 3.0: 地形 ----------
  blocked(x, y, pad = 0) {
    return this.map.obstacles.some(o => x > o.x - pad && x < o.x + o.w + pad && y > o.y - pad && y < o.y + o.h + pad);
  }
  inHazard(x, y, pad = 0) { return this.map.hazards.some(h => (x - h.x) ** 2 + (y - h.y) ** 2 < (h.r + pad) ** 2); }
  // 円と壁の衝突を解決（押し出し）。ぶつかったら true
  collide(ent) {
    let hit = false;
    const r = ent.r || 10;
    for (const o of this.map.obstacles) {
      const cx = clamp(ent.x, o.x, o.x + o.w), cy = clamp(ent.y, o.y, o.y + o.h);
      let dx = ent.x - cx, dy = ent.y - cy;
      const dd = dx * dx + dy * dy;
      if (dd >= r * r) continue;
      hit = true;
      if (dd > 1e-6) { const d = Math.sqrt(dd); ent.x = cx + dx / d * r; ent.y = cy + dy / d * r; }
      else {
        // 中心が壁の内側：最も近い辺へ押し出す
        const l = ent.x - o.x, rr = o.x + o.w - ent.x, t = ent.y - o.y, b = o.y + o.h - ent.y, m = Math.min(l, rr, t, b);
        if (m === l) ent.x = o.x - r; else if (m === rr) ent.x = o.x + o.w + r; else if (m === t) ent.y = o.y - r; else ent.y = o.y + o.h + r;
      }
    }
    return hit;
  }

  spawnEnemy(type, x, y) {
    const def = ENEMIES[type];
    const dif = this.difficulty();
    if (x === undefined) ({ x, y } = this.edgePoint());
    const color = this.season ? this.season.colors[Object.keys(ENEMIES).indexOf(type) % this.season.colors.length] : def.color;
    if (type === 'swarm' && !this._swarming) {
      // 群れ：まとめて5体出現
      this._swarming = true;
      for (let k = 0; k < 4; k++) this.spawnEnemy('swarm', clamp(x + rand(-40, 40), 20, W - 20), clamp(y + rand(-40, 40), 20, H - 20));
      this._swarming = false;
    }
    const e = { id: uid++, type, x, y, r: def.r, hp: def.hp * dif.hp, side: Math.random() < 0.5 ? 1 : -1, maxHp: def.hp * dif.hp, sp: def.sp * dif.sp * rand(0.9, 1.1),
      dmg: def.dmg, color, xp: def.xp, score: def.score, cd: rand(1, 2.5), t: Math.random() * 10, flash: 0, tx: x, ty: y };
    this.enemies.push(e);
    return e;
  }

  spawnBoss(def, type = 'boss') {
    const hpMul = this.mode === 'online-coop' ? 1 + (this.players.length - 1) * 0.5 : this.mode === 'ai-coop' ? 1.4 : 1;
    const hp = Math.round(def.hp * hpMul);
    const sp = this.edgePoint();
    const e = { id: uid++, type, boss: true, name: def.name, x: sp.x, y: sp.y, r: def.r || 46, hp, maxHp: hp, sp: 70, dmg: 25,
      color: def.color, xp: 30, score: 1000, cd: 2, t: 0, pat: def.pat, patI: 0, flash: 0, spiral: 0, charge: 0, cvx: 0, cvy: 0, tx: W / 2, ty: -60 };
    this.enemies.push(e);
    this.boss = e;
    this.banner(`⚠ ${def.name}`);
    sfx('boss');
    this.shake = 14;
    return e;
  }

  // ∞ INFINITY CORE：HPは参加者の中で最も強い火力の約45秒分（最低5000）
  spawnInfBoss(tier = 1) {
    let power = 0;
    for (const p of this.players) {
      if (p.ctrl === 'remote') continue;
      const st = p.st, w = p.weapon || WEAPONS[0];
      const shots = (w.pellets || 1) + st.multi - 1 + st.back + st.side * 2;
      power = Math.max(power, st.dmg * shots * Math.max(1, st.rate) * (1 + st.crit * (st.critMul - 1)));
    }
    const hp = Math.min(1e290, Math.max(5000, power * 60) * tier);
    const e = this.spawnBoss({ ...INF_BOSS, name: INF_BOSS.name + (tier > 1 ? ` Ω${tier}` : ''), hp }, 'inf-boss');
    Object.assign(e, { inf: true, phase: 1, sp: 90, dmg: 0, beam: null, hole: 0, shieldT: 2, born: this.time, minTime: this.players.some(p => p.breaker) ? 20 : 60, dpsAcc: 0, dpsT: 0, evo: 0 });
    this.banner('⚠ ∞ INFINITY CORE ⚠ 攻撃は回避・無敵を貫通する');
    return e;
  }

  // ∞ボスのビームとブラックホール。ホストは自分とAI、協力のゲストは自分に適用する
  infBossFx(e, dt) {
    const targets = this.players.filter(p => p.alive && p.ctrl !== 'remote');
    if (e.beam) {
      const b = e.beam;
      if (b.warn > 0) b.warn -= dt;
      else {
        b.fire -= dt;
        const tgt = targets[0];
        if (tgt && !this.isGuest) { let da = Math.atan2(tgt.y - e.y, tgt.x - e.x) - b.a; da = Math.atan2(Math.sin(da), Math.cos(da)); b.a += clamp(da, -0.5 * dt, 0.5 * dt); }
        const cx = Math.cos(b.a), cy = Math.sin(b.a);
        for (const p of targets) {
          const px = p.x - e.x, py = p.y - e.y, along = px * cx + py * cy;
          if (along > 0 && Math.abs(px * cy - py * cx) < 34 + p.r) this.hurtPlayer(p, 0, e.x, e.y, 0.12);
        }
        if (b.fire <= 0) e.beam = null;
      }
    }
    if (e.hole > 0) {
      e.hole -= dt;
      for (const p of targets) {
        const dx = e.x - p.x, dy = e.y - p.y, d = Math.hypot(dx, dy) || 1;
        if (d < 1100 && !p.breaker) { const pull = (260 + e.phase * 60) * dt; p.x += dx / d * pull; p.y += dy / d * pull; }
        if (d < e.r + p.r + 20) this.hurtPlayer(p, 0, e.x, e.y, 0.1);
      }
    }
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
    if (this.mode === 'inf-raid') {
      if (!this.bossSpawned) { this.rushDelay -= dt; if (this.rushDelay <= 0) { this.bossSpawned = true; this.spawnInfBoss(1); } }
      else { this.spawnTimer -= dt; if (this.spawnTimer <= 0 && this.enemies.length < 10) { this.spawnTimer = 1.8; this.spawnEnemy(pick(['chaser', 'runner', 'tank', 'bomber', 'swarm', 'phase-stalker'])); } }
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
    this.infActive = this.enemies.some(e => e.inf);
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
      p.dashT = 0.16; p.dashCd = p.st.dashCd; p.inv = Math.max(p.inv, 0.25); p.dashHit = new Set();
      p.dvx = (mx || Math.cos(p.angle)) * 900; p.dvy = (my || Math.sin(p.angle)) * 900;
      if (p.ctrl === 'local') sfx('dash');
      this.burst(p.x, p.y, p.color, 10, 160);
    }
    if (p.dashT > 0) { p.dashT -= dt; p.vx = p.dvx; p.vy = p.dvy; }
    else {
      const acc = Math.min(1, dt * 14);
      // 設定「移動速度を固定」：強化に関係なく通常版の標準速度の1.25倍（自分の機体のみ）
      const spd = this.settings.fixedSpeed && p.ctrl === 'local' ? 260 * 1.25 : p.st.speed;
      p.vx += (mx * spd - p.vx) * acc;
      p.vy += (my * spd - p.vy) * acc;
    }
    p.x = clamp(p.x + p.vx * dt, p.r, W - p.r);
    p.y = clamp(p.y + p.vy * dt, p.r, H - p.r);
    this.collide(p);
    if (this.inHazard(p.x, p.y) && p.inv <= 0 && !(this.godMode && p.ctrl === 'local')) {
      p.hp -= 18 * dt; p.hazT = (p.hazT || 0) + dt;
      if (p.hazT > 0.3) { p.hazT = 0; this.burst(p.x, p.y, '#ff2a6d', 3, 90); }
      if (p.hp <= 0) { p.hp = 1; p.inv = 0; this.hurtPlayer(p, 5, p.x, p.y); }
    }
    if (!this.infActive) for (const h of this.map.heal) if ((p.x - h.x) ** 2 + (p.y - h.y) ** 2 < h.r * h.r) p.hp = Math.min(p.maxHp, p.hp + 12 * dt); // 聖域の回復エリア
    if (p.st.regen && !this.infActive) p.hp = Math.min(p.maxHp, p.hp + p.st.regen * dt);

    if (fire && p.fireCd <= 0) this.fire(p, dt);
    this.updateGadgets(p, dt);
    // AI CO-OP の味方AIは定期的にプレイヤーを回復（AI支援コアで強化）
    if (p.ctrl === 'ai' && this.mode === 'ai-coop' && this.local?.alive) {
      const lv = this.local.st.aiSupport;
      p.supportCd -= dt;
      if (p.supportCd <= 0) {
        p.supportCd = Math.max(1.35, 3.2 - lv * 0.3) * (lv ? 1 : 2.5);
        const me = this.local;
        if (!this.infActive) me.hp = Math.min(me.maxHp, me.hp + 9 + lv * 5);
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

  // 発射：1回ぶんの弾をまとめた「ボレー」を作る。上限なし（弾数・連射とも）
  fire(p, dt = 1 / 60) {
    // 連射間隔が1フレームより短いときは、その回数ぶんの威力を込める
    const per = 1 / p.st.rate, times = Math.max(1, (dt - p.fireCd) / per);
    p.fireCd = Math.max(p.fireCd + per * Math.ceil(times), per * 0.5);
    const w = p.weapon || WEAPONS[0], st = p.st;
    const n = (w.pellets || 1) + st.multi - 1;
    const rage = st.berserk && p.hp < p.maxHp * 0.5 ? 1 + st.berserk : 1;
    const V = [Math.round(p.x), Math.round(p.y), +p.angle.toFixed(3), n, +Math.min(w.spread || 0.12, Math.PI * 2 / n).toFixed(4), st.back, st.side,
      +(st.dmg * rage * (times > 1 ? times : 1)).toPrecision(6), Math.round(Math.min(st.bspeed, 1e9)), +(4 * st.bsize).toPrecision(5), st.pierce, w.kind || 0,
      Math.max(w.aoe || 0, st.aoe), Math.round((w.life || 1.4) * 100), (st.bounce || st.homing || st.split || st.burn || st.frost) ? { bo: st.bounce, ho: st.homing, sp: st.split, bu: st.burn, fr: st.frost } : 0, w.pellets ? 1 : 0];
    // オートエイム：全弾がそれぞれ近くの敵を狙う
    if (p.ctrl === 'local' && (this.settings.autoAim || st.auto) && this.hasEnemies) V.push(1);
    this.spawnVolley(V, p, true);
    if (p.ctrl === 'local') sfx('shoot');
    if (p.ctrl === 'local') this.outVol.push(V);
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
        visual: this.isGuest });
    };
    for (let k = 0; k < n; k++) mk(a + (k - (n - 1) / 2) * spread + (jit && own ? rand(-0.04, 0.04) : 0));
    const bs = Math.min(0.15, Math.PI / Math.max(1, back));
    for (let k = 0; k < back; k++) mk(a + Math.PI + (k - (back - 1) / 2) * bs);
    const ss = Math.min(0.15, (Math.PI / 2) / Math.max(1, side));
    for (let k = 0; k < side; k++) { mk(a + Math.PI / 2 - k * ss); mk(a - Math.PI / 2 + k * ss); }
  }

  // 1発ぶんの弾を作る（強化効果をすべて載せる）
  shoot(p, a, shots, mul = 1, from = null) {
    const w = p.weapon || WEAPONS[0], st = p.st;
    const crit = Math.random() < st.crit;
    const rage = st.berserk && p.hp < p.maxHp * 0.5 ? 1 + st.berserk : 1;
    const ox = from ? from.x : p.x + Math.cos(a) * 20, oy = from ? from.y : p.y + Math.sin(a) * 20;
    const b = { x: ox, y: oy, vx: Math.cos(a) * st.bspeed, vy: Math.sin(a) * st.bspeed,
      r: 4 * st.bsize, dmg: st.dmg * mul * rage * (crit ? st.critMul : 1) * (from ? 0.6 : 1), crit, pierce: st.pierce, owner: p.id, color: p.color, life: w.life || 1.4, hitIds: [],
      kind: w.kind || 0, aoe: Math.max(w.aoe || 0, st.aoe), fx: (st.bounce || st.homing || st.split || st.burn || st.frost) ? { bo: st.bounce, ho: st.homing, sp: st.split, bu: st.burn, fr: st.frost } : null };
    if (b.fx) b.bounce = st.bounce;
    if (this.isGuest) b.visual = true;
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
          this.shoot(p, Math.atan2(t.y - from.y, t.x - from.x), this.outShots, n, from);
        }
      }
    }
    if (!this.hasEnemies) return;
    if (st.orbit) {
      p.orbA += dt * 3;
      const n = st.orbit, boost = 1;
      for (let k = 0; k < n; k++) {
        const a = p.orbA + k / n * Math.PI * 2, ox = p.x + Math.cos(a) * 70, oy = p.y + Math.sin(a) * 70;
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
        this.rings.push({ x: p.x, y: p.y, r: 10, max: 150, color: p.color, life: 0.35 });
        for (const e of [...this.enemies]) if (Math.hypot(e.x - p.x, e.y - p.y) < 150 + e.r) this.hitEnemy(e, 25 * st.pulse, p.id);
      }
    }
    if (st.barrier) {
      p.barrierCd -= dt;
      if (p.barrierCd <= 0) { p.barrierCd = 24 / (1 + 0.5 * (st.barrier - 1)); if (p.shield < st.barrier) p.shield++; }
    }
    if (st.dashDmg && p.dashT > 0) {
      for (const e of [...this.enemies]) if (!p.dashHit.has(e.id) && Math.hypot(e.x - p.x, e.y - p.y) < e.r + p.r + 20) { p.dashHit.add(e.id); this.hitEnemy(e, st.dashDmg, p.id); }
    }
  }

  nova(p) {
    p.novaCd = p.st.novaCd;
    if (p.st.novaHeal && !this.infActive) p.hp = Math.min(p.maxHp, p.hp + p.st.novaHeal);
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
        if (e.inf) this.infBossFx(e, dt);
        if (me?.alive && d2(e, me) < (e.r + me.r) ** 2) this.hurtPlayer(me, e.boss ? 25 : (ENEMIES[e.type]?.dmg || 10), e.x, e.y);
      }
      return;
    }
    const alive = this.players.filter(p => p.alive);
    for (const e of this.enemies) {
      e.t += dt; e.flash -= dt;
      if (e.burnT > 0 && e.hp > 0) {
        e.burnT -= dt; e.hp -= e.burn * dt;
        if (Math.random() < dt * 6) this.parts.push({ x: e.x + rand(-e.r, e.r), y: e.y + rand(-e.r, e.r), vx: 0, vy: -40, life: 0.4, max: 0.4, size: 3, color: '#ff9f1c' });
        if (e.hp <= 0) { this.killEnemy(e, e.burnOwner); continue; }
      }
      const slowMul = (e.slowT > 0 ? (e.slowT -= dt, Math.max(0, 1 - e.slow)) : 1) * this.map.enemySlow; // 減速しきると停止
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
      } else if (e.type === 'bomber') {
        if (e.fuse > 0) {
          e.fuse -= dt; dx = 0; dy = 0;
          if (e.fuse <= 0) {
            e.hp = 0; this.burst(e.x, e.y, '#ff6b35', 30, 320); this.rings.push({ x: e.x, y: e.y, r: 10, max: 120, color: '#ff6b35', life: 0.35 }); sfx('kill');
            for (const p of alive) if (p.ctrl !== 'remote' && Math.hypot(p.x - e.x, p.y - e.y) < 120 + p.r) this.hurtPlayer(p, e.dmg, e.x, e.y);
            continue;
          }
        } else if (dist < 70) e.fuse = 0.6;
      } else if (e.type === 'healer') {
        if (dist < 300) { dx = -dx; dy = -dy; } else if (dist < 380) { dx *= 0.1; dy *= 0.1; }
        e.cd -= dt;
        if (e.cd <= 0) {
          e.cd = 2.5;
          this.rings.push({ x: e.x, y: e.y, r: 10, max: 200, color: '#7cffb2', life: 0.4 });
          for (const o of this.enemies) if (o !== e && !o.boss && d2(o, e) < 200 * 200) o.hp = Math.min(o.maxHp, o.hp + o.maxHp * 0.15);
        }
      } else if (e.type === 'runner') {
        const wob = Math.sin(e.t * 6) * 0.5; const t = dx; dx += -dy * wob; dy += t * wob;
      }
      // 壁にぶつかったら横へ回り込む
      if (e.stuck > 0) { e.stuck -= dt; const t = dx; dx = -dy * e.side + dx * 0.3; dy = t * e.side + dy * 0.3; }
      e.x += dx * e.sp * slowMul * dt; e.y += dy * e.sp * slowMul * dt;
      if (this.collide(e) && !(e.stuck > 0)) e.stuck = 0.5;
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
    this.enemies = this.enemies.filter(e => e.hp > 0 || e.boss);
    // 接触ダメージ
    for (const e of this.enemies) for (const p of this.players) {
      if (p.ctrl === 'remote' || !p.alive) continue;
      if (d2(e, p) < (e.r + p.r) ** 2) this.hurtPlayer(p, e.dmg, e.x, e.y);
    }
  }

  updateBoss(e, tgt, dt, dx, dy, dist) {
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
    for (let i = n0; i < this.ebullets.length; i++) this.ebullets[i].tru = TRUE_PCT + 0.02 * (e.phase - 1);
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
    else if (pat === 'beam') { e.beam = { a: aim, warn: 0.9, fire: 0.8 + e.phase * 0.3 }; e.cd = 2.6; }
    else if (pat === 'blackhole') { e.hole = 2.6; for (let k = 0; k < 24; k++) this.enemyShot(e.x, e.y, k / 24 * Math.PI * 2, 160, 14); }
    else if (pat === 'summon') { for (let k = 0; k < 4; k++) { const a = k / 4 * Math.PI * 2; this.spawnEnemy(pick(['chaser', 'runner']), e.x + Math.cos(a) * 80, e.y + Math.sin(a) * 80); } }
    sfx('eshot');
  }

  enemyShot(x, y, a, sp, dmg, r = 7) {
    this.ebullets.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r, dmg, life: 6 });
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
          const foes = duel ? this.players.filter(p => p.id !== b.owner && p.alive) : near(b.x, b.y, b.x, b.y, 520);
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
        b.x = clamp(b.x, 0, W); b.y = clamp(b.y, 0, H); b.bounce--; b.life += 0.4;
      }
      if (b.bounce > 0 && b.kind !== 3 && this.blocked(b.x, b.y)) {
        if (!this.blocked(b.x - b.vx * dt, b.y)) b.vx = -b.vx; else b.vy = -b.vy;
        b.x += b.vx * dt * 2; b.y += b.vy * dt * 2; b.bounce--; b.life += 0.4;
      }
      const ex = clamp(b.x, -20, W + 20), ey = clamp(b.y, -20, H + 20); // 判定は場内の範囲まで
      if (duel) {
        for (const p of this.players) {
          if (p.id === b.owner || !p.alive || p.ctrl === 'remote') continue;
          if (segHit(ox, oy, ex, ey, p.x, p.y, b.r + p.r)) { b.life = 0; this.hurtPlayer(p, b.dmg * 0.7, b.x, b.y); }
        }
      } else if (b.life > 0) {
        for (const e of near(ox, oy, ex, ey, b.r + maxR)) {
          if (e.hp <= 0 || b.hitIds.includes(e.id)) continue;
          if (!segHit(ox, oy, ex, ey, e.x, e.y, b.r + e.r)) continue;
          b.hitIds.push(e.id);
          if (b.visual) { this.burst(e.x, e.y, b.color, 3, 80); e.flash = 0.08; }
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
      if (b.life > 0 && b.kind !== 3 && this.blocked(b.x, b.y)) { b.life = 0; this.burst(b.x, b.y, b.color, 3, 80); if (b.aoe && !b.visual) this.explode(b); }
    }
    this.bullets = this.bullets.filter(b => b.life > 0);
    this.enemies = this.enemies.filter(e => e.hp > 0);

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

  // 弾以外のダメージ。協力ゲストはホストへ依頼する
  hitEnemy(e, dmg, owner) {
    if (!this.isGuest) { this.damageEnemy(e, dmg, owner, false, true); return; }
    e.flash = 0.08;
    (this.pendingHits ||= []).push([e.id, +dmg.toFixed(1)]);
  }

  // 分裂弾：命中した敵の近くにいる m 体へ破片が飛ぶ（m は上限なし。破片は即着弾として計算）
  shrapnel(src, b, m) {
    const list = this.enemies.filter(o => o !== src && o.hp > 0 && d2(o, src) < 240 * 240).sort((x, y) => d2(x, src) - d2(y, src));
    const hits = list.slice(0, m), extra = m > list.length && list.length ? m / list.length : 1;
    for (const o of hits) { this.zaps.push({ x1: src.x, y1: src.y, x2: o.x, y2: o.y, life: 0.12 }); this.damageEnemy(o, b.dmg * 0.4 * extra, b.owner, false, true); }
  }

  // ミサイルの爆風
  explode(b, hit = null) {
    this.rings.push({ x: b.x, y: b.y, r: 10, max: b.aoe, color: b.color, life: 0.3 });
    for (const o of [...this.enemies]) if (o !== hit && Math.hypot(o.x - b.x, o.y - b.y) < b.aoe + o.r) this.damageEnemy(o, b.dmg * 0.6, b.owner, false, true);
  }

  // ∞ボスの適応進化：60秒未満で倒されそうなら最大HPを増やす（比率は維持）
  infAdapt(e, dmg) {
    if (!(dmg > 0)) return 0;
    dmg = Math.min(dmg, 1e300);
    const left = e.minTime - (this.time - e.born);
    if (left <= 0) return dmg;
    e.dpsAcc += dmg;
    const dps = e.dpsAcc / Math.max(1, this.time - e.dpsT);
    if (this.time - e.dpsT > 2) { e.dpsT = this.time - 1; e.dpsAcc = dps; }
    if (e.hp - dmg <= 0 || e.hp / dps < left * 0.5) {
      const need = Math.max(e.maxHp * 2, dps * left * 1.5, dmg * 30);
      const nm = Math.min(1e305, need), ratio = Math.max(e.hp / e.maxHp, 0.05);
      if (isFinite(nm) && nm > e.maxHp) {
        e.maxHp = nm; e.hp = nm * ratio; e.evo++;
        if (e.evo % 5 === 1) { this.banner('∞ 適応進化'); this.rings.push({ x: e.x, y: e.y, r: 10, max: 400, color: '#ffe66d', life: 0.4 }); }
      }
    }
    return dmg;
  }

  damageEnemy(e, dmg, owner, crit, chained = false) {
    if (e.hp <= 0) return;
    if (e.shieldT > 0 && !this.players.find(p => p.id === owner)?.breaker) { e.flash = 0.04; return; } // ∞ボスの登場・フェーズ移行時の無敵
    if (e.inf) dmg = this.infAdapt(e, dmg);
    e.hp -= dmg; e.flash = 0.08;
    const src = this.players.find(p => p.id === owner);
    if (src?.st.leech && !this.infActive && src.alive && src.ctrl !== 'remote') src.hp = Math.min(src.maxHp, src.hp + dmg * src.st.leech);
    if (src?.st.execute && !e.boss && e.hp > 0 && e.hp < e.maxHp * src.st.execute) { e.hp = 0; this.texts.push({ x: e.x, y: e.y - e.r, text: 'EXECUTE', life: 0.6, color: '#ff4d6d' }); }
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
    if (killer?.alive && !this.infActive && killer.st.vamp && Math.random() < killer.st.vamp) killer.hp = Math.min(killer.maxHp, killer.hp + 5);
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
      this.shake = 20; this.bossKills++;
      if (e.inf) { this.infKills++; this.score += 50000; this.ebullets = []; }
      if (e.inf && this.mode === 'inf-raid') { this.finish(true); return; }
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

  hurtPlayer(p, dmg, sx, sy, tru = 0) {
    if (!p.alive) return;
    if (this.godMode && p.ctrl === 'local') return;
    if (tru) {
      // 真ダメージ：回避・装甲・シールド・無敵時間を無視（専用の短い無敵だけ）
      if ((p.tinv || 0) > this.time) return;
      p.tinv = this.time + (p.breaker ? 0.8 : 0.35);
      p.hp -= Math.max(dmg, p.maxHp * tru) * (p.breaker ? 0.5 : 1);
      this.burst(p.x, p.y, '#ffe66d', 10, 200);
      if (p.ctrl === 'local') { sfx('hurt'); this.shake = Math.max(this.shake, 9); this.hooks.onHurt?.(); }
      if (p.hp > 0) return;
      p.hp = 0; p.alive = false; // 真ダメージでは復活しない
      this.burst(p.x, p.y, p.color, 40, 300);
      if (DUEL_MODES.has(this.mode)) this.roundLost(p);
      if (p.ctrl === 'local') this.send({ k: 'dead', id: p.id });
      return;
    }
    if (p.inv > 0) return;
    if (p.shield > 0) {
      p.shield--; p.inv = 1.2;
      this.rings.push({ x: p.x, y: p.y, r: 10, max: 60, color: '#65f4ff', life: 0.3 });
      if (p.ctrl === 'local') this.banner('SHIELD!');
      return;
    }
    if (p.st.dodge && Math.random() < p.st.dodge) {
      p.inv = 0.25; this.texts.push({ x: p.x, y: p.y - 24, text: 'MISS', life: 0.5, color: '#65f4ff' });
      return;
    }
    dmg = Math.max(1, dmg - p.st.armor);
    if (p.st.thorns && this.hasEnemies) {
      for (const e of [...this.enemies]) if (Math.hypot(e.x - p.x, e.y - p.y) < 160 + e.r) this.hitEnemy(e, p.st.thorns, p.id);
    }
    p.hp -= dmg; p.inv = 0.6 * (1 + p.st.phase);
    this.burst(p.x, p.y, '#ff4d6d', 8, 160);
    if (p.ctrl === 'local') { sfx('hurt'); this.shake = Math.max(this.shake, 7); this.hooks.onHurt?.(); }
    if (p.ctrl === 'local' && !this.firstHitWave) this.firstHitWave = this.wave || 1;
    if (p.hp <= 0 && p.revives > 0) {
      p.revives--; p.hp = p.maxHp * 0.5; p.inv = 2;
      this.rings.push({ x: p.x, y: p.y, r: 10, max: 120, color: '#ffe66d', life: 0.45 });
      if (p.ctrl === 'local') this.banner('SECOND WIND!');
      return;
    }
    if (p.hp <= 0) {
      p.hp = 0; p.alive = false;
      this.burst(p.x, p.y, p.color, 40, 300);
      if (DUEL_MODES.has(this.mode)) this.roundLost(p);
      if (p.ctrl === 'local') this.send({ k: 'dead', id: p.id });
    }
  }

  // ---------- 対戦ラウンド ----------
  // ラウンド判定は「最後の1人」まで。オンラインではホストが判定して全員に通知する
  roundLost() { this.checkRound(); }

  checkRound() {
    if (!this.duel || this.duel.pause > 0 || this.over) return;
    const alive = this.players.filter(p => p.alive);
    if (alive.length > 1) return;
    if (this.mode === 'online-duel' && !this.isHost) return;
    const wid = alive[0]?.id || null;
    this.send({ k: 'round', r: this.duel.round, w: wid });
    this.applyRound(wid);
  }

  applyRound(wid) {
    const winner = this.players.find(p => p.id === wid);
    if (winner) this.duel.scores[winner.id] = (this.duel.scores[winner.id] || 0) + 1;
    if (winner && this.duel.scores[winner.id] >= ROUNDS_TO_WIN) {
      const won = winner.ctrl === 'local';
      this.duel.pause = 99;
      this.banner(`${winner.name} WINS!`);
      const gen = this.gen;
      setTimeout(() => { if (this.gen === gen) this.finish(won); }, 900);
      return;
    }
    this.duel.round++;
    this.duel.pause = 1.6;
    this.banner(`${winner ? winner.name + ' WINS ROUND' : 'DRAW'} · ROUND ${this.duel.round}`);
    const gen = this.gen, round = this.duel.round;
    setTimeout(() => {
      if (!this.running || this.gen !== gen) return;
      for (const p of this.players) { p.hp = p.maxHp; p.alive = true; p.inv = 1; p.spectator = false; }
      this.bullets = [];
      this.placePlayers();
      // ラウンド毎に全員へ同じ強化を1つ付与（対戦にも成長要素）
      const pool = UPGRADES.filter(u => !u.pve && !u.coop && !['auto', 'magnet', 'nova', 'regen', 'nano', 'secondwind'].includes(u.id));
      const up = pool[(round * 5) % pool.length]; // 全クライアントで同じ強化になるよう決定的に選ぶ
      for (const p of this.players) this.applyUpgradeTo(p, up);
      this.banner(`ROUND ${round} · 全員に ${up.name}`);
    }, 1100);
  }

  // 途中参加：プレイ中のゲームに新しいプレイヤーを加える
  addPlayer(r) {
    if (this.players.some(p => p.id === r.id)) return null;
    const p = makePlayer({ id: r.id, name: r.name, ctrl: r.id === this.selfId ? 'local' : 'remote', color: PLAYER_COLORS[this.players.length % 10], x: W / 2, y: H / 2 });
    applyLoadout(p, {});
    if (this.duel) { this.duel.scores[p.id] = 0; p.alive = false; p.spectator = true; } // 対戦は次のラウンドから参加
    this.players.push(p);
    this.banner(`${r.name} が参加しました`);
    return p;
  }

  // ホストが抜けたとき、残ったプレイヤーが敵の管理を引き継ぐ
  promoteHost() {
    if (this.isHost) return;
    this.isHost = true;
    for (const e of this.enemies) {
      const def = ENEMIES[e.type] || ENEMIES.chaser;
      e.x = e.tx ?? e.x; e.y = e.ty ?? e.y;
      if (e.boss) Object.assign(e, { sp: e.sp || 70, dmg: e.dmg || 25, cd: 2, pat: e.pat || ['ring', 'spread', 'spiral'], patI: 0, spiral: 0, charge: 0, xp: 30, score: 1000 });
      else Object.assign(e, { sp: e.sp || def.sp, dmg: e.dmg || def.dmg, cd: e.cd ?? rand(1, 2.5), xp: def.xp, score: def.score, side: e.side || 1 });
      e.t ||= 0;
    }
    this.ebullets = this.ebullets.map(b => ({ ...b, life: 6 }));
    if (!this.spawnLeft && !this.enemies.length) this.waveDelay = 2;
    this.banner('ホストを引き継ぎました');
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
    if (this.settings.noLevelUp && lead.ctrl === 'local') return; // 設定「レベルアップ無効」
    lead.xp += v * this.xpMul * (1 + lead.st.xpBonus);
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
    const pool = UPGRADES.filter(u => (!u.max || (p.ups[u.id] || 0) < u.max) && (!u.coop || this.mode === 'ai-coop') && (!u.pve || this.hasEnemies));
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
    } else if (this.mode === 'inf-raid') {
      title = win ? 'INFINITY CLEARED' : 'GAME OVER';
      sub = win ? `∞ INFINITY CORE を撃破！ 撃破 ${this.kills}` : `∞ INFINITY CORE に敗北 · 撃破 ${this.kills}`;
    } else if (this.mode === 'daily') {
      title = win ? 'DAILY CLEAR' : 'GAME OVER';
      sub = win ? `デイリーチャレンジ達成！ WAVE ${this.wave}` : `WAVE ${this.wave}/${DAILY_GOAL} · 撃破 ${this.kills}`;
    } else if (this.mode === 'boss-rush') {
      title = 'GAME OVER'; sub = `ボス撃破 ${this.rushCount} · スコア ${this.score}`;
    } else {
      title = 'GAME OVER'; sub = `WAVE ${this.wave} · 撃破 ${this.kills} · スコア ${this.score}`;
    }
    sfx(win ? 'win' : 'lose');
    if (this.mode === 'online-coop' && this.isHost) this.send({ k: 'over', title, sub });
    this.result = { win, title, sub, mode: this.mode, score: this.score, wave: this.wave, stage: this.stageIndex, season: this.season?.id, rush: this.rushCount,
      kills: this.kills, bossKills: this.bossKills, infBoss: this.infKills, level: this.local?.level || 1, map: this.map.id,
      noHitWave: this.firstHitWave ? this.firstHitWave - 1 : this.wave };
    this.result.coins = Math.floor(Math.min(this.score, 1e7) / 40) + this.kills + this.bossKills * 50 + this.infKills * 3000;
    this.hooks.onOver?.(this.result);
  }

  stop() { this.running = false; }

  // ---------- ネットワーク ----------
  send(msg) { if (this.net && this.mode?.startsWith('online')) this.net.game(msg); }

  updateNet(dt) {
    if (!this.net) { this.outVol.length = 0; this.outShots.length = 0; return; }
    this.netTimer -= dt;
    const me = this.local;
    if (this.netTimer <= 0 && me) {
      this.netTimer = 1 / 20;
      this.send({ k: 'p', id: me.id, x: Math.round(me.x), y: Math.round(me.y), a: +me.angle.toFixed(2), hp: Math.round(me.hp), m: me.maxHp, al: me.alive ? 1 : 0, lv: me.level, sh: me.shape });
    }
    if (me && (this.outVol.length || this.outShots.length) && this.flushT <= 0) {
      // 弾は 20Hz でまとめて送る（Lv100 の大量発射でも通信が詰まらない）
      if (this.outVol.length) this.send({ k: 'vs', id: me.id, v: this.outVol });
      if (this.outShots.length) this.send({ k: 'shot', id: me.id, b: this.outShots });
      this.outVol = []; this.outShots = [];
      this.flushT = 1 / 20;
    }
    this.flushT = (this.flushT || 0) - dt;
    if (this.pendingHits?.length) { this.send({ k: 'hit', id: me?.id, h: this.pendingHits.slice(0, 60) }); this.pendingHits = []; }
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
          return [e.id, e.type, Math.round(e.x), Math.round(e.y), num(e.hp), num(e.maxHp), e.r, e.color, e.boss ? e.name : 0];
        }), full,
          eb: this.ebullets.slice(0, 200).map(b => [Math.round(b.x), Math.round(b.y), Math.round(b.vx), Math.round(b.vy), b.r, b.dmg, b.tru || 0]),
          bf: this.boss?.inf ? [this.boss.beam ? +this.boss.beam.a.toFixed(3) : null, this.boss.beam?.warn || 0, this.boss.beam?.fire || 0, this.boss.hole, this.boss.phase, this.boss.shieldT] : 0,
          wave: this.wave, score: this.score, kills: this.kills, xp: this.xpPool });
      }
    }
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
      const wasAlive = p.alive; p.alive = !!msg.al;
      if (wasAlive && !p.alive) this.burst(p.x, p.y, p.color, 40, 300);
    } else if (msg.k === 'shot' && p && p.ctrl === 'remote' && Array.isArray(msg.b) && (INFINITY || !DUEL_MODES.has(this.mode) || msg.b.every(s => s[4] <= 1e7))) {
      for (const s of msg.b) this.bullets.push({ x: s[0], y: s[1], vx: s[2], vy: s[3], dmg: s[4], pierce: s[5], r: s[6], owner: p.id, color: p.color,
        kind: s[7] || 0, aoe: s[8] || 0, life: s[9] ? s[9] / 100 : 1.4, hitIds: [], fx: s[10] || null, bounce: s[10]?.bo || 0,
        visual: this.isGuest });
    } else if (msg.k === 'vs' && p && p.ctrl === 'remote' && Array.isArray(msg.v)) {
      for (const V of msg.v) if (Array.isArray(V) && V.length >= 15 && this.saneVolley(V)) this.spawnVolley(V, p, false);
    } else if (msg.k === 'hit' && this.isHost && this.mode === 'online-coop' && Array.isArray(msg.h)) {
      for (const [id, dmg] of msg.h) { const e = this.enemies.find(x => x.id === id); if (e && dmg > 0 && (INFINITY ? dmg <= 1e300 : dmg < 1e5)) this.damageEnemy(e, dmg, msg.id, false, true); }
    } else if (msg.k === 'nova' && p && p.ctrl === 'remote') {
      this.rings.push({ x: msg.x, y: msg.y, r: 10, max: 260, color: p.color, life: 0.45 });
      this.applyNova(p.id, msg.x, msg.y, msg.d);
    } else if (msg.k === 'dead' && p && DUEL_MODES.has(this.mode)) {
      p.alive = false; p.hp = 0;
      this.checkRound();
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
          Object.assign(e, { tx: row[1], ty: row[2], hp: row[3] }); if (e.boss) boss = e; next.push(e); continue;
        }
        const [id, type, x, y, hp, maxHp, r, color, bossName] = row;
        let e = map.get(id);
        if (!e) e = { id, type, x, y, r, color, flash: 0, t: 0 };
        if (e.hp !== undefined && hp < e.hp) e.flash = 0.08;
        Object.assign(e, { tx: x, ty: y, hp, maxHp, r, color, boss: !!bossName, name: bossName || undefined });
        if (bossName) boss = e;
        next.push(e);
      }
      for (const e of this.enemies) if (!next.some(n => n.id === e.id)) this.burst(e.x, e.y, e.color, 12, 200);
      this.enemies = next; this.boss = boss;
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
      // 1人だけ残ったら勝利。それ以外は続行
      if (this.players.length <= 1) { this.duel.pause = 99; this.finish(true); }
      else this.checkRound();
    }
  }

  // ---------- エフェクト ----------
  // オートエイム：照準方向 ±75° 以内で最も近い敵
  // 全弾オートエイム用：近い順の敵リスト（見つからなければ null）
  aimTargets(x, y, count) {
    const list = [];
    for (const e of this.enemies) { const d = (e.x - x) ** 2 + (e.y - y) ** 2; if (d < 900 * 900) list.push([d, e]); }
    if (!list.length) return null;
    list.sort((a, b) => a[0] - b[0]);
    return list.slice(0, Math.max(1, Math.min(count, 64))).map(v => v[1]);
  }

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
      map: this.map.id, loadout: this.loadout, daily: this.daily, bossKills: this.bossKills, firstHitWave: this.firstHitWave,
      score: this.score, kills: this.kills, wave: this.wave, stageKills: this.stageKills, bossSpawned: this.bossSpawned,
      rushCount: this.rushCount, hiddenBossDone: this.hiddenBossDone, spawnLeft: this.spawnLeft, time: this.time,
      players: this.players.map(p => Object.fromEntries(keep.map(k => [k, p[k]]))),
      enemies: this.enemies.map(e => ({ ...e })), gems: this.gems.map(g => ({ ...g })),
    };
  }

  restore(d) {
    this.start(d.mode, { stage: d.stage, season: d.season, map: d.map, loadout: d.loadout, daily: d.daily });
    for (const k of ['bossKills', 'firstHitWave', 'score', 'kills', 'wave', 'stageKills', 'bossSpawned', 'rushCount', 'hiddenBossDone', 'spawnLeft', 'time']) if (d[k] !== undefined) this[k] = d[k];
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
    else if (this.mode === 'inf-raid') label = this.boss?.inf ? `∞ PHASE ${this.boss.phase}` : '∞ INFINITE RAID';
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
    for (const h of this.map.hazards) {
      c.fillStyle = `rgba(255,42,109,${0.12 + Math.sin(this.time * 3) * 0.05})`; c.strokeStyle = 'rgba(255,42,109,.6)'; c.lineWidth = 2;
      c.setLineDash([10, 10]); c.beginPath(); c.arc(h.x, h.y, h.r, 0, Math.PI * 2); c.fill(); c.stroke(); c.setLineDash([]);
    }
    for (const h of this.map.heal) {
      c.fillStyle = `rgba(124,255,178,${0.12 + Math.sin(this.time * 2) * 0.04})`; c.strokeStyle = 'rgba(124,255,178,.6)'; c.lineWidth = 2;
      c.beginPath(); c.arc(h.x, h.y, h.r, 0, Math.PI * 2); c.fill(); c.stroke();
    }
    for (const o of this.map.obstacles) {
      c.fillStyle = '#121838'; c.fillRect(o.x, o.y, o.w, o.h);
      c.strokeStyle = 'rgba(160,196,255,.75)'; c.lineWidth = 2; c.strokeRect(o.x + 1, o.y + 1, o.w - 2, o.h - 2);
    }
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
    for (const e of this.enemies) if (e.inf) this.drawInfFx(c, e);
    for (const p of this.players) this.drawPlayer(c, p);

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
      const n = p.st.orbit;
      c.fillStyle = p.color;
      for (let k = 0; k < n; k++) { const a = p.orbA + k / n * Math.PI * 2; c.beginPath(); c.arc(p.x + Math.cos(a) * 70, p.y + Math.sin(a) * 70, 7, 0, Math.PI * 2); c.fill(); }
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
    if (!e.boss && e.hp < e.maxHp) {
      c.fillStyle = 'rgba(255,255,255,.15)'; c.fillRect(e.x - e.r, e.y - e.r - 8, e.r * 2, 3);
      c.fillStyle = e.color; c.fillRect(e.x - e.r, e.y - e.r - 8, e.r * 2 * Math.max(0, e.hp / e.maxHp), 3);
    }
  }
}
