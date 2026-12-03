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
};

export const UPGRADES = [
  { id: 'dmg',    name: 'パワーコア',       desc: '攻撃力 +25%',                 apply: p => { p.st.dmg *= 1.25; } },
  { id: 'rate',   name: 'ラピッドファイア', desc: '連射速度 +20%',               apply: p => { p.st.rate *= 1.2; } },
  { id: 'multi',  name: 'マルチショット',   desc: '弾数 +1',                     apply: p => { p.st.multi++; }, max: 5 },
  { id: 'pierce', name: '貫通弾',           desc: '敵を1体多く貫通',             apply: p => { p.st.pierce++; }, max: 4 },
  { id: 'speed',  name: 'ブースター',       desc: '移動速度 +12%',               apply: p => { p.st.speed *= 1.12; }, max: 5 },
  { id: 'hp',     name: 'アーマー',         desc: '最大HP +25・全回復',          apply: p => { p.maxHp += 25; p.hp = p.maxHp; } },
  { id: 'regen',  name: 'ナノ修復',         desc: '毎秒HP +1.5 回復',            apply: p => { p.st.regen += 1.5; }, max: 5 },
  { id: 'magnet', name: 'マグネット',       desc: '経験値の回収範囲 +60%',       apply: p => { p.st.magnet *= 1.6; }, max: 3 },
  { id: 'dash',   name: 'フェイズダッシュ', desc: 'ダッシュ再使用 -30%',         apply: p => { p.st.dashCd *= 0.7; }, max: 3 },
  { id: 'crit',   name: 'クリティカル',     desc: '会心率 +15%（2.5倍ダメージ）', apply: p => { p.st.crit += 0.15; }, max: 4 },
  { id: 'rail',   name: 'レールガン',       desc: '弾速 +30%・弾サイズ +25%',    apply: p => { p.st.bspeed *= 1.3; p.st.bsize *= 1.25; }, max: 3 },
  { id: 'nova',   name: 'ノヴァ強化',       desc: 'ノヴァ再使用 -35%・威力 +50%', apply: p => { p.st.novaCd *= 0.65; p.st.novaDmg *= 1.5; }, max: 3 },
  { id: 'auto',   name: 'オートファイア',   desc: '最も危険な敵へ自動照準・連射', apply: p => { p.st.auto = true; }, max: 1 },
];

export const STAGES = [
  { name: 'NEON GATE',     kills: 20, mix: ['chaser'], hpMul: 1.0, spMul: 1.0,
    text: 'ネオン都市の外壁に侵入者。最初のゲートを守り抜け。',
    boss: { name: 'GATEKEEPER', hp: 900, color: '#ff4d6d', pat: ['ring', 'spread'] } },
  { name: 'CIRCUIT ALLEY', kills: 25, mix: ['chaser', 'runner'], hpMul: 1.2, spMul: 1.05,
    text: '回路の路地を高速の群れが駆け抜ける。足を止めるな。',
    boss: { name: 'VOLT HOUND', hp: 1300, color: '#ffb703', pat: ['charge', 'ring'] } },
  { name: 'DATA FOREST',   kills: 30, mix: ['chaser', 'runner', 'splitter'], hpMul: 1.45, spMul: 1.1,
    text: 'データの森で増殖するウイルス。分裂体に注意。',
    boss: { name: 'MYCELIUM', hp: 1800, color: '#f72585', pat: ['spread', 'summon', 'ring'] } },
  { name: 'IRON TIDE',     kills: 32, mix: ['chaser', 'runner', 'tank'], hpMul: 1.7, spMul: 1.15,
    text: '重装甲の波が押し寄せる。火力を集中させろ。',
    boss: { name: 'DREADNOUGHT', hp: 2600, color: '#9d4edd', pat: ['spiral', 'charge'] } },
  { name: 'SNIPER RIDGE',  kills: 35, mix: ['chaser', 'sniper', 'runner'], hpMul: 2.0, spMul: 1.2,
    text: '尾根から狙撃手が狙っている。弾道を読め。',
    boss: { name: 'HAWKEYE', hp: 3200, color: '#06d6a0', pat: ['snipe', 'spread', 'snipe', 'ring'] } },
  { name: 'GLITCH CITY',   kills: 38, mix: ['chaser', 'runner', 'tank', 'sniper', 'splitter'], hpMul: 2.6, spMul: 1.35,
    text: '都市全体がバグに侵された。すべての敵が現れる。',
    boss: { name: 'GLITCH QUEEN', hp: 4200, color: '#4cc9f0', pat: ['spiral', 'spread', 'summon'] } },
  { name: 'VOID CORE',     kills: 40, mix: ['chaser', 'runner', 'tank', 'sniper', 'splitter'], hpMul: 3.6, spMul: 1.6,
    text: '虚無の核心部。ここを越えれば終点は近い。',
    boss: { name: 'VOID HEART', hp: 5600, color: '#b5179e', pat: ['ring', 'spiral', 'snipe', 'summon'] } },
  { name: 'NEON END',      kills: 45, mix: ['chaser', 'runner', 'tank', 'sniper', 'splitter'], hpMul: 5.2, spMul: 1.9,
    text: '最終決戦。すべてを終わらせる NULL Ω が待つ。',
    boss: { name: 'NULL Ω', hp: 8200, color: '#ffffff', pat: ['spiral', 'spread', 'charge', 'snipe', 'summon', 'ring'] } },
];

