#!/bin/sh
. "$(dirname "$0")/lib.sh"
newproj p; cd "$SCRATCH/p"
ok show what
has "decided"
serve_bg "$SCRATCH/log"
curl -s "http://127.0.0.1:$PORT/" | head -c 100; echo; echo port $PORT
