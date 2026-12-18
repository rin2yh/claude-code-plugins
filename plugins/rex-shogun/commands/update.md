---
description: rex-shogun を最新にし、動いている隊列と殿のセッションの Claude Code に読み込ませる
argument-hint: "[-s セッション名] [--reread [伝えること]]"
allowed-tools:
  - Bash(claude plugin marketplace list:*)
  - Bash(claude plugin marketplace update:*)
  - Bash(claude plugin update:*)
  - Bash(shogun-reload:*)
  - Bash(shogun-status:*)
---

動いている隊列に、rex-shogun の新しい版を適用します。

1. `claude plugin marketplace list` で rex-shogun を含むマーケットプレイスの名前を確かめ、`claude plugin marketplace update <名前>` を実行する
2. `claude plugin update rex-shogun@<名前>` を実行し、上がった版を控える。すでに最新でも、隊列が古い版を読んだままのことがあるので先へ進む
3. `shogun-reload $ARGUMENTS` をバックグラウンドで実行する。隊列の全員と、このセッションで Claude Code が動いているペイン（このペインを含む）に `/reload-plugins` を打つ。作業中や確認待ちの者には、待機になってから打つ（最長 1 時間）
   - 手引き（`skills/shogun/`）が変わった版なら `--reread` を付ける。実行中の者は、再読み込みだけでは手引きを読み直さないため
   - 特に守らせたいことがあれば `--reread "<伝えること>"` で添える
   - このペインには、自分のターンが終わったところで打たれる
4. 版と、打ち終わった者・待っている者を報告する。`shogun-reload` が終わったら、その出力で結果を伝える

`shogun-reload` は打ち終えると `all done` を出す。待ちきれなかった者がいれば名前を出して 1 で終わる。
