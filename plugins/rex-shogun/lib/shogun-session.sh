# shellcheck shell=bash disable=SC2034
if [[ -n "${SHOGUN_DIR:-}" ]]; then
  STATE_ROOT="${SHOGUN_DIR%/*}"
else
  STATE_ROOT="${XDG_STATE_HOME:-$HOME/.local/state}/rex-shogun"
fi

check_session_label() {
  [[ "$1" =~ ^[a-z0-9][a-z0-9-]*$ ]] || { echo "${0##*/}: SESSION must match [a-z0-9][a-z0-9-]*" >&2; exit 2; }
}

require_jq() {
  command -v jq >/dev/null || { echo "${0##*/}: jq not found" >&2; exit 1; }
}

# フックからは SHOGUN_REX_TIMEOUT を短くして、フックの制限時間内に収める
rex_ls_json() {
  rex --timeout "${SHOGUN_REX_TIMEOUT:-10s}" ls --json
}

session_id_of() {
  rex_ls_json | jq -r --arg l "$1" '[.sessions[]? | select(.label == $l) | .session_id][0] // empty'
}

# 隊列の Rex セッションを ID で特定する。SESSION（隊列の名前）と DIR（状態のディレクトリ）を読み、
# SESSION_ID・SESSION_LABEL（いまのラベル）・LS_JSON を設定する。
# ID は $DIR/session_id に記録する。記録がなければ、隊列の中から呼ばれたときは自分のブロックの
# セッションを、それ以外はラベルで引いたセッションを記録する（記録を持たない隊列の移行用）。
# 記録した ID が無効なら、同じラベルの別セッションを拾い直さずに失敗する。失敗の理由は RESOLVE_ERR。
resolve_session() {
  local file="$DIR/session_id"
  SESSION_ID=""
  SESSION_LABEL=""
  RESOLVE_ERR=""
  LS_JSON="$(rex_ls_json)" || { RESOLVE_ERR="rex ls failed"; return 1; }
  if [[ -s "$file" ]]; then
    SESSION_ID="$(<"$file")"
  else
    if [[ -n "${REX_BLOCK:-}" && "${SHOGUN_SESSION:-}" == "$SESSION" && "${SHOGUN_DIR:-}" == "$DIR" ]]; then
      SESSION_ID="$(rex --timeout "${SHOGUN_REX_TIMEOUT:-10s}" whoami --json 2>/dev/null | jq -r '.session_id // empty' 2>/dev/null || true)"
    fi
    if [[ -z "$SESSION_ID" ]]; then
      SESSION_ID="$(jq -r --arg l "$SESSION" '[.sessions[]? | select(.label == $l) | .session_id][0] // empty' <<<"$LS_JSON")"
    fi
    [[ -n "$SESSION_ID" ]] || { RESOLVE_ERR="no Rex session is labeled '$SESSION' and $file is missing"; return 1; }
    printf '%s\n' "$SESSION_ID" > "$file"
  fi
  if ! jq -e --arg id "$SESSION_ID" 'any(.sessions[]?; .session_id == $id)' <<<"$LS_JSON" >/dev/null; then
    RESOLVE_ERR="Rex session $SESSION_ID (recorded in $file) was not found"
    return 1
  fi
  SESSION_LABEL="$(jq -r --arg id "$SESSION_ID" '[.sessions[]? | select(.session_id == $id) | .label][0] // empty' <<<"$LS_JSON")"
}
