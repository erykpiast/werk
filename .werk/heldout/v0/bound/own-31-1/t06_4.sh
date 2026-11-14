#!/bin/sh
. "$(dirname "$0")/t06_lib.sh"
ok add x --title X --parent what
accept x
ok add g --title G --parent x
ok add y --title Y --parent x
accept y
no move y --parent g
has "real card"
has "ghost"
ok show y
has "under: #x"
no move x --parent y
has "loop"
ok add h --title H --parent g
ok show h
has "under: #g"
ok add z --title Z
ok show z
has "under: #what"
