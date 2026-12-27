// 更新盤の判定・台帳・一覧を作る道具の試験：node --test apps/update-board/tests/core.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { collect, title } from '../scripts/updates.mjs';
const read = p => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const mod = { exports: {} }; new Function('module', read('../src/core.js'))(mod); const Core = mod.exports, L = JSON.parse(read('../src/ledger.json'));
const app = (id, at, s, more = {}) => ({ id, name: id, at, v: s.map((x, i) => ({ sha: String(i), t: '', s: x })), now: {}, ...more });

test('線：番号の範囲が重なれば合う。片方だけ貼ると外れる時は、先に知らせる', () => {
  const hub = (at, ...s) => app('hub', at, s.map(x => ({ hw: x }))), hw = (at, ...s) => app('hw', at, s.map(x => ({ hub: x })));
  assert.equal(Core.link(hub(0, [1, 1]), hw(0, [1, 1])).st, 'ok');
  assert.equal(Core.link(hub(null, [1, 1]), hw(0, [1, 1])).st, 'none');
  assert.equal(Core.link(hub(-1, [1, 1]), hw(0, [1, 1])).st, 'none'); // 一覧に無いほど古い版は、番号が分からない
  assert.equal(Core.link(hub(0, [1, 1]), hw(-1, [2, 2])).st, 'none');
  assert.equal(Core.link({ ...hub(-1, [1, 1]), auto: true, now: { hw: [1, 1] } }, hw(0, [1, 1])).st, 'ok');
  const cut = Core.link(hub(0, [1, 1], [2, 2]), hw(0, [2, 2])); assert.equal(cut.st, 'cut'); assert.equal(cut.fix.id, 'hub');
  assert.equal(Core.link(hub(0, [1, 1]), hw(0, [2, 2])).fix, null); // 直す更新がまだ無い
  assert.equal(Core.link(hub(0, [1, 1], [2, 2]), hw(0, [1, 1], [2, 2])).st, 'soon');
  // 古い形も受け取れる側があるなら、そちらを先に貼る
  const s = Core.link(hub(0, [1, 1], [1, 2]), hw(0, [1, 1], [2, 2])); assert.equal(s.st, 'soon'); assert.equal(s.fix.id, 'hub');
  assert.equal(Core.link(hub(1, [1, 1], [1, 2]), hw(0, [1, 1], [2, 2])).st, 'ok');
});
test('自動更新のアプリは、貼った版ではなく、いまの版の番号で見る', () => {
  const hub = app('hub', 0, [{ hw: [1, 1] }], { auto: true, now: { hw: [2, 2] } }), hw = app('hw', 0, [{ hub: [1, 1] }, { hub: [2, 2] }]);
  const r = Core.link(hub, hw); assert.equal(r.st, 'cut'); assert.equal(r.fix.id, 'hw');
});
test('次に貼る：切れた線 → 続けて貼る組 → 溜まった物 → 不明 の順。全部済めば無し', () => {
  const pairs = [['hub', 'hw'], ['hub', 'note']], a = [app('hub', 0, [{ hw: [1, 1] }]), app('hw', 0, [{ hub: [2, 2] }, {}]), app('note', 0, [{}, {}, {}]), app('css', null, [{}])];
  assert.equal(Core.next(a, pairs).a.id, 'hw'); a[1].at = 1; assert.equal(Core.next(a, pairs).a.id, 'note'); a[2].at = 2; assert.equal(Core.next(a, pairs).a.id, 'css'); a[3].at = 0; assert.equal(Core.next(a, pairs), null);
});
test('記録：一覧に無い古い版は、全部が未反映。更新を読めない時は何も言わない', () => {
  const v = [{ sha: 'x' }, { sha: 'y' }], get = (rec, d = { apps: { hw: { v } } }) => Core.merge(L, d, rec).find(a => a.id === 'hw');
  assert.equal(get({}).at, null); assert.equal(Core.left(get({ hw: 'x' })), 1); assert.equal(Core.left(get({ hw: 'zz' })), 2); assert.equal(Core.due(get({ hw: 'x' }, null)), false);
  const s = 'a'.repeat(40); assert.deepEqual(Core.read(`hw ${s}\nzzz ${s}\nhub だめ\n<b>`, L), { hw: s });
});
test('台帳：置き場が重ならず、このリポジトリの貼る物とアイコンが実際にある', () => {
  assert.equal(new Set(L.apps.map(a => a.cell.join())).size, L.apps.length); assert.ok(L.apps.every(a => a.cell[0] >= 0 && a.cell[0] < 3));
  const root = new URL('../../../', import.meta.url);
  for (const a of L.apps.filter(a => a.repo === 'homeroom-tools')) for (const p of [...a.paths, ...(a.links ? [a.links] : [])]) assert.ok(fs.existsSync(new URL(p, root)), p);
  for (const l of L.links.flat()) assert.ok(L.apps.find(a => a.id === l).links, l + ' に links がない');
});
test('貼る物の置き場：どのアプリも、すぐ下の gas/ に、貼るファイルだけを1段で並べる', () => {
  const root = new URL('../../', import.meta.url), apps = fs.readdirSync(root).filter(n => fs.existsSync(new URL(n + '/gas', root)));
  for (const a of L.apps.filter(a => a.repo === 'homeroom-tools')) { assert.match(a.paths.join(), /^apps\/[a-z-]+\/gas$/, a.name); assert.ok(apps.includes(a.paths[0].split('/')[1]), a.name); }
  for (const n of apps) for (const f of fs.readdirSync(new URL(n + '/gas/', root))) assert.match(f, /^([A-Za-z]+\.(gs|html)|appsscript\.json)$/, `apps/${n}/gas/${f} は貼る物ではありません。gas/ の外に置いてください`);
  const stray = execFileSync('git', ['-C', root.pathname, 'ls-files', '--', '*/dist/*.gs', '*/dist/appsscript.json'], { encoding: 'utf8' }).trim(); assert.equal(stray, '', '貼る物が dist/ にあります。gas/ に置いてください');
});
test('相手のシートに書く所（校務盤の roster.gs・move.gs・seat.gs）を変えたら、受け渡しの番号を上げるか確かめる', () => {
  const src = ['roster', 'move', 'seat'].map(n => read(`../../homeroom-hub/src/server/${n}.gs`)).join('').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ''), now = crypto.createHash('sha256').update(src).digest('hex').slice(0, 16);
  assert.equal(JSON.parse(read('../../homeroom-hub/links.json'))._write, now, `相手のシートに書く所が変わっています。相手のシートに書く形を変えたなら apps/homeroom-hub/links.json の番号を上げ、変えていないなら _write だけを ${now} に直してください`);
});
test('一覧：貼る物の置き場を移しただけの更新は数えず、前の版の記録も残る', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'board-')), g = (...a) => execFileSync('git', ['-C', d, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { stdio: 'pipe' });
  const put = (f, t, m) => { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); g('add', '-A'); g('commit', '-qm', m); };
  try {
    g('init', '-qb', 'main'); put('gas/dist/a.gs', '1', '初め'); put('gas/src/b.gs', '1', '元だけ'); put('gas/dist/a.gs', '2', '直す');
    g('mv', 'gas/src', 'src'); g('mv', 'gas/dist/a.gs', 'gas/a.gs'); g('commit', '-qm', '移す'); const a = { name: 'x', repo: 'x', paths: ['gas'], was: ['gas/dist'] };
    assert.deepEqual(collect(d, a).v.map(v => v.t), ['初め', '直す']); put('gas/a.gs', '3', '次'); assert.deepEqual(collect(d, a).v.map(v => v.t), ['初め', '直す', '次']);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});
