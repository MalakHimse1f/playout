# PL-160: Headless Chrome runs can still hang or start slowly

Bug
Category: Minor bugs
Parent: PL-122
Serves: Better tools
Changes: flow headless Chrome

## Current behavior

`src/server/raster.js` ~106 SIGKILLs only the main Chrome process, so helpers holding the inherited pipes can keep `execFile` from ever calling back; a Chrome that wrote shot.png then stalled on shutdown is rerun instead of using the image (~85). 27 `test/web/*.test.js` files copy their own Chrome launch with a fixed 30 s limit and a polite stop, so a Chrome stalled on shutdown leaves the suite waiting forever. Under load every headless Chrome launch took a flat ~10 s (0.1 s idle) for an unknown reason. `test/http/live.test.js` still has 600/900 ms quiet-period sleeps and an under-5000 ms check, and its projects-event wait (~226) can be met by a late warm-up event. Found by the PL-122 run and review, 2026-12-05.

## Desired behavior

Every Chrome run ends within its limit with its whole process group stopped, all tests share the raster launcher, and no watcher test relies on fixed sleeps.

## Definition of done

```gherkin
Scenario: Chrome helper keeps pipes open
  Given a Chrome whose helper processes outlive the main process
  When the run reaches its time limit
  Then every process in the run is stopped
  And the run fails with its time in the message
```

Also (PL-113 run, 2026-12-05): after PL-122, `test/kit/sheets.test.js` "a browser that runs out of time" still failed once under a full suite and passed 6/6 alone.
