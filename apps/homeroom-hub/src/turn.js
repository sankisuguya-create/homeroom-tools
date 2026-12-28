/* 盤を裏返す：四隅の印か、盤の外を押すと、そこを叩いたように、その向きへ回る。
   押した所が奥へ沈み、反対側が起き上がる。仕上がりは、いつもの見下ろす向きにそろえる。
   途中の姿勢は「向き yaw・傾き tilt・画面の中の回転 roll」に分け、roll は画板ごと回して描く（面や壁の描き方は変えなくてよい） */
var SPIN = null /* 回っている間だけ { a 始めの姿勢, u 叩いた向き, d 仕上げの回転, qf・qb 表と裏の字の向き } */,
  ROLL = 0,
  MIR = false /* 裏の盤を、左右でなく上下を入れ替えて見ている（字と左右の並びは、いつも同じに見せる） */,
  TURNS = 1 /* 1＝そのまま裏へ、2＝もう1周してから裏へ（設定で選ぶ） */,
  SPINS = [0, 0.95, 1.5] /* 回る長さ（秒） */,
  STOP = false /* 試験で、途中の1こまを見る時だけ */,
  corner = -1 /* 指している四隅の印 */;
GLYPH.turn = new Path2D("M4 9.500C5.500 6.500 8.500 5 12 5c3.200 0 6 1.300 7.600 3.600M20 4.500v4.300h-4.300M20 14.500C18.500 17.500 15.500 19 12 19c-3.200 0-6-1.300-7.600-3.600M4 19.500v-4.300h4.300M3 12h18");
function mul(a, b) { return a.map(function (r) { return [0, 1, 2].map(function (j) { return r[0] * b[0][j] + r[1] * b[1][j] + r[2] * b[2][j]; }); }); }
function flipOver(a) { return [0, 1, 2].map(function (i) { return [a[0][i], a[1][i], a[2][i]]; }); }
/* 姿勢の行列。行は、画面の右・画面の下・手前 */
function pose(yaw, tilt, roll) {
  var c = Math.cos(yaw * RAD), s = Math.sin(yaw * RAD), S = Math.sin(tilt * RAD), T = Math.cos(tilt * RAD), p = Math.cos(roll), q = Math.sin(roll);
  return mul([[p, -q, 0], [q, p, 0], [0, 0, 1]], [[c, -s, 0], [s * S, c * S, -T], [s * T, c * T, S]]);
}
/* 画面の中の向き u の側を、奥へ t だけ回す */
function push(u, t) {
  var c = Math.cos(t), s = Math.sin(t), x = u[0], y = u[1];
  return [[1 + (c - 1) * x * x, (c - 1) * x * y, s * x], [(c - 1) * x * y, 1 + (c - 1) * y * y, s * y], [-s * x, -s * y, c]];
}
/* 回転 m の、軸と角 */
function axis(m) {
  var v = [m[2][1] - m[1][2], m[0][2] - m[2][0], m[1][0] - m[0][1]], n = Math.hypot(v[0], v[1], v[2]);
  return { t: Math.atan2(n, m[0][0] + m[1][1] + m[2][2] - 1), v: n < 1e-9 ? [0, 0, 1] : v.map(function (x) { return x / n; }) };
}
function about(v, t) {
  var c = Math.cos(t), s = Math.sin(t), d = 1 - c, x = v[0], y = v[1], z = v[2];
  return [[c + x * x * d, x * y * d - z * s, x * z * d + y * s], [y * x * d + z * s, c + y * y * d, y * z * d - x * s], [z * x * d - y * s, z * y * d + x * s, c + z * z * d]];
}
function near90(yaw) { return Math.round(yaw / 90) * 90; }
/* v＝裏へ回すか、u＝叩いた向き（画面の中の、長さ1）。無ければ手前の縁 */
function flip(v, u) {
  if (v === BACK) return;
  u = u || [0, 1];
  var was = SPIN, roll = ROLL, qf = was ? was.qf : near90(cam.yaw), qb = was ? was.qb : near90(cam.yaw), yaw = cam.yaw, best = null;
  BACK = v;
  lit = hover = hot = seam = null; corner = -1;
  sel = open = null;
  leaving = false;
  /* 裏の盤は点対称なので、半回転ちがう2通りの見え方がある。叩いた向きから素直に着く方を選ぶ */
  [0, 1].forEach(function (h) {
    var a = pose(yaw + (v ? 0 : h * 180), cam.tilt, roll), e = homeYaw() + (v ? h * 180 : 0), d = axis(mul(pose(e, v ? -58 : HOME.tilt, 0), flipOver(mul(push(u, Math.PI), a))));
    if (!best || d.t < best.d.t) best = { a: a, d: d, h: h, e: e };
  });
  if (v) { MIR = !!best.h; qb = near90(best.e); }
  else { if (best.h) { MIR = !MIR; qb += 180; cam.yaw += 180; } qf = near90(best.e); }
  view = { yaw: best.e, tilt: v ? -58 : HOME.tilt };
  render();
  fly();
  if (!calm) SPIN = { n: TURNS * 2 - 1, s: SPINS[TURNS], a: best.a, u: u, d: best.d, qf: qf, qb: qb };
  counts();
}
/* 回っている途中の姿勢を cam に入れる。q＝進み（0〜1）。はじめは叩いた向きだけに回り、後から仕上げの向きへ寄る */
function spinAt(q) {
  var e = 1 - Math.pow(1 - q, 2.6), f = e * e * (3 - 2 * e), m = mul(mul(about(SPIN.d.v, SPIN.d.t * f), push(SPIN.u, Math.PI * SPIN.n * e)), SPIN.a), T = Math.hypot(m[2][0], m[2][1]);
  ["x", "y", "sx", "sy", "k", "f"].forEach(function (i) { cam[i] = from[i] + (goal[i] - from[i]) * e; });
  cam.k *= 1 - (SPIN.n > 1 ? 0.22 : 0.12) * Math.sin(Math.PI * e); /* 起き上がった盤が、画面からはみ出さないように少し引く */
  cam.tilt = Math.atan2(m[2][2], T) / RAD;
  if (T > 1e-6) { cam.yaw = Math.atan2(m[2][0], m[2][1]) / RAD; ROLL = Math.atan2(m[0][2], -m[1][2]); }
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
function toward(X, Y) { var x = X - cam.sx, y = Y - cam.sy, n = Math.hypot(x, y); return n < 1 ? [0, 1] : [x / n, y / n]; }
/* 印か、盤の外を押した時。押した向きへ裏返す */
function knock(X, Y) {
  if (cornerAt(X, Y) < 0 && !outside(X, Y)) return false;
  if (!$("panel").hidden) { panel(false); return true; } /* 設定を開いている時は、閉じるだけ */
  flip(!BACK, toward(X, Y));
  return true;
}
function pointCorner(X, Y) {
  var c = cornerAt(X, Y);
  if (c === corner) return;
  corner = c; B.title = c < 0 ? "" : BACK ? "表へ返す" : "裏返す（" + turnSay() + "）"; go();
}
