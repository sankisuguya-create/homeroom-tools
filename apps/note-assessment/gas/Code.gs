/* apps/note-assessment/gas/src/ と generated/ をまとめて
   scripts/build.py が作る。正本を直すこと。 */

/* ==================== Scale.gs ==================== */
/* このファイルは apps/note-assessment/web/src/scale.js から
   scripts/build.py が作る。正本を直すこと。 */
/* ==================================================================
   評価スケール — プロジェクトの正本。
   児童画面と教師画面がこの1ファイルを読む。build.py が両方に差し込む。
   実装では GAS の Scale.gs と scale.html になる。

   段は**表**で持つ。以前は「基本字 × ニュアンス4」の掛け算で出していたが、
   上端だけ段数が違う形になったので、掛け算では表せなくなった。
   表なら、どの帯が何段でも同じ規則で扱える。

   保存は記号の文字列で行い、計算のときだけ値に変換する。
================================================================== */

/* 基本字は下から上へ。上位が増えたら末尾に足す。
   途中に差し込むと既存の内部値がずれて、過去の記録の意味が変わる。 */
const BASES = ["D","C","B","A","Z","Y"];

/* 帯ごとの刻み。段数は帯によって違う。

   D は1段。「やるべきことを何もしていない」に濃淡は要らない。
   C は2段。届いていない中での差はこの2つで足りる。
   B と A は4段。ここが最頻帯で、いちばん細かく見分ける。
   Z と Y は2段。上端でその細かさは使い分けられない。

   帯ごとに幅を変えたのは、**見分けが要るところに段を寄せる**ため。
   均等に刻むと、使わない段が増えるだけで判定が重くなる。 */
const MODS_ONE  = [""];
const MODS_TWO  = ["", "+"];
const MODS_FULL = ["−", "", "+", "++"];
const MODS_OF = {
  "D": MODS_ONE,  "C": MODS_TWO,
  "B": MODS_FULL, "A": MODS_FULL,
  "Z": MODS_TWO,  "Y": MODS_TWO
};

/* 内部値 1..N の並び。ここが唯一の正本で、変換はすべてこの表を引く。 */
const LEVELS = [];
BASES.forEach(b => (MODS_OF[b] || MODS_FULL).forEach(m => LEVELS.push(b + m)));
const NLEVEL = LEVELS.length;          // 15
const NBASE  = BASES.length;
const ALL_SYMS = LEVELS.slice();

/* 層の境目。コードのどこにも "Z" や "Y" を直接書かない。
   書いた瞬間、基本字を足したときにそこだけ取り残される。 */
const TOP_FROM     = "Z";   // これ以上は突破層（箔をかける・突破回数に数える）
const WARN_TO      = "C";   // これ以下は警告層（文字を赤にする）
const RELEASE_FROM = "Y";   // これ以上は、教師が解放するまで児童に出さない

/* 突破層の見た目は基本字ごとに1つ。段では変えない。
   字を足したらここに1行足す。未登録の字は金の箔。実体は material.css。 */
const BASE_LOOK = { "Z":"foil-gold", "Y":"foil-cosmic" };

/* スケールに乗らない記号。どちらも集計から外すが、理由が違うので分けて数える。
   休：児童がいなかった（個人の欠測）
   / ：その授業を評価に含めない（授業側の都合）。教師だけが設定する。 */
const OFF = "休", SKIP = "/";
const isMark = sym => sym === OFF || sym === SKIP;

const iTop     = BASES.indexOf(TOP_FROM);
const iWarn    = BASES.indexOf(WARN_TO);
const iRelease = BASES.indexOf(RELEASE_FROM);

/* 記号 → 基本字。スケール外（休・/・空・知らない記号）は "" を返す。 */
function baseOfSym(sym){
  if(!sym || isMark(sym)) return "";
  const b = String(sym).charAt(0);
  return BASES.indexOf(b) >= 0 ? b : "";
}
const iOf = sym => { const b = baseOfSym(sym); return b ? BASES.indexOf(b) : -1; };

const isTopSym     = sym => iOf(sym) >= iTop;
const isWarnSym    = sym => { const i = iOf(sym); return i >= 0 && i <= iWarn; };
const isReleaseSym = sym => iOf(sym) >= iRelease;   // 解放されるまで児童に出さない段

/* valueOf という名前は使わない。Object.prototype.valueOf と同名で、
   GAS ではトップレベル宣言がグローバルオブジェクト上のそれを隠す。 */
function valueOfSym(sym){                          // "A++" → 11／スケール外は null
  if(!sym || isMark(sym)) return null;
  const i = LEVELS.indexOf(String(sym));
  return i < 0 ? null : i + 1;
}
const symbolOf = v => LEVELS[v - 1];               // 11 → "A++"
const baseOf   = v => baseOfSym(LEVELS[v - 1]);
const isTopVal  = v => iOf(LEVELS[v - 1]) >= iTop;
const isWarnVal = v => { const i = iOf(LEVELS[v - 1]); return i >= 0 && i <= iWarn; };

/* 材質のクラス名。基本字ごとに1つ。 */
const lookOf = sym => BASE_LOOK[baseOfSym(sym)] || "foil-gold";

/* 帯の先頭の内部値。折れ線の目盛りを引くのに使う。 */
function bandStart(base){
  const i = LEVELS.indexOf(base + (MODS_OF[base] || MODS_FULL)[0]);
  return i + 1;
}
const bandSize = base => (MODS_OF[base] || MODS_FULL).length;

/* 児童に出してよい記号。解放されていない帯（Y 以上）を落とす。
   すでに入っている記号は、値が消えないよう残す。 */
function symsFor(opt){
  const released = !!(opt && opt.released);
  const keep     = opt && opt.keep;
  return LEVELS.filter(s => released || !isReleaseSym(s) || s === keep);
}

/* 中央値が2段の間に落ちたときは下側を採る（水増ししない）。
   順序尺度なので平均は取れない。 */
const symbolOfMedian = m => (m == null) ? null : symbolOf(Math.floor(m));

/* 古い記号を今の記号に置き換える表。
   D の4段を1段に、C の4段を2段に畳んだぶん、**内部値は動く**。
   意味が同じところへ寄せてある（D 系はすべて D、C−/C は C、C+/C++ は C+）。
   B 以上は記号も意味も変わらない。

   ※ 前の版（Z−/Z++ を捨てて Y を足した）からの置換もここに含めてある。
     すでに置換ずみのシートに対しては、その行が当たらないだけで害はない。 */
const SYM_MIGRATION = {
  "D−":"D", "D+":"D", "D++":"D",          // D は1段に畳む
  "C−":"C", "C++":"C+",                    // C は2段に畳む
  "Z−":"Z", "Z++":"Y+"                     // 前の版の名残
};

/* ==================== Config.gs ==================== */
/* ==================================================================
   Config.gs — 設定シートの読み書き。
   CacheService に5分置き、1回の呼び出しの中では1度だけ取り出す（kept_）。
   教師が設定を変えたら clearCache() を呼ぶ。
================================================================== */
/* 過年度（見るだけ）。apiPast（Year.gs）が動いている間だけ、年度が入る。
   その間は、名簿・記録などを「<名前>_<年度>」の写しから読み、キャッシュは
   今年度のものと混ざらないよう、その1回の呼び出しの中だけで持つ。 */
var PAST = 0, PAST_CACHE = {};
const PAST_FAKE = {
  get:       k => (k in PAST_CACHE ? PAST_CACHE[k] : null),
  getAll:    ks => { const o = {}; ks.forEach(k => { if(k in PAST_CACHE) o[k] = PAST_CACHE[k]; }); return o; },
  put:       (k, v) => { PAST_CACHE[k] = String(v); },
  putAll:    m => { Object.keys(m).forEach(k => { PAST_CACHE[k] = String(m[k]); }); },
  remove:    k => { delete PAST_CACHE[k]; },
  removeAll: ks => { ks.forEach(k => { delete PAST_CACHE[k]; }); }
};
function cache_(){ return PAST ? PAST_FAKE : CacheService.getScriptCache(); }

/* ------------------------------------------------------------------
   設定・名簿・マスタ・メモを、1回の呼び出しの中で使い回す。

   どれも「1つの値を引くたび」に呼ばれる（授業1つごとの単元・ロック時刻など）。
   そのたびに一時保存から取り直していて、児童が画面を1回開くだけで175往復していた
   （scripts/speedcheck.js が数を見張る）。最初の1回で4つをまとめて取る。

   **児童の記録（rec| ridx| lsn|）はここに入れない。** ロックの中で最新を読み直す物なので。
   返した値は使い回すので、呼ぶ側は書き換えない。
------------------------------------------------------------------ */
const KEEP_KEYS = ["cfg", "roster", "master", "meta_all", "final_all", "diag_ok"];
var KEPT = {}, KEPT_TEXT = null;       // 作った値と、まとめて取った文字（まだ解いていない分）
function kept_(key, load){
  if(KEPT[key] !== undefined) return KEPT[key];
  if(!KEPT_TEXT) KEPT_TEXT = cache_().getAll(KEEP_KEYS) || {};
  const c = KEPT_TEXT[key];
  const v = c ? JSON.parse(c) : load();
  return (KEPT[key] = v);
}
/* 直した後に呼ぶ。次に使う時に、読み直させる */
function dropKept_(key){
  delete KEPT[key];
  if(KEPT_TEXT) delete KEPT_TEXT[key];
  cache_().remove(key);
}
/* 使い回す分を全部捨てる（次に使う時に、一時保存から取り直す）。
   ・ロックを待った後。待っている間に、ほかの人が年度を進めた・解除を出したかもしれない
   ・今年度と過年度の切り替わり */
function resetKept_(){ KEPT = {}; KEPT_TEXT = null; }
/* 年度で中身が替わるシート。過年度は写しを読む。マスタだけは、写しが無い年度（この仕組みより前）に今のものを使う */
function sheetOf_(name){
  const ss = SpreadsheetApp.getActive();
  if(!PAST) return ss.getSheetByName(name);
  return ss.getSheetByName(name + "_" + PAST) || (/マスタ$/.test(name) ? ss.getSheetByName(name) : null);
}
/* きょう。過年度は、その年度の終わり */
function nowDay_(){ return PAST ? (PAST + 1) + "-03-31" : rosterDay_(new Date()); }

const Config = (function(){
  const KEY = "cfg";
  const TTL = 300;                                  // 5分

  function raw(){ return kept_(KEY, load_); }
  function load_(){
    const sh = SpreadsheetApp.getActive().getSheetByName("設定");
    const v  = sh.getDataRange().getValues();
    const o  = {};
    for(let i = 1; i < v.length; i++){
      if(v[i][0] === "") continue;
      o[String(v[i][0]).trim()] = v[i][1];
    }
    if(PAST) pastConf_(o); else turned_(o);
    cache_().put(KEY, JSON.stringify(o), TTL);
    return o;
  }
  /* 過年度の評定の式と学級名は、その年度の設定の写しから。教師メールは今のもの（だれが見てよいかは、今で決める） */
  function pastConf_(o){
    const sh = sheetOf_("設定");
    if(sh) sh.getDataRange().getValues().slice(1).forEach(r => {
      if(r[0] !== "" && String(r[0]).trim() !== "教師メール") o[String(r[0]).trim()] = r[1];
    });
    else o["学級"] = "";
    o["年度"] = PAST;
  }
  /* 校務盤が年度を進めると、このアプリのキャッシュには前の年度の記録が残る。
     年度が前に見た時と違えば、全部捨てる（設定は5分ごとに読み直すので、長くて5分で替わる） */
  function turned_(o){
    const cs = CacheService.getScriptCache(), was = cs.get("cfgYear"), now = String(o["年度"]);
    cs.put("cfgYear", now, 21600);
    if(was === null || was === undefined || was === now) return;
    try{
      Roster.clearCache(); Master.clearCache(); Meta.clearCache(); Final.clearCache(); dropKept_("diag_ok");
      Object.keys(Master.load().subjects).forEach(n => Store.dropCache(n));
    }catch(e){ /* 捨てられなくても、30分で切れる */ }
  }

  function clearCache(){ dropKept_(KEY); }

  function get(key, fallback){
    const v = raw()[key];
    return (v === undefined || v === "") ? fallback : v;
  }

  /* 時刻の欄。
     シートが時刻型に変えてしまうと、スプレッドシートのタイムゾーンで
     解釈された Date が返り、「8:00 と入れたのに違う時刻になる」が起きる。
     **書くときは文字列として書き（configSet が書式を文字列に固定する）、
     読むときは文字と Date の両方を受ける。**
     Date で来た場合は、スクリプトのタイムゾーン（Asia/Tokyo）で読み直す。 */
  function timeOf(key, dh, dm){
    const v = get(key, "");
    if(Object.prototype.toString.call(v) === "[object Date]"){
      const t = Utilities.formatDate(v, Session.getScriptTimeZone(), "HH:mm").split(":");
      return {h: +t[0], m: +t[1]};
    }
    const m = String(v).match(/(\d{1,2})[:：](\d{1,2})/);
    return m ? {h: +m[1], m: +m[2]} : {h: dh, m: dm};
  }

  /* ロック時刻。児童が使える時間の終わりでもある（Hours.gs を見よ）。 */
  function lockTime(){ return timeOf("ロック時刻", 16, 0); }

  /* 開室時刻。ここから児童が使える。 */
  function openTime(){ return timeOf("開室時刻", 8, 0); }

  const isTrue = v => v === true || String(v).toUpperCase() === "TRUE";

  /* Y 以上を児童に出すか。既定は出さない。教師が設定で解放する。
     出さないだけでなく、保存も断る（Store.save）。 */
  function released(){
    return isTrue(get(RELEASE_FROM + "解放", false));
  }

  /* 段階的に開ける拡張機能（既定はすべてオフ）。 */
  function showGrowth(){      return isTrue(get("成長バッジ", false)); }
  function showReflection(){  return isTrue(get("ふりかえり", false)); }
  function showLessonTitle(){ return isTrue(get("授業見出し", false)); }
  function features(){
    return {
      growth:      showGrowth(),
      reflection:  showReflection(),
      lessonTitle: showLessonTitle()
    };
  }

  function teacherEmails(){
    return String(get("教師メール", ""))
      .split(/[\s,、]+/).map(s => s.trim().toLowerCase()).filter(Boolean);
  }

  /* 真偽の欄。シートのチェックボックスは false が入るが、手で "FALSE" と
     書いても同じ意味にしたい（文字列は偽として扱えず !== false をすり抜ける）。
     「含める」系は既定が true なので、明示の false だけを偽にする。 */
  const notFalse = v => v !== false && String(v).toUpperCase() !== "FALSE";

  /* 集計の式。旧プロトタイプ（現 archive/teacher-view.html）の R にあたる。 */
  function rule(){
    return {
      aFrom:  valueOfSym(String(get("A下限", "A+"))),
      cTo:    valueOfSym(String(get("C上限", "C+"))),
      stat:   String(get("代表値", "後半の中央値")),
      late:   Number(get("後半の範囲", 3)) || 3,
      withD:  notFalse(get("Dを含める", true)),
      withC:  notFalse(get("Cを含める", true))
    };
  }

  return {get, lockTime, openTime, released, showGrowth, showReflection, showLessonTitle, features,
          teacherEmails, rule, clearCache,
          className: () => String(get("学級", "")),
          year:      () => Number(get("年度", 0))};
})();

/* ==================================================================
   設定シートへの書き戻し。教師画面から呼ぶ。
   キーが無ければ足す。あれば書き換える。
================================================================== */
function configSet(pairs){
  const sh = SpreadsheetApp.getActive().getSheetByName("設定");
  const v  = sh.getDataRange().getValues();
  const at = {};
  for(let i = 1; i < v.length; i++) at[String(v[i][0]).trim()] = i + 1;

  Object.keys(pairs).forEach(k => {
    const v = pairs[k];
    /* 時刻は文字列のまま持つ。シートに時刻型へ変えられると、
       スプレッドシートのタイムゾーンで解釈されて別の時刻になる。 */
    const isTime = /時刻$/.test(k);
    const cell = at[k] ? sh.getRange(at[k], 2) : null;
    if(cell){
      if(isTime) cell.setNumberFormat("@");
      cell.setValue(v);
    }else{
      sh.appendRow([k, v]);
      if(isTime) sh.getRange(sh.getLastRow(), 2).setNumberFormat("@").setValue(v);
    }
  });
  Config.clearCache();
}

/* ==================== Roster.gs ==================== */
/* ==================================================================
   Roster.gs — 名簿。メール から 児童ID。
   クライアントから渡された児童IDは決して信用しない。必ずここを通す。

   転入・転出は名簿の E列（最初に登校した日）・F列（最後に登校する日）で持つ。
   ・all()   … きょう学級にいる児童。一覧・集計・採用・書き出しはこれを使う
   ・every() … 転出した児童も含む。記録のキャッシュと、個人カルテで使う
   名簿の行も記録も消さないので、日付を消せば元に戻る。
   日付は今年度（4/1〜）のものだけが効く。列が無い前からの名簿でも動く。
================================================================== */
const Roster = (function(){
  const KEY = "roster";
  const TTL = 300;

  function every(){ return kept_(KEY, load_); }
  function load_(){
    const sh = sheetOf_("名簿");
    const v  = sh.getDataRange().getValues();
    const list = [];
    for(let i = 1; i < v.length; i++){
      if(v[i][0] === "") continue;
      list.push({
        id:    String(v[i][0]).trim(),
        no:    Number(v[i][1]) || 0,
        name:  String(v[i][2]).trim(),
        email: String(v[i][3]).trim().toLowerCase(),
        in:    rosterDay_(v[i][4]),
        out:   rosterDay_(v[i][5])
      });
    }
    list.sort((a, b) => a.no - b.no);
    cache_().put(KEY, JSON.stringify(list), TTL);
    return list;
  }

  /* その日に学級にいるか */
  function here(s, day){
    const d = day || nowDay_(), lo = yearStart_(d);
    return !(s.in >= lo && d < s.in) && !(s.out >= lo && d > s.out);
  }
  function all(){ const d = nowDay_(); return every().filter(s => here(s, d)); }

  function byEmail(email){
    if(!email) return null;
    const e = String(email).trim().toLowerCase();
    return all().filter(s => s.email && s.email === e)[0] || null;
  }

  function names(){ return all().map(s => s.name); }

  function clearCache(){ dropKept_(KEY); }

  return {all, every, here, byEmail, names, clearCache};
})();

/* シートの日付（日付型でも文字でも）を yyyy-MM-dd に。読めなければ空 */
function rosterDay_(v){
  if(Object.prototype.toString.call(v) === "[object Date]") return Utilities.formatDate(v, Session.getScriptTimeZone(), "yyyy-MM-dd");
  const m = /^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/.exec(String(v == null ? "" : v).trim());
  return m ? m[1] + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[3]).slice(-2) : "";
}
function yearStart_(day){ return (Number(day.slice(0, 4)) - (Number(day.slice(5, 7)) < 4 ? 1 : 0)) + "-04-01"; }

/* ==================================================================
   転入・転出（教師画面の設定タブから呼ぶ）
================================================================== */
const MOVE_HEAD = ["最初に登校した日", "最後に登校する日"];

