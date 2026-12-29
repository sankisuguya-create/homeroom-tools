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
   day＝1 なら、1日の仕事（apiDay の返事）も付ける。seat＝1 なら、席の同期（apiSeatSync の返事）も付ける。同じシートを2つの呼び出しで2度読まないため */
function apiStatus(list, day, seat) {
  var books = {}, ids = {}, out = {}, now = new Date(), today = Utilities.formatDate(now, "Asia/Tokyo", "yyyy-MM-dd");
  (Array.isArray(list) ? list : []).slice(0, HUB_MAX_APPS).forEach(function (a) {
    (ids[a.sheet] = ids[a.sheet] || []).push(a.id);
    try {
      var b = books[a.sheet] || (books[a.sheet] = hubBook_(String(a.sheet)));
      out[a.id] = HubRead.one(String(a.read || ""), b, today);
    } catch (e) { out[a.id] = { err: String(e && e.message || e).slice(0, 160) }; }
  });
  var r = { ver: HUB_VER, at: Utilities.formatDate(now, "Asia/Tokyo", "H:mm"), today: today, apps: out };
  hubKeepLast_(ids, r); if (day) r.day = hubDay_(books); if (seat) r.seat = hubSeatSync_(books);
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
  var ss, memo = {}, nm = null;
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
  read.title = function () { return nm !== null ? nm : (nm = ss.getName()); }; /* 使う所だけが聞き、同じ呼び出しでは1回だけ */
  return read;
}
