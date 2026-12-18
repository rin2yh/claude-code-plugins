---
name: rex-shogun-dev
description: rex-shogun プラグイン（plugins/rex-shogun）を直して、版を上げ、push し、動いている隊列に読み込ませるまでの決まった手順。戦況ペイン（hooks/pane.tsx）、戦況板、手引き（skills/shogun）、bin のスクリプトを変えるとき、「ボード直して」「ペイン直して」「アプデまで」「リリースして」と言われたときに使う。
---

# rex-shogun の開発

変更から隊列への反映まで、次の順で一度に進める。途中で止めて確認を取らない（コミット・push・更新まで頼まれている前提）。

## 1. 直す

- 戦況ペインは `hooks/pane.tsx`。純粋な関数（`splitOrders`・`tablesToLists`・`commandsIn` など）は export してテストする
- ペインが読む書式（戦況板の `## 下命` の `【第N陣】` 行、表の列など）を変えたら、書く側の手引きも同じコミットで直す
  - 戦況板を書くのは家老: `skills/shogun/references/karo.md` の「戦況板の書式」
  - 依頼・判断を出すのは将軍: `skills/shogun/references/shogun.md`
- ペインの見た目や振る舞いが変わったら `README.md` の戦況ペインの説明も直す
- 不具合はまず原因が「ペインの読み方」か「書く側への指示不足」かを見る。後者ならペインを緩めるだけでなく手引きにも書く

## 2. 検査する

```bash
cd plugins/rex-shogun && claude plugin test .   # 全件 pass を確かめる
cd ../.. && mise run format && mise run lint
```

直した振る舞いには `hooks/pane.test.tsx`（または該当の `*.test.tsx`）にテストを足す。

## 3. 版を上げてコミット・push する

- `plugins/rex-shogun/.claude-plugin/plugin.json` の `version` を上げる。毎コミット必ず上げる（上げないと `claude plugin update` が拾わない）
  - 別のセッションが同じリポジトリで先に版を上げていることがある。コミットの前に `git pull --rebase` し、`plugin.json` の今の値を読んでから上げる（決め打ちの置換はしない）。コミット後に `git show --stat HEAD` で `plugin.json` が入っているか確かめる
  - 不具合修正・見た目の小さな調整: patch（0.8.0 → 0.8.1）
  - 新しい機能・仕組み: minor（0.8.1 → 0.9.0）
- main に直接コミットする。メッセージは `rex-shogun: <何がどう変わるかを日本語 1 文で>`
- `git push origin main`。`could not read Username` で落ちたら `gh auth setup-git` してから押し直す

## 4. 更新して隊列に読み込ませる

```bash
claude plugin marketplace update rin2yh-plugins
claude plugin update rex-shogun@rin2yh-plugins      # 「0.x.y to 0.x.z」を控える
```

`shogun-reload` は PATH にないので、上げた版のキャッシュから呼ぶ。`run_in_background` で実行する（作業中の者が待機になるまで最長 1 時間待つ）。

```bash
~/.claude/plugins/cache/rin2yh-plugins/rex-shogun/<新しい版>/bin/shogun-reload [--reread "<伝えること>"]
```

- `skills/shogun/` を変えた版なら `--reread` を付ける。手引きの変更で隊列にさせたいこと（例: 既存の戦況板を新しい書式に直す）があれば添える
- 隊列が `shogun` 以外の名前なら `-s <名前>`。名前は `ls ~/.local/state/rex-shogun` で分かる

## 5. 報告する

版（旧 → 新）、コミット、push の結果を伝える。`shogun-reload` が終わったら、その出力（`all done` か、待ちきれなかった者）を伝える。既存の戦況板のように、更新だけでは直らず隊列の対応を待つものがあれば書く。
