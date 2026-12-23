/* 事案管理：描く（左右の欄・初めの画面・事案カード・見る画面）。screens/incidents.js の中に差し込まれる（同じ閉じた範囲の変数を使う）。単独では動かない */
  // ===== 描く =====
  // 左（事案の一覧）と右（記入補助）は、作る・直す・追記の時だけ出す。一覧は事案の一覧の画面の検索設定（学年・言葉）に合わせる
  function sided() { return I.mode === 'form' || I.mode === 'add2'; }
  function sideList() {
    var q = (I.q || '').trim(), list = shownOf(homeList(), q);
    return '<div class="ihead"><button class="ifold" id="ilistT" title="事案の一覧を畳む" aria-label="事案の一覧を畳む">' + IC.listClose + '</button></div>' +
      '<div class="note">' + esc(homeNote(homeList(), list, q)) + '</div><div class="icards one" id="icards">' + cardsHtml(list) + '</div>';
  }
  function render() {
    if (!sided()) { App.$('main').innerHTML = '<div class="iwrap solo"><div class="ipane" id="ipane">' + pane() + '</div></div>'; mountDg(); autosizeAll(); showExtra(); return; }
    var h = '<div class="iwrap' + (FOLD.list ? ' lc' : '') + (FOLD.assist ? ' ac' : '') + '"><div class="ilist">';
    if (FOLD.list) h += '<button class="ifold" id="ilistT" title="事案の一覧を開く" aria-label="事案の一覧を開く">' + IC.listOpen + '</button><button class="ivlab" id="ilistT2" tabindex="-1">事案の一覧</button>';
    else h += sideList();
    h += '</div><div class="ipane" id="ipane">' + pane() + '</div><aside class="iassist" id="iassist">' + assistHtml() + '</aside></div>';
    App.$('main').innerHTML = h;
    mountDg(); autosizeAll(); showExtra();
  }
  function pane() {
    if (I.mode === 'form') return formHtml();
    var dr = I.draft && I.draft.draft;
    var banner = dr ? '<div class="notebox idb">書きかけがあります（' + esc(dr.mode === 'add2' ? 'その後の経緯の追記' : dr.form.edit != null ? '事案を直す' : '新しい事案') + '・' + esc(String(I.draft.at || '').slice(5, 16).replace('T', ' ')) + '）' +
      '<button class="btn primary" id="idrGo">続きを書く</button><button class="btn" id="idrDel">捨てる</button></div>' : '';
    if (I.mode === 'add2') return add2Html(incOf(I.sel));
    return banner + paneView();
  }
  function paneView() {
    var x = I.sel != null && incOf(I.sel);
    if (!x) return homeHtml();
    var back = '<button class="btn ib iback" id="ihome">' + IC.listClose + '事案の一覧へ</button>';
    if (x.lite) { loadSel(x); return back + '<h2>' + esc(titleOf(x)) + '</h2><div class="empty">読み込み中<span class="ldots" aria-hidden="true"></span></div>'; }
    return back + viewHtml(x);
  }
  // 選んだ事案の本文を読み、読めたら見る画面を描く（その間に別の事案や一覧へ移っていたら描かない）
  function loadSel(x) {
    var id = x.id;
    ensureFull(x).then(function () {
      if (App.st.screen === 'incidents' && I.sel === id && I.mode === 'view') rerenderPane();
    }, function (e) {
      App.toast('事案を読めませんでした：' + (e && e.message || e));
      if (App.st.screen === 'incidents' && I.sel === id && I.mode === 'view') { I.sel = null; render(); }
    });
  }

  // ===== 初めの画面：新規作成と検索、その下に事案カード（新しい順） =====
  var TYPE_IC = {
    '対人': SVG('<circle cx="8" cy="8" r="3"/><circle cx="16" cy="8" r="3"/><path d="M3 20c0-3 2-5 5-5s5 2 5 5M11 20c0-3 2-5 5-5s5 2 5 5"/>'),
    '物損': SVG('<path d="M4 6h7l-2 5 3 2-1 5H4zM14 6h6v12h-7l1-4-3-2z"/>'),
    'いじめ': SVG('<path d="M12 3l9 16H3z"/><path d="M12 10v4M12 17v.5"/>'),
    'けが': SVG('<rect x="3" y="8" width="18" height="8" rx="4" transform="rotate(-35 12 12)"/><path d="M11 11l2 2M13 11l-2 2"/>'),
    '虞犯': SVG('<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M12 8v5M12 16v.5"/>'), // 盾に「！」（非行のおそれ）
    'その他': SVG('<circle cx="12" cy="12" r="8"/><path d="M8 12h.5M12 12h.5M16 12h.5"/>')
  };
  var ST_IC = {
    open: SVG('<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>'),
    watch: SVG('<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.5"/>'),
    closed: SVG('<circle cx="12" cy="12" r="8"/><path d="M8 12l3 3 5-6"/>'),
    due: SVG('<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4M16 3v4M8 13l3 3 5-5"/>')
  };
  // 報告済み：書類に✓の印（見る画面の報告のボタン）
  var REP_IC = SVG('<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4"/><path d="M9 14l2.5 2.5L16 11"/>');
  // 報告済みのバッジ：金色の丸に「報」、右上に青い✓。カードの右上に、枠に重ねて置く（学年のタグに重なってよい）
  function repBadge(rp) {
    if (!rp.reported) return '';
    var t = esc(Rp.md(rp.reported)) + 'に報告済み';
    return '<span class="irbadge" title="' + t + '" aria-label="' + t + '">報<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12.5l5 5L20 6.5" stroke="currentColor" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';
  }
  // いじめの報告の段階：決めていなければ、様式Ⅱ用の追記があれば様式Ⅱ、なければ様式Ⅰ
  function levelOf(x) {
    var rp = repOf(x);
    if (rp.level) return rp.level;
    return rp.s2.sd.length || rp.s2.vi.length || rp.s2.ha.length || Object.keys(rp.s2v || {}).length ? 'f2' : 'f1';
  }
  function gradesOf(x) {
    var gs = [];
    x.ids.forEach(function (id) { var k = kidAt(id, x.date); if (k && k.grade && gs.indexOf(k.grade) < 0) gs.push(k.grade); });
    return gs.sort();
  }
  function tagsHtml(x) {
    var rp = repOf(x), h = '<div class="itags">';
    var gs = gradesOf(x); if (gs.length) h += '<span class="itg ig">' + gs.join('・') + '年</span>';
    typesOf(x.type).forEach(function (t) {
      if (t === 'いじめ') {
        var lv = C.BULLY_LEVELS.filter(function (b) { return b.k === levelOf(x); })[0];
        h += '<span class="itg ib2" style="background:' + lv.c + ';color:' + lv.t + ';border-color:' + lv.c + '">' + TYPE_IC['いじめ'] + 'いじめ・' + esc(lv.label) + '</span>';
      } else h += '<span class="itg">' + (TYPE_IC[t] || TYPE_IC['その他']) + typeHtml(t) + '</span>';
    });
    var st = C.STATUS.filter(function (s0) { return s0.k === rp.status; })[0] || C.STATUS[0];
    h += '<span class="itg ist st-' + st.k + '">' + ST_IC[st.k] + esc(st.label) + '</span>';
    if (isDue(x)) h += '<span class="itg ist st-due">' + ST_IC.due + '解消の確認</span>';
    return h + '</div>';
  }
  // 言葉ごとに、題名・種別・児童名など（手元）か、記録の本文（サーバーで探した結果）のどちらかに含まれていれば合う
  function matchQ(x, q) {
    if (!q) return true;
    var rp = repOf(x), txt = [x.type, x.title, x.detail, rp.reported ? '報告済み' : '未報告'].concat(x.ids.map(kidName), x.ids.map(function (id) { return (D().kids[id] || {}).kana || ''; })); // 「報告済み」「未報告」でも探せる
    ['hk', 'kk', 'sd'].forEach(function (k) { rp.s1[k].forEach(function (r) { txt.push(r.t); }); }); // 本文を読んだ事案は手元でも探す
    var all = C.searchKey(txt.join(' ')), bh = BODYQ.q === q && BODYQ.hits && BODYQ.hits[x.id] || [];
    return q.split(/[ 　]+/).filter(Boolean).every(function (w, i) { return all.indexOf(C.searchKey(w)) >= 0 || bh.indexOf(i) >= 0; });
  }
  // 記録の本文での検索：一覧には本文が無いので、サーバーで探す。打ち終えて0.4秒後に1回。同じ言葉はもう一度頼まない
  var BODYQ = { q: '', hits: null, err: false, t: 0 };
  function bodySearch(q) {
    if (BODYQ.q === q) return;
    clearTimeout(BODYQ.t);
    BODYQ = { q: q, hits: q ? null : {}, err: false, t: 0 };
    if (!q) return;
    BODYQ.t = setTimeout(function () {
      App.pf().searchIncidents(q).then(function (r) {
        if (BODYQ.q !== q) return;
        BODYQ.hits = (r && r.hits) || {}; if (App.st.screen === 'incidents') refreshCards();
      }, function () {
        if (BODYQ.q !== q) return;
        BODYQ.hits = {}; BODYQ.err = true; if (App.st.screen === 'incidents') refreshCards();
      });
    }, 400);
  }
  function shownOf(list, q) { bodySearch(q); return list.filter(function (x) { return matchQ(x, q); }); }
  function homeHtml() {
    var list = homeList();
    if (homeOthers() && !ALLINC) loadAllInc().then(refreshCards);
    var q = (I.q || '').trim(), shown = shownOf(list, q);
    var dflt = !homeFiltered();
    var h = '<div class="ihome"><button class="big ihb" id="iadd2nd">' + IC.plus + '<b>事案を新規作成</b></button>' +
      '<label class="big ihb ihs">' + SVG('<circle cx="11" cy="11" r="6"/><path d="M16 16l4 4"/>') + '<input id="iq" value="' + esc(I.q || '') + '" placeholder="事案を検索（名前・種別・内容）" autocomplete="off">' +
      '</label>' +
      '<button type="button" class="big ihb ihf' + (dflt ? '' : ' on') + '" id="ihset" title="学年・種別・いじめの段階・対応の状況・報告で絞り込む">' + homeFilterLabel() + '</button>' +
      '<label class="big ihb ihsort">' + SVG('<path d="M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4"/>') + '<span>並び替え</span><select id="isort">' + SORTS.map(function (s0) { return '<option value="' + s0.k + '"' + ((HOME.sort || 'imp') === s0.k ? ' selected' : '') + '>' + esc(s0.label) + '</option>'; }).join('') + '</select></label></div>';
    h += '<div class="inoterow"><div class="note" id="inote">' + homeNote(list, shown, q) + '</div><button class="linkbtn" id="itrashbox">🗑 ゴミ箱を見る</button></div>'; // 件数の文は検索のたびに書き換わるので、ゴミ箱のボタンは外に置く
    h += '<div class="ichips" id="ichips"' + (homeFiltered() ? '' : ' hidden') + '>' + homeChipsHtml() + '</div>';
    h += '<div class="icards" id="icards">' + cardsHtml(shown) + '</div>';
    return h;
  }
  // カードの役割は1字を名前の前に（加＝赤、被＝青、相互＝紫）
  var ROLE_CH = { harm: '加', victim: '被', mutual: '相' };
  function cardsHtml(list) {
    if (!list.length) return '<div class="empty">事案はありません</div>';
    return list.map(function (x) {
      var st0 = repOf(x).status || 'open';
      return '<button class="icard ic-' + st0 + '" data-isel="' + x.id + '"><div class="icm"><span class="d">' + esc(App.span(x)) + '</span><b>' + esc(titleOf(x)) + '</b>' +
        '<span class="k">' + x.ids.map(function (id) { var r = x.roles && x.roles[id], c = ROLE_CH[r]; return (c ? '<em class="rc r-' + r + '">' + c + '</em>' : '') + esc(kidName(id)); }).join('、') + '</span></div>' + tagsHtml(x) + repBadge(repOf(x)) + '</button>';
    }).join('');
  }
  function rowsView(rows) {
    if (!rows.length) return '<div class="note">（記入なし）</div>';
    return '<table class="irv">' + rows.map(function (r) { return '<tr><th>' + esc(Rp.md(r.d) + (r.p || '')) + '</th><td>' + esc(r.t) + '</td></tr>'; }).join('') + '</table>';
  }
  // 写真（押すと大きく）と、動画・音声などのリンク。写真は開いた時に1枚ずつ読む（読んだものは覚える）
  var PHOTO = {};
  function mediaHtml(x) {
    var ph = x.photos || [], ln = x.links || [];
    if (!ph.length && !ln.length) return '';
    if (ph.length) setTimeout(function () { App.loadPhotos(); }, 0); // 描いた後に写真を読む
    return '<div class="imedia">' + ph.map(function (fid) { return '<span class="iphoto1"><img data-phid="' + esc(fid) + '" alt="写真" role="button" tabindex="0"><button type="button" class="iphx" data-phdel="' + esc(fid) + '" aria-label="写真を消す">×</button></span>'; }).join('') +
      ln.map(function (u, i) { return '<a class="ilink" href="' + esc(u) + '" target="_blank" rel="noopener">リンク' + (i + 1) + ' ↗</a>'; }).join('') + '</div>';
  }
  App.loadPhotos = function () {
    document.querySelectorAll('img[data-phid]:not([src])').forEach(function (img) {
      var fid = img.dataset.phid;
      if (PHOTO[fid]) { img.src = PHOTO[fid]; return; } // 読んだ写真は覚えている
      App.pf().photo(fid).then(function (r) { PHOTO[fid] = r.data; document.querySelectorAll('img[data-phid="' + fid + '"]').forEach(function (el) { el.src = r.data; }); }, function () { img.alt = '写真を読めません'; });
    });
  };
  App.photoBig = function (fid) { if (!PHOTO[fid]) return; App.openDlg({ html: function () { return '<div class="pop" data-close="1"><div class="dlg phbig" role="dialog" aria-modal="true" aria-label="写真"><img id="phbigimg" alt="写真"><div class="acts"><button class="btn" data-act="close">閉じる<kbd>Esc</kbd></button></div></div></div>'; } }); var el = App.$('phbigimg'); if (el) el.src = PHOTO[fid]; };
  // 解消の確認：止んだ日と、確かめる日。時期が来たら枠で知らせる
  function closeLine(x, rp) {
    if (rp.status === 'open') return '';
    var c = Rp.closeCheck(x), due = isDue(x), st = '行為が止んだ日：' + (rp.stopped ? esc(Rp.md(rp.stopped)) : '未記入');
    if (rp.status === 'closed') return rp.stopped ? '<div class="note iclose">' + st + '</div>' : '';
    return '<div class="iclose' + (due ? ' due' : '') + '"><span>' + (due ? '<b>解消を確かめる時期です。</b>' : '') + st + (c && !due ? '　' + esc(Rp.md(c.at)) + 'から、解消の確認を知らせます' : '') + '</span>' +
      '<button class="btn' + (due ? ' primary' : '') + '" id="iclose">' + (due ? '確かめる…' : '日付を直す…') + '</button></div>';
  }
  // 解消を確かめる窓：止んだ日、被害の児童ごとの様子 →「解消にする」「まだ続ける」。様子は「被害児童・保護者の様子」（様式Ⅱ）の行として残す
  function closeDialog(x) {
    var rp = Rp.norm(x.report), vs = realVictims(x), who = vs.length > 1 ? vs : [''], V = { d: rp.stopped, t: who.map(function () { return ''; }) };
    var months = function () { return V.d ? Rp.addMonths(V.d, C.CLOSE_MONTHS) : ''; };
    var againAt = function () { var a = Rp.addMonths(today(), C.CLOSE_AGAIN), m = months(); return m > a ? m : a; };
    var state = function () { return !V.d ? '止んだ日を入れてください。' : months() > today() ? '<b class="bad">止んでから3か月たっていません（' + esc(Rp.md(months())) + 'で3か月）。</b>' : '止んでから3か月たちました。'; };
    var okDate = function () {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(V.d) || V.d > today() || V.d < x.date) { App.toast('行為が止んだ日は、事案の日から今日までの日付を入れてください'); refocus('icd'); return false; }
      return true;
    };
    var save = function (status, again, msg) {
      var lv = levelOf(x); rp.level = lv; // 様子の行を足しても、報告の段階が自動で変わらないようにする
      rp.stopped = V.d; rp.status = status; rp.again = again;
      who.forEach(function (id, i) { var t = V.t[i].trim(); if (!t) return; var row = { d: today(), p: '', t: t }; if (id) (rp.s2v[id] = rp.s2v[id] || []).push(row); else rp.s2.vi.push(row); });
      App.closeDlg(); saveRep(x, rp, msg);
    };
    App.openDlg({
      focus: V.d ? 'ict0' : 'icd', noEnter: true,
      html: function () {
        return '<div class="pop" data-close="1"><div class="dlg icdlg" role="dialog" aria-modal="true" aria-label="解消の確認" style="max-width:620px"><h2>解消の確認</h2><p class="note">' + esc(titleOf(x)) + '（' + esc(App.span(x)) + '）</p>' +
          '<label class="setrow"><b>行為が止んだ日</b> <input type="date" id="icd" value="' + esc(V.d) + '" min="' + esc(x.date) + '" max="' + today() + '"></label><p id="ics">' + state() + '</p>' +
          who.map(function (id, i) { return '<label class="lab" for="ict' + i + '">' + (id ? esc(kidName(id)) + 'の様子' : '被害児童の様子') + '（本人・保護者から聞いたこと）</label><textarea id="ict' + i + '" data-ict="' + i + '" rows="2" maxlength="1000" style="width:100%;box-sizing:border-box;font:inherit;padding:6px" placeholder="例：心身の苦痛は感じていないと話している">' + esc(V.t[i]) + '</textarea>'; }).join('') +
          '<p class="note">解消の目安は、行為が止んで少なくとも3か月たっていることと、本人が心身の苦痛を感じていないことの2つです。書いた様子は、様式Ⅱの「被害児童・保護者の様子」に今日の日付で残ります。</p>' +
          '<div class="acts"><button class="btn" data-act="close">やめる<kbd>Esc</kbd></button><button class="btn" id="icdate">日付だけ保存</button><button class="btn" id="icmore">まだ続ける</button><button class="btn primary" id="icok">解消にする</button></div></div></div>';
      },
      input: function (t) {
        if (t.id === 'icd') { V.d = t.value; App.$('ics').innerHTML = state(); }
        else if (t.dataset.ict != null) V.t[+t.dataset.ict] = t.value;
      },
      click: function (t) {
        if (t.closest('#icdate')) { if (okDate()) { V.t = who.map(function () { return ''; }); save(rp.status === 'closed' ? 'closed' : 'watch', '', '止んだ日を保存しました'); } return true; }
        if (t.closest('#icmore')) { if (okDate()) save('watch', againAt(), Rp.md(againAt()) + 'に、もう一度知らせます'); return true; }
        if (t.closest('#icok')) {
          if (!okDate()) return true;
          var e = V.t.findIndex(function (s) { return !s.trim(); }); if (e >= 0) { App.toast('本人の様子を書いてください'); refocus('ict' + e); return true; }
          if (months() > today() && !confirm('止んでから3か月たっていません。解消にしてよろしいですか？')) return true;
          save('closed', '', '解消にしました'); return true;
        }
        return false;
      }
    });
  }
  function saveRep(x, rp, msg) { return saveInc(x, { rep: rp }, msg); }
  // 題名だけを直す窓。ほかの内容（関係図・報告書）は今のまま送る
  function titleDialog(x) {
    if (!x || x.lite) return;
    App.openDlg({
      focus: 'itx',
      html: function () {
        return '<div class="pop" data-close="1"><div class="dlg" role="dialog" aria-modal="true" aria-label="題名を直す" style="max-width:620px"><h2>題名を直す</h2>' +
          '<input type="text" id="itx" value="' + esc(x.title || '') + '" maxlength="80" autocomplete="off" aria-label="題名">' +
          '<p class="note">児童の氏名は入れないでください。空にすると、' + (x.url ? '文書の名前（読めなければ「' + esc(x.type) + 'の事案」）' : '「' + esc(x.type) + 'の事案」') + 'になります。</p>' +
          '<div class="acts"><button class="btn" data-act="close">やめる<kbd>Esc</kbd></button><button class="btn primary" data-act="ok">保存する<kbd>Enter</kbd></button></div></div></div>';
      },
      onOk: function () {
        var v = App.$('itx').value.trim(); App.closeDlg();
        if (v !== (x.title || '')) saveInc(x, { rep: x.report, title: v }, '題名を直しました');
      }
    });
  }
  function saveInc(x, f, msg) {
    return App.save(function () { return App.pf().updateIncident(x.id, body(x, f)); }).then(function (inc) {
      [D().incidents, ALLINC || []].forEach(function (l) { l.forEach(function (y, i) { if (y.id === inc.id) l[i] = inc; }); }); render(); if (msg) App.toast(msg);
    });
  }
  function viewHtml(x) {
    var rp = x.report || Rp.emptyReport(), b = isBully(x.type);
    var h = '<div class="itl"><h2>' + esc(titleOf(x)) + '</h2><button class="btn ib" id="ititle">' + IC.edit + '題名を直す</button></div><div class="meta">' + esc(App.span(x)) + '・' + typesHtml(x.type) + (x.url ? '・<a href="' + esc(x.url) + '" target="_blank" rel="noopener">文書 ↗</a>' : '') + (x.by ? '・最後に書いた人：' + esc(App.who(x.by)) + (x.rev ? '（' + esc(String(x.rev).slice(5, 10).replace('-', '/')) + '）' : '') : '') + '</div>' + mediaHtml(x) +
      '<div class="iacts"><button class="btn ib" id="iedit">' + IC.edit + '直す</button><button class="btn ib" id="iadd2">' + IC.addNote + 'その後の経緯を追記（様式Ⅱ用）</button><span class="sp"></span>' +
      App.ddMenu('ioutm', '報告書を出力', App.ddItem('', '簡易報告書', '', false, ' data-iout="light"') + App.ddItem('', '様式Ⅰ', '', false, ' data-iout="f1"') + App.ddItem('', '様式Ⅱ', '', false, ' data-iout="f2"')) + '</div>' +
      // 対応の状況と、いじめの報告の段階（押すとすぐ保存）
      '<div class="istat"><span class="lab">対応</span>' + C.STATUS.map(function (s0) { return '<button class="lv ib st-' + s0.k + '" data-ist="' + s0.k + '" aria-pressed="' + (rp.status === s0.k) + '">' + ST_IC[s0.k] + esc(s0.label) + '</button>'; }).join('') +
      '<span class="lab">報告</span><button class="lv ib irpb" data-irep="1" aria-pressed="' + !!rp.reported + '">' + REP_IC + (rp.reported ? esc(Rp.md(rp.reported)) + 'に報告済み' : '未報告') + '</button>' +
      (b ? C.BULLY_LEVELS.map(function (lv) { return '<button class="lv" data-ilv="' + lv.k + '" aria-pressed="' + (levelOf(x) === lv.k) + '"' + (levelOf(x) === lv.k ? ' style="background:' + lv.c + ';color:' + lv.t + ';border-color:' + lv.c + '"' : '') + '>' + esc(lv.label) + '</button>'; }).join('') : '') + '</div>' + (b ? closeLine(x, rp) : '');
    h += x.diagram && x.diagram.nodes.length ? '<section><h3>関係図</h3><div id="vDg" class="dg ro"></div></section>' :
      '<section><h3>関係する児童</h3><div>' + x.ids.map(function (id) { var r = x.roles && x.roles[id]; return esc(kidName(id)) + (r ? '（' + E.ROLE_NAMES[r] + '）' : ''); }).join('、') + '</div></section>';
    if (b) h += '<section><h3>いじめの項目</h3><table class="irv"><tr><th>発見のきっかけ</th><td>' + esc(rp.found || '（未選択）') + '</td></tr><tr><th>態様</th><td>' +
      (C.MODES.filter(function (m, i) { return rp.modes[i]; }).map(function (m) { return esc(m.t); }).join('<br>') || '（未選択）') + (rp.modes[C.MODES.length - 1] && rp.other ? '：' + esc(rp.other) : '') + '</td></tr></table></section>';
    ['hk', 'kk', 'sd'].forEach(function (k) { h += '<section><h3>' + Rp.SECTIONS[k] + '</h3>' + rowsView(rp.s1[k]) + '</section>'; });
    var s2 = rp.s2;
    var vv = realVictims(x), byV = vv.length > 1;
    if (s2.sd.length || s2.vi.length || s2.ha.length || s2.kikan || Object.keys(rp.s2v).length) {
      h += '<h3 class="i2h">その後の経緯（様式Ⅱ）</h3>';
      ['sd', 'vi', 'ha'].forEach(function (k) {
        if (k === 'vi' && byV) { vv.forEach(function (id) { h += '<section><h3>被害児童・保護者の様子（' + esc(kidName(id)) + '）</h3>' + rowsView(rp.s2v[id] || []) + '</section>'; }); return; }
        h += '<section><h3>' + Rp.SECTIONS2[k] + '</h3>' + rowsView(s2[k]) + '</section>';
      });
      h += '<section><h3>関係機関との連携</h3><div>' + (esc(s2.kikan) || '<span class="note">（記入なし）</span>') + '</div></section>';
    }
    if (x.detail) h += '<section><h3>詳細（以前の記録）</h3><div class="dt">' + esc(x.detail) + '</div></section>';
    h += '<div class="idanger"><button class="btn danger" id="itrash" title="この事案をゴミ箱へ（あとで戻せる）">🗑 この事案をゴミ箱へ</button></div>';
    return h;
  }

  // 欄の見出しは「何を書く欄か」を問いで示す。欄ごとに色の帯を付け、右の記入補助の見出しも同じ色にする
