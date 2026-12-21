// ゲーム本体：シミュレーションと描画
import { W, H, VIEW, SEASONS, RUSH_BOSSES, ENEMIES, UPGRADES, STAGES, HIDDEN_BOSS, PLAYER_COLORS,
  WEAPONS, SHIPS, mapById, NEW_BOSSES, DAILY_GOAL, MAXTUNE_LEVEL, INF_VALUE, INFINITY } from './data.js?v=6.0.0';
import { sfx } from './audio.js?v=6.0.0';
import { rand, pick, clamp, d2, ids, mixin, DUEL_MODES } from './shared.js?v=6.0.0';
import { RenderMixin } from './render2d.js?v=6.0.0';
import { NetMixin } from './gamenet.js?v=6.0.0';
import { CombatMixin } from './combat.js?v=6.0.0';
import { BossMixin } from './bosses.js?v=6.0.0';
import { SkillMixin } from './skills.js?v=6.0.0';
import { RogueMixin } from './rogue.js?v=6.0.0';
import { ModeMixin } from './modes.js?v=6.0.0';
import { CHAPTER1, ROGUE_FLOORS, skillOf } from './content.js?v=6.0.0';
import { aiControl } from './ai.js?v=6.0.0';


export const MODE_NAMES = {
  survival: 'SURVIVAL', 'boss-rush': 'BOSS RUSH', seasonal: 'SEASONAL RAID', story: 'STORY', demo: 'AI DEMO', 'ai-coop': 'AI CO-OP',
  'ai-versus': 'AI VERSUS', 'online-coop': 'ONLINE CO-OP', 'online-duel': 'ONLINE DUEL', daily: 'DAILY CHALLENGE',
  'inf-raid': '∞ INFINITE RAID', 'inf-tower': '∞ TOWER', rogue: 'NEON ROGUE', 'ai-team': 'AI TEAM 3v3', tutorial: 'TUTORIAL',
};
// インフィニティ専用ボス。強化Lv100の相手を想定し、HPはプレイヤーの火力に合わせて決まり、
// 攻撃は回避・装甲・シールド・長い無敵時間を貫通する「真ダメージ」（最大HPの割合）
export const INF_BOSS = { name: '∞ INFINITY CORE', color: '#ffe66d', r: 70,
  pat: ['beam', 'ring', 'blackhole', 'spiral', 'wall', 'beam', 'orbit', 'summon'] };
