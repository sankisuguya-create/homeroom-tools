# homeroom-tools

小学校の校務を効率化する道具を、機能ごとに分けて管理するリポジトリです。

## 収録ツール

| ツール | 用途 | 最初に読むもの | 本番で使うもの |
|---|---|---|---|
| [ノート評価](apps/note-assessment/) | 児童の自己転写から単元評価・期末評定を組み立てる | [概要](apps/note-assessment/README.md) | GAS：`gas/` の5つ |
| [ダンスカウント表](apps/dance-count/) | 集団演技を8カウント単位で作成・印刷する | [概要](apps/dance-count/README.md) | `dist/Index.html` を開く |
| [アイコンメーカー](apps/icon-maker/) | 校務資料用の統一アイコンを作る | [概要](apps/icon-maker/README.md) | GAS：`gas/` の `Code.gs`・`Index.html` |
| [回収チェック表](apps/collection-check/) | 同意書・集金などの回収を名簿×品目の表で追う | [概要](apps/collection-check/README.md) | `dist/Index.html` を開く |
| [教室の時計](apps/classroom-clock/) | 教室のモニターに時計・タイマー・ストップウォッチを映す。操作は手元のPCだけ | [概要](apps/classroom-clock/README.md) | `dist/Index.html` を開く |
| [グループ分け](apps/group-maker/) | 名簿からランダムに2〜30人組を作り、モニターに枠で大きく映す。欠席・離す組合せ・前回の相手を避ける | [概要](apps/group-maker/README.md) | `dist/Index.html` を開く |
| [校務盤](apps/homeroom-hub/) | 校務のアプリを1枚の図に並べ、つながりと「いまの様子」（残りの人数など）を見て、押すとそのアプリが開くホームページ。アプリの追加・統廃合は画面で行う。教室の時計とグループ分けは中に入っている | [概要](apps/homeroom-hub/README.md) | GAS：`gas/` の2つ（ほかは自動） |
| [更新盤](apps/update-board/) | アプリの新しい版を貼り直したかを、スマホで見て記録する。貼っていない更新が重なるほど高くなり、版の合わない組は線が切れる | [概要](apps/update-board/README.md) | GitHub Pages（自動。貼る物は無い） |
| [CSS（児童理解支援システム）](apps/child-support/) | 学年の名簿（配慮項目・事案・経年の記録）・事案と報告書・クラス替えの案づくりと決定 | [概要](apps/child-support/README.md) | GAS：`gas/` の3つ（`dist/demo.html` は見本） |
| [スライドまとめ印刷](apps/slide-print/) | Classroomで提出されたGoogleスライドの指定した枚目を一括で画像化して印刷する（GAS） | [概要](apps/slide-print/README.md) | GAS：`gas/` の2つ（ビルドなし） |
| [点数読み上げ](apps/score-reader/) | 成績のスプレッドシートで出席番号と指定列の値を「1番、90…」と読み上げ、紙との照合を耳で行う（GAS・シートに紐づけ） | [概要](apps/score-reader/README.md) | GAS：`gas/` の2つ（ビルドなし） |
| [ソシオメトリ分析](apps/sociometry/) | 学級の「仲の良い友だち」調査を地位ランキング・関係行列・学期変容・関係図・散布図・児童ごとの推移にする。紙の回答は名前を押して入れる。本人だけが開けるウェブアプリ（GAS・シートに紐づけ） | [概要](apps/sociometry/README.md) | GAS：`gas/` の1つを貼る（`src/` から生成） |

「本番で使うもの」以外は貼らない。GAS は同じコミットのものを一式で貼る（一部だけ貼り直さない）。手順の詳細は各「概要」。

机の配置図は、場所（体育館・プールなど）と体育館の用具の立体を足して、別リポジトリ flow-line-guide の `apps/haichi/`（配置図）へ移しました。

週案（時間割の共同編集）は別リポジトリの [school-timetable](https://github.com/sankisuguya-create/school-timetable) が正本です。

## フォルダの規則

- `apps/<ツール名>/src/`: 人が編集する正本
- `apps/<ツール名>/gas/`: **Apps Script に貼るもの。中のファイルを全部貼る**（貼るファイルだけを1段で並べる）
- `apps/<ツール名>/dist/`: 貼らないもの。ブラウザで開くページと、自動で読まれるファイル（生成物。直接編集しない）
- `apps/<ツール名>/docs/`: 仕様・判断履歴
- `apps/<ツール名>/scripts/` または `tests/`: ビルド・検査
- `shared/`: 複数ツールで共有する正本
- `scripts/`: リポジトリ全体の生成処理

## 生成・検査

```bash
python3 scripts/build.py
python3 scripts/build.py --check
node apps/note-assessment/scripts/localcheck.js
node apps/icon-maker/scripts/build.mjs
node apps/icon-maker/tests/test-app.mjs
node --test apps/child-support/tests/engine.test.mjs
node apps/child-support/tests/ui.test.mjs
node --test apps/classroom-clock/tests/core.test.mjs
node apps/classroom-clock/tests/ui.test.mjs
node --test apps/group-maker/tests/core.test.mjs
node apps/group-maker/tests/ui.test.mjs
node --test apps/sociometry/tests/core.test.mjs
node apps/sociometry/tests/ui.test.mjs
node --test apps/homeroom-hub/tests/model.test.mjs apps/homeroom-hub/tests/server.test.mjs apps/homeroom-hub/tests/loader.test.mjs apps/homeroom-hub/tests/sheets.test.mjs
node scripts/check-sheets.mjs
node apps/homeroom-hub/tests/ui.test.mjs
node --test apps/update-board/tests/core.test.mjs
node apps/update-board/tests/ui.test.mjs
node --test shared/icons/tab-icon.test.mjs
```

`dist/`と`gas/`を直しても次のビルドで上書きされます。変更は各`src/`または`shared/`へ入れます。スライドまとめ印刷と点数読み上げだけはビルドが無く、`gas/`を直接直します。
