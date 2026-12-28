/* 校務盤の読み込み係。GAS に貼るのは、この1枚と appsscript.json だけ。中身（サーバー側と3つの画面）は、GitHub から取って動かす。
   版：homeroom-tools の main に入ると、GitHub の自動処理が検査を通した上で release.json（版と、各ファイルの指紋）を書く。それを読んで替える
   取る順：一時保存 → jsDelivr（版で固定した URL。指紋が違えば動かさない） → だめなら、最後に動いた一式の写し（スクリプト プロパティ）
   止める・戻す：スクリプト プロパティ HUB_PIN に、使いたい版（hubCheck の記録に出る）を入れる。消すと、また自動になる
   外へ出す物は無い（読むだけ。送るのは URL だけ） */
var HUB_LOADER = 1; /* この読み込み係の版。変えたら Code.gs の HUB_NEED も上げる（画面に「貼り直してください」が出る） */
var HUB_REPO = "sankisuguya-create/homeroom-tools", HUB_DIR = "/apps/homeroom-hub/";
var HUB_FILES = ["server.js", "Index.html", "Clock.html", "Group.html"];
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
/* 配る人がエディタで動かす：承認をもらい、いまの版を記録に出す */
function hubCheck() {
  CacheService.getScriptCache().remove("hub:rel"); hubStart_("", HUB_FILES);
  console.log("校務盤は動きます。版 " + HUB_NOW.rel.ver + "（" + HUB_NOW.rel.at + "）・" + HUB_NOW.by + (hubProp_("HUB_PIN") ? "・固定中" : "・自動"));
  console.log("戻せる版：\n" + hubList_().map(function (r) { return r.at + "  " + r.ver; }).join("\n"));
}

/* 画面のファイル。まだ取り出していなければ、ここで取り出す */
function hubFile_(name) {
  var n = name + ".html", t = HUB_NOW.text;
  if (t[n] === undefined) try { t[n] = hubTexts_(HUB_NOW.rel, [n])[n]; }
  catch (e) { var copy = hubCopy_(); if (!copy || copy.rel.ver !== HUB_NOW.rel.ver) throw e; t[n] = copy.text[n]; }
  return t[n];
}
function hubProp_(k) { return String(PropertiesService.getScriptProperties().getProperty(k) || "").trim(); }
function hubJson_(s) { try { return JSON.parse(s); } catch (e) { return null; } }
function hubSha_(t) { return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, t, Utilities.Charset.UTF_8).map(function (b) { return ("0" + (b & 255).toString(16)).slice(-2); }).join(""); }
function hubGood_(r) { return !!r && /^[0-9a-f]{40}$/.test(String(r.ver)) && !!r.files && HUB_FILES.every(function (n) { return /^[0-9a-f]{64}$/.test(String(r.files[n])); }); }
function hubList_() { return (hubJson_(hubProp_("HUB_LIST")) || []).filter(hubGood_); }

function hubStart_(ver, want) {
  var again = "校務盤が新しくなりました。画面を開き直してください", rel = ver ? hubList_().filter(function (r) { return r.ver === ver; })[0] : hubRelease_(), text, by = "";
  if (!rel) throw new Error(again); /* 画面が古すぎる。違う版のサーバー側では動かさない */
  try { text = hubTexts_(rel, want); }
  catch (e) {
    var copy = hubCopy_(); if (!copy) throw e;
    if (ver && copy.rel.ver !== ver) throw new Error(again);
    console.error(e.message + "。最後に動いた版 " + copy.rel.ver.slice(0, 7) + " で動かします");
    rel = copy.rel; text = copy.text; by = "写し";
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
/* want の中身。一時保存に1つでも無ければ、一式をそろえ直す（写しは、いつも一式で残す）。縮めて、9万字ずつ一時保存する（1件10万バイトまで） */
function hubTexts_(rel, want) {
  var c = CacheService.getScriptCache(), has = function (n) { return out[n] !== undefined; }, out = hubCached_(c, rel, want), need, put = {};
  if (want.every(has)) return out;
  out = hubCached_(c, rel, HUB_FILES); need = HUB_FILES.filter(function (n) { return !has(n); });
  if (!need.length) return out;
  var res;
  try { res = UrlFetchApp.fetchAll(need.map(function (n) { return { url: "https://cdn.jsdelivr.net/gh/" + HUB_REPO + "@" + rel.ver + HUB_DIR + "dist/auto/" + n, muteHttpExceptions: true }; })); }
  catch (e) { throw new Error("jsDelivr に届きません（" + e.message + "）"); }
  need.forEach(function (n, i) {
    if (res[i].getResponseCode() !== 200) throw new Error("jsDelivr から " + n + " を取れません（" + res[i].getResponseCode() + "）");
    out[n] = res[i].getContentText("UTF-8");
    if (hubSha_(out[n]) !== rel.files[n]) throw new Error(n + " の指紋が合わないので、動かしません");
    var p = hubCut_(hubZip_(out[n]), 90000), key = "hub:" + rel.files[n];
    p.forEach(function (s, j) { put[key + ":" + j] = s; }); put[key] = String(p.length);
  });
  try { c.putAll(put, 21600); } catch (e) { console.error("一時保存に入れられません: " + e.message); }
  try { hubKeep_(rel, out); } catch (e) { console.error("写しを残せません: " + e.message); }
  return out;
}
function hubZip_(t) { return Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(t, "text/plain", "a.txt")).getBytes()); }
function hubUnzip_(s) { return Utilities.ungzip(Utilities.newBlob(Utilities.base64Decode(s), "application/x-gzip", "a.gz")).getDataAsString("UTF-8"); }
function hubCut_(s, n) { var a = []; for (var i = 0; i < s.length; i += n) a.push(s.slice(i, i + n)); return a; }

/* 写し：jsDelivr が止まった時に使う、最後に動いた一式。1件9KBまでなので、8千字ずつに分ける。
   途中で切れても、指紋を見てから使うので、混ざった物は動かない */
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
  } finally { lock.releaseLock(); }
}
function hubCopy_() {
  var all = PropertiesService.getScriptProperties().getProperties(), c = hubJson_(all.HUB_COPY), text = {};
  if (!c || !hubGood_(c.rel)) return null;
  try {
    HUB_FILES.forEach(function (f) {
      var s = ""; for (var i = 0; i < c.n[f]; i++) s += all["copy:" + f + ":" + i] || "";
      text[f] = hubUnzip_(s); if (hubSha_(text[f]) !== c.rel.files[f]) throw new Error(f);
    });
  } catch (e) { return null; }
  return { rel: c.rel, text: text };
}
