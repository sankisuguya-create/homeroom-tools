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

const SOCIO_VER = 7;   // Code.gs と HTML のやりとりの形の版。形を変えたら上げ、HTML 側の WANT も同じ値にする

const CLR = {
  mutual:'#1F7A8C', oneway:'#DCEBEE', diag:'#E2E6EC',
  isolate:'#FBE7D2', head:'#1B1F2A', headTx:'#FFFFFF', warn:'#B45309', nonresp:'#F1F3F5', sub:'#5B6472',
};
const SHEET_EDGE = '指名';
const SHEET_CONF = '設定';
const SHEET_ROSTER = '名簿';
const SHEET_OBS = '観察';   // 担任の観察（児童の回答ではない）。学期ごと
const SHEET_SEAT = '席';           // 席替えの記録
const SHEET_SEATCOND = '席の条件';  // 前の方の席にする児童
const SHEET_SEATCSS = '席の取り込み';  // CSS から取り込んだ程度（番号だけ。機微）
const SHEET_SEATTPL = '席の型';    // 席替えのクラステンプレート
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
/* タブのアイコン。画像は homeroom-tools の shared/icons/favicon/（版を固定して jsDelivr から）。付けられなくても画面は開く */
var TAB_ICON = 'https://cdn.jsdelivr.net/gh/sankisuguya-create/homeroom-tools@1eeb8483a623e39382c51de29987995696fc1e3a/shared/icons/favicon/soc.png';
function withIcon_(out) {
  try { out.setFaviconUrl(TAB_ICON); } catch (e) { /* アイコンが無いだけ */ }
  return out;
}
// 使う人のシートがまだ無い時・開けない時（NO_SHEET）は、最初の画面（シートを作る／URLで選ぶ）を出す。
// ?setup=1 で開くと、シートがあっても最初の画面を出す（年度替わりに新しいシートへ替える時）
function doGet(e) {
  const tpl = HtmlService.createTemplate(htmlSrc_('App'));
  const wantSetup = !!(e && e.parameter && e.parameter.setup === '1');
  let data;
  try { checkUser_(); data = appData_(); if (wantSetup) data.setup = true; }
  catch (err) { data = errorData_(err); }
  tpl.payload = jsonForHtml_(data);
  return withIcon_(tpl.evaluate().setTitle('ソシオメトリ分析')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1'));
}

// 画面の部品（SocioView・EntryView）をテンプレートに差し込む
function include_(name) {
  return htmlSrc_(name);
}

// 画面の HTML。gas/Code.gs（1ファイルで貼る形）は末尾の HTML_ に全画面を持つ。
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

function apiLoad() { checkUser_(); followNext_(); return appData_(); }

/* ---------- 担任の観察（児童の回答とは別の層） ----------
   1行＝1つの見立て。学期・児童A・児童B・種類・確かさ・メモ・記入日。
   種類：べったり／犬猿／ついたり離れたり（組の見立て。1組に1つ）、思い（A→B の一方通行の思い。向きごとに1つ）。
   確かさ：思いの時だけ「確か」「推測」。学期ごとに持つ（関係は変わるので、前の学期の見立てを黙って引き継がない） */
const OBS_PAIR = ['べったり', '犬猿', 'ついたり離れたり'];
const OBS_KINDS = OBS_PAIR.concat(['思い']);
// 読んでから書き戻す保存を順に通す（2つのタブから同時に保存しても、先の保存を消さない）。saveNomination と同じ鍵
function withLock_(fn) {
  const lock = LockService.getDocumentLock() || LockService.getUserLock();
  lock.waitLock(15000);
  try { const r = fn(); SpreadsheetApp.flush(); return r; } finally { lock.releaseLock(); }
}
function obsSheet_(make) {
  const ss = ss_();
  let sh = ss.getSheetByName(SHEET_OBS);
  if (!sh && make) {
    sh = ss.insertSheet(SHEET_OBS);
    sh.getRange(1, 1, 1, 7).setValues([['学期', '児童A', '児童B', '種類', '確かさ（思いのみ）', 'メモ', '記入日']])
      .setFontWeight('bold').setBackground(CLR.head).setFontColor(CLR.headTx);
    sh.getRange('I1').setValue('担任の観察。児童の回答（指名）ではない。種類：べったり／犬猿／ついたり離れたり（組）、思い（児童A→児童B の一方通行）。児童の目に触れない所で扱う。')
      .setFontColor(CLR.warn);
  }
  return sh;
}
function readObsRows_() {
  const sh = obsSheet_(false);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 7).getValues()
    .map(r => ({ term: String(r[0] || '').trim(), a: parseInt(r[1], 10), b: parseInt(r[2], 10), kind: String(r[3] || '').trim(),
      sure: String(r[4] || '').trim() === '推測' ? '推測' : '確か', memo: String(r[5] || ''), date: r[6] instanceof Date ? Utilities.formatDate(r[6], Session.getScriptTimeZone(), 'yyyy/MM/dd') : String(r[6] || '') }))
    .filter(o => o.term && o.a > 0 && o.b > 0 && o.a !== o.b && OBS_KINDS.indexOf(o.kind) >= 0);
}
// 同じ枠（組の見立て＝組につき1つ、思い＝向きにつき1つ）
function obsSlot_(o) { return o.kind === '思い' ? 'o:' + o.a + '>' + o.b : 'p:' + Math.min(o.a, o.b) + '-' + Math.max(o.a, o.b); }
function writeObsRows_(rows) {
  const sh = obsSheet_(true), old = Math.max(0, sh.getLastRow() - 1);
  if (rows.length) sh.getRange(2, 1, rows.length, 7).setValues(rows.map(o => [o.term, o.a, o.b, o.kind, o.kind === '思い' ? o.sure : '', o.memo, o.date]));
  if (old > rows.length) sh.getRange(2 + rows.length, 1, old - rows.length, 7).clearContent();
}
// 見立てを置く・替える・消す（kind が空なら、その枠を消す）。slotKind＝消す・替える枠（'pair' か '思い'）
function apiSetObs(term, a, b, kind, sure, memo, slotKind) {
  checkUser_();
  term = String(term || '').trim(); a = parseInt(a, 10); b = parseInt(b, 10); kind = String(kind || '').trim();
  if (!term) throw new Error('学期を選んでください。');
  if (!(a > 0 && b > 0) || a === b) throw new Error('2人を選んでください。');
  if (kind && OBS_KINDS.indexOf(kind) < 0) throw new Error('種類が違います：' + kind);
  const target = obsSlot_({ a, b, kind: kind || (slotKind === '思い' ? '思い' : 'べったり') });
  withLock_(() => {
    const rows = readObsRows_().filter(o => !(o.term === term && obsSlot_(o) === target));
    if (kind) rows.push({ term, a, b, kind, sure: sure === '推測' ? '推測' : '確か', memo: String(memo || '').slice(0, 200),
      date: Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy/MM/dd') });
    writeObsRows_(rows);
  });
  return appData_();
}
// 前の学期の見立てを、この学期にまとめて写す（この学期に同じ枠があれば、そちらを残す）
function apiCopyObs(from, to) {
  checkUser_();
  from = String(from || '').trim(); to = String(to || '').trim();
  if (!from || !to || from === to) throw new Error('写す学期を選んでください。');
  withLock_(() => {
    const rows = readObsRows_(), have = {};
    rows.filter(o => o.term === to).forEach(o => { have[obsSlot_(o)] = true; });
    const date = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy/MM/dd');
    rows.filter(o => o.term === from && !have[obsSlot_(o)]).forEach(o => rows.push(Object.assign({}, o, { term: to, date })));
    writeObsRows_(rows);
  });
  return appData_();
}

/* ---------- 席替え ----------
   「席」：決めた席の記録。1行＝1人。回（決めた日時）・テンプレート・児童番号・班・x・y。
     x・y は非班型（ふだんの形）の机の位置（机の幅＝80の単位）。テンプレートを後で直しても、前の席替えの「同じ班・近い」を計算できるように、型ではなく位置で残す。
   「席の型」：クラステンプレート（名前・中身の JSON・直した日）。班の置き場と向き（非班型・班型の2つ）、机ごとの微調整。
   「席の条件」：名簿表（視力・背の高さ・前の方）と、席替えから外す児童（児童番号・条件）。視力・聴力などの理由は書かない */
// 席替えの条件の強さ：「席の条件」シートの D・E 列に、読める言葉で残す（0なし・1弱・2中・3強・4必ず）
const SEAT_W = { sep: '犬猿の仲・べったり', far: 'CSS の「離す」', front: '前の方', tall: '背の高さ', hist: '初めての組', mix: '選び合っていない組', want: '孤立しやすい児童', clique: '閉じたグループ', sex: '男女', k3: '問題行動', k1: '学力しんどさ', k7: '賢い', k2: '長欠・不登校傾向' };
const SEAT_LV = ['なし', '弱', '中', '強', '必ず'];
const SEAT_KEEP = 60;    // 画面に渡す記録の回数（新しい方から。月1回で5年分）
const SEAT_TPL_MAX = 45000;   // テンプレート1つの JSON の上限（セルは5万字まで）
function seatSheet_(name, head, note) {
  const ss = ss_();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold').setBackground(CLR.head).setFontColor(CLR.headTx);
    sh.getRange(1, head.length + 2).setValue(note).setFontColor(CLR.warn);
  }
  return sh;
}
/* 「席の取り込み」：CSS（児童理解支援システム）から貼った程度。席替えで班に分散させるのに使う。
   名前は書かない。「照合」は名前から作った短い印で、名簿の番号が別の児童に替わった時に、前の児童の程度を当てないために使う。
   取り込むたびに全部を置き換える（前の取り込みは残さない） */
const SEAT_CSS_HEAD = ['児童番号', '照合', '性別', '学力しんどさ', '長欠・不登校傾向', '問題行動', '賢い', '離す（番号）'];
function readSeatCss_() {
  const sh = ss_().getSheetByName(SHEET_SEATCSS);
  if (!sh || sh.getLastRow() < 2) return null;
  const rows = [];
  sh.getRange(2, 1, sh.getLastRow() - 1, SEAT_CSS_HEAD.length).getDisplayValues().forEach(r => {
    const n = parseInt(r[0], 10); if (!(n > 0)) return;
    const lv = i => Math.max(0, Math.min(2, parseInt(r[i], 10) || 0));
    rows.push({ n, key: String(r[1]).trim(), sex: sexOf_(r[2]), k1: lv(3), k2: lv(4), k3: lv(5), k7: lv(6), far: String(r[7]).split(/[^0-9]+/).map(Number).filter(x => x > 0) });
  });
  const meta = sh.getRange(1, 11, 1, 2).getDisplayValues()[0];
  return rows.length ? { title: String(meta[0] || '').trim(), at: String(meta[1] || '').trim(), rows } : null;
}
// 取り込みを丸ごと置き換える。d＝{ title, rows:[{n,key,sex,k1,k2,k3,k7,far:[番号]}] }。空なら消す
function apiSetSeatCss(d) {
  checkUser_();
  const seen = {}, lv = v => Math.max(0, Math.min(2, parseInt(v, 10) || 0));
  const rows = ((d && d.rows) || []).filter(r => r && parseInt(r.n, 10) > 0 && !seen[parseInt(r.n, 10)] && (seen[parseInt(r.n, 10)] = true)).map(r => [
    parseInt(r.n, 10), /^k[0-9a-z]{1,12}$/.test(String(r.key)) ? String(r.key) : '', r.sex === 'M' ? '男' : r.sex === 'F' ? '女' : '',
    lv(r.k1), lv(r.k2), lv(r.k3), lv(r.k7), (r.far || []).map(x => parseInt(x, 10)).filter(x => x > 0).join('、')].map(String));
  if (d && !rows.length) throw new Error('取り込む児童がいません。');
  return withLock_(() => {
    let sh = ss_().getSheetByName(SHEET_SEATCSS);
    if (!sh && !rows.length) return null;
    if (!sh) sh = seatSheet_(SHEET_SEATCSS, SEAT_CSS_HEAD, '');
    const old = Math.max(0, sh.getLastRow() - 1), w = SEAT_CSS_HEAD.length;
    if (rows.length) sh.getRange(2, 1, rows.length, w).setNumberFormat('@').setValues(rows);
    if (old > rows.length) sh.getRange(2 + rows.length, 1, old - rows.length, w).clearContent();
    const at = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy/MM/dd HH:mm');
    sh.getRange(1, 10, 1, 3).setNumberFormat('@').setValues([rows.length ? ['取扱注意。CSS から取り込んだ程度（0〜2）。取り込むたびに全部置き換わる', String(d.title || '').slice(0, 60), at] : ['', '', '']]);
    return readSeatCss_();
  });
}
function readSeats_() {
  const ss = ss_(), out = { rounds: [], front: [], out: [], traits: {}, tpls: [], weights: {}, css: readSeatCss_() };
  const sh = ss.getSheetByName(SHEET_SEAT);
  if (sh && sh.getLastRow() >= 2) {
    const by = {};
    sh.getRange(2, 1, sh.getLastRow() - 1, 6).getDisplayValues().forEach(r => {
      const id = String(r[0] || '').trim(), n = parseInt(r[2], 10), b = parseInt(r[3], 10), x = parseFloat(r[4]), y = parseFloat(r[5]);
      if (!id || !(n > 0) || !(b >= 0) || !isFinite(x) || !isFinite(y)) return;
      if (!by[id]) { by[id] = { id, type: String(r[1] || '').trim(), cells: [] }; out.rounds.push(by[id]); }
      by[id].cells.push([n, b, x, y]);
    });
    out.rounds.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    out.rounds = out.rounds.slice(-SEAT_KEEP);
  }
  const sc = ss.getSheetByName(SHEET_SEATCOND);
  if (sc && sc.getLastRow() >= 2) sc.getRange(2, 1, sc.getLastRow() - 1, 2).getValues().forEach(r => {
    const n = parseInt(r[0], 10), c = String(r[1]).trim(), to = c === '前の方' ? out.front : c === '外す' ? out.out : null;
    if (n > 0 && to && to.indexOf(n) < 0) to.push(n);
    const eye = SEAT_EYE.indexOf(c), tall = c === SEAT_TALL['1'] ? 1 : c === SEAT_TALL['-1'] ? -1 : 0;
    if (n > 0 && (eye > 0 || tall)) { const t = out.traits[n] = out.traits[n] || { eye: 0, tall: 0 }; if (eye > 0) t.eye = eye; if (tall) t.tall = tall; }
  });
  out.front.sort((a, b) => a - b); out.out.sort((a, b) => a - b);
  if (sc && sc.getLastRow() >= 2) sc.getRange(2, 4, sc.getLastRow() - 1, 2).getDisplayValues().forEach(r => {
    const name = String(r[0] || '').trim(), v = String(r[1] || '').trim();
    const k = Object.keys(SEAT_W).filter(x => SEAT_W[x] === name)[0], lv = SEAT_LV.indexOf(v);
    if (k && lv >= 0) out.weights[k] = lv;
  });
  const st = ss.getSheetByName(SHEET_SEATTPL);
  if (st && st.getLastRow() >= 2) st.getRange(2, 1, st.getLastRow() - 1, 3).getDisplayValues().forEach(r => {
    const name = String(r[0] || '').trim();
    if (!name) return;
    try { const data = JSON.parse(r[1]); if (data && Array.isArray(data.blocks)) out.tpls.push({ name, data, at: r[2] }); } catch (e) { /* 壊れた行は渡さない */ }
  });
  return out;
}
// 決めた席を記録する。plan＝{ type:テンプレートの名前, cells:[[児童番号, 班, x, y], …], date:'yyyy-MM-dd'（前の席替えを後から記録する時。無ければ今） }
function apiSaveSeats(plan) {
  checkUser_();
  plan = plan || {};
  const type = String(plan.type || '').trim().slice(0, 40) || '（名前なし）';
  const seen = {};
  const cells = (plan.cells || []).map(c => [parseInt(c[0], 10), parseInt(c[1], 10), Math.round(parseFloat(c[2])), Math.round(parseFloat(c[3]))]).filter(c => {
    if (!(c[0] > 0) || !(c[1] >= 0) || !isFinite(c[2]) || !isFinite(c[3])) return false;
    if (seen[c[0]]) throw new Error('同じ児童が2回あります。');
    return (seen[c[0]] = true);
  });
  if (!cells.length) throw new Error('席に児童がいません。');
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(plan.date || ''));
  const id = dm ? dm[1] + '/' + dm[2] + '/' + dm[3] + ' 00:00' : Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy/MM/dd HH:mm');
  withLock_(() => {
    const sh = seatSheet_(SHEET_SEAT, ['回（決めた日時）', 'テンプレート', '児童番号', '班', 'x', 'y'],
      '決めた席の記録。x・y はふだんの形（非班型）の机の位置。次の席替えで、前回同じ班・近くだった児童を離すのに使う。');
    // 同じ回（同じ分・同じ日の後からの記録）がもうあれば置き換える（押し直し・貼り直し）。記録は回の順に並べて書き直す
    const last = sh.getLastRow();
    const old = last >= 2 ? sh.getRange(2, 1, last - 1, 6).getDisplayValues().filter(r => r[0] && String(r[0]).trim() !== id) : [];
    const rows = old.concat(cells.map(c => [id, type, c[0], c[1], c[2], c[3]].map(String)));
    rows.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);   // 同じ回の中の順は保つ（安定な並べ替え）
    if (last >= 2) sh.getRange(2, 1, last - 1, 6).clearContent();
    sh.getRange(2, 1, rows.length, 6).setNumberFormat('@').setValues(rows);
  });
  return appData_();
}
// 記録を1回分消す（決めた後の取り消し）
function apiDropSeats(id) {
  checkUser_();
  id = String(id || '').trim();
  if (!id) throw new Error('消す回を選んでください。');
  withLock_(() => {
    const sh = ss_().getSheetByName(SHEET_SEAT);
    if (!sh || sh.getLastRow() < 2) return;
    const vals = sh.getRange(2, 1, sh.getLastRow() - 1, 6).getDisplayValues();
    const keep = vals.filter(r => r[0] && String(r[0]).trim() !== id);
    if (keep.length === vals.filter(r => r[0]).length) return;
    sh.getRange(2, 1, vals.length, 6).clearContent();
    if (keep.length) sh.getRange(2, 1, keep.length, 6).setNumberFormat('@').setValues(keep);
  });
  return appData_();
}
// 席替えから外す児童（学期の途中の転出など）を置き換える。名簿・回答・観察・決めた席の記録には触らない
function apiSetSeatOut(list) {
  checkUser_();
  const nums = [];
  (list || []).forEach(x => { const n = parseInt(x, 10); if (n > 0 && nums.indexOf(n) < 0) nums.push(n); });
  setSeatCond_(['外す'], nums.sort((a, b) => a - b).map(n => [n, '外す']));
  return appData_();
}
/* 名簿表（視力・背の高さ・前の方）を丸ごと置き換える。rows＝[{ n, eye:0〜2, tall:-1〜1, front:true }]。
   「席の条件」シートに、児童番号と読める言葉で残す。診断名・視力の値・経緯は受け取らない */
