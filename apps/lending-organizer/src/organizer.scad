// 忘れ物貸出コーナー：レターケース用の仕切り替えトレイ
// 正本。寸法を変えたら scripts/build_stl.sh で dist/ の STL を作り直す。
//
// 1つの引き出しに、トレイを前後2枚並べる（奥行307mmはP1Sの256mmに入らないため）。
// 仕切り板は壁の溝（10mm間隔）に差す。1枚のトレイの中では、仕切りの向きを1方向にそろえる。

/* [引き出しの内寸：底面で測る] */
drawer_w = 233;     // 内幅
drawer_d = 307;     // 内奥行
drawer_h_shallow = 36;
drawer_h_deep    = 80;
clear = 1.0;        // 引き出しとトレイの隙間（片側）
split = 2;          // 奥行の分割数

/* [トレイ] */
tray_h_shallow = 28;   // 上の引き出しの底に当たらない高さ
tray_h_deep    = 70;
wall  = 3.0;
floor_t = 1.2;
r_out = 5;          // 外の角の丸み
chamfer = 2;        // 底の外周の面取り（引き出しの隅の丸みに乗り上げないため）

/* [溝と仕切り板] */
pitch = 10;         // 溝の間隔
slot_w = 2.4;       // 溝の幅
slot_d = 1.5;       // 溝の深さ（壁へのくい込み）
slot_margin = 9;    // 隅から最初の溝までの最小距離
div_t = 2.0;        // 仕切り板の厚さ
div_play = 0.6;     // 仕切り板の長さの遊び（合計）

/* [指かけ] */
notch_w = 30;
notch_h = 12;

/* [出力の選択] */
part = "tray";      // tray | div_long | div_short | fit_test
kind = "shallow";   // shallow | deep

$fn = 48;

tw = drawer_w - 2*clear;
td = (drawer_d - 2*clear) / split;
th = kind == "deep" ? tray_h_deep : tray_h_shallow;
iw = tw - 2*wall;   // 内幅
id = td - 2*wall;   // 内奥行

// 溝の位置（内側の面からの距離）。中央をそろえて左右対称に並べる。
function slot_pos(span) =
  let(n = floor((span - 2*slot_margin) / pitch),
      start = (span - n*pitch) / 2)
  [for (k = [0:n]) start + k*pitch];

module rrect(w, d, r, h) {
  linear_extrude(h) offset(r) offset(-r) square([w, d]);
}

module shell() {
  // 底の面取り：下端を chamfer だけ内側に寄せた形から立ち上げる
  hull() {
    translate([chamfer, chamfer, 0]) rrect(tw - 2*chamfer, td - 2*chamfer, max(r_out - chamfer, 0.5), 0.01);
    translate([0, 0, chamfer]) rrect(tw, td, r_out, th - chamfer);
  }
}

module tray() {
  difference() {
    shell();
    // 内側
    translate([wall, wall, floor_t]) rrect(iw, id, 2, th);
    // 前後の壁の溝（短い仕切り＝奥行方向の板を受ける）
    for (x = slot_pos(iw))
      for (y = [wall - slot_d, td - wall - 0.01])
        translate([wall + x - slot_w/2, y, floor_t]) cube([slot_w, slot_d + 0.01, th]);
    // 左右の壁の溝（長い仕切り＝幅方向の板を受ける）
    for (y = slot_pos(id))
      for (x = [wall - slot_d, tw - wall - 0.01])
        translate([x, wall + y - slot_w/2, floor_t]) cube([slot_d + 0.01, slot_w, th]);
    // 指かけ：左右の壁の中央を半円に切る
    for (x = [-1, tw - wall - 1])
      translate([x, td/2, th]) rotate([0, 90, 0])
        scale([notch_h*2/notch_w, 1, 1]) cylinder(d = notch_w, h = wall + 2);
  }
}

module divider(len) {
  h = th - floor_t;
  difference() {
    cube([len, div_t, h]);
    // 抜くための指穴
    translate([len/2, -1, h - 9]) rotate([-90, 0, 0]) cylinder(d = 12, h = div_t + 2);
  }
}

if (part == "tray") tray();
else if (part == "div_long")  rotate([90, 0, 0]) divider(iw + 2*slot_d - div_play);   // 幅方向に渡す板
else if (part == "div_short") rotate([90, 0, 0]) divider(id + 2*slot_d - div_play);   // 奥行方向に渡す板
else if (part == "fit_test") fit_test();

// はめ合わせ試験片：トレイの角 45mm 四方と、短い仕切り片。
// 本番の前に刷り、仕切りが指で差せて、逆さにしても落ちないかを確かめる。
module fit_test() {
  intersection() { tray(); translate([-1, -1, -1]) cube([46, 46, th + 2]); }
  translate([60, 0, 0]) cube([30, div_t, th - floor_t]);   // 立てて刷る小片
}

echo(str("TRAY ", tw, " x ", td, " x ", th, " / inner ", iw, " x ", id));
echo(str("SLOTS front/back=", len(slot_pos(iw)), " left/right=", len(slot_pos(id))));
