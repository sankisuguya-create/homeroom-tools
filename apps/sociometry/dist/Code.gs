// 生成物：apps/sociometry/src から scripts/build.py が作る。GAS には、このファイル1つを「コード.gs」に貼る（HTML ファイルは要らない）
/*************************************************************
 * 学級ソシオメトリ分析 — Google Apps Script（シート連動）
 * データ層＝スプレッドシート、表示面＝スプレッドシート。サイドバーは操作盤のみ。
 *
 * 収集設計の前提：肯定指名のみ／自由選択法（無制限）／記名／紙に自由記述。
 * → 学期比較は「被指名率（被指名数 ÷ 自分以外の回答者数）」で行う。
 *   生の被指名数は指名の総数に依存し学期間で直接比較できない。
 *   未回答（調査日の欠席など）がいなければ、分母は 在籍−1 と同じ。
 *
 * 構造：
 *   データ層   readConfig_ / readNominations_ / readRoster_
 *   計算層(純) computeMetrics_ / edgeListOf_ / mutualPairKeys_ / compareMutual_ /
 *              analyzeCliques_ / replaceNominatorRows_ / setNonresp_
 *   出力層     buildRanking / buildMatrix / buildChange / showSociogram
 *   入力       showEntry / saveNomination（先生用の入力画面）
 *************************************************************/

const SOCIO_VER = 4;   // Code.gs と HTML のやりとりの形の版。形を変えたら上げ、HTML 側の WANT も同じ値にする

const CLR = {
  mutual:'#1F7A8C', oneway:'#DCEBEE', diag:'#E2E6EC',
  isolate:'#FBE7D2', head:'#1B1F2A', headTx:'#FFFFFF', warn:'#B45309', nonresp:'#F1F3F5', sub:'#5B6472',
};
const SHEET_EDGE = '指名';
const SHEET_CONF = '設定';
const SHEET_ROSTER = '名簿';
const CONF_NONRESP_HEAD = '未回答番号（欠席などで調査を受けていない／カンマ区切り）';

const PROP_SS = 'SOCIO_SS_ID';

// 教師のアドレスの @ より後（スクリプトのプロパティ）。書いてあれば、ほかのアドレス（児童など）では開けない。
// リポジトリに学校のドメインを書かないため、公開する人がプロジェクトの設定で書く
const PROP_DOMAIN = 'SOCIO_TEACHER_DOMAIN';
const NO_SHEET = 'NO_SHEET';   // 使う人のシートがまだ決まっていない（アプリは最初の画面を出す）

// 分析するスプレッドシート。シートから開いた時はそのシート、ウェブアプリから開いた時は「使う人ごとに」覚えた ID のシート。
// 1つのウェブアプリを複数の担任が使う（アクセスしているユーザーとして実行）ので、ID はユーザーのプロパティに持つ。
// スクリプトのプロパティ（全員に共通）に持つと、ほかの担任が自分のシートではなく公開した人のシートを読みに行く。
// 1回の実行（doGet・google.script.run の1回）の間は同じものを使う。openById は1回ごとに通信があり、
// 読み込み1回で4回、保存1回で3回開き直していた
let SS_CACHE_ = null;
function ss_() {
  if (SS_CACHE_) return SS_CACHE_;
  const a = SpreadsheetApp.getActive();
  if (a) return (SS_CACHE_ = a);
  const up = PropertiesService.getUserProperties();
  const id = up.getProperty(PROP_SS);
  if (id) {
    try { return (SS_CACHE_ = SpreadsheetApp.openById(id)); }
    catch (e) { throw new Error(NO_SHEET + '：覚えていたスプレッドシートを開けません（消した・権限が無いなど）。'); }
  }
  // 前の版（スクリプトのプロパティに1つだけ覚えた形）から移る。持ち主が自分のシートの時だけ引き継ぐ
  const old = PropertiesService.getScriptProperties().getProperty(PROP_SS);
  if (old) {
    try {
      const s = SpreadsheetApp.openById(old);
      const o = s.getOwner ? s.getOwner() : null, me = userEmail_();
      if (o && me && o.getEmail() === me) { up.setProperty(PROP_SS, old); return (SS_CACHE_ = s); }
    } catch (e) { /* 開けない＝ほかの人のシート。引き継がない */ }
  }
  throw new Error(NO_SHEET + '：分析用のスプレッドシートがまだ決まっていません。');
}
// シートから開いた時に、そのシートの ID を（開いた人の分として）覚える（ウェブアプリが同じシートを読むため）
function rememberSs_() {
  try {
    const a = SpreadsheetApp.getActive();
    if (!a) return;
    const props = PropertiesService.getUserProperties();
    if (props.getProperty(PROP_SS) !== a.getId()) props.setProperty(PROP_SS, a.getId());
  } catch (e) { /* 単純なトリガーで使えない時は、操作パネルを開いた時に覚える */ }
}
function userEmail_() {
  try { return String(Session.getActiveUser().getEmail() || ''); } catch (e) { return ''; }
}
// 教師のドメインが決めてあれば、それ以外のアドレスでは止める（ウェブアプリの入口と、書き込む関数で呼ぶ）
function checkUser_() {
  const dom = String(PropertiesService.getScriptProperties().getProperty(PROP_DOMAIN) || '').trim().replace(/^@/, '');
  if (!dom) return;
  const me = userEmail_();
  if (me.split('@')[1] !== dom) throw new Error('このアプリは教職員のアカウントで開いてください。');
}

/* ========== メニュー / UI ========== */
function onOpen() {
  rememberSs_();
  SpreadsheetApp.getUi()
    .createMenu('ソシオメトリ分析')
    .addItem('操作パネルを開く', 'showSidebar')
    .addItem('アプリのURLを表示', 'showAppUrl')
    .addSeparator()
    .addItem('初期シートを作成／整える', 'setupSheets')
    .addSeparator()
    .addItem('匿名ラベルを生成／再生成（分析用）', 'generateAnonLabels')
    .addToUi();
}

function showSidebar() {
  rememberSs_();
  const html = HtmlService.createHtmlOutput(htmlSrc_('Sidebar')).setTitle('ソシオメトリ分析');
  SpreadsheetApp.getUi().showSidebar(html);
}

function setupSheets() {
  rememberSs_();
  setupCore_(ss_());
  SpreadsheetApp.getUi().alert(
    '「名簿」に出席番号と氏名を、「設定」に学期と最大番号を入力してください。\n'
    + '指名は、操作パネルの「指名を入力」から名前を押して入れられます（「指名」シートに直接書いてもよい）。\n'
    + '指名シートのD・E列に氏名が自動表示されます（入力ミスの確認用）。');
}

// 初期シートを作る・整える（既存のデータは消さない）。メニューとウェブアプリの最初の画面の両方から使う
// opts.noTerms：設定に学期の行を置かない（ウェブアプリで作る時。学期は「名簿を貼る」で選んだ1つだけを置く。
// 使わない学期の行があると、推移・分析で空の学期が1つの学期として数えられる）
function setupCore_(ss, opts) {
  SS_CACHE_ = ss; ROSTER_CACHE_ = null;   // 下の整える処理（ss_() で読む）も同じシートに書く

  let conf = ss.getSheetByName(SHEET_CONF) || ss.insertSheet(SHEET_CONF);
  if (conf.getLastRow() === 0) {
    conf.getRange(1, 1, 1, 3).setValues([['学期', '最大出席番号', '除外番号（欠番・転出／カンマ区切り）']])
      .setFontWeight('bold').setBackground(CLR.head).setFontColor(CLR.headTx);
    if (!(opts && opts.noTerms)) conf.getRange(2, 1, 2, 3).setValues([['1学期', 32, ''], ['2学期', 32, '']]);
    conf.setColumnWidths(1, 3, 160);
  }

  let roster = ss.getSheetByName(SHEET_ROSTER) || ss.insertSheet(SHEET_ROSTER);
  if (roster.getLastRow() === 0) {
    roster.getRange(1, 1, 1, 4)
      .setValues([['出席番号', '氏名', '表示名（任意・図用）', '匿名ラベル（分析用）']])
      .setFontWeight('bold').setBackground(CLR.head).setFontColor(CLR.headTx);
    roster.setColumnWidth(1, 100); roster.setColumnWidth(2, 160);
    roster.setColumnWidth(3, 160); roster.setColumnWidth(4, 150);
    roster.getRange('F1').setValue(
      '氏名は表示専用。分析の正本は出席番号のまま。この列を空にすれば全出力が番号表示に戻る（持ち出し時の匿名化）。\n'
      + '表示名：関係図の丸に出す短い名。空欄なら自動（氏名に空白があれば空白前、無ければ先頭3文字）。\n'
      + '4文字以上の姓や同姓が複数いる場合はここに手入力する。\n'
      + '匿名ラベル：メニューから生成する。関係図の「分析用」テキスト出力で氏名と出席番号の代わりに使う。\n'
      + '再生成すると過去のスクリーンショットとの対応が切れる。')
      .setFontColor(CLR.warn).setWrap(true);
    roster.setColumnWidth(6, 380);
  }
  if (String(roster.getRange(1, 5).getValue()).trim() === '') {
    roster.getRange(1, 5).setValue('性別（男・女／任意）').setFontWeight('bold').setBackground(CLR.head).setFontColor(CLR.headTx);
  }

  let edge = ss.getSheetByName(SHEET_EDGE) || ss.insertSheet(SHEET_EDGE);
  if (edge.getLastRow() === 0) {
    edge.getRange(1, 1, 1, 3).setValues([['学期', '指名する番号(A)', '指名される番号(B)']])
      .setFontWeight('bold').setBackground(CLR.head).setFontColor(CLR.headTx);
    edge.setColumnWidths(1, 3, 150);
    edge.getRange('G1').setValue('入力: A→B は「AがBを仲の良い友だちと挙げた」。1件1行。自由選択なので一人の行数はバラつく。')
      .setFontColor(CLR.warn);
  }
  ensureHeaders_();
  applyNameFormulas_();
  applyLookupFormula_();
  applyTermValidation_();
  ss.setActiveSheet(edge);
}

// 既に使っているシートにも、後から足した見出し・注記を置く（空の時だけ書く）
function ensureHeaders_() {
  const ss = ss_();
  const conf = ss.getSheetByName(SHEET_CONF);
  if (conf && String(conf.getRange(1, 4).getValue()).trim() === '') {
    conf.getRange(1, 4).setValue(CONF_NONRESP_HEAD)
      .setFontWeight('bold').setBackground(CLR.head).setFontColor(CLR.headTx);
    conf.setColumnWidth(4, 260);
  }
  const edge = ss.getSheetByName(SHEET_EDGE);
  if (edge && String(edge.getRange('G2').getValue()).trim() === '') {
    edge.getRange('G2').setValue('C列が空の行＝その児童は回答したが誰も書いていない（入力画面の「0人」）。欠席した児童は行を作らず「設定」の未回答番号に書く。')
      .setFontColor(CLR.warn);
  }
}

// 指名シートのD・E列に、番号→氏名の自動表示を1本の数式で置く
function applyNameFormulas_() {
  const ss = ss_();
  const edge = ss.getSheetByName(SHEET_EDGE);
  if (!edge) return;
  edge.getRange('D1').setFormula(
    '={"指名者 氏名";ARRAYFORMULA(IF(B2:B="","",IFERROR(VLOOKUP(B2:B,' + SHEET_ROSTER + '!A:B,2,FALSE),"⚠未登録")))}');
  edge.getRange('E1').setFormula(
    '={"被指名者 氏名";ARRAYFORMULA(IF(C2:C="","",IFERROR(VLOOKUP(C2:C,' + SHEET_ROSTER + '!A:B,2,FALSE),"⚠未登録")))}');
  edge.getRange('D1:E1').setFontWeight('bold').setBackground(CLR.head).setFontColor(CLR.headTx);
  edge.setColumnWidth(4, 140); edge.setColumnWidth(5, 140);
}

function applyTermValidation_() {
  const ss = ss_();
  const edge = ss.getSheetByName(SHEET_EDGE), conf = ss.getSheetByName(SHEET_CONF);
  if (!edge || !conf) return;
  const rule = SpreadsheetApp.newDataValidation()
    .requireValueInRange(conf.getRange('A2:A100'), true).setAllowInvalid(true).build();
  edge.getRange('A2:A1000').setDataValidation(rule);
}

/* ========== データ層 ========== */
function parseNums_(v) {
  return String(v == null ? '' : v).split(/[,\s、，]+/).map(x => parseInt(x, 10)).filter(x => x > 0);
}

/* ---------- 調査の区切り（学期・月） ----------
   既定は学期。月ごと（4月〜3月の好きな月に、年に何回でも）にもできる。設定シートの F2 に「学期」「月」を置く。
   回の名前はそのまま集計の鍵になる（指名シートの A列）。並びは設定シートの行の順で、足す時は暦の順に並べ直す */
const TERM_UNIT_COL = 6;
const UNIT_TERMS_ = { '学期': ['1学期', '2学期', '3学期'], '月': ['4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月', '1月', '2月', '3月'] };
function termRank_(name) {
  const a = UNIT_TERMS_['学期'].indexOf(name); if (a >= 0) return a;
  const b = UNIT_TERMS_['月'].indexOf(name); if (b >= 0) return b;
  return Infinity;
}
function readUnit_(conf) { return conf ? unitFromVals_(conf.getDataRange().getValues()) : '学期'; }
// 設定シートの値（getDataRange）から。F2 が無いシート（前の版）は、回の名前から推す
function unitFromVals_(vals) {
  const v = String((vals[1] || [])[TERM_UNIT_COL - 1] == null ? '' : vals[1][TERM_UNIT_COL - 1]).trim();
  if (v === '月' || v === '学期') return v;
  const names = vals.slice(1).map(r => String(r[0]).trim()).filter(String);
  return names.length && names.every(n => /^\d{1,2}月$/.test(n)) ? '月' : '学期';
}
// 設定の回の行（A〜D）を読み、足し、暦の順に並べ直して書き戻す（E列より右は触れない）
function writeTermRows_(conf, rows) {
  const last = conf.getLastRow();
  const sorted = rows.every(r => termRank_(r[0]) !== Infinity) ? rows.slice().sort((a, b) => termRank_(a[0]) - termRank_(b[0])) : rows;
  if (last > 1) conf.getRange(2, 1, last - 1, 4).clearContent();
  if (sorted.length) conf.getRange(2, 1, sorted.length, 4).setValues(sorted);
}
function readTermRows_(conf) {
  const last = conf.getLastRow();
  if (last < 2) return [];
  return conf.getRange(2, 1, last - 1, 4).getValues().filter(r => String(r[0]).trim() !== '').map(r => [String(r[0]).trim(), r[1], r[2], r[3]]);
}
function upsertTermRow_(conf, name, maxNum, absent) {
  const rows = readTermRows_(conf);
  const hit = rows.find(r => r[0] === name);
  if (hit) { hit[1] = maxNum; hit[2] = absent; } else rows.push([name, maxNum, absent, '']);
  writeTermRows_(conf, rows);
}
// 回を足す：在籍（最大番号・除外番号）は、暦で直前の回（無ければいちばん近い回）から引き継ぐ。名簿は貼り直さなくてよい
function apiAddTerm(name) {
  checkUser_();
  name = String(name || '').trim();
  const conf = ss_().getSheetByName(SHEET_CONF);
  if (!conf) throw new Error('「設定」シートがありません。');
  const unit = readUnit_(conf);
  if (UNIT_TERMS_[unit].indexOf(name) < 0) throw new Error(name + 'は選べません（' + (unit === '月' ? '4月〜3月' : '1〜3学期') + '）。');
  const rows = readTermRows_(conf);
  if (rows.some(r => r[0] === name)) throw new Error(name + 'はもうあります。');
  if (!rows.length) throw new Error('先に名簿を貼ってください。');
  const r = termRank_(name);
  const before = rows.filter(x => termRank_(x[0]) < r);
  const src = before.length ? before[before.length - 1] : rows[0];
  rows.push([name, src[1], src[2], '']);
  writeTermRows_(conf, rows);
  applyTermValidation_();
  SpreadsheetApp.flush();
  return appData_();
}
// 区切りを替える：指名を1件も入れていない時だけ（学期と月が混ざると回の順が決まらない）。
// 今ある回の行は、新しい区切りの今の回1つにまとめる（在籍は最後の回から引き継ぐ）。転入・転出の回も付け替える
function apiSetUnit(unit, nowName) {
  checkUser_();
  if (!UNIT_TERMS_[unit]) throw new Error('区切りは「学期」か「月」です。');
  const conf = ss_().getSheetByName(SHEET_CONF);
  if (!conf) throw new Error('「設定」シートがありません。');
  const nom = readNominations_();
  if (Object.keys(nom.answered).some(t => Object.keys(nom.answered[t]).length)) throw new Error('指名を入れた後は、区切りを替えられません。');
  conf.getRange(1, TERM_UNIT_COL, 2, 1).setValues([['調査の区切り（学期／月）'], [unit]]);
  const rows = readTermRows_(conf);
  if (rows.length && !rows.every(r => UNIT_TERMS_[unit].indexOf(r[0]) >= 0)) {
    nowName = UNIT_TERMS_[unit].indexOf(nowName) >= 0 ? nowName : UNIT_TERMS_[unit][0];
    const src = rows[rows.length - 1], old = rows.map(r => r[0]);
    writeTermRows_(conf, [[nowName, src[1], src[2], '']]);
    const sh = ss_().getSheetByName(SHEET_ROSTER);
    if (sh) {
      const rr = readRosterRows_(sh);
      rr.forEach(x => { if (old.indexOf(x.tin) >= 0) x.tin = nowName; if (old.indexOf(x.tout) >= 0) x.tout = nowName; });
      writeRosterRows_(sh, rr, rr.length);
    }
  }
  applyTermValidation_();
  SpreadsheetApp.flush();
  return appData_();
}

function readConfig_() {
  const sh = ss_().getSheetByName(SHEET_CONF);
  if (!sh) throw new Error('「設定」シートがありません。メニューから初期シートを作成してください。');
  const vals = sh.getDataRange().getValues();
  const terms = [];
  for (let i = 1; i < vals.length; i++) {
    const name = String(vals[i][0]).trim();
    if (!name) continue;
    const maxNum = parseInt(vals[i][1], 10) || 0;
    const absent = parseNums_(vals[i][2]);
    const nonresp = parseNums_(vals[i][3]);
    terms.push({ name, maxNum, absent, nonresp, row: i + 1 });
  }
  terms.unit = unitFromVals_(vals);   // 読み出しを増やさない（appData_ が使う）
  return applyTransfers_(terms, readRoster_());
}

// 指名シートを1回だけ読み、学期名ごとに束ねる。
//   edges[学期]    = [[a,b],...]（C列が空の行は含めない）
//   answered[学期] = {a:true}（その学期に行のある指名者。C列が空の「0人」の行を含む）
function readNominations_() {
  const sh = ss_().getSheetByName(SHEET_EDGE);
  if (!sh) throw new Error('「指名」シートがありません。');
  return groupNominationRows_(sh.getDataRange().getValues().slice(1));
}

function groupNominationRows_(rows) {
  const edges = {}, answered = {};
  rows.forEach(r => {
    const term = String(r[0]).trim();
    if (!term) return;
    const a = parseInt(r[1], 10), b = parseInt(r[2], 10);
    if (!(a > 0)) return;
    (answered[term] = answered[term] || {})[a] = true;
    if (b > 0 && a !== b) (edges[term] = edges[term] || []).push([a, b]);
  });
  return { edges, answered };
}

function readEdgesByTerm_() { return readNominations_().edges; }

// 名簿：{出席番号: {name, short, anon}}。シートが無い／空でも動く（その場合は番号のみ表示）
// 名簿の K・L 列：転入・転出（児童ごとに「どの学期から」）。学期ごとの除外番号ではなく児童に持たせると、
// まだ作っていない次の学期にもそのまま効き、毎学期書き直さなくてよい
const ROSTER_IN_COL = 11, ROSTER_OUT_COL = 12;
// 1回の実行の間は同じ名簿を使う（設定を読む時にも転入・転出を見るため、読み出しを増やさない）。書いたら捨てる
let ROSTER_CACHE_ = null;
function readRoster_() {
  if (ROSTER_CACHE_) return ROSTER_CACHE_;
  const sh = ss_().getSheetByName(SHEET_ROSTER);
  const map = {};
  if (!sh || sh.getLastRow() < 2) return (ROSTER_CACHE_ = map);
  const vals = sh.getRange(2, 1, sh.getLastRow() - 1, ROSTER_OUT_COL).getValues();
  vals.forEach(r => {
    const n = parseInt(r[0], 10);
    const nm = String(r[1] || '').trim();
    const ov = String(r[2] || '').trim();   // 表示名の手動指定
    const an = String(r[3] || '').trim();   // 匿名ラベル
    const sex = sexOf_(r[4]);               // 性別（任意。分析の「学級」で男女間の指名を数える）
    const tin = String(r[ROSTER_IN_COL - 1] || '').trim(), tout = String(r[ROSTER_OUT_COL - 1] || '').trim();
    if (n > 0 && nm) map[n] = { name: nm, short: ov || shortenName_(nm), anon: an, sex, tin, tout };
  });
  return (ROSTER_CACHE_ = map);
}

/* 転入・転出を学期の在籍に反映する（設定の除外番号に足す。シートの設定は書き換えない）。
   学期の前後は「設定」の行の順。設定にまだ無い学期名は、今ある学期すべての後（次の学期）とみなす。
   転入：その学期から在籍。前の学期では除外。最大番号より大きい番号なら、在籍する学期の最大番号を広げる
   転出：その学期から除外。前の学期の結果は残る */
function applyTransfers_(terms, roster) {
  // 設定に無い学期・月は、並びの順（termRank_）で今ある回の間に置く（月ごとの調査で、まだ作っていない月を選んだ時）。
  // 順の分からない名前は、今ある回より後とみなす
  const pos = name => {
    const i = terms.findIndex(t => t.name === name);
    if (i >= 0) return i;
    const r = termRank_(name);
    return r === Infinity ? Infinity : terms.filter(t => termRank_(t.name) < r).length - 0.5;
  };
  const inside = (r, i) => (r.tin ? i >= pos(r.tin) : true) && (r.tout ? i < pos(r.tout) : true);
  const moved = Object.keys(roster).map(Number).filter(n => roster[n].tin || roster[n].tout);
  if (!moved.length) return terms;
  terms.forEach((t, i) => {
    const add = n => { if (t.absent.indexOf(n) < 0) t.absent.push(n); };
    const top = Math.max.apply(null, [t.maxNum].concat(moved.filter(n => roster[n].tin && inside(roster[n], i))));
    for (let m = t.maxNum + 1; m <= top; m++) if (!(roster[m] && roster[m].tin && inside(roster[m], i))) add(m);
    t.maxNum = top;
    moved.forEach(n => { if (!inside(roster[n], i) && n <= t.maxNum) add(n); });
    t.absent.sort((a, b) => a - b);
  });
  return terms;
}

// 姓の推定：空白があれば空白前、無ければ先頭3文字
// 名簿のE列：男／女（M・F、男子・女子も可）。それ以外・空欄は''
function sexOf_(v) {
  const t = String(v == null ? '' : v).trim().toUpperCase();
  if (/^(男|男子|M|MALE)$/.test(t)) return 'M';
  if (/^(女|女子|F|FEMALE)$/.test(t)) return 'F';
  return '';
}
function shortenName_(full) {
  const parts = String(full).split(/[\s　]+/).filter(String);
  const head = parts.length > 1 ? parts[0] : String(full);
  return head.slice(0, 3);
}

function nameOf_(roster, n) { return roster[n] ? roster[n].name : ''; }
function shortOf_(roster, n) { return roster[n] ? roster[n].short : ''; }
function anonOf_(roster, n)  { return roster[n] ? (roster[n].anon || '') : ''; }
// 「3 田中太郎」形式。氏名未登録なら番号のみ
function labelOf_(roster, n) { return roster[n] ? (n + ' ' + roster[n].name) : String(n); }
function labelList_(roster, arr) {
  return arr.length ? arr.map(n => labelOf_(roster, n)).join('、') : 'なし';
}

function findTerm_(terms, name) {
  const t = terms.filter(x => x.name === name)[0];
  if (!t) throw new Error('設定に学期「' + name + '」がありません。');
  return t;
}

function sanitizeSheetName_(s) {
  return String(s).replace(/[:\\\/?*\[\]]/g, '_').slice(0, 90);
}

// テンプレートの <script type="application/json"> に埋める JSON。名前に "</script" 等が入っても閉じないように < を逃がす
function jsonForHtml_(obj) {
  return JSON.stringify(obj).replace(/</g, '\\u003c');
}

/* ========== 計算層（純関数：I/Oを持たない） ========== */
// termObj  : {maxNum, absent:[], nonresp:[]}
// rawEdges : [[a,b],...]（重複を含んでよい。1回に数える）
// answered : {a:true}（任意。指名の行がある児童。無ければ指名した児童で代用）
function computeMetrics_(termObj, rawEdges, answered) {
  const present = [];
  for (let n = 1; n <= termObj.maxNum; n++) if (termObj.absent.indexOf(n) === -1) present.push(n);
  const setP = {}; present.forEach(n => setP[n] = true);

  // 同じ指名が2行あっても1回に数える（手入力の重複で被指名数・被指名率がふくらまないように）
  const edgeSet = {}, edges = [];
  let dupCount = 0;
  (rawEdges || []).forEach(([a, b]) => {
    if (!setP[a] || !setP[b] || a === b) return;
    const k = a + '>' + b;
    if (edgeSet[k]) { dupCount++; return; }
    edgeSet[k] = true; edges.push([a, b]);
  });

  // 未回答：調査を受けていない児童。指名のデータが無いので、相互の有無が分からない。
  // 未回答と書かれていても指名の行がある児童は、回答したとみなす（食い違いとして知らせる）
  const hasOut = {}; edges.forEach(([a]) => hasOut[a] = true);
  const marked = (termObj.nonresp || []).filter(n => setP[n]);
  const nonrespIgnored = marked.filter(n => hasOut[n] || (answered && answered[n]));
  const nonresp = marked.filter(n => nonrespIgnored.indexOf(n) === -1);
  const isNon = {}; nonresp.forEach(n => isNon[n] = true);
  const ans = answered || hasOut;
  const noInput = present.filter(n => !isNon[n] && !ans[n] && !hasOut[n]);

  const inDeg = {}, outDeg = {}, mutual = {}, toNon = {};
  present.forEach(n => { inDeg[n] = 0; outDeg[n] = 0; mutual[n] = 0; toNon[n] = 0; });
  edges.forEach(([a, b]) => { outDeg[a]++; inDeg[b]++; if (isNon[b]) toNon[a]++; });
  for (let i = 0; i < present.length; i++)
    for (let j = i + 1; j < present.length; j++) {
      const a = present[i], b = present[j];
      if (edgeSet[a + '>' + b] && edgeSet[b + '>' + a]) { mutual[a]++; mutual[b]++; }
    }

  // 被指名率の分母＝その児童を挙げることができた人数（自分以外の回答者）
  const N = present.length, R = N - nonresp.length;
  const rows = present.map(n => {
    const denom = Math.max(1, R - (isNon[n] ? 0 : 1));
    return {
      n, in: inDeg[n],
      out: isNon[n] ? null : outDeg[n],
      mutual: isNon[n] ? null : mutual[n],
      rate: inDeg[n] / denom, isolate: inDeg[n] === 0,
      nonresp: !!isNon[n], toNonresp: toNon[n],
    };
  });
  return { present, edges, edgeSet, rows, N, R, nonresp, nonrespSet: isNon, nonrespIgnored, noInput, dupCount };
}

// 状態の語（順位の「状態」列）
function statusOf_(r) {
  if (r.isolate && r.nonresp) return '被指名ゼロ・未回答';
  if (r.isolate) return '被指名ゼロ';
  if (r.nonresp) return '未回答（相互は不明）';
  if (r.mutual === 0 && r.toNonresp > 0) return '相互ゼロ（未回答者を指名）';
  if (r.mutual === 0) return '相互ゼロ';
  return '相互あり';
}

// 有向辺リスト（相互は a<b で1本、一方向はそのまま）。
// 一方向のうち、相手が未回答のものは unknown（相互かどうか分からない）
function edgeListOf_(m) {
  const es = m.edgeSet, P = m.present, non = m.nonrespSet || {}, edges = [];
  for (let i = 0; i < P.length; i++)
    for (let j = 0; j < P.length; j++) {
      const a = P[i], b = P[j];
      if (a === b || !es[a + '>' + b]) continue;
      if (es[b + '>' + a]) { if (a < b) edges.push({ a, b, mutual: true }); }
      else edges.push(non[b] ? { a, b, mutual: false, unknown: true } : { a, b, mutual: false });
    }
  return edges;
}

// 相互ペアの正準キー集合（"a-b", a<b）
function mutualPairKeys_(m) {
  const s = {};
  edgeListOf_(m).forEach(e => { if (e.mutual) s[e.a + '-' + e.b] = true; });
  return s;
}

// 2学期の相互関係の増減。どちらかの学期で片方が未回答のペアは、増えたか消えたか判定できないので分ける
function compareMutual_(prevM, lastM) {
  const mp = mutualPairKeys_(prevM), ml = mutualPairKeys_(lastM);
  const unk = (k) => {
    const ab = k.split('-').map(Number);
    return ab.some(n => (prevM.nonrespSet || {})[n] || (lastM.nonrespSet || {})[n]);
  };
  const gained = [], lost = [], unknown = [];
  Object.keys(ml).forEach(k => { if (!mp[k]) (unk(k) ? unknown : gained).push(k); });
  Object.keys(mp).forEach(k => { if (!ml[k]) (unk(k) ? unknown : lost).push(k); });
  return { gained, lost, unknown };
}

// 極大クリークの列挙（Bron-Kerbosch・ピボットあり）
function findMaximalCliques_(nodes, adj, minSize) {
  const out = [];
  function bk(R, P, X) {
    if (P.length === 0 && X.length === 0) {
      if (R.length >= minSize) out.push(R.slice().sort((a, b) => a - b));
      return;
    }
    // ピボット：P∪X のうち P との隣接が最多の頂点
    const PX = P.concat(X);
    let pivot = PX[0], best = -1;
    PX.forEach(u => {
      let c = 0; P.forEach(v => { if (adj[u] && adj[u][v]) c++; });
      if (c > best) { best = c; pivot = u; }
    });
    const cand = P.filter(v => !(adj[pivot] && adj[pivot][v]));
    let Pc = P.slice(), Xc = X.slice();
    cand.forEach(v => {
      const nv = adj[v] || {};
      bk(R.concat([v]), Pc.filter(w => nv[w]), Xc.filter(w => nv[w]));
      Pc = Pc.filter(w => w !== v);
      Xc = Xc.concat([v]);
    });
  }
  bk([], nodes.slice(), []);
  return out;
}

// クリーク分析：相互辺のみで構成される極大クリーク（3名以上・全ペアが相互）。
// クリークは重複しうる（同一児童が複数に属する＝結節点）。
// クリークを成さない相互関係も情報を落とさず分類する：
//   pairs   … 互いが唯一の相互相手である2名
//   chained … 相互はあるがクリークにもペアにも入らない（鎖状）
// 未回答の児童は相互を持たない（分からない）ので、どこにも入らない。
function analyzeCliques_(m, edges) {
  const P = m.present;
  const adj = {}; P.forEach(n => adj[n] = {});
  edges.forEach(e => { if (e.mutual) { adj[e.a][e.b] = true; adj[e.b][e.a] = true; } });

  // 極大クリーク（3名以上）。大きい順→先頭番号順にID付与
  const raw = findMaximalCliques_(P, adj, 3)
    .sort((a, b) => b.length - a.length || a[0] - b[0]);
  const mutualByN = {}; m.rows.forEach(r => mutualByN[r.n] = r.mutual);

  // 児童 → 所属クリークIDの配列
  const idsOf = {}; P.forEach(n => idsOf[n] = []);
  // 中心となるメンバーは定義しない：クリークは全ペアが相互なので内部では全員が等価。
  // 集団外への繋がりは multi（複数所属）と bridges（グループ間の一方向）で別途表す。
  const cliques = raw.map((members, i) => {
    const id = i + 1;
    members.forEach(n => idsOf[n].push(id));
    return { id, members, size: members.length };
  });

  const belongs = (n) => idsOf[n].length > 0;
  const sharesClique = (a, b) => idsOf[a].some(id => idsOf[b].indexOf(id) >= 0);

  // 結節点：複数のクリークに所属する児童
  const multi = P.filter(n => idsOf[n].length >= 2)
    .map(n => ({ n, cliques: idsOf[n].slice() }));

  // 2名ペア：どちらもクリークに属さず、互いが唯一の相互相手
  const pairs = [];
  edges.forEach(e => {
    if (!e.mutual) return;
    if (belongs(e.a) || belongs(e.b)) return;
    if (mutualByN[e.a] === 1 && mutualByN[e.b] === 1) pairs.push({ members: [e.a, e.b] });
  });
  const inPair = {}; pairs.forEach(p => { inPair[p.members[0]] = true; inPair[p.members[1]] = true; });

  // 相互はあるがクリークにもペアにも入らない（鎖状）
  const chained = P.filter(n => !belongs(n) && !inPair[n] && mutualByN[n] > 0);

  // 橋渡し：双方がクリークに属し、かつ共有クリークが無い者どうしの一方向指名。
  // 主クリークでの比較は、重複所属時に「同じクリークにいるのに橋渡し」と誤判定するため使わない。
  const bridges = [];
  edges.forEach(e => {
    if (e.mutual) return;
    if (belongs(e.a) && belongs(e.b) && !sharesClique(e.a, e.b)) bridges.push({ a: e.a, b: e.b });
  });

  return { cliques, pairs, multi, chained, bridges, idsOf };
}

// 指名シートの A〜C 列（見出しを除く行）から、ある学期のある児童の行を差し替えた新しい行を返す。
//   status 'named'  : list の各番号を1行ずつ（番号順）
//   status 'none'   : 回答したが誰も書いていない → C列が空の1行
//   status 'absent' : 欠席（未回答）→ 行を作らない（未回答番号は setNonresp_ で設定へ）
//   status 'clear'  : 未入力に戻す → 行を作らない
// 差し替えた行は、元の行のあった位置（無ければその学期の最後の行の後、学期の行も無ければ末尾）に置く。
// ほかの行は、値も順番も変えない。
function replaceNominatorRows_(vals, term, a, status, list) {
  const t = String(term).trim();
  const isTarget = (r) => String(r[0]).trim() === t && parseInt(r[1], 10) === a;
  let at = -1, lastOfTerm = -1;
  const kept = [];
  vals.forEach(r => {
    if (isTarget(r)) { if (at < 0) at = kept.length; return; }
    kept.push(r);
    if (String(r[0]).trim() === t) lastOfTerm = kept.length;
  });
  // 末尾の空行は詰める（書き戻す範囲を最小にする）
  while (kept.length && kept[kept.length - 1].every(c => String(c).trim() === '')) kept.pop();
  if (at < 0) at = lastOfTerm >= 0 ? lastOfTerm : kept.length;
  if (at > kept.length) at = kept.length;

  let add = [];
  if (status === 'named') {
    const uniq = {};
    (list || []).map(x => parseInt(x, 10)).filter(b => b > 0 && b !== a)
      .forEach(b => uniq[b] = true);
    add = Object.keys(uniq).map(Number).sort((x, y) => x - y).map(b => [term, a, b]);
  } else if (status === 'none') {
    add = [[term, a, '']];
  }
  return kept.slice(0, at).concat(add, kept.slice(at));
}

// 未回答番号の一覧に a を入れる／外す（番号順）
function setNonresp_(cur, a, on) {
  const s = {}; (cur || []).forEach(n => s[n] = true);
  if (on) s[a] = true; else delete s[a];
  return Object.keys(s).map(Number).sort((x, y) => x - y);
}

/* ========== 匿名ラベル（分析用） ==========
 * 出席番号 → 2文字ラベルのランダム置換。氏名と出席番号を伏せてデータを外部提示するために使う。
 * ・I と O は 1・0 との誤読を避けるため使わない（24文字＝576通り）
 * ・連番風（AA・AB・AC…）にはしない。図上で隣接番号だと誤読させないため
 * ・名簿に保存するので学期をまたいで不変。私（分析側）の指摘を児童に戻せる
 */
const ANON_ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // I, O を除外

function generateAnonLabels() {
  const ui = SpreadsheetApp.getUi();
  let r = anonCore_('all', false);
  if (r.confirm) {
    const res = ui.alert('匿名ラベルの再生成',
      r.confirm + '名分の匿名ラベルが既にあります。\n再生成すると対応が変わり、'
      + '過去に出力したスクリーンショットとの突合ができなくなります。続けますか？',
      ui.ButtonSet.YES_NO);
    if (res !== ui.Button.YES) return;
    r = anonCore_('all', true);
  }
  if (r.error) { ui.alert(r.error); return; }
  ss_().setActiveSheet(ss_().getSheetByName(SHEET_ROSTER));
  ui.alert('匿名ラベルを生成しました（' + r.done + '名）。\n\n'
    + '・関係図の「分析用」を押すと匿名化テキストが出力されます。\n'
    + '・名簿のH〜J列に「ラベル順の逆引き表」を置きました。\n'
    + '　分析結果のラベルから児童を引くのに使えます。');
}

// ウェブアプリから：ラベルの無い児童にだけ付ける（付いているラベルは変えないので、確かめは要らない）
function apiAnonLabels() {
  checkUser_();
  const r = anonCore_('missing', false);
  if (r.error) throw new Error(r.error);
  return appData_();
}

// mode：'all'＝氏名のある全員に付け直す（既にあれば force の時だけ）／'missing'＝空の児童にだけ、使っていない記号を付ける
// 返す値：{ done:付けた人数 } ／ { confirm:既にある人数 } ／ { error:理由 }
function anonCore_(mode, force) {
  const sh = ss_().getSheetByName(SHEET_ROSTER);
  if (!sh) return { error: '「名簿」シートがありません。初期シートを作成してください。' };

  const last = sh.getLastRow();
  if (last < 2) return { error: '「名簿」に児童が登録されていません。' };

  // ヘッダが3列のままなら4列目を追加
  if (String(sh.getRange(1, 4).getValue()).trim() === '') {
    sh.getRange(1, 4).setValue('匿名ラベル（分析用）')
      .setFontWeight('bold').setBackground(CLR.head).setFontColor(CLR.headTx);
    sh.setColumnWidth(4, 150);
  }

  const rows = sh.getRange(2, 1, last - 1, 4).getValues();
  const targets = [];   // 氏名のある行のみ
  rows.forEach((r, i) => {
    if (parseInt(r[0], 10) > 0 && String(r[1] || '').trim()) targets.push(i);
  });
  if (!targets.length) return { error: '氏名の入った行がありません。' };

  const has = i => String(rows[i][3] || '').trim() !== '';
  const already = targets.filter(has).length;
  if (mode === 'all' && already && !force) return { confirm: already };
  const used = {};
  if (mode === 'missing') targets.filter(has).forEach(i => { used[String(rows[i][3]).trim()] = true; });
  const todo = mode === 'missing' ? targets.filter(i => !has(i)) : targets;

  // 2文字コードのプールを作り、Fisher-Yates で並べ替えて先頭から配る
  const pool = [];
  for (let i = 0; i < ANON_ALPHA.length; i++) {
    for (let j = 0; j < ANON_ALPHA.length; j++) pool.push(ANON_ALPHA[i] + ANON_ALPHA[j]);
  }
  for (let i = pool.length - 1; i > 0; i--) {
    const k = Math.floor(Math.random() * (i + 1));
    const t = pool[i]; pool[i] = pool[k]; pool[k] = t;
  }
  const free = pool.filter(c => !used[c]);
  if (todo.length > free.length) return { error: '人数が多すぎます（上限 ' + pool.length + '名）。' };

  const out = rows.map(r => [r[3]]);            // 既存値を保持（氏名なし行はそのまま）
  todo.forEach((rowIdx, k) => { out[rowIdx] = [free[k]]; });
  if (todo.length) sh.getRange(2, 4, out.length, 1).setValues(out);
  ROSTER_CACHE_ = null;

  applyLookupFormula_();   // ラベル順の逆引き表を用意する
  return { done: todo.length };
}

/* 名簿の右側に「ラベル順の逆引き表」を数式で置く。
   私（分析側）がラベルで指摘した児童を、担任が即座に引けるようにするため。 */
function applyLookupFormula_() {
  const sh = ss_().getSheetByName(SHEET_ROSTER);
  if (!sh) return;
  sh.getRange('H1:J1').setValues([['ラベル', '出席番号', '氏名']])
    .setFontWeight('bold').setBackground(CLR.head).setFontColor(CLR.headTx);
  sh.getRange('H2').setFormula(
    '=IFERROR(SORT(FILTER({D2:D,A2:A,B2:B},D2:D<>""),1,TRUE),"")');
  sh.setColumnWidth(8, 90); sh.setColumnWidth(9, 90); sh.setColumnWidth(10, 160);
  sh.getRange('H1').setNote('分析結果のラベルから児童を引くための表。自動更新される。');
}

/* ========== 出力層 ========== */
function getOrCreateSheet_(name) {
  const ss = ss_();
  let sh = ss.getSheetByName(name) || ss.insertSheet(name);
  sh.clear();
  sh.getCharts().forEach(c => sh.removeChart(c));
  return sh;
}

// 単一学期の指標を読み込む（buildChangeは全学期を1回読みするため使わない）
function loadMetrics_(term) {
  const t = findTerm_(readConfig_(), term);
  const nom = readNominations_();
  const m = computeMetrics_(t, nom.edges[t.name] || [], nom.answered[t.name] || {});
  if (m.N === 0) throw new Error('在籍者が0です。設定の最大番号・除外番号を確認してください。');
  return { t, m };
}

// データの食い違い・欠けの知らせ（一覧。操作パネルの結果の文と、アプリの画面に出す）
function dataWarningList_(m, roster) {
  const w = [];
  if (m.dupCount) w.push('同じ指名の行が ' + m.dupCount + ' 件重なっていたので1回に数えた');
  if (m.nonrespIgnored.length)
    w.push('未回答番号に書かれているが指名の行がある：' + labelList_(roster, m.nonrespIgnored) + '（回答したとして数えた）');
  if (m.noInput.length)
    w.push('指名の行が無い：' + labelList_(roster, m.noInput) + '（欠席なら入力画面の「欠席」か、設定の未回答番号へ）');
  return w;
}
function dataWarnings_(m, roster) {
  const w = dataWarningList_(m, roster);
  return w.length ? '\n⚠ ' + w.join('\n⚠ ') : '';
}

// 順位の行（被指名率の高い順）
function rankingRows_(m, roster) {
  return m.rows.slice().sort((a, b) => b.rate - a.rate || b.in - a.in || a.n - b.n).map(r => ({
    n: r.n, name: nameOf_(roster, r.n), in: r.in, rate: r.rate,
    mutual: r.mutual, out: r.out, status: statusOf_(r), isolate: r.isolate, nonresp: r.nonresp,
  }));
}

// ① 順位
function buildRanking(term) {
  const { m } = loadMetrics_(term);
  const roster = readRoster_();

  const name = sanitizeSheetName_('順位_' + term);
  const sh = getOrCreateSheet_(name);
  const header = ['番号', '氏名', '被指名', '被指名率', '相互', '指名', '状態'];
  const rows = rankingRows_(m, roster);
  const data = rows.map(r => [
    r.n, r.name, r.in, r.rate,
    r.nonresp ? '不明' : r.mutual, r.nonresp ? '未回答' : r.out,
    r.status,
  ]);
  sh.getRange(1, 1, 1, header.length).setValues([header])
    .setFontWeight('bold').setBackground(CLR.head).setFontColor(CLR.headTx);
  sh.getRange(2, 1, data.length, header.length).setValues(data);
  sh.getRange(2, 4, data.length, 1).setNumberFormat('0%'); // 被指名率
  const bg = rows.map(r => Array(header.length).fill(r.isolate ? CLR.isolate : (r.nonresp ? CLR.nonresp : null)));
  sh.getRange(2, 1, data.length, header.length).setBackgrounds(bg);
  sh.setFrozenRows(1);
  sh.autoResizeColumns(1, header.length);
  let note = data.length + 3;
  sh.getRange(note, 1).setValue('被指名率＝被指名数 ÷ 自分以外の回答者数（未回答がいなければ 在籍−1）。学期比較はこの列で。'
    + (m.nonresp.length ? '　灰色の行＝未回答（調査を受けていないので、指名と相互は分からない）。' : ''))
    .setFontColor(CLR.warn);

  const iso = rows.filter(r => r.isolate).map(r => r.n);
  ss_().setActiveSheet(sh);
  return name + ' を更新。被指名ゼロ：' + labelList_(roster, iso)
    + (m.nonresp.length ? '\n未回答：' + labelList_(roster, m.nonresp) : '')
    + '（被指名率＝級友の何割が挙げたか。学期比較はこの列で）'
    + dataWarnings_(m, roster);
}

// ② 関係行列
function buildMatrix(term) {
  const { m } = loadMetrics_(term);
  const roster = readRoster_();

  const P = m.present, es = m.edgeSet, non = m.nonrespSet;
  const has = (a, b) => !!es[a + '>' + b];
  const mut = (a, b) => has(a, b) && has(b, a);
  const inZero = {}; m.rows.forEach(r => { if (r.isolate) inZero[r.n] = true; });

  const name = sanitizeSheetName_('行列_' + term);
  const sh = getOrCreateSheet_(name);
  const size = P.length + 1;
  const grid = [], bgs = [], fonts = [];

  const h = ['↓指名 / 被指名→'], hb = [CLR.head], hf = [CLR.headTx];
  P.forEach(c => { h.push(c); hb.push(inZero[c] ? CLR.isolate : CLR.head); hf.push(inZero[c] ? CLR.warn : CLR.headTx); });
  grid.push(h); bgs.push(hb); fonts.push(hf);

  P.forEach(r => {
    const row = [labelOf_(roster, r) + (non[r] ? '（未回答）' : '')], b = [CLR.head], f = [CLR.headTx];
    P.forEach(c => {
      if (r === c) { row.push(''); b.push(CLR.diag); f.push('#000000'); }
      else if (non[r]) { row.push('－'); b.push(CLR.nonresp); f.push(CLR.sub); }
      else if (mut(r, c)) { row.push('●'); b.push(CLR.mutual); f.push('#FFFFFF'); }
      else if (has(r, c) && non[c]) { row.push('△'); b.push(CLR.oneway); f.push(CLR.mutual); }
      else if (has(r, c)) { row.push('○'); b.push(CLR.oneway); f.push(CLR.mutual); }
      else { row.push(''); b.push(null); f.push('#000000'); }
    });
    grid.push(row); bgs.push(b); fonts.push(f);
  });

  sh.getRange(1, 1, size, size).setValues(grid).setBackgrounds(bgs).setFontColors(fonts)
    .setHorizontalAlignment('center').setFontFamily('monospace');
  sh.getRange(1, 1, 1, size).setFontWeight('bold');
  sh.getRange(1, 1, size, 1).setFontWeight('bold');
  sh.setColumnWidths(1, size, 32);
  sh.setColumnWidth(1, 200);
  sh.setFrozenRows(1); sh.setFrozenColumns(1);
  sh.getRange(size + 2, 1).setValue('● 相互指名　　○ 一方向指名　　△ 指名したが相手が未回答（相互か不明）　　－ 未回答の児童の行　　橙の列見出し＝被指名ゼロ')
    .setFontColor(CLR.warn);

  // 列番号は幅の都合で数字のまま。対応表を下に置く
  if (Object.keys(roster).length) {
    let lr = size + 4;
    sh.getRange(lr, 1).setValue('列番号の対応').setFontWeight('bold').setFontColor(CLR.head); lr++;
    const pairs = P.map(n => [n, nameOf_(roster, n)]);
    sh.getRange(lr, 1, pairs.length, 2).setValues(pairs).setHorizontalAlignment('left');
  }

  ss_().setActiveSheet(sh);
  return name + ' を更新（●相互／○一方向／△相手が未回答／空列＝被指名ゼロ）' + dataWarnings_(m, roster);
}

// ③ 推移：計算（シートとアプリの両方がこれを使う）
function changeData_(terms, nom, roster) {
  if (terms.length < 2) return null;
  const per = terms.map(t => ({ t, m: computeMetrics_(t, nom.edges[t.name] || [], nom.answered[t.name] || {}) }));
  const numSet = {}; per.forEach(p => p.m.present.forEach(n => numSet[n] = true));
  const allNums = Object.keys(numSet).map(Number).sort((a, b) => a - b);
  const rowOf = (p, n) => p.m.rows.filter(x => x.n === n)[0] || null;
  const rateOf = (p, n) => { const r = rowOf(p, n); return r ? r.rate : null; };
  const isoOf = (p, n) => { const r = rowOf(p, n); return r ? r.isolate : false; };
  const inTerm = (p, n) => p.m.present.indexOf(n) >= 0;

  // 平均は回答者1人あたり（未回答の児童を分母に入れると平均が下がって見える）
  const totals = per.map(p => ({ name: p.t.name, R: p.m.R, N: p.m.N, total: p.m.edges.length,
    mean: p.m.R ? +(p.m.edges.length / p.m.R).toFixed(1) : 0 }));
  const means = per.map(p => (p.m.R ? p.m.edges.length / p.m.R : 0));
  const vmax = Math.max.apply(null, means), vmin = Math.min.apply(null, means);

  const last = per[per.length - 1], prev = per[per.length - 2];
  const newlyIso = allNums.filter(n => inTerm(last, n) && inTerm(prev, n) && isoOf(last, n) && !isoOf(prev, n));
  const recovered = allNums.filter(n => inTerm(last, n) && inTerm(prev, n) && !isoOf(last, n) && isoOf(prev, n));
  const persistIso = allNums.filter(n => per.every(p => inTerm(p, n) && isoOf(p, n)));
  const pairLabel = (k) => { const ab = k.split('-'); return labelOf_(roster, +ab[0]) + ' ↔ ' + labelOf_(roster, +ab[1]); };
  const cmp = compareMutual_(prev.m, last.m);

  // 注目児童（被指名ゼロになった＋回復＋被指名ゼロが続く）、無ければ変動上位
  let watch = [];
  [newlyIso, recovered, persistIso].forEach(a => a.forEach(n => { if (watch.indexOf(n) < 0) watch.push(n); }));
  if (watch.length === 0) {
    watch = allNums.map(n => {
      const a = rateOf(prev, n), b = rateOf(last, n);
      return { n, d: (a != null && b != null) ? Math.abs(b - a) : 0 };
    }).filter(x => x.d > 0).sort((x, y) => y.d - x.d).slice(0, 6).map(x => x.n);
  }

  return {
    terms: terms.map(t => t.name), prevName: prev.t.name, lastName: last.t.name,
    totals, meanWarn: vmin > 0 && vmax / vmin >= 1.3,
    rates: allNums.map(n => ({ n, name: nameOf_(roster, n), vals: per.map(p => rateOf(p, n)) })),
    newlyIso, recovered, persistIso,
    gained: cmp.gained.map(pairLabel), lost: cmp.lost.map(pairLabel), unknown: cmp.unknown.map(pairLabel),
    nonresp: per.filter(p => p.m.nonresp.length).map(p => ({ name: p.t.name, nums: p.m.nonresp })),
    watch: watch.slice(0, 8),
    warnings: dataWarningList_(last.m, roster),
  };
}

// ③ 推移：シートに書く
function buildChange() {
  const terms = readConfig_();
  if (terms.length < 2) throw new Error('推移には「設定」に2学期以上が必要です。');
  const roster = readRoster_();
  const c = changeData_(terms, readNominations_(), roster);

  const sh = getOrCreateSheet_('推移');
  let row = 1;

  sh.getRange(row, 1).setValue('■ 指名の総数（自由選択法：総量がぶれると被指名率の変化に指名の仕方が混入）')
    .setFontWeight('bold').setFontColor(CLR.head); row++;
  sh.getRange(row, 1, 1, 4).setValues([['学期', '回答者数', '総指名数', '平均指名数']])
    .setFontWeight('bold').setBackground(CLR.head).setFontColor(CLR.headTx); row++;
  c.totals.forEach(x => { sh.getRange(row, 1, 1, 4).setValues([[x.name, x.R + '／' + x.N, x.total, x.mean]]); row++; });
  if (c.meanWarn) {
    sh.getRange(row, 1).setValue('⚠ 平均指名数が学期間で3割以上ぶれています。個々の推移は割り引いて読むこと。')
      .setFontColor(CLR.warn); row++;
  }
  row++;

  sh.getRange(row, 1).setValue('■ 被指名率の推移（％）').setFontWeight('bold').setFontColor(CLR.head); row++;
  const tblTop = row;
  const head = ['番号', '氏名'].concat(c.terms);
  sh.getRange(row, 1, 1, head.length).setValues([head])
    .setFontWeight('bold').setBackground(CLR.head).setFontColor(CLR.headTx); row++;
  const pct = (v) => (v == null ? '' : +(v * 100).toFixed(1));
  const rateRows = c.rates.map(r => [r.n, r.name].concat(r.vals.map(pct)));
  sh.getRange(row, 1, rateRows.length, head.length).setValues(rateRows);
  const tblBottom = row + rateRows.length - 1;
  row = tblBottom + 2;

  const blockN = (label, arr, clr) => { sh.getRange(row, 1).setValue(label + '：' + labelList_(roster, arr)).setFontColor(clr); row++; };
  const blockS = (label, arr, clr) => { sh.getRange(row, 1).setValue(label + '：' + (arr.length ? arr.join('、') : 'なし')).setFontColor(clr); row++; };
  sh.getRange(row, 1).setValue('■ 直近2学期の変化（' + c.prevName + '→' + c.lastName + '）')
    .setFontWeight('bold').setFontColor(CLR.head); row++;
  blockN('被指名ゼロになった', c.newlyIso, CLR.warn);
  blockN('被指名ゼロから抜けた', c.recovered, CLR.mutual);
  blockN('全学期で被指名ゼロ', c.persistIso, CLR.warn);
  blockS('新しく生まれた相互関係', c.gained, CLR.mutual);
  blockS('消えた相互関係', c.lost, CLR.warn);
  if (c.unknown.length) blockS('判定できない（どちらかの学期で片方が未回答）', c.unknown, CLR.sub);
  if (c.nonresp.length) blockS('未回答', c.nonresp.map(x => x.name + '：' + labelList_(roster, x.nums)), CLR.sub);

  if (c.watch.length) {
    const cTop = tblTop, cLeft = head.length + 2;
    const chartHead = ['学期'].concat(c.watch.map(n => labelOf_(roster, n)));
    sh.getRange(cTop, cLeft, 1, chartHead.length).setValues([chartHead]).setFontWeight('bold');
    const byN = {}; c.rates.forEach(r => byN[r.n] = r.vals);
    const chartData = c.terms.map((t, ti) => [t].concat(c.watch.map(n => { const v = byN[n][ti]; return v == null ? null : pct(v); })));
    sh.getRange(cTop + 1, cLeft, chartData.length, chartHead.length).setValues(chartData);
    const chart = sh.newChart().setChartType(Charts.ChartType.LINE)
      .addRange(sh.getRange(cTop, cLeft, chartData.length + 1, chartHead.length))
      .setNumHeaders(1)
      .setPosition(tblBottom + 4, head.length + 2, 0, 0)
      .setOption('title', '注目児童の被指名率の推移（％）')
      .setOption('legend', { position: 'right' })
      .setOption('height', 320).setOption('width', 480).build();
    sh.insertChart(chart);
  }

  sh.autoResizeColumns(1, head.length);
  ss_().setActiveSheet(sh);
  return '推移 を更新（被指名ゼロになった：' + labelList_(roster, c.newlyIso) + '）'
    + (c.warnings.length ? '\n⚠ ' + c.warnings.join('\n⚠ ') : '');
}

// ④ 関係図（ソシオグラム／モーダル）
function sociogramPayload_(term, m, roster) {
  const edges = edgeListOf_(m);
  const { cliques, pairs, multi, chained, bridges, idsOf } = analyzeCliques_(m, edges);
  const nodes = m.rows.map(r => ({
    n: r.n, in: r.in, out: r.out, mutual: r.mutual, isolate: r.isolate,
    nonresp: r.nonresp, rate: r.rate,
    cliques: idsOf[r.n] || [],
    name: nameOf_(roster, r.n), short: shortOf_(roster, r.n), anon: anonOf_(roster, r.n),
    sex: roster[r.n] ? (roster[r.n].sex || '') : '',
  }));

  return { ver: SOCIO_VER, term, R: m.R, nodes, edges, cliques, pairs, multi, chained, bridges };
}

function showSociogram(term) {
  const { m } = loadMetrics_(term);
  const roster = readRoster_();
  const tpl = HtmlService.createTemplate(htmlSrc_('Sociogram'));
  tpl.payload = jsonForHtml_(sociogramPayload_(term, m, roster));
  const html = tpl.evaluate().setWidth(920).setHeight(680);
  SpreadsheetApp.getUi().showModalDialog(html, '関係図 — ' + term);
  return '関係図を表示：' + term + dataWarnings_(m, roster);
}

/* ========== 入力（先生用の入力画面） ========== */
// 入力画面に渡す材料。kids は在籍（除外番号を除く）の番号順
function entryPayload_(term) {
  const payload = entryPayloadFrom_(findTerm_(readConfig_(), term), readNominations_(), readRoster_());
  if (!payload.kids.length) throw new Error('在籍者が0です。設定の最大番号・除外番号を確認してください。');
  return payload;
}

function entryPayloadFrom_(t, nom, roster) {
  const kids = [];
  for (let n = 1; n <= t.maxNum; n++) {
    if (t.absent.indexOf(n) >= 0) continue;
    kids.push({ n, name: nameOf_(roster, n) });
  }
  const rows = {};
  (nom.edges[t.name] || []).forEach(([a, b]) => {
    const l = (rows[a] = rows[a] || []);
    if (l.indexOf(b) < 0) l.push(b);
  });
  Object.keys(rows).forEach(a => rows[a].sort((x, y) => x - y));
  return { ver: SOCIO_VER, term: t.name, kids, rows, answered: nom.answered[t.name] || {}, nonresp: t.nonresp };
}

function showEntry(term) {
  const tpl = HtmlService.createTemplate(htmlSrc_('Entry'));
  tpl.payload = jsonForHtml_(entryPayload_(term));
  const html = tpl.evaluate().setWidth(1100).setHeight(600);
  SpreadsheetApp.getUi().showModalDialog(html, '指名を入力 — ' + term);
  return '入力画面を開きました：' + term;
}

// 入力画面から1人分を保存する。status は replaceNominatorRows_ を参照
function saveNomination(term, a, status, list) {
  a = parseInt(a, 10);
  if (['named', 'none', 'absent', 'clear'].indexOf(status) < 0) throw new Error('保存の種類が不正です：' + status);
  const t = findTerm_(readConfig_(), term);
  if (!(a >= 1 && a <= t.maxNum) || t.absent.indexOf(a) >= 0) throw new Error(a + '番はこの学期の在籍にいません。');
  if (status === 'named' && !(list || []).length) status = 'clear';

  checkUser_();
  // シートに紐づかないウェブアプリ（全員で1つ）では文書のロックが無い（null）。使う人ごとのロックで順に書く（書く先も使う人ごとのシート）
  const lock = LockService.getDocumentLock() || LockService.getUserLock();
  lock.waitLock(15000);
  try {
    const ss = ss_();
    const sh = ss.getSheetByName(SHEET_EDGE);
    if (!sh) throw new Error('「指名」シートがありません。メニューから初期シートを作成してください。');
    const lastRow = sh.getLastRow();
    const vals = lastRow >= 2 ? sh.getRange(2, 1, lastRow - 1, 3).getValues() : [];
    const next = replaceNominatorRows_(vals, t.name, a, status, list);
    if (next.length) sh.getRange(2, 1, next.length, 3).setValues(next);
    if (vals.length > next.length) sh.getRange(2 + next.length, 1, vals.length - next.length, 3).clearContent();

    const conf = ss.getSheetByName(SHEET_CONF);
    const cur = parseNums_(conf.getRange(t.row, 4).getValue());
    const want = setNonresp_(cur, a, status === 'absent');
    const nonrespChanged = want.join(',') !== cur.join(',');
    // 見出しと説明は、それを使う行を書く時だけ確かめる（毎回の保存で2回の読み出しを省く）
    if (nonrespChanged || status === 'none') ensureHeaders_();
    if (nonrespChanged) conf.getRange(t.row, 4).setValue(want.join(', '));
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  return { a, status };
}

/* ========== ウェブアプリ（開けるのは本人だけ。全学期の結果を1回で渡す） ========== */
// 使う人のシートがまだ無い時・開けない時（NO_SHEET）は、最初の画面（シートを作る／URLで選ぶ）を出す。
// ?setup=1 で開くと、シートがあっても最初の画面を出す（年度替わりに新しいシートへ替える時）
function doGet(e) {
  const tpl = HtmlService.createTemplate(htmlSrc_('App'));
  const wantSetup = !!(e && e.parameter && e.parameter.setup === '1');
  let data;
  try { checkUser_(); data = appData_(); if (wantSetup) data.setup = true; }
  catch (err) { data = errorData_(err); }
  tpl.payload = jsonForHtml_(data);
  return tpl.evaluate().setTitle('ソシオメトリ分析')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

// 画面の部品（SocioView・EntryView）をテンプレートに差し込む
function include_(name) {
  return htmlSrc_(name);
}

// 画面の HTML。dist/Code.gs（1ファイルで貼る形）は末尾の HTML_ に全画面を持つ。
// src を個別に貼った時は、同じ名前の HTML ファイルから読む
function htmlSrc_(name) {
  if (typeof HTML_ !== 'undefined' && HTML_[name] != null) return HTML_[name];
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

function errorData_(err) {
  const msg = err && err.message ? err.message : String(err);
  if (msg.indexOf(NO_SHEET) === 0) return { ver: SOCIO_VER, setup: true, note: msg.replace(NO_SHEET + '：', '') };
  return { ver: SOCIO_VER, error: msg };
}

function apiLoad() { checkUser_(); return appData_(); }

// 最初の画面：新しいスプレッドシートを自分のドライブに作り、使う人のシートとして覚える
function apiCreateSheet() {
  checkUser_();
  const now = new Date();
  const ss = SpreadsheetApp.create('ソシオメトリ分析（' + fiscalYear_(now) + '年度）');
  const first = ss.getSheets()[0];
  setupCore_(ss, { noTerms: true });
  if (first && ss.getSheets().length > 1 && first.getLastRow() === 0) ss.deleteSheet(first);
  return useSheet_(ss);
}

// 最初の画面：今あるスプレッドシート（URL か ID）を使う。足りないシートは足す（データは消さない）
function apiUseSheet(urlOrId) {
  checkUser_();
  const m = /\/d\/([A-Za-z0-9_-]{20,})/.exec(String(urlOrId || '')) || /^\s*([A-Za-z0-9_-]{20,})\s*$/.exec(String(urlOrId || ''));
  if (!m) throw new Error('スプレッドシートの URL を貼ってください（https://docs.google.com/spreadsheets/d/… の形）。');
  let ss;
  try { ss = SpreadsheetApp.openById(m[1]); }
  catch (e) { throw new Error('そのスプレッドシートを開けません。自分が編集できるファイルか確かめてください。'); }
  if (!ss.getSheetByName(SHEET_CONF) || !ss.getSheetByName(SHEET_EDGE) || !ss.getSheetByName(SHEET_ROSTER)) setupCore_(ss);
  return useSheet_(ss);
}

function fiscalYear_(d) { return d.getFullYear() - (d.getMonth() < 3 ? 1 : 0); }   // 年度は4月始まり

/* 名簿を貼る：校務の名簿からコピーした文を読む。1行1人。
   「番号<区切り>氏名」なら番号を使い、氏名だけなら上から1番・2番…。見出しの行（番号・氏名）は飛ばす。
   Excel・スプレッドシートからの貼り付け（タブ区切りで、ふりがな等の列が続く）では、番号の次の最初の文字の列を氏名にする */
function parseRosterText_(text) {
  const lines = String(text || '').split(/\r?\n/).map(l => l.replace(/\u3000+$/, '').trim()).filter(l => l);
  const rows = [], seen = {};
  let seq = 0;
  for (const line of lines) {
    let cells = line.split('\t').map(c => c.trim()).filter(c => c !== '');
    if (cells.length === 1) {   // タブが無い：「12 佐藤 健太」「12. 佐藤健太」「佐藤 健太」
      const m = /^([0-9０-９]+)[\s.．、,，:：)）番]+(.+)$/.exec(cells[0]);
      cells = m ? [m[1], m[2]] : cells;
    }
    const num = /^[0-9０-９]+$/.test(cells[0]) ? parseInt(cells[0].replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)), 10) : null;
    const name = (num == null ? cells[0] : cells.slice(1).find(c => !/^[0-9０-９]+$/.test(c))) || '';
    if (/^(出席)?番号$|^No\.?$/i.test(cells[0]) || /^(氏名|名前|児童名|なまえ)$/.test(name)) continue;   // 見出し
    if (!name) continue;
    const n = num != null ? num : ++seq;
    if (num != null) seq = num;
    if (!(n >= 1 && n <= 60)) return { error: n + '番：番号は1〜60で書いてください。' };
    if (seen[n]) return { error: n + '番が2回あります（' + seen[n] + '・' + name + '）。' };
    seen[n] = name;
    rows.push({ n, name: name.replace(/\s+/g, ' ') });
  }
  if (!rows.length) return { error: '名前を読み取れませんでした。1行に1人ずつ貼ってください。' };
  rows.sort((a, b) => a.n - b.n);
  const max = rows[rows.length - 1].n, missing = [];
  for (let i = 1; i <= max; i++) if (!seen[i]) missing.push(i);
  return { rows, max, missing };
}

// 名簿を貼って保存し、選んだ学期の行（最大番号・除外番号＝貼った名簿に無い番号）を置く。
// 貼った名簿に無い児童の行は消さない（転出した児童も、前の学期の結果に名前が要る）。
// 同じ番号の表示名・匿名ラベル・性別（C〜E列）と転入・転出（K・L列）は残す
function apiSetRoster(text, term) {
  checkUser_();
  term = String(term || '').trim();
  if (!term) throw new Error('学期を選んでください。');
  const r = parseRosterText_(text);
  if (r.error) throw new Error(r.error);
  const ss = ss_();
  if (!ss.getSheetByName(SHEET_ROSTER) || !ss.getSheetByName(SHEET_CONF) || !ss.getSheetByName(SHEET_EDGE)) setupCore_(ss, { noTerms: true });
  const sh = ss.getSheetByName(SHEET_ROSTER);
  const old = readRosterRows_(sh);
  const by = {};
  old.forEach(x => { by[x.n] = x; });
  r.rows.forEach(x => { by[x.n] = Object.assign({}, by[x.n] || { c: '', d: '', e: '', tin: '', tout: '' }, { n: x.n, name: x.name }); });
  writeRosterRows_(sh, Object.keys(by).map(Number).sort((a, b) => a - b).map(n => by[n]), old.length);

  const conf = ss.getSheetByName(SHEET_CONF);
  upsertTermRow_(conf, term, r.max, r.missing.join(', '));   // 新しい回は暦の順の位置に入る
  applyTermValidation_();
  SpreadsheetApp.flush();
  return appData_();
}

/* ---------- 名簿の行（A〜E と K・L。H〜J は逆引き表の数式なので触れない） ---------- */
function readRosterRows_(sh) {
  const last = sh.getLastRow();
  if (last < 2) return [];
  const v = sh.getRange(2, 1, last - 1, ROSTER_OUT_COL).getValues();
  return v.filter(r => parseInt(r[0], 10) > 0).map(r => ({ n: parseInt(r[0], 10), name: String(r[1] || '').trim(), c: r[2], d: r[3], e: r[4],
    tin: String(r[ROSTER_IN_COL - 1] || '').trim(), tout: String(r[ROSTER_OUT_COL - 1] || '').trim() }));
}
function writeRosterRows_(sh, rows, oldCount) {
  if (rows.length) {
    sh.getRange(2, 1, rows.length, 5).setValues(rows.map(x => [x.n, x.name, x.c, x.d, x.e]));
    sh.getRange(2, ROSTER_IN_COL, rows.length, 2).setValues(rows.map(x => [x.tin, x.tout]));
  }
  if (oldCount > rows.length) {
    sh.getRange(2 + rows.length, 1, oldCount - rows.length, 5).clearContent();
    sh.getRange(2 + rows.length, ROSTER_IN_COL, oldCount - rows.length, 2).clearContent();
  }
  if (String(sh.getRange(1, ROSTER_IN_COL).getValue()).trim() === '') {
    sh.getRange(1, ROSTER_IN_COL, 1, 2).setValues([['転入（この学期から在籍）', '転出（この学期から外す）']])
      .setFontWeight('bold').setBackground(CLR.head).setFontColor(CLR.headTx);
  }
  ROSTER_CACHE_ = null;
}

/* ---------- 転入・転出 ----------
   転入：名簿のいちばん後ろの次の番号を付ける（番号は使い回さない。同じ番号が学期で別の児童を指すと、
   関係図の位置・推移・分析の「続いている相互」が別人どうしをつなぐため） */
function apiTransferIn(name, term) {
  checkUser_();
  name = String(name || '').trim().replace(/\s+/g, ' ');
  term = String(term || '').trim();
  if (!name) throw new Error('氏名を書いてください。');
  if (!term) throw new Error('学期を選んでください。');
  const sh = ss_().getSheetByName(SHEET_ROSTER);
  if (!sh) throw new Error('「名簿」シートがありません。');
  const rows = readRosterRows_(sh);
  const n = Math.max.apply(null, [0].concat(rows.map(x => x.n), readConfig_().map(t => t.maxNum))) + 1;
  if (n > 60) throw new Error('番号が60を超えます。');
  rows.push({ n, name, c: '', d: '', e: '', tin: term, tout: '' });
  writeRosterRows_(sh, rows, rows.length - 1);
  SpreadsheetApp.flush();
  return appData_();
}
function apiTransferOut(n, term) {
  checkUser_();
  n = parseInt(n, 10); term = String(term || '').trim();
  if (!term) throw new Error('学期を選んでください。');
  return setTransfer_(n, 'tout', term);
}
// 取り消す：転出は記録を消す。転入は名簿から消す（指名が入っている時は消さない）
function apiTransferUndo(n, kind) {
  checkUser_();
  n = parseInt(n, 10);
  if (kind === 'out') return setTransfer_(n, 'tout', '');
  const nom = readNominations_();
  const used = Object.keys(nom.edges).some(t => nom.edges[t].some(e => e[0] === n || e[1] === n))
    || Object.keys(nom.answered).some(t => nom.answered[t][n]);
  if (used) throw new Error(n + '番には指名が入っているので、名簿から消せません。転出にしてください。');
  const sh = ss_().getSheetByName(SHEET_ROSTER);
  const rows = readRosterRows_(sh);
  writeRosterRows_(sh, rows.filter(x => x.n !== n), rows.length);
  SpreadsheetApp.flush();
  return appData_();
}
function setTransfer_(n, key, term) {
  const sh = ss_().getSheetByName(SHEET_ROSTER);
  if (!sh) throw new Error('「名簿」シートがありません。');
  const rows = readRosterRows_(sh);
  const x = rows.find(r => r.n === n);
  if (!x) throw new Error(n + '番は名簿にいません。');
  x[key] = term;
  writeRosterRows_(sh, rows, rows.length);
  SpreadsheetApp.flush();
  return appData_();
}

function useSheet_(ss) {
  PropertiesService.getUserProperties().setProperty(PROP_SS, ss.getId());
  SS_CACHE_ = ss; ROSTER_CACHE_ = null;
  return appData_();
}

function appData_() {
  const terms = readConfig_();
  const nom = readNominations_();
  const roster = readRoster_();
  const per = {};
  terms.forEach(t => {
    const m = computeMetrics_(t, nom.edges[t.name] || [], nom.answered[t.name] || {});
    per[t.name] = {
      N: m.N, R: m.R,
      socio: m.N ? sociogramPayload_(t.name, m, roster) : null,
      ranking: rankingRows_(m, roster),
      warnings: dataWarningList_(m, roster),
      entry: entryPayloadFrom_(t, nom, roster),
    };
  });
  const ss = ss_();
  return {
    ver: SOCIO_VER,
    terms: terms.map(t => t.name),
    unit: terms.unit || '学期',
    per,
    change: changeData_(terms, nom, roster),
    sheetUrl: ss.getUrl(),
    // 名簿（転入・転出の画面用）：番号・氏名・転入の学期・転出の学期
    roster: Object.keys(roster).map(Number).sort((a, b) => a - b).map(n => ({ n, name: roster[n].name, tin: roster[n].tin, tout: roster[n].tout })),
    // 年度替わりの知らせ用：シートの名前の「○年度」と今の年度
    fy: (function () { const m = /(\d{4})年度/.exec(ss.getName ? ss.getName() : ''); return m ? parseInt(m[1], 10) : null; })(),
    nowFy: fiscalYear_(new Date()),
    loadedAt: Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'M/d HH:mm'),
  };
}

function showAppUrl() {
  rememberSs_();
  let url = '';
  try { url = ScriptApp.getService().getUrl() || ''; } catch (e) { url = ''; }
  SpreadsheetApp.getUi().alert(url
    ? 'アプリのURL（ブックマークしてください）：\n' + url
    : 'まだウェブアプリとして公開されていません。README の「アプリとして開く」の手順で公開してください。');
}

/* ========== サイドバー用 ========== */
function getTerms() { return readConfig_().map(t => t.name); }
function getPanelInfo() {
  rememberSs_();
  let appUrl = '';
  try { appUrl = ScriptApp.getService().getUrl() || ''; } catch (e) { appUrl = ''; }
  return { ver: SOCIO_VER, terms: getTerms(), appUrl };
}


/* ========== 画面の HTML（scripts/build.py が src/*.html から作る。ここは直さず src を直す） ========== */
const HTML_ = {
"App": "<!DOCTYPE html>\n<html lang=\"ja\">\n<head>\n<base target=\"_top\">\n<meta charset=\"utf-8\">\n<meta name=\"ui-layout\" content=\"target=50; unit=8; reader=teacher\">\n<style>\n  /* ウェブアプリの枠（教師の画面）。入力・関係図は部品（EntryView・SocioView）を差し込み、順位・行列・推移はここで描く */\n  :root{\n    --target:50px; --unit:8px;\n    --ink:#1B1F2A; --sub:#5B6472; --line:#E2E6EC; --panel:#FFFFFF; --ground:#F6F7F9;\n    --teal:#1F7A8C; --amber:#B45309; --amber-ink:#92400E; --teal-ink:#13525E; --iso:#FBE7D2; --non:#F1F3F5; --oneway:#DCEBEE; --head:#EDF0F3;\n    --fill-a:#D7E8F8; --fill-b:#FBE3B4;\n    /* 選んでいる印の濃さ＝操作の段（見るタブの中だけ）。1段目（上の段のタブ・回）＝墨、2段目（全体・並べる・グループ・見方・並び順）＝少し薄く、\n       3段目（並べる回・縦の軸）＝さらに薄く。どれも白い文字で 4.5:1 以上（9.8:1・5.8:1） */\n    --sel2:#3A4458; --sel3:#5A6680;\n  }\n  html,body{margin:0; height:100%; background:var(--ground);}\n  body{font-family:\"BIZ UDPGothic\",\"Yu Gothic UI\",\"Yu Gothic\",\"Meiryo\",\"Noto Sans CJK JP\",\"Hiragino Kaku Gothic ProN\",\"Hiragino Sans\",\"Noto Sans JP\",\"IPAexGothic\",\"IPAGothic\",sans-serif; color:var(--ink); font-size:15px;\n    display:grid; grid-template-rows:auto auto minmax(0,1fr); grid-template-columns:minmax(0,1fr); overflow:hidden;}\n  /* 行：上の段・知らせの帯・画面。手順の案内を出す間は、右に列を足す（画面の上に重ねない＝入力のボタンを隠さない） */\n  body > header{grid-row:1; grid-column:1 / -1;}\n  body > #apNotice{grid-row:2; grid-column:1;}\n  body > main{grid-row:3; grid-column:1;}\n  body.guide{grid-template-columns:minmax(0,1fr) 312px;}\n  body > #apGuide{grid-row:2 / 4; grid-column:2;}\n  .ap-bar, .ap-bar *, .ap-view, .ap-view *{box-sizing:border-box;}\n\n  .ap-bar{display:flex; align-items:center; gap:var(--unit); padding:var(--unit) calc(var(--unit)*2);\n    background:var(--panel); border-bottom:1px solid var(--line);}\n  /* 学期：ピル型の1本にまとめ、区切りは斜めの線（ボタンを斜めに傾け、文字だけ戻す）。\n     見るタブ（角の四角・縦の区切り）と形を変え、全画面に効く操作であることを示す（利用者の指定）。縁は濃い 2px（内側に描く outline。ボタンの高さ 50px を削らない）。\n     両端のボタンは傾いた分だけ外へ伸ばし、ピルの丸みで切る（見える幅は 1つ 80px）。\n     全学期をまとめて見る画面では全部を押せなくし、選んだ印も消す */\n  .ap-termseg{--sk:12px; display:flex; height:var(--target); border-radius:999px; overflow:clip;   /* clip：押した時のフォーカスで中身が横に流れない（hidden だと端の学期名が欠ける） */\n    background:var(--panel); outline:2px solid var(--ink); outline-offset:-2px;}\n  .ap-termseg button{flex:none; width:calc(var(--unit)*10); height:100%; margin:0; padding:0; border:0; border-left:1.5px solid var(--sub);\n    transform:skewX(-20deg); background:transparent; font:inherit; font-size:16px; color:var(--sub); cursor:pointer;}\n  .ap-termseg button > span{display:inline-block; transform:skewX(20deg);}\n  /* どのボタンも同じ幅（80＋傾きの分）。両端は外へずらしてピルの丸みで切る（測った幅がそろう＝寸法の段を作らない） */\n  .ap-termseg > button{width:calc(var(--unit)*10 + var(--sk));}\n  .ap-termseg button:first-child{border-left:0; margin-left:calc(var(--sk)*-1); padding-left:var(--sk);}\n  .ap-termseg button:last-child{margin-right:calc(var(--sk)*-1); padding-right:var(--sk);}\n  .ap-termseg button:only-child{width:calc(var(--unit)*10 + var(--sk)*2); padding:0 var(--sk);}\n  .ap-termseg button:active{background:var(--head);}\n  .ap-termseg button[aria-checked=true]{background:var(--ink); color:var(--panel); font-weight:700;}\n  .ap-termseg button[aria-checked=true] + button{border-left-color:var(--ink);}\n  .ap-termseg:has(button:disabled){outline-color:var(--line); background:var(--ground);}\n  .ap-termseg:has(button:disabled) button{border-left-color:var(--sub);}\n  .ap-termseg button:disabled, .ap-termseg button:disabled[aria-checked=true]{background:transparent; color:var(--sub); font-weight:400; cursor:default;}\n  /* 4回以上：同じピルの中に ◀ 今の回 ▾ ▶（◀▶ は前後の回へ1つずつ、中央は全回の一覧）。幅は 50＋100＋50 で、3回の時（240px）より狭い */\n  .ap-termseg.many button.st{width:calc(var(--target) + var(--sk)); font-size:20px; color:var(--ink);}\n  .ap-termseg.many .mid{position:relative; flex:none; width:calc(var(--target)*2); height:100%; border-left:1.5px solid var(--sub); transform:skewX(-20deg);\n    background:var(--ink); color:var(--panel); font-size:16px; font-weight:700; display:flex; align-items:center; justify-content:center;}\n  .ap-termseg.many .mid > span{transform:skewX(20deg); pointer-events:none;}\n  .ap-termseg.many .mid select{position:absolute; inset:0; width:100%; height:100%; opacity:0; cursor:pointer; font-size:16px; transform:skewX(20deg);}\n  .ap-termseg.many button.st + .mid, .ap-termseg.many .mid + button.st{border-left-color:var(--ink);}\n  .ap-termseg.many button.st:disabled{color:var(--line); cursor:default;}\n  .ap-termseg.many.off .mid{background:transparent; color:var(--sub); font-weight:400; border-left-color:var(--sub);}\n  .ap-termseg.many.off .mid + button.st{border-left-color:var(--sub);}\n  .ap-termseg.many.off button.st:disabled{color:var(--sub);}\n  .ap-term:disabled{color:var(--sub); background:var(--ground); cursor:default;}\n  .ap-term{height:var(--target); width:calc(var(--target)*3); padding:0 var(--unit); border:1px solid var(--line); border-radius:8px;\n    font:inherit; font-size:16px; font-weight:700; color:var(--ink); background:var(--panel);}\n  /* 入力・設定（操作のタブ）は 100px、その間の見るタブ（関係図〜分析）は一律に 80px（100÷1.25。段の差と分かる最小の比） */\n  /* 見る5つのタブは1本につなぎ、縦線で区切る（同じ種類＝結果を見る、を1つのかたまりで示す）。操作の2つ（入力・設定）は離して両端に置く */\n  .ap-tabs{display:grid; grid-template-columns:calc(var(--target)*2) var(--unit) repeat(5, calc(var(--unit)*10)) var(--unit) calc(var(--target)*2);}\n  .ap-tabs [data-tab=socio]{grid-column:3;}\n  .ap-tabs [data-tab=setting]{grid-column:9;}\n  .ap-tabs [data-tier=small]{border-radius:0;}\n  .ap-tabs [data-tier=small] + [data-tier=small]{border-left:0;}\n  .ap-tabs [data-tab=socio]{border-radius:8px 0 0 8px;}\n  .ap-tabs [data-tab=more]{border-radius:0 8px 8px 0;}\n  .ap-tabs button, .ap-btn{height:var(--target); border:1px solid var(--line); border-radius:8px; background:var(--panel);\n    font:inherit; color:var(--sub); cursor:pointer; padding:0 var(--unit); transition:transform .1s;}\n  .ap-tabs button:active, .ap-btn:active{transform:scale(.97);}\n  .ap-tabs button[aria-selected=true]{background:var(--ink); border-color:var(--ink); color:var(--panel); font-weight:700;}\n  /* 入力と設定は、タブとページの地を同じ色にする（利用者の指定：入力＝薄い青、設定＝薄い黄）。\n     色は color-coding の塗りの2色（--fill-a・--fill-b）。ほかのタブは白。タブには名前があるので、色は名前を二重にするだけ。\n     選んでいるタブは、ほかのタブと同じく濃い地（今いる所の印は全タブで1つの形にそろえる） */\n  .ap-tabs button[data-tab=entry]:not([aria-selected=true]){background:var(--fill-a);}\n  .ap-tabs button[data-tab=setting]:not([aria-selected=true]){background:var(--fill-b);}\n  #vEntry .et{--ground:var(--fill-a);}\n  #vEntry .et-msg.warn{color:var(--amber-ink);}   /* 青の地で 4.5:1 を保つ（#B45309 は 4.0:1） */\n  #vSetting{background:var(--fill-b);}\n  .ap-btn{width:calc(var(--target)*2.4); white-space:nowrap; display:inline-flex; align-items:center; justify-content:center; text-decoration:none;}\n  .ap-btn:disabled{opacity:.45; cursor:default; transform:none;}\n  .ap-status{flex:1; text-align:right; font-size:13px; color:var(--sub); line-height:1.4; white-space:pre-wrap;}\n  .ap-status.warn{color:var(--amber-ink);}\n\n  main{min-height:0; position:relative;}\n  .ap-view{height:100%; min-height:0;}\n  .ap-view[hidden]{display:none;}\n  .ap-pad{height:100%; display:grid; grid-template-rows:auto minmax(0,1fr); gap:var(--unit); padding:calc(var(--unit)*2);}\n  .ap-tools{display:flex; align-items:center; gap:calc(var(--unit)*2); flex-wrap:wrap;}\n  .ap-tools > :not(.ap-warn1){flex:none;}   /* 1行の注意が伸び縮みを受け持ち、ボタンは縮めない */\n  .ap-note{font-size:13px; color:var(--sub); line-height:1.5; margin:0;}\n  .ap-warn{font-size:14px; color:var(--amber-ink); line-height:1.5; margin:0; white-space:pre-wrap;}\n  /* 注意・知らせの置き場は、中身の有無で高さを変えない（図表の位置を動かさない） */\n  .ap-pad > *{min-width:0;}   /* 1行の注意（折り返さない）で表の列を広げない */\n  .ap-warn1{flex:1 1 0; min-width:0; height:1.5em; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;}\n  .ap-line2{height:42px; margin-top:var(--unit); overflow:hidden;}\n  /* 表の列幅は中身（名前の長さ・「未回答」）で変えない */\n  .ap-tbl.ap-fixed{table-layout:fixed; width:872px;}\n  .ap-tbl.ap-fixed td{overflow:hidden; text-overflow:ellipsis; white-space:nowrap;}\n  .ap-chg-tbl td:nth-child(n+3), .ap-chg-tbl th:nth-child(n+3){width:56px; min-width:56px; box-sizing:border-box;}\n  .ap-chg-tbl td:nth-last-child(3), .ap-chg-tbl th:nth-last-child(3){width:80px; min-width:80px;}\n  .ap-chg-tbl td:last-child, .ap-chg-tbl th:last-child{width:120px; min-width:120px; max-width:120px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;}\n  .ap-chg-tbl td:nth-child(2), .ap-chg-tbl th:nth-child(2){width:160px; min-width:160px; max-width:160px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; box-sizing:border-box;}\n  .ap-seg{display:grid; grid-template-columns:repeat(2, calc(var(--target)*2)); column-gap:var(--unit);}\n  .ap-seg button{height:var(--target); border:1px solid var(--line); border-radius:8px; background:var(--panel); font:inherit; color:var(--sub); cursor:pointer; padding:0; white-space:nowrap;}   /* 太字になっても2行に折れない */\n  .ap-seg button[aria-checked=true]{background:var(--ink); border-color:var(--ink); color:var(--panel); font-weight:700;}\n  #rankSort button[aria-checked=true]{background:var(--sel2); border-color:var(--sel2);}\n  .ap-scroll{min-height:0; overflow:auto; width:fit-content; max-width:100%; background:var(--panel); border:1px solid var(--line); border-radius:12px;}\n\n  /* 表（順位・推移） */\n  .ap-tbl{border-collapse:separate; border-spacing:0; width:auto; font-size:15px;}\n  /* 表：列は中身の幅に詰める（横に引き伸ばすと、名前と値の間で目が長く動く）。\n     指した行（マウス）と押した行（タッチ）は、地の色の上に薄く重ねて示す（被指名ゼロ・未回答の色は残す） */\n  .ap-tbl tbody tr:hover td, .an-tbl tbody tr:hover td{background-image:linear-gradient(rgba(31,122,140,.10),rgba(31,122,140,.10));}\n  .ap-tbl tbody tr.on td, .an-tbl tbody tr.on td{background-image:linear-gradient(rgba(31,122,140,.20),rgba(31,122,140,.20));}\n  .ap-tbl tbody tr, .an-tbl tbody tr{cursor:default;}\n  .ap-tbl th{position:sticky; top:0; z-index:1; background:var(--head); color:var(--ink); font-weight:700; border-bottom:1px solid var(--line); text-align:left;\n    padding:var(--unit) calc(var(--unit)*1.5); white-space:nowrap;}\n  .ap-tbl td{padding:calc(var(--unit)*.5) calc(var(--unit)*1.5); border-top:1px solid var(--line); white-space:nowrap;}\n  .ap-tbl td.num, .ap-tbl th.num{text-align:right; font-variant-numeric:tabular-nums;}\n  .ap-tbl tr.iso td{background:var(--iso);}\n  .ap-tbl tr.non td{background:var(--non); color:var(--sub);}\n  .ap-bar-cell{display:flex; align-items:center; gap:var(--unit);}\n  .ap-bar-track{width:120px; height:10px; background:var(--non); border-radius:4px; overflow:hidden; flex:none;}\n  .ap-bar-fill{height:100%; background:var(--teal); border-radius:0 4px 4px 0;}\n\n  /* 関係行列 */\n  .ap-mx{border-collapse:separate; border-spacing:0; font-variant-numeric:tabular-nums;}\n  .ap-mx th, .ap-mx td{width:var(--c); min-width:var(--c); height:var(--c); padding:0; text-align:center; font-size:max(10px, calc(var(--c)*.55)); line-height:1;\n    border-right:1px solid var(--line); border-bottom:1px solid var(--line);}\n  .ap-mx thead th{position:sticky; top:0; z-index:2; background:var(--head); color:var(--ink);}\n  .ap-mx tbody th{position:sticky; left:0; z-index:1; background:var(--head); color:var(--ink); font-weight:400; text-align:left;\n    padding:0 var(--unit); white-space:nowrap; font-size:max(11px, min(13px, calc(var(--c)*.7)));\n    width:160px; min-width:160px; max-width:160px; overflow:hidden; text-overflow:ellipsis; box-sizing:border-box;}   /* 名前の長さで表の幅を変えない */\n  .ap-mx thead th.corner{left:0; z-index:3; font-size:12px; padding:0 var(--unit); text-align:left;}\n  .ap-mx thead th.isoh{background:var(--iso); color:var(--amber-ink);}\n  .ap-mx td.mu{background:var(--teal); color:var(--panel);}\n  .ap-mx td.ow{background:var(--oneway); color:var(--teal-ink);}\n  .ap-mx td.dg{background:var(--line);}\n  .ap-mx td.nr{background:var(--non); color:var(--sub);}\n  .ap-mx .xo, .ap-mx tbody th.xo, .ap-mx thead th.xo{background:repeating-linear-gradient(135deg, var(--ground) 0 4px, var(--line) 4px 5px); color:var(--sub); cursor:default;}\n  .ap-mx td{cursor:pointer;}\n  .ap-mx th.hl{background:var(--ink)!important; color:var(--panel)!important;}\n  .ap-mx td.hl:not(.mu):not(.ow):not(.dg){background:#EEF2F5;}\n  .ap-mx td.cur{box-shadow:inset 0 0 0 3px var(--ink);}\n  .ap-info{margin:0; min-height:calc(var(--unit)*3); font-size:14px; font-weight:700; line-height:calc(var(--unit)*3); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;}\n  .ap-info .sub{font-weight:400; color:var(--sub);}\n\n  /* 推移 */\n  .ap-chg{height:100%; display:grid; grid-template-columns:minmax(320px,38%) minmax(0,1fr); grid-template-rows:minmax(0,1fr); gap:calc(var(--unit)*2); padding:calc(var(--unit)*2);}\n  .ap-chg-l{min-height:0; overflow:auto; display:flex; flex-direction:column; gap:calc(var(--unit)*2);}\n  .ap-card{background:var(--panel); border:1px solid var(--line); border-radius:12px; padding:calc(var(--unit)*1.5) calc(var(--unit)*2);}\n  .ap-card h3{font-size:14px; margin:0 0 var(--unit);}\n  .ap-card dl{margin:0; display:grid; grid-template-columns:auto 1fr; gap:calc(var(--unit)*.5) calc(var(--unit)*1.5); font-size:14px; line-height:1.5;}\n  .ap-card dt{color:var(--sub); white-space:nowrap;}\n  .ap-card dd{margin:0;}\n  .ap-card dd.warn{color:var(--amber-ink);}\n  .ap-tbl tr.watch td:first-child{box-shadow:inset 4px 0 0 var(--amber);}\n  .ap-tag{font-size:13px; color:var(--amber-ink); font-weight:700;}\n  .ap-spark circle{fill:var(--teal); stroke:var(--panel); stroke-width:1.5;}\n  .ap-spark polyline{fill:none; stroke:var(--teal); stroke-width:2;}\n  .ap-spark line{stroke:var(--line); stroke-width:1;}\n\n  /* 説明は「？」に畳む。押すと近くに1つだけ開き、ほかを押すと閉じる */\n  .q{width:var(--target); height:var(--target); flex:none; border:0; background:none; padding:0; cursor:pointer; display:inline-grid; place-items:center; vertical-align:middle; font-size:0;}\n  .q::before{content:'？'; width:calc(var(--unit)*3); height:calc(var(--unit)*3); border-radius:50%; border:1.5px solid var(--sub); color:var(--sub);\n    font-size:13px; font-weight:700; line-height:21px; text-align:center; box-sizing:border-box;}\n  .q[aria-expanded=true]::before{background:var(--ink); border-color:var(--ink); color:var(--panel);}\n  #qPop{position:fixed; z-index:50; max-width:420px; background:var(--panel); color:var(--ink); border:1px solid var(--line); border-radius:12px;\n    box-shadow:0 8px 24px rgba(27,31,42,.16); padding:calc(var(--unit)*1.5) calc(var(--unit)*2); font-size:14px; line-height:1.7; white-space:pre-wrap;}\n  #qPop[hidden]{display:none;}\n  body.wide .ap-bar{display:none;}\n  #apNarrow{position:fixed; right:calc(var(--unit)*2); bottom:calc(var(--unit)*2); z-index:40; display:none; width:auto; padding:0 calc(var(--unit)*2);\n    box-shadow:0 4px 12px rgba(27,31,42,.18);}\n  body.wide #apNarrow{display:inline-flex;}\n  .ap-empty{padding:calc(var(--unit)*4); color:var(--sub); line-height:1.7; white-space:pre-wrap;}\n\n  /* 入力の欄（文字を打つ・貼る所）だけ、淡い黄の地と濃い縁にする。色だけに頼らず、欄の上に「ここに貼る」などの語を置く */\n  :root{--in-fill:#FFF4D1; --in-line:#8A6A1F;}\n  .ap-in{background:var(--in-fill); border:2px solid var(--in-line)!important; color:var(--ink);}\n  .ap-in:focus{outline:3px solid var(--ink); outline-offset:1px;}\n  .ap-in::placeholder{color:#6B5A2E;}\n  .ap-lbl{font-size:14px; font-weight:700; color:var(--ink);}\n\n  /* 知らせの帯（1行。閉じられる）。上の段の右の小さな文では気づかれないため */\n  #apNotice{display:flex; align-items:center; gap:var(--unit); padding:calc(var(--unit)*.5) calc(var(--unit)*2); background:#E6EEF6; border-bottom:1px solid var(--line); font-size:15px; line-height:1.5;}\n  #apNotice[hidden]{display:none;}\n  #apNotice.warn{background:#FBE7D2; color:var(--amber-ink);}\n  #apNotice .txt{flex:1; min-width:0;}\n  #apNotice .ap-btn{width:auto; padding:0 calc(var(--unit)*2);}\n  #apNotice .x{width:var(--target); height:var(--target); border:0; background:none; font-size:20px; color:var(--sub); cursor:pointer;}\n\n  /* 手順の案内：横長の手順を縦に積む。最初の入力が終わるまで、右に常に出す */\n  #apGuide{background:var(--panel); border-left:1px solid var(--line); box-shadow:-6px 0 18px rgba(27,31,42,.08); padding:calc(var(--unit)*2); overflow:auto; display:flex; flex-direction:column; gap:var(--unit); box-sizing:border-box;}\n  #apGuide[hidden]{display:none;}\n  .gd-head{display:flex; align-items:center; justify-content:space-between; gap:var(--unit);}\n  .gd-head h2{font-size:16px; margin:0;}\n  .gd-list{list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:calc(var(--unit)*3);}\n  .gd-node{position:relative; display:grid; grid-template-columns:calc(var(--unit)*4) minmax(0,1fr); column-gap:calc(var(--unit)*1.5); row-gap:var(--unit); align-items:start;\n    border:1px solid var(--line); border-radius:12px; padding:calc(var(--unit)*1.5); background:var(--panel); box-sizing:border-box;}\n  .gd-node + .gd-node::before{content:'↓'; position:absolute; top:calc(var(--unit)*-3); left:0; right:0; height:calc(var(--unit)*3); line-height:calc(var(--unit)*3); text-align:center; color:var(--sub); font-size:14px;}\n  .gd-num{width:calc(var(--unit)*4); height:calc(var(--unit)*4); border-radius:50%; display:grid; place-items:center; font-weight:700; font-size:15px; border:2px solid var(--line); color:var(--sub); box-sizing:border-box;}\n  .gd-body b{display:block; font-size:15px; line-height:1.4;}\n  .gd-sub{display:block; font-size:13px; color:var(--sub); line-height:1.5; margin-top:4px;}\n  .gd-node .ap-btn{grid-column:2; width:100%; height:var(--target);}\n  .gd-node.is-now{border:2px solid var(--ink); box-shadow:0 4px 12px rgba(27,31,42,.12);}\n  .gd-node.is-now .gd-num{background:var(--ink); border-color:var(--ink); color:var(--panel);}\n  .gd-node.is-now .gd-tag{display:inline-block; font-size:12px; font-weight:700; color:var(--panel); background:var(--ink); border-radius:4px; padding:0 4px; margin-left:8px; vertical-align:2px;}\n  .gd-node.is-done{background:var(--ground);}\n  .gd-node.is-done .gd-num{border-color:var(--teal); color:var(--teal);}\n  .gd-node.is-todo .gd-body b{color:var(--sub);}\n  .gd-node .ap-btn.main, .ap-btn.main{background:var(--ink); border-color:var(--ink); color:var(--panel); font-weight:700;}\n  body.gd-mini .gd-node:not(.is-now){display:none;}\n  body.gd-mini .gd-node + .gd-node::before{display:none;}\n\n  /* データが無い時の案内（画面の上に1枚） */\n  #apEmpty{position:absolute; inset:0; z-index:5; background:var(--ground); display:grid; place-items:start center; padding:calc(var(--unit)*6) calc(var(--unit)*2);}\n  #apEmpty[hidden]{display:none;}\n  #apEmpty .ap-card{width:min(520px,100%); display:flex; flex-direction:column; gap:calc(var(--unit)*2); padding:calc(var(--unit)*3);}\n  #apEmpty h2{font-size:18px; margin:0;}\n  #apEmpty p{margin:0; line-height:1.7;}\n  #apEmpty .ap-btn{width:auto; min-width:calc(var(--target)*3.2); align-self:flex-start;}\n\n  /* 名簿を貼る */\n  .ap-roster .ap-card{width:min(720px,100%);}\n  .ap-roster textarea{width:100%; height:200px; box-sizing:border-box; border-radius:8px; padding:var(--unit) calc(var(--unit)*1.5); font:inherit; font-size:15px; line-height:1.6; resize:vertical;}\n  .ap-roster .ap-seg{grid-template-columns:repeat(3, calc(var(--target)*2));}\n  .ro-prev{font-size:14px; line-height:1.6; color:var(--ink); white-space:pre-wrap; min-height:calc(var(--unit)*6);}\n  .ro-prev.warn{color:var(--amber-ink);}\n  .ro-pane{display:flex; flex-direction:column; gap:calc(var(--unit)*2);}\n  .ro-pane[hidden], .ro-log[hidden]{display:none;}\n  .ro-terms{grid-template-columns:repeat(var(--n,3), calc(var(--target)*2));}\n  /* 月（12）：1つ 80px・6列で2段に折り返す（カードの幅 640px に収める） */\n  .ro-terms.months, .ap-roster .ap-seg.months{grid-template-columns:repeat(6, calc(var(--unit)*10)); row-gap:var(--unit);}\n  .ro-terms.months button small, .ap-roster .ap-seg.months button small{font-size:11px;}\n  .st-rounds{display:flex; flex-wrap:wrap; gap:var(--unit); margin:0; padding:0; list-style:none;}\n  .st-rounds li{font-size:14px; line-height:1.4; padding:calc(var(--unit)*.5) var(--unit); border:1px solid var(--line); border-radius:8px; background:var(--panel);}\n  .st-rounds li b{margin-right:4px;}\n  .ro-log{border-top:1px solid var(--line); padding-top:calc(var(--unit)*2); display:flex; flex-direction:column; gap:var(--unit);}\n  .ro-log h3{font-size:14px; margin:0;}\n  .ro-log .it{display:flex; align-items:center; gap:calc(var(--unit)*2); font-size:14px;}\n  .ro-log .it span{flex:1;}\n  .ro-log .ap-btn{width:auto; padding:0 calc(var(--unit)*2);}\n  .st-card input.ap-in{flex:none; height:var(--target); padding:0 calc(var(--unit)*1.5); border-radius:8px; font:inherit; font-size:15px; box-sizing:border-box; width:100%;}\n\n  /* 設定のタブ（名簿の貼り直し・転入転出・シートを替える。たまにしか使わない操作をここに集める） */\n  /* 左に転入・転出（いちばん使う）、右に名簿とシート（めったに使わない）。名簿が無い時は右の列だけを左に寄せる */\n  .st-wrap{height:100%; overflow:auto; box-sizing:border-box; padding:calc(var(--unit)*2); display:grid; gap:calc(var(--unit)*2);\n    grid-template-columns:minmax(0,640px) minmax(0,400px); align-content:start; align-items:start;}\n  .st-side{display:flex; flex-direction:column; gap:calc(var(--unit)*2);}\n  .st-wrap.noroster{grid-template-columns:minmax(0,640px);}\n  .st-card select{align-self:flex-start;}\n  .st-card{box-sizing:border-box; display:flex; flex-direction:column; gap:calc(var(--unit)*2); padding:calc(var(--unit)*3);}\n  .st-card h2{font-size:18px; margin:0;}\n  .st-card[hidden]{display:none;}\n  .st-card .row{display:flex; gap:var(--unit); align-items:center;}\n  .st-card .ap-btn{width:auto; min-width:calc(var(--target)*3.2); padding:0 calc(var(--unit)*2);}\n  .st-card .ap-btn.main{background:var(--ink); border-color:var(--ink); color:var(--panel); font-weight:700; font-size:16px;}\n  .st-card .ro-log .ap-btn{min-width:0;}\n  /* 最初の画面：使う人の分析用シートを決める（全員で1つのウェブアプリ。データは各自のドライブ） */\n  /* 手順は、どの画面でも右の同じ位置・同じ幅（アプリの手順の列と同じ 312px）。画面が替わっても手順が動かない */\n  .ap-setup{position:fixed; inset:0; z-index:60; background:var(--ground); display:grid; grid-template-columns:minmax(0,1fr) 312px;}\n  .ap-setup > .ap-card{grid-column:1; grid-row:1; justify-self:center; align-self:start; margin:calc(var(--unit)*4) calc(var(--unit)*2); max-height:calc(100% - var(--unit)*8); overflow:auto; box-sizing:border-box;}\n  .ap-setup > .gd-list{grid-column:2; grid-row:1; overflow:auto; background:var(--panel); border-left:1px solid var(--line); box-shadow:-6px 0 18px rgba(27,31,42,.08);\n    padding:calc(var(--unit)*2); box-sizing:border-box; align-content:start;}\n  /* 見出しはアプリの手順の列と同じ「はじめての手順」（高さも同じにして、手順の並ぶ高さをそろえる） */\n  .ap-setup.noguide{grid-template-columns:minmax(0,1fr);}\n  .ap-setup > .gd-list[hidden]{display:none;}\n  .ap-setup > .gd-list::before{content:'はじめての手順'; display:flex; align-items:center; height:var(--target); font-size:16px; font-weight:700; margin-bottom:calc(var(--unit)*-2);}\n  .ap-setup[hidden], .ap-setup [hidden]{display:none;}\n  .ap-setup .ap-card{width:min(640px,100%); display:flex; flex-direction:column; gap:calc(var(--unit)*2); padding:calc(var(--unit)*3);}\n  .ap-setup h2{font-size:20px; margin:0;}\n  .ap-setup p{margin:0; font-size:15px; line-height:1.7;}\n  .ap-setup .ap-btn{width:auto; min-width:calc(var(--target)*3.2); padding:0 calc(var(--unit)*2);}\n  .ap-setup .ap-btn.main{background:var(--ink); border-color:var(--ink); color:var(--panel); font-weight:700; font-size:16px;}\n  .ap-setup .row{display:flex; gap:var(--unit); align-items:center;}\n  .ap-setup input{flex:1; min-width:0; height:var(--target); padding:0 calc(var(--unit)*1.5); border-radius:8px; font:inherit; font-size:14px; box-sizing:border-box;}\n  .ap-setup hr{border:0; border-top:1px solid var(--line); margin:0; width:100%;}\n\n  .ldots{display:inline-block;width:1.6em;text-align:left}\n  .ldots::after{content:'';animation:ldots 1.2s steps(1,end) infinite}\n  @keyframes ldots{0%{content:''}25%{content:'.'}50%{content:'..'}75%{content:'...'}}\n  @media (prefers-reduced-motion:reduce){.ap-bar *, .ap-view *{transition-duration:0s!important}.ldots::after{animation:none;content:'...'}}\n</style>\n</head>\n<body>\n  <header class=\"ap-bar\">\n    <div id=\"apTerm\" class=\"ap-termseg\" role=\"radiogroup\" aria-label=\"学期\"></div>\n    <div class=\"ap-tabs\" role=\"tablist\" aria-label=\"画面\">\n      <button type=\"button\" role=\"tab\" data-tab=\"entry\"  data-tier=\"std\" aria-controls=\"vEntry\">入力</button>\n      <button type=\"button\" role=\"tab\" data-tab=\"socio\"  data-tier=\"small\" aria-controls=\"vSocio\">関係図</button>\n      <button type=\"button\" role=\"tab\" data-tab=\"rank\"   data-tier=\"small\" aria-controls=\"vRank\">順位</button>\n      <button type=\"button\" role=\"tab\" data-tab=\"matrix\" data-tier=\"small\" aria-controls=\"vMatrix\">行列</button>\n      <button type=\"button\" role=\"tab\" data-tab=\"change\" data-tier=\"small\" aria-controls=\"vChange\">推移</button>\n      <button type=\"button\" role=\"tab\" data-tab=\"more\"   data-tier=\"small\" aria-controls=\"vMore\">分析</button>\n      <button type=\"button\" role=\"tab\" data-tab=\"setting\" data-tier=\"std\" aria-controls=\"vSetting\">設定</button>\n    </div>\n    <div id=\"apStatus\" class=\"ap-status\" aria-live=\"polite\"></div>\n    <button type=\"button\" id=\"apReload\" class=\"ap-btn\" data-tier=\"std\">読み直す</button>\n    <a id=\"apSheet\" class=\"ap-btn\" data-tier=\"std\" target=\"_blank\" rel=\"noopener\">シートを開く</a>\n    <button type=\"button\" id=\"apWide\" class=\"ap-btn\" data-tier=\"small\" style=\"width:var(--target)\" aria-label=\"画面を広げる（上の段を隠す）\" title=\"画面を広げる\">⤢</button>\n  </header>\n\n  <div id=\"apNotice\" role=\"status\" hidden><span class=\"txt\" id=\"ntTxt\"></span><span id=\"ntBtns\"></span><button type=\"button\" class=\"x\" id=\"ntX\" aria-label=\"知らせを閉じる\">×</button></div>\n  <main>\n    <section id=\"vEntry\" class=\"ap-view\" hidden><?!= include_('EntryView') ?></section>\n    <section id=\"vSocio\" class=\"ap-view\" hidden><?!= include_('SocioView') ?></section>\n    <section id=\"vRank\" class=\"ap-view\" hidden>\n      <div class=\"ap-pad\">\n        <div>\n          <div class=\"ap-tools\">\n            <div id=\"rankSort\" class=\"ap-seg\" role=\"radiogroup\" aria-label=\"並び順\">\n              <button type=\"button\" role=\"radio\" data-v=\"rate\">被指名率の順</button>\n              <button type=\"button\" role=\"radio\" data-v=\"n\">番号の順</button>\n            </div>\n            <button type=\"button\" class=\"q\" data-tier=\"small\" aria-label=\"順位の説明\" data-tip=\"被指名率＝被指名数 ÷ 自分以外の回答者数（未回答がいなければ 在籍−1）。学期の比較はこの列で。&#10;橙の行＝被指名ゼロ。灰色の行＝未回答（指名と相互は分からない）。\">？</button>\n            <p id=\"rankWarn\" class=\"ap-warn ap-warn1\"></p>\n            <button type=\"button\" class=\"q\" id=\"rankWarnQ\" data-tier=\"small\" aria-label=\"注意をすべて読む\" style=\"visibility:hidden\">⚠</button>\n          </div>\n        </div>\n        <div class=\"ap-scroll\" id=\"rankBox\"></div>\n      </div>\n    </section>\n    <section id=\"vMatrix\" class=\"ap-view\" hidden>\n      <div class=\"ap-pad\">\n        <div>\n          <div class=\"ap-tools\" style=\"gap:0\"><p class=\"ap-note\">● 相互　○ 一方向　△ 相手が未回答　－ 未回答</p>\n            <button type=\"button\" class=\"q\" data-tier=\"small\" aria-label=\"行列の説明\" data-tip=\"行の児童が、列の児童を挙げたかを表す。&#10;● 相互　○ 一方向　△ 挙げたが相手が未回答（相互か不明）　－ 未回答の児童の行&#10;橙の列見出し＝被指名ゼロ。&#10;マスを押すと、表の上に「だれ → だれ」と相互かどうかを出す。番号の見出しを押すと、その児童の人数を出す。\">？</button>\n            <p id=\"mxInfo\" class=\"ap-info\" aria-live=\"polite\" style=\"margin-left:16px\"></p></div>\n        </div>\n        <div class=\"ap-scroll\" id=\"mxBox\"></div>\n      </div>\n    </section>\n    <section id=\"vChange\" class=\"ap-view\" hidden><div id=\"chgBox\" style=\"height:100%\"></div></section>\n    <section id=\"vMore\" class=\"ap-view\" hidden><?!= include_('Analysis') ?></section>\n    <section id=\"vSetting\" class=\"ap-view\" hidden>\n      <div class=\"st-wrap\" id=\"stWrap\">\n        <div class=\"ap-card st-card\" id=\"stMove\">\n          <h2>転入・転出</h2>\n          <div id=\"stMode\" class=\"ap-seg\" role=\"radiogroup\" aria-label=\"転入か転出か\">\n            <button type=\"button\" role=\"radio\" data-v=\"in\">転入</button><button type=\"button\" role=\"radio\" data-v=\"out\">転出</button>\n          </div>\n          <div id=\"roIn\" class=\"ro-pane\">\n            <label class=\"ap-lbl\" for=\"tiName\">ここに転入する児童の氏名を書く</label>\n            <input id=\"tiName\" class=\"ap-in\" type=\"text\" autocomplete=\"off\" placeholder=\"例）山田 花子\">\n            <span class=\"ap-lbl\">どの学期から在籍するか</span>\n            <div id=\"tiTerm\" class=\"ap-seg ro-terms\" role=\"radiogroup\" aria-label=\"どの学期から在籍するか\"></div>\n            <div id=\"tiPrev\" class=\"ro-prev\" aria-live=\"polite\"></div>\n            <div class=\"row\"><button type=\"button\" id=\"tiSave\" class=\"ap-btn main\" data-tier=\"main\">転入を保存</button></div>\n          </div>\n          <div id=\"roOut\" class=\"ro-pane\" hidden>\n            <label class=\"ap-lbl\" for=\"toKid\">転出する児童</label>\n            <select id=\"toKid\" class=\"ap-term\" style=\"width:auto; min-width:calc(var(--target)*5)\"></select>\n            <span class=\"ap-lbl\">どの学期から外すか</span>\n            <div id=\"toTerm\" class=\"ap-seg ro-terms\" role=\"radiogroup\" aria-label=\"どの学期から外すか\"></div>\n            <div id=\"toPrev\" class=\"ro-prev\" aria-live=\"polite\"></div>\n            <div class=\"row\"><button type=\"button\" id=\"toSave\" class=\"ap-btn main\" data-tier=\"main\">転出を保存</button></div>\n          </div>\n          <p id=\"stMsg\" class=\"ap-warn\" aria-live=\"polite\"></p>\n          <div id=\"roLog\" class=\"ro-log\" hidden></div>\n        </div>\n        <div class=\"st-side\">\n          <div class=\"ap-card st-card\" id=\"stRound\">\n            <h2>調査の回</h2>\n            <span class=\"ap-lbl\">区切り</span>\n            <div id=\"stUnit\" class=\"ap-seg\" role=\"radiogroup\" aria-label=\"調査の区切り\" data-nolabel>\n              <button type=\"button\" role=\"radio\" data-v=\"学期\">学期ごと</button><button type=\"button\" role=\"radio\" data-v=\"月\">月ごと</button>\n            </div>\n            <p id=\"stUnitNote\" class=\"ap-note\" data-nolabel></p>\n            <ul id=\"stRounds\" class=\"st-rounds\" aria-label=\"今ある回\"></ul>\n            <div id=\"stAddBox\">\n              <span class=\"ap-lbl\">足す回（在籍は直前の回から引き継ぐ。名簿は貼り直さなくてよい）</span>\n              <div id=\"stAdd\" class=\"ap-seg ro-terms\" role=\"radiogroup\" aria-label=\"足す回\" style=\"margin-top:8px\"></div>\n              <div class=\"row\" style=\"margin-top:16px\"><button type=\"button\" id=\"stAddBtn\" class=\"ap-btn main\" data-tier=\"main\">回を足す</button></div>\n            </div>\n            <p id=\"stRoundMsg\" class=\"ap-warn\" aria-live=\"polite\"></p>\n          </div>\n          <div class=\"ap-card st-card\">\n            <h2>名簿</h2>\n            <p id=\"stRoster\" class=\"ap-note\"></p>\n            <div class=\"row\"><button type=\"button\" id=\"stRosterBtn\" class=\"ap-btn\" data-tier=\"std\">名簿を貼り直す</button></div>\n          </div>\n          <div class=\"ap-card st-card\">\n            <h2>分析用のシート</h2>\n            <p class=\"ap-note\">学級・年度が替わったら、新しいシートを作ります（今のシートは残ります）。</p>\n            <div class=\"row\"><button type=\"button\" id=\"stSheet\" class=\"ap-btn\" data-tier=\"std\">シートを替える</button></div>\n          </div>\n        </div>\n      </div>\n    </section>\n    <div id=\"apEmpty\" hidden><div class=\"ap-card\"><h2 id=\"emTitle\"></h2><p id=\"emText\"></p><button type=\"button\" id=\"emBtn\" class=\"ap-btn main\" data-tier=\"main\"></button></div></div>\n  </main>\n  <aside id=\"apGuide\" aria-label=\"はじめての手順\" hidden>\n    <div class=\"gd-head\"><h2>はじめての手順</h2><button type=\"button\" id=\"gdMini\" class=\"ap-btn\" data-tier=\"small\" style=\"width:auto; padding:0 12px\">小さくする</button></div>\n    <ol class=\"gd-list\" id=\"gdList\"></ol>\n  </aside>\n\n <button type=\"button\" id=\"apNarrow\" class=\"ap-btn\">⤡ 上の段を出す</button>\n  <div id=\"qPop\" role=\"tooltip\" hidden></div>\n\n  <div id=\"apSetup\" class=\"ap-setup\" hidden>\n    <ol class=\"gd-list\" id=\"suGuide\" aria-label=\"はじめての手順\"></ol>\n    <div class=\"ap-card\">\n      <h2>分析用のスプレッドシート</h2>\n      <p id=\"suNote\" class=\"ap-warn\"></p>\n      <p>名簿と指名は、あなたのドライブのスプレッドシートに置きます。ほかの先生（このアプリを配った人を含む）からは見えません。学級・年度ごとに1つ作ります。</p>\n      <div class=\"row\"><button type=\"button\" id=\"suNew\" class=\"ap-btn main\" data-tier=\"main\">新しく作る</button></div>\n      <hr>\n      <p>今あるスプレッドシートを使う（前の版のアプリで作ったシートなど）：</p>\n      <label class=\"ap-lbl\" for=\"suUrl\">ここに URL を貼る</label>\n      <div class=\"row\"><input id=\"suUrl\" class=\"ap-in\" type=\"url\" inputmode=\"url\" aria-label=\"スプレッドシートの URL\" placeholder=\"https://docs.google.com/spreadsheets/d/…\">\n        <button type=\"button\" id=\"suUse\" class=\"ap-btn\" data-tier=\"std\">このシートを使う</button></div>\n      <div class=\"row\"><button type=\"button\" id=\"suClose\" class=\"ap-btn\" data-tier=\"std\" hidden>今のシートのまま</button></div>\n      <p id=\"suMsg\" class=\"ap-warn\" aria-live=\"polite\"></p>\n    </div>\n  </div>\n\n  <div id=\"apRoster\" class=\"ap-setup ap-roster\" hidden>\n    <ol class=\"gd-list\" id=\"roGuide\" aria-label=\"はじめての手順\"></ol>\n    <div class=\"ap-card\">\n      <h2 id=\"roTitle\">名簿を貼る</h2>\n      <div id=\"roPaste\" class=\"ro-pane\">\n      <span class=\"ap-lbl\">調査する学期</span>\n      <div id=\"roTerm\" class=\"ap-seg\" role=\"radiogroup\" aria-label=\"調査する学期\"></div>\n      <label class=\"ap-lbl\" for=\"roText\">ここに貼る：校務の名簿から、番号と氏名の列をコピー（氏名だけでもよい。上から1番、2番…）</label>\n      <textarea id=\"roText\" class=\"ap-in\" spellcheck=\"false\" placeholder=\"例）&#10;1&#9;佐藤 健太&#10;2&#9;鈴木 美咲&#10;…\"></textarea>\n      <div id=\"roPrev\" class=\"ro-prev\" aria-live=\"polite\"></div>\n      <div class=\"row\"><button type=\"button\" id=\"roSave\" class=\"ap-btn main\" data-tier=\"main\">名簿を保存</button></div>\n      </div>\n      <p id=\"roMsg\" class=\"ap-warn\" aria-live=\"polite\"></p>\n      <div class=\"row\"><button type=\"button\" id=\"roClose\" class=\"ap-btn\" data-tier=\"std\">閉じる</button></div>\n    </div>\n  </div>\n\n<script id=\"app-data\" type=\"application/json\"><?!= payload ?></script>\n<script>document.documentElement.lang = 'ja';</script>\n<script>\n(function () {\n'use strict';\nvar WANT = 4;   // Code.gs の SOCIO_VER と同じ値\nvar KEY_TAB = 'socio.app.tab', KEY_TERM = 'socio.app.term', KEY_SORT = 'socio.app.rankSort';\n\nvar D;\ntry { D = JSON.parse(document.getElementById('app-data').textContent || '{}'); } catch (e) { D = { error: '材料を読めませんでした：' + e.message }; }\nvar S = { term: null, tab: 'socio', sort: 'rate', dirty: false, busy: false, stale: {}, mxCur: null };\n\nfunction $(id) { return document.getElementById(id); }\nfunction esc(t) { return String(t == null ? '' : t).replace(/[&<>\"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;' }[c]; }); }\nfunction get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }\nfunction put(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* 保存できない端末ではその回だけ */ } }\nfunction pct(v) { return v == null ? '' : Math.round(v * 100) + '%'; }\nfunction per() { return (D.per || {})[S.term] || null; }\n\nfunction setStatus(html, warn) { var el = $('apStatus'); el.className = 'ap-status' + (warn ? ' warn' : ''); el.innerHTML = html; }\nfunction stamp() {\n  var w = (D.ver !== WANT) ? '⚠ Code.gs と画面の版が違います（Code.gs ' + esc(D.ver) + '／画面 ' + WANT + '）。dist/Code.gs を貼り直してください。\\n' : '';\n  setStatus(w + esc(D.loadedAt || '') + ' に読み込み', !!w);\n}\n\nfunction call(name, args) {\n  return new Promise(function (res, rej) {\n    if (!window.google || !google.script || !google.script.run) return rej(new Error('サーバーにつながっていません'));\n    var r = google.script.run.withSuccessHandler(res).withFailureHandler(rej);\n    if (typeof r[name] !== 'function') return rej(new Error('サーバーに「' + name + '」がありません。dist/Code.gs を貼り直してください。'));\n    r[name].apply(r, args || []);\n  });\n}\n\n/* ---------- 順位 ---------- */\nfunction renderRank() {\n  var p = per();\n  var seg = $('rankSort').querySelectorAll('button');\n  for (var i = 0; i < seg.length; i++) seg[i].setAttribute('aria-checked', seg[i].dataset.v === S.sort ? 'true' : 'false');\n  // 注意は並び順と同じ行に1行で出し、全文は ⚠ で開く（注意の有無で表の位置を動かさない）\n  var ws = p ? p.warnings : [];\n  $('rankWarn').textContent = ws.length ? '⚠ ' + ws[0] + (ws.length > 1 ? '（ほか' + (ws.length - 1) + '件）' : '') : '';\n  $('rankWarnQ').setAttribute('data-tip', ws.length ? '⚠ ' + ws.join('\\n⚠ ') : '');\n  $('rankWarnQ').style.visibility = ws.length ? 'visible' : 'hidden';\n  if (!p || !p.ranking.length) { $('rankBox').innerHTML = '<div class=\"ap-empty\">在籍の児童がいません。「設定」の最大出席番号・除外番号を確かめてください。</div>'; return; }\n  var rows = p.ranking.slice();\n  if (S.sort === 'n') rows.sort(function (a, b) { return a.n - b.n; });\n  var h = '<table class=\"ap-tbl ap-fixed\"><colgroup><col style=\"width:64px\"><col style=\"width:200px\"><col style=\"width:80px\"><col style=\"width:200px\"><col style=\"width:72px\"><col style=\"width:80px\"><col style=\"width:176px\"></colgroup>'\n        + '<thead><tr><th class=\"num\">番号</th><th>氏名</th><th class=\"num\">被指名</th><th>被指名率</th>'\n        + '<th class=\"num\">相互</th><th class=\"num\">指名</th><th>状態</th></tr></thead><tbody>';\n  rows.forEach(function (r) {\n    var cls = r.isolate ? 'iso' : (r.nonresp ? 'non' : '');\n    var w = Math.max(0, Math.min(1, r.rate)) * 100;\n    h += '<tr class=\"' + cls + '\"><td class=\"num\">' + r.n + '</td><td>' + esc(r.name) + '</td><td class=\"num\">' + r.in + '</td>'\n       + '<td><div class=\"ap-bar-cell\"><div class=\"ap-bar-track\"><div class=\"ap-bar-fill\" style=\"width:' + w.toFixed(1) + '%\"></div></div><span class=\"num\">' + pct(r.rate) + '</span></div></td>'\n       + '<td class=\"num\">' + (r.nonresp ? '不明' : r.mutual) + '</td><td class=\"num\">' + (r.nonresp ? '未回答' : r.out) + '</td>'\n       + '<td>' + esc(r.status) + '</td></tr>';\n  });\n  $('rankBox').innerHTML = h + '</tbody></table>';\n}\n\n/* ---------- 関係行列（窓の高さに合わせてマスの大きさを決める） ---------- */\nvar MX = null;   // 描いた行列の材料（押したマスの読みに使う）\nfunction renderMatrix() {\n  var p = per(), box = $('mxBox');\n  if (!p || !p.socio || !p.socio.nodes.length) { box.innerHTML = '<div class=\"ap-empty\">在籍の児童がいません。</div>'; MX = null; mxInfo(); return; }\n  // 行と列は全学期の児童を合わせた並び（関係図の円と同じ）。その学期に在籍していない児童は、灰色の空いた行・列で場所だけ残す\n  // （転出入のある学期に替えても、同じ児童が同じ行・列にいる）\n  var es = {}, by = {}, all = {};\n  p.socio.nodes.forEach(function (n) { by[n.n] = n; });\n  (D.terms || []).forEach(function (t) { var q = (D.per || {})[t]; if (q && q.socio && q.socio.nodes) q.socio.nodes.forEach(function (n) { if (!by[n.n]) all[n.n] = { n: n.n, name: n.name, slot: true }; }); });\n  var nodes = p.socio.nodes.concat(Object.keys(all).map(function (k) { return all[k]; })).sort(function (a, b) { return a.n - b.n; });\n  p.socio.edges.forEach(function (e) { es[e.a + '>' + e.b] = true; if (e.mutual) es[e.b + '>' + e.a] = true; });\n  // 全員が縦に収まる大きさ（14〜32px）。40人を超えるなどで収まらない時だけ、表の中でスクロールする\n  // 人数は全学期でいちばん多い学期で決める（転出入で学期を替えても、マスの大きさが変わらない）\n  var avail = box.clientHeight || 520;\n  var c = Math.max(14, Math.min(32, Math.floor((avail - 2) / (nodes.length + 1))));\n  // 説明（title）はマスごとに持たない。押したマスの読みを表の上の1行に出す（タッチでも読める）。\n  // マウスで指すだけでは変えない（押して選んだマスが、マウスを動かすたびに上書きされるため）\n  var h = '<table class=\"ap-mx\" style=\"--c:' + c + 'px\"><thead><tr><th class=\"corner\">指名↓ 被指名→</th>';\n  nodes.forEach(function (n) { h += '<th' + (n.slot ? ' class=\"xo\"' : n.isolate ? ' class=\"isoh\"' : '') + '>' + n.n + '</th>'; });\n  h += '</tr></thead><tbody>';\n  nodes.forEach(function (r) {\n    var lb = r.n + ' ' + (r.slot ? '（在籍外）' : (r.name || '') + (r.nonresp ? '（未回答）' : ''));\n    h += '<tr><th' + (r.slot ? ' class=\"xo\"' : '') + ' title=\"' + esc(lb) + '\">' + esc(lb) + '</th>';\n    nodes.forEach(function (col) {\n      var k = '', t = '';\n      if (r.slot || col.slot) k = 'xo';\n      else if (r.n === col.n) k = 'dg';\n      else if (r.nonresp) { k = 'nr'; t = '－'; }\n      else if (es[r.n + '>' + col.n] && es[col.n + '>' + r.n]) { k = 'mu'; t = '●'; }\n      else if (es[r.n + '>' + col.n] && col.nonresp) { k = 'ow'; t = '△'; }\n      else if (es[r.n + '>' + col.n]) { k = 'ow'; t = '○'; }\n      h += '<td' + (k ? ' class=\"' + k + '\"' : '') + '>' + t + '</td>';\n    });\n    h += '</tr>';\n  });\n  box.innerHTML = h + '</tbody></table>';\n  MX = { nodes: nodes, by: by, es: es };\n  // 学期を替えても、同じ児童が両方いれば同じマスを示し続ける\n  var cur = S.mxCur;\n  if (cur && (cur.r == null || by[cur.r]) && (cur.c == null || by[cur.c])) mxPick(cur.r, cur.c); else { S.mxCur = null; mxInfo(); }\n}\n\nfunction mxLab(n) { var nd = MX.by[n]; return n + (nd && nd.name ? ' ' + nd.name : ''); }\nfunction mxInfo(html) {\n  $('mxInfo').innerHTML = html || '<span class=\"sub\">マスを押すと、ここに読みを出す</span>';\n}\n// r：行（指名した児童）、c：列（指名された児童）。片方だけなら見出し\nfunction mxPick(r, c) {\n  if (!MX) return;\n  var tb = $('mxBox').querySelector('table'); if (!tb) return;\n  var old = tb.querySelectorAll('.hl, .cur');\n  for (var i = 0; i < old.length; i++) old[i].classList.remove('hl', 'cur');\n  var ri = r == null ? -1 : MX.nodes.findIndex(function (n) { return n.n === r; });\n  var ci = c == null ? -1 : MX.nodes.findIndex(function (n) { return n.n === c; });\n  var rows = tb.rows;   // 0 は見出しの行\n  if (ri >= 0) { var tr = rows[ri + 1]; for (var x = 0; x < tr.cells.length; x++) tr.cells[x].classList.add('hl'); }\n  if (ci >= 0) for (var y = 0; y < rows.length; y++) rows[y].cells[ci + 1].classList.add('hl');\n  if (ri >= 0 && ci >= 0) rows[ri + 1].cells[ci + 1].classList.add('cur');\n  S.mxCur = { r: r, c: c };\n  var info;\n  if (ri >= 0 && ci >= 0) {\n    var a = MX.by[r], b = MX.by[c], ab = MX.es[r + '>' + c], ba = MX.es[c + '>' + r];\n    if (r === c) info = esc(mxLab(r)) + '<span class=\"sub\">（本人）</span>';\n    else if (a.nonresp) info = esc(mxLab(r)) + ' は未回答<span class=\"sub\">（指名は分からない）</span>';\n    else {\n      var what = (ab && ba) ? '相互' : ab ? (b.nonresp ? '挙げた（相手が未回答なので相互かは分からない）' : '一方向（挙げたが、挙げられていない）')\n               : ba ? '挙げていない（' + esc(mxLab(c)) + ' からは挙げられている）' : '挙げていない';\n      info = esc(mxLab(r)) + ' → ' + esc(mxLab(c)) + '：' + what;\n    }\n  } else {\n    var n = MX.by[ri >= 0 ? r : c];\n    info = esc(mxLab(n.n)) + '：被指名 ' + n.in + '人・'\n         + (n.nonresp ? '未回答（指名と相互は分からない）' : '指名 ' + n.out + '人・相互 ' + n.mutual + '人');\n  }\n  mxInfo(info);\n}\nfunction mxTarget(el) {\n  var cell = el && el.closest ? el.closest('td, th') : null;\n  if (!cell || !MX || cell.classList.contains('corner')) return null;\n  var tr = cell.parentNode, inHead = tr.parentNode.tagName === 'THEAD';\n  var ci = cell.cellIndex - 1, ri = tr.sectionRowIndex;\n  var ok = function (i) { return i >= 0 && !MX.nodes[i].slot; };   // 在籍外の行・列は押しても何もしない\n  if (inHead) return ok(ci) ? { r: null, c: MX.nodes[ci].n } : null;\n  if (!ok(ri)) return null;\n  if (ci < 0) return { r: MX.nodes[ri].n, c: null };\n  return ok(ci) ? { r: MX.nodes[ri].n, c: MX.nodes[ci].n } : null;\n}\n\n/* ---------- 推移 ---------- */\nfunction spark(vals, max) {\n  var W = 96, H = 20, n = vals.length, pts = [];   // 高さを詰めて、表に見える行を増やす\n  vals.forEach(function (v, i) {\n    if (v == null) return;\n    var x = n > 1 ? 5 + (W - 10) * i / (n - 1) : W / 2, y = H - 4 - (H - 7) * (max ? v / max : 0);\n    pts.push([x, y, v, i]);\n  });\n  var s = '<svg class=\"ap-spark\" width=\"' + W + '\" height=\"' + H + '\" viewBox=\"0 0 ' + W + ' ' + H + '\" aria-hidden=\"true\">'\n        + '<line x1=\"0\" y1=\"' + (H - 4) + '\" x2=\"' + W + '\" y2=\"' + (H - 4) + '\"/>';\n  if (pts.length > 1) s += '<polyline points=\"' + pts.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' ') + '\"/>';\n  pts.forEach(function (p) { s += '<circle cx=\"' + p[0].toFixed(1) + '\" cy=\"' + p[1].toFixed(1) + '\" r=\"3.5\"><title>' + esc(D.change.terms[p[3]] + '：' + pct(p[2])) + '</title></circle>'; });\n  return s + '</svg>';\n}\n\nfunction renderChange() {\n  var box = $('chgBox'), c = D.change;\n  if (!c) { box.innerHTML = '<div class=\"ap-empty\">推移には「設定」に2学期以上が必要です。</div>'; return; }\n  var nm = {}; c.rates.forEach(function (r) { nm[r.n] = r.name; });\n  var lab = function (n) { return n + (nm[n] ? ' ' + nm[n] : ''); };\n  var list = function (a) { return a.length ? esc(a.map(lab).join('、')) : 'なし'; };\n  var strs = function (a) { return a.length ? a.map(esc).join('<br>') : 'なし'; };   // 相互のペアは1行に1組\n  var reason = {};\n  c.newlyIso.forEach(function (n) { reason[n] = '被指名ゼロになった'; });\n  c.recovered.forEach(function (n) { reason[n] = '被指名ゼロから抜けた'; });\n  c.persistIso.forEach(function (n) { reason[n] = '全学期で被指名ゼロ'; });\n  c.watch.forEach(function (n) { if (!reason[n]) reason[n] = '変動が大きい'; });\n\n  var L = '<div class=\"ap-card\"><h3>指名の総数</h3><table class=\"ap-tbl\"><thead><tr><th>学期</th><th class=\"num\">回答者</th><th class=\"num\">総指名</th><th class=\"num\">平均</th></tr></thead><tbody>';\n  c.totals.forEach(function (t) { L += '<tr><td>' + esc(t.name) + '</td><td class=\"num\">' + t.R + '／' + t.N + '</td><td class=\"num\">' + t.total + '</td><td class=\"num\">' + t.mean + '</td></tr>'; });\n  // ぶれの有無にかかわらず1行を置く（下のカードの位置を動かさない）\n  L += '</tbody></table>' + (c.meanWarn ? '<p class=\"ap-warn ap-line2\">⚠ 平均指名数が学期間で3割以上ぶれています。個々の推移は割り引いて読む。</p>'\n    : '<p class=\"ap-note ap-line2\">平均指名数の学期間のぶれは3割未満（推移をそのまま比べてよい）。</p>') + '</div>';\n  L += '<div class=\"ap-card\"><h3>直近2学期の変化（' + esc(c.prevName) + '→' + esc(c.lastName) + '）</h3><dl>'\n     + '<dt>被指名ゼロになった</dt><dd class=\"' + (c.newlyIso.length ? 'warn' : '') + '\">' + list(c.newlyIso) + '</dd>'\n     + '<dt>被指名ゼロから抜けた</dt><dd>' + list(c.recovered) + '</dd>'\n     + '<dt>全学期で被指名ゼロ</dt><dd class=\"' + (c.persistIso.length ? 'warn' : '') + '\">' + list(c.persistIso) + '</dd>'\n     + '<dt>新しい相互</dt><dd>' + strs(c.gained) + '</dd>'\n     + '<dt>消えた相互</dt><dd>' + strs(c.lost) + '</dd>'\n     + (c.unknown.length ? '<dt>判定できない</dt><dd>' + strs(c.unknown) + '</dd>' : '')\n     + (c.nonresp.length ? '<dt>未回答</dt><dd>' + esc(c.nonresp.map(function (x) { return x.name + '：' + x.nums.map(lab).join('、'); }).join('／')) + '</dd>' : '')\n     + '</dl>' + (c.warnings.length ? '<p class=\"ap-warn\">⚠ ' + esc(c.warnings.join('\\n⚠ ')) + '</p>' : '') + '</div>';\n\n  var max = 0; c.rates.forEach(function (r) { r.vals.forEach(function (v) { if (v != null && v > max) max = v; }); });\n  var R = '<table class=\"ap-tbl ap-chg-tbl\"><thead><tr><th class=\"num\">番号</th><th>氏名</th>';\n  c.terms.forEach(function (t) { R += '<th class=\"num\">' + esc(t) + '</th>'; });\n  R += '<th class=\"num\">変化</th><th>推移</th><th>注目</th></tr></thead><tbody>';\n  var k = c.terms.length;\n  c.rates.forEach(function (r) {\n    var a = r.vals[k - 2], b = r.vals[k - 1];\n    var d = (a != null && b != null) ? Math.round((b - a) * 100) : null;\n    R += '<tr class=\"' + (reason[r.n] ? 'watch' : '') + '\"><td class=\"num\">' + r.n + '</td><td>' + esc(r.name) + '</td>';\n    r.vals.forEach(function (v) { R += '<td class=\"num\">' + pct(v) + '</td>'; });\n    R += '<td class=\"num\">' + (d == null ? '' : (d > 0 ? '+' : d < 0 ? '−' : '±') + Math.abs(d) + 'pt') + '</td>'\n       + '<td>' + spark(r.vals, max) + '</td><td>' + (reason[r.n] ? '<span class=\"ap-tag\">' + esc(reason[r.n]) + '</span>' : '') + '</td></tr>';\n  });\n  R += '</tbody></table>';\n  box.innerHTML = '<div class=\"ap-chg\"><div class=\"ap-chg-l\">' + L + '</div>'\n    + '<div class=\"ap-pad\" style=\"padding:0\"><div class=\"ap-tools\" style=\"gap:0\"><b style=\"font-size:15px\">被指名率の推移</b><button type=\"button\" class=\"q\" data-tier=\"small\" aria-label=\"推移の説明\" data-tip=\"推移の線は全員同じ目盛り。行の左の太い印と右の文字＝注目の児童。&#10;判定できない相互＝どちらかの学期で片方が未回答。\">？</button></div><div class=\"ap-scroll\">' + R + '</div></div></div>';\n}\n\n/* ---------- 学期・タブ ---------- */\n// 見えている画面だけを描く。学期・材料が変わったら印（stale）を付け、その画面を開いた時に描く\nvar TERM_VIEWS = ['entry', 'socio', 'rank', 'matrix', 'more'];   // 設定は学期によらない（読み直した時だけ描き直す）\nfunction draw(t) {\n  var p = per();\n  if (t === 'entry' && window.EntryView) { S.entryTerm = S.term; EntryView.mount(entryWithSlots(p), {\n    onSaved: function () { S.dirty = true; refreshGuide(); },\n    // 最初の入力が終わった時は、手順を閉じた知らせ（関係図へ）を残す\n    onDone: function () { refreshGuide(); if (S.justFinished) S.justFinished = false; else notice('最後の児童まで保存しました。ほかのタブを開くと結果を読み直します。'); }\n  }); }\n  else if (t === 'socio' && window.SocioGramView) SocioGramView.mount(p && p.socio ? p.socio : { ver: D.ver }, socioCtx());\n  else if (t === 'rank') renderRank();\n  else if (t === 'matrix') renderMatrix();\n  else if (t === 'change') renderChange();\n  else if (t === 'setting') renderSetting();\n  else if (t === 'more' && window.AnalysisView) AnalysisView.mount(D, { term: function () { return S.term; }, onSub: syncTerm });\n  S.stale[t] = false;\n}\n// 入力の名前の並び：全学期の児童を合わせた番号の順に置き、その学期に在籍していない児童は「在籍外」の空いた場所にする\n// （転出入のある学期に替えても、同じ児童が同じ場所にいる。名前を押す手が覚えた位置を崩さない）\nfunction entryWithSlots(p) {\n  var e = p ? p.entry : { ver: D.ver, kids: [] }, have = {}, slots = {};\n  (e.kids || []).forEach(function (k) { have[k.n] = true; });\n  (D.terms || []).forEach(function (t) { var q = (D.per || {})[t]; ((q && q.entry && q.entry.kids) || []).forEach(function (k) { if (!have[k.n]) slots[k.n] = true; }); });\n  var out = {}; Object.keys(e).forEach(function (k) { out[k] = e[k]; });\n  out.slots = Object.keys(slots).map(Number);\n  return out;\n}\n// 関係図に全学期を渡す（学期を並べる・めくる）。学期の切り替えは上の段の学期と同じ道を通す\nfunction socioCtx() {\n  var terms = (D.terms || []).map(function (t) { var q = (D.per || {})[t]; return { name: t, socio: q && q.socio }; })\n    .filter(function (x) { return x.socio && x.socio.nodes && x.socio.nodes.length; });\n  return { terms: terms, term: S.term, onTerm: goTerm, makeAnon: makeAnon };\n}\nfunction goTerm(t) { S.term = t; put(KEY_TERM, t); markTerm(t); mountTerm(); }\nfunction mountTerm(all) {\n  TERM_VIEWS.concat(all ? ['change', 'setting'] : []).forEach(function (t) { S.stale[t] = true; });\n  draw(S.tab);\n  refreshUI();\n}\n\nfunction showTab(t) {\n  S.tab = t; put(KEY_TAB, t);\n  var map = { entry: 'vEntry', socio: 'vSocio', rank: 'vRank', matrix: 'vMatrix', change: 'vChange', more: 'vMore', setting: 'vSetting' };\n  Object.keys(map).forEach(function (k) { $(map[k]).hidden = (k !== t); });\n  var bs = document.querySelectorAll('.ap-tabs button');\n  for (var i = 0; i < bs.length; i++) bs[i].setAttribute('aria-selected', bs[i].dataset.tab === t ? 'true' : 'false');\n  if (S.stale[t] !== false) draw(t);\n  syncTerm();\n  refreshUI();\n}\n// 変容と分析の「学級」は全学期をまとめて見るので、学期は選べない（選んでも何も変わらない部品を押させない）\nfunction syncTerm() {\n  var all = S.tab === 'change' || S.tab === 'setting' || (S.tab === 'more' && window.AnalysisView && !AnalysisView.usesTerm());\n  var tb = $('apTerm').querySelectorAll('button');\n  for (var i = 0; i < tb.length; i++) tb[i].disabled = all;\n  $('apTerm').classList.toggle('off', all);\n  syncStep();\n  $('apTerm').title = all ? (S.tab === 'setting' ? '設定は学期によりません（転入・転出の学期は下で選ぶ）' : 'この画面は全学期をまとめて見ます') : '';\n}\n\n// 入力の画面から離れる時：いまの児童を保存し、保存があれば全体を読み直してから進む\nfunction leaveEntry(then) {\n  if (S.tab !== 'entry' || !window.EntryView) return then();\n  setStatus('保存を待っています<span class=\"ldots\" aria-hidden=\"true\"></span>');\n  EntryView.flush().then(function () { if (S.dirty) reload(then); else { stamp(); then(); } });\n}\n\nfunction reload(then) {\n  if (S.busy) return;\n  S.busy = true; $('apReload').disabled = true;\n  setStatus('読み込み中<span class=\"ldots\" aria-hidden=\"true\"></span>');\n  call('apiLoad').then(function (d) {\n    S.busy = false; $('apReload').disabled = false;\n    D = d; S.dirty = false;\n    if (D.terms.indexOf(S.term) < 0) S.term = D.terms[D.terms.length - 1] || null;\n    afterData();\n    if (then) then();\n  }, function (err) {\n    S.busy = false; $('apReload').disabled = false;\n    setStatus('読み込めませんでした：' + esc(err && err.message ? err.message : err), true);\n  });\n}\n\n// 3回まで：回を並べたピル。4回以上：◀ 今の回 ▾ ▶（全回は中央の一覧から）\nfunction manyTerms() { return (D.terms || []).length > 3; }\nfunction markTerm(t) {\n  var seg = $('apTerm');\n  if (seg.classList.contains('many')) {\n    var ts = D.terms || [], i = ts.indexOf(t);\n    $('tmSel').value = t; $('tmCur').textContent = t + ' ▾';\n    $('tmPrev').dataset.v = ts[i - 1] || ''; $('tmNext').dataset.v = ts[i + 1] || '';\n    $('tmPrev').setAttribute('aria-label', i > 0 ? '前の回（' + ts[i - 1] + '）' : '前の回はありません');\n    $('tmNext').setAttribute('aria-label', i < ts.length - 1 ? '次の回（' + ts[i + 1] + '）' : '次の回はありません');\n    syncStep();\n    return;\n  }\n  var bs = seg.querySelectorAll('button');\n  for (var k = 0; k < bs.length; k++) bs[k].setAttribute('aria-checked', bs[k].dataset.v === t ? 'true' : 'false');\n}\n// ◀▶ は端で押せない（最後の次に最初へ戻すと、どこにいるか分からなくなる）。全回をまとめて見る画面では全部押せない\nfunction syncStep() {\n  var seg = $('apTerm'); if (!seg.classList.contains('many')) return;\n  var off = seg.classList.contains('off');\n  $('tmPrev').disabled = off || !$('tmPrev').dataset.v; $('tmNext').disabled = off || !$('tmNext').dataset.v; $('tmSel').disabled = off;\n}\nfunction buildTerms() {\n  var seg = $('apTerm'); seg.innerHTML = '';\n  seg.classList.toggle('many', manyTerms());\n  if (manyTerms()) {\n    seg.innerHTML = '<button type=\"button\" class=\"st\" id=\"tmPrev\"><span>◀</span></button>'\n      + '<label class=\"mid\"><span id=\"tmCur\"></span><select id=\"tmSel\" aria-label=\"学期の一覧\">'\n      + D.terms.map(function (t) { return '<option value=\"' + esc(t) + '\">' + esc(t) + '</option>'; }).join('') + '</select></label>'\n      + '<button type=\"button\" class=\"st\" id=\"tmNext\"><span>▶</span></button>';\n  } else (D.terms || []).forEach(function (t) {\n    var b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'radio'); b.dataset.v = t; b.setAttribute('aria-label', t); b.innerHTML = '<span>' + esc(t) + '</span>'; seg.appendChild(b);\n  });\n  seg.setAttribute('role', manyTerms() ? 'group' : 'radiogroup');\n  markTerm(S.term);\n  if (S.booted) syncTerm();\n  if (D.sheetUrl) $('apSheet').href = D.sheetUrl;\n}\n\n/* ---------- 最初の画面（使う人のシートを決める） ---------- */\nfunction showSetup() {\n  $('apSetup').hidden = false;\n  $('suNote').textContent = D.note || '';\n  $('suClose').hidden = !D.sheetUrl;\n  $('suMsg').textContent = '';\n  renderGuide($('suGuide'), true);\n}\nfunction afterData() { buildTerms(); mountTerm(true); stamp(); syncLabels(); }\nfunction setupDone(d) {\n  D = d; D.setup = false;\n  $('apSetup').hidden = true;\n  if (S.booted) afterData(); else boot();\n  if (!rosterKids()) { notice('シートを作りました。次は名簿を貼ります。'); openRoster(); }\n  else notice('シートを決めました。');\n}\n\n/* ---------- 知らせの帯（1行。ボタンを添えられる。× で閉じる） ---------- */\nfunction notice(text, opt) {\n  opt = opt || {};\n  $('ntTxt').textContent = text;\n  var bx = $('ntBtns'); bx.innerHTML = '';\n  (opt.btns || []).forEach(function (b, i) {\n    var el = document.createElement('button'); el.type = 'button'; el.className = 'ap-btn' + (i === 0 ? ' main' : ''); el.textContent = b[0];\n    el.addEventListener('click', function () { $('apNotice').hidden = true; b[1](); });\n    bx.appendChild(el);\n  });\n  $('apNotice').className = opt.warn ? 'warn' : '';\n  $('apNotice').hidden = false;\n}\n$('ntX').addEventListener('click', function () { $('apNotice').hidden = true; });\n\n/* ---------- 入力の進み（手順の案内とデータが無い時の案内が使う） ---------- */\n// 名簿に氏名のある学期の児童（無ければ null）\n// 最後の学期（名前のあるもの）を使う：名簿を直す時の下書きは、いちばん新しい在籍から作る\nfunction rosterKids() {\n  var out = null;\n  (D.terms || []).forEach(function (t) { var q = (D.per || {})[t]; if (q && q.entry && (q.entry.kids || []).some(function (k) { return k.name; })) out = q.entry.kids; });\n  return out;\n}\n// その学期の「入力済／在籍」。入力の画面で見ている学期は、画面の中の保存の状態で数える（保存するたびに進む）\nfunction termCount(t) {\n  if (S.entryTerm === t && window.__entry && window.__entry.state) {\n    var sv = window.__entry.state().saved || {}, ks = Object.keys(sv);\n    if (ks.length) return { done: ks.filter(function (k) { return sv[k].status !== 'empty'; }).length, total: ks.length };\n  }\n  var q = (D.per || {})[t], e = q && q.entry;\n  if (!e) return { done: 0, total: 0 };\n  var done = (e.kids || []).filter(function (k) {\n    return (e.nonresp || []).indexOf(k.n) >= 0 || ((e.rows || {})[k.n] || []).length || (e.answered || {})[k.n];\n  }).length;\n  return { done: done, total: (e.kids || []).length };\n}\nfunction anyInput() { return (D.terms || []).some(function (t) { return termCount(t).done > 0; }); }\n// 最初の入力が終わった＝どれかの学期で、在籍の全員が入力済（欠席・0人を含む）\n// 一度終わったら、転入で在籍が増えても手順を出し直さない（シートごとに端末に覚える）\nfunction firstDone() {\n  if (get('socio.guide.done.' + (D.sheetUrl || '')) === '1') return true;\n  var done = (D.terms || []).some(function (t) { var c = termCount(t); return c.total > 0 && c.done === c.total; });\n  if (done && D.sheetUrl) put('socio.guide.done.' + D.sheetUrl, '1');\n  return done;\n}\nfunction paperKey() { return 'socio.paper.' + (D.sheetUrl || ''); }\n\nfunction goEntry() { if (S.tab !== 'entry') showTab('entry'); }\n\n/* ---------- はじめての手順（横長の手順を縦に積む。最初の入力が終わるまで右に常に出す） ---------- */\nfunction guideSteps() {\n  var hasSheet = !!D.sheetUrl, kids = rosterKids(), named = kids ? kids.filter(function (k) { return k.name; }).length : 0;\n  var paper = anyInput() || get(paperKey()) === '1';\n  var c = S.term ? termCount(S.term) : { done: 0, total: 0 };\n  return [\n    { t: '分析用のシートを作る', sub: hasSheet ? '自分のドライブに作りました' : '「新しく作る」を押す（ほかの先生からは見えない）', done: hasSheet },\n    { t: '名簿を貼る', sub: kids ? named + '人・' + (S.term || '') : '校務の名簿から、番号と氏名をコピーして貼る', done: !!kids,\n      act: hasSheet && !kids ? ['名簿を貼る', openRoster] : null },\n    { t: '紙で調査する', sub: '「仲の良い友だち」を紙に書いてもらう（何人書いてもよい・記名）', done: paper,\n      act: kids && !paper ? ['紙が集まった', function () { put(paperKey(), '1'); goEntry(); refreshGuide(); }] : null },\n    { t: '指名を入力する', sub: (S.term ? S.term + '：' + c.done + '／' + c.total + '人' : '') + (S.tab === 'entry' && paper ? '\\n紙を番号順に重ね、名前を押して「保存して次へ」。欠席は「欠席」、0人は「0人」' : ''), done: false,\n      act: paper && S.tab !== 'entry' ? ['入力へ', goEntry] : null },\n    { t: '関係図を見る', sub: '全員の入力が終わると、この手順は閉じます', done: false }\n  ];\n}\nfunction renderGuide(list, compact) {\n  var steps = guideSteps(), now = -1;\n  for (var i = 0; i < steps.length; i++) if (!steps[i].done) { now = i; break; }\n  list.innerHTML = '';\n  steps.forEach(function (st, i) {\n    var li = document.createElement('li');\n    var cls = st.done ? 'is-done' : (i === now ? 'is-now' : 'is-todo');\n    li.className = 'gd-node ' + cls;\n    var num = document.createElement('span'); num.className = 'gd-num'; num.textContent = st.done ? '✓' : String(i + 1);\n    num.setAttribute('aria-hidden', 'true');\n    var body = document.createElement('div'); body.className = 'gd-body';\n    var b = document.createElement('b'); b.textContent = st.t;\n    if (cls === 'is-now') { var tag = document.createElement('span'); tag.className = 'gd-tag'; tag.textContent = 'いま'; b.appendChild(tag); }\n    if (st.done) { var dn = document.createElement('span'); dn.className = 'gd-sub'; }\n    var sub = document.createElement('span'); sub.className = 'gd-sub'; sub.style.whiteSpace = 'pre-wrap';\n    sub.textContent = (st.done ? '済：' : '') + st.sub;\n    body.appendChild(b); body.appendChild(sub);\n    li.setAttribute('aria-label', (i + 1) + '. ' + st.t + (st.done ? '（済）' : i === now ? '（いま）' : ''));\n    li.appendChild(num); li.appendChild(body);\n    if (st.act && i === now && !compact) {\n      var bt = document.createElement('button'); bt.type = 'button'; bt.className = 'ap-btn main'; bt.textContent = st.act[0];\n      bt.addEventListener('click', st.act[1]); li.appendChild(bt);\n    }\n    list.appendChild(li);\n  });\n}\nfunction refreshGuide() {\n  if (!S.booted) return;\n  var show = !D.error && !firstDone();\n  var was = document.body.classList.contains('guide');\n  document.body.classList.toggle('guide', show);\n  $('apGuide').hidden = !show;\n  if (show) renderGuide($('gdList'));\n  if (!$('apRoster').hidden) syncRoGuide();\n  if (was !== show) window.dispatchEvent(new Event('resize'));\n  if (was && !show) S.justFinished = true;\n  if (was && !show) notice('最初の入力が終わりました。結果は「関係図」「順位」などで見られます。', { btns: [['関係図へ', function () { leaveEntry(function () { showTab('socio'); }); }]] });\n}\n$('gdMini').addEventListener('click', function () {\n  var on = !document.body.classList.contains('gd-mini');\n  document.body.classList.toggle('gd-mini', on); put('socio.guide.mini', on ? '1' : '');\n  $('gdMini').textContent = on ? 'すべて出す' : '小さくする';\n});\nif (get('socio.guide.mini') === '1') { document.body.classList.add('gd-mini'); $('gdMini').textContent = 'すべて出す'; }\n\n/* ---------- データが無い時の案内（名簿が無い／その学期の指名が無い） ---------- */\nfunction refreshEmpty() {\n  var t = S.tab, m = null;\n  if (!D.error && !rosterKids() && t !== 'change' && t !== 'setting') {\n    m = { h: '名簿がまだありません', p: '名簿（番号と氏名）を貼ると、入力と結果の画面が使えます。', b: '名簿を貼る', f: openRoster };\n  } else if ((['socio', 'rank', 'matrix'].indexOf(t) >= 0 && S.term && termCount(S.term).done === 0) || (t === 'more' && !anyInput())) {\n    m = { h: (S.term || '') + 'の指名がまだありません', p: '紙の調査を「入力」で入れると、ここに結果が出ます。', b: '入力へ', f: goEntry };\n  }\n  $('apEmpty').hidden = !m;\n  if (!m) return;\n  $('emTitle').textContent = m.h; $('emText').textContent = m.p; $('emBtn').textContent = m.b;\n  $('emBtn').onclick = m.f;\n}\nfunction refreshUI() { if (!S.booted) return; refreshGuide(); refreshEmpty(); }\n\n/* ---------- 名簿を貼る ---------- */\n// サーバーの parseRosterText_ と同じ読み方（保存の前に、番号と氏名の対応を見せる。保存ではサーバーがもう一度確かめる）\nfunction parseRoster(text) {\n  var lines = String(text || '').split(/\\r?\\n/).map(function (l) { return l.replace(/\\u3000+$/, '').trim(); }).filter(function (l) { return l; });\n  var rows = [], seen = {}, seq = 0, z = function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); };\n  for (var i = 0; i < lines.length; i++) {\n    var cells = lines[i].split('\\t').map(function (c) { return c.trim(); }).filter(function (c) { return c !== ''; });\n    if (cells.length === 1) { var m = /^([0-9０-９]+)[\\s.．、,，:：)）番]+(.+)$/.exec(cells[0]); if (m) cells = [m[1], m[2]]; }\n    var isNum = function (c) { return /^[0-9０-９]+$/.test(c); };\n    var num = isNum(cells[0]) ? parseInt(cells[0].replace(/[０-９]/g, z), 10) : null;\n    var name = (num == null ? cells[0] : (cells.slice(1).filter(function (c) { return !isNum(c); })[0])) || '';\n    if (/^(出席)?番号$|^No\\.?$/i.test(cells[0]) || /^(氏名|名前|児童名|なまえ)$/.test(name)) continue;\n    if (!name) continue;\n    var n = num != null ? num : ++seq;\n    if (num != null) seq = num;\n    if (!(n >= 1 && n <= 60)) return { error: n + '番：番号は1〜60で書いてください。' };\n    if (seen[n]) return { error: n + '番が2回あります（' + seen[n] + '・' + name + '）。' };\n    seen[n] = name; rows.push({ n: n, name: name.replace(/\\s+/g, ' ') });\n  }\n  if (!rows.length) return { error: '' };\n  rows.sort(function (a, b) { return a.n - b.n; });\n  var max = rows[rows.length - 1].n, missing = [];\n  for (var k = 1; k <= max; k++) if (!seen[k]) missing.push(k);\n  return { rows: rows, max: max, missing: missing };\n}\nvar UNIT_TERMS = { '学期': ['1学期', '2学期', '3学期'], '月': ['4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月', '1月', '2月', '3月'] };\nfunction unit() { return D && D.unit === '月' ? '月' : '学期'; }\nfunction unitTerms() { return UNIT_TERMS[unit()]; }\nfunction termRank(t) { var a = UNIT_TERMS['学期'].indexOf(t); if (a >= 0) return a; var b = UNIT_TERMS['月'].indexOf(t); return b >= 0 ? b : Infinity; }\nfunction termByMonth() { var mo = new Date().getMonth() + 1; return unit() === '月' ? mo + '月' : mo <= 3 ? '3学期' : mo <= 8 ? '1学期' : '2学期'; }\n// 学期・月を選ぶ区切り（名簿を貼る・転入・転出・回を足す）。月は 6列×2段\nfunction fillTermSeg(el, ops, value) {\n  el.classList.toggle('months', ops.length > 3);\n  el.style.setProperty('--n', Math.min(ops.length, 6));\n  el.innerHTML = ops.map(function (t) {\n    return '<button type=\"button\" role=\"radio\" data-v=\"' + esc(t) + '\" aria-checked=\"' + (t === value) + '\">' + esc(t)\n      + ((D.terms || []).indexOf(t) < 0 && el.id !== 'roTerm' && el.id !== 'stAdd' ? '<br><small>まだ無い</small>' : '') + '</button>';\n  }).join('');\n}\n/* 月ごとの時は、画面の「学期」という語を「回」に読み替える（項目名・説明・？の文）。月の名前に「学期」は入らないので、\n   語だけが替わる。data-nolabel の中（区切りを選ぶ所）は替えない。学期ごとに戻した時は元の文に戻す */\nvar LABEL_ATTRS = ['aria-label', 'title', 'data-tip', 'placeholder'], ORIG_TEXT = new WeakMap(), labelObs = null;\nfunction relabelTree(root, on) {\n  var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), n;\n  while ((n = w.nextNode())) {\n    if (on) { if (n.nodeValue.indexOf('学期') >= 0 && !(n.parentNode && n.parentNode.closest && n.parentNode.closest('[data-nolabel]'))) { if (!ORIG_TEXT.has(n)) ORIG_TEXT.set(n, n.nodeValue); n.nodeValue = n.nodeValue.replace(/学期/g, '回'); } }\n    else if (ORIG_TEXT.has(n)) { n.nodeValue = ORIG_TEXT.get(n); ORIG_TEXT.delete(n); }\n  }\n  var els = root.querySelectorAll ? root.querySelectorAll('[aria-label],[title],[data-tip],[placeholder]') : [];\n  for (var i = 0; i < els.length; i++) LABEL_ATTRS.forEach(function (a) {\n    var e = els[i], v = e.getAttribute(a); if (v == null) return;\n    if (on && v.indexOf('学期') >= 0 && !e.closest('[data-nolabel]')) { e.setAttribute('data-o-' + a, v); e.setAttribute(a, v.replace(/学期/g, '回')); }\n    else if (!on && e.hasAttribute('data-o-' + a)) { e.setAttribute(a, e.getAttribute('data-o-' + a)); e.removeAttribute('data-o-' + a); }\n  });\n}\nfunction syncLabels() {\n  var on = unit() === '月';\n  if (labelObs) { labelObs.disconnect(); labelObs = null; }\n  relabelTree(document.body, on);\n  if (!on) return;\n  labelObs = new MutationObserver(function (ms) {\n    labelObs.disconnect();\n    ms.forEach(function (m) {\n      if (m.type === 'characterData') relabelTree(m.target.parentNode || document.body, true);\n      else if (m.type === 'attributes') relabelTree(m.target.parentNode || document.body, true);\n      else for (var i = 0; i < m.addedNodes.length; i++) { var a = m.addedNodes[i]; if (a.nodeType === 3) relabelTree(a.parentNode || document.body, true); else if (a.nodeType === 1) relabelTree(a, true); }\n    });\n    labelObs.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: LABEL_ATTRS });\n  });\n  labelObs.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: LABEL_ATTRS });\n}\nfunction roTerm(v) {\n  var bs = $('roTerm').querySelectorAll('button');\n  for (var i = 0; i < bs.length; i++) bs[i].setAttribute('aria-checked', bs[i].dataset.v === v ? 'true' : 'false');\n  S.roTerm = v;\n}\nfunction roPreview() {\n  var r = parseRoster($('roText').value), el = $('roPrev');\n  el.className = 'ro-prev' + (r.error ? ' warn' : '');\n  if (r.error != null) { el.textContent = r.error || '貼ると、ここに読み取った番号と氏名が出ます。'; $('roSave').disabled = true; return; }\n  var show = r.rows.length <= 6 ? r.rows : r.rows.slice(0, 3).concat([null]).concat(r.rows.slice(-2));\n  el.textContent = r.rows.length + '人を読み取りました（1〜' + r.max + '番）：'\n    + show.map(function (x) { return x ? x.n + ' ' + x.name : '…'; }).join('、')\n    + (r.missing.length ? '\\n名簿に無い番号（欠番・転出として除く）：' + r.missing.join('、') : '');\n  $('roSave').disabled = false;\n}\n/* ---------- 転入・転出 ----------\n   児童ごとに「どの学期から」を記録する（名簿の K・L 列）。設定の除外番号は書き換えない */\n// 選べる学期：今ある学期と、まだ無い標準の学期（1〜3学期の学校なら順に並べる）\n// まだ無い学期は「今ある学期より後」だけ（サーバーは設定に無い学期を次の学期とみなす。前の学期を選ばせない）\nfunction termOptions() {\n  var ts = (D.terms || []).slice(), last = -1;\n  var std = unitTerms();\n  ts.forEach(function (t) { last = Math.max(last, std.indexOf(t)); });\n  std.slice(last + 1).forEach(function (t) { if (ts.indexOf(t) < 0) ts.push(t); });\n  return ts;\n}\nfunction termSeg(el, key, value, after) {\n  fillTermSeg(el, termOptions(), value);\n  S[key] = value;\n  el.onclick = function (e) {\n    var b = e.target.closest('button'); if (!b) return;\n    S[key] = b.dataset.v;\n    var bs = el.querySelectorAll('button');\n    for (var i = 0; i < bs.length; i++) bs[i].setAttribute('aria-checked', bs[i] === b ? 'true' : 'false');\n    after();\n  };\n}\nfunction nextNumber() {\n  var m = 0;\n  (D.roster || []).forEach(function (r) { m = Math.max(m, r.n); });\n  (D.terms || []).forEach(function (t) { var q = (D.per || {})[t]; if (q && q.entry) (q.entry.kids || []).forEach(function (k) { m = Math.max(m, k.n); }); });\n  return m + 1;\n}\nfunction hasInputFrom(n, term) {\n  var ts = D.terms || [], i0 = ts.indexOf(term);\n  if (i0 < 0) return false;\n  return ts.slice(i0).some(function (t) { var e = ((D.per || {})[t] || {}).entry || {}; return ((e.rows || {})[n] || []).length || (e.answered || {})[n]; });\n}\nfunction tiPreview() {\n  var nm = $('tiName').value.trim(), t = S.tiTerm, future = (D.terms || []).indexOf(t) < 0;\n  $('tiPrev').textContent = '番号：' + nextNumber() + '（名簿のいちばん後ろの次。転出した児童の番号は使い回さない）\\n'\n    + (nm ? nm + ' を ' : '') + t + 'から在籍にします。' + t + 'より前の学期の結果には出ません。'\n    + (future ? '\\n' + t + 'はまだありません。名簿を貼って' + t + 'を作ると、そこから入ります。' : '');\n  $('tiSave').disabled = !nm;\n}\nfunction toPreview() {\n  var n = parseInt($('toKid').value, 10), t = S.toTerm;\n  if (!n) { $('toPrev').textContent = '児童を選んでください。'; $('toPrev').className = 'ro-prev'; $('toSave').disabled = true; return; }\n  var r = (D.roster || []).filter(function (x) { return x.n === n; })[0] || { name: '' };\n  var used = hasInputFrom(n, t);\n  $('toPrev').className = 'ro-prev' + (used ? ' warn' : '');\n  $('toPrev').textContent = n + ' ' + r.name + ' を ' + t + 'から外します。入力・結果に出なくなります。' + t + 'より前の学期の結果は残ります。'\n    + ((D.terms || []).indexOf(t) < 0 ? '\\n' + t + 'はまだありません。作った時から外れます。' : '')\n    + (used ? '\\n⚠ ' + t + '以後に入力済みの指名は、集計から外れます（シートには残るので、取り消せば戻ります）。' : '');\n  $('toSave').disabled = false;\n}\nfunction renderRoLog() {\n  var moved = (D.roster || []).filter(function (r) { return r.tin || r.tout; });\n  var el = $('roLog');\n  el.hidden = !moved.length;\n  if (!moved.length) { el.innerHTML = ''; return; }\n  el.innerHTML = '<h3>出入りの記録</h3>' + moved.map(function (r) {\n    var rows = [];\n    if (r.tin) rows.push('<div class=\"it\"><span>' + r.n + ' ' + esc(r.name) + '：' + esc(r.tin) + 'から転入（取り消すと名簿から消す）</span><button type=\"button\" class=\"ap-btn\" data-undo=\"in\" data-n=\"' + r.n + '\">取り消す</button></div>');\n    if (r.tout) rows.push('<div class=\"it\"><span>' + r.n + ' ' + esc(r.name) + '：' + esc(r.tout) + 'から転出</span><button type=\"button\" class=\"ap-btn\" data-undo=\"out\" data-n=\"' + r.n + '\">取り消す</button></div>');\n    return rows.join('');\n  }).join('');\n}\nfunction stMode(m) {\n  S.stMode = m;\n  var bs = $('stMode').querySelectorAll('button');\n  for (var i = 0; i < bs.length; i++) bs[i].setAttribute('aria-checked', bs[i].dataset.v === m ? 'true' : 'false');\n  $('roIn').hidden = m !== 'in'; $('roOut').hidden = m !== 'out';\n  var cur = S.term && termOptions().indexOf(S.term) >= 0 ? S.term : termByMonth();\n  if (m === 'in') { termSeg($('tiTerm'), 'tiTerm', cur, tiPreview); $('tiName').value = ''; tiPreview(); }\n  if (m === 'out') {\n    var sel = $('toKid');\n    sel.innerHTML = '<option value=\"\">選んでください</option>' + (D.roster || []).filter(function (r) { return !r.tout; })\n      .map(function (r) { return '<option value=\"' + r.n + '\">' + r.n + ' ' + esc(r.name) + '</option>'; }).join('');\n    termSeg($('toTerm'), 'toTerm', cur, toPreview); toPreview();\n  }\n}\n// 設定のタブ：名簿の人数、転入・転出（名簿があってから）、出入りの記録\n// 調査の回：区切り（学期／月。指名を入れる前だけ替えられる）・今ある回・回を足す\nfunction anyNomination() { return (D.terms || []).some(function (t) { var e = ((D.per || {})[t] || {}).entry || {}; return Object.keys(e.answered || {}).length || Object.keys(e.rows || {}).some(function (k) { return (e.rows[k] || []).length; }) || (e.nonresp || []).length; }); }\nfunction renderRounds() {\n  var u = unit(), locked = anyNomination();\n  var bs = $('stUnit').querySelectorAll('button');\n  for (var i = 0; i < bs.length; i++) { bs[i].setAttribute('aria-checked', bs[i].dataset.v === u ? 'true' : 'false'); bs[i].disabled = locked && bs[i].dataset.v !== u; }\n  $('stUnitNote').textContent = locked ? '指名を入れた後は替えられません（学期と月が混ざると、回の順が決まらないため）。'\n    : u === '月' ? '4月〜3月の好きな月に、年に何回でも調査できます。' : '月ごと（年に何回でも）にもできます。指名を入れる前だけ替えられます。';\n  $('stRounds').innerHTML = (D.terms || []).map(function (t) { var c = termCount(t); return '<li><b>' + esc(t) + '</b>' + c.done + '／' + c.total + '人</li>'; }).join('')\n    || '<li>まだありません（名簿を貼ると最初の回ができます）</li>';\n  var left = unitTerms().filter(function (t) { return (D.terms || []).indexOf(t) < 0; });\n  $('stAddBox').hidden = !rosterKids() || !left.length;\n  if (!left.length || !rosterKids()) return;\n  var cur = left.indexOf(termByMonth()) >= 0 ? termByMonth() : left.filter(function (t) { return termRank(t) > termRank((D.terms || []).slice(-1)[0]); })[0] || left[0];\n  fillTermSeg($('stAdd'), left, cur);\n  S.stAdd = cur; $('stAddBtn').textContent = cur + 'を足す'; $('stAddBtn').disabled = false;\n}\n$('stAdd').addEventListener('click', function (e) {\n  var b = e.target.closest('button'); if (!b) return;\n  S.stAdd = b.dataset.v;\n  var bs = $('stAdd').querySelectorAll('button');\n  for (var i = 0; i < bs.length; i++) bs[i].setAttribute('aria-checked', bs[i] === b ? 'true' : 'false');\n  $('stAddBtn').textContent = S.stAdd + 'を足す';\n});\nfunction roundSend(name, args, then) {\n  var bs = document.querySelectorAll('#stRound button');\n  for (var i = 0; i < bs.length; i++) bs[i].disabled = true;\n  $('stRoundMsg').innerHTML = '保存しています<span class=\"ldots\" aria-hidden=\"true\"></span>';\n  call(name, args).then(function (d) {\n    D = d; then(); afterData(); $('stRoundMsg').textContent = '';\n  }, function (err) {\n    renderRounds();\n    $('stRoundMsg').textContent = '保存できませんでした：' + (err && err.message ? err.message : err);\n  });\n}\n$('stAddBtn').addEventListener('click', function () {\n  var t = S.stAdd;\n  roundSend('apiAddTerm', [t], function () { S.term = t; put(KEY_TERM, t); notice(t + 'を足しました。紙の調査が済んだら、入力で1人ずつ入れます。'); });\n});\n$('stUnit').addEventListener('click', function (e) {\n  var b = e.target.closest('button'); if (!b || b.disabled || b.dataset.v === unit()) return;\n  var u = b.dataset.v, mo = new Date().getMonth() + 1, now = u === '月' ? mo + '月' : (mo <= 3 ? '3学期' : mo <= 8 ? '1学期' : '2学期');\n  roundSend('apiSetUnit', [u, now], function () {\n    if ((D.terms || []).indexOf(S.term) < 0) { S.term = (D.terms || []).slice(-1)[0] || null; put(KEY_TERM, S.term); }\n    notice('調査の区切りを「' + (u === '月' ? '月ごと' : '学期ごと') + '」にしました。');\n  });\n});\nfunction renderSetting() {\n  renderRounds();\n  var kids = rosterKids(), last = null;\n  (D.terms || []).forEach(function (t) { var q = (D.per || {})[t]; if (q && q.entry && (q.entry.kids || []).some(function (k) { return k.name; })) last = t; });\n  $('stRoster').textContent = kids ? last + '：' + kids.length + '人。番号・氏名を直す時は貼り直します（転入・転出の記録は消えません）。'\n    : '名簿がまだありません。貼ると、入力と結果の画面、転入・転出が使えます。';\n  $('stRosterBtn').textContent = kids ? '名簿を貼り直す' : '名簿を貼る';\n  $('stMove').hidden = !kids;\n  $('stWrap').classList.toggle('noroster', !kids);\n  if (!kids) return;\n  renderRoLog();\n  stMode(S.stMode || 'in');\n}\n// 転入・転出・取り消しを送り、設定のタブのまま記録を描き直す\nfunction roSend(name, args, done) {\n  var bs = document.querySelectorAll('#stMove button');\n  for (var i = 0; i < bs.length; i++) bs[i].disabled = true;\n  $('stMsg').innerHTML = '保存しています<span class=\"ldots\" aria-hidden=\"true\"></span>';\n  call(name, args).then(function (d) {\n    for (var i = 0; i < bs.length; i++) bs[i].disabled = false;\n    D = d; afterData();   // 設定のタブを描き直す（記録・選ぶ一覧・次の番号）\n    $('stMsg').textContent = done;\n  }, function (err) {\n    for (var i = 0; i < bs.length; i++) bs[i].disabled = false;\n    $('stMsg').textContent = '保存できませんでした：' + (err && err.message ? err.message : err);\n  });\n}\n$('stMode').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) { $('stMsg').textContent = ''; stMode(b.dataset.v); } });\n$('stRosterBtn').addEventListener('click', function () { openRoster(); });\n$('stSheet').addEventListener('click', function () { showSetup(); });\n$('tiName').addEventListener('input', tiPreview);\n$('toKid').addEventListener('change', toPreview);\n$('tiSave').addEventListener('click', function () {\n  var nm = $('tiName').value.trim(), n = nextNumber();\n  roSend('apiTransferIn', [nm, S.tiTerm], '転入を保存しました：' + n + ' ' + nm + '（' + S.tiTerm + 'から）');\n});\n$('toSave').addEventListener('click', function () {\n  var n = parseInt($('toKid').value, 10), r = (D.roster || []).filter(function (x) { return x.n === n; })[0] || { name: '' };\n  roSend('apiTransferOut', [n, S.toTerm], '転出を保存しました：' + n + ' ' + r.name + '（' + S.toTerm + 'から外す）');\n});\n$('roLog').addEventListener('click', function (e) {\n  var b = e.target.closest('button[data-undo]'); if (!b) return;\n  var n = parseInt(b.dataset.n, 10), r = (D.roster || []).filter(function (x) { return x.n === n; })[0] || { name: '' };\n  roSend('apiTransferUndo', [n, b.dataset.undo], (b.dataset.undo === 'in' ? '転入を取り消しました（名簿から消しました）：' : '転出を取り消しました：') + n + ' ' + r.name);\n});\n\n// 名簿の画面の手順：最初の入力が終わるまでだけ出す（アプリ本体の手順と同じ決まり）\nfunction syncRoGuide() {\n  var on = !firstDone();\n  $('roGuide').hidden = !on;\n  $('apRoster').classList.toggle('noguide', !on);\n  if (on) renderGuide($('roGuide'), true);\n}\nfunction openRoster() {\n  var kids = rosterKids();\n  $('roTitle').textContent = kids ? '名簿を直す' : '名簿を貼る';\n  fillTermSeg($('roTerm'), unitTerms(), null);\n  roTerm(S.term && unitTerms().indexOf(S.term) >= 0 ? S.term : termByMonth());\n  $('roText').value = kids ? kids.filter(function (k) { return k.name; }).map(function (k) { return k.n + '\\t' + k.name; }).join('\\n') : '';\n  $('roMsg').textContent = '';\n  $('apRoster').hidden = false;\n  syncRoGuide();\n  roPreview();\n  $('roText').focus();\n}\n$('roTerm').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) roTerm(b.dataset.v); });\n$('roText').addEventListener('input', roPreview);\n$('roClose').addEventListener('click', function () { $('apRoster').hidden = true; });\n$('roSave').addEventListener('click', function () {\n  var term = S.roTerm, btn = $('roSave');\n  btn.disabled = true; $('roMsg').innerHTML = '保存しています<span class=\"ldots\" aria-hidden=\"true\"></span>';\n  call('apiSetRoster', [$('roText').value, term]).then(function (d) {\n    D = d; S.term = term; put(KEY_TERM, term);\n    $('apRoster').hidden = true; btn.disabled = false;\n    afterData();\n    var c = termCount(term);\n    notice('名簿を保存しました（' + term + '・' + c.total + '人）。紙の調査が済んだら、入力で1人ずつ入れます。');\n  }, function (err) {\n    btn.disabled = false;\n    $('roMsg').textContent = '保存できませんでした：' + (err && err.message ? err.message : err);\n  });\n});\nfunction setupRun(name, args) {\n  var bs = document.querySelectorAll('#apSetup button');\n  for (var i = 0; i < bs.length; i++) bs[i].disabled = true;\n  $('suMsg').innerHTML = (name === 'apCreateSheet' ? '作っています' : '開いています') + '<span class=\"ldots\" aria-hidden=\"true\"></span>';\n  call(name, args).then(setupDone, function (err) {\n    for (var i = 0; i < bs.length; i++) bs[i].disabled = false;\n    $('suMsg').textContent = 'できませんでした：' + (err && err.message ? err.message : err);\n  });\n}\n$('suNew').addEventListener('click', function () { setupRun('apiCreateSheet'); });\n$('suUse').addEventListener('click', function () { setupRun('apiUseSheet', [$('suUrl').value]); });\n$('suClose').addEventListener('click', function () { $('apSetup').hidden = true; if (!S.booted) boot(); });\n\n// 関係図の「分析用」：匿名ラベルの無い児童にだけ付けて読み直す\nfunction makeAnon() {\n  setStatus('匿名ラベルを付けています<span class=\"ldots\" aria-hidden=\"true\"></span>');\n  return call('apiAnonLabels').then(function (d) { D = d; afterData(); },\n    function (err) { setStatus('匿名ラベルを付けられませんでした：' + esc(err && err.message ? err.message : err), true); });\n}\n\nfunction boot() {\n  if (D.setup && !D.sheetUrl) { showSetup(); return; }\n  if (D.error) {\n    document.querySelector('main').innerHTML = '<div class=\"ap-empty\">開けませんでした：' + esc(D.error)\n      + '\\n\\n確かめること：\\n(1) 「設定」「指名」「名簿」シートがあるか（スプレッドシートのメニュー「初期シートを作成／整える」。または、このページのURLの末尾に ?setup=1 を付けて開き、「このシートを使う」）\\n(2) 前の版でシートから使っていた時は、スプレッドシートを開き、メニュー「ソシオメトリ分析 → 操作パネルを開く」を1回実行したか</div>';\n    $('apReload').disabled = true;\n    setStatus('', false);\n    return;\n  }\n  var terms = D.terms || [];\n  var st = get(KEY_TERM);\n  S.term = terms.indexOf(st) >= 0 ? st : (terms[terms.length - 1] || null);\n  S.sort = get(KEY_SORT) === 'n' ? 'n' : 'rate';\n  var tb = get(KEY_TAB);\n  S.tab = ['entry', 'socio', 'rank', 'matrix', 'change', 'more', 'setting'].indexOf(tb) >= 0 ? tb : 'socio';\n  if (!anyInput()) S.tab = 'entry';   // まだ何も入れていない時は、入力の画面から始める\n  S.booted = true;\n  buildTerms();\n  syncLabels();\n  showTab(S.tab);\n  stamp();\n  if (D.setup) showSetup();   // ?setup=1：シートはあるが、替える画面を先に出す\n  // 年度替わり：シートの名前の年度が今の年度より前なら、新しいシートを作るか聞く（「このまま使う」はその年度のあいだ覚える）\n  if (D.fy && D.nowFy && D.fy < D.nowFy && get('socio.fy.keep') !== String(D.nowFy) && !D.setup) {\n    notice('このシートは' + D.fy + '年度のものです。新しい学級なら、新しい年度のシートを作ります。', { btns: [\n      ['新しいシートを作る', showSetup], ['このまま使う', function () { put('socio.fy.keep', String(D.nowFy)); }]] });\n  }\n  // シートを開いて戻ってきたら読み直す（シートで名簿・設定を直した後に「読み直す」を押し忘れないように）\n  $('apSheet').addEventListener('click', function () { S.sheetOut = true; });\n  var back = function () {\n    if (document.hidden || !S.sheetOut) return;\n    S.sheetOut = false;\n    if (S.tab === 'entry' && window.EntryView) EntryView.flush().then(function () { reload(); }); else reload();\n  };\n  document.addEventListener('visibilitychange', back);\n  window.addEventListener('focus', back);\n\n  $('apTerm').addEventListener('change', function (e) {\n    if (e.target.id !== 'tmSel') return;\n    var t = e.target.value;\n    e.target.value = S.term;   // 保存を待つ間は元の回のまま見せる\n    if (t !== S.term) leaveEntry(function () { goTerm(t); });\n  });\n  $('apTerm').addEventListener('click', function (e) {\n    var b = e.target.closest('button'); if (!b || b.disabled) return;\n    var t = b.dataset.v;\n    if (!t || t === S.term) return;\n    leaveEntry(function () { goTerm(t); });   // 保存を待つ間は元の学期のまま見せる（印は移ってから付け替える）\n  });\n  var tabs = document.querySelectorAll('.ap-tabs button');\n  for (var i = 0; i < tabs.length; i++) tabs[i].addEventListener('click', function (e) {\n    var t = e.currentTarget.dataset.tab;\n    if (t === S.tab) return;\n    leaveEntry(function () { showTab(t); });\n  });\n  $('rankSort').addEventListener('click', function (e) {\n    var b = e.target.closest('button'); if (!b) return;\n    S.sort = b.dataset.v; put(KEY_SORT, S.sort); renderRank();\n  });\n  $('apReload').addEventListener('click', function () {\n    if (S.tab === 'entry' && window.EntryView) EntryView.flush().then(function () { reload(); }); else reload();\n  });\n  // 「？」：押すと説明を1つだけ開く。もう一度押すか、ほかを押すか、Esc で閉じる\n  var qOpen = null, pop = $('qPop');\n  var qClose = function () { if (qOpen) qOpen.setAttribute('aria-expanded', 'false'); qOpen = null; pop.hidden = true; };\n  document.addEventListener('click', function (e) {\n    var b = e.target.closest ? e.target.closest('.q') : null;\n    if (!b) { if (qOpen && !pop.contains(e.target)) qClose(); return; }\n    if (b === qOpen) { qClose(); return; }\n    qClose(); qOpen = b; b.setAttribute('aria-expanded', 'true');\n    pop.textContent = b.getAttribute('data-tip'); pop.hidden = false;\n    var r = b.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;\n    pop.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left)) + 'px';\n    pop.style.top = (r.bottom + h + 8 < innerHeight ? r.bottom + 4 : Math.max(8, r.top - h - 4)) + 'px';\n  });\n  // 画面を広げる：上の段を隠し、見ている画面を窓いっぱいにする（右下のボタンか Esc で戻す）\n  var setWide = function (on) {\n    document.body.classList.toggle('wide', on); put('socio.app.wide', on ? '1' : '');\n    window.dispatchEvent(new Event('resize'));\n  };\n  $('apWide').addEventListener('click', function () { setWide(true); });\n  $('apNarrow').addEventListener('click', function () { setWide(false); });\n  document.addEventListener('keydown', function (e) { if (e.key !== 'Escape') return; if (qOpen) qClose(); else if (document.body.classList.contains('wide')) setWide(false); });\n  if (get('socio.app.wide') === '1') setWide(true);\n  // 表の行を押すと印を付ける（タッチでは「指した行」が無いので、読んでいる行を自分で示せるように）。もう一度押すと外す\n  document.addEventListener('click', function (e) {\n    var tr = e.target.closest ? e.target.closest('.ap-tbl tbody tr, .an-tbl tbody tr') : null;\n    if (!tr || e.target.closest('button, a, select')) return;\n    var was = tr.classList.contains('on'), old = tr.parentNode.querySelectorAll('tr.on');\n    for (var i = 0; i < old.length; i++) old[i].classList.remove('on');\n    if (!was) tr.classList.add('on');\n  });\n  var mx = $('mxBox');\n  mx.addEventListener('click', function (e) { var t = mxTarget(e.target); if (t) mxPick(t.r, t.c); });\n  var rt;\n  window.addEventListener('resize', function () {\n    clearTimeout(rt);\n    rt = setTimeout(function () { S.stale.matrix = true; if (S.tab === 'matrix') draw('matrix'); }, 150);\n  });\n  window.__app = { state: function () { return S; }, data: function () { return D; } };\n}\nboot();\n})();\n</script>\n</body>\n</html>\n",
"SocioView": "<style>\n  /* 関係図の部品。ウェブアプリ（App）とシートのダイアログ（Sociogram）が同じものを使う。\n     効く範囲を .sg の中に閉じる（ほかの画面のボタン・表に漏らさない） */\n  .sg{\n    --target:50px; --unit:8px;\n    --ink:#1B1F2A; --sub:#5B6472; --line:#E2E6EC; --panel:#FFFFFF;\n    --teal:#1F7A8C; --amber:#B45309; --ground:#F6F7F9; --oneway:#AAB4C0;\n    --out:#C2410C; --in:#2563EB;\n    font-family:\"BIZ UDPGothic\",\"Yu Gothic UI\",\"Yu Gothic\",\"Meiryo\",\"Noto Sans CJK JP\",\"Hiragino Kaku Gothic ProN\",\"Hiragino Sans\",\"Noto Sans JP\",\"IPAexGothic\",\"IPAGothic\",sans-serif;\n    color:var(--ink); background:var(--ground); box-sizing:border-box;\n    /* 広い窓：上に操作、左に図、右に説明（右だけがスクロール）。図は窓の高さに収める */\n    height:100%; display:grid; grid-template-columns:minmax(0,1fr) minmax(340px,34%); grid-template-rows:auto minmax(0,1fr);\n    gap:var(--unit) calc(var(--unit)*2); padding:var(--unit) calc(var(--unit)*2) calc(var(--unit)*2);\n  }\n  .sg *{box-sizing:border-box;}\n  /* 上の段は1行で高さを固定する。グループの数が多くても段が増えず、図の大きさが変わらない（グループのボタンは横にスクロール） */\n  .sg-bar{grid-column:1 / -1; display:flex; align-items:flex-start; gap:var(--unit); flex-wrap:nowrap; min-width:0;\n    height:calc(var(--target) + var(--unit)*1.5);}\n  .sg-bar > *{flex:none;}\n  .sg-bar .sep{align-self:center; margin-top:calc(var(--unit)*-1.5);}\n  .sg-bar #classCtl{flex:1 1 auto; min-width:0; flex-wrap:nowrap;}\n  .sg-bar #childCtl{flex-wrap:nowrap;}\n  .sg #chips{flex:0 1 auto; min-width:0; flex-wrap:nowrap; overflow-x:auto; overflow-y:hidden; align-items:flex-start;\n    height:calc(var(--target) + var(--unit)*1.5); scrollbar-width:thin; overscroll-behavior-x:contain;}\n  .sg #chips.more{-webkit-mask-image:linear-gradient(90deg,#000 calc(100% - 40px),transparent); mask-image:linear-gradient(90deg,#000 calc(100% - 40px),transparent);}\n  .sg #chips .chip{flex:none;}\n  .sg-plot{min-height:0; min-width:0; display:flex; position:relative;}\n  /* 学期を並べる：右の説明を畳み、学期ごとの小さな関係図を横に並べる（位置は全学期で同じ） */\n  .sg.cmp{grid-template-columns:minmax(0,1fr);}\n  .sg.cmp .sg-side{display:none;}\n  .sg #cmp{display:none; width:100%; height:100%; flex-direction:column; gap:var(--unit);}\n  .sg.cmp #cmp{display:flex;}\n  .sg #cmpRow{flex:1 1 0; min-height:0; display:grid; grid-auto-flow:column; grid-auto-columns:minmax(0,1fr); gap:var(--unit);}\n  /* 4回以上：並べる回を最大3つ選ぶ（図の大きさを3つ並べた時のまま保つ） */\n  .sg #cmpPick{display:flex; flex-wrap:wrap; gap:var(--unit); align-items:center;}\n  .sg #cmpPick button{min-width:calc(var(--unit)*10); font-size:14px;}\n  .sg #cmpPick button.on{background:var(--sel3,#5A6680); border-color:var(--sel3,#5A6680);}   /* 3段目 */\n  .sg #cmpPick button.on::before{content:'✓ ';}\n  .sg #cmpPick button:disabled{opacity:.45; cursor:default;}\n  .sg #cmpPick .note{font-size:13px; color:var(--sub);}\n  .sg.cmp #svg, .sg.cmp #sgNext{display:none;}\n  .sg .sg-mini{min-width:0; min-height:0; display:flex; flex-direction:column; background:var(--panel); border:1px solid var(--line); border-radius:12px; cursor:pointer;}\n  .sg .sg-mini.cur{outline:2px solid var(--ink); outline-offset:-1px;}\n  .sg .sg-mini h4{margin:0; padding:var(--unit) calc(var(--unit)*1.5) 0; font-size:16px; line-height:1.5; display:flex; gap:var(--unit); align-items:baseline; flex-wrap:wrap;}\n  .sg .sg-mini h4 small{font-size:13px; font-weight:400; color:var(--sub);}\n  .sg .sg-mini svg{flex:1 1 0; min-height:0; height:auto; border:0; border-radius:0 0 12px 12px;}\n  .sg svg.sg-defs{position:absolute; width:0; height:0; border:0; overflow:hidden;}\n  /* 1学期ずつ：図の左上の学期名を押す（または図の余白を押す）と次の学期へ。最後の次は最初に戻る */\n  .sg #sgNext{position:absolute; left:var(--unit); top:var(--unit); z-index:1; min-width:calc(var(--target)*2.2); font-size:16px; font-weight:700;\n    color:var(--ink); background:rgba(255,255,255,.92);}\n  .sg #sgNext span{font-size:13px; font-weight:400; color:var(--sub); margin-left:var(--unit);}\n  .sg-side{min-height:0; overflow:auto; display:flex; flex-direction:column; gap:var(--unit);}\n  /* 狭い窓（シートのダイアログ 920px など）：縦に積んで、全体をスクロール */\n  @media (max-width:1000px){\n    .sg{height:auto; grid-template-columns:minmax(0,1fr); grid-template-rows:auto;}\n    .sg #cmp{height:auto;}\n    .sg-plot{display:block;}\n    .sg-side{overflow:visible;}\n  }\n  .sg .stat{font-size:13px; color:var(--sub); line-height:1.5; height:1.5em; flex:none; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;}   /* 1行（縮めない）。被指名ゼロの名前は下の説明へ */\n  .sg #childSel{width:calc(var(--target)*4); text-overflow:ellipsis;}   /* 名前の長さで横のボタンを動かさない */\n  .sg .grp{display:inline-flex; gap:var(--unit); align-items:flex-start;}\n  .sg button{height:var(--target); min-width:calc(var(--target)*1.8); padding:0 var(--unit); border:1px solid var(--line); border-radius:8px;\n    background:var(--panel); font:inherit; font-size:13px; cursor:pointer; color:var(--sub); transition:transform .1s;}\n  .sg button:active{transform:scale(.97);}\n  .sg button.on{background:var(--sel2,#3A4458); color:var(--panel); border-color:var(--sel2,#3A4458); font-weight:700;}   /* 2段目 */\n  .sg select{height:var(--target); padding:0 var(--unit); border:1px solid var(--line); border-radius:8px; font:inherit; font-size:14px; background:var(--panel); color:var(--ink);}\n  .sg .sep{width:1px; height:calc(var(--target)*.6); background:var(--line);}\n  .sg button.chip{min-width:calc(var(--target)*1.5); border-radius:999px; font-size:12px;\n    border:2px solid transparent; color:var(--panel); font-weight:700;}\n  .sg .chip.off{opacity:.35;}\n  .sg .legend{display:flex; align-items:center; gap:calc(var(--unit)*.5) calc(var(--unit)*2); font-size:13px; color:var(--sub); flex-wrap:wrap; line-height:1.5;}\n  /* 凡例は「？」に畳む（アプリでは共通の「？」の処理、シートのダイアログではここの処理で開く） */\n  .sg .q{width:var(--target); height:var(--target); flex:none; border:0; background:none; padding:0; cursor:pointer; display:inline-grid; place-items:center; font-size:0;}\n  .sg .q::before{content:'？'; width:calc(var(--unit)*3); height:calc(var(--unit)*3); border-radius:50%; border:1.5px solid var(--sub); color:var(--sub);\n    font-size:13px; font-weight:700; line-height:21px; text-align:center; box-sizing:border-box;}\n  .sg .q[aria-expanded=true]::before{background:var(--ink); border-color:var(--ink); color:var(--panel);}\n  #qPop{position:fixed; z-index:50; max-width:420px; background:#fff; color:#1B1F2A; border:1px solid #E2E6EC; border-radius:12px;\n    box-shadow:0 8px 24px rgba(27,31,42,.16); padding:12px 16px; font-size:14px; line-height:1.7; white-space:pre-wrap;}\n  #qPop[hidden]{display:none;}\n  .sg svg{display:block; width:100%; height:100%; background:var(--panel);\n    border:1px solid var(--line); border-radius:12px;}\n  @media (max-width:1000px){ .sg svg{height:auto;} }\n  .sg circle.node{cursor:pointer;}\n  .sg text.lbl{ pointer-events:none; user-select:none;}\n  .sg #panel{font-size:13px; color:var(--ink); background:var(--panel); border:1px solid var(--line);\n    border-radius:10px; padding:var(--unit) calc(var(--unit)*1.5); line-height:1.6; white-space:pre-wrap;}\n  .sg .sg-copy{display:flex; gap:var(--unit); align-items:center;}\n  .sg #exportText{width:100%; height:280px; font-family:Consolas,Menlo,\"BIZ UDPGothic\",\"Yu Gothic UI\",\"Yu Gothic\",\"Meiryo\",\"Noto Sans CJK JP\",\"Hiragino Kaku Gothic ProN\",\"Hiragino Sans\",\"Noto Sans JP\",\"IPAexGothic\",\"IPAGothic\",sans-serif; font-size:11px;\n    border:1px solid var(--line); border-radius:10px; padding:var(--unit); background:var(--panel); color:var(--ink); resize:vertical;}\n</style>\n<div class=\"sg\" id=\"sgRoot\">\n  <div class=\"sg-bar\">\n    <button id=\"scClass\" class=\"on\" onclick=\"UI.setScope('class')\">全体</button>\n    <button id=\"scChild\" onclick=\"UI.setScope('child')\">特定児童</button>\n    <span class=\"sep\"></span>\n    <span id=\"modeCtl\" class=\"grp\" style=\"display:none\">\n      <button id=\"mOne\" class=\"on\" onclick=\"UI.setMode('one')\">1学期ずつ</button>\n      <button id=\"mCmp\" onclick=\"UI.setMode('cmp')\">並べる</button>\n      <span class=\"sep\"></span>\n    </span>\n    <button id=\"exportBtn\" onclick=\"UI.toggleExport()\">分析用</button>\n    <span class=\"sep\"></span>\n\n    <span id=\"classCtl\" class=\"grp\">\n      <button id=\"vMutual\" onclick=\"UI.setView('mutual')\">相互のみ</button>\n      <button id=\"vClique\" class=\"on\" onclick=\"UI.setView('clique')\">グループ</button>\n      <button id=\"vAll\"    onclick=\"UI.setView('all')\">すべて</button>\n      <span id=\"chips\" class=\"grp\"></span>\n      <button id=\"clearHL\" style=\"visibility:hidden\" onclick=\"UI.clearSelection()\">選択解除</button>\n    </span>\n\n    <span id=\"childCtl\" class=\"grp\" style=\"display:none\">\n      <select id=\"childSel\" aria-label=\"児童\" onchange=\"UI.pickChild(this.value)\"></select>\n      <button onclick=\"UI.setScope('class')\">全体へ戻る</button>\n    </span>\n  </div>\n\n  <div class=\"sg-plot\">\n  <svg class=\"sg-defs\" aria-hidden=\"true\" focusable=\"false\">\n    <defs>\n      <marker id=\"arrowGrey\" markerWidth=\"8\" markerHeight=\"8\" refX=\"7\" refY=\"3\" orient=\"auto\" markerUnits=\"strokeWidth\"><path d=\"M0,0 L7,3 L0,6 Z\" fill=\"#AAB4C0\"/></marker>\n      <marker id=\"arrowOut\"  markerWidth=\"9\" markerHeight=\"9\" refX=\"8\" refY=\"3\" orient=\"auto\" markerUnits=\"strokeWidth\"><path d=\"M0,0 L8,3 L0,6 Z\" fill=\"#C2410C\"/></marker>\n      <marker id=\"arrowIn\"   markerWidth=\"9\" markerHeight=\"9\" refX=\"8\" refY=\"3\" orient=\"auto\" markerUnits=\"strokeWidth\"><path d=\"M0,0 L8,3 L0,6 Z\" fill=\"#2563EB\"/></marker>\n    </defs>\n  </svg>\n  <button id=\"sgNext\" type=\"button\" style=\"display:none\" onclick=\"UI.nextTerm()\"></button>\n  <svg id=\"svg\" viewBox=\"0 0 880 540\" preserveAspectRatio=\"xMidYMid meet\">\n    <g id=\"edgeLayer\"></g>\n    <g id=\"nodeLayer\"></g>\n  </svg>\n  <div id=\"cmp\"></div>\n  </div>\n\n  <div class=\"sg-side\">\n    <div class=\"stat\" id=\"stat\"></div>\n    <div class=\"legend\" id=\"legend\"></div>\n    <div id=\"exportBox\" style=\"display:none\">\n      <div class=\"sg-copy\">\n        <button onclick=\"UI.copyExport()\">全文をコピー</button>\n        <span id=\"copyMsg\" style=\"font-size:12px; color:var(--sub)\"></span>\n      </div>\n      <textarea id=\"exportText\" readonly aria-label=\"分析用テキスト\"></textarea>\n    </div>\n    <div id=\"panel\"></div>\n  </div>\n</div>\n<script>\n/* =========================================================================\n   学級ソシオメトリ 関係図\n   scope : 'class'（全体） | 'child'（特定児童）\n   view  : 'mutual' | 'clique' | 'all'\n   ------------------------------------------------------------------------\n   用語：内部は「クリーク（clique）」＝3名以上・全ペアが相互の極大集合。\n         画面表示は「グループ／G1」と呼ぶ。内部識別子は clique のまま統一。\n   ボタン表示： 相互のみ ／ グループ ／ すべて\n   ------------------------------------------------------------------------\n   表示規則\n     mutual : 全相互辺・ティール一色・バッジなし\n     clique : クリーク内の相互辺のみ・クリーク色・バッジ全員\n     all    : 全相互＋一方向（薄線）・色分けなし・バッジは強調中のみ\n     child  : 本人の 双方向／指名／被指名 を3線種・バッジは本人のみ\n   ========================================================================= */\n(function () {\n'use strict';\n\n/* ---------- 定数 ---------- */\nvar SVG_NS = 'http://www.w3.org/2000/svg';\n\nvar COLOR = {\n  mutual:'#1F7A8C', oneway:'#AAB4C0', isolate:'#B45309',\n  ink:'#1B1F2A', white:'#FFFFFF', out:'#C2410C', into:'#2563EB',\n  palette:['#1F7A8C','#B4741E','#6A4C93','#2E7D32','#C0392B',\n           '#0277BD','#7B5E57','#417505','#8E44AD','#00838F']\n};\n\nvar GEO = { cx:440, cy:258, radius:205, nodeMin:6, nodeMax:22, nodePerIn:1.4, labelGap:9 };\nvar LABEL_SIZE = 12;   // 名字の文字の大きさ（図の単位）。並べる時は図が縮むので大きくする\n\nvar OPACITY = { hidden:0.12, dim:0.18, linked:0.75, full:1,\n                edgeCore:0.95, edgeMutual:0.8, edgeOneway:0.3,\n                edgeLinked:0.8, edgeOtherMutual:0.06, edgeOtherOneway:0.04 };\n\n/* ---------- データ（mount で差し替える） ---------- */\nfunction normalize(d) {\n  d = d || {};\n  return {\n    ver:     d.ver,\n    R:       (d.R == null ? (d.nodes || []).length : d.R),\n    term:    d.term    || '',\n    nodes:   d.nodes   || [],\n    edges:   d.edges   || [],\n    cliques: d.cliques || [],   // 極大クリーク（3名以上）\n    pairs:   d.pairs   || [],\n    multi:   d.multi   || [],\n    chained: d.chained || [],\n    bridges: d.bridges || []\n  };\n}\n\nvar WANT = 4;   // Code.gs の SOCIO_VER と同じ値\n\nvar DATA = normalize({}), nodeByN = {}, cliqueById = {};\n// アプリから全学期を受け取った時だけ持つ：{ terms:[{name, socio}], term:今の学期名, onTerm:function(学期名) }\n// シートのダイアログ（1学期分だけ）では null で、学期の並べる・めくるは出さない\nvar CTX = null;\n// アプリだけが渡す：匿名ラベルの無い児童にだけラベルを付けて読み直す\nvar MAKE_ANON = null;\n\n/* ---------- 状態 ---------- */\n// selected: 表示するグループIDの配列。空＝全グループを表示。\n// mode: 'one'（1学期ずつ。学期名か図の余白を押すと次の学期）| 'cmp'（学期を横に並べる）\nvar KEY_MODE = 'socio.sg.mode';\nfunction getMode() { try { return localStorage.getItem(KEY_MODE) === 'cmp' ? 'cmp' : 'one'; } catch (e) { return 'one'; } }\nfunction putMode(m) { try { localStorage.setItem(KEY_MODE, m); } catch (e) {} }\nvar state = { scope:'class', view:'clique', child:null, selected:[], mode:getMode() };\n\n// 1学期分のデータを入れる（並べる時は学期ごとに入れ替えて描く）\nfunction useData(d) {\n  DATA = d;\n  nodeByN = {}; DATA.nodes.forEach(function (n) { nodeByN[n.n] = n; });\n  cliqueById = {}; DATA.cliques.forEach(function (c) { cliqueById[c.id] = c; });\n}\nfunction cmpOn() { return !!CTX && state.mode === 'cmp'; }\n\n/* ---------- 純ヘルパ ---------- */\nfunction asc(a, b) { return a - b; }\nfunction nameOf(n)  { var nd = nodeByN[n]; return (nd && nd.name)  ? nd.name  : ''; }\nfunction shortOf(n) { var nd = nodeByN[n]; return (nd && nd.short) ? nd.short : ''; }\n// 匿名ラベル（分析用テキストの出力にのみ使う。画面表示には使わない）\nfunction anonOf(n)  { var nd = nodeByN[n]; return (nd && nd.anon)  ? nd.anon  : ''; }\nfunction anonReady() {\n  return DATA.nodes.length > 0 && DATA.nodes.every(function (nd) { return !!nd.anon; });\n}\nfunction cliquesOf(n) { var nd = nodeByN[n]; return (nd && nd.cliques) ? nd.cliques : []; }\nfunction lab(n) { var nm = nameOf(n); return nm ? (n + ' ' + nm) : String(n); }\nfunction isNon(n) { var nd = nodeByN[n]; return !!(nd && nd.nonresp); }\nfunction labList(a) { return (a && a.length) ? a.map(lab).join('、') : 'なし'; }\nfunction cliqueColor(id) { return COLOR.palette[(id - 1) % COLOR.palette.length]; }\nfunction inClique(n, id) { return cliquesOf(n).indexOf(id) >= 0; }\n\n// 両端が共有するクリーク（複数なら最大）。無ければ 0\n// onlySelected=true なら選択中のクリークに限定する\nfunction sharedClique(a, b, onlySelected) {\n  var best = 0, bestSize = -1, gb = cliquesOf(b);\n  cliquesOf(a).forEach(function (id) {\n    if (gb.indexOf(id) < 0) return;\n    if (onlySelected && !isSelected(id)) return;\n    var sz = cliqueById[id] ? cliqueById[id].size : 0;\n    if (sz > bestSize) { bestSize = sz; best = id; }\n  });\n  return best;\n}\n\n/* 選択（複数可）。空配列は「全グループ」を意味する */\nfunction hasSelection() { return state.selected.length > 0; }\nfunction isSelected(id) { return !hasSelection() || state.selected.indexOf(id) >= 0; }\n// 実際に選ばれているものだけ（空配列なら全ID）\nfunction activeIds() {\n  return hasSelection() ? state.selected.slice()\n                        : DATA.cliques.map(function (c) { return c.id; });\n}\n// この児童が表示対象のグループに属するか\nfunction inSelected(n) {\n  return cliquesOf(n).some(function (id) { return isSelected(id); });\n}\n// 表示対象グループのうち、この児童が属するID\nfunction selectedIdsOf(n) {\n  return cliquesOf(n).filter(function (id) { return isSelected(id); });\n}\n\nfunction radiusOf(nd) {\n  return Math.min(GEO.nodeMax, GEO.nodeMin + nd.in * GEO.nodePerIn);\n}\n\n/* ---------- 配置（出席番号順の円環・学期をまたいで不変） ----------\n   全学期を受け取った時は、全学期の児童を合わせた並びで置く（転出・転入があっても、同じ児童は\n   どの学期でも同じ位置。めくる・並べるで線の変化だけが目に入る） */\nvar pos = {};\nfunction computeLayout() {\n  var seen = {}, ns = [];\n  (CTX ? CTX.terms.map(function (t) { return t.socio.nodes; }) : [DATA.nodes]).forEach(function (list) {\n    (list || []).forEach(function (nd) { if (!seen[nd.n]) { seen[nd.n] = true; ns.push(nd); } });\n  });\n  ns.sort(function (a, b) { return a.n - b.n; });\n  var k = ns.length || 1;\n  pos = {};\n  ns.forEach(function (nd, i) {\n    var ang = -Math.PI / 2 + 2 * Math.PI * i / k;\n    pos[nd.n] = {\n      x: GEO.cx + GEO.radius * Math.cos(ang),\n      y: GEO.cy + GEO.radius * Math.sin(ang),\n      ang: ang\n    };\n  });\n}\n\n/* ---------- 表示規則（1か所に集約） ---------- */\n// 辺を描くか\nfunction edgeVisible(e) {\n  if (state.view === 'all') return true;\n  if (!e.mutual) return false;\n  if (state.view === 'clique') return sharedClique(e.a, e.b, true) > 0; // 選択中のみ\n  return true; // 'mutual' は選択に関わらず全相互\n}\n// 強調中の辺の役割\nfunction edgeRole(e) {\n  if (!hasSelection()) return 'plain';\n  var a = inSelected(e.a), b = inSelected(e.b);\n  if (a && b && sharedClique(e.a, e.b, true) > 0) return 'core'; // 同一の選択グループ内\n  if (a || b) return 'linked';                                    // 片端がメンバー\n  return 'other';\n}\n// バッジを出すか\nfunction badgeVisible(nd) {\n  if (state.scope === 'child')  return nd.n === state.child;\n  if (state.view === 'clique')  return inSelected(nd.n);\n  if (state.view === 'all')     return hasSelection() && inSelected(nd.n);\n  return false; // 'mutual'\n}\n\n/* ---------- 描画プリミティブ ---------- */\nfunction drawLine(layer, p1, p2, opt) {\n  var ln = document.createElementNS(SVG_NS, 'line');\n  ln.setAttribute('x1', p1.x); ln.setAttribute('y1', p1.y);\n  ln.setAttribute('x2', p2.x); ln.setAttribute('y2', p2.y);\n  ln.setAttribute('stroke', opt.stroke);\n  ln.setAttribute('stroke-width', opt.width);\n  ln.setAttribute('opacity', opt.opacity);\n  if (opt.dash)   ln.setAttribute('stroke-dasharray', opt.dash);\n  if (opt.marker) ln.setAttribute('marker-end', 'url(#' + opt.marker + ')');\n  layer.appendChild(ln);\n}\n\nfunction drawText(parent, x, y, text, opt) {\n  var t = document.createElementNS(SVG_NS, 'text');\n  t.setAttribute('class', 'lbl');\n  t.setAttribute('x', x); t.setAttribute('y', y);\n  t.setAttribute('text-anchor', opt.anchor || 'middle');\n  t.setAttribute('font-size', opt.size);\n  if (opt.weight) t.setAttribute('font-weight', opt.weight);\n  t.setAttribute('fill', opt.fill);\n  t.textContent = text;\n  parent.appendChild(t);\n  return t;\n}\n\n/* ---------- 辺の描画 ---------- */\nfunction renderEdgesClass(layer) {\n  DATA.edges.filter(edgeVisible).forEach(function (e) {\n    var pa = pos[e.a], pb = pos[e.b];\n    if (!pa || !pb) return;\n    var role = edgeRole(e);\n\n    if (role === 'other') {\n      drawLine(layer, pa, pb, e.mutual\n        ? { stroke:COLOR.mutual, width:2, opacity:OPACITY.edgeOtherMutual }\n        : { stroke:COLOR.oneway, width:1, opacity:OPACITY.edgeOtherOneway });\n      return;\n    }\n\n    if (e.mutual) {\n      if (role === 'core') {\n        drawLine(layer, pa, pb, {\n          stroke: cliqueColor(sharedClique(e.a, e.b, true)), width:3.5, opacity:OPACITY.edgeCore });\n        return;\n      }\n      // クリーク色は「クリークのみ」表示でのみ使う\n      var cid = (state.view === 'clique') ? sharedClique(e.a, e.b, true) : 0;\n      drawLine(layer, pa, pb, cid\n        ? { stroke:cliqueColor(cid), width:3, opacity:0.9 }\n        : { stroke:COLOR.mutual,     width:2, opacity:OPACITY.edgeMutual });\n    } else {\n      var linked = (role === 'linked');\n      drawLine(layer, pa, pb, {\n        stroke:COLOR.oneway,\n        width: linked ? 1.6 : 1,\n        opacity: linked ? OPACITY.edgeLinked : OPACITY.edgeOneway,\n        dash: e.unknown ? '2 4' : null,   // 相手が未回答＝相互か分からない\n        marker:'arrowGrey'\n      });\n    }\n  });\n}\n\nfunction renderEdgesChild(layer) {\n  var t = state.child;\n  DATA.edges.forEach(function (e) {\n    if (e.a !== t && e.b !== t) return;\n    var pa = pos[e.a], pb = pos[e.b];\n    if (!pa || !pb) return;\n    if (e.mutual) {\n      drawLine(layer, pa, pb, { stroke:COLOR.mutual, width:2.6, opacity:0.9 });\n    } else if (e.a === t) {          // 指名（本人→他）。相手が未回答なら点線\n      drawLine(layer, pa, pb, { stroke:COLOR.out, width:2, opacity:0.85, dash: e.unknown ? '2 4' : null, marker:'arrowOut' });\n    } else {                          // 被指名（他→本人）\n      drawLine(layer, pa, pb, { stroke:COLOR.into, width:2, opacity:0.85, dash:'5 3', marker:'arrowIn' });\n    }\n  });\n}\n\n/* ---------- ノードの描画 ---------- */\nfunction neighborsOfHighlight() {\n  var set = {};\n  if (!hasSelection()) return set;\n  DATA.edges.forEach(function (e) {\n    if (inSelected(e.a)) set[e.b] = true;\n    if (inSelected(e.b)) set[e.a] = true;\n  });\n  return set;\n}\n\nfunction neighborsOfChild() {\n  var set = {};\n  if (state.child == null) return set;\n  set[state.child] = true;\n  DATA.edges.forEach(function (e) {\n    if (e.a === state.child) set[e.b] = true;\n    if (e.b === state.child) set[e.a] = true;\n  });\n  return set;\n}\n\nfunction nodeOpacity(nd, ctx) {\n  if (state.scope === 'child') return ctx.childVisible[nd.n] ? OPACITY.full : OPACITY.hidden;\n  if (!hasSelection()) return OPACITY.full;\n  if (inSelected(nd.n)) return OPACITY.full;\n  // グループ表示中は非メンバーを強く沈める（選んだ集団だけを見せる）\n  if (state.view === 'clique') return OPACITY.dim;\n  return ctx.hlNeighbor[nd.n] ? OPACITY.linked : OPACITY.dim;\n}\n\n// バッジ：ノード円の円周上、内向き（名字は外向きなので衝突しない）\nfunction renderBadges(g, nd, p, r) {\n  if (!badgeVisible(nd)) return;\n  var ids = selectedIdsOf(nd.n);   // 選択中のグループのバッジのみ\n  if (!ids.length) return;\n\n  var br   = Math.max(5, Math.min(7, r * 0.45));\n  var rad  = Math.max(r, br + 3);\n  var step = Math.min(1.15, (2 * br + 3) / rad);\n  var base = p.ang + Math.PI;\n\n  ids.forEach(function (id, i) {\n    var th = base + (i - (ids.length - 1) / 2) * step;\n    var bx = p.x + rad * Math.cos(th);\n    var by = p.y + rad * Math.sin(th);\n    var c = document.createElementNS(SVG_NS, 'circle');\n    c.setAttribute('cx', bx); c.setAttribute('cy', by); c.setAttribute('r', br);\n    c.setAttribute('fill', cliqueColor(id));\n    c.setAttribute('stroke', COLOR.white);\n    c.setAttribute('stroke-width', hasSelection() ? '2.5' : '1.5');\n    g.appendChild(c);\n    drawText(g, bx, by + br * 0.36, id,\n      { size:(br * 1.4).toFixed(1), weight:'700', fill:COLOR.white });\n  });\n}\n\n// 名字（無ければ番号）を円の外側へ放射状に\nfunction renderOuterLabel(g, nd, p, r, focused) {\n  var sn = shortOf(nd.n);\n  var text = sn ? sn : (r >= 10 ? '' : String(nd.n));\n  if (!text) return;\n  var cos = Math.cos(p.ang), sin = Math.sin(p.ang);\n  var x = p.x + (r + GEO.labelGap) * cos;\n  var y = p.y + (r + GEO.labelGap) * sin + (sin > 0.6 ? 9 : (sin < -0.6 ? -2 : 4));\n  var anchor = (cos > 0.25) ? 'start' : (cos < -0.25 ? 'end' : 'middle');\n  drawText(g, x, y, text, {\n    anchor:anchor, size:String(LABEL_SIZE), weight: focused ? '700' : '500',\n    fill: nd.isolate ? COLOR.isolate : COLOR.ink\n  });\n}\n\nfunction renderNodes(layer, ctx) {\n  DATA.nodes.forEach(function (nd) {\n    var p = pos[nd.n];\n    if (!p) return;\n    var r = radiusOf(nd);\n    var focused = (state.scope === 'child' && nd.n === state.child);\n\n    var g = document.createElementNS(SVG_NS, 'g');\n    g.setAttribute('class', 'nd');\n    g.setAttribute('opacity', nodeOpacity(nd, ctx));\n\n    var c = document.createElementNS(SVG_NS, 'circle');\n    c.setAttribute('class', 'node');\n    c.setAttribute('cx', p.x); c.setAttribute('cy', p.y); c.setAttribute('r', r);\n    c.setAttribute('fill', nd.isolate ? COLOR.isolate : COLOR.mutual); // 色は被指名ゼロの識別のみ\n    c.setAttribute('stroke', focused ? COLOR.ink : (nd.nonresp ? COLOR.ink : COLOR.white));\n    c.setAttribute('stroke-width', focused ? '3.5' : (nd.nonresp ? '2' : '1.5'));\n    if (nd.nonresp && !focused) c.setAttribute('stroke-dasharray', '3 2');   // 点線の縁＝未回答\n    c.addEventListener('click', function () {\n      if (state.scope === 'class') UI.setScope('child');\n      UI.pickChild(nd.n);\n    });\n    var tip = document.createElementNS(SVG_NS, 'title');\n    tip.textContent = lab(nd.n) + '（被指名 ' + nd.in + '・相互 ' + (nd.nonresp ? '不明（未回答）' : nd.mutual)\n      + (cliquesOf(nd.n).length ? '・G' + cliquesOf(nd.n).join(',G') : '') + '）';\n    c.appendChild(tip);\n    g.appendChild(c);\n\n    renderBadges(g, nd, p, r);\n    if (r >= 10) {   // 番号は丸が十分大きい時のみ内側に\n      drawText(g, p.x, p.y + 3.5, nd.n, { size:'10', fill:COLOR.white });\n    }\n    renderOuterLabel(g, nd, p, r, focused);\n    layer.appendChild(g);\n  });\n}\n\n/* ---------- 凡例 ---------- */\n// 凡例の1行（「？」の中で、色の付いた印と文で出す）\nfunction sp(text) { return '・' + text + '\\n'; }\n\nfunction renderLegend() {\n  var el = document.getElementById('legend'), html;\n\n  if (state.scope === 'child') {\n    html = sp('— 双方向', COLOR.mutual)\n         + sp('→ 指名（本人→他）', COLOR.out)\n         + sp('┄→ 被指名（他→本人）', COLOR.into)\n         + sp('丸の縁の小円＝本人の所属グループ')\n         + (DATA.nodes.some(function (n) { return n.nonresp; }) ? sp('点線の矢印＝相手が未回答（相互か不明）') : '');\n  } else {\n    html = sp('外側の文字＝名字／丸の中＝出席番号')\n         + sp('ノード径＝被指名数')\n         + sp('● 丸が橙＝被指名ゼロ', COLOR.isolate);\n    if (DATA.nodes.some(function (n) { return n.nonresp; })) {\n      html += sp('点線の縁の丸＝未回答（指名のデータなし）');\n      if (state.view === 'all') html += sp('点線の矢印＝相手が未回答（相互か不明）');\n    }\n\n    if (state.view === 'mutual') {\n      html += sp('— 全相互（色分け・バッジなし）', COLOR.mutual);\n    } else if (state.view === 'clique') {\n      html += sp('グループ内の相互のみ表示（線とバッジの色＝グループ）');\n    } else {\n      html += sp('— 相互', COLOR.mutual) + sp('→ 一方向（薄線）', COLOR.oneway);\n    }\n    if (hasSelection()) {\n      var names = state.selected.slice().sort(function (x, y) { return x - y; })\n                    .map(function (i) { return 'G' + i; }).join('・');\n      html += sp(names + ' のみ表示中'\n        + (state.view === 'all' ? '：太線＝グループ内の相互／濃い細線＝メンバーの指名・被指名' : ''),\n        state.selected.length === 1 ? cliqueColor(state.selected[0]) : COLOR.ink);\n    }\n  }\n  if (cmpOn()) {\n    html += sp('並べる：丸の位置は全学期で同じ（出席番号順）')\n         + sp('丸を押す＝その児童を全学期で見る／図の余白を押す＝その学期を1つだけ大きく見る')\n         + sp('グループの番号と色は学期ごとに付け直す（別の学期の G1 は同じ集まりとは限らない）')\n         + sp('太い枠＝上の段で選んでいる学期');\n  } else if (CTX) {\n    html += sp('左上の学期名か、図の余白を押す＝次の学期（最後の次は最初に戻る）');\n  }\n  // 常に出すのは「？」と、絞り込みの状態（どのグループを表示中か）だけ\n  var on = hasSelection() && state.scope !== 'child'\n    ? state.selected.slice().sort(function (x, y) { return x - y; }).map(function (i) { return 'G' + i; }).join('・') + ' のみ表示中' : '';\n  el.innerHTML = '<button type=\"button\" class=\"q\" data-tier=\"small\" aria-label=\"関係図の見方\">？</button>' + (on ? '<span>' + on + '</span>' : '');\n  el.firstChild.setAttribute('data-tip', html.replace(/\\n$/, ''));\n}\n// シートのダイアログ（アプリの外）でも「？」を開けるようにする。アプリは自分の処理を持つ（#qPop がある）\ndocument.addEventListener('DOMContentLoaded', function () {\n  if (document.getElementById('qPop')) return;\n  var pop = document.createElement('div'); pop.id = 'qPop'; pop.hidden = true; pop.setAttribute('role', 'tooltip'); document.body.appendChild(pop);\n  var open = null;\n  var close = function () { if (open) open.setAttribute('aria-expanded', 'false'); open = null; pop.hidden = true; };\n  document.addEventListener('click', function (e) {\n    var b = e.target.closest ? e.target.closest('.q') : null;\n    if (!b) { if (open && !pop.contains(e.target)) close(); return; }\n    if (b === open) { close(); return; }\n    close(); open = b; b.setAttribute('aria-expanded', 'true'); pop.textContent = b.getAttribute('data-tip'); pop.hidden = false;\n    var r = b.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;\n    pop.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left)) + 'px';\n    pop.style.top = (r.bottom + h + 8 < innerHeight ? r.bottom + 4 : Math.max(8, r.top - h - 4)) + 'px';\n  });\n  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });\n});\n\n/* ---------- 下部パネル ---------- */\nfunction panelChild() {\n  var t = state.child, mutual = [], out = [], into = [];\n  DATA.edges.forEach(function (e) {\n    if (e.mutual && (e.a === t || e.b === t)) mutual.push(e.a === t ? e.b : e.a);\n    else if (!e.mutual && e.a === t) out.push(e.b);\n    else if (!e.mutual && e.b === t) into.push(e.a);\n  });\n  var ids = cliquesOf(t);\n  if (isNon(t)) {\n    return '【' + lab(t) + '】  未回答（調査を受けていないので、指名と相互は分からない）\\n'\n      + '被指名 他→本人（' + into.length + '）: ' + labList(into.sort(asc)) + '  ← この子を選んだ側';\n  }\n  var unk = out.filter(isNon);\n  return '【' + lab(t) + '】  所属グループ: ' + (ids.length ? ('G' + ids.join('・G')) : 'なし') + '\\n'\n    + '双方向（' + mutual.length + '）: ' + labList(mutual.sort(asc)) + '\\n'\n    + '指名 本人→他（' + out.length + '）: ' + labList(out.sort(asc)) + '  ← 片思いを含む'\n    + (unk.length ? '（うち未回答の相手 ' + labList(unk.sort(asc)) + '：相互か不明）' : '') + '\\n'\n    + '被指名 他→本人（' + into.length + '）: ' + labList(into.sort(asc)) + '  ← この子を選んだ側';\n}\n\nfunction panelClass() {\n  var iso = DATA.nodes.filter(function (n) { return n.isolate; }).map(function (n) { return n.n; });\n  var s = '■ 被指名ゼロ（' + iso.length + '人）\\n  ' + labList(iso) + '\\n';\n  s += '■ グループ（3名以上・全ペアが相互）\\n';\n  if (!DATA.cliques.length) s += '  検出なし\\n';\n  DATA.cliques.forEach(function (c) {\n    s += '  G' + c.id + '（' + c.size + '名）: ' + labList(c.members) + '\\n';\n  });\n\n  if (DATA.multi.length) {\n    s += '■ 複数グループ（バッジが複数）\\n';\n    DATA.multi.forEach(function (m) { s += '  ' + lab(m.n) + ' → G' + m.cliques.join('・G') + '\\n'; });\n  }\n\n  s += '■ 2名ペア（互いが唯一の相互相手／席替えの根拠として有効）\\n';\n  if (!DATA.pairs.length) s += '  なし\\n';\n  DATA.pairs.forEach(function (p) {\n    s += '  ' + lab(p.members[0]) + ' ↔ ' + lab(p.members[1]) + '\\n';\n  });\n\n  s += '■ グループ外の相互\\n  '\n     + labList(DATA.chained.slice().sort(asc)) + '\\n';\n\n  var none = DATA.nodes.filter(function (n) { return n.mutual === 0; })\n                       .map(function (n) { return n.n; }).sort(asc);\n  s += '■ 相互ゼロ（選び返し合う相手がいない）\\n  ' + labList(none) + '\\n';\n  var non = DATA.nodes.filter(function (n) { return n.nonresp; }).map(function (n) { return n.n; }).sort(asc);\n  if (non.length) s += '■ 未回答（指名のデータなし。相互の有無は不明で、上の分類には入らない）\\n  ' + labList(non) + '\\n';\n\n  s += '別グループへの一方向: '\n     + (DATA.bridges.length\n        ? DATA.bridges.map(function (b) { return lab(b.a) + '→' + lab(b.b); }).join('、')\n        : 'なし')\n     + '\\n  ※別グループへの一方向は対等な関係ではない。線の多さ＝関係の強さではない。';\n  return s;\n}\n\nfunction renderPanel() {\n  document.getElementById('panel').textContent =\n    (state.scope === 'child' && state.child != null) ? panelChild() : panelClass();\n}\n\n/* ---------- 上部サマリ ---------- */\nfunction renderStat() {\n  var iso = DATA.nodes.filter(function (n) { return n.isolate; }).map(function (n) { return n.n; });\n  document.getElementById('stat').textContent =\n    DATA.term + '／在籍' + DATA.nodes.length\n    + (DATA.R < DATA.nodes.length ? '（未回答' + (DATA.nodes.length - DATA.R) + '）' : '')\n    + '・グループ' + DATA.cliques.length\n    + '・被指名ゼロ ' + iso.length + '人';\n}\n\n/* ---------- 分析用テキスト（匿名） ----------\n   外部（AI等）に渡して分析させるための出力。氏名・出席番号は一切含めず、\n   名簿に保存した匿名ラベルのみを使う。対応表は名簿に残るので指摘を児童に戻せる。\n   -------------------------------------------------------------------- */\nfunction buildExportText() {\n  var L = function (n) { return anonOf(n) || '??'; };\n  var N = DATA.nodes.length, R = DATA.R;\n  var mutualEdges = DATA.edges.filter(function (e) { return e.mutual; });\n  var onewayEdges = DATA.edges.filter(function (e) { return !e.mutual && !e.unknown; });\n  var unknownEdges = DATA.edges.filter(function (e) { return e.unknown; });\n  var total = mutualEdges.length * 2 + onewayEdges.length + unknownEdges.length; // 有向の指名総数\n  var rateOf = function (nd) {\n    if (nd.rate != null) return nd.rate;\n    return nd.in / Math.max(1, R - (nd.nonresp ? 0 : 1));\n  };\n  var out = [];\n\n  out.push('# 学級ソシオメトリ 匿名エクスポート');\n  out.push('収集: 肯定指名のみ（「クラスの仲が良いともだち」）／自由選択法（無制限）／記名');\n  out.push('学期: ' + DATA.term + ' ／ 在籍: ' + N + ' ／ 回答: ' + R\n    + ' ／ 指名総数: ' + total + ' ／ 平均指名数(回答者あたり): ' + (R ? (total / R).toFixed(1) : '0'));\n  out.push('注: 被指名率 = 被指名数 ÷ 自分以外の回答者数（未回答がいなければ 在籍-1）。自由選択法のため学期比較は被指名率で行う。');\n  out.push('');\n\n  out.push('## 児童  ラベル, 被指名, 被指名率%, 相互数, 指名数, 所属グループ');\n  DATA.nodes.slice()\n    .sort(function (a, b) { return b.in - a.in || (L(a.n) < L(b.n) ? -1 : 1); })\n    .forEach(function (nd) {\n      var gs = cliquesOf(nd.n).map(function (i) { return 'G' + i; }).join('+') || '-';\n      out.push([L(nd.n), nd.in, (rateOf(nd) * 100).toFixed(1),\n                (nd.nonresp ? '?' : nd.mutual), (nd.nonresp ? '未回答' : (nd.out == null ? '-' : nd.out)), gs].join(', '));\n    });\n  out.push('');\n\n  out.push('## 相互（双方向）' + mutualEdges.length + '組');\n  out.push(mutualEdges.map(function (e) { return L(e.a) + '-' + L(e.b); }).join(' ') || 'なし');\n  out.push('');\n\n  out.push('## 一方向（指名者>被指名者）' + onewayEdges.length + '件');\n  out.push(onewayEdges.map(function (e) { return L(e.a) + '>' + L(e.b); }).join(' ') || 'なし');\n  out.push('');\n\n  if (unknownEdges.length) {\n    out.push('## 未回答者への指名（指名者>被指名者・相手が未回答のため相互か不明）' + unknownEdges.length + '件');\n    out.push(unknownEdges.map(function (e) { return L(e.a) + '>' + L(e.b); }).join(' '));\n    out.push('');\n  }\n\n  out.push('## グループ（極大クリーク・3名以上・全ペアが相互／重複あり）');\n  out.push('注: 全ペアが相互なので内部に中心はない。メンバーは構造上すべて等価。');\n  if (!DATA.cliques.length) out.push('なし');\n  DATA.cliques.forEach(function (c) {\n    out.push('G' + c.id + ' (' + c.size + '名): ' + c.members.map(L).join(' '));\n  });\n  if (DATA.multi.length) {\n    out.push('複数グループ: ' + DATA.multi.map(function (m) {\n      return L(m.n) + '→G' + m.cliques.join('+G'); }).join(' '));\n  }\n  out.push('');\n\n  out.push('## 2名ペア（互いが唯一の相互相手）');\n  out.push(DATA.pairs.map(function (p) {\n    return L(p.members[0]) + '-' + L(p.members[1]); }).join(' ') || 'なし');\n  out.push('');\n\n  out.push('## グループ外の相互');\n  out.push(DATA.chained.map(L).join(' ') || 'なし');\n  out.push('');\n\n  out.push('## 相互ゼロ');\n  out.push(DATA.nodes.filter(function (n) { return n.mutual === 0; })\n    .map(function (n) { return L(n.n); }).join(' ') || 'なし');\n  out.push('');\n\n  var nonList = DATA.nodes.filter(function (n) { return n.nonresp; });\n  if (nonList.length) {\n    out.push('## 未回答（調査を受けていない。指名・相互のデータなし。被指名は有効）');\n    out.push(nonList.map(function (n) { return L(n.n); }).join(' '));\n    out.push('');\n  }\n\n  out.push('## 被指名ゼロ');\n  out.push(DATA.nodes.filter(function (n) { return n.isolate; })\n    .map(function (n) { return L(n.n); }).join(' ') || 'なし');\n  out.push('注: 被指名ゼロは「級内で選ばれていない」であり「嫌われている」ではない。');\n  out.push('    拒否指名は収集していないため、無視と拒否の区別はこのデータではできない。');\n\n  return out.join('\\n');\n}\n\n/* ---------- クリークチップ ---------- */\nfunction buildChips() {\n  var box = document.getElementById('chips');\n  box.innerHTML = '';\n  DATA.cliques.forEach(function (c) {\n    var b = document.createElement('button');\n    b.className = 'chip';\n    b.dataset.cliqueId = c.id;              // 並び順に依存しない\n    b.style.background = cliqueColor(c.id);\n    b.textContent = 'G' + c.id + '（' + c.size + '）';\n    b.title = 'G' + c.id + ': ' + c.members.map(lab).join('、');\n    b.addEventListener('click', function () { UI.toggleClique(c.id); });\n    box.appendChild(b);\n  });\n}\n\nfunction syncChips() {\n  var clear = document.getElementById('clearHL');\n  // 消して詰めると、横に並ぶボタンの位置が動く。枠を残して見えなくする\n  clear.style.visibility = hasSelection() && !cmpOn() ? 'visible' : 'hidden';\n  var chips = document.getElementById('chips').getElementsByClassName('chip');\n  for (var i = 0; i < chips.length; i++) {\n    var id = parseInt(chips[i].dataset.cliqueId, 10);\n    var on = state.selected.indexOf(id) >= 0;\n    chips[i].className = 'chip' + (hasSelection() && !on ? ' off' : '');\n    chips[i].style.borderColor = on ? COLOR.ink : 'transparent';\n  }\n  // 並べる時はグループを選ばない（番号が学期ごとに別なので）。枠は残す\n  document.getElementById('chips').style.visibility = cmpOn() ? 'hidden' : '';\n  syncChipFade();\n}\n// グループのボタンが右にはみ出している間だけ、右端を薄くして「続きがある」と示す\nfunction syncChipFade() {\n  var box = document.getElementById('chips');\n  var more = box.scrollWidth > box.clientWidth + 1 && box.scrollLeft + box.clientWidth < box.scrollWidth - 1;\n  box.classList.toggle('more', more);\n}\n\n/* ---------- 全体描画 ---------- */\nfunction drawInto(edgeLayer, nodeLayer) {\n  edgeLayer.innerHTML = ''; nodeLayer.innerHTML = '';\n  var ctx = { hlNeighbor: neighborsOfHighlight(), childVisible: neighborsOfChild() };\n  if (state.scope === 'class') renderEdgesClass(edgeLayer);\n  else if (state.child != null) renderEdgesChild(edgeLayer);\n  renderNodes(nodeLayer, ctx);\n}\n\nfunction termNames() { return CTX ? CTX.terms.map(function (t) { return t.name; }) : []; }\n\n// 学期を並べる：学期ごとに小さな関係図。ラベルを大きくして、縮めても名前が読める大きさにする\nvar MINI_VIEWBOX = '125 -4 630 526';   // 円環と名字（17）が収まる範囲だけを切り出す\n// 4回以上の時に並べる回（最大3つ）。初めは最初・1つ前・最新（始まりと直近の変化が見える）。学期・読み直しをまたいで保つ\nvar CMP_MAX = 3, PICK = null;\nfunction cmpTerms() {\n  var ns = termNames();\n  if (ns.length <= CMP_MAX) return CTX.terms;\n  PICK = (PICK || []).filter(function (n) { return ns.indexOf(n) >= 0; });\n  if (!PICK.length) PICK = [ns[0], ns[ns.length - 2], ns[ns.length - 1]];\n  return CTX.terms.filter(function (t) { return PICK.indexOf(t.name) >= 0; });\n}\nfunction renderPick(box) {\n  var ns = termNames();\n  if (ns.length <= CMP_MAX) return;\n  var bar = document.createElement('div'); bar.id = 'cmpPick'; bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', '並べる学期（3つまで）');\n  ns.forEach(function (n) {\n    var b = document.createElement('button'); b.type = 'button'; b.textContent = n; b.dataset.v = n;\n    var on = PICK.indexOf(n) >= 0;\n    b.className = on ? 'on' : ''; b.setAttribute('aria-pressed', on ? 'true' : 'false');\n    b.disabled = !on && PICK.length >= CMP_MAX;   // 3つ選んでいる時は、外してから選ぶ（どれが外れるかを予測させない置き換えはしない）\n    if (on && PICK.length === 1) b.disabled = true;   // 最後の1つは外せない\n    b.addEventListener('click', function () {\n      var i = PICK.indexOf(n);\n      if (i >= 0) PICK.splice(i, 1); else PICK.push(n);\n      render();\n    });\n    bar.appendChild(b);\n  });\n  var nt = document.createElement('span'); nt.className = 'note'; nt.textContent = '並べる学期を3つまで選ぶ（外すと別の学期を選べる）';\n  bar.appendChild(nt);\n  box.appendChild(bar);\n}\nfunction renderCompare() {\n  var root = document.getElementById('cmp'), keep = DATA;\n  root.innerHTML = '';\n  var list = cmpTerms();\n  renderPick(root);\n  var box = document.createElement('div'); box.id = 'cmpRow'; root.appendChild(box);\n  list.forEach(function (t) {\n    var cell = document.createElement('div');\n    cell.className = 'sg-mini' + (t.name === CTX.term ? ' cur' : '');\n    cell.dataset.term = t.name;\n    var h = document.createElement('h4'), sm = document.createElement('small');\n    var d = normalize(t.socio);\n    var iso = d.nodes.filter(function (n) { return n.isolate; }).length;\n    h.textContent = t.name;\n    sm.textContent = 'グループ' + d.cliques.length + '・被指名ゼロ ' + iso + '人'\n      + (d.R < d.nodes.length ? '・未回答' + (d.nodes.length - d.R) + '人' : '');\n    h.appendChild(sm); cell.appendChild(h);\n    var svg = document.createElementNS(SVG_NS, 'svg');\n    svg.setAttribute('viewBox', MINI_VIEWBOX);\n    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');\n    svg.setAttribute('class', 'sg-mini-svg');\n    var el = document.createElementNS(SVG_NS, 'g'), nl = document.createElementNS(SVG_NS, 'g');\n    svg.appendChild(el); svg.appendChild(nl); cell.appendChild(svg);\n    useData(d);\n    var sel = state.selected; state.selected = [];\n    LABEL_SIZE = 17;\n    drawInto(el, nl);\n    LABEL_SIZE = 12; state.selected = sel;\n    cell.addEventListener('click', function (e) {\n      if (e.target.closest && e.target.closest('g.nd')) return;   // 丸は児童を選ぶ\n      UI.openTerm(t.name);\n    });\n    box.appendChild(cell);\n  });\n  useData(keep);\n}\n\nfunction syncMode() {\n  var on = !!CTX;\n  document.getElementById('modeCtl').style.display = on ? '' : 'none';\n  document.getElementById('mOne').className = state.mode === 'one' ? 'on' : '';\n  document.getElementById('mCmp').className = state.mode === 'cmp' ? 'on' : '';\n  document.getElementById('sgRoot').classList.toggle('cmp', cmpOn());\n  var nx = document.getElementById('sgNext');\n  nx.style.display = (on && !cmpOn()) ? '' : 'none';\n  if (on) {\n    var ns = termNames(), i = ns.indexOf(CTX.term), next = ns[(i + 1) % ns.length];\n    nx.innerHTML = '';\n    nx.appendChild(document.createTextNode(CTX.term));\n    var sp2 = document.createElement('span'); sp2.textContent = '▶ ' + next; nx.appendChild(sp2);\n    nx.setAttribute('aria-label', '次の学期へ（' + next + '）');\n  }\n}\n\nfunction render() {\n  syncMode();\n  if (cmpOn()) renderCompare();\n  else drawInto(document.getElementById('edgeLayer'), document.getElementById('nodeLayer'));\n  renderLegend(); renderPanel(); renderStat(); syncChips();\n}\n\n/* ---------- 操作 ---------- */\nvar UI = {\n  setScope: function (s) {\n    state.scope = s;\n    if (s === 'child' && state.child == null && DATA.nodes.length) {\n      state.child = DATA.nodes.slice().sort(function (a, b) { return a.n - b.n; })[0].n;\n    }\n    document.getElementById('scClass').className = (s === 'class') ? 'on' : '';\n    document.getElementById('scChild').className = (s === 'child') ? 'on' : '';\n    document.getElementById('classCtl').style.display = (s === 'class') ? '' : 'none';\n    document.getElementById('childCtl').style.display = (s === 'child') ? '' : 'none';\n    if (state.child != null) document.getElementById('childSel').value = state.child;\n    render();\n  },\n\n  setView: function (v) {\n    state.view = v;\n    document.getElementById('vMutual').className = (v === 'mutual') ? 'on' : '';\n    document.getElementById('vClique').className = (v === 'clique') ? 'on' : '';\n    document.getElementById('vAll').className    = (v === 'all')    ? 'on' : '';\n    render();\n  },\n\n  // 1操作で「クリーク＋メンバーの指名・被指名」まで見える\n  toggleClique: function (id) {\n    var i = state.selected.indexOf(id);\n    if (i >= 0) state.selected.splice(i, 1);   // 選択解除\n    else state.selected.push(id);              // 追加（複数選択可）\n    render();                                   // 表示モードは変えない\n  },\n\n  clearSelection: function () { state.selected = []; render(); },\n\n  // 1学期ずつ／並べる。並べる時はグループの選択を外す（番号が学期ごとに別なので）\n  setMode: function (m) {\n    if (!CTX) return;\n    state.mode = m; putMode(m);\n    if (m === 'cmp') state.selected = [];\n    render();\n  },\n\n  // 次の学期へ（最後の次は最初）。学期の切り替えはアプリが行い、mount で戻ってくる\n  nextTerm: function () {\n    if (!CTX) return;\n    var ns = termNames(), i = ns.indexOf(CTX.term);\n    CTX.onTerm(ns[(i + 1) % ns.length]);\n  },\n\n  // 並べた図の1つを押す：その学期を1学期ずつの表示で開く\n  openTerm: function (name) {\n    if (!CTX) return;\n    state.mode = 'one'; putMode('one');\n    if (name === CTX.term) render(); else CTX.onTerm(name);\n  },\n\n  // 分析用テキストの表示切替。出力は常に匿名ラベルのみ（氏名・出席番号は含めない）\n  toggleExport: function () {\n    var box = document.getElementById('exportBox');\n    if (box.style.display !== 'none') {\n      box.style.display = 'none';\n      document.getElementById('exportBtn').className = '';\n      return;\n    }\n    if (!anonReady()) {\n      var lacking = DATA.nodes.filter(function (nd) { return !nd.anon; })\n                              .map(function (nd) { return nd.n; });\n      var panel = document.getElementById('panel');\n      if (MAKE_ANON) {\n        // アプリ：その場で付ける（付いているラベルは変えないので、前に書き出した文との対応は崩れない）\n        panel.textContent = '匿名ラベルの無い児童がいるため出力できません。\\n'\n          + '未設定の出席番号: ' + (lacking.length ? lacking.join(', ') : '(不明)') + '\\n'\n          + '（「名簿」に氏名の無い番号には付けられません。先に氏名を書いてください）\\n\\n';\n        var b = document.createElement('button'); b.type = 'button'; b.textContent = '匿名ラベルを付ける';\n        b.addEventListener('click', function () { b.disabled = true; MAKE_ANON(); });\n        panel.appendChild(b);\n        return;\n      }\n      panel.textContent =\n        '匿名ラベルが未設定のため出力できません。\\n'\n        + '未設定の出席番号: ' + (lacking.length ? lacking.join(', ') : '(不明)') + '\\n\\n'\n        + '対処:\\n'\n        + '(1) その番号が「名簿」に氏名つきで登録されているか確認する\\n'\n        + '(2) メニュー「ソシオメトリ分析 → 匿名ラベルを生成／再生成（分析用）」を実行\\n'\n        + '(3) 関係図を開き直す';\n      return;\n    }\n    document.getElementById('exportText').value = buildExportText();\n    document.getElementById('copyMsg').textContent = '';\n    box.style.display = 'block';\n    document.getElementById('exportBtn').className = 'on';\n  },\n\n  copyExport: function () {\n    var ta = document.getElementById('exportText');\n    ta.select();\n    ta.setSelectionRange(0, ta.value.length);\n    var ok = false;\n    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }\n    document.getElementById('copyMsg').textContent =\n      ok ? 'コピーしました。' : 'コピーできませんでした。枠内を選択して手動でコピーしてください。';\n  },\n\n  pickChild: function (n) {\n    state.child = parseInt(n, 10);\n    document.getElementById('childSel').value = state.child;\n    render();\n  }\n};\nwindow.UI = UI;\n\n/* ---------- 起動 ---------- */\nfunction buildChildSelect() {\n  var sel = document.getElementById('childSel');\n  var keep = state.child;\n  sel.innerHTML = '';\n  DATA.nodes.slice().sort(function (a, b) { return a.n - b.n; }).forEach(function (nd) {\n    var o = document.createElement('option');\n    o.value = nd.n;\n    o.textContent = nd.name ? (nd.n + ' ' + nd.name) : (nd.n + '番');\n    sel.appendChild(o);\n  });\n  if (keep != null) sel.value = keep;\n}\n\nfunction $(id) { return document.getElementById(id); }\n\n/* 学期のデータを入れて描き直す。表示の切り替え（相互のみ／グループ／すべて・1学期ずつ／並べる）と、\n   選んだ児童は学期をまたいで保つ。ctx（アプリだけが渡す）：{ terms:[{name, socio}], term, onTerm } */\nfunction mount(d, ctx) {\n  CTX = (ctx && ctx.terms && ctx.terms.length >= 2 && typeof ctx.onTerm === 'function') ? ctx : null;\n  MAKE_ANON = (ctx && typeof ctx.makeAnon === 'function') ? ctx.makeAnon : null;\n  useData(normalize(d));\n  var keepChild = (state.child != null && nodeByN[state.child]) ? state.child : null;\n  state = { scope: keepChild != null ? state.scope : 'class', view: state.view, child: keepChild, selected: [], mode: state.mode };\n  computeLayout();\n  buildChildSelect();\n  buildChips();\n  $('exportBox').style.display = 'none'; $('exportBtn').className = '';\n  $('scClass').className = (state.scope === 'class') ? 'on' : '';\n  $('scChild').className = (state.scope === 'child') ? 'on' : '';\n  $('classCtl').style.display = (state.scope === 'class') ? '' : 'none';\n  $('childCtl').style.display = (state.scope === 'child') ? '' : 'none';\n\n  try {\n    if (!DATA.nodes.length) {\n      document.getElementById('panel').textContent =\n        '表示するノードがありません。確認: (1)「設定」の最大出席番号が1以上か '\n        + '(2)「指名」の学期名が「設定」と完全一致か (3) 操作パネルで正しい学期を選んだか。';\n      return;\n    }\n    render();\n    if (d && d.ver != null && DATA.ver !== WANT) {\n      document.getElementById('panel').textContent =\n        '⚠ Code.gs と Sociogram の版が違います（Code.gs ' + DATA.ver + '／Sociogram ' + WANT + '）。'\n        + '4つのファイルを同じ版で貼り直してください。\\n\\n' + document.getElementById('panel').textContent;\n    }\n  } catch (err) {\n    document.getElementById('panel').textContent =\n      '描画エラー: ' + (err && err.message ? err.message : err)\n      + '\\n（Code.gs と SocioView.html の版が一致しているか確認してください）';\n  }\n}\n// 1学期ずつの図：余白（丸以外）を押すと次の学期へ。同じ場所を押すだけで順に回す\ndocument.getElementById('svg').addEventListener('click', function (e) {\n  if (!CTX || cmpOn() || state.mode !== 'one') return;\n  if (e.target.closest && e.target.closest('g.nd')) return;\n  UI.nextTerm();\n});\ndocument.getElementById('chips').addEventListener('scroll', syncChipFade, { passive: true });\nwindow.addEventListener('resize', syncChipFade);\nwindow.SocioGramView = { mount: mount };\n\n})();\n</script>\n",
"EntryView": "<style>\n  /* 入力画面の部品。ウェブアプリ（App）とシートのダイアログ（Entry）が同じものを使う。効く範囲を .et の中に閉じる */\n  .et{\n    --target:50px; --unit:8px;\n    --ink:#1B1F2A; --sub:#5B6472; --line:#E2E6EC; --panel:#FFFFFF; --ground:#F6F7F9;\n    --teal:#1F7A8C; --teal-press:#17606E; --amber:#B45309; --hit:#DCEBEE;\n  }\n  .et, .et *{box-sizing:border-box}\n  .et{font-family:\"BIZ UDPGothic\",\"Yu Gothic UI\",\"Yu Gothic\",\"Meiryo\",\"Noto Sans CJK JP\",\"Hiragino Kaku Gothic ProN\",\"Hiragino Sans\",\"Noto Sans JP\",\"IPAexGothic\",\"IPAGothic\",sans-serif; position:relative; height:100%;\n    color:var(--ink); background:var(--ground); font-size:14px;\n    padding:calc(var(--unit)*2); display:grid; grid-template-rows:auto minmax(0,1fr) auto; gap:calc(var(--unit)*2);}\n\n  /* 上の段・名前・下の段を同じ7列に載せ、左端の揃え線を名前の列と共有する */\n  .et-head,.et-foot{grid-template-columns:repeat(7,1fr); column-gap:var(--unit);}\n  .et-head{display:grid; align-items:center;}\n  .et-sel{grid-column:span 2;}\n  .et-seg{grid-column:span 3;}\n  .et-prog{grid-column:span 2;}\n  .et-sel{height:var(--target); width:100%; font-size:16px; font-weight:700; color:var(--ink);\n    border:1px solid var(--line); border-radius:8px; padding:0 var(--unit); background:var(--panel);}\n  /* 区切りの3つも名前の列と同じ幅・同じ間隔（揃え線を増やさない） */\n  .et-seg{display:grid; grid-template-columns:repeat(3,1fr); column-gap:var(--unit);}\n  .et-seg button{height:var(--target); border:1px solid var(--line); border-radius:8px; background:var(--panel);\n    font-size:14px; color:var(--sub); cursor:pointer; padding:0 var(--unit); transition:background-color .1s;}\n  .et-seg button[aria-checked=true]{background:var(--ink); border-color:var(--ink); color:var(--panel); font-weight:700;}\n  .et-prog{font-size:13px; color:var(--sub); text-align:right; line-height:1.5;}\n  .et-prog b{color:var(--ink);}\n\n  /* 名前の並びは「表示の調整」で変えられる（端末ごとに保存）。既定は 7列・高さ50px・文字14px・幅は画面に合わせる */\n  .et-grid{--et-cols:7; --et-colw:minmax(0,1fr); --et-h:var(--target); --et-fs:14px;\n    display:grid; grid-template-columns:repeat(var(--et-cols), var(--et-colw)); column-gap:var(--unit); row-gap:var(--unit);\n    align-content:start; justify-content:start; overflow:auto;}\n  .et-kid{height:var(--et-h); font-size:var(--et-fs); border:1px solid var(--line); border-radius:8px; background:var(--panel);\n    display:flex; align-items:center; gap:var(--unit); padding:0 var(--unit);\n    font-family:inherit; color:var(--ink); cursor:pointer; text-align:left; overflow:hidden;\n    transition:transform .1s;}   /* 塗りは即時に替える（文字色だけ先に白くなり読めない瞬間を作らない） */\n  .et-kid .no{font-size:calc(var(--et-fs)*.85); color:var(--sub); min-width:1.8em; flex:none;}\n  .et-kid .nm{line-height:1.2; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; word-break:break-all;}\n  .et-kid[aria-pressed=true]{background:var(--teal); border-color:var(--teal); color:var(--panel);}\n  .et-kid[aria-pressed=true] .no{color:var(--panel);}\n  .et-kid[aria-pressed=true] .no::before{content:'✓';}\n  .et-kid:active{transform:scale(.97);}\n  .et-kid.is-self{border-style:dashed; background:transparent; color:var(--sub); cursor:default;}\n  .et-kid.is-self:active{transform:none;}\n  .et-kid.is-out{border-style:dashed; background:transparent; color:var(--sub); cursor:default; opacity:.6;}\n  .et-kid.is-out:active{transform:none;}\n\n  .et-foot{display:grid; align-items:center;}\n  .et-msg{grid-column:span 3;}\n  .et-main{grid-column:span 2;}\n  .et-btn{height:var(--target); border-radius:8px; font:inherit; font-weight:700; cursor:pointer;\n    border:1px solid var(--line); background:var(--panel); color:var(--ink); transition:transform .1s, background-color .1s;}\n  .et-btn:active{transform:scale(.97);}\n  .et-main{background:var(--teal); border-color:var(--teal); color:var(--panel); font-size:16px;}\n  .et-main:active{background:var(--teal-press);}\n  .et-btn:disabled{opacity:.45; cursor:default; transform:none;}\n  .et-msg{font-size:13px; color:var(--sub); line-height:1.5; white-space:pre-wrap;}\n  .et-msg.warn{color:var(--amber);}\n\n  /* 表示の調整（頻度が低いので畳む。値は押すとすぐ効く） */\n  .et-lay{position:absolute; left:calc(var(--unit)*2); bottom:calc(var(--unit)*4 + var(--target)); width:calc(var(--target)*9);\n    background:var(--panel); border:1px solid var(--line); border-radius:12px; box-shadow:0 8px 24px rgba(27,31,42,.18);\n    padding:calc(var(--unit)*2); display:grid; row-gap:var(--unit);}\n  .et-lay[hidden]{display:none;}\n  .et-row{display:grid; grid-template-columns:calc(var(--target)*2) var(--target) calc(var(--target)*2) var(--target) 1fr;\n    column-gap:var(--unit); align-items:center;}\n  .et-row .lb{color:var(--sub);}\n  .et-row .val{text-align:center; font-size:16px; font-weight:700; font-variant-numeric:tabular-nums;}\n  .et-step{width:var(--target); height:var(--target); border:1px solid var(--line); border-radius:8px; background:var(--panel);\n    font-size:20px; color:var(--ink); cursor:pointer; transition:transform .1s;}\n  .et-step:active{transform:scale(.95);}\n  .et-step:disabled{opacity:.35; cursor:default; transform:none;}\n  .et-fit{display:grid; grid-template-columns:calc(var(--target)*2) calc(var(--target)*4 + var(--unit)*2); column-gap:var(--unit);}\n  .et-sw{height:var(--target); border:1px solid var(--line); border-radius:8px; background:var(--panel);\n    color:var(--sub); font:inherit; cursor:pointer; padding:0 var(--unit);}\n  .et-sw[aria-checked=true]{background:var(--ink); border-color:var(--ink); color:var(--panel); font-weight:700;}\n  .et-lay .et-note{font-size:12px; color:var(--amber); min-height:1.5em; line-height:1.5;}\n  .et-lay .et-end{display:grid; grid-template-columns:1fr calc(var(--target)*3) calc(var(--target)*3); column-gap:var(--unit);}\n\n  .ldots{display:inline-block;width:1.6em;text-align:left}\n  .ldots::after{content:'';animation:ldots 1.2s steps(1,end) infinite}\n  @keyframes ldots{0%{content:''}25%{content:'.'}50%{content:'..'}75%{content:'...'}}\n  @media (prefers-reduced-motion:reduce){.et *{transition-duration:0s!important;animation-duration:0s!important}.ldots::after{animation:none;content:'...'}}\n</style>\n<div class=\"et\" id=\"etRoot\">\n  <div class=\"et-head\">\n    <select id=\"who\" class=\"et-sel\" data-flow=\"1\" aria-label=\"入力する児童\"></select>\n    <div id=\"seg\" class=\"et-seg\" role=\"radiogroup\" aria-label=\"この児童の回答\">\n      <button type=\"button\" role=\"radio\" data-v=\"named\">名前を選ぶ</button>\n      <button type=\"button\" role=\"radio\" data-v=\"none\">0人</button>\n      <button type=\"button\" role=\"radio\" data-v=\"absent\">欠席（未回答）</button>\n    </div>\n    <div id=\"prog\" class=\"et-prog\"></div>\n  </div>\n\n  <div id=\"grid\" class=\"et-grid\" data-group=\"kids\"></div>\n\n  <div class=\"et-foot\">\n    <button type=\"button\" id=\"prev\" class=\"et-btn\" data-tier=\"std\">◀ 前の児童</button>\n    <button type=\"button\" id=\"layBtn\" class=\"et-btn\" data-tier=\"std\" aria-expanded=\"false\" aria-controls=\"lay\">表示の調整</button>\n    <div id=\"msg\" class=\"et-msg\" aria-live=\"polite\"></div>\n    <button type=\"button\" id=\"next\" class=\"et-btn et-main\" data-tier=\"main\" data-flow=\"3\">保存して次へ ▶</button>\n  </div>\n\n  <div id=\"lay\" class=\"et-lay\" role=\"dialog\" aria-label=\"名前の並びの調整\" hidden>\n    <div class=\"et-row\" data-k=\"cols\"><span class=\"lb\">列数</span><button type=\"button\" class=\"et-step\" data-d=\"-1\" aria-label=\"列を減らす\">−</button><span class=\"val\"></span><button type=\"button\" class=\"et-step\" data-d=\"1\" aria-label=\"列を増やす\">＋</button><span></span></div>\n    <div class=\"et-row\" data-k=\"rows\"><span class=\"lb\">行数</span><button type=\"button\" class=\"et-step\" data-d=\"-1\" aria-label=\"行を減らす\">−</button><span class=\"val\"></span><button type=\"button\" class=\"et-step\" data-d=\"1\" aria-label=\"行を増やす\">＋</button><span class=\"lb\">列数と連動</span></div>\n    <div class=\"et-row\" data-k=\"h\"><span class=\"lb\">高さ</span><button type=\"button\" class=\"et-step\" data-d=\"-1\" aria-label=\"低くする\">−</button><span class=\"val\"></span><button type=\"button\" class=\"et-step\" data-d=\"1\" aria-label=\"高くする\">＋</button><span></span></div>\n    <div class=\"et-row\" data-k=\"w\"><span class=\"lb\">横幅</span><button type=\"button\" class=\"et-step\" data-d=\"-1\" aria-label=\"狭くする\">−</button><span class=\"val\"></span><button type=\"button\" class=\"et-step\" data-d=\"1\" aria-label=\"広くする\">＋</button><span></span></div>\n    <div class=\"et-fit\"><span></span><button type=\"button\" id=\"fitW\" class=\"et-sw\" role=\"switch\" aria-checked=\"true\">横幅を画面に合わせる</button></div>\n    <div class=\"et-row\" data-k=\"fs\"><span class=\"lb\">名前の文字</span><button type=\"button\" class=\"et-step\" data-d=\"-1\" aria-label=\"文字を小さくする\">−</button><span class=\"val\"></span><button type=\"button\" class=\"et-step\" data-d=\"1\" aria-label=\"文字を大きくする\">＋</button><span></span></div>\n    <div id=\"layNote\" class=\"et-note\" aria-live=\"polite\"></div>\n    <div class=\"et-end\"><span></span><button type=\"button\" id=\"layReset\" class=\"et-btn\">元に戻す</button><button type=\"button\" id=\"layClose\" class=\"et-btn\">閉じる</button></div>\n  </div>\n</div>\n<script>\n/* 指名の入力（教師の画面）。\n   紙を出席番号順に重ね、上から1枚ずつ：名前を押す → 「保存して次へ」。\n   状態：named（名前を選ぶ）／none（回答したが0人）／absent（欠席＝未回答）／empty（未入力）\n   保存は1人ずつ。押した瞬間に画面を進め、保存は後ろで順に送る（失敗したらその児童を元に戻して知らせる）。 */\n(function () {\n'use strict';\nvar WANT = 4;   // Code.gs の SOCIO_VER と同じ値\n\n/* mount(payload, opts) で学期のデータを入れる。opts.onSaved：1人分を保存できた時、opts.onDone：最後の児童を保存し終えた時 */\nvar P = {}, OPTS = {}, kids = [], byN = {}, blocked = false;\n/* 保存済みの状態（サーバーに書いた／書いている途中の値）と、いま画面で直している下書き */\nvar saved = {};\nvar cur = null, draft = null;\nvar pending = 0, failed = {}, queue = Promise.resolve();\nvar bound = false;\n\nfunction lab(n) { var k = byN[n]; return k && k.name ? (n + ' ' + k.name) : (n + '番'); }\nfunction clone(s) { return { status: s.status, list: s.list.slice() }; }\nfunction same(a, b) { return a.status === b.status && a.list.slice().sort().join(',') === b.list.slice().sort().join(','); }\nfunction norm(s) {   // 名前を選ぶのに誰も選んでいない＝未入力\n  if (s.status === 'named' && !s.list.length) return { status: 'empty', list: [] };\n  if (s.status === 'empty' && s.list.length) return { status: 'named', list: s.list.slice() };\n  return s;\n}\nfunction mark(s) { return s.status === 'named' ? '✓' : s.status === 'none' ? '0' : s.status === 'absent' ? '欠' : '・'; }\nfunction idx(n) { for (var i = 0; i < kids.length; i++) if (kids[i].n === n) return i; return -1; }\n\n/* ---------- 描画 ---------- */\nfunction renderWho() {\n  var sel = document.getElementById('who');\n  sel.innerHTML = '';\n  kids.forEach(function (k) {\n    var s = (k.n === cur) ? norm(draft) : saved[k.n];\n    var o = document.createElement('option');\n    o.value = k.n;\n    o.textContent = mark(s) + ' ' + lab(k.n) + (failed[k.n] ? '（保存できず）' : '');\n    sel.appendChild(o);\n  });\n  sel.value = cur;\n}\n\nfunction renderSeg() {\n  var v = (draft.status === 'empty') ? 'named' : draft.status;\n  var bs = document.querySelectorAll('#seg button');\n  for (var i = 0; i < bs.length; i++) bs[i].setAttribute('aria-checked', bs[i].dataset.v === v ? 'true' : 'false');\n}\n\nfunction buildGrid() {\n  var g = document.getElementById('grid');\n  g.innerHTML = '';\n  // 在籍外（ほかの学期にだけいる児童）は、番号の位置に押せない空きを置く（アプリだけが slots を渡す）\n  var cells = kids.map(function (k) { return k; }).concat((P.slots || []).map(function (n) { return { n: n, slot: true }; }))\n    .sort(function (a, b) { return a.n - b.n; });\n  cells.forEach(function (k) {\n    if (k.slot) {\n      var o = document.createElement('div');\n      o.className = 'et-kid is-out'; o.dataset.n = k.n; o.setAttribute('aria-hidden', 'true');\n      o.innerHTML = '<span class=\"no\"></span><span class=\"nm\">在籍外</span>';\n      o.querySelector('.no').textContent = String(k.n);\n      g.appendChild(o); return;\n    }\n    var b = document.createElement('button');\n    b.type = 'button'; b.className = 'et-kid'; b.dataset.n = k.n; b.dataset.flow = '2';\n    b.innerHTML = '<span class=\"no\"></span><span class=\"nm\"></span>';\n    b.querySelector('.nm').textContent = k.name || (k.n + '番');\n    b.addEventListener('click', function () { toggle(k.n); });\n    g.appendChild(b);\n  });\n}\n\nfunction renderGrid() {\n  var bs = document.querySelectorAll('#grid button.et-kid');\n  for (var i = 0; i < bs.length; i++) {\n    var n = parseInt(bs[i].dataset.n, 10);\n    var self = (n === cur);\n    var on = !self && draft.list.indexOf(n) >= 0;\n    bs[i].classList.toggle('is-self', self);\n    bs[i].setAttribute('aria-pressed', on ? 'true' : 'false');\n    bs[i].disabled = self || blocked;\n    bs[i].querySelector('.no').textContent = on ? '' : String(n);\n    if (self) bs[i].querySelector('.nm').textContent = '本人';\n    else bs[i].querySelector('.nm').textContent = byN[n].name || (n + '番');\n  }\n}\n\nfunction renderProg() {\n  var c = { named: 0, none: 0, absent: 0, empty: 0 };\n  kids.forEach(function (k) { c[(k.n === cur ? norm(draft) : saved[k.n]).status]++; });\n  var done = c.named + c.none + c.absent;\n  document.getElementById('prog').innerHTML =\n    '入力済 <b>' + done + '／' + kids.length + '</b>（欠席 ' + c.absent + '・0人 ' + c.none + '）<br>'\n    + 'この児童の選択 <b>' + draft.list.length + '</b>名';\n}\n\nfunction renderFoot() {\n  var i = idx(cur);\n  document.getElementById('prev').disabled = (i <= 0) || blocked;\n  var nx = document.getElementById('next');\n  nx.disabled = blocked;\n  nx.textContent = (i === kids.length - 1) ? '保存して閉じる' : '保存して次へ ▶';\n}\n\nfunction render() { renderWho(); renderSeg(); renderGrid(); renderProg(); renderFoot(); }\n\nfunction setMsg(html, warn) {\n  var m = document.getElementById('msg');\n  m.className = 'et-msg' + (warn ? ' warn' : '');\n  m.innerHTML = html;\n}\nfunction esc(t) { return String(t).replace(/[&<>\"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;' }[c]; }); }\nfunction showQueue() {\n  var bad = Object.keys(failed).map(Number);\n  if (bad.length) {\n    setMsg('保存できなかった児童：' + esc(bad.map(lab).join('、')) + '\\n上の一覧で選び直して、もう一度「保存」してください。', true);\n  } else if (pending) {\n    setMsg('保存中<span class=\"ldots\" aria-hidden=\"true\"></span>（' + pending + '人分）');\n  }\n}\n\n/* ---------- 操作 ---------- */\nfunction toggle(n) {\n  if (blocked || n === cur) return;\n  var i = draft.list.indexOf(n);\n  if (i >= 0) draft.list.splice(i, 1); else draft.list.push(n);\n  draft.status = draft.list.length ? 'named' : 'empty';\n  renderSeg(); renderGrid(); renderProg(); renderWho();\n}\n\nfunction setStatus(v) {\n  if (blocked) return;\n  if (v === 'named') { draft.status = draft.list.length ? 'named' : 'empty'; }\n  else { draft.status = v; draft.list = []; }\n  render();\n}\n\nfunction call(name, args) {\n  return new Promise(function (res, rej) {\n    if (!window.google || !google.script || !google.script.run) return rej(new Error('サーバーにつながっていません'));\n    var r = google.script.run.withSuccessHandler(res).withFailureHandler(rej);\n    if (typeof r[name] !== 'function') return rej(new Error('サーバーに「' + name + '」がありません（画面の版 ' + WANT + '）。4つのファイルを同じ版で貼り直してください。'));\n    r[name].apply(r, args);\n  });\n}\n\n// いまの児童の下書きを保存に回す。変わっていなければ何もしない\nfunction commit() {\n  var a = cur, next = norm(draft), prev = saved[a];\n  if (same(next, prev) && !failed[a]) return;\n  saved[a] = clone(next);           // 先に画面へ反映する\n  delete failed[a];\n  pending++;\n  var status = next.status === 'empty' ? 'clear' : next.status;\n  var list = next.list.slice().sort(function (x, y) { return x - y; });\n  queue = queue.then(function () {\n    return call('saveNomination', [P.term, a, status, list]).then(function () {\n      pending--;\n      if (OPTS.onSaved) OPTS.onSaved(a);\n      if (!pending && !Object.keys(failed).length) setMsg(esc(lab(a)) + ' まで保存しました。');\n      else showQueue();\n    }, function (err) {\n      pending--;\n      failed[a] = (err && err.message) ? err.message : String(err);\n      saved[a] = prev;                // 失敗したら元に戻す\n      if (a === cur) draft = clone(prev);\n      render();\n      setMsg('保存できませんでした（' + esc(lab(a)) + '）：' + esc(failed[a]) + '\\n上の一覧で選び直して、もう一度「保存」してください。', true);\n    });\n  });\n  showQueue();\n}\n\nfunction go(n) {\n  cur = n; draft = clone(saved[n]);\n  render();\n}\n\nfunction next() {\n  if (blocked) return;\n  commit();\n  var i = idx(cur);\n  if (i === kids.length - 1) {\n    setMsg('保存中<span class=\"ldots\" aria-hidden=\"true\"></span>' + (OPTS.doneText || ''));\n    queue.then(function () {\n      if (Object.keys(failed).length) return;\n      if (OPTS.onDone) OPTS.onDone(); else setMsg('最後の児童まで保存しました。');\n    });\n    renderWho(); renderProg();\n    return;\n  }\n  go(kids[i + 1].n);\n}\n\nfunction prev() {\n  if (blocked) return;\n  var i = idx(cur);\n  if (i <= 0) return;\n  commit();\n  go(kids[i - 1].n);\n}\n\n/* ---------- 表示の調整（名前の並び。端末ごとに localStorage に保存） ---------- */\nvar LAY_KEY = 'socio.entry.layout.v1';\nvar LAY_DEF = { cols: 7, h: 50, fs: 14, fit: true, w: 140 };\nvar LAY_LIM = { cols: [2, 12, 1], h: [32, 120, 4], fs: [12, 32, 1], w: [80, 320, 10] };   // 最小・最大・刻み\nvar lay = loadLay();\n\nfunction clampLay(k, v) {\n  var L = LAY_LIM[k];\n  v = Math.round(Number(v));   // 刻みには丸めない（既定の 50px を 52px に変えないため）\n  return Math.min(L[1], Math.max(L[0], isFinite(v) ? v : LAY_DEF[k]));\n}\nfunction loadLay() {\n  var o = {};\n  try { o = JSON.parse(localStorage.getItem(LAY_KEY) || '{}') || {}; } catch (e) { o = {}; }\n  var r = { fit: o.fit !== false };\n  ['cols', 'h', 'fs', 'w'].forEach(function (k) { r[k] = clampLay(k, o[k] == null ? LAY_DEF[k] : o[k]); });\n  return r;\n}\nfunction saveLay() { try { localStorage.setItem(LAY_KEY, JSON.stringify(lay)); } catch (e) { /* 保存できない端末では、その回だけ効く */ } }\nfunction rowsFor(c) { return Math.ceil(Math.max(1, kids.length) / c); }\n\nfunction applyLay() {\n  var g = document.getElementById('grid').style;\n  g.setProperty('--et-cols', lay.cols);\n  g.setProperty('--et-colw', lay.fit ? 'minmax(0,1fr)' : (lay.w + 'px'));\n  g.setProperty('--et-h', lay.h + 'px');\n  g.setProperty('--et-fs', lay.fs + 'px');\n  renderLay();\n}\n\nfunction renderLay() {\n  var rows = rowsFor(lay.cols);\n  var vals = { cols: lay.cols + '列', rows: rows + '行', h: lay.h + 'px', fs: lay.fs + 'px', w: lay.fit ? '自動' : lay.w + 'px' };\n  var rs = document.querySelectorAll('#lay .et-row');\n  for (var i = 0; i < rs.length; i++) {\n    var k = rs[i].dataset.k, st = rs[i].querySelectorAll('.et-step');\n    rs[i].querySelector('.val').textContent = vals[k];\n    var dn, up;\n    if (k === 'rows') { dn = rowsFor(LAY_LIM.cols[1]) < rows; up = rowsFor(LAY_LIM.cols[0]) > rows; }\n    else if (k === 'w' && lay.fit) { dn = up = false; }\n    else { dn = lay[k] > LAY_LIM[k][0]; up = lay[k] < LAY_LIM[k][1]; }\n    st[0].disabled = !dn; st[1].disabled = !up;\n  }\n  document.getElementById('fitW').setAttribute('aria-checked', lay.fit ? 'true' : 'false');\n  var note = [];\n  if (lay.h < 50) note.push('高さ50px未満は、指で押すと隣を押しやすい（マウスなら可）。');\n  var gEl = document.getElementById('grid');\n  if (gEl.scrollHeight > gEl.clientHeight + 1 || gEl.scrollWidth > gEl.clientWidth + 1) note.push('名前が窓に収まらないので、スクロールが要る。');\n  var cut = 0, nms = gEl.querySelectorAll('.et-kid .nm');\n  for (var j = 0; j < nms.length; j++) {\n    var n = nms[j], r = n.getBoundingClientRect(), t = n.parentNode.getBoundingClientRect();\n    // 2行で切れている（行の打ち切り）か、ボタンの枠からはみ出している\n    if (n.scrollHeight > n.clientHeight + 1 || n.scrollWidth > n.clientWidth + 1 || r.top < t.top - 1 || r.bottom > t.bottom + 1 || r.right > t.right + 1) cut++;\n  }\n  if (cut) note.push('名前が欠けているボタンが ' + cut + ' 個（高さか横幅を広げるか、文字を小さくする）。');\n  document.getElementById('layNote').textContent = note.join('\\n');\n}\n\nfunction stepLay(k, d) {\n  if (k === 'rows') {   // 行は列から決まる：目的の行数になる列数を探す\n    var rows = rowsFor(lay.cols), c = lay.cols;\n    if (d < 0) { while (c < LAY_LIM.cols[1] && rowsFor(c) >= rows) c++; }\n    else { while (c > LAY_LIM.cols[0] && rowsFor(c) <= rows) c--; }\n    if (rowsFor(c) !== rows) lay.cols = c;\n  } else {\n    lay[k] = clampLay(k, lay[k] + d * LAY_LIM[k][2]);\n  }\n  saveLay(); applyLay();\n}\n\nfunction toggleLayPanel(open) {\n  var p = document.getElementById('lay'), b = document.getElementById('layBtn');\n  if (open == null) open = p.hidden;\n  p.hidden = !open;\n  b.setAttribute('aria-expanded', open ? 'true' : 'false');\n  if (open) renderLay(); else b.focus();\n}\n\n/* ---------- 起動 ---------- */\nfunction visible() { var r = document.getElementById('etRoot'); return !!(r && r.offsetParent !== null); }\n\nfunction bindOnce() {\n  if (bound) return; bound = true;\n  document.getElementById('who').addEventListener('change', function (e) { commit(); go(parseInt(e.target.value, 10)); });\n  var bs = document.querySelectorAll('#seg button');\n  for (var i = 0; i < bs.length; i++) bs[i].addEventListener('click', function (e) { setStatus(e.currentTarget.dataset.v); });\n  document.getElementById('next').addEventListener('click', next);\n  document.getElementById('prev').addEventListener('click', prev);\n  document.getElementById('layBtn').addEventListener('click', function () { toggleLayPanel(); });\n  document.getElementById('layClose').addEventListener('click', function () { toggleLayPanel(false); });\n  document.getElementById('layReset').addEventListener('click', function () {\n    lay = { cols: LAY_DEF.cols, h: LAY_DEF.h, fs: LAY_DEF.fs, fit: LAY_DEF.fit, w: LAY_DEF.w }; saveLay(); applyLay();\n  });\n  document.getElementById('fitW').addEventListener('click', function () { lay.fit = !lay.fit; saveLay(); applyLay(); });\n  var steps = document.querySelectorAll('#lay .et-step');\n  for (var k = 0; k < steps.length; k++) steps[k].addEventListener('click', function (e) {\n    stepLay(e.currentTarget.parentNode.dataset.k, parseInt(e.currentTarget.dataset.d, 10));\n  });\n  window.addEventListener('resize', function () { if (!document.getElementById('lay').hidden) renderLay(); });\n  document.addEventListener('keydown', function (e) {\n    if (!visible()) return;   // ウェブアプリでほかのタブを見ている間は効かせない\n    var inLay = !!(e.target.closest && e.target.closest('#lay'));\n    if (e.key === 'Escape' && !document.getElementById('lay').hidden) { toggleLayPanel(false); return; }\n    if (e.key === 'Enter' && e.target.tagName !== 'SELECT' && !inLay && e.target.id !== 'layBtn') { e.preventDefault(); next(); }\n  });\n}\n\nfunction mount(payload, opts) {\n  P = payload || {}; OPTS = opts || {};\n  kids = (P.kids || []).slice().sort(function (a, b) { return a.n - b.n; });\n  byN = {}; kids.forEach(function (k) { byN[k.n] = k; });\n  blocked = (P.ver !== WANT);\n  saved = {}; failed = {};\n  kids.forEach(function (k) {\n    var list = ((P.rows || {})[k.n] || []).slice();\n    var status = (P.nonresp || []).indexOf(k.n) >= 0 ? 'absent'\n               : list.length ? 'named'\n               : (P.answered || {})[k.n] ? 'none' : 'empty';\n    saved[k.n] = { status: status, list: list };\n  });\n  bindOnce();\n  if (!kids.length) {\n    document.getElementById('grid').innerHTML = '';\n    setMsg('在籍の児童がいません。「設定」の最大出席番号・除外番号を確かめてください。', true); return;\n  }\n  buildGrid();\n  applyLay();\n  var first = kids.filter(function (k) { return saved[k.n].status === 'empty'; })[0] || kids[0];\n  go(first.n);\n\n  if (blocked) {\n    setMsg('Code.gs と入力画面の版が違うので保存できません（Code.gs ' + esc(P.ver) + '／入力画面 ' + WANT + '）。\\n'\n      + 'dist/Code.gs を貼り直してください。', true);\n  } else {\n    var done = kids.filter(function (k) { return saved[k.n].status !== 'empty'; }).length;\n    setMsg(done ? ('入力済の ' + done + '人 はそのまま残っています。未入力の最初の児童から始めます。')\n                : '紙を出席番号順に重ね、名前を押して「保存して次へ」（Enter でも進む）。');\n  }\n}\n\n// いま直している児童を保存に回し、送り終えるのを待つ（学期・タブを切り替える前に呼ぶ）\nfunction flush() { if (cur != null && draft && !blocked) commit(); return queue; }\n\nwindow.EntryView = { mount: mount, flush: flush };\nwindow.__entry = { lay: function () { return lay; }, state: function () { return { cur: cur, draft: draft, saved: saved, pending: pending, failed: failed }; }, queue: function () { return queue; } };\n})();\n</script>\n",
"Analysis": "<!-- 分析（アプリの6つ目のタブ）。児童・散布図・学級・つながりの4つの見方。\n     材料はアプリが持つ全学期の結果（D.per[学期].socio）だけを使い、ここで計算する。サーバーは呼ばない -->\n<style>\n  .an{height:100%; display:grid; grid-template-rows:auto minmax(0,1fr); gap:var(--unit); padding:calc(var(--unit)*2); box-sizing:border-box;}\n  .an *{box-sizing:border-box;}\n  .an-top{display:flex; align-items:center; gap:calc(var(--unit)*2); flex-wrap:wrap;}\n  .an-seg{display:grid; grid-auto-flow:column; grid-auto-columns:calc(var(--target)*2); column-gap:var(--unit);}\n  .an-seg button, .an-btn{height:var(--target); border:1px solid var(--line); border-radius:8px; background:var(--panel); font:inherit; color:var(--sub); cursor:pointer; padding:0 var(--unit); transition:transform .1s;}\n  .an-seg button:active, .an-btn:active{transform:scale(.97);}\n  .an-seg button[aria-checked=true]{background:var(--sel2,#3A4458); border-color:var(--sel2,#3A4458); color:var(--panel); font-weight:700;}   /* 2段目（見方） */\n  #anTools .an-seg button[aria-checked=true]{background:var(--sel3,#5A6680); border-color:var(--sel3,#5A6680);}   /* 3段目（縦の軸） */\n  .an-btn{min-width:var(--target);}\n  .an-sel{height:var(--target); width:calc(var(--target)*4); border:1px solid var(--line); border-radius:8px; font:inherit; font-size:16px; font-weight:700; padding:0 var(--unit); background:var(--panel); color:var(--ink);}\n  .an-sw{display:inline-flex; align-items:center; gap:var(--unit); height:var(--target); border:0; background:none; font:inherit; color:var(--ink); cursor:pointer; padding:0;}\n  .an-sw:disabled{color:var(--sub); cursor:default; opacity:.6;}\n  #anTrail{width:calc(var(--unit)*32); justify-content:flex-start;}   /* 文の長さ（学期名）で横の？を動かさない */\n  .an-sw i{width:calc(var(--unit)*5); height:calc(var(--unit)*3); border-radius:12px; background:var(--line); position:relative; flex:none;}\n  .an-sw i::after{content:''; position:absolute; left:2px; top:2px; width:20px; height:20px; border-radius:50%; background:var(--panel); transition:transform .1s;}\n  .an-sw[aria-checked=true] i{background:var(--teal);}\n  .an-sw[aria-checked=true] i::after{transform:translateX(16px);}\n  .an-body{min-height:0; overflow:auto;}\n  .an-card{background:var(--panel); border:1px solid var(--line); border-radius:12px; padding:calc(var(--unit)*1.5) calc(var(--unit)*2);}\n  .an-card h3{font-size:15px; margin:0; min-height:var(--target); display:flex; align-items:center; gap:0;}\n  .an-note{font-size:13px; color:var(--sub); line-height:1.5; margin:0;}\n  .an-info{margin:0; min-height:var(--target); display:flex; align-items:center; gap:calc(var(--unit)*2); font-size:15px; font-weight:700;}\n  .an-info .sub{font-weight:400; color:var(--sub);}\n  .an-tbl{border-collapse:separate; border-spacing:0; width:auto; font-size:15px; font-variant-numeric:tabular-nums;}\n  .an-tbl th{background:var(--head); color:var(--ink); border-bottom:1px solid var(--line); text-align:left; padding:var(--unit) calc(var(--unit)*1.5); white-space:nowrap; font-weight:700;}\n  .an-tbl td{padding:calc(var(--unit)*.5) calc(var(--unit)*1.5); border-top:1px solid var(--line); vertical-align:top; max-width:320px;}\n  .an-tbl .num{text-align:right; white-space:nowrap;}\n  .an-tbl td .sub{display:block; font-size:13px; color:var(--sub); line-height:1.4;}\n  .an-warn{color:var(--amber-ink); font-weight:700;}\n  /* 児童 */\n  .an-pick{display:flex; flex-wrap:wrap; gap:var(--unit); align-items:center; margin-top:calc(var(--unit)*2);}\n  .an-pick .an-btn{min-width:calc(var(--unit)*10);}\n  .an-pick .an-btn.on{background:var(--sel3,#5A6680); border-color:var(--sel3,#5A6680); color:var(--panel); font-weight:700;}   /* 3段目 */\n  .an-pick .an-btn.on::before{content:'✓ ';}\n  .an-pick .an-btn:disabled{opacity:.45; cursor:default;}\n  .an-terms{display:grid; gap:calc(var(--unit)*2); margin-top:calc(var(--unit)*2);}\n  .an-ego{display:block; width:100%; height:auto; max-height:220px;}\n  .an-list{margin:var(--unit) 0 0; display:grid; grid-template-columns:auto 1fr; gap:calc(var(--unit)*.5) calc(var(--unit)*1.5); font-size:14px; line-height:1.5;}\n  .an-list dt{color:var(--sub); white-space:nowrap;}\n  .an-list dd{margin:0;}\n  .an-tag{display:inline-block; font-size:11px; font-weight:700; border:1px solid currentColor; border-radius:4px; padding:0 4px; margin-left:4px; line-height:1.4;}\n  .an-tag.new{color:var(--teal-ink);} .an-tag.keep{color:var(--sub);}\n  .an-key{display:inline-flex; align-items:center; gap:4px; margin-right:calc(var(--unit)*2);}\n  .an-key svg{flex:none;}\n  /* 散布図 */\n  .an-plot{display:grid; grid-template-rows:auto minmax(0,1fr) auto; height:100%; min-height:0; gap:var(--unit);}\n  .an-plot svg{width:100%; height:100%; display:block; background:var(--panel); border:1px solid var(--line); border-radius:12px;}\n  .an-plot .pt{cursor:pointer;}\n  .an-plot .pt circle{stroke:var(--panel); stroke-width:1.5;}\n  .an-plot .pt.cur circle{stroke:var(--ink); stroke-width:3;}\n  .an-plot text{font-family:inherit;}\n  /* つながり */\n  .an-tbl td.who{white-space:nowrap;}\n  .an-two{display:grid; grid-template-columns:minmax(0,1.2fr) minmax(0,1fr); gap:calc(var(--unit)*2); align-items:start;}\n  .an-col{display:grid; gap:calc(var(--unit)*2);}\n  /* つながり：カードの位置と大きさを中身の長さで変えない。左は1枚で縦いっぱい、右は3枚を同じ高さに分け、はみ出す分はカードの中で動かす */\n  .an-two.fix{height:100%; align-items:stretch; grid-template-rows:minmax(0,1fr);}\n  .an-two.fix > .an-col{min-height:0;}\n  .an-two.fix > .an-col:first-child{grid-template-rows:minmax(0,1fr);}\n  .an-two.fix > .an-col:last-child{grid-template-rows:repeat(3, minmax(0,1fr));}\n  .an-two.fix .an-card{min-height:0; overflow:auto; box-sizing:border-box;}\n  #anOff{height:3em; overflow:auto; margin:0;}   /* 図に無い児童の行は、有無にかかわらず2行分（図の大きさを変えない） */\n  #anChildTbl td.num, #anChildTbl th.num{width:5.5em;}\n  #anChildTbl td:nth-child(7), #anChildTbl th:nth-child(7){width:7em;}\n  #anChildTbl td:nth-child(8), #anChildTbl th:nth-child(8){width:9em;}\n  @media (prefers-reduced-motion:reduce){.an *{transition-duration:0s!important}}\n</style>\n\n<div class=\"an\" id=\"anRoot\">\n  <div class=\"an-top\">\n    <div id=\"anSub\" class=\"an-seg\" role=\"radiogroup\" aria-label=\"分析の見方\">\n      <button type=\"button\" role=\"radio\" data-v=\"child\">児童</button>\n      <button type=\"button\" role=\"radio\" data-v=\"plot\">散布図</button>\n      <button type=\"button\" role=\"radio\" data-v=\"class\">学級</button>\n      <button type=\"button\" role=\"radio\" data-v=\"link\">つながり</button>\n    </div>\n    <div id=\"anTools\" class=\"an-top\"></div>\n  </div>\n  <div id=\"anBody\" class=\"an-body\"></div>\n</div>\n\n<script>\n(function () {\n'use strict';\nvar KEY = 'socio.app.analysis.v1';\nvar C = { teal: '#1F7A8C', amber: '#B45309', out: '#C2410C', into: '#2563EB', gray: '#AAB4C0', ink: '#1B1F2A', sub: '#5B6472', line: '#E2E6EC', white: '#FFFFFF' };\nvar D = null, OPT = {}, CACHE = {};\nvar S = { sub: 'child', child: null, y: 'out', trail: false, pt: null };\ntry { var sv = JSON.parse(localStorage.getItem(KEY) || '{}'); ['sub', 'child', 'y', 'trail'].forEach(function (k) { if (sv[k] != null) S[k] = sv[k]; }); } catch (e) { /* 覚えられない端末ではその回だけ */ }\nfunction save() { try { localStorage.setItem(KEY, JSON.stringify({ sub: S.sub, child: S.child, y: S.y, trail: S.trail })); } catch (e) { /* 同上 */ } }\n\nfunction $(id) { return document.getElementById(id); }\nfunction esc(t) { return String(t == null ? '' : t).replace(/[&<>\"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;' }[c]; }); }\nfunction pct(v) { return v == null || isNaN(v) ? '－' : Math.round(v * 100) + '%'; }\nfunction r2(v) { return v == null || isNaN(v) ? '－' : (Math.round(v * 100) / 100).toFixed(2); }\n// 説明は「？」に畳む（開くのはアプリの共通の処理）\nfunction qb(tip, label) { return '<button type=\"button\" class=\"q\" data-tier=\"small\" aria-label=\"' + esc(label || '説明') + '\" data-tip=\"' + esc(tip) + '\">？</button>'; }\nfunction svgEl(tag, at) { var e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (var k in at) e.setAttribute(k, at[k]); return e; }\n\n/* ---------- 学期ごとの材料（関係の集合にして覚える） ---------- */\nfunction T(term) {\n  if (!term || !D || !D.per[term] || !D.per[term].socio) return null;\n  if (CACHE[term]) return CACHE[term];\n  var s = D.per[term].socio, by = {}, outs = {}, ins = {}, mu = {};\n  s.nodes.forEach(function (n) { by[n.n] = n; outs[n.n] = {}; ins[n.n] = {}; mu[n.n] = {}; });\n  var total = 0, unknown = 0, mpairs = 0;\n  s.edges.forEach(function (e) {\n    var add = function (a, b) { if (outs[a]) outs[a][b] = true; if (ins[b]) ins[b][a] = true; total++; };\n    add(e.a, e.b);\n    if (e.mutual) { add(e.b, e.a); mu[e.a][e.b] = true; mu[e.b][e.a] = true; mpairs++; }\n    if (e.unknown) unknown++;\n  });\n  return (CACHE[term] = { term: term, nodes: s.nodes.slice().sort(function (a, b) { return a.n - b.n; }), by: by, outs: outs, ins: ins, mu: mu,\n    total: total, unknown: unknown, mpairs: mpairs, cliques: s.cliques || [], R: s.R });\n}\nfunction keys(o) { return Object.keys(o || {}).map(Number).sort(function (a, b) { return a - b; }); }\nfunction name(n) { for (var i = D.terms.length - 1; i >= 0; i--) { var t = T(D.terms[i]); if (t && t.by[n] && t.by[n].name) return t.by[n].name; } return ''; }\nfunction lab(n) { var nm = name(n); return n + (nm ? ' ' + nm : ''); }\nfunction labs(a) { return a.length ? esc(a.map(lab).join('、')) : 'なし'; }\nfunction prevTerm(term) { var i = D.terms.indexOf(term); return i > 0 ? D.terms[i - 1] : null; }\n// 相互率：挙げた相手のうち、挙げ返してくれた割合（指名0・未回答は分からない）\nfunction recip(t, n) { var nd = t.by[n]; if (!nd || nd.nonresp || !nd.out) return null; return nd.mutual / nd.out; }\n\n/* ---------- 枠 ---------- */\nfunction mount(data, opt) {\n  D = data; OPT = opt || {}; CACHE = {};\n  var last = T(D.terms[D.terms.length - 1]);\n  if (last && (S.child == null || !last.by[S.child])) S.child = last.nodes.length ? last.nodes[0].n : null;\n  render();\n}\nfunction usesTerm() { return S.sub !== 'class'; }\nfunction setSub(v) { S.sub = v; S.pt = null; save(); render(); if (OPT.onSub) OPT.onSub(); }\nfunction render() {\n  var bs = $('anSub').querySelectorAll('button');\n  for (var i = 0; i < bs.length; i++) bs[i].setAttribute('aria-checked', bs[i].dataset.v === S.sub ? 'true' : 'false');\n  $('anTools').innerHTML = ''; $('anBody').style.overflow = 'auto';\n  if (!D || !D.terms || !D.terms.length) { $('anBody').innerHTML = '<p class=\"an-note\">「設定」に学期がありません。</p>'; return; }\n  ({ child: viewChild, plot: viewPlot, 'class': viewClass, link: viewLink })[S.sub]();\n}\nfunction term() { return OPT.term ? OPT.term() : D.terms[D.terms.length - 1]; }\n\n/* ---------- 児童：1人を学期ごとに ---------- */\nfunction viewChild() {\n  var all = {}; D.terms.forEach(function (tm) { var t = T(tm); if (t) t.nodes.forEach(function (n) { all[n.n] = true; }); });\n  var list = keys(all);\n  if (!list.length) { $('anBody').innerHTML = '<p class=\"an-note\">在籍の児童がいません。</p>'; return; }\n  if (list.indexOf(S.child) < 0) S.child = list[0];\n  var tools = $('anTools');\n  tools.innerHTML = '<button type=\"button\" class=\"an-btn\" id=\"anPrev\" aria-label=\"前の児童\">◀</button>'\n    + '<select id=\"anKid\" class=\"an-sel\" aria-label=\"児童\">' + list.map(function (n) { return '<option value=\"' + n + '\"' + (n === S.child ? ' selected' : '') + '>' + esc(lab(n)) + '</option>'; }).join('') + '</select>'\n    + '<button type=\"button\" class=\"an-btn\" id=\"anNext\" aria-label=\"次の児童\">▶</button>'\n    + qb('相互率＝挙げた相手のうち、挙げ返してくれた割合。\\nグループ＝3人以上の全員が相互の輪（関係図の G と同じ番号）。\\n名前の後ろの「新」＝前の学期には無かった関係、「続」＝前の学期から続いている関係。', '児童の画面の説明');\n  var go = function (n) { S.child = n; save(); render(); };\n  $('anKid').onchange = function (e) { go(parseInt(e.target.value, 10)); };\n  var i = list.indexOf(S.child);\n  $('anPrev').disabled = i <= 0; $('anNext').disabled = i >= list.length - 1;\n  $('anPrev').onclick = function () { if (i > 0) go(list[i - 1]); };\n  $('anNext').onclick = function () { if (i < list.length - 1) go(list[i + 1]); };\n\n  var n = S.child;\n  var h = '<div class=\"an-card\"><table class=\"an-tbl\" id=\"anChildTbl\"><thead><tr><th>学期</th><th class=\"num\">被指名</th><th class=\"num\">被指名率</th><th class=\"num\">指名</th><th class=\"num\">相互</th>'\n        + '<th class=\"num\">相互率</th><th>グループ</th><th>状態</th></tr></thead><tbody>';\n  D.terms.forEach(function (tm) {\n    var t = T(tm), nd = t && t.by[n];\n    if (!nd) { h += '<tr><td>' + esc(tm) + '</td><td colspan=\"7\" class=\"an-note\">在籍していない</td></tr>'; return; }\n    var st = (D.per[tm].ranking || []).filter(function (r) { return r.n === n; })[0];\n    h += '<tr><td>' + esc(tm) + '</td><td class=\"num\">' + nd.in + '</td><td class=\"num\">' + pct(nd.rate) + '</td>'\n       + '<td class=\"num\">' + (nd.nonresp ? '未回答' : nd.out) + '</td><td class=\"num\">' + (nd.nonresp ? '不明' : nd.mutual) + '</td>'\n       + '<td class=\"num\">' + pct(recip(t, n)) + '</td><td>' + (nd.cliques && nd.cliques.length ? 'G' + nd.cliques.join('・G') : '') + '</td>'\n       + '<td' + (nd.isolate ? ' class=\"an-warn\"' : '') + '>' + esc(st ? st.status : '') + '</td></tr>';\n  });\n  h += '</tbody></table></div>';\n  h += '<p class=\"an-note\" style=\"margin-top:16px\">'\n     + '<span class=\"an-key\"><svg width=\"28\" height=\"8\"><line x1=\"0\" y1=\"4\" x2=\"28\" y2=\"4\" stroke=\"' + C.teal + '\" stroke-width=\"3\"/></svg>相互</span>'\n     + '<span class=\"an-key\"><svg width=\"28\" height=\"8\"><line x1=\"0\" y1=\"4\" x2=\"28\" y2=\"4\" stroke=\"' + C.out + '\" stroke-width=\"2\"/></svg>この児童が挙げた（返されていない）</span>'\n     + '<span class=\"an-key\"><svg width=\"28\" height=\"8\"><line x1=\"0\" y1=\"4\" x2=\"28\" y2=\"4\" stroke=\"' + C.into + '\" stroke-width=\"2\" stroke-dasharray=\"5 3\"/></svg>この児童を挙げた（返していない）</span>'\n     + '<span class=\"an-tag new\">新</span> <span class=\"an-tag keep\">続</span> 前の学期から</p>';\n  // 4回以上：カードに並べる回を最大3つ選ぶ（初めは最初・1つ前・最新）。カードの大きさは3つ並べた時のまま\n  var shown = D.terms;\n  if (D.terms.length > 3) {\n    S.pick = (S.pick || []).filter(function (x) { return D.terms.indexOf(x) >= 0; });\n    if (!S.pick.length) S.pick = [D.terms[0], D.terms[D.terms.length - 2], D.terms[D.terms.length - 1]];\n    shown = D.terms.filter(function (x) { return S.pick.indexOf(x) >= 0; });\n    h += '<div class=\"an-pick\" role=\"group\" aria-label=\"並べる学期（3つまで）\">' + D.terms.map(function (x) {\n      var on = S.pick.indexOf(x) >= 0, dis = (!on && S.pick.length >= 3) || (on && S.pick.length === 1);\n      return '<button type=\"button\" class=\"an-btn' + (on ? ' on' : '') + '\" data-pick=\"' + esc(x) + '\" aria-pressed=\"' + on + '\"' + (dis ? ' disabled' : '') + '>' + esc(x) + '</button>';\n    }).join('') + '<span class=\"an-note\">カードに並べる学期を3つまで選ぶ（外すと別の学期を選べる）</span></div>';\n  }\n  h += '<div class=\"an-terms\" style=\"grid-template-columns:repeat(' + shown.length + ',minmax(0,1fr))\">';\n  shown.forEach(function (tm) { h += '<div class=\"an-card\" data-term=\"' + esc(tm) + '\"><h3>' + esc(tm) + '</h3></div>'; });\n  $('anBody').innerHTML = h + '</div>';\n  shown.forEach(function (tm) { egoCard($('anBody').querySelector('[data-term=\"' + tm + '\"]'), tm, n); });\n  var pk = $('anBody').querySelector('.an-pick');\n  if (pk) pk.onclick = function (e) {\n    var b = e.target.closest('button[data-pick]'); if (!b || b.disabled) return;\n    var i = S.pick.indexOf(b.dataset.pick);\n    if (i >= 0) S.pick.splice(i, 1); else S.pick.push(b.dataset.pick);\n    var top = $('anBody').scrollTop; render(); $('anBody').scrollTop = top;\n  };\n}\n\nfunction egoCard(box, tm, n) {\n  var t = T(tm), nd = t && t.by[n];\n  if (!nd) { box.insertAdjacentHTML('beforeend', '<p class=\"an-note\">在籍していない</p>'); return; }\n  var mu = keys(t.mu[n]), out = keys(t.outs[n]).filter(function (b) { return !t.mu[n][b]; }), inn = keys(t.ins[n]).filter(function (a) { return !t.mu[n][a]; });\n  var pv = prevTerm(tm), p = pv ? T(pv) : null;\n  var mark = function (set) { return function (b) { var was = p && p.by[n] && set(p, b); return esc(lab(b)) + (p && p.by[n] ? (was ? '<span class=\"an-tag keep\">続</span>' : '<span class=\"an-tag new\">新</span>') : ''); }; };\n  var W = 260, H = 200, cx = W / 2, cy = H / 2, R = 78;\n  var svg = svgEl('svg', { 'class': 'an-ego', viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': tm + ' の ' + lab(n) + ' の関係' });\n  var defs = svgEl('defs', {});\n  [['o', C.out], ['i', C.into]].forEach(function (m) {\n    var mk = svgEl('marker', { id: 'anA' + m[0] + tm, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 6, markerHeight: 6, orient: 'auto' });\n    mk.appendChild(svgEl('path', { d: 'M0,0 L10,5 L0,10 z', fill: m[1] })); defs.appendChild(mk);\n  });\n  svg.appendChild(defs);\n  var nb = mu.concat(out, inn);\n  nb.forEach(function (b, i) {\n    var a = -Math.PI / 2 + 2 * Math.PI * i / Math.max(nb.length, 1), x = cx + R * Math.cos(a), y = cy + R * Math.sin(a) * 0.85;\n    var dx = x - cx, dy = y - cy, L = Math.sqrt(dx * dx + dy * dy) || 1, ux = dx / L, uy = dy / L;\n    var isMu = t.mu[n][b], isOut = !isMu && t.outs[n][b];\n    var x1 = cx + ux * 16, y1 = cy + uy * 16, x2 = x - ux * 12, y2 = y - uy * 12;\n    var at = isMu ? { stroke: C.teal, 'stroke-width': 3 }\n           : isOut ? { stroke: C.out, 'stroke-width': 2, 'marker-end': 'url(#anAo' + tm + ')' }\n           : { stroke: C.into, 'stroke-width': 2, 'stroke-dasharray': '5 3', 'marker-end': 'url(#anAi' + tm + ')' };\n    if (!isMu && !isOut) { var sx = x1, sy = y1; x1 = x2; y1 = y2; x2 = sx; y2 = sy; }\n    at.x1 = x1; at.y1 = y1; at.x2 = x2; at.y2 = y2; svg.appendChild(svgEl('line', at));\n    svg.appendChild(svgEl('circle', { cx: x, cy: y, r: 10, fill: isMu ? C.teal : C.white, stroke: isMu ? C.teal : C.gray, 'stroke-width': 1.5 }));\n    var tx = svgEl('text', { x: x, y: y + 3.5, 'text-anchor': 'middle', 'font-size': 10, fill: isMu ? C.white : C.ink }); tx.textContent = b; svg.appendChild(tx);\n  });\n  svg.appendChild(svgEl('circle', { cx: cx, cy: cy, r: 15, fill: nd.isolate ? C.amber : C.ink, stroke: C.white, 'stroke-width': 2, 'stroke-dasharray': nd.nonresp ? '3 2' : '' }));\n  var ct = svgEl('text', { x: cx, y: cy + 4, 'text-anchor': 'middle', 'font-size': 12, 'font-weight': 700, fill: C.white }); ct.textContent = n; svg.appendChild(ct);\n  if (!nb.length) { var e = svgEl('text', { x: cx, y: cy + 40, 'text-anchor': 'middle', 'font-size': 12, fill: C.sub }); e.textContent = nd.nonresp ? '未回答・挙げられていない' : 'つながりなし'; svg.appendChild(e); }\n  box.appendChild(svg);\n  var lost = p && p.by[n] ? keys(p.mu[n]).filter(function (b) { return !t.mu[n][b]; }) : [];\n  var h = '<dl class=\"an-list\">';\n  if (nd.nonresp) h += '<dt>この学期</dt><dd>未回答（挙げた相手は分からない）</dd>';\n  else {\n    h += '<dt>相互</dt><dd>' + (mu.length ? mu.map(mark(function (q, b) { return q.mu[n][b]; })).join('、') : 'なし') + '</dd>';\n    h += '<dt>挙げた</dt><dd>' + (out.length ? out.map(mark(function (q, b) { return q.outs[n][b]; })).join('、') : 'なし') + '</dd>';\n  }\n  h += '<dt>挙げられた</dt><dd>' + (inn.length ? inn.map(mark(function (q, b) { return q.ins[n][b]; })).join('、') : 'なし') + '</dd>';\n  if (p && p.by[n]) h += '<dt>消えた相互</dt><dd>' + labs(lost) + '</dd>';\n  box.insertAdjacentHTML('beforeend', h + '</dl>');\n}\n\n/* ---------- 散布図：被指名率 × 指名数（または相互率） ---------- */\nfunction viewPlot() {\n  var tm = term(), t = T(tm), pv = prevTerm(tm), p = pv ? T(pv) : null;\n  $('anTools').innerHTML = '<span class=\"an-note\">縦の軸</span><div id=\"anY\" class=\"an-seg\" role=\"radiogroup\" aria-label=\"縦の軸\">'\n    + '<button type=\"button\" role=\"radio\" data-v=\"out\">指名数</button><button type=\"button\" role=\"radio\" data-v=\"recip\">相互率</button></div>'\n    // 前の学期が無い時も同じ場所に置き、押せなくする（？の位置を学期で動かさない）\n    + '<button type=\"button\" id=\"anTrail\" class=\"an-sw\" data-tier=\"std\" role=\"switch\" aria-checked=\"' + (!!p && S.trail) + '\"' + (p ? '' : ' disabled') + '><i></i>' + (p ? esc(pv) + 'からの動き（全員）' : '前の学期からの動き（全員）') + '</button>'\n    + qb('点線＝中央値。橙の点＝被指名ゼロ。\\n指名数は「何人書いてもよい」調査なので、書き方の癖が混ざる。相互率（挙げた相手から挙げ返された割合）で見ると癖が減る。\\n点を押すと値と前の学期の位置（白い点）を出す。', '散布図の説明');\n  var ys = $('anY').querySelectorAll('button');\n  for (var i = 0; i < ys.length; i++) { ys[i].setAttribute('aria-checked', ys[i].dataset.v === S.y ? 'true' : 'false'); ys[i].onclick = function (e) { S.y = e.currentTarget.dataset.v; save(); render(); }; }\n  if (p) $('anTrail').onclick = function () { S.trail = !S.trail; save(); render(); };\n  $('anBody').style.overflow = 'hidden';\n  if (!t || !t.nodes.length) { $('anBody').innerHTML = '<p class=\"an-note\">在籍の児童がいません。</p>'; return; }\n  $('anBody').innerHTML = '<div class=\"an-plot\"><p id=\"anPtInfo\" class=\"an-info\"></p><svg id=\"anSvg\"></svg><p id=\"anOff\" class=\"an-note\"></p></div>';\n\n  var yOf = function (tt, n) { var nd = tt.by[n]; if (!nd || nd.nonresp) return null; return S.y === 'out' ? nd.out : recip(tt, n); };\n  var pts = [], off = [];\n  t.nodes.forEach(function (nd) { var y = yOf(t, nd.n); if (y == null) off.push(nd.n); else pts.push({ n: nd.n, x: nd.rate, y: y, iso: nd.isolate }); });\n  var svg = $('anSvg'), box = svg.getBoundingClientRect(), W = Math.max(400, box.width), H = Math.max(240, box.height);\n  svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);\n  var m = { l: 56, r: 24, t: 28, b: 44 };   // 上は区画の名前の行\n  var xs = pts.map(function (q) { return q.x; }), yv = pts.map(function (q) { return q.y; });\n  if (p && S.trail) p.nodes.forEach(function (nd) { xs.push(nd.rate || 0); var y = yOf(p, nd.n); if (y != null) yv.push(y); });\n  var xstep = Math.max(0.05, Math.ceil(Math.max.apply(null, xs.concat([0])) / 4 / 0.05) * 0.05), xmax = xstep * 4;   // 目盛りは5%刻みの4等分\n  var ystep = S.y === 'out' ? Math.max(1, Math.ceil(Math.max.apply(null, yv.concat([1])) / 4)) : 0.25;\n  var ymax = S.y === 'out' ? ystep * Math.ceil(Math.max.apply(null, yv.concat([1])) / ystep) : 1;\n  var pad = 0.08;   // 端の点が枠で切れないよう、上と右に余白をとる\n  var X = function (v) { return m.l + (W - m.l - m.r) * v / (xmax * (1 + pad)); }, Y = function (v) { return H - m.b - (H - m.t - m.b) * v / (ymax * (1 + pad)); };\n  var med = function (a) { var s = a.slice().sort(function (x, y) { return x - y; }), k = s.length; return k ? (k % 2 ? s[(k - 1) / 2] : (s[k / 2 - 1] + s[k / 2]) / 2) : 0; };\n  var mx = med(pts.map(function (q) { return q.x; })), my = med(pts.map(function (q) { return q.y; }));\n  var add = function (tag, at, txt) { var e = svgEl(tag, at); if (txt != null) e.textContent = txt; svg.appendChild(e); return e; };\n  // 目盛り\n  for (var k = 0; k <= 4; k++) {\n    var xv = xstep * k, yy = S.y === 'out' ? ystep * k : 0.25 * k;\n    if (yy > ymax + 1e-9) yy = null;\n    add('line', { x1: X(xv), y1: m.t, x2: X(xv), y2: H - m.b, stroke: C.line });\n    add('text', { x: X(xv), y: H - m.b + 16, 'text-anchor': 'middle', 'font-size': 11, fill: C.sub }, Math.round(xv * 100) + '%');\n    if (yy == null) continue;\n    add('line', { x1: m.l, y1: Y(yy), x2: W - m.r, y2: Y(yy), stroke: C.line });\n    add('text', { x: m.l - 8, y: Y(yy) + 4, 'text-anchor': 'end', 'font-size': 11, fill: C.sub }, S.y === 'out' ? yy + '人' : Math.round(yy * 100) + '%');\n  }\n  add('text', { x: (m.l + W - m.r) / 2, y: H - 8, 'text-anchor': 'middle', 'font-size': 12, fill: C.ink }, '被指名率（挙げられやすさ）→');\n  add('text', { x: 14, y: (m.t + H - m.b) / 2, 'text-anchor': 'middle', 'font-size': 12, fill: C.ink, transform: 'rotate(-90 14 ' + (m.t + H - m.b) / 2 + ')' },\n      S.y === 'out' ? '指名数（挙げた人数）→' : '相互率（挙げた相手から返された割合）→');\n  // 中央値の線と4つの区画の名前\n  add('line', { x1: X(mx), y1: m.t, x2: X(mx), y2: H - m.b, stroke: C.sub, 'stroke-dasharray': '4 4' });\n  add('line', { x1: m.l, y1: Y(my), x2: W - m.r, y2: Y(my), stroke: C.sub, 'stroke-dasharray': '4 4' });\n  var Q = S.y === 'out'\n    ? ['挙げるが、挙げられにくい', '挙げ、挙げられる', '挙げも挙げられもしにくい', '挙げられるが、あまり挙げない']\n    : ['挙げられにくいが、挙げた相手とは相互', '挙げられ、相互も多い', '挙げられにくく、挙げても返されにくい', '挙げられるが、挙げた相手から返されにくい'];\n  add('text', { x: m.l + 6, y: m.t - 6, 'font-size': 12, fill: C.sub }, '↖ ' + Q[0]);\n  add('text', { x: W - m.r - 6, y: m.t - 6, 'text-anchor': 'end', 'font-size': 12, fill: C.sub }, Q[1] + ' ↗');\n  add('text', { x: m.l + 6, y: H - m.b - 8, 'font-size': 12, fill: C.sub }, '↙ ' + Q[2]);\n  add('text', { x: W - m.r - 6, y: H - m.b - 8, 'text-anchor': 'end', 'font-size': 12, fill: C.sub }, Q[3] + ' ↘');\n  // 重なる点はずらす（同じ値の児童を輪に並べる）\n  var grp = {}; pts.forEach(function (q) { var key = q.x.toFixed(4) + '|' + q.y; (grp[key] = grp[key] || []).push(q); });\n  Object.keys(grp).forEach(function (key) { var g = grp[key]; g.forEach(function (q, i) { var a = 2 * Math.PI * i / g.length, d = g.length > 1 ? 12 + 2 * g.length : 0; q.px = X(q.x) + d * Math.cos(a); q.py = Y(q.y) + d * Math.sin(a); }); });\n  if (p) pts.forEach(function (q) {\n    var me = q.n === S.pt; if (!S.trail && !me) return;\n    var o = p.by[q.n], oy = o ? yOf(p, q.n) : null; if (!o || oy == null) return;\n    var col = me ? C.ink : C.gray;\n    add('line', { x1: X(o.rate || 0), y1: Y(oy), x2: q.px, y2: q.py, stroke: col, 'stroke-width': me ? 2 : 1.5 });\n    add('circle', { cx: X(o.rate || 0), cy: Y(oy), r: me ? 4 : 3, fill: C.white, stroke: col, 'stroke-width': 1.5 });\n  });\n  pts.forEach(function (q) {\n    var g = add('g', { 'class': 'pt' + (S.pt === q.n ? ' cur' : ''), 'data-n': q.n });\n    g.appendChild(svgEl('circle', { cx: q.px, cy: q.py, r: 22, fill: 'transparent', stroke: 'none' }));   // 押せる範囲は丸より広く\n    g.appendChild(svgEl('circle', { cx: q.px, cy: q.py, r: 11, fill: q.iso ? C.amber : C.teal }));\n    var tx = svgEl('text', { x: q.px, y: q.py + 3.5, 'text-anchor': 'middle', 'font-size': 10, 'font-weight': 700, fill: C.white, 'pointer-events': 'none' }); tx.textContent = q.n; g.appendChild(tx);\n  });\n  svg.onclick = function (e) { var g = e.target.closest ? e.target.closest('.pt') : null; if (!g) return; S.pt = parseInt(g.getAttribute('data-n'), 10); render(); };\n  $('anOff').textContent = (off.length ? '図に無い児童（' + (S.y === 'out' ? '未回答' : '未回答・指名0人') + '）：' + off.map(lab).join('、') : '');\n  var info = $('anPtInfo');\n  if (S.pt != null && t.by[S.pt] && pts.some(function (q) { return q.n === S.pt; })) {\n    var nd = t.by[S.pt];\n    info.innerHTML = esc(lab(S.pt)) + '<span class=\"sub\">' + (p && !S.trail && p.by[S.pt] ? '（白い点＝' + esc(pv) + '）' : '') + '被指名率 ' + pct(nd.rate) + '・指名 ' + nd.out + '人・相互 ' + nd.mutual + '人・相互率 ' + pct(recip(t, S.pt)) + '</span>'\n      + '<button type=\"button\" class=\"an-btn\" id=\"anToChild\">この児童を見る</button>';\n    $('anToChild').onclick = function () { S.child = S.pt; setSub('child'); };\n  } else info.innerHTML = '<span class=\"sub\">点を押すと、ここに値を出す</span>';\n}\n\n/* ---------- 学級：全体の指標を学期ごとに ---------- */\nfunction gini(a) {\n  var s = a.slice().sort(function (x, y) { return x - y; }), n = s.length, sum = 0, acc = 0;\n  s.forEach(function (v, i) { sum += v; acc += (i + 1) * v; });\n  return n && sum ? (2 * acc) / (n * sum) - (n + 1) / n : null;\n}\nfunction classRow(t) {\n  var N = t.nodes.length, R = t.R, resp = t.nodes.filter(function (n) { return !n.nonresp; });\n  var ins = t.nodes.map(function (n) { return n.in; }).sort(function (a, b) { return b - a; });\n  var top3 = ins.slice(0, 3).reduce(function (a, b) { return a + b; }, 0);\n  var known = t.total - t.unknown;\n  return {\n    size: R + '／' + N, total: t.total, mean: R ? Math.round(t.total / R * 10) / 10 : null,\n    density: R && N > 1 ? t.total / (R * (N - 1)) : null,\n    recip: known ? (t.mpairs * 2) / known : null,\n    iso: t.nodes.filter(function (n) { return n.isolate; }).length,\n    noMu: resp.filter(function (n) { return n.mutual === 0; }).length,\n    groups: t.cliques.length,\n    gini: gini(t.nodes.map(function (n) { return n.in; })),\n    top3: t.total ? top3 / t.total : null,\n  };\n}\nfunction sexRow(t) {\n  var c = { MM: 0, FF: 0, MF: 0, FM: 0 }, muX = 0, any = false;\n  t.nodes.forEach(function (a) { keys(t.outs[a.n]).forEach(function (b) {\n    var sa = a.sex, sb = t.by[b] && t.by[b].sex; if (!sa || !sb) return; any = true; c[sa + sb]++;\n    if (a.n < b && t.mu[a.n][b] && sa !== sb) muX++;\n  }); });\n  var same = c.MM + c.FF, cross = c.MF + c.FM;\n  return any ? { same: same + cross ? same / (same + cross) : null, MF: c.MF, FM: c.FM, muX: muX } : null;\n}\nfunction viewClass() {\n  var ts = D.terms.map(T), rows = ts.map(function (t) { return t ? classRow(t) : null; });\n  var defs = [\n    ['size', '回答者／在籍', ''],\n    ['total', '指名の総数', ''],\n    ['mean', '平均指名数', '回答者1人あたり。学期で3割以上ぶれたら、被指名率の比較は割り引く'],\n    ['density', '密度', 'あり得る指名（回答者×(在籍−1)）のうち、書かれた割合'],\n    ['recip', '相互率', '指名のうち、相手からも挙げられている割合（相手が未回答の指名は除く）'],\n    ['iso', '被指名ゼロ', '人数'],\n    ['noMu', '相互ゼロ', '回答者のうち、相互の相手がいない人数'],\n    ['groups', 'グループ', '3人以上の全員が相互の輪の数'],\n    ['gini', '被指名の偏り', 'ジニ係数。0＝全員同じ数、1に近いほど一部に集中'],\n    ['top3', '上位3人への集中', '指名のうち、最も挙げられた3人が受けた割合'],\n  ];\n  var fmt = function (k, v) { return v == null ? '－' : (k === 'density' || k === 'recip' || k === 'top3') ? pct(v) : k === 'gini' ? r2(v) : v; };\n  var k = D.terms.length;\n  var tip = defs.filter(function (d) { return d[2]; }).map(function (d) { return d[1] + '：' + d[2]; }).join('\\n');\n  var h = '<div class=\"an-card\"><h3>学級全体' + qb(tip, '指標の説明') + '</h3><table class=\"an-tbl\"><thead><tr><th>指標</th>' + D.terms.map(function (tm) { return '<th class=\"num\">' + esc(tm) + '</th>'; }).join('')\n        + (k > 1 ? '<th class=\"num\">直近の変化</th>' : '') + '</tr></thead><tbody>';\n  defs.forEach(function (d) {\n    h += '<tr><td>' + d[1] + '</td>';\n    rows.forEach(function (r) { h += '<td class=\"num\">' + (r ? fmt(d[0], r[d[0]]) : '－') + '</td>'; });\n    if (k > 1) {\n      var a = rows[k - 2], b = rows[k - 1], dv = '';\n      if (a && b && typeof a[d[0]] === 'number' && typeof b[d[0]] === 'number') {\n        var x = b[d[0]] - a[d[0]], pc = d[0] === 'density' || d[0] === 'recip' || d[0] === 'top3';\n        var v = pc ? Math.round(x * 100) : d[0] === 'gini' ? Math.round(x * 100) / 100 : Math.round(x * 10) / 10;\n        dv = (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(v) + (pc ? 'pt' : '');\n      }\n      h += '<td class=\"num\">' + dv + '</td>';\n    }\n    h += '</tr>';\n  });\n  h += '</tbody></table></div>';\n  var sx = ts.map(function (t) { return t ? sexRow(t) : null; });\n  h += '<div class=\"an-card\" style=\"margin-top:16px\"><h3>男女' + qb('名簿のE列（性別）が書かれた児童どうしの指名だけを数える。空欄の児童は数えない。', '男女の説明') + '</h3>';\n  if (!sx.some(Boolean)) h += '<p class=\"an-note\">名簿のE列（性別）に「男」「女」を書くと、男女の間の指名を数えます。空欄の児童は数えません。</p>';\n  else {\n    h += '<table class=\"an-tbl\"><thead><tr><th>指標</th>' + D.terms.map(function (tm) { return '<th class=\"num\">' + esc(tm) + '</th>'; }).join('') + '</tr></thead><tbody>';\n    [['same', '同性への指名の割合', function (v) { return pct(v); }], ['MF', '男子 → 女子の指名', String], ['FM', '女子 → 男子の指名', String], ['muX', '男女の相互のペア', String]]\n      .forEach(function (d) { h += '<tr><td>' + d[1] + '</td>' + sx.map(function (r) { return '<td class=\"num\">' + (r && r[d[0]] != null ? d[2](r[d[0]]) : '－') + '</td>'; }).join('') + '</tr>'; });\n    h += '</tbody></table>';\n  }\n  $('anBody').innerHTML = h + '</div>';\n}\n\n/* ---------- つながり：候補・橋渡し・続いた関係 ---------- */\n// 橋渡し度（Brandes 法・向きを問わないつながり）。0〜1 に正規化\nfunction betweenness(t) {\n  var V = t.nodes.map(function (n) { return n.n; }), adj = {}, cb = {};\n  V.forEach(function (v) { adj[v] = {}; cb[v] = 0; });\n  V.forEach(function (a) { keys(t.outs[a]).forEach(function (b) { if (adj[b]) { adj[a][b] = true; adj[b][a] = true; } }); });\n  V.forEach(function (s) {\n    var st = [], P = {}, sg = {}, d = {}, dl = {};\n    V.forEach(function (v) { P[v] = []; sg[v] = 0; d[v] = -1; dl[v] = 0; });\n    sg[s] = 1; d[s] = 0; var q = [s];\n    while (q.length) { var v = q.shift(); st.push(v); keys(adj[v]).forEach(function (w) {\n      if (d[w] < 0) { q.push(w); d[w] = d[v] + 1; }\n      if (d[w] === d[v] + 1) { sg[w] += sg[v]; P[w].push(v); } }); }\n    while (st.length) { var w = st.pop(); P[w].forEach(function (v) { dl[v] += sg[v] / sg[w] * (1 + dl[w]); }); if (w !== s) cb[w] += dl[w]; }\n  });\n  var n = V.length, norm = n > 2 ? (n - 1) * (n - 2) : 1;   // 向きを問わない時は各組を2回数えるので (n-1)(n-2) で割る\n  V.forEach(function (v) { cb[v] = cb[v] / norm; });\n  return cb;\n}\nfunction viewLink() {\n  var tm = term(), t = T(tm), pv = prevTerm(tm), p = pv ? T(pv) : null;\n  $('anTools').innerHTML = '';\n  if (!t || !t.nodes.length) { $('anBody').innerHTML = '<p class=\"an-note\">在籍の児童がいません。</p>'; return; }\n  // 候補：被指名ゼロ、または回答して相互ゼロの児童\n  var targets = t.nodes.filter(function (n) { return n.isolate || (!n.nonresp && n.mutual === 0); });\n  var L = '<div class=\"an-card\"><h3>つながりの候補（' + esc(tm) + '）' + qb('被指名ゼロ、または相互の相手がいない児童について、班・席で近くにすると関係が生まれやすい候補を、根拠の強い順（①→③）に出す。決めるのは担任（ここは候補まで）。', '候補の説明') + '</h3>';\n  if (!targets.length) L += '<p class=\"an-note\">該当する児童はいません。</p>';\n  else {\n    L += '<table class=\"an-tbl\"><thead><tr><th>児童</th><th>① この児童を挙げている</th><th>② この児童が挙げた</th><th>③ ②の相手の相互の友だち</th></tr></thead><tbody>';\n    targets.forEach(function (nd) {\n      var n = nd.n, a = keys(t.ins[n]).filter(function (x) { return !t.mu[n][x]; }), b = keys(t.outs[n]).filter(function (x) { return !t.mu[n][x]; });\n      var seen = {}; seen[n] = true; a.concat(b).forEach(function (x) { seen[x] = true; });\n      var c = {}; b.forEach(function (x) { keys(t.mu[x]).forEach(function (y) { if (!seen[y]) c[y] = true; }); });\n      var cl = function (arr) { return arr.length ? esc(arr.map(lab).join('、')) : '<span class=\"an-note\">なし</span>'; };\n      L += '<tr><td class=\"who\"><b>' + esc(lab(n)) + '</b><span class=\"sub\">' + (nd.isolate ? '被指名ゼロ' : '相互ゼロ') + (nd.nonresp ? '・未回答' : '') + '</span></td><td>' + cl(a) + '</td><td>' + (nd.nonresp ? '<span class=\"an-note\">未回答</span>' : cl(b)) + '</td><td>' + cl(keys(c)) + '</td></tr>';\n    });\n    L += '</tbody></table>';\n  }\n  L += '</div>';\n\n  var cb = betweenness(t), top = t.nodes.map(function (n) { return { n: n.n, v: cb[n.n] }; }).filter(function (x) { return x.v > 0.05; })\n    .sort(function (a, b) { return b.v - a.v; }).slice(0, 6);\n  var R1 = '<div class=\"an-card\"><h3>橋渡し役' + qb('グループとグループの間にいる児童。橋渡し度＝ほかの2人を最短でつなぐ道のうち、その児童を通る割合（向きは問わない。0.05を超える児童だけ）。この児童が休む・転出すると、学級のつながりが分かれやすい。', '橋渡し役の説明') + '</h3>'\n    + (top.length ? '<table class=\"an-tbl\"><thead><tr><th>児童</th><th class=\"num\">橋渡し度</th><th>グループ</th></tr></thead><tbody>'\n      + top.map(function (x) { var nd = t.by[x.n]; return '<tr><td>' + esc(lab(x.n)) + '</td><td class=\"num\">' + r2(x.v) + '</td><td>' + (nd.cliques.length ? 'G' + nd.cliques.join('・G') : '') + '</td></tr>'; }).join('')\n      + '</tbody></table>' : '<p class=\"an-note\">目立つ児童はいません。</p>') + '</div>';\n\n  var R2 = '<div class=\"an-card\"><h3>続いている相互' + qb('両方が回答した学期のすべてで相互だったペア（' + tm + 'に相互のもの）。', '続いている相互の説明') + '</h3>';\n  var keep = [], mutTerms = D.terms.map(T).filter(Boolean);\n  t.nodes.forEach(function (a) { keys(t.mu[a.n]).forEach(function (b) {\n    if (a.n > b) return;\n    var cnt = 0, poss = 0;\n    mutTerms.forEach(function (q) { if (!q.by[a.n] || !q.by[b] || q.by[a.n].nonresp || q.by[b].nonresp) return; poss++; if (q.mu[a.n][b]) cnt++; });\n    if (poss >= 2 && cnt === poss) keep.push(lab(a.n) + ' ↔ ' + lab(b));\n  }); });\n  R2 += keep.length ? '<p style=\"margin:0;font-size:14px;line-height:1.6\">' + keep.map(esc).join('<br>') + '</p>' : '<p class=\"an-note\">2学期以上続いた相互はありません。</p>';\n  R2 += '</div>';\n\n  var R3 = '<div class=\"an-card\"><h3>グループの入れ替わり' + qb('数字は出席番号。前の学期で最も重なるグループと比べる。', 'グループの入れ替わりの説明') + '</h3>';\n  R3 += '<p class=\"an-note\" style=\"margin:0 0 8px\">' + (p ? esc(pv) + ' → ' + esc(tm) : '前の学期がありません。') + '</p>';   // 見出しは学期によらず同じ（？を動かさない）\n  if (!p) { /* 前の学期が無い：上の1行だけ */ }\n  else if (!t.cliques.length) R3 += '<p class=\"an-note\">' + esc(tm) + 'にグループ（3人以上の相互の輪）はありません。</p>';\n  else {\n    R3 += '<dl class=\"an-list\">';\n    t.cliques.forEach(function (c) {\n      var best = null, bj = 0;\n      p.cliques.forEach(function (o) { var inter = c.members.filter(function (x) { return o.members.indexOf(x) >= 0; }).length, uni = c.members.length + o.members.length - inter; var j = inter / uni; if (j > bj) { bj = j; best = o; } });\n      var txt;\n      if (!best) txt = '新しいグループ';\n      else {\n        var stay = c.members.filter(function (x) { return best.members.indexOf(x) >= 0; }), add = c.members.filter(function (x) { return best.members.indexOf(x) < 0; }), gone = best.members.filter(function (x) { return c.members.indexOf(x) < 0; });\n        txt = esc(pv) + 'の G' + best.id + ' から ' + stay.length + '人そのまま' + (add.length ? '・加わった ' + esc(add.join('、')) : '') + (gone.length ? '・抜けた ' + esc(gone.join('、')) : '');\n      }\n      R3 += '<dt>G' + c.id + '（' + esc(c.members.join('・')) + '）</dt><dd>' + txt + '</dd>';\n    });\n    R3 += '</dl>';\n  }\n  R3 += '</div>';\n  $('anBody').innerHTML = '<div class=\"an-two fix\"><div class=\"an-col\">' + L + '</div><div class=\"an-col\">' + R1 + R2 + R3 + '</div></div>';\n  $('anBody').style.overflow = 'hidden';\n}\n\n$('anSub').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b && b.dataset.v !== S.sub) setSub(b.dataset.v); });\nvar rt; window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(function () { if (S.sub === 'plot' && $('anRoot').offsetParent) render(); }, 150); });\nwindow.AnalysisView = { mount: mount, render: render, usesTerm: usesTerm, showChild: function (n) { S.child = n; setSub('child'); } };\nwindow.__analysis = { state: function () { return S; }, betweenness: function (tm) { return betweenness(T(tm)); }, classRow: function (tm) { return classRow(T(tm)); } };\n})();\n</script>\n",
"Sidebar": "<!DOCTYPE html>\n<html lang=\"ja\">\n<head>\n<base target=\"_top\">\n<style>\n  :root{\n    --ink:#1B1F2A; --sub:#5B6472; --line:#E2E6EC;\n    --teal:#1F7A8C; --amber:#B45309; --ground:#F6F7F9;\n  }\n  body{font-family:\"BIZ UDPGothic\",\"Yu Gothic UI\",\"Yu Gothic\",\"Meiryo\",\"Noto Sans CJK JP\",\"Hiragino Kaku Gothic ProN\",\"Hiragino Sans\",\"Noto Sans JP\",\"IPAexGothic\",\"IPAGothic\",sans-serif;\n    color:var(--ink); margin:0; padding:14px; background:var(--ground); font-size:13px;}\n  h1{font-size:14px; margin:0 0 4px;}\n  p.note{font-size:11px; color:var(--sub); margin:0 0 12px; line-height:1.5;}\n  label{font-size:11px; color:var(--sub); display:block; margin-bottom:4px;}\n  select{width:100%; padding:6px; border:1px solid var(--line); border-radius:8px;\n    font-size:13px; background:#fff; margin-bottom:12px;}\n  button{width:100%; padding:9px; border:none; border-radius:8px; font-size:13px;\n    cursor:pointer; margin-bottom:8px; font-weight:600;}\n  .primary{background:var(--teal); color:#fff;}\n  .dark{background:var(--ink); color:#fff;}\n  .ghost{background:#fff; color:var(--sub); border:1px solid var(--line); font-weight:500;}\n  button:disabled{opacity:.5; cursor:default;}\n  .sec{border-top:1px solid var(--line); margin:14px 0 10px; padding-top:12px;}\n  #status{font-size:11px; color:var(--ink); background:#fff; border:1px solid var(--line);\n    border-radius:8px; padding:8px; margin-top:10px; min-height:32px; line-height:1.5; white-space:pre-wrap;}\n  .warn{color:var(--amber);}\n  .ldots{display:inline-block;width:1.6em;text-align:left}\n  .ldots::after{content:'';animation:ldots 1.2s steps(1,end) infinite}\n  @keyframes ldots{0%{content:''}25%{content:'.'}50%{content:'..'}75%{content:'...'}}\n  @media (prefers-reduced-motion:reduce){.ldots::after{animation:none;content:'...'}}\n</style>\n</head>\n<body>\n  <h1>ソシオメトリ分析</h1>\n  <p class=\"note\">「設定」「指名」シートを読み、結果を各シートに書き出す。指標は被指名率（被指名数÷自分以外の回答者数。未回答がいなければ在籍−1）が基準。</p>\n\n  <p class=\"note\" id=\"appLink\"></p>\n\n  <label>学期を選択</label>\n  <select id=\"term\"></select>\n\n  <button class=\"dark\" onclick=\"run('showEntry', true)\">指名を入力（紙を見て名前を押す）</button>\n  <div class=\"sec\"></div>\n  <button class=\"primary\" onclick=\"run('buildRanking', true)\">順位を更新</button>\n  <button class=\"primary\" onclick=\"run('buildMatrix', true)\">関係行列を更新</button>\n  <button class=\"dark\" onclick=\"run('showSociogram', true)\">関係図（ソシオグラム）を表示</button>\n\n  <div class=\"sec\"></div>\n  <label>全学期を横断（設定に2学期以上）</label>\n  <button class=\"dark\" onclick=\"run('buildChange', false)\">推移を更新</button>\n\n  <div class=\"sec\"></div>\n  <button class=\"ghost\" onclick=\"reload()\">学期リストを再読込</button>\n\n  <div id=\"status\">シートを整えたら「操作パネル」から実行してください。</div>\n\n<script>document.documentElement.lang = 'ja';</script>\n<script>\n  var WANT = 4;   // Code.gs の SOCIO_VER と同じ値\n  function setStatus(msg, warn){\n    var el=document.getElementById('status');\n    el.textContent=msg; el.className = warn ? 'warn' : '';\n  }\n  function setBusy(){\n    var el=document.getElementById('status');\n    el.className=''; el.innerHTML='処理中<span class=\"ldots\" aria-hidden=\"true\"></span>';\n  }\n  function reload(){\n    google.script.run.withSuccessHandler(function(info){\n      if(!info || info.ver !== WANT){\n        setStatus('Code.gs と Sidebar の版が違います（Code.gs '+(info&&info.ver)+'／Sidebar '+WANT+'）。\\n'\n          +'dist/Code.gs を貼り直してください。', true);\n      }\n      var terms = info ? info.terms : [];\n      var al=document.getElementById('appLink');\n      if(info && info.appUrl){\n        al.innerHTML=''; var a=document.createElement('a'); a.href=info.appUrl; a.target='_blank'; a.rel='noopener';\n        a.textContent='アプリで開く（入力・関係図・順位・行列・推移・分析）'; al.appendChild(a);\n      } else { al.textContent='アプリはまだ公開されていません（README「アプリとして開く」）。'; }\n      var sel=document.getElementById('term');\n      sel.innerHTML='';\n      (terms||[]).forEach(function(t){\n        var o=document.createElement('option'); o.value=t; o.textContent=t; sel.appendChild(o);\n      });\n      if(!terms || !terms.length) setStatus('「設定」シートに学期がありません。メニュー→初期シートを作成。', true);\n    }).withFailureHandler(function(e){\n      setStatus(/getPanelInfo/.test(e.message) ? 'Code.gs が古い版です。dist/Code.gs を貼り直してください。' : e.message, true);\n    }).getPanelInfo();\n  }\n  function run(fn, needTerm){\n    var btns=document.querySelectorAll('button'); btns.forEach(function(b){b.disabled=true;});\n    setBusy();\n    var handler=google.script.run\n      .withSuccessHandler(function(msg){ setStatus(msg,false); btns.forEach(function(b){b.disabled=false;}); })\n      .withFailureHandler(function(e){ setStatus(e.message,true); btns.forEach(function(b){b.disabled=false;}); });\n    if(typeof handler[fn] !== 'function'){\n      setStatus('サーバーに「'+fn+'」がありません（Sidebar 版 '+WANT+'）。dist/Code.gs を貼り直してください。', true);\n      btns.forEach(function(b){b.disabled=false;}); return;\n    }\n    if(needTerm){\n      var term=document.getElementById('term').value;\n      if(!term){ setStatus('学期を選択してください。', true); btns.forEach(function(b){b.disabled=false;}); return; }\n      handler[fn](term);\n    } else {\n      handler[fn]();\n    }\n  }\n  reload();\n</script>\n</body>\n</html>\n",
"Sociogram": "<!DOCTYPE html>\n<html lang=\"ja\">\n<head>\n<base target=\"_top\">\n<meta name=\"ui-layout\" content=\"target=50; unit=8; reader=teacher\">\n<style>html,body{margin:0; background:#F6F7F9;}</style>\n</head>\n<body>\n<?!= include_('SocioView') ?>\n<script id=\"socio-data\" type=\"application/json\"><?!= payload ?></script>\n<script>document.documentElement.lang = 'ja';</script>\n<script>\n(function () {\n  var d;\n  try { d = JSON.parse(document.getElementById('socio-data').textContent || '{}'); } catch (e) { d = {}; }\n  SocioGramView.mount(d);\n})();\n</script>\n</body>\n</html>\n",
"Entry": "<!DOCTYPE html>\n<html lang=\"ja\">\n<head>\n<base target=\"_top\">\n<meta name=\"ui-layout\" content=\"target=50; unit=8; reader=teacher\">\n<style>html,body{margin:0; height:100%; background:#F6F7F9;}</style>\n</head>\n<body>\n<?!= include_('EntryView') ?>\n<script id=\"entry-data\" type=\"application/json\"><?!= payload ?></script>\n<script>document.documentElement.lang = 'ja';</script>\n<script>\n(function () {\n  var p;\n  try { p = JSON.parse(document.getElementById('entry-data').textContent || '{}'); } catch (e) { p = {}; }\n  EntryView.mount(p, {\n    doneText: '（終わったら閉じます）',\n    onDone: function () { if (window.google && google.script && google.script.host) google.script.host.close(); }\n  });\n})();\n</script>\n</body>\n</html>\n"
};
