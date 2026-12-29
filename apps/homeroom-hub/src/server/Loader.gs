/* 校務盤の読み込み係。GAS に貼るのは、この1枚と appsscript.json だけ。中身（サーバー側と3つの画面）は、GitHub から取って動かす。
   版：homeroom-tools の main に入ると、GitHub の自動処理が検査を通した上で release.json（版と、各ファイルの指紋）を書く。それを読んで替える
   取る順：一時保存 → jsDelivr（版で固定した URL。指紋が違えば動かさない） → だめなら、手元の版（下の2つのうち、新しい方）
     写し＝画面が開いて動くことを確かめた版（スクリプト プロパティ。自動で残る）
     控え＝先生が「Spare」という名前の HTML ファイルに貼った版（校務盤の「アプリの管理」で作る。無くてよい）。外部との通信の許可が無くても、これだけで動く
   新しい版が動かない時：前の版（写しか控え）に自動で戻り、その版は飛ばす（HUB_BAD）。次の版が出れば、また新しい版になる
   止める・戻す：スクリプト プロパティ HUB_PIN に、使いたい版（hubCheck の記録に出る）を入れる。消すと、また自動になる
   外へ出す物は無い（読むだけ。送るのは URL だけ）。ここの関数の名前を、サーバー側（*.gs）で使わない（後から読む方で上書きされる。試験が見張る） */
var HUB_LOADER = 2; /* この読み込み係の版。本体が新しい読み込み係でないと動かなくなる時は、Code.gs の HUB_NEED も上げる（画面に「貼り直してください」が出る） */
var HUB_REPO = "sankisuguya-create/homeroom-tools", HUB_DIR = "/apps/homeroom-hub/";
var HUB_FILES = ["server.js", "Index.html", "Clock.html", "Group.html"];
var HUB_REST = 600;  /* GitHub に届かない時、次に取りに行くまでの秒。押すたびに待たせない */
var HUB_NOW = null;  /* いま動いている一式：{ rel: { ver, at, files, by:手元の版なら「写し」「控え」, bad:1＝新しい版が動かず戻した }, text: { 名前: 中身 }, fresh:1＝動くことをまだ確かめていない版 } */
var HUB_SURE = "";   /* 動くことを確かめた版（一時保存から） */

function doGet(e) {
  var app = String((e && e.parameter && e.parameter.app) || ""), part = !!app, ver = "";
  var want = app === "clock" ? ["server.js", "Clock.html"] : app === "grp" ? ["server.js", "Group.html"] : part ? ["server.js"] : ["server.js", "Index.html"];
  try {
    hubStart_("", want); ver = HUB_NOW.rel.ver;
    if (!part && hubFresh_()) throw new Error("新しい版の画面が、開いても動き出しません");
    return hubOpen_(e);
  } catch (err) {
    console.error(err && err.stack || err);
    ver = ver || (HUB_NOW ? HUB_NOW.rel.ver : ""); /* 取れたのに、読み込む所で落ちた版も、動かない版 */
    try { var back = ver && hubBack_(ver, e); if (back) return back; } catch (e2) { console.error("前の版でも開けません: " + e2.message); }
    var t = String(err && err.message || err).replace(/[<>&]/g, "");
    return HtmlService.createHtmlOutput('<p style="font:16px sans-serif;padding:24px">校務盤を開けません。少し待って、開き直してください。<br><small>' + t + "</small></p>").setTitle("校務盤");
  }
}
/* 画面からの呼び出しは、全部ここを通る。ver＝その画面の版。画面と同じ版で動かすので、開いている間に新しい版が出ても食い違わない */
function hubCall(ver, name, args) {
  hubStart_(ver, ["server.js"]); /* 押すたびに通るので、画面のファイル（全部の8割）は取り出さない */
  if (!/^api[A-Z]\w{0,40}$/.test(String(name)) || typeof globalThis[name] !== "function") throw new Error("サーバーに " + name + " がありません。画面を開き直してください");
  var out = globalThis[name].apply(null, Array.isArray(args) ? args : []);
  if (ver && ver !== HUB_SURE) hubSure_(); /* 画面が開き、呼び出しも通った＝動く版 */
  return out;
}
/* 配る人がエディタで動かす：承認をもらい、いまの版を記録に出す */
function hubCheck() {
  CacheService.getScriptCache().removeAll(["hub:rel", "hub:down"]); hubStart_("", HUB_FILES);
  var copy = hubCopy_(), pack = hubPack_(), day = function (x) { return x ? x.rel.ver.slice(0, 7) + "（" + x.rel.at + "）" : "なし"; };
  console.log("校務盤は動きます。版 " + HUB_NOW.rel.ver + "（" + HUB_NOW.rel.at + "）・" + (HUB_NOW.rel.by || "GitHub") + (hubProp_("HUB_PIN") ? "・固定中" : "・自動"));
  console.log("手元の版　写し：" + day(copy) + "　控え：" + day(pack) + (hubProp_("HUB_BAD") ? "\n動かなかったので飛ばしている版：" + hubProp_("HUB_BAD") : ""));
  console.log("戻せる版：\n" + hubList_().map(function (r) { return r.at + "  " + r.ver; }).join("\n"));
}

