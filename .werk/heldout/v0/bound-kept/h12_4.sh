#!/bin/sh
. "$(dirname "$0")/h12_lib.sh"
no say no-such-card "Hello."
has "no-such-card"
has "in the map"
ok inbox
lacks "Hello."
