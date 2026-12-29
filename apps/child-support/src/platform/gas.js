// Platform層（本番）。platform/demo.js と同じ名前・同じ形の非同期 API を、google.script.run で GAS に送る。
// 版の照合：画面の PAGE_BUILD とサーバーの SERVER_BUILD が違えば、貼り忘れとして画面の上に警告を出す
// （principles/gas-javascript-notes.md §4。値は scripts/build.py が両方に同じものを焼き込む）。
(function (g) {
  'use strict';
  var C = g.CONFIG;
  var PAGE_BUILD = '@@BUILD@@';
  var planVer = {}; // 学年 → 読み込んだ時の案の版（同時保存の検知に使う）
  var pairsVer = {}, incRev = {}; // つける・離すの版、事案ごとの版（ほかの先生が先に直していたら上書きしない）
  var conflict = function (who, what) { var e = new Error((who ? (g.App && g.App.who ? g.App.who(who) : who) : 'ほかの先生') + ' が' + what + 'を先に保存しました。メニューから開き直してください（この画面の変更は保存されていません）'); e.noRetry = true; return e; };
  var keepRev = function (x) { if (x && x.id != null && x.rev) incRev[x.id] = x.rev; return x; };
  var warned = false;

  function warnBuild(server) {
    if (warned || server === PAGE_BUILD) return;
    warned = true;
    var d = document.createElement('div');
    d.setAttribute('role', 'alert');
    d.style.cssText = 'background:#fbe7e1;color:#C0330A;border:2px solid #C0330A;padding:6px 10px;font-weight:700;margin-bottom:6px';
    d.textContent = '画面とサーバーの版が違います（画面 ' + PAGE_BUILD + '／サーバー ' + server + '）。Code.gs と Index.html を同じ版で貼り直し、デプロイを「新しいバージョン」で更新してください。';
    document.body.insertBefore(d, document.body.firstChild);
  }

  // 端末の登録：合い言葉はこの端末のブラウザにだけ置く。毎回の呼び出しに、合い言葉と端末の種類を添える
  var DEV_KEY = 'classSplit.device';
  function devToken() { try { return localStorage.getItem(DEV_KEY) || ''; } catch (e) { return ''; } }
  function devInfo(st) { var i = C.deviceInfo(navigator, screen); i.t = devToken(); if (st && st.probe) i.probe = 1; return { __dev: i }; }
  // 一斉に開いた時：GAS は所有者1人あたり同時に動ける数に上限があり、超えた呼び出しは中身が動かずに失敗する。
  // その失敗と「ほかの人が保存中（鍵が取れなかった＝中身は動いていない）」は、少し待ってやり直す（1〜3秒・ずらして・3回まで）。
  // 読み出しの処理は、スプレッドシートの込み合いで途中で失敗した時もやり直す（書き込みは二重にならないよう、やり直さない）
  var READ_API = /^api(Menu|Boot|ListGrades|RosterYears|Perf|ReadLog|AdminStatus|AllIncidents|SchoolKids|SibKids|SchoolIncidents|Settings|Devices|TrashList|LeftKids|LeaveCandidates|Families|ReserveList|Suggestions|Photo|LoadDraft|FetchTitle)$/;
  var BUSY = /too many simultaneous|simultaneous invocations|invoked too many times|同時に実行|同時実行|ほかの人が保存中/i;
  var TRANSIENT = /service unavailable|internal error|サーバー エラー|サーバーエラー|server error|timed out|タイムアウト|try again|もう一度お試し/i;
  function call() { return callSt(null, Array.prototype.slice.call(arguments)); }
  // st：負荷の試験で、やり直しの回数とサーバーの時間を数える入れ物（普段は null）
  function callSt(st, args) {
    var name = args[0], tries = 0;
    var once = function () { return call1(st, args); };
    var again = function (e) {
      var m = String(e && e.message || e), ok = BUSY.test(m) || (READ_API.test(name) && TRANSIENT.test(m)); // 書き込みが時間切れで失敗した時は、中で書けている場合があるので、やり直さない
      if (!ok || e.device || tries >= 3) throw e;
      tries++; if (st) st.retries = tries;
      var wait = 700 * tries + Math.floor(Math.random() * 900); // ずらして、全員が同じ瞬間にやり直さないように
      if (g.console) console.info('[クラス替え] ' + name + '：込み合っているので ' + wait + 'ms 後にやり直します（' + tries + '回目）');
      return new Promise(function (r) { setTimeout(r, wait); }).then(once).catch(again);
    };
    return once().catch(again);
  }
  function call1(st, all) {
    var name = all[0], args = all.slice(1);
    args.push(devInfo(st));
    var t0 = Date.now();
    return new Promise(function (res, rej) {
      var run = g.google.script.run
        .withSuccessHandler(function (s) {
          var r = JSON.parse(s);
          if (st) { st.ms = r.ms; st.ph = r.ph || null; }
          if (g.console && r.ms != null && !st) console.info('[クラス替え] ' + name + '：サーバー ' + r.ms + 'ms／往復 ' + (Date.now() - t0) + 'ms');
          warnBuild(r.build);
          if (r.dev) { try { localStorage.setItem(DEV_KEY, r.dev); } catch (x) { /* 保存できないと次から締め出される */ } }
          if (r.ok) res(r.v);
          else { var e = new Error(r.err); e.noRetry = !!r.user; e.device = !!r.device; rej(e); }
        })
        .withFailureHandler(function (e) { var x = e instanceof Error ? e : new Error(String(e)); x.transport = true; rej(x); }); // 中身が動く前の失敗（同時実行の上限・通信）
      // サーバーに関数が無い＝画面とサーバーの版が違う（貼り忘れ・保存忘れ・デプロイの更新忘れ）。何が無いかを出す
      if (typeof run[name] !== 'function') {
        var e = new Error('サーバーに「' + name + '」がありません（画面の版 ' + PAGE_BUILD + '）。Code.gs・Index.html・appsscript.json の3つを同じ版で貼り直して保存し、「デプロイを管理 → 編集 → 新バージョン」で更新してください。');
        e.noRetry = true; rej(e); return;
      }
      run[name].apply(run, args);
    });
  }

  g.Platforms = g.Platforms || {};
  g.Platforms.gas = {
    name: 'gas',
    fiscalYear: C.fiscalYear(),
    listGrades: function (fy) { return call('apiListGrades', fy || 0); },
    rosterYears: function () { return call('apiRosterYears'); },
    menu: function (fy) { return call('apiMenu', fy || 0); }, // 学年の一覧・設定・年度の一覧を1回で
    perf: function () { return call('apiPerf'); },
    warm: function () { return call('apiWarm'); },
    // 負荷の試験：n人がメニューを開き、続けて学年を開く（spreadMs の間に散らして始める。0＝同時）。cold：先に覚えを空にする
    loadTest: function (n, spreadMs, cold, onStep) {
      var people = [], done = 0, t0;
      var one = function (name, args) {
        var st = { probe: true, name: name, retries: 0, ms: null, t: 0, err: '' }, s0 = Date.now();
        return callSt(st, [name].concat(args)).then(function () { st.t = Date.now() - s0; return st; }, function (e) { st.t = Date.now() - s0; st.err = String(e && e.message || e); return st; });
      };
      return (cold ? call('apiProbeCold') : Promise.resolve()).then(function () {
        t0 = Date.now();
        for (var i = 0; i < n; i++) people.push(new Promise(function (r) { setTimeout(r, spreadMs ? Math.floor(Math.random() * spreadMs) : 0); }).then((function (i) {
          return function () { return one('apiMenu', [0]).then(function (a) { return one('apiBoot', [1 + i % 6]).then(function (b) { done++; if (onStep) onStep(done, n); return [a, b]; }); }); };
        })(i)));
        return Promise.all(people);
      }).then(function (r) { return { calls: [].concat.apply([], r), total: Date.now() - t0, n: n, spread: spreadMs, cold: !!cold }; });
    },
    boot: function (grade) {
      return call('apiBoot', grade).then(function (d) {
        planVer[grade] = d.plans.ver || 0; pairsVer[grade] = d.pairsVer || 0;
        (d.incidents || []).forEach(keepRev);
        d.planMeta = { makes: d.plans.makes || [], roots: d.plans.roots || [], adopt: d.plans.adopt || null }; // 作り方と仮決め（全体図）
        d.plans = d.plans.plans || [];
        return d;
      });
    },
    setAttr: function (fy, grade, id, k, v, text, incs) { return call('apiSetAttr', fy, grade, id, k, v, text, incs); },
    setAttrs: function (list) { return call('apiSetAttrs', list); },
    updateKids: function (fy, grade, list) { return call('apiUpdateKids', fy, grade, list); },
    gaijiFound: function () { return call('apiGaijiFound'); },
    setClassCount: function (fy, grade, n) { return call('apiSetClassCount', fy, grade, n); },
    savePlans: function (grade, plans, meta) {
      return call('apiSavePlans', grade, plans, planVer[grade] || 0, meta || null).then(function (r) {
        if (r.conflict) {
          var e = new Error((r.by || 'ほかの人') + ' が案を先に保存しました。メニューから開き直してください（この画面の変更は保存されていません）');
          e.noRetry = true;
          throw e;
        }
        planVer[grade] = r.ver;
        return r;
      });
    },
    addPhoto: function (id, b64, mime) { return call('apiAddPhoto', id, b64, mime); },
    removePhoto: function (id, fid) { return call('apiRemovePhoto', id, fid); },
    photo: function (fid) { return call('apiPhoto', fid); },
    addIncident: function (x) { return call('apiAddIncident', x).then(keepRev); },
    updateIncident: function (id, x) { return call('apiUpdateIncident', id, x, incRev[id] || '').then(function (r) { if (r.conflict) throw conflict(r.by, 'この事案'); return keepRev(r); }); },
    fetchTitle: function (url) { return call('apiFetchTitle', url); },
    saveDraft: function (grade, d) { return call('apiSaveDraft', grade, d); },
    loadDraft: function (grade) { return call('apiLoadDraft', grade); },
    // 報告書：サーバーは中身（base64）だけを返す。この端末に保存する形にして渡す（ドライブには作らない）
    exportReport: function (kind, values, incId, seq) {
      return call('apiExportReport', kind, values, incId, seq).then(function (r) {
        var bin = atob(r.b64), a = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
        return { name: r.name, url: URL.createObjectURL(new Blob([a], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })), download: true };
      });
    },
    build: PAGE_BUILD,
    schoolKids: function () { return call('apiSchoolKids'); },
    sibKids: function () { return call('apiSibKids'); }, // 兄弟の候補
    families: function () { return call('apiFamilies'); }, // 全校の在籍と家庭数
    twinSave: function (x) { return call('apiTwinSave', x); }, // 双子の確認
    reserveList: function () { return call('apiReserveList'); },
    reserveSave: function (x) { return call('apiReserveSave', x); },
    reserveCancel: function (gid) { return call('apiReserveCancel', gid); },
    reserveRun: function () { return call('apiReserveRun'); },
    setScores: function (fy, grade, v) { return call('apiSetScores', fy, grade, v); },
    allIncidents: function () { return call('apiAllIncidents').then(function (l) { l.forEach(keepRev); return l; }); },
    incident: function (id) { return call('apiIncident', id).then(keepRev); }, // 事案を1件、関係図・報告書の本文まで（一覧には要約だけが来る）
    searchIncidents: function (q) { return call('apiSearchIncidents', q); }, // 記録の本文で探す（言葉ごとに、含まれていた事案）
    schoolIncidents: function () { return call('apiSchoolIncidents'); },
    decide: function (grade, plan) { return call('apiDecide', grade, plan); },
    addTransfer: function (grade, x) { return call('apiAddTransfer', grade, x); },
    removeTransfer: function (grade, id) { return call('apiRemoveTransfer', grade, id); },
    leftKids: function (fy, grade) { return call('apiLeftKids', fy, grade); },
    restoreKid: function (fy, grade, id, cls) { return call('apiRestoreKid', fy, grade, id, cls); },
    updateKid: function (fy, grade, id, x) { return call('apiUpdateKid', fy, grade, id, x); },
    setMails: function (list) { return call('apiSetMails', list); },
    setKidClass: function (fy, grade, id, cls) { return call('apiSetKidClass', fy, grade, id, cls); },
    removeKids: function (fy, grade, ids, reason) { return call('apiRemoveKids', fy, grade, ids, reason); },
    importRoster: function (fy, grade, rows, opt) { return call('apiImportRoster', fy, grade, rows, opt || {}); },
    adminStatus: function () { return call('apiAdminStatus'); },
    readLog: function () { return call('apiReadLog'); },
    savePairs: function (grade, pairs) { return call('apiSavePairs', grade, pairs, pairsVer[grade] || 0).then(function (r) { if (r.conflict) throw conflict(r.by, 'つける・離す'); pairsVer[grade] = r.ver; return r; }); },
    undoDecide: function (grade) { return call('apiUndoDecide', grade); },
    setClassNames: function (grade, names) { return call('apiSetClassNames', grade, names); },
    settings: function () { return call('apiSettings'); },
    saveSettings: function (s) { return call('apiSaveSettings', s); },
    saveMyView: function (v) { return call('apiSaveMyView', v); },
    setMyName: function (name) { return call('apiSetMyName', name); },
    leaveCandidates: function () { return call('apiLeaveCandidates'); },
    purge: function (ids) { return call('apiPurge', ids); },
    trashIncident: function (id) { return call('apiTrashIncident', id); },
    trashList: function () { return call('apiTrashList'); },
    restoreIncident: function (id) { return call('apiRestoreIncident', id); },
    emptyTrash: function (ids) { return call('apiEmptyTrash', ids || []); },
    suggest: function (text, screen) { return call('apiSuggest', text, screen); },
    suggestions: function () { return call('apiSuggestions'); },
    clearSuggestions: function () { return call('apiClearSuggestions'); },
    pruneLog: function () { return call('apiPruneLog'); },
    devices: function () { return call('apiDevices'); },
    openDeviceWindow: function (role) { return call('apiOpenDeviceWindow', role); },
    closeDeviceWindow: function () { return call('apiCloseDeviceWindow'); },
    revokeDevice: function (id) { return call('apiRevokeDevice', id); }
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
