// ゲームデータ定義（敵・強化・ストーリー）
// アリーナの大きさ（縦画面のオフラインプレイでは縦長に切り替える）
export let W = 2800;
export let H = 1800;
// 画面の短辺に映るワールドの広さ（カメラのズーム）
export const VIEW = 900;
export function setWorld(w, h) { W = w; H = h; }

export const ENEMIES = {
  chaser:   { r: 14, hp: 30,  sp: 95,  dmg: 10, xp: 1, score: 10, color: '#ff4d6d' },
  runner:   { r: 10, hp: 16,  sp: 180, dmg: 8,  xp: 1, score: 12, color: '#ffb703' },
  tank:     { r: 24, hp: 150, sp: 55,  dmg: 22, xp: 4, score: 40, color: '#9d4edd' },
  sniper:   { r: 13, hp: 40,  sp: 80,  dmg: 12, xp: 3, score: 30, color: '#06d6a0' },
  splitter: { r: 18, hp: 60,  sp: 85,  dmg: 12, xp: 2, score: 25, color: '#f72585' },
  artillery: { r: 16, hp: 92, sp: 35,  dmg: 8,  xp: 3, score: 35, color: '#ff9f1c' },   // 3方向に撃つ砲台
  'phase-stalker': { r: 12, hp: 76, sp: 92, dmg: 16, xp: 3, score: 35, color: '#bd8bff' }, // 背後にワープ
  minion:   { r: 13, hp: 70,  sp: 80,  dmg: 12, xp: 2, score: 20, color: '#ffffff' },   // 季節イベント専用
  bomber:   { r: 15, hp: 50,  sp: 135, dmg: 30, xp: 2, score: 30, color: '#ff6b35' },   // 近づいて自爆
  healer:   { r: 14, hp: 80,  sp: 70,  dmg: 8,  xp: 4, score: 45, color: '#7cffb2' },   // 周りの敵を回復
  swarm:    { r: 7,  hp: 10,  sp: 205, dmg: 6,  xp: 1, score: 6,  color: '#ffd23f' },   // 群れで出現
};

// ---------- 3.0: 武器 ----------
// kind: 0 通常弾 / 1 誘導ミサイル / 2 レーザー / 3 レールガン（ネット同期の弾種）
export const WEAPONS = [
  { id: 'blaster', name: 'ブラスター',   cost: 0,    kind: 0, desc: '扱いやすい標準ブラスター',
    mod: st => {} },
  { id: 'scatter', name: 'スキャッター', cost: 500,  kind: 0, pellets: 5, spread: 0.2, life: 0.45, desc: '近距離で5発に拡散する散弾',
    mod: st => { st.rate *= 0.55; st.dmg *= 0.6; st.bspeed *= 0.9; } },
  { id: 'laser',   name: 'レーザー',     cost: 900,  kind: 2, life: 0.28, desc: '敵を貫通する高速連射ビーム',
    mod: st => { st.rate *= 1.6; st.dmg *= 0.34; st.bspeed = 2600; st.pierce += 99; } },
  { id: 'missile', name: 'ミサイル',     cost: 1100, kind: 1, aoe: 75, life: 2.2, desc: '敵を追尾して爆発する誘導弾',
    mod: st => { st.rate *= 0.42; st.dmg *= 2.1; st.bspeed *= 0.55; } },
  { id: 'rail',    name: 'レールガン',   cost: 1500, kind: 3, life: 0.4, desc: '一直線に全てを貫く超高威力弾',
    mod: st => { st.rate *= 0.33; st.dmg *= 3.6; st.bspeed = 3200; st.pierce += 99; st.bsize *= 1.3; } },
];

