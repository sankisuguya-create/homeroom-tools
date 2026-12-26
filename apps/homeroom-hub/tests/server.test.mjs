// サーバー側の試験：node --test apps/homeroom-hub/tests/server.test.mjs（先に python3 scripts/build.py）
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGas, distCode, distHtml, sampleBook } from './gas-mock.mjs';

const ID = 'A'.repeat(44), ID2 = 'B'.repeat(44), NOW = '2026-05-12T00:30:00Z';
const code = distCode();
const plain = x => JSON.parse(JSON.stringify(x));

test('ほかのアプリのシートへ書き込む命令を持たない', () => {
  const body = code.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const w of ['setValue', 'appendRow', 'insertSheet', 'deleteRow', 'clearContent', 'DriveApp', 'UrlFetchApp', 'MailApp', 'GmailApp']) assert.ok(!body.includes(w), w);
});
test('画面から呼べる関数は function で宣言している', () => {
  const called = [...new Set([...distHtml().matchAll(/call\(\s*"(\w+)"/g)].map(m => m[1]))]; assert.ok(called.length >= 3, called.join());
  for (const f of called) assert.match(code, new RegExp('^function ' + f + '\\(', 'm'));
});
test('宿題：欠席・免除・転出を除いて、まだの人数を数える。氏名とアドレスは返さない', () => {
  const g = makeGas(code, { books: { [ID]: sampleBook() }, now: NOW });
  const r = plain(g.ctx.apiStatus([{ id: 'hw', read: 'homework', sheet: ID }, { id: 'once', read: 'forms', sheet: ID }]));
  assert.equal(r.at, '9:30'); assert.equal(r.apps.hw.left, 3); // 5番（記録なし）・12番（枠1がまだ）・26番（忘）。18番は欠席、30番は転出
  assert.deepEqual(r.apps.hw.cells, { n: 29, cols: 6, on: [4, 11, 25] });
  assert.equal(r.apps.once.left, 1); assert.deepEqual(r.apps.once.cells.on, [0]);
  assert.ok(!/児童|@/.test(JSON.stringify(r))); assert.deepEqual(g.wrote, []);
});
test('まだ始まっていない日・提出物なしの日は、残りを数えない', () => {
  const b = sampleBook('2026-05-11'), g = makeGas(code, { books: { [ID]: b }, now: NOW }), ask = () => plain(g.ctx.apiStatus([{ id: 'hw', read: 'homework', sheet: ID }])).apps.hw;
  assert.equal(ask().left, undefined); assert.match(ask().say, /まだ始まっていません/);
  b['日の品目'].push(['2026-05-12', '0', '提出物なし']); assert.match(ask().say, /提出物なし/);
});
test('読めないアプリがあっても、ほかのアプリの様子は届く', () => {
  const g = makeGas(code, { books: { [ID]: sampleBook(), [ID2]: { 'シート1': [['a']] } }, now: NOW });
  const r = plain(g.ctx.apiStatus([{ id: 'x', read: '', sheet: 'C'.repeat(44) }, { id: 'y', read: 'homework', sheet: ID2 }, { id: 'z', read: '', sheet: ID2 }, { id: 'hw', read: 'homework', sheet: ID }])).apps;
  assert.match(r.x.err, /権限/); assert.match(r.y.err, /ちがうスプレッドシート/); assert.match(r.z.err, /ハブ連携/); assert.equal(r.hw.left, 3);
});
test('提出物：ちがうファイルは知らせ、まだ使っていない・全員そろった・集めていないを言い分ける', () => {
  const b = sampleBook(), ask = book => plain(makeGas(code, { books: { [ID]: book }, now: NOW }).ctx.apiStatus([{ id: 'f', read: 'forms', sheet: ID }])).apps.f, name = '一回の提出物';
  assert.match(ask({ 'シート1': [['a']] }).err, /ちがうスプレッドシート/);
  const { [name]: rows, ...none } = b, r = ask(none); assert.match(r.say, /まだ使っていません/); assert.equal(r.left, undefined);
  assert.match(ask({ ...none, [name]: [rows[0]] }).say, /ありません/);
  assert.match(ask({ ...none, [name]: rows.map((x, i) => i ? [...x.slice(0, 7), Array.from({ length: 40 }, (_, k) => k + 1).join(','), ''] : x) }).say, /全員そろいました/);
});
test('「ハブ連携」シートを読む。きょうの物でなければ、残りの数は出さない', () => {
  const rows = [['種類', '項目', '値'], ['更新', '', '2026-05-12 08:20'], ['残り', '人', '4'], ['マス', '6', '30:1,3,99'], ['送る', 'seat', '7'], ['受ける', 'css', '3'], ['止めた', 'css', '12番の氏名が違います'], ['取り込み画面', '', '1'], ['自動', '入', ''], ['知らない', 'a', 'b']];
  const g = makeGas(code, { books: { [ID]: { 'ハブ連携': rows } }, now: NOW }), ask = () => plain(g.ctx.apiStatus([{ id: 'n', read: '', sheet: ID }])).apps.n;
  const r = ask(); assert.equal(r.left, 4); assert.deepEqual(r.cells.on, [1, 3]); assert.deepEqual(r.send, [{ id: 'seat', v: '7' }]); assert.equal(r.pull, true); assert.equal(r.auto, 1); assert.equal(r.stop[0].v, '12番の氏名が違います');
  rows[1][2] = '2026-05-08 16:00'; const o = ask(); assert.equal(o.left, undefined); assert.match(o.say, /2026-05-08/); assert.deepEqual(o.cells.on, []);
});
test('登録：URLとシートを確かめ、1件でも読めなければ1件も書かない', () => {
  const g = makeGas(code);
  g.ctx.apiSaveApps({ hw: { url: 'https://script.google.com/x', sheet: `https://docs.google.com/spreadsheets/d/${ID}/edit#gid=0`, name: '勝手な名前', bad: 1 } });
  assert.deepEqual(JSON.parse(g.props.app_hw), { url: 'https://script.google.com/x', sheet: ID });
  for (const bad of [{ url: 'javascript:alert(1)' }, { url: 'https://a"b' }, { sheet: 'なにか' }, { st: 'into', into: 'note' }]) {
    assert.throws(() => g.ctx.apiSaveApps({ css: { url: 'https://a.example' }, note: bad })); assert.equal(g.props.app_css, undefined);
  }
  assert.throws(() => g.ctx.apiSaveApps({ x1: { name: ' ' } }));
  g.ctx.apiSaveApps({ x1: { name: '学年だより', kind: 'send', at: [-1, -2], links: [{ to: 'css', dir: 'from', what: '名簿' }, { to: 'x1' }] } });
  assert.equal(JSON.parse(g.props.app_x1).links.length, 1);
  g.ctx.apiSaveApps({ x1: null }); assert.equal(g.props.app_x1, undefined); assert.ok(g.props.app_hw);
  const many = {}; for (let i = 0; i < 61; i++) many['x' + i] = { name: 'a' }; assert.throws(() => g.ctx.apiSaveApps(many), /60/);
});
test('タブのアイコンは、IDを入れた時だけ付く。入れなくても開く', () => {
  assert.equal(makeGas(code).ctx.doGet().icon, undefined); assert.ok(makeGas(code, { script: { HUB_ICON_ID: ID } }).ctx.doGet().icon.includes(ID));
});
test('最初の画面に、登録を安全に埋め込む', () => {
  const g = makeGas(code, { html: '<script>var HUB_BOOT="__HUB_BOOT__";</script>', props: { app_x1: JSON.stringify({ name: '</script><b>$&' }), app_z: 'こわれた', look: '{"skin":"clay"}' } });
  const s = g.ctx.doGet().getContent(); assert.equal(s.match(/<\/script>/g).length, 1);
  const boot = JSON.parse(s.match(/HUB_BOOT=(.*);<\/script>/)[1]); assert.equal(boot.apps.x1.name, '</script><b>$&'); assert.equal(boot.look.skin, 'clay'); assert.ok(!boot.apps.z);
});

test('配置：広さと置き場を覚え、読めない物は書かない。null ではじめに戻す', () => {
  const g = makeGas(code), b = { area: [-3, 2, -1, 2], at: { hw: [-3, 2] } };
  assert.deepEqual(plain(g.ctx.apiSaveBoard({ ...b, 余分: 1 })).board, b);
  for (const bad of [{}, { area: [-9, 2, 0, 0], at: {} }, { area: [1, 0, 0, 0], at: {} }, { area: b.area, at: { hw: [0.5, 1] } }, { area: b.area, at: { 'A b': [0, 0] } }]) assert.throws(() => g.ctx.apiSaveBoard(bad));
  assert.deepEqual(JSON.parse(g.props.board), b); assert.equal(plain(g.ctx.apiSaveBoard(null)).board, null); assert.equal(g.props.board, undefined);
});

test('中に入っているアプリ：?app= で開き、貼り忘れは伝え、知らない記号は校務盤を開く', () => {
  const g = makeGas(code, { html: distHtml(), now: NOW }), ask = app => g.ctx.doGet({ parameter: { app } });
  for (const [id, title] of [['clock', '教室の時計'], ['grp', 'グループ分け']]) { const o = ask(id); assert.equal(o.title, title); assert.match(o.getContent(), new RegExp('<title>' + title)); assert.match(o.icon, new RegExp('@[0-9a-f]{40}/shared/icons/favicon/' + id + '\\.png$')); }
  for (const x of ['', 'zzz', 'toString', '__proto__']) assert.equal(ask(x).title, '校務盤');
  assert.equal(g.ctx.doGet().title, '校務盤');
  assert.match(makeGas(code, { html: distHtml(), pages: {} }).ctx.doGet({ parameter: { app: 'grp' } }).getContent(), /「Group」という名前の HTML がありません/);
  assert.match(g.ctx.doGet().getContent(), /"self":"http:\/\/hub\.test\/"/);
});
