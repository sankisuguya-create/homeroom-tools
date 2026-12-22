// 転出入の予約の窓（名簿の画面から開く）：家庭ごとに予約し、日時が来るとサーバーが名簿に反映する（1日2回）。学年をまたぐので、開いている学年によらず同じ窓
(function (g) {
  'use strict';
  var App = g.App, C = g.CONFIG, esc = App.esc, L = null, V = null;
  var p2 = function (n) { return ('0' + n).slice(-2); };
  var clsName = function (k) { return k < 0 ? 'クラスなし' : (k + 1) + '組'; };
  var norm = function (s) { return String(s || '').replace(/[\s　]/g, ''); };
  var dayText = function (iso) { var p = iso.slice(0, 10).split('-').map(Number), w = '日月火水木金土'[new Date(p[0], p[1] - 1, p[2]).getDay()]; return p[1] + '月' + p[2] + '日（' + w + '）'; };
  var slotOf = function (when) { return when.slice(11, 13) === C.RESERVE_SLOTS.pm.h ? 'pm' : 'am'; };
  var kidOf = function (id) { return L.kids.filter(function (k) { return k.id === id; })[0]; };
  var kidText = function (k) { return k.grade + '年' + clsName(k.cls) + ' ' + esc(App.gaijiDisp(k.name)); };
  var fyOfDay = function () { return /^\d{4}-\d\d-\d\d$/.test(V.day) ? C.fiscalYearOfIso(V.day) : L.fy; };
  // その学年の組を選べるか：来年度で、クラス替えが決まっていない学年は選べない
  var clsOpen = function (grade) { var fy = fyOfDay(); return fy <= L.fy || !!L.dec[grade - 1]; };
  var ncOf = function (grade) { return ((L.nc[fyOfDay()] || {})[grade]) || 0; };
  var blank = function (like) { return { id: '', name: like ? like.name.split(/[\s　]/)[0] + ' ' : '', kana: like ? like.kana.split(/[\s　]/)[0] + ' ' : '', male: true, grade: like ? like.grade : Math.max(1, App.st.grade || 1), cls: null, birth: '', addr: like ? like.addr : '' }; };
  function form(kind, items) {
    var a = items && items[0];
    V = { kind: kind, gid: a ? a.gid : '', day: a ? a.when.slice(0, 10) : '', slot: a ? slotOf(a.when) : kind === 'out' ? 'pm' : 'am', q: '', out: [], sib: a ? a.sib.filter(kidOf) : [], kids: [] };
    if (kind === 'out') V.out = a ? items.map(function (x) { return x.id; }).filter(kidOf) : [];
    else V.kids = a ? items.map(function (x) { return { id: x.id, name: x.name, kana: x.kana, male: x.male, grade: x.grade, cls: x.cls, birth: x.birth, addr: x.addr }; }) : [blank()];
  }
  function load() { return App.pf().reserveList().then(function (d) { L = d; }); }
  // ===== 一覧 =====
  function groups(items) { var by = {}, out = []; items.forEach(function (x) { if (!by[x.gid]) out.push(by[x.gid] = []); by[x.gid].push(x); }); return out.sort(function (a, b) { return a[0].when < b[0].when ? -1 : a[0].when > b[0].when ? 1 : 0; }); }
  function groupHtml(l, open) {
    var a = l[0], err = l.filter(function (x) { return x.status === 'err'; });
    return '<li class="rvg' + (err.length || a.late ? ' bad' : '') + '"><span class="rvk ' + a.kind + '">' + (a.kind === 'in' ? '転入' : '転出') + '</span><div class="rvb"><b>' + dayText(a.when) + '</b> <span class="note">' + (open ? C.RESERVE_SLOTS[slotOf(a.when)].label + 'に反映' : '反映済み') + '</span><div>' +
      l.map(function (x) { var k = x.kind === 'out' && open && kidOf(x.id); return k ? kidText(k) : x.grade + '年' + (x.cls < 0 && open ? '（組は未定）' : clsName(x.cls)) + ' ' + esc(App.gaijiDisp(x.name)); }).join('、') + '</div>' +
      (err.length ? '<div class="rve">反映できませんでした：' + esc(err.map(function (x) { return x.name + '…' + x.msg; }).join('／')) + '</div>' : a.late ? '<div class="rve">日時を過ぎましたが、まだ反映されていません</div>' : '') +
      (!open ? l.filter(function (x) { return x.msg; }).map(function (x) { return '<div class="note">' + esc(x.name + '：' + x.msg) + '</div>'; }).join('') : '') + '</div>' +
      (open ? '<span class="rvo"><button class="btn" data-rved="' + esc(a.gid) + '">直す</button><button class="btn" data-rvdel="' + esc(a.gid) + '">取り消す</button></span>' : '') + '</li>';
  }
  function listHtml() {
    var wait = groups(L.items.filter(function (x) { return x.status !== 'done'; })), done = groups(L.items.filter(function (x) { return x.status === 'done'; })).reverse();
    return '<h2>転出入の予約（全学年）</h2><div class="rvnew"><button class="btn" data-rvnew="out">転出を予約…</button><button class="btn" data-rvnew="in">転入を予約…</button></div>' +
      (L.items.some(function (x) { return x.late; }) ? '<div class="warnbox">日時を過ぎた予約が反映されていません。<button class="btn" id="rvrun">今すぐ反映する</button></div>' : '') +
      (wait.length ? '<ul class="rvl">' + wait.map(function (l) { return groupHtml(l, true); }).join('') + '</ul>' : '<div class="empty">予約はありません</div>') +
      (done.length ? '<details class="more"><summary>反映済み（60日以内）' + done.length + '件 ▼</summary><ul class="rvl">' + done.map(function (l) { return groupHtml(l, false); }).join('') + '</ul></details>' : '') +
      '<div class="acts"><button class="btn" data-act="close">閉じる<kbd>Esc</kbd></button></div>';
  }
  // ===== 予約の入力 =====
  function hits() {
    var q = norm(V.q); if (!q) return '';
    var skip = V.kind === 'out' ? V.out : V.sib, l = L.kids.filter(function (k) { return skip.indexOf(k.id) < 0 && (norm(App.gaijiDisp(k.name)).indexOf(q) >= 0 || norm(k.kana).indexOf(q) >= 0); });
    return l.length ? l.slice(0, 12).map(function (k) { return '<button class="btn rvp" data-rvadd="' + esc(k.id) + '">' + kidText(k) + '</button>'; }).join('') + (l.length > 12 ? '<span class="note">ほか' + (l.length - 12) + '人。続きを打つと絞れます</span>' : '') : '<span class="note">見つかりません</span>';
  }
  function chosen(ids) { return ids.map(function (id) { var k = kidOf(id); return '<span class="rvs">' + kidText(k) + '<button class="btn" data-rvrm="' + esc(id) + '" aria-label="' + esc(k.name) + 'を外す">外す</button></span>'; }).join(''); }
  function finder(label) { return '<label class="setrow">' + label + '<input type="text" id="fQ" value="' + esc(V.q) + '" placeholder="名前かよみの一部" autocomplete="off"></label><div class="rvh" id="rvh">' + hits() + '</div>'; }
  function whenHtml() {
    var lab = V.kind === 'out' ? '最後の登校日' : '初めての登校日';
    return '<div class="rvw"><label class="setrow">' + lab + '<input type="date" id="rvday" value="' + esc(V.day) + '"></label><div class="rbar" role="group" aria-label="名簿に反映する時"><span class="lab">名簿に反映</span>' +
      ['am', 'pm'].map(function (s) { return '<button class="lv" data-rvslot="' + s + '" aria-pressed="' + (V.slot === s) + '">その日の' + C.RESERVE_SLOTS[s].label + '</button>'; }).join('') + '</div></div>';
  }
  function kidForm(k, i) {
    var gs = [1, 2, 3, 4, 5, 6], cs = Array.from({ length: ncOf(k.grade) }, function (_, c) { return c; }), at = function (n) { return ' data-rvf="' + i + ':' + n + '"'; };
    return '<fieldset class="rvkid"><legend>' + (V.kids.length > 1 ? (i + 1) + '人目' : '転入する児童') + '</legend><div class="kegrid"><label class="setrow">名前<input type="text"' + at('name') + ' value="' + esc(k.name) + '" maxlength="40" placeholder="例：山田 花子"></label>' +
      '<label class="setrow">よみ<input type="text"' + at('kana') + ' value="' + esc(k.kana) + '" maxlength="60" placeholder="例：やまだ はなこ"></label></div>' +
      '<div class="rbar"><span class="lab">性別</span><button class="lv" data-rvsx="' + i + ':1" aria-pressed="' + k.male + '">男</button><button class="lv" data-rvsx="' + i + ':0" aria-pressed="' + !k.male + '">女</button></div>' +
      '<div class="rbar"><span class="lab">学年</span>' + gs.map(function (q) { return '<button class="lv" data-rvg="' + i + ':' + q + '" aria-pressed="' + (k.grade === q) + '">' + q + '年</button>'; }).join('') + '</div>' +
      '<div class="rbar"><span class="lab">組</span>' + (clsOpen(k.grade) ? cs.map(function (c) { return '<button class="lv" data-rvc="' + i + ':' + c + '" aria-pressed="' + (k.cls === c) + '">' + (c + 1) + '組</button>'; }).join('') + '<button class="lv" data-rvc="' + i + ':-1" aria-pressed="' + (k.cls === -1) + '">未定</button>'
        : '<span class="note">' + (V.day.slice(5, 7) === '04' ? 'クラス替えがまだなので、クラス分けの転入予定に入れて組を決めます' : 'クラス替えがまだなので、クラスなしに入ります。組は反映の後に決めます') + '</span>') + '</div>' +
      '<div class="kegrid"><label class="setrow">生年月日<input type="text"' + at('birth') + ' value="' + esc(k.birth) + '" maxlength="12" placeholder="例：2017/5/6"></label><label class="setrow">住所<input type="text"' + at('addr') + ' value="' + esc(k.addr) + '" maxlength="100"></label></div>' +
      (V.kids.length > 1 ? '<button class="btn" data-rvkdel="' + i + '">この児童を外す</button>' : '') + '</fieldset>';
  }
  function kinOf(ids) { var roots = ids.map(function (id) { return kidOf(id).root; }); return L.kids.filter(function (k) { return ids.indexOf(k.id) < 0 && roots.indexOf(k.root) >= 0; }); }
  function formHtml() {
    var h = '<h2>' + (V.kind === 'out' ? '転出' : '転入') + 'の予約' + (V.gid ? 'を直す' : '') + '</h2>' + whenHtml();
    if (V.kind === 'out') {
      var kin = kinOf(V.out);
      h += '<div class="rvsel">' + chosen(V.out) + '</div>' +
        (kin.length ? '<div class="notebox"><span>在校の兄弟も一緒に転出しますか</span>' + kin.map(function (k) { return '<button class="btn" data-rvadd="' + esc(k.id) + '">＋ ' + kidText(k) + '</button>'; }).join('') + '</div>' : '') +
        finder('転出する児童を探す') + '<p class="note">名簿から外し、「転出した児童（出戻り）」に残します。配慮項目・事案の記録は残ります。つける・離すの登録は消えます。</p>';
    } else {
      h += V.kids.map(kidForm).join('') + '<div><button class="btn" id="rvmore"' + (V.kids.length >= 8 ? ' disabled' : '') + '>＋ 一緒に転入する兄弟</button></div>' +
        '<div class="rvsel">' + chosen(V.sib) + '</div>' + finder('在校の兄弟がいれば探す（家庭数に使います）') + '<p class="note">番号は組の最後になります。児童IDは仮の番号を振り、名簿を貼った時に名前で照らして付け替えます。</p>';
    }
    return h + '<div class="acts"><button class="btn" id="rvback">一覧に戻る</button><button class="btn primary" id="rvsave">' + (V.gid ? '予約を直す' : '予約する') + '</button></div>';
  }
  function lacking() {
    if (!V.day) return '日付を入れてください';
    if (V.kind === 'out') return V.out.length ? '' : '転出する児童を選んでください';
    for (var i = 0; i < V.kids.length; i++) { if (!V.kids[i].name.trim()) return '名前を入れてください'; if (clsOpen(V.kids[i].grade) && V.kids[i].cls == null) return '組を選んでください（決まっていなければ「未定」）'; }
    return '';
  }
  function changed(msg, stay) { // 予約が変わった：一覧を読み直して出す
    return load().then(function () { V = null; if (App.dlg && App.dlg.reserve) App.refreshDlg(); App.toast(msg + (stay && stay.length ? '。' + stay.join('、') + ' は来年度の名簿に入っています。名簿から外してください' : ''), null, !!(stay && stay.length)); });
  }
  function save() {
    var m = lacking(); if (m) { App.toast(m); return; }
    var x = { gid: V.gid, kind: V.kind, day: V.day, slot: V.slot, sib: V.sib, kids: V.kind === 'out' ? V.out.map(function (id) { return { id: id }; }) : V.kids.map(function (k) { return Object.assign({}, k, { cls: clsOpen(k.grade) ? k.cls : -1 }); }) };
    App.save(function () { return App.pf().reserveSave(x); }).then(function (r) {
      return changed(r.n + '人の' + (x.kind === 'out' ? '転出' : '転入') + 'を予約しました' + (r.trigger ? '。ただし自動で動かす準備ができていません。所有者がエディタで selfTest を実行してください' : ''), r.stay);
    });
  }
  App.reserveDialog = function () {
    var off = App.busyOn('読み込み中');
    return load().then(function () {
      off(); V = null; if (App.st.screen !== 'roster') return;
      App.openDlg({
        reserve: true, gen: App.saveGen,
        onClose: function () { if (App.saveGen !== this.gen && App.st.screen === 'roster') App.reload(); }, // 転入予定・名簿が変わっているかもしれない
        html: function () { return '<div class="pop" data-close="1"><div class="dlg rvdlg" role="dialog" aria-modal="true" aria-label="転出入の予約" style="max-width:760px">' + (V ? formHtml() : listHtml()) + '</div></div>'; },
        input: function (t) {
          if (t.id === 'fQ') { V.q = t.value; App.$('rvh').innerHTML = hits(); return; }
          if (t.id === 'rvday') { var f0 = fyOfDay(), a0 = V.day.slice(5, 7); V.day = t.value; if (V.kind === 'in' && (fyOfDay() !== f0 || a0 !== V.day.slice(5, 7))) { if (fyOfDay() !== f0) V.kids.forEach(function (k) { k.cls = null; }); repaint(); } return; }
          if (t.dataset.rvf) { var p = t.dataset.rvf.split(':'); V.kids[+p[0]][p[1]] = t.value; }
        },
        click: function (t) {
          var b, p, l;
          if ((b = t.closest('[data-rvnew]'))) { form(b.dataset.rvnew); App.refreshDlg(); return true; }
          if ((b = t.closest('[data-rved]'))) { l = L.items.filter(function (x) { return x.gid === b.dataset.rved && x.status !== 'done'; }); form(l[0].kind, l); App.refreshDlg(); return true; }
          if ((b = t.closest('[data-rvdel]'))) {
            l = L.items.filter(function (x) { return x.gid === b.dataset.rvdel && x.status !== 'done'; });
            if (!confirm(l.map(function (x) { return x.name; }).join('、') + ' の' + (l[0].kind === 'in' ? '転入' : '転出') + 'の予約を取り消しますか？')) return true;
            App.save(function () { return App.pf().reserveCancel(b.dataset.rvdel); }).then(function (r) { return changed('予約を取り消しました', r.stay); });
            return true;
          }
          if (t.closest('#rvrun')) { App.save(function () { return App.pf().reserveRun(); }, null, '名簿に反映しています').then(function (r) { return changed(r.n + '人を反映しました' + (r.err ? '。' + r.err + '人は反映できませんでした' : '')); }); return true; }
          if (!V) return false;
          if (t.closest('#rvback')) { if (App.dlgDirty && !confirm('入力した内容は保存されていません。一覧に戻りますか？')) return true; V = null; App.dlgDirty = false; App.refreshDlg(); return true; }
          if (t.closest('#rvsave')) { save(); return true; }
          if ((b = t.closest('[data-rvslot]'))) V.slot = b.dataset.rvslot;
          else if ((b = t.closest('[data-rvadd]'))) { (V.kind === 'out' ? V.out : V.sib).push(b.dataset.rvadd); V.q = ''; App.dlgDirty = true; }
          else if ((b = t.closest('[data-rvrm]'))) { var k = V.kind === 'out' ? 'out' : 'sib'; V[k] = V[k].filter(function (id) { return id !== b.dataset.rvrm; }); }
          else if (t.closest('#rvmore')) V.kids.push(blank(V.kids[0]));
          else if ((b = t.closest('[data-rvkdel]'))) V.kids.splice(+b.dataset.rvkdel, 1);
          else if ((b = t.closest('[data-rvsx]'))) { p = b.dataset.rvsx.split(':'); V.kids[+p[0]].male = p[1] === '1'; }
          else if ((b = t.closest('[data-rvg]'))) { p = b.dataset.rvg.split(':'); V.kids[+p[0]].grade = +p[1]; V.kids[+p[0]].cls = null; }
          else if ((b = t.closest('[data-rvc]'))) { p = b.dataset.rvc.split(':'); V.kids[+p[0]].cls = +p[1]; }
          else return false;
          repaint(); return true;
        }
      });
    }, function (e) { off(); App.toast((e && e.message) || '読み込めませんでした', null, true); });
  };
  function repaint() { var d = document.querySelector('.rvdlg'), y = d ? d.scrollTop : 0; App.refreshDlg(); d = document.querySelector('.rvdlg'); if (d) d.scrollTop = y; } // 描き直しても、見ている位置を変えない
})(typeof globalThis !== 'undefined' ? globalThis : this);