/* 画面のファイル。まだ取り出していなければ、ここで取り出す */
function hubFile_(name) {
  var n = name + ".html", t = HUB_NOW.text;
  if (t[n] === undefined) try { t[n] = hubTexts_(HUB_NOW.rel, [n])[n]; }
  catch (e) { var s = hubSpare_("", HUB_NOW.rel.ver); if (!s) throw e; t[n] = s.text[n]; }
  return t[n];
}
function hubProp_(k) { return String(PropertiesService.getScriptProperties().getProperty(k) || "").trim(); }
function hubJson_(s) { try { return JSON.parse(s); } catch (e) { return null; } }
function hubSha_(t) { return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, t, Utilities.Charset.UTF_8).map(function (b) { return ("0" + (b & 255).toString(16)).slice(-2); }).join(""); }
function hubGood_(r) { return !!r && /^[0-9a-f]{40}$/.test(String(r.ver)) && !!r.files && HUB_FILES.every(function (n) { return /^[0-9a-f]{64}$/.test(String(r.files[n])); }); }
function hubList_() { return (hubJson_(hubProp_("HUB_LIST")) || []).filter(hubGood_); }

function hubStart_(ver, want) {
  var again = "校務盤が新しくなりました。画面を開き直してください", rel = ver ? hubKnown_(ver) : hubRelease_(), text;
  if (!rel) throw new Error(again); /* 画面が古すぎる。違う版のサーバー側では動かさない */
  try { text = hubTexts_(rel, want); }
  catch (e) {
    var pin = ver ? "" : hubProp_("HUB_PIN"), s = (pin && hubSpare_("", pin)) || hubSpare_("", ver); if (!s && ver && hubSpare_()) throw new Error(again); if (!s) throw e;
    console.error(e.message + "。手元の版 " + s.rel.ver.slice(0, 7) + "（" + s.rel.by + "）で動かします");
    rel = s.rel; text = s.text; if (!ver) hubUse_(rel, HUB_REST);
  }
  HUB_NOW = { rel: rel, text: text };
  (0, eval)(text["server.js"]);
}
function hubKnown_(ver) {
  var is = function (r) { return hubGood_(r) && r.ver === ver; }, hit = hubList_().filter(is)[0], s;
  if (!hit) { hit = hubJson_(CacheService.getScriptCache().get("hub:rel")); if (!is(hit)) { s = hubSpare_("", ver); hit = s && s.rel; } }
  return hit;
}
/* 使う版を覚える。pin＝どの固定の時に決めたか（固定を替える・消すと、すぐ決め直す） */
function hubUse_(rel, sec) { var r = { ver: rel.ver, at: rel.at, files: rel.files, by: rel.by, bad: rel.bad, pin: hubProp_("HUB_PIN") }; CacheService.getScriptCache().put("hub:rel", JSON.stringify(r), sec); return r; }

