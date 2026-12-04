#!/bin/sh
if ! command -v node >/dev/null 2>&1 || ! node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)"; then
  printf '%s\n' 'Playout needs Node.js 22 or later on your PATH. Install it from https://nodejs.org or open a terminal that has Node.js and run node bin/playout.js serve --open.'
  exit 1
fi
cd "$(dirname "$0")" || exit 1
exec node bin/playout.js serve --open "$@"
