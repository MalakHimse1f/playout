#!/bin/bash
# Build for the iOS Simulator. Quiet on success.
source "$(dirname "$0")/xcode.sh"
generate
xcb .build/build.log -destination 'generic/platform=iOS Simulator' build || { errors .build/build.log >&2; exit 1; }
