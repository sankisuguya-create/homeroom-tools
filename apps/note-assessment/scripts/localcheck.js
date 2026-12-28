/* ==================================================================
   localcheck.js — GAS に貼る前に、手元で .gs を動かして確かめる。

     node apps/note-assessment/scripts/localcheck.js

   Apps Script の API（SpreadsheetApp・CacheService・Session）を偽物に
   差し替えて、全 .gs を1つのスコープに読み込んで走らせる。GAS も同じく
   全ファイルが1つのスコープを共有するので、ファイル間の参照ずれもここで出る。
   Google のアカウントが要らないので、直すたびに回せる。
================================================================== */
/* Date を1つも作る前にタイムゾーンを固定する。GAS 側は appsscript.json の
   "timeZone": "Asia/Tokyo" が同じ役目をする。ここがずれるとロックの境界が
   まるごとずれるので、検査も同じ時間帯で回す。 */
process.env.TZ = "Asia/Tokyo";

const fs = require("fs"), path = require("path"), vm = require("vm");

/* 偽の CacheService。getAll は本物にもある（見つかった鍵だけ返す）。 */
const CACHE = (function(){
  const m = new Map();
  return {
    get:    k => (m.has(k) ? m.get(k) : null),
    put:    (k, v) => m.set(k, v),
    putAll: o => Object.keys(o).forEach(k => m.set(k, o[k])),
    getAll: ks => { const o = {}; ks.forEach(k => { if(m.has(k)) o[k] = m.get(k); }); return o; },
    remove: k => m.delete(k),
    removeAll: ks => ks.forEach(k => m.delete(k)),
    _clear: () => m.clear()
  };
})();
const APP_ROOT = path.resolve(__dirname, "..");
const SRC_DIR = path.join(APP_ROOT, "src");
const GENERATED_DIR = path.join(APP_ROOT, "generated");
function gasPath(name){
  const source = path.join(SRC_DIR, name);
  const generated = path.join(GENERATED_DIR, name);
  if(fs.existsSync(source)) return source;
  if(fs.existsSync(generated)) return generated;
  throw new Error("GASファイルが見つからない: " + name);
}
const readGas = name => fs.readFileSync(gasPath(name), "utf8");

/* ---- 偽のシート ---- */
const SHEETS = {
  "設定": [["キー","値"],
    ["学級","3年3組"],["年度",2026],["開室時刻","8:00"],["ロック時刻","16:00"],
    ["A下限","A+"],["C上限","C+"],["代表値","後半の中央値"],["後半の範囲",3],
    ["Y解放",false],["Dを含める",true],["Cを含める",true],["教師メール","sensei@example.ed.jp"]],
  /* SETUP_SHEETS と同じ4列（「公開」が3列目・「開始No」が4列目。
     Master.gs は列位置で読むので、ヘッダに無くても動くが検査は正しい形で）。
     社会は開始Noを21にして from≠1 の経路を通す。 */
  "教科マスタ": [["教科","時数","公開","開始No"],
    ["算数",70,true,1],["国語",60,true,1],["体育",105,false,1],["社会",70,false,21]],
  /* 「3人以上が入れた授業を済んだとみなす」を試すには、名簿が3人以上要る。 */
  "名簿": [["児童ID","出席番号","氏名","メール"],
    ["s01",1,"あおい","aoi@example.ed.jp"],
    ["s02",2,"いつき","itsuki@example.ed.jp"],
    ["s03",3,"うみ","umi@example.ed.jp"],
    ["s09",9,"さくら","sakura@example.ed.jp"]],
  "単元マスタ": [["教科","単元名","開始No","終了No","色","学期","評価公開"],
    ["算数","九九の表とかけ算",1,14,0,1,true],
    ["算数","わり算",15,30,1,1,false],
    ["算数","たし算とひき算の筆算",31,48,2,2,false],
    ["算数","時こくと時間",49,70,3,3,false],
    ["体育","体つくり運動",1,12,0,1,false]],
  "記録": [["教科","児童ID","No","記号","保存時刻","更新者"]],
  "確定": [["教科","児童ID","種別","対象","値","確定時刻"]]
};

/* 偽の LockService。保持状態を持つ（hasLock は GAS 本物にもある）。
   同じ実行で2度目の tryLock は断る形にしてある。 */
const LOCK_FAKE = () => {
  let held = false;
  return { tryLock: () => { if(held) return false; held = true; return true; },
           hasLock: () => held, releaseLock(){ held = false; } };
};

let CURRENT_EMAIL = "sakura@example.ed.jp";
const alerts = [];
let sheetReads = 0;            // 記録シートを頭からなめた回数
let finalReads = 0;            // 確定シートを頭からなめた回数

/* 枠の行数（getMaxRows）。本物のシートは中身とは別に枠を持ち、
   getRange が枠の外を指すと例外、固定行より下を枠ごと全部消すのも例外。
   最初から入っているシートは「appendRow で育って枠＝中身」の形にしておく
   （いちばん厳しい形。年度の途中のシートはこうなっている）。
   insertSheet で作ったシートは本物と同じ1000行。 */
const MAXR = {};
Object.keys(SHEETS).forEach(n => { MAXR[n] = SHEETS[n].length; });
const maxOf = n => Math.max(MAXR[n] || 0, (SHEETS[n] || []).length);
const isEmptyRow = r => !r || r.every(x => x === "" || x === null || x === undefined);

/* 書ける偽シート。記録と確定は実際に行が増減するので、そこまで真似る。 */
function fakeSheet(name){
  const v = SHEETS[name];
  if(!v) return null;
  const outside = (row, nRow) => {
    if(row + (nRow || 1) - 1 > maxOf(name))
      throw new Error("範囲の座標がシートの範囲外です（" + name + " " + row + "〜" +
                      (row + (nRow || 1) - 1) + "行／枠 " + maxOf(name) + "行）");
  };
  const chain = {setValues(){ return this; }, setFontWeight(){ return this; },
                 setBackground(){ return this; }, setNumberFormat(){ return this; }};

  function range(row, col, nRow, nCol){
    if(row === undefined) return Object.assign({getValues: () => v.map(r => r.slice())}, chain);
    const r0 = row - 1, c0 = col - 1;
    outside(row, nRow);
    return {
      getValues(){
        if(name === "記録" && row === 2 && nCol === 6) sheetReads++;
        if(name === "確定" && row === 2 && nCol === 6) finalReads++;
        const out = [];
        for(let i = 0; i < nRow; i++){
          const src = v[r0 + i] || [];
          out.push(src.slice(c0, c0 + nCol));
        }
        return out;
      },
      getValue(){ const src = v[r0] || []; return src[c0]; },
      setValue(x){ while(v.length <= r0) v.push([]); v[r0][c0] = x; return this; },
      setValues(vals){
        for(let i = 0; i < vals.length; i++){
          while(v.length <= r0 + i) v.push([]);
          for(let j = 0; j < vals[i].length; j++) v[r0 + i][c0 + j] = vals[i][j];
        }
        return this;
      },
      /* 中身だけ消す。末尾の空行は中身の行数（getLastRow）に数えない。 */
      clearContent(){
        for(let i = 0; i < (nRow || 1); i++) if(v[r0 + i]) v[r0 + i] = [];
        while(v.length > 1 && isEmptyRow(v[v.length - 1])) v.pop();
        return this;
      },
      setFontWeight(){ return this; }, setBackground(){ return this; },
      setNumberFormat(){ return this; }
    };
  }
  const del = (r, n) => {
    if(maxOf(name) - n <= 1) throw new Error("固定されていない行をすべて削除することはできません（" + name + "）");
    MAXR[name] = maxOf(name) - n;
    v.splice(r - 1, n);
  };

  return {
    __name: name,
    getDataRange: () => range(),
    getRange: range,
    setFrozenColumns(){},
    getLastRow: () => v.length,
    getMaxRows: () => maxOf(name),
    getMaxColumns: () => 26,
    getFrozenRows: () => 1,
    insertRowsAfter: (after, n) => { MAXR[name] = maxOf(name) + n; },
    /* 枠が尽きていれば枠を1行広げる（本物の appendRow と同じ） */
    appendRow: r => { v.push(r.slice()); if(v.length > maxOf(name)) MAXR[name] = v.length; },
    deleteRow: n => del(n, 1),
    deleteRows: (r, n) => del(r, n),
    setFrozenRows(){}, autoResizeColumns(){}
  };
}

const sandbox = {
  console,
  Date, Math, JSON, String, Number, Object, Array, isNaN, parseInt, parseFloat,
  SpreadsheetApp: {
    getActive: () => ({
      getUrl: () => "https://docs.google.com/spreadsheets/d/TEST/edit",
      getSpreadsheetTimeZone: () => "Asia/Tokyo",
      setSpreadsheetTimeZone: () => {},
      getSheetByName: fakeSheet,
      getSheets: () => Object.keys(SHEETS).map(n => ({ getName: () => n })),
      getOwner: () => ({ getEmail: () => "sensei@example.ed.jp" }),
      deleteSheet: sh => { if(sh && sh.__name) delete SHEETS[sh.__name]; },
      insertSheet: n => { SHEETS[n] = [[]]; MAXR[n] = 1000; return fakeSheet(n) || {
        getRange: () => ({setValues(){return this;},setFontWeight(){return this;},
                          setBackground(){return this;},setNumberFormat(){return this;}}),
        getLastRow: () => 1, setFrozenRows(){}, autoResizeColumns(){} }; }
    }),
    getUi: () => ({ alert: m => alerts.push(m),
      prompt: (t, m) => ({ getResponseText: () => "", getSelectedButton: () => "ok" }),
      ButtonSet: { YES_NO: "yn", OK_CANCEL: "oc" }, Button: { YES: "y", OK: "ok" } })
  },
  /* 本物と同じく、呼ぶたびに同じ入れ物を返す。
     毎回まっさらな Map を返していたので、キャッシュの経路が
     一度も試されていなかった。 */
  CacheService: { getScriptCache: () => CACHE },
  Session: { getActiveUser: () => ({ getEmail: () => CURRENT_EMAIL }),
             getScriptTimeZone: () => "Asia/Tokyo" },
  Logger: { log: () => {} },
  ScriptApp: { getService: () => ({ getUrl: () => "https://script.google.com/a/macros/x/exec" }) },
  Utilities: { formatDate: (d, tz, fmt) => {
    const p = n => String(n).padStart(2, "0");
    if(fmt === "HH:mm") return p(d.getHours()) + ":" + p(d.getMinutes());
    if(fmt === "yyyy-MM-dd") return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
    return d.toISOString();
  } },
  LockService: { getScriptLock: LOCK_FAKE },
  HtmlService: {
    createHtmlOutputFromFile: n => ({
      getContent: () => readGas(n + ".html") })
  }
};
sandbox.SHEETS_LEN = () => SHEETS["記録"].length;
sandbox.LOCK_FAKE  = LOCK_FAKE;
sandbox.SH_HAS   = n => !!SHEETS[n];
sandbox.SH_COUNT = n => (SHEETS[n] ? 1 : 0);
sandbox.CURRENT_EMAIL_STUDENT = () => { CURRENT_EMAIL = "sakura@example.ed.jp"; };
sandbox.SHEET_READS = () => sheetReads;
sandbox.FINAL_READS = () => finalReads;
/* 検査の式の中で CURRENT_EMAIL に代入しても、偽の Session が見ているのは
   こちら側の変数なので効かない。差し替えはこの関数を通す。
   as() と違ってキャッシュは消さない（キャッシュの効きを見る検査があるため）。 */
sandbox.BE = e => { CURRENT_EMAIL = e; };
sandbox.ev_clear = () => { CACHE._clear(); };
vm.createContext(sandbox);

