// 6.0 で追加したコンテンツのデータ（必殺技・合体進化・ローグ・新ボス・第2章・実績）
import { STAGES, ACHIEVEMENTS, ENEMIES, NEW_BOSSES, RUSH_BOSSES } from './data.js?v=6.0.0';

// ---------- 必殺技（機体ごとに1つ） ----------
export const SKILLS = {
  vanguard: { id: 'barrage', name: '全方位斉射', cd: 14, dur: 0,   desc: '全方向へ36発の強化弾を放つ' },
  striker:  { id: 'slow',    name: 'タイムスロー', cd: 20, dur: 4, desc: '4秒間、敵と敵弾を遅くする（対戦では自分が加速）' },
  titan:    { id: 'bastion', name: '不落の盾',   cd: 20, dur: 4,   desc: '4秒間ダメージを受けず、近くの敵弾を消す（対戦では2秒）' },
  phantom:  { id: 'clone',   name: '分身',       cd: 18, dur: 6,   desc: '6秒間、2体の分身が一緒に撃つ' },
  omega:    { id: 'beam',    name: 'オメガビーム', cd: 16, dur: 2, desc: '2秒間、照準方向へ巨大レーザーを照射' },
};
export const skillOf = p => SKILLS[p.ship] || SKILLS.vanguard;

// ---------- 合体進化（2つの強化を持っていると、レベルアップの候補に出る） ----------
export const EVOLUTIONS = [
  { id: 'thunder',   need: ['pierce', 'chain'],     name: '雷槍',         desc: '命中した敵から最大4体へ雷が走る（威力60%）' },
  { id: 'wing',      need: ['drone', 'homing'],     name: '無人機編隊',   desc: 'ドローン +3機・ドローンの威力2倍', apply: p => { p.st.drone += 3; } },
  { id: 'inferno',   need: ['burn', 'blast'],       name: '獄炎',         desc: '燃えている敵が倒れると大爆発する' },
  { id: 'absolute',  need: ['frost', 'nova'],       name: '絶対零度',     desc: 'ノヴァで画面内の敵を3秒間凍らせる（ボスは減速）' },
  { id: 'saturn',    need: ['orbit', 'bigshot'],    name: '土星の環',     desc: '光球 +3・威力2.5倍・範囲拡大・敵弾を消す', apply: p => { p.st.orbit += 3; } },
  { id: 'vampire',   need: ['leech', 'vamp'],       name: '吸血王',       desc: '敵を倒すたびに最大HPの3%を回復' },
  { id: 'fortress',  need: ['armor', 'shield'],     name: '不動要塞',     desc: '12秒ごとにシールド補充・割れると衝撃波' },
  { id: 'ricochet',  need: ['bounce', 'velocity'],  name: '無限反射',     desc: '跳弾 +5・跳ね返るたびに威力 +30%', apply: p => { p.st.bounce += 5; } },
  { id: 'reaper',    need: ['execute', 'crit'],     name: '死神',         desc: '会心率 +20%・HP30%以下の雑魚を会心で即撃破', apply: p => { p.st.crit += 0.2; } },
  { id: 'overheat',  need: ['overclock', 'berserk'], name: '限界突破',    desc: '敵を倒すと3秒間、連射速度1.6倍' },
  { id: 'afterimage', need: ['dash', 'phase'],      name: '残像',         desc: 'ダッシュ地点に爆発する残像を残す・無敵時間延長' },
  { id: 'gravity',   need: ['pulse', 'magnet'],     name: '重力波',       desc: '衝撃波が3倍に強化され、敵を引き寄せる' },
];

