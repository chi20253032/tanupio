// マッチメイキングサーバーのスモークテスト（:10000 で起動済みであること）
const assert = require('node:assert/strict');
const WebSocket = require('ws');

const URL = process.env.MATCH_URL || 'ws://127.0.0.1:10000';

function client() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(URL);
    const inbox = [];
    const waiters = [];
    ws.on('message', raw => {
      const msg = JSON.parse(raw.toString());
      const i = waiters.findIndex(w => w.type === msg.type);
      if (i >= 0) waiters.splice(i, 1)[0].resolve(msg); else inbox.push(msg);
    });
    ws.next = type => {
      const i = inbox.findIndex(m => m.type === type);
      if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0]);
      return new Promise((res, rej) => {
        const t = setTimeout(() => rej(new Error('timeout waiting ' + type)), 4000);
        waiters.push({ type, resolve: m => { clearTimeout(t); res(m); } });
      });
    };
    ws.json = v => ws.send(JSON.stringify(v));
    ws.on('open', () => resolve(ws));
    ws.on('error', reject);
  });
}

(async () => {
  const health = await (await fetch('http://127.0.0.1:10000/health')).json();
  assert.equal(health.ok, true);
  assert.equal(health.maxRoomPlayers, 10);

  // クイックマッチ
  const a = await client(), b = await client();
  a.json({ type: 'join', gameMode: 'duel', playerName: 'A' });
  b.json({ type: 'join', gameMode: 'duel', playerName: 'B' });
  const [ma, mb] = await Promise.all([a.next('matched'), b.next('matched')]);
  assert.equal(ma.role, 'host'); assert.equal(mb.role, 'guest');
  assert.equal(ma.opponent.id, mb.playerId);
  assert.equal(mb.opponent.name, 'A');
  a.json({ type: 'game-data', data: { k: 'p', x: 1 } });
  const relay = await b.next('game-data');
  assert.equal(relay.data.x, 1); assert.equal(relay.from, ma.playerId);
  a.json({ type: 'leave' });
  await b.next('opponent-left');

  // 協力ルーム（最大10人）
  const host = await client();
  host.json({ type: 'create-room', gameMode: 'coop', playerName: 'HOST' });
  const created = await host.next('room-created');
  assert.equal(created.code.length, 6);
  assert.equal(created.maxPlayers, 10);
  const guests = [];
  for (let i = 0; i < 9; i++) {
    const g = await client();
    g.json({ type: 'join-room', code: created.code.toLowerCase(), playerName: 'G' + i });
    const joined = await g.next('room-joined');
    assert.equal(joined.players.length, i + 2);
    guests.push(g);
  }
  const extra = await client();
  extra.json({ type: 'join-room', code: created.code, playerName: 'X' });
  assert.match((await extra.next('room-error')).message, /満員/);

  extra.json({ type: 'list-rooms' });
  assert.equal((await extra.next('room-list')).rooms.some(r => r.code === created.code), false);

  host.json({ type: 'game-data', data: { k: 'start' } });
  const got = await Promise.all(guests.map(g => g.next('game-data')));
  assert.ok(got.every(m => m.data.k === 'start'));

  guests[0].close();
  const left = await host.next('room-player-left');
  assert.ok(left.playerId);

  // 対戦ルームは2人まで
  const dh = await client(), d1 = await client(), d2 = await client();
  dh.json({ type: 'create-room', gameMode: 'duel' });
  const dr = await dh.next('room-created');
  d1.json({ type: 'join-room', code: dr.code }); await d1.next('room-joined');
  d2.json({ type: 'join-room', code: dr.code }); await d2.next('room-error');

  host.close();
  await guests[1].next('room-closed');

  // 不正メッセージでも落ちない
  extra.send('not json');
  await new Promise(r => setTimeout(r, 200));
  assert.equal((await (await fetch('http://127.0.0.1:10000/health')).json()).ok, true);

  for (const s of [a, b, extra, dh, d1, d2, ...guests]) s.close();
  console.log('server smoke: OK');
  setTimeout(() => process.exit(0), 100);
})().catch(e => { console.error(e); process.exit(1); });
