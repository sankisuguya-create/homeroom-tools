// 読み込み係（GAS に貼る Loader.gs）の試験：node --test apps/homeroom-hub/tests/loader.test.mjs（先に python3 scripts/build.py）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const at = p => fileURLToPath(new URL('../' + p, import.meta.url)), read = p => fs.readFileSync(at(p), 'utf8');
const loader = read('gas/Loader.gs'), NAMES = ['server.js', 'Index.html', 'Clock.html', 'Group.html'], REAL = Object.fromEntries(NAMES.map(n => [n, read('dist/auto/' + n)]));
const sha = t => crypto.createHash('sha256').update(t).digest('hex'), A = 'a'.repeat(40), B = 'b'.repeat(40);
const make = (ver, at, text) => ({ rel: { ver, at, files: Object.fromEntries(NAMES.map(n => [n, sha(text[n])])) }, text });
const small = tag => ({ 'server.js': `function hubOpen_(){ return HtmlService.createHtmlOutput(hubFile_("Index")); } function apiWho(x){ return "${tag}" + (x || ""); } function secret_(){ return 1; }`, 'Index.html': '校務盤 ' + tag, 'Clock.html': 'c' + tag, 'Group.html': 'g' + tag });
// 網・一時保存・プロパティは、何回開いても残る。GAS の中の変数は、開くたびに消える
function world(...sets) {
  const w = { main: sets.at(-1), sets: Object.fromEntries(sets.map(s => [s.rel.ver, s])), cache: {}, props: {}, got: [], down: {}, big: 0, trips: 0, bytes: 0, zips: 0 };
  const bytes = b => [...b].map(x => x > 127 ? x - 256 : x), blob = b => ({ getBytes: () => bytes(b), getDataAsString: () => b.toString('utf8'), b }), buf = a => typeof a === 'string' ? Buffer.from(a, 'utf8') : Buffer.from(a.map(x => x & 255));
  const reply = (code, t = '') => ({ getResponseCode: () => code, getContentText: () => t });
  const net = url => {
    w.got.push(url);
    if (url === 'https://raw.githubusercontent.com/sankisuguya-create/homeroom-tools/main/apps/homeroom-hub/release.json') { if (w.down.raw) throw new Error('止まっている'); return w.main ? reply(200, typeof w.main === 'string' ? w.main : JSON.stringify(w.main.rel)) : reply(404); }
    const r = /^https:\/\/raw\.githubusercontent\.com\/sankisuguya-create\/homeroom-tools\/([0-9a-f]{40})\/apps\/homeroom-hub\/dist\/auto\/([\w.]+)$/.exec(url);
    if (r) { if (w.down.raw) throw new Error('止まっている'); return w.sets[r[1]] ? reply(200, w.sets[r[1]].text[r[2]]) : reply(404); }
    const m = /^https:\/\/cdn\.jsdelivr\.net\/gh\/sankisuguya-create\/homeroom-tools@([0-9a-f]{40})\/apps\/homeroom-hub\/dist\/auto\/([\w.]+)$/.exec(url); assert.ok(m, url);
    return w.down.cdn ? reply(503) : w.sets[m[1]] ? reply(200, w.sets[m[1]].text[m[2]]) : reply(404);
  };
  const put = (o, k, v, max) => { assert.ok(Buffer.byteLength(String(v)) <= max, k + ' が大きすぎる'); o[k] = String(v); };
  w.run = (f, ...a) => {
    const ctx = vm.createContext({
      console: { log: s => (w.log = (w.log || '') + s + '\n'), error: () => {} },
      UrlFetchApp: { fetch: (u, o) => { assert.deepEqual(Object.keys(o), ['muteHttpExceptions']); return net(u); }, fetchAll: l => l.map(o => { assert.deepEqual(Object.keys(o).sort(), ['muteHttpExceptions', 'url']); return net(o.url); }) },
      CacheService: { getScriptCache: () => ({ get: k => { w.trips++; w.bytes += (w.cache[k] || '').length; return w.cache[k] ?? null; }, getAll: l => { const o = Object.fromEntries(l.filter(k => k in w.cache).map(k => [k, w.cache[k]])); w.trips++; w.bytes += Object.values(o).join('').length; return o; }, put: (k, v) => put(w.cache, k, v, 1e5), putAll: o => Object.keys(o).forEach(k => put(w.cache, k, o[k], 1e5)), remove: k => delete w.cache[k] }) },
      PropertiesService: { getScriptProperties: () => ({ getProperty: k => w.props[k] ?? null, getProperties: () => ({ ...w.props }), setProperty: (k, v) => put(w.props, k, v, 9216), setProperties: o => { if (w.full) throw new Error('容量を超えました'); Object.keys(o).forEach(k => put(w.props, k, o[k], 9216)); }, deleteProperty: k => delete w.props[k] }), getUserProperties: () => ({ getProperties: () => ({}) }) },
      LockService: { getScriptLock: () => ({ tryLock: () => !w.busy, releaseLock: () => {} }) },
      ScriptApp: { getService: () => ({ getUrl: () => 'http://hub.test/' }) },
      HtmlService: { createHtmlOutput: s => ({ s, getContent: () => s, setTitle() { return this; }, addMetaTag() { return this; }, setFaviconUrl() { return this; } }) },
      Utilities: { DigestAlgorithm: {}, Charset: {}, computeDigest: (_, t) => bytes(crypto.createHash('sha256').update(t, 'utf8').digest()), newBlob: d => blob(buf(d)), gzip: b => blob(zlib.gzipSync(b.b)), ungzip: b => { w.zips++; return blob(zlib.gunzipSync(b.b)); }, base64Encode: b => buf(b).toString('base64'), base64Decode: s => bytes(Buffer.from(s, 'base64')) },
    });
    vm.runInContext(loader, ctx); const r = ctx[f](...a); return r && r.getContent ? r.getContent() : r;
  };
  w.later = () => { delete w.cache['hub:rel']; }; // 5分たった
  return w;
}
const one = () => make(A, '2026-12-27T01:00:00Z', small('1')), two = () => make(B, '2026-12-27T02:00:00Z', small('2'));

