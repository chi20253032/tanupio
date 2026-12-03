// 画面遷移・HUD・オンラインロビー
import { Game, MODE_NAMES } from './game.js?v=2.1.1';
import { STAGES, UPGRADES, ENEMIES, SEASONS, activeSeason, nextSeason } from './data.js?v=2.1.1';
import { setupInput } from './input.js?v=2.1.1';
import { sfx, isSoundOn, setSound } from './audio.js?v=2.1.1';
import { Net } from './net.js?v=2.1.1';

const $ = id => document.getElementById(id);
const TEST = new URLSearchParams(location.search).has('test');
const store = {
  get(k, d) { try { const v = localStorage.getItem('neon.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('neon.' + k, JSON.stringify(v)); } catch {} },
};

const canvas = $('game');
let lastMode = null, lastOpts = {};

const game = new Game(canvas, {
  onHud: renderHud,
  onBanner: showBanner,
  onLevelUp: showLevelUp,
  onOver: showOver,
  onHurt: () => { const f = $('hurtFlash'); f.classList.add('on'); setTimeout(() => f.classList.remove('on'), 60); },
});
const tickInput = setupInput(game, canvas, togglePause);

// ---------- 画面 ----------
const screens = ['menu', 'storyMap', 'online', 'levelUp', 'pause', 'over', 'help'];
function show(id) {
  for (const s of screens) $(s).hidden = s !== id;
  $('hud').hidden = !!id && !['levelUp', 'pause', 'over'].includes(id);
  if (id === 'menu') { game.stop(); renderBest(); }
}
function renderBest() {
  const b = store.get('best', { score: 0, wave: 0 });
  const cleared = store.get('story', 0);
  $('best').textContent = `BEST: WAVE ${b.wave} · ${b.score} pts ・ STORY ${cleared}/${STAGES.length}`;
  const got = store.get('rewards', []);
  $('rewards').textContent = got.length ? `獲得報酬: ${got.map(id => SEASONS.find(s => s.id === id)?.reward).filter(Boolean).join('・')}` : '';
  renderSeason();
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
  } else {
    const n = nextSeason();
    banner.textContent = `次の季節イベント: ${n.name}（${n.from[0]}/${n.from[1]}〜${n.to[0]}/${n.to[1]} 日本時間）`;
    banner.classList.remove('live');
    document.documentElement.style.removeProperty('--season');
    $('seasonSub').textContent = `次回: ${n.name} ${n.from[0]}/${n.from[1]}〜`;
  }
}

function startMode(mode, opts = {}) {
  lastMode = mode; lastOpts = opts;
  show(null);
  game.resize();
  game.start(mode, opts);
  $('modeName').textContent = MODE_NAMES[mode];
  sfx('click');
}

function showBanner(text) {
  if (!text) return;
  const b = $('banner');
  b.textContent = text;
  b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
}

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
    b.innerHTML = `<kbd>${i + 1}</kbd><b>${u.name}</b><small>${u.desc}</small>`;
    b.onclick = () => { $('levelUp').hidden = true; levelPick = null; sfx('click'); done(u); };
    box.appendChild(b);
  });
  levelPick = choices.map((_, i) => () => box.children[i]?.click());
  $('levelUp').hidden = false;
  setTimeout(() => box.firstElementChild?.focus(), 50);
}
addEventListener('keydown', e => { if (levelPick && /^Digit[1-3]$/.test(e.code)) levelPick[+e.code.slice(5) - 1]?.(); });

function showOver(r) {
  $('levelUp').hidden = true; levelPick = null;
  $('overTitle').textContent = r.title;
  $('overSub').textContent = r.sub;
  const online = r.mode?.startsWith('online');
  $('retry').hidden = online;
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
  setTimeout(() => show('over'), 700);
}