/* 名簿の全員（転出した児童も）。今年度の日付だけを返す */
function movesView_(){
  const lo = yearStart_(nowDay_());
  return Roster.every().map(s => ({id:s.id, no:s.no, name:s.name,
    in: s.in >= lo ? s.in : "", out: s.out >= lo ? s.out : "", here: Roster.here(s)}));
}
function moveDay_(v){
  const d = rosterDay_(v), lo = yearStart_(rosterDay_(new Date()));
  if(!d) throw new Error("日付を入れてください");
  if(d < lo || d >= (Number(lo.slice(0, 4)) + 1) + "-04-01") throw new Error("今年度の日付を入れてください");
  return d;
}
/* 名簿シートを、ロックの中で読んで書く。fn(sh, 行の配列) */
function rosterEdit_(fn){
  const bad = teacherOnly_(); if(bad) return bad;
  const lock = LockService.getScriptLock();
  if(!lock.tryLock(20000)) return {ok:false, why:"こんでいます。もう一度おしてください"};
  try{
    const sh = SpreadsheetApp.getActive().getSheetByName("名簿");
    const v  = sh.getDataRange().getValues();
    if(sh.getMaxColumns() < 6) sh.insertColumnsAfter(sh.getMaxColumns(), 6 - sh.getMaxColumns());
    fn(sh, v);
    const head = v[0] || [];
    MOVE_HEAD.forEach((h, i) => { if(!String(head[4 + i] || "").trim()) sh.getRange(1, 5 + i).setValue(h); });
  }catch(e){ return {ok:false, why:e.message}; }
  finally{ Roster.clearCache(); lock.releaseLock(); }
  return {ok:true, moves: movesView_()};
}
/* kind は in（最初に登校した日）/ out（最後に登校する日）。date が空なら取り消す */
function apiSaveMove(id, kind, date){
  return rosterEdit_((sh, v) => {
    if(kind !== "in" && kind !== "out") throw new Error("操作が読めません");
    const day = date ? moveDay_(date) : "";
    let row = 0;
    for(let i = 1; i < v.length; i++) if(String(v[i][0]).trim() === String(id)){ row = i; break; }
    if(!row) throw new Error("その児童は名簿にいません");
    const lo = yearStart_(rosterDay_(new Date()));
    const other = rosterDay_(v[row][kind === "in" ? 5 : 4]);
    if(day && other >= lo && (kind === "in" ? other < day : day < other))
      throw new Error("最後に登校する日が、最初に登校した日より前になっています");
    sh.getRange(row + 1, kind === "in" ? 5 : 6).setValue(day);
  });
}
/* 転入生を名簿の終わりに足す。番号は、転出した児童の分も今年度は使い回さない（記録は児童ID、表は番号の順で並ぶ） */
function apiAddStudent(x){
  x = x || {};
  return rosterEdit_((sh, v) => {
    const no = Number(String(x.no || "").normalize("NFKC")), name = String(x.name || "").trim().replace(/\s+/g, " ").replace(/^[=+\-@']+/, "").slice(0, 40);
    const email = String(x.email || "").trim().toLowerCase(), day = moveDay_(x.date);
    if(!(Number.isInteger(no) && no >= 1 && no <= 99)) throw new Error("番号を、数字で入れてください");
    if(!name) throw new Error("氏名を入れてください");
    if(email && !/^[a-z0-9_][a-z0-9._+\-]*@[a-z0-9][a-z0-9.\-]*$/.test(email)) throw new Error("メールの形が違います");
    const ids = {};
    let end = 1;
    v.slice(1).forEach((r, i) => {
      if(String(r[0]).trim() === "" && String(r[2]).trim() === "") return;
      end = i + 2; ids[String(r[0]).trim()] = 1;
      if(Number(r[1]) === no) throw new Error(no + "番は、もう名簿にいます（" + r[2] + "）");
      if(email && String(r[3]).trim().toLowerCase() === email) throw new Error("同じメールの児童が、もう名簿にいます");
    });
    const base = "k" + yearStart_(day).slice(0, 4) + "n" + ("0" + no).slice(-2);
    let id = base; for(let k = 2; ids[id]; k++) id = base + "x" + k;
    ensureRows_(sh, end + 1);
    sh.getRange(end + 1, 1, 1, 6).setValues([[id, no, name, email, day, ""]]);
  });
}

/* ==================== Master.gs ==================== */
/* ==================================================================
   Master.gs — 教科マスタ・単元マスタ。
   単元マスタは両画面が読む1つの正本。ここが割れると、教師が設定した
   単元の色や学期が児童画面に届かなくなる。
================================================================== */
const Master = (function(){
  const KEY = "master";
  const TTL = 300;

  function load(){ return kept_(KEY, load_); }
  function load_(){
    const subj = {};

    /* 教科マスタ */
    const sv = sheetOf_("教科マスタ").getDataRange().getValues();
    for(let i = 1; i < sv.length; i++){
      const name = String(sv[i][0]).trim();
      if(!name) continue;
      const total = Number(sv[i][1]) || 0;
      /* 開始No。空なら 1（No.1 から）。紙のノートで既に何時間か
         進めていて、この道具は続きの番号から使いたい、という場合に変える。
         範囲は [from, from+total-1] で、to はここでしか計算しない
         （あちこちで from+total-1 を書くと、直し忘れがずれの元になる）。 */
      const from = Number(sv[i][3]) || 1;
      subj[name] = {
        name:  name,
        total: total,
        from:  from,
        to:    from + total - 1,
        open:  sv[i][2] === true || String(sv[i][2]).toUpperCase() === "TRUE",
        units: []
      };
    }

    /* 単元マスタ */
    const uv = sheetOf_("単元マスタ").getDataRange().getValues();
    for(let i = 1; i < uv.length; i++){
      const sn = String(uv[i][0]).trim();
      if(!sn || !subj[sn]) continue;
      subj[sn].units.push({
        name:  String(uv[i][1]).trim(),
        from:  Number(uv[i][2]) || 0,
        to:    Number(uv[i][3]) || 0,
        c:     Number(uv[i][4]) || 0,
        term:  Number(uv[i][5]) || 0,
        rated: uv[i][6] === true || String(uv[i][6]).toUpperCase() === "TRUE"
      });
    }
    Object.keys(subj).forEach(k => subj[k].units.sort((a, b) => a.from - b.from));

    const out = {subjects: subj};
    cache_().put(KEY, JSON.stringify(out), TTL);
    return out;
  }

  /* 教科名の一覧。児童には公開されているものだけを返す。 */
  function subjectNames(isTeacher){
    const s = load().subjects;
    return Object.keys(s).filter(k => isTeacher || s[k].open);
  }

  function subject(name){ return load().subjects[name] || null; }

  function isOpen(name){
    const s = subject(name);
    return !!(s && s.open);
  }

  function unitOf(subjName, no){
    const s = subject(subjName);
    if(!s) return null;
    return s.units.filter(u => no >= u.from && no <= u.to)[0] || null;
  }

  function clearCache(){ dropKept_(KEY); }

  return {load, subjectNames, subject, isOpen, unitOf, clearCache};
})();

/* ==================================================================
   マスタへの書き戻し。教師画面から呼ぶ。
   単元マスタは「その教科の行を消して入れ直す」。並べ替えや削除を
   1回の操作で反映するには、差分を追うより入れ直すほうが確実。
================================================================== */
function masterSaveUnits(subject, units){
  const sh = SpreadsheetApp.getActive().getSheetByName("単元マスタ");
  const last = sh.getLastRow();
  const kept = [];
  if(last >= 2){
    const v = sh.getRange(2, 1, last - 1, 7).getValues();
    for(let i = 0; i < v.length; i++){
      if(String(v[i][0]) !== subject) kept.push(v[i]);
    }
  }
  units.forEach(u => kept.push([subject, u.name, u.from, u.to, u.c, u.term, !!u.rated]));
  if(kept.length){
    ensureRows_(sh, 1 + kept.length);
    sh.getRange(2, 1, kept.length, 7).setValues(kept);
  }
  const newLast = 1 + kept.length;
  if(last > newLast){
    deleteRowsSafe_(sh, newLast + 1, last - newLast);
  }
  Master.clearCache();
}

function masterSaveSubject(name, total, open, from){
  const sh = SpreadsheetApp.getActive().getSheetByName("教科マスタ");
  const v  = sh.getDataRange().getValues();
  const f  = Number(from) || 1;
  for(let i = 1; i < v.length; i++){
    if(String(v[i][0]) === name){
      sh.getRange(i + 1, 2, 1, 3).setValues([[total, !!open, f]]);
      Master.clearCache();
      return;
    }
  }
  sh.appendRow([name, total, !!open, f]);
  Master.clearCache();
}

/* ==================== Lock.gs ==================== */
/* ==================================================================
   Lock.gs — ロックの判定。
   状態としては持たない。保存時刻と定時から毎回引く。
   日次トリガでフラグを立てる方式にすると、トリガが落ちた日に穴が空き、
   シートとフラグの不整合も起きる。時刻の関数なら落ちようがない。

   直近の境界 = 今日の定時（すでに過ぎていれば今日、まだなら昨日）
   ロック済み ⇔ その評価の保存時刻 < 直近の境界

   保存時刻が無いセル（未記入）はロックしない。
   休んだ児童も、転写を忘れた児童も、後日そのまま入力できる。
================================================================== */
/* シートの日付欄は Date で返ってくるとは限らない。書式を文字列にしていたり、
   手で「2026/4/10」と打ち込んでいると文字列で来る。instanceof だけで判定すると、
   その場合に全部「日付なし」に落ちて、児童の画面が黙って空になる。 */
function toDate_(v){
  if(v === null || v === undefined || v === "") return null;
  if(Object.prototype.toString.call(v) === "[object Date]"){
    return isNaN(v.getTime()) ? null : v;
  }
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
}

const Lock = (function(){

  function lastBoundary(now){
    const at = now || new Date();
    const t  = Config.lockTime();
    const b  = new Date(at);
    b.setHours(t.h, t.m, 0, 0);
    if(b > at) b.setDate(b.getDate() - 1);   // まだ今日の定時前なら、昨日の定時
    return b;
  }

  /* savedAt は Date か、シートから来た文字列。空ならロックしない。 */
  function isLocked(savedAt, now){
    const d = toDate_(savedAt);
    return d ? (d < lastBoundary(now)) : false;
  }

  return {lastBoundary, isLocked};
})();

/* ==================== Hours.gs ==================== */
/* ==================================================================
   Hours.gs — 児童が使える時間。

   開室 8:00 〜 ロック時刻（16:00）。**終わりをロック時刻と同じにしてある。**
   時刻を別に持つと「閉まっているのにまだ直せる」というずれが生まれ、
   それを人手で守り続けることになる。同じ値を見れば、閉室と確定が
   必ず同じ瞬間に起きる。

   画面を閉じるのは誘導であって権限ではない。読み書きの両方で、
   サーバ側がこの判定を通す。
================================================================== */
const Hours = (function(){

  function open_(){ return Config.openTime(); }
  function close_(){ return Config.lockTime(); }        // 終わりはロック時刻

  function isClosed(now){
    const d = now || new Date();
    const m = d.getHours()*60 + d.getMinutes();
    const a = open_(), b = close_();
    const from = a.h*60 + a.m, to = b.h*60 + b.m;
    return (from < to) ? (m < from || m >= to)
                       : (m < from && m >= to);          // 日をまたぐ設定
  }

  /* 教師は時間外でも使える。ロックの貫通と同じ扱い。 */
  function isClosedFor(who, now){
    return (who && who.role === "teacher") ? false : isClosed(now);
  }

  /* 閉まるまでの分。閉まっているときは null。画面の予告に使う。 */
  function minutesToClose(now){
    const d = now || new Date();
    if(isClosed(d)) return null;
    const b = close_();
    const to = b.h*60 + b.m, m = d.getHours()*60 + d.getMinutes();
    return (m < to) ? to - m : (24*60 - m) + to;
  }

  function label(){
    const a = open_(), b = close_();
    const p = n => String(n).padStart(2, "0");
    return p(a.h) + ":" + p(a.m) + "〜" + p(b.h) + ":" + p(b.m);
  }

  return {isClosed, isClosedFor, minutesToClose, label,
          openTime: open_, closeTime: close_};
})();

/* ==================== Store.gs ==================== */
/* ==================================================================
   Store.gs — 記録シートの読み書き。

   記録は1行1評価の縦持ち。ロックが保存時刻の関数である以上、評価1つごとに
   時刻を持つ必要がある。横持ちでは成立しない。

   列: 教科 / 児童ID / No / 記号 / 保存時刻 / 更新者
================================================================== */
/* ==================================================================
   行の枠（getMaxRows）を扱う共通の手。全 .gs から使う。

   シートには「中身のある行（getLastRow）」とは別に「枠の行数（getMaxRows）」
   がある。appendRow は枠が尽きると枠を1行広げるが、getRange で指す書き方は
   **枠の外を指した時点で例外**になる（範囲の座標がシートの範囲外）。
   appendRow で育ったシートは枠＝中身の行数なので、次の1行から書けなくなる。
   まとめ書きの前に必ず ensureRows_ で枠を広げる。

   逆に、固定行より下の行を**枠ごと全部**消すことはできない（例外）。
   消す範囲が枠の最後まで届くときは、先頭の1行を残して中身だけ消す。
================================================================== */
function ensureRows_(sh, lastRowNeeded){
  const max = sh.getMaxRows();
  if(lastRowNeeded > max) sh.insertRowsAfter(max, lastRowNeeded - max);
}

function deleteRowsSafe_(sh, start, n){
  if(n <= 0) return;
  const max = sh.getMaxRows();
  const firstFree = sh.getFrozenRows() + 1;
  if(start <= firstFree && start + n - 1 >= max){
    /* 固定行より下が1行も残らなくなる。1行だけ残して空にする。 */
    if(n > 1) sh.deleteRows(start + 1, n - 1);
    sh.getRange(start, 1, 1, sh.getMaxColumns()).clearContent();
  }else{
    sh.deleteRows(start, n);
  }
}

const Store = (function(){
  const SHEET = "記録";
  const COL = {subject:0, id:1, no:2, sym:3, savedAt:4, by:5};
  const WIDTH = 6;

  function sheet(){ return sheetOf_(SHEET); }

  let PAST_ROWS = null;
  function allRows(){
    if(PAST && PAST_ROWS && PAST_ROWS.y === PAST) return PAST_ROWS.v;   // 過年度は教科ごとに何度も読まない
    const sh = sheet();
    const last = sh ? sh.getLastRow() : 0;
    const v = last < 2 ? [] : sh.getRange(2, 1, last - 1, WIDTH).getValues();
    if(PAST) PAST_ROWS = {y: PAST, v: v};
    return v;
  }

  /* ------------------------------------------------------------------
     児童ごとの記録をキャッシュに置く。

     29人が順に開くと、同じ記録シートを29回なめることになる。年度末には
     7,500行あるので、1回あたり数百ms がまるまる無駄になる。
     **最初の1人がシートを1回読み、そのとき29人ぶんを全部作って置く。**
     残りの28人は読まない。

     書いたときは、その児童のぶんだけ捨てる。教師がシートを手で直したときは
     メニューの「キャッシュを消す」で全部捨てる。
  ------------------------------------------------------------------ */
  const TTL = 1800;                               // 30分
  const keyOf  = (subject, id) => "rec|" + subject + "|" + id;
  const statKey = subject => "lsn|" + subject;
  /* 保存用の行索引：{児童ID → {"教科|No": 行番号}}。
     全件をなめて作るのは索引が無いときだけ。ずれは検証（write_）で潰す。 */
  const idxKey   = id => "ridx|" + id;
  const IDX_BUILT = "ridx|built";                  // 索引を作った時点の行数

  /* 記録シートを1回なめて全員ぶんの行索引を作る。
     0件の児童も鍵を作る（無いと、行が無い児童の保存ごとに作り直しになる）。 */
  function idxBuild_(){
    const cs = cache_();
    const sh = sheet();
    const last = sh.getLastRow();
    const per = {};
    Roster.every().forEach(st => { per[String(st.id)] = {}; });
    if(last >= 2){
      const v = sh.getRange(2, 1, last - 1, 3).getValues();
      for(let i = 0; i < v.length; i++){
        const id = String(v[i][1]);
        (per[id] || (per[id] = {}))[String(v[i][0]) + "|" + Number(v[i][2])] = i + 2;
      }
    }
    const put = {};
    Object.keys(per).forEach(id => { put[idxKey(id)] = JSON.stringify(per[id]); });
    put[IDX_BUILT] = String(last);
    try { cs.putAll(put, TTL); } catch(e) {}
  }

  /* キャッシュ一括削除のヘルパ（removeAll があれば1回で消す）。 */
  function removeKeys_(cs, keys){
    if(!keys.length) return;
    if(typeof cs.removeAll === "function") cs.removeAll(keys);
    else keys.forEach(k => cs.remove(k));
  }

  /* 行の削除は全員の索引をずらすので、教科ではなくまとめて捨てる。 */
  function idxDrop_(){
    const cs = cache_();
    const keys = [IDX_BUILT].concat(Roster.every().map(st => idxKey(st.id)));
    removeKeys_(cs, keys);
  }

  /* 授業ごとの、学級全体の入った人数と評価の合計。
     {No: [入った人数, 評価の合計, 評価の人数]}。休 と / は人数には入るが
     評価の合計には入らない（尺度の値を持たないため）。 */
  function statsFrom_(by){
    const st = {};
    Object.keys(by).forEach(id=>{
      const m = by[id];
      Object.keys(m).forEach(no=>{
        const a = st[no] || (st[no] = [0, 0, 0]);
        a[0]++;
        const v = valueOfSym(m[no][0]);
        if(v != null){ a[1] += v; a[2]++; }
      });
    });
    return st;
  }

  function loadAll_(subject){
    /* 年度保存はこのロックを取る。保存中にシートをなめると、消えるはずの
       前年の値をキャッシュに入れてしまい、年度保存が捨てたあとも残る。
       読み直しも同じロックの内側に入れ、取れないときはキャッシュを
       作らずに読むだけにする（次の読みで作り直される）。 */
    const lock = LockService.getScriptLock();
    const mine = !lock.hasLock() && lock.tryLock(20000);
    const canCache = lock.hasLock();
    try{
      const by = {};
      Roster.every().forEach(st => { by[st.id] = {}; });   // 空の児童も鍵を作る
      allRows().forEach(r => {
        if(String(r[COL.subject]) !== subject) return;
        const id = String(r[COL.id]);
        const d  = toDate_(r[COL.savedAt]);
        (by[id] || (by[id] = {}))[Number(r[COL.no])] =
          [String(r[COL.sym]), d ? d.getTime() : 0, String(r[COL.by] || "")];
      });
      if(canCache){
        const put = {};
        Object.keys(by).forEach(id => { put[keyOf(subject, id)] = JSON.stringify(by[id]); });
        put[statKey(subject)] = JSON.stringify(statsFrom_(by));
        try { cache_().putAll(put, TTL); } catch(e) { /* 入らなくても動く */ }
      }
      return by;
    }finally{
      if(mine) lock.releaseLock();
    }
  }

  /* 授業ごとの学級集計。
     **シートは読まない。** 29人ぶんの記録はすでにキャッシュにあるので、
     そこから組み直す。1人でも欠けていれば数がずれるので、そのときだけ読む。 */
  function lessonStats(subject){
    const c = cache_().get(statKey(subject));
    return c ? JSON.parse(c) : statsOf_(subject);
  }
  function statsOf_(subject){
    const cs   = cache_();
    const ids  = Roster.every().map(st => String(st.id));
    const keys = ids.map(id => keyOf(subject, id));
    const got  = cs.getAll(keys) || {};
    const by   = {};
    let missing = false;
    ids.forEach((id, i) => {
      const v = got[keys[i]];
      if(v === undefined || v === null) missing = true; else by[id] = JSON.parse(v);
    });
    /* ここで statKey に書き戻すと、ロックの外から保存中の値が
       キャッシュに入りうる。statKey は loadAll_（ロック内）だけが作る。 */
    return statsFrom_(missing ? loadAll_(subject) : by);
  }

  /* 「ここまで授業があった」とみなす番号。
     実施日は持たないので、**学級の入力そのものを実施の証拠に使う**。
     3人以上が入れている最大の No までを、済んだ授業とみなす。
     1人の押し間違いで線が飛ばないよう、1人では足りないことにしてある。 */
  function taughtUpTo(subject){ return topOf_(lessonStats(subject)); }
  /* 全教科ぶん。{教科: 番号}。学級集計は1回でまとめて取る（教科の数だけ往復しない） */
  function taughtAll(subjects){
    const got = cache_().getAll(subjects.map(statKey)) || {}, out = {};
    subjects.forEach(s => { const c = got[statKey(s)]; out[s] = topOf_(c ? JSON.parse(c) : statsOf_(s)); });
    return out;
  }
  function topOf_(st){
    const need = Math.min(3, Roster.all().length || 1);
    let top = 0;
    Object.keys(st).forEach(no => { if(st[no][0] >= need && Number(no) > top) top = Number(no); });
    return top;
  }

  /* 児童1人ぶんの {No: [記号, 保存時刻, 更新者]}。 */
  function recOf(subject, studentId){
    const c = cache_().get(keyOf(subject, studentId));
    if(c) return JSON.parse(c);
    return loadAll_(subject)[String(studentId)] || {};
  }

  function dropCache(subject, studentId){
    const cs = cache_();
    if(studentId){
      removeKeys_(cs, [keyOf(subject, studentId), statKey(subject)]);
    }else{
      const keys = [statKey(subject)].concat(Roster.every().map(st => keyOf(subject, st.id)));
      removeKeys_(cs, keys);
      idxDrop_();                    // 手直しを前提に全部捨てる
    }
  }

  /* 書いたあと、その児童のキャッシュだけを新しい値に差し替える。
     捨てると、次に開いた1人がシート全体をなめ直すことになる。
     学級集計はその場で作り直せるので消してよい（読み直しは起きない）。 */
  function touchCache_(subject, studentId, no, sym, atMs, by){
    const cs = cache_();
    const k  = keyOf(subject, studentId);
    const c  = cs.get(k);
    cs.remove(statKey(subject));
    if(c === null){ cs.remove(k); return; }        // 無ければ次の読みで作られる
    const m = JSON.parse(c);
    if(sym === null) delete m[no]; else m[no] = [String(sym), atMs, String(by || "")];
    try { cs.put(k, JSON.stringify(m), TTL); } catch(e) { cs.remove(k); }
  }

  /* ------------------------------------------------------------------
     読み取り。児童1人・1教科ぶんを、画面がそのまま使える形で返す。
     単元評価はここでは返さない（確定シートから別に返す）。
  ------------------------------------------------------------------ */
  function read(subject, studentId, now){
    const at   = now || new Date();
    const subj = Master.subject(subject);
    if(!subj) return [];

    const mine = recOf(subject, studentId);
    const unlocks = Meta.activeUnlocks(at);
    const stuUnl  = !!unlocks.students[String(studentId)];
    const out  = [];
    for(let no = subj.from; no <= subj.to; no++){
      const r = mine[no];                        // [記号, 保存時刻(ms), 更新者]
      const sym = r ? r[0] : null;
      const unit = Master.unitOf(subject, no);
      const unl = stuUnl || !!(unit && unlocks.units[subject + "|" + unit.name]);
      out.push({
        no:      no,
        sym:     sym || null,
        locked:  !unl && (r && r[1] ? Lock.isLocked(new Date(r[1]), at) : false),
        /* state は「転写したか」だけを持つ。
           「授業が済んだか」は追わない。時数の範囲は全部いつでも入れられる。 */
        state:   sym ? "done" : "todo",
        edited:  !!(r && r[2])                   // 教師が貫通して書き換えた印
      });
    }
    return out;
  }

  /* キャッシュから全員分の raw を組み立てる。1人でも欠けていれば loadAll_ にフォールバック。
     書き込み時は touchCache_ が最新を保つため、教師画面の通常表示ではシートを読まずに済む。 */
  function rawAllCached(subject){
    const cs   = cache_();
    const ids  = Roster.every().map(st => String(st.id));
    const keys = ids.map(id => keyOf(subject, id));
    const got  = cs.getAll(keys) || {};
    const by   = {};
    for(let i = 0; i < ids.length; i++){
      const v = got[keys[i]];
      if(v === undefined || v === null) return loadAll_(subject);
      by[ids[i]] = JSON.parse(v);
    }
    return by;
  }

  /* 1教科ぶんを一度に読み、児童ごとの {No: 記号} にたたむ。
     29人ぶんを1人ずつ読むとシート全体を29回なめることになる。 */
  function readAll(subject, useCache){
    const raw = useCache ? rawAllCached(subject) : loadAll_(subject);
    return symMap_(raw);
  }
  function symMap_(raw){
    const by = {};
    Object.keys(raw).forEach(id => {
      const m = {};
      Object.keys(raw[id]).forEach(no => { m[no] = raw[id][no][0]; });
      by[id] = m;
    });
    return by;
  }
  /* 複数教科の全員ぶんを1回の getAll でまとめて取る（今週の気づき用）。欠けた教科だけシートから読み直す */
  function readAllMany(subjects){
    const cs = cache_(), ids = Roster.every().map(st => String(st.id)), keys = [];
    subjects.forEach(sn => ids.forEach(id => keys.push(keyOf(sn, id))));
    const got = keys.length ? (cs.getAll(keys) || {}) : {}, out = {};
    subjects.forEach(sn => {
      const raw = {}; let miss = false;
      for(let i = 0; i < ids.length; i++){
        const v = got[keyOf(sn, ids[i])];
        if(v === undefined || v === null){ miss = true; break; }
        raw[ids[i]] = JSON.parse(v);
      }
      out[sn] = symMap_(miss ? loadAll_(sn) : raw);
    });
    return out;
  }
  /* 児童1人・複数教科ぶんを1回の getAll でまとめて取る（個人カルテ用）。ほかの28人ぶんを取らない */
  function recOfMany(subjects, studentId){
    const sid = String(studentId), keys = subjects.map(sn => keyOf(sn, sid));
    const got = keys.length ? (cache_().getAll(keys) || {}) : {}, out = {};
    subjects.forEach((sn, i) => {
      const v = got[keys[i]];
      const raw = (v !== undefined && v !== null) ? JSON.parse(v) : (loadAll_(sn)[sid] || {});
      const m = {}; Object.keys(raw).forEach(no => { m[no] = raw[no][0]; });
      out[sn] = m;
    });
    return out;
  }

  /* ------------------------------------------------------------------
     保存。画面から渡ってくる値を1つも信用しない。
     児童IDは呼び出し元のメールから引き直し、ロックも時間もここで判定する。
  ------------------------------------------------------------------ */
  function save(subject, no, sym){
    const who = whoAmI();
    const at  = new Date();
    const isTeacher = who.role === "teacher";

    if(who.role === "unknown") return {ok:false, why:"だれか わかりません"};

    /* 記号の検査。15段のほか 休 と / だけ。空は消去。 */
    const s = (sym === null || sym === undefined || sym === "") ? null : String(sym);
    if(s !== null && !isMark(s) && valueOfSym(s) === null)
      return {ok:false, why:"知らない記号"};

    /* / は授業側の都合なので教師だけが置ける。
       画面に出さないのは誘導であって、権限の実装ではない。 */
    if(s === SKIP && !isTeacher) return {ok:false, why:"/ は先生がつけます"};

    /* Y 以上は、教師が解放するまで児童から書けない。
       選択肢に出さないのも誘導であって、権限はここで守る。 */
    if(s !== null && !isTeacher && isReleaseSym(s) && !Config.released())
      return {ok:false, why:"その きごうは まだ つかえません"};

    const n = Number(no);
    const subj = Master.subject(subject);
    if(!subj || !n || n < subj.from || n > subj.to) return {ok:false, why:"その授業はありません"};

    let studentId;
    if(isTeacher){
      return {ok:false, why:"教師の書き込みは saveAs を使う"};
    }else{
      studentId = who.id;
      if(!Master.isOpen(subject))          return {ok:false, why:"その教科はまだ見られません"};
      if(Hours.isClosed(at))               return {ok:false, why:"いまは つかえません"};
    }
    return write_(subject, studentId, n, s, at, "");
  }

  /* 教師の書き込み。ロック・時間を貫通する。更新者を必ず残す。 */
  function saveAs(subject, studentId, no, sym, opt){
    const who = whoAmI();
    if(who.role !== "teacher") return {ok:false, why:"先生だけです"};
    const s = (sym === null || sym === undefined || sym === "") ? null : String(sym);
    if(s !== null && !isMark(s) && valueOfSym(s) === null) return {ok:false, why:"知らない記号"};
    const n = Number(no);
    const subj = Master.subject(subject);
    if(!subj || !n || n < subj.from || n > subj.to) return {ok:false, why:"その授業はありません"};
    return write_(subject, String(studentId), n, s, new Date(), who.email,
                  opt && opt.overwrite === false);
  }

  /* ------------------------------------------------------------------
     実際に書く。29人が同時に押すので、必ず排他で囲む。

     行の位置はシートの全件スキャンではなく、児童ごとの行索引
     （キャッシュ）から引く。全件スキャンは年度末でも数百msかかり、
     ロックの内側にあると29人ぶんが直列に積み上がる。
     索引はずれうる（行の削除・手で足した行）ので、当たった行の
     キー列を毎回確かめる。1セルぶんの読み取りでずれに気づける。
  ------------------------------------------------------------------ */
  function write_(subject, studentId, no, sym, at, by, keepExisting){
    const lock = LockService.getScriptLock();
    if(!lock.tryLock(20000)) return {ok:false, why:"こんでいます。もう一度おしてください"};
    try{
      const sh   = sheet();
      const cs   = cache_();
      const iKey = idxKey(studentId), bKey = subject + "|" + no;
      resetKept_();                                      // 待っている間に、先生が解除を出したかもしれない

      const got = cs.getAll([iKey, IDX_BUILT]) || {};
      const built = Number(got[IDX_BUILT] || 0);
      let idx = JSON.parse(got[iKey] || "null");
      const fresh = idx === null;
      if(fresh){ idxBuild_(); idx = JSON.parse(cs.get(iKey) || "{}"); }
      let hit = idx[bKey] || 0;

      /* 索引が当たったら、キー列＋記号＋保存時刻を1回の getRange でまとめて読む。
         途中で行が消えて・挿し込まれてずれていれば、索引を作り直す。 */
      let hitRow = null;
      if(hit){
        const last = sh.getLastRow();
        if(hit <= last){
          const chk = sh.getRange(hit, 1, 1, 5).getValues()[0];
          if(String(chk[0]) === subject && String(chk[1]) === String(studentId) &&
             Number(chk[2]) === no){
            hitRow = chk;
          }
        }
        if(!hitRow){
          idxBuild_();
          idx = JSON.parse(cs.get(iKey) || "{}");
          hit = idx[bKey] || 0;
          if(hit) hitRow = sh.getRange(hit, 1, 1, 5).getValues()[0];
        }
      }else if(!fresh && sh.getLastRow() > built){
        /* 索引を作ったあとに行が増えている。手で足された行かもしれないので作り直す。 */
        idxBuild_();
        idx = JSON.parse(cs.get(iKey) || "{}");
        hit = idx[bKey] || 0;
        if(hit) hitRow = sh.getRange(hit, 1, 1, 5).getValues()[0];
      }

      /* 一斉入力の既定は「空欄だけ」。すでに入っていれば触らない。 */
      if(hit && keepExisting){
        const cur = hitRow ? hitRow[COL.sym] : sh.getRange(hit, COL.sym + 1).getValue();
        if(cur !== "" && cur !== null) return {ok:true, skipped:true};
      }

      /* 児童の書き込みは、サーバ側でロックを引き直す。
         端末の時計は児童が変えられるので、画面の判定は当てにしない。
         教師が一時ロック解除（補完タイム）を出している児童・単元は許可する。 */
      if(hit && !by){
        const savedAt = hitRow ? hitRow[COL.savedAt] : sh.getRange(hit, COL.savedAt + 1).getValue();
        if(Lock.isLocked(savedAt, at) && !Meta.isUnlocked(subject, studentId, no, at)){
          return {ok:false, why:"きのうまでの ぶんは なおせません"};
        }
      }

      if(sym === null){
        if(hit){ deleteRowsSafe_(sh, hit, 1); idxDrop_(); }   // 行番号がずれるので索引ごと捨てる
        touchCache_(subject, studentId, no, null, 0, "");
        return {ok:true, sym:null};
      }
      const row = [subject, studentId, no, sym, at, by || ""];
      let targetRow = hit;
      if(hit){
        sh.getRange(hit, 1, 1, WIDTH).setValues([row]);
      }else{
        targetRow = sh.getLastRow() + 1;
        ensureRows_(sh, targetRow);
        sh.getRange(targetRow, 1, 1, WIDTH).setValues([row]);
      }
      /* 自分が書いた位置を索引にも入れる（追記で行数が伸びたぶんも合わせる）。 */
      idx[bKey] = targetRow;
      try { cs.putAll({ [iKey]: JSON.stringify(idx),
                        [IDX_BUILT]: String(Math.max(targetRow, sh.getLastRow())) }, TTL); } catch(e) {}
      touchCache_(subject, studentId, no, sym, at.getTime(), by || "");
      return {ok:true, sym:sym, savedAt:at.toISOString()};
    } finally {
      lock.releaseLock();
    }
  }

  /* 単元内の1授業を全員に。学級閉鎖・行事・出張のための機能。
     ロック1回＋バッチ書き込みで29人分を一気に反映する。 */
  function bulk(subject, no, sym, overwrite){
    const who = whoAmI();
    if(who.role !== "teacher") return {ok:false, why:"先生だけです"};
    const s = (sym === null || sym === undefined || sym === "") ? null : String(sym);
    if(s !== null && !isMark(s) && valueOfSym(s) === null) return {ok:false, why:"知らない記号"};
    const n = Number(no);
    const subj = Master.subject(subject);
    if(!subj || !n || n < subj.from || n > subj.to) return {ok:false, why:"その授業はありません"};
    /* 「空欄の人だけ」で消すのは、何もしないのと同じ（空欄を空欄にする）。
       上書きの印なしで全員ぶんを消すと、確認なしに学級の記録が消える。 */
    if(s === null && !overwrite) return {ok:true, put:0, over:0};

    const lock = LockService.getScriptLock();
    if(!lock.tryLock(20000)) return {ok:false, why:"こんでいます。もう一度おしてください"};
    try{
      resetKept_();
      const sh   = sheet();
      const last = sh.getLastRow();
      const at   = new Date();
      const by   = who.email;
      const roster = Roster.all();
      const idSet  = {};
      roster.forEach(st => { idSet[String(st.id)] = true; });

      /* 既存行を1回だけ読んで、対象教科・No の位置を把握する。 */
      const rows = (last >= 2) ? sh.getRange(2, 1, last - 1, WIDTH).getValues() : [];
      const hitById = {};
      for(let i = 0; i < rows.length; i++){
        if(String(rows[i][COL.subject]) === subject && Number(rows[i][COL.no]) === n){
          hitById[String(rows[i][COL.id])] = i;          // rows 配列内のインデックス
        }
      }

      let put = 0, over = 0;
      if(s === null){
        /* 消去：対象行を除外した配列で一括書き戻し＋余剰行を一括削除 */
        const delIdx = {};
        roster.forEach(st => {
          const id = String(st.id);
          if(hitById[id] !== undefined){
            delIdx[hitById[id]] = true;
            put++;
            if(overwrite) over++;
          }
        });
        if(put){
          const kept = rows.filter((_, i) => !delIdx[i]);
          if(kept.length) sh.getRange(2, 1, kept.length, WIDTH).setValues(kept);
          const newLast = 1 + kept.length;
          if(last > newLast) deleteRowsSafe_(sh, newLast + 1, last - newLast);
        }
      }else{
        const addRows = [];
        const updateIndices = [];
        roster.forEach(st => {
          const id = String(st.id);
          const idx = hitById[id];
          if(idx !== undefined){
            const cur = rows[idx][COL.sym];
            if(!overwrite && cur !== "" && cur !== null) return;
            rows[idx] = [subject, id, n, s, at, by];
            updateIndices.push(idx);
            put++;
            if(overwrite) over++;
          }else{
            addRows.push([subject, id, n, s, at, by]);
            put++;
            if(overwrite) over++;
          }
        });
        if(updateIndices.length){
          /* 更新行が多い場合は個別 setValues より最小〜最大範囲の連続更新、または少数なら個別更新 */
          if(updateIndices.length <= 5){
            updateIndices.forEach(idx => sh.getRange(idx + 2, 1, 1, WIDTH).setValues([rows[idx]]));
          }else{
            const minI = Math.min.apply(null, updateIndices);
            const maxI = Math.max.apply(null, updateIndices);
            sh.getRange(minI + 2, 1, maxI - minI + 1, WIDTH).setValues(rows.slice(minI, maxI + 1));
          }
        }
        if(addRows.length){
          ensureRows_(sh, last + addRows.length);
          sh.getRange(last + 1, 1, addRows.length, WIDTH).setValues(addRows);
        }
      }
      dropCache(subject);                 // 一斉に入れたので教科ぶんまとめて捨てる
      return {ok:true, put:put, over:over};
    } finally {
      lock.releaseLock();
    }
  }

  /* readAll は記号だけに削ぎ落とすので、誰が書いたか（貫通の印）が消える。
     教師画面で「どのマスが貫通で直されたか」を出すために、削らない形も返す。 */
  function rawAll(subject, useCache){ return useCache ? rawAllCached(subject) : loadAll_(subject); }

  return {read, readAll, readAllMany, recOfMany, rawAll, rawAllCached, save, saveAs, bulk, dropCache, lessonStats, taughtUpTo, taughtAll};
})();

/* ==================== Aggregate.gs ==================== */
/* ==================================================================
   Aggregate.gs — 単元評価と期末評定の計算。
   旧プロトタイプ（現 archive/teacher-view.html）の集計をそのまま移したもの。

   平均は取らない。順序尺度なので D→C の幅と A+→Z− の幅が等しい保証がない。
   休 と / は分母からも外し、理由が違うので別々に数える。
   D は含める（既定）。態度を測っているので「やらなかった」は欠測ではない。
================================================================== */
/* 代表値の名前。設定画面・試算・設定の保存はこの一覧だけを使う。
   summarize の分岐と1対1（一覧に無い名前は summarize が既定＝後半の中央値で扱う）。 */
const STAT_NAMES = ["後半の中央値", "全体の中央値", "後半の平均値", "平均値",
                    "内側の平均値", "最頻値", "最高"];

/* 平均で出す代表値。端数が出るので、記号にする時は四捨五入する。
   それ以外（中央値など）は、段の間に落ちたら下側を採る。 */
const MEAN_STATS = ["後半の平均値", "平均値", "内側の平均値"];

const Aggregate = (function(){

  const isMean_ = R => MEAN_STATS.indexOf(R.stat) >= 0;

  /* 端数のある値を段（整数）にする。切り捨てると、A+ が11回と A が1回の児童
     （平均 9.92）が A になり、評定が B まで落ちる。1e-9 は割り算の誤差のぶん。 */
  function toLevel(v, R){
    if(v == null) return null;
    return isMean_(R || Config.rule()) ? Math.round(v + 1e-9) : Math.floor(v);
  }
  /* 児童どうしを比べる値。平均の時は、画面に出ている記号の段でそろえる
     （同じ記号の2人に差が付いて見えないように）。それ以外は値のまま。 */
  function compareVal(v, R){ return v != null && isMean_(R) ? toLevel(v, R) : v; }
  function toSym(v, R){ return v == null ? null : symbolOf(toLevel(v, R)); }

  function medianVal(a){
    if(!a.length) return null;
    const s = a.slice().sort((x, y) => x - y);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m-1] + s[m]) / 2;   // 偶数個は中間（.5 を許す）
  }
  function modeVal(a){
    if(!a.length) return null;
    const c = {}; a.forEach(v => c[v] = (c[v] || 0) + 1);
    let best = 0; Object.keys(c).forEach(k => { if(c[k] > best) best = c[k]; });
    const tied = Object.keys(c).filter(k => c[k] === best).map(Number);
    return tied[tied.length - 1];
  }

  function meanVal(a){
    if(!a.length) return null;
    let t = 0; a.forEach(v => t += v);
    return t / a.length;
  }
  /* 最大と最小を1つずつ落としてから平均する。1回の突出や1回の落ち込みで
     代表値が動くのを抑える。3つ未満なら落とさない（落とすと何も残らない）。 */
  function trimmedMeanVal(a){
    if(a.length < 3) return meanVal(a);
    const s = a.slice().sort((x, y) => x - y);
    return meanVal(s.slice(1, s.length - 1));
  }

  /* 児童1人・単元1つ。rec は {No: 記号} の連想。 */
  function summarize(rec, u, R){
    R = R || Config.rule();
    const seq = [];
    for(let no = u.from; no <= u.to; no++) seq.push(rec[no] || null);

    const entered = seq.filter(Boolean);
    const off     = entered.filter(x => x === OFF).length;
    const skip    = entered.filter(x => x === SKIP).length;
    const vals    = entered.filter(x => !isMark(x)).map(valueOfSym);

    let scored = vals;
    if(!R.withD) scored = scored.filter(v => baseOf(v) !== "D");
    if(!R.withC) scored = scored.filter(v => baseOf(v) !== "C");

    let prov = null;
    if(scored.length){
      const late = () => scored.slice(-Math.max(1, Math.ceil(scored.length / R.late)));
      if(R.stat === "最高")               prov = Math.max.apply(null, scored);
      else if(R.stat === "最頻値")         prov = modeVal(scored);
      else if(R.stat === "全体の中央値")    prov = medianVal(scored);
      else if(R.stat === "平均値")         prov = meanVal(scored);
      else if(R.stat === "後半の平均値")    prov = meanVal(late());
      /* 順序尺度なので平均は本来取れない（D→C の幅と A+→A++ の幅が
         等しい保証がない）。それでも使うなら、外れ値に動かされにくい
         「最大最小を1ずつ落とした平均」のほうが実態に近い。 */
      else if(R.stat === "内側の平均値")    prov = trimmedMeanVal(scored);
      else {                                       // 既定：後半の中央値
        prov = medianVal(late());
      }
    }
    return {
      n: entered.length, total: u.to - u.from + 1, off: off, skip: skip,
      prov: prov,
      provSym: toSym(prov, R),
      all:  medianVal(scored),
      high: scored.length ? Math.max.apply(null, scored) : null,
      top:  vals.filter(isTopVal).length,
      c:    vals.filter(v => baseOf(v) === "C").length,
      d:    vals.filter(v => baseOf(v) === "D").length
    };
  }

  /* 評定への写像。記号は上振れしているので、A になるのは A+ 以上。
     しきい値（A下限・C上限）が壊れているときは null を返す——
     null との比較は必ず真になるので、そのまま評定すると全員が A になる。
     出さないほうが設定ミスに気づける。診断（diagnoseLines）もこの2つを見る。 */
  function rankOf(v, R){
    R = R || Config.rule();
    if(v == null || R.aFrom == null || R.cTo == null) return null;
    return v >= R.aFrom ? "A" : v <= R.cTo ? "C" : "B";
  }

  /* 学期のまとめに渡す、単元1つぶんの値。採用があればそれ、なければ仮値。
     平均で出す時は、仮値を端数のまま渡す（単元と学期で2回丸めない）。
     採用した記号が仮値と同じ時も端数を使う。採用を押しただけで評定が動かないように。
     教師が仮値と違う記号を採用した時は、その記号の値をそのまま使う。 */
  function settledValue(s, adopted, R){
    R = R || Config.rule();
    if(isMean_(R) && s.prov != null && (!adopted || adopted === s.provSym)) return s.prov;
    return valueOfSym(adopted || s.provSym);
  }

  /* 学期のまとめ。settled は settledValue の並び（評価しない単元は null）。
     記号のままでも受け取る。丸めるのはここの1回だけ。 */
  function termValue(settled, R){
    R = R || Config.rule();
    const vals = settled.map(x => typeof x === "number" ? x : valueOfSym(x)).filter(v => v != null);
    if(!vals.length) return {v: null, rank: null};
    let v;
    if(R.stat === "最頻値")           v = modeVal(vals);
    else if(R.stat === "最後の単元")    v = vals[vals.length - 1];
    else if(R.stat === "平均値")       v = toLevel(meanVal(vals), R);
    else if(R.stat === "内側の平均値")  v = toLevel(trimmedMeanVal(vals), R);
    else                             v = toLevel(medianVal(vals), R);
    return {v: v, rank: rankOf(v, R)};
  }

  /* 児童1人ぶんの記録を {No: 記号} にたたむ。Store.read の出力から作る。 */
  function foldRows(rows){
    const rec = {};
    rows.forEach(r => { if(r.sym) rec[r.no] = r.sym; });
    return rec;
  }

  /* 児童の画面に返す単元評価。
     「単元の評価をする」を押していない単元は値を返さない。押した後に返すのは
     確定シートの採用値で、ここで計算し直した仮値ではない。
     計算し直すと、押した後も転写を書き換えるたびに数字が動いてしまう。 */
  function unitsForStudent(subject, studentId, rows){
    const subj = Master.subject(subject);
    if(!subj) return [];
    const rec = foldRows(rows);
    const useGrowth = Config.showGrowth();
    const useRefl   = Config.showReflection();
    const refl = useRefl ? Meta.reflectionsFor(subject, studentId) : {};
    let prevVal = null;
    let bestVal = null;
    let ratedCount = 0;
    return subj.units.map(u => {
      const s = summarize(rec, u);
      const shown = u.rated && meetsRate_(s);
      const sym = shown ? Final.unitValue(subject, studentId, u.name) : null;
      const val = sym ? valueOfSym(sym) : null;
      let upSteps = 0, isBest = false;
      if(useGrowth && val != null){
        if(prevVal != null && val > prevVal) upSteps = val - prevVal;
        if(ratedCount >= 1 && (bestVal == null || val > bestVal)) isBest = true;
        if(bestVal == null || val > bestVal) bestVal = val;
        prevVal = val;
        ratedCount++;
      }
      return {
        name: u.name, from: u.from, to: u.to, c: u.c, term: u.term, rated: u.rated,
        n: s.n, total: s.total, off: s.off, skip: s.skip,
        /* 押すまでは値も「いちばん」も「突破の回数」も返さない。
           クライアントで隠すのではなく、そもそも渡さない。 */
        sym:  sym,
        high: shown ? s.high : null,
        top:  shown ? s.top  : null,
        upSteps: useGrowth ? upSteps : 0,
        isBest:  useGrowth ? isBest  : false,
        allDone: useGrowth ? (s.total > 0 && s.n >= s.total) : false,
        reflection: useRefl ? (refl[u.name] || "") : ""
      };
    });
  }

  return {medianVal, modeVal, meanVal, trimmedMeanVal,
          toLevel, toSym, compareVal, summarize, rankOf, settledValue, termValue, foldRows, unitsForStudent};
})();

