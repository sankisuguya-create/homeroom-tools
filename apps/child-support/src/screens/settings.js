// 設定：年に1回だけ触るもの（配慮項目・担任と学級・事案の種別・年度替わり）。
// 項目の色と形は位置（k1〜k10）ごとに固定。変えられるのは名前・頭文字・既定の重みだけ（識別の検証を崩さないため）。
(function (g) {
  'use strict';
  var App = g.App, C = g.CONFIG;
  var T = { tab: 'attrs', s: null, orig: null, cand: null, pick: {}, help: {}, open: {} };

  // 読み込んだ設定を画面の設定に反映する（項目の名前・頭文字・既定の重み、事案の種別）
  // 説明文の既定（config.js の help）。設定で空にした欄はこれに戻る
  var DEF_HELP = {};
  C.ATTRS.forEach(function (at) { DEF_HELP[at.k] = (at.help || []).slice(); });
  function helpOf(at, x) { var d = DEF_HELP[at.k], h = x && x.help || []; return d.map(function (t, i) { return h[i] ? String(h[i]) : t; }); }
  // 設定の文字は画面の HTML にそのまま入る所が多いので、HTML の記号を読み込む時に落とす（サーバーでも保存の時に落とす）
  var safe = function (v) { return String(v == null ? '' : v).replace(/[<>&"'`]/g, ''); };
  App.applySettings = function (s) {
    App.settings = s;
    if (App.st && App.st.data && App.normKids) App.normKids(App.st.data); // 外字の置き換え表を直したら、開いている学年の名前にもすぐ効かせる
    var an = safe(s.appName || 'CSS'), h = document.getElementById('appname'); if (h) h.textContent = an; document.title = an; // 画面の左上とタブの名前
    App.fullName = an + '（' + safe(s.formalName || '児童理解支援システム') + '）';
    C.ATTRS.forEach(function (at) { var x = s.attrs && s.attrs[at.k]; if (x) { at.label = safe(x.label); at.s = safe(x.s); at.w = +x.w; } at.help = helpOf(at, x).map(safe); });
    if (s.types && s.types.length) C.INCIDENT_TYPES = s.types.map(safe).filter(Boolean);
    if (s.slots && s.slots.length) C.TIME_SLOTS = s.slots.map(safe).filter(Boolean);
  };

  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  // ===== 画面の骨組み：左の列（アイコン＋今の状態の1行）と右の中身。保存は右下の帯でまとめて（利用者の判断 2026-12） =====
  // 線のアイコン（24×24）。色は付けない（児童の目を引かない・色は配慮項目の印だけに使う）
  var ICON = {
    attrs: '<rect x="3" y="4" width="7" height="7" rx="1"/><circle cx="17.5" cy="7.5" r="3.5"/><path d="M3 20l3.5-6 3.5 6z"/><path d="M14 14h7v6h-7z"/>',
    types: '<path d="M6 3h9l4 4v14H6z"/><path d="M9 11h7M9 15h7M9 7h4"/>',
    names: '<path d="M4 20V6l4-2 4 2v14"/><path d="M14 20h6M17 10v10M14 10h6"/>',
    teachers: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-4 3.4-6 6.5-6s5.7 2 6.5 6"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14c3 0 4.8 2 5.5 5"/>',
    devices: '<rect x="4" y="5" width="16" height="11" rx="1"/><path d="M2 19h20"/>',
    year: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/><path d="M9 15l2 2 4-4"/>',
    log: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    sugg: '<path d="M4 5h16v11H9l-5 4z"/>',
    view: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'
  };
  function ico(k) { return '<svg class="sxi" viewBox="0 0 24 24" aria-hidden="true">' + ICON[k] + '</svg>'; }
  // 目的ごとの帯（上から：毎年見直すきまり → 人と端末 → 年に1回と点検 → 自分の画面だけ）
  var NAV = [['学校のきまり', ['attrs', 'types', 'names']], ['人と端末', ['teachers', 'devices']], ['年に1回・点検', ['year', 'log', 'sugg']], ['自分の画面だけ', ['view']]];
  var NAME = { attrs: '配慮項目', types: '事案と報告書', names: '名前と外字', teachers: '利用者と担任', devices: '端末', year: '年度替わり', log: '記録', sugg: '目安箱', view: '表示' };
  var EDIT = { attrs: 1, types: 1, names: 1, teachers: 1, year: 1 }; // 右下の帯で保存する項目（ほかは押した時にすぐ効く操作だけ）
  // 左の列の2行目：開かなくても分かる今の状態。注意が要る時だけ赤
  function status(k) {
    var s = T.s, n;
    if (k === 'attrs') { n = C.ATTRS.filter(function (at) { return +s.attrs[at.k].w === C.MUST; }).length; return [C.ATTRS.length + '項目' + (n ? '・必 ' + n : '')]; }
    if (k === 'types') return ['種別 ' + s.types.filter(function (x) { return String(x).trim(); }).length + '・時間帯 ' + (s.slots || C.TIME_SLOTS).filter(function (x) { return String(x).trim(); }).length + (s.template ? '' : '・様式なし')];
    if (k === 'names') { n = Object.keys(s.gaiji || {}).length; return [(s.appName || 'CSS') + (n ? '・外字 ' + n : '')]; }
    if (k === 'teachers') return [s.teachers.length + '人・管理者 ' + s.teachers.filter(function (t) { return t.admin; }).length];
    if (k === 'devices') return !T.dev ? ['登録した端末だけ開ける'] : T.dev.window ? ['受付中', 1] : T.dev.list.length ? [T.dev.list.length + '台を登録'] : ['0台（制限なし）'];
    if (k === 'year') return !T.cand ? ['年度末〜5月'] : T.cand.length ? ['消す候補 ' + T.cand.length + '人', 1] : ['消す候補なし'];
    if (k === 'log') return ['誰がいつ何をしたか'];
    if (k === 'sugg') return [T.sugg ? T.sugg.length + '件' : '届いた意見'];
    var cur = App.iconScale(), x = App.ICON_SCALES.filter(function (y) { return y.v === cur; })[0];
    return ['アイコン ' + (x ? x.label : '')];
  }
  // 説明は「？」を押した時だけ出す（取り返せない操作の説明だけは常に出す）。開閉はタブを替えても覚える
  function q(id) { return '<button class="sxq" data-help="' + id + '" aria-expanded="' + !!T.help[id] + '" aria-label="説明"></button>'; }
  function qbox(id, html) { return T.help[id] ? '<div class="sxhelp">' + html + '</div>' : ''; }
  function head(lead) { return '<h2 class="sxh">' + NAME[T.tab] + '</h2>' + (lead ? '<p class="sxlead">' + lead + '</p>' : ''); }
  function box(id, title, body, help) { return '<section class="sxbox"><h3>' + title + (help ? q(id) : '') + '</h3>' + (help ? qbox(id, help) : '') + body + '</section>'; }
  // 保存していない変更の数：読み込んだ設定と今の設定を、値1つずつ比べる
  function flat(o, p, out) {
    if (Array.isArray(o) && o.some(function (x) { return x && typeof x === 'object'; })) { out[p + '#n'] = String(o.length); o.forEach(function (x, i) { flat(x, p + '.' + i, out); }); }
    else if (o && typeof o === 'object' && !Array.isArray(o)) Object.keys(o).forEach(function (k) { flat(o[k], p + '.' + k, out); });
    else out[p] = Array.isArray(o) ? o.map(function (x) { return String(x).trim(); }).filter(Boolean).join('\n') : String(o == null ? '' : o);
    return out;
  }
  function changes() {
    if (!T.s || !T.orig) return 0;
    var a = flat(T.orig, '', {}), b = flat(T.s, '', {}), n = 0, seen = {};
    Object.keys(a).concat(Object.keys(b)).forEach(function (k) { if (seen[k]) return; seen[k] = 1; if ((a[k] || '') !== (b[k] || '')) n++; });
    return n;
  }
  function saveBar() {
    if (!(App.me && App.me.admin)) return '';
    var n = changes();
    if (!n && !EDIT[T.tab]) return '';
    return '<div class="sxsave' + (n ? '' : ' clean') + '" id="sxsave"><span class="sxcount">' + (n ? '保存していない変更 <b>' + n + '件</b>' : '変更はありません') + '</span>' +
      '<button class="btn" id="sundo"' + (n ? '' : ' disabled') + '>元に戻す</button><button class="btn primary" id="ssave"' + (n ? '' : ' disabled') + '>保存する</button></div>';
  }
  // 文字を打つたびに画面を作り直さない：保存の帯と左の列の状態だけを書き換える
  function refresh() {
    var el = App.$('sxsave'), h = saveBar();
    if (el) el.outerHTML = h || ''; else if (h) App.$('main').insertAdjacentHTML('beforeend', h);
    var nv = document.querySelector('.sxnav'); if (nv) nv.innerHTML = navHtml();
  }
  function navHtml() {
    var admin = !!(App.me && App.me.admin);
    return NAV.filter(function (g) { return admin || g[1][0] === 'view'; }).map(function (g) {
      return '<div class="sxgrp">' + g[0] + '</div>' + g[1].map(function (k) {
        var st = status(k);
        return '<button class="sxnv" data-stab="' + k + '" aria-current="' + (T.tab === k) + '">' + ico(k) + '<span class="sxt">' + NAME[k] + '</span><span class="sxs' + (st[1] ? ' warn' : '') + '">' + App.esc(st[0]) + '</span></button>';
      }).join('');
    }).join('');
  }
  function render() {
    var admin = !!(App.me && App.me.admin);
    if (!admin) T.tab = 'view'; // 学校の設定を変えられるのは管理者だけ（サーバーでも断る）
    var body = T.tab === 'attrs' ? attrsTab() : T.tab === 'teachers' ? teachersTab() : T.tab === 'types' ? typesTab() : T.tab === 'names' ? namesTab() :
      T.tab === 'view' ? viewTab(admin) : T.tab === 'sugg' ? suggTab() : T.tab === 'devices' ? devTab() : T.tab === 'log' ? logTab() : yearTab();
    // 版：学校の GAS に貼った版がどれかを、この印で GitHub の dist と照らせる（git log -S で探せる）
    App.$('main').innerHTML = '<div class="sxw"><nav class="sxnav" aria-label="設定の項目">' + navHtml() + '</nav><div class="sxmain">' + body +
      '<p class="note sxver">版：' + App.esc(App.buildLabel()) + '</p></div></div>' + saveBar();
  }

  // 配慮項目：1項目1行（印・名前・既定の重み）。「くわしく」で名前・頭文字・説明文を開く
  function attrsTab() {
    var esc = App.esc, s = T.s;
    return head('名前と、クラス分けの案を作る時の初めの重み。') + box('aw', '項目と既定の重み', C.ATTRS.map(function (at) {
      var x = s.attrs[at.k], prev = { sh: at.sh, c: at.c, t: at.t, label: x.label, s: x.s }, open = !!T.open[at.k];
      return '<div class="sxar"><span class="sxmk">' + App.mark(prev, 1) + '</span><span class="sxnm">' + esc(x.label) + '</span>' +
        '<div class="lvs">' + C.LEVEL_NAMES.map(function (n, lv) { return '<button class="lv' + (lv === C.MUST ? ' must' : '') + '" data-aw="' + at.k + ':' + lv + '" aria-pressed="' + (+x.w === lv) + '">' + n + '</button>'; }).join('') + '</div>' +
        '<button class="btn sxopen" data-aopen="' + at.k + '" aria-expanded="' + open + '">' + (open ? '閉じる ▲' : 'くわしく ▼') + '</button></div>' +
        (open ? '<div class="sxdet"><label>名前</label><input data-al="' + at.k + '" value="' + esc(x.label) + '" maxlength="20">' +
          '<label>頭文字</label><input data-as="' + at.k + '" value="' + esc(x.s) + '" maxlength="1" class="sxone">' +
          helpOf(at, x).map(function (t, i) {
            return '<label>' + (i === 0 ? '見出し' : App.mark(prev, i) + ' の説明') + '</label><input data-ah="' + at.k + ':' + i + '" value="' + esc(t) + '" maxlength="80" placeholder="' + esc(DEF_HELP[at.k][i]) + '">';
          }).join('') + '</div>' : '');
    }).join(''), '重みは、クラス分けの案を作る時の初めの値です。「必」は必ず守る条件になります。説明文は、アイコンにカーソルを合わせると出ます。空にすると既定の文に戻ります。色と形は項目の位置ごとに決まっていて変えられません（見分けやすさを確かめた組み合わせのため）。保存した値は、次に画面を開いた時から使われます。');
  }
  // 利用者と担任：所有者は固定の1行。役割は区切りボタン（一般／管理者）
  function teachersTab() {
    var esc = App.esc, s = T.s, owner = App.me.ownerEmail || 'スクリプトの所有者';
    return head('一覧にいる教員だけが開けます。') +
      '<div class="sxstats"><div class="sxstat"><b>' + s.teachers.length + '</b><span>利用者</span></div><div class="sxstat"><b>' + s.teachers.filter(function (t) { return t.admin; }).length + '</b><span>管理者</span></div></div>' +
      box('tu', '一覧', '<table class="r sxtab"><thead><tr><th style="text-align:left">教員のメール</th><th style="text-align:left">名前</th><th>担任</th><th>役割</th><th></th></tr></thead><tbody>' +
        (s.teachers.some(function (t) { return String(t.email).toLowerCase() === String(owner).toLowerCase(); }) ? '' : '<tr><td style="text-align:left">' + esc(owner) + '</td><td></td><td>—</td><td><span class="sxrole">★ 所有者</span></td><td></td></tr>') +
        s.teachers.map(function (t, i) {
          return '<tr><td style="text-align:left"><input data-te="' + i + '" value="' + esc(t.email) + '" class="sxmail" aria-label="教員のメール"></td>' +
            '<td style="text-align:left"><input data-tn="' + i + '" value="' + esc(t.name || '') + '" class="sxname" maxlength="20" placeholder="例：山田" aria-label="名前（記録に出す）"></td>' +
            '<td><select data-tg="' + i + '" aria-label="学年">' + [0, 1, 2, 3, 4, 5, 6].map(function (gr) { return '<option value="' + gr + '"' + (+t.grade === gr ? ' selected' : '') + '>' + (gr ? gr + '年' : '—') + '</option>'; }).join('') + '</select> ' +
            '<select data-tc="' + i + '" aria-label="組">' + [0, 1, 2, 3, 4].map(function (k) { return '<option value="' + k + '"' + (+t.cls === k ? ' selected' : '') + '>' + (k ? k + '組' : '—') + '</option>'; }).join('') + '</select></td>' +
            '<td><div class="lvs"><button class="lv" data-trole="' + i + ':0" aria-pressed="' + !t.admin + '">一般</button><button class="lv" data-trole="' + i + ':1" aria-pressed="' + !!t.admin + '">管理者</button></div></td>' +
            '<td><button class="btn" data-tdel="' + i + '">削除</button></td></tr>';
        }).join('') + '</tbody></table><div class="rbar sxacts"><button class="btn" id="tadd">＋ 追加</button>' +
        (App.me && !s.teachers.some(function (t) { return t.email === App.me.email; }) ? '<button class="btn" id="tme">＋ 自分（' + esc(App.me.email) + '）</button>' : '') + '</div>',
        'メールのドメインは市内共通なので、一覧に無い人は他校の職員でも断ります。所有者（' + esc(owner) + '）は一覧に無くても開けます。管理者は、設定の変更と、卒業・転出した児童の記録の削除ができます。学年と組を入れると、開いた時にその学年・学級を選んだ状態になります。');
  }
  // 事案と報告書：事案を登録する時の選択肢と、市教委への報告書の様式
  function typesTab() {
    var esc = App.esc, s = T.s;
    return head('事案を登録する時の選択肢。1行に1つ。') +
      '<div class="sxcols">' + box('ty', '事案の種別', '<textarea id="types" rows="8">' + esc(s.types.join('\n')) + '</textarea>') +
      box('sl', '時間帯', '<textarea id="slots" rows="12">' + esc((s.slots || C.TIME_SLOTS).join('\n')) + '</textarea>', '学校の時程。上から時刻の順に。記録の行の左で選びます。') + '</div>' +
      box('rp', '市教委への報告書', '<label class="sxrow"><span>学校名</span><input id="school" value="' + esc(s.school || '') + '" maxlength="40" placeholder="例：高木北小"></label>' +
        '<label class="sxrow"><span>様式のファイル</span><input id="tmpl" value="' + esc(s.template || '') + '" placeholder="drive.google.com/file/d/… を貼る" class="sxwide"></label>',
        '学校名は様式の「学校名」の欄に入ります。様式は、市教委から配られた Excel を<b>スプレッドシートに変換せずに</b>ドライブに置き、そのURLを貼ります。様式が変わったら、新しいファイルのURLに貼り替えます（セルの位置が変わった時は、プログラムの設定 config.js の REPORT を直す必要があります）。');
  }
  // 名前と外字：画面に出すアプリの名前と、名簿の外字の置き換え
  function namesTab() {
    var esc = App.esc, s = T.s;
    return head('画面に出すアプリの名前と、名簿の外字の置き換え。') +
      box('an', 'アプリの名前', '<label class="sxrow"><span>略称（12文字まで）</span><input id="appnm" value="' + esc(s.appName || 'CSS') + '" maxlength="12"></label>' +
        '<label class="sxrow"><span>正式な名前（30文字まで）</span><input id="appfn" value="' + esc(s.formalName || '児童理解支援システム') + '" maxlength="30" class="sxmid"></label><p class="note" id="appfull">' + esc((s.appName || 'CSS') + '（' + (s.formalName || '児童理解支援システム') + '）') + '</p>',
        '略称はタブと画面の左上に、正式な名前はメニューの下とこの画面に出ます。既定は「CSS」（Child Support System）で、児童の目を引かない略称にしています。変えると、次に開いた時からタブの名前も変わります。') +
      box('gj', '外字の置き換え', gaijiFound(s) +
        '<details class="sxmore"><summary>登録した置き換えをまとめて見る・直す</summary><textarea id="gaiji" rows="4" placeholder="（外字）=髙">' + esc(Object.keys(s.gaiji || {}).map(function (k) { return k + '=' + s.gaiji[k]; }).join('\n')) + '</textarea><p class="note">外字=字 を1行に1つ。</p></details>',
        'Excel の名簿の外字は、画面では〓になります。一覧は、今年度・来年度の名簿に出てくる外字と、使っている児童です。右の欄に画面に出す字を入れて保存してください。元の字はそのまま残り、Excel に書き出すと元の外字に戻ります。異体字は、何もしなくても普通の字で出ます。');
  }
  // 表示（自分の画面だけ）：押すとすぐ変わる。保存は要らない。アイコンの大きさはこの端末に、列の幅は先生ごとに覚える
  function viewTab(admin) {
    var cur = App.iconScale();
    var cwn = Object.keys((App.me && App.me.view && App.me.view.cw) || {}).length;
    return head('自分の画面だけに効きます。押すとすぐ変わります。') +
      (admin ? '' : '<p class="note">学校の設定は、管理者だけが変えられます。変えたい時は管理者に頼んでください。</p>') +
      box('vi', 'クラス分けの盤面のアイコンの大きさ', '<div class="lvs">' + App.ICON_SCALES.map(function (x) {
        return '<button class="lv" data-isz="' + x.v + '" aria-pressed="' + (x.v === cur) + '">' + x.label + '</button>';
      }).join('') + '</div>', 'この端末だけに効きます。「標準」は、＋のアイコンが隣に重ならない範囲でいちばん大きい大きさです。大きくすると、＋のアイコンや＋の印が隣に重なることがあります。') +
      box('cw', '名簿の列の幅', '<button class="btn" id="cwReset"' + (cwn ? '' : ' disabled') + '>' + (cwn ? 'すべて元の幅に戻す（' + cwn + '列）' : 'すべて元の幅です') + '</button>', '名簿の見出しの右端で変えた幅です。どの端末で開いても同じ幅になります。1列だけ戻す時は、見出しの右端を2回続けて押します。');
  }

  // 記録：誰がいつ何をしたか（開いた学年・書き込み・書き出し）。新しい順に200件
  var LOG_NAMES = { boot: '開いた（学年）', schoolKids: '全校の児童を見た', sibKids: '兄弟の候補を見た（全校）', schoolIncidents: '全校の事案を見た', allIncidents: '事案の一覧を見た', exportReport: '報告書を書き出した（事案）', importRoster: '名簿を取り込んだ（人数）', saveSettings: '設定を保存した', purge: '記録を消した（人数）', twinSave: '双子を確かめた（組）', addIncident: '事案を登録した（児童の数）', updateIncident: '事案を直した（児童の数）', decide: 'クラス替えを決めた（人数）', undoDecide: '決定を取り消した', pruneLog: '古い記録を消した（件数）', clearSuggestions: '目安箱の意見を消した（件数）', addUserByWindow: '受付で一般ユーザーに登録された', addAdminByWindow: '受付で管理者に登録された', openAdminWindow: '管理者の受付を開いた（分）', classNames: '組の番号を決めた', registerDevice: '端末を登録した（台数）', openDeviceWindow: '端末の登録の受付を開いた（分）', closeDeviceWindow: '端末の登録の受付を閉じた', revokeDevice: '端末の登録を取り消した（残りの台数）', resetDevices: '端末の登録をすべて消した' };
  // サーバーの処理時間（操作ごと・直近6時間）。遅い操作から直すための手がかり
  var PERF_LABEL = { apiMenu: 'メニューを開く', apiBoot: '学年を開く', apiSetAttrs: '名簿の保存', apiSavePlans: '案の保存', apiUpdateKids: '一覧表の保存', apiSettings: '設定を読む', apiListGrades: '学年の一覧', apiAddIncident: '事案の登録', apiUpdateIncident: '事案の更新', apiSavePairs: 'つける・離すの保存', apiDecide: '決定' };
  function perfBox() {
    var esc = App.esc;
    if (!T.perf) { if (App.pf().perf) App.pf().perf().then(function (m) { T.perf = m || {}; if (App.st.screen === 'settings' && T.tab === 'log') render(); }, function () { T.perf = {}; }); return ''; }
    var ks = Object.keys(T.perf).filter(function (k) { return k[0] !== '_'; }).sort(function (a, b) { return T.perf[b][1] / T.perf[b][0] - T.perf[a][1] / T.perf[a][0]; });
    if (!ks.length) return '<p class="note">処理時間の記録はまだありません（直近6時間の分を数えます）。</p>';
    return '<h3>サーバーの処理時間（直近6時間）</h3><table class="r ro perf"><thead><tr><th style="text-align:left">操作</th><th>回数</th><th>平均</th><th>最大</th></tr></thead><tbody>' + ks.map(function (k) {
      var e = T.perf[k], avg = e[1] / e[0];
      return '<tr><td style="text-align:left">' + esc(PERF_LABEL[k] || k) + '</td><td>' + e[0] + '</td><td' + (avg > 3000 ? ' style="color:var(--alert);font-weight:700"' : '') + '>' + (avg / 1000).toFixed(1) + '秒</td><td>' + (e[2] / 1000).toFixed(1) + '秒</td></tr>';
    }).join('') + '</tbody></table><p class="note">平均が3秒を超える操作は赤で出します。サーバーの中でかかった時間で、通信の時間は含みません。</p>';
  }
  // 一斉に開いた時の試験：所有者として動くので、1台から呼び出しを同時に出せば、同時に動ける数（30）の上限に当たるかを確かめられる
  // 学年を開く処理の内訳（サーバーの平均）：どこに時間がかかったか
  var PH_LABEL = [['load', '確認と読み出し'], ['kids', '名簿と配慮'], ['inc', '事案'], ['rest', 'その他']];
  function phases(r) {
    var a = r.calls.filter(function (c) { return c.name === 'apiBoot' && !c.err && c.ph; });
    if (!a.length) return '';
    return '<p class="note ltph">学年を開く処理の内訳（サーバー平均）：' + PH_LABEL.map(function (p) {
      return p[1] + ' ' + (a.reduce(function (s, c) { return s + (c.ph[p[0]] || 0); }, 0) / a.length / 1000).toFixed(1) + '秒';
    }).join('・') + '</p>';
  }
  function warmNote(w) {
    if (!w) return '';
    var esc = App.esc, over = (w.big || []).filter(function (b) { return b.over; });
    return '<p class="note ltwarm' + (over.length ? ' ng' : '') + '">覚えを作りました（表 ' + w.tables + '・' + (w.ms / 1000).toFixed(1) + '秒）。' +
      (over.length ? '覚えに入らない表（' + w.limit + '千字を超える。毎回スプレッドシートから読む）：' + over.map(function (b) { return esc(b.name) + ' ' + b.kchars + '千字'; }).join('、') + '。' : '') +
      '大きい表：' + (w.big || []).map(function (b) { return esc(b.name) + ' ' + b.kchars + '千字'; }).join('、') + '</p>';
  }
  function loadBox() {
    var esc = App.esc, pf = App.pf();
    if (!pf.loadTest) return '';
    var L = T.lt || (T.lt = { res: null, run: false }), r = L.res, out = '';
    if (r) {
      var stat = function (kind) {
        var a = r.calls.filter(function (c) { return c.name === kind && !c.err; });
        if (!a.length) return '<td>—</td><td>—</td><td>—</td>';
        var avg = function (f) { return (a.reduce(function (s, c) { return s + f(c); }, 0) / a.length / 1000).toFixed(1); }, max = function (f) { return (Math.max.apply(null, a.map(f)) / 1000).toFixed(1); };
        return '<td>' + avg(function (c) { return c.t; }) + '秒</td><td>' + max(function (c) { return c.t; }) + '秒</td><td>' + avg(function (c) { return c.ms || 0; }) + '秒</td>';
      };
      var bad = r.calls.filter(function (c) { return c.err; }), retried = r.calls.filter(function (c) { return c.retries; }).length;
      var who = []; for (var i = 0; i < r.calls.length; i += 2) who.push(r.calls[i].t + r.calls[i + 1].t);
      var slow = (Math.max.apply(null, who) / 1000).toFixed(1), failP = 0;
      for (var j = 0; j < r.calls.length; j += 2) if (r.calls[j].err || r.calls[j + 1].err) failP++;
      out = '<p class="ltres ' + (failP ? 'ng' : 'ok') + '">' + (failP ? '✕ ' + r.n + '人のうち ' + failP + '人が開けませんでした' : '○ ' + r.n + '人とも開けました。一番遅い人は ' + slow + '秒で学年まで開けました') + '</p>' +
        '<table class="r ro perf"><thead><tr><th style="text-align:left">操作</th><th>往復 平均</th><th>往復 最大</th><th>サーバー 平均</th></tr></thead><tbody>' +
        '<tr><td style="text-align:left">メニューを開く</td>' + stat('apiMenu') + '</tr><tr><td style="text-align:left">学年を開く</td>' + stat('apiBoot') + '</tr></tbody></table>' + phases(r) +
        '<p class="note ltsum">' + r.n + '人・' + (r.spread ? (r.spread / 1000) + '秒の間に散らして' : '同時に') + '・' + (r.cold ? '覚えが空の状態から' : '覚えがある状態で') + '。全体 ' + (r.total / 1000).toFixed(1) + '秒。込み合ってやり直した呼び出し ' + retried + '件。' +
        (bad.length ? '<br>失敗の例：' + esc(bad[0].err.slice(0, 120)) : '') + '</p>';
    }
    var sel = function (id, opts, v) { return '<select id="' + id + '">' + opts.map(function (o) { return '<option value="' + o[0] + '"' + (String(o[0]) === String(v) ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>'; };
    return '<h3>一斉に開いた時の試験</h3>' +
      '<div class="rbar ltbar">' + sel('ltn', [[10, '10人'], [30, '30人'], [50, '50人']], L.n || 50) + sel('lts', [[0, '同時に開く'], [20000, '20秒の間に開く']], L.s || 0) +
      '<label class="ltc"><input type="checkbox" id="ltc"' + (L.c ? ' checked' : '') + '> 覚えを空にしてから（朝一番と同じ）</label>' +
      '<button class="btn primary" id="ltgo"' + (L.run ? ' disabled' : '') + '>' + (L.run ? '試験中 <span id="ltstep">0/' + L.n + '</span>人' : '試す') + '</button>' +
      '<button class="btn" id="ltwarm"' + (L.run ? ' disabled' : '') + '>今すぐ覚えを作る</button></div>' + warmNote(L.warm) + out +
      '<p class="note">1人＝メニューを開いて、続けて学年を開く。本物のデータを読みます（書き換えません）。1台の結果は本番より良く出ることがあるので、2〜3台で同時に押すと本番に近づきます。覚えは平日の昼間に30分ごとに自動で作ります。会議の直前に「今すぐ覚えを作る」を押すと確実です。</p>';
  }
  function logTab() {
    var esc = App.esc;
    if (!T.log) {
      App.pf().readLog().then(function (l) { T.log = l; if (App.st.screen === 'settings' && T.tab === 'log') render(); }, function (e) { App.toast(String(e && e.message || e)); });
      return head('') + '<div class="empty">読み込み中<span class="ldots" aria-hidden="true"></span></div>';
    }
    return head('このアプリで誰がいつ何をしたか（新しい順に200件）。') + perfBox() + loadBox() + box('lg', '記録', '', '同じ人が同じ学年を開き直した時は10分に1回だけ残します。見覚えのない人や時刻があれば、利用者の一覧を見直してください。') +
      (T.log.length ? '<table class="r ro"><thead><tr><th>日時</th><th style="text-align:left">教員</th><th style="text-align:left">したこと</th><th>数</th></tr></thead><tbody>' + T.log.map(function (r) {
        var d = new Date(r.at), at = isNaN(d) ? r.at : d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate() + ' ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
        return '<tr><td>' + esc(at) + '</td><td style="text-align:left">' + esc(App.who(r.by)) + '</td><td style="text-align:left">' + esc(LOG_NAMES[r.action] || r.action) + '</td><td>' + esc(r.n) + '</td></tr>';
      }).join('') + '</tbody></table>' : '<div class="empty">記録はありません</div>');
  }

  // 端末（仮実装）：受付を開くと10分間、アクセスした端末を登録する。登録が1台も無い間は制限しない
  function devTab() {
    var esc = App.esc, D = T.dev;
    if (!D) {
      App.pf().devices().then(function (d) { T.dev = d; if (App.st.screen === 'settings' && T.tab === 'devices') render(); }, function (e) { App.toast(String(e && e.message || e)); });
      return head('') + '<div class="empty">読み込み中<span class="ldots" aria-hidden="true"></span></div>';
    }
    var left = D.window ? Math.max(0, Math.round((new Date(D.window.until) - Date.now()) / 1000)) : 0;
    var fmt = function (iso) { var d = new Date(iso); return isNaN(d) ? '' : (d.getMonth() + 1) + '/' + d.getDate() + ' ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); };
    return head('登録した端末だけが開けるようにします（仮実装）。') +
      '<div class="sxstatus"><b class="sxbig">' + D.list.length + '台</b><span class="sxpill' + (D.list.length ? ' on' : '') + '">' + (D.list.length ? '登録した端末だけが開けます' : '制限なし：どの端末でも開けます') + '</span></div>' +
      (D.demo ? '<p class="note">見本・試行では端末の登録は動きません。</p>' : '') +
      box('dv', '受け付ける', '<div class="rbar">' + (D.window ? '<span class="lab" id="dleft" data-until="' + esc(D.window.until) + '">' + (D.window.role === 'admin' ? '<b style="color:var(--warn,#C0330A)">管理者</b>を' : '一般の利用者を') + '受付中：残り ' + Math.floor(left / 60) + '分' + ('0' + left % 60).slice(-2) + '秒（' + esc(D.window.by) + '）</span><button class="btn" id="dclose">受付を閉じる</button><button class="btn" id="dreload">一覧を更新</button>'
        : '<button class="btn primary" data-dopen="user">10分間 一般ユーザーを受け付ける</button><button class="btn warnbtn" data-dopen="admin">10分間 管理者を受け付ける</button>') + '</div>' +
        '<p class="note">管理者の受付は、開いた人全員が管理者になります。人を絞った場で短く使ってください。</p>',
        '受付のボタンを押すと、押した端末と、その間にこのアプリを開いた教員（<code>@' + esc(C.TEACHER_DOMAIN) + '</code>）とその校務用の端末（ChromeOS・Windows）が、利用者の一覧（一般ユーザーか管理者）と端末の一覧に登録されます。携帯電話は登録されません。1台でも登録されると、登録した端末だけが開けます。締め出された時は、所有者がスクリプトのエディタで <code>resetDevices</code> を実行すると、登録がすべて消えます。') +
      (D.list.length ? box('dl', '登録した端末', '<table class="r ro"><thead><tr><th>OS</th><th>画面</th><th style="text-align:left">登録した人</th><th>登録</th><th>最後に使った</th><th>経路</th><th></th></tr></thead><tbody>' + D.list.map(function (x) {
        return '<tr><td>' + esc(x.os) + (x.id === D.mine ? '<br><b>この端末</b>' : '') + '</td><td>' + esc(x.screen) + '</td><td style="text-align:left">' + esc(App.who(x.by)) + '</td><td>' + fmt(x.at) + '</td><td>' + fmt(x.last) + '</td><td>' + (x.how === 'admin' ? '受付を開いた端末' : x.how === 'window-admin' ? '受付の間（管理者）' : '受付の間') + '</td>' +
          '<td><button class="btn" data-drev="' + esc(x.id) + '">取り消す</button></td></tr>';
      }).join('') + '</tbody></table>') : '');
  }

  // 名簿に出てくる外字の一覧：使っている児童を添えて並べ、右の欄に画面に出す字を入れてもらう
  function gaijiFound(s) {
    var esc = App.esc;
    if (!T.gj) {
      if (App.pf().gaijiFound && App.me && App.me.admin) App.pf().gaijiFound().then(function (l) { T.gj = l; if (App.st.screen === 'settings') render(); }, function () { T.gj = []; });
      return '<div class="note">名簿の外字を探しています<span class="ldots" aria-hidden="true"></span></div>';
    }
    if (!T.gj.length) return '<div class="note">今年度・来年度の名簿に外字はありません。</div>';
    return '<table class="r ro gjfound"><thead><tr><th>外字</th><th style="text-align:left">使っている児童</th><th>画面に出す字</th></tr></thead><tbody>' + T.gj.map(function (f) {
      return '<tr><td>〓<small class="note">（' + esc(f.code) + '・' + f.n + '人）</small></td><td style="text-align:left">' + f.who.map(function (w) { return esc(App.gaijiDisp(w.name)) + '<small class="note">（' + w.fy + '年度 ' + esc(C.gradeLabel(w.grade)) + (w.cls >= 0 ? (w.cls + 1) + '組' : '') + '）</small>'; }).join('、') + '</td>' +
        '<td><input data-gj="' + esc(f.code) + '" value="' + esc((s.gaiji || {})[f.ch] || '') + '" maxlength="2" style="width:4em" placeholder="例：髙"></td></tr>';
    }).join('') + '</tbody></table>';
  }

  // 目安箱：集まった意見。年度末に「まとめてコピー」して AI に渡し、改善の材料にする（送った人は記録していない）
  function suggTab() {
    var esc = App.esc;
    if (!T.sugg) {
      App.pf().suggestions().then(function (l) { T.sugg = l; if (App.st.screen === 'settings' && T.tab === 'sugg') render(); }, function (e) { App.toast(String(e && e.message || e)); });
      return head('') + '<div class="empty">読み込み中<span class="ldots" aria-hidden="true"></span></div>';
    }
    return head('メニューの下の「目安箱」から届いた意見（' + T.sugg.length + '件）。送った人は残りません。') +
      (T.sugg.length ? '<div class="rbar"><button class="btn primary" id="sgcopy">まとめてコピー</button><button class="btn danger" id="sgclear">読んだ意見を消す…</button></div><table class="r ro"><thead><tr><th>日付</th><th style="text-align:left">意見</th></tr></thead><tbody>' +
        T.sugg.slice().reverse().map(function (x) { return '<tr><td>' + esc(String(x.at).slice(0, 10)) + '</td><td style="text-align:left;white-space:pre-wrap">' + esc(x.text) + '</td></tr>'; }).join('') + '</tbody></table>'
        : '<div class="empty">まだ意見はありません</div>');
  }

  function yearTab() {
    var esc = App.esc, s = T.s;
    if (!T.cand) {
      App.pf().leaveCandidates().then(function (c) { T.cand = c; T.pick = {}; /* 元に戻せないので、初めは誰も選ばない */ if (App.st.screen === 'settings') render(); });
      return head('') + '<div class="empty">読み込み中<span class="ldots" aria-hidden="true"></span></div>';
    }
    var n = T.cand.filter(function (x) { return T.pick[x.id]; }).length, dirty = changes() > 0;
    // 年度末の流れ：3月の決定から4〜5月の後片付けまでを、月の順に左から右へ。今の時期の手順を青い枠に（決定の状態はメニューの学年の一覧から）
    var gs = App.st.grades || [], und = gs.filter(function (x) { return x.grade <= 5 && x.count && !x.decided; }).map(function (x) { return C.gradeLabel(x.grade); });
    var mo = new Date().getMonth() + 1, now = mo >= 6 || mo <= 3 ? 0 : mo === 4 ? 2 : 4;
    var steps = [
      ['3月31日まで', 'クラス替えを決定', und.length ? 'まだ決定していない学年：' + und.join('・') : '全学年を決定済み', !und.length],
      ['4月1日', '年度が切り替わる', '自動（来年度の名簿が今年度に）'],
      ['4月', '新1年の名簿を貼る', '仮の番号が本来の児童IDに付け替わる'],
      ['4月', '利用者と担任を直す', '異動した人を消し、来た人を足す。異動した人の端末も取り消す'],
      ['4〜5月', '卒業・転出の記録を消す', '下の赤い枠']
    ];
    return head('年度末から5月までの流れ。今の時期の手順は青い枠です。') +
      '<ol class="ylist sxflow">' + steps.map(function (x, i) {
        return '<li class="' + (x[3] ? 'done' : '') + (i === now && !x[3] ? ' now' : '') + '"><span class="m">' + (x[3] ? '✓ ' : '') + x[0] + '</span><b>' + x[1] + '</b><span class="d' + (i === 0 && und.length ? ' warn' : '') + '">' + esc(x[2]) + '</span></li>';
      }).join('') + '</ol>' +
      '<p class="note">ほかに：年度末に「目安箱」の意見をまとめてコピーして消す。「記録」は1年より古い行を毎週自動で消す <button class="btn" id="plog">今すぐ消す</button></p>' +
      box('ky', '残す年数', '<div class="sxrow"><span>卒業・転出の後</span><div class="lvs">' + [0, 1, 2, 3, 4, 5, 6].map(function (y) {
        return '<button class="lv" data-keep="' + y + '" aria-pressed="' + (+s.keepYears === y) + '">' + y + '</button>';
      }).join('') + '</div><span class="note">年度' + (+s.keepYears === C.KEEP_YEARS_DEFAULT ? '（既定）' : '') + '</span></div>' +
      '<label class="sxrow"><span>事案に関わった児童</span><select id="inckeep">' + (function () {
        var o = ''; for (var y = C.INC_KEEP_MIN; y <= C.INC_KEEP_MAX; y++) o += '<option value="' + y + '"' + (C.incKeep(s.incKeepYears) === y ? ' selected' : '') + '>' + y + '年度' + (y === C.INC_KEEP_DEFAULT ? '（既定）' : '') + '</option>';
        return o;
      })() + '</select></label>', '卒業・転出の後、この年数を過ぎた児童を下の候補に出します（0＝すぐ）。事案に関わった児童は、2つの年数の長い方まで候補に出さず、サーバーも消すのを断ります。年数の正本は教育委員会の文書管理規程です。分からない間は短くしないでください。変えた年数は、保存すると候補に効きます。') +
      // 取り返せない操作は、ほかの操作から離して下の端に、赤い枠で（説明は常に出す）
      '<section class="sxdanger"><h3>⚠ 卒業・転出した児童の記録を消す</h3>' +
      '<p class="sxalways"><b>元に戻せません。</b>名簿・配慮項目・つける離す・事案との結び付きから、その児童の行が消えます。結び付く児童がいなくなった事案は、名前とURLを消します。スプレッドシートの版の履歴と、ドライブの事案の文書そのものは残ります。</p>' +
      (dirty ? '<p class="sxalways warn">保存していない変更があります。先に右下の「保存する」を押してください（残す年数は保存すると候補に効きます）。</p>' : '') +
      (T.cand.length ? '<table class="r"><thead><tr><th><label class="sxck"><input type="checkbox" id="pall"' + (n === T.cand.length ? ' checked' : '') + ' aria-label="すべて"></label></th><th>理由</th><th>最後の年度</th><th>学年-組-番</th><th style="text-align:left">名前</th><th>事案</th></tr></thead><tbody>' +
        T.cand.map(function (x) {
          return '<tr><td><label class="sxck"><input type="checkbox" data-pp="' + x.id + '"' + (T.pick[x.id] ? ' checked' : '') + ' aria-label="選ぶ"></label></td><td>' + x.reason + '</td><td>' + x.fy + '</td><td>' + x.grade + '-' + (x.cls + 1) + '-' + x.no + '</td><td style="text-align:left">' + esc(x.name) + '</td><td>' + (x.incidents || '') + '</td></tr>';
        }).join('') + '</tbody></table><div class="rbar sxacts"><button class="btn danger" id="purge"' + (n && !dirty ? '' : ' disabled') + '>選んだ' + n + '人の記録を消す…</button></div>' :
        '<div class="empty">消す候補はありません</div>') + '</section>';
  }

  function purgeDialog() {
    var ids = T.cand.filter(function (x) { return T.pick[x.id]; }).map(function (x) { return x.id; }), word = ids.length + '人の記録を消す';
    App.openDlg({
      focus: 'cword',
      html: function () {
        return '<div class="pop" data-close="1"><div class="dlg" role="dialog" aria-modal="true" aria-label="記録を消す" style="max-width:600px"><h2>' + ids.length + '人の記録を消す</h2>' +
          '<p>元に戻せません。スプレッドシートの版の履歴には、消す前の値が残ります。</p>' +
          '<label>確かめるため「<b>' + word + '</b>」と入力してください<br><input type="text" id="cword" style="width:100%;margin-top:4px" autocomplete="off"></label>' +
          '<div class="acts"><button class="btn" data-act="close">やめる<kbd>Esc</kbd></button><button class="btn danger" data-act="ok">消す</button></div></div></div>';
      },
      onOk: function () {
        if (App.$('cword').value.trim() !== word) { App.toast('入力した語が違います'); return; }
        App.closeDlg();
        App.save(function () { return App.pf().purge(ids); }).then(function () { T.cand = null; render(); App.toast(ids.length + '人の記録を消しました'); });
      }
    });
  }

  setInterval(function () {
    var el = document.getElementById('dleft'); if (!el) return;
    var left = Math.max(0, Math.round((new Date(el.dataset.until) - Date.now()) / 1000));
    if (!left) { T.dev = null; render(); return; }
    el.textContent = el.textContent.replace(/残り [^（]*/, '残り ' + Math.floor(left / 60) + '分' + ('0' + left % 60).slice(-2) + '秒');
  }, 1000);
  function set(fn) { fn(); refresh(); } // 変えた値は右下の帯で保存する（保存の決まりを1つに。利用者の判断 2026-12）
  App.screens.settings = {
    enter: function () {
      T.tab = 'attrs'; T.gj = null; T.cand = null; T.log = null; T.dev = null; T.sugg = null; T.open = {};
      App.$('main').innerHTML = '<div class="empty">読み込み中<span class="ldots" aria-hidden="true"></span></div>';
      App.pf().settings().then(function (r) {
        T.s = clone(r.settings); T.orig = clone(r.settings); App.me = r.me; render();
        // 左の列に状態を出すため、管理者には消す候補と端末を先に読んでおく
        if (App.me && App.me.admin) {
          App.pf().leaveCandidates().then(function (c) { if (!T.cand) { T.cand = c; T.pick = {}; } if (App.st.screen === 'settings') render(); }, function () {});
          App.pf().devices().then(function (d) { T.dev = d; if (App.st.screen === 'settings') render(); }, function () {});
        }
      });
    },
    render: function () { if (T.s) render(); },
    dirty: function () { return changes() > 0; },
    // 受付で利用者の一覧が増えるので、設定を読み直す（タブはそのまま）
    reloadSettings: function () { App.pf().settings().then(function (r) { if (!changes()) { T.s = clone(r.settings); T.orig = clone(r.settings); } App.me = r.me; render(); }); },
    click: function (t) {
      var x, s = T.s;
      if ((x = t.closest('[data-stab]'))) { T.tab = x.dataset.stab; if (T.tab === 'log') { T.log = null; T.perf = null; } if (T.tab === 'devices') T.dev = null; if (T.tab === 'sugg') T.sugg = null; render(); App.$('main').scrollTop = 0; return true; }
      if ((x = t.closest('[data-help]'))) { T.help[x.dataset.help] = !T.help[x.dataset.help]; render(); return true; }
      if ((x = t.closest('[data-aopen]'))) { T.open[x.dataset.aopen] = !T.open[x.dataset.aopen]; render(); return true; }
      if ((x = t.closest('[data-trole]'))) { var tr = x.dataset.trole.split(':'); set(function () { s.teachers[+tr[0]].admin = tr[1] === '1'; }); render(); return true; }
      if (t.closest('#sundo')) { T.s = clone(T.orig); render(); App.toast('保存していない変更を元に戻しました'); return true; }
      if (t.closest('#cwReset')) { App.saveMyView({ cw: {} }); render(); App.toast('列の幅を元に戻しました'); return true; }
      if ((x = t.closest('[data-isz]'))) { App.setIconScale(+x.dataset.isz); render(); App.toast('アイコンの大きさを「' + x.textContent + '」にしました'); return true; }
      if ((x = t.closest('[data-aw]'))) { var p = x.dataset.aw.split(':'); set(function () { s.attrs[p[0]].w = +p[1]; }); render(); if (+p[1] === C.MUST) App.toast(C.MUST_WARN); return true; }
      if (t.closest('#tadd')) { set(function () { s.teachers.push({ email: '', grade: 0, cls: 0, admin: false }); }); render(); return true; }
      if (t.closest('#tme')) { set(function () { s.teachers.push({ email: App.me.email, name: App.me.name || '', grade: App.st.grade, cls: 1 }); }); render(); return true; }
      if ((x = t.closest('[data-tdel]'))) { set(function () { s.teachers.splice(+x.dataset.tdel, 1); }); render(); return true; }
      if ((x = t.closest('[data-keep]'))) {
        set(function () { s.keepYears = +x.dataset.keep; }); render();
        return true;
      }
      if (t.closest('#purge')) { purgeDialog(); return true; }
      if (t.closest('#sgclear')) {
        if (!confirm('目安箱の意見 ' + T.sugg.length + '件をすべて消します。先に「まとめてコピー」で写しましたか？')) return true;
        App.save(function () { return App.pf().clearSuggestions(); }).then(function (r) { T.sugg = null; render(); App.toast('意見を' + r.n + '件消しました'); });
        return true;
      }
      if (t.closest('#ltgo')) {
        var L = T.lt; L.n = +document.getElementById('ltn').value; L.s = +document.getElementById('lts').value; L.c = document.getElementById('ltc').checked;
        if (!confirm(L.n + '人分の呼び出しを出して試します。本物のデータを読みます（書き換えません）。ほかの先生が使っている時間は避けてください。始めますか？')) return true;
        L.run = true; L.res = null; render();
        App.pf().loadTest(L.n, L.s, L.c, function (d, n) { var e = document.getElementById('ltstep'); if (e) e.textContent = d + '/' + n; })
          .then(function (r) { L.res = r; }, function (e) { App.toast(String(e && e.message || e)); })
          .then(function () { L.run = false; T.perf = null; if (App.st.screen === 'settings' && T.tab === 'log') render(); });
        return true;
      }
      if (t.closest('#ltwarm')) {
        App.pf().warm().then(function (r) { (T.lt = T.lt || {}).warm = r; App.toast('覚えを作りました（表 ' + r.tables + '・' + (r.ms / 1000).toFixed(1) + '秒）'); if (App.st.screen === 'settings' && T.tab === 'log') render(); }, function (e) { App.toast(String(e && e.message || e)); });
        return true;
      }
      if (t.closest('#plog')) { App.save(function () { return App.pf().pruneLog(); }).then(function (r) { App.toast('1年より古い記録を' + r.n + '件消しました'); }); return true; }
      if (t.closest('#sgcopy')) {
        var txt = '# クラス替えアプリ 目安箱（' + T.sugg.length + '件）\n\n' + T.sugg.map(function (x) { return '- ' + String(x.at).slice(0, 10) + '：' + String(x.text).replace(/\n/g, ' '); }).join('\n');
        (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(function () { App.toast('コピーしました（' + T.sugg.length + '件）'); }, function () { App.toast('コピーできませんでした。表を選んでコピーしてください'); });
        return true;
      }
      if ((x = t.closest('[data-dopen]'))) { var role = x.dataset.dopen; if (role === 'admin' && !confirm('10分間、開いた教員を全員「管理者」として登録します。よろしいですか？')) return true; App.save(function () { return App.pf().openDeviceWindow(role); }).then(function () { T.dev = null; App.screens.settings.reloadSettings(); App.toast('10分間、' + (role === 'admin' ? '管理者' : '一般ユーザー') + 'の登録を受け付けます'); }); return true; }
      if (t.closest('#dclose')) { App.save(function () { return App.pf().closeDeviceWindow(); }).then(function () { T.dev = null; render(); }); return true; }
      if (t.closest('#dreload')) { T.dev = null; App.screens.settings.reloadSettings(); return true; }
      if ((x = t.closest('[data-drev]'))) {
        var mine = T.dev && x.dataset.drev === T.dev.mine;
        if (!confirm(mine ? 'この端末の登録を取り消すと、この端末では開けなくなります（ほかの登録済みの端末がある時）。取り消しますか？' : 'この端末の登録を取り消しますか？')) return true;
        App.save(function () { return App.pf().revokeDevice(x.dataset.drev); }).then(function () { T.dev = null; render(); }); return true;
      }
      if (t.closest('#ssave')) {
        t.closest('#ssave').disabled = true; // 二度押しで二重に送らない
        App.save(function () { return App.pf().saveSettings(s); }).then(function (saved) {
          var keepChanged = +saved.keepYears !== +T.orig.keepYears || +saved.incKeepYears !== +T.orig.incKeepYears;
          T.s = clone(saved); T.orig = clone(saved); App.applySettings(saved);
          if (keepChanged) T.cand = null; // 残す年数を変えたら、消す候補を読み直す
          render(); App.toast('設定を保存しました');
        });
        return true;
      }
      return false;
    },
    input: function (t) {
      var s = T.s, k;
      if ((k = t.dataset.al)) set(function () { s.attrs[k].label = t.value; });
      else if ((k = t.dataset.as)) set(function () { s.attrs[k].s = t.value; });
      else if (t.dataset.ah) { var q = t.dataset.ah.split(':'), at = C.ATTRS.filter(function (a) { return a.k === q[0]; })[0]; set(function () { var h = helpOf(at, s.attrs[q[0]]); h[+q[1]] = t.value; s.attrs[q[0]].help = h; }); }
      else if (t.dataset.te != null) set(function () { s.teachers[+t.dataset.te].email = t.value.trim(); });
      else if (t.dataset.tn != null) set(function () { s.teachers[+t.dataset.tn].name = t.value.trim(); });
      else if (t.dataset.tg != null) set(function () { s.teachers[+t.dataset.tg].grade = +t.value; });
      else if (t.dataset.tc != null) set(function () { s.teachers[+t.dataset.tc].cls = +t.value; });
      else if (t.id === 'types') set(function () { s.types = t.value.split('\n'); });
      else if (t.id === 'slots') set(function () { s.slots = t.value.split('\n'); });
      else if (t.id === 'school') set(function () { s.school = t.value; });
      else if (t.id === 'tmpl') set(function () { s.template = t.value.trim(); });
      else if (t.id === 'appnm') set(function () { s.appName = t.value.trim(); });
      else if (t.id === 'appfn') set(function () { s.formalName = t.value.trim(); });
      else if (t.dataset.gj) set(function () { var ch = String.fromCodePoint(parseInt(t.dataset.gj.slice(2), 16)), v = t.value.trim(); s.gaiji = s.gaiji || {}; if (v) s.gaiji[ch] = v; else delete s.gaiji[ch]; });
      else if (t.id === 'gaiji') set(function () { var m = {}; t.value.split('\n').forEach(function (ln) { var i = ln.indexOf('='); if (i < 1) return; var k = ln.slice(0, i).trim(), v = ln.slice(i + 1).trim(); if (Array.from(k).length === 1 && v) m[k] = v; }); s.gaiji = m; });
      else if (t.id === 'inckeep') {
        var nv = +t.value, ov = C.incKeep(s.incKeepYears);
        if (nv < ov && !confirm('事案に関わった児童を残す年数を ' + ov + '年度 から ' + nv + '年度 に短くします。短くすると、消せる児童が増えます（消した記録は戻せません）。よろしいですか？')) { t.value = String(ov); return; }
        set(function () { s.incKeepYears = nv; }); render();
        return;
      }
      else if (t.id === 'pall') { T.cand.forEach(function (x) { T.pick[x.id] = t.checked; }); render(); return; }
      else if (t.dataset.pp) { T.pick[t.dataset.pp] = t.checked; render(); return; }
      else return;
    }
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