/* 使う版。5分覚える。前に受け取った版より古い物は使わない（GitHub の側の一時保存で、古い物が返ることがある） */
function hubRelease_() {
  var c = CacheService.getScriptCache(), hit = hubJson_(c.get("hub:rel")), pin = hubProp_("HUB_PIN"), list, why = "", rel = null, s;
  if (hubGood_(hit) && (hit.pin || "") === pin) return hit;
  list = hubList_();
  if (pin) {
    rel = list.filter(function (r) { return r.ver === pin; })[0]; if (!rel) { s = hubSpare_("", pin); rel = s && s.rel; }
    if (!rel) throw new Error("スクリプト プロパティ HUB_PIN の版が、戻せる版の中にありません（hubCheck の記録に出ます。消すと自動に戻ります）");
    return hubUse_(rel, 300);
  }
  try {
    var res = UrlFetchApp.fetch("https://raw.githubusercontent.com/" + HUB_REPO + "/main" + HUB_DIR + "release.json", { muteHttpExceptions: true });
    var j = res.getResponseCode() === 200 ? hubJson_(res.getContentText("UTF-8")) : null;
    if (hubGood_(j)) rel = { ver: j.ver, at: String(j.at || ""), files: j.files }; else why = "版の一覧が読めません（" + res.getResponseCode() + "）";
  } catch (e) { why = "GitHub に届きません（" + e.message + "）"; }
  if (rel && list[0] && list[0].at > rel.at) rel = list[0];
  if (rel) { if (!list[0] || list[0].ver !== rel.ver) PropertiesService.getScriptProperties().setProperty("HUB_LIST", JSON.stringify([rel].concat(list.filter(function (r) { return r.ver !== rel.ver; })).slice(0, 20))); }
  else {
    s = hubPack_(); rel = list[0]; /* 貼った控えの方が新しければ、控えで動かす（外部との通信を止めた後は、控えを貼り替えて更新する） */
    if (s && (!rel || s.rel.at > rel.at)) rel = s.rel; if (!rel) { s = hubSpare_(); rel = s && s.rel; }
    if (!rel) throw new Error(why); console.error(why + "。前に受け取った版を使います");
  }
  if (rel.ver === hubProp_("HUB_BAD")) { s = hubSpare_(rel.ver); if (s) { rel = s.rel; rel.bad = 1; } }
  return hubUse_(rel, why ? HUB_REST : 300);
}

/* 一時保存にある分を取り出す。個数と、はじめの3つまでを1回の往復で取る（いまの大きさなら、これで全部そろう） */
function hubCached_(c, rel, names) {
  var key = function (n, i) { return "hub:" + rel.files[n] + (i === undefined ? "" : ":" + i); }, keys = ["hub:sure"], more = [], out = {}, got, rest;
  names.forEach(function (n) { keys.push(key(n), key(n, 0), key(n, 1), key(n, 2)); });
  got = c.getAll(keys); HUB_SURE = got["hub:sure"] || HUB_SURE;
  names.forEach(function (n) { for (var i = 3; i < Number(got[key(n)] || 0); i++) more.push(key(n, i)); });
  rest = more.length ? c.getAll(more) : {};
  names.forEach(function (n) {
    var k = Number(got[key(n)] || 0), s = "", x;
    for (var i = 0; i < k; i++) { x = (i < 3 ? got : rest)[key(n, i)]; if (!x) return; s += x; }
    if (k) try { out[n] = hubUnzip_(s); } catch (e) { /* 壊れていたら、取り直す */ }
  });
  return out;
}
/* 縮めて、9万字ずつ一時保存する（1件10万バイトまで） */
function hubStow_(c, rel, text, names) {
  var put = {};
  names.forEach(function (n) { var p = hubCut_(hubZip_(text[n]), 90000), key = "hub:" + rel.files[n]; p.forEach(function (s, j) { put[key + ":" + j] = s; }); put[key] = String(p.length); });
  try { c.putAll(put, 21600); } catch (e) { console.error("一時保存に入れられません: " + e.message); }
}
/* want の中身。一時保存に1つでも無ければ、一式をそろえ直す */
function hubTexts_(rel, want) {
  var c = CacheService.getScriptCache(), has = function (n) { return out[n] !== undefined; }, out = hubCached_(c, rel, want), need;
  if (want.every(has)) return out;
  out = hubCached_(c, rel, HUB_FILES); need = HUB_FILES.filter(function (n) { return !has(n); });
  if (!need.length) return out;
  if (c.get("hub:down")) throw new Error("jsDelivr に届かないので、少しの間、取りに行きません");
  var res, stop = function (t) { c.put("hub:down", "1", HUB_REST); return new Error(t); };
  try { res = UrlFetchApp.fetchAll(need.map(function (n) { return { url: "https://cdn.jsdelivr.net/gh/" + HUB_REPO + "@" + rel.ver + HUB_DIR + "dist/auto/" + n, muteHttpExceptions: true }; })); }
  catch (e) { throw stop("jsDelivr に届きません（" + e.message + "）"); }
  need.forEach(function (n, i) {
    if (res[i].getResponseCode() !== 200) throw stop("jsDelivr から " + n + " を取れません（" + res[i].getResponseCode() + "）");
    out[n] = res[i].getContentText("UTF-8");
    if (hubSha_(out[n]) !== rel.files[n]) throw new Error(n + " の指紋が合わないので、動かしません");
  });
  hubStow_(c, rel, out, need);
  if (!hubProp_("HUB_COPY")) try { hubKeep_(rel, out); } catch (e) { console.error("写しを残せません: " + e.message); } /* はじめての時だけは、確かめる前でも残す（何も無いよりよい） */
  return out;
}
function hubZip_(t) { return Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(t, "text/plain", "a.txt")).getBytes()); }
function hubUnzip_(s) { return Utilities.ungzip(Utilities.newBlob(Utilities.base64Decode(s), "application/x-gzip", "a.gz")).getDataAsString("UTF-8"); }
function hubCut_(s, n) { var a = []; for (var i = 0; i < s.length; i += n) a.push(s.slice(i, i + n)); return a; }