/* ==================================================================
   Final — 確定シート。教師が採用した値だけが入る。仮値は入れない。
   列: 教科 / 児童ID / 種別 / 対象 / 値 / 確定時刻
================================================================== */
const Final = (function(){
  const SHEET = "確定";
  const COL = {subject:0, id:1, kind:2, target:3, value:4, at:5};

  function sheet(){ return sheetOf_(SHEET); }

  function all(){
    const sh = sheet(), last = sh ? sh.getLastRow() : 0;
    if(last < 2) return [];
    return sh.getRange(2, 1, last - 1, 6).getValues();
  }

  /* {教科|児童ID|種別|対象 → {row, value}} の索引。実行のあいだだけ持つ。
     これが無いと apiTermTable や exportTerm のように 児童 × 単元 で
     find を呼ぶところが、呼ぶたびシート全体を読み直して数十秒かかる。
     **1回読んで引ける形にする。** 書き込みは索引も一緒に直し、
     行の削除（番号がずれる）のときだけ索引ごと捨てる。 */
  let IDX_ = null, IDX_LAST_ = 0;   // 索引を作った・当て直した時点の最終行
  const KEY = "final_all", TTL = 300;
  const keyOf_ = (subject, studentId, kind, target) =>
    subject + "|" + studentId + "|" + kind + "|" + target;

  let IDX_YEAR_ = 0;                // 索引を作った時の PAST。過年度と今年度の索引を取り違えない
  function idx(){
    if(IDX_ && IDX_YEAR_ === PAST) return IDX_;
    IDX_ = {}; IDX_YEAR_ = PAST;
    const sh = sheet();
    IDX_LAST_ = sh ? sh.getLastRow() : 0;
    all().forEach((r, i) => {
      IDX_[keyOf_(r[COL.subject], r[COL.id], r[COL.kind], r[COL.target])] =
        {row: i + 2, value: String(r[COL.value])};
    });
    return IDX_;
  }

  /* 読むだけ（unitValue / termRank）は一時保存から引く。29人が一斉に開いても確定シートを読まない。
     書く時（set / setMany）はロックの中でシートの行番号を確かめる（idx） */
  function vals_(){ return kept_(KEY, loadVals_); }
  function loadVals_(){
    const m = {};
    all().forEach(r => { m[keyOf_(r[COL.subject], r[COL.id], r[COL.kind], r[COL.target])] = String(r[COL.value]); });
    try { cache_().put(KEY, JSON.stringify(m), TTL); } catch(e) {}
    return m;
  }
  function clearCache(){ IDX_ = null; dropKept_(KEY); }

  function find(subject, studentId, kind, target){
    return idx()[keyOf_(subject, studentId, kind, target)] || null;
  }

  function unitValue(subject, studentId, unitName){
    const v = vals_()[keyOf_(subject, studentId, "単元", unitName)];
    return v !== undefined ? v : null;
  }
  function termRank(subject, studentId, term){
    const v = vals_()[keyOf_(subject, studentId, "学期", term)];
    return v !== undefined ? v : null;
  }

  function set(subject, studentId, kind, target, value){
    const who = whoAmI();
    if(who.role !== "teacher") return {ok:false, why:"先生だけです"};
    /* 値の語彙はここで守る。単元はスケールの記号、学期は A/B/C の評定。
       外れた値が入ると読む側の検査で黙って落ち、壊れた行だけが残る。 */
    if(value !== null && value !== ""){
      const bad = (kind === "学期") ? ["A","B","C"].indexOf(value) < 0
                : (kind === "単元") ? valueOfSym(value) === null : false;
      if(bad) return {ok:false, why:"その値は置けません"};
    }
    const lock = LockService.getScriptLock();
    if(!lock.tryLock(20000)) return {ok:false, why:"こんでいます"};
    try{
      const sh  = sheet();
      let hit = find(subject, studentId, kind, target);
      /* 索引はロックの外で作られていることがある（unitValue の下見など）。
         そのあいだに別のタブが行を消すと番号がずれ、他の児童の行を
         上書き・削除してしまう。**書く前にその行がまだ同じ鍵か確かめ、
         違えば読み直す。** 無かった鍵は、最終行が索引の時点から動いていたら
         （別のタブが足した・消した）読み直す。 */
      const k = keyOf_(subject, studentId, kind, target);
      const last = sh.getLastRow();
      const stale = hit
        ? (hit.row > last ||
           keyOf_.apply(null, sh.getRange(hit.row, 1, 1, 4).getValues()[0]) !== k)
        : (!!IDX_ && last !== IDX_LAST_);
      if(stale){ IDX_ = null; hit = find(subject, studentId, kind, target); }
      if(value === null || value === ""){
        if(hit){ deleteRowsSafe_(sh, hit.row, 1); clearCache(); }   // 行番号がずれる
        return {ok:true, value:null};
      }
      const row = [subject, studentId, kind, target, value, new Date()];
      if(hit){
        sh.getRange(hit.row, 1, 1, 6).setValues([row]);
        hit.value = String(value);                       // 索引も当て直す
      }else{
        const targetRow = sh.getLastRow() + 1;
        ensureRows_(sh, targetRow);
        sh.getRange(targetRow, 1, 1, 6).setValues([row]);
        IDX_LAST_ = targetRow;
        idx()[k] = {row: IDX_LAST_, value: String(value)};
      }
      dropKept_(KEY);
      return {ok:true, value:value};
    } finally { lock.releaseLock(); }
  }

  /* 複数件を1回のロック＋一括追記で保存する。
     29人分の「仮値をまとめて採用」や全単元一括採用を1〜2秒で終わらせる。 */
  function setMany(items){
    const who = whoAmI();
    if(who.role !== "teacher") return {ok:false, why:"先生だけです"};
    if(!items || !items.length) return {ok:true, put:0};

    for(let i = 0; i < items.length; i++){
      const it = items[i];
      if(it.value !== null && it.value !== ""){
        const bad = (it.kind === "学期") ? ["A","B","C"].indexOf(it.value) < 0
                  : (it.kind === "単元") ? valueOfSym(it.value) === null : false;
        if(bad) return {ok:false, why:"その値は置けません"};
      }
    }

    const lock = LockService.getScriptLock();
    if(!lock.tryLock(20000)) return {ok:false, why:"こんでいます"};
    try{
      const sh   = sheet();
      IDX_ = null;                                      // ロック内で最新の索引を組み直す
      const map  = idx();
      const now  = new Date();
      const addRows = [];
      const addKeys = [];
      let put = 0;

      items.forEach(it => {
        const k = keyOf_(it.subject, it.studentId, it.kind, it.target);
        const hit = map[k];
        if(it.value === null || it.value === "") return; // setMany は採用専用（空は触らない）
        const row = [it.subject, it.studentId, it.kind, it.target, it.value, now];
        if(hit){
          sh.getRange(hit.row, 1, 1, 6).setValues([row]);
          hit.value = String(it.value);
        }else{
          addRows.push(row);
          addKeys.push({k: k, value: String(it.value)});
        }
        put++;
      });

      if(addRows.length){
        const startRow = sh.getLastRow() + 1;
        ensureRows_(sh, startRow + addRows.length - 1);
        sh.getRange(startRow, 1, addRows.length, 6).setValues(addRows);
        addKeys.forEach((ak, i) => {
          map[ak.k] = {row: startRow + i, value: ak.value};
        });
        IDX_LAST_ = startRow + addRows.length - 1;
      }
      if(put) dropKept_(KEY);
      return {ok:true, put:put};
    } finally { lock.releaseLock(); }
  }

  return {unitValue, termRank, set, setMany, find, clearCache};
})();

