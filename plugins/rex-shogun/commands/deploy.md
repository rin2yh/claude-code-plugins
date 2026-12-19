---
description: Rex に将軍・家老・軍師・足軽の Claude Code 隊列を起動する（出陣）
argument-hint: "[-n 足軽の人数(1-8, 既定3)] [-s セッション名] [-m 足軽のモデル(カンマ区切り)] [--karo-model M] [--shogun-model M] [--gunshi-model M | --no-gunshi] [--theme shogun|britannia] [-- claude に渡す引数]"
allowed-tools:
  - Bash(shogun-deploy:*)
---

`$ARGUMENTS` をそのまま `shogun-deploy` に渡して実行し、隊列を起動してください。

- カレントディレクトリが全エージェントの作業ディレクトリになる。起動前に、どのディレクトリで出陣するかをユーザーに一言伝える
- `-m` は足軽のモデルをカンマ区切りで渡す。1 つなら全員に、複数なら足軽の人数と同じ数だけ並べる（例: `-n 3 -m opus,sonnet,haiku`）。`モデル:上限` の形で、その足軽に任せる難易度の上限（L1〜L6 の数字）も指定できる。省略時は haiku=3、sonnet=5、opus とその他=6
- 軍師は既定で置く。`--gunshi-model` でモデルを固定し、`--no-gunshi` で外す
- `--theme britannia` ならブリタニアのテーマで出陣する。セッション名の既定は `britannia`、将軍のウィンドウは `avalon` になる
- 起動後、スクリプトの出力（セッション名・状態ディレクトリ・テーマ・各エージェントのモデルと難易度の上限）を報告し、将軍のウィンドウ（出力の `theme:` 行の 1 つ目。既定は `honjin`）にいる将軍へ指示を出すよう案内する
- 同名のセッションがあって失敗したら、`/rex-shogun:retreat` で撤収するか、`-s` で別名を付けるかをユーザーに尋ねる
