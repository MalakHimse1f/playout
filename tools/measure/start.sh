#!/bin/bash
# Starts an attempt detached from this shell and returns at once. Follow it with wait.sh.
# usage: tools/measure/start.sh <id> <config.json> [sample] [scaffold]
set -euo pipefail
id=$1
here=$(cd "$(dirname "$0")" && pwd)
home="$HOME/playout-attempts"
mkdir -p "$home"
[[ ! -e $home/$id ]] || { echo "$home/$id exists already: use a new id" >&2; exit 1; }
for other in "$home"/*.pid; do
  if [[ -f $other ]] && kill -0 "$(cat "$other")" 2>/dev/null; then
    echo "another attempt is running: $other" >&2
    exit 1
  fi
done
nohup "$here/attempt.sh" "$@" >"$home/$id.out" 2>&1 &
echo $! >"$home/$id.pid"
echo "started $id (pid $(cat "$home/$id.pid")); log: $home/$id.log"
