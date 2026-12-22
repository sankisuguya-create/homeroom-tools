/* クラス分け：引き継ぎ資料（新しい組ごとに、伝えることがある児童だけを並べる。画面で見て、要れば印刷する）。screens/split.js の中に差し込まれる（同じ閉じた範囲の変数を使う）。単独では動かない */
  // 載せる児童：負担・配慮の印、特別支援学級、備考、離す・つける、続いている事案のどれかがある児童。良い項目（賢い・リーダー・走力）と兄弟だけの児童は載せない
  // 名前だけを並べても読み手の判断は変わらないので、ほかの児童は人数だけを書く（利用者の判断 2026-12-22）
  // 続いている事案：対応中・経過観察。状況の記録が無い古い事案と、いざこざだけの事案は出さない
  function liveIncs(d) {
    return (d.incidents || []).filter(function (x) {
      var ts = String(x.type || '').split('・').filter(Boolean), st = (x.report || x.sum || {}).status;
      if (ts.length && ts.every(function (t) { return t === 'いざこざ'; })) return false;
      return st ? st !== 'closed' : x.date >= d.fy + '-04-01';
    }).sort(function (a, b) { var o = function (x) { return ((x.report || x.sum || {}).status || 'open') === 'open' ? 0 : 1; }; return o(a) - o(b) || (a.date < b.date ? 1 : -1); });
  }
  var ROLE_W = { harm: '加害の側', victim: '被害の側', mutual: '相互' };
  function incLine(x, id) {
    var esc = App.esc, r = x.report || x.sum || {}, st = C.STATUS.filter(function (s0) { return s0.k === (r.status || 'open'); })[0], c = g.Report.closeCheck(x), role = ROLE_W[(x.roles || {})[id]];
    return '<div><b>' + esc(st.label) + '</b> ' + esc(x.date.replace(/-0?/g, '/')) + ' ' + esc(x.type) + (role ? '（' + role + '）' : '') + ' ' + esc(String(x.title || '').replace(/^\s*\d{1,2}月\d{1,2}日\s*/, '')) +
      (c ? '<span class="ho-s">解消の確認：' + esc(c.at.replace(/-0?/g, '/')) + 'から' + (c.none ? '（止んだ日が未記入）' : '') + '</span>' : '') + '</div>';
  }
  // o：{ asg: 組の割り当て, nc: 組の数, name: 組の名前, head: 見出し, only: 初めに出す組（null＝全部）, plan: 案から作る（番号がまだ無い） }
  function handover(o) {
    var esc = App.esc, kids = S.P.kids, d = App.st.data, incs = liveIncs(d), MAXI = 3, sel = o.only == null ? -1 : o.only;
    var rel = kids.map(function () { return { far: [], near: [] }; });
    S.P.pairs.forEach(function (q) { if ((q.t !== 'far' && q.t !== 'near') || E.lvOf(q)) return; rel[q.i][q.t].push(q.j); rel[q.j][q.t].push(q.i); }); // 離したい・つけたい は、その年だけの条件なので渡さない
    var attrs = C.ATTRS.filter(function (at) { return !at.good; });
    var row = function (i) {
      var s = kids[i], a = s.a || {}, my = incs.filter(function (x) { return x.ids.indexOf(s.id) >= 0; });
      var care = (a.sp ? '<div><b>特別支援学級</b> ' + esc(a.spn || '') + '</div>' : '') + attrs.filter(function (at) { return a[at.k] | 0; }).map(function (at) {
        return '<div>' + App.mark(at, a[at.k] | 0) + ' <b>' + esc(at.label) + (a[at.k] > 1 ? '＋' : '') + '</b> ' + esc(a[at.k + '_t'] || '') + '</div>'; }).join('');
      var who = function (l) { return l.map(function (j) { return esc(kids[j].name) + (o.asg[j] >= 0 ? '（' + esc(o.name(o.asg[j])) + '）' : ''); }).join('、'); };
      var rl = (rel[i].far.length ? '<div><b>離す</b> ' + who(rel[i].far) + '</div>' : '') + (rel[i].near.length ? '<div><b>つける</b> ' + who(rel[i].near) + '</div>' : '');
      var ic = my.slice(0, MAXI).map(function (x) { return incLine(x, s.id); }).join('') + (my.length > MAXI ? '<div class="ho-s">ほか ' + (my.length - MAXI) + '件（事案の画面で見られます）</div>' : '');
      if (!care && !rl && !ic && !a.memo) return '';
      return '<tr><td class="ho-n">' + (s.tr ? '転入' : s.old < 0 ? '－' : o.plan ? (s.old + 1) + '-' + s.no : s.no) + '</td><td class="ho-k"><small>' + esc(s.kana || '') + '</small><b>' + esc(s.name) + '</b></td><td>' + care + '</td><td>' + rl + '</td><td>' + ic + '</td><td>' + esc(a.memo || '') + '</td></tr>';
    };
    var pages = '';
    for (var k = 0; k < o.nc; k++) {
      var ids = []; kids.forEach(function (s, i) { if (o.asg[i] === k) ids.push(i); });
      ids.sort(function (x, y) { return (o.plan ? 0 : kids[x].no - kids[y].no) || String(kids[x].kana).localeCompare(String(kids[y].kana), 'ja'); });
      var rows = ids.map(row).filter(Boolean);
      pages += '<section class="hop" data-hop="' + k + '"><h2>引き継ぎ資料　' + esc(o.head + ' ' + o.name(k)) + '</h2>' +
        (rows.length ? '<table><thead><tr><th>' + (o.plan ? '前の組' : '番号') + '</th><th>名前</th><th>配慮</th><th>離す・つける</th><th>続いている事案</th><th>備考</th></tr></thead><tbody>' + rows.join('') + '</tbody></table>' : '') +
        '<p>' + (rows.length ? 'ほか ' + (ids.length - rows.length) + '人は特記なし' : ids.length + '人とも特記なし') + '（全' + ids.length + '人）</p></section>';
    }
    if (PRT_CLOSE) PRT_CLOSE();
    var box = document.createElement('div'); box.id = 'printbox';
    box.innerHTML = '<style>@media print{@page{size:297mm 210mm;margin:10mm 12mm}}</style><div class="pbar"><b>引き継ぎ資料</b><label>組 <select id="hosel"><option value="-1">すべて</option>' + Array.from({ length: o.nc }, function (_, q) { return '<option value="' + q + '"' + (q === sel ? ' selected' : '') + '>' + esc(o.name(q)) + '</option>'; }).join('') + '</select></label>' +
      '<span class="pnote">印刷した紙は、引き継ぎが終わったら回収してください</span><span class="sp"></span><button class="btn" id="pgo">印刷する</button><button class="btn primary" id="pclose">閉じる<kbd>Esc</kbd></button></div><div class="pages">' + pages + '</div>';
    document.body.appendChild(box); document.body.classList.add('printing');
    var show = function () { box.querySelectorAll('[data-hop]').forEach(function (el) { el.hidden = sel >= 0 && +el.dataset.hop !== sel; }); }; show();
    var onKey = function (e) { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); } };
    var close = function () { document.removeEventListener('keydown', onKey, true); box.remove(); document.body.classList.remove('printing'); PRT_CLOSE = null; };
    PRT_CLOSE = close; document.addEventListener('keydown', onKey, true);
    box.addEventListener('change', function (e) { if (e.target.id === 'hosel') { sel = +e.target.value; show(); box.scrollTop = 0; } });
    box.addEventListener('click', function (e) { if (e.target.closest('#pclose')) close(); else if (e.target.closest('#pgo')) window.print(); });
  }
  // 仮決めの案から作る（組の番号はまだ無いので A組・B組）
  function handoverPlan(p) {
    handover({ asg: p.asg, nc: ncOf(p), plan: true, name: function (k) { return C.newClass(k); }, head: '新' + C.gradeLabel(App.st.grade + 1) + '（案' + p.letter + '・仮決め）' });
  }
