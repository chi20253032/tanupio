// エディション：通常版と、全商品無料・制限なしの「インフィニティ」版。データもオンラインも完全に別
export const EDITION = (typeof document !== 'undefined' && document.documentElement?.dataset.edition === 'infinity') ? 'infinity' : 'normal';
export const INFINITY = EDITION === 'infinity';
export const STORE_PREFIX = INFINITY ? 'neonx.' : 'neon.';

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
  { id: 'scatter', name: 'スキャッター', cost: 250,  kind: 0, pellets: 5, spread: 0.2, life: 0.45, desc: '近距離で5発に拡散する散弾',
    mod: st => { st.rate *= 0.55; st.dmg *= 0.6; st.bspeed *= 0.9; } },
  { id: 'laser',   name: 'レーザー',     cost: 450,  kind: 2, life: 0.28, desc: '敵を貫通する高速連射ビーム',
    mod: st => { st.rate *= 1.6; st.dmg *= 0.34; st.bspeed = 2600; st.pierce += 99; } },
  { id: 'missile', name: 'ミサイル',     cost: 550, kind: 1, aoe: 75, life: 2.2, desc: '敵を追尾して爆発する誘導弾',
    mod: st => { st.rate *= 0.42; st.dmg *= 2.1; st.bspeed *= 0.55; } },
  { id: 'rail',    name: 'レールガン',   cost: 750, kind: 3, life: 0.4, desc: '一直線に全てを貫く超高威力弾',
    mod: st => { st.rate *= 0.33; st.dmg *= 3.6; st.bspeed = 3200; st.pierce += 99; st.bsize *= 1.3; } },
  { id: 'omegacannon', name: 'オメガキャノン', cost: 4000, kind: 3, life: 1.2, best: true, desc: '【最強】誘導・貫通・爆風・壁抜けの超高速連射弾',
    mod: st => { st.rate *= 1.8; st.dmg *= 1.6; st.bspeed = 1800; st.pierce += 99; st.homing += 4; st.aoe += 60; st.bsize *= 1.2; } },
];

