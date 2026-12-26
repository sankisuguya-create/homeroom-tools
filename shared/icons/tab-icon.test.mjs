// タブのアイコン：GAS のアプリは版を固定した画像を渡し、付けられない時も画面を返す。ファイルで開くアプリは絵を中に持つ
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import vm from 'node:vm';
const root = new URL('../../', import.meta.url), read = p => fs.readFileSync(new URL(p, root), 'utf8');
const GAS = { note: 'apps/note-assessment/gas/dist/Code.gs', soc: 'apps/sociometry/dist/Code.gs', print: 'apps/slide-print/src/Code.gs' };
for (const [id, path] of Object.entries(GAS)) test('GAS：' + path, () => {
  const code = read(path), url = /var TAB_ICON = ["']([^"']+)["']/.exec(code)[1];
  assert.match(url, new RegExp('^https://cdn\\.jsdelivr\\.net/gh/sankisuguya-create/homeroom-tools@[0-9a-f]{40}/shared/icons/favicon/' + id + '\\.png$'));
  assert.equal(fs.readFileSync(new URL(`shared/icons/favicon/${id}.png`, root)).subarray(1, 4).toString(), 'PNG');
  assert.match(code, /return withIcon_\(/);
  const ctx = {}; vm.runInNewContext(/var TAB_ICON[\s\S]*?\n}\n/.exec(code)[0], ctx);
  let got; const ok = { setFaviconUrl(u) { got = u; } }, ng = { setFaviconUrl() { throw new Error('だめ'); } };
  assert.equal(ctx.withIcon_(ok), ok); assert.equal(got, url);
  assert.equal(ctx.withIcon_(ng), ng);
});
for (const [id, path] of Object.entries({ clock: 'apps/classroom-clock/dist/Index.html', grp: 'apps/group-maker/dist/Index.html' })) test('ファイル：' + path, () => {
  const head = read(path).split('<title>')[0], m = head.match(/<link rel="icon" href="data:image\/svg\+xml;base64,([^"]+)">/);
  assert.equal(Buffer.from(m[1], 'base64').toString(), read(`apps/homeroom-hub/src/icons/${id}.svg`));
});
