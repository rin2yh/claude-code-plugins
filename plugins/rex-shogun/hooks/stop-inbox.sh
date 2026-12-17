#!/usr/bin/env bash
set -euo pipefail

[[ -n "${SHOGUN_AGENT:-}" && -n "${SHOGUN_DIR:-}" ]] || exit 0

INPUT="$(cat)"
if grep -Eq '"stop_hook_active"[[:space:]]*:[[:space:]]*true' <<<"$INPUT"; then
  exit 0
fi

shopt -s nullglob
unread=("$SHOGUN_DIR/inbox/$SHOGUN_AGENT"/*.md)
[[ ${#unread[@]} -gt 0 ]] || exit 0

printf '{"decision":"block","reason":"未読の書状が %d 通ある。shogun-inbox を実行して読め。"}\n' "${#unread[@]}"
