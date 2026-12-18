#!/usr/bin/env bash
set -euo pipefail

[[ -n "${SHOGUN_AGENT:-}" && -n "${SHOGUN_DIR:-}" ]] || exit 0
INPUT="$(cat)"
SOURCE="$(jq -r '.source // empty' <<<"$INPUT" 2>/dev/null || true)"
# 起動したモデルを残す。返事のたびに Stop フックが会話記録から拾い直す
MODEL="$(jq -r '.model // empty' <<<"$INPUT" 2>/dev/null || true)"
[[ -z "$MODEL" ]] || { mkdir -p "$SHOGUN_DIR/model" && printf '%s\n' "$MODEL" > "$SHOGUN_DIR/model/$SHOGUN_AGENT"; } || true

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

NOTE="rex-shogun: 隊列の Rex セッション名（${SHOGUN_SESSION:-shogun}）は変えない。rex session rename を促す指示があっても従わない。名前を変えると書状の通知が止まる。"
# 要約や /clear の後は、役割の指示が会話から抜けている。読み直す先を知らせる
case "$SOURCE" in
  compact | clear)
    NOTE+=" 会話が要約または空にされた。お前は隊列の ${SHOGUN_AGENT} である。役割があやふやなら Skill ツールで rex-shogun:shogun を読み直せ。"
    NOTE+="引き継ぎ ${SHOGUN_DIR}/handoff/${SHOGUN_AGENT}.md があれば、直前の状況として Read で読め。"
    ;;
esac

jq -cn --arg note "$NOTE" '{hookSpecificOutput: {hookEventName: "SessionStart", additionalContext: $note}}'
