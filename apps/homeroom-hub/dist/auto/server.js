/* apps/homeroom-hub/src/server/ の Code.gs・read.gs・roster.gs・move.gs・seat.gs・day.gs・mate.gs をつないで scripts/build.py が作る。正本を直すこと。 */

/* 校務盤（アプリのホームページ）のサーバー側。GAS には貼らない。貼るのは Loader.gs で、これは GitHub から取って動かす。
   公開は「次のユーザーとして実行：ウェブアプリにアクセスしているユーザー」。開いた先生の権限で動くので、
   登録（ユーザーのプロパティ）は先生ごとに分かれ、読めるシートも、その先生が見られるものだけになる。
   ほかのアプリへ書き込むのは、名簿を配る時（roster.gs の HubRoster.write）と、席を届ける時（seat.gs の HubSeat の write）と、欠席を入れる時（day.gs の HubDay の mark）の3か所だけ（tests/server.test.mjs が見張る） */
var HUB_VER = 6;            /* 画面とのやりとりの形の版。変えたら src/main.js の HUB_WANT も同じ数にする */
var HUB_NEED = 1;           /* 要る読み込み係の版（Loader.gs の HUB_LOADER）。足りない時は、画面に「貼り直してください」が出る */
var HUB_MAX_APPS = 60;

/* 中に入っているアプリ：記号 → HTML ファイルの名前と、タブの名前。絵は shared/icons/favicon/ */
var HUB_PAGES = { clock: { file: "Clock", title: "教室の時計" }, grp: { file: "Group", title: "グループ分け" } };
/* 校務盤のタブのアイコン（apps/homeroom-hub/icon.png。版を固定。絵を変えたら、そのコミット番号に直す） */
var HUB_ICON = "https://cdn.jsdelivr.net/gh/sankisuguya-create/homeroom-tools@34398d16e316cafa9ae3961935f74e358ee36a9c/apps/homeroom-hub/icon.png";
var HUB_ICONS = "https://cdn.jsdelivr.net/gh/sankisuguya-create/homeroom-tools@1eeb8483a623e39382c51de29987995696fc1e3a/shared/icons/favicon/";

function hubPage_(id) {
  var p = HUB_PAGES[id], out = HtmlService.createHtmlOutput(hubFile_(p.file));
  out.setTitle(p.title).addMetaTag("viewport", "width=device-width, initial-scale=1");
  try { out.setFaviconUrl(HUB_ICONS + id + ".png"); } catch (e) { /* アイコンが無くても開く */ }
  return out;
}

