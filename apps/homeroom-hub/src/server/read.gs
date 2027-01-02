/* 各アプリのシートから「いまの様子」を読む。ここでは書き込まない。
   返すのは数と番号だけで、氏名・メールアドレスは読んでも図へ渡さない。氏名を返すのは、宿題チェックの名簿をもとにする時（names。roster.gs だけが使う）。
   sheet(name) は、そのシートの中身（表示の文字の2次元の配列。無ければ null）を返す関数。sheet(name, w) は、はじめの w 列だけを、全部の行。sheet.title() はファイルの名前 */
var HubRead = (function () {
  function str(v) { return String(v == null ? "" : v).trim(); }
  function num(v) { var s = str(v).normalize("NFKC"); return /^\d+$/.test(s) ? Number(s) : null; }
  function day(v) { var m = /^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/.exec(str(v)); return m ? m[1] + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[3]).slice(-2) : ""; }
  function body(rows) { return (rows || []).slice(1); }
  function yearStart(d) { var y = +d.slice(0, 4); return (+d.slice(5, 7) >= 4 ? y : y - 1) + "-04-01"; }

  /* 宿題チェックの「名簿」「転入転出」から、その日に学級にいる番号の一覧。列の並びは homework-scan/gas/Domain.gs の SCHEMA が正本 */
  function roster(sheet, today) { return names(sheet, today).map(function (x) { return x[0]; }); }
  function names(sheet, today) {
    var lo = yearStart(today), move = {}, seen = {}, out = [];
    body(sheet("転入転出")).forEach(function (r) { var a = day(r[1]), b = day(r[2]); if (num(r[0])) move[num(r[0])] = { a: a >= lo ? a : "", b: b >= lo ? b : "" }; });
    body(sheet("名簿")).forEach(function (r) {
      var wide = str(r[0]).indexOf("@") >= 0 || str(r[0]) === "", no = num(wide ? r[3] : r[0]), name = str(wide ? r[4] : r[1]), m = move[no] || {};
      if (!no || no > 99 || !name || seen[no]) return;
      seen[no] = true;
      if (!(m.a && today < m.a) && !(m.b && today > m.b)) out.push([no, name.replace(/[\s　]+/g, " ").slice(0, 40), wide ? str(r[0]) : str(r[2])]);
    });
    return out.sort(function (a, b) { return a[0] - b[0]; });
  }
  function need(v, what) { if (!v) throw new Error("「" + what + "」シートがありません。ちがうスプレッドシートかもしれません"); return v; }

  /* きょうの宿題：出すべき物がまだそろっていない人数。先生が欠席にした子・免除は数えない */
  function homework(sheet, today) {
    need(sheet("名簿"), "名簿"); need(sheet("日の品目"), "日の品目");
    var nos = roster(sheet, today), slots = [], started = false, off = {}, free = [], cell = {};
    body(sheet("日の品目")).forEach(function (r) { if (day(r[0]) !== today) return; started = true; var s = num(r[1]); if (s >= 1 && s <= 9) slots.push(s); });
    if (!started) return { say: "きょうは、まだ始まっていません", cells: { n: nos.length, cols: 6, on: [] } };
    if (!slots.length) return { say: "きょうは、提出物なしの日です", cells: { n: nos.length, cols: 6, on: [] } };
    if (body(sheet("未チェック")).some(function (r) { return day(r[0]) === today; })) return { say: "きょうは、チェックできなかった日です", cells: { n: nos.length, cols: 6, on: [] } };
    body(sheet("欠席")).forEach(function (r) { if (day(r[0]) === today) off[num(r[1])] = true; });
    body(sheet("免除")).forEach(function (r) { var a = day(r[0]), b = day(r[1]); if (num(r[2]) && !(a && today < a) && !(b && today > b)) free.push({ no: num(r[2]), slot: num(r[3]) || 0 }); });
    body(sheet("記録")).forEach(function (r) { if (day(r[0]) === today) cell[num(r[1])] = r; });
    var on = [];
    nos.forEach(function (no, i) {
      var miss = slots.some(function (s) {
        if (free.some(function (f) { return f.no === no && (!f.slot || f.slot === s); })) return false;
        var m = /^\*?([○休忘△消])/.exec(str(cell[no] && cell[no][1 + s]));
        return m ? m[1] !== "○" && m[1] !== "休" : !off[no];
      });
      if (miss) on.push(i);
    });
    return { left: on.length, unit: "人", rest: on.length ? "きょうの宿題がまだの人が" + on.length + "人" : "", say: on.length ? "" : "きょうの宿題は、全員そろいました", cells: { n: nos.length, cols: 6, on: on } };
  }

  /* 一回の提出物：まだそろっていない件数 */
  function forms(sheet, today) {
    need(sheet("名簿"), "名簿"); need(sheet("日の品目"), "日の品目");
    /* 宿題チェックは、このシートを初めて使った時に作る。無いのは故障ではないが、「0件」とも言わない */
    if (!sheet("一回の提出物")) return { say: "一回の提出物は、まだ使っていません" };
    var nos = roster(sheet, today), lo = yearStart(today), list = [];
    body(sheet("一回の提出物")).forEach(function (r) {
      if (!str(r[0]) || str(r[5]) || day(r[4]) < lo) return;
      var ok = {}; (str(r[7]) + "," + str(r[8])).split(/[^0-9]+/).forEach(function (n) { ok[+n] = true; });
      list.push({ name: str(r[1]).replace(/\s+/g, " ").slice(0, 16), wait: nos.some(function (n) { return !ok[n]; }) });
    });
    var on = []; list.forEach(function (v, i) { if (v.wait) on.push(i); });
    return { left: on.length, unit: "件", rest: on.length ? "全員そろっていない提出物が" + on.length + "件（" + on.slice(0, 3).map(function (i) { return list[i].name || "名前なし"; }).join("、") + (on.length > 3 ? " ほか" : "") + "）" : "", say: on.length ? "" : list.length ? "集めている提出物は、全員そろいました" : "集めている提出物はありません", cells: { n: Math.min(24, Math.max(8, list.length)), cols: list.length > 12 ? 6 : 4, on: on.filter(function (i) { return i < 24; }) } };
  }

  /* ノート評価：終わったのに、まだ「単元の評価をする」を押していない単元。列の並びは note-assessment/src/Setup.gs の SETUP_SHEETS が正本。
     終わった＝名簿の児童が1人でも、その単元の終了No（かその後）まで書いている（利用者の決定 2026-12）。記号の中身・平均は返さない。
     数えるのは、今年度の、今の学期の単元だけ（利用者の決定 2027-01）。学期の区切りは note-assessment/src/Api.gs の latestUnitOf_ と同じ。
     「学期」が空の単元は、書き終えた日の学期で見る。その日も読めなければ、見落とさないように数える */
  function termOf(d) { var m = +d.slice(5, 7); return m >= 4 && m <= 7 ? 1 : m >= 8 ? 2 : 3; }
  function notes(sheet, today) {
    need(sheet("単元マスタ"), "単元マスタ"); need(sheet("名簿"), "名簿");
    var fy = +yearStart(today).slice(0, 4), y = 0, kid = {}, wrote = {}, wait = [], done = 0, lo = yearStart(today), now = termOf(today);
    (sheet("設定") || []).forEach(function (r) { if (str(r[0]) === "年度") y = num(r[1]) || 0; });
    if (y && y < fy) return { say: "ノート評価が" + y + "年度のままです" };
    body(sheet("名簿")).forEach(function (r) { var id = str(r[0]); if (id) kid[id] = true; });
    body(need(sheet("記録", 5), "記録")).forEach(function (r) {
      var s = str(r[0]), id = str(r[1]), n = num(r[2]), d = day(r[4]); if (!s || !kid[id] || !n || !str(r[3]) || (d && d < lo)) return;
      (wrote[s] = wrote[s] || []).push([n, d]);
    });
    body(sheet("単元マスタ")).forEach(function (r) {
      var to = num(r[3]), term = num(r[5]), last = to && str(r[1]) ? (wrote[str(r[0])] || []).filter(function (x) { return x[0] >= to; }) : []; if (!last.length) return;
      if (!term) { var at = last.map(function (x) { return x[1]; }).filter(Boolean).sort()[0]; term = at ? termOf(at) : now; }
      if (term !== now) return;
      if (str(r[6]).toUpperCase() === "TRUE") done++; else wait.push((str(r[0]) + "「" + str(r[1]) + "」").replace(/\s+/g, " ").slice(0, 20));
    });
    var n = wait.length, all = Math.min(24, n + done), on = []; for (var i = 0; i < Math.min(n, 24); i++) on.push(i);
    return { left: n, unit: "つ", rest: n ? "評価がまだの単元が" + n + "つ（" + wait.slice(0, 3).join("、") + (n > 3 ? " ほか" : "") + "）" : "", say: n ? "" : done ? "今学期の終わった単元は、全部評価しました" : "今学期は、まだ終わった単元がありません", cells: all ? { n: all, cols: all > 12 ? 6 : all > 4 ? 3 : 2, on: on } : null };
  }

  /* 人間関係分析：いちばん新しい調査で、入力がまだの人数。在籍・転出入・未回答の扱いは sociometry/src/Code.gs の readConfig_・applyTransfers_ に合わせる。
     だれがだれを挙げたか（指名の C 列）は使わない */
  var TERMS = [["1学期", "2学期", "3学期"], ["4月", "5月", "6月", "7月", "8月", "9月", "10月", "11月", "12月", "1月", "2月", "3月"]];
  function rank(t) { return Math.max(TERMS[0].indexOf(t), TERMS[1].indexOf(t)); }
  function nums(v) { return str(v).split(/[,\s、，]+/).map(function (x) { return parseInt(x, 10); }).filter(function (x) { return x > 0; }); }
  function survey(sheet, today) {
    need(sheet("名簿"), "名簿"); need(sheet("設定"), "設定"); need(sheet("指名", 2), "指名");
    var y = /(\d{4})年度/.exec(str(sheet.title())), fy = +yearStart(today).slice(0, 4), did = {}, move = {}, t = null, at = 0;
    if (y && +y[1] < fy) return { say: y[1] + "年度のシートのままです" };
    body(sheet("指名", 2)).forEach(function (r) { var a = parseInt(r[1], 10), k = str(r[0]); if (k && a > 0) (did[k] = did[k] || {})[a] = true; });
    body(sheet("名簿")).forEach(function (r) { var n = parseInt(r[0], 10); if (n > 0 && str(r[1]) && (str(r[10]) || str(r[11]))) move[n] = [str(r[10]), str(r[11])]; });
    var terms = body(sheet("設定")).filter(function (r) { return str(r[0]); }).map(function (r) { return { name: str(r[0]), max: Math.min(99, parseInt(r[1], 10) || 0), out: nums(r[2]), off: nums(r[3]) }; });
    terms.forEach(function (x, i) { if (did[x.name]) { t = x; at = i; } });
    if (!t) return { say: "調査の入力は、まだ始まっていません" };
    function pos(k) {
      var i = terms.map(function (x) { return x.name; }).indexOf(k); if (i >= 0) return i;
      return rank(k) < 0 ? Infinity : terms.filter(function (x) { return rank(x.name) >= 0 && rank(x.name) < rank(k); }).length - 0.5;
    }
    function here(n) { var m = move[n]; return !m || ((!m[0] || at >= pos(m[0])) && (!m[1] || at < pos(m[1]))); }
    var list = [], on = [], top = t.max;
    Object.keys(move).forEach(function (n) { if (move[n][0] && here(n)) top = Math.max(top, Math.min(99, +n)); });
    for (var n = 1; n <= top; n++) if (t.out.indexOf(n) < 0 && here(n) && (n <= t.max || move[n])) list.push(n);
    list.forEach(function (n, i) { if (!did[t.name][n] && t.off.indexOf(n) < 0) on.push(i); });
    var cells = { n: list.length, cols: 6, on: on }, m = +today.slice(5, 7), r = rank(t.name);
    if (!on.length) return { left: 0, unit: "人", say: t.name + "の入力は、全員済みました", cells: cells };
    /* 前の学期（月ごとの調査では、先月より前）の入れ残しでは、もう上げない */
    if (r >= 0 && r < (TERMS[0].indexOf(t.name) >= 0 ? (m < 4 ? 2 : m < 9 ? 0 : 1) : (m + 8) % 12 - 1)) { cells.on = []; return { say: t.name + "の調査は、" + on.length + "人が入力のないままです", cells: cells }; }
    return { left: on.length, unit: "人", rest: t.name + "の入力がまだの人が" + on.length + "人", say: "", cells: cells };
  }

  /* 「ハブ連携」シート：アプリの側が、決まった形で書いておく（docs/contract.md）。[種類, 項目, 値] の行 */
  function contract(rows, today) {
    var o = { send: [], take: [], stop: [] };
    body(rows).forEach(function (r) {
      var k = str(r[0]), a = str(r[1]).slice(0, 40), v = str(r[2]).slice(0, 400);
      if (k === "更新") o.at = v.slice(0, 16);
      else if (k === "残り") { o.left = Math.min(9999, num(v) || 0); o.unit = a || "件"; }
      else if (k === "ことば") o.say = v.slice(0, 60);
      else if (k === "マス") { var p = v.split(":"), n = Math.min(60, num(p[0]) || 0); if (n) o.cells = { n: n, cols: Math.max(1, Math.min(10, num(a) || 6)), on: str(p[1]).split(/[^0-9]+/).filter(Boolean).map(Number).filter(function (i) { return i < n; }) }; }
      else if (k === "送る") o.send.push({ id: a, v: v });
      else if (k === "受ける") o.take.push({ id: a, v: v });
      else if (k === "止めた") o.stop.push({ id: a, v: v.slice(0, 120) });
      else if (k === "取り込み画面") o.pull = true;
      else if (k === "自動") o.auto = a === "入" || v === "入" ? 1 : 0;
    });
    /* 書かれたのがきょうでなければ、残りの数はもう古い。数は出さず、いつの物かだけを伝える */
    if (o.left !== undefined && day(o.at) !== today) { o.say = "最後に開いたのは " + (day(o.at) || "不明") + " です"; delete o.left; if (o.cells) o.cells.on = []; }
    return o;
  }

  /* 学習BASE の台帳：宿題チェックを読む行（状態が「止める」の行は除く）のシートの ID。列の並びは learning-base の src/server/Stores.gs が正本 */
  function stores(sheet) {
    return { stores: body(sheet("app_sheets")).filter(function (r) { return str(r[0]) === "homework" && str(r[3]) !== "止める"; }).map(function (r) {
      var m = /\/d\/([\w-]{20,})/.exec(str(r[2])) || /^([\w-]{20,})$/.exec(str(r[2])); return m ? m[1] : "";
    }).filter(Boolean).slice(0, 20) };
  }

  var READERS = { stores: stores, homework: homework, forms: forms, notes: notes, survey: survey };
  function one(kind, sheet, today) {
    var own = sheet("ハブ連携"), o = own ? contract(own, today) : { send: [], take: [], stop: [] }, r = READERS[kind];
    if (r && o.left === undefined && !o.cells) { var got = r(sheet, today); for (var k in got) o[k] = got[k]; }
    else if (!r && !own && kind !== "quiet") return { err: "このアプリには、様子を読むための「ハブ連携」シートがまだありません", none: 1 }; /* none＝読む物がはじめから無い。止まったのではないので、図では上げない */
    return o;
  }
  /* 名簿にいる番号の全部（転出した児童も含む）。{ 番号: true } */
  function nos(rows) { var o = {}; body(rows).forEach(function (r) { var n = num(str(r[0]).indexOf("@") >= 0 || str(r[0]) === "" ? r[3] : r[0]); if (n) o[n] = true; }); return o; }
  return { nos: nos, one: one, names: function (sheet, today) { need(sheet("名簿"), "名簿"); return names(sheet, today); } };
})();