/* ---- 全 .gs を1つのスコープへ。GAS と同じ形。 ---- */
const order = ["Scale.gs","Config.gs","Roster.gs","Master.gs","Lock.gs","Hours.gs",
               "Store.gs","Aggregate.gs","Api.gs","Export.gs","Code.gs","Setup.gs"];
const files = [...fs.readdirSync(SRC_DIR), ...fs.readdirSync(GENERATED_DIR)]
  .filter(f => f.endsWith(".gs"));
files.forEach(f => { if(order.indexOf(f) < 0) order.push(f); });

let ng = 0;

/* GAS と同じで、トップレベルの const はコンテキストのプロパティにならない
   （後続のファイルからは見えるが、外からは見えない）。式として評価して確かめる。 */
/* GAS は呼び出しごとに変数が消える。1回の中で使い回す分（Config.gs の kept_）も、式ごとに捨てる */
const ev = expr => vm.runInContext("typeof resetKept_ === 'function' && resetKept_();" + expr, sandbox);
const ok = (label, expr, show) => {
  let val, err = null;
  try { val = (typeof expr === "string") ? ev(expr) : expr; }
  catch(e){ err = e.message; }
  const pass = !err && val === true;
  console.log((pass ? "  ○ " : "  × ") + label +
    (pass ? "" : "  → " + (err || JSON.stringify(show !== undefined ? ev(show) : val))));
  if(!pass) ng++;
};

/* 検査のあいだだけ時計を止める。これをしないと、回した時刻で結果が変わる。 */
const RealDate = Date;
function clockAt(iso){
  const t = new RealDate(iso).getTime();
  class D extends RealDate {
    constructor(...a){ if(!a.length) super(t); else super(...a); }
    static now(){ return t; }
  }
  sandbox.Date = D;
}
function clockReal(){ sandbox.Date = RealDate; }

const as = e => { CURRENT_EMAIL = e; ev("clearAllCache()"); };
console.log("■ 読み込み（構文と、ファイル間の参照）");
order.forEach(f => {
  try { new vm.Script(readGas(f), {filename: f}).runInContext(sandbox);
        console.log("  ○ " + f); }
  catch(e){ console.log("  × " + f + "  → " + e.message); ng++; }
});

console.log("■ スケール（15段の往復）");
ok("NLEVEL は 15", "NLEVEL === 15", "NLEVEL");
ok("1〜15 すべて往復する",
   "(function(){for(let v=1;v<=NLEVEL;v++) if(valueOfSym(symbolOf(v))!==v) return false; return NLEVEL>0;})()");
ok("A++ は上から5番目", "symbolOf(NLEVEL - 4) === 'A++'", "symbolOf(NLEVEL-4)");
ok("記号と値が対応する", "valueOfSym(symbolOf(11)) === 11 && symbolOf(11) === 'A++'", "symbolOf(11)");
ok("休 と / は値を持たない", "valueOfSym('休') === null && valueOfSym('/') === null");
ok("休 と / は突破層でも警告層でもない",
   "isTopSym('休') === false && isWarnSym('/') === false");
ok("Object.prototype.valueOf を壊していない",
   "typeof Object.prototype.valueOf === 'function' && ({}).valueOf() !== undefined");

console.log("■ スケール（帯ごとに段数が違う 15段）");
ok("15段", "NLEVEL === 15", "NLEVEL");
ok("並びは D C C+ B− B B+ B++ A− A A+ A++ Z Z+ Y Y+",
   "LEVELS.join(' ') === 'D C C+ B− B B+ B++ A− A A+ A++ Z Z+ Y Y+'", "LEVELS");
ok("D は1段", "bandSize('D') === 1 && valueOfSym('D') === 1");
ok("C は2段", "bandSize('C') === 2 && valueOfSym('C') === 2 && valueOfSym('C+') === 3");
ok("B と A は4段", "bandSize('B') === 4 && bandSize('A') === 4");
ok("消した記号は知らない記号になる",
   "['D−','D+','D++','C−','C++','Z−'].every(x => valueOfSym(x) === null)");
ok("置換表が消した記号を拾う",
   "['D−','D+','D++','C−','C++','Z−'].every(x => SYM_MIGRATION[x] !== undefined)");
ok("置換先はすべて今ある記号",
   "Object.keys(SYM_MIGRATION).every(k => valueOfSym(SYM_MIGRATION[k]) !== null)",
   "JSON.stringify(SYM_MIGRATION)");
ok("突破層は Z 以上の4つ", "LEVELS.filter(isTopSym).join(' ') === 'Z Z+ Y Y+'");
ok("警告層は D C C+", "LEVELS.filter(isWarnSym).join(' ') === 'D C C+'");
ok("材質は字ごと（Z=金・Y=宇宙）",
   "lookOf('Z')==='foil-gold' && lookOf('Z+')==='foil-gold' && " +
   "lookOf('Y')==='foil-cosmic' && lookOf('Y+')==='foil-cosmic'");
ok("帯ごとの段数を引ける",
   "bandStart('D')===1 && bandStart('C')===2 && bandStart('B')===4 && " +
   "bandStart('A')===8 && bandStart('Z')===12 && bandStart('Y')===14");
ok("児童の選択肢から Y 以上が落ちる",
   "symsFor({released:false}).indexOf('Y') < 0 && symsFor({released:true}).indexOf('Y') >= 0");
ok("すでに入っている Y+ は選択肢に残る（値が消えないように）",
   "symsFor({released:false, keep:'Y+'}).indexOf('Y+') >= 0");
ok("D 系は D に、C−/C は C、C+/C++ は C+ に寄る",
   "SYM_MIGRATION['D−']==='D' && SYM_MIGRATION['D++']==='D' && " +
   "SYM_MIGRATION['C−']==='C' && SYM_MIGRATION['C++']==='C+'");
ok("評定のしきい値は記号から引くのでずれない",
   "Config.rule().aFrom === valueOfSym('A+') && Config.rule().cTo === valueOfSym('C+')");

clockAt("2026-05-22T12:00:00+09:00");
as("sakura@example.ed.jp");
ok("解放前は児童が Y を保存できない",
   "Store.save('算数', 2, 'Y').ok === false", "Store.save('算数',2,'Y')");
ok("Z は解放前でも保存できる", "Store.save('算数', 2, 'Z').ok === true", "Store.save('算数',2,'Z')");
as("sensei@example.ed.jp");
ok("教師は解放前でも Y を置ける", "Store.saveAs('算数','s09',2,'Y+').ok === true");
ok("apiSaveRule で解放できる",
   "(function(){apiSaveRule({released:true});return Config.released()===true;})()");
as("sakura@example.ed.jp");
ok("解放後は児童も Y を保存できる", "Store.save('算数', 2, 'Y').ok === true", "Store.save('算数',2,'Y')");
as("sensei@example.ed.jp");
ok("戻せる", "(function(){apiSaveRule({released:false});return Config.released()===false;})()");
ok("teacherBoot が解放の状態と対象記号を返す",
   "(function(){var b=apiTeacherBoot();return b.released===false && b.releaseFrom==='Y' && " +
   "b.releaseSyms.join(' ')==='Y Y+';})()", "apiTeacherBoot().releaseSyms");
clockReal();

console.log("■ 設定");
ok("ロック時刻は 16:00", "Config.lockTime().h === 16 && Config.lockTime().m === 0", "Config.lockTime()");
ok("A下限は A+ の値", "Config.rule().aFrom === valueOfSym('A+')", "Config.rule()");
ok("C上限は C+ の値(3)", "Config.rule().cTo === valueOfSym('C+')", "Config.rule()");
ok("教師メールを読める", "Config.teacherEmails().length === 1", "Config.teacherEmails()");

console.log("■ ロック（時刻の関数として引く）");
ok("検査もタイムゾーンが Asia/Tokyo",
   new Date("2026-05-20T20:00:00+09:00").getHours() === 20,
   "'JST でないので、以下のロック検査は意味を持たない'");
ev("var noon  = new Date('2026-05-20T12:00:00+09:00');" +
   "var night = new Date('2026-05-20T20:00:00+09:00');");
ok("12時に引く境界は前日16:00",
   "Lock.lastBoundary(noon).getDate() === 19 && Lock.lastBoundary(noon).getHours() === 16",
   "Lock.lastBoundary(noon).toString()");
ok("20時に引く境界は当日16:00",
   "Lock.lastBoundary(night).getDate() === 20 && Lock.lastBoundary(night).getHours() === 16",
   "Lock.lastBoundary(night).toString()");
ok("15:00 に入れた評価は 20時にはロック済み",
   "Lock.isLocked(new Date('2026-05-20T15:00:00+09:00'), night) === true");
ok("17:00 に入れた評価は 20時にはまだ直せる",
   "Lock.isLocked(new Date('2026-05-20T17:00:00+09:00'), night) === false");
ok("15:00 に入れた評価も、同じ日の12時の時点では直せる",
   "Lock.isLocked(new Date('2026-05-20T15:00:00+09:00'), noon) === false");
ok("未記入（保存時刻なし）はロックしない",
   "Lock.isLocked(null, night) === false && Lock.isLocked('', night) === false");

console.log("■ 名簿とマスタ");
ok("メールから児童を引ける（大文字でも）", "Roster.byEmail('SAKURA@example.ed.jp').id === 's09'");
ok("名簿にないメールは null", "Roster.byEmail('x@example.ed.jp') === null");
ok("児童に見える教科は算数と国語だけ",
   "JSON.stringify(Master.subjectNames(false)) === JSON.stringify(['算数','国語'])",
   "Master.subjectNames(false)");
ok("教師には4教科すべて見える", "Master.subjectNames(true).length === 4", "Master.subjectNames(true)");
ok("体育は非公開", "Master.isOpen('体育') === false");
ok("No.20 は「わり算」", "Master.unitOf('算数', 20).name === 'わり算'", "Master.unitOf('算数',20)");
ok("評価公開：九九=true / わり算=false",
   "Master.unitOf('算数',1).rated === true && Master.unitOf('算数',20).rated === false");

console.log("■ 役割の判定");
as("sakura@example.ed.jp");
ok("児童として判定される", "whoAmI().role === 'student' && whoAmI().name === 'さくら'", "whoAmI()");
as("sensei@example.ed.jp");
ok("教師として判定される", "whoAmI().role === 'teacher'", "whoAmI()");
as("stranger@example.ed.jp");
ok("名簿にない人は不明", "whoAmI().role === 'unknown'", "whoAmI()");
as("");
ok("メールが取れなければ不明", "whoAmI().role === 'unknown'", "whoAmI()");

as("sakura@example.ed.jp");
ok("児童の boot に非公開教科が入らない",
   "bootData().subjects.indexOf('体育') < 0 && bootData().subjects.indexOf('社会') < 0",
   "bootData().subjects");
ok("boot にロックの境界が入る", "typeof bootData().boundary === 'string'", "bootData().boundary");

console.log("■ 開室時間（8:00〜16:00。終わりはロック時刻と同じ値）");
ev("var t0759 = new Date('2026-05-20T07:59:00+09:00');" +
   "var t1200 = new Date('2026-05-20T12:00:00+09:00');" +
   "var t1600 = new Date('2026-05-20T16:00:00+09:00');" +
   "var t2000 = new Date('2026-05-20T20:00:00+09:00');");
ok("7:59 は閉まっている", "Hours.isClosed(t0759) === true");
ok("8:00 ちょうどから開く",
   "Hours.isClosed(new Date('2026-05-20T08:00:00+09:00')) === false");
