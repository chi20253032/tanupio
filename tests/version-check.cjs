// バージョン番号のずれ検査（ずれると自動更新が働かない／無限リロードの原因になる）
const fs = require('node:fs');
const assert = require('node:assert/strict');
const v = require('../package.json').version;
const html = fs.readFileSync('index.html', 'utf8');
assert.equal(JSON.parse(fs.readFileSync('version.json', 'utf8')).version, v, 'version.json');
assert.ok(html.includes(`var PAGE_VERSION = '${v}'`), 'index.html PAGE_VERSION');
assert.ok(html.includes(`>v${v}<`), 'index.html 表示バージョン');
for (const f of ['index.html', ...fs.readdirSync('js').map(n => 'js/' + n)]) {
  for (const m of fs.readFileSync(f, 'utf8').matchAll(/\?v=([\d.]+)/g)) assert.equal(m[1], v, `${f} の ?v=${m[1]}`);
}
console.log('version check: OK');