test('本物の配る物で開く。2回目は、どこからも取らない', () => {
  const w = world(make(A, '2026-12-27T01:00:00Z', REAL)), s = w.run('doGet');
  assert.match(s, /<title>校務盤/); assert.ok(s.includes(`"rel":"${A}"`)); assert.equal(w.got.length, 5); w.got.length = 0;
  assert.equal(w.run('doGet'), s); assert.match(w.run('doGet', { parameter: { app: 'clock' } }), /<title>教室の時計/); assert.deepEqual(w.got, []);
  assert.ok(Object.entries(w.props).reduce((n, [k, v]) => n + k.length + v.length, 0) < 450000); // スクリプト プロパティは全部で500KBまで
});
test('新しい版が出たら替わる。開いたままの画面は、その画面の版で動く', () => {
  const w = world(one()); assert.equal(w.run('doGet'), '校務盤 1');
  w.sets[B] = w.main = two(); assert.equal(w.run('doGet'), '校務盤 1'); w.later();
  assert.equal(w.run('doGet'), '校務盤 2'); assert.equal(w.run('hubCall', A, 'apiWho', ['!']), '1!'); assert.equal(w.run('hubCall', '', 'apiWho'), '2');
  assert.throws(() => w.run('hubCall', 'c'.repeat(40), 'apiWho'), /開き直して/); // 知らない版は、取りに行かず、違う版でも動かさない
  w.cache = {}; w.down = { cdn: 1, raw: 1 }; assert.throws(() => w.run('hubCall', A, 'apiWho'), /開き直して/); assert.equal(w.run('hubCall', B, 'apiWho'), '2'); // 写しは、同じ版の画面にだけ使う
  assert.ok(!w.got.some(u => u.includes('cccc')));
  // 1日に何回も更新が出ても、直近20版までは開いたままの画面が動く（21版より前は外れ、1件9KBに収まる）
  w.down = {}; for (let i = 0; i < 19; i++) { const v = String(i).padStart(2, '0') + 'd'.repeat(38); w.sets[v] = w.main = make(v, `2026-12-27T${String(i + 3).padStart(2, '0')}:00:00Z`, small('v' + i)); w.later(); w.run('doGet'); }
  assert.equal(w.run('hubCall', B, 'apiWho'), '2'); assert.throws(() => w.run('hubCall', A, 'apiWho'), /開き直して/);
  assert.equal(JSON.parse(w.props.HUB_LIST).length, 20);
});
test('画面からの呼び出しは、サーバー側だけを取り出す（直す前：毎回、往復5回・ファイル4つ・全部の画面）', () => {
  const w = world(make(A, '2026-12-27T01:00:00Z', REAL)), count = f => { w.trips = w.bytes = w.zips = 0; f(); return [w.trips, w.zips, w.bytes]; };
  w.run('doGet'); w.got.length = 0; const kept = Object.entries(w.cache).filter(([k]) => k !== 'hub:rel').reduce((n, [, v]) => n + v.length, 0);
  const c = count(() => { try { w.run('hubCall', A, 'apiStatus', [[]]); } catch (e) { assert.match(String(e), /formatDate/); } }), o = count(() => w.run('doGet')), k = count(() => w.run('doGet', { parameter: { app: 'clock' } }));
  if (process.env.HUB_COUNT) console.log('往復・解凍・読む量', { 呼び出し: c, 開く: o, 時計: k, 全部: kept });
  assert.deepEqual(c.slice(0, 2), [1, 1]); assert.ok(c[2] < kept * 0.3, c[2] + '／' + kept);
  assert.deepEqual(o.slice(0, 2), [2, 2]); assert.deepEqual(k.slice(0, 2), [3, 2]); assert.deepEqual(w.got, []);
});
test('一時保存から一部だけ消えても、足りない分だけを取り直して開ける', () => {
  const w = world(one()); w.run('doGet'); const key = n => 'hub:' + w.sets[A].rel.files[n];
  for (const n of ['server.js', 'Index.html']) { delete w.cache[key(n) + ':0']; w.got.length = 0; assert.equal(w.run('doGet'), '校務盤 1'); assert.deepEqual(w.got.map(u => u.split('/').at(-1)), [n]); }
  delete w.cache[key('Clock.html')]; w.got.length = 0; assert.equal(w.run('hubCall', A, 'apiWho'), '1'); assert.deepEqual(w.got, []); // 使わない画面が消えていても、呼び出しは止まらない
  // 画面のファイルだけが取れない時も、同じ版の写しで開く
  const r = world(make(A, '2026-12-27T01:00:00Z', REAL)); r.run('doGet'); delete r.cache['hub:' + r.sets[A].rel.files['Clock.html']]; r.down = { cdn: 1, raw: 1 };
  assert.match(r.run('doGet', { parameter: { app: 'clock' } }), /<title>教室の時計/);
});
test('指紋の合わない物は動かさず、最後に動いた版で開く', () => {
  const w = world(one()); w.run('doGet'); const t = two(); t.text = { ...t.text, 'server.js': 'function hubOpen_(){ throw new Error("改変") }' };
  w.sets[B] = w.main = t; w.later(); assert.equal(w.run('doGet'), '校務盤 1');
  const n = world(t); assert.match(n.run('doGet'), /指紋が合わない/); assert.ok(!n.props.HUB_COPY);
});
test('GitHub・jsDelivr が止まっても、最後に動いた版で開く', () => {
  const w = world(one()); w.run('doGet'); w.cache = {}; w.down = { raw: 1, cdn: 1 };
  assert.equal(w.run('doGet'), '校務盤 1'); assert.equal(w.run('hubCall', A, 'apiWho'), '1');
  w.cache = {}; w.props['copy:server.js:0'] = 'こわれた'; assert.match(w.run('doGet'), /開けません/); // 写しが壊れたら動かさない（一時保存に入れた写しは、確かめた物なので使える）
  const n = world(one()); n.down = { raw: 1 }; assert.match(n.run('doGet'), /GitHub に届きません/);
});
test('jsDelivr だけが止まった時は、GitHub の生のファイルから取る（指紋は同じに確かめる）', () => {
  const w = world(one()); w.down = { cdn: 1 }; assert.equal(w.run('doGet'), '校務盤 1');
  assert.ok(w.got.some(u => u.startsWith(`https://raw.githubusercontent.com/sankisuguya-create/homeroom-tools/${A}/`))); assert.ok(w.props.HUB_COPY);
  const t = two(); t.text = { ...t.text, 'server.js': 'function hubOpen_(){ throw new Error("改変") }' }; const n = world(t); n.down = { cdn: 1 }; assert.match(n.run('doGet'), /GitHub の server\.js の指紋が合わない/);
});
test('写しで開いたら一時保存にも入れる。止まっている間、押すたびに網へ行かず、写しをほどき直さない', () => {
  const w = world(one()); w.run('doGet'); w.cache = {}; w.down = { raw: 1, cdn: 1 }; assert.equal(w.run('doGet'), '校務盤 1');
  w.got.length = 0; w.zips = 0; for (let i = 0; i < 3; i++) assert.equal(w.run('hubCall', A, 'apiWho'), '1');
  assert.deepEqual(w.got, []); assert.equal(w.zips, 3); // 1回に1つ（サーバー側）だけほどく。写し（全部）は読まない
  const r = world(make(A, '2026-12-27T01:00:00Z', REAL)); r.run('doGet'); assert.ok(r.run('doGet').includes('"run":null')); r.cache = {}; r.down = { raw: 1, cdn: 1 };
  assert.ok(r.run('doGet').includes('"run":{"by":"写し","at":"2026-12-27T01:00:00Z"'), '画面に、写しで開いたことが渡る');
});
test('止まっている間に版の一覧（直近20版）から写しの版が外れても、写しで開いた画面は動く（直す前：押すたびに「開き直して」）', () => {
  const w = world(one()); w.run('doGet'); w.busy = true; // ほかの人が書いていて、写しが1の版のまま
  for (let i = 0; i < 21; i++) { const v = String(i).padStart(2, '0') + 'e'.repeat(38); w.sets[v] = w.main = make(v, `2026-12-27T${String(i + 3).padStart(2, '0')}:00:00Z`, small('v' + i)); w.later(); w.run('doGet'); }
  assert.ok(!JSON.parse(w.props.HUB_LIST).some(r => r.ver === A)); w.cache = {}; w.down = { raw: 1, cdn: 1 };
  assert.equal(w.run('doGet'), '校務盤 1'); assert.equal(w.run('hubCall', A, 'apiWho'), '1');
});
test('写しを残せない時は、わけを残して hubCheck に出す。残せたら消える', () => {
  const w = world(one()); w.full = true; assert.equal(w.run('doGet'), '校務盤 1'); assert.ok(!w.props.HUB_COPY); assert.match(w.props.HUB_KEEP_ERR, /容量/);
  w.run('hubCheck'); assert.match(w.log, /写し：まだありません/); assert.match(w.log, /写しを残せていません：容量を超えました/);
  w.full = false; w.sets[B] = w.main = two(); w.later(); assert.equal(w.run('doGet'), '校務盤 2'); assert.ok(w.props.HUB_COPY); assert.ok(!w.props.HUB_KEEP_ERR);
  w.log = ''; w.run('hubCheck'); assert.match(w.log, new RegExp('止まった時の写し：版 ' + B)); assert.doesNotMatch(w.log, /残せていません/);
});
test('古い一覧・壊れた一覧が返っても、版は戻らない', () => {
  const w = world(one(), two()); w.run('doGet'); w.main = w.sets[A]; w.later(); assert.equal(w.run('doGet'), '校務盤 2');
  for (const bad of ['', '{}', '{"ver":"main"}', JSON.stringify({ ...one().rel, files: { 'server.js': 'x' } })]) { w.main = bad; w.later(); assert.equal(w.run('doGet'), '校務盤 2'); }
});
test('固定：HUB_PIN の版で止まり、消すと自動に戻る。戻せない版は断る', () => {
  const w = world(one()); w.run('doGet'); w.sets[B] = w.main = two(); w.later(); w.run('doGet');
  w.props.HUB_PIN = A; assert.equal(w.run('doGet'), '校務盤 1'); w.run('hubCheck'); assert.match(w.log, /固定中/); assert.ok(w.log.includes(B));
  delete w.props.HUB_PIN; w.later(); assert.equal(w.run('doGet'), '校務盤 2');
  w.props.HUB_PIN = 'main'; assert.match(w.run('doGet'), /HUB_PIN/);
});
test('画面から呼べるのは api で始まる関数だけ', () => {
  const w = world(one()); w.run('doGet'); for (const n of ['secret_', 'eval', 'hubCheck', 'apiNone', 'constructor', 'doGet']) assert.throws(() => w.run('hubCall', A, n, []), /ありません/, n);
});
test('ほかの人が写しを書いている間も開ける', () => { const w = world(one()); w.busy = true; assert.equal(w.run('doGet'), '校務盤 1'); assert.ok(!w.props.HUB_COPY); });
test('release.json を書く道具：指紋は、配る物の中身と一致する', () => {
  const out = path.join(os.tmpdir(), 'hub-release-' + process.pid + '.json'); try { execFileSync('node', [at('../../scripts/release-hub.mjs'), A, out]); const r = JSON.parse(fs.readFileSync(out, 'utf8')); assert.equal(r.ver, A); for (const n of NAMES) assert.equal(r.files[n], sha(REAL[n])); } finally { fs.rmSync(out, { force: true }); }
});