ok("12:00 は開いている", "Hours.isClosed(t1200) === false");
ok("16:00 ちょうどで閉まる", "Hours.isClosed(t1600) === true");
ok("20:00 は閉まっている", "Hours.isClosed(t2000) === true");
ok("閉室とロックの境目が同じ値",
   "Hours.closeTime().h === Config.lockTime().h && Hours.closeTime().m === Config.lockTime().m");
ok("教師は時間外でも閉まらない",
   "Hours.isClosedFor({role:'teacher'}, t2000) === false && Hours.isClosedFor({role:'student'}, t2000) === true");
ok("15:53 なら閉室まで7分", "Hours.minutesToClose(new Date('2026-05-20T15:53:00+09:00')) === 7");
ok("閉まっているときは null", "Hours.minutesToClose(t2000) === null");

console.log("■ 保存（サーバ側が弾くもの）");
/* save() は「いまの時刻」で動くので、検査のあいだだけ時計を止める。
   これをしないと、検査を回した時刻で結果が変わる。 */
clockAt("2026-05-20T12:00:00+09:00");      // 開いている時間
as("sakura@example.ed.jp");
ok("児童は / を置けない", "Store.save('算数', 1, '/').ok === false");
ok("知らない記号は弾かれる", "Store.save('算数', 1, 'X+').ok === false");
ok("無い授業番号は弾かれる", "Store.save('算数', 999, 'A').ok === false");
ok("非公開の教科には書けない", "Store.save('体育', 1, 'A').ok === false",
   "Store.save('体育',1,'A')");
ok("12時なら授業に書ける", "Store.save('算数', 1, 'A+').ok === true", "Store.save('算数',1,'A+')");
ok("書いた値が読み出せる",
   "Store.read('算数','s09').filter(function(r){return r.no===1;})[0].sym === 'A+'");
ok("同じ授業に書き直しても行は増えない",
   "(function(){var n=SHEETS_LEN();Store.save('算数',1,'B');return SHEETS_LEN()===n;})()");
ok("その日のうちはロックされない",
   "Store.read('算数','s09').filter(function(r){return r.no===1;})[0].locked === false");

clockAt("2026-05-21T12:00:00+09:00");      // 翌日。境界（前日16:00）を越えている
ok("翌日にはロック済みになる",
   "Store.read('算数','s09').filter(function(r){return r.no===1;})[0].locked === true");
ok("ロック済みは児童が書き換えられない", "Store.save('算数', 1, 'Z').ok === false",
   "Store.save('算数',1,'Z')");
ok("書き換えられていない",
   "Store.read('算数','s09').filter(function(r){return r.no===1;})[0].sym === 'B'");

clockAt("2026-05-21T20:00:00+09:00");      // 時間外
ok("時間外は児童が書けない", "Store.save('算数', 2, 'A').ok === false", "Store.save('算数',2,'A')");

clockAt("2026-05-21T12:00:00+09:00");
as("sensei@example.ed.jp");
ok("教師は save ではなく saveAs を使う", "Store.save('算数', 1, 'A').ok === false");
ok("教師はロック済みも貫通して書き換えられる",
   "Store.saveAs('算数','s09',1,'A++').ok === true", "Store.saveAs('算数','s09',1,'A++')");
ok("教師が空にすると行が消える",
   "(function(){var n=SHEETS_LEN();Store.saveAs('算数','s09',1,'');return SHEETS_LEN()===n-1;})()");
ok("教師は時間外でも / を置ける", "Store.saveAs('算数','s09',16,'/').ok === true",
   "Store.saveAs('算数','s09',16,'/')");
ok("教師の書き込みには更新者が残る",
   "(function(){var r=Store.read('算数','s09').filter(function(x){return x.no===16;})[0];" +
   "return r.sym==='/' && r.edited===true;})()");
as("sakura@example.ed.jp");
ok("児童は他人の行に書けない（saveAs は先生だけ）",
   "Store.saveAs('算数','s01',1,'Z').ok === false");

clockReal();
console.log("■ 集計");
ev("var rec = {}; for(var i=1;i<=14;i++) rec[i] = ['B','B+','A','A−','A+','B+','A','A','B+','A','A+','A','A+','Z'][i-1];");
ok("後半1/3の中央値が仮値になる",
   "(function(){var u=Master.unitOf('算数',1);var s=Aggregate.summarize(rec,u);" +
   "return s.n===14 && s.prov!==null && typeof s.provSym==='string';})()",
   "Aggregate.summarize(rec, Master.unitOf('算数',1))");
ok("休 と / は分母から外れ、別々に数えられる",
   "(function(){var r={};r[1]='A';r[2]='休';r[3]='/';r[4]='B';" +
   "var s=Aggregate.summarize(r,{from:1,to:4});" +
   "return s.n===4 && s.off===1 && s.skip===1;})()",
   "Aggregate.summarize({1:'A',2:'休',3:'/',4:'B'},{from:1,to:4})");
ok("A+ 以上が評定A、C+ 以下が評定C",
   "Aggregate.rankOf(valueOfSym('A+'))==='A' && Aggregate.rankOf(valueOfSym('A'))==='B' && " +
   "Aggregate.rankOf(valueOfSym('C+'))==='C'");
ok("記号の A は評定では B に落ちる", "Aggregate.rankOf(valueOfSym('A')) === 'B'");
ok("中央値が段の間なら下を採る", "Aggregate.medianVal([5,6]) === 5.5 && symbolOfMedian(5.5) === 'B'");
ok("平均値も出せる", "Aggregate.meanVal([4,5,6]) === 5");
ok("内側の平均は最大最小を1つずつ落とす",
   "Aggregate.trimmedMeanVal([1,5,5,5,15]) === 5 && Aggregate.meanVal([1,5,5,5,15]) === 6.2");
ok("平均の端数は四捨五入する（A+ 11回と A 1回 → A+）",
   "(function(){var r={};for(var i=1;i<=12;i++)r[i]=i===1?'A':'A+';var R=Object.assign({},Config.rule(),{stat:'平均値'});" +
   "var s=Aggregate.summarize(r,{from:1,to:12},R);return s.prov<10 && s.provSym==='A+';})()");
ok("単元の端数のまま学期へ渡し、丸めるのは最後の1回だけ",
   "(function(){var R=Object.assign({},Config.rule(),{stat:'平均値'});" +      // 9.6 と 9.6 と 9.0 → 9.4 → A（先に丸めると 9.67 → A+）
   "var t=Aggregate.termValue([9.6,9.6,9].map(function(v){return Aggregate.settledValue({prov:v,provSym:Aggregate.toSym(v,R)},null,R);}),R);" +
   "return symbolOf(t.v)==='A' && t.rank==='B';})()");
ok("仮値と同じ記号を採用しても評定は動かず、違う記号ならその値を使う",
   "(function(){var R=Object.assign({},Config.rule(),{stat:'平均値'}),s={prov:9.6,provSym:'A+'};" +
   "return Aggregate.settledValue(s,'A+',R)===9.6 && Aggregate.settledValue(s,'B',R)===valueOfSym('B');})()");
ok("学級の真ん中は、平均の時も同点なら下側。同じ記号なら学級差は0",
   "(function(){var R=Object.assign({},Config.rule(),{stat:'平均値'});" +
   "var m=function(a){return midOfRows_(a.map(function(v){return {provVal:v};}),R).val;};" +
   "return symbolOfMedian(m([9,10]))==='A' && symbolOfMedian(m([9.6,9.6]))==='A+' && " +
   "diffFromMid_({provVal:10.4},m([9.6,9.6]),R)===0;})()");
ok("中央値のまとめは、これまでどおり下側を採る",
   "(function(){var R=Config.rule(),s={prov:9.5,provSym:Aggregate.toSym(9.5,R)};" +
   "return s.provSym==='A' && Aggregate.settledValue(s,null,R)===9 && Aggregate.termValue([9,10],R).v===9;})()");
ok("3つ未満なら落とさない", "Aggregate.trimmedMeanVal([4,6]) === 5");

console.log("■ 単元評価を児童に返すか");
as("sakura@example.ed.jp");
ev("var rows = Store.read('算数','s09');");
ok("評価公開が false の単元は値を返さない",
   "(function(){var us=Aggregate.unitsForStudent('算数','s09',rows);" +
   "var w=us.filter(function(u){return u.name==='わり算';})[0];" +
   "return w.rated===false && w.sym===null && w.high===null && w.top===null;})()",
   "Aggregate.unitsForStudent('算数','s09',rows)[1]");
ok("公開されていない単元でも入力数は返す",
   "(function(){var us=Aggregate.unitsForStudent('算数','s09',rows);" +
   "return typeof us[1].n === 'number' && typeof us[1].total === 'number';})()");

console.log("■ 画面から呼ぶ入口");
clockAt("2026-05-22T12:00:00+09:00");
as("sakura@example.ed.jp");
ok("児童の apiBoot は開いている時間なら中身まで返す",
   "(function(){var b=apiBoot();return b.ok===true && b.closed===false && " +
   "Array.isArray(b.rows) && b.rows.length===70 && Array.isArray(b.units);})()",
   "(function(){var b=apiBoot();return {ok:b.ok,closed:b.closed,rows:(b.rows||[]).length};})()");
ok("児童の apiBoot に非公開教科が入らない",
   "apiBoot().subjects.indexOf('体育') < 0");
ok("児童は非公開の教科を読めない", "apiRead('体育').ok === false", "apiRead('体育')");
clockAt("2026-05-22T20:00:00+09:00");
ok("時間外の apiBoot は中身を返さない",
   "(function(){var b=apiBoot();return b.closed===true && b.rows===undefined;})()",
   "apiBoot()");
ok("時間外の apiRead は断る", "apiRead('算数').closed === true", "apiRead('算数')");
as("sensei@example.ed.jp");
ok("教師は時間外でも読める", "apiRead('算数').ok === true", "apiRead('算数')");
ok("教師は非公開の教科も読める", "apiRead('体育').ok === true");
as("sakura@example.ed.jp");
/* 役割の確認は rated:false（もどす）で行う。記入率の確認は if(rated) の中
   だけにあるので、true で試すと役割ではなく記入率で弾かれてしまう。 */
ok("児童は評価公開を切り替えられない",
   "apiSetRated('算数','わり算',false).ok === false");
as("sensei@example.ed.jp");
ok("記入が無くても教師は押せる（学級全体の記入率では止めない）",
   "(function(){var r=apiSetRated('算数','わり算',true);" +
   " return r.ok===true && r.adopted===0 && r.skipped===0;})()",
   "apiSetRated('算数','わり算',true)");
ok("切り替えた結果がマスタに効く", "Master.unitOf('算数',20).rated === true");
ok("(下ごしらえ) わり算を全員ぶん埋める",
   "(function(){['s01','s02','s03','s09'].forEach(function(id){" +
   "  for(var no=15;no<=30;no++) apiSaveAs('算数',id,no,'B');});" +
   " return true;})()");
ok("埋まった後にもう一度押すと、全員ぶん採用される",
   "(function(){var r=apiSetRated('算数','わり算',true);" +
   " return r.ok===true && r.adopted===4 && r.skipped===0;})()",
   "apiSetRated('算数','わり算',true)");
ok("押した時点で仮値が採用され、確定シートに入る",
   "(function(){" +
   /* 九九の表とかけ算も全員ぶん埋める。s01〜s03 はすでに確定値を持つ
      ことにして、この操作で新しく採用されるのが s09 だけになるようにする。 */
   "['s01','s02','s03'].forEach(function(id){" +
   "  for(var no=1;no<=14;no++) Store.saveAs('算数',id,no,'B');" +
   "  Final.set('算数',id,'単元','九九の表とかけ算','B');});" +
   "['B','B+','A','A−','A+','B+','A','A','B+','A','A+','A','A+','Z']" +
   "  .forEach(function(sym,i){ Store.saveAs('算数','s09',i+1,sym); });" +
   "Final.set('算数','s09','単元','九九の表とかけ算','');" +   /* いったん空に */
   "var r = apiSetRated('算数','九九の表とかけ算',true);" +
   "return r.ok===true && r.adopted === 1 && typeof Final.unitValue('算数','s09','九九の表とかけ算')==='string';})()",
   "apiSetRated('算数','九九の表とかけ算',true)");
