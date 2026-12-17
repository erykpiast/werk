# Helpers of group repo. Sources lib.sh. Reads tracked files only.
. "$(dirname "$0")/lib.sh"
tracked() { git -C "$ROOT" ls-files; }