// ---------- NEON ROGUE ----------
export const ROGUE_FLOORS = 12;
export const NODE_TYPES = {
  battle: { icon: '⚔', name: '戦闘' }, elite: { icon: '💀', name: '強敵' }, shop: { icon: '🛒', name: 'ショップ' },
  rest: { icon: '🔥', name: '休憩' }, event: { icon: '❓', name: 'イベント' }, boss: { icon: '👑', name: 'ボス' },
};
export const RELICS = [
  { id: 'gear',    name: '金の歯車',     desc: '獲得ゴールド +40%' },
  { id: 'buckler', name: '古びた盾',     desc: '戦闘開始時にシールド +1' },
  { id: 'redcore', name: '赤い核',       desc: '攻撃力 +25%', get: p => { p.st.dmg *= 1.25; } },
  { id: 'bluecore', name: '蒼い核',      desc: '連射速度 +20%', get: p => { p.st.rate *= 1.2; } },
  { id: 'seed',    name: '命の種',       desc: '最大HP +40', get: p => { p.maxHp += 40; p.hp += 40; } },
  { id: 'fang',    name: '吸血鬼の牙',   desc: '戦闘に勝つとHP15%回復' },
  { id: 'twin',    name: '双子の弾倉',   desc: '弾数 +1', get: p => { p.st.multi++; } },
  { id: 'boots',   name: '加速靴',       desc: '移動 +12%・ダッシュ再使用 -25%', get: p => { p.st.speed *= 1.12; p.st.dashCd *= 0.75; } },
  { id: 'sand',    name: '時の砂',       desc: '必殺技の再使用 -35%' },
  { id: 'stone',   name: '賢者の石',     desc: '強化の選択肢 +1' },
  { id: 'card',    name: '会員証',       desc: 'ショップが30%引き' },
  { id: 'feather', name: '不死鳥の羽',   desc: '一度だけHP50%で復活', get: p => { p.revives++; } },
];
// 効果: hp=最大HPに対する割合, gold, relic=1, up=1（ランダム強化）, maxHp
export const EVENTS = [
  { title: '壊れた自販機', text: '火花を散らす自販機。まだ電源が入っている。',
    a: [{ t: '叩いてみる（HP -15% / 遺物を得る）', hp: -0.15, relic: 1 }, { t: '小銭だけ拾う（+40 G）', gold: 40 }] },
  { title: '漂流する医療ドローン', text: '「負傷者ヲ確認。治療シマスカ？」',
    a: [{ t: '治療してもらう（HP +50%）', hp: 0.5 }, { t: '部品をもらう（最大HP +20）', maxHp: 20 }] },
  { title: '闇商人', text: '「いい物があるよ。ちょっと痛いけどね」',
    a: [{ t: '取引する（HP -25% / 強化2つ）', hp: -0.25, up: 2 }, { t: '断る' }] },
  { title: '封印されたデータ', text: '暗号化された箱。開ける鍵は、お金か力か。',
    a: [{ t: '解読を依頼（-60 G / 遺物を得る）', gold: -60, relic: 1 }, { t: 'こじ開ける（HP -10% / 強化1つ）', hp: -0.1, up: 1 }] },
  { title: '静かな通信塔', text: '誰かの声が聞こえる。「…まだ、戦っているのか」',
    a: [{ t: '耳を傾ける（強化1つ）', up: 1 }, { t: '電力を抜き取る（+70 G）', gold: 70 }] },
  { title: '賭博端末', text: '「五分五分ノ勝負、イカガ？」',
    a: [{ t: '50 G 賭ける（勝てば +130 G）', gamble: 50, win: 180 }, { t: '立ち去る' }] },
];

// ---------- 新ボス（kind ごとに攻略法が違う） ----------
export const GIMMICK_BOSSES = [
  { name: 'HEXA FORTRESS', kind: 'parts',  color: '#7ae7ff', r: 54, pat: ['ring', 'spread', 'wall'],     hint: '6つの砲台を全部壊せ！ 本体が無防備になる' },
  { name: 'TERRAFORMER',   kind: 'terra',  color: '#ffb35c', r: 50, pat: ['terra', 'spread', 'terra', 'charge', 'ring'], hint: '壁と溶岩で地形が変わる。予告の円から離れろ' },
  { name: 'GEMINI',        kind: 'gemini', color: '#ff7ad9', r: 50, pat: ['spiral', 'spread', 'ring', 'charge'],  hint: '分裂したら、15秒以内に2体とも倒せ' },
];
Object.assign(ENEMIES, {
  turret: { r: 17, hp: 120, sp: 0, dmg: 12, xp: 2, score: 60, color: '#7ae7ff' },
  twin:   { r: 34, hp: 400, sp: 130, dmg: 20, xp: 6, score: 300, color: '#ff7ad9' },
  dummy:  { r: 18, hp: 25, sp: 0, dmg: 0, xp: 2, score: 5, color: '#8fa3c7' },
});
NEW_BOSSES.push(...GIMMICK_BOSSES);
RUSH_BOSSES.splice(RUSH_BOSSES.length - 1, 0, ...GIMMICK_BOSSES);

