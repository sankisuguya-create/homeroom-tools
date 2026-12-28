// スライドまとめ印刷：node apps/slide-print/tests/ui.test.mjs（サーバーは偽物。並び順と、同時に頼む数を見る）
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const at = p => fileURLToPath(new URL('../gas/' + p, import.meta.url)), code = fs.readFileSync(at('Code.gs'), 'utf8');
let n = 0; const ok = (name, v = true) => { assert.ok(v, name); console.log('ok ' + ++n + ' - ' + name); };

/* ---- サーバー ---- */
const it = a => { let i = 0; return { hasNext: () => i < a.length, next: () => a[i++] }; };
const server = more => { const slept = [], ctx = vm.createContext({ MimeType: { GOOGLE_SLIDES: 'application/vnd.google-apps.presentation' }, Utilities: { sleep: ms => slept.push(ms) }, ...more }); vm.runInContext(code, ctx); return { ctx, slept }; };
{
  let asked = 0, q = '';
  const file = (id, name) => ({ getId: () => id, getName: () => name, getOwner: () => { asked++; return { getEmail: () => 'x' }; } }), files = [file('a', '2 いとう - 作文'), file('b', '10 うえだ - 作文'), file('c', '1 あべ - 作文'), file('t', '作文')];
  const folder = { getName: () => '作文', getFilesByType: () => it(files), searchFiles: s => { q = s; return it([files[1], files[3]]); } };
  let r = server({ DriveApp: { getFolderById: () => folder } }).ctx.apiListFiles('https://drive.google.com/drive/folders/abcdefghijkl');
  assert.deepEqual([...r.files].map(f => [f.id, f.mine]), [['c', false], ['a', false], ['b', true], ['t', true]]); assert.match(q, /'me' in owners/); ok('提出済みの印は、1回の検索で分かる（1件ずつ所有者を聞かない）', asked === 0);
  folder.searchFiles = () => { throw new Error('使えない'); }; r = server({ DriveApp: { getFolderById: () => folder } }).ctx.apiListFiles('abcdefghijkl'); ok('検索が使えなくても、一覧は出る', r.files.length === 4 && r.files.every(f => !f.mine));
}
{
  let left = 4; const S = { Presentations: { get: () => ({ slides: [{ objectId: 'p1' }] }), Pages: { getThumbnail: () => { if (left-- > 0) throw new Error('Quota exceeded (429)'); return { contentUrl: 'u', width: 2, height: 1 }; } } } };
  const s = server({ Slides: S }); ok('毎分の上限に当たっても、次の1分に入るまで待ってやり直す', s.ctx.apiThumbs('f', 1, 'LARGE').items.length === 1 && s.slept.length === 4);
  left = 99; assert.throws(() => server({ Slides: S }).ctx.apiThumbs('f', 1, 'LARGE'), /429/); const t = server({ Slides: S }); try { t.ctx.apiThumbs('f', 1, 'LARGE'); } catch { /* 上で確かめた */ }
  const sum = t.slept.reduce((a, b) => a + b, 0); ok('待つのは1分より長く、GAS の6分より十分短い', sum > 60000 && sum < 120000);
}

/* ---- 画面 ---- */
let chromium; { const r = createRequire(import.meta.url); let m; try { m = r('playwright'); } catch { m = r(path.join(execSync('npm root -g').toString().trim(), 'playwright')); } chromium = m.chromium; }
const browser = await chromium.launch(), p = await browser.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e)));
await p.addInitScript(() => {
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAD0lEQVR4nGP4z8DwHwQBEPgD/U6VwW8AAAAASUVORK5CYII=', T = window.T = { now: 0, max: 0, calls: [], pdf: [] };
  window.jspdf = { jsPDF: function () { this.addPage = () => {}; this.addImage = () => T.pdf.push(1); this.output = () => new Blob(['x']); } };
  const F = { apiListFiles: () => ({ folder: '作文', files: Array.from({ length: 12 }, (_, i) => ({ id: 'f' + i, label: (i + 1) + '番', template: i === 11, mine: i === 0 })) }),
    apiThumbs: (id, which) => { const i = +id.slice(1); if (i === 4) throw new Error('だめ'); return { total: 2, items: (which === 'all' ? [1, 2] : which > 2 ? [] : [which]).map(no => ({ no, url: png + '#' + id + '-' + no, w: 2, h: 1 })) }; },
    apiImage: u => { if (T.broken) throw new Error('画像がない'); return u.split('#')[0]; } };
  const make = (y, z) => { const o = { withSuccessHandler: f => make(f, z), withFailureHandler: f => make(y, f) };
    Object.keys(F).forEach(k => { o[k] = (...a) => { T.now++; T.max = Math.max(T.max, T.now); T.calls.push(k + ':' + a[0]); setTimeout(() => { T.now--; let r; try { r = F[k](...a); } catch (e) { return z(e); } y(r); }, k === 'apiListFiles' ? 1 : 60 - (T.calls.length * 17) % 50); }; }); return o; };
  window.google = { script: { run: make() } };
});
await p.route('http://print.test/', r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: fs.readFileSync(at('index.html'), 'utf8') }));
await p.route('https://cdnjs.cloudflare.com/**', r => r.fulfill({ contentType: 'text/javascript', body: '' }));
await p.goto('http://print.test/'); const ready = () => p.waitForFunction(() => !document.querySelector('#go').disabled);
await p.fill('#url', 'abcdefghijkl'); await p.click('#go'); await ready();
const names = () => p.$$eval('#pages .pg', a => a.map(d => d.dataset.label));
assert.deepEqual(await names(), Array.from({ length: 12 }, (_, i) => (i + 1) + '番')); ok('届く順がばらばらでも、名簿の順に並ぶ');
ok('4件まで同時に頼む', await p.evaluate(() => T.max) === 4);
ok('読めなかった1件は赤枠で残り、印刷に入らない', await p.$$eval('.pg.err', a => a.length) === 1 && /印刷 10枚/.test(await p.textContent('#cnt')) && /1件は読み込めず/.test(await p.textContent('#msg')));
await p.evaluate(() => { T.calls = []; T.max = 0; }); await p.click('#pdf'); await p.waitForFunction(() => !document.querySelector('#pdf').disabled);
const c = await p.evaluate(() => ({ calls: T.calls, max: T.max, pdf: T.pdf.length, msg: document.querySelector('#msg').textContent }));
assert.match(c.msg, /保存しました/); ok('PDF：画像は1枚1回ずつ、4件先まで先に頼む', c.calls.length === 10 && new Set(c.calls).size === 10 && c.max === 4 && c.pdf === 10);
await p.evaluate(() => { T.broken = 1; }); await p.click('#pdf'); await p.waitForFunction(() => !document.querySelector('#pdf').disabled); ok('PDF：画像が取れない時は、わけを言って止まる', /作れませんでした：画像がない/.test(await p.textContent('#msg')));
await p.click('#which [data-v=all]'); await ready(); assert.deepEqual((await names()).slice(0, 4), ['1番 1/2', '1番 2/2', '2番 1/2', '2番 2/2']); ok('「すべて」でも、人の順・枚の順に並ぶ');
assert.deepEqual(errors, []); ok('画面のエラーが無い'); await browser.close();