export const HIDDEN_BOSS = { name: 'NULL Ω', hp: 8200, color: '#ffffff', pat: ['spiral', 'spread', 'charge', 'snipe', 'summon', 'ring'] };

export const PLAYER_COLORS = ['#4cc9f0', '#ff9f1c', '#80ff72', '#ff5ccd', '#ffe66d', '#c77dff', '#5ef2d5', '#ff6b6b', '#a0c4ff', '#fdffb6'];

// 年中行事イベント（日本時間）。期間中のみ SEASONAL RAID が開催される
export const SEASONS = [
  { id: 'newyear',    name: 'お正月',     title: 'NEW YEAR RAID',  from: [1, 1],   to: [1, 7],
    colors: ['#ff3b3b', '#ffd166', '#ffffff'], mix: ['chaser', 'runner', 'splitter'], kills: 30, reward: '初日の出バッジ',
    boss: { name: 'SHISHI-MAI', hp: 3000, color: '#ff3b3b', pat: ['ring', 'charge', 'spread'] } },
  { id: 'setsubun',   name: '節分',       title: 'SETSUBUN RAID',  from: [2, 1],   to: [2, 4],
    colors: ['#ff4d4d', '#4d79ff', '#ffe66d'], mix: ['chaser', 'tank', 'runner'], kills: 30, reward: '福豆バッジ',
    boss: { name: 'AKA-ONI', hp: 3200, color: '#ff4d4d', pat: ['charge', 'spread', 'summon'] } },
  { id: 'hinamatsuri', name: 'ひな祭り',  title: 'HINA RAID',      from: [3, 1],   to: [3, 3],
    colors: ['#ffafcc', '#cdb4db', '#a2d2ff'], mix: ['chaser', 'splitter', 'sniper'], kills: 30, reward: '菱餅バッジ',
    boss: { name: 'HINA EMPRESS', hp: 3000, color: '#ffafcc', pat: ['spiral', 'ring'] } },
  { id: 'kodomo',     name: 'こどもの日', title: 'KOINOBORI RAID', from: [5, 1],   to: [5, 5],
    colors: ['#4361ee', '#f72585', '#4cc9f0'], mix: ['runner', 'chaser', 'splitter'], kills: 30, reward: '鯉のぼりバッジ',
    boss: { name: 'KOINOBORI', hp: 3200, color: '#4361ee', pat: ['charge', 'spiral', 'charge'] } },
  { id: 'tanabata',   name: '七夕',       title: 'TANABATA RAID',  from: [7, 1],   to: [7, 7],
    colors: ['#ffe66d', '#80ffdb', '#c77dff'], mix: ['chaser', 'sniper', 'runner'], kills: 30, reward: '短冊バッジ',
    boss: { name: 'MILKY WAY', hp: 3400, color: '#ffe66d', pat: ['spiral', 'snipe', 'ring'] } },
  { id: 'obon',       name: 'お盆',       title: 'OBON RAID',      from: [8, 13],  to: [8, 16],
    colors: ['#9bf6ff', '#bdb2ff', '#fdffb6'], mix: ['chaser', 'splitter', 'sniper'], kills: 30, reward: '灯籠バッジ',
    boss: { name: 'TOURO SPIRIT', hp: 3400, color: '#9bf6ff', pat: ['ring', 'summon', 'spiral'] } },
  { id: 'halloween',  name: 'ハロウィン', title: 'HALLOWEEN RAID', from: [10, 25], to: [10, 31],
    colors: ['#ff8c00', '#9d4edd', '#80ff72'], mix: ['chaser', 'runner', 'splitter', 'sniper'], kills: 30, reward: 'ジャック・オ・ランタンバッジ',
    boss: { name: 'PUMPKIN KING', hp: 3600, color: '#ff8c00', pat: ['spread', 'summon', 'spiral', 'charge'] } },
  { id: 'christmas',  name: 'クリスマス', title: 'XMAS RAID',      from: [12, 20], to: [12, 25],
    colors: ['#ef233c', '#2ec4b6', '#ffffff'], mix: ['chaser', 'tank', 'runner', 'sniper'], kills: 30, reward: 'スノーフレークバッジ',
    boss: { name: 'KRAMPUS', hp: 3800, color: '#ef233c', pat: ['ring', 'spread', 'summon', 'spiral'] } },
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
