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
