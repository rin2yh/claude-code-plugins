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

# 実際に動いているモデルを会話記録の最後の返事から拾い、戦況に出せるよう残す（/model で替えても追える）
if command -v jq >/dev/null; then
  transcript="$(jq -r '.transcript_path // empty' <<<"$INPUT" 2>/dev/null || true)"
  if [[ -n "$transcript" && -f "$transcript" ]]; then
    model="$(tail -n 200 "$transcript" | jq -r 'select(.type == "assistant") | .message.model // empty' 2>/dev/null |
      grep -v '^<synthetic>$' | tail -n 1 || true)"
    [[ -z "$model" ]] || { mkdir -p "$SHOGUN_DIR/model" && printf '%s\n' "$model" > "$SHOGUN_DIR/model/$SHOGUN_AGENT"; } || true
  fi
fi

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