/* ==================================================================
   Meta — ふりかえり・調整理由メモ・授業見出し・一時ロック解除。
   「メモ」シートに縦持ちで保管する。シートが無ければ読み取りは空、
   初回書き込み時に自動作成するため、既存スプレッドシートのまま動く。
   列: 種別 / 教科 / 対象 / キー / 値 / 更新時刻
================================================================== */
const Meta = (function(){
  const SHEET = "メモ";
  const KEY   = "meta_all";
  const TTL   = 300;
  const HEAD  = ["種別", "教科", "対象", "キー", "値", "更新時刻"];

  function ensureSheet_(){
    const ss = SpreadsheetApp.getActive();
    let sh = ss.getSheetByName(SHEET);
    if(!sh){
      sh = ss.insertSheet(SHEET);
      sh.getRange(1, 1, 1, HEAD.length).setValues([HEAD])
        .setFontWeight("bold").setBackground("#EFEDE8");
      sh.setFrozenRows(1);
    }
    return sh;
  }

  function all(){ return kept_(KEY, load_); }
  function load_(){
    const cs = cache_();
    const sh = sheetOf_(SHEET);
    let rows = [];
    if(sh && sh.getLastRow() >= 2){
      rows = sh.getRange(2, 1, sh.getLastRow() - 1, 6).getValues().map(r => [
        String(r[0] || ""), String(r[1] || ""), String(r[2] || ""),
        String(r[3] || ""), String(r[4] || ""), r[5] ? String(r[5]) : ""
      ]);
    }
    try { cs.put(KEY, JSON.stringify(rows), TTL); } catch(e) {}
    return rows;
  }

  function clearCache(){ dropKept_(KEY); }

  function set(kind, subject, target, key, value){
    const lock = LockService.getScriptLock();
    if(!lock.tryLock(20000)) return {ok:false, why:"こんでいます"};
    try{
      const sh   = ensureSheet_();
      const last = sh.getLastRow();
      const k0 = String(kind || ""), k1 = String(subject || ""),
            k2 = String(target || ""), k3 = String(key || "");
      const val = (value === null || value === undefined) ? "" : String(value).trim();
      let hit = 0;
      if(last >= 2){
        const v = sh.getRange(2, 1, last - 1, 4).getValues();
        for(let i = 0; i < v.length; i++){
          if(String(v[i][0]) === k0 && String(v[i][1]) === k1 &&
             String(v[i][2]) === k2 && String(v[i][3]) === k3){
            hit = i + 2; break;
          }
        }
      }
      if(!val){
        if(hit) deleteRowsSafe_(sh, hit, 1);
      }else{
        const row = [k0, k1, k2, k3, val, new Date()];
        if(hit) sh.getRange(hit, 1, 1, 6).setValues([row]);
        else { ensureRows_(sh, last + 1); sh.getRange(last + 1, 1, 1, 6).setValues([row]); }
      }
      clearCache();
      return {ok:true, value:val};
    } finally { lock.releaseLock(); }
  }

  function reflectionsFor(subject, studentId){
    const out = {};
    const sid = String(studentId || "");
    all().forEach(r => {
      if(r[0] === "ふりかえり" && r[1] === subject && r[2] === sid && r[4]) out[r[3]] = r[4];
    });
    return out;
  }

  function reflectionsOfUnit(subject, unitName){
    const out = {};
    all().forEach(r => {
      if(r[0] === "ふりかえり" && r[1] === subject && r[3] === unitName && r[4]) out[r[2]] = r[4];
    });
    return out;
  }

  function reasonsFor(subject, kindPrefix){
    const out = {};
    all().forEach(r => {
      if(r[0] === "調整理由" && r[1] === subject && r[4]){
        if(!kindPrefix || r[3].indexOf(kindPrefix) === 0){
          out[r[2] + "|" + r[3]] = r[4];
        }
      }
    });
    return out;
  }

  function lessonTitles(subject){
    const out = {};
    all().forEach(r => {
      if(r[0] === "授業見出し" && r[1] === subject && r[4]) out[r[3]] = r[4];
    });
    return out;
  }

  /* 一時ロック解除（補完タイム）。値は有効期限の ISO 文字列。 */
  function activeUnlocks(now){
    const atMs = (now || new Date()).getTime();
    const students = {}, units = {};
    all().forEach(r => {
      if(r[0] !== "解除" || !r[4]) return;
      const until = Date.parse(r[4]);
      if(isNaN(until) || until <= atMs) return;
      if(r[3] === "児童" && r[2]) students[r[2]] = r[4];
      else if(r[3].indexOf("単元:") === 0 && r[1]) units[r[1] + "|" + r[3].slice(3)] = r[4];
    });
    return {students: students, units: units};
  }

  function isUnlocked(subject, studentId, no, now){
    const u = activeUnlocks(now);
    if(studentId && u.students[String(studentId)]) return true;
    const unit = Master.unitOf(subject, no);
    if(unit && u.units[subject + "|" + unit.name]) return true;
    return false;
  }

  function isStudentUnlocked(studentId, now){
    return !!activeUnlocks(now).students[String(studentId || "")];
  }

  function isUnitUnlocked(subject, unitName, now){
    return !!activeUnlocks(now).units[subject + "|" + unitName];
  }

  return {
    all, set, clearCache,
    reflectionsFor, reflectionsOfUnit, reasonsFor, lessonTitles,
    activeUnlocks, isUnlocked, isStudentUnlocked, isUnitUnlocked
  };
})();

/* ==================== Api.gs ==================== */
/* ==================================================================
   Api.gs — 画面から google.script.run で呼ぶ入口。
   ここに出したものだけが外から呼べる。中の関数は直接呼ばせない。

   どの入口も、役割をメールから引き直すところから始める。
   画面が渡してくる「わたしは誰」は一切見ない。
================================================================== */

/* 単元の評価（仮値の採用）は、記入率がこれ未満の児童には採用しない。
   母数が小さい代表値（中央値など）は1つの記号で大きく動くので、
   その児童自身がほぼ埋め終わってから見せるようにする。8割そのものに
   強い根拠はないが、「大半が埋まっている」を最低条件として置く。

   **学級全体ではなく、児童1人ごとに見る。** 以前は学級全体の記入率で
   「単元の評価をする」自体を押せなくしていたが、それだと足の速い児童の
   評価まで足の遅い児童に合わせて止まってしまう。押す操作そのものは
   いつでもでき、採用されるかどうかを1人ずつのしきい値で決める。 */
const RATE_MIN = 0.8;

/* この児童のこの単元の記入率が、採用してよい水準か。 */
function meetsRate_(s){ return s.total > 0 && (s.n / s.total) >= RATE_MIN; }

/* 単元1つぶんの記入率（学級全体）。児童 × 授業数のうち、何マス埋まっているか。
   休・/ も「入力」として数える（Aggregate.summarize の n と同じ扱い）。
   採用の可否には使わない。設定タブに出す、いまの様子の目安。 */
function unitFillRate_(all, u){
  const ids = Roster.all().map(s => s.id);
  let entered = 0;
  ids.forEach(id => {
    const rec = all[id] || {};
    for(let no = u.from; no <= u.to; no++) if(rec[no]) entered++;
  });
  const total = ids.length * (u.to - u.from + 1);
  return total ? entered / total : 0;
}

/* 最初の1回。画面を組み立てるのに要るものをまとめて返す。 */
function apiBoot(subject){
  const who = whoAmI();
  const at  = new Date();
  if(who.role === "unknown") return {ok:false, why:"だれか わかりません"};

  const isTeacher = who.role === "teacher";
  const subjects  = Master.subjectNames(isTeacher);
  const subj      = (subject && subjects.indexOf(subject) >= 0) ? subject : subjects[0];

  const base = {
    ok: true,
    who: {role: who.role, name: who.name, id: who.id || null},
    className: Config.className(),
    year:      Config.year(),
    subjects:  subjects,
    subject:   subj || null,
    lock:      Config.lockTime(),
    open:      Config.openTime(),
    closed:    Hours.isClosedFor(who, at),
    released:  Config.released(),
    features:  Config.features(),
    appUrl:    appUrl_(),
    toClose:   Hours.minutesToClose(at),
    build:     SERVER_BUILD
  };
  /* 教科が1つも無いときは、その理由まで返す。
     画面が黙って空になると、何を直せばいいのか誰にも分からない。 */
  if(!subj){
    const all = Object.keys(Master.load().subjects).length;
    base.empty = true;
    /* 児童には児童の言葉、教師には直し方を返す。
       「教科マスタが空です」は児童には何のことか分からない。 */
    base.why = isTeacher
      ? (all ? "公開が TRUE の教科がありません。教科マスタの『公開』を見てください"
             : "教科マスタが空です。教科・時数・公開 を入れてください。"
             + "エディタで diagnose() を実行すると、ほかに足りないものも出ます")
      : "せんせいに つたえてください";
    return base;
  }
  /* 閉室のときは中身を渡さない。画面で隠すのではなく、そもそも返さない。 */
  if(base.closed) return base;
  return Object.assign(base, apiRead(subj));
}

/* 1教科ぶん。児童は自分の分だけ。 */
function apiRead(subject){
  const who = whoAmI();
  const at  = new Date();
  if(who.role === "unknown")      return {ok:false, why:"だれか わかりません"};
  if(Hours.isClosedFor(who, at))  return {ok:false, closed:true, why:"いまは つかえません"};

  const isTeacher = who.role === "teacher";
  if(!isTeacher && !Master.isOpen(subject))
    return {ok:false, why:"その教科はまだ見られません"};

  const subj = Master.subject(subject);
  if(!subj) return {ok:false, why:"その教科はありません"};

  /* 教師が児童画面を見るときは、名簿の先頭を見る（プロトタイプと同じ扱い）。 */
  const id = isTeacher ? (Roster.all()[0] || {}).id : who.id;
  const rows = id ? Store.read(subject, id, at) : [];

  const unlocks = Meta.activeUnlocks(at);
  const unlockedUnits = subj.units.filter(u => !!unlocks.units[subject + "|" + u.name]).map(u => u.name);
  const feat = Config.features();

  const out = {
    ok: true, subject: subject,
    /* だれの分を見ているか。教師が開いた画面が「先生」名義で
       名簿先頭の児童の記録を出さないように、対象を応答に載せる。 */
    viewing: viewedStudent_(id),
    total: subj.total,
    units: Aggregate.unitsForStudent(subject, id, rows),
    rows: rows,
    features: feat,
    lessonTitles: feat.lessonTitle ? Meta.lessonTitles(subject) : {},
    unlocked: !!(id && unlocks.students[String(id)]),
    unlockedUnits: unlockedUnits,
    /* 「ここまで授業があった」の線。実施日は持たないので、学級の入力から引く。
       画面の「のこり」はこの線より手前の空欄だけを数える。
       線を引かないと、まだ習っていない授業まで「のこり」に入り、
       9月に3学期ぶんの22が赤で出る。 */
    taught: Store.taughtUpTo(subject),
    toClose: Hours.minutesToClose(at),
    build: SERVER_BUILD
  };

  /* 教師が見るときだけ、授業ごとの学級平均と「見る児童」の名簿を添える。
     児童には返さない（自分と学級を比べる情報を児童の画面に置かない）。 */
  if(isTeacher){
    out.avg = teacherAvg_(subject);
    out.roster = rosterView_();
  }
  return out;
}

/* 応答に載せる「だれの分か」。名簿にいない id は null。 */
function viewedStudent_(id){
  if(!id) return null;
  const s = Roster.every().filter(x => x.id === id)[0];      // 転出した児童のカルテも見られる
  return s ? {id: s.id, no: s.no, name: s.name, gone: !Roster.here(s)} : null;
}

/* 教師画面の「見る児童」選択用。メールは応答に要らないので載せない。 */
function rosterView_(){
  return Roster.all().map(s => ({id: s.id, no: s.no, name: s.name}));
}

/* 授業ごとの学級平均。教師の閲覧だけに添える（apiRead / apiReadAs 共通）。 */
function teacherAvg_(subject){
  const st = Store.lessonStats(subject);
  const avg = {};
  Object.keys(st).forEach(no=>{
    const a = st[no];
    avg[no] = {n: a[0], sym: a[2] ? symbolOfMedian(a[1] / a[2]) : null, scored: a[2]};
  });
  return avg;
}

/* 時計の確認だけ。記録シートを読まない。
   閉室をまたいだかどうかを見るために画面が定期的に呼ぶので、
   ここで重い読み取りをすると、29台ぶんの空読みが毎分走ることになる。 */
function apiTick(){
  const who = whoAmI();
  const at  = new Date();
  return {ok:true,
          closed: Hours.isClosedFor(who, at),
          toClose: Hours.minutesToClose(at)};
}

/* 1セル保存。画面は押した瞬間に反映して、ここが false を返したら戻す。 */
function apiSave(subject, no, sym){
  return Store.save(subject, no, sym);
}

/* 教師だけ。ロック・時間を貫通する。 */
function apiSaveAs(subject, studentId, no, sym){
  return Store.saveAs(subject, studentId, no, sym);
}

/* 教師だけ。「単元の評価をする」。
   旗を立てるだけでは児童に何も出ない。確定シートに値が無いからで、
   押した本人には「押したのに変わらない」としか見えない。
   **押した時点で仮値を採用してから見せる。** すでに教師が直した値は残す。 */
function apiSetRated(subject, unitName, rated){
  const who = whoAmI();
  if(who.role !== "teacher") return {ok:false, why:"先生だけです"};

  const sh = SpreadsheetApp.getActive().getSheetByName("単元マスタ");
  const v  = sh.getDataRange().getValues();
  let row = 0;
  for(let i = 1; i < v.length; i++){
    if(String(v[i][0]) === subject && String(v[i][1]) === unitName){ row = i + 1; break; }
  }
  if(!row) return {ok:false, why:"その単元がありません"};

  let adopted = 0, skipped = 0, noSym = 0;
  if(rated){
    const subj = Master.subject(subject);
    const u = subj.units.filter(x => x.name === unitName)[0];
    const all = Store.readAll(subject, true);        // キャッシュ優先で1回だけ読む
    const items = [];

    Roster.all().forEach(st => {
      if(Final.unitValue(subject, st.id, unitName)) return;   // 教師が直したものは残す
      const s = Aggregate.summarize(all[st.id] || {}, u);
      /* 入力があっても値のもとになる記号（休・/ 以外）が無い児童は、
         採用にも見送りにも入らない。別に数えて「採用の対象」とずれないようにする。 */
      if(!s.provSym){ noSym++; return; }
      /* この児童自身の記入率が8割未満なら、まだ採用しない。
         見せる／見せないの旗を立てるだけの操作なので、あとで追いつけば
         次の「単元の評価をする」や「仮値をまとめて採用」で拾われる。 */
      if(!meetsRate_(s)){ skipped++; return; }
      items.push({subject: subject, studentId: st.id, kind: "単元", target: unitName, value: s.provSym});
    });
    if(items.length){
      const res = Final.setMany(items);
      if(!res.ok) return res;
      adopted = res.put;
    }
  }

  sh.getRange(row, 7).setValue(!!rated);
  Master.clearCache();
  return {ok:true, rated: !!rated, adopted: adopted, skipped: skipped, noSym: noSym};
}

/* ==================================================================
   教師画面から呼ぶ入口。すべて役割をメールから引き直す。
================================================================== */
/* 公開しているウェブアプリの URL。
   画面の中の相対リンク（?p=teacher）は iframe の中で解決されてしまい、
   別の場所へ飛ぶ。**絶対 URL をサーバから渡して、それを使う。** */
function appUrl_(){
  try { return ScriptApp.getService().getUrl(); } catch(e) { return ""; }
}

