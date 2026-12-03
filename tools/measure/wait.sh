#!/bin/bash
# Waits until an attempt started with start.sh has ended, then prints its summary.
# Ends with "still running" after <minutes> (default 100); run it again in that case.
# usage: tools/measure/wait.sh <id> [minutes]
set -euo pipefail
id=$1
minutes=${2:-100}
here=$(cd "$(dirname "$0")" && pwd)
home="$HOME/playout-attempts"
pid=$(cat "$home/$id.pid")
end=$((SECONDS + minutes * 60))
while kill -0 "$pid" 2>/dev/null; do
  if ((SECONDS >= end)); then
    echo "still running; last lines of the log:"
    tail -n 5 "$home/$id.log" | cut -c 1-300
    exit 0
  fi
  sleep 15
done
cat "$home/$id.out"
if [[ -f $home/$id/attempt.json ]]; then
  node "$here/summary.mjs" "$home/$id"
else
  echo "no attempt.json; last lines of the log:"
  tail -n 40 "$home/$id.log" | cut -c 1-400
fi
