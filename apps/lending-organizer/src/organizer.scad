// 忘れ物貸出コーナー：レターケースの引き出しに直接置く仕切り（PLA 前提）
// 正本。配置は src/layout.json に書き、scripts/build_parts.py が部品ごとにこのファイルを呼ぶ。
//
// 仕切りのまとまりを、四方の壁に当てて止める。
//   側板：左右の壁沿いに1枚ずつ。両端が前後の壁に当たり、外面の突起が左右の壁に当たる。
//   主仕切り：左右の側板の間に渡す。両端を側板の切り込みに上から落とす。
//   小仕切り：主仕切りの間（または主仕切りと前後の壁の間）に渡す。両端を主仕切りの切り込みに落とす。
// どの継ぎ目も、上から切った切り込みと、下を半分欠いた端が噛み合う（相欠き）。
// 噛み合ったまとまりは1つの枠になり、四方の壁で止まる。ばねの力では止めていない。
// 板ばねは、実測の誤差の分だけ隙間を詰めるためのもの（ひずみ 0.3〜0.8%）。
//
// 部品はすべて寝かせて刷る。輪郭（x＝長さ、y＝高さ）を厚さ t だけ押し出した形で、突起だけが上に乗る。

/* [板] */
t = 1.6;            // 板の厚さ
h = 15;             // 板の高さ（浅い引き出し15・深い引き出し30。内高の約0.4）

/* [継ぎ目] */
sw_play = 0.3;      // 切り込みの幅の遊び
sd_extra = 0.2;     // 切り込みの深さの余り（底突き防止）
cl = 0.3;           // 相欠きの肩と相手の板のすき間
c = 0.5;            // 板の端と壁のすき間

/* [側板の板ばね] */
e = 0.5;            // 側板の外面と左右の壁のすき間（組んだ時）
nub_h = 1.2;        // 突起の高さ（壁へ0.4mmほど押し込まれる）
tongue_len = 20;    // 突起を支える舌の長さ
tongue_hmax = 6;    // 舌の高さの上限
slot = 0.8;         // 舌のまわりの切り抜きの幅
cb = 0.75;          // 側板の後ろの端と後ろの壁のすき間
grip_r = 0.75;      // 後ろの端の板ばねが後ろの壁へ押し込まれる量
leaf_w = 1.0;       // 後ろの端の板ばねの幅
leaf_gap = 2.0;     // 後ろの端の板ばねの後ろのすき間

/* [出力の選択] */
part = "main";      // main | sub | rail | fit_test
len_ = 233;         // main：壁から壁までの内寸／rail：前後の内寸／sub：列の幅（面から面まで）
slits = [];         // main：小仕切りの中心の位置（部品の端から）／rail：主仕切りの中心の位置（前の端から）
tongues = [];       // rail：舌の固定端の位置（前の端から）
side = "R";         // rail：R（右の壁沿い）| L（左の壁沿い。長さの向きを裏返した形）
end_a = "wall";     // sub：始めの端 wall | main
end_b = "main";     // sub：終わりの端 wall | main
diag = false;       // true で台に45°に置く（256mmより長い部品）

sw = t + sw_play;
notch = e - c + t + cl;   // 主仕切りの端で下を欠く長さ（側板の厚み＋すき間）

module top_slit(x, H) translate([x - sw/2, H - (H/2 + sd_extra)]) square([sw, H/2 + sd_extra + 1]);

// 主仕切り：L は左右の内寸。部品の端は壁から c の位置
module main2d(L, H, sl) {
  Lm = L - 2*c;
  difference() {
    square([Lm, H]);
    square([notch, H/2]);                          // 側板にまたがる相欠き
    translate([Lm - notch, 0]) square([notch, H/2]);
    for (x = sl) top_slit(x, H);                   // 小仕切りを受ける切り込み
  }
}
module main_plate(L, H, sl) linear_extrude(t) main2d(L, H, sl);

