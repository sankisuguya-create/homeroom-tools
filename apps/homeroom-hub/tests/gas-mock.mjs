// GAS の代わり。シートは文字の2次元の配列で持ち、書き込む命令が呼ばれたら記録する
import fs from 'node:fs';
import vm from 'node:vm';
const assertShape = (v, h, w) => { if (v.length !== h || v.some(a => a.length !== w)) throw new Error('行と列の数が違います'); };
export function makeGas(code, { books = {}, props = {}, html = '', pages = distPages(), self = 'http://hub.test/', now = null, script = {}, loader = 2, rel = {}, kept = {} } = {}) {
  const wrote = [];
  class Out { constructor(s) { this.s = s; } getContent() { return this.s; } setTitle(t) { this.title = t; return this; } addMetaTag() { return this; } setFaviconUrl(u) { this.icon = u; return this; } }
  const cellOf = v => String(v ?? '');
  const sheet = (id, n, rows) => {
    const put = (r, c, v) => { while (rows.length < r) rows.push([]); const a = rows[r - 1]; while (a.length < c) a.push(''); a[c - 1] = cellOf(v); };
    const trim = () => { while (rows.length && rows[rows.length - 1].every(x => x === '')) rows.pop(); };
    const mark = () => { wrote.push(id + '/' + n); };
    return {
      getLastRow: () => rows.length, getLastColumn: () => Math.max(0, ...rows.map(r => r.length)), getMaxRows: () => Math.max(rows.length, 40), insertRowsAfter: () => {}, getMaxColumns: () => Math.max(26, ...rows.map(r => r.length)), insertColumnsAfter: () => {},
      getDataRange: () => { const h = Math.max(1, rows.length), w = Math.max(1, ...rows.map(r => r.length)); return { getDisplayValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => cellOf((rows[i] || [])[j]))) }; },
      getRange: (r, c, h = 1, w = 1) => ({
        getDisplayValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => cellOf((rows[r - 1 + i] || [])[c - 1 + j]))),
        setValues: v => { assertShape(v, h, w); v.forEach((a, i) => a.forEach((x, j) => put(r + i, c + j, x))); trim(); mark(); },
        getValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => (rows[r - 1 + i] || [])[c - 1 + j] ?? '')),
        setNumberFormat: () => {},
        canEdit: () => !(books[id].$view || []).includes(n),
        getFormulas: () => Array.from({ length: h }, () => Array(w).fill('')),
        setValue: v => { put(r, c, v); mark(); },
        clearContent: () => { for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) if (rows[r - 1 + i]) rows[r - 1 + i][c - 1 + j] = ''; trim(); mark(); }
      })
    };
  };
  const RealDate = Date;
  class FakeDate extends RealDate { constructor(...a) { super(...(a.length || !now ? a : [now])); } }
  const ctx = vm.createContext({
    Math, JSON, Object, Array, String, Number, RegExp, Error, console, Date: FakeDate,
    HtmlService: { createHtmlOutput: s => new Out(s) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => script[k] || null }), getUserProperties: () => ({ getProperties: () => ({ ...props }), setProperties: o => Object.assign(props, o), setProperty: (k, v) => { props[k] = v; }, deleteProperty: k => { delete props[k]; } }) },
    ScriptApp: { getService: () => ({ getUrl: () => self }) },
    CacheService: { getUserCache: () => ({ getAll: l => Object.fromEntries(l.filter(k => k in kept).map(k => [k, kept[k]])), putAll: (o, sec) => { if (sec > 21600) throw new Error('長すぎる'); Object.assign(kept, o); }, removeAll: l => l.forEach(k => { delete kept[k]; }) }) },
    LockService: { getUserLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    Utilities: { formatDate: (d, z, f) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: z, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d).map(x => [x.type, x.value])); return f === 'yyyy-MM-dd' ? `${p.year}-${p.month}-${p.day}` : `${+p.hour}:${p.minute}`; } },
    SpreadsheetApp: { flush: () => {}, create: n => { const id = 'made' + '0'.repeat(20) + Object.keys(books).filter(k => k.startsWith('made')).length; books[id] = { $name: n, 'シート1': [] }; wrote.push(id + '/new'); return ctx.SpreadsheetApp.openById(id); }, openById: id => { if (!books[id]) throw new Error('You do not have permission'); const bk = { getId: () => id, getSheets: () => Object.keys(books[id]).filter(n => n !== '$name').map(n => ({ setName: m => { books[id][m] = books[id][n]; delete books[id][n]; } })), insertSheet: n => { books[id][n] = []; wrote.push(id + "/+" + n); return bk.getSheetByName(n); }, getName: () => books[id].$name || '', getSheetByName: n => { if (!books[id][n]) return null; const s = sheet(id, n, books[id][n]); s.copyTo = () => ({ setName: m => { books[id][m] = books[id][n].map(r => [...r]); wrote.push(id + '/' + m); } }); return s; } }; return bk; } }
  });
  /* 読み込み係（Loader.gs）の代わり。本物の読み込み係は tests/loader.test.mjs で試す */
  Object.assign(ctx, { HUB_NOW: { rel: { ver: 'f'.repeat(40), at: '2026-12-27T01:00:00Z', ...rel }, fresh: rel.fresh }, hubPackText_: () => '@hub{}控え@end', HUB_LOADER: loader, hubFile_: n => n === 'Index' ? html : pages[n], hubCall: (ver, n, a) => ctx[n](...a) });
  vm.runInContext(code, ctx);
  ctx.doGet = ctx.hubOpen_;
  return { ctx, props, wrote, kept };
}
export const distCode = () => fs.readFileSync(new URL('../dist/auto/server.js', import.meta.url), 'utf8');
export const distPages = () => Object.fromEntries(['Clock', 'Group'].map(n => [n, fs.readFileSync(new URL('../dist/auto/' + n + '.html', import.meta.url), 'utf8')]));
export const distHtml = () => fs.readFileSync(new URL('../dist/auto/Index.html', import.meta.url), 'utf8');

