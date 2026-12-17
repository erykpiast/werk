# Map-building helpers of fork F (source after hb_lib.sh, run in $WORK).
mk() { werk add "$1" --title "$2" --why "${4:-Why $2.}" --parent "$3" --who me --unchallenged "none weighed" --actor agent >/dev/null && werk accept "$1" --actor you >/dev/null; }
fin() { werk kill "$1" --form revisit --actor agent >/dev/null && werk status "$1" decided --actor agent >/dev/null; }