ok("採用ずみの値は押し直しても書き換えられない",
   "(function(){var v=Final.unitValue('算数','s09','九九の表とかけ算');" +
   "Final.set('算数','s09','単元','九九の表とかけ算','Z+');" +
   "apiSetRated('算数','九九の表とかけ算',true);" +
   "return Final.unitValue('算数','s09','九九の表とかけ算')==='Z+';})()")
ok("スケールに無い記号は確定シートに置けない",
   "(function(){var r=Final.set('算数','s09','単元','九九の表とかけ算','Z++');" +
   "return r.ok===false && Final.unitValue('算数','s09','九九の表とかけ算')==='Z+';})()")
ok("学期の確定値は A/B/C しか置けない",
   "(function(){var bad=Final.set('算数','s09','学期','1','Z+');" +
   "var ok_=Final.set('算数','s09','学期','1','A');" +
   "return bad.ok===false && ok_.ok===true && Final.termRank('算数','s09',1)==='A';})()")
ok("確定シートは 1回なめて索引にして引く",
   "(function(){var before=FINAL_READS();" +
   "Final.unitValue('算数','s01','九九の表とかけ算');" +
   "Final.unitValue('算数','s02','わり算');" +
   "Final.termRank('算数','s09',1);" +
   "return FINAL_READS()===before;})()", "'reads=' + FINAL_READS()");
/* 別のタブが確定シートの行を消すと、この実行の索引は番号がずれる。
   ずれた番号のまま書くと他の児童の値を上書きするので、書く前に確かめる。 */
{
  ev("Final.termRank('算数','s09',1)");                 // 索引を作らせる
  const fin = SHEETS["確定"];
  const victim = fin.findIndex((r, i) => i > 0 && !(r[1] === "s09" && r[2] === "学期"));
  const removed = fin.splice(victim, 1)[0];              // 別のタブが1行消した
  const others = JSON.stringify(fin.filter(r => !(r[1] === "s09" && r[2] === "学期")));
  ev("Final.set('算数','s09','学期',1,'B')");
  const s09 = fin.filter(r => r[1] === "s09" && r[2] === "学期");
  const kept = JSON.stringify(fin.filter(r => !(r[1] === "s09" && r[2] === "学期"))) === others;
  ok("行がずれても他の児童の確定値を上書きしない",
     String(kept && s09.length === 1 && s09[0][4] === "B"), JSON.stringify(JSON.stringify(fin)));
  fin.splice(victim, 0, removed);                        // 後の検査のために戻す
  ev("Final.termRank('算数','s09',1)");
}
ok("戻せる", "(function(){apiSetRated('算数','わり算',false);return Master.unitOf('算数',20).rated===false;})()");
clockReal();

console.log("■ 教科が無いとき（今回のつまずき）");
clockAt("2026-05-22T12:00:00+09:00");
as("sakura@example.ed.jp");
/* 教科マスタを空にして、児童の画面が黙って壊れないことを見る */
const savedSubjects = SHEETS["教科マスタ"].splice(1);
ev("clearAllCache()");
ok("教科が無ければ apiBoot は理由を返す",
   "(function(){var b=apiBoot();return b.ok===true && b.empty===true && " +
   "typeof b.why==='string' && b.rows===undefined;})()", "apiBoot()");
ok("児童には児童の言葉で返る（教師の用語を出さない）",
   "apiBoot().why.indexOf('教科マスタ') < 0 && apiBoot().why.indexOf('せんせい') >= 0",
   "apiBoot().why");
/* 公開が false だけのとき */
SHEETS["教科マスタ"].push(["体育",105,false]);
ev("clearAllCache()");
ok("公開が無ければ、児童には空の面が出る",
   "apiBoot().empty === true && apiBoot().why.indexOf('せんせい') >= 0", "apiBoot().why");
as("sensei@example.ed.jp");
ok("教師は非公開しかなくても、その教科で画面が出る",
   "(function(){var b=apiBoot();return b.ok===true && !b.empty && b.subject==='体育';})()",
   "apiBoot()");
/* 戻す */
SHEETS["教科マスタ"].splice(1);
savedSubjects.forEach(function(r){ SHEETS["教科マスタ"].push(r); });
ev("clearAllCache()");
ok("戻したら教科が見える", "Master.subjectNames(false).length === 2");
ok("diagnose が走り、行を返す",
   "(function(){var r=diagnose();return Array.isArray(r) && r.length>0;})()");
ok("diagnose がタイムゾーンを見ている",
   "diagnose().join('|').indexOf('タイムゾーン') >= 0", "diagnose().join(' / ')");
ok("マスタの開始Noが4列目から読める（from≠1）",
   "Master.subject('社会').from===21 && Master.subject('社会').to===90");

/* ヘッダのずれを diagnose が見る。名簿は列名を1つ書き換えて戻す（位置で読むので他の検査は無事） */
SHEETS["名簿"][0][2] = "名前";
ok("名簿の見出しが違うと diagnose が × を出す",
   "diagnose().join('|').indexOf('見出し') >= 0 && diagnose().join('|').indexOf('×') >= 0");
SHEETS["名簿"][0][2] = "氏名";
SHEETS["教科マスタ"][0] = ["教科","時数","公開"];
ok("教科マスタに開始Noが無いのは △ 情報行（動くので × ではない）",
   "diagnose().join('|').indexOf('開始No') >= 0 && diagnose().join('|').indexOf('△') >= 0 && diagnose().join('|').indexOf('× 「教科マスタ」') < 0");
SHEETS["教科マスタ"][0] = ["教科","時数","公開","開始No"];
clockReal();

console.log("■ 転入・転出");
clockAt("2026-05-22T12:00:00+09:00");
as("aoi@example.ed.jp");
ok("児童は転入・転出を入れられない", "apiSaveMove('s09','out','2026-05-21').ok===false && apiAddStudent({no:20,name:'x',date:'2026-05-21'}).ok===false");
as("sensei@example.ed.jp");
ev("Store.saveAs('算数','s09',14,'A')");
ok("最後に登校する日は、その日までは学級にいる", "apiSaveMove('s09','out','2026-05-22').ok && Roster.all().length===4");
ok("翌日から、一覧に出ない。名簿の行は残る", "apiSaveMove('s09','out','2026-05-21').ok && Roster.all().length===3 && apiTeacherBoot().names.length===3 && Roster.every().length===4");
ok("単元表・見取り・見る児童にも出ない", "apiUnitTable('算数','九九の表とかけ算').rows.length===3 && apiDashboard('算数').matrix.rows.length===3 && apiReadAs('算数','s01').roster.length===3");
ok("記録は残り、個人カルテは見られる", "(function(){var c=apiStudentCarte('s09');return c.ok && c.student.gone && Store.readAll('算数',true)['s09'][14]==='A';})()");
as("sakura@example.ed.jp");
ok("転出した児童は開けない", "whoAmI().role==='unknown' && apiBoot().ok===false");
as("sensei@example.ed.jp");
ok("取り消すと戻る", "apiSaveMove('s09','out','').ok && Roster.all().length===4");
ok("転入：名簿の終わりに足す。最初に登校した日の前は出ない",
   "(function(){var r=apiAddStudent({no:'２０',name:'てん  にゅう',email:'Ten@example.ed.jp',date:'2026-05-23'});return r.ok && Roster.every().length===5 && Roster.all().length===4;})()");
ok("その日から出る", "apiSaveMove('k2026n20','in','2026-05-22').ok && Roster.all().length===5 && Roster.byEmail('ten@example.ed.jp').name==='てん にゅう'");
ok("同じ番号・前の年度の日付・逆の順は断る",
   "!apiAddStudent({no:20,name:'x',date:'2026-05-22'}).ok && !apiSaveMove('s09','out','2026-03-31').ok && !apiSaveMove('k2026n20','out','2026-05-01').ok");
ok("前の年度の日付は効かない", (function(){ SHEETS["名簿"][1][5] = "2026-03-20"; ev("Roster.clearCache()"); const n = ev("Roster.all().length"); SHEETS["名簿"][1][5] = ""; return n === 5; })());
ok("見出しを足している", SHEETS["名簿"][0][4] === "最初に登校した日" && SHEETS["名簿"][0][5] === "最後に登校する日");
ev("Store.saveAs('算数','s09',14,null)");
SHEETS["名簿"].pop(); ev("clearAllCache()");

console.log("■ 教師画面の入口");
clockAt("2026-05-22T12:00:00+09:00");
as("sakura@example.ed.jp");
ok("児童は教師の入口を呼べない",
   "apiTeacherBoot().ok===false && apiUnitTable('算数','わり算').ok===false && " +
   "apiSaveRule({aFrom:'A'}).ok===false && apiSaveUnits('算数',[]).ok===false && " +
   "apiAdoptAll('算数','わり算').ok===false");
as("sensei@example.ed.jp");
ok("apiTeacherBoot が教科・名簿・式・診断・URL を返す",
   "(function(){var b=apiTeacherBoot();return b.ok && Object.keys(b.subjects).length>0 && " +
   "b.names.length>0 && typeof b.rule.aFrom==='number' && Array.isArray(b.diagnose) && " +
   "b.syms.length===NLEVEL && typeof b.sheetUrl==='string' && b.sheetUrl.length>0;})()",
   "(function(){var b=apiTeacherBoot();return {syms:b.syms.length,sheet:b.sheetUrl};})()");
ok("apiUnitTable が29人ぶん返す",
   "(function(){var t=apiUnitTable('算数','九九の表とかけ算');" +
   "return t.ok && t.rows.length===Roster.all().length && typeof t.ruleText==='string';})()",
   "apiUnitTable('算数','九九の表とかけ算').rows[0]");
ok("一斉入力は空欄だけに入る",
   "(function(){var r=apiBulk('算数',3,'休',false);return r.ok && typeof r.put==='number';})()",
   "apiBulk('算数',3,'休',false)");
ok("採用を取り消すと仮値に戻る",
   "(function(){apiAdopt('算数','九九の表とかけ算','s09','');" +
   "return Final.unitValue('算数','s09','九九の表とかけ算')===null;})()");
ok("apiAdoptAll が仮値を採用する",
   "apiAdoptAll('算数','九九の表とかけ算',false).put >= 1",
   "apiAdoptAll('算数','九九の表とかけ算',false)");
ok("apiTermTable が評定と分布を返す",
   "(function(){var t=apiTermTable('算数',1);return t.ok && t.rows.length>0 && " +
   "t.dist && typeof t.dist.A==='number';})()", "apiTermTable('算数',1).dist");
ok("学年末（0）は全学期の単元を見る",
   "apiTermTable('算数',0).units.length >= apiTermTable('算数',1).units.length");
ok("しきい値を書き換えると設定に効く",
   "(function(){apiSaveRule({aFrom:'A'});var r=Config.rule();" +
   "apiSaveRule({aFrom:'A+'});return r.aFrom===valueOfSym('A');})()");
ok("開室時刻とロック時刻を書き換えられる",
   "(function(){apiSaveRule({open:'7:30',lock:'17:00'});" +
   "var a=Config.openTime(),b=Config.lockTime();apiSaveRule({open:'8:00',lock:'16:00'});" +
   "return a.h===7&&a.m===30&&b.h===17;})()");
