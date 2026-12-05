# PL-113: Machine-path detection misses some paths and flags some commands

Bug

## Current behavior

The check-command detector in src/server/migrate.js sends sed s,/a,/b, x and quoted regexes like awk '/ error/' to local.json, and still misses file:///Users/x, \\server\share, -isystem/usr/include, [/opt/x], {/opt/x}, +/opt/x, $USERPROFILE\x and %LOCALAPPDATA%. Found by the PL-061 run and review, 2026-12-05.

## Desired behavior

New comma, @ and flag prefixes count only paths whose first folder is a host root; quoted regexes stay shared; the listed machine paths go to local.json.

## Definition of done

```gherkin
Scenario: Commands stay shared, machine paths stay local
  Given check commands sed s,/a,/b, x and awk '/ error/' and -isystem/usr/include
  When project settings are saved
  Then the sed and awk commands stay in playout.json
  And the -isystem path goes to local.json
```
