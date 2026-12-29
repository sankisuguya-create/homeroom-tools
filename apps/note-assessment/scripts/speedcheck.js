/* speedcheck.js — 画面を開く・押す1回で、GAS のサービスを何回往復するかを数える（秒は手元で測れないので回数で見る）。
     node apps/note-assessment/scripts/speedcheck.js           上限を越えていないか
     node apps/note-assessment/scripts/speedcheck.js --count   数だけ出す（直す前後を比べる）
   1回の呼び出しごとに新しい文脈で動かす（GAS と同じで、変数は残らない。一時保存とシートは残る）。決まり：-/principles/gas-concurrency.md */
process.env.TZ = "Asia/Tokyo";
const fs = require("fs"), path = require("path"), vm = require("vm"), assert = require("assert");
const ROOT = path.resolve(__dirname, "..");
const CODE = ["src", "generated"].flatMap(d => fs.readdirSync(path.join(ROOT, d)).filter(f => f.endsWith(".gs")).map(f => path.join(ROOT, d, f)));
/* GAS は全ファイルの宣言を先に読む。Scale（記号の表）と Config を先にする */
const FIRST = ["Scale.gs", "Config.gs"];
CODE.sort((a, b) => (FIRST.indexOf(path.basename(b)) - FIRST.indexOf(path.basename(a))) || (a < b ? -1 : 1));
const SOURCE = CODE.map(f => fs.readFileSync(f, "utf8")).join("\n");
const T = "sensei@example.ed.jp", SUBJ = ["算数", "国語", "理科", "社会", "音楽", "図工", "体育", "道徳", "総合"], SYMS = ["A", "B", "A+", "C", "B+"];

