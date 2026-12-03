#!/bin/bash
# Copies a finished attempt (with its judges' verdicts) to the `attempts` branch and pushes it,
# so it can be read on another machine. The app's own snapshot history stays behind.
# usage: tools/measure/publish.sh <id>
set -euo pipefail
id=$1
root=$(cd "$(dirname "$0")/../.." && pwd)
from="$HOME/playout-attempts/$id"
tree="$HOME/playout-attempts-git"
remote=$(git -C "$root" remote | head -n 1)
[[ -f $from/attempt.json ]] || { echo "no attempt.json in $from" >&2; exit 1; }
if [[ ! -d $tree ]]; then
  if git -C "$root" fetch --quiet "$remote" attempts:attempts 2>/dev/null; then
    git -C "$root" worktree add --quiet "$tree" attempts
  else
    git -C "$root" worktree add --quiet --orphan -b attempts "$tree"
  fi
fi
rsync -a --delete --exclude .git --exclude .build --exclude '*.xcodeproj' --exclude .DS_Store "$from/" "$tree/$id/"
[[ -f $from.log ]] && cp "$from.log" "$tree/$id/attempt.log"
git -C "$tree" add --all "$id"
git -C "$tree" -c user.name=Playout -c user.email=playout@localhost commit --quiet -m "Attempt $id" || echo "nothing new to commit"
git -C "$tree" push --quiet "$remote" attempts
echo "published $id at $(git -C "$tree" rev-parse --short HEAD)"