// 架空の学級（30人）。名前は「児童01」の形だけを使う
const no = i => String(i).padStart(2, '0');
export function sampleBook(day = '2026-05-12') {
  const kids = Array.from({ length: 30 }, (_, i) => i + 1);
  return {
    '名簿': [['メールアドレス', '学年', '組', '番号', '氏名'], ...kids.map(i => [`s${no(i)}@example.com`, '3', '1', String(i), '児童' + no(i)])],
    '転入転出': [['番号', '最初に登校した日', '最後に登校する日'], ['30', '', '2026-05-01']],
    '品目': [['枠', '名前', 'アイコン', 'いつも出す', '色']],
    '日の品目': [['日付', '枠', '名前'], [day, '1', '漢字ドリル'], [day, '2', '計算ドリル']],
    '記録': [['日付', '番号', '枠1', '枠2'], ['2026-05-11', '1', '忘', ''],
      ...kids.filter(i => ![5, 12, 18].includes(i)).map(i => [day, String(i), '○ 8:12', i === 26 ? '忘' : i === 9 ? '*休' : '○ 8:13'])],
    '欠席': [['日付', '番号'], [day, '18'], ['2026-05-11', '5']],
    '設定': [['項目', '値'], ['校内のIP', '203.0.113.5']],
    '免除': [['開始日', '終了日', '番号', '枠', 'メモ'], ['', '', '12', '2', '']],
    '一回の提出物': [['ID', '名前', '締切', 'タグ', '作成日', '完了日', '通知の確認', '提出済みの番号', '対象外の番号'],
      ['f1', '懇談の希望', '', '', '2026-05-01', '', '', kids.slice(0, 20).join(','), ''], ['f2', '集金', '', '', '2026-05-02', '', '', kids.join(','), ''], ['f3', '保険', '', '', '2026-05-02', '2026-05-09', '済', '1', ''], ['f4', '去年', '', '', '2025-05-02', '', '', '1', '']]
  };
}