function teacherOnly_(){
  const who = whoAmI();
  return who.role === "teacher" ? null : {ok:false, why:"先生だけです"};
}

/* いまの進度から「最新の単元」を選ぶ。
   3人以上が入力している最大の No を含む単元を優先し、まだ入力がなければ
   今学期の最初の単元、それも無ければ先頭単元を返す。 */
function latestUnitOf_(units, taught){
  if(!units || !units.length) return null;
  if(taught > 0){
    const exact = units.filter(u => taught >= u.from && taught <= u.to)[0];
    if(exact) return exact.name;
    let last = null;
    units.forEach(u => { if(u.from <= taught) last = u; });
    if(last) return last.name;
  }
  const m = new Date().getMonth() + 1;
  const curTerm = (m >= 4 && m <= 7) ? 1 : (m >= 8 && m <= 12) ? 2 : 3;
  const inTerm = units.filter(u => u.term === curTerm)[0];
  return (inTerm || units[0]).name;
}

function apiTeacherBoot(){
  /* 校務盤が年度を進めた直後でも、開き直せば新しい年度になるように、設定は読み直す */
  if(!PAST) Config.clearCache();
  const bad = teacherOnly_(); if(bad) return bad;
  const subjects = {};
  const latestUnits = {};
  const all = Master.load().subjects, taught = Store.taughtAll(Object.keys(all));
  Object.keys(all).forEach(n => {
    subjects[n] = {name:n, total:all[n].total, from:all[n].from, to:all[n].to,
                   open:all[n].open, units:all[n].units};
    latestUnits[n] = latestUnitOf_(all[n].units, taught[n]);
  });
  return {
    ok: true,
    className: Config.className(), year: Config.year(),
    subjects: subjects,
    latestUnits: latestUnits,
    names: Roster.all().map(s => ({id:s.id, no:s.no, name:s.name})),
    moves: movesView_(),
    rule: Config.rule(),
    statNames: STAT_NAMES,
    lock: Config.lockTime(), open: Config.openTime(),
    released: Config.released(), releaseFrom: RELEASE_FROM,
    features: Config.features(),
    sheetUrl: SpreadsheetApp.getActive().getUrl(),
    appUrl:   appUrl_(),
    releaseSyms: LEVELS.filter(isReleaseSym),
    syms: ALL_SYMS, off: OFF, skip: SKIP,
    diagnose: PAST ? [] : diagnoseLines(true),
    years: pastYears_(),
    build: SERVER_BUILD
  };
}

/* 単元表の1人ぶんの行。apiUnitTable（29人ぶん）と apiSaveAsUnit（1人ぶん）が
   同じものを使う。rr は {No: [記号, 保存時刻ms, 更新者]}。 */
function unitRow_(subject, u, st, rr, R){
  rr = rr || {};
  const rec = {};
  Object.keys(rr).forEach(no => { rec[no] = rr[no][0]; });
  const s   = Aggregate.summarize(rec, u, R);
  const seq = [], edited = [];
  for(let no = u.from; no <= u.to; no++){
    seq.push(rec[no] || null);
    /* 教師が貫通して書き換えたマスだけ印を付ける。ロックの貫通を
       見えない書き換えにしないため（児童画面の edited 印と対で持つ）。 */
    edited.push(!!(rr[no] && rr[no][2]));
  }
  return {
    id: st.id, name: st.name, seq: seq, edited: edited,
    n: s.n, total: s.total, off: s.off, skip: s.skip,
    prov: s.provSym, provVal: s.prov, all: symbolOfMedian(s.all),
    high: s.high ? symbolOf(s.high) : null,
    top: s.top, c: s.c, d: s.d,
    /* 「単元の評価をする」「仮値をまとめて採用」が実際に採用する児童か。
       記入率が足りない児童と、値のもとになる記号が無い児童（休・/ だけ
       か未入力）は採用されない（apiSetRated / apiAdoptAll と同じ条件）。 */
    ready: meetsRate_(s) && !!s.provSym,
    nosym: !s.provSym,
    final: meetsRate_(s) ? Final.unitValue(subject, st.id, u.name) : null
  };
}

/* 学級の真ん中からの差を段数で出す。29人ぶんを1人ずつ見比べなくても、
   外れているところだけ見に行ける。中央値を使うのは、1人の突出で
   基準そのものが動かないようにするため。 */
function midOfRows_(rows, R){
  const provs = [];
  rows.forEach(r => { if(r.provVal != null) provs.push(Aggregate.compareVal(r.provVal, R)); });
  return {val: Aggregate.medianVal(provs), provs: provs};
}
function diffFromMid_(r, mid, R){
  return (mid == null || r.provVal == null) ? null : Math.round(Aggregate.compareVal(r.provVal, R) - mid);
}

/* 単元1つ × 29人。仮値・指標・採用値をまとめて返す。
   既定はキャッシュから高速に組み立て、forceRefresh=true のときだけシートを読み直す。 */
function apiUnitTable(subject, unitName, forceRefresh){
  const bad = teacherOnly_(); if(bad) return bad;
  const subj = Master.subject(subject);
  if(!subj) return {ok:false, why:"その教科はありません"};
  const u = subj.units.filter(x => x.name === unitName)[0];
  if(!u) return {ok:false, why:"その単元はありません"};

  const raw  = Store.rawAll(subject, !forceRefresh);  // 記号だけでなく更新者まで持つ
  const R    = Config.rule();
  const rows = Roster.all().map(st => unitRow_(subject, u, st, raw[st.id], R));
  const mid  = midOfRows_(rows, R);
  rows.forEach(r => { r.diff = diffFromMid_(r, mid.val, R); });
  const provs = mid.provs;

  /* rows[].n はこの単元ぶんの記入数なので、和を取れば記入率が出る。
     Store をもう一度読み直す必要はない。 */
  const entered  = rows.reduce((a, r) => a + r.n, 0);
  const possible = rows.length * (u.to - u.from + 1);
  const at       = new Date();
  const unlocks  = Meta.activeUnlocks(at);
  const allReasons = Meta.reasonsFor(subject, "単元:");
  const reasons = {};
  const refls   = Meta.reflectionsOfUnit(subject, unitName);
  rows.forEach(r => {
    const rm = allReasons[r.id + "|単元:" + unitName];
    if(rm) reasons[r.id] = rm;
  });

  return {ok:true, unit:u, rows:rows, rule:R, ruleText: ruleText_(R),
          mid: symbolOfMedian(mid.val), midN: provs.length,
          fillRate: possible ? entered / possible : 0, rateMin: RATE_MIN,
          reasons: reasons, reflections: refls,
          lessonTitles: Meta.lessonTitles(subject),
          unitUnlocked: !!unlocks.units[subject + "|" + unitName],
          unlockedStudents: unlocks.students};
}

function ruleText_(R){
  const stat = R.stat;
  /* しきい値が壊れているときは記号が引けない。そのまま表示すると
     見た目は普通なのに中身が全員 A 相当になるので、ここで分かる形にする。 */
  const a = (R.aFrom != null) ? symbolOf(R.aFrom) : "？（A下限が不正）";
  const c = (R.cTo   != null) ? symbolOf(R.cTo)   : "？（C上限が不正）";
  return "A ≧ " + a + " / C ≦ " + c
       + " ／ 代表値：" + stat + (stat === "後半の中央値" ? "（後半 1/" + R.late + "）" : MEAN_STATS.indexOf(stat) >= 0 ? "（端数は最後に四捨五入）" : "")
       + (R.withD ? "" : " ／ D を除く") + (R.withC ? "" : " ／ C を除く");
}

/* 教師画面の単元表から1マス貫通編集し、**その児童1人の行だけ**を返す。
   表全体を返すと、続けて押したときに先に届いた応答（後の保存がまだ入って
   いない）で表を描き直し、入れたばかりのマスが前の値に戻って見える。
   画面はマスを手元の値のまま持ち、集計の欄だけをこの行で直す。
   学級の真ん中は全員の値で決まるので、画面は保存が全部済んだあとに
   表を1回読み直して揃える。ここで返す diff は、この時点の真ん中との差。 */
function apiSaveAsUnit(subject, unitName, studentId, no, sym){
  const bad = teacherOnly_(); if(bad) return bad;
  const subj = Master.subject(subject);
  const u = subj && subj.units.filter(x => x.name === unitName)[0];
  if(!u) return {ok:false, why:"その単元はありません"};
  const st = viewedStudent_(studentId);
  if(!st) return {ok:false, why:"その児童は名簿にいません"};

  const res = Store.saveAs(subject, studentId, no, sym);
  if(!res.ok) return res;

  const raw = Store.rawAll(subject, true);
  const R   = Config.rule();
  /* 真ん中は仮値だけで決まるので、確定シートを引かずに全員ぶん数える。 */
  const provs = Roster.all().map(x => {
    const rr = raw[x.id] || {}, rec = {};
    Object.keys(rr).forEach(k => { rec[k] = rr[k][0]; });
    return {provVal: Aggregate.summarize(rec, u, R).prov};
  });
  const row = unitRow_(subject, u, st, raw[st.id], R);
  row.diff = diffFromMid_(row, midOfRows_(provs, R).val, R);
  return {ok:true, row:row, savedSym:res.sym, no:Number(no)};
}

/* 採用。値を空にすると採用を取り消す（仮値に戻る）。 */
function apiAdopt(subject, unitName, studentId, value){
  const bad = teacherOnly_(); if(bad) return bad;
  if(value !== null && value !== ""){
    const subj = Master.subject(subject);
    const u = subj && subj.units.find(x => x.name === unitName);
    if(!u) return {ok:false, why:"その単元はありません"};
    const s = Aggregate.summarize(Store.readAll(subject, true)[studentId] || {}, u);
    if(!meetsRate_(s)) return {ok:false, why:"記入率が80%未満のため未評価です"};
  }
  return Final.set(subject, studentId, "単元", unitName, value);
}

/* 仮値をまとめて採用する。すでに採用済みのものは触らない。 */
function apiAdoptAll(subject, unitName, overwrite){
  const bad = teacherOnly_(); if(bad) return bad;
  const subj = Master.subject(subject);
  const u = subj && subj.units.filter(x => x.name === unitName)[0];
  if(!u) return {ok:false, why:"その単元はありません"};
  const all = Store.readAll(subject, true);
  const items = [];
  let skipped = 0, noSym = 0;
  Roster.all().forEach(st => {
    if(!overwrite && Final.unitValue(subject, st.id, unitName)) return;
    const s = Aggregate.summarize(all[st.id] || {}, u);
    if(!s.provSym){ noSym++; return; }
    /* apiSetRated と同じしきい値。まとめて採用するボタンからでも、
       記入率8割未満の児童を素通りさせない。 */
    if(!meetsRate_(s)){ skipped++; return; }
    items.push({subject: subject, studentId: st.id, kind: "単元", target: unitName, value: s.provSym});
  });
  if(items.length){
    const res = Final.setMany(items);
    if(!res.ok) return res;
  }
  return {ok:true, put:items.length, skipped:skipped, noSym:noSym};
}

/* 教科内の全単元について、仮値をまとめて採用する。既採用の値は残す（overwrite=false）。 */
function apiAdoptAllUnits(subject, overwrite){
  const bad = teacherOnly_(); if(bad) return bad;
  const subj = Master.subject(subject);
  if(!subj) return {ok:false, why:"その教科はありません"};
  if(!subj.units.length) return {ok:true, put:0, skipped:0, noSym:0, units:0};

  const all = Store.readAll(subject, true);
  const roster = Roster.all();
  const R = Config.rule();
  const items = [];
  let skipped = 0, noSym = 0;

  subj.units.forEach(u => {
    roster.forEach(st => {
      if(!overwrite && Final.unitValue(subject, st.id, u.name)) return;
      const s = Aggregate.summarize(all[st.id] || {}, u, R);
      if(!s.provSym){ noSym++; return; }
      if(!meetsRate_(s)){ skipped++; return; }
      items.push({subject: subject, studentId: st.id, kind: "単元", target: u.name, value: s.provSym});
    });
  });

  if(items.length){
    const res = Final.setMany(items);
    if(!res.ok) return res;
  }
  return {ok:true, put:items.length, skipped:skipped, noSym:noSym, units:subj.units.length};
}

/* 一斉入力。既定は空欄だけ。 */
function apiBulk(subject, no, sym, overwrite){
  const bad = teacherOnly_(); if(bad) return bad;
  return Store.bulk(subject, no, sym, overwrite);
}

/* 試算の式。今の設定に、試算で選んだ A下限・C上限・代表値だけを重ねる。
   試算もこの式で summarize・termValue を回すので、単元の仮値から計算し直され、
   「本当に設定を変えたとき」と同じ結果になる（画面側に式を持たない）。
   採用済みの単元の値は、本番と同じく試算でも動かない。 */
function simRule_(base, sim){
  if(!sim) return {ok:true, R:base, simulated:false};
  const R = Object.assign({}, base);
  if(sim.aFrom != null && sim.aFrom !== ""){
    const v = valueOfSym(String(sim.aFrom));
    if(v === null) return {ok:false, why:"A下限の記号が不正です"};
    R.aFrom = v;
  }
  if(sim.cTo != null && sim.cTo !== ""){
    const v = valueOfSym(String(sim.cTo));
    if(v === null) return {ok:false, why:"C上限の記号が不正です"};
    R.cTo = v;
  }
  if(sim.stat != null && sim.stat !== ""){
    if(STAT_NAMES.indexOf(String(sim.stat)) < 0) return {ok:false, why:"代表値の名前が不正です"};
    R.stat = String(sim.stat);
  }
  const simulated = R.aFrom !== base.aFrom || R.cTo !== base.cTo || R.stat !== base.stat;
  return {ok:true, R: simulated ? R : base, simulated: simulated};
}

/* 期末評定。選んだ学期の単元だけで出す。0 は学年末（全学期）。
   sim を渡すと試算（設定は変えない）。採用（apiAdoptRanks）は sim を渡さない。 */
function apiTermTable(subject, term, forceRefresh, sim){
  const bad = teacherOnly_(); if(bad) return bad;
  const subj = Master.subject(subject);
  if(!subj) return {ok:false, why:"その教科はありません"};
  const units = term ? subj.units.filter(u => u.term === term) : subj.units;
  const all   = Store.readAll(subject, !forceRefresh);
  const base  = Config.rule();
  const sr    = simRule_(base, sim);
  if(!sr.ok) return sr;
  const R     = sr.R;

  const allReasons = Meta.reasonsFor(subject, "学期:");
  const reasons = {};
  const rows = Roster.all().map(st => {
    const vals = [];                       // まとめに使う値（平均の時は端数のまま）
    const per = units.map(u => {           // 画面に出す記号
      const s = Aggregate.summarize(all[st.id] || {}, u, R);
      if(!meetsRate_(s)) return null;
      const f = Final.unitValue(subject, st.id, u.name);
      vals.push(Aggregate.settledValue(s, f, R));
      return f || s.provSym;
    });
    const t = Aggregate.termValue(vals, R);
    const rm = allReasons[st.id + "|学期:" + term];
    if(rm) reasons[st.id] = rm;
    return {
      id: st.id, name: st.name, per: per,
      perVals: per.map(p => p ? valueOfSym(p) : null),
      sym: t.v ? symbolOf(t.v) : null, val: t.v, rank: t.rank,
      final: Final.termRank(subject, st.id, term)
    };
  });
  const dist = {A:0, B:0, C:0};
  rows.forEach(r => { const k = r.final || r.rank; if(k) dist[k]++; });
  return {ok:true, units:units.map(u => u.name), rows:rows,
          dist:dist, rule:R, baseRule:base, simulated:sr.simulated,
          ruleText: ruleText_(base), reasons:reasons};
}

function apiSetRank(subject, term, studentId, rank){
  const bad = teacherOnly_(); if(bad) return bad;
  return Final.set(subject, studentId, "学期", term, rank);
}

/* keepFinal を渡すと、確定済みの児童には触らず残りだけを埋める。
   ボーダーの児童を先に確かめて個別に決めた評定が、まとめて採用で消えないように。 */
function apiAdoptRanks(subject, term, keepFinal){
  const bad = teacherOnly_(); if(bad) return bad;
  const t = apiTermTable(subject, term, false);
  if(!t.ok) return t;
  const items = [];
  t.rows.forEach(r => {
    if(keepFinal && r.final) return;
    if(r.rank) items.push({subject: subject, studentId: r.id, kind: "学期", target: term, value: r.rank});
  });
  if(items.length){
    const res = Final.setMany(items);
    if(!res.ok) return res;
  }
  return {ok:true, put:items.length};
}

/* ---- 設定 ---- */
function apiSaveRule(r){
  const bad = teacherOnly_(); if(bad) return bad;
  const p = {};
  if(r.released !== undefined)        p[RELEASE_FROM + "解放"] = !!r.released;
  if(r.showGrowth !== undefined)      p["成長バッジ"] = !!r.showGrowth;
  if(r.showReflection !== undefined)  p["ふりかえり"] = !!r.showReflection;
  if(r.showLessonTitle !== undefined) p["授業見出し"] = !!r.showLessonTitle;
  if(r.aFrom) p["A下限"]   = r.aFrom;
  if(r.cTo)   p["C上限"]   = r.cTo;
  if(r.stat){
    if(STAT_NAMES.indexOf(String(r.stat)) < 0) return {ok:false, why:"代表値の名前が不正です"};
    p["代表値"] = String(r.stat);
  }
  if(r.late)  p["後半の範囲"] = r.late;
  if(r.lock)  p["ロック時刻"] = r.lock;
  if(r.open)  p["開室時刻"]  = r.open;
  configSet(p);
  return {ok:true, rule: Config.rule(), lock: Config.lockTime(),
          open: Config.openTime(), released: Config.released(), features: Config.features()};
}

function apiSaveUnits(subject, units){
  const bad = teacherOnly_(); if(bad) return bad;
  masterSaveUnits(subject, units);
  return {ok:true, units: Master.subject(subject).units};
}

function apiSaveSubject(name, total, open, from){
  const bad = teacherOnly_(); if(bad) return bad;
  if(!name) return {ok:false, why:"教科名が空です"};
  masterSaveSubject(String(name).trim(), Number(total) || 0, !!open, Number(from) || 1);
  return {ok:true, subjects: Master.load().subjects};
}

function apiDiagnose(){
  const bad = teacherOnly_(); if(bad) return bad;
  return {ok:true, lines: diagnoseLines()};
}

/* 教師が児童の画面を見る。名簿から誰の分かを選べる。
   返す形は apiRead の教師分岐と同じにして、画面側で分けない。 */
function apiReadAs(subject, studentId){
  const bad = teacherOnly_(); if(bad) return bad;
  const at  = new Date();
  const target = viewedStudent_(studentId);
  if(!target) return {ok:false, why:"その児童は名簿にいません"};
  const subj = Master.subject(subject);
  if(!subj) return {ok:false, why:"その教科はありません"};

  const rows = Store.read(subject, studentId, at);
  const unlocks = Meta.activeUnlocks(at);
  const unlockedUnits = subj.units.filter(u => !!unlocks.units[subject + "|" + u.name]).map(u => u.name);
  const feat = Config.features();
  return {
    ok: true, subject: subject,
    viewing: target,
    total: subj.total,
    units: Aggregate.unitsForStudent(subject, studentId, rows),
    rows: rows,
    features: feat,
    lessonTitles: feat.lessonTitle ? Meta.lessonTitles(subject) : {},
    unlocked: !!unlocks.students[String(studentId)],
    unlockedUnits: unlockedUnits,
    taught: Store.taughtUpTo(subject),
    toClose: Hours.minutesToClose(at),
    avg: teacherAvg_(subject),
    roster: rosterView_(),
    build: SERVER_BUILD
  };
}

/* ==================================================================
   拡張機能 API：ふりかえり・調整理由・授業見出し・一時ロック解除・
   見取りダッシュボード・個人カルテ。
================================================================== */

/* 単元末の「ひとことふりかえり」。児童本人または教師が保存する。 */
function apiSaveReflection(subject, unitName, text, studentId){
  const who = whoAmI();
  const at  = new Date();
  if(who.role === "unknown") return {ok:false, why:"だれか わかりません"};
  const isTeacher = who.role === "teacher";
  if(!isTeacher && Hours.isClosed(at)) return {ok:false, why:"いまは つかえません"};
  if(!isTeacher && !Config.showReflection()) return {ok:false, why:"ふりかえりは いま つかえません"};
  if(!isTeacher && !Master.isOpen(subject)) return {ok:false, why:"その教科はまだ見られません"};
  const subj = Master.subject(subject);
  if(!subj || !subj.units.some(u => u.name === unitName)) return {ok:false, why:"その単元はありません"};

  const sid = isTeacher ? String(studentId || "") : String(who.id);
  if(!sid) return {ok:false, why:"児童が指定されていません"};
  const clean = String(text || "").trim().slice(0, 200);
  return Meta.set("ふりかえり", subject, sid, unitName, clean);
}

/* 教師だけ。採用値・評定の調整理由メモを保存する。 */
function apiSaveReason(subject, studentId, kind, target, text){
  const bad = teacherOnly_(); if(bad) return bad;
  const k = (kind === "学期" ? "学期:" : "単元:") + String(target);
  const clean = String(text || "").trim().slice(0, 200);
  return Meta.set("調整理由", subject, String(studentId), k, clean);
}

/* 教師だけ。授業No.の短い見出し（めあて・ページ等）を保存する。 */
function apiSaveLessonTitle(subject, no, text){
  const bad = teacherOnly_(); if(bad) return bad;
  const subj = Master.subject(subject);
  const n = Number(no);
  if(!subj || !n || n < subj.from || n > subj.to) return {ok:false, why:"その授業はありません"};
  const clean = String(text || "").trim().slice(0, 60);
  return Meta.set("授業見出し", subject, "", String(n), clean);
}

/* 教師だけ。一時ロック解除（補完タイム）。mode = "student" | "unit"。有効期限は当日23:59:59。 */
function apiSetUnlock(mode, subject, target, on){
  const bad = teacherOnly_(); if(bad) return bad;
  let until = "";
  if(on){
    const d = new Date();
    d.setHours(23, 59, 59, 999);
    until = d.toISOString();
  }
  if(mode === "student"){
    return Meta.set("解除", "", String(target), "児童", until);
  }
  if(mode === "unit"){
    return Meta.set("解除", String(subject), "", "単元:" + String(target), until);
  }
  return {ok:false, why:"解除の対象が不明です"};
}

