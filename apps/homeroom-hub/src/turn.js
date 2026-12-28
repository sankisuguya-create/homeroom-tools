/* 裏を見る：四隅の印か、盤の外を押すと、盤は動かさず、見ている人の方が、手前からぐるっと下へ回りこむ。
   視点の高さ t（度）だけを 52 → 0（真横）→ -76（裏をほぼ正面から見る）と動かす。盤が回って見えないように、
   押した所で回る向きを変えず、床と地平線の筋を、盤と別の動き（遠い物の動き）で流す。
   2周の時は t が ±90 をこえるので、描く時に「向き yaw・傾き tilt・画面の中の回転 roll」に分け直す */
var SPIN = null /* 回りこんでいる間だけ { t0・t1 視点の高さ, y0・y1 向き, t・y いまの値, s 秒, qf・qb 表と裏の字の向き } */,
  ROLL = 0,
  TURNS = 1 /* 1＝半周で裏へ、2＝もう1周してから裏へ（設定で選ぶ） */,
  SPINS = [0, 1.05, 1.6] /* 回りこむ長さ（秒） */,
  STOP = false /* 試験で、途中の1こまを見る時だけ */,
  corner = -1 /* 指している四隅の印 */;
GLYPH.turn = new Path2D("M4 9.500C5.500 6.500 8.500 5 12 5c3.200 0 6 1.300 7.600 3.600M20 4.500v4.300h-4.300M20 14.500C18.500 17.500 15.500 19 12 19c-3.200 0-6-1.300-7.600-3.600M4 19.500v-4.300h4.300M3 12h18");
function mul(a, b) { return a.map(function (r) { return [0, 1, 2].map(function (j) { return r[0] * b[0][j] + r[1] * b[1][j] + r[2] * b[2][j]; }); }); }
/* 姿勢の行列。行は、画面の右・画面の下・手前 */
function pose(yaw, tilt, roll) {
  var c = Math.cos(yaw * RAD), s = Math.sin(yaw * RAD), S = Math.sin(tilt * RAD), T = Math.cos(tilt * RAD), p = Math.cos(roll), q = Math.sin(roll);
  return mul([[p, -q, 0], [q, p, 0], [0, 0, 1]], [[c, -s, 0], [s * S, c * S, -T], [s * T, c * T, S]]);
}
function near90(yaw) { return Math.round(yaw / 90) * 90; }
/* 裏を見る向き。読みやすいよう、ほぼ正面で動かさない（引きずっても回らない） */
function underView() { return { yaw: near90(homeYaw()), tilt: -76 }; }
/* v＝下へ回りこむか（裏を見るか） */
function flip(v) {
  if (v === BACK) return;
  var was = SPIN, y0 = was ? was.y : cam.yaw, t0 = was ? was.t : cam.tilt, to = v ? underView() : { yaw: homeYaw(), tilt: HOME.tilt }, y1 = to.yaw, tilt = to.tilt;
  y1 = y0 + ((((y1 - y0) % 360) + 540) % 360) - 180; /* 近い方から、いつもの向きへ */
  BACK = v;
  lit = hover = hot = seam = null; corner = -1;
  sel = open = null;
  leaving = false;
  view = to;
  render();
  fly();
  if (!calm) SPIN = { t0: t0, t1: tilt + (was ? 0 : (v ? -360 : 360) * (TURNS - 1)), y0: y0, y1: y1, t: t0, y: y0, s: SPINS[was ? 1 : TURNS], n: was ? 1 : TURNS, qf: near90(y1), qb: near90(y1) };
  counts();
}
/* 回りこんでいる途中の姿勢を cam に入れる。q＝進み（0〜1）。ゆっくり出て、ゆっくり着く */
function spinAt(q) {
  var e = q * q * (3 - 2 * q), m, T;
  SPIN.q = q; SPIN.t = SPIN.t0 + (SPIN.t1 - SPIN.t0) * e; SPIN.y = SPIN.y0 + (SPIN.y1 - SPIN.y0) * e;
  m = pose(SPIN.y, SPIN.t, 0); T = Math.hypot(m[2][0], m[2][1]);
  ["x", "y", "sx", "sy", "k", "f"].forEach(function (i) { cam[i] = from[i] + (goal[i] - from[i]) * e; });
  if (SPIN.n > 1) cam.k *= 1 - 0.2 * Math.sin(Math.PI * e); /* 真上・真下を通る時に、画面からはみ出さないように少し引く */
  cam.tilt = Math.atan2(m[2][2], T) / RAD;
  if (T > 1e-6) { cam.yaw = Math.atan2(m[2][0], m[2][1]) / RAD; ROLL = Math.atan2(m[0][2], -m[1][2]); }
}
/* 動かない部屋：地平線と、床・天井の筋。視点が下がると、上から下へ流れる。着いたら消える */
function room(g) {
  if (!SPIN) return;
  var a = Math.sin(Math.PI * SPIN.q), F = H * 0.8;
  if (!(a > 0.01)) return;
  g.save(); g.strokeStyle = g.fillStyle = pal.line;
  [0, 7, -7, 15, -15, 25, -25, 38, -38, 55, -55].forEach(function (d, i) {
    var r = (d - SPIN.t) * RAD; if (Math.cos(r) < 0.15 && Math.cos(r) > -0.15) return;
    var y = H / 2 + F * Math.tan(r); if (y < -H * 0.4 || y > H * 1.4) return;
    if (!i) { var b = g.createLinearGradient(0, y - H * 0.38, 0, y + H * 0.38); b.addColorStop(0, "rgba(120,170,230,0)"); b.addColorStop(0.5, "rgba(120,170,230,.3)"); b.addColorStop(1, "rgba(120,170,230,0)"); g.globalAlpha = a; g.fillStyle = b; g.fillRect(0, y - H * 0.38, W, H * 0.76); }
    g.globalAlpha = a * (i ? 0.34 - Math.abs(d) * 0.003 : 0.8); g.lineWidth = i ? 1.5 : 2; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke();
  });
  g.restore();
}
/* 画板を、盤の真ん中のまわりに回す。以後の描画は全部その中 */
function rolled(g) {
  if (!ROLL) return;
  g.translate(cam.sx, cam.sy); g.rotate(ROLL); g.translate(-cam.sx, -cam.sy);
}
/* 盤の面に張り付いた座標（z＝1目の画素）で描く。裏の面では、裏返らない向きにする */
function onto(g, x, y, h, z, f) {
  var q = P(x, y, h), s = cam.tilt < 0 ? -1 : 1;
  g.save(); g.setTransform(Q, 0, 0, Q, 0, 0); rolled(g);
  g.transform(tc * z, ts * ST * z, -s * ts * z, s * tc * ST * z, q[0], q[1]);
  f(); g.restore();
}
function turnSay() { var n = pressing("k") + pressing("t"); return "ToDo" + (LEFT ? " " + (LEFT.k + LEFT.t) : "") + (n ? "。今日まで " + n : ""); }
/* 四隅の印 */
function corners() {
  var i = 27;
  return [[BOARD.x1 - i, BOARD.y1 - i], [BOARD.x0 + i, BOARD.y1 - i], [BOARD.x0 + i, BOARD.y0 + i], [BOARD.x1 - i, BOARD.y0 + i]];
}
function skin0() { return cam.tilt < 0 ? -THICK : 0; }
function drawCorners(g) {
  if (arr || sel) return;
  var back = cam.tilt < 0, z = Math.max(34, 20 / k);
  corners().forEach(function (c, i) {
    onto(g, c[0], c[1], skin0(), k, function () {
      if (i === corner) { g.beginPath(); g.arc(0, 0, z * 0.78, 0, 7); g.fillStyle = back ? "#24314d" : pal.card; g.fill(); }
      glyph(g, "turn", 0, 0, z, i === corner ? (back ? "#f2f6ff" : pal.ink) : back ? "#8391ab" : pal.sub, 1.9);
      if (!back && pressing("k") + pressing("t")) { g.beginPath(); g.arc(z * 0.52, -z * 0.5, z * 0.24, 0, 7); g.fillStyle = "#ffd166"; g.fill(); g.lineWidth = 2; g.strokeStyle = pal.board; g.stroke(); } /* 裏に、今日までの物がある */
    });
  });
}
function cornerAt(X, Y) {
  var h = skin0(), best = -1, bd = 24;
  corners().forEach(function (c, i) { var q = P(c[0], c[1], h), d = Math.hypot(q[0] - X, q[1] - Y); if (d < bd) { bd = d; best = i; } });
  return best;
}
/* 盤と離れ島の外か。縁の近くの押しまちがいで回らないよう、少し余らせる */
function outside(X, Y) {
  var h = skin0(), a = (X - cam.sx) / k, b = ((Y - cam.sy) / k + h * CT) / ST, x = a * C + b * SN + cam.x, y = -a * SN + b * C + cam.y, m = 12 / k;
  if (x > BOARD.x0 - m && x < BOARD.x1 + m && y > BOARD.y0 - m && y < BOARD.y1 + m) return false;
  return cam.tilt < 0 || !Object.keys(NODES).some(function (i) { var n = NODES[i], r = n.w / 2 + 30; return n.isle && Math.abs(x - n.x) < r && Math.abs(y - n.y) < r; });
}
/* 印か、盤の外を押した時。裏へ・表へ回りこむ */
function knock(X, Y) {
  if (cornerAt(X, Y) < 0 && !outside(X, Y)) return false;
  if (!$("panel").hidden) { panel(false); return true; } /* 設定を開いている時は、閉じるだけ */
  flip(!BACK);
  return true;
}
function pointCorner(X, Y) {
  var c = cornerAt(X, Y);
  if (c === corner) return;
  corner = c; B.title = c < 0 ? "" : BACK ? "表へ返す" : "裏返す（" + turnSay() + "）"; go();
}
