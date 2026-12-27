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

  function every(){
    const c = CacheService.getScriptCache().get(KEY);
    if(c) return JSON.parse(c);
    const sh = SpreadsheetApp.getActive().getSheetByName("名簿");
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
    CacheService.getScriptCache().put(KEY, JSON.stringify(list), TTL);
    return list;
  }

  /* その日に学級にいるか */
  function here(s, day){
    const d = day || rosterDay_(new Date()), lo = yearStart_(d);
    return !(s.in >= lo && d < s.in) && !(s.out >= lo && d > s.out);
  }
  function all(){ const d = rosterDay_(new Date()); return every().filter(s => here(s, d)); }

  function byEmail(email){
    if(!email) return null;
    const e = String(email).trim().toLowerCase();
    return all().filter(s => s.email && s.email === e)[0] || null;
  }

  function names(){ return all().map(s => s.name); }

  function clearCache(){ CacheService.getScriptCache().remove(KEY); }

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
  const lo = yearStart_(rosterDay_(new Date()));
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
