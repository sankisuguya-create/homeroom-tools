// 設定：年に1回だけ触るもの（配慮項目・担任と学級・事案の種別・年度替わり）。
// 項目の色と形は位置（k1〜k10）ごとに固定。変えられるのは名前・頭文字・既定の重みだけ（識別の検証を崩さないため）。
(function (g) {
  'use strict';
  var App = g.App, C = g.CONFIG;
  var T = { tab: 'attrs', s: null, cand: null, pick: {}, dirty: false };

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
  function render() {
    var esc = App.esc, s = T.s;
    // 学校の設定（学年の先生全員に効く・保存が要る）と、この端末だけの表示（すぐ効く・ほかの先生には効かない）を分けて並べる
    var tabs = [['attrs', '配慮項目'], ['teachers', '利用者と担任'], ['types', '事案・報告書・名前'], ['year', '年度替わり'], ['log', '記録'], ['sugg', '目安箱'], ['devices', '端末'], ['view', '表示']];
    var tab = function (t) { return '<button class="tab" data-stab="' + t[0] + '" aria-selected="' + (T.tab === t[0]) + '">' + t[1] + '</button>'; };
    // 学校の設定を変えられるのは管理者だけ（サーバーでも断る）。管理者でない人には「表示」だけを出す
    var admin = !!(App.me && App.me.admin);
    if (!admin) T.tab = 'view';
    var h = '<div class="rbar">' + (admin ? '<span class="sgrp">学校の設定（全員に効く）</span>' + tabs.slice(0, 7).map(tab).join('') + '<span class="bsep"></span>' : '') + '<span class="sgrp">この端末だけ</span>' + tab(tabs[7]) +
      '<span class="sp"></span>' + (admin && T.tab !== 'year' && T.tab !== 'view' && T.tab !== 'log' && T.tab !== 'devices' && T.tab !== 'sugg' ? '<button class="btn primary" id="ssave"' + (T.dirty ? '' : ' disabled') + '>保存する</button>' : '') + '</div><div class="tw" style="padding:12px;max-width:900px">' +
      (admin ? '' : '<p class="note">配慮項目・利用者と担任・事案と報告書・年度替わりの設定は、管理者だけが変えられます。変えたい時は管理者に頼んでください。</p>');
    if (T.tab === 'attrs') {
      h += '<table class="r"><thead><tr><th>印</th><th style="text-align:left">名前</th><th>頭文字</th><th style="text-align:left">既定の重み（案を作る時の初めの値）</th></tr></thead><tbody>' +
        C.ATTRS.map(function (at) {
          var x = s.attrs[at.k], prev = { sh: at.sh, c: at.c, t: at.t, label: x.label, s: x.s };
          return '<tr><td style="font-size:20px">' + App.mark(prev, 1) + '</td>' +
            '<td style="text-align:left"><input data-al="' + at.k + '" value="' + esc(x.label) + '" maxlength="20" style="padding:4px 6px;border:1px solid var(--line);border-radius:4px"></td>' +
            '<td><input data-as="' + at.k + '" value="' + esc(x.s) + '" maxlength="1" style="width:2.5em;text-align:center;padding:4px;border:1px solid var(--line);border-radius:4px"></td>' +
            '<td style="text-align:left"><div class="lvs">' + C.LEVEL_NAMES.map(function (n, lv) { return '<button class="lv' + (lv === C.MUST ? ' must' : '') + '" data-aw="' + at.k + ':' + lv + '" aria-pressed="' + (+x.w === lv) + '">' + n + '</button>'; }).join('') + '</div></td></tr>' +
            // 説明文（アイコンにカーソルを合わせると出る）：見出し・アイコン・アイコン＋
            '<tr class="hrow"><td></td><td colspan="3"><div class="hlp">' + helpOf(at, x).map(function (t, i) {
              var lab = i === 0 ? '見出し' : i === 1 ? App.mark(prev, 1) : App.mark(prev, 2);
              return '<label><span>' + lab + '</span><input data-ah="' + at.k + ':' + i + '" value="' + esc(t) + '" maxlength="80" placeholder="' + esc(DEF_HELP[at.k][i]) + '"></label>';
            }).join('') + '</div></td></tr>';
        }).join('') + '</tbody></table><p class="note">説明文は、アイコンにカーソルを合わせると出ます。空にすると既定の文に戻ります。色と形は項目の位置ごとに決まっていて変えられません（見分けやすさを確かめた組み合わせのため）。保存した値は、次に画面を開いた時から使われます。</p>';
    } else if (T.tab === 'teachers') {
      h += '<p class="note"><b>この一覧に載っている教員だけが、このアプリを開けます</b>（メールのドメインは市内共通なので、一覧に無い人は他校の職員でも断ります）。所有者（' + esc(App.me.ownerEmail || 'スクリプトの所有者') + '）は一覧に無くても開けます。<br>「管理者」に印を付けた人は、設定の変更と、卒業・転出した児童の記録を消すことができます。学年と組を入れると、開いた時にその学年・学級を選んだ状態になります。</p><table class="r"><thead><tr><th style="text-align:left">教員のメール</th><th>学年</th><th>組</th><th>管理者</th><th></th></tr></thead><tbody>' +
        s.teachers.map(function (t, i) {
          return '<tr><td style="text-align:left"><input data-te="' + i + '" value="' + esc(t.email) + '" style="width:22em;padding:4px 6px;border:1px solid var(--line);border-radius:4px"></td>' +
            '<td><select data-tg="' + i + '">' + [0, 1, 2, 3, 4, 5, 6].map(function (gr) { return '<option value="' + gr + '"' + (+t.grade === gr ? ' selected' : '') + '>' + (gr ? gr + '年' : '—') + '</option>'; }).join('') + '</select></td>' +
            '<td><select data-tc="' + i + '">' + [0, 1, 2, 3, 4].map(function (k) { return '<option value="' + k + '"' + (+t.cls === k ? ' selected' : '') + '>' + (k ? k + '組' : '—') + '</option>'; }).join('') + '</select></td>' +
            '<td><input type="checkbox" data-tadm="' + i + '"' + (t.admin ? ' checked' : '') + ' aria-label="管理者"></td>' +
            '<td><button class="btn" data-tdel="' + i + '">削除</button></td></tr>';
        }).join('') + '</tbody></table><div class="rbar" style="margin-top:8px"><button class="btn" id="tadd">＋ 追加</button>' +
        (App.me && !s.teachers.some(function (t) { return t.email === App.me.email; }) ? '<button class="btn" id="tme">＋ 自分（' + esc(App.me.email) + '）</button>' : '') + '</div>';
    } else if (T.tab === 'types') {
      h += '<div class="setcols"><div><h3>事案の種別</h3><p class="note">1行に1つ。事案を登録する時の選択肢になります。</p><textarea id="types" rows="8" style="width:16em;font:inherit;padding:6px">' + esc(s.types.join('\n')) + '</textarea></div>' +
        '<div><h3>時間帯（学校の時程）</h3><p class="note">1行に1つ、上から時刻の順に。記録の行の左で選びます。</p><textarea id="slots" rows="12" style="width:12em;font:inherit;padding:6px">' + esc((s.slots || C.TIME_SLOTS).join('\n')) + '</textarea></div></div>' +
        '<h3>アプリの名前</h3><label class="setrow">タブと画面の左上に出す名前（12文字まで）<input id="appnm" value="' + esc(s.appName || 'CSS') + '" maxlength="12" style="width:10em"></label><p class="note">既定は「CSS」（Child Support System）。児童の目を引かない略称にしています。変えると、次に開いた時からタブの名前も変わります。</p>' +
          '<label class="setrow">正式な名前（30文字まで。メニューの下とこの画面に出す）<input id="appfn" value="' + esc(s.formalName || '児童理解支援システム') + '" maxlength="30" style="width:16em"></label><p class="note" id="appfull">' + esc((s.appName || 'CSS') + '（' + (s.formalName || '児童理解支援システム') + '）') + '</p>' +
        '<h3>外字の置き換え</h3><p class="note">Excel の名簿の外字は、画面では〓になります。下の一覧は、今年度・来年度の名簿に出てくる外字と、使っている児童です。右の欄に画面に出す字を入れて、設定を保存してください。元の字はそのまま残り、Excel に書き出すと元の外字に戻ります。異体字は、何もしなくても普通の字で出ます。</p>' +
          gaijiFound(s) +
          '<details style="margin-top:6px"><summary class="note">登録した置き換えをまとめて見る・直す（外字=字 を1行に1つ）</summary><textarea id="gaiji" rows="4" style="width:100%;box-sizing:border-box;font:inherit" placeholder="（外字）=髙">' + esc(Object.keys(s.gaiji || {}).map(function (k) { return k + '=' + s.gaiji[k]; }).join('\n')) + '</textarea></details>' +
        '<h3>市教委への報告書</h3><label class="setrow">学校名（様式の「学校名」の欄）<input id="school" value="' + esc(s.school || '') + '" maxlength="40" placeholder="例：高木北小"></label>' +
        '<label class="setrow">様式のファイル（ドライブに置いた .xlsx のURL）<input id="tmpl" value="' + esc(s.template || '') + '" placeholder="drive.google.com/file/d/… を貼る" style="width:100%"></label>' +
        '<p class="note">市教委から配られた Excel を、<b>スプレッドシートに変換せずに</b>ドライブに置き、そのURLを貼ります。様式が変わったら、新しいファイルのURLに貼り替えます（セルの位置が変わった時は、プログラムの設定 config.js の REPORT を直す必要があります）。</p>';
    } else if (T.tab === 'view') {
      // クラス分けの盤面のアイコンの大きさ。端末の画面の大きさで合う値が違うので、この端末にだけ覚える
      var cur = App.iconScale();
      h += '<h3 style="margin:0 0 6px">クラス分けの盤面のアイコンの大きさ</h3><div class="lvs">' + App.ICON_SCALES.map(function (x) {
        return '<button class="lv" data-isz="' + x.v + '" aria-pressed="' + (x.v === cur) + '">' + x.label + '</button>';
      }).join('') + '</div><p class="note">押すとすぐに変わり、この端末だけに覚えます（ほかの先生の画面は変わりません）。<br>「標準」は、＋のアイコンが隣に重ならない範囲でいちばん大きい大きさです。大きくすると、＋のアイコンや＋の印が隣に重なることがあります。</p>';
    } else if (T.tab === 'sugg') {
      h += suggTab();
    } else if (T.tab === 'devices') {
      h += devTab();
    } else if (T.tab === 'log') {
      h += logTab();
    } else {
      h += yearTab();
    }
    // 版：学校の GAS に貼った版がどれかを、この印で GitHub の dist と照らせる（git log -S で探せる）
    h += '<p class="note" style="margin-top:16px">版：' + esc(App.buildLabel()) + '</p>';
    App.$('main').innerHTML = h + '</div>';
  }

  // 記録：誰がいつ何をしたか（開いた学年・書き込み・書き出し）。新しい順に200件
  var LOG_NAMES = { boot: '開いた（学年）', schoolKids: '全校の児童を見た', schoolIncidents: '全校の事案を見た', allIncidents: '事案の一覧を見た', exportReport: '報告書を書き出した（事案）', importRoster: '名簿を取り込んだ（人数）', saveSettings: '設定を保存した', purge: '記録を消した（人数）', addIncident: '事案を登録した（児童の数）', updateIncident: '事案を直した（児童の数）', decide: 'クラス替えを決めた（人数）', undoDecide: '決定を取り消した', pruneLog: '古い記録を消した（件数）', clearSuggestions: '目安箱の意見を消した（件数）', addUserByWindow: '受付で一般ユーザーに登録された', addAdminByWindow: '受付で管理者に登録された', openAdminWindow: '管理者の受付を開いた（分）', classNames: '組の番号を決めた', registerDevice: '端末を登録した（台数）', openDeviceWindow: '端末の登録の受付を開いた（分）', closeDeviceWindow: '端末の登録の受付を閉じた', revokeDevice: '端末の登録を取り消した（残りの台数）', resetDevices: '端末の登録をすべて消した' };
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
  function logTab() {
    var esc = App.esc;
    if (!T.log) {
      App.pf().readLog().then(function (l) { T.log = l; if (App.st.screen === 'settings' && T.tab === 'log') render(); }, function (e) { App.toast(String(e && e.message || e)); });
      return '<div class="empty">読み込み中<span class="ldots" aria-hidden="true"></span></div>';
    }
    return perfBox() + '<p class="note">このアプリで誰がいつ何をしたかの記録です（新しい順に200件）。同じ人が同じ学年を開き直した時は10分に1回だけ残します。見覚えのない人や時刻があれば、利用者の一覧を見直してください。</p>' +
      (T.log.length ? '<table class="r ro"><thead><tr><th>日時</th><th style="text-align:left">教員</th><th style="text-align:left">したこと</th><th>数</th></tr></thead><tbody>' + T.log.map(function (r) {
        var d = new Date(r.at), at = isNaN(d) ? r.at : d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate() + ' ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
        return '<tr><td>' + esc(at) + '</td><td style="text-align:left">' + esc(r.by) + '</td><td style="text-align:left">' + esc(LOG_NAMES[r.action] || r.action) + '</td><td>' + esc(r.n) + '</td></tr>';
      }).join('') + '</tbody></table>' : '<div class="empty">記録はありません</div>');
  }

  // 端末（仮実装）：受付を開くと10分間、アクセスした端末を登録する。登録が1台も無い間は制限しない
  function devTab() {
    var esc = App.esc, D = T.dev;
    if (!D) {
      App.pf().devices().then(function (d) { T.dev = d; if (App.st.screen === 'settings' && T.tab === 'devices') render(); }, function (e) { App.toast(String(e && e.message || e)); });
      return '<div class="empty">読み込み中<span class="ldots" aria-hidden="true"></span></div>';
    }
    var left = D.window ? Math.max(0, Math.round((new Date(D.window.until) - Date.now()) / 1000)) : 0;
    var fmt = function (iso) { var d = new Date(iso); return isNaN(d) ? '' : (d.getMonth() + 1) + '/' + d.getDate() + ' ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); };
    return '<p class="note"><b>仮実装</b>：登録された端末が1台も無い間は、どの端末でも開けます。1台でも登録されると、登録した端末だけが開けます。<br>受付のボタンを押すと、押した端末と、その間にこのアプリを開いた校務用の端末（ChromeOS・Windows）が登録されます。携帯電話は登録されません。<br>締め出された時は、所有者がスクリプトのエディタで <code>resetDevices</code> を実行すると、登録がすべて消えます。</p>' +
      (D.demo ? '<p class="note">見本・試行では端末の登録は動きません。</p>' : '') +
      '<div class="rbar">' + (D.window ? '<span class="lab" id="dleft" data-until="' + esc(D.window.until) + '">' + (D.window.role === 'admin' ? '<b style="color:var(--warn,#C0330A)">管理者</b>を' : '一般の利用者を') + '受付中：残り ' + Math.floor(left / 60) + '分' + ('0' + left % 60).slice(-2) + '秒（' + esc(D.window.by) + '）</span><button class="btn" id="dclose">受付を閉じる</button><button class="btn" id="dreload">一覧を更新</button>'
        : '<button class="btn primary" data-dopen="user">10分間 一般ユーザーを受け付ける</button><button class="btn warnbtn" data-dopen="admin">10分間 管理者を受け付ける</button>') + '</div>' +
      '<p class="note">受付の間にこのアプリを開いた教員（<code>@' + esc(C.TEACHER_DOMAIN) + '</code>）は、利用者の一覧に<b>一般ユーザー</b>か<b>管理者</b>として載り、開いた校務用の端末も登録されます。管理者の受付は、開いた人全員が管理者になるので、人を絞った場で短く使ってください。</p>' +
      (D.list.length ? '<table class="r ro"><thead><tr><th>OS</th><th>画面</th><th style="text-align:left">登録した人</th><th>登録</th><th>最後に使った</th><th>経路</th><th></th></tr></thead><tbody>' + D.list.map(function (x) {
        return '<tr><td>' + esc(x.os) + (x.id === D.mine ? '<br><b>この端末</b>' : '') + '</td><td>' + esc(x.screen) + '</td><td style="text-align:left">' + esc(x.by) + '</td><td>' + fmt(x.at) + '</td><td>' + fmt(x.last) + '</td><td>' + (x.how === 'admin' ? '受付を開いた端末' : x.how === 'window-admin' ? '受付の間（管理者）' : '受付の間') + '</td>' +
          '<td><button class="btn" data-drev="' + esc(x.id) + '">取り消す</button></td></tr>';
      }).join('') + '</tbody></table>' : '<div class="empty">登録された端末はありません（制限なし）</div>');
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
      return '<div class="empty">読み込み中<span class="ldots" aria-hidden="true"></span></div>';
    }
    return '<p class="note">メニューの下の「目安箱」から届いた意見です（' + T.sugg.length + '件）。送った人は記録していません。年度末に「まとめてコピー」して、改善を頼む時に渡してください。</p>' +
      (T.sugg.length ? '<div class="rbar"><button class="btn primary" id="sgcopy">まとめてコピー</button><button class="btn danger" id="sgclear">読んだ意見を消す…</button></div><table class="r ro"><thead><tr><th>日付</th><th style="text-align:left">意見</th></tr></thead><tbody>' +
        T.sugg.slice().reverse().map(function (x) { return '<tr><td>' + esc(String(x.at).slice(0, 10)) + '</td><td style="text-align:left;white-space:pre-wrap">' + esc(x.text) + '</td></tr>'; }).join('') + '</tbody></table>'
        : '<div class="empty">まだ意見はありません</div>');
  }

  function yearTab() {
    var esc = App.esc, s = T.s;
    if (!T.cand) {
      App.pf().leaveCandidates().then(function (c) { T.cand = c; T.pick = {}; /* 元に戻せないので、初めは誰も選ばない */ if (App.st.screen === 'settings' && T.tab === 'year') render(); });
      return '<div class="empty">読み込み中<span class="ldots" aria-hidden="true"></span></div>';
    }
    var n = T.cand.filter(function (x) { return T.pick[x.id]; }).length;
    // 年度末の手順：3月の決定から4〜5月の後片付けまでを、上から順に並べる（決定の状態はメニューの学年の一覧から）
    var gs = App.st.grades || [], und = gs.filter(function (x) { return x.grade <= 5 && x.count && !x.decided; }).map(function (x) { return C.gradeLabel(x.grade); });
    var step = function (done, html) { return '<li' + (done ? ' class="done"' : '') + '>' + (done ? '✓ ' : '') + html + '</li>'; };
    var list = '<h3 style="margin:0 0 6px">年度末の手順</h3><ol class="ylist">' +
      step(!und.length, '<b>3月31日まで</b>：新1年〜5年のクラス替えを決定し、「組の番号を決める」で組の番号を当てる（決定は管理者だけ。4月1日を過ぎると取り消せない）' + (und.length ? '<br><span class="warn">まだ決定していない学年：' + esc(und.join('・')) + '</span>' : '')) +
      step(false, '<b>4月1日</b>：年度は自動で切り替わる（決定で作った来年度の名簿が、今年度の名簿になる）') +
      step(false, '<b>4月</b>：入学した1年の、本来の児童IDの入った名簿を1年に貼る（仮の番号の児童と名前で照らして付け替わる）') +
      step(false, '<b>4月</b>：設定の「利用者と担任」で、異動した教員を消し、来た教員を足し、担任の学年と組を直す（来た教員は「端末」の「一般ユーザーを受け付ける」で、本人と端末を一度に登録できる）。異動した教員の端末は「端末」で取り消す') +
      step(false, '<b>4〜5月</b>：下の「卒業・転出した児童の記録を消す」') +
      step(false, '<b>年度末</b>：「目安箱」で意見をまとめてコピーして改善を頼み、読んだ意見を消す') +
      step(false, '記録（「記録」タブ）は、1年より古い行を毎週自動で消す。<button class="btn" id="plog">今すぐ消す</button>') +
      '</ol>';
    return list + '<h3 style="margin:14px 0 6px">卒業・転出した児童の記録を消す</h3>' +
      '<p class="note">今年度の名簿にいない児童です。消すと、名簿・配慮項目・つける離す・事案との結び付きから、その児童の行が消えます。結び付く児童がいなくなった事案は、名前とURLを消します。<b>元に戻せません。</b>スプレッドシートの版の履歴と、ドライブの事案の文書そのものは残ります。</p>' +
      '<div class="rbar"><span class="lab">卒業・転出した後も残す年数</span>' + [0, 1, 2, 3, 4, 5, 6].map(function (y) {
        return '<button class="lv" data-keep="' + y + '" aria-pressed="' + (+s.keepYears === y) + '">' + (y ? y + '年度' : '残さない') + (y === C.KEEP_YEARS_DEFAULT ? '（既定）' : '') + '</button>';
      }).join('') + '</div>' +
      '<div class="rbar"><label class="lab" for="inckeep">事案に関わった児童を残す年数</label><select id="inckeep">' + (function () {
        var o = ''; for (var y = C.INC_KEEP_MIN; y <= C.INC_KEEP_MAX; y++) o += '<option value="' + y + '"' + (C.incKeep(s.incKeepYears) === y ? ' selected' : '') + '>' + y + '年度' + (y === C.INC_KEEP_DEFAULT ? '（既定）' : '') + '</option>';
        return o;
      })() + '</select></div><p class="note">事案に関わった児童は、上の年数とこの年数の長い方まで候補に出しません。年数の正本は教育委員会の文書管理規程です。分からない間は短くしないでください（消した記録は戻せません）。</p>' +
      (T.cand.length ? '<table class="r"><thead><tr><th><input type="checkbox" id="pall"' + (n === T.cand.length ? ' checked' : '') + ' aria-label="すべて"></th><th>理由</th><th>最後の年度</th><th>学年-組-番</th><th style="text-align:left">名前</th><th>事案</th></tr></thead><tbody>' +
        T.cand.map(function (x) {
          return '<tr><td><input type="checkbox" data-pp="' + x.id + '"' + (T.pick[x.id] ? ' checked' : '') + '></td><td>' + x.reason + '</td><td>' + x.fy + '</td><td>' + x.grade + '-' + (x.cls + 1) + '-' + x.no + '</td><td style="text-align:left">' + esc(x.name) + '</td><td>' + (x.incidents || '') + '</td></tr>';
        }).join('') + '</tbody></table><div class="rbar" style="margin-top:8px"><button class="btn danger" id="purge"' + (n ? '' : ' disabled') + '>選んだ' + n + '人の記録を消す…</button></div>' :
        '<div class="empty">消す候補はありません</div>');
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
  function set(fn) { fn(); T.dirty = true; }
  App.screens.settings = {
    enter: function () {
      T.tab = 'attrs'; T.gj = null; T.cand = null; T.log = null; T.dev = null; T.sugg = null; T.dirty = false;
      App.$('main').innerHTML = '<div class="empty">読み込み中<span class="ldots" aria-hidden="true"></span></div>';
      App.pf().settings().then(function (r) { T.s = clone(r.settings); App.me = r.me; render(); });
    },
    render: function () { if (T.s) render(); },
    dirty: function () { return !!T.dirty; },
    // 受付で利用者の一覧が増えるので、設定を読み直す（タブはそのまま）
    reloadSettings: function () { App.pf().settings().then(function (r) { if (!T.dirty) T.s = clone(r.settings); App.me = r.me; render(); }); },
    click: function (t) {
      var x, s = T.s;
      if ((x = t.closest('[data-stab]'))) { T.tab = x.dataset.stab; if (T.tab === 'log') { T.log = null; T.perf = null; } if (T.tab === 'devices') T.dev = null; if (T.tab === 'sugg') T.sugg = null; render(); return true; }
      if ((x = t.closest('[data-isz]'))) { App.setIconScale(+x.dataset.isz); render(); App.toast('アイコンの大きさを「' + x.textContent + '」にしました'); return true; }
      if ((x = t.closest('[data-aw]'))) { var p = x.dataset.aw.split(':'); set(function () { s.attrs[p[0]].w = +p[1]; }); render(); if (+p[1] === C.MUST) App.toast(C.MUST_WARN); return true; }
      if (t.closest('#tadd')) { set(function () { s.teachers.push({ email: '', grade: 0, cls: 0, admin: false }); }); render(); return true; }
      if (t.closest('#tme')) { set(function () { s.teachers.push({ email: App.me.email, grade: App.st.grade, cls: 1 }); }); render(); return true; }
      if ((x = t.closest('[data-tdel]'))) { set(function () { s.teachers.splice(+x.dataset.tdel, 1); }); render(); return true; }
      if ((x = t.closest('[data-keep]'))) {
        s.keepYears = +x.dataset.keep; T.cand = null;
        App.save(function () { return App.pf().saveSettings(s); }).then(function () { render(); });
        return true;
      }
      if (t.closest('#purge')) { purgeDialog(); return true; }
      if (t.closest('#sgclear')) {
        if (!confirm('目安箱の意見 ' + T.sugg.length + '件をすべて消します。先に「まとめてコピー」で写しましたか？')) return true;
        App.save(function () { return App.pf().clearSuggestions(); }).then(function (r) { T.sugg = null; render(); App.toast('意見を' + r.n + '件消しました'); });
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
          T.s = clone(saved); T.dirty = false; App.applySettings(saved); render(); App.toast('設定を保存しました');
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
      else if (t.dataset.tg != null) set(function () { s.teachers[+t.dataset.tg].grade = +t.value; });
      else if (t.dataset.tc != null) set(function () { s.teachers[+t.dataset.tc].cls = +t.value; });
      else if (t.dataset.tadm != null) set(function () { s.teachers[+t.dataset.tadm].admin = t.checked; });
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
        s.incKeepYears = nv; T.cand = null;
        App.save(function () { return App.pf().saveSettings(s); }).then(function () { render(); App.toast('事案に関わった児童を残す年数を' + nv + '年度にしました'); });
        return;
      }
      else if (t.id === 'pall') { T.cand.forEach(function (x) { T.pick[x.id] = t.checked; }); render(); return; }
      else if (t.dataset.pp) { T.pick[t.dataset.pp] = t.checked; render(); return; }
      else return;
      var b = App.$('ssave'); if (b) b.disabled = false;
    }
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