/* ---- 新しい版が動くかを確かめる ---- */
/* まだ確かめていない版か。画面は、描き終わると1回呼び出す（main.js の fresh）。3回開いても、はじめから1分たって1度も呼び出しが来なければ、動かない版とみなす（真を返す） */
function hubFresh_() {
  var c = CacheService.getScriptCache(), ver = HUB_NOW.rel.ver, now = Date.now(), t;
  if (ver === HUB_SURE || (hubJson_(hubProp_("HUB_OK")) || {}).ver === ver) return false;
  HUB_NOW.fresh = 1; t = hubJson_(c.get("hub:try")); if (!t || t.ver !== ver) t = { ver: ver, n: 0, at: now };
  if (t.n >= 3 && now - t.at > 60000 && hubSpare_(ver)) return true;
  t.n++; c.put("hub:try", JSON.stringify(t), 21600); return false;
}
/* 動いた版を覚え、写しにする。固定した時は、固定した版を写しにする（止まっている間も、固定した版で動くように） */
function hubSure_() {
  try {
    var c = CacheService.getScriptCache(), rel = HUB_NOW.rel, ok = hubJson_(hubProp_("HUB_OK")), pin = hubProp_("HUB_PIN"), kept = true;
    if (ok && ok.ver !== rel.ver && ok.at > rel.at && pin !== rel.ver) return; /* 前から開いている、古い画面 */
    if (pin && pin !== rel.ver) return;
    if (!ok || ok.ver !== rel.ver) {
      try { kept = hubKeep_(rel, null, pin === rel.ver || (ok && ok.at > rel.at)); } catch (e) { console.error("写しを残せません: " + e.message); }
      if (!kept) return; /* ほかの人が書いている最中。次の呼び出しで、もう一度 */
      PropertiesService.getScriptProperties().setProperty("HUB_OK", JSON.stringify({ ver: rel.ver, at: rel.at }));
    }
    c.put("hub:sure", rel.ver, 21600); HUB_SURE = rel.ver;
  } catch (e) { console.error("動いた版を覚えられません: " + e.message); }
}
/* 開けなかった版 ver が、まだ一度も動いたことのない版なら、前の版で開き直す。前の版で開けた時だけ、ver を飛ばす印を残す */
function hubBack_(ver, e) {
  var props = PropertiesService.getScriptProperties(), c = CacheService.getScriptCache(), s, out;
  if (ver === hubProp_("HUB_PIN") || (hubJson_(hubProp_("HUB_OK")) || {}).ver === ver || !(s = hubSpare_(ver))) return null;
  s.rel.bad = 1; HUB_NOW = { rel: s.rel, text: s.text }; (0, eval)(s.text["server.js"]); out = hubOpen_(e);
  props.setProperty("HUB_BAD", ver); c.remove("hub:try"); hubUse_(s.rel, 300);
  console.error("新しい版 " + ver.slice(0, 7) + " が動かないので、" + s.rel.by + "の " + s.rel.ver.slice(0, 7) + " に戻しました");
  return out;
}