function togglePause() {
  if (!game.running || game.mode?.startsWith('online') || !$('levelUp').hidden) return;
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
$('aiDemo').onclick = () => startMode('demo');
$('story').onclick = () => { renderStages(); show('storyMap'); sfx('click'); };
$('onlineBtn').onclick = () => { show('online'); sfx('click'); };
$('helpBtn').onclick = () => { $('help').hidden = false; };
document.querySelector('.back-overlay').onclick = () => { $('help').hidden = true; };
document.querySelectorAll('.back').forEach(b => b.onclick = () => { leaveOnline(); show('menu'); });
$('resume').onclick = togglePause;
$('quit').onclick = () => { leaveOnline(); show('menu'); };
$('toMenu').onclick = () => { leaveOnline(); show('menu'); };
$('retry').onclick = () => startMode(lastMode, lastOpts);
$('nextStage').onclick = () => startMode('story', { stage: lastOpts.stage + 1 });
$('btnPause').onclick = togglePause;
$('btnDash').addEventListener('pointerdown', e => { e.preventDefault(); game.input.dash = true; });
$('btnNova').addEventListener('pointerdown', e => { e.preventDefault(); game.input.nova = true; });

const soundBtn = $('soundToggle');
const syncSound = () => { soundBtn.setAttribute('aria-checked', String(isSoundOn())); soundBtn.textContent = isSoundOn() ? 'SOUND ON' : 'SOUND OFF'; };
soundBtn.onclick = () => { setSound(!isSoundOn()); syncSound(); sfx('click'); };
syncSound();

function renderStages() {
  const cleared = store.get('story', 0);
  const list = $('stageList');
  list.innerHTML = '';
  STAGES.forEach((s, i) => {
    const b = document.createElement('button');
    b.className = i < cleared ? 'cleared' : '';
    b.disabled = !TEST && i > cleared;
    b.innerHTML = `<b>STAGE ${i + 1}</b>${s.name}`;
    b.title = s.text;
    b.onclick = () => { startMode('story', { stage: i }); showBanner(s.text); setTimeout(() => showBanner(`STAGE ${i + 1}: ${s.name}`), 2100); };
    list.appendChild(b);
  });
}

// ---------- オンライン ----------
const net = new Net();
let room = null; // { code, host, players, gameMode }
const status = t => { $('netStatus').textContent = t; };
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

$('quickMatch').onclick = async () => {
  try { setLobbyBusy(true); await ensureNet(); net.send({ type: 'join', gameMode: onlineMode(), playerName: myName() }); status(onlineMode() === 'coop' ? '協力相手を探しています…' : '対戦相手を探しています…'); }
  catch (e) { status(e.message); setLobbyBusy(false); }
};
$('createRoom').onclick = async () => {
  try { setLobbyBusy(true); await ensureNet(); net.send({ type: 'create-room', gameMode: onlineMode(), playerName: myName(), name: `${myName()} のルーム` }); }
  catch (e) { status(e.message); setLobbyBusy(false); }
};
$('joinRoom').onclick = async () => {
  const code = $('joinCode').value.trim().toUpperCase();
  if (!code) { status('招待コードを入力してください'); return; }
  try { setLobbyBusy(true); await ensureNet(); net.send({ type: 'join-room', code, playerName: myName() }); }
  catch (e) { status(e.message); setLobbyBusy(false); }
};
$('refreshRooms').onclick = async () => {
  try { await ensureNet(); net.send({ type: 'list-rooms' }); } catch (e) { status(e.message); }
};
$('leaveRoom').onclick = () => { leaveOnline(); status('退出しました'); };
$('startRoom').onclick = () => {
  if (!room?.host) return;
  if (room.gameMode === 'duel' && room.players.length !== 2) { status('対戦は2人そろうと開始できます'); return; }
  const mode = room.gameMode === 'coop' ? 'online-coop' : 'online-duel';
  const roster = room.players.map(p => ({ id: p.id, name: p.name }));
  net.game({ k: 'start', mode, roster });
  beginOnline(mode, roster, true);
};

function renderRoom() {
  $('lobby').hidden = !!room;
  $('roomView').hidden = !room;
  if (!room) return;
  $('roomCode').textContent = room.code;
  $('roomMode').textContent = room.gameMode === 'coop' ? `協力（${room.players.length}/${room.max}人）` : `対戦（${room.players.length}/2人）`;
  $('roster').innerHTML = room.players.map(p => `<li><span>${escapeHtml(p.name)}${p.id === net.playerId ? '（あなた）' : ''}</span><span>${p.role === 'host' ? 'HOST' : ''}</span></li>`).join('');
  $('startRoom').hidden = !room.host;
  $('startRoom').disabled = room.gameMode === 'duel' ? room.players.length !== 2 : room.players.length < 1;
}

function beginOnline(mode, roster, isHost) {
  startMode(mode, { roster, net, isHost, selfId: net.playerId });
}

function leaveOnline() {
  if (net.ws) { net.leave(); net.close(); }
  room = null;
  setLobbyBusy(false);
  renderRoom();
}

net.on('queued', () => status('対戦相手を探しています…'))
  .on('matched', m => {
    status('マッチしました！');
    room = null;
    const me = { id: m.playerId, name: myName() };
    const opp = m.opponent || { id: 'opponent', name: 'RIVAL' };
    const roster = m.role === 'host' ? [me, opp] : [opp, me];
    beginOnline(m.gameMode === 'coop' ? 'online-coop' : 'online-duel', roster, m.role === 'host');
  })
  .on('room-created', m => { room = { code: m.code, host: true, players: m.players, gameMode: m.gameMode, max: m.maxPlayers }; status('ルームを作成しました。コードを共有してください'); renderRoom(); })
  .on('room-joined', m => { room = { code: m.code, host: false, players: m.players, gameMode: m.gameMode, max: m.maxPlayers }; status('ホストの開始を待っています…'); renderRoom(); })
  .on('room-player-joined', m => { if (room) { room.players = m.players; renderRoom(); } })
  .on('room-roster', m => { if (room) { room.players = m.players; renderRoom(); } })
  .on('room-player-left', m => { game.playerLeft(m.playerId); if (room) { room.players = room.players.filter(p => p.id !== m.playerId); renderRoom(); } })
  .on('room-closed', () => { room = null; renderRoom(); if (game.running) { game.stop(); showOver({ title: 'DISCONNECTED', sub: 'ホストが退出しました', mode: 'online' }); } status('ホストがルームを閉じました'); setLobbyBusy(false); })
  .on('room-error', m => { status(m.message); setLobbyBusy(false); })
  .on('room-list', m => {
    const ul = $('roomList');
    ul.innerHTML = m.rooms.length ? '' : '<li>公開中のルームはありません</li>';
    for (const r of m.rooms) {
      const li = document.createElement('li');
      li.innerHTML = `<span>${escapeHtml(r.name)} · ${r.gameMode === 'coop' ? '協力' : '対戦'} ${r.players}/${r.gameMode === 'coop' ? r.maxPlayers : 2}</span>`;
      const b = document.createElement('button'); b.className = 'small'; b.textContent = '参加';
      b.onclick = () => { $('joinCode').value = r.code; $('joinRoom').click(); };
      li.appendChild(b); ul.appendChild(li);
    }
  })
  .on('opponent-left', () => { game.playerLeft(game.players.find(p => p.ctrl === 'remote')?.id); status('相手が退出しました'); })
  .on('game-data', m => {
    const d = m.data;
    if (!d || typeof d !== 'object') return;
    if (d.k === 'start' && Array.isArray(d.roster)) { beginOnline(d.mode, d.roster, false); return; }
    game.onNet(d);
  })
  .on('close', () => { if (game.running && game.mode?.startsWith('online')) { game.stop(); showOver({ title: 'DISCONNECTED', sub: 'サーバーとの接続が切れました', mode: 'online' }); } room = null; renderRoom(); setLobbyBusy(false); });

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
    game,
    snapshot: () => {
      const p = game.local || game.players[0];
      return {
        mode: game.mode, running: game.running, over: game.over, enemies: game.enemies.length, enemyTypes: game.enemies.map(e => e.type),
        bullets: game.bullets.length, enemyBulletCount: game.ebullets.length, x: p?.x, y: p?.y, hp: p?.hp, level: p?.level,
        players: game.players.map(q => ({ id: q.id, ctrl: q.ctrl, alive: q.alive })), kills: game.kills, wave: game.wave, score: game.score,
        autoFire: !!p?.st.auto, season: game.season?.id || null, rewards: store.get('rewards', []), boss: game.boss ? { name: game.boss.name, hp: game.boss.hp, maxHp: game.boss.maxHp, type: game.boss.type } : null,
        duel: game.duel ? { ...game.duel.scores } : null, result: game.result,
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
  };
}
