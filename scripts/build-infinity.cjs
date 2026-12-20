// インフィニティ版のページ（infinity/index.html）を通常版の index.html から生成する
// コードは共通で、<html data-edition="infinity"> の印だけが違う
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
html = html
  .replace('<html lang="ja">', '<html lang="ja" data-edition="infinity">')
  .replace('<title>TANUPIO: NEON ARENA</title>', '<title>TANUPIO: NEON ARENA ∞ INFINITY</title>')
  .replace(/href="style\.css/g, 'href="../style.css')
  .replace(/src="js\//g, 'src="../js/')
  .replace("fetch('version.json", "fetch('../version.json");
if (!html.includes('data-edition="infinity"') || !html.includes('../js/main.js')) throw new Error('infinity build failed');
fs.mkdirSync(path.join(root, 'infinity'), { recursive: true });
// コメントは doctype の後ろに置く（前に置くと互換モードになる）
html = html.replace('<!doctype html>\n', '<!doctype html>\n<!-- 自動生成: node scripts/build-infinity.cjs（直接編集しない） -->\n');
fs.writeFileSync(path.join(root, 'infinity', 'index.html'), html);
console.log('infinity/index.html: OK');