function school(){
  const w = {cache: {}, c: {}, now: new Date("2026-11-10T10:00:00+09:00").getTime(), sheets: {
    "設定": [["キー", "値"], ["学級", "3年3組"], ["年度", 2026], ["開室時刻", "8:00"], ["ロック時刻", "16:00"], ["A下限", "A+"], ["C上限", "C+"], ["代表値", "後半の中央値"], ["後半の範囲", 3], ["教師メール", T], ["ふりかえり", true]],
    "教科マスタ": [["教科", "時数", "公開", "開始No"]].concat(SUBJ.map(s => [s, 60, true, 1])),
    "名簿": [["児童ID", "出席番号", "氏名", "メール"]].concat(Array.from({length: 29}, (_, i) => ["s" + (i + 1), i + 1, "児童" + (i + 1), "k" + (i + 1) + "@example.ed.jp"])),
    "単元マスタ": [["教科", "単元名", "開始No", "終了No", "色", "学期", "評価公開"]].concat(SUBJ.flatMap(s => [0, 1, 2, 3, 4, 5].map(u => [s, "単元" + (u + 1), u * 10 + 1, u * 10 + 10, u, 1 + (u >> 1), u < 2]))),
    "記録": [["教科", "児童ID", "No", "記号", "保存時刻", "更新者"]], "確定": [["教科", "児童ID", "種別", "対象", "値", "確定時刻"]],
    "メモ": [["種別", "教科", "対象", "キー", "値", "更新時刻"], ["ふりかえり", "算数", "s1", "単元1", "がんばった", ""]]
  }};
  SUBJ.forEach(s => { for(let i = 1; i <= 29; i++){ for(let n = 1; n <= 40; n++) w.sheets["記録"].push([s, "s" + i, n, SYMS[(i + n) % 5], new Date("2026-10-01T10:00:00+09:00"), ""]);
    [1, 2].forEach(u => w.sheets["確定"].push([s, "s" + i, "単元", "単元" + u, "A", ""])); } });
  return w;
}
/* 1回の呼び出し */
function call(w, email, name, ...args){
  const c = w.c = {cache: 0, sheet: 0, names: []};
  const sheet = n => { const v = w.sheets[n]; if(!v) return null;
    const range = (r = 1, col = 1, nr = v.length, nc = Math.max(...v.slice(0, 2).map(x => x.length))) => { const o = {
      getValues: () => { c.sheet++; c.names.push(n); return Array.from({length: nr}, (_, i) => Array.from({length: nc}, (_, j) => { const x = (v[r - 1 + i] || [])[col - 1 + j]; return x === undefined ? "" : x; })); },
      setValues: a => { a.forEach((row, i) => { const t = v[r - 1 + i] = v[r - 1 + i] || []; row.forEach((x, j) => { t[col - 1 + j] = x; }); }); return o; },
      setValue: x => { (v[r - 1] = v[r - 1] || [])[col - 1] = x; return o; }, setNumberFormat: () => o, clearContent: () => o }; o.getValue = () => o.getValues()[0][0]; return o; };
    return {getName: () => n, getDataRange: () => range(), getRange: range, getLastRow: () => v.length, getMaxRows: () => 20000, getMaxColumns: () => 26, getFrozenRows: () => 1,
      appendRow: r => v.push(r), deleteRows: (r, k) => v.splice(r - 1, k)}; };
  const ss = {getSheetByName: sheet, getSheets: () => Object.keys(w.sheets).map(sheet), getUrl: () => "u", getSpreadsheetTimeZone: () => "Asia/Tokyo", getOwner: () => ({getEmail: () => T})};
  const m = w.cache, big = v => { assert(Buffer.byteLength(String(v)) <= 100 * 1024, "一時保存の1件が100KBを越える"); return String(v); };
  const cs = {get: k => { c.cache++; return k in m ? m[k] : null; }, getAll: ks => { c.cache++; const o = {}; ks.forEach(k => { if(k in m) o[k] = m[k]; }); return o; },
    put: (k, v) => { c.cache++; m[k] = big(v); }, putAll: o => { c.cache++; Object.keys(o).forEach(k => { m[k] = big(o[k]); }); }, remove: k => { c.cache++; delete m[k]; }, removeAll: ks => { c.cache++; ks.forEach(k => delete m[k]); }};
  let held = false;
  class D extends Date { constructor(...a){ if(a.length) super(...a); else super(w.now); } static now(){ return w.now; } }
  const p = n => String(n).padStart(2, "0");
  const ctx = vm.createContext({console, Date: D, SpreadsheetApp: {getActive: () => ss}, CacheService: {getScriptCache: () => cs}, LockService: {getScriptLock: () => ({tryLock: () => { if(held) return false; if(w.onLock) w.onLock(); return (held = true); }, hasLock: () => held, releaseLock: () => { held = false; }})},
    PropertiesService: {getScriptProperties: () => ({getProperty: () => null, setProperty(){}, getProperties: () => ({})})}, ScriptApp: {getService: () => ({getUrl: () => "https://script.google.com/x/exec"})},
    Session: {getActiveUser: () => ({getEmail: () => email}), getScriptTimeZone: () => "Asia/Tokyo"}, Logger: {log(){}},
    Utilities: {formatDate: (d, tz, f) => f === "HH:mm" ? p(d.getHours()) + ":" + p(d.getMinutes()) : f === "yyyy-MM-dd" ? d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) : d.toISOString()}});
  vm.runInContext(SOURCE, ctx);
  return JSON.parse(JSON.stringify(ctx[name](...args)));
}
const KID = i => "k" + i + "@example.ed.jp";
const RUNS = [
  ["児童：開く", w => call(w, KID(3), "apiBoot"), 4, 0], ["児童：教科を替える", w => call(w, KID(3), "apiRead", "国語"), 4, 0], ["児童：1マス入れる", w => call(w, KID(3), "apiSave", "算数", 41, "A"), 10, 1],
  ["児童：時計の確認", w => call(w, KID(3), "apiTick"), 2, 0], ["先生：開く", w => call(w, T, "apiTeacherBoot"), 8, 1], ["先生：単元の表", w => call(w, T, "apiUnitTable", "算数", "単元4"), 3, 0],
  ["先生：1マス直す", w => call(w, T, "apiSaveAsUnit", "算数", "単元4", "s5", 33, "A"), 12, 2], ["先生：期末評定", w => call(w, T, "apiTermTable", "算数", 0), 3, 0], ["先生：今週の気づき", w => call(w, T, "apiDashboard", "算数"), 5, 0], ["先生：個人カルテ", w => call(w, T, "apiStudentCarte", "s5"), 5, 0]
];
const warm = () => { const w = school(); call(w, T, "apiTeacherBoot"); call(w, T, "apiDashboard", "算数"); call(w, T, "apiUnitTable", "算数", "単元1"); return w; };
if(process.argv.includes("--count")){
  RUNS.forEach(([label, f]) => { const w = warm(); const r = f(w); assert(r.ok, label + JSON.stringify(r).slice(0, 200)); console.log(label.padEnd(12, "　"), "一時保存の往復", String(w.c.cache).padStart(4), "／シートを読む", w.c.sheet, w.c.names.join(" ")); });
  process.exit(0);
}

