/* ==================================================================
   Code.gs — doGet・ルーティング・役割の判定。

   デプロイは「自分（教師）として実行」「同じ組織内の全員がアクセス」。
   「アクセスしているユーザーとして実行」にしてはいけない。児童の権限で
   シートに書くことになり、児童全員に編集権限が渡る。
================================================================== */

/* タブのアイコン。画像は homeroom-tools の shared/icons/favicon/（版を固定して jsDelivr から）。付けられなくても画面は開く */
var TAB_ICON = "https://cdn.jsdelivr.net/gh/sankisuguya-create/homeroom-tools@1eeb8483a623e39382c51de29987995696fc1e3a/shared/icons/favicon/note.png";
function withIcon_(out) {
  try { out.setFaviconUrl(TAB_ICON); } catch (e) { /* アイコンが無いだけ */ }
  return out;
}

function doGet(e){
  const who  = whoAmI();
  const page = (e && e.parameter && e.parameter.p) || "";

  /* 画面は URL で振り分けるが、リンクを出さないのは誘導であって権限ではない。
     飛んだ先でも役割をメールから判定し直し、Api.gs 側でも毎回引き直す。 */
  let file = "student";
  if(page === "hello")   file = "hello";                              // 置いたときの確認用
  if(page === "teacher") file = (who.role === "teacher") ? "teacher" : "student";
  if(who.role === "unknown") file = "hello";                          // 誰か分からない人には理由を出す

  const t = HtmlService.createTemplateFromFile(file);
  t.boot = JSON.stringify(bootData(who));
  /* 初回表示データを HTML に埋め込み、起動時の 2 往復を 1 往復に短縮する。 */
  let initPayload = null;
  try{
    if(file === "student") initPayload = apiBoot();
    else if(file === "teacher") initPayload = apiTeacherBoot();
  }catch(err){ initPayload = null; }
  t.initData = initPayload ? JSON.stringify(initPayload).replace(/</g, "\\u003c") : "null";
  return withIcon_(t.evaluate()
    .setTitle("ノート評価")
    .addMetaTag("viewport", "width=device-width, initial-scale=1")
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL));
}

/* HTML から別ファイルを差し込む。scale.html をクライアントへ渡すのに使う。 */
function include(name){
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

/* 貼り付け一式の版。build.py が dist を作るとき、一式の内容ハッシュで
   上書きする。手貼りで Code.gs と html が違う版で混在したときに、
   画面側（PAGE_BUILD）と照合して警告を出すための値。
   サーバと画面は別スコープなので名前を分ける（preview.js は1スコープに
   読むので、同名だと宣言が衝突する）。 */
const SERVER_BUILD = "@@BUILD@@";

/* ------------------------------------------------------------------
   役割の判定。ここが Step 3 の山場。
   同一 Workspace ドメイン内なら、「自分として実行」でも
   Session.getActiveUser().getEmail() で誰が開いているかは取れる。
------------------------------------------------------------------ */
function whoAmI(){
  let email = "";
  try { email = (Session.getActiveUser().getEmail() || "").trim().toLowerCase(); }
  catch(err){ email = ""; }

  if(!email) return {role: "unknown", email: "", reason: "メールが取れない"};

  if(Config.teacherEmails().indexOf(email) >= 0){
    return {role: "teacher", email: email, name: "先生"};
  }
  const s = Roster.byEmail(email);
  if(s) return {role: "student", email: email, id: s.id, no: s.no, name: s.name};

  return {role: "unknown", email: email, reason: "名簿にも教師メールにも無い"};
}

/* 画面が最初に受け取るもの。ここでは Step 3 の確認に要る分だけ。 */
function bootData(who){
  const w = who || whoAmI();
  const isTeacher = w.role === "teacher";
  return {
    who:      w,
    className: Config.className(),
    year:     Config.year(),
    lockTime: Config.lockTime(),
    openTime: Config.openTime(),
    hours:    Hours.label(),
    closed:   Hours.isClosedFor(w),        // 児童は時間外だと true
    toClose:  Hours.minutesToClose(),
    subjects: (w.role === "unknown") ? [] : Master.subjectNames(isTeacher),
    boundary: Lock.lastBoundary().toISOString(),
    build:    SERVER_BUILD
  };
}

/* 設定やマスタを直したあとに1回呼ぶ。5分待たずに反映される。 */
function clearAllCache(){
  Config.clearCache(); Roster.clearCache(); Master.clearCache(); Meta.clearCache(); Final.clearCache(); dropKept_("diag_ok");
  /* 記録は教科ごとに置いてあるので、全教科ぶん捨てる。
     教師がシートを手で直したときは、これを実行する。 */
  Object.keys(Master.load().subjects).forEach(n => Store.dropCache(n));
}
