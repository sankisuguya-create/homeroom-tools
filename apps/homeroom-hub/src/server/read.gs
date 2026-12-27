/* 各アプリのシートから「いまの様子」を読む。ここでは書き込まない。
   返すのは数と番号だけで、氏名・メールアドレスは読んでも図へ渡さない。氏名を返すのは、宿題チェックの名簿をもとにする時（names。roster.gs だけが使う）。
   sheet(name) は、そのシートの中身（表示の文字の2次元の配列。無ければ null）を返す関数 */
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

  var READERS = { homework: homework, forms: forms };
  function one(kind, sheet, today) {
    var own = sheet("ハブ連携"), o = own ? contract(own, today) : { send: [], take: [], stop: [] }, r = READERS[kind];
    if (r && o.left === undefined && !o.cells) { var got = r(sheet, today); for (var k in got) o[k] = got[k]; }
    else if (!r && !own && kind !== "quiet") throw new Error("このアプリには、様子を読むための「ハブ連携」シートがまだありません");
    return o;
  }
  return { one: one, names: function (sheet, today) { need(sheet("名簿"), "名簿"); return names(sheet, today); } };
})();
