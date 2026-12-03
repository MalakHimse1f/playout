#!/bin/bash
# One measured attempt of the sample app. Leaves everything in ~/playout-attempts/<id>.
# usage: tools/measure/attempt.sh <id> <config.json> [sample] [scaffold]
set -euo pipefail
id=$1
config=$2
root=$(cd "$(dirname "$0")/../.." && pwd)
sample=${3:-samples/habit-tracker}
scaffold=${4:-scaffolds/ios-swiftui}
home="$HOME/playout-attempts"
mkdir -p "$home"
cd "$root"
status=0
node bin/playout.js attempt --scaffold "$scaffold" --sample "$sample" --out "$home/$id" --config "$config" --id "$id" \
  >"$home/$id.log" 2>&1 || status=$?
echo "attempt $id ended with status $status; log: $home/$id.log"
exit $status