/* 教師だけ。「今週の気づき（全教科横断）」＋「選択教科の直近10時間未転写マトリクス」。 */
function apiDashboard(subject){
  const bad = teacherOnly_(); if(bad) return bad;
  const allSubj = Master.load().subjects;
  const names   = Object.keys(allSubj);
  const roster  = Roster.all();

  const missing = [];   // 直近3時間連続未転写
  const drops   = [];   // 急落または直近C・D連続
  const rises   = [];   // 伸びた子・自己ベスト・Z帯以上

  let matrix = null;
  const taughtOf = Store.taughtAll(names);
  const activeNames = names.filter(sn => taughtOf[sn] >= allSubj[sn].from);
  const bySubj = Store.readAllMany(activeNames);

  activeNames.forEach(sn => {
    const subj = allSubj[sn];
    const taught = taughtOf[sn];
    const by = bySubj[sn] || {};

    /* 未転写マトリクス（選択教科の直近10時間） */
    if(sn === subject){
      const mFrom = Math.max(subj.from, taught - 9);
      const nos = [];
      for(let no = mFrom; no <= taught; no++) nos.push(no);
      const mRows = roster.map(st => {
        const rec = by[st.id] || {};
        const vals = nos.map(no => rec[no] || null);
        const empty = vals.filter(v => !v).length;
        return {id: st.id, no: st.no, name: st.name, vals: vals, empty: empty};
      });
      matrix = {subject: sn, nos: nos, rows: mRows, titles: Meta.lessonTitles(sn)};
    }

    /* 各児童の気づき抽出 */
    const checkFrom = Math.max(subj.from, taught - 2);
    const checkLen  = taught - checkFrom + 1;

    roster.forEach(st => {
      const rec = by[st.id] || {};
      if(checkLen >= 3){
        let emptyStreak = 0;
        for(let no = checkFrom; no <= taught; no++){
          if(!rec[no]) emptyStreak++;
        }
        if(emptyStreak === checkLen){
          missing.push({id: st.id, name: st.name, subject: sn,
            detail: "No." + checkFrom + "〜" + taught + " 連続未入力"});
        }
      }

      /* 記号の時系列（休・/ を除く） */
      const scored = [];
      for(let no = subj.from; no <= taught; no++){
        const sym = rec[no];
        if(sym && !isMark(sym)){
          const v = valueOfSym(sym);
          if(v != null) scored.push({no: no, sym: sym, v: v});
        }
      }
      if(!scored.length) return;
      const recent = scored.slice(-3);
      const prev   = scored.slice(0, -recent.length);
      const cdCnt  = recent.filter(x => baseOf(x.v) === "C" || baseOf(x.v) === "D").length;
      const recentAvg = Aggregate.meanVal(recent.map(x => x.v));
      const prevAvg   = prev.length >= 2 ? Aggregate.meanVal(prev.map(x => x.v)) : null;

      if(cdCnt >= 2){
        drops.push({id: st.id, name: st.name, subject: sn,
          detail: "直近3回に C・D が " + cdCnt + "回（" + recent.map(x => x.sym).join("→") + "）"});
      }else if(prevAvg != null && (prevAvg - recentAvg) >= 2.0){
        drops.push({id: st.id, name: st.name, subject: sn,
          detail: "以前より " + Math.round(prevAvg - recentAvg) + "段低下（" + recent.map(x => x.sym).join("→") + "）"});
      }

      const prevMax = prev.length ? Math.max.apply(null, prev.map(x => x.v)) : null;
      const recMax  = Math.max.apply(null, recent.map(x => x.v));
      const recTop  = recent.filter(x => isTopVal(x.v));
      if(prevMax != null && recMax > prevMax){
        rises.push({id: st.id, name: st.name, subject: sn,
          detail: "自己ベスト更新 " + symbolOf(recMax) + "（No." + recent.filter(x => x.v === recMax).pop().no + "）"});
      }else if(prevAvg != null && (recentAvg - prevAvg) >= 2.0){
        rises.push({id: st.id, name: st.name, subject: sn,
          detail: "以前より +" + Math.round(recentAvg - prevAvg) + "段アップ（" + recent.map(x => x.sym).join("→") + "）"});
      }else if(recTop.length){
        const lastTop = recTop[recTop.length - 1];
        rises.push({id: st.id, name: st.name, subject: sn,
          detail: lastTop.sym + " 到達（No." + lastTop.no + "）"});
      }
    });
  });

  return {
    ok: true,
    missing: missing,
    drops: drops,
    rises: rises,
    matrix: matrix,
    unlockedStudents: Meta.activeUnlocks(new Date()).students
  };
}

/* 教師だけ。児童1人の「全教科カルテ」（個人面談・通知表所見用）。 */
function apiStudentCarte(studentId){
  const bad = teacherOnly_(); if(bad) return bad;
  const st = viewedStudent_(studentId);
  if(!st) return {ok:false, why:"その児童は名簿にいません"};

  const allSubj = Master.load().subjects;
  const names   = Object.keys(allSubj);
  const R       = Config.rule();
  const at      = new Date();
  const taughtOf = Store.taughtAll(names);
  const recOfSubj = Store.recOfMany(names, st.id);

  const subjects = names.map(sn => {
    const subj   = allSubj[sn];
    const rec    = recOfSubj[sn] || {};
    const taught = taughtOf[sn];
    const refls  = Meta.reflectionsFor(sn, st.id);
    const unitReasons = Meta.reasonsFor(sn, "単元:");
    const termReasons = Meta.reasonsFor(sn, "学期:");

    let enteredTaught = 0, totalTaught = 0;
    const trend = [];
    for(let no = subj.from; no <= subj.to; no++){
      const sym = rec[no];
      if(no <= taught){
        totalTaught++;
        if(sym) enteredTaught++;
      }
      if(sym && !isMark(sym)){
        const v = valueOfSym(sym);
        if(v != null) trend.push({no: no, sym: sym, v: v});
      }
    }

    const units = subj.units.map(u => {
      const s = Aggregate.summarize(rec, u, R);
      const fin = meetsRate_(s) ? Final.unitValue(sn, st.id, u.name) : null;
      return {
        name: u.name, term: u.term, from: u.from, to: u.to,
        n: s.n, total: s.total, off: s.off, skip: s.skip,
        prov: s.provSym, final: fin,
        c: s.c, d: s.d, top: s.top,
        reflection: refls[u.name] || "",
        reason: unitReasons[st.id + "|単元:" + u.name] || ""
      };
    });

    const termRanks = [1, 2, 3, 0].map(tm => {
      const us = tm ? subj.units.filter(u => u.term === tm) : subj.units;
      const per = us.map(u => {
        const s = Aggregate.summarize(rec, u, R);
        if(!meetsRate_(s)) return null;
        return Aggregate.settledValue(s, Final.unitValue(sn, st.id, u.name), R);
      });
      const tv = Aggregate.termValue(per, R);
      return {
        term: tm,
        rank: Final.termRank(sn, st.id, tm) || tv.rank || null,
        fixed: !!Final.termRank(sn, st.id, tm),
        reason: termReasons[st.id + "|学期:" + tm] || ""
      };
    });

    return {
      name: sn, open: subj.open, taught: taught,
      enteredTaught: enteredTaught, totalTaught: totalTaught,
      units: units, termRanks: termRanks, trend: trend
    };
  });

  return {
    ok: true,
    student: st,
    className: Config.className(),
    year: Config.year(),
    unlocked: Meta.isStudentUnlocked(st.id, at),
    subjects: subjects
  };
}

/* ==================== Export.gs ==================== */
/* ==================================================================
   Export.gs — 通知表に写すための表をシートに書き出す。

   記録は縦持ちが正本。人が読む表はここで作る。作り直すたびに
   同じ名前のシートを消して入れ直すので、手で直した内容は残らない。
================================================================== */

/* 教科 × 学期。児童 × 単元の採用値と、期末評定を1枚にする。 */
function exportTerm(subject, term){
  const who = whoAmI();
  if(who.role !== "teacher") return {ok:false, why:"先生だけです"};

  const subj = Master.subject(subject);
  if(!subj) return {ok:false, why:"その教科はありません"};
  const units = term ? subj.units.filter(u => u.term === term) : subj.units;
  const R     = Config.rule();
  const all   = Store.readAll(subject);

  const name = "出力_" + subject + "_" + (term ? term + "学期" : "学年末");
  const ss   = SpreadsheetApp.getActive();
  const old  = ss.getSheetByName(name);
  if(old) ss.deleteSheet(old);
  const sh = ss.insertSheet(name);

  const head = ["出席番号", "児童"].concat(units.map(u => u.name))
             .concat(["まとめ", "仮評定", "採用評定", "入力", "休", "/", "C回数", "D回数"]);
  const rows = [head];

  Roster.all().forEach(st => {
    const per = [], vals = [], counts = {n:0, total:0, off:0, skip:0, c:0, d:0};
    units.forEach(u => {
      const s = Aggregate.summarize(all[st.id] || {}, u, R);
      counts.n += s.n; counts.total += s.total; counts.off += s.off;
      counts.skip += s.skip; counts.c += s.c; counts.d += s.d;
      const f = meetsRate_(s) ? Final.unitValue(subject, st.id, u.name) : null;
      per.push(meetsRate_(s) ? (f || s.provSym || "-") : "-");
      if(meetsRate_(s)) vals.push(Aggregate.settledValue(s, f, R));
    });
    const t = Aggregate.termValue(vals, R);
    rows.push([st.no, st.name].concat(per).concat([
      t.v ? symbolOf(t.v) : "", t.rank || "",
      Final.termRank(subject, st.id, term) || "",
      counts.n + "/" + counts.total, counts.off, counts.skip, counts.c, counts.d
    ]));
  });

  /* 末尾に、どの式で出したかを残す。あとから見て再現できるようにする。 */
  rows.push([]);
  rows.push(["集計の式", ruleText_(R)]);
  rows.push(["書き出し", Utilities.formatDate(new Date(),
    Session.getScriptTimeZone(), "yyyy-MM-dd HH:mm")]);

  sh.getRange(1, 1, rows.length, head.length).setValues(
    rows.map(r => { const a = r.slice(); while(a.length < head.length) a.push(""); return a; }));
  sh.getRange(1, 1, 1, head.length).setFontWeight("bold").setBackground("#EFEDE8");
  sh.setFrozenRows(1);
  sh.setFrozenColumns(2);
  sh.autoResizeColumns(1, head.length);

  return {ok:true, sheet:name, rows:Roster.all().length};
}

function apiExportTerm(subject, term){ return exportTerm(subject, term); }

/* 全教科横断の学級評定マトリクスを1枚のシートへ書き出す。 */
function exportAllSubjects(term){
  const who = whoAmI();
  if(who.role !== "teacher") return {ok:false, why:"先生だけです"};

  const allSubj = Master.load().subjects;
  const names   = Object.keys(allSubj);
  if(!names.length) return {ok:false, why:"教科がありません"};

  const R = Config.rule();
  const roster = Roster.all();
  const bySubj = {};
  names.forEach(n => { bySubj[n] = Store.readAll(n, true); });

  const sheetName = "出力_全教科_" + (term ? term + "学期" : "学年末");
  const ss = SpreadsheetApp.getActive();
  const old = ss.getSheetByName(sheetName);
  if(old) ss.deleteSheet(old);
  const sh = ss.insertSheet(sheetName);

  const head = ["出席番号", "児童"].concat(names);
  const rows = [head];

  roster.forEach(st => {
    const line = [st.no, st.name];
    names.forEach(n => {
      const subj = allSubj[n];
      const units = term ? subj.units.filter(u => u.term === term) : subj.units;
      const per = units.map(u => {
        const s = Aggregate.summarize((bySubj[n] || {})[st.id] || {}, u, R);
        if(!meetsRate_(s)) return null;
        return Aggregate.settledValue(s, Final.unitValue(n, st.id, u.name), R);
      });
      const t = Aggregate.termValue(per, R);
      const chosen = Final.termRank(n, st.id, term) || t.rank || "";
      line.push(chosen);
    });
    rows.push(line);
  });

  rows.push([]);
  rows.push(["集計の式", ruleText_(R)]);
  rows.push(["書き出し", Utilities.formatDate(new Date(),
    Session.getScriptTimeZone(), "yyyy-MM-dd HH:mm")]);

  sh.getRange(1, 1, rows.length, head.length).setValues(
    rows.map(r => { const a = r.slice(); while(a.length < head.length) a.push(""); return a; }));
  sh.getRange(1, 1, 1, head.length).setFontWeight("bold").setBackground("#EFEDE8");
  sh.setFrozenRows(1);
  sh.setFrozenColumns(2);
  sh.autoResizeColumns(1, head.length);

  return {ok:true, sheet:sheetName, rows:roster.length, subjects:names.length};
}

function apiExportAllSubjects(term){ return exportAllSubjects(term); }

/* スプレッドシートのメニューから直接使えるようにする。 */
function onOpen(){
  SpreadsheetApp.getUi().createMenu("ノート評価")
    .addItem("いまの状態を見る（diagnose）", "diagnose")
    .addItem("シートを作る（setup）", "setupSheets")
    .addItem("キャッシュを消す", "clearAllCache")
    .addItem("期末評定の使われ方を見る（操作記録）", "showUsage")
    .addSeparator()
    .addItem("上端の記号を置き換える（1回だけ）", "migrateSymbols")
    .addSeparator()
    .addItem("年度を保存して進める", "menuArchiveYear")
    .addItem("前年度の個人情報を消す", "menuErasePersonalInfo")
    .addToUi();
}

/* ==================== Code.gs ==================== */
/* ==================================================================
   Code.gs — doGet・ルーティング・役割の判定。

   デプロイは「自分（教師）として実行」「同じ組織内の全員がアクセス」。
   「アクセスしているユーザーとして実行」にしてはいけない。児童の権限で
   シートに書くことになり、児童全員に編集権限が渡る。
================================================================== */

/* タブのアイコン。画像は homeroom-tools の shared/icons/favicon/（版を固定して jsDelivr から）。付けられなくても画面は開く */
var TAB_ICON = "https://cdn.jsdelivr.net/gh/sankisuguya-create/homeroom-tools@1eeb8483a623e39382c51de29987995696fc1e3a/shared/icons/favicon/note.png";
function withIcon_(out) {
  try { out.setFaviconUrl(TAB_ICON); } catch (e) { /* アイコンが無いだけ */ }
  return out;
}

function doGet(e){
  const who  = whoAmI();
  const page = (e && e.parameter && e.parameter.p) || "";

  /* 画面は URL で振り分けるが、リンクを出さないのは誘導であって権限ではない。
     飛んだ先でも役割をメールから判定し直し、Api.gs 側でも毎回引き直す。 */
  let file = "student";
  if(page === "hello")   file = "hello";                              // 置いたときの確認用
  if(page === "teacher") file = (who.role === "teacher") ? "teacher" : "student";
  if(who.role === "unknown") file = "hello";                          // 誰か分からない人には理由を出す

  const t = HtmlService.createTemplateFromFile(file);
  t.boot = JSON.stringify(bootData(who));
  /* 初回表示データを HTML に埋め込み、起動時の 2 往復を 1 往復に短縮する。 */
  let initPayload = null;
  try{
    if(file === "student") initPayload = apiBoot();
    else if(file === "teacher") initPayload = apiTeacherBoot();
  }catch(err){ initPayload = null; }
  t.initData = initPayload ? JSON.stringify(initPayload).replace(/</g, "\\u003c") : "null";
  return withIcon_(t.evaluate()
    .setTitle("ノート評価")
    .addMetaTag("viewport", "width=device-width, initial-scale=1")
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL));
}