// ---------- 3.0: 機体 ----------
export const SHIPS = [
  { id: 'vanguard', name: 'ヴァンガード', cost: 0,    color: '#4cc9f0', shape: 'arrow', desc: 'バランス型の標準機',
    stats: 'HP 100 / 速度 ★★★ / 攻撃 ★★★', mod: p => {} },
  { id: 'striker',  name: 'ストライカー', cost: 600,  color: '#ffe66d', shape: 'dart', desc: '高速・高機動。HPは低め',
    stats: 'HP 75 / 速度 ★★★★★ / ダッシュ短縮', mod: p => { p.maxHp = p.hp = 75; p.st.speed *= 1.25; p.st.dashCd *= 0.65; p.st.crit += 0.05; } },
  { id: 'titan',    name: 'タイタン',     cost: 900,  color: '#ff9f1c', shape: 'wide', desc: '重装甲。シールド1枚を常備',
    stats: 'HP 160 / 速度 ★★ / 攻撃 +10%', mod: p => { p.maxHp = p.hp = 160; p.st.speed *= 0.82; p.st.dmg *= 1.1; p.shield = 1; p.r = 19; } },
  { id: 'phantom',  name: 'ファントム',   cost: 1200, color: '#c77dff', shape: 'star', desc: '無敵時間とノヴァに優れる',
    stats: 'HP 90 / 会心 +10% / ノヴァ短縮', mod: p => { p.maxHp = p.hp = 90; p.st.speed *= 1.1; p.st.phase += 0.5; p.st.novaCd *= 0.7; p.st.crit += 0.1; } },
];

// ---------- 3.0: マップ ----------
// obstacles: 壁（矩形）/ hazards: 立ち入るとダメージを受けるエリア（円）
const pillars = [];
for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) {
  const x = 380 + i * 520, y = 380 + j * 520;
  if (Math.abs(x + 40 - 1400) < 300 && Math.abs(y + 40 - 900) < 300) continue;
  pillars.push({ x, y, w: 80, h: 80 });
}
export const MAPS = [
  { id: 'grid',     name: 'NEON GRID',     cost: 0,    desc: '障害物のない広い戦場', obstacles: [], hazards: [] },
  { id: 'pillars',  name: 'CIRCUIT PILLARS', cost: 400, desc: '柱を盾にして戦う', obstacles: pillars, hazards: [] },
  { id: 'fortress', name: 'IRON FORTRESS', cost: 700,  desc: '城壁で区切られた要塞',
    obstacles: [
      { x: 500, y: 300, w: 700, h: 40 }, { x: 1600, y: 300, w: 700, h: 40 },
      { x: 500, y: 1460, w: 700, h: 40 }, { x: 1600, y: 1460, w: 700, h: 40 },
      { x: 300, y: 600, w: 40, h: 600 }, { x: 2460, y: 600, w: 40, h: 600 },
      { x: 900, y: 700, w: 40, h: 400 }, { x: 1860, y: 700, w: 40, h: 400 },
    ], hazards: [] },
  { id: 'rift',     name: 'VOID RIFT',     cost: 1000, desc: '触れるとHPが削れる虚無の裂け目',
    obstacles: [{ x: 1300, y: 250, w: 200, h: 60 }, { x: 1300, y: 1490, w: 200, h: 60 }, { x: 250, y: 870, w: 60, h: 60 }, { x: 2490, y: 870, w: 60, h: 60 }],
    hazards: [{ x: 700, y: 500, r: 170 }, { x: 2100, y: 500, r: 170 }, { x: 700, y: 1300, r: 170 }, { x: 2100, y: 1300, r: 170 }] },
];
export const mapById = id => MAPS.find(m => m.id === id) || MAPS[0];

