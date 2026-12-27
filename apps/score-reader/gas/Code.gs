// 点数読み上げ：スプレッドシートに紐づけて使う（拡張機能 → Apps Script）
const HL = '#ffd54f'; // 読み上げ中のセルの色

function onOpen() {
  SpreadsheetApp.getUi().createMenu('🔊読み上げ')
    .addItem('読み上げパネルを開く', 'openPanel').addToUi();
}
function openPanel() {
  SpreadsheetApp.getUi().showSidebar(
    HtmlService.createHtmlOutputFromFile('sidebar').setTitle('読み上げ'));
}
// 選択中のセルの列と行から、出席番号（A列）・値・元の背景色を返す（1回だけ読む）
function getData() {
  const sh = SpreadsheetApp.getActiveSheet();
  const cell = sh.getActiveCell();
  const col = cell.getColumn(), startRow = cell.getRow();
  if (col === 1) throw new Error('A列以外の、読ませたい列のセルを選んでください');
  const n = sh.getLastRow() - startRow + 1;
  if (n < 1) throw new Error('データがありません');
  const nums = sh.getRange(startRow, 1, n, 1).getDisplayValues();
  const r = sh.getRange(startRow, col, n, 1);
  const vals = r.getDisplayValues(), bgs = r.getBackgrounds();
  const items = [];
  for (let i = 0; i < n; i++) {
    if (nums[i][0] === '') continue; // 出席番号の無い行は飛ばす
    const bg = bgs[i][0];
    items.push({ row: startRow + i, num: nums[i][0], val: vals[i][0],
                 bg: (bg === '#ffffff' || bg === HL) ? null : bg });
  }
  return { header: sh.getRange(1, col).getDisplayValue(), col: col, items: items };
}
// 前のセルの色を戻し、次のセルに色を付ける（row=0 は何もしない）
function hl(offRow, offCol, offBg, onRow, onCol) {
  const sh = SpreadsheetApp.getActiveSheet();
  if (offRow) sh.getRange(offRow, offCol).setBackground(offBg);
  if (onRow) sh.getRange(onRow, onCol).setBackground(HL);
}