/* HTML から別ファイルを差し込む。scale.html をクライアントへ渡すのに使う。 */
function include(name){
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

/* 貼り付け一式の版。build.py が dist を作るとき、一式の内容ハッシュで
   上書きする。手貼りで Code.gs と html が違う版で混在したときに、
   画面側（PAGE_BUILD）と照合して警告を出すための値。
   サーバと画面は別スコープなので名前を分ける（preview.js は1スコープに
   読むので、同名だと宣言が衝突する）。 */
const SERVER_BUILD = "BUILD_ef0ea56f7d62";

/* ------------------------------------------------------------------
   役割の判定。ここが Step 3 の山場。
   同一 Workspace ドメイン内なら、「自分として実行」でも
   Session.getActiveUser().getEmail() で誰が開いているかは取れる。
------------------------------------------------------------------ */
function whoAmI(){
  let email = "";
  try { email = (Session.getActiveUser().getEmail() || "").trim().toLowerCase(); }
  catch(err){ email = ""; }

  if(!email) return {role: "unknown", email: "", reason: "メールが取れない"};

  if(Config.teacherEmails().indexOf(email) >= 0){
    return {role: "teacher", email: email, name: "先生"};
  }
  const s = Roster.byEmail(email);
  if(s) return {role: "student", email: email, id: s.id, no: s.no, name: s.name};

  return {role: "unknown", email: email, reason: "名簿にも教師メールにも無い"};
}

/* 画面が最初に受け取るもの。ここでは Step 3 の確認に要る分だけ。 */
function bootData(who){
  const w = who || whoAmI();
  const isTeacher = w.role === "teacher";
  return {
    who:      w,
    className: Config.className(),
    year:     Config.year(),
    lockTime: Config.lockTime(),
    openTime: Config.openTime(),
    hours:    Hours.label(),
    closed:   Hours.isClosedFor(w),        // 児童は時間外だと true
    toClose:  Hours.minutesToClose(),
    subjects: (w.role === "unknown") ? [] : Master.subjectNames(isTeacher),
    boundary: Lock.lastBoundary().toISOString(),
    build:    SERVER_BUILD
  };
}

/* 設定やマスタを直したあとに1回呼ぶ。5分待たずに反映される。 */
function clearAllCache(){
  Config.clearCache(); Roster.clearCache(); Master.clearCache(); Meta.clearCache(); Final.clearCache(); dropKept_("diag_ok");
  /* 記録は教科ごとに置いてあるので、全教科ぶん捨てる。
     教師がシートを手で直したときは、これを実行する。 */
  Object.keys(Master.load().subjects).forEach(n => Store.dropCache(n));
}

/* ==================== Setup.gs ==================== */
/* ==================================================================
   Setup.gs — Step 1。シートを作る。
   エディタから setupSheets() を1回実行する。
   すでにあるシートには触らない（作り直しではなく足すだけ）。
================================================================== */

/* 見出し行。ここが仕様との接点なので、列名は spec.md と同じにする。
   「開始No」は空なら 1 として扱う（Master.gs）。既存のシートに
   この列が無くても、そのまま動く（見出しは無くても列Dは読み書きできる）。 */
const SETUP_SHEETS = {   /* GAS は全ファイルが1スコープ。総称的な名前は置かない */
  "設定":     ["キー", "値"],
  "教科マスタ": ["教科", "時数", "公開", "開始No"],
  "名簿":     ["児童ID", "出席番号", "氏名", "メール"],
  "単元マスタ": ["教科", "単元名", "開始No", "終了No", "色", "学期", "評価公開"],
  "記録":     ["教科", "児童ID", "No", "記号", "保存時刻", "更新者"],
  "確定":     ["教科", "児童ID", "種別", "対象", "値", "確定時刻"]
};

/* 設定シートの初期値。spec.md の凍結内容がそのまま入っている。
   開室時刻〜ロック時刻が、児童が使える時間。終わりはロック時刻と同じ値を使う。 */
const DEFAULTS = [
  ["学級",        "3年3組"],
  ["年度",        2026],
  ["開室時刻",    "8:00"],
  ["ロック時刻",  "16:00"],
  ["A下限",       "A+"],
  ["C上限",       "C+"],
  ["代表値",      "後半の中央値"],
  ["後半の範囲",  3],
  ["Y解放",       false],
  ["Dを含める",   true],
  ["Cを含める",   true],
  ["教師メール",  ""]
];

/* ==================================================================
   結果の見せ方。

   SpreadsheetApp.getUi() は、UI のある文脈からしか呼べない。
   スクリプトエディタをスプレッドシートから開かずに直接開いたときや、
   トリガから走ったときは「Cannot call SpreadsheetApp.getUi() from this
   context.」で落ちる。**処理が終わったあとの表示で落ちるので、
   仕事は済んでいるのに失敗したように見える。**

   そこで、まず必ず実行ログに出す。ダイアログは出せるときだけ出す。
================================================================== */
function tell_(title, lines){
  const text = title + "\n\n" + lines.join("\n");
  Logger.log(text);                       // 実行ログには必ず残る
  try { SpreadsheetApp.getUi().alert(text); } catch(e) { /* UI が無い文脈 */ }
  return lines;
}

function setupSheets(){
  const ss = SpreadsheetApp.getActive();
  const made = [];

  /* スプレッドシートのタイムゾーンをスクリプトに合わせる。
     ずれていると、シートが時刻型に変えた値を読んだときに別の時刻になる。 */
  const tz = Session.getScriptTimeZone();
  if(ss.getSpreadsheetTimeZone() !== tz){
    ss.setSpreadsheetTimeZone(tz);
    made.push("タイムゾーンを " + tz + " に合わせた");
  }

  Object.keys(SETUP_SHEETS).forEach(name => {
    let sh = ss.getSheetByName(name);
    if(sh){ return; }                       // あるものには触らない
    sh = ss.insertSheet(name);
    const head = SETUP_SHEETS[name];
    sh.getRange(1, 1, 1, head.length).setValues([head])
      .setFontWeight("bold").setBackground("#EFEDE8");
    sh.setFrozenRows(1);
    sh.autoResizeColumns(1, head.length);
    made.push(name);
  });

  /* 設定シートが空なら既定値を入れる。 */
  const cfg = ss.getSheetByName("設定");
  if(cfg.getLastRow() <= 1){
    cfg.getRange(2, 1, DEFAULTS.length, 2).setValues(DEFAULTS);
    made.push("設定（既定値）");
  }

  /* 記録は行が増えるので、書き込みが速いよう列の書式だけ先に決めておく。 */
  const rec = ss.getSheetByName("記録");
  rec.getRange("E:E").setNumberFormat("yyyy-mm-dd HH:mm:ss");

  return tell_("シートの用意",
    made.length ? made : ["すべて揃っている。何もしなかった。"]);
}

/* 名簿・マスタが埋まっているかを見る。Step 1 の検算。 */
function checkSheets(){
  const ss = SpreadsheetApp.getActive();
  const msg = [];
  Object.keys(SETUP_SHEETS).forEach(name => {
    const sh = ss.getSheetByName(name);
    if(!sh){ msg.push("× " + name + " が無い"); return; }
    const n = Math.max(0, sh.getLastRow() - 1);
    msg.push((n ? "○ " : "△ ") + name + "  " + n + "行");
  });
  const teachers = Config.teacherEmails();
  msg.push(teachers.length ? "○ 教師メール " + teachers.length + "件"
                           : "× 教師メールが空。設定シートに自分のメールを入れる");
  return tell_("シートの状態", msg);
}

/* ==================================================================
   diagnose() — 児童の画面に何が出るか、出ないなら何が足りないかを見る。
   エディタから実行する。児童アカウントで開く前にこれで潰しておく。
================================================================== */
function diagnoseLines(useCache){
  const out = [];
  const ss  = SpreadsheetApp.getActive();

  /* 1. シート。存在だけでなく、見出し行が SETUP_SHEETS と合うかも見る。
     教師画面の起動（useCache=true）では問題が無い時だけ6時間覚え、毎回6シートを読みに行かない。
     エディタからの diagnose() はいつも実物を見る。
     「開始No」だけは末尾が無くても動く設計（列Dを位置で読む）なので、
     教科マスタのその1列の欠落は △ 情報行に留める。 */
  const checkHeaders = () => {
    const errs = [];
    Object.keys(SETUP_SHEETS).forEach(n => {
      const sh = ss.getSheetByName(n);
      if(!sh){ errs.push("× シート「" + n + "」が無い。setupSheets を実行する"); return; }
      const want = SETUP_SHEETS[n];
      const head = sh.getRange(1, 1, 1, want.length).getValues()[0]
                     .map(x => String(x).trim());
      const missing = want.filter((h, i) => head[i] !== h);
      if(missing.length){
        const tolerated = n === "教科マスタ" && missing.length === 1
                          && missing[0] === "開始No" && !head[3];
        errs.push((tolerated ? "△ " : "× ") + "「" + n + "」の見出しが違う（"
               + missing.join("、") + " が無いか別名。いま: " + head.join(" / ") + "）"
               + (tolerated ? "。無くても列Dを位置で読むので動く" : ""));
      }
    });
    if(!errs.length){ try{ cache_().put("diag_ok", "1", 21600); }catch(e){} return 1; }
    return errs;
  };
  const headCheck = useCache ? kept_("diag_ok", checkHeaders) : checkHeaders();
  if(Array.isArray(headCheck)) headCheck.forEach(line => out.push(line));

  /* 2. 教師メール */
  const te = Config.teacherEmails();
  out.push(te.length ? "○ 教師メール " + te.length + "件（" + te.join("、") + "）"
                     : "× 教師メールが空。設定シートに自分のメールを入れる");

  /* 3. 名簿 */
  const roster = Roster.all();
  const noMail = roster.filter(s => !s.email).length;
  out.push(roster.length ? "○ 名簿 " + roster.length + "人" : "× 名簿が空。児童を入れる");
  if(noMail) out.push("× 名簿のうち " + noMail + "人にメールが無い。その児童は使えない");

  /* 4. 教科マスタ ← ここが空だと児童の画面が真っ白になる */
  const subj = Master.load().subjects;
  const names = Object.keys(subj);
  if(!names.length){
    out.push("× 教科マスタが空。ここが空だと児童の画面に何も出ない。"
           + "『教科 / 時数 / 公開』を入れる（公開は TRUE で児童に見える）");
  }else{
    const open = names.filter(n => subj[n].open);
    out.push("○ 教科 " + names.length + "件（" + names.join("、") + "）");
    out.push(open.length ? "○ 児童に見える教科 " + open.length + "件（" + open.join("、") + "）"
                         : "× 公開が TRUE の教科が無い。児童の画面には何も出ない");
  }

  /* 5. 単元マスタ */
  names.forEach(n => {
    const s = subj[n];
    if(!s.total) out.push("× 「" + n + "」の時数が 0。教科マスタに入れる");
    if(s.from !== 1) out.push("○ 「" + n + "」は No." + s.from + " から始まる（No." + s.to + " まで）");
    if(!s.units.length){ out.push("× 「" + n + "」に単元が無い"); return; }

    const covered = {};
    s.units.forEach(u => { for(let i = u.from; i <= u.to; i++) covered[i] = 1; });
    const miss = [];
    for(let i = s.from; i <= s.to; i++) if(!covered[i]) miss.push(i);
    if(miss.length) out.push("△ 「" + n + "」でどの単元にも入らない授業が "
                           + miss.length + "件（No." + miss[0] + " など）");
  });

  /* 5.5 上端の解放 */
  out.push((Config.released() ? "○ " : "△ ") + RELEASE_FROM + " 以上（"
         + LEVELS.filter(isReleaseSym).join("・") + "）は児童に"
         + (Config.released() ? "出している" : "出していない")
         + "。設定シートの「" + RELEASE_FROM + "解放」で変える");

  /* 5.6 評定の線。ここが壊れていると rankOf が null を返して評定が出ない
     （かつては全員が A になった）。A下限・C上限は記号で入れる。 */
  const R = Config.rule();
  const aBad = R.aFrom == null, cBad = R.cTo == null;
  out.push((aBad || cBad ? "× " : "○ ")
    + "評定の線 A ≧ " + (aBad ? "？「A下限」が不正（" + Config.get("A下限") + "）" : symbolOf(R.aFrom))
    + " / C ≦ " + (cBad ? "？「C上限」が不正（" + Config.get("C上限") + "）" : symbolOf(R.cTo))
    + ((aBad || cBad) ? "。設定シートの値を記号（例: A+・C+）に直す" : ""));

  /* 5.7 タイムゾーン */
  const tz = Session.getScriptTimeZone();
  const stz = SpreadsheetApp.getActive().getSpreadsheetTimeZone();
  out.push((stz === tz ? "○ " : "× ") + "タイムゾーン スクリプト " + tz + " / シート " + stz
         + (stz === tz ? "" : "。ずれていると時刻の設定が別の時刻になる。setupSheets で合う"));

  /* 6. 時間 */
  const a = Config.openTime(), b = Config.lockTime();
  const p = x => String(x).padStart(2, "0");
  out.push("○ 児童が使える時間 " + p(a.h) + ":" + p(a.m) + "〜" + p(b.h) + ":" + p(b.m)
         + "（いま " + (Hours.isClosed() ? "閉室中" : "開室中") + "）");

  return out;
}

/* エディタから実行する用。中身は diagnoseLines と同じ。 */
function diagnose(){
  return tell_("児童の画面がどうなるか", diagnoseLines());
}

/* ==================================================================
   migrateSymbols() — 古い記号を今の並びに置き換える。

   置換表は scale.js の SYM_MIGRATION が正本。今の表は
   D 系 → D、C− → C、C++ → C+（D・C を畳んだぶん）と、
   前の版の名残（Z− → Z、Z++ → Y+）を含む。

   **畳み込みでは内部値が動く**（B− が 9 → 4）。記号で保存しているので
   記録は壊れないが、しきい値との関係が変わるので、実行したあとに
   設定シートの「A下限」「C上限」を確かめること。
   置換先の記号は表のキーに無いので、**何度実行しても同じ結果になる**
   （2回目は当たる行が無いだけ）。
================================================================== */
function migrateSymbols(){
  const ss = SpreadsheetApp.getActive();
  const done = [];

  [["記録", 4], ["確定", 5]].forEach(([name, col])=>{
    const sh = ss.getSheetByName(name);
    if(!sh || sh.getLastRow() < 2) return;
    const n = sh.getLastRow() - 1;
    const v = sh.getRange(2, col, n, 1).getValues();
    let hit = 0;
    for(let i = 0; i < n; i++){
      const cur = String(v[i][0]);
      if(SYM_MIGRATION[cur] !== undefined){ v[i][0] = SYM_MIGRATION[cur]; hit++; }
    }
    if(hit){ sh.getRange(2, col, n, 1).setValues(v); }
    done.push(name + " " + hit + "件");
  });

  /* 記録のキャッシュは古い記号のまま残るので捨てる。 */
  clearAllCache();

  return tell_("記号を置き換えた", done.concat([
    "", "置換表（scale.js SYM_MIGRATION）: D−/D+/D++ → D、C− → C、C++ → C+、Z− → Z、Z++ → Y+",
    "D・C の畳み込みで内部の順位は動く。A下限・C上限を確かめる。",
    "", "※ 置換先は表のキーに無いので、何度実行しても同じ結果。"]));
}

/* ==================== Year.gs ==================== */
/* ==================================================================
   Year.gs — 年度替わり。年1回、スプレッドシートの「ノート評価」メニューから
   実行する（エディタから直接実行もできる）。

   理念（principles/roster-year-transition.md）に従い、2つの操作は分けてある。

   ・年度を保存する archiveYear() — 安全・冪等。
       名簿・記録・確定・メモを「<名前>_<年度>」に値で写し、「記録」「確定」
       「メモ」のデータ行を消して「年度」を1つ進める。現行の名簿シートは消さない
       （新しい名簿が入るまで児童が未登録になるので。新名簿は教師が
       準備できた時に書き換える）。

   ・個人情報を消す erasePersonalInfo(year, 確認語) — 破壊的・別操作。
       所有者だけが実行できる。確認語「<年度>年度の個人情報を消去」と
       一字一句同じ入力で確定する。
       名簿_<年度> の氏名→児童NNN・メール→<年度>-児童NNN、
       記録_<年度> の更新者→対応する仮メール（名簿に無いメールは
       <年度>-教師NNN）に置き換える。今年度は消せない。
       メモ_<年度> のふりかえり（児童の自由記述）と調整理由（教師の
       自由記述）は本文を「（消去）」に置き換える。確定シートには
       氏名・メールの列がない（消すものが無い）。
================================================================== */

/* 個人情報があるシートと列（docs/spec.md の年度運用節と対になる一覧。
   列を足したらここと docs を一緒に直す）。
     名簿 / 名簿_<年度>      : 氏名(3列目), メール(4列目)
     記録 / 記録_<年度>      : 更新者(6列目) — 教師の貫通書き込みで入る
     メモ / メモ_<年度>      : 値(5列目) — 種別が ふりかえり・調整理由 の行は自由記述
     設定                    : 教師メール — 運用中の値。消去の対象外だが個人情報
     消しても残るもの        : スプレッドシートの版履歴、自由記述、設定の名前的情報 */
const YEAR_TARGETS = ["名簿", "記録", "確定", "メモ"];
/* 写すだけで、今年度の分はそのまま使い続けるシート。過年度を見る時に、その年度の単元・評定の式で出すため。
   校務盤（apps/homeroom-hub/src/server/roster.gs）も、年度替わりに同じ写しを作る。変えたら両方を直す */
const YEAR_KEEP = ["教科マスタ", "単元マスタ", "設定"];
/* メモは初めて使ったときに作られるので、無くて当たり前。無くても警告しない。 */
const YEAR_OPTIONAL = {"メモ": true};
/* メモのうち、自由記述（個人を指す語が入りうる）を持つ種別。 */
const MEMO_FREE_KINDS = {"ふりかえり": true, "調整理由": true};
const ERASE_MAP_SHEET = "消去_対応表";
const MEMO_WIPED = "（消去）";          /* 中断再開のための仮名対応表 */

function yearPad_(n){ return String(n).padStart(3, "0"); }
function anonMail_(y, n){ return y + "-児童" + yearPad_(n); }
function anonName_(n){ return "児童" + yearPad_(n); }
function anonStaff_(y, n){ return y + "-教師" + yearPad_(n); }

/* 実行ログ。日時・年度・実行者（役割）・件数だけを書く。個人情報は入れない。
   シートが無ければ作る。 */
function yearLog_(op, year, detail){
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName("運用ログ");
  if(!sh){
    sh = ss.insertSheet("運用ログ");
    sh.appendRow(["日時", "操作", "対象年度", "実行者", "内容"]);
  }
  sh.appendRow([new Date(), op, year, whoAmI().role === "teacher" ? "教師" : "その他", detail]);
}

/* ------------------------------------------------------------------
   年度の保存。値で写すので、写したあとに元が変わっても写しは残る。

   再実行・中断への備え:
     ・「最終保存年度」が今年度以上 — 切り替え済み。何もしない
     ・「最終保存年度」が今年度より2つ以上前、かつ前年度の名簿写し
       がある — 前回は年度を進めたあとで止まった。マーカーだけを
       追いつかせて終わり、今年度ぶんの保存は次の年度替わりにまかせる
     ・「最終保存日時」から 30日以内 — 二度押し・回復直後の再実行。
       年に1度の操作なので、保存の直後に来た実行は何もしない
       （記録の無い年度を本当に進めたいときは、日が経ってから実行する）
     ・同名の写しは作らない（空の写しは作りかけと見なして作り直す）

   複写と行消しのあいだに児童の保存が割り込むと、写しに入らない
   評価が消える。Store.write_ と同じスクリプトロックで囲い、
   割り込んだ書き込みには「こんでいます」を返させる。
------------------------------------------------------------------ */
function archiveYear(){
  const lock = LockService.getScriptLock();
  if(!lock.tryLock(30000)){
    return tell_("年度の保存",
      ["× いま記録の書き込みが重なっています。少し待ってからもう一度実行してください"]);
  }
  try{
    resetKept_();
    return archiveYear_();
  }finally{
    lock.releaseLock();
  }
}

function archiveYear_(){
  const ss   = SpreadsheetApp.getActive();
  const year = Config.year();
  const done = Number(Config.get("最終保存年度", 0)) || 0;
  const msg  = [];

  if(done >= year){
    return tell_("年度の保存", ["○ " + year + "年度の保存は済んでいます（何もしません）"]);
  }

  /* 前回が「年度を進めたあと・最終保存年度を書く前」で止まったとき。
     このまま複写に進むと、進んだ年度の記録まで写して年度をもう
     1つ進めてしまう。ここではマーカーだけを追いつかせて終わる。 */
  if(year - done >= 2 && ss.getSheetByName("名簿_" + (year - 1))){
    configSet({"最終保存年度": year - 1, "最終保存日時": new Date()});
    yearLog_("年度保存", year - 1, "中断していた前回ぶんの回復");
    return tell_("年度の保存",
      ["○ 前回の年度保存が途中で止まっていたので回復しました",
       "△ " + year + "年度の保存は、次の年度替わりに実行してください"]);
  }

  /* 年度の保存は1年に1回。保存の直後にもう一度押すと、記録の無い年度を
     もう1つ進めてしまう（二度押し・回復直後の再実行）ので断る。
     前の保存から日が経っていれば、記録の無い年度でも普通に進められる。 */
  const lastAt = Config.get("最終保存日時", null);
  if(done === year - 1 && lastAt
     && (new Date() - new Date(lastAt)) < 30 * 24 * 60 * 60 * 1000){
    return tell_("年度の保存",
      ["○ " + (year - 1) + "年度の保存は先ほど済んでいます（何もしません）",
       "△ 次の年度替わりにもう一度実行してください"]);
  }

  /* 値の写し。同名シートがあれば飛ばすので、途中で止まっても再実行できる。
     空の写しは「作りかけで止まった」と見なして消して作り直す。 */
  YEAR_TARGETS.concat(YEAR_KEEP).forEach(name => {
    const src = ss.getSheetByName(name), dn = name + "_" + year;
    if(!src){ if(!YEAR_OPTIONAL[name]) msg.push("△ 「" + name + "」が無い（飛ばす）"); return; }
    const dup = ss.getSheetByName(dn);
    if(dup){
      if(dup.getLastRow() > 0){ msg.push("○ 「" + dn + "」はもうある（飛ばす）"); return; }
      ss.deleteSheet(dup);
    }
    const v = src.getDataRange().getValues();
    if(name === "設定") v.forEach(r => { if(String(r[0]).trim() === "教師メール") r[1] = ""; });
    let sh = null;
    try{
      sh = ss.insertSheet(dn);
      ensureRows_(sh, v.length);                 /* 新しいシートの枠は1000行。記録は年度末に数千行ある */
      sh.getRange(1, 1, v.length, Math.max(1, v[0].length)).setValues(v);
    }catch(e){
      /* 空の写しを残すと、再実行が「もうある」と見なして元を消してしまう */
      if(sh) try{ ss.deleteSheet(sh); }catch(_){}
      throw e;
    }
    msg.push("○ 「" + dn + "」に " + (v.length - 1) + "行 写した");
  });

  /* 現行の記録・確定・メモは消す。名簿は消さない（理念§2）。
     appendRow で育ったシートは枠＝中身なので、2行目から最後までを消すと
     「固定されていない行をすべて削除」になって例外になる。deleteRowsSafe_ で消す。 */
  YEAR_TARGETS.slice(1).forEach(name => {
    const sh = ss.getSheetByName(name);
    if(!sh) return;
    const n = sh.getLastRow() - 1;
    if(n > 0) deleteRowsSafe_(sh, 2, n);
    msg.push("○ 「" + name + "」の今年度ぶん " + Math.max(0, n) + "行 を消した（写しに残る）");
  });

  /* 「児童に見せている」を新しい学級に持ち越さない（前の年度の分は写しに残る） */
  const unit = ss.getSheetByName("単元マスタ"), un = unit ? unit.getLastRow() - 1 : 0;
  if(un > 0){
    unit.getRange(2, 7, un, 1).setValues(Array.from({length: un}, () => [false]));
    try{ Master.clearCache(); }catch(e){}
  }

  /* 消した記録がキャッシュに残っていると、画面には前年の評価が
     キャッシュの寿命ぶん残り続ける。全教科ぶん捨てて、次の読み取りに
     作り直させる（名簿は消していないので Roster のキャッシュは残す）。 */
  try{ Master.subjectNames(true).forEach(name => Store.dropCache(name)); }catch(e){}
  try{ Meta.clearCache(); Final.clearCache(); dropKept_("diag_ok"); }catch(e){} /* 前年度のふりかえり・解除・確定を画面に残さない */

  msg.push("○ 年度を " + year + " → " + (year + 1) + " に進めた");
  msg.push("△ 名簿は前年のまま残っている。新しい児童の名簿に書き換えると新年度になる");

  configSet({"年度": year + 1});
  configSet({"最終保存年度": year, "最終保存日時": new Date()});
            /* この2行を最後に書く。止まったら再実行で追いつく */
  yearLog_("年度保存", year, msg.filter(m => m.slice(0, 1) === "○").join(" / "));
  return tell_("年度の保存", msg);
}

/* ------------------------------------------------------------------
   年度替わり（教師画面の「設定」から、このアプリだけで行う時）。
   archiveYear_ で控えを作って年度を進め、名簿を新しい学級に入れ替える。
   校務盤の noteTurn（apps/homeroom-hub/src/server/roster.gs）と同じ結果にする。
   名簿が最後なので、途中で止まっても、もう一度押せば続きから進む
   （年度は進んだが記録が1件も無い状態なので、名簿の入れ替えだけが残る）。
------------------------------------------------------------------ */
/* 貼った文から 番号・氏名・メール（あれば学年と組）を読む。氏名より前にある最後の数字が番号 */
function turnRead_(text){
  const out = [], seen = {}, cls = {}; let title = "";
  String(text || "").slice(0, 60000).split(/\r?\n/).forEach(line => {
    if(!line.trim()) return;
    let c = line.split("\t").map(x => x.normalize("NFKC").trim());
    if(c.length === 1){ const m = /^(\d{1,2})[\s.,:番]+([^@]+?)(?:\s+(\S+@\S+))?$/.exec(c[0]); if(m) c = [m[1], m[2], m[3] || ""]; }
    const at = c.findIndex(x => x && x.indexOf("@") < 0 && !/^\d+[年組番]?$/.test(x));
    const nums = c.slice(0, Math.max(0, at)).filter(x => /^\d{1,2}[年組番]?$/.test(x)).map(x => parseInt(x, 10));
    if(!nums.length){
      if(at >= 0 && !/番号|氏名|名前|アドレス|メール|学年|^\d+年\s*\d+組/.test(line.normalize("NFKC"))) throw new Error("番号の読めない行があります：" + c[at].slice(0, 20));
      return;
    }
    const no = nums[nums.length - 1], name = c[at].replace(/\s+/g, " ").replace(/^[=+\-@']+/, "").slice(0, 40);
    let mail = (c.filter(x => x.indexOf("@") > 0)[0] || "").toLowerCase();
    if(!/^[a-z0-9_][a-z0-9._+\-]*@[a-z0-9][a-z0-9.\-]*$/.test(mail)) mail = "";
    if(nums.length >= 3){ title = nums[nums.length - 3] + "年" + nums[nums.length - 2] + "組"; cls[title] = 1; }
    if(Object.keys(cls).length > 1) throw new Error("2つ以上の組が入っています。自分の組の分だけを貼ってください");
    if(no < 1 || !name) throw new Error("番号か氏名の読めない行があります");
    if(seen[no]) throw new Error(no + "番が2回あります");
    if(mail && seen[mail]) throw new Error("同じメールの児童が2人います（" + no + "番）");
    seen[no] = 1; if(mail) seen[mail] = 1;
    out.push({no: no, name: name, email: mail});
  });
  if(!out.length) throw new Error("児童が1人も読めませんでした。番号と氏名の列を貼ってください");
  if(out.length > 60) throw new Error("自分の組の分だけを貼ってください（60人まで）");
  return {rows: out.sort((a, b) => a.no - b.no), title: title};
}
function turnPlan_(x){
  const got = turnRead_(x.text), g = Number(x.grade), k = Number(x.cls);
  const title = got.title || (g >= 1 && g <= 6 && k >= 1 && k <= 20 ? g + "年" + k + "組" : "");
  if(!title) throw new Error("学年と組を入れてください");
  const ss = SpreadsheetApp.getActive(), now = Number(yearStart_(rosterDay_(new Date())).slice(0, 4));
  const year = Config.year(), rec = ss.getSheetByName("記録"), used = !!rec && rec.getLastRow() > 1;
  const p = {now: now, year: year, late: year > 0 && year < now, title: title, say: [], stop: ""};
  if(!p.late && used){ p.stop = "今年度の記録がもうあるので、名簿を入れ替えられません。児童の出入りは「転入・転出」で入れてください"; return p; }
  /* 前に作った控えと、いまの中身が違う時は、消さずに止める（archiveYear_ は、ある控えを飛ばして元を消すため） */
  if(p.late) YEAR_TARGETS.slice(1).forEach(n => {
    const a = ss.getSheetByName(n), b = ss.getSheetByName(n + "_" + year);
    if(a && b && a.getLastRow() > 1 && b.getLastRow() > 0
       && JSON.stringify(a.getDataRange().getValues()) !== JSON.stringify(b.getDataRange().getValues()))
      p.stop = "「" + n + "_" + year + "」シートがもうあり、いまの「" + n + "」と中身が違います。記録を失わないよう、1件も書かずに止めました";
  });
  if(p.stop) return p;
  const bare = s => String(s).normalize("NFKC").replace(/\s/g, ""), by = {}, have = Roster.every();
  have.forEach(s => { by[s.no] = s; });
  const same = r => by[r.no] && bare(by[r.no].name) === bare(r.name);
  const up = got.rows.filter(same).length * 2 > Math.max(got.rows.length, have.length);   /* 持ち上がり。同じ児童のメールを引き継ぐ */
  p.rows = got.rows.map(r => ["k" + now + "n" + ("0" + r.no).slice(-2), r.no, r.name, r.email || (up && same(r) ? by[r.no].email : ""), "", ""]);
  if(p.late){
    p.say.push(year + "年度の控えを作る（「名簿_" + year + "」など" + YEAR_TARGETS.length + "〜" + (YEAR_TARGETS.length + YEAR_KEEP.length) + "枚のシート）");
    p.say.push("年度を" + now + "年度に進める。記録・評定・メモは控えに移り、今年度の分は空になる");
    const n = used ? rec.getRange(2, 5, rec.getLastRow() - 1, 1).getValues().filter(r => rosterDay_(r[0]) >= now + "-04-01").length : 0;
    if(n) p.say.push("4月1日より後に書いた記録が" + n + "件ある。これも" + year + "年度の控えに入る");
  }
  p.say.push("名簿を" + title + "の" + p.rows.length + "人（" + p.rows[0][2] + " 〜 " + p.rows[p.rows.length - 1][2] + "）に入れ替える");
  const none = p.rows.filter(r => !r[3]).length;
  if(none) p.say.push("メールの無い児童が" + none + "人いる（本人の画面は開けない。後から「名簿」シートに入れられる）");
  if(p.late) p.say.push("単元と評定の決め方は、" + year + "年度のまま残る。学年が変わった時は、この下の「教科」と「単元」で直す");
  p.sig = JSON.stringify([now, year, used ? rec.getLastRow() : 0, title, p.rows]);
  return p;
}
/* sig が無ければ、することを返すだけ（1件も書かない）。見せた時の sig を付けて呼ぶと、同じ内容の時だけ書く */
function apiYearTurn(x, sig){
  Config.clearCache();
  const bad = teacherOnly_(); if(bad) return bad;
  const lock = LockService.getScriptLock();
  if(sig && !lock.tryLock(30000)) return {ok:false, why:"こんでいます。もう一度おしてください"};
  try{
    resetKept_(); Roster.clearCache();      /* 二度押し：待っている間に、もう一方が年度を進めている */
    const p = turnPlan_(x || {});
    if(!sig) return {ok:true, say:p.say, stop:p.stop, sig:p.stop ? "" : p.sig};
    if(p.stop) throw new Error(p.stop);
    if(p.sig !== sig) throw new Error("見せた後に、名簿か記録が変わりました。もう一度「内容を確かめる」をおしてください");
    if(p.late){
      /* 暦で年度が替わったと分かっているので、二度押し・中断の見張り（最終保存年度・30日）は、この年度をまだ保存していない形にそろえる */
      configSet({"最終保存年度": p.year - 1, "最終保存日時": ""});
      const told = archiveYear_();
      Config.clearCache();
      if(Config.year() !== p.year + 1) throw new Error("年度を進められませんでした：" + told.join(" "));
      if(Config.year() !== p.now) configSet({"年度": p.now});
    }
    const was = String(Config.get("学級", "")).trim();
    if(!was || /^\d{1,2}年\d{1,2}組$/.test(was)) if(was !== p.title) configSet({"学級": p.title});
    const sh = SpreadsheetApp.getActive().getSheetByName("名簿"), last = sh.getLastRow();
    if(sh.getMaxColumns() < 6) sh.insertColumnsAfter(sh.getMaxColumns(), 6 - sh.getMaxColumns());
    ensureRows_(sh, p.rows.length + 1);
    sh.getRange(2, 1, p.rows.length, 6).setValues(p.rows);
    if(last > p.rows.length + 1) sh.getRange(p.rows.length + 2, 1, last - p.rows.length - 1, 6).clearContent();
  }catch(e){ return {ok:false, why:e.message}; }
  finally{ Roster.clearCache(); if(sig) lock.releaseLock(); }
  return {ok:true, done:true};
}

/* ------------------------------------------------------------------
   過年度を見る（見るだけ）。教師画面の年度の欄から呼ぶ。
   動かすのは読む口だけなので、写しにも今年度のシートにも書かない。
------------------------------------------------------------------ */
function pastYears_(){
  return SpreadsheetApp.getActive().getSheets().map(s => (/^名簿_(\d{4})$/.exec(s.getName()) || [])[1])
    .filter(Boolean).map(Number).sort((a, b) => b - a);
}
function apiPast(year, name, args){
  const bad = teacherOnly_(); if(bad) return bad;
  const READ = {apiTeacherBoot: apiTeacherBoot, apiUnitTable: apiUnitTable,
                apiTermTable: apiTermTable, apiStudentCarte: apiStudentCarte};
  if(!Object.prototype.hasOwnProperty.call(READ, name)) return {ok:false, why:"過年度は見るだけです。直せません"};
  const y = Number(year);
  if(pastYears_().indexOf(y) < 0) return {ok:false, why: y + "年度の名簿の控えがありません"};
  PAST = y; PAST_CACHE = {}; resetKept_();
  try{ return READ[name].apply(null, Array.isArray(args) ? args : []); }
  finally{ PAST = 0; PAST_CACHE = {}; resetKept_(); }
}

/* ------------------------------------------------------------------
   個人情報の消去。名簿_<年度> と 記録_<年度> を対象にする。

   仮名の対応表は「消去_対応表」シートに残す。途中で止まっても
   （GAS の実行時間制限など）同じ番号で続けられる。済んだ行は
   メールが仮名に化けているので自然に飛ばされる。全部終わったら
   対応表は消す。
------------------------------------------------------------------ */
function erasePersonalInfo(year, confirmText){
  const ss   = SpreadsheetApp.getActive();
  const now  = Config.year();
  const msg  = [];
  year = Number(year) || (now - 1);

  /* 所有者だけが実行できる。 */
  const owner = ss.getOwner ? (ss.getOwner().getEmail() || "") : "";
  const me    = Session.getActiveUser().getEmail() || "";
  if(owner && me.toLowerCase() !== owner.toLowerCase()){
    return tell_("個人情報の消去", ["× 所有者だけが実行できます"]);
  }
  if(year >= now){
    return tell_("個人情報の消去", ["× 今年度（" + now + "年度）は消せません。年度替わりの後に実行します"]);
  }
  const phrase = year + "年度の個人情報を消去";
  if(String(confirmText || "").trim() !== phrase){
    return tell_("個人情報の消去",
      ["× 確認の語が違います。確定するには「" + phrase + "」と入力します"]);
  }

  const shRoster = ss.getSheetByName("名簿_" + year);
  const shRec    = ss.getSheetByName("記録_" + year);
  const shMemo   = ss.getSheetByName("メモ_" + year);
  if(!shRoster && !shRec){
    return tell_("個人情報の消去",
      ["× " + year + "年度の写し（名簿_" + year + "・記録_" + year + "）が見つかりません"]);
  }

  /* ---- 仮名の対応表。前に止まったぶんがあれば引き継ぐ。 ---- */
  const map = eraseMapRead_(ss);            /* メール → {mail, name} */
  let nextKid = 1, nextStaff = 1;
  Object.keys(map).forEach(e => {
    const m = map[e].mail.match(/-児童(\d+)$/);   if(m) nextKid   = Math.max(nextKid,   +m[1] + 1);
    const s = map[e].mail.match(/-教師(\d+)$/);   if(s) nextStaff = Math.max(nextStaff, +s[1] + 1);
  });

  /* 名簿_<年度> を出席番号→メール順になめて、まだ仮名でないメールに番号を振る。
     （このシートに学年・組の列は無いので「出席番号→メール」順とする） */
  const rosterRows = shRoster ? shRoster.getDataRange().getValues() : [];
  const order = [];
  for(let i = 1; i < rosterRows.length; i++){
    const mail = String(rosterRows[i][3] || "").trim();
    if(mail && mail.indexOf(year + "-") !== 0 && !map[mail]) order.push([Number(rosterRows[i][1]) || 0, mail]);
  }
  order.sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  order.forEach(([, mail]) => {
    map[mail] = {mail: anonMail_(year, nextKid), name: anonName_(nextKid)};
    nextKid++;
  });

  /* 記録_<年度> の更新者も対応表へ。名簿に無いメール（教師）は「教師NNN」。 */
  const recRows = shRec ? shRec.getDataRange().getValues() : [];
  for(let i = 1; i < recRows.length; i++){
    const mail = String(recRows[i][5] || "").trim();
    if(mail && mail.indexOf(year + "-") !== 0 && !map[mail]){
      map[mail] = {mail: anonStaff_(year, nextStaff)};
      nextStaff++;
    }
  }
  eraseMapWrite_(ss, map);                  /* 先に対応表を残してから書き換える */

  /* ---- 部分書き戻し。変えた行の変えた列だけを書く。 ---- */
  let cells = 0;
  if(shRoster){
    for(let i = 1; i < rosterRows.length; i++){
      const mail = String(rosterRows[i][3] || "").trim();
      if(!mail || !map[mail] || mail.indexOf(year + "-") === 0) continue;
      if(String(rosterRows[i][2]) !== map[mail].name){
        shRoster.getRange(i + 1, 3).setValue(map[mail].name); cells++;
      }
      shRoster.getRange(i + 1, 4).setValue(map[mail].mail); cells++;
    }
    msg.push("○ 名簿_" + year + " を仮名にした（" + (nextKid - 1) + "人）");
  }
  if(shRec){
    for(let i = 1; i < recRows.length; i++){
      const mail = String(recRows[i][5] || "").trim();
      if(!mail || !map[mail] || mail.indexOf(year + "-") === 0) continue;
      shRec.getRange(i + 1, 6).setValue(map[mail].mail); cells++;
    }
    msg.push("○ 記録_" + year + " の更新者を仮名にした");
  }
  /* メモ_<年度> の自由記述は対応づけて仮名にできない（中に何が書かれているか
     分からない）ので、本文ごと置き換える。授業見出し・解除は個人を指さないので残す。
     済んだ行は「（消去）」なので、途中で止まっても再実行で続きから進む。 */
  if(shMemo){
    const memoRows = shMemo.getDataRange().getValues();
    let wiped = 0;
    for(let i = 1; i < memoRows.length; i++){
      const kind = String(memoRows[i][0] || ""), val = String(memoRows[i][4] || "");
      if(!MEMO_FREE_KINDS[kind] || !val || val === MEMO_WIPED) continue;
      shMemo.getRange(i + 1, 5).setValue(MEMO_WIPED); cells++; wiped++;
    }
    msg.push("○ メモ_" + year + " の自由記述を消した（" + wiped + "件）");
  }

  ss.deleteSheet(ss.getSheetByName(ERASE_MAP_SHEET));   /* 全部済んだので対応表は消す */
  yearLog_("個人情報消去", year, "仮名 " + Object.keys(map).length + "件 / 書き換え " + cells + "セル");
  msg.push("○ " + year + "年度の個人情報を消した（" + cells + "セル）");
  msg.push("△ 版の履歴には前の値が残ります。完全に消すにはファイルをコピーし直して元を削除します");
  return tell_("個人情報の消去", msg);
}

/* 対応表シートの読み書き。列は [元メール, 仮メール, 仮氏名]。 */
function eraseMapRead_(ss){
  const sh = ss.getSheetByName(ERASE_MAP_SHEET);
  const map = {};
  if(!sh) return map;
  const v = sh.getDataRange().getValues();
  for(let i = 1; i < v.length; i++){
    if(v[i][0]) map[String(v[i][0]).trim()] = {mail: v[i][1], name: v[i][2] || ""};
  }
  return map;
}
function eraseMapWrite_(ss, map){
  let sh = ss.getSheetByName(ERASE_MAP_SHEET);
  if(!sh) sh = ss.insertSheet(ERASE_MAP_SHEET);
  const rows = [["元メール", "仮メール", "仮氏名"]]
    .concat(Object.keys(map).map(e => [e, map[e].mail, map[e].name]));
  sh.getRange(1, 1, rows.length, 3).setValues(rows);
}

/* ------------------------------------------------------------------
   メニューからの入口。確認の表示はここでやる（関数本体はエディタからも
   そのまま実行できるので、確認は画面側の仕事に寄せる）。
------------------------------------------------------------------ */
function menuArchiveYear(){
  const ui   = SpreadsheetApp.getUi();
  const year = Config.year();
  const r = ui.alert(
    "年度を保存して進める",
    "次をします（校務盤から新しい学級の名簿を配る時は、校務盤が同じことをするので、押さなくて構いません）。\n"
    + "・「名簿」「記録」「確定」「メモ」とマスタ・設定を 「◯_" + year + "」 に写します\n"
    + "・「記録」「確定」「メモ」の中身は消します（写しのほうに残ります）\n"
    + "・「年度」を " + (year + 1) + " に進めます\n"
    + "・「名簿」はそのまま残ります。新年度の名簿に書き換えるのは後でできます\n\n"
    + "進めますか？",
    ui.ButtonSet.YES_NO);
  if(r === ui.Button.YES) archiveYear();
}

function menuErasePersonalInfo(){
  const ui   = SpreadsheetApp.getUi();
  const year = Config.year() - 1;
  const r = ui.prompt(
    year + "年度の個人情報の消去",
    "「名簿_" + year + "」の氏名・メールと「記録_" + year + "」の更新者を仮名に替え、\n"
    + "「メモ_" + year + "」のふりかえり・調整理由の本文を消します。\n"
    + "元には戻せません（版の履歴には残ります）。\n\n"
    + "確定するには「" + year + "年度の個人情報を消去」と入力してください。",
    ui.ButtonSet.OK_CANCEL);
  if(r.getSelectedButton() === ui.Button.OK) erasePersonalInfo(year, r.getResponseText());
}

/* ==================== Usage.gs ==================== */
/* ==================================================================
   Usage.gs — 操作の記録。期末評定の画面の規則が合っているかを確かめるために、
   教師の操作の出来事だけを「操作記録」シートに残す。

   **児童の名前・ID・評定は書かない。** 操作者もメールではなく、
   設定シートの「教師メール」の何番目か（教師1・教師2）で書く。

   判定の規則（目安と、外れた時の手順）の正本は
   sankisuguya-create/- の principles/self-evident-flow.md。
   目安は根拠のない初期値なので、集計ではなく出来事のまま残し、後から数え直せるようにする。

   列: 日時 / 作業 / 操作者 / 教科 / 学期 / 周 / 段階 / 出来事 / 強調 / 値
     作業  画面を開いてから離れるまで（30分あいたら別の作業）
     周    作業の中で、教科・学期を1つ選んで 1→2→3 を通すひとまとまり
     強調  その時いちばん強く示していたボタンなら 主、ほかは 副
================================================================== */
const Usage = (function(){
  const SHEET = "操作記録";
  const HEAD  = ["日時","作業","操作者","教科","学期","周","段階","出来事","強調","値"];
  /* 画面から届く名前はこの中だけを受ける（自由な文字をシートに入れない）。 */
  const NAMES = ["段階","押せない物","説明","試算の開閉","試算","基準を戻す","基準を保存","採用へ進む",
                 "ボーダーを確認","全員を表示","個別変更","調整理由","採用","揃え直し","出力へ進む",
                 "縦コピー","通知表の表","全教科一覧"];
  const MAX = 300;

  function operator_(){
    const i = Config.teacherEmails().indexOf(whoAmI().email);
    return "教師" + (i + 1);
  }

  function append(events){
    const list = (Array.isArray(events) ? events : []).slice(0, MAX);
    const subjects = Master.load().subjects;
    const who = operator_();
    const rows = [];
    list.forEach(e => {
      if(!Array.isArray(e) || NAMES.indexOf(e[6]) < 0 || !subjects[e[3]]) return;
      const at = new Date(Number(e[0]));
      if(isNaN(at.getTime())) return;
      rows.push([at, String(e[1]).replace(/[^0-9a-z]/g, "").slice(0, 16), who, e[3],
                 Number(e[4]) || 0, Number(e[2]) || 0, Number(e[5]) || 0, e[6],
                 e[7] === 1 ? "主" : e[7] === 0 ? "副" : "", Number(e[8]) || 0]);
    });
    if(!rows.length) return {ok:true, put:0};

    /* 児童の保存を待たせない。取れなければ画面が次の回に送り直す。 */
    const lock = LockService.getScriptLock();
    if(!lock.tryLock(1000)) return {ok:false, why:"こんでいます"};
    try{
      const ss = SpreadsheetApp.getActive();
      let sh = ss.getSheetByName(SHEET);
      if(!sh){
        sh = ss.insertSheet(SHEET);
        sh.getRange(1, 1, 1, HEAD.length).setValues([HEAD])
          .setFontWeight("bold").setBackground("#EFEDE8");
        sh.setFrozenRows(1);
      }
      const start = sh.getLastRow() + 1;
      ensureRows_(sh, start + rows.length - 1);
      sh.getRange(start, 1, rows.length, HEAD.length).setValues(rows);
      return {ok:true, put:rows.length};
    } finally { lock.releaseLock(); }
  }

  function rows(){
    const sh = SpreadsheetApp.getActive().getSheetByName(SHEET);
    if(!sh || sh.getLastRow() < 2) return [];
    return sh.getRange(2, 1, sh.getLastRow() - 1, HEAD.length).getValues();
  }

  /* 作業ごとに数える。原則の表の「反証になる記録」と1対1に対応する。 */
  function measure(list){
    const works = {}, order = [];
    list.slice().sort((a, b) => new Date(a[0]) - new Date(b[0])).forEach(r => {
      if(!works[r[1]]){ works[r[1]] = []; order.push(r[1]); }
      works[r[1]].push(r);
    });
    const lastBy = {};
    return order.map(id => {
      const ev = works[id], who = ev[0][2], at = new Date(ev[0][0]);
      const m = {who:who, at:at, gap:null, laps:0, peek:0, back:0, dead:0,
                 first:0, firstSub:0, adoptBlind:0, wait:null};
      if(lastBy[who]) m.gap = Math.floor((at - lastBy[who]) / 86400000);
      const laps = {};
      ev.forEach(r => { (laps[r[5]] || (laps[r[5]] = [])).push(r); });
      const lapNos = Object.keys(laps).map(Number).sort((a, b) => a - b);
      const waits = [];
      lapNos.forEach(n => {
        const visits = [];                        // 段階を開いてから離れるまで
        laps[n].forEach(r => {
          if(r[7] === "段階"){ visits.push({stage:r[6], at:new Date(r[0]), ops:[]}); return; }
          if(r[7] === "押せない物"){ m.dead++; return; }
          if((r[7] === "採用" || r[7] === "揃え直し") && Number(r[9]) > 0) m.adoptBlind++;
          if(visits.length) visits[visits.length - 1].ops.push(r);
        });
        if(visits.some(v => v.ops.length)) m.laps++;
        visits.forEach((v, i) => {
          const before = visits[i - 1], after = visits[i + 1];
          if(before && after && before.stage === after.stage && !v.ops.length) m.peek++;
          if(n >= 2 && before && after && before.stage > v.stage && after.stage > v.stage) m.back++;
          if(v.ops.length){ m.first++; if(v.ops[0][8] === "副") m.firstSub++; }
        });
        if(visits[0] && visits[0].ops.length) waits.push((new Date(visits[0].ops[0][0]) - visits[0].at) / 1000);
      });
      waits.sort((a, b) => a - b);
      if(waits.length) m.wait = Math.round(waits[Math.floor((waits.length - 1) / 2)]);
      if(m.laps) lastBy[who] = at;
      return m;
    }).filter(m => m.laps || m.dead);
  }

  function lines(list){
    const ms = measure(list);
    if(!ms.length) return ["まだ記録がありません（期末評定の画面を使うと残ります）"];
    const tz = Session.getScriptTimeZone();
    const out = [];
    ms.slice(-6).forEach(m => {
      const mark = bad => bad ? "× " : "○ ";
      const lapsAfter1 = Math.max(0, m.laps - 1);
      out.push("【" + Utilities.formatDate(m.at, tz, "yyyy/MM/dd HH:mm") + "　" + m.who + "　" + m.laps + "周"
             + (m.gap === null ? "" : "　前回から" + m.gap + "日") + "】");
      out.push(mark(m.peek >= 3) + "開いて何もせず戻った " + m.peek + "回（目安 3回未満）");
      out.push(mark(lapsAfter1 && m.back / lapsAfter1 >= 2) + "2周目以降の行き来 " + m.back + "回（目安 1周に2回未満）");
      out.push(mark(m.dead > 0) + "押せない物を押した " + m.dead + "回（目安 0回）");
      out.push(mark(m.first && m.firstSub / m.first >= 0.5) + "強調以外を先に押した " + m.firstSub + "/" + m.first + "（目安 半分未満）");
      out.push("・ ボーダー未確認のまま採用 " + m.adoptBlind + "回（監視だけ。良し悪しは決めない）");
      if(m.wait !== null) out.push("・ 開いてから最初の操作まで 中央値 " + m.wait + "秒");
      out.push("");
    });
    out.push("× が出たら、まず画面を1回直す。直した次の作業でも出たら、画面ではなく規則を疑う。");
    return out;
  }

  return {append, rows, measure, lines};
})();

function apiUsageLog(events){
  const bad = teacherOnly_(); if(bad) return bad;
  return Usage.append(events);
}

/* スプレッドシートのメニューから開く。 */
function showUsage(){
  return tell_("期末評定の使われ方（操作記録）", Usage.lines(Usage.rows()));
}
