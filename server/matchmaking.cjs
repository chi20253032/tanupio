// TANUPIO NEON ARENA マッチメイキング / リレーサーバー
const http = require('node:http');
const crypto = require('node:crypto');
const { WebSocketServer, WebSocket } = require('ws');

const PORT = Number(process.env.PORT || 10000);
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || '*';
const MAX_ROOM_PLAYERS = 10;
const MAX_MESSAGE_BYTES = 64 * 1024;
const MAX_MESSAGES_PER_SEC = 80;
const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const RESUME_GRACE_MS = Number(process.env.RESUME_GRACE_MS || 30000); // 切断後に復帰できる猶予

const queue = [];          // クイックマッチ待機
const rooms = new Map();   // code -> { code, name, gameMode, host, players[], quick, playing }

const cleanName = (v, d) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 24) : d);
const modeOf = v => (v === 'coop' ? 'coop' : 'duel');
const isOpen = s => s?.readyState === WebSocket.OPEN;

function send(socket, value) {
  if (!isOpen(socket)) return;
  if (socket.bufferedAmount > 1024 * 1024) { socket.close(1013, 'Slow consumer'); return; }
  const payload = JSON.stringify(value);
  socket.send(payload, { compress: payload.length > 1024 });
}
const broadcast = (room, value, except) => { for (const m of room.players) if (m !== except) send(m, value); };
// グループ（ルーム）は対戦・協力とも最大10人。クイックマッチ対戦のみ1対1
const roomLimit = room => (room.quick && room.gameMode === 'duel' ? 2 : MAX_ROOM_PLAYERS);
const roster = room => room.players.map(m => ({ id: m.playerId, name: m.playerName, role: m === room.host ? 'host' : 'guest', away: !isOpen(m) }));
const rosterMsg = room => ({ type: 'room-roster', players: roster(room), maxPlayers: roomLimit(room), gameMode: room.gameMode, playing: room.playing, hostId: room.host.playerId });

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
    room.host = live[0];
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
  if (!room.players.some(isOpen)) { leaveRoom(socket); return; }
  // ホストが切れたら待たずに引き継ぐ（敵の進行を止めない）。戻ってきたらゲストとして復帰
  if (room.host === socket) {
    room.host = room.players.find(isOpen);
    broadcast(room, { type: 'room-host', hostId: room.host.playerId });
  }
  broadcast(room, { type: 'room-player-away', playerId: socket.playerId });
  broadcast(room, rosterMsg(room));
  socket.graceTimer = setTimeout(() => leaveRoom(socket), RESUME_GRACE_MS);
}

function pair() {
  for (let i = 0; i < queue.length; i++) {
    for (let j = i + 1; j < queue.length; j++) {
      const a = queue[i], b = queue[j];
      if (a.gameMode !== b.gameMode) continue;
      queue.splice(j, 1); queue.splice(i, 1);
      if (!isOpen(a) || !isOpen(b)) return pair();
      // クイックマッチも非公開ルームとして扱う（再接続・ホスト引き継ぎを共通化）
      const code = makeCode();
      const room = { code, name: 'QUICK MATCH', gameMode: a.gameMode, host: a, players: [a, b], quick: true, playing: true };
      rooms.set(code, room);
      a.roomCode = b.roomCode = code;
      send(a, { type: 'matched', role: 'host', room: code, code, gameMode: a.gameMode, playerId: a.playerId, opponent: { id: b.playerId, name: b.playerName }, maxPlayers: 2 });
      send(b, { type: 'matched', role: 'guest', room: code, code, gameMode: b.gameMode, playerId: b.playerId, opponent: { id: a.playerId, name: a.playerName }, maxPlayers: 2 });
      return pair();
    }
  }
}