ok("単元を入れ直せる（並べ替え・削除も1回で反映）",
   "(function(){var u=Master.subject('算数').units.slice();" +
   "apiSaveUnits('算数',[{name:'ためし',from:1,to:70,c:5,term:1,rated:false}]);" +
   "var one=Master.subject('算数').units;" +
   "apiSaveUnits('算数',u);" +
   "return one.length===1 && one[0].name==='ためし' && Master.subject('算数').units.length===u.length;})()");
ok("教科を足せる／公開を切り替えられる",
   "(function(){apiSaveSubject('図工',60,false);var s=Master.subject('図工');" +
   "apiSaveSubject('図工',60,true);var t=Master.subject('図工');" +
   "return s.open===false && t.open===true && t.total===60;})()");
ok("apiDiagnose が行を返す", "apiDiagnose().lines.length > 0");
ok("教師は児童を選んでその画面を見られる",
   "(function(){var r=apiReadAs('算数','s09');return r.ok && r.rows.length===70;})()");
ok("教師が見る画面は対象児童の名・番が返る",
   "(function(){var r=apiReadAs('算数','s09');" +
   "return r.viewing && r.viewing.id==='s09' && r.viewing.name==='さくら' && r.viewing.no===9 && " +
   "Array.isArray(r.roster) && r.roster.length>0;})()");
ok("教師の apiRead は名簿先頭の児童を viewing に返す",
   "(function(){var r=apiRead('算数');" +
   "return r.viewing && r.viewing.id==='s01' && r.viewing.name==='あおい' && Array.isArray(r.roster);})()");
ok("児童の apiRead には roster が無い",
   "(function(){BE('sakura@example.ed.jp');var r=apiRead('算数');" +
   "return r.viewing && r.viewing.id==='s09' && r.roster===undefined;})()");
clockReal();

console.log("■ 学級の集計（済んだ授業の線・授業ごとの平均）");
clockAt("2026-05-22T12:00:00+09:00");      // 開いている時間。児童の読み取りも試すため
as("sensei@example.ed.jp");
ok("3人以上が入れた最大の No が『ここまで授業があった』の線になる",
   "(function(){ev_clear();" +
   " apiSaveAs('算数','s01',61,'B'); apiSaveAs('算数','s02',61,'B'); apiSaveAs('算数','s03',61,'B');" +
   " var a=Store.taughtUpTo('算数');" +
   " apiSaveAs('算数','s01',65,'B');" +            /* 1人だけでは線は動かない */
   " var b=Store.taughtUpTo('算数');" +
   " return a===61 && b===61;})()",
   "[Store.taughtUpTo('算数')]");
ok("3人目が入れた時点で線が伸びる",
   "(function(){apiSaveAs('算数','s02',65,'B'); apiSaveAs('算数','s03',65,'B');" +
   " return Store.taughtUpTo('算数')===65;})()", "Store.taughtUpTo('算数')");
ok("授業ごとの平均が人数と一緒に出る",
   "(function(){var st=Store.lessonStats('算数')[61];" +
   " return st && st[0]>=3 && st[2]>=3;})()", "JSON.stringify(Store.lessonStats('算数')[61])");
ok("消すと人数が減る",
   "(function(){var a=Store.lessonStats('算数')[65][0];" +
   " apiSaveAs('算数','s03',65,null);" +
   " var b=Store.lessonStats('算数')[65][0];" +
   " return b===a-1;})()")
ok("消したあとの行ずれでも次の保存は正しい行に当たる",
   "(function(){apiSaveAs('算数','s01',66,'A');" +          /* 66 が最終行に入る */
   " apiSaveAs('算数','s02',66,null);" +                  /* s02 の行を消す（ずれる） */
   " apiSaveAs('算数','s01',66,'B');" +                   /* ずれた索引で書き直す */
   " var rows=Store.read('算数','s01',new Date());" +
   " return rows[65].sym==='B';})()")
ok("索引が無いときも1回作って正しく当たる",
   "(function(){ev_clear();" +
   " var r=apiSaveAs('算数','s03',66,'C');" +
   " var rows=Store.read('算数','s03',new Date());" +
   " return r.ok && rows[65].sym==='C';})()");
ok("保存しても記録のキャッシュは捨てない（シートを読み直さない）",
   "(function(){Store.read('算数','s01',new Date());" +          /* キャッシュを作る */
   " var before=SHEET_READS();" +
   " apiSaveAs('算数','s01',62,'A');" +
   " var rows=Store.read('算数','s01',new Date());" +
   " var after=SHEET_READS();" +
   " return rows[61].sym==='A' && after===before;})()",
   "'reads=' + SHEET_READS()");
ok("児童の画面に taught が返る",
   "(function(){BE('sakura@example.ed.jp');var r=apiRead('算数');" +
   " return r.ok && typeof r.taught==='number' && r.taught>=61;})()");
ok("児童には授業ごとの平均を返さない",
   "(function(){BE('sakura@example.ed.jp');return apiRead('算数').avg===undefined;})()");
ok("教師には授業ごとの平均を返す",
   "(function(){BE('sensei@example.ed.jp');var r=apiRead('算数');" +
   " return r.ok && !!r.avg && !!r.avg[61] && typeof r.avg[61].n==='number';})()");
ok("単元の表に学級の真ん中からの差が入る",
   "(function(){BE('sensei@example.ed.jp');" +
   " ['s01','s02','s03','s09'].forEach(function(id,i){" +
   "   for(var no=1;no<=14;no++) apiSaveAs('算数',id,no, i===0 ? 'A+' : 'B');});" +
   " var t=apiUnitTable('算数','九九の表とかけ算');" +
   " if(!t.ok) return false;" +
   " var has=t.rows.filter(function(r){return r.diff!==null;});" +
   " var zero=t.rows.filter(function(r){return r.diff===0;});" +
   " return has.length>0 && zero.length>0 && t.midN===has.length;})()");

console.log("■ 1マスを貫通して直す（ロック後に誤りに気づいたとき）");
ok("apiUnitTable が seq と同じ長さの edited 配列を返す",
   "(function(){BE('sensei@example.ed.jp');" +
   " var t=apiUnitTable('算数','九九の表とかけ算');" +
   " var r=t.rows[0];" +
   " return t.ok && r.edited.length===r.seq.length;})()");
ok("貫通して書き換えると edited が立つ",
   "(function(){apiSaveAs('算数','s01',3,'A');" +
   " var t=apiUnitTable('算数','九九の表とかけ算');" +
   " var r=t.rows.filter(function(x){return x.id==='s01';})[0];" +
   " return r.seq[2]==='A' && r.edited[2]===true;})()");
/* ここまでの検査で九九の表とかけ算（No.1〜14）もわり算（No.15〜30）も
   全員ぶん埋めてしまっている（学級差・記入率の検査の下ごしらえ）。
   触れていないマスを見るには、まだ誰も触れていない単元
   （たし算とひき算の筆算・No.31〜48）を使う。 */
ok("触れていないマスは edited が立たない",
   "(function(){var t=apiUnitTable('算数','たし算とひき算の筆算');" +
   " var r=t.rows.filter(function(x){return x.id==='s01';})[0];" +
   " return r.seq[0]===null && r.edited[0]===false;})()");
clockAt("2026-05-22T12:00:00+09:00");      // 開いている時間
ok("edited は No（chip の位置）と対応する。ロック済みの過去の記録でも貫通できる",
   "(function(){apiSaveAs('算数','s02',31,'A++');" +   /* この単元の先頭マス */
   " var t=apiUnitTable('算数','たし算とひき算の筆算');" +
   " var r=t.rows.filter(function(x){return x.id==='s02';})[0];" +
   " return r.seq[0]==='A++' && r.edited[0]===true;})()");
clockReal();
ok("児童ではない role では貫通できない（サーバ側の確認）",
   "(function(){BE('sakura@example.ed.jp');" +
   " var r=apiSaveAs('算数','s01',5,'A');" +
   " BE('sensei@example.ed.jp');" +
   " return r.ok===false;})()");
clockReal();
as("sensei@example.ed.jp");

console.log("■ 単元の評価の採用は、児童1人ごとの記入率で決まる（学級全体では見ない）");
/* 以前は学級全体の記入率で「単元の評価をする」自体を弾いていたが、それだと
   足の速い児童の評価まで足の遅い児童に合わせて止まってしまう。
   いまは押すこと自体はいつでもでき、児童1人ずつの記入率で採用の可否が決まる。 */
ok("apiUnitTable が fillRate と rateMin（学級全体・目安）を返す",
   "(function(){var t=apiUnitTable('算数','たし算とひき算の筆算');" +
   " return t.ok && typeof t.fillRate==='number' && t.rateMin===0.8;})()",
   "apiUnitTable('算数','たし算とひき算の筆算')");
ok("記入率は 入力ぶん ÷ (児童数×時数) と一致する（いま1/72）",
   "(function(){var t=apiUnitTable('算数','たし算とひき算の筆算');" +
   " return Math.abs(t.fillRate - 1/72) < 1e-9;})()");
ok("apiUnitTable の行に ready（この児童が採用の水準か）が入る。s02はNo.31の1件だけ",
   "(function(){var t=apiUnitTable('算数','たし算とひき算の筆算');" +
   " var s02=t.rows.filter(function(r){return r.id==='s02';})[0];" +
   " return s02.n===1 && s02.total===18 && s02.ready===false;})()",
   "apiUnitTable('算数','たし算とひき算の筆算').rows");
ok("(下ごしらえ) s01は8割未満(14/18)、s03は8割以上(15/18)にする",
   "(function(){" +
   " for(var no=32;no<=45;no++) apiSaveAs('算数','s01',no,'B');" +     /* 14件 */
   " for(var no=31;no<=45;no++) apiSaveAs('算数','s03',no,'B');" +     /* 15件 */
   " return true;})()");
ok("記入が少ない児童がいても押せる。採用1人・見送り2人（学級全体では止めない）",
   "(function(){var r=apiSetRated('算数','たし算とひき算の筆算',true);" +
   " return r.ok===true && r.adopted===1 && r.skipped===2;})()",
   "apiSetRated('算数','たし算とひき算の筆算',true)");
ok("8割未満(14/18・77.8%)の児童は採用されない",
   "Final.unitValue('算数','s01','たし算とひき算の筆算') === null");
ok("8割未満(1/18)の児童も同様に採用されない",
   "Final.unitValue('算数','s02','たし算とひき算の筆算') === null");
ok("8割以上(15/18・83.3%)の児童は採用される",
   "typeof Final.unitValue('算数','s03','たし算とひき算の筆算') === 'string'");
ok("記入が1つも無い児童は、採用にも見送りにも数えない（provSymが無いだけ）",
   "Final.unitValue('算数','s09','たし算とひき算の筆算') === null");
ok("(下ごしらえ) s01をもう1コマ足して8割以上にする（15/18）",
   "(function(){apiSaveAs('算数','s01',46,'B'); return true;})()");
ok("「仮値をまとめて採用」も同じしきい値で見送る。s01は追いついたので採用、s02はまだ見送り",
   "(function(){var r=apiAdoptAll('算数','たし算とひき算の筆算',false);" +
   " return r.ok===true && r.put===1 && r.skipped===1 &&" +
   " typeof Final.unitValue('算数','s01','たし算とひき算の筆算')==='string' &&" +
   " Final.unitValue('算数','s02','たし算とひき算の筆算')===null;})()",
   "apiAdoptAll('算数','たし算とひき算の筆算',false)");
ok("記入率が低くても「もどす」（非表示に戻す）は妨げない",
   "(function(){" +   /* 時こくと時間。記入率はまだ低いまま */
   " var r=apiSetRated('算数','時こくと時間',false);" +
   " return r.ok===true && Master.unitOf('算数',60).rated===false;})()",
   "apiUnitTable('算数','時こくと時間').fillRate");

