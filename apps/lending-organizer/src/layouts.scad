// 配置例（4段分）。組み立てた姿の確認用で、刷る物ではない。
// layout = "pencil" | "eraser" | "compass" | "deep"、check=true で板どうしの重なりだけを出す（空なら合格）。
include <organizer.scad>
part = "none";
layout = "pencil";
check = false;

XP = npos(Lx);   // Y板を立てられる左右の位置（11か所）
YP = npos(Ly);   // X板を立てられる前後の位置（15か所）

module X(i)       translate([clear, clear + YP[i] + t/2, 0]) rotate([90, 0, 0]) x_plate(false);
module Yf(j)      translate([clear + XP[j] - t/2, clear, 0]) rotate([0, 0, 90]) rotate([90, 0, 0]) y_plate(false);
module Yfront(j)  translate([clear + XP[j] - t/2, clear, 0]) rotate([0, 0, 90]) rotate([90, 0, 0]) y_plate(true);
module Yback(j)   translate([clear + XP[j] + t/2, clear + Ly, 0]) rotate([0, 0, -90]) rotate([90, 0, 0]) y_plate(true);

// 板の位置（XPとYPの番号）
L = layout == "pencil"  ? [[1,3,5,7,9,11,13], [0,10], [], []] :
    layout == "eraser"  ? [[1,3,5,7,9,11,13], [], [1,3,5,7,9], [0,10]] :
    layout == "compass" ? [[0,7,14], [0,2,4,6,8,10], [], []] :
                          [[1,3,5,7], [], [0,10], []];   // deep：前半分ははさみの列、後ろ半分は空き

module xs() for (i = L[0]) X(i);
module ys() { for (j = L[1]) Yf(j); for (j = L[2]) Yfront(j); for (j = L[3]) Yback(j); }

if (check) intersection() { xs(); ys(); }
else {
  %translate([0, 0, -1]) cube([drawer_w, drawer_d, 1]);   // 引き出しの床
  color("SteelBlue") xs();
  color("Orange") ys();
}
