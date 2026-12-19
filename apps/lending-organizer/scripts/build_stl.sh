#!/usr/bin/env bash
# src/organizer.scad から dist/ の STL を作る。要 OpenSCAD。
set -euo pipefail
cd "$(dirname "$0")/.."
for kind in shallow deep; do
  for part in tray div_long div_short fit_test; do
    openscad -q -o "dist/${part}_${kind}.stl" -D "part=\"$part\"" -D "kind=\"$kind\"" src/organizer.scad
  done
done
rm -f dist/fit_test_deep.stl
python3 scripts/stl_report.py dist/*.stl
