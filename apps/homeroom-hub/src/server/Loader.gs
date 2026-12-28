/* 校務盤の読み込み係。GAS に貼るのは、この1枚と appsscript.json だけ。中身（サーバー側と3つの画面）は、GitHub から取って動かす。
   版：homeroom-tools の main に入ると、GitHub の自動処理が検査を通した上で release.json（版と、各ファイルの指紋）を書く。それを読んで替える
   取る順：一時保存 → jsDelivr → GitHub の生のファイル（どちらも版で固定した URL。指紋が違えば動かさない） → だめなら、最後に動いた一式の写し（スクリプト プロパティ）
   写しで開いた時は、写しを一時保存にも入れる（止まっている間、押すたびに写しをほどき直さない）。写しの版の画面は、版の一覧から外れても動く
   止める・戻す：スクリプト プロパティ HUB_PIN に、使いたい版（hubCheck の記録に出る）を入れる。消すと、また自動になる
   外へ出す物は無い（読むだけ。送るのは URL だけ） */
var HUB_LOADER = 2; /* この読み込み係の版。変えたら Code.gs の HUB_NEED も上げる（画面に「貼り直してください」が出る） */
var HUB_REPO = "sankisuguya-create/homeroom-tools", HUB_DIR = "/apps/homeroom-hub/";
var HUB_FILES = ["server.js", "Index.html", "Clock.html", "Group.html"];
/* 中身を取る所。上から順に試し、取れなかったファイルだけを次で取る。どこから取っても、release.json の指紋と合う物しか動かさない */
var HUB_FROM = [
  { name: "jsDelivr", url: function (ver, n) { return "https://cdn.jsdelivr.net/gh/" + HUB_REPO + "@" + ver + HUB_DIR + "dist/auto/" + n; } },
  { name: "GitHub", url: function (ver, n) { return "https://raw.githubusercontent.com/" + HUB_REPO + "/" + ver + HUB_DIR + "dist/auto/" + n; } }
];
var HUB_NOW = null; /* いま動いている一式：{ rel: { ver, at, files }, text: { 名前: 中身 }, by: 取り方 } */

function doGet(e) {
  try { hubStart_("", e && e.parameter && e.parameter.app ? ["server.js"] : ["server.js", "Index.html"]); return hubOpen_(e); }
  catch (err) {
    console.error(err && err.stack || err);
    var t = String(err && err.message || err).replace(/[<>&]/g, "");
    return HtmlService.createHtmlOutput('<p style="font:16px sans-serif;padding:24px">校務盤を開けません。少し待って、開き直してください。<br><small>' + t + "</small></p>").setTitle("校務盤");
  }
}
/* 画面からの呼び出しは、全部ここを通る。ver＝その画面の版。画面と同じ版で動かすので、開いている間に新しい版が出ても食い違わない */
function hubCall(ver, name, args) {
  hubStart_(ver, ["server.js"]); /* 押すたびに通るので、画面のファイル（全部の8割）は取り出さない */
  if (!/^api[A-Z]\w{0,40}$/.test(String(name)) || typeof globalThis[name] !== "function") throw new Error("サーバーに " + name + " がありません。画面を開き直してください");
  return globalThis[name].apply(null, Array.isArray(args) ? args : []);
}
/* 配る人がエディタで動かす：承認をもらい、いまの版と写しの様子を記録に出す */
function hubCheck() {
  CacheService.getScriptCache().remove("hub:rel"); hubStart_("", HUB_FILES);
  var h = hubHealth_();
  console.log("校務盤は動きます。版 " + HUB_NOW.rel.ver + "（" + HUB_NOW.rel.at + "）・" + HUB_NOW.by + (hubProp_("HUB_PIN") ? "・固定中" : "・自動"));
  console.log(h.copy ? "止まった時の写し：版 " + h.copy + "（" + h.copyAt + "）・約" + Math.round(h.size / 1000) + "KB（スクリプト プロパティは全部で500KBまで）" : "止まった時の写し：まだありません");
  if (h.err) console.log("写しを残せていません：" + h.err);
  console.log("戻せる版：\n" + hubList_().map(function (r) { return r.at + "  " + r.ver; }).join("\n"));
}
/* いまの取り方と、写しの様子。画面（Code.gs の hubBoot_）と hubCheck が使う */
function hubHealth_() {
  var props = PropertiesService.getScriptProperties(), c = hubJson_(props.getProperty("HUB_COPY")), err = hubJson_(props.getProperty("HUB_KEEP_ERR")), size = 0;
  if (c && c.n) HUB_FILES.forEach(function (f) { size += (c.n[f] || 0) * 8000; });
  return { by: HUB_NOW ? HUB_NOW.by : "", at: HUB_NOW ? HUB_NOW.rel.at : "", copy: c && c.rel ? c.rel.ver : "", copyAt: c && c.rel ? c.rel.at : "", size: size, err: err && err.msg ? String(err.msg) : "" };
}