// ---------- 3.0: 実績 ----------
// check(r, prof): r は今回の結果、prof は累計プロフィール
export const ACHIEVEMENTS = [
  { id: 'first',    name: 'はじめての撃破',   desc: '敵を1体倒す',                   reward: 50,   check: (r, p) => p.stats.kills >= 1 },
  { id: 'wave10',   name: 'ウェーブ10',        desc: 'SURVIVAL で WAVE 10 に到達',     reward: 150,  check: r => r.mode === 'survival' && r.wave >= 10 },
  { id: 'wave20',   name: 'ウェーブ20',        desc: 'SURVIVAL で WAVE 20 に到達',     reward: 400,  check: r => r.mode === 'survival' && r.wave >= 20 },
  { id: 'boss1',    name: 'ボスハンター',      desc: 'ボスを1体倒す',                   reward: 100,  check: (r, p) => p.stats.bosses >= 1 },
  { id: 'boss25',   name: 'ボスキラー',        desc: 'ボスを累計25体倒す',              reward: 600,  check: (r, p) => p.stats.bosses >= 25 },
  { id: 'rush5',    name: 'ガントレット',      desc: 'BOSS RUSH で5体撃破',             reward: 300,  check: r => r.mode === 'boss-rush' && r.rush >= 5 },
  { id: 'story',    name: 'NEON END',          desc: 'ストーリー全8ステージをクリア',   reward: 800,  check: (r, p) => p.story >= 8 },
  { id: 'season',   name: 'お祭り好き',        desc: '季節イベントの報酬を獲得',         reward: 200,  check: r => r.mode === 'seasonal' && r.win },
  { id: 'kills1k',  name: '千人斬り',          desc: '累計1000体を撃破',                reward: 500,  check: (r, p) => p.stats.kills >= 1000 },
  { id: 'level20',  name: 'フルチューン',      desc: '1回のプレイでレベル20に到達',      reward: 300,  check: r => r.level >= 20 },
  { id: 'nohit',    name: 'アンタッチャブル',  desc: 'ノーダメージで WAVE 3 に到達',     reward: 300,  check: r => r.noHitWave >= 3 },
  { id: 'daily',    name: '日課',              desc: 'デイリーチャレンジをクリア',       reward: 150,  check: r => r.mode === 'daily' && r.win },
  { id: 'versus',   name: 'AIに勝利',          desc: 'AI VERSUS で勝利',                 reward: 200,  check: r => r.mode === 'ai-versus' && r.win },
  { id: 'online',   name: 'つながる戦場',      desc: 'オンラインで1試合遊ぶ',             reward: 100,  check: r => r.mode?.startsWith('online') },
  { id: 'hangar',   name: 'コレクター',        desc: '全ての機体を解放',                 reward: 1000, check: (r, p) => SHIPS.every(s => p.owned.includes(s.id)) },
  { id: 'arsenal',  name: 'アーセナル',        desc: '全ての武器を解放',                 reward: 1000, check: (r, p) => WEAPONS.every(w => p.owned.includes(w.id)) },
];

// ---------- 3.0: 永続強化（ショップ） ----------
export const PERKS = [
  { id: 'hp',   name: '強化フレーム', desc: '最大HP +10',          max: 5, cost: lv => 200 + lv * 150 },
  { id: 'dmg',  name: '火器管制',     desc: '攻撃力 +6%',          max: 5, cost: lv => 250 + lv * 200 },
  { id: 'xp',   name: '学習AI',       desc: '獲得経験値 +10%',     max: 5, cost: lv => 200 + lv * 150 },
  { id: 'coin', name: 'スポンサー',   desc: '獲得コイン +15%',     max: 5, cost: lv => 300 + lv * 250 },
  { id: 'nova', name: 'ノヴァ炉心',   desc: 'ノヴァ再使用 -8%',     max: 4, cost: lv => 300 + lv * 200 },
];

// ---------- 3.0: デイリーチャレンジ ----------
export const DAILY_MODS = [
  { id: 'swarm',   name: '大群',       desc: '敵の数が1.6倍' },
  { id: 'glass',   name: 'ガラスの大砲', desc: '最大HP50・攻撃力2倍' },
  { id: 'fast',    name: '加速世界',   desc: '敵の速度1.35倍' },
  { id: 'gunners', name: '十字砲火',   desc: '射撃型の敵が大量に出現' },
  { id: 'bombers', name: '自爆部隊',   desc: '自爆型の敵が大量に出現' },
];
export const DAILY_GOAL = 8; // このウェーブに到達でクリア

