/* 名簿を貼り直さずにすること。
     apiRosterMove … 児童1人の転入・転出を、登録してある全部のアプリへ入れる・取り消す
     apiYearCheck  … 年度替わりの前の点検。読むだけで、1件も書かない
   ここでは書く内容を決めるだけで、書き込むのは HubRoster.write（roster.gs）。日付や回の持ち方は、名簿を配る時（roster.gs の「転入・転出」）と同じ */
var HubMove = (function (K) {
  var str = K.str, num = K.num, key = K.key, short = K.short, tab = K.tab, grid = K.grid, tail = K.tail;
  function same(h, x) { return !!h && key(h.name) === key(x.name); }
  function name(x) { return x.no + "番 " + x.name; }
  function at(list, no) { return list.filter(function (h) { return h.no === no; })[0] || null; }
  var USED = "に、もう記録があるので取り消せません。やめる時は、転出にしてください";

  /* 日付で持つ3つのアプリに共通の決まり。
     o = { h:いまの行, a・b:いまの日付, set(a, b), add():行を足す, used:記録があるか, drop():行を空ける, last:名簿の最後の行か } */
  function dated(p, x, o) {
    if (x.kind === "in") {
      if (o.h && !same(o.h, x)) return stop(p, x.no + "番は、" + o.h.name + "さんが使っています。空いている番号にしてください");
      if (!o.h) { o.add(); p.say.push(name(x) + "を足す（最初に登校した日 " + short(x.date) + "）"); return p; }
      if (o.a === x.date) return p;
      if (o.b && o.b < x.date) return stop(p, "最後に登校する日（" + short(o.b) + "）より後になっています");
      o.set(x.date, o.b); p.say.push("最初に登校した日を" + short(x.date) + "にする"); return p;
    }
    if (!same(o.h, x)) { if (x.kind === "out") stop(p, "名簿に、" + name(x) + "がいません"); return p; } /* 取り消す相手がいなければ、することは無い */
    if (x.kind === "out") {
      if (o.b === x.date) return p;
      if (o.a && x.date < o.a) return stop(p, "最初に登校した日（" + short(o.a) + "）より前になっています");
      o.set(o.a, x.date); p.say.push("転出にする（最後に登校する日 " + short(x.date) + "）");
    } else if (x.kind === "unout") { if (o.b) { o.set(o.a, ""); p.say.push("転出を取り消す"); } }
    else if (o.used) stop(p, name(x) + USED);
    else if (!o.last) stop(p, "名簿の最後の行ではないので、取り消せません。そのアプリの名簿で直してください");
    else { o.drop(); p.say.push(name(x) + "を名簿から外す"); }
    return p;
  }
  function stop(p, t) { p.stop = t + "。1件も書いていません"; return p; }

  function homework(book, x, me, year) {
    var s = tab(book, "名簿", 1), v = grid(s, 5), old = v.slice(1).some(function (r) { return num(r[0]); }), p = K.start();
    var have = K.kids(v, old ? { no: 0, name: 1, mail: 2 } : { no: 3, name: 4, mail: 0 }), h = at(have, x.no), mv = grid(tab(book, "転入転出"), 3), row = 0, d = { a: "", b: "" };
    if (!mv.length) return stop(p, "「転入転出」シートがありません。宿題チェックを一度開いてから、もう一度押してください");
    mv.forEach(function (r, i) { if (i && num(r[0]) === x.no) { row = i + 1; d = K.span(r[1], r[2], year); } });
    function set(a, b) { p.move = [[row || tail(mv, [0, 1, 2]) + 1, 1, [a || b ? [x.no, a, b] : ["", "", ""]]]]; }
    var end = tail(v, [0, 1, 3, 4]);
    return dated(p, x, { h: h, a: d.a, b: d.b, set: set, last: h && h.at === end,
      add: function () { p.put.push([end + 1, 1, [old ? [x.no, x.name, x.mail] : [x.mail, me.grade, me.cls, x.no, x.name]]]); set(x.date, ""); },
      used: x.kind === "unin" && grid(tab(book, "記録"), 11).some(function (r) { return K.day(r[0]) >= year + "-04-01" && num(r[1]) === x.no && r.slice(2).some(function (c) { return str(c); }); }),
      drop: function () { p.wipe.push([h.at, 1, 1, 5]); if (row) set("", ""); } });
  }
  /* 日付の列（a・b は0から）を持つ名簿 */
  function cols(p, head, a, b, at) { return function (x, y) {
    if (!str(head[a])) p.cells.push([1, a + 1, K.IN]); if (!str(head[b])) p.cells.push([1, b + 1, K.OUT]);
    p.cells.push([at, a + 1, x], [at, b + 1, y]);
  }; }
  function note(book, x, me, year) {
    var s = tab(book, "名簿", 1), v = grid(s, 6), p = K.start(), h = at(K.kids(v, { no: 1, name: 2, mail: 3 }), x.no), ids = {}, end = tail(v, [0, 1, 2]);
    if (!/児童ID/.test(str((v[0] || [])[0]))) throw new Error("「名簿」の見出しが違います。ちがうスプレッドシートかもしれません");
    if (K.noteLate(book, year)) return stop(p, "前の年度のままです。先に、今年度の名簿を配ってください");
    v.forEach(function (r) { ids[str(r[0])] = 1; });
    var d = h ? K.span(h.row[4], h.row[5], year) : { a: "", b: "" };
    return dated(p, x, { h: h, a: d.a, b: d.b, last: h && h.at === end, set: function (a, b) { cols(p, v[0], 4, 5, h.at)(a, b); },
      add: function () { var b = "k" + year + "n" + ("0" + x.no).slice(-2), id = b, i = 2; while (ids[id]) id = b + "x" + i++; p.put.push([end + 1, 1, [[id, x.no, x.name, x.mail]]]); cols(p, v[0], 4, 5, end + 1)(x.date, ""); },
      used: x.kind === "unin" && !!h && ["記録", "確定", "メモ"].some(function (n) { return grid(tab(book, n), 3).some(function (r) { return r.some(function (c) { return str(c) === str(h.row[0]); }); }); }),
      drop: function () { p.wipe.push([h.at, 1, 1, 6]); } });
  }
  function base(book, x, me, year) {
    var b = K.baseRead(book), c = b.c, p = K.start(), end = b.v.length, h = at(b.all.filter(function (r) { return r.grade === me.grade && r.cls === me.cls; }), x.no);
    var a = c.in < 0 ? b.w : c.in, z = c.out < 0 ? b.w + (c.in < 0 ? 1 : 0) : c.out, d = h ? K.span(c.in < 0 ? "" : h.row[c.in], c.out < 0 ? "" : h.row[c.out], year) : { a: "", b: "" };
    if (x.kind === "in" && !h && x.mail && b.all.some(function (r) { return r.mail === x.mail; })) return stop(p, "同じメールの児童が、学習BASEの別の行にいます（校内の学級の移動かもしれません）");
    dated(p, x, { h: h, a: d.a, b: d.b, last: h && h.at === end, used: h && c.lid >= 0 && str(h.row[c.lid]), set: function (m, n) { cols(p, b.v[0], a, z, h.at)(m, n); },
      add: function () { var o = []; for (var i = 0; i < b.w; i++) o.push(""); if (x.mail) o[c.mail] = x.mail; o[c.grade] = me.grade; o[c.cls] = me.cls; o[c.no] = x.no; p.put.push([end + 1, 1, [K.fill(c, o, [x.no, x.name, x.kana])]]); cols(p, b.v[0], a, z, end + 1)(x.date, ""); },
      drop: function () { p.wipe.push([h.at, 1, 1, Math.max(b.w, a + 1, z + 1)]); } });
    if (p.stop && x.kind === "unin" && h && c.lid >= 0 && str(h.row[c.lid])) return stop(K.start(), name(x) + "に、学習者IDがもう付いているので取り消せません。やめる時は、転出にしてください");
    if (p.say.length) p.left.push("学習BASEの画面に出るまで、長くて6時間かかります"); return p;
  }
  /* 人間関係分析は、日付ではなく回で持つ。入れた日付の回から先で、入力済みの結果を変えない、いちばん早い回 */
  function relation(book, x, me, year) {
    var late = K.socOld(book, year), p = K.start(); if (late) return stop(p, late + "年度のシートです。先に、今年度の名簿を配ってください");
    var v = grid(tab(book, "名簿", 1), 12), have = K.kids(v, { no: 0, name: 1, mail: -1 }), h = at(have, x.no), end = tail(v, [0, 1]), cv = grid(tab(book, "設定", 1), 6), nom = grid(tab(book, "指名", 1), 3).slice(1), rd = K.rounds(cv, x.date ? +x.date.slice(5, 7) : 4);
    function met(t, no) { return nom.some(function (r) { return str(r[0]) === t && num(r[1]) && (!no || num(r[1]) === no || num(r[2]) === no); }); }
    function from(no) { for (var i = rd.now; i < rd.list.length; i++) if (!met(rd.list[i], no)) return rd.list[i]; return ""; }
    if (x.kind === "in") {
      if (h && !same(h, x)) return stop(p, x.no + "番は、" + h.name + "さんが使っています。空いている番号にしてください");
      if (h) return p;
      var top = Math.max.apply(null, [0].concat(have.map(function (k) { return k.no; }), cv.slice(1).map(function (r) { return num(r[1]); }))), t = rd.ok ? from(0) : "";
      if (x.no <= top) return stop(p, x.no + "番は、前にいた児童の結果とつながります。人間関係分析の「転入・転出」で入れてください");
      if (!t) { p.left.push(rd.ok ? "今年度の残りの回が無いので、入れなくて構いません" : "回の名前が読めません。人間関係分析の「転入・転出」で入れてください"); return p; }
      p.put.push([end + 1, 1, [[x.no, x.name, "", "", x.sex]]], [end + 1, 11, [[t, ""]]]); p.say.push(name(x) + "を足す（" + t + "から在籍）"); return p;
    }
    if (!same(h, x)) return x.kind === "out" ? stop(p, "名簿に、" + name(x) + "がいません") : p;
    if (x.kind === "unout") { if (str(h.row[11])) { p.cells.push([h.at, 12, ""]); p.say.push("転出を取り消す"); } return p; }
    if (x.kind === "unin") {
      if (nom.some(function (r) { return num(r[1]) === x.no || num(r[2]) === x.no; })) return stop(p, name(x) + USED);
      if (h.at !== end) return stop(p, "名簿の最後の行ではないので、取り消せません。人間関係分析の「転入・転出」で直してください");
      p.wipe.push([h.at, 1, 1, 5], [h.at, 11, 1, 2]); p.say.push(name(x) + "を名簿から外す"); return p;
    }
    if (str(h.row[11])) return p;
    var last = cv.slice(1).filter(function (r) { return str(r[0]); }).pop() || []; if (str(last[2]).split(/[^0-9０-９]+/).some(function (n) { return num(n) === x.no; })) return p; /* 除外番号に入れてある児童は、もう外れている */
    var q = rd.ok ? from(x.no) : ""; if (!q) { p.left.push(rd.ok ? "今年度の残りの回が無いので、入れなくて構いません" : "回の名前が読めません。人間関係分析の「転入・転出」で入れてください"); return p; }
    p.cells.push([h.at, 12, q]); p.say.push("転出にする（" + q + "から外す）"); return p;
  }
  var APP = { hw: homework, note: note, soc: relation, base: base };
  function plan(id, book, x, me, year) { return APP[id](book, x, me, year); }

  /* 点検：cur＝いまの（終わる）年度。ng＝4月までに直すこと、ok＝確かめたこと */
  function check(id, book, cur) {
    var o = { ng: [], ok: [] }, f;
    /* 無いと4月に止まるシートだけを見る。ほかは、無ければ配る時に飛ばされる */
    function need(list) { var no = list.filter(function (n) { return !tab(book, n); }); if (no.length) o.ng.push("「" + no.join("」「") + "」シートがありません。アプリを一度開いてから、もう一度点検してください。それでも出る時は、ちがうスプレッドシートかもしれません"); return !no.length; }
    function edit(list) { var no = list.filter(function (n) { var s = tab(book, n); return s && !s.getRange(1, 1, Math.max(1, s.getLastRow()), Math.max(1, s.getLastColumn())).canEdit(); }); if (no.length) o.ng.push("「" + no.join("」「") + "」シートを直す権限がありません（保護されているか、見るだけの共有です）"); }
    function folds() {
      f = K.fold(id, book, cur);
      if (f.half.length) o.ng.push("控えの「" + f.half.join("」「") + "」シートが空です。作りかけなので、そのシートを消してください");
      if (f.odd.length) o.ng.push("「" + f.odd.map(function (n) { return n + "_" + cur; }).join("」「") + "」シートがもうあり、いまの中身と違います。このままでは4月に止まるので、要らなければシートの名前を変えてください");
    }
    if (id === "hw" && need(["名簿", "記録"])) {
      edit(["名簿", "転入転出", "免除", "座席"]); folds();
      if (K.lastUsed(book, cur + 1) !== cur) o.ok.push(cur + "年度の記録がまだ無いので、控えは作られません");
      else if (tab(book, "名簿_" + cur) && !f.half.length && !K.twin(tab(book, "名簿"), tab(book, "名簿_" + cur))) o.ng.push("「名簿_" + cur + "」シートがもうあり、いまの名簿と違います。このままでは新しい控えが作られないので、要らなければシートの名前を変えてください");
    }
    if (id === "note" && need(["名簿", "記録", "設定"])) {
      var y = K.noteYear(book); edit(["名簿", "記録", "確定", "メモ", "設定", "単元マスタ"]);
      if (y > cur) o.ok.push("もう" + y + "年度に進んでいます");
      else { if (y !== cur) o.ng.push("「設定」シートの「年度」が" + (y ? y : "空") + "です。" + cur + "に直してください"); else folds(); }
    }
    if (id === "soc" && need(["名簿", "設定", "指名"])) {
      var s = K.socYear(book); edit(["名簿"]);
      if (!s) o.ng.push("スプレッドシートの名前に年度がありません。名前に「" + cur + "年度」と入れてください"); else if (s < cur) o.ng.push(s + "年度のシートが登録されています。今年度のシートのURLを登録し直してください");
    }
    if (id === "base") {
      var b = K.baseRead(book), prev = tab(book, "roster_" + cur), v = b.v.length; edit(["roster"]);
      if (v > 1 && tab(book, "roster").getRange(1, 1, v, b.w).getFormulas().some(function (r) { return r.some(Boolean); })) o.ng.push("「roster」が数式で作られているので、入れ替えられません。値に直してください");
      if (prev) o.ng.push("「roster_" + cur + "」シートがもうあります。このままでは新しい控えが作られないので、要らなければシートの名前を変えてください");
      if (!b.all.length) o.ng.push("「roster」に児童がいません");
    }
    return o;
  }
  return { plan: plan, check: check };
})(HubRoster.kit);

