// TANUPIO NEON ARENA マッチメイキング / リレーサーバー
const http = require('node:http');
const crypto = require('node:crypto');
const { WebSocketServer, WebSocket } = require('ws');

const PORT = Number(process.env.PORT || 10000);
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || '*';
const MAX_ROOM_PLAYERS = 10;
const MAX_MESSAGE_BYTES = 64 * 1024;
const MAX_MESSAGES_PER_SEC = 80;
// インフィニティ版：人数無制限・大きなデータOK。サーバーを守る最低限の保護だけ残す
const INF_MESSAGE_BYTES = 1024 * 1024;
const INF_MESSAGES_PER_SEC = 600;
const INF_QUICK_MAX = 1000;
const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const RESUME_GRACE_MS = Number(process.env.RESUME_GRACE_MS || 60000); // 切断後に復帰できる猶予

const BYE_GRACE_MS = 25000; // ページを閉じた・再読み込みしたときの猶予

const queue = [];          // クイックマッチ待機
const rooms = new Map();   // code -> { code, name, gameMode, host, players[], quick, playing }

const cleanName = (v, d) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 24) : d);
const modeOf = v => (v === 'coop' || v === 'team' ? v : 'duel');
// チーム戦：少ない方のチームへ自動で入る
const nextTeam = room => (room.players.filter(m => m.team === 0).length > room.players.filter(m => m.team === 1).length ? 1 : 0);
const isOpen = s => s?.readyState === WebSocket.OPEN;

