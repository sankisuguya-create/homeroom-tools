// 名簿の貼り付けを読む（画面に依存しない。tests/paste.test.mjs が直接読む）。
// スプレッドシートからのコピーはタブ区切り。見出しの行があれば名前で列を決め、無ければ値の形から推定する。
(function (g) {
  'use strict';
  // 見出しの言い換え（小文字・空白なしで比べる）
  var NAMES = {
    id: ['児童id', 'id', '児童番号', '学籍番号', '生徒コード'],
    mail: ['メール', 'メールアドレス', 'アカウント', 'email', 'メールの番号', '児童メール'], // 児童IDの列が無い時は、児童IDにも使う
    name: ['名前', '氏名', '児童名', 'なまえ'],
    kana: ['よみ', '読み', 'ふりがな', 'フリガナ', 'かな', 'カナ', 'よみがな', 'ヨミ'],
    sex: ['性別', '男女'],
    cls: ['組', 'クラス', '学級'],
    no: ['出席番号', '番号', '番', 'no'],
    birth: ['生年月日', '誕生日'],
    id2: ['生徒管理コード'], // 児童IDの列が空の時に代わりに使う（校務システムの書き出し）
    grade: ['学年'],
    // 校務システムの書き出し：名前の列が空の時に組み立てる部品（姓＋名、正式名前、正式姓＋正式名）
    sei: ['姓'], mei: ['名'], seiK: ['姓ふりがな'], meiK: ['名ふりがな'],
    // 住所：校務システムは4列（都道府県・市区町村・町番地・アパート/マンション名）。ほかの名簿は「住所」1列
    addr: ['住所'], pref: ['都道府県'], city: ['市区町村'], town: ['町番地', '町名番地', '町名'], apt: ['アパート/マンション名', 'アパート・マンション名', '建物名'],
    fname: ['正式名前'], fkana: ['正式名前ふりがな'], fsei: ['正式姓'], fmei: ['正式名'], fseiK: ['正式姓ふりがな'], fmeiK: ['正式名ふりがな']
  };
  var LABEL = { mail: 'メール', birth: '生年月日', sib: '兄弟', id: '児童ID', id2: '児童ID', name: '名前', kana: 'よみ', sex: '性別', cls: '組', no: '番号', grade: '学年', addr: '住所', pref: '都道府県', city: '市区町村', town: '町番地', apt: '建物名',
    sei: '姓', mei: '名', seiK: '姓よみ', meiK: '名よみ', fname: '正式名前', fkana: '正式よみ', fsei: '正式姓', fmei: '正式名', fseiK: '正式姓よみ', fmeiK: '正式名よみ' };
  // 名前・よみとして使える列（どれか1つでもあればよい）
  var NAME_ROLES = ['name', 'sei', 'fname', 'fsei'];
  function norm(h) { return String(h).replace(/[\s　]/g, '').toLowerCase(); }
  function roleOfHeader(h) {
    var n = norm(h);
    if (/^兄弟[0-9０-９]*$/.test(n)) return 'sib'; // 校務システム：兄弟1・兄弟2…（3人以上は右に列が増える）
    for (var r in NAMES) if (NAMES[r].some(function (x) { return norm(x) === n; })) return r;
    return null;
  }
  function toHalf(s) { return String(s).replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); }).trim(); }
  // 児童ID：英数字（と - _）20文字まで。メールアドレスなら @ の前を使う
  function idOf(v) { var s = toHalf(v).replace(/[Ａ-Ｚａ-ｚ]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); }).split('@')[0]; return /^[A-Za-z0-9_-]{1,20}$/.test(s) ? s : ''; }
  function sexOf(v) { var s = String(v).trim(); return /^(男|男子|M|m)$/.test(s) ? '男' : /^(女|女子|F|f)$/.test(s) ? '女' : ''; }
  function isKana(v) { return /^[ぁ-んァ-ヶー\s　・]+$/.test(String(v).trim()) && String(v).trim() !== ''; }
  function isSmallInt(v) { var s = toHalf(v); return /^\d{1,2}$/.test(s) && +s >= 1 && +s <= 45; }
  function clsOf(v) { var s = toHalf(v).replace(/組$/, ''); return /^[1-9]$/.test(s) ? +s : 0; }

  // タブ区切りを読む。Excel はセルの中に改行・タブ・" があると "…" で囲み、" を "" にして書き出すので、それを戻す
  function splitRows(text) {
    var t = String(text).replace(/\r\n?/g, '\n'), rows = [], row = [], cell = '', i = 0, q = false, start = true;
    for (; i < t.length; i++) {
      var ch = t[i];
      if (q) {
        if (ch === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += ch;
        continue;
      }
      if (ch === '"' && start) { q = true; start = false; continue; }
      if (ch === '\t') { row.push(cell); cell = ''; start = true; continue; }
      if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; start = true; continue; }
      cell += ch; start = false;
    }
    row.push(cell); rows.push(row);
    return rows.map(function (r) { return r.map(function (c) { return c.replace(/\n/g, ' '); }); }) // セル内の改行は空白に
      .filter(function (r) { return r.some(function (c) { return String(c).trim() !== ''; }); });
  }

  // 値の形から列の役割を推定する（見出しが無い時）
  function guess(rows) {
    var w = Math.max.apply(null, rows.map(function (r) { return r.length; })), roles = [], used = {};
    var score = function (c, f) { var n = 0; rows.forEach(function (r) { if (f(r[c] || '')) n++; }); return n / rows.length; };
    for (var c = 0; c < w; c++) {
      var r = null;
      if (!used.id && score(c, function (v) { var x = idOf(v); return x.length >= 5 && /\d/.test(x); }) > .8) r = 'id'; // 見出しが無い時は、5文字以上で数字を含む列だけを児童IDとみなす（出席番号と取り違えない）
      else if (!used.sex && score(c, function (v) { return !!sexOf(v); }) > .8) r = 'sex';
      else if (!used.kana && score(c, isKana) > .8) r = 'kana';
      else if (score(c, isSmallInt) > .8) r = !used.no ? 'no' : null;
      else if (!used.name && score(c, function (v) { return String(v).trim() !== ''; }) > .8) r = 'name';
      if (r) used[r] = 1;
      roles.push(r);
    }
    // 小さな数の列が2つあれば、1〜9だけの列を組、残りを番号とする
    var small = [];
    for (c = 0; c < w; c++) if (score(c, isSmallInt) > .8) small.push(c);
    if (small.length >= 2) {
      var ci = small.filter(function (c) { return score(c, function (v) { return clsOf(v) > 0; }) === 1; })[0];
      if (ci != null) { roles[ci] = 'cls'; roles[small.filter(function (c) { return c !== ci; })[0]] = 'no'; }
    }
    return roles;
  }

  // 町名：町番地の先頭から、数字・丁目・番地の手前まで（例「中央三丁目5-2」→「中央」）。地区の偏りをそろえるのに使う
  function areaOf(town) {
    return toHalf(town).replace(/[\s　]/g, '').replace(/[0-9０-９].*$/, '').replace(/[一二三四五六七八九十〇]+丁目.*$/, '').replace(/[-－ー‐丁目番地号の]+$/, '').slice(0, 20);
  }
  // 兄弟の欄「学年-組-番号 名前」（例「5-1-1 会田さとる」）を読む。読めなければ null
  function sibOf(v) {
    var m = toHalf(v).replace(/[ー－‐−]/g, '-').match(/^(\d{1,2})\s*-\s*(\d{1,2})\s*-\s*(\d{1,2})\s*(.*)$/);
    if (!m || !(+m[1] >= 1 && +m[1] <= 6)) return null;
    return { g: +m[1], cls: +m[2], no: +m[3], n: m[4].trim().slice(0, 20) };
  }
  // 続柄：年上か年下か（学年）と、兄弟の性別（貼った表の中の同じ学年・組・番号の行）で決める。性別が分からなければ '?'（サーバーが名簿から探す）
  function relOf(sibG, ownG, sex) {
    var older = sibG >= ownG; // 同じ学年（双子）は兄・姉とする
    if (sex === '男') return older ? '兄' : '弟';
    if (sex === '女') return older ? '姉' : '妹';
    return '?';
  }
  // 生年月日：「2018/04/02」「2018-4-2」「2018年4月2日」は 2018/4/2 にそろえる。読めない形はそのまま（20文字まで）
  function birthOf(v) {
    var s = toHalf(v).replace(/[－‐−ー]/g, '-').replace(/[／]/g, '/').trim(), m = s.match(/^(\d{4})\s*[\/\-.年]\s*(\d{1,2})\s*[\/\-.月]\s*(\d{1,2})\s*日?/);
    return m ? m[1] + '/' + (+m[2]) + '/' + (+m[3]) : s.slice(0, 20);
  }
  function gradeOf(v) { var s = toHalf(v).replace(/年(生)?$/, ''); return /^[1-6]$/.test(s) ? +s : null; }

  // 戻り値：{ roles: 列ごとの役割, header: 見出しの行があったか, rows: [{id,name,kana,male,cls,no,sp}], errors: [文], counts: {男,女},
  //          skipped: { grade: ほかの学年で読み飛ばした行, blank: 名前が空で読み飛ばした行 }, sp: 特別支援学級の児童の数 }
  // cls は 0始まり。組の列が無い・空の時は defaultCls を使う。組の列が数字でない文字の児童は特別支援学級（sp に学級名、cls は -1＝交流級は未定）
  // opt.tempId：新1年。児童IDの列が無い・空の行を許す（サーバーが仮のIDを振る）
  // opt.grade：学年の列がある時、この学年の行だけを読む（校務システムの全校の書き出しをそのまま貼れる）。新1年（0）は絞らない
  function parseRoster(text, defaultCls, opt) {
    opt = opt || {};
    var empty = { roles: [], header: false, rows: [], errors: [], counts: { m: 0, f: 0 }, skipped: { grade: 0, blank: 0 }, sp: 0 };
    var all = splitRows(text);
    if (!all.length) return empty;
    var headRoles = all[0].map(roleOfHeader), header = headRoles.filter(Boolean).length >= 2;
    var body = header ? all.slice(1) : all, roles = header ? headRoles : guess(body);
    var col = {};
    roles.forEach(function (r, c) { if (r && col[r] == null) col[r] = c; });
    // メールの列だけがある表：@ の前を児童IDにする。両方ある表は、左にある方を児童IDとする（貼り直した時に、前と違う番号で二重に足さない）
    var idByCode = col.id != null;
    if (col.mail != null && (col.id == null || col.mail < col.id)) { col.id = col.mail; idByCode = false; }
    var kidMail = g.CONFIG.kidMail, mails = {}, mailBad = [], nAuto = 0;
    var errors = [], rows = [], seen = {}, m = 0, f = 0, skipped = { grade: 0, blank: 0 }, nsp = 0;
    if (!opt.tempId && col.id == null && col.id2 == null) errors.push(LABEL.id + 'の列が見つかりません');
    if (!NAME_ROLES.some(function (r) { return col[r] != null; })) errors.push(LABEL.name + 'の列が見つかりません');
    if (errors.length) { empty.roles = roles; empty.header = header; empty.errors = errors; return empty; }
    var cell = function (r, k) { return col[k] != null ? String(r[col[k]] || '').trim() : ''; };
    var join = function (a, b) { return (a + ' ' + b).trim(); };
    var filterGrade = col.grade != null && opt.grade != null && +opt.grade > 0;
    // 兄弟：列（兄弟1・兄弟2…）を全部集め、表の全部の行から「学年-組-番号 → 性別」を作る（学年で絞る前に）
    var sibCols = []; roles.forEach(function (x, c) { if (x === 'sib') sibCols.push(c); });
    var sexAt = {}, idAt = {};
    if (sibCols.length && col.grade != null && col.cls != null && col.no != null)
      body.forEach(function (r) { var k = gradeOf(cell(r, 'grade')) + '-' + toHalf(cell(r, 'cls')).replace(/組$/, '') + '-' + toHalf(cell(r, 'no')); sexAt[k] = sexOf(r[col.sex] || ''); idAt[k] = idOf(cell(r, 'id') || cell(r, 'id2')); });
    body.forEach(function (r, i) {
      var line = (header ? i + 2 : i + 1) + '行目：';
      // 名前：名前 → 姓＋名 → 正式名前 → 正式姓＋正式名（空欄の多い表でも、埋まっている列を使う）
      var name = cell(r, 'name') || join(cell(r, 'sei'), cell(r, 'mei')) || cell(r, 'fname') || join(cell(r, 'fsei'), cell(r, 'fmei'));
      var kana = cell(r, 'kana') || join(cell(r, 'seiK'), cell(r, 'meiK')) || cell(r, 'fkana') || join(cell(r, 'fseiK'), cell(r, 'fmeiK'));
      if (filterGrade) { var gr = gradeOf(cell(r, 'grade')); if (gr !== +opt.grade) { skipped.grade++; return; } }
      if (!name) { skipped.blank++; return; } // 名前の無い行（空欄の行・集計の行など）は読み飛ばす
      var rawId = cell(r, 'id') || cell(r, 'id2');
      var id = idOf(rawId);
      var sex = col.sex != null ? sexOf(r[col.sex] || '') : '';
      var rawCls = cell(r, 'cls'), sp = '', cls;
      if (!rawCls) cls = defaultCls;
      else if (clsOf(rawCls) > 0) cls = clsOf(rawCls) - 1;
      else if (/^\d+$/.test(toHalf(rawCls))) { errors.push(line + '組が読めません（1〜9）'); return; }
      else { sp = rawCls.slice(0, 20); cls = -1; } // 数字でない組＝特別支援学級
      var no = col.no != null ? +toHalf(r[col.no] || '') : 0;
      if (!id && !(opt.tempId && !rawId)) { errors.push(line + '児童IDが読めません（' + (rawId ? '「' + rawId.slice(0, 24) + '」。英数字20文字まで' : '空欄') + '）'); return; }
      if (id && seen[id]) { errors.push(line + '児童ID ' + id + ' が重複しています'); return; }
      if (col.sex != null && !sex) errors.push(line + '性別が読めません（男／女）');
      if (id) seen[id] = 1;
      if (sex === '男') m++; else if (sex === '女') f++;
      if (sp) nsp++;
      var o = { id: id, name: name, kana: kana, male: sex === '男', sex: sex, cls: cls, no: no || 0 };
      if (sp) o.sp = sp;
      if (sibCols.length) {
        var own = filterGrade ? +opt.grade : (opt.grade != null ? +opt.grade : gradeOf(cell(r, 'grade')) || 0), sibs = [];
        sibCols.forEach(function (c) { var sb = sibOf(r[c] || ''); if (sb) { var kk = sb.g + '-' + sb.cls + '-' + sb.no; sb.r = relOf(sb.g, own, sexAt[kk] || ''); if (idAt[kk]) sb.id = idAt[kk]; sibs.push(sb); } }); // 学年・組・番号は兄弟の児童を探す（結び付ける）ためだけに使う
        if (sibs.length) o.sib = sibs.slice(0, 8);
      }
      // 住所：「住所」1列か、都道府県＋市区町村＋町番地（＋建物名）。町名は町番地から
      var town = cell(r, 'town'), addr = cell(r, 'addr') || (cell(r, 'pref') + cell(r, 'city') + town + (cell(r, 'apt') ? ' ' + cell(r, 'apt') : '')).trim();
      if (addr) { o.addr = addr.slice(0, 200); o.area = areaOf(town); }
      var bd = birthOf(cell(r, 'birth')); if (bd) o.birth = bd;
      // メール：メールの列（番号だけでもよい）から。列が無ければ、児童IDが8桁の数字の時にそこから作る（mailAuto）。生徒管理コードからは作らない
      var rm = cell(r, 'mail'), ml = kidMail(rm || (col.mail == null && idByCode ? cell(r, 'id') : ''));
      if (rm && !ml) mailBad.push(name);
      else if (ml && mails[ml]) { mailBad.push(name); }
      else if (ml) { mails[ml] = 1; o.mail = ml; if (!rm) { o.mailAuto = true; nAuto++; } }
      rows.push(o);
    });
    // 番号が無ければ貼った順に振る
    if (col.no == null) { var byCls = {}; rows.forEach(function (x) { x.no = (byCls[x.cls] = (byCls[x.cls] || 0) + 1); }); }
    return { roles: roles, header: header, rows: rows, errors: errors, counts: { m: m, f: f }, skipped: skipped, sp: nsp, mail: { n: Object.keys(mails).length, auto: nAuto, bad: mailBad } };
  }

  // 名簿にいる児童に、貼った表のメールの番号（8桁）を当てる。番号だけの1列でも、番号・名前などの付いた表でもよい。
  // kids：[{ id, name, raw（外字のままの名前）, cls, no }]（画面の並び＝組・番号の順）。opt.grade：その学年
  // 当て方は 児童ID → 名前 → 組・番号 の順で、表にある物を使う。どれも無い1列だけの表は、行数が人数と同じ時だけ上から当てる
  // （1人でも抜けていると後ろが全員ずれ、ほかの児童のメールになる。ずれは8桁の数字を見ても気づけない）
  // 戻り値：{ set: 児童ID → メール, how: 'id'|'name'|'no'|'order', bad: [読めなかった児童のわけ], miss: [名簿と合わない行], err }
  function parseMails(text, kids, opt) {
    var kidMail = g.CONFIG.kidMail, out = { set: {}, how: '', bad: [], miss: [], err: '' }, all = splitRows(text);
    if (!all.length) return out;
    var near = function (v) { var s = toHalf(v); return /@/.test(s) || /^\d{5,9}$/.test(s); };
    var header = !all[0].some(near) && !all[0].some(isSmallInt), body = header ? all.slice(1) : all, roles = header ? all[0].map(roleOfHeader) : [];
    var w = Math.max.apply(null, all.map(function (r) { return r.length; })), cols = []; for (var c = 0; c < w; c++) cols.push(c);
    // 埋まっているマスのうち、f に合う割合が半分以上の列か
    var most = function (c, f) { var v = body.map(function (r) { return String(r[c] || '').trim(); }).filter(Boolean); return v.length > 0 && v.filter(f).length * 2 >= v.length; };
    var byId = {}, byName = {}, byNo = {}, nm = function (s) { return String(s || '').normalize('NFKC').replace(/\s/g, ''); };
    kids.forEach(function (k) {
      byId[k.id] = k; byNo[k.cls + ':' + k.no] = k;
      [nm(k.name), nm(k.raw)].forEach(function (n, i, a) { if (n && a.indexOf(n) === i) (byName[n] = byName[n] || []).push(k); });
    });
    var isKid = function (v) { return !!byId[idOf(v)] && idOf(v).length >= 5; };
    var cand = cols.filter(function (c) { return roles[c] !== 'birth' && most(c, near); });
    var named = cand.filter(function (c) { return roles[c] === 'mail'; }); if (named.length) cand = named.slice(0, 1);
    if (cand.length > 1) { var at = cand.filter(function (c) { return most(c, function (v) { return /@/.test(v); }); }); if (at.length === 1) cand = at; }
    if (cand.length > 1) { var rest = cand.filter(function (c) { return !most(c, isKid); }); if (rest.length) cand = rest; }
    if (!cand.length) { out.err = '8桁の番号の列が見つかりません'; return out; }
    if (cand.length > 1) { out.err = '番号の列が2つ以上あり、どれがメールか分かりません。メールの列だけを残すか、見出しを「メール」にして貼ってください'; return out; }
    var mc = cand[0], ic = cols.filter(function (c) { return (c !== mc || most(c, isKid)) && most(c, isKid); })[0];
    var sei = roles.indexOf('sei'), mei = roles.indexOf('mei');
    var isName = function (v) { return !!byName[nm(v)]; }, nc = cols.filter(function (c) { return c !== mc && (roles[c] === 'name' || most(c, isName)); })[0];
    var nameOf = nc != null ? function (r) { return r[nc]; } : sei >= 0 && mei >= 0 ? function (r) { return (r[sei] || '') + (r[mei] || ''); } : null;
    // 組・番号：見出しから。見出しが無ければ、小さな数の列の最後が番号、その左が組、その左が学年
    var small = cols.filter(function (c) { return c !== mc && most(c, isSmallInt); }), role = function (k, i) { var x = roles.indexOf(k); return x >= 0 && x !== mc ? x : header ? -1 : small.length > i ? small[small.length - 1 - i] : -1; };
    var noC = role('no', 0), clC = role('cls', 1), grC = role('grade', 2), one = kids.every(function (k) { return k.cls === kids[0].cls; });
    out.how = ic != null ? 'id' : nameOf ? 'name' : noC >= 0 && (clC >= 0 || one) ? 'no' : 'order';
    if (out.how === 'order' && noC >= 0) { out.err = '組の列がありません。組を選んでから貼るか、組の列も一緒に貼ってください'; return out; }
    if (out.how === 'order' && body.length !== kids.length) { out.err = '番号だけの列は、名簿の順に人数分そろっている時だけ使えます（名簿は' + kids.length + '人、貼った行は' + body.length + '行）。出席番号か名前の列も一緒に貼ってください'; return out; }
    var who = {}, twice = {};
    body.forEach(function (r, i) {
      var raw = toHalf(r[mc] || ''), k = null, cls = clC >= 0 ? clsOf(r[clC] || '') - 1 : -1, no = noC >= 0 ? +toHalf(r[noC] || '') : 0;
      if (!raw) return;
      if (grC >= 0 && opt && opt.grade > 0 && gradeOf(r[grC] || '') != null && gradeOf(r[grC]) !== opt.grade) return; // 全校の表：ほかの学年の行
      if (cls >= 0 && one && kids[0].cls >= 0 && cls !== kids[0].cls) return; // 学年の表：ほかの組の行
      if (out.how === 'id') k = byId[idOf(r[ic] || '')];
      else if (out.how === 'name') { var l = byName[nm(nameOf(r))] || []; if (l.length > 1) l = l.filter(function (x) { return x.no === no && (one || x.cls === cls); }); k = l.length === 1 ? l[0] : null; }
      else if (out.how === 'no') k = byNo[(clC >= 0 ? cls : kids[0].cls) + ':' + no];
      else k = kids[i];
      if (!k) { out.miss.push(String((nameOf && nameOf(r)) || (no ? no + '番' : raw)).slice(0, 20)); return; }
      var lab = k.no + '番 ' + k.name, m = kidMail(raw);
      if (!m) { out.bad.push(lab + '「' + raw.slice(0, 24) + '」は8桁の番号ではありません'); return; }
      if (out.set[k.id] && out.set[k.id] !== m) { out.bad.push(lab + 'の行が2つあります'); twice[k.id] = 1; return; }
      if (who[m] && who[m] !== k) { out.bad.push(lab + 'と' + who[m].no + '番 ' + who[m].name + 'が同じ番号です'); twice[k.id] = twice[who[m].id] = 1; return; }
      who[m] = k; out.set[k.id] = m;
    });
    Object.keys(twice).forEach(function (id) { delete out.set[id]; }); // どちらが正しいか決められない児童には入れない
    return out;
  }

  g.Paste = { parseRoster: parseRoster, parseMails: parseMails, LABEL: LABEL };
})(typeof globalThis !== 'undefined' ? globalThis : this);
