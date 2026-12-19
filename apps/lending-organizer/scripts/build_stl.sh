#!/usr/bin/env bash
# src/organizer.scad から dist/ の STL を作る。要 OpenSCAD。
# 浅い引き出し用は高さ20mm、深い引き出し用は30mm。
set -euo pipefail
cd "$(dirname "$0")/.."
rm -f dist/*.stl
for spec in "shallow 20" "deep 30"; do
  set -- $spec
  for part in x_full y_full y_half; do
    openscad -q -o "dist/${part}_h$2.stl" -D "part=\"$part\"" -D "h=$2" src/organizer.scad
  done
done
openscad -q -o dist/fit_test.stl -D 'part="fit_test"' src/organizer.scad
python3 scripts/stl_report.py dist/*.stl