/* 画面のファイル。まだ取り出していなければ、ここで取り出す */
function hubFile_(name) {
  var n = name + ".html", t = HUB_NOW.text;
  if (t[n] === undefined) try { t[n] = hubTexts_(HUB_NOW.rel, [n])[n]; }
  catch (e) {
    var copy = hubCopy_([n]); if (!copy || copy.rel.ver !== HUB_NOW.rel.ver) throw e; t[n] = copy.text[n];
    try { CacheService.getScriptCache().putAll(hubPieces_(copy.rel, copy.zip), 21600); } catch (x) { /* 入らなくても、写しで動く */ }
  }
  return t[n];
}
function hubProp_(k) { return String(PropertiesService.getScriptProperties().getProperty(k) || "").trim(); }
function hubJson_(s) { try { return JSON.parse(s); } catch (e) { return null; } }
function hubSha_(t) { return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, t, Utilities.Charset.UTF_8).map(function (b) { return ("0" + (b & 255).toString(16)).slice(-2); }).join(""); }
function hubGood_(r) { return !!r && /^[0-9a-f]{40}$/.test(String(r.ver)) && !!r.files && HUB_FILES.every(function (n) { return /^[0-9a-f]{64}$/.test(String(r.files[n])); }); }
function hubList_() { return (hubJson_(hubProp_("HUB_LIST")) || []).filter(hubGood_); }
/* 画面の版を探す。版の一覧（直近20版）に無くても、写しの版なら使う（止まっている間に一覧から外れても、写しで開いた画面が動くように） */
function hubFind_(ver) {
  var r = hubList_().filter(function (x) { return x.ver === ver; })[0], c;
  if (r) return r;
  c = hubJson_(hubProp_("HUB_COPY"));
  return c && hubGood_(c.rel) && c.rel.ver === ver ? c.rel : null;
}

function hubStart_(ver, want) {
  var again = "校務盤が新しくなりました。画面を開き直してください", rel = ver ? hubFind_(ver) : hubRelease_(), text, by = "";
  if (!rel) throw new Error(again); /* 画面が古すぎる。違う版のサーバー側では動かさない */
  try { text = hubTexts_(rel, want); }
  catch (e) {
    var copy = hubCopy_(want); if (!copy) throw e;
    if (ver && copy.rel.ver !== ver) throw new Error(again);
    console.error(e.message + "。最後に動いた版 " + copy.rel.ver.slice(0, 7) + " で動かします");
    rel = copy.rel; text = copy.text; by = "写し";
    try { CacheService.getScriptCache().putAll(hubPieces_(copy.rel, copy.zip), 21600); } catch (x) { /* 入らなくても、写しで動く */ }
  }
  HUB_NOW = { rel: rel, text: text, by: by || "GitHub" };
  (0, eval)(text["server.js"]);
}

