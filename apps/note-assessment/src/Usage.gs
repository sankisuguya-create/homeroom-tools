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
