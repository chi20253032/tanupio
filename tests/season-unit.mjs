// 季節イベントの日付判定（日本時間）
import assert from 'node:assert/strict';
import { activeSeason, nextSeason } from '../js/data.js';
const jst = (m, d, h = 12) => Date.UTC(2026, m - 1, d, h - 9);
assert.equal(activeSeason(jst(1, 1))?.id, 'newyear');
assert.equal(activeSeason(jst(2, 3))?.id, 'setsubun');
assert.equal(activeSeason(jst(3, 3))?.id, 'hinamatsuri');
assert.equal(activeSeason(jst(5, 5))?.id, 'kodomo');
assert.equal(activeSeason(jst(7, 7))?.id, 'tanabata');
assert.equal(activeSeason(jst(8, 15))?.id, 'obon');
assert.equal(activeSeason(jst(10, 31))?.id, 'halloween');
assert.equal(activeSeason(jst(12, 24))?.id, 'christmas');
assert.equal(activeSeason(jst(12, 3)), null);
// UTC 10/31 15:30 は JST 11/1 0:30 → 終了
assert.equal(activeSeason(Date.UTC(2026, 9, 31, 15, 30)), null);
// UTC 12/31 15:30 は JST 1/1 → お正月
assert.equal(activeSeason(Date.UTC(2026, 11, 31, 15, 30))?.id, 'newyear');
assert.equal(nextSeason(jst(12, 3)).id, 'christmas');
assert.equal(nextSeason(jst(12, 28)).id, 'year-end');
assert.equal(activeSeason(jst(12, 31))?.id, 'year-end');
// UTC 12/30 15:30 は JST 12/31 → 年越し
assert.equal(activeSeason(Date.UTC(2026, 11, 30, 15, 30))?.id, 'year-end');
console.log('season unit: OK');