export const UPGRADES = [
  { id: 'dmg',    name: 'パワーコア',       desc: '攻撃力 +25%',                 apply: p => { p.st.dmg *= 1.25; } },
  { id: 'rate',   name: 'ラピッドファイア', desc: '連射速度 +20%',               apply: p => { p.st.rate *= 1.2; } },
  { id: 'multi',  name: 'マルチショット',   desc: '弾数 +1',                     apply: p => { p.st.multi++; }, max: 5 },
  { id: 'pierce', name: '貫通弾',           desc: '敵を1体多く貫通',             apply: p => { p.st.pierce++; }, max: 4 },
  { id: 'speed',  name: 'ブースター',       desc: '移動速度 +12%',               apply: p => { p.st.speed *= 1.12; }, max: 5 },
  { id: 'hp',     name: 'アーマー',         desc: '最大HP +25・全回復',          apply: p => { p.maxHp += 25; p.hp = p.maxHp; } },
  { id: 'regen',  name: 'リジェネ回路',     desc: '毎秒HP +1.5 回復',            apply: p => { p.st.regen += 1.5; }, max: 5 },
  { id: 'nano',   name: 'ナノ修復',         desc: 'HPを最大値の45%回復',          apply: p => { p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.45); } },
  { id: 'chain',  name: 'プラズマ連鎖',     desc: '命中時に近くの敵へ連鎖ダメージ', apply: p => { p.st.chain++; }, max: 5 },
  { id: 'phase',  name: 'フェイズシフト',   desc: '被弾後の無敵時間 +35%',        apply: p => { p.st.phase += 0.35; }, max: 4 },
  { id: 'shield', name: 'シールド',         desc: '被弾を1回無効化（重ねがけ可）', apply: p => { p.shield++; } },
  { id: 'emp',    name: 'EMPパルス',        desc: 'ノヴァで周囲の全敵に大ダメージ', apply: p => { p.st.emp++; }, max: 3 },
  { id: 'vamp',   name: '吸収装甲',         desc: '撃破時に確率でHP回復',          apply: p => { p.st.vamp += 0.12; }, max: 4 },
  { id: 'reactor', name: 'リアクター過給',  desc: '攻撃力 +18%・連射速度 +8%',    apply: p => { p.st.dmg *= 1.18; p.st.rate *= 1.08; } },
  { id: 'aisupport', name: 'AI支援コア',    desc: 'AI味方の攻撃力と回復支援を強化', apply: p => { p.st.aiSupport++; }, max: 4, coop: true },
  { id: 'magnet', name: 'マグネット',       desc: '経験値の回収範囲 +60%',       apply: p => { p.st.magnet *= 1.6; }, max: 3 },
  { id: 'dash',   name: 'フェイズダッシュ', desc: 'ダッシュ再使用 -30%',         apply: p => { p.st.dashCd *= 0.7; }, max: 3 },
  { id: 'crit',   name: 'クリティカル',     desc: '会心率 +15%（2.5倍ダメージ）', apply: p => { p.st.crit += 0.15; }, max: 4 },
  { id: 'rail',   name: 'レールガン',       desc: '弾速 +30%・弾サイズ +25%',    apply: p => { p.st.bspeed *= 1.3; p.st.bsize *= 1.25; }, max: 3 },
  { id: 'nova',   name: 'ノヴァ強化',       desc: 'ノヴァ再使用 -35%・威力 +50%', apply: p => { p.st.novaCd *= 0.65; p.st.novaDmg *= 1.5; }, max: 3 },
  { id: 'auto',   name: 'オートファイア',   desc: '最も危険な敵へ自動照準・連射', apply: p => { p.st.auto = true; }, max: 1 },
];