function hubOpen_(e) {
  var want = String((e && e.parameter && e.parameter.app) || "");
  if (Object.prototype.hasOwnProperty.call(HUB_PAGES, want)) return hubPage_(want);
  var page = hubFile_("Index");
  var b = hubBoot_(); b.last = hubLast_(b.apps);
  var boot = JSON.stringify(b).replace(/</g, "\\u003c").replace(/\u2028|\u2029/g, " ");
  var out = HtmlService.createHtmlOutput(page.replace(/["']__HUB_BOOT__["']/, function () { return boot; }))
    .setTitle("校務盤").addMetaTag("viewport", "width=device-width, initial-scale=1");
  try { out.setFaviconUrl(HUB_ICON); } catch (e) { /* アイコンが無くても開く */ }
  return out;
}

function hubBoot_() {
  var all = PropertiesService.getUserProperties().getProperties(), apps = {}, look = {}, board = null;
  Object.keys(all).forEach(function (k) {
    try { if (k.indexOf("app_") === 0) apps[k.slice(4)] = JSON.parse(all[k]); else if (k === "look") look = JSON.parse(all[k]); else if (k === "board") board = JSON.parse(all[k]); } catch (e) { /* 壊れた1件は飛ばす。ほかの登録まで見えなくしない */ }
  });
  var self = ""; try { self = ScriptApp.getService().getUrl() || ""; } catch (e) { /* 分からない時は、中のアプリが「未接続」になる */ }
  return { ver: HUB_VER, rel: HUB_NOW.rel.ver, by: HUB_NOW.rel.by || "", day: HUB_NOW.rel.at || "", bad: !!HUB_NOW.rel.bad, fresh: !!HUB_NOW.fresh, old: HUB_LOADER < HUB_NEED, self: self, apps: apps, look: look, board: board, roster: hubRosterMeta_(all), seat: hubSeatMeta_(all), tt: !!hubTt_(all) };
}

function hubCell_(c) { return Array.isArray(c) && c.length === 2 && c.every(function (n) { return typeof n === "number" && n % 1 === 0 && Math.abs(n) < 20; }); }

/* 画面が描き終わって動き出した印。呼べたことが返事（Loader.gs の hubSure_ が「動く版」と覚える） */
function apiAlive() { return true; }
/* 「控え」の文。GitHub が無くても動かすために、先生が Apps Script に貼る（Loader.gs の hubPack_ が読む） */
function apiPack() {
  if (typeof hubPackText_ !== "function") throw new Error("読み込み係が古い版です。先に Loader.gs を貼り直してください");
  return { text: hubPackText_(), day: HUB_NOW.rel.at };
}

/* 受け取った登録を、決まった項目だけに作り直す（知らない項目・長すぎる文字・https 以外のURLは入れない） */
function hubClean_(id, r) {
  if (!/^[a-z][a-z0-9]{0,19}$/.test(String(id))) throw new Error("アプリの記号が読めません。");
  function text(v, n) { return String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n); }
  var o = {}, url = String(r.url || "").trim(), sheet = String(r.sheet || "").trim(), m;
  if (url) { if (!/^https:\/\/[^\s"'<>]+$/.test(url) || url.length > 1500) throw new Error("URLは https:// から始まるものを貼ってください。"); o.url = url; }
  if (sheet) { m = /\/spreadsheets\/(?:u\/\d+\/)?d\/([\w-]{20,})/.exec(sheet) || /^([\w-]{20,})$/.exec(sheet); if (!m) throw new Error("スプレッドシートのURLが読めません。シートを開いた時の、上の欄のURLを貼ってください。"); o.sheet = m[1]; }
  if (r.st === "rest" || r.st === "into") o.st = r.st;
  if (o.st === "into") { if (!/^[a-z][a-z0-9]{0,19}$/.test(String(r.into)) || r.into === id) throw new Error("まとめる先を選んでください。"); o.into = String(r.into); }
  if (/^x/.test(id)) {
    o.name = text(r.name, 20); if (!o.name) throw new Error("アプリの名前を入れてください。");
    o.kind = ["send", "tie", "learn", "tool"].indexOf(r.kind) >= 0 ? r.kind : "tool";
    if (hubCell_(r.at)) o.at = r.at;
    o.links = (Array.isArray(r.links) ? r.links : []).slice(0, 6).filter(function (l) { return l && /^[a-z][a-z0-9]{0,19}$/.test(String(l.to)) && l.to !== id; })
      .map(function (l) { return { to: String(l.to), dir: l.dir === "from" ? "from" : "to", what: text(l.what, 20) }; });
  }
  return o;
}

/* 登録をまとめて直す。map = { id: 登録 または null（消す） }。1件でも読めなければ、1件も書かない */
function apiSaveApps(map) {
  var props = PropertiesService.getUserProperties(), put = {}, del = [];
  Object.keys(map || {}).forEach(function (id) {
    if (map[id] === null) { if (!/^[a-z][a-z0-9]{0,19}$/.test(id)) throw new Error("アプリの記号が読めません。"); del.push("app_" + id); }
    else put["app_" + id] = JSON.stringify(hubClean_(id, map[id]));
  });
  var lock = LockService.getUserLock();
  if (!lock.tryLock(10000)) throw new Error("ほかの画面が保存中です。少し待って、もう一度押してください。");
  try {
    var have = props.getProperties(), n = {};
    Object.keys(have).concat(Object.keys(put)).forEach(function (k) { if (k.indexOf("app_") === 0 && del.indexOf(k) < 0) n[k] = 1; });
    if (Object.keys(n).length > HUB_MAX_APPS) throw new Error("アプリは" + HUB_MAX_APPS + "個までです。");
    if (Object.keys(put).length) props.setProperties(put, false);
    del.forEach(function (k) { props.deleteProperty(k); });
  } finally { lock.releaseLock(); }
  return hubBoot_();
}

/* 盤の広さと、アプリの置き場を覚える。null なら、はじめの配置に戻す */
function apiSaveBoard(board) {
  var props = PropertiesService.getUserProperties();
  if (board === null) { props.deleteProperty("board"); return hubBoot_(); }
  var a = board && board.area, at = {}, n = 0;
  if (!Array.isArray(a) || a.length !== 4 || !a.every(function (v, i) { return typeof v === "number" && v % 1 === 0 && Math.abs(v) <= (i < 2 ? 8 : 4); }) || a[0] > a[1] || a[2] > a[3]) throw new Error("盤の広さが読めません。");
  Object.keys(board.at || {}).forEach(function (id) {
    if (!/^[a-z][a-z0-9]{0,19}$/.test(id) || !hubCell_(board.at[id])) throw new Error("アプリの置き場が読めません。");
    if (++n > HUB_MAX_APPS * 2) throw new Error("置き場が多すぎます。");
    at[id] = board.at[id];
  });
  var edge = {}; Object.keys(board.edge || {}).forEach(function (id) {
    var r = board.edge[id];
    if (!/^[a-z][a-z0-9]{0,19}$/.test(id) || !/^[nesw]-?\d{1,2}$/.test(r) || Object.keys(edge).length > 9) throw new Error("小さなノードの置き場が読めません。");
    edge[id] = r;
  });
  props.setProperty("board", JSON.stringify(board.flat ? { area: a, at: at, edge: edge, flat: 1 } : { area: a, at: at, edge: edge }));
  return hubBoot_();
}

function apiSaveLook(look) {
  var o = {}, all = { face: ["screen", "icon"], btn: ["icon", "layer"], tags: ["0", "1"], mode: ["plan", "near"], skin: ["black", "neon", "clay"], flow: ["pump", "dot"], paper: ["0", "1"] };
  Object.keys(all).forEach(function (k) { if (look && all[k].indexOf(look[k]) >= 0) o[k] = look[k]; });
  PropertiesService.getUserProperties().setProperty("look", JSON.stringify(o));
  return true;
}

/* 前に読んだ様子（きょうの分だけ）：{ シートのID: { at, today, apps } }。開いた時に、読み終わるのを待たずに出すため。
   先生ごとの一時保存（ほかの先生からは読めない。長くて6時間で消える）に置く。入れるのは apiStatus が画面へ返す物だけで、氏名は無い */
function hubLast_(apps) {
  var ids = {}, out = {};
  try {
    Object.keys(apps).forEach(function (k) { if (apps[k].sheet) ids["st:" + apps[k].sheet] = 1; });
    ids = Object.keys(ids); if (!ids.length) return out;
    var today = hubToday_(), got = CacheService.getUserCache().getAll(ids);
    ids.forEach(function (k) { var x = JSON.parse(got[k] || "null"); if (x && x.today === today) out[k.slice(3)] = x; });
  } catch (e) { return {}; /* ここで転んでも、画面は必ず開く。読み終わるまで待つだけ */ }
  return out;
}
/* 読めた冊は覚え、読めない冊は忘れる（止まったことを、次に開いた時に隠さない） */
function hubKeepLast_(books, out) {
  try {
    var c = CacheService.getUserCache(), put = {}, del = [];
    Object.keys(books).forEach(function (s) {
      var apps = {}, ok = true; books[s].forEach(function (i) { apps[i] = out.apps[i]; if (out.apps[i].err && !out.apps[i].none) ok = false; });
      if (ok) put["st:" + s] = JSON.stringify({ at: out.at, today: out.today, apps: apps }); else del.push("st:" + s);
    });
    if (Object.keys(put).length) c.putAll(put, 21600); if (del.length) c.removeAll(del);
  } catch (e) { console.error("様子を覚えられません: " + e.message); }
}

/* いまの様子を読む。list = [{id, read, sheet}]。読めないアプリがあっても、ほかのアプリの分は返す。
   day＝1 なら、1日の仕事（apiDay の返事）も付ける。宿題チェックの同じシートを、2つの呼び出しで2度読まないため */
function apiStatus(list, day) {
  var books = {}, ids = {}, out = {}, now = new Date(), today = Utilities.formatDate(now, "Asia/Tokyo", "yyyy-MM-dd");
  (Array.isArray(list) ? list : []).slice(0, HUB_MAX_APPS).forEach(function (a) {
    (ids[a.sheet] = ids[a.sheet] || []).push(a.id);
    try {
      var b = books[a.sheet] || (books[a.sheet] = hubBook_(String(a.sheet)));
      out[a.id] = HubRead.one(String(a.read || ""), b, today);
    } catch (e) { out[a.id] = { err: String(e && e.message || e).slice(0, 160) }; }
  });
  var r = { ver: HUB_VER, at: Utilities.formatDate(now, "Asia/Tokyo", "H:mm"), today: today, apps: out };
  hubKeepLast_(ids, r); if (day) r.day = hubDay_(books);
  return r;
}

/* シートを開けないわけ。Google の文も付ける（許可の不足・相手の権限・Excel のままを、同じ文にしない） */
function hubWhy_(e, can) {
  var m = String(e && e.message || e).replace(/\s+/g, " ").trim();
  if (/auth\/spreadsheets|指定された権限|permissions are not sufficient/i.test(m)) return "校務盤に、スプレッドシートの許可が付いていません。許可し直してください。許可の画面にスプレッドシートが出ない時は、配った人が appsscript.json を貼り、新バージョンで公開し直します";
  return "シートを開けません。" + can + "権限がないか、消したか、Excel のままのファイルです（" + m.slice(0, 90) + "）";
}
/* 1冊を開き、シートの中身を返す関数を作る。同じシートは1回しか読まない */
function hubBook_(id) {
  var ss, memo = {};
  try { ss = SpreadsheetApp.openById(id); } catch (e) { throw new Error(hubWhy_(e, "見る")); }
  function read(name, w) {
    var k = name + "/" + (w || ""); if (memo[k] !== undefined) return memo[k];
    var sh = ss.getSheetByName(name); if (!sh) return (memo[k] = null);
    /* 往復を減らすため、行と列の数を聞かずに、入っている所を1回で取る。何も無いシートは、空のマス1つで返る */
    if (name !== "記録" && !w) { var v = sh.getDataRange().getDisplayValues(); return (memo[k] = v.length === 1 && v[0].join("") === "" ? [] : v.map(function (r) { return r.slice(0, 12); })); }
    var last = sh.getLastRow(), cols = Math.min(w || 12, sh.getLastColumn()); if (last < 1 || cols < 1) return (memo[k] = []);
    /* 「記録」は1日ごとに増えるので、新しい方の400行だけを読む（きょうの行は必ず終わりの方にある）。列の数を決めて頼まれた時は、全部の行を読む */
    var from = name === "記録" && !w ? Math.max(1, last - 399) : 1, rows = sh.getRange(from, 1, last - from + 1, cols).getDisplayValues();
    return (memo[k] = from > 1 ? [[]].concat(rows) : rows);
  }
  read.title = function () { return ss.getName(); }; /* 使う所だけが聞く */
  return read;
}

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
     終わった＝名簿の児童が1人でも、その単元の終了No（かその後）まで書いている（利用者の決定 2026-12）。記号の中身・平均は返さない */
  function notes(sheet, today) {
    need(sheet("単元マスタ"), "単元マスタ"); need(sheet("名簿"), "名簿");
    var fy = +yearStart(today).slice(0, 4), y = 0, kid = {}, far = {}, wait = [], done = 0;
    (sheet("設定") || []).forEach(function (r) { if (str(r[0]) === "年度") y = num(r[1]) || 0; });
    if (y && y < fy) return { say: "ノート評価が" + y + "年度のままです" };
    body(sheet("名簿")).forEach(function (r) { var id = str(r[0]); if (id) kid[id] = true; });
    body(need(sheet("記録", 4), "記録")).forEach(function (r) {
      var s = str(r[0]), id = str(r[1]), n = num(r[2]); if (!s || !kid[id] || !n || !str(r[3])) return;
      far[s] = Math.max(far[s] || 0, n);
    });
    body(sheet("単元マスタ")).forEach(function (r) {
      var to = num(r[3]); if (!to || !str(r[1]) || !(far[str(r[0])] >= to)) return;
      if (str(r[6]).toUpperCase() === "TRUE") done++; else wait.push((str(r[0]) + "「" + str(r[1]) + "」").replace(/\s+/g, " ").slice(0, 20));
    });
    var n = wait.length, all = Math.min(24, n + done), on = []; for (var i = 0; i < Math.min(n, 24); i++) on.push(i);
    return { left: n, unit: "つ", rest: n ? "評価がまだの単元が" + n + "つ（" + wait.slice(0, 3).join("、") + (n > 3 ? " ほか" : "") + "）" : "", say: n ? "" : done ? "終わった単元は、全部評価しました" : "まだ、終わった単元はありません", cells: all ? { n: all, cols: all > 12 ? 6 : all > 4 ? 3 : 2, on: on } : null };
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

  var READERS = { homework: homework, forms: forms, notes: notes, survey: survey };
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

/* いまの席：席替えで決めた一番新しい席を校務盤が1つ持ち、席を使うアプリへ届ける。
   席替えの記録（「席」シート）の形を知っているのは、ここだけ。席を使うアプリが増えたら、HUB_SEAT_TO に1行足す。
   持つのは、番号・机の位置・班・決めた日時だけ（ユーザーのプロパティ seat：{ v, at, rows:[[番号, 横, 縦]], han:[[番号, 班（1から）]], sent:{ アプリ: { v, s:シート, kept } } }）。
   横・縦は机の中心で、席替えで決めた間隔のまま渡す（詰めない・丸めて格子にしない）。机1つ＝横80・奥行き60、20＝約15cm。受け取る側は、横と縦を同じ縮尺で描く。
   氏名・席の条件・取り込んだ配慮の程度は読まない。
   名簿と違い、先に見せずに書く。席を入れ替えても、提出の記録は1件も変わらないため */
var HUB_SEAT_TO = {
  /* 列の並びは homework-scan/gas/Domain.gs の SCHEMA「座席」が正本。縦は大きいほど後ろ（席替えの x・y と同じ向き） */
  hw: { name: "宿題チェック", tab: "座席", head: ["番号", "横", "縦"], must: ["名簿", "日の品目"],
    /* 席替えの全部の回。前の日を開いた時に、その日の席で並べるため。もと＝「席替え」はここが書き、「手」は宿題チェックで手で入れた席 */
    log: { tab: "座席の記録", head: ["決めた日時", "番号", "横", "縦", "もと"] } }
};

var HubSeat = (function () {
  function str(v) { return String(v == null ? "" : v).trim(); }
  function line(r) { return r.join(","); }

  /* 「席」シート：[回, テンプレート, 番号, 班, x, y] の行 → 古い順の [{ at, rows }]。列の並びは sociometry/src/Code.gs の apiSaveSeats が正本 */
  function rounds(v) {
    var by = {}, han = {};
    (v || []).forEach(function (r) {
      var at = str(r[0]), no = parseInt(r[2], 10), x = str(r[4]), y = str(r[5]);
      if (!/^\d{4}\/\d{2}\/\d{2}/.test(at) || !(no > 0) || x === "" || y === "" || !isFinite(x) || !isFinite(y)) return;
      (han[at] = han[at] || []).push([no, (parseInt(r[3], 10) || 0) + 1]); (by[at] = by[at] || []).push([no, Math.round(Number(x)), Math.round(Number(y))]);
    });
    return Object.keys(by).sort().map(function (at) { return { at: at, rows: by[at].sort(function (a, b) { return a[0] - b[0]; }), han: han[at] }; });
  }
  /* 欠席で、いまの席の班と隣がどうなるか。thin＝欠席のせいで1人か2人になった班 [[班, 来ている人数]]、lone＝隣が休みで1人になる番号。
     隣＝同じ班で、机の間が幅ちょうど（80。席替えの Seats.html の W と同じ）の相手。班が無い（han を覚える前の）席では何も出さない */
  function thin(seat, abs, nos) {
    if (!seat || !seat.han || !abs.length) return null;
    var han = {}, n = {}, on = {}, off = {}, rows = seat.rows.filter(function (a) { return nos.indexOf(a[0]) >= 0; }); /* 席を決めた後に転出した児童は、数えない */
    seat.han.forEach(function (x) { if (nos.indexOf(x[0]) < 0) return; han[x[0]] = x[1]; n[x[1]] = (n[x[1]] || 0) + 1; }); abs.forEach(function (a) { off[a] = 1; if (han[a]) on[han[a]] = (on[han[a]] || 0) + 1; });
    var lone = rows.filter(function (a) {
      var side = off[a[0]] ? [] : rows.filter(function (b) { return a !== b && han[a[0]] === han[b[0]] && Math.abs(Math.hypot(a[1] - b[1], a[2] - b[2]) - 80) <= 3; });
      return side.length && side.every(function (b) { return off[b[0]]; });
    }).map(function (a) { return a[0]; });
    return { thin: Object.keys(on).map(function (h) { return [+h, n[h] - on[h]]; }).filter(function (x) { return x[1] <= 2 && n[x[0]] > 2; }), lone: lone };
  }
  /* 中身も版に入れる。同じ回を直して決め直した時も、届け直すため */
  function version(r) { var h = 0, t = r.rows.map(line).join(";"); for (var i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return r.at + "|" + (h >>> 0).toString(36); }
  function grid(s, w) { var n = s ? s.getLastRow() : 0; return n < 1 ? [] : s.getRange(1, 1, n, w).getDisplayValues(); }
  function twice(rows) {
    var no = {}, at = {}, bad = "";
    rows.forEach(function (r) { var p = r[1] + "," + r[2]; if (no[r[0]]) bad = r[0] + "番の席が2つあります"; else if (at[p]) bad = at[p] + "番と" + r[0] + "番が、同じ場所にいます"; no[r[0]] = 1; at[p] = r[0]; });
    return bad;
  }

  function hash(t) { var h = 0; for (var i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
  function fy(at) { var m = /^(\d{4})\D(\d{1,2})/.exec(at); return m ? +m[1] - (+m[2] < 4 ? 1 : 0) : 0; }
  /* 席替えの全部の回を写す。取り消した回は消える。席替えのファイルは年度ごとに替わるので、ここに回の無い年度の分と、手で入れた席には触らない。
     1人が2つの席にいるなどの、壊れた回はとばす */
  function keep(book, to, all) {
    var s = book.getSheetByName(to.tab), w = to.head.length, v = grid(s, w), years = {}, ok = all.filter(function (r) { return !twice(r.rows); });
    if (v.length && line(v[0].map(str)) !== line(to.head)) throw new Error("「" + to.tab + "」シートの形が違います");
    all.forEach(function (r) { years[fy(r.at)] = 1; });
    var old = v.slice(1).map(function (r) { return r.map(str); }).filter(function (r) { return r[0] && (r[4] === "手" || !years[fy(r[0])]); });
    var rows = old.concat([].concat.apply([], ok.map(function (r) { return r.rows.map(function (x) { return [r.at].concat(x.map(String), "席替え"); }); })));
    rows.sort(function (a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]; });
    if (v.slice(1).map(function (r) { return line(r.map(str)); }).join("|") === rows.map(line).join("|")) return;
    write(book, to, rows, v.length, "@");
  }
  /* 1つのアプリへ届ける。was＝前に届けた時の控え。open＝相手のシートを開く関数（もう届いている時は、開かずに返す）。返すのは { st:done・none・fail, why, mark:新しい控え, did } */
  function give(to, sheet, open, all, was) {
    var now = all[all.length - 1], v = version(now), mark = { v: v, s: sheet }, known = was && was.s === sheet, h = hash(all.map(version).join());
    mark.h = h; if (known && was.v === v && was.kept) mark.kept = 1;
    if (known && was.v === v && was.h === h) return mark.kept ? { st: "none", why: KEPT, mark: mark } : { st: "done", mark: mark };
    var book; try { book = open(); } catch (e) { return { st: "fail", why: hubWhy_(e, "編集する") }; }
    to.must.forEach(function (n) { if (!book.getSheetByName(n)) throw new Error("「" + n + "」シートがありません。ちがうスプレッドシートかもしれません"); });
    var bad = twice(now.rows); if (bad) return { st: "fail", why: "席替えの記録で、" + bad };
    var nos = HubRead.nos(grid(book.getSheetByName("名簿"), 5)), lost = now.rows.filter(function (r) { return !nos[r[0]]; }).map(function (r) { return r[0] + "番"; });
    if (lost.length && !(known && was.v === v)) /* 届けた後に転出した児童の分では止めない */ return { st: "fail", why: to.name + "の名簿にいない番号の席があります：" + lost.slice(0, 5).join("・") + (lost.length > 5 ? " ほか" : "") + "。名簿か席替えを直すと届きます" };
    var s = book.getSheetByName(to.tab), v0 = grid(s, to.head.length);
    if (v0.length && line(v0[0].map(str)) !== line(to.head)) return { st: "fail", why: to.name + "の「" + to.tab + "」シートの形が違います" };
    /* ちがう学級のシートに書かないよう、名簿と形を確かめた後に写す */
    if (!known || was.h !== h) keep(book, to.log, all);
    if (known && was.v === v) return mark.kept ? { st: "none", why: KEPT, mark: mark } : { st: "done", mark: mark }; /* いまの席は同じで、前の回だけが変わった */
    var have = v0.slice(1).filter(function (r) { return str(r[0]); }).map(function (r) { return r.map(Number); });
    function same(r) { if (have.length !== r.rows.length) return false; var m = {}; r.rows.forEach(function (x) { m[line(x)] = 1; }); return have.every(function (x) { return m[line(x)]; }); }
    if (same(now)) return { st: "done", mark: mark };
    /* はじめてつなぐ時、席替えのどの回とも違う席がもう入っていれば、先生が手で貼った物。次の席替えまで残す */
    if (!known && have.length && !all.some(same)) { mark.kept = 1; return { st: "none", why: KEPT, mark: mark }; }
    write(book, to, now.rows, v0.length); SpreadsheetApp.flush();
    return { st: "done", mark: mark, did: 1 };
  }
  var KEPT = "手で貼った席が入っているので、残しています。次に席替えをすると、そこから自動で届きます";
  /* 席を書くのは、ここだけ。新しい席を上から置いてから、余った行だけを空ける（席が空になる時間を作らない） */
  function write(book, to, rows, was, form) {
    var s = book.getSheetByName(to.tab) || book.insertSheet(to.tab), w = to.head.length, all = [to.head].concat(rows), more = all.length - s.getMaxRows();
    if (more > 0) s.insertRowsAfter(s.getMaxRows(), more);
    var at = s.getRange(1, 1, all.length, w); if (form) at.setNumberFormat(form); /* 日時を、文字のまま置く */
    at.setValues(all);
    if (was > all.length) s.getRange(all.length + 1, 1, was - all.length, w).clearContent();
  }
  return { rounds: rounds, thin: thin, version: version, give: give };
})();

function hubSeat_(all) { try { var s = JSON.parse(all.seat || "null"); return s && Array.isArray(s.rows) ? s : null; } catch (e) { return null; } }

/* 図に要る分だけ：いつの席か・何人分か・アプリごとの届き方 */
function hubSeatMeta_(all) {
  var s = hubSeat_(all); if (!s) return null;
  var to = {}; Object.keys(s.sent || {}).forEach(function (id) { var x = s.sent[id]; to[id] = x.v === s.v && !x.kept ? { st: "done" } : { st: "none" }; });
  return { at: s.at, n: s.rows.length, to: to };
}

/* 一番新しい席を読み、変わっていれば届ける。画面が、様子を読んだ後に毎回呼ぶ */
function apiSeatSync() {
  var props = PropertiesService.getUserProperties(), lock = LockService.getUserLock();
  if (!lock.tryLock(3000)) return hubSeatMeta_(props.getProperties()); /* ほかのタブが届けている最中 */
  try {
    var all = props.getProperties(), was = hubSeat_(all), apps = {}, to = {}, from;
    hubGive_(all).forEach(function (a) { apps[a.id] = a.sheet; });
    function every(st, why) { Object.keys(HUB_SEAT_TO).forEach(function (id) { to[id] = { st: st, why: why }; }); return { at: was ? was.at : "", n: was ? was.rows.length : 0, to: to }; }
    if (!apps.soc) return every("none", "人間関係分析（席替え）の、記録のスプレッドシートのURLが未登録です");
    try {
      var book = SpreadsheetApp.openById(apps.soc), late = HubRoster.late("soc", book, hubYear_(new Date()).fy), s = book.getSheetByName("席");
      if (late) return every("none", late);
      if (!book.getSheetByName("名簿")) throw new Error("人間関係分析の「名簿」シートがありません。ちがうスプレッドシートかもしれません");
      from = HubSeat.rounds(s && s.getLastRow() > 1 ? s.getRange(2, 1, s.getLastRow() - 1, 6).getDisplayValues() : []);
    } catch (e) { return every("fail", /^人間関係分析の/.test(e.message) ? e.message : "人間関係分析（席替え）の" + hubWhy_(e, "見る")); }
    if (!from.length) return every("none", "席替えで、まだ席を決めていません"); /* 記録を全部消した時も、届けた席は消さない */
    var now = from[from.length - 1], next = { v: HubSeat.version(now), at: now.at, rows: now.rows, han: now.han, sent: was && was.sent || {} };
    Object.keys(HUB_SEAT_TO).forEach(function (id) {
      if (!apps[id]) { to[id] = { st: "none", why: HUB_SEAT_TO[id].name + "の、記録のスプレッドシートのURLが未登録です" }; return; }
      var r; try { r = HubSeat.give(HUB_SEAT_TO[id], apps[id], function () { return SpreadsheetApp.openById(apps[id]); }, from, next.sent[id]); } catch (e) { r = { st: "fail", why: String(e && e.message || e).slice(0, 200) }; }
      if (r.mark) next.sent[id] = r.mark;
      to[id] = { st: r.st, why: r.why || "" }; if (r.did) to[id].did = 1;
    });
    var text = JSON.stringify(next); if (text !== all.seat) props.setProperty("seat", text);
    return { at: next.at, n: next.rows.length, to: to };
  } finally { lock.releaseLock(); }
}

/* 1日の仕事：欠席・ToDo・時間割・次の登校日の連絡帳。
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
  /* 学校が休みの日か。cal の例外（on＝登校する、off＝休み）→ 土日 → 長い休み → 祝日 の順に見る。決まりは宿題チェックの dayShut と同じ */
  function shut(d, cal) {
    cal = cal || calOf({});
    if (cal.on.indexOf(d) >= 0) return false;
    if (cal.off.indexOf(d) >= 0 || dow(d) % 6 === 0) return true;
    var md = d.slice(5);
    return cal.breaks.some(function (b) { return b[1] && b[2] && (b[1] <= b[2] ? md >= b[1] && md <= b[2] : md >= b[1] || md <= b[2]); }) || rest(d);
  }
  /* 登校日の決まり { breaks:[[名前, "12-26", "1月なら 01-07"]], on:[日付], off:[日付] }。
     正本は宿題チェックの「設定」シートの行。宿題チェックが未登録の時だけ、校務盤が覚える（cal）。kv は { 行の名前: 値 } */
  var BREAKS = [["冬休み", "12/26〜1/7"], ["夏休み", "7/28〜8/31"], ["春休み", ""]], BRK = "係の画面を閉じる：", OLD = "係の画面を閉じる日", ON = "臨時の登校日", OFF = "臨時の休み";
  function md(v) { var m = /^\s*(\d{1,2})\s*[\/月]\s*(\d{1,2})日?\s*$/.exec(v || ""); return m && +m[1] >= 1 && +m[1] <= 12 && +m[2] >= 1 && +m[2] <= 31 ? ("0" + m[1]).slice(-2) + "-" + ("0" + m[2]).slice(-2) : ""; }
  function days8(v) { return (str(v).match(/\d{8}/g) || []).map(function (s) { return s.slice(0, 4) + "-" + s.slice(4, 6) + "-" + s.slice(6); }); }
  function calOf(kv, today) {
    var off = days8(kv[OFF]);
    /* 前の版の「ほかに閉じる日」（毎年の月日）は、今年度の日に直して読む。次に保存すると、新しい行へ移る */
    if (kv[OLD] && today) { var fy = +today.slice(0, 4) - (+today.slice(5, 7) >= 4 ? 0 : 1);
      str(kv[OLD]).split(/[,、\n]+/).forEach(function (t) { var p = t.split(/[〜～~\-]/), a = md(p[0]), b = p.length > 1 ? md(p[1]) : a; if (!a || !b) return; var at = function (x) { return (x >= "04-01" ? fy : fy + 1) + "-" + x; }, d = at(a), e = at(b); for (var i = 0; i < 90 && d <= e; i++, d = add(d, 1)) if (off.indexOf(d) < 0) off.push(d); }); }
    return { on: days8(kv[ON]), off: off.sort(), breaks: BREAKS.map(function (b) { var v = kv[BRK + b[0]], p = (v === undefined ? b[1] : str(v)).split("〜"); return [b[0], md(p[0]), md(p[1])]; }) };
  }
  function cal(sheet, today) { var kv = {}; body(sheet("設定")).forEach(function (r) { kv[str(r[0])] = str(r[1]); }); return calOf(kv, today); }
  /* 画面から来た決まりを確かめて、行にする */
  function calRows(x) {
    var rows = BREAKS.map(function (b) {
      var v = (x.breaks || []).filter(function (y) { return y[0] === b[0]; })[0] || [], ok = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
      if ((v[1] || v[2]) && !(ok.test(v[1]) && ok.test(v[2]))) throw new Error(b[0] + "は、はじめとおわりの両方を入れてください。");
      return [BRK + b[0], v[1] ? [v[1], v[2]].map(function (s) { return +s.slice(0, 2) + "/" + +s.slice(3); }).join("〜") : ""];
    });
    [[ON, x.on], [OFF, x.off]].forEach(function (p) {
      var a = (p[1] || []).map(day); if (a.length > 200 || a.some(function (d) { return !d; })) throw new Error("日付が読めません。");
      rows.push([p[0], a.filter(function (d, i) { return a.indexOf(d) === i; }).sort().map(function (d) { return d.replace(/-/g, ""); }).join(" ")]);
    });
    return rows.concat([[OLD, ""]]);
  }
  /* 「設定」の、休みの日の行だけを書く。ほかの行には触らない */
  function calSave(book, rows) {
    var s = book.getSheetByName("設定"), v = s ? s.getRange(1, 1, Math.max(1, s.getLastRow()), 2).getDisplayValues() : [], end = v.length;
    if (!s || !book.getSheetByName("日の品目")) throw new Error("宿題チェックの「設定」シートがありません。ちがうスプレッドシートかもしれません");
    if (str(v[0][0]) !== "項目" || str(v[0][1]) !== "値") throw new Error("宿題チェックの「設定」シートの形が違います");
    rows.forEach(function (r) { var at = 0; v.forEach(function (x, i) { if (i && str(x[0]) === r[0]) at = i + 1; }); if (at || r[1] || r[0] !== OLD) mark(s, at || ++end, r); });
    SpreadsheetApp.flush();
  }
  function rest(d) { /* 祝日・振替休日・祝日に挟まれた日 */
    if (fete(d)) return true;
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
      return { no: n, from: first, to: run[0], off: Object.keys(off).filter(function (d) { return off[d][n] && d >= first && d <= run[0]; }).sort(), work: work, forms: fs.filter(function (f) { return f.left.indexOf(n) >= 0; }).map(function (f) { return f.name; }) };
    });
  }
  /* 休んだ日 days の授業を、時間割から数える → { ls:[[教科, 回数]], unk:時間割を覚えていない日数 }。朝は数えない。
     覚えていない週は、ほかの週で代えない（受けていない授業を、まちがって伝えないため） */
  function missed(weeks, days, cl) {
    var n = {}, unk = 0;
    days.forEach(function (d) {
      if (shut(d, cl)) return; var w = (weeks || {})[monday(d)], r = w && w[(dow(d) + 6) % 7]; if (!r || !r.some(Boolean)) { unk++; return; }
      r.slice(1).forEach(function (c) { if (c) n[c] = (n[c] || 0) + 1; });
    });
    return { ls: Object.keys(n).map(function (k) { return [k, n[k]]; }).sort(function (a, b) { return b[1] - a[1]; }), unk: unk };
  }
  /* いまの様子。シートへの書き込みは無い */
  function see(sheet, today) {
    var hw = HubRead.one("homework", sheet, today), nos = HubRead.names(sheet, today).map(function (x) { return x[0]; }), it = items(sheet), rg = ranges(sheet), off = away(sheet), fs = forms(sheet, today, nos);
    var gone = nos.filter(function (n) { return (off[today] || {})[n]; });
    /* 予約：あすから後の欠席 { 番号: [日付] } */
    var later = {}; Object.keys(off).sort().forEach(function (d) { if (d > today) nos.forEach(function (n) { if (off[d][n]) (later[n] = later[n] || []).push(d); }); });
    return { nos: nos, abs: gone, later: later, hw: { left: (hw.cells && hw.left !== undefined ? hw.cells.on : []).map(function (i) { return nos[i]; }), say: hw.say || "" }, forms: fs, back: back(today, nos, it, rg, off, fs) };
  }
  /* きょうの後の、最初の登校日。決まりの誤りで90日つづけて休みの時は、あす */
  function coming(today, cl) { for (var i = 1; i <= 90; i++) if (!shut(add(today, i), cl)) return add(today, i); return add(today, 1); }
  /* 連絡帳の材料。want が無ければ、次の登校日。宿題を先の日まで決めてあっても、日はとばさない */
  function note(sheet, today, want, cl) {
    var it = sheet ? items(sheet) : {}, rg = sheet ? ranges(sheet) : {}, to = coming(today, cl), d = want || to;
    var set = !!it[d], list = set || !sheet ? works(d, it, rg) : (function () { var o = {}; o[d] = daily(sheet); return works(d, o, rg); })();
    var fs = !sheet ? [] : forms(sheet, today, HubRead.names(sheet, today).map(function (x) { return x[0]; })).filter(function (f) { return f.left.length && f.due >= d && f.due <= add(d, 7); }).map(function (f) { return { name: f.name, due: f.due }; });
    return { date: d, next: to, set: set, hw: list, forms: fs };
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
  /* シートへ書くのは、ここだけ。1行の2マス（欠席の日付・番号、設定の項目・値）に限る */
  function mark(s, row, pair) {
    if (row > s.getMaxRows()) s.insertRowsAfter(s.getMaxRows(), 1);
    s.getRange(row, 1, 1, 2).setValues([pair]);
  }
  return { str: str, num: num, day: day, add: add, dow: dow, monday: monday, shut: shut, rest: rest, coming: coming, cal: cal, calOf: calOf, calRows: calRows, calSave: calSave, see: see, missed: missed, note: note, grade: grade, absent: absent, away: away };
})();

function hubToday_() { return Utilities.formatDate(new Date(), "Asia/Tokyo", "yyyy-MM-dd"); }
function hubSaved_(all, k, none) { try { return JSON.parse(all[k] || "null") || none; } catch (e) { return none; } }
function hubHw_(all) { return (hubGive_(all).filter(function (a) { return a.id === "hw"; })[0] || {}).sheet || ""; }
/* 大きすぎる時は、書く前に断る（プロパティは1つ9KBまで） */
function hubPut_(k, o, what) { var t = JSON.stringify(o); if (unescape(encodeURIComponent(t)).length > 8800) throw new Error(what + "が多すぎて、覚えられません。済んだ物を消してください。"); PropertiesService.getUserProperties().setProperty(k, t); }
function hubLocked_(f) { var l = LockService.getUserLock(); if (!l.tryLock(10000)) throw new Error("ほかの画面が保存中です。少し待って、もう一度押してください。"); try { return f(); } finally { l.releaseLock(); } }

/* 済んだ物は、その日のうちは残し、次の日に消す。毎週の物は、週が替わると、まだに戻る */
function hubTodo_(all, today) {
  var t = hubSaved_(all, "todo", {}), mon = HubDay.monday(today), ret = {};
  var list = (Array.isArray(t.list) ? t.list : []).filter(function (x) { return !x.done || x.done >= today || /^w/.test(x.due); }).map(function (x) { if (x.done && x.done < mon) delete x.done; return x; });
  Object.keys(t.ret || {}).forEach(function (k) { if (k.slice(0, 10) === today) ret[k] = 1; });
  return { n: t.n || 1, list: list, ret: ret };
}
/* 1日の仕事。ふだんは apiStatus が、宿題チェックの様子と一緒に返す（books＝もう開いた冊）。これだけを呼ぶのは、宿題チェックが未登録の時と、何かを保存した後 */
function apiDay() { return hubDay_({}); }
function hubDay_(books) {
  var all = PropertiesService.getUserProperties().getProperties(), today = hubToday_(), id = hubHw_(all), out = { today: today, todo: hubTodo_(all, today), sheet: !!id, seen: all.seen === today };
  var sheet = null;
  if (id) try { sheet = books[id] || hubBook_(id); var d = HubDay.see(sheet, today); Object.keys(d).forEach(function (k) { out[k] = d[k]; }); } catch (e) { out.err = String(e && e.message || e).slice(0, 200); }
  var cl = hubCal_(all, sheet, today); out.open = !HubDay.shut(today, cl);
  if (out.back) { var tt = hubTt_(all); out.back.forEach(function (b) { if (tt) b.miss = HubDay.missed(tt.weeks, b.off, cl); delete b.off; }); }
  if (out.abs) out.seat = HubSeat.thin(hubSeat_(all), out.abs, out.nos); delete out.nos;
  out.tt = hubTtLeft_(all, today, cl);
  return out;
}
/* きょうの欠席を確かめた（番号の格子を開いた）日。盤の「欠席」が、朝に持ち上がり、確かめると下りるため */
function apiSeen() { PropertiesService.getUserProperties().setProperty("seen", hubToday_()); return true; }
/* 登校日の決まり。宿題チェックが登録してあれば、そのシート。読めない時は、はじめの決まり */
function hubCal_(all, sheet, today) {
  if (sheet) try { return HubDay.cal(sheet, today); } catch (e) { return HubDay.calOf({}); }
  return HubDay.calOf(hubHw_(all) ? {} : hubSaved_(all, "cal", {}), today);
}
function apiCalSave(x) {
  var rows = HubDay.calRows(x || {}), id = hubHw_(PropertiesService.getUserProperties().getProperties()), book;
  if (id) try { book = SpreadsheetApp.openById(id); } catch (e) { throw new Error("宿題チェックの" + hubWhy_(e, "編集する")); }
  hubLocked_(function () {
    if (book) { HubDay.calSave(book, rows); return; }
    var kv = {}; rows.forEach(function (r) { kv[r[0]] = r[1]; }); hubPut_("cal", kv, "登校日の例外");
  });
  return apiDay();
}
/* 時間割が、あすから何日分残っているか（登校日だけ）。まだ1回も貼っていなければ null。
   次の登校日が1週間より先（長い休みの中）なら、急がないので「足りている」と見る */
function hubTtLeft_(all, today, cl) {
  var t = hubTt_(all), n = 0, next = HubDay.coming(today, cl); if (!t) return null;
  if (next > HubDay.add(today, 7)) return 5;
  Object.keys(t.weeks).forEach(function (mon) { t.weeks[mon].forEach(function (r, i) { var d = HubDay.add(mon, i); if (d > today && !HubDay.shut(d, cl) && r.some(Boolean)) n++; }); });
  return n;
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
    else if (x.due !== undefined) {
      if (x.due && !/^(\d{4}-\d\d-\d\d|w[1-5])$/.test(String(x.due))) throw new Error("日付が読めません。");
      t.list.forEach(function (o) { if (o.id === x.id) o.due = String(x.due || ""); });
    }
    else { t.list = t.list.filter(function (o) { if (o.id !== x.id) return true; if (x.drop) return false; if (x.done) o.done = today; else delete o.done; return true; }); }
    hubPut_("todo", t, "ToDo"); return t;
  });
}

/* 時間割：{ weeks:{ 月曜の日付: [[朝,1,…,6]×5日] } }。先週から後の週を残す（多くて20週）。過ぎた週は、休み明けに「受けていない授業」を出すために5週まで残す（入りきらない時は、古い週から消す）。row＝貼った表の中で、自分の組が上から何番目か */
function hubTt_(all) { var t = hubSaved_(all, "tt", null); return t && t.weeks ? t : null; }
function apiTtSave(x) { /* x = { week, rows, row }。rows が無ければ、その週を消す（覚えた週が無くなれば null を返す） */
  var mon = HubDay.day(x && x.week), rows = x && x.rows;
  if (!mon || HubDay.dow(mon) !== 1) throw new Error("週の月曜日が読めません。");
  if (x.rows === null) return hubLocked_(function () {
    var t = hubTt_(PropertiesService.getUserProperties().getProperties()); if (!t) return null; delete t.weeks[mon];
    if (!Object.keys(t.weeks).length) { PropertiesService.getUserProperties().deleteProperty("tt"); return null; }
    hubPut_("tt", t, "時間割"); return t;
  });
  if (mon > HubDay.add(hubToday_(), 200)) throw new Error("先の週すぎます。");
  if (!Array.isArray(rows) || rows.length !== 5 || !rows.every(function (r) { return Array.isArray(r) && r.length === 7; }) || !rows.some(function (r) { return r.some(String); })) throw new Error("時間割が読めません。");
  return hubLocked_(function () {
    var t = hubTt_(PropertiesService.getUserProperties().getProperties()) || { weeks: {} };
    t.weeks[mon] = rows.map(function (r) { return r.map(function (c) { return HubDay.str(c).replace(/\s+/g, "").slice(0, 6); }); });
    t.row = Math.max(0, Math.min(29, HubDay.num(x.row)));
    var last = HubDay.add(HubDay.monday(hubToday_()), -7), ks = Object.keys(t.weeks).sort(), past = ks.filter(function (k) { return k < last; }), rest = ks.filter(function (k) { return k >= last; });
    past.slice(0, -5).concat(rest.slice(20)).forEach(function (k) { if (k !== mon) delete t.weeks[k]; });
    past = past.slice(-5); while (past.length > (rest[0] === last ? 0 : 1) && unescape(encodeURIComponent(JSON.stringify(t))).length > 8800) { var old = past.shift(); if (old !== mon) delete t.weeks[old]; }
    hubPut_("tt", t, "時間割"); return t;
  });
}
/* 連絡帳。date が空なら、次の登校日 */
/* 担当の学年：校務盤の今年度の名簿。無ければ、宿題チェックの名簿。分からなければ 0 */
function hubGrade_(all, sheet) {
  var r = hubRoster_(all); if (r && r.grade && r.fy === hubYear_(new Date()).fy) return +r.grade;
  if (sheet) try { return HubDay.grade(sheet); } catch (e) { return 0; } /* 読めない時のわけは、apiNote が出す */
  return 0;
}
function apiNote(date, step) { /* step＝1か-1 の時は、休みの日をとばして進む・戻る */
  var all = PropertiesService.getUserProperties().getProperties(), today = hubToday_(), id = hubHw_(all), want = HubDay.day(date), err = "", sheet = null;
  if (id) try { sheet = hubBook_(id); } catch (e) { err = String(e && e.message || e).slice(0, 200); }
  else err = "宿題チェックの、記録のスプレッドシートのURLが未登録です";
  if (want && step) { var cl = hubCal_(all, sheet, today); for (var i = 0; i < 90 && HubDay.shut(want, cl) && want > today; i++) want = HubDay.add(want, step > 0 ? 1 : -1); if (want < today) want = today; }
  return hubNote_(all, sheet, today, want, err);
}
function hubNote_(all, sheet, today, want, err) {
  var o = null, ren = hubSaved_(all, "ren", {}), cl = hubCal_(all, sheet, today);
  if (sheet) try { o = HubDay.note(sheet, today, want, cl); } catch (e) { err = String(e && e.message || e).slice(0, 200); }
  o = o || HubDay.note(null, today, want, cl); o.err = err || ""; o.today = today; o.grade = hubGrade_(all, sheet); o.tt = hubTt_(all); o.more = ren[o.date] || { hw: "", it: "" };
  /* 暦の材料：決まりと、これから1年ちょっとの祝日（土日は画面で分かる） */
  o.cal = cl; o.fete = []; for (var d = today.slice(0, 8) + "01", i = 0; i < 430; i++, d = HubDay.add(d, 1)) if (HubDay.dow(d) % 6 && HubDay.rest(d)) o.fete.push(d);
  return o;
}
/* 連絡帳の書き足し。その日の分だけを替え、きょうより前の日の分は消す */
function apiNoteSave(date, more) {
  var d = HubDay.day(date); if (!d) throw new Error("日付が読めません。");
  function text(v) { return String(v || "").replace(/\r/g, "").slice(0, 300); }
  return hubLocked_(function () {
    var ren = hubSaved_(PropertiesService.getUserProperties().getProperties(), "ren", {}), today = hubToday_();
    ren[d] = { hw: text(more && more.hw), it: text(more && more.it) }; if (more && more.gym === 0) ren[d].gym = 0; /* 体操服を出さない日 */
    Object.keys(ren).forEach(function (k) { if (k < today || (!ren[k].hw && !ren[k].it && ren[k].gym !== 0)) delete ren[k]; });
    hubPut_("ren", ren, "連絡帳の書き足し"); return true;
  });
}

/* グループ分けの材料。読むだけで、どこにも書かず、覚えない。
   apiMates  … 離す2人・なるべく避ける2人・近づける2人を、番号の組と重みだけにして返す。わけ（犬猿・相互・孤立など）は画面へ渡さない
   apiSkills … 学習BASEの、直近4週の正答から、児童ごとの「高い・低い」と、つまずいている技能を返す。正答の数そのものは渡さない
   決まりは apps/group-maker/docs/design.md「目的を選ぶ」 */
var HubMate = (function () {
  function str(v) { return String(v == null ? "" : v).trim(); }
  function int(v) { var n = parseInt(v, 10); return n > 0 ? n : 0; }
  function key(a, b) { return a < b ? a + "|" + b : b + "|" + a; }
  function body(v) { return (v || []).slice(1); }
  /* 氏名の照合の印。sociometry/src/Seats.html の nameKey と同じ（番号が別の児童に替わった後に、前の児童の「離す」を当てないため） */
  function nameKey(t) { var h = 0x811C9DC5, s = String(t == null ? "" : t).normalize("NFKC").replace(/[\s\u3000]+/g, ""); for (var i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0; return "k" + h.toString(36); }

  /* { far:[[a,b]] 同じ組にしない, soft:[[a,b,重み]] なるべく避ける, near:[[a,b]] aの近くにbのだれか1人, n:{ far, seat:席替えの回数, ask:調査があるか } } */
  function mates(sheet) {
    var far = {}, soft = {}, near = [], out = { far: [], soft: [], near: near, n: { far: 0, seat: 0, ask: false } };
    /* 離す：いちばん新しい学期の観察（犬猿・べったり）と、CSS から取り込んだ「離す」。席替えの「離す」と同じ物 */
    var terms = body(sheet("設定")).map(function (r) { return str(r[0]); }).filter(Boolean), obs = body(sheet("観察")).filter(function (r) { return (str(r[3]) === "犬猿" || str(r[3]) === "べったり") && int(r[1]) && int(r[2]) && int(r[1]) !== int(r[2]); });
    var last = terms.filter(function (t) { return obs.some(function (r) { return str(r[0]) === t; }); }).pop(), name = {};
    obs.forEach(function (r) { if (str(r[0]) === last) far[key(int(r[1]), int(r[2]))] = [int(r[1]), int(r[2])]; });
    body(sheet("名簿")).forEach(function (r) { if (int(r[0])) name[int(r[0])] = str(r[1]); });
    body(sheet("席の取り込み")).forEach(function (r) { var a = int(r[0]); if (a && name[a] && str(r[1]) === nameKey(name[a])) str(r[7]).split(/[^0-9]+/).map(Number).forEach(function (b) { if (b > 0 && b !== a) far[key(a, b)] = [a, b]; }); });
    out.far = Object.keys(far).map(function (k) { return far[k]; }); out.n.far = out.far.length;
    function add(a, b, w) { var k = key(a, b); if (!far[k]) soft[k] = [Math.min(a, b), Math.max(a, b), (soft[k] ? soft[k][2] : 0) + w]; }
    /* 席替えで同じ班だった2人：新しい回ほど重い（席替えの「初めての組」と同じ式）。新しい方から10回 */
    var by = {}; body(sheet("席")).forEach(function (r) { var n = int(r[2]); if (str(r[0]) && n && /^\d+$/.test(str(r[3]))) (by[str(r[0])] = by[str(r[0])] || []).push([n, str(r[3])]); });
    var rounds = Object.keys(by).sort().reverse().slice(0, 10); out.n.seat = rounds.length;
    rounds.forEach(function (at, i) { var c = by[at]; for (var x = 0; x < c.length; x++) for (var y = x + 1; y < c.length; y++) if (c[x][1] === c[y][1] && c[x][0] !== c[y][0]) add(c[x][0], c[y][0], 0.5 + 0.5 * Math.pow(0.5, i)); });
    /* 選び合っている2人は、もう話せる相手なので「初めての相手」では少し避ける。選び合う相手のいない児童には、挙げた相手のだれか1人を近くに */
    var ans = {}, edge = {}; body(sheet("指名", 3)).forEach(function (r) { var t = str(r[0]), a = int(r[1]), b = int(r[2]); if (!t || !a) return; (ans[t] = ans[t] || {})[a] = 1; if (b && b !== a) ((edge[t] = edge[t] || {})[a] = edge[t][a] || {})[b] = 1; });
    var t = terms.filter(function (x) { return ans[x]; }).pop(), e = edge[t] || {}; out.n.ask = !!t;
    Object.keys(e).forEach(function (a) {
      var to = Object.keys(e[a]), both = to.filter(function (b) { return e[b] && e[b][a]; });
      both.forEach(function (b) { if (+a < +b) add(+a, +b, 0.7); });
      if (!both.length) to.forEach(function (b) { if (!far[key(+a, +b)]) near.push([+a, +b]); });
    });
    out.soft = Object.keys(soft).map(function (k) { var p = soft[k]; return [p[0], p[1], Math.round(p[2] * 100) / 100]; });
    return out;
  }

  /* rows＝[番号, アプリ, 技能, 問題数, 正答数]。labs＝{ アプリ: { t:名前, s:{ 技能: 名前 } } }
     → [{ id, t, lv:{ 番号: -2〜2 }, weak:{ 番号: [技能の名前] } }]。アプリ全体と、学級の6割以上がしている技能（多い順に10）
     高い・低いは、同じ技能をした学級の平均との差で決める（難しい問題に進んだ児童が、低く出ないように） */
  function levels(rows, labs, size) {
    var by = {}, out = [];
    rows.forEach(function (r) { var k = r[1] + "\t" + r[2], s = by[k] = by[k] || { app: r[1], skill: r[2], k: {}, n: 0 }, x = s.k[r[0]] = s.k[r[0]] || [0, 0]; x[0] += r[3]; x[1] += r[4]; s.n += r[3]; });
    var all = Object.keys(by).map(function (k) {
      var s = by[k], ks = Object.keys(s.k).filter(function (n) { return s.k[n][0] > 0; }); s.kids = ks.length; s.mean = ks.reduce(function (t, n) { return t + s.k[n][1] / s.k[n][0]; }, 0) / (ks.length || 1);
      s.t = ((labs[s.app] || {}).s || {})[s.skill] || s.skill; return s;
    });
    function one(id, t, list) {
      var sum = {}, w = {}, weak = {}, lv = {}, z = [], use = list.filter(function (s) { return s.kids >= 5; });
      use.forEach(function (s) { Object.keys(s.k).forEach(function (n) { var c = Math.min(30, s.k[n][0]), d = (s.k[n][1] + 4 * s.mean) / (s.k[n][0] + 4) - s.mean; if (!c) return; sum[n] = (sum[n] || 0) + c * d; w[n] = (w[n] || 0) + c; }); });
      list.forEach(function (s) { Object.keys(s.k).forEach(function (n) { var x = s.k[n], a = x[1] / x[0]; if (x[0] >= 5 && a < 0.8 && (s.kids < 5 || a < s.mean)) (weak[n] = weak[n] || []).push([a, s.t]); }); });
      Object.keys(weak).forEach(function (n) { weak[n] = weak[n].sort(function (a, b) { return a[0] - b[0]; }).slice(0, 4).map(function (x) { return x[1]; }); });
      Object.keys(w).forEach(function (n) { if (w[n] >= 5) { lv[n] = sum[n] / w[n]; z.push(lv[n]); } }); if (z.length < 5) return;
      var m = z.reduce(function (a, b) { return a + b; }, 0) / z.length, sd = Math.sqrt(z.reduce(function (a, b) { return a + (b - m) * (b - m); }, 0) / z.length);
      Object.keys(lv).forEach(function (n) { lv[n] = sd < 0.005 ? 0 : Math.round(Math.max(-2, Math.min(2, (lv[n] - m) / sd)) * 10) / 10; });
      out.push({ id: id, t: t, lv: lv, weak: weak });
    }
    var apps = {}; all.forEach(function (s) { (apps[s.app] = apps[s.app] || []).push(s); });
    Object.keys(apps).sort(function (a, b) { var n = function (k) { return apps[k].reduce(function (t, s) { return t + s.n; }, 0); }; return n(b) - n(a); }).forEach(function (a) { one(a, (labs[a] || {}).t || a, apps[a]); });
    all.filter(function (s) { return s.kids >= Math.max(5, size * 0.6) && apps[s.app].length > 1; }).sort(function (a, b) { return b.n - a.n; }).slice(0, 10).forEach(function (s) { one(s.app + "/" + s.skill, s.t, [s]); });
    return out;
  }
  /* 集計のシートから、自分の学級の直近4週を取り出す。行は週の古い順（Facts.gs の toRows）なので、週の列だけを全部読み、要る所から後ろだけを読む */
  function recent(s, grade, cls) {
    var n = s.getLastRow(), head = s.getRange(1, 1, 1, s.getLastColumn()).getDisplayValues()[0].map(str), at = {};
    ["week", "grade", "cls", "no", "app", "skill", "n", "ok"].forEach(function (k) { at[k] = head.indexOf(k); if (at[k] < 0) throw new Error("学習BASEの集計の形が変わっています（" + k + " の列がありません）"); });
    if (n < 2) return [];
    var wk = s.getRange(2, at.week + 1, n - 1, 1).getDisplayValues().map(function (r) { return HubDay.day(r[0]); }), last = wk.reduce(function (a, b) { return a > b ? a : b; }, ""); if (!last) return [];
    var from = HubDay.add(last, -21), i = 0; while (wk[i] < from) i++;
    return s.getRange(2 + i, 1, n - 1 - i, head.length).getDisplayValues().filter(function (r, j) { return wk[i + j] >= from && int(r[at.grade]) === +grade && int(str(r[at.cls]).normalize("NFKC")) === +cls && int(r[at.no]); })
      .map(function (r) { return [int(r[at.no]), str(r[at.app]), str(r[at.skill]), Number(r[at.n]) || 0, Number(r[at.ok]) || 0]; });
  }
  function labels(rows) {
    var o = {}; body(rows).forEach(function (r) { try { var c = JSON.parse(r[4]), s = {}; (c.skills || []).forEach(function (x) { s[x.key] = str(x.label).slice(0, 24); }); o[str(r[0])] = { t: str(c.title || r[2]).slice(0, 24), s: s }; } catch (e) { /* 目録が読めなければ、記号のまま出す */ } });
    return o;
  }
  return { mates: mates, levels: levels, recent: recent, labels: labels };
})();

/* 読めない時も、わけ（why）を付けて返す。グループ分けは、使える目的だけで続けられる */
function apiMates() {
  var id = (hubGive_(PropertiesService.getUserProperties().getProperties()).filter(function (a) { return a.id === "soc"; })[0] || {}).sheet;
  if (!id) return { why: "人間関係分析のスプレッドシートのURLが未登録です" };
  try {
    var book = SpreadsheetApp.openById(id), late = HubRoster.late("soc", book, hubYear_(new Date()).fy); if (late) return { why: late };
    if (!book.getSheetByName("名簿")) return { why: "人間関係分析の「名簿」シートがありません" };
  } catch (e) { return { why: "人間関係分析の" + hubWhy_(e, "見る") }; }
  return HubMate.mates(hubBook_(id));
}
function apiSkills() {
  var all = PropertiesService.getUserProperties().getProperties(), r = hubRoster_(all), y = hubYear_(new Date()), id = (hubGive_(all).filter(function (a) { return a.id === "base"; })[0] || {}).sheet, book, s;
  if (!id) return { why: "学習BASEのスプレッドシートのURLが未登録です" };
  if (!r || r.fy !== y.fy || !r.grade || !r.cls) return { why: "校務盤に、今年度の名簿がありません" };
  try { book = SpreadsheetApp.openById(id); } catch (e) { return { why: "学習BASEの" + hubWhy_(e, "見る") }; }
  s = book.getSheetByName("facts_" + y.fy); if (!s) return { why: "学習BASEに、今年度の集計がまだありません" };
  try {
    var c = book.getSheetByName("catalog"), rows = HubMate.recent(s, r.grade, r.cls), list = HubMate.levels(rows, HubMate.labels(c && c.getLastRow() ? c.getRange(1, 1, c.getLastRow(), 5).getValues() : []), hubLive_(r, 1).length);
    return list.length ? { list: list } : { why: "学習BASEに、この学級の記録がまだ足りません（5人から）" };
  } catch (e) { return { why: String(e && e.message || e).slice(0, 160) }; }
}
