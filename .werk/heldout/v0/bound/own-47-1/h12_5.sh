#!/bin/sh
. "$(dirname "$0")/h12_lib.sh"
ghost export-command "Export command"
ok say export-command "Say what the export writes."
no inboxes
has "no verb inboxes"
lacks "Say what the export writes."
