// 点数読み上げ：スプレッドシートに紐づけて使う（拡張機能 → Apps Script）
function onOpen() {
  SpreadsheetApp.getUi().createMenu('🔊読み上げ')
    .addItem('読み上げパネルを開く', 'openPanel').addToUi();
}
function openPanel() {
  SpreadsheetApp.getUi().showSidebar(
    HtmlService.createHtmlOutputFromFile('sidebar').setTitle('読み上げ'));
}
// 選択中のセルの列と行から、出席番号（A列）と値の組を返す
function getData() {
  const sh = SpreadsheetApp.getActiveSheet();
  const cell = sh.getActiveCell();
  const col = cell.getColumn(), startRow = cell.getRow();
  const last = sh.getLastRow();
  if (col === 1) throw new Error('A列以外の、読ませたい列のセルを選んでください');
  const header = sh.getRange(1, col).getDisplayValue();
  const n = last - startRow + 1;
  if (n < 1) throw new Error('データがありません');
  const nums = sh.getRange(startRow, 1, n, 1).getDisplayValues();
  const vals = sh.getRange(startRow, col, n, 1).getDisplayValues();
  const items = [];
  for (let i = 0; i < n; i++) {
    if (nums[i][0] === '') continue; // 出席番号の無い行は飛ばす
    items.push({ row: startRow + i, num: nums[i][0], val: vals[i][0] });
  }
  return { header: header, col: col, items: items };
}
function mark(row, col) {
  SpreadsheetApp.getActiveSheet().getRange(row, col).activate();
}
