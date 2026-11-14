# Shared helper: copy the checkout's committed tree into a temp dir and install.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
fresh_clone() {
  W="$(cd -P "$(mktemp -d)" && pwd -P)"
  git -C "$ROOT" archive HEAD | tar -x -C "$W"
  cd "$W" || exit 1
}
trap '[ -n "$W" ] && rm -rf "$W"' EXIT
