# タブのアイコン

絵の正本は校務盤の `apps/homeroom-hub/src/icons/<記号>.svg`。タブと校務盤で同じ絵を使い、開いているタブを見分けられるようにする。

| 配り方 | アプリ | 付け方 |
|---|---|---|
| GAS のウェブアプリ | ノート評価 `note`・ソシオメトリ分析 `soc`・スライド印刷 `print`・配置図 `map`（flow-line-guide） | `favicon/<記号>.png`（128×128）を、コミット番号で固定した jsDelivr のアドレスで `setFaviconUrl` に渡す |
| GAS のウェブアプリ | 校務盤 | `apps/homeroom-hub/icon.png`（192×192）を、同じ渡し方で（`HUB_ICON`） |
| ファイルで開く | 教室の時計 `clock`・グループ分け `grp` | `scripts/build.py` が絵を1枚の HTML の中に入れる（外部通信なし） |

- GAS の `setFaviconUrl` は、URL の末尾が画像の拡張子でないと受け付けない。ドライブの許可を増やさないため、ドライブには置かない
- 絵を変えた時：PNG を作り直してコミットし、そのコミット番号を各アプリの `TAB_ICON` に書く（別のコミットになる）
- 確かめる：`node --test shared/icons/tab-icon.test.mjs`
