// サーバー（GAS）。scripts/build.py が config.js・engine.js の後ろにつなげて dist/gas/Code.gs を作る。
// 役目は「読み込み（学年ごとに1回）と保存」だけ。計算と描画はブラウザ側（docs/design.md §5）。
// コメントは GAS 上で消えることがあるので、意味を持たせない（principles/gas-javascript-notes.md §1）。

var SERVER_BUILD = '@@BUILD@@';
var DB_PROP = 'CLASS_SPLIT_DB_ID';

// ===== 画面 =====
// タブに出す名前（設定の「アプリの名前」。既定は CSS＝Child Support System。前の既定の SSS のままなら CSS にする。児童の目を引かない略称）
function appName_() { try { return settings_().appName || 'CSS'; } catch (e) { return 'CSS'; } }
// タブのアイコン：GAS は画像を返せないので、所有者のドライブに PNG を置き、その URL を渡す（GitHub など外部の置き場は使わない）
// 画像はこのコードの中に持つ。setup・selfTest が作り、ID を ICON_ID に覚える
var ICON_PNG_B64 = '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';
function ensureIcon_() {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('ICON_ID');
  var ver = String(ICON_PNG_B64.length) + ICON_PNG_B64.slice(-16); // 画像を替えた版を貼ったら作り直す
  if (id && props.getProperty('ICON_VER') === ver) { try { DriveApp.getFileById(id); return id; } catch (e) { /* 消されていたら作り直す */ } }
  if (id) { try { DriveApp.getFileById(id).setTrashed(true); } catch (e) { /* 前の画像が無くても続ける */ } }
  var f = DriveApp.createFile(Utilities.newBlob(Utilities.base64Decode(ICON_PNG_B64), 'image/png', 'CSS-icon.png'));
  try { f.setSharing(DriveApp.Access.DOMAIN_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) { f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); }
  props.setProperty('ICON_ID', f.getId()); props.setProperty('ICON_VER', ver);
  return f.getId();
}
function iconUrl_() { var id = PropertiesService.getScriptProperties().getProperty('ICON_ID'); return id ? 'https://drive.google.com/uc?export=view&id=' + id + '&.png' : ''; }
function doGet() {
  resetCall_(); load_([], ['set:app', 'set:devwin']); // 確認に要る設定を、覚えから1回で読む
  var who = currentTeacher_();
  if (!who.ok || (!accessOf_(who.email).user && !deviceWindowSafe_())) {
    var msg = !who.ok ? 'このページは教員のアカウントで開いてください' : 'このアプリの利用者に登録されていません';
    var sub = !who.ok ? ' では開けません。' : ' は登録されていません。使う場合は、このアプリの管理者に登録を頼んでください。';
    return HtmlService.createHtmlOutput('<!doctype html><html lang="ja"><meta charset="utf-8"><body style="font-family:sans-serif;padding:24px">' +
      '<h1 style="font-size:20px">' + msg + '</h1><p>' + escHtml_(who.email || '（アカウントが分かりません）') + sub + '</p></body></html>')
      .setTitle(appName_());
  }
  var out = HtmlService.createHtmlOutputFromFile('Index')
    .setTitle(appName_())
    .addMetaTag('viewport', 'width=device-width,initial-scale=1');
  try { var u = iconUrl_(); if (u) out.setFaviconUrl(u); } catch (e) { /* アイコンが無くても開く */ }
  return out;
}

// ===== 利用者の確認 =====
// 「自分として実行」でも、同じドメインの利用者のメールは取れる。教員のドメイン以外（児童など）は拒否する
function currentTeacher_() {
  if (WHO0_) return WHO0_;
  var email = '';
  try { email = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase(); } catch (e) { email = ''; }
  // 教員は「…@edu.nishi.or.jp」ちょうど（サブドメインは不可）。児童のドメインと、数字8桁の名前は、どのドメインでも断る
  var at = email.lastIndexOf('@'), local = email.slice(0, at), domain = email.slice(at + 1);
  var student = domain === CONFIG.STUDENT_DOMAIN || /\.kyoiku\./.test('.' + domain) || /^\d{8}$/.test(local);
  var ok = at > 0 && domain === CONFIG.TEACHER_DOMAIN && !student;
  return (WHO0_ = { ok: ok, email: email });
}
var WHO0_ = null, WHO_ = '', OWNER_ = null; // 1回の呼び出しの間だけ覚える（同じ確認を繰り返さない）
function resetCall_() { forget_(); WHO0_ = null; WHO_ = ''; OWNER_ = null; WANT_ = { t: [], m: [] }; PEND_ = {}; PH_ = null; PH0_ = Date.now(); SIZES_ = {}; }
// 処理の内訳（どこに時間がかかったか）：ph_('名前') で、前の区切りからの時間を足す。応答の ph に入れて画面へ返す
var PH_ = null, PH0_ = 0;
function ph_(name) { var t = Date.now(); PH_ = PH_ || {}; PH_[name] = (PH_[name] || 0) + (t - PH0_); PH0_ = t; }
// 利用者：教員のドメインで、かつ設定の教員の一覧に載っている人と所有者だけ（ドメインは市内共通なので、ドメインだけでは他校の職員も通る）
// 管理者：所有者と、一覧で管理者に印を付けた人。一覧が空の間は所有者だけが使える
function ownerEmail_() {
  if (OWNER_ != null) return OWNER_;
  try { return (OWNER_ = String(Session.getEffectiveUser().getEmail() || '').trim().toLowerCase()); } catch (e) { return ''; }
}
function accessOf_(email) {
  email = String(email || '').toLowerCase();
  var owner = ownerEmail_(), isOwner = !!email && email === owner, hit = null;
  var list = [];
  try { list = getSetting_('app', {}).teachers || []; } catch (e) { list = []; }
  list.forEach(function (t) { if (String(t.email || '').trim().toLowerCase() === email) hit = t; });
  return { user: isOwner || !!hit, admin: isOwner || !!(hit && hit.admin), owner: isOwner };
}
function requireTeacher_() {
  if (WHO_) return WHO_;
  var who = currentTeacher_();
  if (!who.ok) throw userError_('教員のアカウントで開いてください');
  // 確認に要る設定と、この呼び出しで使う表・値（want_）を、覚えから1回で読む
  load_(WANT_.t, ['set:app', 'set:devices', 'set:devwin', 'set:view_' + who.email].concat(WANT_.m));
  var ac = accessOf_(who.email), win = deviceWindow_();
  // 受付の間に開いた教員は、利用者の一覧に足す（一般の受付なら一般、管理者の受付なら管理者）。校務の端末からに限る
  if (win && (!ac.user || (win.role === 'admin' && !ac.admin))) {
    var vd = CONFIG.deviceVerdict(devInfo_(), getSetting_('app', {}).deviceOs);
    if (!vd.ok) throw userError_('DEVICE:この端末は登録できない種類です（' + vd.why.join('、') + '）。校務用のパソコンで開いてください');
    addUserByWindow_(who.email, win.role === 'admin');
    ac = accessOf_(who.email);
  }
  if (!ac.user) throw userError_('このアプリの利用者に登録されていません。管理者に登録を頼んでください');
  checkDevice_(who.email);
  return (WHO_ = who.email);
}
function deviceWindowSafe_() { try { return deviceWindow_(); } catch (e) { return null; } }
function addUserByWindow_(email, admin) {
  withLock_(function () {
    var s = getSetting_('app', {}), list = s.teachers || [], hit = null;
    list.forEach(function (t) { if (String(t.email || '').toLowerCase() === email) hit = t; });
    if (hit) hit.admin = hit.admin || admin;
    else list.push({ email: email, grade: 0, cls: 0, admin: admin });
    s.teachers = list; setSetting_('app', s);
    log_(email, admin ? 'addAdminByWindow' : 'addUserByWindow', list.length);
  });
}

// ===== 端末の登録（仮実装） =====
// 登録済みの端末が1台も無い間は制限しない（試験中に締め出さない）。1台でも登録されたら、登録済みの端末だけが読み書きできる。
// 管理者が受付を開くと、その間（10分）にアクセスした端末を自動で登録する。合い言葉は端末にだけ置き、サーバーはハッシュだけを持つ
var DEVICE_WINDOW_MIN = 10, DEVICE_CHECKED_ = '';
function hashHex_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8)
    .map(function (b) { return ((b + 256) % 256).toString(16); }).map(function (h) { return h.length < 2 ? '0' + h : h; }).join('');
}
function devices_() { return getSetting_('devices', []); }
function deviceWindow_() { var w = getSetting_('devwin', {}); return w.until && new Date(w.until).getTime() > Date.now() ? w : null; }
function devInfo_() {
  var d = DEV_ || {};
  return { os: String(d.os || '不明').slice(0, 20), mobile: !!d.mobile, touch: +d.touch || 0, screen: String(d.screen || '').slice(0, 20) };
}
function checkDevice_(email) {
  if (DEVICE_CHECKED_ === email) return;
  var list = devices_();
  if (!list.length && !deviceWindow_()) { DEVICE_CHECKED_ = email; return; }
  var t = DEV_ && DEV_.t ? String(DEV_.t) : '', h = t ? hashHex_(t) : '', hit = null, info = devInfo_();
  list.forEach(function (x) { if (h && x.h === h && !x.revoked) hit = x; });
  if (hit) {
    // 合い言葉を写して別の種類の端末で使った時（例：携帯電話）は断る
    if (hit.os !== info.os) throw userError_('DEVICE:この端末の種類（' + info.os + '）は、登録した時（' + hit.os + '）と違います');
    if (!hit.last || Date.now() - new Date(hit.last).getTime() > 6 * 3600000) { // 最後に使った日の書き込みは、鍵が空いていなければ今回は飛ばす（一斉に開いた時に全員が鍵を待たないように）
      var lk = LockService.getScriptLock();
      try { if (lk.tryLock(300)) { try { forget_(); LOCKED_ = true; var l = devices_(); l.forEach(function (x) { if (x.h === h) x.last = new Date().toISOString(); }); setSetting_('devices', l); } finally { LOCKED_ = false; try { publish_(); } finally { lk.releaseLock(); } } } } catch (e) { /* 次に開いた時に書く */ }
    }
    DEVICE_CHECKED_ = email; return;
  }
  var win = deviceWindow_();
  if (win) {
    var vd = CONFIG.deviceVerdict(info, getSetting_('app', {}).deviceOs);
    if (!vd.ok) throw userError_('DEVICE:この端末は登録できない種類です（' + vd.why.join('、') + '）。校務用のパソコンで開いてください');
    registerDevice_(email, info, win.role === 'admin' ? 'window-admin' : 'window');
    DEVICE_CHECKED_ = email; return;
  }
  if (!list.length) { DEVICE_CHECKED_ = email; return; }
  throw userError_('DEVICE:この端末は登録されていません');
}
function registerDevice_(email, info, how) {
  var t = Utilities.getUuid() + Utilities.getUuid();
  withLock_(function () {
    var l = devices_();
    l.push({ id: Utilities.getUuid().slice(0, 8), h: hashHex_(t), by: email, at: new Date().toISOString(), last: new Date().toISOString(), os: info.os, touch: info.touch, screen: info.screen, how: how });
    setSetting_('devices', l);
    log_(email, 'registerDevice', l.length);
  });
  DEV_NEW_ = t; // 画面がこれを端末に保存する（返すのはこの1回だけ）
}
var apiDevices_ = api_('apiDevices', function () {
  requireAdmin_();
  var w = deviceWindow_();
  return { list: devices_().filter(function (x) { return !x.revoked; }).map(function (x) { return { id: x.id, by: x.by, at: x.at, last: x.last, os: x.os, touch: x.touch, screen: x.screen, how: x.how }; }),
    window: w ? { until: w.until, by: w.by, role: w.role || 'user' } : null, mine: DEV_ && DEV_.t ? (devices_().filter(function (x) { return x.h === hashHex_(DEV_.t); })[0] || {}).id || '' : '' };
});
var apiOpenDeviceWindow_ = api_('apiOpenDeviceWindow', function (role) {
  var by = requireAdmin_();
  role = role === 'admin' ? 'admin' : 'user';
  var h0 = DEV_ && DEV_.t ? hashHex_(DEV_.t) : '';
  if (!devices_().some(function (x) { return h0 && x.h === h0 && !x.revoked; })) {
    // 受付を開く端末も校務の端末に限る（管理者の携帯電話が登録されないように）
    var vd = CONFIG.deviceVerdict(devInfo_(), getSetting_('app', {}).deviceOs);
    if (!vd.ok) throw userError_('この端末からは受付を開けません（' + vd.why.join('、') + '）。校務用のパソコンで開いてください');
  }
  withLock_(function () { setSetting_('devwin', { until: new Date(Date.now() + DEVICE_WINDOW_MIN * 60000).toISOString(), by: by, role: role }); log_(by, role === 'admin' ? 'openAdminWindow' : 'openDeviceWindow', DEVICE_WINDOW_MIN); });
  // 開いた管理者の端末がまだ未登録なら、ここで登録する（受付を開いた端末が締め出されないように）
  var h = DEV_ && DEV_.t ? hashHex_(DEV_.t) : '';
  if (!devices_().some(function (x) { return h && x.h === h && !x.revoked; })) registerDevice_(by, devInfo_(), 'admin');
  return { until: deviceWindow_().until };
});
var apiCloseDeviceWindow_ = api_('apiCloseDeviceWindow', function () {
  var by = requireAdmin_();
  withLock_(function () { setSetting_('devwin', null); log_(by, 'closeDeviceWindow', 0); });
  return { ok: true };
});
var apiRevokeDevice_ = api_('apiRevokeDevice', function (id) {
  var by = requireAdmin_();
  withLock_(function () {
    var l = devices_().filter(function (x) { return x.id !== String(id); });
    setSetting_('devices', l); log_(by, 'revokeDevice', l.length);
  });
  return { ok: true };
});
// 締め出された時の安全弁：スクリプトのエディタで所有者が実行すると、端末の登録をすべて消す（制限が外れ、登録し直しになる）
// エディタ（とトリガー）から所有者が実行する関数の門番。名前が _ で終わらない大域の関数は、画面の google.script.run から誰でも呼べるため
// （principles/gas-javascript-notes.md）。エディタ・トリガーでは開いている人＝所有者か空、画面からは呼んだ教員になる
function editorOnly_() {
  var a = '';
  try { a = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase(); } catch (e) { a = ''; }
  if (a && a !== ownerEmail_()) throw new Error('この関数は、所有者がスクリプトのエディタで実行してください');
}
function resetDevices() { editorOnly_(); forget_(); withLock_(function () { setSetting_('devices', null); setSetting_('devwin', null); log_(ownerEmail_(), 'resetDevices', 0); }); return 'reset'; }
function requireAdmin_() {
  var email = requireTeacher_();
  if (!accessOf_(email).admin) throw userError_('この操作は管理者だけができます');
  return email;
}
// 再試行しても直らない誤り（画面は再試行せずに表示する）
function userError_(msg) { return new Error('USER:' + msg); }
function escHtml_(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

// ===== データの置き場 =====
// 専用のスプレッドシート。初回は setup() を所有者が実行して作る（教員には共有しない）
function setup() {
  editorOnly_();
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty(DB_PROP);
  var ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.create('クラス替え（データ）');
  props.setProperty(DB_PROP, ss.getId()); dirty_();
  TABLES_.forEach(function (t) { sheet_(ss, t.name, t.head); });
  var fy = CONFIG.fiscalYear();
  sheet_(ss, 'roster_' + fy, ROSTER_HEAD);
  sheet_(ss, 'attrs_' + fy, attrsHead_());
  // 配慮項目の表の見出しを k1 などから項目名に移す（一度だけ。書き直す前に控えを取る）
  SS_ = ss;
  if (relabelAttrSheets_(attrLogicMap_(), true)) { tryBackup_('見出しを項目名に移す前'); withLock_(function () { relabelAttrSheets_(attrLogicMap_()); }); }
  ensureWeeklyTrigger_();
  try { ensureReserveTriggers_(); } catch (e) { /* 予約を入れた時・selfTest で作り直す */ }
  try { ensureWarmTrigger_(); } catch (e) { /* selfTest で作り直せる */ }
  try { ensureIcon_(); } catch (e) { /* アイコンは selfTest で確かめる */ }
  return ss.getUrl();
}
var ROSTER_HEAD = ['id8', 'name', 'kana', 'sex', 'grade', 'class', 'no', 'addr', 'area', 'birth', 'mail']; // addr：住所の全文、area：町名（地区の偏りに使う）、mail：児童のメール（CONFIG.kidMail の形）
var TABLES_ = [
  { name: 'settings', head: ['key', 'json'] },
  { name: 'decisions', head: ['fy', 'grade', 'plan', 'by', 'at', 'undone', 'names'] }, // names：A組から順の組の番号（例 2,1,3）。空＝仮（A組＝1組…）
  { name: 'pairs_carry', head: ['fy', 'type', 'a', 'b', 'memo', 'tags', 'incs', 'since', 'lv'] },
  // diagram：関係図（児童IDとグループの記号だけ。氏名は入れない）。role：関係図から決めた役割（harm・victim・mutual・related）
  { name: 'incidents', head: ['inc_id', 'date', 'type', 'url', 'file_id', 'title', 'by', 'at', 'deleted', 'diagram', 'date_end', 'detail', 'report', 'photos', 'links', 'meta'] }, // photos：添付した写真（所有者のドライブのファイルIDの並び）。links：動画・音声などのリンク
  { name: 'incident_kids', head: ['inc_id', 'id8', 'role'] },
  { name: 'log', head: ['at', 'by', 'action', 'n'] },
  // 新年度の転入生：クラス分けに加え、決定で来年度の名簿に入れる。grade は今年度の学年（その学年のクラス分けに入る）
  { name: 'transfers', head: ['fy', 'grade', 'id8', 'name', 'kana', 'sex', 'by', 'at'] },
  // 目安箱：アプリへの意見。送った人は残さない（at・開いていた画面・本文だけ）
  { name: 'suggestions', head: ['at', 'screen', 'text'] },
  // 転出児童：出戻りに備えて残す（転出した年度・その時の学年と組）。年度替わりの削除で消える
  { name: 'left', head: ['fy', 'grade', 'id8', 'name', 'kana', 'sex', 'cls', 'no', 'addr', 'area', 'at', 'by', 'birth', 'mail'] },
  // 転出入の予約：1人1行。gid＝一緒に予約した家庭、kind＝in・out、when＝動かす日時（2027-01-08T05:00）、grade・cls＝その日の学年と組（1〜。0＝未定）、
  // sib＝在校の兄弟の児童ID、status＝空（待ち）・done・err。済んだら生年月日・住所・兄弟を空にし、60日で行を消す
  { name: 'reserve', head: ['rid', 'gid', 'kind', 'when', 'id8', 'grade', 'cls', 'name', 'kana', 'sex', 'birth', 'addr', 'sib', 'by', 'made', 'status', 'msg', 'done_at'] }
];
// side の項目（ア・身・通）は内容の文字も持つ（列名は k5_t など）
function attrsHead_() {
  var h = ['id8'].concat(CONFIG.ATTRS.map(function (at) { return at.k; }));
  CONFIG.ATTRS.forEach(function (at) { if (at.side || at.ctx) h.push(at.k + '_t'); if (at.ctx) h.push(at.k + '_i'); }); // _t＝内容・経緯の文、_i＝紐付けた事案の番号
  h.push('sp'); // 特別支援学級の児童（1＝在籍）。クラス分けでは人数の計算と自動の案づくりから外し、交流級を手で選ぶ
  h.push('spn'); // 特別支援学級の名前（校務システムの名簿の「組」の文字。例：ひまわり）
  h.push('memo'); // 備考（自由記述）。決定で来年度に写す
  h.push('sib'); // 兄弟（JSON の並び。CONFIG.normSibs の形）。決定で来年度に写す時は学年を1つ上げる
  return h;
}
// 配慮項目の列の見出しは、その時の項目名にする（中立のキー k1〜k10 をやめた。利用者の判断 2026-12）。
// アプリの中は k1〜k10 のまま扱い、シートとの読み書きの境目（sheet_・readNow_・ensureCols_・append_）でだけ付け替える。
// 見出し：k1 → 「学力」、k5_t → 「アレルギー_内容」、k3_i → 「問題行動_事案番号」。ほかの列（id8・sp・memo など）はそのまま
var ATTR_SUFFIX_ = { '_t': '_内容', '_i': '_事案番号' };
function isAttrsSheet_(name) { return /^attrs_\d{4}$/.test(name); }
function attrPhysOf_(labels, key) {
  var m = /^(k\d+)(_t|_i)?$/.exec(key);
  if (!m || !labels[m[1]]) return key;
  return labels[m[1]] + (m[2] ? ATTR_SUFFIX_[m[2]] : '');
}
function attrLabels_() { var a = settings_().attrs, o = {}; CONFIG.ATTRS.forEach(function (at) { o[at.k] = String(a[at.k] && a[at.k].label || at.label); }); return o; }
// 見出しの文字 → 中のキー。今の項目名を先に、次に改名の前の名前（attr_hist）、k1 などの古い見出し（控えから戻した表）もそのまま読む
function attrLogicMap_() {
  var map = {}, cur = attrLabels_(), hist = getSetting_('attr_hist', {});
  CONFIG.ATTRS.forEach(function (at) { (hist[at.k] || []).forEach(function (l) { ['', '_t', '_i'].forEach(function (sx) { map[attrPhysOf_(lab1_(at.k, l), at.k + sx)] = at.k + sx; }); }); });
  CONFIG.ATTRS.forEach(function (at) { ['', '_t', '_i'].forEach(function (sx) { map[attrPhysOf_(cur, at.k + sx)] = at.k + sx; }); });
  return map;
}
function lab1_(k, l) { var o = {}; o[k] = l; return o; }
function physHead_(name, head) { if (!isAttrsSheet_(name)) return head; var lb = attrLabels_(); return head.map(function (h) { return attrPhysOf_(lb, h); }); }
function logicHead_(name, cur) { if (!isAttrsSheet_(name)) return cur; var m = attrLogicMap_(); return cur.map(function (h) { return m.hasOwnProperty(h) ? m[h] : h; }); }
// 全年度の配慮項目の表の見出しを、今の項目名に書き直す（改名の時・setup の時）。mapBefore：書き直す前の見出し → 中のキー
function relabelAttrSheets_(mapBefore, dry) { // dry：書かずに、書き直す表の数だけ返す
  var lb = attrLabels_(), n = 0;
  db_().getSheets().forEach(function (sh) {
    if (!isAttrsSheet_(sh.getName()) || sh.getLastColumn() < 1) return;
    var cur = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
    var next = cur.map(function (h) { var k = mapBefore.hasOwnProperty(h) ? mapBefore[h] : h; return attrPhysOf_(lb, k); });
    if (next.join('\u0001') !== cur.join('\u0001')) { n++; if (dry) return; sh.getRange(1, 1, 1, next.length).setValues([next]); }
  });
  if (!dry) dirty_(); // 項目名が変わると、配慮項目の表の読み替えが全部変わる
  return n;
}
// シートに書く文字：= + - @ で始まると式として読まれるので、先頭に ' を付けて文字のまま残す
function plainText_(s, max) { s = String(s == null ? '' : s).slice(0, max || 200); return /^[=+\-@\t\r]/.test(s) ? "'" + s : s; }

var SS_ = null;
function db_() {
  if (SS_) return SS_;
  var id = PropertiesService.getScriptProperties().getProperty(DB_PROP);
  if (!id) throw userError_('データの置き場がありません。所有者が setup を実行してください');
  SS_ = SpreadsheetApp.openById(id);
  return SS_;
}
function sheet_(ss, name, head) {
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    if (head) { head = physHead_(name, head); sh.getRange(1, 1, 1, head.length).setValues([head]); }
    dirty_(name); dirty_('_sheets');
  }
  return sh;
}
// 表を読む：見出しの名前で列を引く。無い表は空
// 1回の呼び出しの間だけ、読んだ表を覚える（設定などを何度も読むのを省く）。何かを書いたら忘れ、ロックを取った時も忘れる（ロックの前に読んだ古い値で判断しない）
var READ_ = {}, SETMEM_ = {}, LOCKED_ = false;
function forget_() { READ_ = {}; SETMEM_ = {}; FRESHSET_ = null; }
// ===== 共有の覚え（CacheService） =====
// 一斉に開いた時に、全員がスプレッドシートを読み直さないよう、表の中身を1時間覚える。
// 版は表ごと（tv_表の名前）と全体（tv__all）。書いた表の版だけを進めるので、事案の書きかけを保存しても名簿の覚えは残る。
// 版は書き終えて（flush して）から進める：版を先に進めると、書き終わる前の中身が新しい版として覚えられてしまう。
// 覚えの見出し（tm_名前）＝{ v: 版, m: 分けた数 }、中身（tc_名前_版_番号）＝3万字ずつ（覚えの1つは100KB まで）。
// 設定の小さな値（利用者の一覧・端末など）と、シートの名前の一覧も同じ仕組みで覚える（tm_名前 ＝ { v: 版, d: 値 }）
var CTTL_ = 3600, VTTL_ = 21600, TCACHE_CHUNK_ = 30000, TCACHE_MAX_ = 30, PEND_ = {}, SIZES_ = {};
function cache_() { return CacheService.getScriptCache(); }
// 書いた：name の版を進める（省略＝全部）。鍵の内側では、鍵を離す前にまとめて進める
function dirty_(name) {
  forget_();
  PEND_[name || '_all'] = 1;
  if (!LOCKED_) publish_();
}
function publish_() {
  var names = Object.keys(PEND_);
  if (!names.length) return [];
  PEND_ = {};
  try { SpreadsheetApp.flush(); } catch (e) { /* 書き込みは済んでいる */ }
  var v = String(Date.now()) + Math.random().toString(36).slice(2, 6), put = {};
  names.forEach(function (n) { put['tv_' + n] = v; put['tm_' + n] = '-'; }); // 古い見出しも消す（版が覚えから落ちた時に、古い中身を使わないように）
  try { cache_().putAll(put, VTTL_); } catch (e) { /* 覚えが使えなくても書き込みは止めない */ }
  forget_();
  return names;
}
// 書いた人が、その場で覚えを作り直す（次に開く人がスプレッドシートを読まずに済む）。鍵を離した後に呼ぶ
function rewarm_(names) {
  try {
    forget_();
    var memos = names.filter(function (n) { return n === '_sheets' || n.indexOf('set:') === 0; });
    var tabs = names.filter(function (n) { return n !== '_all' && n !== 'log' && memos.indexOf(n) < 0; });
    load_(tabs.length <= 6 ? tabs : [], memos);
  } catch (e) { /* 作り直せなくても、次に読む人が作る */ }
}
function verOf_(got, name) { return (got['tv__all'] || '0') + '.' + (got['tv_' + name] || '0'); }
function revive_(js) { return JSON.parse(js, function (k, v) { return v && typeof v === 'object' && v.hasOwnProperty('$d') ? new Date(v.$d) : v; }); }
function pack_(o) { return JSON.stringify(o, function (k, v) { return this[k] instanceof Date ? { $d: this[k].getTime() } : v; }); }
// まとめて読む：表（tabs）と小さな値（memos）の版と見出しを1回、表の中身を1回で取り（getAll）、
// 覚えに無いものだけスプレッドシートから読んで覚える（putAll）。鍵の内側では何もしない（読む時に表から読む）
function load_(tabs, memos, force) {
  if (LOCKED_) return;
  var uq = function (a) { return a.filter(function (n, i) { return a.indexOf(n) === i; }); };
  tabs = uq(tabs || []).filter(function (n) { return n !== 'log' && (force || !READ_[n]); });
  memos = uq(memos || []).filter(function (n) { return force || !SETMEM_.hasOwnProperty(n); });
  if (!tabs.length && !memos.length) return;
  var c = null, got = {}, parts = {}, meta = {}, miss = [], put = {};
  try {
    c = cache_();
    var keys = ['tv__all']; tabs.concat(memos).forEach(function (n) { keys.push('tv_' + n, 'tm_' + n); });
    got = c.getAll(keys) || {};
    var need = [];
    tabs.forEach(function (n) {
      var m = force ? null : metaOf_(got, n);
      if (m && m.m > 0) { meta[n] = m; for (var i = 0; i < m.m; i++) need.push('tc_' + n + '_' + m.v + '_' + i); }
    });
    if (need.length) parts = c.getAll(need) || {};
  } catch (e) { c = null; got = {}; meta = {}; }
  tabs.forEach(function (n) {
    var m = meta[n];
    if (m) {
      var js = '';
      for (var i = 0; i < m.m; i++) { var p = parts['tc_' + n + '_' + m.v + '_' + i]; if (p == null) { js = null; break; } js += p; }
      if (js) { try { READ_[n] = tableOf_(n, revive_(js)); return; } catch (e) { /* 壊れていたら表から読む */ } }
    }
    miss.push(n);
  });
  miss.forEach(function (n) {
    var t = READ_[n] = readNow_(n); // 版を取った後に読むので、覚える中身はその版より新しい
    if (n === 'settings') FRESHSET_ = t; // 小さな値を作る時にも使える（版を取った後に読んだため）
    if (!c) return;
    var s2 = pack_({ head: t.head, rows: t.rows }), k = Math.ceil(s2.length / TCACHE_CHUNK_), v = verOf_(got, n);
    SIZES_[n] = s2.length;
    if (!k || k > TCACHE_MAX_) return; // 大きすぎて覚えられない（毎回表から読む）
    for (var j = 0; j < k; j++) put['tc_' + n + '_' + v + '_' + j] = s2.slice(j * TCACHE_CHUNK_, (j + 1) * TCACHE_CHUNK_);
    put['tm_' + n] = JSON.stringify({ v: v, m: k });
  });
  memos.forEach(function (n) {
    var m = c && !force ? metaOf_(got, n) : null;
    if (m) { SETMEM_[n] = m.d == null ? null : JSON.stringify(m.d); return; }
    var d = memoNow_(n), js = d == null ? null : JSON.stringify(d);
    SETMEM_[n] = js;
    if (c && (js == null || js.length < 30000)) put['tm_' + n] = JSON.stringify({ v: verOf_(got, n), d: d == null ? null : d });
  });
  if (c && Object.keys(put).length) { try { putChunks_(c, put); } catch (e) { /* 覚えられなくても読み出しは返す */ } }
  return put;
}
function metaOf_(got, n) {
  var js = got['tm_' + n], m = null;
  try { m = js && js !== '-' ? JSON.parse(js) : null; } catch (e) { m = null; }
  return m && m.v === verOf_(got, n) ? m : null;
}
function prefetch_(names) { load_(names, []); }
// 小さな値を、覚えが無い時に作る。設定は表から読み直す（覚えた設定の表は、版より古いことがあるため）
var FRESHSET_ = null;
function memoNow_(n) {
  if (n === '_sheets') return db_().getSheets().map(function (sh) { return sh.getName(); });
  if (n.indexOf('set:') === 0) { if (!FRESHSET_) FRESHSET_ = readNow_('settings'); return settingIn_(FRESHSET_, n.slice(4)); }
  return null;
}
// 呼び出しの初めに、使う表と小さな値を伝えておく。requireTeacher_ が利用者の確認に要る値と一緒に1回で読む
var WANT_ = { t: [], m: [] };
function want_(tabs, memos) { WANT_ = { t: tabs || [], m: memos || [] }; }
// putAll は1回に送る量を抑える（大きな表が続いても1回で溢れないように）。見出し（tm_）は中身の後に置く
function putChunks_(c, put) {
  var keys = Object.keys(put).sort(function (a, b) { return (a.indexOf('tm_') === 0) - (b.indexOf('tm_') === 0); }), batch = {}, size = 0, n = 0;
  keys.forEach(function (k) {
    if (size && (size + put[k].length > 300000 || n >= 8)) { c.putAll(batch, CTTL_); batch = {}; size = 0; n = 0; }
    batch[k] = put[k]; size += put[k].length; n++;
  });
  if (size) c.putAll(batch, CTTL_);
}
function tableOf_(name, o) {
  var t = { name: name, head: o.head, rows: o.rows };
  Object.defineProperty(t, 'sh', { get: function () { return db_().getSheetByName(name); }, enumerable: true }); // 書く時だけシートを開く
  return t;
}
function read_(name) {
  if (READ_[name]) return READ_[name];
  if (LOCKED_ || name === 'log') return (READ_[name] = readNow_(name)); // 鍵の内側（書き込みの処理）と記録の表は、いつも表から読む
  prefetch_([name]);
  return READ_[name] || (READ_[name] = readNow_(name));
}
// 管理者がスプレッドシートを直接書き換えた時に、スクリプトエディタから実行する（覚えを全部捨てる）
function forgetCache() { editorOnly_(); dirty_(); return 'ok'; }
// 事案の表は、関係図と報告書の列（本文）を読まない。本文は大きく、件数とともに増える（覚えに入らなくなり、学年を開くたびに表から読むことになる）。
// 本文が要る所（事案を1件開く・本文の検索・消す時の掃除）だけ full で読む。見出しは全部の列のまま（列の位置で書き戻すため）
var BODY_COLS_ = { incidents: { diagram: 1, report: 1 } };
function readNow_(name, full) {
  var sh = db_().getSheetByName(name);
  if (!sh) return { name: name, sh: null, head: [], rows: [] };
  var v = !full && BODY_COLS_[name] ? liteValues_(sh, BODY_COLS_[name]) : sh.getDataRange().getValues();
  if (!v.length) return { name: name, sh: sh, head: [], rows: [] };
  var head = logicHead_(name, v[0].map(String)), rows = []; // 配慮項目の表は、項目名の見出しを中のキー（k1 など）に読み替える
  for (var r = 1; r < v.length; r++) {
    var o = { _r: r + 1 };
    for (var c = 0; c < head.length; c++) o[head[c]] = v[r][c];
    rows.push(o);
  }
  return { name: name, sh: sh, head: head, rows: rows };
}
// 本文の列を除いて読む：見出しを読み、本文でない列の続きごとに読む（本文の列の欄は空のまま）
function liteValues_(sh, skip) {
  var nr = sh.getLastRow(), nc = sh.getLastColumn();
  if (!nr || !nc) return [];
  var head = sh.getRange(1, 1, 1, nc).getValues()[0].map(String), v = [];
  for (var r = 0; r < nr; r++) v.push(r ? new Array(nc) : head.slice()); // 見出しは本文の列も残す
  for (var c = 0; c < nc;) {
    if (skip[head[c]]) { c++; continue; }
    var c1 = c; while (c1 < nc && !skip[head[c1]]) c1++;
    var part = sh.getRange(1, c + 1, nr, c1 - c).getValues();
    for (var r2 = 0; r2 < nr; r2++) for (var k = c; k < c1; k++) v[r2][k] = part[r2][k - c];
    c = c1;
  }
  return v;
}
// 項目を足した時、既存のシートの見出しに無い列を右端に足す（古いシートでも書けるように）
function ensureCols_(name, head) {
  var sh = sheet_(db_(), name, head);
  var w = Math.max(1, sh.getLastColumn()), cur = logicHead_(name, sh.getRange(1, 1, 1, w).getValues()[0].map(String));
  var miss = head.filter(function (h) { return cur.indexOf(h) < 0; });
  if (miss.length) { sh.getRange(1, cur[0] ? w + 1 : 1, 1, miss.length).setValues([physHead_(name, miss)]); dirty_(name); }
  return sh;
}
function rowOf_(head, o) { return head.map(function (h) { return o[h] === undefined ? '' : o[h]; }); }
// 児童IDの列（と生年月日）は「書式なしテキスト」にしてから書く。スプレッドシートは数字だけの文字を数値に変え、先頭の0を落とす（0012 → 12）。
// 落ちると次の取り込みで別の児童として二重に足される。書く列ごとに書式を当てる（古い表にも効く）
var TEXT_COLS_ = { id8: 1, a: 1, b: 1, birth: 1, when: 1, done_at: 1, rid: 1, gid: 1 };
function textCols_(sh, cols, r0, n) {
  cols.forEach(function (c, i) { if (TEXT_COLS_[c]) sh.getRange(r0, i + 1, n, 1).setNumberFormat('@'); });
}
function append_(name, head, objs) {
  if (!objs.length) return;
  var sh = sheet_(db_(), name, head);
  var cur = logicHead_(name, sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0].map(String));
  if (!cur[0]) cur = head;
  textCols_(sh, cur, sh.getLastRow() + 1, objs.length);
  sh.getRange(sh.getLastRow() + 1, 1, objs.length, cur.length).setValues(objs.map(function (o) { return rowOf_(cur, o); }));
  dirty_(name);
}
// 書き戻しは変えた行の変えた列だけ（同時に別の行を直している人を上書きしない）
function writeCell_(t, row, col, value) {
  var c = t.head.indexOf(col);
  if (c < 0) throw new Error('列がありません：' + col);
  if (TEXT_COLS_[col]) t.sh.getRange(row._r, c + 1).setNumberFormat('@');
  t.sh.getRange(row._r, c + 1).setValue(value);
  dirty_(t.name);
}
function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw userError_('ほかの人が保存中です。少し待ってからもう一度');
  forget_(); LOCKED_ = true;
  var ok = false, names = [];
  try { var r = fn(); ok = true; return r; }
  finally { LOCKED_ = false; try { names = publish_(); } finally { lock.releaseLock(); } if (ok) rewarm_(names); } // 版を進めてから鍵を離す。書いた表の覚えは鍵を離してから作り直す
}
// 記録は appendRow で足す（シートの末尾への追加は1回で行われるので、一斉に書いても行を上書きし合わず、鍵も要らない）
function log_(by, action, n) {
  var sh = sheet_(db_(), 'log', TABLES_[5].head);
  sh.appendRow([new Date(), by, action, n == null ? '' : n]);
}

