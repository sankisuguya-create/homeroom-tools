// 忘れ物貸出コーナー：レターケースの引き出しに直接置く、切り欠きの板を十字に組む格子
// 正本。寸法を変えたら scripts/build_stl.sh で dist/ の STL を作り直す。
//
// 板は2方向。
//   X板：左右方向（引き出しの幅いっぱい）。切り欠きは上から。
//   Y板：前後方向（引き出しの奥行いっぱい）。切り欠きは下から。
// 切り欠きは中央を基準に20mm間隔。どの交点にも板を差せるので、区画の配置は刷り直さずに変えられる。
// 半分の長さの板（half）は、中央の交点を8mm越えて終わる。前半分・後ろ半分のどちらにも使える
// （向きを変えるだけ）。同じ位置に前後の半分の板を並べると尾がぶつかるので、その時は全長の板を使う。

/* [引き出しの内寸：底面で測る] */
drawer_w = 233;     // 内幅
drawer_d = 307;     // 内奥行
clear = 1.0;        // 板の端と引き出しの壁の隙間（片側）

/* [板] */
h = 20;             // 板の高さ（浅い引き出し20、深い引き出し30）
t = 1.2;            // 板の厚さ（たわむなら1.6）
pitch = 20;         // 切り欠きの間隔
end_margin = 10;    // 板の端から最初の切り欠きまでの最小距離
notch_play = 0.3;   // 切り欠きの幅の遊び（合計）
notch_extra = 0.2;  // 切り欠きの深さの余り（底突き防止）
mouth = 0.4;        // 切り欠きの入口の面取り（差し込みやすくする）
tail = 8;           // 半分の板が中央の交点を越えて伸びる長さ
r_end = 2;          // 板の端の上の角の丸み

/* [出力の選択] */
part = "x_full";    // x_full | x_half | y_full | y_half | fit_test

Lx = drawer_w - 2*clear;
Ly = drawer_d - 2*clear;
nw = t + notch_play;
nd = h/2 + notch_extra;

// 中央を基準にした切り欠きの位置（板の端からの距離）
function npos(L) =
  let(K = floor((L/2 - end_margin) / pitch))
  [for (k = [-K:K]) L/2 + k*pitch];

module notch2d(p, from_top) {
  pts = [[p - nw/2, 0], [p + nw/2, 0], [p + nw/2, nd - mouth], [p + nw/2 + mouth, nd + 0.01],
         [p - nw/2 - mouth, nd + 0.01], [p - nw/2, nd - mouth]];
  if (from_top) translate([0, h]) mirror([0, 1]) polygon(pts);
  else polygon(pts);
}

// L：板の長さ、full_L：全長の板の長さ（切り欠き位置の基準）、from_top：切り欠きの向き
module plate(L, full_L, from_top) {
  linear_extrude(t) difference() {
    hull() {
      square([L, 0.01]);
      translate([r_end, h - r_end]) circle(r_end, $fn = 24);
      translate([L - r_end, h - r_end]) circle(r_end, $fn = 24);
      translate([0, h - r_end]) square([0.01, 0.01]);
      translate([0, 0]) square([0.01, h - r_end]);
      translate([L - 0.01, 0]) square([0.01, h - r_end]);
    }
    for (p = npos(full_L)) if (p < L - 2) notch2d(p, from_top);
  }
}

module x_plate(half) plate(half ? Lx/2 + tail : Lx, Lx, true);
module y_plate(half) plate(half ? Ly/2 + tail : Ly, Ly, false);

// 刷る向き：寝かせる。P1Sの台(256mm)より長いY板は45°に置く。
if (part == "x_full") x_plate(false);
else if (part == "x_half") x_plate(true);
else if (part == "y_full") rotate([0, 0, 45]) translate([-Ly/2, -h/2, 0]) y_plate(false);
else if (part == "y_half") y_plate(true);
else if (part == "fit_test") {
  // 交点1つ分の試験片。2枚を十字に差し、指で押して入り、持ち上げても外れないかを見る。
  plate(50, 50, true);
  translate([0, h + 5, 0]) plate(50, 50, false);
}

echo(str("PLATE X ", Lx, " / Y ", Ly, " / h ", h, " t ", t));
echo(str("NOTCH X ", len(npos(Lx)), " at ", npos(Lx)));
echo(str("NOTCH Y ", len(npos(Ly)), " at ", npos(Ly)));