console.log("■ 授業番号の開始位置（開始No）");
/* 紙のノートで既に何時間か進めていて、この道具は続きの番号から
   使いたい、という場合のための設定。国語は他の検査にほぼ出てこないので
   ここで自由に使う（60時間・単元なし）。 */
as("sensei@example.ed.jp");
ok("既定は No.1 から", "(function(){var s=Master.subject('国語');" +
   " return s.from===1 && s.to===60;})()");
ok("開始Noを変えられる", "apiSaveSubject('国語',60,true,21).ok===true");
ok("範囲が [開始No, 開始No+時数-1] になる",
   "(function(){var s=Master.subject('国語'); return s.from===21 && s.to===80;})()",
   "Master.subject('国語')");
ok("児童の読み取りが新しい範囲で始まる（1行目が No.1 ではない）",
   "(function(){BE('sakura@example.ed.jp');" +
   " var rows=Store.read('国語','s09');" +
   " BE('sensei@example.ed.jp');" +
   " return rows.length===60 && rows[0].no===21 && rows[rows.length-1].no===80;})()",
   "Store.read('国語','s09').slice(0,1)");
ok("範囲の外（開始Noより前）には書けない", "Store.saveAs('国語','s09',20,'A').ok === false");
ok("範囲の外（終了Noより後）には書けない", "Store.saveAs('国語','s09',81,'A').ok === false");
ok("範囲の内（開始No ちょうど）には書ける", "Store.saveAs('国語','s09',21,'A').ok === true");
ok("apiTeacherBoot にも from と to が出る",
   "(function(){var s=apiTeacherBoot().subjects['国語'];" +
   " return s.from===21 && s.to===80;})()");
ok("diagnose が開始位置を報告する",
   "apiDiagnose().lines.some(function(l){ return l.indexOf('国語')>=0 && l.indexOf('No.21')>=0; })",
   "apiDiagnose().lines");
ok("時数だけ変えても開始Noは維持される（4引数目を省くと1に戻ってしまうのを防ぐ）",
   "(function(){apiSaveSubject('国語',62,true,Master.subject('国語').from);" +
   " var s=Master.subject('国語'); return s.from===21 && s.total===62 && s.to===82;})()",
   "Master.subject('国語')");
ok("元に戻せる（開始No=1）",
   "(function(){apiSaveSubject('国語',60,true,1);" +
   " var s=Master.subject('国語'); return s.from===1 && s.to===60;})()");

console.log("■ 出力");
as("sensei@example.ed.jp");
ok("通知表用の表を書き出せる",
   "(function(){var r=exportTerm('算数',1);" +
   "return r.ok && r.sheet==='出力_算数_1学期' && SH_HAS(r.sheet);})()",
   "exportTerm('算数',1)");
ok("同じ名前で作り直しても増えない",
   "(function(){exportTerm('算数',1);exportTerm('算数',1);return SH_COUNT('出力_算数_1学期')===1;})()");
ok("児童は書き出せない", "(function(){CURRENT_EMAIL_STUDENT();return exportTerm('算数',1).ok===false;})()");
as("sensei@example.ed.jp");

console.log("■ 80%の境界・個別採用・採用後の記入削除");
ev("SpreadsheetApp.getActive().getSheetByName('単元マスタ').appendRow(['国語','境界検査',1,10,0,1,false]); Master.clearCache();" +
   "for(var no=1;no<=7;no++) apiSaveAs('国語','s01',no,'B');");
ok("70%では個別採用できない", "apiAdopt('国語','境界検査','s01','A').ok===false");
ok("70%では期末評定にも混入しない", "apiTermTable('国語',1).rows[0].per[0]===null && apiTermTable('国語',1).rows[0].rank===null");
ev("apiSaveAs('国語','s01',8,'休');");
ok("休を含む80%ちょうどで採用できる", "apiSetRated('国語','境界検査',true).adopted===1 && apiUnitTable('国語','境界検査').rows[0].final==='B'");
ok("80%では児童に採用値を返す", "Aggregate.unitsForStudent('国語','s01',Store.read('国語','s01'))[0].sym==='B'");
ev("apiSaveAs('国語','s01',8,'');");
ok("採用後に70%へ下がると教師画面は未評価", "apiUnitTable('国語','境界検査').rows[0].final===null");
ok("採用後に70%へ下がると児童画面も未評価", "Aggregate.unitsForStudent('国語','s01',Store.read('国語','s01'))[0].sym===null");
ok("保存済み評価があっても70%は期末集計から除外", "apiTermTable('国語',1).rows[0].per[0]===null && apiTermTable('国語',1).rows[0].rank===null");
ev("exportTerm('国語',1)");
ok("出力でも単元は -、仮評定は空欄", SHEETS['出力_国語_1学期'][1][2]==='-' && SHEETS['出力_国語_1学期'][1][4]==='');
ok("80%未満でも採用取り消しは可能", "apiAdopt('国語','境界検査','s01','').ok===true");
ev("apiSaveAs('国語','s01',8,'/');");
ok("/を含む80%ちょうどで個別採用できる", "apiAdopt('国語','境界検査','s01','A').ok===true");
ok("再び80%に達すると期末へ反映", "apiTermTable('国語',1).rows[0].per[0]==='A'");

console.log("■ 行の枠・一斉の消去・メモ（PR #112 のレビュー指摘）");
clockAt("2026-06-10T12:00:00+09:00");
as("sensei@example.ed.jp");
ok("記録の枠が尽きていても新しい行を書ける（書く前に枠を広げる）",
   "apiSaveAs('算数','s02',60,'B').ok===true", "apiSaveAs('算数','s02',60,'B')");
const filled61 = () => ev("Object.values(Store.readAll('算数')).filter(function(m){return m[61];}).length");
ev("apiBulk('算数',61,'B',false)");
ok("一斉入力で全員に入る", filled61() === ev("Roster.all().length"), "Roster.all().length");
ok("「消す」を上書きの印なしで送っても何も消えない",
   (function(){ const r = ev("apiBulk('算数',61,'',false)"); return r.ok && r.put === 0 && filled61() === ev("Roster.all().length"); })());
ok("「消す」を上書きの印ありで送ると全員ぶん消える",
   (function(){ const r = ev("apiBulk('算数',61,'',true)"); return r.ok && r.put > 0 && filled61() === 0; })());
ok("ロック解除を付けて、外せる",
   "(function(){var a=apiSetUnlock('student','','s01',true),on=Meta.isStudentUnlocked('s01',new Date())," +
   "b=apiSetUnlock('student','','s01',false);return a.ok&&on&&b.ok&&!Meta.isStudentUnlocked('s01',new Date());})()");
ev("apiSetUnlock('student','','s01',true)");
MAXR["メモ"] = SHEETS["メモ"].length;          /* 枠いっぱいまで育ったメモ */
ok("枠いっぱいのメモでも最後の1行を消せる",
   "(function(){var r=apiSetUnlock('student','','s01',false);" +
   "return r.ok && !Meta.isStudentUnlocked('s01',new Date()) && SpreadsheetApp.getActive().getSheetByName('メモ').getLastRow()===1;})()");
ok("消したあとの最初の書き込みは2行目に入る",
   "(function(){var r=apiSetUnlock('student','','s02',true);" +
   "return r.ok && Meta.isStudentUnlocked('s02',new Date()) && apiSetUnlock('student','','s02',false).ok;})()");
SHEETS["枠の検査"] = [["見出し"],["a"],["b"]]; MAXR["枠の検査"] = 3;
ev("deleteRowsSafe_(SpreadsheetApp.getActive().getSheetByName('枠の検査'), 2, 2)");
ok("固定行より下を枠ごと消すときは1行残して空にする",
   SHEETS["枠の検査"].length === 1 && MAXR["枠の検査"] === 2);
delete SHEETS["枠の検査"];
ok("新しいシート（枠1000行）へ1500行を写せる",
   "(function(){var sh=SpreadsheetApp.getActive().insertSheet('枠の検査2');var v=[];" +
   "for(var i=0;i<1500;i++) v.push([i]);ensureRows_(sh,1500);sh.getRange(1,1,1500,1).setValues(v);" +
   "return sh.getLastRow()===1500;})()");
delete SHEETS["枠の検査2"];
clockReal();

console.log("■ 試算はサーバで計算する・代理入力は1人ぶんの行を返す");
clockAt("2026-06-10T12:00:00+09:00");
as("sensei@example.ed.jp");
/* s03 の「九九」を B×8 → A+×6 にする。後半の中央値は A+、最頻値は B で、単元の仮値から違う。 */
for(let no = 1; no <= 14; no++) ev("apiSaveAs('算数','s03'," + no + ",'" + (no <= 8 ? "B" : "A+") + "')");
ev("apiAdopt('算数','九九の表とかけ算','s03','')");
const valueOfSymOut = x => ev("valueOfSym(" + JSON.stringify(x) + ")");
const rowOf = (t, id) => t.rows.filter(r => r.id === id)[0];
const simT  = ev("apiTermTable('算数',1,false,{stat:'最頻値'})");
const baseT = ev("apiTermTable('算数',1,false)");
ok("試算の印が立ち、本番の式（baseRule）も返る",
   simT.ok && simT.simulated === true && simT.rule.stat === "最頻値" && simT.baseRule.stat === "後半の中央値" &&
   baseT.simulated === false);
ok("代表値の試算は単元の仮値から計算し直す（s03 の九九が A+ → B）",
   rowOf(baseT, "s03").per[0] === "A+" && rowOf(simT, "s03").per[0] === "B",
   "JSON.stringify([apiTermTable('算数',1,false).rows.filter(r=>r.id==='s03')[0].per, apiTermTable('算数',1,false,{stat:'最頻値'}).rows.filter(r=>r.id==='s03')[0].per])");
ev("apiSaveRule({stat:'最頻値'}); clearAllCache();");
const realT = ev("apiTermTable('算数',1,false)");
ok("試算の結果は、本当に設定を変えたときと全員一致する",
   realT.rows.every(r => { const m = rowOf(simT, r.id);
     return m && m.val === r.val && m.rank === r.rank && JSON.stringify(m.per) === JSON.stringify(r.per); }));
ev("apiSaveRule({stat:'後半の中央値'}); clearAllCache();");
ok("試算の A下限・C上限も同じ式で効く",
   (function(){ const t = ev("apiTermTable('算数',1,false,{aFrom:'B',cTo:'C'})");
     return t.ok && t.simulated && t.rows.every(r => r.val == null || r.rank === (r.val >= valueOfSymOut('B') ? "A" : r.val <= valueOfSymOut('C') ? "C" : "B")); })());
ok("知らない代表値の試算は断る", "apiTermTable('算数',1,false,{stat:'でたらめ'}).ok===false");
ok("知らない代表値は設定にも保存できない", "apiSaveRule({stat:'でたらめ'}).ok===false && Config.rule().stat==='後半の中央値'");
ok("代表値の一覧は教師画面の起動で渡る",
   "(function(){var b=apiTeacherBoot();return Array.isArray(b.statNames) && b.statNames.length===STAT_NAMES.length && b.statNames.indexOf('最高')>=0;})()");
ok("代理入力の保存は1人ぶんの行だけを返す",
   "(function(){var r=apiSaveAsUnit('算数','九九の表とかけ算','s03',14,'B');" +
   "return r.ok && !r.rows && r.row.id==='s03' && r.row.seq[13]==='B' && r.row.edited[13]===true && 'diff' in r.row;})()",
   "apiSaveAsUnit('算数','九九の表とかけ算','s03',14,'B')");
