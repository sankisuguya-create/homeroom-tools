/* 名簿：先生が校務盤に1回貼ると、登録してある各アプリの「名簿」シートへ配る。
   校務盤がほかのアプリに書くのは、ここ（HubRoster.write）だけ。書くのは名簿のシート（人間関係分析は、在籍の番号を持つ「設定」も）だけで、
   必ず「何が変わるか」を先に見せ、先生が押した時に、見せた物と同じ変更だけを書く。
   正本は先生のユーザーのプロパティ roster：{ v, fy, grade, cls, at, rows:[[番号, 氏名, よみ, 性別, メール]], sent:{ アプリ: 届いた版 } } */
var HUB_GIVE = { hw: "宿題チェック", note: "ノート評価", soc: "人間関係分析", base: "学習BASE" };

var HubRoster = (function () {
  function str(v) { return String(v == null ? "" : v).trim(); }
  function num(v) { var s = str(v).normalize("NFKC").replace(/[組番年]$/, ""); return /^\d{1,2}$/.test(s) ? Number(s) : 0; }
  function key(s) { return str(s).normalize("NFKC").replace(/\s+/g, ""); }
  function mail(v) { var s = str(v).normalize("NFKC").toLowerCase(); return /^[^\s@]+@[^\s@]+$/.test(s) ? s : ""; }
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
    function nos(a) { return a.map(function (x) { return (x.r ? x.r[0] : x.no || x[0]) + "番"; }).join("・"); }
    if (whole) p.say.push(whole);
    else {
      if (d.add.length) p.say.push(d.add.length + "人を足す" + (d.same ? "（" + d.add.map(function (r) { return r[0] + " " + r[1]; }).slice(0, 3).join("・") + (d.add.length > 3 ? "…" : "") + "）" : ""));
      var ren = d.fix.filter(function (f) { return key(f.r[1]) !== key(f.h.name); }), sp = d.fix.length - ren.length;
      if (ren.length) p.say.push("氏名を直す：" + ren.map(function (f) { return f.r[0] + "番 " + f.h.name + "→" + f.r[1]; }).join("、"));
      if (sp) p.say.push("姓と名の間に空白を入れる：" + sp + "人");
      if (d.mail.length) p.say.push("メールを入れる：" + d.mail.length + "人");
    }
    if (d.extra.length && !whole) p.left.push("貼った名簿にいない児童は、消さずに残します：" + nos(d.extra) + "。転出は、アプリの側で入れてください");
  }
  var SHIFT = "番号と児童の組み合わせが、いまの名簿とずれています。番号で記録をつないでいるので、1件も書かずに止めました";

  function homework(book, me, year) {
    var s = tab(book, "名簿", 1), v = grid(s, 5), p = start(), old = v.slice(1).some(function (r) { return num(r[0]); });
    var c = old ? { no: 0, name: 1, mail: 2 } : { no: 3, name: 4, mail: 0 }, have = kids(v, c), d = compare(have, me.rows);
    function line(r) { return old ? [r[0], r[1], r[4]] : [r[4], me.grade, me.cls, r[0], r[1]]; }
    if (d.swap || d.shift.length) {
      var used = grid(tab(book, "記録"), 2).some(function (r) { var m = /^(\d{4})[-\/](\d{1,2})/.exec(str(r[0])); return m && +m[1] - (+m[2] < 4 ? 1 : 0) >= year; });
      if (used) { p.stop = d.swap ? "今年度の記録がある、別の学級の名簿が入っています。1件も書かずに止めました" : SHIFT; return p; }
      p.wipe.push([2, 1, Math.max(1, v.length - 1), 5]); p.put.push([2, 1, me.rows.map(line)]); talk(p, d, "名簿を" + me.rows.length + "人に入れ替える（今年度の記録は、まだありません）"); return p;
    }
    var out = {}; grid(tab(book, "転入転出"), 3).forEach(function (r) { if (str(r[2])) out[num(r[0])] = 1; }); d.extra = d.extra.filter(function (h) { return !out[h.no]; }); /* 転出を入れてある児童は、残っているのが正しい */
    d.fix.forEach(function (f) { p.cells.push([f.h.at, c.name + 1, f.r[1]]); });
    d.mail.forEach(function (f) { p.cells.push([f.h.at, c.mail + 1, f.r[4]]); });
    if (d.add.length) p.put.push([tail(v, [0, 1, 3, 4]) + 1, 1, d.add.map(line)]);
    talk(p, d); return p;
  }

  function note(book, me, year) {
    var s = tab(book, "名簿", 1), v = grid(s, 4), p = start(), c = { no: 1, name: 2, mail: 3 }, have = kids(v, c), d = compare(have, me.rows), ids = {};
    if (!/児童ID/.test(str((v[0] || [])[0]))) throw new Error("「名簿」の見出しが違います。ちがうスプレッドシートかもしれません");
    v.forEach(function (r) { ids[str(r[0])] = 1; });
    function line(r) { var b = "k" + year + "n" + ("0" + r[0]).slice(-2), id = b, i = 2; while (ids[id]) id = b + "x" + i++; ids[id] = 1; return [id, r[0], r[1], r[4]]; }
    if (d.swap || d.shift.length) {
      var rec = tab(book, "記録");
      if (rec && rec.getLastRow() > 1) { p.stop = d.swap ? "前の学級の記録が残っています。先に、ノート評価の「年度の保存」をしてください。1件も書いていません" : SHIFT; return p; }
      p.wipe.push([2, 1, Math.max(1, v.length - 1), 4]); p.put.push([2, 1, me.rows.map(line)]); talk(p, d, "名簿を" + me.rows.length + "人に入れ替える（記録は、まだありません）"); return p;
    }
    d.fix.forEach(function (f) { p.cells.push([f.h.at, 3, f.r[1]]); });
    d.mail.forEach(function (f) { p.cells.push([f.h.at, 4, f.r[4]]); });
    if (d.add.length) p.put.push([tail(v, [0, 1, 2]) + 1, 1, d.add.map(line)]);
    talk(p, d); return p;
  }

  /* 人間関係分析：指名を入れる前なら、名簿と在籍（設定の最大番号・除外番号）をまとめて置く。入れた後の転入は、学期を選ぶ必要があるので、アプリの側で入れてもらう */
  function relation(book, me, year, month) {
    var s = tab(book, "名簿", 1), conf = tab(book, "設定", 1), v = grid(s, 12), p = start(), c = { no: 0, name: 1, mail: -1 }, have = kids(v, c);
    var rows = me.rows.map(function (r) { return r.slice(0, 4).concat(""); }), d = compare(have, rows), sex = [];
    var used = grid(tab(book, "指名", 1), 2).slice(1).some(function (r) { return num(r[1]); });
    rows.forEach(function (r) { var h = have.filter(function (x) { return x.no === r[0] && key(x.name) === key(r[1]); })[0]; if (h && r[3] && !str(h.row[4])) sex.push({ h: h, r: r }); });
    if (used) {
      if (d.swap) { p.stop = "前の学級の指名が入っています。人間関係分析で、今年度の新しいシートを作ってから、そのURLを登録し直してください。1件も書いていません"; return p; }
      if (d.shift.length) { p.stop = SHIFT; return p; }
      if (d.add.length) p.left.push("学期の途中の転入は、人間関係分析の「転入・転出」で入れてください：" + d.add.map(function (r) { return r[0] + "番 " + r[1]; }).join("・"));
      d.add = []; d.fix.forEach(function (f) { p.cells.push([f.h.at, 2, f.r[1]]); });
      sex.forEach(function (x) { p.cells.push([x.h.at, 5, x.r[3]]); });
      talk(p, d); if (sex.length) p.say.push("性別を入れる：" + sex.length + "人"); return p;
    }
    var cv = grid(conf, 6), terms = cv.map(function (r, i) { return { at: i + 1, name: str(r[0]), max: num(r[1]), out: str(r[2]) }; }).slice(1).filter(function (t) { return t.name; });
    var max = rows[rows.length - 1][0], gone = []; for (var i = 1; i <= max; i++) if (!rows.some(function (r) { return r[0] === i; })) gone.push(i); gone = gone.join(", ");
    var stay = !d.swap && !d.shift.length ? d.extra : [];
    if (stay.length) max = Math.max(max, stay[stay.length - 1].no);
    var fresh = !terms.length || terms.some(function (t) { return t.max !== max; });
    if (!d.add.length && !d.fix.length && !d.swap && !d.shift.length && !sex.length && !fresh) return talk(p, d), p;
    var all = rows.map(function (r) { var h = have.filter(function (x) { return key(x.name) === key(r[1]); })[0], q = h ? h.row : []; return { no: r[0], a: [r[0], r[1], str(q[2]), str(q[3]), r[3] || str(q[4])], b: [str(q[10]), str(q[11])] }; })
      .concat(stay.map(function (h) { return { no: h.no, a: [h.no, h.name, str(h.row[2]), str(h.row[3]), str(h.row[4])], b: [str(h.row[10]), str(h.row[11])] }; })).sort(function (a, b) { return a.no - b.no; });
    var n = Math.max(1, tail(v, [0, 1]) - 1);
    p.wipe.push([2, 1, n, 5], [2, 11, n, 2]); p.put.push([2, 1, all.map(function (x) { return x.a; })], [2, 11, all.map(function (x) { return x.b; })]);
    if (fresh) p.conf = terms.length ? terms.map(function (t) { return [t.at, 1, [[t.name, max, gone]]]; }) : [[2, 1, [[str((cv[1] || [])[5]) === "月" ? month + "月" : month >= 4 && month <= 8 ? "1学期" : month >= 9 ? "2学期" : "3学期", max, gone]]]];
    talk(p, d, "名簿" + rows.length + "人と、在籍の番号を置く（指名は、まだありません）");
    if (stay.length) p.left.push("貼った名簿にいない児童は、消さずに残します：" + stay.map(function (h) { return h.no + "番"; }).join("・"));
    return p;
  }

  /* 学習BASE：学校のほかの学級と一緒に使う名簿なので、この学級の行を足す・直すだけ。入れ替えはしない。学習者IDには触らない（空の行は、学習BASEが自分で付ける） */
  var HEAD = { lid: ["学習者ID", "lid"], mail: ["メール", "email", "mail"], grade: ["学年"], cls: ["組"], no: ["番号"], sei: ["姓"], mei: ["名"], seiKana: ["せい"], meiKana: ["めい"], name: ["氏名", "名前"] };
  function baseRead(book) {
    var s = tab(book, "roster", 1), v = grid(s), c = {}, head = (v[0] || []).map(str);
    Object.keys(HEAD).forEach(function (k) { c[k] = -1; HEAD[k].forEach(function (h) { if (c[k] < 0) c[k] = head.indexOf(h); }); });
    if (c.mail < 0 || c.grade < 0 || c.cls < 0 || c.no < 0 || (c.sei < 0 && c.name < 0)) throw new Error("「roster」の見出しが読めません。ちがうスプレッドシートかもしれません");
    var all = [];
    v.forEach(function (r, i) {
      if (!i) return; var name = c.sei >= 0 && str(r[c.sei]) ? (str(r[c.sei]) + " " + (c.mei < 0 ? "" : str(r[c.mei]))).trim() : c.name >= 0 ? str(r[c.name]) : "";
      if (name || mail(r[c.mail])) all.push({ at: i + 1, no: num(r[c.no]), name: name, mail: mail(r[c.mail]), grade: num(r[c.grade]), cls: num(r[c.cls]), row: r });
    });
    return { v: v, c: c, all: all, w: head.length };
  }
  function base(book, me) {
    var b = baseRead(book), c = b.c, p = start(), have = [], other = [];
    b.all.forEach(function (x) { (x.grade === me.grade && x.cls === me.cls ? have : other).push(x); });
    var known = have.filter(function (x) { return x.no && x.name; }), d = compare(known, me.rows), names = {}, mails = {}; other.forEach(function (x) { names[key(x.name)] = 1; if (x.mail) mails[x.mail] = x; });
    if (d.swap || (!known.length && me.rows.filter(function (r) { return names[key(r[1])]; }).length * 2 > me.rows.length)) { p.stop = "学習BASEの名簿が、前の年度のままのようです。学校全体で使う名簿なので、年度の切りかえをしてから反映してください。1件も書いていません"; return p; }
    if (d.shift.length) { p.stop = SHIFT; return p; }
    var dup = d.add.filter(function (r) { return r[4] && (mails[r[4]] || have.some(function (x) { return x.mail === r[4]; })); });
    if (dup.length) { p.stop = "同じメールの児童が、学習BASEの別の行にいます：" + dup.map(function (r) { return r[0] + "番"; }).join("・") + "。1件も書いていません"; return p; }
    function two(t) { var a = str(t).split(/\s+/); return [a[0] || "", a.slice(1).join(" ")]; }
    function fill(o, r) { var n = two(r[1]), y = two(r[2]); if (c.sei >= 0) { o[c.sei] = n[0]; if (c.mei >= 0) o[c.mei] = n[1]; } else o[c.name] = r[1]; if (y[1]) { if (c.seiKana >= 0) o[c.seiKana] = y[0]; if (c.meiKana >= 0) o[c.meiKana] = y[1]; } return o; }
    d.fix.forEach(function (f) { var o = fill({}, f.r.slice(0, 2).concat("")); Object.keys(o).forEach(function (k) { p.cells.push([f.h.at, +k + 1, o[k]]); }); });
    d.mail = d.mail.filter(function (f) { return !mails[f.r[4]]; });
    d.mail.forEach(function (f) { p.cells.push([f.h.at, c.mail + 1, f.r[4]]); });
    if (d.add.length) p.put.push([b.v.length + 1, 1, d.add.map(function (r) { var o = []; for (var i = 0; i < b.w; i++) o.push(""); o[c.mail] = r[4]; o[c.grade] = me.grade; o[c.cls] = me.cls; o[c.no] = r[0]; return fill(o, r); })]);
    talk(p, d); if (p.cells.length || p.put.length) p.left.push("学習BASEの画面に出るまで、長くて6時間かかります"); return p;
  }

  var APP = { hw: homework, note: note, soc: relation, base: base }, TAB = { hw: "名簿", note: "名簿", soc: "名簿", base: "roster" };

  /* 貼った名簿に無いメールを、もう持っているアプリから補う。同じ氏名が2人いる時は使わない */
  function mails(id, book) {
    var list = id === "base" ? baseRead(book).all : id === "note" ? kids(grid(tab(book, "名簿"), 4), { no: 1, name: 2, mail: 3 }) : id === "hw" ? kids(grid(tab(book, "名簿"), 5), { no: 3, name: 4, mail: 0 }) : [], o = {};
    list.forEach(function (x) { if (!x.mail) return; var k = key(x.name); o[k] = o[k] && o[k] !== x.mail ? "2" : x.mail; });
    return o;
  }
  function plan(id, book, me, year, month) { return APP[id](book, me, year, month); }
  function size(p) { return p.cells.length + p.put.length + (p.conf ? 1 : 0); }
  function write(id, book, p) {
    var s = book.getSheetByName(TAB[id]);
    p.wipe.forEach(function (w) { s.getRange(w[0], w[1], w[2], w[3]).clearContent(); });
    p.put.forEach(function (w) { put(s, w); });
    p.cells.forEach(function (c) { s.getRange(c[0], c[1]).setValue(c[2]); });
    (p.conf || []).forEach(function (w) { put(book.getSheetByName("設定"), w); });
  }
  function put(s, w) { var need = w[0] + w[2].length - 1 - s.getMaxRows(); if (need > 0) s.insertRowsAfter(s.getMaxRows(), need); s.getRange(w[0], w[1], w[2].length, w[2][0].length).setValues(w[2]); }
  return { clean: clean, plan: plan, size: size, write: write, mails: mails, key: key };
})();

