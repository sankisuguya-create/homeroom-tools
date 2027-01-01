// node --test apps/sheet-speed/tests/core.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
const src = fs.readFileSync(new URL('../gas/Code.gs', import.meta.url), 'utf8');
const ID = 'a'.repeat(30), ID2 = 'b'.repeat(30);
function start({ nowMs = 900, apiMs = 200, books, urls }) {
  let clock = 0; const props = {}, logs = [], order = [];
  const grid = (v) => ({ getDisplayValues: () => v });
  const ctx = vm.createContext({ console: { log: s => logs.push(s) }, JSON, Math, String,
    Date: { now: () => clock },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = v; }, deleteProperty: k => { delete props[k]; } }) },
    Utilities: { DigestAlgorithm: {}, computeDigest: (_, s) => crypto.createHash('sha256').update(s).digest(), base64Encode: b => b.toString('base64') },
    SpreadsheetApp: { openById: id => { clock += nowMs; order.push('now'); return { getSheetByName: n => { const v = books[id][n]; return { getDataRange: () => grid(v.length ? v : [['']]), getLastRow: () => v.length, getLastColumn: () => Math.max(0, ...v.map(r => r.length)), getRange: (r, c, h, w) => grid(v.slice(r - 1, r - 1 + h).map(x => x.slice(0, w))) }; } }; } },
    Sheets: { Spreadsheets: { get: id => ({ sheets: Object.keys(books[id]).map(title => ({ properties: { title } })) }), Values: { batchGet: (id, o) => { clock += apiMs; order.push('api'); return { valueRanges: o.ranges.map(r => { const v = books[id][/'(.+)'/.exec(r)[1]]; return v.length ? { values: v.map(x => { x = [...x]; while (x.length && x.at(-1) === '') x.pop(); return x; }) } : {}; }) }; } } } } });
  vm.runInContext(src, ctx); ctx.__u = urls; vm.runInContext('URLS = __u', ctx);
  return { ctx, logs, order, props };
}
const url = id => `https://docs.google.com/spreadsheets/d/${id}/edit#gid=0`;
const rec = Array.from({ length: 900 }, (_, i) => ['2026-05-01', String(i), '', '']);
const books = { [ID]: { 名簿: [['番号', '氏名'], ['1', '架空 一']], 記録: rec, 欠席: [], ほかの表: [['x']] }, [ID2]: { 指名: [['学期', 'A'], ['1', '']] } };
test('6回で結論。中身は同じと分かり、氏名・URL は記録にも保存にも出ない', () => {
  const t = start({ books, urls: [url(ID), '', url(ID2)] }); for (let i = 0; i < 6; i++) t.ctx.measure();
  assert.match(t.logs[0], /あと5回/); assert.match(t.logs[5], /1冊目（3枚）　いま 0\.90秒 → batchGet 0\.20秒　差 0\.70秒\n2冊目（1枚）/); assert.match(t.logs[5], /2冊で、0\.50秒以上縮みました/);
  assert.doesNotMatch(t.logs.join() + JSON.stringify(t.props), /架空|中身が違う|aaaa|bbbb/); assert.equal(t.order.slice(0, 4).join(), 'now,api,api,now'); assert.equal(t.order.slice(4, 8).join(), 'api,now,now,api', '順番は回ごとに入れかわる');
});
test('縮まなければ見送り。URL を替えたら数え直す。誤った URL・関係の無いシートは断る', () => {
  const t = start({ books, urls: [url(ID)], apiMs: 700 }); for (let i = 0; i < 6; i++) t.ctx.measure(); assert.match(t.logs[5], /見送り/);
  t.ctx.__u = [url(ID2)]; vm.runInContext('URLS = __u', t.ctx); t.ctx.measure(); assert.match(t.logs[6], /^1回の/);
  assert.throws(() => start({ books, urls: ['', ''] }).ctx.measure(), /貼ってください/); assert.throws(() => start({ books, urls: ['https://example.com'] }).ctx.measure(), /URL ではない/); assert.throws(() => start({ books: { [ID]: { ほか: [] } }, urls: [url(ID)] }).ctx.measure(), /読むシートがありません/);
});
test('シートに書く命令が無い', () => { assert.doesNotMatch(src, /setValue|appendRow|batchUpdate|Values\.(update|append|clear)|deleteRow|insertSheet|UrlFetchApp/); });
