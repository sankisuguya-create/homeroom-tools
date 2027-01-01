/* 名簿の線：CSS → 名簿のノード → 受け取るアプリ。届き方は、校務盤が覚えている「どの版の名簿を配ったか」で決まる */
function filled() {
  return !!BOOT.roster && !BOOT.roster.old;
}
function rosSay() {
  var r = BOOT.roster;
  return !r ? "名簿はまだ貼っていません" : r.old ? "昨年度のままです。今年度の名簿を貼ってください" : r.grade + "年" + r.cls + "組　" + r.n + "人";
}
/* 貼るノードに中身があるか */
function has(id) {
  return id === "abs" ? !!(NODES.hw && NODES.hw.sheet) : id === "tt" ? !!BOOT.tt : !!BOOT.roster;
}
/* 名簿の線の状態。登録していないアプリへは、ほかの線と同じく「未接続」 */
function feedState(l) {
  var n = NODES[l.b];
  if (!filled() || (n.give ? !n.sheet : !n.inner)) return "none";
  return n.ros ? "wait" : "done";
}
function feedSay(l) {
  var n = NODES[l.b];
  if (!n.give) return !n.inner ? "登録したURLのアプリへは配れません" : filled() ? "開くたびに同じ名簿" : "名簿がまだ";
  return !n.sheet ? "シートが未登録" : !filled() ? "名簿がまだ" : n.ros ? "まだ届いていません" : l.did ? "届きました" : "届いている";
}
/* 席の線：校務盤が持つ「いまの席」が、届いているか。BOOT.seat は apiSeatSync の返事 */
function seatState(l) {
  var lost = [l.a, l.b].filter(function (i) { return !NODES[i].sheet; })[0],
    s = BOOT.seat && BOOT.seat.to[l.b];
  if (lost) return { how: "auto", st: "none", why: name(lost) + "の、記録のスプレッドシートのURLが未登録です" };
  return { how: "auto", st: s ? s.st : "none", why: (s && s.why) || "" };
}
function seatSay(l) {
  var day = BOOT.seat && BOOT.seat.at.slice(5, 10).split("/").map(Number).join("/");
  return !NODES[l.a].sheet || !NODES[l.b].sheet ? "シートが未登録" : l.st === "fail" ? "止まっています" : l.st === "done" ? (l.did ? "届きました" : "届いている") + (day ? "（" + day + "の席）" : "") : "まだ届けていません";
}
/* 相手が読みに行く線：学習BASE の台帳（app_sheets）に、校務盤に登録した宿題チェックと同じシートがあるか */
function pullState(l) {
  var lost = [l.a, l.b].filter(function (i) { return !NODES[i].sheet; })[0], s = STATUS[l.b] || {};
  if (lost) return { how: "auto", st: "none", why: name(lost) + "の、記録のスプレッドシートのURLが未登録です" };
  if (!s.stores) return { how: "auto", st: "none", why: s.err ? name(l.b) + "のシートが読めないので、つながっているか分かりません" : "" };
  if (s.stores.indexOf(NODES[l.a].sheet) >= 0) return { how: "auto", st: "done" };
  return { how: "auto", st: "none", why: s.stores.length ? name(l.b) + "の app_sheets にあるのは、ここに登録したものと別の宿題チェックです" : name(l.b) + "の app_sheets に、アプリ homework と宿題チェックのURLを1行入れると、つながります" };
}
/* 細い点線で描く線：手で貼る・未接続・まだ作っていない・名簿がまだ */
function thin(l) {
  return dead(l) || (l.b === "ros" ? !filled() : l.b === "tt" ? !BOOT.tt : l.how === "hand" || ((l.feed || l.seat || l.pull || l.day) && l.st === "none"));
}