/* ---- 手元の版 ---- */
/* 写しと控えのうち、新しい方。not＝除く版、only＝この版だけ。取り出した物は一時保存に入れる（次からは、一時保存だけで動く） */
function hubSpare_(not, only) {
  var s = [hubCopy_(), hubPack_()].filter(function (x) { return x && x.rel.ver !== not && (!only || x.rel.ver === only); }).sort(function (a, b) { return a.rel.at < b.rel.at ? 1 : a.rel.at > b.rel.at ? -1 : 0; })[0] || null;
  if (s) hubStow_(CacheService.getScriptCache(), s.rel, s.text, HUB_FILES);
  return s;
}
function hubMade_(rel, b64, by) {
  var text = {}; if (!hubGood_(rel)) return null;
  try { HUB_FILES.forEach(function (f) { text[f] = hubUnzip_(b64(f)); if (hubSha_(text[f]) !== rel.files[f]) throw new Error(f); }); } catch (e) { return null; }
  return { rel: { ver: rel.ver, at: String(rel.at || ""), files: rel.files, by: by }, text: text };
}
/* 写し（text が無ければ、ここでそろえる）。1件9KBまでなので、8千字ずつに分ける。途中で切れても、指紋を見てから使うので、混ざった物は動かない。返すのは、書けた（要らなかった）か */
function hubKeep_(rel, text, force) {
  var props = PropertiesService.getScriptProperties(), old = hubJson_(props.getProperty("HUB_COPY")), lock;
  if (old && old.rel && (old.rel.ver === rel.ver || (!force && old.rel.at > rel.at))) return true;
  lock = LockService.getScriptLock(); if (!lock.tryLock(0)) return false; /* 同時に開いた時は、1人だけが書く */
  try {
    text = text || hubTexts_(rel, HUB_FILES); var put = {}, n = {};
    HUB_FILES.forEach(function (f) { var p = hubCut_(hubZip_(text[f]), 8000); n[f] = p.length; p.forEach(function (s, i) { put["copy:" + f + ":" + i] = s; }); });
    put.HUB_COPY = JSON.stringify({ rel: { ver: rel.ver, at: rel.at, files: rel.files }, n: n });
    props.setProperties(put, false);
    if (old && old.n) HUB_FILES.forEach(function (f) { for (var i = n[f]; i < old.n[f]; i++) props.deleteProperty("copy:" + f + ":" + i); });
  } finally { lock.releaseLock(); }
  return true;
}
function hubCopy_() {
  var all = PropertiesService.getScriptProperties().getProperties(), c = hubJson_(all.HUB_COPY);
  return c && c.n ? hubMade_(c.rel, function (f) { var s = ""; for (var i = 0; i < c.n[f]; i++) s += all["copy:" + f + ":" + i] || ""; return s; }, "写し") : null;
}
/* 控え：@hub{版}@server.js:…@Index.html:…@end。まわりに何か（新しい HTML ファイルのひな形など）が残っていても読む */
function hubPack_() {
  var t, m; try { t = HtmlService.createTemplateFromFile("Spare").getRawContent(); } catch (e) { return null; } /* 貼っていない */
  m = /@hub(\{[\s\S]*?\})(?=\s*@)/.exec(t); if (!m || t.indexOf("@end") < 0) { console.error("Spare の中身が、控えではないか、途中で切れています"); return null; }
  return hubMade_(hubJson_(m[1]), function (f) { var a = t.indexOf("@" + f + ":"), b = t.indexOf("@", a + 1); return a < 0 ? "" : t.slice(a + f.length + 2, b).replace(/\s+/g, ""); }, "控え");
}
/* 控えの文を作る（画面の「控えを作る」。Code.gs の apiPack が呼ぶ） */
function hubPackText_() {
  var r = HUB_NOW.rel, x = hubTexts_(r, HUB_FILES);
  return "@hub" + JSON.stringify({ ver: r.ver, at: r.at, files: r.files }) + "\n" + HUB_FILES.map(function (f) { return "@" + f + ":\n" + hubCut_(hubZip_(x[f]), 4000).join("\n"); }).join("\n") + "\n@end\n";
}
