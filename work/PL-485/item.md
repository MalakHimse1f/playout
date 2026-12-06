# PL-485: The start-up line for an interrupted concept step names files relative to the concept, not the raw disk error

Enhancement
Category: Enhancements
Parent: PL-407
Serves: Better tools
Changes: flow concept change swap

## Desired behavior

Found by the PL-407 review (2026-12-06). When the disk refuses the rollback or finish of an interrupted concept step at start-up, the line repeats the raw disk error text (for example "EIO: ... rename '<path>'"), which can include machine paths. It names files relative to the concept, as the refusals in the app do.

```gherkin
Scenario: Owner reads a refused rollback
  Given the disk refuses to put back an interrupted change to concept 1
  When Playout starts
  Then the start-up line names the file relative to the concept
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: No machine paths in the start-up line
  Given the disk refuses a rename while putting back an interrupted Make a demo of concept 1
  When Playout starts
  Then the start-up line names the file relative to concept 1
  And it contains no absolute path
```
