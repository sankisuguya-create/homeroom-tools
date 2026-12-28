/* タブのアイコン。画像は homeroom-tools の shared/icons/favicon/（版を固定して jsDelivr から）。付けられなくても画面は開く */
var TAB_ICON = 'https://cdn.jsdelivr.net/gh/sankisuguya-create/homeroom-tools@1eeb8483a623e39382c51de29987995696fc1e3a/shared/icons/favicon/print.png';
function withIcon_(out) {
  try { out.setFaviconUrl(TAB_ICON); } catch (e) { /* アイコンが無いだけ */ }
  return out;
}

function doGet() {
  return withIcon_(HtmlService.createHtmlOutputFromFile('index')
    .setTitle('スライドまとめ印刷')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1'));
}

function apiListFiles(input) {
  var t = String(input || '').trim();
  var m = t.match(/folders\/([-\w]{10,})/) || t.match(/[?&]id=([-\w]{10,})/) || t.match(/^([-\w]{10,})$/);
  if (!m) throw new Error('フォルダのURLを貼ってください');
  var folder = DriveApp.getFolderById(m[1]);
  var it = folder.getFilesByType(MimeType.GOOGLE_SLIDES);
  var mine = {};   // 所有者が自分（＝提出済み）のもの。1件ずつ所有者を聞くと人数分待つので、1回で探す。探せなければ印を付けないだけ
  try {
    var own = folder.searchFiles("mimeType = '" + MimeType.GOOGLE_SLIDES + "' and 'me' in owners");
    while (own.hasNext()) mine[own.next().getId()] = true;
  } catch (e) {}
  var list = [];
  while (it.hasNext()) {
    var f = it.next();
    var id = f.getId(), name = f.getName();
    var dash = name.indexOf(' - ');
    // 提出すると所有者が教師に移る（返却で児童に戻る）。所有者では並べない。
    // 「氏名 - 元ファイル名」でない名前は、教師の元ファイル（雛形）とみなす。
    list.push({ id: id, name: name, label: dash > 0 ? name.slice(0, dash) : name,
      template: dash <= 0, mine: !!mine[id] });
  }
  list.sort(function (a, b) {
    return (a.template - b.template) || a.label.localeCompare(b.label, 'ja', { numeric: true });
  });
  return { folder: folder.getName(), files: list };
}

// which: 1始まりの番号、または 'all'
function apiThumbs(fileId, which, size) {
  var pres = retry_(function () {
    return Slides.Presentations.get(fileId, { fields: 'slides.objectId' });
  });
  var slides = pres.slides || [];
  var idx = [];
  if (which === 'all') { for (var i = 0; i < slides.length; i++) idx.push(i); }
  else if (slides.length >= which) idx.push(which - 1);
  return { total: slides.length, items: idx.map(function (i) {
    var t = retry_(function () {
      return Slides.Presentations.Pages.getThumbnail(fileId, slides[i].objectId,
        { 'thumbnailProperties.thumbnailSize': size === 'MEDIUM' ? 'MEDIUM' : 'LARGE' });
    });
    return { no: i + 1, url: t.contentUrl, w: t.width, h: t.height };
  }) };
}

// 画像取得は1人毎分60回まで。画面が同時に4件頼むので、上限に当たったら、次の1分に入るまで待つ（最長で約1分半）
function retry_(fn) {
  var wait = [5, 10, 15, 20, 30];
  for (var i = 0; ; i++) {
    try { return fn(); } catch (e) {
      if (!/429|rate|quota/i.test(e.message) || i === wait.length) throw e;
      Utilities.sleep(1000 * wait[i] + Math.floor(Math.random() * 3000));   // 4件が同時にやり直さないよう、少しずらす
    }
  }
}

// PDF用：サムネイルの画像を data URL で返す（画面側の canvas に描くため）
function apiImage(url) {
  if (!/^https:\/\/[\w.-]+\.googleusercontent\.com\//.test(String(url))) throw new Error('画像のURLが正しくありません');
  var b = UrlFetchApp.fetch(url).getBlob();
  return 'data:' + b.getContentType() + ';base64,' + Utilities.base64Encode(b.getBytes());
}
