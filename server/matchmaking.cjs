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

const queue = [];          // クイックマッチ待機
const rooms = new Map();   // code -> { code, name, gameMode, host, players[] }

const cleanName = (v, d) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 24) : d);
const modeOf = v => (v === 'coop' ? 'coop' : 'duel');
const isOpen = s => s?.readyState === WebSocket.OPEN;

function send(socket, value) {
  if (!isOpen(socket)) return;
  if (socket.bufferedAmount > 512 * 1024) { socket.close(1013, 'Slow consumer'); return; }
  const payload = JSON.stringify(value);
  socket.send(payload, { compress: payload.length > 1024 });
}
const broadcast = (room, value, except) => { for (const m of room.players) if (m !== except) send(m, value); };
const roomLimit = room => (room.gameMode === 'coop' ? MAX_ROOM_PLAYERS : 2);
const roster = room => room.players.map(m => ({ id: m.playerId, name: m.playerName, role: m === room.host ? 'host' : 'guest' }));

function makeCode() {
  let code;
  do code = Array.from({ length: 6 }, () => ROOM_CHARS[crypto.randomInt(ROOM_CHARS.length)]).join('');
  while (rooms.has(code));
  return code;
}

function busy(socket) { return !!(socket.roomCode || socket.opponent || queue.includes(socket)); }

function leaveQueue(socket) {
  const i = queue.indexOf(socket);
  if (i >= 0) queue.splice(i, 1);
}

function leaveRoom(socket) {
  const room = rooms.get(socket.roomCode);
  socket.roomCode = null;
  if (!room) return;
  if (room.host === socket) {
    rooms.delete(room.code);
    for (const m of room.players) if (m !== socket) { m.roomCode = null; send(m, { type: 'room-closed', reason: 'host-left' }); }
    return;
  }
  room.players = room.players.filter(m => m !== socket);
  broadcast(room, { type: 'room-player-left', playerId: socket.playerId });
  broadcast(room, { type: 'room-roster', players: roster(room), maxPlayers: roomLimit(room) });
}

function leaveMatch(socket) {
  const opp = socket.opponent;
  socket.opponent = null;
  if (opp) { opp.opponent = null; send(opp, { type: 'opponent-left' }); }
}

function leaveAll(socket) { leaveQueue(socket); leaveRoom(socket); leaveMatch(socket); }

function pair() {
  for (let i = 0; i < queue.length; i++) {
    for (let j = i + 1; j < queue.length; j++) {
      const a = queue[i], b = queue[j];
      if (a.gameMode !== b.gameMode) continue;
      queue.splice(j, 1); queue.splice(i, 1);
      if (!isOpen(a) || !isOpen(b)) return pair();
      a.opponent = b; b.opponent = a;
      const match = crypto.randomUUID();
      send(a, { type: 'matched', role: 'host', room: match, gameMode: a.gameMode, playerId: a.playerId, opponent: { id: b.playerId, name: b.playerName }, maxPlayers: 2 });
      send(b, { type: 'matched', role: 'guest', room: match, gameMode: b.gameMode, playerId: b.playerId, opponent: { id: a.playerId, name: a.playerName }, maxPlayers: 2 });
      return pair();
    }
  }
}

const handlers = {
  ping(socket, msg) { send(socket, { type: 'pong', at: Number(msg.at) || Date.now() }); },

  'list-rooms'(socket) {
    const list = [...rooms.values()].filter(r => r.players.length < roomLimit(r) && isOpen(r.host))
      .map(r => ({ code: r.code, name: r.name, gameMode: r.gameMode, players: r.players.length, maxPlayers: roomLimit(r) }));
    send(socket, { type: 'room-list', rooms: list });
  },

  'create-room'(socket, msg) {
    if (busy(socket)) return send(socket, { type: 'room-error', message: 'ルームを作成できません' });
    const code = makeCode();
    socket.playerName = cleanName(msg.playerName, 'HOST');
    const room = { code, name: cleanName(msg.name, 'NEON ARENA ROOM').slice(0, 40), gameMode: modeOf(msg.gameMode), host: socket, players: [socket] };
    rooms.set(code, room);
    socket.roomCode = code;
    send(socket, { type: 'room-created', code, gameMode: room.gameMode, playerId: socket.playerId, players: roster(room), maxPlayers: roomLimit(room) });
  },

  'join-room'(socket, msg) {
    const code = typeof msg.code === 'string' ? msg.code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) : '';
    const room = rooms.get(code);
    if (busy(socket)) return send(socket, { type: 'room-error', message: 'すでに参加しています' });
    if (!room || !isOpen(room.host)) return send(socket, { type: 'room-error', message: 'ルームが見つかりません' });
    if (room.players.length >= roomLimit(room)) return send(socket, { type: 'room-error', message: `ルームが満員です（最大${roomLimit(room)}人）` });
    socket.playerName = cleanName(msg.playerName, 'PLAYER');
    socket.roomCode = code;
    room.players.push(socket);
    send(socket, { type: 'room-joined', code, gameMode: room.gameMode, playerId: socket.playerId, players: roster(room), maxPlayers: roomLimit(room) });
    broadcast(room, { type: 'room-player-joined', player: roster(room).at(-1), players: roster(room), maxPlayers: roomLimit(room) }, socket);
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
    if (room?.players.includes(socket)) broadcast(room, { type: 'game-data', from: socket.playerId, data: msg.data }, socket);
    else if (socket.opponent) send(socket.opponent, { type: 'game-data', from: socket.playerId, data: msg.data });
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
  socket.on('close', () => leaveAll(socket));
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
