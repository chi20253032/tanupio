// 6.0 のオンライン機能のテスト（:4173 と :10000 が必要）。ランキング保存は別ポートで自前起動
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const http = require('node:http');
const { spawn } = require('node:child_process');
const path = require('node:path');
const WebSocket = require('ws');
const URL = process.env.GAME_URL || 'http://127.0.0.1:4173/?test=1';
const T = 'window.__NEON_TEST__';

async function redisPart() {
  // Upstash の REST API のまねをする小さなサーバー。最初の読み込みはわざと失敗させる
  const db = new Map(); let fails = 1, wrote = 0;
  const fake = http.createServer((req, res) => {
    let b = ''; req.on('data', c => b += c).on('end', () => {
      if (req.headers.authorization !== 'Bearer tok') { res.writeHead(401); res.end('{"error":"auth"}'); return; }
      if (fails-- > 0) { res.writeHead(500); res.end('{}'); return; }
      const [c, ...a] = JSON.parse(b);
      if (c === 'SET') { db.set(a[0], a[1]); wrote++; }
      res.end(JSON.stringify({ result: c === 'MGET' ? a.map(k => db.get(k) ?? null) : 'OK' }));
    });
  });
  await new Promise(r => fake.listen(10098, '127.0.0.1', r));
  db.set('tanupio:rank:normal:rogue', JSON.stringify([{ name: 'OLD', score: 500, wave: 9 }]));
  const boot = () => spawn(process.execPath, [path.join(__dirname, '../server/matchmaking.cjs')], { env: { ...process.env, PORT: '10099', UPSTASH_REDIS_REST_URL: 'http://127.0.0.1:10098', UPSTASH_REDIS_REST_TOKEN: 'tok' } });
  const health = async want => { for (let i = 0; i < 80; i++) { try { const h = await (await fetch('http://127.0.0.1:10099/health')).json(); if (h.ranking === want) return; } catch {} await new Promise(r => setTimeout(r, 100)); } throw new Error('ranking が ' + want + ' にならない'); };
  const ask = (msgs, type) => new Promise((res, rej) => { const w = new WebSocket('ws://127.0.0.1:10099'); w.on('open', () => msgs.forEach(m => w.send(JSON.stringify(m)))); w.on('message', d => { const m = JSON.parse(d); if (m.type === type) { w.close(); res(m); } }); w.on('error', rej); });
  let sv = boot();
  try {
    await health('loading');
    await ask([{ type: 'submit-score', mode: 'rogue', name: 'EARLY', score: 900, wave: 12 }], 'score-ok'); // 読み込み前に届いた記録
    assert.equal(wrote, 0, '読み込み前に書き込んだ');
    await health('redis');
    for (let i = 0; i < 40 && !wrote; i++) await new Promise(r => setTimeout(r, 100));
    sv.kill(); await new Promise(r => sv.on('exit', r)); sv = boot(); await health('redis');
    const m = await ask([{ type: 'ranking', mode: 'rogue' }], 'ranking');
    assert.deepEqual(m.list.map(e => e.name), ['EARLY', 'OLD'], '再起動で記録が消えた');
    console.log('  v6 ranking: OK');
  } finally { sv.kill(); fake.close(); }
}

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  // 人ごとに別の保存領域を使う
  const open = async name => {
    const ctx = await browser.newContext({ viewport: { width: 900, height: 700 } }), p = await ctx.newPage();
    p.errors = []; p.on('pageerror', e => p.errors.push(e.message + '\n' + e.stack));
    await p.goto(URL); await p.locator('#onlineBtn').click(); await p.locator('#playerName').fill(name); return p;
  };
  const group = async (names, mode) => {
    const ps = await Promise.all(names.map(open)), [a] = ps;
    await a.locator('#createRoom').click(); await a.locator('#roomView').waitFor();
    const code = (await a.locator('#roomCode').textContent()).trim();
    for (const p of ps.slice(1)) { await p.locator('#joinCode').fill(code); await p.locator('#joinRoom').click(); await p.locator('#roomView').waitFor(); }
    await a.waitForFunction(n => document.querySelectorAll('#roster li').length === n, names.length);
    await a.locator(`input[name=groupMode][value=${mode}]`).check();
    return ps;
  };
  const begin = async (ps, mode) => { await ps[0].locator('#startRoom').click(); for (const p of ps) await p.waitForFunction(m => window.__NEON_TEST__.snapshot().mode === m && window.__NEON_TEST__.snapshot().running, mode); };
  const clean = async ps => { for (const p of ps) { assert.deepEqual(p.errors, []); await p.context().close(); } };

  async function team() {
    const ps = await group(['T1', 'T2', 'T3', 'T4'], 'team'), [a, b, c, d] = ps;
    await a.waitForFunction(() => (document.getElementById('roster').textContent.match(/\[青\]/g) || []).length === 2);
    // T2 と T3 が入れ替わる
    await b.locator('#teamBtn').click(); await c.locator('#teamBtn').click();
    await a.waitForFunction(() => /青\] T1.*青\] T2.*赤\] T3.*赤\] T4/.test(document.getElementById('roster').textContent), null, { timeout: 5000 });
    await begin(ps, 'online-duel');
    const info = await Promise.all(ps.map(p => p.evaluate(() => { const g = window.__NEON_TEST__.game; return { teams: g.teams, t: g.players.map(q => q.name + q.team).sort().join(), foes: g.foesOf(g.local).length }; })));
    for (const i of info) assert.deepEqual(i, { teams: true, t: 'T10,T20,T31,T41', foes: 2 });
    await a.waitForTimeout(1500);
    await c.evaluate(() => window.__NEON_TEST__.hurtLocal(9999)); await a.waitForTimeout(400);
    assert.deepEqual(await a.evaluate(() => window.__NEON_TEST__.snapshot().duel), { t0: 0, t1: 0 }, '1人倒れただけで決着した');
    await d.evaluate(() => window.__NEON_TEST__.hurtLocal(9999));
    for (const p of ps) await p.waitForFunction(() => window.__NEON_TEST__.snapshot().duel.t0 === 1, null, { timeout: 5000 });
    // 赤が全員抜けたら青の勝ち
    for (const p of [c, d]) await p.evaluate(() => window.__NEON_TEST__.net.leave());
    await a.waitForFunction(() => window.__NEON_TEST__.game.result?.win === true, null, { timeout: 5000 });
    await clean(ps); console.log('  v6 team: OK');
  }

  async function coop() {
    const ps = await group(['HOST', 'GUEST'], 'coop'), [a, b] = ps;
    await begin(ps, 'online-coop');
    // ラグ補正：ホスト側では当たっていない位置でも、ゲストの画面で当たれば効く
    await a.evaluate(() => { const t = window.__NEON_TEST__, g = t.game; t.clearEnemies(); g.local.x = 200; const id = t.addEnemy('dummy', 1500, 900), e = g.enemies.find(x => x.id === id); e.hp = e.maxHp = 5000; window.eid = id; });
    await b.waitForFunction(() => window.__NEON_TEST__.game.enemies.length === 1);
    await b.evaluate(() => { const g = window.__NEON_TEST__.game, e = g.enemies[0], me = g.local; me.st.chain = 0; g.enemies[0].x = e.tx = 1500;
      for (let k = 0; k < 10; k++) g.bullets.push({ x: e.x - 40, y: e.y, vx: 900, vy: 0, r: 5, dmg: 20, crit: false, pierce: 0, owner: me.id, color: '#fff', life: 1, hitIds: [], kind: 0, aoe: 0, fx: { bu: 5, fr: 0, sp: 0, bo: 0, ho: 0 }, bounce: 0, visual: true }); });
    await a.waitForFunction(() => { const e = window.__NEON_TEST__.game.enemies.find(x => x.id === window.eid); return e && e.hp <= 4800 && e.burn === 5; }, null, { timeout: 4000 });
    const hp = await a.evaluate(() => window.__NEON_TEST__.game.enemies.find(x => x.id === window.eid).hp);
    assert.ok(hp > 4700, `二重にダメージが入った ${hp}`);
    // 必殺技・動く地形・合体進化が伝わる
    await b.evaluate(() => { const g = window.__NEON_TEST__.game; g.local.evo.inferno = true; g.local.ship = 'striker'; g.local.skillCd = 0; g.input.skill = true; });
    await a.waitForFunction(() => { const g = window.__NEON_TEST__.game, r = g.players.find(p => p.ctrl === 'remote'); return g.slowWorldT > 0 && r.evo.inferno; }, null, { timeout: 4000 });
    await a.evaluate(() => { const g = window.__NEON_TEST__.game; g.terraform({}, { x: 1200, y: 800 }); });
    await b.waitForFunction(() => window.__NEON_TEST__.game.map.hazards.some(h => h.ttl), null, { timeout: 4000 });
    // ゲストが再読み込み → 強化を持ったまま戻る
    await b.evaluate(() => { const t = window.__NEON_TEST__, g = t.game; g.local.level = 7; g.local.st.dmg = 123; g.local.ups.dmg = 5; g.xpSeen = g.xpPool; });
    await b.reload(); await b.locator('#rejoin').waitFor({ timeout: 5000 }); await b.locator('#rejoin').click();
    await b.waitForFunction(() => window.__NEON_TEST__.game.running && window.__NEON_TEST__.game.mode === 'online-coop', null, { timeout: 8000 });
    assert.deepEqual(await b.evaluate(() => { const l = window.__NEON_TEST__.game.local; return [l.level, l.st.dmg, l.ups.dmg, !!l.evo.inferno]; }), [7, 123, 5, true]);
    await b.waitForFunction(() => window.__NEON_TEST__.game.enemies.length > 0, null, { timeout: 5000 });
    assert.equal(await a.evaluate(() => window.__NEON_TEST__.game.players.length), 2);
    // ホストが再読み込み → ゲストが引き継ぎ、元ホストはゲストとして戻る
    await a.reload(); await a.locator('#rejoin').click();
    await a.waitForFunction(() => window.__NEON_TEST__.game.running, null, { timeout: 8000 });
    assert.deepEqual([await a.evaluate(() => window.__NEON_TEST__.game.isHost), await b.evaluate(() => window.__NEON_TEST__.game.isHost)], [false, true]);
    await a.waitForFunction(() => window.__NEON_TEST__.game.enemies.length > 0, null, { timeout: 8000 });
    await clean(ps); console.log('  v6 coop / lag / rejoin: OK');
  }

  async function lone() {
    // 1人で協力プレイ中に再読み込みしても、同じウェーブから続けられる
    const [a] = await group(['SOLO'], 'coop'); await begin([a], 'online-coop');
    await a.evaluate(() => { const g = window.__NEON_TEST__.game; g.wave = 6; g.score = 4321; });
    await a.reload(); await a.locator('#rejoin').click();
    await a.waitForFunction(() => window.__NEON_TEST__.game.running, null, { timeout: 8000 });
    assert.deepEqual(await a.evaluate(() => { const g = window.__NEON_TEST__.game; return [g.wave, g.score >= 4321, g.isHost]; }), [6, true, true]);
    // 自分から抜けたら戻るボタンは出ない
    await a.evaluate(() => { document.getElementById('toMenu').click(); });
    assert.equal(await a.locator('#rejoin').isVisible(), false);
    await clean([a]);
    // 対戦：再読み込みしても得点が残る
    const ps = await group(['D1', 'D2'], 'duel'); await begin(ps, 'online-duel'); await ps[0].waitForTimeout(1500);
    await ps[1].evaluate(() => window.__NEON_TEST__.hurtLocal(9999));
    for (const p of ps) await p.waitForFunction(() => Object.values(window.__NEON_TEST__.snapshot().duel).includes(1));
    await ps[1].waitForTimeout(1500);
    await ps[1].reload(); await ps[1].locator('#rejoin').click();
    await ps[1].waitForFunction(() => window.__NEON_TEST__.game.running && Object.values(window.__NEON_TEST__.snapshot().duel).includes(1), null, { timeout: 8000 });
    assert.equal(await ps[1].evaluate(() => window.__NEON_TEST__.game.duel.round), 2);
    await clean(ps); console.log('  v6 lone / duel rejoin: OK');
  }
  try { await Promise.all([redisPart(), team(), coop(), lone()]); console.log('v6 online: OK'); }
  finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
