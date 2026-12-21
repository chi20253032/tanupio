// NEON ROGUE：分かれ道のあるマップを進む、1回15〜20分のモード
import { W, H, MAPS, UPGRADES, RUSH_BOSSES, WEAPONS, SHIPS } from './data.js?v=6.0.0';
import { ROGUE_FLOORS, NODE_TYPES, RELICS, EVENTS, GIMMICK_BOSSES } from './content.js?v=6.0.0';
import { rand, pick, clamp } from './shared.js?v=6.0.0';
import { sfx } from './audio.js?v=6.0.0';

const BOSS_FLOORS = new Set([ROGUE_FLOORS / 2 - 1, ROGUE_FLOORS - 1]);
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// マップ生成：各階に1〜3個の部屋。どの部屋にも必ず入口と出口がある
export function makeRogueMap() {
  const floors = [];
  for (let f = 0; f < ROGUE_FLOORS; f++) {
    if (BOSS_FLOORS.has(f)) { floors.push([{ c: 1, type: 'boss', next: [] }]); continue; }
    const cols = f === 0 || BOSS_FLOORS.has(f + 1) || Math.random() < 0.6 ? [0, 1, 2] : shuffle([0, 1, 2]).slice(0, 2).sort();
    const types = f === 0 ? ['battle', 'battle', 'battle'] : BOSS_FLOORS.has(f + 1) ? shuffle(['rest', 'shop', 'rest'])
      : shuffle(['battle', pick(['battle', 'elite', 'event']), pick(f >= 2 ? ['elite', 'shop', 'event', 'rest'] : ['event', 'battle', 'shop'])]);
    floors.push(cols.map((c, i) => ({ c, type: types[i], next: [] })));
  }
  for (let f = 0; f < ROGUE_FLOORS - 1; f++) {
    const a = floors[f], b = floors[f + 1];
    const near = (list, c) => list.reduce((m, n, i) => (Math.abs(n.c - c) < Math.abs(list[m].c - c) ? i : m), 0);
    for (const n of a) {
      b.forEach((m, i) => { if (a.length === 1 || b.length === 1 || n.c === m.c || (Math.abs(n.c - m.c) === 1 && Math.random() < 0.55)) n.next.push(i); });
      if (!n.next.length) n.next.push(near(b, n.c));
    }
    b.forEach((m, i) => { if (!a.some(n => n.next.includes(i))) a[near(a, m.c)].next.push(i); });
  }
  return floors;
}

export class RogueMixin {
  startRogue() {
    this.rogue = { floors: makeRogueMap(), path: [], gold: 50, relics: [], phase: 'map', target: 0, shop: null, event: 0, note: '' };
  }

  // いまいる階（0始まり）
  get rogueFloor() { return Math.max(0, this.rogue.path.length - 1); }
  get rogueNode() { const r = this.rogue; return r.path.length ? r.floors[r.path.length - 1][r.path.at(-1)] : null; }
  rogueOptions() {
    const r = this.rogue;
    if (r.path.length >= ROGUE_FLOORS) return [];
    return r.path.length ? this.rogueNode.next : r.floors[0].map((_, i) => i);
  }
  hasRelic(id) { return !!this.rogue?.relics.includes(id); }

  // 画面（マップ・店・休憩・イベント）を開く。その間ゲームは止まる
  rogueShow(phase, note = '') {
    this.rogue.phase = phase; this.rogue.note = note;
    this.paused = true;
    this.hooks.onRogue?.(this.rogue);
  }

  rogueChoose(i) {
    const r = this.rogue;
    if (r.phase !== 'map' || !this.rogueOptions().includes(i)) return false;
    r.path.push(i);
    const type = this.rogueNode.type;
    if (type === 'shop') {
      const cut = this.hasRelic('card') ? 0.7 : 1, f = this.rogueFloor, pr = v => Math.round(v * cut);
      const ups = shuffle(this.roguePool()).slice(0, 3), rel = this.newRelics(2);
      r.shop = [...ups.map(u => ({ kind: 'up', id: u.id, name: u.name, desc: u.desc, price: pr(35 + f * 3) })),
        ...rel.map(x => ({ kind: 'relic', id: x.id, name: x.name, desc: x.desc, price: pr(80 + f * 4) })),
        { kind: 'heal', name: '修理キット', desc: 'HPを40%回復', price: pr(30) }];
      this.rogueShow('shop');
    } else if (type === 'rest') this.rogueShow('rest');
    else if (type === 'event') { r.event = Math.floor(Math.random() * EVENTS.length); this.rogueShow('event'); }
    else this.rogueFight(type);
    return true;
  }

  roguePool() { return UPGRADES.filter(u => !u.coop && u.id !== 'nano' && (!u.max || (this.local.ups[u.id] || 0) < u.max)); }
  newRelics(n) { return shuffle(RELICS.filter(x => !this.rogue.relics.includes(x.id))).slice(0, n); }

  addRelic(x) {
    if (!x || this.rogue.relics.includes(x.id)) return null;
    this.rogue.relics.push(x.id);
    x.get?.(this.local);
    return x;
  }
  randomUpgrades(n) { const got = []; for (let k = 0; k < n; k++) { const u = pick(this.roguePool()); this.applyUpgradeTo(this.local, u); got.push(u.name); } return got; }
  addGold(v) { const g = Math.round(v * (v > 0 && this.hasRelic('gear') ? 1.4 : 1)); this.rogue.gold = Math.max(0, this.rogue.gold + g); return g; }