/* 使う版。5分覚える。前に受け取った版より古い物は使わない（GitHub の側の一時保存で、古い物が返ることがある） */
function hubRelease_() {
  var c = CacheService.getScriptCache(), hit = hubJson_(c.get("hub:rel")), pin = hubProp_("HUB_PIN"), list, why = "", rel = null;
  if (hubGood_(hit) && (!pin || pin === hit.ver)) return hit;
  list = hubList_();
  if (pin) {
    rel = list.filter(function (r) { return r.ver === pin; })[0];
    if (!rel) throw new Error("スクリプト プロパティ HUB_PIN の版が、戻せる版の中にありません（hubCheck の記録に出ます。消すと自動に戻ります）");
  } else {
    try {
      var res = UrlFetchApp.fetch("https://raw.githubusercontent.com/" + HUB_REPO + "/main" + HUB_DIR + "release.json", { muteHttpExceptions: true });
      var j = res.getResponseCode() === 200 ? hubJson_(res.getContentText("UTF-8")) : null;
      if (hubGood_(j)) rel = { ver: j.ver, at: String(j.at || ""), files: j.files }; else why = "版の一覧が読めません（" + res.getResponseCode() + "）";
    } catch (e) { why = "GitHub に届きません（" + e.message + "）"; }
    if (rel && list[0] && list[0].at > rel.at) rel = list[0];
    if (!rel) { rel = list[0]; if (!rel) throw new Error(why); console.error(why + "。前に受け取った版を使います"); }
    else if (!list[0] || list[0].ver !== rel.ver) PropertiesService.getScriptProperties().setProperty("HUB_LIST", JSON.stringify([rel].concat(list.filter(function (r) { return r.ver !== rel.ver; })).slice(0, 20)));
  }
  c.put("hub:rel", JSON.stringify(rel), why ? 60 : 300);
  return rel;
}

/* 一時保存にある分を取り出す。個数と、はじめの3つまでを1回の往復で取る（いまの大きさなら、これで全部そろう） */
function hubCached_(c, rel, names) {
  var key = function (n, i) { return "hub:" + rel.files[n] + (i === undefined ? "" : ":" + i); }, keys = [], more = [], out = {}, got, rest;
  names.forEach(function (n) { keys.push(key(n), key(n, 0), key(n, 1), key(n, 2)); });
  got = c.getAll(keys);
  names.forEach(function (n) { for (var i = 3; i < Number(got[key(n)] || 0); i++) more.push(key(n, i)); });
  rest = more.length ? c.getAll(more) : {};
  names.forEach(function (n) {
    var k = Number(got[key(n)] || 0), s = "", x;
    for (var i = 0; i < k; i++) { x = (i < 3 ? got : rest)[key(n, i)]; if (!x) return; s += x; }
    if (k) try { out[n] = hubUnzip_(s); } catch (e) { /* 壊れていたら、取り直す */ }
  });
  return out;
}
/* 一時保存に入れる形：縮めた文字を9万字ずつ（1件10万バイトまで）。zip＝{ 名前: 縮めた文字 } */
function hubPieces_(rel, zip) {
  var put = {};
  Object.keys(zip).forEach(function (n) { var p = hubCut_(zip[n], 90000), key = "hub:" + rel.files[n]; p.forEach(function (s, j) { put[key + ":" + j] = s; }); put[key] = String(p.length); });
  return put;
}
/* 足りない分を、HUB_FROM の順に取る。取れた物は指紋を確かめる。どこからも取れないファイルがあれば、わけを並べて止まる */
function hubFetch_(rel, need) {
  var out = {}, why = [];
  HUB_FROM.forEach(function (from) {
    var left = need.filter(function (n) { return out[n] === undefined; }), res;
    if (!left.length) return;
    try { res = UrlFetchApp.fetchAll(left.map(function (n) { return { url: from.url(rel.ver, n), muteHttpExceptions: true }; })); }
    catch (e) { why.push(from.name + " に届きません（" + e.message + "）"); return; }
    left.forEach(function (n, i) {
      if (res[i].getResponseCode() !== 200) { why.push(from.name + " から " + n + " を取れません（" + res[i].getResponseCode() + "）"); return; }
      var t = res[i].getContentText("UTF-8");
      if (hubSha_(t) !== rel.files[n]) { why.push(from.name + " の " + n + " の指紋が合わないので、動かしません"); return; }
      out[n] = t;
    });
  });
  if (need.some(function (n) { return out[n] === undefined; })) throw new Error(why.join("・"));
  return out;
}
/* want の中身。一時保存に1つでも無ければ、一式をそろえ直す（写しは、いつも一式で残す） */
function hubTexts_(rel, want) {
  var c = CacheService.getScriptCache(), has = function (n) { return out[n] !== undefined; }, out = hubCached_(c, rel, want), need, got, zip = {};
  if (want.every(has)) return out;
  out = hubCached_(c, rel, HUB_FILES); need = HUB_FILES.filter(function (n) { return !has(n); });
  if (!need.length) return out;
  got = hubFetch_(rel, need);
  need.forEach(function (n) { out[n] = got[n]; zip[n] = hubZip_(got[n]); });
  try { c.putAll(hubPieces_(rel, zip), 21600); } catch (e) { console.error("一時保存に入れられません: " + e.message); }
  try { hubKeep_(rel, out); } catch (e) { hubKeepErr_(rel, e); }
  return out;
}
function hubZip_(t) { return Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(t, "text/plain", "a.txt")).getBytes()); }
function hubUnzip_(s) { return Utilities.ungzip(Utilities.newBlob(Utilities.base64Decode(s), "application/x-gzip", "a.gz")).getDataAsString("UTF-8"); }
function hubCut_(s, n) { var a = []; for (var i = 0; i < s.length; i += n) a.push(s.slice(i, i + n)); return a; }

