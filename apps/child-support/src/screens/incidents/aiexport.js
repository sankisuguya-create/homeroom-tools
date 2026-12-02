/* 事案管理：AI用の書き出し（管理者だけ）。児童を選ぶ → その児童の事案を選ぶ → 氏名を記号に変えた文を確かめてコピー・保存 → AIの答えの記号を氏名に戻す。
   記号は書き出すたびに振り直す。記号と児童IDの対応表は所有者の表（ai_exports）に残し、氏名は戻す時に名簿から引く。screens/incidents.js の中に差し込まれる。単独では動かない */
  var AIX = null; // 開いている間の状態
  var AI_ROLE = { harm: '加害', victim: '被害', mutual: '双方', related: '関係' };
  var AI_SEC = [['s1', 'hk', '発覚'], ['s1', 'kk', '経緯'], ['s1', 'sd', '指導'], ['s2', 'sd', '指導の経過'], ['s2', 'vi', '被害児童・保護者の様子'], ['s2', 'ha', '加害児童・保護者の様子']];
  var AI_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // I・O は数字と紛れるので使わない
  function aiAllInc() {
    var seen = {}, out = [];
    D().incidents.concat(ALLINC || []).forEach(function (x) { if (!seen[x.id]) { seen[x.id] = 1; out.push(x); } });
    return out;
  }
  function aiIncsOf(id) { return aiAllInc().filter(function (x) { return x.ids.indexOf(id) >= 0; }).sort(byNew); }
  function aiCodes(n) {
    var used = {}, out = [];
    while (out.length < n) {
      var c = AI_LETTERS[Math.floor(Math.random() * AI_LETTERS.length)] + AI_LETTERS[Math.floor(Math.random() * AI_LETTERS.length)];
      if (!used[c]) { used[c] = 1; out.push(c); }
    }
    return out;
  }
  function aiMd(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? +m[2] + '月' + +m[3] + '日' : ''; }
  function aiYm(iso) { var m = /^(\d{4})-(\d{2})/.exec(String(iso || '')); return m ? m[1] + '年' + +m[2] + '月' : ''; }
  function aiClsOf(id, iso) {
    var k = kidAt(id, iso), xk = (D().xk || {})[id];
    var gr = k && k.grade ? k.grade : xk && xk.grade, cl = k && k.grade ? k.cls : xk && xk.cls;
    return gr ? gr + '年' + (cl >= 0 ? (cl + 1) + '組' : '') : '学年不明';
  }
  function aiAttrsOf(id) {
    var xk = (D().xk || {})[id], a = (xk && xk.a) || {};
    var y = yearOf(D().fy), r = y && y.rows.filter(function (q) { return q.id === id; })[0]; if (r && r.a) a = r.a;
    return C.ATTRS.filter(function (at) { return a[at.k] | 0; }).map(function (at) { return at.label + ((a[at.k] | 0) >= 2 ? '（大）' : ''); }); // 程度だけ。理由の文（_t）は出さない
  }
  // 文の中の氏名：名簿の全員の氏名・姓・名・かなを記号に置き換える。同じ語を持つ児童が複数いれば、関わった児童で絞り、絞れなければ〔氏名〕にする
  function aiHas(s, t) { t.re.lastIndex = 0; var r = t.re.test(s); t.re.lastIndex = 0; return r; }
  function aiNameTable() {
    var tok = {}, add = function (w, id) { w = String(w || '').trim(); if (w.length < 2) return; (tok[w] = tok[w] || {})[id] = 1; };
    Object.keys(D().kids).forEach(function (id) {
      var s = D().kids[id]; if (!s || E.isUnknown(id)) return;
      [s.name, s.kana].forEach(function (nm) {
        var parts = String(nm || '').split(/[\s　]+/).filter(Boolean);
        add(parts.join(''), id); if (parts.length > 1) { add(parts.join(' '), id); add(parts.join('　'), id); parts.forEach(function (p) { add(p, id); }); }
      });
    });
    return Object.keys(tok).sort(function (a, b) { return b.length - a.length; }).map(function (w) {
      var ids = Object.keys(tok[w]), esc = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      // かなだけの語は、ふつうの語の一部に当たらないようにする。カタカナ：前後がカタカナでない時。ひらがな（ふりがな・ひらがなの名前）：敬称が続く時か、前が漢字・かなでなく後ろがかなでない時（「確かめ」の「かめ」に当てない）
      var KA = '\u30A1-\u30FA\u30FC', HI = '\u3041-\u3096', KJ = '\u4E00-\u9FFF\u3005', HON = '(?=くん|君|さん|ちゃん)';
      var re = new RegExp(/^[\u30A1-\u30FA\u30FC\s\u3000]+$/.test(w) ? '(?<![' + KA + '])' + esc + '(?![' + KA + '])' :
        /^[\u3041-\u3096\u30A1-\u30FA\u30FC\s\u3000]+$/.test(w) ? '(?:' + esc + HON + '|(?<![' + HI + KA + KJ + '])' + esc + '(?![' + HI + KA + ']))' : esc, 'g');
      return { w: w, re: re, id: ids.length === 1 ? ids[0] : null, ids: ids };
    });
  }
  // 残った氏名らしい語（敬称の前）。確かめる画面で色を付ける
  var AI_SUSPECT = /([一-鿿々ァ-ヺー]{1,4}|[ぁ-ん]{2,4})(くん|君|さん|ちゃん|先生)/g;
  function aiBuild() {
    var st = AIX, incs = aiIncsOf(st.kid).filter(function (x) { return st.pick[x.id]; }).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id; });
    var ids = [st.kid]; incs.forEach(function (x) { x.ids.forEach(function (id) { if (!E.isUnknown(id) && ids.indexOf(id) < 0) ids.push(id); }); });
    var table = aiNameTable(), mentioned = [];
    // 本文を先に集めて、関わっていない児童の名前が出ていれば記号を足す
    var texts = []; incs.forEach(function (x) { var rp = Rp.norm(x.report); AI_SEC.forEach(function (s) { rp[s[0]][s[1]].forEach(function (r) { texts.push(r.t); }); }); if (x.title) texts.push(x.title); });
    var all = texts.join('\n');
    table.forEach(function (t) { if (t.id && ids.indexOf(t.id) < 0 && mentioned.indexOf(t.id) < 0 && aiHas(all, t)) mentioned.push(t.id); });
    var every = ids.concat(mentioned), codes = aiCodes(every.length), codeOf = {}, map = {};
    every.forEach(function (id, i) { codeOf[id] = codes[i]; map[codes[i]] = id; });
    // 同じ語を持つ児童が複数いる時は、その事案に関わった児童（無ければ書き出しに出る児童）のうち1人だけなら、その児童とみなす
    var mask = function (s, here) {
      s = String(s || '');
      table.forEach(function (t) {
        if (!aiHas(s, t)) return;
        var id = t.id, c1, c2;
        if (!id) { c1 = t.ids.filter(function (i) { return here.indexOf(i) >= 0; }); c2 = t.ids.filter(function (i) { return codeOf[i]; }); id = c1.length === 1 ? c1[0] : c2.length === 1 ? c2[0] : null; }
        s = s.replace(t.re, id && codeOf[id] ? codeOf[id] : '〔氏名〕');
      });
      return s;
    };
    var L = [];
    L.push('# 依頼');
    L.push('あなたは小学校の生徒指導・特別支援教育に詳しい助言者です。下の「対象の児童」（記号 ' + codeOf[st.kid] + '）について、学校の事案の記録を読み、次の3つを答えてください。');
    L.push('1. 推定：記録から読み取れる (a) 行動の特性、(b) 家庭や環境の背景、(c) 学年ごとの経過（何が増え、何が減ったか、その転機）。それぞれに、根拠にした事案の番号と、確かさ（高い・中くらい・低い）を添えてください。');
    L.push('2. 指導のアイデア：(a) 明日からできる手、(b) 数週間かけて続ける手、(c) 家庭・関係機関との連携。それぞれ、ねらいと、うまくいかなかった時の次の手を添えてください。');
    L.push('3. 記録に足りない情報：推定を確かめるために、担任が次に観察・記録するとよいこと。');
    L.push('守ること：診断名を断定しない（推定は指導を考えるための仮説として書く）。児童は記号のまま書き、名前を推測しない。記録に無いことは「記録なし」と書く。');
    L.push('');
    L.push('# 児童の事案の記録（氏名は記号に置き換えてあります）');
    L.push('記号はこの書き出しの中だけで使う仮の名前です。答えでも同じ記号で児童を指してください。');
    L.push('');
    L.push('## 対象の児童');
    L.push('- ' + codeOf[st.kid] + '（' + aiClsOf(st.kid, today()) + '・' + (D().kids[st.kid] && D().kids[st.kid].male ? '男' : '女') + '）' + (aiAttrsOf(st.kid).length ? '　配慮：' + aiAttrsOf(st.kid).join('、') : ''));
    L.push('');
    L.push('## 事案に関わった児童');
    ids.slice(1).forEach(function (id) { var a = aiAttrsOf(id); L.push('- ' + codeOf[id] + '（' + aiClsOf(id, today()) + '・' + (D().kids[id] && D().kids[id].male ? '男' : '女') + '）' + (a.length ? '　配慮：' + a.join('、') : '')); });
    if (ids.length === 1) L.push('- なし');
    if (mentioned.length) { L.push(''); L.push('## 記録の文の中に名前が出た児童'); mentioned.forEach(function (id) { L.push('- ' + codeOf[id] + '（' + aiClsOf(id, today()) + '）'); }); }
    var pr = (D().pairs || []).filter(function (p) { return p.t !== 'fix' && codeOf[p.a] && codeOf[p.b]; });
    if (pr.length) { L.push(''); L.push('## クラス分けで「つける・離す」にしている組'); pr.forEach(function (p) { L.push('- ' + codeOf[p.a] + ' と ' + codeOf[p.b] + '：' + (p.t === 'far' ? '離す' : 'つける')); }); }
    incs.forEach(function (x, i) {
      var rp = Rp.norm(x.report), lv = C.BULLY_LEVELS.filter(function (b) { return b.k === rp.level; })[0], stt = C.STATUS.filter(function (s0) { return s0.k === rp.status; })[0];
      L.push(''); L.push('## 事案' + (i + 1) + '（' + aiYm(x.date) + '・対象の児童は当時' + aiClsOf(st.kid, x.date) + '・' + x.type + (lv && isBully(x.type) ? '・段階：' + lv.label : '') + (stt ? '・' + stt.label : '') + '）');
      L.push('関わった児童：' + x.ids.filter(function (id) { return codeOf[id]; }).map(function (id) { return codeOf[id] + '（' + (AI_ROLE[x.roles && x.roles[id]] || '関係') + '）'; }).join('、'));
      var ed = x.diagram && x.diagram.edges ? x.diagram.edges.filter(function (e) { return codeOf[e.f] && codeOf[e.t]; }) : [];
      if (ed.length) L.push('関係図の矢印（する側→される側）：' + ed.map(function (e) { return codeOf[e.f] + '→' + codeOf[e.t]; }).join('、'));
      if (rp.modes.some(Boolean)) L.push('態様：' + C.MODES.filter(function (m, j) { return rp.modes[j]; }).map(function (m) { return m.t; }).join('、'));
      AI_SEC.forEach(function (s) {
        var rows = rp[s[0]][s[1]]; if (!rows.length) return;
        L.push(s[2] + '：'); rows.forEach(function (r) { L.push('- ' + [aiMd(r.d), r.p].filter(Boolean).join(' ') + (r.d || r.p ? '：' : '') + mask(r.t, x.ids)); });
      });
    });
    st.text = L.join('\n'); st.map = map; st.incs = incs.map(function (x) { return x.id; }); st.saved = null;
  }
  function aiRecord() { // コピー・保存の時に1回だけ記録する
    var st = AIX; if (st.saved) return Promise.resolve(st.saved);
    return App.save(function () { return App.pf().aiExportSave({ target: st.kid, incs: st.incs, map: st.map }); }).then(function (r) { st.saved = r; return r; });
  }
  function aiDecode(text, map) {
    var codes = Object.keys(map).sort(function (a, b) { return b.length - a.length; });
    if (!codes.length) return App.esc(text);
    var re = new RegExp('(^|[^A-Za-z])(' + codes.join('|') + ')(?![A-Za-z])', 'g');
    return App.esc(text).replace(re, function (m, pre, c) { return pre + '<mark>' + App.esc(kidName(map[c])) + '</mark>'; });
  }
  function aiKidRow(id) { return App.esc(aiClsOf(id, today())) + '　' + App.esc(kidName(id)); }
  function aiHits() {
    // 試行版は、筋書きを作った児童（platform/demo-story.js）だけを、探さなくても並べる
    var demo = App.mode === 'demo' && App.pf().storyKey, q = AIX.q.trim(); if (!q && !demo) return '';
    var hits = Object.keys(D().kids).filter(function (id) { var s = D().kids[id]; return s && !E.isUnknown(id) && (!demo || App.pf().storyKey(id)) && (!q || s.name.indexOf(q) >= 0 || String(s.kana || '').indexOf(q) >= 0); }).slice(0, 12);
    if (demo) return (hits.length ? '<div class="sugg">' + hits.map(function (id) { return '<button type="button" data-aikid="' + App.esc(id) + '">' + aiKidRow(id) + '（事案 ' + aiIncsOf(id).length + '件）</button>'; }).join('') + '</div>' : '<div class="note">見つかりません</div>') + '<p class="note">試行では、AI指導サジェスト用に筋書きを作った3人だけを選べます。</p>';
    return hits.length ? '<div class="sugg">' + hits.map(function (id) { return '<button type="button" data-aikid="' + App.esc(id) + '">' + aiKidRow(id) + '（事案 ' + aiIncsOf(id).length + '件）</button>'; }).join('') + '</div>' : '<div class="note">見つかりません</div>';
  }
  // 試行版だけ：筋書きの設定（正解）を、AIの答えと並べて見る
  function aiKeyHtml(id) {
    var k = App.mode === 'demo' && App.pf().storyKey ? App.pf().storyKey(id) : null; if (!k) return '';
    var esc = App.esc;
    return '<details class="aikey"><summary>試行用の設定（正解）と比べる：' + esc(k.title) + '</summary><dl>' +
      [['特性', k.traits], ['背景', k.background], ['経過', k.history], ['指導の例', k.guide]].map(function (q) { return '<dt>' + q[0] + '</dt><dd>' + esc(q[1]) + '</dd>'; }).join('') + '</dl></details>';
  }
  function aiDialog() {
    AIX = { step: 'kid', q: '', kid: null, pick: {}, text: '', map: {}, saved: null, hist: null, back: null, ans: '' };
    var esc = App.esc;
    loadAllInc().then(function () { if (App.dlg && App.dlg.aix) App.refreshDlg(); });
    App.openDlg({
      aix: true, noEnter: true, focus: 'aiq',
      html: function () {
        var st = AIX, h = '<div class="pop" data-close="1"><div class="dlg aix" role="dialog" aria-modal="true" aria-label="AI指導サジェスト" style="max-width:760px"><h2>AI指導サジェスト</h2>';
        var tabs = '<div class="lvs"><button class="lv" data-aitab="kid" aria-pressed="' + (st.step !== 'hist') + '">依頼文を書き出す</button><button class="lv" data-aitab="hist" aria-pressed="' + (st.step === 'hist') + '">AIの答えを取り込む</button></div>';
        h += tabs;
        if (st.step === 'kid') {
          h += '<div class="lab">1．児童を選ぶ</div><input id="aiq" type="text" placeholder="氏名・ふりがなで探す" value="' + esc(st.q) + '" autocomplete="off"><div id="aires">' + aiHits() + '</div>' +
            (ALLINC ? '' : '<p class="note">全校の事案を読み込み中<span class="ldots" aria-hidden="true"></span></p>');
        } else if (st.step === 'incs') {
          var list = aiIncsOf(st.kid), n = list.filter(function (x) { return st.pick[x.id]; }).length;
          h += '<div class="lab">2．使う事案を選ぶ（' + aiKidRow(st.kid) + '）</div>' +
            (list.length ? '<div class="aiinc">' + list.map(function (x) { return '<label class="chk"><input type="checkbox" data-aiinc="' + x.id + '"' + (st.pick[x.id] ? ' checked' : '') + '> ' + esc(x.date) + '　' + esc(x.type) + '　' + esc(titleOf(x)) + '</label>'; }).join('') + '</div>' : '<div class="empty">この児童の事案はありません</div>') +
            '<div class="acts"><button class="btn" data-aitab="kid">児童を選び直す</button><button class="btn primary" id="aigo"' + (n ? '' : ' disabled') + '>選んだ ' + n + '件で書き出す</button></div>';
        } else if (st.step === 'out') {
          var sus = (st.text.match(AI_SUSPECT) || []).length;
          h += '<div class="lab">3．確かめてからコピー・保存する</div>' +
            (sus ? '<div class="warnbox">色の付いた語 ' + sus + 'か所は、名前が残っているかもしれません。名簿にない呼び方（あだ名・先生の名前など）は置き換えられません。AIに渡す前に、AIの画面で消してください。</div>' : '<p class="note">名簿の氏名・姓・名・ふりがなは記号に置き換えました。あだ名・先生の名前・場所の名前は置き換えられないので、目で確かめてください。</p>') +
            '<pre class="aipre">' + esc(st.text).replace(AI_SUSPECT, function (m) { return '<mark>' + m + '</mark>'; }) + '</pre>' +
            '<p class="note">コピー・保存すると、記号と児童の対応を「書き出しの記録」に残します（' + (st.saved ? '記録しました：' + esc(String(st.saved.at).slice(0, 16).replace('T', ' ')) : 'まだ記録していません') + '）。記録は年度替わりに児童の記録を消す時、一緒に消えます。</p>' +
            '<div class="acts"><button class="btn" data-aitab="incs">事案を選び直す</button><button class="btn" id="aisave">テキストで保存</button><button class="btn primary" id="aicopy">コピー</button></div>';
        } else if (st.step === 'hist') {
          if (st.back) {
            var r = st.back;
            h += '<div class="lab">AIの答えを貼り付ける（' + esc(String(r.at).slice(0, 16).replace('T', ' ')) + ' の書き出し・' + esc(kidName(r.target)) + '）</div>' +
              '<textarea id="aians" rows="6" placeholder="AIの答えをここに貼り付けると、記号を氏名に戻して下に出します（保存はしません）">' + esc(st.ans) + '</textarea>' +
              '<div class="aipre" id="aiout">' + (st.ans ? aiDecode(st.ans, r.map) : '<span class="note">ここに氏名に戻した答えが出ます</span>') + '</div>' +
              aiKeyHtml(r.target) +
              '<p class="note">この書き出しの記号：' + Object.keys(r.map).map(function (c) { return esc(c) + '＝' + esc(kidName(r.map[c])); }).join('、') + '</p>' +
              '<div class="acts"><button class="btn" id="aiback">記録の一覧に戻る</button></div>';
          } else if (st.hist === null) h += '<div class="empty">読み込み中<span class="ldots" aria-hidden="true"></span></div>';
          else if (!st.hist.length) h += '<div class="empty">書き出しの記録はありません</div>';
          else h += '<table class="r ro"><tbody>' + st.hist.map(function (r) {
            return '<tr><td style="text-align:left">' + esc(String(r.at).slice(0, 16).replace('T', ' ')) + '　' + esc(kidName(r.target)) + '<div class="note">事案 ' + r.incs.length + '件・児童 ' + Object.keys(r.map).length + '人・' + esc(r.by) + '</div></td>' +
              '<td><button class="btn" data-aiopen="' + r.id + '">答えを戻す</button> <button class="btn danger" data-aidel="' + r.id + '">消す</button></td></tr>';
          }).join('') + '</tbody></table>';
        }
        return h + '<div class="acts"><button class="btn" data-act="close">閉じる<kbd>Esc</kbd></button></div></div></div>';
      },
      click: function (t) {
        var st = AIX, x;
        if ((x = t.closest('[data-aitab]'))) {
          var to = x.dataset.aitab; st.step = to; st.back = null;
          if (to === 'hist') { st.hist = null; App.pf().aiExportList().then(function (l) { st.hist = l; loadSchool().then(function () { if (App.dlg && App.dlg.aix) App.refreshDlg(); }); }, function (e) { App.toast(String(e && e.message || e)); }); }
          App.refreshDlg(); if (to === 'kid') { var q0 = App.$('aiq'); if (q0) q0.focus(); }
          return true;
        }
        if ((x = t.closest('[data-aikid]'))) { st.kid = x.dataset.aikid; st.pick = {}; aiIncsOf(st.kid).forEach(function (y) { st.pick[y.id] = 1; }); st.step = 'incs'; App.refreshDlg(); return true; }
        if ((x = t.closest('[data-aiinc]'))) { var id = +x.dataset.aiinc; if (x.checked) st.pick[id] = 1; else delete st.pick[id]; App.refreshDlg(); return true; }
        if (t.closest('#aigo')) { aiBuild(); st.step = 'out'; App.refreshDlg(); return true; }
        if (t.closest('#aicopy')) { copyText(st.text); aiRecord().then(function () { App.refreshDlg(); }); return true; }
        if (t.closest('#aisave')) {
          aiRecord().then(function () {
            var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([st.text], { type: 'text/plain;charset=utf-8' })); a.download = 'AI用_' + today() + '.txt';
            document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000); App.refreshDlg();
          });
          return true;
        }
        if ((x = t.closest('[data-aiopen]'))) { var oid = +x.dataset.aiopen; st.back = st.hist.filter(function (r) { return r.id === oid; })[0]; st.ans = ''; App.refreshDlg(); var ta = App.$('aians'); if (ta) ta.focus(); return true; }
        if (t.closest('#aiback')) { st.back = null; App.refreshDlg(); return true; }
        if ((x = t.closest('[data-aidel]'))) {
          var did = +x.dataset.aidel; if (!confirm('この書き出しの記録を消します。消すと、この書き出しを使ったAIの答えを氏名に戻せなくなります。よろしいですか？')) return true;
          App.save(function () { return App.pf().aiExportDelete(did); }).then(function () { st.hist = st.hist.filter(function (r) { return r.id !== did; }); App.refreshDlg(); });
          return true;
        }
        return false;
      }
    });
  }
  // 窓の中の入力（児童の検索・AIの答え）。窓全体を描き直すと入力（日本語の変換中も）が途切れるので、結果の所だけ替える
  document.addEventListener('input', function (e) {
    if (!AIX || !App.dlg || !App.dlg.aix) return;
    if (e.target.id === 'aiq') { AIX.q = e.target.value; var r = App.$('aires'); if (r) r.innerHTML = aiHits(); }
    else if (e.target.id === 'aians') { AIX.ans = e.target.value; var o = App.$('aiout'); if (o && AIX.back) o.innerHTML = AIX.ans ? aiDecode(AIX.ans, AIX.back.map) : ''; }
  });