test('一覧：手で貼るファイルが変わった main の更新だけを、マージ1つを1回と数える', () => {
  assert.equal(title('Merge pull request #1 from a/b', '\n名簿を直す (#1)\n'), '名簿を直す'); assert.equal(title('そのまま (#12)', ''), 'そのまま');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'board-')), g = (...a) => execFileSync('git', ['-C', d, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { stdio: 'pipe' });
  const put = (f, t, m) => { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); g('add', '-A'); g('commit', '-qm', m); };
  try {
    g('init', '-qb', 'main'); put('dist/a.gs', '1', '初め'); put('README.md', '1', '文書だけ');
    g('switch', '-qc', 'w'); put('dist/a.gs', '2', '途中'); put('links.json', '{"_":"x","hub":[1,2]}', '番号'); put('dist/a.gs', '3', '仕上げ'); g('switch', '-q', 'main'); g('merge', '--no-ff', '-qm', 'Merge branch w', 'w');
    const r = collect(d, { name: 'x', repo: 'x', paths: ['dist'], links: 'links.json' });
    assert.deepEqual(r.v.map(v => v.t), ['初め', '仕上げ']); assert.deepEqual(r.v.map(v => v.s), [{}, { hub: [1, 2] }]); assert.deepEqual(r.now, { hub: [1, 2] });
    assert.throws(() => collect(d, { name: 'x', repo: 'x', paths: ['gone'] }), /台帳/);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});