// ウェーブ制で進むモード
const WAVE_MODES = new Set(['survival', 'demo', 'ai-coop', 'online-coop', 'seasonal', 'daily']);
export const TEAMS = [{ name: '青チーム', color: '#4cc9f0' }, { name: '赤チーム', color: '#ff6b6b' }];
// セーブ（チェックポイント）対象のモード
export const SAVE_MODES = new Set(['survival', 'story', 'seasonal', 'boss-rush', 'ai-coop', 'rogue']);
const ROUNDS_TO_WIN = 3;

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
    evo: {}, skillCd: 0, skillCdMax: 1, skT: 0, overT: 0, cnt: { dash: 0, nova: 0, skill: 0 },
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
    this.setMap('grid'); this.mapKey = '';
    this.rogue = null; this.tut = null; this.teams = false; this.towerFloor = 0; this.decoys = []; this.slowWorldT = 0; this.slowmo = 0;
    this.pendingHits = []; this.hitAgg = null; this.choosing = false; this.sentIds = null; this.fullT = 0;
  }

  // マップは複製して使う（ボスが地形を変えても元データは変わらない）
  setMap(id) { const m = mapById(id); this.map = { ...m, obstacles: [...m.obstacles], hazards: [...m.hazards], ver: 0 }; }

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
    this.setMap(opts.map || this.stage?.map || 'grid');
    this.teams = mode === 'ai-team' || (mode === 'online-duel' && !!opts.teams);
    this.daily = mode === 'daily' ? opts.daily : null;
    this.loadout = opts.loadout || null;
    const lo = { ...(opts.loadout || {}), useShipColor: !mode.startsWith('online') };
    // 通常版の対戦は公平に：永続強化・最強アイテム・マキシマムチューンは無効（インフィニティは制限なし）
    // ローグは両エディションとも全員同じ条件で始める
    if ((DUEL_MODES.has(mode) && !INFINITY) || mode === 'rogue') {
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
        if (this.teams) this.setTeam(p, r.team ?? i % 2);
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
      if (mode === 'ai-team') {
        [['ALLY-1', 0], ['ALLY-2', 0], ['ENEMY-1', 1], ['ENEMY-2', 1], ['ENEMY-3', 1]].forEach(([name, team], i) => { mk(name, TEAMS[team].color); const a = this.players.at(-1); a.id = 'ai' + (i + 1); this.setTeam(a, team); });
        this.setTeam(me, 0);
      }
    }
    this.placePlayers();
    if (DUEL_MODES.has(mode)) {
      this.duel = { scores: this.teams ? { t0: 0, t1: 0 } : Object.fromEntries(this.players.map(p => [p.id, 0])), pause: 1.2, round: 1 };
      this.banner('ROUND 1');
    } else if (mode === 'story') {
      this.banner(`STAGE ${this.stageIndex + 1}: ${this.stage.name}`);
    } else if (mode === 'rogue') {
      this.startRogue();
    } else if (mode === 'tutorial') {
      this.startTutorial();
    } else if (mode === 'inf-tower') {
      this.rushDelay = 2.5; this.banner('∞ TOWER · 登れるところまで登れ');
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
    if (this.rogue) this.rogueShow('map', '最初の部屋を選ぼう');
  }

  setTeam(p, t) { p.team = t; p.color = TEAMS[t].color; }

  placePlayers() {
    const n = this.players.length;
    this.players.forEach((p, i) => {
      if (this.teams) {
        const mates = this.players.filter(q => q.team === p.team), k = mates.indexOf(p);
        p.x = W / 2 + (p.team ? 520 : -520); p.y = H / 2 + (k - (mates.length - 1) / 2) * 130; p.angle = p.team ? Math.PI : 0; this.collide(p);
      } else if (DUEL_MODES.has(this.mode) && n <= 2) {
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
    if (this.rogue) return { hp: 1.22 ** this.rogueFloor, sp: 1 + Math.min(0.6, this.rogueFloor * 0.045) };
    const w = Math.max(1, this.wave);
    const fast = this.daily?.mod === 'fast' ? 1.35 : 1;
    const party = this.mode === 'online-coop' ? 1 + (this.players.length - 1) * 0.35 : this.mode === 'ai-coop' ? 1.3 : 1;
    return { hp: (1 + (w - 1) * 0.16) * party, sp: (1 + Math.min(0.8, (w - 1) * 0.03)) * fast };
  }

  enemyMix() {
    if (this.stage) return this.stage.mix;
    const w = this.rogue ? this.rogueFloor + 1 : this.wave, mix = ['chaser', 'chaser'];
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
  inHazard(x, y, pad = 0) { return this.map.hazards.some(h => !(h.warn > 0) && (x - h.x) ** 2 + (y - h.y) ** 2 < (h.r + pad) ** 2); }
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
    const e = { id: ids.n++, type, x, y, r: def.r, hp: def.hp * dif.hp, side: Math.random() < 0.5 ? 1 : -1, maxHp: def.hp * dif.hp, sp: def.sp * dif.sp * rand(0.9, 1.1),
      dmg: def.dmg, color, xp: def.xp, score: def.score, cd: rand(1, 2.5), t: Math.random() * 10, flash: 0, tx: x, ty: y };
    this.enemies.push(e);
    return e;
  }

  spawnBoss(def, type = 'boss') {
    const hpMul = this.mode === 'online-coop' ? 1 + (this.players.length - 1) * 0.5 : this.mode === 'ai-coop' ? 1.4 : 1;
    const hp = Math.round(def.hp * hpMul);
    const sp = this.edgePoint();
    const e = { id: ids.n++, type, boss: true, name: def.name, x: sp.x, y: sp.y, r: def.r || 46, hp, maxHp: hp, sp: 70, dmg: 25,
      color: def.color, xp: 30, score: 1000, cd: 2, t: 0, pat: def.pat, patI: 0, flash: 0, spiral: 0, charge: 0, cvx: 0, cvy: 0, tx: W / 2, ty: -60, kind: def.kind, hint: def.hint };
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
    if (this.rogue) { this.updateRogue(dt); return; }
    if (this.tut) { this.updateTutorial(dt); return; }
    if (this.mode === 'inf-tower') { this.updateTower(dt); return; }
    if (this.mode === 'story') {
      if (!this.bossSpawned) {
        this.spawnTimer -= dt;
        const cap = Math.min(32, 10 + this.stageIndex * 3);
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
    // ボス撃破の瞬間だけスローモーション（オフラインのみ）
    if (this.slowmo > 0) { this.slowmo -= dt; dt *= 0.3; }
    this.time += dt;
    if (this.slowWorldT > 0) this.slowWorldT -= dt;
    this.infActive = this.enemies.some(e => e.inf);
    if (this.duel && this.duel.pause > 0) {
      this.duel.pause -= dt;
      this.updateEffects(dt);
      return;
    }
    this.updateSpawning(dt);
    if (!this.running || this.paused) return; // 部屋の移動・クリアで止まった
    if (this.map.ver) this.updateTerrain(dt);
    for (const p of this.players) { this.updateSkill(p, dt); this.updatePlayer(p, dt); }
    if (this.decoys.length) this.updateDecoys(dt);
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
    let mx = 0, my = 0, ax = p.x + Math.cos(p.angle), ay = p.y + Math.sin(p.angle), fire = false, dash = false, nova = false, skill = false;
    if (p.ctrl === 'local') {
      const i = this.input;
      mx = i.mx; my = i.my; fire = i.firing; dash = i.dash; nova = i.nova; skill = i.skill;
      i.dash = false; i.nova = false; i.skill = false;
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
      mx = c.mx; my = c.my; ax = c.ax; ay = c.ay; fire = c.fire; dash = c.dash; nova = c.nova; skill = c.skill;
    }
    const len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }
    p.angle = Math.atan2(ay - p.y, ax - p.x);

    p.dashCd -= dt; p.novaCd -= dt; p.inv -= dt; p.fireCd -= dt; p.overT -= dt;
    if (dash && p.dashCd <= 0 && (mx || my)) {
      p.dashT = 0.16; p.dashCd = p.st.dashCd; p.inv = Math.max(p.inv, 0.25); p.dashHit = new Set(); p.cnt.dash++;
      if (p.evo.afterimage) { p.inv = Math.max(p.inv, 0.55); this.decoys.push({ x: p.x, y: p.y, t: 0.45, owner: p.id, color: p.color }); }
      p.dvx = (mx || Math.cos(p.angle)) * 900; p.dvy = (my || Math.sin(p.angle)) * 900;
      if (p.ctrl === 'local') sfx('dash');
      this.burst(p.x, p.y, p.color, 10, 160);
    }
    if (p.dashT > 0) { p.dashT -= dt; p.vx = p.dvx; p.vy = p.dvy; }
    else {
      const acc = Math.min(1, dt * 14);
      // 設定「移動速度を固定」：強化に関係なく通常版の標準速度の1.25倍（自分の機体のみ）
      const spd = this.settings.fixedSpeed && p.ctrl === 'local' ? 260 * 1.25 : p.st.speed * (p.skId === 'slow' && p.skT > 0 && !this.hasEnemies ? 1.5 : 1);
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
    if (skill) this.useSkill(p);
  }

  threatTarget(p) {
    let best = null, bs = Infinity;
    const foes = this.hasEnemies ? this.enemies : this.foesOf(p);
    for (const e of foes) {
      const dd = Math.sqrt(d2(p, e));
      if (dd > 700) continue;
      const s = dd - (e.boss ? 120 : 0) - (e.type === 'sniper' ? 80 : 0);
      if (s < bs) { bs = s; best = e; }
    }
    return best;
  }

  nova(p) {
    p.novaCd = p.st.novaCd; p.cnt.nova++;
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
    if (op?.evo.absolute && this.hasEnemies) {
      this.rings.push({ x, y, r: 10, max: VIEW * 0.8, color: '#a8f0ff', life: 0.45 });
      for (const e of this.enemies) if (Math.hypot(e.x - x, e.y - y) < VIEW * 0.8) e.frzT = 3;
    }
    if (this.hasEnemies) {
      for (const e of this.enemies) {
        const dd = Math.hypot(e.x - x, e.y - y);
        if (dd < 260 + e.r) {
          this.damageEnemy(e, dmg, owner);
          if (!e.boss && !e.parent && dd > 0) { e.x += (e.x - x) / dd * 60; e.y += (e.y - y) / dd * 60; }
        }
      }
    }
  }

  updateEnemies(dt) {
    if (this.slowWorldT > 0 && !this.isGuest) dt *= 0.35; // タイムスロー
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
        e.burnT -= dt; if (!e.locked) e.hp -= e.burn * dt;
        if (Math.random() < dt * 6) this.parts.push({ x: e.x + rand(-e.r, e.r), y: e.y + rand(-e.r, e.r), vx: 0, vy: -40, life: 0.4, max: 0.4, size: 3, color: '#ff9f1c' });
        if (e.hp <= 0) { this.killEnemy(e, e.burnOwner); continue; }
      }
      if (!e.boss && e.frzT > 0) { e.frzT -= dt; continue; } // 凍結
      const slowMul = (e.slowT > 0 ? (e.slowT -= dt, Math.max(0, 1 - e.slow)) : 1) * this.map.enemySlow; // 減速しきると停止
      let tgt = null, best = Infinity;
      for (const p of alive) { const v = d2(e, p); if (v < best) { best = v; tgt = p; } }
      if (!tgt) { tgt = { x: W / 2, y: H / 2 }; best = d2(e, tgt); }
      const dist = Math.sqrt(best) || 1;
      let dx = (tgt.x - e.x) / dist, dy = (tgt.y - e.y) / dist;
      if (e.boss) { this.updateBoss(e, tgt, dt, dx, dy, dist); continue; }
      if (e.type === 'turret' || e.type === 'dummy') { if (e.type === 'turret') this.updateChild(e, tgt, dt, dist); continue; }
      if (e.type === 'twin') { this.updateChild(e, tgt, dt, dist); if (dist < 260) { const t = dx; dx = -dy; dy = t; } }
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
        if (a.type === 'turret' || b.type === 'turret') continue;
        const wa = a.boss ? 0.1 : 1, wb = b.boss ? 0.1 : 1;
        a.x -= nx * push * wa; a.y -= ny * push * wa; b.x += nx * push * wb; b.y += ny * push * wb;
      }
    }
    this.enemies = this.enemies.filter(e => e.hp > 0 || e.boss);
    // 接触ダメージ
    for (const e of this.enemies) for (const p of this.players) {
      if (!e.dmg && !e.boss) continue;
      if (p.ctrl === 'remote' || !p.alive) continue;
      if (d2(e, p) < (e.r + p.r) ** 2) this.hurtPlayer(p, e.dmg, e.x, e.y);
    }
  }

  enemyShot(x, y, a, sp, dmg, r = 7) {
    this.ebullets.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r, dmg, life: 6 });
  }

  // 弾以外のダメージ。協力ゲストはホストへ依頼する
  hitEnemy(e, dmg, owner) {
    if (!this.isGuest) { this.damageEnemy(e, dmg, owner, false, true); return; }
    e.flash = 0.08;
    this.pendingHits.push([e.id, +dmg.toPrecision(6)]);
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
    for (const o of [...this.enemies]) if (o !== hit && Math.hypot(o.x - b.x, o.y - b.y) < b.aoe + o.r) this.hitEnemy(o, b.dmg * 0.6, b.owner);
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

  fmt(v) { return v >= 1e100 ? '∞' : v >= 1e8 ? v.toExponential(1).replace('+', '') : Math.round(v); }

  damageEnemy(e, dmg, owner, crit, chained = false) {
    if (e.hp <= 0) return;
    if (e.shieldT > 0 && !this.players.find(p => p.id === owner)?.breaker) { e.flash = 0.04; return; } // ∞ボスの登場・フェーズ移行時の無敵
    if (e.locked) {
      if ((e.guardT || 0) < this.time) { e.guardT = this.time + 0.4; this.texts.push({ x: e.x, y: e.y - e.r, text: 'GUARD', life: 0.5, color: '#7ae7ff' }); }
      return;
    }
    if (e.vulnT > 0) dmg *= e.kind === 'gemini' ? 2 : 1.5;
    if (e.inf) dmg = this.infAdapt(e, dmg);
    e.hp -= dmg; e.flash = 0.08;
    const src = this.players.find(p => p.id === owner);
    if (src?.st.leech && !this.infActive && src.alive && src.ctrl !== 'remote') src.hp = Math.min(src.maxHp, src.hp + dmg * src.st.leech);
    if (src?.st.execute && !e.boss && e.hp > 0 && e.hp < e.maxHp * src.st.execute) { e.hp = 0; this.texts.push({ x: e.x, y: e.y - e.r, text: 'EXECUTE', life: 0.6, color: '#ff4d6d' }); }
    if (crit || e.boss) this.texts.push({ x: e.x + rand(-10, 10), y: e.y - e.r, text: this.fmt(dmg) + (crit ? '!' : ''), life: 0.6, color: crit ? '#ffe66d' : '#fff' });
    if (src?.evo.reaper && crit && !e.boss && e.hp > 0 && e.hp < e.maxHp * 0.3) { e.hp = 0; this.texts.push({ x: e.x, y: e.y - e.r, text: '死神', life: 0.6, color: '#c77dff' }); }
    sfx('hit');
    if (e.hp <= 0) this.killEnemy(e, owner);
    // プラズマ連鎖（連鎖ダメージ自体は連鎖しない）
    const op = chained ? null : src;
    if (op) this.evoHit(op, e, dmg, owner);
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
    if (killer) this.evoKill(killer, e);
    const op = this.players.find(p => p.id === owner);
    if (op?.evo.inferno && e.burnT > 0) this.infernoBlast(e, op);
    this.deathFx(e);
    // 部位破壊：砲台を1つ壊すごとに本体も最大HPの2%を失う（火力が低くても必ず進む）
    if (e.type === 'turret') { const core = this.enemies.find(o => o.id === e.parent); if (core?.hp > 0) core.hp = Math.max(1, core.hp - core.maxHp * 0.02); }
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
      this.shake = 20; this.bossKills++; if (this.map.ver) this.clearTerrain();
      for (const c of this.children(e)) c.hp = 0;
      if (!this.mode.startsWith('online')) this.slowmo = 0.5;
      if (e.inf) { this.infKills++; this.score += 50000; this.ebullets = []; }
      if (e.inf && this.mode === 'inf-raid') { this.finish(true); return; }
      if (this.mode === 'inf-tower') { this.towerCleared(); return; }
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

  // 撃破演出：衝撃波と破片
  deathFx(e) {
    if (this.settings.quality === 'low') return;
    if (this.rings.length < 60) this.rings.push({ x: e.x, y: e.y, r: e.r, max: e.r * (e.boss ? 9 : 3.2), color: e.color, life: e.boss ? 0.45 : 0.22 });
    if (e.boss) for (let k = 1; k <= 3; k++) this.rings.push({ x: e.x + rand(-60, 60), y: e.y + rand(-60, 60), r: 5, max: 160 + k * 90, color: k % 2 ? '#ffffff' : e.color, life: 0.3 + k * 0.05 });
    if (this.parts.length > 900) return;
    for (let k = 0; k < (e.boss ? 24 : 5); k++) { const a = Math.random() * Math.PI * 2, v = rand(120, e.boss ? 620 : 300); this.parts.push({ x: e.x, y: e.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(0.4, 0.9), max: 0.9, color: k % 3 ? e.color : '#ffffff', size: rand(3, 7), shard: rand(0, 6) }); }
  }

  hurtPlayer(p, dmg, sx, sy, tru = 0) {
    if (!p.alive) return;
    if (this.godMode && p.ctrl === 'local') return;
    if (tru) {
      // 真ダメージ：回避・装甲・シールド・無敵時間を無視（専用の短い無敵だけ）
      if ((p.tinv || 0) > this.time) return;
      p.tinv = this.time + (p.breaker ? 0.8 : 0.35);
      p.hp -= Math.max(dmg, p.maxHp * tru) * (p.breaker ? 0.5 : 1) * (p.skId === 'bastion' && p.skT > 0 ? 0.5 : 1);
      this.burst(p.x, p.y, '#ffe66d', 10, 200);
      if (p.ctrl === 'local') { sfx('hurt'); this.shake = Math.max(this.shake, 9); this.hooks.onHurt?.(); }
      if (p.hp > 0) return;
      p.hp = 0; p.alive = false; // 真ダメージでは復活しない
      this.burst(p.x, p.y, p.color, 40, 300);
      if (DUEL_MODES.has(this.mode)) this.roundLost(p);
      if (p.ctrl === 'local') this.send({ k: 'dead', id: p.id });
      return;
    }
    if (p.inv > 0 || (p.skId === 'bastion' && p.skT > 0)) return;
    if (p.shield > 0) {
      p.shield--; p.inv = 1.2;
      if (p.evo.fortress) this.shockwave(p, 260, p.st.dmg * 8, '#65f4ff');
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
    const sides = this.teams ? [...new Set(alive.map(p => p.team))] : null;
    if (sides ? sides.length > 1 : alive.length > 1) return;
    if (this.mode === 'online-duel' && !this.isHost) return;
    const wid = sides ? (sides.length ? 't' + sides[0] : null) : alive[0]?.id || null;
    this.send({ k: 'round', r: this.duel.round, w: wid });
    this.applyRound(wid);
  }

  applyRound(wid) {
    const tn = this.teams && wid ? +wid[1] : -1;
    const winner = this.teams ? (wid ? { id: wid, name: TEAMS[tn].name, ctrl: this.local?.team === tn ? 'local' : 'remote' } : null) : this.players.find(p => p.id === wid);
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
  // 再読み込みから戻った人の状態（強化・レベル・HP）を復元する
  exportSelf() {
    const p = this.local;
    if (!p) return null;
    const keep = ['x', 'y', 'hp', 'maxHp', 'alive', 'level', 'xp', 'xpNext', 'ups', 'st', 'shield', 'autoOffered', 'r', 'revives', 'evo', 'infTune', 'breaker', 'spectator'];
    return { me: Object.fromEntries(keep.filter(k => p[k] !== undefined).map(k => [k, p[k]])), pending: this.pendingLevels, xpSeen: this.xpSeen, xpPool: this.xpPool,
      wave: this.wave, score: this.score, kills: this.kills, round: this.duel?.round || 0, scores: this.duel?.scores || null };
  }
  importSelf(s) {
    const p = this.local;
    if (!p || !s?.me) return;
    Object.assign(p, s.me, { tx: s.me.x, ty: s.me.y, inv: 2 });
    this.xpSeen = s.xpSeen || 0; this.xpPool = s.xpPool || 0; this.score = s.score || 0; this.kills = s.kills || 0;
    if (this.duel) { this.duel.round = s.round || 1; Object.assign(this.duel.scores, s.scores || {}); this.duel.pause = 0; }
    else {
      this.enemies = []; this.boss = null; this.wave = s.wave || 1;
      if (this.isHost) { this.wave = Math.max(0, this.wave - 1); this.nextWave(); }
    }
    if (s.pending > 0) { this.pendingLevels = s.pending; this.offerUpgrade(); }
    this.banner('試合に戻りました');
  }

  addPlayer(r) {
    if (this.players.some(p => p.id === r.id)) return null;
    const p = makePlayer({ id: r.id, name: r.name, ctrl: r.id === this.selfId ? 'local' : 'remote', color: PLAYER_COLORS[this.players.length % 10], x: W / 2, y: H / 2 });
    applyLoadout(p, {});
    if (this.teams) this.setTeam(p, r.team ?? (this.players.filter(q => q.team === 0).length > this.players.filter(q => q.team === 1).length ? 1 : 0));
    if (this.duel) { if (!this.teams) this.duel.scores[p.id] = 0; p.alive = false; p.spectator = true; } // 対戦は次のラウンドから参加
    this.players.push(p);
    this.banner(`${r.name} が参加しました`);
    return p;
  }

  // ホストが抜けたとき、残ったプレイヤーが敵の管理を引き継ぐ
  promoteHost() {
    if (this.isHost) return;
    this.isHost = true;
    // 砲台・分身は新しいホストが作り直す
    this.enemies = this.enemies.filter(e => e.type !== 'turret' && e.type !== 'twin');
    for (const e of this.enemies) {
      e.locked = false;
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
    // 合体進化できるなら必ず1枠に出す
    if (n > 1) { const ev = this.evolutionsFor(p); if (ev.length) out.push(pick(ev)); }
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
    this.hooks.onLevelUp?.(this.choicesFor(p, this.hasRelic('stone') ? 4 : 3), up => {
      this.applyUpgradeTo(p, up);
      this.pendingLevels--;
      this.choosing = false;
      if (!online) this.paused = false;
      if (this.pendingLevels > 0) this.offerUpgrade();
    });
  }

  applyUpgradeTo(p, up) {
    if (!up) return;
    if (up.evo) { this.applyEvolution(p, up); return; }
    up.apply(p);
    p.ups[up.id] = (p.ups[up.id] || 0) + 1;
    if (up.id === 'aisupport') for (const o of this.players) if (o.ctrl === 'ai') o.st.dmg *= 1.25;
  }

  // ---------- 終了判定 ----------
  checkEnd() {
    if (this.over || DUEL_MODES.has(this.mode) || this.isGuest) return;
    if (this.players.every(p => !p.alive)) {
      if (this.tut) { for (const p of this.players) this.revive(p); return; } // 訓練では負けない
      this.finish(false);
    }
  }

  finish(win) {
    if (this.over) return;
    this.over = true;
    this.running = false;
    let title, sub;
    if (DUEL_MODES.has(this.mode)) {
      const s = (this.teams ? [this.duel.scores.t0, this.duel.scores.t1] : this.players.map(p => this.duel.scores[p.id])).join(' - ');
      title = win ? 'VICTORY' : 'DEFEAT'; sub = `スコア ${s}`;
    } else if (this.mode === 'story') {
      title = win ? 'STAGE CLEAR' : 'GAME OVER';
      sub = win ? (this.stageIndex === STAGES.length - 1 ? 'すべてのステージを制覇した！' : this.stageIndex === CHAPTER1 - 1 ? '第1章 完。第2章が解放された！' : `${this.stage.name} を突破` ) : `${this.stage.name} · 撃破 ${this.kills}`;
    } else if (this.season) {
      title = win ? 'SEASON CLEAR' : 'GAME OVER';
      sub = win ? `${this.season.boss.name} を討伐！ 報酬「${this.season.reward}」を獲得` : `${this.season.title} · 撃破 ${this.kills}`;
    } else if (this.mode === 'rogue') {
      title = win ? 'ROGUE CLEAR' : 'GAME OVER';
      sub = win ? `迷宮を踏破！ 遺物 ${this.rogue.relics.length}個 · スコア ${this.score}` : `${this.rogueFloor + 1}F/${ROGUE_FLOORS}F で敗北 · スコア ${this.score}`;
    } else if (this.mode === 'tutorial') {
      title = 'TUTORIAL CLEAR'; sub = '準備完了！ まずは SURVIVAL か NEON ROGUE へ';
    } else if (this.mode === 'inf-tower') {
      title = 'GAME OVER'; sub = `∞ TOWER ${this.towerFloor}階まで突破 · スコア ${this.score}`;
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
      evos: Object.keys(this.local?.evo || {}).length, team: this.teams, towerFloor: this.towerFloor, rogueFloor: this.rogue ? this.rogueFloor + 1 : 0,
      noHitWave: this.firstHitWave ? this.firstHitWave - 1 : this.wave };
    this.result.coins = Math.floor(Math.min(this.score, 1e7) / 40) + this.kills + this.bossKills * 50 + this.infKills * 3000;
    if (this.mode === 'tutorial') this.result.coins = 0;
    this.hooks.onOver?.(this.result);
  }

  stop() { this.running = false; }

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
    const keep = ['id', 'x', 'y', 'angle', 'hp', 'maxHp', 'alive', 'level', 'xp', 'xpNext', 'ups', 'st', 'shield', 'autoOffered', 'r', 'revives', 'evo', 'skillCd'];
    return {
      v: 1, mode: this.mode, stage: this.stageIndex, season: this.season?.id, savedAt: Date.now(),
      map: this.map.id, loadout: this.loadout, daily: this.daily, bossKills: this.bossKills, firstHitWave: this.firstHitWave,
      score: this.score, kills: this.kills, wave: this.wave, stageKills: this.stageKills, bossSpawned: this.bossSpawned,
      rushCount: this.rushCount, hiddenBossDone: this.hiddenBossDone, spawnLeft: this.spawnLeft, time: this.time,
      rogue: this.rogue, pendingLevels: this.pendingLevels,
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
    ids.n = Math.max(ids.n, ...this.enemies.map(e => e.id + 1));
    this.waveDelay = 0; this.rushDelay = this.boss ? 0 : 1.5;
    this.resize();
    if (d.rogue && this.rogue) {
      this.rogue = d.rogue;
      if (d.rogue.phase === 'fight') { this.paused = false; this.hooks.onRogue?.(null); }
      else if (d.rogue.phase === 'after') { this.paused = false; this.pendingLevels = d.pendingLevels || 0; if (this.pendingLevels > 0) this.offerUpgrade(); }
      else this.rogueShow(d.rogue.phase, d.rogue.note);
    }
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
    if (this.teams && this.duel) label = `ROUND ${this.duel.round} · 青 ${this.duel.scores.t0} - ${this.duel.scores.t1} 赤`;
    else if (this.rogue) label = `${this.rogueFloor + 1}F/${ROGUE_FLOORS}F · ${this.rogue.type === 'battle' ? `${Math.min(this.stageKills, this.rogue.target)}/${this.rogue.target}` : 'BOSS'} · ${this.rogue.gold} G`;
    else if (this.tut) label = '訓練中';
    else if (this.mode === 'inf-tower') label = `∞ ${this.towerFloor + 1}F${this.boss?.phase ? ` · PHASE ${this.boss.phase}` : ''}`;
    else if (this.duel) label = `ROUND ${this.duel.round} · ${this.players.map(q => `${q.name} ${this.duel.scores[q.id] ?? 0}`).join(' / ')}`;
    else if (this.mode === 'story') label = this.bossSpawned ? `STAGE ${this.stageIndex + 1} · BOSS` : `STAGE ${this.stageIndex + 1} · ${Math.min(this.stageKills, this.stage.kills)}/${this.stage.kills}`;
    else if (this.season) label = this.bossSpawned ? `${this.season.title} · BOSS` : `${this.season.title} · ${Math.min(this.stageKills, this.season.kills)}/${this.season.kills}`;
    else if (this.mode === 'boss-rush') label = `BOSS RUSH · 撃破 ${this.rushCount}`;
    else if (this.mode === 'inf-raid') label = this.boss?.inf ? `∞ PHASE ${this.boss.phase}` : '∞ INFINITE RAID';
    else label = `WAVE ${this.wave}`;
    return {
      mode: MODE_NAMES[this.mode], label, score: this.score, kills: this.kills,
      hp: p ? p.hp / p.maxHp : 0, hpText: p ? `${p.hp >= 1e15 ? '∞' : Math.ceil(p.hp)}/${p.maxHp >= 1e15 ? '∞' : Math.round(p.maxHp)}` : '',
      xp: p ? p.xp / p.xpNext : 0, level: p ? p.level : 1,
      dash: p ? clamp(1 - p.dashCd / p.st.dashCd, 0, 1) : 0, nova: p ? clamp(1 - p.novaCd / p.st.novaCd, 0, 1) : 0,
      skill: p ? clamp(1 - p.skillCd / (p.skillCdMax || 1), 0, 1) : 0, skillName: p ? skillOf(p).name : '',
      boss: this.boss ? { name: this.boss.name, hp: this.boss.hp / this.boss.maxHp } : null,
      allies: this.players.filter(q => q !== p).map(q => ({ name: q.name, color: q.color, hp: q.hp / q.maxHp, alive: q.alive })),
    };
  }

}

mixin(Game, RenderMixin, NetMixin, CombatMixin, BossMixin, SkillMixin, RogueMixin, ModeMixin);