// ---------- 3.0: 機体 ----------
export const SHIPS = [
  { id: 'vanguard', name: 'ヴァンガード', cost: 0,    color: '#4cc9f0', shape: 'arrow', desc: 'バランス型の標準機',
    stats: 'HP 100 / 速度 ★★★ / 攻撃 ★★★', mod: p => {} },
  { id: 'striker',  name: 'ストライカー', cost: 300,  color: '#ffe66d', shape: 'dart', desc: '高速・高機動。HPは低め',
    stats: 'HP 75 / 速度 ★★★★★ / ダッシュ短縮', mod: p => { p.maxHp = p.hp = 75; p.st.speed *= 1.25; p.st.dashCd *= 0.65; p.st.crit += 0.05; } },
  { id: 'titan',    name: 'タイタン',     cost: 450,  color: '#ff9f1c', shape: 'wide', desc: '重装甲。シールド1枚を常備',
    stats: 'HP 160 / 速度 ★★ / 攻撃 +10%', mod: p => { p.maxHp = p.hp = 160; p.st.speed *= 0.82; p.st.dmg *= 1.1; p.shield = 1; p.r = 19; } },
  { id: 'phantom',  name: 'ファントム',   cost: 600, color: '#c77dff', shape: 'star', desc: '無敵時間とノヴァに優れる',
    stats: 'HP 90 / 会心 +10% / ノヴァ短縮', mod: p => { p.maxHp = p.hp = 90; p.st.speed *= 1.1; p.st.phase += 0.5; p.st.novaCd *= 0.7; p.st.crit += 0.1; } },
  { id: 'omega',    name: 'OMEGA',        cost: 3000, color: '#ffffff', shape: 'star', best: true, desc: '【最強】全性能が最高クラスの究極機',
    stats: 'HP 250 / 速度 +30% / シールド2 / 会心 +20% / ノヴァ半減',
    mod: p => { p.maxHp = p.hp = 250; p.st.speed *= 1.3; p.shield = 2; p.st.crit += 0.2; p.st.novaCd *= 0.5; p.st.dashCd *= 0.6; p.st.dmg *= 1.2; } },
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
  { id: 'pillars',  name: 'CIRCUIT PILLARS', cost: 200, desc: '柱を盾にして戦う', obstacles: pillars, hazards: [] },
  { id: 'fortress', name: 'IRON FORTRESS', cost: 350,  desc: '城壁で区切られた要塞',
    obstacles: [
      { x: 500, y: 300, w: 700, h: 40 }, { x: 1600, y: 300, w: 700, h: 40 },
      { x: 500, y: 1460, w: 700, h: 40 }, { x: 1600, y: 1460, w: 700, h: 40 },
      { x: 300, y: 600, w: 40, h: 600 }, { x: 2460, y: 600, w: 40, h: 600 },
      { x: 900, y: 700, w: 40, h: 400 }, { x: 1860, y: 700, w: 40, h: 400 },
    ], hazards: [] },
  { id: 'rift',     name: 'VOID RIFT',     cost: 500, desc: '触れるとHPが削れる虚無の裂け目',
    obstacles: [{ x: 1300, y: 250, w: 200, h: 60 }, { x: 1300, y: 1490, w: 200, h: 60 }, { x: 250, y: 870, w: 60, h: 60 }, { x: 2490, y: 870, w: 60, h: 60 }],
    hazards: [{ x: 700, y: 500, r: 170 }, { x: 2100, y: 500, r: 170 }, { x: 700, y: 1300, r: 170 }, { x: 2100, y: 1300, r: 170 }] },
  { id: 'sanctum',  name: 'NEON SANCTUM',  cost: 2000, best: true, desc: '【最強】回復エリアと盾の壁があり、敵が遅くなる聖域',
    obstacles: [{ x: 1150, y: 600, w: 120, h: 30 }, { x: 1530, y: 600, w: 120, h: 30 }, { x: 1150, y: 1170, w: 120, h: 30 }, { x: 1530, y: 1170, w: 120, h: 30 }],
    hazards: [], heal: [{ x: 1400, y: 900, r: 190 }], enemySlow: 0.8 },
];
export const mapById = id => MAPS.find(m => m.id === id) || MAPS[0];
for (const m of MAPS) { m.heal ||= []; m.enemySlow ||= 1; }

// ---------- 3.0: 実績 ----------
// check(r, prof): r は今回の結果、prof は累計プロフィール
export const ACHIEVEMENTS = [
  { id: 'first',    name: 'はじめての撃破',   desc: '敵を1体倒す',                   reward: 50,   check: (r, p) => p.stats.kills >= 1 },
  { id: 'wave10',   name: 'ウェーブ10',        desc: 'SURVIVAL で WAVE 10 に到達',     reward: 150,  check: r => r.mode === 'survival' && r.wave >= 10 },
  { id: 'wave20',   name: 'ウェーブ20',        desc: 'SURVIVAL で WAVE 20 に到達',     reward: 400,  check: r => r.mode === 'survival' && r.wave >= 20 },
  { id: 'boss1',    name: 'ボスハンター',      desc: 'ボスを1体倒す',                   reward: 100,  check: (r, p) => p.stats.bosses >= 1 },
  { id: 'boss25',   name: 'ボスキラー',        desc: 'ボスを累計25体倒す',              reward: 600,  check: (r, p) => p.stats.bosses >= 25 },
  { id: 'rush5',    name: 'ガントレット',      desc: 'BOSS RUSH で5体撃破',             reward: 300,  check: r => r.mode === 'boss-rush' && r.rush >= 5 },
  { id: 'story',    name: 'NEON END',          desc: 'ストーリー第1章（全8ステージ）をクリア',   reward: 800,  check: (r, p) => p.story >= 8 },
  { id: 'season',   name: 'お祭り好き',        desc: '季節イベントの報酬を獲得',         reward: 200,  check: r => r.mode === 'seasonal' && r.win },
  { id: 'kills1k',  name: '千人斬り',          desc: '累計1000体を撃破',                reward: 500,  check: (r, p) => p.stats.kills >= 1000 },
  { id: 'level20',  name: 'フルチューン',      desc: '1回のプレイでレベル20に到達',      reward: 300,  check: r => r.level >= 20 },
  { id: 'nohit',    name: 'アンタッチャブル',  desc: 'ノーダメージで WAVE 3 に到達',     reward: 300,  check: r => r.noHitWave >= 3 },
  { id: 'daily',    name: '日課',              desc: 'デイリーチャレンジをクリア',       reward: 150,  check: r => r.mode === 'daily' && r.win },
  { id: 'versus',   name: 'AIに勝利',          desc: 'AI VERSUS で勝利',                 reward: 200,  check: r => r.mode === 'ai-versus' && r.win },
  { id: 'online',   name: 'つながる戦場',      desc: 'オンラインで1試合遊ぶ',             reward: 100,  check: r => r.mode?.startsWith('online') },
  { id: 'infinity', name: '∞ 超越者',          desc: '∞ INFINITY CORE を倒す（インフィニティ版）', reward: 5000, check: r => r.infBoss >= 1 },
  { id: 'hangar',   name: 'コレクター',        desc: '全ての機体を解放',                 reward: 1000, check: (r, p) => SHIPS.every(s => p.owned.includes(s.id)) },
  { id: 'arsenal',  name: 'アーセナル',        desc: '全ての武器を解放',                 reward: 1000, check: (r, p) => WEAPONS.every(w => p.owned.includes(w.id)) },
];

