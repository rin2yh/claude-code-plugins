#!/usr/bin/env bash
set -euo pipefail

[[ -n "${SHOGUN_AGENT:-}" && -n "${SHOGUN_DIR:-}" ]] || exit 0

# 隊列の Rex セッション名が変わっていたら戻す。失敗してもフックは止めず、stdout には何も出さない
if [[ -n "${SHOGUN_SESSION:-}" ]] && command -v jq >/dev/null; then
  (
    # shellcheck source=SCRIPTDIR/../lib/shogun-session.sh
    source "${BASH_SOURCE[0]%/*}/../lib/shogun-session.sh"
    SHOGUN_REX_TIMEOUT=2s
    SESSION="$SHOGUN_SESSION"
    DIR="$SHOGUN_DIR"
    resolve_session && restore_label "stop hook ($SHOGUN_AGENT)"
  ) >&2 </dev/null || true
fi

INPUT="$(cat)"
MARK="$SHOGUN_DIR/inbox/.stop-$SHOGUN_AGENT"

shopt -s nullglob
unread=("$SHOGUN_DIR/inbox/$SHOGUN_AGENT"/*.md)
names="$(for f in ${unread[@]+"${unread[@]}"}; do basename "$f"; done)"

if grep -Eq '"stop_hook_active"[[:space:]]*:[[:space:]]*true' <<<"$INPUT"; then
  [[ -n "$names" ]] || exit 0
  fresh="$(grep -Fxv -f "$MARK" <<<"$names" 2>/dev/null || true)"
  [[ -f "$MARK" ]] || fresh="$names"
  [[ -n "$fresh" ]] || exit 0
fi

printf '%s\n' "$names" > "$MARK"
[[ ${#unread[@]} -gt 0 ]] || exit 0

printf '{"decision":"block","reason":"未読の書状が %d 通ある。shogun-inbox を実行して読め。"}\n' "${#unread[@]}"
