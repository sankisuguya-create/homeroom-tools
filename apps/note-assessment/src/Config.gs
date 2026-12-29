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
