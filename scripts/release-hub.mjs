// 校務盤の release.json を書く：node scripts/release-hub.mjs <コミット番号>。main に入った後、検査を通ってから GitHub の自動処理が動かす
import fs from 'node:fs';
import crypto from 'node:crypto';
const ver = process.argv[2], dir = new URL('../apps/homeroom-hub/', import.meta.url);
if (!/^[0-9a-f]{40}$/.test(ver || '')) throw new Error('コミット番号（40字）を渡してください');
const files = Object.fromEntries(['server.js', 'Index.html', 'Clock.html', 'Group.html'].map(n => [n, crypto.createHash('sha256').update(fs.readFileSync(new URL('dist/auto/' + n, dir))).digest('hex')]));
const rel = { note: '学校の校務盤が使う版。GitHub の自動処理が書く（直接直さない）', ver, at: new Date().toISOString(), files };
fs.writeFileSync(process.argv[3] || new URL('release.json', dir), JSON.stringify(rel, null, 1) + '\n');
