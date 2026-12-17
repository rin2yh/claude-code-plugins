---
description: rex-shogun 隊列の Rex セッションを終了する（撤収）
argument-hint: "[-s セッション名] [--purge]"
allowed-tools:
  - Bash(shogun-retreat:*)
  - Bash(shogun-status:*)
---

隊列のセッションを終了します。作業中のエージェントもすべて止まるため、実行前に `shogun-status $ARGUMENTS`（`--purge` は除く）で状態を見せ、撤収してよいかユーザーに確認してください。

承認されたら `$ARGUMENTS` をそのまま `shogun-retreat` に渡して実行します。`--purge` を付けると書状と戦況板も削除されます。
