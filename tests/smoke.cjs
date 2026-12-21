// ブラウザ・スモークテスト（静的サーバー :4173 と マッチメイキング :10000 が必要）
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

const URL = process.env.GAME_URL || 'http://127.0.0.1:4173/?test=1';
const T = fn => page => page.evaluate(fn);

async function open(browser, viewport = { width: 1280, height: 800 }, extra = {}) {
  const page = await browser.newPage({ viewport, ...extra });
  page.errors = [];
  page.on('pageerror', e => page.errors.push(e.message));
  // 外部CDN（3Dエンジン）の読み込み失敗はネットワーク環境次第なので除外
  page.on('console', m => { if (m.type() === 'error' && !/net::ERR_|Failed to load resource: net/.test(m.text())) page.errors.push(m.text()); });
  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  await page.locator('#menu').waitFor({ state: 'visible' });
  return page;
}
const snap = page => page.evaluate(() => window.__NEON_TEST__.snapshot());

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const pages = [];
  try {
    // --- タイトル・サウンド ---
    let page = await open(browser); pages.push(page);
    assert.match(await page.title(), /NEON ARENA/);
    const sound = page.locator('#soundToggle');
    assert.equal(await sound.getAttribute('aria-checked'), 'true');
    await sound.click();
    assert.equal(await sound.getAttribute('aria-checked'), 'false');
    await sound.click();

    // --- サバイバル ---
    await page.locator('#survival').click();
    await page.locator('#hud').waitFor({ state: 'visible' });
    await page.waitForTimeout(1500);
    assert.equal(await page.locator('#modeName').textContent(), 'SURVIVAL');
    let s = await snap(page);
    assert.ok(s.enemies > 0, '敵が出現しない');
    assert.equal(s.wave, 1);

    // 移動
    const x0 = s.x;
    await page.keyboard.down('KeyD'); await page.waitForTimeout(400); await page.keyboard.up('KeyD');
    s = await snap(page);
    assert.ok(s.x > x0 + 40, 'キー入力で移動しない');

    // オートファイア & 撃破
    await page.evaluate(() => { const t = window.__NEON_TEST__; t.manual(true); t.clearEnemies(); t.applyUpgrade('オートファイア'); const p = t.snapshot(); t.addEnemy('tank', p.x + 200, p.y); t.step(1 / 60, 3); });
    s = await snap(page);
    assert.equal(s.autoFire, true);
    assert.ok(s.bullets > 0, 'オートファイアが発射しない');
    await page.evaluate(() => window.__NEON_TEST__.step(1 / 60, 240));
    s = await snap(page);
    assert.ok(s.kills >= 1, '弾が敵に当たって倒せない');

    // 狙撃型の敵弾
    await page.evaluate(() => { const t = window.__NEON_TEST__; t.clearEnemies(); const p = t.snapshot(); t.addEnemy('sniper', p.x + 600, p.y); t.step(1 / 60, 200); });
    assert.ok((await snap(page)).enemyBulletCount > 0 || (await snap(page)).kills > 1, '狙撃型が撃たない');

    // 全弾オートエイム：拡散・後方・側方の弾もすべて敵へ向かう
    const aimOk = await page.evaluate(() => {
      const t = window.__NEON_TEST__, g = t.game, p = g.local; t.clearEnemies();
      const old = { ...p.st }; p.st.multi = 6; p.st.back = 2; p.st.side = 2; g.settings.autoAim = true;
      t.addEnemy('tank', p.x - 300, p.y + 250); t.addEnemy('tank', p.x + 50, p.y - 400);
      const n0 = g.bullets.length; p.fireCd = 0; g.fire(p, 1 / 60);
      const bs = g.bullets.slice(n0);
      const ok = bs.length >= 10 && bs.every(b => g.enemies.some(e => { const a = Math.atan2(e.y - b.y, e.x - b.x), d = Math.atan2(b.vy, b.vx); return Math.abs(Math.atan2(Math.sin(a - d), Math.cos(a - d))) < 0.2; }));
      Object.assign(p.st, old); g.settings.autoAim = false; t.clearEnemies(); return ok;
    });
    assert.ok(aimOk, '全弾オートエイム');

    // レベルアップUI
    await page.evaluate(() => window.__NEON_TEST__.gainXp(6));
    await page.locator('#levelUp').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#choices button').count(), 3);
    await page.keyboard.press('Digit1');
    await page.locator('#levelUp').waitFor({ state: 'hidden' });
    assert.equal((await snap(page)).level, 2);

    // 隠しボス
    await page.evaluate(() => { const t = window.__NEON_TEST__; t.clearEnemies(); t.setKills(25); t.spawnHidden(); });
    s = await snap(page);
    assert.equal(s.boss?.type, 'null-omega');
    assert.equal(s.boss.maxHp, 8200);

    // ポーズ
    await page.evaluate(() => window.__NEON_TEST__.manual(false));
    await page.keyboard.press('Escape');
    await page.locator('#pause').waitFor({ state: 'visible' });
    await page.locator('#resume').click();
    await page.locator('#pause').waitFor({ state: 'hidden' });

    // ゲームオーバー
    await page.evaluate(() => window.__NEON_TEST__.hurtLocal(9999));
    await page.locator('#over').waitFor({ state: 'visible' });
    assert.match(await page.locator('#overTitle').textContent(), /GAME OVER/);
    await page.locator('#toMenu').click();
    await page.locator('#menu').waitFor({ state: 'visible' });

    // --- 1.8.3 から移植した機能 ---
    // 新しい敵：砲台は3方向に撃つ、フェイズストーカーはワープする
    await page.goto(URL); await page.locator('#menu').waitFor({ state: 'visible' });
    await page.locator('#survival').click();
    await page.evaluate(() => { const t = window.__NEON_TEST__; t.manual(true); t.clearEnemies(); const p = t.snapshot(); t.addEnemy('artillery', p.x + 600, p.y); t.step(1 / 60, 160); });
    assert.ok((await snap(page)).enemyBulletCount >= 3, '砲台型が3方向に撃たない');
    const warped = await page.evaluate(() => { const t = window.__NEON_TEST__; t.clearEnemies(); const p = t.snapshot(); const id = t.addEnemy('phase-stalker', p.x + 500, p.y); const e = t.game.enemies.find(q => q.id === id); e.cd = 0; t.step(1 / 60, 1); return Math.hypot(e.x - p.x, e.y - p.y); });
    assert.ok(warped < 200, 'フェイズストーカーがワープしない');
    // 強化：シールド・プラズマ連鎖・フェイズシフト・EMP
    for (const n of ['プラズマ連鎖', 'フェイズシフト', 'シールド', 'EMPパルス', '吸収装甲', 'ナノ修復', 'リアクター過給', 'AI支援コア'])
      assert.ok((await page.evaluate(() => window.__NEON_TEST__.upgradeNames())).includes(n), `強化 ${n} がない`);
    await page.evaluate(() => { const t = window.__NEON_TEST__; t.applyUpgrade('シールド'); t.hurtLocal(30); });
    s = await snap(page);
    assert.equal(s.shield, 0); assert.equal(s.hp, 100, 'シールドが被弾を防がない');
    const chained = await page.evaluate(() => { const t = window.__NEON_TEST__; t.clearEnemies(); t.applyUpgrade('プラズマ連鎖'); const p = t.snapshot(); const a = t.addEnemy('tank', p.x + 300, p.y), b = t.addEnemy('tank', p.x + 340, p.y + 60); const eb = t.game.enemies.find(e => e.id === b); const hp = eb.hp; t.game.damageEnemy(t.game.enemies.find(e => e.id === a), 10, 'local'); return hp - eb.hp; });
    assert.ok(chained > 0, 'プラズマ連鎖が発動しない');
    await page.evaluate(() => { const t = window.__NEON_TEST__; t.clearEnemies(); t.applyUpgrade('EMPパルス'); const p = t.snapshot(); t.addEnemy('chaser', p.x + 380, p.y); t.game.local.novaCd = 0; t.game.input.nova = true; t.step(1 / 60, 2); });
    assert.equal((await snap(page)).enemies, 0, 'EMPパルスが届かない');
    // チェックポイント保存と再開
    await page.evaluate(() => { const t = window.__NEON_TEST__; t.game.score = 4321; t.game.wave = 3; t.saveNow(); });
    assert.equal((await snap(page)).save?.score, 4321);
    await page.evaluate(() => window.__NEON_TEST__.manual(false));
    await page.goto(URL); await page.locator('#menu').waitFor({ state: 'visible' });
    await page.locator('#resumeRun').waitFor({ state: 'visible' });
    assert.match(await page.locator('#resumeRun').textContent(), /SURVIVAL.*4321/);
    await page.locator('#resumeRun').click();
    s = await snap(page);
    assert.equal(s.mode, 'survival'); assert.equal(s.score, 4321); assert.equal(s.wave, 3);
    await page.keyboard.press('Escape'); await page.locator('#quit').click();

    // ボスラッシュ
    await page.locator('#bossRush').click();
    await page.evaluate(() => { const t = window.__NEON_TEST__; t.manual(true); t.step(1 / 60, 120); });
    s = await snap(page);
    assert.equal(s.mode, 'boss-rush'); assert.ok(s.boss, 'ボスラッシュでボスが出ない');
    const firstHp = s.boss.maxHp;
    await page.evaluate(() => { const t = window.__NEON_TEST__; t.game.damageEnemy(t.game.boss, 1e9, 'local'); t.step(1 / 60, 200); });
    s = await snap(page);
    assert.equal(s.rush, 1); assert.ok(s.boss && s.boss.maxHp > firstHp, '次のボスが強化されていない');
    await page.evaluate(() => window.__NEON_TEST__.manual(false));
    await page.keyboard.press('Escape'); await page.locator('#quit').click();

    // 設定：オートエイム・品質・3D（読み込めない環境では2Dに戻る）
    await page.locator('#settingsBtn').click();
    await page.locator('#setAutoAim').click();
    await page.locator('#setQuality').selectOption('low');
    assert.equal(await page.locator('#setAutoAim').getAttribute('aria-checked'), 'true');
    await page.locator('#set3d').click();
    await page.waitForFunction(() => !/読み込み中/.test(document.getElementById('engineStatus').textContent), null, { timeout: 20000 });
    assert.match(await page.locator('#engineStatus').textContent(), /3D|2D/);
    await page.locator('#closeSettings').click();
    s = await snap(page);
    assert.equal(s.settings.autoAim, true); assert.equal(s.settings.quality, 'low');
    await page.evaluate(() => { localStorage.removeItem('neon.settings'); });

    // 年越しイベントとカウントダウン
    await page.goto(URL + '&season=year-end'); await page.locator('#menu').waitFor({ state: 'visible' });
    await page.locator('#eventCountdown').waitFor({ state: 'visible' });
    assert.match(await page.locator('#eventCountdown').textContent(), /新年まで|HAPPY/);
    await page.goto(URL); await page.locator('#menu').waitFor({ state: 'visible' });

    // ストーリーの物語表示
    await page.locator('#story').click();
    assert.equal(await page.locator('#storyRoute span').count(), 13);
    await page.locator('#stageList button').first().hover();
    assert.match(await page.locator('#stageLore').textContent(), /避難信号/);
    await page.locator('.back:visible').first().click();

    // --- 季節イベント ---
    await page.goto(URL + '&season=halloween'); await page.locator('#menu').waitFor({ state: 'visible' });
    assert.match(await page.locator('#seasonBanner').textContent(), /ハロウィン/);
    assert.equal(await page.locator('#seasonalRaid').isDisabled(), false);
    await page.locator('#seasonalRaid').click();
    s = await snap(page);
    assert.equal(s.mode, 'seasonal'); assert.equal(s.season, 'halloween');
    await page.evaluate(() => { const t = window.__NEON_TEST__; t.manual(true); t.clearEnemies(); t.setKills(30); t.game.waveDelay = 0; t.step(1 / 60, 2); });
    s = await snap(page);
    assert.equal(s.boss?.type, 'seasonal-boss'); assert.equal(s.boss.name, 'PUMPKIN KING');
    await page.evaluate(() => window.__NEON_TEST__.killAll());
    await page.locator('#over').waitFor({ state: 'visible' });
    assert.match(await page.locator('#overTitle').textContent(), /SEASON CLEAR/);
    assert.deepEqual((await snap(page)).rewards, ['halloween']);
    await page.evaluate(() => window.__NEON_TEST__.manual(false));
    await page.locator('#toMenu').click();
    assert.match(await page.locator('#rewards').textContent(), /ジャック・オ・ランタン/);
    await page.goto(URL); await page.locator('#menu').waitFor({ state: 'visible' });

    // --- ストーリー ---
    await page.locator('#story').click();
    assert.equal(await page.locator('#stageList button').count(), 13);
    await page.locator('#stageList button').nth(7).click();
    s = await snap(page);
    assert.equal(s.mode, 'story');
    await page.evaluate(() => { const t = window.__NEON_TEST__; t.manual(true); t.setKills(999); t.step(1 / 60, 2); });
    s = await snap(page);
    assert.equal(s.boss?.name, 'NULL Ω');
    assert.equal(s.boss.maxHp, 8200);
    await page.evaluate(() => window.__NEON_TEST__.killAll());
    await page.locator('#over').waitFor({ state: 'visible' });
    assert.match(await page.locator('#overTitle').textContent(), /STAGE CLEAR/);
    await page.evaluate(() => window.__NEON_TEST__.manual(false));
    await page.locator('#toMenu').click();

    // --- AI モード ---
    await page.locator('#aiCoop').click();
    s = await snap(page);
    assert.equal(s.mode, 'ai-coop');
    assert.ok(s.players.some(p => p.ctrl === 'ai'));
    await page.keyboard.press('Escape'); await page.locator('#quit').click();

    await page.locator('#aiVersus').click();
    s = await snap(page);
    assert.equal(s.mode, 'ai-versus');
    assert.equal(s.enemies, 0);
    assert.deepEqual(Object.values(s.duel), [0, 0]);
    await page.evaluate(() => { const t = window.__NEON_TEST__; t.manual(true); t.step(1 / 60, 90); t.hurtLocal(9999); });
    s = await snap(page);
    assert.equal(s.duel.ai1, 1, 'AI対戦でラウンドが加算されない');
    await page.evaluate(() => window.__NEON_TEST__.manual(false));
    await page.keyboard.press('Escape'); await page.locator('#quit').click();

    // AI DEMO：AIが自律的に戦い続ける
    await page.locator('#aiDemo').click();
    await page.waitForTimeout(6000);
    s = await snap(page);
    assert.equal(s.mode, 'demo');
    assert.ok(s.kills > 0, 'AIが敵を倒さない');
    await page.keyboard.press('Escape'); await page.locator('#quit').click();
    assert.deepEqual(page.errors, []);

    // --- スマートフォン表示 ---
    const phone = await open(browser, { width: 390, height: 844 }, { hasTouch: true, isMobile: true }); pages.push(phone);
    await phone.locator('#survival').tap();
    await phone.locator('#btnDash').waitFor({ state: 'visible' });
    assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '横スクロールが発生');
    assert.deepEqual(phone.errors, []);

    // --- オンライン（2人対戦・3人協力） ---
    const names = ['ALPHA', 'BRAVO', 'CHARLIE'];
    const [a, b, c] = await Promise.all(names.map(() => open(browser)));
    pages.push(a, b, c);
    for (const [p, n] of [[a, names[0]], [b, names[1]], [c, names[2]]]) {
      await p.locator('#onlineBtn').click();
      await p.locator('#playerName').fill(n);
    }
    // クイックマッチ対戦
    await a.locator('#quickMatch').click();
    await b.locator('#quickMatch').click();
    await a.waitForFunction(() => window.__NEON_TEST__.snapshot().mode === 'online-duel');
    await b.waitForFunction(() => window.__NEON_TEST__.snapshot().mode === 'online-duel');
    await a.waitForTimeout(1500); // ラウンド開始の待機
    await a.keyboard.down('KeyD'); await a.waitForTimeout(500); await a.keyboard.up('KeyD');
    await a.waitForTimeout(400);
    const ax = (await snap(a)).x;
    assert.ok(ax > 400, '対戦で移動できない');
    const remoteX = await b.evaluate(() => window.__NEON_TEST__.game.players.find(p => p.ctrl === 'remote').x);
    assert.ok(Math.abs(ax - remoteX) < 30, `位置同期ずれ ${ax} vs ${remoteX}`);
    await b.evaluate(() => window.__NEON_TEST__.hurtLocal(9999));
    await a.waitForFunction(() => Object.values(window.__NEON_TEST__.snapshot().duel).includes(1), null, { timeout: 5000 }).catch(async e => { console.log(JSON.stringify(await snap(a)), JSON.stringify(await snap(b))); throw e; });
    // 再戦（再接続なし）
    await a.evaluate(() => window.__NEON_TEST__.game.finish(true));
    await a.locator('#retry').waitFor({ state: 'visible' });
    assert.equal(await a.locator('#retry').textContent(), '再戦');
    await a.locator('#retry').click();
    for (const p of [a, b]) await p.waitForFunction(() => { const s = window.__NEON_TEST__.snapshot(); return s.mode === 'online-duel' && s.running && Object.values(s.duel).every(v => v === 0); });
    for (const p of [a, b]) { await p.evaluate(() => window.__NEON_TEST__.game.stop()); await p.goto(URL); await p.locator('#onlineBtn').click(); }

    // クイックマッチ協力（2人）
    for (const p of [a, b]) await p.locator('input[name=onlineMode][value=coop]').check();
    await a.locator('#quickMatch').click();
    await b.locator('#quickMatch').click();
    for (const p of [a, b]) await p.waitForFunction(() => { const s = window.__NEON_TEST__.snapshot(); return s.mode === 'online-coop' && s.players.length === 2; });
    assert.equal(await a.evaluate(() => window.__NEON_TEST__.game.isHost), true);
    assert.equal(await b.evaluate(() => window.__NEON_TEST__.game.isHost), false);
    await b.waitForFunction(() => window.__NEON_TEST__.snapshot().enemies > 0, null, { timeout: 8000 });
    // ホストが抜けたらゲストがホストを引き継いで続行
    await a.evaluate(() => window.__NEON_TEST__.game.stop()); await a.goto(URL);
    await b.waitForFunction(() => window.__NEON_TEST__.game.isHost && window.__NEON_TEST__.game.players.length === 1, null, { timeout: 8000 });
    assert.equal(await b.evaluate(() => window.__NEON_TEST__.game.running), true);
    await b.evaluate(() => { const t = window.__NEON_TEST__; t.clearEnemies(); t.game.waveDelay = 0.1; });
    await b.waitForFunction(() => window.__NEON_TEST__.snapshot().enemies > 0, null, { timeout: 8000 });
    for (const p of [a, b]) { await p.goto(URL); await p.locator('#onlineBtn').click(); }

    // グループ協力（3人）：グループを作ってからモードを選ぶ
    await a.locator('#createRoom').click();
    await a.locator('#roomView').waitFor({ state: 'visible' });
    const code = (await a.locator('#roomCode').textContent()).trim();
    assert.equal(code.length, 6);
    for (const p of [b, c]) { await p.locator('#joinCode').fill(code); await p.locator('#joinRoom').click(); await p.locator('#roomView').waitFor({ state: 'visible' }); }
    await a.waitForFunction(() => document.querySelectorAll('#roster li').length === 3);
    // 5.6: 準備完了・ロビーのスタンプ
    await b.locator('#readyBtn').click();
    await a.waitForFunction(() => document.querySelector('#roster').textContent.includes('準備OK'));
    await b.locator('#roomStamps button', { hasText: 'よろしく！' }).click();
    await a.waitForFunction(() => document.getElementById('netStatus').textContent.includes('よろしく！'));
    await a.locator('#startRoom').click();
    for (const p of [a, b, c]) await p.waitForFunction(() => window.__NEON_TEST__.snapshot().mode === 'online-coop' && window.__NEON_TEST__.snapshot().players.length === 3);
    await c.waitForFunction(() => window.__NEON_TEST__.snapshot().enemies > 0, null, { timeout: 8000 });
    const hostIds = (await snap(a)).players.map(p => p.id).sort();
    const guestIds = (await snap(c)).players.map(p => p.id).sort();
    assert.deepEqual(hostIds, guestIds);
    // 5.6: ping表示・差分スナップショット・観戦
    await a.waitForFunction(() => !document.getElementById('netHud').hidden && /ms|HOST/.test(document.getElementById('netHud').textContent));
    await c.waitForFunction(() => { const g = window.__NEON_TEST__.game; return g.enemies.length > 0 && g.enemies.every(e => e.type && e.color); }, null, { timeout: 5000 });
    const sp = await c.evaluate(() => { const g = window.__NEON_TEST__.game; const t1 = g.spectateTarget()?.id; g.nextSpectate(); return [t1, g.spectateTarget()?.id]; });
    assert.ok(sp[0] && sp[1] && sp[0] !== sp[1], '観戦の切替');
    for (const p of [a, b, c]) assert.deepEqual(p.errors, [], 'オンラインでエラー');
    // オンライン協力：全員同じマップ
    const maps = await Promise.all([a, b, c].map(p => p.evaluate(() => window.__NEON_TEST__.game.map.id)));
    assert.ok(maps.every(m => m === maps[0]), 'オンラインでマップが一致しない');
    // 途中参加
    const d = await open(browser); pages.push(d);
    await d.locator('#onlineBtn').click();
    await d.locator('#joinCode').fill(code); await d.locator('#joinRoom').click();
    for (const p of [a, b, c, d]) await p.waitForFunction(() => window.__NEON_TEST__.snapshot().mode === 'online-coop' && window.__NEON_TEST__.snapshot().players.length === 4, null, { timeout: 8000 });
    assert.equal(await d.evaluate(() => window.__NEON_TEST__.game.map.id), maps[0]);
    await d.waitForFunction(() => window.__NEON_TEST__.snapshot().enemies > 0, null, { timeout: 8000 });
    // 回線断 → 自動再接続して同じゲームに復帰
    await c.evaluate(() => window.__NEON_TEST__.net.ws.close());
    await c.waitForFunction(() => window.__NEON_TEST__.net.ws?.readyState === 1 && !window.__NEON_TEST__.net.reconnecting, null, { timeout: 10000 });
    await c.waitForTimeout(500);
    assert.equal(await c.evaluate(() => window.__NEON_TEST__.game.running), true);
    assert.equal(await a.evaluate(() => window.__NEON_TEST__.game.players.length), 4);
    const cx0 = await c.evaluate(() => { const g = window.__NEON_TEST__.game; g.local.x = 500; return g.local.id; });
    await a.waitForFunction(id => Math.abs(window.__NEON_TEST__.game.players.find(p => p.id === id).x - 500) < 40, cx0, { timeout: 5000 });
    for (const p of [a, b, c, d]) assert.deepEqual(p.errors, [], 'オンライン（途中参加・再接続）でエラー');

    // グループ対戦（3人バトルロイヤル）
    for (const p of [a, b, c, d]) { await p.evaluate(() => window.__NEON_TEST__.game.stop()); await p.goto(URL); await p.locator('#onlineBtn').click(); }
    await a.locator('#createRoom').click();
    await a.locator('#roomView').waitFor({ state: 'visible' });
    await a.locator('input[name=groupMode][value=duel]').check();
    const code2 = (await a.locator('#roomCode').textContent()).trim();
    for (const p of [b, c]) { await p.locator('#joinCode').fill(code2); await p.locator('#joinRoom').click(); await p.locator('#roomView').waitFor({ state: 'visible' }); }
    await b.waitForFunction(() => document.querySelector('input[name=groupMode][value=duel]').checked);
    await a.waitForFunction(() => document.querySelectorAll('#roster li').length === 3);
    await a.locator('#startRoom').click();
    for (const p of [a, b, c]) await p.waitForFunction(() => window.__NEON_TEST__.snapshot().mode === 'online-duel' && window.__NEON_TEST__.snapshot().players.length === 3);
    await a.waitForTimeout(1500);
    await b.evaluate(() => window.__NEON_TEST__.hurtLocal(99999));
    await a.waitForTimeout(400);
    assert.deepEqual(Object.values((await snap(a)).duel), [0, 0, 0], '2人残っているのにラウンドが終わった');
    await c.evaluate(() => window.__NEON_TEST__.hurtLocal(99999));
    for (const p of [a, b, c]) await p.waitForFunction(() => Object.values(window.__NEON_TEST__.snapshot().duel).reduce((x, y) => x + y, 0) === 1, null, { timeout: 5000 });
    const hostId = await a.evaluate(() => window.__NEON_TEST__.game.local.id);
    for (const p of [a, b, c]) assert.equal((await snap(p)).duel[hostId], 1, '最後の1人に点が入らない');
    for (const p of [a, b, c]) assert.deepEqual(p.errors, [], '対戦グループでエラー');

    // --- 3.0: 格納庫・武器・機体・マップ・実績・デイリー ---
    page = await open(browser); pages.push(page);
    await page.evaluate(() => window.__NEON_TEST__.setProfile({ coins: 5000 }));
    await page.locator('#hangarBtn').click();
    await page.locator('#hangar').waitFor({ state: 'visible' });
    await page.locator('#hangarList .shop-item', { hasText: 'タイタン' }).locator('button').click();
    await page.locator('#hangar .tab[data-tab="weapons"]').click();
    await page.locator('#hangarList .shop-item', { hasText: 'ミサイル' }).locator('button').click();
    await page.locator('#hangar .tab[data-tab="maps"]').click();
    await page.locator('#hangarList .shop-item', { hasText: 'VOID RIFT' }).locator('button').click();
    await page.locator('#hangar .tab[data-tab="perks"]').click();
    await page.locator('#hangarList .shop-item').first().locator('button').click();
    let prof = await page.evaluate(() => window.__NEON_TEST__.profile());
    assert.equal(prof.coins, 5000 - 450 - 550 - 500 - 100);
    assert.deepEqual(prof.sel, { ship: 'titan', weapon: 'missile', map: 'rift', maxTune: false });
    assert.equal(prof.perks.hp, 1);
    await page.locator('#hangar .tab[data-tab="ach"]').click();
    assert.equal(await page.locator('#hangarList .shop-item').count(), 23);
    await page.locator('.back:visible').click();
    await page.locator('#survival').click();
    await page.locator('#hud').waitFor({ state: 'visible' });
    let g3 = await page.evaluate(() => { const g = window.__NEON_TEST__.game, p = g.local; return { map: g.map.id, ship: p.ship, weapon: p.weapon.id, hp: p.maxHp, shield: p.shield, obs: g.map.obstacles.length }; });
    assert.deepEqual(g3, { map: 'rift', ship: 'titan', weapon: 'missile', hp: 170, shield: 1, obs: 4 });
    // ミサイルが追尾して敵を倒す・新敵・新ボス・障害物で止まる
    await page.evaluate(() => { const t = window.__NEON_TEST__; t.manual(true); t.clearEnemies(); const p = t.game.local; p.x = 1400; p.y = 900; });
    const r3 = await page.evaluate(() => {
      const t = window.__NEON_TEST__, g = t.game, p = g.local;
      const id = t.addEnemy('healer', 1400, 600);
      t.addEnemy('bomber', 1700, 900); t.addEnemy('swarm', 1100, 1200);
      const types = g.enemies.map(e => e.type);
      p.angle = 0; g.fire(p);
      const kinds = g.bullets.map(b => b.kind);
      for (let i = 0; i < 300; i++) { p.fireCd = 0; p.angle = Math.atan2(600 - p.y, 1400 - p.x); g.fire(p); g.update(1 / 60); }
      // 障害物に押し出されるか
      g.paused = false; p.x = 1400; p.y = 280; g.update(1 / 60); // レベルアップで一時停止していても判定できるように
      const outside = !g.blocked(p.x, p.y, -1);
      const b = g.spawnBoss({ name: 'MINELAYER', color: '#f00', pat: ['mines', 'wall', 'orbit'], hp: 99999 });
      for (let i = 0; i < 3; i++) { b.cd = 0; g.updateBoss(b, p, 1 / 60, 1, 0, 300); }
      const mines = g.ebullets.filter(x => x.mine).length, orbit = g.ebullets.filter(x => x.orbit).length;
      g.update(1 / 60);
      return { types, kinds, healerDead: !g.enemies.some(e => e.id === id), outside, mines, orbit, kills: g.kills, bossKills: g.bossKills };
    });
    assert.ok(r3.types.includes('healer') && r3.types.includes('bomber') && r3.types.filter(x => x === 'swarm').length === 5, '新敵が出ない');
    assert.ok(r3.kinds.every(k => k === 1), 'ミサイル弾でない');
    assert.ok(r3.healerDead, 'ミサイルで敵を倒せない');
    assert.ok(r3.outside, '障害物にめり込む');
    assert.ok(r3.mines >= 6 && r3.orbit >= 12, '新ボスの攻撃パターン');
    // ゲーム終了でコイン・実績獲得
    await page.evaluate(() => { const g = window.__NEON_TEST__.game; g.godMode = false; g.local.shield = 0; g.local.inv = 0; g.hurtPlayer(g.local, 1e6, 0, 0); g.update(1 / 60); });
    await page.locator('#over').waitFor({ state: 'visible' });
    prof = await page.evaluate(() => window.__NEON_TEST__.profile());
    assert.ok(prof.coins > 3400, 'コインが増えない');
    assert.ok(prof.ach.first, '実績が解除されない');
    assert.match(await page.locator('#overCoins').textContent(), /獲得コイン/);
    // デイリーチャレンジ：日替わりで機体・武器・マップが決まる
    await page.locator('#toMenu').click();
    await page.locator('#dailyBtn').click();
    await page.locator('#hud').waitFor({ state: 'visible' });
    const dd = await page.evaluate(() => { const t = window.__NEON_TEST__, g = t.game, d = t.daily(); return { d, mode: g.mode, map: g.map.id, ship: g.local.ship, weapon: g.local.weapon.id, mod: g.daily.mod }; });
    assert.equal(dd.mode, 'daily'); assert.equal(dd.map, dd.d.map); assert.equal(dd.ship, dd.d.ship); assert.equal(dd.weapon, dd.d.weapon); assert.equal(dd.mod, dd.d.mod);
    assert.equal(await page.locator('#modeName').textContent(), 'DAILY CHALLENGE');
    await page.evaluate(() => { const t = window.__NEON_TEST__; t.manual(true); t.game.wave = 8; t.clearEnemies(); t.game.nextWave(); });
    await page.locator('#over').waitFor({ state: 'visible' });
    prof = await page.evaluate(() => window.__NEON_TEST__.profile());
    assert.equal(prof.daily.done, true);
    assert.ok(prof.ach.daily);
    // 2D描画（障害物・新敵・各武器）でエラーが出ない
    for (const w of ['scatter', 'laser', 'rail']) {
      await page.evaluate(w => { const t = window.__NEON_TEST__; const p = t.profile(); p.owned.push(w); p.sel.weapon = w; p.sel.ship = 'phantom'; p.owned.push('phantom'); p.sel.map = 'fortress'; p.owned.push('fortress'); t.setProfile(p); }, w);
      await page.locator('#toMenu').click();
      await page.locator('#aiCoop').click();
      await page.waitForTimeout(1200);
      assert.equal(await page.evaluate(() => window.__NEON_TEST__.game.local.weapon.id), w);
      await page.evaluate(() => { const t = window.__NEON_TEST__, g = t.game; g.godMode = false; g.local.shield = 0; g.local.inv = 0; g.hurtPlayer(g.local, 1e6, 0, 0); g.players[1].alive = false; g.update(1 / 60); });
      await page.locator('#over').waitFor({ state: 'visible' });
    }
    assert.deepEqual(page.errors, [], '3.0機能でエラー');
    // --- 4.0: 強化は上限なし・新強化50種がすべて動く ---
    await page.locator('#toMenu').click();
    await page.locator('#survival').click();
    await page.locator('#hud').waitFor({ state: 'visible' });
    const up = await page.evaluate(() => {
      const t = window.__NEON_TEST__, g = t.game, p = g.local;
      t.manual(true); t.clearEnemies();
      const names = t.upgradeNames();
      for (const n of names) for (let k = 0; k < 12; k++) t.applyUpgrade(n);
      for (let k = 0; k < 20; k++) t.applyUpgrade('マルチショット');
      p.x = 1400; p.y = 900; g.godMode = true;
      for (let i = 0; i < 12; i++) t.addEnemy(['chaser', 'tank', 'runner'][i % 3], 1400 + Math.cos(i) * 250, 900 + Math.sin(i) * 250);
      const before = g.kills;
      for (let i = 0; i < 240; i++) { g.paused = false; p.fireCd = 0; g.fire(p); g.update(1 / 60); }
      g.paused = false; g.input.dash = true; g.input.mx = 1; g.update(1 / 60); g.input.mx = 0;
      g.nova(p);
      return { count: names.length, multi: p.ups.multi, pierce: p.st.pierce, orbit: p.st.orbit, drone: p.st.drone, bullets: g.bullets.length, kills: g.kills - before, auto: p.ups.auto || 0 };
    });
    assert.ok(up.count >= 50, '強化が50種以上ない');
    assert.equal(up.multi, 32, 'マルチショットに上限が残っている');
    assert.ok(up.pierce >= 12 && up.orbit === 12 && up.drone === 12);
    assert.ok(up.kills >= 12, '強化後に敵を倒せない');
    await page.evaluate(() => { const t = window.__NEON_TEST__; t.manual(false); t.game.paused = false; document.getElementById('levelUp').hidden = true; t.setProfile({ coins: 100000 }); });
    await page.locator('#btnPause').click();
    await page.locator('#quit').click();
    await page.locator('#hangarBtn').click();
    await page.locator('#hangar .tab[data-tab="perks"]').click();
    for (let k = 0; k < 8; k++) await page.locator('#hangarList .shop-item').first().locator('button').click();
    assert.equal((await page.evaluate(() => window.__NEON_TEST__.profile())).perks.hp, 8, '永続強化に上限が残っている');
    assert.match(await page.locator('#hangarList .shop-item').first().textContent(), /上限なし/);
    assert.deepEqual(page.errors, [], '4.0強化でエラー');

    // --- 5.0: 最強アイテム・スペシャル（通常版） ---
    await page.locator('#hangar .tab[data-tab="special"]').click();
    await page.locator('#hangarList .shop-item', { hasText: 'オメガパック' }).locator('button').click();
    prof = await page.evaluate(() => window.__NEON_TEST__.profile());
    assert.ok(['omega', 'omegacannon', 'sanctum', 'maxtune'].every(id => prof.owned.includes(id)));
    assert.equal(prof.perks.omega, 10);
    assert.deepEqual(prof.sel, { ship: 'omega', weapon: 'omegacannon', map: 'sanctum', maxTune: true });
    await page.locator('.back:visible').click();
    await page.locator('#survival').click();
    await page.locator('#hud').waitFor({ state: 'visible' });
    const mt = await page.evaluate(() => {
      const t = window.__NEON_TEST__, g = t.game, p = g.local;
      t.manual(true); t.clearEnemies(); p.x = 1400; p.y = 900;
      for (let i = 0; i < 30; i++) t.addEnemy('tank', 1400 + Math.cos(i) * 300, 900 + Math.sin(i) * 300);
      const t0 = performance.now();
      for (let i = 0; i < 120; i++) { g.paused = false; p.fireCd = 0; g.fire(p); g.update(1 / 60); g.render(); }
      return { lv: p.ups.dmg, auto: p.ups.auto, multi: p.st.multi, ship: p.ship, weapon: p.weapon.id, map: g.map.id, kills: g.kills, ms: (performance.now() - t0) / 120, heal: g.map.heal.length };
    });
    assert.equal(mt.lv, 100); assert.equal(mt.auto, 1); assert.equal(mt.multi, 101, '弾数に上限が残っている');
    assert.deepEqual([mt.ship, mt.weapon, mt.map, mt.heal], ['omega', 'omegacannon', 'sanctum', 1]);
    assert.ok(mt.kills >= 30, 'Lv100で敵を倒せない');
    console.log(`  maxtune frame ≈ ${mt.ms.toFixed(1)}ms`);
    // 通常版の対戦ではマキシマムチューンと最強アイテムは無効
    await page.evaluate(() => { const t = window.__NEON_TEST__; t.manual(false); t.game.paused = false; document.getElementById('levelUp').hidden = true; });
    await page.locator('#btnPause').click(); await page.locator('#quit').click();
    await page.locator('#aiVersus').click();
    await page.waitForTimeout(300);
    const dv = await page.evaluate(() => { const p = window.__NEON_TEST__.game.local; return { dmg: p.ups.dmg || 0, ship: p.ship, weapon: p.weapon.id }; });
    assert.deepEqual(dv, { dmg: 0, ship: 'vanguard', weapon: 'blaster' });
    assert.deepEqual(page.errors, [], '5.0でエラー');

    // --- 5.0: インフィニティ版（全部無料・データ別） ---
    const inf = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    pages.push(inf); inf.errors = [];
    inf.on('pageerror', e => inf.errors.push(e.message));
    inf.on('console', m => { if (m.type() === 'error' && !/net::ERR_|Failed to load resource: net/.test(m.text())) inf.errors.push(m.text()); });
    await inf.goto(URL.replace('/?', '/infinity/?')); await inf.locator('#menu').waitFor({ state: 'visible' });
    assert.match(await inf.title(), /∞/);
    let ip = await inf.evaluate(() => window.__NEON_TEST__.profile());
    assert.equal(ip.coins, 0, 'インフィニティのデータが通常版と混ざっている');
    assert.deepEqual(ip.owned.sort(), ['blaster', 'grid', 'vanguard']);
    await inf.locator('#hangarBtn').click();
    await inf.locator('#hangar .tab[data-tab="special"]').click();
    assert.match(await inf.locator('#hangarList .shop-item', { hasText: 'オメガパック' }).textContent(), /◎0/);
    await inf.locator('#hangarList .shop-item', { hasText: 'オメガパック' }).locator('button').click();
    await inf.locator('#hangar .tab[data-tab="perks"]').click();
    for (let k = 0; k < 5; k++) await inf.locator('#hangarList .shop-item').first().locator('button').click();
    ip = await inf.evaluate(() => window.__NEON_TEST__.profile());
    assert.ok(ip.owned.includes('omega') && ip.perks.hp === 5 && ip.coins === 0, '無料で買えない');
    const keys = await inf.evaluate(() => Object.keys(localStorage));
    assert.ok(keys.some(k => k.startsWith('neonx.')), 'インフィニティの保存先');
    // 通常版のデータは変わっていない
    assert.equal((await page.evaluate(() => window.__NEON_TEST__.profile())).owned.includes('maxtune'), true);
    assert.equal(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('neon.')).length > 0), true);
    // インフィニティの対戦はマキシマムチューン有効
    await inf.locator('.back:visible').click();
    await inf.locator('#aiVersus').click();
    await inf.waitForTimeout(300);
    assert.equal(await inf.evaluate(() => window.__NEON_TEST__.game.local.ups.dmg), 100);
    assert.equal(await inf.locator('#editionLink').getAttribute('href'), '../');
    // 5.1: 移動速度固定・レベルアップ無効（デフォルトOFF）
    assert.deepEqual(await inf.evaluate(() => { const st = window.__NEON_TEST__.game.settings; return [st.fixedSpeed, st.noLevelUp]; }), [false, false]);
    await inf.evaluate(() => window.__NEON_TEST__.game.stop());
    await inf.goto(URL.replace('/?', '/infinity/?')); await inf.locator('#menu').waitFor({ state: 'visible' });
    await inf.locator('#settingsBtn').click();
    await inf.locator('#setFixedSpeed').click(); await inf.locator('#setNoLevelUp').click();
    assert.equal(await inf.locator('#setFixedSpeed').getAttribute('aria-checked'), 'true');
    await inf.locator('#closeSettings').click();
    await inf.locator('#survival').click();
    await inf.locator('#hud').waitFor({ state: 'visible' });
    const fs = await inf.evaluate(() => {
      const t = window.__NEON_TEST__, g = t.game, p = g.local;
      t.manual(true); t.clearEnemies(); p.x = 1400; p.y = 900; p.vx = p.vy = 0;
      g.input.mx = 1; g.input.my = 0;
      for (let i = 0; i < 60; i++) g.update(1 / 60);
      g.input.mx = 0;
      const lv = p.level; t.gainXp(100000);
      return { v: Math.hypot(p.vx, p.vy), lv, lv2: p.level, ups: p.ups.dmg, choosing: g.choosing };
    });
    assert.ok(Math.abs(fs.v - 325) < 5, `移動速度が固定されない ${fs.v}`);
    assert.equal(fs.lv2, fs.lv, 'レベルアップ無効が効かない');
    assert.ok(!fs.choosing, 'レベルアップ画面が出た');
    assert.equal(fs.ups, 100, 'マキシマムチューンは維持');
    // 5.2.1: 古いページを開いても最新版へ自動で切り替わる
    await inf.route('**/version.json*', r => r.fulfill({ contentType: 'application/json', body: '{"version":"9.9.9"}' }));
    await inf.goto(URL.replace('/?', '/infinity/?'));
    await inf.waitForURL(/[?&]v=9\.9\.9/, { timeout: 5000 });
    await inf.waitForTimeout(800);
    assert.match(inf.url(), /v=9\.9\.9/); // 2回目はリロードしない（無限ループ防止）
    await inf.unroute('**/version.json*');
    // 5.2: インフィニティ専用ボス
    await inf.evaluate(() => { const t = window.__NEON_TEST__; t.manual(false); t.game.stop(); });
    await inf.goto(URL.replace('/?', '/infinity/?')); await inf.locator('#menu').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#infRaid').isVisible(), false, '通常版に∞ボスのボタンが出ている');
    await inf.locator('#infRaid').click();
    await inf.locator('#hud').waitFor({ state: 'visible' });
    assert.equal(await inf.locator('#modeName').textContent(), '∞ INFINITE RAID');
    const ib = await inf.evaluate(() => {
      const t = window.__NEON_TEST__, g = t.game, p = g.local;
      t.manual(true);
      for (let i = 0; i < 200 && !g.boss; i++) g.update(1 / 60);
      const b = g.boss;
      const r = { name: b?.name, inf: b?.inf, hp: b?.hp, shield: b?.shieldT > 0, dodge: p.st.dodge };
      // 登場直後は無敵
      g.damageEnemy(b, 1, p.id); r.hpAfterShield = b.hp;
      // 真ダメージは回避100%でも当たる
      g.godMode = false; p.inv = 999; p.shield = 50; const hp0 = p.hp;
      g.hurtPlayer(p, 0, b.x, b.y, 0.06); r.trueHit = hp0 - p.hp; r.expect = p.maxHp * 0.06;
      g.godMode = true;
      // ビームとブラックホール
      b.shieldT = 0; b.cd = 0; b.pat = ['beam']; b.patI = 0; g.updateBoss(b, p, 1 / 60, 1, 0, 300); r.beam = !!b.beam;
      b.cd = 0; b.pat = ['blackhole']; b.patI = 0; g.updateBoss(b, p, 1 / 60, 1, 0, 300); r.hole = b.hole > 0;
      r.truBullets = g.ebullets.filter(x => x.tru).length;
      // フェーズ移行
      b.hp = b.maxHp * 0.6; g.updateBoss(b, p, 1 / 60, 1, 0, 300); r.phase = b.phase; r.phaseShield = b.shieldT > 0;
      g.render();
      // 適応進化：60秒以内の一撃では倒れず最大HPが増える
      b.shieldT = 0; const mx0 = b.maxHp; g.damageEnemy(b, b.hp * 10, p.id); r.evolved = b.hp > 0 && b.maxHp > mx0;
      // 回復封印
      g.update(1 / 60); r.sealed = g.infActive; p.hp = p.maxHp / 2; const h1 = p.hp; g.update(1 / 60); r.healed = p.hp > h1;
      // 真ダメージ死では復活しない
      g.godMode = false; p.revives = 5; p.tinv = 0; p.hp = 1; g.hurtPlayer(p, 0, b.x, b.y, 0.1); r.dead = !p.alive; r.revLeft = p.revives;
      p.alive = true; p.hp = p.maxHp; g.godMode = true;
      b.shieldT = 0; b.born = g.time - 61; g.damageEnemy(b, 1e300, p.id);
      return r;
    });
    assert.equal(ib.name, '∞ INFINITY CORE'); assert.ok(ib.inf);
    assert.ok(ib.hp >= 5000 && ib.hp > 1e9, 'HPが火力に合っていない');
    assert.ok(ib.shield && ib.hpAfterShield === ib.hp, '登場時の無敵');
    assert.ok(ib.dodge >= 1, 'Lv100で回避100%のはず');
    assert.ok(Math.abs(ib.trueHit - ib.expect) < 1, `真ダメージが通らない ${ib.trueHit}`);
    assert.ok(ib.beam && ib.hole && ib.truBullets > 0, 'ボスの攻撃');
    assert.equal(ib.phase, 2); assert.ok(ib.phaseShield);
    assert.ok(ib.evolved, '適応進化'); assert.ok(ib.sealed && !ib.healed, '回復封印'); assert.ok(ib.dead && ib.revLeft === 5, '真ダメージで復活しない');
    await inf.locator('#over').waitFor({ state: 'visible' });
    assert.equal(await inf.locator('#overTitle').textContent(), 'INFINITY CLEARED');
    assert.ok((await inf.evaluate(() => window.__NEON_TEST__.profile())).ach.infinity, '∞実績');
    // ∞インフィニティチューン（無料で購入→全強化∞）
    await inf.locator('#toMenu').click();
    await inf.locator('#hangarBtn').click();
    await inf.locator('#hangar .tab[data-tab="special"]').click();
    await inf.locator('#hangarList .shop-item', { hasText: 'インフィニティチューン' }).locator('button').click();
    assert.ok((await inf.evaluate(() => window.__NEON_TEST__.profile())).sel.infTune, '∞チューンON');
    await inf.locator('.back:visible').click();
    await inf.locator('#survival').click();
    await inf.locator('#hud').waitFor({ state: 'visible' });
    const it = await inf.evaluate(() => {
      const t = window.__NEON_TEST__, g = t.game, p = g.local;
      t.manual(true); t.clearEnemies();
      for (let i = 0; i < 10; i++) t.addEnemy('tank', p.x + Math.cos(i) * 300, p.y + Math.sin(i) * 300);
      for (let i = 0; i < 60; i++) { g.paused = false; p.fireCd = 0; g.fire(p); g.update(1 / 60); g.render(); }
      return { dmg: p.st.dmg, hp: p.maxHp, dodge: p.st.dodge, lv: p.ups.dmg, kills: g.kills, ok: Number.isFinite(p.hp) && p.alive };
    });
    assert.ok(it.dmg >= 1e250 && it.hp >= 1e250 && it.dodge >= 1 && it.lv === 100 && it.kills >= 10 && it.ok, JSON.stringify(it));
    await inf.evaluate(() => { const t = window.__NEON_TEST__; t.manual(false); t.game.paused = false; document.getElementById('levelUp').hidden = true; });
    await inf.locator('#btnPause').click(); await inf.locator('#quit').click();
    // ∞コアブレイカー
    await inf.locator('#hangarBtn').click();
    await inf.locator('#hangar .tab[data-tab="special"]').click();
    await inf.locator('#hangarList .shop-item', { hasText: 'コアブレイカー' }).locator('button').click();
    await inf.locator('.back:visible').click();
    await inf.locator('#infRaid').click();
    await inf.locator('#hud').waitFor({ state: 'visible' });
    const br = await inf.evaluate(() => {
      const t = window.__NEON_TEST__, g = t.game, p = g.local;
      t.manual(true);
      for (let i = 0; i < 200 && !g.boss; i++) { g.paused = false; g.update(1 / 60); }
      const b = g.boss, r = { breaker: p.breaker, minTime: b.minTime };
      b.shieldT = 2; g.damageEnemy(b, 1, p.id); r.pierceShield = b.dpsAcc > 0;
      g.godMode = false; p.maxHp = p.hp = 1000; p.tinv = 0; g.hurtPlayer(p, 0, b.x, b.y, 0.1); r.taken = 1000 - p.hp; g.godMode = true;
      p.x = b.x + 500; p.y = b.y; b.hole = 2; g.infBossFx(b, 0.1); r.pulled = p.x < b.x + 499;
      return r;
    });
    assert.deepEqual(br, { breaker: true, minTime: 20, pierceShield: true, taken: 50, pulled: false });
    await inf.evaluate(() => { const t = window.__NEON_TEST__; t.manual(false); t.game.paused = false; document.getElementById('levelUp').hidden = true; });
    await inf.locator('#btnPause').click(); await inf.locator('#quit').click();
    // 通常版の設定には影響しない
    assert.deepEqual(await page.evaluate(() => { const st = window.__NEON_TEST__.game.settings; return [!!st.fixedSpeed, !!st.noLevelUp]; }), [false, false]);
    assert.deepEqual(inf.errors, [], 'インフィニティでエラー');
    console.log('browser smoke: OK');
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