export const STAGES = [
  { map: 'grid', name: 'NEON GATE',     kills: 20, mix: ['chaser'], hpMul: 1.0, spMul: 1.0,
    lore: '都市の通信網が沈黙した。あなたは最後の避難信号を追う。',
    text: 'ネオン都市の外壁に侵入者。最初のゲートを守り抜け。',
    boss: { name: 'GATEKEEPER', hp: 900, color: '#ff4d6d', pat: ['ring', 'spread'] } },
  { map: 'grid', name: 'CIRCUIT ALLEY', kills: 25, mix: ['chaser', 'runner'], hpMul: 1.2, spMul: 1.05,
    lore: '防衛ドローンが敵に乗っ取られていた。中枢へ向かう道を切り開け。',
    text: '回路の路地を高速の群れが駆け抜ける。足を止めるな。',
    boss: { name: 'VOLT HOUND', hp: 1300, color: '#ffb703', pat: ['charge', 'ring'] } },
  { map: 'pillars', name: 'DATA FOREST',   kills: 30, mix: ['chaser', 'runner', 'splitter'], hpMul: 1.45, spMul: 1.1,
    lore: '記録にはアリーナを操る存在の痕跡が残っていた。',
    text: 'データの森で増殖するウイルス。分裂体に注意。',
    boss: { name: 'MYCELIUM', hp: 1800, color: '#f72585', pat: ['spread', 'summon', 'ring'] } },
  { map: 'fortress', name: 'IRON TIDE',     kills: 32, mix: ['chaser', 'runner', 'tank', 'artillery'], hpMul: 1.7, spMul: 1.15,
    lore: '都市上空の防衛衛星が落下を始めた。時間がない。',
    text: '重装甲の波が押し寄せる。火力を集中させろ。',
    boss: { name: 'DREADNOUGHT', hp: 2600, color: '#9d4edd', pat: ['spiral', 'charge'] } },
  { map: 'pillars', name: 'SNIPER RIDGE',  kills: 35, mix: ['chaser', 'sniper', 'runner'], hpMul: 2.0, spMul: 1.2,
    lore: '敵の発生源は地下炉心。深部ほど敵の反応が強くなる。',
    text: '尾根から狙撃手が狙っている。弾道を読め。',
    boss: { name: 'HAWKEYE', hp: 3200, color: '#06d6a0', pat: ['snipe', 'spread', 'snipe', 'ring'] } },
  { map: 'rift', name: 'GLITCH CITY',   kills: 38, mix: ['chaser', 'runner', 'tank', 'sniper', 'splitter', 'phase-stalker', 'bomber'], hpMul: 2.6, spMul: 1.35,
    lore: '炉心が暴走し、戦場そのものが敵意を持ち始めた。',
    text: '都市全体がバグに侵された。すべての敵が現れる。',
    boss: { name: 'GLITCH QUEEN', hp: 4200, color: '#4cc9f0', pat: ['spiral', 'spread', 'summon'] } },
  { map: 'fortress', name: 'VOID CORE',     kills: 40, mix: ['chaser', 'runner', 'tank', 'sniper', 'splitter', 'artillery', 'phase-stalker', 'healer', 'bomber'], hpMul: 3.6, spMul: 1.6,
    lore: '中枢AIは全戦力を投入。ここを越えなければ真相には届かない。',
    text: '虚無の核心部。ここを越えれば終点は近い。',
    boss: { name: 'VOID HEART', hp: 5600, color: '#b5179e', pat: ['ring', 'spiral', 'snipe', 'summon'] } },
  { map: 'rift', name: 'NEON END',      kills: 45, mix: ['chaser', 'runner', 'tank', 'sniper', 'splitter', 'artillery', 'phase-stalker', 'healer', 'bomber', 'swarm'], hpMul: 5.2, spMul: 1.9,
    lore: 'すべての信号が一点に収束する。敵の正体は、アリーナを作った中枢AIだった。',
    text: '最終決戦。すべてを終わらせる NULL Ω が待つ。',
    boss: { name: 'NULL Ω', hp: 8200, color: '#ffffff', pat: ['spiral', 'spread', 'charge', 'snipe', 'summon', 'ring'] } },
];

