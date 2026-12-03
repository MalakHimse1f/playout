#!/bin/bash
# Run the unit tests on a simulator. Override the device with TEST_SIMULATOR="iPhone Duo".
source "$(dirname "$0")/xcode.sh"
generate
device=${TEST_SIMULATOR:-iPhone 17}
booted=$(xcrun simctl list devices booted | grep -F "    $device (" || true)
rm -rf .build/test.xcresult
status=0
xcb .build/test.log -destination "platform=iOS Simulator,name=$device" \
  -parallel-testing-enabled NO -resultBundlePath .build/test.xcresult test || status=$?
[[ -n $booted ]] || xcrun simctl shutdown "$device" >/dev/null 2>&1 || true

count() {
  xcrun xcresulttool get test-results summary --path .build/test.xcresult 2>/dev/null |
    plutil -extract "$1" raw -o - - 2>/dev/null || echo 0
}
passed=$(count passedTests)
failed=$(count failedTests)
[[ $status == 0 ]] || errors .build/test.log >&2
echo "tests: $passed passed, $failed failed"
# A run that executed nothing is a failure, not a pass.
[[ $status == 0 && $passed != 0 ]] || exit 1
