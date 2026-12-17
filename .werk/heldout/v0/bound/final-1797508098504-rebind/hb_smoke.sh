#!/bin/sh
. "$(dirname "$0")/hb_lib.sh"
cd "$WORK"
werk show what || exit 1
build_client || exit 1
ls "$DIST/client" | head
