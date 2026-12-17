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

session_id_of() {
  rex ls --json | jq -r --arg l "$1" '[.sessions[]? | select(.label == $l) | .session_id][0] // empty'
}