let bad = 0;
const t = (label, f) => { try { f(); console.log("  ○ " + label); } catch(e){ bad++; console.log("  × " + label + "  → " + e.message); } };
RUNS.forEach(([label, f, max, maxSheet]) => t(label + "：一時保存" + max + "回・シート" + maxSheet + "回まで", () => { const w = warm(), r = f(w); assert(r.ok, JSON.stringify(r)); assert(w.c.cache <= max, "一時保存 " + w.c.cache + "回"); assert(w.c.sheet <= maxSheet, "シート " + w.c.sheet + "回 (" + w.c.names.join(" ") + ")"); }));
t("一時保存が空でも、開く内容は同じ", () => { const w = warm(), a = call(w, KID(3), "apiBoot"); w.cache = {}; assert.deepStrictEqual(call(w, KID(3), "apiBoot"), a);
  const b = call(w, T, "apiTeacherBoot"); assert.strictEqual(b.latestUnits["算数"], "単元4"); w.cache = {}; assert.deepStrictEqual(call(w, T, "apiTeacherBoot"), b); });
t("先生が変えた設定・マスタ・見出し・転出・採用は、次の呼び出しから効く", () => { const w = warm();
  const s = call(w, T, "apiSaveRule", {lock: "17:30", aFrom: "A++"}); assert.deepStrictEqual(s.lock, {h: 17, m: 30}); assert.deepStrictEqual(call(w, KID(3), "apiBoot").lock, {h: 17, m: 30});
  assert.strictEqual(call(w, T, "apiSaveSubject", "国語", 70, false, 1).subjects["国語"].open, false); assert(!call(w, KID(3), "apiBoot").subjects.includes("国語"));
  call(w, T, "apiSaveRule", {showLessonTitle: true}); call(w, T, "apiSaveLessonTitle", "算数", 5, "めあて"); assert.strictEqual(call(w, KID(3), "apiRead", "算数").lessonTitles["5"], "めあて");
  assert(call(w, T, "apiAdopt", "算数", "単元1", "s3", "A+").ok); assert.strictEqual(call(w, T, "apiUnitTable", "算数", "単元1").rows.find(r => r.id === "s3").final, "A+");
  const m = call(w, T, "apiSaveMove", "s3", "out", "2026-10-31"); assert.strictEqual(m.moves[2].out, "2026-10-31"); assert.strictEqual(call(w, KID(3), "apiBoot").ok, false); });
t("保存した記号は、次に開いた時に出る。学級の集計も新しくなる", () => { const w = warm(); assert(call(w, KID(3), "apiSave", "算数", 41, "A+").ok);
  assert.strictEqual(call(w, KID(3), "apiRead", "算数").rows[40].sym, "A+"); assert.strictEqual(call(w, T, "apiRead", "算数").avg["41"].n, 1); });
t("児童がロックを待っている間に先生が出した解除は、その保存に効く", () => { const w = warm();
  assert.strictEqual(call(w, KID(3), "apiSave", "算数", 1, "C").ok, false);
  w.onLock = () => { w.onLock = null; const c = w.c; assert(call(w, T, "apiSetUnlock", "student", "", "s3", true).ok); w.c = c; };
  assert(call(w, KID(3), "apiSave", "算数", 1, "C").ok); });
console.log(bad ? "\n× " + bad + " 件だめだった" : "\n○ ぜんぶ通った"); process.exit(bad ? 1 : 0);
