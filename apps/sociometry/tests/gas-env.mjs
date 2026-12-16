// Code.gs を Node の vm で読む。サーバーが見る形に近づけるため、コメントを消した形でも読める（principles/gas-javascript-notes.md §2）
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

export const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
export const read = (f) => fs.readFileSync(path.join(SRC, f), 'utf8');
export const stripComments = (h) => h.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '');

/* ---------- 模擬のスプレッドシート ---------- */
// サーバーの呼び出しの数（実物では1回ごとに通信がある）。loadCode のたびに数え直す
let calls = { read: 0, openById: 0, getActive: 0 };
const chain = new Proxy({}, { get: () => () => chain });   // setFontWeight などの書式は何もしない

function a1(ref) {
  const m = /^([A-Z]+)(\d+)$/.exec(ref);
  if (!m) throw new Error('模擬は1セルの A1 表記だけ: ' + ref);
  let c = 0; for (const ch of m[1]) c = c * 26 + (ch.charCodeAt(0) - 64);
  return [parseInt(m[2], 10), c];
}

export class FakeSheet {
  constructor(name, rows = []) { this.name = name; this.g = rows.map(r => r.slice()); }
  cell(r, c) { return (this.g[r - 1] || [])[c - 1] ?? ''; }
  put(r, c, v) { while (this.g.length < r) this.g.push([]); const row = this.g[r - 1]; while (row.length < c) row.push(''); row[c - 1] = v; }
  getLastRow() {
    for (let i = this.g.length; i > 0; i--) if (this.g[i - 1].some(v => v !== '' && v != null)) return i;
    return 0;
  }
  getLastColumn() { return Math.max(0, ...this.g.map(r => { for (let i = r.length; i > 0; i--) if (r[i - 1] !== '' && r[i - 1] != null) return i; return 0; })); }
  getDataRange() { return this.getRange(1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
  getRange(r, c, nr = 1, nc = 1) {
    if (typeof r === 'string') [r, c] = a1(r);
    const sh = this;
    let px;
    const rg = {
      getValues: () => { calls.read++; return Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => sh.cell(r + i, c + j))); },
      getValue: () => { calls.read++; return sh.cell(r, c); },
      setValues: (v) => { if (v.length !== nr || v.some(x => x.length !== nc)) throw new Error('setValues の大きさが合わない'); v.forEach((row, i) => row.forEach((x, j) => sh.put(r + i, c + j, x))); return px; },
      setValue: (x) => { sh.put(r, c, x); return px; },
      clearContent: () => { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) sh.put(r + i, c + j, ''); return px; },
    };
    px = new Proxy(rg, { get: (t, k) => (k in t ? t[k] : () => px) });
    return px;
  }
  setColumnWidth() {} setColumnWidths() {}
}

// webapp: ウェブアプリから開いた時の形（開いているシートが無く、覚えた ID で開く）
export function loadCode({ strip = false, sheets = {}, file = null, webapp = false } = {}) {
  calls = { read: 0, openById: 0, getActive: 0 };
  let code = file ? fs.readFileSync(file, 'utf8') : read('Code.gs');
  if (strip) code = stripComments(code);
  const book = {};
  Object.entries(sheets).forEach(([n, rows]) => { book[n] = new FakeSheet(n, rows); });
  const ss = { getSheetByName: (n) => book[n] || null, setActiveSheet() {}, getId: () => 'SSID', getUrl: () => 'https://docs.google.com/spreadsheets/d/SSID' };
  const ctx = {
    console,
    SpreadsheetApp: { getActive: () => { calls.getActive++; return webapp ? null : ss; }, openById: (id) => { calls.openById++; if (id !== 'SSID') throw new Error('模擬：ID が違う'); return ss; },
      flush() {}, newDataValidation: () => chain, getUi: () => chain },
    LockService: { getDocumentLock: () => ({ waitLock() {}, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => (webapp ? 'SSID' : null), setProperty() {} }) },
    ScriptApp: { getService: () => ({ getUrl: () => 'https://script.google.com/macros/s/TEST/exec' }) },
    Session: { getScriptTimeZone: () => 'Asia/Tokyo' },
    Utilities: { formatDate: () => '12/16 21:05' },
    HtmlService: chain,
  };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  ctx.__book = book;
  ctx.__calls = () => ({ ...calls });
  return ctx;
}

// テンプレートの <?!= include_('X') ?> を、X.html の中身で置き換える（サーバーの evaluate と同じ結果にする）
export const resolveIncludes = (h) => h.replace(/<\?!= include_\('(\w+)'\) \?>/g, (_, n) => read(n + '.html'));
