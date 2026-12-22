// 6.0 の一人用コンテンツのテスト（静的サーバー :4173 が必要）
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const BASE = process.env.GAME_BASE || 'http://127.0.0.1:4173/';

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const open = async (path = '') => {
    const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
    page.errors = [];
    page.on('pageerror', e => page.errors.push(e.message + '\n' + e.stack));
    await page.goto(BASE + path + '?test=1'); await page.locator('#menu').waitFor();
    await page.evaluate(() => {
      const t = window.__NEON_TEST__;
      t.manual(true);
      // 画面を操作しながら進める。until が真になるまで回す
      window.run = (sec, each, until) => {
        const g = t.game;
        for (let i = 0; i < sec * 60; i++) {
          const lv = document.getElementById('levelUp'); if (!lv.hidden) document.querySelector('#choices button').click();
          each?.(g, i); g.update(1 / 60); if (i % 20 === 0) g.render();
          if (until?.(g)) return i / 60;
        }
        return -1;
      };
    });
    return page;
  };
  try {
    const parts = {
      // --- 迷宮を最後まで進む ---
      async rogue() {
        const p = await open();
        // 店・休憩・イベントを必ず通るよう、敵を倒しながら最後まで
        for (let k = 0; k < 4; k++) {
          await p.evaluate(() => window.__NEON_TEST__.game.stop());
          await p.evaluate(() => { document.getElementById('menu').hidden = false; document.getElementById('over').hidden = true; document.getElementById('rogue').click(); });
          const r = await p.evaluate(k => {
            const t = window.__NEON_TEST__, g = t.game, seen = {}, bad = [];
            for (let s = 0; s < 400 && !g.over; s++) {
              const view = document.getElementById('rogueView');
              if (!view.hidden) {
                if (!g.paused) bad.push('開いている間に止まっていない');
                const rg = g.rogue; seen[rg.phase] = (seen[rg.phase] || 0) + 1;
                const b = [...document.querySelectorAll('#rogueChoices button:not(:disabled)')];
                if (!b.length) { bad.push('選べない ' + rg.phase); break; }
                b[(s + k) % b.length].click();
                continue;
              }
              g.rogue.type && (seen[g.rogue.type] = (seen[g.rogue.type] || 0) + 1);
              const done = window.run(60, (g, i) => { if (i % 6 === 0) for (const e of [...g.enemies]) if (!e.locked) g.damageEnemy(e, e.boss ? e.maxHp / 20 : 1e9, 'local'); }, g => g.over || !view.hidden);
              if (done < 0) { bad.push(`戦闘が終わらない ${g.rogue.type} ${g.rogueFloor}`); break; }
            }
            return { bad, seen, over: g.over, win: g.result?.win, floors: g.rogue.path.length, relics: g.rogue.relics.length, st: Object.values(g.local.st).every(v => typeof v !== 'number' || Number.isFinite(v)) };
          }, k);
          assert.deepEqual(r.bad, []); assert.equal(r.win, true); assert.equal(r.floors, 12); assert.ok(r.relics >= 1 && r.st, JSON.stringify(r));
          if (k === 0) console.log('  rogue:', JSON.stringify(r.seen));
          await p.waitForTimeout(800);
        }
        // 途中保存 → 再開
        await p.locator('#toMenu').click(); await p.locator('#rogue').click();
        await p.locator('#rogueView').waitFor();
        await p.screenshot({ path: process.env.SHOT_DIR ? process.env.SHOT_DIR + '/rogue.png' : undefined });
        await p.keyboard.press('Digit1');
        await p.evaluate(() => { window.run(1); window.__NEON_TEST__.game.rogue.gold = 77; window.__NEON_TEST__.saveNow(); });
        await p.locator('#btnPause').click(); await p.locator('#quit').click(); await p.locator('#resumeRun').click();
        assert.deepEqual(await p.evaluate(() => { const g = window.__NEON_TEST__.game; return [g.mode, g.rogue.gold, g.rogue.phase, g.paused]; }), ['rogue', 77, 'fight', false]);
        // 設定を閉じてもマップ表示中は止まったまま
        await p.evaluate(() => window.__NEON_TEST__.game.rogueShow('map'));
        await p.evaluate(() => { document.getElementById('btnSettings').click(); document.getElementById('closeSettings').click(); });
        assert.equal(await p.evaluate(() => window.__NEON_TEST__.game.paused), true);
        await p.locator('#rogueQuit').click(); await p.locator('#menu').waitFor();
        // 公平な条件：最強装備・マキシマムチューンは無効
        await p.evaluate(() => window.__NEON_TEST__.setProfile({ owned: ['omega', 'omegacannon', 'maxtune'], sel: { ship: 'omega', weapon: 'omegacannon', maxTune: true }, perks: { hp: 50 } }));
        await p.locator('#rogue').click();
        assert.deepEqual(await p.evaluate(() => { const l = window.__NEON_TEST__.game.local; return [l.maxHp, l.weapon.id, l.ups.dmg || 0]; }), [100, 'blaster', 0]);
        return p;
      },
      // --- 必殺技と合体進化 ---
      async skills() {
        const p = await open();
        for (const ship of ['vanguard', 'striker', 'titan', 'phantom', 'omega']) {
          await p.evaluate(s => { const t = window.__NEON_TEST__; t.setProfile({ owned: [s], sel: { ship: s, weapon: 'blaster', map: 'grid' } }); t.game.stop(); document.getElementById('survival').click(); }, ship);
          const r = await p.evaluate(() => {
            const t = window.__NEON_TEST__, g = t.game, me = g.local;
            window.run(0.2); t.clearEnemies();
            const id = t.addEnemy('tank', me.x + 200, me.y); g.enemies.find(e => e.id === id).hp = 1e6; g.enemies.find(e => e.id === id).maxHp = 1e6;
            g.input.ax = me.x + 300; g.input.ay = me.y; g.input.firing = true;
            g.enemyShot(me.x + 100, me.y, 0, 10, 5);
            g.input.skill = true; window.run(0.4, g => { g.input.ax = me.x + 300; g.input.ay = me.y; });
            const e = g.enemies.find(e => e.id === id);
            const out = { sk: me.skId, cd: me.skillCd > 5, dealt: 1e6 - e.hp, slow: g.slowWorldT, bullets: g.bullets.length, eb: g.ebullets.length, again: g.useSkill(me) };
            g.input.firing = false; window.run(7); return { ...out, ended: !(me.skT > 0) };
          });
          assert.ok(r.cd && r.dealt > 0 && !r.again && r.ended, ship + JSON.stringify(r));
          if (ship === 'striker') assert.ok(r.slow > 3); if (ship === 'titan') assert.equal(r.eb, 0);
        }
        const ev = await p.evaluate(() => {
          const t = window.__NEON_TEST__, bad = [];
          for (const v of t.evolutions()) {
            const g = t.game; g.stop(); document.getElementById('survival').click(); window.run(0.1); t.clearEnemies();
            const me = g.local;
            if (g.evolutionsFor(me).length) bad.push(v.id + ' 先に出た');
            for (const id of v.need) { if (!t.upgradeIds().includes(id)) bad.push('存在しない強化 ' + id); t.applyUpgradeId(id); }
            const c = g.choicesFor(me, 3);
            if (c[0]?.id !== v.id) { bad.push(v.id + ' が候補に出ない'); continue; }
            g.applyUpgradeTo(me, c[0]);
            if (g.evolutionsFor(me).some(x => x.id === v.id)) bad.push(v.id + ' が二重に出る');
            for (let k = 0; k < 14; k++) t.addEnemy(k % 2 ? 'chaser' : 'tank', me.x + Math.cos(k) * 160, me.y + Math.sin(k) * 160);
            g.input.firing = true; me.novaCd = 0; g.input.nova = true; me.shield = 1;
            window.run(6, (g, i) => { if (i % 60 === 0) { me.dashCd = 0; g.input.dash = true; g.input.mx = 1; g.input.ax = me.x + 100; } });
            g.input.mx = 0; g.input.firing = false;
            if (!g.kills) bad.push(v.id + ' で敵を倒せない');
            if (!Number.isFinite(me.hp) || !Number.isFinite(g.score)) bad.push(v.id + ' 数値が壊れた');
          }
          return bad;
        });
        assert.deepEqual(ev, []);
        return p;
      },
      // --- 新ボス3体 ---
      async bosses() {
        const p = await open();
        const r = await p.evaluate(() => {
          const t = window.__NEON_TEST__, g = t.game, out = {};
          const start = kind => {
            g.stop(); document.getElementById('bossRush').click(); t.clearEnemies(); g.rushDelay = 1e9;
            const def = t.gimmick(kind); g.spawnBoss({ ...def, hp: 5000 }); g.boss.x = g.local.x + 400; g.boss.y = g.local.y; return g.boss;
          };
          let b = start('parts'); window.run(0.2);
          const n = g.children(b).length, h0 = b.hp; g.damageEnemy(b, 500, 'local'); const guarded = b.hp === h0;
          for (const c of g.children(b)) g.damageEnemy(c, 1e6, 'local'); window.run(0.1);
          const chip = h0 - b.hp, h1 = b.hp; g.damageEnemy(b, 100, 'local'); const vuln = h1 - b.hp; window.run(10);
          out.parts = { n, guarded, chip, vuln, regen: g.children(b).length };
          g.damageEnemy(b, 1e9, 'local'); const immune = b.hp > 0;
          for (const c of g.children(b)) g.damageEnemy(c, 1e6, 'local'); window.run(0.1); g.damageEnemy(b, 1e9, 'local'); window.run(0.2);
          out.parts.immune = immune; out.parts.dead = !g.boss && !g.enemies.some(e => e.type === 'turret');
          b = start('gemini'); window.run(0.2); g.damageEnemy(b, 2000, 'local'); window.run(0.1);
          const two = g.children(b).length, locked = b.locked, hp1 = b.hp; window.run(16); const healed = b.hp > hp1 && !b.locked && !g.children(b).length;
          g.damageEnemy(b, b.hp - 1000, 'local'); window.run(0.1); const two2 = g.children(b).length;
          for (const c of g.children(b)) g.damageEnemy(c, 1e9, 'local'); window.run(0.1); const h2 = b.hp; g.damageEnemy(b, 10, 'local');
          out.gemini = { two, locked, healed, two2, dbl: Math.round(h2 - b.hp) };
          b = start('terra'); const o0 = g.map.obstacles.length, z0 = g.map.hazards.length; window.run(9);
          const o1 = g.map.obstacles.length, z1 = g.map.hazards.length; g.damageEnemy(b, 1e9, 'local'); window.run(0.2);
          out.terra = { walls: o1 > o0, lava: z1 > z0, back: g.map.obstacles.length === o0 && g.map.hazards.length === z0, clean: t.mapsClean() };
          return out;
        });
        assert.deepEqual(r, { parts: { n: 6, guarded: true, chip: 600, vuln: 150, regen: 6, immune: true, dead: true }, gemini: { two: 2, locked: true, healed: true, two2: 2, dbl: 20 }, terra: { walls: true, lava: true, back: true, clean: true } });
        return p;
      },
      // --- 第2章・チュートリアル・3v3 ---
      async modes() {
        const p = await open();
        for (let i = 8; i < 13; i++) {
          await p.evaluate(() => { window.__NEON_TEST__.game.stop(); document.getElementById('over').hidden = true; });
          await p.evaluate(() => document.getElementById('story').click());
          await p.locator('#stageList button').nth(i).click();
          await p.locator('#talk').waitFor(); assert.equal(await p.evaluate(() => window.__NEON_TEST__.game.paused), true);
          for (let k = 0; k < 3; k++) await p.locator('#talkNext').click();
          await p.locator('#talk').waitFor({ state: 'hidden' });
          const t = await p.evaluate(() => { window.__NEON_TEST__.setKills(999); return window.run(120, (g, i) => { if (i % 5 === 0) for (const e of [...g.enemies]) if (!e.locked) g.damageEnemy(e, e.boss ? e.maxHp / 30 : 1e9, 'local'); }, g => g.over); });
          assert.ok(t > 0, 'STAGE ' + (i + 1) + ' が終わらない');
          await p.locator('#talk').waitFor(); await p.locator('#talkSkip').click(); await p.locator('#over').waitFor();
          assert.match(await p.locator('#overTitle').textContent(), /STAGE CLEAR/);
        }
        assert.ok((await p.evaluate(() => window.__NEON_TEST__.profile())).ach.story2);
        await p.locator('#toMenu').click();
        // チュートリアル
        await p.locator('#tutorialBtn').click(); await p.evaluate(() => { window.run(0.1); }); await p.locator('#tutBox').waitFor();
        const steps = await p.evaluate(() => {
          const g = window.__NEON_TEST__.game, me = g.local, seen = [];
          window.run(90, (g, i) => {
            const s = document.getElementById('tutStep').textContent; if (seen.at(-1) !== s) seen.push(s);
            g.input.mx = Math.sin(i / 40); const e = g.enemies[0]; if (e) { g.input.ax = e.x; g.input.ay = e.y; } g.input.firing = true;
            if (i % 60 === 0 && g.tut.i >= 2) g.input.dash = true; if (i % 60 === 30 && g.tut.i >= 3) g.input.nova = true; if (i % 60 === 45 && g.tut.i >= 4) g.input.skill = true;
          }, g => g.over);
          g.input.mx = 0; g.input.firing = false; return { seen, win: g.result?.win, last: g.tut.i };
        });
        assert.ok(steps.win && steps.seen.length === 7, JSON.stringify(steps));
        await p.locator('#over').waitFor(); await p.locator('#toMenu').click();
        assert.equal(await p.locator('#tutorialBtn').isVisible(), false, '終わった訓練のボタンが残る');
        // 3v3：味方には当たらず、チームごとに得点が入る
        await p.locator('#aiTeam').click();
        const tm = await p.evaluate(() => {
          const t = window.__NEON_TEST__, g = t.game, me = g.local, ally = g.players[1], foe = g.players.find(q => q.team === 1);
          const same = g.sameSide(me, ally), foes = g.foesOf(me).length;
          window.run(3); const h = ally.hp; ally.inv = 0;
          g.bullets = [{ x: ally.x, y: ally.y, vx: 1, vy: 0, dmg: 50, r: 9, owner: 'local', life: 1, hitIds: [], pierce: 0, color: '#fff' }]; g.updateBullets(0.001); const safe = ally.hp === h;
          for (const q of g.foesOf(me)) { q.hp = 0; q.alive = false; } g.checkRound(); const s1 = { ...g.duel.scores };
          return { same, foes, safe, s1, n: g.players.length, colors: new Set(g.players.map(q => q.color)).size };
        });
        assert.deepEqual(tm, { same: true, foes: 3, safe: true, s1: { t0: 1, t1: 0 }, n: 6, colors: 2 });
        // 自動で最後まで
        await p.waitForTimeout(1300);
        for (let k = 0; k < 2; k++) { await p.evaluate(() => { const g = window.__NEON_TEST__.game; g.duel.pause = 0; for (const q of g.foesOf(g.local)) { q.hp = 0; q.alive = false; } g.checkRound(); }); await p.waitForTimeout(1300); }
        assert.match(await p.locator('#overTitle').textContent(), /VICTORY/);
        assert.ok((await p.evaluate(() => window.__NEON_TEST__.profile())).ach.team);
        return p;
      },
      // --- ∞ TOWER ---
      async tower() {
        const p = await open('infinity/');
        await p.locator('#infTower').click();
        const r = await p.evaluate(() => {
          const t = window.__NEON_TEST__, g = t.game, names = [];
          for (let f = 0; f < 5; f++) {
            window.run(10, null, g => g.boss); names.push([g.boss.name, g.boss.kind || '', +(g.boss.truAdd || 0).toFixed(3)]);
            g.boss.minTime = 0; g.boss.shieldT = 0;
            const s = window.run(60, (g, i) => { if (i % 5 === 0 && g.boss) for (const e of [...g.enemies]) if (!e.locked) g.damageEnemy(e, e.boss ? e.maxHp / 20 : e.maxHp * 2, 'local'); }, g => g.towerFloor > f);
            if (s < 0) return { stuck: f, names };
          }
          g.godMode = false; g.local.hp = 0; g.local.alive = false; g.checkEnd(); return { names, floor: g.towerFloor, res: g.result.towerFloor };
        });
        assert.equal(r.floor, 5, JSON.stringify(r)); assert.equal(r.res, 5);
        assert.deepEqual(r.names.map(n => n[1]), ['', 'parts', 'terra', 'gemini', '']);
        await p.locator('#over').waitFor(); await p.locator('#toMenu').click();
        assert.match(await p.locator('#best').textContent(), /TOWER 5F/);
        assert.ok((await p.evaluate(() => window.__NEON_TEST__.profile())).ach.tower5);
        return p;
      },
    };
    const only = process.argv.slice(2);
    await Promise.all(Object.entries(parts).filter(([k]) => !only.length || only.includes(k)).map(async ([k, fn]) => {
      const p = await fn(); assert.deepEqual(p.errors, [], k + ' でエラー'); await p.close(); console.log(`  v6 ${k}: OK`);
    }));
    console.log('v6 solo: OK');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
