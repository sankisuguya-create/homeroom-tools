// サーバー側の試験：node --test apps/homeroom-hub/tests/server.test.mjs（先に python3 scripts/build.py）
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { makeGas, distCode, distHtml, sampleBook } from './gas-mock.mjs';

const ID = 'A'.repeat(44), ID2 = 'B'.repeat(44), NOW = '2026-05-12T00:30:00Z';
const HWD = new URL('../../../../homework-scan/src/server/Domain.gs', import.meta.url);
const code = distCode();
const plain = x => JSON.parse(JSON.stringify(x));

test('書き込む命令は、名簿を配る所（HubRoster.write と put、人間関係分析の新しいファイルを作る socBorn）と、席を届ける所（HubSeat の write）と、欠席を入れる所（HubDay の mark）だけにある', () => {
  const full = code.replace(/\/\*[\s\S]*?\*\//g, ''), born = full.match(/  function socBorn\(book, b\) \{[\s\S]*?\n  \}\n/)[0], body = full.replace(born, ''), cut = (t, re) => { const r = t.replace(re, m => { assert.match(m, /setValues/); return ''; }); assert.notEqual(r, t); return r; };
  const some = cut(body, /  function write\(id, book, p\) \{[\s\S]*?\n  \}\n  function put\(.*\n/), less = cut(some, /  function write\(book, to, rows, was, form\) \{[\s\S]*?\n  \}\n/), only = cut(less, /  function mark\(s, row, pair\) \{[\s\S]*?\n  \}\n/);
  for (const w of ['setValue', 'clearContent', 'insertRows', 'insertSheet']) assert.ok(!only.includes(w), w); assert.ok(!body.includes('SpreadsheetApp.create')); assert.ok(!/setValue|clearContent|delete/.test(born)); // ファイルを作るのは socBorn だけ
  assert.ok(!cut(body, /  function write\(book, to, rows, was, form\) \{[\s\S]*?\n  \}\n/).includes('insertSheet')); // シートを足すのは、席だけ
  for (const w of ['appendRow', 'deleteRow', 'deleteSheet', 'DriveApp', 'UrlFetchApp', 'MailApp', 'GmailApp']) assert.ok(!full.includes(w), w);
});
test('前に読んだ様子：きょう読めた冊だけを覚える。氏名は入れない。覚えの不調では、開くのを止めない', () => {
  const props = { app_hw: JSON.stringify({ sheet: ID }), app_note: JSON.stringify({ sheet: ID2 }) }, kept = {}, books = { [ID]: sampleBook(), [ID2]: { 'ハブ連携': [['種類', '項目', '値']] } };
  const g = (now = NOW) => makeGas(code, { props, kept, books, now, html: 'var a="__HUB_BOOT__";' }), last = x => JSON.parse(x.ctx.doGet().getContent().match(/a=(.*);/)[1]).last;
  const read = x => { x.ctx.apiStatus([{ id: 'hw', read: 'homework', sheet: ID }], 1); x.ctx.apiStatus([{ id: 'note', read: 'notes', sheet: ID2 }]); };
  assert.deepEqual(last(g()), {}); read(g()); const r = last(g()); assert.deepEqual(Object.keys(r), [ID]); assert.equal(r[ID].apps.hw.left, 3); assert.equal(r[ID].at, '9:30'); // ID2 は「単元マスタ」が無くて読めない
  assert.ok(!/児童|@|todo/.test(JSON.stringify(kept)), JSON.stringify(kept)); assert.deepEqual(last(g('2026-05-13T00:30:00Z')), {}); // 次の日は、きのうの様子を出さない
  delete books[ID]; read(g()); assert.deepEqual(last(g()), {}); // 読めなくなったら忘れる
  const bad = g(); bad.ctx.CacheService.getUserCache = () => { throw new Error('止まっている'); }; assert.deepEqual(last(bad), {}); books[ID] = sampleBook(); assert.equal(bad.ctx.apiStatus([{ id: 'hw', read: 'homework', sheet: ID }]).apps.hw.left, 3);
});
test('速さ：宿題チェックの様子と1日の仕事は、1回開いて読む。同じ席を届けた後は、宿題チェックを開かない', () => {
  const b = sampleBook(), g = makeGas(code, { books: { [ID]: b }, props: { app_hw: JSON.stringify({ sheet: ID }) }, now: NOW }), real = g.ctx.SpreadsheetApp.openById; let open = 0, trip = 0;
  const spy = o => new Proxy(o, { get: (t, k) => typeof t[k] !== 'function' ? t[k] : (...a) => { if (k !== 'getRange') trip++; const r = t[k](...a); return r && typeof r === 'object' && !Array.isArray(r) ? spy(r) : r; } });
  g.ctx.SpreadsheetApp.openById = id => { open++; return spy(real(id)); };
  const both = plain(g.ctx.apiStatus([{ id: 'hw', read: 'homework', sheet: ID }, { id: 'once', read: 'forms', sheet: ID }], 1)); assert.equal(open, 1); assert.ok(trip <= 32, 'シートとの往復 ' + trip); // 直す前は、2つの呼び出しで75回
  assert.deepEqual(both.day, plain(g.ctx.apiDay()));
  const w = seatWorld(four(R1)); w.sync(); const o2 = w.g.ctx.SpreadsheetApp.openById, ids = []; let locks = 0;
  w.g.ctx.SpreadsheetApp.openById = id => { ids.push(id); return o2(id); };
  w.g.ctx.LockService.getUserLock = () => ({ tryLock: () => { locks++; return true; }, releaseLock: () => {} });
  const r2 = plain(w.g.ctx.apiStatus([{ id: 'soc', read: 'survey', sheet: IDS.soc }], 0, 1));
  assert.equal(r2.seat.to.hw.st, 'done'); assert.equal(ids.length, 1); assert.equal(locks, 0);
});
test('読み込み係が古い時は、画面に伝える材料を渡す', () => {
  const boot = loader => JSON.parse(makeGas(code, { html: 'var a="__HUB_BOOT__";', loader }).ctx.doGet().getContent().match(/a=(.*);/)[1]);
  assert.equal(boot(1).old, false); assert.equal(boot(0).old, true); assert.equal(boot(1).rel, 'f'.repeat(40));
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
  assert.equal(r.apps.hw.rest, 'きょうの宿題がまだの人が3人'); assert.equal(r.apps.once.rest, '全員そろっていない提出物が1件（懇談の希望）');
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
  assert.equal(ask({ ...none, [name]: [rows[0], ...['ア', 'イ', '', 'エ'].map((n, i) => ['g' + i, n, '', '', '2026-05-01', '', '', '1', ''])] }).rest, '全員そろっていない提出物が4件（ア、イ、名前なし ほか）');
  assert.match(ask({ ...none, [name]: rows.map((x, i) => i ? [...x.slice(0, 7), Array.from({ length: 40 }, (_, k) => k + 1).join(','), ''] : x) }).say, /全員そろいました/);
});
test('ノート評価：1人でも終わりまで書いた単元だけを数え、評価した単元は残りに入れない', () => {
  const kids = Array.from({ length: 10 }, (_, i) => 'k' + (i + 1)), rec = (s, id, no) => [s, id, String(no), 'A', '', ''];
  const old = Array.from({ length: 500 }, () => rec('国語', 'k1', 1)); // 400行より前の記録も数える
  const b = {
    '設定': [['キー', '値'], ['年度', '2026']], '名簿': [['児童ID', '出席番号', '氏名', 'メール'], ...kids.map((k, i) => [k, String(i + 1), '児童' + i, k + '@example.com'])],
    '単元マスタ': [['教科', '単元名', '開始No', '終了No', '色', '学期', '評価公開'], ['算数', 'わり算', '1', '8', '', '1', 'FALSE'], ['算数', '円と球', '9', '15', '', '1', 'FALSE'], ['国語', '詩', '1', '3', '', '1', 'TRUE'], ['社会', '町', '1', '3', '', '1', '']],
    '記録': [['教科', '児童ID', 'No', '記号', '保存時刻', '更新者'], rec('算数', 'k2', 8), ...kids.map(k => rec('算数', k, 7)), rec('算数', 'k3', 14), ...kids.map(k => rec('国語', k, 3)), ...old, ...kids.map(k => rec('社会', k, 2)), rec('社会', 'いない子', 3), ['社会', 'k9', '3', '', '', '']]
  };
  const g = makeGas(code, { books: { [ID]: b }, now: NOW }), ask = () => plain(g.ctx.apiStatus([{ id: 'n', read: 'notes', sheet: ID }])).apps.n, r = ask();
  assert.equal(r.left, 1); assert.equal(r.rest, '評価がまだの単元が1つ（算数「わり算」）'); assert.deepEqual(r.cells, { n: 2, cols: 2, on: [0] });
  assert.ok(!/児童|@/.test(JSON.stringify(r))); assert.deepEqual(g.wrote, []);
  b['単元マスタ'][1][6] = 'TRUE'; assert.equal(ask().left, 0); assert.match(ask().say, /全部評価/);
  b['記録'].length = 1; assert.match(ask().say, /まだ終わった/); assert.equal(ask().cells, null);
  b['設定'][1][1] = '2025'; assert.equal(ask().left, undefined); assert.match(ask().say, /2025年度のまま/);
  delete b['単元マスタ']; assert.match(ask().err, /ちがうスプレッドシート/);
});
test('ノート評価：数えるのは、今年度の、今の学期の単元だけ', () => {
  const unit = (name, to, term) => ['算数', name, '1', String(to), '', term, 'FALSE'], rec = (no, at) => ['算数', 'k1', String(no), 'A', at, ''];
  const ask = (now, units, recs, year = '2026') => plain(makeGas(code, { now, books: { [ID]: { '設定': [['キー', '値'], ['年度', year]], '名簿': [['児童ID', '出席番号', '氏名', 'メール'], ['k1', '1', '甲', '']],
    '単元マスタ': [['教科', '単元名', '開始No', '終了No', '色', '学期', '評価公開'], ...units], '記録': [['教科', '児童ID', 'No', '記号', '保存時刻', '更新者'], ...recs] } } }).ctx.apiStatus([{ id: 'n', read: 'notes', sheet: ID }])).apps.n;
  const all = [unit('一', 1, '1'), unit('二', 2, '2'), unit('三', 3, '3')], done = [rec(3, '2026/05/01 9:00:00')];
  for (const [now, name] of [['2026-04-06', '一'], ['2026-07-31', '一'], ['2026-08-01', '二'], ['2026-12-31', '二'], ['2027-01-01', '三'], ['2027-03-31', '三']]) assert.equal(ask(now + 'T00:30:00Z', all, done).rest, `評価がまだの単元が1つ（算数「${name}」）`, now);
  const jan = '2027-01-08T00:30:00Z'; { const r = ask(jan, all.slice(0, 2), done); assert.equal(r.left, 0); assert.equal(r.cells, null); assert.match(r.say, /今学期は、まだ/); }
  assert.equal(ask(jan, [unit('空', 2, '')], [rec(2, '2026/11/20 9:00:00'), rec(2, '2027/01/07 9:00:00')]).left, 0, '学期が空なら、書き終えた日で見る'); assert.equal(ask(jan, [unit('空', 2, '')], [rec(2, '2027/01/07 9:00:00')]).left, 1); assert.equal(ask(jan, [unit('空', 2, '')], [rec(2, '')]).left, 1, '判定できない時は、見落とさない');
  assert.equal(ask(jan, all, [rec(3, '2026/02/10 9:00:00')]).left, 0, '前の年度の記録は数えない'); assert.equal(ask(jan, all, [rec(3, '2026/02/10 9:00:00'), rec(3, '2027/01/07 9:00:00')]).left, 1);
});
test('人間関係分析：いちばん新しい調査の、入力がまだの人数。だれを挙げたかは返さない', () => {
  const row = (n, tin = '', tout = '') => [String(n), '児童' + n, '', '', '', '', '', '', '', '', tin, tout];
  const b = {
    '名簿': [['出席番号', '氏名'], row(1), row(2), row(3), row(4), row(5, '', '1学期'), row(6), row(9, '2学期')],
    '設定': [['学期', '最大出席番号', '除外番号', '未回答番号'], ['1学期', '7', '7', '4'], ['2学期', '7', '7', '']],
    '指名': [['学期', 'A', 'B'], ['1学期', '1', '2'], ['1学期', '1', '3'], ['1学期', '2', '']]
  };
  const g = now => makeGas(code, { books: { [ID]: b }, now }), ask = (now = NOW) => plain(g(now).ctx.apiStatus([{ id: 's', read: 'survey', sheet: ID }])).apps.s, r = ask();
  // 5番は転出、7番は除外、9番は2学期から。4番は未回答（済み）。0人と答えた2番も済み → 3番と6番が残る
  assert.equal(r.left, 2); assert.equal(r.rest, '1学期の入力がまだの人が2人'); assert.deepEqual(r.cells, { n: 5, cols: 6, on: [2, 4] }); assert.ok(!/児童/.test(JSON.stringify(r)));
  const o = ask('2026-10-05T00:30:00Z'); assert.equal(o.left, undefined); assert.match(o.say, /1学期の調査は、2人/); assert.deepEqual(o.cells.on, []); // 前の学期の入れ残しでは上げない
  b['指名'].push(['2学期', '1', '2']); const s = ask('2026-10-05T00:30:00Z'); assert.equal(s.left, 5); assert.equal(s.cells.n, 6); // 9番が加わる
  [2, 3, 4, 6, 9].forEach(n => b['指名'].push(['2学期', String(n), ''])); const d = ask('2026-10-05T00:30:00Z'); assert.equal(d.left, 0); assert.match(d.say, /2学期の入力は、全員済み/);
  b['設定'] = [b['設定'][0], ['4月', '4', '', '']]; b['指名'] = [b['指名'][0], ['4月', '1', '2']]; b['名簿'] = b['名簿'].slice(0, 5);
  assert.equal(ask().left, 3); assert.equal(ask('2026-06-10T00:30:00Z').left, undefined); assert.equal(ask('2027-03-10T00:30:00Z').left, undefined);
  b['指名'].length = 1; assert.match(ask().say, /まだ始まっていません/);
  b.$name = '人間関係 2025年度'; assert.match(ask().say, /2025年度/);
});
test('「ハブ連携」シートを読む。きょうの物でなければ、残りの数は出さない', () => {
  const rows = [['種類', '項目', '値'], ['更新', '', '2026-05-12 08:20'], ['残り', '人', '4'], ['マス', '6', '30:1,3,99'], ['送る', 'seat', '7'], ['受ける', 'css', '3'], ['止めた', 'css', '12番の氏名が違います'], ['取り込み画面', '', '1'], ['自動', '入', ''], ['知らない', 'a', 'b']];
  const g = makeGas(code, { books: { [ID]: { 'ハブ連携': rows } }, now: NOW }), ask = () => plain(g.ctx.apiStatus([{ id: 'n', read: '', sheet: ID }])).apps.n;
  const r = ask(); assert.equal(r.left, 4); assert.deepEqual(r.cells.on, [1, 3]); assert.deepEqual(r.send, [{ id: 'seat', v: '7' }]); assert.equal(r.pull, true); assert.equal(r.auto, 1); assert.equal(r.stop[0].v, '12番の氏名が違います');
  rows[1][2] = '2026-05-08 16:00'; const o = ask(); assert.equal(o.left, undefined); assert.match(o.say, /2026-05-08/); assert.deepEqual(o.cells.on, []);
});
test('学習BASEの台帳：宿題チェックを読む行のシートだけを返す。止めた行・ほかのアプリ・URLの無い行は返さない', () => {
  const H = ['アプリ', '単元', 'スプレッドシート', '状態', '作成'], url = id => `https://docs.google.com/spreadsheets/d/${id}/edit#gid=0`, ask = b => plain(makeGas(code, { books: { [ID]: b }, now: NOW }).ctx.apiStatus([{ id: 'base', read: 'stores', sheet: ID }])).apps.base;
  assert.deepEqual(ask({ app_sheets: [H, ['tamath', 'kuku', url('T'.repeat(44)), '', ''], ['homework', '', url(ID2), '', ''], ['homework', '4-1', 'D'.repeat(44), '', ''], ['homework', '3-2', url('C'.repeat(44)), '止める', ''], ['homework', '', '', '', '']] }).stores, [ID2, 'D'.repeat(44)]);
  const none = ask({ roster: [['メール']] }); assert.deepEqual(none.stores, []); assert.equal(none.err, undefined);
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
test('タブのアイコンは、何もしなくても付く（版を固定した icon.png）', () => {
  assert.match(makeGas(code).ctx.doGet().icon, /^https:\/\/cdn\.jsdelivr\.net\/gh\/sankisuguya-create\/homeroom-tools@[0-9a-f]{40}\/apps\/homeroom-hub\/icon\.png$/);
});
test('最初の画面に、登録を安全に埋め込む', () => {
  const g = makeGas(code, { html: '<script>var HUB_BOOT="__HUB_BOOT__";</script>', props: { app_x1: JSON.stringify({ name: '</script><b>$&' }), app_z: 'こわれた', look: '{"skin":"clay"}' } });
  const s = g.ctx.doGet().getContent(); assert.equal(s.match(/<\/script>/g).length, 1);
  const boot = JSON.parse(s.match(/HUB_BOOT=(.*);<\/script>/)[1]); assert.equal(boot.apps.x1.name, '</script><b>$&'); assert.equal(boot.look.skin, 'clay'); assert.ok(!boot.apps.z);
});

test('配置：広さと置き場を覚え、読めない物は書かない。null ではじめに戻す', () => {
  const g = makeGas(code), b = { area: [-3, 2, -1, 2], at: { hw: [-3, 2] }, edge: { ros: 'n-2' } };
  assert.deepEqual(plain(g.ctx.apiSaveBoard({ ...b, 余分: 1 })).board, b);
  for (const bad of [{}, { area: [-9, 2, 0, 0], at: {} }, { area: [1, 0, 0, 0], at: {} }, { area: b.area, at: { hw: [0.5, 1] } }, { area: b.area, at: { 'A b': [0, 0] } }, { ...b, edge: { ros: 'x' } }, { ...b, edge: { ros: 3 } }, { ...b, edge: { 'A b': 'e1' } }]) assert.throws(() => g.ctx.apiSaveBoard(bad));
  assert.deepEqual(JSON.parse(g.props.board), b); assert.equal(plain(g.ctx.apiSaveBoard(null)).board, null); assert.equal(g.props.board, undefined);
});

test('中に入っているアプリ：?app= で開き、知らない記号は校務盤を開く', () => {
  const g = makeGas(code, { html: distHtml(), now: NOW }), ask = app => g.ctx.doGet({ parameter: { app } });
  for (const [id, title] of [['clock', '教室の時計'], ['grp', 'グループ分け']]) { const o = ask(id); assert.equal(o.title, title); assert.match(o.getContent(), new RegExp('<title>' + title)); assert.match(o.icon, new RegExp('@[0-9a-f]{40}/shared/icons/favicon/' + id + '\\.png$')); }
  for (const x of ['', 'zzz', 'toString', '__proto__']) assert.equal(ask(x).title, '校務盤');
  assert.equal(g.ctx.doGet().title, '校務盤');
  assert.match(g.ctx.doGet().getContent(), /"self":"http:\/\/hub\.test\/"/);
});

/* ---- 名簿を配る ---- */
const IDS = { hw: 'H'.repeat(44), note: 'N'.repeat(44), soc: 'S'.repeat(44), base: 'B'.repeat(44) };
const kid = (n, name = `組子 ${String(n).padStart(2, '0')}`, mail = '') => [n, name, 'くみこ ' + 'あいうえおかきくけこ'[n % 10], n % 2 ? '男' : '女', mail], many = (n, f = kid) => Array.from({ length: n }, (_, i) => f(i + 1));
const hwBook = rows => ({ '名簿': [['メールアドレス', '学年', '組', '番号', '氏名'], ...rows], '転入転出': [['番号', '最初に登校した日', '最後に登校する日']], '日の品目': [['日付', '枠', '名前']], '記録': [['日付', '番号', '枠1']] });
const noteBook = rows => ({ '名簿': [['児童ID', '出席番号', '氏名', 'メール'], ...rows], '記録': [['教科', '児童ID', 'No', '記号', '保存時刻', '更新者']] });
const socBook = (rows = [], terms = [], edges = []) => ({ '名簿': [['出席番号', '氏名', '表示名', '匿名', '性別'], ...rows], '設定': [['学期', '最大出席番号', '除外番号'], ...terms], '指名': [['学期', 'A', 'B'], ...edges] });
const baseBook = rows => ({ roster: [['メール', '学年', '組', '番号', '姓', '名', 'せい', 'めい', '学習者ID'], ...rows] });
function world(books, props = {}) {
  const b = {}, pr = { ...props }; for (const k in books) { b[IDS[k]] = books[k]; pr['app_' + k] = JSON.stringify({ url: 'https://example.com/' + k, sheet: IDS[k] }); }
  const g = makeGas(code, { books: b, props: pr, now: NOW }), run = (d, go = null) => plain(g.ctx.apiRosterRun(d, go)), of = (r, id) => r.apps.find(a => a.id === id);
  const push = d => { const r = run(d); return run(d, Object.fromEntries(r.apps.filter(a => a.n && !a.stop).map(a => [a.id, a.sig]))); };
  return { g, run, push, of, b: books };
}
const D = rows => ({ grade: 5, cls: 1, rows });

test('名簿：1回貼ると4つのアプリへ届く。見せるだけの時は1件も書かず、2回目は「同じ」になる', () => {
  const w = world({ hw: hwBook([]), note: noteBook([]), soc: socBook([], [['1学期', '32', ''], ['2学期', '32', '']]), base: baseBook([['z@example.com', '4', '2', '1', '別', '子', '', '', 'Lzz']]) });
  const rows = many(30, n => kid(n, undefined, `c${n}@example.com`)).filter(r => r[0] !== 7);
  const see = w.run(D(rows)); assert.deepEqual(w.g.wrote, []); assert.equal(w.g.props.roster, undefined); assert.ok(see.draft);
  const r = w.push(D(rows)); assert.ok(r.apps.every(a => a.did), JSON.stringify(r.apps));
  assert.ok(w.g.wrote.every(x => /\/(名簿|roster|設定)$/.test(x)), w.g.wrote.join());
  assert.deepEqual(w.b.hw['名簿'][1], ['c1@example.com', '5', '1', '1', '組子 01']); assert.equal(w.b.hw['名簿'].length, 30);
  assert.deepEqual(w.b.note['名簿'][1], ['k2026n01', '1', '組子 01', 'c1@example.com']); assert.equal(new Set(w.b.note['名簿'].map(x => x[0])).size, 30);
  assert.deepEqual(w.b.soc['名簿'][1].slice(0, 5), ['1', '組子 01', '', '', '男']); assert.deepEqual(w.b.soc['設定'].slice(1), [['1学期', '30', '7'], ['2学期', '30', '7']]);
  assert.deepEqual(w.b.base.roster[1], ['z@example.com', '4', '2', '1', '別', '子', '', '', 'Lzz']); assert.deepEqual(w.b.base.roster[2], ['c1@example.com', '5', '1', '1', '組子', '01', 'くみこ', 'い', '']);
  const n = w.g.wrote.length, again = w.run(null); assert.ok(again.apps.every(a => !a.n && !a.stop), JSON.stringify(again.apps)); assert.equal(w.g.wrote.length, n);
  assert.deepEqual(plain(w.g.ctx.apiRoster()).list[0], [1, '組子 01']); assert.ok(!/組子|@/.test(JSON.stringify(again.boot)), '図に渡す物に氏名を入れない'); assert.equal(Object.keys(again.boot.roster.sent).length, 4);
});
test('名簿：1つのアプリに入っているメールは、ほかのアプリにも入る。前に貼ったよみも残る', () => {
  const w = world({ hw: hwBook(many(3).map(k => [`m${k[0]}@example.com`, '5', '1', k[0], k[1]])), note: noteBook([]) });
  w.push(D(many(3))); assert.equal(w.b.note['名簿'][2][3], 'm2@example.com');
  w.push(D(many(3).map(k => [k[0], k[1], '', '', '']))); assert.equal(JSON.parse(w.g.props.roster).rows[0][2], 'くみこ い');
});
test('名簿：転入は足し、氏名の直しは見せてから直す。貼った名簿にいない児童は消さない', () => {
  const have = many(5).map(k => ['', '5', '1', k[0], k[1]]), w = world({ hw: hwBook(have), note: noteBook(many(5).map(k => ['S' + k[0], k[0], k[1], ''])) });
  w.b.note['記録'].push(['算数', 'S1', '1', '○', '', '']); w.b.hw['記録'].push(['2026/5/1', '1', '○']);
  const want = [kid(1), kid(2), kid(3, '組子 参'), kid(4), kid(6)], see = w.run(D(want)); assert.match(w.of(see, 'hw').say.join(), /1人を足す（6 .*3番 組子 03→組子 参/); assert.match(w.of(see, 'note').say.join(), /転出にする：5番/);
  w.push(D(want)); assert.deepEqual(w.b.note['名簿'].slice(1).map(r => r[0]), ['S1', 'S2', 'S3', 'S4', 'S5', 'k2026n06']); assert.equal(w.b.note['名簿'][3][2], '組子 参'); assert.equal(w.b.hw['名簿'].length, 7);
});
test('名簿：番号のずれ・別の学級は、記録があれば1件も書かずに止まる。記録が無ければ入れ替える', () => {
  const old = many(6, n => kid(n, '前子 0' + n)), books = () => ({ hw: hwBook(old.map(k => ['', '4', '1', k[0], k[1]])), note: noteBook(old.map(k => ['S' + k[0], k[0], k[1], ''])), soc: socBook(old.map(k => [k[0], k[1]]), [['1学期', '6', '']], [['1学期', '1', '2']]), base: baseBook(old.map(k => [`o${k[0]}@example.com`, '5', '1', k[0], '前子', '0' + k[0], '', '', 'L' + k[0]])) });
  let w = world(books()); w.b.hw['記録'].push(['2026-04-20', '1', '○']); w.b.note['記録'].push(['算数', 'S1', '1', '○', '', '']);
  let r = w.push(D(many(6))); assert.ok(r.apps.every(a => a.stop), JSON.stringify(r.apps)); assert.deepEqual(w.g.wrote, []); assert.deepEqual(Object.keys(r.boot.roster.sent), []);
  w = world(books()); w.b.hw['記録'].push(['2026-03-20', '1', '○']); r = w.push(D(many(6))); assert.ok(w.of(r, 'hw').did && w.of(r, 'note').did); assert.equal(w.b.hw['名簿'][1][4], '組子 01'); assert.equal(w.b.hw['名簿'].length, 7);
  w = world({ hw: hwBook(many(5).map(k => ['', '5', '1', k[0], k[1]])) }); w.b.hw['記録'].push(['2026-05-01', '1', '○']);
  r = w.push(D([kid(1), kid(2), kid(3), kid(4), kid(5, '新入 子'), kid(6, '組子 05')])); assert.match(w.of(r, 'hw').stop, /ずれています/); assert.deepEqual(w.g.wrote, []);
});
/* NOW は 2026-05-12 */
const inClass = (n, moves = [], recs = []) => { const b = hwBook(many(n).map(k => ['', '5', '1', k[0], k[1]])); b['記録'].push(['2026-05-01', '1', '○'], ...recs); b['転入転出'].push(...moves); return b; };
const without = (n, ...x) => many(n).filter(r => !x.includes(r[0]));
test('転出：貼った名簿からいなくなった児童は、見せてから、宿題チェックで転出になる。名簿の行は残る', () => {
  const w = world({ hw: inClass(8, [['7', '2026-04-20', ''], ['2', '', '2025-06-01']], [['2026-05-12', '5', '○ 8:12']]) }), d = D(without(8, 2, 4, 5)), see = w.run(d);
  assert.deepEqual(w.g.wrote, []); assert.match(w.of(see, 'hw').say.join(), /転出にする：2番 組子 02（最後に登校した日 5\/11）・4番 .*5\/11）・5番 .*5\/12）/); assert.deepEqual(w.of(see, 'hw').left, []);
  const r = w.push(d); assert.ok(w.of(r, 'hw').did); assert.deepEqual(w.g.wrote.filter(x => !x.endsWith('/転入転出') && !x.endsWith('/名簿')), []);
  assert.deepEqual(w.b.hw['転入転出'].slice(1), [['7', '2026-04-20', ''], ['2', '', '2026-05-11'], ['4', '', '2026-05-11'], ['5', '', '2026-05-12']]); assert.equal(w.b.hw['名簿'].length, 9);
  const n = w.g.wrote.length; assert.ok(!w.of(w.push(d), 'hw').n); assert.equal(w.g.wrote.length, n, '2回目は書かない');
  const v = w.run(D(many(8))); assert.ok(!w.of(v, 'hw').n); assert.match(w.of(v, 'hw').left.join(), /2番 組子 02・4番 組子 04。在籍しているなら/);
});
test('転出：転入の日が入っていれば、その日を残して書く。先の日付の転出は、書き換えない', () => {
  const w = world({ hw: inClass(6, [['3', '2026-04-20', ''], ['4', '', '2026-05-29']]) }); w.push(D(without(6, 3, 4)));
  assert.deepEqual(w.b.hw['転入転出'].slice(1), [['3', '2026-04-20', '2026-05-11'], ['4', '', '2026-05-29']]);
});
test('転出：4人以上が一度にいない時・名簿を貼った後に転入した児童・シートが無い時は、転出にしない', () => {
  let w = world({ hw: inClass(9) }), r = w.push(D(without(9, 6, 7, 8, 9))); assert.match(w.of(r, 'hw').left.join(), /4人がいません（6番・7番・8番・9番）/); assert.equal(w.b.hw['転入転出'].length, 1);
  const old = { roster: JSON.stringify({ v: 'a', fy: 2026, grade: 5, cls: 1, at: '2026-05-01', rows: many(5), sent: {} }) };
  w = world({ hw: inClass(6, [['6', '2026-05-07', '']]) }, old); r = w.run(null); assert.ok(!w.of(r, 'hw').n, JSON.stringify(r.apps)); assert.deepEqual(w.of(r, 'hw').left, []);
  w = world({ hw: inClass(6, [['6', '2026-05-20', '']]) }); r = w.run('hw'); assert.ok(!w.of(r, 'hw').n);
  const b = inClass(5); delete b['転入転出']; w = world({ hw: b }); r = w.push(D(without(5, 5))); assert.match(w.of(r, 'hw').left.join(), /一度開いて/);
});
test('転出：4月1日は、前の日が前の年度なので、その日を入れる', () => {
  const b = hwBook(many(5).map(k => ['', '5', '1', k[0], k[1]])), g = makeGas(code, { books: { [IDS.hw]: b }, now: new Date('2026-04-01T09:00:00+09:00'), props: { app_hw: JSON.stringify({ sheet: IDS.hw }) } }), d = D(without(5, 5)), see = plain(g.ctx.apiRosterRun(d, null));
  g.ctx.apiRosterRun(d, { hw: see.apps[0].sig }); assert.deepEqual(b['転入転出'][1], ['5', '', '2026-04-01']);
});
/* 人間関係分析：転入・転出は「どの回から」で持つ（K・L列＝11・12番目） */
const KL = w => w.b.soc['名簿'].slice(1).map(r => [r[0], r[10] || '', r[11] || ''].join('/'));
test('転入・転出：人間関係分析は、入力済みの回を変えない、いちばん早い回から', () => {
  const have = () => many(5).map(k => [k[0], k[1], 'あだ名']), T = [['1学期', '5', ''], ['2学期', '5', '']], T0 = JSON.stringify(T);
  let w = world({ soc: socBook(have(), T, [['1学期', '1', '2'], ['1学期', '3', '1']]) }), r = w.run(D([...without(5, 2, 5), kid(6)]));
  assert.deepEqual(w.g.wrote, []); assert.match(w.of(r, 'soc').say.join(), /転入にする：6番 組子 06（2学期から在籍）.*転出にする：2番 組子 02（2学期から外す）・5番 組子 05（1学期から外す）/);
  w.push(D([...without(5, 2, 5), kid(6)])); assert.deepEqual(KL(w), ['1//', '2//2学期', '3//', '4//', '5//1学期', '6/2学期/']); assert.equal(w.b.soc['名簿'][1][2], 'あだ名'); assert.deepEqual(w.b.soc['設定'].slice(1), JSON.parse(T0));
  r = w.run(D([...without(5, 2, 5), kid(6)])); assert.ok(!w.of(r, 'soc').n, JSON.stringify(w.of(r, 'soc')));
  w = world({ soc: socBook(have(), [['4月', '5', ''], ['5月', '5', '']], [['5月', '1', '2']]) }); w.push(D(without(5, 2))); assert.deepEqual(KL(w)[1], '2//6月');
  w = world({ soc: socBook(have(), [['1学期', '5', '5']], [['1学期', '1', '2']]) }); r = w.run(D(without(5, 5))); assert.ok(!/転出/.test(w.of(r, 'soc').say.join()), '除外番号に入れてある児童は、もう外れている');
  w = world({ soc: socBook(have().filter(k => k[0] !== 4), [['1学期', '5', '4']], [['1学期', '1', '2']]) }); r = w.push(D(many(5))); assert.match(w.of(r, 'soc').left.join(), /「転入・転出」で入れてください：4番/); assert.equal(w.b.soc['名簿'].length, 5);
  w = world({ soc: socBook(have(), [['1学期', '5', '']]) }); w.push(D(without(5, 5))); assert.equal(KL(w)[4], '5//1学期'); r = w.run(D(without(5, 5))); assert.ok(!w.of(r, 'soc').n, JSON.stringify(w.of(r, 'soc')));
});
test('転入・転出：ノート評価と学習BASEは、名簿の列に日付を入れる。もう一度配っても変わらない', () => {
  const w = world({ note: noteBook(many(5).map(k => ['S' + k[0], k[0], k[1], `c${k[0]}@example.com`])), base: baseBook(many(5).map(k => [`c${k[0]}@example.com`, '5', '1', k[0], '組子', k[1].slice(3), '', '', 'L' + k[0]]).concat([['x@example.com', '5', '2', '5', '他', '子', '', '', 'Lx']])) });
  w.b.note['記録'].push(['算数', 'S4', '1', '○', '2026-05-12 08:30:00', 'c4@example.com'], ['算数', 'S5', '1', '○', '2026-05-12 08:30:00', 'teacher@example.com']);
  const d = D([...without(5, 4, 5), kid(6)]), see = w.run(d); for (const id of ['note', 'base']) { assert.match(w.of(see, id).say.join(), /転入にする：6番/, id); assert.match(w.of(see, id).say.join(), /転出にする：4番 .*5番/, id); }
  assert.deepEqual(w.g.wrote, []); w.push(d);
  assert.deepEqual(w.b.note['名簿'].map(r => [r[4] || '', r[5] || '']), [['最初に登校した日', '最後に登校する日'], ['', ''], ['', ''], ['', ''], ['', '2026-05-12'], ['', '2026-05-11'], ['2026-05-12', '']]);
  assert.deepEqual(w.b.base.roster.map(r => [r[9] || '', r[10] || '']), [['最初に登校した日', '最後に登校する日'], ['', ''], ['', ''], ['', ''], ['', '2026-05-11'], ['', '2026-05-11'], ['', ''], ['2026-05-12', '']]);
  const r = w.run(d); assert.ok(r.apps.filter(a => !a.none).every(a => !a.n), JSON.stringify(r.apps));
  assert.match(w.of(w.run(D(many(6))), 'base').left.join(), /4番 組子 04・5番 組子 05。在籍しているなら/);
});
test('転入：記録がまだ無い時・4人以上を足す時は、日付を入れない。宿題チェックは「転入転出」に入れる', () => {
  let w = world({ hw: inClass(5), note: noteBook(many(5).map(k => ['S' + k[0], k[0], k[1], ''])) }); w.push(D(many(6))); assert.deepEqual(w.b.hw['転入転出'][1], ['6', '2026-05-12', '']); assert.ok(!w.b.note['名簿'][6][4]);
  w = world({ hw: inClass(5) }); w.push(D(many(9))); assert.equal(w.b.hw['転入転出'].length, 1); assert.equal(w.b.hw['名簿'].length, 10);
});
test('名簿：学習BASEが前の年度のまま・同じメールが別の行にいる時は止まる。学習者IDには触らない', () => {
  let w = world({ base: baseBook(many(4).map(k => [`c${k[0]}@example.com`, '4', '2', k[0], '組子', '0' + k[0], '', '', 'L' + k[0]])) }), r = w.push(D(many(4))); assert.match(w.of(r, 'base').stop, /前の年度/); assert.deepEqual(w.g.wrote, []);
  w = world({ base: baseBook([['c1@example.com', '5', '1', '1', '組子', '01', '', '', 'L1'], ['x@example.com', '3', '1', '9', '他', '子', '', '', 'L9']]) }); r = w.push(D([kid(1), kid(2, '転入 子', 'x@example.com')])); assert.match(w.of(r, 'base').stop, /2番/);
  w = world({ base: baseBook([['c1@example.com', '5', '1', '1', '組子', '01', '', '', 'L1']]) }); w.push(D([kid(1), kid(2)])); assert.equal(w.b.base.roster[1][8], 'L1'); assert.equal(w.b.base.roster[2][8], '');
});
test('名簿：見せた後に相手の名簿が変わったら、そのアプリには書かない。開けないシートがあっても、ほかへは届く', () => {
  const w = world({ hw: hwBook([]), note: noteBook([]) }), r = w.run(D(many(3))), sig = Object.fromEntries(r.apps.filter(a => a.n).map(a => [a.id, a.sig]));
  w.b.hw['名簿'].push(['', '5', '1', '1', '組子 01']); const o = w.run(D(many(3)), sig); assert.ok(w.of(o, 'hw').moved && !w.of(o, 'hw').did && w.of(o, 'note').did); assert.equal(o.boot.roster.sent.hw, undefined);
  const x = makeGas(code, { books: { [IDS.note]: noteBook([]) }, now: NOW, props: { app_hw: JSON.stringify({ sheet: IDS.hw }), app_note: JSON.stringify({ sheet: IDS.note }) } }), s = plain(x.ctx.apiRosterRun(D(many(2)), null)); assert.match(s.apps[0].stop, /開けません/); assert.equal(s.apps[1].n, 1);
});
test('名簿：宿題チェックをもとにできる。年度が替わったら、古い名簿は配らない。消せる', () => {
  const w = world({ hw: hwBook(many(3).map(k => [`m${k[0]}@example.com`, '5', '1', k[0], k[1]])), note: noteBook([]) }), r = w.run('hw'); assert.equal(r.me.rows.length, 3); assert.equal(r.me.grade, 5); assert.equal(w.of(r, 'note').n, 1);
  const p = { roster: JSON.stringify({ v: 'a', fy: 2025, grade: 4, cls: 1, at: '2025-04-08', rows: many(2), sent: {} }), app_note: JSON.stringify({ sheet: IDS.note }) }, g = makeGas(code, { books: { [IDS.note]: noteBook([]) }, props: p, now: NOW });
  assert.equal(plain(g.ctx.apiRosterRun(null, null)).old, true); assert.equal(plain(g.ctx.apiRoster()).st, 'old'); g.ctx.apiRosterForget(); assert.equal(g.props.roster, undefined); assert.equal(plain(g.ctx.apiRoster()).st, 'none');
});
test('名簿：式になる文字・重なった番号・多すぎる名簿を入れない', () => {
  const w = world({ hw: hwBook([]) }); w.push(D([[1, '=IMPORTXML("x") 子', '', '', '']])); assert.ok(!/^=/.test(w.b.hw['名簿'][1][4]));
  assert.throws(() => w.run(D([kid(1), kid(1)])), /2回/); assert.throws(() => w.run(D(many(61))), /60人/); assert.throws(() => w.run({ rows: many(2) }), /学年と組/); assert.throws(() => w.run(D([kid(1, 'あ', 'a@b'), kid(2, 'い', 'a@b')])), /同じメール/);
});

test('名簿：メールの欄に、式やメールでない物を入れない', () => {
  const w = world({ hw: hwBook([]) }); w.push(D([kid(1, undefined, '=HYPERLINK("http://x/@y")'), kid(2, undefined, '+a@example.com'), kid(3, undefined, "'a@example.com"), kid(4, undefined, '=a@example.com'), kid(5, undefined, 'S05.x@example.com')]));
  assert.deepEqual(w.b.hw['名簿'].slice(1).map(r => r[0]), ['', '', '', '', 's05.x@example.com']);
});
test('名簿：メールを補うのは、同じ学級と確かめられる時だけ。別の学級の同姓同名のメールは入れない', () => {
  const mail = (books, props) => { const w = world({ ...books, soc: socBook() }, props), r = w.run(D([kid(1), kid(2)])); return r.me.rows.map(x => x[4]); }, b = (g, c, m = 'x@example.com') => baseBook([[m, g, c, '9', '組子', '01', '', '', '']]);
  assert.deepEqual(mail({ base: b('3', '1') }), ['', '']); assert.deepEqual(mail({ base: b('5', '2') }), ['', '']); assert.deepEqual(mail({ base: b('5', '1') }), ['x@example.com', '']);
  assert.deepEqual(mail({ hw: hwBook([['x@example.com', '3', '2', '1', '組子 01']]) }), ['', '']);
  const note = c => ({ ...noteBook([['S1', '1', '組子 01', 'n@example.com']]), '設定': [['キー', '値'], ['学級', c], ['年度', '2026']] }); assert.deepEqual(mail({ note: note('3年3組') }), ['', '']); assert.deepEqual(mail({ note: note('5年1組') }), ['n@example.com', '']);
  const had = (g, c, fy = 2026) => ({ roster: JSON.stringify({ v: 'a', fy, grade: g, cls: c, at: '', rows: [[1, '組子 01', '', '', 'h@example.com']], sent: {} }) }); assert.deepEqual(mail({}, had(4, 1)), ['', '']); assert.deepEqual(mail({}, had(5, 1, 2025)), ['', '']); assert.deepEqual(mail({}, had(5, 1)), ['h@example.com', '']);
  const prev = (now, ...rows) => ({ base: { ...baseBook(now), roster_2025: baseBook(rows).roster } }), one = ['p@example.com', '4', '3', '9', '組子', '01', '', '', '']; assert.deepEqual(mail(prev([], one)), ['p@example.com', '']);
  assert.deepEqual(mail(prev([], one, ['', '4', '1', '2', '組子', '01', '', '', ''])), ['', ''], '同じ学年に2人'); assert.deepEqual(mail(prev([['p@example.com', '5', '2', '3', '組子', '01', '', '', '']], one)), ['', ''], '今年度は別の組にいる');
});

/* ---- 転入・転出を1人だけ入れる（NOW は 2026-05-12） ---- */
const app4 = () => { const w = world({ hw: inClass(5), note: noteBook(many(5).map(k => ['S' + k[0], k[0], k[1], `c${k[0]}@example.com`])), soc: socBook(many(5).map(k => [k[0], k[1]]), [['1学期', '5', ''], ['2学期', '5', '']], [['1学期', '1', '2']]), base: baseBook(many(5).map(k => [`c${k[0]}@example.com`, '5', '1', k[0], '組子', k[1].slice(3), '', '', 'L' + k[0]])) }); w.push(D(many(5)));
  const mv = (x, go = null) => plain(w.g.ctx.apiRosterMove(x, go)); return { ...w, mv, put: x => { const r = mv(x); return mv(x, Object.fromEntries(r.apps.filter(a => a.n && !a.stop).map(a => [a.id, a.sig]))); }, list: () => plain(w.g.ctx.apiRoster()).list.map(x => x[0]).join() }; };
const snap = w => JSON.stringify(w.b), OUT3 = { kind: 'out', no: 3, date: '2026-05-08' };
test('1人の転出：見せてから、4つのアプリに入る。取り消すと元に戻る', () => {
  const w = app4(), before = snap(w), n = w.g.wrote.length, see = w.mv(OUT3); assert.equal(w.g.wrote.length, n); assert.ok(see.apps.every(a => a.n && !a.stop), JSON.stringify(see.apps)); assert.match(w.of(see, 'hw').say.join(), /転出にする（最後に登校する日 5\/8）/); assert.match(w.of(see, 'soc').say.join(), /1学期から外す/);
  const r = w.put(OUT3); assert.ok(r.apps.every(a => a.did), JSON.stringify(r.apps)); assert.deepEqual(w.b.hw['転入転出'][1], ['3', '', '2026-05-08']); assert.equal(w.b.note['名簿'][3][5], '2026-05-08'); assert.equal(KL(w)[2], '3//1学期'); assert.equal(w.b.base.roster[3][10], '2026-05-08'); assert.equal(w.b.hw['名簿'].length, 6);
  assert.equal(w.list(), '1,2,4,5', 'グループ分けからも外れる'); assert.deepEqual(r.mv, [{ no: 3, name: '組子 03', in: '', out: '2026-05-08' }]); assert.ok(!/組子/.test(JSON.stringify(r.boot))); assert.equal(Object.keys(r.boot.roster.sent).length, 4);
  const m = w.g.wrote.length, again = w.run(null); assert.ok(again.apps.every(a => !a.n && !a.stop && !/転出になって/.test(a.left.join())), JSON.stringify(again.apps)); assert.equal(w.g.wrote.length, m); assert.equal(again.mv.length, 1);
  const u = w.put({ kind: 'unout', no: 3 }); assert.ok(u.apps.every(a => a.did)); assert.equal(w.list(), '1,2,3,4,5'); assert.deepEqual(u.mv, []); assert.equal(KL(w)[2], '3//'); assert.equal(w.b.note['名簿'][3][5], ''); assert.ok(w.run(null).apps.every(a => !a.n && !a.stop)); assert.ok(before);
});
test('1人の転出：先の日付なら、その日まではグループ分けに残る。日付は直せる', () => {
  const w = app4(); w.put({ ...OUT3, date: '2026-05-29' }); assert.equal(w.list(), '1,2,3,4,5'); assert.ok(w.run(null).apps.every(a => !a.n && !a.stop));
  w.put(OUT3); assert.equal(w.b.hw['転入転出'][1][2], '2026-05-08'); assert.equal(w.list(), '1,2,4,5');
});
test('1人の転入：4つのアプリに足し、取り消すと外れる。記録が付いた後は、取り消さない', () => {
  const X = { kind: 'in', no: 6, name: '転入　花', kana: 'てんにゅう はな', sex: '女', mail: 'F6@example.com', date: '2026-05-11' }, w = app4(), r = w.put(X); assert.ok(r.apps.every(a => a.did), JSON.stringify(r.apps));
  assert.deepEqual(w.b.hw['名簿'][6], ['f6@example.com', '5', '1', '6', '転入 花']); assert.deepEqual(w.b.hw['転入転出'][1], ['6', '2026-05-11', '']); assert.deepEqual(w.b.note['名簿'][6].slice(0, 5), ['k2026n06', '6', '転入 花', 'f6@example.com', '2026-05-11']); assert.deepEqual([w.b.soc['名簿'][6][4], w.b.soc['名簿'][6][10]], ['女', '2学期']); assert.deepEqual(w.b.base.roster[6].slice(0, 10), ['f6@example.com', '5', '1', '6', '転入', '花', 'てんにゅう', 'はな', '', '2026-05-11']);
  assert.equal(w.list(), '1,2,3,4,5,6'); assert.ok(w.run(null).apps.every(a => !a.n && !a.stop)); assert.ok(w.mv(X).apps.every(a => !a.n && !a.stop), '2回目は同じ');
  const u = w.put({ kind: 'unin', no: 6 }); assert.ok(u.apps.every(a => a.did), JSON.stringify(u.apps)); for (const v of [w.b.hw['名簿'], w.b.note['名簿'], w.b.soc['名簿'], w.b.base.roster]) assert.ok(!JSON.stringify(v).includes('転入 花') && !JSON.stringify(v).includes('f6@')); assert.equal(w.list(), '1,2,3,4,5'); assert.ok(w.run(null).apps.every(a => !a.n && !a.stop));
  const v = app4(); v.put(X); v.b.hw['記録'].push(['2026-05-12', '6', '○']); v.b.note['記録'].push(['算数', 'k2026n06', '1', '○', '', '']); v.b.soc['指名'].push(['2学期', '6', '1']); v.b.base.roster[6][8] = 'L6'; const s = snap(v), q = v.mv({ kind: 'unin', no: 6 }); assert.ok(q.apps.every(a => /取り消せません/.test(a.stop)), JSON.stringify(q.apps)); assert.equal(snap(v), s);
});
test('1人の転入：先の日付なら、その日まではグループ分けに出ない。名簿を開いても、転出にならない', () => {
  const w = app4(); w.put({ kind: 'in', no: 6, name: '転入 花', date: '2026-05-20' }); assert.equal(w.list(), '1,2,3,4,5'); assert.ok(w.run(null).apps.every(a => !a.n && !a.stop), JSON.stringify(w.run(null).apps)); assert.equal(w.list(), '1,2,3,4,5');
});
test('1人の転入・転出：番号の重なり・違う児童・日付の外・変わった後は、書かずにわけを言う。1つが止まっても、ほかには入る', () => {
  const w = app4(), bad = (x, re) => assert.throws(() => w.mv(x), re); bad({ kind: 'in', no: 3, name: '別 子', date: '2026-05-01' }, /3番は、組子 03さんが使っています/); bad({ ...OUT3, date: '2026-03-31' }, /今年度の日付/); bad({ ...OUT3, no: 9 }, /名簿にいません/); bad({ kind: 'x', no: 1 }, /操作/); bad({ kind: 'in', no: 7, name: '=A', mail: 'だめ', date: '2026-05-01' }, /メールの形/); bad({ kind: 'in', no: 7, name: '新 子', mail: 'c1@example.com', date: '2026-05-01' }, /同じメール/);
  const sig = Object.fromEntries(w.mv(OUT3).apps.map(a => [a.id, a.sig])); w.b.hw['名簿'][3][4] = '別の 子'; const r = w.mv(OUT3, sig); assert.match(w.of(r, 'hw').stop, /組子 03がいません/); assert.ok(['note', 'soc', 'base'].every(id => w.of(r, id).did)); assert.equal(w.b.hw['転入転出'].length, 1); assert.equal(r.boot.roster.sent.hw, undefined);
  const v = app4(), g = Object.fromEntries(v.mv(OUT3).apps.map(a => [a.id, a.sig])); v.b.hw['転入転出'].push(['3', '2026-04-20', '']); assert.ok(v.of(v.mv(OUT3, g), 'hw').moved); assert.equal(v.b.hw['転入転出'][1][2], '');
  assert.throws(() => world({ hw: inClass(3) }).g.ctx.apiRosterMove(OUT3, null), /先に、今年度の名簿/);
});

/* ---- 年度替わりの前の点検 ---- */
test('点検：4月に止まりそうな所を、書かずに言う', () => {
  const MAR = new Date('2027-03-10T09:00:00+09:00'), ck = (books, now = MAR, props = {}) => { const g = makeGas(code, { books: Object.fromEntries(Object.entries(books).map(([k, v]) => [IDS[k], v])), now, props: { ...Object.fromEntries(Object.keys(books).map(k => ['app_' + k, JSON.stringify({ sheet: IDS[k] })])), ...props } }), r = plain(g.ctx.apiYearCheck()); assert.deepEqual(g.wrote, []); return Object.assign(id => r.apps.find(a => a.id === id), { year: r.year }); };
  const good = () => ({ hw: oldHw(), note: oldNote(), soc: socOld(), base: baseBook([['a@example.com', '3', '1', '1', '前', '子', '', '', 'L1']]) }); let r = ck(good()); assert.equal(r.year, 2027); for (const id of Object.keys(IDS)) assert.deepEqual(r(id).ng, [], id);
  const b = good(); b.hw['免除_2026'] = []; b.hw.$view = ['名簿']; b.note['設定'].find(x => x[0] === '年度')[1] = '2025'; b.soc.$name = 'ソシオメトリ分析'; b.base.roster_2026 = b.base.roster; r = ck(b);
  assert.match(r('hw').ng.join(), /「名簿」シートを直す権限.*免除_2026」シートが空/); assert.match(r('note').ng.join(), /「年度」が2025です。2026に直して/); assert.match(r('soc').ng.join(), /名前に「2026年度」と入れて/); assert.match(r('base').ng.join(), /roster_2026」シートがもうあります/);
  const c = good(); delete c.hw['記録']; delete c.note['メモ']; delete c.base; r = ck(c); assert.match(r('hw').ng.join(), /「記録」シートがありません/); assert.deepEqual(r('note').ng, []); assert.ok(r('base').none); assert.match(ck({ hw: undefined })('hw').ng.join(), /開けません/);
  assert.equal(ck(good(), new Date('2027-04-03T09:00:00+09:00'), { roster: JSON.stringify({ v: 'a', fy: 2026, grade: 3, cls: 1, at: '2026-04-08', rows: [[1, '前 子', '', '', '']], sent: {} }) }).year, 2027);
});

/* ---- 年度替わり：全校の名簿を貼る ---- */
const APR = new Date('2027-04-06T09:00:00+09:00'), SH = ['メール', '学年', '組', '番号', '姓', '名', 'せい', 'めい', '学習者ID'];
/* 前の年度の全校：1〜6年×2組×10人。児童は入学年度と通し番号で見分ける（c<学年>x<n>） */
const uid = (g, n) => `7${g}${String(n).padStart(4, '0')}`, nameOf = (g, n) => ['学' + '一二三四五六七'[g], '子' + String(n).padStart(2, '0')];
const lastYear = () => [1, 2, 3, 4, 5, 6].flatMap(g => Array.from({ length: 20 }, (_, i) => [`${uid(g, i)}@s.example.com`, String(g), String(i < 10 ? 1 : 2), String(i % 10 + 1), ...nameOf(g, i), '', '', `L${g}x${i}`]));
/* 今年度：学年が1つ上がり、組は1人おきに入れ替わる。1年は新しい児童 */
const thisYear = (code = true, first = true) => [...(first ? [0] : []), 1, 2, 3, 4, 5].flatMap(g => Array.from({ length: 20 }, (_, i) => [g + 1, i % 2 ? '1' : '2', Math.floor(i / 2) + 1, nameOf(g, i).join(' '), '', '', code ? uid(g, i) : '']));
const mineOf = s => ({ grade: 4, cls: 2, rows: s.filter(r => r[0] === 4 && r[1] === '2').map(r => [r[2], r[3], '', '男', '']), school: s });
function april(o = {}) {
  const b = { [IDS.hw]: hwBook([['', '3', '1', '1', '前 子']]), [IDS.note]: { ...noteBook([['S1', '1', '前 子', '']]), '設定': [['キー', '値'], ['学級', '3年3組'], ['年度', '2027']] }, [IDS.soc]: { ...socBook([], [['1学期', '32', '']]), $name: 'ソシオメトリ分析（2027年度）' }, [IDS.base]: { roster: [SH, ...lastYear()] } };
  const g = makeGas(code, { books: b, now: o.now || APR, props: { ...Object.fromEntries(Object.entries(IDS).map(([k, v]) => ['app_' + k, JSON.stringify({ sheet: v })])), ...o.props } }), run = (d, go = null) => plain(g.ctx.apiRosterRun(d, go)), of = (r, id) => r.apps.find(a => a.id === id);
  return { g, b, run, of, push: d => { const r = run(d); return run(d, Object.fromEntries(r.apps.filter(a => a.n && !a.stop).map(a => [a.id, a.sig]))); } };
}
test('年度替わり：全校の名簿を1回貼ると、前の年度を残して全学級が入れ替わり、記録のつながり（メール・学習者ID）は同じ児童に付いて行く', () => {
  const w = april(), s = thisYear(), see = w.run(mineOf(s)); assert.deepEqual(w.g.wrote, []); assert.match(w.of(see, 'base').say.join(), /全校120人.*roster_2026/); assert.match(w.of(see, 'base').left.join(), /つながる児童：100人/);
  const r = w.push(mineOf(s)); assert.ok(r.apps.every(a => a.did), JSON.stringify(r.apps.map(a => a.stop)));
  const now = w.b[IDS.base].roster; assert.deepEqual(w.b[IDS.base].roster_2026, [SH, ...lastYear()]); assert.equal(now.length, 121);
  for (const x of now.slice(1)) if (x[1] !== '1') { const was = lastYear().find(y => y[4] === x[4] && y[5] === x[5]); assert.equal(x[0], was[0]); assert.equal(x[8], was[8]); assert.equal(+x[1], +was[1] + 1); }
  const one = now.filter(x => x[1] === '1'); assert.equal(one.length, 20); assert.ok(one.every(x => /^70\d{4}@s\.example\.com$/.test(x[0]) && x[8] === ''), '新1年は、メールは決まりどおり、学習者IDは空');
  assert.match(w.b[IDS.hw]['名簿'][1][0], /@s\.example\.com$/, '自分の組のメールも、全校の名簿から入る'); assert.equal(w.b[IDS.note]['設定'][1][1], '4年2組');
  const n = w.g.wrote.length; w.push(mineOf(s)); assert.equal(w.g.wrote.length, n, '2回目は何も書かない'); assert.ok(!/学三|7\d{5}/.test(JSON.stringify(Object.keys(JSON.parse(w.g.props.roster)))) && JSON.parse(w.g.props.roster).rows.length === 10, '全校の名簿は覚えない');
});
test('年度替わり：児童コードが無くても、学年と氏名でつなぐ。同姓同名は、取り違えずに空けて知らせる', () => {
  const w = april(), s = thisYear(false); const roster = w.b[IDS.base].roster, a = roster.filter(r => r[1] === '3'); a[1][4] = a[0][4]; a[1][5] = a[0][5]; s.filter(r => r[0] === 4)[1][3] = s.filter(r => r[0] === 4)[0][3];
  const r = w.push(mineOf(s)); assert.ok(w.of(r, 'base').did); assert.match(w.of(r, 'base').left.join() + w.of(w.run(mineOf(s)), 'base').left.join(), /つながらない|メール/);
  const two = w.b[IDS.base].roster.filter(x => x[1] === '4' && x[5] === '子00'); assert.equal(two.length, 2); assert.ok(two.every(x => x[0] === '' && x[8] === ''));
});
test('年度替わり：足りない学年・3月・年の途中・見覚えのない写しでは、1件も書かずに止まる', () => {
  let w = april(), r = w.push(mineOf(thisYear().filter(x => x[0] !== 5))); assert.match(w.of(r, 'base').stop, /5年がいません/); assert.ok(!w.g.wrote.some(x => x.startsWith(IDS.base)));
  for (const d of ['2027-03-25', '2027-09-10']) { w = april({ now: new Date(d + 'T09:00:00+09:00') }); r = w.push(mineOf(thisYear())); assert.match(w.of(r, 'base').stop, /4〜6月/); assert.ok(!w.g.wrote.some(x => x.startsWith(IDS.base))); }
  w = april(); w.b[IDS.base].roster_2026 = [SH, lastYear()[0]]; r = w.push(mineOf(thisYear())); assert.match(w.of(r, 'base').stop, /もうあります/); assert.equal(w.b[IDS.base].roster.length, 121);
});
test('年度替わり：1年と特別支援学級。後から貼り直せば足りない児童だけ足す。違う組は直さずに知らせる', () => {
  const w = april(), s = thisYear(true, false); s.find(x => x[0] === 6)[1] = 'ひまわり'; let r = w.push(mineOf(s)); assert.ok(w.of(r, 'base').did); assert.equal(w.b[IDS.base].roster.length, 101); assert.ok(w.b[IDS.base].roster.some(x => x[2] === 'ひまわり' && x[8]));
  const t = thisYear(); t.find(x => x[0] === 6)[1] = 'ひまわり'; t.find(x => x[0] === 5)[2] = 40; r = w.push(mineOf(t)); assert.equal(w.b[IDS.base].roster.length, 121); assert.match(w.of(r, 'base').left.join(), /5年2組40番/); assert.equal(w.b[IDS.base].roster_2026.length, 121);
});
test('年度替わり：学習BASEを先に手で空けていても、前の年度の名簿からメールを引き継ぐ', () => {
  const w = april(), s = mineOf(thisYear(false)); delete s.school; w.b[IDS.base].roster_2026 = w.b[IDS.base].roster; w.b[IDS.base].roster = [SH]; const r = w.push(s); assert.ok(w.of(r, 'base').did); assert.ok(w.b[IDS.base].roster.slice(1).every(x => /@s\.example/.test(x[0])));
});
const copyOf = x => JSON.parse(JSON.stringify(x));
const socOld = () => ({ ...socBook([['1', '前 子', '前ちゃん', '', '女'], ['2', '前 二', '', '', '']], [['3学期', '2', '']], [['3学期', '1', '2']]), $name: 'ソシオメトリ分析（2026年度）' });
const socReg = w => JSON.parse(w.g.props.app_soc).sheet, made = w => Object.keys(w.b).filter(k => k.startsWith('made'));
test('年度替わり：人間関係分析は、前の年度のファイルを残し、今年度の新しいファイルを作って名簿を置き、登録も替える', () => {
  const w = april(); w.b[IDS.soc] = socOld(); w.g.props.app_soc = JSON.stringify({ url: 'https://example.com/soc', sheet: IDS.soc }); const was = copyOf(w.b[IDS.soc]);
  const see = w.run(mineOf(thisYear())); assert.match(w.of(see, 'soc').say.join(), /2027年度の新しいシートを作り、名簿10人を置く/); assert.equal(w.of(see, 'soc').stop, ''); assert.deepEqual(w.g.wrote, []);
  const r = w.push(mineOf(thisYear())); assert.ok(w.of(r, 'soc').did, JSON.stringify(w.of(r, 'soc'))); const id = made(w)[0], n = w.b[id];
  assert.equal(made(w).length, 1); assert.equal(n.$name, 'ソシオメトリ分析（2027年度）'); assert.equal(n['名簿'].length, 11); assert.deepEqual(n['名簿'][1].slice(0, 5), ['1', mineOf(thisYear()).rows[0][1], '', '', '男']); assert.deepEqual(n['設定'][1].slice(0, 2), ['1学期', '10']); assert.equal(n['シート1'], undefined);
  assert.deepEqual(w.b[IDS.soc]['次の年度'], [['年度', 'シートのID'], ['2027', id]]); for (const k of ['名簿', '設定', '指名']) assert.deepEqual(w.b[IDS.soc][k], was[k]);
  assert.equal(socReg(w), id); assert.equal(JSON.parse(w.g.props.app_soc).url, 'https://example.com/soc'); assert.equal(r.boot.apps.soc.sheet, id);
  const c = w.g.wrote.length, again = w.run(null); assert.ok(!w.of(again, 'soc').n); assert.equal(w.g.wrote.length, c); assert.equal(made(w).length, 1);
});
test('年度替わり：人間関係分析の途中で止まった・アプリの側で先に作った時は、その今年度のファイルに続きを置く。2つ目は作らない', () => {
  const w = april(); w.b[IDS.soc] = { ...socOld(), '次の年度': [['年度', 'シートのID'], ['2027', 'n'.repeat(30)]] }; w.b['n'.repeat(30)] = { ...socBook(), $name: 'ソシオメトリ分析（2027年度）' };
  const r = w.push(mineOf(thisYear())); assert.ok(w.of(r, 'soc').did); assert.equal(made(w).length, 0); assert.equal(w.b['n'.repeat(30)]['名簿'].length, 11); assert.equal(socReg(w), 'n'.repeat(30));
  const x = april(); x.b[IDS.soc] = { ...socOld(), '次の年度': [['年度', 'シートのID'], ['2027', 'z'.repeat(30)]] }; assert.match(x.of(x.run(mineOf(thisYear())), 'soc').stop, /今年度のシートを開けません/); assert.equal(socReg(x), IDS.soc);
});
test('年度替わり：人間関係分析の持ち上がりは、表示名と性別と区切り（月）を引き継ぐ。名前に年度の無いシートは、入れてもらう', () => {
  const w = april(), o = socOld(); o['設定'] = [['学期', '最大', '除外', '', '', '区切り'], ['3月', '2', '', '', '', '月']]; w.b[IDS.soc] = o; w.push({ grade: 4, cls: 3, rows: [[1, '前 子', '', '', ''], [2, '前 二', '', '', '']] });
  const n = w.b[made(w)[0]]; assert.deepEqual(n['名簿'][1].slice(0, 5), ['1', '前 子', '前ちゃん', '', '女']); assert.equal(n['設定'][1][0], '4月'); assert.equal(n['設定'][1][5], '月');
  const v = april(); v.b[IDS.soc] = { ...socOld(), $name: 'ソシオメトリ分析' }; assert.match(v.of(v.run(mineOf(thisYear())), 'soc').stop, /名前に「2026年度」と入れて/);
});

/* ---- 年度替わり：宿題チェックとノート評価の控え ---- */
const oldHw = () => ({ ...hwBook(many(5, n => kid(n, '前子 0' + n)).map(k => [`o${k[0]}@example.com`, '3', '1', String(k[0]), k[1]])), '転入転出': [['番号', '最初に登校した日', '最後に登校する日'], ['5', '', '2026-10-01']], '免除': [['開始日', '終了日', '番号', '枠', 'メモ'], ['', '', '2', '1', '']], '座席': [['番号', '横', '縦'], ['1', '100', '60']], '品目': [['枠', '名前', 'アイコン', 'いつも出す', '色'], ['1', '漢字', '', '1', '']], '記録': [['日付', '番号', '枠1'], ['2027-03-20', '1', '○ 8:12']] });
const oldNote = () => ({ ...noteBook(many(5, n => kid(n, '前子 0' + n)).map(k => ['k2026n0' + k[0], String(k[0]), k[1], `o${k[0]}@example.com`, '', k[0] === 5 ? '2026-10-01' : ''])), '記録': [['教科', '児童ID', 'No', '記号', '保存時刻', '更新者'], ['算数', 'k2026n01', '1', 'A', '2027-03-01', ''], ['算数', 'k2026n02', '1', 'B', '2027-04-02', '']], '確定': [['教科', '児童ID', '種別', 'キー', '値'], ['算数', 'k2026n01', '単元', 'かけ算', 'A']], 'メモ': [['種別', '教科', '児童ID', 'キー', '値']], '教科マスタ': [['教科', '時数', '公開'], ['算数', '10', 'true']], '単元マスタ': [['教科', '単元名', '開始No', '終了No', '色', '学期', '評価公開'], ['算数', 'かけ算', '1', '5', '0', '1', 'true']], '設定': [['キー', '値'], ['学級', '3年1組'], ['年度', '2026'], ['教師メール', 'sensei@example.com']], '運用ログ': [['日時', '操作', '対象年度', '実行者', '内容']] });
const turnWorld = (hw = oldHw(), note = oldNote()) => { const w = april(); w.b[IDS.hw] = hw; w.b[IDS.note] = note; delete w.b[IDS.soc]; delete w.b[IDS.base]; const g = makeGas(code, { books: w.b, now: APR, props: { app_hw: JSON.stringify({ sheet: IDS.hw }), app_note: JSON.stringify({ sheet: IDS.note }) } }), run = (d, go = null) => plain(g.ctx.apiRosterRun(d, go)), sig = r => Object.fromEntries(r.apps.filter(a => a.n && !a.stop).map(a => [a.id, a.sig])); return { b: w.b, hw, note, g, run, push: d => run(d, sig(run(d))) }; };
const NEXT = () => ({ grade: 5, cls: 2, rows: many(6, n => kid(n, undefined, `n${n}@example.com`)) }), cell = (s, k) => s.find(r => r[0] === k)[1];
test('年度替わり：宿題チェックとノート評価は、見せてから、前の年度の控えを作り、新しい学級の名簿に入れ替わる', () => {
  const w = turnWorld(), h0 = copyOf(w.hw), n0 = copyOf(w.note), see = w.run(NEXT()); assert.deepEqual(w.g.wrote, []);
  for (const id of ['hw', 'note']) { const a = see.apps.find(x => x.id === id); assert.match(a.say.join(), /2026年度の控えを作る.*6人に入れ替え/); assert.equal(a.stop, ''); assert.ok(!/転出にする/.test(a.say.join())); }
  assert.match(see.apps[1].left.join() + see.apps[0].left.join(), /4月1日より後に書いた記録が1件/);
  const r = w.push(NEXT()); assert.ok(r.apps.filter(a => !a.none).every(a => a.did), JSON.stringify(r.apps));
  for (const n of ['名簿', '転入転出', '免除', '座席', '品目']) assert.deepEqual(w.hw[n + '_2026'], h0[n], n); for (const n of ['転入転出', '免除', '座席']) assert.deepEqual(w.hw[n], [h0[n][0]], n);
  assert.deepEqual(w.hw['品目'], h0['品目']); assert.deepEqual(w.hw['記録'], h0['記録']); assert.equal(w.hw['記録_2026'], undefined); assert.equal(w.hw['名簿'].length, 7); assert.deepEqual(w.hw['名簿'][1], ['n1@example.com', '5', '2', '1', '組子 01']);
  for (const n of ['名簿', '記録', '確定', 'メモ', '教科マスタ', '単元マスタ']) assert.deepEqual(w.note[n + '_2026'], n0[n], n); for (const n of ['記録', '確定', 'メモ']) assert.deepEqual(w.note[n], [n0[n][0]], n);
  assert.equal(cell(w.note['設定'], '年度'), '2027'); assert.equal(cell(w.note['設定'], '最終保存年度'), '2026'); assert.equal(cell(w.note['設定'], '学級'), '5年2組'); assert.equal(cell(w.note['設定'], '教師メール'), 'sensei@example.com'); assert.equal(cell(w.note['設定_2026'], '年度'), '2026'); assert.equal(cell(w.note['設定_2026'], '学級'), '3年1組'); assert.equal(cell(w.note['設定_2026'], '教師メール'), '');
  assert.equal(w.note['単元マスタ'][1][6], 'false', '前の学級に見せた印を持ち越さない'); assert.equal(w.note['名簿'].length, 7); assert.deepEqual(w.note['名簿'][1].slice(0, 4), ['k2027n01', '1', '組子 01', 'n1@example.com']); assert.ok(w.note['名簿'].every((x, i) => !i || !x[5]), '前の年度の転出の日が残らない'); assert.equal(w.note['運用ログ'].length, 2);
  const n = w.g.wrote.length; w.push(NEXT()); assert.equal(w.g.wrote.length, n, '2回目は何も書かない');
});
test('年度替わり：途中で止まっても、もう一度反映すれば続きから進む。控えは上書きしない', () => {
  const done = turnWorld(); done.push(NEXT());
  /* 控えを作った所で止まった */
  let h = oldHw(), n = oldNote(); for (const k of ['名簿', '転入転出']) h[k + '_2026'] = copyOf(h[k]); h['転入転出'].length = 1; for (const k of ['名簿', '記録', '確定']) n[k + '_2026'] = copyOf(n[k]); n['記録'].length = 1;
  let w = turnWorld(h, n), r = w.push(NEXT()); assert.ok(r.apps.filter(a => !a.none).every(a => a.did), JSON.stringify(r.apps));
  assert.deepEqual(h, done.hw); assert.deepEqual(n['記録_2026'], done.note['記録_2026']); assert.deepEqual(n['名簿'], done.note['名簿']); assert.deepEqual(n['確定'], done.note['確定']); assert.equal(cell(n['設定'], '年度'), '2027');
  /* 年度まで進めて、名簿の前で止まった */
  n = copyOf(done.note); n['名簿'] = oldNote()['名簿']; w = turnWorld(copyOf(done.hw), n); w.push(NEXT()); assert.equal(n['名簿'].length, 7); assert.equal(n['名簿'][1][2], '組子 01'); assert.deepEqual(n['記録_2026'], done.note['記録_2026']);
  /* 中身の違う控えがある・空の控えがある時は、書かない */
  n = oldNote(); n['記録_2026'] = [n['記録'][0]]; w = turnWorld(copyOf(done.hw), n); r = w.push(NEXT()); assert.match(r.apps.find(a => a.id === 'note').stop, /中身が違います/);
  h = oldHw(); h['免除_2026'] = []; w = turnWorld(h, copyOf(done.note)); r = w.push(NEXT()); assert.match(r.apps.find(a => a.id === 'hw').stop, /作りかけ/); assert.deepEqual(w.g.wrote, []);
});
test('年度替わり：持ち上がりでも控えを作り、同じ児童のメールを引き継ぐ。今年度の記録があれば、免除と座席は消さない', () => {
  const same = { grade: 4, cls: 1, rows: many(5, n => kid(n, '前子 0' + n)) };
  let w = turnWorld(); w.push(same); assert.equal(w.hw['名簿_2026'][1][1], '3'); assert.deepEqual(w.hw['名簿'][1], ['o1@example.com', '4', '1', '1', '前子 01']); assert.equal(w.note['名簿'][1][3], 'o1@example.com'); assert.equal(w.hw['転入転出'].length, 1, '前の年度の転出を持ち越さない');
  const h = oldHw(); h['記録'].push(['2027-04-05', '1', '○ 8:10']); w = turnWorld(h); w.push(same); assert.equal(h['名簿_2026'][1][1], '3'); assert.equal(h['名簿'][1][1], '4'); assert.equal(h['座席'].length, 2); assert.equal(h['免除'].length, 2); const n = w.g.wrote.length; w.push(same); assert.equal(w.g.wrote.length, n);
});
test('年度替わり：今年度の記録がある所へ、別の学級の名簿を配った時は、控えも作らずに止まる', () => {
  const h = oldHw(); h['記録'].push(['2027-04-05', '1', '○ 8:10']); const w = turnWorld(h), r = w.push(NEXT()); assert.match(r.apps.find(a => a.id === 'hw').stop, /今年度の記録がある/); assert.ok(!w.g.wrote.some(x => x.startsWith(IDS.hw)));
});
test('全校の名簿を年の途中で貼る：いない児童は学級ごとに転出、増えた児童は転入。組替え・4人以上・表に無い学級は、転出にしない', () => {
  const w = april(); w.push(mineOf(thisYear())); const b = w.b[IDS.base], head = b.roster[0].length, s = thisYear(), n = b.roster.length;
  const at = (g, k) => s.filter(x => x[0] === g && String(x[1]) === String(k)), drop = l => l.forEach(x => s.splice(s.indexOf(x), 1));
  const a = at(4, 2).slice(0, 2), c = at(5, 2).slice(0, 4), gone = a.map(x => x[3]); drop(a); drop(c); const o = s.filter(x => x[0] === 6 && String(x[1]) === '2'); drop(o);
  const see = w.run(mineOf(s)); assert.match(w.of(see, 'base').say.join(), /転出にする：/); assert.match(w.of(see, 'base').left.join(), /4人がいません（5年2組/);
  w.push(mineOf(s)); const out = b.roster.filter(x => x[head + 1] && x[0] !== 'メール' && /^\d/.test(x[head + 1])); assert.deepEqual(out.map(x => x[4] + ' ' + x[5]).sort(), gone.sort()); assert.equal(b.roster.length, n);
});
test('持ち上がり：氏名が同じでも、宿題チェックの学年と組を直す', () => {
  const w = world({ hw: hwBook(many(5).map(k => ['', '4', '2', k[0], k[1]])) }); w.push(D(many(5))); assert.ok(w.b.hw['名簿'].slice(1).every(r => r[1] === '5' && r[2] === '1'));
});
test('シートを開けないわけ：Google の文を付け、許可が付いていない時は、相手の権限と言い分ける', () => {
  const g = makeGas(code, { books: {}, now: NOW });
  assert.match(g.ctx.hubWhy_(new Error('You do not have permission to access the requested document.'), '見る'), /見る権限がないか.*requested document/);
  for (const m of ['Specified permissions are not sufficient to call SpreadsheetApp.openById. Required permissions: https://www.googleapis.com/auth/spreadsheets', '指定された権限では SpreadsheetApp.openById を呼び出すことができません。']) assert.match(g.ctx.hubWhy_(new Error(m), '見る'), /許可し直して/);
  assert.ok(g.ctx.hubWhy_(new Error('x'.repeat(500)), '編集する').length < 160);
});

/* ---- いまの席を届ける ---- */
const seatRow = (at, n, x, y) => [at, '標準', String(n), '1', String(x), String(y)], R1 = '2026/04/10 08:00', R2 = '2026/05/11 15:20';
function seatWorld(rounds, seat, props) {
  const soc = socBook(many(4)), hw = hwBook(many(4).map(k => ['', '5', '1', String(k[0]), k[1]]));
  soc['席'] = [['回（決めた日時）', 'テンプレート', '児童番号', '班', 'x', 'y'], ...rounds]; if (seat) hw['座席'] = [['番号', '横', '縦'], ...seat];
  const w = world({ soc, hw }, props); w.sync = () => plain(w.g.ctx.apiSeatSync()); return w;
}
const four = (at, d = 0) => [1, 2, 3, 4].map(n => seatRow(at, n, n * 100 + d, 60)), put4 = (d = 0) => [1, 2, 3, 4].map(n => [String(n), String(n * 100 + d), '60']);

test('席：一番新しい回が宿題チェックに届く。同じ席は書き直さず、決め直し・取り消しは届け直す', () => {
  const w = seatWorld([...four(R1), ...four(R2, 7)]); let r = w.sync();
  assert.deepEqual(r, { at: R2, n: 4, to: { hw: { st: 'done', why: '', did: 1 } } }); assert.deepEqual(w.b.hw['座席'], [['番号', '横', '縦'], ...put4(7)]);
  assert.ok(w.g.wrote.every(x => /\/\+?座席(の記録)?$/.test(x)), w.g.wrote.join());
  const n = w.g.wrote.length; r = w.sync(); assert.equal(r.to.hw.st, 'done'); assert.equal(r.to.hw.did, undefined); assert.equal(w.g.wrote.length, n);
  const kept = JSON.parse(w.g.props.seat); assert.deepEqual(kept.rows[0], [1, 107, 60]); assert.ok(!/組子|標準/.test(w.g.props.seat));
  const boot = plain(w.g.ctx.hubBoot_()).seat; assert.deepEqual(boot, { at: R2, n: 4, to: { hw: { st: 'done' } } });
  w.b.soc['席'].splice(5, 4, ...four(R2, 9)); assert.equal(w.sync().to.hw.did, 1); assert.deepEqual(w.b.hw['座席'].slice(1), put4(9)); // 同じ回を直した
  w.b.soc['席'].splice(5, 4); assert.equal(w.sync().at, R1); assert.deepEqual(w.b.hw['座席'].slice(1), put4()); // 取り消した
  w.b.soc['席'].splice(4, 1); w.sync(); assert.equal(w.b.hw['座席'].length, 4); // 人数が減ったら、余った行を空ける
  w.b.soc['席'].length = 1; r = w.sync(); assert.equal(r.to.hw.st, 'none'); assert.equal(w.b.hw['座席'].length, 4); // 記録が無くなっても、席は消さない
});
test('席の記録：全部の回を、決めた日時つきで写す。取り消した回は消え、前の年度の分と手で入れた席は残す', () => {
  const H = ['決めた日時', '番号', '横', '縦', 'もと'], L = (at, d = 0, by = '席替え') => put4(d).map(r => [at, ...r, by]), OLD = '2025/09/01 08:30', MINE = '2026/04/20 10:00';
  const w = seatWorld([...four(R1), ...four(R2, 7)]); w.b.hw['座席の記録'] = [H, ...L(OLD, 3), ...L(MINE, 5, '手')]; w.sync();
  assert.deepEqual(w.b.hw['座席の記録'], [H, ...L(OLD, 3), ...L(R1), ...L(MINE, 5, '手'), ...L(R2, 7)]);
  const n = w.g.wrote.length; w.sync(); assert.equal(w.g.wrote.length, n); // 同じなら書き直さない
  w.b.soc['席'].splice(1, 4, ...four(R1, 1)); assert.equal(w.sync().to.hw.did, undefined); assert.deepEqual(w.b.hw['座席の記録'].slice(5, 9), L(R1, 1)); assert.deepEqual(w.b.hw['座席'].slice(1), put4(7)); // 前の回だけを直した
  w.b.soc['席'].splice(1, 4); w.sync(); assert.deepEqual(w.b.hw['座席の記録'], [H, ...L(OLD, 3), ...L(MINE, 5, '手'), ...L(R2, 7)]);
  const k = seatWorld(four(R1), put4(33)); k.sync(); assert.deepEqual(k.b.hw['座席の記録'].slice(1), L(R1)); assert.deepEqual(k.b.hw['座席'].slice(1), put4(33)); // 手で貼った「座席」を残す時も、記録は写す
  const p = JSON.parse(w.g.props.seat); delete p.sent.hw.h; w.g.props.seat = JSON.stringify(p); delete w.b.hw['座席の記録']; w.sync(); assert.equal(w.b.hw['座席の記録'].length, 5); // 記録を写さない前の版から上がった時
  w.b.hw['名簿'].pop(); w.b.soc['席'].splice(1, 0, ...four(R1)); assert.equal(w.sync().to.hw.st, 'done'); assert.equal(w.b.hw['座席の記録'].length, 9); // 届けた後に転出した児童がいても、止まらない
  const x = seatWorld(four(R1)); x.b.hw['座席の記録'] = [['名前']]; assert.match(x.sync().to.hw.why, /「座席の記録」シートの形が違います/); assert.deepEqual(x.g.wrote, []);
});
const seatWrote = w => w.g.wrote.filter(x => !/座席の記録$/.test(x)); // 「座席」には書いていない（全部の回の写しは別の試験で見る）
test('席：前の回の席なら新しくし、手で貼った席（一部の児童だけの席も含む）は次の席替えまで残す', () => {
  let w = seatWorld([...four(R1), ...four(R2, 7)], put4()); assert.equal(w.sync().to.hw.did, 1); assert.deepEqual(w.b.hw['座席'].slice(1), put4(7));
  w = seatWorld(four(R1), put4()); assert.equal(w.sync().to.hw.st, 'done'); assert.deepEqual(seatWrote(w), []);
  w = seatWorld(four(R1), put4().slice(0, 2)); assert.equal(w.sync().to.hw.st, 'none'); assert.match(w.sync().to.hw.why, /手で貼った席/); assert.deepEqual(seatWrote(w), []); // 過去の回の一部だけと座標が重なっても、人数が違えば手入力として守る
  w = seatWorld(four(R1), put4(33)); for (let i = 0; i < 2; i++) { const r = w.sync(); assert.equal(r.to.hw.st, 'none'); assert.match(r.to.hw.why, /手で貼った席/); } assert.deepEqual(seatWrote(w), []);
  w.b.soc['席'].push(...four(R2, 7)); assert.equal(w.sync().to.hw.did, 1); assert.deepEqual(w.b.hw['座席'].slice(1), put4(7));
  w.b.hw['座席'][1][1] = '555'; w.sync(); assert.equal(w.b.hw['座席'][1][1], '555'); // 届けた後に手で直した席も、次の席替えまで残す
});
test('席：番号が合わない・重なる・ちがうシート・前の年度・未登録の時は、書かずにわけを言う', () => {
  const stop = (w, st, re) => { const r = w.sync().to.hw; assert.equal(r.st, st, r.why); assert.match(r.why, re); assert.deepEqual(w.g.wrote, []); };
  const w = seatWorld([...four(R1), seatRow(R1, 9, 900, 60)]); stop(w, 'fail', /名簿にいない番号.*9番/);
  w.b.hw['名簿'].push(['', '5', '1', '9', '組子 09']); assert.equal(w.sync().to.hw.did, 1); // 直すと届く
  stop(seatWorld([...four(R1), seatRow(R1, 1, 5, 5)]), 'fail', /1番の席が2つ/); stop(seatWorld([...four(R1).slice(0, 3), seatRow(R1, 4, 100, 60)]), 'fail', /同じ場所/);
  let v = seatWorld(four(R1)); v.b.hw['座席'] = [['名前', 'x', 'y']]; stop(v, 'fail', /形が違います/);
  v = seatWorld(four(R1)); delete v.b.hw['日の品目']; stop(v, 'fail', /ちがうスプレッドシート/);
  v = seatWorld(four(R1)); v.b.soc.$name = '人間関係 2025年度'; stop(v, 'none', /2025年度/);
  v = seatWorld([]); stop(v, 'none', /まだ席を決めていません/); delete v.b.soc['席']; stop(v, 'none', /まだ席を決めていません/); delete v.b.soc['名簿']; stop(v, 'fail', /人間関係分析の「名簿」/);
  v = seatWorld(four(R1)); delete v.g.props.app_hw; stop(v, 'none', /宿題チェックの.*未登録/); delete v.g.props.app_soc; stop(v, 'none', /人間関係分析.*未登録/);
});
const HW = { app_hw: JSON.stringify({ url: 'https://example.com/hw', sheet: ID }) };
test('1日：欠席・宿題・提出物・休み明けを番号だけで返し、何も書かない', () => {
  const b = sampleBook(); b['日の品目'].push(['2026-05-11', '1', '音読']); b['範囲'] = [['日付', '名前', '始め', '終わり', '単位', 'ページ', '枚目'], ['2026-05-12', '漢字ドリル', '1', '10', '番', '12', '1'], ['2026-05-12', '計算ドリル', '7', '7', 'ページ']];
  const g = makeGas(code, { books: { [ID]: b }, props: { ...HW }, now: NOW }), d = plain(g.ctx.apiDay());
  assert.deepEqual(d.abs, [18]); assert.deepEqual(d.hw.left, [5, 12, 26]);
  assert.deepEqual(d.forms.map(f => [f.name, f.left]), [['懇談の希望', [21, 22, 23, 24, 25, 26, 27, 28, 29]], ['集金', []]]);
  assert.deepEqual(d.back, [{ no: 5, from: '2026-05-11', to: '2026-05-11', work: ['漢字ドリル　12ページ　1〜10番', '計算ドリル　7ページ'], forms: [] }]);
  assert.ok(!/児童|@/.test(JSON.stringify(d))); assert.deepEqual(g.wrote, []);
  assert.match(plain(makeGas(code, { books: { [ID]: { 'シート1': [['a']] } }, props: { ...HW }, now: NOW }).ctx.apiDay()).err, /スプレッドシート/);
  assert.equal(plain(makeGas(code, { now: NOW }).ctx.apiDay()).sheet, false);
});
test('休み明け：受けていない授業を時間割から数える。時間割の無い週は、代えずに日数で伝える', () => {
  const b = sampleBook(), wk = [['朝', '国', '算', '算', '体', '', ''], ['', '理', '国', '', '', '', ''], ['', '', '', '', '', '', ''], ['', '社', '', '', '', '', ''], ['', '図', '図', '', '', '', '']];
  b['日の品目'].push(['2026-05-08', '1', '音読'], ['2026-05-11', '1', '音読']); b['欠席'].push(['2026-05-08', '5']);
  const g = makeGas(code, { books: { [ID]: b }, props: { ...HW }, now: NOW }), miss = () => plain(g.ctx.apiDay()).back[0].miss; assert.equal(miss(), undefined); // 時間割を使っていない時は、何も言わない
  g.ctx.apiTtSave({ week: '2026-05-11', rows: wk }); assert.deepEqual(miss(), { ls: [['算', 2], ['国', 1], ['体', 1]], unk: 1 });
  g.ctx.apiTtSave({ week: '2026-05-04', rows: wk }); assert.deepEqual(miss(), { ls: [['図', 2], ['算', 2], ['国', 1], ['体', 1]], unk: 0 });
});
test('時間割：過ぎた週は5週まで。入りきらない時は、古い週から消す', () => {
  const g = makeGas(code, { now: NOW }), rows = c => [0, 1, 2, 3, 4].map(() => ['', c, c, c, c, c, c]), put = (w, c) => Object.keys(plain(g.ctx.apiTtSave({ week: w, rows: rows(c) })).weeks).sort(), add = n => new Date(Date.parse('2026-03-02') + n * 7 * 864e5).toISOString().slice(0, 10);
  let k; for (let i = 0; i < 9; i++) k = put(add(i), '国'); assert.equal(k.length, 5);
  for (let i = 9; i < 26; i++) k = put(add(i), '国語語語'); assert.ok(k.includes('2026-05-04') && k.includes(add(25)), k.join()); assert.ok(k.filter(w => w < '2026-05-04').length < 5);
});
test('欠席×席：2人以下になった班と、隣が休みの児童を出す', () => {
  const T = plain(makeGas(code).ctx.HubSeat.rounds([['2026/05/11 08:00', '標準', '1', '0', '0', '0'], ['2026/05/11 08:00', '標準', '2', '0', '80', '0'], ['2026/05/11 08:00', '標準', '3', '0', '0', '72'], ['2026/05/11 08:00', '標準', '4', '0', '80', '72'], ['2026/05/11 08:00', '標準', '5', '1', '200', '0'], ['2026/05/11 08:00', '標準', '6', '1', '280', '0']]))[0], f = (abs, nos = [1, 2, 3, 4, 5, 6]) => plain(makeGas(code).ctx.HubSeat.thin(T, abs, nos));
  assert.deepEqual(f([1]), { thin: [], lone: [2] }); assert.deepEqual(f([1, 2]), { thin: [[1, 2]], lone: [] }); assert.deepEqual(f([5]), { thin: [], lone: [6] }); // はじめから2人の班は、人数を言わない
  assert.deepEqual(f([1], [1, 2, 3, 5, 6]), { thin: [[1, 2]], lone: [2] }); assert.equal(f([]), null); assert.equal(plain(makeGas(code).ctx.HubSeat.thin({ rows: T.rows }, [1], [1])), null);
});
test('チェックできなかった日は、残りを数えない', () => {
  const b = sampleBook(); b['未チェック'] = [['日付'], ['2026-05-12']]; const d = plain(makeGas(code, { books: { [ID]: b }, props: { ...HW }, now: NOW }).ctx.apiDay());
  assert.deepEqual(d.hw, { left: [], say: 'きょうは、チェックできなかった日です' });
});
test('欠席：1人分の行だけを書き、外した行は空ける。ほかの行は動かさない。グループ分けへは番号だけ', () => {
  const b = sampleBook(), g = makeGas(code, { books: { [ID]: b }, props: { ...HW }, now: NOW }), rows = () => b['欠席'].map(r => r.join('/')), D = '2026-05-12';
  assert.deepEqual(plain(g.ctx.apiAbsent(7, true)).abs, [7, 18]); assert.deepEqual(rows().slice(1), [D + '/18', '2026-05-11/5', D + '/7']);
  g.ctx.apiAbsent(7, true); assert.equal(rows().length, 4); // 2回押しても1行
  g.ctx.apiAbsent(18, false); assert.deepEqual(rows().slice(1), ['/', '2026-05-11/5', D + '/7']); assert.deepEqual(plain(g.ctx.apiAway()), [7]);
  g.ctx.apiAbsent(3, true); assert.equal(rows()[1], D + '/3'); // 空いた行を使う
  assert.ok(g.wrote.every(w => w === ID + '/欠席'));
  const later = plain(g.ctx.apiAbsent(9, true, ['2026-05-13', '2026-05-14', '2026-05-13'])).later; assert.deepEqual(later, { 9: ['2026-05-13', '2026-05-14'] }); assert.equal(rows().filter(r => /\/9$/.test(r)).length, 2); // 先の欠席
  assert.deepEqual(plain(g.ctx.apiAbsent(9, false, ['2026-05-13'])).later, { 9: ['2026-05-14'] }); assert.throws(() => g.ctx.apiAbsent(9, true, ['2026-05-11']), /日付/); assert.throws(() => g.ctx.apiAbsent(9, true, []), /日付/);
  assert.throws(() => g.ctx.apiAbsent('x', true), /番号/); b['欠席'][0] = ['番号', '日付']; assert.throws(() => g.ctx.apiAbsent(4, true), /形が違います/);
  assert.equal(makeGas(code, { now: NOW }).ctx.apiAway(), null);
  assert.deepEqual(plain(makeGas(code, { books: { [ID]: sampleBook() }, props: { ...HW }, now: NOW }).ctx.apiKids())[0], [1, '児童01']);
});
test('欠席を確かめた日と、時間割の残り日数（登校日だけ）', () => {
  const wk = n => [0, 1, 2, 3, 4].map(i => ['', i < n ? '国' : '', '', '', '', '', '']), day = (now, tt, more = {}) => plain(makeGas(code, { props: { ...(tt ? { tt: JSON.stringify({ weeks: tt }) } : {}), ...more }, now }).ctx.apiDay());
  assert.equal(day(NOW).tt, null); assert.equal(day(NOW, { '2026-05-11': wk(5) }).tt, 3); /* 火曜：水・木・金 */
  assert.equal(day(NOW, { '2026-05-11': wk(4), '2026-05-18': wk(5) }).tt, 7); assert.equal(day('2026-04-27T00:30:00Z', { '2026-04-27': wk(5), '2026-05-04': wk(5) }).tt, 5); /* 祝日 4/29・5/4・5・6 は数えない */
  assert.equal(day(NOW).open, true); assert.equal(day('2026-05-16T00:30:00Z').open, false); assert.equal(day(NOW, null, { seen: '2026-05-11' }).seen, false);
  const props = {}, g = makeGas(code, { props, now: NOW }).ctx; g.apiSeen(); assert.equal(plain(g.apiDay()).seen, true);
});
test('登校日：例外・長い休みを宿題チェックの「設定」に書き、ほかの行には触らない', () => {
  const b = { [ID]: sampleBook() }, props = { ...HW }, g = makeGas(code, { books: b, props, now: NOW }).ctx, D = g.HubDay, S = () => Object.fromEntries(b[ID]['設定'].map(r => [r[0], r[1] || '']));
  const c0 = plain(g.apiNote('')).cal; assert.deepEqual(c0, { on: [], off: [], breaks: [['冬休み', '12-26', '01-07'], ['夏休み', '07-28', '08-31'], ['春休み', '', '']] });
  b[ID]['設定'].push(['係の画面を閉じる日', '5/15, 2/10〜2/12']); assert.deepEqual(plain(g.apiNote('')).cal.off, ['2026-05-15', '2027-02-10', '2027-02-11', '2027-02-12']);
  const r = plain(g.apiCalSave({ breaks: [['冬休み', '12-24', '01-06'], ['夏休み', '', ''], ['春休み', '03-25', '04-07']], on: ['2026-05-16'], off: ['2026-05-13', '2026-05-12'] }));
  assert.equal(r.open, false); const s = S(); assert.equal(s['係の画面を閉じる：冬休み'], '12/24〜1/6'); assert.equal(s['係の画面を閉じる：夏休み'], ''); assert.equal(s['臨時の登校日'], '20260516'); assert.equal(s['臨時の休み'], '20260512 20260513'); assert.equal(s['係の画面を閉じる日'], ''); assert.equal(s['校内のIP'], '203.0.113.5');
  const n = b[ID]['設定'].length, c = plain(g.apiNote('')).cal; g.apiCalSave(c); assert.equal(b[ID]['設定'].length, n, '同じ行を書き直す'); assert.deepEqual(plain(g.apiNote('')).cal, c);
  assert.equal(D.shut('2026-05-16', c), false); assert.equal(D.shut('2026-05-13', c), true); assert.equal(D.shut('2027-01-06', c), true); assert.equal(D.shut('2027-01-07', c), false); assert.equal(D.shut('2026-08-03', c), false);
  assert.equal(plain(g.apiNote('2026-05-13', 1)).date, '2026-05-14'); assert.equal(plain(g.apiNote('2026-05-16', 1)).date, '2026-05-16');
  assert.throws(() => g.apiCalSave({ breaks: [['冬休み', '12-24', '']] }), /冬休み.*両方/); assert.throws(() => g.apiCalSave({ on: ['x'] }), /日付/);
  b[ID]['設定'][0] = ['キー', '値']; assert.throws(() => g.apiCalSave(c), /形が違います/);
  const p2 = {}, h = makeGas(code, { props: p2, now: NOW }).ctx; h.apiCalSave({ breaks: [], on: [], off: ['2026-05-12'] }); assert.equal(plain(h.apiDay()).open, false); assert.match(p2.cal, /20260512/);
  const wk = [0, 1, 2, 3, 4].map(() => ['', '国', '', '', '', '', '']), v = plain(makeGas(code, { props: { tt: JSON.stringify({ weeks: { '2026-07-20': wk } }) }, now: '2026-08-03T00:30:00Z' }).ctx.apiDay()); assert.equal(v.open, false); assert.equal(v.tt, 5, '夏休みの間は急がない');
});
test('ToDo：足す・済み・消す。済みは次の日に消え、毎週の物は次の週に戻る', () => {
  const at = (now, props) => makeGas(code, { props, now }).ctx, props = {}, a = at(NOW, props), txt = t => plain(t).list.map(x => (x.no || '') + x.t + (x.done ? '済' : '')).join();
  a.apiTodo({ add: { w: 'k', no: 12, t: ' 手紙を　渡す ', due: '' } }); a.apiTodo({ add: { w: 't', no: 12, t: '週案を出す', due: 'w5' } });
  assert.equal(txt(a.apiTodo({ id: 1, done: true })), '12手紙を 渡す済,週案を出す'); a.apiTodo({ id: 2, done: true }); a.apiTodo({ ret: 5, done: true });
  const t = plain(at('2026-05-13T00:30:00Z', { ...a.PropertiesService.getUserProperties().getProperties() }).apiDay().todo);
  assert.equal(txt(t), '週案を出す済'); assert.deepEqual(t.ret, {});
  const p = a.PropertiesService.getUserProperties().getProperties(); assert.equal(txt(at('2026-05-18T00:30:00Z', { ...p }).apiDay().todo), '週案を出す');
  { const due = r => plain(r).list.find(x => x.id === 1).due; assert.equal(due(a.apiTodo({ id: 1, due: '2026-05-20' })), '2026-05-20'); assert.equal(due(a.apiTodo({ id: 1, due: '' })), ''); assert.throws(() => a.apiTodo({ id: 1, due: 'x' }), /日付/); }
  assert.equal(txt(a.apiTodo({ id: 1, drop: 1 })), '週案を出す済'); assert.throws(() => a.apiTodo({ add: { t: ' ' } }), /中身/); assert.throws(() => a.apiTodo({ add: { t: 'a', due: 'x' } }), /日付/);
  assert.throws(() => { for (let i = 0; i < 200; i++) a.apiTodo({ add: { w: 't', t: 'あ'.repeat(60) } }); }, /多すぎて/);
});
test('時間割と連絡帳：次の登校日の宿題・範囲・締切の近い提出物・書き足しがそろう', () => {
  const b = sampleBook(); b['日の品目'].push(['2026-05-13', '1', '漢字ドリル'], ['2026-05-13', '3', '連絡帳']); b['範囲'] = [['日付', '名前', '始め', '終わり', '単位', 'ページ', '枚目'], ['2026-05-13', '漢字ドリル', '1', '10', '番', '', '1']]; b['一回の提出物'][1][2] = '2026-05-15';
  b['品目'].push(['1', '漢字ドリル', '', '○', ''], ['2', '日記', '', '', '']);
  const g = makeGas(code, { books: { [ID]: b }, props: { ...HW }, now: NOW }), rows = [0, 1, 2, 3, 4].map(() => ['', '国', '算', '', '体', '', '']);
  let n = plain(g.ctx.apiNote('')); assert.equal(n.date, '2026-05-13'); assert.equal(n.set, true); assert.deepEqual(n.hw, ['漢字ドリル　1〜10番']); assert.deepEqual(n.forms, [{ name: '懇談の希望', due: '2026-05-15' }]); assert.equal(n.tt, null); assert.equal(n.grade, 3);
  const own = fy => plain(makeGas(code, { books: { [ID]: b }, props: { ...HW, roster: JSON.stringify({ v: 'a', fy, grade: 5, cls: 1, at: '', rows: [], sent: {} }) }, now: NOW }).ctx.apiNote('')).grade; assert.equal(own(2026), 5); assert.equal(own(2025), 3); // 担当の学年。前の年度の名簿は使わない
  n = plain(g.ctx.apiNote('2026-05-14')); assert.equal(n.set, false); assert.deepEqual(n.hw, ['漢字ドリル']); // まだ決めていない日は、いつも出す物
  g.ctx.apiNoteSave('2026-05-13', { hw: '音読', it: '下じき' }); assert.deepEqual(plain(g.ctx.apiNote('')).more, { hw: '音読', it: '下じき' });
  for (const w of ['2026-05-04', '2026-05-11', '2026-05-18', '2026-05-25']) g.ctx.apiTtSave({ week: w, rows, row: 1 });
  g.ctx.apiNoteSave('2026-05-13', { hw: '', it: '', gym: 0 }); assert.deepEqual(plain(g.ctx.apiNote('')).more, { hw: '', it: '', gym: 0 }); // 体操服を消した日
  assert.deepEqual(Object.keys(plain(g.ctx.apiNote('')).tt.weeks).sort(), ['2026-05-04', '2026-05-11', '2026-05-18', '2026-05-25']); assert.deepEqual(g.wrote, []);
  assert.throws(() => g.ctx.apiTtSave({ week: '2026-05-12', rows }), /月曜/); assert.throws(() => g.ctx.apiTtSave({ week: '2026-05-11', rows: [] }), /読めません/);
  const none = plain(makeGas(code, { now: '2026-05-15T00:30:00Z' }).ctx.apiNote('')); assert.equal(none.date, '2026-05-18'); assert.match(none.err, /未登録/); assert.equal(none.grade, 0); // 金曜の次は月曜
});
test('連絡帳の日は次の登校日：宿題を先の日まで決めてあっても、長い休みの前でも、とばさない', () => {
  const b = sampleBook(); b['日の品目'].push(['2026-05-14', '1', '漢字ドリル']); b['設定'].push(['臨時の休み', '20260513']);
  const at = now => plain(makeGas(code, { books: { [ID]: b }, props: { ...HW }, now: now + 'T00:30:00Z' }).ctx.apiNote(''));
  assert.equal(at('2026-05-11').date, '2026-05-12'); assert.equal(at('2026-05-12').date, '2026-05-14'); assert.equal(at('2026-12-25').date, '2027-01-08'); assert.equal(at('2026-05-11').next, '2026-05-12');
});
test('時間割：先の週をまとめて覚え、過ぎた週だけを片付ける。1週だけ消せる', () => {
  const g = makeGas(code, { now: NOW }), rows = [0, 1, 2, 3, 4].map(() => ['', '国', '', '', '', '', '']), put = (week, r = rows) => plain(g.ctx.apiTtSave({ week, rows: r, row: 1 }));
  for (const w of ['2026-04-20', '2026-04-27', '2026-05-04', '2026-05-11', '2026-05-18', '2026-06-01', '2026-07-06']) put(w);
  assert.deepEqual(Object.keys(put('2026-05-25').weeks).sort(), ['2026-04-20', '2026-04-27', '2026-05-04', '2026-05-11', '2026-05-18', '2026-05-25', '2026-06-01', '2026-07-06']);
  assert.throws(() => put('2027-05-10'), /先の週/); assert.equal(put('2026-06-01', null).weeks['2026-06-01'], undefined); let last; for (const w of ['2026-04-20', '2026-04-27', '2026-05-04', '2026-05-11', '2026-05-18', '2026-05-25', '2026-07-06']) last = put(w, null); assert.equal(last, null); assert.equal(g.props.tt, undefined);
});
test('CSS の転出入の予約：名簿と一緒に見せ、反映すると4つのアプリに入る。もう一度貼っても増えない', () => {
  const w = app4(), mv = [{ kind: 'out', date: '2026-05-20', no: 3, name: many(5)[2][1], sex: '' }, { kind: 'in', date: '2026-05-25', no: 6, name: '新井 空', sex: '男' }, { kind: 'out', date: '2026-05-20', no: 4, name: '別 人', sex: '' }], run = go => plain(w.g.ctx.apiRosterRun({ ...D(many(5)), mv }, go));
  const before = snap(w), r = run(null); assert.equal(r.draft, true); assert.deepEqual(r.resv.map(x => [x.had, !!x.why]), [[false, false], [false, false], [false, true]]); assert.equal(snap(w), before);
  const done = run(Object.fromEntries(r.apps.filter(a => a.n).map(a => [a.id, a.sig]))); assert.deepEqual(done.resv.map(x => !!x.done), [true, true, false]); assert.deepEqual(done.mv.map(m => [m.no, m.in, m.out]), [[3, '', '2026-05-20'], [6, '2026-05-25', '']]);
  assert.equal(done.resv[0].apps.filter(a => a.did).length, 4); assert.equal(w.list(), '1,2,3,4,5'); // どちらも、まだその日ではない
  const after = snap(w), again = run(null); assert.deepEqual(again.resv.map(x => x.had), [true, true, false]); assert.equal(again.resv[2].why !== undefined, true); const more = run({}); assert.equal(snap(w), after); assert.equal(more.mv.length, 2);
});
test('連絡帳の日：土日・祝日・振替休日をとばす。送る・戻すでも休みの日に止まらない', () => {
  const next = now => plain(makeGas(code, { now: now + 'T00:30:00Z' }).ctx.apiNote('')).date;
  for (const [a, b] of [['2026-04-28', '2026-04-30'], ['2026-05-01', '2026-05-07'], ['2026-09-18', '2026-09-24'], ['2026-10-09', '2026-10-13'], ['2026-11-02', '2026-11-04'], ['2027-03-19', '2027-03-23'], ['2026-05-12', '2026-05-13']]) assert.equal(next(a), b, a);
  const g = makeGas(code, { now: '2026-04-28T00:30:00Z' }).ctx; assert.equal(plain(g.apiNote('2026-05-02', 1)).date, '2026-05-07'); assert.equal(plain(g.apiNote('2026-05-06', -1)).date, '2026-05-01'); assert.equal(plain(g.apiNote('2026-04-29', -1)).date, '2026-04-28');
});
test('祝日・長い休み・例外の決まりは、宿題チェックと同じ（10年分）', { skip: !existsSync(HWD) && '宿題チェックのコードが手元に無い' }, () => {
  const c = createContext({}); runInContext(readFileSync(HWD, 'utf8') + ';this.D = Domain;', c); const H = makeGas(code).ctx, off = ['2027-06-01'], on = ['2026-05-16', '2026-08-06', '2026-11-03'], cal = H.HubDay.calOf({ '臨時の休み': '20270601', '臨時の登校日': '20260516 20260806 20261103' }), rule = { breaks: c.D.OPEN.breaks, on, off }; let n = 0;
  for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2036, 0, 1); t += 864e5) { const d = new Date(t).toISOString().slice(0, 10), w = new Date(t).getUTCDay() % 6 === 0; assert.equal(w || H.HubDay.rest(d), w || c.D.isHoliday(d), d); assert.equal(H.HubDay.shut(d, cal), !!c.D.dayShut(d, rule), d); n++; } assert.ok(n > 3600);
});

/* ---- グループ分けの材料 ---- */
const BASE_HEAD = ['week', 'lid', 'grade', 'cls', 'no', 'app', 'skill', 'n', 'ok', 'tn', 'sl', 'sl2', 'mis', 'sess'];
test('グループ分けの材料：離す・避ける・近づけるを、わけを付けずに番号だけで返す', () => {
  const soc = socBook(many(6).map(k => [k[0], k[1]]), [['1学期', '6', ''], ['2学期', '6', '']], [['1学期', '5', '6'], ['1学期', '6', '5'], ['2学期', '1', '2'], ['2学期', '2', '1'], ['2学期', '3', '1'], ['2学期', '3', '4'], ['2学期', '4', '']]);
  const nk = t => { let h = 0x811C9DC5; for (const c of t.normalize('NFKC').replace(/\s+/g, '')) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0; return 'k' + h.toString(36); };
  soc['観察'] = [['学期', '児童A', '児童B', '種類', '確かさ', 'メモ', '記入日'], ['1学期', '1', '6', '犬猿', '', '', ''], ['2学期', '3', '4', '犬猿', '', 'ないしょ', ''], ['2学期', '2', '5', 'ついたり離れたり', '', '', ''], ['2学期', '1', '3', '思い', '確か', '', '']];
  soc['席の取り込み'] = [['児童番号', '照合', '性別', '学力しんどさ', '長欠・不登校傾向', '問題行動', '賢い', '離す（番号）'], ['5', nk(many(6)[4][1]), '', '0', '0', '2', '0', '6'], ['2', 'k別人', '', '0', '0', '0', '0', '6']];
  soc['席'] = [['回（決めた日時）', 'テンプレート', '児童番号', '班', 'x', 'y'], ...[1, 2, 3].map(n => ['2026/04/10 08:00', '標準', String(n), '0', '0', '0']), ['2026/05/10 08:00', '標準', '1', '0', '0', '0'], ['2026/05/10 08:00', '標準', '4', '0', '0', '0']];
  const w = world({ soc }), r = plain(w.g.ctx.apiMates());
  assert.deepEqual(r.far.map(String).sort(), ['3,4', '5,6']); assert.deepEqual(r.near, [[3, 1]]); // 3番は1番と4番を挙げ、4番は離す相手。番号の替わった2番の「離す」は当てない
  assert.deepEqual(r.soft.map(String).sort(), ['1,2,1.45', '1,3,0.75', '1,4,1', '2,3,0.75']); assert.deepEqual(r.n, { far: 2, seat: 2, ask: true });
  assert.ok(!/犬猿|相互|ないしょ|児童|組子|[ぁ-ん]/.test(JSON.stringify(r))); assert.deepEqual(w.g.wrote, []); assert.ok(!Object.values(w.g.props).some(v => /"far"|"near"/.test(v)));
  assert.match(plain(makeGas(code).ctx.apiMates()).why, /未登録/); const v = world({ soc: socBook([]) }); v.b.soc.$name = '人間関係 2025年度'; assert.match(plain(v.g.ctx.apiMates()).why, /2025年度/);
});
test('学習BASEの材料：自分の学級の直近4週だけを見て、難しい技能に進んだ児童を低く見ない', () => {
  const rows = [], add = (week, no, skill, n, ok, cls = '1') => rows.push([week, 'L' + no, '5', cls, String(no), 'tamath', skill, String(n), String(ok), '', '', '', '{}', '1']);
  for (let n = 1; n <= 8; n++) add('2026-03-30', n, 'a', 20, 0); // 古い週
  for (let n = 1; n <= 8; n++) add('2026-05-11', n, 'a', 20, n === 1 ? 20 : n === 8 ? 8 : 16);
  for (let n = 1; n <= 5; n++) add('2026-05-11', n, 'b', 20, n === 1 ? 16 : 10); // 難しい技能。1番は学級の中では高い
  add('2026-05-11', 9, 'a', 20, 0, '2');
  const base = { facts_2026: [BASE_HEAD, ...rows], catalog: [['app', 'version', 'title', 'updated', 'json'], ['tamath', '1', '算数', '', JSON.stringify({ title: '算数タイムアタック', skills: [{ key: 'a', label: 'たし算' }, { key: 'b', label: '分数' }] })]] };
  const at = (b, ros) => world({ base: b }, { roster: JSON.stringify({ v: 'a', fy: 2026, grade: 5, cls: 1, at: '', rows: many(8), sent: {}, ...ros }) }), r = plain(at(base).g.ctx.apiSkills()); assert.ok(r.list, r.why);
  assert.deepEqual(r.list.map(x => x.t), ['算数タイムアタック', 'たし算', '分数']); const all = r.list[0]; assert.equal(Math.max(...Object.values(all.lv)), all.lv[1]); assert.equal(Math.min(...Object.values(all.lv)), all.lv[8]); assert.deepEqual(all.weak[8], ['たし算']); assert.deepEqual(all.weak[2], ['分数']); assert.ok(!all.weak[1] && !all.lv[9]);
  assert.deepEqual(at(base).g.wrote, []); assert.match(plain(at({}).g.ctx.apiSkills()).why, /集計がまだ/); assert.match(plain(at(base, { cls: 3 }).g.ctx.apiSkills()).why, /足りません/); assert.match(plain(at({ facts_2026: [['week', 'lid']] }).g.ctx.apiSkills()).why, /形が変わって/);
});