ok("1人ぶんの行は表全体の同じ行と一致する（学級差も含む）",
   "(function(){var r=apiSaveAsUnit('算数','九九の表とかけ算','s03',13,'A');var t=apiUnitTable('算数','九九の表とかけ算');" +
   "var a=t.rows.filter(function(x){return x.id==='s03';})[0];" +
   "return ['n','prov','provVal','c','d','final','ready','diff'].every(function(k){return a[k]===r.row[k];}) && JSON.stringify(a.seq)===JSON.stringify(r.row.seq);})()");
as("sakura@example.ed.jp");
ok("児童は代理入力の保存を呼べない", "apiSaveAsUnit('算数','九九の表とかけ算','s03',1,'A').ok===false");
as("sensei@example.ed.jp");
clockReal();

console.log("■ まとめて採用は、個別に決めた評定を消さない");
{
  as("sensei@example.ed.jp");
  const rows = ev("apiTermTable('算数',1,true)").rows.filter(r => r.rank);
  const one = rows[0], other = one.rank === "B" ? "A" : "B";
  const finalOf = () => ev("apiTermTable('算数',1,true)").rows.filter(r => r.id === one.id)[0].final;
  ev("apiSetRank('算数',1,'" + one.id + "','" + other + "')");
  ev("apiAdoptRanks('算数',1,true)");
  ok("残りだけを埋める（個別の評定が残る）", finalOf() === other);
  ok("仮評定のある全員が確定する", ev("apiTermTable('算数',1,true)").rows.every(r => !r.rank || r.final));
  ev("apiAdoptRanks('算数',1,false)");
  ok("揃え直すと仮評定に戻る", finalOf() === one.rank);
}

console.log("■ 操作の記録（Usage.gs）");
{
  const T0 = new RealDate("2026-12-01T10:00:00+09:00").getTime();
  const e = (sec, lap, stage, name, strong, value, work) =>
    [T0 + sec * 1000, work || "w1", lap, "算数", 2, stage, name, strong === undefined ? "" : strong, value || 0];
  sandbox.EV1 = [
    e(0,1,1,"段階"), e(9,1,1,"採用へ進む",1), e(9,1,2,"段階"),
    e(12,1,2,"押せない物","",3),
    e(15,1,1,"段階"), e(20,1,2,"段階"),                       /* 段階1を見ただけで戻った */
    e(22,1,2,"採用",0,2), e(25,1,2,"出力へ進む",1), e(25,1,3,"段階"), e(27,1,3,"縦コピー",1),
    e(40,2,1,"段階"), e(41,2,1,"採用へ進む",1), e(41,2,2,"段階"), e(43,2,2,"個別変更",0),
    e(45,2,1,"段階"), e(47,2,1,"説明",0), e(48,2,2,"段階"), e(50,2,2,"採用",1,0)
  ];
  sandbox.EV2 = [e(86400 * 40,1,1,"段階","",0,"w2"), e(86400 * 40 + 5,1,1,"採用へ進む",1,0,"w2")];
  as("sakura@example.ed.jp");
  ok("児童は書けない", "apiUsageLog(EV1).ok === false");
  as("sensei@example.ed.jp");
  ok("書ける", "apiUsageLog(EV1).put === EV1.length && apiUsageLog(EV2).put === 2");
  ok("知らない出来事・知らない教科は捨てる",
     "apiUsageLog([[Date.now(),'w1',1,'算数',2,1,'=HYPERLINK(1)',1,0],[Date.now(),'w1',1,'さくら',2,1,'採用',1,0]]).put === 0");
  const flat = JSON.stringify(SHEETS["操作記録"]);
  ok("メール・児童の名前・児童IDが入らない", !/@|さくら|あおい|s0\d/.test(flat) && flat.indexOf("教師1") > 0);
  const m = ev("Usage.measure(Usage.rows())");
  ok("見ただけの往復 2・2周目以降の行き来 1・押せない物 1",
     m[0].peek === 2 && m[0].back === 1 && m[0].dead === 1);
  ok("強調以外を先に押したのは 3/7", m[0].firstSub === 3 && m[0].first === 7);
  ok("未確認のまま採用 1・2周・最初の操作まで中央値1秒", m[0].adoptBlind === 1 && m[0].laps === 2 && m[0].wait === 1);
  ok("前回からの間隔 40日", m[0].gap === null && m[1].gap === 40);
  ok("まとめが読める", "showUsage().join('').indexOf('前回から40日') > 0");
}

console.log("■ シートの用意");
ev("setupSheets()");
ok("setupSheets が走る（既にあるので何もしない）", alerts.length >= 1, "alerts.length");

console.log("■ 年度替わり（archiveYear / erasePersonalInfo）");
as("sensei@example.ed.jp");
ev("apiSaveAs('算数','s01',1,'A');");   /* 消える更新者を確かめるため教師の書き込みを入れる */
ev("apiSaveReflection('算数','九九の表とかけ算','くふうした','s01');");
ev("apiSaveReflection('算数','わり算','あおいさんに教えてもらった','s02');");
ev("apiSaveLessonTitle('算数',1,'かけ算のきまり');");
ok("記録の更新者にメールが入る（消去対象の列）",
   SHEETS["記録"].slice(1).some(r => r[5] === "sensei@example.ed.jp"));

SHEETS["単元マスタ"][1][6] = true;
ev("archiveYear();");
ok("「児童に見せている」は写しに残り、新しい年度には持ち越さない",
   SHEETS["単元マスタ_2026"][1][6] === true && SHEETS["単元マスタ"].slice(1).every(r => r[6] === false));
ok("名簿_2026 に名簿が値で残る",
   SHEETS["名簿_2026"] && SHEETS["名簿_2026"][1][2] === "あおい"
   && SHEETS["名簿_2026"][1][3] === "aoi@example.ed.jp");
ok("記録_2026 に今年度の記録が写る",
   SHEETS["記録_2026"] && SHEETS["記録_2026"].slice(1).some(r => r[5] === "sensei@example.ed.jp"));
ok("現行の記録・確定のデータ行は消えている",
   SHEETS["記録"].length === 1 && SHEETS["確定"].length === 1);
ok("年度が 2027 に進んだ", "Config.year()===2027");
ok("メモ_2026 にふりかえりが写る",
   !!SHEETS["メモ_2026"] && SHEETS["メモ_2026"].some(r => r[0] === "ふりかえり" && r[4] === "くふうした"));
ok("現行のメモは空になる", !!SHEETS["メモ"] && SHEETS["メモ"].length === 1);
ok("前年のふりかえりは画面に出ない", "Object.keys(Meta.reflectionsFor('算数','s01')).length===0");
ok("現行の名簿は消えていない", SHEETS["名簿"] && SHEETS["名簿"].length === 5);

/* 名簿を新年度に入れ替えても、前年ぶんは名簿_2026 に残る */
SHEETS["名簿"] = [["児童ID","出席番号","氏名","メール"],
  ["t01",1,"ひなた","hinata@example.ed.jp"]];
ev("clearAllCache()");
ok("名簿を替えても名簿_2026の前年値は残る",
   SHEETS["名簿_2026"][1][2] === "あおい" && SHEETS["名簿_2026"][1][3] === "aoi@example.ed.jp");
ok("新しい名簿が読める", "Roster.all()[0].name==='ひなた'");

/* 過年度を見る（見るだけ） */
ok("教科・単元・設定も写り、写しに教師メールは残らない",
   SHEETS["単元マスタ_2026"].length === SHEETS["単元マスタ"].length && !!SHEETS["教科マスタ_2026"]
   && SHEETS["設定_2026"].some(r => r[0] === "教師メール" && r[1] === ""));
ok("今年度の画面は新しい名簿で、選べる過年度が付く",
   "(function(){var b=apiTeacherBoot();return b.ok&&b.year===2027&&b.names.length===1&&b.years.join()==='2026';})()");
ok("過年度の画面は前の年度の名簿と年度",
   "(function(){var b=apiPast(2026,'apiTeacherBoot',[]);return b.ok&&b.year===2026&&b.names.some(function(s){return s.name==='あおい';});})()");
const beforePast = JSON.stringify(SHEETS);
ok("過年度の単元の表に前の年度の記号と見出しが出る",
   "(function(){var t=apiPast(2026,'apiUnitTable',['算数','九九の表とかけ算',true]);" +
   "return t.ok&&t.rows.some(function(r){return r.id==='s01'&&r.n>0;})&&t.lessonTitles['1']==='かけ算のきまり';})()");
ok("過年度の期末評定と個人カルテも読める",
   "apiPast(2026,'apiTermTable',['算数',0,true,null]).rows.length>1 && apiPast(2026,'apiStudentCarte',['s01']).ok");
ok("過年度を見ても、今年度の表は今年度のまま（キャッシュが混ざらない）",
   "(function(){var t=apiUnitTable('算数','九九の表とかけ算',false);return t.ok&&t.rows.length===1&&t.rows[0].id==='t01'&&t.rows[0].n===0&&PAST===0;})()");
ok("過年度では書く口を断り、どのシートも変わらない",
   "!apiPast(2026,'apiSaveAs',['算数','s01',1,'B']).ok && !apiPast(2026,'constructor',[]).ok && !apiPast(2025,'apiTeacherBoot',[]).ok");
ok("過年度を見ただけでは、どのシートも変わらない", JSON.stringify(SHEETS) === beforePast);
const mast_ = SHEETS["単元マスタ_2026"]; delete SHEETS["単元マスタ_2026"];
ok("単元の写しが無い年度は、今の単元で読む", "apiPast(2026,'apiUnitTable',['算数','九九の表とかけ算',true]).ok");
SHEETS["単元マスタ_2026"] = mast_;
as("sakura@example.ed.jp");
ok("教師でなければ過年度を読めない", "!apiPast(2026,'apiTeacherBoot',[]).ok");
as("sensei@example.ed.jp");
/* 校務盤が年度だけ先に進めた時：前の年度の記録がキャッシュから出ない */
ev("apiUnitTable('算数','九九の表とかけ算',false); CacheService.getScriptCache().put('rec|算数|t01','[[\"x\"]]',60); CacheService.getScriptCache().put('cfgYear','2026',60);");
ok("年度が外から進んだら、前の年度のキャッシュを捨てる",
   "(function(){Config.clearCache();Config.year();return CacheService.getScriptCache().get('rec|算数|t01')===null;})()");

/* 保存直後の再実行は行を重ねない（二度押し・冪等は「最終保存日時」で守る） */
const rosterSnapshotLen = SHEETS["名簿_2026"].length;
ev("archiveYear();");
ok("二度目で名簿_2027は作られない",
   !SHEETS["名簿_2027"] && SHEETS["名簿_2026"].length === rosterSnapshotLen
   && ev("Config.year()") === 2027);

/* 消去の拒否（何も変わらないこと） */
as("sakura@example.ed.jp");
ok("所有者でなければ消せない",
   "erasePersonalInfo(2026,'2026年度の個人情報を消去').join('').indexOf('×')>=0");
as("sensei@example.ed.jp");
ok("確認の語が違うと確定しない",
   "erasePersonalInfo(2026,'消去します').join('').indexOf('×')>=0");
ok("今年度は消せない",
   "erasePersonalInfo(2027,'2027年度の個人情報を消去').join('').indexOf('×')>=0");
ok("拒否では何も変わらない",
   SHEETS["名簿_2026"][1][2] === "あおい"
   && SHEETS["記録_2026"].slice(1).some(r => r[5] === "sensei@example.ed.jp"));

ev("erasePersonalInfo(2026,'2026年度の個人情報を消去');");
ok("名簿_2026 の氏名が 児童NNN になる",
   SHEETS["名簿_2026"][1][2] === "児童001" && SHEETS["名簿_2026"][4][2] === "児童004");
