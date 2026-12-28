/* 1日の仕事：欠席・ToDo・時間割・明日の連絡帳。
   正本：欠席＝宿題チェックの「欠席」シート（校務盤は覚えない）。宿題と範囲・提出物＝宿題チェック（読むだけ）。
   ToDo・時間割・連絡帳の書き足し＝ユーザーのプロパティ（todo・tt・ren）。先生ごとで、ほかの先生からは読めない。
   画面へ返すのは番号まで。名字を返すのは、欠席を入れる格子を開いた時の apiKids だけ */
var HubDay = (function () {
  function str(v) { return String(v == null ? "" : v).trim(); }
  function num(v) { var s = str(v).normalize("NFKC"); return /^\d+$/.test(s) ? Number(s) : 0; }
  function day(v) { var m = /^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/.exec(str(v)); return m ? m[1] + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[3]).slice(-2) : ""; }
  function body(v) { return (v || []).slice(1); }
  function add(d, n) { var t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); }
  function dow(d) { return new Date(d + "T00:00:00Z").getUTCDay(); }
  function monday(d) { return add(d, -((dow(d) + 6) % 7)); }

  /* 国民の祝日か。決まりは宿題チェック（homework-scan の Domain.gs の isHoliday）と同じ */
  function fete(d) {
    var y = +d.slice(0, 4), md = d.slice(5), m = +d.slice(5, 7), n = +d.slice(8), leap = Math.floor((y - 1980) / 4), nth = Math.ceil(n / 7);
    if (["01-01", "02-11", "02-23", "04-29", "05-03", "05-04", "05-05", "08-11", "11-03", "11-23"].indexOf(md) >= 0) return true;
    if (m === 3 && n === Math.floor(20.8431 + 0.242194 * (y - 1980) - leap)) return true;
    if (m === 9 && n === Math.floor(23.2488 + 0.242194 * (y - 1980) - leap)) return true;
    return dow(d) === 1 && ((nth === 2 && (m === 1 || m === 10)) || (nth === 3 && (m === 7 || m === 9)));
  }
  function shut(d) { /* 土日・祝日・振替休日・祝日に挟まれた日 */
    if (dow(d) % 6 === 0 || fete(d)) return true;
    for (var p = add(d, -1); fete(p); p = add(p, -1)) if (dow(p) === 0) return true;
    return fete(add(d, -1)) && fete(add(d, 1));
  }
  /* 「日の品目」→ { 日付: [名前] }。提出物なしの日は [] */
  function items(sheet) {
    var by = {};
    body(sheet("日の品目")).forEach(function (r) { var d = day(r[0]), s = num(r[1]); if (!d) return; by[d] = by[d] || []; if (s >= 1 && s <= 9 && str(r[2])) by[d].push([s, str(r[2]).slice(0, 20)]); });
    Object.keys(by).forEach(function (d) { by[d] = by[d].sort(function (a, b) { return a[0] - b[0]; }).map(function (x) { return x[1]; }); });
    return by;
  }
  /* 「範囲」→ { 日付: { 名前: "12〜13ページ" } }。シートが無いのは、まだ使っていないだけ */
  function ranges(sheet) {
    var by = {};
    body(sheet("範囲")).forEach(function (r) { var d = day(r[0]), a = num(r[2]), b = num(r[3]); if (d && a && b) (by[d] = by[d] || {})[str(r[1])] = (num(r[5]) ? num(r[5]) + "ページ　" : "") + (a === b ? a : a + "〜" + b) + str(r[4]).slice(0, 4); });
    return by;
  }
  /* その日に集める宿題の文。連絡帳そのものは宿題ではないので入れない */
  function works(date, it, rg) { return (it[date] || []).filter(function (n) { return n !== "連絡帳"; }).map(function (n) { var t = (rg[date] || {})[n]; return n + (t ? "　" + t : ""); }); }
  function daily(sheet) { return body(sheet("品目")).filter(function (r) { return str(r[1]) && str(r[3]); }).map(function (r) { return str(r[1]).slice(0, 20); }); }
  function away(sheet) { var by = {}; body(sheet("欠席")).forEach(function (r) { var d = day(r[0]), n = num(r[1]); if (d && n) (by[d] = by[d] || {})[n] = true; }); return by; }
  /* 集めている一回の提出物：{ name, due, left:[番号] } */
  function forms(sheet, today, nos) {
    var lo = (+today.slice(0, 4) - (+today.slice(5, 7) >= 4 ? 0 : 1)) + "-04-01", out = [];
    body(sheet("一回の提出物")).forEach(function (r) {
      if (!str(r[0]) || str(r[5]) || day(r[4]) < lo) return;
      var ok = {}; (str(r[7]) + "," + str(r[8])).split(/[^0-9]+/).forEach(function (n) { ok[+n] = true; });
      out.push({ name: str(r[1]).replace(/\s+/g, " ").slice(0, 16) || "名前なし", due: day(r[2]), left: nos.filter(function (n) { return !ok[n]; }) });
    });
    return out;
  }
  /* 休み明けの児童。直前の登校日までつづけて休み、きょうは来ている児童。work＝休んでいる間に出した宿題（休んだ次の日から、きょうまでに集める物） */
  function back(today, nos, it, rg, off, fs) {
    var days = Object.keys(it).filter(function (d) { return d < today && d >= add(today, -40); }).sort().reverse();
    return nos.filter(function (n) { return days[0] && (off[days[0]] || {})[n] && !(off[today] || {})[n]; }).map(function (n) {
      var run = []; for (var i = 0; i < days.length && (off[days[i]] || {})[n]; i++) run.push(days[i]);
      var first = run[run.length - 1], work = [];
      Object.keys(it).sort().forEach(function (d) { if (d > first && d <= today) works(d, it, rg).forEach(function (w) { if (work.indexOf(w) < 0) work.push(w); }); });
      return { no: n, from: first, to: run[0], work: work, forms: fs.filter(function (f) { return f.left.indexOf(n) >= 0; }).map(function (f) { return f.name; }) };
    });
  }
  /* いまの様子。シートへの書き込みは無い */
  function see(sheet, today) {
    var hw = HubRead.one("homework", sheet, today), nos = HubRead.names(sheet, today).map(function (x) { return x[0]; }), it = items(sheet), rg = ranges(sheet), off = away(sheet), fs = forms(sheet, today, nos);
    var gone = nos.filter(function (n) { return (off[today] || {})[n]; });
    /* 予約：あすから後の欠席 { 番号: [日付] } */
    var later = {}; Object.keys(off).sort().forEach(function (d) { if (d > today) nos.forEach(function (n) { if (off[d][n]) (later[n] = later[n] || []).push(d); }); });
    return { abs: gone, later: later, hw: { left: (hw.cells && hw.left !== undefined ? hw.cells.on : []).map(function (i) { return nos[i]; }), say: hw.say || "" }, forms: fs, back: back(today, nos, it, rg, off, fs) };
  }
  /* 明日の連絡帳の材料 */
  function note(sheet, today, want) {
    var it = sheet ? items(sheet) : {}, rg = sheet ? ranges(sheet) : {}, d = want;
    if (!d) d = Object.keys(it).concat(Object.keys(rg)).filter(function (x) { return x > today; }).sort()[0];
    if (!want && (!d || d > add(today, 7))) { d = add(today, 1); while (shut(d)) d = add(d, 1); }
    var set = !!it[d], list = set || !sheet ? works(d, it, rg) : (function () { var o = {}; o[d] = daily(sheet); return works(d, o, rg); })();
    var fs = !sheet ? [] : forms(sheet, today, HubRead.names(sheet, today).map(function (x) { return x[0]; })).filter(function (f) { return f.left.length && f.due >= d && f.due <= add(d, 7); }).map(function (f) { return { name: f.name, due: f.due }; });
    return { date: d, set: set, hw: list, forms: fs };
  }

  /* 宿題チェックの名簿の、いちばん多い学年 */
  function grade(sheet) {
    var v = sheet("名簿") || [], c = v[0] ? v[0].map(str).indexOf("学年") : -1, n = {}; if (c < 0) return 0;
    body(v).forEach(function (r) { var g = num(r[c]); if (g >= 1 && g <= 6) n[g] = (n[g] || 0) + 1; });
    return +Object.keys(n).sort(function (a, b) { return n[b] - n[a]; })[0] || 0;
  }

  /* 欠席を1人分だけ書く（dates＝その児童の日。先の日も書ける）。ほかの行には触らない（同じ時に宿題チェックが書いても、消し合わない） */
  function absent(book, dates, no, on) {
    var s = book.getSheetByName("欠席"), v = s ? s.getRange(1, 1, Math.max(1, s.getLastRow()), 2).getDisplayValues() : [];
    if (!s || !book.getSheetByName("日の品目")) throw new Error("宿題チェックの「欠席」シートがありません。ちがうスプレッドシートかもしれません");
    if (str(v[0][0]) !== "日付" || str(v[0][1]) !== "番号") throw new Error("宿題チェックの「欠席」シートの形が違います");
    var at = [], free = [], has = {}, end = v.length;
    v.forEach(function (r, i) { if (!i) return; if (num(r[1]) === no && dates.indexOf(day(r[0])) >= 0) { at.push(i + 1); has[day(r[0])] = true; } else if (!str(r[0]) && !str(r[1])) free.push(i + 1); });
    if (on) dates.forEach(function (d) { if (has[d]) return; has[d] = true; mark(s, free.shift() || ++end, [d, String(no)]); });
    else at.forEach(function (r) { mark(s, r, ["", ""]); });
    SpreadsheetApp.flush();
  }
  /* 欠席を書くのは、ここだけ。1行の2マス（日付・番号）に限る */
  function mark(s, row, pair) {
    if (row > s.getMaxRows()) s.insertRowsAfter(s.getMaxRows(), 1);
    s.getRange(row, 1, 1, 2).setValues([pair]);
  }
  return { str: str, num: num, day: day, add: add, dow: dow, monday: monday, shut: shut, see: see, note: note, grade: grade, absent: absent, away: away };
})();