/* 児童1人の転入・転出。x = { kind, no, name, kana, sex, mail, date }
     kind … out＝転出（date は最後に登校する日）／in＝転入（date は最初に登校した日）／unout・unin＝その取り消し
     go   … null＝見せるだけ／{ アプリ: 見せた時の印 }＝書く。名簿を配る時（apiRosterRun）と同じ約束
   校務盤の名簿の mv に { r:その児童の行, in, out } を残す。日付が先でも、その日まではグループ分けなどに出し続けるため */
function apiRosterMove(x, go) {
  var props = PropertiesService.getUserProperties(), all = props.getProperties(), now = new Date(), y = hubYear_(now), was = hubRoster_(all), K = HubRoster.kit;
  if (!was || was.fy !== y.fy) throw new Error("先に、今年度の名簿を貼ってください。");
  x = x || {}; var kind = String(x.kind), no = K.num(x.no), date = K.day(x.date), undo = /^un/.test(kind), mv = was.mv || [], kept = mv.filter(function (m) { return m.r[0] === no; })[0], row = was.rows.filter(function (r) { return r[0] === no; })[0] || (kept && kept.r);
  if (["out", "in", "unout", "unin"].indexOf(kind) < 0) throw new Error("操作が読めません。");
  if (!no) throw new Error(kind === "out" ? "児童を選んでください。" : "番号を、数字で入れてください。");
  if (!undo) { if (!date) throw new Error("日付を入れてください。"); if (date < y.fy + "-04-01" || date > (y.fy + 1) + "-03-31") throw new Error("今年度の日付を入れてください。"); } else date = "";
  if (kind === "in") {
    var one = HubRoster.clean({ grade: was.grade, cls: was.cls, rows: [[no, x.name, x.kana, x.sex, x.mail]] }).rows[0];
    if (String(x.mail || "").trim() && !one[4]) throw new Error("メールの形が違います。");
    if (row && K.key(row[1]) !== K.key(one[1])) throw new Error(no + "番は、" + row[1] + "さんが使っています。空いている番号を入れてください。");
    if (one[4] && was.rows.some(function (r) { return r[0] !== no && r[4] === one[4]; })) throw new Error("同じメールの児童が、もう名簿にいます。");
    row = one;
  }
  if (!row) throw new Error(no + "番の児童が、名簿にいません。");
  var c = { kind: kind, no: no, name: row[1], kana: row[2], sex: row[3], mail: row[4], date: date }, o = hubBooks_(hubGive_(all), y.fy, props);
  var lock = LockService.getUserLock(); if (go && !lock.tryLock(10000)) throw new Error("ほかの画面が反映しています。少し待って、もう一度押してください。");
  try {
    var out = hubEach_(o, go, function (id, book) { return HubMove.plan(id, book, c, was, y.fy); });
    if (go) {
      var sent = was.sent || {}; out.forEach(function (a) { if (a.stop || a.n) delete sent[a.id]; });
      var next = { r: row, in: kept ? kept.in : "", out: kept ? kept.out : "" }, rest = mv.filter(function (m) { return m.r[0] !== no; });
      if (kind === "in" || kind === "out") next[kind] = date; else next[kind.slice(2)] = "";
      was.mv = next.in || next.out ? rest.concat([next]) : rest; was.sent = sent;
      was.rows = was.rows.filter(function (r) { return r[0] !== no; }).concat(kind === "unin" ? [] : [row]).sort(function (a, b) { return a[0] - b[0]; });
      hubRosKeep_(props, was);
    }
  } finally { if (go) lock.releaseLock(); }
  return { x: c, apps: out, mv: hubMoves_(was), boot: hubBoot_() };
}

/* 年度替わりの前の点検。1件も書かない。1〜3月は来る4月、4月より後は、今年度の名簿をまだ貼っていなければこの4月、貼ってあれば次の4月に向けて見る */
function apiYearCheck() {
  var all = PropertiesService.getUserProperties().getProperties(), y = hubYear_(new Date()), r = hubRoster_(all), cur = y.month > 3 && r && r.fy < y.fy ? y.fy - 1 : y.fy;
  return { year: cur + 1, apps: hubGive_(all).map(function (a) {
    var o = { id: a.id, name: HUB_GIVE[a.id], ng: [], ok: [] }, book;
    if (!a.sheet) { o.none = true; return o; }
    try { book = SpreadsheetApp.openById(a.sheet); } catch (e) { o.ng.push(hubWhy_(e, "編集する")); return o; }
    try { var c = HubMove.check(a.id, book, cur); o.ng = c.ng; o.ok = c.ok; } catch (e) { o.ng.push(String(e && e.message || e).slice(0, 200)); }
    return o;
  }) };
}