// ---------- ストーリー第2章 ----------
export const CHAPTER1 = STAGES.length;
STAGES.push(
  { map: 'grid', name: 'AFTERGLOW', kills: 40, mix: ['chaser', 'runner', 'swarm', 'bomber', 'sniper'], hpMul: 5.6, spMul: 1.45,
    lore: 'NULL Ω の停止から三日。静まったはずの都市に、見知らぬ信号が灯る。', text: '復興中の外縁部で、正体不明の部隊と遭遇。',
    talk: [['ORBIT', '久しぶり。……休暇は終わりみたい。'], ['あなた', '敵は片付いたはずだ。'], ['ORBIT', '中枢AIはね。でも、アリーナを「作らせた」誰かがいる。']],
    end: [['ORBIT', 'この残骸、都市の規格じゃない。外から来てる。']],
    boss: { ...GIMMICK_BOSSES[0], hp: 7000 } },
  { map: 'pillars', name: 'RUST GARDEN', kills: 42, mix: ['chaser', 'tank', 'healer', 'splitter', 'artillery'], hpMul: 6.2, spMul: 1.5,
    lore: '廃棄区画では、壊れた機械が庭を作り続けていた。', text: '修復機に守られた重装部隊を突破せよ。',
    talk: [['ORBIT', 'ここ、機械たちが自分で直し合ってる。'], ['???', '……帰れ。ここは、もう戦場ではない。'], ['あなた', '今の声は誰だ？']],
    end: [['???', '強いな。だが、強さだけでは門は開かない。']],
    boss: { ...GIMMICK_BOSSES[1], hp: 8200 } },
  { map: 'fortress', name: 'MIRROR LINE', kills: 44, mix: ['runner', 'phase-stalker', 'sniper', 'swarm', 'bomber'], hpMul: 6.8, spMul: 1.6,
    lore: '鏡面の防衛線。敵はあなたの戦い方を写し取っていく。', text: '自分と同じ動きをする敵に注意。',
    talk: [['ORBIT', '敵の動き、あなたの戦闘記録とそっくり。'], ['???', 'アリーナは試験場だ。最も優れた操縦者を選ぶための。'], ['あなた', '選んで、どうする。']],
    end: [['???', '答えは塔の上にある。来るがいい。']],
    boss: { ...GIMMICK_BOSSES[2], hp: 9400 } },
  { map: 'rift', name: 'SILENT TOWER', kills: 46, mix: ['tank', 'sniper', 'artillery', 'healer', 'phase-stalker', 'bomber'], hpMul: 7.6, spMul: 1.7,
    lore: '空へ伸びる塔。その頂から、すべての信号が送られている。', text: '塔の番人が全戦力で迎え撃つ。',
    talk: [['ORBIT', 'わかった。声の主は、最初の操縦者「ゼロ」。'], ['ゼロ', '私はここで百年、後継者を待っていた。'], ['あなた', '街を巻き込んでまで？']],
    end: [['ゼロ', '……ならば、最後の試験をしよう。']],
    boss: { name: 'TOWER WARDEN', hp: 11000, color: '#a0c4ff', pat: ['wall', 'orbit', 'mines', 'spiral', 'snipe'] } },
  { map: 'grid', name: 'NEW CORE', kills: 50, mix: ['chaser', 'runner', 'tank', 'sniper', 'splitter', 'artillery', 'phase-stalker', 'healer', 'bomber', 'swarm'], hpMul: 8.6, spMul: 1.8,
    lore: '塔の頂。百年の孤独が、最後の相手になる。', text: 'ゼロの機体を止め、アリーナを終わらせろ。',
    talk: [['ゼロ', '私に勝てば、アリーナの核はお前のものだ。'], ['ORBIT', '受け取っちゃだめ。次の「ゼロ」になるだけ。'], ['あなた', '核は要らない。壊しに来た。']],
    end: [['ゼロ', 'そうか……壊す、という答えもあったのか。'], ['ORBIT', 'おかえり。今度こそ、本当の休暇にしよう。']],
    boss: { name: 'ZERO, THE FIRST', kind: 'gemini', r: 52, hp: 14000, color: '#ffffff', pat: ['spiral', 'terra', 'orbit', 'snipe', 'wall', 'charge'], hint: '分裂したら、15秒以内に2体とも倒せ' } },
);

ACHIEVEMENTS.push(
  { id: 'tutorial', name: '訓練完了',     desc: 'チュートリアルを最後まで終える',        reward: 200,  check: r => r.mode === 'tutorial' && r.win },
  { id: 'evolve',   name: '合体進化',     desc: '1回のプレイで合体進化を3つ手に入れる',  reward: 400,  check: r => r.evos >= 3 },
  { id: 'rogue',    name: '迷宮踏破',     desc: 'NEON ROGUE をクリアする',               reward: 1000, check: r => r.mode === 'rogue' && r.win },
  { id: 'story2',   name: 'NEW CORE',     desc: 'ストーリー第2章をクリアする',           reward: 1200, check: (r, p) => p.story >= STAGES.length },
  { id: 'team',     name: 'チームの力',   desc: 'チーム戦で勝利する',                    reward: 300,  check: r => r.team && r.win },
  { id: 'tower5',   name: '∞ 登塔者',     desc: '∞ TOWER で5階を突破（インフィニティ版）', reward: 5000, check: r => r.towerFloor >= 5 },
);
