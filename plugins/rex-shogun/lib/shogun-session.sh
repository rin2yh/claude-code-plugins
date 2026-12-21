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

session_log() {
  printf '%s\t%s\t%s\t%s\n' "$(date '+%Y-%m-%dT%H:%M:%S%z')" "$1" "$2" "$3" >> "$DIR/session.log" 2>/dev/null || true
}

# resolve_session の後に呼ぶ。ラベルが SESSION と違えば元に戻し、$DIR/session.log に
# 時刻・旧ラベル・呼び出し元・結果を残す。同じラベルを別のセッションが使っていれば戻さずに警告する。
# SHOGUN_KEEP_LABEL=1 なら戻さない。
restore_label() {
  local caller="$1" old="$SESSION_LABEL" other
  [[ "$old" != "$SESSION" ]] || return 0
  [[ "${SHOGUN_KEEP_LABEL:-0}" != 1 ]] || return 0
  other="$(jq -r --arg l "$SESSION" --arg id "$SESSION_ID" \
    '[.sessions[]? | select(.label == $l and .session_id != $id) | .session_id][0] // empty' <<<"$LS_JSON")"
  if [[ -n "$other" ]]; then
    echo "${0##*/}: session label is '$old', not '$SESSION'; not restored because $other uses '$SESSION'" >&2
    session_log "$old" "$caller" "not restored: '$SESSION' is used by $other"
    return 0
  fi
  if rex --timeout "${SHOGUN_REX_TIMEOUT:-10s}" session rename "$SESSION_ID" "$SESSION" >/dev/null; then
    echo "${0##*/}: session label restored: '$old' -> '$SESSION'" >&2
    session_log "$old" "$caller" restored
    SESSION_LABEL="$SESSION"
  else
    echo "${0##*/}: failed to restore session label '$old' -> '$SESSION'" >&2
    session_log "$old" "$caller" "restore failed"
  fi
}

# 殿の答えを待っている判断・依頼を、書状に添える数行にする。ないときは何も出さない。
# 新しい依頼や殿の答えで前提が変わった判断を、将軍が取り下げ・問い直しできるように知らせる。
# 2 つ目の引数の ID（いま答えたもの）は除く
open_decisions_note() {
  local dir="$1" except="${2:-}" files lines
  command -v jq >/dev/null || return 0
  files=("$dir/decisions"/*.json)
  [[ -e "${files[0]}" ]] || return 0
  lines="$(jq -rs --arg except "$except" '
    map(select(.answer == null and .withdrawn_at == null and .id != $except)) | sort_by(.id)[]
    | "- \(.id) \(if .kind == "request" then "依頼" else "判断" end): \(.question | split("\n")[0])"' "${files[@]}")"
  [[ -n "$lines" ]] || return 0
  printf '\n\n戦況ペインで殿の答えを待っているもの:\n%s\nこれで前提が変わったものは shogun-ask --withdraw <id> で取り下げ、要るなら問い直す' "$lines"
}