function hubToday_() { return Utilities.formatDate(new Date(), "Asia/Tokyo", "yyyy-MM-dd"); }
function hubProp_(all, k, none) { try { return JSON.parse(all[k] || "null") || none; } catch (e) { return none; } }
function hubHw_(all) { return (hubGive_(all).filter(function (a) { return a.id === "hw"; })[0] || {}).sheet || ""; }
/* 大きすぎる時は、書く前に断る（プロパティは1つ9KBまで） */
function hubPut_(k, o, what) { var t = JSON.stringify(o); if (unescape(encodeURIComponent(t)).length > 8800) throw new Error(what + "が多すぎて、覚えられません。済んだ物を消してください。"); PropertiesService.getUserProperties().setProperty(k, t); }
function hubLocked_(f) { var l = LockService.getUserLock(); if (!l.tryLock(10000)) throw new Error("ほかの画面が保存中です。少し待って、もう一度押してください。"); try { return f(); } finally { l.releaseLock(); } }

/* 済んだ物は、その日のうちは残し、次の日に消す。毎週の物は、週が替わると、まだに戻る */
function hubTodo_(all, today) {
  var t = hubProp_(all, "todo", {}), mon = HubDay.monday(today), ret = {};
  var list = (Array.isArray(t.list) ? t.list : []).filter(function (x) { return !x.done || x.done >= today || /^w/.test(x.due); }).map(function (x) { if (x.done && x.done < mon) delete x.done; return x; });
  Object.keys(t.ret || {}).forEach(function (k) { if (k.slice(0, 10) === today) ret[k] = 1; });
  return { n: t.n || 1, list: list, ret: ret };
}
/* 開いた時・戻った時・5分ごとに、画面が呼ぶ */
function apiDay() {
  var all = PropertiesService.getUserProperties().getProperties(), today = hubToday_(), id = hubHw_(all), out = { today: today, todo: hubTodo_(all, today), sheet: !!id };
  var sheet = null;
  if (id) try { sheet = hubBook_(id); var d = HubDay.see(sheet, today); Object.keys(d).forEach(function (k) { out[k] = d[k]; }); } catch (e) { out.err = String(e && e.message || e).slice(0, 200); }
  out.note = hubNote_(all, sheet, today, "", ""); /* 盤の帯に出す、次に集める日の連絡帳 */
  return out;
}
/* 欠席を入れる格子。番号と名字だけ */
function apiKids() {
  var all = PropertiesService.getUserProperties().getProperties(), r = hubRoster_(all), id = hubHw_(all), list;
  if (r && !hubRosterMeta_(all).old) list = hubLive_(r, 1).map(function (x) { return [x[0], x[1]]; });
  else if (id) list = HubRead.names(hubBook_(id), hubToday_());
  else throw new Error("名簿がありません。先に名簿を貼ってください。");
  return list.map(function (x) { return [x[0], String(x[1]).split(/[\s　]+/)[0].slice(0, 8)]; });
}
function apiAbsent(no, on, dates) { /* dates＝先の日の予約。無ければ、きょう */
  var today = hubToday_(), list = Array.isArray(dates) ? dates.map(HubDay.day) : [today];
  if (!list.length || list.length > 30 || list.some(function (d) { return !d || d < today || d > HubDay.add(today, 200); })) throw new Error("日付が読めません。");
  no = HubDay.num(no); if (!no || no > 99) throw new Error("番号が読めません。");
  var id = hubHw_(PropertiesService.getUserProperties().getProperties()), book;
  if (!id) throw new Error("宿題チェックの、記録のスプレッドシートのURLが未登録です。");
  try { book = SpreadsheetApp.openById(id); } catch (e) { throw new Error("宿題チェックの" + hubWhy_(e, "編集する")); }
  hubLocked_(function () { HubDay.absent(book, list, no, !!on); });
  return apiDay();
}
/* 中に入っているグループ分けが、名簿の後に呼ぶ。きょう欠席の番号だけ。読めない時は null */
function apiAway() {
  var id = hubHw_(PropertiesService.getUserProperties().getProperties()); if (!id) return null;
  return Object.keys(HubDay.away(hubBook_(id))[hubToday_()] || {}).map(Number);
}
/* ToDo を1つ変える。x = { add:{ w:"k"児童・"t"教師, no, t, due } }／{ id, done }／{ id, drop:1 }／{ ret:番号, done } */
function apiTodo(x) {
  return hubLocked_(function () {
    var today = hubToday_(), t = hubTodo_(PropertiesService.getUserProperties().getProperties(), today); x = x || {};
    if (x.add) {
      var a = x.add, text = String(a.t || "").replace(/\s+/g, " ").trim().slice(0, 60), due = String(a.due || ""), no = HubDay.num(a.no);
      if (!text) throw new Error("ToDoの中身を入れてください。");
      if (due && !/^(\d{4}-\d\d-\d\d|w[1-5])$/.test(due)) throw new Error("日付が読めません。");
      var o = { id: t.n++, w: a.w === "k" ? "k" : "t", t: text, due: due }; if (o.w === "k" && no && no < 100) o.no = no; t.list.push(o);
    } else if (x.ret) { var k = today + "/" + HubDay.num(x.ret); if (x.done) t.ret[k] = 1; else delete t.ret[k]; }
    else { t.list = t.list.filter(function (o) { if (o.id !== x.id) return true; if (x.drop) return false; if (x.done) o.done = today; else delete o.done; return true; }); }
    hubPut_("todo", t, "ToDo"); return t;
  });
}

