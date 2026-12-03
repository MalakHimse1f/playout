# Tools (run from the project root; they use `.build/` and generate the Xcode project themselves)
- `tools/build.sh`: simulator build. Silent on success; compiler errors and exit 1 on failure.
- `tools/test.sh`: unit tests on "iPhone 17" (`TEST_SIMULATOR` overrides). Ends with `tests: N passed, M failed`.
- `node tools/screens.mjs screens.json`: builds, then saves `<out>/<screen>__<target>__<state>.png` and `<out>/shots.json`.
- `screens.json`: `{"out":"shots","today":"2026-12-03","states":[{"target":"duo","state":"closed"}],"screens":[{"id":"today","route":"/today"}]}`
- States: `iphone/portrait`, `iphone/landscape`, `duo/closed`, `duo/closed-landscape`, `duo/open-landscape`, `duo/open-portrait`.
- The Duo is folded and rotated by `tools/duo.m` (private simulator HID events); `posture` in `shots.json` is what the simulator reported.
- `"settled": false` means the picture kept changing for 10 s (animation, blinking cursor). Look at that shot.
- Simulators the tools boot are shut down afterwards; boot one yourself first to keep it warm and save time.
- One run at a time per simulator: parallel runs would fold and relaunch under each other.