function send(socket, value) {
  if (!isOpen(socket)) return;
  if (socket.bufferedAmount > (socket.edition === 'infinity' ? 16 : 1) * 1024 * 1024) { socket.close(1013, 'Slow consumer'); return; }
  const payload = JSON.stringify(value);
  socket.send(payload, { compress: payload.length > 1024 });
}
const broadcast = (room, value, except) => { for (const m of room.players) if (m !== except) send(m, value); };
// グループ（ルーム）は対戦・協力とも最大10人。クイックマッチ対戦のみ1対1
const roomLimit = room => (room.edition === 'infinity' ? (room.quick ? room.size : Infinity) : room.quick && room.gameMode === 'duel' ? 2 : MAX_ROOM_PLAYERS);
const limitOut = n => (Number.isFinite(n) ? n : null); // JSONでは無制限を null で表す
const roster = room => room.players.map(m => ({ id: m.playerId, name: m.playerName, role: m === room.host ? 'host' : 'guest', away: !isOpen(m), ready: !!m.ready, team: m.team || 0, rtt: m.rtt || 0 }));
// ホスト引き継ぎは ping が一番良い人へ
const bestHost = list => list.reduce((a, b) => ((b.rtt || 9999) < (a.rtt || 9999) ? b : a));
const STAMPS = ['よろしく！', 'ナイス！', 'ありがとう', 'たすけて！', 'いくぞ！', 'GG', 'ドンマイ', '準備OK'];
// ランキング。環境変数があれば Upstash Redis（無料枠あり）に保存し、なければメモリだけ（再起動でリセット）
const RANK_MODES = ['survival', 'boss-rush', 'inf-raid', 'daily', 'rogue', 'inf-tower'];
const rankings = { normal: {}, infinity: {} };
for (const ed of Object.keys(rankings)) for (const m of RANK_MODES) rankings[ed][m] = [];
function submitScore(ed, mode, name, score, wave) {
  const list = rankings[ed]?.[mode];
  if (!list || !(score > 0) || !isFinite(score)) return false;
  list.push({ name: cleanName(name, 'PLAYER'), score: Math.min(score, 1e300), wave: Math.max(0, Math.floor(wave) || 0), at: Date.now() });
  list.sort((a, b) => b.score - a.score); list.length = Math.min(list.length, 50);
  saveRank(ed, mode);
  return true;
}
const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL, REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;
const rankKey = (ed, mode) => `tanupio:rank:${ed}:${mode}`;
let rankReady = !(REDIS_URL && REDIS_TOKEN); // 読み込みが終わるまで書き込まない（保存済みの記録を空で消さないため）
const dirty = new Set();
let saveTimer = null;
async function redis(...cmd) {
  const r = await fetch(REDIS_URL, { method: 'POST', headers: { authorization: `Bearer ${REDIS_TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify(cmd), signal: AbortSignal.timeout(8000) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.error) throw new Error(`redis ${r.status}`);
  return d.result;
}
function saveRank(ed, mode) {
  if (!REDIS_URL || !REDIS_TOKEN) return;
  dirty.add(`${ed}|${mode}`);
  if (rankReady) saveTimer ||= setTimeout(flushRank, 2000);
}
async function flushRank() {
  saveTimer = null;
  for (const k of [...dirty]) {
    const [ed, mode] = k.split('|');
    dirty.delete(k);
    try { await redis('SET', rankKey(ed, mode), JSON.stringify(rankings[ed][mode])); }
    catch (e) { dirty.add(k); process.stdout.write(`ranking save failed: ${e.message}\n`); saveTimer ||= setTimeout(flushRank, 30000); }
  }
}
async function loadRank(tries = 0) {
  try {
    const keys = Object.keys(rankings).flatMap(ed => RANK_MODES.map(m => [ed, m]));
    const got = await redis('MGET', ...keys.map(k => rankKey(...k)));
    keys.forEach(([ed, m], i) => {
      let old = []; try { old = JSON.parse(got[i]) || []; } catch {}
      if (!Array.isArray(old)) return;
      // 読み込み中に届いた記録と合わせる
      const list = rankings[ed][m]; list.push(...old.filter(e => e && e.score > 0));
      list.sort((a, b) => b.score - a.score); list.length = Math.min(list.length, 50);
    });
    rankReady = true;
    if (dirty.size) saveTimer ||= setTimeout(flushRank, 500);
    process.stdout.write('ranking loaded from redis\n');
  } catch (e) {
    process.stdout.write(`ranking load failed: ${e.message}\n`);
    setTimeout(() => loadRank(tries + 1), Math.min(60000, 2000 * 2 ** tries));
  }
}
if (!rankReady) loadRank();
const rosterMsg = room => ({ type: 'room-roster', players: roster(room), maxPlayers: limitOut(roomLimit(room)), gameMode: room.gameMode, playing: room.playing, hostId: room.host.playerId });

function makeCode() {
  let code;
  do code = Array.from({ length: 6 }, () => ROOM_CHARS[crypto.randomInt(ROOM_CHARS.length)]).join('');
  while (rooms.has(code));
  return code;
}

function busy(socket) { return !!(socket.roomCode || queue.includes(socket)); }

function leaveQueue(socket) {
  const i = queue.indexOf(socket);
  if (i >= 0) queue.splice(i, 1);
}

// 退出。ホストなら次のプレイヤーへホストを引き継ぐ（全員いなくなったら解散）
function leaveRoom(socket) {
  const room = rooms.get(socket.roomCode);
  socket.roomCode = null;
  clearTimeout(socket.graceTimer);
  if (!room || !room.players.includes(socket)) return;
  room.players = room.players.filter(m => m !== socket);
  const live = room.players.filter(isOpen);
  if (!live.length) {
    rooms.delete(room.code);
    for (const m of room.players) { clearTimeout(m.graceTimer); m.roomCode = null; }
    return;
  }
  broadcast(room, { type: 'room-player-left', playerId: socket.playerId });
  if (room.host === socket) {
    room.host = bestHost(live);
    broadcast(room, { type: 'room-host', hostId: room.host.playerId });
  }
  broadcast(room, rosterMsg(room));
}

function leaveAll(socket) { leaveQueue(socket); leaveRoom(socket); }

// 切断：すぐには退出させず、猶予時間内なら resume で復帰できる
function dropped(socket) {
  leaveQueue(socket);
  const room = rooms.get(socket.roomCode);
  if (!room) return;
  const live = room.players.some(isOpen);
  // 誰も残っていなくても、ゲーム中なら少し待つ（1人で遊んでいて再読み込みした場合）
  if (!live && !room.playing) { leaveRoom(socket); return; }
  // ホストが切れたら待たずに引き継ぐ（敵の進行を止めない）。戻ってきたらゲストとして復帰
  if (live && room.host === socket) {
    room.host = bestHost(room.players.filter(isOpen));
    broadcast(room, { type: 'room-host', hostId: room.host.playerId });
  }
  broadcast(room, { type: 'room-player-away', playerId: socket.playerId });
  broadcast(room, rosterMsg(room));
  socket.graceTimer = setTimeout(() => leaveRoom(socket), socket.bye ? Math.min(BYE_GRACE_MS, RESUME_GRACE_MS) : RESUME_GRACE_MS);
}

// 同じエディション・モード・人数で待っている人がそろったらマッチ
function pair() {
  const groups = new Map();
  for (const sock of queue) {
    if (!isOpen(sock)) continue;
    const key = `${sock.edition}|${sock.gameMode}|${sock.size}`;
    let g = groups.get(key); if (!g) groups.set(key, g = []); g.push(sock);
  }
  for (const g of groups.values()) {
    if (g.length < g[0].size) continue;
    const members = g.slice(0, g[0].size);
    for (const m of members) leaveQueue(m);
    // クイックマッチも非公開ルームとして扱う（再接続・ホスト引き継ぎを共通化）
    const code = makeCode();
    const room = { code, name: 'QUICK MATCH', gameMode: members[0].gameMode, host: members[0], players: members, quick: true, playing: true,
      edition: members[0].edition, size: members.length };
    rooms.set(code, room);
    const players = roster(room);
    members.forEach((m, i) => {
      m.roomCode = code;
      const opp = members[i === 0 ? 1 : 0];
      send(m, { type: 'matched', role: i === 0 ? 'host' : 'guest', room: code, code, gameMode: room.gameMode, playerId: m.playerId,
        opponent: { id: opp.playerId, name: opp.playerName }, players, maxPlayers: members.length });
    });
    return pair();
  }
}
const handlers = {
  ping(socket, msg) {
    socket.bye = false;
    const r = Number(msg.rtt); if (r > 0 && r < 60000) socket.rtt = Math.round(r);
    send(socket, { type: 'pong', at: Number(msg.at) || Date.now() });
  },

  // 準備完了の切り替え
  ready(socket, msg) {
    const room = rooms.get(socket.roomCode);
    if (!room) return;
    socket.ready = !!msg.ready;
    broadcast(room, rosterMsg(room));
  },

  // チームを選ぶ（自分だけ）
  'set-team'(socket, msg) {
    const room = rooms.get(socket.roomCode);
    if (!room || room.playing) return;
    socket.team = msg.team === 1 ? 1 : 0;
    broadcast(room, rosterMsg(room));
  },

  // ページを閉じる直前の合図：再読み込みかもしれないので短い猶予だけ残す
  bye(socket) { socket.bye = true; },

  // 定型スタンプ
  stamp(socket, msg) {
    const room = rooms.get(socket.roomCode);
    const i = Math.floor(Number(msg.i));
    if (!room || !(i >= 0 && i < STAMPS.length)) return;
    if (Date.now() - (socket.lastStamp || 0) < 800) return;
    socket.lastStamp = Date.now();
    broadcast(room, { type: 'stamp', from: socket.playerId, name: socket.playerName, i, text: STAMPS[i] });
  },

  'submit-score'(socket, msg) {
    if (Date.now() - (socket.lastScore || 0) < 3000) return;
    socket.lastScore = Date.now();
    const ok = submitScore(socket.edition, msg.mode, msg.name, Number(msg.score), msg.wave);
    send(socket, { type: 'score-ok', ok });
  },
  ranking(socket, msg) {
    const mode = RANK_MODES.includes(msg.mode) ? msg.mode : 'survival';
    send(socket, { type: 'ranking', mode, list: rankings[socket.edition][mode].slice(0, 20) });
  },

  'list-rooms'(socket) {
    const list = [...rooms.values()].filter(r => r.edition === socket.edition && !r.quick && r.players.length < roomLimit(r) && r.players.some(isOpen))
      .map(r => ({ code: r.code, name: r.name, gameMode: r.gameMode, players: r.players.length, maxPlayers: limitOut(roomLimit(r)), playing: r.playing }));
    send(socket, { type: 'room-list', rooms: list });
  },

  // グループを作る（モードは後からホストが選ぶ）
  'create-room'(socket, msg) {
    if (busy(socket)) return send(socket, { type: 'room-error', message: 'グループを作成できません' });
    const code = makeCode();
    socket.playerName = cleanName(msg.playerName, 'HOST');
    const room = { code, name: cleanName(msg.name, 'NEON ARENA GROUP').slice(0, 40), gameMode: modeOf(msg.gameMode), host: socket, players: [socket], quick: false, playing: false, edition: socket.edition };
    socket.team = 0;
    rooms.set(code, room);
    socket.roomCode = code;
    send(socket, { type: 'room-created', code, gameMode: room.gameMode, playerId: socket.playerId, players: roster(room), maxPlayers: limitOut(roomLimit(room)) });
  },

  // 参加（ゲーム中でも途中参加できる）
  'join-room'(socket, msg) {
    const code = typeof msg.code === 'string' ? msg.code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) : '';
    const room = rooms.get(code);
    if (busy(socket)) return send(socket, { type: 'room-error', message: 'すでに参加しています' });
    if (!room || room.quick || room.edition !== socket.edition || !room.players.some(isOpen)) return send(socket, { type: 'room-error', message: 'グループが見つかりません' });
    if (room.players.length >= roomLimit(room)) return send(socket, { type: 'room-error', message: `グループが満員です（最大${roomLimit(room)}人）` });
    socket.playerName = cleanName(msg.playerName, 'PLAYER');
    socket.roomCode = code;
    socket.team = nextTeam(room);
    room.players.push(socket);
    send(socket, { type: 'room-joined', code, gameMode: room.gameMode, playing: room.playing, playerId: socket.playerId, players: roster(room), maxPlayers: limitOut(roomLimit(room)) });
    broadcast(room, { type: 'room-player-joined', player: roster(room).at(-1), players: roster(room), maxPlayers: limitOut(roomLimit(room)), playing: room.playing }, socket);
  },

  // ホストがモードを選ぶ
  'set-mode'(socket, msg) {
    const room = rooms.get(socket.roomCode);
    if (!room || room.host !== socket) return;
    room.gameMode = modeOf(msg.gameMode);
    broadcast(room, rosterMsg(room));
  },

  // 再接続：同じ playerId と token で、猶予中のスロットへ戻る
  resume(socket, msg) {
    const room = rooms.get(typeof msg.code === 'string' ? msg.code : '');
    const old = room?.edition === socket.edition ? room.players.find(m => m.playerId === msg.playerId && m.token === msg.token && m !== socket) : null;
    if (!room || !old || busy(socket)) return send(socket, { type: 'resume-failed' });
    clearTimeout(old.graceTimer);
    old.roomCode = null; old.resumed = true;
    if (isOpen(old)) old.close(4000, 'Resumed elsewhere');
    socket.playerId = old.playerId; socket.token = old.token; socket.playerName = old.playerName; socket.team = old.team; socket.rtt = old.rtt; socket.roomCode = room.code;
    room.players[room.players.indexOf(old)] = socket;
    if (room.host === old || !isOpen(room.host)) room.host = socket;
    send(socket, { type: 'resumed', code: room.code, playerId: socket.playerId, ...rosterMsg(room), type: 'resumed' });
    broadcast(room, { type: 'room-player-back', playerId: socket.playerId }, socket);
    broadcast(room, rosterMsg(room), socket);
  },

  join(socket, msg) {
    if (busy(socket)) return send(socket, { type: 'error', message: 'Already queued or in a match' });
    socket.gameMode = modeOf(msg.gameMode);
    socket.playerName = cleanName(msg.playerName, 'PLAYER');
    const size = Math.floor(Number(msg.size)) || 2;
    socket.size = socket.edition === 'infinity' ? Math.min(INF_QUICK_MAX, Math.max(2, size)) : 2;
    queue.push(socket);
    send(socket, { type: 'queued', position: queue.length });
    pair();
  },

  cancel(socket) { leaveQueue(socket); send(socket, { type: 'cancelled' }); },
  leave(socket) { leaveAll(socket); },

  'game-data'(socket, msg) {
    const room = rooms.get(socket.roomCode);
    if (!room?.players.includes(socket)) return;
    const d = msg.data;
    if (d && typeof d === 'object' && d.k === 'start' && socket === room.host) { for (const m of room.players) m.ready = false; room.playing = true; room.gameMode = d.mode === 'online-coop' ? 'coop' : d.teams ? 'team' : 'duel'; }
    if (d && typeof d === 'object' && d.k === 'lobby' && socket === room.host) room.playing = false;
    broadcast(room, { type: 'game-data', from: socket.playerId, data: d }, socket);
  },
};

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*' });
    res.end(JSON.stringify({ ok: true, service: 'tanupio-matchmaking', waiting: queue.length, rooms: rooms.size,
      players: [...rooms.values()].reduce((n, r) => n + r.players.length, 0), maxRoomPlayers: MAX_ROOM_PLAYERS, editions: ['normal', 'infinity'], ranking: REDIS_URL && REDIS_TOKEN ? (rankReady ? 'redis' : 'loading') : 'memory' }));
    return;
  }
  res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('TANUPIO matchmaking service');
});

const wss = new WebSocketServer({ server, maxPayload: INF_MESSAGE_BYTES,
  perMessageDeflate: { threshold: 1024, serverNoContextTakeover: true, clientNoContextTakeover: true } });

wss.on('connection', (socket, req) => {
  if (ALLOWED_ORIGIN !== '*' && req.headers.origin !== ALLOWED_ORIGIN) { socket.close(1008, 'Origin not allowed'); return; }
  socket.edition = /[?&]ed=infinity\b/.test(req.url || '') ? 'infinity' : 'normal';
  socket.playerId = crypto.randomUUID();
  socket.playerName = 'PLAYER';
  socket.token = crypto.randomBytes(16).toString('hex');
  send(socket, { type: 'welcome', playerId: socket.playerId, token: socket.token });
  socket.isAlive = true;
  socket.rate = { start: Date.now(), count: 0 };
  socket.on('pong', () => { socket.isAlive = true; });
  socket.on('message', raw => {
    const now = Date.now();
    if (now - socket.rate.start >= 1000) socket.rate = { start: now, count: 0 };
    const inf = socket.edition === 'infinity';
    if (++socket.rate.count > (inf ? INF_MESSAGES_PER_SEC : MAX_MESSAGES_PER_SEC)) { socket.close(1008, 'Rate limit'); return; }
    if (!inf && raw.length > MAX_MESSAGE_BYTES) { socket.close(1009, 'Too large'); return; }
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { socket.close(1003, 'Invalid JSON'); return; }
    if (msg && typeof msg.type === 'string' && Object.hasOwn(handlers, msg.type)) handlers[msg.type](socket, msg);
  });
  socket.on('close', () => { if (!socket.resumed) dropped(socket); });
  socket.on('error', () => {});
});

const heartbeat = setInterval(() => {
  for (const s of wss.clients) {
    if (!s.isAlive) { s.terminate(); continue; }
    s.isAlive = false;
    s.ping();
  }
}, 25000);
wss.on('close', () => clearInterval(heartbeat));

server.listen(PORT, '0.0.0.0', () => process.stdout.write(`Matchmaking listening on ${PORT}\n`));