// 処理の時間を、操作ごとに数・合計・最大で数える（6時間。管理者の「記録」で見る）。数えるのに失敗しても処理は止めない。
// 同時に書くと読んで足して書く間に他の人の分が消えるので、8つの置き場に散らして書き、見る時に足し合わせる
var PERF_N_ = 8;
function perf_(name, ms) {
  try {
    var c = cache_(), k = 'perf_' + Math.floor(Math.random() * PERF_N_), m = JSON.parse(c.get(k) || '{}'), e = m[name] = m[name] || [0, 0, 0];
    e[0]++; e[1] += ms; if (ms > e[2]) e[2] = ms;
    if (!m._since) m._since = new Date().toISOString();
    c.put(k, JSON.stringify(m), 21600);
  } catch (e2) { /* 数えられなくてもよい */ }
}
function perfAll_() {
  var keys = [], out = {}, got = {};
  for (var i = 0; i < PERF_N_; i++) keys.push('perf_' + i);
  try { got = cache_().getAll(keys) || {}; } catch (e) { return {}; }
  keys.forEach(function (k) {
    var m; try { m = JSON.parse(got[k] || '{}'); } catch (e) { return; }
    Object.keys(m).forEach(function (n) {
      if (n === '_since') { if (!out._since || m._since < out._since) out._since = m._since; return; }
      var a = out[n] = out[n] || [0, 0, 0], b = m[n]; a[0] += b[0]; a[1] += b[1]; if (b[2] > a[2]) a[2] = b[2];
    });
  });
  return out;
}
var apiPerf_ = api_('apiPerf', function () { requireAdmin_(); return perfAll_(); });
// 設定の小さな値（利用者の一覧・端末・受付・先生ごとの表示・組の数）は、1つずつ版を持って覚える。
// 問い合わせのたびに使うので、案・書きかけを含む大きな設定の表を読まずに済むように
function smallSetting_(key) { return /^(app|devices|devwin|view_.+|ncls_.+)$/.test(key); }
function getSetting_(key, def) {
  if (LOCKED_ || !smallSetting_(key)) return getSettingNow_(key, def);
  var n = 'set:' + key;
  if (!SETMEM_.hasOwnProperty(n)) load_([], [n]);
  var js = SETMEM_[n];
  if (js == null) return def;
  try { return JSON.parse(js); } catch (e) { return def; }
}
function settingIn_(t, key) {
  for (var i = 0; i < t.rows.length; i++) if (t.rows[i].key === key) { try { return JSON.parse(t.rows[i].json); } catch (e) { return undefined; } }
  return undefined;
}
function getSettingNow_(key, def) { var v = settingIn_(read_('settings'), key); return v === undefined ? def : v; }
function setSetting_(key, value) {
  if (value === null) removeRows_('settings', function (r) { return r.key === key; }); // 空にする時は行ごと消す（行が増え続けない）
  else {
    var t = read_('settings'), hit = null;
    for (var i = 0; i < t.rows.length; i++) if (t.rows[i].key === key) { hit = t.rows[i]; break; }
    if (hit) writeCell_(t, hit, 'json', JSON.stringify(value));
    else append_('settings', TABLES_[0].head, [{ key: key, json: JSON.stringify(value) }]);
  }
  if (smallSetting_(key)) dirty_('set:' + key);
}

// ===== 名簿・配慮項目の読み出し =====
function rosterRows_(fy) {
  return read_('roster_' + fy).rows.filter(function (r) { return String(r.id8); }).map(function (r) {
    return { id: String(r.id8), name: String(r.name), kana: String(r.kana || ''), male: String(r.sex) === '男',
      grade: +r.grade, cls: (+r['class']) - 1, no: +r.no, addr: String(r.addr || ''), area: String(r.area || ''), birth: dateText_(r.birth), mail: CONFIG.kidMail(r.mail) };
  });
}
// 生年月日：シートが日付として読んだ時も 2018/4/2 の形の文字にそろえる
function dateText_(v) { if (v instanceof Date) return v.getFullYear() + '/' + (v.getMonth() + 1) + '/' + v.getDate(); return String(v || ''); }
function attrsMap_(fy) {
  var m = {};
  read_('attrs_' + fy).rows.forEach(function (r) {
    var a = {};
    CONFIG.ATTRS.forEach(function (at) {
      a[at.k] = +r[at.k] || 0;
      if ((at.side || at.ctx) && r[at.k + '_t']) a[at.k + '_t'] = String(r[at.k + '_t']);
      if (at.ctx && r[at.k + '_i']) a[at.k + '_i'] = String(r[at.k + '_i']).split(',').filter(Boolean).map(Number);
    });
    if (+r.sp) a.sp = 1;
    if (r.spn) a.spn = String(r.spn);
    if (r.memo) a.memo = String(r.memo);
    if (r.sib) { var sb = CONFIG.normSibs(String(r.sib)); if (sb.length) a.sib = sb; }
    m[String(r.id8)] = a;
  });
  return m;
}
function decisionOf_(fy, grade) {
  var t = read_('decisions'), hit = null;
  t.rows.forEach(function (r) { if (+r.fy === fy && +r.grade === grade && !r.undone) hit = r; });
  return hit;
}

// ===== 画面から呼ぶ関数（platform/gas.js と同じ名前と形） =====
// 画面は呼び出しの最後に端末の情報 { __dev: { t: 合い言葉, os, mobile, touch, screen } } を添える（端末の登録）。ここで外して DEV_ に置く
var DEV_ = null, DEV_NEW_ = '';
function api_(name, fn) {
  return function () {
    var args = Array.prototype.slice.call(arguments);
    var last = args[args.length - 1];
    DEV_ = last && typeof last === 'object' && last.__dev ? args.pop().__dev : null; DEV_NEW_ = ''; DEVICE_CHECKED_ = ''; var dv0 = DEV_;
    resetCall_();
    var t0 = Date.now();
    try { var v = fn.apply(null, args); publish_(); var ms = Date.now() - t0; if (!(dv0 && dv0.probe)) perf_(name, ms); /* 負荷の試験の呼び出しは数えない */ return JSON.stringify({ ok: true, build: SERVER_BUILD, v: v, dev: DEV_NEW_ || undefined, ms: ms, ph: PH_ || undefined }); } // ms：サーバーでかかった時間（遅い時の手がかり）
    catch (e) {
      var m = String(e && e.message || e), dev = m.indexOf('USER:DEVICE:') === 0;
      return JSON.stringify({ ok: false, build: SERVER_BUILD, user: m.indexOf('USER:') === 0, device: dev, err: m.replace(/^USER:(DEVICE:)?/, ''), dev: DEV_NEW_ || undefined }); // 登録の後で失敗しても、合い言葉は端末に渡す
    }
  };
}

// fy：見る年度（省略は今年度）。今年度は新1年〜6年、ほかの年度は1〜6年。決定の印は今年度だけ
var apiListGrades_ = api_('apiListGrades', function (fy0) { requireTeacher_(); return listGrades_(fy0); });
function listGrades_(fy0) {
  var FY = CONFIG.fiscalYear(), fy = +fy0 || FY, by = {};
  rosterRows_(fy).forEach(function (r) {
    var g = by[r.grade] = by[r.grade] || { grade: r.grade, count: 0, classes: 0, decided: false };
    g.count++; if (r.cls + 1 > g.classes) g.classes = r.cls + 1;
  });
  Object.keys(by).forEach(function (g) { by[g].decided = fy === FY && !!decisionOf_(fy, +g); by[g].classes = Math.max(by[g].classes, +getSetting_('ncls_' + fy + '_' + g, 0) || 0); });
  var out = [];
  CONFIG.GRADES.forEach(function (g) { if (g === 0 && fy !== FY) return; out.push(by[g] || { grade: g, count: 0, classes: 0, decided: false }); });
  return out;
}
// メニューを開く時の3つ（学年の一覧・設定・年度の一覧）を1回で返す（問い合わせの数を減らす）。確認と覚えの読み出しも1回
var apiMenu_ = api_('apiMenu', function (fy0) {
  var FY = CONFIG.fiscalYear(), fy = +fy0 || FY;
  want_(['roster_' + fy, 'decisions', 'reserve'], ['_sheets'].concat(CONFIG.GRADES.map(function (g) { return 'set:ncls_' + fy + '_' + g; })));
  var email = requireTeacher_();
  return { grades: listGrades_(fy0 || 0), settings: settingsOf_(email), years: rosterYears_(), reserve: reserveSum_() };
});
// メニューで選べる年度：名簿のある年度と、今年度・来年度
var apiRosterYears_ = api_('apiRosterYears', function () { requireTeacher_(); return rosterYears_(); });
function rosterYears_() {
  var FY = CONFIG.fiscalYear(), set = {}; set[FY] = 1; set[FY + 1] = 1;
  rosterSheets_().forEach(function (fy) { set[fy] = 1; });
  return Object.keys(set).map(Number).sort();
}

