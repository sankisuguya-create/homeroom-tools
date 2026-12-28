/* 名簿：先生が校務盤に1回貼ると、登録してある各アプリの「名簿」シートへ配る。
   校務盤がほかのアプリに書くのは、ここ（HubRoster.write）と、席を届ける seat.gs だけ。書くのは名簿のシート（人間関係分析は、在籍の番号を持つ「設定」も。宿題チェックは、転入・転出を持つ「転入転出」も）と、
   年度替わりの控え（<名前>_<年度>）・人間関係分析の今年度の新しいファイルと、その行き先を書く「次の年度」シートだけで、
   必ず「何が変わるか」を先に見せ、先生が押した時に、見せた物と同じ変更だけを書く。
   正本は先生のユーザーのプロパティ roster：{ v, fy, grade, cls, at, rows:[[番号, 氏名, よみ, 性別, メール]], sent:{ アプリ: 届いた版 } } */
var HUB_GIVE = { hw: "宿題チェック", note: "ノート評価", soc: "人間関係分析", base: "学習BASE" };

var HubRoster = (function () {
  function str(v) { return String(v == null ? "" : v).trim(); }
  function num(v) { var s = str(v).normalize("NFKC").replace(/[組番年]$/, ""); return /^\d{1,2}$/.test(s) ? Number(s) : 0; }
  function key(s) { return str(s).normalize("NFKC").replace(/\s+/g, ""); }
  function mail(v) { var s = str(v).normalize("NFKC").toLowerCase(); return /^[a-z0-9_][a-z0-9._+\-]*@[a-z0-9][a-z0-9.\-]*$/.test(s) ? s : ""; } /* 式（= や + で始まる物）や、メールでない物は入れない */
  function text(v, n) { return str(v).replace(/\s+/g, " ").replace(/^[=+\-@']+/, "").slice(0, n); } /* 式として働く文字を先頭に残さない */

  /* 画面から来た名簿を、決まった形だけに作り直す */
  function clean(o) {
    var seen = {}, rows = (Array.isArray(o && o.rows) ? o.rows : []).map(function (r) {
      var no = num(r[0]), name = text(r[1], 40), sex = str(r[3]);
      if (!no || !name) throw new Error("番号か氏名の読めない行があります。");
      if (seen[no]) throw new Error(no + "番が2回あります。"); seen[no] = 1;
      return [no, name, text(r[2], 60), sex === "男" || sex === "女" ? sex : "", mail(r[4])];
    }).sort(function (a, b) { return a[0] - b[0]; });
    if (!rows.length) throw new Error("児童が1人も読めませんでした。");
    if (rows.length > 60) throw new Error("1つの学級の名簿だけを貼ってください（60人まで）。");
    var g = num(o.grade), c = num(o.cls);
    if (!(g >= 1 && g <= 6) || !c) throw new Error("学年と組を入れてください。");
    return { grade: g, cls: c, rows: rows };
  }

  /* いまの名簿と、配る名簿をくらべる。have = [{ no, name, mail }]。番号は記録をつなぐ鍵なので、番号がずれる変更は shift として止める */
  function compare(have, rows) {
    var by = {}, at = {}, wantAt = {}, o = { add: [], fix: [], mail: [], extra: [], shift: [], same: 0, clash: 0 };
    have.forEach(function (h) { by[h.no] = h; at[key(h.name)] = h.no; });
    rows.forEach(function (r) { wantAt[key(r[1])] = r[0]; });
    rows.forEach(function (r) {
      var h = by[r[0]], k = key(r[1]);
      if (!h) { if (at[k]) o.shift.push(r); else o.add.push(r); return; }
      if (key(h.name) !== k) { o.clash++; if (at[k] || wantAt[key(h.name)]) o.shift.push(r); else o.fix.push({ r: r, h: h }); }
      else { o.same++; if (/\s/.test(r[1]) && !/\s/.test(str(h.name))) o.fix.push({ r: r, h: h }); }
      if (r[4] && !h.mail) o.mail.push({ r: r, h: h });
    });
    have.forEach(function (h) { if (!rows.some(function (r) { return r[0] === h.no; })) o.extra.push(h); });
    o.swap = have.length > 0 && o.clash + o.shift.length > o.same; /* 半分より多く違えば、別の学級か、去年の名簿 */
    return o;
  }

  function tab(book, name, must) { var s = book.getSheetByName(name); if (!s && must) throw new Error("「" + name + "」シートがありません。ちがうスプレッドシートかもしれません"); return s; }
  function grid(s, wide) { var last = s ? s.getLastRow() : 0; return last < 1 ? [] : s.getRange(1, 1, last, Math.max(1, wide || s.getLastColumn())).getDisplayValues(); }
  function kids(v, col) { /* col = { no, name, mail } 列の番号（0から） */
    var out = []; v.forEach(function (r, i) { var no = num(r[col.no]), name = str(r[col.name]); if (i && no && name) out.push({ at: i + 1, no: no, name: name, mail: mail(col.mail < 0 ? "" : r[col.mail]), row: r }); }); return out;
  }
  function tail(v, col) { var n = 1; v.forEach(function (r, i) { if (col.some(function (c) { return str(r[c]); })) n = i + 1; }); return n; } /* 右の列に数式が並ぶシートでも、名簿の終わりの行を当てる */

  /* アプリごとの差。plan は、変わる所の一覧（書く命令はここでは出さない）
       cells … [行, 列, 値]／rows … 足す行と、その始まりの行・列／wipe … 先に空ける範囲 */
  function start() { return { cells: [], put: [], wipe: [], stop: "", left: [], say: [] }; }
  function talk(p, d, whole) {
    if (whole) p.say.push(whole);
    else {
      if (d.add.length) p.say.push(d.add.length + "人を足す" + (d.same ? "（" + d.add.map(function (r) { return r[0] + " " + r[1]; }).slice(0, 3).join("・") + (d.add.length > 3 ? "…" : "") + "）" : ""));
      var ren = d.fix.filter(function (f) { return key(f.r[1]) !== key(f.h.name); }), sp = d.fix.length - ren.length;
      if (ren.length) p.say.push("氏名を直す：" + ren.map(function (f) { return f.r[0] + "番 " + f.h.name + "→" + f.r[1]; }).join("、"));
      if (sp) p.say.push("姓と名の間に空白を入れる：" + sp + "人");
      if (d.mail.length) p.say.push("メールを入れる：" + d.mail.length + "人");
    }
  }
  var SHIFT = "番号と児童の組み合わせが、いまの名簿とずれています。番号で記録をつないでいるので、1件も書かずに止めました";

  /* 転入・転出（4つのアプリで同じ決まり）。名簿の行と記録は消さない。違えば、アプリの側で直せる・取り消せる
       転出 … いままで在籍していて、貼った名簿にいない児童。日付で持つアプリは「最後に登校する日」に前の日（きょう記録があれば、きょう）を入れる
       転入 … 年度の途中（もう記録がある）に、名簿に増えた児童。「最初に登校した日」に、きょうを入れる
       一度に GONE 人より多い時は、名簿の一部だけを貼った・はじめの名簿に抜けがあった疑いがあるので、入れない
       名簿を貼った日より後に転入した児童は、いなくて当たり前なので転出にしない */
  var GONE = 3, IN = "最初に登校した日", OUT = "最後に登校する日";
  function day(v) { var m = /^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/.exec(str(v)); return m ? m[1] + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[3]).slice(-2) : ""; }
  function before(d) { var a = d.split("-").map(Number); return new Date(Date.UTC(a[0], a[1] - 1, a[2] - 1)).toISOString().slice(0, 10); }
  function short(d) { return d.slice(5).split("-").map(Number).join("/"); }
  function span(a, b, year) { var lo = year + "-04-01"; a = day(a); b = day(b); return { a: a >= lo ? a : "", b: b >= lo ? b : "" }; } /* 前の年度の日付は、どのアプリも見ない */
  function who(h) { return h.no + "番 " + h.name; }
  function away(p, name, list) { if (list.length) p.left.push(name + "で転出になっています：" + list.map(who).join("・") + "。在籍しているなら、" + name + "の「転入・転出」で取り消してください"); }
  function many(p, list, what) { if (list.length > GONE) p.left.push("貼った名簿に" + what + list.length + "人がいません（" + list.map(function (h) { return h.no + "番"; }).join("・") + "）。名簿の一部だけを貼っていないか、確かめてください。転出にはしていません"); return list.length > GONE; }
  /* 日付で持つアプリの分。o = { name, rows, get(番号) → { a, b }, came(児童) → きょう記録があるか, used }。返す：{ out:[{ h, x, day }], in:[番号] } */
  function dates(p, d, year, when, o) {
    away(p, o.name, o.rows.filter(function (r) { var b = o.get(r[0]).b; return b && b < when.today; }).map(function (r) { return { no: r[0], name: r[1] }; }));
    var gone = d.extra.filter(function (h) { var x = o.get(h.no); return !x.b && !(x.a && x.a >= when.at); }), eve = before(when.today), res = { out: [], in: [] }; /* 転出を入れてある児童は、残っているのが正しい */
    if (gone.length && !many(p, gone, "")) res.out = gone.map(function (h) { var x = o.get(h.no); return { h: h, x: x, day: eve < year + "-04-01" || x.a > eve || o.came(h) ? when.today : eve }; });
    if (o.used && d.same && d.add.length && d.add.length <= GONE) res.in = d.add.map(function (r) { return r[0]; }).filter(function (n) { return !o.get(n).a; });
    return res;
  }
  function tell(p, m) {
    if (m.in.length) p.say.push("転入にする：" + m.in.map(function (n) { return n + "番"; }).join("・") + "（" + IN + " " + short(m.today) + "）");
    if (m.out.length) p.say.push("転出にする：" + m.out.map(function (g) { return who(g.h) + "（最後に登校した日 " + short(g.day) + "）"; }).join("・"));
  }
  function leave(book, p, d, rows, year, when, used) {
    var s = tab(book, "転入転出"), v = grid(s, 3), mv = {}, came = {};
    v.forEach(function (r, i) { if (i && num(r[0])) { var x = span(r[1], r[2], year); x.at = i + 1; mv[num(r[0])] = x; } });
    if (d.extra.length) grid(tab(book, "記録"), 11).forEach(function (r) { if (day(r[0]) === when.today && r.slice(2).some(function (c) { return str(c).charAt(0) === "○"; })) came[num(r[1])] = 1; });
    var m = dates(p, d, year, when, { name: "宿題チェック", rows: rows, used: used, get: function (n) { return mv[n] || { a: "", b: "" }; }, came: function (h) { return came[h.no]; } }); m.today = when.today;
    if (!m.out.length && !m.in.length) return;
    if (!s) { p.left.push("転入・転出を入れられませんでした。宿題チェックを一度開いてから、もう一度反映してください"); return; }
    var end = Math.max(1, tail(v, [0, 1, 2]));
    p.move = m.out.map(function (g) { return [g.h.no, g.x.a, g.day]; }).concat(m.in.map(function (n) { return [n, when.today, ""]; })).map(function (l) { var x = mv[l[0]]; return [x ? x.at : ++end, 1, [l]]; });
    tell(p, m);
  }

  /* 年度替わり：前の年度の控えを作り、年度で入れ替わるシートを空ける。宿題チェックとノート評価で同じ決まり。
     控えは <名前>_<年度>。各アプリの「年度」の欄は、この控えを読む（宿題チェックの README・ノート評価の Year.gs と、シートの並びを合わせる）
       空けるのは、控えができている（中身が同じ）シートだけ。途中で止まっても、もう一度反映すれば続きから進む
       控えと中身の違うシートは空けず、f.odd に入れて呼んだ側に任せる */
  var FOLD = { hw: { keep: ["名簿", "転入転出", "免除", "座席", "品目"], empty: ["転入転出", "免除", "座席"] }, note: { keep: ["名簿", "記録", "確定", "メモ", "教科マスタ", "単元マスタ", "設定"], empty: ["記録", "確定", "メモ"] } };
  function twin(a, b) { return JSON.stringify(grid(a)) === JSON.stringify(grid(b)); }
  function fold(id, book, y) {
    var f = { y: y, copy: [], clear: [], odd: [], half: [] };
    FOLD[id].keep.forEach(function (n) {
      var s = tab(book, n), c = tab(book, n + "_" + y), last = s ? s.getLastRow() : 0, go = FOLD[id].empty.indexOf(n) >= 0 && last > 1; if (!last) return;
      if (!c) f.copy.push([n, last]); else if (!c.getLastRow()) f.half.push(n + "_" + y); if (!go) return;
      if (!c || twin(s, c)) f.clear.push([n, last]); else f.odd.push(n);
    });
    return f;
  }
  function told(p, name, f) { p.say.push(f.copy.length ? f.y + "年度の控えを作る（「名簿_" + f.y + "」など" + f.copy.length + "枚のシート）" : f.y + "年度の控えは、もうできている"); p.left.push(f.y + "年度は、" + name + "の画面の「年度」で見られます"); }
  /* 持ち上がりでは、番号も氏名も同じ児童のメールを引き継ぐ。別の学級との入れ替えでは、同姓同名を取り違えるので引き継がない */
  function carry(d, have, r) { var h = r[4] || d.swap ? null : have.filter(function (x) { return x.no === r[0] && key(x.name) === key(r[1]); })[0]; return h && h.mail ? r.slice(0, 4).concat(h.mail) : r; }
  function half(f) { return "控えの「" + f.half.join("」「") + "」シートが空です。作りかけなので、そのシートを消してから、もう一度反映してください。1件も書いていません"; }

  function homework(book, me, year, month, when) {
    var s = tab(book, "名簿", 1), v = grid(s, 5), p = start(), old = v.slice(1).some(function (r) { return num(r[0]); });
    var c = old ? { no: 0, name: 1, mail: 2 } : { no: 3, name: 4, mail: 0 }, have = kids(v, c), d = compare(have, me.rows);
    function line(r) { return old ? [r[0], r[1], r[4]] : [r[4], me.grade, me.cls, r[0], r[1]]; }
    var used = grid(tab(book, "記録"), 2).some(function (r) { var m = /^(\d{4})[-\/](\d{1,2})/.exec(str(r[0])); return m && +m[1] - (+m[2] < 4 ? 1 : 0) >= year; });
    /* 前の年度の記録があり、今年度の記録がまだ無く、その年度の控えが無い（または、控えを作った所で止まっている）なら、年度替わり */
    var past = have.length ? lastUsed(book, year) : 0, raised = !old && have.filter(function (h) { return num(h.row[1]) !== me.grade; }).length * 2 > have.length, kept = past && tab(book, "名簿_" + past);
    if (past && !used && (!kept || ((d.swap || d.shift.length || raised) && twin(s, kept)))) {
      p.fold = fold("hw", book, past); if (p.fold.half.length) { p.stop = half(p.fold); return p; }
      p.turn = { keep: "", was: v.length, w: old ? 3 : 5, rows: me.rows.map(function (r) { return line(carry(d, have, r)); }) }; told(p, "宿題チェック", p.fold); p.say.push("名簿を" + me.rows.length + "人に入れ替え、転入・転出・免除・座席を空にする（記録は残る）"); return p;
    }
    /* 持ち上がりで、もう今年度の記録がある時は、控えだけを作る。今年度に入れた免除や座席を消さないため */
    if (past && used && !kept && raised && !d.swap && !d.shift.length) { p.fold = fold("hw", book, past); p.fold.clear = []; if (p.fold.half.length) { p.stop = half(p.fold); return p; } told(p, "宿題チェック", p.fold); p.left.push("今年度の記録がもうあるので、免除・座席はそのままです。要らない物は、宿題チェックで消してください"); }
    if (d.swap || d.shift.length) {
      if (used) { p.stop = d.swap ? "今年度の記録がある、別の学級の名簿が入っています。1件も書かずに止めました" : SHIFT; return p; }
      p.wipe.push([2, 1, Math.max(1, v.length - 1), 5]); p.put.push([2, 1, me.rows.map(line)]); talk(p, d, "名簿を" + me.rows.length + "人に入れ替える（今年度の記録は、まだありません）"); return p;
    }
    d.fix.forEach(function (f) { p.cells.push([f.h.at, c.name + 1, f.r[1]]); });
    d.mail.forEach(function (f) { p.cells.push([f.h.at, c.mail + 1, f.r[4]]); });
    if (d.add.length) p.put.push([tail(v, [0, 1, 3, 4]) + 1, 1, d.add.map(line)]);
    talk(p, d); leave(book, p, d, me.rows, year, when, used);
    var up = old ? [] : have.filter(function (h) { return num(h.row[1]) !== me.grade || num(h.row[2]) !== me.cls; }); /* クラス替えなしの持ち上がりは、氏名が同じでも学年と組だけが変わる */
    if (up.length) { up.forEach(function (h) { p.cells.push([h.at, 2, me.grade], [h.at, 3, me.cls]); }); p.say.push("学年と組を" + me.grade + "年" + me.cls + "組にする"); }
    return p;
  }

  /* 宿題チェックに残っている、いちばん新しい「前の年度」。無ければ 0 */
  function lastUsed(book, year) {
    var top = 0; ["記録", "日の品目"].forEach(function (n) { grid(tab(book, n), 1).forEach(function (r) { var m = /^(\d{4})[-\/](\d{1,2})/.exec(str(r[0])), y = m ? +m[1] - (+m[2] < 4 ? 1 : 0) : 0; if (y < year && y > top) top = y; }); }); return top;
  }

  /* 転入・転出の日付を、名簿の列に入れる。a・b は列（0から）。見出しが無ければ置く */
  function stamp(p, m, head, a, b, d, end) {
    if (!m.out.length && !m.in.length) return;
    if (!str(head[a])) p.cells.push([1, a + 1, IN]); if (!str(head[b])) p.cells.push([1, b + 1, OUT]);
    m.out.forEach(function (g) { p.cells.push([g.h.at, b + 1, g.day]); });
    d.add.forEach(function (r, i) { if (m.in.indexOf(r[0]) >= 0) p.cells.push([end + i, a + 1, m.today]); });
  }

  function confs(book) { return grid(tab(book, "設定"), 2); }
  function noteYear(book) { var y = confs(book).filter(function (r) { return str(r[0]) === "年度"; })[0]; return y ? Number(y[1]) || 0 : 0; }
  function noteLate(book, year) { var n = noteYear(book); return !!n && n < year; }
  /* 人間関係分析は、年度ごとに別のファイル。前の年度のファイルに「次の年度」シートを置いて、新しいファイルを指す（形は人間関係分析の markNext_ と同じ。
     読むのも両方：校務盤が作れば人間関係分析が、人間関係分析で作れば校務盤が、新しいファイルに付いて行く） */
  var NEXT = "次の年度";
  function socYear(book) { var m = /(\d{4})年度/.exec(book.getName()); return m ? +m[1] : 0; }
  function socOld(book, year) { var y = socYear(book); return y && y < year ? y : 0; }
  function socLate(book, year) { var y = socOld(book, year); return y ? y + "年度のシートです。校務盤の「名簿」で今年度の名簿を配ると、今年度のシートができます" : ""; }
  function socNext(book, year) { return socOld(book, year) ? str((grid(tab(book, NEXT), 2)[1] || [])[1]) : ""; }
  var SOC = { "名簿": ["出席番号", "氏名", "表示名（任意・図用）", "匿名ラベル（分析用）", "性別（男・女／任意）"], "設定": ["学期", "最大出席番号", "除外番号（欠番・転出／カンマ区切り）"], "指名": ["学期", "指名する番号(A)", "指名される番号(B)"] };
  /* まだ無い今年度のファイルを、見出しだけの物に見立てて、置く物を決める */
  function socTurn(book, me, year, month, when) {
    var y = socOld(book, year), have = kids(grid(tab(book, "名簿"), 12), { no: 0, name: 1, mail: -1 }), d = compare(have, me.rows), unit = str((grid(tab(book, "設定"), 6)[1] || [])[5]) === "月" ? "月" : "", was = {};
    if (!d.swap) have.forEach(function (h) { was[h.no + key(h.name)] = h.row; }); /* 持ち上がりでは、同じ児童の表示名と性別を引き継ぐ */
    function old(r) { return was[r[0] + key(r[1])] || []; }
    var blank = { getName: function () { return year + "年度"; }, getSheetByName: function (n) { var v = SOC[n] && [SOC[n].slice()]; if (!v) return null; if (n === "設定" && unit) v = [v[0].concat("", "", "調査の区切り（学期／月）"), ["", "", "", "", "", unit]];
      return { getLastRow: function () { return v.length; }, getLastColumn: function () { return v[0].length; }, getRange: function (a, b, h, w) { return { getDisplayValues: function () { return v.map(function (r) { var o = []; for (var i = 0; i < w; i++) o.push(r[i] || ""); return o; }); } }; } }; } };
    var p = relation(blank, { grade: me.grade, cls: me.cls, rows: me.rows.map(function (r) { return [r[0], r[1], r[2], r[3] || str(old(r)[4]), ""]; }) }, year, month, when);
    p.put[0][2].forEach(function (r) { r[2] = str(old(r)[2]); });
    p.born = { title: "ソシオメトリ分析（" + year + "年度）", year: year, unit: unit };
    p.say = [year + "年度の新しいシートを作り、名簿" + me.rows.length + "人を置く（" + y + "年度のシートは、そのまま残る）"];
    p.left.push("人間関係分析は、次に開いた時から新しいシートになります。" + y + "年度は、上の段の「年度」で見られます"); return p;
  }
  /* 作ってすぐ、前の年度のファイルに書き残す。この後で止まっても、次は同じファイルに続きを置く */
  function socBorn(book, b) {
    var n = SpreadsheetApp.create(b.title), m;
    n.getSheets()[0].setName("名簿"); /* 作った時からある空のシートを使う（校務盤は、シートを消す命令を持たない） */
    Object.keys(SOC).forEach(function (k) { put(tab(n, k) || n.insertSheet(k), [1, 1, [SOC[k]]]); });
    if (b.unit) put(n.getSheetByName("設定"), [1, 6, [["調査の区切り（学期／月）"], [b.unit]]]);
    SpreadsheetApp.flush();
    m = tab(book, NEXT) || book.insertSheet(NEXT); put(m, [1, 1, [["年度", "シートのID"], [b.year, n.getId()]]]); SpreadsheetApp.flush(); return n;
  }
  function late(id, book, year) { return id === "soc" ? socLate(book, year) : ""; }
  /* ノート評価の年度を進める。ノート評価のメニュー「年度を保存して進める」（Year.gs の archiveYear）と同じ結果にする */
  function noteTurn(book, me, year, when, p, v, d, have) {
    var y = noteYear(book), f = p.fold = fold("note", book, y), cv = confs(book), end = Math.max(1, tail(cv, [0, 1])), set = { "年度": year, "最終保存年度": y, "最終保存日時": when.today }, title = me.grade + "年" + me.cls + "組";
    if (f.half.length) { p.stop = half(f); return p; }
    if (f.odd.length) { p.stop = "「" + f.odd[0] + "_" + y + "」シートがもうあり、いまの「" + f.odd[0] + "」と中身が違います。記録を失わないよう、1件も書かずに止めました"; return p; }
    if (cv.some(function (r) { return str(r[0]) === "学級" && /^\d{1,2}年\d{1,2}組$/.test(str(r[1])) && str(r[1]) !== title; })) { set["学級"] = title; p.say.push("学級名を" + title + "にする"); }
    /* 年度は最後に進める。先に進めると、途中で止まった時に、残りの記録が新しい年度の物に見える */
    f.conf = ["学級", "最終保存年度", "最終保存日時", "年度"].filter(function (k) { return set[k] !== undefined; }).map(function (k) { var at = 0; cv.forEach(function (r, i) { if (i && str(r[0]) === k) at = i + 1; }); return [at || ++end, 1, [[k, set[k]]]]; });
    var mail = cv.map(function (r, i) { return str(r[0]) === "教師メール" ? i + 1 : 0; }).filter(Boolean); if (mail.length && f.copy.some(function (c) { return c[0] === "設定"; })) f.blank = mail; /* 控えに、教師のメールは要らない */
    var u = tab(book, "単元マスタ"); if (u && u.getLastRow() > 1 && /評価/.test(str((grid(u, 7)[0] || [])[6]))) f.unrate = u.getLastRow() - 1; /* 「児童に見せている」を、新しい学級に持ち越さない */
    var log = tab(book, "運用ログ"); if (log) f.log = [when.today, "年度保存", y, "教師", "校務盤から。控え" + f.copy.length + "枚"];
    p.turn = { keep: "", was: v.length, w: 6, rows: me.rows.map(function (r) { r = carry(d, have, r); return ["k" + year + "n" + ("0" + r[0]).slice(-2), r[0], r[1], r[4], "", ""]; }) };
    told(p, "ノート評価", f); p.say.push("年度を" + year + "年度に進め、名簿を" + me.rows.length + "人に入れ替える（記録・評定・メモは控えに移る）");
    var n = grid(tab(book, "記録"), 5).filter(function (r, i) { return i && day(r[4]) >= year + "-04-01"; }).length; if (n) p.left.push("4月1日より後に書いた記録が" + n + "件あります。これも" + y + "年度の控えに入ります");
    p.left.push("単元と評定の決め方は、" + y + "年度のまま残ります。学年が変わった時は、ノート評価の「設定」で直してください"); return p;
  }
  function note(book, me, year, month, when) {
    var s = tab(book, "名簿", 1), v = grid(s, 6), p = start(), c = { no: 1, name: 2, mail: 3 }, have = kids(v, c), d = compare(have, me.rows), ids = {};
    if (!/児童ID/.test(str((v[0] || [])[0]))) throw new Error("「名簿」の見出しが違います。ちがうスプレッドシートかもしれません");
    if (noteLate(book, year)) return noteTurn(book, me, year, when, p, v, d, have);
    v.forEach(function (r) { ids[str(r[0])] = 1; });
    var title = me.grade + "年" + me.cls + "組"; confs(book).forEach(function (r, i) { if (str(r[0]) === "学級" && /^\d{1,2}年\d{1,2}組$/.test(str(r[1])) && str(r[1]) !== title) { p.conf = [[i + 1, 2, [[title]]]]; p.say.push("学級名を" + title + "にする"); } });
    function line(r) { var b = "k" + year + "n" + ("0" + r[0]).slice(-2), id = b, i = 2; while (ids[id]) id = b + "x" + i++; ids[id] = 1; return [id, r[0], r[1], r[4]]; }
    var rec = tab(book, "記録"), used = !!rec && rec.getLastRow() > 1;
    if (d.swap || d.shift.length) {
      if (used) { p.stop = d.swap ? "今年度の記録がある、別の学級の名簿が入っています。1件も書かずに止めました" : SHIFT; return p; }
      p.wipe.push([2, 1, Math.max(1, v.length - 1), 6]); p.put.push([2, 1, me.rows.map(line)]); talk(p, d, "名簿を" + me.rows.length + "人に入れ替える（記録は、まだありません）"); return p;
    }
    d.fix.forEach(function (f) { p.cells.push([f.h.at, 3, f.r[1]]); });
    d.mail.forEach(function (f) { p.cells.push([f.h.at, 4, f.r[4]]); });
    var end = tail(v, [0, 1, 2]) + 1; if (d.add.length) p.put.push([end, 1, d.add.map(line)]);
    var log = d.extra.length ? grid(rec, 6) : [], by = {}; have.forEach(function (h) { by[h.no] = span(h.row[4], h.row[5], year); });
    var m = dates(p, d, year, when, { name: "ノート評価", rows: me.rows, used: used, get: function (n) { return by[n] || { a: "", b: "" }; }, came: function (h) { return log.some(function (r) { return str(r[1]) === str(h.row[0]) && day(r[4]) === when.today && h.mail && mail(r[5]) === h.mail; }); } }); m.today = when.today;
    talk(p, d); tell(p, m); stamp(p, m, v[0], 4, 5, d, end); return p;
  }

  /* 人間関係分析：指名を入れる前なら、名簿と在籍（設定の最大番号・除外番号）をまとめて置く。
     転入・転出は「どの回（学期か月）から」で持つ（名簿の K・L 列）。回は、いまの回から先で、
       転出 … その児童の指名（した・された）がまだ無い、いちばん早い回。入力済みの回の結果は変わらない
       転入 … まだだれの指名も無い、いちばん早い回
     年度の終わりまでに当てはまる回が無ければ、転出は入れなくてよい（もう調査が無い）。転入はアプリの側で入れてもらう */
  function rounds(cv, month) {
    var names = cv.slice(1).map(function (r) { return str(r[0]); }).filter(Boolean), kind = str((cv[1] || [])[5]) || (names.length && names.every(function (n) { return /^\d{1,2}月$/.test(n); }) ? "月" : "学期");
    var list = kind === "月" ? [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3].map(function (m) { return m + "月"; }) : ["1学期", "2学期", "3学期"];
    return { list: list, now: list.indexOf(kind === "月" ? month + "月" : month >= 4 && month <= 8 ? "1学期" : month >= 9 ? "2学期" : "3学期"), ok: names.every(function (n) { return list.indexOf(n) >= 0; }) };
  }
  function relation(book, me, year, month, when) {
    var s = tab(book, "名簿", 1), conf = tab(book, "設定", 1), v = grid(s, 12), p = start(), c = { no: 0, name: 1, mail: -1 }, have = kids(v, c);
    var rows = me.rows.map(function (r) { return r.slice(0, 4).concat(""); }), d = compare(have, rows), sex = [];
    if (socOld(book, year)) return socTurn(book, me, year, month, when);
    var nom = grid(tab(book, "指名", 1), 3).slice(1), used = nom.some(function (r) { return num(r[1]); }), cv = grid(conf, 6), rd = rounds(cv, month), met = {};
    nom.forEach(function (r) { var o = met[str(r[0])] = met[str(r[0])] || {}; if (num(r[1])) { o.any = 1; o[num(r[1])] = 1; if (num(r[2])) o[num(r[2])] = 1; } });
    function from(k) { for (var i = rd.now; i < rd.list.length; i++) if (!(met[rd.list[i]] || {})[k]) return rd.list[i]; return ""; }
    var last = cv.slice(1).filter(function (r) { return str(r[0]); }).pop() || [], off = {}; str(last[2]).split(/[^0-9０-９]+/).forEach(function (x) { if (num(x)) off[num(x)] = 1; });
    /* 転出にする児童。もう転出か、最後の回の除外番号に入っている児童は除く。貼り直していない時は、アプリの側で転入を入れた児童も除く */
    function leavers() {
      away(p, "人間関係分析", have.filter(function (h) { var i = rd.list.indexOf(str(h.row[11])); return i >= 0 && i <= rd.now && rows.some(function (r) { return r[0] === h.no; }); }));
      var g = d.extra.filter(function (h) { return !str(h.row[11]) && !off[h.no] && !(when.at < when.today && str(h.row[10])); });
      if (!g.length || many(p, g, "")) return [];
      if (!rd.ok) { p.left.push("回の名前が読めないので、転出にしていません：" + g.map(who).join("・") + "。人間関係分析の「転入・転出」で入れてください"); return []; }
      g = g.map(function (h) { return { h: h, term: from(h.no) }; }).filter(function (x) { return x.term; });
      if (g.length) p.say.push("転出にする：" + g.map(function (x) { return who(x.h) + "（" + x.term + "から外す）"; }).join("・")); return g;
    }
    rows.forEach(function (r) { var h = have.filter(function (x) { return x.no === r[0] && key(x.name) === key(r[1]); })[0]; if (h && r[3] && !str(h.row[4])) sex.push({ h: h, r: r }); });
    if (used) {
      if (d.swap) { p.stop = socYear(book) ? "今年度のシートに、別の学級の指名が入っています。1件も書いていません" : "前の学級の指名が入っていて、シートの名前に年度がありません。スプレッドシートの名前に「" + (year - 1) + "年度」と入れてから、もう一度開くと、今年度のシートを作れます。1件も書いていません"; return p; }
      if (d.shift.length) { p.stop = SHIFT; return p; }
      var top = Math.max.apply(null, [0].concat(have.map(function (h) { return h.no; }), cv.slice(1).map(function (r) { return num(r[1]); }))), t = rd.ok ? from("any") : "";
      var into = t && d.add.length <= GONE && d.same ? d.add.filter(function (r) { return r[0] > top; }) : [], hand = d.add.filter(function (r) { return into.indexOf(r) < 0; }), end = tail(v, [0, 1]) + 1; /* 前からある番号は、その回の結果で別の児童を指すので使わない */
      if (hand.length) p.left.push("転入は、人間関係分析の「転入・転出」で入れてください：" + hand.map(function (r) { return r[0] + "番 " + r[1]; }).join("・"));
      if (into.length) { p.put.push([end, 1, into.map(function (r) { return [r[0], r[1], "", "", r[3]]; })], [end, 11, into.map(function () { return [t, ""]; })]); }
      d.add = []; d.fix.forEach(function (f) { p.cells.push([f.h.at, 2, f.r[1]]); });
      sex.forEach(function (x) { p.cells.push([x.h.at, 5, x.r[3]]); });
      talk(p, d); if (sex.length) p.say.push("性別を入れる：" + sex.length + "人"); if (into.length) p.say.push("転入にする：" + into.map(function (r) { return r[0] + "番 " + r[1]; }).join("・") + "（" + t + "から在籍）");
      leavers().forEach(function (x) { p.cells.push([x.h.at, 12, x.term]); }); return p;
    }
    var terms = cv.map(function (r, i) { return { at: i + 1, name: str(r[0]), max: num(r[1]), out: str(r[2]) }; }).slice(1).filter(function (t) { return t.name; });
    var max = rows[rows.length - 1][0], gone = []; for (var i = 1; i <= max; i++) if (!rows.some(function (r) { return r[0] === i; })) gone.push(i); gone = gone.join(", ");
    var stay = !d.swap && !d.shift.length ? d.extra : [], quit = {}; if (stay.length) leavers().forEach(function (x) { quit[x.h.no] = x.term; });
    if (stay.length) max = Math.max(max, stay[stay.length - 1].no);
    var fresh = !terms.length || terms.some(function (t) { return t.max !== max; });
    if (!d.add.length && !d.fix.length && !d.swap && !d.shift.length && !sex.length && !fresh && !Object.keys(quit).length) return talk(p, d), p;
    var all = rows.map(function (r) { var h = have.filter(function (x) { return key(x.name) === key(r[1]); })[0], q = h ? h.row : []; return { no: r[0], a: [r[0], r[1], str(q[2]), str(q[3]), r[3] || str(q[4])], b: [str(q[10]), str(q[11])] }; })
      .concat(stay.map(function (h) { return { no: h.no, a: [h.no, h.name, str(h.row[2]), str(h.row[3]), str(h.row[4])], b: [str(h.row[10]), quit[h.no] || str(h.row[11])] }; })).sort(function (a, b) { return a.no - b.no; });
    var n = Math.max(1, tail(v, [0, 1]) - 1);
    p.wipe.push([2, 1, n, 5], [2, 11, n, 2]); p.put.push([2, 1, all.map(function (x) { return x.a; })], [2, 11, all.map(function (x) { return x.b; })]);
    if (fresh) p.conf = terms.length ? terms.map(function (t) { return [t.at, 1, [[t.name, max, gone]]]; }) : [[2, 1, [[str((cv[1] || [])[5]) === "月" ? month + "月" : month >= 4 && month <= 8 ? "1学期" : month >= 9 ? "2学期" : "3学期", max, gone]]]];
    talk(p, d, "名簿" + rows.length + "人と、在籍の番号を置く（指名は、まだありません）");
    return p;
  }

  /* 学習BASE：学校のほかの学級と一緒に使う名簿なので、この学級の行を足す・直すだけ。入れ替えはしない。学習者IDには触らない（空の行は、学習BASEが自分で付ける） */
  var HEAD = { lid: ["学習者ID", "lid"], mail: ["メール", "email", "mail"], grade: ["学年"], cls: ["組"], no: ["番号"], sei: ["姓"], mei: ["名"], seiKana: ["せい"], meiKana: ["めい"], name: ["氏名", "名前"], in: [IN], out: [OUT] };
  function baseRead(book, name) {
    var s = tab(book, name || "roster", 1), v = grid(s), c = {}, head = (v[0] || []).map(str);
    Object.keys(HEAD).forEach(function (k) { c[k] = -1; HEAD[k].forEach(function (h) { if (c[k] < 0) c[k] = head.indexOf(h); }); });
    if (c.mail < 0 || c.grade < 0 || c.cls < 0 || c.no < 0 || (c.sei < 0 && c.name < 0)) throw new Error("「roster」の見出しが読めません。ちがうスプレッドシートかもしれません");
    var all = [];
    v.forEach(function (r, i) {
      if (!i) return; var name = c.sei >= 0 && str(r[c.sei]) ? (str(r[c.sei]) + " " + (c.mei < 0 ? "" : str(r[c.mei]))).trim() : c.name >= 0 ? str(r[c.name]) : "";
      if (name || mail(r[c.mail])) all.push({ at: i + 1, no: num(r[c.no]), name: name, mail: mail(r[c.mail]), grade: num(r[c.grade]), cls: num(r[c.cls]), row: r });
    });
    return { v: v, c: c, all: all, w: head.length };
  }
  function two(t) { var a = str(t).split(/\s+/); return [a[0] || "", a.slice(1).join(" ")]; }
  function fill(c, o, r) { var n = two(r[1]), y = two(r[2]); if (c.sei >= 0) { o[c.sei] = n[0]; if (c.mei >= 0) o[c.mei] = n[1]; } else o[c.name] = r[1]; if (y[1]) { if (c.seiKana >= 0) o[c.seiKana] = y[0]; if (c.meiKana >= 0) o[c.meiKana] = y[1]; } return o; }
  function day2(b, row, year) { return span(b.c.in < 0 ? "" : row[b.c.in], b.c.out < 0 ? "" : row[b.c.out], year); }
  function marks(p, b, m, d, end) { var a = b.c.in < 0 ? b.w : b.c.in, z = b.c.out < 0 ? b.w + (b.c.in < 0 ? 1 : 0) : b.c.out; stamp(p, m, b.v[0], a, z, d, end); }
  function base(book, me, year, month, when) {
    var b = baseRead(book), c = b.c, p = start(), have = [], other = [];
    b.all.forEach(function (x) { (x.grade === me.grade && x.cls === me.cls ? have : other).push(x); });
    var known = have.filter(function (x) { return x.no && x.name; }), d = compare(known, me.rows), names = {}, mails = {}; other.forEach(function (x) { names[key(x.name)] = 1; if (x.mail) mails[x.mail] = x; });
    if (d.swap || (!known.length && me.rows.filter(function (r) { return names[key(r[1])]; }).length * 2 > me.rows.length)) { p.stop = "学習BASEの名簿が、前の年度のままのようです。校務システムの全校の名簿（1〜6年）を貼ると、前の年度の名簿を残して、全学級を入れ替えます。1件も書いていません"; return p; }
    if (d.shift.length) { p.stop = SHIFT; return p; }
    var dup = d.add.filter(function (r) { return r[4] && (mails[r[4]] || have.some(function (x) { return x.mail === r[4]; })); });
    if (dup.length) { p.stop = "同じメールの児童が、学習BASEの別の行にいます：" + dup.map(function (r) { return r[0] + "番"; }).join("・") + "。1件も書いていません"; return p; }
    function filled(o, r) { return fill(c, o, r); }
    d.fix.forEach(function (f) { var o = filled({}, f.r.slice(0, 2).concat("")); Object.keys(o).forEach(function (k) { p.cells.push([f.h.at, +k + 1, o[k]]); }); });
    d.mail = d.mail.filter(function (f) { return !mails[f.r[4]]; });
    d.mail.forEach(function (f) { p.cells.push([f.h.at, c.mail + 1, f.r[4]]); });
    if (d.add.length) p.put.push([b.v.length + 1, 1, d.add.map(function (r) { var o = []; for (var i = 0; i < b.w; i++) o.push(""); o[c.mail] = r[4]; o[c.grade] = me.grade; o[c.cls] = me.cls; o[c.no] = r[0]; return filled(o, r); })]);
    var by = {}; known.forEach(function (h) { by[h.no] = day2(b, h.row, year); });
    var m = dates(p, d, year, when, { name: "学習BASE", rows: me.rows, used: month !== 4, get: function (n) { return by[n] || { a: "", b: "" }; }, came: function () { return false; } }); m.today = when.today; /* 4月は、名簿をそろえている途中 */
    talk(p, d); tell(p, m); marks(p, b, m, d, b.v.length + 1); if (p.cells.length || p.put.length) p.left.push("学習BASEの画面に出るまで、長くて6時間かかります"); return p;
  }

  /* 学習BASEを、全校の名簿とくらべる。all = [[学年, 組, 番号, 氏名, よみ, メール, 児童コード]]
       年度替わり（1つ下の学年に同じ児童がいる方が多い）… 前の年度の名簿を roster_<前年度> に写してから、全員を入れ替える。メールと学習者IDは同じ児童から引き継ぐ
       それ以外 … いない児童を足し、空いているメールを入れる。いなくなった児童は転出、4月より後に増えた児童は転入にする（どちらも学級ごとに GONE 人まで）。組や番号の違いは直さずに知らせる
     who は 学年-組-番号 → メール（ほかのアプリの名簿にも使う） */
  function room(v) { return str(v).normalize("NFKC").replace(/\s+/g, "").replace(/組$/, "").replace(/^0+(?=\d)/, ""); }
  function spot(g, c, n) { return g + "-" + room(c) + "-" + n; }
  function cleanSchool(list) {
    var a = (Array.isArray(list) ? list : []).map(function (r) { return [num(r[0]), text(room(r[1]), 20), num(r[2]) || "", text(r[3], 40), text(r[4], 60), mail(r[5]), /^[A-Za-z0-9_-]{4,20}$/.test(str(r[6])) ? str(r[6]).toLowerCase() : ""]; }).filter(function (r) { return r[0] >= 1 && r[0] <= 6 && r[3]; });
    if (a.length > 2000) throw new Error("全校の名簿が大きすぎます（2000人まで）。"); return a;
  }
  function school(book, all, year, month, when) {
    var p = start(), b = baseRead(book), c = b.c, prev = "roster_" + (year - 1), kept = book.getSheetByName(prev), from = b.all, who = {}; p.who = who;
    if (!from.length && kept) from = baseRead(book, prev).all;
    function local(m) { return m.split("@")[0]; }
    function bag(list, f) { var o = {}; list.forEach(function (x) { var k = f(x); if (k) (o[k] = o[k] || []).push(x); }); return o; }
    var byCode = bag(from, function (x) { return x.mail && local(x.mail); }), byName = bag(from, function (x) { return x.grade + key(x.name); }), mine = bag(all, function (r) { return r[0] + key(r[3]); });
    function find(r, g) { /* 児童コード → 学年と氏名（同じ学年に同姓同名がいれば使わない） */
      var h = r[6] && byCode[r[6]]; if (h && h.length === 1) return h[0]; var m = r[5] && byCode[local(r[5])]; if (m && m.length === 1 && m[0].mail === r[5]) return m[0];
      h = byName[g + key(r[3])]; return h && h.length === 1 && mine[r[0] + key(r[3])].length === 1 ? h[0] : null;
    }
    var up = 0, stay = 0; all.forEach(function (r) { var h = find(r, r[0]) || find(r, r[0] - 1); if (h && h.grade === r[0] - 1) up++; else if (h && h.grade === r[0]) stay++; });
    var turn = !b.all.length || up > stay, once = {}, hit = all.map(function (r) { var h = find(r, turn ? r[0] - 1 : r[0]); if (!h || once[h.at]) return null; once[h.at] = 1; return h; }); /* 1人の記録を2人に引き継がない */
    /* 児童コードがメールの @ の前と同じ学校なら、新しい児童のメールも組み立てられる。いまの名簿の20人以上で、ほぼ全員がそうなっている時だけ使う */
    var seen = 0, fit = 0, dom = {}; all.forEach(function (r, i) { var h = byName[(turn ? r[0] - 1 : r[0]) + key(r[3])]; h = h && h.length === 1 ? h[0] : null; if (!r[6] || !h || !h.mail) return; seen++; if (local(h.mail) === r[6]) { fit++; var d = h.mail.split("@")[1]; dom[d] = (dom[d] || 0) + 1; } });
    var at = Object.keys(dom).sort(function (x, y) { return dom[y] - dom[x]; })[0], guess = seen >= 20 && fit / seen >= 0.95 && dom[at] / fit >= 0.95, made = 0;
    var mails = all.map(function (r, i) { var m = r[5] || (hit[i] && hit[i].mail); if (!m && guess && r[6]) { m = r[6] + "@" + at; made++; } return m || ""; }), used = {}, twice = [];
    function name(r) { return r[0] + "年" + r[1] + (/^\d+$/.test(r[1]) ? "組" : "") + (r[2] ? r[2] + "番" : " " + r[3]); }
    function some(a) { return a.slice(0, 6).join("・") + (a.length > 6 ? " ほか" + (a.length - 6) + "人" : ""); }
    mails.forEach(function (m, i) { if (!m) return; if (used[m] !== undefined) twice.push(name(all[used[m]]) + "と" + name(all[i])); used[m] = i; });
    if (twice.length) { p.stop = "同じメールの児童がいます：" + some(twice) + "。1件も書いていません"; return p; }
    all.forEach(function (r, i) { if (r[2]) who[spot(r[0], r[1], r[2])] = mails[i]; });
    function line(r, m, lid) { var o = []; for (var i = 0; i < b.w; i++) o.push(""); o[c.mail] = m; o[c.grade] = r[0]; o[c.cls] = r[1]; o[c.no] = r[2]; if (c.lid >= 0) o[c.lid] = lid; return fill(c, o, [r[2], r[3], r[4]]); }
    var none = all.filter(function (r, i) { return !mails[i]; }), late = "学習BASEの画面に出るまで、長くて6時間かかります";
    if (!turn) {
      var here = bag(b.all, function (x) { return spot(x.grade, x.row[c.cls], x.no || ""); }), taken = {}, add = [], fresh = [], odd = [], fillIn = 0; b.all.forEach(function (x) { if (x.mail) taken[x.mail] = 1; });
      all.forEach(function (r, i) {
        var h = hit[i], q = here[spot(r[0], r[1], r[2])];
        if (h) { if (h.grade !== r[0] || room(h.row[c.cls]) !== r[1] || (h.no || "") !== r[2]) odd.push(name(r)); else if (!h.mail && mails[i] && !taken[mails[i]]) { p.cells.push([h.at, c.mail + 1, mails[i]]); fillIn++; } }
        else if ((r[2] && q) || (byName[r[0] + key(r[3])] || []).length || (mails[i] && taken[mails[i]])) odd.push(name(r));
        else { add.push(line(r, mails[i], "")); fresh.push(r); }
      });
      if (add.length) { p.put.push([b.v.length + 1, 1, add]); p.say.push(add.length + "人を足す"); } if (fillIn) p.say.push("メールを入れる：" + fillIn + "人");
      /* 学級ごとに見る。同じ学年に同じ氏名がいる・同じ番号に別の児童がいる時は、組替えか書き間違いなので転出にしない。表に無い学級は見ない */
      function cls(g, k) { return g + "-" + room(k); }
      var there = bag(all, function (r) { return cls(r[0], r[1]); }), lost = bag(b.all.filter(function (x) { var y = day2(b, x.row, year); return x.name && !once[x.at] && there[cls(x.grade, x.row[c.cls])] && !mine[x.grade + key(x.name)] && who[spot(x.grade, x.row[c.cls], x.no)] === undefined && !y.b && !(y.a && y.a >= when.at); }), function (x) { return cls(x.grade, x.row[c.cls]); }), m = { out: [], in: [], today: when.today }, eve = before(when.today);
      function kid(x) { return { at: x.at, no: x.grade + "年" + str(x.row[c.cls]).replace(/組$/, "") + "組" + (x.no || "−"), name: x.name }; }
      Object.keys(lost).forEach(function (k) { if (!many(p, lost[k].map(kid), "")) lost[k].forEach(function (x) { m.out.push({ h: kid(x), day: eve < year + "-04-01" || day2(b, x.row, year).a > eve ? when.today : eve }); }); });
      var more = bag(fresh, function (r) { return cls(r[0], r[1]); }), end = b.v.length + 1; if (month !== 4) fresh.forEach(function (r, i) { if (more[cls(r[0], r[1])].length <= GONE && (here[spot(r[0], r[1], r[2])] || b.all.some(function (x) { return cls(x.grade, x.row[c.cls]) === cls(r[0], r[1]); }))) m.in.push(i); });
      if (m.out.length) p.say.push("転出にする：" + some(m.out.map(function (g) { return g.h.no + "番 " + g.h.name; })) + "（最後に登校した日 " + short(m.out[0].day) + "）"); if (m.in.length) p.say.push("転入にする：" + some(m.in.map(function (i) { return name(fresh[i]); })) + "（" + IN + " " + short(when.today) + "）");
      marks(p, b, m, { add: fresh.map(function (r, i) { return [i]; }) }, end);
      away(p, "学習BASE", hit.filter(function (h) { var o = h && day2(b, h.row, year).b; return o && o < when.today; }).map(kid));
      if (odd.length) p.left.push("組・番号・氏名のどれかが、学習BASEの名簿と違います。直していません：" + some(odd)); if (p.say.length) p.left.push(late); return p;
    }
    if (b.all.length && (month < 4 || month > 6)) { p.stop = "全校の入れ替えは、4〜6月だけできます（前の年度の名簿として残すため）。貼った表の学年と、いまの名簿が1年ずれています。1件も書いていません"; return p; }
    var grades = {}, lack = []; all.forEach(function (r) { grades[r[0]] = (grades[r[0]] || 0) + 1; }); for (var g = 2; g <= 6; g++) if (!grades[g] && from.some(function (x) { return x.grade === g - 1; })) lack.push(g + "年");
    if (lack.length) { p.stop = "貼った表に" + lack.join("・") + "がいません。全校の名簿を入れ替えるので、1〜6年をまとめて貼ってください。1件も書いていません"; return p; }
    var sheet = book.getSheetByName("roster"); if (b.v.length > 1 && sheet.getRange(1, 1, b.v.length, b.w).getFormulas().some(function (r) { return r.some(Boolean); })) { p.stop = "「roster」が数式で作られているので、書き換えられません。1件も書いていません"; return p; }
    if (kept && b.all.length && baseRead(book, prev).all.length * 2 < b.all.length) { p.stop = "「" + prev + "」シートが、もうあります。人数が少なく、前の年度の名簿か確かめられないので止めました。1件も書いていません"; return p; }
    p.turn = { keep: kept || !b.all.length ? "" : prev, was: b.v.length, w: b.w, rows: all.map(function (r, i) { return line(r, mails[i], hit[i] && c.lid >= 0 ? str(hit[i].row[c.lid]) : ""); }) };
    p.say.push("全校" + all.length + "人に入れ替える（" + Object.keys(grades).map(function (x) { return x + "年" + grades[x]; }).join("・") + "）"); if (p.turn.keep) p.say.push("前の年度の名簿は「" + prev + "」シートに残す");
    p.left.push("前の年度の記録につながる児童：" + hit.filter(Boolean).length + "人");
    var cut = all.filter(function (r, i) { return r[0] > 1 && !hit[i]; }); if (cut.length) p.left.push("つながらない児童（転入か、同姓同名）：" + some(cut.map(name)));
    if (!grades[1]) p.left.push("1年がまだいません。後から、1年の入った全校の名簿を貼り直せば足せます");
    if (made) p.left.push("新しい児童" + made + "人のメールは、ほかの児童と同じ決まり（児童コード@" + at + "）で入れます");
    if (none.length) p.left.push("メールの分からない児童：" + some(none.map(name)));
    p.left.push(late, "担任の替わった分は、学習BASEの「teachers」シートで直してください"); return p;
  }

  var APP = { hw: homework, note: note, soc: relation, base: base }, TAB = { hw: "名簿", note: "名簿", soc: "名簿", base: "roster" };

  /* 貼った名簿に無いメールを、もう持っているアプリから補う。氏名だけでは別の学級の同姓同名を取り違えるので、
     同じ学年・組と確かめられる行だけを使う。学習BASEは、前の年度の1つ下の学年に1人だけいる氏名も使う（今年度の名簿の同じ学年に、もういる氏名は使わない）。
     同じ氏名が2人いる時は使わない */
  function mails(id, book, me, year) {
    var o = {}, title = me.grade + "年" + me.cls + "組";
    function mine(x) { return x.grade === me.grade && room(x.cls) === room(me.cls); }
    function take(list) { var seen = {}; list.forEach(function (x) { var k = key(x.name); (seen[k] = seen[k] || []).push(x); }); Object.keys(seen).forEach(function (k) { if (seen[k].length === 1 && seen[k][0].mail) o[k] = seen[k][0].mail; }); }
    if (id === "hw") take(kids(grid(tab(book, "名簿"), 5), { no: 3, name: 4, mail: 0 }).filter(function (x) { return mine({ grade: num(x.row[1]), cls: x.row[2] }); }));
    if (id === "note" && !noteLate(book, year) && confs(book).some(function (r) { return str(r[0]) === "学級" && str(r[1]) === title; })) take(kids(grid(tab(book, "名簿"), 4), { no: 1, name: 2, mail: 3 }));
    if (id === "base") {
      var b = baseRead(book), prev = "roster_" + (year - 1), here = {};
      if (book.getSheetByName(prev)) {
        b.all.forEach(function (x) { if (x.grade === me.grade) here[key(x.name)] = 1; });
        take(baseRead(book, prev).all.filter(function (x) { return x.grade === me.grade - 1 && !here[key(x.name)]; }));
      }
      take(b.all.filter(function (x) { return mine({ grade: x.grade, cls: x.row[b.c.cls] }); }));
    }
    return o;
  }
  function plan(id, book, me, year, month, when) { return APP[id](book, me, year, month, when); }
  function size(p) { return p.cells.length + p.put.length + p.wipe.length + (p.conf ? 1 : 0) + (p.move ? 1 : 0) + (p.turn || p.fold ? 1 : 0); }
  function write(id, book, p) {
    if (p.born) book = socBorn(book, p.born);
    var s = book.getSheetByName(TAB[id]), t = p.turn, f = p.fold;
    if (f) { /* 全部の控えを作って行数を確かめてから、空ける。名簿は最後（止まった時に、続きからできる印になる） */
      f.copy.forEach(function (c) {
        var a = book.getSheetByName(c[0]), b, w = a.getLastColumn(); a.copyTo(book).setName(c[0] + "_" + f.y); b = book.getSheetByName(c[0] + "_" + f.y);
        if (a.getRange(1, 1, c[1], w).getFormulas().some(function (r) { return r.some(Boolean); })) b.getRange(1, 1, c[1], w).setValues(a.getRange(1, 1, c[1], w).getValues()); /* 数式のままでは、元を替えると控えも変わる */
      });
      if (f.blank) f.blank.forEach(function (n) { book.getSheetByName("設定_" + f.y).getRange(n, 2).clearContent(); });
      SpreadsheetApp.flush();
      f.copy.concat(f.clear).forEach(function (c) { var b = book.getSheetByName(c[0] + "_" + f.y); if (!b || b.getLastRow() !== c[1] || book.getSheetByName(c[0]).getLastRow() !== c[1]) throw new Error("「" + c[0] + "」の控えを確かめられなかったので、入れ替えていません。もう一度反映してください"); });
      f.clear.forEach(function (c) { var a = book.getSheetByName(c[0]); a.getRange(2, 1, c[1] - 1, a.getLastColumn()).clearContent(); });
      if (f.unrate) { var no = []; for (var i = 0; i < f.unrate; i++) no.push([false]); put(book.getSheetByName("単元マスタ"), [2, 7, no]); }
      if (f.log) { var l = book.getSheetByName("運用ログ"); put(l, [l.getLastRow() + 1, 1, [f.log]]); }
      (f.conf || []).forEach(function (w) { put(book.getSheetByName("設定"), w); });
      SpreadsheetApp.flush();
    }
    if (t) { /* 先に写しを作って確かめ、新しい名簿を上から置いてから、余った行だけを空ける（名簿が空になる時間を作らない） */
      if (t.keep) { s.copyTo(book).setName(t.keep); SpreadsheetApp.flush(); if (book.getSheetByName(t.keep).getLastRow() !== t.was) throw new Error("前の年度の名簿の写しを作れなかったので、入れ替えていません"); }
      put(s, [2, 1, t.rows]); if (t.was > t.rows.length + 1) s.getRange(t.rows.length + 2, 1, t.was - t.rows.length - 1, t.w).clearContent();
    }
    p.wipe.forEach(function (w) { s.getRange(w[0], w[1], w[2], w[3]).clearContent(); });
    p.put.forEach(function (w) { put(s, w); });
    var wide = p.cells.reduce(function (a, c) { return Math.max(a, c[1]); }, 0) - s.getMaxColumns(); if (wide > 0) s.insertColumnsAfter(s.getMaxColumns(), wide);
    p.cells.forEach(function (c) { s.getRange(c[0], c[1]).setValue(c[2]); });
    (p.conf || []).forEach(function (w) { put(book.getSheetByName("設定"), w); });
    (p.move || []).forEach(function (w) { put(book.getSheetByName("転入転出"), w); });
    return p.born ? book.getId() : "";
  }
  function put(s, w) { var need = w[0] + w[2].length - 1 - s.getMaxRows(); if (need > 0) s.insertRowsAfter(s.getMaxRows(), need); s.getRange(w[0], w[1], w[2].length, w[2][0].length).setValues(w[2]); }
  return { clean: clean, plan: plan, size: size, write: write, mails: mails, key: key, late: late, next: socNext, school: school, cleanSchool: cleanSchool, spot: spot,
    kit: { str: str, num: num, key: key, text: text, day: day, short: short, tab: tab, grid: grid, kids: kids, tail: tail, start: start, span: span, rounds: rounds, baseRead: baseRead, fill: fill, fold: fold, twin: twin, lastUsed: lastUsed, noteYear: noteYear, noteLate: noteLate, socYear: socYear, socOld: socOld, IN: IN, OUT: OUT } }; /* move.gs が使う */
})();

function hubYear_(now) { var d = Utilities.formatDate(now, "Asia/Tokyo", "yyyy-MM-dd").split("-"); return { fy: +d[0] - (+d[1] < 4 ? 1 : 0), month: +d[1] }; }
function hubRoster_(all) { try { var r = JSON.parse(all.roster || "null"); return r && Array.isArray(r.rows) ? r : null; } catch (e) { return null; } }
/* 図に要る分だけ。氏名は入れない */
function hubRosterMeta_(all) { var r = hubRoster_(all); return r ? { v: r.v, old: r.fy !== hubYear_(new Date()).fy, grade: r.grade, cls: r.cls, n: hubLive_(r, 1).length, at: r.at, sent: r.sent || {} } : null; }
/* 1人ずつ入れた転出で、最後に登校する日を過ぎた児童を除く。soon も真なら、まだ来ていない転入も除く（＝きょう在籍している児童） */
function hubLive_(r, soon) {
  var d = Utilities.formatDate(new Date(), "Asia/Tokyo", "yyyy-MM-dd"), off = {}; (r.mv || []).forEach(function (m) { if ((m.out && m.out < d) || (soon && m.in && m.in > d)) off[m.r[0]] = 1; });
  return r.rows.filter(function (x) { return !off[x[0]]; });
}
function hubMoves_(r) { return (r.mv || []).map(function (m) { return { no: m.r[0], name: m.r[1], in: m.in, out: m.out }; }).sort(function (a, b) { return a.no - b.no; }); }
function hubRosKeep_(props, r) {
  var s = JSON.stringify(r); if (encodeURIComponent(s).replace(/%../g, "x").length > 8800) throw new Error("名簿の文字が多すぎて、覚えられません。"); props.setProperty("roster", s);
}
/* 登録してあるシートを開く。返す：{ apps, books:開けた物, bad:開けないわけ, move(人間関係分析の新しいファイル) } */
function hubBooks_(apps, fy, props) {
  var o = { apps: apps, books: {}, bad: {} };
  apps.forEach(function (a) { if (a.sheet) try { o.books[a.id] = SpreadsheetApp.openById(a.sheet); } catch (e) { o.bad[a.id] = hubWhy_(e, "編集する"); } });
  /* 人間関係分析：今年度のシートがもうできていれば、登録をそちらに替える */
  o.move = function (id) { var r = {}; try { r = JSON.parse(props.getProperties().app_soc || "{}"); } catch (e) { /* 壊れた登録は、作り直す */ } r.sheet = id; props.setProperty("app_soc", JSON.stringify(r)); };
  if (o.books.soc) try {
    var to = HubRoster.next(o.books.soc, fy);
    if (to) { o.books.soc = SpreadsheetApp.openById(to); o.move(to); }
  } catch (e) { o.bad.soc = "今年度のシートを開けません。" + hubWhy_(e, "編集する"); }
  return o;
}
/* アプリごとに、変わる所を決め（plan）、go に見せた時と同じ印があれば書く */
function hubEach_(open, go, plan) {
  return open.apps.map(function (a) {
    var o = { id: a.id, name: HUB_GIVE[a.id], say: [], left: [], stop: "" };
    if (!a.sheet) { o.none = true; return o; }
    if (open.bad[a.id]) { o.stop = open.bad[a.id]; return o; }
    try {
      var p = plan(a.id, open.books[a.id]); o.sig = JSON.stringify(p); o.say = p.say; o.left = p.left; o.stop = p.stop; o.n = HubRoster.size(p);
      if (go && o.n && !p.stop && go[a.id] !== undefined) {
        if (go[a.id] !== o.sig) o.moved = true;
        else { var made = HubRoster.write(a.id, open.books[a.id], p); if (made) open.move(made); SpreadsheetApp.flush(); o.did = true; o.n = 0; }
      }
    } catch (e) { o.stop = String(e && e.message || e).slice(0, 200); }
    return o;
  });
}
function hubGive_(all) {
  return Object.keys(HUB_GIVE).map(function (id) { var a = {}; try { a = JSON.parse(all["app_" + id] || "{}"); } catch (e) { /* 壊れた登録は、無いのと同じ */ } return { id: id, sheet: a.st ? "" : a.sheet || "", away: !!a.st }; }).filter(function (x) { return !x.away; });
}

/* 名簿の画面が呼ぶ、ただ1つの口。
     draft … 貼った名簿 { grade, cls, rows, school:全校の表（学習BASEにだけ使い、覚えない） }／"hw"＝宿題チェックの名簿をもとにする／null＝覚えてある名簿
     go    … null＝見せるだけ（1件も書かない）／{ アプリ: 見せた時の印 }＝書く。印が違う（見せた後に相手が変わった）アプリには書かず、いまの差を見せ直す */
/* CSS の名簿に付いてきた転出入の予約（draft.mv）を読み、校務盤の名簿とくらべる。
   返す：[{ kind, no, name, kana, sex, mail, date, had:もう同じ内容で入っている, why:入れられないわけ }] */
function hubResv_(list, me, was, fy) {
  var K = HubRoster.kit, used = {};
  return (Array.isArray(list) ? list : []).slice(0, 12).map(function (m) {
    var x = { kind: m.kind === "in" ? "in" : "out", no: K.num(m.no), name: K.str(m.name).slice(0, 40), kana: "", sex: K.str(m.sex), mail: "", date: K.day(m.date) }, k = K.key(x.name);
    var kept = was && (was.mv || []).filter(function (y) { return y.r[0] === x.no; })[0], row = me.rows.filter(function (r) { return r[0] === x.no; })[0] || (kept && kept.r);
    var by = row && K.key(row[1]) === k;
    if (by) { x.kana = row[2]; x.sex = row[3] || x.sex; x.mail = row[4]; }
    x.had = !!(by && kept && K.key(kept.r[1]) === k && kept[x.kind] === x.date);
    if (!x.no || !x.name || !x.date) x.why = "予約の行を読めません";
    else if (x.date < fy + "-04-01" || x.date > (fy + 1) + "-03-31") x.why = "今年度の日付ではないので、入れません";
    else if (x.kind === "out" && !by) x.why = x.no + "番の児童と、名前が違います";
    else if (x.kind === "in" && row && !by) x.why = x.no + "番は、" + row[1] + "さんが使っています。「転入・転出」で、番号を決めて入れてください";
    else if (used[x.kind + x.no]) x.why = "同じ番号の予約が、もう1つあります";
    used[x.kind + x.no] = 1; return x;
  });
}
/* 名簿を配った後に、予約を1人ずつ入れる。入れ方と約束は「転入・転出」（apiRosterMove）と同じ。1人が入らなくても、ほかは進める */
function hubResvGo_(list) {
  list.forEach(function (x) {
    if (x.why) return;
    try {
      var sig = {}; apiRosterMove(x, null).apps.forEach(function (a) { if (a.n && !a.stop) sig[a.id] = a.sig; });
      x.apps = apiRosterMove(x, sig).apps; x.done = true; x.bad = x.apps.filter(function (a) { return a.stop || a.moved; }).map(function (a) { return a.name + "：" + (a.stop || "名簿が変わったので、まだ書いていません"); });
    } catch (e) { x.why = String(e && e.message || e).slice(0, 200); }
  });
}
function apiRosterRun(draft, go) {
  var props = PropertiesService.getUserProperties(), all = props.getProperties(), now = new Date(), y = hubYear_(now), was = hubRoster_(all), apps = hubGive_(all), me;
  var open = hubBooks_(apps, y.fy, props), books = open.books, bad = open.bad;
  if (draft === "hw") {
    if (!books.hw) throw new Error(bad.hw || "宿題チェックの、記録のスプレッドシートのURLが未登録です。");
    var v = hubBook_(apps.filter(function (a) { return a.id === "hw"; })[0].sheet), r1 = (v("名簿") || []).slice(1).filter(function (r) { return String(r[0]).indexOf("@") >= 0 || r[0] === ""; })[0] || [];
    draft = { grade: r1[1] || (was && was.grade) || "", cls: r1[2] || (was && was.cls) || "", rows: HubRead.names(v, Utilities.formatDate(now, "Asia/Tokyo", "yyyy-MM-dd")).map(function (x) { return [x[0], x[1], "", "", x[2]]; }) };
    if (!draft.rows.length) throw new Error("宿題チェックの「名簿」に、児童がいません。");
    if (!draft.grade || !draft.cls) return { need: draft, apps: [] };
  }
  if (draft) me = HubRoster.clean(draft); else if (was && was.fy === y.fy) me = { grade: was.grade, cls: was.cls, rows: hubLive_(was) };
  else return { me: null, old: !!was, apps: [], boot: hubBoot_() };
  var today = Utilities.formatDate(now, "Asia/Tokyo", "yyyy-MM-dd"), when = { today: today, at: draft ? today : was.at };
  var whole = draft && draft.school && books.base ? HubRoster.cleanSchool(draft.school) : [], all6 = null;
  if (whole.length) try { all6 = HubRoster.school(books.base, whole, y.fy, y.month, when); } catch (e) { bad.base = String(e && e.message || e).slice(0, 200); }
  var lost = {}, keep = {}, resv = [];
  /* 前に貼った名簿から補うのも、同じ年度・同じ学級の時だけ。同じ氏名が2人いれば補わない */
  function once(rows) { var n = {}; rows.forEach(function (r) { var k = HubRoster.key(r[1]); n[k] = (n[k] || 0) + 1; }); return n; }
  var many = once(me.rows), here = !!was && was.fy === y.fy && was.grade === me.grade && was.cls === me.cls, had = here ? was.rows : [], twice = once(had);
  had.forEach(function (r) { var k = HubRoster.key(r[1]); if (twice[k] === 1 && many[k] === 1) keep[k] = r; });
  me.rows.forEach(function (r) { var k = keep[HubRoster.key(r[1])]; if (k) [2, 3, 4].forEach(function (i) { r[i] = r[i] || k[i]; }); });
  if (all6) me.rows.forEach(function (r) { r[4] = r[4] || all6.who[HubRoster.spot(me.grade, me.cls, r[0])] || ""; });
  Object.keys(books).forEach(function (id) { var m; try { m = HubRoster.mails(id, books[id], me, y.fy); } catch (e) { return; } me.rows.forEach(function (r) { var k = HubRoster.key(r[1]); if (!r[4] && many[k] === 1 && m[k]) r[4] = m[k]; }); });
  me.rows.forEach(function (r) { if (r[4]) { if (lost[r[4]]) throw new Error("同じメールが2人に付いています：" + lost[r[4]] + "番・" + r[0] + "番。"); lost[r[4]] = r[0]; } });

  if (draft && draft.mv) resv = hubResv_(draft.mv, me, here ? was : null, y.fy);
  var body = JSON.stringify([y.fy, me.grade, me.cls, me.rows]), same = was && JSON.stringify([was.fy, was.grade, was.cls, was.rows]) === body, sent = same && was.sent || {}, v2 = same ? was.v : now.getTime().toString(36);
  var lock = LockService.getUserLock(); if (go && !lock.tryLock(10000)) throw new Error("ほかの画面が反映しています。少し待って、もう一度押してください。");
  try {
    var out = hubEach_(open, go, function (id, book) { return id === "base" && all6 ? all6 : HubRoster.plan(id, book, me, y.fy, y.month, when); });
    out.forEach(function (o) { if (o.none) return; if (!o.stop && !o.n) sent[o.id] = v2; else delete sent[o.id]; });
    if (go || !draft) {
      hubRosKeep_(props, was = { v: v2, fy: y.fy, grade: me.grade, cls: me.cls, at: same || !draft ? was.at : today, rows: me.rows, sent: sent, mv: here ? was.mv || [] : [] });
    }
  } finally { if (go) lock.releaseLock(); }
  if (go && resv.length) { hubResvGo_(resv); was = hubRoster_(props.getProperties()); }
  return { me: { grade: me.grade, cls: me.cls, rows: me.rows }, draft: !!draft && !go && (!same || resv.some(function (x) { return !x.had && !x.why; })), apps: out, resv: resv, mv: here || go ? hubMoves_(was) : [], boot: hubBoot_() };
}

function apiRosterForget() { PropertiesService.getUserProperties().deleteProperty("roster"); return hubBoot_(); }

/* 中に入っているグループ分けが、開くたびに呼ぶ。渡すのは番号と氏名だけ */
function apiRoster() {
  var all = PropertiesService.getUserProperties().getProperties(), r = hubRoster_(all);
  if (!r) return { st: "none" };
  return hubRosterMeta_(all).old ? { st: "old" } : { st: "ok", list: hubLive_(r, 1).map(function (x) { return [x[0], x[1]]; }) };
}