// 小仕切り：W は列の幅。主仕切りの側の端は、上半分が主仕切りの向こうの面まで届き、下半分は手前で止まる
function sub_x0(ea) = ea == "main" ? -t : c;
function sub_x1(W, eb) = eb == "main" ? W + t : W - c;
module sub2d(W, H, ea, eb) {
  x0 = sub_x0(ea); x1 = sub_x1(W, eb);
  difference() {
    translate([x0, 0]) square([x1 - x0, H]);
    if (ea == "main") translate([x0 - 1, 0]) square([1 + t + cl, H/2]);
    if (eb == "main") translate([W - cl, 0]) square([t + cl + 1, H/2]);
  }
}
module sub_plate(W, H, ea, eb) linear_extrude(t) sub2d(W, H, ea, eb);

// 側板：D は前後の内寸。前の端は壁から c、後ろの端は壁から cb で、後ろの端に板ばね
function rail_len(D) = D - c - cb;
function tongue_y(H) = [1.6, min(H/2 - 1.6, 1.6 + tongue_hmax)];
module rail2d(D, H, sl, tg) {
  Lr = rail_len(D);
  ty = tongue_y(H);
  p = cb + grip_r;
  root = max(3, H - 12);   // 板ばねの長さを12mmまでにする（長いと力が出ない）
  difference() {
    square([Lr, H]);
    for (x = sl) top_slit(x, H);
    // 後ろの端の板ばねの切り抜き
    translate([Lr - leaf_w - leaf_gap, root]) square([leaf_gap, H]);
    translate([Lr - leaf_w, root]) square([leaf_w + 1, H]);
    // 舌（固定端 x、自由端 x+tongue_len）のまわりの切り抜き
    for (x = tg) {
      translate([x, ty[1]]) square([tongue_len + slot, slot]);
      translate([x, ty[0] - slot]) square([tongue_len + slot, slot]);
      translate([x + tongue_len, ty[0] - slot]) square([slot, ty[1] - ty[0] + 2*slot]);
    }
  }
  // 後ろの端の板ばね：根元から先へ向けて外へ p だけ開く
  polygon([[Lr - leaf_w, root - 0.01], [Lr, root - 0.01], [Lr + p, H], [Lr + p - leaf_w, H]]);
}
module rail_plate(D, H, sl, tg) {
  ty = tongue_y(H);
  linear_extrude(t) rail2d(D, H, sl, tg);
  // 突起（舌の自由端の外面。刷る時は上）
  for (x = tg) translate([x + tongue_len - 4, ty[0] + 0.6, t - 0.01]) cube([3.5, ty[1] - ty[0] - 1.2, nub_h + 0.01]);
}
// 左の壁沿いは、右の側板の鏡像。刷る面（突起が上）を保つため、長さの向きを裏返して作る
module rail_side(D, H, sl, tg, sd) {
  if (sd == "L") translate([rail_len(D) + cb + grip_r, 0, 0]) mirror([1, 0, 0]) rail_plate(D, H, sl, tg);
  else rail_plate(D, H, sl, tg);
}

// 配置の確認から呼ぶ入口（build_parts.py が使う）
module _main(L, H, sl) main_plate(L, H, sl);
module _sub(W, H, a, b) sub_plate(W, H, a, b);
module _rail(D, H, sl, tg) rail_plate(D, H, sl, tg);

module bed(L, H) { if (diag) rotate([0, 0, 45]) translate([-L/2, -H/2, 0]) children(); else children(); }

if (part == "main") bed(len_, h) main_plate(len_, h, slits);
else if (part == "sub") bed(len_, h) translate([-sub_x0(end_a), 0, 0]) sub_plate(len_, h, end_a, end_b);
else if (part == "rail") bed(len_, h) rail_side(len_, h, slits, tongues, side);
else if (part == "fit_test") fit_test();

// 継ぎ目の試験片：側板の切れ端（切り込み1つ）・主仕切りの端（相欠きと切り込み1つ）・小仕切りの端（相欠き）。
// 3つを組んで、指で押して入るか、持ち上げても外れないかを見る。
module fit_test() {
  linear_extrude(t) difference() { square([40, h]); top_slit(20, h); }
  translate([0, h + 4, 0]) linear_extrude(t) intersection() { main2d(233, h, [20]); square([35, h]); }
  translate([t, 2*h + 8, 0]) linear_extrude(t) intersection() { sub2d(30, h, "main", "wall"); translate([-t, 0]) square([25, h]); }
}
