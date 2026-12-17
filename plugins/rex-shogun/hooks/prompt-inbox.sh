#!/usr/bin/env bash
set -euo pipefail

[[ -n "${SHOGUN_AGENT:-}" && -n "${SHOGUN_DIR:-}" ]] || exit 0
cat >/dev/null

shopt -s nullglob
unread=("$SHOGUN_DIR/inbox/$SHOGUN_AGENT"/*.md)
[[ ${#unread[@]} -gt 0 ]] || exit 0

printf '{"hookSpecificOutput":{"hookEventName":"UserPromptSubmit","additionalContext":"未読の書状が %d 通ある。この依頼に取りかかる前に shogun-inbox を実行して読め。"}}\n' "${#unread[@]}"
