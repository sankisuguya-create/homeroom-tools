// GAS の各サービス（SpreadsheetApp・PropertiesService・LockService・Session・DriveApp・HtmlService）を
// メモリ上で真似る部品。tests/gas.test.mjs と tests/gas-ui.test.mjs が使う。
import vm from 'node:vm';
import crypto from 'node:crypto';

export function makeGas(src) {
  const files = { DOC1234567890abcdefghijXYZ: '10月2日 休み時間の件' };
  const store = {};
  let nextId = 1;
  class Range {
    constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr, nc }); }
    // 本物のスプレッドシートと同じく、数字だけの文字は数値に変える（書式なしテキストの列を除く）。先頭の0が落ちるのを試験で再現する
    setValues(v) { for (let i = 0; i < this.nr; i++) { const r0 = this.r - 1 + i, row = this.sh.data[r0] || (this.sh.data[r0] = []); for (let j = 0; j < this.nc; j++) { let x = v[i][j]; const fm = (this.sh.fmt[r0] || {})[this.c - 1 + j]; if (r0 > 0 && typeof x === 'string' && /^\d+$/.test(x) && fm !== '@') x = Number(x); row[this.c - 1 + j] = x; } } return this; }
    setNumberFormat(f) { for (let i = 0; i < this.nr; i++) { const r0 = this.r - 1 + i, m = this.sh.fmt[r0] || (this.sh.fmt[r0] = {}); for (let j = 0; j < this.nc; j++) m[this.c - 1 + j] = f; } return this; }
    setValue(x) { return this.setValues([[x]]); }
    getValues() { const out = []; for (let i = 0; i < this.nr; i++) { const row = this.sh.data[this.r - 1 + i] || []; const o = []; for (let j = 0; j < this.nc; j++) o.push(row[this.c - 1 + j] ?? ''); out.push(o); } return out; }
  }
  class Sheet {
    constructor(name) { this.name = name; this.data = []; this.fmt = {}; }
    getName() { return this.name; }
    width() { return Math.max(0, ...this.data.map(r => r.length)); }
    getDataRange() { return new Range(this, 1, 1, this.data.length, this.width()); }
    getRange(r, c, nr = 1, nc = 1) { return new Range(this, r, c, nr, nc); }
    getLastRow() { return this.data.length; }
    getLastColumn() { return this.width(); }
    appendRow(row) { this.data.push(row.slice()); return this; }
    deleteRow(r) { this.data.splice(r - 1, 1); }
    deleteRows(r, n) { this.data.splice(r - 1, n); }
  }
  class SS {
    constructor(name) { this.id = 'ss' + nextId++; this.name = name; this.sheets = {}; }
    getId() { return this.id; } getUrl() { return 'mock://' + this.id; }
    getSheetByName(n) { return this.sheets[n] || null; }
    insertSheet(n) { return (this.sheets[n] = new Sheet(n)); }
    getSheets() { return Object.values(this.sheets); }
  }
  const props = {};
  const cache = {};
  // ドライブ：共有の状態（sharing・editors・viewers）を持つファイルとフォルダ。テストから drive.share で変えられる
  const drive = {
    meta: {}, folders: {}, triggers: [], seq: 1,
    iter: a => { let i = 0; return { hasNext: () => i < a.length, next: () => a[i++] }; },
    m: id => (drive.meta[id] = drive.meta[id] || { sharing: 'PRIVATE', editors: [], viewers: [], trashed: false, created: new Date(Date.now() + drive.seq++) }),
    wrap: (id, name) => {
      const m = drive.m(id);
      return {
        getId: () => id, getName: () => name(), getUrl: () => 'mock://' + id, getSharingAccess: () => m.sharing,
        getEditors: () => m.editors.map(e => ({ getEmail: () => e })), getViewers: () => m.viewers.map(e => ({ getEmail: () => e })),
        getDateCreated: () => m.created, setTrashed: t => { m.trashed = t; },
        makeCopy: (n, folder) => { const cid = 'copy' + drive.seq++; drive.copies[cid] = n; if (folder) folder._files.push(cid); return drive.file(cid); }
      };
    },
    copies: {},
    file: id => {
      if (files[id]) return drive.wrap(id, () => files[id]);
      if (store[id]) return drive.wrap(id, () => store[id].name);
      if (drive.copies[id]) return drive.wrap(id, () => drive.copies[id]);
      if (id === 'SCRIPT1') return drive.wrap(id, () => 'script');
      return null;
    },
    folder: n => {
      const id = 'folder' + drive.seq++, f = drive.wrap(id, () => n);
      f.createFile = blob => { const fid = 'PH' + drive.seq++; const o = { getId: () => fid, blob, setTrashed: v => { o.trashed = v; }, getBlob: () => ({ getContentType: () => blob.type, getBytes: () => blob.bytes }) }; (drive.icons ||= {})[fid] = o; return o; };
      f._files = []; f.getFiles = () => drive.iter(f._files.filter(c => !drive.m(c).trashed).map(c => drive.file(c)));
      return (drive.folders[id] = f);
    },
    share: (id, o) => Object.assign(drive.m(id), o),
    live: () => Object.keys(drive.copies).filter(c => !drive.m(c).trashed)
  };
  const env = {
    user: 'tanaka@edu.nishi.or.jp',
    owner: 'tanaka@edu.nishi.or.jp', // スクリプトの所有者（自分として実行の「自分」）
    SpreadsheetApp: { create: n => { const s = new SS(n); store[s.id] = s; return s; }, openById: id => store[id], flush: () => {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    DriveApp: {
      getFileById: id => { const f = drive.file(id) || (drive.icons || {})[id]; if (!f) throw new Error('no access'); return f; },
      getFolderById: id => { const f = drive.folders[id]; if (!f) throw new Error('見つかりません'); return f; },
      getFoldersByName: n => drive.iter(Object.values(drive.folders).filter(f => f.getName() === n)),
      createFolder: n => drive.folder(n),
      createFile: blob => { const id = 'ICON' + Object.keys(drive.icons ||= {}).length; const f = { getId: () => id, setSharing: (a, p) => { f.sharing = [a, p]; }, setTrashed: v => { f.trashed = v; } }; drive.icons[id] = f; return f; },
      Access: { DOMAIN_WITH_LINK: 'DOMAIN_WITH_LINK', ANYONE_WITH_LINK: 'ANYONE_WITH_LINK' }, Permission: { VIEW: 'VIEW' }
    },
    ScriptApp: {
      getScriptId: () => 'SCRIPT1',
      getProjectTriggers: () => drive.triggers.map(h => ({ getHandlerFunction: () => h })),
      WeekDay: { SUNDAY: 'SUNDAY' },
      newTrigger: h => { const b = { timeBased: () => b, everyWeeks: () => b, everyDays: () => b, everyMinutes: () => b, onWeekDay: () => b, atHour: () => b, create: () => { drive.triggers.push(h); return b; } }; return b; }
    },
    CacheService: { getScriptCache: () => ({ get: k => { cache.__gets = (cache.__gets || 0) + 1; return cache[k] ?? null; }, put: (k, v) => { cache.__puts = (cache.__puts || 0) + 1; cache[k] = v; }, remove: k => { delete cache[k]; },
      getAll: ks => { cache.__gets = (cache.__gets || 0) + 1; const o = {}; ks.forEach(k => { if (cache[k] != null) o[k] = cache[k]; }); return o; },
      putAll: o => { cache.__puts = (cache.__puts || 0) + 1; Object.keys(o).forEach(k => { cache[k] = o[k]; }); }, removeAll: ks => { ks.forEach(k => { delete cache[k]; }); } }) },
    Utilities: {
      formatDate: d => d.toISOString().slice(0, 10),
      getUuid: () => crypto.randomUUID(),
      base64Decode: b => Array.from(Buffer.from(b, 'base64')), base64Encode: a => Buffer.from(a.map(x => x & 255)).toString('base64'), newBlob: (bytes, type, name) => ({ bytes, type, name }),
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (alg, s) => Array.from(crypto.createHash('sha256').update(String(s), 'utf8').digest()).map(b => b > 127 ? b - 256 : b)
    },
    HtmlService: { createHtmlOutput: h => ({ h, setTitle() { return this; } }), createHtmlOutputFromFile: f => ({ f, setTitle() { return this; }, addMetaTag() { return this; }, setFaviconUrl(u) { this.icon = u; return this; } }) },
    console
  };
  env.Session = { getActiveUser: () => ({ getEmail: () => env.user }), getEffectiveUser: () => ({ getEmail: () => env.owner }) };
  const ctx = vm.createContext(env);
  vm.runInContext(src, ctx);
  const call = (fn, ...a) => JSON.parse(ctx[fn](...a));
  const db = () => store[props.CLASS_SPLIT_DB_ID];
  return { ctx, env, call, db, drive, props, cache };
}

