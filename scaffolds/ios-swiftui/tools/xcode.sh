# Shared by build.sh and test.sh. Source it; it moves to the project root.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
mkdir -p .build

generate() {
  if ! xcodegen generate --quiet --use-cache --cache-path .build/xcodegen.cache >.build/xcodegen.log 2>&1; then
    cat .build/xcodegen.log >&2
    exit 1
  fi
}

# xcb <log file> <xcodebuild arguments>
xcb() {
  local log=$1
  shift
  xcodebuild -project App.xcodeproj -scheme App -configuration Debug \
    -derivedDataPath .build/DerivedData ARCHS=arm64 COMPILER_INDEX_STORE_ENABLE=NO "$@" >"$log" 2>&1
}

# Compiler, linker and test errors from a log, with paths relative to the project.
errors() {
  local found
  found=$(grep -E '(^|: )(fatal )?error: |^Undefined symbols|^ +"_|recorded an issue at ' "$1" | sed "s|$(pwd -P)/||g;s|$(pwd -P | sed 's|^/private||')/||g" | awk '!seen[$0]++') || true
  if [[ -n $found ]]; then echo "$found"; else tail -n 30 "$1"; fi
  echo "full log: $(pwd)/$1"
}