export const HIDDEN_BOSS = { name: 'NULL Ω', hp: 8200, color: '#ffffff', pat: ['spiral', 'spread', 'charge', 'snipe', 'summon', 'ring'] };

// 3.0 で追加したボス（新攻撃パターン：mines / wall / orbit）
export const NEW_BOSSES = [
  { name: 'MINELAYER', color: '#ff6b35', pat: ['mines', 'spread', 'ring'] },
  { name: 'BULWARK', color: '#a0c4ff', pat: ['wall', 'charge', 'wall', 'ring'] },
  { name: 'HALO ENGINE', color: '#ffd23f', pat: ['orbit', 'spiral', 'orbit', 'snipe'] },
  { name: 'OVERMIND', color: '#7cffb2', pat: ['orbit', 'mines', 'wall', 'summon', 'spiral'] },
];

export const PLAYER_COLORS = ['#4cc9f0', '#ff9f1c', '#80ff72', '#ff5ccd', '#ffe66d', '#c77dff', '#5ef2d5', '#ff6b6b', '#a0c4ff', '#fdffb6'];

// 年中行事イベント（日本時間）。期間中のみ SEASONAL RAID が開催される
export const SEASONS = [
  { id: 'newyear',    name: 'お正月',     title: 'NEW YEAR RAID',  from: [1, 1],   to: [1, 7],
    colors: ['#ff3b3b', '#ffd166', '#ffffff'], mix: ['chaser', 'runner', 'splitter', 'minion'], kills: 30, reward: '初日の出バッジ',
    boss: { name: 'SHISHI-MAI', hp: 3000, color: '#ff3b3b', pat: ['ring', 'charge', 'spread'] } },
  { id: 'setsubun',   name: '節分',       title: 'SETSUBUN RAID',  from: [2, 1],   to: [2, 4],
    colors: ['#ff4d4d', '#4d79ff', '#ffe66d'], mix: ['chaser', 'tank', 'runner', 'minion'], kills: 30, reward: '福豆バッジ',
    boss: { name: 'AKA-ONI', hp: 3200, color: '#ff4d4d', pat: ['charge', 'spread', 'summon'] } },
  { id: 'hinamatsuri', name: 'ひな祭り',  title: 'HINA RAID',      from: [3, 1],   to: [3, 3],
    colors: ['#ffafcc', '#cdb4db', '#a2d2ff'], mix: ['chaser', 'splitter', 'sniper', 'minion'], kills: 30, reward: '菱餅バッジ',
    boss: { name: 'HINA EMPRESS', hp: 3000, color: '#ffafcc', pat: ['spiral', 'ring'] } },
  { id: 'kodomo',     name: 'こどもの日', title: 'KOINOBORI RAID', from: [5, 1],   to: [5, 5],
    colors: ['#4361ee', '#f72585', '#4cc9f0'], mix: ['runner', 'chaser', 'splitter', 'minion'], kills: 30, reward: '鯉のぼりバッジ',
    boss: { name: 'KOINOBORI', hp: 3200, color: '#4361ee', pat: ['charge', 'spiral', 'charge'] } },
  { id: 'tanabata',   name: '七夕',       title: 'TANABATA RAID',  from: [7, 1],   to: [7, 7],
    colors: ['#ffe66d', '#80ffdb', '#c77dff'], mix: ['chaser', 'sniper', 'runner', 'minion'], kills: 30, reward: '短冊バッジ',
    boss: { name: 'MILKY WAY', hp: 3400, color: '#ffe66d', pat: ['spiral', 'snipe', 'ring'] } },
  { id: 'obon',       name: 'お盆',       title: 'OBON RAID',      from: [8, 13],  to: [8, 16],
    colors: ['#9bf6ff', '#bdb2ff', '#fdffb6'], mix: ['chaser', 'splitter', 'sniper', 'minion'], kills: 30, reward: '灯籠バッジ',
    boss: { name: 'TOURO SPIRIT', hp: 3400, color: '#9bf6ff', pat: ['ring', 'summon', 'spiral'] } },
  { id: 'halloween',  name: 'ハロウィン', title: 'HALLOWEEN RAID', from: [10, 25], to: [10, 31],
    colors: ['#ff8c00', '#9d4edd', '#80ff72'], mix: ['chaser', 'runner', 'splitter', 'sniper', 'minion'], kills: 30, reward: 'ジャック・オ・ランタンバッジ',
    boss: { name: 'PUMPKIN KING', hp: 3600, color: '#ff8c00', pat: ['spread', 'summon', 'spiral', 'charge'] } },
  { id: 'christmas',  name: 'クリスマス', title: 'XMAS RAID',      from: [12, 20], to: [12, 25],
    colors: ['#ef233c', '#2ec4b6', '#ffffff'], mix: ['chaser', 'tank', 'runner', 'sniper', 'minion'], kills: 30, reward: 'スノーフレークバッジ',
    boss: { name: 'KRAMPUS', hp: 3800, color: '#ef233c', pat: ['ring', 'spread', 'summon', 'spiral'] } },
  { id: 'year-end',   name: '年越し',     title: 'YEAR-END COUNTDOWN', from: [12, 31], to: [12, 31], countdown: true,
    colors: ['#ffe18a', '#72eaff', '#ff5ccd'], mix: ['chaser', 'runner', 'tank', 'sniper', 'artillery', 'phase-stalker', 'minion'], kills: 40, reward: 'カウントダウンバッジ',
    boss: { name: 'CHRONO EMPEROR', hp: 5000, color: '#ffe18a', pat: ['spiral', 'ring', 'snipe', 'summon', 'charge', 'spread'] } },
];

