// 画面遷移・HUD・オンラインロビー
import { Game, MODE_NAMES, SAVE_MODES } from './game.js?v=6.0.0';
import { STAGES, UPGRADES, ENEMIES, SEASONS, activeSeason, nextSeason, jstMonthDay,
  WEAPONS, SHIPS, MAPS, ACHIEVEMENTS, PERKS, DAILY_MODS, DAILY_GOAL, SPECIALS, INFINITY, STORE_PREFIX } from './data.js?v=6.0.0';
import { setupInput } from './input.js?v=6.0.0';
import { sfx, isSoundOn, setSound } from './audio.js?v=6.0.0';
import { Net, warmServer } from './net.js?v=6.0.0';
import { CHAPTER1, EVOLUTIONS, EVENTS, GIMMICK_BOSSES, NODE_TYPES, RELICS, ROGUE_FLOORS, SKILLS } from './content.js?v=6.0.0';
import { tick as musicTick, isBgmOn, setBgm } from './music.js?v=6.0.0';

const $ = id => document.getElementById(id);
const TEST = new URLSearchParams(location.search).has('test');
const store = {
  get(k, d) { try { const v = localStorage.getItem(STORE_PREFIX + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(STORE_PREFIX + k, JSON.stringify(v)); } catch {} },
};

// ---------- 3.0: プロフィール（コイン・所持品・実績） ----------
const FREE = ['vanguard', 'blaster', 'grid'];
function loadProfile() {
  const d = store.get('profile', {});
  return {
    coins: d.coins || 0, owned: [...new Set([...FREE, ...(d.owned || [])])],
    sel: { ship: 'vanguard', weapon: 'blaster', map: 'grid', maxTune: false, ...(d.sel || {}) },
    perks: d.perks || {}, ach: d.ach || {}, stats: { kills: 0, bosses: 0, runs: 0, ...(d.stats || {}) },
    daily: d.daily || { date: '', done: false },
  };
}
let profile = loadProfile();
const saveProfile = () => store.set('profile', profile);
const loadout = () => ({ ship: profile.sel.ship, weapon: profile.sel.weapon, perks: { ...profile.perks }, maxTune: !!profile.sel.maxTune && profile.owned.includes('maxtune'), infTune: !!profile.sel.infTune && profile.owned.includes('inftune'), breaker: !!profile.sel.breaker && profile.owned.includes('breaker') });
// インフィニティ版は全商品無料
const price = c => (INFINITY ? 0 : c);
const nameOf = id => [...SHIPS, ...WEAPONS, ...MAPS].find(x => x.id === id)?.name || id;

// 日本時間の日付で決まるデイリーチャレンジ
function jstDate() { const d = new Date(Date.now() + 9 * 3600e3); return d.toISOString().slice(0, 10); }
function hash(str) { let h = 2166136261; for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }
function dailyFor(date = jstDate()) {
  const h = hash(date);
  const ms = MAPS.filter(x => !x.best), ss = SHIPS.filter(x => !x.best), ws = WEAPONS.filter(x => !x.best); // 最強アイテムは日替わりに出さない
  return { date, mod: DAILY_MODS[h % DAILY_MODS.length].id, map: ms[(h >>> 4) % ms.length].id,
    ship: ss[(h >>> 8) % ss.length].id, weapon: ws[(h >>> 12) % ws.length].id };
}
const DAILY_REWARD = 300;

const canvas = $('game');
let lastMode = null, lastOpts = {};

const game = new Game(canvas, {
  onHud: renderHud,
  onBanner: showBanner,
  onLevelUp: showLevelUp,
  onOver: showOver,
  onRogue: renderRogue,
  onTutorial: showTutorial,
  onAutoLow: () => { store.set('settings', game.settings); },
  onHurt: () => { const f = $('hurtFlash'); f.classList.add('on'); setTimeout(() => f.classList.remove('on'), 60); },
});
const tickInput = setupInput(game, canvas, togglePause);

// ---------- 画面 ----------
const screens = ['menu', 'hangar', 'storyMap', 'online', 'levelUp', 'pause', 'over', 'help', 'settings', 'rogueView', 'talk'];
function show(id) {
  for (const s of screens) $(s).hidden = s !== id;
  $('hud').hidden = !!id && !['levelUp', 'pause', 'over'].includes(id);
  $('tutBox').hidden = true; levelPick = null;
  if (id === 'menu') { game.stop(); renderBest(); renderResume(); renderRejoin(); }
}
function renderBest() {
  const b = store.get('best', { score: 0, wave: 0 });
  const cleared = store.get('story', 0);
  $('best').textContent = `BEST: WAVE ${b.wave} · ${b.score} pts ・ BOSS RUSH ${store.get('rushBest', 0)} ・ STORY ${cleared}/${STAGES.length}${store.get('rogueBest', 0) ? ` ・ ROGUE ${store.get('rogueBest', 0)}F` : ''}${store.get('towerBest', 0) ? ` ・ ∞ TOWER ${store.get('towerBest', 0)}F` : ''}`;
  $('tutorialBtn').hidden = !!profile.ach.tutorial;
  const got = store.get('rewards', []);
  $('rewards').textContent = got.length ? `獲得報酬: ${got.map(id => SEASONS.find(s => s.id === id)?.reward).filter(Boolean).join('・')}` : '';
  renderSeason();
  renderProfile();
}
function renderProfile() {
  $('coins').textContent = `◎ ${profile.coins}`;
  $('loadoutInfo').textContent = `${nameOf(profile.sel.ship)} / ${nameOf(profile.sel.weapon)} / ${nameOf(profile.sel.map)}${loadout().infTune ? ' / 全強化∞' : loadout().maxTune ? ' / 全強化Lv100' : ''}`;
  const d = dailyFor(), mod = DAILY_MODS.find(m => m.id === d.mod);
  const done = profile.daily.date === d.date && profile.daily.done;
  $('dailySub').textContent = `${mod.name}・${nameOf(d.map)}・WAVE ${DAILY_GOAL} ${done ? '✓ 達成済み' : `報酬 ◎${DAILY_REWARD}`}`;
  $('dailyBtn').classList.toggle('done', done);
}

// 開催中の季節イベント。テスト時は ?season=ID で強制開催
function currentSeason() {
  const q = new URLSearchParams(location.search).get('season');
  if (TEST) return SEASONS.find(s => s.id === q) || activeSeason() || nextSeason();
  return activeSeason();
}
function renderSeason() {
  const s = currentSeason();
  const banner = $('seasonBanner'), btn = $('seasonalRaid');
  btn.disabled = !s;
  if (s) {
    const until = `${s.to[0]}/${s.to[1]}`;
    banner.textContent = `🎉 ${s.name}イベント「${s.title}」開催中（〜${until} 日本時間）・ ${s.boss.name} を倒して「${s.reward}」を手に入れよう`;
    banner.classList.add('live');
    document.documentElement.style.setProperty('--season', s.colors[0]);
    $('seasonSub').textContent = `${s.name}限定 · ${s.boss.name}`;
    $('eventCountdown').hidden = !s.countdown;
  } else {
    const n = nextSeason();
    banner.textContent = `次の季節イベント: ${n.name}（${n.from[0]}/${n.from[1]}〜${n.to[0]}/${n.to[1]} 日本時間）`;
    banner.classList.remove('live');
    document.documentElement.style.removeProperty('--season');
    $('seasonSub').textContent = `次回: ${n.name} ${n.from[0]}/${n.from[1]}〜`;
    $('eventCountdown').hidden = true;
  }
  tickCountdown();
}

// 年越しイベント中は日本時間の新年までカウントダウン
function tickCountdown() {
  const el = $('eventCountdown');
  if (el.hidden) return;
  const now = Date.now(), d = new Date(now + 9 * 3600e3);
  const target = Date.UTC(d.getUTCFullYear() + 1, 0, 1) - 9 * 3600e3;
  const r = Math.max(0, target - now);
  const hms = [Math.floor(r / 3600e3) % 24, Math.floor(r / 60e3) % 60, Math.floor(r / 1e3) % 60].map(n => String(n).padStart(2, '0')).join(':');
  el.textContent = r ? `⏳ 新年まで ${hms}` : '🎆 HAPPY NEW YEAR!';
}
setInterval(tickCountdown, 1000);

// ---------- セーブ / 再開 ----------
function saveRun() {
  const d = game.serialize();
  if (d) store.set('save', d);
}
function renderResume() {
  const d = store.get('save', null), b = $('resumeRun');
  b.hidden = !d;
  if (d) b.textContent = `▶ ${MODE_NAMES[d.mode] || d.mode} を再開 · SCORE ${d.score || 0}`;
}
$('resumeRun').onclick = () => {
  const d = store.get('save', null);
  if (!d) return;
  lastMode = d.mode; lastOpts = { stage: d.stage, season: d.season };
  show(null);
  game.resize();
  game.restore(d);
  sfx('click');
};
setInterval(() => { if (game.running && !game.paused) saveRun(); }, 5000);
// 試合中に閉じた・再読み込みしたときは、すぐ退出せず短い間だけ席を残す
addEventListener('pagehide', () => {
  saveRun();
  if (!net.connected) return;
  if (onlineRunning()) { saveSession(22000); net.send({ type: 'bye' }); } else net.send({ type: 'leave' });
});

function startMode(mode, opts = {}) {
  if (SAVE_MODES.has(mode)) store.set('save', null);
  if (!opts.loadout) {
    // 機体・武器・マップを反映（ストーリーはステージ固有マップ、デイリーは日替わり）
    opts = { ...opts, loadout: loadout() };
    if (mode === 'daily') { opts.daily = dailyFor(); opts.map = opts.daily.map; opts.loadout = { ...opts.loadout, ship: opts.daily.ship, weapon: opts.daily.weapon }; }
    else if (mode === 'tutorial') opts.map = 'grid';
    else if (mode !== 'story' && mode !== 'seasonal' && !opts.map) opts.map = profile.sel.map;
  }
  lastMode = mode; lastOpts = opts;
  show(null);
  game.resize();
  game.start(mode, opts);
  hudLast = 0; renderHud(game.hud()); // 前の試合の表示を残さない
  const lore = mode === 'story' ? STAGES[opts.stage || 0].lore : '';
  $('hudLore').textContent = lore; $('hudLore').hidden = !lore;
  sfx('click');
  const talk = mode === 'story' && STAGES[opts.stage || 0].talk;
  if (talk) { game.paused = true; playTalk(talk, () => { game.paused = false; }); }
}

function showBanner(text) {
  if (!text) return;
  const b = $('banner');
  b.textContent = text;
  b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
}

// ---------- 6.0: 会話 ----------
let talkEnd = null;
function playTalk(lines, done) {
  let i = 0;
  const fin = () => { $('talk').hidden = true; talkEnd = null; done(); };
  const put = () => {
    if (i >= lines.length) { fin(); return; }
    const [who, text] = lines[i++];
    $('talkName').textContent = who; $('talkText').textContent = text;
    $('talkNext').textContent = i >= lines.length ? '閉じる' : '次へ ▶';
    sfx('gem');
  };
  $('talkNext').onclick = put; $('talkSkip').onclick = fin; talkEnd = fin;
  $('talk').hidden = false;
  put();
  setTimeout(() => $('talkNext').focus(), 50);
}
const overlayOpen = () => ['levelUp', 'rogueView', 'talk'].some(id => !$(id).hidden);

// ---------- 6.0: チュートリアル ----------
function showTutorial(s) {
  $('tutBox').hidden = !s;
  if (s) { $('tutStep').textContent = `${s.i}/${s.n}`; $('tutText').textContent = s.text; sfx('level'); }
}
$('tutSkip').onclick = () => show('menu');

// ---------- 6.0: NEON ROGUE の画面 ----------
function rogueMapSvg(r) {
  const X = c => 75 + c * 75, Y = f => 24 + (ROGUE_FLOORS - 1 - f) * 46, opts = game.rogueOptions(), cur = r.path.length;
  let lines = '', nodes = '';
  r.floors.forEach((row, f) => {
    nodes += `<text class="fl" x="16" y="${Y(f)}">${f + 1}F</text>`;
    row.forEach((n, i) => {
      const done = r.path[f] === i, next = r.phase === 'map' && f === cur && opts.includes(i);
      for (const j of n.next) lines += `<line class="${done && r.path[f + 1] === j ? 'on' : ''}" x1="${X(n.c)}" y1="${Y(f)}" x2="${X(r.floors[f + 1][j].c)}" y2="${Y(f + 1)}"/>`;
      nodes += `<g class="${done ? 'done' : next ? 'next' : ''}" ${next ? `data-i="${i}"` : ''}><circle cx="${X(n.c)}" cy="${Y(f)}" r="16"/><text x="${X(n.c)}" y="${Y(f) + 1}">${NODE_TYPES[n.type].icon}</text></g>`;
    });
  });
  return `<svg viewBox="0 0 300 ${ROGUE_FLOORS * 46 + 4}" role="img" aria-label="迷宮の地図">${lines}${nodes}</svg>`;
}
function renderRogue(r) {
  levelPick = null;
  $('rogueView').hidden = !r;
  if (!r) return;
  const p = game.local, box = $('rogueChoices'), picks = [];
  $('rogueTitle').textContent = { map: 'NEON ROGUE', shop: '🛒 ショップ', rest: '🔥 休憩所', event: `❓ ${EVENTS[r.event].title}` }[r.phase];
  $('rogueHp').textContent = `${Math.ceil(p.hp)}/${Math.round(p.maxHp)}`;
  $('rogueGold').textContent = r.gold;
  $('rogueNote').textContent = r.note || '';
  $('rogueText').hidden = r.phase !== 'event'; $('rogueText').textContent = EVENTS[r.event].text;
  $('rogueMap').hidden = r.phase !== 'map';
  $('rogueRelics').innerHTML = r.relics.map(id => RELICS.find(x => x.id === id)).map(x => `<span title="${x.desc}">${x.name}：${x.desc}</span>`).join('');
  box.innerHTML = '';
  const add = (title, desc, fn, off = false, price = null) => {
    const b = document.createElement('button'), n = picks.length + 1;
    b.innerHTML = `<kbd>${n}</kbd>${price != null ? `<span class="price">${price} G</span>` : ''}<b>${title}</b><small>${desc}</small>`;
    b.disabled = off; b.onclick = () => { sfx('click'); fn(); };
    picks.push(() => b.click()); box.appendChild(b);
  };
  if (r.phase === 'map') {
    const row = r.floors[r.path.length], side = ['左', '中央', '右'];
    const tip = { battle: '敵を規定数倒す', elite: '強いボス1体。遺物が必ず手に入る', shop: 'ゴールドで強化・遺物・回復を買う', rest: 'HPを回復するか、強化を1つ得る', event: '何が起こるかわからない', boss: '迷宮の主' };
    for (const i of game.rogueOptions()) add(`${NODE_TYPES[row[i].type].icon} ${NODE_TYPES[row[i].type].name}（${side[row[i].c]}）`, `${r.path.length + 1}F・${tip[row[i].type]}`, () => game.rogueChoose(i));
    $('rogueMap').innerHTML = rogueMapSvg(r);
    $('rogueMap').querySelectorAll('[data-i]').forEach(g => { g.onclick = () => { sfx('click'); game.rogueChoose(+g.dataset.i); }; });
    const m = $('rogueMap'); m.scrollTop = (ROGUE_FLOORS - r.path.length) / ROGUE_FLOORS * m.scrollHeight - m.clientHeight * 0.65;
  } else if (r.phase === 'shop') {
    r.shop.forEach((it, i) => add(`${it.kind === 'relic' ? '◆ 遺物：' : it.kind === 'up' ? '▲ ' : '✚ '}${it.name}`, it.sold ? '売り切れ' : it.desc, () => game.rogueAct('buy', i), it.sold || r.gold < it.price, it.price));
    add('店を出る', '次の部屋へ', () => game.rogueAct('leave'));
  } else if (r.phase === 'rest') {
    add('休む', 'HPを最大の50%回復', () => game.rogueAct('rest', 0));
    add('機体を整備する', 'ランダムな強化を1つ得る', () => game.rogueAct('rest', 1));
  } else if (r.phase === 'event') {
    EVENTS[r.event].a.forEach((a, i) => add(a.t, '', () => game.rogueAct('event', i), (a.gold < 0 && r.gold < -a.gold) || (a.gamble && r.gold < a.gamble)));
  }
  levelPick = picks;
}
$('rogueQuit').onclick = () => { saveRun(); show('menu'); };

let hudLast = 0;
function renderHud(h) {
  const now = performance.now();
  if (now - hudLast < 50) return;
  hudLast = now;
  $('modeName').textContent = h.mode;
  $('hudLabel').textContent = h.label;
  $('score').textContent = h.score;
  $('hpText').textContent = h.hpText;
  $('hpFill').style.width = h.hp * 100 + '%';
  $('xpFill').style.width = h.xp * 100 + '%';
  $('level').textContent = h.level;
  $('dashFill').style.height = h.dash * 100 + '%';
  $('novaFill').style.height = h.nova * 100 + '%';
  $('skillFill').style.height = h.skill * 100 + '%';
  $('btnSkill').classList.toggle('ready', h.skill >= 1); $('btnSkill').title = h.skillName;
  $('bossBar').hidden = !h.boss;
  if (h.boss) { $('bossName').textContent = h.boss.name; $('bossFill').style.width = Math.max(0, h.boss.hp) * 100 + '%'; }
  $('allies').innerHTML = h.allies.slice(0, 9).map(a =>
    `<div style="opacity:${a.alive ? 1 : .4}"><span style="color:${a.color}">${escapeHtml(a.name)}</span><div class="bar"><i style="width:${Math.max(0, a.hp) * 100}%;background:${a.color}"></i></div></div>`).join('');
}
const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let levelPick = null;
function showLevelUp(choices, done) {
  const box = $('choices');
  box.innerHTML = '';
  choices.forEach((u, i) => {
    const b = document.createElement('button');
    if (u.evo) b.className = 'evo';
    b.innerHTML = `<kbd>${i + 1}</kbd><b>${u.evo ? '★ 合体進化：' : ''}${u.name}</b><small>${u.desc}</small>`;
    b.onclick = () => { $('levelUp').hidden = true; levelPick = null; sfx('click'); done(u); };
    box.appendChild(b);
  });
  levelPick = choices.map((_, i) => () => box.children[i]?.click());
  $('levelTitle').textContent = choices.some(u => u.evo) ? 'EVOLUTION!' : 'LEVEL UP';
  $('levelUp').hidden = false;
  setTimeout(() => box.firstElementChild?.focus(), 50);
}
addEventListener('keydown', e => { if (levelPick && /^Digit[1-9]$/.test(e.code)) levelPick[+e.code.slice(5) - 1]?.(); });

function showOver(r) {
  $('levelUp').hidden = true; levelPick = null;
  $('rogueView').hidden = true; $('tutBox').hidden = true; store.set('session', null);
  $('overTitle').textContent = r.title;
  $('overSub').textContent = r.sub;
  const online = r.mode?.startsWith('online');
  // オンラインは同じメンバーで再戦（協力はホストのみ開始できる）
  $('retry').hidden = online && !(net.connected && game.players.length > 1 && (r.mode === 'online-duel' || game.isHost));
  $('retry').textContent = online ? '再戦' : 'もう一度';
  store.set('save', null);
  if (r.mode === 'rogue') store.set('rogueBest', Math.max(store.get('rogueBest', 0), r.rogueFloor || 0));
  if (r.mode === 'inf-tower') store.set('towerBest', Math.max(store.get('towerBest', 0), r.towerFloor || 0));
  if (r.mode === 'boss-rush') store.set('rushBest', Math.max(store.get('rushBest', 0), r.rush || 0));
  $('nextStage').hidden = !(r.mode === 'story' && r.win && r.stage < STAGES.length - 1);
  if (r.mode === 'survival') {
    const b = store.get('best', { score: 0, wave: 0 });
    store.set('best', { score: Math.max(b.score, r.score), wave: Math.max(b.wave, r.wave) });
  }
  if (r.mode === 'seasonal' && r.win && r.season) {
    const got = store.get('rewards', []);
    if (!got.includes(r.season)) store.set('rewards', [...got, r.season]);
  }
  if (r.mode === 'story' && r.win) store.set('story', Math.max(store.get('story', 0), r.stage + 1));
  awardRun(r);
  submitRank(r);
  const gen = game.gen, end = r.mode === 'story' && r.win && STAGES[r.stage].end;
  setTimeout(() => {
    if (game.gen !== gen || game.running) return; // 待つ間に別のゲームを始めていたら出さない
    if (end) playTalk(end, () => show('over')); else show('over');
  }, 700);
}

// 報酬：コイン・累計・実績・デイリー
function awardRun(r) {
  const lines = [];
  let coins = Math.round((r.coins || 0) * (1 + 0.15 * (profile.perks.coin || 0) + 0.1 * (profile.perks.omega || 0)));
  if (r.mode === 'demo') coins = 0;
  profile.stats.kills += r.kills || 0;
  profile.stats.bosses += r.bossKills || 0;
  profile.stats.runs++;
  profile.story = store.get('story', 0);
  if (r.mode === 'daily' && r.win) {
    const d = jstDate();
    if (!(profile.daily.date === d && profile.daily.done)) { profile.daily = { date: d, done: true }; coins += DAILY_REWARD; lines.push(`デイリー達成ボーナス ◎${DAILY_REWARD}`); }
  }
  for (const a of ACHIEVEMENTS) {
    if (profile.ach[a.id] || r.mode === 'demo') continue;
    let ok = false; try { ok = a.check(r, profile); } catch {}
    if (ok) { profile.ach[a.id] = Date.now(); coins += a.reward; lines.push(`🏆 実績「${a.name}」 ◎${a.reward}`); }
  }
  profile.coins += coins;
  delete profile.story;
  saveProfile();
  $('overCoins').textContent = coins ? `獲得コイン ◎${coins}（所持 ◎${profile.coins}）` : '';
  $('overAch').innerHTML = lines.map(l => `<li>${escapeHtml(l)}</li>`).join('');
  r.coinsGained = coins; r.achievements = lines.length;
}

// ---------- エディション（通常版 / インフィニティ） ----------
if (INFINITY) {
  document.title = 'TANUPIO: NEON ARENA ∞ INFINITY';
  document.querySelector('h1').innerHTML = '<span>TANUPIO ∞</span>NEON ARENA INFINITY';
  $('qmHead').textContent = 'クイックマッチ（人数を選べる）';
  $('grpHead').textContent = 'グループで遊ぶ（人数無制限・モードはあとで選択）';
  document.querySelector('label:has(input[value=duel][name=onlineMode])').lastChild.textContent = ' 対戦';
  document.querySelector('label:has(input[value=coop][name=onlineMode])').lastChild.textContent = ' 協力';
  document.querySelector('.tag').textContent = '全商品無料・上限なし・制限なし（通常版とはデータもオンラインも別）';
}
$('editionLink').textContent = INFINITY ? '← 通常版へ' : '∞ インフィニティ版（全部無料）へ';
$('editionLink').href = INFINITY ? '../' : './infinity/';
$('quickSizeRow').hidden = !INFINITY;
$('infRaid').hidden = !INFINITY;
$('infTower').hidden = !INFINITY;
$('infTower').onclick = () => startMode('inf-tower');
$('infRaid').onclick = () => startMode('inf-raid');

// ---------- 格納庫 ----------
let hangarTab = 'ships';
function renderHangar() {
  $('hangarCoins').textContent = `◎ ${profile.coins}`;
  document.querySelectorAll('#hangar .tab').forEach(t => t.classList.toggle('on', t.dataset.tab === hangarTab));
  const list = $('hangarList');
  list.innerHTML = '';
  const add = (html, cls, btnText, onClick, disabled) => {
    const d = document.createElement('div'); d.className = 'shop-item ' + cls; d.innerHTML = html;
    if (btnText) { const b = document.createElement('button'); b.textContent = btnText; b.disabled = !!disabled; b.onclick = () => { onClick(); sfx('click'); renderHangar(); renderProfile(); }; d.appendChild(b); }
    list.appendChild(d);
  };
  if (hangarTab === 'perks') {
    for (const pk of PERKS) {
      const lv = profile.perks[pk.id] || 0, max = lv >= pk.max, cost = price(pk.cost(lv));
      add(`<b>${pk.name} Lv${lv}${Number.isFinite(pk.max) ? '/' + pk.max : '（上限なし）'}</b><small>${pk.desc}</small>`, '', max ? 'MAX' : `強化 ◎${cost}`,
        () => { if (profile.coins < cost) return; profile.coins -= cost; profile.perks[pk.id] = lv + 1; saveProfile(); }, max || profile.coins < cost);
    }
    return;
  }
  if (hangarTab === 'special') {
    for (const sp of SPECIALS) {
      if (sp.id === 'breaker' && !INFINITY) continue; // ∞ボスはインフィニティ版だけ
      const cost = price(sp.cost);
      if (sp.id === 'maxtune' || sp.id === 'inftune' || sp.id === 'breaker') {
        const key = { maxtune: 'maxTune', inftune: 'infTune', breaker: 'breaker' }[sp.id];
        const own = profile.owned.includes(sp.id), on = !!profile.sel[key];
        add(`<b>${sp.name}${own ? (on ? '（ON）' : '（OFF）') : ''}</b><small>${sp.desc}</small>`, (own && on ? 'sel ' : '') + (own ? '' : 'locked'),
          own ? (on ? 'OFFにする' : 'ONにする') : `購入 ◎${cost}`,
          () => { if (!own) { if (profile.coins < cost) return; profile.coins -= cost; profile.owned.push(sp.id); profile.sel[key] = true; } else profile.sel[key] = !on; saveProfile(); },
          !own && profile.coins < cost);
        continue;
      }
      const have = sp.items.every(id => profile.owned.includes(id)) && (profile.perks.omega || 0) >= sp.perks.omega;
      add(`<b>${sp.name}</b><small>${sp.desc}</small>`, have ? 'sel' : '', have ? '購入済み' : `購入 ◎${cost}`,
        () => {
          if (profile.coins < cost) return;
          profile.coins -= cost;
          for (const id of sp.items) if (!profile.owned.includes(id)) profile.owned.push(id);
          for (const [k, v] of Object.entries(sp.perks)) profile.perks[k] = Math.max(profile.perks[k] || 0, v);
          Object.assign(profile.sel, { ship: 'omega', weapon: 'omegacannon', map: 'sanctum', maxTune: true });
          saveProfile();
        }, have || profile.coins < cost);
    }
    return;
  }
  if (hangarTab === 'ach') {
    for (const a of ACHIEVEMENTS) add(`<b>${profile.ach[a.id] ? '🏆' : '🔒'} ${a.name}</b><small>${a.desc}・報酬 ◎${a.reward}</small>`, profile.ach[a.id] ? 'sel' : 'locked');
    return;
  }
  const items = hangarTab === 'ships' ? SHIPS : hangarTab === 'weapons' ? WEAPONS : MAPS;
  const key = hangarTab === 'ships' ? 'ship' : hangarTab === 'weapons' ? 'weapon' : 'map';
  for (const it of items) {
    const own = profile.owned.includes(it.id), sel = profile.sel[key] === it.id;
    const extra = it.stats ? `<small>${it.stats}</small>` : '';
    const sk = hangarTab === 'ships' ? `<small>必殺技：${SKILLS[it.id].name} — ${SKILLS[it.id].desc}</small>` : '';
    const color = it.color ? `<span style="color:${it.color}">■</span> ` : '';
    add(`<b>${color}${it.name}</b><small>${it.desc}</small>${extra}${sk}`, (sel ? 'sel ' : '') + (own ? '' : 'locked'),
      sel ? '使用中' : own ? '選択する' : `購入 ◎${price(it.cost)}`,
      () => {
        if (!own) { if (profile.coins < price(it.cost)) return; profile.coins -= price(it.cost); profile.owned.push(it.id); }
        profile.sel[key] = it.id; saveProfile();
      }, sel || (!own && profile.coins < price(it.cost)));
  }
}
document.querySelectorAll('#hangar .tab').forEach(t => t.onclick = () => { hangarTab = t.dataset.tab; renderHangar(); });
$('hangarBtn').onclick = () => { profile = loadProfile(); renderHangar(); show('hangar'); sfx('click'); };
$('dailyBtn').onclick = () => startMode('daily');

function togglePause() {
  if (!game.running || game.mode?.startsWith('online') || overlayOpen()) return;
  game.paused = !game.paused;
  $('pause').hidden = !game.paused;
}

// ---------- メニュー ----------
$('survival').onclick = () => startMode('survival');
$('seasonalRaid').onclick = () => {
  const s = currentSeason();
  if (!s) return;
  startMode('seasonal', { season: s.id });
  setTimeout(() => showBanner(s.title), 1200);
};
$('aiCoop').onclick = () => startMode('ai-coop');
$('aiVersus').onclick = () => startMode('ai-versus');
$('aiTeam').onclick = () => startMode('ai-team');
$('rogue').onclick = () => startMode('rogue');
$('tutorialBtn').onclick = () => startMode('tutorial');
$('aiDemo').onclick = () => startMode('demo');
$('bossRush').onclick = () => startMode('boss-rush');
$('story').onclick = () => { renderStages(); show('storyMap'); sfx('click'); };
$('onlineBtn').onclick = () => { show('online'); sfx('click'); };
$('evoList').innerHTML = EVOLUTIONS.map(v => `<li><b>${v.name}</b>（${v.need.map(id => UPGRADES.find(u => u.id === id).name).join('＋')}）${v.desc}</li>`).join('');
$('helpBtn').onclick = () => { $('help').hidden = false; };
document.querySelector('.back-overlay').onclick = () => { $('help').hidden = true; };
document.querySelectorAll('.back').forEach(b => b.onclick = () => { leaveOnline(); show('menu'); });
$('resume').onclick = togglePause;
$('quit').onclick = () => { saveRun(); leaveOnline(); show('menu'); };
$('toMenu').onclick = () => { leaveOnline(); show('menu'); };
$('retry').onclick = () => {
  if (lastMode?.startsWith('online')) {
    const roster = game.players.map(p => ({ id: p.id, name: p.name, team: p.team }));
    net.game({ k: 'start', mode: lastMode, roster, rematch: true, map: lastOpts.map, host: net.playerId, teams: !!lastOpts.teams });
    beginOnline(lastMode, roster, true, lastOpts.map, lastOpts.teams);
    return;
  }
  startMode(lastMode, lastOpts);
};
$('nextStage').onclick = () => startMode('story', { stage: lastOpts.stage + 1 });
$('btnPause').onclick = togglePause;
$('btnDash').addEventListener('pointerdown', e => { e.preventDefault(); game.input.dash = true; });
$('btnNova').addEventListener('pointerdown', e => { e.preventDefault(); game.input.nova = true; });
$('btnSkill').addEventListener('pointerdown', e => { e.preventDefault(); game.input.skill = true; });

const soundBtn = $('soundToggle');
const syncSound = () => {
  soundBtn.setAttribute('aria-checked', String(isSoundOn())); soundBtn.textContent = isSoundOn() ? 'SOUND ON' : 'SOUND OFF';
  $('setSound').setAttribute('aria-checked', String(isSoundOn()));
  $('setBgm').setAttribute('aria-checked', String(isBgmOn()));
};
soundBtn.onclick = () => { setSound(!isSoundOn()); syncSound(); sfx('click'); };
syncSound();

// ---------- 設定 ----------
let settingsReturn = 'menu';
Object.assign(game.settings, store.get('settings', {}));
function syncSettings() {
  $('set3d').setAttribute('aria-checked', String(game.settings.graphics3D));
  $('setAutoAim').setAttribute('aria-checked', String(game.settings.autoAim));
  $('setAutoLow').setAttribute('aria-checked', String(game.settings.autoLow !== false));
  $('setFixedSpeed').setAttribute('aria-checked', String(!!game.settings.fixedSpeed));
  $('setNoLevelUp').setAttribute('aria-checked', String(!!game.settings.noLevelUp));
  $('setQuality').value = game.settings.quality;
  const online = !!net.ws && net.ws.readyState === 1;
  $('netDot').classList.toggle('offline', !online);
  $('netLabel').textContent = online ? `接続中 · ping ${net.ping} ms` : '未接続（オンラインプレイ時に接続）';
}
function saveSettings() { store.set('settings', game.settings); syncSettings(); }
async function apply3D() {
  const c3 = $('game3d'), status = $('engineStatus');
  if (!game.settings.graphics3D) {
    c3.hidden = true; document.body.classList.remove('three');
    status.textContent = '描画エンジン：2D Canvas';
    return;
  }
  if (!game.r3d) {
    status.textContent = '3Dエンジンを読み込み中…';
    try {
      c3.hidden = false;
      const { create3D } = await import('./render3d.js?v=6.0.0');
      // WebGPU が使えない場合は WebGL2 で再試行
      game.r3d = await create3D(c3).catch(() => create3D(c3, { forceWebGL: true }));
    } catch (e) {
      game.settings.graphics3D = false; c3.hidden = true; saveSettings();
      status.textContent = '3Dを開始できませんでした（2D表示に戻しました）';
      return;
    }
  }
  if (!game.settings.graphics3D) return;
  c3.hidden = false; document.body.classList.add('three'); game.r3d.resize();
  status.textContent = `描画エンジン：Three.js 3D（${game.r3d.backend}）`;
}
function openSettings() {
  settingsReturn = game.running ? 'game' : 'menu';
  if (game.running && !game.mode?.startsWith('online')) game.paused = true;
  syncSettings();
  $('settings').hidden = false;
}
$('settingsBtn').onclick = openSettings;
$('btnSettings').onclick = openSettings;
$('set3d').onclick = () => { game.settings.graphics3D = !game.settings.graphics3D; saveSettings(); apply3D(); };
$('setAutoAim').onclick = () => { game.settings.autoAim = !game.settings.autoAim; saveSettings(); };
$('setFixedSpeed').onclick = () => { game.settings.fixedSpeed = !game.settings.fixedSpeed; saveSettings(); };
$('setNoLevelUp').onclick = () => { game.settings.noLevelUp = !game.settings.noLevelUp; saveSettings(); };
$('setAutoLow').onclick = () => { game.settings.autoLow = game.settings.autoLow === false; saveSettings(); };
$('setQuality').onchange = e => { game.settings.quality = e.target.value; saveSettings(); game.resize(); };
$('setSound').onclick = () => { setSound(!isSoundOn()); syncSound(); };
$('setBgm').onclick = () => { setBgm(!isBgmOn()); syncSound(); };
$('closeSettings').onclick = () => {
  $('settings').hidden = true;
  if (settingsReturn === 'game' && $('pause').hidden && !overlayOpen()) game.paused = false;
  sfx('click');
};
apply3D();

function renderStages() {
  const cleared = store.get('story', 0);
  $('storyRoute').innerHTML = STAGES.map((_, i) => `<span class="${i < cleared ? 'done' : i === cleared ? 'next' : ''}"></span>`).join('');
  const list = $('stageList');
  list.innerHTML = '';
  STAGES.forEach((s, i) => {
    if (i === 0 || i === CHAPTER1) { const h = document.createElement('h3'); h.textContent = i ? '第2章 NEW CORE' : '第1章 NEON END'; list.appendChild(h); }
    const b = document.createElement('button');
    b.className = i < cleared ? 'cleared' : '';
    b.disabled = !TEST && i > cleared;
    b.innerHTML = `<b>STAGE ${i + 1}</b>${s.name}`;
    b.title = s.text;
    const lore = () => { $('stageLore').textContent = `STAGE ${i + 1} ${s.name}：${s.lore} ${s.text} BOSS: ${s.boss.name}`; };
    b.onmouseenter = lore; b.onfocus = lore;
    b.onclick = () => { startMode('story', { stage: i }); if (s.talk) return; showBanner(s.text); setTimeout(() => showBanner(`STAGE ${i + 1}: ${s.name}`), 2100); };
    list.appendChild(b);
  });
}

// ---------- オンライン ----------
const net = new Net();
let room = null; // { code, host, players, gameMode }
const status = t => { $('netStatus').textContent = t; };
const groupMode = () => document.querySelector('input[name=groupMode]:checked').value;
document.querySelectorAll('input[name=groupMode]').forEach(i => i.onchange = () => {
  if (!room?.host) return;
  room.gameMode = groupMode();
  net.send({ type: 'set-mode', gameMode: room.gameMode });
  renderRoom();
});
const quickSize = () => (INFINITY ? Math.max(2, Math.floor(+$('quickSize').value || 2)) : 2);
const onlineMode = () => document.querySelector('input[name=onlineMode]:checked').value;
const myName = () => ($('playerName').value.trim() || 'PLAYER').slice(0, 16);
$('playerName').value = store.get('name', '');
$('playerName').onchange = () => store.set('name', $('playerName').value.trim());

async function ensureNet() {
  status('サーバーに接続中…');
  await net.connect();
  status('接続しました');
}

function setLobbyBusy(b) { for (const id of ['quickMatch', 'createRoom', 'joinRoom', 'refreshRooms']) $(id).disabled = b; }
let lastNetAction = null;
const netFail = e => { status(e.message); setLobbyBusy(false); $('reconnect').hidden = false; $('cancelMatch').hidden = true; };
$('cancelMatch').onclick = () => { net.send({ type: 'cancel' }); $('cancelMatch').hidden = true; setLobbyBusy(false); status('検索をキャンセルしました'); };
$('reconnect').onclick = () => { $('reconnect').hidden = true; net.close(); lastNetAction?.(); };

$('quickMatch').onclick = lastQuick;
async function lastQuick() {
  lastNetAction = lastQuick;
  try {
    setLobbyBusy(true); await ensureNet();
    net.send({ type: 'join', gameMode: onlineMode(), playerName: myName(), size: quickSize() });
    status(onlineMode() === 'coop' ? '協力相手を探しています…' : '対戦相手を探しています…');
    $('cancelMatch').hidden = false;
  } catch (e) { netFail(e); }
}
$('createRoom').onclick = async () => {
  lastNetAction = () => $('createRoom').click();
  try { setLobbyBusy(true); await ensureNet(); net.send({ type: 'create-room', gameMode: groupMode(), playerName: myName(), name: `${myName()} のグループ` }); }
  catch (e) { netFail(e); }
};
$('joinRoom').onclick = async () => {
  const code = $('joinCode').value.trim().toUpperCase();
  if (!code) { status('招待コードを入力してください'); return; }
  lastNetAction = () => $('joinRoom').click();
  try { setLobbyBusy(true); await ensureNet(); net.send({ type: 'join-room', code, playerName: myName() }); }
  catch (e) { netFail(e); }
};
$('refreshRooms').onclick = async () => {
  try { await ensureNet(); net.send({ type: 'list-rooms' }); } catch (e) { status(e.message); }
};
$('leaveRoom').onclick = () => { leaveOnline(); status('退出しました'); };
$('startRoom').onclick = () => {
  if (!room?.host) return;
  if (room.gameMode !== 'coop' && room.players.length < 2) { status('対戦は2人以上で開始できます'); return; }
  const teams = room.gameMode === 'team';
  if (teams && new Set(room.players.filter(p => !p.away).map(p => p.team)).size < 2) { status('青チームと赤チームの両方に1人以上必要です'); return; }
  const mode = room.gameMode === 'coop' ? 'online-coop' : 'online-duel';
  const roster = room.players.filter(p => !p.away).map(p => ({ id: p.id, name: p.name, team: p.team }));
  const map = profile.sel.map;
  net.game({ k: 'start', mode, roster, map, host: net.playerId, teams });
  beginOnline(mode, roster, true, map, teams);
};

function renderRoom() {
  $('lobby').hidden = !!room;
  $('roomView').hidden = !room;
  if (!room) return;
  $('roomCode').textContent = room.code;
  $('roomMode').textContent = `${modeLabel(room.gameMode)}（${room.players.length}/${room.max == null || room.max > 1e6 ? '∞' : room.max}人）`;
  $('roster').innerHTML = room.players.map(p => `<li class="${p.away ? 'away' : ''}"><span class="${room.gameMode === 'team' ? 'team' + (p.team ? 1 : 0) : ''}">${room.gameMode === 'team' ? (p.team ? '[赤] ' : '[青] ') : ''}${escapeHtml(p.name)}${p.id === net.playerId ? '（あなた）' : ''}${p.away ? '（再接続待ち）' : ''}${p.ready ? '<span class="ready">✔準備OK</span>' : ''}${p.rtt ? `<span class="rtt">${p.rtt}ms</span>` : ''}</span><span>${p.role === 'host' ? 'HOST' : ''}</span></li>`).join('');
  const me = room.players.find(p => p.id === net.playerId);
  $('readyBtn').textContent = me?.ready ? '準備OKを取り消す' : '準備完了';
  $('readyBtn').hidden = !!room.playing;
  $('teamBtn').hidden = room.gameMode !== 'team' || !!room.playing;
  for (const i of document.querySelectorAll('input[name=groupMode]')) { i.checked = i.value === room.gameMode; i.disabled = !room.host; }
  $('modeHint').textContent = room.playing ? 'ゲーム進行中：開始されると途中参加します…' : room.host ? 'モードを選んで「ゲーム開始」' : 'ホストがモードを選んで開始するのを待っています…';
  $('startRoom').hidden = !room.host;
  $('startRoom').disabled = room.players.length < (room.gameMode === 'coop' ? 1 : 2);
}
const setRoomFrom = m => {
  if (!room) return;
  room.players = m.players;
  if (m.gameMode) room.gameMode = m.gameMode;
  if (m.maxPlayers) room.max = m.maxPlayers;
  if (m.playing !== undefined) room.playing = m.playing;
  if (m.hostId) room.host = m.hostId === net.playerId;
  renderRoom();
};

// 途中参加者へ現在のゲームを伝える（ホストのみ）
function welcomeLate(player) {
  if (!game.running || !game.isHost || !game.mode?.startsWith('online') || !player) return;
  game.addPlayer(player);
  const roster = game.players.map(p => ({ id: p.id, name: p.name, team: p.team }));
  net.game({ k: 'join', player: { ...player, team: roster.find(r => r.id === player.id)?.team }, roster, teams: game.teams, mode: game.mode, map: game.map.id, host: net.playerId,
    duel: game.duel ? { scores: game.duel.scores, round: game.duel.round } : null });
}

// クイックマッチなどマップ指定がないときは参加者IDから全員同じマップを決める
const rosterMap = roster => MAPS[hash(roster.map(r => r.id).sort().join('|')) % MAPS.length].id;
const modeLabel = m => ({ coop: '協力', team: 'チーム戦' }[m] || '対戦');
const onlineRunning = () => game.running && !!game.mode?.startsWith('online');
function beginOnline(mode, roster, isHost, map, teams = false) {
  startMode(mode, { teams, roster, net, isHost, selfId: net.playerId, map: MAPS.some(m => m.id === map) ? map : rosterMap(roster), loadout: loadout() });
  $('reconnect').hidden = true; $('cancelMatch').hidden = true;
}

function leaveOnline() {
  store.set('session', null);
  if (net.connected) { net.leave(); net.close(); }
  room = null;
  setLobbyBusy(false);
  renderRoom();
}

net.on('queued', () => status('対戦相手を探しています…'))
  .on('matched', m => {
    status('マッチしました！');
    $('cancelMatch').hidden = true;
    room = null;
    const me = { id: m.playerId, name: myName() };
    const opp = m.opponent || { id: 'opponent', name: 'RIVAL' };
    const roster = Array.isArray(m.players) ? m.players.map(p => ({ id: p.id, name: p.name })) : m.role === 'host' ? [me, opp] : [opp, me];
    beginOnline(m.gameMode === 'coop' ? 'online-coop' : 'online-duel', roster, m.role === 'host');
  })
  .on('room-created', m => { room = { code: m.code, host: true, players: m.players, gameMode: groupMode(), max: m.maxPlayers }; net.send({ type: 'set-mode', gameMode: room.gameMode }); status('グループを作成しました。招待コードを共有してください'); renderRoom(); })
  .on('room-joined', m => { room = { code: m.code, host: false, players: m.players, gameMode: m.gameMode, max: m.maxPlayers, playing: m.playing }; status(m.playing ? 'ゲーム進行中のグループに途中参加します…' : 'ホストの開始を待っています…'); renderRoom(); })
  .on('room-player-joined', m => { setRoomFrom(m); welcomeLate(m.player); })
  .on('room-roster', m => setRoomFrom(m))
  .on('room-player-left', m => { game.playerLeft(m.playerId); if (room) { room.players = room.players.filter(p => p.id !== m.playerId); renderRoom(); } })
  .on('room-player-away', m => { if (game.running) showBanner(`${game.players.find(p => p.id === m.playerId)?.name || 'PLAYER'} 再接続待ち…`); })
  .on('room-player-back', m => { if (game.running) showBanner(`${game.players.find(p => p.id === m.playerId)?.name || 'PLAYER'} が復帰しました`); })
  .on('room-host', m => {
    if (m.hostId !== net.playerId) return;
    if (room) { room.host = true; renderRoom(); }
    // ホストが抜けたら自分が敵とラウンド判定を引き継ぐ
    if (game.running && game.mode === 'online-coop') game.promoteHost();
    else if (game.running) { game.isHost = true; game.checkRound(); }
  })
  .on('reconnecting', m => { status(`接続が切れました。再接続中…（${m.attempt}/${m.max}）`); if (game.running) showBanner(`再接続中… ${m.attempt}/${m.max}`); })
  .on('resumed', m => {
    lastResumed = m;
    status('再接続しました');
    if (game.running) showBanner('再接続しました');
    // 切断中にホストが交代していたらゲストに戻る
    if (m.hostId && m.hostId !== net.playerId && game.running && game.mode?.startsWith('online')) game.isHost = false;
    setRoomFrom(m);
  })
  .on('room-closed', () => { room = null; renderRoom(); if (game.running) { game.stop(); showOver({ title: 'DISCONNECTED', sub: 'グループが解散しました', mode: 'online' }); } status('グループが解散しました'); setLobbyBusy(false); })
  .on('room-error', m => { status(m.message); setLobbyBusy(false); })
  .on('room-list', m => {
    const ul = $('roomList');
    ul.innerHTML = m.rooms.length ? '' : '<li>公開中のルームはありません</li>';
    for (const r of m.rooms) {
      const li = document.createElement('li');
      li.innerHTML = `<span>${escapeHtml(r.name)} · ${modeLabel(r.gameMode)} ${r.players}/${r.maxPlayers == null || r.maxPlayers > 1e6 ? '∞' : r.maxPlayers}${r.playing ? ' · 進行中（途中参加可）' : ''}</span>`;
      const b = document.createElement('button'); b.className = 'small'; b.textContent = '参加';
      b.onclick = () => { $('joinCode').value = r.code; $('joinRoom').click(); };
      li.appendChild(b); ul.appendChild(li);
    }
  })
  .on('game-data', m => {
    const d = m.data;
    if (!d || typeof d !== 'object') return;
    if (d.k === 'start' && Array.isArray(d.roster)) {
      // 判定役（ホスト）は開始したプレイヤー。再戦は誰からでも開始できる
      if (!d.roster.some(r => r.id === net.playerId)) return;
      $('over').hidden = true;
      if (room) room.playing = true;
      beginOnline(d.mode, d.roster, d.host === net.playerId, d.map, !!d.teams);
      return;
    }
    if (d.k === 'join' && d.player) {
      if (game.running && game.mode === d.mode) { game.addPlayer(d.player); return; }
      if (d.player.id !== net.playerId || !Array.isArray(d.roster)) return;
      // 途中参加：進行中のゲームに入る（対戦は次のラウンドから）
      $('over').hidden = true;
      beginOnline(d.mode, d.roster, false, d.map, !!d.teams);
      if (d.duel && game.duel) {
        game.duel.scores = game.teams ? { ...d.duel.scores } : { ...d.duel.scores, [net.playerId]: 0 }; game.duel.round = d.duel.round; game.duel.pause = 0;
        if (game.local) { game.local.alive = false; game.local.spectator = true; }
        showBanner('途中参加：次のラウンドから出場します');
      } else showBanner('途中参加しました');
      return;
    }
    game.onNet(d);
  })
  .on('ping', () => { if (!$('settings').hidden) syncSettings(); })
  .on('close', ev => { $('cancelMatch').hidden = true; if (!game.running && !$('online').hidden) { $('reconnect').hidden = false; status('接続が切断されました'); } if (game.running && game.mode?.startsWith('online')) { game.stop(); showOver({ title: 'DISCONNECTED', sub: 'サーバーとの接続が切れました', mode: 'online' }); } room = null; renderRoom(); setLobbyBusy(false); });

// ---------- 6.0: 再読み込みからの復帰 ----------
let lastResumed = null;
function saveSession(ttl = 50000) {
  if (!onlineRunning() || !net.room || !net.token) return;
  store.set('session', { room: net.room, playerId: net.playerId, token: net.token, until: Date.now() + ttl, mode: game.mode, map: game.map.id, teams: game.teams, quick: !room, self: game.exportSelf() });
}
setInterval(() => { if (onlineRunning() && !net.reconnecting) saveSession(); }, 1000);
function renderRejoin() {
  const s = store.get('session', null), left = s ? Math.ceil((s.until - Date.now()) / 1000) : 0;
  $('rejoin').hidden = !(left > 0);
  if (left > 0) $('rejoin').textContent = `↻ さっきの試合に戻る（あと${left}秒）`;
}
setInterval(() => { if (!$('menu').hidden) renderRejoin(); }, 1000);
$('rejoin').onclick = async () => {
  const s = store.get('session', null);
  if (!s) return;
  $('rejoin').disabled = true; $('rejoin').textContent = '接続中…';
  try {
    lastResumed = null;
    await net.rejoin(s);
    const m = lastResumed, isHost = m.hostId === net.playerId;
    room = s.quick ? null : { code: s.room, host: isHost, players: m.players, gameMode: m.gameMode, max: m.maxPlayers, playing: true };
    beginOnline(s.mode, m.players.map(p => ({ id: p.id, name: p.name, team: p.team })), isHost, s.map, s.teams);
    game.importSelf(s.self);
    net.game({ k: 'need-sync', id: net.playerId });
  } catch (e) {
    store.set('session', null); net.close();
    show('menu');
    $('seasonBanner').textContent = '試合に戻れませんでした（終了したか、時間切れです）';
  }
  $('rejoin').disabled = false;
};
$('teamBtn').onclick = () => { const me = room?.players.find(p => p.id === net.playerId); net.send({ type: 'set-team', team: me?.team ? 0 : 1 }); };

// ---------- 6.0: BGM（敵の数・ボス・HPで盛り上がる） ----------
setInterval(() => {
  const on = game.running && !document.hidden;
  let v = 0;
  if (on) {
    const p = game.local;
    v = game.boss || (p && p.alive && p.hp < p.maxHp * 0.3) ? 3 : game.duel || game.enemies.length > 9 ? 2 : game.enemies.length ? 1 : 0;
    if (game.paused) v = 0;
  }
  musicTick(on, v);
}, 100);

// ---------- ループ ----------
addEventListener('resize', () => game.resize());
let last = performance.now();
let manual = false;
function frame(now) {
  const dt = (now - last) / 1000;
  last = now;
  tickInput();
  if (!manual) game.update(dt);
  game.render();
  requestAnimationFrame(frame);
}
game.resize();
show('menu');
requestAnimationFrame(frame);
addEventListener('visibilitychange', () => { if (document.hidden && game.running && !game.paused && !game.mode?.startsWith('online') && game.mode !== 'demo') togglePause(); });

// ---------- テスト用フック ----------
if (TEST) {
  game.godMode = true;
  window.__NEON_TEST__ = {
    game, net,
    snapshot: () => {
      const p = game.local || game.players[0];
      return {
        mode: game.mode, running: game.running, over: game.over, enemies: game.enemies.length, enemyTypes: game.enemies.map(e => e.type),
        bullets: game.bullets.length, enemyBulletCount: game.ebullets.length, x: p?.x, y: p?.y, hp: p?.hp, level: p?.level,
        players: game.players.map(q => ({ id: q.id, ctrl: q.ctrl, alive: q.alive })), kills: game.kills, wave: game.wave, score: game.score,
        autoFire: !!p?.st.auto, season: game.season?.id || null, rewards: store.get('rewards', []), boss: game.boss ? { name: game.boss.name, hp: game.boss.hp, maxHp: game.boss.maxHp, type: game.boss.type } : null,
        duel: game.duel ? { ...game.duel.scores } : null, result: game.result, rush: game.rushCount, shield: p?.shield, st: p ? { ...p.st } : null,
        save: store.get('save', null), settings: { ...game.settings },
      };
    },
    manual: on => { manual = on; },
    step: (dt, n = 1) => { for (let i = 0; i < n; i++) game.update(dt); },
    clearEnemies: () => { game.enemies = []; game.ebullets = []; game.spawnLeft = 0; game.waveDelay = 999; },
    addEnemy: (type, x, y) => game.spawnEnemy(type, x, y).id,
    enemyTypes: () => Object.keys(ENEMIES),
    upgradeNames: () => UPGRADES.map(u => u.name),
    applyUpgrade: name => game.applyUpgradeTo(game.local, UPGRADES.find(u => u.name === name)),
    setKills: n => { game.kills = n; game.stageKills = n; },
    spawnHidden: () => game.trySpawnHidden(true),
    killAll: () => { for (const e of [...game.enemies]) game.damageEnemy(e, 1e9, 'local'); },
    hurtLocal: dmg => { game.godMode = false; game.hurtPlayer(game.local, dmg, 0, 0); game.godMode = true; },
    gainXp: v => game.gainXp(v),
    saveNow: () => saveRun(),
    profile: () => JSON.parse(JSON.stringify(profile)),
    setProfile: d => { store.set('profile', d); profile = loadProfile(); renderProfile(); },
    daily: () => dailyFor(),
    rogue: () => game.rogue && JSON.parse(JSON.stringify(game.rogue)),
    skipTalk: () => talkEnd?.(),
    gimmick: kind => ({ ...GIMMICK_BOSSES.find(b => b.kind === kind) }),
    mapsClean: () => MAPS.every(m => ![...m.obstacles, ...m.hazards].some(o => o.ttl !== undefined)),
    upgradeIds: () => UPGRADES.map(u => u.id),
    applyUpgradeId: id => game.applyUpgradeTo(game.local, UPGRADES.find(u => u.id === id)),
    evolutions: () => EVOLUTIONS.map(v => ({ id: v.id, need: v.need })),
    session: () => store.get('session', null),
    saveSession: () => saveSession(),
    hasNew3: () => ({ weapons: WEAPONS.length, ships: SHIPS.length, maps: MAPS.length, ach: ACHIEVEMENTS.length }),
  };
}

// ---------- 5.6: オンライン改善 ----------
const STAMPS = ['よろしく！', 'ナイス！', 'ありがとう', 'たすけて！', 'いくぞ！', 'GG', 'ドンマイ', '準備OK'];
// 1. サーバーを先に起こす
let serverWarm = 'warming';
warmServer().then(ms => { serverWarm = ms >= 0 ? 'ok' : 'fail'; if (!$('online').hidden && !room) status(ms >= 0 ? 'サーバー準備完了' : ''); });
$('onlineBtn').addEventListener('click', () => { if (serverWarm === 'warming' && !net.connected) status('サーバー起動中…（初回は最大1分ほどかかります）'); });
// 3. ping・接続状態
setInterval(() => {
  const el = $('netHud'), on = game.running && game.mode?.startsWith('online');
  el.hidden = !on;
  if (!on) { $('stampBar').hidden = true; $('spectate').hidden = true; return; }
  const p = net.ping || 0;
  const state = net.reconnecting ? ['bad', '再接続中…'] : p > 250 || (net.jitter || 0) > 120 ? ['bad', `不安定 ${p}ms`] : p > 120 ? ['mid', `${p}ms`] : ['good', `${p}ms`];
  el.className = 'net-hud ' + state[0]; el.textContent = '📶 ' + state[1] + (game.isHost ? ' · HOST' : '');
  $('stampBar').hidden = false;
  // 10. 観戦
  const me = game.local;
  if (me && !me.alive) {
    const t = game.spectateTarget();
    $('spectate').hidden = !t; if (t) $('spectate').textContent = `👁 観戦中：${t.name || 'PLAYER'}（タップで切替）`;
  } else $('spectate').hidden = true;
}, 400);
$('spectate').onclick = () => game.nextSpectate();
// 6. スタンプ
for (const bar of [$('stampBar'), $('roomStamps')]) STAMPS.forEach((t, i) => {
  const b = document.createElement('button'); b.textContent = t; b.className = 'small';
  b.onclick = () => { net.send({ type: 'stamp', i }); showStamp(myName(), t); };
  bar.appendChild(b);
});
function showStamp(name, text) { if (game.running) showBanner(`${name}：${text}`); else status(`💬 ${name}：${text}`); }
net.on('stamp', m => showStamp(m.name, m.text));
// 6. 準備完了・招待リンク
$('readyBtn').onclick = () => { const me = room?.players.find(p => p.id === net.playerId); net.send({ type: 'ready', ready: !me?.ready }); };
$('copyInvite').onclick = async () => {
  const u = new URL(location.href); u.search = ''; u.searchParams.set('room', room.code);
  try { await navigator.clipboard.writeText(u.toString()); status('招待リンクをコピーしました'); } catch { status(`招待リンク：${u}`); }
};
{
  const code = new URLSearchParams(location.search).get('room');
  if (code) { show('online'); $('joinCode').value = code.toUpperCase().slice(0, 6); setTimeout(() => $('joinRoom').click(), 0); }
}
// 9. ランキング
const RANK_MODES = ['survival', 'boss-rush', 'daily', 'inf-raid', 'rogue', 'inf-tower'];
function submitRank(r) {
  if (!RANK_MODES.includes(r.mode) || !(r.score > 0) || game.godMode) return;
  const go = () => net.send({ type: 'submit-score', mode: r.mode, name: myName(), score: r.score, wave: r.rogueFloor || r.towerFloor || r.wave || 0 });
  if (net.ws?.readyState === 1) go(); else net.connect().then(go).catch(() => {});
}
$('rankBtn').onclick = async () => { try { await ensureNet(); net.send({ type: 'ranking', mode: $('rankMode').value }); } catch (e) { status(e.message); } };
net.on('ranking', m => {
  const fmt = v => v >= 1e6 ? v.toExponential(2) : Math.round(v).toLocaleString();
  $('rankList').innerHTML = m.list.length ? m.list.map(e => `<li>${escapeHtml(e.name)} — ${fmt(e.score)}${e.wave ? `（${['rogue', 'inf-tower'].includes(m.mode) ? `${e.wave}F` : `WAVE ${e.wave}`}）` : ''}</li>`).join('') : '<li>まだ記録がありません</li>';
});
