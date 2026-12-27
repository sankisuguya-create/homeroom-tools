# AGENTS.md

作業の前に、利用者のプロファイル・設計理念・スキルの正本を読む：GitHub の `sankisuguya-create/-` リポジトリの `AGENTS.md`（profile/ → principles/ の順）。

- アプリごとの設計の決定は各アプリの `docs/design.md`、個人情報の置き場は `docs/pii-map.md` に書く。利用者に見える動きを変えたら、同じコミットで design.md も直す。
- **Apps Script に貼るものは、どのアプリも `apps/<アプリ>/gas/` に置く。** 貼るファイルだけを1段で並べ、元のコード・説明・検査は入れない。`dist/` は貼らないもの（ブラウザで開くページ・自動で読まれるファイル）だけ（update-board の試験が確かめる）。
- `gas/`（スライドまとめ印刷・点数読み上げを除く。この2つはビルドが無く `gas/` が正本）と `dist/` は `python3 scripts/build.py`（アイコンメーカーは `node apps/icon-maker/scripts/build.mjs`）で作る生成物。直接直さない。push 前に `python3 scripts/build.py --check` とテストを通す（GitHub Actions の check でも確かめる）。