function hubYear_(now) { var d = Utilities.formatDate(now, "Asia/Tokyo", "yyyy-MM-dd").split("-"); return { fy: +d[0] - (+d[1] < 4 ? 1 : 0), month: +d[1] }; }
function hubRoster_(all) { try { var r = JSON.parse(all.roster || "null"); return r && Array.isArray(r.rows) ? r : null; } catch (e) { return null; } }
/* 図に要る分だけ。氏名は入れない */
function hubRosterMeta_(all) { var r = hubRoster_(all); return r ? { v: r.v, old: r.fy !== hubYear_(new Date()).fy, grade: r.grade, cls: r.cls, n: r.rows.length, at: r.at, sent: r.sent || {} } : null; }
function hubGive_(all) {
  return Object.keys(HUB_GIVE).map(function (id) { var a = {}; try { a = JSON.parse(all["app_" + id] || "{}"); } catch (e) { /* 壊れた登録は、無いのと同じ */ } return { id: id, sheet: a.st ? "" : a.sheet || "", away: !!a.st }; }).filter(function (x) { return !x.away; });
}

/* 名簿の画面が呼ぶ、ただ1つの口。
     draft … 貼った名簿 { grade, cls, rows }／"hw"＝宿題チェックの名簿をもとにする／null＝覚えてある名簿
     go    … null＝見せるだけ（1件も書かない）／{ アプリ: 見せた時の印 }＝書く。印が違う（見せた後に相手が変わった）アプリには書かず、いまの差を見せ直す */