ok("名簿_2026 のメールが <年度>-児童NNN になる",
   SHEETS["名簿_2026"][1][3] === "2026-児童001" && SHEETS["名簿_2026"][4][3] === "2026-児童004");
ok("記録_2026 の更新者も仮名になる",
   SHEETS["記録_2026"].slice(1).every(r => !r[5] || r[5] === "2026-教師001")
   && SHEETS["記録_2026"].slice(1).some(r => r[5] === "2026-教師001"));
ok("仮名の対応表は終わったら消す", "SH_HAS('消去_対応表')===false");
ok("メモ_2026 のふりかえりは本文が消える",
   SHEETS["メモ_2026"].slice(1).filter(r => r[0] === "ふりかえり").length === 2 &&
   SHEETS["メモ_2026"].slice(1).filter(r => r[0] === "ふりかえり").every(r => r[4] === "（消去）"));
ok("メモ_2026 の授業見出しは残る",
   SHEETS["メモ_2026"].some(r => r[0] === "授業見出し" && r[4] === "かけ算のきまり"));
ok("運用ログに個人情報を残さない",
   SHEETS["運用ログ"] && SHEETS["運用ログ"].flat().join(" ").indexOf("@") < 0);
ok("現行の名簿（新年度）は消さない",
   SHEETS["名簿"][1][2] === "ひなた" && SHEETS["名簿"][1][3] === "hinata@example.ed.jp");

console.log("■ 年度保存の強化（レビュー指摘の回帰）");

/* 記録のキャッシュは年度保存で捨てる（前年の評価が画面に残らない） */
ev("apiReadAs('算数','t01');");
ok("保存前は児童の記録キャッシュがある",
   "CacheService.getScriptCache().get('rec|算数|t01')!==null");

/* 前の保存から日が経っていれば、記録の無い年度でも普通に進められる */
ev("configSet({'最終保存日時': new Date(Date.now() - 60*24*3600*1000)});");
ev("archiveYear();");
ok("無記録の年度も保存して 2028 へ進む",
   SHEETS["名簿_2027"] && SHEETS["名簿_2027"][1][2] === "ひなた"
   && ev("Config.year()") === 2028);
ok("無記録年度の記録_2027は見出しだけの写し",
   SHEETS["記録_2027"] && SHEETS["記録_2027"].length === 1);
ok("年度保存で記録キャッシュが捨てられる",
   "CacheService.getScriptCache().get('rec|算数|t01')===null"
   + " && CacheService.getScriptCache().get('lsn|算数')===null");

/* ロックが取れないときは年度保存を断る（複写のあいだに保存が割り込まない） */
ev("LockService = {getScriptLock: () => ({tryLock: () => false, hasLock: () => false, releaseLock(){}})};");
ok("ロック中は年度保存を断る", "archiveYear().join('').indexOf('×')>=0");
ev("LockService = {getScriptLock: LOCK_FAKE};");

/* ロックが取れない読み取りはキャッシュを作らない（保存中の前年値を残さない） */
ev("CacheService.getScriptCache().remove('rec|算数|t01');");
ev("LockService = {getScriptLock: () => ({tryLock: () => false, hasLock: () => false, releaseLock(){}})};");
ev("apiReadAs('算数','t01');");
ok("ロック中の読み取りはキャッシュを作らない",
   "CacheService.getScriptCache().get('rec|算数|t01')===null");
ev("LockService = {getScriptLock: LOCK_FAKE};");

/* 作りかけで止まった空の写しは作り直す（中身の無い写しのまま元を消さない） */
SHEETS["名簿_2028"] = [];
ev("configSet({'最終保存日時': new Date(Date.now() - 60*24*3600*1000)});");
ev("archiveYear();");
ok("空の写しは作り直して 2029 へ進む",
   SHEETS["名簿_2028"].length > 1 && SHEETS["名簿_2028"][1][2] === "ひなた"
   && ev("Config.year()") === 2029);

/* 「年度を進めたあと・最終保存年度を書く前」で止まった前回ぶんの回復 */
SHEETS["名簿_2030"] = SHEETS["名簿"].map(r => r.slice());
ev("configSet({'年度':2031});");
ev("archiveYear();");
ok("中断していた前回ぶんはマーカーだけ追いつかせる",
   "Config.get('最終保存年度',0)===2030 && Config.year()===2031");
ok("回復時は今年度の写しを作らない", !SHEETS["名簿_2031"]);
ev("archiveYear();");
ok("回復直後の再実行も何もしない", !SHEETS["名簿_2031"] && ev("Config.year()") === 2031);
ev("configSet({'最終保存日時': new Date(Date.now() - 60*24*3600*1000)});");
ev("archiveYear();");
ok("日が経てば今年度を普通に保存できる",
   SHEETS["名簿_2031"] && ev("Config.year()") === 2032);

/* ---- 年度替わりを、教師画面だけで行う ---- */
console.log("\n[年度替わり（教師画面）]");
{
  Object.keys(SHEETS).filter(n => /_\d{4}$/.test(n)).forEach(n => { delete SHEETS[n]; });
  ev("configSet({'年度':2025,'最終保存年度':2024,'最終保存日時':'','学級':'3年1組'}); clearAllCache();");
  SHEETS["名簿"] = [["児童ID","出席番号","氏名","メール","最初に登校した日","最後に登校する日"], ["a1",1,"旧 一","old1@example.ed.jp","",""], ["a2",2,"旧 二","","","2025-10-01"], ["a3",3,"旧 三","","",""]];
  SHEETS["記録"] = [SHEETS["記録"][0], ["算数","a1",1,"A",new Date("2025-06-01T09:00:00+09:00"),"old1@example.ed.jp"]];
  const X = {text:"番号\t氏名\tメール\n1\t新　一\tNEW1@example.ed.jp\n２\t新 二\t", grade:"4", cls:"2"};
  const before = JSON.stringify(SHEETS), see = ev("apiYearTurn(" + JSON.stringify(X) + ")");
  ok("見せるだけでは1件も書かない", see.ok && !see.stop && JSON.stringify(SHEETS) === before && /2025年度の控えを作る/.test(see.say[0]) && /4年2組の2人/.test(see.say.join()));
  const roster = JSON.stringify(SHEETS["名簿"]), rec = JSON.stringify(SHEETS["記録"]);
  const done = ev("apiYearTurn(" + JSON.stringify(X) + "," + JSON.stringify(see.sig) + ")");
  ok("控えを作り、年度・学級・名簿が新しくなり、記録は空になる" + (done.ok ? "" : "（" + done.why + "）"), done.ok && JSON.stringify(SHEETS["名簿_2025"]) === roster && JSON.stringify(SHEETS["記録_2025"]) === rec
     && ev("Config.year()") === 2026 && ev("Config.className()") === "4年2組" && SHEETS["記録"].length === 1
     && ev("Roster.every().map(s=>s.id+s.name+s.email).join()") === "k2026n01新 一new1@example.ed.jp,k2026n02新 二" && !SHEETS["名簿"][2][5]);
  { const keep = JSON.stringify(SHEETS), back = () => { const k = JSON.parse(keep); Object.keys(SHEETS).forEach(n => { delete SHEETS[n]; }); Object.assign(SHEETS, k); ev("clearAllCache()"); };
    /* 前の年度の控えだけがあり、最終保存年度の印が無い（途中で止まった）時も、今年度に進める */
    ev("configSet({'年度':2025,'最終保存年度':0,'最終保存日時':new Date()}); clearAllCache();"); ["名簿", "記録", "確定", "メモ"].forEach(n => { delete SHEETS[n + "_2025"]; }); SHEETS["名簿_2024"] = SHEETS["名簿"].map(r => r.slice()); SHEETS["記録"].push(["算数","k2026n01",1,"A","2026-03-01",""]);
    const a = ev("apiYearTurn(" + JSON.stringify(X) + ")"), b = ev("apiYearTurn(" + JSON.stringify(X) + "," + JSON.stringify(a.sig) + ")");
    ok("保存の印が欠けていても進む" + (b.ok ? "" : "（" + b.why + "）"), b.ok && ev("Config.year()") === 2026 && SHEETS["記録_2025"].length === 2 && SHEETS["記録"].length === 1);
    ev("configSet({'年度':2025}); clearAllCache();"); SHEETS["記録"].push(["算数","k2026n02",1,"B","2026-03-02",""]);
    ok("中身の違う控えがあれば、消さずに止まる", /中身が違います/.test(ev("apiYearTurn(" + JSON.stringify(X) + ")").stop) && ev("apiYearTurn(" + JSON.stringify(X) + ",'x')").ok === false && SHEETS["記録"].length === 2);
    back(); }
  ok("記録がまだ無ければ、名簿だけを入れ替え直せる（途中で止まった時の続き）", (() => { const a = ev("apiYearTurn({text:'4\\t2\\t1\\t直 一'})"); const b = ev("apiYearTurn({text:'4\\t2\\t1\\t直 一'}," + JSON.stringify(a.sig) + ")"); return b.ok && ev("Roster.every().length") === 1 && ev("Config.year()") === 2026 && !SHEETS["名簿_2026"]; })());
  SHEETS["記録"].push(["算数","k2026n01",1,"A",new Date("2026-05-01T09:00:00+09:00"),""]);
  ok("今年度の記録があれば止まる", /入れ替えられません/.test(ev("apiYearTurn(" + JSON.stringify(X) + ")").stop) && ev("apiYearTurn(" + JSON.stringify(X) + ",'x')").ok === false && ev("Roster.every().length") === 1);
  ok("読めない名簿は、わけを言う", /2回あります/.test(ev("apiYearTurn({text:'1 あ\\n1 い',grade:1,cls:1})").why) && /学年と組/.test(ev("apiYearTurn({text:'1 あ'})").why));
}

/* ---- テンプレートとして開けるか ----
   doGet は gas/ の html を createTemplateFromFile で読む。GAS は文字列の中でも
   「<?」をテンプレートの始まりとみなすので、JS に "<?" と書くと、そこから先が
   サーバのコードとして読まれ、SyntaxError（行は Code の t.evaluate()）で画面が開かない。
   GAS と同じ規則で JS に組み立てて、文法として通るかを確かめる。 */
console.log("\n[テンプレート]");
function compileTemplate_(html){
  const out = ["var output=[];"];
  let i = 0;
  while(i < html.length){
    const a = html.indexOf("<?", i);
    if(a < 0){ out.push("output.push(" + JSON.stringify(html.slice(i)) + ");"); break; }
    out.push("output.push(" + JSON.stringify(html.slice(i, a)) + ");");
    const b = html.indexOf("?>", a + 2);
    if(b < 0) throw new SyntaxError("「<?」が閉じていない（" + html.slice(a, a + 40).replace(/\n/g, "⏎") + "）");
    let code = html.slice(a + 2, b);
    if(code.startsWith("!=")) out.push("output.push(" + code.slice(2) + ");");
    else if(code.startsWith("=")) out.push("output.push(String(" + code.slice(1) + "));");
    else out.push(code);
    i = b + 2;
  }
  return out.join("\n");
}
["student.html", "teacher.html", "hello.html"].forEach(function(f){
  const html = fs.readFileSync(path.join(APP_ROOT, "gas", f), "utf8");
  let err = null;
  try{ new Function(compileTemplate_(html)); }catch(e){ err = e.message; }
  ok("gas/" + f + " をテンプレートとして組み立てられる" + (err ? "（" + err + "）" : ""), !err);
});

console.log(ng ? "\n× " + ng + " 件だめだった" : "\n○ ぜんぶ通った");
process.exit(ng ? 1 : 0);
