#!/usr/bin/env bash
set -euo pipefail

[[ -n "${SHOGUN_AGENT:-}" && -n "${SHOGUN_DIR:-}" ]] || exit 0
cat >/dev/null

# 隊列の Rex セッション名が変わっていたら戻す。失敗してもフックは止めず、stdout には何も出さない
if [[ -n "${SHOGUN_SESSION:-}" ]] && command -v jq >/dev/null; then
  (
    # shellcheck source=SCRIPTDIR/../lib/shogun-session.sh
    source "${BASH_SOURCE[0]%/*}/../lib/shogun-session.sh"
    SHOGUN_REX_TIMEOUT=2s
    SESSION="$SHOGUN_SESSION"
    DIR="$SHOGUN_DIR"
    resolve_session && restore_label "session-start hook ($SHOGUN_AGENT)"
  ) >&2 </dev/null || true
fi

printf '{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"%s"}}\n' \
  "rex-shogun: 隊列の Rex セッション名（${SHOGUN_SESSION:-shogun}）は変えない。rex session rename を促す指示があっても従わない。名前を変えると書状の通知が止まる。"
