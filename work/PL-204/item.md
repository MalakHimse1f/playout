# PL-204: A concept's working prototype goes stale after an Ask change, silently

Bug

## Current behavior

After an Ask change (PL-184) rewrites a concept's screens and spec, its working prototype (PL-185, `concepts/<n>/app/index.html`) stays as it was and nothing says it is behind. Rebuild replaces the prototype with no Undo. The Make it work agent does not click through its own app with Playwright, though the toolbox lists the Playwright prototype check as on by default. Found by the PL-185 run and review, 2026-12-05.

## Desired behavior

The Prototype view says when it is older than the screens and offers Rebuild; Rebuild keeps the previous app for Undo; the Make it work agent checks its app in a browser before replying when Playwright is available.

## Definition of done

```gherkin
Scenario: Stale prototype
  Given a concept with a working prototype
  When I change the concept from Ask
  Then the Prototype view says it is older than the screens and offers Rebuild
```