// ボスラッシュ：順番に出現する強化ボス
export const RUSH_BOSSES = [
  { name: 'GATE BREAKER', color: '#ff4d6d', pat: ['ring', 'spread'] },
  { name: 'VOLT TYRANT',  color: '#ffb703', pat: ['charge', 'ring', 'spread'] },
  { name: 'HIVE MOTHER',  color: '#f72585', pat: ['summon', 'spiral', 'spread'] },
  { name: 'IRON COLOSSUS', color: '#9d4edd', pat: ['spiral', 'charge', 'ring'] },
  { name: 'DEADEYE',      color: '#06d6a0', pat: ['snipe', 'spread', 'snipe', 'ring'] },
  { name: 'MIRAGE',       color: '#4cc9f0', pat: ['spiral', 'summon', 'charge', 'snipe'] },
  { name: 'ZERO PROTOCOL', color: '#b5179e', pat: ['ring', 'spiral', 'snipe', 'summon', 'spread'] },
  { name: 'MINELAYER',    color: '#ff6b35', pat: ['mines', 'spread', 'ring'] },
  { name: 'BULWARK',      color: '#a0c4ff', pat: ['wall', 'charge', 'wall', 'ring'] },
  { name: 'HALO ENGINE',  color: '#ffd23f', pat: ['orbit', 'spiral', 'orbit', 'snipe'] },
  { name: 'NULL Ω',       color: '#ffffff', pat: ['spiral', 'spread', 'charge', 'snipe', 'summon', 'ring'] },
];

// 日本時間の月日を返す
export function jstMonthDay(now = Date.now()) {
  const d = new Date(now + 9 * 3600 * 1000);
  return [d.getUTCMonth() + 1, d.getUTCDate()];
}

const md = ([m, d]) => m * 100 + d;
export function activeSeason(now = Date.now()) {
  const t = md(jstMonthDay(now));
  return SEASONS.find(s => t >= md(s.from) && t <= md(s.to)) || null;
}
export function nextSeason(now = Date.now()) {
  const t = md(jstMonthDay(now));
  return SEASONS.find(s => md(s.from) > t) || SEASONS[0];
}
