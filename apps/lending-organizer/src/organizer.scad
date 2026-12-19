// 忘れ物貸出コーナー：レターケースの引き出しに直接置く仕切り
// 正本。配置は src/layout.json に書き、scripts/build_parts.py が部品ごとにこのファイルを呼ぶ。
//
// 部品は2種類。
//   主仕切り：引き出しの壁から壁まで渡す板。両端の「足」が倒れを防ぎ、足の板ばねが壁に突っ張って止まる。
//   小仕切り：主仕切りに直交し、列の中を区切る板。端の「掛け具」を主仕切りの上端に掛ける。
//             主仕切りに沿って滑らせて、好きな位置に置ける。壁側の端は主仕切りと同じ足。
// 支えのための板・切り欠き・溝は無い。床を取るのは板の厚みと、壁際の足だけ。
//
// 座標（使う向き）：x＝板の長さ方向、y＝板の厚さ方向（板の中心が y=0）、z＝高さ。
// 刷る向き：主仕切りはそのまま立てる。小仕切りは逆さに立てる（掛け具の舌が台に乗る）。
// 板ばねは真上から見た形の柱なので、積層の面の中で曲がる（層の間で割れない）。

/* [板] */
t = 1.6;            // 板の厚さ
h = 30;             // 主仕切りの高さ

/* [足と板ばね] */
g = 0.75;           // 壁から板ばねの根元までの隙間（壁の傾きに当たらないため）
grip = 1.0;         // 板ばねの先が壁に押し込まれる量（実測の誤差 ±0.7mm を吸収する）
foot_w = 14;        // 足の幅（y）。倒れを防ぐ
leaf_w = 0.6;       // 板ばねの厚さ
leaf_gap = 2.5;     // 板ばねの根元から足の本体までの距離
foot_d = 3;         // 足の本体の奥行（x）

/* [掛け具] */
cl = 0.3;           // 掛け具と主仕切りのすき間
hook_w = 12;        // 掛け具の幅（y）。小仕切りが回ったり倒れたりしないようにする
tongue = 2.0;       // 主仕切りの上に乗る舌の厚さ
lip = 6;            // 主仕切りの向こう側へ下がる爪の長さ
lip_t = 1.6;        // 爪の厚さ
post = 2.0;         // 掛け具の柱の厚さ
main_t = 1.6;       // 掛ける相手（主仕切り）の厚さ

/* [出力の選択] */
part = "main";      // main | sub
span = 233;         // main：壁から壁までの内寸／sub：列の幅（面から面まで）
end_a = "foot";     // sub：始めの端 foot | hook
end_b = "hook";     // sub：終わりの端 foot | hook
diag = false;       // true で台に45°に置く（256mmより長い部品）

foot_x = g + leaf_gap + foot_d;   // 壁から足の本体の内側の面まで

// 足（真上から見た形）：壁は x=0、板は +x へ伸びる。板ばねの先は y=+foot_w/2 の側。
module foot2d() {
  y0 = -foot_w/2; y1 = foot_w/2;
  // 板ばね：根元 (g, y0) から先 (-grip, y1) へ斜めに伸びる片持ちの板
  polygon([[g, y0], [g + leaf_w, y0], [-grip + leaf_w, y1], [-grip, y1]]);
  translate([g, y0]) square([leaf_gap, 2]);                 // 根元と足の本体をつなぐ
  translate([g + leaf_gap, y0]) square([foot_d, foot_w]);   // 足の本体
}

// 端の足を x=0（始め）または x=L（終わり）に置く。終わりの端は鏡写し（板ばねの先は同じ +y の側）。
module foot_at(L, at_end, hh) {
  if (at_end) translate([L, 0, 0]) mirror([1, 0, 0]) linear_extrude(hh) foot2d();
  else linear_extrude(hh) foot2d();
}

// 主仕切り：L は壁から壁までの内寸
module main_plate(L, hh) {
  translate([foot_x - 0.01, -t/2, 0]) cube([L - 2*foot_x + 0.02, t, hh]);
  foot_at(L, false, hh); foot_at(L, true, hh);
}

// 掛け具：列の終わりの面 x=W の向こうに主仕切りがある。hh は主仕切りの高さ、H は掛け具の上端。
module hook_at(W, hh, H, at_end) {
  module hk() {
    translate([-cl - post, -hook_w/2, 0]) cube([post, hook_w, H]);                                  // 柱（足を兼ねる）
    translate([-cl - post, -hook_w/2, hh + cl]) cube([post + 2*cl + main_t + lip_t, hook_w, H - hh - cl]); // 舌
    translate([cl + main_t, -hook_w/2, hh + cl - lip]) cube([lip_t, hook_w, H - (hh + cl - lip)]);  // 爪
  }
  if (at_end) translate([W, 0, 0]) hk();
  else mirror([1, 0, 0]) hk();
}

// 小仕切り：W は列の幅。ea・eb は始めと終わりの端（foot | hook）。高さは掛け具の上端にそろえる。
function sub_H(hh) = hh + cl + tongue;
module sub_plate(W, hh, ea, eb) {
  H = sub_H(hh);
  a0 = ea == "foot" ? foot_x : cl + post;
  a1 = eb == "foot" ? W - foot_x : W - cl - post;
  translate([a0 - 0.01, -t/2, 0]) cube([a1 - a0 + 0.02, t, H]);
  if (ea == "foot") foot_at(W, false, H); else hook_at(W, hh, H, false);
  if (eb == "foot") foot_at(W, true, H);  else hook_at(W, hh, H, true);
}

// 刷る向き
module print_main(L, hh) {
  if (diag) rotate([0, 0, 45]) translate([-L/2, 0, 0]) main_plate(L, hh);
  else main_plate(L, hh);
}
module print_sub(W, hh, ea, eb) {
  H = sub_H(hh);
  module flipped() translate([0, 0, H]) rotate([180, 0, 0]) sub_plate(W, hh, ea, eb);
  if (diag) rotate([0, 0, 45]) translate([-W/2, 0, 0]) flipped();
  else flipped();
}

// 配置の確認から呼ぶ入口（build_parts.py が使う。使う向きのまま）
module _main(sp, hh) main_plate(sp, hh);
module _sub(sp, hh, a, b) sub_plate(sp, hh, a, b);

if (part == "main") print_main(span, h);
else if (part == "sub") print_sub(span, h, end_a, end_b);
