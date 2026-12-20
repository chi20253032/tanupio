// マッチメイキングサーバーのスモークテスト（:10000 で起動済みであること）
const assert = require('node:assert/strict');
const WebSocket = require('ws');

const URL = process.env.MATCH_URL || 'ws://127.0.0.1:10000';

function client(ed) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(URL + (ed ? '?ed=' + ed : ''));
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
    ws.on('open', async () => { ws.welcome = await ws.next('welcome'); ws.inbox = inbox; resolve(ws); });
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
  // 切断 → 同じ枠に復帰（再接続）
  a.close();
  await b.next('room-player-away');
  const a2 = await client();
  const w2 = a2.welcome;
  assert.ok(w2.token);
  a2.json({ type: 'resume', code: ma.code, playerId: ma.playerId, token: a.welcome.token });
  const res = await a2.next('resumed');
  assert.equal(res.playerId, ma.playerId);
  await b.next('room-player-back');
  a2.json({ type: 'game-data', data: { k: 'p', x: 2 } });
  assert.equal((await b.next('game-data')).data.x, 2);
  // 偽トークンでは復帰できない
  const bad = await client();
  bad.json({ type: 'resume', code: ma.code, playerId: ma.playerId, token: 'x' });
  await bad.next('resume-failed');
  a2.json({ type: 'leave' });
  await b.next('room-player-left');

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
    assert.equal(joined.playing, false);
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

  guests[0].json({ type: 'leave' });
  const left = await host.next('room-player-left');
  assert.ok(left.playerId);
  // 途中参加（ゲーム中でも参加できる）
  const late = await client();
  late.json({ type: 'join-room', code: created.code, playerName: 'LATE' });
  const lj = await late.next('room-joined');
  assert.equal(lj.playing, true);
  await host.next('room-player-joined');

  // 対戦グループも10人まで。モードはホストが後から選ぶ
  const dh = await client(), duelists = [];
  dh.json({ type: 'create-room', playerName: 'DH' });
  const dr = await dh.next('room-created');
  dh.json({ type: 'set-mode', gameMode: 'duel' });
  for (let i = 0; i < 9; i++) { const d = await client(); d.json({ type: 'join-room', code: dr.code }); const j = await d.next('room-joined'); assert.equal(j.gameMode, 'duel'); assert.equal(j.maxPlayers, 10); duelists.push(d); }
  const d10 = await client(); d10.json({ type: 'join-room', code: dr.code }); await d10.next('room-error');

  // ホストが抜けたら次の人がホストになる（グループは解散しない）
  host.json({ type: 'leave' });
  const hm = await guests[1].next('room-host');
  assert.ok(hm.hostId);

  // インフィニティ版：通常版とは別世界・人数無制限・クイックマッチの人数指定
  const ih = await client('infinity');
  ih.json({ type: 'create-room', playerName: 'IH' });
  const ir = await ih.next('room-created');
  assert.equal(ir.maxPlayers, null, 'インフィニティは無制限(null)');
  const imembers = [];
  for (let i = 0; i < 14; i++) { const m = await client('infinity'); m.json({ type: 'join-room', code: ir.code }); await m.next('room-joined'); imembers.push(m); }
  const outsider = await client();
  outsider.json({ type: 'join-room', code: ir.code });
  assert.match((await outsider.next('room-error')).message, /見つかりません/, '通常版からインフィニティのグループに入れてしまう');
  outsider.json({ type: 'list-rooms' });
  assert.equal((await outsider.next('room-list')).rooms.some(r => r.code === ir.code), false);
  const n1 = await client(), q = [await client('infinity'), await client('infinity'), await client('infinity')];
  n1.json({ type: 'join', gameMode: 'duel', size: 3 });
  for (const c of q) c.json({ type: 'join', gameMode: 'duel', size: 3 });
  const qm = await Promise.all(q.map(c => c.next('matched')));
  assert.ok(qm.every(m => m.players.length === 3 && m.code === qm[0].code), '3人クイックマッチ');
  await assert.rejects(n1.next('matched'), /timeout/, '通常版とインフィニティがマッチした');
  // 大きなデータ：インフィニティは通る
  const big = 'x'.repeat(200 * 1024);
  q[0].json({ type: 'game-data', data: { k: 'vs', pad: big } });
  assert.equal((await q[1].next('game-data')).data.pad.length, big.length);
  for (const c of [ih, outsider, n1, ...q, ...imembers]) c.close();

  // 5.6: 準備完了・スタンプ・pingの良い人へホスト引き継ぎ・ランキング
  const r1 = await client(), r2 = await client(), r3 = await client();
  r1.json({ type: 'create-room', playerName: 'R1' });
  const rc = await r1.next('room-created');
  for (const c of [r2, r3]) { c.json({ type: 'join-room', code: rc.code, playerName: 'RX' }); await c.next('room-joined'); }
  r2.json({ type: 'ping', at: Date.now(), rtt: 300 }); r3.json({ type: 'ping', at: Date.now(), rtt: 40 });
  await r2.next('pong'); await r3.next('pong');
  r2.inbox.length = 0; r3.inbox.length = 0;
  r2.json({ type: 'ready', ready: true });
  let ro; do ro = await r3.next('room-roster'); while (!ro.players.some(p => p.ready));
  assert.ok(ro.players.find(p => p.ready).name === 'RX');
  r2.json({ type: 'stamp', i: 1 });
  assert.equal((await r3.next('stamp')).text, 'ナイス！');
  r1.json({ type: 'leave' });
  assert.equal((await r2.next('room-host')).hostId, r3.welcome.playerId, 'pingの良い人がホストになる');
  r1.json({ type: 'submit-score', mode: 'survival', name: 'TOP', score: 12345, wave: 9 });
  assert.equal((await r1.next('score-ok')).ok, true);
  r1.json({ type: 'ranking', mode: 'survival' });
  const rk = await r1.next('ranking');
  assert.equal(rk.list[0].name, 'TOP'); assert.equal(rk.list[0].wave, 9);
  for (const c of [r1, r2, r3]) c.close();

  // 不正メッセージでも落ちない
  extra.send('not json');
  await new Promise(r => setTimeout(r, 200));
  assert.equal((await (await fetch('http://127.0.0.1:10000/health')).json()).ok, true);

  for (const s of [a2, b, bad, extra, dh, d10, late, ...duelists, ...guests]) s.close();
  console.log('server smoke: OK');
  setTimeout(() => process.exit(0), 100);
})().catch(e => { console.error(e); process.exit(1); });