var apiBoot_ = api_('apiBoot', function (grade) {
  bootWant_(+grade);
  readLog_('boot', +grade);
  requireTeacher_();
  ph_('load');
  grade = +grade;
  if (!(grade >= -1 && grade <= 12)) throw userError_('学年が違います'); // 新1年（0）〜過去の年度の卒業した学年まで
  var FY = CONFIG.fiscalYear(), entry = FY - grade + 1, years = [], kids = {}, idset = {};
  for (var fy = Math.min(entry, FY); fy <= FY + 1; fy++) { // 新1年（grade 0）は今年度の0学年から
    var gy = fy - entry + 1, am = attrsMap_(fy);
    var rows = rosterRows_(fy).filter(function (r) { return r.grade === gy; });
    if (!rows.length) continue;
    years.push({ fy: fy, grade: gy, rows: rows.map(function (r) {
      kids[r.id] = { id: r.id, name: r.name, kana: r.kana, male: r.male, area: r.area, addr: r.addr, birth: r.birth, mail: r.mail || (kids[r.id] || {}).mail || '' }; // メールは年度で変わらないので、その年度の行に無ければ前の年度のもの
      idset[r.id] = 1;
      return { id: r.id, cls: r.cls, no: r.no, a: am[r.id] || emptyAttrs_() };
    }) });
  }
  // 家庭数に数える児童（全校の兄弟をつないだ、いちばん下の児童）の印
  years.forEach(function (y) { if (!(y.grade >= 1 && y.grade <= 6)) return; var rep = CONFIG.families(schoolList_(y.fy)).rep; y.rows.forEach(function (r) { r.fam = rep[r.id] ? 1 : 0; }); });
  // 兄弟の学年：結び付いた兄弟の児童は、今年度の名簿の学年を使う（年度が替われば自動で上がる）。名前も名簿のものに
  var nowG = {}; rosterRows_(FY).forEach(function (r) { nowG[r.id] = r; });
  years.forEach(function (y) { y.rows.forEach(function (r) { (r.a.sib || []).forEach(function (s) { var k = s.id && nowG[s.id]; if (k) { s.g = k.grade + (y.fy - FY); s.n = String(k.name).replace(/[<>&"'`]/g, '').slice(0, 20); } }); }); });
  ph_('kids');
  var incs = incidents_(idset);
  ph_('inc');
  var dec = decisionOf_(FY, grade), ncls = {};
  years.forEach(function (y) { ncls[y.fy] = +getSetting_('ncls_' + y.fy + '_' + y.grade, 0) || 0; }); // 名簿の帯で決めた組の数（空の組を作れる）
  var out = {
    fy: FY, grade: grade, years: years, kids: kids, incidents: incs, ncls: ncls,
    pairs: pairs_(FY, grade),
    carry: carry_(FY, grade, idset),
    transfers: transfers_(FY, grade),
    plans: getSetting_('plans_' + FY + '_' + grade, { ver: 0, plans: [] }),
    scores: scoresOf_(years),
    pairsVer: (getSetting_('pairsver_' + FY + '_' + grade, { ver: 0 }).ver) || 0,
    decision: dec ? { plan: String(dec.plan), at: String(dec.at), names: namesOf_(dec, FY, grade), named: !!String(dec.names || '') } : null
  };
  ph_('rest');
  return out;
});
// 学年を開く時に読む表と値（requireTeacher_ が1回で読む）
function bootWant_(grade) {
  var FY = CONFIG.fiscalYear(), entry = FY - grade + 1, t = ['settings', 'incidents', 'incident_kids', 'decisions', 'pairs_' + FY + '_' + grade, 'pairs_carry', 'transfers'], m = [];
  if (!(grade >= -1 && grade <= 12)) return;
  for (var fy = Math.min(entry, FY); fy <= FY + 1; fy++) { t.push('roster_' + fy, 'attrs_' + fy); m.push('set:ncls_' + fy + '_' + (fy - entry + 1)); }
  want_(t, m);
}
function transfers_(fy, grade) {
  return read_('transfers').rows.filter(function (r) { return +r.fy === fy && +r.grade === grade && String(r.id8); }).map(function (r) {
    return { id: String(r.id8), name: String(r.name), kana: String(r.kana), male: String(r.sex) === '男' };
  });
}
// 転入生を足す：児童IDが分からなければ仮のID（T＋数字）。名簿の児童IDと重なれば断る
var apiAddTransfer_ = api_('apiAddTransfer', function (grade, x) {
  var by = requireTeacher_();
  grade = +grade;
  var FY = CONFIG.fiscalYear();
  var name = String(x && x.name || '').trim(), kana = String(x && x.kana || '').trim(), id = String(x && x.id || '').trim();
  if (!name) throw userError_('名前を入れてください');
  if (id && !CONFIG.isKidId(id)) throw userError_('児童IDは英数字20文字までです（分からなければ空のまま）');
  return withLock_(function () {
    if (decisionOf_(FY, grade)) throw userError_('決定済みです。決定を取り消してから足してください');
    var used = {};
    rosterRows_(FY).concat(rosterRows_(FY + 1)).forEach(function (r) { used[r.id] = 1; });
    read_('transfers').rows.concat(read_('reserve').rows).forEach(function (r) { used[String(r.id8)] = 1; });
    if (id && used[id]) throw userError_('その児童IDはもう使われています');
    if (!id) { var n = 1; while (used['T' + FY + ('00' + n).slice(-3)]) n++; id = 'T' + FY + ('00' + n).slice(-3); }
    append_('transfers', TABLES_[6].head, [{ fy: FY, grade: grade, id8: id, name: plainText_(name), kana: plainText_(kana), sex: x.male ? '男' : '女', by: by, at: new Date().toISOString() }]);
    return { id: id };
  });
});
var apiRemoveTransfer_ = api_('apiRemoveTransfer', function (grade, id) {
  requireTeacher_();
  grade = +grade;
  var FY = CONFIG.fiscalYear();
  return withLock_(function () {
    if (decisionOf_(FY, grade)) throw userError_('決定済みです。決定を取り消してから消してください');
    removeRows_('transfers', function (r) { return +r.fy === FY && +r.grade === grade && String(r.id8) === String(id); });
    return { ok: true };
  });
});
function emptyAttrs_() { var a = {}; CONFIG.ATTRS.forEach(function (at) { a[at.k] = 0; }); return a; }

function pairs_(fy, grade) {
  return read_('pairs_' + fy + '_' + grade).rows.filter(function (r) { return String(r.type); }).map(function (r) {
    var p = pairExtra_(r, { t: String(r.type), a: String(r.a) });
    if (p.t === 'fix') p.k = (+r.k) - 1; else p.b = String(r.b);
    return p;
  });
}
var PAIR_HEAD = ['type', 'a', 'b', 'k', 'memo', 'by', 'at', 'tags', 'incs', 'since', 'lv'];
// つける・離すの添え物：memo＝経緯、tags＝定型の理由（「、」区切り）、incs＝添えた事案の番号（「,」区切り）、since＝何年生の時から、lv＝1 なら離したい・つけたい（空は離す・つける）
function pairExtra_(r, p) {
  p.memo = String(r.memo || '');
  p.tags = String(r.tags || '').split('、').filter(Boolean);
  p.incs = String(r.incs || '').split(',').filter(Boolean).map(Number);
  if (+r.since) p.since = +r.since;
  if ((+r.lv | 0) > 0 && p.t !== 'fix') p.lv = 1;
  return p;
}
function pairCells_(p, grade) {
  return { memo: plainText_(String(p.memo || ''), 1000), tags: (p.tags || []).map(String).join('、').slice(0, 200), incs: (p.incs || []).map(Number).filter(function (n) { return n > 0; }).join(','), since: +p.since || grade, lv: p.t !== 'fix' && (+p.lv | 0) > 0 ? 1 : '' };
}
// 前年度に決定した時に持ち越した組のうち、2人とも今この学年にいて、まだ採用していないもの
function carry_(FY, grade, idset) {
  var key = function (p) { return p.t + ':' + [p.a, p.b].sort().join('-'); }, have = {};
  pairs_(FY, grade).forEach(function (p) { have[key(p)] = 1; });
  return read_('pairs_carry').rows.filter(function (r) { return +r.fy === FY - 1 && idset[String(r.a)] && idset[String(r.b)]; })
    .map(function (r) { return pairExtra_(r, { t: String(r.type), a: String(r.a), b: String(r.b) }); })
    .filter(function (p) { return !have[key(p)] && !p.lv; });
}

// つける・離す・組に固定を、学年ごとにまとめて置き換える
// 版つき（案と同じ）：読み込んだ時の版と違えば、ほかの先生が先に保存したので上書きしない
var apiSavePairs_ = api_('apiSavePairs', function (grade, pairs, baseVer) {
  var by = requireTeacher_();
  grade = +grade;
  var FY = CONFIG.fiscalYear(), name = 'pairs_' + FY + '_' + grade, vkey = 'pairsver_' + FY + '_' + grade;
  return withLock_(function () {
    if (decisionOf_(FY, grade)) throw userError_('クラス替えを決定したので直せません'); // 決定と同時に保存しても、決定の後は書かない
    var cur = getSetting_(vkey, { ver: 0 });
    if (baseVer != null && (+baseVer || 0) !== (+cur.ver || 0)) return { conflict: true, ver: cur.ver, by: cur.by || '' };
    setSetting_(vkey, { ver: (+cur.ver || 0) + 1, by: by });
    sheet_(db_(), name, PAIR_HEAD); ensureCols_(name, PAIR_HEAD);
    removeRows_(name, function (r) { return r._r > 1; });
    append_(name, PAIR_HEAD, (pairs || []).map(function (p) {
      return Object.assign({ type: p.t, a: String(p.a), b: p.t === 'fix' ? '' : String(p.b), k: p.t === 'fix' ? (+p.k) + 1 : '', by: by, at: new Date().toISOString() }, pairCells_(p, grade));
    }));
    return { n: (pairs || []).length, ver: (+cur.ver || 0) + 1 };
  });
});

// 名簿を入れる：同じ児童IDは上書き（配慮項目の値は残す）、新しいIDは足す。貼った中にいない児童は知らせるだけ（消さない）
// opt.dry：書かずに差分だけ返す（取り込む前の確認）。書く時は直前にデータの控えを取る
var apiImportRoster_ = api_('apiImportRoster', function (fy, grade, rows, opt) {
  var by = requireTeacher_();
  fy = +fy; grade = +grade; opt = opt || {};
  var FY = CONFIG.fiscalYear();
  if (fy !== FY && fy !== FY + 1) throw userError_('今年度か来年度の名簿だけ入れられます');
  if (!rows || !rows.length) throw userError_('児童がいません');
  if (grade < 0 || grade > 6) throw userError_('学年が違います');
  if (opt.dry) return importDiff_(fy, grade, rows);
  var bkErr = tryBackup_('名簿の取り込みの前');
  return withLock_(function () {
    var name = 'roster_' + fy;
    ensureCols_(name, ROSTER_HEAD); // 住所の列が無い古い名簿にも足す
    ensureCols_('attrs_' + fy, attrsHead_());
    var t = read_(name), byId = {}, added = [], updated = 0, classes = {}, ids = {};
    t.rows.forEach(function (r) { byId[String(r.id8)] = r; });
    // 新1年は児童IDが無くてよい（仮のIDを振る）。8桁の番号で貼り直した時は、仮のIDの児童と名前で照らして付け替える
    var relinked = relinkTempIds_(fy, grade, rows, t);
    if (relinked) { t = read_(name); byId = {}; t.rows.forEach(function (r) { byId[String(r.id8)] = r; }); }
    var nextTemp = tempIdSeq_(fy);
    rows.forEach(function (x) {
      if (!String(x.id || '') && (grade === 0 || opt.temp)) x.id = 'N' + fy + ('00' + (nextTemp++)).slice(-3); // 新1年と、名簿の画面の転入（児童IDが分からない時）は仮の番号
      var id = String(x.id);
      if (!CONFIG.isKidId(id)) throw userError_(grade === 0 ? '児童IDは英数字20文字までか、空のままにしてください' : '児童IDが読めない行があります（英数字20文字まで）');
      classes[+x.cls] = 1; ids[id] = 1;
      var o = { id8: id, name: plainText_(x.name, 40), kana: plainText_(x.kana || '', 60), sex: x.male ? '男' : (x.sex || '女'), grade: grade, 'class': (+x.cls) + 1, no: +x.no,
        addr: plainText_(String(x.addr || ''), 200), area: plainText_(String(x.area || ''), 40), birth: plainText_(String(x.birth || ''), 20) };
      var r = byId[id];
      // 住所は、貼った表に住所があった時だけ書き換える（住所の無い名簿を貼り直しても消さない）
      if (r) { ['name', 'kana', 'sex', 'grade', 'class', 'no'].concat(x.addr ? ['addr', 'area'] : []).concat(x.birth ? ['birth'] : []).forEach(function (c) { if (String(r[c]) !== String(o[c])) writeCell_(t, r, c, o[c]); }); updated++; }
      else added.push(o);
    });
    append_(name, ROSTER_HEAD, added);
    // メール：メールの列から読んだ物は書き換え、児童IDの8桁から作った物（mailAuto）は空いている児童にだけ入れる
    var ml = {}; rows.forEach(function (x) { var m = CONFIG.kidMail(x.mail); if (m) ml[String(x.id)] = { m: m, fill: !!x.mailAuto }; });
    var mailDup = setMails_(ml, true).dup;
    t = read_(name);
    // 兄弟（校務システムの「学年-組-番号 名前」）：続柄が分からない（'?'）兄弟は、今年度の名簿の同じ学年・組・番号の児童の性別で決める。配慮項目の表の sib に書く
    var sibRows = rows.filter(function (x) { return x.sib && x.sib.length; });
    if (sibRows.length) {
      var at0 = {}, FY0 = CONFIG.fiscalYear();
      var id0 = {};
      rosterRows_(FY0).forEach(function (r) { var k = r.grade + '-' + (r.cls + 1) + '-' + r.no; at0[k] = r.male ? '男' : '女'; id0[k] = r.id; });
      var atS = read_('attrs_' + fy), arS = {}, newS = [];
      atS.rows.forEach(function (r) { arS[String(r.id8)] = r; });
      sibRows.forEach(function (x) {
        var r0 = arS[String(x.id)], tw = {}; // 双子の上下は貼る表に載っていないので、名簿にある続柄を残す
        CONFIG.normSibs(String(r0 && r0.sib || '')).forEach(function (s) { if (s.id && s.g === grade) tw[s.id] = s.r; });
        var list = CONFIG.normSibs(x.sib.map(function (s) {
          var r = s.r, sid = s.id || id0[s.g + '-' + s.cls + '-' + s.no] || '';
          if (r === '?') { var sx = at0[s.g + '-' + s.cls + '-' + s.no], older = +s.g >= grade; r = sx === '女' ? (older ? '姉' : '妹') : (older ? '兄' : '弟'); } // 分からなければ兄・弟（画面で直せる）
          if (+s.g === grade && tw[sid]) r = CONFIG.sibRel(/[兄姉]/.test(tw[sid]), /[兄弟]/.test(r));
          return { r: r, g: s.g, n: s.n, id: sid }; // 兄弟の児童に結び付ける（学年は名簿から読む）
        }));
        // 貼る表に載っていない双子（名簿で登録した分）は残す
        CONFIG.normSibs(String(r0 && r0.sib || '')).forEach(function (s) { if (tw[s.id] && !list.some(function (o) { return o.id === s.id; })) list.push(s); });
        var val = JSON.stringify(CONFIG.normSibs(list));
        if (r0) { if (String(r0.sib || '') !== val) writeCell_(atS, r0, 'sib', val); }
        else newS.push({ id8: String(x.id), sib: val });
      });
      append_('attrs_' + fy, attrsHead_(), newS);
    }
    // 特別支援学級の児童：配慮項目の表に「特別支援学級」の印と学級の名前を書く（組は交流級）
    var sps = rows.filter(function (x) { return x.sp; });
    if (sps.length) {
      var at = read_('attrs_' + fy), arow = {};
      at.rows.forEach(function (r) { arow[String(r.id8)] = r; });
      var newA = [];
      sps.forEach(function (x) {
        var id = String(x.id), spn = plainText_(String(x.sp).slice(0, 20), 20), r = arow[id];
        if (r) { if (+r.sp !== 1) writeCell_(at, r, 'sp', 1); if (String(r.spn || '') !== spn) writeCell_(at, r, 'spn', spn); }
        else newA.push({ id8: id, sp: 1, spn: spn });
      });
      append_('attrs_' + fy, attrsHead_(), newA);
    }
    var missing = t.rows.filter(function (r) { return +r.grade === grade && classes[(+r['class']) - 1] && !ids[String(r.id8)]; }).map(function (r) { return String(r.name); });
    log_(by, 'importRoster', rows.length);
    return { added: added.length, updated: updated, missing: missing, relinked: relinked, mailDup: mailDup, backupError: bkErr };
  });
});

// 仮のIDの次の番号（その年度の名簿にある N＋年度 の最大＋1）
function tempIdSeq_(fy) {
  var max = 0, pre = 'N' + fy;
  read_('roster_' + fy).rows.forEach(function (r) { var id = String(r.id8); if (id.indexOf(pre) === 0) max = Math.max(max, +id.slice(pre.length) || 0); });
  return max + 1;
}
function normName_(s) { return String(s || '').replace(/[\s　]/g, ''); }
// 8桁の番号の児童を、同じ学年の仮のIDの児童と名前（とよみ）で照らし、一意に合えば仮のIDを8桁に付け替える。付け替えた人数を返す
function relinkTempIds_(fy, grade, rows, t) {
  var temps = t.rows.filter(function (r) { return +r.grade === grade && CONFIG.isTempId(r.id8); });
  if (!temps.length) return 0;
  var have = {}; t.rows.forEach(function (r) { have[String(r.id8)] = 1; });
  var map = {};
  rows.forEach(function (x) {
    var id = String(x.id || '');
    if (!CONFIG.isKidId(id) || CONFIG.isTempId(id) || have[id]) return;
    var hit = temps.filter(function (r) { return normName_(r.name) === normName_(x.name) && (!x.kana || !r.kana || normName_(r.kana) === normName_(x.kana)); });
    if (hit.length === 1 && !map[String(hit[0].id8)]) map[String(hit[0].id8)] = id;
  });
  var n = Object.keys(map).length;
  if (n) replaceIds_(fy, map);
  return n;
}
// 児童IDを付け替える：その年度の名簿・配慮項目、持ち越し、事案との結び付き、転入生
function replaceIds_(fy, map) {
  var sw = function (name, cols) {
    var t = read_(name); if (!t.sh) return;
    t.rows.forEach(function (r) { cols.forEach(function (c) { var v = String(r[c]); if (map[v]) writeCell_(t, r, c, map[v]); }); });
  };
  // 決定の後の転入は今年度と来年度の両方の名簿にいるので、両方を付け替える（もう一方に本来の番号の児童がもういれば、そちらは触らない）
  var FY = CONFIG.fiscalYear();
  [fy].concat([FY, FY + 1].filter(function (y) { return y !== fy; })).forEach(function (y) {
    var ids = {}; read_('roster_' + y).rows.forEach(function (r) { ids[String(r.id8)] = 1; });
    if (y !== fy && Object.keys(map).some(function (k) { return ids[map[k]]; })) return;
    sw('roster_' + y, ['id8']); sw('attrs_' + y, ['id8']);
    // 兄弟の欄に入っている番号も
    var t = read_('attrs_' + y); if (!t.sh) return;
    t.rows.forEach(function (r) {
      if (!r.sib) return;
      var sb = CONFIG.normSibs(String(r.sib)), ch = false;
      sb.forEach(function (s) { if (s.id && map[s.id]) { s.id = map[s.id]; ch = true; } });
      if (ch) writeCell_(t, r, 'sib', JSON.stringify(sb));
    });
  });
  sw('pairs_carry', ['a', 'b']); sw('incident_kids', ['id8']); sw('reserve', ['id8']);
  var nt = Object.keys(notTwins_()), nt2 = nt.map(function (k) { var p = k.split(':'); return CONFIG.pairKey(map[p[0]] || p[0], map[p[1]] || p[1]); });
  if (nt.join() !== nt2.join()) setSetting_('nottwin', { p: nt2 });
}

// 名簿から外す：転出した児童（配慮項目・経緯は過年度の記録として残し、年度替わりで消す）と、誤って登録した児童（その年度の配慮項目も消す）。
// 直せる年度（決定前は今年度、決定後は来年度）だけ。外す前に控えを取る
var apiRemoveKids_ = api_('apiRemoveKids', function (fy, grade, ids, reason) {
  var by = reason === 'mistake' ? requireAdmin_() : requireTeacher_(); // 誤登録の削除（配慮項目も消える）は管理者だけ
  fy = +fy; grade = +grade; ids = (ids || []).map(String).filter(Boolean);
  if (!ids.length) throw userError_('外す児童を選んでください');
  var FY = CONFIG.fiscalYear(), cohort = grade - (fy - FY);
  var editable = decisionOf_(FY, cohort) ? FY + 1 : FY;
  if (fy !== editable) throw userError_('この年度の名簿は直せません');
  var set = {}; ids.forEach(function (id) { set[id] = 1; });
  var bkErr = tryBackup_('名簿から外す前');
  var n = withLock_(function () {
    if (reason !== 'mistake') { // 転出：出戻りに備えて転出児童の一覧に残す（同じ児童の古い行は置き換える）
      var keep = rosterRows_(fy).filter(function (r) { return r.grade === grade && set[r.id]; });
      removeRows_('left', function (r) { return set[String(r.id8)]; });
      ensureCols_('left', TABLES_[8].head); // 生年月日の列が無い古い表にも足す
      append_('left', TABLES_[8].head, keep.map(function (r) { return { fy: fy, grade: grade, id8: r.id, name: plainText_(r.name, 40), kana: plainText_(r.kana, 60), sex: r.male ? '男' : '女', cls: r.cls + 1, no: r.no, addr: plainText_(r.addr, 200), area: plainText_(r.area, 40), at: new Date().toISOString(), by: by, birth: plainText_(r.birth, 20), mail: r.mail }; }));
    }
    var k = removeRows_('roster_' + fy, function (r) { return +r.grade === grade && set[String(r.id8)]; });
    if (reason === 'mistake') removeRows_('attrs_' + fy, function (r) { return set[String(r.id8)]; });
    if (fy === FY) removeRows_('pairs_' + FY + '_' + cohort, function (r) { return set[String(r.a)] || set[String(r.b)]; });
    log_(by, reason === 'mistake' ? 'removeMistake' : 'removeLeave', k);
    return k;
  });
  return { n: n, backupError: bkErr };
});

// 転出児童：この学年（今の学年に直して）に当たる児童。転出した年度から学年を進めて数える
function leftOf_(fy, grade) {
  return read_('left').rows.filter(function (r) { return String(r.id8) && +r.grade + (fy - +r.fy) === grade; }).map(function (r) {
    return { id: String(r.id8), name: String(r.name), kana: String(r.kana), male: String(r.sex) === '男', leftFy: +r.fy, leftGrade: +r.grade, cls: +r.cls - 1, no: +r.no, at: String(r.at) };
  });
}
var apiLeftKids_ = api_('apiLeftKids', function (fy, grade) { requireTeacher_(); return leftOf_(+fy, +grade); });
// 出戻り：転出児童を、同じ児童IDで名簿に戻す（番号は組の最後）。戻す年度に配慮項目の行が無ければ、転出した年度の行を写す
var apiRestoreKid_ = api_('apiRestoreKid', function (fy, grade, id, cls) {
  var by = requireTeacher_();
  fy = +fy; grade = +grade; cls = +cls; id = String(id);
  if (!(cls >= 0 && cls < CONFIG.MAX_CLASSES)) throw userError_('組が違います');
  var FY = CONFIG.fiscalYear(), cohort = grade - (fy - FY);
  if (fy !== (decisionOf_(FY, cohort) ? FY + 1 : FY)) throw userError_('この年度の名簿は直せません');
  return withLock_(function () {
    var lr = read_('left').rows.filter(function (r) { return String(r.id8) === id; })[0];
    if (!lr) throw userError_('転出児童の一覧にいません');
    var name = 'roster_' + fy;
    ensureCols_(name, ROSTER_HEAD);
    var t = read_(name), max = 0, dup = false;
    t.rows.forEach(function (r) { if (String(r.id8) === id) dup = true; if (+r.grade === grade && +r['class'] === cls + 1 && +r.no > max) max = +r.no; });
    if (dup) throw userError_('すでに名簿にいます');
    append_(name, ROSTER_HEAD, [{ id8: id, name: String(lr.name), kana: String(lr.kana), sex: String(lr.sex), grade: grade, 'class': cls + 1, no: max + 1, addr: String(lr.addr || ''), area: String(lr.area || ''), birth: dateText_(lr.birth), mail: CONFIG.kidMail(lr.mail) }]);
    ensureCols_('attrs_' + fy, attrsHead_());
    var has = read_('attrs_' + fy).rows.some(function (r) { return String(r.id8) === id; });
    if (!has && +lr.fy !== fy) {
      var src = read_('attrs_' + (+lr.fy)).rows.filter(function (r) { return String(r.id8) === id; })[0];
      if (src) { var o = {}; attrsHead_().forEach(function (h) { if (src[h] !== undefined && src[h] !== '') o[h] = src[h]; }); o.id8 = id; append_('attrs_' + fy, attrsHead_(), [o]); }
    }
    // 決定の後に予約で転出した児童は、今年度の名簿からも外れている。今年度にも元の組・番号で戻す
    if (fy === FY + 1 && +lr.fy === FY && !read_('roster_' + FY).rows.some(function (r) { return String(r.id8) === id; })) {
      append_('roster_' + FY, ROSTER_HEAD, [{ id8: id, name: String(lr.name), kana: String(lr.kana), sex: String(lr.sex), grade: +lr.grade, 'class': +lr.cls, no: +lr.no, addr: String(lr.addr || ''), area: String(lr.area || ''), birth: dateText_(lr.birth), mail: CONFIG.kidMail(lr.mail) }]);
    }
    removeRows_('left', function (r) { return String(r.id8) === id; });
    log_(by, 'restoreKid', 1);
    return { cls: cls, no: max + 1 };
  });
});

// ===== 全校の家庭数 =====
// その年度の全校の児童（1〜6年）と兄弟の欄。来年度は、決定していない学年を今年度の名簿から1つ上げて足す（決定した学年だけでは兄弟がつながらない）
function schoolList_(fy) {
  var FY = CONFIG.fiscalYear(), am = attrsMap_(fy), have = {}, out = [];
  var push = function (r, grade, cls, no, a, sib) { out.push({ id: r.id, name: r.name, kana: r.kana, male: r.male, grade: grade, cls: cls, no: no, sp: a.sp ? 1 : 0, sib: sib }); };
  rosterRows_(fy).forEach(function (r) { have[r.id] = 1; if (r.grade >= 1 && r.grade <= 6) push(r, r.grade, r.cls, r.no, am[r.id] || {}, (am[r.id] || {}).sib || []); });
  if (fy === FY + 1) {
    var a0 = attrsMap_(FY);
    rosterRows_(FY).forEach(function (r) { if (r.grade > 5 || have[r.id] || decisionOf_(FY, r.grade)) return; var a = a0[r.id] || {}; push(r, r.grade + 1, -1, 0, a, CONFIG.nextSibs(a.sib || [])); });
  }
  return out;
}
// 学年ごとの組の数（名簿の児童の組と、名簿の帯で決めた組の数の多いほう）
function classCounts_(fy) {
  var nc = {};
  rosterRows_(fy).forEach(function (r) { nc[r.grade] = Math.max(nc[r.grade] || 0, r.cls + 1); });
  CONFIG.GRADES.forEach(function (g) { nc[g] = Math.max(nc[g] || 0, +getSetting_('ncls_' + fy + '_' + g, 0) || 0); });
  return nc;
}
// 全校の在籍と家庭数（今年度）。fam＝家庭数に数える児童、check＝兄弟の欄が名簿と結び付かない児童
var apiFamilies_ = api_('apiFamilies', function () {
  var FY = CONFIG.fiscalYear();
  want_(['roster_' + FY, 'attrs_' + FY, 'settings']);
  readLog_('families', 0);
  requireTeacher_();
  return familiesOut_();
});
// 双子でないと確かめた2人の印（設定の nottwin。児童IDの対だけを持つ）
function notTwins_() { var o = {}; ((getSetting_('nottwin', null) || {}).p || []).forEach(function (k) { o[k] = 1; }); return o; }
// twin＝双子かもしれない児童のまとまり（CONFIG.twinChecks）。住所は渡さない
function familiesOut_() {
  var FY = CONFIG.fiscalYear(), list = schoolList_(FY), F = CONFIG.families(list), ad = {};
  rosterRows_(FY).forEach(function (r) { ad[r.id] = r.addr; });
  return { fy: FY, nc: classCounts_(FY), check: F.check, twin: CONFIG.twinChecks(list.map(function (k) { return { id: k.id, name: k.name, grade: k.grade, cls: k.cls, no: k.no, addr: ad[k.id] }; }), F.root, notTwins_()),
    kids: list.map(function (k) { return { id: k.id, name: k.name, male: k.male, grade: k.grade, cls: k.cls, no: k.no, sp: k.sp, fam: F.rep[k.id] ? 1 : 0 }; }) };
}
// 双子の確認をまとめて残す。x：{ twins: [[上の児童ID, 下の児童ID]], not: [[双子でない児童ID…]] }
// 双子は、今年度と（もう来年度の名簿にいれば）来年度の、お互いの兄弟の欄に書く（転入の予約と同じく、決定の後の今年度も書く。家庭数は今年度の名簿で数えるため）
var apiTwinSave_ = api_('apiTwinSave', function (x) {
  var by = requireTeacher_(), FY = CONFIG.fiscalYear(), twins = (x && x.twins) || [], not = (x && x.not) || [];
  if (!twins.length && !not.length) throw userError_('確かめた児童がいません');
  return withLock_(function () {
    var at = {}; rosterRows_(FY).forEach(function (r) { if (r.grade >= 1 && r.grade <= 6) at[r.id] = r; });
    var group = function (l) { // 先に全部確かめる（途中で断って半分だけ書くことがないように）
      var k = (l || []).map(function (id) { return at[String(id)]; });
      if (k.length < 2 || k.some(function (r, i) { return !r || r.grade !== k[0].grade || k.indexOf(r) !== i; })) throw userError_('名簿が変わっています。画面を開き直してください');
      return k;
    };
    twins = twins.map(function (t) { return group(t).slice(0, 2); }); not = not.map(group);
    [FY, FY + 1].forEach(function (fy) {
      var here = {}; rosterRows_(fy).forEach(function (r) { here[r.id] = r; });
      twins.forEach(function (t) {
        var a = here[t[0].id], b = here[t[1].id]; if (!a || !b) return;
        addSibs_(fy, a.id, [{ r: CONFIG.sibRel(false, b.male), g: b.grade, n: b.name, id: b.id }], true);
        addSibs_(fy, b.id, [{ r: CONFIG.sibRel(true, a.male), g: a.grade, n: a.name, id: a.id }], true);
      });
    });
    if (not.length) {
      var o = notTwins_();
      not.forEach(function (l) { l.forEach(function (p, i) { l.slice(i + 1).forEach(function (q) { o[CONFIG.pairKey(p.id, q.id)] = 1; }); }); });
      setSetting_('nottwin', { p: Object.keys(o).filter(function (k) { return k.split(':').every(function (id) { return at[id]; }); }) }); // 名簿にいない児童の印は落とす
    }
    log_(by, 'twinSave', twins.length + not.length);
    return familiesOut_();
  });
});

// ===== 転出入の予約 =====
// 1日2回（5時台・20時台）のきっかけが、日時の来た予約を名簿に反映する。登録・取り消しは利用者なら誰でも（今の転入・転出と同じ）
function nowJst_() { return new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 16); }
function whenOf_(r) { return r.when instanceof Date ? new Date(r.when.getTime() + 9 * 3600000).toISOString().slice(0, 16) : String(r.when || ''); }
function reserveRow_(r) {
  var sib; try { sib = JSON.parse(String(r.sib || '[]')); } catch (e) { sib = []; }
  return { rid: String(r.rid), gid: String(r.gid), kind: String(r.kind), when: whenOf_(r), id: String(r.id8), grade: +r.grade, cls: (+r.cls || 0) - 1, name: String(r.name), kana: String(r.kana || ''), male: String(r.sex) === '男',
    birth: dateText_(r.birth), addr: String(r.addr || ''), sib: sib.map(String), by: String(r.by), status: String(r.status || ''), msg: String(r.msg || ''), doneAt: r.done_at instanceof Date ? r.done_at.toISOString() : String(r.done_at || '') };
}
function reserves_() { return read_('reserve').rows.filter(function (r) { return String(r.rid || ''); }).map(reserveRow_); }
// 予約の時刻から2時間たっても待ちのままなら、きっかけが動いていない
function isLate_(x) { return !x.status && x.when < new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 16); }
// メニューに出す分：待ちの人数・遅れ・できなかった予約と、14日以内に反映した予約
function reserveSum_() {
  var l = reserves_(), from = new Date(Date.now() - 14 * 86400000).toISOString();
  return { n: l.filter(function (x) { return !x.status; }).length, late: l.filter(isLate_).length, err: l.filter(function (x) { return x.status === 'err'; }).length,
    done: l.filter(function (x) { return x.status === 'done' && x.doneAt > from; }).map(function (x) { return { kind: x.kind, when: x.when, name: x.name, grade: x.grade, cls: x.cls, at: x.doneAt, msg: x.msg }; }) };
}
var apiReserveList_ = api_('apiReserveList', function () {
  var FY = CONFIG.fiscalYear();
  want_(['reserve', 'decisions', 'roster_' + FY, 'roster_' + (FY + 1), 'attrs_' + FY]);
  readLog_('reserveList', 0);
  requireTeacher_();
  var list = schoolList_(FY), F = CONFIG.families(list), dec = {}, nc = {};
  CONFIG.GRADES.forEach(function (g) { if (decisionOf_(FY, g)) dec[g] = 1; });
  nc[FY] = classCounts_(FY); nc[FY + 1] = classCounts_(FY + 1);
  return { fy: FY, now: nowJst_(), dec: dec, nc: nc, items: reserves_().map(function (x) { x.late = isLate_(x) ? 1 : 0; return x; }),
    kids: list.map(function (k) { return { id: k.id, name: k.name, kana: k.kana, grade: k.grade, cls: k.cls, no: k.no, root: F.root[k.id] }; }) };
});
// 予約を入れる・直す（gid があれば、その家庭の予約を置き換える）。x：{ gid, kind, day, slot, kids, sib }
var apiReserveSave_ = api_('apiReserveSave', function (x) {
  var by = requireTeacher_();
  x = x || {};
  var FY = CONFIG.fiscalYear(), slot = CONFIG.RESERVE_SLOTS[x.slot], day = String(x.day || ''), kind = x.kind === 'in' ? 'in' : x.kind === 'out' ? 'out' : '';
  if (!kind || !slot) throw userError_('予約の内容が違います');
  var dt = new Date(day + 'T00:00:00Z');
  if (!/^\d{4}-\d\d-\d\d$/.test(day) || isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== day) throw userError_('日付を入れてください');
  var when = day + 'T' + slot.h + ':00', wfy = CONFIG.fiscalYearOfIso(day);
  if (when <= nowJst_()) throw userError_('もう過ぎた日時です。すぐに反映する時は、名簿の「児童登録/削除」を使ってください');
  if (wfy > FY + 1) throw userError_('来年度の終わりまでの日付にしてください');
  var kids = x.kids || [];
  if (!kids.length || kids.length > 8) throw userError_('児童を1〜8人にしてください');
  var res = withLock_(function () {
    ensureCols_('reserve', TABLES_[9].head);
    var gid = String(x.gid || ''), all = reserves_(), mine = all.filter(function (r) { return r.gid === gid && r.status !== 'done'; }), rest = all.filter(function (r) { return !r.status && r.gid !== gid; });
    if (gid && !mine.length) throw userError_('この予約は、もう反映されたか取り消されています。開き直してください');
    var cur = {}; rosterRows_(FY + 1).concat(rosterRows_(FY)).forEach(function (r) { cur[r.id] = r; }); // 両方にいる児童は今年度の行
    var used = {}, made = new Date().toISOString(), rows = [], trs = [];
    Object.keys(cur).forEach(function (id) { used[id] = 1; });
    read_('transfers').rows.concat(read_('left').rows).forEach(function (r) { used[String(r.id8)] = 1; });
    all.forEach(function (r) { used[r.id] = 1; });
    if (!gid) gid = 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    var base = function (i) { return { rid: gid + '-' + (i + 1), gid: gid, kind: kind, when: when, by: by, made: made, status: '' }; };
    if (kind === 'out') {
      var seen = {};
      kids.forEach(function (k, i) {
        var r = cur[String(k.id)];
        if (!r) throw userError_('名簿にいない児童が入っています');
        if (seen[r.id]) return; seen[r.id] = 1;
        if (wfy > FY && cur[r.id].grade === 6 && rosterRows_(FY).some(function (q) { return q.id === r.id; })) throw userError_(r.name + ' は3月に卒業するので、4月以降の転出は予約できません');
        if (rest.some(function (q) { return q.kind === 'out' && q.id === r.id; })) throw userError_(r.name + ' は、もう転出の予約があります');
        rows.push(Object.assign(base(i), { id8: r.id, grade: r.grade, cls: r.cls + 1, name: plainText_(r.name, 40), kana: plainText_(r.kana, 60), sex: r.male ? '男' : '女' }));
      });
    } else {
      var sib = (x.sib || []).map(String).filter(function (id, i, a) { return cur[id] && a.indexOf(id) === i; }), nc = classCounts_(wfy);
      kids.forEach(function (k, i) {
        var name = String(k.name || '').trim(), grade = Math.floor(+k.grade), cls = Math.floor(+k.cls), cohort = grade - (wfy - FY), id = String(k.id || '');
        if (!name) throw userError_('名前を入れてください');
        if (!(grade >= 1 && grade <= 6)) throw userError_('学年を選んでください');
        var open = wfy > FY && !decisionOf_(FY, cohort); // 来年度の組がまだ無い
        if (open || !(cls >= 0)) cls = -1;
        if (cls >= 0 && cls >= (nc[grade] || 0)) throw userError_(grade + '年に' + (cls + 1) + '組はありません');
        if (rest.some(function (q) { return q.kind === 'in' && q.grade === grade && normName_(q.name) === normName_(name); })) throw userError_(name + ' は、もう転入の予約があります');
        // 児童IDは予約の時に決める（反映が途中で止まってやり直しても、二重に足さない）
        if (!mine.some(function (q) { return q.id === id; })) { var n = 1; while (used['T' + FY + ('00' + n).slice(-3)]) n++; id = 'T' + FY + ('00' + n).slice(-3); }
        used[id] = 1;
        rows.push(Object.assign(base(i), { id8: id, grade: grade, cls: cls + 1, name: plainText_(name, 40), kana: plainText_(String(k.kana || '').trim(), 60), sex: k.male ? '男' : '女', birth: plainText_(String(k.birth || '').trim(), 20), addr: plainText_(String(k.addr || '').trim(), 200), sib: JSON.stringify(sib) }));
        // 4月の転入で、クラス替えが決まっていない学年：クラス分けの転入予定に入れ、組を一緒に決める
        if (open && +day.slice(5, 7) === 4) trs.push({ fy: FY, grade: cohort, id8: id, name: plainText_(name, 40), kana: plainText_(String(k.kana || '').trim(), 60), sex: k.male ? '男' : '女', by: by, at: made });
      });
    }
    var keep = {}; rows.forEach(function (r) { keep[r.id8] = 1; });
    dropTransfers_(mine);
    removeRows_('reserve', function (r) { return String(r.gid) === gid && String(r.status) !== 'done'; });
    append_('reserve', TABLES_[9].head, rows);
    append_('transfers', TABLES_[6].head, trs);
    log_(by, 'reserveSave', rows.length);
    return { gid: gid, n: rows.length, split: trs.length, stay: stayNext_(mine.filter(function (r) { return !keep[r.id]; })) };
  });
  // きっかけは、予約を入れた時に無ければ作る（ウェブアプリは所有者の権限で動く）
  try { ensureReserveTriggers_(); } catch (e) { res.trigger = String(e && e.message || e).slice(0, 120); }
  return res;
});
// 予約に合わせて入れた転入予定を外す（決定した学年は、来年度の名簿がもうあるので触らない）
function dropTransfers_(list) {
  var FY = CONFIG.fiscalYear(), ids = {}; list.forEach(function (r) { if (r.kind === 'in') ids[r.id] = 1; });
  if (Object.keys(ids).length) removeRows_('transfers', function (r) { return ids[String(r.id8)] && +r.fy === FY && !decisionOf_(FY, +r.grade); });
}
// やめた転入のうち、クラス替えの決定で来年度の名簿にもう入っている児童の名前（人が名簿から外す）
function stayNext_(list) {
  var ids = {}; list.forEach(function (r) { if (r.kind === 'in') ids[r.id] = 1; });
  return rosterRows_(CONFIG.fiscalYear() + 1).filter(function (r) { return ids[r.id]; }).map(function (r) { return r.name; });
}
var apiReserveCancel_ = api_('apiReserveCancel', function (gid) {
  var by = requireTeacher_(); gid = String(gid || '');
  return withLock_(function () {
    var mine = reserves_().filter(function (r) { return r.gid === gid && r.status !== 'done'; });
    if (!mine.length) throw userError_('この予約は、もう反映されたか取り消されています。開き直してください');
    dropTransfers_(mine);
    removeRows_('reserve', function (r) { return String(r.gid) === gid && String(r.status) !== 'done'; });
    log_(by, 'reserveCancel', mine.length);
    return { n: mine.length, stay: stayNext_(mine) };
  });
});
// 遅れている予約を今すぐ反映する（きっかけが動かなかった時の備え）
var apiReserveRun_ = api_('apiReserveRun', function () { return runReserve_(requireTeacher_()); });
function reserveMorning() { editorOnly_(); resetCall_(); return JSON.stringify(runReserve_('自動')); }
function reserveNight() { editorOnly_(); resetCall_(); return JSON.stringify(runReserve_('自動')); }
function ensureReserveTriggers_() {
  var has = ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); });
  [['reserveMorning', 'am'], ['reserveNight', 'pm']].forEach(function (q) { if (has.indexOf(q[0]) < 0) ScriptApp.newTrigger(q[0]).timeBased().everyDays(1).atHour(+CONFIG.RESERVE_SLOTS[q[1]].h).create(); });
}
// 日時の来た予約を、古い順に1人ずつ反映する。1人が失敗しても、ほかは進める（失敗は理由を残し、直すまでやり直さない）
function runReserve_(by) {
  var due = function () { var now = nowJst_(); return reserves_().filter(function (x) { return !x.status && x.when <= now; }); };
  if (!due().length) return { n: 0, err: 0 };
  var bkErr = tryBackup_('転出入の予約の前');
  return withLock_(function () {
    var out = { n: 0, err: 0, backupError: bkErr }, todo = {}, group = {};
    due().forEach(function (x) { todo[x.rid] = 1; });
    var t = read_('reserve'), rows = t.rows.filter(function (r) { return todo[String(r.rid)]; }).sort(function (a, b) { return whenOf_(a) < whenOf_(b) ? -1 : whenOf_(a) > whenOf_(b) ? 1 : a._r - b._r; });
    rows.forEach(function (r) { var x = reserveRow_(r); if (x.kind === 'in') (group[x.gid] = group[x.gid] || []).push(x); });
    rows.forEach(function (r) {
      var x = reserveRow_(r), msg = '', st = 'done';
      try { msg = x.kind === 'in' ? reserveIn_(x, group[x.gid]) : reserveOut_(x, by); out.n++; }
      catch (e) { st = 'err'; msg = String(e && e.message || e).replace(/^USER:/, '').slice(0, 200); out.err++; }
      writeCell_(t, r, 'msg', plainText_(msg)); writeCell_(t, r, 'done_at', new Date().toISOString());
      if (st === 'done') ['birth', 'addr', 'sib'].forEach(function (c) { if (r[c] !== '') writeCell_(t, r, c, ''); }); // 名簿に入ったので、予約の側の個人情報は空にする
      writeCell_(t, r, 'status', st);
    });
    log_(by, 'reserveRun', out.n);
    return out;
  });
}
// 転出：今年度と（決定していれば）来年度の両方の名簿から外し、転出児童の一覧に残す
function reserveOut_(x, by) {
  var FY = CONFIG.fiscalYear(), hit = null, id = x.id;
  [FY + 1, FY].forEach(function (fy) { rosterRows_(fy).forEach(function (r) { if (r.id === id) hit = { fy: fy, r: r }; }); });
  if (!hit) {
    if (read_('left').rows.some(function (r) { return String(r.id8) === id; })) return 'すでに転出の処理がされていました';
    throw userError_('名簿にいないため、転出にできませんでした');
  }
  var r = hit.r;
  ensureCols_('left', TABLES_[8].head);
  removeRows_('left', function (q) { return String(q.id8) === id; });
  append_('left', TABLES_[8].head, [{ fy: hit.fy, grade: r.grade, id8: id, name: plainText_(r.name, 40), kana: plainText_(r.kana, 60), sex: r.male ? '男' : '女', cls: r.cls + 1, no: r.no, addr: plainText_(r.addr, 200), area: plainText_(r.area, 40), at: new Date().toISOString(), by: by, birth: plainText_(r.birth, 20), mail: r.mail }]);
  [FY, FY + 1].forEach(function (fy) { if (rosterRows_(fy).some(function (q) { return q.id === id; })) removeRows_('roster_' + fy, function (q) { return String(q.id8) === id; }); });
  if (hit.fy === FY && read_('pairs_' + FY + '_' + r.grade).sh) removeRows_('pairs_' + FY + '_' + r.grade, function (q) { return String(q.a) === id || String(q.b) === id; });
  return '';
}
// 転入：今年度の名簿の組の最後に足す。決定した後なら、来年度の名簿にもクラスなしで足す。兄弟の欄はお互いに書く
function reserveIn_(x, group) {
  var FY = CONFIG.fiscalYear(), grade = x.grade + (FY - CONFIG.fiscalYearOfIso(x.when.slice(0, 10))), note = [];
  if (grade > 6) throw userError_('卒業した学年のため、足せませんでした');
  var plan = [{ fy: FY, grade: grade, cls: x.cls }];
  if (grade < 6 && decisionOf_(FY, grade)) plan.push({ fy: FY + 1, grade: grade + 1, cls: -1 });
  var kin = {}; // 兄弟：在校の児童と、一緒に転入する児童（学年は今年度のもの）
  rosterRows_(FY).forEach(function (r) { if (x.sib.indexOf(r.id) >= 0) kin[r.id] = { id: r.id, name: r.name, kana: r.kana, male: r.male, grade: r.grade }; });
  group.forEach(function (q) { if (q.id !== x.id) kin[q.id] = { id: q.id, name: q.name, kana: q.kana, male: q.male, grade: grade + (q.grade - x.grade) }; });
  var self = { id: x.id, name: x.name, kana: x.kana, male: x.male, grade: grade };
  plan.forEach(function (p) {
    var name = 'roster_' + p.fy, up = p.fy - FY;
    ensureCols_(name, ROSTER_HEAD);
    var t = read_(name), row = null, max = 0, cls = p.cls;
    if (cls >= 0 && cls >= (classCounts_(p.fy)[p.grade] || 0)) { note.push((cls + 1) + '組が無いため、クラスなしに入れました'); cls = -1; }
    t.rows.forEach(function (r) { if (String(r.id8) === x.id) row = r; else if (+r.grade === p.grade && +r['class'] === cls + 1 && +r.no > max) max = +r.no; });
    if (row) { ['birth', 'addr'].forEach(function (c) { if (x[c] && !String(row[c] || '')) writeCell_(t, row, c, plainText_(x[c], 200)); }); } // クラス分けで先に来年度の名簿に入った児童
    else append_(name, ROSTER_HEAD, [{ id8: x.id, name: plainText_(x.name, 40), kana: plainText_(x.kana, 60), sex: x.male ? '男' : '女', grade: p.grade, 'class': cls + 1, no: max + 1, addr: plainText_(x.addr, 200), area: '', birth: plainText_(x.birth, 20) }]);
    var here = {}; rosterRows_(p.fy).forEach(function (r) { here[r.id] = 1; });
    var ent = function (own, o) { return { r: CONFIG.sibRel(o.grade === own.grade ? CONFIG.twinOlder(o, own) : o.grade > own.grade, o.male), // 双子はよみの順で仮に決める（名簿の備考の窓で直せる）
      g: Math.min(10, o.grade + up), n: o.name, id: o.id }; };
    addSibs_(p.fy, x.id, Object.keys(kin).map(function (id) { return ent(self, kin[id]); }));
    Object.keys(kin).forEach(function (id) { if (here[id]) addSibs_(p.fy, id, [ent(kin[id], self)]); });
  });
  return note.join('。');
}
// 兄弟の欄に、まだ無い兄弟を足す
function addSibs_(fy, id, add, setRel) { // setRel：もう書いてある兄弟の続柄も書き換える（双子の上下を人が選んだ時）
  if (!add.length) return;
  ensureCols_('attrs_' + fy, attrsHead_());
  var t = read_('attrs_' + fy), row = null; t.rows.forEach(function (r) { if (String(r.id8) === id) row = r; });
  var cur = CONFIG.normSibs(String(row && row.sib || '')), n0 = cur.length;
  add.forEach(function (s) {
    var hit = cur.filter(function (c) { return c.id === s.id || (!c.id && c.g === s.g && c.n && normName_(s.n).slice(-normName_(c.n).length) === normName_(c.n)); })[0]; // 先に手で書いてあった兄弟には、番号だけを付ける
    if (hit) { if (!hit.id) { hit.id = s.id; n0 = -1; } if (setRel && hit.r !== s.r) { hit.r = s.r; n0 = -1; } } else cur.push(s);
  });
  if (cur.length === n0) return;
  var val = JSON.stringify(CONFIG.normSibs(cur));
  if (row) writeCell_(t, row, 'sib', val); else append_('attrs_' + fy, attrsHead_(), [{ id8: id, sib: val }]);
}
// 反映した予約は60日で消す（毎週の控えのついで）
function pruneReserve_() {
  var lim = new Date(Date.now() - 60 * 86400000).toISOString(), old = function (x) { return x.status === 'done' && x.doneAt < lim; };
  if (!reserves_().some(old)) return 0;
  return withLock_(function () { return removeRows_('reserve', function (r) { return String(r.rid || '') && old(reserveRow_(r)); }); });
}

// 名前・よみ・組・番号を直す（名簿の画面の ✎）。直せる年度だけ。児童IDは変えない
// 1人分を直す（呼ぶ側でロックを取る）
function updateKidIn_(by, fy, grade, id, x) {
  fy = +fy; grade = +grade; id = String(id); x = x || {};
  var name = String(x.name || '').trim(), cls = +x.cls, no = +x.no;
  if (!name) throw userError_('名前を入れてください');
  if (!(cls >= -1 && cls < CONFIG.MAX_CLASSES)) throw userError_('組が違います'); // -1＝クラスなし
  if (!(no >= 1 && no <= 99)) throw userError_('出席番号は1〜99にしてください');
  var FY = CONFIG.fiscalYear(), cohort = grade - (fy - FY);
  if (fy !== (decisionOf_(FY, cohort) ? FY + 1 : FY)) throw userError_('この年度の名簿は直せません');
  (function () {
    var t = read_('roster_' + fy), row = null;
    t.rows.forEach(function (r) { if (+r.grade === grade && String(r.id8) === id) row = r; });
    if (!row) throw userError_('名簿にいない児童です');
    ensureCols_('roster_' + fy, ROSTER_HEAD); t = read_('roster_' + fy); t.rows.forEach(function (r) { if (+r.grade === grade && String(r.id8) === id) row = r; });
    if (x.mail !== undefined) { var ml = {}; ml[id] = { m: mailOf_(x.mail) }; setMails_(ml); } // 重なっていれば、ほかの欄を書く前に止まる
    var o = { name: plainText_(name, 40), kana: plainText_(String(x.kana || '').trim(), 60), 'class': cls + 1, no: no };
    // 性別・生年月日・住所・町名は、送られてきた時だけ書く（古い画面から送られても消さない）
    if (x.male !== undefined) o.sex = x.male ? '男' : '女';
    ['birth', 'addr', 'area'].forEach(function (k) { if (x[k] !== undefined) o[k] = plainText_(String(x[k] || '').trim(), k === 'addr' ? 200 : 40); });
    Object.keys(o).forEach(function (c) { if (String(row[c] == null ? '' : row[c]) !== String(o[c])) writeCell_(t, row, c, o[c]); });
    // 特別支援学級（配慮項目の表の sp・spn）
    if (x.sp !== undefined) {
      ensureCols_('attrs_' + fy, attrsHead_());
      var at = read_('attrs_' + fy), ar = null; at.rows.forEach(function (r) { if (String(r.id8) === id) ar = r; });
      var sp = x.sp ? 1 : '', spn = x.sp ? plainText_(String(x.spn || '').trim(), 20) : '';
      if (ar) { if (String(ar.sp || '') !== String(sp)) writeCell_(at, ar, 'sp', sp); if (String(ar.spn || '') !== spn) writeCell_(at, ar, 'spn', spn); }
      else if (sp) append_('attrs_' + fy, attrsHead_(), [{ id8: id, sp: 1, spn: spn }]);
    }
  })();
  return { ok: true };
}
var apiUpdateKid_ = api_('apiUpdateKid', function (fy, grade, id, x) {
  var by = requireTeacher_();
  return withLock_(function () { var r = updateKidIn_(by, fy, grade, id, x); log_(by, 'updateKid', 1); return r; });
});
// 名簿の一覧表の「保存」：直した児童をまとめて1回で書く
var apiUpdateKids_ = api_('apiUpdateKids', function (fy, grade, list) {
  var by = requireTeacher_();
  if (!Array.isArray(list) || list.length > 300) throw userError_('保存する内容が違います');
  return withLock_(function () { list.forEach(function (x) { updateKidIn_(by, fy, grade, x.id, x); }); log_(by, 'updateKids', list.length); return { ok: true, n: list.length }; });
});

// ===== 児童のメール =====
// 児童ごとに1つで、年度が替わっても変わらない。だから今年度と来年度の名簿の両方に書く（決定の後も、どちらの年度からも同じに見える）
function mailOf_(v) {
  var m = CONFIG.kidMail(v);
  if (!m && String(v == null ? '' : v).trim()) throw userError_('メールは8桁の番号で入れてください（' + String(v).trim().slice(0, 40) + '）');
  return m;
}
// want：児童ID → { m: メール（空なら消す）, fill: 空いている時だけ入れる }。全校の中で同じメールが2人になる時は、1人も書かずに断る。
// skip なら、重なる児童だけを飛ばして名前を返す（名簿の取り込みは、メールのために止めない）。1人ずつ書かず、列をまとめて書く
function setMails_(want, skip) {
  var FY = CONFIG.fiscalYear(), dup = [], n = 0, jobs = [];
  [FY, FY + 1].forEach(function (fy) {
    var name = 'roster_' + fy;
    if (!read_(name).rows.some(function (r) { return want.hasOwnProperty(String(r.id8)); })) return;
    ensureCols_(name, ROSTER_HEAD);
    var t = read_(name), was = t.rows.map(function (r) { return String(r.mail || ''); });
    var next = t.rows.map(function (r, i) { var w = want.hasOwnProperty(String(r.id8)) ? want[String(r.id8)] : null; return !w || (w.fill && was[i]) ? was[i] : w.m; });
    next.forEach(function (m, i) {
      if (!m || m === was[i]) return;
      var j = next.findIndex(function (q, k) { return q === m && k !== i; });
      if (j < 0) return;
      dup.push(String(t.rows[i].name) + 'と' + String(t.rows[j].name)); next[i] = was[i];
    });
    jobs.push({ t: t, was: was, next: next });
  });
  if (dup.length && !skip) throw userError_('同じメールになる児童がいるため、保存していません：' + dup.slice(0, 5).join('、'));
  jobs.forEach(function (j) {
    var ch = j.next.filter(function (m, i) { return m !== j.was[i]; }).length; if (!ch) return;
    n = Math.max(n, ch);
    j.t.sh.getRange(2, j.t.head.indexOf('mail') + 1, j.next.length, 1).setValues(j.next.map(function (m) { return [m]; }));
    dirty_(j.t.name);
  });
  return { n: n, dup: dup };
}
// 名簿の画面の「児童のメール」：直した児童をまとめて1回で書く
var apiSetMails_ = api_('apiSetMails', function (list) {
  var by = requireTeacher_(), want = {};
  if (!Array.isArray(list) || !list.length || list.length > 300) throw userError_('保存する内容が違います');
  list.forEach(function (x) { want[String(x.id)] = { m: mailOf_(x.mail) }; });
  return withLock_(function () { var r = setMails_(want); log_(by, 'setMails', r.n); return { n: r.n }; });
});

// 組を移す（特別支援学級の児童の交流級を振り分ける）：番号はその組の最後。直せる年度だけ
var apiSetKidClass_ = api_('apiSetKidClass', function (fy, grade, id, cls) {
  var by = requireTeacher_();
  fy = +fy; grade = +grade; cls = +cls; id = String(id);
  if (!(cls >= -1 && cls < CONFIG.MAX_CLASSES)) throw userError_('組が違います'); // -1＝クラスなし
  var FY = CONFIG.fiscalYear(), cohort = grade - (fy - FY);
  if (fy !== (decisionOf_(FY, cohort) ? FY + 1 : FY)) throw userError_('この年度の名簿は直せません');
  return withLock_(function () {
    var t = read_('roster_' + fy), row = null, max = 0;
    t.rows.forEach(function (r) { if (+r.grade !== grade) return; if (String(r.id8) === id) row = r; else if (+r['class'] === cls + 1 && +r.no > max) max = +r.no; });
    if (!row) throw userError_('名簿にいない児童です');
    if (+row['class'] !== cls + 1) { writeCell_(t, row, 'class', cls + 1); writeCell_(t, row, 'no', max + 1); }
    log_(by, 'setKidClass', 1);
    return { cls: cls, no: +row['class'] === cls + 1 ? +row.no : max + 1 };
  });
});

// 取り込む前の差分：追加・名前が変わる・ほかの学年にいる児童・貼った中にいない児童。
// 別の学年や年度の表を貼って上書きする誤りを、書く前に見せて止める（名前の5割以上が変わる、またはほかの学年の児童がいる時は確かめを要る）
function importDiff_(fy, grade, rows) {
  var t = read_('roster_' + fy), byId = {}, ids = {}, classes = {}, added = 0, renamed = [], other = [], relink = [];
  t.rows.forEach(function (r) { byId[String(r.id8)] = r; });
  var temps = t.rows.filter(function (r) { return +r.grade === grade && CONFIG.isTempId(r.id8); });
  rows.forEach(function (x) {
    var id = String(x.id || ''), r = byId[id]; if (id) ids[id] = 1; classes[+x.cls] = 1;
    if (!r) {
      var hit = id && CONFIG.isKidId(id) && !CONFIG.isTempId(id) ? temps.filter(function (q) { return normName_(q.name) === normName_(x.name) && (!x.kana || !q.kana || normName_(q.kana) === normName_(x.kana)); }) : [];
      if (hit.length === 1) { relink.push(String(hit[0].name)); ids[String(hit[0].id8)] = 1; } else added++;
      return;
    }
    if (+r.grade !== grade) other.push(String(r.name) + '（' + r.grade + '年）');
    else if (String(r.name).replace(/[\s　]/g, '') !== String(x.name).replace(/[\s　]/g, '')) renamed.push(String(r.name) + '→' + String(x.name).slice(0, 40));
  });
  var same = t.rows.filter(function (r) { return +r.grade === grade; });
  var missing = same.filter(function (r) { return classes[(+r['class']) - 1] && !ids[String(r.id8)]; }).map(function (r) { return String(r.name); });
  var existing = rows.length - added - other.length - relink.length;
  return { added: added, renamed: renamed, other: other, missing: missing, existing: existing, relink: relink,
    risky: other.length > 0 || (existing > 0 && renamed.length * 2 >= existing) };
}

// ===== 事案のゴミ箱 =====
// ゴミ箱へ：deleted に「trash:日時:誰」を書く（一覧・名簿・クラス分けから消える）。戻すと元どおり。完全に消すのは管理者だけ
// （年度替わりの削除で消えた事案の deleted は日時だけなので、ゴミ箱には出ない）
var apiTrashIncident_ = api_('apiTrashIncident', function (id) {
  var by = requireTeacher_(); id = +id;
  return withLock_(function () {
    var t = read_('incidents'), row = t.rows.filter(function (r) { return +r.inc_id === id && !r.deleted; })[0];
    if (!row) throw userError_('事案が見つかりません（ほかの先生が先に消したかもしれません）');
    writeCell_(t, row, 'deleted', 'trash:' + new Date().toISOString() + ':' + by);
    log_(by, 'trashIncident', id);
    return { ok: true };
  });
});
function trashRows_() { return read_('incidents').rows.filter(function (r) { return String(r.deleted).indexOf('trash:') === 0; }); }
var apiTrashList_ = api_('apiTrashList', function () {
  requireTeacher_();
  return trashRows_().map(function (r) { var p = String(r.deleted).split(':'); return { id: +r.inc_id, title: String(r.title || ''), date: isoDate_(r.date), type: String(r.type || ''), at: p.slice(1, 4).join(':'), by: p.slice(4).join(':') }; });
});
var apiRestoreIncident_ = api_('apiRestoreIncident', function (id) {
  var by = requireTeacher_(); id = +id;
  return withLock_(function () {
    var t = read_('incidents'), row = t.rows.filter(function (r) { return +r.inc_id === id && String(r.deleted).indexOf('trash:') === 0; })[0];
    if (!row) throw userError_('ゴミ箱にありません');
    writeCell_(t, row, 'deleted', '');
    log_(by, 'restoreIncident', id);
    return { ok: true };
  });
});
var apiEmptyTrash_ = api_('apiEmptyTrash', function (ids) {
  var by = requireAdmin_();
  return withLock_(function () {
    var set = {}; trashRows_().forEach(function (r) { if (!ids || !ids.length || ids.map(Number).indexOf(+r.inc_id) >= 0) set[+r.inc_id] = 1; });
    read_('incidents').rows.forEach(function (r) { if (set[+r.inc_id]) jsonList_(r.photos).forEach(function (fid) { try { DriveApp.getFileById(fid).setTrashed(true); } catch (e) { /* 消えていてもよい */ } }); }); // 写真も消す
    var n = removeRows_('incidents', function (r) { return set[+r.inc_id]; });
    removeRows_('incident_kids', function (r) { return set[+r.inc_id]; });
    log_(by, 'emptyTrash', n);
    return { n: n };
  });
});

// ===== 事案の写真：端末で縮めた写真を、所有者のドライブの「CSS（添付）」フォルダに置く（共有しない）。事案にはファイルIDだけを持つ =====
var PHOTO_FOLDER = 'CSS（添付）', PHOTO_MAX = 10;
function jsonList_(v) { try { var a = JSON.parse(String(v || '[]')); return Array.isArray(a) ? a.map(String) : []; } catch (e) { return []; } }
// ドライブのフォルダは ID で覚える（オーナーの譲渡・置き場所の移動・名前の変更でも同じフォルダを使う）。
// ID が無い時（導入した最初・以前の版）だけ名前で探し、見つけた／作ったフォルダの ID を覚える
function folderByProp_(prop, name) {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty(prop);
  if (id) { try { var f = DriveApp.getFolderById(id); if (!(f.isTrashed && f.isTrashed())) return f; } catch (e) { /* 消えた・見られない：名前で探し直す */ } }
  var it = DriveApp.getFoldersByName(name), g = it.hasNext() ? it.next() : DriveApp.createFolder(name);
  props.setProperty(prop, g.getId());
  return g;
}
function photoFolder_() { return folderByProp_('PHOTO_FOLDER_ID', PHOTO_FOLDER); }
var apiAddPhoto_ = api_('apiAddPhoto', function (incId, b64, mime) {
  var by = requireTeacher_(); incId = +incId; mime = String(mime || '');
  if (['image/jpeg', 'image/png', 'image/webp'].indexOf(mime) < 0) throw userError_('写真（JPEG・PNG）を選んでください');
  b64 = String(b64 || ''); if (!b64 || b64.length > 4000000) throw userError_('写真が大きすぎます（端末で縮めてから送ります。もう一度選んでください）');
  return withLock_(function () {
    var t = read_('incidents'), row = t.rows.filter(function (r) { return +r.inc_id === incId && !r.deleted; })[0];
    if (!row) throw userError_('事案が見つかりません');
    var list = jsonList_(row.photos); if (list.length >= PHOTO_MAX) throw userError_('写真は1つの事案に' + PHOTO_MAX + '枚までです');
    var f = photoFolder_().createFile(Utilities.newBlob(Utilities.base64Decode(b64), mime, 'inc' + incId + '_' + Date.now() + (mime === 'image/png' ? '.png' : '.jpg')));
    list.push(f.getId()); ensureCols_('incidents', TABLES_[3].head); t = read_('incidents'); row = t.rows.filter(function (r) { return +r.inc_id === incId; })[0];
    writeCell_(t, row, 'photos', JSON.stringify(list)); log_(by, 'addPhoto', incId);
    return { photos: list };
  });
});
var apiRemovePhoto_ = api_('apiRemovePhoto', function (incId, fid) {
  var by = requireTeacher_(); incId = +incId; fid = String(fid);
  return withLock_(function () {
    var t = read_('incidents'), row = t.rows.filter(function (r) { return +r.inc_id === incId && !r.deleted; })[0];
    if (!row) throw userError_('事案が見つかりません');
    var list = jsonList_(row.photos).filter(function (x) { return x !== fid; });
    writeCell_(t, row, 'photos', JSON.stringify(list)); log_(by, 'removePhoto', incId);
    try { DriveApp.getFileById(fid).setTrashed(true); } catch (e) { /* 消えていてもよい */ }
    return { photos: list };
  });
});
// 写真を見る：どれかの事案に付いている写真だけを返す（ほかのファイルを読まない）
var apiPhoto_ = api_('apiPhoto', function (fid) {
  requireTeacher_(); fid = String(fid);
  var ok = read_('incidents').rows.some(function (r) { return !r.deleted && jsonList_(r.photos).indexOf(fid) >= 0; });
  if (!ok) throw userError_('写真が見つかりません');
  var b = DriveApp.getFileById(fid).getBlob();
  return { data: 'data:' + b.getContentType() + ';base64,' + Utilities.base64Encode(b.getBytes()) };
});
// 事案の版：最後に直した時刻。直す時に読んだ時の版と比べ、ほかの先生が先に直していたら上書きしない
function revOf_(at) { return at instanceof Date ? at.toISOString() : String(at || ''); }
// 事案の一覧に送るのは要約だけ（関係図・報告書の本文は送らない。lite: 1）。本文は事案を開いた時に apiIncident で1件だけ読む。
// 一覧の札に要る値（対応の状況・報告した日・いじめの段階・関係図の児童）は、保存の時に meta の列に書いておく。
// idset：その児童が関わる事案だけを返す。light：児童と日付だけ使う所（数える・消す候補）は、要約も作らない
function incidents_(idset, light) {
  var km = incKids_(), kids = km.kids;
  var rows = read_('incidents').rows.filter(function (r) {
    return !r.deleted && r.inc_id !== '' && (!idset || (kids[r.inc_id] || []).some(function (id) { return idset[id]; }));
  });
  var metas = {}, stale = false;
  if (!light) rows.forEach(function (r) { var m = metaRow_(r); if (m) metas[r.inc_id] = m; else stale = true; });
  if (stale) { var fixed = fixMeta_(); rows.forEach(function (r) { if (!metas[r.inc_id]) metas[r.inc_id] = fixed[r.inc_id] || incMetaOf_(null, null, r.at); }); }
  return rows.map(function (r) { return incObj_(r, km, light ? null : metas[r.inc_id]); });
}
function incKids_() {
  var kids = {}, roles = {};
  read_('incident_kids').rows.forEach(function (r) {
    (kids[r.inc_id] = kids[r.inc_id] || []).push(String(r.id8));
    if (r.role) (roles[r.inc_id] = roles[r.inc_id] || {})[String(r.id8)] = String(r.role);
  });
  return { kids: kids, roles: roles };
}
// meta：要約。full：本文の列も読んだ行（関係図・報告書を読み解いて付ける）
function incObj_(r, km, meta, full) {
  var o = { id: +r.inc_id, rev: revOf_(r.at), by: String(r.by || ''), date: isoDate_(r.date), dateEnd: r.date_end ? isoDate_(r.date_end) : '', detail: String(r.detail || ''), type: String(r.type), title: String(r.title), url: String(r.url), ids: km.kids[r.inc_id] || [], roles: km.roles[r.inc_id] || {}, photos: jsonList_(r.photos), links: jsonList_(r.links) };
  if (full) {
    var dg = null, rp = null;
    if (r.diagram) { try { dg = Engine.normDiagram(JSON.parse(String(r.diagram))); } catch (e) { dg = null; } }
    if (r.report) { try { rp = Report.norm(JSON.parse(String(r.report))); } catch (e) { rp = null; } }
    o.diagram = dg; o.report = rp;
  } else if (meta) { o.lite = 1; o.sum = { status: meta.status, reported: meta.reported, level: meta.level, nodes: meta.nodes, stopped: meta.stopped || '', again: meta.again || '' }; }
  return o;
}
// 要約を作る。rev：作った時の事案の版（ほかの版の画面が meta を書かずに直したら、版が合わないので作り直す）
function incMetaOf_(rp, dg, at) {
  var lv = rp ? rp.level || (rp.s2.sd.length || rp.s2.vi.length || rp.s2.ha.length || Object.keys(rp.s2v || {}).length ? 'f2' : 'f1') : '';
  return { rev: revOf_(at), status: rp ? rp.status : '', reported: rp ? rp.reported : '', stopped: rp ? rp.stopped : '', again: rp ? rp.again : '', level: lv, nodes: dg && dg.nodes ? dg.nodes.map(function (n) { return String(n.id); }) : [] };
}
function incMetaRow_(r) {
  var rp = null, dg = null;
  if (r.report) { try { rp = Report.norm(JSON.parse(String(r.report))); } catch (e) { rp = null; } }
  if (r.diagram) { try { dg = JSON.parse(String(r.diagram)); } catch (e) { dg = null; } }
  return incMetaOf_(rp, dg, r.at);
}
function metaRow_(r) {
  var m; try { m = r.meta ? JSON.parse(String(r.meta)) : null; } catch (e) { m = null; }
  return m && m.rev === revOf_(r.at) ? m : null;
}
// 要約が無い・古い行の要約を、本文を読んで作り直し、meta の列に書く（この版を初めて貼った時に1回。以前の版の画面で直した事案もここで直る）。
// 鍵がすぐ取れなければ書かずに作って返す（次に開いた人が書く）
function fixMeta_() {
  var calc = function (write) {
    if (write) ensureCols_('incidents', TABLES_[3].head);
    var t = readNow_('incidents', true), col = t.head.indexOf('meta'), out = {}, vals = [], ch = false;
    t.rows.forEach(function (r) {
      var cur = String(r.meta || '');
      if (!r.deleted && r.inc_id !== '') {
        var m = metaRow_(r) || incMetaRow_(r), js = JSON.stringify(m);
        out[r.inc_id] = m;
        if (js !== cur) { cur = js; ch = true; }
      }
      vals.push([cur]);
    });
    if (write && ch && col >= 0 && vals.length) { t.sh.getRange(2, col + 1, vals.length, 1).setValues(vals); dirty_('incidents'); }
    return out;
  };
  if (LOCKED_) return calc(true);
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return calc(false);
  forget_(); LOCKED_ = true;
  var ok = false, names = [];
  try { var r = calc(true); ok = true; return r; }
  finally { LOCKED_ = false; try { names = publish_(); } finally { lock.releaseLock(); } if (ok) rewarm_(names); }
}
// 本文の列も含めて1行を読む。読んだ後に別の行が消されて行がずれていたら、表から探し直す
function rowFull_(t, r) {
  var v = t.sh.getRange(r._r, 1, 1, t.head.length).getValues()[0], o = { _r: r._r };
  t.head.forEach(function (h, c) { o[h] = v[c]; });
  if (+o.inc_id === +r.inc_id && !o.deleted) return o;
  return readNow_(t.name, true).rows.filter(function (x) { return +x.inc_id === +r.inc_id && !x.deleted; })[0] || null;
}
// 事案を1件、本文（関係図・報告書）まで読む（事案を開いた時）
var apiIncident_ = api_('apiIncident', function (id) {
  want_(['incidents', 'incident_kids']);
  requireTeacher_(); id = +id;
  var t = read_('incidents'), r = t.rows.filter(function (x) { return +x.inc_id === id && !x.deleted; })[0], full = r && rowFull_(t, r);
  if (!full) throw userError_('事案が見つかりません（ほかの先生が消したかもしれません）');
  return incObj_(full, incKids_(), null, true);
});
// 記録の本文（発覚・経緯・指導）で探す。言葉ごとに、本文に含まれていた事案を返す（題名・児童名などは画面で探し、言葉ごとに合わせる）
var apiSearchIncidents_ = api_('apiSearchIncidents', function (q) {
  requireTeacher_();
  var ws = String(q || '').split(/[ 　]+/).filter(Boolean).slice(0, 10), hits = {};
  if (!ws.length) return { hits: hits };
  readNow_('incidents', true).rows.forEach(function (r) {
    if (r.deleted || r.inc_id === '' || !r.report) return;
    var rp; try { rp = Report.norm(JSON.parse(String(r.report))); } catch (e) { return; }
    var txt = [];
    ['hk', 'kk', 'sd'].forEach(function (k) { rp.s1[k].forEach(function (x) { txt.push(x.t); }); });
    var all = CONFIG.searchKey(txt.join(' ')), m = []; // 比べ方は画面と同じ（かな・カナを区別しない）
    ws.forEach(function (w, i) { if (all.indexOf(CONFIG.searchKey(w)) >= 0) m.push(i); });
    if (m.length) hits[+r.inc_id] = m;
  });
  return { hits: hits };
});
// 事案の入力を確かめる：関係図があれば、関係する児童と役割は関係図から決める
function incidentInput_(x) {
  if (!x) throw userError_('事案が読めません');
  // 文書のURLは任意（事案管理の入力欄に記録を書くなら要らない）。貼るなら学校のドライブの文書だけ
  if (x.url && !/^https:\/\/(docs|drive)\.google\.com\//.test(String(x.url))) throw userError_('学校のドライブの文書のURLを貼ってください');
  var dg = x.diagram ? Engine.normDiagram(x.diagram) : null, ids, roles = {};
  if (dg && dg.nodes.length) {
    // 「？」（誰か分からない児童）は関係図にだけ残し、事案と児童の結び付き・役割には入れない
    ids = dg.nodes.map(function (n) { return n.id; }).filter(function (id) { return !Engine.isUnknown(id); });
    var all = Engine.diagramRoles(dg); ids.forEach(function (id) { if (all[id]) roles[id] = all[id]; });
  }
  else { ids = (x.ids || []).map(String); dg = null; }
  if (!ids.length) throw userError_('関係する児童を選んでください');
  var json = dg ? JSON.stringify(dg) : '';
  if (json.length > 40000) throw userError_('関係図が大きすぎます');
  // 事案は期間を持つことが多い：始まり（必須）と終わり（任意。空＝その日だけか、続いている）
  var date = String(x.date || ''), end = String(x.dateEnd || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw userError_('始まりの日を入れてください');
  if (end && (!/^\d{4}-\d{2}-\d{2}$/.test(end) || end < date)) throw userError_('終わりの日は始まりの日より後にしてください');
  // 動画・音声などのリンク：http(s) だけ、10本まで（中身はリンク先に置き、ここには置かない）
  var links = (x.links || []).map(function (u) { return String(u || '').trim().slice(0, 500); }).filter(function (u) { return /^https?:\/\//.test(u); }).slice(0, 10);
  var rp = x.report ? reportInput_(x.report) : null, rjson = rp ? JSON.stringify(rp) : '';
  if (rjson.length > 45000) throw userError_('記録が長すぎます。分けて書いてください');
  return { ids: ids, roles: roles, diagram: dg, json: json, date: date, dateEnd: end, detail: plainText_(String(x.detail || '').trim(), 5000), type: plainText_(String(x.type), 60), url: String(x.url || ''), links: links, report: rp, rjson: rjson };
}
// 報告書の記録（発覚・経緯・指導、様式Ⅱの追記）を確かめる。行の文字数には上限を置かない（利用者の判断 2026-12）。
// 1つの欄は80行まで。記録全体は1つのセル（表計算のセルは5万字まで）に入れるので、呼び出し側で45,000字までに止める
function reportInput_(r) {
  var rp = Report.norm(r), cut = function (a) {
    if (a.length > 80) throw userError_('記録の行が多すぎます（1つの欄に80行まで）');
    return a.map(function (x) { return { d: /^\d{4}-\d{2}-\d{2}$/.test(x.d) ? x.d : '', p: String(x.p).slice(0, 20), t: String(x.t) }; });
  };
  ['hk', 'kk', 'sd'].forEach(function (k) { rp.s1[k] = cut(rp.s1[k]); });
  ['sd', 'vi', 'ha'].forEach(function (k) { rp.s2[k] = cut(rp.s2[k]); });
  var v2 = {}; Object.keys(rp.s2v).slice(0, 40).forEach(function (id) { if (/^\d{1,20}$|^T\d+$/.test(id)) v2[id] = cut(rp.s2v[id]); }); rp.s2v = v2;
  rp.s2.kikan = rp.s2.kikan.slice(0, 2000); rp.other = rp.other.slice(0, 200);
  if (rp.found && CONFIG.FOUND_LIST.indexOf(rp.found) < 0) rp.found = '';
  return rp;
}
function isoDate_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'Asia/Tokyo', 'yyyy-MM-dd');
  return String(v).slice(0, 10);
}

// 配慮項目は編集できる年度だけ（決定前＝今年度、決定後＝来年度）。決定後の今年度は凍結
// クラス分けテストの点数（年度・学年ごと）。{ max, top, s: { 児童ID: 点数 } }。上位の「賢い」は画面で決める（手動の賢いは消さない）
function scoresOf_(years) {
  var out = {};
  years.forEach(function (y) { var v = getSetting_('scores_' + y.fy + '_' + y.grade, null); if (v) out[y.fy] = v; });
  return out;
}
var apiSetScores_ = api_('apiSetScores', function (fy, grade, v) {
  requireTeacher_();
  fy = +fy; grade = +grade;
  var FY = CONFIG.fiscalYear();
  var max = +v.max, top = +v.top, s = {};
  if (!(max > 0 && max <= 10000)) throw userError_('満点が違います');
  if (!(top > 0 && top < 1)) throw userError_('上位の割合が違います');
  var ids = {}; rosterRows_(fy).forEach(function (r) { if (r.grade === grade) ids[r.id] = 1; });
  Object.keys(v.s || {}).forEach(function (id) { var n = +v.s[id]; if (ids[id] && n >= 0 && n <= max) s[id] = n; });
  // 順位（1が上。組の中の男女ごとの順位）。点数と順位のどちらで「賢い」を決めるかは use（最後に保存した方の窓）
  var r = {}, nk = Object.keys(ids).length;
  Object.keys(v.r || {}).forEach(function (id) { var n = Math.floor(+v.r[id]); if (ids[id] && n >= 1 && n <= nk) r[id] = n; });
  var use = v.use === 'rank' ? 'rank' : 'score';
  return withLock_(function () {
    var dec = decisionOf_(FY, grade - (fy - FY)), editable = dec ? FY + 1 : FY;
    if (fy !== editable) throw userError_('この年度の点数は直せません');
    setSetting_('scores_' + fy + '_' + grade, { max: max, top: top, s: s, r: r, use: use }); return { ok: true };
  });
});

// 配慮項目などの1件を書く（呼ぶ側でロックを取る）
// 配慮項目の1件を、書き込む欄と値に直す（値の確かめ・直せる年度の確かめもここ）。dec：学年ごとの決定の覚え
function attrCells_(x, FY, dec) {
  var fy = +x.fy, grade = +x.grade, id = String(x.id), k = x.k, v = +x.v, text = x.text, incs = x.incs;
  if (k === 'memo') { text = String(text == null ? '' : text).trim(); v = text ? 1 : 0; }
  if (k === 'sib') { text = JSON.stringify(CONFIG.normSibs(text)); v = text === '[]' ? 0 : 1; }
  var at = k === 'sp' ? { k: 'sp', max: 1 } : k === 'memo' || k === 'sib' ? { k: k, max: 1 } : CONFIG.ATTRS.filter(function (a) { return a.k === k; })[0];
  if (!at) throw userError_('項目が違います');
  if (!(v >= 0 && v <= at.max)) throw userError_('値が違います');
  var cg = grade - (fy - FY);
  if (!(cg in dec)) dec[cg] = decisionOf_(FY, cg);
  var editable = dec[cg] ? FY + 1 : FY; // 決定と同時の保存でも、決定の後は書かない
  if (fy !== editable) throw userError_(fy === FY && dec[cg] ? 'クラス替えを決定したので、今年度の値は直せません。準備中の年度を直してください' : 'この年度は直せません');
  var cells = {};
  if (k === 'memo' || k === 'sib') cells[k] = k === 'sib' ? (v ? text : '') : plainText_(text, 400); // 備考・兄弟は文字だけを持つ（兄弟は JSON の並び）
  else {
    cells[k] = v;
    if ((at.side || at.ctx) && text !== undefined) cells[k + '_t'] = plainText_(v ? text : '', at.ctx ? 1000 : 200);
    if (at.ctx && incs !== undefined) cells[k + '_i'] = v ? (incs || []).map(Number).filter(function (n) { return n > 0; }).join(',') : '';
  }
  return { fy: fy, id: id, cells: cells };
}
// 配慮項目をまとめて書く（鍵の内側で呼ぶ）。年度ごとに、表を1回読み、直した中身を1回で書き戻す。
// 以前は1件ごとに表を丸ごと読み直し、1マスずつ書いていたので、まとめて保存すると数分かかっていた
function setAttrsBatch_(list) {
  var FY = CONFIG.fiscalYear(), dec = {}, byFy = {};
  list.forEach(function (x) { var c = attrCells_(x, FY, dec); (byFy[c.fy] = byFy[c.fy] || []).push(c); }); // 先に全部確かめる（途中で断って半分だけ書くことがないように）
  Object.keys(byFy).forEach(function (fy) {
    var name = 'attrs_' + fy, H = attrsHead_();
    ensureCols_(name, H);
    var sh = sheet_(db_(), name, H), all = sh.getDataRange().getValues();
    if (!all.length || !String(all[0][0])) { all = [physHead_(name, H)]; sh.getRange(1, 1, 1, H.length).setValues(all); }
    var head = logicHead_(name, all[0].map(String)), w = head.length, idc = head.indexOf('id8'), rowOf = {}, first = all.length, changed = false;
    for (var r = 1; r < all.length; r++) { rowOf[String(all[r][idc])] = r; while (all[r].length < w) all[r].push(''); }
    byFy[fy].forEach(function (c) {
      var ri = rowOf[c.id];
      if (ri == null) { var nr = head.map(function () { return ''; }); nr[idc] = c.id; ri = all.length; all.push(nr); rowOf[c.id] = ri; changed = true; }
      Object.keys(c.cells).forEach(function (k) { var j = head.indexOf(k); if (j >= 0 && all[ri][j] !== c.cells[k]) { all[ri][j] = c.cells[k]; changed = true; } });
    });
    if (!changed) return;
    if (all.length > first) textCols_(sh, head, first + 1, all.length - first); // 足した行の児童IDの列を文字に（先頭の0を落とさない）
    sh.getRange(2, 1, all.length - 1, w).setValues(all.slice(1));
    dirty_(name);
  });
}
function setAttrIn_(by, fy, grade, id, k, v, text, incs) {
  setAttrsBatch_([{ fy: fy, grade: grade, id: id, k: k, v: v, text: text, incs: incs }]);
  return { ok: true, by: by };
}


var apiSetAttr_ = api_('apiSetAttr', function (fy, grade, id, k, v, text, incs) {
  var by = requireTeacher_();
  return withLock_(function () { return setAttrIn_(by, fy, grade, id, k, v, text, incs); });
});
// 名簿の画面の「保存」：ためた変更をまとめて1回で書く（1件ずつ送ると、そのたびにサーバーを待つため）
var apiSetAttrs_ = api_('apiSetAttrs', function (list) {
  var by = requireTeacher_();
  if (!Array.isArray(list) || list.length > 2000) throw userError_('保存する内容が違います');
  return withLock_(function () {
    setAttrsBatch_(list);
    log_(by, 'setAttrs', list.length);
    return { ok: true, n: list.length };
  });
});

// 組の数（名簿の帯で増減）。児童のいる組は減らせない。直せる年度だけ
var apiSetClassCount_ = api_('apiSetClassCount', function (fy, grade, n) {
  var by = requireTeacher_();
  fy = +fy; grade = +grade; n = +n;
  if (!(n >= 1 && n <= CONFIG.MAX_CLASSES && n === Math.floor(n))) throw userError_('組の数は1〜' + CONFIG.MAX_CLASSES + 'です');
  var FY = CONFIG.fiscalYear(), dec = decisionOf_(FY, grade - (fy - FY)), editable = dec ? FY + 1 : FY;
  if (fy !== editable) throw userError_('この年度の組の数は変えられません');
  return withLock_(function () {
    var used = 0; rosterRows_(fy).forEach(function (r) { if (r.grade === grade && r.cls + 1 > used) used = r.cls + 1; });
    if (n < used) throw userError_('児童のいる組は減らせません（' + used + '組まで児童がいます）');
    setSetting_('ncls_' + fy + '_' + grade, n); log_(by, 'classCount', n);
    return { n: n };
  });
});
// 案は学年ごとに1つの値（版つき）。他の人が先に保存していたら上書きせずに知らせる
// meta：作り方（重み・組の数・その作り方だけの固定）と仮決めの案。古い画面から meta 無しで来た時は、今の値を残す
var apiSavePlans_ = api_('apiSavePlans', function (grade, plans, baseVer, meta) {
  var by = requireTeacher_();
  var key = 'plans_' + CONFIG.fiscalYear() + '_' + (+grade);
  return withLock_(function () {
    var cur = getSetting_(key, { ver: 0, plans: [] });
    if ((+baseVer || 0) !== (+cur.ver || 0)) return { conflict: true, ver: cur.ver, by: cur.by || '' };
    var next = { ver: (+cur.ver || 0) + 1, by: by, at: new Date().toISOString(), plans: plans,
      makes: meta ? (Array.isArray(meta.makes) ? meta.makes : []) : (cur.makes || []), roots: meta ? (Array.isArray(meta.roots) ? meta.roots : []) : (cur.roots || []), adopt: meta ? (meta.adopt ? String(meta.adopt).slice(0, 2) : null) : (cur.adopt || null) };
    if (JSON.stringify(next).length > 45000) throw userError_('案が多すぎて保存できません。使わない案を削除してください');
    setSetting_(key, next);
    return { ver: next.ver };
  });
});

function fileIdOf_(url) {
  var m = String(url).match(/\/d\/([\w-]{20,})/) || String(url).match(/[?&]id=([\w-]{20,})/);
  return m ? m[1] : '';
}
// 所有者が開けない文書は名前を取れない（空を返し、画面が入力を求める）
function titleOf_(url) {
  var id = fileIdOf_(url);
  if (!id) return '';
  try { return DriveApp.getFileById(id).getName(); } catch (e) { return ''; }
}
var apiFetchTitle_ = api_('apiFetchTitle', function (url) { requireTeacher_(); return { title: titleOf_(url) }; });

var apiAddIncident_ = api_('apiAddIncident', function (x) {
  var by = requireTeacher_();
  var v = incidentInput_(x);
  var title = plainText_(String(x.title || '').trim() || (v.url ? titleOf_(v.url) : ''), 200);
  return withLock_(function () {
    ensureCols_('incidents', TABLES_[3].head); ensureCols_('incident_kids', TABLES_[4].head);
    var t = read_('incidents'), next = 1;
    t.rows.forEach(function (r) { if (+r.inc_id >= next) next = +r.inc_id + 1; });
    var inc = { links: v.links.length ? JSON.stringify(v.links) : '', inc_id: next, date: v.date, date_end: v.dateEnd, detail: v.detail, type: v.type, url: v.url, file_id: fileIdOf_(v.url), title: title, by: by, at: new Date(), deleted: '', diagram: v.json, report: v.rjson };
    inc.meta = JSON.stringify(incMetaOf_(v.report ? Report.norm(v.report) : null, v.diagram, inc.at));
    append_('incidents', TABLES_[3].head, [inc]);
    append_('incident_kids', TABLES_[4].head, v.ids.map(function (id) { return { inc_id: next, id8: id, role: v.roles[id] || '' }; }));
    log_(by, 'addIncident', v.ids.length);
    return { photos: [], links: v.links, id: next, rev: revOf_(inc.at), date: inc.date, dateEnd: v.dateEnd, detail: v.detail, type: inc.type, title: title, url: inc.url, ids: v.ids, roles: v.roles, diagram: v.diagram, report: v.report };
  });
});

// 事案を直す（関係図・文書・日付・種別）。関係する児童は関係図から入れ直す
var apiUpdateIncident_ = api_('apiUpdateIncident', function (id, x, baseRev) {
  var by = requireTeacher_();
  id = +id;
  var v = incidentInput_(x);
  var title = plainText_(String(x.title || '').trim() || (v.url ? titleOf_(v.url) : ''), 200);
  return withLock_(function () {
    ensureCols_('incidents', TABLES_[3].head); ensureCols_('incident_kids', TABLES_[4].head);
    var t = read_('incidents'), row = t.rows.filter(function (r) { return +r.inc_id === id && !r.deleted; })[0];
    if (!row) throw userError_('事案が見つかりません');
    if (baseRev && revOf_(row.at) !== String(baseRev)) return { conflict: true, by: String(row.by || '') };
    var now = new Date();
    writeCell_(t, row, 'by', by); writeCell_(t, row, 'at', now);
    [['links', v.links.length ? JSON.stringify(v.links) : ''], ['date', v.date], ['date_end', v.dateEnd], ['detail', v.detail], ['type', v.type], ['url', v.url], ['file_id', fileIdOf_(v.url)], ['title', title], ['diagram', v.json], ['report', v.rjson], ['meta', JSON.stringify(incMetaOf_(v.report ? Report.norm(v.report) : null, v.diagram, now))]].forEach(function (c) { writeCell_(t, row, c[0], c[1]); });
    removeRows_('incident_kids', function (r) { return +r.inc_id === id; });
    append_('incident_kids', TABLES_[4].head, v.ids.map(function (k) { return { inc_id: id, id8: k, role: v.roles[k] || '' }; }));
    log_(by, 'updateIncident', v.ids.length);
    return { photos: jsonList_(row.photos), links: v.links, id: id, rev: revOf_(now), date: v.date, dateEnd: v.dateEnd, detail: v.detail, type: v.type, title: title, url: v.url, ids: v.ids, roles: v.roles, diagram: v.diagram, report: v.report };
  });
});

// 報告書のExcel：設定の様式ファイル（xlsxのまま置いたもの）を複製し、該当するシートのセルにだけ値を書く。
// 元のファイルは変えない。xlsx の中の XML を直接書き換えるので、罫線・結合・入力規則は元のまま。
// 書き込んだものはドライブに置かず、中身（base64）を返して出力した先生の端末に保存させる。
// （所有者として動くので、ドライブに作ると所有者のファイルになり、ほかの先生は権限の申請が要る。児童の情報の複製もドライブに溜めない）
var apiExportReport_ = api_('apiExportReport', function (kind, values, incId, seq) {
  var by = requireTeacher_(), R = CONFIG.REPORT;
  if (!R.sheets[kind]) throw userError_('様式が分かりません');
  var ok = {}; Report.allowedCells(kind).forEach(function (c) { ok[c] = 1; });
  var vals = {};
  Object.keys(values || {}).forEach(function (ref) {
    if (!ok[ref]) return;
    var v = values[ref];
    vals[ref] = typeof v === 'number' && isFinite(v) ? v : String(v).slice(0, 8000);
  });
  var id = fileIdOf_(settings_().template);
  if (!id) throw userError_('様式のファイルが設定されていません。設定の「事案と報告書」でURLを貼ってください');
  var file;
  try { file = DriveApp.getFileById(id); } catch (e) { throw userError_('様式のファイルを開けません。所有者が開けるドライブに置いてください'); }
  if (file.getMimeType() !== MimeType.MICROSOFT_EXCEL) throw userError_('様式のファイルはExcel（.xlsx）のまま置いてください（スプレッドシートに変換しない）');
  var blob = file.getBlob().setContentType('application/zip');
  var parts = Utilities.unzip(blob), byName = {};
  parts.forEach(function (b, i) { byName[b.getName()] = i; });
  var text = function (n) { return parts[byName[n]].getDataAsString('UTF-8'); };
  var put = function (n, s) { parts[byName[n]] = Utilities.newBlob(s, 'application/xml', n); };
  if (byName['xl/workbook.xml'] == null || byName['xl/_rels/workbook.xml.rels'] == null) throw userError_('様式のファイルが読めません');
  var wb = text('xl/workbook.xml'), path = Report.sheetPath(wb, text('xl/_rels/workbook.xml.rels'), R.sheets[kind]);
  if (!path || byName[path] == null) throw userError_('様式のファイルに「' + R.sheets[kind] + '」のシートがありません');
  Object.keys(byName).forEach(function (n) { if (/^xl\/worksheets\/[^/]+\.xml$/.test(n)) put(n, Report.untab(text(n), n === path)); });
  put(path, Report.fillSheet(text(path), vals));
  put('xl/workbook.xml', Report.activate(wb, R.sheets[kind]));
  // 被害の児童が複数の時は、1人ずつ番号を付けて別のファイルにする（名前に氏名は入れない）
  var name = R.names[kind] + '_事案' + (+incId || 0) + (+seq ? '_被害' + (+seq) : '') + '_' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm') + '.xlsx';
  var out = Utilities.zip(parts, name).setContentType(MimeType.MICROSOFT_EXCEL);
  log_(by, 'exportReport', +incId || 0);
  return { name: name, b64: Utilities.base64Encode(out.getBytes()) };
});

// 事案の書きかけ（下書き）：教員ごと・学年ごとに1つ。画面を離れても消えないように、入力のたびに少し遅れて保存する
// 中身は入力中の記録そのもの（氏名が入りうる）。登録するか「やめる」で消える
function draftKey_(email, grade) { return 'incdraft_' + String(email).toLowerCase() + '_' + (+grade); }
var apiSaveDraft_ = api_('apiSaveDraft', function (grade, draft) {
  var by = requireTeacher_(), key = draftKey_(by, grade);
  return withLock_(function () {
    if (!draft) { setSetting_(key, null); return { ok: true }; }
    var s = JSON.stringify(draft);
    if (s.length > 45000) throw userError_('書きかけが長すぎて保存できません。登録してから続きを書いてください');
    setSetting_(key, { at: new Date().toISOString(), draft: draft });
    return { ok: true };
  });
});
var apiLoadDraft_ = api_('apiLoadDraft', function (grade) {
  var by = requireTeacher_(), v = getSetting_(draftKey_(by, grade), null);
  return v && v.draft ? v : null;
});

// 全校の事案（事案の一覧で、ほかの学年を探す時）
var apiAllIncidents_ = api_('apiAllIncidents', function () {
  want_(['incidents', 'incident_kids']);
  readLog_('allIncidents', 0);
  requireTeacher_();
  return incidents_();
});

// 全校の今年度の名簿（事案管理で、ほかの学年の児童を関係図に足すため。名前・よみ・性別・学年・組と、配慮項目の程度・内容の文）
// 備考・経緯への事案の紐付けは渡さない（関係図のアイコンに要らない）
var apiSchoolKids_ = api_('apiSchoolKids', function () {
  want_(['roster_' + CONFIG.fiscalYear(), 'attrs_' + CONFIG.fiscalYear()]);
  readLog_('schoolKids', 0);
  requireTeacher_();
  var FY = CONFIG.fiscalYear(), am = attrsMap_(FY);
  return rosterRows_(FY).map(function (r) {
    var a = {}, src = am[r.id] || {};
    // ほかの学年の児童には、項目の程度（アイコン）だけを渡す。経緯・内容の文（_t。医療・家庭の事情を含む）は渡さない
    CONFIG.ATTRS.forEach(function (at) { if (src[at.k]) a[at.k] = src[at.k]; });
    if (src.sp) a.sp = 1;
    return { id: r.id, name: r.name, kana: r.kana, male: r.male, grade: r.grade, cls: r.cls, a: a };
  });
});

// 兄弟の候補（名簿の備考の窓で兄弟を足す時だけ読む）：名前・よみ・性別・学年・組と、同じ住所の児童どうしの番号。住所そのもの・配慮項目は渡さない
var apiSibKids_ = api_('apiSibKids', function () {
  var FY = CONFIG.fiscalYear();
  want_(['roster_' + FY]);
  readLog_('sibKids', 0);
  requireTeacher_();
  return CONFIG.sibKids(rosterRows_(FY));
});

var apiSchoolIncidents_ = api_('apiSchoolIncidents', function () {
  readLog_('schoolIncidents', 0);
  requireTeacher_();
  var cur = {};
  rosterRows_(CONFIG.fiscalYear()).forEach(function (r) { cur[r.id] = r; });
  var cnt = {}, last = {};
  incidents_(null, true).forEach(function (x) { x.ids.forEach(function (id) { cnt[id] = (cnt[id] || 0) + 1; if (!last[id] || x.date > last[id]) last[id] = x.date; }); });
  return Object.keys(cnt).filter(function (id) { return cur[id]; }).map(function (id) {
    var r = cur[id];
    return { id: id, name: r.name, male: r.male, grade: r.grade, cls: r.cls, no: r.no, count: cnt[id], last: last[id] };
  });
});

// 決定：来年度の名簿（新しい組・番号）と配慮項目の写しを作り、つける・離すを持ち越しの候補にする
var apiDecide_ = api_('apiDecide', function (grade, plan) {
  var by = requireAdmin_(); // 決定・取り消し・組の番号は管理者だけ（4/1を過ぎると取り消せないため）
  grade = +grade;
  if (grade >= 6) throw userError_('6年は決定しません');
  var FY = CONFIG.fiscalYear();
  return withLock_(function () {
    if (decisionOf_(FY, grade)) throw userError_('決定済みです');
    var am = attrsMap_(FY);
    var cur = rosterRows_(FY).filter(function (r) { return r.grade === grade; });
    if (!cur.length) throw userError_('名簿がありません');
    // 転入生も名簿の児童と同じに扱う（今年度の値は無いので空）
    var tr = transfers_(FY, grade).map(function (t) { return { id: t.id, name: t.name, kana: t.kana, male: t.male }; });
    cur = cur.concat(tr);
    var kids = cur.map(function (r) { return { id: r.id, kana: r.kana, a: am[r.id] || emptyAttrs_() }; });
    var asg = cur.map(function (r) { return plan.assign[r.id]; });
    if (asg.some(function (k) { return !(k >= 0 && k < CONFIG.MAX_CLASSES); })) throw userError_('組の決まっていない児童がいます');
    var nc = 0; asg.forEach(function (k) { if (k + 1 > nc) nc = k + 1; });
    var rows = Engine.nextYearRows(kids, asg, nc), info = {};
    cur.forEach(function (r) { info[r.id] = r; });
    var nfy = FY + 1, mine = {};
    cur.forEach(function (r) { mine[String(r.id)] = 1; });
    // 前の決定が途中で止まって残した行（決定の行が書かれる前に止まった分）を先に消す。やり直しても二重にならない
    removeRows_('roster_' + nfy, function (r) { return mine[String(r.id8)]; });
    removeRows_('attrs_' + nfy, function (r) { return mine[String(r.id8)]; });
    removeRows_('pairs_carry', function (r) { return +r.fy === FY && (mine[String(r.a)] || mine[String(r.b)]); });
    ensureCols_('roster_' + nfy, ROSTER_HEAD);
    append_('roster_' + nfy, ROSTER_HEAD, rows.map(function (r) {
      var s = info[r.id];
      return { id8: r.id, name: s.name, kana: s.kana, sex: s.male ? '男' : '女', grade: grade + 1, 'class': r.cls + 1, no: r.no, addr: s.addr || '', area: s.area || '', birth: s.birth || '', mail: s.mail || '' };
    }));
    ensureCols_('attrs_' + nfy, attrsHead_());
    append_('attrs_' + nfy, attrsHead_(), rows.map(function (r) { var o = { id8: r.id }; CONFIG.ATTRS.forEach(function (at) { o[at.k] = r.a[at.k]; if ((at.side || at.ctx) && r.a[at.k + '_t']) o[at.k + '_t'] = plainText_(r.a[at.k + '_t'], 1000); if (at.ctx && r.a[at.k + '_i']) o[at.k + '_i'] = r.a[at.k + '_i'].join(','); }); if (r.a.sp) o.sp = 1; if (r.a.memo) o.memo = plainText_(r.a.memo, 400); if (r.a.sib && r.a.sib.length) o.sib = JSON.stringify(r.a.sib); return o; }));
    ensureCols_('pairs_carry', TABLES_[2].head);
    append_('pairs_carry', TABLES_[2].head, pairs_(FY, grade).filter(function (p) { return p.t !== 'fix' && !p.lv; }) // 離したい・つけたい は持ち越さない（日常の観察による。翌年は見直す）
      .map(function (p) { return Object.assign({ fy: FY, type: p.t, a: p.a, b: p.b }, pairCells_(p, grade)); })); // 経緯・理由・何年生からを次の年度へ持ち越す
    append_('decisions', TABLES_[1].head, [{ fy: FY, grade: grade, plan: String(plan.name), by: by, at: new Date().toISOString(), undone: '' }]);
    log_(by, 'decide', rows.length);
    return { plan: String(plan.name) };
  });
});

// 取り消し：4/1まで（年度が変わったら決定は確定）。来年度の名簿と写した値・持ち越しの候補を消す
var apiUndoDecide_ = api_('apiUndoDecide', function (grade) {
  var by = requireAdmin_(); // 決定・取り消し・組の番号は管理者だけ（4/1を過ぎると取り消せないため）
  grade = +grade;
  var FY = CONFIG.fiscalYear();
  return withLock_(function () {
    var dec = decisionOf_(FY, grade);
    if (!dec) throw userError_('決定されていません（年度が変わった後は取り消せません）');
    var ids = {};
    rosterRows_(FY).forEach(function (r) { if (r.grade === grade) ids[r.id] = 1; });
    transfers_(FY, grade).forEach(function (t) { ids[t.id] = 1; });
    var n = removeRows_('roster_' + (FY + 1), function (r) { return +r.grade === grade + 1 && ids[String(r.id8)]; });
    removeRows_('attrs_' + (FY + 1), function (r) { return ids[String(r.id8)]; });
    removeRows_('pairs_carry', function (r) { return +r.fy === FY && (ids[String(r.a)] || ids[String(r.b)]); });
    var t = read_('decisions');
    writeCell_(t, t.rows.filter(function (r) { return r._r === dec._r; })[0], 'undone', new Date().toISOString());
    log_(by, 'undoDecide', n);
    return { ok: true };
  });
});
// 決定した組の番号（A組から順）。未設定は仮で A組＝1組…
function namesOf_(dec, FY, grade) {
  var v = String(dec.names || '');
  if (v) return v.split(',').map(Number);
  var nc = 0;
  rosterRows_(FY + 1).forEach(function (r) { if (r.grade === grade + 1 && r.cls + 1 > nc) nc = r.cls + 1; });
  var out = []; for (var k = 0; k < nc; k++) out.push(k + 1);
  return out;
}
// 組の番号を決める（決定の後の別の操作）。来年度の名簿の組の列を付け替える。出席番号は組の中で変わらない
var apiSetClassNames_ = api_('apiSetClassNames', function (grade, names) {
  var by = requireAdmin_(); // 決定・取り消し・組の番号は管理者だけ（4/1を過ぎると取り消せないため）
  grade = +grade;
  var FY = CONFIG.fiscalYear();
  return withLock_(function () {
    var dec = decisionOf_(FY, grade);
    if (!dec) throw userError_('決定されていません');
    var old = namesOf_(dec, FY, grade), nc = old.length;
    names = (names || []).map(Number);
    var ok = names.length === nc && names.slice().sort(function (a, b) { return a - b; }).every(function (v, i) { return v === i + 1; });
    if (!ok) throw userError_('組の番号は 1〜' + nc + ' を1つずつ使ってください');
    var ids = {};
    rosterRows_(FY).forEach(function (r) { if (r.grade === grade) ids[r.id] = 1; });
    transfers_(FY, grade).forEach(function (t) { ids[t.id] = 1; });
    var t = read_('roster_' + (FY + 1)), c = t.head.indexOf('class');
    if (t.rows.length) {
      var col = t.rows.map(function (r) {
        var v = +r['class'];
        if (+r.grade === grade + 1 && ids[String(r.id8)]) { var k = old.indexOf(v); if (k >= 0) v = names[k]; }
        return [v];
      });
      t.sh.getRange(2, c + 1, col.length, 1).setValues(col); dirty_(t.name); // 1回で書く（行ごとに書くと遅い）
    }
    ensureCols_('decisions', TABLES_[1].head);
    var d = read_('decisions');
    writeCell_(d, d.rows.filter(function (r) { return r._r === dec._r; })[0], 'names', names.join(','));
    log_(by, 'classNames', nc);
    return { ok: true };
  });
});

// 行を消す（下の行から消すので行番号がずれない）
// 条件に合う行を消す。1行ずつ deleteRow すると行の数だけ呼び出しが要り、数年分で6分の上限に届くので、
// 残す行を書き戻し、余った末尾の行をまとめて消す（呼び出しは3回）
function removeRows_(name, pred) {
  var t = read_(name);
  if (!t.sh || !t.rows.length) return 0;
  var all = t.sh.getDataRange().getValues(), keep = [], n = 0;
  t.rows.forEach(function (r, i) { if (pred(r)) n++; else keep.push(all[i + 1]); });
  if (!n) return 0;
  var w = all[0].length;
  if (keep.length) { textCols_(t.sh, all[0].map(String), 2, keep.length); t.sh.getRange(2, 1, keep.length, w).setValues(keep); } // 詰めた行にも児童IDの列の書式を当てる
  t.sh.deleteRows(2 + keep.length, n);
  dirty_(name);
  return n;
}

// ===== 目安箱 =====
// 送った人は記録しない（書きやすさと、改善に送り主は要らないため）。名簿の名前・番号・メールが入っていれば断り、語を示して書き直してもらう
function allRosterNames_() {
  var out = [];
  rosterSheets_().forEach(function (fy) { rosterRows_(fy).forEach(function (r) { out.push(r.name); }); });
  read_('transfers').rows.concat(read_('reserve').rows).forEach(function (r) { if (r.name) out.push(String(r.name)); });
  return out;
}
function allRosterIds_() { var out = []; rosterSheets_().forEach(function (fy) { rosterRows_(fy).forEach(function (r) { out.push(r.id); }); }); return out; }
var apiSuggest_ = api_('apiSuggest', function (text, screen) {
  requireTeacher_();
  text = String(text == null ? '' : text).trim();
  if (!text) throw userError_('意見を書いてください');
  if (text.length > 2000) throw userError_('2000字までにしてください');
  var hits = CONFIG.piiHits(text, allRosterNames_(), allRosterIds_());
  if (hits.length) return { blocked: hits.slice(0, 10) };
  withLock_(function () {
    sheet_(db_(), 'suggestions', TABLES_[7].head);
    append_('suggestions', TABLES_[7].head, [{ at: new Date().toISOString(), screen: plainText_(String(screen || ''), 20), text: plainText_(text, 2000) }]);
  });
  return { ok: true };
});
var apiSuggestions_ = api_('apiSuggestions', function () {
  requireAdmin_();
  return read_('suggestions').rows.map(function (r) { return { at: String(r.at), screen: String(r.screen), text: String(r.text).replace(/^'/, '') }; });
});

// ===== 読み出しの記録 =====
// 機微な読み出しも log に残す（誰が何を見たかを後から確かめられるように）。教員の確認を兼ねる。
// 同じ人の同じ読み出しは10分に1回だけ書く（開き直すたびに行が増えないように）
function readLog_(action, n) {
  var by = requireTeacher_(), key = 'rl_' + by + '_' + action + '_' + n, c = CacheService.getScriptCache();
  try { if (c.get(key)) return by; } catch (e) { return by; }
  try { log_(by, action, n); c.put(key, '1', 600); } catch (e) { /* 記録に失敗しても読み出しは止めない */ }
  return by;
}
var apiReadLog_ = api_('apiReadLog', function () {
  requireAdmin_();
  var rows = read_('log').rows;
  return rows.slice(-200).reverse().map(function (r) { return { at: r.at instanceof Date ? r.at.toISOString() : String(r.at), by: String(r.by), action: String(r.action), n: String(r.n) }; });
});

// ===== 共有の状態と控え =====
// ファイルが所有者以外に見えるか：リンクの公開・編集者・閲覧者。見える相手の文を返す（空＝所有者だけ）
function sharedWith_(file) {
  var out = [];
  try {
    var acc = String(file.getSharingAccess());
    if (acc !== 'PRIVATE') out.push(acc === 'ANYONE' || acc === 'ANYONE_WITH_LINK' ? 'リンクを知る全員' : 'ドメインのリンクを知る人');
    var owner = ownerEmail_();
    file.getEditors().concat(file.getViewers()).forEach(function (u) { var e = String(u.getEmail()).toLowerCase(); if (e && e !== owner && out.indexOf(e) < 0) out.push(e); });
  } catch (e) { out.push('（確かめられませんでした）'); }
  return out;
}
var BACKUP_FOLDER = 'クラス替え（控え）', BACKUP_KEEP = 6;
function backupFolder_() { return folderByProp_('BACKUP_FOLDER_ID', BACKUP_FOLDER); }
// データの控え：スプレッドシートを丸ごと複製し、新しい順に BACKUP_KEEP 個だけ残す（個人情報の複製を増やしすぎない）
function backup_(why) {
  var id = PropertiesService.getScriptProperties().getProperty(DB_PROP);
  if (!id) return '';
  var folder = backupFolder_(), stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmmss');
  var copy = DriveApp.getFileById(id).makeCopy('クラス替え（控え）' + stamp + '_' + why, folder);
  var list = [], it = folder.getFiles();
  while (it.hasNext()) { var f = it.next(); if (String(f.getName()).indexOf('クラス替え（控え）') === 0) list.push(f); }
  list.sort(function (a, b) { return b.getDateCreated() - a.getDateCreated(); });
  list.slice(BACKUP_KEEP).forEach(function (f) { f.setTrashed(true); });
  return copy.getId();
}
// 控えを取る。失敗しても呼んだ処理（名簿の取り込み・記録の削除）は止めない。失敗はプロパティに残し、管理者のメニューで知らせる
// （ドライブの権限が承認されていない・市教委の設定で許されていない時に、名簿を一切入れられなくなるのを避ける）
function tryBackup_(why) {
  var props = PropertiesService.getScriptProperties();
  try { backup_(why); props.setProperty('BACKUP_ERR', ''); return ''; }
  catch (e) { var m = String(e && e.message || e).slice(0, 300); props.setProperty('BACKUP_ERR', new Date().toISOString() + ' ' + m); return '控えを取れませんでした（' + m.slice(0, 80) + '）'; }
}
// 動作確認：所有者がエディタで実行する。ドライブ・トリガーの権限の承認を求められ、控え・毎週のきっかけ・共有の読み取りが実機で動くかを返す
function selfTest() {
  editorOnly_();
  var out = [], t = function (label, fn) { try { var v = fn(); out.push('○ ' + label + (v ? '：' + v : '')); } catch (e) { out.push('✕ ' + label + '：' + String(e && e.message || e)); } };
  t('データのスプレッドシート', function () { return db_().getName(); });
  t('控え（ドライブにフォルダを作り、複製する）', function () { backup_('動作確認'); PropertiesService.getScriptProperties().setProperty('BACKUP_ERR', ''); return BACKUP_FOLDER; });
  t('タブのアイコン（ドライブに置いた画像）', function () { return ensureIcon_(); });
  t('毎週の控えのきっかけ', function () { ensureWeeklyTrigger_(); return ''; });
  t('転出入の予約のきっかけ（毎日5時台と20時台）', function () { ensureReserveTriggers_(); return ''; });
  t('覚えを先に作るきっかけ（平日の昼間、30分ごと）', function () { ensureWarmTrigger_(); var r = warm_(); return '表 ' + r.tables + '・値 ' + r.values + '・' + (r.ms / 1000).toFixed(1) + '秒'; });
  t('共有の状態の読み取り', function () { var s = sharedWith_(DriveApp.getFileById(PropertiesService.getScriptProperties().getProperty(DB_PROP))); return s.length ? '所有者以外にも見えます：' + s.join('、') : '所有者だけ'; });
  var msg = out.join('\n');
  console.log(msg);
  return msg;
}
// ===== 覚えを先に作る =====
// 朝一番・会議の前など、覚えが空の時に全員が一斉に開くと、全員がスプレッドシートを読みに行き、1回の処理が長くなって同時に動ける数（30）を超える。
// 平日の昼間は30分ごとに、学年を開く・メニューを開くのに要る表と値を読み直して覚え直す（覚えは1時間で切れるので、切れる前に置き直す）
var WARM_TABS_ = /^(roster|attrs)_\d{4}$|^pairs_\d{4}_-?\d+$|^(settings|incidents|incident_kids|decisions|pairs_carry|transfers|reserve)$/;
function warm_() {
  var t0 = Date.now(), FY = CONFIG.fiscalYear();
  resetCall_();
  var names = db_().getSheets().map(function (sh) { return sh.getName(); });
  var tabs = names.filter(function (n) { return WARM_TABS_.test(n); });
  var memos = ['_sheets', 'set:app', 'set:devices', 'set:devwin'], st = getSettingNow_('app', {});
  [FY, FY + 1].forEach(function (fy) { CONFIG.GRADES.forEach(function (g) { memos.push('set:ncls_' + fy + '_' + g); }); });
  (st.teachers || []).concat([{ email: ownerEmail_() }]).forEach(function (t) { var e = String(t.email || '').trim().toLowerCase(); if (e) memos.push('set:view_' + e); });
  var put = load_(tabs, memos, true) || {}, kb = 0, lim = TCACHE_CHUNK_ * TCACHE_MAX_;
  try { incidents_(null); } catch (e) { /* 要約は学年を開いた時にも作る */ } // 要約の無い事案があれば、ここで作って書いておく（朝一番に開く人が待たないように）
  Object.keys(put).forEach(function (k) { kb += put[k].length; });
  var big = Object.keys(SIZES_).sort(function (a, b) { return SIZES_[b] - SIZES_[a]; }).slice(0, 5).map(function (n) { return { name: n, kchars: Math.round(SIZES_[n] / 1000), over: SIZES_[n] > lim }; });
  return { tables: tabs.length, values: memos.length, kchars: Math.round(kb / 1000), ms: Date.now() - t0, big: big, limit: Math.round(lim / 1000) };
}
// 時刻のきっかけから呼ぶ（selfTest がきっかけを作る）。夜と土日は何もしない
function warmCache() {
  editorOnly_();
  var d = new Date(), h = d.getHours(), w = d.getDay();
  if (w === 0 || w === 6 || h < 6 || h >= 20) return 'skip';
  return JSON.stringify(warm_());
}
function ensureWarmTrigger_() {
  var has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'warmCache'; });
  if (!has) ScriptApp.newTrigger('warmCache').timeBased().everyMinutes(30).create();
}
// 管理者のボタン：今すぐ覚えを作る（会議の直前など）
var apiWarm_ = api_('apiWarm', function () { requireAdmin_(); return warm_(); });
// 負荷の試験の前に、覚えを空にする（朝一番と同じ状態で試す）。表は書き換えない
var apiProbeCold_ = api_('apiProbeCold', function () { requireAdmin_(); dirty_(); return { ok: true }; });

// 毎週の控え（setup が時刻のきっかけを作る）
function weeklyBackup() { editorOnly_(); tryBackup_('毎週'); try { pruneLog_(); } catch (e) { /* 控えは取れたので止めない */ } try { pruneReserve_(); } catch (e) { /* 同じ */ } }
function ensureWeeklyTrigger_() {
  var has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'weeklyBackup'; });
  if (!has) ScriptApp.newTrigger('weeklyBackup').timeBased().everyWeeks(1).onWeekDay(ScriptApp.WeekDay.SUNDAY).atHour(3).create();
}

// 今年度の名簿があるのに、クラス替えを決定していない学年（新1年〜5年）
function undecidedGrades_() {
  var FY = CONFIG.fiscalYear(), has = {};
  rosterRows_(FY).forEach(function (r) { has[r.grade] = 1; });
  return CONFIG.GRADES.filter(function (g) { return g <= 5 && has[g] && !decisionOf_(FY, g); });
}

// ===== 年度末の後片付け =====
// 記録（log）は1年より古い行を消す（毎週の控えのついでと、年度替わりのボタンから）。読み出しも残すので、放っておくと増え続ける
var LOG_KEEP_DAYS = 365;
function pruneLog_() {
  var limit = Date.now() - LOG_KEEP_DAYS * 86400000;
  return withLock_(function () { return removeRows_('log', function (r) { var t = new Date(r.at).getTime(); return t && t < limit; }); });
}
var apiPruneLog_ = api_('apiPruneLog', function () { var by = requireAdmin_(); var n = pruneLog_(); log_(by, 'pruneLog', n); return { n: n }; });
// 目安箱の意見を消す（読んでコピーした後に、管理者が消す）
var apiClearSuggestions_ = api_('apiClearSuggestions', function () {
  var by = requireAdmin_();
  var n = withLock_(function () { return removeRows_('suggestions', function () { return true; }); });
  log_(by, 'clearSuggestions', n);
  return { n: n };
});

// ===== 管理者への知らせ =====
// データ・スクリプト・控えのフォルダが所有者以外に共有されていないか。4〜5月は年度替わりの消し忘れも
var apiAdminStatus_ = api_('apiAdminStatus', function () {
  var email = requireTeacher_();
  if (!accessOf_(email).admin) return { warnings: [] };
  var w = [], id = PropertiesService.getScriptProperties().getProperty(DB_PROP);
  var chk = function (label, file) { var s = sharedWith_(file); if (s.length) w.push({ kind: 'share', text: label + 'が所有者以外にも見える状態です：' + s.slice(0, 5).join('、') + (s.length > 5 ? ' ほか' : '') + '。共有をやめてください（アプリの利用者の制限が効かなくなります）' }); };
  try { if (id) chk('データのスプレッドシート', DriveApp.getFileById(id)); } catch (e) { w.push({ kind: 'share', text: 'データのスプレッドシートの共有の状態を確かめられませんでした' }); }
  try { chk('このアプリのスクリプト', DriveApp.getFileById(ScriptApp.getScriptId())); } catch (e) { /* スクリプトの所在によっては読めない */ }
  try { var bid = PropertiesService.getScriptProperties().getProperty('BACKUP_FOLDER_ID'); if (bid) chk('控えのフォルダ', DriveApp.getFolderById(bid)); } catch (e) { }
  try { var pid = PropertiesService.getScriptProperties().getProperty('PHOTO_FOLDER_ID'); if (pid) chk('添付のフォルダ', DriveApp.getFolderById(pid)); } catch (e) { }
  var be = PropertiesService.getScriptProperties().getProperty('BACKUP_ERR');
  if (be) w.push({ kind: 'backup', text: 'データの控えが取れていません。所有者がスクリプトのエディタで selfTest を実行し、権限を承認してください（' + be.slice(0, 120) + '）' });
  var m = +Utilities.formatDate(new Date(), 'Asia/Tokyo', 'M');
  if (m === 3) {
    var und = undecidedGrades_();
    if (und.length) w.push({ kind: 'decide', text: '3月31日までにクラス替えを決定していない学年があります：' + und.map(CONFIG.gradeLabel).join('・') + '。4月1日を過ぎると、その学年は来年度の名簿が無いまま年度が替わります' });
  }
  if (m === 4 || m === 5) {
    var n = leaveCandidates_().length;
    if (n) w.push({ kind: 'purge', text: '卒業・転出して残す年数を過ぎた児童が' + n + '人います。設定の「年度替わり」で記録を消してください' });
  }
  return { warnings: w };
});

// ===== 設定 =====
// 項目の名前・頭文字・既定の重み、事案の種別、担任と学級、卒業・転出後に残す年数。正本は settings シートの app
function defaultSettings_() {
  var attrs = {};
  CONFIG.ATTRS.forEach(function (at) { attrs[at.k] = { label: at.label, s: at.s, w: at.w }; });
  return { attrs: attrs, types: CONFIG.INCIDENT_TYPES.slice(), teachers: [], keepYears: CONFIG.KEEP_YEARS_DEFAULT, incKeepYears: CONFIG.INC_KEEP_DEFAULT, slots: CONFIG.TIME_SLOTS.slice(), school: '', template: '' };
}
// 事案の種別：保存した一覧を使う。ただし「いざこざ」を足す前（typesV が 2 より前）に保存した一覧には、いざこざを先頭に足す（一度保存し直した後は、管理者の一覧のまま）
function typesOf_(s, d) {
  var t = s.types && s.types.length ? s.types.slice() : d.types;
  if (s.types && s.types.length && !(+s.typesV >= 2) && t.indexOf('いざこざ') < 0) t.unshift('いざこざ');
  return t;
}
function settings_() {
  var d = defaultSettings_(), s = getSetting_('app', {});
  return { attrs: Object.assign(d.attrs, s.attrs || {}), types: typesOf_(s, d),
    teachers: s.teachers || [], keepYears: s.keepYears == null || s.keepYears === '' ? d.keepYears : +s.keepYears || 0, incKeepYears: CONFIG.incKeep(s.incKeepYears),
    slots: s.slots && s.slots.length ? s.slots : d.slots, school: String(s.school || ''), template: String(s.template || ''), appName: String(s.appName && s.appName !== 'SSS' ? s.appName : 'CSS'), formalName: String(s.formalName || '児童理解支援システム'), gaiji: s.gaiji || {} };
}
var apiSettings_ = api_('apiSettings', function () { return settingsOf_(requireTeacher_()); });
function settingsOf_(email) {
  var s = settings_(), ac = accessOf_(email), me = { email: email, grade: 0, cls: -1, admin: ac.admin, owner: ac.owner, ownerEmail: ac.admin ? ownerEmail_() : '' };
  me.name = '';
  s.teachers.forEach(function (t) { if (String(t.email).toLowerCase() === email) { me.grade = +t.grade; me.cls = (+t.cls) - 1; me.name = String(t.name || ''); } });
  me.view = getSetting_('view_' + email, {});
  return { settings: s, me: me };
}
// 自分の名前（記録に出す）を登録する。利用者の一覧に自分の行が無ければ（所有者）、名前だけの行を足す
var apiSetMyName_ = api_('apiSetMyName', function (name) {
  var email = requireTeacher_(); name = safeText_(String(name || '').trim(), 20);
  if (!name) throw userError_('名前を入れてください');
  return withLock_(function () {
    var s = getSetting_('app', {}), list = s.teachers || [], hit = null;
    list.forEach(function (t) { if (String(t.email || '').toLowerCase() === email) hit = t; });
    if (hit) hit.name = name; else list.push({ email: email, name: name, grade: 0, cls: 0, admin: false });
    s.teachers = list; setSetting_('app', s);
    return { name: name };
  });
});
// 先生ごとの表示：メニューに出す・出さない、名簿の列の幅（cw：列のキー → px。24〜600、40列まで。送られなければ今の値を残す）
var apiSaveMyView_ = api_('apiSaveMyView', function (v) {
  var email = requireTeacher_(), o = {};
  ['rost', 'inc', 'split', 'recent', 'others'].forEach(function (k) { o[k] = !(v && v[k] === false); });
  withLock_(function () {
    var cw = v && v.cw && typeof v.cw === 'object' ? v.cw : getSetting_('view_' + email, {}).cw || {}, n = 0;
    // 名簿の列の幅（先生ごと。列の名前→px）。送られなければ前の幅を残す（メニューの表示だけの保存で消さない）
    var w2 = {};
    Object.keys(cw).forEach(function (k) { var w = Math.round(+cw[k]); if (n < 40 && /^[a-z][a-z0-9]{0,11}$/.test(k) && w >= 24 && w <= 600) { w2[k] = w; n++; } });
    if (n) o.cw = w2;
    setSetting_('view_' + email, o);
  });
  return o;
});
// 外字の置き換え表：外字（私用の文字 U+E000〜U+F8FF）1字 → 画面に出す字（1〜2字）。最大200組
function gaijiMap_(m) {
  var out = {}, n = 0;
  Object.keys(m || {}).forEach(function (k) {
    var c = k.codePointAt(0); if (n >= 200 || k.length !== 1 || !(c >= 0xE000 && c <= 0xF8FF)) return;
    var v = safeText_(m[k], 2); if (v) { out[k] = v; n++; }
  });
  return out;
}
// 名簿に出てくる外字を集める（管理者が置き換え表を埋めるため）。今年度・来年度の名簿の名前・よみから、外字1字ごとに使っている児童を3人まで
var apiGaijiFound_ = api_('apiGaijiFound', function () {
  requireAdmin_();
  var FY = CONFIG.fiscalYear(), found = {};
  [FY, FY + 1].forEach(function (fy) {
    rosterRows_(fy).forEach(function (r) {
      Array.from(String(r.name || '') + String(r.kana || '')).forEach(function (ch) {
        var c = ch.codePointAt(0); if (!(c >= 0xE000 && c <= 0xF8FF)) return;
        var f = found[ch] = found[ch] || { ch: ch, code: 'U+' + c.toString(16).toUpperCase(), n: 0, who: [] };
        f.n++; if (f.who.length < 3) f.who.push({ name: String(r.name), fy: fy, grade: r.grade, cls: r.cls });
      });
    });
  });
  return Object.keys(found).map(function (k) { return found[k]; }).sort(function (a, b) { return b.n - a.n; });
});
// 設定の文字から HTML の記号を落とす（画面の HTML にそのまま入る所があるため）
function safeText_(v, n) { return String(v == null ? '' : v).replace(/[<>&"'`]/g, '').trim().slice(0, n); }
var apiSaveSettings_ = api_('apiSaveSettings', function (s) {
  var by = requireAdmin_();
  if (!s || !s.attrs) throw userError_('設定が読めません');
  var clean = { attrs: {}, types: [], teachers: [], keepYears: Math.max(0, Math.min(6, +s.keepYears || 0)), incKeepYears: CONFIG.incKeep(s.incKeepYears),
    slots: (s.slots || []).map(function (t) { return safeText_(t, 20); }).filter(Boolean).slice(0, 30),
    school: String(s.school || '').trim().slice(0, 40), template: String(s.template || '').trim().slice(0, 300), appName: safeText_(s.appName, 12) || 'CSS', formalName: safeText_(s.formalName, 30) || '児童理解支援システム', gaiji: gaijiMap_(s.gaiji) };
  if (!clean.slots.length) clean.slots = CONFIG.TIME_SLOTS.slice();
  if (clean.template && !fileIdOf_(clean.template)) throw userError_('様式のファイルは、ドライブのファイルのURLを貼ってください');
  CONFIG.ATTRS.forEach(function (at) {
    var x = s.attrs[at.k] || {};
    var label = safeText_(x.label === undefined ? at.label : x.label, 20), ini = safeText_(x.s === undefined ? at.s : x.s, 1);
    if (!label || !ini) throw userError_('項目の名前と頭文字は空にできません');
    // 説明文：空の欄は既定の文に戻す
    var help = (at.help || []).map(function (d, i) { var t = safeText_(x.help && x.help[i] || '', 80); return t || d; });
    clean.attrs[at.k] = { label: label, s: ini, w: Math.max(0, Math.min(3, +x.w || 0)), help: help };
  });
  clean.types = (s.types || []).map(function (t) { return safeText_(t, 20); }).filter(Boolean).slice(0, 20);
  if (!clean.types.length) throw userError_('事案の種別を1つ以上入れてください');
  clean.typesV = 2; // この版の画面で保存した一覧（いざこざを足すかは管理者が決めた後）
  clean.teachers = (s.teachers || []).filter(function (t) { return t && String(t.email || '').trim(); }).map(function (t) {
    var e = String(t.email).trim().toLowerCase(), at = e.lastIndexOf('@');
    if (at <= 0 || e.slice(at + 1) !== CONFIG.TEACHER_DOMAIN || /^\d{8}$/.test(e.slice(0, at))) throw userError_('教員のメールではありません：' + e.slice(0, 60));
    return t;
  }).map(function (t) {
    return { email: String(t.email).trim().toLowerCase(), name: safeText_(t.name || '', 20), grade: +t.grade || 0, cls: +t.cls || 0, admin: !!t.admin };
  });
  // 項目名はシートの見出しになるので、重ならないこと・ほかの列名と紛れないことを確かめる
  var seen = {};
  CONFIG.ATTRS.forEach(function (at) {
    var l = clean.attrs[at.k].label;
    if (seen[l]) throw userError_('項目の名前が重なっています：' + l);
    if (/^(id8|sp|spn|memo|sib|k\d+)$/i.test(l) || /_(内容|事案番号)$/.test(l)) throw userError_('この項目の名前は使えません：' + l);
    seen[l] = 1;
  });
  var incBefore = settings_().incKeepYears; // 事案の年数を変えた時は、記録に新しい年数を残す（短くすると消せる児童が増えるため）
  withLock_(function () {
    var before = attrLabels_(), mapBefore = attrLogicMap_(), hist = getSetting_('attr_hist', {}), renamed = false;
    CONFIG.ATTRS.forEach(function (at) {
      if (before[at.k] === clean.attrs[at.k].label) return;
      renamed = true; var h = hist[at.k] = hist[at.k] || [];
      if (h.indexOf(before[at.k]) < 0) h.push(before[at.k]); // 改名の前の名前を残す（控えから戻した表の見出しも読めるように）
    });
    setSetting_('app', clean); log_(by, 'saveSettings', 0);
    if (renamed) { setSetting_('attr_hist', hist); relabelAttrSheets_(mapBefore); log_(by, 'renameAttrs', 0); } // 全年度の見出しを新しい名前に
    if (clean.incKeepYears !== incBefore) log_(by, 'incKeepYears', clean.incKeepYears);
  });
  return clean;
});

// ===== 年度替わり：卒業・転出した児童の記録を消す =====
function sheetNames_() {
  if (LOCKED_) return db_().getSheets().map(function (sh) { return sh.getName(); });
  if (!SETMEM_.hasOwnProperty('_sheets')) load_([], ['_sheets']);
  return JSON.parse(SETMEM_._sheets || '[]');
}
function rosterSheets_() {
  return sheetNames_().filter(function (n) { return /^roster_\d{4}$/.test(n); })
    .map(function (n) { return +n.slice(7); }).sort();
}
// 今年度（と来年度）の名簿にいない児童。最後にいた年度から keepYears 年度を過ぎたものだけ
var apiLeaveCandidates_ = api_('apiLeaveCandidates', function () { requireAdmin_(); return leaveCandidates_(); });
function leaveCandidates_() {
  var FY = CONFIG.fiscalYear(), st = settings_(), keep = st.keepYears, incKeep = st.incKeepYears, now = {}, last = {};
  [FY, FY + 1].forEach(function (fy) { rosterRows_(fy).forEach(function (r) { now[r.id] = 1; }); });
  rosterSheets_().forEach(function (fy) {
    if (fy >= FY) return;
    rosterRows_(fy).forEach(function (r) { last[r.id] = { id: r.id, name: r.name, fy: fy, grade: r.grade, cls: r.cls, no: r.no }; });
  });
  var cnt = {};
  incidents_(null, true).forEach(function (x) { x.ids.forEach(function (id) { cnt[id] = (cnt[id] || 0) + 1; }); });
  return Object.keys(last).filter(function (id) { return !now[id] && CONFIG.purgeable(last[id].fy, FY, keep, !!cnt[id], incKeep); }).map(function (id) {
    var x = last[id]; x.reason = x.grade === 6 ? '卒業' : x.grade === 0 ? '入学せず' : '転出'; x.incidents = cnt[id] || 0; return x;
  }).sort(function (a, b) { return a.fy - b.fy || a.grade - b.grade || a.cls - b.cls || a.no - b.no; });
}
// 消す：名簿・配慮項目・つける離す・持ち越し・事案との結び付き・案の割り当てから、その児童の行を消す。
// 結び付く児童がいなくなった事案は、名前とURLを消して削除済みにする。元に戻せない
var apiPurge_ = api_('apiPurge', function (ids) {
  var by = requireAdmin_();
  if (!ids || !ids.length) throw userError_('消す児童を選んでください');
  var bkErr = tryBackup_('記録を消す前');
  var FY = CONFIG.fiscalYear(), set = {}, now = {};
  [FY, FY + 1].forEach(function (fy) { rosterRows_(fy).forEach(function (r) { now[r.id] = 1; }); });
  ids.forEach(function (id) { if (now[id]) throw userError_('今年度の名簿にいる児童は消せません'); set[String(id)] = 1; });
  // 画面の候補と同じ規則をサーバーでも確かめる（事案に関わった児童は設定の事案の年数より前に消さない）
  var st = settings_(), keep = st.keepYears, incKeep = st.incKeepYears, lastFy = {}, inc = {};
  rosterSheets_().forEach(function (fy) { if (fy < FY) rosterRows_(fy).forEach(function (r) { if (set[r.id]) lastFy[r.id] = fy; }); });
  incidents_(null, true).forEach(function (x) { x.ids.forEach(function (id) { inc[id] = 1; }); });
  ids.forEach(function (id) {
    if (lastFy[id] == null) throw userError_('過去の名簿にいない児童は消せません（' + id + '）');
    if (!CONFIG.purgeable(lastFy[id], FY, keep, !!inc[id], incKeep)) throw userError_('残す年数を過ぎていない児童は消せません（事案に関わった児童は卒業・転出から' + Math.max(keep, incKeep) + '年度）');
  });
  return withLock_(function () {
    var n = 0;
    db_().getSheets().map(function (sh) { return sh.getName(); }).forEach(function (name) {
      if (/^(roster|attrs)_\d{4}$/.test(name)) n += removeRows_(name, function (r) { return set[String(r.id8)]; });
      else if (/^pairs_/.test(name)) removeRows_(name, function (r) { return set[String(r.a)] || set[String(r.b)]; });
    });
    removeRows_('incident_kids', function (r) { return set[String(r.id8)]; });
    removeRows_('transfers', function (r) { return set[String(r.id8)]; });
    removeRows_('left', function (r) { return set[String(r.id8)]; });
    removeRows_('reserve', function (r) { return set[String(r.id8)]; });
    var left = {};
    read_('incident_kids').rows.forEach(function (r) { left[r.inc_id] = 1; });
    var t = readNow_('incidents', true), touched = []; // 関係図・報告書の本文も直すので、本文の列まで読む
    t.rows.forEach(function (r) {
      if (!r.deleted && r.inc_id !== '' && !left[r.inc_id]) { writeCell_(t, r, 'title', ''); writeCell_(t, r, 'url', ''); if (t.head.indexOf('detail') >= 0) writeCell_(t, r, 'detail', ''); if (t.head.indexOf('report') >= 0) writeCell_(t, r, 'report', ''); writeCell_(t, r, 'deleted', new Date().toISOString()); }
      // 関係図からも消した児童を外す（残った児童の関係図は、その児童のいない形で残す）
      if (r.diagram) {
        var dg; try { dg = JSON.parse(String(r.diagram)); } catch (e) { dg = null; }
        if (dg && (dg.nodes || []).some(function (nd) { return set[String(nd.id)]; })) {
          dg.nodes = dg.nodes.filter(function (nd) { return !set[String(nd.id)]; });
          writeCell_(t, r, 'diagram', r.diagram = left[r.inc_id] ? JSON.stringify(Engine.normDiagram(dg)) : '');
          touched.push(r);
        }
      }
      // 残った事案の、被害児童ごとの欄（様式Ⅱ）から消した児童の分を外す
      if (left[r.inc_id] && r.report) {
        var rp; try { rp = JSON.parse(String(r.report)); } catch (e) { rp = null; }
        if (rp && rp.s2v && Object.keys(rp.s2v).some(function (id) { return set[id]; })) {
          Object.keys(rp.s2v).forEach(function (id) { if (set[id]) delete rp.s2v[id]; });
          writeCell_(t, r, 'report', r.report = JSON.stringify(rp));
          touched.push(r);
        }
      }
    });
    // 関係図・報告書を直した事案は、一覧の要約も作り直す（ゴミ箱の事案は要約を使わない）
    if (t.head.indexOf('meta') >= 0) touched.forEach(function (r) { if (left[r.inc_id] && !r.deleted) writeCell_(t, r, 'meta', JSON.stringify(incMetaRow_(r))); });
    // 設定に入っている児童の値：案の割り当て、クラス分けテストの点数、事案の書きかけ（消した児童が入っていれば書きかけごと捨てる）
    read_('settings').rows.forEach(function (r) {
      var key = String(r.key), v; try { v = JSON.parse(r.json); } catch (e) { return; } // 読めない行は飛ばす（ほかの行の掃除は続ける）
      if (!v) return;
      var ch = false;
      if (/^plans_/.test(key)) {
        (v.plans || []).forEach(function (p) {
          Object.keys(p.assign || {}).forEach(function (id) { if (set[id]) { delete p.assign[id]; ch = true; } });
          var l0 = (p.locks || []).length; p.locks = (p.locks || []).filter(function (id) { return !set[id]; }); if (p.locks.length !== l0) ch = true;
        });
        (v.makes || []).concat(v.roots || []).forEach(function (m) { Object.keys(m.fix || {}).forEach(function (id) { if (set[id]) { delete m.fix[id]; ch = true; } }); }); // 作り方だけの固定
        if (ch) setSetting_(key, v);
      } else if (/^scores_/.test(key)) {
        Object.keys(v.s || {}).forEach(function (id) { if (set[id]) { delete v.s[id]; ch = true; } });
        if (ch) setSetting_(key, v);
      } else if (key === 'nottwin') {
        var nt = (v.p || []).filter(function (k) { return !k.split(':').some(function (id) { return set[id]; }); });
        if (nt.length !== (v.p || []).length) setSetting_(key, nt.length ? { p: nt } : null);
      } else if (/^incdraft_/.test(key)) {
        var js = String(r.json);
        if (Object.keys(set).some(function (id) { return js.indexOf('"' + id + '"') >= 0; })) setSetting_(key, null);
      }
    });
    // やめた「AI用の書き出し」の対応表（記号と児童ID）が残っていれば、表ごと消す
    var aix = db_().getSheetByName('ai_exports'); if (aix) { db_().deleteSheet(aix); dirty_('ai_exports'); dirty_('_sheets'); }
    log_(by, 'purge', ids.length);
    return { kids: ids.length, rows: n };
  });
});

// 名簿を入れる（PR③で画面を作るまでの間、所有者がスクリプトエディタから呼ぶ）
// rows: [[id8, name, kana, 性別, 学年, 組, 番号], ...]
function importRoster(fy, rows) {
  editorOnly_();
  sheet_(db_(), 'roster_' + fy, ROSTER_HEAD);
  sheet_(db_(), 'attrs_' + fy, attrsHead_());
  append_('roster_' + fy, ROSTER_HEAD, rows.map(function (r) {
    return { id8: String(r[0]), name: r[1], kana: r[2], sex: r[3], grade: +r[4], 'class': +r[5], no: +r[6] };
  }));
  return rows.length;
}

// ===== 画面から呼ぶ関数の入口 =====
// GAS は google.script.run に「function 名前() {}」と宣言した関数しか出さない（var に入れた関数は画面から見えない）。
// 中身は上の apiXxx_（api_ で包んだもの）で、ここではそれを呼ぶだけ。新しい api を足したら、ここにも1行足す
function apiDevices() { return apiDevices_.apply(null, arguments); }
function apiOpenDeviceWindow() { return apiOpenDeviceWindow_.apply(null, arguments); }
function apiCloseDeviceWindow() { return apiCloseDeviceWindow_.apply(null, arguments); }
function apiRevokeDevice() { return apiRevokeDevice_.apply(null, arguments); }
function apiListGrades() { return apiListGrades_.apply(null, arguments); }
function apiBoot() { return apiBoot_.apply(null, arguments); }
function apiAddTransfer() { return apiAddTransfer_.apply(null, arguments); }
function apiRemoveTransfer() { return apiRemoveTransfer_.apply(null, arguments); }
function apiSavePairs() { return apiSavePairs_.apply(null, arguments); }
function apiImportRoster() { return apiImportRoster_.apply(null, arguments); }
function apiSetScores() { return apiSetScores_.apply(null, arguments); }
function apiSetAttr() { return apiSetAttr_.apply(null, arguments); }
function apiSavePlans() { return apiSavePlans_.apply(null, arguments); }
function apiFetchTitle() { return apiFetchTitle_.apply(null, arguments); }
function apiAddIncident() { return apiAddIncident_.apply(null, arguments); }
function apiUpdateIncident() { return apiUpdateIncident_.apply(null, arguments); }
function apiExportReport() { return apiExportReport_.apply(null, arguments); }
function apiSaveDraft() { return apiSaveDraft_.apply(null, arguments); }
function apiLoadDraft() { return apiLoadDraft_.apply(null, arguments); }
function apiAllIncidents() { return apiAllIncidents_.apply(null, arguments); }
function apiIncident() { return apiIncident_.apply(null, arguments); }
function apiSearchIncidents() { return apiSearchIncidents_.apply(null, arguments); }
function apiFamilies() { return apiFamilies_.apply(null, arguments); }
function apiTwinSave() { return apiTwinSave_.apply(null, arguments); }
function apiReserveList() { return apiReserveList_.apply(null, arguments); }
function apiReserveSave() { return apiReserveSave_.apply(null, arguments); }
function apiReserveCancel() { return apiReserveCancel_.apply(null, arguments); }
function apiReserveRun() { return apiReserveRun_.apply(null, arguments); }
function apiSchoolKids() { return apiSchoolKids_.apply(null, arguments); }
function apiSibKids() { return apiSibKids_.apply(null, arguments); }
function apiSchoolIncidents() { return apiSchoolIncidents_.apply(null, arguments); }
function apiDecide() { return apiDecide_.apply(null, arguments); }
function apiUndoDecide() { return apiUndoDecide_.apply(null, arguments); }
function apiSetClassNames() { return apiSetClassNames_.apply(null, arguments); }
function apiReadLog() { return apiReadLog_.apply(null, arguments); }
function apiAdminStatus() { return apiAdminStatus_.apply(null, arguments); }
function apiSettings() { return apiSettings_.apply(null, arguments); }
function apiSaveSettings() { return apiSaveSettings_.apply(null, arguments); }
function apiLeaveCandidates() { return apiLeaveCandidates_.apply(null, arguments); }
function apiPurge() { return apiPurge_.apply(null, arguments); }
function apiSuggest() { return apiSuggest_.apply(null, arguments); }
function apiSuggestions() { return apiSuggestions_.apply(null, arguments); }
function apiPruneLog() { return apiPruneLog_.apply(null, arguments); }
function apiClearSuggestions() { return apiClearSuggestions_.apply(null, arguments); }
function apiRemoveKids() { return apiRemoveKids_.apply(null, arguments); }
function apiSetMails() { return apiSetMails_.apply(null, arguments); }
function apiSetKidClass() { return apiSetKidClass_.apply(null, arguments); }
function apiLeftKids() { return apiLeftKids_.apply(null, arguments); }
function apiRestoreKid() { return apiRestoreKid_.apply(null, arguments); }
function apiUpdateKid() { return apiUpdateKid_.apply(null, arguments); }
function apiRosterYears() { return apiRosterYears_.apply(null, arguments); }
function apiTrashIncident() { return apiTrashIncident_.apply(null, arguments); }
function apiTrashList() { return apiTrashList_.apply(null, arguments); }
function apiRestoreIncident() { return apiRestoreIncident_.apply(null, arguments); }
function apiEmptyTrash() { return apiEmptyTrash_.apply(null, arguments); }
function apiSaveMyView() { return apiSaveMyView_.apply(null, arguments); }
function apiSetAttrs() { return apiSetAttrs_.apply(null, arguments); }
function apiSetClassCount() { return apiSetClassCount_.apply(null, arguments); }
function apiUpdateKids() { return apiUpdateKids_.apply(null, arguments); }
function apiGaijiFound() { return apiGaijiFound_.apply(null, arguments); }
function apiMenu() { return apiMenu_.apply(null, arguments); }
function apiPerf() { return apiPerf_.apply(null, arguments); }
function apiWarm() { return apiWarm_.apply(null, arguments); }
function apiProbeCold() { return apiProbeCold_.apply(null, arguments); }
function apiAddPhoto() { return apiAddPhoto_.apply(null, arguments); }
function apiRemovePhoto() { return apiRemovePhoto_.apply(null, arguments); }
function apiPhoto() { return apiPhoto_.apply(null, arguments); }
function apiSetMyName() { return apiSetMyName_.apply(null, arguments); }
