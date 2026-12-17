#!/bin/sh
. "$(dirname "$0")/board_lib.sh"
newproj p; cd "$SCRATCH/p"
R="$SCRATCH/repos"; mkdir -p "$R/empty" "$R/full/pkg" "$R/trunk"
git -C "$R/empty" init -q -b main
git -C "$R/full" init -q -b main; touch "$R/full/pkg/f"
git -C "$R/trunk" init -q -b trunk; touch "$R/trunk/a"; git -C "$R/trunk" add a; git -C "$R/trunk" -c user.name=t -c user.email=t@t commit -q -m a
: > "$R/plainfile"
ok target "$R/empty"
ok target; has "$R/empty"
w target "$R/full/pkg"; [ "$RC" -ne 0 ] || fail "pkg accepted"; has "top folder"
w target "$R/trunk"; [ "$RC" -ne 0 ] || fail "trunk accepted"; has "no main line"
w target "$R/plainfile"; [ "$RC" -ne 0 ] || fail "file accepted"; has "is not a folder"
ok target; has "$R/empty"
echo PASS