  // 店・休憩・イベントでの操作
  rogueAct(kind, i = 0) {
    const r = this.rogue, p = this.local;
    if (kind === 'buy' && r.phase === 'shop') {
      const it = r.shop[i];
      if (!it || it.sold || r.gold < it.price) return false;
      r.gold -= it.price; it.sold = true;
      if (it.kind === 'up') this.applyUpgradeTo(p, UPGRADES.find(u => u.id === it.id));
      else if (it.kind === 'relic') this.addRelic(RELICS.find(x => x.id === it.id));
      else p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.4);
      sfx('gem'); this.rogueShow('shop', `${it.name} を手に入れた`);
      return true;
    }
    if (kind === 'leave' && r.phase === 'shop') { r.shop = null; this.rogueShow('map'); return true; }
    if (kind === 'rest' && r.phase === 'rest') {
      if (i === 0) { p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.5); this.rogueShow('map', 'ゆっくり休んだ（HP +50%）'); }
      else this.rogueShow('map', `整備した：${this.randomUpgrades(1).join('・')}`);
      return true;
    }
    if (kind === 'event' && r.phase === 'event') {
      const a = EVENTS[r.event].a[i];
      if (!a || (a.gold < 0 && r.gold < -a.gold) || (a.gamble && r.gold < a.gamble)) return false;
      const out = [];
      if (a.gold) { const g = this.addGold(a.gold); out.push(`${g > 0 ? '+' : ''}${g} G`); }
      if (a.gamble) { r.gold -= a.gamble; if (Math.random() < 0.5) { r.gold += a.win; out.push(`勝ち！ +${a.win - a.gamble} G`); } else out.push(`負け… -${a.gamble} G`); }
      if (a.maxHp) { p.maxHp += a.maxHp; p.hp += a.maxHp; out.push(`最大HP +${a.maxHp}`); }
      if (a.hp) { p.hp = clamp(p.hp + p.maxHp * a.hp, 1, p.maxHp); out.push(`HP ${a.hp > 0 ? '+' : ''}${Math.round(a.hp * 100)}%`); }
      if (a.up) out.push(...this.randomUpgrades(a.up));
      if (a.relic) { const x = this.addRelic(this.newRelics(1)[0]); out.push(x ? `遺物「${x.name}」` : `+${this.addGold(60)} G`); }
      this.rogueShow('map', out.join('・') || '何も起こらなかった');
      return true;
    }
    return false;
  }

  rogueFight(type) {
    const r = this.rogue, f = this.rogueFloor, p = this.local;
    this.setMap(pick(MAPS.filter(m => !m.best)).id);
    this.enemies = []; this.bullets = []; this.ebullets = []; this.gems = []; this.boss = null; this.decoys = [];
    p.x = W / 2; p.y = H / 2; p.vx = p.vy = 0; p.inv = 1.5; this.collide(p);
    if (this.hasRelic('buckler')) p.shield++;
    this.stageKills = 0; this.spawnTimer = 0.8; this.bossSpawned = false;
    r.type = type; r.target = type === 'battle' ? 26 + f * 5 : 0;
    r.phase = 'fight';
    this.paused = false;
    this.hooks.onRogue?.(null);
    this.updateCamera(0, true);
    if (type === 'boss') {
      const last = f === ROGUE_FLOORS - 1, def = pick(GIMMICK_BOSSES);
      this.spawnBoss({ ...def, name: last ? `${def.name} Ω` : def.name, hp: last ? 45000 : 4000 });
      this.bossSpawned = true;
    } else if (type === 'elite') {
      const def = pick(RUSH_BOSSES.filter(b => !b.kind));
      this.spawnBoss({ ...def, name: `強敵 ${def.name}`, r: 38, hp: 900 * 1.32 ** f });
      this.bossSpawned = true;
    } else this.banner(`${f + 1}F · 敵を${r.target}体倒せ`);
  }

  updateRogue(dt) {
    const r = this.rogue;
    if (r.phase === 'after') { if (!this.choosing && this.pendingLevels <= 0) this.rogueShow('map', r.note); return; }
    if (r.phase !== 'fight') return;
    if (r.type === 'battle' ? this.stageKills >= r.target : this.bossSpawned && !this.boss) { this.rogueWin(); return; }
    this.spawnTimer -= dt;
    const cap = r.type === 'battle' ? 9 + this.rogueFloor : 5;
    if (this.spawnTimer <= 0 && this.enemies.length < cap) {
      this.spawnTimer = r.type === 'battle' ? Math.max(0.35, 0.85 - this.rogueFloor * 0.04) : 2.6;
      this.spawnEnemy(pick(this.enemyMix()));
    }
  }

  rogueWin() {
    const r = this.rogue, f = this.rogueFloor, p = this.local, boss = r.type === 'boss';
    for (const e of this.enemies) this.burst(e.x, e.y, e.color, 8, 200);
    this.enemies = []; this.ebullets = []; this.clearTerrain();
    this.score += 1000 * (f + 1) * (boss ? 3 : r.type === 'elite' ? 2 : 1);
    if (f === ROGUE_FLOORS - 1) { this.finish(true); return; }
    const notes = [`+${this.addGold((22 + f * 4) * (boss ? 3 : r.type === 'elite' ? 2 : 1))} G`];
    if (this.hasRelic('fang')) p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.15);
    if (boss) { p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.5); notes.push('HP +50%'); }
    if (r.type !== 'battle') { const x = this.addRelic(this.newRelics(1)[0]); if (x) notes.push(`遺物「${x.name}」（${x.desc}）`); }
    r.phase = 'after'; r.note = `勝利！ ${notes.join('・')}`;
    const xp = this.gems.reduce((s, g) => s + g.v, 0); this.gems = [];
    sfx('level');
    if (xp) this.gainXp(xp);
    this.pendingLevels++; // 勝利報酬の強化1つ
    if (!this.choosing) this.offerUpgrade();
  }
}
export { NODE_TYPES, RELICS, EVENTS, ROGUE_FLOORS };
