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