const handlers = {
  ping(socket, msg) { send(socket, { type: 'pong', at: Number(msg.at) || Date.now() }); },

  'list-rooms'(socket) {
    const list = [...rooms.values()].filter(r => !r.quick && r.players.length < roomLimit(r) && r.players.some(isOpen))
      .map(r => ({ code: r.code, name: r.name, gameMode: r.gameMode, players: r.players.length, maxPlayers: roomLimit(r), playing: r.playing }));
    send(socket, { type: 'room-list', rooms: list });
  },

  // グループを作る（モードは後からホストが選ぶ）
  'create-room'(socket, msg) {
    if (busy(socket)) return send(socket, { type: 'room-error', message: 'グループを作成できません' });
    const code = makeCode();
    socket.playerName = cleanName(msg.playerName, 'HOST');
    const room = { code, name: cleanName(msg.name, 'NEON ARENA GROUP').slice(0, 40), gameMode: modeOf(msg.gameMode), host: socket, players: [socket], quick: false, playing: false };
    rooms.set(code, room);
    socket.roomCode = code;
    send(socket, { type: 'room-created', code, gameMode: room.gameMode, playerId: socket.playerId, players: roster(room), maxPlayers: roomLimit(room) });
  },

  // 参加（ゲーム中でも途中参加できる）
  'join-room'(socket, msg) {
    const code = typeof msg.code === 'string' ? msg.code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) : '';
    const room = rooms.get(code);
    if (busy(socket)) return send(socket, { type: 'room-error', message: 'すでに参加しています' });
    if (!room || room.quick || !room.players.some(isOpen)) return send(socket, { type: 'room-error', message: 'グループが見つかりません' });
    if (room.players.length >= roomLimit(room)) return send(socket, { type: 'room-error', message: `グループが満員です（最大${roomLimit(room)}人）` });
    socket.playerName = cleanName(msg.playerName, 'PLAYER');
    socket.roomCode = code;
    room.players.push(socket);
    send(socket, { type: 'room-joined', code, gameMode: room.gameMode, playing: room.playing, playerId: socket.playerId, players: roster(room), maxPlayers: roomLimit(room) });
    broadcast(room, { type: 'room-player-joined', player: roster(room).at(-1), players: roster(room), maxPlayers: roomLimit(room), playing: room.playing }, socket);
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
    const old = room?.players.find(m => m.playerId === msg.playerId && m.token === msg.token && m !== socket);
    if (!room || !old || busy(socket)) return send(socket, { type: 'resume-failed' });
    clearTimeout(old.graceTimer);
    old.roomCode = null; old.resumed = true;
    if (isOpen(old)) old.close(4000, 'Resumed elsewhere');
    socket.playerId = old.playerId; socket.token = old.token; socket.playerName = old.playerName; socket.roomCode = room.code;
    room.players[room.players.indexOf(old)] = socket;
    if (room.host === old) room.host = socket;
    send(socket, { type: 'resumed', code: room.code, playerId: socket.playerId, ...rosterMsg(room), type: 'resumed' });
    broadcast(room, { type: 'room-player-back', playerId: socket.playerId }, socket);
    broadcast(room, rosterMsg(room), socket);
  },

  join(socket, msg) {
    if (busy(socket)) return send(socket, { type: 'error', message: 'Already queued or in a match' });
    socket.gameMode = modeOf(msg.gameMode);
    socket.playerName = cleanName(msg.playerName, 'PLAYER');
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
    if (d && typeof d === 'object' && d.k === 'start' && socket === room.host) { room.playing = true; room.gameMode = d.mode === 'online-coop' ? 'coop' : 'duel'; }
    if (d && typeof d === 'object' && d.k === 'lobby' && socket === room.host) room.playing = false;
    broadcast(room, { type: 'game-data', from: socket.playerId, data: d }, socket);
  },
};

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ ok: true, service: 'tanupio-matchmaking', waiting: queue.length, rooms: rooms.size,
      players: [...rooms.values()].reduce((n, r) => n + r.players.length, 0), maxRoomPlayers: MAX_ROOM_PLAYERS }));
    return;
  }
  res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('TANUPIO matchmaking service');
});

const wss = new WebSocketServer({ server, maxPayload: MAX_MESSAGE_BYTES,
  perMessageDeflate: { threshold: 1024, serverNoContextTakeover: true, clientNoContextTakeover: true } });

wss.on('connection', (socket, req) => {
  if (ALLOWED_ORIGIN !== '*' && req.headers.origin !== ALLOWED_ORIGIN) { socket.close(1008, 'Origin not allowed'); return; }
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
    if (++socket.rate.count > MAX_MESSAGES_PER_SEC) { socket.close(1008, 'Rate limit'); return; }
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