// ---------- 3.0: 永続強化（ショップ） ----------
export const PERKS = [
  { id: 'hp',   name: '強化フレーム', desc: '最大HP +10',          max: Infinity, cost: lv => 100 + lv * 75 },
  { id: 'dmg',  name: '火器管制',     desc: '攻撃力 +6%',          max: Infinity, cost: lv => 120 + lv * 100 },
  { id: 'xp',   name: '学習AI',       desc: '獲得経験値 +10%',     max: Infinity, cost: lv => 100 + lv * 75 },
  { id: 'coin', name: 'スポンサー',   desc: '獲得コイン +15%',     max: Infinity, cost: lv => 150 + lv * 120 },
  { id: 'omega', name: 'オメガコア【最強】', desc: 'HP +20・攻撃 +8%・連射 +5%・経験値 +10%・コイン +10%', max: Infinity, cost: lv => 500 + lv * 300 },
  { id: 'nova', name: 'ノヴァ炉心',   desc: 'ノヴァ再使用 -8%（乗算）',     max: Infinity, cost: lv => 150 + lv * 100 },
];

// ---------- 5.0: スペシャル商品 ----------
export const MAXTUNE_LEVEL = 100;
export const INF_VALUE = 1e250; // ∞チューンの「無限」（計算・通信が壊れない範囲の実質無限）
export const SPECIALS = [
  { id: 'breaker', name: '∞ コアブレイカー【対∞ボス】', cost: 30000, desc: '∞ INFINITY CORE 対策：真ダメージ半減＆被弾後の無敵0.8秒・ブラックホールの吸引無効・フェーズ移行の無敵を貫通・適応進化の基準を60秒→20秒に短縮（格納庫でON/OFF）' },
  { id: 'inftune',   name: '∞ インフィニティチューン【最強】', cost: 50000, desc: '全ての強化とショップのパワーアップを∞にした状態でゲーム開始（攻撃力・HP・回避・会心・ノヴァなど。格納庫でON/OFF）' },
  { id: 'maxtune',   name: 'マキシマムチューン', cost: 20000, desc: '全ての強化をレベル100にした状態でゲーム開始（格納庫でON/OFF）' },
  { id: 'omegapack', name: 'オメガパック',       cost: 18000, desc: 'OMEGA・オメガキャノン・NEON SANCTUM・マキシマムチューン・オメガコアLv10 のセット（約40%お得）',
    items: ['omega', 'omegacannon', 'sanctum', 'maxtune'], perks: { omega: 10 } },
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
  { id: 'multi',  name: 'マルチショット',   desc: '弾数 +1',                     apply: p => { p.st.multi++; } },
  { id: 'pierce', name: '貫通弾',           desc: '敵を1体多く貫通',             apply: p => { p.st.pierce++; } },
  { id: 'speed',  name: 'ブースター',       desc: '移動速度 +12%',               apply: p => { p.st.speed *= 1.12; } },
  { id: 'hp',     name: 'アーマー',         desc: '最大HP +25・全回復',          apply: p => { p.maxHp += 25; p.hp = p.maxHp; } },
  { id: 'regen',  name: 'リジェネ回路',     desc: '毎秒HP +1.5 回復',            apply: p => { p.st.regen += 1.5; } },
  { id: 'nano',   name: 'ナノ修復',         desc: 'HPを最大値の45%回復',          apply: p => { p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.45); } },
  { id: 'chain',  name: 'プラズマ連鎖',     desc: '命中時に近くの敵へ連鎖ダメージ', apply: p => { p.st.chain++; } },
  { id: 'phase',  name: 'フェイズシフト',   desc: '被弾後の無敵時間 +35%',        apply: p => { p.st.phase += 0.35; } },
  { id: 'shield', name: 'シールド',         desc: '被弾を1回無効化（重ねがけ可）', apply: p => { p.shield++; } },
  { id: 'emp',    name: 'EMPパルス',        desc: 'ノヴァで周囲の全敵に大ダメージ', apply: p => { p.st.emp++; } },
  { id: 'vamp',   name: '吸収装甲',         desc: '撃破時に確率でHP回復',          apply: p => { p.st.vamp += 0.12; } },
  { id: 'reactor', name: 'リアクター過給',  desc: '攻撃力 +18%・連射速度 +8%',    apply: p => { p.st.dmg *= 1.18; p.st.rate *= 1.08; } },
  { id: 'aisupport', name: 'AI支援コア',    desc: 'AI味方の攻撃力と回復支援を強化', apply: p => { p.st.aiSupport++; }, coop: true },
  { id: 'magnet', name: 'マグネット',       desc: '経験値の回収範囲 +60%',       apply: p => { p.st.magnet *= 1.6; } },
  { id: 'dash',   name: 'フェイズダッシュ', desc: 'ダッシュ再使用 -30%',         apply: p => { p.st.dashCd *= 0.7; } },
  { id: 'crit',   name: 'クリティカル',     desc: '会心率 +15%（2.5倍ダメージ）', apply: p => { p.st.crit += 0.15; } },
  { id: 'rail',   name: 'レールガン',       desc: '弾速 +30%・弾サイズ +25%',    apply: p => { p.st.bspeed *= 1.3; p.st.bsize *= 1.25; } },
  { id: 'nova',   name: 'ノヴァ強化',       desc: 'ノヴァ再使用 -35%・威力 +50%', apply: p => { p.st.novaCd *= 0.65; p.st.novaDmg *= 1.5; } },
  { id: 'auto',   name: 'オートファイア',   desc: '最も危険な敵へ自動照準・連射', apply: p => { p.st.auto = true; }, max: 1 },
  // ---- 4.0 追加強化 ----
  { id: 'bigshot',   name: 'ヘビーバレル',     desc: '弾サイズ +30%・攻撃力 +10%',   apply: p => { p.st.bsize *= 1.3; p.st.dmg *= 1.1; } },
  { id: 'velocity',  name: 'ハイベロシティ',   desc: '弾速 +20%・攻撃力 +5%',        apply: p => { p.st.bspeed *= 1.2; p.st.dmg *= 1.05; } },
  { id: 'bounce',    name: '跳弾',             desc: '弾が壁や画面端で1回多く跳ね返る', apply: p => { p.st.bounce++; } },
  { id: 'homing',    name: 'ホーミング',       desc: '弾がゆるやかに敵を追尾',        apply: p => { p.st.homing += 1.5; } },
  { id: 'split',     name: '分裂弾',           desc: '命中時に小さな弾が2発飛び散る',  apply: p => { p.st.split++; }, pve: true },
  { id: 'burn',      name: '焼夷弾',           desc: '命中した敵を3秒間燃やす（毎秒+4）', apply: p => { p.st.burn += 4; }, pve: true },
  { id: 'frost',     name: '冷凍弾',           desc: '命中した敵の速度を下げる',       apply: p => { p.st.frost += 0.15; }, pve: true },
  { id: 'blast',     name: '炸裂弾',           desc: '命中時に小爆発（範囲 +35）',      apply: p => { p.st.aoe += 35; }, pve: true },
  { id: 'backshot',  name: 'バックショット',   desc: '後方にも1発撃つ',               apply: p => { p.st.back++; } },
  { id: 'sideshot',  name: 'サイドショット',   desc: '左右にも1発ずつ撃つ',           apply: p => { p.st.side++; } },
  { id: 'drone',     name: '支援ドローン',     desc: '自動で敵を撃つドローンを追加',   apply: p => { p.st.drone++; } },
  { id: 'orbit',     name: 'オービタル',       desc: '周囲を回って敵を削る光球を追加', apply: p => { p.st.orbit++; }, pve: true },
  { id: 'pulse',     name: 'ショックパルス',   desc: '5秒ごとに周囲へ衝撃波',          apply: p => { p.st.pulse++; }, pve: true },
  { id: 'thorns',    name: '反射装甲',         desc: '被弾時に周囲の敵へダメージ',     apply: p => { p.st.thorns += 30; }, pve: true },
  { id: 'execute',   name: '処刑プロトコル',   desc: 'HPが少ない雑魚敵を即撃破（+6%）', apply: p => { p.st.execute += 0.06; }, pve: true },
  { id: 'leech',     name: 'ライフスティール', desc: '与ダメージの1.5%を回復',        apply: p => { p.st.leech += 0.015; } },
  { id: 'armor',     name: '装甲板',           desc: '受けるダメージ -2',             apply: p => { p.st.armor += 2; } },
  { id: 'dodge',     name: '回避回路',         desc: '6%の確率で被弾を回避（最大75%）', apply: p => { p.st.dodge += 0.06; } },
  { id: 'berserk',   name: 'バーサーカー',     desc: 'HP50%以下で攻撃力 +30%',        apply: p => { p.st.berserk += 0.3; } },
  { id: 'critdmg',   name: '致命打',           desc: '会心ダメージ倍率 +0.5',         apply: p => { p.st.critMul += 0.5; } },
  { id: 'scholar',   name: '学習回路',         desc: '獲得経験値 +20%',               apply: p => { p.st.xpBonus += 0.2; }, pve: true },
  { id: 'novaheal',  name: 'ノヴァ回復',       desc: 'ノヴァ発動時にHP +20',          apply: p => { p.st.novaHeal += 20; } },
  { id: 'dashstrike', name: 'ダッシュ衝撃',    desc: 'ダッシュで触れた敵にダメージ',   apply: p => { p.st.dashDmg += 40; }, pve: true },
  { id: 'secondwind', name: 'セカンドウィンド', desc: '倒れても1回HP50%で復活',        apply: p => { p.revives++; } },
  { id: 'barrier',   name: 'バリア再生',       desc: '一定時間ごとにシールドを自動補充', apply: p => { p.st.barrier++; } },
  { id: 'giant',     name: '巨人化',           desc: '最大HP +40・少し大きく遅くなる', apply: p => { p.maxHp += 40; p.hp += 40; p.r += 2; p.st.speed *= 0.96; } },
  { id: 'mini',      name: '小型化',           desc: '当たり判定 -12%・速度 +5%',      apply: p => { p.r = Math.max(8, p.r * 0.88); p.st.speed *= 1.05; } },
  { id: 'overclock', name: 'オーバークロック', desc: '連射速度 +35%・攻撃力 -8%',      apply: p => { p.st.rate *= 1.35; p.st.dmg *= 0.92; } },
  { id: 'glasscannon', name: 'グラスキャノン', desc: '攻撃力 +40%・最大HP -15',        apply: p => { p.st.dmg *= 1.4; p.maxHp = Math.max(20, p.maxHp - 15); p.hp = Math.min(p.hp, p.maxHp); } },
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