/* 時間割：{ weeks:{ 月曜の日付: [[朝,1,…,6]×5日] } }。新しい3週だけを残す。row＝貼った表の中で、自分の組が上から何番目か */
function hubTt_(all) { var t = hubProp_(all, "tt", null); return t && t.weeks ? t : null; }
function apiTtSave(x) {
  var mon = HubDay.day(x && x.week), rows = x && x.rows;
  if (!mon || HubDay.dow(mon) !== 1) throw new Error("週の月曜日が読めません。");
  if (!Array.isArray(rows) || rows.length !== 5 || !rows.every(function (r) { return Array.isArray(r) && r.length === 7; }) || !rows.some(function (r) { return r.some(String); })) throw new Error("時間割が読めません。");
  return hubLocked_(function () {
    var t = hubTt_(PropertiesService.getUserProperties().getProperties()) || { weeks: {} };
    t.weeks[mon] = rows.map(function (r) { return r.map(function (c) { return HubDay.str(c).replace(/\s+/g, "").slice(0, 6); }); });
    t.row = Math.max(0, Math.min(29, HubDay.num(x.row)));
    Object.keys(t.weeks).sort().reverse().slice(3).forEach(function (k) { delete t.weeks[k]; });
    hubPut_("tt", t, "時間割"); return t;
  });
}
/* 明日の連絡帳。date が空なら、次に宿題を集める日 */
/* 担当の学年：校務盤の今年度の名簿。無ければ、宿題チェックの名簿。分からなければ 0 */
function hubGrade_(all, sheet) {
  var r = hubRoster_(all); if (r && r.grade && r.fy === hubYear_(new Date()).fy) return +r.grade;
  if (sheet) try { return HubDay.grade(sheet); } catch (e) { return 0; } /* 読めない時のわけは、apiNote が出す */
  return 0;
}
function apiNote(date, step) { /* step＝1か-1 の時は、休みの日をとばして進む・戻る */
  var all = PropertiesService.getUserProperties().getProperties(), today = hubToday_(), id = hubHw_(all), want = HubDay.day(date), err = "", sheet = null;
  if (want && step) { while (HubDay.shut(want) && want > today) want = HubDay.add(want, step > 0 ? 1 : -1); if (want < today) want = today; }
  if (id) try { sheet = hubBook_(id); } catch (e) { err = String(e && e.message || e).slice(0, 200); }
  else err = "宿題チェックの、記録のスプレッドシートのURLが未登録です";
  return hubNote_(all, sheet, today, want, err);
}
function hubNote_(all, sheet, today, want, err) {
  var o = null, ren = hubProp_(all, "ren", {});
  if (sheet) try { o = HubDay.note(sheet, today, want); } catch (e) { err = String(e && e.message || e).slice(0, 200); }
  o = o || HubDay.note(null, today, want); o.err = err || ""; o.today = today; o.grade = hubGrade_(all, sheet); o.tt = hubTt_(all); o.more = ren[o.date] || { hw: "", it: "" };
  return o;
}
/* 連絡帳の書き足し。その日の分だけを替え、きょうより前の日の分は消す */
function apiNoteSave(date, more) {
  var d = HubDay.day(date); if (!d) throw new Error("日付が読めません。");
  function text(v) { return String(v || "").replace(/\r/g, "").slice(0, 300); }
  return hubLocked_(function () {
    var ren = hubProp_(PropertiesService.getUserProperties().getProperties(), "ren", {}), today = hubToday_();
    ren[d] = { hw: text(more && more.hw), it: text(more && more.it) }; if (more && more.gym === 0) ren[d].gym = 0; /* 体操服を出さない日 */
    Object.keys(ren).forEach(function (k) { if (k < today || (!ren[k].hw && !ren[k].it && ren[k].gym !== 0)) delete ren[k]; });
    hubPut_("ren", ren, "連絡帳の書き足し"); return true;
  });
}