const SEAT_EYE = ['', '視力：できれば前', '視力：必ず前'], SEAT_TALL = { '-1': '背：低い', '1': '背：高い' };
function apiSetSeatTraits(rows) {
  checkUser_();
  const out = [], seen = {};
  (rows || []).forEach(r => {
    const n = parseInt(r && r.n, 10); if (!(n > 0) || seen[n]) return; seen[n] = true;
    if (r.front) out.push([n, '前の方']);
    if (r.eye === 1 || r.eye === 2) out.push([n, SEAT_EYE[r.eye]]);
    if (r.tall === 1 || r.tall === -1) out.push([n, SEAT_TALL[r.tall]]);
  });
  setSeatCond_(['前の方', SEAT_EYE[1], SEAT_EYE[2], SEAT_TALL['-1'], SEAT_TALL['1']], out.sort((a, b) => a[0] - b[0]));
  const s = readSeats_();
  return { front: s.front, traits: s.traits };
}
// 「席の条件」の A・B 列のうち、その条件（kinds）の行だけを置き換える（ほかの条件の行は残す）
function setSeatCond_(kinds, add) {
  withLock_(() => {
    const sh = seatSheet_(SHEET_SEATCOND, ['児童番号', '条件'], '取扱注意。席替えの条件。視力の値・診断名・経緯は書かない。');
    const old = Math.max(0, sh.getLastRow() - 1);
    const rest = old ? sh.getRange(2, 1, old, 2).getValues().filter(r => parseInt(r[0], 10) > 0 && kinds.indexOf(String(r[1]).trim()) < 0) : [];
    const rows = rest.concat(add);
    if (rows.length) sh.getRange(2, 1, rows.length, 2).setValues(rows);
    if (old > rows.length) sh.getRange(2 + rows.length, 1, old - rows.length, 2).clearContent();
  });
}
// 条件の強さを残す。w＝{項目:0〜4}。児童の情報は受け取らない（CSS から取り込んだ程度は、画面の中だけで使う）
function apiSetSeatWeights(w) {
  checkUser_();
  const rows = [];
  Object.keys(SEAT_W).forEach(k => { const v = w ? Number(w[k]) : NaN; if (w && w[k] != null && v >= 0 && v <= 4 && v === Math.floor(v)) rows.push([SEAT_W[k], SEAT_LV[v]]); });
  return withLock_(() => {
    const sh = seatSheet_(SHEET_SEATCOND, ['児童番号', '条件'], '席替えの条件。理由（視力・聴力など）は書かない。');
    const old = Math.max(0, sh.getLastRow() - 1);
    sh.getRange(1, 4, 1, 2).setValues([['条件の強さ', '強さ']]);
    if (old) sh.getRange(2, 4, old, 2).clearContent();
    if (rows.length) sh.getRange(2, 4, rows.length, 2).setValues(rows);
    return readSeats_().weights;
  });
}
// テンプレートを保存する（同じ名前は上書き）。data が空なら消す
const SEAT_PRESETS = ['標準', 'コの字', '黒板向き'];
function apiSaveSeatTpl(name, json) {
  checkUser_();
  name = String(name || '').trim().slice(0, 30);
  if (!name) throw new Error('テンプレートの名前を書いてください。');
  if (SEAT_PRESETS.indexOf(name) >= 0) throw new Error('「' + name + '」は元からある型の名前です。別の名前にしてください。');
  let text = '';
  if (json) {
    text = String(json);
    if (text.length > SEAT_TPL_MAX) throw new Error('テンプレートが大きすぎます（班を減らしてください）。');
    let d; try { d = JSON.parse(text); } catch (e) { throw new Error('テンプレートの形が不正です。'); }
    if (!d || !Array.isArray(d.blocks) || !d.blocks.length) throw new Error('班が1つもありません。');
  }
  withLock_(() => {
    const sh = seatSheet_(SHEET_SEATTPL, ['名前', '中身（JSON）', '直した日'], '席替えのクラステンプレート。アプリの「席替え」→「教室の形」で直す（ここは直接直さない）。');
    const last = sh.getLastRow();
    const rows = last >= 2 ? sh.getRange(2, 1, last - 1, 3).getDisplayValues().filter(r => r[0] && String(r[0]).trim() !== name) : [];
    if (text) rows.push([name, text, Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy/MM/dd')]);
    if (last >= 2) sh.getRange(2, 1, last - 1, 3).clearContent();
    if (rows.length) sh.getRange(2, 1, rows.length, 3).setNumberFormat('@').setValues(rows);
  });
  return appData_();
}

// 最初の画面：新しいスプレッドシートを自分のドライブに作り、使う人のシートとして覚える
function apiCreateSheet() {
  checkUser_();
  const now = new Date();
  const ss = SpreadsheetApp.create('ソシオメトリ分析（' + fiscalYear_(now) + '年度）');
  const first = ss.getSheets()[0];
  setupCore_(ss, { noTerms: true });
  if (first && ss.getSheets().length > 1 && first.getLastRow() === 0) ss.deleteSheet(first);
  SS_CACHE_ = null;   // 上の setupCore_ が新しいシートに替えている。useSheet_ で、替える前のシートを開き直すため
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
  SS_CACHE_ = null;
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

/* 過年度：シートは年度ごとに別のファイルなので、使ったファイルを年度つきで、使う人ごとに覚えておき、画面の「年度」で開き直す。
   名前に「○年度」の無いファイルは覚えない。同じ年度に2つあれば、後に使った方 */
const PROP_YEARS = 'SOCIO_YEARS';
function yearsMap_() {
  try { return JSON.parse(PropertiesService.getUserProperties().getProperty(PROP_YEARS) || '{}') || {}; } catch (e) { return {}; }
}
function yearOf_(ss) { const m = /(\d{4})年度/.exec(ss.getName ? ss.getName() : ''); return m ? parseInt(m[1], 10) : null; }
function rememberYear_(ss) {
  const y = yearOf_(ss), map = yearsMap_();
  if (!y || map[y] === ss.getId()) return;
  map[y] = ss.getId();
  PropertiesService.getUserProperties().setProperty(PROP_YEARS, JSON.stringify(map));
}
// 過年度のシートを読むだけ（使うシートは替えない。書く関数は、いつも今のシートに書く）
function apiPast(year) {
  checkUser_();
  const id = yearsMap_()[parseInt(year, 10)];
  if (!id) throw new Error(year + '年度のシートを覚えていません。');
  let ss;
  try { ss = SpreadsheetApp.openById(id); }
  catch (e) { throw new Error(year + '年度のシートを開けません（消した・権限が無いなど）。'); }
  SS_CACHE_ = ss; ROSTER_CACHE_ = null;
  const d = appData_();
  d.past = true;
  return d;
}

/* 年度替わりの引き継ぎ。古い年度のシートに「次の年度」シート（見出しと、[年度, シートのID] の1行）を置き、次の年度のシートを指す。
   置くのは、ここ（このアプリで新しいシートに替えた時）と、校務盤（名簿を配って新しいシートを作った時。apps/homeroom-hub/src/server/roster.gs の socBorn）。
   読むのも両方：校務盤が作ればこのアプリが、このアプリで作れば校務盤が、新しいシートに付いて行く。形を変えたら両方を直し、links.json の番号を上げる */
const SHEET_NEXT = '次の年度';
function markNext_(from, to) {
  const a = yearOf_(from), b = yearOf_(to);
  if (!a || !b || b <= a) return;
  const sh = from.getSheetByName(SHEET_NEXT) || from.insertSheet(SHEET_NEXT);
  sh.getRange(1, 1, 2, 2).setValues([['年度', 'シートのID'], [b, to.getId()]]);
}
// 使っているシートが前の年度の物で、次の年度のシートができていれば、そちらに替える。シートの側から開いた時（getActive がある）は替えない
function followNext_() {
  if (SpreadsheetApp.getActive()) return;
  const ss = ss_(), y = yearOf_(ss);
  if (!y || y >= fiscalYear_(new Date())) return;
  const sh = ss.getSheetByName(SHEET_NEXT);
  const id = sh ? String(sh.getRange(2, 2).getValue()).trim() : '';
  if (!id || id === ss.getId()) return;
  let next;
  try { next = SpreadsheetApp.openById(id); } catch (e) { return; }   // 消した・権限が無い。今のシートのまま使う
  if (!(yearOf_(next) > y)) return;
  setupCore_(next, { noTerms: true });   // 校務盤が作った物に、足りないシートと数式を足す（名簿と設定は消さない）
  useSheet_(next, ss);
}

function useSheet_(ss, was) {
  try {
    const from = was || ss_();
    rememberYear_(from);
    if (from.getId() !== ss.getId()) markNext_(from, ss);
  } catch (e) { /* 替える前のシートが無い・開けない */ }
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
  const obs = readObsRows_();
  try { rememberYear_(ss_()); } catch (e) { /* 覚えられなくても、今の画面は出す */ }
  terms.forEach(t => { per[t.name].obs = obs.filter(o => o.term === t.name).map(o => ({ a: o.a, b: o.b, kind: o.kind, sure: o.sure, memo: o.memo, date: o.date })); });
  const ss = ss_();
  return {
    ver: SOCIO_VER,
    terms: terms.map(t => t.name),
    unit: terms.unit || '学期',
    per,
    change: changeData_(terms, nom, roster),
    seats: readSeats_(),
    sheetUrl: ss.getUrl(),
    // 名簿（転入・転出の画面用）：番号・氏名・転入の学期・転出の学期
    roster: Object.keys(roster).map(Number).sort((a, b) => a - b).map(n => ({ n, name: roster[n].name, tin: roster[n].tin, tout: roster[n].tout })),
    // 年度替わりの知らせ用：シートの名前の「○年度」と今の年度
    fy: yearOf_(ss),
    years: Object.keys(yearsMap_()).map(Number).sort((a, b) => b - a),   // 開ける年度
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
