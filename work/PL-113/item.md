# PL-113: Machine-path detection misses some paths and flags some commands

Bug

## Current behavior

The check-command detector in src/server/migrate.js sends sed s,/a,/b, x and quoted regexes like awk '/ error/' to local.json, and still misses file:///Users/x, \\server\share, -isystem/usr/include, [/opt/x], {/opt/x}, +/opt/x, $USERPROFILE\x and %LOCALAPPDATA%. Found by the PL-061 run and review, 2026-12-05.

## Desired behavior

New comma, @ and flag prefixes count only paths whose first folder is a host root; quoted regexes stay shared; the listed machine paths go to local.json.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): a quoted text that starts and ends with a slash ('/ error/', "/warn/", '/error/ {print}') is read as a regex and stays shared unless its first folder is a host root, so "/usr/" stays local but a quoted folder like "/srv2/" under a root that is not on the host list now stays shared. The [, {, + prefixes follow the same host-root rule as comma, @ and options, and $APPDATA/%APPDATA% and $env:USERPROFILE count as home folders too.

## Definition of done

```gherkin
Scenario: Commands stay shared, machine paths stay local
  Given check commands sed s,/a,/b, x and awk '/ error/' and -isystem/usr/include
  When project settings are saved
  Then the sed and awk commands stay in playout.json
  And the -isystem path goes to local.json
```
