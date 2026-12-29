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