function apiRosterRun(draft, go) {
  var props = PropertiesService.getUserProperties(), all = props.getProperties(), now = new Date(), y = hubYear_(now), was = hubRoster_(all), books = {}, bad = {}, apps = hubGive_(all), me;
  apps.forEach(function (a) { if (a.sheet) try { books[a.id] = SpreadsheetApp.openById(a.sheet); } catch (e) { bad[a.id] = "シートを開けません。消したか、編集する権限がないようです"; } });
  if (draft === "hw") {
    if (!books.hw) throw new Error(bad.hw || "宿題チェックの、記録のスプレッドシートのURLが未登録です。");
    var v = hubBook_(apps.filter(function (a) { return a.id === "hw"; })[0].sheet), r1 = (v("名簿") || []).slice(1).filter(function (r) { return String(r[0]).indexOf("@") >= 0 || r[0] === ""; })[0] || [];
    draft = { grade: r1[1] || (was && was.grade) || "", cls: r1[2] || (was && was.cls) || "", rows: HubRead.names(v, Utilities.formatDate(now, "Asia/Tokyo", "yyyy-MM-dd")).map(function (x) { return [x[0], x[1], "", "", x[2]]; }) };
    if (!draft.rows.length) throw new Error("宿題チェックの「名簿」に、児童がいません。");
    if (!draft.grade || !draft.cls) return { need: draft, apps: [] };
  }
  if (draft) me = HubRoster.clean(draft); else if (was && was.fy === y.fy) me = was; else return { me: null, old: !!was, apps: [], boot: hubBoot_() };
  var lost = {}, keep = {};
  (was ? was.rows : []).forEach(function (r) { keep[HubRoster.key(r[1])] = r; });
  me.rows.forEach(function (r) { var k = keep[HubRoster.key(r[1])]; if (k) [2, 3, 4].forEach(function (i) { r[i] = r[i] || k[i]; }); });
  Object.keys(books).forEach(function (id) { var m; try { m = HubRoster.mails(id, books[id]); } catch (e) { return; } me.rows.forEach(function (r) { var x = m[HubRoster.key(r[1])]; if (!r[4] && x && x !== "2" && !lost[x]) r[4] = x; }); });
  me.rows.forEach(function (r) { if (r[4]) { if (lost[r[4]]) throw new Error("同じメールが2人に付いています：" + lost[r[4]] + "番・" + r[0] + "番。"); lost[r[4]] = r[0]; } });

  var body = JSON.stringify([y.fy, me.grade, me.cls, me.rows]), same = was && JSON.stringify([was.fy, was.grade, was.cls, was.rows]) === body, sent = same && was.sent || {}, v2 = same ? was.v : now.getTime().toString(36);
  var lock = LockService.getUserLock(); if (go && !lock.tryLock(10000)) throw new Error("ほかの画面が反映しています。少し待って、もう一度押してください。");
  try {
    var out = apps.map(function (a) {
      var o = { id: a.id, name: HUB_GIVE[a.id], say: [], left: [], stop: "" };
      if (!a.sheet) { o.none = true; return o; }
      if (bad[a.id]) { o.stop = bad[a.id]; return o; }
      try {
        var p = HubRoster.plan(a.id, books[a.id], me, y.fy, y.month); o.sig = JSON.stringify(p); o.say = p.say; o.left = p.left; o.stop = p.stop; o.n = HubRoster.size(p);
        if (go && o.n && !p.stop && go[a.id] !== undefined) {
          if (go[a.id] !== o.sig) o.moved = true;
          else { HubRoster.write(a.id, books[a.id], p); SpreadsheetApp.flush(); o.did = true; o.n = 0; }
        }
      } catch (e) { o.stop = String(e && e.message || e).slice(0, 200); }
      if (!o.stop && !o.n) sent[a.id] = v2; else delete sent[a.id];
      return o;
    });
    if (go || !draft) {
      var s = JSON.stringify({ v: v2, fy: y.fy, grade: me.grade, cls: me.cls, at: same ? was.at : Utilities.formatDate(now, "Asia/Tokyo", "yyyy-MM-dd"), rows: me.rows, sent: sent });
      if (encodeURIComponent(s).replace(/%../g, "x").length > 8800) throw new Error("名簿の文字が多すぎて、覚えられません。");
      props.setProperty("roster", s);
    }
  } finally { if (go) lock.releaseLock(); }
  return { me: { grade: me.grade, cls: me.cls, rows: me.rows }, draft: !!draft && !go && !same, apps: out, boot: hubBoot_() };
}

function apiRosterForget() { PropertiesService.getUserProperties().deleteProperty("roster"); return hubBoot_(); }

/* 中に入っているグループ分けが、開くたびに呼ぶ。渡すのは番号と氏名だけ */
function apiRoster() {
  var all = PropertiesService.getUserProperties().getProperties(), r = hubRoster_(all);
  if (!r) return { st: "none" };
  return hubRosterMeta_(all).old ? { st: "old" } : { st: "ok", list: r.rows.map(function (x) { return [x[0], x[1]]; }) };
}
