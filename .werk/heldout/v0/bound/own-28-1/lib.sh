# Shared helper: copy the base project into a fresh folder and cd into it.
: "${WERK_BASE:?WERK_BASE is not set}"
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
cp -R "$WERK_BASE/." "$WORK/"
cd "$WORK"