/* 写し：jsDelivr と GitHub が止まった時に使う、最後に動いた一式。1件9KBまでなので、8千字ずつに分ける。
   途中で切れても、指紋を見てから使うので、混ざった物は動かない。残せなかった時は、わけを HUB_KEEP_ERR に置く（hubCheck と画面に出る） */
function hubKeep_(rel, text) {
  var props = PropertiesService.getScriptProperties(), old = hubJson_(props.getProperty("HUB_COPY")), lock;
  if (old && old.rel && (old.rel.ver === rel.ver || old.rel.at > rel.at)) return;
  lock = LockService.getScriptLock(); if (!lock.tryLock(0)) return; /* 同時に開いた時は、1人だけが書く */
  try {
    var put = {}, n = {};
    HUB_FILES.forEach(function (f) { var p = hubCut_(hubZip_(text[f]), 8000); n[f] = p.length; p.forEach(function (s, i) { put["copy:" + f + ":" + i] = s; }); });
    put.HUB_COPY = JSON.stringify({ rel: rel, n: n });
    props.setProperties(put, false);
    if (old && old.n) HUB_FILES.forEach(function (f) { for (var i = n[f]; i < old.n[f]; i++) props.deleteProperty("copy:" + f + ":" + i); });
    props.deleteProperty("HUB_KEEP_ERR");
  } finally { lock.releaseLock(); }
}
function hubKeepErr_(rel, e) {
  console.error("写しを残せません: " + e.message);
  try { PropertiesService.getScriptProperties().setProperty("HUB_KEEP_ERR", JSON.stringify({ ver: rel.ver, at: new Date().toISOString(), msg: String(e.message).slice(0, 300) })); } catch (x) { /* 書けない時は、記録だけ */ }
}
/* 写しのうち、names の分だけをほどく（指紋も確かめる）。zip は一時保存へ入れ直す時に使う */
function hubCopy_(names) {
  var all = PropertiesService.getScriptProperties().getProperties(), c = hubJson_(all.HUB_COPY), text = {}, zip = {};
  if (!c || !hubGood_(c.rel)) return null;
  try {
    (names || HUB_FILES).forEach(function (f) {
      var s = ""; for (var i = 0; i < c.n[f]; i++) s += all["copy:" + f + ":" + i] || "";
      text[f] = hubUnzip_(s); if (hubSha_(text[f]) !== c.rel.files[f]) throw new Error(f); zip[f] = s;
    });
  } catch (e) { return null; }
  return { rel: c.rel, text: text, zip: zip };
}
